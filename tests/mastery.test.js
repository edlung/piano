import assert from "node:assert/strict";
import {cueGroups,cueShown,recallPassed} from "../apps/web/src/studio/recall-cues.js";
import {reviewDates} from "../apps/web/src/studio/mastery.js";
import {nextPart,support} from "../apps/web/src/studio/duet-path.js";
import {pedalStats,summarizeExpression} from "../apps/web/src/studio/expression.js";
import {samePass} from "../apps/web/src/studio/feedback.js";

const notes=[0,.01,1,2,3,4,4.02,5].map((startBeat,id)=>({id,startBeat}));
const cues=cueGroups(notes,b=>Math.floor(b/4));
const kept=step=>notes.filter(n=>cueShown(cues.index.get(n.id),step)).map(n=>n.id);
assert.deepEqual(kept(1),[0,1,2,3,4,5,6,7]);
assert.deepEqual(kept(2),[0,1,3,5,6]);
assert.deepEqual(kept(3),[0,1,5,6]);
assert.deepEqual(kept(4),[]);
const stamp={tempo:90,stage:4,minimum:90,assisted:false};
const attempt={expected:10,extras:1,accuracy:90,insight:{memory:stamp}};
assert(recallPassed(attempt));
assert(!recallPassed({...attempt,extras:2}));
assert(!recallPassed({...attempt,insight:{memory:{...stamp,minimum:85}}}));
assert(!recallPassed({...attempt,insight:{memory:{...stamp,assisted:true}}}));

const at=d=>new Date(2026,11,d,10);
const row=(d,hand="left",index=4,missed=0)=>({
  at:at(d).toISOString(),title:"Andante",documentId:"m",tempo:90,accuracy:100-missed*10,
  insight:{score:"current",hand,mode:"practice",first:index,last:index,bars:[{index,count:10,missed}]},
});
const a=row(1),b=row(1,"right"),c=row(1,"both");
const blind={...c,insight:{...c.insight,memory:stamp}};
const helped={...c,insight:{...c.insight,memory:{...stamp,assisted:true}}};
const series=[a,b,c,blind,helped,row(1,"left",3),row(2),row(2),row(3),{...b,partial:true}];
const map=reviewDates(series,at(3).getTime());
assert.equal(map.length,5);
const cell=(side,index=4)=>map.find(r=>r.side===side && r.bar===index);
assert.equal(cell("left").due,4);
assert.equal(cell("left",3).due,-1);
assert.equal(cell("right").due,-1);
assert.equal(cell("both").due,-1);
assert.equal(cell("memory").due,-1);
assert.equal(reviewDates([a,row(2),row(3,"left",4,2)],at(3).getTime())[0].due,1);
assert.equal(reviewDates([helped],at(4).getTime()).length,0);
assert.equal(reviewDates([{...a,insight:{...a.insight,mode:"wait"}}]).length,0);
assert(!samePass(c.insight,blind.insight));
assert(!samePass(blind.insight,helped.insight));
assert(samePass(a.insight,row(2).insight));

const right={smart:true,hand:"right"};
assert.equal(support(right,0),1);
assert.equal(support(right,1),.25);
assert.equal(support({...right,smart:false},1),1);
const second=nextPart(right,attempt);
assert.equal(second.hand,"left");
const joined=nextPart(second,attempt);
assert.equal(joined.hand,"both");
assert(nextPart(joined,attempt).done);
const fail={expected:2,accuracy:50,extras:0,insight:{bars:[{left:2,right:0}]}};
const again=nextPart(joined,fail);
assert.equal(again.hand,"left");
assert.equal(nextPart(again,attempt).hand,"both");
assert(nextPart(again,fail).stop);

const down=time=>({time,down:true});
const up=time=>({time,down:false});
const stats=pedalStats([down(-1),down(.2),up(2)],[down(1),up(3),down(4)],5);
assert.deepEqual(stats,{reference:2,played:3,agreement:25,presses:2});
assert.equal(pedalStats([],[],5).agreement,null);
const summary=summarizeExpression([{hand:"left",target:55,played:42,hold:.3,length:.45},
  {hand:"right",target:90,played:86,hold:undefined,length:.6}],stats);
assert.deepEqual([summary.balance,summary.expectedBalance,summary.hold,summary.expectedHold],[44,35,300,450]);
