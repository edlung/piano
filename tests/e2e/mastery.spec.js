import {test,expect} from "@playwright/test";
import {writeArrangementMidi} from "../../apps/web/src/midi-writer.js";

const dialog=p=>p.locator(".studioDialog");
const btn=(p,name)=>dialog(p).getByRole("button",{name,exact:true});
const note=(pitch,startBeat=0,durationBeats=1.25,velocity=80)=>({pitch,startBeat,durationBeats,velocity});
// A click sent from outside can miss the beat on a busy machine: press in the page.
// Tells what the page showed at that moment. `button` starts the music first.
const hitOnTime=(p,hand,pitches,button="")=>p.evaluate(async([side,notes,start])=>{
  const {beat}=/** @type {any} */(window).__PIANO_TRAINER_TEST__;
  const select=/** @type {HTMLSelectElement} */(document.getElementById("handModeSelect"));
  if(start)/** @type {HTMLElement} */(document.querySelector(start)).click();
  while(select.value!==side || beat()<0)await new Promise(r=>setTimeout(r,8));
  const seen={
    result:!(/** @type {HTMLElement} */(document.getElementById("resultCard")).hidden),
    stage:document.querySelector(".recallStrip")?.textContent??"",
    help:document.querySelectorAll(".key.expected,.key.lit,.fingerHint").length,
    alone:document.body.classList.contains("independentPlay"),
  };
  const keys=notes.map(n=>document.querySelector('.key[data-pitch="'+n+'"]'));
  for(const type of ["pointerdown","pointerup"])keys.forEach((key,i)=>
    key.dispatchEvent(new PointerEvent(type,{bubbles:true,pointerId:i+1,pointerType:"touch"})));
  return seen;
},[hand,pitches,button]);
const historyOf=p=>p.evaluate(()=>JSON.parse(localStorage.getItem("piano-trainer:history:v1")||"[]"));
async function shot(p,name) {
  if(process.env.PIANO_PREVIEW) await p.screenshot({path:process.env.PIANO_PREVIEW+"/master-"+name+".png",animations:"disabled"});
}
async function open(p,label="Наизусть · Игра без подсказок") {
  await p.locator("#practice").click();
  await p.getByText(label,{exact:true}).click();
  await expect(dialog(p)).toBeVisible();
}
async function setup(p,notes=[note(60)],leftHand=[note(48)],bpm=75) {
  await p.emulateMedia({reducedMotion:"reduce"});
  await p.goto("/");
  await expect(p.locator("#title")).toHaveText("Clair de Lune");
  const data=writeArrangementMidi({tempoEvents:[{beat:0,bpm}],pedalEvents:[{beat:.1,value:127},{beat:.75,value:0}]},
    {leftHand,rightHand:notes});
  await p.locator("#midiFile").setInputFiles({name:"Allegretto.mid",mimeType:"audio/midi",buffer:Buffer.from(data)});
  await expect(p.locator("#title")).toHaveText("Allegretto");
}
const go=".studioDialog .duetStart button";
async function prepare(p,stage=1) {
  await p.locator(".recallSteps button").nth(stage-1).click();
  await dialog(p).getByLabel("Такт отсчёта",{exact:true}).uncheck();
}
async function start(p,stage=1) {
  await prepare(p,stage);
  await p.locator(go).click();
}
async function smart(p) {
  await open(p,"Дуэт · Игра с другой рукой");
  await dialog(p).getByLabel("Такт отсчёта",{exact:true}).uncheck();
  await dialog(p).getByLabel("Умный дуэт").check();
  await shot(p,"smart");
}

