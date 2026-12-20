import {expect} from "@playwright/test";
import {panel,button,click,add,perform,photo,verify} from "./browser.mjs";

async function classic(p,b){
  await add(p,"Luna",72,3,true,true);
  await click(p,"Начать прогон");await perform(p,[2,1,2]);
  await expect(p.locator(".repairChoice")).toContainText("Нота · C5",{timeout:12000});
  await expect(button(p,"Сыграть такты 1–2")).toBeInViewport({ratio:.98});
  await photo(p,b+"-classic");
  await p.evaluate(()=>{
    const original=IDBObjectStore.prototype.put;
    IDBObjectStore.prototype.put=function(...args){
      if(this.transaction.db.name==="piano-concert-21"){
        IDBObjectStore.prototype.put=original;
        throw new DOMException("Full","QuotaExceededError");
      }
      return original.apply(this,args);
    };
  });
  await click(p,"Отложить");await expect(panel(p)).toContainText("Не удалось сохранить программу");
  await click(p,"Повторить сохранение");
  await expect(p.locator(".repairChoice")).toContainText("Следующая проверка");
  await expect(p.locator(".concertReport")).toContainText("Все прогоны · 1");
  await click(p,"Начать прогон");await click(p,"Остановить исполнение");
  await expect(p.locator(".concertReport")).toContainText("Все прогоны · 2");
  console.log(b,"classic retry after storage failure OK");
}

await verify([[classic,320,568]],true);
