import { putAttribute, putText } from "../piano-utils.js";

/** A scrubber drawn from the arrangement, expressed in the app's beat units. */
export function installTimeline(app, seek) {
  const { doc, prefs, currentBeat, selectedChunk, songEndBeat, loopEnabled, state } = app;
  const $ = (id) => document.getElementById(id);
  const bar = $("timeline"),
    wave = /** @type {HTMLCanvasElement} */ ($("wave"));
  const ctx = wave.getContext("2d");
  const hint = $("hover-time"),
    marker = $("cursor"),
    region = $("loop-range"),
    parts = $("sections");
  let width = 0,
    height = 0,
    levels = [],
    drag = false,
    resume = false;
  let lastX = -1;
  /** The wave drawn twice, as heard and as still to come. */
  let played = null;
  let ahead = null;
  let drawnSections = "";

  /** A thin line under the wave: the fragments, each filled to its best result. */
  function sections() {
    const end = songEndBeat();
    const list = doc.arrangement && end ? app.fragments() : [];
    const key = end + list.map((part) => part.id + part.best + part.state + part.current).join();
    if (key === drawnSections) return;
    drawnSections = key;
    // Past this many the line would be dashes finer than their gaps.
    const shown = list.length > 1 && list.length <= 60 ? list : [];
    parts.replaceChildren(
      ...shown.map((part) => {
        const mark = document.createElement("i");
        mark.className = part.state + (part.current ? " current" : "");
        mark.style.left = (100 * part.startBeat) / end + "%";
        mark.style.width = (100 * (part.endBeat - part.startBeat)) / end + "%";
        mark.style.setProperty("--best", String(part.best ?? 0));
        return mark;
      }),
    );
  }

  function measure() {
    if (!doc.arrangement || !prefs.enabled || !wave.clientWidth) return;
    const ratio = Math.min(devicePixelRatio || 1, 2);
    width = wave.clientWidth;
    height = wave.clientHeight;
    wave.width = Math.round(width * ratio);
    wave.height = Math.round(height * ratio);
    ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
    const count = Math.floor(width / 3.8);
    const bins = new Float32Array(count);
    const length = songEndBeat() || 1;
    for (const n of doc.allNotes()) {
      const x = Math.max(0, Math.floor((n.startBeat / length) * count));
      const span = Math.min(22, Math.ceil((n.durationBeats / length) * count) + 2);
      for (let j = 0; j < span && j + x < count; j++) {
        bins[x + j] +=
          ((n.velocity ?? 75) / 127) ** 2 * (1 - (0.94 * j) / span) * (n.hand === "left" ? 1.3 : 1);
      }
    }
    const peak = Math.max(...bins, 0.001);
    levels = Array.from(bins, (v, i) => {
      const energy = (v / peak) ** 0.56;
      const crest = Math.abs(Math.sin((i + 13) * 82.39) * 21637.23) % 1;
      return 0.06 + energy * (0.58 + crest * 0.35) + Math.min(energy, 0.13) * crest;
    });
    lastX = -1;
    played = ahead = null;
    app.updateTimelineUi();
  }

  function position(beat, end, nowText, totalText) {
    if (!prefs.enabled || !end) return;
    const f = Math.max(0, Math.min(1, beat / end));
    marker.style.translate = f * width + "px";
    putText($("position"), nowText);
    putText($("length"), totalText);
    putAttribute(bar, "aria-valuenow", String(Math.round(f * 100)));
    putAttribute(bar, "aria-valuetext", nowText + " из " + totalText);
    putText($("bpm"), Math.round((doc.timeMap.bpmAtBeat(beat) * state.tempoPercent) / 100) + " уд/мин");
    const chunk = selectedChunk();
    const whole = !loopEnabled() && chunk.id === "__full__";
    if (region.hidden !== whole) region.hidden = whole;
    region.style.left = (100 * chunk.startBeat) / end + "%";
    region.style.width = (100 * (chunk.endBeat - chunk.startBeat)) / end + "%";
    const x = f * width;
    if (!width || Math.abs(lastX - x) < 0.3) return;
    lastX = x;
    // Two finished waves, joined at the playhead.
    played ??= drawWave("#b99aff");
    ahead ??= drawWave("#535467");
    const cut = Math.round(x * (wave.width / width));
    ctx.clearRect(0, 0, width, height);
    if (cut > 0) ctx.drawImage(played, 0, 0, cut, wave.height, 0, 0, (cut * width) / wave.width, height);
    if (cut < wave.width) {
      const rest = wave.width - cut;
      ctx.drawImage(ahead, cut, 0, rest, wave.height, (cut * width) / wave.width, 0, (rest * width) / wave.width, height);
    }
  }

  function drawWave(color) {
    const canvas = document.createElement("canvas");
    canvas.width = wave.width;
    canvas.height = wave.height;
    const pen = canvas.getContext("2d");
    pen.scale(wave.width / width, wave.height / height);
    pen.lineWidth = 2.15;
    pen.lineCap = "round";
    pen.strokeStyle = color;
    pen.beginPath();
    levels.forEach((level, i) => {
      const pos = ((i + 0.5) * width) / levels.length;
      const dy = level * height * 0.46;
      pen.moveTo(pos, height / 2 - dy);
      pen.lineTo(pos, height / 2 + dy);
    });
    pen.stroke();
    return canvas;
  }

  function pointed(event) {
    return Math.min(1, Math.max(0, (event.clientX - bar.getBoundingClientRect().left) / width));
  }
  function move(event) {
    if (!width || !doc.arrangement) return;
    const f = pointed(event);
    const beat = f * songEndBeat();
    const seconds = Math.floor((doc.timeMap.beatToSeconds(beat) * 100) / state.tempoPercent);
    hint.hidden = false;
    hint.textContent =
      Math.floor(seconds / 60) +
      ":" +
      String(seconds % 60).padStart(2, "0") +
      " · такт " +
      (app.barIndexAtBeat(Math.min(beat, songEndBeat() - 0.001)) + 1);
    hint.style.left = 100 * f + "%";
    if (drag) seek(beat);
  }
  bar.onpointerdown = (e) => {
    if (e.button !== 0) return;
    drag = true;
    bar.setPointerCapture(e.pointerId);
    resume = state.playing;
    if (resume) app.togglePause();
    move(e);
  };
  bar.onpointermove = move;
  bar.onlostpointercapture = () => {
    if (resume && drag) app.startPlayback();
    resume = drag = false;
    hint.hidden = true;
  };
  bar.onpointerleave = () => {
    if (!drag) hint.hidden = true;
  };

  // The edges of the repeated part are handles: they move bar by bar.
  for (const grip of /** @type {NodeListOf<HTMLElement>} */ (region.querySelectorAll("[data-edge]"))) {
    let fixed = null;
    grip.onpointerdown = (e) => {
      if (e.button !== 0 || !doc.arrangement) return;
      e.preventDefault();
      e.stopPropagation();
      grip.setPointerCapture(e.pointerId);
      const range = selectedChunk();
      fixed = app.barIndexAtBeat(grip.dataset.edge === "start" ? range.endBeat - 0.001 : range.startBeat);
      region.classList.add("held");
    };
    grip.onpointermove = (e) => {
      if (fixed === null) return;
      e.stopPropagation();
      const edge = grip.dataset.edge;
      const end = songEndBeat();
      const beat = Math.min(pointed(e) * end, end - 0.001);
      // Snap to the nearest bar line, and keep at least one bar.
      const under = app.barIndexAtBeat(beat);
      const from = app.beatAtBarIndex(under);
      const later = beat - from > (app.beatAtBarIndex(under + 1) - from) / 2;
      const first = edge === "start" ? Math.min(under + (later ? 1 : 0), fixed) : fixed;
      const last = edge === "end" ? Math.max(under - (later ? 0 : 1), fixed) : fixed;
      hint.hidden = false;
      hint.textContent = first === last ? "такт " + (first + 1) : "такты " + (first + 1) + "–" + (last + 1);
      hint.style.left = 100 * pointed(e) + "%";
      const now = state.barSelection;
      if (now && now.startBar === first && now.endBar === last) return;
      app.selectBarRange(first, last);
    };
    grip.onlostpointercapture = () => {
      fixed = null;
      region.classList.remove("held");
      hint.hidden = true;
    };
  }
  bar.onkeydown = (e) => {
    const { key } = e;
    if (!["ArrowLeft", "ArrowDown", "ArrowRight", "ArrowUp", "Home", "End"].includes(key)) return;
    e.preventDefault();
    e.stopPropagation();
    if (key === "Home" || key === "End") seek(key === "Home" ? 0 : songEndBeat());
    else seek(currentBeat() + (["ArrowLeft", "ArrowDown"].includes(key) ? -1 : 1) * (e.shiftKey ? 4 : 1));
  };
  new ResizeObserver(measure).observe(wave);
  return { measure, position, sections };
}
