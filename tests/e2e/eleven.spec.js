import {test,expect} from "@playwright/test";
import {randomUUID} from "node:crypto";
import {writeArrangementMidi} from "../../apps/web/src/midi-writer.js";
import {courseExercise} from "../../apps/web/src/studio/course.js";
import {durations} from "../../apps/web/src/studio/learner.js";

const dialog=p=>p.locator(".studioDialog");
const button=(p,name)=>dialog(p).getByRole("button",{name,exact:true});
const click=(p,id)=>p.locator(id).click();
const home=p=>click(p,"#home");
const close=p=>click(p,".studioClose");
const shot=async(p,name)=>{
  if(process.env.ACADEMY_PREVIEW)await p.screenshot({path:process.env.ACADEMY_PREVIEW+"/eleven-"+name+".png",animations:"disabled"});
};
const note=async(p,pitch=60)=>{
  const key=p.locator('.key[data-pitch="'+pitch+'"]');
  await expect(key).toHaveClass(/waitTarget/);
  await key.evaluate(el=>{
    for(const type of ["pointerdown","pointerup"])el.dispatchEvent(new PointerEvent(type,{bubbles:true,pointerId:1}));
  });
};
const read=p=>p.evaluate(()=>{
  const scope=JSON.parse(localStorage.getItem("piano_auth_user")||"null")?.user_id??"local";
  return JSON.parse(localStorage.getItem("piano:diary:1:"+scope)||"{}");
});
async function visit(p) {
  await p.emulateMedia({reducedMotion:"reduce"});
  await p.goto("/");
  await expect(p.locator("#title")).toHaveText("Clair de Lune");
}
async function account(p,user,pass,fresh=false) {
  await home(p);await button(p,"Мои пьесы").click();
  await p.getByPlaceholder("Имя пользователя").fill(user);
  await p.getByPlaceholder("Пароль").fill(pass);
  await button(p,fresh?"Создать профиль":"Войти").click();
  await expect(dialog(p)).toContainText(user);
}
async function piano(p,length=10,name="Piece") {
  const rightHand=Array.from({length},(_,i)=>({startBeat:i,durationBeats:.95,pitch:60,velocity:85}));
  const data=writeArrangementMidi({tempoEvents:[{beat:0,bpm:100}]},{leftHand:[],rightHand});
  await p.locator("#midiFile").setInputFiles({name:name+".mid",mimeType:"audio/midi",buffer:Buffer.from(data)});
  await expect(p.locator("#title")).toHaveText(name);
}

test("five durations and a short override keep the profile unchanged",async({page})=>{
  await visit(page);await home(page);
  for(const n of durations) {
    await click(page,'[data-hub="profile"]');
    await button(page,String(n)).click();
    await button(page,"Сохранить профиль").click();
    await expect(page.locator(".dayStart")).toHaveText("Начать "+n+" минут");
    await button(page,"Репертуар").click();
    await expect(dialog(page).locator('.agenda [aria-pressed=true]')).toHaveText(n+" мин");
    await close(page);await home(page);
  }
  await button(page,"Сегодня меньше времени").click();
  await page.locator(".dayLengths").getByText("5 мин",{exact:true}).click();
  await expect(page.locator(".dayStart")).toHaveText("Начать 5 минут");
  await expect(page.locator(".learnerHub")).toContainText("30 мин в день");
  await close(page);await home(page);
  await click(page,".dayStart");await note(page);
  await expect(page.locator(".dayNext")).toContainText("Три пальца");
  await page.reload();await home(page);
  await expect(page.locator(".dayTask")).toContainText("Три пальца");
  await expect(page.locator(".dayStart")).toContainText("Продолжить");
  await click(page,".dayStart");
  for(const pitch of [60,62,64,62,60])await note(page,pitch);
  await expect(page.locator(".dayNext")).toContainText("Пять ступеней");
  await page.locator(".dayOutcome").getByText("Завершить занятие").click();
  await expect(page.locator(".daySummary")).toContainText("Завершено блоков · 2");
  await expect(page.locator(".dayStart")).toHaveText("Начать 30 минут");
});

test("a signed-in course travels offline and two outboxes converge without sharing titles",async({page,browser,baseURL})=>{
  test.setTimeout(48000);
  const user="day-"+randomUUID(),pass=randomUUID();
  const second=await browser.newContext({baseURL,viewport:{width:390,height:844}});
  const other=await second.newPage();
  const packets=[];
  const watch=p=>p.on("request",r=>{if(r.url().endsWith("/practice/diary"))packets.push(r.postData());});
  watch(page);watch(other);
  try {
    await visit(page);await account(page,user,pass,true);await close(page);
    await home(page);await click(page,".dayStart");await note(page);
    await expect(page.locator(".dayNext")).toBeVisible();
    await expect.poll(async()=> (await read(page)).events?.length).toBe(1);
    await visit(other);await account(other,user,pass);await close(other);await home(other);
    await expect(other.locator(".dayTask")).toContainText("Три пальца");
    await shot(other,"continued");
    for(const p of [page,other]) {
      await p.context().setOffline(true);
      await p.evaluate(()=>{
        const user=JSON.parse(localStorage.getItem("piano_auth_user"));
        const key="piano-trainer:history:v1:"+user.user_id;
        const rows=JSON.parse(localStorage.getItem(key)||"[]");
        for(let i=1;i<=27;i++)rows.push({attemptId:crypto.randomUUID(),at:new Date(Date.now()-i*10000).toISOString(),
          title:"Private-File.mid",documentId:"Private-Path",accuracy:95,seconds:9,dayGoal:5,tempo:80});
        localStorage.setItem(key,JSON.stringify(rows));
      });
      await p.reload();await home(p);
      await expect(p.locator(".dayRoute")).toContainText("В очереди 27");
    }
    for(const p of [page,other]) {
      await p.context().setOffline(false);
      await expect.poll(async()=> (await read(p)).queue.length).toBe(0);
    }
    for(const p of [page,other]){
      await click(p,'[data-hub="month"]');
      await expect(p.locator(".monthReport")).toContainText("Полных проходов · 55");
      await expect.poll(async()=> (await read(p)).events.length).toBe(55);
      await close(p);
    }
    expect((await read(page)).events).toEqual((await read(other)).events);
    expect(packets.join("")).not.toMatch(/Private|\.mid|\.wav|title|documentId|localRecent/i);
    await home(page);await button(page,"Мои пьесы").click();await button(page,"Выйти").click();
    await expect(page.getByPlaceholder("Пароль")).toBeVisible();await close(page);
    await home(page);await click(page,'[data-hub="month"]');
    await expect(page.locator(".monthReport")).not.toContainText("Полных проходов · 55");
    await close(page);
    await account(page,"other-"+randomUUID(),randomUUID(),true);
    await expect.poll(async()=> (await read(page)).events?.length).toBe(0);
  } finally {await second.close();}
});

