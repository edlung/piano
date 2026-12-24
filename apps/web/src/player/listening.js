import { createMicrophone, microphoneTrouble } from "../microphone.js";
import { applyLatencyCorrection } from "../latency-calibration.js";
import { pitchName } from "../piano-utils.js";
import { expectedNotesAtBeat } from "../wait-mode.js";
import { elements } from "./elements.js";

/** From a key going down to the ear naming it, on a slow phone. */
const HEARING_SEC = 0.4;

/** A microphone does not hear a key go up: a wrong one is taken as this short. */
const TOUCH_SEC = 0.3;

/** How loudly a listened-to key counts as pressed: its force is not known. */
const TOUCH_VELOCITY = 78;

/**
 * An acoustic piano in the practice: what the music asks for around a strike,
 * and what becomes of the keys the ear (piano-ear.js) has heard.
 *
 * @param {import("./api.ts").Player} player
 */
export function createListening(player) {
  const { audio, doc, notify, practice, state } = player;

  /** @type {Set<(sound: {level?: number, pitch?: number|null}) => void>} */
  const watchers = new Set();
  /** When the app itself last sounded a key pressed on the screen. */
  let ownSoundAt = Number.NEGATIVE_INFINITY;
  /** The chord a breakdown is waiting at, struck again and again. */
  let repeated = { beat: Number.NaN, strikes: 0 };

  const microphone = createMicrophone({
    audio,
    dueAt: notesDueAt,
    onStrike: hearStrike,
    onLevel: (level) => tell({ level }),
    onLost: () => {
      changed();
      notify("Микрофон отключился. Подключите его и включите снова.", { type: "error" });
    },
  });

  function tell(sound) {
    for (const watcher of watchers) watcher(sound);
  }

  /** Everything that depends on whether the app is listening. */
  function changed() {
    audio.clicksAbovePiano = microphone.on;
    document.body.classList.toggle("listening", microphone.on);
    // The microphone has a delay of its own, measured apart from the keys'.
    player.studio?.desk?.kit.listen(microphone.on);
    player.updateLatencyUi();
    if (microphone.on) elements.inputStatus.textContent = "Микрофон слушает пианино";
  }

  /** @returns {Promise<string|null>} what went wrong, in words for the player */
  async function start() {
    let trouble = null;
    try {
      await microphone.start();
    } catch (error) {
      trouble = microphoneTrouble(error);
    }
    changed();
    return trouble;
  }

  function stop() {
    microphone.stop();
    changed();
  }

  /** How long ago, in milliseconds, a strike really happened. */
  function lagMs(time) {
    return (player.audioNow() - time + microphone.latencySec) * 1000;
  }

  /** Whether a strike belongs to the attempt being played. */
  function counts(time) {
    return state.playing && ["practice", "wait"].includes(elements.modeSelect.value)
      && time >= state.attemptClock - 0.15;
  }

  /**
   * What the music asks for around a strike.  Notes that wait to be played are
   * open; the rest — played already, of the other hand, a moment further on —
   * are there so that they are not taken for wrong keys.
   * @param {number} time
   * @returns {import("../piano-ear.js").Due[]}
   */
  function notesDueAt(time) {
    // Asked past the document's own one-entry memo, which the judge relies on.
    const index = doc.noteIndexFor("both");
    if (!index || !counts(time) || state.latency.active) return [];
    const open = new Set(player.targetNotes().map((note) => note.id));
    const asked = (note) => open.has(note.id) && !practice.judgedNotes.has(note.id);
    if (elements.modeSelect.value === "wait") {
      const beat = state.waitBeat;
      return index.onsetsIn(beat - 1, beat + 1.001).map((note) => ({
        pitch: note.pitch,
        offsetSec: 0,
        open: Math.abs(note.startBeat - beat) < 0.001 && asked(note),
      }));
    }
    const now = player.currentBeat();
    const spb = player.secondsPerBeat(now);
    const beat = applyLatencyCorrection(now, state.latency.latencyMs + lagMs(time), spb);
    const reach = practice.evaluation.toleranceBeats;
    return index.onsetsIn(beat - reach, beat + reach).map((note) => ({
      pitch: note.pitch,
      offsetSec: (note.startBeat - beat) * spb,
      open: asked(note),
    }));
  }

  /** @param {import("../piano-ear.js").Strike} strike */
  function hearStrike({ time, hits, again, wrong }) {
    const heard = hits[0] ?? wrong ?? again[0] ?? null;
    tell({ pitch: heard });
    const lag = lagMs(time);
    if (state.latency.active) {
      player.handleLatencyTap(lag);
      return;
    }
    // A key pressed on the screen sounds from the speakers, and is judged already.
    const sinceOwn = time - ownSoundAt;
    if (!counts(time) || (sinceOwn > -0.05 && sinceOwn < 0.3)) return;
    const waitedAt = state.waitBeat;
    const keys = wrong === null ? hits : [...hits, wrong];
    for (const pitch of keys) press(pitch, lag);
    if (heard !== null) {
      elements.inputStatus.textContent = `Микрофон: ${(keys.length ? keys : [heard]).map(pitchName).join(" ")}`;
    }
    if (elements.modeSelect.value === "wait") {
      trustRepeatedChord({ moved: hits.length > 0 || state.waitBeat !== waitedAt, again });
    }
  }

  /** One key heard: judged, shown, and let go after as long as it is written. */
  function press(pitch, lag = 0) {
    const result = player.evaluatePitch(pitch, { velocity: TOUCH_VELOCITY, heard: true, lagMs: lag });
    player.flashKey(pitch);
    const written = result?.note
      ? result.note.durationBeats * player.secondsPerBeat(result.note.startBeat) : TOUCH_SEC;
    window.setTimeout(() => player.studio?.tools.release(pitch), Math.max(60, written * 1000 - lag));
  }

  /**
   * A quiet note inside a chord may escape a microphone, and the breakdown would
   * wait for it for ever.  The same chord struck twice more is taken at its word.
   */
  function trustRepeatedChord({ moved, again }) {
    const beat = state.waitBeat;
    if (moved || repeated.beat !== beat) repeated = { beat, strikes: 0 };
    if (moved) return;
    const chord = expectedNotesAtBeat(player.visibleNotes(), beat);
    if (!chord.some((note) => again.includes(note.pitch))) return;
    repeated.strikes += 1;
    if (repeated.strikes < 2) return;
    for (const note of chord.filter(({ id }) => !practice.judgedNotes.has(id))) press(note.pitch);
  }

  /** How much longer a note may still turn out to have been played, in beats. */
  function patience(beat) {
    return microphone.on ? HEARING_SEC / player.secondsPerBeat(beat) : 0;
  }

  /** The last notes were struck, but the ear has not told yet. */
  function stillHearing(beat) {
    if (!microphone.on || elements.modeSelect.value !== "practice") return false;
    const last = player.targetNotes().at(-1);
    return Boolean(last) && !practice.judgedNotes.has(last.id)
      && (beat - last.startBeat) * player.secondsPerBeat(last.startBeat) < HEARING_SEC;
  }

  document.addEventListener("visibilitychange", () => {
    if (document.hidden && microphone.on) stop();
  });
  window.addEventListener("pagehide", () => microphone.stop());

  return {
    listening: {
      start, stop, patience, stillHearing,
      get on() { return microphone.on; },
      get tuningCents() { return microphone.tuningCents; },
      /** The app is about to sound a key itself. */
      ownSound() { ownSoundAt = player.audioNow(); },
      /** Follow what is heard; returns how to stop following. */
      watch(watcher) {
        watchers.add(watcher);
        return () => watchers.delete(watcher);
      },
    },
  };
}
