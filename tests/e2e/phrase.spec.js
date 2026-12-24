import { test,expect } from "@playwright/test";
import { writeArrangementMidi } from "../../apps/web/src/midi-writer.js";

const dialog=page=>page.locator(".studioDialog");
const action=(page,name)=>dialog(page).getByRole("button",{name,exact:true});
const note=(pitch,startBeat,durationBeats=.25)=>({pitch,startBeat,durationBeats,velocity:90});
const key=(page,pitch)=>page.locator('.key[data-pitch="'+pitch+'"]');
async function load(page,notes,bpm=140) {
  await page.emulateMedia({reducedMotion:"reduce"});
  await page.goto("/");
  await expect(page.locator("#title")).toHaveText("Clair de Lune");
  const data=writeArrangementMidi({tempoEvents:[{beat:0,bpm}]},{leftHand:[],rightHand:notes});
  await page.locator("#midiFile").setInputFiles({name:"Etude.mid",mimeType:"audio/midi",buffer:Buffer.from(data)});
  await expect(page.locator("#title")).toHaveText("Etude");
}
async function perform(page) {
  await page.locator("#practice").click();
  await page.getByText("Сыграть с оценкой",{exact:true}).click();
}
async function record(page) {
  await page.locator("#practice").click();
  await page.getByText("Запись исполнения, микрофон и нотный стан",{exact:true}).click();
  await action(page,"Записать исполнение").click();
}
const count=page=>page.evaluate(()=>JSON.parse(localStorage.getItem("piano-trainer:history:v1")||"[]").length);
async function preview(page,tag) {
  if(process.env.PIANO_PREVIEW) await page.screenshot({path:process.env.PIANO_PREVIEW+"/phrase-"+tag+".png"});
}

test("a short final note is missed once and three passes restore original settings",async({page})=>{
  await load(page,[note(60,0,.12)]);
  await perform(page);
  await expect(page.locator("#resultCounts")).toContainText("Пропущено 1");
  await expect(page.locator("#resultAccuracy")).toHaveText("0 %");
  const tempo=await page.locator("#tempoSlider").inputValue();
  const chunk=await page.locator("#chunkSelect").inputValue();
  await expect(page.locator("#resultRetryButton")).toBeInViewport({ratio:.97});
  await preview(page,"result");
  await page.locator("#resultReview").click();
  await expect(page.locator(".phraseNotes")).toContainText("Пропуск");
  await expect(action(page,"Нажатия")).toBeDisabled();
  await expect(page.locator(".phraseStats .miss")).toContainText("1");
  await page.getByLabel("Такт отсчёта перед каждым повтором").uncheck();
  await dialog(page).getByRole("button",{name:/Повторить 3 раза/}).click();
  await expect(page.locator("#resultReturn")).toBeVisible();
  expect(await count(page)).toBe(4);
  await expect(page.locator(".drillRecap strong")).toHaveCount(3);
  await preview(page,"recap");
  await expect(page.locator("#loop")).toHaveAttribute("aria-pressed","false");
  await page.locator("#resultReturn").click();
  await expect(page.locator("#resultCard")).toBeHidden();
  await expect(page.locator(".drillStrip")).toBeHidden();
  await expect(page.locator("#chunkSelect")).toHaveValue(chunk);
  await expect(page.locator("#tempoSlider")).toHaveValue(tempo);
  await expect(page.locator("#modeSelect")).toHaveValue("practice");
});

