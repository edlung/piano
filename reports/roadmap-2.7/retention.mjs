// Use the same MIDI message path as the practice stand, with a generated scale.
import {expect} from "@playwright/test";
import {EXAMPLES} from "../../apps/web/src/examples.js";
import {parseMidi} from "../../apps/web/src/midi.js";
import {createTimeMap} from "../../apps/web/src/musical-time.js";
import {open,click,photo,verify} from "../roadmap-2.2/browser.mjs";
const bytes=EXAMPLES.find(e=>e.id==="scale-c").createMidi();
const score=parseMidi(bytes.buffer.slice(bytes.byteOffset,bytes.byteOffset+bytes.byteLength));
const time=createTimeMap(score);
async function perform(p,first,last,omit=[]){
  const start=time.beatAtBar(first),end=time.beatAtBar(last+1);
  const events=score.notes.filter(n=>n.startBeat>=start&&n.startBeat<end)
    .map(n=>[n.pitch,1000*(time.beatToSeconds(n.startBeat)-time.beatToSeconds(start))])
    .filter((_,i)=>!omit.includes(i));
  await p.locator(".stagePlay strong").evaluate((label,events)=>{
    const observer=new MutationObserver(()=>{
      if(!label.textContent.includes("Такт "))return;
      observer.disconnect();
      const send=detail=>window.dispatchEvent(new CustomEvent("bytes",{detail}));
      send([176,64,127]);setTimeout(()=>send([176,64,0]),180);
      for(const [note,delay] of events)setTimeout(()=>{
        send([144,note,93]);setTimeout(()=>send([128,note,0]),150);
      },delay);
    });
    observer.observe(label,{childList:true});
  },events);
  await expect(p.locator(".stagePlay")).toHaveCount(0,{timeout:24000});
}
async function run(p,engine){
  await p.clock.setFixedTime(new Date("2026-12-20T12:00Z"));
  await p.addInitScript(()=>{
    const port={name:"Scale",onmidimessage:null};
    const access={inputs:new Map([["usb",port]]),onstatechange:null};
    Object.defineProperty(navigator,"requestMIDIAccess",{value:async()=>access});
    window.addEventListener("bytes",e=>port.onmidimessage({data:e.detail}));
    window.addEventListener("unplug",()=>{access.inputs.clear();access.onstatechange();});
  });
  await p.reload();await expect(p.locator("#title")).toHaveText("Clair de Lune");
  await p.locator("#midiFile").setInputFiles({name:"Гамма.mid",mimeType:"audio/midi",buffer:Buffer.from(bytes)});
  await expect(p.locator("#title")).toHaveText("Гамма");
  await p.locator('[data-panel="midi"]').first().click();
  await expect(p.locator("#midiStatusButton")).toHaveClass(/connected/);
  await open(p);
  await p.locator(".concertItem input[type=number]").fill("100");
  await p.locator(".concertItem input[type=checkbox]").uncheck();
  await click(p,"Добавить текущую пьесу в программу");
  await p.locator(".keyboardJourney > summary").first().click();
  await p.setViewportSize({width:390,height:844});
  const card=p.locator(".sectionRoute"),map=card.locator(".bridgeMap");
  await map.locator("summary").click();
  await map.getByRole("button",{name:/Проверить вместе · Такты 3–4/}).click();
  await perform(p,2,3);

  const schedule=p.locator(".recallWindow");
  await expect(schedule).toContainText("3 → 4");
  await click(p,"Назначить проверку");
  await expect(schedule).toContainText("В «Моём дне» · 2026-12-21");
  await schedule.evaluate(el=>el.scrollIntoView({block:"center"}));
  await photo(p,engine+"-calendar");
  await click(p,"Репетировать сейчас");
  await perform(p,0,3);
  await expect(schedule).toContainText("В «Моём дне» · 2026-12-21");
  await p.locator(".studioClose").click();
  await p.clock.setFixedTime(new Date("2026-12-21T13:00Z"));
  await p.context().setOffline(true);
  await p.setViewportSize({width:1280,height:800});
  await p.reload();await expect(p.locator("#title")).toHaveText("Гамма");
  if(!await p.locator("#midiStatusButton.connected").count())await p.locator('[data-panel="midi"]').first().click();
  await expect(p.locator("#midiStatusButton")).toHaveClass(/connected/);
  await p.setViewportSize({width:390,height:844});
  await p.locator("#home").click();
  const task=p.locator(".dayTask"),start=task.locator(".dayStart").first();
  await expect(start).toHaveText("Сыграть «Гамма» целиком");
  await expect(task).toContainText("3 → 4");
  await photo(p,engine+"-check");
  await start.click();
  await perform(p,0,3);
  await expect(schedule).toContainText("3 → 4 · самостоятельно");
  await schedule.locator("summary").click();
  await schedule.evaluate(el=>el.scrollIntoView({block:"center"}));
  await photo(p,engine+"-verified");
  console.log(engine,"first-day rehearsal, next-day offline full run and unassisted transition OK");
}
await verify([[run,1280,800]]);
