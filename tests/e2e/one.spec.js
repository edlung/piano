import {test,expect} from "@playwright/test";
import {randomUUID} from "node:crypto";

const dialog=p=>p.locator(".studioDialog");
const btn=(p,name)=>dialog(p).getByRole("button",{name,exact:true});
const go=(p,id)=>p.locator('[data-hub="'+id+'"]').click();
async function home(page) {
  await page.goto("/");
  await expect(page.locator("#title")).toHaveText("Clair de Lune");
  await page.locator("#home").click();
  await expect(dialog(page)).toBeVisible();
}
async function picture(page,id) {
  expect(await page.locator(".studioContent").evaluate(el=>el.scrollWidth-el.clientWidth)).toBeLessThanOrEqual(1);
  if(process.env.ACADEMY_PREVIEW) await page.screenshot({path:process.env.ACADEMY_PREVIEW+"/academy-one-"+id+".png",animations:"disabled"});
}
async function note(page,pitch) {
  await page.locator('.key[data-pitch="'+pitch+'"]').evaluate(el=>{
    for(const type of ["pointerdown","pointerup"]) el.dispatchEvent(new PointerEvent(type,{bubbles:true,pointerId:1}));
  });
}
test("first note earns one step and opens the next lesson",async({page})=>{
  await home(page);await picture(page,"home");
  await page.locator(".courseEntry").click();await picture(page,"course");
  await btn(page,"Сыграть первую ноту").click();
  await expect(dialog(page)).toBeHidden();
  await note(page,60);
  await expect(page.locator("#resultAccuracy")).toContainText("100");
  await expect(page.locator(".courseContinue")).toContainText("Шаг 1 пройден");
  await page.locator(".courseContinue").click();
  await expect(page.locator("#title")).toContainText("Три пальца");
  for(const pitch of [60,62,64,62,60]) await note(page,pitch);
  await expect(page.locator(".courseContinue")).toContainText("Шаг 2 пройден");
  await page.reload();
  await page.locator("#home").click();
  await expect(page.locator(".courseEntry")).toContainText("Шаг 3 из 8");
  await go(page,"month");await expect(page.locator(".monthStats").first()).toContainText("100 %");
});
test("personal settings, goal and separate style tracks survive refresh",async({page})=>{
  await page.setViewportSize({width:390,height:844});
  await home(page);await picture(page,"portrait");
  await go(page,"profile");
  for(const choice of ["Играю уверенно","Джаз","Развить слух","15"]) await btn(page,choice).click();
  await picture(page,"profile");await btn(page,"Сохранить профиль").click();
  await page.reload();await page.locator("#home").click();
  await expect(page.locator(".learnerHub")).toContainText("Развить слух · 15 мин");
  await page.locator(".courseEntry").click();
  await page.locator('[data-step="8"]').click();
  await expect(page.locator(".courseLesson")).toContainText("85 уд/мин");
  await expect(dialog(page)).toContainText("Вечерний поезд");await picture(page,"step8");
  await btn(page,"Начать шаг 8").click();
  await expect(page.locator("#title")).toContainText("Вечерний поезд");
  await expect(page.locator("#handModeSelect")).toHaveValue("both");
});
test("30 days of measured time, keyboard navigation, narrow and landscape",async({page})=>{
  await home(page);
  await page.evaluate(()=>{
    const events=Array.from({length:30},(_,i)=>({at:new Date(Date.now()-i*86400000-1000).toISOString(),attemptId:String(i),
      accuracy:i%6===0?100:94-i,tempo:80,title:"Etude",documentId:"course",seconds:i%5?(i%7+1)*135:118,partial:i===10}));
    localStorage.setItem("piano-trainer:history:v1",JSON.stringify(events));
  });
  await go(page,"month");
  await expect(page.locator(".monthChart button")).toHaveCount(30);
  await expect(page.locator(".monthReport")).toContainText("Полных проходов · 29");
  await page.locator(".monthChart button").last().press("ArrowLeft");
  await expect(page.locator(".monthChart button").nth(28)).toHaveAttribute("aria-pressed","true");
  await picture(page,"month");
  for(const [width,height] of [[320,640],[844,390]]) {
    await page.setViewportSize({width,height});await picture(page,"month-"+width);
  }
});
test("sound preview, MIDI probe and metronome are separate from scoring",async({page,context})=>{
  await page.addInitScript(()=>{
    const port={name:"Test keys",onmidimessage:null};
    Object.defineProperty(navigator,"requestMIDIAccess",{value:async()=>({inputs:new Map([["keys",port]])})});
    window.addEventListener("probe",()=>port.onmidimessage({data:[144,60,97]}));
  });
  await home(page);await go(page,"device");
  await btn(page,"Найти MIDI-вход").click();
  await expect(page.locator(".deviceMidi")).toContainText("подключён");
  await page.evaluate(()=>window.dispatchEvent(new Event("probe")));
  await expect(page.locator(".deviceMidi")).toContainText("97 / 127");
  await btn(page,"Проверить звук").click();await btn(page,"Слышу три ноты").click();
  await btn(page,"Включить автотемп").click();
  await page.locator('[data-limit="90"]').click();
  await expect(page.locator("#metronomeToggle")).toBeChecked();
  await picture(page,"device");
  await expect(page.locator("#resultCard")).toBeHidden();
  await context.setOffline(true);
  await btn(page,"Мой день").click();await go(page,"device");
  await expect(page.locator(".connectionStatus")).toContainText("Нет связи");
  await expect(page.locator('[data-limit="90"]')).toHaveAttribute("aria-pressed","true");
});
test("account opens a saved profile and step on a second browser without linking a piece",async({page,browser})=>{
  const name="course-"+randomUUID(),pass=randomUUID();
  async function login(p,create) {
    await home(p);
    await btn(p,"Мои пьесы").click();
    await p.getByPlaceholder("Имя пользователя").fill(name);
    await p.getByPlaceholder("Пароль").fill(pass);
    await btn(p,create?"Создать профиль":"Войти").click();
    await expect(dialog(p)).toContainText(name);
    await btn(p,"Закрыть студию").click();
    await p.locator("#home").click();
  }
  const second=await browser.newContext();
  try {
    await login(page,true);await go(page,"profile");
    await btn(page,"Поп").click();await btn(page,"Сохранить профиль").click();
    await page.locator(".courseEntry").click();await btn(page,"Сыграть первую ноту").click();
    const ack=page.waitForResponse(r=>r.url().endsWith("/api/practice/learner") &&
      r.request().postDataJSON().marks?.["pop-1"]===100);
    await note(page,60);
    expect((await ack).ok()).toBe(true);
    const other=await second.newPage();
    await login(other,false);
    await expect(other.locator(".courseEntry")).toContainText("Поп");
    await expect(other.locator(".courseEntry")).toContainText("Шаг 2 из 8");
  } finally {await second.close();}
});
test("wait course records an error and keeps step one available",async({page})=>{
  await home(page);await page.locator(".courseEntry").click();await btn(page,"Сыграть первую ноту").click();
  await note(page,62);await note(page,60);
  await expect(page.locator(".courseContinue")).toContainText("Ещё раз");
  await page.locator(".courseContinue").click();await note(page,60);
  await expect(page.locator(".courseContinue")).toContainText("Шаг 1 пройден");
});
