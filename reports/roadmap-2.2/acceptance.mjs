import {expect} from "@playwright/test";
import {button,click,close,photo,open,add,perform,verify} from "./browser.mjs";

async function recital(p,b){
  let minute=0;
  const fixed=day=>p.clock.setFixedTime(new Date("2026-12-"+day+"T12:"+String(++minute).padStart(2,"0")+":00Z"));
  await fixed(20);
  await add(p,"Luna",72,3);await close(p);await add(p,"Sol",69,2);
  await p.context().setOffline(true);await p.reload();await expect(p.locator("#title")).toHaveText("Sol");
  const box=p.locator(".concertReport");
  const stage=async()=>{await fixed(minute===1?20:21);await click(p,"Начать прогон");};
  const next=()=>click(p,"Продолжить прогон");
  const stop=()=>click(p,"Остановить исполнение");
  const look=async name=>{
    await expect(box).toBeVisible({timeout:14000});await box.scrollIntoViewIfNeeded();
    console.log(b,name,(await box.innerText()).split("\n").slice(1,3).join(" / "));
    await photo(p,b+"-"+name);
  };
  await open(p);await stage();await perform(p,[2,1,2]);await next();await perform(p,[2,2]);
  await look("review");await expect(box).toContainText("83 %");await expect(box).toContainText("Нота · C5");
  const repeat=async(speed,n,after)=>{
    await click(p,n===2?"Сыграть такты 1–2":"Сыграть такты 1–3");
    await expect(p.locator(".stagePlay")).toContainText("Luna");
    await perform(p,Array(n).fill(2),speed);
    await expect(box).toContainText(after,{timeout:12000});await expect(box).toBeFocused();
  };
  await repeat(80,2,"1 из 2");await repeat(80,2,"В контексте");await repeat(100,3,"2026-12-21");
  await fixed(21);await close(p);await open(p);
  await expect(box).toContainText("Проверка без помощи");await expect(box).not.toContainText("Нота · C5");
  await repeat(100,3,"С первой попытки");
  await expect(box).toContainText("2026-12-23");
  await stage();await next();await stop();await look("silent");
  await expect(box).toContainText("Нет входных нот");await expect(box).not.toContainText("п. п.");
  await stage();await stop();await next();await stop();await look("stopped");
  await expect(box).not.toContainText("п. п.");
  await click(p,"Выше · Sol");
  await expect(p.locator(".concertItem").first()).toContainText("1. Sol");
  await stage();await perform(p,[2,2]);await next();await perform(p,[2,2,2]);
  await look("complete");
  await expect(box).toContainText("+17 п. п.");await expect(box).toContainText("получилось в пьесе");
  await expect(box).toContainText("Сразу без ошибки · 1 из 1");
  await close(p);await p.reload();await open(p);
  await expect(box).toContainText("Все прогоны · 4");await expect(box).toContainText("+17 п. п.");
  console.log(b,"5/6 → silence → stop → 6/6 reordered, independent next day, reload OK");
}
async function memory(p,b){
  await add(p,"Luna",72,8,false);
  await click(p,"Начать прогон");await expect(p.locator(".stageNotes")).toHaveText("Наизусть");
  const desk=p.locator(".stageKeys");
  await p.mouse.move(1,1);
  for(const [width,height] of [[320,568],[390,844],[844,390],[768,1024]]){
    await p.setViewportSize({width,height});
    for(const name of ["C3","C#3","C5","Остановить исполнение"])
      await expect(button(p,name)).toBeInViewport({ratio:.98});
    await expect(desk.locator("button")).toHaveCount(24);
    const metrics=await desk.evaluate(el=>[el.scrollHeight-el.clientHeight,el.scrollWidth-el.clientWidth]);
    expect(Math.max(...metrics)).toBeLessThanOrEqual(1);
    await photo(p,b+"-keys-"+width);
    console.log(b,"fixed keyboard",width,height,metrics);
  }
  await p.evaluate(()=>{Object.defineProperty(document,"hidden",{configurable:true,value:true});
    document.dispatchEvent(new Event("visibilitychange"));delete document.hidden;});
  await expect(p.locator(".stagePlay")).toHaveCount(0);
  await expect(p.locator(".concertBody")).toContainText("Уход в фон");
  await click(p,"Продолжить прогон");await close(p);await open(p);
  await expect(p.locator(".concertBody")).toContainText("Окно закрыто");
}

await verify([[recital,390,844],[memory,320,568]]);
