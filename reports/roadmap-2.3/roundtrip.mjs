import {chromium,expect} from "@playwright/test";
import {createServer} from "node:http";
import {readFileSync,existsSync} from "node:fs";
import {resolve,sep,extname} from "node:path";
import {writeArrangementMidi} from "../../apps/web/src/midi-writer.js";
import assert from "node:assert/strict";
// Pass v2.2.0 static files for the 2.3 check or v2.3.0 static files and --24 for the 2.4 check.
if(!process.argv[2])throw new Error("Expected the archived storage/static directory");
const latest=process.argv.includes("--26")?26:process.argv.includes("--25")?25:process.argv.includes("--24")?24:23,prior=latest-1;
const versions={[prior]:resolve(process.argv[2]),[latest]:resolve("storage/static")};
for(const root of Object.values(versions)){
  for(const file of ["index.html","precache-manifest.json","sw.js"])assert(existsSync(resolve(root,file)));
}
let active=prior;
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
const title=()=>expect($("#title")).toHaveText("Prelude");
const enter=async()=>{
 await $("#home").click();await btn("Запись").click();
 await btn("Сделать версию для пианино").click();await expect($(".studioDialog")).toContainText("Версия 2 ·");
};
const download=async(kind="MIDI")=>{
 const file=page.waitForEvent("download");
 await btn("Скачать "+kind).click();
 return readFileSync(await (await file).path());
};
async function change(num,name="Prelude"){
 active=num;
 await page.evaluate(async()=>{const reg=await navigator.serviceWorker.ready;await reg.update()});
 await expect($("#updateBanner")).toBeVisible({timeout:10000});
 await Promise.all([page.waitForEvent("load"),$("#updateApplyButton").click()]);
 await expect($("#title")).toHaveText(name);
 const manifest=JSON.parse(readFileSync(versions[num]+"/precache-manifest.json","utf8"));
 assert(await page.evaluate(async hash=>(await caches.keys()).includes("piano-trainer-shell-"+hash),manifest.version));
 console.log("Activated",num,manifest.version);
}
const panel=p=>p.locator(".studioDialog");
const button=(p,name)=>panel(p).getByRole("button",{name,exact:true});
const click=(p,name)=>button(p,name).click();
const home=p=>p.locator("#home").click();
const close=p=>p.locator(".studioClose").click();