test("wrong key, review filters, bar navigation and audio controls",async({page})=>{
  await load(page,[note(60,0),note(62,1),note(64,2),note(65,3),note(67,4),note(69,4.5)],100);
  await perform(page);
  await key(page,60).click({force:true});
  await key(page,61).click({force:true});
  await page.locator("#resultReview").click();
  await expect(page.locator(".phraseStats .extra")).toContainText("1");
  await expect(page.locator(".phraseEvent.extra")).toContainText("C");
  await preview(page,"overview");
  await action(page,"Только ошибки").click();
  await expect(page.locator(".phraseEvent")).toHaveCount(5);
  await preview(page,"review");
  await action(page,"Замедлить прослушивание до 75 %").click();
  await action(page,"Эталон").click();
  await expect(page.locator(".phraseCursor")).toBeVisible();
  await action(page,"Нажатия").click();
  await expect(action(page,"Эталон")).toHaveAttribute("aria-pressed","false");
  await action(page,"К следующей ошибке").click();
  await expect(page.locator(".phraseCursor")).toBeHidden();
  await expect(page.locator(".phraseEvent")).toHaveCount(2);
  await expect(page.locator(".phraseBlock")).toContainText("Такт 2");
  await action(page,"Предыдущий такт").click();
  await page.locator(".phraseRoll canvas").click({position:{x:20,y:25}});
  await expect(page.locator(".phraseNotes button[aria-pressed=true]")).toHaveCount(1);
  await page.keyboard.press("Escape");
  await expect(page.locator("#resultCard")).toBeVisible();
  expect(await count(page)).toBe(1);
  await page.locator("#resultCloseButton").click();
  await page.locator("#practice").click();
  await page.getByText("План на сегодня и карта ошибок",{exact:true}).click();
  await action(page,"Разобрать последнюю попытку").click();
  await expect(page.locator(".phraseStats")).toBeVisible();
});

test("a partial saved take can be inspected after a reload without grading future notes",async({page})=>{
  await load(page,[note(60,0),note(62,4),note(64,8)],80);
  await record(page);
  await action(page,"Записать с оценкой").click();
  await expect(page.locator(".stopTake")).toBeVisible();
  await key(page,60).click({force:true});
  await page.locator(".stopTake").click();
  await action(page,"Разобрать по нотам").click();
  await expect(page.locator(".phraseStats .miss strong")).toHaveText("0");
  await expect(page.locator(".phraseEvent")).toHaveCount(1);
  await page.reload();
  await expect(page.locator("#title")).toHaveText("Etude");
  await record(page);
  await action(page,"Разобрать по нотам").click();
  await expect(page.locator(".phraseBlock")).toContainText("Разбор сохранённого дубля");
  await expect(action(page,"Мой дубль")).toBeEnabled();
  await expect(dialog(page).getByRole("button",{name:/Повторить 3 раза/})).toBeVisible();
  await action(page,"К дублям").click();
  await expect(page.locator(".takeChart")).toBeVisible();
  await page.keyboard.press("Escape");
  const other=writeArrangementMidi({tempoEvents:[{beat:0,bpm:120}]},{leftHand:[],rightHand:[note(73,0)]});
  await page.locator("#midiFile").setInputFiles({name:"Waltz.mid",mimeType:"audio/midi",buffer:Buffer.from(other)});
  await expect(page.locator("#title")).toHaveText("Waltz");
  await record(page);
  await action(page,"Разобрать по нотам").click();
  await expect(page.locator(".phraseBlock")).toContainText("Тренировка доступна в исходной версии");
  await expect(dialog(page).getByRole("button",{name:/Повторить 3 раза/})).toHaveCount(0);
});

test("interrupting the exercise restores the previous mode without scoring it",async({page})=>{
  await load(page,[note(60,0,3)],70);
  await page.locator("#learn").click();
  await expect(key(page,60)).toHaveClass(/waitTarget/);
  await key(page,60).click();
  await page.locator("#resultReview").click();
  await expect(page.locator(".phraseStats .late")).toHaveCount(0);
  await expect(page.locator(".phraseNotes")).toContainText("Верно");
  await dialog(page).getByRole("button",{name:/Повторить 3 раза/}).click();
  await expect(page.locator(".drillStrip")).toContainText("Повтор 1 из 3");
  await expect(page.locator("#countInToggle")).not.toBeChecked();
  await preview(page,"practice");
  await page.locator(".drillStrip button").click();
  await expect(page.locator("#modeSelect")).toHaveValue("wait");
  await expect(page.locator("#playButton")).toHaveAttribute("aria-label","Воспроизвести");
  expect(await count(page)).toBe(1);
});

