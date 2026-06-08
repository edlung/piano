import assert from "node:assert/strict";
import { createFaithfulArrangement } from "../apps/web/src/arrangement.js";
import { parseMidi } from "../apps/web/src/midi.js";
import { writeArrangementMidi } from "../apps/web/src/midi-writer.js";

const midi = makeSimpleMidi();
const song = parseMidi(midi.buffer, "fixture.mid");
const arrangement = createFaithfulArrangement(song);
const exported = writeArrangementMidi(song, arrangement);
const exportedSong = parseMidi(exported.buffer, "fixture-mapped.mid");

assert.equal(song.title, "fixture");
assert.equal(song.ticksPerBeat, 480);
assert.equal(song.notes.length, 4);
assert.equal(song.tempoEvents[0].bpm, 120);
assert.ok(arrangement.rightHand.length >= 2);
assert.ok(arrangement.leftHand.length >= 1);
assert.ok(arrangement.practiceChunks.length >= 1);
assert.equal(exportedSong.format, 1);
assert.equal(exportedSong.tracks.length, 3);
assert.equal(exportedSong.notes.length, arrangement.rightHand.length + arrangement.leftHand.length);

console.log("MIDI parser and faithful arrangement tests passed.");

function makeSimpleMidi() {
  const header = [
    ...ascii("MThd"),
    0x00, 0x00, 0x00, 0x06,
    0x00, 0x01,
    0x00, 0x02,
    0x01, 0xe0,
  ];
  const tempoTrack = track([
    0x00, 0xff, 0x51, 0x03, 0x07, 0xa1, 0x20,
    0x00, 0xff, 0x58, 0x04, 0x04, 0x02, 0x18, 0x08,
    0x00, 0xff, 0x2f, 0x00,
  ]);
  const notesTrack = track([
    0x00, 0x90, 60, 80,
    0x83, 0x60, 0x80, 60, 0,
    0x00, 0x90, 64, 80,
    0x83, 0x60, 0x80, 64, 0,
    0x00, 0x90, 67, 80,
    0x83, 0x60, 0x80, 67, 0,
    0x00, 0x90, 48, 78,
    0x87, 0x40, 0x80, 48, 0,
    0x00, 0xff, 0x2f, 0x00,
  ]);
  return new Uint8Array([...header, ...tempoTrack, ...notesTrack]);
}

function track(events) {
  return [
    ...ascii("MTrk"),
    (events.length >>> 24) & 0xff,
    (events.length >>> 16) & 0xff,
    (events.length >>> 8) & 0xff,
    events.length & 0xff,
    ...events,
  ];
}

function ascii(value) {
  return [...value].map((char) => char.charCodeAt(0));
}
