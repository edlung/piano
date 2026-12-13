/**
 * Unit tests for the audio transport (D3).
 *
 * Covers the acceptance criteria for transport: pause/stop/seek cancel pending
 * events and sounding voices (via the generation token), a UI delay inside the
 * lookahead window does not change the schedule, and a longer delay does not
 * produce a burst of accumulated notes.
 */

import assert from "node:assert/strict";
import { createTimeMap } from "../apps/web/src/musical-time.js";
import {
  DEFAULT_AUTO_PAUSE_SEC,
  DEFAULT_LOOKAHEAD_SEC,
  createTransport,
} from "../apps/web/src/transport.js";

const steadyMap = createTimeMap({ tempoEvents: [{ beat: 0, bpm: 120 }] });

/** Four quarter notes, one per beat, at 120 bpm → one note every 0.5 s. */
function quarterNotes(count = 8, { from = 0 } = {}) {
  return Array.from({ length: count }, (_, index) => ({
    id: `n${index}`,
    pitch: 60 + index,
    startBeat: from + index,
    durationBeats: 1,
    velocity: 70,
  }));
}

function ids(events) {
  return events.map((event) => event.note.id);
}

// ---------------------------------------------------------------------------
// Lookahead: events are scheduled ahead of the clock, exactly once each
// ---------------------------------------------------------------------------

{
  const transport = createTransport({ timeMap: steadyMap, lookaheadSec: 0.12 });
  transport.setNotes(quarterNotes());
  transport.start({ beat: 0, now: 10 });

  // The first tick sees the window [0 beat, 0.24 beat] → only the note at 0.
  const first = transport.tick(10);
  assert.deepEqual(ids(first.events), ["n0"]);
  assert.equal(first.events[0].time, 10);
  assert.equal(first.events[0].durationSec, 0.5);
  assert.equal(first.generation, transport.generation);

  // Ticking again without time passing schedules nothing twice.
  assert.deepEqual(ids(transport.tick(10).events), []);
  assert.deepEqual(ids(transport.tick(10.1).events), []);

  // At 10.4 s the window reaches 0.52 beat before beat 1 (t = 10.5).
  assert.deepEqual(ids(transport.tick(10.4).events), ["n1"]);
  const scheduledTime = transport.timeAtBeat(1);
  assert.ok(Math.abs(scheduledTime - 10.5) < 1e-9);

  // The note is scheduled before it should sound — that is the point.
  assert.ok(scheduledTime > 10.4);
}

// ---------------------------------------------------------------------------
// A UI delay inside the lookahead window does not change the schedule
// ---------------------------------------------------------------------------

{
  const even = createTransport({ timeMap: steadyMap, lookaheadSec: 0.12 });
  even.setNotes(quarterNotes());
  even.start({ beat: 0, now: 0 });
  const evenTimes = [];
  for (let now = 0; now <= 2; now += 1 / 60) {
    for (const event of even.tick(now).events) {
      evenTimes.push([event.note.id, round(event.time)]);
    }
  }

  const jittery = createTransport({ timeMap: steadyMap, lookaheadSec: 0.12 });
  jittery.setNotes(quarterNotes());
  jittery.start({ beat: 0, now: 0 });
  const jitteryTimes = [];
  // Frames land irregularly but never further apart than the lookahead window.
  const gaps = [0.1, 0.02, 0.11, 0.05, 0.119, 0.03, 0.1, 0.09, 0.11, 0.04, 0.1, 0.1,
    0.08, 0.11, 0.05, 0.1, 0.11, 0.06, 0.1, 0.1, 0.1, 0.1, 0.1, 0.1, 0.1];
  let now = 0;
  for (const gap of gaps) {
    for (const event of jittery.tick(now).events) {
      jitteryTimes.push([event.note.id, round(event.time)]);
    }
    now += gap;
  }

  assert.deepEqual(jitteryTimes, evenTimes.slice(0, jitteryTimes.length));
  // Every onset falls on its musical position regardless of frame timing.
  for (const [id, time] of jitteryTimes) {
    const index = Number(id.slice(1));
    assert.ok(Math.abs(time - index * 0.5) < 1e-9, `${id} scheduled at ${time}`);
  }
}

// ---------------------------------------------------------------------------
// Pause, stop and seek bump the generation and stop producing events
// ---------------------------------------------------------------------------

