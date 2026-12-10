import assert from "node:assert/strict";
import {
  dailySummary,
  dayKey,
  HISTORY_KEY,
  loadHistory,
  mergeHistory,
  recordSession,
  streakDays,
  todaySummary,
} from "../apps/web/src/practice-history.js";

/** @returns {Storage} an in-memory stand-in for localStorage */
function memoryStorage() {
  /** @type {Map<string, string>} */
  const map = new Map();
  const storage = {
    getItem: (/** @type {string} */ key) => (map.has(key) ? map.get(key) ?? null : null),
    setItem: (/** @type {string} */ key, /** @type {unknown} */ value) => {
      map.set(key, String(value));
    },
    removeItem: (/** @type {string} */ key) => {
      map.delete(key);
    },
  };
  return /** @type {Storage} */ (/** @type {unknown} */ (storage));
}

const now = new Date(2026, 11, 10, 18, 0, 0);
const at = (daysAgo, hour = 12) => new Date(2026, 11, 10 - daysAgo, hour).toISOString();

const storage = memoryStorage();
assert.deepEqual(loadHistory(storage), []);
recordSession(storage, { at: at(0), title: "Ода", accuracy: 80, tempo: 70, seconds: 60 });
recordSession(storage, { at: at(0, 13), title: "Ода", accuracy: 90, tempo: 75, seconds: 120 });
recordSession(storage, { at: at(1), title: "Ода", accuracy: 60, tempo: 70 });
recordSession(storage, { at: at(2), title: "Гамма", accuracy: 100, tempo: 100 });
recordSession(storage, { at: at(5), title: "Гамма", accuracy: 50, tempo: 60 });
assert.equal(loadHistory(storage).length, 5);

const days = dailySummary(loadHistory(storage), { days: 7, now });
assert.equal(days.length, 7);
assert.equal(days.at(-1).day, dayKey(now));
assert.deepEqual(days.at(-1), { day: dayKey(now), attempts: 2, averageAccuracy: 85 });
assert.equal(days.at(-4).attempts, 0);
assert.equal(days.at(-4).averageAccuracy, null);

assert.equal(streakDays(loadHistory(storage), now), 3);
// A streak survives until a whole day passes without practice.
assert.equal(streakDays(loadHistory(storage), new Date(2026, 11, 11, 9)), 3);
assert.equal(streakDays(loadHistory(storage), new Date(2026, 11, 13, 9)), 0);

assert.deepEqual(todaySummary(loadHistory(storage), now), { attempts: 2, minutes: 3 });

// Merging a project's log adds only what is new.
const merged = mergeHistory(storage, [
  { at: at(0), title: "Ода", accuracy: 80, tempo: 70, seconds: 60 },
  { at: at(9), title: "Старое", accuracy: 70, tempo: 70 },
  { nonsense: true },
]);
assert.equal(merged.length, 6);
assert.equal(merged[0].title, "Старое", "sorted oldest first");
assert.deepEqual(mergeHistory(storage, "not a list").length, 6);

// Broken storage never throws.
const broken = /** @type {Storage} */ (/** @type {unknown} */ ({
  getItem: () => { throw new Error("blocked"); },
  setItem: () => { throw new Error("full"); },
}));
assert.deepEqual(loadHistory(broken), []);
recordSession(broken, { title: "x", accuracy: 1, tempo: 1 });
const garbage = memoryStorage();
garbage.setItem(HISTORY_KEY, "{not json");
assert.deepEqual(loadHistory(garbage), []);

console.log("Practice history tests passed.");
