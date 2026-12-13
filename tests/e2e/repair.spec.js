import {test,expect} from "@playwright/test";
import {writeArrangementMidi} from "../../apps/web/src/midi-writer.js";

const key="piano-trainer:history:v1";
const history=p=>p.evaluate(k=>JSON.parse(localStorage.getItem(k)||"[]"),key);
async function play(page,selector,times) {
  await page.evaluate(async({selector,times})=>{
    /** @type {HTMLElement} */(document.querySelector(selector)).click();
    const start=performance.now();
    for(const time of times){
      const delay=start+time-performance.now();
      if(delay>0)await new Promise(r=>setTimeout(r,delay));
      for(const type of ["pointerdown","pointerup"])document.querySelector('.key[data-pitch="60"]')
        .dispatchEvent(new PointerEvent(type,{bubbles:true,pointerId:1}));
    }
  },{selector,times});
  await expect(page.locator("#resultCard")).toBeVisible();
}
async function setup(page,bridge) {
  await page.emulateMedia({reducedMotion:"reduce"});
  await page.goto("/");
  await expect(page.locator("#title")).toHaveText("Clair de Lune");
  const rightHand=(bridge?[3,4]:[0]).map(startBeat=>({pitch:60,startBeat,durationBeats:.92,velocity:88}));
  const data=writeArrangementMidi({tempoEvents:[{beat:0,bpm:120}]},{leftHand:[],rightHand});
  await page.locator("#midiFile").setInputFiles({name:"Study.mid",mimeType:"audio/midi",buffer:Buffer.from(data)});
  await expect(page.locator("#title")).toHaveText("Study");
  await page.locator("#modeSelect").evaluate(el=>{
    /** @type {HTMLSelectElement} */(el).value="practice";
    el.dispatchEvent(new Event("change"));
  });
}
async function attempt(page,kind) {
  await page.locator("#tempoSlider").evaluate(el=>{
    /** @type {HTMLInputElement} */(el).value="100";
    el.dispatchEvent(new Event("input"));
  });
  await play(page,"#play",kind==="bridge"?[1510,2145]:kind==="late"?[140]:[]);
}
for(const kind of ["miss","late","bridge"])test("two comparable observations, one exercise, one control · "+kind,async({page})=>{
  test.setTimeout(35000);
  const bridge=kind==="bridge";
  await setup(page,bridge);
  await attempt(page,kind);
  await expect(page.locator(".repairStart")).toHaveCount(0);
  await page.locator("#resultCloseButton").click();
  await attempt(page,kind);
  await expect(page.locator(".repairStart")).toBeVisible();
  if(process.env.ACADEMY_PREVIEW)await page.screenshot({path:process.env.ACADEMY_PREVIEW+"/eleven-"+kind+".png"});
  await play(page,".repairStart",bridge?[2360,2950]:kind==="late"?[2360]:[60]);
  const rows=await history(page);
  expect(rows[2].insight.support).toBe(kind);
  expect(rows[2].insight.passage.short).toBe(true);
  expect(rows[2].insight.week).toBeUndefined();
  await expect(page.locator(".repairCheck")).toBeVisible();
  await play(page,".repairCheck",bridge?[3505,4005]:[2010]);
  await expect(page.locator(".repairPanel")).toContainText("Ошибка не повторилась");
  const last=(await history(page)).at(-1);
  for(const field of ["score","mode","first","last","hand"])expect(last.insight[field]).toBe(rows[0].insight[field]);
  expect(last.tempo).toBe(100);
  expect(last.insight.support).toBeUndefined();
  await page.locator(".repairPanel").getByText("Вернуться к пьесе").click();
  await expect(page.locator("#tempoSlider")).toHaveValue("100");
});

test("two unsuccessful attempts offer simplification and deferral",async({page})=>{
  await setup(page,false);
  await attempt(page,"late");
  await page.locator("#resultCloseButton").click();
  await attempt(page,"late");
  await play(page,".repairStart",[]);
  await play(page,".repairRepeat",[]);
  await expect(page.locator(".repairEase")).toBeVisible();
  await page.locator(".repairPanel").getByText("Отложить").click();
  await expect(page.locator("#modeSelect")).toHaveValue("practice");
  await expect(page.locator("#tempoSlider")).toHaveValue("100");
});
