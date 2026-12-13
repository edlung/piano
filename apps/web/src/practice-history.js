/**
 * Practice history across songs and days (UX pass, 2026-12).
 *
 * Per-fragment progress (progress-store.js) answers "how am I doing on this
 * song?".  This log answers "am I practising?": one small entry per finished
 * attempt, kept for a few months, summarised into days and a streak for the
 * "Мой прогресс" block. Only an explicit personal backup carries this log.
 *
 * @module practice-history
 */

import {getStoredUser,isAuthenticated} from "./auth-client.js";

export const HISTORY_KEY = "piano-trainer:history:v1";
const MAX_ENTRIES = 600;

const byProfile=new Map();
const guestDocuments=new Set();
export function currentGuest(id) {return guestDocuments.has(id);}


export function diaryKey() {
  try {
    if(typeof localStorage==="undefined") return HISTORY_KEY;
    if(isAuthenticated()) return HISTORY_KEY+":"+String(getStoredUser()?.user_id??"unknown");
  } catch {return HISTORY_KEY+":blocked";}
  return HISTORY_KEY;
}
function buffer() {
  const key=diaryKey();
  if(!byProfile.has(key)) byProfile.set(key,new WeakMap());
  return byProfile.get(key);
}

export function guestHistory(storage) {
  try {
    const rows=JSON.parse(storage.getItem(HISTORY_KEY)??"[]");
    return Array.isArray(rows)?rows.filter(isEntry):[];
  } catch {return [];}
}

export function hasPendingHistory(storage) {
  return buffer().has(storage);
}

export function retryHistory(storage) {
  if (buffer().has(storage)) saveHistory(storage, loadHistory(storage));
}

/**
 * @typedef {object} HistoryEntry
 * @property {string} [attemptId]
 * @property {number} [dayGoal]
 * @property {string} [block]
 * @property {string} [session]
 * @property {string} at ISO time
 * @property {string} title song title
 * @property {number} accuracy percent
 * @property {number} tempo percent
 * @property {string} [fragment]
 * @property {string} [documentId]
 * @property {string} [localRecent]
 * @property {any} [insight]
 * @property {boolean} [partial]
 * @property {number} [seconds] how long the attempt took
 */

/** @param {Storage|null|undefined} storage @returns {HistoryEntry[]} */
export function loadHistory(storage) {
  const buffered = buffer().get(storage);
  try {
    const raw = storage?.getItem(diaryKey());
    const parsed = raw ? JSON.parse(raw) : [];
    const entries = Array.isArray(parsed) ? parsed.filter(isEntry) : [];
    return buffered ? combine(entries, buffered) : entries;
  } catch {
    return buffered ?? [];
  }
}

/** @param {Storage|null|undefined} storage @param {HistoryEntry[]} entries */
export function saveHistory(storage, entries) {
  try {
    storage?.setItem(diaryKey(), JSON.stringify(entries.slice(-MAX_ENTRIES)));
    if (storage) buffer().delete(storage);
  } catch {
    if (storage) buffer().set(storage, entries.slice(-MAX_ENTRIES));
  }
}

/**
 * Append one attempt and return the new log.
 * @param {Storage|null|undefined} storage
 * @param {Omit<HistoryEntry, 'at'> & {at?: string}} entry
 */
export function recordSession(storage, entry) {
  if(entry.documentId && diaryKey()===HISTORY_KEY) guestDocuments.add(entry.documentId);
  const next = [...loadHistory(storage), { ...entry, attemptId:entry.attemptId??(entry.at?undefined:globalThis.crypto?.randomUUID?.()), at: entry.at ?? new Date().toISOString() }];
  saveHistory(storage, next);
  return next.slice(-MAX_ENTRIES);
}

/**
 * Merge a log carried by a project file into the local one (no duplicates).
 * @param {Storage|null|undefined} storage
 * @param {unknown} incoming
 */
export function mergeHistory(storage, incoming) {
  if (!Array.isArray(incoming)) {
    return loadHistory(storage);
  }
  const merged = combine(loadHistory(storage), incoming);
  saveHistory(storage, merged);
  return merged;
}

function combine(local, incoming) {
  const seen = new Set(local.map(entryKey));
  const merged = [...local];
  for (const entry of incoming) {
    if (isEntry(entry) && !seen.has(entryKey(entry))) {
      merged.push(entry);
      seen.add(entryKey(entry));
    }
  }
  merged.sort((a, b) => a.at.localeCompare(b.at));
  return merged.slice(-MAX_ENTRIES);
}

/** Local calendar day "YYYY-MM-DD" of a Date. @param {Date} date */
export function dayKey(date) {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, "0");
  const d = String(date.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

/**
 * The last `days` calendar days, oldest first, with the attempts and the
 * average accuracy of each.
 * @param {HistoryEntry[]} entries
 * @param {{days?: number, now?: Date}} [options]
 * @returns {Array<{day: string, attempts: number, averageAccuracy: number|null}>}
 */
export function dailySummary(entries, { days = 14, now = new Date() } = {}) {
  const byDay = new Map();
  for (const entry of entries) {
    const key = dayKey(new Date(entry.at));
    const bucket = byDay.get(key) ?? { attempts: 0, total: 0, graded: 0 };
    bucket.attempts += 1;
    if (!entry.partial && entry.accuracy != null && Number.isFinite(Number(entry.accuracy))) {
      bucket.graded++;
      bucket.total += Number(entry.accuracy);
    }
    byDay.set(key, bucket);
  }
  const result = [];
  for (let offset = days - 1; offset >= 0; offset -= 1) {
    const date = new Date(now.getFullYear(), now.getMonth(), now.getDate() - offset);
    const key = dayKey(date);
    const bucket = byDay.get(key);
    result.push({
      day: key,
      attempts: bucket?.attempts ?? 0,
      averageAccuracy: bucket?.graded ? Math.round(bucket.total / bucket.graded) : null,
    });
  }
  return result;
}

/**
 * Consecutive days with practice, ending today (or yesterday — a streak is
 * not broken until a whole day passes without practice).
 * @param {HistoryEntry[]} entries
 * @param {Date} [now]
 */
export function streakDays(entries, now = new Date()) {
  const days = new Set(entries.map((entry) => dayKey(new Date(entry.at))));
  let offset = days.has(dayKey(now)) ? 0 : 1;
  let streak = 0;
  for (;;) {
    const date = new Date(now.getFullYear(), now.getMonth(), now.getDate() - offset);
    if (!days.has(dayKey(date))) {
      return streak;
    }
    streak += 1;
    offset += 1;
  }
}

/** @param {HistoryEntry[]} entries @param {Date} [now] */
export function todaySummary(entries, now = new Date()) {
  const today = dayKey(now);
  const list = entries.filter((entry) => dayKey(new Date(entry.at)) === today);
  return {
    attempts: list.length,
    minutes: Math.round(list.reduce((sum, entry) => sum + (Number(entry.seconds) || 0), 0) / 60),
  };
}

function isEntry(entry) {
  return Boolean(entry) && typeof entry === "object" && typeof entry.at === "string" &&
    Number.isFinite(Date.parse(entry.at)) && (entry.accuracy == null ?
      Number.isFinite(entry.seconds) && entry.seconds >= 0 : Number.isFinite(Number(entry.accuracy)));
}

export function entryKey(entry) {
  if(typeof entry.attemptId==="string" && entry.attemptId) return JSON.stringify([entry.attemptId,entry.at]);
  return JSON.stringify([entry.documentId??"",entry.at,entry.title,entry.accuracy]);

}
