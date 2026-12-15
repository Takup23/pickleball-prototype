// Test the bundled simulation without starting WebGL or analytics.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";

const html = readFileSync(new URL("../index.html", import.meta.url), "utf8");
const start = html.indexOf("\nvar xt = {");
const end = html.indexOf("\nvar co = {", start);
assert.ok(start >= 0 && end > start, "Simulation boundaries changed");
const Game = runInNewContext(html.slice(start, end) + "\nlo");

const serve = new Game({seed: 32});
assert.ok(serve.playerSwipe({dx: -145, dy: -340, dur: .1, H: 800, curv: 0}));
assert.equal(serve.stage,"toss");
assert.ok(serve.ball.x<serve.P.x && serve.ball.z<serve.P.z);
const releaseHeight=serve.ball.y;
serve.update(.1);
assert.ok(serve.ball.y>releaseHeight);
assert.equal(serve.playerSwipe({dy:-100}),false);
assert.equal(serve.drain().some(e=>e.type==="serve"),false);
serve.update(.1);
serve.update(.1);
assert.ok(serve.ball.x>serve.P.x && serve.ball.y<releaseHeight);
while (serve.stage==="toss" && serve.t<.4) serve.step();
assert.ok(Math.abs(serve.ball.x-serve.P.x-.64)<1e-8);
assert.ok(Math.abs(serve.ball.z-serve.P.z+.3)<1e-8);
assert.ok(Math.abs(serve.ball.y-1.06)<1e-8);
assert.equal(serve.drain().filter(e=>e.type==="serve").length,1);
assert.ok(serve.ball.vz<0);
const cpu=new Game({firstServer:"C"});
assert.ok(cpu.ball.x>cpu.C.x && cpu.ball.z>cpu.C.z);
cpu.cpuServeAt=0;
cpu.update(.1);
assert.equal(cpu.stage,"toss");
for(let i=0;i<3;i++)cpu.update(.1);
assert.ok(cpu.ball.vz>0 && cpu.ball.x<cpu.C.x);
let apex = 0;
for (let i = 0; i < 120 && !serve.rules.bounces; i++) {
  serve.update(1/60);
  apex = Math.max(apex, serve.ball.y);
}
assert.ok(apex < 3.6);
assert.equal(serve.rules.bounces, 1);
assert.equal(serve.stage, "live");

for (const level of ["easy", "normal", "hard"]) {
  const game = new Game({level, autoPlayer: true, seed: 77});
  let rallies = 0, returns = 0, specials = 0;
  for (let i = 0; i < 30000 && game.stage !== "gameOver"; i++) {
    game.update(.05);
    for (const event of game.drain()) {
      if (event.type === "hit" && event.who === "P") returns++;
      if (event.special) {
        assert.equal(event.who,"P");
        assert.equal(event.type,"hit");
        specials++;
      }
      if (event.type === "point") rallies++;
    }
    for (const value of Object.values(game.ball)) assert.ok(Number.isFinite(value));
    if (game.stage === "pointOver") game.next();
  }
  assert.equal(game.stage, "gameOver");
  assert.ok(returns > 0 && specials > 0);
  const {P, C} = game.rules.score;
  assert.ok(Math.max(P, C) === 5 && Math.min(P, C) <= 4);
  console.log(level, {P, C, rallies, returns, specials});
  game.next();
  assert.equal(game.stage, "serveWait");
  assert.equal(game.rules.score.P + game.rules.score.C, 0);
}