async function round(p){
 // Two days before the concert the 2.2 calendar offers a whole control take.
 await page.clock.setFixedTime(new Date("2030-11-11T12:00Z"));
 await page.goto(url);await expect($("#title")).toHaveText("Clair de Lune");
 await page.waitForFunction(()=>!!navigator.serviceWorker.controller);
 const notes=pitch=>Array.from({length:4},(_,i)=>({pitch,startBeat:4*i,durationBeats:1,velocity:90}));
 const midi=writeArrangementMidi({tempoEvents:[{beat:0,bpm:158}]},{leftHand:notes(48),rightHand:notes(72)});
 await p.locator("#midiFile").setInputFiles({name:"Prelude.mid",mimeType:"audio/midi",buffer:Buffer.from(midi)});
 await expect(p.locator("#title")).toHaveText("Prelude");
 await home(p);await click(p,"Запись");await click(p,"Сделать версию для пианино");
 await expect(p.locator(".firstPhrase")).toBeVisible();
 await click(p,"Звучание");await panel(p).getByRole("combobox",{name:"Стартовый темп"}).selectOption("12");
 await context.setOffline(true);
 await click(p,"Тише");await click(p,"Принять правку");
 await expect($(".studioDialog")).toContainText("Версия 2 ·");
 await p.locator(".concertGoal summary").click();
 await p.locator(".concertGoal select").first().selectOption(latest>=24?"memory":"reading");
 await p.locator(".concertGoal input[type=date]").fill("2030-11-13");
 await panel(p).getByLabel("Обязательные вступления по номерам тактов").fill("3");
 await click(p,"Сохранить цель");
 await close(p);await home(p);
 await p.locator(".timeOptions button").first().click();
 await p.locator(".dayStart").click();
 const course=p.locator(".phraseCourse");
 await expect(course).toBeVisible({timeout:15500});
 await course.getByText("Продолжить позже",{exact:true}).click();
 await click(p,"Открыть цель пьесы");
 const play=button(p,"Исполнить для цели");
 if(!await play.isVisible())await p.locator(".concertGoal summary").click();
 await play.evaluate(el=>{
   const zero=performance.now();
   el.click();
   for(let i=0;i<4;i++)setTimeout(()=>{
     for(const n of [48,72]){
       const key=document.querySelector('.key[data-pitch="'+n+'"]');
       for(const type of ["pointerdown","pointerup"])
         key.dispatchEvent(new PointerEvent(type,{pointerId:n,bubbles:true}));
     }
   },Math.max(0,zero+25+i*240000/158-performance.now()));
 });
 await expect(course).toBeVisible({timeout:15000});
 await course.getByText("Сохранить исполнение",{exact:true}).click();
 await expect(course).toContainText("Сохранено на устройстве");
 await course.getByText("Завершить · Мой день",{exact:true}).click();
 await close(p);await enter();await btn("2 такта").click();await btn("На завтра").click();
 await expect($(".assignmentTile")).toHaveCount(1);await close(p);

 const verify=async()=>{
   await enter();const score=await download(),xml=await download("MusicXML");await close(p);
   await home(p);await btn("Сохранённые исполнения").click();await expect(panel(p)).toContainText("Закреплено · 1");
   const take=await download();await close(p);
   const data=await p.evaluate(async()=>{
     const read=req=>new Promise((r,e)=>{req.onsuccess=()=>r(req.result);req.onerror=e;});
     const db=await read(indexedDB.open("piano-lesson-drafts"));
     const key=localStorage.getItem("piano-trainer:last-session:1");
     const v=await read(db.transaction("drafts").objectStore("drafts").get(key));db.close();
     const {assignments,practice20}=v.project.provenance.piano17;
     const {clock,goal,results}=practice20;
     return {assignments,goal,results:results.map(r=>r.id),spans:clock.spans};
   });
   assert(data.assignments.length&&data.spans.length&&data.results.length);
   assert.equal(data.goal.date,"2030-11-13");
   console.log("offline",active,"bytes score, MusicXML and take",score.length,xml.length,take.length,"assignments, goals, spans",data.assignments.length,data.results.length,data.spans.length);
   return {data,score,xml,take};
 };
 const baseline=await verify();
 let program;
 for(const n of [latest,prior,latest]){
   await context.setOffline(false);await change(n);
   await context.setOffline(true);await p.reload();await title();
   assert.deepEqual(await verify(),baseline);
   if(n===latest||program){
     await home(p);await btn("Репертуар").click();await $(".concert21 summary").first().click();
     if(!program&&latest>=24)await expect($(".concertItem input[type=checkbox]")).not.toBeChecked();
     if(!program)await btn("Добавить текущую пьесу в программу").click();
     await expect($(".concertItem")).toHaveCount(2);
     if(!program){
       if(latest>=25){
         const journey=$(".keyboardJourney > summary").first();
         await journey.click();
         const speed=$(".sectionRoute input[type=number]");
         await speed.fill("65");await speed.press("Tab");
         await expect(speed).toHaveValue("65");await journey.click();
       }
       // Persist an unacknowledged, structured event in the offline client.
       await btn("Начать прогон").click();
       await $(".stageKeys").evaluate(root=>{
         const label=document.querySelector(".stagePlay strong");
         const observer=new MutationObserver(()=>{
           if(!label.textContent.includes("Такт 1"))return;
           observer.disconnect();
           [2,1,2,2].forEach((n,i)=>setTimeout(()=>{
             for(const pitch of ["C3","C5"].slice(0,n))root.querySelector('[aria-label="'+pitch+'"]').click();
           },i*240000/158));
         });
         observer.observe(label,{childList:true});
       });
       await expect($(".repairChoice")).toBeVisible({timeout:14000});
       if(latest>=24){
         await $(".reviewBreakdown summary").first().click();
         await btn("Сохранить «до»").click();
         await expect($(".clipCompare")).toContainText("Фрагмент сохранён");
         await $(".reviewBreakdown summary").first().click();
         await btn("Показать ноту").click();
         await expect($(".repairChoice")).toContainText("С подсказкой");
       }
       await btn("Отложить").click();
       await expect($(".repairChoice")).toContainText("Следующая проверка");
     }
     if(latest>=24){
       if(!program){
         const toggle=$(".concertBody > .programList > summary").first();
         await toggle.click();await btn("Новая программа").click();
         await expect($(".concertItem")).toHaveCount(1);
         await btn("Добавить текущую пьесу в программу").click();
         await expect($(".concertItem")).toHaveCount(2);
         await toggle.click();
         await panel(p).getByRole("button",{name:/Моя программа · Prelude/}).click();
         await expect($(".repairChoice")).toContainText("Следующая проверка");
       }
       if(n===latest){
         await $(".reviewBreakdown summary").first().click();
         await expect(btn("До отработки")).toBeVisible();
       }
     }
     const current=await p.evaluate(async()=>{
       const read=req=>new Promise((r,e)=>{req.onsuccess=()=>r(req.result);req.onerror=e;});
       const db=await read(indexedDB.open("piano-concert-21"));
       const v=await read(db.transaction("rows").objectStore("rows").getAll());db.close();
       return {line:v[0].line,steps:v[0].steps,history:v[0].history,others:v[0].others,fragments:v[0].fragments};
     });
     assert(current.line.length&&current.steps[0].proof&&current.history.length);
     if(latest>=25)assert(current.fragments.some(e=>e.tempo===65));
     if(latest>=24)assert(current.steps.some(s=>s.result==="hint"));
     await close(p);
     if(program)assert.deepEqual(current,program);
     else{
       const after=await verify();
       const added=after.data.spans.slice(baseline.data.spans.length);
       assert.equal(added.length,1);assert.equal(added[0].source,"concert");
       assert(added[0].to>added[0].from);
       baseline.data.spans.push(...added);
       assert.deepEqual(after,baseline);
     }
     program=current;
   }
 }
 assert.deepEqual(errors,[]);if(latest>=24)assert.equal(program.others.length,1);console.log(prior,latest,prior,latest,"including pending step, frozen programme, local edit, goal, date, clock, assignment and pinned take OK");
}
async function pairedBoundary(p){
 const {study}=await import("../../tools/astra_songs/studies18.mjs");
 const {pieces21}=await import("../../tools/astra_songs/studies21.mjs");
 const {song,notes}=study(pieces21.find(x=>x[0]==="north"));
 const hand=h=>notes.filter(n=>n.hand===h);
 const midi=writeArrangementMidi(song,{leftHand:hand("left"),rightHand:hand("right")});
 await $("#midiFile").setInputFiles({name:"North.mid",mimeType:"audio/midi",buffer:Buffer.from(midi)});
 const prepare=async()=>{
   await expect($("#title")).toHaveText("North");
   await home(p);await click(p,"Запись");await click(p,"Сделать версию для пианино");
   await expect($(".firstPhrase")).toBeVisible();await click(p,"Звучание");
 };
 const check=async()=>{
   const parts=$(".themeMap .userPart");
   await expect(parts).toHaveCount(4);
   await expect(parts.nth(0)).toHaveAttribute("data-to","3");
   await expect(parts.nth(2)).toHaveAttribute("data-to","10");
   await close(p);
 };
 await prepare();
 await $('.themeMap button[data-from="1"][data-to="4"]').click();
 await $(".phraseChoice summary").click();await $(".phraseChoice select").selectOption("8");
 await click(p,"Граница −1 такт");await check();
 for(const n of [prior,latest]){
   await context.setOffline(false);await change(n,"North");
   await context.setOffline(true);await p.reload();await prepare();await check();
 }
 console.log("Paired phrase boundary at 3 and 10 survives rollback and upgrade");
}
try{await round(page);if(latest>=24)await pairedBoundary(page);assert.deepEqual(errors,[]);}
finally{await browser.close();server.closeAllConnections();server.close();}
