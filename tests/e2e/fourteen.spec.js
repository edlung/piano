import {test,expect} from "@playwright/test";
import {writeArrangementMidi} from "../../apps/web/src/midi-writer.js";
import {randomUUID} from "node:crypto";

const notes=[60,62,64,65,67,65,64,62];
const modal=p=>p.locator(".studioDialog");
const btn=(p,name)=>modal(p).getByRole("button",{name,exact:true});
const cursor=p=>p.evaluate(()=>JSON.parse(localStorage.getItem("piano:diary:1:local")||"{}").cursor);
async function visit(p) {
  await p.goto("/");
  await expect(p.locator("#title")).toHaveText("Clair de Lune");
}
async function load(p,title="Etude",shift=0,count=8) {
  const rightHand=Array.from({length:count},(_,startBeat)=>({
    startBeat,pitch:notes[startBeat%notes.length]+shift,durationBeats:.94,velocity:80}));
  const midi=writeArrangementMidi({tempoEvents:[{beat:0,bpm:120}]},{leftHand:[],rightHand});
  await p.locator("#midiFile").setInputFiles({name:title+".mid",mimeType:"audio/midi",buffer:Buffer.from(midi)});
  await expect(p.locator("#title")).toHaveText(title);
}
async function open(p) {
  await p.locator("#home").click();
  await btn(p,"Репертуар").click();
}
async function perform(p,n=8,tempo=100) {
  await p.evaluate(async ({events,tempo})=>{
    // Observe the count-in in this page. A second browser round trip after
    // the first beat adds tens of milliseconds to every simulated note.
    const status=document.querySelector("#practiceSummary");
    if(!status.textContent.includes("Играем"))await new Promise((resolve,reject)=>{
      const timeout=setTimeout(()=>{watch.disconnect();reject(Error("Count-in did not finish"));},8000);
      const watch=new MutationObserver(()=>{
        if(status.textContent.includes("Играем")) {
          watch.disconnect();clearTimeout(timeout);resolve(true);
        }
      });
      watch.observe(status,{childList:true,characterData:true,subtree:true});
    });
    const start=performance.now();
    for(const [i,key] of events.entries()) {
      const delay=start+50000*i/tempo-performance.now();
      if(delay>0)await new Promise(r=>setTimeout(r,delay));
      const k=document.querySelector('.key[data-pitch="'+key+'"]');
      for(const type of ["pointerdown","pointerup"])k.dispatchEvent(new PointerEvent(type,{bubbles:true,pointerId:1}));
    }
  },{events:notes.slice(0,n),tempo});
  await expect(p.locator("#resultCard")).toBeVisible();
}
async function playWaiting(p,keys) {
  for(const key of keys) {
    const target=p.locator('.key.waitTarget[data-pitch="'+key+'"]');
    await expect(target).toBeVisible();
    await target.evaluate(key=>{
      for(const type of ["pointerdown","pointerup"])key.dispatchEvent(new PointerEvent(type,{bubbles:true,pointerId:1}));
    });
  }
  await expect(p.locator("#resultCard")).toBeVisible();
}
test.beforeEach(async({page})=>{
  await page.setViewportSize({width:390,height:844});
  await page.emulateMedia({reducedMotion:"reduce"});
  await visit(page);
});

for(const good of [false,true])test("explicit recital in a five minute lesson · "+(good?"time remains":"repair and return"),async({page:p})=>{
  await load(p);
  await p.locator("#home").click();
  await btn(p,"Сегодня меньше времени").click();
  await p.locator(".dayLengths").getByText("5 мин",{exact:true}).click();
  await expect(btn(p,"Послушать фразу")).toBeVisible();
  await modal(p).getByRole("button",{name:/Проверить целиком ·/}).click();
  await perform(p,good?8:1);
  const first=await cursor(p);
  expect(first.closed).toBe(false);
  // Eight beats plus one four-beat count-in at 120 bpm, billed once.
  expect(first.elapsed).toBe(6);
  await expect(p.locator(".dayOutcome")).toContainText("Осталось 4:54");
  await expect(p.locator(".dayNext")).toBeFocused();
  if(good){
    await expect(p.locator("#resultTitle")).toHaveText("Цель достигнута");
    await expect(p.locator(".dayOutcome")).toContainText("План выполнен");
    expect(first.steps).toBe(1);
    await p.locator(".dayOutcome").getByText("Завершить занятие").click();
    const done=await cursor(p);
    expect(done.id).toBe(first.id);
    expect(done.closed).toBe(true);
    expect(done.elapsed).toBe(first.elapsed);
  } else {
    await expect(p.locator("#resultTitle")).toHaveText("Сыграно 1 из 8 нот");
    await expect(p.locator("#resultCard")).not.toContainText("Полное исполнение");
    expect(first.steps).toBe(0);
    await expect(p.locator(".dayNext")).toHaveText("Разобрать такт 1");
    await p.locator(".dayNext").click();
    await playWaiting(p,notes.slice(0,4));
    await expect(p.locator(".dayNext")).toContainText("Вернуться к контролю");
    expect((await cursor(p)).id).toBe(first.id);
    await p.locator(".dayNext").click();
    await expect(p.locator(".pathStrip")).toContainText("Контроль");
    expect((await cursor(p)).block).toBe("recital");
  }
});