const human = new Game({level:"normal",seed:32});
human.landscape = true;
human.setStick(-1,1);
assert.ok(Math.hypot(human.stick.x,human.stick.z)<=1);
for(let i=0;i<20;i++) human.update(.1);
assert.equal(human.P.x,.25);
assert.equal(human.P.z,7.5);
human.playerSwipe({dx:-120,dy:-310,dur:.16,curv:0,H:800});
for(let i=0;i<4;i++) human.update(.1);
human.setStick(0,-1);
human.update(.1);
assert.ok(human.P.z<7);
human.setStick(0,0);
const stopped=human.P.z;
human.update(.1);
assert.equal(human.P.z,stopped);
human.setLevel("hard");
assert.equal(human.timingWindow,.24);
human.landscape=false;
assert.equal(human.manual,false);
human.landscape=true;
human.setLevel("easy");
assert.equal(human.manual,false);

for(const [kind,dy,dur,y] of [["lob",-350,.6,.9],["drop",-100,.2,.9],["smash",-400,.1,1.6],["drive",-300,.2,.8]]){
  const game=new Game({firstServer:"C",seed:40});
  game.landscape=true;
  game.stage="live";
  Object.assign(game.rules,{lastHitter:"C",bounces:1,hits:3});
  Object.assign(game.ball,{x:game.P.x,z:game.P.z-.3,y});
  game.playerSwipe({dx:0,dy,dur,curv:0,H:800});
  game.tryHits();
  assert.equal(game.drain().find(e=>e.type==="hit")?.kind,kind);
  assert.ok(game.ball.vz<0);
  if(kind==="lob") assert.ok(game.ball.vy>7);
}

const foldable = new Game();
foldable.widePortrait = true;
assert.equal(foldable.manual,true);
foldable.setLevel("easy");
assert.equal(foldable.manual,false);
foldable.setLevel("hard");
assert.equal(foldable.manual,true);
foldable.widePortrait = false;
assert.equal(foldable.manual,false);

// At 4–4, losing serve alone cannot end the match.
for (const server of ["P","C"]) {
  const rules = new Game({firstServer:server}).rules;
  rules.score.P = rules.score.C = 4;
  const receiver = server === "P" ? "C" : "P";
  const turnover = rules.award(receiver,"out",server);
  assert.equal(turnover.kind,"sideout");
  assert.ok(!turnover.gameOver);
  assert.equal(rules.score[receiver],4);
  rules.nextPoint();
  const final = rules.award(receiver,"out",server);
  assert.ok(final.gameOver);
  assert.equal(rules.score[receiver],5);
}

// Touch input stays neutral near center and rejects small off-axis drift.
const vector = runInNewContext(html.slice(html.indexOf("function stickVector("),
  html.indexOf("function readStick(")) + "\nstickVector");
for (const width of [92,109,158]) {
  const input = (x,z) => vector(x*width,z*width,width);
  assert.deepEqual([...input(.06,-.06)],[0,0]);
  assert.equal(input(.35,-.05)[1],0);
  assert.equal(input(.03,-.25)[0],0);
  assert.ok(Math.abs(input(.23,0)[0]-.5)<1e-9);
  const [x,z] = input(-.6,.6);
  assert.ok(x<0 && z===-x && Math.abs(Math.hypot(x,z)-1)<1e-9);
}
const assisted = new Game({level:"normal"});
assisted.stage="live";
assisted.pending={};
assisted.rules.lastHitter="C";
Object.assign(assisted.P,{x:0,z:4});
Object.assign(assisted.ball,{x:-.5,y:1,z:3});
assisted.setStick(1,0);
assisted.moveManual();
assert.ok(assisted.P.x>0);
assert.equal(assisted.P.z,4);
assisted.setStick(0,0);
assisted.moveManual();
assert.ok(assisted.P.z<4);

