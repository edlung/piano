import assert from "node:assert/strict";
import { createRecentStore, memoryAdapter, recentId, relativeDay } from "../apps/web/src/recent-store.js";

let clock = new Date(2026, 11, 10, 10, 0, 0);
const tick = () => { clock = new Date(clock.getTime() + 1000); return clock; };
const shelf = memoryAdapter();
const contents = memoryAdapter();
const store = createRecentStore(shelf, { now: tick, contents });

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

for (let index = 0; index < 60; index += 1) {
  await store.remember({ id: `midi:x${index}`, kind: "midi", title: `Песня ${index}`, payload: new Uint8Array([index]).buffer });
}
rows = await store.list();
assert.equal(rows.length, 62, "no piece is dropped, however many there are");
assert.ok(rows.every((row) => !("payload" in row)), "the list stays light: the notes lie apart");
assert.deepEqual(new Uint8Array((await store.read("midi:x7")).payload), new Uint8Array([7]));
assert.equal(await store.read("missing"), null);

// A removed piece comes back as it was, in the same place.
await store.updateProgress("midi:x7", { mastered: 2, total: 5 });
const before = await store.list();
const removed = await store.forget("midi:x7");
assert.equal((await store.list()).length, 61);
assert.equal(await contents.get("midi:x7"), null, "its notes go with it");
await store.restore(removed);
assert.deepEqual(await store.list(), before);
assert.deepEqual(new Uint8Array((await store.read("midi:x7")).payload), new Uint8Array([7]));

// Pieces of version 2.8 carry their notes in the list itself.
await shelf.put({ id: "midi:old", kind: "midi", title: "Старая", openedAt: "2026-01-01", payload: new Uint8Array([9]).buffer });
assert.deepEqual(new Uint8Array((await store.read("midi:old")).payload), new Uint8Array([9]));
await store.remember(await store.read("midi:old"));
assert.ok(!("payload" in await shelf.get("midi:old")), "and are moved when opened");
assert.deepEqual(new Uint8Array((await store.read("midi:old")).payload), new Uint8Array([9]));

// An opening and its progress, asked for at once, both arrive.
await Promise.all([
  store.remember({ id: "midi:x9", kind: "midi", title: "Песня 9", payload: null }),
  store.updateProgress("midi:x9", { mastered: 1, total: 3 }),
]);
assert.equal((await store.list()).find((row) => row.id === "midi:x9").progress.mastered, 1);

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
