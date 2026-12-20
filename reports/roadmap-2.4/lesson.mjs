// Diagnostic on the 2.3.0 build. Two disposable guest profiles and synthetic scores.
import {expect} from "@playwright/test";
import {add,button,click,close,open,perform,photo,verify} from "../roadmap-2.2/browser.mjs";

async function lesson(p,browser){
  const date=(day,minute)=>p.clock.setFixedTime(new Date("2026-12-"+day+"T12:"+minute+":00Z"));
  const shot=label=>photo(p,browser+"-"+label);
  const report=p.locator(".concertReport"),card=p.locator(".repairChoice");
  const launch=async(name,counts,tempo,label)=>{
    await click(p,name);
    await perform(p,counts,tempo);
    await expect(card).toContainText(label,{timeout:14000});
  };
  await date(20,"01");
  await add(p,"Luna",72,3,false);
  await p.context().setOffline(true);
  await launch("Начать прогон",[2,1,2],100,"Пропуск");
  const breakdown=report.locator(".reviewBreakdown summary").first();
  await breakdown.click();
  const replay=button(p,"Моё исполнение");
  await expect(replay).toBeVisible();
  await report.scrollIntoViewIfNeeded();await shot("compare");
  await close(p);await open(p);
  await breakdown.click();
  console.log(browser,"replay after reopening",await replay.count(),await report.locator(".reviewBreakdown").innerText());
  await date(20,"02");await launch("Сыграть такты 1–2",[2,2],80,"1 из 2");
  await date(20,"03");await launch("Сыграть такты 1–2",[2,2],80,"В контексте");
  await date(20,"04");await launch("Сыграть такты 1–3",[2,2,2],100,"2026-12-21");
  const fold=p.locator(".concertBody > .programList > summary").first();
  await fold.click();await click(p,"Новая программа");
  await expect(button(p,"Убрать · Luna")).toHaveCount(0);
  await close(p);
  await add(p,"Sol",69,1);
  await date(21,"01");await close(p);await p.reload();
  await expect(p.locator("#title")).toHaveText("Sol");
  await p.locator("#home").click();
  const day=p.locator(".dayStart").first();
  await expect(day).toBeVisible();
  console.log(browser,"day",await day.innerText(),"Luna visible",await p.locator(".studioDialog").innerText().then(s=>s.includes("Luna")));
  await shot("other");
  await click(p,"Репертуар");
  await p.locator(".concert21 summary").first().click();
  await fold.click();
  await click(p,"Моя программа · Luna · 100 %");
  await expect(card).toContainText("Проверка без помощи");
  await card.scrollIntoViewIfNeeded();await shot("due");
  await launch("Сыграть такты 1–3",[2,2,2],100,"Самостоятельно");
  await card.scrollIntoViewIfNeeded();await shot("next");
  console.log(browser,"day 1",await report.innerText());
  await date(29,"01");await close(p);await p.reload();
  await expect(p.locator("#title")).toHaveText("Sol");
  await open(p);
  await click(p,"Начать прогон");await perform(p,[2,2,2]);
  await expect(report).toContainText("Нужные ноты 6 из 6",{timeout:13000});
  await report.scrollIntoViewIfNeeded();await shot("late");
  console.log(browser,"day 9",await report.innerText());
}

await verify([[lesson,390,844]]);
