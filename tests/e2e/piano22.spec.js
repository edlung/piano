import {test,expect} from "@playwright/test";
import {randomUUID} from "node:crypto";
import {writeArrangementMidi} from "../../apps/web/src/midi-writer.js";

test.use({viewport:{width:390,height:844},timezoneId:"UTC",reducedMotion:"reduce"});
test.beforeEach(async({page})=>{
  page.on("pageerror",err=>{throw err;});
  await page.goto("/");await expect(page.locator("#title")).toHaveText("Clair de Lune");
});
const panel=p=>p.locator(".studioDialog");
const button=(p,name)=>panel(p).getByRole("button",{name,exact:true});
const click=(p,name)=>button(p,name).click();
const close=p=>p.locator(".studioClose").click();
async function open(p){
  await p.locator("#home").click();await click(p,"Репертуар");
  await p.locator(".concert21 summary").first().click();
}
const bpm=158;
async function add(p,title,pitch,bars,reading=true){
  const part=pitch=>Array.from({length:bars},(_,i)=>({pitch,startBeat:i*4,durationBeats:1,velocity:88}));
  const midi=writeArrangementMidi({tempoEvents:[{beat:0,bpm}]},{leftHand:part(48),rightHand:part(pitch)});
  await p.locator("#midiFile").setInputFiles({name:title+".mid",mimeType:"audio/midi",buffer:Buffer.from(midi)});
  await expect(p.locator("#title")).toHaveText(title);
  await open(p);
  await p.locator(".concertItem input[type=number]").fill("100");
  if(!reading)await p.locator(".concertItem input[type=checkbox]").uncheck();
  await click(p,"Добавить текущую пьесу в программу");
  await expect(p.locator(".concertItem strong").filter({hasText:title+" · 100 %"})).toHaveCount(1);
}
async function perform(p,counts,speed=100){
  await p.locator(".stageKeys").evaluate((root,[hits,bpm])=>{
    const label=document.querySelector(".stagePlay strong");
    const observer=new MutationObserver(()=>{
      if(!label.textContent.includes("Такт 1"))return;
      observer.disconnect();
      hits.forEach((n,i)=>setTimeout(()=>{
        for(const button of [...root.querySelectorAll("button")].slice(0,n))button.click();
      },i*240000/bpm));
    });
    observer.observe(label,{childList:true});
  },[counts,bpm*speed/100]);
}

