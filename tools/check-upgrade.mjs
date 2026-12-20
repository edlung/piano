import {chromium,expect} from "@playwright/test";
import {createServer} from "node:http";
import {readFileSync,existsSync} from "node:fs";
import {resolve,sep,extname} from "node:path";
import {writeArrangementMidi} from "../apps/web/src/midi-writer.js";
import assert from "node:assert/strict";
// Use archived static directories only. Archived builds from 2.2 onwards are optional.
// A unique loopback origin keeps these updates out of the user's project and browser.
const [from15,from16,from17,from18,from19,from20,from21,from22,from23,from24,from25]=process.argv.slice(2);
if(!from15||!from16||!from17||!from18||!from19||!from20||!from21)throw Error("Usage: node tools/check-upgrade.mjs STATIC_15 STATIC_16 STATIC_17 STATIC_18 STATIC_19 STATIC_20 STATIC_21 [STATIC_22 STATIC_23 STATIC_24 STATIC_25]");
const versions={15:resolve(from15),16:resolve(from16),17:resolve(from17),18:resolve(from18),19:resolve(from19),20:resolve(from20),21:resolve(from21),...(from22?{22:resolve(from22)}:{}),...(from23?{23:resolve(from23)}:{}),...(from24?{24:resolve(from24)}:{}),...(from25?{25:resolve(from25)}:{}),26:resolve("storage/static")};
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
const download=async(kind="MIDI")=>{
 const file=page.waitForEvent("download");
 await btn("Скачать "+kind).click();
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
 let xml,pinned=false,anchor=false,goal=false;
 const route=[16,17,18,19,18,19,20,19,20,21,20,21,...(from25?[22,21,22,23,22,23,24,23,24,25,24,25,26,25,26]:from24?[22,21,22,23,22,23,24,23,24,26,24,26]:from23?[22,21,22,23,22,23,26,23,26]:from22?[22,21,22,26,22,26]:[26,21,26])];
 for(const num of route){
   await change(num);await enter();
   assert((await download()).equals(midi));console.log("same bytes",num);
   if(num>=17){
     const exported=await download("MusicXML");
     if(!xml)xml=exported;else assert(xml.equals(exported));
   }
   if(num===17){
     await btn(pinned?"4 такта":"2 такта").click();
     await expect($(".firstPhrase")).toContainText(pinned?"Такты 1–4":"Такты 1–2");
   }else if(num>=18){
     if(!pinned){await btn("На завтра").click();pinned=true;}
     else {await page.keyboard.press("Escape");await $("#home").click();}
     if(num>=19)await $(".futureReviews > summary").click();
     if(anchor)await expect($(".assignmentTile")).toHaveCount(2);
     await btn("Повтор на завтра · Такты 1–2").click();
     await expect($(".firstPhrase")).toContainText("Такты 1–2");
     await btn("2 такта").click();
     if(num>=20){
       await $(".concertGoal summary").first().click();
       const date=$(".concertGoal input[type=date]").first();
       if(!goal){
         await date.fill("2030-05-04");await btn("Сохранить цель").click();
         await expect($(".firstPhrase")).toBeVisible();goal=true;
       }else await expect(date).toHaveValue("2030-05-04");
     }
     if(num===19&&!anchor){
       await btn("4 такта").click();await btn("Опора наизусть").click();anchor=true;
       await expect($(".assignmentTile")).toHaveCount(2);
       await $(".futureReviews > summary").click();await btn("Повтор на завтра · Такты 1–2").click();
       await btn("2 такта").click();
     }
   }
   await page.keyboard.press("Escape");
 }
 // Wait for the committed draft rather than navigating while IndexedDB is writing.
 await page.waitForFunction(async()=>{
   const db=await new Promise(r=>{const req=indexedDB.open("piano-lesson-drafts");req.onsuccess=()=>r(req.result);});
   const key=localStorage.getItem("piano-trainer:last-session:1");
   const req=db.transaction("drafts").objectStore("drafts").get(key);
   const data=await new Promise(r=>{req.onsuccess=()=>r(req.result);});
   db.close();
   const book=data?.project?.provenance?.piano17;
   return book?.last===1&&book?.assignments?.length===2&&book.assignments.some(t=>t.anchor&&t.step==="memory"&&t.last===3);
 });
 await context.setOffline(true);await page.reload();await title();await enter();
 assert((await download()).equals(midi));await expect($(".firstPhrase")).toContainText("Такты 1–2");
 assert.deepEqual(errors,[]);console.log("Offline edit and export restored",[15,...route].map(n=>(n/10).toFixed(1)).join(" → "));
}
finally{await browser.close();server.closeAllConnections();server.close();}
