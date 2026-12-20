import {expect} from "@playwright/test";
import {study} from "../../tools/astra_songs/studies18.mjs";
import {writeArrangementMidi} from "../../apps/web/src/midi-writer.js";
import {button,click,close,panel,verify,photo} from "../roadmap-2.2/browser.mjs";

async function boundary(p,b){
  const {song,notes}=study(["sonata","A6 B4 A6",130,4]);
  const hand=h=>notes.filter(n=>n.hand===h);
  const midi=writeArrangementMidi(song,{leftHand:hand("left"),rightHand:hand("right")});
  await p.locator("#midiFile").setInputFiles({name:"Sonata.mid",mimeType:"audio/midi",buffer:Buffer.from(midi)});
  const arrange=async()=>{
    await expect(p.locator("#title")).toHaveText("Sonata");
    await p.locator("#home").click();await click(p,"Запись");await click(p,"Сделать версию для пианино");
    await expect(p.locator(".firstPhrase")).toBeVisible();await click(p,"Звучание");
  };
  await arrange();
  const part=p.locator('.themeMap button[data-from="0"][data-to="5"]');
  await part.click();
  const split=p.locator(".splitTheme");
  await split.locator("summary").click();await split.locator("input[type=number]").fill("4");
  await split.getByRole("checkbox").check();
  await click(p,"Подтвердить границы");
  const groups=p.locator(".themeMap .userPart");
  await expect(groups).toHaveCount(4);
  await groups.first().click();await click(p,"Граница +1 такт");
  await expect(groups.first()).toHaveAttribute("data-to","3");
  await p.locator(".repairNotes summary").click();
  await expect(button(p,"Слушать повтор")).toBeHidden();
  await click(p,"Отменить изменение границ");
  await expect(groups.first()).toHaveAttribute("data-to","2");
  await expect(button(p,"Слушать повтор")).toBeVisible();
  await close(p);await p.reload();await arrange();
  await expect(groups).toHaveCount(4);
  await groups.first().click();
  await p.locator(".repairNotes summary").click();
  const edit=async()=>{
    await click(p,"Слушать повтор");
    await panel(p).getByLabel("Изменить и прослушанный повтор").check();
    await click(p,"Убрать ноту");
  };
  await edit();
  await expect(panel(p)).toContainText("Из такта 1 в такт 11");
  await click(p,"Слушать исправленный повтор");
  await expect(button(p,"Слушать исправленный повтор")).toHaveAttribute("aria-pressed","true");
  await photo(p,b+"-transfer");
  await click(p,"Принять правку");
  await edit();
  await expect(p.locator(".repairNotes")).toContainText("уже исправлен вручную");
  await click(p,"Отменить правку");
  await expect(panel(p)).toContainText("Версия 1 ·");
  console.log(b,"paired split, one-sided correction, undo, reload, preview and protected repeat OK");
}
await verify([[boundary,768,1024]]);
