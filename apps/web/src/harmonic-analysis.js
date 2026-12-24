const NOTE_NAMES = ["C", "C#", "D", "D#", "E", "F", "F#", "G", "G#", "A", "A#", "B"];
const MAJOR_PROFILE = [6.35, 2.23, 3.48, 2.33, 4.38, 4.09, 2.52, 5.19, 2.39, 3.66, 2.29, 2.88];
const MINOR_PROFILE = [6.33, 2.68, 3.52, 5.38, 2.6, 3.53, 2.54, 4.75, 3.98, 2.69, 3.34, 3.17];

export function analyzeHarmony(song) {
  const notes = song.notes.filter((note) => note.pitch >= 21 && note.pitch <= 108);
  const beatsPerBar = song.timeSignature?.numerator || 4;
  const key = estimateKey(notes);
  const chords = estimateChords(notes, beatsPerBar, song.durationBeats);
  return { key, chords };
}

export function estimateKey(notes) {
  const histogram = pitchClassHistogram(notes);
  let best = { tonic: 0, mode: "major", score: -Infinity };

  for (let tonic = 0; tonic < 12; tonic += 1) {
    const majorScore = profileScore(histogram, MAJOR_PROFILE, tonic);
    const minorScore = profileScore(histogram, MINOR_PROFILE, tonic);
    if (majorScore > best.score) {
      best = { tonic, mode: "major", score: majorScore };
    }
    if (minorScore > best.score) {
      best = { tonic, mode: "minor", score: minorScore };
    }
  }

  return {
    tonic: NOTE_NAMES[best.tonic],
    mode: best.mode,
    // A correlation is already a 0–1 measure of fit.
    confidence: Math.max(0, Math.round(best.score * 100) / 100),
  };
}

export function estimateChords(notes, beatsPerBar, durationBeats) {
  const chords = [];
  for (let startBeat = 0; startBeat < durationBeats; startBeat += beatsPerBar) {
    const endBeat = Math.min(durationBeats, startBeat + beatsPerBar);
    const windowNotes = notes.filter((note) => note.startBeat < endBeat && note.startBeat + note.durationBeats > startBeat);
    const chord = estimateChord(windowNotes);
    chords.push({
      ...chord,
      startBeat,
      durationBeats: endBeat - startBeat,
    });
  }
  return chords;
}

function estimateChord(notes) {
  if (notes.length === 0) {
    return { root: "N", quality: "unknown", confidence: 0 };
  }
  const histogram = pitchClassHistogram(notes);
  let best = { root: 0, quality: "maj", score: -Infinity };
  const qualities = [
    { quality: "maj", intervals: [0, 4, 7] },
    { quality: "min", intervals: [0, 3, 7] },
    { quality: "sus2", intervals: [0, 2, 7] },
    { quality: "sus4", intervals: [0, 5, 7] },
  ];

  for (let root = 0; root < 12; root += 1) {
    for (const candidate of qualities) {
      const score = chordScore(histogram, root, candidate.intervals);
      if (score > best.score) {
        best = { root, quality: candidate.quality, score };
      }
    }
  }

  return {
    root: NOTE_NAMES[best.root],
    quality: best.quality,
    confidence: confidenceFromScore(best.score),
  };
}

function pitchClassHistogram(notes) {
  const histogram = Array(12).fill(0);
  for (const note of notes) {
    const weight = Math.max(0.125, note.durationBeats ?? 0.25) * Math.max(1, note.velocity ?? 64);
    histogram[note.pitch % 12] += weight;
  }
  return histogram;
}

/**
 * Pearson correlation of the notes with a key profile (Krumhansl–Schmuckler).
 *
 * A plain weighted sum is not comparable between the two profiles: the minor
 * one adds up to more, so an evenly spread C major piece came out as E minor.
 */
function profileScore(histogram, profile, tonic) {
  const mean = (values) => values.reduce((sum, value) => sum + value, 0) / values.length;
  const notesMean = mean(histogram);
  const profileMean = mean(profile);
  let shared = 0;
  let notesSpread = 0;
  let profileSpread = 0;
  for (let index = 0; index < 12; index += 1) {
    const note = histogram[(index + tonic) % 12] - notesMean;
    const expected = profile[index] - profileMean;
    shared += note * expected;
    notesSpread += note * note;
    profileSpread += expected * expected;
  }
  const scale = Math.sqrt(notesSpread * profileSpread);
  return scale > 0 ? shared / scale : 0;
}

function chordScore(histogram, root, intervals) {
  const chordTones = new Set(intervals.map((interval) => (root + interval) % 12));
  let score = 0;
  for (let pitchClass = 0; pitchClass < 12; pitchClass += 1) {
    score += histogram[pitchClass] * (chordTones.has(pitchClass) ? 2 : -0.35);
  }
  return score / Math.max(1, histogram.reduce((sum, value) => sum + value, 0));
}

function confidenceFromScore(score) {
  return Math.max(0, Math.min(1, Math.round((score / 6) * 100) / 100));
}

export function formatChord(chord) {
  if (!chord || chord.root === "N") {
    return "N.C.";
  }
  return `${chord.root}${qualitySuffix(chord.quality)}`;
}

function qualitySuffix(quality) {
  if (quality === "maj") {
    return "";
  }
  if (quality === "min") {
    return "m";
  }
  return quality;
}

