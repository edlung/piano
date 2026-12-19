import {test,expect} from "@playwright/test";
import {writeArrangementMidi} from "../../apps/web/src/midi-writer.js";
import {randomUUID} from "node:crypto";

const box=p=>p.locator(".studioDialog");
const button=(p,name)=>box(p).getByRole("button",{name,exact:true});
const one=[60,62,64,65],phrase=Array(4).fill(one).flat();
async function visit(p) {
  await p.emulateMedia({reducedMotion:"reduce"});
  await p.goto("/");
  await expect(p.locator("#title")).toHaveText("Clair de Lune");
}
async function importNotes(p,notes,title="Etude"){
  const rightHand=notes.map((pitch,startBeat)=>({pitch,startBeat,durationBeats:.94,velocity:79}));
  const data=writeArrangementMidi({tempoEvents:[{beat:0,bpm:120}]},{leftHand:[],rightHand});
  await p.locator("#midiFile").setInputFiles({name:title+".mid",mimeType:"audio/midi",buffer:Buffer.from(data)});
  await expect(p.locator("#title")).toHaveText(title);
}
async function pageOf(p,name) {
  await p.locator("#home").click();
  await button(p,name).click();
}
const diary=p=>p.evaluate(()=>{
  const who=JSON.parse(localStorage.getItem("piano_auth_user")||"null")?.user_id??"local";
  return JSON.parse(localStorage.getItem("piano:diary:1:"+who)||"{}");
});
async function play(p,notes,timed=false) {
  if(timed)await p.waitForFunction(()=>document.querySelector("#practiceSummary")?.textContent.includes("Играем"));
  await p.evaluate(async ({notes,timed})=>{
    const start=performance.now();
    for(const [i,n] of notes.entries()){
      const t=start+500*i-performance.now();
      if(timed&&t>0)await new Promise(r=>setTimeout(r,t));
      const key=document.querySelector('.key[data-pitch="'+n+'"]');
      if(!timed&&!key?.classList.contains('waitTarget'))throw Error('Missing target '+n);
      for(const type of ['pointerdown','pointerup'])key.dispatchEvent(new PointerEvent(type,{bubbles:true,pointerId:1}));
    }
  },{notes,timed});
  await expect(p.locator(".dayNext")).toBeVisible();
}
for(const warm of [true,false])test("fifth bar after finishing the day, warm-up "+warm,async({page:p})=>{
  test.setTimeout(44000);
  await p.setViewportSize({width:390,height:844});
  await p.clock.setFixedTime(new Date('2026-11-02T12:00:00+01:00'));
  await visit(p);
  await importNotes(p,[...phrase,...phrase.map(n=>n+7)]);
  await p.locator("#home").click();
  await button(p,"Сегодня меньше времени").click();
  await p.locator(".dayLengths").getByText("5 мин",{exact:true}).click();
  await p.locator(".dayStart").click();
  await expect(p.locator('.key.waitTarget')).toHaveCount(1);
  await play(p,phrase);
  await p.locator(".dayNext").click();await play(p,phrase,true);
  const old=(await diary(p)).cursor;
  await expect(p.locator(".dayNext")).toContainText("Такты 5–8");
  await p.locator(".dayOutcome").getByText("Завершить занятие").click();
  await expect(p.locator(".daySummary")).toContainText("такты 5–8");
  expect((await diary(p)).cursor.closed).toBe(true);
  await p.clock.setFixedTime(new Date('2026-11-03T12:00:00+01:00'));
  await p.reload();await expect(p.locator("#title")).toHaveText("Etude");
  await expect(p.locator("#lessonLaunch")).toContainText("Такты 5–8");
  await expect(p.locator("#lessonLaunch")).toContainText("Разбор 85 % · цель 100 %");
  if(warm) {
    await p.locator("#home").click();
    await expect(p.locator(".dayTask")).toContainText("Такты 5–8");
    await button(p,"Сначала повторить 1–4").click();
    await expect(p.locator('.key.waitTarget')).toHaveCount(1);
    await play(p,phrase);
    await expect(p.locator(".dayNext")).toContainText("Такты 5–8");
    await p.locator(".dayNext").click();
  } else await p.locator("#lessonLaunch").click();
  await expect(p.locator('.key.waitTarget[data-pitch="67"]')).toBeVisible();
  const fresh=(await diary(p)).cursor;
  expect(fresh.id).not.toBe(old.id);
  expect(fresh.first).toBe(4);expect(fresh.hand).toBe("both");
  if(!warm)expect(fresh.elapsed).toBe(0);
  if(warm) {
    const second=phrase.map(n=>n+7);
    await play(p,second);await p.locator(".dayNext").click();await play(p,second,true);
    await expect(p.locator(".dayNext")).toContainText("Соедините фразы · Такты 1–8");
  }
});

