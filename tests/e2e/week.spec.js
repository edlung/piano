import {test,expect} from "@playwright/test";
import {randomUUID} from "node:crypto";
import {writeArrangementMidi} from "../../apps/web/src/midi-writer.js";

const dialog=p=>p.locator(".studioDialog");
const btn=(p,name)=>dialog(p).getByRole("button",{name,exact:true});
const teacher=p=>dialog(p).locator('[data-academy="teacher"]').click();
const day=(p,i)=>p.locator(".dayRail button").nth(i);
const open=p=>p.locator("#home").click();
const next=p=>p.locator(".lessonContinue");
const start=p=>p.locator(".weekStart");
const note=(pitch=60,startBeat=0,durationBeats=.65)=>({pitch,startBeat,durationBeats,velocity:80});
const book=p=>p.evaluate(()=>{
  const user=JSON.parse(localStorage.getItem("piano_auth_user")||"null");
  const k="piano-trainer:history:v1"+(user?":"+user.user_id:"");
  return JSON.parse(localStorage.getItem(k)||"[]");
});
async function visit(p) {
  await p.emulateMedia({reducedMotion:"reduce"});
  await p.goto("/");
  await expect(p.locator("#title")).toHaveText("Clair de Lune");
}
async function setup(p,notes=[note()]) {
  await visit(p);
  const bytes=writeArrangementMidi({tempoEvents:[{beat:0,bpm:75}]},{leftHand:[],rightHand:notes});
  await p.locator("#midiFile").setInputFiles({name:"Cantabile.mid",mimeType:"audio/midi",buffer:Buffer.from(bytes)});
  await expect(p.locator("#title")).toHaveText("Cantabile");
  await open(p);await teacher(p);
  await dialog(p).getByLabel("Такт отсчёта перед игрой с оценкой").uncheck();
}
async function shot(p,id) {
  if(process.env.ACADEMY_PREVIEW) await p.screenshot({path:process.env.ACADEMY_PREVIEW+"/academy-week-"+id+".png",animations:"disabled"});
}
async function login(p,name,password,create=false) {
  await btn(p,"Мои пьесы").click();
  await p.getByPlaceholder("Имя пользователя").fill(name);
  await p.getByPlaceholder("Пароль").fill(password);
  await btn(p,create?"Создать профиль":"Войти").click();
  await expect(dialog(p)).toContainText(name);
}
async function attack(p,button) {
  // Both gestures happen on one beat even on a busy machine.
  await expect(button).toBeVisible();
  await button.evaluate(el=>{
    /** @type {HTMLElement} */(el).click();
    const key=document.querySelector('.key[data-pitch="60"]');
    for(const type of ["pointerdown","pointerup"]) key.dispatchEvent(new PointerEvent(type,{bubbles:true,pointerId:1}));
  });
  await expect(dialog(p)).toBeHidden();
}

test("week earns one task per performance and keeps the exact continuation offline",async({page,context})=>{
  await setup(page);
  await page.waitForFunction(()=>!!navigator.serviceWorker.controller);
  await shot(page,"first");
  await attack(page,start(page));
  await expect(next(page)).toContainText("Зачтено 1 из 7");
  await expect(next(page)).toContainText("День 2");
  await expect(next(page)).toBeFocused();
  await shot(page,"result");
  await attack(page,next(page));
  await expect(next(page)).toContainText("Зачтено 2 из 7");
  expect((await book(page)).map(row=>row.insight.week.index)).toEqual([0,1]);
  await context.setOffline(true);
  try {
    await page.reload();
    await expect(page.locator("#title")).toHaveText("Cantabile");
    await open(page);
    await expect(page.locator(".weekGo")).toContainText("День 3");
    await expect(page.locator(".weekCount")).toHaveText("2/7");
    await shot(page,"resume");
    await btn(page,"Все дни").click();
    await expect(day(page,2)).toHaveAttribute("aria-pressed","true");
    await expect(page.locator(".dayRail [data-state=done]")).toHaveCount(2);
    await expect(dialog(page).getByLabel("Такт отсчёта перед игрой с оценкой")).not.toBeChecked();
    await attack(page,start(page));
    await expect(next(page)).toContainText("Зачтено 3 из 7");
    await page.locator("#resultCloseButton").click();
    await open(page);await btn(page,"План").click();
    await expect(page.locator(".lessonRing")).toHaveText("0/3");
    await expect(page.locator(".weekGo")).toContainText("День 4");
  } finally {await context.setOffline(false);}
});

