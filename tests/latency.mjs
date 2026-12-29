// Can people still hit the ball over a slow connection?
// A person at a phone: sees only what is drawn, walks to the ball, and swipes
// as it comes into comfortable range. Same person offline and over a network.
import {createRequire} from "node:module";
import assert from "node:assert/strict";
import {Match} from "../worker/match.mjs";
const require = createRequire(import.meta.url);
const {RemoteGame} = require("../js/net.js"), sim = require("../js/sim.js");
const dt=1/60, gauss=r=>Math.sqrt(-2*Math.log(r()+1e-9))*Math.cos(6.283*r());
function person(rng,manual){
  let last=null,swung=false,plan=0; const st={chances:0,returned:0,swings:0};
  return {st,act(g){
    g.landscape=manual;
    if(g.stage==="serveWait"&&g.server===g.P){ if(rng()<.03)g.playerSwipe({dx:-g.P.x*90,dy:-300,dur:.3,curv:0,H:800}); g.setStick(0,0); return; }
    if(g.stage!=="live"){ last=null; g.setStick(0,0); return; }
    const inc=g.rules.lastHitter==="C", b=g.ball, me=g.P;
    if(!inc){ last=null; g.setStick(0,0); return; }
    if(last===null){ last=1; swung=false; plan=gauss(rng)*.04; st.chances++; }
    // where the ball will be hittable
    const c=sim.copyBall(b); let t=0,bn=g.rules.bounces,spot=null;
    for(;t<2.5;t+=1/60){ const e=sim.stepBall(c); if(e?.type==="bounce"&&++bn>1)break; if(bn&&c.z>.5&&(c.vy<0&&c.y<1.1||c.z>6.8)){spot={x:c.x,z:c.z,t};break;} }
    if(spot){ const dx=spot.x-me.x, dz=Math.min(spot.z+.35,7.4)-me.z, d=Math.hypot(dx,dz); if(manual)d>.25?g.setStick(dx/Math.max(d,.6),dz/Math.max(d,.6)):g.setStick(0,0);
      if(!swung&&spot.t<=.06+plan){ swung=true; st.swings++; g.playerSwipe({dx:-me.x*25,dy:-330,dur:.3,curv:0,H:800}); } }
    else if(manual)g.setStick(0,0);
  }};
}
function offline(seed,manual){ const g=new sim.Game({seed,volleyMode:1,firstServer:seed%2?"P":"C"}); const p=person(sim.seededRandom(seed+9),manual);
  for(let i=0;i<60*400&&g.stage!=="gameOver";i++){ g.landscape=manual; g.update(dt); p.act(g); for(const e of g.drain()) if(e.type==="hit"&&e.who==="P")p.st.returned++; if(g.stage==="pointOver")g.next(); } return p.st; }
function online(seed,rtt,jit,manual){
  const rng=sim.seededRandom(seed+77), m=new Match({mode:"singles",friends:false,seed,tickets:[{token:"a",look:{char:"nagi"}},{token:"b",look:{char:"nagi"}}]});
  let now=0, last=null, worst=0, shown=0, missed=0, held=null; const down=[],up=[]; let ld=0,lu=0; // ordered delivery
  const d=()=>rtt/2+jit*Math.abs(gauss(rng));
  const c={send(x){ ld=Math.max(ld,now+d()); down.push([ld,JSON.stringify(x)]) },close(){}};
  const seat=m.connect("a",c); m.connect("b",{send(){},close(){}}); m.seats[1].actor.human=false; // the other side is a CPU
  const hello=JSON.parse(down.shift()[1]);
  const g=new RemoteGame(hello,{send:x=>{lu=Math.max(lu,now+d());up.push([lu,JSON.stringify(x)])},now:()=>now});
  const p=person(sim.seededRandom(seed+9),manual); let acc=0, trueHits=0;
  for(let i=0;i<60*400&&!m.done;i++){ now+=dt; acc+=dt;
    while(up.length&&up[0][0]<=now)m.receive(seat,JSON.parse(up.shift()[1]));
    if(acc>=1/30){acc-=1/30;m.tick(1/30); }
    while(down.length&&down[0][0]<=now){const x=JSON.parse(down.shift()[1]); if(x.t==="s"){for(const e of x.e)if(e.type==="hit"&&e.who==="P")trueHits++;g.receive(x)} else if(x.t==="pong")g.receivePong(x);}
    g.landscape=manual; g.update(dt); g.drain();
    // How far the ball moves on screen between two frames, and strokes that never happened.
    if(g.stage==="live"&&last)worst=Math.max(worst,Math.hypot(g.ball.x-last.x,g.ball.y-last.y,g.ball.z-last.z));
    last=g.stage==="live"?{...g.ball}:null;
    if(g.strike&&!held){shown++;held=g.strike}
    if(held&&!g.strike){if(g.stage==="live"&&g.history.at(-1).h===held.h)missed++;held=null}
    p.act(g); }
  return {...p.st,returned:trueHits,worst,shown,missed}; }
function rate(play, games){
  const all=Array.from({length:games},(_,k)=>play(k+1)), total=key=>all.reduce((n,r)=>n+(r[key]||0),0);
  return {hit:total("returned")/total("chances"), missed:total("missed")/Math.max(1,total("shown")), jump:Math.max(...all.map(r=>r.worst||0))};
}
const only=process.argv[2], games=+process.argv[3]||3;
for (const manual of [true,false]) {
  const name=manual?"manual":"auto";
  if (only && only!==name) continue;
  const base=rate(k=>offline(k,manual),games);
  console.log("Latency",name,"offline",base.hit.toFixed(2));
  for (const [trip,jitter] of [[.06,.01],[.12,.02],[.2,.04]]) {
    const r=rate(k=>online(k,trip,jitter,manual),games);
    console.log("  "+trip*1000+"ms",{hit:+r.hit.toFixed(2),falseStrokes:+r.missed.toFixed(3),jump:+r.jump.toFixed(2)});
    assert.ok(r.hit>base.hit-.17,"a swipe must connect as it does offline");
    assert.ok(r.missed<.08,"strokes shown but not made");
    assert.ok(r.jump<1.3,"the ball jumped");
  }
}
