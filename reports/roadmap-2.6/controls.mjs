// Motion and classic use the same rendered programme. Verify the expanded
// sections at high zoom with only keyboard input for choosing the exercise.
import {expect} from "@playwright/test";
import {EXAMPLES} from "../../apps/web/src/examples.js";
import {click,open,verify} from "../roadmap-2.2/browser.mjs";
for(const classic of [false,true]){
  async function controls(p,engine){
    const title=classic?"#songTitle":"#title";
    const data=EXAMPLES.find(e=>e.id==="elise").createMidi();
    await p.locator("#midiFile").setInputFiles({name:"Etude.mid",mimeType:"audio/midi",buffer:Buffer.from(data)});
    await expect(p.locator(title)).toHaveText("Etude");
    await open(p,classic);await click(p,"Добавить текущую пьесу в программу");
    await p.locator(".keyboardJourney > summary").first().click();
    const card=p.locator(".sectionRoute");
    for(const selector of [".joinList",".bridgeMap",".chainRoute"]){
      const fold=card.locator(selector);
      await fold.locator("summary").focus();await p.keyboard.press("Enter");
      await expect(fold).toHaveAttribute("open","");
    }
    const flow=card.getByRole("button",{name:"Играть дальше",exact:true});
    for(const [width,height,zoom] of [[320,568,1],[390,844,1],[844,390,1],[768,1024,1],[640,1136,2],[1280,800,1]]){
      await p.setViewportSize({width,height});
      await p.evaluate(z=>{document.documentElement.style.zoom=String(z);},zoom);
      await flow.focus();await expect(flow).toBeFocused();
      await flow.scrollIntoViewIfNeeded();
      await p.evaluate(()=>document.fonts.ready.then(()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(()=>r())))));
      const result=await card.evaluate(root=>({
        overflow:root.scrollWidth-root.clientWidth,
        clipped:[...root.querySelectorAll(".chainRoute button,.bridgeMap button")].filter(btn=>
          btn.offsetHeight<44||btn.scrollWidth>btn.clientWidth+1).map(b=>b.textContent)
      }));
      if(result.overflow>1){
        console.log(await card.evaluate(root=>[root.clientWidth,root.scrollWidth,...[...root.querySelectorAll("*")].filter(el=>
          el.getBoundingClientRect().right>root.getBoundingClientRect().right+1).map(el=>[el.tagName,el.className,el.textContent.slice(0,38),el.clientWidth,el.scrollWidth])]));
        if(process.env.PROBE_DIR)await p.screenshot({path:process.env.PROBE_DIR+"/overflow.png"});
      }
      expect(result.overflow,JSON.stringify({engine,width,classic,result})).toBeLessThanOrEqual(1);
      expect(result.clipped,JSON.stringify({engine,width,classic,result})).toEqual([]);
    }
    await p.keyboard.press("Enter");
    await expect(p.locator(".stagePlay")).toContainText("играть дальше");
    await expect(p.locator(".stageStop")).toBeFocused();
    await p.keyboard.press("Space");
    await expect(card.locator(".partVerdict")).toBeFocused();
    console.log(engine,classic?"classic":"motion","expanded controls, 6 widths including 200%, flow and focus OK");
  }
  await verify([[controls,1280,800]],classic);
}
