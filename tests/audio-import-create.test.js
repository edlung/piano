import assert from "node:assert/strict";

const savedGlobals = Object.fromEntries(
  ["localStorage", "fetch"].map((name) => [name, Object.getOwnPropertyDescriptor(globalThis, name)]),
);

function memoryStorage({ refuse = false, dropWrites = false } = {}) {
  const map = new Map();
  return {
    map,
    get length() {
      return map.size;
    },
    key: (index) => [...map.keys()][index] ?? null,
    getItem: (key) => (map.has(key) ? map.get(key) : null),
    setItem: (key, value) => {
      if (refuse) {
        throw new Error("QuotaExceededError");
      }
      if (!dropWrites) {
        map.set(key, String(value));
      }
    },
    removeItem: (key) => map.delete(key),
    clear: () => map.clear(),
  };
}

globalThis.localStorage = /** @type {any} */ (memoryStorage());
const requests = [];
// Hung server: headers ("headers") or JSON body ("body") never arrive unless aborted.
let hangMode = "headers";
globalThis.fetch = (url, options = {}) => {
  const request = { url, options, aborted: false };
  requests.push(request);
  const hang = () =>
    new Promise((_, reject) => {
      options.signal?.addEventListener("abort", () => {
        request.aborted = true;
        reject(Object.assign(new Error("aborted"), { name: "AbortError" }));
      });
    });
  if (hangMode === "headers") {
    return hang();
  }
  return Promise.resolve({ ok: true, status: 200, json: hang });
};

const api = await import("../apps/web/src/audio-import.js");

// --- Prepare deadline is a finite function of the upload size ---------------
assert.equal(api.prepareTimeoutMs(0), api.PREPARE_BASE_TIMEOUT_MS);
assert.ok(api.prepareTimeoutMs(100 * 1024 * 1024) > api.prepareTimeoutMs(1024 * 1024));
assert.ok(Number.isFinite(api.prepareTimeoutMs(100 * 1024 * 1024)));

// --- Owner abort cancels hung prepare headers and hung prepare body ----------
for (const mode of ["headers", "body"]) {
  hangMode = mode;
  requests.length = 0;
  const controller = new AbortController();
  const pending = api.prepareAudioImport(
    { url: "https://www.youtube.com/watch?v=abc123", file: null },
    { signal: controller.signal },
  );
  await new Promise((resolve) => setImmediate(resolve));
  controller.abort();
  await assert.rejects(pending, (err) => /** @type {any} */ (err).status === "aborted");
  assert.equal(requests[0].aborted, true, `${mode}: transport aborted`);
}

// --- Start has its own deadline (here shortened) covering a hung body -------
{
  hangMode = "body";
  requests.length = 0;
  await assert.rejects(
    api.startAudioImport("job-1", { timeoutMs: 30 }),
    (err) => /** @type {any} */ (err).status === "timeout",
  );
  assert.equal(requests[0].aborted, true);
  assert.match(requests[0].url, /\/api\/audio-import\/jobs\/job-1\/start$/);
  assert.equal(requests[0].options.method, "POST");
}

// --- Handle persistence is verified ------------------------------------------
{
  globalThis.localStorage = memoryStorage();
  api.persistImportHandle({ jobId: "j", capability: "c", state: "prepared" });
  assert.equal(api.readImportHandle("j").capability, "c");
  globalThis.localStorage = memoryStorage({ refuse: true });
  assert.throws(() => api.persistImportHandle({ jobId: "j", capability: "c", state: "prepared" }));
  globalThis.localStorage = memoryStorage({ dropWrites: true }); // silently dropped writes
  assert.throws(() => api.persistImportHandle({ jobId: "j", capability: "c", state: "prepared" }));
}

// --- Durable cancel: bounded attempts, pending intent kept on failure --------
{
  globalThis.localStorage = memoryStorage();
  api.persistImportHandle({ jobId: "k", capability: "cap-k", state: "started" });
  let calls = 0;
  const sleeps = [];
  const failing = async () => {
    calls += 1;
    throw Object.assign(new Error("down"), { status: "timeout" });
  };
  const ok = await api.cancelImportDurably("k", {
    cancel: failing,
    sleep: async (ms) => {
      sleeps.push(ms);
    },
  });
  assert.equal(ok, false);
  assert.equal(calls, api.CANCEL_ATTEMPTS, "never more than the bounded number of attempts");
  assert.deepEqual(sleeps, api.CANCEL_RETRY_DELAYS_MS);
  assert.equal(api.readImportHandle("k").state, "cancel_pending", "intent survives for the next page load");

  let used = null;
  const succeeding = async (jobId, options) => {
    used = options;
  };
  assert.equal(await api.cancelImportDurably("k", { cancel: succeeding, capability: "cap-mem" }), true);
  assert.equal(/** @type {any} */ (used).capability, "cap-mem");
  assert.equal(api.readImportHandle("k"), null, "handle forgotten after confirmation");

  api.persistImportHandle({ jobId: "gone", state: "prepared" });
  const notFound = async () => {
    throw Object.assign(new Error("404"), { status: 404 });
  };
  assert.equal(await api.cancelImportDurably("gone", { cancel: notFound }), true);
  assert.equal(api.readImportHandle("gone"), null);
}

