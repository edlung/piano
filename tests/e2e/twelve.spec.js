import {test,expect} from "@playwright/test";
import {writeArrangementMidi} from "../../apps/web/src/midi-writer.js";

const cursor=p=>p.evaluate(()=>JSON.parse(localStorage.getItem("piano:diary:1:local")||"{}").cursor);
const history=p=>p.evaluate(()=>JSON.parse(localStorage.getItem("piano-trainer:history:v1")||"[]"));
const key=(p,n)=>p.locator('.key[data-pitch="'+n+'"]');
const input=(p,n)=>key(p,n).evaluate(el=>{
  for(const t of ["pointerdown","pointerup"])el.dispatchEvent(new PointerEvent(t,{bubbles:true,pointerId:12}));
});
const note=async(p,n=60)=>{
  await expect(key(p,n)).toHaveClass(/waitTarget/);
  await input(p,n);
};
const start=async p=>{
  await p.locator("#home").click();
  await p.locator(".dayStart").click();
  await expect(p.locator(".key.waitTarget")).toHaveCount(1);
};
function file(pitches=[60,62,64,65],name="Etude",bpm=100){
  const rightHand=pitches.map((pitch,startBeat)=>({pitch,startBeat,durationBeats:.94,velocity:79}));
  return {name:name+".mid",mimeType:"audio/midi",buffer:Buffer.from(writeArrangementMidi(
    {tempoEvents:[{beat:0,bpm}]},{leftHand:[],rightHand}
  ))};
}
async function open(p,midi=file()){
  await p.locator("#midiFile").setInputFiles(midi);
  await expect(p.locator("#title")).toHaveText(midi.name.replace(".mid",""));
}
test.beforeEach(async({page})=>{
  await page.emulateMedia({reducedMotion:"reduce"});
  await page.goto("/");
  await expect(page.locator("#title")).toHaveText("Clair de Lune");
});

for(const trigger of ["click","enter"])test("one daily retry via "+trigger+" advances both records once",async({page:p})=>{
  await start(p);await input(p,67);await note(p);
  await expect(p.locator(".dayNext")).toContainText("Повторить");
  await expect(p.locator(".dayNext")).toBeFocused({timeout:1200});
  await expect(p.locator("#resultRetryButton")).not.toBeVisible();
  await expect(p.locator("#resultTitle")).not.toHaveText("Отлично!");
  expect((await cursor(p)).index).toBe(1);
  if(trigger==="enter")await p.keyboard.press("Enter");else await p.locator(".dayNext").click();
  await note(p);
  await expect(p.locator(".dayNext")).toContainText("Три пальца");
  expect((await cursor(p)).index).toBe(2);
  const rows=await history(p);
  expect(rows).toHaveLength(2);
  expect(rows[1].session).toBe(rows[0].session);
  await p.reload();
  await p.locator("#home").click();
  await expect(p.locator(".dayTask")).toContainText("ШАГ 2",{ignoreCase:true});
  await expect(p.locator(".courseEntry")).toContainText("шаг 2",{ignoreCase:true});
});

test("twelve extras cannot earn full praise",async({page:p})=>{
  await open(p);await p.locator("#learn").click();
  for(const n of [60,62,64,65]){
    await expect(key(p,n)).toHaveClass(/waitTarget/);
    for(let i=0;i<3;i++)await input(p,67);
    await note(p,n);
  }
  await expect(p.locator("#resultCounts")).toContainText("Лишние 12");
  await expect(p.locator("#resultTitle")).not.toHaveText("Отлично!",{timeout:1200});
  await expect(p.locator("#resultAccuracy")).toHaveText("4 из 4");
  await expect(p.locator("#resultStars .off").first()).toBeAttached();
  expect((await history(p))[0].block).toBe("free");
});

test("same MIDI under a new name retains progress, copies stay separate",async({page:p})=>{
  await open(p);await p.locator("#learn").click();
  for(const n of [60,62,64,65])await note(p,n);
  await expect(p.locator("#resultCard")).toBeVisible();
  await p.locator("#resultCloseButton").click();
  await open(p,file([71,72],"Interlude"));
  const again=async()=>{await p.locator("#midiFile").setInputFiles(file(undefined,"Renamed"));};
  await again();
  const prompt=p.locator("#sameMidi");
  await expect(prompt).toBeVisible({timeout:1800});
  await prompt.getByRole("button",{name:"Продолжить"}).click();
  await expect(p.locator("#title")).toHaveText("Etude");
  await expect(p.locator("#attemptCount")).toHaveText("1");
  await expect(p.locator("#bestChunkValue")).toHaveText("100 %");
  await again();await prompt.getByText("Открыть как копию").click();
  await expect(p.locator("#title")).toHaveText("Renamed");
  await expect(p.locator("#attemptCount")).toHaveText("0");
  await open(p,file([67,69,71,72]));
  await expect(prompt).not.toBeVisible();
  await expect(p.locator("#attemptCount")).toHaveText("0");
  expect(await history(p)).toHaveLength(1);
});

