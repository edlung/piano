import assert from "node:assert/strict";
import {courseExercise,qualifies,courseReason} from "../apps/web/src/studio/course.js";
import {combineLearner,completed,nextLesson} from "../apps/web/src/studio/learner.js";
import {monthData} from "../apps/web/src/studio/monthly.js";
import {adaptivePulse} from "../apps/web/src/studio/pulse.js";
import {backupText,diskText} from "../apps/web/src/studio/device.js";

const p=combineLearner({changed:1,style:"classic",marks:{"pop-1":100,"pop-3":91}},
  {changed:3,minutes:20,style:"pop",marks:{"pop-1":88,"pop-2":85,"pop-4":999,"pop-0":86}});
assert.deepEqual(completed(p),[100,85,91,0,0,0,0,0]);
assert.equal(nextLesson(p),4);
assert.equal(p.minutes,20);
assert.equal(nextLesson({...p,style:"jazz"}),1);
assert.equal(combineLearner(p,{changed:0,style:"classic"}).style,"pop");
for(const style of ["classic","pop","jazz"]) {
  for(let i=1;i<=8;i++) {
    const ex=courseExercise({...p,style},i);
    for(const n of ex.notes) {
      assert.ok(n.startBeat>=0 && n.durationBeats>0 && n.pitch>=48 && n.pitch<=67);
      assert.ok(n.finger>=1 && n.finger<=5);
    }
    if(i===8) {
      assert.equal(ex.notes.filter(n=>n.hand==="left").length,8);
      const head=courseExercise({...p,style},6).notes;
      assert.deepEqual(ex.notes.filter(n=>n.startBeat<16 && n.hand==="right"),head);
    }
    const count=ex.notes.length;
    const result={expected:count,hits:count,misses:0,extras:0,accuracy:100,
      insight:{mode:ex.mode,hand:ex.side,rhythm:95}};
    assert.equal(qualifies(ex,result,100),true);
    assert.equal(qualifies(ex,{...result,expected:count-1},100),false);
    assert.equal(qualifies(ex,{...result,extras:1},100),false);
    assert.equal(qualifies(ex,{...result,insight:null},100),false);
    if(i>=7) {
      assert.equal(qualifies(ex,result,70),false);
      assert.equal(qualifies(ex,{...result,insight:{...result.insight,rhythm:45}},100),false);
    }
  }
}
const seventh=courseExercise(p,7);
const pass={expected:seventh.notes.length,hits:seventh.notes.length,misses:0,extras:0,accuracy:100,
  insight:{mode:"practice",hand:seventh.side,rhythm:54}};
assert.match(courseReason(seventh,pass,100),/Все ноты верны.*54 %.*60 %.*метроном/);
assert.match(courseReason(seventh,pass,70),/темп.*70 %/);
assert.match(courseReason(seventh,{...pass,extras:1},100),/Лишних/);
assert.match(courseReason(seventh,{...pass,hits:0,misses:pass.expected,accuracy:0},100),/Пропущено/);
assert.ok(qualifies({...seventh,mode:"wait"},{...pass,insight:{...pass.insight,mode:"wait",rhythm:null}},45));
assert.equal(combineLearner(p,{marks:{"pop-1":87}}).marks["pop-1"],100);
const pulse=adaptivePulse();
const good={summary:{expected:5,accuracy:98,extras:0},insight:{flow:96,rhythm:90},tempo:80,minimum:80,limit:100,signature:"A"};
assert.equal(pulse.decide(good).next,80);
assert.equal(pulse.decide({...good,signature:"B"}).next,80);
assert.equal(pulse.decide(good).next,80);
assert.equal(pulse.decide(good).next,85);
assert.equal(pulse.decide({...good,insight:{flow:55,rhythm:90}}).next,75);
assert.equal(pulse.decide({...good,insight:{flow:null,rhythm:45}}).next,80);
assert.equal(pulse.decide({...good,minimum:55}).next,80);
assert.equal(pulse.decide(good).next,80);
pulse.reset();
assert.equal(pulse.decide(good).next,80);
assert.equal(pulse.decide({...good,limit:80}).next,80);
const now=Date.parse("2026-03-29T22:15:00Z"),day=86400000;
const events=[["today",now,120,1,100],["part",now-1,300,0,20],["old",now-day*27,320,1,80],
  ["earlier",now-day*31,440,1,20],["bad",now+1000,24,1,90],["no-accuracy",now-3600000,88,1]];
const month=monthData([events,[["today",now,120,1]],events.slice(1)],"Europe/Oslo",5,now);
assert.deepEqual([month.days[0].date,month.days.at(-1).date],["2026-03-01","2026-03-30"]);
assert.deepEqual([month.active,month.longest,month.goals,month.finished,month.clean],[3,2,2,3,1]);
assert.deepEqual([month.seconds,month.accuracy,month.change],[828,90,20]);
assert.equal(monthData([],"UTC",10,now).accuracy,null);
assert.match(backupText({state:"stale"}),/старше/);
assert.match(diskText({freeMiB:5300,reserveMiB:2048,available:true}),/Мало/);
