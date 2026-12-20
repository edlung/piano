import {randomUUID} from "node:crypto";
import {test,expect} from "@playwright/test";
import {writeArrangementMidi} from "../../apps/web/src/midi-writer.js";
const panel=p=>p.locator(".studioDialog");
const btn=(p,name)=>panel(p).getByRole("button",{name,exact:true});
const click=(p,name)=>btn(p,name).click();
const field=(p,name)=>panel(p).getByLabel(name,{exact:true});
const close=p=>p.locator(".studioClose").click();
const course=p=>p.locator(".phraseCourse");
const home=p=>p.locator("#home").click();
const keys=[48,72];
async function arrange(p){
  await click(p,"Запись");await click(p,"Сделать версию для пианино");
  await expect(p.locator(".firstPhrase")).toBeVisible();
}
async function piece(p,bars=8){
  await p.goto("/");
  await expect(p.locator("#title")).toHaveText("Clair de Lune");
  const notes=pitch=>Array.from({length:bars},(_,i)=>({pitch,startBeat:4*i,durationBeats:1,velocity:90}));
  const midi=writeArrangementMidi({tempoEvents:[{beat:0,bpm:158}]},{leftHand:notes(48),rightHand:notes(72)});
  await p.locator("#midiFile").setInputFiles({name:"Prelude.mid",mimeType:"audio/midi",buffer:Buffer.from(midi)});
  await expect(p.locator("#title")).toHaveText("Prelude");
  await home(p);await arrange(p);await click(p,"Звучание");
  await panel(p).getByRole("combobox",{name:"Стартовый темп"}).selectOption("12");
}
async function range(p,first,last){
  await field(p,"С такта").fill("1");
  await field(p,"По такт").fill(String(last));
  await field(p,"С такта").fill(String(first));
}
async function sections(p,split=2,last=8){
  for(const [i,j,name] of [[1,1,"Вступление"],[2,2,"Куплет"],[3,5,"Припев"],[6,8,"Кода"]]){
    await range(p,i,j);await field(p,"Название выбранной фразы").fill(name);await click(p,"Сохранить фразу");
  }
  await click(p,"По частям");
  for(const [i,value] of [1,split,last].entries())await p.locator(".songJourney input").nth(i).fill(String(value));
}
async function play(p,trigger,notes){
  await trigger.evaluate((button,rows)=>{
    const start=performance.now();
    button.click();
    rows.forEach((keys,i)=>setTimeout(()=>{
      for(const n of keys){
        const key=document.querySelector('.key[data-pitch="'+n+'"]');
        for(const type of ["pointerdown","pointerup"])
          key.dispatchEvent(new PointerEvent(type,{pointerId:n,bubbles:true}));
      }
    },Math.max(0,start+25+i*240000/158-performance.now())));
  },notes);
  await expect(course(p)).toBeVisible({timeout:21000});
}

