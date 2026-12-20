import {readFileSync} from "node:fs";
import {randomUUID} from "node:crypto";
import {test,expect} from "@playwright/test";
import {writeArrangementMidi} from "../../apps/web/src/midi-writer.js";

test.use({viewport:{width:390,height:844},timezoneId:"UTC",reducedMotion:"reduce"});
test.beforeEach(({page})=>{page.on("pageerror",err=>{throw err;});});
const panel=p=>p.locator(".studioDialog");
const button=(p,name)=>panel(p).getByRole("button",{name,exact:true});
const click=(p,name)=>button(p,name).click();
const home=p=>p.locator("#home").click();
const close=p=>p.locator(".studioClose").click();
const date=(p,day)=>p.clock.setFixedTime(new Date("2026-11-"+day+"T13:00:00Z"));
async function piece(p,classic=false){

    await date(p,10);await p.goto("/");
    if(!classic)await expect(p.locator("#title")).toHaveText("Clair de Lune");
    const notes=pitch=>Array.from({length:4},(_,i)=>({pitch,startBeat:4*i,durationBeats:1,velocity:90}));
    const midi=writeArrangementMidi({tempoEvents:[{beat:0,bpm:158}]},{leftHand:notes(48),rightHand:notes(72)});
    await p.locator("#midiFile").setInputFiles({name:"Prelude.mid",mimeType:"audio/midi",buffer:Buffer.from(midi)});
    await expect(p.locator(classic?"#songTitle":"#title")).toHaveText("Prelude");
    if(classic){
      await p.locator("#toggleSidebarButton").click();
      await p.locator('[data-studio="home"]').click();
    }else await home(p);
    await click(p,"Запись");await click(p,"Сделать версию для пианино");
    await expect(p.locator(".firstPhrase")).toBeVisible();
    await click(p,"Звучание");await panel(p).getByRole("combobox",{name:"Стартовый темп"}).selectOption("12");
}

async function correct(p,compact=false){
  await p.locator(".concertGoal summary").click();
  await p.locator(".concertGoal select").first().selectOption("reading");
  await panel(p).getByLabel("Обязательные вступления по номерам тактов").fill("3");
  await click(p,"Сохранить цель");
  const course=p.locator(".phraseCourse");
  const start=button(p,"Исполнить для цели");
  if(!await start.isVisible())await p.locator(".concertGoal summary").click();
  async function play(btn,count,lead,miss=false){
    await btn.evaluate(async(el,[count,lead,miss])=>{
      el.click();
      if(lead){for(let i=0;i<260&&!document.querySelector("#practiceSummary").textContent.includes("Играем.");i++)await new Promise(r=>setTimeout(r,12));}
      for(let i=0;i<count;i++)setTimeout(()=>{
        for(const n of (miss&&i===2?[48]:[48,72])){
          const key=document.querySelector('.key[data-pitch="'+n+'"]');
          for(const type of ["pointerdown","pointerup"])
            key.dispatchEvent(new PointerEvent(type,{pointerId:n,bubbles:true}));
        }
      },(lead?4:28)+i*240000/158);
    },[count,lead,miss]);
    await expect(course).toBeVisible({timeout:13000});

  }
  await play(start,4,0,true);
  await expect(course).toContainText("Повторить вход");
  await expect(course.locator(".clipPreview").first()).toHaveAttribute("title","Правая рука");
  await expect(p.locator("#rotateHint")).toBeHidden();
  await expect(course.locator(".entryVerdict")).toBeInViewport({ratio:.98});
  await expect(course.getByRole("button",{name:"Повторить вход",exact:true})).toBeInViewport({ratio:.98});
  if(compact)return;
  await course.getByText("Продолжить позже",{exact:true}).click();
  await expect(p.locator(".dayTask")).toContainText("Повторить вход");
  await close(p);await p.reload();await expect(p.locator("#title")).toHaveText("Prelude");await home(p);
  await expect(p.locator(".dayTask")).toContainText("Повторить вход");
  await play(p.locator(".dayStart"),2,1);
  await expect(course).toContainText("1 из 2");
  await play(course.locator("button").first(),2,1);
  await expect(course).toContainText("Сыграть в контексте");

  await play(course.locator("button").first(),3,1);
  await expect(course).toContainText("Получилось в пьесе");
  await course.getByText("Продолжить позже",{exact:true}).click();
  await close(p);await date(p,11);await home(p);
  await expect(p.locator(".dayTask")).toContainText("Проверить без помощи");
  await play(p.locator(".dayStart"),3,1);
  await expect(course).toContainText("Вступление закреплено");
  await course.getByText("Продолжить позже",{exact:true}).click();
  await expect(p.locator(".goalSummary")).toContainText("с первой попытки · да");
  await expect(p.locator(".goalSummary")).not.toContainText("Цель достигнута");
}

