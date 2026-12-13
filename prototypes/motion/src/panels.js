'use strict';
(() => {
  const $ = id => document.getElementById(id);
  const icon = Piano.icon;
  const titles = { settings:'Настройки', library:'Библиотека', progress:'Прогресс', import:'Импорт', midi:'MIDI-клавиатура' };
  function panels({state,stats,player,select,applyPrefs,notice,press,release,releaseAll}) {
    const dialog = $('panel'), body = $('panel-body');
    let pane, task, midiAccess, device, connected = false, importType = 'midi';
    function close() {
      clearTimeout(task);
      if (dialog.open) dialog.close();
    }
    function open(name) {
      clearTimeout(task);
      pane = name;
      player.pause();
      releaseAll();
      $('panel-name').textContent = titles[pane];
      dialog.dataset.view = name;
      body.replaceChildren();
      ({ settings, library, progress, import:importPanel, midi })[name]();
      if (!dialog.open) dialog.showModal();
      body.scrollTop = 0;
    }
    $('close').onclick = close;
    dialog.onclose = () => { clearTimeout(task); };
    dialog.addEventListener('click',event => {
      if (event.target !== dialog) return;
      const r = dialog.getBoundingClientRect();
      if (event.clientX<r.left || event.clientX>r.right || event.clientY<r.top || event.clientY>r.bottom) close();
    });
    for (const b of document.querySelectorAll('[data-panel]')) b.onclick = () => open(b.dataset.panel);

    function settings() {
      const opts = [
        ['names','Названия нот','Подписывать падающие ноты буквами'],
        ['mapping','Компьютерная клавиатура','Z–M, A–J и Q–U играют белые клавиши от C3, C4 и C5. Горячие клавиши этих рядов отключатся.'],
        ['bg','Ночной пейзаж','Фон за нотами'],
        ['sparks','Искры','Частицы над звучащей клавишей'],
        ['reduced','Уменьшить движение','Оставить движение нот, отключить искры и переходы'],
      ];
      for (const [flag,title,detail] of opts) {
        const row = document.createElement('button');
        row.setAttribute('role','switch');
        row.setAttribute('aria-checked',state.prefs[flag]);
        row.className = 'option';
        row.innerHTML = '<span><b>'+title+'</b><small>'+detail+'</small></span><i></i>';
        row.onclick = () => {
          state.prefs[flag] = !state.prefs[flag];
          row.setAttribute('aria-checked',state.prefs[flag]);
          applyPrefs();
        };
        body.append(row);
      }
      body.insertAdjacentHTML('beforeend','<button class="secondary wide" id="setup">'+icon('midi')+' MIDI-клавиатура</button><p class="help">Пробел — старт и пауза. Стрелки ← и → перематывают на 5 секунд. Во время разбора подсвеченные клавиши можно нажимать мышью или касанием.</p>');
      $('setup').onclick = () => open('midi');
    }
    function library() {
      body.innerHTML = '<p class="intro">Учебные пьесы по мотивам классики</p>';
      for (const score of Piano.scores) {
        const row = document.createElement('button');
        row.className = 'piece';
        const playing = score === state.score;
        row.setAttribute('aria-pressed',playing);
        row.innerHTML = '<img class="cover" alt="" src="assets/moon.svg"><span><b></b><small></small></span><time></time>'+ icon(playing?'check':'play');
        row.querySelector('img').style.filter = 'hue-rotate('+score.hue+'deg)';
        row.querySelector('b').textContent = score.title;
        row.querySelector('small').textContent = score.artist+' · '+score.bpm+' BPM';
        row.querySelector('time').textContent = Piano.clock(score.length*60/score.bpm);
        row.onclick = () => { if (!playing) select(score); close(); };
        body.append(row);
      }
      body.insertAdjacentHTML('beforeend','<button id="add" class="primary wide">'+icon('plus')+' Импортировать</button><p class="help">Собственные файлы остаются на устройстве и доступны до перезагрузки страницы.</p>');
      $('add').onclick = () => open('import');
    }
    function progress() {
      const days = [];
      for (let i = 6; i>=0; i--) {
        const d = new Date(); d.setDate(d.getDate()-i);
        const log = stats[d.toDateString()] || {seconds:0,keys:0,attempts:0,hits:0};
        days.push({ ...log, label:d.toLocaleDateString('ru',{weekday:'short'}) });
      }
      const sum = key => days.reduce((result,day)=>result+day[key],0);
      const duration = Math.floor(sum('seconds'));
      const accuracy = sum('attempts') ? Math.round(100*sum('hits')/sum('attempts'))+'%' : '—';
      const totals = [
        [Piano.clock(duration),'За 7 дней, мин:с'], [sum('keys'),'Нажатия'], [accuracy,'Точность'],
      ];
      body.innerHTML = '<div class="metrics">'+totals.map(([value,label])=>'<span><b>'+value+'</b><small>'+label+'</small></span>').join('')+'</div><div class="week"></div>';
      const max = Math.max(...days.map(d=>d.seconds),1);
      for (const day of days) {
        const column = document.createElement('div');
        column.innerHTML = '<span>'+Piano.clock(day.seconds)+'</span><i></i><b>'+day.label+'</b>';
        column.querySelector('i').style.height = (3+day.seconds/max*82)+'px';
        body.querySelector('.week').append(column);
      }
      body.insertAdjacentHTML('beforeend','<p class="help">Время учитывается при воспроизведении. Точность — доля правильных нажатий в режиме «Разбор». История хранится только в этом браузере.</p><button class="primary wide" id="return">К практике</button>');
      $('return').onclick = close;
    }
    function importPanel() {
      body.innerHTML = '<div class="tabs"><button data-tab="midi">MIDI</button><button data-tab="audio">Аудио</button><button data-tab="youtube">YouTube</button></div><div id="source"></div><p class="problem" role="alert"></p>';
      body.querySelectorAll('[data-tab]').forEach(b => b.onclick = () => { importType = b.dataset.tab; drawSource(); });
      drawSource();
    }
    function error(message) { body.querySelector('.problem').textContent = message; }
    function drawSource() {
      clearTimeout(task);
      const source = $('source');
      error('');
      body.querySelectorAll('[data-tab]').forEach(b => b.setAttribute('aria-pressed',b.dataset.tab===importType));
      const real = importType==='midi', link = importType==='youtube';
      const format = real ? '.mid,.midi' : 'audio/*,.mp3,.wav,.flac';
      const help = real ? 'Файл откроется локально. Ноты ниже C4 относятся к левой руке, от C4 — к правой.' : 'Демо конвертации. Вместо распознавания откроется учебный пример. Данные никуда не отправляются.';
      source.innerHTML = '<p class="intro">'+help+'</p>';
      if (link) {
        source.insertAdjacentHTML('beforeend','<form><label for="youtube">Ссылка на YouTube</label><input type="url" id="youtube" required placeholder="https://youtu.be/…"><button class="primary wide" type="submit">Показать демо</button></form>');
        source.querySelector('form').onsubmit = e => {
          e.preventDefault();
          const url = new URL($('youtube').value);
          if (!/^https?:$/.test(url.protocol) || !/(^|\.)(youtu\.be|youtube\.com)$/.test(url.hostname) || url.pathname.length<2) {
            error('Вставьте ссылку на видео с YouTube.'); return;
          }
          demo();
        };
        return;
      }
      source.insertAdjacentHTML('beforeend','<input type="file" id="file" hidden accept="'+format+'"><button id="drop">'+icon('upload')+'<b>Выберите или перетащите файл</b><small>'+(real?'MID или MIDI · до 8 МБ':'MP3, WAV или FLAC · демо')+'</small></button>');
      const drop = $('drop');
      drop.onclick = () => $('file').click();
      drop.ondragover = e => { e.preventDefault(); drop.classList.add('over'); };
      drop.ondragleave = () => drop.classList.remove('over');
      drop.ondrop = e => { e.preventDefault(); drop.classList.remove('over'); load(e.dataTransfer.files[0]); };
      $('file').onchange = e => load(e.target.files[0]);
      async function load(file) {
        if (!file) return;
        if (!real) {
          if (!file.type.startsWith('audio/') && !/\.(mp3|wav|flac)$/i.test(file.name)) return error('Выберите аудиофайл.');
          demo(); return;
        }
        if (file.size>8388608) return error('Выберите файл размером до 8 МБ.');
        try {
          const data = await file.arrayBuffer();
          if (!drop.isConnected || !dialog.open) return;
          const track = Piano.parseMidi(data,file.name.replace(/\.midi?$/i,''));
          Piano.scores.unshift(track);
          select(track); close(); notice('MIDI добавлен в библиотеку');
        } catch (e) { error(e.message); $('file').value = ''; }
      }
    }
    function demo() {
      error('');
      const source = $('source');
      source.innerHTML = '<div class="processing">'+icon('music')+'<b>Демо · подготовка нот</b><div><i></i></div></div>';
      task = setTimeout(() => {
        const sample = Piano.scores.at(-3);
        select(sample); close(); notice('Демо · учебная пьеса Clair de Lune');
      },1700);
    }

    function detach() {
      if (device) device.onmidimessage = null;
      if (midiAccess) midiAccess.onstatechange = null;
      device = null;
      connected = false;
      releaseAll();
      document.querySelector('.midi').classList.remove('linked');
    }
    function midi() {
      body.innerHTML = '<div class="device">'+icon('midi')+'<b id="device-name"></b><p class="intro"></p></div><button class="primary wide" id="connect"></button>';
      const info = body.querySelector('p'), b = $('connect');
      $('device-name').textContent = connected ? device.name || 'MIDI подключена' : 'Играйте на своей клавиатуре';
      info.textContent = connected ? 'Вход MIDI активен. Включите «Разбор», чтобы играть по нотам.' : 'Подключите инструмент по USB и разрешите браузеру доступ к MIDI.';
      b.textContent = connected ? 'Отключить' : 'Подключить MIDI';
      if (!navigator.requestMIDIAccess) {
        info.textContent = 'В этом браузере MIDI недоступен. Попробуйте Chrome на localhost или играйте на экране.';
        b.textContent = 'К практике'; b.onclick = close; return;
      }
      b.onclick = async () => {
        if (connected) { detach(); midi(); return; }
        b.disabled = true;
        try {
          midiAccess = await navigator.requestMIDIAccess({sysex:false});
          if (!b.isConnected || !dialog.open) return;
          device = [...midiAccess.inputs.values()].find(i=>i.state === 'connected');
          if (!device) { info.textContent = 'Нет подключённых MIDI-устройств. Проверьте подключение и повторите поиск.'; return; }
          device.onmidimessage = ({data:[cmd,key,value]}) => {
            if ((cmd&240)===144 && value) press(key, value/127);
            else if ((cmd&240)===128 || (cmd&240)===144) release(key);
          };
          connected = true;
          document.querySelector('.midi').classList.add('linked');
          midiAccess.onstatechange = () => {
            if (device?.state === 'disconnected') {
              detach();
              if (dialog.open && pane==='midi') midi();
              else notice('MIDI-клавиатура отключена');
            }
          };
          midi();
        } catch { info.textContent = 'Нет доступа к MIDI. Проверьте разрешения в браузере.'; }
        finally { b.disabled = false; }
      };
    }
    return { close };
  }
  Piano.panels = panels;
})();
