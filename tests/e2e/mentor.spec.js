import { test, expect } from "@playwright/test";
import { randomUUID } from "node:crypto";
import { execFileSync } from "node:child_process";
import { readFile } from "node:fs/promises";
import { MAKE_WAV } from "./wav.js";

const dialog=page=>page.locator(".studioDialog");
const button=(page,name)=>dialog(page).getByRole("button",{name,exact:true});
async function open(page,tab="Игра") {
  await page.locator("#practice").click();
  await page.getByText("План на сегодня и карта ошибок",{exact:true}).click();
  await button(page,tab).click();
}
async function visit(page) {
  await page.emulateMedia({reducedMotion:"reduce"});
  await page.goto("/");
  await expect(page.locator("#title")).toHaveText("Clair de Lune");
}
async function shot(page,name) {
  if(process.env.PIANO_PREVIEW) await page.screenshot({path:process.env.PIANO_PREVIEW+"/mentor-"+name+".png"});
}

test("import and export MusicXML, follow staff and leave concert mode",async({page})=>{
  await visit(page);
  const xml='<score-partwise version="4.0"><work><work-title>Moon &amp; Sky</work-title></work><part id="p1"><measure number="1">'+
    '<attributes><divisions>2</divisions><time><beats>4</beats><beat-type>4</beat-type></time></attributes>'+
    '<direction><offset>2</offset><sound tempo="75"/></direction>'+
    '<note><pitch><step>C</step><octave>4</octave></pitch><duration>4</duration><staff>1</staff></note>'+
    '<backup><duration>4</duration></backup>'+
    '<note><pitch><step>C</step><octave>3</octave></pitch><duration>8</duration><staff>2</staff></note>'+
    '</measure></part></score-partwise>';
  await page.locator("#midiFile").setInputFiles({name:"Moon.musicxml",mimeType:"application/xml",buffer:Buffer.from(xml)});
  await expect(page.locator("#title")).toHaveText("Moon & Sky");
  await open(page);
  const download=page.waitForEvent("download");
  await button(page,"Скачать MusicXML").click();
  const text=await readFile(await (await download).path(),"utf8");
  expect(text).toContain("Moon &amp; Sky");
  expect(text).toContain("<offset>480</offset>");
  expect(await page.evaluate(raw=>new DOMParser().parseFromString(raw,"application/xml").querySelectorAll("note pitch").length,text)).toBe(2);
  await button(page,"Показать нотный стан").click();
  await expect(page.locator(".liveStaff")).toBeVisible();
  await open(page);
  await button(page,"Режим концерта").click();
  await expect(page.locator("body")).toHaveClass(/concertMode/);
  await shot(page,"concert");
  await page.keyboard.press("Escape");
  await expect(page.locator("body")).not.toHaveClass(/concertMode/);
  const mxl=execFileSync("python3",["-c",`
from io import BytesIO
from sys import stdin,stdout
from zipfile import ZipFile,ZIP_DEFLATED
file=BytesIO()
with ZipFile(file,"w",compression=ZIP_DEFLATED) as z:
    z.writestr("META-INF/container.xml",'<container><rootfiles><rootfile full-path="score.xml"/></rootfiles></container>')
    z.writestr("score.xml",stdin.buffer.read())
stdout.buffer.write(file.getvalue())
`],{input:text.replace("Moon &amp; Sky","New score")});
  await page.locator("#midiFile").setInputFiles({name:"Compressed.mxl",mimeType:"application/zip",buffer:mxl});
  await expect(page.locator("#title")).toHaveText("New score");
});

test("record keystrokes, compare with reference and reload saved take",async({page})=>{
  await visit(page);
  await open(page);
  await button(page,"Записать исполнение").click();
  await button(page,"Записать с оценкой").click();
  await expect(page.locator(".stopTake")).toBeVisible();
  await page.locator('.key[data-pitch="60"]').click({force:true});
  await page.locator(".stopTake").click();
  await expect(dialog(page).locator(".takeChart")).toBeVisible();
  await shot(page,"take");
  const download=page.waitForEvent("download");
  await button(page,"Скачать MIDI").click();
  const data=await readFile(await (await download).path());
  expect(data.toString("ascii",0,4)).toEqual("MThd");
  await page.reload();
  await open(page);
  await button(page,"Записать исполнение").click();
  await expect(dialog(page).locator(".takeChart")).toBeVisible();
});

