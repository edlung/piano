import {expect,test} from "@playwright/test";

const menu=(page,key)=>page.locator('#motionTop [data-panel="'+key+'"]').first().click();

async function launch(page) {
  await page.goto("/");
  await expect(page.locator("#title")).toHaveText("Clair de Lune");
}

async function fits(locator) {
  await expect(locator).toBeVisible();
  await expect.poll(()=>locator.evaluate(el=>el.scrollWidth-el.clientWidth)).toBeLessThanOrEqual(1);
}

test("weekly activity counts partial time separately and tabs work with the keyboard",async({page})=>{
  await page.addInitScript(()=>{
    const row={at:new Date().toISOString(),title:"Etude",tempo:80,documentId:"local",accuracy:96,seconds:90};
    localStorage.setItem("piano-trainer:history:v1",JSON.stringify([
      {...row,attemptId:"done"},{...row,attemptId:"part",partial:true,accuracy:0,seconds:30},
    ]));
  });
  await launch(page);
  await menu(page,"progress");
  await expect(page.locator(".weekTotals strong")).toHaveText(["2 мин","2","96 %"]);
  const days=page.locator(".activityBars button");
  await expect(days).toHaveCount(7);
  await days.first().click();
  await expect(page.locator(".activityDay")).toContainText("Без занятий");
  await days.last().click();
  await expect(page.locator(".activityDay")).toContainText("96 %");
  await page.locator("#tabPractice").press("ArrowRight");
  await expect(page.locator("#tabSong")).toBeFocused();
  await expect(page.locator(".noteBench")).toBeVisible();
  await page.keyboard.press("ArrowRight");
  await expect(page.locator(".scoreIdentity strong")).toHaveText("Clair de Lune");
  await expect(page.locator("#personalCopy")).toContainText("только для вас");
  await page.keyboard.press("Escape");
  await expect(page.locator("#sidePanel")).toBeHidden();
  await expect(page.locator('#motionTop [data-panel="progress"]').first()).toBeFocused();
});

test("editing a note uses the player's undo stack and restores the lane toolbar",async({page})=>{
  await launch(page);
  await menu(page,"progress");
  await page.locator("#tabSong").click();
  await page.locator(".noteListen").click();
  const selected=page.locator('.noteSequence button[aria-pressed=true]');
  await expect(selected).toHaveText("C3");
  await expect(page.locator("#noteToolbar")).toBeHidden();
  await page.locator(".noteNext").click();
  await expect(selected).toHaveText("G4");
  await page.locator(".notePrev").click();
  await expect(selected).toHaveText("C3");
  const edits=page.locator(".noteEdits>div");
  for(let i=0;i<3;i++) {
    const value=edits.nth(i).locator("output");
    const before=await value.innerText();
    await edits.nth(i).getByText("+",{exact:true}).click();
    await expect(value).not.toHaveText(before);
    await page.locator(".benchUndo").click();
    await expect(value).toHaveText(before);
  }
  await page.locator(".benchTail .dangerGhost").click();
  await expect(page.locator(".noteEdits")).toBeHidden();
  await page.locator(".benchUndo").click();
  await page.locator(".noteListen").click();
  await page.locator("#motionClose").click();
  await expect(page.locator("#noteToolbar")).toBeVisible();
  await expect(page.locator("#noteToolbarLabel")).toContainText("C3");
});

test("example search filters by composer and restores the full library in Classic",async({page})=>{
  await launch(page);
  await menu(page,"library");
  // Every piece has a picture of its own.
  const covers=await page.locator("#exampleList [data-example]").evaluateAll(list=>list.map(b=>getComputedStyle(b,"::before").backgroundImage));
  expect(new Set(covers).size).toBe(6);
  expect(covers.every(url=>url.startsWith("url("))).toBe(true);
  const query=page.getByRole("searchbox");
  await query.fill("  бЕТХОВЕН ");
  await expect(page.locator("#exampleList li:visible")).toHaveCount(2);
  await query.fill("Неизвестная пьеса");
  await expect(page.locator(".emptySearch")).toBeVisible();
  await query.fill("К Элизе");
  await expect(page.locator("#exampleList li:visible")).toHaveCount(1);
  await page.locator(".motionDialog header button").click();
  await menu(page,"settings");
  await page.getByRole("button",{name:"Классический интерфейс"}).click();
  await expect(page.locator("#exampleList li[hidden],.exampleSearch")).toHaveCount(0);
  await expect(page.locator("#startScreen #exampleList li")).toHaveCount(6);
  await expect(page.locator(".activityWeek,.noteBench,.deskHeader").first()).toBeHidden();
  await page.locator("#toggleSidebarButton").click();
  await page.locator("#switchToMotion").click();
  await menu(page,"library");
  await expect(query).toHaveValue("");
  await page.locator('[data-example="ode"]').click();
  await expect(page.locator("#title")).toHaveText("Ода к радости");
});

for(const [width,height] of [[320,690],[390,844],[844,390],[1280,820]]) {
  test("Motion sheets fit "+width+"x"+height+" with reduced motion",async({page})=>{
    await page.setViewportSize({width,height});
    await page.emulateMedia({reducedMotion:"reduce"});
    await launch(page);
    await menu(page,"progress");
    await fits(page.locator("#panelPractice"));
    await expect(page.locator(".activityDay")).toContainText("первый результат");
    await page.locator("#tabSong").click();
    await page.locator(".noteSequence button").first().click();
    await fits(page.locator("#panelSong"));
    await fits(page.locator(".noteEdits"));
    await page.locator("#tabFiles").click();
    await fits(page.locator("#panelFiles"));
    await page.locator("#motionClose").click();
    for(const key of ["library","settings","import"]) {
      await menu(page,key);
      await fits(page.locator("#motionBody"));
      await expect(page.locator("#motionBody")).toHaveCSS("animation-name","none");
      if(key!=="import")await page.keyboard.press("Escape");
    }
    await page.locator(".importChoice").filter({hasText:"Аудиофайл"}).click();
    await fits(page.locator("#audioImportDialog"));
    await expect(page.locator("#audioImportGenerateButton")).toBeInViewport();
    await page.locator("#audioModelMerge").check();
    await page.locator("#audioUploadInput").setInputFiles({
      name:"Моя-запись-".repeat(7)+".wav",mimeType:"audio/wav",buffer:Buffer.alloc(256),
    });
    await fits(page.locator(".audioImportForm"));
    await page.locator("#audioImportYoutubeTab").click();
    await expect(page.locator("#youtubeUrlInput")).toBeVisible();
    await page.locator("#audioImportCloseButton").click();
    await page.locator("#home").click();
    await fits(page.locator(".studioPanel"));
    await page.locator('[data-page="shelf"]').click();
    await fits(page.locator(".studioPanel"));
  });
}
