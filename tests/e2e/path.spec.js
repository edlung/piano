import {test,expect} from "@playwright/test";
import {randomUUID} from "node:crypto";
import {writeArrangementMidi} from "../../apps/web/src/midi-writer.js";
import {playInTime} from "./helpers.js";

const box=p=>p.locator(".studioDialog");
const btn=(p,name)=>box(p).getByRole("button",{name,exact:true});
const history=p=>p.evaluate(()=>{
  const user=JSON.parse(localStorage.getItem("piano_auth_user")||"null");
  return JSON.parse(localStorage.getItem("piano-trainer:history:v1"+(user?":"+user.user_id:""))||"[]");
});
async function shot(p,name) {
  if(process.env.PIANO_PREVIEW) await p.screenshot({path:process.env.PIANO_PREVIEW+"/path-"+name+".png",animations:"disabled"});
}
async function visit(p) {
  await p.emulateMedia({reducedMotion:"reduce"});
  await p.goto("/");
  await expect(p.locator("#title")).toHaveText("Clair de Lune");
}
async function piece(p,name="Nocturne",beats=[0,4]) {
  const rightHand=beats.map(startBeat=>({pitch:60,startBeat,durationBeats:.9,velocity:80}));
  const data=writeArrangementMidi({tempoEvents:[{beat:0,bpm:90}]},{leftHand:[],rightHand});
  await p.locator("#midiFile").setInputFiles({name:name+".mid",mimeType:"audio/midi",buffer:Buffer.from(data)});
  await expect(p.locator("#title")).toHaveText(name);
}
async function open(p,title="") {
  await p.locator("#practice").click();
  await p.getByText("План на сегодня и карта ошибок",{exact:true}).click();
  await expect(box(p)).toBeVisible();
  if(title) await btn(p,title).click();
}
async function login(p,name,pass,create=false) {
  await open(p,"Мои пьесы");
  await p.getByPlaceholder("Имя пользователя").fill(name);
  await p.getByPlaceholder("Пароль").fill(pass);
  await btn(p,create?"Создать профиль":"Войти").click();
  await expect(box(p)).toContainText(name);
}
async function seed(p,n,bar=1) {
  await p.evaluate(({n,bar})=>{
    const user=JSON.parse(localStorage.getItem("piano_auth_user")||"null");
    const key="piano-trainer:history:v1"+(user?":"+user.user_id:"");
    const rows=JSON.parse(localStorage.getItem(key)||"[]");
    const [base]=rows;
    const day=new Date();
    day.setHours(10,0,0,0);
    for(let i=0;i<n;i++) {
      const index=i?0:bar;
      const at=new Date(day);
      if(!i)at.setDate(day.getDate()-2);
      at.setSeconds(i);
      rows.push({...base,at:at.toISOString(),attemptId:crypto.randomUUID(),seconds:20,
        accuracy:i?100:75,insight:{...base.insight,hand:"right",first:index,last:index,
          bars:[{index,count:4,missed:i?0:1,late:0,extra:0,left:0,right:i?0:1}] }});
    }
    localStorage.setItem(key,JSON.stringify(rows.slice(1)));
  },{n,bar});
}
async function press(p) {await p.locator('.key[data-pitch="60"]').click({force:true});}
async function memory(p,number=1) {
  await open(p,"Наизусть");
  await btn(p,"Правая").click();
  await box(p).getByLabel("По такт").fill(String(number));
  await box(p).getByLabel("С такта").fill(String(number));
  await box(p).getByLabel("Такт отсчёта",{exact:true}).uncheck();
  await p.locator(".duetStart button").click();
  await press(p);
  await expect(p.locator(".recallRecap")).toContainText("Пройдено");
  await p.locator(".recallRecap").getByText("К пьесе").click();
}
async function add(p) {
  await btn(p,"Добавить текущую пьесу").click();
  await expect(btn(p,"Синхронизировать сейчас")).toBeVisible();
}
async function load(p) {
  await box(p).locator(".scoreRows button").filter({hasText:"Nocturne"}).last().click();
  await expect(p.locator("#title")).toHaveText("Nocturne");
  await expect(box(p)).toBeHidden();
}
const close=p=>p.locator(".studioClose").click();
test("a profile reports all 30 attempts on an unopened score, then offers the overdue bar",async({page,browser,baseURL})=>{
  test.setTimeout(37000);
  const user="learn-"+randomUUID(),pass=randomUUID();
  const c=await browser.newContext({baseURL,viewport:{width:320,height:735}});
  try {
    await visit(page);await piece(page);await memory(page);
    await seed(page,30);
    await page.evaluate(()=>{
      for(const k of Object.keys(localStorage)) if(k.startsWith("piano-trainer:study:")) localStorage.removeItem(k);
    });
    await open(page);
    await expect(page.locator(".priorityPlay")).toContainText("Такт 2");
    await close(page);
    await login(page,user,pass,true);
    const transfer=page.getByLabel(/Добавить в профиль локальные попытки/);
    await expect(transfer).not.toBeChecked();
    await transfer.check();
    await add(page);
    const other=await c.newPage();
    await visit(other);await login(other,user,pass);
    await close(other);await open(other,"Мои упражнения и отчёт за неделю");
    await expect(other.locator(".weeklyReport")).toContainText("10 мин · Попытки 30 · Дни за инструментом 2/7");
    expect(await history(other)).toHaveLength(0);
    await shot(other,"week");await btn(other,"Мои пьесы").click();
    await load(other);
    expect(await history(other)).toHaveLength(24);
    await open(other);
    const go=other.locator(".priorityPlay");
    await expect(go).toContainText("Пора повторить · 75 %");
    await expect(go).toContainText("Такт 2 · Правая");
    await expect(go).toBeInViewport({ratio:1});await shot(other,"due");
    await go.click();
    await expect(other.locator("#playButton")).not.toHaveAttribute("aria-label","Воспроизвести");
    await other.locator("#play").click();
    await open(other,"Мои пьесы");await btn(other,"Выйти").click();
    await expect(other.getByPlaceholder("Пароль")).toBeVisible();
    expect(await history(other)).toHaveLength(0);
  } finally {await c.close();}
});
test("a bridge isolates attacks, offers a full phrase after two repetitions and restores selection",async({page})=>{
  test.setTimeout(26000);
  await visit(page);await piece(page,"Étude",[0,3,4,6]);
  await open(page,"Стыки тактов");
  await btn(page,"Послушать переход").click();
  await expect(btn(page,"Послушать переход")).toHaveAttribute("aria-pressed","true");
  await box(page).getByLabel("Такт отсчёта").uncheck();
  await shot(page,"bridge");
  for(let i=0;i<2;i++) {
    // The last note of the first bar and the first of the second, a beat apart.
    await playInTime(page,[[0,[60]],[1,[60]]],i?page.locator(".pathRecap button").first():btn(page,"Повторить за тренажёром"));
    await expect(page.locator(".pathRecap")).toContainText((i+1)+"/2");
  }
  const rows=await history(page);
  expect(rows).toHaveLength(2);
  expect(rows[0].insight.passage.short).toBe(true);
  expect(rows[0].insight.bars.reduce((s,r)=>s+r.count,0)).toBe(2);
  await page.locator(".pathRecap").getByText("Сыграть оба такта").click();
  await expect(page.locator(".pathStrip")).toContainText("Вместе");
  await page.locator(".pathStrip button").click();
  await expect(page.locator(".pathStrip")).toBeHidden();
  await open(page,"Карта освоения");
  await expect(page.locator('.masteryGrid [data-side="both"]').first()).toHaveText("—");
});
test("a complete recital is distinct from a stop and carries to a second device",async({page,browser,baseURL})=>{
  test.setTimeout(31000);
  const c=await browser.newContext({baseURL,viewport:{width:390,height:844}});
  try {
    await visit(page);await piece(page,"Nocturne",[0]);
    await open(page,"Репертуар");
    await box(page).getByLabel("В работе").check();
    await expect(page.locator(".agendaItem")).toContainText("10 мин");
    await btn(page,"5 мин").click();
    await expect(page.locator(".agendaItem")).toContainText("5 мин");
    await box(page).getByLabel("Такт отсчёта").uncheck();
    await btn(page,"Сыграть целиком без подсказок").click();
    await expect(page.locator(".key.expected,.key.lit")).toHaveCount(0);
    await press(page);
    await expect(page.locator(".pathRecap")).toContainText("Полное исполнение");
    await page.locator(".pathRecap").getByText("К пьесе").click();
    await open(page,"Репертуар");
    await expect(box(page)).toContainText("Есть полный проход");
    await close(page);
    const user="recital-"+randomUUID(),pass=randomUUID();
    await login(page,user,pass,true);
    const transfer=page.getByLabel(/Добавить в профиль локальные попытки/);
    await expect(transfer).not.toBeChecked();
    await transfer.check();
    await add(page);
    const other=await c.newPage();
    await visit(other);await login(other,user,pass);await load(other);
    await open(other,"Репертуар");
    await expect(box(other)).toContainText("Есть полный проход");
    await expect(box(other)).toContainText("Точность 100 %");
    await shot(other,"recital");
  } finally {await c.close();}
});
test("review navigates disputed attacks, adds a note and undoes it",async({page})=>{
  await visit(page);
  await page.evaluate(()=>{
    const notes=[{id:"p",pitch:60,velocity:76,start:0,duration:1,hand:"right"},{id:"q",pitch:67,velocity:70,start:2,duration:1,hand:"right"}];
    const analysis={tempo:120,duration:3,waveform:[20,50],comparison:{primaryOnly:["p"],suspect:[],alternateOnly:[{pitch:69,start:1,duration:.6,velocity:70}],matched:1}};
    /** @type {any} */(window).__PIANO_TRAINER_TEST__.loadAudioImportResult({jobId:"review",timelineTrack:{id:"review",name:"Review",analysis,notes}});
  });
  await open(page,"Запись");
  await expect(box(page)).toContainText("Расхождение 1 / 2");
  await box(page).getByLabel("Следующее расхождение").click();
  await btn(page,"Добавить эту ноту").click();
  await expect(box(page)).toContainText("Расхождение 1 / 1");
  await btn(page,"Отменить правку").click();
  await expect(box(page)).toContainText("Расхождение 2 / 2");
  await box(page).getByLabel("Предыдущее расхождение").click();
  await btn(page,"Убрать эту ноту").click();
  await expect(box(page)).toContainText("Расхождение 1 / 1");
});

