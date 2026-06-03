/** Client for the project persistence API (POST/GET/DELETE /api/projects). */

export async function listProjects() {
  const response = await fetch("/api/projects");
  if (!response.ok) {
    throw new Error(`Failed to list projects: HTTP ${response.status}`);
  }
  return response.json();
}

export async function saveProject(project) {
  const response = await fetch("/api/projects", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(project),
  });
  if (!response.ok) {
    const error = await response.json().catch(() => ({}));
    throw new Error(error.error || `HTTP ${response.status}`);
  }
  return response.json();
}

export async function loadProject(projectId) {
  const response = await fetch(`/api/projects/${encodeURIComponent(projectId)}`);
  if (!response.ok) {
    const error = await response.json().catch(() => ({}));
    throw new Error(error.error || `HTTP ${response.status}`);
  }
  return response.json();
}

export async function deleteProject(projectId) {
  const response = await fetch(`/api/projects/${encodeURIComponent(projectId)}`, {
    method: "DELETE",
  });
  if (!response.ok) {
    const error = await response.json().catch(() => ({}));
    throw new Error(error.error || `HTTP ${response.status}`);
  }
  return response.json();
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