test("four memory passes keep scoring both hands, hide cues and open the exact bar from the map",async({page})=>{
  await setup(page);await open(page);await prepare(page);
  for(let i=1;i<=4;i++) {
    const seen=await hitOnTime(page,"both",[60,48],i===1?go:".recallNext");
    expect(seen.stage).toContain(i+"/4");
    if(i===4)expect(seen).toMatchObject({help:0,alone:true});
    await expect(page.locator(".recallRecap")).toContainText("Пройдено");
    await expect(page.locator("#resultAccuracy")).toHaveText("100 %");
    await expect(page.locator("#resultExpression")).toBeHidden();
    await expect(page.locator(".recallNext")).toBeFocused();
  }
  await shot(page,"complete");
  await page.locator(".recallNext").click();
  await expect(page.locator(".masteryGrid button[data-side=memory]")).toHaveText("100 %");
  await expect(page.locator(".masteryGrid button[data-side=both]")).toHaveText("100 %");
  await expect(page.locator(".masteryGrid button[data-side=left]")).toHaveText("—");
  expect((await historyOf(page)).map(r=>r.insight.memory.stage)).toEqual([1,2,3,4]);
  await page.locator(".masteryGrid button[data-side=left]").click();
  await expect(btn(page,"Левая")).toHaveAttribute("aria-pressed","true");
  await expect(dialog(page).getByLabel("С такта")).toHaveValue("1");
});

test("misses briefly restore one chord, assisted play cannot earn unaided mastery",async({page})=>{
  await setup(page,[note(60),note(62,1),note(64,3,.9)],[],95);
  await open(page);await start(page,4);
  await expect(page.locator(".key.lit,.key.expected")).toHaveCount(0);
  await expect(page.locator(".recallStrip")).toContainText("Подсказка · т.");
  // This highlight only lasts part of one beat. Observe each animation frame.
  await page.waitForFunction(()=>!!document.querySelector('.key[data-pitch="64"].expected'),null,{timeout:3000,polling:"raf"});
  await expect(page.locator(".recallRecap")).toContainText("Была подсказка");
  expect((await historyOf(page))[0].insight.memory.assisted).toBe(true);
  await page.locator(".recallRecap").getByText("К пьесе").click();
  await expect(page.locator("body")).not.toHaveClass(/recalling/);
  await open(page);await btn(page,"Карта освоения").click();
  await expect(page.locator(".masteryGrid [data-side=memory]")).toHaveText("—");
  await expect(page.locator(".masteryGrid [data-side=left]")).toBeDisabled();
});

test("the release and velocity of MIDI hits are compared to the reference and the pedal",async({page})=>{
  await page.addInitScript(()=>{
    const port={name:"Virtual keys",onmidimessage:null};
    Object.defineProperty(navigator,"requestMIDIAccess",{value:async()=>({inputs:new Map([["keys",port]])})});
    window.addEventListener("device",e=>port.onmidimessage({data:/** @type {CustomEvent} */(e).detail}));
  });
  const send=(...data)=>page.evaluate(msg=>window.dispatchEvent(new CustomEvent("device",{detail:msg})),data);
  await setup(page,[note(60,0,2,92)],[note(48,0,2,50)]);
  await page.locator('[data-panel="midi"]').first().click();
  await expect(page.locator("#midiStatusButton")).toHaveClass(/connected/);
  await page.locator("#practice").click();
  await page.getByText("Сыграть с оценкой",{exact:true}).click();
  await page.evaluate(async()=>{
    const {beat}=/** @type {any} */(window).__PIANO_TRAINER_TEST__;
    while(beat()<0)await new Promise(r=>setTimeout(r,8));
    for(const detail of [[0x90,60,100],[0x90,48,60],[0xb0,64,127]])window.dispatchEvent(new CustomEvent("device",{detail}));
  });
  await expect(page.locator(".timingHint")).toBeVisible();
  await page.waitForTimeout(220);
  await send(0x80,60,0);await send(0x90,48,0);await send(0xb0,64,0);
  await page.locator("#resultExpression").click();
  await expect(page.locator(".dynamicsCard")).toContainText("Баланс рук");
  await expect(page.locator(".dynamicsCard")).toContainText("+40");
  await expect(page.locator(".dynamicsCard")).toContainText("Удержание");
  await expect(page.locator(".dynamicsCard")).toContainText("Нажатий CC64 · 1");
  await expect(page.locator(".dynamicsCard")).toContainText("Совпадение интервалов");
  await shot(page,"expression");
  await btn(page,"Мелодия слева").click();
  await expect(page.locator(".dynamicsCard")).toContainText("-40");
  await btn(page,"Сравнить по нотам").click();
  await expect(page.locator(".phraseBlock")).toContainText("MIDI · Сила");
  expect(JSON.stringify(await historyOf(page))).not.toContain("velocity");
});

