import {test,expect} from "@playwright/test";
import {randomUUID} from "node:crypto";
import {readFile} from "node:fs/promises";
import {writeArrangementMidi} from "../../apps/web/src/midi-writer.js";
test.use({serviceWorkers:"block",reducedMotion:"reduce"});
const panel=p=>p.locator(".studioDialog");
const btn=(p,name)=>panel(p).getByRole("button",{name,exact:true});
const click=(p,name)=>btn(p,name).click();
const field=(p,name)=>panel(p).getByLabel(name,{exact:true});
const close=p=>p.locator(".studioClose").click();
const title=p=>expect(p.locator("#title")).toHaveText("Prelude");
const course=p=>p.locator(".phraseCourse");
const home=p=>p.locator("#home").click();
const arrange=async p=>{await click(p,"Запись");await click(p,"Сделать версию для пианино");};
async function enter(p){
  await p.goto("/");
  await expect(p.locator("#title")).toHaveText("Clair de Lune");
}
async function piece(p,bars=8){
  await enter(p);
  const notes=pitch=>Array.from({length:bars},(_,i)=>({pitch,startBeat:4*i,durationBeats:1,velocity:90}));
  const data=writeArrangementMidi({tempoEvents:[{beat:0,bpm:158}]},{leftHand:notes(48),rightHand:notes(72)});
  await p.locator("#midiFile").setInputFiles({name:"Prelude.mid",mimeType:"audio/midi",buffer:Buffer.from(data)});
  await title(p);await home(p);await arrange(p);
  await expect(p.locator(".firstPhrase")).toBeVisible();
  await click(p,"Звучание");
  await panel(p).getByRole("combobox",{name:"Стартовый темп"}).selectOption("12");
}
async function range(p,first,last){
  await field(p,"С такта").fill("1");
  await field(p,"По такт").fill(String(last));
  await field(p,"С такта").fill(String(first));
}
async function play(p,trigger,notes){
  await trigger.evaluate((button,rows)=>{
    const start=performance.now();
    /** @type {HTMLElement} */(button).click();
    rows.forEach((keys,i)=>setTimeout(()=>{
      for(const n of keys){
        const key=document.querySelector('.key[data-pitch="'+n+'"]');
        for(const type of ["pointerdown","pointerup"])key.dispatchEvent(new PointerEvent(type,{pointerId:n,bubbles:true}));
      }
    },Math.max(0,start+45+i*240000/158-performance.now())));
  },notes);
  await expect(course(p)).toBeVisible({timeout:10000});
}
const keys=[48,72];
async function update(p,first,split,last){
  await click(p,"По частям");
  for(const [i,value] of [first,split,last].entries())await p.locator(".songJourney input").nth(i).fill(String(value));
}

test("7 of 8, missed melody after a rest, retry is offered and not credited",async({page:p})=>{
  await piece(p);
  await update(p,1,3,4);
  await play(p,p.locator(".songJourney .primaryButton"),[keys,keys,[48],keys]);
  await expect(p.locator("#resultAccuracy")).toHaveText("88 %");
  await expect(course(p)).toContainText("пропущена мелодия · C5");
  await expect(course(p)).toContainText("Повторим · Переход");
  await expect(p.locator("#resultTitle")).toHaveText("Закрепим переход");
  await expect(course(p).locator("button").first()).toHaveText("Повторить вход");
  await expect(course(p).getByText("Повторить вход")).toBeVisible();
  await course(p).getByText("К карте песни").click();
  await expect(p.locator(".themeMap")).not.toContainText("Переходы");
});

async function firstJoin(p){
  await piece(p);
  for(const [i,j,name] of [[1,1,"Вступление"],[2,2,"Куплет"],[3,5,"Припев"],[6,8,"Кода"]]){
    await range(p,i,j);await field(p,"Название выбранной фразы").fill(name);await click(p,"Сохранить фразу");
  }
  await update(p,1,2,2);
  await play(p,p.locator(".songJourney .primaryButton"),[keys,keys]);
  await expect(course(p)).toContainText("Получилось · Переход");
  await play(p,course(p).locator("button").first(),[keys,keys]);
  await expect(course(p)).toContainText("Следующий стык · 2 → 3");
}

