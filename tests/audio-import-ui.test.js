import assert from "node:assert/strict";
import { createAudioImportUI } from "../apps/web/src/audio-import-ui.js";

function element(extra = {}) {
  return {
    hidden: false,
    disabled: false,
    value: "",
    textContent: "",
    checked: false,
    style: {},
    classList: { toggle() {} },
    focus() {},
    ...extra,
  };
}

// A request that never answers unless its signal aborts (hung headers/body).
function ownedRequest(signal) {
  let resolve;
  let reject;
  const promise = new Promise((res, rej) => {
    resolve = res;
    reject = rej;
  });
  const request = { promise, resolve, reject, signal, aborted: false };
  signal?.addEventListener("abort", () => {
    request.aborted = true;
    reject(Object.assign(new Error("aborted"), { status: "aborted" }));
  });
  return request;
}

// Behaves like <dialog>: Escape/backdrop/close() all end in a "close" event,
// which main.js routes to controller.handleDialogClosed().
function fakeDialog() {
  const listeners = [];
  return {
    open: false,
    closes: 0,
    showModal() {
      this.open = true;
    },
    close() {
      if (!this.open) {
        return;
      }
      this.open = false;
      this.closes += 1;
      for (const listener of listeners) {
        listener();
      }
    },
    addEventListener(type, listener) {
      if (type === "close") {
        listeners.push(listener);
      }
    },
  };
}

function setup({ persistFails = false, background = false } = {}) {
  const dialog = fakeDialog();
  const elements = {
    audioImportDialog: dialog,
    youtubeUrlInput: element(),
    youtubeUrlError: element(),
    audioUploadInput: element(),
    audioDropzoneText: element(),
    audioImportProgress: element(),
    audioImportError: element(),
    audioImportSuccess: element(),
    audioImportProgressBar: element(),
    audioImportStatus: element(),
    audioImportGenerate: element(),
    audioImportYoutubeTab: element(),
    audioImportFileTab: element(),
    youtubeImportPanel: element(),
    audioDropzone: element(),
    audioImportDemucsToggle: element(),
  };
  const state = {};
  const loaded = [];
  const watches = [];
  const prepares = [];
  const starts = [];
  const statuses = [];
  const results = new Map();
  const cancels = [];
  const handles = new Map();
  const timers = new Set();
  const locks = new Set();
  const api = {
    prepareAudioImport: (input, { signal }) => {
      const request = ownedRequest(signal);
      prepares.push(request);
      return request.promise;
    },
    startAudioImport: (jobId, { signal, capability }) => {
      const request = ownedRequest(signal);
      request.jobId = jobId;
      request.capability = capability;
      request.handlePersisted = handles.has(jobId); // ordering invariant
      starts.push(request);
      return request.promise;
    },
    getAudioImportStatus: (jobId, { signal, capability }) => {
      const request = ownedRequest(signal);
      request.jobId = jobId;
      request.capability = capability;
      statuses.push(request);
      return request.promise;
    },
    watchAudioImportJob: (jobId, onUpdate, onError, onComplete, options = {}) => {
      const watch = { jobId, onUpdate, onError, onComplete, stopped: false, capability: options.capability };
      watches.push(watch);
      return () => {
        watch.stopped = true;
      };
    },
    getAudioImportResult: (jobId, { signal, capability }) => {
      const request = ownedRequest(signal);
      request.capability = capability;
      results.set(jobId, request);
      return request.promise;
    },
    cancelImportDurably: async (jobId, options = {}) => {
      cancels.push({ jobId, capability: options.capability });
      handles.delete(jobId);
      return true;
    },
    persistImportHandle: (handle) => {
      if (persistFails) {
        throw new Error("QuotaExceededError");
      }
      handles.set(handle.jobId, { ...handle });
    },
    readImportHandle: (jobId) => handles.get(jobId) ?? null,
    holdImportLock: (jobId) => {
      locks.add(jobId);
      return () => locks.delete(jobId);
    },
    forgetImportHandle: (jobId) => handles.delete(jobId),
    setInterval: () => {
      const id = Symbol("timer");
      timers.add(id);
      return id;
    },
    clearInterval: (id) => timers.delete(id),
  };
  const notices = [];
  const pill = [];
  const ui = createAudioImportUI({
    state,
    elements,
    api,
    loadAudioImportResult: (result) => loaded.push(result.jobId),
    ...(background ? { notify: (notice) => notices.push(notice), onBackground: (status) => pill.push(status) } : {}),
  });
  dialog.addEventListener("close", () => ui.handleDialogClosed()); // as wired in main.js
  const begin = () => {
    if (!dialog.open) {
      ui.openAudioImportDialog();
    }
    elements.youtubeUrlInput.value = "https://www.youtube.com/watch?v=abc123";
    return ui.generateAudioImport();
  };
  return {
    ui,
    elements,
    state,
    loaded,
    watches,
    prepares,
    starts,
    statuses,
    results,
    cancels,
    handles,
    timers,
    locks,
    dialog,
    begin,
    notices,
    pill,
  };
}

