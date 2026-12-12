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
  return {
    begin(notes, chunk, from, paused = false) {
      start = Math.max(from, chunk.startBeat);
      target = notes.filter((n) => n.startBeat >= start - 1e-6 && n.startBeat < chunk.endBeat);
      shortened = target.length < notes.length || !target.length;
      elapsed = 0;
      runningSince = paused ? null : now();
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
      shortened = false;
      runningSince = null;
      elapsed = 0;
    },
  };
}
