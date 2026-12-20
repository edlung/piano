// Run from the repository root against the local DEV server with disposable browser profiles.
import {chromium,webkit,expect} from "@playwright/test";
import {followScore,groupsFor} from "../../apps/web/src/studio/follower.js";
import {entryCheck} from "../../apps/web/src/studio/entry-check.js";
import {writeArrangementMidi} from "../../apps/web/src/midi-writer.js";

const baseURL="http://127.0.0.1:4174";
const button=(p,name)=>p.locator(".studioDialog").getByRole("button",{name,exact:true});
const click=(p,name)=>button(p,name).click();
const home=p=>p.locator("#home").click();
const close=p=>p.locator(".studioClose").click();

function attacks(){
  const note=(pitch,startBeat)=>({pitch,startBeat});
  for(const delay of [.06,.09,.12]){
    const chord=followScore(groupsFor([note(60,0),note(64,0),note(64,1)],b=>b));
    chord.attack([60],0);
    expect(chord.attack([64],delay)).toBeNull();
    expect(chord.position()).toBe(1);
    expect(chord.attack([64],1).index).toBe(1);
    const repeat=followScore(groupsFor([note(64,0),note(64,delay)],b=>b));
    repeat.attack([64],0);
    expect(repeat.attack([64],delay).index).toBe(1);
  }
  const reference=[{beat:0,bar:0,id:"l",hand:"left",pitch:48},{beat:0,bar:0,id:"r",hand:"right",pitch:72}];
  const check=notes=>entryCheck({reference,notes,mode:"practice",hand:"both",pedal:[{beat:0,value:127}]},0,true);
  const left={expectedId:"l",delta:0},right={expectedId:"r",delta:.02};
  expect(check([left]).finger).toBe("right");
  expect(check([right]).finger).toBe("left");
  expect(check([left,right]).ok).toBe(true);
  expect(check([left,{...right,delta:.18}]).text).toContain("поздний");
  expect(check([left,{...right,delta:-.18}]).text).toContain("ранний");
  console.log("Rolled chord and written repeat at 60, 90 and 120 ms, opening chord and pedal OK");
}
attacks();

async function isolated(browser,probe){
  const context=await browser.newContext({baseURL,serviceWorkers:"block",reducedMotion:"reduce",viewport:{width:1280,height:800}});
  const errors=[],denied=[];
  try{
    await context.route("**/*",route=>{
      const r=route.request(),url=new URL(r.url());
      if(url.origin!==baseURL||r.method()!=="GET"){
        denied.push(r.method());
        return route.abort();
      }
      if(url.pathname==="/api/ready")return route.fulfill({json:{version:"2.1.1",status:"ok"}});
      return route.continue();
    });
    const p=await context.newPage();
    p.on("pageerror",e=>errors.push(e.message));
    p.setDefaultTimeout(6000);
    await probe(p);
    expect(errors).toEqual([]);
    expect(denied).toEqual([]);
    console.log(browser.browserType().name(),probe.name,"OK");
  }finally{await context.close();}
}

