import { readScore } from "../studio/musicxml.js";
import { createDemoMidi } from "../demo-song.js";
import { findExample } from "../examples.js";
import { parseMidi } from "../midi.js";
import { markEtude } from "../studio/technique.js";
import { analyzeHarmony } from "../harmonic-analysis.js";
import { timelineTrackToSong } from "../audio-import.js";
import { adoptSource } from "../studio/source.js";
import { parseArrangementFile } from "../arrangement-import.js";
import { describeReport } from "../note-input.js";
import { elements } from "./elements.js";
import { neededPitchRange } from "../sample-cache.js";
import { fitPitchWindow } from "../pitch-window.js";
import { writeArrangementMidi } from "../midi-writer.js";
import { safeFileName } from "../piano-utils.js";
import { openMidiInNeothesia } from "../neothesia.js";
import { createPracticeReport } from "../report.js";

/** @param {import("./api.ts").Player} player */
export function createScoreFiles(player) {
  const { notify, doc, state, audio, transport, practice } = player;

  async function handleFile(event) {
    const input = event.target;
    const file = input.files?.[0];
    if (!file) {
      return;
    }
    try {
      await openAnyFile(file);
    } finally {
      // Choosing the same file again must fire `change` again.
      input.value = "";
    }
  }

  const AUDIO_FILE = /\.(mp3|wav|flac|m4a|ogg|aac)$/i;

  /**
   * One "Открыть файл" for everything the app reads: MIDI, a saved project
   * or an exported arrangement (both .json), and audio, which goes to the
   * import dialog.
   */
  async function openAnyFile(file) {
    const name = file.name ?? "";
    try {
      if (AUDIO_FILE.test(name) || (file.type ?? "").startsWith("audio/") && !/midi/.test(file.type)) {
        player.openAudioImportDialog();
        player.audioImport.setAudioImportSource("file");
        player.audioImport.setAudioImportFile(file);
        return;
      }
      if (/\.(musicxml|xml|mxl)$/i.test(name)) {
        const {buffer,title}=await readScore(file);
        if(!await player.drafts.allowChange()) return;
        loadMidiBuffer(buffer,title+".mid");
        player.rememberRecent("midi",buffer,buffer.slice(0));
        return;
      }
      if (/\.json$/i.test(name) || file.type === "application/json") {
        const text = await file.text();
        if (await player.drafts.allowChange()) await openJsonText(text, name);
        return;
      }
      const buffer = await file.arrayBuffer();
      if (!await player.drafts.allowChange()) return;
      loadMidiBuffer(buffer, name);
      player.rememberRecent("midi", buffer, buffer.slice(0));
    } catch (error) {
      console.error(error);
      notify(fileErrorText(name, error), { type: "error" });
    }
  }

  function fileErrorText(name, error) {
    const message = String(error?.message ?? "");
    if (/MThd|MIDI|header/i.test(message)) {
      return `Файл «${name}» не похож на MIDI. Откройте файл .mid или .midi.`;
    }
    return `Не удалось открыть «${name}»: ${message || "неизвестная ошибка"}.`;
  }

  /** A .json file is a saved project or an exported arrangement. */
  async function openJsonText(text, name = "") {
    const data = JSON.parse(text);
    if (data && typeof data === "object" && data.song && (data.documentId || data.baseArrangement)) {
      await player.projectPanel.loadObject(data);
      player.rememberRecent("project", text, text);
      return;
    }
    loadArrangementText(text);
    player.rememberRecent("arrangement", text, text);
    if (name) {
      player.announce(`Открыта аранжировка ${name}`);
    }
  }

  function loadDemoSong() {
    try {
      const bytes = createDemoMidi().buffer;
      loadMidiBuffer(bytes, "beginner-demo.mid");
      player.rememberRecent("midi", bytes, bytes.slice(0));
    } catch (error) {
      console.error(error);
      notify(`Не удалось открыть пример: ${error.message}`, { type: "error" });
    }
  }

  /** Open one of the built-in pieces from the start screen. */
  function loadExample(id, remember = true) {
    const example = findExample(id);
    if (!example) {
      return;
    }
    try {
      const bytes = example.createMidi();
      const buffer = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength);
      loadMidiBuffer(buffer, `${example.title}.mid`);
      if (doc.song) {
        doc.song.title = example.title;
        player.updateUi();
      }
      // К Элизе is fast for a beginner: start it slower.
      if (example.level >= 3) {
        player.setTempoPercent(50);
      }
      if (remember) player.rememberRecent("example", id, { exampleId: id }, example.title);
    } catch (error) {
      console.error(error);
      notify(`Не удалось открыть пример: ${error.message}`, { type: "error" });
    }
  }

  function loadMidiBuffer(buffer, fileName, exercise=null) {
    player.claimDocumentOwnership();
    player.resetBarSelection();
    const parsed=parseMidi(buffer, fileName);
    if(exercise) markEtude(parsed,exercise);
    adoptSong(parsed);
    doc.setSourceType("midi");
    doc.setHarmony(analyzeHarmony(doc.song));
    state.audioJob = null;
    doc.beginDocument("midi");
    player.updateAudioJobUi();
    rebuildArrangement({ fromSource: true });
    // P31: Warm up audio samples after MIDI load so first Play is instant
    audio.warmupSamples().catch(() => {});
  }

  function loadAudioImportResultImpl(result) {
    player.stopPlayback();
    player.resetBarSelection();
    const song = adoptSong(timelineTrackToSong(result.timelineTrack));
    adoptSource(song,result);
    doc.setHarmony(analyzeHarmony(song));
    state.audioJob = null;
    state.audioImportJobId = result.jobId;
    doc.beginDocument("audio_import");
    player.updateAudioJobUi();
    rebuildArrangement({ fromSource: true });
    notify(result.fromCache?"Ноты открыты из кэша.":"Ноты готовы. Сверьте MIDI с исходной записью.", { type: "success", action: {label:"Сравнить",run:()=>player.studio.open("compare")} });
    player.rememberRecent("audio", result.jobId ?? song.title, result, song.title);
    // P31: Warm up audio samples after audio import so first Play is instant
    audio.warmupSamples().catch(() => {});
  }

  async function handleArrangementFile(event) {
    const input = event.target;
    const file = input.files?.[0];
    if (!file) {
      return;
    }

    try {
      const text = await file.text();
      if (!await player.drafts.allowChange()) return;
      loadArrangementText(text);
      player.rememberRecent("arrangement", text, text);
    } catch (error) {
      notify(fileErrorText(file.name, error), { type: "error" });
    } finally {
      input.value = "";
    }
  }

  function loadArrangementText(text) {
    {
      const parsed = parseArrangementFile(text);
      player.claimDocumentOwnership();
      player.stopPlayback();
      player.resetBarSelection();
      adoptSong(parsed.song);
      doc.setHarmony(parsed.harmony);
      state.audioJob = null;
      doc.adoptArrangement(parsed.arrangement);
      doc.beginDocument("arrangement");
      finishLoadingArrangement();
    }
  }

  /**
   * Take a raw song from any input path — MIDI, transcription, arrangement file,
   * restored project — through validation (D2) and build its time map.
   */
  function adoptSong(rawSong) {
    const { song, report, timeMap } = doc.adopt(rawSong);
    player.studio?.library.unbind();
    player.studio?.resetLesson();
    state.lastResult=null;
    player.studio?.tools.reset();
    player.drafts.start();
    transport.setTimeMap(timeMap, player.audioNow());
    const message = describeReport(report);
    if (message) {
      player.announce(message);
      console.warn("Входные ноты исправлены при загрузке:", report);
    }
    return song;
  }

  function rebuildArrangement(options = {}) {
    if (!doc.song) {
      return;
    }
    player.stopPlayback();
    // Re-deriving from the source drops manual edits and the undo history with
    // them, so the selection they referred to goes too.
    const fromSource = Boolean(options.fromSource) || !doc.baseArrangement;
    doc.rebuild({ fromSource, transposeSemitones: player.selectedTransposeSemitones() });
    if (fromSource) {
      state.beatAtStart = 0;
      state.selectedNoteId = null;
      if (!options.keepSelectedChord) {
        state.selectedChordKey = null;
      }
    }
    afterArrangementChanged();
    refreshProgressKey();
    practice.beginAttempt();
    player.updateUi();
    player.draw();
  }

  /**
   * Identity the current practice progress belongs to (D2): document revision,
   * hands, transposition and evaluation mode.  Tempo is attempt metadata.
   */
  function progressIdentity() {
    return {
      documentId: doc.documentId,
      revision: doc.revision,
      handMode: elements.handModeSelect.value,
      transposeSemitones: player.selectedTransposeSemitones(),
      evaluationMode: elements.modeSelect.value,
    };
  }

  /**
   * Re-key and reload progress after anything the identity depends on changed.
   * Progress for another revision, hand mode or mode is a different record, so
   * it must not be shown — or written — under this one.
   */
  function refreshProgressKey() {
    practice.useDocument({
      song: doc.song,
      arrangement: doc.arrangement,
      identity: progressIdentity(),
    });
  }

  function refreshArrangement() {
    if (!doc.baseArrangement) {
      return;
    }
    doc.setTranspose(player.selectedTransposeSemitones());
    afterArrangementChanged();
  }

  /**
   * Finish adopting an arrangement that arrived ready-made rather than being
   * derived from the song (doc.adoptArrangement/doc.restore, not doc.rebuild)
   * — an arrangement file or a restored project. rebuildArrangement() bundles
   * the equivalent sequence for one derived fresh from the song (MIDI, audio
   * import); this is its counterpart for one that is already built.
   *
   * Call after the arrangement is adopted, the document's identity is
   * established (doc.beginDocument/doc.setIdentity) and any state.audioJob
   * assignment — this does not touch either.
   *
   * @param {{progress?: object}} [options] a saved progress record to adopt
   *   verbatim (a restored project) instead of reading the identity's own key
   *   fresh (a brand-new document).
   */
  function finishLoadingArrangement({ progress } = {}) {
    afterArrangementChanged();
    state.beatAtStart = 0;
    state.selectedNoteId = null;
    state.selectedChordKey = null;
    practice.beginAttempt();
    if (progress) {
      practice.useDocument({ song: doc.song, arrangement: doc.arrangement, identity: progressIdentity(), progress });
    } else {
      refreshProgressKey();
    }
    player.updateAudioJobUi();
    player.updateUi();
    player.draw();
    audio.warmupSamples().catch(() => {});
  }

  /**
   * What has to follow a new or changed arrangement outside the document: the
   * pitch range the sample set should cover and the window the keys are drawn
   * for (D6/D7).  The indexes the renderer and the evaluator read are rebuilt by
   * the document itself.
   */
  function afterArrangementChanged() {
    player.studio?.resetLesson();
    if (!doc.arrangement) {
      audio.setNeededRange(null);
      return;
    }
    const notes = doc.allNotes();
    audio.setNeededRange(neededPitchRange(notes));
    // D7: show the range the piece uses, so the keys are playable from the start.
    player.setPitchWindow(fitPitchWindow(neededPitchRange(notes, { pad: 0 })));
  }

  function exportMidi() {
    if (!doc.song || !doc.arrangement) {
      return;
    }
    const bytes = writeArrangementMidi(doc.song, doc.arrangement);
    player.downloadBlob(bytes, `${safeFileName(doc.song.title)}-beginner.mid`, "audio/midi");
  }

  async function openInNeothesia() {
    if (!["localhost","127.0.0.1","[::1]"].includes(location.hostname)) return exportMidi();
    if (!doc.song || !doc.arrangement) {
      return;
    }
    const fileName = `${safeFileName(doc.song.title)}-beginner.mid`;
    const bytes = writeArrangementMidi(doc.song, doc.arrangement);
    elements.openNeothesia.disabled = true;
    notify(`Открываю «${doc.song.title}» в Neothesia…`);
    try {
      const result = await openMidiInNeothesia(bytes, fileName);
      notify(result.opened
        ? "Открыто в Neothesia."
        : `MIDI сохранён для Neothesia: ${result.midiPath}`, { type: "success" });
    } catch (error) {
      notify(`Neothesia недоступна (${error.message}). Скачайте MIDI и откройте его вручную.`, { type: "error" });
    } finally {
      elements.openNeothesia.disabled = false;
    }
  }

  function exportJson() {
    if (!doc.song || !doc.arrangement) {
      return;
    }
    const payload = {
      version: 2,
      song: {
        title: doc.song.title,
        sourceType: doc.song.sourceType,
        format: doc.song.format,
        ticksPerBeat: doc.song.ticksPerBeat,
        durationBeats: doc.song.durationBeats,
        timeSignature: doc.song.timeSignature,
        tempoEvents: doc.song.tempoEvents,
        key: doc.harmony?.key,
        chords: doc.harmony?.chords,
      },
      arrangement: doc.arrangement,
      review: createPracticeReport(doc.song, doc.arrangement, practice.progress, doc.harmony).review,
    };
    player.downloadBlob(JSON.stringify(payload, null, 2), `${safeFileName(doc.song.title)}-arrangement.json`, "application/json");
  }

  function exportReport() {
    if (!doc.song || !doc.arrangement) {
      return;
    }
    const report = createPracticeReport(doc.song, doc.arrangement, practice.progress, doc.harmony);
    player.downloadBlob(JSON.stringify(report, null, 2), `${safeFileName(doc.song.title)}-practice-report.json`, "application/json");
  }

  return {
    afterArrangementChanged, loadExample, loadMidiBuffer, openJsonText,
    loadAudioImportResultImpl, openAnyFile, rebuildArrangement, adoptSong,
    finishLoadingArrangement, progressIdentity, handleFile, handleArrangementFile,
    refreshProgressKey, exportMidi, openInNeothesia, exportJson,
    exportReport, loadDemoSong,
  };
}