test("a missed or slowed control needs a retry and never erases an earlier pass",async({page})=>{
  await setup(page,[note(60,0,1.55)]);
  await day(page,6).click();
  await start(page).click();
  await expect(next(page)).toContainText("Повторить задание 7");
  await attack(page,next(page));
  await page.keyboard.press("BracketLeft");
  await expect(page.locator("#tempoSlider")).toHaveValue("95");
  await page.waitForTimeout(160);
  await page.keyboard.press("BracketRight");
  await expect(next(page)).toContainText("Держите темп от 100 %");
  await expect(page.locator("#resultAccuracy")).toHaveText("100 %");
  await attack(page,next(page));
  await expect(next(page)).toContainText("Зачтено 1 из 7");
  await page.locator("#resultCloseButton").click();
  await open(page);await teacher(page);
  await day(page,6).click();
  await expect(start(page)).toHaveText("Сыграть ещё раз");
  await start(page).click();
  await expect(next(page)).toContainText("Зачтено 1 из 7");
  await page.locator("#resultCloseButton").click();
  await open(page);await teacher(page);await day(page,6).click();
  await expect(page.locator(".weekEarned")).toContainText("100 %");
  await expect(page.locator(".weekRetry")).toContainText("Последняя попытка · 0 %");
});

test("all seven days lead to a summary, previewing a replacement is reversible",async({page})=>{
  await setup(page);
  for(let i=0;i<7;i++) {
    await attack(page,i?next(page):start(page));
    await expect(next(page)).toContainText("Зачтено "+(i+1)+" из 7");
  }
  await next(page).click();
  await expect(page.locator(".weekSummary")).toContainText("100 %");
  await expect(page.locator(".dayRail [data-state=done]")).toHaveCount(7);
  await shot(page,"complete");
  await btn(page,"Составить следующую неделю").click();
  await expect(page.locator(".weekCount")).toHaveText("0/7");
  await btn(page,"Оставить текущую программу").click();
  await expect(page.locator(".weekCount")).toHaveText("7/7");
  await btn(page,"Составить следующую неделю").click();
  await day(page,1).click();await attack(page,start(page));
  await expect(next(page)).toContainText("Зачтено 1 из 7");
  const rows=await book(page);
  expect(rows).toHaveLength(8);
  expect(rows[7].insight.week.id).not.toBe(rows[0].insight.week.id);
});

