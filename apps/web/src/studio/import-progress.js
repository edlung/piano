import {AUDIO_IMPORT_STAGES,audioImportStageLabel} from "../audio-import.js";
import {formatApproxDuration} from "../ux-format.js";

/**
 * How long an import usually takes, from the Mac mini measurements in
 * docs/MAC_MINI.md: about a third of the recording's length for the main
 * model, a bit less for the alternative one, plus roughly as long again when
 * the piano is first separated from a band.
 */
export function importEtaText({ runDemucs = false, backend = "piano_transcription", clip = null } = {}) {
  if(backend.startsWith("astra-"))return "Сначала локальная версия, затем обработка по фрагментам. Можно свернуть.";
  const known = clip && clip.start !== undefined && Number.isFinite(clip.end) ? clip.end - (clip.start || 0) : null;
  if (known) {
    const rate = ["ensemble","compare"].includes(backend) ? 0.57 : backend === "transkun" ? 0.25 : 0.32;
    const seconds = 15 + known * rate + (runDemucs ? known * 0.6 + 30 : 0);
    return `Обычно занимает ${formatApproxDuration(seconds)}.`;
  }
  return runDemucs
    ? "Обычно 3–6 минут на 4-минутную песню."
    : "Обычно 1–3 минуты на 4-минутную запись.";
}

/** A stage label in plain Russian; the server's English message only as a fallback. */
export function stageText(status) {
  if (status.stage && AUDIO_IMPORT_STAGES[status.stage]) {
    return AUDIO_IMPORT_STAGES[status.stage];
  }
  if (status.message && /[а-яё]/i.test(status.message)) {
    return status.message;
  }
  return audioImportStageLabel(status.stage ?? status.status ?? "queued");
}