test("smart duet fades accompaniment, switches automatically and joins both hands",async({page})=>{
  test.setTimeout(30000);
  await setup(page);await smart(page);
  await hitOnTime(page,"right",[60],go);
  await expect(page.locator(".duetMute")).not.toContainText("60 %");
  await expect(page.locator(".autoPart")).toContainText("Левая");
  await shot(page,"transition");
  await hitOnTime(page,"left",[48]);
  await expect(page.locator(".autoPart")).toContainText("Обе руки");
  // A written chord is one onset.
  expect(await hitOnTime(page,"both",[48,60])).toMatchObject({result:false});
  await expect(page.locator(".autoPart")).toContainText("Готово");
  await expect(page.locator(".duetScores strong")).toHaveText(["100 %","100 %","100 %"]);
  await expect(page.locator(".autoPart button")).toBeHidden();
});

test("a weak hand is selected after a missed chord and an automatic transition can be cancelled",async({page})=>{
  await setup(page);await smart(page);
  await hitOnTime(page,"right",[60],go);
  await expect(page.locator(".duetRecap")).toBeVisible();
  await page.locator(".duetOptions").getByText("Обеими руками").click();
  await hitOnTime(page,"both",[60]);
  await expect(page.locator(".autoPart")).toContainText("Левая");
  await page.getByLabel("Остановить автопереход").click();
  await expect(page.locator(".autoPart")).toHaveText(/Автопереход остановлен/);
  await page.waitForTimeout(4250);
  await expect(page.locator("#resultCard")).toBeVisible();
  expect(await historyOf(page)).toHaveLength(2);
});

test.describe("touch keyboard after switching exercises",()=>{
  test.use({hasTouch:true,isMobile:true,viewport:{width:390,height:844}});
  test("return notification clears before the next independent note",async({page})=>{
    await setup(page,[note(60,0,2)],[note(48,0,2)],60);
    await open(page,"Дуэт · Игра с другой рукой");
    await btn(page,"Начать дуэт").tap();
    await page.locator(".duetBack").tap();
    await expect(page.locator("#toastRegion")).toContainText("Вернулись к пьесе");
    await open(page);
    await btn(page,"Правая").tap();
    await start(page,4);
    await expect(page.locator("#toastRegion")).not.toContainText("Вернулись к пьесе");
    const k=page.locator('.key[data-pitch="60"]');
    const box=await k.boundingBox();
    await k.tap({position:{x:Math.floor(box.width/2),y:Math.floor(box.height*.8)},timeout:1500});
    await expect(page.locator(".recallRecap")).toContainText("Пройдено");
    await expect(page.locator("#resultExpression")).toBeHidden();
  });
});

for(const [width,height] of [[320,568],[390,844],[844,390],[1280,820]]) {
  test("memory coach and mastery map fit "+width,async({page})=>{
    await page.setViewportSize({width,height});
    await page.goto("/");
    await expect(page.locator("#title")).toHaveText("Clair de Lune");
    await open(page);
    const overflow=()=>page.locator(".studioContent").evaluate(el=>el.scrollWidth-el.clientWidth);
    await expect(page.locator(".duetStart button")).toBeInViewport({ratio:.95});
    expect(await overflow()).toBeLessThanOrEqual(1);
    await shot(page,"setup-"+width);
    await btn(page,"Карта освоения").click();
    expect(await overflow()).toBeLessThanOrEqual(1);
    await page.getByLabel("Следующие такты").click();
    await shot(page,"map-"+width);
    await page.locator(".masteryGrid [data-side=memory]").first().click();
    await expect(page.locator(".recallSteps button").last()).toHaveAttribute("aria-pressed","true");
    await page.locator(".duetStart button").click();
    await expect(page.locator(".recallStrip")).toBeInViewport({ratio:.95});
    await expect(page.locator(".key.expected,.key.lit")).toHaveCount(0);
    await shot(page,"live-"+width);
    await page.locator(".recallStrip").getByText("К пьесе").click();
    await expect(page.locator(".recallStrip")).toBeHidden();
    await expect(page.locator("#handModeSelect")).toHaveValue("both");
  });
}
