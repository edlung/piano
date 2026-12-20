// Observations on v2.1.0. Guest browser profiles, local build and generated notes only.
import {chromium,webkit,expect} from "@playwright/test";
import {writeArrangementMidi} from "../../apps/web/src/midi-writer.js";
import {createServer} from "node:http";
import {existsSync,readFileSync} from "node:fs";
import {resolve,extname,sep} from "node:path";

const root=resolve("storage/static");
const types={".js":"text/javascript",".json":"application/json",".html":"text/html",".css":"text/css",
  ".svg":"image/svg+xml",".png":"image/png",".webp":"image/webp",".woff2":"font/woff2",".ogg":"audio/ogg"};
const server=createServer((req,res)=>{
  const path=new URL(req.url,"http://localhost").pathname;
  const file=resolve(root,"."+(path==="/"?"/index.html":path));
  if(req.method==="GET"&&file.startsWith(root+sep)&&types[extname(file)]&&existsSync(file)){
    res.writeHead(200,{"Content-Type":types[extname(file)],"Cache-Control":"no-store"});
    res.end(readFileSync(file));
  }else{res.writeHead(404);res.end();}
});
const panel=p=>p.locator(".studioDialog");
const button=(p,name)=>panel(p).getByRole("button",{name,exact:true});
const click=(p,name)=>button(p,name).click();
const close=p=>p.locator(".studioClose").click();
const photo=async(p,name)=>{
  if(process.env.PROBE_DIR)await p.screenshot({path:resolve(process.env.PROBE_DIR,name+".png")});
};
async function open(p){
  await p.locator("#home").click();await click(p,"Репертуар");
  await p.locator(".concert21 summary").first().click();
}
const bpm=158;
async function add(p,title,pitch,bars,reading=true){
  const part=pitch=>Array.from({length:bars},(_,i)=>({pitch,startBeat:i*4,durationBeats:1,velocity:88}));
  const midi=writeArrangementMidi({tempoEvents:[{beat:0,bpm}]},{leftHand:part(48),rightHand:part(pitch)});
  await p.locator("#midiFile").setInputFiles({name:title+".mid",mimeType:"audio/midi",buffer:Buffer.from(midi)});
  await expect(p.locator("#title")).toHaveText(title);
  await open(p);
  await p.locator(".concertItem input[type=number]").fill("100");
  if(!reading)await p.locator(".concertItem input[type=checkbox]").uncheck();
  await click(p,"Добавить текущую пьесу в программу");
  await expect(p.locator(".concertItem strong").filter({hasText:title+" · 100 %"})).toHaveCount(1);
}
async function perform(p,counts){
  await p.locator(".stageKeys").evaluate((root,[hits,bpm])=>{
    const label=document.querySelector(".stagePlay strong");
    const observer=new MutationObserver(()=>{
      if(!label.textContent.includes("Такт 1"))return;
      observer.disconnect();
      hits.forEach((n,i)=>setTimeout(()=>{
        for(const button of [...root.querySelectorAll("button")].slice(0,n))button.click();
      },i*240000/bpm));
    });
    observer.observe(label,{childList:true});
  },[counts,bpm]);
}
async function report(p,b,kind){
  const box=p.locator(".concertReport");
  await expect(box).toBeVisible({timeout:12000});await box.scrollIntoViewIfNeeded();
  const controls=await box.locator("a,button,input,select,[tabindex]").count();
  console.log(b,kind,"controls",controls,"current",await p.locator("#title").textContent());
  console.log(await box.innerText());
  await photo(p,b+"-"+kind);
}
async function recital(p,b){
  await add(p,"Luna",72,3);await close(p);await add(p,"Sol",69,2);
  await p.context().setOffline(true);await p.reload();await expect(p.locator("#title")).toHaveText("Sol");
  await open(p);
  await click(p,"Начать прогон");await perform(p,[2,1,2]);
  await click(p,"Продолжить прогон");await perform(p,[2,2]);
  await report(p,b,"review");
  await click(p,"Начать прогон"); // The first piece receives no events.
  await click(p,"Продолжить прогон");await click(p,"Остановить исполнение");
  await report(p,b,"silent");
  await p.reload();await expect(p.locator("#title")).toHaveText("Sol");await open(p);
  console.log(b,"after offline reload",await p.locator(".concertReport").innerText());
}
async function memory(p,b){
  await add(p,"Luna",72,4,false);
  await click(p,"Начать прогон");await expect(p.locator(".stageNotes")).toHaveText("Наизусть");
  const desk=p.locator(".stageKeys");
  await photo(p,b+"-memory");
  for(const [width,height] of [[320,568],[390,844],[844,390],[768,1024]]){
    await p.setViewportSize({width,height});
    console.log(b,width,height,await desk.evaluate(box=>{
      const keys=Array.from(box.querySelectorAll("button"));
      const find=name=>keys.find(n=>n.textContent===name).getBoundingClientRect();
      const hi=find("C5"),lo=find("C3");
      return {keys:keys.length,height:box.clientHeight,content:box.scrollHeight,
        bothVisibleTogether:hi.bottom-lo.top<=box.clientHeight,needed:Math.round(hi.bottom-lo.top)};
    }));
  }
  await expect(p.locator(".stagePlay strong")).toContainText("Такт 1");
  await close(p);await open(p);
  await expect(p.locator(".concertBody button").first()).toBeVisible();
  console.log(b,"close during performance",await p.locator(".concertBody").innerText());
}
await new Promise(r=>server.listen(0,"127.0.0.1",r));
const baseURL="http://127.0.0.1:"+server.address().port;
try{
  for(const engine of [chromium,webkit]){
    const browser=await engine.launch();
    try{
      for(const [probe,width,height] of [[recital,390,844],[memory,320,568]]){
        const ctx=await browser.newContext({baseURL,viewport:{width,height},reducedMotion:"reduce"});
        try{
          const errors=[];
          await ctx.route("**/*",r=>new URL(r.request().url()).origin===baseURL&&r.request().method()==="GET"?r.continue():r.abort());
          const p=await ctx.newPage();p.on("pageerror",e=>errors.push(e.message));p.setDefaultTimeout(11000);
          await p.goto("/");await p.waitForFunction(()=>!!navigator.serviceWorker.controller);
          await expect(p.locator("#title")).toHaveText("Clair de Lune");
          await probe(p,engine.name());expect(errors).toEqual([]);
        }finally{await ctx.close();}
      }
    }finally{await browser.close();}
  }
}finally{server.closeAllConnections();server.close();}
