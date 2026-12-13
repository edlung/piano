'use strict';
(() => {
  // Synthesize a softly struck piano string. Higher partials are slightly sharp
  // and decay faster. A second, detuned string adds a slow beat to the tail.
  const weights = [1,.71,.44,.3,.15,.17,.08,.045,.055,.025,.017,.01];
  function pianoBuffer(ctx,key) {
    const hz = 440*2**((key-69)/12);
    const sampleRate = 24000, size = sampleRate*7;
    const buffer = ctx.createBuffer(1, size, sampleRate);
    const data = buffer.getChannelData(0);
    const stiffness = .00019 * 2**((key-60)/19);
    const ring = 1.27 * 2**((60-key)/26);
    const brightness = Math.min(1.04,2**((65-key)/130));
    for (let n=1; n <= weights.length; n++) {
      const freq = hz*n*Math.sqrt(1+stiffness*(n*n-1));
      if (freq >= sampleRate*.45) break;
      const level = weights[n-1]*brightness**(n-1);
      const decay = ring/(1 + .16*(n-1)**1.55);
      partial(freq,level*.67,decay,n*.31);
      if (n < 6) partial(freq*1.0011,level*.33,decay*.87,n*.24);
      // The short contact of the hammer is brighter than the sustained tone.
      if (n > 1) partial(freq*.997,.13/Math.sqrt(n),.042,n*2.43);
    }
    for (let i=0; i<180; i++) data[i] *= 1-(1-i/180)**2;
    return buffer;

    function partial(frequency,amplitude,tau,phase) {
      const step = 2*Math.PI*frequency/sampleRate;
      const r = Math.exp(-1/(tau*sampleRate));
      const a = 2*r*Math.cos(step), b = r*r;
      let before = amplitude*Math.sin(phase-step)/r, current = amplitude*Math.sin(phase);
      const count = Math.min(size,Math.ceil(tau*sampleRate*8));
      // Recurrence avoids computing a trigonometric function per sample.
      for (let j=0; j<count; j++) {
        data[j] += current;
        const next = a*current-b*before;
        before = current;
        current = next;
      }
    }
  }

  function instrument() {
    let ctx, output, bus, volume = .7;
    const voices = new Map(), strings = new Map();
    function init() {
      ctx = new (window.AudioContext || window.webkitAudioContext)();
      output = ctx.createGain();
      const limiter = ctx.createDynamicsCompressor();
      output.gain.value = volume*.87;
      output.connect(limiter).connect(ctx.destination);
      bus = ctx.createGain();
      bus.connect(output);
      const room = ctx.createConvolver();
      const size = Math.floor(ctx.sampleRate*1.8);
      const reverb = ctx.createBuffer(2, size, ctx.sampleRate);
      for (let c=0; c<2; c++) {
        const data = reverb.getChannelData(c);
        for (let j=0; j<size; j++) data[j] = (Math.random()*2-1)*(1-j/size)**3.4;
      }
      room.buffer = reverb;
      const ambience = ctx.createGain();
      ambience.gain.value = .21;
      bus.connect(room).connect(ambience).connect(output);
    }
    function unlock() {
      if (!ctx) init();
      if (ctx.state !== 'running') ctx.resume().catch(() => {});
    }
    function note(key, duration, velocity = .75, delay = 0, manual = false) {
      if (!ctx) return;
      const start = ctx.currentTime+delay;
      if (!strings.has(key)) strings.set(key,pianoBuffer(ctx,key));
      const source = ctx.createBufferSource();
      source.buffer = strings.get(key);
      const panner = ctx.createStereoPanner();
      panner.pan.value = Math.max(-.32,Math.min(.32,(key-60)*.01));
      const gain = ctx.createGain();
      const level = .29 * velocity;
      const hold = Math.max(.06,Math.min(duration,6.65));
      const amplitude = gain.gain;
      amplitude.setValueAtTime(level,start);
      amplitude.setTargetAtTime(0,start+hold,.104);
      source.connect(gain).connect(panner).connect(bus);
      source.start(start);
      source.stop(start+hold+.7);
      const release = (fade = .13) => {
        const now = ctx.currentTime;
        if (now < start) gain.disconnect();
        else {
          const current = amplitude.value;
          amplitude.cancelScheduledValues(now);
          amplitude.setValueAtTime(current, now);
          amplitude.linearRampToValueAtTime(0, now+fade);
        }
        source.stop(now+fade+.02);
        voices.delete(release);
      };
      voices.set(release,manual);
      source.onended = () => { gain.disconnect(); panner.disconnect(); voices.delete(release); };
      if (voices.size > 80) voices.keys().next().value(.025);
      return release;
    }
    function tick(accent, delay) {
      if (!ctx) return;
      const t = ctx.currentTime+delay;
      const osc = ctx.createOscillator(), gain = ctx.createGain();
      osc.frequency.value = accent ? 1420 : 980;
      gain.gain.setValueAtTime(.17, t);
      gain.gain.exponentialRampToValueAtTime(.0001, t+.065);
      osc.connect(gain).connect(output);
      osc.start(t); osc.stop(t+.08);
    }
    return {
      unlock, note, tick,
      get time() { return ctx ? ctx.currentTime : performance.now()/1000; },
      stop(all = false) { for (const [release, manual] of voices) if (all || !manual) release(.04); },
      volume(v) {
        volume = v;
        if (ctx) output.gain.setTargetAtTime(v*.87, ctx.currentTime, .014);
      },
    };
  }
  Piano.instrument = instrument;
})();
