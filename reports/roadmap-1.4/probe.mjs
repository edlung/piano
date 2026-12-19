// Read-only measurements of version 1.3. Use the local DEV server and disposable guests.
// Run from the repository root with node --input-type=module < reports/roadmap-1.4/probe.mjs
import { chromium, webkit, expect } from "@playwright/test";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { execFileSync } from "node:child_process";
import { writeArrangementMidi } from "./apps/web/src/midi-writer.js";
import { baseline, advanceDay } from "./apps/web/src/studio/daily-plan.js";

const out = process.env.PIANO_REPORT_DIR;
if (!out) throw Error("Set PIANO_REPORT_DIR to an empty folder for the measurements");
mkdirSync(out, { recursive: true });
const revision = execFileSync("git", ["rev-parse", "HEAD"], {encoding:"utf8"}).trim();
const button = (p, name) => p.locator(".studioDialog").getByRole("button", {name, exact:true});
const read = (p, selector) => p.locator(selector).innerText().then(s => s.replace(/\s+/g," ").trim());
const diary = p => p.evaluate(() => JSON.parse(localStorage.getItem("piano:diary:1:local") || "{}").cursor);
const keys = [60,62,64,65,67,65,64,62];

async function page(browser) {
  const p = await browser.newPage({baseURL:"http://127.0.0.1:4174", viewport:{width:390,height:844},
    serviceWorkers:"block",reducedMotion:"reduce",locale:"ru-RU"});
  p.setDefaultTimeout(11000);
  await p.goto("/");
  await expect(p.locator("#title")).toHaveText("Clair de Lune");
  return p;
}
async function add(p,title,shift=0) {
  const rightHand = keys.map((key,startBeat) => ({pitch:key+shift,startBeat,durationBeats:.94,velocity:80}));
  const data = writeArrangementMidi({tempoEvents:[{beat:0,bpm:120}]},{leftHand:[],rightHand});
  await p.locator("#midiFile").setInputFiles({name:title+".mid",mimeType:"audio/midi",buffer:Buffer.from(data)});
  await expect(p.locator("#title")).toHaveText(title);
  await p.locator("#home").click();
  await button(p,"Репертуар").click();
  await p.locator(".repertoire").getByLabel("В работе").check();
}
async function shot(p,label) {
  await p.screenshot({path:join(out,label+".jpg"),type:"jpeg",quality:86,animations:"disabled"});
}
async function queue(browser,engine) {
  const p = await page(browser);
  try {
    for(const [index,title] of ["Aria","Blues","Canon","Danza"].entries()) {
      await add(p,title,index);
      if(index<3) await p.locator(".studioClose").click();
    }
    await expect(p.locator(".agendaItem")).toHaveCount(3);
    const list = () => p.locator(".agendaItem strong").allInnerTexts();
    await button(p,"15 мин").click();
    const before = await list();
    const label = await read(p,".agenda .primaryButton");
    const reasons = await p.locator(".agendaItem small").allInnerTexts();
    await p.locator(".agenda").evaluate(el=>el.scrollIntoView({block:"start"}));
    await shot(p,engine+"-queue");
    await button(p,"Закрепить первой").last().click();
    const pinned = await list();
    await p.locator(".studioClose").click();
    await p.locator("#home").click();
    await button(p,"Репертуар").click();
    await expect(p.locator(".agendaItem")).toHaveCount(3);
    return {label,before,reasons,pinned,reopened:await list()};
  } finally { await p.context().close(); }
}
async function recital(browser,engine,hits) {
  const p = await page(browser);
  try {
    await add(p,"Etude");
    await button(p,"5 мин").click();
    const preview = await read(p,".agendaItem");
    await p.locator(".agenda .primaryButton").click();
    const begin = await diary(p);
    await p.waitForFunction(()=>document.querySelector("#practiceSummary")?.textContent.includes("Играем"));
    await p.evaluate(async notes=>{
      const start=performance.now();
      for(const [i,n] of notes.entries()){
        const time=start+500*i-performance.now();
        if(time>0)await new Promise(r=>setTimeout(r,time));
        const key=document.querySelector('.key[data-pitch="'+n+'"]');
        for(const type of ["pointerdown","pointerup"])key.dispatchEvent(new PointerEvent(type,{bubbles:true,pointerId:1}));
      }
    },keys.slice(0,hits));
    await expect(p.locator("#resultCard")).toBeVisible();
    const end = await diary(p);
    await shot(p,engine+"-hits-"+hits);
    return {requestedHits:hits,preview,block:begin.block,minutes:begin.minutes,counts:await read(p,"#resultCounts"),
      title:await read(p,"#resultTitle"),result:await read(p,".pathRecap"),day:await read(p,".dayOutcome"),
      closed:end.closed,elapsed:end.elapsed,steps:end.steps};
  } finally { await p.context().close(); }
}

function route(count) {
  const profile={level:"new",style:"classic",goal:"piece",marks:{},minutes:30};
  const doc={beatAtBarIndex:i=>4*i,barIndexAtBeat:b=>Math.floor(b/4),barCount:()=>count,endBeat:()=>count*4,
    onsetsIn:(a,b)=>Array.from({length:Math.max(0,Math.min(count*4,b)-a)},(_,i)=>({startBeat:a+i,durationBeats:.95})),
    timeMap:{barLengthAtBeat:()=>4,secondsPerBeatAt:()=>.5,beatToSeconds:b=>.5*b}};
  let row={...baseline(profile,30),route:{ref:"legacy-0123456789abcdef"},score:count+"-abc",first:0,last:3,tempo:85};
  const path=[];
  for(let n=0;n<100 && !row.closed;n++) {
    path.push({block:row.block,from:row.first+1,to:row.last+1,tempo:row.tempo,join:!!row.route?.join});
    row=advanceDay(row,true,profile,doc);
  }
  return path;
}
const report={revision,route32:route(32),browsers:{}};
for (const engine of [chromium,webkit]) {
  const browser=await engine.launch();
  const name=engine.name();
  try {
    const observations={queue:await queue(browser,name),partial:await recital(browser,name,1),full:await recital(browser,name,8)};
    report.browsers[name]=observations;
    console.log(name,observations.queue,observations.partial.title,observations.full.title,observations.full.day);
  } finally {await browser.close();}
}
writeFileSync(join(out,"measurements.json"), JSON.stringify(report,null,2)+"\n");
