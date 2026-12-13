// The score, diary and progress all use the same interval and active clock.
export function progressRange(chunk) {
  return chunk.id === "__bars__" ? "bars/" + chunk.startBar + "/" + chunk.endBar : chunk.id;
}

export function createAttemptWindow(now = () => performance.now()) {
  let runningSince = null;
  let elapsed = 0;
  let target = null;
  let start = 0;
  let shortened = false;
  // Changes to the performance speed are additional to the score's tempo map.
  // Anchor each segment once so changing speed never shifts earlier attacks.
  let rates = [];
  return {
    begin(notes, chunk, from, paused = false) {
      start = Math.max(from, chunk.startBeat);
      target = notes.filter((n) => n.startBeat >= start - 1e-6 && n.startBeat < chunk.endBeat);
      shortened = target.length < notes.length || !target.length;
      rates = [];
      elapsed = 0;
      runningSince = paused ? null : now();
    },
    tempo(map, beat, percent) {
      if (!target || !(percent > 0)) return;
      const source = map.beatToSeconds(Math.max(start,beat));
      const prev = rates.at(-1);
      if (prev?.percent === percent) return;
      const time = prev ? prev.time + (source - prev.source)*100/prev.percent : 0;
      if (prev && source <= prev.source) rates.pop();
      rates.push({source,time,percent});
    },
    secondsAt(map, beat) {
      const source = map.beatToSeconds(beat);
      if (!rates.length) return source-map.beatToSeconds(start);
      let lo=0, hi=rates.length;
      while (lo+1<hi) {
        const mid=(lo+hi)>>>1;
        if (rates[mid].source<=source) lo=mid;
        else hi=mid;
      }
      const anchor=rates[lo];
      return anchor.time+(source-anchor.source)*100/anchor.percent;
    },
    // Use every speed played, not just the final value of the slider.
    get changedTempo() {return rates.length>1;},
    get minimumTempo() {
      return rates.reduce((slowest,rate)=>Math.min(slowest,rate.percent),Infinity);
    },
    get start() { return start; },
    get shortened() { return shortened; },
    get notes() { return target; },
    pause() {
      if (runningSince !== null) elapsed += now() - runningSince;
      runningSince = null;
    },
    resume() {
      if (runningSince === null) runningSince = now();
    },
    get seconds() {
      return Math.max(0, Math.round((elapsed + (runningSince === null ? 0 : now() - runningSince)) / 1000));
    },
    clear() {
      target = null;
      rates = [];
      shortened = false;
      runningSince = null;
      elapsed = 0;
    },
  };
}