async function program(p){
  const open=async()=>{await home(p);await click(p,"Репертуар");await p.locator(".concert21 summary").first().click();};
  let total=0;const add=async()=>{await click(p,"Добавить текущую пьесу в программу");await expect(button(p,"Начать прогон")).toBeVisible();await expect(p.locator(".concertItem")).toHaveCount(++total+1);};
  await p.locator(".concertGoal summary").click();
  await p.locator(".concertGoal select").first().selectOption("reading");
  await p.locator(".concertGoal input[type=date]").fill("2026-11-11");
  await click(p,"Сохранить цель");await close(p);await home(p);
  await p.locator(".prepDates summary").click();
  await click(p,"Открыть программу");await add();
  for(const [name,pitch] of [["Mars",65],["Earth",69]]){
    await close(p);
    const notes=pitch=>Array.from({length:2},(_,i)=>({pitch,startBeat:4*i,durationBeats:1,velocity:90}));
    const midi=writeArrangementMidi({tempoEvents:[{beat:0,bpm:158}]},{leftHand:notes(48),rightHand:notes(pitch)});
    await p.locator("#midiFile").setInputFiles({name:name+".mid",mimeType:"audio/midi",buffer:Buffer.from(midi)});
    await expect(p.locator("#title")).toHaveText(String(name));
    await open();await add();
  }
  await p.reload();await expect(p.locator("#title")).toHaveText("Earth");await open();
  await expect(p.locator(".concertItem")).toHaveCount(4);await p.context().setOffline(true);
  const start=button(p,"Начать прогон");await start.scrollIntoViewIfNeeded();
  await start.click();
  await expect(p.locator(".stageNotes")).toContainText("C5");
  await p.locator(".stageKeys").evaluate(root=>{
    const status=document.querySelector(".stagePlay strong");
    const onBar=new MutationObserver(()=>{
      if(!status.textContent.includes("Такт 1"))return;
      onBar.disconnect();
      for(let i=0;i<4;i++)setTimeout(()=>{
        for(const key of root.querySelectorAll("button"))key.click();
      },i*240000/158);
    });
    onBar.observe(status,{childList:true});
  });
  await expect(p.locator(".stagePlay strong")).toContainText("Такт 1");

  await button(p,"Продолжить прогон").click({timeout:10500});
  await click(p,"Остановить исполнение");await click(p,"Продолжить прогон");
  await expect(p.locator(".concertReport")).toContainText("Прервано",{timeout:9500});

  await expect(p.locator(".concertReport")).toContainText("Prelude · Полное исполнение · Нужные ноты 8 из 8 · лишних 0");
  await expect(p.locator(".concertReport")).toContainText("Совпало 8 из 8 нажатий");
  await p.context().setOffline(false);
}

async function light(p){
  await p.goto("/");
  await expect(p.locator("#title")).toHaveText("Clair de Lune");
  await p.getByRole("button",{name:"Импорт",exact:true}).click();
  await p.getByRole("button",{name:/Аудиофайл/}).click();
  await p.locator("#openAstra").click();
  await p.locator('[data-song="pop"]').click();
  await expect(p.locator(".firstPhrase")).toContainText("Гибрид");
  await click(p,"2 такта");
  await p.locator(".lightPhrase summary").click();
  const card=p.locator(".lightPhrase");
  await card.scrollIntoViewIfNeeded();


  await click(p,"Слушать · Облегчённый вариант");
  await click(p,"Попробовать · Облегчённый вариант");
  await expect(card.locator(".stagePlay")).toBeVisible();
  await click(p,"Остановить исполнение");
  await click(p,"Сравнить перед применением");
  await click(p,"Принять правку");
  await expect(panel(p)).toContainText("Правка принята");
  await click(p,"Отменить правку");
  await expect(button(p,"Отменить правку")).toBeDisabled();
}
test("a difficult entry survives reload, returns in context and is checked tomorrow",async({page})=>{
  test.setTimeout(82000);await piece(page);await correct(page);
});
test("classic on a small phone keeps the score and next step clear of the rotation hint",async({page})=>{
  await page.addInitScript(()=>localStorage.setItem("piano-trainer:motion",JSON.stringify({enabled:false})));
  await page.setViewportSize({width:320,height:568});
  await piece(page,true);await correct(page,true);
});
test("three prepared scores play offline, interruption stays separate",async({page})=>{
  test.setTimeout(46000);await piece(page);await program(page);
});
test("compare and try a lighter two-bar accompaniment before accepting and undoing",async({page})=>{
  await light(page);
});
test("piano stand preferences survive reload, device panel uses current build",async({page:p})=>{
  await piece(p);await close(p);await home(p);
  const setup=p.locator(".standConfig");
  await setup.locator("summary").click();
  await setup.locator("select").selectOption("81");
  await setup.locator("input").uncheck();
  await close(p);await p.reload();await expect(p.locator("#title")).toHaveText("Prelude");await home(p);
  await setup.locator("summary").click();
  await expect(setup.locator("select")).toHaveValue("81");await expect(setup.locator("input")).not.toBeChecked();
  await click(p,"Устройство");
  const {version}=JSON.parse(readFileSync(new URL("../../package.json",import.meta.url),"utf8"));
  await expect(panel(p)).toContainText("Piano Trainer "+version);
  await expect(p.locator(".pedalCheck")).toContainText("CC 64");
});

