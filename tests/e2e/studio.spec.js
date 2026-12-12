import { test, expect } from "@playwright/test";
import { writeArrangementMidi } from "../../apps/web/src/midi-writer.js";
import { randomUUID } from "node:crypto";

const dialog = page => page.locator(".studioDialog");
const button = (page,name) => dialog(page).getByRole("button",{name,exact:true});
async function open(page,tab="Занятие") {
  await page.locator("#practice").click();
  await page.getByText("План на сегодня и карта ошибок",{exact:true}).click();
  await expect(dialog(page)).toBeVisible();
  if (tab!=="Занятие") await button(page,tab).click();
}
async function visit(page) {
  await page.emulateMedia({reducedMotion:"reduce"});
  await page.goto("/");
  await expect(page.locator("#title")).toHaveText("Clair de Lune");
}
async function file(page) {
  const score=writeArrangementMidi({tempoEvents:[{beat:0,bpm:120}]},
    {leftHand:[],rightHand:[{pitch:60,startBeat:0,durationBeats:.35,velocity:92}]});
  await page.locator("#midiFile").setInputFiles({name:"Study.mid",mimeType:"audio/midi",buffer:Buffer.from(score)});
  await expect(page.locator("#title")).toHaveText("Study");
}
test("the daily drill starts and a scored result adds the interactive chart",async({page})=>{
  await visit(page);
  await file(page);
  await open(page);
  await expect(dialog(page).locator(".trainingStep")).toHaveCount(3);
  await dialog(page).locator(".trainingStep").first().click();
  const key=page.locator('.key[data-pitch="60"]');
  await expect(key.locator(".fingerHint")).toBeVisible();
  await key.click();
  await expect(page.locator("#resultMetrics")).toContainText("без оценки ритма");
  await page.locator("#resultCloseButton").click();
  await open(page);
  await expect(dialog(page).locator(".sessionGraph button")).toHaveCount(1);
  await expect(dialog(page).locator(".trainingStep").last()).toContainText("100 %");
  await expect(dialog(page).locator(".errorMap .ok")).toHaveCount(1);
  await button(page,"Повторять такт 1").click();
  await expect(page.locator("#loop")).toHaveAttribute("aria-pressed","true");
  await expect(page.locator("#waitPrompt")).toBeVisible();
});
test("scored misses create a hand-specific exercise and a marked bar",async({page})=>{
  await visit(page);await file(page);await open(page);
  await dialog(page).locator(".trainingStep").last().click();
  await expect(page.locator("#resultMetrics")).toContainText("Ритм",{timeout:14000});
  await page.locator("#resultCloseButton").click();
  await open(page);
  await expect(dialog(page).locator(".errorMap .hot")).toHaveCount(1);
  await expect(dialog(page).locator(".trainingStep .done")).toHaveCount(0);
  await expect(dialog(page).locator(".trainingStep").first()).toContainText("Правая");
});
test("pinned score opens from the shell without the server",async({page,context})=>{
  await visit(page); await file(page);
  await page.evaluate(async()=>{await navigator.serviceWorker.ready;});
  await page.waitForFunction(()=>Boolean(navigator.serviceWorker.controller));
  await open(page,"Мои пьесы");
  await button(page,"Закрепить текущую офлайн").click();
  await expect(button(page,"Study")).toBeVisible();
  await button(page,"Закрыть студию").click();
  await page.locator('[data-panel=library]').first().click();
  await page.locator('[data-example=ode]').click();
  await expect(page.locator("#title")).toHaveText("Ода к радости");
  await context.setOffline(true);
  try {
    await page.reload();
    await expect(page.locator("#title")).toHaveText("Ода к радости");
    await open(page,"Мои пьесы");
    await button(page,"Study").click();
    await expect(page.locator("#title")).toHaveText("Study");
  } finally { await context.setOffline(false); }
});
test("two devices share a position and keep both versions on conflict",async({browser,page,baseURL})=>{
  const name="pianist-"+randomUUID(),pass=randomUUID();
  const other=await browser.newContext({baseURL});
  const remote=await other.newPage();
  async function signIn(tab,first) {
    await open(tab,"Мои пьесы");
    await tab.getByPlaceholder("Имя пользователя").fill(name);
    await tab.getByPlaceholder("Пароль").fill(pass);
    await button(tab,first ? "Создать профиль":"Войти").click();
    await expect(dialog(tab)).toContainText(name);
  }
  try {
    await visit(page);
    await page.locator("#speed").click();
    await page.getByRole("button",{name:"0.75×"}).click();
    await signIn(page,true);
    await button(page,"Добавить текущую пьесу").click();
    await expect(button(page,"Синхронизировать сейчас")).toBeVisible();
    await visit(remote);
    await signIn(remote,false);
    await dialog(remote).locator(".scoreRows button").filter({hasText:"Clair de Lune"}).first().click();
    await expect(dialog(remote)).toBeHidden();
    await expect(remote.locator("#tempoSlider")).toHaveValue("75");
    await expect(remote.locator("#timeline")).not.toHaveAttribute("aria-valuenow","0");
    const saved=page.waitForResponse(res=>res.request().method()==="PUT");
    await button(page,"Синхронизировать сейчас").click();
    expect((await saved).status()).toBe(200);
    await open(remote,"Мои пьесы");
    await button(remote,"Синхронизировать сейчас").click();
    await expect(dialog(remote)).toContainText("Конфликт версий");
    await button(remote,"Сохранить отдельную копию").click();
    await expect(dialog(remote).locator(".scoreRows button").filter({hasText:"Clair de Lune"})).toHaveCount(2);
    await button(remote,"Выйти").click();
    await expect(remote.getByPlaceholder("Пароль")).toBeVisible();
  } finally {await other.close();}
});
test("server load and comparison controls are reachable", async({page})=>{
  await visit(page);await open(page,"Сервер");
  await expect(dialog(page)).toContainText("Последняя обработка");
  await button(page,"Запись").click();
  await button(page,"Импортировать запись").click();
  await expect(page.locator("#audioModelCompare")).toBeVisible();
  await page.locator("#audioModelCompare").check();
  await expect(page.locator("#audioModelCompare")).toBeChecked();
});
test("Web MIDI input handles notes, zero velocity and CC64 on another channel",async({page})=>{
  await page.addInitScript(()=>{
    let port={name:"Test Piano",onmidimessage:null};
    const access={inputs:new Map([["usb",port]])};
    Object.defineProperty(navigator,"requestMIDIAccess",{value:async()=>access});
    window.addEventListener("unplug",()=>{
      access.inputs.clear();access.onstatechange();
    });
    window.addEventListener("plug",()=>{
      port={name:"New Piano",onmidimessage:null};
      access.inputs.set("usb",port);access.onstatechange();
    });
    window.addEventListener("test-midi",e=>port.onmidimessage({data:/** @type {CustomEvent} */(e).detail}));
  });
  const send=(...data)=>page.evaluate(bytes=>window.dispatchEvent(new CustomEvent("test-midi",{detail:bytes})),data);
  await visit(page);
  await page.locator('[data-panel="midi"]').first().click();
  await expect(page.locator("#midiStatusButton")).toHaveClass(/connected/);
  await send(0xb1,64,127);
  await expect(page.locator("body")).toHaveClass(/midiPedal/);
  const key=page.locator('.key[data-pitch="60"]');
  await send(0x91,60,85);
  await expect(key).toHaveClass(/active/);
  await send(0x91,60,0);
  await expect(key).not.toHaveClass(/active/);
  await send(0xb1,64,10);
  await expect(page.locator("body")).not.toHaveClass(/midiPedal/);
  await send(0x91,60,90);
  await send(0xb1,64,127);
  await page.evaluate(()=>window.dispatchEvent(new Event("unplug")));
  await expect(key).not.toHaveClass(/active/);
  await expect(page.locator("body")).not.toHaveClass(/midiPedal/);
  await page.evaluate(()=>window.dispatchEvent(new Event("plug")));
  await send(0x91,60,90);
  await expect(key).toHaveClass(/active/);
  await send(0x81,60,64);
  await expect(key).not.toHaveClass(/active/);
});

