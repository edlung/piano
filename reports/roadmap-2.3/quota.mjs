import {expect} from "@playwright/test";
import {add,button,click,close,open,perform,verify} from "../roadmap-2.2/browser.mjs";

// Check the failure *before* disclosure. Stopping the countdown or closing
// a review cannot turn the assisted recall back into an independent answer.
async function storage(p,engine){
  await add(p,"Etude",72,3,false);
  await p.context().setOffline(true);
  await click(p,"Начать прогон");await perform(p,[2,1,2]);
  const card=p.locator(".repairChoice");
  await expect(card).toContainText("Показать ноту",{timeout:12000});
  await p.evaluate(()=>{
    const put=IDBObjectStore.prototype.put;
    IDBObjectStore.prototype.put=function(...args){
      if(this.transaction.db.name==="piano-concert-21"){
        IDBObjectStore.prototype.put=put;
        throw new DOMException("Full","QuotaExceededError");
      }
      return put.apply(this,args);
    };
  });
  await click(p,"Показать ноту");
  await expect(card).toContainText("Подсказка не сохранена");
  await expect(card).not.toContainText("Нота · C5");
  await expect(button(p,"Сыграть такты 1–2")).toBeDisabled();
  await click(p,"Повторить сохранение");
  await expect(card).toContainText("Нота · C5");
  await expect(card).toContainText("С подсказкой");
  await click(p,"Сыграть такты 1–2");
  await click(p,"Остановить исполнение");
  await expect(card).toContainText("С подсказкой");
  await close(p);await p.reload();await expect(p.locator("#title")).toHaveText("Etude");
  await open(p);await expect(card).toContainText("С подсказкой");
  console.log(engine,"no disclosure on quota failure, retry, stop and offline reload OK");
}
await verify([[storage,390,844]]);
