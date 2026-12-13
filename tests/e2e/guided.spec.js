import { test,expect } from "@playwright/test";
import { writeArrangementMidi } from "../../apps/web/src/midi-writer.js";
import { randomUUID } from "node:crypto";
const dialog=page=>page.locator(".studioDialog");
const button=(page,name)=>dialog(page).getByRole("button",{name,exact:true});
const step=(page,index)=>page.locator(".trainingStep").nth(index);
const next=page=>page.locator(".lessonContinue");
const key=(page,pitch=60)=>page.locator('.key[data-pitch="'+pitch+'"]');
const note=(pitch=60,startBeat=0,durationBeats=.9)=>({pitch,startBeat,durationBeats,velocity:78});
const diary=page=>page.evaluate(()=>JSON.parse(localStorage.getItem("piano-trainer:history:v1")||"[]"));
async function shot(page,name) {
  if(process.env.PIANO_PREVIEW) await page.screenshot({path:process.env.PIANO_PREVIEW+"/lesson-"+name+".png"});
}
async function open(page) {
  await page.locator("#practice").click();
  await page.getByText("План на сегодня и карта ошибок",{exact:true}).click();
  await expect(page.locator(".lessonRing")).toBeVisible();
}
async function visit(page,rightHand=[note()],leftHand=[],bpm=72) {
  await page.emulateMedia({reducedMotion:"reduce"});
  await page.goto("/");
  await expect(page.locator("#title")).toHaveText("Clair de Lune");
  const data=writeArrangementMidi({tempoEvents:[{beat:0,bpm}]},{leftHand,rightHand});
  await page.locator("#midiFile").setInputFiles({name:"Andante.mid",mimeType:"audio/midi",buffer:Buffer.from(data)});
  await expect(page.locator("#title")).toHaveText("Andante");
  await open(page);
}
async function settings(page,tempo="100") {
  await button(page,"Настроить").click();
  await page.getByLabel("Целевой темп").fill(tempo);
  await page.getByLabel("Такт отсчёта перед шагами 2 и 3").uncheck();
  await button(page,"Применить").click();
}
async function warmup(page,pitch=60) {
  await step(page,0).click();
  await expect(key(page,pitch)).toHaveClass(/waitTarget/);
  await key(page,pitch).click({force:true});
  await expect(next(page)).toContainText("Шаг 2");
}

test("one measure requires three passes and resumes the exact next step offline",async({page,context})=>{
  await visit(page);
  await page.waitForFunction(()=>!!navigator.serviceWorker.controller);
  await settings(page,"85");
  await warmup(page);
  await expect(next(page)).toContainText("Готово 1 из 3");
  await expect(next(page)).toBeFocused();
  await shot(page,"next");
  await next(page).click();
  await key(page).click({force:true});
  await expect(next(page)).toContainText("Готово 2 из 3");
  await expect(next(page)).toContainText("Шаг 3");
  await context.setOffline(true);
  await page.reload();
  await expect(page.locator("#title")).toHaveText("Andante");
  await open(page);
  await expect(page.locator(".lessonRing")).toHaveText("2/3");
  await expect(step(page,2)).toHaveAttribute("aria-current","step");
  await expect(step(page,2)).toContainText("85 %");
  await expect(page.locator(".lessonTarget")).toContainText("Без отсчёта");
  await shot(page,"resume");
  await step(page,2).click();
  await key(page).click({force:true});
  await expect(next(page)).toContainText("Занятие завершено");
  await next(page).click();
  await expect(page.locator(".trainingStep .done")).toHaveCount(3);
  await expect(page.locator(".lessonRing")).toHaveText("3/3");
  expect((await diary(page)).map(s=>s.insight.lesson.step)).toEqual([0,1,2]);
  await shot(page,"finish");
});

