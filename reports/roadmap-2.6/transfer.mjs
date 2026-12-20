// Swap static builds on one isolated origin. Real browser storage and file chooser.
import {chromium,expect} from "@playwright/test";
import {readFileSync,existsSync} from "node:fs";
import {resolve,sep,extname} from "node:path";
import {randomUUID} from "node:crypto";
import assert from "node:assert/strict";
import {add,click,open} from "../roadmap-2.2/browser.mjs";
import {packHistory,unpackHistory} from "../../apps/web/src/studio/programme-periods.js";

const prior=resolve(process.argv[2]),latest=resolve("storage/static");
assert.notEqual(prior,latest);
let root=prior;
const browser=await chromium.launch();
const baseURL="http://127.0.0.1:4198";
const types={".html":"text/html",".js":"text/javascript",".css":"text/css",".json":"application/json",
  ".svg":"image/svg+xml",".webp":"image/webp",".ogg":"audio/ogg",".png":"image/png",".woff2":"font/woff2"};
try{
  const p=await browser.newPage({baseURL,serviceWorkers:"block",viewport:{width:768,height:1024}});
  p.setDefaultTimeout(30000);
  await p.route("**/*",route=>{
    const u=new URL(route.request().url());
    const file=resolve(root,"."+(u.pathname==="/"?"/index.html":u.pathname));
    if(u.origin!==baseURL||!file.startsWith(root+sep)||!existsSync(file)||!types[extname(file)])return route.abort();
    return route.fulfill({path:file,contentType:types[extname(file)],headers:{"Cache-Control":"no-store"}});
  });
  const stored=()=>p.evaluate(async()=>{
    const read=req=>new Promise((resolve,reject)=>{req.onsuccess=()=>resolve(req.result);req.onerror=()=>reject(req.error);});
    const db=await read(indexedDB.open("piano-concert-21"));
    const rows=await read(db.transaction("rows").objectStore("rows").getAll());
    const item=rows[0].line[0],last=rows[0].fragments?.at(-1);
    return {item,last,count:rows[0].fragments?.length??0};
  });
  const reload=async version=>{
    root=version;
    await p.reload();await expect(p.locator("#title")).toHaveText("Luna");await open(p);
    return stored();
  };
  const period=async()=>{
    await p.locator(".concertBody > .programList > summary").first().click();
    await p.locator(".periodBox > summary").first().click();
    return p.locator(".periodBox");
  };
  await p.goto("/");await expect(p.locator("#title")).toHaveText("Clair de Lune");
  await add(p,"Luna",72,3,false);
  await p.locator(".keyboardJourney > summary").first().click();
  const input=p.locator(".sectionRoute input[type=number]");
  await input.fill("65");await input.press("Tab");await expect(input).toHaveValue("65");
  await expect.poll(async()=>(await stored()).count).toBe(1);
  const {item,last,count}=await reload(latest);
  assert.equal(last.tempo,65);assert.equal(count,1);
  const fragments=[last];
  const total=65536;
  for(let i=1;i<total;i++)fragments.push({...last,at:last.at+i,uid:randomUUID(),parents:[fragments.at(-1).uid],
    kind:i===1?"win":i===total-1?"flow":"move",tempo:i===1?100:65});
  const fixture={line:[item],history:[],steps:[],fragments};
  const file=packHistory(fixture);
  const upload={name:"history.json",mimeType:"application/json",buffer:Buffer.from(JSON.stringify(file))};
  const box=await period();
  const picker=box.locator("input[type=file]");
  await picker.setInputFiles({...upload,buffer:Buffer.from(JSON.stringify({...file,parts:file.parts.slice(1)}))});
  await expect(box).toContainText("Часть истории отсутствует");
  assert.equal((await stored()).count,1);
  await picker.setInputFiles(upload);
  await expect(box).toContainText("Новых событий · 65535 · повторных · 1",{timeout:30000});
  await p.evaluate(()=>{
    const put=IDBObjectStore.prototype.put;
    IDBObjectStore.prototype.put=function(...args){
      if(this.transaction.db.name==="piano-concert-21"){
        IDBObjectStore.prototype.put=put;throw new DOMException("Full","QuotaExceededError");
      }
      return put.apply(this,args);
    };
  });
  await click(p,"Восстановить историю");await expect(box).toContainText("Не удалось записать историю");
  assert.equal((await stored()).count,1);
  await click(p,"Восстановить историю");
  await expect(p.locator(".wholeWeek")).toContainText("0 из 3",{timeout:30000});
  assert.equal((await stored()).count,total);
  const back=await reload(prior);assert.equal(back.count,total);
  const again=await reload(latest);assert.equal(again.count,total);assert.equal(again.last.kind,"flow");
  await expect(p.locator(".wholeWeek")).toContainText("0 из 3");
  await period();
  await picker.setInputFiles(upload);await expect(box).toContainText("Новых событий · 0 · повторных · 65536");
  const dl=p.waitForEvent("download");await click(p,"Скачать историю");
  const output=unpackHistory(JSON.parse(readFileSync(await (await dl).path(),"utf8")),fixture);
  assert.equal(output.fragments.length,total);
  assert.equal(output.fragments.at(-1).uid,again.last.uid);
  console.log("2.5 → 2.6 → 2.5 → 2.6 · 65536 IndexedDB events, interrupted restore, zero duplicates added, open check and download OK");
}finally{await browser.close();}
