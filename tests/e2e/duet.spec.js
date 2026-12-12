import { test,expect } from "@playwright/test";
import { writeArrangementMidi } from "../../apps/web/src/midi-writer.js";

const dialog=page=>page.locator(".studioDialog");
const button=(page,name)=>dialog(page).getByRole("button",{name,exact:true});
const play=page=>button(page,"Начать дуэт").click();
const note=(pitch,startBeat=0,durationBeats=1)=>({pitch,startBeat,durationBeats,velocity:90});
const key=(page,pitch)=>page.locator('.key[data-pitch="'+pitch+'"]').click({force:true});
const historyOf=page=>page.evaluate(()=>JSON.parse(localStorage.getItem("piano-trainer:history:v1")||"[]"));
async function shot(page,name) {
  if(process.env.PIANO_PREVIEW) await page.screenshot({animations:"disabled",path:process.env.PIANO_PREVIEW+"/duet-"+name+".png"});
}
async function open(page) {
  await page.locator("#practice").click();
  await page.getByText("Дуэт · Игра с другой рукой",{exact:true}).click();
  await expect(page.locator(".duetChoice")).toBeVisible();
}
async function visit(page,leftHand=[note(48)],rightHand=[note(60)],bpm=72) {
  await page.emulateMedia({reducedMotion:"reduce"});
  await page.goto("/");
  await expect(page.locator("#title")).toHaveText("Clair de Lune");
  const data=writeArrangementMidi({tempoEvents:[{beat:0,bpm}]},{leftHand,rightHand});
  await page.locator("#midiFile").setInputFiles({name:"Andante.mid",mimeType:"audio/midi",buffer:Buffer.from(data)});
  await expect(page.locator("#title")).toHaveText("Andante");
  await open(page);
}
async function withoutCount(page) {
  await dialog(page).getByLabel("Такт отсчёта",{exact:true}).uncheck();
}
async function scored(page,expected="100 %") {
  await expect(page.locator(".duetRecap")).toBeVisible();
  await expect(page.locator("#resultAccuracy")).toHaveText(expected);
  await expect(page.locator("#resultCounts")).toContainText("Лишние 0");
  await expect(page.locator(".duetScores .current strong")).toHaveText(expected);
}

test("duet grades the student only, swaps hands, joins them and restores the previous selection",async({page})=>{
  await visit(page);
  const original=await Promise.all(["handModeSelect","modeSelect","tempoSlider","chunkSelect"].map(id=>page.locator("#"+id).inputValue()));
  await withoutCount(page);
  await dialog(page).getByLabel("Темп дуэта").fill("80");
  await play(page);
  await key(page,60);
  await scored(page);
  await page.getByText("Сыграть левой",{exact:true}).click();
  await key(page,48);
  await scored(page);
  await expect(page.locator(".duetScores strong")).toHaveText(["100 %","100 %","—"]);
  await page.getByText("Обеими руками",{exact:true}).click();
  await key(page,60);await key(page,48);
  await scored(page);
  await expect(page.locator(".duetScores strong")).toHaveText(["100 %","100 %","100 %"]);
  await shot(page,"result");
  const diary=await historyOf(page);
  expect(diary.map(e=>e.insight.duet)).toEqual([
    {hand:"right",partner:"left"},{hand:"left",partner:"right"},{hand:"both",partner:null},
  ]);
  await page.locator(".duetOptions").getByText("К пьесе").click();
  await expect(page.locator("#resultCard")).toBeHidden();
  await expect(page.locator(".duetStrip")).toBeHidden();
  expect(await Promise.all(["handModeSelect","modeSelect","tempoSlider","chunkSelect"].map(id=>page.locator("#"+id).inputValue()))).toEqual(original);
});