test("four sections, next boundary, retained credit and tempo after editing a distant bar",async({page:p})=>{
  await firstJoin(p);
  await course(p).getByText("Продолжить позже").click();
  await close(p);await p.reload();await title(p);await home(p);
  await expect(p.locator(".dayTask")).toContainText("Переход · Такты 1–4");
  await arrange(p);
  await range(p,8,8);await click(p,"Тише");await click(p,"Принять правку");
  const line=p.locator(".themeMap .progressLine");
  await expect(line).toContainText("Переходы · 1 → 2");await expect(line).toContainText("Вместе · Такты 1–2");
  await click(p,"Звучание");await panel(p).getByRole("combobox",{name:"Стартовый темп"}).selectOption("10");
  await expect(line).toContainText("Лучший темп · 100 % · 1 → 2 · цель 90 %");
  await expect(line).not.toContainText("Вместе");
});

test("start stays visible with zero to twenty upcoming reviews",async({page:p})=>{
  test.setTimeout(80000);
  await piece(p,20);
  await range(p,1,1);await close(p);await home(p);
  for(let n=0;n<=20;n++){
    if([0,1,3,6,20].includes(n)){
      for(const [width,height] of [[320,660],[390,844],[768,1024],[1280,800],[844,390]]){
        await p.setViewportSize({width,height});
        await expect(p.locator(".dayStart")).toBeInViewport({ratio:.99});
        await expect.poll(()=>panel(p).evaluate(el=>el.scrollWidth-el.clientWidth)).toBeLessThanOrEqual(1);
      }
      await p.setViewportSize({width:390,height:844});
      if(n){
        await expect(p.locator(".futureReviews>summary")).toHaveText("Завтра · "+n);
        await expect(p.locator(".assignmentTile").first()).toBeHidden();
      }
    }
    if(n===20)break;
    await arrange(p);await range(p,n+1,n+1);await click(p,"На завтра");
  }
  await p.locator(".timeOptions button").first().click();
  await expect(p.locator(".dayStart")).toHaveText("Начать 5 минут");
});

test("split a long theme and keep named sections after reload",async({page:p})=>{
  await piece(p,8);await range(p,1,8);
  const split=p.locator(".splitTheme");
  await split.locator("summary").click();await split.locator("input[type=number]").fill("5");
  await click(p,"Подтвердить границы");
  await expect(split).toContainText("сохранено на устройстве");
  await expect(p.locator(".themeMap .userPart")).toHaveCount(2);
  await close(p);await p.reload();await title(p);await home(p);await arrange(p);
  await expect(p.locator(".themeMap .userPart")).toHaveCount(2);
  await p.locator(".themeMap .userPart").last().click();
  await expect(field(p,"С такта")).toHaveValue("5");
});
test("late assignment closes on score before dismissal and recall works on another day",async({page:p})=>{
  test.setTimeout(43000);
  const at=n=>p.clock.setFixedTime(new Date("2026-03-"+n+"T12:00:00Z"));
  await at(27);await piece(p,2);await range(p,1,1);await click(p,"На завтра");
  await close(p);await at(29);await home(p);
  await expect(p.locator(".dayTask")).toContainText("Пропущенный повтор");
  for(const [i,row] of [[72],[48],keys,keys,keys].entries()){
    await play(p,i?course(p).locator("button").first():p.locator(".dayStart"),[row]);
    await expect(p.locator("#resultAccuracy")).toHaveText("100 %");
  }
  await expect(course(p)).toContainText("Урок пройден");
  await course(p).getByText("К аранжировке").click();await close(p);
  await p.reload();await title(p);await home(p);
  await expect(p.locator(".assignmentTile")).toHaveCount(1);
  await expect(p.locator(".assignmentTile")).toContainText("2026-03-30");
  await expect(p.locator(".repeatAgenda")).not.toContainText("Пора повторить");
  await close(p);await at(30);await home(p);
  await expect(p.locator(".dayTask")).toContainText("Проверка наизусть");
  await play(p,p.locator(".dayStart"),[keys]);
  await expect(course(p)).toContainText("Подтверждено в другой день");
  await expect(course(p)).toContainText("2026-04-02");
});

