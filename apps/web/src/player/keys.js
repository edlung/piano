import { isTypingControl, pitchName } from "../piano-utils.js";
import { keyboardKeyToPitch, octaveShiftForKey } from "../keyboard-input.js";
import { elements } from "./elements.js";
import { applyLatencyCorrection } from "../latency-calibration.js";
import { transposeArrangementNote, resizeArrangementNote, moveArrangementNote, switchArrangementNoteHand } from "../editor.js";
import { snapTempo } from "../ux-format.js";
import { createOctaveWatch, octaveText } from "../octave-watch.js";

/** @param {import("./api.ts").Player} player */
export function createKeys(player) {
  const { doc, state, audio, transport, practice } = player;
  const octaves = createOctaveWatch();

  /**
   * Keyboard toggle removed — keyboard/pianoroll is always visible.
   */
  function initKeyboardToggle() {
    // Keep keyboard always visible — no toggle button, no collapse behavior.
  }

  /**
   * The Latin letter of the physical key, so A W S E D F… play the same notes
   * with a Russian layout (where they type Ф Ц Ы…).
   */
  function physicalKeyName(event) {
    if (/^Key[A-Z]$/.test(event.code ?? "")) {
      return event.code.slice(3).toLowerCase();
    }
    if (event.code === "Semicolon") {
      return ";";
    }
    return String(event.key ?? "").toLowerCase();
  }

  /** Fields where letters are typed rather than played. */
  function acceptsText(target) {
    if (!target || !(target instanceof HTMLElement)) {
      return false;
    }
    if (target.isContentEditable || target.tagName === "TEXTAREA" || target.tagName === "SELECT") {
      return true;
    }
    if (target.tagName !== "INPUT") {
      return false;
    }
    const type = /** @type {HTMLInputElement} */ (target).type;
    return !["checkbox", "radio", "range", "button", "submit", "reset", "file", "color"].includes(type);
  }

  /** Keys that edit a selected note instead of scrolling or playing. */
  const NOTE_EDIT_KEYS = new Set(["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown", "Delete", "Backspace", "Escape"]);

  function handleComputerKeyDown(event) {
    // Already handled by a focused widget (the on-screen keys, the mode switch).
    if (event.defaultPrevented) {
      return;
    }
    if (document.querySelector("dialog[open]")) return;
    if ((event.key === " " || event.code === "Space") && event.target instanceof Element &&
      event.target.closest("button, a, [role=button], [contenteditable=true]")) return;
    if ((event.ctrlKey || event.metaKey) && !event.altKey && event.key.toLowerCase() === "z" && !isTypingControl(event.target)) {
      if (doc.canUndo) {
        event.preventDefault();
        player.undoEdit();
      }
      return;
    }
    if (event.repeat || event.metaKey || event.ctrlKey || event.altKey) {
      return;
    }
    if (!acceptsText(event.target) && handleShortcut(event)) {
      return;
    }
    if (event.code === "Space" || event.key === " ") {
      if (isTypingControl(event.target)) {
        return;
      }
      event.preventDefault();
      player.togglePlayback();
      return;
    }
    // A focused button (say ▶ after a mouse click) does not take letters, so
    // the computer keyboard keeps playing notes; only text fields do.
    if (acceptsText(event.target)) {
      return;
    }
    const keyName = physicalKeyName(event);
    const shift = octaveShiftForKey(keyName, state.octaveShift);
    if (shift !== null) {
      event.preventDefault();
      state.octaveShift = shift;
      player.printKeyLetters();
      const first = `Буквы начинаются с ноты ${pitchName(keyboardKeyToPitch("a", shift))}`;
      elements.inputStatus.textContent = first;
      player.announce(first);
      return;
    }
    const pitch = keyboardKeyToPitch(keyName, state.octaveShift);
    if (pitch === null) {
      return;
    }
    event.preventDefault();
    state.activeComputerKeys.set(keyName, pitch);
    elements.inputStatus.textContent = `Клавиатура компьютера: ${pitchName(pitch)}`;
    triggerInputPitch(pitch, 84);
  }

  function handleComputerKeyUp(event) {
    if (acceptsText(event.target)) {
      return;
    }
    const keyName = physicalKeyName(event);
    // The key ends the note it started, even if Z or X moved the letters since.
    const pitch = state.activeComputerKeys.get(keyName);
    if (pitch === undefined) {
      return;
    }
    state.activeComputerKeys.delete(keyName);
    releaseInputPitch(pitch);
  }

  function releaseInputPitch(pitch) {
    player.studio?.tools.release(pitch);
    state.activePitches.delete(pitch);
    player.updateKeyboard();
  }

  function handleVirtualKeyDown(event) {
    const key = event.target.closest(".key");
    if (!key || event.button > 0) {
      return;
    }
    // A finger is captured by the key it lands on; let it slide to the next.
    if (key.hasPointerCapture?.(event.pointerId)) {
      key.releasePointerCapture(event.pointerId);
    }
    pressVirtualKey(event, key);
  }

  function pressVirtualKey(event, key) {
    const pitch = Number(key.dataset.pitch);
    const wasPlaying = state.playing;
    state.pressedPointers.set(event.pointerId, pitch);
    elements.inputStatus.textContent = `Экранная клавиатура: ${pitchName(pitch)}`;
    triggerInputPitch(pitch, 84);
    // A final note can open the result during pointerdown. The piano key's
    // default mouse focus must not take focus back from the next action.
    if (wasPlaying && !elements.resultCard.hidden) event.preventDefault();
  }

  /** A pressed pointer moved on to another key: a glissando. */
  function handleVirtualKeySlide(event) {
    const before = state.pressedPointers.get(event.pointerId);
    const key = event.target.closest(".key");
    if (before === undefined || !key || Number(key.dataset.pitch) === before) {
      return;
    }
    releaseInputPitch(before);
    pressVirtualKey(event, key);
  }

  function handleVirtualKeyUp(event) {
    const pitch = state.pressedPointers.get(event.pointerId);
    if (pitch === undefined) {
      return;
    }
    state.pressedPointers.delete(event.pointerId);
    releaseInputPitch(pitch);
  }

  /**
   * Callers name the key in `inputStatus` first: while the delay is being
   * measured, the calibration answers in the same line.
   */
  function triggerInputPitch(pitch, velocity, silent=false, midi=false) {
    if(midi && player.studio?.earPitch(pitch)) return;
    if (player.samplesDeferred()) player.enablePerformanceSamples();
    state.activePitches.add(pitch);
    const calibrating = player.handleLatencyTap();
    if (calibrating) {
      audio.playNote(pitch, 0.22, velocity);
      player.updateKeyboard();
      return;
    }
    evaluatePitch(pitch,{velocity,midi});
    if(!silent) {
      player.listening.ownSound();
      audio.playNote(pitch, 0.22, velocity);
    }
    player.updateKeyboard();
  }

  /**
   * The moment of the music a key pressed at `beat` belongs to.  While the
   * music runs, the measured delay moves it back.  In wait mode the playhead
   * holds the expected note until the key comes: a correction would only move
   * the press before that note.
   */
  function judgedBeat(beat, lagMs = 0) {
    return elements.modeSelect.value === "wait" ? beat
      : applyLatencyCorrection(beat, state.latency.latencyMs + lagMs, player.secondsPerBeat(beat));
  }

  /**
   * Judge one key.  `heard`: it was named by the microphone, `lagMs` after it
   * had been struck.
   * @param {number} pitch
   * @param {{velocity?: number, midi?: boolean, heard?: boolean, lagMs?: number}} [press]
   */
  function evaluatePitch(pitch,{velocity=84,midi=false,heard=false,lagMs=0}={}) {
    if (!state.playing || !["practice", "wait"].includes(elements.modeSelect.value) || transport.isCountingIn(player.clockTime())) {
      return null;
    }
    const beat = judgedBeat(player.currentBeat(), lagMs);
    const due = expectedAround(beat);
    const result = practice.noteOn(player.targetNotes(), {
      pitch,
      beat,
      mode: elements.modeSelect.value,
    });
    if(midi) player.studio?.tools.midi.attack(pitch,velocity,result);
    player.studio?.tools.feedback.rhythm(result,pitch,midi?velocity:null,beat);
    player.studio?.tools.recorder.note(pitch,velocity,beat,result,lagMs/1000);
    if (result.type === "hit") {
      player.studio?.memory.hit();
      player.studio?.tools.display.hit(pitch);
      state.streak += 1;
      player.aids.streak(state.streak);
      player.flashKeyResult(pitch, "correct");
      player.advanceWaitMode();
    } else {
      state.streak = 0;
      player.studio?.memory.missed();
      player.flashKeyResult(pitch, "wrong");
      player.flashHud("bad");
    }
    if (midi || heard || !state.activeComputerKeys.size) hintOctave(pitch, result.type === "hit", due);
    player.updateStats();
    player.updateExpectedKeys(player.currentBeat());
    return result;
  }

  /** The notes a key struck at `beat` could have been meant for. */
  function expectedAround(beat) {
    const reach = elements.modeSelect.value === "wait" ? 0.001 : practice.evaluation.toleranceBeats;
    return player.targetNotes().filter((note) => Math.abs(note.startBeat - beat) <= reach
      && !practice.judgedNotes.has(note.id));
  }

  /**
   * A hand an octave away plays the right tune and gets nothing but mistakes.
   * Say so once, unless the attempt is a check without help.
   */
  function hintOctave(pitch, hit, due) {
    const found = octaves.press(practice.evaluation, { pitch, hit, due });
    if (!found || player.studio?.memory.active() || player.studio?.workshop.blind()) return;
    player.notify(octaveText(found), { type: "info" });
  }

  /** Flash a key once its scheduled onset arrives (lookahead can be ahead). */
  function flashKeyAt(pitch, delayMs) {
    if (!(delayMs > 1)) {
      flashKey(pitch);
      return;
    }
    const timerId = setTimeout(() => {
      state.flashTimers.delete(timerId);
      flashKey(pitch);
    }, delayMs);
    state.flashTimers.add(timerId);
  }

  function flashKey(pitch) {
    state.activePitches.add(pitch);
    player.updateKeyboard();
    const timerId = setTimeout(() => {
      state.activePitches.delete(pitch);
      state.flashTimers.delete(timerId);
      player.updateKeyboard();
    }, 140);
    state.flashTimers.add(timerId);
  }

  // --- practice bar: mode, hands, settings sheet ------------------------------

  function setPracticeMode(mode) {
    if (!mode || elements.modeSelect.value === mode) {
      return;
    }
    elements.modeSelect.value = mode;
    elements.modeSelect.dispatchEvent(new Event("change"));
  }

  function setHandMode(mode) {
    if (elements.handModeSelect.value === mode) {
      return;
    }
    elements.handModeSelect.value = mode;
    elements.handModeSelect.dispatchEvent(new Event("change"));
  }

  function handleModeSegmentKeyDown(event) {
    const step = event.key === "ArrowRight" || event.key === "ArrowDown" ? 1 : event.key === "ArrowLeft" || event.key === "ArrowUp" ? -1 : 0;
    if (!step) {
      return;
    }
    event.preventDefault();
    event.stopPropagation();
    const buttons = elements.modeButtons;
    const index = buttons.findIndex((button) => button.dataset.mode === elements.modeSelect.value);
    const next = buttons[(index + step + buttons.length) % buttons.length];
    setPracticeMode(next.dataset.mode);
    next.focus();
  }

  /** The hidden selects hold the state; the visible controls follow them. */
  function syncPracticeControls() {
    const mode = elements.modeSelect.value;
    for (const button of elements.modeButtons) {
      const checked = button.dataset.mode === mode;
      button.setAttribute("aria-checked", String(checked));
      button.tabIndex = checked ? 0 : -1;
    }
    const hands = elements.handModeSelect.value;
    elements.handLeftChip.setAttribute("aria-pressed", String(hands !== "right"));
    elements.handRightChip.setAttribute("aria-pressed", String(hands !== "left"));
    player.view?.sync();
  }

  function togglePracticeSheet(force) {
    const open = force ?? !elements.practiceBar.classList.contains("sheetOpen");
    elements.practiceBar.classList.toggle("sheetOpen", open);
    elements.practiceSettingsButton.setAttribute("aria-expanded", String(open));
  }

  function openShortcuts() {
    if (!elements.shortcutsDialog.open) {
      elements.shortcutsDialog.showModal();
    }
  }

  // --- keyboard shortcuts ------------------------------------------------------

  /** @returns {boolean} whether the key was a shortcut and is handled */
  function handleShortcut(event) {
    if (event.defaultPrevented) {
      return false;
    }
    if (event.key === "?" || (event.code === "Slash" && event.shiftKey)) {
      event.preventDefault();
      openShortcuts();
      return true;
    }
    if (event.key === "Escape") {
      if (!elements.resultCard.hidden) {
        player.hideResultCard();
      } else if (state.addingNote) {
        player.stopAddingNote();
      } else if (state.selectedNoteId) {
        player.clearNoteSelection();
      } else if (state.playing || state.paused) {
        player.stopPlayback({ showPartial: true });
      } else if (elements.practiceBar.classList.contains("sheetOpen")) {
        togglePracticeSheet(false);
      } else {
        return false;
      }
      event.preventDefault();
      return true;
    }
    const target = /** @type {HTMLElement|null} */ (event.target);
    const ownsArrows = Boolean(target && ["INPUT", "SELECT"].includes(target.tagName));
    if (event.code === "KeyC" && state.selectedNoteId && !state.playing) {
      event.preventDefault();
      player.editSelected(switchArrangementNoteHand);
      return true;
    }
    if (event.code === "KeyN" && doc.arrangement && !state.playing) {
      event.preventDefault();
      player.startAddingNote();
      return true;
    }
    if (state.selectedNoteId && !state.playing && !ownsArrows && NOTE_EDIT_KEYS.has(event.key)) {
      event.preventDefault();
      const step = event.shiftKey ? 12 : 1;
      switch (event.key) {
        case "ArrowUp":
          player.editSelected((arrangement, noteId) => transposeArrangementNote(arrangement, noteId, step));
          break;
        case "ArrowDown":
          player.editSelected((arrangement, noteId) => transposeArrangementNote(arrangement, noteId, -step));
          break;
        case "ArrowLeft":
          player.editSelected((arrangement, noteId) => (event.shiftKey
            ? resizeArrangementNote(arrangement, noteId, -0.25)
            : moveArrangementNote(arrangement, noteId, -0.25)));
          break;
        case "ArrowRight":
          player.editSelected((arrangement, noteId) => (event.shiftKey
            ? resizeArrangementNote(arrangement, noteId, 0.25)
            : moveArrangementNote(arrangement, noteId, 0.25)));
          break;
        default:
          player.deleteSelected();
      }
      return true;
    }
    // Physical keys, so the shortcuts also work with a Russian layout.
    switch (event.code) {
      case "BracketLeft":
        player.setTempoPercent(snapTempo(state.tempoPercent - 5));
        break;
      case "BracketRight":
        player.setTempoPercent(snapTempo(state.tempoPercent + 5));
        break;
      case "KeyR":
        player.toggleLoop();
        player.announce(player.loopEnabled() ? "Повтор фрагмента включён" : "Повтор фрагмента выключен");
        break;
      case "KeyM":
        elements.metronomeToggle.checked = !elements.metronomeToggle.checked;
        player.view?.sync();
        player.announce(elements.metronomeToggle.checked ? "Метроном включён" : "Метроном выключен");
        break;
      case "Digit1":
        setPracticeMode("demo");
        break;
      case "Digit2":
        setPracticeMode("practice");
        break;
      case "Digit3":
        setPracticeMode("wait");
        break;
      default:
        return false;
    }
    event.preventDefault();
    return true;
  }

  return {
    togglePracticeSheet, flashKeyAt, flashKey, syncPracticeControls,
    triggerInputPitch, evaluatePitch, judgedBeat, handleVirtualKeyDown, handleVirtualKeySlide, handleVirtualKeyUp, NOTE_EDIT_KEYS,
    initKeyboardToggle, setPracticeMode, handleModeSegmentKeyDown, setHandMode,
    openShortcuts, handleComputerKeyDown, handleComputerKeyUp,
  };
}
