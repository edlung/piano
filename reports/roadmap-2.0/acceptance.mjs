// Run from the root of v2.0.0 against its loopback DEV preview.
// Use only synthetic notes and fresh, anonymous browser contexts.
import {chromium,webkit,expect} from "@playwright/test";
import {writeArrangementMidi} from "../../apps/web/src/midi-writer.js";
const baseURL="http://127.0.0.1:4174", out=process.env.PROBE_DIR;
const panel=p=>p.locator(".studioDialog");
const btn=(p,name)=>panel(p).getByRole("button",{name,exact:true});
const click=(p,name)=>btn(p,name).click();
const field=(p,name)=>panel(p).getByLabel(name,{exact:true});
const close=p=>p.locator(".studioClose").click();
const course=p=>p.locator(".phraseCourse");
const home=p=>p.locator("#home").click();
const keys=[48,72];
async function capture(p,name){
  if(out)await p.screenshot({path:out+"/"+name+".png"});
}
async function isolated(browser,check){
  const c=await browser.newContext({baseURL,serviceWorkers:"block",reducedMotion:"reduce",viewport:{width:390,height:844}});
  const denied=[],errors=[];
  try{
    await c.route("**/*",route=>{
      const r=route.request();
      if(r.method()==="GET"&&new URL(r.url()).origin===baseURL)return route.continue();
      denied.push(r.method());return route.abort();
    });
    const p=await c.newPage();p.setDefaultTimeout(9000);
    p.on("pageerror",e=>errors.push(e.message));
    await check(p);
    expect(errors).toEqual([]);expect(denied).toEqual([]);
  }finally{await c.close();}
}
async function arrange(p){
  await click(p,"Запись");await click(p,"Сделать версию для пианино");
  await expect(p.locator(".firstPhrase")).toBeVisible();
}
async function piece(p,bars=8){
  await p.goto("/");
  await expect(p.locator("#title")).toHaveText("Clair de Lune");
  const notes=pitch=>Array.from({length:bars},(_,i)=>({pitch,startBeat:4*i,durationBeats:1,velocity:90}));
  const midi=writeArrangementMidi({tempoEvents:[{beat:0,bpm:158}]},{leftHand:notes(48),rightHand:notes(72)});
  await p.locator("#midiFile").setInputFiles({name:"Prelude.mid",mimeType:"audio/midi",buffer:Buffer.from(midi)});
  await expect(p.locator("#title")).toHaveText("Prelude");
  await home(p);await arrange(p);await click(p,"Звучание");
  await panel(p).getByRole("combobox",{name:"Стартовый темп"}).selectOption("12");
}
async function range(p,first,last){
  await field(p,"С такта").fill("1");
  await field(p,"По такт").fill(String(last));
  await field(p,"С такта").fill(String(first));
}
async function sections(p,split=2,last=8){
  for(const [i,j,name] of [[1,1,"Вступление"],[2,2,"Куплет"],[3,5,"Припев"],[6,8,"Кода"]]){
    await range(p,i,j);await field(p,"Название выбранной фразы").fill(name);await click(p,"Сохранить фразу");
  }
  await click(p,"По частям");
  for(const [i,value] of [1,split,last].entries())await p.locator(".songJourney input").nth(i).fill(String(value));
}
async function play(p,trigger,notes){
  await trigger.evaluate((button,rows)=>{
    const start=performance.now();
    button.click();
    rows.forEach((keys,i)=>setTimeout(()=>{
      for(const n of keys){
        const key=document.querySelector('.key[data-pitch="'+n+'"]');
        for(const type of ["pointerdown","pointerup"])
          key.dispatchEvent(new PointerEvent(type,{pointerId:n,bubbles:true}));
      }
    },Math.max(0,start+25+i*240000/158-performance.now())));
  },notes);
  await expect(course(p)).toBeVisible({timeout:21000});
}

