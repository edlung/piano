import { authFetch } from "./auth-client.js";

export const LEGACY_POLL_INTERVAL_MS = 2000;
// Deadline per poll, covering response headers and body.
export const LEGACY_POLL_REQUEST_TIMEOUT_MS = 4000;
export const LEGACY_POLL_MAX_FAILURES = 30;
const FAILED_STATUSES = new Set(["failed", "cancelled", "interrupted"]);

/**
 * Poll a legacy ``/api/audio-jobs`` job until it ends.
 *
 * At most one request is in flight: the next poll is scheduled only after
 * the previous one settled, and every request is aborted at its deadline
 * (hung headers or body).  Exactly one terminal handler runs — onComplete,
 * onFailed, onGone (401/403/404) or onUnreachable (too many failures) —
 * unless the returned dispose function is called first, which aborts the
 * in-flight request and stops for good.
 */
export function pollLegacyAudioJob(jobId, handlers, deps = {}) {
  const request = deps.fetch ?? authFetch;
  const setTimer = deps.setTimeout ?? ((fn, ms) => setTimeout(fn, ms));
  const clearTimer = deps.clearTimeout ?? ((id) => clearTimeout(id));
  const url = `/api/audio-jobs/${encodeURIComponent(jobId)}`;
  let stopped = false;
  let timer = null;
  let controller = null;
  let failures = 0;

  function dispose() {
    if (stopped) {
      return;
    }
    stopped = true;
    clearTimer(timer);
    controller?.abort();
  }

  function finish(handler, value) {
    dispose();
    handler?.(value);
  }

  async function tick() {
    timer = null;
    const current = new AbortController();
    controller = current;
    const deadline = setTimer(() => current.abort(), LEGACY_POLL_REQUEST_TIMEOUT_MS);
    try {
      const response = await request(url, { signal: current.signal });
      if (stopped) {
        return;
      }
      if ([401, 403, 404].includes(response.status)) {
        finish(handlers.onGone);
        return;
      }
      const data = await response.json();
      if (stopped) {
        return;
      }
      if (!response.ok || !data.ok) {
        throw new Error(`HTTP ${response.status}`);
      }
      failures = 0;
      if (data.status === "complete" && data.job) {
        finish(handlers.onComplete, data);
        return;
      }
      if (FAILED_STATUSES.has(data.status)) {
        finish(handlers.onFailed, data);
        return;
      }
      handlers.onProgress?.(data);
    } catch {
      if (stopped) {
        return;
      }
      failures += 1;
      if (failures >= LEGACY_POLL_MAX_FAILURES) {
        finish(handlers.onUnreachable);
        return;
      }
    } finally {
      clearTimer(deadline);
      if (controller === current) {
        controller = null;
      }
    }
    if (!stopped) {
      timer = setTimer(tick, LEGACY_POLL_INTERVAL_MS);
    }
  }

  timer = setTimer(tick, LEGACY_POLL_INTERVAL_MS);
  return dispose;
}
