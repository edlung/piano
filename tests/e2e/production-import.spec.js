/**
 * Production import path (D8).
 *
 * The suite runs against FastAPI with a throwaway database, the bounded local
 * executor instead of a broker, and a deterministic stand-in for heavy
 * transcription (AUDIO_TRANSCRIPTION_BACKEND=fake_heavy).  That is what makes
 * it safe to run the real job lifecycle in a test: prepare, start, status,
 * result — the whole contract from phase 1, over HTTP, in a browser.
 */

import { expect, test } from "@playwright/test";

import { MAKE_WAV } from "./wav.js";

test.describe("production server", () => {
  test("serves the built app and a healthy API", async ({ page }) => {
    const response = await page.goto("/");
    expect(response?.status()).toBe(200);
    // The built bundle, not the raw source tree.
    const scripts = await page.locator('script[type="module"][src]').evaluateAll((nodes) =>
      nodes.map((node) => node.getAttribute("src")),
    );
    expect(scripts.some((src) => src?.includes("/assets/"))).toBe(true);

    const health = await page.evaluate(() => fetch("/api/health").then((r) => r.json()));
    expect(health.status ?? health.ok ?? health.detail).toBeTruthy();
  });

  test("an installed app finds every icon it names and keeps the colours of the page", async ({ page }) => {
    await page.goto("/");
    const app = await page.evaluate(async () => {
      const address = (/** @type {string} */ rel) =>
        /** @type {HTMLLinkElement} */ (document.querySelector(`link[rel="${rel}"]`)).href;
      const sizeOf = async (/** @type {string} */ src) => {
        const response = await fetch(new URL(src, address("manifest")));
        if (!response.ok) return `HTTP ${response.status}`;
        const picture = await createImageBitmap(await response.blob());
        return `${picture.width}x${picture.height}`;
      };
      const colour = (/** @type {string} */ value) => {
        const probe = document.body.appendChild(document.createElement("i"));
        probe.style.color = value;
        const computed = getComputedStyle(probe).color;
        probe.remove();
        return computed;
      };
      const manifest = await (await fetch(address("manifest"))).json();
      return {
        icons: await Promise.all(manifest.icons.map(async (/** @type {any} */ icon) => ({
          purpose: icon.purpose ?? "any", named: icon.sizes, found: await sizeOf(icon.src),
        }))),
        apple: await sizeOf(address("apple-touch-icon")),
        bar: [manifest.theme_color, /** @type {HTMLMetaElement} */ (document.querySelector('meta[name="theme-color"]')).content],
        ground: [colour(manifest.background_color), getComputedStyle(document.body).backgroundColor],
      };
    });
    expect(app.icons.map((icon) => icon.found)).toEqual(app.icons.map((icon) => icon.named));
    expect(app.icons.map((icon) => `${icon.purpose} ${icon.named}`)).toEqual(
      expect.arrayContaining(["any 192x192", "any 512x512", "maskable 512x512"]),
    );
    expect(app.apple).toBe("180x180");
    expect(app.bar[0]).toBe(app.bar[1]);
    expect(app.ground[0]).toBe(app.ground[1]);
  });

  test("opens a transcribed audio file from the practice screen", async ({ page }) => {
    test.setTimeout(90000);
    await page.goto("/");
    await page.getByRole("button", { name: "Импорт", exact: true }).click();
    await page.getByRole("button", { name: /Аудиофайл/ }).click();
    const wav = await page.evaluate(`Array.from(new Uint8Array(${MAKE_WAV}))`);
    await page.locator("#audioUploadInput").setInputFiles({
      name: "motion-tone.wav", mimeType: "audio/wav", buffer: Buffer.from(wav),
    });
    // The UI explicitly requests the primary model. Only "auto" honours
    // AUDIO_TRANSCRIPTION_BACKEND=fake_heavy on the isolated test server.
    // Intercept the choice before serialization. WebKit may send the original
    // multipart upload even when Playwright overrides its network request.
    await page.evaluate(() => {
      const append=FormData.prototype.append;
      FormData.prototype.append=new Proxy(append,{
        apply(target,form,args) {
          if (args[0]==="backend") {
            document.documentElement.dataset.requestedBackend=args[1];
            args[1]="auto";
          }
          return Reflect.apply(target,form,args);
        },
      });
    });
    const finished=page.waitForResponse(r=>r.url().endsWith("/result") && r.status()===200,{timeout:60000});
    await page.locator("#audioImportGenerateButton").click();
    const result=await (await finished).json();
    await expect(page.locator("html")).toHaveAttribute("data-requested-backend","piano_transcription");
    expect(result.timelineTrack.analysis.engine).toBe("auto");
    await expect(page.locator("#audioImportDialog")).toBeHidden({ timeout: 60000 });
    await expect(page.locator("#title")).toHaveText("Motion tone");
    await expect(page.locator("#play")).toBeEnabled();
    await expect(page.locator("#position")).toHaveText("0:00");
    await page.getByRole("button",{name:"План занятия",exact:true}).click();
    await page.locator(".studioDialog").getByRole("button",{name:"Запись",exact:true}).click();
    const recording=page.locator(".studioDialog audio");
    await expect(recording).toHaveAttribute("src",/^blob:/);
    await expect.poll(()=>recording.evaluate(el=>/** @type {HTMLAudioElement} */(el).duration)).toBeGreaterThan(0);
    await page.locator(".studioDialog").getByRole("button",{name:"Занятие",exact:true}).click();
    await expect(recording).toHaveCount(0);
  });

  test("runs the whole import lifecycle with the stand-in backend", async ({ page }) => {
    // The job runs for real (upload, normalize, the stand-in backend, result),
    // so this one test gets more than the suite's default budget.
    test.setTimeout(120000);
    await page.goto("/");

    const result = await page.evaluate(async (makeWav) => {
      // eslint-disable-next-line no-eval
      const wav = eval(makeWav);
      const body = new FormData();
      body.append("file", new File([wav], "tone.wav", { type: "audio/wav" }));
      body.append("runDemucs", "false");

      const prepared = await fetch("/api/audio-import/jobs", { method: "POST", body });
      const preparedPayload = await prepared.json();
      if (!prepared.ok) {
        return { stage: "prepare", status: prepared.status, payload: preparedPayload };
      }

      const jobId = preparedPayload.jobId;
      const capability = preparedPayload.capability ?? null;
      const headers = capability ? { "X-Job-Capability": capability } : {};

      const started = await fetch(`/api/audio-import/jobs/${jobId}/start`, { method: "POST", headers });
      const startedPayload = await started.json();
      if (!started.ok) {
        return { stage: "start", status: started.status, payload: startedPayload, prepared: preparedPayload };
      }

      // Poll the job to a terminal state, as the app does.
      const deadline = Date.now() + 60000;
      let status = startedPayload;
      while (Date.now() < deadline) {
        const response = await fetch(`/api/audio-import/jobs/${jobId}`, { headers });
        status = await response.json();
        if (["completed", "failed", "cancelled", "no_events_detected"].includes(status.status)) {
          break;
        }
        await new Promise((resolve) => setTimeout(resolve, 500));
      }

      let resultPayload = null;
      if (status.status === "completed") {
        const response = await fetch(`/api/audio-import/jobs/${jobId}/result`, { headers });
        resultPayload = await response.json();
      }
      return { stage: "done", prepared: preparedPayload, status, result: resultPayload };
    }, MAKE_WAV);

    expect(result.stage, JSON.stringify(result).slice(0, 400)).toBe("done");
    // Phase 1's contract: a reservation first, then an explicit start.
    expect(result.prepared.status).toBe("prepared");
    expect(result.prepared.jobId).toBeTruthy();
    expect(result.status.status, JSON.stringify(result.status).slice(0, 400)).toBe("completed");

    // The stand-in backend produced a usable draft, and the API says which
    // backend it was.
    const track = result.result?.timelineTrack ?? result.result?.track ?? null;
    expect(track, JSON.stringify(result.result).slice(0, 400)).toBeTruthy();
    expect(Array.isArray(track.notes)).toBe(true);
    expect(track.notes.length).toBeGreaterThan(0);

    const preview="/api/files/"+result.prepared.jobId+"/preview.wav";
    const denied=await page.request.get(preview);
    expect([401,403,404]).toContain(denied.status());
    const allowed=await page.request.get(preview,{headers:{"X-Job-Capability":result.prepared.capability}});
    expect(allowed.status()).toBe(200);
    expect(allowed.headers()["cache-control"]).toContain("no-store");
    expect((await allowed.body()).subarray(0,4).toString()).toBe("RIFF");

    // The result loads into the app as an arrangement.
    await page.evaluate((payload) => {
      /** @type {any} */ (window).__PIANO_TRAINER_TEST__.loadAudioImportResult(payload);
    }, result.result);
    await expect(page.locator("#playButton")).not.toBeDisabled();
    await expect(page.locator("#chunkSelect")).not.toBeDisabled();
  });

  test("refuses a job to a caller without its capability", async ({ page }) => {
    await page.goto("/");
    const statuses = await page.evaluate(async () => {
      // A job id that does not belong to this client must not be readable
      // just because the id is known (D5).
      const unknown = await fetch("/api/audio-import/jobs/00000000-0000-4000-8000-000000000000");
      return { unknown: unknown.status };
    });
    expect([401, 403, 404]).toContain(statuses.unknown);
  });
});
