import assert from "node:assert/strict";
import {activityWeek} from "../apps/web/src/motion/desk.js";

const now=new Date(2026,0,3,12,0);
const row=(offset,accuracy,seconds,partial=false)=>({
  at:new Date(2026,0,3+offset,9,0).toISOString(),accuracy,seconds,partial,
});
const data=activityWeek([
  row(-7,0,300),row(-6,75,120),row(-6,100,60),
  row(-1,0,30,true),row(0,80,15),row(1,90,240),
  {at:"not-a-date",seconds:999,accuracy:100},
],now);
assert.equal(data.days.length,7);
assert.equal(data.days[0].key,"2025-12-28");
assert.equal(data.days[6].key,"2026-01-03");
assert.equal(data.days[0].count,2);
assert.equal(data.days[5].samples,0);
assert.equal(data.count,4);
assert.equal(data.seconds,225);
assert.equal(data.accuracy,85);
assert.equal(activityWeek([],now).accuracy,null);
assert.equal(activityWeek([row(0,42,-1,true)],now).seconds,0);
assert.equal(activityWeek([row(0,0,3)],now).accuracy,0);