// --- Reload policy: orphaned handles cancelled, live ones (other tab) kept ---
{
  globalThis.localStorage = memoryStorage();
  api.persistImportHandle({ jobId: "orphan", capability: "c1", state: "started" });
  api.persistImportHandle({ jobId: "live", capability: "c2", state: "prepared" });
  const now = Date.now();
  const orphan = JSON.parse(localStorage.getItem("piano_audio_import_handle:orphan"));
  localStorage.setItem(
    "piano_audio_import_handle:orphan",
    JSON.stringify({ ...orphan, aliveAt: now - api.HANDLE_STALE_MS - 1 }),
  );
  const cancelled = [];
  const recovered = await api.recoverPersistedImports({
    now,
    // This case exercises heartbeat fallback, even on Node with Web Locks.
    liveImports: async () => null,
    cancel: async (jobId) => {
      cancelled.push(jobId);
      return true;
    },
  });
  assert.deepEqual(recovered, ["orphan"]);
  assert.deepEqual(cancelled, ["orphan"]);
}

// --- An explicit pending cancellation is retried even when its handle is fresh
//     (an immediate reload after a failed DELETE; SOL-C08-F06) --------------
{
  globalThis.localStorage = memoryStorage();
  api.persistImportHandle({ jobId: "pending", capability: "c", state: "cancel_pending" });
  api.persistImportHandle({ jobId: "fresh", capability: "c", state: "started" });
  const cancelled = [];
  const cancel = async (jobId) => {
    cancelled.push(jobId);
    return true;
  };
  // Without Web Locks: freshness fallback still never skips cancel_pending.
  assert.deepEqual(await api.recoverPersistedImports({ now: Date.now(), cancel, liveImports: async () => null }), [
    "pending",
  ]);
  // Even a live page's lock does not hide an explicit cancellation intent.
  cancelled.length = 0;
  assert.deepEqual(
    await api.recoverPersistedImports({ cancel, liveImports: async () => new Set(["pending", "fresh"]) }),
    ["pending"],
  );
}

// --- Page liveness from Web Locks decides, not handle freshness ------------
{
  globalThis.localStorage = memoryStorage();
  api.persistImportHandle({ jobId: "owned-by-live-tab", state: "started" });
  api.persistImportHandle({ jobId: "page-gone", state: "started" });
  const now = Date.now() + api.HANDLE_STALE_MS * 10; // both look stale by time
  const cancelled = [];
  const recovered = await api.recoverPersistedImports({
    now,
    cancel: async (jobId) => {
      cancelled.push(jobId);
      return true;
    },
    liveImports: async () => new Set(["owned-by-live-tab"]),
  });
  assert.deepEqual(recovered, ["page-gone"], "a live (possibly throttled) tab's import is never cancelled");
  // A fresh handle whose page is gone (immediate reload) is recovered at once.
  globalThis.localStorage = memoryStorage();
  api.persistImportHandle({ jobId: "just-reloaded", state: "started" });
  assert.deepEqual(
    await api.recoverPersistedImports({ cancel: async () => true, liveImports: async () => new Set() }),
    ["just-reloaded"],
  );
}

// --- Bounded lifetime: handles past the capability lifetime are dropped ----
{
  globalThis.localStorage = memoryStorage();
  api.persistImportHandle({ jobId: "ancient", state: "cancel_pending", createdAt: Date.now() - api.HANDLE_MAX_AGE_MS - 1 });
  api.persistImportHandle({ jobId: "kept", state: "started" });
  assert.equal(api.readImportHandle("kept").createdAt <= Date.now(), true);
  const before = api.readImportHandle("kept").createdAt;
  api.persistImportHandle({ ...api.readImportHandle("kept"), state: "started" });
  assert.equal(api.readImportHandle("kept").createdAt, before, "refreshes keep the creation time");
  const cancelled = [];
  await api.recoverPersistedImports({
    cancel: async (id) => {
      cancelled.push(id);
      return true;
    },
    liveImports: async () => new Set(["kept"]),
  });
  assert.deepEqual(cancelled, []);
  assert.equal(api.readImportHandle("ancient"), null);
}

// --- Periodic recovery: one pass at a time, stops on request ---------------
{
  let passes = 0;
  /** @type {(value?: any) => void} */
  let release = () => {};
  const blocked = new Promise((resolve) => {
    release = resolve;
  });
  const stop = api.startImportRecovery({
    intervalMs: 5,
    recover: async () => {
      passes += 1;
      await blocked;
    },
  });
  await new Promise((resolve) => setTimeout(resolve, 40));
  assert.equal(passes, 1, "no overlapping passes while one is still running");
  release();
  await new Promise((resolve) => setTimeout(resolve, 40));
  assert.ok(passes >= 2, "passes repeat while the page is open");
  stop();
  const afterStop = passes;
  await new Promise((resolve) => setTimeout(resolve, 40));
  assert.equal(passes, afterStop);
}

for (const [name, descriptor] of Object.entries(savedGlobals)) {
  if (descriptor) {
    Object.defineProperty(globalThis, name, descriptor);
  } else {
    delete globalThis[name];
  }
}

console.log("Audio import create transport tests passed.");
