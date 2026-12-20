import {test,expect} from "@playwright/test";
import {writeArrangementMidi} from "../../apps/web/src/midi-writer.js";

test.use({viewport:{width:390,height:844},reducedMotion:"reduce",timezoneId:"UTC"});
async function prepare(p){
  await p.goto("/");await expect(p.locator("#title")).toHaveText("Clair de Lune");
  const part=pitch=>[0,4,8].map(startBeat=>({pitch,startBeat,durationBeats:1,velocity:80}));
  const data=writeArrangementMidi({tempoEvents:[{beat:0,bpm:158}]},{leftHand:part(48),rightHand:part(72)});
  await p.locator("#midiFile").setInputFiles({name:"Luna.mid",mimeType:"audio/midi",buffer:Buffer.from(data)});
  await expect(p.locator("#title")).toHaveText("Luna");
  await p.locator("#home").click();
  await click(p,"Репертуар");await p.locator(".concert21 summary").first().click();
  await p.locator(".concertItem input[type=number]").fill("100");
  await p.locator(".concertItem input[type=checkbox]").uncheck();
  await click(p,"Добавить текущую пьесу в программу");
  await p.locator(".keyboardJourney > summary").first().click();
  await p.locator(".chainRoute summary").click();
}
const click=(p,name)=>p.locator(".studioDialog").getByRole("button",{name,exact:true}).click();
for(const miss of [false,true])test("27 · recovery "+(miss?"retries the missed entrance":"returns to the phrase"),async({page:p})=>{
  await prepare(p);
  await click(p,"Играть дальше");
  const notes=p.locator(".stageNotes");
  await expect(notes).toHaveText("Вход в такте 2");
  await p.locator(".stageKeys").evaluate((keys,skip)=>{
    const label=document.querySelector(".stagePlay strong");
    const watch=new MutationObserver(()=>{
      if(!label.textContent.includes("Такт 1"))return;
      watch.disconnect();
      for(const i of [0,1,2]){
        if(skip&&i===1)continue;
        setTimeout(()=>{
          for(const b of keys.querySelectorAll("button"))if(["C3","C5"].includes(b.innerText))b.click();
        },i*240000/158);
      }
    });
    watch.observe(label,{childList:true});
  },miss);
  const primary=p.locator(".sectionRoute button.primaryButton");
  await expect(primary).toHaveCount(1,{timeout:15000});
  await expect(primary).toHaveText(miss?"Играть дальше · такт 2":"Вернуться к фразе");
  await expect(primary).toBeInViewport();
  if(miss){
    await primary.click();
    await expect(notes).toHaveText("Вход в такте 2");
    await click(p,"Остановить исполнение");
    await expect(p.locator(".partVerdict")).toContainText("Место сохранено");
  }else{
    await click(p,"Повторить без ориентира");
    await expect(notes).toHaveText("Наизусть");
    await click(p,"Остановить исполнение");
  }
});
test("27 · no temporary start during a slow IndexedDB read",async({page:p})=>{
  await prepare(p);
  await click(p,"Играть дальше");
  await click(p,"Остановить исполнение");await expect(p.locator(".partVerdict")).toBeVisible();
  await p.locator(".studioClose").click();
  await p.evaluate(()=>{
    const get=IDBObjectStore.prototype.get;
    IDBObjectStore.prototype.get=function(...params){
      const result=get.apply(this,params);
      if(this.transaction.db.name==="piano-concert-21"){
        const tx=this.transaction;
        const setter=Object.getOwnPropertyDescriptor(IDBTransaction.prototype,"oncomplete").set;
        Object.defineProperty(tx,"oncomplete",{set(fn){setter.call(tx,(ev)=>setTimeout(()=>fn.call(tx,ev),2000));}});
      }
      return result;
    };
  });
  await p.locator("#home").click();
  await expect(p.locator(".dayTask")).toContainText("Открываем");
  await expect(p.locator(".dayTask .dayStart")).toHaveCount(0);
  await expect(p.locator(".dayTask .dayStart")).toHaveText("Играть дальше");
});
