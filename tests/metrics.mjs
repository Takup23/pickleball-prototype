// Reproduce first visit, reload, replay and late exits without writing to Firestore.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
const html=readFileSync(new URL("../index.html",import.meta.url),"utf8");
const code=html.slice(html.indexOf("function createMetrics()"),html.indexOf("const metrics=createMetrics()"));
const store=new Map(), totals={};
function visit(query,referrer=""){
  const hooks={};
  const page={
    document:{referrer,addEventListener:(name,fn)=>hooks[name]=fn},
    window:{__pb:{}},location:{protocol:"https:"},hi:new URLSearchParams(query),
    jt:{stage:"live",level:"normal"},co:{},Ku:()=>null,bu:()=>"",Su:(_,path)=>path,
    G0:["yes","maybe","no"],addEventListener:(name,fn)=>hooks[name]=fn,
    localStorage:{getItem:key=>store.get(key),setItem:(key,value)=>store.set(key,value)},
    async Yl(_,req){
      const w=req.body.writes[0], path=w.update.name;
      const out=totals[path]??={};
      for(const {fieldPath,increment} of w.updateTransforms)out[fieldPath]=(out[fieldPath]||0)+Number(increment.integerValue);
      return true;
    }
  };
  return {m:runInNewContext(code+"\ncreateMetrics()",page),page,hooks};
}
const {m,page,hooks}=visit("src=x");
m.serve();m.serve();m.tick(3);
page.document.hidden=true;
hooks.visibilitychange();m.tick(60);hooks.pagehide();
page.document.hidden=false;
m.tick(7);m.finish(true);m.share();m.survey("yes");
page.jt.level="hard";
m.serve();m.finish(false);m.serve();m.finish(true);
visit("","https://t.co/").m.serve();
assert.deepEqual(totals["playStats/x"],{views:2,visitors:1,plays:2,players:1,matches:4,normal:2,hard:2,completed:2,replays:1,seconds:10,yes:1,shareOpens:1});
visit("src=share","https://t.co/");
assert.equal(totals["playStats/share"].views,1);
visit("qa=1").m.serve();
assert.equal(totals["playStats/other"],undefined);
console.log("Anonymous metrics passed");
