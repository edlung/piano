/** A scrubber drawn from the arrangement, expressed in the app's beat units. */
export function installTimeline(app, seek) {
  const { doc, prefs, currentBeat, selectedChunk, songEndBeat, loopEnabled, state } = app;
  const $ = (id) => document.getElementById(id);
  const bar = $("timeline"),
    wave = /** @type {HTMLCanvasElement} */ ($("wave"));
  const ctx = wave.getContext("2d");
  const hint = $("hover-time"),
    marker = $("cursor"),
    region = $("loop-range");
  let width = 0,
    height = 0,
    levels = [],
    drag = false,
    resume = false;
  let lastX = -1;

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
    app.updateTimelineUi();
  }

  function position(beat, end, nowText, totalText) {
    if (!prefs.enabled || !end) return;
    const f = Math.max(0, Math.min(1, beat / end));
    marker.style.left = 100 * f + "%";
    $("position").textContent = nowText;
    $("length").textContent = totalText;
    bar.setAttribute("aria-valuenow", String(Math.round(f * 100)));
    bar.setAttribute("aria-valuetext", nowText + " из " + totalText);
    $("bpm").textContent = Math.round((doc.timeMap.bpmAtBeat(beat) * state.tempoPercent) / 100) + " BPM";
    const chunk = selectedChunk();
    region.hidden = !loopEnabled() && chunk.id === "__full__";
    region.style.left = (100 * chunk.startBeat) / end + "%";
    region.style.width = (100 * (chunk.endBeat - chunk.startBeat)) / end + "%";
    const x = f * width;
    if (Math.abs(lastX - x) < 0.3) return;
    lastX = x;
    ctx.clearRect(0, 0, width, height);
    ctx.lineWidth = 2.15;
    ctx.lineCap = "round";
    levels.forEach((level, i) => {
      const pos = ((i + 0.5) * width) / levels.length;
      const dy = level * height * 0.46;
      ctx.strokeStyle = pos < x ? "#b99aff" : "#535467";
      ctx.beginPath();
      ctx.moveTo(pos, height / 2 - dy);
      ctx.lineTo(pos, height / 2 + dy);
      ctx.stroke();
    });
  }

  function move(event) {
    if (!width || !doc.arrangement) return;
    const f = Math.min(1, Math.max(0, (event.clientX - bar.getBoundingClientRect().left) / width));
    const beat = f * songEndBeat();
    const seconds = Math.floor((doc.timeMap.beatToSeconds(beat) * 100) / state.tempoPercent);
    hint.hidden = false;
    hint.textContent = Math.floor(seconds / 60) + ":" + String(seconds % 60).padStart(2, "0");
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
  bar.onkeydown = (e) => {
    const { key } = e;
    if (!["ArrowLeft", "ArrowDown", "ArrowRight", "ArrowUp", "Home", "End"].includes(key)) return;
    e.preventDefault();
    e.stopPropagation();
    if (key === "Home" || key === "End") seek(key === "Home" ? 0 : songEndBeat());
    else seek(currentBeat() + (["ArrowLeft", "ArrowDown"].includes(key) ? -1 : 1) * (e.shiftKey ? 4 : 1));
  };
  new ResizeObserver(measure).observe(wave);
  return { measure, position };
}