test("a library user can pick up the fixed programme on a second device beyond 24 history rows",async({page,browser,baseURL})=>{
  const second=await browser.newContext({baseURL,viewport:{width:390,height:844},hasTouch:true,isMobile:true});
  try {
    await setup(page);
    await day(page,1).click();await attack(page,start(page));
    await expect(next(page)).toContainText("Зачтено 1 из 7");
    await page.locator("#resultCloseButton").click();
    const original=(await book(page))[0];
    await page.evaluate(row=>{
      const fillers=Array.from({length:28},(_,i)=>({...row,at:new Date(Date.now()+i).toISOString(),
        attemptId:crypto.randomUUID(),insight:{...row.insight,week:undefined}}));
      localStorage.setItem("piano-trainer:history:v1",JSON.stringify([row,...fillers]));
    },original);
    const name="week-"+randomUUID(),password=randomUUID();
    await open(page);await login(page,name,password,true);
    await page.getByLabel(/Добавить в профиль локальные попытки/).check();
    await btn(page,"Добавить текущую пьесу").click();
    await expect(btn(page,"Синхронизировать сейчас")).toBeVisible();
    const other=await second.newPage();
    await visit(other);await open(other);await login(other,name,password);
    await dialog(other).locator(".scoreRows button").filter({hasText:"Cantabile"}).first().click();
    await expect(other.locator("#title")).toHaveText("Cantabile");
    const rows=await book(other);
    expect(rows).toHaveLength(24);expect(rows.some(r=>r.insight.week)).toBe(false);
    await open(other);
    await expect(other.locator(".weekGo")).toContainText("День 3");
    await btn(other,"Все дни").click();
    await expect(day(other,1)).toHaveAttribute("data-state","done");
    await expect(other.locator(".weekCount")).toHaveText("1/7");
    await expect(day(other,2)).toHaveAttribute("aria-pressed","true");
    await shot(other,"phone");
    expect(await other.locator(".studioContent").evaluate(el=>el.scrollWidth-el.clientWidth)).toBeLessThanOrEqual(1);
    await attack(other,start(other));
    await expect(next(other)).toContainText("Зачтено 2 из 7");
    const last=(await book(other)).at(-1);
    expect(last.insight.week.id).toBe(original.insight.week.id);
  } finally {await second.close();}
});

test("different days completed offline on two devices merge without double credit",async({page,context,browser,baseURL})=>{
  test.setTimeout(50000);
  const second=await browser.newContext({baseURL});
  const user="parallel-"+randomUUID(),pass=randomUUID();
  try {
    await setup(page);
    await day(page,1).click();
    await attack(page,start(page));
    await expect(next(page)).toContainText("Зачтено 1 из 7");
    await page.locator("#resultCloseButton").click();
    await open(page);await login(page,user,pass,true);
    await page.getByLabel(/Добавить в профиль локальные попытки/).check();
    await btn(page,"Добавить текущую пьесу").click();
    await expect(btn(page,"Синхронизировать сейчас")).toBeVisible();
    await btn(page,"Закрыть студию").click();
    const other=await second.newPage();
    await visit(other);await open(other);await login(other,user,pass);
    await dialog(other).locator(".scoreRows button").filter({hasText:"Cantabile"}).first().click();
    await expect(other.locator("#title")).toHaveText("Cantabile");
    await context.setOffline(true);await second.setOffline(true);
    for(const {p,i} of [{p:page,i:2},{p:other,i:4}]) {
      await open(p);await btn(p,"Все дни").click();await day(p,i).click();
      await attack(p,start(p));
      await expect(next(p)).toContainText("Зачтено 2 из 7");
      await p.locator("#resultCloseButton").click();
      await open(p);await btn(p,"Мои пьесы").click();
      await btn(p,"Синхронизировать сейчас").click();
      await expect(p.locator(".syncBadge")).toContainText("В очереди");
      await btn(p,"Закрыть студию").click();
    }
    const ack=p=>p.waitForResponse(r=>r.request().method()==="PUT" && r.status()===200);
    const a=ack(page);await context.setOffline(false);await a;
    const b=ack(other);await second.setOffline(false);await b;
    await expect.poll(async()=>(await book(other)).length).toBe(3);
    await open(other);await btn(other,"Все дни").click();
    await expect(other.locator(".weekCount")).toHaveText("3/7");
    for(const i of [1,2,4]) await expect(day(other,i)).toHaveAttribute("data-state","done");
    await shot(other,"merged");
  } finally {await second.close();await context.setOffline(false);}
});

test("the 320px agenda opens from My Day and an unrelated pass earns no credit",async({page})=>{
  await page.setViewportSize({width:320,height:675});
  await setup(page);
  await day(page,1).click();await attack(page,start(page));
  await expect(next(page)).toContainText("Зачтено 1 из 7");
  await page.locator("#resultCloseButton").click();
  await open(page);await btn(page,"План").click();
  await attack(page,page.locator(".trainingStep").first());
  await expect(next(page)).toContainText("Шаг 2");
  await page.locator("#resultCloseButton").click();await open(page);
  await expect(page.locator(".weekCount")).toHaveText("1/7");
  await btn(page,"Все дни").click();
  await expect(day(page,2)).toHaveAttribute("aria-pressed","true");
  expect(await page.locator(".studioContent").evaluate(el=>el.scrollWidth-el.clientWidth)).toBeLessThanOrEqual(1);
  await shot(page,"compact");
});

