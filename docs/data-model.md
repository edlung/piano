# Data model

Внутренняя модель должна быть общей для MIDI, MusicXML и результата анализа MP3/WAV.

## Основные сущности

```ts
type Song = {
  id: string;
  title: string;
  artist?: string;
  sourceType: "midi" | "musicxml" | "audio";
  durationSec: number;
  tempoMap: TempoEvent[];
  keyMap: KeyEvent[];
  sections: Section[];
  tracks: Track[];
  chords: ChordEvent[];
};

type HarmonyAnalysis = {
  key: {
    tonic: string;
    mode: "major" | "minor";
    confidence: number;
  };
  chords: ChordEvent[];
};

type Track = {
  id: string;
  name: string;
  role: "melody" | "bass" | "harmony" | "drums" | "piano" | "unknown";
  notes: NoteEvent[];
  confidence?: number;
};

type NoteEvent = {
  id: string;
  pitch: number;
  startBeat: number;
  durationBeats: number;
  velocity: number;
  confidence?: number;
  source: "midi" | "musicxml" | "audio" | "manual" | "arranger";
};

type ChordEvent = {
  root: string;
  quality: string;
  startBeat: number;
  durationBeats: number;
  confidence?: number;
};

type Arrangement = {
  id: string;
  songId: string;
  level: "absolute_beginner" | "beginner" | "easy";
  rightHand: NoteEvent[];
  leftHand: NoteEvent[];
  practiceChunks: PracticeChunk[];
};

type PracticeChunk = {
  id: string;
  name: string;
  startBeat: number;
  endBeat: number;
  recommendedTempoPercent: number;
};
```

## Правило качества

Все события, которые пришли из аудио-анализа, должны иметь `confidence`. Это позволит:

- показывать сомнительные ноты в редакторе;
- не строить сложную аранжировку на ненадежных данных;
- просить пользователя подтвердить мелодию или аккорды.