test("one timed pass never counts as two even at the minimum tempo",async({page})=>{
  await visit(page);
  await settings(page,"40");
  await step(page,2).click();
  await key(page).click({force:true});
  await expect(next(page)).toContainText("Готово 1 из 3");
  await expect(next(page)).toContainText("Шаг 1");
  await page.locator("#resultCloseButton").click();
  await open(page);
  await expect(page.locator(".trainingStep .done")).toHaveCount(1);
  await expect(step(page,2).locator(".done")).toHaveCount(1);
});

test("a missed left note, successful hand warmup and changing goals keep the earned step",async({page})=>{
  await visit(page,[],[note(48)]);
  await settings(page);
  await step(page,2).click();
  await expect(next(page)).toContainText("Повторить шаг 3");
  await page.locator("#resultCloseButton").click();
  await open(page);
  await button(page,"Настроить").click();
  await button(page,"По рекомендациям").click();
  await expect(step(page,0)).toContainText("Левая");
  await warmup(page,48);
  await page.locator("#resultCloseButton").click();
  await open(page);
  await expect(step(page,0)).toContainText("Левая");
  await expect(step(page,0).locator(".done")).toHaveCount(1);
  await settings(page,"65");
  await expect(page.locator(".lessonRing")).toHaveText("0/3");
  await settings(page,"100");
  await expect(page.locator(".lessonRing")).toHaveText("1/3");
});

test("slowing mid-run and returning to the goal cannot earn a timed step",async({page})=>{
  await visit(page,[note(60,0,1.6)]);
  await settings(page);
  await step(page,2).click();
  await key(page).click({force:true});
  await page.keyboard.press("BracketLeft");
  await expect(page.locator("#tempoSlider")).toHaveValue("95");
  await page.waitForTimeout(160);
  await page.keyboard.press("BracketRight");
  await expect(page.locator("#tempoSlider")).toHaveValue("100");
  await expect(next(page)).toContainText("Держите темп от 100 %");
  await expect(page.locator("#resultAccuracy")).toHaveText("100 %");
  expect((await diary(page))[0].insight.lesson.minimum).toBe(95);
  await next(page).click();
  await key(page).click({force:true});
  await expect(next(page)).toContainText("Готово 1 из 3");
});

test("count-in is excluded from the diary and keeps the global setting unchanged",async({page})=>{
  await visit(page,[note(60,0,.1)],[],120);
  await step(page,2).click();
  await expect(page.locator("#countInToggle")).not.toBeChecked();
  await key(page).click({force:true});
  await expect(next(page)).toContainText("Повторить шаг 3");
  await expect(page.locator("#resultCounts")).toContainText("Лишние 0");
  expect((await diary(page))[0].seconds).toBe(0);
  await page.locator("#resultRetryButton").click();
  await expect(page.locator("#resultCard")).toBeHidden();
  await page.locator("#rollCanvas").press("ArrowRight");
  await expect(page.locator("#resultCard")).toBeVisible();
  await expect(next(page)).toBeHidden();
});

test("manual bar goal skips rests, rejects unavailable parts and opens from the error map",async({page})=>{
  await visit(page,[note(60,0),note(64,12)],[note(48,4)]);
  await button(page,"Настроить").click();
  const measure=page.getByLabel("Главный такт");
  await measure.fill("99");
  await expect(button(page,"Применить")).toBeDisabled();
  await measure.fill("3");
  await expect(button(page,"Применить")).toBeDisabled();
  await button(page,"К следующему такту с нотами").click();
  await expect(measure).toHaveValue("4");
  await expect(dialog(page).locator('select option[value=left]')).toHaveJSProperty("disabled",true);
  await button(page,"Применить").click();
  await expect(step(page,0)).toContainText("Такт 4");
  await dialog(page).locator(".errorMap button").nth(1).click();
  await button(page,"Взять такт 2 в план").click();
  await expect(step(page,0)).toContainText("Такт 2");
  await warmup(page,48);
  await expect(next(page)).toContainText("Соедините обе руки");
});

