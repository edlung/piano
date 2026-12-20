// Local static build, no login or external data. Test the picker and keyboard controls.
import {expect} from "@playwright/test";
import {EXAMPLES} from "../../apps/web/src/examples.js";
import {button,click,close,open,photo,verify} from "../roadmap-2.2/browser.mjs";
async function reflow(p,browser){
  const data=EXAMPLES.find(e=>e.id==="elise").createMidi();
  await p.locator("#midiFile").setInputFiles({name:"Etude.mid",mimeType:"audio/midi",buffer:Buffer.from(data)});
  await expect(p.locator("#title")).toHaveText("Etude");
  await open(p);
  await p.locator(".concertItem input[type=number]").fill("100");
  await p.locator(".concertItem input[type=checkbox]").uncheck();
  await click(p,"Добавить текущую пьесу в программу");
  await p.locator(".keyboardJourney summary").click();
  const card=p.locator(".sectionRoute");
  await card.locator("select").selectOption("1");
  await expect(card.locator("select")).toHaveValue("1");
  const joins=card.locator(".joinList summary");
  if(await joins.count())await joins.click();
  const launch=button(p,"Продолжить с такта 3");
  for(const [width,height,zoom] of [[320,568,1],[844,390,1],[768,1024,1],[640,1136,2],[390,844,1]]){
    await p.setViewportSize({width,height});
    await p.evaluate(x=>{document.documentElement.style.zoom=String(x);},zoom);
    await launch.focus();await expect(launch).toBeFocused();
    await card.scrollIntoViewIfNeeded();
    const measured=await card.evaluate(el=>({width:el.clientWidth,scroll:el.scrollWidth,
      blocked:[...el.querySelectorAll("select,input,button")].some(k=>k.getBoundingClientRect().width<=0)}));
    console.log(browser,width,height,zoom,measured);
    expect(measured.blocked).toBe(false);
    expect(measured.scroll).toBeLessThanOrEqual(measured.width+1);
  }
  await photo(p,browser+"-parts");
  await p.keyboard.press("Enter");await expect(p.locator(".stageNotes")).toHaveText("Наизусть");
  await p.setViewportSize({width:844,height:390});
  const key=p.locator(".stageKeys button").first();
  await key.focus();await p.keyboard.press("Space");
  await click(p,"Остановить исполнение");
  await expect(card.locator("select")).toHaveValue("1");
  await close(p);
}
await verify([[reflow,390,844]]);
