import {test,expect} from "@playwright/test";

const studio=p=>p.locator(".studioDialog");
const button=(p,name)=>studio(p).getByRole("button",{name,exact:true});

async function open(page){
  await page.goto("/");
  await expect(page.locator("#title")).toHaveText("Clair de Lune");
  await page.getByRole("button",{name:"Импорт",exact:true}).click();
  await page.getByRole("button",{name:/Аудиофайл/}).click();
  await page.locator("#openAstra").click();
}

const screens=[
  {width:320,height:660,song:"swing"},
  {width:768,height:1024,song:"waltz"},
  {width:1280,height:900,song:"pop"},
];
for(const {width,height,song} of screens){
  test("Astra example at "+width+" compares three versions without a cloud job",async({page})=>{
    const requests=[];
    page.on("request",r=>{
      if(r.url().includes("/api/audio-import/")||r.url().includes("openai.com"))requests.push(r.method());
    });
    await page.setViewportSize({width,height});
    await page.emulateMedia({reducedMotion:"reduce"});
    await open(page);
    await expect(page.locator("#audioImportGenerateButton")).toBeHidden();
    await expect(page.locator("#astraOwn")).toHaveAttribute("aria-pressed","false");
    expect(await page.locator("#audioImportDialog").evaluate(el=>el.scrollWidth<=el.clientWidth+1)).toBeTruthy();
    await page.locator('[data-song="'+song+'"]').click();
    const dialog=studio(page);
    await expect(dialog).toContainText("Версия 1 ·");
    await expect(button(page,"Гибрид")).toHaveAttribute("aria-pressed","true");
    await expect(dialog).toContainText("без списаний");
    expect(await dialog.evaluate(el=>el.scrollWidth<=el.clientWidth+1)).toBeTruthy();
    await dialog.locator(".listenBar").fill("47");
    for(const mode of ["Локально","Astra Vision","Astra Studio"]){
      await button(page,mode).click();
      await expect(button(page,mode)).toHaveAttribute("aria-pressed","true");
      await expect(dialog).toContainText("Версия 1 ·");
      await expect(dialog.locator(".listenBar")).toHaveValue("47");
    }
    await button(page,"Оригинал").click();
    await expect(button(page,"Оригинал")).toHaveAttribute("aria-pressed","true");
    await button(page,"Оригинал").click();
    if(width===1280) {
      await button(page,"Тише").click();
      await button(page,"Принять правку").click();
      await expect(dialog).toContainText("Версия 2 ·");
      await button(page,"Astra Vision").click();
      await expect(dialog).toContainText("Версия 1 ·");
      await button(page,"Astra Studio").click();
      await expect(dialog).toContainText("Версия 2 ·");
      for(const [format,ext] of [["MIDI",".mid"],["MusicXML",".musicxml"]]){
        const pending=page.waitForEvent("download");
        await button(page,"Скачать "+format).click();
        // WebKit writes underscores for spaces.
        expect((await pending).suggestedFilename().replaceAll("_"," ")).toContain("Astra Studio · Две руки · v2"+ext);
      }
    }
    expect(requests).toEqual([]);
  });
}

test("Astra stays off without access and offers local import",async({page})=>{
  await open(page);
  await page.locator("#astraOwn").click();
  await expect(page.locator("#astraAccess")).toContainText("не подключён");
  await expect(page.locator("#astraConsent")).toBeDisabled();
  await expect(page.locator("#audioImportGenerateButton")).toBeDisabled();
  await expect(page.locator("#astraEstimate")).toContainText("$1,72");
  await page.locator("#astraLocal").click();
  await expect(page.locator("#importGoal")).toHaveValue("piano");
  await expect(page.locator("#astraIntake")).toBeHidden();
});

// WebKit service workers handle fetch before Playwright can intercept an API fixture.
test.describe("simulated owner",()=>{
test.use({serviceWorkers:"block"});
test("missing lead can be reviewed and compared with the unaltered vision part",async({page})=>{
  await page.route("**/examples/pop/score.json",async route=>{
    const response=await route.fetch();
    const json=await response.json();
    const data=json.timelineTrack.analysis.astra;
    data.melodyGaps=[[16000,32000],[48000,64000]];
    data.events=data.events.filter(([,ms,,role])=>role!=="lead"||ms<16000||ms>=32000&&ms<48000||ms>=64000);
    await route.fulfill({json});
  });
  await open(page);
  await page.locator("[data-song=pop]").click();
  const dialog=studio(page);
  await expect(dialog).toContainText("Версия 1 ·");
  await expect(button(page,"Гибрид")).toHaveAttribute("aria-pressed","true");
  await button(page,"Проверить с 0:16 · 1 из 2").click();
  await expect(dialog.locator(".listenBar")).toHaveValue("16");
  await button(page,"Astra Studio").click();
  await expect(dialog).toContainText("Версия 1 ·");
  await expect(dialog.locator(".listenBar")).toHaveValue("16");
  await button(page,"Проверить с 0:48 · 2 из 2").click();
  await expect(dialog.locator(".listenBar")).toHaveValue("48");
});
test("Astra requires fresh consent for each source, price, clip and retry",async({page})=>{
  await page.route("**/api/astra-studio/availability",r=>r.fulfill({json:{available:true}}));
  const jobs=[];
  await page.route("**/api/audio-import/estimate",r=>r.fulfill({json:{ready:true}}));
  await page.route("**/api/audio-import/jobs",r=>{
    jobs.push(r.request());
    return r.fulfill({status:403,json:{detail:"Test refused"}});
  });
  await open(page);
  await page.evaluate(()=>localStorage.setItem("piano_auth_token","test-placeholder"));
  await page.locator("#astraOwn").click();
  const check=page.locator("#astraConsent"),generate=page.locator("#audioImportGenerateButton");
  await expect(check).toBeEnabled();
  await check.check();
  await page.locator("#audioUploadInput").setInputFiles({name:"local.wav",mimeType:"audio/wav",buffer:Buffer.alloc(84)});
  await expect(check).not.toBeChecked();
  await check.check();
  await page.locator("#astraLimit").selectOption("100");
  await expect(check).not.toBeChecked();
  await check.check();
  await page.locator("#importAll").click();
  await expect(check).not.toBeChecked();
  await check.check();
  await page.locator("#astraMode").selectOption("vision");
  await expect(check).not.toBeChecked();
  await expect(page.locator("#astraStyleField")).toBeHidden();
  await check.check();
  await page.locator("#audioImportYoutubeTab").click();
  await expect(check).not.toBeChecked();
  await page.locator("#youtubeUrlInput").fill("https://www.youtube.com/watch?v=01234567890");
  await check.check();
  await expect(generate).toBeDisabled();
  await page.locator("#linkConsent").check();
  await expect(generate).toBeEnabled();
  await generate.click();
  await expect(page.locator("#audioImportError")).toBeVisible();
  await expect(check).not.toBeChecked();
  await expect(generate).toBeDisabled();
  expect(jobs).toHaveLength(1);
  const headers=jobs[0].headers();
  expect(headers["x-piano-link-rights"]).toEqual("confirmed");
  expect(headers["x-piano-astra"]).toEqual("charts-v1");
  expect(jobs[0].postDataJSON().backend).toEqual("astra-vision-1-flow-9-100");
});
});