test("no keyboard input is not a completed performance",async({page:p})=>{
  await visit(p);await importNotes(p,one);
  await pageOf(p,"Репертуар");
  await box(p).getByLabel("В работе").check();
  await box(p).getByLabel("Такт отсчёта").uncheck();
  await button(p,"Сыграть целиком без подсказок").click();
  await expect(p.locator("#resultTitle")).toHaveText("Нет входных нот");
  await expect(p.locator(".pathRecap")).not.toContainText("Полное исполнение");
  await expect(p.locator("#resultSlowerButton")).toBeHidden();
  await expect(p.locator("#resultRetryButton")).toHaveClass(/primaryButton/);
  await expect(p.locator("#resultRetryButton")).toHaveText("Повторить");
  await expect(p.locator("#resultReview")).toBeHidden();
  await expect(p.locator(".pathRecap").getByText("Проверить клавиатуру")).toBeVisible();
  await p.locator(".pathRecap").getByText("К пьесе").click();
  await pageOf(p,"Репертуар");
  await expect(box(p)).not.toContainText("Есть полный проход");
  await expect(box(p)).toContainText("Нет входных нот");
});

test("three local scores retain their order across a reload and skip",async({page:p})=>{
  await visit(p);
  for(const [i,name] of ["Atlas","Breeze","Carol"].entries()){
    await importNotes(p,one.map(n=>n+i),name);
    await pageOf(p,"Репертуар");await box(p).getByLabel("В работе").check();
    if(i<2)await p.locator(".studioClose").click();
  }
  await expect(p.locator(".agendaItem")).toHaveCount(3);
  await button(p,"Закрепить первой").last().click();
  await button(p,"Начать очередь · 3 из 3").click();
  await expect(p.locator(".key.waitTarget")).toHaveCount(1);
  await p.locator("#play").click();
  await p.reload();await expect(p.locator("#title")).toHaveText("Carol");
  await p.locator("#home").click();await button(p,"Пропустить пьесу").click();
  expect((await diary(p)).route.line.length).toBe(2);
  await p.locator(".dayStart").click();
  await expect(p.locator("#title")).toHaveText("Atlas");
  await expect(p.locator(".key.waitTarget")).toHaveCount(1);
});

test("a signed-in queue can continue from a different browser",async({page:p,browser,baseURL})=>{
  const name="line-"+randomUUID(),pass=randomUUID();
  const ctx=await browser.newContext({baseURL});
  try {
    const other=await ctx.newPage();
    for(const page of [p,other]){
      await visit(page);await pageOf(page,"Мои пьесы");
      await page.getByPlaceholder("Имя пользователя").fill(name);
      await page.getByPlaceholder("Пароль").fill(pass);
      await button(page,page===p?"Создать профиль":"Войти").click();
      await expect(box(page)).toContainText(name);
      await page.locator(".studioClose").click();
      if(page===p){
        await importNotes(p,phrase,"River");
        await pageOf(p,"Мои пьесы");await button(p,"Добавить текущую пьесу").click();
        await expect(button(p,"Синхронизировать сейчас")).toBeVisible();
        await p.locator(".studioClose").click();
        await pageOf(p,"Репертуар");await box(p).getByLabel("В работе").check();
        await button(p,"Начать очередь · 1 из 1").click();
        await expect(p.locator(".key.waitTarget")).toHaveCount(1);
        await p.locator("#play").click();
        await expect.poll(async()=> (await diary(p)).dirty).toBe(false);
      }
    }
    await expect.poll(async()=> (await diary(other)).route?.line?.length).toBe(1);
    await other.locator("#home").click();await other.locator(".dayStart").click();
    await expect(other.locator("#title")).toHaveText("River");
    await expect(other.locator(".key.waitTarget")).toHaveCount(1);
    expect((await diary(other)).cursor.id).toBe((await diary(p)).cursor.id);
  } finally {await ctx.close();}
});

test("a successful take needs a different day for confirmation and survives a failed repeat",async({page:p})=>{
  test.setTimeout(35000);
  await p.clock.setFixedTime(new Date("2026-12-10T13:00:00Z"));
  await visit(p);await importNotes(p,[...one,...one]);
  for(const i of [0,1,2,3]) {
    if(i===2)await p.clock.setFixedTime(new Date("2026-12-11T13:00:00Z"));
    await pageOf(p,"Репертуар");
    if(!i)await box(p).getByLabel("В работе").check();
    await box(p).getByLabel("Такт отсчёта").uncheck();
    await button(p,"Сыграть целиком без подсказок").click();
    if(i<3) {
      await p.evaluate(async notes=>{
        const start=performance.now();
        for(const [index,n] of notes.entries()) {
          const delay=start+index*500-performance.now();
          if(delay>0)await new Promise(r=>setTimeout(r,delay));
          const key=document.querySelector('.key[data-pitch="'+n+'"]');
          for(const type of ["pointerdown","pointerup"])key.dispatchEvent(new PointerEvent(type,{pointerId:1,bubbles:true}));
        }
      },[...one,...one]);
    }
    await expect(p.locator("#resultTitle")).toHaveText(i===3?"Нет входных нот":"Цель достигнута");
    await p.locator(".pathRecap").getByText("К пьесе").click();
    await pageOf(p,"Репертуар");
    if(i<2)await expect(box(p)).not.toContainText("Подтверждено в другой день");
    else await expect(box(p)).toContainText("Подтверждено в другой день");
    await p.locator(".studioClose").click();
  }
});
