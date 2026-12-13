import {randomUUID} from "node:crypto";
import {MAKE_WAV} from "./wav.js";
import {test,expect} from "@playwright/test";

const box=p=>p.locator(".studioDialog");
const click=(p,name)=>box(p).getByRole("button",{name,exact:true}).click();
const open=(p,name)=>p.locator('[data-academy="'+name+'"]').click();
async function home(page) {
  await page.goto("/");
  await expect(page.locator("#title")).toHaveText("Clair de Lune");
  await page.locator("#home").click();
  await expect(box(page)).toBeVisible();
}
async function measure(p,name) {
  expect(await p.locator(".studioContent").evaluate(el=>el.scrollWidth-el.clientWidth)).toBeLessThanOrEqual(1);
  if(process.env.ACADEMY_PREVIEW) await p.screenshot({path:process.env.ACADEMY_PREVIEW+"/academy-"+name+".png",animations:"disabled"});
}
test("day, teacher and seven playable days open a scoped task",async({page})=>{
  await home(page);
  await measure(page,"home");
  await open(page,"teacher");
  await expect(page.locator(".dayRail button")).toHaveCount(7);
  await expect(page.locator('.dayRail button[aria-current="date"]')).toHaveCount(1);
  await page.locator(".dayRail button").nth(1).click();
  await expect(page.locator(".dayDetail")).toContainText("Ожидание");
  await measure(page,"week");
  await click(page,"Сыграть задание");
  await expect(box(page)).toBeHidden();
  await expect(page.locator("#modeSelect")).toHaveValue("wait");
});
test("phone layout, technique generator and keyboard hand",async({page})=>{
  await page.setViewportSize({width:360,height:780});
  await home(page);await measure(page,"phone");
  await open(page,"technique");
  await click(page,"Арпеджио");await click(page,"Ре мажор");await click(page,"Левая");
  await expect(page.locator(".fingerSequence")).toContainText("5421245");
  await measure(page,"technique");
  await click(page,"Разобрать по нотам");
  await expect(box(page)).toBeHidden();
  await expect(page.locator("#title")).toContainText("Арпеджио");
  await expect(page.locator("#handModeSelect")).toHaveValue("left");
  await expect(page.locator('.key[data-pitch="50"]')).toBeVisible();
});
test("ear exercises score one answer and keep progress across refresh",async({page})=>{
  await home(page);await open(page,"ear");
  await click(page,"Послушать");await click(page,"До");
  await expect(page.locator(".earPrompt")).toContainText("Звучало");
  await expect(page.locator(".earCard .academyKicker")).toContainText("из 1");
  await page.reload();await page.locator("#home").click();await open(page,"ear");
  await expect(page.locator(".earCard .academyKicker")).toContainText("из 1");
  for(const kind of ["Интервалы","Аккорды","Мелодия","Ритм"]) {
    await click(page,kind);await click(page,"Послушать");
    await expect(page.locator(".earCard .labButtons")).toBeVisible();
  }
  await measure(page,"ear");
  for(let i=0;i<4;i++) await click(page,"Отстучать ритм");
  await expect(page.locator(".earPrompt")).toContainText("мс");
});
test("focus leaves the transport available and device metrics are local",async({page})=>{
  await home(page);await open(page,"focus");
  await expect(page.locator(".endConcert")).toBeVisible();
  await page.locator(".endConcert").click();
  await expect(page.locator("body")).not.toHaveClass(/concertMode/);
  await page.locator("#home").click();
  await click(page,"Проверить устройство");
  await expect(page.locator(".deviceHealth")).toContainText("Память сэмплов");
  await measure(page,"device");
});

test("a chord can be previewed, accepted and undone as one operation",async({page})=>{
  await page.goto("/");
  await expect(page.locator("#title")).toHaveText("Clair de Lune");
  await page.evaluate(()=>{
    const note=(id,pitch,velocity)=>({id,pitch,start:2,duration:.75,velocity,hand:"right"});
    const notes=[note("base",60,84),note("harm",72,25)];
    const comparison={matched:1,primaryOnly:["harm"],suspect:["harm"],alternateOnly:[note("new",64,78)]};
    const analysis={tempo:120,duration:5,comparison,errorRisk:{harm:88},waveform:[30,80,20,10]};
    /** @type {any} */(window).__PIANO_TRAINER_TEST__.loadAudioImportResult({
      jobId:"chord-lesson",timelineTrack:{id:"chord",name:"Аккорд",notes,analysis}});
  });
  await page.locator("#home").click();await click(page,"Запись");
  await expect(page.locator(".chordReview input:checked")).toHaveCount(2);
  await click(page,"Послушать аккорд с правками");
  await measure(page,"chord");
  await click(page,"Принять аккорд · правок 2");
  await expect(box(page)).toContainText("Проверено 2 из 2");
  await click(page,"Отменить правку");
  await expect(box(page)).toContainText("Проверено 0 из 2");
  await page.locator(".chordReview input").first().uncheck();
  await expect(box(page)).toContainText("Принять аккорд · правок 1");
});

