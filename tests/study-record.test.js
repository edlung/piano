import assert from "node:assert/strict";
import {progressCells,restoreCells,resumeOptions,newestRoute} from "../apps/web/src/studio/study-record.js";
import {reviewDates} from "../apps/web/src/studio/mastery.js";

const layout={score:"score",count:3,parts:new Map([[0,3],[1,1]]),playable:[0,1]};
const context={documentId:"doc",title:"Étude",localRecent:"this device"};
const cfg={first:0,last:1,hand:"both",stage:2,autoHelp:false,leadIn:true,tempo:80};
const date=d=>new Date(2026,11,d,12);
const row=(day,hand="left",bar=0,errors=0)=>({
  ...context,at:date(day).toISOString(),tempo:95,accuracy:100-25*errors,
  insight:{score:"score",hand,mode:"practice",bars:[{index:bar,count:4,missed:errors}]},
});
const original=[row(1),row(2),row(3),row(4,"right"),row(5,"left",1,1)];
const sorted=a=>a.sort((a,b)=>a.bar-b.bar || a.side.localeCompare(b.side));
const active=sorted(reviewDates(original,date(5).getTime()));
const compact=progressCells(active);
assert.equal(compact.length,3);
assert(!JSON.stringify(compact).includes("doc"));
const seed=restoreCells(compact,layout,context);
const merged=sorted(reviewDates(original.slice(-2),date(5).getTime(),seed));
assert.deepEqual(merged,active);
assert.equal(merged[0].streak,3);
assert.equal(merged[0].due,2);
assert.equal(merged[2].accuracy,75);
const updated=sorted(reviewDates([row(1,"right",0,3),row(6)],date(6).getTime(),[...seed,...seed]));
assert.equal(updated[0].streak,4);
assert.equal(updated[0].due,7);
assert.equal(updated[1].accuracy,100);
assert.equal(updated[2].accuracy,75);
assert.equal(restoreCells([null,[],[1,1,12345,80,60,3],[0,3,1234,101,60,3],
  [-1,2,2222,100,100,2],[2,1,1234,87,100,1],[0,2,1,8,10,3]],layout,context).length,0);
assert.deepEqual(resumeOptions("memory",{...cfg,origin:"private",notes:[]},layout),cfg);
for(const bad of [{stage:0},{stage:5},{first:1,last:0},{last:3},{first:1,hand:"right"},{leadIn:1},{tempo:140}])
  assert.equal(resumeOptions("memory",{...cfg,...bad},layout),null);
const two={...cfg,hand:"left",smart:true,scores:{right:{accuracy:90,tempo:80,raw:[1]}},
  learned:["right","right","invalid"],count:10,failures:2};
assert.deepEqual(resumeOptions("duet",two,layout),{
  hand:"left",first:0,last:1,leadIn:true,tempo:80,learned:["right"],smart:true,weak:null,
  scores:{right:{accuracy:90,tempo:80}},
});
assert.equal(resumeOptions("duet",{...two,first:1},layout),null);
const completed={at:3000,options:null};
const old={at:2000,options:cfg};
assert.deepEqual(newestRoute("memory",layout,completed,old),completed);
assert.deepEqual(newestRoute("memory",layout,old,{at:5000,options:{stage:2}}),old);
assert.deepEqual(newestRoute("memory",layout,old,completed),completed);