test("disconnected players keep both bars and refresh a pinned copy after reconnection",async({browser,page,baseURL,context})=>{
  test.setTimeout(50000);
  const c=await browser.newContext({baseURL});
  const user="pair-"+randomUUID(),pass=randomUUID();
  const other=await c.newPage();
  try {
    await visit(page);await piece(page);await login(page,user,pass,true);await add(page);
    await close(page);
    await visit(other);await login(other,user,pass);await load(other);
    await open(other,"Мои пьесы");await btn(other,"Закрепить текущую офлайн").click();
    await expect(btn(other,"Открепить")).toBeVisible();await close(other);
    await context.setOffline(true);await c.setOffline(true);
    await memory(page,1);await memory(other,2);
    const queued=async p=>{
      await open(p,"Мои пьесы");
      await btn(p,"Синхронизировать сейчас").click();
      await expect(p.locator(".syncBadge")).toContainText("В очереди");
      await close(p);
    };
    await queued(page);await queued(other);
    const delivered=p=>p.waitForResponse(res=>res.request().method()==="PUT" && res.status()===200);
    const a=delivered(page);await context.setOffline(false);await a;
    const b=delivered(other);await c.setOffline(false);await b;
    await expect.poll(async()=> (await history(other)).length).toBe(2);
    await open(other,"Карта освоения");
    await expect(other.locator(".masteryGrid [data-side=right]")).toHaveText(["100 %","100 %"]);
    await close(other);
    await open(other,"Мои пьесы");
    await expect(other.locator(".syncBadge")).toContainText("Сохранено на Mac mini");
    await c.setOffline(true);
    await btn(other,"Nocturne").click();
    await expect(box(other)).toBeHidden();
    await open(other,"Карта освоения");
    await expect(other.locator(".masteryGrid [data-side=right]")).toHaveText(["100 %","100 %"]);
    await c.setOffline(false);
    await openFromShelf(page);
    await open(page,"Карта освоения");
    await expect(page.locator(".masteryGrid [data-side=right]")).toHaveText(["100 %","100 %"]);
    expect(await history(page)).toHaveLength(2);
  } finally {await c.close();}
});
async function openFromShelf(p) {await open(p,"Мои пьесы");await load(p);}

