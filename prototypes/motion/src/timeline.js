'use strict';
(() => {
  const $ = id => document.getElementById(id);
  function timeline(state, seek, scrub) {
    const bar = $('timeline'), wave = $('wave'), ctx = wave.getContext('2d');
    const marker = $('cursor'), hint = $('hover-time');
    let width, height, levels, lastX = -1, drag = false;
    function layout() {
      Piano.fit(wave);
      width = wave.clientWidth;
      height = wave.clientHeight;
      const count = Math.floor(width/3.8);
      const bins = new Float32Array(count);
      // Envelope of the actual score, with a short decay for each onset.
      for (const n of state.score.notes) {
        const x = Math.floor(n.t/state.score.length*count);
        const span = Math.min(13,Math.ceil(n.duration/state.score.length*count)+2);
        for (let j = 0; j < span && j+x<count; j++) {
          bins[x+j] += n.velocity**2 * (1-.94*j/span) * (n.hand === 'left' ? 1.3 : 1);
        }
      }
      const peak = Math.max(...bins, 1);
      levels = Array.from(bins,(v,i) => {
        const energy = (v/peak)**.56;
        const crest = Math.abs(Math.sin((i+13)*82.39)*21637.23)%1;
        return .06 + energy*(.58+crest*.35) + Math.min(energy,.13)*crest;
      });
      $('length').textContent = Piano.clock(state.score.length*60/state.score.bpm);
      update(true);
    }
    function update(force = false) {
      const progress = Math.min(1,Math.max(0,state.t/state.score.length));
      const x = progress*width;
      if (!force && Math.abs(lastX-x)<.15) return;
      lastX = x;
      marker.style.left = 100*progress+'%';
      const sec = state.t*60/state.score.bpm;
      $('position').textContent = Piano.clock(sec);
      bar.setAttribute('aria-valuenow',Math.round(progress*100));
      bar.setAttribute('aria-valuetext',Piano.clock(sec)+' из '+$('length').textContent);
      ctx.clearRect(0,0,width,height);
      ctx.lineWidth = 2.15;
      ctx.lineCap = 'round';
      for (let i = 0; i < levels.length; i++) {
        const pos = (i+.5)*width/levels.length;
        const dy = levels[i]*height*.46;
        ctx.strokeStyle = pos < x ? '#b99aff' : '#535467';
        ctx.beginPath();
        ctx.moveTo(pos,height/2-dy);
        ctx.lineTo(pos,height/2+dy);
        ctx.stroke();
      }
      const region = $('loop-range');
      region.hidden = !state.loop;
      if (state.loop) {
        region.style.left = 100*state.loop.start/state.score.length+'%';
        region.style.width = 100*(state.loop.end-state.loop.start)/state.score.length+'%';
      }
    }
    function move(event) {
      const f = Math.min(1,Math.max(0,(event.clientX - bar.getBoundingClientRect().left)/width));
      const t = f*state.score.length;
      hint.hidden = false;
      hint.textContent = Piano.clock(t*60/state.score.bpm);
      hint.style.left = f*100+'%';
      if (drag) seek(t);
    }
    bar.onpointerdown = e => {
      if (e.button !== 0) return;
      drag = true; bar.setPointerCapture(e.pointerId);
      scrub(true); move(e);
    };
    bar.onpointermove = move;
    bar.onlostpointercapture = () => { if (drag) scrub(false); drag = false; hint.hidden = true; };
    bar.onpointerleave = () => { if (!drag) hint.hidden = true; };
    bar.onkeydown = e => {
      if (!['ArrowLeft','ArrowDown','ArrowRight','ArrowUp','Home','End'].includes(e.key)) return;
      e.preventDefault(); e.stopPropagation();
      const step = state.score.bpm/60 * (e.shiftKey ? 5 : 1);
      if (e.key === 'Home' || e.key === 'End') seek(e.key === 'Home' ? 0 : state.score.length);
      else seek(state.t + (['ArrowLeft','ArrowDown'].includes(e.key) ? -step : step));
    };
    return { layout,update };
  }
  Piano.timeline = timeline;
})();