{
  const transport = createTransport({ timeMap: steadyMap, lookaheadSec: 0.12 });
  transport.setNotes(quarterNotes());
  const startGeneration = transport.start({ beat: 0, now: 0 });
  transport.tick(0);

  const paused = transport.pause(0.75);
  assert.ok(paused.generation > startGeneration, "pause invalidates pending events");
  assert.equal(paused.beat, 1.5);
  assert.equal(transport.paused, true);
  assert.equal(transport.playing, false);
  assert.deepEqual(ids(transport.tick(0.8).events), [], "a paused transport schedules nothing");
  assert.equal(transport.currentBeat(5), 1.5, "the paused beat is held, the clock is not read");

  const resumeGeneration = transport.resume(10);
  assert.ok(resumeGeneration > paused.generation);
  assert.equal(transport.playing, true);
  // Resume continues from the paused beat, not from where the clock drifted.
  assert.equal(round(transport.currentBeat(10)), 1.5);
  // Beat 2 is 0.25 s away — further than the lookahead window, so not yet.
  assert.deepEqual(ids(transport.tick(10).events), []);
  assert.deepEqual(ids(transport.tick(10.2).events), ["n2"]);
  assert.equal(round(transport.timeAtBeat(2)), 10.25);

  const seekGeneration = transport.seek(4, 10);
  assert.ok(seekGeneration > resumeGeneration, "seek invalidates pending events");
  assert.equal(round(transport.currentBeat(10)), 4);
  assert.deepEqual(ids(transport.tick(10).events), ["n4"], "scheduling restarts at the seek target");

  const stopGeneration = transport.stop();
  assert.ok(stopGeneration > seekGeneration);
  assert.equal(transport.playing, false);
  assert.equal(transport.paused, false);
  assert.equal(transport.currentBeat(99), 0);
  assert.deepEqual(ids(transport.tick(11).events), []);
}

// ---------------------------------------------------------------------------
// Seeking backwards replays the notes after the new position
// ---------------------------------------------------------------------------

{
  const transport = createTransport({ timeMap: steadyMap, lookaheadSec: 0.12 });
  transport.setNotes(quarterNotes());
  transport.start({ beat: 4, now: 0 });
  assert.deepEqual(ids(transport.tick(0).events), ["n4"]);
  transport.seek(1, 0);
  assert.deepEqual(ids(transport.tick(0).events), ["n1"]);
}

// ---------------------------------------------------------------------------
// Another clock takes over: the position, the count-in and a pause stay
// ---------------------------------------------------------------------------

{
  const transport = createTransport({ timeMap: steadyMap, lookaheadSec: 0.12 });
  transport.setNotes(quarterNotes());
  transport.start({ beat: 4, now: 100, countInBeats: 4 });
  const before = transport.generation;
  assert.deepEqual(transport.tick(100).clicks.map((click) => click.beat), [0]);

  // 0.25 s into the count-in the same moment is called 7 on the new clock.
  assert.ok(transport.rebase(100.25, 7) > before, "events of the old clock are void");
  assert.equal(round(transport.currentBeat(7)), 0.5);
  assert.equal(transport.startBeat, 4, "unlike a seek, the start does not move");
  assert.equal(transport.isCountingIn(7), true);
  const heard = [];
  for (const now of [7, 7.5, 8, 8.5, 8.7]) heard.push(...transport.tick(now).events);
  assert.deepEqual(ids(heard), ["n4"], "no note of the count-in bar is played");
  assert.equal(round(heard[0].time), 8.75, "3.5 beats after the switch");

  transport.pause(9.25);
  transport.rebase(9.25, 300);
  assert.equal(transport.paused, true);
  assert.equal(round(transport.currentBeat(400)), 5, "a pause holds its beat");
}

// ---------------------------------------------------------------------------
// Tempo scale: position is preserved, pending events are invalidated
// ---------------------------------------------------------------------------

{
  const transport = createTransport({ timeMap: steadyMap, lookaheadSec: 0.12 });
  transport.setNotes(quarterNotes());
  transport.start({ beat: 0, now: 0 });
  transport.tick(0);

  const before = transport.generation;
  transport.setTempoScale(0.5, 1);   // 50 % — one beat now takes 1 s
  assert.ok(transport.generation > before, "a tempo change invalidates pending events");
  assert.equal(round(transport.currentBeat(1)), 2, "the beat position survives the change");
  assert.equal(round(transport.currentBeat(2)), 3, "and advances at half speed");

  // Durations follow the scaled clock: one beat at 120 bpm at 50 % = 1 s,
  // and the notes after the change are still scheduled in order.
  const scaled = [];
  for (let now = 1; now <= 2.05; now += 0.1) {
    for (const event of transport.tick(now).events) {
      scaled.push([event.note.id, round(event.time), round(event.durationSec)]);
    }
  }
  assert.deepEqual(scaled, [
    ["n2", 1, 1],
    ["n3", 2, 1],
  ]);

  // Setting the same scale again is a no-op, so idle frames do not cancel audio.
  const stable = transport.generation;
  transport.setTempoScale(0.5, 2.05);
  assert.equal(transport.generation, stable);
}