const flush = async () => {
  for (let i = 0; i < 4; i += 1) {
    await new Promise((resolve) => setImmediate(resolve));
  }
};

async function startedImport(t, jobId) {
  const running = t.begin();
  const startsBefore = t.starts.length;
  t.prepares.at(-1).resolve({ jobId, capability: `cap-${jobId}`, status: "prepared", expiresAt: "x" });
  await flush();
  assert.equal(t.starts.length, startsBefore + 1, "exactly one start per prepared job");
  assert.equal(t.starts.at(-1).handlePersisted, true, "start only after the handle was persisted");
  assert.equal(t.starts.at(-1).capability, `cap-${jobId}`, "in-memory capability used");
  assert.equal(t.locks.has(jobId), true, "the page owns the import while it runs");
  t.starts.at(-1).resolve({ jobId, status: "queued" });
  await running;
  assert.equal(t.watches.at(-1).capability, `cap-${jobId}`);
  return t.watches.at(-1);
}

// --- SOL-C08: seven close/new cycles with a hung prepare ---------------------
{
  const t = setup();
  for (let cycle = 0; cycle < 7; cycle += 1) {
    const running = t.begin();
    await flush();
    t.dialog.close(); // Escape/backdrop
    await running;
  }
  assert.equal(t.prepares.length, 7);
  assert.ok(t.prepares.every((request) => request.aborted), "every hung prepare was aborted on close");
  assert.equal(t.starts.length, 0, "nothing was started");
  assert.deepEqual(t.cancels, [], "no job id was ever known; reservations expire server-side");
  assert.equal(t.timers.size, 0);
  // The next import is unaffected.
  const watch = await startedImport(t, "fresh");
  assert.equal(watch.jobId, "fresh");
}

// --- New import replaces a hung one (abort, then proceed) --------------------
{
  const t = setup();
  t.begin();
  await flush();
  const replaced = t.prepares[0];
  const running = t.begin();
  assert.equal(replaced.aborted, true, "the replaced prepare is aborted");
  t.prepares[1].resolve({ jobId: "second", capability: "c2", status: "prepared" });
  await flush();
  assert.equal(t.starts.length, 1);
  assert.equal(t.starts[0].handlePersisted, true, "start only after the handle was persisted");
  t.starts[0].resolve({ jobId: "second", status: "queued" });
  await running;
  assert.equal(t.state.audioImportJobId, "second");
}

// --- Abort lost the race: response already delivered -> cancel reservation --
{
  const t = setup();
  const running = t.begin();
  const request = t.prepares[0];
  request.resolve({ jobId: "raced", capability: "cap-raced", status: "prepared" });
  t.dialog.close(); // closed before the continuation ran
  await running;
  await flush();
  assert.deepEqual(t.cancels, [{ jobId: "raced", capability: "cap-raced" }], "cancelled with the in-memory capability");
  assert.equal(t.starts.length, 0, "never started");
  assert.equal(t.handles.size, 0);
}

