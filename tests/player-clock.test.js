/**
 * Unit tests for the player's clock: which clock tells the time and what
 * happens to the music when another one takes over.
 *
 * The browser starts the sound some time after ▶.  Notes and count-in clicks
 * placed before that moment used to be lost, so a start holds the clock until
 * the audio context runs, but not for ever: practice has to work in silence.
 */

import assert from "node:assert/strict";
import { createTimeMap } from "../apps/web/src/musical-time.js";
import { createTransport } from "../apps/web/src/transport.js";

// The module names the page's type, and with it the whole browser code, which
// has its own type gate (see tsconfig.check.tests.json): the name in a variable
// keeps the checker from following.
const CLOCK = "../apps/web/src/player/clock.js";
const { createClock, steadyClock } = await import(CLOCK);

const timeMap = createTimeMap({ tempoEvents: [{ beat: 0, bpm: 120 }] });
const notes = [0, 1, 2, 3].map((startBeat) => ({ id: `n${startBeat}`, pitch: 60 + startBeat, startBeat, durationBeats: 1 }));

/**
 * A page open for `age` seconds whose audio context has not started yet.  Its
 * clock moves evenly, or by `step` seconds at a time.
 */
function page({ age = 35, step = 0 } = {}) {
  const context = { state: "suspended", currentTime: 0 };
  let released = 0;
  const audio = { context, releaseVoices: () => { released += 1; } };
  const transport = createTransport({ timeMap });
  const clock = createClock({
    audio, transport, state: { tempoPercent: 100, flashTimers: new Set() }, doc: { timeMap }, visibleNotes: () => notes,
  });
  let wall = age;
  let sounded = 0;
  performance.now = () => wall * 1000;
  /** Let time pass; the audio clock moves only while the context runs. */
  function pass(seconds) {
    wall += seconds;
    if (context.state !== "running") return;
    // With `step` the clock tells only whole buffers, as some outputs do.
    sounded += seconds;
    context.currentTime = step ? Math.floor(sounded / step + 1e-9) * step : context.currentTime + seconds;
  }
  return {
    clock, transport, context, pass, sounded: () => sounded,
    released: () => released,
    /** Run the scheduler for a while: [what, beat or note, time on the running clock]. */
    listen(seconds) {
      const heard = [];
      for (let step = 0; step <= seconds * 40; step += 1) {
        const { clicks, events } = transport.tick(clock.audioNow());
        heard.push(...clicks.map((click) => ["click", click.beat, Math.round(click.time * 1000) / 1000]));
        heard.push(...events.map((event) => ["note", event.note.id, Math.round(event.time * 1000) / 1000]));
        pass(0.025);
      }
      return heard;
    },
    /** What ▶ does: hold for the sound, then start the transport. */
    play({ beat = 0, countInBeats = 0 } = {}) {
      clock.audioNow();
      clock.holdForSound();
      const now = clock.audioNow();
      clock.syncTransport(now);
      transport.start({ beat, now, countInBeats });
    },
  };
}

