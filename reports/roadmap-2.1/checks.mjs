// Observations for tag v2.0.0. Use disposable profiles, loopback and invented notes only.
import {chromium,webkit,expect} from "@playwright/test";
import {writeArrangementMidi} from "../../apps/web/src/midi-writer.js";
import {recentGoal,recordControl,targetFor} from "../../apps/web/src/studio/performance-goal.js";
import {followScore,groupsFor} from "../../apps/web/src/studio/follower.js";
import {mergeClock,spent} from "../../apps/web/src/studio/practice-clock.js";

const baseURL="http://127.0.0.1:4174";
const panel=p=>p.locator(".studioDialog");
const button=(p,name)=>panel(p).getByRole("button",{name,exact:true});
const click=(p,name)=>button(p,name).click();
const home=p=>p.locator("#home").click();
const close=p=>p.locator(".studioClose").click();
const date=(p,day)=>p.clock.setFixedTime(new Date("2026-11-"+day+"T13:00:00Z"));
const capture=async(p,name)=>{
  if(process.env.PROBE_DIR)await p.screenshot({path:process.env.PROBE_DIR+"/"+name+".png"});
};
async function isolated(browser,check){
  const context=await browser.newContext({baseURL,serviceWorkers:"block",reducedMotion:"reduce",
    viewport:{width:390,height:844},timezoneId:"UTC"});
  const denied=[],errors=[];
  try{
    await context.route("**/*",route=>{
      const r=route.request();
      if(r.method()==="GET"&&new URL(r.url()).origin===baseURL)return route.continue();
      denied.push(r.method());return route.abort();
    });
    const p=await context.newPage();p.setDefaultTimeout(6000);
    p.on("pageerror",e=>errors.push(e.message));
    await date(p,10);await p.goto("/");
    await expect(p.locator("#title")).toHaveText("Clair de Lune");
    const notes=pitch=>Array.from({length:4},(_,i)=>({pitch,startBeat:4*i,durationBeats:1,velocity:90}));
    const midi=writeArrangementMidi({tempoEvents:[{beat:0,bpm:158}]},{leftHand:notes(48),rightHand:notes(72)});
    await p.locator("#midiFile").setInputFiles({name:"Prelude.mid",mimeType:"audio/midi",buffer:Buffer.from(midi)});
    await expect(p.locator("#title")).toHaveText("Prelude");
    await home(p);await click(p,"Запись");await click(p,"Сделать версию для пианино");
    await expect(p.locator(".firstPhrase")).toBeVisible();
    await click(p,"Звучание");await panel(p).getByRole("combobox",{name:"Стартовый темп"}).selectOption("12");
    await check(p,browser.browserType().name());
    expect(errors).toEqual([]);expect(denied).toEqual([]);
  }finally{await context.close();}
}
async function thirdDay(p,browser){
  await p.locator(".concertGoal summary").click();
  await p.locator(".concertGoal select").first().selectOption("reading");
  await p.locator(".concertGoal input[type=date]").fill("2026-11-13");
  await panel(p).getByLabel("Обязательные вступления по номерам тактов").fill("3");
  await click(p,"Сохранить цель");
  for(const day of [10,11,12]){
    await date(p,day);
    const play=button(p,"Исполнить для цели");
    if(!await play.isVisible())await p.locator(".concertGoal summary").click();
    await play.evaluate((el,day)=>{
      const zero=performance.now();
      el.click();
      for(let i=0;i<4;i++)setTimeout(()=>{
        for(const n of (day===12&&i===2?[48]:[48,72])){
          const key=document.querySelector('.key[data-pitch="'+n+'"]');
          for(const type of ["pointerdown","pointerup"])
            key.dispatchEvent(new PointerEvent(type,{pointerId:n,bubbles:true}));
        }
      },Math.max(0,zero+25+i*240000/158-performance.now()));
    },day);
    const course=p.locator(".phraseCourse");
    await expect(course).toBeVisible({timeout:14500});
    const outcome=await course.innerText();
    if(day<12)expect(outcome).toContain("Песня сыграна целиком");
    else {
      expect(outcome).toContain("Такт 3 · пропущена мелодия · C5");
      expect(outcome).toContain("Повторить вход");
      console.log(browser,"last control",outcome.split("\n").slice(0,3).join(" | "));
    }
    if(day===12)await capture(p,browser+"-miss");
    await course.getByText(day===10?"Завершить · Мой день":day===11?"В репертуар":"Продолжить позже",{exact:true}).click();
    const summary=p.locator(".goalSummary");
    await expect(summary).toBeVisible();
    console.log(browser,day,"home",(await summary.innerText()).replaceAll("\n"," · "));
    if(day<12)await click(p,"Открыть цель пьесы");
    else{
      const hero=await p.locator(".dayHero").innerText();
      console.log(browser,"day lead",hero.replaceAll("\n"," ").slice(0,380));
      await capture(p,browser+"-home");
      await summary.scrollIntoViewIfNeeded();
      await capture(p,browser+"-detail");
    }
  }
}
async function stand(p,browser){
  await close(p);await home(p);
  const setup=p.locator(".standConfig");
  await setup.locator("summary").click();
  await setup.locator("select").selectOption("81");
  await setup.locator("input").uncheck();
  const values=async()=>[await setup.locator("select").inputValue(),await setup.locator("input").isChecked()];
  console.log(browser,"stand set",await values());
  await close(p);await p.reload();
  await expect(p.locator("#title")).toHaveText("Prelude");await home(p);
  await setup.locator("summary").click();
  console.log(browser,"stand reload",await values());
  await click(p,"Устройство");
  console.log(browser,"device version",await panel(p).locator(".academyLead .academyKicker").first().innerText());
}
async function duet(p,browser,listen){
  await p.locator(".concertGoal summary").click();
  await p.locator(".concertGoal select").first().selectOption("reading");
  await click(p,"Сохранить цель");
  await close(p);await home(p);
  await p.locator(".timeOptions button").first().click();
  await p.locator(".lessonTimerPrefs summary").click();
  await p.getByLabel("Учитывать прослушивание",{exact:true}).setChecked(listen);
  await p.locator(".dayStart").click();
  await expect(p.locator(".phraseCourse")).toBeVisible({timeout:15500});
  await p.locator(".phraseCourse").getByText("Продолжить позже",{exact:true}).click();
  await close(p);
  const read=()=>p.evaluate(()=>{
    const key=Object.keys(localStorage).find(k=>k.startsWith("piano:active:2:")&&!k.endsWith(":prefs"));
    const c=JSON.parse(localStorage.getItem(key));
    return {id:c.id,listen:c.listen,closed:!!c.closed,ms:c.spans.reduce((x,s)=>x+s.to-s.from,0),types:c.spans.map(s=>s.source)};
  });
  const before=await read();
  await p.locator("#practice").click();
  await p.getByText("Дуэт · Игра с другой рукой",{exact:true}).click();
  await click(p,"Репетировать со мной");
  for(let i=0;i<4;i++){
    if(i)await p.waitForTimeout(1450);
    await p.locator(".followKeys button").first().click();
  }
  await expect(p.locator(".followPanel")).toContainText("Репетиция завершена");
  await click(p,"Закрыть репетицию");
  const after=await read();
  expect(before.id).toBe(after.id);expect(before.listen).toBe(listen);
  expect(before.closed||after.closed).toBe(false);
  console.log(browser,"listen",listen,"added ms",after.ms-before.ms,after.types);
}
function longHistory(){
  const goal=targetFor({reading:true,entries:[2]},{full:"example",mode:"local",level:0,span:9,tempo:100},4);
  let plan;
  for(let i=1;i<=82;i++){
    const success=i<=2;
    const take={goal:goal.id,target:100,complete:true,qualified:success,reading:true,
      reason:success?"Все ноты на месте":"Такт 3 · C5",missedBar:success?undefined:2};
    const result={hits:success?8:7,expected:8,accuracy:success?100:88,extras:0,
      insight:{mode:"practice",hand:"both",rhythm:100}};
    const day="2026-11-"+(i===1?10:i===2?11:12);
    plan=recordControl(plan,take,result,day,i,"id"+i);
    if([2,3,80,81,82].includes(i)){
      const state=recentGoal(plan);
      console.log(i,"kept",state.rows.length,"wins",state.wins.length,"label",state.label);
    }
  }
}
function chord(){
  const groups=groupsFor([{pitch:60,startBeat:0},{pitch:64,startBeat:0},{pitch:64,startBeat:1}],beat=>beat);
  for(const gap of [.060,.090]){
    const score=followScore(groups);
    score.attack([60],0);score.attack([64],gap);
    console.log("rolled dyad at",gap,"s; next E4 due at 1 s; position",score.position(),"/",groups.length);
  }
}
function fragmented(){
  const spans=Array.from({length:1025},(_,i)=>({id:String(i),from:i*2000,to:i*2000+1000,source:"play"}));
  const raw={id:"one",at:1,minutes:20,spans};
  console.log("stress before/after merge (s)",spent(raw),spent(mergeClock(raw,{...raw,spans:[]})));
}
longHistory();chord();fragmented();
for(const engine of [chromium,webkit]){
  const browser=await engine.launch();
  try{
    await isolated(browser,stand);
    await isolated(browser,thirdDay);
    for(const listen of [false,true])await isolated(browser,(p,name)=>duet(p,name,listen));
  }finally{await browser.close();}
}
