'use strict';
(() => {
  const $ = id => document.getElementById(id);
  const storage = {
    get(key) { try { return JSON.parse(localStorage.getItem('piano.motion.'+key)) ?? {}; } catch { return {}; } },
    save(key,data) { try { localStorage.setItem('piano.motion.'+key, JSON.stringify(data)); } catch { /* Private window. */ } },
  };
  const prefs = {
    names:true, bg:true, sparks:true, mapping:false, volume:70,
    reduced: matchMedia('(prefers-reduced-motion: reduce)').matches,
    ...storage.get('prefs'),
  };
  const state = {
    score:Piano.scores[0], t:Piano.scores[0].initial, speed:1, prefs,
    playing:false, waiting:null, learn:false, left:true, right:true, metro:false, loop:null,
  };
  const stats = storage.get('stats');
  const audio = Piano.instrument();
  const pressed = new Map(), byCode = new Map();
  const stage = Piano.stage(state,press,release);
  const player = Piano.player(state,audio,change,seconds => record({ seconds }));
  let resume = false, messageTimer, oldVolume = prefs.volume || 70;
  const timeline = Piano.timeline(state,player.seek,dragging => {
    if (dragging) { resume = state.playing; player.pause(); }
    else if (resume) player.play();
  });
  function record(fields) {
    const day = new Date().toDateString();
    const log = stats[day] ||= { seconds:0, keys:0, hits:0, attempts:0 };
    for (const key in fields) log[key] += fields[key];
    storage.save('stats',stats);
  }
  function applyPrefs() {
    for (const [flag, value] of [['plain',!prefs.bg], ['mapping',prefs.mapping], ['reduced',prefs.reduced]]) {
      document.body.classList.toggle(flag,value);
    }
    storage.save('prefs',prefs);
    stage.render(performance.now(),true);
  }
  function notice(message) {
    clearTimeout(messageTimer);
    $('notice').textContent = message;
    $('notice').hidden = false;
    messageTimer = setTimeout(() => $('notice').hidden = true,2600);
  }
  function press(key, velocity = .8) {
    if ($('panel').open) return;
    audio.unlock();
    if (pressed.has(key)) release(key);
    const hand = state.waiting ? state.score.notes.find(n => n.key===key && Math.abs(state.t-n.t)<.025)?.hand : null;
    const grading = !!state.waiting;
    const correct = player.accept(key);
    pressed.set(key,audio.note(key,5,velocity,0,true));
    stage.point(key, correct ? hand || (key < 60 ? 'left':'right') : 'error');
    record({ keys:1, hits:+(grading && correct), attempts:+grading });
    stage.render(performance.now(),true);
  }
  function release(key) {
    const stop = pressed.get(key);
    if (stop) stop(.26);
    pressed.delete(key);
    stage.clear(key);
  }
  function releaseAll() { for (const key of pressed.keys()) release(key); byCode.clear(); }
  function nameButton(id,ico,title,shortcut='') {
    const el = $(id);
    if (el.dataset.symbol === ico) return;
    el.dataset.symbol = ico; el.innerHTML = Piano.icon(ico);
    el.setAttribute('aria-label',title); el.title = title + shortcut;
  }
  function change() {
    const playing = state.playing;
    nameButton('play', playing ? 'pause':'play',playing ? 'Пауза':'Воспроизвести',' (Пробел)');
    for (const prop of ['left','right','learn','loop']) $(prop).setAttribute('aria-pressed',!!state[prop]);
    $('beat').setAttribute('aria-pressed',state.metro);
    $('guide').hidden = !state.waiting;
    if (state.waiting) {
      const targets = [...state.waiting.keys].map(key => Piano.noteName(key,true));
      $('guide').textContent = 'Сыграйте '+targets.join(' + ');
    }
    timeline.update(true);
    stage.render(performance.now(),true);
  }
  function layout() { stage.layout(); timeline.layout(); }
  function entrance() {
    if (prefs.reduced) return;
    const easing = 'cubic-bezier(.18,.78,.19,1)';
    const keys = [...$('keyboard').children];
    keys.forEach((key,index) => {
      const delay = 220 * index / keys.length;
      key.animate([{translate:'0 -11px',opacity:.53},{translate:'0 0',opacity:1}],
        {duration:400,delay,easing,fill:'backwards'});
    });
    $('roll').animate([{opacity:.26,translate:'0 -45px'}, {opacity:1,translate:'0 0'}],
      {duration:780,easing});
    $('wave').animate([{scale:'1 .16'},{scale:'1 1'}], {duration:660,easing});
  }
  function select(score) {
    player.pause();
    releaseAll();
    Object.assign(state,{ score, t:0, left:true,right:true,loop:null });
    $('title').textContent = score.title;
    $('composer').textContent = score.artist;
    $('bpm').textContent = Math.round(state.speed*score.bpm)+' BPM';
    document.querySelector('.song .cover').style.filter = 'hue-rotate('+score.hue+'deg)';
    $('notice').hidden = true;
    layout(); change();
    if (!prefs.reduced) {
      entrance();
      document.querySelector('.song').animate([{ opacity:0,transform:'translateX(-14px)' },{ opacity:1,transform:'none' }],{ duration:400,easing:'ease-out' });
    }
  }
  const panels = Piano.panels({ state,stats,player,select,applyPrefs,notice,press,release,releaseAll });
  function toggle() { if (state.playing) player.pause(); else player.play(); }
  $('play').onclick = toggle;
  function jump(t) {
    if (!prefs.reduced) {
      const offset = t < state.t ? 35 : -35;
      $('roll').animate([{opacity:.4,translate:'0 '+offset+'px'}, {opacity:1,translate:'0 0'}],
        {duration:210,easing:'ease-out'});
    }
    player.seek(t);
  }
  $('restart').onclick = () => { state.loop=null; jump(0); };
  $('back').onclick = () => jump(state.t-5*state.score.bpm/60);
  $('forward').onclick = () => jump(state.t+5*state.score.bpm/60);
  $('learn').onclick = () => {
    state.learn = !state.learn;
    if (state.learn) {
      if (!state.playing) player.play();
      else player.seek(state.t);
      notice('Аккорд можно сыграть по одной ноте');
    } else {
      player.seek(state.t);
      $('notice').hidden = true;
    }
  };
  $('beat').onclick = () => {
    state.metro = !state.metro;
    if (state.playing && state.metro) player.seek(state.t);
    change();
    notice(state.metro ? 'Метроном включён' : 'Метроном выключен');
  };
  for (const hand of ['left','right']) {
    $(hand).onclick = () => {
      const other = hand === 'left' ? 'right' : 'left';
      if (state[hand] && !state[other]) state[other] = true;
      state[hand] = !state[hand];
      if (!state.score.notes.some(n => state[n.hand])) {
        state[hand] = true;
        notice('В этом MIDI только одна партия');
      }
      player.seek(state.t);
      if (!prefs.reduced) $('roll').animate([{opacity:.58},{opacity:1}],{duration:245});
    };
  }

  function setVolume(value) {
    prefs.volume = Number(value);
    if (prefs.volume) oldVolume = prefs.volume;
    audio.volume(prefs.volume/100);
    $('volume').value = value;
    $('volume').style.setProperty('--volume',value+'%');
    nameButton('mute',prefs.volume ? 'loud':'mute',prefs.volume ? 'Выключить звук':'Включить звук');
    storage.save('prefs',prefs);
  }
  $('mute').onclick = () => setVolume(prefs.volume ? 0 : oldVolume);
  $('volume').oninput = e => setVolume(e.target.value);
  setVolume(prefs.volume);

  function focusView(on) {
    document.body.classList.toggle('focus',on);
    nameButton('expand',on?'reduce':'expand',on?'Выйти из полноэкранного режима':'На весь экран',' (F)');
    requestAnimationFrame(layout);
  }
  $('expand').onclick = async () => {
    const entering = !document.body.classList.contains('focus');
    focusView(entering);
    try {
      if (entering) await document.documentElement.requestFullscreen?.();
      else if (document.fullscreenElement) await document.exitFullscreen();
    } catch { /* Hide distractions even without native fullscreen. */ }
  };
  document.addEventListener('fullscreenchange', () => focusView(!!document.fullscreenElement));

  function closeMenus() {
    for (const menu of document.querySelectorAll('.popup')) menu.hidden = true;
    for (const opener of [$('speed'),$('loop')]) opener.setAttribute('aria-expanded',false);
  }
  function popup(opener,container,title,options,onPick) {
    $(opener).onclick = () => {
      const menu = $(container), open = menu.hidden;
      closeMenus();
      if (!open) return;
      $(opener).setAttribute('aria-expanded',true);
      menu.hidden = false;
      menu.innerHTML = '<strong>'+title+'</strong>';
      for (const [text,value,selected] of options()) {
        const b = document.createElement('button');
        b.innerHTML = text+(selected ? Piano.icon('check') : '');
        b.setAttribute('aria-pressed',selected);
        b.onclick = () => { closeMenus(); onPick(value); change(); $(opener).focus({preventScroll:true}); };
        menu.append(b);
      }
    };
  }
  const speedLabel = v => v.toFixed(Number.isInteger(v*10)?1:2)+'×';
  popup('speed','speeds','Скорость', () =>
    [.25,.5,.75,1,1.25,1.5].map(v => [speedLabel(v),v,state.speed===v]),
  value => {
    state.speed = value;
    $('speed').querySelector('span').textContent = speedLabel(value);
    $('bpm').textContent = Math.round(value*state.score.bpm)+' BPM';
    if (state.playing) player.seek(state.t);
  });
  popup('loop','loops','Повтор',() => [['Выключен',0],['2 такта',2],['4 такта',4],['8 тактов',8],['Вся пьеса',-1]]
    .map(([text,value]) => [text,value,(state.loop?.bars ?? 0)===value]), bars => {
    if (!bars) { state.loop = null; return; }
    const { beats, length } = state.score;
    const start = bars === -1 ? 0 : Math.floor(Math.min(state.t,length-.01)/beats)*beats;
    state.loop = {start,end:bars === -1 ? length : Math.min(length,start+bars*beats),bars};
    player.seek(start);
  });
  document.addEventListener('click',e => { if (!e.target.closest('.popup-anchor')) closeMenus(); });
  document.addEventListener('keydown',e => {
    if ($('panel').open || e.altKey || e.metaKey || e.ctrlKey) return;
    if (e.key === 'Escape') {
      if (document.querySelector('.popup:not([hidden])')) closeMenus();
      else if (document.body.classList.contains('focus')) focusView(false);
      return;
    }
    if (e.target === $('volume') && e.code !== 'Space') return;
    if (e.key === 'Enter' && e.target.closest('button')) return;
    if (e.code === 'Space' && e.target.matches('button:focus-visible')) return;
    if (e.code === 'Space') { e.preventDefault(); if (!e.repeat) toggle(); return; }
    const shortcuts = {ArrowLeft:'back', ArrowRight:'forward', Home:'restart', KeyF:'expand', KeyM:'beat', KeyL:'left', KeyR:'right', KeyW:'learn'};
    if (e.code in Piano.typing && (prefs.mapping || !(e.code in shortcuts))) {
      e.preventDefault();
      if (e.repeat) return;
      const key = Piano.typing[e.code];
      byCode.set(e.code,key); press(key); return;
    }
    if (!e.repeat && shortcuts[e.code]) { e.preventDefault(); $(shortcuts[e.code]).click(); }
  });
  window.addEventListener('keyup',e => {
    if (!byCode.has(e.code)) return;
    release(byCode.get(e.code)); byCode.delete(e.code);
  });
  $('home').onclick = e => { e.preventDefault(); closeMenus(); panels.close(); };
  $('practice').onclick = () => { panels.close(); closeMenus(); };
  window.addEventListener('blur',releaseAll);
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) { releaseAll(); if (state.playing) player.pause(); }
  });
  const resize = new ResizeObserver(() => {
    const scale = Math.min(2,window.devicePixelRatio || 1);
    const changed = ['roll','wave'].some(id => {
      const el = $(id);
      return el.width !== Math.round(el.clientWidth*scale) || el.height !== Math.round(el.clientHeight*scale);
    });
    if (changed) layout();
  });
  resize.observe($('scene'));
  resize.observe($('timeline'));
  layout(); change(); applyPrefs();
  requestAnimationFrame(entrance);
  function frame(now) {
    if (state.playing && !state.waiting) { player.run(); timeline.update(); }
    if (!$('panel').open) stage.render(now);
    requestAnimationFrame(frame);
  }
  requestAnimationFrame(frame);
})();
