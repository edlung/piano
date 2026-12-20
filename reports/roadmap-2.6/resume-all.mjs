// Each exercise crosses midnight in an offline guest. Include the no-seam example.
import {expect} from "@playwright/test";
import {EXAMPLES} from "../../apps/web/src/examples.js";
import {click,open,close,verify} from "../roadmap-2.2/browser.mjs";

const counts=new Map();
const probes=["scale-c","jacques","ode","twinkle","elise","clair"].map(id=>[async(p,engine)=>{
  const data=EXAMPLES.find(e=>e.id===id).createMidi();
  const today=day=>p.clock.setFixedTime(new Date(Date.UTC(2026,11,20+day,12,0)));
  await today(0);
  await p.locator("#midiFile").setInputFiles({name:id+".mid",mimeType:"audio/midi",buffer:Buffer.from(data)});
  await expect(p.locator("#title")).toHaveText(id);
  await p.context().setOffline(true);
  await open(p);
  await p.locator(".concertItem input[type=number]").fill("100");
  await p.locator(".concertItem input[type=checkbox]").first().uncheck();
  await click(p,"Добавить текущую пьесу в программу");
  await p.locator(".keyboardJourney > summary").click();
  const route=p.locator(".sectionRoute"),speed=route.locator("input[type=number]");
  await speed.fill("60");await speed.press("Tab");
  await expect(speed).toHaveValue("60");
  const links=route.locator(".joinList button");
  const labels=await links.allTextContents();
  const stage=p.locator(".stagePlay");
  for(const [index,label] of labels.entries()){
    const fold=route.locator(".joinList");
    if(!await fold.evaluate(el=>el.open))await fold.locator("summary").click();
    await links.nth(index).click();
    await expect(stage).toContainText(label+" · стык");
    // Alternate manual stop and closing the entire panel mid-countdown.
    if(index%2===0){
      await click(p,"Остановить исполнение");
      await expect(route.locator(".partVerdict")).toContainText("Место сохранено");
    }
    await close(p);
    await today(index+1);await p.reload();await expect(p.locator("#title")).toHaveText(id);
    await p.locator("#home").click();
    const task=p.locator(".dayTask").first();
    await expect(task).toContainText("Продолжить переход");
    await expect(task).toContainText("60 %");
    await task.locator(".dayStart").first().click();
    await expect(stage).toContainText(label+" · стык");
    await expect(stage.locator(".stageNotes")).toHaveText("Наизусть");
    await click(p,"Остановить исполнение");
    await expect(speed).toHaveValue("60");
    await expect(route).toContainText("Разобрано по частям · 0 из");
    await expect(p.locator(".concertReport")).toHaveCount(0);
  }
  counts.set(engine,(counts.get(engine)??0)+labels.length);
  console.log(engine,id,labels.length,"resume and no credit OK");
},390,844]);
await verify(probes);
for(const n of counts.values())expect(n).toBe(25);
console.log("Both engines · 25/25 offline stops and day changes");
