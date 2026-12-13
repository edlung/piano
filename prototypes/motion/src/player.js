'use strict';
(() => {
  function player(state, audio, change, report) {
    let origin, initialBeat, next, metronome, target, frameOrigin, elapsed = 0;
    const rate = () => state.score.bpm / 60 * state.speed;
    const active = n => state[n.hand];
    const limit = () => state.loop ? state.loop.end : state.score.length;

    function prepare(resume = false) {
      const notes = state.score.notes;
      origin = frameOrigin = audio.time;
      initialBeat = state.t;
      metronome = Math.ceil(state.t - .0001);
      state.waiting = null;
      next = 0;
      while (next < notes.length && notes[next].t < state.t - .0001) {
        const n = notes[next++];
        if (resume && !state.learn && active(n) && state.t < n.t+n.duration-.06) {
          audio.note(n.key,(n.t+n.duration-state.t)/rate(), n.velocity*.8);
        }
      }
      if (state.learn) {
        while (next < notes.length && !active(notes[next])) next++;
        target = notes[next]?.t ?? Infinity;
      }
    }
    function run() {
      if (!state.playing || state.waiting) return;
      const now = audio.time;
      const delta = now-frameOrigin;
      elapsed += Math.max(0, delta);
      if (elapsed > 3) { report(elapsed); elapsed = 0; }
      frameOrigin = now;
      const bps = rate();
      state.t = initialBeat+(now-origin)*bps;
      if (state.t >= limit()) {
        if (state.loop) {
          audio.stop();
          state.t = state.loop.start;
          prepare();
        } else {
          state.t = state.score.length;
          pause();
          return;
        }
      }
      const notes = state.score.notes;
      if (state.learn && state.t >= target && target < limit()) {
        state.t = target;
        const keys = new Set();
        while (next < notes.length && notes[next].t < target+.025) {
          const n = notes[next++];
          if (active(n)) keys.add(n.key);
        }
        state.waiting = { keys, done:new Set() };
        change();
        return;
      }
      const until = Math.min(state.t + .085*bps, limit(), state.learn ? target : Infinity);
      if (!state.learn) {
        while (next < notes.length && notes[next].t < until) {
          const n = notes[next++];
          if (!active(n) || n.t+n.duration < state.t) continue;
          const delay = Math.max(0,(n.t-state.t)/bps);
          audio.note(n.key,Math.min(limit()-n.t,n.duration)/bps,n.velocity,delay);
        }
      }
      if (state.metro) {
        while (metronome < until) {
          if (metronome > state.t-.12) audio.tick(metronome%state.score.beats === 0, Math.max(0,(metronome-state.t)/bps));
          metronome++;
        }
      }
    }
    function accept(key) {
      const w = state.waiting;
      if (!w) return true;
      if (w.done.has(key)) return true;
      if (!w.keys.has(key)) return false;
      w.keys.delete(key);
      w.done.add(key);
      if (!w.keys.size) {
        origin = frameOrigin = audio.time;
        initialBeat = state.t;
        state.waiting = null;
        while (next < state.score.notes.length && !active(state.score.notes[next])) next++;
        target = state.score.notes[next]?.t ?? Infinity;
      }
      change();
      return true;
    }
    function play() {
      audio.unlock();
      if (state.t >= limit()) state.t = state.loop?.start ?? 0;
      if (state.learn) {
        const last = state.score.notes.findLast(n => active(n) && n.t <= state.t);
        if (last && last.t >= (state.loop?.start || 0) && state.t-last.t < .25) state.t = last.t;
      }
      state.playing = true;
      prepare(true);
      run(); change();
    }
    function pause() {
      if (elapsed > 0) { report(elapsed); elapsed = 0; }
      state.playing = false;
      state.waiting = null;
      audio.stop(); change();
    }
    function seek(beat) {
      state.t = Math.max(0,Math.min(beat,state.score.length));
      if (state.loop && (state.t < state.loop.start || state.t >= state.loop.end)) state.loop = null;
      audio.stop();
      state.waiting = null;
      if (state.playing) {
        prepare(true); run();
      }
      change();
    }
    return { play, pause, seek, accept, run };
  }
  Piano.player = player;
})();
