import {expect} from "@playwright/test";
import {add,button,click,close,open,perform,photo,verify} from "../roadmap-2.2/browser.mjs";

async function pairs(p,engine){
  await add(p,"Luna",72,3,true);
  await p.context().setOffline(true);
  const details=p.locator(".reviewBreakdown summary").first();
  const panel=p.locator(".clipCompare").first();
  for(const [label,counts] of [["до",[2,1,2]],["после",[2,2,2]]]){
    await click(p,"Начать прогон");await perform(p,counts);
    await expect(details).toBeVisible({timeout:11000});await details.click();
    await panel.locator("select").first().selectOption("1");
    await panel.getByLabel("Подпись дубля").fill("Дубль "+label);
    await click(p,"Сохранить «"+label+"»");
    await expect(panel).toContainText("Дубль "+label);
  }
  await close(p);await p.reload();await expect(p.locator("#title")).toHaveText("Luna");
  await open(p);await details.click();
  await expect(panel).toContainText("Дубль до");await expect(panel).toContainText("Дубль после");
  await panel.locator("select").last().selectOption("0.6");
  await click(p,"До отработки");await expect(button(p,"До отработки")).toHaveAttribute("aria-pressed","true");
  await click(p,"После отработки");await expect(button(p,"До отработки")).toHaveAttribute("aria-pressed","false");
  await expect(button(p,"После отработки")).toHaveAttribute("aria-pressed","true");
  await panel.scrollIntoViewIfNeeded();await photo(p,engine+"-compare");
  await click(p,"Удалить сравнение");await expect(panel).toContainText("Сравнение удалено");
  await close(p);await p.reload();await expect(p.locator("#title")).toHaveText("Luna");
  await open(p);await details.click();await expect(button(p,"До отработки")).toHaveCount(0);
  console.log(engine,"before/after offline save, switch, slow, delete OK");
}
await verify([[pairs,390,844]]);
