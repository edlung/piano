import {test,expect} from "@playwright/test";
import {randomUUID} from "node:crypto";
import {writeArrangementMidi} from "../../apps/web/src/midi-writer.js";
test.use({serviceWorkers:"block",reducedMotion:"reduce"});

const panel=p=>p.locator(".studioDialog");
const button=(p,name)=>panel(p).getByRole("button",{name,exact:true});
async function click(p,name){
  if(name.startsWith("Повтор на завтра")&&await p.locator(".futureReviews:not([open])").count())
    await p.locator(".futureReviews > summary").click();
  await button(p,name).click();
}
const field=(p,name)=>panel(p).getByLabel(name,{exact:true});
const press=(p,key)=>p.locator('.key[data-pitch="'+key+'"]').click({force:true});
async function enter(p){
  await p.goto("/");
  await expect(p.locator("#title")).toHaveText("Clair de Lune");
}
async function piece(p,bars=2){
  await enter(p);
  const notes=pitch=>Array.from({length:bars},(_,i)=>({pitch,startBeat:4*i,durationBeats:1,velocity:90}));
  const data=writeArrangementMidi({tempoEvents:[{beat:0,bpm:158}]},{leftHand:notes(48),rightHand:notes(72)});
  await p.locator("#midiFile").setInputFiles({name:"Prelude.mid",mimeType:"audio/midi",buffer:Buffer.from(data)});
  await expect(p.locator("#title")).toHaveText("Prelude");
  await p.locator("#home").click();await click(p,"Запись");
  await click(p,"Сделать версию для пианино");
  await expect(p.locator(".firstPhrase")).toBeVisible();
}
async function login(p,user,password,create=false){
  await p.getByPlaceholder("Имя пользователя").fill(user);
  await p.getByPlaceholder("Пароль").fill(password);
  await click(p,create?"Создать профиль":"Войти");
  await expect(panel(p)).toContainText(user);
}
async function shelf(p){
  await p.locator("#home").click();await click(p,"Мои пьесы");
}
const stored=p=>expect(panel(p)).toContainText("Сохранено на Mac mini",{timeout:16000});
const openSaved=p=>panel(p).locator(".scoreRows button").filter({hasText:"Prelude"}).first().click();
const close=p=>p.locator(".studioClose").click();

test("two assignments retain the played range, matching takes and the old edition",async({page})=>{
  test.setTimeout(48000);
  await page.setViewportSize({width:390,height:844});
  await piece(page);
  await field(page,"По такт").fill("1");
  await click(page,"Звучание");
  await panel(page).getByRole("combobox",{name:"Стартовый темп"}).selectOption("10");
  await click(page,"Урок по фразе");
  const course=page.locator(".phraseCourse");
  for(const [i,keys] of [[72],[48],[72,48],[72,48],[72,48]].entries()){
    for(const key of keys)await press(page,key);
    await expect(course).toBeVisible({timeout:8800});
    await expect(page.locator("#resultAccuracy")).toHaveText("100 %");
    if(i===3){
      for(const name of ["Как было","Как сейчас"]){
        const b=course.getByRole("button",{name,exact:true});
        await b.click();await expect(b).toHaveAttribute("aria-pressed","true");
      }
    }else await expect(course.locator(".attemptPair")).toHaveCount(0);
    await course.locator("button").first().click();
  }
  await click(page,"Повтор на завтра · Такт 1");
  await field(page,"По такт").fill("2");await field(page,"С такта").fill("2");
  await click(page,"Тише");await click(page,"Принять правку");await click(page,"На завтра");
  await expect(page.locator(".assignmentTile")).toHaveCount(2);
  await click(page,"Повтор на завтра · Такт 1");
  await expect(button(page,"Повторить урок")).toBeVisible();
  await expect(page.locator(".firstPhrase")).toContainText("90 %");
  await click(page,"Тише");await click(page,"Принять правку");
  await expect(button(page,"Заниматься по прежней")).toBeVisible();
  await close(page);await page.locator("#home").click();
  await page.locator(".futureReviews > summary").click();
  const second=page.locator(".assignmentTile").filter({hasText:"Такт 2"});
  await second.locator("summary").click();await second.locator("input").fill("2050-04-17");
  await second.getByRole("button",{name:"Перенести",exact:true}).click();
  await expect(page.locator(".repeatAgenda")).toContainText("2050-04-17");
  await close(page);await page.reload();await expect(page.locator("#title")).toHaveText("Prelude");
  await page.locator("#home").click();
  await expect(page.locator(".repeatAgenda")).toContainText("2050-04-17");
  await click(page,"Повтор на завтра · Такт 1");
  await click(page,"Заниматься по прежней");
  await expect(page.locator("#handModeSelect")).toHaveValue("right");
  await expect(page.locator("#tempoSlider")).toHaveValue("90");
});

