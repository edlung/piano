import { createTimeMap } from "./musical-time.js";

const LOW_NOTE = 21;
const HIGH_NOTE = 108;
const DRUM_CHANNEL = 9;
const LEFT_ANCHOR_MAX = 55;
const RIGHT_ANCHOR_MIN = 64;
const MIDDLE_C = 60;
const ONSET_TOLERANCE = 1 / 16;

export function createFaithfulArrangement(song, options = {}) {
  // Practice chunks are cut on real bars, which need the meter map: a 6/8 bar
  // is 3 quarter beats, not 6.
  const timeMap = options.timeMap ?? createTimeMap(song);
  const notes = assignHands((song.notes ?? [])
    .filter((note) => Number.isFinite(note.pitch) && Number.isFinite(note.startBeat) && note.channel !== DRUM_CHANNEL)
    .map((note, index) => normalizeNote(note, index)));
  const rightHand = notes.filter((note) => note.hand === "right");
  const leftHand = notes.filter((note) => note.hand === "left");
  const durationBeats = Math.max(song.durationBeats ?? 0, ...notes.map(endBeat), 0);
  return {
    songId: song.title,
    level: "faithful",
    options: { mode: options.mode ?? "faithful" },
    rightHand,
    leftHand,
    practiceChunks: createPracticeChunks(durationBeats, timeMap, options.chunkBars ?? 8),
    summary: {
      melodyTrack: song.tracks?.find((track) => track.role === "melody")?.name ?? song.tracks?.[0]?.name ?? null,
      bassTrack: song.tracks?.find((track) => track.role === "bass")?.name ?? null,
      leftHandSource: "notes",
      handSplitStrategy: "track-role + onset voice split",
      estimatedDifficulty: estimateDifficulty(rightHand, leftHand, song.tempoEvents?.[0]?.bpm ?? 120),
    },
  };
}

export function assignHands(notes) {
  const sorted = [...notes].sort((a, b) => a.startBeat - b.startBeat || a.pitch - b.pitch);
  const trackHints = buildTrackHints(sorted);
  const groups = groupByOnset(sorted);
  const assigned = new Map();
  const lastByVoice = new Map();

  for (const group of groups) {
    const byPitch = [...group].sort((a, b) => a.pitch - b.pitch);
    for (const note of byPitch) {
      const hand = fixedHand(note) ?? roleHand(note) ?? trackHints.get(voiceKey(note)) ?? pitchAnchorHand(note.pitch);
      if (hand) {
        assigned.set(note, hand);
      }
    }

    applyOnsetSplit(byPitch, assigned);

    for (const note of byPitch) {
      if (!assigned.has(note)) {
        assigned.set(note, contextHand(note, lastByVoice));
      }
    }

    for (const note of byPitch) {
      const key = voiceKey(note);
      if (key) {
        lastByVoice.set(key, {
          hand: assigned.get(note),
          pitch: note.pitch,
          beat: note.startBeat,
        });
      }
    }
  }

  return sorted.map((note) => ({ ...note, hand: assigned.get(note) ?? "right" }));
}

function buildTrackHints(notes) {
  const byTrack = new Map();
  for (const note of notes) {
    const key = voiceKey(note);
    if (!key) {
      continue;
    }
    if (!byTrack.has(key)) {
      byTrack.set(key, []);
    }
    byTrack.get(key).push(note);
  }

  const hints = new Map();
  for (const [key, trackNotes] of byTrack) {
    const hint = trackHandHint(trackNotes);
    if (hint) {
      hints.set(key, hint);
    }
  }
  return hints;
}

function normalizeNote(note, index) {
  return {
    id: note.id ?? `note-${index + 1}`,
    pitch: clamp(Math.round(note.pitch), LOW_NOTE, HIGH_NOTE),
    startBeat: Math.max(0, Number(note.startBeat) || 0),
    durationBeats: Math.max(0.03125, Number(note.durationBeats) || 0.125),
    velocity: clamp(Math.round(note.velocity ?? 76), 1, 127),
    confidence: note.confidence,
    hand: fixedHand(note),
    ...(note.suggestedFinger ? {suggestedFinger:note.suggestedFinger} : {}),
    channel: note.channel,
    trackId: note.trackId,
    trackName: note.trackName,
    trackRole: note.trackRole,
    source: note.source ?? "midi",
  };
}

function groupByOnset(notes) {
  const groups = [];
  for (const note of notes) {
    const last = groups.at(-1);
    if (last && Math.abs(last[0].startBeat - note.startBeat) <= ONSET_TOLERANCE) {
      last.push(note);
    } else {
      groups.push([note]);
    }
  }
  return groups;
}

function applyOnsetSplit(notes, assigned) {
  if (notes.length < 2) {
    return;
  }
  const unset = notes.filter((note) => !assigned.has(note));
  if (unset.length === 0) {
    return;
  }
  const split = handSplitIndex(notes);
  for (let index = 0; index < notes.length; index += 1) {
    const note = notes[index];
    if (!assigned.has(note)) {
      assigned.set(note, index < split ? "left" : "right");
    }
  }
}

