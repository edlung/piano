/**
 * Tutor + exercises panel tests (D1 followup).
 *
 * tutor.js and exercise-generator.js already hold every pure rule; this
 * module is only the DOM glue, which used to be reachable only by driving
 * the real sidebar. The two panels are checked together — updateTutorUi()
 * always delegates to the exercise list — against fake elements instead.
 */

import assert from "node:assert/strict";
import { createTutorPanel } from "../apps/web/src/tutor-panel.js";

function fakeElement() {
  return { textContent: "", className: "", disabled: false, hidden: false, value: "" };
}

function makeNote(id, pitch, startBeat, durationBeats, hand) {
  return { id, pitch, startBeat, durationBeats, velocity: 74, source: "fixture", hand };
}

/** Same shape tests/exercise-generator.test.js uses to earn a real exercise. */
function makeChunkProgress(missedNoteIds) {
  const problemNotes = {};
  for (const noteId of missedNoteIds) {
    problemNotes[noteId] = {
      missCount: 3,
      firstMissedAt: "2026-01-01T00:00:00Z",
      lastMissedAt: "2026-01-01T00:00:00Z",
      totalTimingError: 0,
      timingCount: 0,
    };
  }
  return { attempts: 5, bestAccuracy: 65, bestTempoPercent: 60, mastered: false, problemNotes };
}

function setUp({ chunkProgress = {}, arrangement = null } = {}) {
  const elements = {
    tutorMessage: fakeElement(),
    focusChunk: fakeElement(),
    exerciseList: fakeElement(),
    exerciseItems: { ...fakeElement(), innerHTML: "", appended: [], append(...nodes) { this.appended.push(...nodes); } },
    chunkSelect: fakeElement(),
    handModeSelect: fakeElement(),
    modeSelect: fakeElement(),
  };
  const state = { beatAtStart: 0 };
  const doc = { arrangement: arrangement ?? null };
  const practice = { progress: { chunks: chunkProgress } };
  const calls = { updateHarmonyUi: 0, updateProgressUi: 0, draw: 0, startPlayback: 0, setTempoPercent: null, setLoopEnabled: null };
  const panel = createTutorPanel({
    state,
    elements,
    doc,
    practice,
    selectedChunk: () => ({ id: "chunk-1", name: "1", startBeat: 0, endBeat: 4 }),
    updateHarmonyUi: () => { calls.updateHarmonyUi += 1; },
    updateProgressUi: () => { calls.updateProgressUi += 1; },
    setTempoPercent: (percent) => { calls.setTempoPercent = percent; },
    setLoopEnabled: (enabled) => { calls.setLoopEnabled = enabled; },
    startPlayback: async () => { calls.startPlayback += 1; },
    draw: () => { calls.draw += 1; },
  });
  return { elements, state, doc, practice, panel, calls };
}

const RIGHT_HAND = [
  makeNote("r1", 60, 0, 1, "right"),
  makeNote("r2", 64, 1, 1, "right"),
  makeNote("r3", 67, 2, 1, "right"),
];
const ARRANGEMENT = {
  rightHand: RIGHT_HAND,
  leftHand: [],
  practiceChunks: [{ id: "chunk-1", name: "1", startBeat: 0, endBeat: 4 }],
};

// --- update(): message, focusChunk, and an empty exercise list -----------

{
  const { elements, panel } = setUp({ arrangement: ARRANGEMENT });
  panel.update();
  assert.ok(elements.tutorMessage.textContent.includes("1"), "the one chunk, never attempted, is the recommendation");
  assert.equal(elements.focusChunk.disabled, false, "there is something to recommend");
  assert.equal(elements.exerciseList.hidden, true, "attempts < 2 earns no exercises yet");
}

{
  // No arrangement at all: the exercise list hides without looking at progress.
  const { elements, panel } = setUp({ arrangement: null });
  panel.update();
  assert.equal(elements.exerciseList.hidden, true);
}

// --- selectFocus(): jumps to the recommended chunk and re-renders --------