const dates=(p,day)=>p.clock.setFixedTime(new Date("2026-11-"+day+"T13:00:00Z"));
async function three(p){
  await dates(p,10);await piece(p);
  for(const i of [1,3,5]){
    if(i!==1)await arrange(p);
    await range(p,i,i+1);await click(p,"Опора наизусть");
  }
  await close(p);await dates(p,11);await home(p);
  await p.locator(".timeOptions button").first().click();
  let trigger=p.locator(".dayStart");
  const info=[];
  for(const n of [0,1,2]){
    const label=await trigger.innerText();
    console.log("trigger",n,label);
    await play(p,trigger,[keys,keys]);
    await expect(course(p)).toContainText("Урок пройден");
    const t=await p.evaluate(()=>Object.keys(localStorage).find(k=>k.startsWith("piano:active:2:")));
    const x=await p.evaluate(k=>JSON.parse(localStorage.getItem(k)),t);
    const ticks=x.spans.reduce((s,x)=>s+x.to-x.from,0);
    info.push([x.id,ticks]);console.log("blocks",x.spans.length,"ms",ticks);
    if(n===0){
      await course(p).getByText("На завтра · Мой день").click();
      await close(p);await p.reload();await expect(p.locator("#title")).toHaveText("Prelude");await home(p);
      await expect(p.locator(".dayStart")).toContainText("Продолжить · осталось");
    }else if(n===1)trigger=course(p).locator("button").first();
  }
  expect(new Set(info.map(([id])=>id)).size).toBe(1);
  expect(info[1][1]-info[0][1]).toBeGreaterThan(1000);
  expect(info[2][1]-info[1][1]).toBeGreaterThan(1000);
  await course(p).getByText("На завтра · Мой день").click();
  console.log("summary",await p.locator(".lessonBalance").innerText());
  await capture(p,"session");
  await click(p,"Завершить сейчас");
  await expect(p.locator(".lessonBalance")).toContainText("Занятие завершено");
}
async function proof(p){
  await dates(p,10);await piece(p,4);
  await p.locator(".concertGoal summary").click();
  await p.locator(".concertGoal select").first().selectOption("reading");
  await click(p,"Сохранить цель");
  for(const day of [10,10,11]){
    await dates(p,day);
    if(!await btn(p,"Исполнить для цели").isVisible())await p.locator(".concertGoal summary").click();
    await play(p,btn(p,"Исполнить для цели"),Array(4).fill(keys));
    await expect(p.locator("#resultCard")).toContainText("Цель достигнута");
    await course(p).getByText(day===11?"В репертуар":"Завершить · Мой день",{exact:true}).click();
    await expect(p.locator(".goalSummary")).toContainText(day===11?"Подтверждено в другой день":"Цель достигнута");
    console.log(day,(await p.locator(".goalSummary").textContent()).slice(0,126));
    if(day===10)await click(p,"Открыть цель пьесы");
    else await capture(p,"confirmed");
  }
}

async function testSound(p){
  await p.addInitScript(()=>{
    const connect=AudioNode.prototype.connect;
    AudioNode.prototype.connect=function(dest,...more){
      if(dest instanceof AudioDestinationNode&&this instanceof GainNode){
        const meter=this.context.createAnalyser();
        meter.fftSize=1024;
        connect.call(this,meter);
        const samples=new Float32Array(1024);
        window.peak=()=>{meter.getFloatTimeDomainData(samples);return Math.max(...samples.map(Math.abs));};
      }
      return connect.call(this,dest,...more);
    };
  });
  await p.goto("/");await expect(p.locator("#title")).toHaveText("Clair de Lune");
  const note=(pitch,startBeat,durationBeats)=>({pitch,startBeat,durationBeats,velocity:104});
  const midi=writeArrangementMidi({tempoEvents:[{beat:0,bpm:120}]},{
    rightHand:[note(72,0,1),note(74,7,1)],leftHand:[note(48,3,2),note(45,6,1)]});
  await p.locator("#midiFile").setInputFiles({name:"Test.mid",mimeType:"audio/midi",buffer:Buffer.from(midi)});
  await expect(p.locator("#title")).toHaveText("Test");
  await p.locator("#practice").click();
  await p.getByText("Дуэт · Игра с другой рукой",{exact:true}).click();
  await click(p,"Играть правой рукой");
  const peak=()=>p.evaluate(()=>window.peak?.()??0);
  await click(p,"Репетировать со мной");
  await p.locator(".followKeys button").first().click();
  await expect.poll(peak,{timeout:1100}).toBeGreaterThan(.0005);
  await expect.poll(peak,{timeout:1300}).toBeLessThan(.00001);
  // Only a partner note can sound here. The student's first attack ended.
  await expect.poll(peak,{timeout:3400,intervals:[40]}).toBeGreaterThan(.0005);
  console.log("partner peak",await peak());
  await click(p,"Закрыть репетицию");
  await expect.poll(peak,{timeout:1000}).toBeLessThan(.00001);
  await p.waitForTimeout(2000);expect(await peak()).toBeLessThan(.00001);
  console.log("silent after closing with a pending second bass note");
}

