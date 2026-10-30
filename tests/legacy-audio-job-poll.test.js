import assert from "node:assert/strict";

import {
  LEGACY_POLL_INTERVAL_MS,
  LEGACY_POLL_MAX_FAILURES,
  LEGACY_POLL_REQUEST_TIMEOUT_MS,
  pollLegacyAudioJob,
} from "../apps/web/src/legacy-audio-job-poll.js";

// Virtual clock: timers fire only when advanced.
function virtualTimers() {
  let now = 0;
  let nextId = 1;
  const timers = new Map();
  return {
    setTimeout: (fn, ms) => {
      const id = nextId++;
      timers.set(id, { fn, at: now + ms });
      return id;
    },
    clearTimeout: (id) => timers.delete(id),
    async advance(ms) {
      const end = now + ms;
      for (;;) {
        const due = [...timers.entries()].filter(([, t]) => t.at <= end).sort((a, b) => a[1].at - b[1].at)[0];
        if (!due) {
          break;
        }
        timers.delete(due[0]);
        now = due[1].at;
        due[1].fn();
        for (let i = 0; i < 5; i += 1) {
          await Promise.resolve();
        }
      }
      now = end;
      for (let i = 0; i < 5; i += 1) {
        await Promise.resolve();
      }
    },
    pending: () => timers.size,
  };
}

// A server whose responses are scripted per request; "hang-headers" and
// "hang-body" never settle unless the request is aborted.
function scriptedServer(script) {
  const requests = [];
  let inFlight = 0;
  let peak = 0;
  const fetch = (url, { signal }) => {
    const request = { url, aborted: false };
    requests.push(request);
    inFlight += 1;
    peak = Math.max(peak, inFlight);
    const step = script.shift() ?? { status: 200, body: { ok: true, status: "processing" } };
    const hang = () =>
      new Promise((_, reject) =>
        signal.addEventListener("abort", () => {
          request.aborted = true;
          inFlight -= 1;
          reject(Object.assign(new Error("aborted"), { name: "AbortError" }));
        }),
      );
    if (step === "hang-headers") {
      return hang();
    }
    const response = {
      ok: step.status >= 200 && step.status < 300,
      status: step.status,
      json: () => {
        if (step.body === "hang-body") {
          return hang();
        }
        inFlight -= 1;
        return Promise.resolve(step.body);
      },
    };
    if (step.body !== "hang-body" && step.status >= 400 && step.status !== 500) {
      inFlight -= 1;
    }
    return Promise.resolve(response);
  };
  return { fetch, requests, peak: () => peak, inFlight: () => inFlight };
}

function recorder() {
  const calls = [];
  const handler = (name) => (value) => calls.push([name, value]);
  return {
    calls,
    handlers: {
      onProgress: handler("progress"),
      onComplete: handler("complete"),
      onFailed: handler("failed"),
      onGone: handler("gone"),
      onUnreachable: handler("unreachable"),
    },
  };
}

// --- Hung headers and hung body are aborted at the deadline; one in flight --
{
  const clock = virtualTimers();
  const server = scriptedServer([
    "hang-headers",
    { status: 200, body: "hang-body" },
    { status: 200, body: { ok: true, status: "processing" } },
    { status: 200, body: { ok: true, status: "complete", job: { id: "x" }, jobPath: "p" } },
  ]);
  const { calls, handlers } = recorder();
  pollLegacyAudioJob("job-1", handlers, { fetch: server.fetch, ...clock });
  await clock.advance(LEGACY_POLL_INTERVAL_MS);
  assert.equal(server.requests.length, 1);
  await clock.advance(LEGACY_POLL_REQUEST_TIMEOUT_MS - 1);
  assert.equal(server.requests.length, 1, "no second request while one hangs");
  assert.equal(server.requests[0].aborted, false);
  await clock.advance(1);
  assert.equal(server.requests[0].aborted, true, "hung headers aborted at the deadline");
  assert.equal(server.requests.length, 1, "next poll only after the interval");
  await clock.advance(LEGACY_POLL_INTERVAL_MS);
  assert.equal(server.requests.length, 2);
  await clock.advance(LEGACY_POLL_REQUEST_TIMEOUT_MS);
  assert.equal(server.requests[1].aborted, true, "hung body aborted at the deadline");
  await clock.advance(LEGACY_POLL_INTERVAL_MS * 4);
  assert.equal(server.peak(), 1, "never more than one request in flight");
  assert.deepEqual(
    calls.map(([name]) => name),
    ["progress", "complete"],
  );
  assert.equal(clock.pending(), 0, "stopped after the terminal state");
  assert.equal(server.requests.length, 4);
}

// --- Dispose aborts the in-flight request and stops for good ---------------
{
  const clock = virtualTimers();
  const server = scriptedServer(["hang-headers"]);
  const { calls, handlers } = recorder();
  const dispose = pollLegacyAudioJob("job-2", handlers, { fetch: server.fetch, ...clock });
  await clock.advance(LEGACY_POLL_INTERVAL_MS);
  dispose();
  await clock.advance(LEGACY_POLL_REQUEST_TIMEOUT_MS * 10);
  assert.equal(server.requests[0].aborted, true);
  assert.equal(server.requests.length, 1);
  assert.deepEqual(calls, []);
  assert.equal(clock.pending(), 0);
}

// --- Gone / failed terminals run exactly once ------------------------------
for (const [step, expected] of [
  [{ status: 404, body: { detail: "missing" } }, "gone"],
  [{ status: 200, body: { ok: true, status: "interrupted", error: "x" } }, "failed"],
]) {
  const clock = virtualTimers();
  const server = scriptedServer([step]);
  const { calls, handlers } = recorder();
  pollLegacyAudioJob("job-3", handlers, { fetch: server.fetch, ...clock });
  await clock.advance(LEGACY_POLL_INTERVAL_MS * 10);
  assert.deepEqual(
    calls.map(([name]) => name),
    [expected],
  );
  assert.equal(server.requests.length, 1);
}

// --- Persistent failures end with onUnreachable (bounded) ------------------
{
  const clock = virtualTimers();
  const script = Array.from({ length: LEGACY_POLL_MAX_FAILURES + 5 }, () => "hang-headers");
  const server = scriptedServer(script);
  const { calls, handlers } = recorder();
  pollLegacyAudioJob("job-4", handlers, { fetch: server.fetch, ...clock });
  await clock.advance((LEGACY_POLL_INTERVAL_MS + LEGACY_POLL_REQUEST_TIMEOUT_MS) * (LEGACY_POLL_MAX_FAILURES + 5));
  assert.equal(server.requests.length, LEGACY_POLL_MAX_FAILURES);
  assert.deepEqual(
    calls.map(([name]) => name),
    ["unreachable"],
  );
  assert.equal(server.peak(), 1);
}

console.log("Legacy audio job poll tests passed.");
