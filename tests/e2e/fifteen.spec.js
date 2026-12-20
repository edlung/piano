import {test,expect} from "@playwright/test";
import {writeArrangementMidi} from "../../apps/web/src/midi-writer.js";
import {MAKE_WAV} from "./wav.js";

const box=p=>p.locator(".studioDialog");
const btn=(p,name)=>box(p).getByRole("button",{name,exact:true});
async function open(page) {
  await page.goto("/");
  await expect(page.locator("#title")).toHaveText("Clair de Lune");
  const rightHand=Array.from({length:24},(_,i)=>({pitch:[72,76,74,67][i%4],startBeat:i,durationBeats:.85,velocity:85}));
  const leftHand=Array.from({length:6},(_,i)=>({pitch:48,startBeat:i*4,durationBeats:1.8,velocity:65}));
  const file=writeArrangementMidi({tempoEvents:[{beat:0,bpm:108}]},{leftHand,rightHand});
  await page.locator("#midiFile").setInputFiles({name:"Album.mid",mimeType:"audio/midi",buffer:Buffer.from(file)});
  await expect(page.locator("#title")).toHaveText("Album");
  await page.locator("#home").click();
  await btn(page,"Запись").click();
  await btn(page,"Сделать версию для пианино").click();
  await expect(box(page)).toContainText("Версия 1 ·");
}
for(const [width,height] of [[320,660],[390,844],[768,1024],[1024,768],[1440,900]]){
  test("piano studio fits "+width,async({page})=>{
    await page.setViewportSize({width,height});
    await page.emulateMedia({reducedMotion:"reduce"});
    await open(page);
    await expect(box(page).getByRole("heading",{name:"Версия для пианино"})).toBeFocused();
    await box(page).getByLabel("Сложность").selectOption("0");
    await box(page).getByLabel("Размах руки").selectOption("2");
    await box(page).getByLabel("Сложность").selectOption("2");
    await btn(page,"Тише").click();
    await expect(btn(page,"Скачать MIDI")).toBeDisabled();
    await btn(page,"Принять правку").click();
    await expect(box(page)).toContainText("Версия 2 ·");
    await btn(page,"Отменить правку").click();
    await expect(box(page)).toContainText("Версия 1 ·");
    expect(await box(page).locator(".studioPanel").evaluate(e=>e.scrollWidth-e.clientWidth)).toBeLessThan(2);
    await page.setViewportSize({width:height,height:width});
    await btn(page,"Для пианино").click();
    await expect(btn(page,"Для пианино")).toHaveAttribute("aria-pressed","true");
    await btn(page,"Распознано").click();
    await expect(btn(page,"Для пианино")).toHaveAttribute("aria-pressed","false");
    await page.keyboard.press("Escape");
    await expect(page.locator("#title")).toHaveText("Album");
  });
}
for(const destination of ["Дуэт","Мой день","По ступеням"])test("piano practice · "+destination,async({page})=>{
  await open(page);
  await box(page).getByLabel("С такта",{exact:true}).fill("2");
  await box(page).getByLabel("По такт",{exact:true}).fill("3");
  await btn(page,destination).click();
  await expect(page.locator("#title")).toContainText("Две руки");
  if(destination==="Дуэт"){
    await expect(box(page).getByLabel("С такта",{exact:true})).toHaveValue("2");
    await expect(box(page).getByLabel("По такт",{exact:true})).toHaveValue("3");
  }else {
    await expect(box(page)).toContainText("2–3");
    if(destination==="По ступеням")await expect(box(page)).toContainText("По ступеням");
  }
});
test("accept a change and restore it after reopening the same source",async({page})=>{
  await open(page);
  await btn(page,"Одиночный бас").click();
  await btn(page,"Принять правку").click();
  await expect(box(page)).toContainText("Версия 2 ·");
  await page.keyboard.press("Escape");
  await page.reload();
  await expect(page.locator("#title")).toHaveText("Album");
  await page.locator("#home").click();
  await btn(page,"Запись").click();
  await btn(page,"Сделать версию для пианино").click();
  await expect(box(page)).toContainText("Версия 2 ·");
  await btn(page,"Отменить правку").click();
  await expect(box(page)).toContainText("Версия 1 ·");
});
test("link needs permission and switching to a file retains the excerpt",async({page})=>{
  await page.goto("/");
  await page.getByRole("button",{name:"Импорт",exact:true}).click();
  await page.getByRole("button",{name:/Аудиофайл/}).click();
  await page.locator("#audioImportYoutubeTab").click();
  await page.locator("#importGoal").selectOption("piano");
  await page.locator("#youtubeUrlInput").fill("https://www.youtube.com/watch?v=01234567890");
  await page.locator("#audioClipStart").fill("0:40");
  await page.locator("#audioClipEnd").fill("1:05");
  let calls=0;
  page.on("request",r=>{if(r.url().endsWith("/audio-import/jobs"))calls++;});
  await page.locator("#audioImportGenerateButton").click();
  await expect(page.locator("#audioImportDialog")).toContainText("Подтвердите право");
  await page.locator("#audioImportFileTab").click();
  await expect(page.locator("#importFragment")).toHaveText("Отрывок 0:40 – 1:05");
  await expect(page.locator("#audioClipStart")).toHaveValue("0:40");
  await page.locator("#audioImportYoutubeTab").click();
  await expect(page.locator("#youtubeUrlInput")).toHaveValue("https://www.youtube.com/watch?v=01234567890");
  expect(calls).toBe(0);
});
test("goal, local trial, original audio and reuse of full import parameters",async({page})=>{
  test.setTimeout(90000);
  await page.goto("/");
  await page.getByRole("button",{name:"Импорт",exact:true}).click();
  await page.getByRole("button",{name:/Аудиофайл/}).click();
  await page.locator("#importGoal").selectOption("piano");
  await expect(page.locator("#audioClipEnd")).toHaveValue("0:25");
  await expect(page.locator("#audioKindMix")).toBeChecked();
  await page.locator("#importLevel").selectOption("0");
  await page.locator("#audioKindSolo").check();
  const wav=await page.evaluate("Array.from(new Uint8Array("+MAKE_WAV.replace("})(1, 22050)","})(26, 8000)")+"))");
  await page.locator("#audioUploadInput").setInputFiles({name:"Test.wav",mimeType:"audio/wav",buffer:Buffer.from(wav)});
  await page.evaluate(()=>{
    const append=FormData.prototype.append;
    FormData.prototype.append=new Proxy(append,{apply(target,form,args){
      if(args[0]==="backend")args[1]="auto";
      return Reflect.apply(target,form,args);
    }});
  });
  await page.locator("#audioImportGenerateButton").click();
  await expect(box(page)).toContainText("Версия 1 ·",{timeout:60000});
  await expect(box(page).getByLabel("Сложность")).toHaveValue("0");
  await expect(btn(page,"Оригинал")).toBeEnabled();
  await box(page).getByLabel("С такта",{exact:true}).fill("2");
  await box(page).getByLabel("По такт",{exact:true}).fill("3");
  await btn(page,"Подготовить всю запись").click();
  await expect(page.locator("#audioClipEnd")).toHaveValue("");
  await expect(page.locator("#audioDropzoneText")).toHaveText("Test.wav");
  await expect(page.locator("#audioKindSolo")).toBeChecked();
  await expect(page.locator("#importLevel")).toHaveValue("0");
  await page.locator("#audioImportGenerateButton").click();
  await expect(box(page)).toContainText("Версия 1 ·",{timeout:60000});
  await expect(box(page).getByLabel("С такта",{exact:true})).toHaveValue("2");
  await expect(box(page).getByLabel("По такт",{exact:true})).toHaveValue("3");
});