async function gear(p){
  await p.addInitScript(()=>{
    const access={inputs:new Map(),onstatechange:null};
    function attach(id){
      access.inputs.clear();
      if(id)access.inputs.set(id,{name:id,id,state:"connected"});
      access.onstatechange?.();
    }
    attach("A");
    window.addEventListener("attach",e=>attach(e.detail));
    window.addEventListener("bytes",e=>access.inputs.values().next().value.onmidimessage({data:e.detail}));
    Object.defineProperty(navigator,"requestMIDIAccess",{value:async()=>access});
    for(const [input,output,delay] of [["A","headphones",45],["A","speaker",22],["B","speaker",35]]){
      localStorage.setItem("piano:latency:21:"+JSON.stringify([input,output]),String(delay));
    }
  });
  const attach=id=>p.evaluate(detail=>window.dispatchEvent(new CustomEvent("attach",{detail})),id);
  const send=data=>p.evaluate(detail=>window.dispatchEvent(new CustomEvent("bytes",{detail})),data);
  const load=async()=>{
    await p.goto("/");
    await expect(p.locator("#title")).toHaveText("Clair de Lune");
    await p.locator('[data-panel="midi"]').first().click();
    await expect(p.locator("#midiStatusButton")).toHaveClass(/connected/);
    await home(p);
    await p.locator(".standConfig summary").click();
  };
  await load();
  const cc=p.locator(".standConfig select"),keys=p.locator(".standConfig input");
  await cc.selectOption("81");await keys.uncheck();
  await attach("B");await expect(cc).toHaveValue("0");await expect(keys).toBeChecked();
  await cc.selectOption("82");await attach("A");
  await expect(cc).toHaveValue("81");await expect(keys).not.toBeChecked();
  await click(p,"Устройство");
  const box=p.locator(".deviceTest"),out=box.getByRole("combobox",{name:/Профиль задержки/});
  await expect(p.locator(".studioDialog")).toContainText("Сервер · 2.1.1");
  await expect(p.locator(".academyKicker").first()).toContainText("2.1.0");
  await out.selectOption("headphones");await expect(box).toContainText("Поправка 45 мс");
  await out.selectOption("speaker");await expect(box).toContainText("Поправка 22 мс");
  await send([0xb0,64,127]);await expect(box).toContainText("педаль нажата");
  await attach("B");await expect(box).toContainText("педаль отпущена");
  await click(p,"Мой день");await click(p,"Устройство");
  await expect(box).toContainText("Поправка 35 мс");
  await attach("");await expect(p.locator("#playButton .transportIcon")).toHaveClass(/playIcon/);
  await load();
  await expect(cc).toHaveValue("81");await expect(keys).not.toBeChecked();
  await click(p,"Устройство");await expect(out).toHaveValue("speaker");
  await expect(box).toContainText("Поправка 22 мс");
}

async function interruptedSave(p){
  await p.addInitScript(()=>{
    const original=IDBObjectStore.prototype.put;
    let failed=false;
    window.addEventListener("quota",()=>{failed=true;});
    IDBObjectStore.prototype.put=function(...args){
      if(failed&&this.transaction.db.name==="piano-concert-21"){
        this.transaction.abort();
        throw new DOMException("No space left","QuotaExceededError");
      }
      return original.apply(this,args);
    };
  });
  const open=async()=>{
    await home(p);await click(p,"Репертуар");
    await p.locator(".concert21 summary").first().click();
  };
  await p.goto("/");
  await expect(p.locator("#title")).toHaveText("Clair de Lune");
  const row=pitch=>[{pitch,startBeat:0,durationBeats:1,velocity:80}];
  const midi=writeArrangementMidi({tempoEvents:[{beat:0,bpm:110}]},{leftHand:row(48),rightHand:row(72)});
  await p.locator("#midiFile").setInputFiles({name:"Rain.mid",mimeType:"audio/midi",buffer:Buffer.from(midi)});
  await expect(p.locator("#title")).toHaveText("Rain");await open();
  const tempo=p.locator(".concertItem input[type=number]");
  await tempo.fill("80");await click(p,"Добавить текущую пьесу в программу");
  const saved=p.locator(".concertItem").first();
  await expect(saved).toContainText("Rain · 80 %");
  await p.evaluate(()=>window.dispatchEvent(new Event("quota")));
  await tempo.fill("95");await click(p,"Обновить партию для прогона");
  await expect(p.locator(".concert21")).toContainText("Не удалось сохранить программу");
  await close(p);await p.reload();await expect(p.locator("#title")).toHaveText("Rain");await open();
  await expect(saved).toContainText("Rain · 80 %");
  await expect(button(p,"Начать прогон")).toBeEnabled();
}

for(const engine of [chromium,webkit]){
  const browser=await engine.launch();
  try{for(const probe of [gear,interruptedSave])await isolated(browser,probe);}
  finally{await browser.close();}
}
