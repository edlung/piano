import { pitchName, noteVisualHeight, beatToRollY } from "../piano-utils.js";
import { createKeyPlate } from "./keyplate.js";
import {drawTraces} from "./touch-trace.js";
import { lanes } from "./geometry.js";

const palette = {
  left: {
    body: "#51e5d3",
    bright: "#89fff0",
    border: "#acfff3",
    shade: "#21c8b8",
    ink: "#083d40",
    rgb: "71,249,223",
  },
  right: {
    body: "#b087ff",
    bright: "#d3b6ff",
    border: "#e4caff",
    shade: "#9759f7",
    ink: "#311951",
    rgb: "175,114,255",
  },
};

palette.hit = { ...palette.left, shade: "#28b87b", body: "#49e699", bright: "#c0ffda" };
palette.missed = { ...palette.right, shade: "#bb3c59", body: "#ff667a", bright: "#ffb3bd" };

/** As long as the key's fade in keys.css. */
const RELEASE_MS = 260;
/** Beyond this many notes at once the halos would only merge into fog. */
const CROWD = 260;
/** Halos kept ready; a song needs a few dozen. */
const MAX_STAMPS = 240;
/** Short notes share a halo with others about as tall, stretched to fit. */
const HALO_STEP = 6;

export function createPainter(ctx, keyboard, prefs) {
  let w,
    h,
    unit,
    veil,
    reserved,
    dense,
    columns,
    signature = "";
  /** Names of the sounding notes, written after the glow so it cannot wash them out. */
  const captions = [];
  let lastLights = new Map();
  /**
   * Soft light is costly to blur, so every shape is blurred once and stamped
   * from then on: a page full of notes stays as smooth as a bar of melody.
   * @type {Map<string, HTMLCanvasElement>}
   */
  const stamps = new Map();
  let scale = 1;
  const drawKeys = createKeyPlate(keyboard);

  function stamp(key, width, height, draw) {
    let canvas = stamps.get(key);
    if (!canvas) {
      if (stamps.size >= MAX_STAMPS) stamps.clear();
      canvas = document.createElement("canvas");
      canvas.width = Math.max(1, Math.ceil(width * scale));
      canvas.height = Math.max(1, Math.ceil(height * scale));
      const pen = canvas.getContext("2d");
      pen.scale(scale, scale);
      draw(pen);
      stamps.set(key, canvas);
    }
    return canvas;
  }
  function layout(view, window) {
    const ratio = globalThis.devicePixelRatio || 1;
    const next = [view.width, view.height, view.playheadOffset, window.low, window.high, ratio].join("/");
    if (signature === next) return;
    signature = next;
    scale = ratio;
    stamps.clear();
    w = view.width;
    h = Math.max(1, view.height - view.playheadOffset);
    columns = lanes(window, w);
    unit = columns.get(window.low).unit;
    drawKeys(columns, w);
    reserved = h < 230 ? 41 : w <= 820 ? 78 : 101;
    veil = ctx.createLinearGradient(0, 0, 0, Math.min(h * 0.48, reserved + 66));
    veil.addColorStop(0, "transparent");
    veil.addColorStop(w < 1100 || h > w * 0.58 ? 0.54 : 0.22, "rgba(0,0,0,.045)");
    veil.addColorStop(1, "black");
  }
  function grid(scene, view) {
    for (const [key, lane] of columns) {
      if (lane.black) continue;
      ctx.fillStyle = key % 12 === 0 ? "#c0c1f91a" : "#b8bcf10a";
      ctx.fillRect(Math.round(lane.x - unit / 2), 0, 1, h);
    }
    const edge = w < 650 ? 9 : Math.round(w * 0.017);
    ctx.font = "500 11px system-ui";
    ctx.textAlign = "left";
    ctx.textBaseline = "middle";
    for (const bar of scene.barsInRange(
      Math.max(0, scene.nowBeat - 1),
      scene.nowBeat + view.visibleBeats + 1,
    )) {
      const y = Math.round(h - (bar.beat - scene.nowBeat) * view.pxPerBeat);
      if (y < 10 || y > h - 12) continue;
      // The title and its cover sit in the reserved band: no numbers under them.
      if (y > reserved + 6) {
        ctx.fillStyle = "#d4d7f199";
        ctx.fillText(String(bar.bar + 1), edge, y);
      }
      ctx.fillStyle = "#c4c9f51d";
      ctx.fillRect(edge + 24, y, w, 1);
    }
  }
  /** The looped bars stay clear, the music around them steps back. */
  function loopRange(scene, view) {
    const range = scene.barSelection;
    if (!range) return;
    const at = (beat) => h - (beat - scene.nowBeat) * view.pxPerBeat;
    const top = at(range.endBeat);
    const bottom = at(range.startBeat);
    ctx.fillStyle = "rgba(7,8,18,.5)";
    if (top > 0) ctx.fillRect(0, 0, w, Math.min(h, top));
    if (bottom < h) ctx.fillRect(0, Math.max(0, bottom), w, h - Math.max(0, bottom));
    for (const y of [top, bottom]) {
      if (y < 0 || y > h - 4) continue;
      const line = ctx.createLinearGradient(0, 0, w, 0);
      line.addColorStop(0, "rgba(205,184,255,0)");
      line.addColorStop(0.5, "rgba(205,184,255,.75)");
      line.addColorStop(1, "rgba(205,184,255,0)");
      ctx.fillStyle = line;
      ctx.fillRect(0, Math.round(y) - 1, w, 2);
    }
  }

  /** One numeral per beat: it lands large and settles while a ring runs out. */
  function countIn(left) {
    if (left === null || left === undefined || left <= 0) return;
    const rest = left - Math.floor(left) || 1;
    const x = w / 2;
    const y = h * 0.52;
    const radius = Math.max(34, Math.min(62, h * 0.15));
    const settle = prefs.reduced ? 1 : 1 + 0.16 * Math.max(0, (rest - 0.7) / 0.3);
    ctx.save();
    ctx.fillStyle = "rgba(12,13,24,.62)";
    ctx.beginPath();
    ctx.arc(x, y, radius, 0, Math.PI * 2);
    ctx.fill();
    ctx.lineWidth = 3;
    ctx.lineCap = "round";
    ctx.strokeStyle = "rgba(255,255,255,.13)";
    ctx.stroke();
    ctx.strokeStyle = "#c4abff";
    ctx.beginPath();
    ctx.arc(x, y, radius, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * (prefs.reduced ? 1 : rest));
    ctx.stroke();
    ctx.translate(x, y);
    ctx.scale(settle, settle);
    ctx.fillStyle = "#f7f5ff";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.font = "600 " + Math.round(radius * 0.98) + "px -apple-system, BlinkMacSystemFont, Inter, system-ui, sans-serif";
    ctx.fillText(String(Math.ceil(left)), 0, radius * 0.05);
    ctx.restore();
  }

  /** The halo of a note: caps stamped as they are, the middle stretched. */
  function halo(color, left, top, width, height, radius, active) {
    const blur = active ? 27 : 16;
    const pad = Math.ceil(blur * 1.25);
    // Too short to have a middle: a stamp of its own for each height.
    const tall = height > pad * 2 + 4;
    const body = tall ? pad * 2 + 4 : Math.max(1, Math.round(height / HALO_STEP)) * HALO_STEP;
    const full = body + pad * 2;
    const image = stamp(["halo", color.rgb, width.toFixed(1), body, active].join("/"), width + pad * 2, full, (pen) => {
      // Only the shadow lands on the stamp; the shape casting it stays outside.
      const away = width + pad * 4;
      pen.shadowColor = "rgba(" + color.rgb + "," + (active ? 0.78 : 0.46) + ")";
      pen.shadowBlur = blur * scale;
      pen.shadowOffsetX = away * scale;
      pen.beginPath();
      pen.roundRect(pad - away, pad, width, body, radius);
      pen.fill();
    });
    const snap = (value) => Math.round(value * scale) / scale;
    const x = snap(left - pad);
    const y = snap(top - pad);
    const wide = image.width / scale;
    if (!tall) {
      ctx.drawImage(image, x, y, wide, height + pad * 2);
      return;
    }
    const cap = pad * 2;
    const end = snap(top + height + pad);
    const src = Math.round(cap * scale);
    ctx.drawImage(image, 0, 0, image.width, src, x, y, wide, cap);
    ctx.drawImage(image, 0, src, image.width, Math.max(1, Math.round(4 * scale) - 1), x, y + cap, wide, end - y - cap * 2);
    ctx.drawImage(image, 0, image.height - src, image.width, src, x, end - cap, wide, cap);
  }

  function drawNote(note, lane, y, bottom, active, status, selected, opacity=1) {
    const color = status === "open" ? (palette[note.hand] ?? palette.right) : palette[status];
    const { x, noteWidth: width } = lane;
    const left = x - width / 2;
    const height = Math.max(6, bottom - y);
    const radius = Math.min(width * 0.24, 8, height * 0.34);
    if (y < 0) {
      y = -radius;
    }
    const top = Math.max(y, -radius);
    const end = Math.max(top + 5, bottom);
    const fade = opacity * (status === "missed" ? 0.52 : 1) * Math.min(1, Math.max(0, (end - 1) / (h * 0.19)));
    ctx.globalAlpha = fade;
    if (!dense) halo(color, left, top, width, end - top, radius, active);
    const gradient = ctx.createLinearGradient(x, top, x, end);
    gradient.addColorStop(0, color.shade);
    gradient.addColorStop(0.55, color.body);
    gradient.addColorStop(1, active ? "#f8ffff" : color.bright);
    ctx.beginPath();
    ctx.roundRect(left, top, width, end - top, radius);
    ctx.fillStyle = gradient;
    ctx.fill();
    ctx.strokeStyle = selected ? "#fff" : color.border;
    ctx.globalAlpha = fade * 0.77;
    ctx.lineWidth = selected ? 3 : 1;
    ctx.stroke();
    ctx.globalAlpha = fade;
    const edge = Math.min(end, h - (active ? 7 : 0));
    if (prefs.names && width >= 9 && edge - top > 13) {
      const caption = pitchName(note.pitch).replace(/-?\d+$/, "");
      const font = Math.min(
        14,
        Math.max(8, Math.round(Math.min(width * 0.56, (edge - top) * 0.58))),
        caption.length > 1 ? 11 : 14,
      );
      const text = {
        caption,
        font,
        x,
        y: edge - Math.min((edge - top) / 2, font * 1.12) + 0.5,
        width: width - 1,
        ink: color.ink,
        fade,
        upright: true,
      };
      // "Соль" in a narrow lane: read it upwards rather than squeeze it.
      const length = caption.length * 7.2;
      if (length > width * 1.3) {
        if (edge - top < length + 8) return void (ctx.globalAlpha = 1);
        Object.assign(text, { font: Math.min(11, Math.round(width * 0.8)), y: edge - length / 2 - 5, width: length, upright: false });
      }
      if (active) captions.push(text);
      else write(text);
    }
    ctx.globalAlpha = 1;
  }

  function write({ caption, font, x, y, width, ink, fade, upright }) {
    ctx.globalAlpha = fade;
    ctx.fillStyle = ink;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.font = "600 " + font + "px -apple-system, BlinkMacSystemFont, Arial, sans-serif";
    if (upright) {
      ctx.fillText(caption, x, y, width);
    } else {
      ctx.save();
      ctx.translate(x, y);
      ctx.rotate(-Math.PI / 2);
      ctx.fillText(caption, 0, 0, width);
      ctx.restore();
    }
    ctx.globalAlpha = 1;
  }

  // Sparks are deterministic so scrubbing and pausing never jump to a new pattern.
  function strike(x, hand, now, intensity) {
    const rgb = palette[hand].rgb;
    const size = Math.max(38, Math.min(90, unit * 2.3));
    const reduced = prefs.reduced;
    const time = reduced ? 4 : now / 1000;
    const half = size * 1.15;
    const flash = stamp("flash/" + hand, half * 2, size, (pen) => {
      const glow = pen.createRadialGradient(half, size, 1, half, size, size);
      glow.addColorStop(0, "rgba(255,255,255,.98)");
      glow.addColorStop(0.1, "rgba(" + rgb + ",.65)");
      glow.addColorStop(0.38, "rgba(" + rgb + ",.21)");
      glow.addColorStop(1, "rgba(" + rgb + ",0)");
      pen.fillStyle = glow;
      pen.fillRect(0, 0, half * 2, size);
      pen.translate(half, size);
      pen.scale(1, 0.095);
      const spark = pen.createRadialGradient(0, 0, 0, 0, 0, half);
      spark.addColorStop(0, "#fff");
      spark.addColorStop(0.24, "rgba(255,255,255,.9)");
      spark.addColorStop(1, "rgba(" + rgb + ",0)");
      pen.fillStyle = spark;
      pen.fillRect(-half, -size, half * 2, size);
    });
    ctx.globalAlpha = intensity * (0.9 + 0.08 * Math.cos(time * 3 + x));
    ctx.drawImage(flash, x - half, h - size, half * 2, size);
    if (prefs.sparks && !reduced) {
      for (let i = 1; i <= 34; i++) {
        const life = (time * (0.24 + 0.029 * (i % 11)) + i * 0.618 + x * 0.02) % 1;
        const dx = Math.sin(i * 57 + x) * size * (0.13 + life * 0.81);
        const dy = life * (30 + ((i * 29) % 83));
        const radius = i % 4 === 0 ? 1.65 : 0.96;
        const tint = i % 3 === 0 ? "#fff" : palette[hand].bright;
        const dot = stamp("dot/" + tint, 8, 8, (pen) => {
          pen.fillStyle = tint;
          pen.beginPath();
          pen.arc(4, 4, 3.5, 0, Math.PI * 2);
          pen.fill();
        });
        const box = (radius * 8) / 3.5;
        ctx.globalAlpha = (1 - life) * intensity;
        ctx.drawImage(dot, x + dx - box / 2, h - dy - box / 2, box, box);
      }
    }
    ctx.globalAlpha = 1;
  }

  function lightKeys(held) {
    for (const [key] of lastLights) {
      if (!held.has(key)) {
        key.classList.remove("lit");
        // The key fades out in the colour it was lit in; forgetting the hand at
        // once made every left-hand key flash violet on release.
        setTimeout(() => {
          if (!key.classList.contains("lit")) delete key.dataset.hand;
        }, RELEASE_MS);
      }
    }
    for (const [key, hand] of held) {
      if (lastLights.get(key) === hand) continue;
      key.dataset.hand = hand;
      key.classList.add("lit");
    }
    lastLights = held;
  }
  function paint(scene, view, notes) {
    layout(view, scene.pitchWindow);
    ctx.save();
    ctx.clearRect(0, 0, view.width, view.height);
    grid(scene, view);
    captions.length = 0;
    const held = new Map();
    dense = notes.length > CROWD;
    for (const n of notes) {
      const lane = columns.get(n.pitch);
      if (!lane || n.startBeat + n.durationBeats <= scene.nowBeat) continue;
      const bottom = beatToRollY(n.startBeat, scene.nowBeat, view.pxPerBeat, view.height, view.playheadOffset);
      if (bottom <= 0) continue;
      const top = bottom - Math.max(7, noteVisualHeight(n, view.pxPerBeat) - 3);
      const active = n.startBeat <= scene.nowBeat + 0.00001;
      const status = scene.judged?.missed.has(n.id) ? "missed" : scene.judged?.hit.has(n.id) ? "hit" : "open";
      drawNote(n, lane, top, Math.min(h + 7, bottom), active, status, n.id === scene.selectedNoteId, scene.cueOpacity?.(n,scene.nowBeat)??1);
      if (active && status === "open" && (!scene.waiting || Math.abs(n.startBeat - scene.nowBeat) < 0.001)) {
        const key = keyboard.children[n.pitch - scene.pitchWindow.low];
        if (key) held.set(key, n.hand === "left" ? "left" : "right");
      }
    }
    loopRange(scene, view);
    ctx.globalCompositeOperation = "destination-in";
    ctx.fillStyle = veil;
    ctx.fillRect(0, 0, w, h);
    ctx.globalCompositeOperation = "source-over";
    const now = performance.now();
    for (const [key, hand] of held) {
      strike(columns.get(Number(key.dataset.pitch)).x, hand, now, 1);
    }
    captions.forEach(write);
    drawTraces(ctx,columns,scene.traces,scene.nowBeat,h,view.pxPerBeat);
    countIn(scene.countIn);
    lightKeys(held);
    ctx.restore();
  }
  return { paint, clear: () => lightKeys(new Map()) };
}
