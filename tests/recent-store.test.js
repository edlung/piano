import assert from "node:assert/strict";
import { createRecentStore, MAX_RECENT, memoryAdapter, recentId, relativeDay } from "../apps/web/src/recent-store.js";

let clock = new Date(2026, 11, 10, 10, 0, 0);
const tick = () => { clock = new Date(clock.getTime() + 1000); return clock; };
const store = createRecentStore(memoryAdapter(), { now: tick });

await store.remember({ id: "midi:1", kind: "midi", title: "Первая", payload: new ArrayBuffer(4) });
await store.remember({ id: "example:ode", kind: "example", title: "Ода", payload: "ode" });
let rows = await store.list();
assert.deepEqual(rows.map((row) => row.title), ["Ода", "Первая"], "newest first");

await store.updateProgress("midi:1", { percent: 50, lastAccuracy: 80 });
await store.remember({ id: "midi:1", kind: "midi", title: "Первая", payload: new ArrayBuffer(4) });
rows = await store.list();
assert.equal(rows[0].id, "midi:1", "reopening moves it to the top");
assert.equal(rows[0].progress.percent, 50, "reopening keeps its progress");
await store.updateProgress("missing", { percent: 1 });

for (let index = 0; index < MAX_RECENT + 3; index += 1) {
  await store.remember({ id: `midi:x${index}`, kind: "midi", title: `Песня ${index}`, payload: null });
}
rows = await store.list();
assert.equal(rows.length, MAX_RECENT, "the list is capped");
await store.forget(rows[0].id);
assert.equal((await store.list()).length, MAX_RECENT - 1);

// Ids are stable per content.
assert.equal(recentId("midi", new Uint8Array([1, 2, 3])), recentId("midi", new Uint8Array([1, 2, 3]).buffer));
assert.notEqual(recentId("midi", new Uint8Array([1, 2, 3])), recentId("midi", new Uint8Array([1, 2, 4])));
assert.ok(recentId("project", "{}").startsWith("project:2:"));

const now = new Date(2026, 11, 10, 18);
assert.equal(relativeDay(new Date(2026, 11, 10, 1).toISOString(), now), "сегодня");
assert.equal(relativeDay(new Date(2026, 11, 9, 23).toISOString(), now), "вчера");
assert.equal(relativeDay(new Date(2026, 11, 7).toISOString(), now), "3 дня назад");
assert.equal(relativeDay(new Date(2026, 11, 4).toISOString(), now), "6 дней назад");
assert.equal(relativeDay("garbage", now), "");

console.log("Recent store tests passed.");
