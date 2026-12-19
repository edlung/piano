import {test,expect} from "@playwright/test";
import {randomUUID} from "node:crypto";
import {writeArrangementMidi} from "../../apps/web/src/midi-writer.js";

const memory="Наизусть · Игра без подсказок";
const duet="Дуэт · Игра с другой рукой";
const plan="План на сегодня и карта ошибок";
const dialog=p=>p.locator(".studioDialog");
const button=(p,name)=>dialog(p).getByRole("button",{name,exact:true});
const resume=(p,kind)=>dialog(p).locator('.studyJump[data-study="'+kind+'"]');
const historyOf=p=>p.evaluate(()=>{
  const profile=JSON.parse(localStorage.getItem("piano_auth_user")||"null");
  const key="piano-trainer:history:v1"+(profile?":"+profile.user_id:"");
  return JSON.parse(localStorage.getItem(key)||"[]");
});
const hit=(p,pitch)=>p.locator('.key[data-pitch="'+pitch+'"]').click({force:true});
async function shot(p,name) {
  if(process.env.PIANO_PREVIEW) await p.screenshot({path:process.env.PIANO_PREVIEW+"/study-"+name+".png",animations:"disabled"});
}
async function open(p,title=plan) {
  await p.locator("#practice").click();
  await p.getByText(title,{exact:true}).click();
  await expect(dialog(p)).toBeVisible();
}
async function visit(p) {
  await p.emulateMedia({reducedMotion:"reduce"});
  await p.goto("/");
  await expect(p.locator("#title")).toHaveText("Clair de Lune");
}
async function piece(p,name="Andante") {
  const notes=pitch=>[0,4].map(startBeat=>({pitch,startBeat,durationBeats:1.5,velocity:90}));
  const data=writeArrangementMidi({tempoEvents:[{beat:0,bpm:105}]},{leftHand:notes(48),rightHand:notes(60)});
  await p.locator("#midiFile").setInputFiles({name:name+".mid",mimeType:"audio/midi",buffer:Buffer.from(data)});
  if(name==="Adagio")await p.locator("#sameMidi").getByText("Открыть как копию").click();
  await expect(p.locator("#title")).toHaveText(name);
}
async function startMemory(p,stage) {
  await open(p,memory);
  await button(p,"Правая").click();
  await dialog(p).getByLabel("По такт").fill("1");
  await dialog(p).getByLabel("Темп, %").fill("85");
  await p.locator(".recallSteps button").nth(stage-1).click();
  await dialog(p).getByLabel("Такт отсчёта",{exact:true}).uncheck();
  await p.locator(".duetStart button").click();
}

async function firstPass(p,stage=1) {
  await startMemory(p,stage);
  await hit(p,60);
  await expect(p.locator(".recallRecap")).toContainText("Пройдено");
  await p.locator(".recallRecap").getByText("К пьесе").click();
}
async function login(p,user,pass,create=false) {
  await button(p,"Мои пьесы").click();
  await p.getByPlaceholder("Имя пользователя").fill(user);
  await p.getByPlaceholder("Пароль").fill(pass);
  await button(p,create?"Создать профиль":"Войти").click();
  await expect(dialog(p)).toContainText(user);
}
async function loadShared(p) {
  await dialog(p).locator(".scoreRows button").filter({hasText:"Andante"}).first().click();
  await expect(p.locator("#title")).toHaveText("Andante");
  await expect(dialog(p)).toBeHidden();
}

test("the next memory stage and an older bar survive a 24-entry shelf and a second save",async({browser,page,baseURL})=>{
  test.setTimeout(36000);
  const username="study-"+randomUUID(),password=randomUUID();
  const second=await browser.newContext({baseURL,viewport:{width:390,height:844}});
  const third=await browser.newContext({baseURL});
  try {
    await visit(page);await piece(page);await firstPass(page);
    // An older unvisited bar and 28 newer right-hand passes, as in a long diary.
    await page.evaluate(()=>{
      const key="piano-trainer:history:v1";
      const [base]=JSON.parse(localStorage.getItem(key));
      const rows=Array.from({length:29},(_,i)=>({...base,at:new Date(Date.parse(base.at)-(30-i)*60000).toISOString(),
        accuracy:i?100:75,insight:{score:base.insight.score,mode:"practice",hand:i?"right":"left",
          first:i?0:1,last:i?0:1,bars:[{index:i?0:1,count:4,missed:i?0:1}]}}));
      localStorage.setItem(key,JSON.stringify([...rows,base]));
    });
    await open(page);await login(page,username,password,true);
    await page.getByLabel(/Добавить в профиль локальные попытки/).check();
    await button(page,"Добавить текущую пьесу").click();
    await expect(button(page,"Синхронизировать сейчас")).toBeVisible();
    const other=await second.newPage();
    await visit(other);await open(other);await login(other,username,password);
    await loadShared(other);
    const rows=await historyOf(other);
    expect(rows).toHaveLength(24);
    expect(rows.every(r=>r.insight.hand==="right")).toBe(true);
    await open(other);
    await expect(resume(other,"memory")).toContainText("2/4");
    await expect(resume(other,"memory")).toContainText("85 %");
    await expect(resume(other,"memory")).toContainText("Правая");
    await shot(other,"phone");
    await button(other,"Карта освоения").click();
    await expect(other.locator('.masteryGrid button[data-side="left"][data-bar="1"]')).toHaveText("75 %");
    await button(other,"Наизусть").click();
    await resume(other,"memory").click();
    await hit(other,60);
    await expect(other.locator(".recallRecap")).toContainText("Пройдено");
    await other.locator(".recallRecap").getByText("К пьесе").click();
    await open(other);await button(other,"Мои пьесы").click();
    await button(other,"Синхронизировать сейчас").click();
    await expect(other.locator("#toastRegion")).toContainText("Пьеса сохранена");
    const check=await third.newPage();
    await visit(check);await open(check);await login(check,username,password);await loadShared(check);
    await open(check);
    await expect(resume(check,"memory")).toContainText("3/4");
    await button(check,"Карта освоения").click();
    await expect(check.locator('.masteryGrid [data-side="left"][data-bar="1"]')).toHaveText("75 %");
    expect(await historyOf(check)).toHaveLength(24);
  } finally {await second.close();await third.close();}
});

