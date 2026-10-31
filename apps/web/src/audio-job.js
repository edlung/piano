/**
 * Stage-list summary for `state.audioJob` — a job restored from a saved
 * project (project-store.js), the only remaining source of a non-null
 * audioJob now that the legacy manual "upload a job JSON" path is gone.
 */
export function audioJobStageSummary(job) {
  return (job.stages ?? []).map((stage) => ({
    id: stage.id,
    name: stage.name,
    status: stage.status,
  }));
}
