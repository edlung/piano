// Real 2.3 static UI, MIDI derived from the six built-in examples. No account.
import {expect} from "@playwright/test";
import {EXAMPLES} from "../../apps/web/src/examples.js";
import {parseMidi} from "../../apps/web/src/midi.js";
import {createTimeMap} from "../../apps/web/src/musical-time.js";
import {pitchName} from "../../apps/web/src/piano-utils.js";
import {button,click,close,open,photo,verify} from "../roadmap-2.2/browser.mjs";

async function examples(p,engine){
  for(const example of EXAMPLES){
    const data=example.createMidi();
    const song=parseMidi(data.buffer.slice(data.byteOffset,data.byteOffset+data.byteLength));
    const map=createTimeMap(song);
    const name=example.id;
    await p.locator("#midiFile").setInputFiles({name:name+".mid",mimeType:"audio/midi",buffer:Buffer.from(data)});
    await expect(p.locator("#title")).toHaveText(name);
    await open(p);
    await p.locator(".concertItem input[type=number]").fill("100");
    await p.locator(".concertItem input[type=checkbox]").uncheck();
    await click(p,"Добавить текущую пьесу в программу");
    const start=button(p,"Начать прогон");
    if(!["twinkle","ode"].includes(name)){
      await expect(start).toBeDisabled();
      const choice=p.locator(".keyChoice").getByRole("button",{name:/без зачёта|Разобрать/}).first();
      await choice.click();
      await expect(p.locator(".stagePlay")).toContainText("без оценки");
      await click(p,"Остановить исполнение");
      console.log(engine,name,"short practice OK");
    }else{
      await expect(start).toBeEnabled();
      await start.click();
      await expect(p.locator(".stageNotes")).toHaveText("Наизусть");
      const events=song.notes.map(n=>[pitchName(n.pitch),Math.round(map.beatToSeconds(n.startBeat)*1000)]);
      await p.locator(".stageKeys").evaluate((root,notes)=>{
        const label=document.querySelector(".stagePlay strong");
        const observer=new MutationObserver(()=>{
          if(!label.textContent.includes("Такт 1"))return;
          observer.disconnect();
          for(const [key,time] of notes)setTimeout(()=>root.querySelector('[aria-label="'+key+'"]').click(),time);
        });
        observer.observe(label,{childList:true});
      },events);
      await photo(p,engine+"-"+name);
      const report=p.locator(".concertReport");
      const n=song.notes.length;
      await expect(report).toContainText("Нужные ноты "+n+" из "+n+" · лишних 0",{timeout:44000});
      await report.locator(".reviewBreakdown summary").first().click();
      await click(p,"Моё исполнение");
      await expect(button(p,"Моё исполнение")).toHaveAttribute("aria-pressed","true");
      await click(p,"Образец");
      await expect(button(p,"Моё исполнение")).toHaveAttribute("aria-pressed","false");
      await expect(button(p,"Образец")).toHaveAttribute("aria-pressed","true");
      console.log(engine,name,n,"notes, playback comparison OK");
    }
    await click(p,"Убрать · "+name);
    await expect(button(p,"Убрать · "+name)).toHaveCount(0);
    await close(p);
  }
}
await verify([[examples,390,844]]);
