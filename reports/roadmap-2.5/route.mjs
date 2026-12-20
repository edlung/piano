// Reproduce resuming a phone exercise in 2.4 with a fresh, offline guest.
import {expect} from "@playwright/test";
import {EXAMPLES} from "../../apps/web/src/examples.js";
import {parseMidi} from "../../apps/web/src/midi.js";
import {createTimeMap} from "../../apps/web/src/musical-time.js";
import {pitchName} from "../../apps/web/src/piano-utils.js";
import {sections} from "../../apps/web/src/studio/keyboard-route.js";
import {button,click,close,open,photo,verify} from "../roadmap-2.2/browser.mjs";

async function route(p,engine){
  const data=EXAMPLES.find(e=>e.id==="scale-c").createMidi();
  const song=parseMidi(data.buffer.slice(data.byteOffset,data.byteOffset+data.byteLength));
  const map=createTimeMap(song);
  for(const note of song.notes)note.hand=note.trackRole==="bass"?"left":"right";
  const parts=sections(song);
  await p.clock.setFixedTime(new Date("2026-12-20T12:00:00Z"));
  await p.locator("#midiFile").setInputFiles({name:"Гамма.mid",mimeType:"audio/midi",buffer:Buffer.from(data)});
  await expect(p.locator("#title")).toHaveText("Гамма");
  await p.context().setOffline(true);
  await open(p);
  await p.locator(".concertItem input[type=number]").fill("100");
  await p.locator(".concertItem input[type=checkbox]").uncheck();
  await click(p,"Добавить текущую пьесу в программу");
  const fold=p.locator(".keyboardJourney summary"), panel=p.locator(".sectionRoute");
  await fold.click();
  await expect(panel.locator("option")).toHaveCount(parts.length);
  const speed=panel.locator("input[type=number]");
  await speed.fill("60");await speed.press("Tab");
  const show=async name=>{
    await panel.scrollIntoViewIfNeeded();
    await photo(p,engine+"-"+name);
    console.log(engine,name,await panel.locator("strong").innerText(),await speed.inputValue(),
      await panel.locator("option:checked").innerText(),await panel.locator("button").allInnerTexts());
  };
  async function play(part,times){
    await click(p,"Продолжить с такта "+(part.first+1));
    await p.locator(".stageKeys").evaluate((root,notes)=>{
      const label=document.querySelector(".stagePlay strong");
      const observer=new MutationObserver(()=>{
        if(!label.textContent.includes("Такт "))return;
        observer.disconnect();
        for(const [key,ms] of notes)setTimeout(()=>root.querySelector('[aria-label="'+key+'"]').click(),ms);
      });
      observer.observe(label,{childList:true});
    },times);
    await expect(panel.locator("strong")).toBeVisible({timeout:40000});
  }
  for(const [i,part] of parts.entries()){
    await expect(panel.locator("select")).toHaveValue(String(i));
    await expect(speed).toHaveValue("60");
    const t0=map.beatToSeconds(map.beatAtBar(part.first));
    const times=part.notes.map(n=>[pitchName(n.pitch),1000*(map.beatToSeconds(n.startBeat)-t0)/.60]);
    if(!i){
      const late=times.map(([pitch,t],n)=>[pitch,t+(n===2?180:0)]);
      await play(part,late);
      await show("late");
      console.log(engine,"late",await p.locator(".keyboardJourney small[role=status]").innerText());
    }
    await play(part,times);
    await show("part"+(i+1));
    if(i===0){
      await close(p);
      await p.clock.setFixedTime(new Date("2026-12-21T12:00:00Z"));
      await p.reload();await expect(p.locator("#title")).toHaveText("Гамма");
      await p.locator("#home").click();
      await expect(p.locator(".dayStart").first()).toBeVisible();
      await photo(p,engine+"-day");
      console.log(engine,"day",await p.locator(".dayTask").first().innerText());
      await click(p,"Репертуар");
      await p.locator(".concert21 summary").first().click();await fold.click();
      await show("resume");
    }
  }
  await speed.fill("100");await speed.press("Tab");
  await close(p);await p.reload();await expect(p.locator("#title")).toHaveText("Гамма");
  await open(p);await fold.click();await expect(speed).toHaveValue("100");
  await show("target");
  console.log(engine,"whole enabled",await button(p,"Начать прогон").isEnabled(),"reports",await p.locator(".concertReport").count());
}
await verify([[route,390,844]]);
