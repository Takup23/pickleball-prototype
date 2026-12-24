// Drive matchmaking and the server-run match with in-memory clients.
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { Queue, Match } from "../worker/match.mjs";
const require = createRequire(import.meta.url);
const {RemoteGame, viewFrom, serverBase} = require("../js/net.js");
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
{
  const at = url => serverBase(new URL(url));
  assert.equal(at("https://pickleball.solovate.co/?src=x"),"wss://pickleball.solovate.co");
  assert.equal(at("http://localhost:8787/"),"ws://localhost:8787");
  assert.equal(at("https://localhost/"),"wss://pickleball.solovate.co");   // Capacitor on Android
  assert.equal(at("file:///x/index.html"),null);
}
console.log("Online play passed");
