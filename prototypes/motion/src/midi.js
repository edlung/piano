'use strict';
(() => {
  // MIDI 0/1 files, ticks per quarter. Running status is local to each track.
  function parseMidi(data, title) {
    const view = new DataView(data);
    let pos = 0, end = data.byteLength;
    const bad = () => { throw new Error('Не удалось прочитать MIDI. Выберите файл MIDI формата 0 или 1.'); };
    function number(count) {
      if (pos+count > end) bad();
      let n = 0;
      while (count--) n = n*256 + view.getUint8(pos++);
      return n;
    }
    function variable() {
      let n = 0;
      for (let j=0; j<4; j++) {
        const b = number(1);
        n = n*128 + (b&127);
        if (b<128) return n;
      }
      bad();
    }
    if (number(4) !== 0x4d546864) bad();
    const header = number(4);
    if (header<6 || number(2)>1) bad();
    const tracks = number(2), division = number(2);
    if (!tracks || !division || division>=0x8000) bad();
    pos = 8 + header;
    let beats = 4, bpm = 120, firstTempo = Infinity;
    const notes = [], tempos = [];
    for (let i = 0; i < tracks; i++) {
      end = data.byteLength;
      if (number(4) !== 0x4d54726b) bad();
      const bytes = number(4);
      end = pos + bytes;
      if (end > data.byteLength) bad();
      let tick = 0, running = 0;
      const down = new Map();
      function up(id) {
        if (!down.has(id)) return;
        const n = down.get(id);
        n.off = Math.max(tick,n.on+1);
        notes.push(n);
        down.delete(id);
        if (notes.length > 80000) throw new Error('Для прототипа выберите файл до 80 000 нот.');
      }
      while (pos < end) {
        tick += variable();
        let status = number(1);
        if (status < 0x80) {
          if (!running) bad();
          status = running;
          pos--;
        }
        if (status === 0xff || status === 0xf0 || status === 0xf7) {
          const type = status === 0xff ? number(1) : -1;
          const len = variable();
          if (pos + len > end) bad();
          if (type === 0x51 && len === 3) {
            const us = number(3);
            if (!us) bad();
            tempos.push({ tick, us });
            if (tick < firstTempo) {
              firstTempo = tick;
              bpm = Math.round(60000000/us);
            }
          } else if (type === 0x58 && len >= 2 && tick === 0) {
            const top = number(1), bottom = 2**number(1);
            beats = Math.max(1,Math.min(32,top * 4/bottom));
            pos += len-2;
          } else pos += len;
          continue;
        }
        if (status >= 0xf0) bad();
        running = status;
        const op = status>>4, channel = status&15;
        const key = number(1);
        const value = (op === 12 || op === 13) ? 0 : number(1);
        if (key > 127 || value > 127) bad();
        if (channel === 9 || key<21 || key>108 || (op !== 8 && op !== 9)) continue;
        const id = channel*128+key;
        up(id);
        if (op === 9 && value) down.set(id,{ on:tick, key, velocity: value/127 });
      }
      for (const id of down.keys()) up(id);
    }
    if (!notes.length) throw new Error('В этом MIDI нет нот в диапазоне фортепиано.');
    bpm = Math.min(300,Math.max(20,bpm));
    // Preserve tempo changes in the imported durations at the nominal tempo.
    tempos.sort((a,b)=>a.tick-b.tick);
    let time = 0, last = 0, us = 500000;
    const points = new Map();
    for (const note of notes) { points.set(note.on,0); points.set(note.off,0); }
    let j = 0;
    function advance(tick) {
      time += (tick-last)/division * us / 60000000 * bpm;
      last = tick;
    }
    for (const tick of [...points.keys()].sort((a,b)=>a-b)) {
      while (j < tempos.length && tempos[j].tick<=tick) {
        advance(tempos[j].tick); us = tempos[j].us; j++;
      }
      advance(tick); points.set(tick,time);
    }
    notes.sort((a,b)=>a.on-b.on);
    let length = 0;
    const arranged = notes.map(n => {
      const t = points.get(n.on), duration = Math.max(.06,points.get(n.off)-t);
      length = Math.max(length,t+duration);
      return { t, key:n.key, velocity:n.velocity, duration, hand:n.key < 60 ? 'left':'right' };
    });
    if (length / bpm > 90) throw new Error('Выберите композицию короче 90 минут.');
    return { notes:arranged, title, artist:'Локальный MIDI', hue:217, initial:0, bpm, beats, length:length+.45 };
  }
  Piano.parseMidi = parseMidi;
})();
