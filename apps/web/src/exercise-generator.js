/** Detect error patterns and generate targeted exercises. */

import { formatBeat, pitchName } from "./piano-utils.js";

/** Where a note stands, when the caller does not know the bars. */
const beatPlace = (beat) => `доля ${formatBeat(beat + 1)}`;

const MISS_THRESHOLD = 2;       // notes missed ≥ this many times are "problematic"
const TIMING_THRESHOLD = 0.2;   // beats — timing errors larger than this are "unstable"
const ISOLATION_WINDOW = 4;     // notes around a problem spot to include

// -----------------------------------------------------------------------
// Pattern detection
// -----------------------------------------------------------------------

/**
 * Find note IDs that the user consistently misses.
 * Returns notes sorted by miss count (descending).
 */
export function detectProblemNotes(chunkProgress, arrangement) {
  const problemNotes = chunkProgress?.problemNotes ?? {};
  const allNotes = arrangementNotes(arrangement);

  const results = [];
  for (const noteId of Object.keys(problemNotes)) {
    const entry = problemNotes[noteId];
    if (entry.missCount >= MISS_THRESHOLD) {
      const note = allNotes.find((n) => n.id === noteId);
      if (note) {
        results.push({
          noteId,
          note,
          missCount: entry.missCount,
          avgTimingError: entry.timingCount > 0 ? entry.totalTimingError / entry.timingCount : 0,
        });
      }
    }
  }
  return results.sort((a, b) => b.missCount - a.missCount);
}

/**
 * Find consecutive note pairs where the second note is often missed.
 * This reveals *which intervals/jumps* are difficult.
 */
