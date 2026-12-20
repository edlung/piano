import {test,expect} from "@playwright/test";
import {randomUUID} from "node:crypto";
import {EXAMPLES} from "../../apps/web/src/examples.js";

test.use({viewport:{width:390,height:844},timezoneId:"UTC",reducedMotion:"reduce"});
const click=(p,name)=>p.locator(".studioDialog").getByRole("button",{name,exact:true}).click();
const fold=p=>p.locator(".concertBody > .programList > summary").first();
async function load(p){
  await p.goto("/");await expect(p.locator("#title")).toHaveText("Clair de Lune");
  const m=EXAMPLES.find(e=>e.id==="scale-c").createMidi();
  await p.locator("#midiFile").setInputFiles({name:"Гамма.mid",mimeType:"audio/midi",buffer:Buffer.from(m)});
  await expect(p.locator("#title")).toHaveText("Гамма");
}
async function open(p){
  await p.locator("#home").click();await click(p,"Репертуар");
  await p.locator(".concert21 summary").first().click();
}
async function prepare(p){
  await open(p);
  await p.locator(".concertItem input[type=number]").fill("100");
  await p.locator(".concertItem input[type=checkbox]").first().uncheck();
  await click(p,"Добавить текущую пьесу в программу");
}
async function choose(p){
  await p.locator(".keyboardJourney > summary").first().click();
  const speed=p.locator(".sectionRoute input[type=number]");
  await speed.fill("60");await speed.press("Tab");await expect(speed).toHaveValue("60");
  await p.locator(".joinList summary").click();
  await p.locator(".joinList button").last().click();
}
test("26 · offline stop, day change and precise seam",async({page:p})=>{
  await p.clock.setFixedTime(new Date("2026-12-20T12:00Z"));
  await load(p);await p.waitForFunction(()=>!!navigator.serviceWorker.controller);
  await p.context().setOffline(true);await prepare(p);await choose(p);
  await expect(p.locator(".stagePlay strong")).toContainText("Отсчёт");
  await click(p,"Остановить исполнение");
  await expect(p.locator(".partVerdict")).toContainText("Место сохранено");
  await p.locator(".studioClose").click();await p.clock.setFixedTime(new Date("2026-12-21T12:00Z"));
  await p.reload();await expect(p.locator("#title")).toHaveText("Гамма");await p.locator("#home").click();
  const start=p.locator(".dayStart").first();
  await expect(start).toHaveText("Продолжить переход 3 → 4");
  await start.click();await expect(p.locator(".stagePlay")).toContainText("Такты 3–4 · Правая · стык");
  await p.evaluate(()=>window.dispatchEvent(new Event("piano:port-lost")));
  await expect(p.locator(".partVerdict")).toContainText("MIDI отключено");
  await expect(p.locator(".sectionRoute")).toContainText("Разобрано по частям · 0 из 3");
  await p.locator(".chainRoute summary").click();
  await click(p,"Играть дальше");await expect(p.locator(".stagePlay")).toContainText("играть дальше");
  await click(p,"Остановить исполнение");
  await expect(p.locator(".concertReport")).toHaveCount(0);
});
test("26 · no false save on quota error, unscored local session",async({page:p})=>{
  await load(p);await prepare(p);await p.locator(".keyboardJourney > summary").click();
  await p.evaluate(()=>{
    const put=IDBObjectStore.prototype.put;
    IDBObjectStore.prototype.put=function(...args){
      if(this.transaction.db.name==="piano-concert-21"){
        IDBObjectStore.prototype.put=put;
        throw new DOMException("Full","QuotaExceededError");
      }
      return put.apply(this,args);
    };
  });
  await click(p,"Продолжить с такта 1");
  await expect(p.locator(".partNotice")).toContainText("Место не сохранено");
  await click(p,"Сыграть без сохранения");await click(p,"Остановить исполнение");
  await expect(p.locator(".partVerdict")).toContainText("Позиция и итог не сохранены");
  await expect(p.locator(".partVerdict")).not.toContainText("Место сохранено");
});
test("26 · a second profile client gets the selected hand and tempo",async({page:p,browser,baseURL})=>{
  test.setTimeout(44000);
  const user="seam-"+randomUUID(),password=randomUUID();
  async function sign(q,first){
    await q.locator("#home").click();await click(q,"Мои пьесы");
    await q.getByPlaceholder("Имя пользователя").fill(user);
    await q.getByPlaceholder("Пароль").fill(password);
    await click(q,first?"Создать профиль":"Войти");await expect(q.locator(".studioDialog")).toContainText(user);
  }
  await load(p);await sign(p,true);await click(p,"Добавить текущую пьесу");
  await expect(p.locator(".studioDialog")).toContainText("Синхронизировать сейчас");
  await p.locator(".studioClose").click();await prepare(p);
  await fold(p).click();await p.getByLabel("Название программы").fill("Связность");
  await click(p,"Сохранить программу в библиотеке");
  await expect(fold(p)).toHaveText("Связность · в библиотеке");
  await choose(p);await click(p,"Остановить исполнение");
  await expect(fold(p)).toHaveText("Связность · в библиотеке");
  const other=await browser.newContext({baseURL,reducedMotion:"reduce",serviceWorkers:"block"});
  try{
    const q=await other.newPage();await q.goto("/");await expect(q.locator("#title")).toHaveText("Clair de Lune");
    await sign(q,false);await q.locator(".studioClose").click();await open(q);
    await expect(q.locator(".concertBody")).toContainText("Подготовить программу · Связность");
    await fold(q).click();await click(q,"Подготовить программу · Связность");
    await expect(fold(q)).toHaveText("Связность · в библиотеке");
    await q.locator(".studioClose").click();await q.locator("#home").click();
    await expect(q.locator(".dayStart").first()).toHaveText("Продолжить переход 3 → 4");
    await expect(q.locator(".dayTask")).toContainText("60 %");
    await q.locator(".dayStart").first().click();
    await expect(q.locator(".stagePlay")).toContainText("Такты 3–4 · Правая · стык");
  }finally{await other.close();}
});
