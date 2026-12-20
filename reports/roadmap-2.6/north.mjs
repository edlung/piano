// Compare the manual map and the exercises of the programme on the same imported MIDI.
import {expect} from "@playwright/test";
import {study} from "../../tools/astra_songs/studies18.mjs";
import {pieces21} from "../../tools/astra_songs/studies21.mjs";
import {writeArrangementMidi} from "../../apps/web/src/midi-writer.js";
import {click,close,open,verify,photo} from "../roadmap-2.2/browser.mjs";

async function bridge(p,engine){
  const {song,notes}=study(pieces21.find(x=>x[0]==="north"));
  const hand=h=>notes.filter(n=>n.hand===h);
  const midi=writeArrangementMidi(song,{leftHand:hand("left"),rightHand:hand("right")});
  await p.locator("#midiFile").setInputFiles({name:"North.mid",mimeType:"audio/midi",buffer:Buffer.from(midi)});
  await expect(p.locator("#title")).toHaveText("North");
  await p.context().setOffline(true);
  const map=async()=>{
    await p.locator("#home").click();await click(p,"Запись");await click(p,"Сделать версию для пианино");
    await expect(p.locator(".firstPhrase")).toBeVisible();await click(p,"Звучание");
  };
  await map();
  await p.locator('.themeMap button[data-from="1"][data-to="4"]').click();
  await p.locator(".phraseChoice summary").click();
  await p.locator(".phraseChoice select").selectOption("8");
  await click(p,"Послушать 3 + 4");await click(p,"Выбрать 3 + 4");
  const segments=p.locator(".themeMap .userPart");
  await expect(segments).toHaveCount(4);
  await close(p);await p.reload();await expect(p.locator("#title")).toHaveText("North");
  await map();await expect(segments).toHaveCount(4);
  console.log(engine,"saved phrases",await segments.allInnerTexts());
  await segments.first().scrollIntoViewIfNeeded();await photo(p,engine+"-map");
  await close(p);await open(p);
  await p.locator(".concertItem input[type=number]").fill("100");
  await p.locator(".concertItem input[type=checkbox]").uncheck();
  await click(p,"Добавить текущую пьесу в программу");
  await p.locator(".keyboardJourney > summary").first().click();
  const panel=p.locator(".sectionRoute");
  await expect(panel).toContainText("Разобрано по частям");
  console.log(engine,"parts",await panel.locator("select option").allTextContents());
  const joins=panel.locator(".joinList");
  if(await joins.count())await joins.locator("summary").click();
  console.log(engine,"join exercises",await joins.locator("button").allTextContents());
  await panel.scrollIntoViewIfNeeded();await photo(p,engine+"-sections");
}
await verify([[bridge,768,1024]]);
