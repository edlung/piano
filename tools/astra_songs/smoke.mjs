// Private, offline acceptance for the six-song archive. Does not use the provider.
import assert from "node:assert/strict";
import {join,resolve} from "node:path";
import {pathToFileURL} from "node:url";
import {readFile} from "node:fs/promises";
import {chromium,webkit} from "@playwright/test";
const folder=resolve(process.argv[2]);
const url=pathToFileURL(join(folder,"listening","index.html")).href;

for(const [engine,width] of [[chromium,1130],[webkit,320]]){
  const browser=await engine.launch();
  const page=await browser.newPage({viewport:{width,height:850},acceptDownloads:true});
  page.setDefaultTimeout(6000);
  const errors=[];
  page.on("pageerror",e=>errors.push(e.message));
  await page.route(/^https?:/,r=>{errors.push("network");return r.abort()});
  const select=k=>page.locator('[data-key="'+k+'"]').click();
  const ready=async()=>page.waitForFunction(()=>document.querySelector("#player").readyState>=1);
  try{
    await page.goto(url);
    assert.equal(await page.locator("nav button").count(),6);
    await ready();
    await select("funk");
    await ready();
    await page.screenshot({path:join(folder,"listen"+width+".png"),fullPage:true});
    assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
    await page.locator("#player").evaluate(el=>{el.currentTime=24;return el.play()});
    await page.waitForFunction(()=>document.querySelector("#player").currentTime>24.05);
    await select("hybrid");
    await ready();
    await page.waitForFunction(()=>{
      const a=document.querySelector("#player");
      return a.src.endsWith("hybrid.mp3")&&!a.paused&&a.currentTime>=24;
    });
    assert((await page.locator("#player").evaluate(el=>el.currentTime))<30);
    const pending=page.waitForEvent("download");
    await page.locator("#mid").click();
    const download=await pending;
    assert.deepEqual(await readFile(await download.path()),await readFile(join(folder,"listening/funk/hybrid.mid")));
    for(const song of ["pop","swing","waltz","blues","release","funk"]){
      await select(song);
      for(const mode of ["source","local","vision","studio","hybrid"]){
        await select(mode);
        await page.waitForFunction(s=>{
          const a=document.querySelector("#player");
          return a.src.endsWith(s)&&a.readyState>=1&&a.duration>120;
        },song+"/"+mode+".mp3");
        assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
      }
      const demo=["pop","swing","waltz"].includes(song);
      assert.equal(await page.locator("#phrase").isVisible(),demo);
      if(!demo)continue;
      await page.locator("#phrase summary").click();
      for(const choice of ["before","simple","concert","flow","pulse","soft"]){
        await page.locator("#variation").selectOption(choice);
        await page.locator("#sample").evaluate(a=>a.play());
        await page.waitForFunction(s=>{
          const a=document.querySelector("#sample");
          return a.src.endsWith(s)&&a.duration>5&&a.duration<20&&!a.paused;
        },song+"/phrase-"+choice+".mp3");
        assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
      }
      const event=page.waitForEvent("download");
      await page.locator("#excerpt").click();
      assert.deepEqual(await readFile(await (await event).path()),await readFile(join(folder,"listening",song,"phrase-soft.mid")));
    }
    assert.deepEqual(errors,[]);
    console.log(engine.name(),width,"playback, switching, download and metadata OK");
  }finally{await browser.close()}
}
