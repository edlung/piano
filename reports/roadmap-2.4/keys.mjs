import {expect} from "@playwright/test";
import {EXAMPLES} from "../../apps/web/src/examples.js";
import {parseMidi} from "../../apps/web/src/midi.js";
import {createTimeMap} from "../../apps/web/src/musical-time.js";
import {pitchName} from "../../apps/web/src/piano-utils.js";
import {sections} from "../../apps/web/src/studio/keyboard-route.js";
import {button,click,close,open,photo,verify} from "../roadmap-2.2/browser.mjs";

async function play(p,browser){
  if(process.env.ENGINE&&browser!==process.env.ENGINE)return;
  let total=0;
  const names=["scale-c","jacques","elise","twinkle","ode","clair"];
  for(const id of names){
    const data=EXAMPLES.find(e=>e.id===id).createMidi();
    const song=parseMidi(data.buffer.slice(data.byteOffset,data.byteOffset+data.byteLength));
    const map=createTimeMap(song);
    for(const note of song.notes)note.hand=note.trackRole==="bass"?"left":"right";
    const route=sections(song);
    await p.locator("#midiFile").setInputFiles({name:id+".mid",mimeType:"audio/midi",buffer:Buffer.from(data)});
    await expect(p.locator("#title")).toHaveText(id);
    await open(p);
    await p.locator(".concertItem input[type=number]").fill("100");
    await p.locator(".concertItem input[type=checkbox]").uncheck();
    await click(p,"Добавить текущую пьесу в программу");
    await p.locator(".keyboardJourney summary").click();
    const panel=p.locator(".sectionRoute");
    await expect(panel.locator("option")).toHaveCount(route.length);
    for(const [i,part] of route.entries()){
      if(id==="scale-c"&&i===1){
        await close(p);await p.reload();await expect(p.locator("#title")).toHaveText(id);
        await open(p);await p.locator(".keyboardJourney summary").click();
      }
      await expect(panel.locator(":scope > label select")).toHaveValue(String(i));
      if(id==="elise"&&i===1){await panel.scrollIntoViewIfNeeded();await photo(p,browser+"-parts");}
      const times=part.notes.map(n=>[pitchName(n.pitch),1000*(map.beatToSeconds(n.startBeat)-map.beatToSeconds(map.beatAtBar(part.first)))]);
      await click(p,"Продолжить с такта "+(part.first+1));
      await expect(p.locator(".stageNotes")).toHaveText("Наизусть");
      await p.locator(".stageKeys").evaluate((root,notes)=>{
        const label=document.querySelector(".stagePlay strong");
        const observer=new MutationObserver(()=>{
          if(!label.textContent.includes("Такт "))return;
          observer.disconnect();
          for(const [key,ms] of notes)setTimeout(()=>root.querySelector('[aria-label="'+key+'"]').click(),ms);
        });
        observer.observe(label,{childList:true});
      },times);
      await expect(panel.locator("strong")).toBeVisible({timeout:60000});
      console.log(browser,id,i,part.hand,await panel.locator(":scope > label select").inputValue(),await panel.locator("strong").innerText());
      await expect(panel.locator("strong")).toContainText((i+1)+" из "+route.length,{timeout:1500});
      total+=times.length;
    }
    await expect(p.locator(".concertReport")).toHaveCount(0);
    await click(p,"Убрать · "+id);await expect(button(p,"Убрать · "+id)).toHaveCount(0);await close(p);
  }
  expect(total).toBe(603);
  console.log(browser,"603 notes, no full credit, resume OK");
}
await verify([[play,390,844]]);
