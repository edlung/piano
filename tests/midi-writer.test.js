import assert from "node:assert/strict";
import { writeArrangementMidi } from "../apps/web/src/midi-writer.js";

// Helper: parse a MIDI header from bytes
function readHeader(bytes) {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  return {
    type: String.fromCharCode(...bytes.slice(0, 4)),
    length: view.getUint32(4),
    format: view.getUint16(8),
    ntracks: view.getUint16(10),
    ticksPerBeat: view.getUint16(12),
  };
}

function readChunk(bytes, offset) {
  const view = new DataView(bytes.buffer, bytes.byteOffset + offset, bytes.byteLength - offset);
  const type = String.fromCharCode(bytes[offset], bytes[offset + 1], bytes[offset + 2], bytes[offset + 3]);
  const length = view.getUint32(4);
  return { type, length, data: bytes.slice(offset + 8, offset + 8 + length), nextOffset: offset + 8 + length };
}

function findAllChunks(bytes) {
  const chunks = [];
  let offset = 14; // after header
  while (offset < bytes.length) {
    const chunk = readChunk(bytes, offset);
    chunks.push(chunk);
    offset = chunk.nextOffset;
  }
  return chunks;
}

// Minimal song fixture
function makeSong(overrides = {}) {
  return {
    title: "Test Song",
    ticksPerBeat: 480,
    timeSignature: { numerator: 4, denominator: 4 },
    tempoEvents: [{ beat: 0, bpm: 120 }],
    ...overrides,
  };
}

function makeArrangement({ right = [], left = [] } = {}) {
  return { rightHand: right, leftHand: left };
}

function note(id, pitch, startBeat, durationBeats, velocity = 80) {
  return { id, pitch, startBeat, durationBeats, velocity };
}

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

// --- Header ---

const song = makeSong();
const arr = makeArrangement({
  right: [note("a", 60, 0, 1)],
  left: [note("b", 48, 0, 2)],
});
const result = writeArrangementMidi(song, arr);

const header = readHeader(result);
assert.equal(header.type, "MThd", "Header chunk type");
assert.equal(header.length, 6, "Header chunk length");
assert.equal(header.format, 1, "MIDI format 1 (multi-track)");
assert.equal(header.ntracks, 3, "3 tracks: tempo + right + left");
assert.equal(header.ticksPerBeat, 480, "Default ticks per beat");

// --- Custom ticksPerBeat ---

const songHighRes = makeSong({ ticksPerBeat: 960 });
const resultHR = writeArrangementMidi(songHighRes, arr);
assert.equal(readHeader(resultHR).ticksPerBeat, 960, "Custom ticks per beat from song");

// --- Custom ticksPerBeat via options ---

const resultOpts = writeArrangementMidi(song, arr, { ticksPerBeat: 240 });
assert.equal(readHeader(resultOpts).ticksPerBeat, 240, "Custom ticks per beat from options");

// --- Default ticksPerBeat when song has none ---

const songNoTicks = makeSong({ ticksPerBeat: undefined });
const resultNoTicks = writeArrangementMidi(songNoTicks, arr);
assert.equal(readHeader(resultNoTicks).ticksPerBeat, 480, "Fallback ticks per beat");

// --- Custom BPM ---

const resultBpm = writeArrangementMidi(song, arr, { bpm: 140 });
const chunksBpm = findAllChunks(resultBpm);
// Find tempo event in the first track
const tempoTrackBpm = chunksBpm[0];
assert.ok(tempoTrackBpm.data.some((b, i) => b === 0xff && tempoTrackBpm.data[i + 1] === 0x51), "Tempo event present");

// --- Track count ---

const chunks = findAllChunks(result);
assert.equal(chunks.length, 3, "Exactly 3 tracks");

// --- Each chunk is well-formed ---

for (const chunk of chunks) {
  assert.equal(chunk.type, "MTrk", "Track chunk type is MTrk");
  assert.ok(chunk.length > 0, "Track has data");
}

// --- Empty arrangement ---

const emptyArr = makeArrangement();
const emptyResult = writeArrangementMidi(song, emptyArr);
assert.equal(readHeader(emptyResult).ntracks, 3, "Still 3 tracks for empty arrangement");
const emptyChunks = findAllChunks(emptyResult);
assert.equal(emptyChunks.length, 3, "3 tracks for empty arrangement");

// --- Right hand notes go to channel 0, left hand to channel 1 ---

const handArr = makeArrangement({
  right: [note("r1", 64, 2, 1)],
  left: [note("l1", 48, 2, 1)],
});
const handResult = writeArrangementMidi(song, handArr);
const handChunks = findAllChunks(handResult);

// Track 1 (index 1) = right hand, Track 2 (index 2) = left hand
const rightTrackData = handChunks[1].data;
const leftTrackData = handChunks[2].data;

