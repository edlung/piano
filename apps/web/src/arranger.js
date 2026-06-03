const MIN_RIGHT = 48;
const MAX_RIGHT = 84;
const MIN_LEFT = 36;
const MAX_LEFT = 60;
const NOTE_TO_PITCH_CLASS = {
  C: 0,
  "C#": 1,
  Db: 1,
  D: 2,
  "D#": 3,
  Eb: 3,
  E: 4,
  F: 5,
  "F#": 6,
  Gb: 6,
  G: 7,
  "G#": 8,
  Ab: 8,
  A: 9,
  "A#": 10,
  Bb: 10,
  B: 11,
};

export function createBeginnerArrangement(song, options = {}) {
  const beatsPerBar = song.timeSignature?.numerator || 4;
  const level = options.level ?? "absolute_beginner";
  const settings = levelSettings(level);
  const quant = options.quant ?? settings.quant;
  const leftHandStyle = options.leftHandStyle ?? "root_notes";
  const leftHandSource = options.leftHandSource ?? "auto";
  const chords = options.chords ?? [];
  const usableTracks = song.tracks.filter((track) => track.role !== "drums" && track.notes.length > 0);
  const melodyTrack = chooseMelodyTrack(usableTracks);
  const bassTrack = chooseBassTrack(usableTracks);

  const rightHand = simplifyMelody(melodyTrack?.notes ?? song.notes, quant, settings);
  const bassLeftHand = simplifyBass(bassTrack?.notes ?? song.notes, beatsPerBar, leftHandStyle);
  const chordLeftHand = simplifyChords(chords, leftHandStyle);
  const leftHand = chooseLeftHand(leftHandSource, bassLeftHand, chordLeftHand);
  const durationBeats = Math.max(song.durationBeats, ...rightHand.map(endBeat), ...leftHand.map(endBeat));
  const practiceChunks = createPracticeChunks(durationBeats, beatsPerBar, settings.chunkBars);

  return {
    songId: song.title,
    level,
    options: { quant, leftHandStyle, leftHandSource },
    rightHand,
    leftHand,
    practiceChunks,
    summary: {
      melodyTrack: melodyTrack?.name ?? null,
      bassTrack: bassTrack?.name ?? null,
      leftHandSource: leftHand === chordLeftHand ? "chords" : "bass",
      estimatedDifficulty: estimateDifficulty(rightHand, leftHand, song.tempoEvents?.[0]?.bpm ?? 120),
    },
  };
}

function chooseMelodyTrack(tracks) {
  return [...tracks]
    .filter((track) => track.role !== "bass")
    .sort((a, b) => trackScore(b) - trackScore(a))[0];
}

function chooseBassTrack(tracks) {
  return [...tracks]
    .filter((track) => track.role !== "melody")
    .sort((a, b) => averagePitch(a.notes) - averagePitch(b.notes))[0];
}

function trackScore(track) {
  return averagePitch(track.notes) + Math.min(18, track.notes.length / 12);
}

function averagePitch(notes) {
  return notes.reduce((sum, note) => sum + note.pitch, 0) / Math.max(1, notes.length);
}

function simplifyMelody(notes, quant, settings) {
  const buckets = new Map();
  for (const note of notes) {
    if (note.pitch < MIN_RIGHT || note.pitch > MAX_RIGHT) {
      continue;
    }
    const startBeat = snap(note.startBeat, quant);
    const bucket = buckets.get(startBeat);
    if (!bucket || note.pitch > bucket.pitch || note.velocity > bucket.velocity + 20) {
      buckets.set(startBeat, {
        id: `rh-${startBeat}-${note.pitch}`,
        pitch: note.pitch,
        startBeat,
        durationBeats: clamp(snap(note.durationBeats, quant), quant, settings.maxRightDuration),
        velocity: note.velocity,
        confidence: note.confidence,
        hand: "right",
        source: "arranger",
      });
    }
  }
  return [...buckets.values()]
    .filter((note, index, all) => index === 0 || note.startBeat - all[index - 1].startBeat >= settings.minRightGap)
    .sort((a, b) => a.startBeat - b.startBeat || a.pitch - b.pitch);
}

