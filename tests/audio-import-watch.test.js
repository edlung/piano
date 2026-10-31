import assert from "node:assert/strict";

// --- Browser-like environment with a virtual clock --------------------------
// (run-all.mjs imports every suite into one process; originals are restored
// at the end of this file.)
const savedGlobals = Object.fromEntries(
  ["localStorage", "location", "setTimeout", "clearTimeout", "WebSocket", "fetch", "Date"].map((name) => [
    name,
    Object.getOwnPropertyDescriptor(globalThis, name),
  ]),
);
const RealDate = Date;

const storage = new Map();
globalThis.localStorage = /** @type {any} */ ({
  getItem: (key) => (storage.has(key) ? storage.get(key) : null),
  setItem: (key, value) => storage.set(key, String(value)),
  removeItem: (key) => storage.delete(key),
});
globalThis.location = /** @type {any} */ ({ protocol: "http:", host: "localhost:9999" });

let now = 0;
let timers = [];
let nextTimer = 1;
globalThis.Date = /** @type {any} */ (
  class extends RealDate {
    static now() {
      return now;
    }
  }
);
globalThis.setTimeout = /** @type {any} */ ((fn, ms = 0) => {
  const id = nextTimer++;
  timers.push({ id, at: now + ms, fn });
  return id;
});
globalThis.clearTimeout = /** @type {any} */ ((id) => {
  timers = timers.filter((timer) => timer.id !== id);
});

const flush = async () => {
  for (let i = 0; i < 5; i += 1) {
    await new Promise((resolve) => setImmediate(resolve));
  }
};

async function advance(ms) {
  const end = now + ms;
  for (;;) {
    timers.sort((a, b) => a.at - b.at);
    const next = timers[0];
    if (!next || next.at > end) {
      break;
    }
    timers.shift();
    now = next.at;
    next.fn();
    await flush();
  }
  now = end;
  await flush();
}

const sockets = [];
class FakeWebSocket {
  constructor(url) {
    this.url = url;
    this.sent = [];
    this.closed = false;
    sockets.push(this);
  }
  send(data) {
    this.sent.push(data);
  }
  close() {
    this.closed = true;
  }
}
globalThis.WebSocket = /** @type {any} */ (FakeWebSocket);

// Fake server: "ok" answers, "hangHeaders"/"hangBody" never answer unless
// the request is aborted, "missing" answers 404.
let serverMode = "ok";
let serverStatus = "processing";
const requests = [];
globalThis.fetch = (url, options = {}) => {
  const request = { url, options, settled: false, aborted: false, startedAt: now };
  requests.push(request);
  const abortError = () => {
    request.aborted = true;
    const error = new Error("aborted");
    error.name = "AbortError";
    return error;
  };
  const hang = () =>
    new Promise((_, reject) => {
      if (options.signal?.aborted) {
        reject(abortError());
        return;
      }
      options.signal?.addEventListener("abort", () => reject(abortError()), { once: true });
    });
  const mode = serverMode;
  if (mode === "hangHeaders") {
    return hang();
  }
  const status = mode === "missing" ? 404 : 200;
  const body = mode === "missing" ? { detail: "Audio import job not found." } : { jobId: "job", status: serverStatus };
  return Promise.resolve({
    ok: status === 200,
    status,
    json: () => (mode === "hangBody" ? hang() : Promise.resolve(body)).finally(() => (request.settled = true)),
  });
};

const inflight = () => requests.filter((request) => !request.settled && !request.aborted).length;

function reset() {
  timers = [];
  sockets.length = 0;
  requests.length = 0;
  serverMode = "ok";
  serverStatus = "processing";
  now = 0;
}

const {
  watchAudioImportJob,
  WATCH_POLL_INTERVAL_MS,
  WATCH_MAX_TRANSIENT_FAILURES,
  STATUS_REQUEST_TIMEOUT_MS,
} = await import("../apps/web/src/audio-import.js");

function watch(jobId) {
  const log = { updates: [], errors: [], completes: [] };
  const stop = watchAudioImportJob(
    jobId,
    (status) => log.updates.push(status.status),
    (message) => log.errors.push(message),
    (status) => log.completes.push(status.status),
  );
  return { log, stop };
}

// --- Polling: immediate first request, then every 2 s; capability header ----
{
  reset();
  localStorage.setItem("piano_audio_import_capability:job-a", "cap-a");
  const { log, stop } = watch("job-a");
  await flush();
  assert.equal(WATCH_POLL_INTERVAL_MS, 2000);
  assert.equal(requests.length, 1, "first poll does not wait for the interval");
  assert.equal(requests[0].options.headers["X-Job-Capability"], "cap-a");
  assert.ok(requests[0].options.signal, "every status request is abortable");
  await advance(2000);
  assert.equal(requests.length, 2);
  assert.deepEqual(log.updates, ["processing", "processing"]);
  // The capability never appears in the WebSocket URL; it is sent on open.
  assert.ok(!sockets[0].url.includes("cap-a"));
  sockets[0].onopen();
  assert.deepEqual(JSON.parse(sockets[0].sent[0]), { capability: "cap-a" });
  stop();
  assert.equal(timers.length, 0, "no timer after dispose");
  assert.equal(sockets[0].closed, true);
}

