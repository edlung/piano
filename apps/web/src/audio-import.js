export const AUDIO_IMPORT_STAGES = {
  queued: "Waiting for input",
  downloading_audio: "Downloading audio",
  validating_audio: "Preparing audio",
  converting_audio: "Preparing audio",
  separating_stems: "Separating stems",
  detecting_tempo: "Detecting tempo",
  transcribing_melody: "Transcribing melody",
  detecting_chords: "Recognizing chords",
  cleaning_midi: "Cleaning MIDI",
  building_timeline_track: "Adding MIDI to timeline",
  completed: "Done",
  failed: "Failed",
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
    return "Choose either a YouTube link or an audio file.";
  }
  if (!url && !file) {
    return "Paste a YouTube link or upload an audio file.";
  }
  if (url && !isValidYouTubeUrl(url)) {
    return "Paste a valid YouTube link.";
  }
  if (file && !isSupportedAudioFile(file.name)) {
    return "This file format is not supported.";
  }
  return "";
}

export function isSupportedAudioFile(name) {
  return /\.(mp3|wav|flac|m4a)$/i.test(name || "");
}

export async function createAudioImportJob({ url, file }) {
  const error = validateAudioImportInput({ url, file });
  if (error) {
    throw new Error(error);
  }
  const response = file
    ? await createFileImportJob(file)
    : await fetch("/api/audio-import/jobs", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ sourceType: "youtube", url }),
      });
  return readApiJson(response);
}

export async function createFileImportJob(file) {
  const body = new FormData();
  body.append("sourceType", "file");
  body.append("file", file);
  return fetch("/api/audio-import/jobs", {
    method: "POST",
    body,
  });
}

export async function getAudioImportStatus(jobId) {
  return readApiJson(await fetch(`/api/audio-import/jobs/${encodeURIComponent(jobId)}`));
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
    throw new Error(`Audio import API returned HTTP ${response.status}`);
  }
  if (!response.ok) {
    throw new Error(payload?.detail ?? payload?.error ?? `Audio import API returned HTTP ${response.status}`);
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