function findProgramChange(data) {
  for (let i = 0; i < data.length - 1; i++) {
    if ((data[i] & 0xf0) === 0xc0) return data[i] & 0x0f;
  }
  return -1;
}

assert.equal(findProgramChange(rightTrackData), 0, "Right hand uses channel 0");
assert.equal(findProgramChange(leftTrackData), 1, "Left hand uses channel 1");

// --- Note pitch and velocity preserved ---

const pitchArr = makeArrangement({
  right: [note("p1", 72, 0, 1, 100)],
});
const pitchResult = writeArrangementMidi(song, pitchArr);
const pitchChunks = findAllChunks(pitchResult);
const pitchData = pitchChunks[1].data;

// Find Note On event in the right-hand track
let foundNoteOn = false;
for (let i = 0; i < pitchData.length - 2; i++) {
  if (pitchData[i] === 0x90 && pitchData[i + 1] === 72 && pitchData[i + 2] === 100) {
    foundNoteOn = true;
    break;
  }
}
assert.ok(foundNoteOn, "Note On with correct pitch and velocity");

// --- Note Off event present ---

let foundNoteOff = false;
for (let i = 0; i < pitchData.length - 2; i++) {
  if (pitchData[i] === 0x80 && pitchData[i + 1] === 72) {
    foundNoteOff = true;
    break;
  }
}
assert.ok(foundNoteOff, "Note Off event present");

// --- Velocity clamped to 1-127 ---

const velArr = makeArrangement({
  right: [note("v1", 60, 0, 1, 0), note("v2", 62, 1, 1, 200)],
});
const velResult = writeArrangementMidi(song, velArr);
const velChunks = findAllChunks(velResult);
const velData = velChunks[1].data;

let velMin = null;
let velMax = null;
for (let i = 0; i < velData.length - 2; i++) {
  if (velData[i] === 0x90) {
    if (velData[i + 1] === 60) velMin = velData[i + 2];
    if (velData[i + 1] === 62) velMax = velData[i + 2];
  }
}
assert.equal(velMin, 1, "Velocity clamped to min 1");
assert.equal(velMax, 127, "Velocity clamped to max 127");

// --- Default velocity ---

// Default velocity (from note factory = 80)
const defVelArr = makeArrangement({
  right: [note("dv", 60, 0, 1, undefined)],
});
const defVelResult = writeArrangementMidi(song, defVelArr);
const defVelChunks = findAllChunks(defVelResult);
const defVelData = defVelChunks[1].data;

let defVel = null;
for (let i = 0; i < defVelData.length - 2; i++) {
  if (defVelData[i] === 0x90 && defVelData[i + 1] === 60) {
    defVel = defVelData[i + 2];
    break;
  }
}
assert.equal(defVel, 80, "Default velocity from note factory is 80");

// When note has no velocity at all, midi-writer uses ?? 72 internally.
// Test explicit velocity 72
const expVelArr = makeArrangement({
  right: [note("ev", 60, 0, 1, 72)],
});
const expVelResult = writeArrangementMidi(song, expVelArr);
const expVelChunks = findAllChunks(expVelResult);
const expVelData = expVelChunks[1].data;

let expVel = null;
for (let i = 0; i < expVelData.length - 2; i++) {
  if (expVelData[i] === 0x90 && expVelData[i + 1] === 60) {
    expVel = expVelData[i + 2];
    break;
  }
}
assert.equal(expVel, 72, "Explicit velocity 72 preserved");

// --- Duration at least 1 tick ---

const zeroDurArr = makeArrangement({
  right: [note("z", 64, 0, 0)],
});
const zeroDurResult = writeArrangementMidi(song, zeroDurArr);
const zeroDurChunks = findAllChunks(zeroDurResult);
// Just verify the track has note events (Note On and Note Off)
const zeroDurData = zeroDurChunks[1].data;
let zeroDurNoteOns = 0;
let zeroDurNoteOffs = 0;
for (let i = 0; i < zeroDurData.length - 2; i++) {
  if ((zeroDurData[i] & 0xf0) === 0x90 && zeroDurData[i + 2] > 0) zeroDurNoteOns++;
  if ((zeroDurData[i] & 0xf0) === 0x80) zeroDurNoteOffs++;
}
assert.equal(zeroDurNoteOns, 1, "One Note On for zero-duration note");
assert.ok(zeroDurNoteOffs >= 1, "At least one Note Off for zero-duration note");

// --- Multiple notes in order ---

const multiArr = makeArrangement({
  right: [
    note("m1", 60, 0, 1),
    note("m2", 62, 1, 1),
    note("m3", 64, 2, 1),
  ],
});
const multiResult = writeArrangementMidi(song, multiArr);
const multiChunks = findAllChunks(multiResult);
const multiData = multiChunks[1].data;

