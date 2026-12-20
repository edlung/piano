import { getToken } from "./auth-client.js";

export const AUDIO_IMPORT_STAGES = {
  receiving: "Загружаем запись на сервер",
  prepared: "Запись принята, запускаем",
  queued: "В очереди",
  downloading_audio: "Скачиваем звук",
  validating_audio: "Готовим запись",
  converting_audio: "Готовим запись",
  separating_stems: "Отделяем фортепиано от других инструментов",
  detecting_tempo: "Определяем темп",
  transcribing_melody: "Распознаём ноты",
  detecting_chords: "Распознаём аккорды",
  cleaning_midi: "Приводим ноты в порядок",
  building_timeline_track: "Собираем ноты",
  completed: "Готово",
  failed: "Ошибка",
};

/**
 * Server messages are written for logs, in English.  The person in front of
 * the dialog gets the same fact in plain Russian and, where there is one, what
 * to do about it.
 */
/** @type {[RegExp, string][]} */
const IMPORT_ERROR_TEXT = [
  [/too long\. Please use a file shorter/i, "Запись длиннее 10 минут. Выберите в «Только часть записи» отрывок покороче."],
  [/model took too long/i, "Модель распознавала слишком долго. Выберите в «Только часть записи» отрывок покороче."],
  [/model failed on this recording/i, "Модель не смогла обработать эту запись. Попробуйте другую модель."],
  [/model is not installed/i, "Эта модель не установлена на сервере. Выберите другую модель."],
  [/clip/i, "Не получилось вырезать отрывок. Проверьте время начала и конца."],
  [/Could not download audio from this YouTube/i, "Не удалось скачать звук по этой ссылке. Проверьте, что видео открывается без входа в аккаунт."],
  [/Downloading audio from YouTube took too long/i, "YouTube отвечает слишком долго. Попробуйте ещё раз или загрузите аудиофайл."],
  [/Invalid YouTube URL/i, "Это не похоже на ссылку на видео YouTube."],
  [/yt-dlp is not installed/i, "На сервере не установлен загрузчик YouTube. Загрузите аудиофайл."],
  [/ffmpeg is required/i, "На сервере не установлен ffmpeg — запись не подготовить."],
  [/file is too large/i, "Файл слишком большой."],
  [/file is empty/i, "Файл пустой."],
  [/format is not supported/i, "Этот формат не поддерживается. Подойдут MP3, WAV, FLAC и M4A."],
  [/Could not prepare this audio/i, "Не удалось прочитать этот аудиофайл."],
  [/Preparing the audio took too long/i, "Подготовка записи заняла слишком много времени."],
  [/No (musical events|usable notes) were detected/i, "В записи не нашлось нот. Возможно, она слишком тихая или в ней нет фортепиано."],
  [/Transcription failed/i, "Распознавание не удалось. Попробуйте альтернативную модель."],
  [/(time limit|took too long|longer than)/i, "Обработка заняла слишком много времени. Выберите отрывок покороче."],
  [/Server is busy|Too many imports/i, "Сервер занят другими записями. Попробуйте через минуту."],
  [/expired|cancelled or expired/i, "Задание устарело. Запустите импорт заново."],
];

export function friendlyImportError(message) {
  const text = String(message ?? "").trim();
  if (!text) {
    return "Что-то пошло не так. Попробуйте ещё раз.";
  }
  if (/[а-яё]/i.test(text)) {
    return text;
  }
  for (const [pattern, friendly] of IMPORT_ERROR_TEXT) {
    if (pattern.test(text)) {
      return friendly;
    }
  }
  return `Не получилось: ${text}`;
}

/** Parse "1:23", "83" or "1:02:03" into seconds; null when empty or invalid. */
export function parseClipTime(value) {
  const text = String(value ?? "").trim();
  if (!text) {
    return null;
  }
  if (!/^\d+(:\d{1,2}){0,2}$/.test(text)) {
    return Number.NaN;
  }
  return text.split(":").reduce((total, part) => total * 60 + Number(part), 0);
}

/**
 * Validate an optional clip.  Returns {start, end} in seconds (either may be
 * null) or {error}.
 */
