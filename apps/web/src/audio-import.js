import { authFetch } from "./auth-client.js";

export const AUDIO_IMPORT_STAGES = {
  queued: "Ожидание ввода",
  downloading_audio: "Загрузка аудио",
  validating_audio: "Подготовка аудио",
  converting_audio: "Подготовка аудио",
  separating_stems: "Разделение дорожек",
  detecting_tempo: "Определение темпа",
  transcribing_melody: "Транскрипция мелодии",
  detecting_chords: "Распознавание аккордов",
  cleaning_midi: "Очистка MIDI",
  building_timeline_track: "Сборка таймлайна",
  completed: "Готово",
  failed: "Ошибка",
};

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
    if (host === "youtu.be") {
      return url.pathname.replace("/", "").length > 0;
    }
    return Boolean(url.searchParams.get("v") || url.pathname.startsWith("/shorts/"));
  } catch {
    return false;
  }
}

export function validateAudioImportInput({ url, file }) {
  if (url && file) {
    return "Выберите что-то одно: ссылку YouTube или аудиофайл.";
  }
  if (!url && !file) {
    return "Вставьте ссылку YouTube или загрузите аудиофайл.";
  }
  if (url && !isValidYouTubeUrl(url)) {
    return "Вставьте корректную ссылку YouTube.";
  }
  if (file && !isSupportedAudioFile(file.name)) {
    return "Этот формат файла не поддерживается.";
  }
  return "";
}

export function isSupportedAudioFile(name) {
  return /\.(mp3|wav|flac|m4a)$/i.test(name || "");
}

export async function createAudioImportJob({ url, file, runDemucs = false }) {
  const error = validateAudioImportInput({ url, file });
  if (error) {
    throw new Error(error);
  }
  const response = file
    ? await createFileImportJob(file, runDemucs)
    : await authFetch("/api/audio-import/jobs", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ sourceType: "youtube", url, runDemucs }),
      });
  return readApiJson(response);
}

export async function createFileImportJob(file, runDemucs = false) {
  const body = new FormData();
  body.append("sourceType", "file");
  body.append("file", file);
  body.append("runDemucs", String(runDemucs));
  return authFetch("/api/audio-import/jobs", {
    method: "POST",
    body,
  });
}

export async function getAudioImportStatus(jobId) {
  return readApiJson(await fetch(`/api/audio-import/jobs/${encodeURIComponent(jobId)}`));
}

/**
 * Subscribe to real-time job progress via WebSocket.
 * Falls back to polling if WebSocket is unavailable.
 *
 * @param {string} jobId
 * @param {(status: object) => void} onUpdate  — called with status payload
 * @param {(error: string) => void} onError    — called on connection failure
 * @param {() => void} onComplete             — called on completed/failed/cancelled
 * @returns {() => void} unsubscribe function
 */
export function watchAudioImportJob(jobId, onUpdate, onError, onComplete) {
  const protocol = location.protocol === "https:" ? "wss:" : "ws:";
  const wsUrl = `${protocol}//${location.host}/api/ws/jobs/${encodeURIComponent(jobId)}`;
  let ws = null;
  let pollTimer = null;
  let stopped = false;

  function cleanup() {
    stopped = true;
    if (ws) {
      ws.close();
      ws = null;
    }
    if (pollTimer) {
      clearInterval(pollTimer);
      pollTimer = null;
    }
  }

  function startPolling() {
    pollTimer = setInterval(async () => {
      if (stopped) return;
      try {
        const status = await getAudioImportStatus(jobId);
        if (stopped) return;
        onUpdate(status);
        if (status.status === "completed" || status.status === "failed" || status.status === "cancelled") {
          cleanup();
          onComplete();
        }
      } catch (err) {
        if (!stopped) onError(err.message || "Ошибка опроса.");
        cleanup();
      }
    }, 1200);
  }

  try {
    ws = new WebSocket(wsUrl);
    ws.onopen = () => {
      // WebSocket connected — polling not needed
      if (pollTimer) {
        clearInterval(pollTimer);
        pollTimer = null;
      }
    };
    ws.onmessage = (event) => {
      if (stopped) return;
      try {
        const status = JSON.parse(event.data);
        onUpdate(status);
        if (status.status === "completed" || status.status === "failed" || status.status === "cancelled") {
          cleanup();
          onComplete();
        }
      } catch {
        // Ignore malformed messages
      }
    };
    ws.onerror = () => {
      // WebSocket failed — fall back to polling
      if (!stopped && !pollTimer) {
        startPolling();
      }
    };
    ws.onclose = () => {
      ws = null;
    };
  } catch {
    // WebSocket constructor failed — polling
    if (!stopped) startPolling();
  }

  // Safety: if WS doesn't connect within 2s, start polling
  setTimeout(() => {
    if (!stopped && ws && ws.readyState !== WebSocket.OPEN && !pollTimer) {
      startPolling();
    }
  }, 2000);

  return cleanup;
}

export async function getAudioImportResult(jobId) {
  return readApiJson(await fetch(`/api/audio-import/jobs/${encodeURIComponent(jobId)}/result`));
}

export async function cancelAudioImportJob(jobId) {
  return readApiJson(await fetch(`/api/audio-import/jobs/${encodeURIComponent(jobId)}`, { method: "DELETE" }));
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
    confidence: note.confidence ?? confidenceFromVelocity(note.velocity),
    hand: note.hand,
    source: "audio_import",
  })).filter((note) => Number.isFinite(note.pitch));
  const noteEndBeat = Math.max(0, ...notes.map((note) => note.startBeat + note.durationBeats));
  const sourceDurationBeats = durationFromAnalysis(track.analysis, tempo);
  const durationBeats = Math.max(noteEndBeat, sourceDurationBeats);
  return {
    title: track.name || "Generated MIDI",
    sourceType: "audio_import",
    format: "timeline-track",
    ticksPerBeat: 480,
    durationBeats,
    timeSignature: { numerator: 4, denominator: 4 },
    tempoEvents: [{ beat: 0, bpm: tempo }],
    notes,
    tracks: [
      {
        id: track.id || "audio-import-track",
        name: track.name || "Generated MIDI",
        role: "audio_import",
        notes,
      },
    ],
    notes,
    analysis: track.analysis ?? {},
  };
}

async function readApiJson(response) {
  let payload = null;
  try {
    payload = await response.json();
  } catch {
    throw new Error(`API аудио-импорта: HTTP ${response.status}`);
  }
  if (!response.ok) {
    if (response.status === 429) {
      throw new Error("Слишком много запросов. Подождите и попробуйте снова.");
    }
    throw new Error(payload?.detail ?? payload?.error ?? `API аудио-импорта: HTTP ${response.status}`);
  }
  return payload;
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

function confidenceFromVelocity(value) {
  const velocity = clampMidiVelocity(value);
  return Math.max(0.35, Math.min(0.9, velocity / 127));
}
