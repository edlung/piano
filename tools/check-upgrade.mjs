import {chromium,expect} from "@playwright/test";
import {createServer} from "node:http";
import {readFileSync,existsSync} from "node:fs";
import {resolve,sep,extname} from "node:path";
import {writeArrangementMidi} from "../apps/web/src/midi-writer.js";
import assert from "node:assert/strict";
// Run with the two archived storage/static directories, never a live data directory.
// A unique loopback origin keeps these updates out of the user's project and browser.
const [from15,from16]=process.argv.slice(2);
if(!from15||!from16)throw Error("Usage: node tools/check-upgrade.mjs STATIC_15 STATIC_16");
const versions={15:resolve(from15),16:resolve(from16),17:resolve("storage/static")};
for(const root of Object.values(versions)){
  for(const file of ["index.html","precache-manifest.json","sw.js"])assert(existsSync(resolve(root,file)));
}
let active=15;
const assets={".webp":"image/webp",".js":"text/javascript",".css":"text/css",".json":"application/json",".html":"text/html",".svg":"image/svg+xml",".png":"image/png",".woff2":"font/woff2",".ogg":"audio/ogg"};
const server=createServer((req,res)=>{
 const path=new URL(req.url,"http://localhost").pathname;
 const root=versions[active];
 if(!/^\/(?:assets\/[\w.-]+|icons\/[\w.-]+|piano\/[\w./-]+|index\.html|sw\.js|precache-manifest\.json)?$/.test(path)){
   res.writeHead(404);res.end();return;
 }
 const file=resolve(root,"."+(path==="/"?"/index.html":path));
 if(req.method==="GET"&&file.startsWith(root+sep)&&assets[extname(file)]&&existsSync(file)){
   res.writeHead(200,{"Content-Type":assets[extname(file)],"Cache-Control":"no-store"});res.end(readFileSync(file));
 }else{res.writeHead(404);res.end();}
});
await new Promise(r=>server.listen(0,"127.0.0.1",r));
const url="http://127.0.0.1:"+server.address().port+"/";
const browser=await chromium.launch();
const context=await browser.newContext({viewport:{width:1280,height:800},reducedMotion:"reduce"});
const page=await context.newPage();
page.setDefaultTimeout(10000);
const $=q=>page.locator(q);
const btn=name=>$(".studioDialog").getByRole("button",{name,exact:true});
const errors=[];
page.on('pageerror',e=>errors.push(e.message));
const title=()=>expect($("#title")).toHaveText("Album");
const enter=async()=>{
 await $("#home").click();await btn("Запись").click();
 await btn("Сделать версию для пианино").click();await expect($(".studioDialog")).toContainText("Версия 2 ·");
};
const download=async()=>{
 const file=page.waitForEvent("download");
 await btn("Скачать MIDI").click();
 return readFileSync(await (await file).path());
};
async function change(num){
 active=num;
 await page.evaluate(async()=>{const reg=await navigator.serviceWorker.ready;await reg.update()});
 await expect($("#updateBanner")).toBeVisible({timeout:10000});
 await Promise.all([page.waitForEvent("load"),$("#updateApplyButton").click()]);
 await title();
 const manifest=JSON.parse(readFileSync(versions[num]+"/precache-manifest.json","utf8"));
 assert(await page.evaluate(async hash=>(await caches.keys()).includes("piano-trainer-shell-"+hash),manifest.version));
 console.log("Activated",num,manifest.version);
}
try{
 await page.goto(url);await expect($("#title")).toHaveText("Clair de Lune");
 await page.waitForFunction(()=>!!navigator.serviceWorker.controller);
 const rightHand=Array.from({length:24},(_,i)=>({pitch:[72,76,74,67][i%4],startBeat:i,durationBeats:.85,velocity:85}));
 const leftHand=Array.from({length:6},(_,i)=>({pitch:48,startBeat:i*4,durationBeats:1.8,velocity:65}));
 const file=writeArrangementMidi({tempoEvents:[{beat:0,bpm:108}]},{leftHand,rightHand});
 await $("#midiFile").setInputFiles({name:"Album.mid",mimeType:"audio/midi",buffer:Buffer.from(file)});
 await title();await $("#home").click();await btn("Запись").click();await btn("Сделать версию для пианино").click();
 await btn("Одиночный бас").click();await btn("Принять правку").click();
 await expect($(".studioDialog")).toContainText("Версия 2 ·");
 const midi=await download();await page.keyboard.press("Escape");
 console.log("1.5 edited MIDI",midi.length);
 for(const num of [16,17,16,17]){
   await change(num);await enter();
   assert((await download()).equals(midi));console.log("same bytes",num);
   if(num===17){await btn("2 такта").click();await expect($(".firstPhrase")).toContainText("Такты 1–2");}
   await page.keyboard.press("Escape");
 }
 await context.setOffline(true);await page.reload();await title();await enter();
 assert((await download()).equals(midi));await expect($(".firstPhrase")).toContainText("Такты 1–2");
 assert.deepEqual(errors,[]);console.log("Offline edit and export restored, 1.5 → 1.6 → 1.7 → 1.6 → 1.7");
}
finally{await browser.close();server.closeAllConnections();server.close();}
