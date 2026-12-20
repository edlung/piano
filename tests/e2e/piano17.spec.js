import {test,expect} from "@playwright/test";
import {randomUUID} from "node:crypto";
import {readFile} from "node:fs/promises";
import {writeArrangementMidi} from "../../apps/web/src/midi-writer.js";

test.use({serviceWorkers:"block",reducedMotion:"reduce"});
const panel=p=>p.locator(".studioDialog");
const btn=(p,name)=>panel(p).getByRole("button",{name,exact:true});
const click=(p,name)=>btn(p,name).click();
async function visit(p){
  await p.goto("/");
  await expect(p.locator("#title")).toHaveText("Clair de Lune");
}
async function demo(p){
  await visit(p);
  await p.getByRole("button",{name:"Импорт",exact:true}).click();
  await p.getByRole("button",{name:/Аудиофайл/}).click();
  await p.locator("#openAstra").click();
  await p.locator('[data-song="pop"]').click();
  await expect(p.locator(".firstPhrase")).toContainText("Гибрид");
}
async function login(p,user,password,create=false){
  await p.getByPlaceholder("Имя пользователя").fill(user);
  await p.getByPlaceholder("Пароль").fill(password);
  await click(p,create?"Создать профиль":"Войти");
  await expect(panel(p)).toContainText(user);
}
async function download(p,kind){
  const file=p.waitForEvent("download");
  await click(p,"Скачать "+kind);
  return readFile(await (await file).path());
}

for(const [width,height] of [[320,660],[390,844],[768,1024],[1280,720]])test("first phrase, keyboard and quick play · "+width,async({page})=>{
  await page.setViewportSize({width,height});
  await demo(page);
  for(const name of ["Послушать","Сыграть фразу"])await expect(btn(page,name)).toBeInViewport({ratio:1});
  const listen=btn(page,"Послушать");
  await listen.press("Enter");
  await expect(listen).toHaveAttribute("aria-pressed","true");
  await listen.press("Space");
  await expect(listen).toHaveAttribute("aria-pressed","false");
  await click(page,"Сыграть фразу");
  await expect(panel(page)).toBeHidden();
  await expect(page.locator("#modeSelect")).toHaveValue("wait");
  await expect(page.locator("#handModeSelect")).toHaveValue("both");
  await expect(page.locator("#chunkSelect")).toHaveValue("__bars__");
});

test("classic at a 2× viewport lets the user reach both hands from the keyboard",async({page,browserName})=>{
  test.setTimeout(34000);
  await page.setViewportSize({width:640,height:400});
  await page.addInitScript(()=>localStorage.setItem("piano-trainer:motion",JSON.stringify({enabled:false})));
  await page.goto("/");
  const notes=keys=>keys.map((pitch,i)=>({pitch,startBeat:4*i,durationBeats:1,velocity:78}));
  const data=writeArrangementMidi({tempoEvents:[{beat:0,bpm:168}]},{
    leftHand:notes([48,48,48,48,48]),rightHand:notes([72,69,67,72,69])});
  await page.locator("#midiFile").setInputFiles({name:"Etude.mid",mimeType:"audio/midi",buffer:Buffer.from(data)});
  await expect(page.locator("#songTitle")).toHaveText("Etude");
  await page.locator("#toggleSidebarButton").click();
  await page.locator('[data-studio="home"]').click();
  await click(page,"Запись");await click(page,"Сделать версию для пианино");
  await expect(btn(page,"Послушать")).toBeVisible();
  expect(await panel(page).evaluate(d=>d.clientWidth>=d.scrollWidth-1)).toBe(true);
  // WebKit on macOS uses Option-Tab for traversal of all controls.
  const tab=browserName==="webkit"&&process.platform==="darwin"?"Alt+Tab":"Tab";
  await expect(panel(page).getByRole("heading",{name:"Версия для пианино"})).toBeFocused();
  await page.keyboard.press(tab);await expect(page.locator(".listenBar")).toBeFocused();
  await page.keyboard.press(tab);await expect(btn(page,"Послушать")).toBeFocused();
  await page.keyboard.press("Enter");await expect(btn(page,"Послушать")).toHaveAttribute("aria-pressed","true");
  await page.keyboard.press(tab);await expect(btn(page,"Сыграть фразу")).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(page.locator("#sidePanel")).toBeHidden();
  for(const [pitch,name] of [[72,"C5"],[69,"A4"],[67,"G4"],[72,"C5"]]){
    await expect(page.locator("#waitPrompt")).toContainText(String(name));
    for(const k of [pitch,48])await page.locator('.key[data-pitch="'+k+'"]').click();
  }
  await expect(page.locator("#resultAccuracy")).toHaveText("100 %");
});

test("manual edition, phrase marks, listening, individual note and undo",async({page})=>{
  await demo(page);
  await click(page,"Astra Vision");
  await click(page,"2 такта");
  await page.getByLabel("Название выбранной фразы").fill("Начало");
  await click(page,"Сохранить фразу");
  await panel(page).locator(".userPart").click();
  await expect(btn(page,"Astra Vision")).toHaveAttribute("aria-pressed","true");
  await page.locator(".blindListen summary").click();
  for(const name of ["Вариант A","Вариант B"]){
    await click(page,name);await expect(btn(page,name)).toHaveAttribute("aria-pressed","true");
  }
  await click(page,"Раскрыть названия");
  await expect(page.locator(".blindListen")).toContainText("Редкий бас");
  const midi=await download(page,"MIDI");
  await page.locator(".repairNotes summary").click();
  await click(page,"Убрать ноту");
  await expect(btn(page,"Сыграть фразу")).toBeDisabled();
  await expect(btn(page,"Скачать MIDI")).toBeDisabled();
  await click(page,"Принять правку");
  expect((await download(page,"MIDI")).equals(midi)).toBe(false);
  await click(page,"Отменить правку");
  expect((await download(page,"MIDI")).equals(midi)).toBe(true);
});