test("the partner produces audio without user input, can be muted live and earns no credit",async({page})=>{
  // Sample the actual Web Audio output, including the sample and synth paths.
  await page.addInitScript(()=>{
    const connect=AudioNode.prototype.connect;
    AudioNode.prototype.connect=/** @type {any} */(function(target,...args){
      if(target instanceof AudioDestinationNode && this instanceof GainNode) {
        const meter=this.context.createAnalyser();
        meter.fftSize=1024;
        connect.call(this,meter);
        const data=new Float32Array(1024);
        /** @type {any} */(window).peak=()=>{
          meter.getFloatTimeDomainData(data);
          return Math.max(...data.map(Math.abs));
        };
      }
      return connect.call(this,target,...args);
    });
  });
  const peak=()=>page.evaluate(()=>/** @type {any} */(window).peak?.()??0);
  await visit(page,[note(48,0,2),note(50,2,2),note(52,4,1)],[note(60,0,5)],95);
  await withoutCount(page);
  await play(page);
  await expect.poll(peak,{timeout:1600}).toBeGreaterThan(.0005);
  await page.getByLabel("Выключить вторую партию").click();
  await expect.poll(peak,{timeout:1200}).toBeLessThan(.00001);
  await page.getByLabel("Включить вторую партию").click();
  await page.getByLabel("Громкость второй партии").fill("40");
  await expect(page.locator(".duetMute")).toContainText("40 %");
  await expect.poll(peak,{timeout:1600}).toBeGreaterThan(.0001);
  await scored(page,"0 %");
  await expect(page.locator("#resultCounts")).toContainText("Пропущено 1");
  await page.locator("#resultReview").click();
  await expect(page.locator(".phraseNotes .phraseEvent")).toHaveCount(1);
  await expect(button(page,"Нажатия")).toBeDisabled();
  expect(await page.evaluate(()=>localStorage.getItem("piano-trainer:duet-level:v1"))).toBe("40");
});

test("independent previews stop on switch, close and edits without creating attempts",async({page})=>{
  await page.goto("/");
  await expect(page.locator("#title")).toHaveText("Clair de Lune");
  await open(page);
  await expect(button(page,"Начать дуэт")).toBeEnabled();
  await shot(page,"overview");
  for(const name of ["Моя партия","Вторая партия","Вместе"]) {
    await button(page,name).click();
    await expect(button(page,name)).toHaveAttribute("aria-pressed","true");
    await expect(page.locator(".duetListen [aria-pressed=true]")).toHaveCount(1);
    await expect(page.locator(".duetCursor")).toBeVisible();
  }
  await button(page,"Вместе").click();
  await expect(page.locator(".duetCursor")).toBeHidden();
  await button(page,"Моя партия").click();
  await button(page,"Играть левой рукой").click();
  await expect(page.locator(".duetCursor")).toBeHidden();
  await button(page,"Вторая партия").click();
  await dialog(page).getByLabel("Темп дуэта").fill("85");
  await expect(page.locator(".duetCursor")).toBeHidden();
  await button(page,"Вместе").click();
  await page.locator(".studioClose").click();
  await expect(page.locator(".duetCursor")).toHaveCount(0);
  expect(await historyOf(page)).toHaveLength(0);
  await open(page);
  await expect(dialog(page).getByLabel("Такт отсчёта",{exact:true})).toBeChecked();
  await play(page);
  await expect(page.locator("#practiceSummary")).toContainText("Отсчёт");
  await expect(page.locator(".duetStrip")).toBeVisible();
  await shot(page,"live");
  await page.locator("#rollCanvas").press("ArrowRight");
  await expect(page.locator(".duetStrip")).toBeHidden();
});

