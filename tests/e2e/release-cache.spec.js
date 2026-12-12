import { test, expect } from "@playwright/test";
import { readFileSync } from "node:fs";
import { createServer } from "node:http";

// A dedicated origin exercises real SW lifecycle changes without replacing
// files in the checkout or sharing a cache with the rest of the suite.
test("complete shell updates survive a failed install, offline reload and rollback", async ({page,context}) => {
  let release = "one";
  const worker = readFileSync("apps/web/assets/sw.js", "utf8");
  const server = createServer((req, res) => {
    const script = "/assets/" + release + ".js";
    res.setHeader("Cache-Control", "no-store");
    if (req.url === "/sw.js") {
      res.setHeader("Content-Type", "text/javascript");
      res.end(worker.replace("__PIANO_BUILD__",release));
    } else if (req.url === "/precache-manifest.json") {
      res.setHeader("Content-Type", "application/json");
      res.end(JSON.stringify({version:release,files:["/","/index.html",script]}));
    } else if (req.url === "/" || req.url === "/index.html") {
      res.setHeader("Content-Type","text/html");
      res.end('<body><script src="' + script + '"></script></body>');
    } else if (req.url === script && release !== "broken") {
      res.setHeader("Content-Type","text/javascript");
      res.end("document.body.textContent=" + JSON.stringify(release));
    } else {
      res.writeHead(404);
      res.end();
    }
  });
  await new Promise(resolve => server.listen(0,"127.0.0.1",()=>resolve(true)));
  try {
    const address = server.address();
    if (!address || typeof address === "string") throw Error("no test port");
    await page.goto("http://127.0.0.1:" + address.port + "/");
    await page.evaluate(async () => {
      await navigator.serviceWorker.register("/sw.js",{updateViaCache:"none"});
      await navigator.serviceWorker.ready;
    });
    await page.waitForFunction(()=>Boolean(navigator.serviceWorker.controller));
    for (const [next,expected] of [["broken","one"],["two","two"],["one","one"]]) {
      release = next;
      const status=await page.evaluate(async () => {
        const reg=await navigator.serviceWorker.ready;
        await reg.update();
        const worker=reg.installing || reg.waiting;
        if(!worker) return "redundant";
        if(worker.state==="installing") await new Promise(resolve=>{
          worker.addEventListener("statechange",()=>resolve(true),{once:true});
        });
        if(worker.state==="redundant")return "redundant";
        await new Promise(resolve=>{
          navigator.serviceWorker.addEventListener("controllerchange",()=>resolve(true),{once:true});
          worker.postMessage({type:"SKIP_WAITING"});
        });
        return "switched";
      });
      expect(status).toBe(next==="broken"?"redundant":"switched");
      await context.setOffline(true);
      await page.reload();
      await expect(page.locator("body")).toHaveText(expected);
      await context.setOffline(false);
    }
  } finally {
    await context.setOffline(false);
    server.closeAllConnections();
    server.close();
  }
});
