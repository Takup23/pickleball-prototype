// Doubles rules, teamwork, characters and avatars.
import assert from "node:assert/strict";
import { createRequire } from "node:module";
const require = createRequire(import.meta.url);
const {Game, Rules, court} = require("../js/sim.js");
const {characters, character, skills, options, cleanLook, randomLook} = require("../js/roster.js");

{ // 0-0-2, partners swap only after scoring, both teammates serve, then side out.
  const r = new Rules({target:5,winBy:1,doubles:true});
  const now = () => [r.server,r.serverIndex,r.serverNumber,r.serverSide(),r.preServe().call];
  assert.deepEqual(now(),["P",0,2,"right","0-0-2"]);
  assert.equal(r.award("P","out","C").kind,"point"); r.nextPoint();
  assert.deepEqual(now(),["P",0,2,"left","1-0-2"]);
  assert.equal(r.award("C","out","P").kind,"sideout"); r.nextPoint();
  assert.deepEqual(now(),["C",0,1,"right","0-1-1"]);
  assert.equal(r.receiverIndex,1);              // P's players are swapped now
  assert.equal(r.award("P","net","C").kind,"secondServer"); r.nextPoint();
  assert.deepEqual(now(),["C",1,2,"left","0-1-2"]);
  assert.equal(r.receiverIndex,0);
  assert.equal(r.award("P","net","C").kind,"sideout"); r.nextPoint();
  // Whoever stands on the right starts the new service turn.
  assert.deepEqual(now(),["P",1,1,"right","1-0-1"]);
  assert.deepEqual(r.score,{P:1,C:0});
}
for (const firstServer of ["P","C"]) {
  const g = new Game({doubles:true,firstServer});
  assert.equal(g.actors.length,4);
  assert.ok(g.server.x*g.receiver.x < 0 && g.server.z*g.receiver.z < 0);   // diagonal
  assert.ok(g.server.x*g.partner(g.server).x < 0);
  assert.ok(Math.abs(g.partner(g.receiver).z) < 3.2);
}

{ // A CPU teammate leaves the person's side to them, even when they stand deep.
  const taken = {own:[0,0],mate:[0,0]};
  for (let seed = 1; seed <= 8; seed++) {
    const g = new Game({level:"normal",doubles:true,autoPlayer:true,volleyMode:1,seed});
    const me = g.P;
    me.manualInput = true;
    let ball = null, since = 0;
    for (let i = 0; i < 30000 && g.stage !== "gameOver"; i++) {
      const mine = g.stage === "live" && g.rules.lastHitter === "C" && g.claimant("P") === me;
      const spot = mine && since > .3 ? g.plan(me) : null;
      const x = (spot ? spot.x : mine ? me.x : me.lane*1.45)-me.x, z = (spot ? spot.z+.4 : mine ? me.z : 6.2)-me.z;
      const d = Math.hypot(x,z);
      me.stick = g.stage === "live" && d > .12 ? {x:x/d,z:z/d} : {x:0,z:0};
      since += 1/60;
      g.update(1/60);
      for (const e of g.drain()) {
        if (e.type === "hit" && e.who === "P" && ball) { taken[ball][e.by]++; ball = null; }
        if ((e.type === "hit" || e.type === "serve") && e.who === "C") since = 0;
        if (e.type === "hit" && e.who === "C") {
          const at = (g.plan(me) || g.ball).x*me.lane;
          ball = at > .5 ? "own" : at < -.5 ? "mate" : null;
        }
        if (e.type === "point") ball = null;
      }
      if (g.stage === "pointOver") g.next();
    }
  }
  const share = ([person,cpu]) => cpu/(person+cpu);
  assert.ok(taken.own[0] > 40 && share(taken.own) < .1,`CPU teammate poaches ${JSON.stringify(taken)}`);
  assert.ok(share(taken.mate) > .8,`CPU teammate leaves its own side ${JSON.stringify(taken)}`);
  console.log("CPU teammate",taken);
}

for (const level of ["easy","normal"]) {
  const g = new Game({level,doubles:true,autoPlayer:true,volleyMode:1,seed:11});
  const hits = {P0:0,P1:0,C0:0,C1:0}, servers = new Set();
  let last = null, rallies = 0, crowding = 0, frames = 0, returned = false;
  for (let i = 0; i < 60000 && g.stage !== "gameOver"; i++) {
    const receiver = g.receiver;
    g.update(1/60);
    for (const e of g.drain()) {
      if (e.type === "serve") { servers.add(e.who+e.by); last = e.who; returned = false; }
      if (e.type === "hit") {
        assert.notEqual(e.who,last);
        if (!returned) assert.equal(g.sides[e.who][e.by],receiver);
        returned = true; last = e.who; hits[e.who+e.by]++;
      }
      if (e.type === "point") { rallies++; assert.notEqual(e.key,"kitchenVolley"); }
    }
    if (g.stage === "live") for (const [a,b] of Object.values(g.sides)) {
      frames++;
      if (Math.hypot(a.x-b.x,a.z-b.z) < .6) crowding++;
      assert.ok(Math.abs(a.x) < 7 && Number.isFinite(a.z));
    }
    if (g.stage === "pointOver") g.next();
  }
  assert.equal(g.stage,"gameOver");
  assert.ok(Object.values(hits).every(n => n > 3),JSON.stringify(hits));
  assert.ok(servers.size >= 3);
  assert.ok(crowding/frames < .03,"Teammates overlap");
  console.log("Doubles",level,g.rules.score,{rallies,...hits,crowding:(crowding/frames).toFixed(3)});
}