for(const [width,height] of [[320,660],[390,844],[768,1024],[1280,800],[844,390],[640,400]])
test("map and six + eight bar transition · "+width,async({page})=>{
  await page.setViewportSize({width,height});await piece(page,14);
  const map=page.locator(".themeMap");
  if(height>=660)await expect(button(page,"Карта песни")).toBeInViewport();
  await click(page,"Карта песни");
  await expect(map).toBeFocused();
  await expect(map.locator(".themeRow button").first()).toBeInViewport();
  await page.keyboard.press("Escape");await expect(button(page,"Карта песни")).toBeFocused();
  await field(page,"По такт").fill("6");await field(page,"Название выбранной фразы").fill("Куплет");
  await click(page,"Сохранить фразу");
  await field(page,"По такт").fill("14");await field(page,"С такта").fill("7");
  await field(page,"Название выбранной фразы").fill("Припев");
  await click(page,"Сохранить фразу");
  await click(page,"Карта песни");await map.locator(".userPart").filter({hasText:"Припев"}).click();
  await expect(page.locator(".partName")).toHaveText("Припев");
  await click(page,"По частям");
  await expect(page.locator(".songJourney")).toContainText("Такты 1–6 → Такты 7–14");
  await expect(button(page,"Переход · Такты 5–8")).toBeEnabled();
  await expect.poll(()=>panel(page).evaluate(el=>el.scrollWidth-el.clientWidth)).toBeLessThanOrEqual(1);
  await click(page,"Тише");
  for(const name of ["Сыграть фразу","На завтра","Переход · Такты 5–8","Контроль всей песни"])await expect(button(page,name)).toBeDisabled();
});
test("blind local and archived Studio comparison stays on the device",async({page})=>{
  await enter(page);
  const paid=[];
  page.on("request",req=>{if(req.method()==="POST"&&/astra|openai/.test(req.url()))paid.push(req.url());});
  await page.getByRole("button",{name:"Импорт",exact:true}).click();
  await page.getByRole("button",{name:/Аудиофайл/}).click();
  await page.locator("#openAstra").click();await page.locator('[data-song="pop"]').click();
  const compare=page.locator(".blindListen");
  await compare.locator("summary").click();
  await compare.getByLabel("Что сравнить").selectOption({index:1});
  for(const name of ["Вариант A","Вариант B"]){
    await click(page,name);await expect(button(page,name)).toHaveAttribute("aria-pressed","true");
  }
  await compare.getByLabel("Точнее мелодия").selectOption({index:1});
  await compare.getByLabel("Удобнее сопровождение").selectOption({index:2});
  await click(page,"Раскрыть названия");
  await expect(compare).toContainText(/A · (Локально \/ B · Astra Studio|Astra Studio \/ B · Локально)/);
  await click(page,"Засечь время правки");
  await click(page,"Тише");await click(page,"Принять правку");await click(page,"Завершить замер");
  await expect(compare).toContainText("правок принято 1");expect(paid).toEqual([]);
});
test("silent bridge is not mastered, retry can slow down and return on another day",async({page})=>{
  test.setTimeout(44000);
  await piece(page);
  await click(page,"Звучание");await panel(page).getByRole("combobox",{name:"Стартовый темп"}).selectOption("12");
  await click(page,"По частям");
  await click(page,"Переход · Такты 1–2");
  const result=page.locator(".phraseCourse");
  await expect(result).toContainText("Нет входных нот",{timeout:8500});
  await result.locator("button").first().click();
  await expect(result.getByText("Только правая")).toBeVisible({timeout:8500});
  await result.getByText("Медленнее · 85 %").click();
  await expect(page.locator("#tempoSlider")).toHaveValue("85");
  await expect(result).toContainText("Вернёмся",{timeout:8500});
  await result.getByText("Продолжить позже").click();
  await click(page,"Продолжить · Переход · Такты 1–2 · 100 %");
  await expect(button(page,"Переход · Такты 1–2")).toBeVisible();
  await expect(page.locator(".themeMap")).not.toContainText("Переходы");
});
for(const order of ["edit","assignment"])test("offline devices combine a bass edit and a pinned lesson · "+order,async({page,browser,baseURL})=>{
  test.setTimeout(58000);
  const user="duo-"+randomUUID(),password=randomUUID();
  const tablet=await browser.newContext({baseURL,serviceWorkers:"block",reducedMotion:"reduce"});
  try{
    await piece(page);
    await field(page,"По такт").fill("1");await click(page,"Сохранить в библиотеке");
    await login(page,user,password,true);await click(page,"Добавить текущую пьесу");
    await expect(button(page,"Синхронизировать сейчас")).toBeVisible();
    const other=await tablet.newPage();await enter(other);await shelf(other);
    await login(other,user,password);await openSaved(other);
    await expect(other.locator(".firstPhrase")).toHaveText(/Такт 1/);
    await click(page,"Запись");await click(page,"Сделать версию для пианино");
    await page.context().setOffline(true);await tablet.setOffline(true);
    await field(page,"По такт").fill("2");await field(page,"С такта").fill("2");
    await click(page,"Тише");await click(page,"Принять правку");
    await click(other,"На завтра");await click(other,"Повтор на завтра · Такт 1");
    await click(other,"Урок по фразе");await press(other,72);
    await expect(other.locator(".phraseCourse")).toContainText("Дальше · Бас",{timeout:9000});
    await other.locator(".phraseCourse").getByText("К аранжировке").click();
    await expect(button(other,"Продолжить урок · Бас")).toBeVisible();
    for(const p of [other,page])await expect(panel(p)).toContainText("В очереди");
    for(const p of order==="edit"?[page,other]:[other,page]){
      await p.context().setOffline(false);await stored(p);
    }
    await close(page);await shelf(page);await openSaved(page);
    await expect(panel(page)).toContainText("Версия 2 ·");
    await close(page);await page.locator("#home").click();
    await expect(page.locator(".assignmentTile")).toHaveCount(1);
    await expect(page.locator(".assignmentTile")).toContainText("Бас");
    await click(page,"Повтор на завтра · Такт 1");
    await expect(page.locator(".firstPhrase")).toContainText("Такт 1");
    await expect(panel(page)).toContainText("Версия 2 ·");
  }finally{await page.context().setOffline(false);await tablet.close();}
});
