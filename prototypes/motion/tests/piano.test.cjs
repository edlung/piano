const { test } = require('node:test');
const assert = require('node:assert/strict');
global.window = global;
global.Piano = {};
for (const module of ['scores','midi','player']) require('../src/'+module+'.js');

function studio(extra = {}) {
  const state = {
    t:0, speed:1, score:Piano.scores[0], left:true, right:true,
    learn:false, metro:false, loop:null, ...extra,
  };
  const played = [], ticks = [];
  const audio = {
    time:0, unlock() {}, stop() {},
    note(...args) { played.push(args); },
    tick(...args) { ticks.push(args); },
  };
  const player = Piano.player(state, audio, () => {}, () => {});
  function advance(seconds) { audio.time += seconds; player.run(); }
  return { state, played, ticks, player, advance };
}
function file(...tracks) {
  // Standard MIDI format, 96 ticks per quarter.
  const chunk = bytes => [77,84,114,107,0,0,0,bytes.length,...bytes];
  return Uint8Array.of(77,84,104,100,0,0,0,6,0,tracks.length>1?1:0,0,tracks.length,0,96,...tracks.flatMap(chunk)).buffer;
}
const end = [0,255,47,0];
const tempo = [0,255,81,3,7,161,32];

test('built-in pieces are in order, bounded and have two playable parts', () => {
  for (const piece of Piano.scores) {
    assert.equal(new Set(piece.notes.map(n=>n.hand)).size,2);
    for (const [i,n] of piece.notes.entries()) {
      assert.ok(n.duration>0 && n.key>=21 && n.key<=108);
      assert.ok(n.t+n.duration<=piece.length);
      assert.ok(n.t >= (piece.notes[i-1]?.t ?? 0));
    }
  }
  assert.equal(Piano.noteName(60,true),'C4');
  assert.equal(Piano.clock(160),'2:40');
});

test('both parts and metronome start together, changing speed preserves score time', () => {
  const { state,played,ticks,player,advance } = studio({metro:true});
  player.play();
  assert.deepEqual(played.map(n=>n[0]),[48,67,76]);
  assert.deepEqual(ticks,[[true,0]]);
  advance(.5); assert.equal(state.t,.6);
  state.speed = .5;
  player.seek(state.t);
  advance(.5); assert.ok(Math.abs(state.t-.9)<.0001);
  player.pause(); const position = state.t;
  advance(30); assert.equal(state.t,position);
});

test('wrong notes do not unblock a chord, playing it one note at a time does', () => {
  const { state,player,advance,played } = studio({learn:true});
  player.play();
  assert.ok(!player.accept(59));
  assert.equal(state.waiting.keys.size,3);
  player.accept(67); player.accept(48);
  advance(15);
  assert.equal(state.t,0);
  assert.deepEqual([...state.waiting.keys],[76]);
  player.accept(76);
  assert.equal(state.waiting,null);
  advance(1.3);
  assert.deepEqual([...state.waiting.keys],[55]);
  assert.equal(state.t,1.5);
  assert.deepEqual(played,[]);
});

test('right hand only, loop boundaries and scrubbing out of the loop', () => {
  const { state,player,played,advance } = studio({left:false,loop:{start:4,end:12},t:4});
  player.play();
  assert.deepEqual(played.map(n=>n[0]),[69,77]);
  advance(8/1.2);
  assert.equal(state.t,4);
  assert.equal(state.playing,true);
  player.seek(2);
  assert.equal(state.loop,null);
  player.seek(2000);
  assert.equal(state.t,state.score.length);
  assert.equal(state.playing,false);
  player.play();
  assert.equal(state.t,0);
});

test('MIDI format 0 and running status retain note durations and hand split', () => {
  const data = file([...tempo,0,144,48,90,0,64,96,96,48,0,0,64,0,...end]);
  const result = Piano.parseMidi(data,'test');
  assert.equal(result.bpm,120);
  assert.deepEqual(result.notes.map(n=>[n.key,n.t,n.duration,n.hand]),[[48,0,1,'left'],[64,0,1,'right']]);
});

test('MIDI format 1 respects changes of tempo and ignores percussion', () => {
  const data = file([...tempo,96,255,81,3,15,66,64,...end],
    [0,153,42,80,0,144,62,85,129,64,128,62,0,...end]);
  const { notes } = Piano.parseMidi(data,'tempo');
  assert.equal(notes.length,1);
  assert.equal(notes[0].duration,3);
});
test('invalid, incomplete and empty MIDI files produce readable errors', () => {
  for (const data of [new ArrayBuffer(0),file([0,144,60]),file(end),file([0,99,24])]) {
    assert.throws(()=>Piano.parseMidi(data,'invalid'),/MIDI/);
  }
});