// ---------------------------------------------------------------------------
// Tempo map changes inside the document are honoured
// ---------------------------------------------------------------------------

{
  const map = createTimeMap({
    tempoEvents: [
      { beat: 0, bpm: 120 },  // 0.5 s per beat
      { beat: 2, bpm: 60 },   // 1.0 s per beat
    ],
  });
  const transport = createTransport({ timeMap: map, lookaheadSec: 0.12 });
  transport.setNotes(quarterNotes(5));
  transport.start({ beat: 0, now: 0 });

  assert.equal(round(transport.timeAtBeat(2)), 1);
  assert.equal(round(transport.timeAtBeat(3)), 2);
  assert.equal(round(transport.beatAtTime(2)), 3);

  const seen = [];
  for (let now = 0; now <= 4; now += 0.05) {
    for (const event of transport.tick(now).events) {
      seen.push([event.note.id, round(event.time), round(event.durationSec)]);
    }
  }
  assert.deepEqual(seen, [
    ["n0", 0, 0.5],
    ["n1", 0.5, 0.5],
    ["n2", 1, 1],      // the slower section: a quarter note lasts 1 s
    ["n3", 2, 1],
    ["n4", 3, 1],
  ]);
}

// ---------------------------------------------------------------------------
// A gap longer than the lookahead window drops the backlog instead of bursting
// ---------------------------------------------------------------------------

{
  const transport = createTransport({
    timeMap: steadyMap,
    lookaheadSec: 0.12,
    autoPauseSec: 10,       // keep playing, only reanchoring is under test
  });
  transport.setNotes(quarterNotes(16));
  transport.start({ beat: 0, now: 0 });
  transport.tick(0);

  // The main thread was blocked for 2 s — eight beats of music.
  const late = transport.tick(2);
  assert.equal(late.reanchored, true);
  assert.equal(late.autoPaused, false);
  assert.ok(late.skippedNotes >= 3, `backlog reported as skipped (${late.skippedNotes})`);
  assert.ok(late.events.length <= 1, "no burst of accumulated notes");
  for (const event of late.events) {
    assert.ok(event.time >= 2 - 1e-9, "nothing is scheduled in the past");
    assert.ok(event.beat >= 3.9, "scheduling continues at the clock position");
  }
  assert.equal(transport.playing, true);
  assert.equal(round(transport.currentBeat(2)), 4);
}

// ---------------------------------------------------------------------------
// A long stall auto-pauses at the beat the music had reached
// ---------------------------------------------------------------------------

{
  const transport = createTransport({ timeMap: steadyMap, lookaheadSec: 0.12, autoPauseSec: 0.5 });
  transport.setNotes(quarterNotes(16));
  transport.start({ beat: 0, now: 0 });
  transport.tick(0.1);

  const stalled = transport.tick(30);
  assert.equal(stalled.autoPaused, true);
  assert.deepEqual(stalled.events, []);
  assert.equal(round(stalled.beat), 0.2, "paused where the music actually was");
  assert.equal(transport.paused, true);
  assert.equal(transport.playing, false);

  // Resuming after the stall continues from that beat, in order: the note at
  // beat 0 already sounded before the stall and is not replayed.
  transport.resume(30);
  assert.deepEqual(ids(transport.tick(30).events), []);
  assert.deepEqual(ids(transport.tick(30.3).events), ["n1"]);
  assert.equal(round(transport.timeAtBeat(1)), 30.4);
}

assert.ok(DEFAULT_LOOKAHEAD_SEC > 0 && DEFAULT_LOOKAHEAD_SEC <= 0.25);
assert.ok(DEFAULT_AUTO_PAUSE_SEC > DEFAULT_LOOKAHEAD_SEC);

// ---------------------------------------------------------------------------
// Count-in, note-list changes and the chunk-end cap
// ---------------------------------------------------------------------------

