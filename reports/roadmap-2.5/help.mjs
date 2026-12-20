// Same edition, same bar and tempo in two different programmes. Guest, local files only.
import {expect} from "@playwright/test";
import {add,button,click,perform,photo,verify} from "../roadmap-2.2/browser.mjs";

async function cross(p,engine){
  const at=(day,min)=>p.clock.setFixedTime(new Date("2026-12-"+day+"T12:0"+min+":00Z"));
  const fold=p.locator(".concertBody > .programList > summary").first();
  const report=p.locator(".concertReport"),card=p.locator(".repairChoice");
  const details=p.locator(".reviewBreakdown summary").first();
  const compare=p.locator(".clipCompare").first();
  await at(20,1);
  await add(p,"Luna",72,3,false);
  await p.context().setOffline(true);
  await click(p,"Начать прогон");await perform(p,[2,2,2]);
  await expect(details).toBeVisible({timeout:13000});await details.click();
  await compare.locator("select").first().selectOption("1");
  await click(p,"Сохранить «до»");await expect(compare).toContainText("Фрагмент сохранён");
  await fold.click();await click(p,"Новая программа");
  await expect(button(p,"Убрать · Luna")).toHaveCount(0);
  await p.locator(".concertItem input[type=number]").fill("100");
  await p.locator(".concertItem input[type=checkbox]").uncheck();
  await click(p,"Добавить текущую пьесу в программу");
  await expect(button(p,"Убрать · Luna")).toBeVisible();
  for(const [min,name,counts,speed,label] of [
    [2,"Начать прогон",[2,1,2],100,"Пропуск"],
    [3,"Сыграть такты 1–2",[2,2],80,"1 из 2"],
    [4,"Сыграть такты 1–2",[2,2],80,"В контексте"],
    [5,"Сыграть такты 1–3",[2,2,2],100,"2026-12-21"]
  ]){
    await at(20,min);await click(p,name);await perform(p,counts,speed);
    await expect(card).toContainText(label,{timeout:13000});
  }
  await at(21,1);await fold.click();
  await p.locator(".concertBody").getByRole("button",{name:/Моя программа · Luna/}).click();
  await expect(report).toContainText("Ещё есть время");
  await details.click();await expect(button(p,"До отработки")).toBeVisible();
  console.log(engine,"warning before listening",await report.locator(".reviewNeedsHelp").allInnerTexts());
  if(process.argv.includes("--25"))await expect(report).toContainText("будет учтено как подсказка");
  await click(p,"До отработки");
  await expect(button(p,"До отработки")).toHaveAttribute("aria-pressed","true");
  await compare.scrollIntoViewIfNeeded();await photo(p,engine+"-listen");
  await expect(button(p,"До отработки")).toHaveAttribute("aria-pressed","false",{timeout:8000});
  await details.click();await at(21,2);
  await click(p,"Сыграть Luna целиком");await perform(p,[2,2,2]);
  const recap=report.locator(".wholeWeek");
  await expect(recap).toContainText("Проверено в срок · 1 из 1",{timeout:12000});
  await recap.scrollIntoViewIfNeeded();await photo(p,engine+"-outcome");
  if(process.argv.includes("--25")){
    await expect(recap).toContainText("Самостоятельно наизусть · 0 из 1");
    await expect(recap).toContainText("С подсказкой");
  }
  console.log(engine,"after listening",await recap.innerText());
}
await verify([[cross,390,844]]);