// --- Storage refusal: no start, reservation cancelled, clear error ------------
{
  const t = setup({ persistFails: true });
  const running = t.begin();
  t.prepares[0].resolve({ jobId: "nostore", capability: "cap-ns", status: "prepared" });
  await running;
  await flush();
  assert.equal(t.starts.length, 0, "a job is never started without a persisted handle");
  assert.deepEqual(t.cancels, [{ jobId: "nostore", capability: "cap-ns" }]);
  assert.match(t.elements.audioImportError.textContent, /localStorage/);
  assert.equal(t.elements.audioImportGenerate.disabled, false, "retry possible");
}

// --- Handle is persisted before start ---------------------------------------
{
  const t = setup();
  const running = t.begin();
  t.prepares[0].resolve({ jobId: "ordered", capability: "cap-o", status: "prepared", expiresAt: "soon" });
  await flush();
  assert.equal(t.starts.length, 1);
  assert.equal(t.starts[0].handlePersisted, true, "start only after the handle was persisted");
  assert.deepEqual(t.handles.get("ordered"), { jobId: "ordered", capability: "cap-o", expiresAt: "soon", state: "prepared" });
  assert.equal(t.timers.size, 1, "handle kept alive while the import runs");
  t.starts[0].resolve({ jobId: "ordered", status: "queued" });
  await running;
  assert.equal(t.handles.get("ordered").state, "started");
}

// --- Hung start reply after acceptance: close aborts it and cancels the job ---
{
  const t = setup();
  const running = t.begin();
  t.prepares[0].resolve({ jobId: "held-start", capability: "cap-h", status: "prepared" });
  await flush();
  const start = t.starts[0];
  t.dialog.close();
  await running;
  await flush();
  assert.equal(start.aborted, true, "start transport aborted");
  assert.deepEqual(t.cancels, [{ jobId: "held-start", capability: "cap-h" }]);
  assert.equal(t.timers.size, 0);
  assert.equal(t.locks.size, 0, "ownership released once the cancellation was recorded");
}

// --- Uncertain start resolved by status, then the same job is retried --------
{
  const t = setup();
  const running = t.begin();
  t.prepares[0].resolve({ jobId: "uncertain", capability: "cap-u", status: "prepared" });
  await flush();
  const timeout = Object.assign(new Error("timeout"), { status: "timeout" });
  t.starts[0].reject(timeout);
  await flush();
  t.statuses[0].resolve({ jobId: "uncertain", status: "prepared" });
  await flush();
  assert.equal(t.starts.length, 2, "the same job id is started again");
  assert.equal(t.starts[1].jobId, "uncertain");
  t.starts[1].resolve({ jobId: "uncertain", status: "queued" });
  await running;
  assert.equal(t.watches.at(-1).jobId, "uncertain");
  assert.equal(t.prepares.length, 1, "never a second prepare for the same intent");
}

// --- Uncertain start that actually took effect is not started twice ----------
{
  const t = setup();
  const running = t.begin();
  t.prepares[0].resolve({ jobId: "took", capability: "cap-t", status: "prepared" });
  await flush();
  t.starts[0].reject(Object.assign(new Error("net"), { status: 502 }));
  await flush();
  t.statuses[0].resolve({ jobId: "took", status: "processing" });
  await running;
  assert.equal(t.starts.length, 1);
  assert.equal(t.watches.at(-1).jobId, "took");
}

// --- Start refused: expired (409) or busy (503) -> clear error and retry -----
for (const [status, pattern] of /** @type {[number, RegExp][]} */ ([
  [409, /истекло|отменено/],
  [503, /занят/],
])) {
  const t = setup();
  const running = t.begin();
  t.prepares[0].resolve({ jobId: `refused-${status}`, capability: "c", status: "prepared" });
  await flush();
  t.starts[0].reject(Object.assign(new Error("refused"), { status }));
  await running;
  await flush();
  assert.match(t.elements.audioImportError.textContent, pattern);
  assert.equal(t.elements.audioImportGenerate.disabled, false);
  assert.equal(t.timers.size, 0);
}

