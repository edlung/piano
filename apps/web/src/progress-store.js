const STORAGE_PREFIX = "piano-progress:";
const MASTERED_ACCURACY = 90;
const MASTERED_TEMPO = 70;

/**
 * Identity of a progress record (D2).
 *
 * Progress belongs to a document revision, the hands being practised, the
 * transposition and the evaluation mode — an attempt at 70 % of the written
 * tempo is the same practice as one at 100 %, so tempo stays attempt metadata
 * and is not part of the key.
 *
 * Called without `identity` it returns the older title-based key, so stored
 * progress from before this contract still loads.
 *
 * @param {{title?: string}} song
 * @param {{level?: string, options?: object}} arrangement
 * @param {{documentId?: string, revision?: number, handMode?: string,
 *          transposeSemitones?: number, evaluationMode?: string}} [identity]
 * @returns {string}
 */
export function makeProgressKey(song, arrangement, identity = null) {
  const level = arrangement.level ?? "unknown";
  const left = arrangement.options?.leftHandStyle ?? "unknown";
  const legacy = `${safeKey(song.title)}:${level}:${left}`;
  if (!identity) {
    return legacy;
  }
  const revision = Number.isFinite(Number(identity.revision)) ? Number(identity.revision) : 0;
  const transpose = Number.isFinite(Number(identity.transposeSemitones))
    ? Number(identity.transposeSemitones)
    : 0;
  return [
    `doc=${safeKey(identity.documentId ?? song.title)}`,
    `rev=${revision}`,
    level,
    left,
    `hands=${safeKey(identity.handMode ?? "both")}`,
    `tr=${transpose}`,
    `mode=${safeKey(identity.evaluationMode ?? "practice")}`,
  ].join(":");
}

export function loadProgress(storage, key) {
  try {
    const raw = storage.getItem(STORAGE_PREFIX + key);
    return raw ? normalizeProgress(JSON.parse(raw)) : emptyProgress();
  } catch {
    return emptyProgress();
  }
}

export function saveProgress(storage, key, progress) {
  storage.setItem(STORAGE_PREFIX + key, JSON.stringify(normalizeProgress(progress)));
}

/**
 * `passing`: the chunk was played as part of a longer run, which is counted as
 * an attempt of its own.
 */
export function recordAttempt(progress, chunkId, summary, tempoPercent, noteErrors, identity = null, { passing = false } = {}) {
  const next = normalizeProgress(progress);
  if (identity) {
    // Keep the record self-describing: the key alone cannot be read back.
    next.identity = { ...identity };
  }
  const current = next.chunks[chunkId] ?? emptyChunkProgress();
  const attempt = {
    at: new Date().toISOString(),
    accuracy: summary.accuracy,
    hits: summary.hits,
    misses: summary.misses,
    extras: summary.extras,
    ...(summary.insight ? {mode:summary.insight.mode,rhythm:summary.insight.rhythm,flow:summary.insight.flow} : {}),
    tempoPercent,
  };

  current.attempts += 1;
  if (passing) {
    current.passing = (current.passing ?? 0) + 1;
  }
  current.bestAccuracy = Math.max(current.bestAccuracy, summary.accuracy);
  current.bestTempoPercent = Math.max(current.bestTempoPercent, !summary.extras && summary.accuracy >= MASTERED_ACCURACY ? tempoPercent : 0);
  current.mastered = current.bestAccuracy >= MASTERED_ACCURACY && current.bestTempoPercent >= MASTERED_TEMPO;
  current.lastAttempt = attempt;
  current.history = [...current.history.slice(-9), attempt];
  next.chunks[chunkId] = current;

  // Per-note error tracking
  if (noteErrors) {
    updateNoteErrorHistory(current, noteErrors);
  }

  return next;
}

function updateNoteErrorHistory(chunkProgress, noteErrors) {
  const problemNotes = chunkProgress.problemNotes ?? {};

  // Track missed notes
  for (const noteId of noteErrors.missedNoteIds ?? []) {
    const entry = problemNotes[noteId] ?? { missCount: 0, firstMissedAt: null, lastMissedAt: null, totalTimingError: 0, timingCount: 0 };
    entry.missCount += 1;
    entry.lastMissedAt = new Date().toISOString();
    if (!entry.firstMissedAt) {
      entry.firstMissedAt = entry.lastMissedAt;
    }
    problemNotes[noteId] = entry;
  }

  // Track timing errors per note
  const timingMap = noteErrors.timingErrorsByNote;
  if (timingMap instanceof Map) {
    for (const [noteId, errorBeats] of timingMap) {
      const entry = problemNotes[noteId] ?? { missCount: 0, firstMissedAt: null, lastMissedAt: null, totalTimingError: 0, timingCount: 0 };
      entry.totalTimingError += Math.abs(errorBeats);
      entry.timingCount += 1;
      if (!entry.firstMissedAt) {
        entry.firstMissedAt = new Date().toISOString();
      }
      problemNotes[noteId] = entry;
    }
  }

  // Prune notes that haven't been missed in over 20 attempts and have few misses
  const recentAttempts = chunkProgress.attempts;
  for (const [noteId, entry] of Object.entries(problemNotes)) {
    if (entry.missCount <= 1 && recentAttempts > 5 && entry.timingCount <= 1) {
      delete problemNotes[noteId];
    }
  }

  chunkProgress.problemNotes = problemNotes;
}

