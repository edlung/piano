const NOTE_ON = 0x90;
const NOTE_OFF = 0x80;
const META = 0xff;

export function parseMidi(arrayBuffer, fileName = "Untitled", { exactTempo = false } = {}) {
  const reader = new MidiReader(arrayBuffer);
  const headerId = reader.string(4);
  if (headerId !== "MThd") {
    throw new Error("Файл не похож на MIDI: отсутствует MThd header.");
  }

  const headerLength = reader.uint32();
  const format = reader.uint16();
  const trackCount = reader.uint16();
  const ticksPerBeat = reader.uint16();
  reader.skip(headerLength - 6);

  if ((ticksPerBeat & 0x8000) !== 0) {
    throw new Error("SMPTE MIDI timing пока не поддерживается.");
  }

  const tracks = [];
  const tempoEvents = [{ tick: 0, bpm: 120, microsecondsPerBeat: 500000 }];
  // D2: every meter change is kept with its tick.  Collapsing a file to one
  // global time signature silently rewrites the music into 4/4.
  const meterEvents = [];
  const pedalEvents = new Map();

  for (let trackIndex = 0; trackIndex < trackCount; trackIndex += 1) {
    const id = reader.string(4);
    if (id !== "MTrk") {
      throw new Error(`Ожидался MTrk chunk, получено ${id}.`);
    }
    const length = reader.uint32();
    const trackEnd = reader.offset + length;
    const track = parseTrack(reader, trackEnd, trackIndex, ticksPerBeat, tempoEvents, meterEvents, pedalEvents);
    tracks.push(track);
    reader.offset = trackEnd;
  }

  const normalizedMeterEvents = dedupeMeterEvents(meterEvents);
  const timeSignature = normalizedMeterEvents.find((event) => event.tick === 0)
    ?? normalizedMeterEvents[0]
    ?? { numerator: 4, denominator: 4 };

  const normalizedTempoEvents = dedupeTempoEvents(tempoEvents);
  const trackModels = tracks.map((track) => ({ track, role: inferTrackRole(track) }));
  const notes = trackModels.flatMap(({ track, role }) =>
    track.notes.map((note) => ({
      ...note,
      trackId: `track-${track.index}`,
      trackName: track.name || `Track ${track.index + 1}`,
      trackRole: role,
      startBeat: note.startTick / ticksPerBeat,
      durationBeats: Math.max(1 / 16, (note.endTick - note.startTick) / ticksPerBeat),
      source: "midi",
    })),
  );

  return {
    title: stripExtension(fileName),
    format,
    ticksPerBeat,
    timeSignature: { numerator: timeSignature.numerator, denominator: timeSignature.denominator },
    tempoEvents: normalizedTempoEvents.map((event) => ({
      beat: event.tick / ticksPerBeat,
      bpm: exactTempo ? 60000000 / event.microsecondsPerBeat : event.bpm,
    })),
    pedalEvents: [...pedalEvents.values()].sort((a,b) => a.beat-b.beat),
    meterEvents: normalizedMeterEvents.map((event) => ({
      beat: event.tick / ticksPerBeat,
      numerator: event.numerator,
      denominator: event.denominator,
    })),
    tracks: trackModels.map(({ track, role }) => ({
      id: `track-${track.index}`,
      name: track.name || `Track ${track.index + 1}`,
      channel: track.channel,
      role,
      notes: track.notes.map((note) => ({
        ...note,
        trackId: `track-${track.index}`,
        trackName: track.name || `Track ${track.index + 1}`,
        trackRole: role,
        startBeat: note.startTick / ticksPerBeat,
        durationBeats: Math.max(1 / 16, (note.endTick - note.startTick) / ticksPerBeat),
        source: "midi",
      })),
    })),
    notes,
    durationBeats: notes.reduce((max, note) => Math.max(max, note.startBeat + note.durationBeats), 0),
  };
}

function dedupeTempoEvents(tempoEvents) {
  const byTick = new Map();
  for (const event of tempoEvents) {
    byTick.set(event.tick, event);
  }
  return [...byTick.values()].sort((a, b) => a.tick - b.tick);
}

function dedupeMeterEvents(meterEvents) {
  const byTick = new Map();
  for (const event of meterEvents) {
    byTick.set(event.tick, event);
  }
  return [...byTick.values()].sort((a, b) => a.tick - b.tick);
}

