/**
 * Owns the sidebar's Save/Open project controls (D1 followup — the last of
 * main.js's un-owned panels, after review and tutor+exercises).
 *
 * project-store.js already holds the pure save/restore shape (the versioned
 * snapshot, the legacy-migration math); this module is the DOM glue: asking
 * for a file, writing one, and running what "Open" or "Save" means for the
 * rest of the app.
 *
 * Opening a project shares its "finish adopting an arrangement that arrived
 * ready-made" step with handleArrangementFile (main.js) through the
 * injected `finishLoadingArrangement` — the one piece of this that is not
 * project's alone, named once instead of hand-repeated per load path.
 *
 * @module project-panel
 */

import { safeFileName } from "./piano-utils.js";
import {
  arrangementTransposeSemitones,
  buildProjectSnapshot,
  restoreProjectState,
} from "./project-store.js";

/**
 * @param {object} deps
 * @param {object} deps.state     shared app state: audioJob
 * @param {object} deps.elements  this panel's own DOM refs, plus the
 *   shared songMeta/transposeSelect
 * @param {object} deps.doc       the document controller
 * @param {object} deps.practice  the practice session (reads .progress)
 * @param {() => void} deps.claimDocumentOwnership
 * @param {() => void} deps.stopPlayback
 * @param {() => void} deps.resetBarSelection
 * @param {(rawSong: object) => object} deps.adoptSong
 * @param {(options?: {progress?: object}) => void} deps.finishLoadingArrangement
 * @param {(data: string, fileName: string, type: string) => void} deps.downloadBlob
 * @param {(message: string, options?: object) => void} [deps.notify] toast for outcomes
 * @param {(text:string) => void} [deps.onOpenFile]
 * @param {() => void} [deps.saved]
 * @param {() => Promise<boolean>} [deps.allowChange]
 * @param {(count:number) => Promise<boolean>} [deps.allowDiary]
 * @param {() => object[]} [deps.exportHistory] practice diary to save with the project
 * @param {(entries: object[]) => void} [deps.importHistory] merge a saved diary
 */
export function createProjectPanel(deps) {
  const {
    state,
    elements,
    doc,
    practice,
    claimDocumentOwnership,
    stopPlayback,
    resetBarSelection,
    adoptSong,
    finishLoadingArrangement,
    downloadBlob,
  } = deps;
  // Optional: a toast for outcomes (falls back to the song line), and the
  // practice history to carry along in the project file.
  const notify = deps.notify ?? ((message) => {
    elements.songMeta.textContent = message;
  });
  const exportHistory = deps.exportHistory ?? null;
  const importHistory = deps.importHistory ?? null;

  function save(kind = "project") {
    if (!doc.song || !doc.arrangement) {
      return;
    }
    try {
      const snapshot = buildProjectSnapshot({
        ...doc.snapshotFields(),
        progress: practice.progress,
        audioJob: state.audioJob,
      });
      const stem = safeFileName(snapshot.song?.title ?? "project");
      const suffix = kind === "share" ? "-share" : kind === "personal" ? "-personal" : "";
      const fileName = stem + suffix + ".piano.json";
      const payload = kind === "share" ? {
        version: snapshot.version, song: snapshot.song, arrangement: snapshot.arrangement,
        baseArrangement: snapshot.baseArrangement, harmony: snapshot.harmony, baseHarmony: snapshot.baseHarmony,
      } : kind === "personal" && exportHistory ? { ...snapshot, practiceHistory: exportHistory() } : snapshot;
      downloadBlob(JSON.stringify(payload, null, 2), fileName, "application/json");
      if (kind !== "share") {
        doc.setIdentity({ documentId: snapshot.documentId, revision: snapshot.revision, provenance: doc.provenance });
        deps.saved?.();
      }
      notify("Сохранено в файл " + fileName, { type: "success" });
      return true;
    } catch (error) {
      notify(`Не удалось сохранить проект: ${error.message}`, { type: "error" });
    }
  }

  /** Re-derivable from the base: select exactly the saved transposition. */
  function syncTransposeSelect(arrangement) {
    const value = String(arrangementTransposeSemitones(arrangement));
    const options = Array.from(elements.transposeSelect.options ?? []);
    if (!options.some((option) => option.value === value)) {
      const option = document.createElement("option");
      option.value = value;
      option.textContent = Number(value) > 0 ? `+${value}` : value;
      elements.transposeSelect.append(option);
    }
    elements.transposeSelect.value = value;
  }

  async function loadObject(project, { reloadProgress = false } = {}) {
    const restored = restoreProjectState(project);
    const diary = Array.isArray(project.practiceHistory) ? project.practiceHistory : [];
    const includeDiary = diary.length > 0 && await deps.allowDiary?.(diary.length);
    claimDocumentOwnership();
    stopPlayback();
    resetBarSelection();
    adoptSong(restored.song);
    const restoredArrangement = restored.arrangement ?? restored.baseArrangement;
    doc.restore({
      baseArrangement: restored.baseArrangement,
      arrangement: restoredArrangement,
      harmony: restored.harmony,
      baseHarmony: restored.baseHarmony ?? restored.harmony,
      transposeSemitones: arrangementTransposeSemitones(restoredArrangement) ?? 0,
    });
    state.audioJob = restored.audioJob || null;
    doc.setIdentity({
      documentId: restored.documentId,
      revision: restored.revision,
      provenance: restored.provenance,
    });
    syncTransposeSelect(doc.arrangement);
    // The key can only be built once documentId, revision and the transpose
    // selector carry the restored values; the saved record is adopted under
    // it instead of being read back from storage.
    if (importHistory && includeDiary) {
      importHistory(diary);
    }
    finishLoadingArrangement(reloadProgress ? {} : { progress: restored.progress || { version: 1, chunks: {} } });
    if (deps.notify) {
      deps.notify(`Проект «${doc.song.title}» открыт`, { type: "success" });
    } else {
      elements.songMeta.textContent = `${doc.song.title} · Загружено из проекта`;
    }
  }

  function openDialog() {
    // Local project file flow — the cloud Save/Open required a login UI
    // that was removed, so projects are saved/opened as JSON files on disk.
    const input = document.createElement("input");
    input.type = "file";
    input.accept = ".json,application/json";
    input.addEventListener("change", async () => {
      const file = input.files?.[0];
      if (!file) {
        return;
      }
      try {
        const text = await file.text();
        const project = JSON.parse(text);
        if (!project || typeof project !== "object" || !project.song) {
          throw new Error("Файл не похож на проект Piano.");
        }
        if (!deps.allowChange || await deps.allowChange()) {
          await loadObject(project);
          deps.onOpenFile?.(text);
        }
      } catch (error) {
        notify(`Не удалось открыть проект: ${error.message}`, { type: "error" });
      }
    });
    input.click();
  }

  return { save, openDialog, loadObject };
}
