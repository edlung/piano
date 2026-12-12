const DEFAULT_TICKS_PER_BEAT = 480;

export function writeArrangementMidi(song, arrangement, options = {}) {
  const ticksPerBeat = options.ticksPerBeat ?? song.ticksPerBeat ?? DEFAULT_TICKS_PER_BEAT;
  const bpm = options.bpm ?? song.tempoEvents?.find((event) => event.beat === 0)?.bpm ?? 120;
  const timeSignature = song.timeSignature ?? { numerator: 4, denominator: 4 };
  const rightHand = arrangement.rightHand.map((note) => ({ ...note, channel: 0 }));
  const leftHand = arrangement.leftHand.map((note) => ({ ...note, channel: 1 }));

  const header = [
    ...ascii("MThd"),
    ...u32(6),
    ...u16(1),
    ...u16(3),
    ...u16(ticksPerBeat),
  ];

  const controls = new Map();
  function add(beat, bytes) {
    const tick = Math.max(0, Math.round(beat * ticksPerBeat));
    controls.set(tick + "/" + bytes[2], { tick, bytes });
  }
  add(0, tempoEvent(bpm));
  add(0, timeSignatureEvent(timeSignature));
  if (options.bpm == null) {
    for (const event of song.tempoEvents ?? []) {
      if (Number.isFinite(event.beat) && event.bpm > 0) add(event.beat, tempoEvent(event.bpm));
    }
  }
  for (const event of song.meterEvents ?? []) {
    if (Number.isFinite(event.beat)) add(event.beat, timeSignatureEvent(event));
  }
  const metadata = metaText(0x03, "Tempo");
  let last = 0;
  for (const { tick, bytes } of [...controls.values()].sort((a, b) => a.tick - b.tick)) {
    metadata.push(...varInt(tick - last), ...bytes.slice(1));
    last = tick;
  }
  const tempoTrack = makeTrack([...metadata, ...endOfTrack()]);

  const rightTrack = makeNoteTrack("Right Hand", rightHand, ticksPerBeat, 0, song.pedalEvents);
  const leftTrack = makeNoteTrack("Left Hand", leftHand, ticksPerBeat, 1, song.pedalEvents);

  return new Uint8Array([...header, ...tempoTrack, ...rightTrack, ...leftTrack]);
}

function makeNoteTrack(name, notes, ticksPerBeat, channel, pedal = []) {
  const events = [
    { tick: 0, priority: 0, bytes: metaTextBytes(0x03, name) },
    { tick: 0, priority: 1, bytes: [0xc0 | channel, 0] },
  ];

  for (const event of pedal) {
    if (!Number.isFinite(event.beat) || event.beat < 0) continue;
    events.push({tick: Math.round(event.beat*ticksPerBeat), priority:1,
      bytes:[0xb0 | channel, 64, clamp(Math.round(event.value),0,127)]});
  }
  for (const note of notes) {
    const startTick = Math.max(0, Math.round(note.startBeat * ticksPerBeat));
    const durationTicks = Math.max(1, Math.round(note.durationBeats * ticksPerBeat));
    const endTick = startTick + durationTicks;
    const velocity = clamp(Math.round(note.velocity ?? 72), 1, 127);
    events.push({ tick: startTick, priority: 3, bytes: [0x90 | channel, note.pitch, velocity] });
    events.push({ tick: endTick, priority: 2, bytes: [0x80 | channel, note.pitch, 0] });
  }

  events.sort((a, b) => a.tick - b.tick || a.priority - b.priority);

  let previousTick = 0;
  const bytes = [];
  for (const event of events) {
    bytes.push(...varInt(event.tick - previousTick), ...event.bytes);
    previousTick = event.tick;
  }
  bytes.push(...endOfTrack());
  return makeTrack(bytes);
}

function makeTrack(events) {
  return [...ascii("MTrk"), ...u32(events.length), ...events];
}

function tempoEvent(bpm) {
  const microsecondsPerBeat = Math.round(60000000 / bpm);
  return [0x00, 0xff, 0x51, 0x03, ...u24(microsecondsPerBeat)];
}

function timeSignatureEvent(timeSignature) {
  const denominatorPower = Math.log2(timeSignature.denominator || 4);
  return [0x00, 0xff, 0x58, 0x04, timeSignature.numerator || 4, denominatorPower, 0x18, 0x08];
}

function metaText(type, value) {
  return [0x00, ...metaTextBytes(type, value)];
}

function metaTextBytes(type, value) {
  const bytes = ascii(value);
  return [0xff, type, ...varInt(bytes.length), ...bytes];
}

function endOfTrack() {
  return [0x00, 0xff, 0x2f, 0x00];
}

function ascii(value) {
  return [...value].map((char) => char.charCodeAt(0));
}

function u16(value) {
  return [(value >>> 8) & 0xff, value & 0xff];
}

function u24(value) {
  return [(value >>> 16) & 0xff, (value >>> 8) & 0xff, value & 0xff];
}

function u32(value) {
  return [(value >>> 24) & 0xff, (value >>> 16) & 0xff, (value >>> 8) & 0xff, value & 0xff];
}

function varInt(value) {
  let buffer = value & 0x7f;
  const bytes = [];
  while ((value >>= 7)) {
    buffer <<= 8;
    buffer |= (value & 0x7f) | 0x80;
  }
  while (true) {
    bytes.push(buffer & 0xff);
    if (buffer & 0x80) {
      buffer >>= 8;
    } else {
      return bytes;
    }
  }
}

function clamp(value, min, max) {
  return Math.max(min, Math.min(max, value));
}