test("shelf resumes a completed step in a second profile session",async({browser,page,baseURL})=>{
  const username="plan-"+randomUUID(),password=randomUUID();
  const second=await browser.newContext({baseURL});
  const other=await second.newPage();
  async function login(tab,create) {
    await button(tab,"Мои пьесы").click();
    await tab.getByPlaceholder("Имя пользователя").fill(username);
    await tab.getByPlaceholder("Пароль").fill(password);
    await button(tab,create?"Создать профиль":"Войти").click();
    await expect(dialog(tab)).toContainText(username);
  }
  try {
    await visit(page);
    await settings(page,"75");
    await warmup(page);
    await page.locator("#resultCloseButton").click();
    await open(page);
    await login(page,true);
    await page.getByLabel(/Добавить в профиль локальные попытки/).check();
    await button(page,"Добавить текущую пьесу").click();
    await expect(button(page,"Синхронизировать сейчас")).toBeVisible();
    await other.goto("/");
    await expect(other.locator("#title")).toHaveText("Clair de Lune");
    await open(other);
    await login(other,false);
    await dialog(other).locator(".scoreRows button").filter({hasText:"Andante"}).first().click();
    await expect(other.locator("#title")).toHaveText("Andante");
    await open(other);
    await expect(other.locator(".lessonRing")).toHaveText("1/3");
    await expect(step(other,1)).toHaveAttribute("aria-current","step");
    await expect(step(other,2)).toContainText("75 %");
  } finally {await second.close();}
});
test.describe("wait mode across the on-screen keyboard",()=>{
  test.use({hasTouch:true,isMobile:true,viewport:{width:390,height:844},deviceScaleFactor:2});
  test("the next distant key follows a touch without losing the keyboard tab stop",async({page})=>{
    await visit(page,[note(60,0,.5),note(88,.5,.5),note(48,1,.5)]);
    await step(page,0).tap();
    for(const pitch of [60,88,48]) {
      const target=key(page,pitch);
      await expect(target).toHaveClass(/waitTarget/);
      await expect(target).toBeInViewport({ratio:.95});
      await expect(page.locator('.key[tabindex="0"]')).toHaveCount(1);
      const box=await target.boundingBox();
      // Tap the exposed part of a white key, below its black neighbours.
      await target.tap({position:{x:Math.floor(box.width/2),y:Math.floor(box.height*.82)}});
    }
    await expect(next(page)).toContainText("Готово 1 из 3");
    await expect(page.locator("#resultAccuracy")).toHaveText("100 %");
  });
});

test("a held screen key stays in place while waiting for a distant pitch",async({page})=>{
  await page.setViewportSize({width:390,height:844});
  await visit(page,[note(60,0,.5),note(88,.5,.5)]);
  await step(page,0).click();
  const start=key(page,60);
  await expect(start).toHaveClass(/waitTarget/);
  const box=await start.boundingBox();
  await page.mouse.move(box.x+box.width/2,box.y+box.height*.84);
  await page.mouse.down();
  await expect(page.locator("#waitPrompt")).toContainText("E6");
  await expect(start).toBeVisible();
  await page.mouse.up();
  await expect(key(page,88)).toHaveClass(/waitTarget/);
  await expect(key(page,88)).toBeInViewport();
  await expect(page.locator('.key[tabindex="0"]')).toBeFocused();
});

for(const [width,height] of [[320,568],[390,844],[844,390],[1280,800]]) {
  test("settings and continuation fit "+width,async({page})=>{
    await page.setViewportSize({width,height});
    await visit(page);
    await button(page,"Настроить").click();
    expect(await dialog(page).locator(".studioContent").evaluate(el=>el.scrollWidth-el.clientWidth)).toBeLessThanOrEqual(1);
    await shot(page,"setup-"+width);
    await button(page,"Применить").click();
    await warmup(page);
    await expect(next(page)).toBeInViewport({ratio:.97});
    await expect(page.locator("#resultCloseButton")).toBeInViewport({ratio:.97});
    await shot(page,"pass-"+width);
  });
}
