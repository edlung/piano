import {test,expect} from "@playwright/test";
import {randomUUID} from "node:crypto";
import {writeArrangementMidi} from "../../apps/web/src/midi-writer.js";
test.use({viewport:{width:390,height:844},timezoneId:"UTC",reducedMotion:"reduce"});
const panel=p=>p.locator(".studioDialog");
const button=(p,name)=>panel(p).getByRole("button",{name,exact:true});
const click=(p,name)=>button(p,name).click();
const close=p=>p.locator(".studioClose").click();
const fold=p=>p.locator(".concertBody > .programList > summary").first();
const route=p=>p.locator(".sectionRoute");
async function open(p){
  await p.locator("#home").click();await click(p,"Репертуар");
  await p.locator(".concert21 summary").first().click();
}
async function load(p){
  await p.goto("/");await expect(p.locator("#title")).toHaveText("Clair de Lune");
  const part=pitch=>Array.from({length:3},(_,i)=>({pitch,startBeat:i*4,durationBeats:1,velocity:88}));
  const data=writeArrangementMidi({tempoEvents:[{beat:0,bpm:158}]},{leftHand:part(48),rightHand:part(72)});
  await p.locator("#midiFile").setInputFiles({name:"Luna.mid",mimeType:"audio/midi",buffer:Buffer.from(data)});
  await expect(p.locator("#title")).toHaveText("Luna");
}
async function prepare(p){
  await open(p);
  await p.locator(".concertItem input[type=number]").fill("100");
  await p.locator(".concertItem input[type=checkbox]").uncheck();
  await click(p,"Добавить текущую пьесу в программу");
  await expect(button(p,"Убрать · Luna")).toBeVisible();
}
async function parts(p){
  await p.locator(".keyboardJourney > summary").click();
  await expect(route(p)).toContainText("Разобрано по частям");
}
async function play(p){
  await p.locator(".stageKeys").evaluate(root=>{
    const label=document.querySelector(".stagePlay strong");
    const observer=new MutationObserver(()=>{
      if(!label.textContent.includes("Такт 1"))return;
      observer.disconnect();
      for(let i=0;i<3;i++)setTimeout(()=>{
        for(const key of ["C3","C5"])root.querySelector('[aria-label="'+key+'"]').click();
      },i*240000/158);
    });
    observer.observe(label,{childList:true});
  });
}
test("25 · part, different day, saved help and a whole performance have distinct credit",async({page:p})=>{
  test.setTimeout(49000);
  await p.clock.setFixedTime(new Date("2026-12-20T12:00Z"));
  await load(p);await prepare(p);await parts(p);
  await click(p,"Продолжить с такта 1");await play(p);
  await expect(route(p)).toContainText("На 100 % · 1 из 1",{timeout:12500});
  await expect(route(p)).toContainText("В другой день · 0 из 1");
  await expect(p.locator(".concertReport")).toHaveCount(0);
  await expect(p.locator(".wholeWeek")).toContainText("После разбора по частям · проверено 0 из 3");
  await p.clock.setFixedTime(new Date("2026-12-21T12:00Z"));
  await click(p,"Повторить с такта 1");await play(p);
  await expect(route(p)).toContainText("В другой день · 1 из 1",{timeout:12500});
  await route(p).locator("summary").filter({hasText:"Сравнить исполнение"}).click();
  await p.clock.setFixedTime(new Date("2026-12-21T12:01Z"));
  await click(p,"Образец такта");
  await expect(button(p,"Образец такта")).toHaveAttribute("aria-pressed","true");
  await p.clock.setFixedTime(new Date("2026-12-21T12:02Z"));
  await click(p,"Сыграть пьесу целиком");await play(p);
  await expect(p.locator(".wholeWeek")).toContainText("После разбора по частям · проверено 3 из 3",{timeout:13000});
  await expect(p.locator(".wholeWeek")).toContainText("С подсказкой");
});
test("25 · two offline phones keep separate places and resolve the cursor after reconnect",async({page:p,browser,baseURL})=>{
  test.setTimeout(54000);
  const name="parts-"+randomUUID(),password=randomUUID();
  async function sign(q,first){
    await q.locator("#home").click();await click(q,"Мои пьесы");
    await q.getByPlaceholder("Имя пользователя").fill(name);
    await q.getByPlaceholder("Пароль").fill(password);
    await click(q,first?"Создать профиль":"Войти");await expect(panel(q)).toContainText(name);
  }
  await load(p);await sign(p,true);await click(p,"Добавить текущую пьесу");
  await expect(button(p,"Синхронизировать сейчас")).toBeVisible();
  await close(p);await prepare(p);
  await fold(p).click();await p.getByLabel("Название программы").fill("Вечер");
  await click(p,"Сохранить программу в библиотеке");await expect(fold(p)).toHaveText("Вечер · в библиотеке");
  const other=await browser.newContext({baseURL,reducedMotion:"reduce",serviceWorkers:"block"});
  try{
    const q=await other.newPage();
    await q.goto("/");await expect(q.locator("#title")).toHaveText("Clair de Lune");
    await sign(q,false);await close(q);await open(q);
    await expect(q.locator(".concertBody")).toContainText("Подготовить программу · Вечер");
    await fold(q).click();await click(q,"Подготовить программу · Вечер");
    await expect(fold(q)).toHaveText("Вечер · в библиотеке");
    for(const page of [p,q]){
      const t=page===p?"60":"75";
      await page.context().setOffline(true);await parts(page);
      const speed=route(page).locator("input[type=number]");
      await speed.fill(t);await speed.press("Tab");
      await expect(route(page).locator("input[type=number]")).toHaveValue(t);
      await close(page);await open(page);
      await expect(fold(page)).toContainText("ожидает отправки");
    }
    for(const page of [p,q]){
      await page.context().setOffline(false);await expect(fold(page)).toHaveText("Вечер · в библиотеке");
    }
    await parts(q);await expect(route(q)).toContainText("На устройствах выбраны разные места");
    await route(q).getByRole("button",{name:/60 %/}).click();
    await expect(route(q).locator("input[type=number]")).toHaveValue("60");
    await expect(fold(q)).toHaveText("Вечер · в библиотеке");
    await close(p);await p.locator("#home").click();
    await expect(p.locator(".dayStart").first()).toHaveText("Продолжить с такта 1");
    await expect(p.locator(".dayTask")).toContainText("60 %");
    await p.locator(".dayStart").first().click();await expect(p.locator(".stageNotes")).toContainText("Наизусть");
  }finally{await other.close();}
});