// Charge only from actual rally movement. A blocked stick and pre-serve
// positioning must not farm charge or spend it.
const runner = new Game({level:"normal"});
runner.landscape=true;
runner.setStick(-1,0);
runner.update(.1);
assert.equal(runner.charge,0);
runner.stage="live";
runner.P.x=-4.05;
runner.movePlayers();
assert.equal(runner.charge,0);
runner.setStick(1,0);
runner.movePlayers();
assert.ok(Math.abs(runner.charge*runner.skill.distance-(runner.P.x+4.05))<1e-9);
for(let i=0;i<900;i++){
  if(Math.abs(runner.P.x)>3.9) runner.setStick(-Math.sign(runner.P.x),0);
  runner.movePlayers();
}
assert.equal(runner.charge,1);
runner.setupPoint();
runner.playerSwipe({dx:-145,dy:-340,dur:.1,H:800,curv:0});
assert.equal(runner.charge,1);
for(let i=0;i<4;i++) runner.update(.1);
Object.assign(runner.ball,{x:0,z:-5,y:1});
runner.rules.bounces=1;
runner.doHit("C",{kind:"drive",speed:15,T:0,S:0,target:{x:1,z:5}});
assert.equal(runner.charge,1);
runner.newGame();
assert.equal(runner.charge,0);

function returnShot(charge,options={},fault=false) {
  const g=new Game({seed:42,...options});
  g.landscape=true;
  g.stage="live";
  g.volleyMode=2;
  g.charge=charge;
  Object.assign(g.rules,{phase:"rally",lastHitter:"C",bounces:fault?0:1,hits:3});
  Object.assign(g.P,{x:0,z:fault?1:6});
  Object.assign(g.ball,{x:0,y:1,z:g.P.z-.2});
  g.playerSwipe({dx:60,dy:-320,dur:.24,curv:0,H:800});
  g.tryHits();
  const hit=g.drain().find(e=>e.type==="hit");
  return {g,hit,speed:Math.hypot(g.ball.vx,g.ball.vy,g.ball.vz)};
}
const normal=returnShot(.99), special=returnShot(1);
assert.equal(normal.hit.special,null);
assert.equal(normal.g.charge,.99);
assert.ok(special.speed>normal.speed);
assert.ok(special.hit.landing.x>0 && special.hit.landing.z < -4 && special.hit.landing.z > -6.7);
assert.equal(special.hit.special.name,"パシフィックドライブ");
assert.equal(special.g.charge,0);
assert.equal(returnShot(1,{},true).g.charge,1);
const custom={name:"test",distance:12,apply:shot=>({...shot,kind:"lob"})};
assert.equal(returnShot(1,{skill:custom}).hit.kind,"lob");
console.log("Special shot speed (m/s)",normal.speed,special.speed);

// While waiting for a bounce, assist must never pin the player at the net.
for(const [x,z] of [[0,.25],[.2,0],[-.2,0],[0,1]]) {
  const g=new Game({level:"normal",volleyMode:1});
  g.landscape=true;
  g.stage="live";
  Object.assign(g.rules,{phase:"rally",lastHitter:"C",hits:2,bounces:0});
  Object.assign(g.P,{x:0,z:.45});
  Object.assign(g.ball,{x:0,z:.05,y:1.1,vz:1});
  g.playerSwipe({dx:0,dy:-75,dur:.2,H:800,curv:0});
  g.setStick(x,z);
  for(let i=0;i<24;i++)g.step();
  assert.ok(Math.abs(g.P.z-(.45+z*.58))<1e-8);
  assert.ok(Math.abs(g.P.x-x*.58)<1e-8);
}
for(const side of [-1,1]){
  const g=new Game({seed:40});
  g.landscape=true;
  g.stage="live";
  Object.assign(g.rules,{phase:"rally",lastHitter:"C",hits:4,bounces:1});
  Object.assign(g.P,{x:0,z:2.4});
  Object.assign(g.ball,{x:side*.38,z:1.88,y:.58});
  g.playerSwipe({dx:0,dy:-80,dur:.2,H:800,curv:0});
  g.tryHits();
  const hit=g.drain().find(e=>e.type==="hit");
  assert.equal(hit.kind,"dink");
  assert.equal(g.P.stroke.side,side*.38);
  assert.ok(hit.landing.z<0 && hit.landing.z>-2.134);
  g.newGame();
  assert.equal(g.P.stroke,null);
}