const noteOnPitches = [];
for (let i = 0; i < multiData.length - 2; i++) {
  if ((multiData[i] & 0xf0) === 0x90) {
    noteOnPitches.push(multiData[i + 1]);
  }
}
assert.deepEqual(noteOnPitches, [60, 62, 64], "Notes appear in correct pitch order");

// --- Negative start beat clamped to 0 ---

const negBeatArr = makeArrangement({
  right: [note("n", 64, -5, 1)],
});
const negBeatResult = writeArrangementMidi(song, negBeatArr);
assert.ok(negBeatResult instanceof Uint8Array, "Negative start beat does not crash");

// --- End of track marker on each track ---

const eotChunks = findAllChunks(result);
for (let i = 0; i < eotChunks.length; i++) {
  const data = eotChunks[i].data;
  // Search for end of track: FF 2F 00
  let foundEOT = false;
  for (let j = 0; j < data.length - 2; j++) {
    if (data[j] === 0xff && data[j + 1] === 0x2f && data[j + 2] === 0x00) {
      foundEOT = true;
      break;
    }
  }
  assert.ok(foundEOT, `Track ${i} ends with End of Track marker`);
}

// --- Track name meta events ---

const tempoTrack = chunks[0];
const tempoData = tempoTrack.data;
// Check for track name "Tempo" (FF 03 len "Tempo")
let foundTempoName = false;
for (let j = 0; j < tempoData.length - 5; j++) {
  if (tempoData[j] === 0xff && tempoData[j + 1] === 0x03) {
    const len = tempoData[j + 2];
    const name = String.fromCharCode(...tempoData.slice(j + 3, j + 3 + len));
    if (name === "Tempo") foundTempoName = true;
    break;
  }
}
assert.ok(foundTempoName, "Tempo track has 'Tempo' name");

// --- Time signature event ---

let foundTimeSig = false;
for (let j = 0; j < tempoData.length - 6; j++) {
  if (tempoData[j] === 0xff && tempoData[j + 1] === 0x58 && tempoData[j + 2] === 0x04) {
    foundTimeSig = true;
    assert.equal(tempoData[j + 3], 4, "Time signature numerator: 4");
    assert.equal(tempoData[j + 4], 2, "Time signature denominator power: 2 (=4)");
    break;
  }
}
assert.ok(foundTimeSig, "Time signature event present");

// --- BPM from song tempoEvents ---

const songCustomBpm = makeSong({ tempoEvents: [{ beat: 0, bpm: 96 }] });
const customBpmResult = writeArrangementMidi(songCustomBpm, arr);
const customBpmChunks = findAllChunks(customBpmResult);
const customBpmData = customBpmChunks[0].data;

// Extract tempo: FF 51 03 <3 bytes microseconds per beat>
let foundTempo = false;
for (let j = 0; j < customBpmData.length - 5; j++) {
  if (customBpmData[j] === 0xff && customBpmData[j + 1] === 0x51) {
    foundTempo = true;
    const mpb = (customBpmData[j + 3] << 16) | (customBpmData[j + 4] << 8) | customBpmData[j + 5];
    const bpm = Math.round(60000000 / mpb);
    assert.equal(bpm, 96, "BPM from tempoEvents");
    break;
  }
}
assert.ok(foundTempo, "Tempo event present");

// --- BPM defaults to 120 ---

const songNoBpm = makeSong({ tempoEvents: undefined });
const noBpmResult = writeArrangementMidi(songNoBpm, arr);
const noBpmChunks = findAllChunks(noBpmResult);
const noBpmData = noBpmChunks[0].data;
for (let j = 0; j < noBpmData.length - 5; j++) {
  if (noBpmData[j] === 0xff && noBpmData[j + 1] === 0x51) {
    const mpb = (noBpmData[j + 3] << 16) | (noBpmData[j + 4] << 8) | noBpmData[j + 5];
    const bpm = Math.round(60000000 / mpb);
    assert.equal(bpm, 120, "Default BPM 120 when no tempoEvents");
    break;
  }
}

// --- Time signature defaults ---

const songNoTs = makeSong({ timeSignature: undefined });
const noTsResult = writeArrangementMidi(songNoTs, arr);
const noTsChunks = findAllChunks(noTsResult);
const noTsData = noTsChunks[0].data;
let foundDefaultTs = false;
for (let j = 0; j < noTsData.length - 5; j++) {
  if (noTsData[j] === 0xff && noTsData[j + 1] === 0x58) {
    foundDefaultTs = true;
    assert.equal(noTsData[j + 3], 4, "Default time signature numerator: 4");
    break;
  }
}
assert.ok(foundDefaultTs, "Default time signature present");

console.log("MIDI writer tests passed.");