function simplifyBass(notes, beatsPerBar, leftHandStyle) {
  if (leftHandStyle === "off") {
    return [];
  }
  const bars = new Map();
  for (const note of notes) {
    const pitch = normalizeLeftPitch(note.pitch);
    if (pitch < MIN_LEFT || pitch > MAX_LEFT) {
      continue;
    }
    const bar = Math.floor(note.startBeat / beatsPerBar);
    const current = bars.get(bar);
    if (!current || note.pitch < current.originalPitch || note.velocity > current.velocity + 24) {
      const root = {
        id: `lh-${bar}-${pitch}`,
        pitch,
        originalPitch: note.pitch,
        startBeat: bar * beatsPerBar,
        durationBeats: Math.min(2, beatsPerBar),
        velocity: Math.max(52, note.velocity - 14),
        confidence: note.confidence,
        hand: "left",
        source: "arranger",
      };
      bars.set(bar, expandLeftHand(root, leftHandStyle));
    }
  }
  return [...bars.values()].flat()
    .map(({ originalPitch, ...note }) => note)
    .sort((a, b) => a.startBeat - b.startBeat);
}

function simplifyChords(chords, leftHandStyle) {
  if (leftHandStyle === "off") {
    return [];
  }
  return chords
    .filter((chord) => chord.root && chord.root !== "N" && chord.quality !== "unknown")
    .flatMap((chord, index) => {
      const pitchClass = NOTE_TO_PITCH_CLASS[chord.root];
      if (pitchClass === undefined) {
        return [];
      }
      const root = {
        id: `lh-chord-${index}-${chord.root}`,
        pitch: normalizeLeftPitch(36 + pitchClass),
        startBeat: chord.startBeat,
        durationBeats: Math.min(2, chord.durationBeats),
        velocity: 58,
        confidence: chord.confidence,
        hand: "left",
        source: "arranger",
      };
      return expandLeftHand(root, leftHandStyle);
    })
    .sort((a, b) => a.startBeat - b.startBeat || a.pitch - b.pitch);
}

function chooseLeftHand(source, bassLeftHand, chordLeftHand) {
  if (source === "bass") {
    return bassLeftHand;
  }
  if (source === "chords") {
    return chordLeftHand;
  }
  return chordLeftHand.length > 0 ? chordLeftHand : bassLeftHand;
}

function expandLeftHand(root, style) {
  if (style === "root_fifth") {
    return [
      root,
      {
        ...root,
        id: `${root.id}-fifth`,
        pitch: Math.min(MAX_LEFT, root.pitch + 7),
        velocity: Math.max(42, root.velocity - 10),
      },
    ];
  }
  if (style === "octaves") {
    return [
      root,
      {
        ...root,
        id: `${root.id}-octave`,
        pitch: Math.min(MAX_LEFT, root.pitch + 12),
        velocity: Math.max(42, root.velocity - 12),
      },
    ];
  }
  return [root];
}

function normalizeLeftPitch(pitch) {
  let normalized = pitch;
  while (normalized > MAX_LEFT) {
    normalized -= 12;
  }
  while (normalized < MIN_LEFT) {
    normalized += 12;
  }
  return normalized;
}

function createPracticeChunks(durationBeats, beatsPerBar, chunkBars) {
  const chunkBeats = beatsPerBar * chunkBars;
  const chunks = [];
  for (let startBeat = 0; startBeat < durationBeats; startBeat += chunkBeats) {
    chunks.push({
      id: `chunk-${chunks.length + 1}`,
      name: `${chunks.length + 1}: ${formatBeat(startBeat)}-${formatBeat(Math.min(durationBeats, startBeat + chunkBeats))}`,
      startBeat,
      endBeat: Math.min(durationBeats, startBeat + chunkBeats),
      recommendedTempoPercent: 70,
    });
  }
  return chunks;
}

function levelSettings(level) {
  if (level === "easy") {
    return { quant: 0.125, minRightGap: 0.125, maxRightDuration: 3, chunkBars: 8 };
  }
  if (level === "beginner") {
    return { quant: 0.25, minRightGap: 0.25, maxRightDuration: 2.5, chunkBars: 4 };
  }
  return { quant: 0.5, minRightGap: 0.5, maxRightDuration: 2, chunkBars: 2 };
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

function snap(value, grid) {
  return Math.round(value / grid) * grid;
}

function clamp(value, min, max) {
  return Math.max(min, Math.min(max, value));
}

function formatBeat(beat) {
  return beat % 1 === 0 ? String(beat) : beat.toFixed(2);
}
