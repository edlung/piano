// 2.4 acceptance. Two disposable guest profiles and synthetic scores.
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
  await expect(day).toHaveText("Сыграть такты 1–3");await expect(day).toBeInViewport({ratio:.99});
  await expect(p.locator(".dayTask")).toContainText("Luna");
  await shot("other");
  await day.click();
  await expect(p.locator(".stageNotes")).toContainText("Наизусть");
  await perform(p,[2,2,2]);
  await expect(card).toContainText("Самостоятельно",{timeout:10500});
  await expect(button(p,"Сыграть Luna целиком")).toBeVisible();
  await card.scrollIntoViewIfNeeded();await shot("next");
  console.log(browser,"day 1",await report.innerText());
  await date(29,"01");await close(p);await p.reload();
  await expect(p.locator("#title")).toHaveText("Sol");
  await open(p);
  await expect(report).toContainText("Срок прошёл");await click(p,"Сыграть Luna целиком");await perform(p,[2,2,2]);
  await expect(report).toContainText("Нужные ноты 6 из 6",{timeout:13000});
  await report.scrollIntoViewIfNeeded();await shot("late");
  await expect(report).toContainText("Сыграно позже");console.log(browser,"day 9 OK");
}

await verify([[lesson,390,844]]);
