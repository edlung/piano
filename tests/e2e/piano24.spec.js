import {test,expect} from "@playwright/test";
import {randomUUID} from "node:crypto";
import {writeArrangementMidi} from "../../apps/web/src/midi-writer.js";
test.use({viewport:{width:390,height:844},timezoneId:"UTC",reducedMotion:"reduce"});
const panel=p=>p.locator(".studioDialog");
const button=(p,name)=>panel(p).getByRole("button",{name,exact:true});
const click=(p,name)=>button(p,name).click();
const close=p=>p.locator(".studioClose").click();
const fold=p=>p.locator(".concertBody > .programList > summary").first();
async function open(p){
  await p.locator("#home").click();await click(p,"Репертуар");
  await p.locator(".concert21 summary").first().click();
}
const bpm=158;
async function load(p,bars){
  await p.goto("/");await expect(p.locator("#title")).toHaveText("Clair de Lune");
  const part=pitch=>Array.from({length:bars},(_,i)=>({pitch,startBeat:i*4,durationBeats:1,velocity:88}));
  const data=writeArrangementMidi({tempoEvents:[{beat:0,bpm}]},{leftHand:part(48),rightHand:part(72)});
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
async function perform(p,counts,speed=100){
  await p.locator(".stageKeys").evaluate((root,[hits,rate])=>{
    const label=document.querySelector(".stagePlay strong");
    const observer=new MutationObserver(()=>{
      if(!label.textContent.includes("Такт 1"))return;
      observer.disconnect();
      hits.forEach((n,i)=>setTimeout(()=>{
        for(const pitch of ["C3","C5"].slice(0,n))root.querySelector('[aria-label="'+pitch+'"]').click();
      },i*240000/rate));
    });
    observer.observe(label,{childList:true});
  },[counts,bpm*speed/100]);
}
test("24 · schedule one piece, count comparison help before a memory check and keep the deadline",async({page:p})=>{
  test.setTimeout(64000);
  const date=minute=>p.clock.setFixedTime(new Date("2026-12-20T10:"+minute+":00Z"));
  await date("01");await load(p,3);await prepare(p);
  const card=p.locator(".repairChoice");
  const through=async(name,counts,tempo,label)=>{
    await click(p,name);await perform(p,counts,tempo);await expect(card).toContainText(label,{timeout:12000});
  };
  await through("Начать прогон",[2,1,2],100,"Пропуск");
  await p.locator(".reviewBreakdown summary").click();
  await click(p,"Сохранить «до»");await expect(p.locator(".clipCompare")).toContainText("Фрагмент сохранён");
  await p.locator(".reviewBreakdown summary").click();
  await date("03");await through("Сыграть такты 1–2",[2,2],80,"1 из 2");
  await date("04");await through("Сыграть такты 1–2",[2,2],80,"В контексте");
  await date("05");await through("Сыграть такты 1–3",[2,2,2],100,"2026-12-21");
  await p.locator(".wholeDate input").fill("2026-12-21");
  await click(p,"Запланировать прогон");
  await expect(p.locator(".wholeWeek")).toContainText("В «Моём дне» · 2026-12-21");
  await close(p);await p.clock.setFixedTime(new Date("2026-12-21T10:00Z"));
  await open(p);await p.locator(".reviewBreakdown summary").click();
  await expect(p.locator(".reviewBreakdown")).toContainText("как подсказка");
  await click(p,"До отработки");
  await expect(card).toContainText("С подсказкой");
  await close(p);await p.reload();await expect(p.locator("#title")).toHaveText("Luna");
  await p.locator("#home").click();
  await expect(p.locator(".dayStart")).toHaveText("Сыграть Luna целиком");
  await p.locator(".dayStart").click();
  await perform(p,[2,2,2]);await expect(p.locator(".wholeWeek")).toContainText("С подсказкой",{timeout:12000});
  await expect(p.locator(".wholeWeek")).toContainText("Проверено в срок · 1 из 1");
  await expect(p.locator(".wholeWeek")).toContainText("Самостоятельно наизусть · 0 из 1");
});
test("24 · confirmed archive, export, verify duplicate import and retain the programme",async({page:p})=>{
  test.setTimeout(42000);
  await load(p,1);
  await p.locator("#home").click();await click(p,"Мои пьесы");
  const user="period-"+randomUUID();
  await p.getByPlaceholder("Имя пользователя").fill(user);
  await p.getByPlaceholder("Пароль").fill(randomUUID());
  await click(p,"Создать профиль");await expect(panel(p)).toContainText(user);
  await click(p,"Добавить текущую пьесу");
  await expect(button(p,"Синхронизировать сейчас")).toBeVisible();await close(p);
  await prepare(p);await fold(p).click();await click(p,"Сохранить программу в библиотеке");
  await expect(fold(p)).toContainText("в библиотеке");
  await click(p,"Начать прогон");await perform(p,[2]);
  await expect(p.locator(".concertReport")).toContainText("Нужные ноты 2 из 2",{timeout:9000});
  await expect(fold(p)).toContainText("в библиотеке");
  const show=async()=>{await fold(p).click();await p.locator(".periodBox summary").click();};
  await show();await click(p,"Завершить период");
  await click(p,"Подтвердить и начать новый период");
  await expect(p.locator(".periodBox")).toContainText("Прогонов в архиве · 1");
  await show();
  const download=p.waitForEvent("download");await click(p,"Скачать историю");
  const path=await (await download).path();
  await p.locator(".periodBox input").setInputFiles(path);
  await expect(p.locator(".periodBox")).toContainText("Добавится · 0 прогонов и 0 шагов");
  await click(p,"Восстановить историю");
  await expect(p.locator(".concertReport")).toContainText("Все прогоны · 1");
});
