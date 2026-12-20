// Shared isolated browser harness for the 2.2 checks. Guest browser profiles, local build and generated notes only.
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
async function open(p,classic=false){
  if(classic){
    await p.locator("#toggleSidebarButton").click();
    await p.locator('[data-studio="home"]').click();
  }else await p.locator("#home").click();
  await click(p,"Репертуар");
  await p.locator(".concert21 summary").first().click();
}
const bpm=158;
async function add(p,title,pitch,bars,reading=true,classic=false){
  const part=pitch=>Array.from({length:bars},(_,i)=>({pitch,startBeat:i*4,durationBeats:1,velocity:88}));
  const midi=writeArrangementMidi({tempoEvents:[{beat:0,bpm}]},{leftHand:part(48),rightHand:part(pitch)});
  await p.locator("#midiFile").setInputFiles({name:title+".mid",mimeType:"audio/midi",buffer:Buffer.from(midi)});
  await expect(p.locator(classic?"#songTitle":"#title")).toHaveText(title);
  await open(p,classic);
  await p.locator(".concertItem input[type=number]").fill("100");
  if(!reading)await p.locator(".concertItem input[type=checkbox]").uncheck();
  await click(p,"Добавить текущую пьесу в программу");
  await expect(p.locator(".concertItem strong").filter({hasText:title+" · 100 %"})).toHaveCount(title==="Luna"&&pitch===69?2:1);
}
async function perform(p,counts,speed=100){
  await p.locator(".stageKeys").evaluate((root,[hits,bpm])=>{
    const label=document.querySelector(".stagePlay strong");
    const observer=new MutationObserver(()=>{
      if(!label.textContent.includes("Такт 1"))return;
      observer.disconnect();
      hits.forEach((n,i)=>setTimeout(()=>{
        const keys=[...root.querySelectorAll("button")];
        const chord=root.classList.contains("splitKeys")?["C3","C5"].map(name=>keys.find(k=>k.textContent===name)):keys;
        for(const button of chord.slice(0,n))button.click();
      },i*240000/bpm));
    });
    observer.observe(label,{childList:true});
  },[counts,bpm*speed/100]);
}
export {panel,button,click,close,photo,open,add,perform};
export async function verify(probes,classic=false){
  await new Promise(r=>server.listen(0,"127.0.0.1",r));
  const baseURL="http://127.0.0.1:"+server.address().port;
  try{
    for(const engine of [chromium,webkit]){
      const browser=await engine.launch();
      try{
        for(const [probe,width,height] of probes){
          const ctx=await browser.newContext({baseURL,viewport:{width,height},reducedMotion:"reduce"});
          try{
            const errors=[];
            await ctx.route("**/*",r=>new URL(r.request().url()).origin===baseURL&&r.request().method()==="GET"?r.continue():r.abort());
            const p=await ctx.newPage();p.on("pageerror",e=>errors.push(e.message));p.setDefaultTimeout(11000);
            if(classic)await p.addInitScript(()=>localStorage.setItem("piano-trainer:motion",JSON.stringify({enabled:false})));
            await p.goto("/");await p.waitForFunction(()=>!!navigator.serviceWorker.controller);
            if(classic)await expect(p.locator("#songTitle")).toBeAttached();
            else await expect(p.locator("#title")).toHaveText("Clair de Lune");
            await probe(p,engine.name());expect(errors).toEqual([]);
          }finally{await ctx.close();}
        }
      }finally{await browser.close();}
    }
  }finally{server.closeAllConnections();server.close();}
}
