// Drive matchmaking and the server-run match with in-memory clients.
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { Queue, Party, Match, partyCode } from "../worker/match.mjs";
const require = createRequire(import.meta.url);
const {joinRoom, RemoteGame, viewFrom, serverBase, newPartyCode, partyPattern, partyMode, partyLink} = require("../js/net.js");
const {cleanHandle} = require("../js/roster.js");
const sleep = ms => new Promise(r => setTimeout(r,ms));

function fake() {
  const log = [];
  return {log, closed:false, send(m){ log.push(JSON.parse(JSON.stringify(m))); }, close(){ this.closed = true; }};
}
function queue(wait = 40) {
  const rooms = [];
  const q = new Queue({wait, openRoom:async (mode,looks) => {
    rooms.push({mode,looks});
    return looks.map((_,i) => ({room:"r"+rooms.length,token:"t"+i}));
  }});
  return {q,rooms};
}
{ // Two singles players meet; modes never mix.
  const {q,rooms} = queue(), a = fake(), b = fake(), d = fake();
  q.join(a,{mode:"singles",look:{char:"ren"}});
  q.join(d,{mode:"doubles"});
  assert.equal(rooms.length,0);
  await q.join(b,{mode:"singles",look:{char:"nope",avatar:{skin:1}}});
  assert.equal(rooms[0].mode,"singles");
  assert.deepEqual(rooms[0].looks.map(l => l.char),["ren","nagi"]);
  assert.deepEqual(a.log.at(-1),{t:"match",room:"r1",token:"t0"});
  assert.deepEqual(b.log.at(-1),{t:"match",room:"r1",token:"t1"});
  await sleep(80);
  assert.deepEqual(d.log.at(-1),{t:"cpu"});       // nobody else came
  assert.ok(d.closed);
  assert.equal(q.waiting.length,0);
}
{ // Doubles starts at four at once, or short-handed after the wait.
  const {q,rooms} = queue(), four = [fake(),fake(),fake(),fake()];
  for (const c of four) await q.join(c,{mode:"doubles"});
  assert.equal(rooms[0].looks.length,4);
  const [a,b,gone] = [fake(),fake(),fake()];
  for (const c of [a,b,gone]) q.join(c,{mode:"doubles"});
  q.leave(gone);
  await sleep(80);
  assert.equal(rooms[1].looks.length,2);
  assert.equal(a.log.at(-1).t,"match");
  assert.ok(gone.log.every(m => m.t === "wait"));
}
{ // A room that cannot open must not strand anyone.
  const q = new Queue({wait:1000,openRoom:async () => { throw new Error("down"); }}), a = fake(), b = fake();
  q.join(a,{mode:"singles"});
  await q.join(b,{mode:"singles"});
  assert.deepEqual([a.log.at(-1),b.log.at(-1)],[{t:"cpu"},{t:"cpu"}]);
}