async function control(p,split,mandatory){
  await piece(p);
  if(mandatory){
    await p.locator(".concertGoal summary").click();
    await field(p,"Обязательные вступления по номерам тактов").fill("3");
    await click(p,"Сохранить цель");
  }
  await sections(p,split);
  await play(p,btn(p,"Контроль всей песни"),[keys,keys,[48],keys,keys,keys,keys,keys]);
  await expect(p.locator("#resultAccuracy")).toHaveText("94 %");
  await expect(p.locator("#resultCounts")).toContainText("Верно 15");
  await expect(course(p)).toContainText("Такт 3");
  if(mandatory){
    await expect(course(p)).toContainText("C5");
    await expect(course(p)).toContainText("Повторить вход");
    await expect(p.locator("#resultCard")).not.toContainText("Цель достигнута");
  }else{
    await expect(course(p)).toContainText("Песня сыграна целиком");
    await expect(p.locator("#resultCard")).toContainText("Цель достигнута");
    await expect(course(p)).not.toContainText("Повторим");
  }
  const last=await p.evaluate(()=>JSON.parse(localStorage.getItem("piano-trainer:history:v1")).at(-1));
  expect(last.attemptId).toBe(last.insight.recital.id);
  expect(last.insight.recital.qualified).toBe(!mandatory);
  expect(last.insight.recital.rules).toBe(2);
  console.log("15/16, split",split,"required",mandatory,"grade",last.insight.recital.label);
  await capture(p,(mandatory?"required":"general")+split);
  await course(p).getByText("Продолжить позже",{exact:true}).click();
  await expect(p.locator(".goalSummary")).toContainText(mandatory?"Такт 3":"Цель достигнута");
}
async function storageTest(p){
  await p.addInitScript(()=>{
    const put=IDBObjectStore.prototype.put;
    IDBObjectStore.prototype.put=function(...args){
      if(this.transaction.db.name==="piano-performances")throw new DOMException("Simulated full disk","QuotaExceededError");
      return put.apply(this,args);
    };
  });
  await piece(p,4);
  await p.locator(".concertGoal summary").click();
  await play(p,btn(p,"Исполнить для цели"),Array(4).fill(keys));
  await expect(p.locator("#resultCard")).toContainText("Цель достигнута");
  const count=()=>p.evaluate(()=>JSON.parse(localStorage.getItem("piano-trainer:history:v1")).length);
  const before=await count();
  await course(p).getByText("Сохранить исполнение",{exact:true}).click();
  const download=p.waitForEvent("download");
  await course(p).getByText("Скачать дубль MIDI",{exact:true}).click();
  const file=await download;expect(file.suggestedFilename()).toBe("performance.mid");
  const data=readFileSync(await file.path());
  expect(data.subarray(0,4).toString()).toBe("MThd");
  expect(data.length).toBeGreaterThan(40);
  expect(await count()).toBe(before);
  await course(p).getByText("Завершить · Мой день",{exact:true}).click();
  await close(p);await p.reload();await expect(p.locator("#title")).toHaveText("Prelude");await home(p);
  await expect(p.locator(".goalSummary")).toContainText("Цель достигнута");
  expect(await count()).toBe(before);
  console.log("quota fallback",data.length,"MIDI bytes, one result after reload");
}
import {readFileSync} from "node:fs";
for(const engine of [chromium,webkit]){
  const browser=await engine.launch();
  console.log(engine.name());
  try{
    await isolated(browser,three);
    await isolated(browser,proof);
    await isolated(browser,testSound);
    await isolated(browser,storageTest);
    for(const split of [2,3])for(const required of [false,true])
      await isolated(browser,p=>control(p,split,required));
  }finally{await browser.close();}
}
