/**
 * Recently opened songs (UX pass, 2026-12).
 *
 * Every visit used to start on an empty roll: a project only existed as a
 * downloaded file.  The last songs the user opened are kept in the browser
 * (IndexedDB, which can hold the MIDI bytes; memory when it is unavailable),
 * so the start screen can offer "Продолжить" and a short list to reopen.
 *
 * The store is an adapter over three async calls so tests run without a
 * browser.
 *
 * @module recent-store
 */

export const MAX_RECENT = 12;
const DB_NAME = "piano-trainer";
const STORE = "recent";

/**
 * @typedef {object} RecentEntry
 * @property {string} id
 * @property {'midi'|'example'|'audio'|'arrangement'|'project'} kind
 * @property {string} title
 * @property {string} openedAt ISO time
 * @property {ArrayBuffer|string|object|null} payload what reopens it
 * @property {{percent?: number, mastered?: number, total?: number,
 *             lastAccuracy?: number, fragmentId?: string, fragmentName?: string}} [progress]
 */

/**
 * @typedef {object} RecentAdapter
 * @property {() => Promise<RecentEntry[]>} getAll
 * @property {(entry: RecentEntry) => Promise<void>} put
 * @property {(id: string) => Promise<void>} remove
 */

/** @returns {RecentAdapter} */
export function memoryAdapter() {
  const map = new Map();
  return {
    getAll: async () => [...map.values()].map((entry) => ({ ...entry })),
    put: async (entry) => { map.set(entry.id, { ...entry }); },
    remove: async (id) => { map.delete(id); },
  };
}

/**
 * IndexedDB when the browser offers it, memory otherwise (private mode,
 * blocked storage, tests).
 * @returns {RecentAdapter}
 */
export function browserAdapter() {
  const idb = globalThis.indexedDB;
  if (!idb) {
    return memoryAdapter();
  }
  const fallback = memoryAdapter();
  /** @type {Promise<IDBDatabase|null>} */
  const opened = new Promise((resolve) => {
    try {
      const request = idb.open(DB_NAME, 1);
      request.onupgradeneeded = () => {
        request.result.createObjectStore(STORE, { keyPath: "id" });
      };
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => resolve(null);
      request.onblocked = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
  function run(mode, operate) {
    return opened.then((db) => {
      if (!db) {
        return null;
      }
      return new Promise((resolve) => {
        try {
          const tx = db.transaction(STORE, mode);
          const request = operate(tx.objectStore(STORE));
          tx.oncomplete = () => resolve(request?.result ?? true);
          tx.onerror = () => resolve(null);
          tx.onabort = () => resolve(null);
        } catch {
          resolve(null);
        }
      });
    });
  }
  return {
    getAll: async () => {
      const rows = await run("readonly", (store) => store.getAll());
      return Array.isArray(rows) ? rows : fallback.getAll();
    },
    put: async (entry) => {
      const done = await run("readwrite", (store) => store.put(entry));
      if (done === null) {
        await fallback.put(entry);
      }
    },
    remove: async (id) => {
      const done = await run("readwrite", (store) => store.delete(id));
      if (done === null) {
        await fallback.remove(id);
      }
    },
  };
}

/**
 * @param {RecentAdapter} [adapter]
 * @param {{now?: () => Date, canPrune?: (id:string) => Promise<boolean>, visible?: (id:string) => boolean}} [options]
 */
export function createRecentStore(adapter = browserAdapter(), { now = () => new Date(), canPrune = null, visible = (id) => true } = {}) {
  async function list() {
    const rows = await adapter.getAll();
    return rows
      .filter((row) => row && typeof row.id === "string" && visible(row.id))
      .sort((a, b) => String(b.openedAt).localeCompare(String(a.openedAt)));
  }

  async function prune() {
    const rows = await list();
    for (const row of rows.slice(MAX_RECENT)) {
      if (!canPrune || await canPrune(row.id)) await adapter.remove(row.id);
    }
  }

  return {
    list,

    /** Songs opened without signing in, wherever the list looks now. */
    async guests() {
      return (await adapter.getAll()).filter((row) => typeof row?.id === "string" && !row.id.startsWith("profile:"));
    },

    /**
     * Remember that a song was opened (keeps its earlier progress summary).
     * @param {Omit<RecentEntry, 'openedAt'|'progress'>} entry
     */
    async remember(entry) {
      const existing = (await adapter.getAll()).find((row) => row.id === entry.id);
      await adapter.put({
        ...entry,
        openedAt: now().toISOString(),
        progress: existing?.progress ?? {},
      });
      await prune();
    },

    /** @param {string} id @param {RecentEntry['progress']} progress */
    async updateProgress(id, progress) {
      const existing = (await adapter.getAll()).find((row) => row.id === id);
      if (!existing) {
        return;
      }
      await adapter.put({ ...existing, progress: { ...existing.progress, ...progress } });
    },

    /** @param {string} id */
    async forget(id) {
      await adapter.remove(id);
    },
  };
}

/**
 * A stable id for a file's bytes: kind, size and a cheap FNV-1a hash.
 * @param {string} kind
 * @param {ArrayBuffer|Uint8Array|string} data
 */
export function recentId(kind, data) {
  let bytes;
  if (typeof data === "string") {
    bytes = new TextEncoder().encode(data);
  } else if (data instanceof Uint8Array) {
    bytes = data;
  } else {
    bytes = new Uint8Array(data);
  }
  let hash = 0x811c9dc5;
  for (let index = 0; index < bytes.length; index += 1) {
    hash ^= bytes[index];
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  return `${kind}:${bytes.length}:${hash.toString(16)}`;
}

/**
 * "сегодня", "вчера", "3 дня назад", "12.11.2026".
 * @param {string} iso
 * @param {Date} [now]
 */
export function relativeDay(iso, now = new Date()) {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) {
    return "";
  }
  const startOf = (d) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
  const days = Math.round((startOf(now) - startOf(date)) / 86400000);
  if (days <= 0) return "сегодня";
  if (days === 1) return "вчера";
  if (days < 5) return `${days} дня назад`;
  if (days < 7) return `${days} дней назад`;
  return date.toLocaleDateString("ru-RU");
}