// --- Hung response headers: one request in flight, deadline, retry ----------
{
  reset();
  serverMode = "hangHeaders";
  const { log } = watch("job-b");
  await flush();
  await advance(60000);
  assert.ok(inflight() <= 1, "never more than one status request in flight");
  const aborted = requests.filter((request) => request.aborted).length;
  assert.ok(aborted >= 10, `hung requests are aborted at their deadline (${aborted})`);
  assert.ok(
    requests.every((request, index) => index === 0 || request.startedAt - requests[index - 1].startedAt >= STATUS_REQUEST_TIMEOUT_MS),
    "the next request starts only after the previous one ended",
  );
  assert.equal(log.errors.length, 0, "a short outage is not reported as permanent");
}

// --- Hung response body is bounded by the same deadline ----------------------
{
  reset();
  serverMode = "hangBody";
  watch("job-c");
  await flush();
  assert.equal(inflight(), 1);
  await advance(STATUS_REQUEST_TIMEOUT_MS);
  assert.equal(requests[0].aborted, true, "body read is aborted at the deadline");
  assert.equal(requests.length, 2, "and retried immediately");
}

// --- Recovery after the server becomes reachable is within 5 s ---------------
{
  reset();
  serverMode = "hangHeaders";
  const { log } = watch("job-d");
  await flush();
  await advance(9500); // mid-way through a hung request
  const reachableAt = now;
  serverMode = "ok";
  while (log.updates.length === 0 && now - reachableAt < 10000) {
    await advance(100);
  }
  assert.ok(log.updates.length > 0, "polling recovered");
  assert.ok(now - reachableAt <= 5000, `recovered ${now - reachableAt} ms after the server came back`);
}

// --- Dispose aborts the in-flight request and ignores its late result --------
{
  reset();
  serverMode = "hangBody";
  const { log, stop } = watch("job-e");
  await flush();
  const pending = requests[0];
  stop();
  await flush();
  assert.equal(pending.aborted, true, "in-flight request aborted on dispose");
  assert.equal(pending.options.signal.aborted, true);
  serverMode = "ok";
  await advance(10000);
  assert.equal(requests.length, 1, "no request after dispose");
  assert.deepEqual(log.updates, []);
  assert.deepEqual(log.errors, []);
}

// --- Terminal from WS and poll is handled exactly once and stops everything --
{
  reset();
  serverStatus = "completed";
  serverMode = "hangBody";
  const { log } = watch("job-f");
  await flush();
  const pending = requests[0];
  const deliver = sockets[0].onmessage; // a duplicate may already be queued
  deliver({ data: JSON.stringify({ jobId: "job-f", status: "completed" }) });
  deliver({ data: JSON.stringify({ jobId: "job-f", status: "completed" }) });
  await flush();
  assert.deepEqual(log.completes, ["completed"]);
  assert.equal(pending.aborted, true, "the poll racing the terminal WS message is aborted");
  assert.equal(timers.length, 0);
  await advance(10000);
  assert.deepEqual(log.completes, ["completed"]);
}

// --- A silent WebSocket close keeps polling ----------------------------------
{
  reset();
  const { log } = watch("job-g");
  await flush();
  sockets[0].onopen();
  sockets[0].onclose();
  serverStatus = "cancelled";
  await advance(2000);
  assert.deepEqual(log.completes, ["cancelled"]);
  assert.equal(timers.length, 0);
}

// --- A permanent 404 ends the watch with an error ----------------------------
{
  reset();
  serverMode = "missing";
  const { log } = watch("job-h");
  await flush();
  assert.equal(log.errors.length, 1);
  assert.match(log.errors[0], /не найдено/);
  assert.equal(timers.length, 0);
  assert.equal(sockets[0].closed, true);
}

// --- Prolonged outage surfaces a retryable error; budget resets on success ---
{
  reset();
  serverMode = "hangHeaders";
  const { log } = watch("job-i");
  await flush();
  await advance(STATUS_REQUEST_TIMEOUT_MS * (WATCH_MAX_TRANSIENT_FAILURES - 2));
  assert.equal(log.errors.length, 0);
  serverMode = "ok";
  await advance(STATUS_REQUEST_TIMEOUT_MS + WATCH_POLL_INTERVAL_MS);
  serverMode = "hangHeaders";
  await advance(STATUS_REQUEST_TIMEOUT_MS * (WATCH_MAX_TRANSIENT_FAILURES - 2));
  assert.equal(log.errors.length, 0, "the failure budget restarted after a success");
  await advance(STATUS_REQUEST_TIMEOUT_MS * 4);
  assert.equal(log.errors.length, 1, "a prolonged outage is reported once");
  assert.equal(inflight(), 0);
  assert.equal(timers.length, 0);
}

// --- Watches of different jobs are independent (old watch disposed) ----------
{
  reset();
  serverMode = "hangBody";
  const old = watch("old-job");
  await flush();
  old.stop();
  serverMode = "ok";
  serverStatus = "completed";
  const fresh = watch("new-job");
  await flush();
  assert.deepEqual(old.log.completes, []);
  assert.deepEqual(fresh.log.completes, ["completed"]);
}

for (const [name, descriptor] of Object.entries(savedGlobals)) {
  if (descriptor) {
    Object.defineProperty(globalThis, name, descriptor);
  } else {
    delete globalThis[name];
  }
}

console.log("Audio import watch tests passed.");