test("offline report opens the first pinned score from the third, returns there and defers",async({page:p})=>{
  test.setTimeout(50000);
  await add(p,"Luna",72,3);await close(p);await add(p,"Sol",69,1);await close(p);await add(p,"Mars",65,1);
  await p.context().setOffline(true);
  await click(p,"Начать прогон");await perform(p,[2,1,2]);
  await click(p,"Продолжить прогон");
  await click(p,"Продолжить прогон");await perform(p,[2]);
  const report=p.locator(".concertReport");
  await expect(report).toContainText("Нет входных нот");
  await expect(report).toContainText("83 %");
  await expect(report).toContainText("Нота · C5");
  await expect(report).not.toContainText("−83");
  await expect(p.locator("#title")).toHaveText("Mars");
  await click(p,"Сыграть такты 1–2");
  await expect(p.locator(".stageNotes")).toContainText("C5");
  await expect(p.locator(".stagePlay")).toContainText("Luna");
  await perform(p,[2,2],80);
  await expect(report).toContainText("1 из 2");
  await expect(report).toBeFocused();
  await expect(p.locator("#title")).toHaveText("Mars");
  await click(p,"Отложить");
  await expect(report).toContainText("Следующая проверка");
  await expect(button(p,"Сыграть такты 1–2")).toHaveCount(0);
});
test("fixed keyboard keeps both hands, black keys and stop on screen across rotations",async({page:p})=>{
  await add(p,"Luna",72,8,false);
  await click(p,"Начать прогон");
  await expect(p.locator(".stageNotes")).toHaveText("Наизусть");
  for(const [width,height] of [[320,568],[390,844],[844,390],[768,1024]]){
    await p.setViewportSize({width,height});
    for(const name of ["C3","C5","C#3","Остановить исполнение"])
      await expect(button(p,name)).toBeInViewport({ratio:.99});
    const keys=p.locator(".stageKeys");
    expect(await keys.evaluate(root=>root.scrollHeight-root.clientHeight)).toBeLessThanOrEqual(1);
  }
  await p.evaluate(()=>{document.body.style.zoom="2";});
  for(const name of ["C3","C5","Остановить исполнение"])await expect(button(p,name)).toBeInViewport({ratio:.98});
  await p.evaluate(()=>{document.body.style.zoom="";});
  await expect(p.locator(".stagePlay strong")).toContainText("Такт");
  const touch=(name,type,id)=>button(p,name).dispatchEvent(type,{pointerId:id,pointerType:"touch",button:0,bubbles:true});
  await touch("C3","pointerdown",1);await touch("C5","pointerdown",2);await touch("C#3","pointerdown",3);
  await expect(p.locator(".pressedKey")).toHaveCount(3);
  await touch("C3","pointerup",1);await expect(p.locator(".pressedKey")).toHaveCount(2);
  await touch("C5","pointercancel",2);await touch("C#3","pointerup",3);
  await expect(p.locator(".pressedKey")).toHaveCount(0);
  await p.evaluate(()=>window.dispatchEvent(new Event("piano:port-lost")));
  await expect(p.locator(".concertBody")).toContainText("MIDI отключено");
  await p.evaluate(()=>window.dispatchEvent(new Event("piano:ports")));
  await expect(p.locator(".stagePlay")).toHaveCount(0);
  await click(p,"Продолжить прогон");await close(p);await open(p);
  await expect(p.locator(".concertBody")).toContainText("Окно закрыто");
  await expect(button(p,"Продолжить прогон")).toBeVisible();
});
test("a third simultaneous octave blocks memory scoring until an alternative is chosen",async({page:p})=>{
  const n=pitch=>({pitch,startBeat:0,durationBeats:2,velocity:88});
  const midi=writeArrangementMidi({tempoEvents:[{beat:0,bpm}]},{leftHand:[n(36),n(48)],rightHand:[n(72)]});
  await p.locator("#midiFile").setInputFiles({name:"Wide.mid",mimeType:"audio/midi",buffer:Buffer.from(midi)});
  await expect(p.locator("#title")).toHaveText("Wide");
  await open(p);await p.locator(".concertItem input[type=checkbox]").uncheck();
  await click(p,"Добавить текущую пьесу в программу");
  await expect(button(p,"Начать прогон")).toBeDisabled();
  await expect(button(p,"Разобрать правую")).toBeVisible();
});
test("two offline programmes merge independently of the open project and retry idempotently",async({page:p,browser,baseURL})=>{
  test.setTimeout(65000);
  const name="duo-"+randomUUID(),password=randomUUID();
  async function sign(q,create){
    await q.getByPlaceholder("Имя пользователя").fill(name);
    await q.getByPlaceholder("Пароль").fill(password);
    await click(q,create?"Создать профиль":"Войти");
    await expect(panel(q)).toContainText(name);
  }
  const fold=q=>q.locator(".concertBody > .programList > summary");
  await add(p,"Luna",72,3);await close(p);
  await p.locator("#home").click();await click(p,"Мои пьесы");await sign(p,true);
  await click(p,"Добавить текущую пьесу");
  await expect(button(p,"Синхронизировать сейчас")).toBeVisible();
  await close(p);await open(p);
  await p.locator(".concertItem input[type=number]").fill("100");
  await click(p,"Добавить текущую пьесу в программу");
  await fold(p).click();
  await p.getByLabel("Название программы").fill("Вечер");
  await click(p,"Сохранить программу в библиотеке");
  await expect(fold(p)).toHaveText("Вечер · в библиотеке");
  const other=await browser.newContext({baseURL,reducedMotion:"reduce",serviceWorkers:"block"});
  try{
    const q=await other.newPage();
    await q.goto("/");await expect(q.locator("#title")).toHaveText("Clair de Lune");
    await q.locator("#home").click();await click(q,"Мои пьесы");await sign(q,false);
    await close(q);await open(q);
    await expect(q.locator(".concertBody")).toContainText("Подготовить программу · Вечер");
    await fold(q).click();await click(q,"Подготовить программу · Вечер");
    await expect(fold(q)).toHaveText("Вечер · в библиотеке");
    for(const tab of [p,q]){
      await tab.context().setOffline(true);await click(tab,"Начать прогон");
      if(tab===p)await perform(tab,[2,1,2]);
      else await click(tab,"Остановить исполнение");
      await expect(tab.locator(".concertReport")).toContainText("Все прогоны · 1");
      await expect(fold(tab)).toContainText("ожидает отправки");
    }
    for(const tab of [q,p]){
      await tab.context().setOffline(false);
      await expect(fold(tab)).toContainText("в библиотеке");
    }
    await expect(p.locator(".concertReport")).toContainText("Все прогоны · 2");
    await fold(q).click();await click(q,"Обновить программы");
    await expect(q.locator(".concertReport")).toContainText("Все прогоны · 2");
    await expect(q.locator(".repairChoice")).toContainText("такт 2");
    await click(q,"Сыграть такты 1–2");await perform(q,[2,2],80);
    await expect(q.locator(".repairChoice")).toContainText("1 из 2");
    await expect(fold(q)).toContainText("в библиотеке");
    await fold(p).click();await click(p,"Обновить программы");
    await expect(p.locator(".repairChoice")).toContainText("1 из 2");
    // Both devices have the first success. Each now does only short step two.
    for(const tab of [p,q]){
      await tab.context().setOffline(true);
      await click(tab,"Сыграть такты 1–2");await perform(tab,[2,2],80);
      await expect(tab.locator(".repairChoice")).toContainText("В контексте",{timeout:9500});
      await expect(fold(tab)).toContainText("ожидает отправки");
    }
    for(const tab of [p,q]){
      await tab.context().setOffline(false);
      await expect(fold(tab)).toContainText("в библиотеке");
      await expect(tab.locator(".repairChoice")).toContainText("В контексте");
    }
    await close(q);await open(q);
    await expect(q.locator(".concertReport")).toContainText("Все прогоны · 2");
    await expect(button(q,"Сыграть такты 1–3")).toBeVisible();
    await fold(p).click();await click(p,"Обновить программы");
    await expect(p.locator(".repairChoice")).toContainText("В контексте");
    await expect(button(p,"Сыграть такты 1–3")).toBeVisible();
  }finally{await other.close();}
});
