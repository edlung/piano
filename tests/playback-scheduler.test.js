import assert from "node:assert/strict";
import { notesDueSince } from "../apps/web/src/playback-scheduler.js";

const notes = [
  { id: "past", startBeat: 4 },
  { id: "at-seek", startBeat: 16 },
  { id: "next", startBeat: 16.25 },
  { id: "later", startBeat: 18 },
];

assert.deepEqual(
  notesDueSince(notes, 15.999, 16, new Set()).map((note) => note.id),
  ["at-seek"],
);

assert.deepEqual(
  notesDueSince(notes, 16, 16.3, new Set()).map((note) => note.id),
  ["next"],
);

assert.deepEqual(
  notesDueSince(notes, 15.999, 16.3, new Set(["at-seek"])).map((note) => note.id),
  ["next"],
);

assert.deepEqual(
  notesDueSince(notes, 4, 16, new Set()).map((note) => note.id),
  ["at-seek"],
);

console.log("Playback scheduler tests passed.");