// --- Explicit Cancel before start: "request aborted", dialog stays open ------
{
  const t = setup();
  t.begin();
  await flush();
  await t.ui.cancelAudioImport();
  assert.equal(t.prepares[0].aborted, true);
  assert.equal(t.dialog.open, true);
  assert.match(t.elements.audioImportError.textContent, /Запрос прерван/);
  assert.equal(t.elements.audioImportGenerate.disabled, false);
}

// --- Explicit Cancel after start: requested, then actually stopped -----------
{
  const t = setup();
  const watch = await startedImport(t, "running");
  await t.ui.cancelAudioImport();
  assert.deepEqual(t.cancels, [{ jobId: "running", capability: "cap-running" }]);
  assert.match(t.elements.audioImportStatus.textContent, /Отмена запрошена/);
  assert.equal(watch.stopped, false, "keeps watching until processing stopped");
  watch.onUpdate({ status: "processing", cancelRequested: true, progress: 50 });
  assert.match(t.elements.audioImportStatus.textContent, /ожидаем остановки/);
  await watch.onComplete({ jobId: "running", status: "cancelled", attempts: 1 });
  assert.equal(t.elements.audioImportError.textContent, "Импорт отменён: обработка остановлена.");
  assert.equal(t.elements.audioImportGenerate.disabled, false);
  assert.equal(t.timers.size, 0);
  assert.equal(t.locks.size, 0);
}

// --- SOL-C08-F04: Cancel while the start reply is held (start was sent) -----
//     The job may already run: never claim it did not; report what status proves.
for (const [attempts, expected] of [
  [1, "Импорт отменён: обработка остановлена."],
  [0, "Запрос прерван. Задание не запускалось."],
]) {
  const t = setup();
  const running = t.begin();
  t.prepares[0].resolve({ jobId: "held", capability: "cap-held", status: "prepared" });
  await flush();
  const start = t.starts[0];
  assert.equal(start.aborted, false, "start sent, reply held");
  await t.ui.cancelAudioImport();
  await running;
  await flush();
  assert.equal(start.aborted, true, "stopped waiting for the uncertain reply");
  assert.deepEqual(t.cancels, [{ jobId: "held", capability: "cap-held" }]);
  assert.equal(t.elements.audioImportError.hidden, true, "no premature verdict");
  assert.doesNotMatch(t.elements.audioImportError.textContent, /не запускалось/);
  assert.match(t.elements.audioImportStatus.textContent, /Отмена запрошена/);
  assert.equal(t.starts.length, 1, "no start retry after Cancel");
  assert.equal(t.statuses.length, 0, "the start loop stopped; the watch takes over");
  const watch = t.watches.at(-1);
  assert.equal(watch.jobId, "held");
  assert.equal(watch.capability, "cap-held", "status stays authorized after the handle is forgotten");
  if (attempts) {
    watch.onUpdate({ status: "processing", cancelRequested: true, attempts, progress: 30 });
    assert.match(t.elements.audioImportStatus.textContent, /ожидаем остановки/);
  }
  await watch.onComplete({ jobId: "held", status: "cancelled", attempts });
  assert.equal(t.elements.audioImportError.textContent, expected);
  assert.equal(t.locks.size, 0);
  assert.equal(t.timers.size, 0);
}

// --- Escape/backdrop then a newer document: old import never applies --------
{
  const t = setup();
  const watch = await startedImport(t, "escaped");
  t.dialog.close();
  await flush();
  assert.equal(watch.stopped, true);
  assert.deepEqual(t.cancels, [{ jobId: "escaped", capability: "cap-escaped" }]);
  t.ui.invalidateForNewDocument();
  await watch.onComplete({ jobId: "escaped", status: "completed" });
  await flush();
  assert.equal(t.results.size, 0);
  assert.deepEqual(t.loaded, []);
}