for(const [speed,gap] of [[100,700],[100,500],[50,500]])test("wait accepts separate C4 attacks "+speed+"/"+gap,async({page:p})=>{
  await open(p,file(Array(12).fill(60)));
  await p.locator("#tempoSlider").evaluate((el,v)=>{/** @type {HTMLInputElement} */(el).value=String(v);el.dispatchEvent(new Event("input",{bubbles:true}));},speed);
  await p.locator("#learn").click();await expect(key(p,60)).toHaveClass(/waitTarget/);
  await key(p,60).evaluate(async(el,interval)=>{
    for(let i=0;i<12;i++){
      if(i)await new Promise(r=>setTimeout(r,interval));
      for(const t of ["pointerdown","pointerup"])el.dispatchEvent(new PointerEvent(t,{bubbles:true,pointerId:2}));
    }
  },gap);
  await expect(p.locator("#resultCounts")).toHaveText("Верно 12 · Пропущено 0 · Лишние 0",{timeout:1500});
});

// Inspect the untouched viewport. Playwright.click() would scroll the card.
async function readyToPress(el) {
  await expect(el).toBeInViewport({ratio:.99});
  await expect.poll(()=>el.evaluate(b=>{
    const r=b.getBoundingClientRect();
    return b.contains(document.elementFromPoint(r.left+r.width/2,r.top+r.height/2));
  })).toBe(true);
}
for(const [width,height] of [[320,640],[390,844],[844,390],[820,1180],[1366,820]]){
  for(const motion of ["reduce","no-preference"]) {
    test("start and continue without scrolling "+width+" "+motion,async({page:p})=>{
      await p.setViewportSize({width,height});
      await p.emulateMedia({reducedMotion:/** @type {"reduce"|"no-preference"} */(motion)});
      await p.reload();
      await readyToPress(p.locator("#lessonLaunch"));
      await p.locator("#home").click();
      await readyToPress(p.locator(".dayStart"));
      await p.locator(".dayStart").click();
      await note(p);
      await readyToPress(p.locator(".dayNext"));
      await p.reload();
      const quick=p.locator("#lessonLaunch");
      await expect(quick).toContainText("Три пальца");
      await readyToPress(quick);
      await quick.click();
      await expect(p.locator("#title")).toHaveText("Три пальца");
      for(const n of [60,62,64,62,60])await note(p,n);
      await expect(p.locator(".dayNext")).toContainText("Пять ступеней");
      await p.locator(".dayOutcome").getByText("Завершить занятие").click();
      await expect(p.locator(".daySummary")).toContainText("Завершено блоков · 2");
    });
  }
}

test("five minute session offers bars 5–8 and keeps an early finish",async({page:p})=>{
  test.setTimeout(50000);
  const notes=Array.from({length:16},(_,i)=>[60,62,64,65][i%4]);
  await open(p,file([...notes,...notes],"EightBars",120));
  await p.locator("#home").click();
  await p.getByText("Сегодня меньше времени").click();
  await p.locator(".dayLengths").getByText("5 мин",{exact:true}).click();
  await p.locator(".dayStart").click();
  for(const n of notes)await note(p,n);
  await p.locator(".dayNext").click();
  await p.waitForFunction(()=>document.querySelector("#practiceSummary")?.textContent.includes("Играем"));
  await p.evaluate(async pitches=>{
    const start=performance.now();
    for(const [i,n] of pitches.entries()) {
      const wait=start+500*i-performance.now();
      if(wait>0)await new Promise(r=>setTimeout(r,wait));
      const k=document.querySelector('.key[data-pitch="'+n+'"]');
      for(const type of ["pointerdown","pointerup"])k.dispatchEvent(new PointerEvent(type,{bubbles:true,pointerId:1}));
    }
  },notes);
  await expect(p.locator(".dayNext")).toContainText("Такты 5–8");
  const row=await cursor(p);
  expect(row).toMatchObject({minutes:5,first:4,last:7,steps:2,closed:false});
  // The diary records playing time. The session also budgets a four-beat
  // count-in at 120 bpm. Compare after rounding the combined intervals.
  const played=(await history(p)).reduce((sum,r)=>sum+r.seconds,0);
  expect(played).toBeGreaterThanOrEqual(8);
  expect(Math.abs(row.elapsed-played-2)).toBeLessThanOrEqual(1);
  expect(row.elapsed).toBeGreaterThanOrEqual(10);
  expect(row.elapsed).toBeLessThan(50);
  await p.locator(".dayOutcome").getByText("Завершить занятие").click();
  await expect(p.locator(".daySummary")).toContainText("По вашему выбору");
  await expect(p.locator(".daySummary")).toContainText("такты 5–8");
  expect((await cursor(p)).closed).toBe(true);
  expect((await history(p)).map(r=>r.dayGoal)).toEqual([5,5]);
});