{
  const transport = createTransport({ timeMap: steadyMap, lookaheadSec: 0.12 });
  transport.setNotes(quarterNotes());
  transport.start({ beat: 2, now: 0, countInBeats: 4 });

  assert.equal(transport.isCountingIn(0), true);
  assert.equal(round(transport.currentBeat(0)), -2);
  assert.equal(round(transport.countInRemainingBeats(0)), 4);

  // Nothing before the start beat is scheduled during the count-in, and the
  // count-in itself is just the clock running below the start beat.
  const duringCountIn = [];
  for (let now = 0; now <= 2.05; now += 0.1) {
    for (const event of transport.tick(now).events) {
      duringCountIn.push([event.note.id, round(event.time)]);
    }
  }
  assert.equal(transport.isCountingIn(1.9), true);
  assert.equal(transport.isCountingIn(2), false);
  assert.deepEqual(duringCountIn, [["n2", 2]]);
}

{
  const transport = createTransport({ timeMap: steadyMap, lookaheadSec: 0.12 });
  transport.setNotes(quarterNotes());
  transport.start({ beat: 0, now: 0 });
  transport.tick(0);

  // A chunk that ends at beat 2 never schedules note 2 or later.
  const seen = [];
  for (let now = 0; now <= 2; now += 0.05) {
    seen.push(...ids(transport.tick(now, { maxBeat: 2 }).events));
  }
  assert.deepEqual(seen, ["n1"]);

  // Replacing the note list invalidates pending events (hands, transpose, edit).
  const before = transport.generation;
  const after = transport.setNotes(quarterNotes(8).map((note) => ({ ...note, pitch: note.pitch + 12 })));
  assert.ok(after > before);
  const resumedTick = transport.tick(2.05, { maxBeat: 8 });
  assert.equal(resumedTick.generation, after);
  assert.equal(resumedTick.autoPaused, false);
}

// Unusable notes never reach the schedule.
{
  const transport = createTransport({ timeMap: steadyMap });
  transport.setNotes([
    { id: "bad", pitch: 60, startBeat: Number.NaN, durationBeats: 1 },
    { id: "good", pitch: 60, startBeat: 0, durationBeats: 1 },
  ]);
  transport.start({ beat: 0, now: 0 });
  assert.deepEqual(ids(transport.tick(0).events), ["good"]);
}

// ---------------------------------------------------------------------------
// An initial rest, and a note held across the chunk boundary
// ---------------------------------------------------------------------------

{
  const transport = createTransport({ timeMap: steadyMap, lookaheadSec: 0.12 });
  // The piece opens with a rest: nothing sounds for the first three beats.
  transport.setNotes([
    { id: "first", pitch: 60, startBeat: 3, durationBeats: 1, velocity: 70 },
    { id: "long", pitch: 64, startBeat: 3.5, durationBeats: 6, velocity: 70 },
  ]);
  transport.start({ beat: 0, now: 0 });

  const seen = [];
  for (let now = 0; now <= 2.1; now += 0.05) {
    for (const event of transport.tick(now, { maxBeat: 4 }).events) {
      seen.push([event.note.id, round(event.time), round(event.durationSec)]);
    }
  }

  // Both onsets fall inside the chunk; the rest is simply silence, not an
  // offset the scheduler has to invent.
  assert.deepEqual(seen, [
    ["first", 1.5, 0.5],
    // Held across the chunk end at beat 4: scheduled once, with its full length.
    ["long", 1.75, 3],
  ]);
  assert.equal(round(transport.timeAtBeat(3)), 1.5);
}

// ---------------------------------------------------------------------------
// Metronome clicks are scheduled ahead on the audio clock, like note onsets
// ---------------------------------------------------------------------------

{
  const transport = createTransport({ timeMap: steadyMap, lookaheadSec: 0.12, autoPauseSec: 10 });
  transport.setNotes([]);
  transport.start({ beat: 0, now: 0 });

  // Same lookahead-window shape as notes: the first tick only sees beat 0.
  const first = transport.tick(0);
  assert.deepEqual(first.clicks.map((click) => click.beat), [0]);
  assert.equal(first.clicks[0].time, 0);
  assert.equal(first.clicks[0].accent, true, "beat 0 opens the first bar — accented");

  // Ticking again without time passing does not click the same beat twice.
  assert.deepEqual(transport.tick(0).clicks, []);

  // Stepping the clock in small frames (never further apart than the
  // lookahead window) collects beats 1–4, each exactly on its musical
  // position (0.5 s per beat) rather than at whatever time the tick ran.
  const later = [];
  for (let now = 0; now <= 2.4; now += 0.1) {
    later.push(...transport.tick(now).clicks);
  }
  assert.deepEqual(later.map((click) => click.beat), [1, 2, 3, 4]);
  for (const click of later) {
    assert.ok(Math.abs(click.time - click.beat * 0.5) < 1e-9, `beat ${click.beat} at its own time`);
  }
  // Beat 4 opens the second 4/4 bar — also accented; the beats between are not.
  assert.deepEqual(later.map((click) => click.accent), [false, false, false, true]);
}