// --- Late result after reset never loads into the newer import ---------------
{
  const t = setup();
  const oldWatch = await startedImport(t, "old-job");
  oldWatch.onComplete({ jobId: "old-job", status: "completed" });
  await flush();
  const oldResult = t.results.get("old-job");
  const newWatch = await startedImport(t, "new-job");
  assert.equal(oldResult.aborted, true, "old result request aborted");
  assert.deepEqual(t.loaded, []);
  newWatch.onComplete({ jobId: "new-job", status: "completed" });
  await flush();
  t.results.get("new-job").resolve({ jobId: "new-job", timelineTrack: {} });
  await flush();
  assert.deepEqual(t.loaded, ["new-job"]);
  assert.equal(t.handles.has("new-job"), false, "handle forgotten after a successful load");
  assert.equal(t.dialog.open, false);
}

// --- Failure/interrupt terminal states offer a retry -------------------------
for (const [terminal, expected] of /** @type {[{status: string, error?: string}, string][]} */ ([
  [{ status: "failed", error: "No usable notes were detected." }, "В записи не нашлось нот. Возможно, она слишком тихая или в ней нет фортепиано."],
  [{ status: "interrupted" }, "Обработка прервалась на сервере. Попробуйте снова."],
])) {
  const t = setup();
  const watch = await startedImport(t, "job-x");
  await watch.onComplete({ jobId: "job-x", ...terminal });
  assert.equal(t.elements.audioImportError.textContent, expected);
  assert.equal(t.elements.audioImportGenerate.disabled, false);
  assert.equal(t.handles.has("job-x"), false);
  t.dialog.close();
  await flush();
  assert.deepEqual(t.cancels, [], `a ${terminal.status} job is not cancelled again`);
}

console.log("Audio import UI tests passed.");

// --- Background ("Свернуть"): the import outlives the dialog and a newer
// document, and its result is offered — never swapped in on its own ----------
{
  const t = setup({ background: true });
  const watch = await startedImport(t, "bg");
  t.ui.minimizeAudioImport();
  await flush();
  assert.equal(t.dialog.open, false);
  assert.equal(watch.stopped, false, "still watched after the dialog closed");
  assert.deepEqual(t.cancels, [], "minimizing never cancels");
  assert.ok(t.pill.at(-1), "the header pill is shown");
  t.ui.invalidateForNewDocument();
  assert.equal(watch.stopped, false, "a newer document does not abandon a background import");
  watch.onUpdate({ status: "processing", stage: "transcribing_melody", progress: 40 });
  assert.equal(t.pill.at(-1).text, "Распознаём ноты");
  watch.onComplete({ jobId: "bg", status: "completed" });
  await flush();
  t.results.get("bg").resolve({ jobId: "bg", timelineTrack: {} });
  await flush();
  assert.deepEqual(t.loaded, [], "not applied without the user");
  assert.equal(t.notices.at(-1).type, "ready");
  assert.equal(t.pill.at(-1), null, "pill hidden once the result is offered");
  t.notices.at(-1).open();
  assert.deepEqual(t.loaded, ["bg"]);
}

// --- Background failure is reported as a notice, not a hidden dialog error --
{
  const t = setup({ background: true });
  const watch = await startedImport(t, "bg-fail");
  t.ui.minimizeAudioImport();
  await watch.onComplete({ jobId: "bg-fail", status: "failed", error: "The audio is too long. Please use a file shorter than 10 minutes." });
  assert.equal(t.notices.at(-1).type, "error");
  assert.match(t.notices.at(-1).message, /длиннее 10 минут/);
  assert.equal(t.ui.isMinimized(), false);
}

console.log("Audio import background tests passed.");
