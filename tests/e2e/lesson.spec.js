import { expect, test } from "@playwright/test";
import { readFileSync } from "node:fs";
import { writeArrangementMidi } from "../../apps/web/src/midi-writer.js";
import { parseMidi } from "../../apps/web/src/midi.js";
import { classicWorkspace } from "./helpers.js";

function exercise(pitches = [60,62,64,65]) {
  const rightHand = pitches.map((pitch,i) => ({pitch,velocity:90,startBeat:i,durationBeats:.9}));
  return Buffer.from(writeArrangementMidi({
    tempoEvents:[{beat:0,bpm:90},{beat:2,bpm:120}],
    timeSignature:{numerator:4,denominator:4},
    meterEvents:[{beat:0,numerator:4,denominator:4},{beat:2,numerator:3,denominator:4}],
  }, {rightHand,leftHand:[]}));
}
async function loadFile(page,buffer=exercise(),name="step.mid") {
  await page.locator('[data-panel=import]').click();
  const choice = page.waitForEvent("filechooser");
  await page.getByRole("button",{name:/MIDI или проект/}).click();
  await (await choice).setFiles({name,mimeType:name.endsWith(".mid")?"audio/midi":"application/json",buffer});
}
async function start(page,pitches=undefined) {
  await page.emulateMedia({reducedMotion:"reduce"});
  await page.goto("/");
  await loadFile(page, exercise(pitches));
  await expect(page.locator("#title")).toHaveText("step");
}
async function key(page,pitch) {
  const target=page.locator('.key[data-pitch="'+pitch+'"]');
  await expect(target).toHaveClass(/waitTarget/);
  await target.click();
}
async function files(page) {
  await page.locator('[data-panel=progress]').click();
  await page.locator("#tabFiles").click();
}
async function download(page,button) {
  const event=page.waitForEvent("download");
  await page.locator(button).click();
  return readFileSync(await (await event).path());
}
const diary=page=>page.evaluate(()=>JSON.parse(localStorage.getItem("piano-trainer:history:v1")||"[]"));
test("late start measures the suffix without claiming a whole song",async({page})=>{
  await start(page);
  await page.locator("#timeline").press("ArrowRight");
  await page.locator("#timeline").press("ArrowRight");
  await page.locator("#learn").click();
  await key(page,64);await key(page,65);
  await expect(page.locator("#resultAccuracy")).toHaveText("100 %");
  await expect(page.locator("#resultCounts")).toContainText("2 из 2");
  await expect(page.locator("#tempoSlider")).toHaveValue("100");
  expect((await diary(page)).at(-1)).toMatchObject({partial:true,accuracy:100});
  await expect(page.locator("#attemptCount")).toHaveText("0");
});
test("seeking backwards splits the scored runs",async({page})=>{
  await start(page);
  await page.locator("#learn").click();
  await key(page,60);
  await expect(page.locator("#waitPrompt")).toContainText("D4");
  await page.locator("#timeline").press("Home");
  for (const pitch of [60,62,64,65]) await key(page,pitch);
  await expect(page.locator("#resultCard")).toBeVisible();
  await expect(page.locator("#resultCounts")).toContainText("Верно 4");
  const history=await diary(page);
  expect(history.at(-1).accuracy).toBe(100);
  expect(history.every(s=>s.accuracy<=100)).toBe(true);
});
test("quota failure keeps the result and retry does not duplicate scores",async({page})=>{
  await start(page,[60]);
  await page.evaluate(()=>{
    const old=Storage.prototype.setItem;
    Storage.prototype.setItem=function(name,value) {
      if (name.startsWith("piano-progress:")) {
        Storage.prototype.setItem=old;
        throw new DOMException("Full","QuotaExceededError");
      }
      old.call(this,name,value);
    };
  });
  await page.locator("#learn").click();
  await key(page,60);
  await expect(page.locator("#resultCard")).toBeVisible();
  await expect(page.locator("#saveWarning")).toBeVisible();
  await page.locator("#retrySave").click();
  await expect(page.locator("#saveWarning")).toBeHidden();
  expect((await diary(page)).length).toBe(1);
  await expect(page.locator("#attemptCount")).toHaveText("1");
});
test("a full diary retries independently of progress", async ({page}) => {
  await start(page,[60]);
  await page.evaluate(()=>{
    const original = Storage.prototype.setItem;
    Storage.prototype.setItem = function (key, value) {
      if (key === "piano-trainer:history:v1") {
        Storage.prototype.setItem = original;
        throw new DOMException("Full","QuotaExceededError");
      }
      original.call(this,key,value);
    };
  });
  await page.locator("#learn").click();
  await key(page,60);
  await expect(page.locator("#resultCard")).toBeVisible();
  await expect(page.locator("#saveWarning")).toBeVisible();
  expect(await diary(page)).toHaveLength(0);
  await page.locator("#retrySave").click();
  await expect(page.locator("#saveWarning")).toBeHidden();
  expect(await diary(page)).toHaveLength(1);
  await expect(page.locator("#attemptCount")).toHaveText("1");
});
test("editing, cancelling navigation, keeping a draft and opening it again",async({page})=>{
  await start(page);
  const roll=page.locator("#rollCanvas");
  const box=await page.locator('.key[data-pitch="60"]').boundingBox();
  await roll.click({position:{x:box.x+box.width/2,y:box.y-(await roll.boundingBox()).y-18}});
  await page.locator("#pitchUpButton").click();
  await expect(page.locator("#noteToolbarLabel")).toContainText("C#4");
  const leave=async()=>{
    await page.locator('[data-panel=library]').first().click();
    await page.locator('[data-example=ode]').click();
    await expect(page.locator("#unsavedDialog")).toBeVisible();
  };
  await leave();await page.locator('#unsavedDialog button[value="cancel"]').click();
  await expect(page.locator("#title")).toHaveText("step");
  await leave();await page.locator('#unsavedDialog button[value="keep"]').click();
  await expect(page.locator("#title")).toHaveText("Ода к радости");
  await page.locator('[data-panel=library]').first().click();
  await page.locator("#recentList button").filter({hasText:"step"}).first().click();
  await expect(page.locator("#title")).toHaveText("step");
  await expect(page.locator('.key[data-pitch="61"]')).toHaveClass(/lit/);
  await page.locator("#speed").click();
  await page.getByRole("button",{name:"0.75×"}).click();
  await page.locator("#left").click();
  await page.locator("#timeline").press("ArrowRight");
  await page.reload();
  await expect(page.locator("#title")).toHaveText("step");
  await expect(page.locator("#handModeSelect")).toHaveValue("right");
  await expect(page.locator("#tempoSlider")).toHaveValue("75");
  await expect(page.locator("#timeline")).not.toHaveAttribute("aria-valuenow","0");
});
test("a shared piece has no diary and a personal copy asks before merging",async({page})=>{
  await start(page,[60]);await page.locator("#learn").click();await key(page,60);
  await page.locator("#resultCloseButton").click();
  await page.locator('[data-panel=library]').first().click();
  await page.locator('[data-example=ode]').click();
  await expect(page.locator("#title")).toHaveText("Ода к радости");
  await files(page);
  const project=JSON.parse((await download(page,"#saveProjectButton")).toString());
  expect(project.practiceHistory).toBeUndefined();
  const share=JSON.parse((await download(page,"#shareCopy")).toString());
  expect(share.progress).toBeUndefined();
  expect(share.practiceHistory).toBeUndefined();
  expect(share.audioJob).toBeUndefined();
  const personal=await download(page,"#personalCopy");
  expect(JSON.parse(personal.toString()).practiceHistory[0].title).toBe("step");
  await page.keyboard.press("Escape");
  await page.evaluate(()=>localStorage.removeItem("piano-trainer:history:v1"));
  for(const ok of [false,true,true]){
    await loadFile(page,personal,"diary.piano.json");
    await page.locator(ok?"#confirmDialogOk":"#confirmDialogCancel").click();
    await expect.poll(async()=> (await diary(page)).length).toBe(ok?1:0);
  }
});
test("MIDI preserves both tempo and meter changes",async({page})=>{
  await start(page);
  await files(page);
  const file=await download(page,"#exportMidiButton");
  const song=parseMidi(Uint8Array.from(file).buffer);
  expect(song.notes.length).toBe(4);
  expect(song.tempoEvents.map(e=>e.beat)).toEqual([0,2]);
  expect(song.meterEvents.map(e=>[e.beat,e.numerator])).toEqual([[0,4],[2,3]]);
});
test("native controls, mode picker, system preference and focus return",async({page})=>{
  await page.goto("/");
  await page.locator('[data-panel=library]').first().press("Space");
  await expect(page.locator(".motionDialog")).toBeVisible();
  await page.keyboard.press("Escape");
  const progress=page.locator('[data-panel=progress]');
  await progress.click();
  await page.keyboard.press("Escape");
  await expect(progress).toBeFocused();
  await page.locator("#practice").click();
  await page.getByText("Сыграть с оценкой",{exact:true}).click();
  await expect(page.locator("#modeSelect")).toHaveValue("practice");
  await page.emulateMedia({reducedMotion:"reduce"});
  await expect(page.locator("body")).toHaveClass(/reduced/);
  await page.reload();
  await expect(page.locator("body")).toHaveClass(/reduced/);
});
test("zoomed wait mode always exposes the whole chord",async({page})=>{
  await page.setViewportSize({width:844,height:390});
  await page.goto("/");
  await page.locator('[data-panel=settings]').click();
  for(let i=0;i<3;i++) await page.locator("#zoomInButton").click();
  await page.keyboard.press("Escape");
  await page.locator("#learn").click();
  for (const width of [844,320,390]){
    await page.setViewportSize({width,height:width===844?390:690});
    for(const pitch of [48,67,76]){
      await expect(page.locator('.key[data-pitch="'+pitch+'"]')).toBeInViewport();
    }
  }
  for(const pitch of [48,67,76]) await key(page,pitch);
  await expect(page.locator("#waitPrompt")).toContainText("G3 + G5");
});
test("two-bar introduction can be resumed on the same device", async({page}) => {
  await page.goto("/");
  await page.locator("#practice").click();
  await page.getByRole("button",{name:/Разобрать с начала/}).click();
  await expect(page.locator("#modeSelect")).toHaveValue("wait");
  await expect(page.locator("#waitPrompt")).toBeVisible();
  await expect(page.locator("#chunkSelect")).toHaveValue("__bars__");
  await page.reload();
  await expect(page.locator("#modeSelect")).toHaveValue("wait");
  await expect(page.locator("#chunkSelect")).toHaveValue("__bars__");
});
test("first load stays below the sample budget until playback",async({page})=>{
  await page.goto("/");
  await page.waitForTimeout(2300);
  const bytes=await page.evaluate(()=>performance.getEntriesByType("resource")
    .filter(e=>e.name.includes("/piano/")).reduce((s,r)=>s+/** @type {PerformanceResourceTiming} */(r).encodedBodySize,0));
  expect(bytes).toBeGreaterThan(10000);
  expect(bytes).toBeLessThan(3000000);
});
for (const [width,height] of [[320,568],[568,320],[844,390]]){
  test("result has a visible retry before scrolling "+width,async({page})=>{
    await page.setViewportSize({width,height});await start(page,[60]);
    await page.locator("#learn").click();await key(page,60);
    await expect(page.locator("#resultRetryButton")).toBeInViewport({ratio:.95});
    await expect(page.locator("#resultAccuracy")).toBeInViewport({ratio:.95});
    await expect(page.locator("#resultCloseButton")).toBeInViewport({ratio:.95});
  });
}
for(const layout of ["motion","classic"]){
  test("same document result in "+layout,async({page})=>{
    if(layout==="classic")await classicWorkspace({page});
    await page.goto("/");
    await page.locator("#midiFile").setInputFiles({name:"scale.mid",mimeType:"audio/midi",buffer:exercise([60])});
    await expect(page.locator("#songTitle")).toContainText("scale");
    await page.locator("#modeSelect").selectOption("wait",{force:true});
    await page.locator(layout==="classic"?"#playButton":"#play").click();
    await key(page,60);
    await expect(page.locator("#resultAccuracy")).toHaveText("100 %");
  });
}
