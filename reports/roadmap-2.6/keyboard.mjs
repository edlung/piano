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
  await expect(map.locator("summary")).toContainText("Вместе · 1 из 2");
  await map.locator("summary").click();
  await map.scrollIntoViewIfNeeded();await photo(p,engine+"-joint");
  const chain=card.locator(".chainRoute");
  await chain.scrollIntoViewIfNeeded();await photo(p,engine+"-chain");
  await chain.getByRole("button",{name:/Такты 1–4/}).click();
  await perform(p,0,3);
  await expect(card.locator(".partVerdict")).toContainText("Совпало");
  await expect(card).toContainText("Разобрано по частям · 0 из 3");
  await click(p,"Сыграть пьесу целиком");await perform(p,0,3,[4,5]);
  const report=p.locator(".concertReport");
  await expect(report.locator(".flowReport")).toContainText("Первое попадание");
  await expect(report.locator(".wholeWeek")).not.toContainText("0 из 0");
  await report.locator(".flowReport").evaluate(el=>el.scrollIntoView({block:"center"}));await photo(p,engine+"-return");
  await report.getByRole("button",{name:/Играть дальше · такт/}).click();
  await expect(p.locator(".stagePlay")).toContainText("играть дальше");
  await p.evaluate(()=>window.dispatchEvent(new Event("unplug")));
  await expect(card.locator(".partVerdict")).toContainText("MIDI отключено");
  console.log(engine,"MIDI · joint, four bars, separate full recital, recovery and unplug OK");
}
await verify([[run,1280,800]]);
