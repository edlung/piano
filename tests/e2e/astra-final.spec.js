import {test,expect} from "@playwright/test";

test.use({serviceWorkers:"block"});

async function open(page){
  await page.goto("/");
  await expect(page.locator("#title")).toHaveText("Clair de Lune");
  await page.getByRole("button",{name:"Импорт",exact:true}).click();
  await page.getByRole("button",{name:/Аудиофайл/}).click();
}
const box=p=>p.locator(".studioDialog");
const click=(p,name)=>box(p).getByRole("button",{name,exact:true}).click();
const editor=p=>box(p).locator(".phraseStudio:not(.pianoReview)");
async function demo(page,song){
  await page.locator("#openAstra").click();
  await page.locator('[data-song="'+song+'"]').click();
  await expect(box(page)).toContainText("Версия 1 ·");
  await click(page,"Astra Studio");
}

for(const [width,song] of [[320,"pop"],[1110,"swing"]]){
  test("Free Astra edit, compare, undo, local changes and bar review · "+width,async({page})=>{
    const paid=[];
    page.on("request",r=>{if(r.url().endsWith("/astra-studio/edit"))paid.push(r.method());});
    await page.setViewportSize({width:Number(width),height:760});
    await open(page);
    await demo(page,song);
    const dialog=box(page),panel=editor(page);
    await panel.locator("summary").click();
    await panel.locator("select").selectOption("flow");
    await click(page,"Показать правку Astra · $0");
    await expect(dialog).toContainText("Готовый ответ Astra · Предпросмотр");
    await expect(dialog.getByRole("button",{name:"Скачать MIDI",exact:true})).toBeDisabled();
    for(const name of ["До правки","После правки"]){
      await click(page,name);
      await expect(dialog.getByRole("button",{name,exact:true})).toHaveAttribute("aria-pressed","true");
    }
    await click(page,"Принять правку");
    await expect(dialog).toContainText("Версия 2 ·");
    await click(page,"Отменить правку");
    await expect(dialog).toContainText("Версия 1 ·");
    await dialog.getByLabel("По такт",{exact:true}).fill("2");
    await click(page,"Показать локальную правку · $0");
    await expect(dialog).toContainText("Локальная правка · Предпросмотр");
    await click(page,"Отклонить");
    await click(page,"Гибрид");
    await expect(dialog).toContainText("Уточнено начал нот");
    const review=dialog.locator(".pianoReview");
    await review.locator("summary").click();
    const go=review.getByRole("button",{name:/^К такту /});
    const bar=(await go.innerText()).split(" ").at(-1);
    await go.click();
    await expect(dialog.getByLabel("С такта",{exact:true})).toHaveValue(bar);
    await expect(dialog.getByLabel("По такт",{exact:true})).toHaveValue(bar);
    expect(await dialog.evaluate(el=>el.scrollWidth<=el.clientWidth+1)).toBeTruthy();
    expect(paid).toHaveLength(0);
  });
}

test("A different selection invalidates an in-flight paid phrase",async({page})=>{
  await page.route("**/api/astra-studio/availability",r=>r.fulfill({json:{available:true}}));
  await open(page);
  await demo(page,"waltz");
  await page.evaluate(()=>localStorage.setItem("piano_auth_token","test-placeholder"));
  await box(page).getByLabel("По такт",{exact:true}).fill("2");
  const panel=editor(page);
  await panel.locator("summary").click();
  const send=panel.getByRole("button",{name:"Запросить у Astra"});
  await expect(send).toBeDisabled();
  let release=()=>{};
  const pending=new Promise(resolve=>{release=()=>resolve(null);});
  await page.route("**/api/astra-studio/edit",async r=>{
    await pending;
    await r.fulfill({json:{plan:[[0,1,0,0,95],[1,1,0,0,95]],costMicro:22000}}).catch(()=>{});
  });
  await panel.getByRole("checkbox").check();
  const request=page.waitForRequest("**/api/astra-studio/edit");
  await send.click();
  const sent=await request;
  expect(sent.headers()["x-piano-astra"]).toBe("selected-notes-v1");
  expect(sent.postDataJSON().phrase.bars).toHaveLength(2);
  expect(sent.postData()).not.toContain("Письма");
  await box(page).getByLabel("По такт",{exact:true}).fill("3");
  release();
  await expect(panel.getByRole("checkbox")).not.toBeChecked();
  await expect(send).toBeDisabled();
  await expect(box(page).getByRole("button",{name:"Принять правку"})).toBeHidden();
  await click(page,"Сделать локально · $0");
  await expect(box(page)).toContainText("Локальная правка · Предпросмотр");
});

test("A full YouTube lesson quotes duration and price without starting a job",async({page})=>{
  const calls=[],jobs=[];
  await page.route("**/api/audio-import/estimate",r=>r.fulfill({json:{ready:true}}));
  await page.route("**/api/audio-import/jobs",r=>{jobs.push(r.request().postDataJSON());return r.fulfill({status:403,json:{detail:"test"}});});
  await page.route("**/api/astra-studio/availability",r=>r.fulfill({json:{available:true}}));
  await page.route("**/api/astra-studio/video",r=>{
    calls.push(r.request().headers()["x-piano-link-rights"]);
    return r.fulfill({json:{duration:201,title:"Song test"}});
  });
  await open(page);
  await page.locator("#audioImportYoutubeTab").click();
  await page.locator("#videoToPiano").click();
  await expect(page.locator("#importAll")).toHaveAttribute("aria-pressed","true");
  await page.locator("#importLevel").selectOption("2");
  const input=page.locator("#youtubeUrlInput"),inspect=page.locator("#videoInspect"),price=page.locator("#videoDetails");
  await input.fill("https://youtu.be/01234567890");
  await expect(inspect).toBeDisabled();
  await page.locator("#linkConsent").check();
  await inspect.click();
  await expect(price).toContainText("Song test · 3:21 · Выбрано 3:21 · Локально на Mac mini · $0");
  await page.locator("#importTry").click();
  await expect(price).toContainText("Выбрано 0:25");
  await input.fill("https://youtu.be/11234567890");
  await expect(inspect).toBeDisabled();
  await expect(price).not.toContainText("Song test");
  await page.evaluate(()=>localStorage.setItem("piano_auth_token","test-placeholder"));
  await page.locator("#importGoal").selectOption("astra");
  await page.locator("#astraOwn").click();
  await page.locator("#importAll").click();
  await page.locator("#astraLimit").selectOption("100");
  await page.locator("#linkConsent").check();
  await inspect.click();
  await expect(price).toContainText("$1,95 · резерв до $1,00");
  expect(calls).toEqual(["confirmed","confirmed"]);
  expect(jobs).toHaveLength(0);
  await page.locator("#astraConsent").check();
  await page.locator("#astraParts").check();
  await expect(page.locator("#astraConsent")).not.toBeChecked();
  await page.locator("#astraConsent").check();
  await page.locator("#audioImportGenerateButton").click();
  await expect(page.locator("#audioImportError")).toBeVisible();
  expect(jobs.map(j=>j.backend)).toEqual(["astra-studio-2-flow-9-100-parts"]);
});
