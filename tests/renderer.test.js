/**
 * Renderer tests (D1/D6).
 *
 * The roll's drawing used to live in main.js, where a canvas test was not
 * possible: main.js wires the DOM, Web Audio and MIDI at import time.  The
 * renderer now owns its canvas and draws from an explicit scene, so a fake 2D
 * context is enough to check what the frame is actually made of — the batched
 * fills, the cached grid layer, the dense-roll trade and the geometry a hit
 * test depends on.
 */

import assert from "node:assert/strict";

// --- a 2D context that records what it was asked to draw ------------------

function createFakeContext() {
  const ops = [];
  const ctx = {
    ops,
    fillStyle: "",
    strokeStyle: "",
    lineWidth: 0,
    shadowColor: "",
    shadowBlur: 0,
    font: "",
    textAlign: "",
    textBaseline: "",
    setTransform: (...args) => ops.push(["setTransform", ...args]),
    fillRect: (...args) => ops.push(["fillRect", ...args]),
    strokeRect: (...args) => ops.push(["strokeRect", ...args]),
    rect: (...args) => ops.push(["rect", ...args]),
    fillText: (text) => ops.push(["fillText", text]),
    measureText: (text) => ({ width: text.length * 6 }),
    beginPath: () => ops.push(["beginPath"]),
    closePath: () => ops.push(["closePath"]),
    moveTo: (...args) => ops.push(["moveTo", ...args]),
    lineTo: (...args) => ops.push(["lineTo", ...args]),
    quadraticCurveTo: () => ops.push(["quadraticCurveTo"]),
    stroke: () => ops.push(["stroke"]),
    fill: () => ops.push(["fill", ctx.shadowBlur, ctx.fillStyle]),
    drawImage: () => ops.push(["drawImage"]),
    save: () => ops.push(["save"]),
    restore: () => ops.push(["restore"]),
    translate: () => ops.push(["translate"]),
    createLinearGradient: () => ({ addColorStop() {} }),
  };
  return /** @type {any} */ (ctx);
}

function createFakeCanvas(width, height) {
  const ctx = createFakeContext();
  return /** @type {any} */ ({
    clientWidth: width,
    clientHeight: height,
    width: 0,
    height: 0,
    getContext: () => ctx,
    getBoundingClientRect: () => ({ width, height }),
    ctx,
  });
}

/** Offscreen canvases the renderer creates for its cached pitch grid. */
let layersCreated = 0;

function installFakeDom() {
  layersCreated = 0;
  globalThis.document = /** @type {any} */ ({
    body: {},
    createElement(tag) {
      assert.equal(tag, "canvas");
      layersCreated += 1;
      return createFakeCanvas(0, 0);
    },
  });
  globalThis.window = /** @type {any} */ ({ devicePixelRatio: 1 });
  // Distinct colours per variable, so a fill can be told apart from a label's
  // backing plate.
  globalThis.getComputedStyle = /** @type {any} */ (() => ({
    getPropertyValue: (name) => (name === "--left" ? "#ff9f1c" : "#58c7f3"),
  }));
}

installFakeDom();

const { createRenderer, DENSE_ROLL_NOTES } = await import("../apps/web/src/renderer.js");

/** The plate behind a note label is a fill too — it is not a note batch. */
const LABEL_PLATE = "rgba(5, 7, 10, 0.58)";

/** @param {{ops: any[][]}} ctx */
function noteFills(ctx) {
  return ctx.ops.filter((op) => op[0] === "fill" && op[2] !== LABEL_PLATE);
}

const KEYBOARD = /** @type {any} */ ({ getBoundingClientRect: () => ({ height: 80 }) });

function makeRenderer(width = 800, height = 600) {
  const canvas = createFakeCanvas(width, height);
  const renderer = createRenderer({ canvas, keyboard: KEYBOARD });
  return { renderer, canvas, ctx: canvas.ctx };
}

function note(id, pitch, startBeat, extra = {}) {
  return { id, pitch, startBeat, durationBeats: 1, velocity: 80, hand: "right", ...extra };
}