function party(mode, options) {
  const rooms = [];
  const p = new Party({mode, openRoom:async (m,looks,friends) => {
    assert.equal(friends,true);
    rooms.push({mode:m,looks});
    return looks.map((l,i) => l && {room:"r"+rooms.length,token:"t"+i});
  }, ...options});
  const enter = (char, key) => { const c = fake(); p.join(c,{look:{char},key}); return c; };
  const ready = async (...clients) => { for (const c of clients) await p.receive(c,{t:"ready",ready:true}); };
  return {p,rooms,enter,ready};
}
{ // Invitation codes: both ends agree on their shape, and the mode is part of it.
  for (const mode of ["singles","doubles"]) {
    const code = newPartyCode(mode);
    assert.ok(partyCode.test(code) && partyPattern.test(code));
    assert.equal(partyMode(code),mode);
    assert.equal(partyLink("wss://pickleball.solovate.co",code),"https://pickleball.solovate.co/?room="+code+"&openExternalBrowser=1");
  }
  assert.equal(String(partyCode),String(partyPattern));
  assert.notEqual(newPartyCode("singles"),newPartyCode("singles"));
}
{ // Friends start only when both agree, and a third person cannot squeeze in.
  const {p,rooms,enter,ready} = party("singles"), a = enter("ren");
  await ready(a);
  assert.equal(a.log.at(-1).members[0].ready,false);      // nobody to play with yet
  const b = enter("mio"), late = enter("kai");
  assert.deepEqual([late.log.at(-1),late.closed],[{t:"full"},true]);
  assert.deepEqual(b.log.at(-1).members.map(m => [m.look.char,m.side,m.you]),[["ren","P",false],["mio","C",true]]);
  await ready(a);
  assert.equal(rooms.length,0);
  await ready(b);
  assert.deepEqual(rooms[0].looks.map(l => l.char),["ren","mio"]);
  assert.deepEqual([a.log.at(-1),b.log.at(-1)],[{t:"match",room:"r1",token:"t0"},{t:"match",room:"r1",token:"t1"}]);
  assert.ok(a.closed && b.closed);
  // The same link works again for a rematch.
  const again = [enter("ren"),enter("mio")];
  await ready(...again);
  assert.equal(rooms.length,2);
}
{ // In doubles two friends may share a side; CPUs take the other seats.
  const {p,rooms,enter,ready} = party("doubles"), a = enter("ren"), b = enter("mio");
  await ready(a);
  await p.receive(b,{t:"team"});
  assert.ok(a.log.at(-1).members.every(m => m.side === "P" && !m.ready));   // agree again
  const c = enter("kai");
  await p.receive(c,{t:"team"});                           // that side is full
  assert.equal(c.log.at(-1).members[2].side,"C");
  p.leave(c);
  await ready(a,b);
  assert.deepEqual(rooms[0].looks.map(l => l && l.char),["ren",null,"mio",null]);
  const tickets = rooms[0].looks.map((l,i) => l && {look:l,token:"t"+i});
  const match = new Match({mode:"doubles",tickets,seed:2});
  const game = connect(match,"t0").game;
  assert.deepEqual([game.P,...game.sides.P.slice(1),...game.sides.C].map(x => x.person),[true,true,false,false]);
  assert.equal(game.sides.P[1].look.char,"mio");
}
{ // A phone that lost its connection takes its place back; forgotten tabs close.
  const {p,enter} = party("singles",{limit:40}), a = enter("ren","k1"), b = enter("mio","k2");
  const back = enter("hana","k1");
  assert.ok(a.closed);
  p.leave(a);                                              // the old socket closes late
  assert.deepEqual(back.log.at(-1).members.map(m => [m.look.char,m.you]),[["hana",true],["mio",false]]);
  p.receive(a,{t:"ready",ready:true});
  await sleep(80);
  assert.ok(b.closed && back.log.some(m => m.t === "expired"));
  assert.equal(p.members.length,0);
}
{ // A failure to open the match tells everyone.
  const {enter,ready} = party("singles",{openRoom:async () => { throw new Error("down"); }}), a = enter("ren"), b = enter("mio");
  await ready(a,b);
  assert.deepEqual([a.log.at(-1),b.log.at(-1)],[{t:"error"},{t:"error"}]);
}