/**
 * Return a semantic progress state for a single chunk.
 * @param {object} progress - Normalised progress object.
 * @param {string} chunkId
 * @returns {'mastered'|'good'|'needs-practice'|'unseen'}
 */
export function chunkProgressState(progress, chunkId) {
  const cp = (progress?.chunks ?? {})[chunkId];
  if (!cp || cp.attempts === 0) return "unseen";
  if (cp.mastered) return "mastered";
  if (cp.bestAccuracy >= 65) return "good";
  return "needs-practice";
}

/**
 * Human-readable label and aria description for a chunk's progress state.
 * @param {object} progress
 * @param {string} chunkId
 * @param {string} chunkName
 * @returns {{ state: string, label: string, title: string }}
 */
export function chunkProgressMeta(progress, chunkId, chunkName) {
  const state = chunkProgressState(progress, chunkId);
  const cp = (progress?.chunks ?? {})[chunkId];
  const best = cp?.bestAccuracy ?? 0;

  switch (state) {
  case "mastered":
    return { state, label: "освоен", title: `Фрагмент «${chunkName}»: освоен (${best}%)` };
  case "good":
    return { state, label: "хорошо", title: `Фрагмент «${chunkName}»: хорошо (${best}%)` };
  case "needs-practice":
    return { state, label: "нужна практика", title: `Фрагмент «${chunkName}»: требует практики (${best}%)` };
  default:
    return { state, label: "не тренировался", title: `Фрагмент «${chunkName}»: ещё не тренировался` };
  }
}

/**
 * Session-level recommendation text based on practice summary.
 * @param {{ accuracy?: number, hits?: number, misses?: number, extras?: number, tempoPercent?: number }} summary
 * @param {string} chunkName
 * @returns {{ level: 'repeat'|'faster'|'next', text: string }}
 */
export function sessionRecommendation(summary, chunkName) {
  const acc = summary.accuracy ?? 0;
  const extras = summary.extras ?? 0;

  if (acc < 65) {
    return {
      level: "repeat",
      text: `Повторите «${chunkName}» медленнее и чище.`,
    };
  }
  if (acc < 85 || extras > 5) {
    return {
      level: "faster",
      text: `Хорошо! Попробуйте «${chunkName}» быстрее или чище.`,
    };
  }
  return {
    level: "next",
    text: `Отлично — переходите к следующему фрагменту.`,
  };
}

export function summarizeProgress(progress, chunks) {
  const normalized = normalizeProgress(progress);
  const mastered = chunks.filter((chunk) => normalized.chunks[chunk.id]?.mastered).length;
  return {
    mastered,
    total: chunks.length,
    attempts: attemptCount(normalized),
    percent: chunks.length === 0 ? 0 : Math.round((mastered / chunks.length) * 100),
  };
}

/** Times the player sat down to play: a run through five chunks is one. */
export function attemptCount(progress) {
  return Object.values(progress?.chunks ?? {})
    .reduce((sum, chunk) => sum + (chunk.attempts ?? 0) - (chunk.passing ?? 0), 0);
}

export function chunkLabel(chunk, progress) {
  const chunkProgress = normalizeProgress(progress).chunks[chunk.id];
  if (chunkProgress?.mastered) {
    return `✓ ${chunk.name}`;
  }
  if (chunkProgress?.attempts > 0) {
    return `${chunk.name} · ${chunkProgress.bestAccuracy}%`;
  }
  return chunk.name;
}

function normalizeProgress(progress) {
  const normalized = {
    version: 1,
    chunks: progress?.chunks && typeof progress.chunks === "object" ? progress.chunks : {},
  };
  if (progress?.identity && typeof progress.identity === "object") {
    normalized.identity = progress.identity;
  }
  return normalized;
}

function emptyProgress() {
  return { version: 1, chunks: {} };
}

function emptyChunkProgress() {
  return {
    attempts: 0,
    bestAccuracy: 0,
    bestTempoPercent: 0,
    mastered: false,
    lastAttempt: null,
    history: [],
  };
}

function safeKey(value) {
  return String(value).toLowerCase().replace(/[^a-z0-9а-яё_-]+/gi, "-").replace(/^-|-$/g, "") || "song";
}