test("a saved long phrase resumes in another browser and an unsaved version is never substituted",async({page,browser,baseURL})=>{
  const user="phrase-"+randomUUID(),pass=randomUUID();
  const ctx=await browser.newContext({baseURL});
  try{
    await visit(page);await piano(page,56,"Private-Work");
    await account(page,user,pass,true);await button(page,"Добавить текущую пьесу").click();
    await expect(button(page,"Синхронизировать сейчас")).toBeVisible();await close(page);
    await home(page);await button(page,"От курса к пьесе").click();
    await expect(page.getByLabel("По такт",{exact:true})).toHaveValue("4");
    await page.getByLabel("С такта",{exact:true}).fill("6");
    await page.getByLabel("Темп, %",{exact:true}).fill("75");
    await click(page,".bridgeStart");await note(page);
    await click(page,"#play");
    await expect.poll(async()=> (await read(page)).dirty).toBe(false);
    const other=await ctx.newPage();await visit(other);await account(other,user,pass);await close(other);await home(other);
    await expect(other.locator(".dayStart")).toHaveText("Открыть сохранённую версию");
    await click(other,".dayStart");
    await expect(other.locator("#title")).toHaveText("Private-Work");
    await expect(other.locator("#tempoSlider")).toHaveValue("60");
    await expect(other.locator("#chunkSelect")).toHaveValue("__bars__");
    await note(other);await click(other,"#play");await home(other);
    await expect(other.locator(".dayTask")).toContainText("Такты 6–9");
  } finally {await ctx.close();}
});

test("editing notes asks for a version and keeps the unfinished lesson until a choice",async({page})=>{
  await visit(page);await piano(page,30,"My draft");
  await home(page);await button(page,"От курса к пьесе").click();await click(page,".bridgeStart");
  await note(page);await click(page,"#play");
  const saved=(await read(page)).cursor;
  await page.locator('#motionTop [data-panel="progress"]').first().click();
  await click(page,"#tabSong");await click(page,".noteListen");
  await page.locator(".noteEdits>div").first().getByText("+",{exact:true}).click();
  await page.keyboard.press("Escape");await home(page);
  await expect(page.locator(".dayStart")).toHaveText("Открыть мои пьесы");
  await expect(button(page,"Работать с текущей версией")).toBeVisible();
  expect((await read(page)).cursor.score).toBe(saved.score);
  await button(page,"Работать с текущей версией").click();
  await click(page,".bridgeStart");
  await expect.poll(async()=> (await read(page)).cursor.score).not.toBe(saved.score);
});

for(const [style,expected] of [["classic","Ода к радости"],["jazz","Братец Яков"],["pop","Ах, скажу я вам, мама"]]) {
  test("from the final step to a first phrase · "+style,async({page})=>{
    test.setTimeout(45000);
    await page.addInitScript(style=>{
      const marks=Object.fromEntries(Array.from({length:7},(_,i)=>[style+"-"+(i+1),100]));
      localStorage.setItem("piano-trainer:learner:1:local",JSON.stringify({style,level:"regular",minutes:15,changed:1,marks}));
    },style);
    await visit(page);await home(page);await click(page,".courseEntry");
    const exercise=courseExercise({style,level:"regular"},8);
    await page.evaluate(async({notes,bpm})=>{
      /** @type {HTMLElement} */(document.querySelector('[data-start-step="8"]')).click();
      const start=performance.now()+35;
      for(const n of notes){
        await new Promise(r=>setTimeout(r,Math.max(0,start+(4+n.startBeat)*60000/bpm-performance.now())));
        const key=document.querySelector('.key[data-pitch="'+n.pitch+'"]');
        for(const type of ["pointerdown","pointerup"])key.dispatchEvent(new PointerEvent(type,{bubbles:true,pointerId:1}));
      }
    },exercise);
    await expect(page.locator(".courseBridge")).toBeVisible();
    await click(page,".courseBridge");await expect(page.locator(".bridgeExample")).toContainText(expected);
    await click(page,".bridgeExample");await expect(page.locator(".bridgeSetup")).toContainText(expected);
    await page.getByLabel("Темп, %",{exact:true}).fill("70");
    await shot(page,"bridge-"+style);
    await click(page,".bridgeStart");
    await expect(page.locator("#tempoSlider")).toHaveValue("55");
    await expect(page.locator(".key.waitTarget").first()).toBeVisible();
  });
}
