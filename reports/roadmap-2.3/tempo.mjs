import {expect} from "@playwright/test";
import {add,button,click,close,open,perform,photo,verify} from "../roadmap-2.2/browser.mjs";

async function tempo(p,engine){
  await add(p,"Etude",72,3);
  await p.context().setOffline(true);
  const card=p.locator(".repairChoice");
  const run=async(start,counts,speed,label)=>{
    await click(p,start);
    await perform(p,counts,speed);
    await expect(card).toContainText(label,{timeout:12500});
  };
  const short="Сыграть такты 1–2",full="Сыграть такты 1–3";
  await run("Начать прогон",[2,1,2],100,"Пропуск");
  await run(short,[2,2],80,"1 из 2");
  await run(short,[2,2],80,"В контексте");
  await run(full,[2,1,2],100,"Тренировка без зачёта · темп 80 %");
  await card.scrollIntoViewIfNeeded();await photo(p,engine+"-tempo");
  await run("Дуэт · играю правой",[1,1,1],80,"Тренировка без зачёта · темп 80 %");
  await expect(card).not.toContainText("Следующая проверка");
  await click(p,"Закрепить темп");
  await expect(button(p,"Повышать после успеха")).toBeVisible();
  await run(full,[2,2,2],80,"Тренировка без зачёта · темп 80 %");
  await click(p,"Повышать после успеха");
  await expect(button(p,"Закрепить темп")).toBeVisible();
  await run(full,[2,2,2],80,"Тренировка без зачёта · темп 85 %");
  await close(p);await p.reload();await expect(p.locator("#title")).toHaveText("Etude");
  await open(p);await expect(card).toContainText("Тренировка без зачёта · темп 85 %");
  await click(p,"90 %");
  await expect(card).toContainText("темп 90 %");
  await click(p,"Сразу проверить в темпе пьесы");
  await expect(p.locator(".stageNotes")).toHaveText("Наизусть");
  await perform(p,[2,2,2]);
  await expect(card).toContainText("Следующая проверка",{timeout:12000});
  console.log(engine,"context failure, duet, hold, 80 to 85, offline resume, manual pace and exam OK");
}
await verify([[tempo,390,844]]);
