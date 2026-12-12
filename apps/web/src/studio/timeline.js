// Bar marks, practice regions and range selection in the classic transport.
export function classicTimeline({
  state,doc,elements,practice,songEndBeat,songBarCount,beatAtBarIndex,chunkProgressMeta,chunkDisplayName,
}) {
  function renderTimelineBars() {
    const endBeat = songEndBeat();
    const barCount = songBarCount();
    if (elements.timelineBars.dataset.barCount === String(barCount) && elements.timelineBars.dataset.endBeat === String(endBeat)) {
      return;
    }
    elements.timelineBars.dataset.barCount = String(barCount);
    elements.timelineBars.dataset.endBeat = String(endBeat);
    elements.timelineBars.innerHTML = "";

    // Collect chunk-boundary beat values for distinct styling
    const chunkBoundaries = new Set();
    for (const chunk of (doc.arrangement?.practiceChunks || [])) {
      chunkBoundaries.add(chunk.startBeat);
    }
    const lastChunk = doc.arrangement?.practiceChunks?.at(-1);
    if (lastChunk) {
      chunkBoundaries.add(lastChunk.endBeat);
    }

    for (let bar = 0; bar <= barCount; bar += 1) {
      const beat = beatAtBarIndex(bar);
      const tick = document.createElement("span");
      const isStrong = bar % 4 === 0;
      const isChunk = chunkBoundaries.has(beat) && bar > 0 && bar < barCount;
      tick.className = `timelineBarTick ${isStrong ? "strong" : ""} ${isChunk ? "chunk" : ""}`;
      // Use beat-based positioning so ticks align with selection & chunk bands
      tick.style.left = `${Math.min(100, (beat / endBeat) * 100)}%`;
      elements.timelineBars.append(tick);
    }
  }

  function renderTimelineChunks() {
    if (!elements.timelineChunks) return;
    const endBeat = songEndBeat();
    const chunks = doc.arrangement?.practiceChunks;
    if (!chunks?.length || endBeat <= 0) {
      elements.timelineChunks.innerHTML = "";
      return;
    }
    // Re-render when chunks change *or* progress changes for any chunk
    const progressFingerprint = chunks.map((c) => {
      const meta = chunkProgressMeta(practice.progress, c.id, c.name);
      return `${c.id}:${meta.state}`;
    }).join(",");
    const key = `${chunks.length}-${chunks[chunks.length - 1]?.endBeat}-${progressFingerprint}`;
    if (elements.timelineChunks.dataset.key === key) {
      return;
    }
    elements.timelineChunks.dataset.key = key;
    elements.timelineChunks.innerHTML = "";

    for (let i = 0; i < chunks.length; i++) {
      const chunk = chunks[i];
      const left = (chunk.startBeat / endBeat) * 100;
      const width = ((chunk.endBeat - chunk.startBeat) / endBeat) * 100;
      const meta = chunkProgressMeta(practice.progress, chunk.id, chunkDisplayName(chunk));
      const band = document.createElement("span");
      band.className = `timelineChunkBand ${i % 2 === 0 ? "even" : "odd"} tl-chunk--${meta.state}`;
      band.style.left = `${left}%`;
      band.style.width = `${width}%`;
      band.title = meta.title;
      band.setAttribute("aria-label", meta.title);
      elements.timelineChunks.append(band);
    }
  }

  function renderTimelineSelection() {
    const selection = state.barSelection;
    const endBeat = songEndBeat();
    if (!selection || endBeat <= 0) {
      elements.timelineSelection.classList.remove("active");
      return;
    }
    const left = Math.max(0, Math.min(100, selection.startBeat / endBeat * 100));
    const right = Math.max(left, Math.min(100, selection.endBeat / endBeat * 100));
    elements.timelineSelection.style.left = `${left}%`;
    elements.timelineSelection.style.width = `${Math.max(0.4, right - left)}%`;
    elements.timelineSelection.classList.add("active");
  }

  return () => {
    renderTimelineChunks();
    renderTimelineBars();
    renderTimelineSelection();
  };
}