test("missing hand and invalid measures provide a safe path to a playable passage",async({page})=>{
  await visit(page,[note(48,17)],[note(60),note(63,16)],155);
  await expect(button(page,"Начать дуэт")).toBeDisabled();
  await expect(button(page,"Вторая партия")).toBeDisabled();
  await expect(page.locator(".duetNotice")).toContainText("для левой руки");
  await dialog(page).getByLabel("С такта").fill("5");
  await expect(page.locator(".duetNotice")).toContainText("по порядку");
  await dialog(page).getByLabel("С такта").fill("1");
  await page.locator(".duetNotice button").click();
  await expect(button(page,"Начать дуэт")).toBeEnabled();
  await dialog(page).getByLabel("С такта").fill("5");
  await button(page,"Играть левой рукой").click();
  await withoutCount(page);await play(page);
  await scored(page,"0 %");
  await expect(page.locator("#resultCounts")).toContainText("Пропущено 1");
  const [entry]=await historyOf(page);
  expect([entry.insight.first,entry.insight.last,entry.insight.hand]).toEqual([4,4,"left"]);
});

test("a paused duet survives a speed change, restores the original loop and remembers volume",async({page})=>{
  await page.goto("/");
  await expect(page.locator("#title")).toHaveText("Clair de Lune");
  await page.locator("#loop").click();
  await page.getByRole("button",{name:"2 такта"}).click();
  const pos=await page.locator("#timeline").getAttribute("aria-valuenow");
  await open(page);
  await withoutCount(page);
  await dialog(page).getByLabel("Громкость сопровождения").fill("0");
  await expect(button(page,"Вторая партия")).toBeDisabled();
  await dialog(page).getByLabel("Громкость сопровождения").fill("45");
  await expect(button(page,"Вторая партия")).toBeEnabled();
  await play(page);
  await page.locator("#play").click();
  await expect(page.locator("#playButton")).toHaveAttribute("aria-label","Воспроизвести");
  await expect(page.locator("#loopSelect")).toHaveAttribute("aria-pressed","false");
  await page.locator("#speed").click();
  await page.getByRole("button",{name:"0.75×"}).click();
  await page.locator("#play").click();
  await expect(page.locator("#tempoSlider")).toHaveValue("75");
  await expect(page.locator(".duetMute")).toContainText("45 %");
  await page.locator(".duetBack").click();
  await expect(page.locator("#loopSelect")).toHaveAttribute("aria-pressed","true");
  await expect(page.locator("#chunkSelect")).toHaveValue("__bars__");
  await expect(page.locator("#timeline")).toHaveAttribute("aria-valuenow",pos);
  await expect(page.locator("#tempoSlider")).toHaveValue("100");
  await page.reload();
  await open(page);
  await expect(dialog(page).getByLabel("Громкость сопровождения")).toHaveValue("45");
});

test("one part pieces can still preview their notes but cannot start a duet",async({page})=>{
  await visit(page,[]);
  await expect(button(page,"Моя партия")).toBeEnabled();
  await expect(page.locator(".duetNotice button")).toBeHidden();
  await expect(button(page,"Вместе")).toBeDisabled();
  await expect(button(page,"Начать дуэт")).toBeDisabled();
  await button(page,"Играть левой рукой").click();
  await expect(button(page,"Моя партия")).toBeDisabled();
  await expect(button(page,"Вторая партия")).toBeEnabled();
});

for(const [width,height] of [[320,568],[390,844],[844,390]]) {
  test("duet controls and result fit "+width,async({page})=>{
    await page.setViewportSize({width,height});
    await visit(page,[note(48,0,1.8)],[note(60,0,1.8)]);
    const overflow=selector=>page.locator(selector).evaluate(el=>el.scrollWidth-el.clientWidth);
    expect(await overflow(".studioContent")).toBeLessThanOrEqual(1);
    await expect(button(page,"Начать дуэт")).toBeInViewport({ratio:.98});
    await shot(page,"compact-"+width);
    await button(page,"Вся пьеса").click();
    await withoutCount(page);await play(page);
    await expect(page.locator(".duetMute")).toBeInViewport({ratio:.98});
    await expect(page.locator(".duetBack")).toBeInViewport({ratio:.98});
    await shot(page,"play-"+width);
    await scored(page,"0 %");
    expect(await overflow(".resultCard")).toBeLessThanOrEqual(1);
    await expect(page.locator(".duetOptions button").first()).toBeInViewport({ratio:.95});
    await shot(page,"recap-"+width);
  });
}