test("weekly report, chord exercise and three reversible levels",async({page})=>{
  await visit(page);
  await open(page);
  await button(page,"Аккорды и упражнения").click();
  await expect(page.locator(".weekChart>div")).toHaveCount(7);
  await shot(page,"mentor");
  await button(page,"C · F · G · C").click();
  await expect(page.locator("#title")).toHaveText("C · F · G · C");
  for(const [label,suffix] of [["1 · Мелодия и бас"," · 1"],["2 · До двух нот на руку"," · 2"],["3 · Полная пьеса",""]]) {
    await open(page);
    await button(page,"Аккорды и упражнения").click();
    await button(page,label).click();
    await expect(page.locator("#title")).toHaveText("C · F · G · C"+suffix);
  }
});

test("one audio upload for two identical files, play together",async({page})=>{
  await visit(page);
  const wav=await page.evaluate(`Array.from(new Uint8Array(${MAKE_WAV}))`);
  let uploads=0;
  page.on("request",req=>{if(req.method()==="POST" && req.url().endsWith("/api/audio-import/jobs"))uploads++;});
  await page.evaluate(()=>{
    FormData.prototype.append=new Proxy(FormData.prototype.append,{
      apply(target,form,args) {
        if(args[0]==="backend") args[1]="auto";
        return Reflect.apply(target,form,args);
      }
    });
  });
  await open(page);
  await button(page,"Очередь записей").click();
  await page.getByLabel("Файлы для очереди").setInputFiles(["One.wav","Two.wav"].map(name=>({name,mimeType:"audio/wav",buffer:Buffer.from(wav)})));
  await button(page,"Добавить в очередь").click();
  await expect(dialog(page)).toContainText("Из кэша",{timeout:15000});
  await expect(button(page,"Открыть")).toHaveCount(2);
  expect(uploads).toBe(1);
  await shot(page,"batch");
  await button(page,"Открыть").last().click();
  await expect(page.locator("#title")).toHaveText("Two");
  await open(page,"Запись");
  await button(page,"MIDI + оригинал").click();
  await expect(page.locator("body")).toHaveClass(/withSource/);
  await page.locator(".sourceOff").click();
  await expect(page.locator("body")).not.toHaveClass(/withSource/);
});

test("offline queue keeps its link after reload and sends on reconnect",async({page,context})=>{
  await visit(page);
  await open(page,"Мои пьесы");
  const name="student-"+randomUUID();
  await page.getByPlaceholder("Имя пользователя").fill(name);
  await page.getByPlaceholder("Пароль").fill(randomUUID());
  await button(page,"Создать профиль").click();
  await expect(dialog(page)).toContainText(name);
  await button(page,"Добавить текущую пьесу").click();
  await expect(button(page,"Синхронизировать сейчас")).toBeVisible();
  await page.reload();
  await open(page,"Мои пьесы");
  await expect(button(page,"Синхронизировать сейчас")).toBeVisible();
  await context.setOffline(true);
  await button(page,"Синхронизировать сейчас").click();
  await expect(dialog(page)).toContainText("В очереди на этом устройстве");
  const put=page.waitForResponse(res=>res.request().method()==="PUT");
  await context.setOffline(false);
  expect((await put).status()).toBe(200);
});