test("seeking closes the recorded take and keeps only the played part",async({page})=>{
  await load(page,[note(60,0),note(62,4),note(64,9)],75);
  await record(page);
  await action(page,"Записать с оценкой").click();
  await expect(page.locator("body")).toHaveClass(/recordingTake/);
  await key(page,60).click({force:true});
  await page.locator("#rollCanvas").press("ArrowRight");
  await expect(page.locator("body")).not.toHaveClass(/recordingTake/);
  await record(page);
  await action(page,"Разобрать по нотам").click();
  await expect(page.locator(".phraseStats .miss strong")).toHaveText("0");
  await expect(page.locator(".phraseEvent")).toHaveCount(1);
});

test("a key struck while the sound is still starting belongs to the take",async({page})=>{
  await page.addInitScript(()=>{
    // A phone or a Bluetooth output: the sound runs some time after it is asked for.
    const Context=window.AudioContext;
    window.AudioContext=class extends Context {
      constructor() {super();this.awake=false;}
      get state() {return this.awake?super.state:"suspended";}
      get currentTime() {return this.awake?super.currentTime:0;}
      resume() {return new Promise(done=>{if(/** @type {any} */(window).mayStart)setTimeout(()=>{this.awake=true;done(super.resume());},700);});}
    };
  });
  await load(page,[note(60,0),note(62,4),note(64,8)],80);
  await record(page);
  await action(page,"Записать с оценкой").evaluate(async start=>{
    Object.assign(window,{mayStart:true});
    /** @type {HTMLElement} */(start).click();
    await new Promise(done=>setTimeout(done,250));
    for(const type of ["pointerdown","pointerup"])document.querySelector('.key[data-pitch="60"]').dispatchEvent(new PointerEvent(type,{bubbles:true,pointerId:1}));
  });
  await page.locator(".stopTake").click();
  await expect(page.locator("#resultCounts")).toContainText("Верно 1");
  await action(page,"Разобрать по нотам").click({timeout:5000});
  await expect(page.locator(".phraseStats .miss strong")).toHaveText("0");
  await expect(page.locator(".phraseEvent")).toHaveCount(1);
});

test("a manual seek leaves the exercise and cancels remaining repeats",async({page})=>{
  await load(page,[note(60,0,2.5)],150);
  await perform(page);
  await page.locator("#resultReview").click();
  await dialog(page).getByRole("button",{name:/Повторить 3 раза/}).click();
  await expect(page.locator(".drillStrip")).toBeVisible();
  await page.locator("#rollCanvas").press("ArrowRight");
  await expect(page.locator(".drillStrip")).toBeHidden();
  await expect(page.locator("#resultCard")).toBeVisible();
  await expect(page.locator("#resultReturn")).toBeHidden();
  await expect(page.locator(".drillRecap")).toBeHidden();
});

for(const [width,height] of [[320,568],[390,844],[844,390]]) {
  test("review on compact screen "+width,async({page})=>{
    await page.setViewportSize({width,height});
    await load(page,[note(60,0),note(64,.4),note(67,.8),note(72,1.2,.1)]);
    await perform(page);
    // One press is enough: an attempt without any has nothing to review.
    await page.locator('.key[data-pitch="60"]').evaluate(key=>{
      for(const type of ["pointerdown","pointerup"])key.dispatchEvent(new PointerEvent(type,{bubbles:true,pointerId:1}));
    });
    await page.locator("#resultReview").click();
    await expect(page.locator(".phraseBlock")).toBeVisible();
    expect(await page.locator(".studioContent").evaluate(d=>d.scrollWidth-d.clientWidth)).toBeLessThanOrEqual(1);
    await preview(page,"compact-"+width);
    await dialog(page).getByRole("button",{name:/Повторить 3 раза/}).click();
    await expect(page.locator(".drillStrip button")).toBeInViewport();
    await page.locator(".drillStrip button").click();
  });
}
