import { fragmentName, readableTitle } from "../ux-format.js";
import { recentId, relativeDay } from "../recent-store.js";
import { summarizeProgress } from "../progress-store.js";
import { EXAMPLES } from "../examples.js";
import { renderExamples, renderRecent } from "../app-ui.js";
import { elements } from "./elements.js";

/** @param {import("./api.ts").Player} player */
export function createLibrary(player) {
  const { doc, state, recent, practice, notify, motion } = player;

  /**
   * A newer document is taking over the workspace: a pending import must
   * never replace it afterwards.
   */
  function claimDocumentOwnership() {
    player.audioImport.invalidateForNewDocument();
  }

  /** "Фрагмент 2 · такты 9–16", from the bars the chunk covers. */
  function chunkDisplayName(chunk) {
    const chunks = doc.arrangement?.practiceChunks ?? [];
    const index = chunks.findIndex((candidate) => candidate.id === chunk.id);
    if (index < 0) {
      return chunk.name;
    }
    const firstBar = player.barIndexAtBeat(chunk.startBeat);
    const lastBar = Math.max(firstBar, player.barIndexAtBeat(chunk.endBeat - 1e-6));
    return fragmentName(index, firstBar, lastBar);
  }

  function barRangeText(beat) {
    return `такт ${player.barIndexAtBeat(beat) + 1}`;
  }

  function rememberRecent(kind, idSource, payload, title = doc.song?.title ?? "Без названия",separate=false,{shelve=kind!=="example"}={}) {
    const source = recentId(kind, idSource);
    const id = player.drafts.newId(source+(separate?"-"+crypto.randomUUID():""));
    state.currentRecentId = id;
    // The same file is recognised in the shared library from another device.
    if (shelve && doc.provenance) doc.provenance.sourceKey ??= source;
    player.drafts.snapshot();
    recent.remember({ id, kind, title, payload })
      .then(updateRecentProgress)
      .then(() => { if (shelve) player.studio?.library.offer(id, doc.provenance?.sourceKey, separate && kind === "midi"); })
      .catch((error) => console.warn("Недавние: не удалось сохранить", error));
  }

  function updateRecentProgress() {
    if (!state.currentRecentId || !doc.arrangement) {
      return;
    }
    const summary = summarizeProgress(practice.progress, doc.arrangement.practiceChunks);
    recent.updateProgress(state.currentRecentId, { mastered: summary.mastered, total: summary.total }).catch(() => {});
  }

  async function openRecent(id) {
    try {
      const entry = await recent.read(id);
      if (!entry) {
        notify("Этой песни больше нет в списке недавних.", { type: "error" });
        renderStartScreen();
        return;
      }
      if (!await player.drafts.allowChange()) return;
      const draft = await player.drafts.read(id);
      if (draft) {
        await player.drafts.restore(id, draft, player.seekToBeat, player.selectBarRange);
        player.studio?.library.restore(id);
        await recent.remember(entry);
        player.updateModeHelp();
        player.updateUi();
        return;
      }
      switch (entry.kind) {
        case "example":
          player.loadExample(entry.payload?.exampleId);
          return;
        case "midi":
          player.loadMidiBuffer(entry.payload.slice(0), entry.title);
          if (doc.song) {
            doc.song.title = entry.title;
            player.updateUi();
          }
          rememberRecent("midi", entry.payload, entry.payload, entry.title);
          return;
        case "project":
        case "arrangement":
          await player.openJsonText(entry.payload);
          return;
        case "audio":
          player.loadAudioImportResultImpl(entry.payload);
          return;
        default:
          notify("Не получилось открыть эту запись.", { type: "error" });
      }
    } catch (error) {
      console.error(error);
      notify(`Не удалось открыть: ${error.message}`, { type: "error" });
    }
  }

  function renderStartScreen() {
    const examples = motion.enabled ? EXAMPLES : EXAMPLES.filter(example => example.id !== "clair");
    renderExamples(elements.exampleList, examples, async id => {
      if (await player.drafts.allowChange()) player.loadExample(id);
    });
    recent.list().then((entries) => {
      const [latest, ...rest] = entries;
      elements.continueCard.hidden = !latest;
      if (latest) {
        elements.continueTitle.textContent = readableTitle(latest.title);
        const progress = latest.progress?.total ? ` · освоено ${latest.progress.mastered ?? 0} из ${latest.progress.total}` : "";
        elements.continueMeta.textContent = `${relativeDay(latest.openedAt)}${progress}`;
        elements.continueButton.dataset.recent = latest.id;
      }
      renderRecent({ block: elements.recentBlock, list: elements.recentList }, rest, {
        onOpen: openRecent,
        onForget: async (forgetId) => {
          if ((await player.drafts.read(forgetId))?.dirty) {
            elements.confirmDialogOk.textContent = "Удалить черновик";
            elements.confirmDialogCancel.textContent = "Отмена";
            if (!await player.showConfirmDialog("Удалить правки?", "Эта пьеса содержит локальные изменения. Черновик будет удалён с устройства.")) return undefined;
          }
          try {
            const draft = await player.drafts.forget(forgetId);
            const entry = await recent.forget(forgetId);
            return entry && { entry, draft };
          } catch (error) {
            notify(`Не удалось убрать пьесу. ${error.message}`, { type: "error" });
            return undefined;
          }
        },
        onRestore: async ({ entry, draft }) => {
          await recent.restore(entry);
          if (draft) await player.drafts.putBack(entry.id, draft);
          renderStartScreen();
        },
      });
    }).catch(() => {
      elements.continueCard.hidden = true;
      elements.recentBlock.hidden = true;
    });
  }

  // --- drag & drop, background import pill -----------------------------------------

  function initDragAndDrop() {
    let depth = 0;
    const hasFiles = (event) => [...(event.dataTransfer?.types ?? [])].includes("Files");
    window.addEventListener("dragenter", (event) => {
      if (!hasFiles(event) || elements.audioImportDialog.open) {
        return;
      }
      depth += 1;
      elements.dropOverlay.hidden = false;
    });
    window.addEventListener("dragleave", () => {
      depth = Math.max(0, depth - 1);
      if (depth === 0) {
        elements.dropOverlay.hidden = true;
      }
    });
    window.addEventListener("dragover", (event) => {
      if (hasFiles(event)) {
        event.preventDefault();
      }
    });
    window.addEventListener("drop", (event) => {
      depth = 0;
      elements.dropOverlay.hidden = true;
      if (event.defaultPrevented || elements.audioImportDialog.open) {
        return;
      }
      const file = event.dataTransfer?.files?.[0];
      if (!file) {
        return;
      }
      event.preventDefault();
      player.openAnyFile(file);
    });
  }

  function updateImportPill(status) {
    if (!status) {
      elements.importPill.hidden = true;
      return;
    }
    const progress = Math.max(0, Math.min(100, Math.round(Number(status.progress) || 0)));
    elements.importPill.hidden = false;
    elements.importPillFill.style.width = `${progress}%`;
    elements.importPillText.textContent = `${status.text ?? "Распознаём ноты"} · ${progress} %`;
  }

  return {
    rememberRecent, claimDocumentOwnership, chunkDisplayName, barRangeText,
    updateImportPill, updateRecentProgress, openRecent, initDragAndDrop,
    renderStartScreen,
  };
}
