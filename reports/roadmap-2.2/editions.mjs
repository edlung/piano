import {expect} from "@playwright/test";
import {panel,button,click,close,add,open,perform,verify} from "./browser.mjs";

async function conflict(p,b){
  await add(p,"Luna",72,3);await close(p);
  await add(p,"Luna",69,2);
  await click(p,"Начать прогон");await perform(p,[2,1,2]);
  await click(p,"Продолжить прогон");await perform(p,[2,2]);
  const box=p.locator(".concertReport");
  await expect(box).toContainText("Нота · C5");
  await click(p,"Сыграть такты 1–2");await expect(p.locator(".stageNotes")).toContainText("C5");
  await click(p,"Остановить исполнение");
  await expect(box).toContainText("Нота · C5");
  await close(p);await p.locator("#home").click();
  await click(p,"Запись");await click(p,"Сделать версию для пианино");await expect(p.locator(".firstPhrase")).toBeVisible();
  await click(p,"Звучание");await panel(p).getByRole("combobox",{name:"Стартовый темп"}).selectOption("12");
  await p.locator(".concertGoal summary").click();await p.locator(".concertGoal select").first().selectOption("reading");
  await click(p,"Сохранить цель");await close(p);await open(p);
  await click(p,"Выше · Luna");await expect(p.locator(".concertItem").first()).toBeVisible();
  await click(p,"Начать прогон");await perform(p,[1,2]);
  await click(p,"Продолжить прогон");await click(p,"Остановить исполнение");
  await expect(box).toContainText("Сыграно частично");
  const action=button(p,"Сыграть такт 1");
  if(!await action.isVisible())await box.locator("summary").first().click();
  if(!await action.isVisible())await box.getByRole("button",{name:/№ 1 · такт 1/}).click();
  await action.click();await expect(p.locator(".stagePlay")).toHaveCount(0);
  await click(p,"Сыграть закреплённую редакцию");await expect(p.locator(".stageNotes")).toContainText("A4");
  await click(p,"Остановить исполнение");await expect(box).toBeFocused();
  console.log(b,"two identical titles, different pitches, changed edition and pinned score OK");
}

await verify([[conflict,390,844]]);
