import {writeArrangementMidi} from "../../apps/web/src/midi-writer.js";
import {expect} from "@playwright/test";
import {panel,click,close,photo,button,verify} from "./browser.mjs";

const field=(p,name)=>panel(p).getByLabel(name,{exact:true});
const home=p=>p.locator("#home").click();
const arrange=async p=>{await home(p);await click(p,"Запись");await click(p,"Сделать версию для пианино");};
async function setup(p){
  const notes=pitch=>Array.from({length:8},(_,i)=>({pitch,startBeat:4*i,durationBeats:1,velocity:90}));
  const data=writeArrangementMidi({tempoEvents:[{beat:0,bpm:158}]},{leftHand:notes(48),rightHand:notes(72)});
  await p.locator("#midiFile").setInputFiles({name:"Prelude.mid",mimeType:"audio/midi",buffer:Buffer.from(data)});
  await expect(p.locator("#title")).toHaveText("Prelude");
  await arrange(p);
  await expect(p.locator(".firstPhrase")).toBeVisible();
  await click(p,"Звучание");
  await panel(p).getByRole("combobox",{name:"Стартовый темп"}).selectOption("12");
}
async function boundary(p,b){
  await setup(p);await field(p,"С такта").fill("1");await field(p,"По такт").fill("8");
  const split=p.locator(".splitTheme"),parts=p.locator(".themeMap .userPart");
  await split.locator("summary").click();await split.locator("input[type=number]").fill("5");
  await click(p,"Подтвердить границы");
  await expect(split).toContainText("сохранено на устройстве");
  await expect(parts).toHaveCount(2);
  await parts.first().click();await click(p,"Слушать границу · 4–5");
  await click(p,"Граница +1 такт");await expect(parts).toHaveCount(2);
  await expect(parts.first()).toHaveAttribute("data-to","4");await expect(parts.last()).toHaveAttribute("data-from","5");
  await close(p);await p.reload();await expect(p.locator("#title")).toHaveText("Prelude");await arrange(p);
  await expect(parts.first()).toHaveAttribute("data-to","4");await expect(parts.last()).toHaveAttribute("data-from","5");
  await parts.first().click();await click(p,"Граница −1 такт");
  await expect(parts.last()).toHaveAttribute("data-from","4");
  await p.locator(".lightPhrase summary").click();
  await expect(p.locator(".lightPhrase")).toContainText("Наибольшая нагрузка");
  await p.locator(".lightPhrase").scrollIntoViewIfNeeded();
  await photo(p,b+"-range");
  console.log(b,"listen, shift, reload and move back, reach summary OK");
}
async function several(p,b){
  await setup(p);
  await p.locator(".concertGoal summary").click();
  await p.locator(".concertGoal select").first().selectOption("reading");
  await field(p,"Обязательные вступления по номерам тактов").fill("3, 6");
  await click(p,"Сохранить цель");
  const start=button(p,"Исполнить для цели");
  if(!await start.isVisible())await p.locator(".concertGoal summary").click();
  await start.evaluate(el=>{
    el.click();
    for(let i=0;i<8;i++)setTimeout(()=>{
      const chord=i===2?[48]:i===5?[72]:[48,72];
      for(const n of chord){
        const key=document.querySelector('.key[data-pitch="'+n+'"]');
        for(const type of ["pointerdown","pointerup"])key.dispatchEvent(new PointerEvent(type,{pointerId:n,bubbles:true}));
      }
    },24+i*240000/158);
  });
  const course=p.locator(".phraseCourse");
  await expect(course).toContainText("Повторить вход",{timeout:18000});
  await course.getByText("Продолжить позже",{exact:true}).click();
  const queue=p.locator(".goalSummary .entryDetails");
  await expect(queue).toContainText("Все вступления · 2");
  await queue.locator("summary").click();await photo(p,b+"-entries");
  await click(p,"Выбрать такт 6");await expect(p.locator(".dayTask")).toContainText("5–6");
  await close(p);await p.reload();await expect(p.locator("#title")).toHaveText("Prelude");await home(p);
  await expect(p.locator(".dayTask")).toContainText("5–6");
  await queue.locator("summary").click();
  await queue.locator(".pianoButtons").filter({hasText:"Выбрать такт 6"}).getByText("Отложить на завтра").click();
  await expect(p.locator(".dayTask")).toContainText("2–3");
  console.log(b,"two entries, manual priority, reload, defer and return OK");
}

await verify([[boundary,768,1024],[several,390,844]]);
