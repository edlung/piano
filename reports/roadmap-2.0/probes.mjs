// Run from the root of v1.9.0 against its loopback DEV preview.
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
async function full(p,split){
  await piece(p);await sections(p,split);
  await play(p,btn(p,"Контроль всей песни"),[keys,keys,[48],keys,keys,keys,keys,keys]);
  console.log("split",split,(await p.locator("#resultCard").innerText()).slice(0,490).replaceAll("\n"," | "));
  if(p.context().browser().browserType().name()==="chromium")await capture(p,"split"+split);
}

async function finish(p){
  await piece(p);await sections(p,2,2);
  await play(p,p.locator(".songJourney .primaryButton"),[keys,keys]);
  await play(p,course(p).locator("button").first(),[keys,keys]);
  await expect(course(p)).toContainText("Следующий стык · 2 → 3");
  await play(p,course(p).getByRole("button",{name:"Контроль целиком",exact:true}),Array(8).fill(keys));
  console.log("finish", (await p.locator("#resultCard").innerText()).slice(0,355).replaceAll("\n"," | "));
  await capture(p,"qualified");
  await course(p).getByText("Продолжить позже").click();
  await close(p);await p.reload();await expect(p.locator("#title")).toHaveText("Prelude");
  await home(p);
  console.log("after", (await panel(p).innerText()).slice(0,520).replaceAll("\n"," | "));
  await capture(p,"after");
}
async function day(p){
  await p.clock.setFixedTime(new Date("2026-12-20T10:00:00Z"));
  await piece(p);
  for(const i of [1,3,5]){
    if(i!==1)await arrange(p);
    await range(p,i,i+1);await click(p,"Опора наизусть");
  }
  await close(p);await p.clock.setFixedTime(new Date("2026-12-21T10:00:00Z"));await home(p);
  await p.locator(".timeOptions button").first().click();
  for(const n of [0,1,2]){
    console.log("day",n,(await p.locator(".dayTask").innerText()).slice(0,240).replaceAll("\n"," | "));
    await capture(p,"day"+n);
    if(n===2)break;
    await play(p,p.locator(".dayStart"),[keys,keys]);
    console.log("result",n,(await course(p).innerText()).slice(0,245).replaceAll("\n"," | "));
    await course(p).getByText("На завтра · Мой день").click();
    if(n===0){await close(p);await p.reload();await expect(p.locator("#title")).toHaveText("Prelude");await home(p);}
  }
}

async function discover(p,width=390,height=844){
  await p.setViewportSize({width,height});
  await p.goto("/");await expect(p.locator("#title")).toHaveText("Clair de Lune");
  await p.getByRole("button",{name:"Импорт",exact:true}).click();
  await p.getByRole("button",{name:/Аудиофайл/}).click();
  await p.locator("#openAstra").click();
  await p.locator('[data-song="pop"]').click();
  await expect(btn(p,"Сыграть фразу")).toBeVisible();
  await expect(p.locator(".firstPhrase")).toContainText("Гибрид");
  const count=await panel(p).getByRole("button").count();
  const next=await btn(p,"Сыграть фразу").boundingBox();
  console.log(width,"studio buttons exposed",count,"play bottom",Math.round(next.y+next.height),
    "viewport",height,"body heights",await p.locator(".studioPanel").evaluate(el=>[el.clientHeight,el.scrollHeight,el.parentElement.clientHeight,el.parentElement.scrollHeight]));
  await capture(p,"first"+width);
  if(width===390){
    const start=panel(p).getByRole("heading",{name:"Версия для пианино",exact:true});
    await start.focus();
    const route=[];
    for(let i=1;i<=110;i++){
      await p.keyboard.press("Tab");
      const text=await p.locator(":focus").evaluate(el=>el.getAttribute("aria-label")||el.textContent.trim().slice(0,32));
      if(["Сыграть фразу","Экспорт","Сохранить в библиотеке","Скачать MIDI"].includes(text))route.push([i,text]);
      if(text==="Скачать MIDI")break;
    }
    console.log("sequential Tab from heading",JSON.stringify(route));
    await start.focus();
    for(let i=1;i<=25;i++){
      await p.keyboard.press("Tab");
      if(await btn(p,"Экспорт").evaluate(el=>el===document.activeElement)){
        await p.keyboard.press("Enter");
        for(let j=1;j<=10;j++){
          await p.keyboard.press("Tab");
          if(await btn(p,"Сохранить в библиотеке").evaluate(el=>el===document.activeElement)){
            console.log("export shortcut to save",i,"Tab + Enter +",j,"Tab");
            break;
          }
        }
        break;
      }
    }
    await p.keyboard.press("Escape");
    if(!(await btn(p,"Сыграть фразу").isVisible())){await home(p);await arrange(p);}
  }
  await click(p,"Сыграть фразу");
  await expect(p.locator("#waitPrompt")).toContainText(/.+/);
  console.log(width,"first note", (await p.locator("#waitPrompt").innerText()).slice(0,80));
}
for(const engine of [chromium,webkit]){
  const browser=await engine.launch();
  try{
    console.log(engine.name());
    if(engine===chromium){
      for(const [w,h] of [[320,660],[390,844],[768,1024],[1280,800]])
        await isolated(browser,p=>discover(p,w,h));
      await isolated(browser,day);
      await isolated(browser,finish);
    }
    for(const split of [2,3])await isolated(browser,p=>full(p,split));
  }finally{await browser.close();}
}