async function login(p,user,secret,create=false){
  await p.getByPlaceholder("Имя пользователя").fill(user);
  await p.getByPlaceholder("Пароль").fill(secret);
  await click(p,create?"Создать профиль":"Войти");
  await expect(panel(p)).toContainText(user);
}
const saved=p=>expect(panel(p)).toContainText("Сохранено на Mac mini",{timeout:18000});
const openProject=p=>panel(p).locator(".scoreRows button").filter({hasText:"Prelude"}).first().click();
async function download(p,format){
  const file=p.waitForEvent("download");
  await click(p,"Скачать "+format);
  return readFile(await (await file).path());
}
async function edit(p,n){
  await range(p,n,n);await click(p,"Тише");await click(p,"Принять правку");
}
for(const order of [1,8])test("offline edits to bars 1 and 8 preserve MIDI and MusicXML · first "+order,
  async({page:p,browser,baseURL})=>{
    test.setTimeout(65000);
    const user="pair-"+randomUUID(),pw=randomUUID();
    const secondary=await browser.newContext({baseURL,serviceWorkers:"block",reducedMotion:"reduce"});
    try{
      await piece(p);await edit(p,1);await edit(p,8);
      const midi=await download(p,"MIDI"),xml=await download(p,"MusicXML");
      await click(p,"Отменить правку");await click(p,"Отменить правку");
      await click(p,"Сохранить в библиотеке");await login(p,user,pw,true);await click(p,"Добавить текущую пьесу");
      await expect(btn(p,"Синхронизировать сейчас")).toBeVisible();
      const q=await secondary.newPage();
      await enter(q);await home(q);await click(q,"Мои пьесы");await login(q,user,pw);await openProject(q);
      await expect(panel(q)).toContainText("Версия 1 ·");await arrange(p);
      await p.context().setOffline(true);await secondary.setOffline(true);
      await edit(p,1);await edit(q,8);
      for(const t of [p,q])await expect(panel(t)).toContainText("В очереди");
      for(const t of order===1?[p,q]:[q,p]){await t.context().setOffline(false);await saved(t);}
      await close(p);await home(p);await click(p,"Мои пьесы");await openProject(p);
      await expect(panel(p)).toContainText("Версия 3 ·");
      expect((await download(p,"MIDI")).equals(midi)).toBeTruthy();
      expect((await download(p,"MusicXML")).equals(xml)).toBeTruthy();
    }finally{await p.context().setOffline(false);await secondary.close();}
});
test("day two resumes the exact entry from the result, then plays the next join on another device",async({page:p,browser,baseURL})=>{
  test.setTimeout(65000);
  await p.setViewportSize({width:390,height:844});
  await p.clock.setFixedTime(new Date("2026-12-20T10:00:00Z"));
  await firstJoin(p);
  await course(p).getByText("Завтра наизусть · такт 2").click();
  await arrange(p);
  const user="anchor-"+randomUUID(),pw=randomUUID();
  await click(p,"Сохранить в библиотеке");await login(p,user,pw,true);await click(p,"Добавить текущую пьесу");
  await expect(btn(p,"Синхронизировать сейчас")).toBeVisible();
  const tablet=await browser.newContext({baseURL,serviceWorkers:"block",reducedMotion:"reduce",viewport:{width:768,height:1024}});
  try{
    const q=await tablet.newPage();
    await q.clock.setFixedTime(new Date("2026-12-21T10:00:00Z"));
    await enter(q);await home(q);await click(q,"Мои пьесы");await login(q,user,pw);await openProject(q);
    await expect(q.locator(".firstPhrase")).toBeVisible();await close(q);await home(q);
    await expect(q.locator(".dayTask")).toContainText("Проверка наизусть · Такты 2–3");
    await play(q,q.locator(".dayStart"),[keys,keys]);
    await expect(course(q)).toContainText("Урок пройден");
    await course(q).getByText("На завтра · Мой день").click();
    await expect(q.locator(".dayTask")).toContainText("Переход · Такты 1–4");
    await play(q,q.locator(".dayStart"),[keys,keys,keys,keys]);
    await expect(course(q)).toContainText("Получилось · Переход");
    await expect(course(q)).toContainText("Две части подряд · Такты 1–5");
  }finally{await tablet.close();}
});