const realNow = performance.now;
try {
  // The sound wakes up 400 ms after ▶: the music has not moved, and the first
  // note and the first click are placed at the start of the audio clock.
  {
    const { clock, transport, context, pass, play, listen } = page();
    play({ countInBeats: 4 });
    pass(0.4);
    assert.equal(transport.currentBeat(clock.audioNow()), -4, "the count-in waits with the music");
    assert.equal(clock.clockHeld(), true);
    assert.equal(clock.soundRuns(), false);

    context.state = "running";
    const now = clock.audioNow();
    assert.equal(now, 0, "the audio clock took over");
    assert.equal(clock.clockHeld(), false);
    assert.equal(transport.isCountingIn(now), true);
    // Four beats at 120 take two seconds, and the first note follows them.
    assert.deepEqual(listen(2), [
      ["click", -4, 0], ["click", -3, 0.5], ["click", -2, 1], ["click", -1, 1.5], ["click", 0, 2], ["note", "n0", 2],
    ]);
  }

  // Without a count-in the first note itself is what used to be lost.
  {
    const { clock, context, pass, play, listen } = page();
    play();
    pass(0.4);
    clock.audioNow();
    context.state = "running";
    assert.deepEqual(listen(0.5).filter(([what]) => what === "note"), [["note", "n0", 0], ["note", "n1", 0.5]]);
  }

  // The sound never comes: the music starts on the wall clock after the limit,
  // and the next pass does not wait again.
  {
    const { clock, transport, pass, play } = page();
    play();
    pass(1.4);
    assert.equal(transport.currentBeat(clock.audioNow()), 0);
    pass(0.2);
    assert.equal(transport.currentBeat(clock.audioNow()), 0, "it starts from the beginning, not from where it would be");
    assert.equal(clock.clockHeld(), false);
    pass(0.5);
    assert.equal(transport.currentBeat(clock.audioNow()), 1);
    play();
    pass(0.5);
    assert.equal(transport.currentBeat(clock.audioNow()), 1, "no second wait");
  }

  // A sound that comes after the limit continues the count-in where it is.
  {
    const { clock, transport, context, pass, play } = page();
    play({ countInBeats: 4 });
    pass(1.6);
    clock.audioNow();
    pass(1);
    assert.equal(transport.currentBeat(clock.audioNow()), -2);
    context.state = "running";
    const now = clock.audioNow();
    assert.equal(transport.currentBeat(now), -2);
    assert.equal(transport.isCountingIn(now), true);
    pass(0.5);
    assert.equal(transport.currentBeat(clock.audioNow()), -1);
  }

  // A running context is never held, so a loop has no gap between its passes.
  {
    const { clock, transport, context, pass, play, released } = page();
    context.state = "running";
    clock.audioNow();
    const before = released();
    play();
    assert.equal(clock.clockHeld(), false);
    pass(0.5);
    assert.equal(transport.currentBeat(clock.audioNow()), 1);
    assert.equal(released(), before, "nothing is cut off");
  }

  // A clock that moves by a long buffer: no click and no note falls into the
  // gap between two steps, and a key is judged by the moment it was pressed.
  {
    const { clock, transport, context, pass, play, listen, sounded } = page({ step: 0.16 });
    play({ countInBeats: 4 });
    context.state = "running";
    const heard = listen(4);
    assert.deepEqual(heard.filter(([what]) => what === "click").map(([, beat]) => beat), [-4, -3, -2, -1, 0, 1, 2, 3, 4]);
    assert.deepEqual(heard.filter(([what]) => what === "note").map(([, id]) => id), ["n0", "n1", "n2", "n3"]);
    for (let i = 0; i < 40; i += 1) {
      pass(0.009);
      const off = clock.audioNow() - sounded();
      assert.ok(Math.abs(off) < 0.026, `the clock is ${off} s off`);
      assert.ok(Math.abs(transport.currentBeat(clock.audioNow()) - (sounded() * 2 - 4)) < 0.052);
    }
  }

  // The clock never runs back, stops with the sound and finds the way after it.
  {
    const steady = steadyClock();
    assert.equal(steady(0, 100), 0);
    assert.equal(steady(0.1, 100.1), 0.1);
    assert.ok(Math.abs(steady(0.1, 100.15) - 0.15) < 1e-9, "between two steps");
    assert.equal(steady(0.1, 103), 0.35, "the sound stopped");
    assert.equal(steady(0.2, 103.1), 0.35, "not back");
    assert.equal(steady(0.5, 103.4), 0.5, "the pause is not made up for");
    // A stutter of 50 ms is given back within a second.
    let last = 0.5;
    for (let i = 1; i <= 100; i += 1) {
      const now = steady(0.5 + i / 100, 103.45 + i / 100);
      assert.ok(now >= last);
      last = now;
    }
    assert.ok(Math.abs(last - 1.5) < 0.001, `still ${last - 1.5} s ahead`);
    assert.equal(steady(0, 110), 0, "another context starts again");
  }
} finally {
  performance.now = realNow;
}

console.log("Player clock tests passed.");