test("first lesson, enlarged keys and rotation keep the note and step",async({page:p})=>{
  await p.setViewportSize({width:320,height:640});
  await p.locator("#lessonLaunch").click();
  await expect(p.locator("#waitPrompt")).toContainText("большой палец");
  const pitch=key(p,60);
  const size=(await pitch.boundingBox()).width;
  await p.locator("#waitPrompt").click();
  await expect.poll(async()=>(await pitch.boundingBox()).width).toBeGreaterThan(size*1.5);
  await p.setViewportSize({width:844,height:390});
  await note(p);
  await expect(p.locator(".dayNext")).toContainText("Три пальца");
});

test("sign-in fields have persistent labels and reachable actions on a phone",async({page:p})=>{
  await p.setViewportSize({width:390,height:844});
  await p.locator("#home").click();
  await p.getByRole("button",{name:"Мои пьесы",exact:true}).click();
  const form=p.locator(".accountForm");
  await expect(form.locator("label")).toHaveCount(2);
  await readyToPress(form.getByText("Войти",{exact:true}));
  await readyToPress(form.getByText("Создать профиль",{exact:true}));
});

test("switching hands after a pause preserves active time without passing the phrase",async({page:p})=>{
  await open(p);
  await start(p);
  await note(p,60);
  await note(p,62);
  await p.waitForTimeout(650);
  await p.locator("#play").click();
  const paused=await cursor(p);
  expect(paused.elapsed).toBeGreaterThanOrEqual(1);
  await p.waitForTimeout(1050);
  await p.locator("#left").click();
  await expect(p.locator("#handModeSelect")).toHaveValue("right");
  expect(await history(p)).toMatchObject([{partial:true,session:paused.id,seconds:paused.elapsed}]);
  await p.locator("#left").click();
  expect(await cursor(p)).toMatchObject({steps:0,closed:false,elapsed:paused.elapsed,hand:"both"});
  await p.reload();
  await p.locator("#lessonLaunch").click();
  for(const n of [60,62,64,65])await note(p,n);
  await expect(p.locator(".dayNext")).toBeVisible();
  expect((await cursor(p)).steps).toBe(1);
  expect(await history(p)).toHaveLength(2);
});

test("keyboard access at the layout width of 200% zoom",async({page:p,browserName})=>{
  await p.setViewportSize({width:683,height:410});
  await p.reload();
  const quick=p.locator("#lessonLaunch");
  await readyToPress(quick);
  // macOS WebKit uses Option+Tab to include links and buttons by default.
  await p.keyboard.press(browserName==="webkit" && process.platform==="darwin"?"Alt+Tab":"Tab");
  const skip=p.locator('a[href="#lessonLaunch"]');
  await expect(skip).toBeFocused();
  await readyToPress(skip);
  await p.keyboard.press("Enter");
  await expect(quick).toBeFocused();
  await p.keyboard.press("Enter");
  await note(p);
  const next=p.locator(".dayNext");
  await readyToPress(next);
  await expect(next).toBeFocused();
  expect(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
  await p.keyboard.press("Enter");
  await expect(p.locator("#title")).toHaveText("Три пальца");
});

test("closing the result keeps one retry and ignores a double activation",async({page:p})=>{
  await p.locator("#lessonLaunch").click();
  await input(p,67);
  await note(p);
  await expect(p.locator(".dayNext")).toContainText("Повторить");
  await p.locator("#resultCloseButton").click();
  const launch=p.locator("#lessonLaunch");
  await readyToPress(launch);
  await launch.evaluate(b=>{if(b instanceof HTMLButtonElement){b.click();b.click();}});
  await note(p);
  await expect(p.locator(".dayNext")).toContainText("Три пальца");
  expect((await cursor(p)).index).toBe(2);
  expect(await history(p)).toHaveLength(2);
});

test("listening to the demo preserves the shortcut, importing a piece clears the overlay",async({page:p})=>{
  await p.locator("#play").click();
  await expect(p.locator("#playButton")).toHaveAttribute("aria-label","Пауза");
  await p.locator("#play").click();
  await p.reload();
  await expect(p.locator("#lessonLaunch")).toBeVisible();
  await p.locator("#lessonLaunch").click();
  await expect(p.locator("#title")).toHaveText("Первая нота");
  await note(p);
  await expect(p.locator(".dayNext")).toBeVisible();
  await p.reload();
  await expect(p.locator("#lessonLaunch")).toContainText("Три пальца");
  await open(p);
  await expect(p.locator("#lessonLaunch")).not.toBeVisible();
});
