import {expect} from "@playwright/test";
import {study} from "../../tools/astra_songs/studies18.mjs";
import {pieces21} from "../../tools/astra_songs/studies21.mjs";
import {writeArrangementMidi} from "../../apps/web/src/midi-writer.js";
import {button,click,close,panel,verify,photo} from "../roadmap-2.2/browser.mjs";

async function compare(p,engine){
  const {song,notes}=study(pieces21.find(x=>x[0]==="north"));
  const hand=h=>notes.filter(n=>n.hand===h);
  const midi=writeArrangementMidi(song,{leftHand:hand("left"),rightHand:hand("right")});
  await p.locator("#midiFile").setInputFiles({name:"North.mid",mimeType:"audio/midi",buffer:Buffer.from(midi)});
  const open=async()=>{
    await expect(p.locator("#title")).toHaveText("North");
    await p.locator("#home").click();await click(p,"Запись");await click(p,"Сделать версию для пианино");
    await expect(p.locator(".firstPhrase")).toBeVisible();await click(p,"Звучание");
  };
  await open();
  const parts=p.locator(".themeMap .userPart");
  const original=p.locator('.themeMap button[data-from="1"][data-to="4"]');
  console.log(engine,await p.locator(".themeRow button").allInnerTexts());
  const compare25=process.argv.includes("--25");
  const move=async()=>{
    await original.click();
    const options=panel(p).locator(".phraseChoice");
    await options.locator("summary").click();
    await click(p,"Слушать 4 → 5");
    await expect(button(p,"Слушать 4 → 5")).toHaveAttribute("aria-pressed","true");
    await options.locator("select").selectOption("8");
    await click(p,"Повтор · 11 → 12");
    await expect(button(p,"Повтор · 11 → 12")).toHaveAttribute("aria-pressed","true");
    if(compare25){
      for(const label of ["Послушать 4 + 3","Послушать 3 + 4","Послушать повтор 3 + 4"]){
        await click(p,label);
        await expect(button(p,label)).toHaveAttribute("aria-pressed","true");
      }
    }
    await options.scrollIntoViewIfNeeded();await photo(p,engine+"-edge");
    await click(p,compare25?"Выбрать 3 + 4":"Граница −1 такт");
    await expect(parts).toHaveCount(4);
    await expect(parts.nth(0)).toHaveAttribute("data-to","3");
    await expect(parts.nth(2)).toHaveAttribute("data-to","10");
  };
  await move();await click(p,"Отменить изменение границ");await expect(parts).toHaveCount(0);
  await move();await close(p);await p.reload();await open();
  await expect(parts).toHaveCount(4);
  await expect(parts.nth(2)).toHaveAttribute("data-to","10");
  if(compare25){
    await parts.first().click();await panel(p).locator(".phraseChoice summary").click();
    await click(p,"Оставить 3 + 4");await click(p,"Отработать переход 4 → 5");
    await expect(panel(p)).not.toBeVisible();
  }
  console.log(engine,"North, two boundaries, preview, undo and reload OK");
}
await verify([[compare,768,1024]]);
