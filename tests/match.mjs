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
  let rallies = 0, returns = 0;
  for (let i = 0; i < 30000 && game.stage !== "gameOver"; i++) {
    game.update(.05);
    for (const event of game.drain()) {
      if (event.type === "hit" && event.who === "P") returns++;
      if (event.type === "point") rallies++;
    }
    for (const value of Object.values(game.ball)) assert.ok(Number.isFinite(value));
    if (game.stage === "pointOver") game.next();
  }
  assert.equal(game.stage, "gameOver");
  assert.ok(returns > 0);
  const {P, C} = game.rules.score;
  assert.ok(Math.max(P, C) === 5 && Math.min(P, C) <= 4);
  console.log(level, {P, C, rallies, returns});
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