async function complete(p) {
  for(let i=0;i<7;i++) {
    await attack(p,i?next(p):start(p));
    await expect(next(p)).toContainText("Зачтено "+(i+1)+" из 7");
  }
  await next(p).click();
  await expect(p.locator(".weekTip")).toBeVisible();
}
async function returnToWeek(p) {
  await open(p);
  await btn(p,"Открыть программу недели").click();
}
const historyButton=p=>p.locator(".weekHistory");
const noOverflow=async p=>expect(await p.locator(".studioContent").evaluate(el=>el.scrollWidth-el.clientWidth)).toBeLessThanOrEqual(1);

test("series keeps two real completions, lets you inspect each week offline and go back to the selected day",async({page:p,context})=>{
  await setup(p);
  await complete(p);
  await expect(historyButton(p)).toHaveText("История недель · 1");
  await btn(p,"Составить следующую неделю").click();
  await expect(btn(p,"По совету")).toHaveAttribute("aria-pressed","true");
  await btn(p,"По плану").click();
  await expect(btn(p,"По плану")).toHaveAttribute("aria-pressed","true");
  await btn(p,"По совету").click();
  await complete(p);
  await expect(historyButton(p)).toContainText("· 2");
  await p.waitForFunction(()=>!!navigator.serviceWorker.controller);
  await context.setOffline(true);
  try {
    await p.reload();await expect(p.locator("#title")).toHaveText("Cantabile");
    await returnToWeek(p);
    await day(p,2).click();
    await historyButton(p).click();
    await expect(btn(p,"Вернуться к программе")).toBeFocused();
    const buttons=p.locator(".weekGraph button");
    await expect(buttons).toHaveCount(2);
    await expect(p.locator(".weekCompare")).toContainText("Тот же фрагмент");
    await expect(p.locator(".weekPasses li")).toHaveCount(7);
    await buttons.nth(1).click();
    await expect(p.locator(".weekSnapshot")).toContainText("первая сохранённая неделя");
    await expect(start(p)).toHaveCount(0);
    await btn(p,"Вернуться к программе").click();
    await expect(day(p,2)).toHaveAttribute("aria-pressed","true");
    await expect(historyButton(p)).toBeFocused();
    await expect(p.locator(".weekCount")).toHaveText("7/7");
  } finally {await context.setOffline(false);}
});

test("series travels to another device with no old diary and survives a partial replacement",async({page:p,browser,baseURL})=>{
  const second=await browser.newContext({baseURL,viewport:{width:390,height:844},hasTouch:true,isMobile:true});
  try {
    await setup(p);
    await complete(p);
    await btn(p,"Составить следующую неделю").click();
    await day(p,1).click();await attack(p,start(p));
    await expect(next(p)).toContainText("Зачтено 1 из 7");
    await p.locator("#resultCloseButton").click();
    await p.evaluate(()=>localStorage.removeItem("piano-trainer:history:v1"));
    const name="history-"+randomUUID(),password=randomUUID();
    await open(p);await login(p,name,password,true);
    const transfer=dialog(p).getByLabel(/локальную программу этой пьесы/);
    await expect(transfer).not.toBeChecked();
    await transfer.check();
    await btn(p,"Добавить текущую пьесу").click();
    await expect(btn(p,"Синхронизировать сейчас")).toBeVisible();
    const other=await second.newPage();
    await visit(other);await open(other);await login(other,name,password);
    await dialog(other).locator(".scoreRows button").filter({hasText:"Cantabile"}).first().click();
    await expect(other.locator("#title")).toHaveText("Cantabile");
    expect(await book(other)).toHaveLength(0);
    await returnToWeek(other);
    await expect(other.locator(".weekCount")).toHaveText("1/7");
    await expect(historyButton(other)).toHaveText("История недель · 1");
    await historyButton(other).click();
    await expect(other.locator(".weekPasses li")).toHaveCount(7);
    await noOverflow(other);
    await btn(other,"Вернуться к программе").click();
    await btn(other,"Пересмотреть программу").click();
    await day(other,1).click();await attack(other,start(other));
    await expect(next(other)).toContainText("Зачтено 1 из 7");
    await other.locator("#resultCloseButton").click();
    await returnToWeek(other);
    await expect(historyButton(other)).toHaveText("История недель · 1");
  } finally {await second.close();}
});

