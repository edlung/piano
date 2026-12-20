// Check completed, failed and interrupted practice on 2.7. Generated MIDI in disposable guest profiles only.
import {expect} from "@playwright/test";
import {add,click,close,perform,photo,verify} from "../roadmap-2.2/browser.mjs";

const day=(p,n)=>p.clock.setFixedTime(new Date("2026-12-"+n+"T12:00Z"));
async function lesson(p,engine,counts,label){
  await day(p,20);
  await add(p,"Luna",72,3,false);
  await p.context().setOffline(true);
  await p.locator(".keyboardJourney > summary").first().click();
  await p.locator(".chainRoute summary").click();
  await click(p,"Играть дальше");
  const hint=p.locator(".stagePlay .stageNotes");
  await expect(hint).toHaveText("Вход в такте 2");
  if(label==="shortcut")await photo(p,engine+"-manual");
  await perform(p,counts);
  const result=p.locator(".partVerdict");
  await expect(result).toBeVisible({timeout:15000});
  await expect(result).toContainText("Совпало "+counts.reduce((a,b)=>a+b,0)+" из 6 · лишних 0");
  console.log(engine,label,await result.innerText());
  await result.scrollIntoViewIfNeeded();
  const actions=await p.locator(".sectionRoute").evaluate(panel=>{
    const all=[...panel.querySelectorAll("button")].filter(b=>!b.disabled&&!b.closest("details:not([open])")&&b.getClientRects().length);
    return {buttons:all.length,primary:all.filter(b=>b.classList.contains("primaryButton")).map(b=>b.innerText),
      inVerdict:all.filter(b=>b.closest(".partVerdict")).map(b=>b.innerText)};
  });
  expect(actions.primary).toHaveLength(1);
  console.log(engine,label,JSON.stringify(actions));
  await photo(p,engine+"-"+label);
  if(label==="shortcut"){
    await click(p,"Играть дальше · такт 2");
    const stage=p.locator(".stagePlay");
    await expect(stage.locator(".stageNotes")).toHaveText("Вход в такте 2");
    console.log(engine,"prompt at count-in",await stage.locator(".stageNotes").innerText());
    await photo(p,engine+"-cue");
    await click(p,"Остановить исполнение");
    await expect(result).toBeVisible();
    return;
  }
  await close(p);
  await day(p,21);
  await p.reload();
  await expect(p.locator("#title")).toHaveText("Luna");
  await p.locator("#home").click();
  const task=p.locator(".dayTask").first();
  await expect(task).toContainText("100 %");
  await expect(task).toContainText("Luna");
  console.log(engine,label,"initial action",await task.locator(".dayStart").first().innerText());
  await expect(task.locator(".dayStart").first()).toHaveText(label==="clean"?"Вернуться к фразе":"Повторить вход · такт 2");
  console.log(engine,label,"tomorrow",await task.innerText());
  await photo(p,engine+"-"+label+"-day");
}
const clean=(p,engine)=>lesson(p,engine,[2,2,2],"clean");
const missed=(p,engine)=>lesson(p,engine,[2,0,2],"missed");
const shortcut=(p,engine)=>lesson(p,engine,[2,0,2],"shortcut");
await verify([clean,missed,shortcut].map(fn=>[fn,390,844]));