test("a second profile session recovers the programme and a pending entry, without a shared performance",async({page:p,browser,baseURL})=>{
  test.setTimeout(52000);
  const name="programme-"+randomUUID(),password=randomUUID();
  async function sign(q,create){
    await q.getByPlaceholder("Имя пользователя").fill(name);
    await q.getByPlaceholder("Пароль").fill(password);
    await click(q,create?"Создать профиль":"Войти");
    await expect(panel(q)).toContainText(name);
  }
  await piece(p);
  await click(p,"Сохранить в библиотеке");await sign(p,true);
  await click(p,"Добавить текущую пьесу");
  await expect(button(p,"Синхронизировать сейчас")).toBeVisible();
  await close(p);await home(p);await click(p,"Запись");await click(p,"Сделать версию для пианино");
  await p.locator(".concertGoal summary").click();
  await p.locator(".concertGoal select").first().selectOption("reading");
  await panel(p).getByLabel("Обязательные вступления по номерам тактов").fill("3");
  await click(p,"Сохранить цель");
  const play=button(p,"Исполнить для цели");
  if(!await play.isVisible())await p.locator(".concertGoal summary").click();
  await play.evaluate(el=>{
    el.click();
    for(let i=0;i<4;i++)setTimeout(()=>{
      for(const n of i===2?[48]:[48,72]){
        const key=document.querySelector('.key[data-pitch="'+n+'"]');
        for(const type of ["pointerdown","pointerup"])key.dispatchEvent(new PointerEvent(type,{pointerId:n,bubbles:true}));
      }
    },30+i*240000/158);
  });
  const result=p.locator(".phraseCourse");
  await expect(result).toContainText("Повторить вход");
  await result.getByText("Продолжить позже").click();
  await click(p,"Репертуар");await p.locator(".concert21 summary").first().click();
  await click(p,"Добавить текущую пьесу в программу");
  await click(p,"Сохранить порядок с пьесой");await expect(panel(p)).toContainText("переданы в очередь");
  await click(p,"Мои пьесы");await click(p,"Синхронизировать сейчас");
  await expect(panel(p)).toContainText("Сохранено на Mac mini",{timeout:18000});
  const other=await browser.newContext({baseURL,reducedMotion:"reduce",serviceWorkers:"block"});
  try{
    const q=await other.newPage();
    await q.goto("/");await expect(q.locator("#title")).toHaveText("Clair de Lune");
    await home(q);await click(q,"Мои пьесы");await sign(q,false);
    await panel(q).locator(".scoreRows button").filter({hasText:"Prelude"}).first().click();
    await expect(q.locator(".firstPhrase")).toBeVisible();await close(q);await home(q);
    await expect(q.locator(".dayTask")).toContainText("Повторить вход");
    await click(q,"Репертуар");await q.locator(".concert21 summary").first().click();
    await click(q,"Подготовить сохранённую программу");
    await expect(q.locator(".concertBody")).toContainText("Партии сохранены");
    await other.setOffline(true);await click(q,"Начать прогон");
    await click(q,"Остановить исполнение");
    await expect(q.locator(".concertReport")).toContainText("Прервано");
    await close(q);await home(q);await click(q,"Сохранённые исполнения");
    await expect(panel(q)).toContainText("Копии в библиотеке · 0");
  }finally{await other.close();}
});