{
  // A UI delay inside the lookahead window must not shift when a click
  // sounds — the same guarantee the earlier note test makes.
  const even = createTransport({ timeMap: steadyMap, lookaheadSec: 0.12 });
  even.setNotes([]);
  even.start({ beat: 0, now: 0 });
  const evenClicks = [];
  for (let now = 0; now <= 2; now += 1 / 60) {
    for (const click of even.tick(now).clicks) {
      evenClicks.push([click.beat, round(click.time)]);
    }
  }

  const jittery = createTransport({ timeMap: steadyMap, lookaheadSec: 0.12 });
  jittery.setNotes([]);
  jittery.start({ beat: 0, now: 0 });
  const jitteryClicks = [];
  const gaps = [0.1, 0.02, 0.11, 0.05, 0.119, 0.03, 0.1, 0.09, 0.11, 0.04];
  let now = 0;
  for (const gap of gaps) {
    for (const click of jittery.tick(now).clicks) {
      jitteryClicks.push([click.beat, round(click.time)]);
    }
    now += gap;
  }

  assert.deepEqual(jitteryClicks, evenClicks.slice(0, jitteryClicks.length));
}

{
  // A gap longer than the lookahead window resets the click cursor to the
  // clock position instead of bursting every missed beat at once.
  const transport = createTransport({
    timeMap: steadyMap,
    lookaheadSec: 0.12,
    autoPauseSec: 10,
  });
  transport.setNotes([]);
  transport.start({ beat: 0, now: 0 });
  transport.tick(0);

  const late = transport.tick(2); // 2 s stall = 4 beats missed
  assert.ok(late.clicks.length <= 1, "no burst of accumulated clicks");
  for (const click of late.clicks) {
    assert.ok(click.time >= 2 - 1e-9, "nothing clicks in the past");
  }
}

{
  // Pause/resume/seek reset the click cursor the same way they reset notes,
  // and never re-click a beat that already sounded.
  const transport = createTransport({ timeMap: steadyMap, lookaheadSec: 0.12 });
  transport.setNotes([]);
  transport.start({ beat: 0, now: 0 });
  assert.deepEqual(transport.tick(0).clicks.map((c) => c.beat), [0]);

  transport.pause(0.75); // beat 1.5
  assert.deepEqual(transport.tick(0.8).clicks, [], "a paused transport clicks nothing");

  transport.resume(10); // continues from beat 1.5, not from drifted wall time
  // Beat 2 is 0.25 s away — further than the lookahead window, so not yet.
  assert.deepEqual(transport.tick(10).clicks, []);
  assert.deepEqual(transport.tick(10.2).clicks.map((c) => c.beat), [2]);

  transport.seek(4, 10);
  assert.deepEqual(transport.tick(10).clicks.map((c) => c.beat), [4], "seek restarts clicking at the target");
}

{
  // During a count-in the accent follows the count-in bar — measured back
  // from the beat playback proper starts on, not the document's bars — and
  // clicks stop at the chunk boundary exactly like note onsets do.
  const transport = createTransport({ timeMap: steadyMap, lookaheadSec: 0.12 });
  transport.setNotes([]);
  transport.start({ beat: 2, now: 0, countInBeats: 4 }); // clock starts at beat -2

  const seen = [];
  for (let now = 0; now <= 2.05; now += 0.1) {
    for (const click of transport.tick(now, { maxBeat: 2 }).clicks) {
      seen.push([click.beat, click.accent]);
    }
  }
  // Beats -2, -1, 0, 1 are the count-in bar: -2 is its first beat (accented).
  // Beat 2 is the chunk's maxBeat, exclusive, so it never clicks here.
  assert.deepEqual(seen, [
    [-2, true],
    [-1, false],
    [0, false],
    [1, false],
  ]);
}

console.log("Transport tests passed.");

function round(value) {
  return Math.round(value * 1e9) / 1e9;
}
