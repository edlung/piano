import {test,expect} from "@playwright/test";
import {randomUUID} from "node:crypto";
import {readFileSync} from "node:fs";
import {writeArrangementMidi} from "../../apps/web/src/midi-writer.js";
import {parseMidi} from "../../apps/web/src/midi.js";

const box=p=>p.locator(".studioDialog");
const btn=(p,name)=>box(p).getByRole("button",{name,exact:true});
const close=p=>p.locator(".studioClose").click();
const pick=p=>box(p).getByLabel("Эталонный MIDI",{exact:true});
const title="Сонатина";
async function visit(p) {
  await p.goto("/");
  await expect(p.locator("#title")).toHaveText("Clair de Lune");
}
async function open(p,name="Запись") {
  await p.locator("#practice").click();
  await p.getByText("План на сегодня и карта ошибок",{exact:true}).click();
  await btn(p,name).click();
}
async function load(p,merged=false) {
  await visit(p);
  await p.evaluate(({merged,title})=>{
    const make=(id,pitch,start)=>({id,pitch,start,velocity:74,duration:.57,hand:"right"});
    const notes=[make("p",60,0),make("q",64,1),make("b",70,3)];
    const comparison=merged?{matched:1,primaryOnly:["p","low"],suspect:["low","p"],
      alternateOnly:[{...notes[2],addedId:"b"},make("alt",55,4)],
      filteredPrimary:[make("low",72,2)],merged:{removed:1,added:1}}:null;
    const analysis={tempo:120,duration:5,comparison,waveform:[30,80,20,10]};
    /** @type {any} */(window).__PIANO_TRAINER_TEST__.loadAudioImportResult({
      jobId:"sample",timelineTrack:{id:"review",name:title,notes,analysis}});
  },{merged,title});
  await expect(p.locator("#title")).toHaveText(title);
}
const reference=(shift=0)=>({name:"LOCAL_ONLY_123.mid",mimeType:"audio/midi",buffer:Buffer.from(writeArrangementMidi(
  {tempoEvents:[{beat:0,bpm:120}]},{leftHand:[],rightHand:[60,64,68].map((pitch,i)=>({
    pitch,startBeat:i+shift,durationBeats:.5,velocity:76,
  }))}))});