// Seats on the far side steer and aim from their own point of view.
{
  const g = new Game({firstServer:"C",players:{C:[{human:true}]}});
  g.C.manualInput = true;
  const x = g.C.x;
  g.setStick(1,0,g.C);                          // their right is -x
  g.update(.05);
  assert.ok(g.C.x < x || Math.abs(g.C.x) <= .25);
  g.update(.1); g.update(.1);
  assert.equal(g.stage,"serveWait");            // a person serves when ready
  g.setStick(0,0,g.C);
  assert.ok(g.playerSwipe({dx:-g.C.x*-120,dy:-300,dur:.3,curv:0,H:800},g.C));
  for (let i = 0; i < 150 && !g.rules.bounces; i++) g.update(1/60);
  assert.equal(g.rules.bounces,1);
  assert.ok(g.ball.z > 0);
}
{ // A held serve is released once the online clock runs out.
  const g = new Game({serveClock:3});
  for (let i = 0; i < 29; i++) g.update(.1);
  assert.equal(g.stage,"serveWait");
  for (let i = 0; i < 10; i++) g.update(.1);
  assert.equal(g.stage,"live");
}

for (const [id,skill] of Object.entries(skills)) {
  // From anywhere sensible, a signature shot should usually be legal.
  let good = 0, total = 0;
  for (const side of ["P","C"]) for (const x of [-2,0,2]) for (const z of [2.6,4.5,6.8]) for (const y of [.6,1]) for (const dx of [-120,120]) {
    const f = side === "P" ? 1 : -1;
    const g = new Game({seed:3,volleyMode:1,firstServer:side === "P" ? "C" : "P",
      players:{P:[{human:side==="P",skill}],C:[{human:side==="C",skill}]}});
    const me = g.sides[side][0];
    g.stage = "live";
    Object.assign(g.rules,{phase:"rally",lastHitter:side==="P"?"C":"P",bounces:1,hits:4});
    Object.assign(me,{x:x*f,z:z*f,charge:1});
    Object.assign(g.ball,{x:x*f,y,z:(z-.3)*f,vx:0,vy:0,vz:0});
    g.playerSwipe({dx,dy:-300,dur:.25,curv:0,H:800},me);
    g.tryHits();
    const hit = g.drain().find(e => e.type === "hit");
    assert.equal(hit.special,skill);
    assert.equal(me.charge,0);
    total++;
    const at = hit.landing;
    if (at && Math.abs(at.x) <= court.halfW && at.z*f < 0 && Math.abs(at.z) <= court.halfL) good++;
  }
  console.log("Skill",id,good+"/"+total);
  assert.ok(good/total >= .9,id+" misses too often");
}

assert.equal(new Set(characters.map(c => c.id)).size,characters.length);
for (const c of characters) {
  assert.ok(skills[c.skill]);
  assert.ok(Math.abs(["speed","power","control","reach"].reduce((sum,k) => sum+c.stats[k],0)-4) < .06,c.id+" is out of balance");
  assert.deepEqual(cleanLook({char:c.id}).avatar,c.avatar);       // defaults are valid options
}
const custom = cleanLook({char:"mio",avatar:{hair:"curly",skin:"<script>",top:123,extra:1}});
assert.equal(custom.avatar.hair,"curly");
assert.equal(custom.avatar.skin,character("mio").avatar.skin);
assert.deepEqual(Object.keys(custom.avatar).sort(),Object.keys(options).sort());
assert.equal(cleanLook("bad").char,characters[0].id);
assert.notEqual(randomLook(() => 0,["nagi"]).char,"nagi");
{ // Control tightens the aim of the CPU too, in singles as in doubles.
  const miss = (doubles, control) => {
    let total = 0;
    for (let seed = 1; seed <= 400; seed++) {
      const stats = {speed:1,power:1,control,reach:1};
      const g = new Game({level:"normal",doubles,seed,players:{C:doubles ? [{stats},{stats}] : [{stats}]}});
      let shot = null;
      g.doHit = (who,s) => { shot = s; };
      g.stage = "live"; g.t = 5; g.lastHitTime = 0; g.claim = g.C;
      Object.assign(g.rules,{lastHitter:"P",hits:4,bounces:1});
      Object.assign(g.ball,{x:g.C.x,y:.8,z:g.C.z,vy:-1});
      assert.ok(g.tryCpu(g.C));
      total += Math.abs(shot.target.x) > court.halfW || shot.target.z < .3 || shot.forceNet ? 1 : 0;
    }
    return total;
  };
  for (const doubles of [false,true]) assert.ok(miss(doubles,.8) > miss(doubles,1.3),"CPU ignores control");
}
{ // The moon lob is awkward to return, once, and only for the next shot.
  const g = new Game({seed:3,players:{P:[{stats:character("kai").stats,skill:skills.moonLob,human:true}]}});
  g.stage = "live"; g.P.charge = 1;
  Object.assign(g.rules,{lastHitter:"C",hits:4,bounces:1});
  Object.assign(g.ball,{x:g.P.x,y:.9,z:g.P.z});
  const plain = {target:{x:1,z:-4},speed:10,T:20,S:0,kind:"drive"};
  g.doHit("P",plain);
  assert.equal(g.pressure,skills.moonLob.pressure);
  g.rules.bounces = 1;
  g.doHit("C",{...plain,target:{x:1,z:4}});
  assert.equal(g.pressure,1);
}

console.log("Doubles and characters passed");
