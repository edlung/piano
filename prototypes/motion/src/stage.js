'use strict';
(() => {
  const $ = id => document.getElementById(id);
  const whiteSteps = [0,2,4,5,7,9,11];
  const white = n => whiteSteps.includes(n%12);
  const palette = {
    left: { body: '#51e5d3', bright: '#89fff0', border: '#acfff3', shade: '#21c8b8', ink: '#083d40', rgb: '71,249,223' },
    right: { body: '#b087ff', bright: '#d3b6ff', border: '#e4caff', shade: '#9759f7', ink: '#311951', rgb: '175,114,255' },
  };
  const typing = {};
  ['ZXCVBNM','ASDFGHJ','QWERTYU'].forEach((row, i) => {
    [...row].forEach((letter, j) => typing['Key'+letter] = 48+i*12+whiteSteps[j]);
  });
  Object.assign(typing, { KeyI:84, KeyO:86, KeyP:88, KeyK:72, KeyL:74, Comma:60, Period:62 });
  const label = {};
  for (const [code,pitch] of Object.entries(typing)) label[pitch] ||= code.replace('Key','');

  function fit(canvas) {
    const scale = Math.min(2, window.devicePixelRatio || 1);
    canvas.width = Math.round(canvas.clientWidth*scale);
    canvas.height = Math.round(canvas.clientHeight*scale);
    const ctx = canvas.getContext('2d');
    ctx.scale(scale, scale);
    return ctx;
  }

  function stage(state, press, release) {
    const canvas = $('roll'), board = $('keyboard');
    let ctx, w, h, unit, lookAhead, pixels, centers, current = new Map(), visible = [];
    let lastDraw = 0, dirty = true, min, max, veil, stars;
    const touch = new Map(), echoes = new Map(), physical = new Map();

    function layout() {
      ctx = fit(canvas);
      w = canvas.clientWidth; h = canvas.clientHeight;
      lookAhead = h < 225 ? 5.2 : h < 350 ? 6.55 : Math.max(8.3,Math.min(11.8,h/84));
      pixels = h / lookAhead;
      const compact = w < 810;
      min = compact ? 45 : 36;
      max = compact ? 84 : 96;
      const reserved = h < 230 ? 41 : w <= 820 ? 78 : 101;
      veil = ctx.createLinearGradient(0,0,0,Math.min(h*.48,reserved+66));
      veil.addColorStop(0,'transparent');
      veil.addColorStop(w < 1100 || h > w*.58 ? .54 : .22,'rgba(0,0,0,.045)');
      veil.addColorStop(1,'black');
      stars = Array.from({length:Math.ceil(w*h/2870)},(_,j) => {
        const random = k => Math.abs(Math.sin(12.93 * (k+1)) * 43256.78) % 1;
        return [random(j)*w,random(j+400)*h*.66,random(j+800)*1.25+.25];
      });
      for (const n of state.score.notes) {
        min = Math.min(min, n.key); max = Math.max(max, n.key);
      }
      if (!white(min)) min--;
      if (!white(max)) max++;
      const whites = [];
      for (let key = min; key <= max; key++) if (white(key)) whites.push(key);
      unit = w / whites.length;
      board.style.setProperty('--unit', (100 / whites.length) + '%');
      board.replaceChildren();
      centers = new Map();
      current.clear();
      let i = 0;
      for (let key = min; key <= max; key++) {
        const natural = white(key);
        const element = document.createElement('button');
        element.className = natural ? 'key' : 'key black';
        element.dataset.key = key;
        element.tabIndex = -1;
        element.setAttribute('aria-label', Piano.noteName(key, true));
        const offset = natural ? .5 : [1,6].includes(key%12) ? -.055 : [3,10].includes(key%12) ? .055 : 0;
        element.style.left = (i + offset - (natural ? .5 : .3)) * 100/whites.length + '%';
        const center = (i+offset)*unit;
        if (label[key]) element.innerHTML = '<small>' + label[key] + '</small>';
        if (key%12 === 0) element.innerHTML += '<b>C<span>' + (key/12-1) + '</span></b>';
        centers.set(key, { x:center, element });
        board.append(element);
        if (natural) i++;
      }
      dirty = true;
      render(performance.now(), true);
    }

    function point(key, hand) {
      physical.set(key,hand);
      echoes.set(key, { hand, stamp:performance.now() });
      dirty = true;
    }
    function clear(key) { physical.delete(key); dirty = true; }

    function hitTest(event) {
      const over = document.elementFromPoint(event.clientX,event.clientY);
      return over?.dataset.key ? Number(over.dataset.key) : null;
    }
    function drag(event) {
      if (!touch.has(event.pointerId)) return;
      const key = hitTest(event), prev = touch.get(event.pointerId);
      if (key !== prev) {
        touch.set(event.pointerId, key);
        if (prev !== null && ![...touch.values()].includes(prev)) release(prev);
        if (key !== null) press(key);
      }
    }
    function end(event) {
      const key = touch.get(event.pointerId);
      touch.delete(event.pointerId);
      if (key != null && ![...touch.values()].includes(key)) release(key);
    }
    board.addEventListener('pointerdown', event => {
      if (event.button !== 0) return;
      event.preventDefault();
      touch.set(event.pointerId,null);
      board.setPointerCapture(event.pointerId);
      drag(event);
    });
    board.addEventListener('pointermove',drag);
    for (const type of ['pointercancel','pointerup','lostpointercapture']) board.addEventListener(type,end);
    board.addEventListener('click', event => {
      if (event.detail || !event.target.dataset.key) return;
      const key = Number(event.target.dataset.key);
      press(key);
      setTimeout(() => release(key),240);
    });

    function grid() {
      if (state.prefs.bg) {
        ctx.fillStyle = '#c3caff5e';
        for (const [x,y,size] of stars) ctx.fillRect(x,y,size,size);
      }
      ctx.lineWidth = 1;
      for (const [n, { x }] of centers) {
        if (!white(n)) continue;
        const octave = n%12 === 0;
        ctx.fillStyle = octave ? 'rgba(192,193,249,.10)' : 'rgba(184,188,241,.038)';
        ctx.fillRect(Math.round(x-unit/2),0,1,h);
      }
      const beats = state.score.beats;
      const bar = Math.floor(state.t / beats);
      ctx.font = '500 11px -apple-system, BlinkMacSystemFont, Arial, sans-serif';
      ctx.textAlign = 'left';
      ctx.textBaseline = 'middle';
      for (let m = bar; m <= bar + lookAhead/beats+1; m++) {
        const y = Math.round(h - (m*beats-state.t)*pixels);
        if (y > h-12 || y < 10 || m*beats >= state.score.length) continue;
        ctx.globalAlpha = Math.min(1, y / 130);
        ctx.fillStyle = 'rgba(212,215,241,.60)';
        const edge = w < 650 ? 9 : Math.round(w*.017);
        ctx.fillText(m+1,edge,y);
        ctx.fillStyle = 'rgba(196,201,245,.115)';
        ctx.fillRect(edge+24,y,w,1);
        ctx.globalAlpha = 1;
      }
    }

    function drawNote(note,x,y,bottom,active) {
      const color = palette[note.hand];
      const width = Math.max(5, Math.min(42, unit * (white(note.key) ? (w<660 ? .86 : .78) : .56)));
      const left = x - width/2;
      const height = Math.max(6, bottom-y);
      const radius = Math.min(width*.24, 8, height*.34);
      if (y < 0) { y = -radius; }
      const top = Math.max(y, -radius);
      const end = Math.max(top+5, bottom);
      const fade = Math.min(1, Math.max(0,(end-1)/(h*.19)));
      ctx.globalAlpha = fade;
      const gradient = ctx.createLinearGradient(x, top, x, end);
      gradient.addColorStop(0,color.shade);
      gradient.addColorStop(.55,color.body);
      gradient.addColorStop(1,active ? '#f8ffff' : color.bright);
      ctx.beginPath();
      ctx.roundRect(left, top, width, end - top, radius);
      ctx.shadowColor = 'rgba('+color.rgb+','+(active ? .78 : .46)+')';
      ctx.shadowBlur = active ? 27 : 16;
      ctx.fillStyle = gradient;
      ctx.fill();
      ctx.shadowBlur = 0;
      ctx.strokeStyle = color.border;
      ctx.globalAlpha = fade*.77;
      ctx.lineWidth = 1;
      ctx.stroke();
      ctx.globalAlpha = fade;
      const edge = Math.min(end,h - (active ? 7 : 0));
      if (state.prefs.names && width >= 9 && edge - top > 13) {
        const caption = Piano.noteName(note.key);
        const font = Math.min(14,Math.max(8,Math.round(Math.min(width*.56,(edge-top)*.58))), caption.length > 1 ? 11 : 14);
        ctx.fillStyle = color.ink;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.font = '600 '+font+'px -apple-system, BlinkMacSystemFont, Arial, sans-serif';
        ctx.fillText(caption,x,edge - Math.min((edge-top)/2, font*1.12)+.5,width-1);
      }
      ctx.globalAlpha = 1;
    }

    // Sparks are deterministic so scrubbing and pausing never jump to a new pattern.
    function strike(x,hand,now,intensity) {
      const rgb = palette[hand].rgb;
      const size = Math.max(38,Math.min(90,unit*2.3));
      const reduced = state.prefs.reduced;
      const time = reduced ? 4 : now / 1000;
      const glow = ctx.createRadialGradient(x,h,1,x,h,size);
      glow.addColorStop(0,'rgba(255,255,255,.98)');
      glow.addColorStop(.1,'rgba('+rgb+',.65)');
      glow.addColorStop(.38,'rgba('+rgb+',.21)');
      glow.addColorStop(1,'rgba('+rgb+',0)');
      ctx.globalAlpha = intensity * (.9+.08*Math.cos(time*3+x));
      ctx.fillStyle = glow;
      ctx.fillRect(x-size,h-size,2*size,size);
      ctx.save();
      ctx.translate(x,h);
      ctx.scale(1,.095);
      const spark = ctx.createRadialGradient(0,0,0,0,0,size*1.15);
      spark.addColorStop(0,'#fff');
      spark.addColorStop(.24,'rgba(255,255,255,.9)');
      spark.addColorStop(1,'rgba('+rgb+',0)');
      ctx.fillStyle = spark;
      ctx.fillRect(-size*1.15,-size,2.3*size,size);
      ctx.restore();
      if (state.prefs.sparks && !reduced) {
        for (let i = 1; i <= 34; i++) {
          const life = (time*(.24+.029*(i%11))+i*.618+x*.02)%1;
          const dx = Math.sin(i*57+x)*size*(.13+life*.81);
          const dy = life * (30 + (i*29)%83);
          const radius = i%4 === 0 ? 1.65 : .96;
          ctx.globalAlpha = (1-life)*intensity;
          ctx.fillStyle = i%3 === 0 ? '#fff' : palette[hand].bright;
          ctx.beginPath();
          ctx.arc(x+dx,h-dy,radius,0,Math.PI*2);
          ctx.fill();
        }
      }
      ctx.globalAlpha = 1;
    }

    function render(now,force=false) {
      if (!ctx || !h) return;
      const running = state.playing && !state.waiting;
      if (!running && !dirty && !force && !echoes.size && (state.prefs.reduced || !current.size || now-lastDraw < 46)) return;
      dirty = false;
      lastDraw = now;
      ctx.clearRect(0,0,w,h);
      grid();
      const next = new Map();
      const notes = state.score.notes;
      visible = [];
      for (let i = 0; i < notes.length; i++) {
        const n = notes[i];
        if (n.t > state.t + lookAhead) break;
        if (n.t+n.duration <= state.t || !state[n.hand]) continue;
        const active = n.t <= state.t+.00001;
        if (active) next.set(n.key,n.hand);
        visible.push(n);
      }
      for (const n of visible) {
        const start = (n.t-state.t)*pixels;
        const active = start <= .001;
        const y = h - start - Math.max(8,n.duration*pixels-3);
        drawNote(n,centers.get(n.key).x,y,Math.min(h+7,h-start),active);
      }
      // Fade the approaching edge into the sky, leaving the horizon crisp.
      ctx.globalCompositeOperation = 'destination-in';
      ctx.fillStyle = veil; ctx.fillRect(0,0,w,h);
      ctx.globalCompositeOperation = 'source-over';

      for (const [key, hand] of physical) next.set(key,hand);
      if (state.waiting) {
        for (const key of next.keys()) if (!physical.has(key) && !state.waiting.keys.has(key)) next.delete(key);
      }
      for (const key of current.keys()) {
        if (!next.has(key)) centers.get(key)?.element.classList.remove('lit','error','new-hit');
      }
      for (const [key,hand] of next) {
        const keyInfo = centers.get(key);
        if (!keyInfo) continue;
        const {element,x} = keyInfo;
        element.classList.add('lit');
        if ((running || physical.has(key)) && !current.has(key)) element.classList.add('new-hit');
        element.classList.toggle('error', hand === 'error');
        element.dataset.hand = hand;
        if (hand !== 'error') strike(x,hand,now,1);
      }
      for (const [key,{hand,stamp}] of echoes) {
        const progress = (now-stamp)/450;
        if (progress >= 1 || state.prefs.reduced) echoes.delete(key);
        else if (!next.has(key) && centers.has(key) && hand !== 'error') strike(centers.get(key).x,hand,now,1-progress);
      }
      current = next;
    }
    return { layout, render, point, clear };
  }
  Piano.typing = typing;
  Piano.stage = stage;
  Piano.fit = fit;
})();