test("closing page delegates a queued change to the worker without storing its token",async({page})=>{
  await visit(page);
  await page.waitForFunction(()=>!!navigator.serviceWorker.controller);
  await open(page,"Мои пьесы");
  const name="worker-"+randomUUID();
  await page.getByPlaceholder("Имя пользователя").fill(name);
  await page.getByPlaceholder("Пароль").fill(randomUUID());
  await button(page,"Создать профиль").click();
  await expect(dialog(page)).toContainText(name);
  await button(page,"Добавить текущую пьесу").click();
  await expect(button(page,"Синхронизировать сейчас")).toBeVisible();
  await page.evaluate(()=>{
    const send=window.fetch;
    window.fetch=(url,options)=>{
      if(options?.method==="PUT") return Promise.reject(new Error("temporarily offline"));
      return send(url,options);
    };
  });
  await button(page,"Синхронизировать сейчас").click();
  await expect(dialog(page)).toContainText("В очереди на этом устройстве");
  const before=await page.evaluate(()=>new Promise((resolve,reject)=>{
    const request=indexedDB.open("piano-sync-outbox-v1");
    request.onerror=reject;
    request.onsuccess=()=>{
      const rows=request.result.transaction("rows").objectStore("rows").getAll();
      rows.onsuccess=()=>resolve(rows.result.length===1 && !JSON.stringify(rows.result).includes(localStorage.getItem("piano_auth_token")));
    };
  }));
  expect(before).toBe(true);
  await page.evaluate(()=>window.dispatchEvent(new Event("pagehide")));
  await expect.poll(()=>page.evaluate(()=>{
    const k=Object.keys(localStorage).find(key=>key.startsWith("piano:sync:1:"));
    return JSON.parse(localStorage.getItem(k)).revision;
  })).toBe(2);
});

test("microphone processes a synthetic A4 and releases the stream",async({page})=>{
  await visit(page);
  await page.evaluate(()=>{
    const source=new AudioContext(),wave=source.createOscillator(),dest=source.createMediaStreamDestination();
    wave.frequency.value=440;wave.connect(dest);
    Object.defineProperty(navigator,"mediaDevices",{value:{getUserMedia:async()=>{
      await source.resume();wave.start();return dest.stream;
    }}});
    window.addEventListener("mic-check",()=>document.body.dataset.stopped=dest.stream.getTracks()[0].readyState);
  });
  await open(page);
  await button(page,"Включить микрофон").click();
  await expect(page.locator("body")).toHaveClass(/listening/);
  await expect(page.locator("#inputStatus")).toContainText("Микрофон");
  await page.locator(".micOff").click();
  await page.evaluate(()=>window.dispatchEvent(new Event("mic-check")));
  await expect(page.locator("body")).toHaveAttribute("data-stopped","ended");
});

test("filter only the checked notes on one page",async({page})=>{
  await visit(page);
  await page.evaluate(()=>{
    const notes=Array.from({length:46},(_,i)=>({id:"p"+i,pitch:i?72:60,velocity:60,start:i,duration:.5,hand:"right"}));
    const ids=notes.slice(1).map(n=>n.id);
    const analysis={tempo:120,duration:25,waveform:[20],comparison:{primaryOnly:ids,suspect:ids,alternateOnly:[],matched:1}};
    /** @type {any} */(window).__PIANO_TRAINER_TEST__.loadAudioImportResult({jobId:"large",timelineTrack:{id:"many",name:"Study",analysis,notes}});
  });
  await open(page,"Запись");
  await expect(dialog(page)).toContainText("Проверить на слух · 45");
  await button(page,"Дальше").click();
  await dialog(page).getByRole("checkbox").first().uncheck();
  await button(page,"Убрать отмеченные ноты с возможностью отмены").click();
  await open(page,"Запись");
  await expect(dialog(page)).toContainText("Проверить на слух · 26");
});

test("small viewport keeps controls inside the studio",async({page})=>{
  await page.setViewportSize({width:375,height:710});
  await visit(page);
  await open(page);
  await shot(page,"mobile");
  for(const label of ["Очередь записей","Аккорды и упражнения","Записать исполнение"]) {
    await button(page,label).click();
    expect(await dialog(page).evaluate(d=>d.scrollWidth-d.clientWidth)).toBeLessThanOrEqual(1);
    await button(page,"Игра").click();
  }
});
