// Compare the manual map and the exercises of the programme on the same imported MIDI.
import {randomUUID} from "node:crypto";
import {chromium,webkit,expect} from "@playwright/test";
import {study} from "../../tools/astra_songs/studies18.mjs";
import {pieces21} from "../../tools/astra_songs/studies21.mjs";
import {writeArrangementMidi} from "../../apps/web/src/midi-writer.js";
import {click,close,open,verify,photo} from "../roadmap-2.2/browser.mjs";

const fold=p=>p.locator(".concertBody > .programList > summary").first();
async function login(p,account,create){
  await p.locator("#home").click();await click(p,"Мои пьесы");
  await p.getByPlaceholder("Имя пользователя").fill(account.name);
  await p.getByPlaceholder("Пароль").fill(account.password);
  await click(p,create?"Создать профиль":"Войти");
  await expect(p.locator(".studioDialog")).toContainText(account.name);
}
async function bridge(p,engine,account=null){
  const {song,notes}=study(pieces21.find(x=>x[0]==="north"));
  const hand=h=>notes.filter(n=>n.hand===h);
  const midi=writeArrangementMidi(song,{leftHand:hand("left"),rightHand:hand("right")});
  await p.locator("#midiFile").setInputFiles({name:"North.mid",mimeType:"audio/midi",buffer:Buffer.from(midi)});
  await expect(p.locator("#title")).toHaveText("North");
  if(!account)await p.context().setOffline(true);
  const map=async()=>{
    await p.locator("#home").click();await click(p,"Запись");await click(p,"Сделать версию для пианино");
    await expect(p.locator(".firstPhrase")).toBeVisible();await click(p,"Звучание");
  };
  await map();
  await p.locator('.themeMap button[data-from="1"][data-to="4"]').click();
  await p.locator(".phraseChoice summary").click();
  await p.locator(".phraseChoice select").selectOption("8");
  await click(p,"Послушать 3 + 4");await click(p,"Выбрать 3 + 4");
  const segments=p.locator(".themeMap .userPart");
  await expect(segments).toHaveCount(4);
  await close(p);await p.reload();await expect(p.locator("#title")).toHaveText("North");
  await map();await expect(segments).toHaveCount(4);
  console.log(engine,"saved phrases",await segments.allInnerTexts());
  await segments.first().scrollIntoViewIfNeeded();await photo(p,engine+"-map");
  await close(p);
  if(account){
    await login(p,account,true);
    await click(p,"Добавить текущую пьесу");
    await expect(p.locator(".studioDialog")).toContainText("Синхронизировать сейчас");
    await close(p);
  }
  await open(p);
  await p.locator(".concertItem input[type=number]").fill("100");
  await p.locator(".concertItem input[type=checkbox]").first().uncheck();
  await click(p,"Добавить текущую пьесу в программу");
  if(account){
    await fold(p).click();
    await p.getByLabel("Название программы").fill("Границы");
    await click(p,"Сохранить программу в библиотеке");
    await expect(fold(p)).toHaveText("Границы · в библиотеке");
  }
  await check(p,engine);
}
async function check(p,engine){
  await p.locator(".keyboardJourney > summary").first().click();
  const panel=p.locator(".sectionRoute");
  await expect(panel).toContainText("Разобрано по частям");
  console.log(engine,"parts",await panel.locator("select option").allTextContents());
  const joins=panel.locator(".joinList");
  if(await joins.count())await joins.locator("summary").click();
  await expect(joins).toContainText("Такты 4–5");
  await expect(joins).toContainText("Такты 11–12");
  console.log(engine,"join exercises",await joins.locator("button").allTextContents());
  await joins.evaluate(el=>el.scrollIntoView({block:"center"}));
  await photo(p,engine+"-sections");
}
if(!process.argv[2])await verify([[bridge,768,1024]]);
else{
  // Only an explicitly started, disposable test server.
  const baseURL=process.argv[2];
  if(!/^http:\/\/127\.0\.0\.1:4197$/.test(baseURL))throw Error("Isolated server required");
  const account={name:"map-"+randomUUID(),password:randomUUID()};
  for(const engine of [chromium,webkit]){
    const b=await engine.launch();
    try{
      const p=await b.newPage({baseURL,viewport:{width:768,height:1024},reducedMotion:"reduce"});
      await p.goto("/");await expect(p.locator("#title")).toHaveText("Clair de Lune");
      if(engine===chromium)await bridge(p,"creator",account);
      else{
        await login(p,account,false);await close(p);await open(p);
        await expect(p.locator(".concertBody")).toContainText("Подготовить программу · Границы");
        await fold(p).click();await click(p,"Подготовить программу · Границы");
        await expect(fold(p)).toHaveText("Границы · в библиотеке");
        await check(p,"recipient");
        await close(p);await p.context().setOffline(true);await p.reload();
        await expect(p.locator("#title")).toHaveText("Clair de Lune");
        await open(p);await check(p,"reloaded");
      }
    }finally{await b.close();}
  }
}