test("skip the count-in in the same timer when requested",async({page:p})=>{
  await load(p);await p.locator("#home").click();
  await btn(p,"Сегодня меньше времени").click();
  await p.locator(".dayLengths").getByText("5 мин",{exact:true}).click();
  await p.locator(".lessonTimerPrefs summary").click();
  await modal(p).getByLabel("Учитывать отсчёт").uncheck();
  await modal(p).getByRole("button",{name:/Проверить целиком ·/}).click();
  await perform(p);
  expect((await cursor(p)).elapsed).toBe(4);
  await expect(p.locator(".dayOutcome")).toContainText("Осталось 4:56");
});

test("four pieces, balanced plan, choose two, pin, reload and start with help",async({page:p})=>{
  for(const [i,name] of ["Aria","Blues","Canon","Danza"].entries()) {
    await load(p,name,i);
    await open(p);
    await modal(p).getByLabel("В работе").check();
    if(i!==3)await p.locator(".studioClose").click();
  }
  await expect(p.locator(".agendaItem")).toHaveCount(3);
  await btn(p,"15 мин").click();
  await expect(p.locator(".agendaItem strong")).toHaveText(["Aria · до 5 мин","Blues · до 5 мин","Canon · до 5 мин"]);
  await p.locator(".queueEdit").nth(1).getByText("Заменить").click();
  await btn(p,"Выбрать · Danza").click();
  await btn(p,"Закрепить первой").last().click();
  await btn(p,"Убрать").nth(1).click();
  await expect(p.locator(".agendaItem strong")).toHaveText(["Canon · до 8 мин","Danza · до 7 мин"]);
  await p.locator(".studioClose").click();
  await p.reload();
  await expect(p.locator("#title")).toHaveText("Danza");
  await open(p);
  await expect(p.locator(".agendaItem strong")).toHaveText(["Canon · до 8 мин","Danza · до 7 мин"]);
  await expect(p.locator(".agendaItem").first()).toContainText("Разобрать первую фразу");
  await btn(p,"Начать очередь · 2 из 4").click();
  await expect(p.locator("#title")).toHaveText("Canon");
  await expect(p.locator('.waitTarget[data-pitch="62"]')).toBeVisible();
  const row=await cursor(p);
  expect([row.block,row.mode,row.tempo,row.minutes]).toEqual(["phrase","wait",85,15]);
});

test("stable tempo is offered, never forced, then restored on reload",async({page:p})=>{
  test.setTimeout(46000);
  await load(p);
  await p.locator("#home").click();
  await modal(p).getByRole("button",{name:/По ступеням · 85 %/}).click();
  for(let i=0;i<2;i++) {
    await perform(p,8,85);
    await expect(p.locator(".dayNext")).toContainText("Остаться на 85 %");
    const metrics=await p.locator("#resultMetrics").innerText();
    await expect(p.locator(".dayOutcome .tempoSteps"),metrics).toContainText("Ровных проходов "+(i+1)+"/2");
    if(!i)await p.locator(".dayNext").click();
  }
  await expect(p.locator(".speedUp")).toHaveText("Поднять до 90 %");
  expect((await cursor(p)).tempo).toBe(85);
  await p.reload();
  await expect(p.locator("#title")).toHaveText("Etude");
  await p.locator("#home").click();
  await p.locator(".speedUp").click();
  await expect.poll(async()=> (await cursor(p)).tempo).toBe(90);
  expect((await cursor(p)).target).toBe(100);
});