async function rightHand(page) {
  await open(page,duet);
  await dialog(page).getByLabel("По такт").fill("1");
  await dialog(page).getByLabel("Такт отсчёта",{exact:true}).uncheck();
  await dialog(page).getByLabel("Умный дуэт").check();
  await button(page,"Начать дуэт").click();
  await hit(page,60);
  await expect(page.locator(".autoPart")).toContainText("Левая");
  await page.getByLabel("Остановить автопереход").click();
  await page.locator(".duetOptions").getByText("К пьесе").click();
}

test("a paused passage syncs both modes without granting a score or starting on the other device",async({page,browser,baseURL})=>{
  test.setTimeout(30000);
  const username="study-"+randomUUID(),password=randomUUID();
  const second=await browser.newContext({baseURL,viewport:{width:320,height:640}});
  try {
    await visit(page);await piece(page);
    await open(page);await login(page,username,password,true);
    await button(page,"Добавить текущую пьесу").click();
    await expect(button(page,"Синхронизировать сейчас")).toBeVisible();
    await page.locator(".studioClose").click();
    await rightHand(page);
    const transfer=page.waitForResponse(res=>res.request().method()==="PUT" &&
      res.request().postDataJSON()?.provenance?.lesson?.study?.routes?.memory?.options?.stage===3);
    await startMemory(page,3);
    await page.locator("#play").click();
    const response=await transfer;
    expect(response.status()).toBe(200);
    expect(response.request().postDataJSON().provenance.lesson.sessions).toHaveLength(1);
    const other=await second.newPage();
    await visit(other);await open(other);await login(other,username,password);await loadShared(other);
    await expect(other.locator("#playButton")).toHaveAttribute("aria-label","Воспроизвести");
    await open(other);
    await expect(resume(other,"memory")).toContainText("3/4");
    await expect(resume(other,"duet")).toContainText("Левая");
    expect(await dialog(other).evaluate(el=>el.scrollWidth<=el.clientWidth+1)).toBe(true);
    await expect(resume(other,"memory")).toBeInViewport({ratio:.98});
    await expect(resume(other,"duet")).toBeInViewport({ratio:.98});
    await shot(other,"compact");
    await resume(other,"duet").click();
    await hit(other,48);
    await expect(other.locator(".duetScores strong")).toHaveText(["100 %","100 %","—"]);
  } finally {await second.close();}
});

test("smart duet resumes the other hand and its prior score without restarting on load",async({page})=>{
  await visit(page);await piece(page);await firstPass(page);
  await rightHand(page);
  await page.reload();
  await expect(page.locator("#title")).toHaveText("Andante");
  await expect(page.locator("#playButton")).toHaveAttribute("aria-label","Воспроизвести");
  await open(page);
  await expect(resume(page,"duet")).toContainText("Левая");
  await expect(resume(page,"memory")).toContainText("2/4");
  await shot(page,"both");
  await resume(page,"duet").click();
  await hit(page,48);
  await expect(page.locator(".duetScores strong")).toHaveText(["100 %","100 %","—"]);
  await expect(page.locator(".autoPart")).toContainText("Обе руки");
  await page.locator(".duetOptions").getByText("К пьесе").click();
  await open(page,duet);
  await expect(resume(page,"duet")).toContainText("Обе руки");
  await resume(page,"duet").click();
  await hit(page,60);await hit(page,48);
  await expect(page.locator(".autoPart")).toContainText("Готово");
  await page.locator(".duetOptions").getByText("К пьесе").click();
  await open(page);
  await expect(resume(page,"duet")).toHaveCount(0);
  await expect(resume(page,"memory")).toContainText("2/4");
});

test("memory resumes from an offline pause, resolves stage four and stays within the score",async({page,context})=>{
  await visit(page);await piece(page);await firstPass(page,3);
  await page.waitForFunction(()=>!!navigator.serviceWorker.controller);
  await open(page,memory);
  await resume(page,"memory").click();
  await page.locator("#play").click();
  await context.setOffline(true);
  await page.reload();
  await expect(page.locator("#title")).toHaveText("Andante");
  await open(page,memory);
  await expect(resume(page,"memory")).toContainText("4/4");
  await resume(page,"memory").click();
  await hit(page,60);
  await expect(page.locator(".recallRecap")).toContainText("Пройдено");
  await page.locator(".recallNext").click();
  await button(page,"Наизусть").click();
  await expect(resume(page,"memory")).toHaveCount(0);
  await page.locator(".studioClose").click();
  await firstPass(page);
  await piece(page,"Adagio");
  await open(page);
  await expect(resume(page,"memory")).toHaveCount(0);
});