test("compare the passes, filter suggested overtones and restore the edit",async({page})=>{
  await visit(page);
  await page.evaluate(()=>{
    const note=(id,pitch,velocity)=>({id,pitch,velocity,start:0,duration:1,hand:"right"});
    const analysis={tempo:120,duration:2,waveform:[20,95,45,12,1],pedal:[{beat:0,value:127},{beat:1,value:0}],
      comparison:{primaryOnly:["n2"],suspect:["n2"],alternateOnly:[],matched:1}};
    /** @type {any} */(window).__PIANO_TRAINER_TEST__.loadAudioImportResult({
      jobId:"test-comparison",timelineTrack:{id:"duet",name:"Duet",analysis,notes:[note("n1",60,90),note("n2",72,35)]},
    });
  });
  await page.getByRole("button",{name:"План занятия",exact:true}).click();
  await button(page,"Запись").click();
  await expect(dialog(page).locator(".compareChart")).toBeVisible();
  await expect(dialog(page)).toContainText("Совпало 1");
  await expect(dialog(page)).toContainText("Проверить на слух · 1");
  await button(page,"Убрать отмеченные ноты с возможностью отмены").click();
  await page.locator("#toastRegion").getByRole("button",{name:"Отменить",exact:true}).click();
  await open(page,"Запись");
  await expect(dialog(page)).toContainText("Проверить на слух · 1");
});

for (const [width,height] of [[390,844],[1024,768]]) {
  test.describe("touch "+width,()=>{
    test.use({hasTouch:true,isMobile:true,deviceScaleFactor:2,viewport:{width,height}});
    test("open plan and play from touch screen",async({page})=>{
      await visit(page); await file(page);
      await page.locator("#practice").tap();
      await page.getByText("План на сегодня и карта ошибок",{exact:true}).tap();
      await dialog(page).locator(".trainingStep").first().tap();
      await page.locator('.key[data-pitch="60"]').tap();
      await expect(page.locator("#resultMetrics")).toContainText("без оценки ритма");
    });
  });
}
for(const [width,height] of [[320,568],[390,844],[844,390],[1024,768],[1280,840]]) {
  test("training plan stays usable at "+width,async({page})=>{
    await page.setViewportSize({width,height});
    await visit(page); await open(page);
    const frame=dialog(page);
    if(process.env.PIANO_PREVIEW && [390,1280].includes(width)) {
      await page.screenshot({path:process.env.PIANO_PREVIEW+"/plan-"+width+".png"});
    }
    await expect(frame).toBeInViewport({ratio:.97});
    for(const label of ["Занятие","Мои пьесы","Сервер","Запись"]) {
      await button(page,label).click();
      expect(await frame.locator(".studioContent").evaluate(el=>el.scrollWidth-el.clientWidth)).toBeLessThanOrEqual(1);
    }
  });
}