const WINDOW_24 = { low: 48, high: 71, span: 24 };

function scene(notes, overrides = {}) {
  return {
    nowBeat: 0,
    pitchWindow: WINDOW_24,
    notes,
    barsInRange: () => [{ bar: 0, beat: 0 }, { bar: 1, beat: 4 }],
    barSelection: null,
    selectedNoteId: null,
    countIn: null,
    overlay: null,
    ...overrides,
  };
}

// --- the empty roll -------------------------------------------------------

{
  const { renderer, canvas, ctx } = makeRenderer();
  renderer.drawEmpty("Загрузи MIDI-файл");
  const texts = ctx.ops.filter((op) => op[0] === "fillText").map((op) => op[1]);
  assert.deepEqual(texts, ["Загрузи MIDI-файл"], "the placeholder is drawn once");
  assert.ok(ctx.ops.some((op) => op[0] === "fillRect"), "the background is filled");
  // The canvas is sized for the device pixel ratio on the first measurement.
  assert.equal(canvas.width, 800);
  assert.equal(canvas.height, 600);
}

// A canvas too small to read gets the background and nothing else.
{
  const { renderer, ctx } = makeRenderer(80, 30);
  renderer.drawEmpty("Загрузи MIDI-файл");
  assert.equal(ctx.ops.filter((op) => op[0] === "fillText").length, 0);
}

// --- geometry is the geometry the frame is drawn with ---------------------

{
  const { renderer } = makeRenderer(800, 600);
  const view = renderer.geometry(WINDOW_24);
  assert.equal(view.width, 800);
  assert.equal(view.height, 600);
  assert.equal(view.pxPerPitch, 800 / 24);
  assert.equal(view.visibleBeats, 16, "600 px fits 16 beats at >=28 px each");
  assert.equal(view.pxPerBeat, 600 / 16);
  assert.equal(view.playheadOffset, 80, "measured from the keyboard element");
}

// The scene may hand over a function, which is called with that same geometry.
{
  const { renderer } = makeRenderer(800, 600);
  let seen = null;
  renderer.drawScene(scene((view) => {
    seen = view;
    return [];
  }));
  assert.deepEqual(seen, renderer.geometry(WINDOW_24));
}

// --- batched note fills --------------------------------------------------

{
  // Three notes, two hands, two velocity buckets -> one fill per bucket.
  const { renderer, ctx } = makeRenderer();
  renderer.drawScene(scene([
    note("a", 60, 0),
    note("b", 62, 1),
    note("c", 64, 2, { hand: "left" }),
  ]));
  const fills = noteFills(ctx);
  assert.equal(fills.length, 2, "one fill per (hand, velocity bucket)");
  assert.ok(fills.every((op) => op[1] > 0), "sparse rolls keep the glow");
  assert.equal(renderer.noteCount(), 3);
  const labels = ctx.ops
    .filter((op) => op[0] === "fillText")
    .map((op) => op[1])
    .filter((text) => /^[A-G]/.test(text));
  assert.deepEqual(labels, ["C4", "D4", "E4"], "sparse rolls label every note");
}

{
  // Same velocity and hand: all three notes land in one fill.
  const { renderer, ctx } = makeRenderer();
  renderer.drawScene(scene([note("a", 60, 0), note("b", 62, 1), note("c", 64, 2)]));
  assert.equal(noteFills(ctx).length, 1);
}

{
  // Above the density threshold the glow and the labels go, the notes stay.
  const notes = [];
  for (let index = 0; index <= DENSE_ROLL_NOTES; index += 1) {
    notes.push(note(`n${index}`, 48 + (index % 24), index * 0.05));
  }
  const { renderer, ctx } = makeRenderer();
  renderer.drawScene(scene(notes));
  const fills = noteFills(ctx);
  assert.equal(fills.length, 1);
  assert.equal(fills[0][1], 0, "no shadow at this density");
  assert.equal(
    ctx.ops.filter((op) => op[0] === "rect").length,
    notes.length,
    "every note is still drawn, as a plain rect",
  );
  assert.equal(renderer.noteCount(), notes.length);
}

