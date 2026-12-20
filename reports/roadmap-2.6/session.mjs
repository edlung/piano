// Acceptance on 2.6. Local test music, disposable offline browser profiles.
import {expect} from "@playwright/test";
import {EXAMPLES} from "../../apps/web/src/examples.js";
import {add,button,click,open,close,perform,photo,verify} from "../roadmap-2.2/browser.mjs";

const day=(p,n)=>p.clock.setFixedTime(new Date("2026-12-"+n+"T12:00:00Z"));
const parts=p=>p.locator(".keyboardJourney > summary").first().click();

async function resume(p,engine){
  await day(p,20);
  const bytes=EXAMPLES.find(e=>e.id==="scale-c").createMidi();
  await p.locator("#midiFile").setInputFiles({name:"Гамма.mid",mimeType:"audio/midi",buffer:Buffer.from(bytes)});
  await expect(p.locator("#title")).toHaveText("Гамма");
  await p.context().setOffline(true);
  await open(p);
  await p.locator(".concertItem input[type=number]").fill("100");
  await p.locator(".concertItem input[type=checkbox]").uncheck();
  await click(p,"Добавить текущую пьесу в программу");
  await parts(p);
  const speed=p.locator(".sectionRoute input[type=number]");
  await speed.fill("60");await speed.press("Tab");
  await expect(speed).toHaveValue("60");
  await p.locator(".joinList summary").click();
  const link=p.locator(".joinList button").last();
  console.log(engine,"selected",await link.innerText());
  await link.click();
  const stage=p.locator(".stagePlay");
  await expect(stage).toContainText("стык");
  await expect(stage.locator("strong")).toContainText("Такт 3");
  console.log(engine,"started",await stage.locator("small").first().innerText());
  await photo(p,engine+"-join");
  await click(p,"Остановить исполнение");
  await expect(p.locator(".partVerdict")).toBeVisible();
  console.log(engine,"stopped",await p.locator(".partVerdict").innerText());
  await photo(p,engine+"-stop");
  await close(p);await day(p,21);await p.reload();
  await expect(p.locator("#title")).toHaveText("Гамма");
  await p.locator("#home").click();
  const task=p.locator(".dayTask").first();
  await expect(task).toContainText("60 %");
  console.log(engine,"next day",await task.innerText());
  await photo(p,engine+"-resume");
  await task.locator(".dayStart").first().click();
  await expect(stage).toBeVisible();
  await expect(stage).toContainText("Такты 3–4 · Правая · стык");
  await expect(stage.locator(".stageNotes")).toHaveText("Наизусть");
  console.log(engine,"reopened",await stage.locator("small").first().innerText());
  await click(p,"Остановить исполнение");
}

async function renewal(p,engine){
  await day(p,20);await add(p,"Luna",72,3,false);
  await p.context().setOffline(true);
  await parts(p);
  const week=p.locator(".wholeWeek");
  const train=async label=>{
    await click(p,label);await perform(p,[2,2,2]);
    await expect(p.locator(".sectionRoute")).toContainText("На 100 % · 1 из 1",{timeout:15000});
    await expect(week).toBeVisible();
  };
  await train("Продолжить с такта 1");
  console.log(engine,"first",await week.innerText());
  await day(p,28);await close(p);await p.reload();await expect(p.locator("#title")).toHaveText("Luna");
  await open(p);await parts(p);
  await train("Повторить с такта 1");
  await expect(p.locator(".sectionRoute")).toContainText("В другой день · 1 из 1");
  await week.scrollIntoViewIfNeeded();
  console.log(engine,"retrained",await week.innerText());
  await photo(p,engine+"-retrain");
  await day(p,29);
  await click(p,"Сыграть пьесу целиком");await perform(p,[2,2,2]);
  await expect(p.locator(".concertReport")).toContainText("Полное исполнение",{timeout:15000});
  await week.scrollIntoViewIfNeeded();
  await expect(week).toContainText("Проверено в срок · 3 из 3");
  await expect(week).toContainText("Предыдущие проверки · 0 из 3");
  console.log(engine,"next full",await week.innerText());
  await photo(p,engine+"-renew");
}
async function other(p,engine){
  await day(p,20);await add(p,"Luna",72,3,false);
  await p.context().setOffline(true);
  await parts(p);
  await click(p,"Продолжить с такта 1");await perform(p,[2,2,2]);
  await expect(p.locator(".sectionRoute")).toContainText("На 100 % · 1 из 1",{timeout:15000});
  await expect(p.locator(".wholeWeek")).toContainText("Проверено в срок · 0 из 3");
  await p.locator(".concertBody > .programList > summary").first().click();
  await click(p,"Новая программа");
  await expect(button(p,"Убрать · Luna")).toHaveCount(0);
  await p.locator(".concertItem input[type=number]").fill("100");
  await p.locator(".concertItem input[type=checkbox]").uncheck();
  await click(p,"Добавить текущую пьесу в программу");
  await expect(button(p,"Убрать · Luna")).toBeVisible();
  await day(p,21);await click(p,"Начать прогон");await perform(p,[2,2,2]);
  const week=p.locator(".wholeWeek");
  await expect(week).toContainText("Проверено в срок · 3 из 3",{timeout:15000});
  await week.scrollIntoViewIfNeeded();await photo(p,engine+"-checked");
  console.log(engine,"other programme",await week.innerText());
  await close(p);await p.reload();await expect(p.locator("#title")).toHaveText("Luna");
  await p.locator("#home").click();
  const task=p.locator(".dayTask").first();
  await expect(task).toBeVisible();
  await expect(task).toContainText("Luna");
  // The first card can be the placeholder before local programmes finish loading.
  console.log(engine,"first paint",await task.locator(".dayStart").first().innerText());
  await p.waitForTimeout(1500);
  await expect(task).not.toContainText("Сыграть Luna целиком");
  console.log(engine,"after check",await task.innerText());
  await photo(p,engine+"-again");
}
const cases={resume,renewal,other};
const probes=process.argv[2]?[cases[process.argv[2]]]:Object.values(cases);
await verify(probes.map(probe=>[probe,390,844]));
