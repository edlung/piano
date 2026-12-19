// Offline acceptance for the single-file audition, using project browsers.
import { strict as assert } from "node:assert";
import { readFile, mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { chromium, webkit } from "@playwright/test";

const [,, source, snapshotDir] = process.argv;
const url = pathToFileURL(resolve(source, "listen.html")).href;
const fail = [];

async function smoke(engine, width) {
  const browser = await engine.launch();
  const scratch = await mkdtemp(join(tmpdir(), "listen-"));
  try {
    const page = await browser.newPage({viewport:{width, height:980}, acceptDownloads:true});
    page.setDefaultTimeout(8000);
    page.on("pageerror", error=>fail.push(error.message));
    await page.route(/^https?:/, route=>{ fail.push("External request"); return route.abort(); });
    await page.goto(url);
    assert.deepEqual(fail,[]);
    const el = selector=>page.locator(selector);
    const choose = mode=>el('.surface [data-key="'+mode+'"]').click();
    const fit = async()=>assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
    const waitSound = async()=>page.waitForFunction(()=>Number(document.querySelector("#scrub").value)>.08);
    assert.equal(await el("#piece option").count(),13);
    assert.equal(await el("#mode").innerText(),"Astra Arranger");
    await fit();
    if(snapshotDir) await page.screenshot({path:join(snapshotDir,"arr-"+width+".png"),fullPage:true});
    const downloading=page.waitForEvent("download");
    await el("#save").click();
    const download=await downloading;
    const dst=join(scratch,"test.mid");
    await download.saveAs(dst);
    assert.deepEqual(await readFile(dst),await readFile(join(source,"midi","13-arrange.mid")));
    await el("#blind").click();
    assert.equal(await el("#mode").innerText(),"Вариант А");
    assert.ok(await el("#save").isHidden());
    await page.getByRole("button",{name:"Вариант Б"}).click();
    await el("#blind").click();
    assert.ok(await el("#save").isVisible());
    await choose("arrange");
    await el("#play").click();
    await waitSound();
    await el("#rh").click();
    assert.equal(await el("#rh").getAttribute("aria-pressed"),"false");
    await choose("sheet");
    await el("#play").click();
    assert.equal(await el("#play").innerText(),"▶ Слушать");
    assert.ok(await el("#warning").isHidden());
    await el("#scrub").press("End");
    assert.ok(Number(await el("#scrub").inputValue())>37);
    await el("#reset").click();
    assert.equal(await el("#scrub").inputValue(),"0");
    await choose("guide");
    assert.ok(await el("#hands").isHidden() && await el("#save").isHidden());
    await el("#listen").click();
    assert.equal(await el("#piece option").count(),12);
    await el("#play").click();
    await waitSound();
    await el("#play").click();
    await el("#piece").selectOption("4");
    await el('#bars [data-key="vision"]').click();
    assert.equal(await el("#mode").innerText(),"Astra Vision");
    const before=await el("#stats").innerText();
    await el("#muteOctaves").click();
    assert.notEqual(await el("#stats").innerText(),before);
    await el("#muteOctaves").click();
    assert.equal(await el("#stats").innerText(),before);
    await fit();
    if(await el("#longer").isVisible()) {
      await el("#longer summary").click();
      assert.equal(await el("#holdout tr").count(),24);
      await fit();
      await el("#longer summary").click();
    }
    await el("summary").first().click();
    await page.waitForFunction(()=>document.querySelector("img").naturalWidth>1000);
    if(snapshotDir) await page.screenshot({path:join(snapshotDir,"ear-"+width+".png"),fullPage:true});
    await choose("solo");
    await el("#arrange").click();
    assert.equal(await el("#piece").inputValue(),"4");
    await choose("audio");
    assert.ok(await el("#save").isHidden());
    await choose("chart_engine");
    assert.ok(await el("#mode").innerText().then(title=>title.includes("Графики")));
    await choose("vision_engine");
    await fit();
    await el("#play").click();
    await waitSound();
    assert.ok(await el("#warning").isHidden());
    await el("#piece").selectOption("7");
    const raw=el('[data-key="vision_arrange"]');
    if(await raw.count()) {
      await raw.click();
      assert.ok(await el("#warning").isVisible() && await el("#save").isHidden());
    }
    assert.deepEqual(fail,[]);
    console.log(engine.name(),width,"offline playback, comparison, plots, hands, MIDI and layout passed");
  } finally {
    await browser.close();
    await rm(scratch,{recursive:true,force:true});
  }
}
for (const [engine, width] of [[chromium,1180],[webkit,390],[chromium,320]]) {
  await smoke(engine,width);
}