test("relinking checks the original file locally and rejects a different file",async({page})=>{
  await visit(page);
  let uploads=0;
  page.on("request",r=>{if(r.method()==="POST") uploads++;});
  await page.evaluate(async()=>{
    const sum=new Uint8Array(await crypto.subtle.digest("SHA-256",new Uint8Array([11,12,13])));
    const sourceProof={digest:Array.from(sum,x=>x.toString(16).padStart(2,"0")).join(""),start:0,end:null};
    const analysis={tempo:100,duration:3,waveform:[20],sourceProof};
    const notes=[{id:"a",pitch:65,start:0,duration:1,hand:"right",velocity:60}];
    /** @type {any} */(window).__PIANO_TRAINER_TEST__.loadAudioImportResult({jobId:"reattach",timelineTrack:{id:"a",name:"Review",analysis,notes}});
  });
  await open(page,"Запись");
  const pick=box(page).getByLabel("Исходный аудиофайл");
  const file=bytes=>({name:"music.wav",mimeType:"audio/wav",buffer:Buffer.from(bytes)});
  await pick.setInputFiles(file([42]));
  await expect(box(page)).toContainText("Файл отличается");
  await pick.setInputFiles(file([11,12,13]));
  await expect(box(page).locator("audio")).toHaveCount(1);
  expect(uploads).toBe(0);
});

test("stopping a recital preserves the goal without credit for a full performance",async({page})=>{
  await visit(page);await piece(page,"Nocturne",[0,3,6]);
  await open(page,"Репертуар");
  await box(page).getByLabel("В работе").check();
  await box(page).getByLabel("Такт отсчёта").uncheck();
  await btn(page,"Сыграть целиком без подсказок").click();
  await press(page);
  await page.locator(".pathStrip button").click();
  await open(page,"Репертуар");
  expect((await history(page)).at(-1)).toMatchObject({partial:true,fragment:"Репетиция · незавершённое исполнение"});
  await expect(box(page)).toContainText("Полный проход в целевом темпе ещё впереди");
  await expect(box(page).getByLabel("В работе")).toBeChecked();
});
