// 2.3 acceptance on static build. Guest profiles and artificial notes only.
import {expect} from "@playwright/test";
import {writeArrangementMidi} from "../../apps/web/src/midi-writer.js";
import {add,button,click,close,open,panel,perform,photo,verify} from "../roadmap-2.2/browser.mjs";

async function recall(p,engine){
  const date=(day,minute)=>p.clock.setFixedTime(new Date("2026-12-"+day+"T12:"+minute+":00Z"));
  await date(20,"01");
  await add(p,"Luna",72,3);await close(p);await add(p,"Sol",69,1);
  await p.context().setOffline(true);
  await click(p,"Начать прогон");await perform(p,[2,1,2]);
  await click(p,"Продолжить прогон");await perform(p,[2]);
  const card=p.locator(".repairChoice");
  await expect(card).toContainText("C5");
  const repeat=async(speed,bars,t)=> {
    await click(p,"Сыграть такты 1–"+bars);
    await perform(p,Array(bars).fill(2),speed);
    await expect(card).toContainText(t,{timeout:13000});
  };
  await repeat(80,2,"1 из 2");
  await repeat(80,2,"В контексте");
  await repeat(100,3,"2026-12-21");
  await date(21,"03");await close(p);await p.reload();
  await expect(p.locator("#title")).toHaveText("Sol");
  await p.locator("#home").click();
  const start=button(p,"Сыграть такты 1–3");
  await expect(start).toBeInViewport({ratio:.99});
  await expect(panel(p)).toContainText("Luna · такт 2");
  await photo(p,engine+"-today");
  await start.evaluate(el=>{
    el.addEventListener("click",()=>{
      const from=performance.now();
      let countdown;
      const observer=new MutationObserver(()=>{
        const text=document.querySelector(".stagePlay strong")?.textContent||"";
        if(text.startsWith("Отсчёт"))countdown??=performance.now();
        if(countdown==null||!text.startsWith("Такт 1 "))return;
        observer.disconnect();
        const first=performance.now();
        document.querySelector('.stageKeys [aria-label="C5"]').click();
        window.lunaTiming={prepareMs:Math.round(countdown-from),countMs:Math.round(first-countdown),
          firstKeyMs:Math.round(first-from)};
      });
      observer.observe(document.body,{childList:true,subtree:true});
    },{capture:true,once:true});
  });
  await start.click();await expect(p.locator(".stageNotes")).toContainText("Наизусть");
  const timing=await p.waitForFunction(()=>window.lunaTiming);
  console.log(engine,"Luna, one tap, simulated C5 on first beat",await timing.jsonValue());
  await click(p,"Остановить исполнение");
  await expect(card).toContainText("Проверка без помощи");
  await click(p,engine==="chromium"?"Показать ноту":"Послушать правую");
  await expect(card).toContainText("С подсказкой");
  if(engine==="chromium")await expect(card).toContainText("Нота · C5");
  await card.scrollIntoViewIfNeeded();await photo(p,engine+"-hint");
  await date(21,"04");await p.reload();await expect(p.locator("#title")).toHaveText("Sol");
  await open(p);await expect(card).toContainText("С подсказкой");
  await repeat(100,3,"2026-12-22");
  await expect(card).not.toContainText("первой попытки");
  await expect(card).toContainText("С подсказкой");
  await card.scrollIntoViewIfNeeded();await photo(p,engine+"-verdict");
  await date(22,"04");await p.reload();await expect(p.locator("#title")).toHaveText("Sol");
  await open(p);await repeat(100,3,"Самостоятельно после повтора");
  console.log(engine,"recall and help after reload OK");
}

async function span(p,engine){
  const notes=[59,60,71,72].map((pitch,i)=>({startBeat:i*2,durationBeats:1,pitch,velocity:78}));
  const midi=writeArrangementMidi({tempoEvents:[{beat:0,bpm:100}]},{leftHand:[],rightHand:notes});
  await p.locator("#midiFile").setInputFiles({name:"Steps.mid",mimeType:"audio/midi",buffer:Buffer.from(midi)});
  await expect(p.locator("#title")).toHaveText("Steps");
  await open(p);await p.locator(".concertItem input[type=checkbox]").uncheck();
  await click(p,"Добавить текущую пьесу в программу");
  const launch=button(p,"Начать прогон");
  await expect(launch).toBeVisible();
  await expect(launch).toBeEnabled();
  await launch.click();
  await expect(p.locator(".stageNotes")).toHaveText("Наизусть");
  for(const key of ["B3","C4","B4","C5"])await expect(button(p,key)).toBeInViewport({ratio:.99});
  await photo(p,engine+"-span");
  await p.locator(".stageKeys").evaluate(el=>{
    const label=document.querySelector(".stagePlay strong");
    const observer=new MutationObserver(()=>{
      if(!label.textContent.includes("Такт"))return;
      observer.disconnect();
      ["B3","C4","B4","C5"].forEach((key,i)=>setTimeout(()=>el.querySelector('[aria-label="'+key+'"]').click(),1200*i));
    });
    observer.observe(label,{childList:true});
  });
  await expect(p.locator(".concertReport")).toContainText("Нужные ноты 4 из 4 · лишних 0",{timeout:11000});
  console.log(engine,"four notes across octave boundaries OK");
}

await verify([[recall,390,844],[span,320,568]]);