export function clipRange(startText, endText) {
  const start = parseClipTime(startText);
  const end = parseClipTime(endText);
  if (Number.isNaN(start) || Number.isNaN(end)) {
    return { error: "Время пишите как м:сс, например 1:05." };
  }
  if (start !== null && end !== null && end <= start) {
    return { error: "Конец отрывка должен быть позже начала." };
  }
  if (start !== null && end !== null && end - start < 3) {
    return { error: "Отрывок слишком короткий — нужно хотя бы 3 секунды." };
  }
  return { start: start || null, end };
}

// Recovery handles of imports this browser prepared/started:
// { jobId, capability?, expiresAt?, state: "prepared"|"started"|"cancel_pending", aliveAt }.
// The handle is persisted *before* a job is started, so a lost start
// response, a closed dialog or a reload can still cancel the job.
const HANDLE_KEY_PREFIX = "piano_audio_import_handle:";
const LEGACY_CAPABILITY_KEY_PREFIX = "piano_audio_import_capability:";
// A handle whose page has not refreshed it for this long is orphaned.
export const HANDLE_STALE_MS = 20000;

function storage() {
  return globalThis.localStorage;
}

export function readImportHandle(jobId) {
  try {
    const raw = storage().getItem(HANDLE_KEY_PREFIX + jobId);
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

/**
 * Persist (or update) a recovery handle and verify it was written.
 * Throws when the browser refuses to store it — the caller must then not
 * start the job.
 */
export function persistImportHandle(handle) {
  const now = Date.now();
  const createdAt = handle.createdAt ?? readImportHandle(handle.jobId)?.createdAt ?? now;
  const value = JSON.stringify({ ...handle, createdAt, aliveAt: now });
  storage().setItem(HANDLE_KEY_PREFIX + handle.jobId, value);
  if (storage().getItem(HANDLE_KEY_PREFIX + handle.jobId) !== value) {
    throw new Error("handle not persisted");
  }
}

export function forgetImportHandle(jobId) {
  try {
    storage().removeItem(HANDLE_KEY_PREFIX + jobId);
    storage().removeItem(LEGACY_CAPABILITY_KEY_PREFIX + jobId);
  } catch {
    // nothing to clean up
  }
}

function listImportHandles() {
  const handles = [];
  try {
    for (let index = 0; index < storage().length; index += 1) {
      const key = storage().key(index);
      if (key?.startsWith(HANDLE_KEY_PREFIX)) {
        const handle = readImportHandle(key.slice(HANDLE_KEY_PREFIX.length));
        if (handle?.jobId) {
          handles.push(handle);
        }
      }
    }
  } catch {
    // storage unavailable: nothing to recover
  }
  return handles;
}

function getJobCapability(jobId) {
  const handle = readImportHandle(jobId);
  if (handle?.capability) {
    return handle.capability;
  }
  try {
    return storage().getItem(LEGACY_CAPABILITY_KEY_PREFIX + jobId) ?? null;
  } catch {
    return null;
  }
}

/**
 * Headers that prove access to one job: the guest capability for this job
 * and/or the account token (D5).
 *
 * @param {string} jobId
 * @param {string|null} [capability]
 * @returns {Record<string, string>}
 */
export function jobAuthHeaders(jobId, capability = null) {
  /** @type {Record<string, string>} */
  const headers = {};
  const cap = capability ?? getJobCapability(jobId);
  if (cap) {
    headers["X-Job-Capability"] = cap;
  }
  const token = getToken();
  if (token) {
    headers["Authorization"] = `Bearer ${token}`;
  }
  return headers;
}

/**
 * True for a page that shows one video.  A channel, a playlist or search
 * results would make the server fetch a whole list; it applies the same rule
 * in validate_youtube_url.
 *
 * @param {string} value
 */
export function isValidYouTubeUrl(value) {
  try {
    const url = new URL(value.trim());
    const host = url.hostname.toLowerCase();
    const allowed = ["youtube.com", "www.youtube.com", "m.youtube.com", "music.youtube.com", "youtu.be"];
    if (!["http:", "https:"].includes(url.protocol) || !allowed.includes(host)) {
      return false;
    }
    if (url.username || url.password) {
      return false;
    }
    const path = url.pathname.replace(/^\/+|\/+$/g, "");
    let video = path.match(/^(?:shorts|live|embed)\/(.*)$/)?.[1] ?? "";
    if (host === "youtu.be") {
      video = path;
    } else if (path === "watch") {
      video = url.searchParams.get("v") ?? "";
    }
    return /^[\w-]+$/.test(video) && !["videoseries", "live_stream"].includes(video);
  } catch {
    return false;
  }
}

/** What the form says about a link to many videos. */
export const YOUTUBE_LIST_TEXT = "Это ссылка на канал или список. Откройте одно видео и вставьте его адрес.";

/** @param {string} value a link that isValidYouTubeUrl refused */
function isYouTubeList(value) {
  return /^https?:\/\/(?:www\.|m\.|music\.)?youtube\.com\/(?:@|channel\/|c\/|user\/|playlist\b|results\b|feed\/|embed\/videoseries\b)/i
    .test(value.trim());
}

export function validateAudioImportInput({ url, file }) {
  if (url && file) {
    return "Выберите что-то одно: ссылку YouTube или аудиофайл.";
  }
  if (!url && !file) {
    return "Вставьте ссылку YouTube или загрузите аудиофайл.";
  }
  if (url && !isValidYouTubeUrl(url)) {
    return isYouTubeList(url) ? YOUTUBE_LIST_TEXT : "Вставьте корректную ссылку YouTube.";
  }
  if (file && !isSupportedAudioFile(file.name)) {
    return "Этот формат файла не поддерживается.";
  }
  return "";
}

export function isSupportedAudioFile(name) {
  return /\.(mp3|wav|flac|m4a)$/i.test(name || "");
}

// Deadlines for individual requests.  Status polls are short so a hung
// request cannot stall recovery; create uploads may take long, cancellation
// requests must finish even after the dialog is gone.
export const STATUS_REQUEST_TIMEOUT_MS = 4000;
export const RESULT_REQUEST_TIMEOUT_MS = 30000;
export const CANCEL_REQUEST_TIMEOUT_MS = 10000;
export const START_REQUEST_TIMEOUT_MS = 15000;
// Prepare: fixed allowance plus upload time at a conservative minimum rate.
export const PREPARE_BASE_TIMEOUT_MS = 20000;
export const PREPARE_MIN_UPLOAD_BYTES_PER_SECOND = 256 * 1024;

/** Finite deadline for a prepare request carrying *bytes* of upload. */
export function prepareTimeoutMs(bytes = 0) {
  return PREPARE_BASE_TIMEOUT_MS + Math.ceil((bytes / PREPARE_MIN_UPLOAD_BYTES_PER_SECOND) * 1000);
}

/**
 * fetch + JSON with an optional caller signal and a deadline.
 *
 * The deadline covers headers *and* body.  Errors carry ``status``: the HTTP
 * status, ``"timeout"`` for a missed deadline (transient) or ``"aborted"``
 * when the caller aborted.
 */
/**
 * @param {string} url
 * @param {RequestInit} [init]
 * @param {{signal?: AbortSignal|null, timeoutMs?: number}} [options]
 */
async function requestJson(url, init = {}, { signal, timeoutMs } = {}) {
  const controller = new AbortController();
  let timedOut = false;
  const onAbort = () => controller.abort();
  if (signal) {
    if (signal.aborted) {
      controller.abort();
    } else {
      signal.addEventListener("abort", onAbort, { once: true });
    }
  }
  const timer = timeoutMs
    ? setTimeout(() => {
        timedOut = true;
        controller.abort();
      }, timeoutMs)
    : null;
  try {
    const response = await fetch(url, { ...init, signal: controller.signal });
    return await readApiJson(response);
  } catch (err) {
    if (timedOut) {
      throw apiError("Сервер не ответил вовремя.", "timeout");
    }
    if (controller.signal.aborted) {
      throw apiError("Запрос отменён.", "aborted");
    }
    throw err;
  } finally {
    if (timer !== null) {
      clearTimeout(timer);
    }
    signal?.removeEventListener?.("abort", onAbort);
  }
}

function clipSeconds(start,end) {
  return end==null?600:Math.max(1,Math.min(600,Math.ceil(end-(start||0))));
}

export function estimateImport({file,runDemucs,clipStart,clipEnd},signal) {
  const body={sourceType:file?"file":"youtube",size:file?.size??0,runDemucs:!!runDemucs,seconds:clipSeconds(clipStart,clipEnd)};
  if(body.size>100*1024*1024)throw Error("Файл больше 100 МиБ. Выберите меньший файл или откройте MIDI.");
  return requestJson("/api/audio-import/estimate",{method:"POST",headers:{"Content-Type":"application/json"},
    body:JSON.stringify(body),cache:"no-store"},{signal,timeoutMs:8000});
}

export function estimateMessage(budget) {
  if(!budget || budget.unknown || typeof budget.ready!=="boolean")
    return "Не удалось проверить место. Повторите позже или откройте MIDI.";
  const copy=Number.isFinite(budget.snapshotMiB)?" Минимум для следующей копии · "+budget.snapshotMiB+" МиБ.":"";
  const left=Number.isFinite(budget.afterImportMiB)?" С учётом резерва останется "+budget.afterImportMiB+" МиБ.":"";
  if(budget.ready)return "Места хватает · нужно около "+budget.requiredMiB+" МиБ на "+budget.duration+" с."+copy+left;
  const advice=budget.shorterSeconds?"Выберите отрывок до "+budget.shorterSeconds+" с.":
    "Сокращение отрывка на сервере не поможет. Выберите меньший файл.";
  return "Не хватает "+budget.missingMiB+" МиБ. "+advice+" Можно открыть MIDI или отложить импорт."+copy;
}

/**
 * Prepare an import: the server stages the source and returns an expiring,
 * non-executing reservation ``{jobId, capability?, expiresAt, status:
 * "prepared"}``.  Owned by *signal* and bounded by a size-dependent deadline
 * covering upload, headers and body.  Nothing runs until
 * :func:`startAudioImport`; an abandoned or lost prepare costs only a
 * reservation that the server expires.
 */
/**
 * @param {{url?: string, file?: File|null, runDemucs?: boolean, backend?: string, astraConsent?:boolean, linkRights?:boolean,
 *   clipStart?: number|null, clipEnd?: number|null}} input
 * @param {{signal?: AbortSignal|null}} [options]
 */
export async function prepareAudioImport(
  { url, file, runDemucs = false, backend = "piano_transcription", clipStart = null, clipEnd = null,astraConsent=false,linkRights=false },
  { signal } = {},
) {
  const error = validateAudioImportInput({ url, file });
  if (error) {
    throw new Error(error);
  }
  const seconds=clipSeconds(clipStart,clipEnd);
  /** @type {Record<string,string>} */
  const headers={"X-Piano-Seconds":String(seconds),"X-Piano-Stems":runDemucs?"1":"0"};
  if(backend.startsWith("astra-")) {
    if(!astraConsent||(!file&&!linkRights))throw new Error("Подтвердите права и передачу данных для Astra.");
    const token=getToken();
    if(!token)throw new Error("Для Astra войдите в свою учётную запись.");
    headers.Authorization="Bearer "+token;
    headers["X-Piano-Astra"]=backend.startsWith("astra-studio-")?"charts-notes-v1":"charts-v1";
    if(!file)headers["X-Piano-Link-Rights"]="confirmed";
  }
  try {
    const budget=await estimateImport({file,runDemucs,clipStart,clipEnd},signal);
    if(!budget?.ready)throw new Error(estimateMessage(budget));
    return file
      ? await requestJson(
          "/api/audio-import/jobs",
          { method: "POST", headers, body: fileImportBody(file, runDemucs, backend, { clipStart, clipEnd }) },
          { signal, timeoutMs: prepareTimeoutMs(file.size ?? 0) },
        )
      : await requestJson(
          "/api/audio-import/jobs",
          {
            method: "POST",
            headers: { ...headers,"Content-Type": "application/json" },
            body: JSON.stringify({ sourceType: "youtube", url, runDemucs, backend, ...clipFields({ clipStart, clipEnd }) }),
          },
          { signal, timeoutMs: prepareTimeoutMs(0) },
        );
  } catch (err) {
    if (err instanceof TypeError && err.message === "Failed to fetch") {
      throw new Error("Сервер недоступен. Убедитесь, что бэкенд запущен на порту 4173.");
    }
    throw err;
  }
}

/**
 * Explicitly start a prepared import (idempotent for the same job).
 *
 * @param {string} jobId
 * @param {{signal?: AbortSignal|null, timeoutMs?: number, capability?: string|null}} [options]
 */
export async function startAudioImport(jobId, { signal, timeoutMs = START_REQUEST_TIMEOUT_MS, capability = null } = {}) {
  return requestJson(
    `/api/audio-import/jobs/${encodeURIComponent(jobId)}/start`,
    { method: "POST", headers: jobAuthHeaders(jobId, capability) },
    { signal, timeoutMs },
  );
}

function clipFields({ clipStart = null, clipEnd = null } = {}) {
  const fields = {};
  if (Number.isFinite(clipStart) && clipStart > 0) {
    fields.clipStart = clipStart;
  }
  if (Number.isFinite(clipEnd) && clipEnd > 0) {
    fields.clipEnd = clipEnd;
  }
  return fields;
}

function fileImportBody(file, runDemucs, backend, clip = {}) {
  const body = new FormData();
  body.append("sourceType", "file");
  body.append("file", file);
  body.append("runDemucs", String(runDemucs));
  body.append("backend", backend);
  for (const [name, value] of Object.entries(clipFields(clip))) {
    body.append(name, String(value));
  }
  return body;
}

/**
 * @param {string} jobId
 * @param {{signal?: AbortSignal|null, timeoutMs?: number, capability?: string|null}} [options]
 */
export async function getAudioImportStatus(
  jobId,
  { signal, timeoutMs = STATUS_REQUEST_TIMEOUT_MS, capability = null } = {},
) {
  return requestJson(
    `/api/audio-import/jobs/${encodeURIComponent(jobId)}`,
    { headers: jobAuthHeaders(jobId, capability) },
    { signal, timeoutMs },
  );
}

export const WATCH_POLL_INTERVAL_MS = 2000;
// Consecutive transient failures (network, 5xx, timeouts) tolerated before
// the watch gives up with a retryable error.
export const WATCH_MAX_TRANSIENT_FAILURES = 30;
const TERMINAL_STATUSES = new Set(["completed", "failed", "cancelled", "interrupted"]);
const PERMANENT_HTTP_STATUSES = new Set([401, 403, 404, 410]);

/**
 * Watch job progress: reliable polling plus optional WebSocket notifications.
 *
 * Polling is the source of correctness: one status request at a time, a new
 * one starting 2 s after the previous one started (immediately after a
 * request that took longer).  Each request has a 4 s deadline, so a hung
 * request is aborted and retried — when the server becomes reachable again
 * the watch recovers within one deadline plus one round trip.  The
 * WebSocket only delivers updates sooner; it authenticates with its first
 * message (no secrets in URLs) and its close never stops polling.
 *
 * Disposal (the returned function), a terminal status and a permanent error
 * abort the in-flight request, clear the timer and close the socket; results
 * that arrive afterwards are ignored.
 *
 * @param {string} jobId
 * @param {(status: object) => void} onUpdate
 * @param {(error: string) => void} onError
 * @param {(status: object) => void} onComplete
 * @param {{capability?: string|null}} [options] job capability held by the
 *   caller (defaults to the persisted handle's)
 * @returns {() => void} unsubscribe function
 */
export function watchAudioImportJob(jobId, onUpdate, onError, onComplete, { capability = null } = {}) {
  let ws = null;
  let timer = null;
  let inflight = null;
  let stopped = false;
  let transientFailures = 0;

  function cleanup() {
    stopped = true;
    if (timer !== null) {
      clearTimeout(timer);
      timer = null;
    }
    if (inflight) {
      inflight.abort();
      inflight = null;
    }
    if (ws) {
      ws.onopen = null;
      ws.onmessage = null;
      ws.onerror = null;
      ws.onclose = null;
      try {
        ws.close();
      } catch {
        // ignore close errors during teardown
      }
      ws = null;
    }
  }

  function handleStatus(status) {
    if (stopped || !status || !status.status) {
      return;
    }
    onUpdate(status);
    if (TERMINAL_STATUSES.has(status.status)) {
      cleanup();
      onComplete(status);
    }
  }

  function fail(message) {
    if (stopped) {
      return;
    }
    cleanup();
    onError(message);
  }

  function schedule(delayMs) {
    if (!stopped) {
      timer = setTimeout(pollOnce, delayMs);
    }
  }

  async function pollOnce() {
    timer = null;
    if (stopped || inflight) {
      return;
    }
    const controller = new AbortController();
    inflight = controller;
    const startedAt = Date.now();
    try {
      const status = await getAudioImportStatus(jobId, { signal: controller.signal, capability });
      if (stopped || inflight !== controller) {
        return;
      }
      transientFailures = 0;
      handleStatus(status);
    } catch (err) {
      if (stopped || inflight !== controller) {
        return;
      }
      if (PERMANENT_HTTP_STATUSES.has(err?.status)) {
        fail("Задание не найдено или доступ к нему запрещён. Запустите импорт заново.");
        return;
      }
      transientFailures += 1;
      if (transientFailures >= WATCH_MAX_TRANSIENT_FAILURES) {
        fail("Сервер не отвечает. Проверьте соединение и попробуйте снова.");
        return;
      }
    } finally {
      if (inflight === controller) {
        inflight = null;
      }
    }
    schedule(Math.max(0, WATCH_POLL_INTERVAL_MS - (Date.now() - startedAt)));
  }

  function connectWs() {
    const protocol = location.protocol === "https:" ? "wss:" : "ws:";
    ws = new WebSocket(`${protocol}//${location.host}/api/ws/jobs/${encodeURIComponent(jobId)}`);
    ws.onopen = () => {
      if (stopped || !ws) {
        return;
      }
      const auth = {};
      const cap = capability ?? getJobCapability(jobId);
      if (cap) {
        auth.capability = cap;
      }
      const token = getToken();
      if (token) {
        auth.token = token;
      }
      ws.send(JSON.stringify(auth));
    };
    ws.onmessage = (event) => {
      if (stopped) {
        return;
      }
      try {
        handleStatus(JSON.parse(event.data));
      } catch {
        // Ignore malformed messages; polling remains authoritative.
      }
    };
    // Polling keeps running; a failed or closed socket only loses the
    // faster notification path.
    ws.onerror = () => {};
    ws.onclose = () => {
      ws = null;
    };
  }

  pollOnce();
  try {
    connectWs();
  } catch {
    ws = null; // WebSocket unavailable — polling continues.
  }

  return cleanup;
}

/**
 * @param {string} jobId
 * @param {{signal?: AbortSignal|null, timeoutMs?: number, capability?: string|null}} [options]
 */
export async function getAudioImportResult(
  jobId,
  { signal, timeoutMs = RESULT_REQUEST_TIMEOUT_MS, capability = null } = {},
) {
  return requestJson(
    `/api/audio-import/jobs/${encodeURIComponent(jobId)}/result`,
    { headers: jobAuthHeaders(jobId, capability) },
    { signal, timeoutMs },
  );
}

/**
 * Request cancellation on the server.  Uses the persisted handle's
 * capability, or *capability* for a reservation whose handle could not be
 * stored.  Independent of any aborted prepare/start transport.
 */
export async function cancelAudioImportJob(jobId, { timeoutMs = CANCEL_REQUEST_TIMEOUT_MS, capability = null } = {}) {
  return requestJson(
    `/api/audio-import/jobs/${encodeURIComponent(jobId)}`,
    { method: "DELETE", headers: jobAuthHeaders(jobId, capability) },
    { timeoutMs },
  );
}

export const CANCEL_ATTEMPTS = 3;
export const CANCEL_RETRY_DELAYS_MS = [1000, 3000];

/**
 * Durable, bounded cancellation intent: the handle is marked
 * ``cancel_pending`` first, then up to CANCEL_ATTEMPTS requests are made.
 * A definitive answer (any 2xx, or 404/409: job gone/finished) forgets the
 * handle; otherwise it stays pending and is retried by the recovery passes
 * (this page's and any later page's).
 * Resolves to true when the server confirmed.
 */
/**
 * @param {string} jobId
 * @param {{capability?: string|null, cancel?: Function, sleep?: (ms: number) => Promise<void>}} [options]
 */
export async function cancelImportDurably(jobId, { capability = null, cancel = cancelAudioImportJob, sleep } = {}) {
  const wait = sleep ?? ((ms) => new Promise((resolve) => setTimeout(resolve, ms)));
  const handle = readImportHandle(jobId);
  if (handle) {
    try {
      persistImportHandle({ ...handle, state: "cancel_pending" });
    } catch {
      // keep going: the request itself is still attempted
    }
  }
  for (let attempt = 0; attempt < CANCEL_ATTEMPTS; attempt += 1) {
    try {
      await cancel(jobId, { capability });
      forgetImportHandle(jobId);
      return true;
    } catch (err) {
      if ([401, 403, 404, 409, 410].includes(err?.status)) {
        forgetImportHandle(jobId);
        return true;
      }
      if (attempt < CANCEL_ATTEMPTS - 1) {
        await wait(CANCEL_RETRY_DELAYS_MS[attempt] ?? 3000);
      }
    }
  }
  return false;
}

// A page owns its active import through a Web Lock (released by the browser
// when the page closes or crashes); other pages can see that it is alive.
const IMPORT_LOCK_PREFIX = "piano-audio-import:";
// Recovery cadence while any page of the app is open.
export const RECOVERY_INTERVAL_MS = 15000;
// Handles older than the guest capability lifetime cannot be acted on.
export const HANDLE_MAX_AGE_MS = 24 * 60 * 60 * 1000;

function webLocks() {
  return globalThis.navigator?.locks ?? null;
}

/**
 * Hold the import's liveness lock until the returned release function is
 * called (no-op where Web Locks are unavailable).
 */
export function holdImportLock(jobId) {
  const locks = webLocks();
  if (!locks) {
    return () => {};
  }
  let release = null;
  const released = new Promise((resolve) => {
    release = resolve;
  });
  locks.request(IMPORT_LOCK_PREFIX + jobId, () => released).catch(() => {});
  return () => release();
}

/** Job ids whose owning page is alive, or null when this cannot be known. */
export async function heldImportLocks() {
  const locks = webLocks();
  if (!locks?.query) {
    return null;
  }
  try {
    const { held = [], pending = [] } = await locks.query();
    return new Set(
      [...held, ...pending]
        .map((lock) => lock.name ?? "")
        .filter((name) => name.startsWith(IMPORT_LOCK_PREFIX))
        .map((name) => name.slice(IMPORT_LOCK_PREFIX.length)),
    );
  } catch {
    return null;
  }
}

/**
 * Recovery policy (documented in docs/AUDIO_IMPORT_API.md), applied at page
 * load and periodically while a page is open:
 *
 * * an explicit ``cancel_pending`` intent is always retried — it never
 *   counts as a live import;
 * * an import whose owning page is gone (no page holds its Web Lock; without
 *   Web Locks: not refreshed for HANDLE_STALE_MS) is cancelled — an
 *   unstarted reservation before it can run, a started job cooperatively;
 * * an import owned by a live page (this or another tab) is left alone;
 * * handles older than HANDLE_MAX_AGE_MS are dropped.
 *
 * Unload-time delivery is not relied upon.  Returns the job ids acted on.
 */
export async function recoverPersistedImports({
  now = Date.now(),
  cancel = cancelImportDurably,
  liveImports = heldImportLocks,
} = {}) {
  const live = await liveImports();
  const due = [];
  for (const handle of listImportHandles()) {
    if (now - (handle.createdAt ?? handle.aliveAt ?? 0) > HANDLE_MAX_AGE_MS) {
      forgetImportHandle(handle.jobId);
      continue;
    }
    const pageAlive = live ? live.has(handle.jobId) : now - (handle.aliveAt ?? 0) <= HANDLE_STALE_MS;
    if (handle.state === "cancel_pending" || !pageAlive) {
      due.push(handle);
    }
  }
  await Promise.all(due.map((handle) => cancel(handle.jobId).catch(() => false)));
  return due.map((handle) => handle.jobId);
}

/**
 * Run :func:`recoverPersistedImports` now and every RECOVERY_INTERVAL_MS
 * (one pass at a time).  Returns a stop function.
 *
 * @param {{intervalMs?: number, recover?: () => Promise<any>}} [options]
 *   `recover` defaults to recoverPersistedImports but accepts any zero-arg
 *   function returning a promise — tests substitute their own.
 */
export function startImportRecovery({ intervalMs = RECOVERY_INTERVAL_MS, recover = recoverPersistedImports } = {}) {
  let running = false;
  let stopped = false;
  const pass = async () => {
    if (running || stopped) {
      return;
    }
    running = true;
    try {
      await recover();
    } catch {
      // next pass retries
    } finally {
      running = false;
    }
  };
  pass();
  const timer = setInterval(pass, intervalMs);
  return () => {
    stopped = true;
    clearInterval(timer);
  };
}

export function audioImportStageLabel(stage) {
  return AUDIO_IMPORT_STAGES[stage] ?? titleCase(stage ?? "processing");
}

export function timelineTrackToSong(track) {
  const tempo = Number(track.analysis?.tempo) || 120;
  const notes = (track.notes ?? []).map((note, index) => ({
    id: note.id ?? `audio-import-${index + 1}`,
    pitch: note.pitch,
    startBeat: Number(note.start) || 0,
    durationBeats: Math.max(0.03125, Number(note.duration) || 0.125),
    velocity: clampMidiVelocity(note.velocity ?? 76),
    // D2: velocity and confidence are separate values — unknown confidence
    // stays unknown instead of being invented from how loud the note is.
    confidence: Number.isFinite(Number(note.confidence)) ? Number(note.confidence) : null,
    hand: note.hand,
    source: "audio_import",
  })).filter((note) => Number.isFinite(note.pitch));
  const noteEndBeat = Math.max(0, ...notes.map((note) => note.startBeat + note.durationBeats));
  const sourceDurationBeats = durationFromAnalysis(track.analysis, tempo);
  const meter=/^([1-9]|1[0-6])\/(2|4|8|16)$/.exec(track.analysis?.meter??"");
  const durationBeats = Math.max(noteEndBeat, sourceDurationBeats);
  return {
    title: track.name || "Generated MIDI",
    sourceType: "audio_import",
    format: "timeline-track",
    pedalEvents: track.analysis?.pedal ?? [],
    ticksPerBeat: 480,
    durationBeats,
    timeSignature: meter?{numerator:Number(meter[1]),denominator:Number(meter[2])}:{ numerator: 4, denominator: 4 },
    tempoEvents: track.analysis?.tempoEvents?.length ? track.analysis.tempoEvents : [{ beat: 0, bpm: tempo }],
    notes,
    tracks: [
      {
        id: track.id || "audio-import-track",
        name: track.name || "Generated MIDI",
        role: "audio_import",
        notes,
      },
    ],
    analysis: track.analysis ?? {},
  };
}

async function readApiJson(response) {
  let payload = null;
  try {
    payload = await response.json();
  } catch {
    throw apiError(`API аудио-импорта: HTTP ${response.status}`, response.status);
  }
  if (!response.ok) {
    let message = payload?.detail ?? payload?.error ?? `API аудио-импорта: HTTP ${response.status}`;
    if (response.status === 429) {
      message = "Слишком много запросов. Подождите и попробуйте снова.";
    } else if (response.status === 401) {
      message = "Доступ запрещён. Обновите страницу и попробуйте снова.";
    } else if (response.status === 503) {
      message = "Сервер занят другими заданиями. Попробуйте через минуту.";
    }
    throw apiError(message, response.status);
  }
  return payload;
}

/**
 * An Error carrying the HTTP status (or "timeout"/"aborted") it came from.
 *
 * @param {string} message
 * @param {number|string} status
 * @returns {Error & {status: number|string}}
 */
function apiError(message, status) {
  const error = /** @type {Error & {status: number|string}} */ (new Error(message));
  error.status = status;
  return error;
}

function titleCase(value) {
  return String(value).replace(/_/g, " ").replace(/\b\w/g, (letter) => letter.toUpperCase());
}

function durationFromAnalysis(analysis, tempo) {
  const explicitBeats = Number(analysis?.durationBeats);
  if (Number.isFinite(explicitBeats) && explicitBeats > 0) {
    return explicitBeats;
  }
  const seconds = Number(analysis?.duration);
  if (!Number.isFinite(seconds) || seconds <= 0) {
    return 0;
  }
  return seconds * tempo / 60;
}

function clampMidiVelocity(value) {
  return Math.max(1, Math.min(127, Math.round(Number(value) || 76)));
}