test("series compares only like controls, explains the recommendation and applies it at launch",async({page:p})=>{
  await setup(p);await day(p,1).click();await attack(p,start(p));
  await expect(next(p)).toContainText("Зачтено 1 из 7");
  await p.locator("#resultCloseButton").click();
  // Populate a three-week record with different best marks, including an older
  // faster control, without changing the song's layout or the daily diary.
  await p.evaluate(id=>{
    const key=Object.keys(localStorage).find(k=>k.startsWith("piano-trainer:study:v1:") && JSON.parse(localStorage[k]).week?.id===id);
    const data=JSON.parse(localStorage[key]),plan=data.week;
    const build=(n,day,accuracy,rhythm,tempo)=>{
      const tasks=plan.tasks.map((t,i)=>({...t,tempo:i===6?tempo:80}));
      const marks=tasks.map((t,i)=>({best:{accuracy:i===6?accuracy:98,extras:0,minimum:t.tempo,
        rhythm:t.mode==="wait"?null:i===6?rhythm:i===3 && n===0?68:95,at:plan.created-n+1}}));
      return {...plan,tasks,marks,day,id:n?crypto.randomUUID():id,created:plan.created-n};
    };
    data.week={...build(0,"2026-12-13",98,96,95),history:[build(1,"2026-12-06",92,85,95),build(2,"2026-11-29",93,84,100)]};
    localStorage[key]=JSON.stringify(data);
  },(await book(p))[0].insight.week.id);
  await returnToWeek(p);
  await expect(p.locator(".weekTip")).toContainText("Укрепите ритм");
  await shot(p,"advice");
  await p.setViewportSize({width:390,height:844});
  await historyButton(p).click();
  await expect(p.locator(".weekCompare")).toContainText("+6 п. п.");
  await expect(p.locator(".weekCompare")).toContainText("+11 п. п.");
  await noOverflow(p);await shot(p,"progress");
  await p.setViewportSize({width:320,height:620});
  await noOverflow(p);
  await p.locator(".weekGraph button").nth(1).click();
  await expect(p.locator(".weekCompare")).toContainText("Темп изменился");
  await expect(p.locator(".weekCompare")).toContainText("−5 п. п.");
  await expect(p.locator(".weekCompare td.up")).toHaveCount(0);
  await noOverflow(p);await shot(p,"small-history");
  await btn(p,"Вернуться к программе").click();
  await btn(p,"Составить следующую неделю").click();
  await expect(p.locator(".dayDetail")).toContainText("Выровняйте пульс");
  await expect(p.locator(".dayDetail")).toContainText("75 %");
  await btn(p,"По плану").click();
  await expect(p.locator(".dayDetail")).not.toContainText("Выровняйте пульс");
  await btn(p,"Оставить текущую программу").click();
  await expect(historyButton(p)).toContainText("· 3");
  await btn(p,"Составить следующую неделю").click();
  await noOverflow(p);
  await attack(p,start(p));
  await expect(next(p)).toContainText("Зачтено 1 из 7");
  await p.locator("#resultCloseButton").click();
  await returnToWeek(p);
  await expect(historyButton(p)).toHaveText("История недель · 3");
  await day(p,0).click();
  await expect(p.locator(".dayDetail")).toContainText("Выровняйте пульс");
});
