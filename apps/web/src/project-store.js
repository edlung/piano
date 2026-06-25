/** Client for the project persistence API (POST/GET/DELETE /api/projects). */

import { authFetch, authFetchJson } from "./auth-client.js";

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

export async function loadProject(projectId) {
  return authFetchJson(`/api/projects/${encodeURIComponent(projectId)}`);
}

export async function deleteProject(projectId) {
  return authFetchJson(`/api/projects/${encodeURIComponent(projectId)}`, {
    method: "DELETE",
  });
}

/**
 * Build a saveable project snapshot from the current app state.
 */
export function buildProjectSnapshot(state) {
  return {
    version: 2,
    savedAt: new Date().toISOString(),
    song: state.song
      ? {
          title: state.song.title,
          sourceType: state.song.sourceType,
          format: state.song.format,
          ticksPerBeat: state.song.ticksPerBeat,
          durationBeats: state.song.durationBeats,
          timeSignature: state.song.timeSignature,
          tempoEvents: state.song.tempoEvents,
        }
      : null,
    arrangement: state.arrangement,
    harmony: state.harmony,
    progress: state.progress,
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
 */
export function restoreProjectState(project) {
  return {
    song: project.song,
    arrangement: project.arrangement,
    harmony: project.harmony,
    progress: project.progress || { version: 1, chunks: {} },
    audioJob: project.audioJob,
  };
}
