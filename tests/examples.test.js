import assert from "node:assert/strict";
import { EXAMPLES, findExample, noteNameToPitch } from "../apps/web/src/examples.js";
import { parseMidi } from "../apps/web/src/midi.js";

assert.equal(noteNameToPitch("C4"), 60);
assert.equal(noteNameToPitch("A0"), 21);
assert.equal(noteNameToPitch("D#5"), 75);
assert.equal(noteNameToPitch("Bb3"), 58);
assert.throws(() => noteNameToPitch("H4"));

assert.ok(EXAMPLES.length >= 4, "the start screen offers several pieces");
const ids = new Set();
for (const example of EXAMPLES) {
  assert.ok(!ids.has(example.id), `unique id ${example.id}`);
  ids.add(example.id);
  assert.ok(example.title && example.author && example.hint);
  assert.ok([1, 2, 3].includes(example.level));
  const bytes = example.createMidi();
  const song = parseMidi(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength), `${example.title}.mid`);
  const notes = song.tracks.flatMap((track) => track.notes ?? []);
  assert.ok(notes.length > 8, `${example.id} has notes`);
  for (const note of notes) {
    assert.ok(note.pitch >= 21 && note.pitch <= 108, `${example.id} pitch in piano range`);
  }
}

// The first piece is the gentlest: one star.
assert.equal(EXAMPLES[0].level, 1);
assert.equal(findExample("ode")?.title, "Ода к радости");
assert.equal(findExample("nope"), null);

// К Элизе is in 3/8.
const elise = parseMidi(findExample("elise").createMidi().buffer, "elise.mid");
assert.equal(elise.timeSignature?.numerator ?? elise.meterEvents?.[0]?.numerator, 3);

console.log("Examples tests passed.");
