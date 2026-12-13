/**
 * The piano roll's renderer (D1).
 *
 * Everything that touches the roll's 2D context lives here: the theme-colour
 * cache, the offscreen pitch-grid layer, the batched note fills and the
 * layout measurements.  The renderer owns its canvas and its own profile; it
 * knows nothing about songs, playback or the DOM outside the two elements it
 * is handed.  A frame is drawn from an explicit scene, so what appears on the
 * roll is a function of its argument rather than of whatever the application
 * state happened to be at the time.
 *
 * @module renderer
 */

import { createPainter } from "./motion/paint.js";
import { lookAhead } from "./motion/geometry.js";
import { createRenderProfile } from "./render-profile.js";
import {
  beatToRollY,
  colorWithAlpha,
  noteVisualHeight,
  pitchName,
  playheadY,
  themeRgbFromValue,
  velocityAlpha,
} from "./piano-utils.js";
import { playheadBottomOffset, visibleBeatsForSize } from "./piano-roll-view.js";

/**
 * Above this many visible notes the roll drops the per-note glow and labels.
 * A canvas shadow is one of the most expensive operations there is, and at
 * this density the glow is visual mush anyway — the notes themselves, their
 * hand colour and their velocity shading all stay.
 */
export const DENSE_ROLL_NOTES = 64;

/** Velocity alpha quantised so notes can be filled in batches (D6). */
export const ALPHA_STEPS = 6;

/**
 * @typedef {object} PitchWindow
 * @property {number} low
 * @property {number} high
 * @property {number} span
 */

/**
 * @typedef {object} RollGeometry
 * @property {number} width — CSS pixels
 * @property {number} height — CSS pixels
 * @property {number} pxPerPitch
 * @property {number} pxPerBeat
 * @property {number} visibleBeats
 * @property {number} playheadOffset — playhead distance from the bottom edge
 */

/**
 * Notes to draw: either the list itself, or a function handed the geometry so
 * the window is measured once per frame.
 * @typedef {import('./types.ts').NoteEvent[]
 *   | ((view: RollGeometry) => import('./types.ts').NoteEvent[])} NoteSource
 */

/**
 * @typedef {object} RenderScene
 * @property {((note: any, beat: number) => number)|null} [cueOpacity]
 * @property {boolean} [waiting] only light up the chord being requested
 * @property {any[]} [traces]
 * @property {number} nowBeat — beat at the playhead
 * @property {PitchWindow} pitchWindow
 * @property {NoteSource} notes — the notes in the window, or a function of the geometry
 * @property {(from: number, to: number) => Iterable<{bar: number, beat: number}>} barsInRange
 * @property {{startBeat: number, endBeat: number}|null} [barSelection]
 * @property {string|null} [selectedNoteId]
 * @property {{hit: Set<string>, missed: Set<string>}|null} [judged] notes the
 *   player already played (`hit`: every judged note, drawn green) and the
 *   ones among them that were missed (faded, red outline)
 * @property {number|null} [countIn] beats left in the count-in, if any
 * @property {(() => string|null)|null} [overlay] dev readout text
 */

/**
 * @param {object} options
 * @param {HTMLCanvasElement} options.canvas
 * @param {HTMLElement} options.keyboard — measured for the playhead offset
 * @param {ReturnType<typeof createRenderProfile>} [options.profile]
 * @param {{enabled: boolean}} [options.motion]
 */