const look = char => ({char});
const ticket = (token,char) => ({token,look:look(char)});
function connect(match, token) {
  const c = fake();
  const seat = match.connect(token,c);
  let clock = 0;
  const game = new RemoteGame(c.log.shift(),{send:m => match.receive(seat,JSON.parse(JSON.stringify(m))),now:() => clock});
  return {c,seat,game,step(dt){ clock += dt; for (const m of c.log.splice(0)) if (m.t === "s") game.receive(m); game.update(dt); }};
}
{ // Both ends of a doubles match agree, each seen from its own side.
  const match = new Match({mode:"doubles",tickets:[ticket("a","ren"),ticket("b","mio")],seed:5});
  assert.equal(match.connect("wrong",fake()),null);
  const a = connect(match,"a"), b = connect(match,"b");
  for (const {game} of [a,b]) { game.landscape = true; assert.equal(game.actors.length,4); }
  assert.equal(b.game.P.look.char,"mio");
  assert.equal(b.game.C.look.char,"ren");
  assert.deepEqual(match.game.actors.map(x => x.human),[true,false,true,false]);
  const points = {a:[],b:[]};
  let swipes = 0, specials = 0;
  for (let i = 0; i < 30*1200 && !match.done; i++) {
    match.tick(1/30);
    for (const [name,p] of Object.entries({a,b})) {
      p.step(1/30);
      const g = p.game;
      assert.ok(g.stage !== "serveWait" || g.server.side === g.rules.server);
      for (const e of g.drain()) {
        if (e.type === "point") points[name].push(e);
        if (e.special) specials++;
      }
      // Walk to the ball and swing, as a person would.
      const mine = g.stage === "live" && g.rules.lastHitter === "C" && g.claim === g.P;
      g.setStick(mine ? (g.ball.x-g.P.x)*2 : 0, mine ? (g.ball.z+.4-g.P.z)*2 : 0);
      const near = Math.hypot(g.ball.x-g.P.x,g.ball.z-g.P.z) < 1.6;
      if (g.stage === "serveWait" && g.server === g.P || mine && near && g.rules.bounces)
        if (i%6 === 0 && g.playerSwipe({dx:g.stage==="live"?0:-g.P.x*90,dy:-300,dur:.3,curv:0,H:800})) swipes++;
    }
  }
  for (let i = 0; i < 10; i++) { a.step(1/30); b.step(1/30); }
  for (const p of [a,b]) points[p === a ? "a" : "b"].push(...p.game.drain().filter(e => e.type === "point"));
  assert.ok(match.done && a.game.ended && b.game.ended);
  assert.ok(swipes > 5);
  assert.equal(points.a.length,points.b.length);
  points.a.forEach((e,i) => {
    const o = points.b[i];
    assert.notEqual(e.winner,o.winner);
    assert.deepEqual([e.score.P,e.score.C],[o.score.C,o.score.P]);
  });
  assert.equal(Math.max(...Object.values(points.a.at(-1).score)),5);
  console.log("Online doubles",points.a.at(-1).score,{points:points.a.length,swipes,specials});
}
for (const [side,index] of [["P",0],["P",1],["C",0],["C",1]]) {
  // Whatever the seat, the viewer is P[0] and the serve goes to the far diagonal.
  const view = viewFrom(side,index);
  assert.deepEqual([view.side(side),view.index(side,index)],["P",0]);
  const match = new Match({mode:"doubles",tickets:["a","b","c","d"].map(t => ticket(t,"nagi")),seed:9});
  const seat = match.seats.find(s => s.side === side && s.index === index);
  const p = connect(match,seat.token);
  for (let i = 0; i < 300; i++) { match.tick(1/30); p.step(1/30); }
  const {game} = p, real = match.game;
  assert.equal(game.P.z > 0,true);
  assert.equal(game.server,game.seats[match.seats.findIndex(s => s.actor === real.server)]);
  assert.equal(Math.sign(game.rules.serverX()),Math.sign(real.rules.serverX())*view.f);
  // With four people and no CPU, everyone is still told whose ball it is.
  let told = 0;
  for (const s of match.seats) if (!s.client) match.connect(s.token,fake());
  for (let i = 0; i < 600 && !told; i++) {
    match.tick(1/30); p.step(1/30);
    if (game.stage === "live" && game.rules.lastHitter === "C" && game.claimant("P")) told++;
    if (real.stage === "serveWait") real.playerSwipe({dx:-real.server.x*(real.server.side==="P"?90:-90),dy:-300,dur:.3,curv:0,H:800},real.server);
  }
  assert.ok(told || real.rules.server === side);
}
{ // Dropped players are replaced, may return, and an empty room closes.
  const match = new Match({mode:"singles",tickets:[ticket("a","kai"),ticket("b","hana")],seed:3});
  const a = connect(match,"a"), b = connect(match,"b");
  for (let i = 0; i < 150; i++) match.tick(1/30);
  match.disconnect(b.seat,b.c);
  assert.equal(b.seat.actor.human,false);
  for (let i = 0; i < 60; i++) { match.tick(1/30); a.step(1/30); }
  assert.equal(a.game.C.human,false);
  const again = fake();
  assert.ok(match.connect("b",again));
  assert.equal(b.seat.actor.human,true);
  // Idle people hand over to a CPU until they touch the controls again.
  for (let i = 0; i < 30*70 && a.seat.actor.human && !match.done; i++) match.tick(1/30);
  assert.equal(a.seat.actor.human,false);
  match.receive(a.seat,{t:"stick",x:1,z:0});
  assert.equal(a.seat.actor.human,true);
  match.receive(a.seat,{t:"swipe",dx:"x",dy:null});
  match.receive(a.seat,null);
  match.disconnect(a.seat,a.c);
  match.disconnect(b.seat,again);
  for (let i = 0; i < 330; i++) match.tick(1/30);
  assert.ok(match.done);
}
{ // Friends may swap X accounts after the match; only offers on both sides are shown.
  assert.deepEqual(["@Nagi_01"," https://x.com/nagi?s=21 ","＠nagi","twitter.com/nagi/status/1"].map(cleanHandle),["Nagi_01","nagi","nagi","nagi"]);
  for (const bad of ["","@","なぎ","a".repeat(16),"a b","javascript:x","https://evil.com/nagi",null,{},7]) assert.equal(cleanHandle(bad),null);

  const finished = (friends, mode = "singles", names = ["a","b"]) => {
    const match = new Match({mode,tickets:names.map(n => n && ticket(n,"ren")),friends,seed:4});
    const all = names.filter(Boolean).map(n => connect(match,n));
    match.receive(all[0].seat,{t:"swap",x:"early"});       // not before the end
    assert.equal(all[0].seat.handle,null);
    match.game.autoPlayer = true;
    for (let i = 0; i < 30*3000 && !match.done && !match.final; i++) match.tick(1/30);
    for (const p of all) { assert.equal(p.c.log.at(-1).stage,"gameOver"); p.c.log.length = 0; }
    const hear = () => { for (const p of all) for (const m of p.c.log.splice(0)) { assert.equal(m.t,"swap"); p.game.receiveSwap(m); } };
    const seen = p => { hear(); return p.game.swap.people.map(x => x.handle); };
    return {match,all,seen};
  };
  const random = finished(false);
  assert.ok(random.match.done && !random.all[0].game.swap);

  const {match,all:[a,b],seen} = finished(true);
  assert.equal(match.done,false);
  a.game.offerHandle("nagi_a");
  assert.equal(b.c.log.length,0);                          // b is not told
  assert.deepEqual(seen(a),[]);
  a.game.offerHandle(null);
  b.game.offerHandle("mio_b");
  assert.deepEqual([seen(a),seen(b)],[[],[]]);             // a took it back
  a.game.offerHandle("nagi_a");
  assert.deepEqual([seen(a),seen(b)],[["mio_b"],["nagi_a"]]);
  assert.equal(a.game.swap.people[0].actor,a.game.C);
  // b leaves, but a may have been in the background: it can still collect.
  match.receive(b.seat,{t:"bye"});
  match.disconnect(b.seat,b.c);
  match.tick(1/30);
  const back = fake();
  match.connect("a",back);
  assert.deepEqual(back.log.map(m => m.t),["hello","s","swap"]);
  assert.deepEqual(back.log[2].people,[{seat:1,x:"mio_b"}]);
  match.receive(a.seat,{t:"bye"});
  match.tick(1/30);
  assert.ok(match.done && match.seats.every(s => s.handle === null));
  assert.deepEqual(seen(a),["mio_b"]);

  { // Nothing swapped yet: a dropped phone is waited for, a person who left is not.
    const {match,all:[a,b]} = finished(true);
    a.game.offerHandle("nagi_a");
    match.disconnect(a.seat,a.c);
    b.game.offerHandle("mio_b");
    match.tick(1/30);
    assert.ok(!match.done && !b.c.log.length);             // never one-sided
    match.receive(b.seat,{t:"bye"});
    match.tick(1/30);
    assert.ok(match.done);
  }
  { // The browser side reconnects by itself, repeats the offer and shows no second result.
    const {match,all:[,b]} = finished(true);
    const real = globalThis.WebSocket, sockets = [];
    let reachable = true;
    globalThis.WebSocket = class {
      constructor() {
        this.readyState = 0; sockets.push(this);
        queueMicrotask(() => {
          if (!reachable) return this.drop(1006);
          this.readyState = 1;
          this.end = {send:m => queueMicrotask(() => this.onmessage({data:JSON.stringify(m)})), close:() => this.drop(1000)};
          this.seat = match.connect("a",this.end);
        });
      }
      send(text) { match.receive(this.seat,JSON.parse(text)); }
      close() { this.drop(1000); }
      drop(code) {
        if (this.readyState === 3) return;
        this.readyState = 3;
        if (this.seat) match.disconnect(this.seat,this.end);
        this.onclose({code});
      }
    };
    try {
      const game = await joinRoom("ws://test");
      assert.equal(game.buffer.length,1);
      game.offerHandle("nagi_a");
      reachable = false;
      sockets.at(-1).drop(1006);
      assert.equal(game.swap.linked,false);
      b.game.offerHandle("mio_b");
      assert.equal(b.c.log.length,0);
      reachable = true;
      await sleep(900);
      assert.ok(game.swap.linked && game.swap.open);
      assert.deepEqual(game.swap.people.map(p => p.handle),["mio_b"]);
      assert.deepEqual(b.c.log.at(-1).people,[{seat:0,x:"nagi_a"}]);
      game.resume();                                       // back from another app
      await sleep(10);
      assert.ok(game.swap.linked && match.seats[0].client);
      assert.equal(game.buffer.length,1);
      const count = sockets.length;
      match.finish();
      sockets.at(-1).drop(1000);                           // the room closed
      await sleep(800);
      assert.ok(!game.swap.open && sockets.length === count);
    } finally { globalThis.WebSocket = real; }
  }
  // In doubles a third friend who did not press sees nothing and is not named.
  const four = finished(true,"doubles",["a","b","c",null]), [p,q,r] = four.all;
  p.game.offerHandle("pp"); q.game.offerHandle("qq");
  assert.equal(r.c.log.length,0);
  assert.deepEqual([four.seen(p),four.seen(q),four.seen(r)],[["qq"],["pp"],[]]);
  for (let i = 0; i < 30*(Match.swapFor+1); i++) four.match.tick(1/30);
  assert.ok(four.match.done && four.match.seats.every(s => s.handle === null));
}
{
  const at = url => serverBase(new URL(url));
  assert.equal(at("https://pickleball.solovate.co/?src=x"),"wss://pickleball.solovate.co");
  assert.equal(at("http://localhost:8787/"),"ws://localhost:8787");
  assert.equal(at("https://localhost/"),"wss://pickleball.solovate.co");   // Capacitor on Android
  assert.equal(at("file:///x/index.html"),null);
}
{ // Links opened inside an app get different advice.
  const {inAppBrowser, outsideLink} = require("../js/browser.js"), iphone = "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) ";
  assert.equal(inAppBrowser(iphone+"Mobile/15E148 Twitter for iPhone/10.5"),"X");
  assert.equal(inAppBrowser(iphone+"Mobile/15E148 Safari Line/14.0"),"LINE");
  assert.equal(inAppBrowser(iphone+"Version/18.0 Mobile/15E148 Safari/604.1"),null);
  assert.equal(inAppBrowser(iphone+"CriOS/140.0 Mobile/15E148 Safari/604.1"),null);
  assert.equal(inAppBrowser(iphone+"Mobile/15E148"),"アプリ");
  const android = "Mozilla/5.0 (Linux; Android 15; Pixel 9; wv) AppleWebKit/537.36 Chrome/140.0 Mobile Safari/537.36";
  assert.equal(inAppBrowser(android),"アプリ");
  assert.equal(inAppBrowser(android.replace("; wv","")),null);
  const url = "https://pickleball.solovate.co/?src=x&room=sabcdefgh23";
  assert.equal(outsideLink(url,"X",iphone),"x-safari-"+url);
  assert.equal(outsideLink(url,"LINE",iphone),url+"&openExternalBrowser=1");
  assert.match(outsideLink(url,"X",android),/^intent:\/\/pickleball\.solovate\.co\/\?src=x&room=sabcdefgh23#Intent;scheme=https;.*;end$/);
}
console.log("Online play passed");