{
  const { elements, state, practice, panel, calls } = setUp({ arrangement: ARRANGEMENT });
  practice.progress.chunks["chunk-1"] = { attempts: 1, bestAccuracy: 20, mastered: false };
  panel.selectFocus();
  assert.equal(elements.chunkSelect.value, "chunk-1");
  assert.equal(state.beatAtStart, 0);
  assert.equal(calls.updateHarmonyUi, 1);
  assert.equal(calls.updateProgressUi, 1);
  assert.equal(calls.draw, 1);
  assert.ok(elements.tutorMessage.textContent.includes("1"), "update() ran as part of selecting focus");
}

{
  // Already mastered: nothing to recommend, selectFocus is a no-op.
  const { elements, practice, panel, calls } = setUp({ arrangement: ARRANGEMENT });
  practice.progress.chunks["chunk-1"] = { attempts: 10, bestAccuracy: 99, mastered: true };
  panel.selectFocus();
  assert.equal(elements.chunkSelect.value, "", "never touched");
  assert.equal(calls.draw, 0);
}

// --- startExercise(): applies tempo/hand-mode/loop and starts playback ---

{
  const { elements, state, panel, calls } = setUp({ arrangement: ARRANGEMENT });
  const exercise = {
    type: "isolation",
    label: "Переход 60→64",
    chunkId: "chunk-1",
    recommendedTempo: 55,
    recommendedHandMode: "right",
    recommendedLoops: 3,
  };
  panel.startExercise(exercise);
  assert.equal(elements.chunkSelect.value, "chunk-1", "the exercise named a chunk to jump to");
  assert.equal(state.beatAtStart, 0);
  assert.equal(calls.setTempoPercent, 55);
  assert.equal(elements.handModeSelect.value, "right");
  assert.equal(calls.setLoopEnabled, true, "3 loops means looping is on");
  assert.equal(elements.modeSelect.value, "practice");
  assert.equal(calls.updateHarmonyUi, 1);
  assert.equal(calls.updateProgressUi, 1);
  assert.equal(calls.draw, 1);
  assert.equal(calls.startPlayback, 1);
}

{
  // Without a document, starting is a no-op instead of a crash.
  const { panel, calls } = setUp({ arrangement: null });
  panel.startExercise({ recommendedTempo: 80, recommendedHandMode: "both", recommendedLoops: 1 });
  assert.equal(calls.startPlayback, 0);
}

{
  // A single recommended loop turns looping off, not on.
  const { calls, panel } = setUp({ arrangement: ARRANGEMENT });
  panel.startExercise({ recommendedTempo: 100, recommendedHandMode: "both", recommendedLoops: 1 });
  assert.equal(calls.setLoopEnabled, false);
}

// --- update() actually renders a real exercise, once one is earned -------

{
  // updateExercises() builds DOM nodes by hand; a minimal document stub is
  // enough to prove it runs the real exercise-generator output through to
  // the sidebar, start button included.
  const created = [];
  globalThis.document = /** @type {any} */ ({
    createElement(tag) {
      const node = {
        tag,
        className: "",
        textContent: "",
        children: [],
        append(...kids) {
          this.children.push(...kids);
        },
        setAttribute() {},
        addEventListener(type, handler) {
          node._onClick = handler;
        },
      };
      created.push(node);
      return node;
    },
  });
  try {
    const chunkProgress = makeChunkProgress(["r2"]); // missed 3 times -> an interval exercise
    const { elements, panel } = setUp({ chunkProgress: { "chunk-1": chunkProgress }, arrangement: ARRANGEMENT });
    elements.exerciseItems.innerHTML = "set-by-updateExercises"; // overwritten, not appended to
    panel.update();
    assert.equal(elements.exerciseList.hidden, false, "a real exercise was earned");
    assert.equal(elements.exerciseItems.innerHTML, "", "the old list was cleared before rendering");
    // The low-confidence miss earns an isolation exercise, and the chunk's
    // own low accuracy/tempo earns a tempo-ramp one alongside it.
    const startButtons = created.filter((node) => node.tag === "button");
    assert.equal(startButtons.length, 2);
    assert.deepEqual(startButtons.map((btn) => btn.textContent), ["Старт", "Старт"]);
    assert.equal(elements.exerciseItems.appended.length, 2, "one row per exercise");
  } finally {
    delete globalThis.document;
  }
}

console.log("Tutor panel tests passed.");