export function createRenderer({ canvas, keyboard, profile = createRenderProfile(), motion = null }) {
  const ctx = canvas.getContext("2d");
  if (!ctx) {
    throw new Error("renderer: canvas 2D context unavailable");
  }

  // The palette lives in static CSS variables, but getComputedStyle forces a
  // style recalculation, and the roll used to ask for a colour once per note
  // per frame.  Read each variable once and keep it until the canvas resizes.
  const themeColors = new Map();
  const painter = motion ? createPainter(ctx, keyboard, motion) : null;

  // The background and the 88 pitch lines do not move with the playhead, so
  // they are drawn once into an offscreen layer and blitted per frame (D6:
  // Canvas caching).  The layer is rebuilt only when its inputs change.
  const gridLayer = { canvas: null, width: 0, height: 0, ratio: 0, low: 0, span: 0 };

  /**
   * Reusable per-frame batches: one entry per (hand, velocity bucket), holding
   * the rectangles as flat arrays.  Allocating a few hundred small arrays per
   * frame was itself a source of frame spikes, so the buffers are kept and
   * refilled instead.
   */
  const rollBatches = new Map();

  // Reading element geometry forces layout, so the roll measures itself only
  // when something could have changed it (D1: the 60 Hz clock must not drag
  // the whole app with it).
  let layoutDirty = true;
  let playheadOffset = 80;
  let canvasSize = { width: 0, height: 0, ratio: 0 };

  /** Notes drawn in the last frame — the renderer's real working set. */
  let lastNoteCount = 0;

  function themeColor(name, fallback) {
    let value = themeColors.get(name);
    if (value === undefined) {
      value = getComputedStyle(document.body).getPropertyValue(name).trim();
      themeColors.set(name, value);
    }
    return value || fallback;
  }

  function themeRgb(name, fallback) {
    return themeRgbFromValue(themeColor(name, ""), fallback);
  }

  function invalidateTheme() {
    themeColors.clear();
    gridLayer.canvas = null;
  }

  function invalidateLayout() {
    layoutDirty = true;
  }

  function resize() {
    if (!layoutDirty) {
      return;
    }
    layoutDirty = false;
    playheadOffset = playheadBottomOffset(keyboard);
    const rect = canvas.getBoundingClientRect();
    const ratio = window.devicePixelRatio || 1;
    const width = Math.max(1, Math.floor(rect.width * ratio));
    const height = Math.max(1, Math.floor(rect.height * ratio));
    if (canvasSize.width !== width || canvasSize.height !== height || canvasSize.ratio !== ratio) {
      canvas.width = width;
      canvas.height = height;
      canvasSize = { width, height, ratio };
      invalidateTheme();
    }
    ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
  }

  /**
   * The geometry a pointer hit test or a bar lookup needs — the same numbers a
   * frame is drawn with, so a click lands on the note the user sees.
   * @param {PitchWindow} pitchWindow
   * @returns {RollGeometry}
   */
  function geometry(pitchWindow) {
    const width = canvas.clientWidth;
    const height = canvas.clientHeight;
    const rollHeight = motion?.enabled ? Math.max(1, height - playheadOffset) : height;
    const visibleBeats = motion?.enabled ? lookAhead(rollHeight) : visibleBeatsForSize(width, height);
    return {
      width,
      height,
      pxPerPitch: width / pitchWindow.span,
      pxPerBeat: rollHeight / visibleBeats,
      visibleBeats,
      playheadOffset,
    };
  }

  /** @param {string} message */
  function drawEmpty(message) {
    resize();
    const width = canvas.clientWidth;
    const height = canvas.clientHeight;
    ctx.fillStyle = themeColor("--roll-bg", "#15181b");
    ctx.fillRect(0, 0, width, height);
    if (width < 100 || height < 40) return;
    ctx.fillStyle = themeColor("--muted", "#a9b1ba");
    // Responsive font — match the available width and avoid clipping under overlays
    const fontSize = Math.min(18, Math.max(11, width / 22));
    ctx.font = `${fontSize}px system-ui`;
    const textWidth = ctx.measureText(message).width;
    // Center horizontally, position at 20% from top to avoid timeline overlay
    const x = Math.max(16, (width - textWidth) / 2);
    const y = Math.min(height - 16, Math.max(fontSize + 12, height * 0.22));
    ctx.fillText(message, x, y);
  }

  /**
   * Draw one frame and time it.  The measurement is the renderer's own work,
   * which is what the p95 budget in the acceptance criteria is about.
   * @param {RenderScene} scene
   */
  function drawScene(scene) {
    const startedAt = performance.now();
    drawFrame(scene);
    profile.record(performance.now() - startedAt);
  }

  /** @param {RenderScene} scene */
  function drawFrame(scene) {
    resize();
    const view = geometry(scene.pitchWindow);
    const { width, height, pxPerPitch, pxPerBeat } = view;
    const nowBeat = scene.nowBeat;

    if (motion?.enabled) {
      const notes = typeof scene.notes === "function" ? scene.notes(view) : scene.notes;
      lastNoteCount = notes.length;
      painter.paint(scene, view, notes);
      drawBarSelection(scene, view);
      drawCountIn(scene, width, height);
      const label = scene.overlay?.();
      if (label) drawOverlay(label, width);
      return;
    }
    painter?.clear();
    // The background and pitch lines arrive together in the cached layer.
    drawGrid(scene, view);
    drawBarSelection(scene, view);
    drawCountIn(scene, width, height);

    const notes = typeof scene.notes === "function" ? scene.notes(view) : scene.notes;
    drawRollNotes(notes, {
      nowBeat,
      height,
      pxPerBeat,
      pxPerPitch,
      playheadOffset: view.playheadOffset,
      pitchWindow: scene.pitchWindow,
      selectedNoteId: scene.selectedNoteId ?? null,
      judged: scene.judged ?? null,
    });

    ctx.strokeStyle = themeColor("--roll-playhead", "#70d47b");
    ctx.shadowColor = themeColor("--roll-playhead", "#70d47b");
    ctx.shadowBlur = 10;
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(0, playheadY(height, view.playheadOffset));
    ctx.lineTo(width, playheadY(height, view.playheadOffset));
    ctx.stroke();
    ctx.shadowBlur = 0;

    const overlayText = scene.overlay ? scene.overlay() : null;
    if (overlayText) {
      drawOverlay(overlayText, width);
    }
  }

  /** Dev readout for `?profile=1`, drawn in the budget's own colours. */
  function drawOverlay(text, width) {
    ctx.font = "500 11px system-ui";
    ctx.textAlign = "right";
    ctx.textBaseline = "top";
    ctx.fillStyle = profile.summary().withinBudget
      ? "rgba(112, 212, 123, 0.9)"
      : "rgba(255, 159, 28, 0.95)";
    ctx.fillText(text, width - 8, 6);
    ctx.textAlign = "start";
  }

  function pitchGridLayer(pitchWindow, width, height, pxPerPitch) {
    const ratio = canvasSize.ratio || window.devicePixelRatio || 1;
    if (
      gridLayer.canvas
      && gridLayer.width === width
      && gridLayer.height === height
      && gridLayer.ratio === ratio
      && gridLayer.low === pitchWindow.low
      && gridLayer.span === pitchWindow.span
    ) {
      return gridLayer.canvas;
    }

    const layer = document.createElement("canvas");
    layer.width = Math.max(1, Math.floor(width * ratio));
    layer.height = Math.max(1, Math.floor(height * ratio));
    const layerCtx = layer.getContext("2d");
    if (!layerCtx) {
      return null;
    }
    layerCtx.setTransform(ratio, 0, 0, ratio, 0, 0);

    const gradient = layerCtx.createLinearGradient(0, 0, 0, height);
    gradient.addColorStop(0, themeColor("--roll-bg", "#15181b"));
    gradient.addColorStop(1, themeColor("--bg", "#111315"));
    layerCtx.fillStyle = gradient;
    layerCtx.fillRect(0, 0, width, height);

    const gridColor = themeColor("--roll-grid", "#242a30");
    const octaveColor = colorWithAlpha(themeColor("--text", "#eef1f3"), 0.16);
    const labelColor = colorWithAlpha(themeColor("--muted", "#a9b1ba"), 0.48);
    for (let pitch = pitchWindow.low; pitch <= pitchWindow.high; pitch += 1) {
      const x = (pitch - pitchWindow.low) * pxPerPitch;
      const isOctaveC = pitch % 12 === 0;
      layerCtx.strokeStyle = isOctaveC ? octaveColor : gridColor;
      layerCtx.lineWidth = isOctaveC ? 1.5 : 1;
      layerCtx.beginPath();
      layerCtx.moveTo(x, 0);
      layerCtx.lineTo(x, height);
      layerCtx.stroke();

      // P15: faint octave labels (C1, C2, ...) at the top edge
      if (isOctaveC && pxPerPitch >= 15) {
        layerCtx.fillStyle = labelColor;
        layerCtx.font = "500 10px system-ui";
        layerCtx.textAlign = "center";
        layerCtx.textBaseline = "top";
        layerCtx.fillText(pitchName(pitch), x, 3);
      }
    }

    gridLayer.canvas = layer;
    gridLayer.width = width;
    gridLayer.height = height;
    gridLayer.ratio = ratio;
    gridLayer.low = pitchWindow.low;
    gridLayer.span = pitchWindow.span;
    return layer;
  }

  function rollBatch(key, hand, alpha, capacity, status = "open") {
    let batch = rollBatches.get(key);
    if (!batch) {
      batch = { hand, alpha, status, count: 0, rects: new Float64Array(Math.max(64, capacity) * 4), labels: [] };
      rollBatches.set(key, batch);
    }
    if (batch.rects.length < capacity * 4) {
      batch.rects = new Float64Array(capacity * 4);
    }
    return batch;
  }

  /**
   * Draw the visible notes in as few canvas state changes as possible: one
   * fill per (hand, velocity bucket) instead of a style change, a shadow and
   * a fill per note.
   */
  function drawRollNotes(notes, {
    nowBeat,
    height,
    pxPerBeat,
    pxPerPitch,
    playheadOffset: offset,
    pitchWindow,
    selectedNoteId,
    judged = null,
  }) {
    lastNoteCount = notes.length;
    const dense = notes.length > DENSE_ROLL_NOTES;
    const noteWidth = Math.max(4, pxPerPitch - 2);
    let selectedRect = null;

    for (const batch of rollBatches.values()) {
      batch.count = 0;
      batch.labels.length = 0;
    }

    for (const note of notes) {
      const y = beatToRollY(note.startBeat, nowBeat, pxPerBeat, height, offset);
      const noteHeight = noteVisualHeight(note, pxPerBeat);
      if (y + noteHeight < -40 || y - noteHeight > height) {
        continue;
      }
      const x = (note.pitch - pitchWindow.low) * pxPerPitch + 1;
      const top = y - noteHeight;
      const hand = note.hand === "left" ? "left" : "right";
      // A judged note says how it went: green when hit, faded with a red
      // outline when missed.  Both stay batched — one fill per status.
      // `hit` is every judged note, so a miss is checked first.
      const status = judged?.missed.has(note.id) ? "missed" : judged?.hit.has(note.id) ? "hit" : "open";
      const baseAlpha = Math.round(velocityAlpha(note.velocity) * ALPHA_STEPS) / ALPHA_STEPS;
      const alpha = status === "missed" ? 0.22 : status === "hit" ? 0.95 : baseAlpha;
      const batch = rollBatch(`${hand}:${alpha}:${status}`, hand, alpha, notes.length, status);
      const batchOffset = batch.count * 4;
      batch.rects[batchOffset] = x;
      batch.rects[batchOffset + 1] = top;
      batch.rects[batchOffset + 2] = noteWidth;
      batch.rects[batchOffset + 3] = noteHeight;
      batch.count += 1;

      if (!dense) {
        // Labels need their own text state per note, so they stay out of the
        // batched fill and only run while the roll is sparse enough to read.
        batch.labels.push(note);
      }
      if (note.id === selectedNoteId) {
        selectedRect = [x, top, noteWidth, noteHeight];
      }
    }

    for (const batch of rollBatches.values()) {
      if (batch.count === 0) {
        continue;
      }
      const color = batch.status === "hit"
        ? themeRgb("--good", [112, 212, 123])
        : batch.hand === "left"
          ? themeRgb("--left", [255, 159, 28])
          : themeRgb("--right", [88, 199, 243]);
      ctx.fillStyle = `rgba(${color[0]}, ${color[1]}, ${color[2]}, ${batch.alpha})`;
      if (!dense && batch.status !== "missed") {
        ctx.shadowColor = `rgb(${color[0]}, ${color[1]}, ${color[2]})`;
        ctx.shadowBlur = batch.status === "hit" ? 18 : 12;
      }
      ctx.beginPath();
      for (let index = 0; index < batch.count; index += 1) {
        const rectOffset = index * 4;
        const x = batch.rects[rectOffset];
        const top = batch.rects[rectOffset + 1];
        const width = batch.rects[rectOffset + 2];
        const noteHeight = batch.rects[rectOffset + 3];
        if (dense) {
          // At this density the 6 px corners are a pixel wide: a plain rect is
          // the same picture for a fraction of the path cost.
          ctx.rect(x, top, width, noteHeight);
        } else {
          addRoundedRect(x, top, width, noteHeight, 6);
        }
      }
      ctx.fill();
      ctx.shadowBlur = 0;
      if (batch.status === "missed") {
        ctx.strokeStyle = themeColor("--bad", "#ff6b6b");
        ctx.lineWidth = 1.5;
        ctx.stroke();
      }

      for (let index = 0; index < batch.labels.length; index += 1) {
        const rectOffset = index * 4;
        drawNoteLabel(
          batch.labels[index],
          batch.rects[rectOffset],
          batch.rects[rectOffset + 1],
          batch.rects[rectOffset + 2],
          batch.rects[rectOffset + 3],
        );
      }
    }

    if (selectedRect) {
      ctx.strokeStyle = themeColor("--text", "#eef1f3");
      ctx.lineWidth = 2;
      strokeRoundedRect(selectedRect[0], selectedRect[1], selectedRect[2], selectedRect[3], 6);
    }
  }

  /**
   * @param {RenderScene} scene
   * @param {RollGeometry} view
   */
  function drawGrid(scene, view) {
    const { width, height, pxPerPitch, pxPerBeat, visibleBeats } = view;
    const nowBeat = scene.nowBeat;
    const layer = pitchGridLayer(scene.pitchWindow, width, height, pxPerPitch);
    if (layer) {
      ctx.drawImage(layer, 0, 0, width, height);
    }

    // Beat lines on the quarter-note grid.
    ctx.strokeStyle = themeColor("--roll-line", "#343c44");
    const firstBeat = Math.floor(nowBeat);
    const lastBeat = firstBeat + visibleBeats + 2;
    ctx.lineWidth = 1;
    for (let beat = firstBeat; beat < lastBeat; beat += 1) {
      const y = beatToRollY(beat, nowBeat, pxPerBeat, height, view.playheadOffset);
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(width, y);
      ctx.stroke();
    }

    // Bar lines come from the meter map, so 6/8 and 3/8 bars land where the
    // music has them instead of every four beats.
    ctx.strokeStyle = themeColor("--roll-bar", "#4a5661");
    ctx.lineWidth = 2;
    for (const bar of scene.barsInRange(Math.max(0, firstBeat - 1), lastBeat)) {
      const y = beatToRollY(bar.beat, nowBeat, pxPerBeat, height, view.playheadOffset);
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(width, y);
      ctx.stroke();

      // P15: Draw faint bar numbers at the left edge
      if (pxPerBeat >= 28 && y > 10 && y < height - 10) {
        ctx.fillStyle = colorWithAlpha(themeColor("--muted", "#a9b1ba"), 0.40);
        ctx.font = "500 9px system-ui";
        ctx.textAlign = "start";
        ctx.textBaseline = "middle";
        ctx.fillText(String(bar.bar + 1), 4, y - 1);
        ctx.strokeStyle = themeColor("--roll-bar", "#4a5661");
      }
    }
  }

  /**
   * @param {RenderScene} scene
   * @param {RollGeometry} view
   */
  function drawBarSelection(scene, view) {
    const selection = scene.barSelection;
    if (!selection) {
      return;
    }
    const { width, height, pxPerBeat } = view;
    const top = beatToRollY(selection.endBeat, scene.nowBeat, pxPerBeat, height, view.playheadOffset);
    const bottom = beatToRollY(selection.startBeat, scene.nowBeat, pxPerBeat, height, view.playheadOffset);
    const y = Math.max(0, Math.min(top, bottom));
    const h = Math.min(height, Math.max(top, bottom)) - y;
    if (h <= 0) {
      return;
    }
    ctx.fillStyle = themeColor("--roll-selection", "rgba(112, 212, 123, 0.1)");
    ctx.fillRect(0, y, width, h);
    ctx.strokeStyle = themeColor("--roll-selection-line", "rgba(112, 212, 123, 0.72)");
    ctx.lineWidth = 2;
    ctx.strokeRect(0, y, width, h);
  }

  /** @param {RenderScene} scene */
  function drawCountIn(scene, width, height) {
    if (scene.countIn === null || scene.countIn === undefined) {
      return;
    }
    ctx.fillStyle = "#eef1f3";
    ctx.font = "64px system-ui";
    ctx.textAlign = "center";
    ctx.fillText(String(Math.ceil(scene.countIn)), width / 2, height / 2);
    ctx.textAlign = "start";
  }

  function drawNoteLabel(note, x, y, width, height) {
    // Show labels on mobile too — reduce thresholds from 14/24 to 8/16
    if (width < 8 || height < 16) {
      return;
    }
    const label = pitchName(note.pitch);
    // Adaptive font: scale down for very narrow notes
    const fontSize = Math.max(7, Math.min(13, Math.min(width - 2, height * 0.5)));
    ctx.save();
    ctx.translate(x + width / 2, y + height - 3);
    ctx.font = `700 ${fontSize}px system-ui`;
    ctx.textAlign = "center";
    ctx.textBaseline = "bottom";
    ctx.fillStyle = "rgba(5, 7, 10, 0.58)";
    const labelWidth = Math.min(width - 3, ctx.measureText(label).width + 6);
    fillRoundedRect(-labelWidth / 2, -fontSize - 1, labelWidth, fontSize + 4, 4);
    ctx.fillStyle = "rgba(255, 255, 255, 0.94)";
    ctx.fillText(label, 0, -1);
    ctx.restore();
  }

  function fillRoundedRect(x, y, width, height, radius) {
    roundedRectPath(x, y, width, height, radius);
    ctx.fill();
  }

  function strokeRoundedRect(x, y, width, height, radius) {
    roundedRectPath(x, y, width, height, radius);
    ctx.stroke();
  }

  /** Append one rounded rect to the current path (no beginPath, no fill). */
  function addRoundedRect(x, y, width, height, radius) {
    const r = Math.min(radius, width / 2, height / 2);
    if (typeof ctx.roundRect === "function") {
      ctx.roundRect(x, y, width, height, r);
      return;
    }
    ctx.moveTo(x + r, y);
    ctx.lineTo(x + width - r, y);
    ctx.quadraticCurveTo(x + width, y, x + width, y + r);
    ctx.lineTo(x + width, y + height - r);
    ctx.quadraticCurveTo(x + width, y + height, x + width - r, y + height);
    ctx.lineTo(x + r, y + height);
    ctx.quadraticCurveTo(x, y + height, x, y + height - r);
    ctx.lineTo(x, y + r);
    ctx.quadraticCurveTo(x, y, x + r, y);
    ctx.closePath();
  }

  function roundedRectPath(x, y, width, height, radius) {
    const r = Math.min(radius, width / 2, height / 2);
    ctx.beginPath();
    if (typeof ctx.roundRect === "function") {
      ctx.roundRect(x, y, width, height, r);
      return;
    }
    ctx.moveTo(x + r, y);
    ctx.lineTo(x + width - r, y);
    ctx.quadraticCurveTo(x + width, y, x + width, y + r);
    ctx.lineTo(x + width, y + height - r);
    ctx.quadraticCurveTo(x + width, y + height, x + width - r, y + height);
    ctx.lineTo(x + r, y + height);
    ctx.quadraticCurveTo(x, y + height, x, y + height - r);
    ctx.lineTo(x, y + r);
    ctx.quadraticCurveTo(x, y, x + r, y);
    ctx.closePath();
  }

  return {
    drawEmpty,
    drawScene,
    geometry,
    invalidateLayout,
    invalidateTheme,
    resize,
    themeColor,
    /** Notes drawn in the last frame. */
    noteCount: () => lastNoteCount,
    /** Render-time percentiles against the budget (D6). */
    summary: () => profile.summary(),
    resetProfile: () => profile.reset(),
    canvasSize: () => canvasSize,
  };
}