test("an arranged memory anchor is due next day on another device, then closed on the first",async({page:p,browser,baseURL})=>{
  test.setTimeout(55000);
  const user="recall-"+randomUUID(),pw=randomUUID();
  const secondary=await browser.newContext({baseURL,serviceWorkers:"block",reducedMotion:"reduce"});
  try{
    await p.clock.setFixedTime(new Date("2026-10-24T10:00:00Z"));
    await piece(p);await range(p,3,4);await click(p,"Опора наизусть");
    await p.locator(".futureReviews>summary").click();
    await p.locator(".assignmentTile summary").click();
    await p.getByLabel("Интервалы после успешной игры, в днях").selectOption("spaced");
    await click(p,"Применить интервалы");
    await expect(p.locator(".assignmentTile select")).toHaveValue("spaced");
    await arrange(p);
    await click(p,"Сохранить в библиотеке");await login(p,user,pw,true);await click(p,"Добавить текущую пьесу");
    await expect(btn(p,"Синхронизировать сейчас")).toBeVisible();
    const q=await secondary.newPage();
    await q.clock.setFixedTime(new Date("2026-10-25T10:00:00Z"));
    await enter(q);await home(q);await click(q,"Мои пьесы");await login(q,user,pw);await openProject(q);
    await expect(q.locator(".firstPhrase")).toBeVisible();
    await close(q);await home(q);
    await expect(q.locator(".dayTask")).toContainText("Проверка наизусть · Такты 3–4");
    await play(q,q.locator(".dayStart"),[keys,keys]);
    await expect(course(q)).toContainText("Урок пройден");
    await course(q).getByText("К аранжировке").click();await saved(q);
    await p.clock.setFixedTime(new Date("2026-10-25T10:01:00Z"));
    await close(p);await home(p);await click(p,"Мои пьесы");await openProject(p);
    await expect(p.locator(".firstPhrase")).toBeVisible();await close(p);await home(p);
    await expect(p.locator(".assignmentTile")).toHaveCount(1);
    await expect(p.locator(".assignmentTile")).toContainText("2026-10-27");
    await expect(p.locator(".repeatAgenda")).not.toContainText("Пора повторить");
  }finally{await secondary.close();}
});
for(const song of ["pop","swing","waltz"])test("blind A/B tied to edition after edit and reload · "+song,async({page:p})=>{
  await enter(p);await p.getByRole("button",{name:"Импорт",exact:true}).click();
  await p.getByRole("button",{name:/Аудиофайл/}).click();
  await p.locator("#openAstra").click();await p.locator('[data-song="'+song+'"]').click();
  const study=p.locator(".blindListen");
  await expect(study).toBeVisible();
  if(song==="waltz")await panel(p).getByRole("combobox",{name:"Рука",exact:true}).selectOption("1");
  await study.locator("summary").click();await study.getByLabel("Что сравнить").selectOption({index:1});
  await click(p,"Вариант A");await click(p,"Вариант B");
  await study.getByLabel("Точнее мелодия").selectOption({index:1});
  await study.getByLabel("Удобнее сопровождение").selectOption({index:2});
  await expect(study.locator(".voteHistory")).toContainText("A / B");
  await click(p,"Раскрыть названия");await click(p,"Засечь время правки");
  await click(p,"Тише");await click(p,"Принять правку");await click(p,"Завершить замер");
  await expect(study.locator(".voteHistory")).toContainText("A / B · правок принято 1");
  await click(p,"Отменить правку");await expect(study.locator(".voteHistory")).toContainText("отменено 1");
  await close(p);await p.reload();await expect(p.locator("#title")).not.toHaveText("");
  await home(p);await arrange(p);await study.locator("summary").click();
  await expect(study.locator(".voteHistory")).toContainText("A / B · правок принято 1 · отменено 1");
});

test("overlapping offline edits can be heard by bar and saved as two separate projects",async({page:p,browser,baseURL})=>{
  test.setTimeout(55000);
  const user="overlap-"+randomUUID(),pw=randomUUID();
  const tablet=await browser.newContext({baseURL,serviceWorkers:"block",reducedMotion:"reduce",viewport:{width:390,height:844}});
  try{
    await piece(p);await click(p,"Сохранить в библиотеке");await login(p,user,pw,true);await click(p,"Добавить текущую пьесу");
    await expect(btn(p,"Синхронизировать сейчас")).toBeVisible();
    const q=await tablet.newPage();
    await enter(q);await home(q);await click(q,"Мои пьесы");await login(q,user,pw);await openProject(q);
    await expect(panel(q)).toContainText("Версия 1 ·");await arrange(p);
    await p.context().setOffline(true);await tablet.setOffline(true);
    await edit(p,3);
    await range(q,3,4);await click(q,"Тише");await click(q,"Принять правку");
    await edit(q,3);
    for(const t of [p,q])await expect(panel(t)).toContainText("В очереди");
    await p.context().setOffline(false);await saved(p);
    await tablet.setOffline(false);await expect(panel(q)).toContainText("Требует решения",{timeout:18000});
    await close(q);await home(q);await click(q,"Мои пьесы");
    await click(q,"Сравнить с Mac mini");
    await expect(panel(q)).toContainText("Пересечение правок · такт 3");
    for(const label of ["Мой такт 3","Такт 3 с Mac mini"]){
      await click(q,label);await expect(btn(q,label)).toHaveAttribute("aria-pressed","true");
    }
    await click(q,"Сохранить отдельную копию");
    await expect(panel(q).locator(".scoreRows button").filter({hasText:"Prelude"})).toHaveCount(2);
  }finally{await p.context().setOffline(false);await tablet.close();}
});