test.use({viewport:{width:390,height:844},reducedMotion:"reduce"});
test.beforeEach(({page})=>{page.on("pageerror",err=>{throw err;});});
test("music stand handles small screens, CC edges, pedal and keyboard",async({page:p})=>{
  await p.addInitScript(()=>{
    const port={name:"Stage",onmidimessage:null};
    const access={inputs:new Map([["usb",port]]),onstatechange:null};
    Object.defineProperty(navigator,"requestMIDIAccess",{value:async()=>access});
    window.addEventListener("unplug",()=>{access.inputs.clear();access.onstatechange();});
    window.addEventListener("bytes",e=>port.onmidimessage({data:/** @type {CustomEvent} */(e).detail}));
  });
  await p.goto("/");
  await expect(p.locator("#title")).toHaveText("Clair de Lune");
  await p.setViewportSize({width:1280,height:800});
  await p.locator('[data-panel="midi"]').first().click();
  await expect(p.locator("#midiStatusButton")).toHaveClass(/connected/);
  await home(p);
  await p.locator(".standConfig summary").click();
  await p.locator(".standConfig select").selectOption("81");
  await click(p,"Включить пюпитр");
  const desk=p.locator(".practiceStand");
  await expect(desk).toContainText("Далее");
  for(const [width,height] of [[320,568],[844,390],[390,844],[1280,800]]){
    await p.setViewportSize({width,height});
    await expect(desk).toBeVisible();
    expect(await desk.evaluate(el=>el.scrollWidth-el.clientWidth)).toBeLessThanOrEqual(1);
  }
  const cc=(n,v)=>p.evaluate(detail=>window.dispatchEvent(new CustomEvent("bytes",{detail})),[0xb0,n,v]);
  await cc(64,127);await expect(p.locator("body")).toHaveClass(/midiPedal/);
  await cc(81,127);await cc(81,100);
  await expect(desk.locator("button").first()).toHaveText("Пауза");
  await p.keyboard.press("Alt+KeyP");
  await expect(desk.locator("button").first()).toHaveText("Продолжить");
  await cc(81,0);await cc(81,127);
  await expect(desk.locator("button").first()).toHaveText("Пауза");
  await p.evaluate(()=>window.dispatchEvent(new Event("unplug")));
  await expect(p.locator("body")).not.toHaveClass(/midiPedal/);
  await p.keyboard.press("Alt+KeyS");
  await p.keyboard.press("Alt+KeyQ");await expect(desk).toBeHidden();
});
test("classic stand stays on top at 320 pixels",async({page:p})=>{
  await p.addInitScript(()=>localStorage.setItem("piano-trainer:motion",JSON.stringify({enabled:false})));
  await p.setViewportSize({width:320,height:568});
  await p.goto("/");
  const notes=pitch=>Array.from({length:4},(_,i)=>({pitch,startBeat:4*i,durationBeats:1,velocity:90}));
  const midi=writeArrangementMidi({tempoEvents:[{beat:0,bpm:100}]},{leftHand:notes(48),rightHand:notes(72)});
  await p.locator("#midiFile").setInputFiles({name:"Stand.mid",mimeType:"audio/midi",buffer:Buffer.from(midi)});
  await expect(p.locator("#songTitle")).toHaveText("Stand");
  await p.locator("#toggleSidebarButton").click();
  await p.locator('[data-studio="home"]').click();
  await p.locator(".standConfig summary").click();await click(p,"Включить пюпитр");
  await expect(p.locator("#rotateHint")).toBeHidden();
  await p.locator(".standLines strong").click({trial:true,timeout:4000});
  await p.locator(".standButtons button").last().click();
  await expect(p.locator(".practiceStand")).toBeHidden();
});
test("assisted rehearsal follows the played notes with no grade",async({page:p})=>{
  await piece(p);await close(p);
  const history=()=>p.evaluate(()=>localStorage.getItem("piano-trainer:history:v1"));
  const before=await history();
  await p.locator("#practice").click();
  await p.getByText("Дуэт · Игра с другой рукой",{exact:true}).click();
  await click(p,"Репетировать со мной");
  const follow=p.locator(".followPanel");
  await expect(follow).toContainText("Такт 1");
  await p.locator(".followKeys button").first().click();
  await expect(follow).toContainText("Такт 2");
  await expect(follow).toContainText("с помощью");
  await click(p,"Закрыть репетицию");
  await expect(follow).toBeHidden();
  expect(await history()).toEqual(before);
  await p.locator(".rehearsal summary").click();
  await expect(p.locator(".rehearsal details")).toContainText("с помощью");
});
test("compare two editions, play and use a short keyboard path",async({page:p})=>{
  await piece(p);await close(p);await home(p);await arrange(p);
  const title=panel(p).getByRole("heading",{name:"Версия для пианино"});
  await title.focus();
  const visited=[];
  for(let n=0;n<5;n++){
    await p.keyboard.press("Tab");
    visited.push(await p.evaluate(()=>document.activeElement.matches(".startPhrase .primaryButton")?"startPhrase":document.activeElement.className));
  }
  expect(visited.slice(0,3).join(" ")).toContain("startPhrase");
  expect(visited.join(" ")).toContain("saveEdition");
  await p.locator(".arrangeTrial summary").click();
  await expect(p.locator(".arrangeTrial")).toContainText("скачков");
  await click(p,"Выбрать и сыграть · Облегчённая");
  await expect(panel(p)).toBeHidden();
});
for(const split of [2,3])test("missing C5 at required entry, selected split "+split,async({page:p})=>{
  await piece(p);await p.locator(".concertGoal:not(.standConfig) summary").click();
  await field(p,"Обязательные вступления по номерам тактов").fill("3");
  await click(p,"Сохранить цель");
  await sections(p,split);
  await play(p,btn(p,"Контроль всей песни"),[keys,keys,[48],keys,keys,keys,keys,keys]);
  await expect(p.locator("#resultAccuracy")).toHaveText("94 %");
  await expect(p.locator("#resultCard")).not.toContainText("Цель достигнута");
  await expect(course(p)).toContainText("Такт 3");
  await expect(course(p)).toContainText("C5");
  await expect(course(p).getByText("Повторить вход",{exact:true})).toBeVisible();
});
test("complete control, save the take and return to the chosen goal",async({page:p})=>{
  await piece(p);await sections(p);
  await play(p,btn(p,"Контроль всей песни"),Array(8).fill(keys));
  await expect(p.locator("#resultCard")).toContainText("Цель достигнута");
  await course(p).getByText("Сохранить исполнение",{exact:true}).click();
  await expect(course(p)).toContainText("Сохранено на устройстве");
  await course(p).getByText("Завершить · Мой день").click();
  await expect(p.locator(".goalSummary")).toContainText("Цель достигнута");
  await p.reload();await expect(p.locator("#title")).toHaveText("Prelude");await home(p);
  await expect(p.locator(".goalSummary")).toContainText("в другой день");
  await click(p,"Сохранённые исполнения");await expect(panel(p)).toContainText("Закреплено · 1");
});
async function login(p,name,pw,create=false){
  await p.getByPlaceholder("Имя пользователя").fill(name);
  await p.getByPlaceholder("Пароль").fill(pw);
  await click(p,create?"Создать профиль":"Войти");
  await expect(panel(p)).toContainText(name);
}
test("a second device receives only explicitly shared takes and the same session balance",async({page:p,browser,baseURL})=>{
  test.setTimeout(54000);
  const user="concert-"+randomUUID(),pw=randomUUID();
  await piece(p,4);await range(p,1,2);await click(p,"На завтра");
  await arrange(p);await click(p,"Сохранить в библиотеке");await login(p,user,pw,true);
  await click(p,"Добавить текущую пьесу");
  await expect(btn(p,"Синхронизировать сейчас")).toBeVisible();
  await close(p);await home(p);await arrange(p);
  await p.locator(".concertGoal summary").click();
  await play(p,btn(p,"Исполнить для цели"),Array(4).fill(keys));
  await course(p).getByText("Сохранить исполнение",{exact:true}).click();
  await course(p).getByText("Сравнить исполнения").click();
  await expect(panel(p)).toContainText("Копии в библиотеке · 0");
  await click(p,"Передать дубль в библиотеку");
  await expect(panel(p)).toContainText("Копии в библиотеке · 1");
  await expect(panel(p)).toContainText("Сохранено на Mac mini",{timeout:18000});
  await close(p);await home(p);
  await p.locator(".dayStart").click();
  await expect(panel(p)).toBeHidden();
  await p.waitForTimeout(1300);
  await home(p);
  const balance=p.locator(".lessonBalance strong");
  await expect(balance).toContainText("Осталось");
  const text=await balance.textContent();
  await click(p,"Мои пьесы");await click(p,"Синхронизировать сейчас");
  await expect(panel(p)).toContainText("Сохранено на Mac mini",{timeout:18000});
  // This file was opened before sign-up. Its guest bookmark must stay
  // separate and the new profile should resume its own copy.
  const ids=await p.evaluate(()=>Object.keys(localStorage).filter(k=>k.endsWith("piano-trainer:last-session:1"))
    .map(k=>localStorage.getItem(k)));
  expect(ids.some(id=>id?.startsWith("profile:"))).toBeTruthy();
  expect(ids.some(id=>id&&!id.startsWith("profile:"))).toBeTruthy();
  await p.reload();await expect(p.locator("#title")).toHaveText("Prelude");await home(p);
  await expect(p.locator(".lessonBalance strong")).toHaveText(text);
  const tablet=await browser.newContext({baseURL,serviceWorkers:"block",reducedMotion:"reduce"});
  try{
    const q=await tablet.newPage();
    await q.goto("/");await expect(q.locator("#title")).toHaveText("Clair de Lune");
    await home(q);await click(q,"Мои пьесы");await login(q,user,pw);
    await panel(q).locator(".scoreRows button").filter({hasText:"Prelude"}).first().click();
    await expect(q.locator(".firstPhrase")).toBeVisible();await close(q);await home(q);
    await expect(q.locator(".lessonBalance strong")).toHaveText(text);
    await click(q,"Сохранённые исполнения");
    await expect(panel(q)).toContainText("Закреплено · 0");
    await click(q,"Сохранить дубль на устройстве");
    await expect(panel(q)).toContainText("Закреплено · 1");
    const file=q.waitForEvent("download");await click(q,"Скачать MIDI");
    expect((await file).suggestedFilename()).toMatch(/\.mid$/);
  }finally{await tablet.close();}
});
