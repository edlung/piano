// Two clients of the disposable, loopback-only test API. Generate the performance from scratch.
import {chromium,webkit,expect} from "@playwright/test";
import {randomUUID} from "node:crypto";
import {writeArrangementMidi} from "../../apps/web/src/midi-writer.js";
import {click,open,close,photo} from "../roadmap-2.2/browser.mjs";

const baseURL="http://127.0.0.1:4197";
const name="review-"+randomUUID(),secret=randomUUID();
const fold=p=>p.locator(".concertBody > .programList > summary").first();
async function account(p,create){
  await p.locator("#home").click();await click(p,"Мои пьесы");
  await p.getByPlaceholder("Имя пользователя").fill(name);
  await p.getByPlaceholder("Пароль").fill(secret);
  await click(p,create?"Создать профиль":"Войти");
  await expect(p.locator(".studioDialog")).toContainText(name);
}
const score=Array.from({length:16},(_,i)=>({pitch:60+i%7,startBeat:i,durationBeats:.6,velocity:77}));
const midi=writeArrangementMidi({tempoEvents:[{beat:0,bpm:120}]},{leftHand:[],rightHand:score});
async function report(p,id){
  const block=p.locator(".concertReport");
  await expect(block).toContainText("Первое попадание · нота 6",{timeout:16000});
  await expect(block).toContainText("с ноты 8");
  const text=await block.locator(".flowReport").innerText();
  console.log(id,text);
  await block.locator(".flowReport").evaluate(el=>el.scrollIntoView({block:"center"}));
  await photo(p,id+"-report");
  return text;
}
let expected;
for(const engine of [chromium,webkit]){
  const browser=await engine.launch();
  try{
    const p=await browser.newPage({baseURL,reducedMotion:"reduce",viewport:engine===chromium?{width:1280,height:800}:{width:390,height:844}});
    p.setDefaultTimeout(12000);
    await p.addInitScript(()=>{
      const input={name:"Probe",onmidimessage:null};
      Object.defineProperty(navigator,"requestMIDIAccess",{value:async()=>({inputs:new Map([["1",input]])})});
      window.addEventListener("notes",e=>input.onmidimessage({data:e.detail}));
    });
    await p.goto("/");await expect(p.locator("#title")).toHaveText("Clair de Lune");
    if(engine===chromium){
      await p.locator("#midiFile").setInputFiles({name:"Study.mid",mimeType:"audio/midi",buffer:Buffer.from(midi)});
      await expect(p.locator("#title")).toHaveText("Study");
      await p.locator('[data-panel="midi"]').first().click();
      await expect(p.locator("#midiStatusButton")).toHaveClass(/connected/);
      await account(p,true);await click(p,"Добавить текущую пьесу");
      await expect(p.locator(".studioDialog")).toContainText("Синхронизировать сейчас");
      await close(p);await open(p);
      await p.locator(".concertItem input[type=number]").fill("100");
      await p.locator(".concertItem input[type=checkbox]").uncheck();
      await click(p,"Добавить текущую пьесу в программу");
      await fold(p).click();await p.getByLabel("Название программы").fill("Ритм");
      await click(p,"Сохранить программу в библиотеке");await expect(fold(p)).toHaveText("Ритм · в библиотеке");
      await click(p,"Начать прогон");
      await p.locator(".stagePlay strong").evaluate((label,events)=>{
        const watch=new MutationObserver(()=>{
          if(!label.textContent.includes("Такт 1"))return;
          watch.disconnect();
          const send=detail=>window.dispatchEvent(new CustomEvent("notes",{detail}));
          for(const n of events)if(![4,6].includes(n.startBeat))setTimeout(()=>{
            send([144,n.pitch,90]);setTimeout(()=>send([128,n.pitch,0]),155);
          },n.startBeat*500);
        });
        watch.observe(label,{childList:true});
      },score);
      expected=await report(p,"first");
      await expect(fold(p)).toHaveText("Ритм · в библиотеке");
    }else{
      await account(p,false);await close(p);await open(p);
      await expect(p.locator(".concertBody")).toContainText("Подготовить программу · Ритм");
      await fold(p).click();await click(p,"Подготовить программу · Ритм");
      expect(await report(p,"second")).toBe(expected);
      await p.context().setOffline(true);await close(p);await p.reload();
      await expect(p.locator("#title")).toHaveText(/Study|Clair de Lune/);
      await open(p);expect(await report(p,"offline")).toBe(expected);
      await click(p,"Играть дальше · такт 2");
      await expect(p.locator(".stageNotes")).toHaveText("Вход в такте 2");
      await click(p,"Остановить исполнение");
    }
  }finally{await browser.close();}
}