test("relinked audio opens a bounded repeat with absolute clip times and no implicit upload",async({page})=>{
  await page.goto("/");
  await expect(page.locator("#title")).toHaveText("Clair de Lune");
  const wav=await page.evaluate("Array.from(new Uint8Array("+MAKE_WAV.replace("})(1, 22050)","})(25, 8000)")+"))");
  await page.evaluate(async bytes=>{
    const hash=await crypto.subtle.digest("SHA-256",new Uint8Array(bytes));
    const digest=Array.from(new Uint8Array(hash),n=>n.toString(16).padStart(2,"0")).join("");
    const notes=[{id:"a",pitch:60,velocity:80,start:0,duration:1,hand:"right"}];
    const analysis={tempo:120,duration:15,sourceProof:{digest,start:10,end:25},waveform:[30,80]};
    /** @type {any} */(window).__PIANO_TRAINER_TEST__.loadAudioImportResult({
      jobId:"clip-lesson",timelineTrack:{id:"repeat",name:"Фрагмент",notes,analysis}});
  },wav);
  let uploads=0;
  page.on("request",request=>{if(request.method()==="POST") uploads++;});
  await page.locator("#home").click();await click(page,"Запись");
  await box(page).getByLabel("Исходный аудиофайл").setInputFiles({name:"piano.wav",mimeType:"audio/wav",buffer:Buffer.from(wav)});
  await click(page,"Подготовить отрывок");
  await expect(page.locator("#audioImportDialog")).toBeVisible();
  await expect(page.locator("#audioClipStart")).toHaveValue("0:10");
  await expect(page.locator("#audioClipEnd")).toHaveValue("0:22");
  await expect(page.locator("#audioModelMerge")).toBeChecked();
  expect(uploads).toBe(0);
  await page.locator("#audioUploadInput").setInputFiles({name:"different.wav",mimeType:"audio/wav",buffer:Buffer.from(wav)});
  await expect(page.locator("#audioClipStart")).toHaveValue("");
  await expect(page.locator("#audioClipEnd")).toHaveValue("");
});

test("take pairs require compatible scores and expire on deletion",async({page})=>{
  await home(page);
  await page.evaluate(async()=>{
    const request=indexedDB.open("piano-performances",1);
    request.onupgradeneeded=()=>request.result.createObjectStore("rows",{keyPath:"id"});
    await new Promise((resolve,reject)=>{
      request.onerror=reject;
      request.onsuccess=()=>{
        const tx=request.result.transaction("rows","readwrite");
        tx.oncomplete=()=>resolve(true);tx.onabort=reject;
        for(let i=0;i<3;i++) tx.objectStore("rows").put({
          id:"take"+i,owner:"local",document:"doc",title:"Этюд",mode:"practice",hand:"both",
          at:Date.now()-i*5000,tempo:i===2?65:80,
          notes:[{pitch:60,time:i*.03,delta:i*.03,velocity:70+i,midi:true,length:.5,expectedId:"a",bar:0}],
          reference:[{id:"a",pitch:60,time:0,bar:0,beat:0,velocity:75,length:.5}],pedal:[],
        });
      };
    });
    request.result.close();
  });
  await click(page,"Игра");await click(page,"Записать исполнение");
  await expect(page.locator(".takePair select").first().locator("option")).toHaveCount(2);
  await expect(page.locator(".takePair table")).toContainText("Сила MIDI");
  await click(page,"Слушать A");await click(page,"Слушать B");
  await measure(page,"takes");
  page.once("dialog",d=>d.accept());
  await box(page).getByRole("button",{name:"Удалить дубль"}).first().click();
  await expect(page.locator(".takePair")).toHaveCount(0);
});

test("MIDI ear input is captured only while the ear panel is open",async({page})=>{
  await page.addInitScript(()=>{
    const port={name:"Virtual keys",onmidimessage:null};
    Object.defineProperty(navigator,"requestMIDIAccess",{value:async()=>({inputs:new Map([["keys",port]])})});
    window.addEventListener("device",e=>port.onmidimessage({data:/** @type {CustomEvent} */(e).detail}));
  });
  const send=(pitch,velocity)=>page.evaluate(detail=>window.dispatchEvent(new CustomEvent("device",{detail})),[144,pitch,velocity]);
  await page.goto("/");
  await page.locator('[data-panel="midi"]').first().click();
  await expect(page.locator("#midiStatusButton")).toHaveClass(/connected/);
  await page.keyboard.press("Escape");
  await page.locator("#home").click();await open(page,"ear");
  await click(page,"Послушать");
  await expect(page.locator(".earCard .clipPreview")).toHaveAttribute("aria-pressed","true");
  await expect(page.locator(".earCard .clipPreview")).toHaveAttribute("aria-pressed","false");
  await send(60,70);await send(60,0);
  await expect(page.locator(".earPrompt")).toContainText("Звучало");
  await click(page,"Закрыть студию");
  await send(60,70);
  await expect(page.locator('.key[data-pitch="60"]')).toHaveClass(/active/);
  await send(60,0);
});

test("permanently rejected sync keeps a local copy without repeated PUT on reconnect",async({page})=>{
  await home(page);await click(page,"Мои пьесы");
  const name="academy-"+randomUUID();
  await page.getByPlaceholder("Имя пользователя").fill(name);
  await page.getByPlaceholder("Пароль").fill(randomUUID());
  await click(page,"Создать профиль");await expect(box(page)).toContainText(name);
  await click(page,"Добавить текущую пьесу");
  await expect(box(page)).toContainText("Синхронизировать сейчас");
  await page.evaluate(()=>{
    const original=window.fetch;
    window.fetch=async(input,options)=>{
      if(options?.method==="PUT" && String(input).includes("/api/projects/")) {
        const tag=document.documentElement;
        tag.dataset.rejections=String(Number(tag.dataset.rejections||0)+1);
        return new Response(JSON.stringify({detail:"too large"}),{status:413});
      }
      return original(input,options);
    };
  });
  await click(page,"Синхронизировать сейчас");
  await expect(box(page)).toContainText("код 413");
  await page.evaluate(()=>window.dispatchEvent(new Event("online")));
  await click(page,"Занятие");await click(page,"Мои пьесы");
  await expect(box(page)).toContainText("Сохранить копию");
  await expect(page.locator("html")).toHaveAttribute("data-rejections","1");
});
