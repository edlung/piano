// Diagnostic for the v2.2.0 build. No real account, MIDI or remote requests.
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
  await expect(p.locator(".dayStart")).toBeVisible();
  await photo(p,engine+"-today");
  console.log(engine,"home",await p.locator(".dayStart").innerText(),
    "visible Luna",/Luna/.test(await panel(p).innerText()));
  await click(p,"Репертуар");await p.locator(".concert21 summary").first().click();
  await expect(card).toContainText("Проверка без помощи");
  console.log(engine,"due",await card.locator("h4").innerText(),
    "action visible without scrolling",await card.locator(".primaryButton").evaluate(el=>{
      const box=el.getBoundingClientRect(),viewport=el.closest(".studioContent").getBoundingClientRect();
      return box.top>=viewport.top&&box.bottom<=viewport.bottom;
    }));
  await click(p,"Показать ноту");
  await expect(card).toContainText("Нота · C5");await card.scrollIntoViewIfNeeded();
  await photo(p,engine+"-hint");
  await date(21,"04");await p.reload();await expect(p.locator("#title")).toHaveText("Sol");
  await open(p);await expect(card).toContainText("Проверка без помощи");
  await repeat(100,3,"2026-12-23");
  console.log(engine,"after hint, offline reload and perfect play",(await card.innerText()).split("\n").join(" | "));
  await card.scrollIntoViewIfNeeded();await photo(p,engine+"-verdict");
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
  console.log(engine,"B3 C4 B4 C5 · memory launch disabled",await launch.isDisabled());
  await p.locator(".keyChoice").scrollIntoViewIfNeeded();await photo(p,engine+"-span");
}

await verify([[recall,390,844],[span,320,568]]);