function parseTrack(reader, trackEnd, trackIndex, ticksPerBeat, tempoEvents, meterEvents = [], pedalEvents = new Map()) {
  let tick = 0;
  let runningStatus = null;
  let name = "";
  let channel = null;
  let timeSignature = null;
  const notes = [];
  const active = new Map();

  while (reader.offset < trackEnd) {
    tick += reader.varInt();
    let status = reader.uint8();
    if (status < 0x80) {
      if (runningStatus === null) {
        throw new Error("MIDI running status encountered without previous status.");
      }
      reader.offset -= 1;
      status = runningStatus;
    } else if (status !== META && status !== 0xf0 && status !== 0xf7) {
      runningStatus = status;
    }

    if (status === META) {
      const type = reader.uint8();
      const length = reader.varInt();
      const start = reader.offset;
      if (type === 0x03) {
        name = reader.string(length);
      } else if (type === 0x51 && length === 3) {
        const mpb = reader.uint24();
        tempoEvents.push({
          tick,
          microsecondsPerBeat: mpb,
          bpm: Math.round(60000000 / mpb),
        });
      } else if (type === 0x58 && length >= 2) {
        const numerator = reader.uint8();
        const denominatorPower = reader.uint8();
        timeSignature = { numerator, denominator: 2 ** denominatorPower };
        meterEvents.push({ tick, ...timeSignature });
      }
      reader.offset = start + length;
      continue;
    }

    if (status === 0xf0 || status === 0xf7) {
      reader.skip(reader.varInt());
      continue;
    }

    const eventType = status & 0xf0;
    const eventChannel = status & 0x0f;
    channel = channel ?? eventChannel;

    if (eventType === NOTE_ON || eventType === NOTE_OFF) {
      const pitch = reader.uint8();
      const velocity = reader.uint8();
      const key = `${eventChannel}:${pitch}`;
      if (eventType === NOTE_ON && velocity > 0) {
        if (!active.has(key)) {
          active.set(key, []);
        }
        active.get(key).push({ pitch, velocity, startTick: tick, channel: eventChannel });
      } else {
        const stack = active.get(key);
        const started = stack?.shift();
        if (started && tick > started.startTick) {
          notes.push({ ...started, endTick: tick });
        }
      }
      continue;
    }

    if (eventType === 0xb0) {
      const controller = reader.uint8();
      const value = reader.uint8();
      if (controller === 64) pedalEvents.set(tick, { beat: tick/ticksPerBeat, value });
      continue;
    }
    const dataLength = eventType === 0xc0 || eventType === 0xd0 ? 1 : 2;
    reader.skip(dataLength);
  }

  for (const stack of active.values()) {
    for (const started of stack) {
      notes.push({ ...started, endTick: started.startTick + ticksPerBeat });
    }
  }

  return {
    index: trackIndex,
    name,
    channel,
    notes: notes.sort((a, b) => a.startTick - b.startTick || a.pitch - b.pitch),
    timeSignature,
  };
}

function inferTrackRole(track) {
  if (track.channel === 9) {
    return "drums";
  }
  if (track.notes.length === 0) {
    return "unknown";
  }
  const name = track.name?.toLowerCase?.() ?? "";
  const pitches = [...track.notes.map((note) => note.pitch)].sort((a, b) => a - b);
  const median = pitches[Math.floor(pitches.length / 2)] ?? pitches[0];
  const lowerQuartile = pitches[Math.floor(Math.max(0, pitches.length - 1) * 0.25)] ?? median;
  const upperQuartile = pitches[Math.floor(Math.max(0, pitches.length - 1) * 0.75)] ?? median;
  const lowShare = pitches.filter((pitch) => pitch <= 57).length / pitches.length;
  const highShare = pitches.filter((pitch) => pitch >= 64).length / pitches.length;
  const avgPitch = track.notes.reduce((sum, note) => sum + note.pitch, 0) / track.notes.length;

  if (/\b(bass|left|lh|low)\b/.test(name) || avgPitch < 50 || (lowShare >= 0.6 && median <= 58) || (lowerQuartile <= 50 && median <= 55)) {
    return "bass";
  }
  if (/\b(melody|lead|right|rh|top)\b/.test(name) || avgPitch > 64 || (highShare >= 0.6 && median >= 64) || (upperQuartile >= 67 && median >= 62)) {
    return "melody";
  }
  return "harmony";
}

function stripExtension(fileName) {
  return fileName.replace(/\.[^.]+$/, "");
}

class MidiReader {
  constructor(arrayBuffer) {
    this.view = new DataView(arrayBuffer);
    this.offset = 0;
  }

  uint8() {
    const value = this.view.getUint8(this.offset);
    this.offset += 1;
    return value;
  }

  uint16() {
    const value = this.view.getUint16(this.offset);
    this.offset += 2;
    return value;
  }

  uint24() {
    return (this.uint8() << 16) + (this.uint8() << 8) + this.uint8();
  }

  uint32() {
    const value = this.view.getUint32(this.offset);
    this.offset += 4;
    return value;
  }

  string(length) {
    const bytes = new Uint8Array(this.view.buffer, this.offset, length);
    this.offset += length;
    return new TextDecoder("latin1").decode(bytes);
  }

  skip(length) {
    this.offset += length;
  }

  varInt() {
    let value = 0;
    for (let i = 0; i < 4; i += 1) {
      const byte = this.uint8();
      value = (value << 7) + (byte & 0x7f);
      if ((byte & 0x80) === 0) {
        return value;
      }
    }
    return value;
  }
}