export function detectIntervalErrors(chunkProgress, arrangement) {
  const problemNotes = detectProblemNotes(chunkProgress, arrangement);
  if (problemNotes.length === 0) {
    return [];
  }

  const allNotes = arrangementNotes(arrangement).sort((a, b) => a.startBeat - b.startBeat || a.pitch - b.pitch);
  const problemSet = new Set(problemNotes.map((p) => p.noteId));

  const patterns = [];
  for (let i = 0; i < allNotes.length - 1; i += 1) {
    const current = allNotes[i];
    const next = allNotes[i + 1];
    if (problemSet.has(next.id) && current.startBeat < next.startBeat) {
      const interval = Math.abs(next.pitch - current.pitch);
      patterns.push({
        type: "interval",
        fromNote: current,
        toNote: next,
        interval,
        missCount: problemNotes.find((p) => p.noteId === next.id)?.missCount ?? 0,
        description: interval >= 7
          ? `Скачок ${pitchName(current.pitch)} → ${pitchName(next.pitch)}`
          : `Переход ${pitchName(current.pitch)} → ${pitchName(next.pitch)}`,
        confidence: Math.min(0.9, 0.4 + problemNotes.find((p) => p.noteId === next.id).missCount * 0.15),
      });
    }
  }

  // Deduplicate and sort by miss count
  const seen = new Set();
  const unique = patterns.filter((p) => {
    const key = `${p.fromNote.id}:${p.toNote.id}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
  return unique.sort((a, b) => b.missCount - a.missCount).slice(0, 5);
}

/**
 * Find notes with consistently large timing errors.
 */
export function detectRhythmErrors(chunkProgress, arrangement, placeOf = beatPlace) {
  const problemNotes = chunkProgress?.problemNotes ?? {};
  const allNotes = arrangementNotes(arrangement);

  const patterns = [];
  for (const noteId of Object.keys(problemNotes)) {
    const entry = problemNotes[noteId];
    if (entry.timingCount >= 2) {
      const avgError = entry.totalTimingError / entry.timingCount;
      if (Math.abs(avgError) > TIMING_THRESHOLD) {
        const note = allNotes.find((n) => n.id === noteId);
        if (note) {
          patterns.push({
            type: "rhythm",
            noteId,
            note,
            avgTimingError: avgError,
            tendency: avgError > 0 ? "late" : "early",
            description: avgError > 0
              ? `${pitchName(note.pitch)} звучит поздно (${placeOf(note.startBeat)})`
              : `${pitchName(note.pitch)} звучит рано (${placeOf(note.startBeat)})`,
            confidence: Math.min(0.85, 0.3 + Math.abs(avgError) * 1.2),
          });
        }
      }
    }
  }
  return patterns.sort((a, b) => Math.abs(b.avgTimingError) - Math.abs(a.avgTimingError)).slice(0, 5);
}

/**
 * Find beats where both hands have notes and either is often missed.
 */
export function detectHandOverlapErrors(chunkProgress, arrangement, placeOf = beatPlace) {
  if (!arrangement) return [];
  const problemNotes = chunkProgress?.problemNotes ?? {};
  const problemSet = new Set(Object.keys(problemNotes).filter(
    (id) => (problemNotes[id]?.missCount ?? 0) >= MISS_THRESHOLD
  ));
  if (problemSet.size === 0) return [];

  const rightNotes = arrangement.rightHand ?? [];
  const leftNotes = arrangement.leftHand ?? [];

  const patterns = [];
  for (const rn of rightNotes) {
    const overlapping = leftNotes.filter(
      (ln) => Math.abs(ln.startBeat - rn.startBeat) < 0.25
    );
    for (const ln of overlapping) {
      if (problemSet.has(rn.id) || problemSet.has(ln.id)) {
        patterns.push({
          type: "hand_overlap",
          rightNote: rn,
          leftNote: ln,
          startBeat: rn.startBeat,
          description: `Обе руки вместе (${placeOf(rn.startBeat)}): ${pitchName(ln.pitch)} + ${pitchName(rn.pitch)}`,
          confidence: 0.55,
        });
      }
    }
  }
  // Deduplicate by beat
  const seen = new Set();
  return patterns.filter((p) => {
    const key = String(p.startBeat);
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  }).slice(0, 3);
}

// -----------------------------------------------------------------------
// Exercise generation
// -----------------------------------------------------------------------

/**
 * Generate all relevant exercises for a chunk based on error history.
 * `placeOf` names a place in the music the way the rest of the screen does
 * ("такт 3").
 */
export function generateExercises(chunkId, progress, arrangement, { placeOf = beatPlace } = {}) {
  if (!arrangement) return [];
  const chunkProgress = progress?.chunks?.[chunkId];
  if (!chunkProgress || chunkProgress.attempts < 2) return [];

  const exercises = [];

  // 1. Interval exercises
  const intervalErrors = detectIntervalErrors(chunkProgress, arrangement);
  for (const pattern of intervalErrors.slice(0, 2)) {
    const exercise = buildIsolationExercise(pattern, arrangement);
    if (exercise) exercises.push(exercise);
  }

  // 2. Rhythm exercises
  const rhythmErrors = detectRhythmErrors(chunkProgress, arrangement, placeOf);
  for (const pattern of rhythmErrors.slice(0, 1)) {
    exercises.push(buildRhythmExercise(pattern, arrangement));
  }

  // 3. Hands-separate exercises
  const overlapErrors = detectHandOverlapErrors(chunkProgress, arrangement, placeOf);
  for (const pattern of overlapErrors.slice(0, 1)) {
    const exercise = buildHandsSeparateExercise(pattern, chunkId);
    if (exercise) exercises.push(exercise);
  }

  // 4. Tempo ramp — if accuracy is moderate but not mastered
  if (chunkProgress.bestAccuracy >= 50 && chunkProgress.bestAccuracy < 90 && !chunkProgress.mastered) {
    exercises.push(buildTempoRampExercise(chunkId, chunkProgress));
  }

  return exercises.slice(0, 4);
}

/**
 * Build an isolation exercise around a problematic note interval.
 */
function buildIsolationExercise(pattern, arrangement) {
  if (pattern.type !== "interval") return null;

  const allNotes = arrangementNotes(arrangement).sort((a, b) => a.startBeat - b.startBeat);
  const fromIdx = allNotes.findIndex((n) => n.id === pattern.fromNote.id);
  if (fromIdx < 0) return null;

  const startIdx = Math.max(0, fromIdx - 1);
  const endIdx = Math.min(allNotes.length, fromIdx + ISOLATION_WINDOW);
  const windowNotes = allNotes.slice(startIdx, endIdx);

  return {
    type: "isolation",
    label: pattern.description,
    description: "Повторите только этот переход, медленно",
    chunkId: null,
    targetNotes: windowNotes,
    targetStartBeat: windowNotes[0]?.startBeat ?? 0,
    targetEndBeat: windowNotes[windowNotes.length - 1]?.startBeat + (windowNotes[windowNotes.length - 1]?.durationBeats ?? 1),
    recommendedTempo: 50,
    recommendedHandMode: detectHand(windowNotes),
    recommendedLoops: 3,
  };
}

/**
 * Build a rhythm drill exercise.
 */
function buildRhythmExercise(pattern, arrangement) {
  const note = pattern.note;

  // Find surrounding notes to create a mini-exercise
  const allNotes = arrangementNotes(arrangement).filter(
    (n) => Math.abs(n.startBeat - note.startBeat) <= 2 && n.hand === note.hand
  ).sort((a, b) => a.startBeat - b.startBeat);

  return {
    type: "rhythm",
    label: pattern.description,
    description: pattern.tendency === "late"
      ? "Играйте с метрономом и нажимайте чуть раньше"
      : "Играйте с метрономом и дожидайтесь щелчка",
    chunkId: null,
    targetNotes: allNotes.length >= 2 ? allNotes : [note],
    targetStartBeat: note.startBeat,
    targetEndBeat: allNotes[allNotes.length - 1]?.startBeat + (allNotes[allNotes.length - 1]?.durationBeats ?? 1),
    recommendedTempo: 40,
    recommendedHandMode: note.hand ?? "right",
    recommendedLoops: 4,
  };
}

/**
 * Recommend practicing with separate hands.
 */
function buildHandsSeparateExercise(pattern, chunkId) {
  return {
    type: "hands_separate",
    label: pattern.description,
    description: "Сначала правая рука, затем левая, потом вместе",
    chunkId,
    targetNotes: null,
    targetStartBeat: pattern.startBeat,
    targetEndBeat: pattern.startBeat + 2,
    recommendedTempo: 60,
    recommendedHandMode: "right",
    recommendedLoops: 2,
  };
}

/**
 * Build a tempo ramp progression.
 */
function buildTempoRampExercise(chunkId, chunkProgress) {
  const current = chunkProgress.bestTempoPercent || 50;
  const steps = [];
  let t = Math.max(40, current - 10);
  while (t <= Math.min(120, current + 30)) {
    steps.push(t);
    t += Math.round((120 - t) / 4);
  }
  if (steps.length < 3) {
    steps.push(70, 85, 100);
  }

  return {
    type: "tempo_ramp",
    label: "Поднимайте темп постепенно",
    description: `По шагам: ${steps.join(" → ")} %`,
    chunkId,
    targetNotes: null,
    targetStartBeat: 0,
    targetEndBeat: 0,
    recommendedTempo: steps[0],
    recommendedHandMode: "both",
    recommendedLoops: 1,
    tempoSteps: steps,
  };
}

// -----------------------------------------------------------------------
// Helpers
// -----------------------------------------------------------------------

function arrangementNotes(arrangement) {
  if (!arrangement) return [];
  return [...(arrangement.rightHand ?? []), ...(arrangement.leftHand ?? [])];
}

function detectHand(notes) {
  const right = notes.filter((n) => n.hand === "right").length;
  const left = notes.filter((n) => n.hand === "left").length;
  if (right > 0 && left === 0) return "right";
  if (left > 0 && right === 0) return "left";
  return "both";
}
