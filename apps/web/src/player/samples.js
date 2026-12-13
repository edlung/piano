import { isFormControl, makeAudioUrl } from "../piano-utils.js";
import { elements } from "./elements.js";

/** @param {import("./api.ts").Player} player */
export function createSamples(player) {
  const { audio, motion, state } = player;

  let layersDeferred = true;
  function applyAudioPolicy() {
    audio.setSamplePolicy({defer: layersDeferred, economy: motion.economy});
  }
  function enablePerformanceSamples() {
    layersDeferred = false;
    applyAudioPolicy();
  }

  // -----------------------------------------------------------------------
  // P32: Page-load sample preload
  // -----------------------------------------------------------------------
  // Start decoding piano samples as soon as possible after the module
  // initialises, without blocking the UI and without ever producing sound.
  // Uses requestIdleCallback so the browser can defer work until it's idle;
  // falls back to setTimeout when the callback is unavailable (Safari < 15).
  function schedulePreload() {
    const run = () => {
      audio.preloadSamples().catch(() => {
        // Silently ignore — preload is best-effort.
        // warmupSamples() on song load or Play will retry.
      });
    };

    if (typeof requestIdleCallback === "function") {
      requestIdleCallback(run, { timeout: 2000 });
    } else {
      setTimeout(run, 250);
    }
  }

  // -----------------------------------------------------------------------
  // P32: User-gesture resume fallback
  // -----------------------------------------------------------------------
  // Some browsers (notably Safari / iOS) require a user gesture before
  // AudioContext.resume() succeeds.  Register a one-shot handler on the
  // first pointer or key event so that by the time the user clicks Play
  // or presses a key, the context is already running and samples are ready.
  function installGestureResume() {
    if (audio._gestureResumeInstalled) return;
    audio._gestureResumeInstalled = true;

    const ATTEMPT_RESUME = (event) => {
      // Don't interfere with form controls or dialogs
      if (event.target && isFormControl(event.target)) return;
      // Don't process events inside open dialogs
      if (event.target && event.target.closest("dialog[open]")) return;

      audio.resume().then(() => {
        // Also trigger warmup to load samples if preload didn't succeed yet
        audio.warmupSamples().catch(() => {});
      }).catch(() => {});

      document.removeEventListener("pointerdown", ATTEMPT_RESUME);
      document.removeEventListener("keydown", ATTEMPT_RESUME);
      document.removeEventListener("touchstart", ATTEMPT_RESUME);
    };

    document.addEventListener("pointerdown", ATTEMPT_RESUME, { once: false, passive: true });
    document.addEventListener("keydown", ATTEMPT_RESUME, { once: false, passive: true });
    document.addEventListener("touchstart", ATTEMPT_RESUME, { once: false, passive: true });
  }

  // -----------------------------------------------------------------------
  // Audio preview
  // -----------------------------------------------------------------------

  function updateAudioPreview() {
    if (!state.audioJob) {
      elements.audioPreviewPanel.hidden = true;
      return;
    }
    const artifacts = state.audioJob.artifacts;
    if (!artifacts) {
      elements.audioPreviewPanel.hidden = true;
      return;
    }

    const sources = [];

    // Original audio
    if (artifacts.normalizedAudio) {
      sources.push({ label: "Запись (выровненная громкость)", path: artifacts.normalizedAudio });
    }
    if (state.audioJob.source?.path) {
      sources.push({ label: "Оригинал", path: state.audioJob.source.path });
    }

    // Stems
    const stems = artifacts.stems;
    if (stems && typeof stems === "object") {
      for (const [name, path] of Object.entries(stems)) {
        if (path) {
          sources.push({ label: `Отдельно: ${STEM_NAMES[name] ?? name}`, path: String(path) });
        }
      }
    }

    if (sources.length === 0) {
      elements.audioPreviewPanel.hidden = true;
      return;
    }

    elements.audioPreviewPanel.hidden = false;
    elements.audioPreviewList.innerHTML = "";
    for (const source of sources) {
      const row = document.createElement("div");
      row.className = "audioPreviewItem";
      const label = document.createElement("span");
      label.textContent = source.label;
      const player = document.createElement("audio");
      player.controls = true;
      player.preload = "none";
      // Convert absolute path to relative URL the server can serve
      const url = makeAudioUrl(source.path);
      player.src = url;
      player.style.width = "100%";
      player.style.maxWidth = "220px";
      player.style.height = "28px";
      row.append(label, player);
      elements.audioPreviewList.append(row);
    }
  }

  // ===========================================================================
  // UX pass (2026-12): practice-first interface
  // ===========================================================================

  const STEM_NAMES = { piano: "фортепиано", vocals: "вокал", drums: "ударные", bass: "бас", other: "остальное" };

  return {
    updateAudioPreview, enablePerformanceSamples, samplesDeferred: () => layersDeferred, applyAudioPolicy,
    schedulePreload, installGestureResume,
  };
}
