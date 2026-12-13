import { pitchName, noteVisualHeight, beatToRollY } from "../piano-utils.js";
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

export function createPainter(ctx, keyboard, prefs) {
  let w,
    h,
    unit,
    veil,
    dense,
    columns,
    signature = "";
  let lastLights = new Map();
  function layout(view, window) {
    const next = [view.width, view.height, view.playheadOffset, window.low, window.high].join("/");
    if (signature === next) return;
    signature = next;
    w = view.width;
    h = Math.max(1, view.height - view.playheadOffset);
    columns = lanes(window, w);
    unit = columns.get(window.low).unit;
    const reserved = h < 230 ? 41 : w <= 820 ? 78 : 101;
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
      ctx.fillStyle = "#d4d7f199";
      ctx.fillText(String(bar.bar + 1), edge, y);
      ctx.fillStyle = "#c4c9f51d";
      ctx.fillRect(edge + 24, y, w, 1);
    }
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
    if (dense) {
      ctx.fillStyle = color.body;
      ctx.fillRect(left, top, width, end - top);
      if (selected) {
        ctx.strokeStyle = "#fff";
        ctx.strokeRect(left, top, width, end - top);
      }
      ctx.globalAlpha = 1;
      return;
    }
    const gradient = ctx.createLinearGradient(x, top, x, end);
    gradient.addColorStop(0, color.shade);
    gradient.addColorStop(0.55, color.body);
    gradient.addColorStop(1, active ? "#f8ffff" : color.bright);
    ctx.beginPath();
    ctx.roundRect(left, top, width, end - top, radius);
    ctx.shadowColor = "rgba(" + color.rgb + "," + (active ? 0.78 : 0.46) + ")";
    ctx.shadowBlur = active ? 27 : 16;
    ctx.fillStyle = gradient;
    ctx.fill();
    ctx.shadowBlur = 0;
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
      ctx.fillStyle = color.ink;
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.font = "600 " + font + "px -apple-system, BlinkMacSystemFont, Arial, sans-serif";
      ctx.fillText(caption, x, edge - Math.min((edge - top) / 2, font * 1.12) + 0.5, width - 1);
    }
    ctx.globalAlpha = 1;
  }

  // Sparks are deterministic so scrubbing and pausing never jump to a new pattern.
  function strike(x, hand, now, intensity) {
    const rgb = palette[hand].rgb;
    const size = Math.max(38, Math.min(90, unit * 2.3));
    const reduced = prefs.reduced;
    const time = reduced ? 4 : now / 1000;
    const glow = ctx.createRadialGradient(x, h, 1, x, h, size);
    glow.addColorStop(0, "rgba(255,255,255,.98)");
    glow.addColorStop(0.1, "rgba(" + rgb + ",.65)");
    glow.addColorStop(0.38, "rgba(" + rgb + ",.21)");
    glow.addColorStop(1, "rgba(" + rgb + ",0)");
    ctx.globalAlpha = intensity * (0.9 + 0.08 * Math.cos(time * 3 + x));
    ctx.fillStyle = glow;
    ctx.fillRect(x - size, h - size, 2 * size, size);
    ctx.save();
    ctx.translate(x, h);
    ctx.scale(1, 0.095);
    const spark = ctx.createRadialGradient(0, 0, 0, 0, 0, size * 1.15);
    spark.addColorStop(0, "#fff");
    spark.addColorStop(0.24, "rgba(255,255,255,.9)");
    spark.addColorStop(1, "rgba(" + rgb + ",0)");
    ctx.fillStyle = spark;
    ctx.fillRect(-size * 1.15, -size, 2.3 * size, size);
    ctx.restore();
    if (prefs.sparks && !reduced) {
      for (let i = 1; i <= 34; i++) {
        const life = (time * (0.24 + 0.029 * (i % 11)) + i * 0.618 + x * 0.02) % 1;
        const dx = Math.sin(i * 57 + x) * size * (0.13 + life * 0.81);
        const dy = life * (30 + ((i * 29) % 83));
        const radius = i % 4 === 0 ? 1.65 : 0.96;
        ctx.globalAlpha = (1 - life) * intensity;
        ctx.fillStyle = i % 3 === 0 ? "#fff" : palette[hand].bright;
        ctx.beginPath();
        ctx.arc(x + dx, h - dy, radius, 0, Math.PI * 2);
        ctx.fill();
      }
    }
    ctx.globalAlpha = 1;
  }

  function lightKeys(held) {
    for (const [key] of lastLights) {
      if (!held.has(key)) {
        key.classList.remove("lit");
        delete key.dataset.hand;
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
    const held = new Map();
    dense = notes.length > 64;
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
    ctx.globalCompositeOperation = "destination-in";
    ctx.fillStyle = veil;
    ctx.fillRect(0, 0, w, h);
    ctx.globalCompositeOperation = "source-over";
    const now = performance.now();
    for (const [key, hand] of held) {
      strike(columns.get(Number(key.dataset.pitch)).x, hand, now, 1);
    }
    drawTraces(ctx,columns,scene.traces,scene.nowBeat,h,view.pxPerBeat);
    lightKeys(held);
    ctx.restore();
  }
  return { paint, clear: () => lightKeys(new Map()) };
}
