import {lanes} from "./motion/geometry.js";
import {pitchName,isBlackPitch,setNoteNaming} from "./piano-utils.js";
import {keyboardLegend} from "./keyboard-input.js";
import {pitchWindowContains,revealPitch} from "./pitch-window.js";
import {
  applyLatencyCorrection,cancelLatencyCalibration,createLatencyProfile,formatLatencyMs,latencyProgress,recordLatencyTap,saveLatencyMs,startLatencyCalibration,
} from "./latency-calibration.js";

const LOW_NOTE = 21;
const HIGH_NOTE = 108;

export function createKeyboardControls({
  state,elements,motion,triggerInputPitch,setPitchWindow,handleVirtualKeyDown,handleVirtualKeySlide,handleVirtualKeyUp,
  updateKeyboard,currentBeat,secondsPerBeat,isCountingIn,releaseKey,
}) {
  /**
   * Build the on-screen keys for the current pitch window (D7).
   *
   * The keys are the app's accessible input path, so each one is a real button
   * with a label, and the whole keyboard is a single tab stop: arrows move the
   * focused key, Enter or Space plays it.  Eighty-eight tab stops are exactly
   * what the decision rules out.
   */
  function buildKeyboard() {
    setNoteNaming(motion.enabled ? motion.naming : "latin");
    const window = state.pitchWindow;
    const layout = lanes(window, 100, motion.enabled);
    state.expectedKeySignature = "";
    if (!pitchWindowContains(window, state.focusedKeyPitch)) {
      state.focusedKeyPitch = Math.round((window.low + window.high) / 2);
    }

    elements.keyboard.replaceChildren();
    for (let pitch = window.low; pitch <= window.high; pitch += 1) {
      const key = document.createElement("button");
      key.type = "button";
      key.dataset.pitch = String(pitch);
      const black = isBlackPitch(pitch);
      key.className = `key playable ${black ? "black" : "white"}`;
      key.setAttribute("aria-label", pitchName(pitch));
      key.title = pitchName(pitch);
      key.tabIndex = pitch === state.focusedKeyPitch ? 0 : -1;
      const lane = layout.get(pitch);
      key.style.left = `${lane.x - lane.keyWidth / 2}%`;
      key.style.width = `${lane.keyWidth}%`;
      if (!black && pitch % 12 === 0) {
        const label = document.createElement("span");
        label.className = "keyLabel";
        label.textContent = pitchName(pitch);
        key.append(label);
      }
      key.addEventListener("pointerdown", handleVirtualKeyDown);
      key.addEventListener("pointerup", handleVirtualKeyUp);
      key.addEventListener("pointercancel", handleVirtualKeyUp);
      key.addEventListener("pointerenter", handleVirtualKeySlide);
      key.addEventListener("focus", () => {
        state.focusedKeyPitch = pitch;
      });
      elements.keyboard.append(key);
    }
    printKeyLetters();
    updateKeyboard();
  }

  /** Print the computer keyboard's letters on the keys they play (new workspace). */
  function printKeyLetters() {
    const letters = new Map(keyboardLegend(state.octaveShift).map(({ key, pitch }) => [pitch, key.toUpperCase()]));
    for (const key of elements.keyboard.children) {
      key.querySelector(".typeKey")?.remove();
      const letter = letters.get(Number(/** @type {HTMLElement} */ (key).dataset.pitch));
      if (letter && motion.enabled) {
        const hint = document.createElement("small");
        hint.className = "typeKey";
        hint.textContent = letter;
        hint.setAttribute("aria-hidden", "true");
        key.append(hint);
      }
    }
  }

  /**
   * Show every note name in the chosen naming.  The classic workspace keeps the
   * Latin letters it was drawn for.
   */
  function renameNotes() {
    buildKeyboard();
  }

  /** Move the single tab stop to `pitch`, revealing it if it is out of view. */
  function moveKeyFocus(pitch) {
    const clamped = Math.max(LOW_NOTE, Math.min(HIGH_NOTE, Math.round(pitch)));
    state.focusedKeyPitch = clamped;
    if (!pitchWindowContains(state.pitchWindow, clamped)) {
      setPitchWindow(revealPitch(state.pitchWindow, clamped));
    }
    /** @type {HTMLElement|null} */
    let focusTarget = null;
    for (const child of elements.keyboard.children) {
      const key = /** @type {HTMLElement} */ (child);
      const isTarget = Number(key.dataset.pitch) === clamped;
      key.tabIndex = isTarget ? 0 : -1;
      if (isTarget) {
        focusTarget = key;
      }
    }
    focusTarget?.focus();
  }

  /** Keyboard navigation and play for the on-screen keys (D7). */
  function handleKeyboardGroupKeyDown(event) {
    const step = event.shiftKey ? 12 : 1;
    if (event.key === "ArrowRight" || event.key === "ArrowUp") {
      event.preventDefault();
      moveKeyFocus(state.focusedKeyPitch + step);
      return;
    }
    if (event.key === "ArrowLeft" || event.key === "ArrowDown") {
      event.preventDefault();
      moveKeyFocus(state.focusedKeyPitch - step);
      return;
    }
    if (event.key === "Home") {
      event.preventDefault();
      moveKeyFocus(state.pitchWindow.low);
      return;
    }
    if (event.key === "End") {
      event.preventDefault();
      moveKeyFocus(state.pitchWindow.high);
      return;
    }
    if (event.key === "Enter" || event.key === " ") {
      event.preventDefault();
      const pitch = state.focusedKeyPitch;
      elements.inputStatus.textContent = `Клавиатура: ${pitchName(pitch)}`;
      triggerInputPitch(pitch, 84);
      window.setTimeout(() => {
        releaseKey(pitch);
        state.activePitches.delete(pitch);
        updateKeyboard();
      }, 160);
    }
  }

  function toggleLatencyCalibration() {
    if (state.latency.active) {
      state.latency = cancelLatencyCalibration(state.latency);
      elements.inputStatus.textContent = `Калибровка отменена · ${formatLatencyMs(state.latency.latencyMs)}`;
      updateLatencyUi();
      return;
    }
    state.latency = startLatencyCalibration(state.latency);
    elements.inputStatus.textContent = (musicWaits()
      ? "Калибровка: сейчас музыка ждёт вас. Выберите прослушивание или игру с оценкой, нажмите"
      : "Калибровка: нажмите") + " ▶ и 8 раз нажмите любую клавишу точно на щелчок метронома.";
    updateLatencyUi();
  }

  /** The correction outlives the page, so there must be a way back to none. */
  function resetLatency() {
    state.latency = createLatencyProfile();
    saveLatencyMs(localStorage, 0);
    elements.inputStatus.textContent = "Поправка задержки сброшена.";
    elements.latencyButton.focus();
    updateLatencyUi();
  }

  /** In wait mode the playhead holds a note until its key comes: a tap there measures nothing. */
  function musicWaits() {
    return elements.modeSelect.value === "wait";
  }

  /** @param {number} [lagMs] how long ago the key went down */
  function handleLatencyTap(lagMs = 0) {
    if (!state.latency.active || musicWaits()) {
      return false;
    }
    if (!state.playing || isCountingIn()) {
      elements.inputStatus.textContent = "Калибровка: сначала нажмите ▶, затем нажимайте клавишу на каждый щелчок.";
      return true;
    }
    const now = currentBeat();
    const result = recordLatencyTap(state.latency, applyLatencyCorrection(now, lagMs, secondsPerBeat(now)), secondsPerBeat(now));
    state.latency = result.profile;
    if (!result.accepted) {
      elements.inputStatus.textContent = "Задержка: нажимайте ближе к щелчку метронома.";
      updateLatencyUi();
      return true;
    }
    if (result.done) {
      saveLatencyMs(localStorage, state.latency.latencyMs);
      elements.inputStatus.textContent = `Задержка откалибрована: ${formatLatencyMs(state.latency.latencyMs)}`;
    } else {
      const progress = latencyProgress(state.latency);
      elements.inputStatus.textContent = `Задержка: ${progress.collected}/${progress.required} нажатий`;
    }
    updateLatencyUi();
    return true;
  }

  function updateLatencyUi() {
    elements.latencyValue.textContent = formatLatencyMs(state.latency.latencyMs);
    elements.latencyButton.textContent = state.latency.active ? "Отменить калибровку" : "Калибровать задержку";
    elements.latencyReset.hidden = state.latency.active || Math.round(state.latency.latencyMs) === 0;
  }

  return {buildKeyboard,printKeyLetters,renameNotes,handleKeyboardGroupKeyDown,toggleLatencyCalibration,resetLatency,handleLatencyTap,updateLatencyUi};
}