async function shot(p,name) {
  if(process.env.PIANO_PREVIEW) await p.screenshot({path:process.env.PIANO_PREVIEW+"/check-"+name+".png",animations:"disabled"});
}
async function download(p,locator) {
  const ready=p.waitForEvent("download");
  await locator.click();
  return readFileSync(await (await ready).path());
}
async function checkFit(p) {
  expect(await box(p).locator(".studioContent").evaluate(el=>el.scrollWidth-el.clientWidth)).toBeLessThanOrEqual(1);
}
test("reference matches exactly once, adds and removes, and exports the corrected notes only",async({page})=>{
  await load(page);
  await open(page);
  const writes=[];
  page.on("request",r=>{if(["POST","PUT","PATCH"].includes(r.method())) writes.push(r.url());});
  await btn(page,"Сверить с MIDI").click();
  await pick(page).setInputFiles({...reference(),buffer:Buffer.from("invalid")});
  await expect(box(page)).toContainText("Не удалось прочитать MIDI");
  await pick(page).setInputFiles(reference());
  await expect(box(page)).toContainText("Пропущенная нота");
  await expect(page.locator(".auditStats td")).toHaveText(["2","2","1","1","1","1"]);
  await shot(page,"compare");
  await btn(page,"Эталон фрагмента").click();
  await expect(btn(page,"Эталон фрагмента")).toHaveAttribute("aria-pressed","true");
  await btn(page,"MIDI фрагмента").click();
  await expect(btn(page,"Эталон фрагмента")).toHaveAttribute("aria-pressed","false");
  await btn(page,"Добавить эту ноту").click();
  await expect(box(page)).toContainText("Лишняя нота");
  await btn(page,"Убрать эту ноту").click();
  await expect(box(page)).toContainText("Ошибок меньше на 2");
  await expect(box(page)).toContainText("Все нажатия в пределах записи совпали");
  await btn(page,"Отменить правку").click();
  await expect(box(page)).toContainText("Лишняя нота");
  await btn(page,"Убрать эту ноту").click();
  const text=(await download(page,btn(page,"Скачать отчёт"))).toString();
  expect(text).not.toContain("LOCAL_ONLY");
  expect(JSON.parse(text).after).toEqual({matched:3,missing:0,extra:0});
  await close(page);
  await page.locator('[data-panel=progress]').click();
  await page.locator("#tabFiles").click();
  const file=await download(page,page.locator("#exportMidiButton"));
  expect(parseMidi(Uint8Array.from(file).buffer).notes.map(n=>n.pitch)).toEqual([60,64,68]);
  const project=(await download(page,page.locator("#saveProjectButton"))).toString();
  expect(project).not.toContain("LOCAL_ONLY");
  expect(writes).toEqual([]);
  await page.reload();
  await expect(page.locator("#title")).toHaveText(title);
  await open(page);
  await btn(page,"Сверить с MIDI").click();
  await expect(pick(page)).toBeVisible();
  await pick(page).setInputFiles(reference());
  await expect(box(page)).toContainText("Ошибок меньше на 2");
});
test("offset handles leading silence, reports exclusions and can be reset",async({page})=>{
  await load(page);await open(page);
  await btn(page,"Сверить с MIDI").click();
  await pick(page).setInputFiles(reference(2));
  await box(page).locator("summary").click();
  await btn(page,"Совместить первые ноты").click();
  await expect(box(page)).toContainText("Сдвиг эталона · -1000 мс");
  await expect(page.locator(".auditStats td")).toHaveText(["2","2","1","1","1","1"]);
  await box(page).locator("summary").click();
  await box(page).getByLabel("Сдвиг эталона, мс").fill("6000");
  await btn(page,"Применить").click();
  await expect(box(page)).toContainText("Все ноты эталона вне записи");
  await expect(page.locator(".auditStats")).toHaveCount(0);
  await expect(btn(page,"Убрать эту ноту")).toHaveCount(0);
  await btn(page,"Сбросить сдвиг").click();
  await expect(box(page)).toContainText("Сдвиг эталона · 0 мс");
  await btn(page,"Убрать эталон").click();
  await expect(pick(page)).toBeVisible();
  await expect(box(page)).not.toContainText("LOCAL_ONLY");
});
test("a kept model choice, restored octave and remaining queue survive a second device",async({page,browser,baseURL})=>{
  const otherContext=await browser.newContext({baseURL});
  try {
    await load(page,true);
    await open(page);
    await btn(page,"Оставить как есть").click();
    await expect(box(page)).toContainText("Проверено 1 из 4");
    await expect(box(page)).toContainText("отфильтрована при импорте");
    await btn(page,"Отменить решение").click();
    await expect(box(page)).toContainText("Проверено 0 из 4");
    await btn(page,"Оставить как есть").click();
    await btn(page,"Добавить эту ноту").click();
    await expect(box(page)).toContainText("добавлена при импорте");
    await btn(page,"Сверить с MIDI").click();
    await pick(page).setInputFiles(reference());
    await expect(box(page)).toContainText("LOCAL_ONLY");
    await close(page);
    const name="check-"+randomUUID(),pass=randomUUID();
    async function login(p,create) {
      await open(p,"Мои пьесы");
      await p.getByPlaceholder("Имя пользователя").fill(name);
      await p.getByPlaceholder("Пароль").fill(pass);
      await btn(p,create?"Создать профиль":"Войти").click();
      await expect(box(p)).toContainText(name);
    }
    await login(page,true);
    const sent=page.waitForRequest(r=>r.url().includes("/api/projects") && r.method()==="POST");
    await btn(page,"Добавить текущую пьесу").click();
    await expect(btn(page,"Синхронизировать сейчас")).toBeVisible();
    const body=(await sent).postData();
    expect(body).not.toContain("LOCAL_ONLY");
    expect(body).toContain("reviewedAttacks");
    const p=await otherContext.newPage();await visit(p);await login(p,false);
    await box(p).locator(".scoreRows button").filter({hasText:title}).last().click();
    await expect(box(p)).toBeHidden();
    await open(p);
    await expect(box(p)).toContainText("Проверено 2 из 4");
    await expect(box(p)).toContainText("Изменено · 1");
    await expect(box(p)).toContainText("добавлена при импорте");
    await btn(p,"Убрать эту ноту").click();
    await btn(p,"Оставить как есть").click();
    await expect(box(p)).toContainText("Все расхождения разобраны");
    await btn(p,"Все места").click();
    await expect(box(p)).toContainText("Расхождение 1 / 4");
    await btn(p,"Сверить с MIDI").click();
    await expect(pick(p)).toBeVisible();
  } finally {await otherContext.close();}
});

test.describe("narrow touch screen",()=>{
  test.use({hasTouch:true,isMobile:true,viewport:{width:320,height:640},deviceScaleFactor:2});
  test("offline review and keyboard navigation fit the phone",async({page,context})=>{
    await page.emulateMedia({reducedMotion:"reduce"});
    await load(page,true);
    await context.setOffline(true);
    await open(page);await checkFit(page);
    await btn(page,"Оставить как есть").tap();
    await expect(page.locator(".reviewStep")).toBeFocused();
    await checkFit(page);await shot(page,"model-320");
    await btn(page,"Сверить с MIDI").tap();
    await pick(page).setInputFiles(reference());
    await expect(page.locator(".auditStats")).toBeVisible();
    await checkFit(page);
    await page.setViewportSize({width:390,height:844});
    await checkFit(page);await shot(page,"reference-390");
    await page.setViewportSize({width:844,height:390});
    await btn(page,"Добавить эту ноту").press("Enter");
    await expect(box(page)).toContainText("Ошибок меньше на 1");
    await checkFit(page);
  });
});