function handSplitIndex(notes) {
  const lowest = notes[0].pitch;
  const highest = notes.at(-1).pitch;
  if (highest <= MIDDLE_C) {
    return notes.length;
  }
  if (lowest >= MIDDLE_C - 2) {
    return 0;
  }

  let bestGap = 0;
  let bestIndex = -1;
  for (let index = 0; index < notes.length - 1; index += 1) {
    const gap = notes[index + 1].pitch - notes[index].pitch;
    if (gap > bestGap) {
      bestGap = gap;
      bestIndex = index;
    }
  }
  if (bestGap >= 5 && notes[bestIndex].pitch <= MIDDLE_C && notes[bestIndex + 1].pitch >= MIDDLE_C - 3) {
    return bestIndex + 1;
  }

  const middleIndex = notes.findIndex((note) => note.pitch >= MIDDLE_C);
  return middleIndex === -1 ? notes.length : middleIndex;
}

function contextHand(note, lastByVoice) {
  const key = voiceKey(note);
  if (!key) {
    return note.pitch < MIDDLE_C ? "left" : "right";
  }
  const previous = lastByVoice.get(key);
  if (previous && note.startBeat - previous.beat <= 4 && Math.abs(note.pitch - previous.pitch) <= 10) {
    return previous.hand;
  }
  return note.pitch < MIDDLE_C ? "left" : "right";
}

function fixedHand(note) {
  return note.hand === "left" || note.hand === "right" ? note.hand : null;
}

function roleHand(note) {
  if (note.trackRole === "bass") {
    return "left";
  }
  if (note.trackRole === "melody") {
    return "right";
  }
  return null;
}

function trackHandHint(notes) {
  const explicit = notes.find((note) => fixedHand(note));
  if (explicit) {
    return explicit.hand;
  }

  const role = notes.find((note) => note.trackRole)?.trackRole;
  if (role === "bass") {
    return "left";
  }
  if (role === "melody") {
    return "right";
  }

  const name = notes.find((note) => note.trackName)?.trackName ?? "";
  if (/\b(bass|left|lh|low)\b/i.test(name)) {
    return "left";
  }
  if (/\b(melody|lead|right|rh|top)\b/i.test(name)) {
    return "right";
  }

  const pitches = notes.map((note) => note.pitch).sort((a, b) => a - b);
  const median = pitches[Math.floor(pitches.length / 2)] ?? pitches[0];
  const lowerQuartile = pitches[Math.floor(Math.max(0, pitches.length - 1) * 0.25)] ?? median;
  const upperQuartile = pitches[Math.floor(Math.max(0, pitches.length - 1) * 0.75)] ?? median;
  const lowShare = pitches.filter((pitch) => pitch <= 57).length / pitches.length;
  const highShare = pitches.filter((pitch) => pitch >= 64).length / pitches.length;

  if ((lowShare >= 0.6 && median <= 58) || (lowerQuartile <= 50 && median <= 55)) {
    return "left";
  }
  if ((highShare >= 0.6 && median >= 64) || (upperQuartile >= 67 && median >= 62)) {
    return "right";
  }
  return null;
}

function pitchAnchorHand(pitch) {
  if (pitch <= LEFT_ANCHOR_MAX) {
    return "left";
  }
  if (pitch >= RIGHT_ANCHOR_MIN) {
    return "right";
  }
  return null;
}

function voiceKey(note) {
  if (note.trackId) {
    return `track:${note.trackId}`;
  }
  if (note.trackName) {
    return `name:${note.trackName}`;
  }
  if (Number.isFinite(note.channel)) {
    return `channel:${note.channel}`;
  }
  return null;
}

function createPracticeChunks(durationBeats, timeMap, chunkBars) {
  const chunks = [];
  const barCount = timeMap.barCount(durationBeats);
  for (let bar = 0; bar < barCount; bar += chunkBars) {
    const startBeat = timeMap.beatAtBar(bar);
    if (startBeat >= durationBeats) {
      break;
    }
    const endBeat = Math.min(durationBeats, timeMap.beatAtBar(bar + chunkBars));
    chunks.push({
      id: `chunk-${chunks.length + 1}`,
      name: `${chunks.length + 1}: ${formatBeat(startBeat)}-${formatBeat(endBeat)}`,
      startBeat,
      endBeat,
      recommendedTempoPercent: 70,
    });
  }
  return chunks;
}

function estimateDifficulty(rightHand, leftHand, bpm) {
  const totalBeats = Math.max(1, ...rightHand.map(endBeat), ...leftHand.map(endBeat));
  const noteDensity = (rightHand.length + leftHand.length) / totalBeats;
  const handLoad = leftHand.length > 0 ? 1.2 : 0.8;
  const tempoLoad = bpm / 120;
  const jumpLoad = averageJump(rightHand) / 12;
  return Math.round(clamp((noteDensity * handLoad + tempoLoad + jumpLoad) * 25, 1, 100));
}

function averageJump(notes) {
  if (notes.length < 2) {
    return 0;
  }
  let total = 0;
  for (let index = 1; index < notes.length; index += 1) {
    total += Math.abs(notes[index].pitch - notes[index - 1].pitch);
  }
  return total / (notes.length - 1);
}

function endBeat(note) {
  return note.startBeat + note.durationBeats;
}

function clamp(value, min, max) {
  return Math.max(min, Math.min(max, value));
}

function formatBeat(beat) {
  return beat % 1 === 0 ? String(beat) : beat.toFixed(2);
}