test("play only the melody, restore the bass lesson on a second device without changing source",async({page,browser,baseURL})=>{
  test.setTimeout(40000);
  await visit(page);
  const note=pitch=>[0,4].map(startBeat=>({pitch,startBeat,durationBeats:1,velocity:90}));
  const data=writeArrangementMidi({tempoEvents:[{beat:0,bpm:142}]},{leftHand:note(48),rightHand:note(72)});
  await page.locator("#midiFile").setInputFiles({name:"Andante.mid",mimeType:"audio/midi",buffer:Buffer.from(data)});
  await expect(page.locator("#title")).toHaveText("Andante");
  await page.locator("#home").click();await click(page,"Запись");
  await click(page,"Сделать версию для пианино");
  await panel(page).getByLabel("По такт",{exact:true}).fill("1");
  const before=await download(page,"MIDI");
  await click(page,"Урок по фразе");
  await expect(page.locator("#handModeSelect")).toHaveValue("right");
  await page.locator('.key[data-pitch="72"]').click({force:true});
  await expect(page.locator(".phraseCourse")).toContainText("Дальше · Бас",{timeout:8500});
  await expect(page.locator("#resultAccuracy")).toHaveText("100 %");
  await page.locator(".phraseCourse").getByText("К аранжировке").click();
  await expect(panel(page)).toContainText("Продолжить урок · Бас");
  expect((await download(page,"MIDI")).equals(before)).toBe(true);
  const user="lesson-"+randomUUID(),password=randomUUID();
  await click(page,"Сохранить в библиотеке");
  await login(page,user,password,true);
  await click(page,"Добавить текущую пьесу");
  await expect(btn(page,"Синхронизировать сейчас")).toBeVisible();
  const other=await browser.newContext({baseURL,viewport:{width:390,height:844},reducedMotion:"reduce"});
  try{
    const phone=await other.newPage();await visit(phone);
    await phone.locator("#home").click();await click(phone,"Мои пьесы");
    await login(phone,user,password);
    await panel(phone).locator(".scoreRows button").filter({hasText:"Andante"}).first().click();
    await expect(panel(phone)).toContainText("Продолжить урок · Бас");
    await click(phone,"Продолжить урок · Бас");
    await expect(phone.locator("#handModeSelect")).toHaveValue("left");
  }finally{await other.close();}
});

test("second device keeps the edited phrase, identical exports and a conflicting offline edit",async({page,browser,baseURL})=>{
  test.setTimeout(55000);
  const user="phrase-"+randomUUID(),password=randomUUID();
  const second=await browser.newContext({baseURL,serviceWorkers:"block",viewport:{width:768,height:1024}});
  try{
    await demo(page);
    await click(page,"2 такта");
    await panel(page).getByLabel("Название выбранной фразы").fill("Зачин");
    await click(page,"Сохранить фразу");
    await page.getByText("Сопровождение и темп",{exact:true}).click();
    await panel(page).getByLabel("Стартовый темп").selectOption("9");
    await panel(page).getByLabel("Рисунок левой руки").selectOption("3");
    await click(page,"Тише");await click(page,"Принять правку");
    const midi=await download(page,"MIDI"),xml=await download(page,"MusicXML");
    await click(page,"Сохранить в библиотеке");
    await login(page,user,password,true);
    await click(page,"Добавить текущую пьесу");
    await expect(btn(page,"Синхронизировать сейчас")).toBeVisible();
    const tablet=await second.newPage(),jobs=[];
    tablet.on("request",r=>{if(/audio-import|openai\.com|astra-studio\/(edit|video)/.test(r.url()))jobs.push(r.url());});
    await visit(tablet);await tablet.locator("#home").click();await click(tablet,"Мои пьесы");
    await login(tablet,user,password);
    await panel(tablet).locator(".scoreRows button").filter({hasText:"Летний поезд"}).first().click();
    await expect(panel(tablet)).toContainText("Версия 2 ·");
    await expect(tablet.locator(".firstPhrase")).toContainText("85 %");
    await expect(panel(tablet).locator(".userPart")).toContainText("Зачин");
    await expect(panel(tablet).getByLabel("По такт",{exact:true})).toHaveValue("2");
    expect((await download(tablet,"MIDI")).equals(midi)).toBe(true);
    expect((await download(tablet,"MusicXML")).equals(xml)).toBe(true);
    expect(jobs).toEqual([]);
    await second.setOffline(true);
    await click(tablet,"Отменить правку");
    await expect(panel(tablet)).toContainText("В очереди");
    await click(page,"Запись");await click(page,"Сделать версию для пианино");
    await click(page,"Тише");await click(page,"Принять правку");
    await expect(panel(page)).toContainText("В очереди");
    await expect(panel(page)).toContainText("Сохранено на Mac mini");
    await second.setOffline(false);
    await expect(panel(tablet)).toContainText("Требует решения",{timeout:13000});
    await click(tablet,"Мои пьесы");
    await click(tablet,"Сравнить с Mac mini");
    for(const name of ["Послушать свою версию","Послушать версию с Mac mini"]){
      await click(tablet,name);await expect(btn(tablet,name)).toHaveAttribute("aria-pressed","true");
    }
    await click(tablet,"Сохранить отдельную копию");
    await expect(btn(tablet,"Синхронизировать сейчас")).toBeVisible();
  }finally{await second.close();}
});
