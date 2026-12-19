import {test,expect} from "@playwright/test";
import {randomUUID} from "node:crypto";
import {writeArrangementMidi} from "../../apps/web/src/midi-writer.js";

// Route interception must see requests directly, including in WebKit.
// The native service worker is covered by the separate offline suite.
test.use({serviceWorkers:"block"});

const dlg=p=>p.locator(".studioDialog");
const action=(p,name)=>dlg(p).getByRole("button",{name,exact:true});
async function visit(p) {
  await p.emulateMedia({reducedMotion:"reduce"});
  await p.goto("/");
  await expect(p.locator("#title")).toHaveText("Clair de Lune");
}
async function shelf(p) {
  await p.locator("#home").click();
  await action(p,"Мои пьесы").click();
}
async function signIn(p,user,password,fresh) {
  await p.getByPlaceholder("Имя пользователя").fill(user);
  await p.getByPlaceholder("Пароль").fill(password);
  await action(p,fresh?"Создать профиль":"Войти").click();
  await expect(dlg(p)).toContainText(user);
}
async function piece(p) {
  const rightHand=[60,62,64,65].map((pitch,startBeat)=>({pitch,startBeat,durationBeats:.92,velocity:78}));
  const buffer=Buffer.from(writeArrangementMidi({tempoEvents:[{beat:0,bpm:120}]},{leftHand:[],rightHand}));
  await p.locator("#midiFile").setInputFiles({name:"Version.mid",mimeType:"audio/midi",buffer});
  await expect(p.locator("#title")).toHaveText("Version");
}
async function drafts(p) {
  return p.evaluate(()=>new Promise(resolve=>{
    const req=indexedDB.open("piano-lesson-drafts");
    req.onsuccess=()=>{
      const read=req.result.transaction("drafts").objectStore("drafts").getAll();
      read.onsuccess=()=>{
        resolve(read.result.map(r=>[r.dirty,r.project.arrangement.rightHand[0].pitch]));
        req.result.close();
      };
    };
  }));
}
test("two tabs keep the edit and the second clean performance",async({page:p,context})=>{
  await visit(p);await piece(p);
  await expect.poll(()=>drafts(p)).toEqual([[false,60]]);
  const second=await context.newPage();
  await second.goto("/");await expect(second.locator("#title")).toHaveText("Version");
  await p.locator('#motionTop [data-panel="progress"]').first().click();
  await p.locator("#tabSong").click();await p.locator(".noteListen").click();
  await p.locator(".noteEdits>div").first().getByText("+",{exact:true}).click();
  await expect.poll(()=>drafts(p)).toEqual([[true,61]]);
  await second.locator("#learn").click();
  for(const n of [60,62,64,65]) {
    const k=second.locator('.key[data-pitch="'+n+'"]');
    await expect(k).toHaveClass(/waitTarget/);
    await k.click();
  }
  await expect(second.locator("#resultCard")).toBeVisible();
  await expect.poll(()=>drafts(p)).toEqual(expect.arrayContaining([[true,61],[false,60]]));
  await second.locator("#resultCloseButton").click();
  await second.locator('[data-panel="library"]').first().click();
  await expect(second.locator("#continueTitle")).toContainText("другая вкладка");
  await second.locator("#recentList button").filter({hasText:"Version"}).first().click();
  await expect(second.locator("body")).toHaveClass(/hasEdits/);
});

test("a lost PUT response is acknowledged once after reconnect",async({page:p})=>{
  await visit(p);await shelf(p);
  await signIn(p,"receipt-"+randomUUID(),randomUUID(),true);
  await action(p,"Добавить текущую пьесу").click();
  const send=action(p,"Синхронизировать сейчас");
  await expect(send).toBeVisible();
  let accepted=0,tries=0;
  await p.route("**/api/projects/*",async route=>{
    if(route.request().method()!=="PUT")return route.continue();
    tries++;
    const answer=await route.fetch();
    if(answer.ok())accepted++;
    if(tries===1)return route.abort("failed");
    return route.fulfill({response:answer});
  });
  await send.click();
  await expect.poll(()=>accepted).toBe(1);
  await expect(dlg(p)).toContainText("В очереди на этом устройстве");
  await p.evaluate(()=>window.dispatchEvent(new Event("online")));
  await expect.poll(()=>tries).toBeGreaterThanOrEqual(2);
  await expect(p.locator(".syncBadge")).toContainText("Сохранено на Mac mini");
  await dlg(p).locator(".studioClose").click();await shelf(p);
  await expect(dlg(p)).not.toContainText("Конфликт версий");
  await expect(dlg(p)).not.toContainText("В очереди на этом устройстве");
  expect(accepted).toBe(1);
});

test("a 401 keeps unsent course work scoped until re-login",async({page:p})=>{
  const user="expired-"+randomUUID(),pass=randomUUID();
  await visit(p);await shelf(p);
  await signIn(p,user,pass,true);
  await dlg(p).locator(".studioClose").click();
  const who=await p.evaluate(()=>JSON.parse(localStorage.getItem("piano_auth_user")).user_id);
  await p.route("**/api/practice/diary",route=>route.fulfill({status:401,json:{detail:"Expired session"}}));
  await p.locator("#home").click();
  await expect.poll(()=>p.evaluate(()=>localStorage.getItem("piano:expired-owner"))).toBe(who);
  await p.locator(".dayStart").click();
  const key=p.locator('.key[data-pitch="60"]');
  await expect(key).toHaveClass(/waitTarget/);await key.click();
  await expect(p.locator(".dayNext")).toContainText("Три пальца");
  const ledger=()=>p.evaluate(id=>JSON.parse(localStorage.getItem("piano:diary:1:"+id)),who);
  expect((await ledger()).queue).toHaveLength(1);
  expect(await p.evaluate(()=>localStorage.getItem("piano-trainer:history:v1"))).toBeNull();
  await p.locator("#resultCloseButton").click();await p.unroute("**/api/practice/diary");
  await shelf(p);await signIn(p,user,pass,false);
  await expect.poll(async()=>(await ledger()).events.length).toBe(1);
  expect((await ledger()).queue).toHaveLength(0);
  expect((await ledger()).cursor.index).toBe(2);
  await action(p,"Выйти").click();
  await p.reload();
  await expect(p.locator("#lessonLaunch")).toContainText("Сыграть первую ноту");
});