test.describe("preflight with intercepted requests",()=>{
test.use({serviceWorkers:"block"});
test("negative estimate sends neither bytes nor filename, offers a smaller clip",async({page:p})=>{
  let uploads=0;
  const samples=[];
  await p.route("**/api/audio-import/jobs",async route=>{uploads++;await route.abort();});
  await p.route("**/api/audio-import/estimate",async route=>{
    samples.push(route.request().postDataJSON());
    const seconds=samples.at(-1).seconds;
    await route.fulfill({json:{ready:seconds<=30,missingMiB:11,requiredMiB:110,duration:seconds,shorterSeconds:seconds>30?30:null}});
  });
  await p.getByRole("button",{name:"Импорт",exact:true}).click();
  await p.getByRole("button",{name:/Аудиофайл/}).click();
  await p.locator("#audioUploadInput").setInputFiles({name:"private.wav",mimeType:"audio/wav",buffer:Buffer.alloc(4096)});
  await expect(p.locator("#importBudget")).toContainText("Не хватает 11 МиБ");
  await p.locator("#audioImportGenerateButton").click();
  await expect(p.locator("#audioImportError")).toContainText("Не хватает");
  expect(uploads).toBe(0);
  expect(samples[0]).toEqual({size:4096,runDemucs:false,seconds:600,sourceType:"file"});
  await p.locator("#budgetShorter").click();
  await expect(p.locator("#audioClipEnd")).toHaveValue("0:30");
  await expect(p.locator("#importBudget")).toContainText("Места хватает");
  expect(samples.at(-1).seconds).toBe(30);
});

});
test("a free recital repairs the first missed bar without starting a daily timer",async({page:p})=>{
  await load(p);
  await open(p);
  await btn(p,"Сыграть целиком без подсказок").click();
  await perform(p,1);
  await expect(p.locator(".fixMiss")).toHaveText("Разобрать такт 1");
  await p.locator(".fixMiss").click();
  await playWaiting(p,notes.slice(0,4));
  await p.locator(".pathRecap").getByText("Вернуться к контролю").click();
  await expect(p.locator(".pathStrip")).toContainText("Контроль");
  expect(await cursor(p)).toBeUndefined();
});

test("map links all four sections and opens the selected boundary",async({page:p})=>{
  await load(p,"Long",0,128);
  await p.locator("#home").click();
  await p.locator(".dayStats button").first().click();
  const links=modal(p).locator(".sectionPractice button");
  await expect(links).toHaveText(["Переход 8–9 · Ещё не проверяли","Переход 16–17 · Ещё не проверяли","Переход 24–25 · Ещё не проверяли"]);
  await links.nth(1).click();
  await expect.poll(async()=> (await cursor(p))?.first).toBe(15);
  const row=await cursor(p);
  expect([row.last,row.block,row.mode]).toEqual([16,"control","practice"]);
});

test("private queue is separate from the active ledger across devices",async({page:p,browser,baseURL})=>{
  const c=await browser.newContext({baseURL});
  const name="prep-"+randomUUID(),password=randomUUID();
  try {
    const second=await c.newPage();
    for(const page of [p,second]) {
      if(page!==p)await visit(page);
      await page.locator("#home").click();
      await btn(page,"Мои пьесы").click();
      await page.getByPlaceholder("Имя пользователя").fill(name);
      await page.getByPlaceholder("Пароль").fill(password);
      await btn(page,page===p?"Создать профиль":"Войти").click();
      await expect(modal(page)).toContainText(name);
      await page.locator(".studioClose").click();
      if(page===p) {
        await load(p,"Suite");
        await p.locator("#home").click();
        await btn(p,"Мои пьесы").click();
        // Opened in the profile, it is already in the library.
        await expect(btn(p,"Синхронизировать сейчас")).toBeVisible();
        await p.locator(".studioClose").click();
        await open(p);
        await modal(p).getByLabel("В работе").check();
        await btn(p,"15 мин").click();
        await expect(modal(p)).toContainText("Выбор сохранён в профиле");
        await p.locator(".studioClose").click();
        await p.locator("#home").click();await btn(p,"Мои пьесы").click();
        await btn(p,"Синхронизировать сейчас").click();
      }
    }
    await open(second);
    await expect(second.locator(".agendaItem")).toContainText("Suite · до 15 мин");
    await expect(btn(second,"Открепить")).toHaveCount(0);
    // Make two divergent offline/online edits against the same revision.
    await c.setOffline(true);
    await btn(second,"10 мин").click();
    await expect(modal(second)).toContainText("Выбор ожидает синхронизации");
    await p.locator(".studioClose").click();
    await open(p);
    await btn(p,"20 мин").click();
    await expect(modal(p)).toContainText("Выбор сохранён в профиле");
    await c.setOffline(false);
    await second.evaluate(()=>window.dispatchEvent(new Event("online")));
    await expect(modal(second)).toContainText("Очередь изменена на другом устройстве");
    await modal(second).getByRole("button",{name:/Принять другую · 20 мин/}).click();
    await expect(second.locator(".agendaItem")).toContainText("Suite · до 20 мин");
    await btn(second,"Начать очередь · 1 из 1").click();
    await expect(second.locator('.waitTarget[data-pitch="60"]')).toBeVisible();
    await expect(second.locator("#title")).toHaveText("Suite");
  } finally {await c.close();}
});
