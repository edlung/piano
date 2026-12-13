'use strict';
(() => {
  // Built-in studies are short, simplified arrangements, written in beats.
  const pitches = ['C','C♯','D','D♯','E','F','F♯','G','G♯','A','A♯','B'];
  const noteName = (midi, octave = false) => pitches[midi % 12] + (octave ? Math.floor(midi / 12) - 1 : '');
  const clock = seconds => Math.floor(seconds / 60) + ':' + String(Math.floor(seconds % 60)).padStart(2, '0');
  function score(title, artist, bpm, bars, beats, hue, arrange) {
    const notes = [];
    function put(t, keys, duration, hand, velocity = .74) {
      if (keys === null) return;
      const phrase = (t / beats) % 8;
      const dynamics = .74 + .18 * Math.sin(phrase * .66 - .7) + .08 * Math.cos(t * .87);
      for (const key of [keys].flat()) {
        notes.push({ t, key, duration, hand, velocity: velocity*dynamics });
      }
    }
    for (let i = 0; i < bars; i++) {
      const add = hand => (dt, keys, length, velocity) => put(i * beats + dt, keys, length, hand, velocity);
      arrange(i, add('left'), add('right'));
    }
    notes.sort((a,b) => a.t - b.t);
    return { title, artist, bpm, beats, length: bars * beats, notes, hue, initial: 0 };
  }

  // A free beginner study on the opening theme, transposed to C.
  const moon = score('Clair de Lune', 'Claude Debussy', 72, 48, 4, 0, (i, bass, upper) => {
    const harmonies = [
      [48,55,60], [45,52,57], [41,48,57], [43,50,55],
      [45,52,57], [40,47,55], [41,48,57], [43,50,59],
      [48,55,60], [47,55,59], [45,52,60], [43,50,59],
      [48,55,60], [45,52,57], [41,48,57], [43,50,59],
    ];
    const melody = [
      [[67,76],74,76], [[69,77],76,74], [[67,72],69,67], [[65,71],69,71],
      [[64,72],76,79], [[67,83],81,79], [[69,77],76,74], [[67,74],72,71],
      [[67,76],74,72], [[67,74],76,79], [[69,76],72,69], [[67,71],74,79],
      [[67,76],74,72], [[69,76],79,81], [[65,77],76,72], [[67,74],71,67],
    ];
    const step = (i + (i >= 16 && i < 32 ? 4 : 0)) % 16;
    const [root, fifth, third] = harmonies[step];
    const [chord, second, last] = melody[step];
    if (i === 47) {
      bass(0, [48,55], 3.7, .53);
      upper(0, [64,67,72], 3.75, .6);
    } else if (i === 12) {
      bass(0,48,1.72); bass(1.5,55,1.06); bass(2.5,60,.9); bass(3.25,52,.69);
      upper(0,67,1.13); upper(0,76,1.7); upper(1.5,79,.93); upper(2.5,74,1.35);
      upper(3,71,.84);
    } else if (i === 13) {
      bass(0,45,1.48); bass(1.5,52,1.04); bass(2.5,57,1.41);
      upper(0,72,1.22); upper(1,76,.89); upper(2,81,1.13); upper(2.75,69,1.15); upper(3.25,79,.67);
    } else {
      bass(0, root, 1.72, .64);
      bass(1.5, fifth, 1, .48);
      bass(2.5, third, 1.38, .51);
      upper(0, chord, 1.81);
      upper(2, second, .9, .63);
      upper(3, last, .88, .62);
      if (i >= 16 && i < 32) {
        bass(.75, third - 12, .61, .42);
        upper(1.5, chord[1] + 2, .4, .42);
        upper(2.5, chord[0], 1.28, .51);
      }
    }
  });
  moon.initial = 48.18;

  const elise = score('Für Elise', 'Ludwig van Beethoven', 66, 32, 3, 145, (i, bass, upper) => {
    const phrase = [
      [76,75,76,75,76,71], [74,72,69,null,null,60], [64,69,71,null,null,64], [68,71,72,null,null,64],
      [76,75,76,75,76,71], [74,72,69,null,null,60], [64,69,71,null,null,64], [72,71,69,null,null,71],
      [72,74,76,null,null,67], [77,76,74,null,null,65], [76,74,72,null,null,64], [74,72,71,null,null,64],
      [76,75,76,75,76,71], [74,72,69,null,null,60], [64,69,71,null,null,64], [72,71,69,null,null,null],
    ];
    const low = [null,45,40,45,null,45,40,45,48,43,45,40,null,45,40,45][i % 16];
    if (low) {
      bass(1, low, .82); bass(1.5, low+7, .65, .53); bass(2, low+12, .76, .52);
    }
    phrase[i % 16].forEach((key,n) => upper(n/2, key, n === 2 && low ? 1.4 : .45));
  });

  const prelude = score('Prelude in C Major', 'Johann Sebastian Bach', 64, 16, 4, 65, (i, bass, upper) => {
    const chords = [
      [48,52,55,60,64], [48,50,57,62,65], [47,50,55,62,65], [48,52,55,60,64],
      [48,52,57,64,69], [48,50,54,57,62], [47,50,55,62,67], [47,48,52,55,60],
      [45,48,52,55,60], [38,45,50,54,60], [43,47,50,55,59], [43,46,52,55,61],
      [41,45,50,57,62], [41,44,50,53,59], [43,47,50,55,65], [48,52,55,60,64],
    ];
    const keys = chords[i];
    for (const start of [0, 2]) {
      if (i === 15 && start === 2) {
        bass(start, keys.slice(0,2), 1.87, .62);
        upper(start, keys.slice(2), 1.87, .69);
        break;
      }
      bass(start, keys[0], 1.9, .6); bass(start+.25, keys[1], 1.6, .48);
      for (let n = 0; n < 6; n++) upper(start+.5+n/4, keys[2+n%3], .57, n%3 === 2 ? .62 : .54);
    }
  });
  Object.assign(Piano, { scores: [moon, elise, prelude], noteName, clock });
})();