// Notes outside the vertical window are skipped before any path work.
{
  const { renderer, ctx } = makeRenderer();
  renderer.drawScene(scene([note("far", 60, 500)]));
  assert.equal(noteFills(ctx).length, 0);
  assert.equal(renderer.noteCount(), 1, "the scene's list is reported as handed over");
}

// The selected note gets an outline of its own.
{
  const { renderer, ctx } = makeRenderer();
  renderer.drawScene(scene([note("a", 60, 0)], { selectedNoteId: "a" }));
  assert.ok(ctx.ops.some((op) => op[0] === "stroke"));
}

// --- the cached pitch-grid layer ----------------------------------------

{
  const { renderer } = makeRenderer();
  layersCreated = 0;
  renderer.drawScene(scene([]));
  assert.equal(layersCreated, 1, "the grid layer is built once");
  renderer.drawScene(scene([]));
  renderer.drawScene(scene([]));
  assert.equal(layersCreated, 1, "and reused while its inputs are unchanged");

  renderer.drawScene(scene([], { pitchWindow: { low: 36, high: 83, span: 48 } }));
  assert.equal(layersCreated, 2, "a new pitch window rebuilds it");

  renderer.invalidateTheme();
  renderer.drawScene(scene([], { pitchWindow: { low: 36, high: 83, span: 48 } }));
  assert.equal(layersCreated, 3, "so does a theme change");
}

// --- bar lines come from the scene, not from a fixed four beats ----------

{
  const { renderer } = makeRenderer();
  const asked = [];
  renderer.drawScene(scene([], {
    nowBeat: 10,
    barsInRange: (from, to) => {
      asked.push([from, to]);
      return [{ bar: 4, beat: 12 }];
    },
  }));
  assert.equal(asked.length, 1, "the meter map is consulted once per frame");
  const [[from, to]] = asked;
  assert.ok(from <= 10 && to >= 10 + 16, `the visible range is covered: ${from}..${to}`);
}

// --- count-in and the dev overlay ---------------------------------------

{
  const { renderer, ctx } = makeRenderer();
  renderer.drawScene(scene([], { countIn: 1.2, barsInRange: () => [] }));
  const texts = ctx.ops.filter((op) => op[0] === "fillText").map((op) => op[1]);
  assert.ok(texts.includes("2"), `count-in rounds up to whole beats: ${texts}`);
}

{
  const { renderer, ctx } = makeRenderer();
  renderer.drawScene(scene([], { barsInRange: () => [] }));
  assert.equal(ctx.ops.filter((op) => op[0] === "fillText").length, 0, "no count-in by default");
}

{
  const { renderer, ctx } = makeRenderer();
  let calls = 0;
  renderer.drawScene(scene([], {
    overlay: () => {
      calls += 1;
      return "p50 1.0";
    },
  }));
  assert.equal(calls, 1);
  assert.ok(ctx.ops.some((op) => op[0] === "fillText" && op[1] === "p50 1.0"));
}

// --- the renderer measures its own work ---------------------------------

{
  const { renderer } = makeRenderer();
  assert.equal(renderer.summary().frames, 0);
  renderer.drawScene(scene([note("a", 60, 0)]));
  renderer.drawScene(scene([note("a", 60, 0)]));
  assert.equal(renderer.summary().frames, 2, "every frame is timed");
  renderer.resetProfile();
  assert.equal(renderer.summary().frames, 0);
}

// Layout is measured only when something could have changed it.
{
  const { renderer, canvas } = makeRenderer();
  renderer.drawScene(scene([]));
  let rects = 0;
  canvas.getBoundingClientRect = () => {
    rects += 1;
    return { width: 800, height: 600 };
  };
  renderer.drawScene(scene([]));
  renderer.drawScene(scene([]));
  assert.equal(rects, 0, "a clean layout is not re-measured per frame");
  renderer.invalidateLayout();
  renderer.drawScene(scene([]));
  assert.equal(rects, 1, "and is measured again once invalidated");
}

console.log("Renderer tests passed.");
