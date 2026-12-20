import {restoredBook} from "./piano-migration.js";
/** Client for the project persistence API (POST/GET/DELETE /api/projects). */

import { authFetch, authFetchJson } from "./auth-client.js";

export const PROJECT_DOCUMENT_VERSION = 3;

export async function listProjects() {
  return authFetchJson("/api/projects");
}

export async function saveProject(project) {
  return authFetchJson("/api/projects", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(project),
  });
}

export async function updateProject(projectId, project) {
  return authFetchJson(`/api/projects/${encodeURIComponent(projectId)}`, {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(project),
  });
}

export async function loadProject(projectId) {
  return authFetchJson(`/api/projects/${encodeURIComponent(projectId)}`);
}

export async function deleteProject(projectId) {
  return authFetchJson(`/api/projects/${encodeURIComponent(projectId)}`, {
    method: "DELETE",
  });
}

/** Generate a collision-resistant document identity (crypto UUID when available). */
export function createProjectDocumentId() {
  if (globalThis.crypto?.randomUUID) {
    return globalThis.crypto.randomUUID();
  }
  return `doc-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}

/**
 * Build a versioned canonical document snapshot from the current app state.
 *
 * The source song (notes/tracks/tempo/meter) is stored in full, alongside the
 * current editable arrangement, so a save/load round-trip never loses source
 * notes or manual edits.
 */
export function buildProjectSnapshot(state) {
  const now = new Date().toISOString();
  const song = state.song ? { ...state.song, sourceType: state.song.sourceType ?? "midi" } : null;
  return {
    version: PROJECT_DOCUMENT_VERSION,
    documentId: state.documentId ?? createProjectDocumentId(),
    revision: (state.revision ?? 0) + 1,
    savedAt: now,
    provenance: {
      ...(state.provenance ?? {}),
      sourceType: state.song?.sourceType ?? "midi",
      sourceUnavailable: Boolean(state.song?.sourceUnavailable || state.provenance?.sourceUnavailable),
      savedAt: now,
    },
    song,
    arrangement: state.arrangement ?? null,
    baseArrangement: state.baseArrangement ?? state.arrangement ?? null,
    harmony: state.harmony ?? null,
    baseHarmony: state.baseHarmony ?? state.harmony ?? null,
    progress: state.progress ?? { version: 1, chunks: {} },
    audioJob: state.audioJob
      ? {
          source: state.audioJob.source,
          artifacts: state.audioJob.artifacts,
          status: state.audioJob.status,
        }
      : null,
  };
}

/**
 * Restore app state from a loaded project snapshot.
 *
 * Current documents restore verbatim.  Legacy snapshots (no separate
 * ``baseArrangement``; often no source notes/tracks) are migrated:
 *
 * * the saved arrangement is the *transposed* view, so the editable base is
 *   recovered by undoing ``summary.transposeSemitones`` — re-applying the
 *   transposition must not shift pitches twice;
 * * missing source notes/tracks are reconstructed from that base and marked
 *   ``sourceUnavailable``.  The flag and provenance persist through later
 *   save/load cycles, so reconstructed notes are never relabelled as source.
 */
export function restoreProjectState(project) {
  const arrangement = project.arrangement ?? project.baseArrangement ?? null;
  const isLegacyArrangement = !project.baseArrangement;
  const baseArrangement = isLegacyArrangement ? untransposeLegacyArrangement(arrangement) : project.baseArrangement;
  const song = restoreSong(project, baseArrangement);
  const sourceUnavailable = Boolean(song?.sourceUnavailable);
  const provenance = {
    sourceType: song?.sourceType ?? "midi",
    ...(project.provenance ?? {}),
    sourceUnavailable,
  };
  if(provenance.piano17)provenance.piano17=restoredBook(provenance);
  if (sourceUnavailable && !provenance.reconstructedFrom) {
    provenance.reconstructedFrom = "arrangement";
    provenance.migratedFromVersion = project.version ?? 2;
  }
  return {
    song,
    arrangement,
    baseArrangement,
    harmony: project.harmony ?? null,
    baseHarmony: project.baseHarmony ?? project.harmony ?? null,
    progress: project.progress || { version: 1, chunks: {} },
    audioJob: project.audioJob ?? null,
    documentId: project.documentId ?? project.id ?? null,
    revision: project.revision ?? 1,
    provenance,
  };
}

/** Semitones a saved arrangement view is transposed by (0 when untransposed). */
export function arrangementTransposeSemitones(arrangement) {
  const value = Number(arrangement?.summary?.transposeSemitones ?? arrangement?.options?.transposeSemitones ?? 0);
  return Number.isFinite(value) ? value : 0;
}

function untransposeLegacyArrangement(arrangement) {
  const semitones = arrangementTransposeSemitones(arrangement);
  if (!arrangement || semitones === 0) {
    return arrangement;
  }
  const shift = (note) => ({ ...note, pitch: clampPitch(note.pitch - semitones) });
  return {
    ...arrangement,
    options: { ...arrangement.options, transposeSemitones: 0 },
    rightHand: (arrangement.rightHand ?? []).map(shift),
    leftHand: (arrangement.leftHand ?? []).map(shift),
    summary: { ...arrangement.summary, transposeSemitones: 0 },
  };
}

function clampPitch(pitch) {
  return Math.max(21, Math.min(108, pitch));
}

function restoreSong(project, baseArrangement) {
  const song = project.song;
  if (!song) {
    return null;
  }
  const previouslyUnavailable = Boolean(song.sourceUnavailable || project.provenance?.sourceUnavailable);
  const hasSourceNotes = Array.isArray(song.notes) && Array.isArray(song.tracks);
  if (hasSourceNotes) {
    return { ...song, sourceType: song.sourceType ?? "midi", sourceUnavailable: previouslyUnavailable };
  }

  // Legacy restore: the canonical source was not persisted; reconstruct the
  // editable notes/tracks from the (untransposed) saved arrangement.
  const notes = collectArrangementNotes(baseArrangement);
  const tracks = arrangementToTracks(baseArrangement);
  return {
    ...song,
    sourceType: song.sourceType ?? "midi",
    sourceUnavailable: true,
    notes,
    tracks,
    durationBeats: Number.isFinite(song.durationBeats) && song.durationBeats > 0
      ? song.durationBeats
      : Math.max(0, ...notes.map((note) => note.startBeat + note.durationBeats)),
  };
}

function collectArrangementNotes(arrangement) {
  if (!arrangement) {
    return [];
  }
  return [...(arrangement.rightHand ?? []), ...(arrangement.leftHand ?? [])]
    .filter((note) => Number.isFinite(note?.pitch) && Number.isFinite(note?.startBeat))
    .map((note) => ({
      id: note.id ?? `note-${note.pitch}-${note.startBeat}`,
      pitch: note.pitch,
      startBeat: note.startBeat,
      durationBeats: note.durationBeats ?? 0.125,
      velocity: note.velocity ?? 76,
      confidence: note.confidence,
      hand: note.hand,
      source: note.source ?? "arrangement",
      trackId: note.trackId ?? (note.hand === "left" ? "track-left" : "track-right"),
      trackName: note.hand === "left" ? "Left hand" : "Right hand",
      trackRole: note.hand === "left" ? "bass" : "melody",
    }));
}

function arrangementToTracks(arrangement) {
  if (!arrangement) {
    return [];
  }
  const right = (arrangement.rightHand ?? []).map((note) => ({
    id: note.id ?? `note-${note.pitch}-${note.startBeat}`,
    pitch: note.pitch,
    startBeat: note.startBeat,
    durationBeats: note.durationBeats ?? 0.125,
    velocity: note.velocity ?? 76,
    confidence: note.confidence,
    hand: "right",
    source: note.source ?? "arrangement",
    trackId: "track-right",
    trackName: "Right hand",
    trackRole: "melody",
  }));
  const left = (arrangement.leftHand ?? []).map((note) => ({
    id: note.id ?? `note-${note.pitch}-${note.startBeat}`,
    pitch: note.pitch,
    startBeat: note.startBeat,
    durationBeats: note.durationBeats ?? 0.125,
    velocity: note.velocity ?? 76,
    confidence: note.confidence,
    hand: "left",
    source: note.source ?? "arrangement",
    trackId: "track-left",
    trackName: "Left hand",
    trackRole: "bass",
  }));
  return [
    { id: "track-right", name: "Right hand", role: "melody", notes: right },
    { id: "track-left", name: "Left hand", role: "bass", notes: left },
  ];
}
