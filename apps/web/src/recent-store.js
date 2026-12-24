/**
 * Recently opened songs (UX pass, 2026-12).
 *
 * Every visit used to start on an empty roll: a project only existed as a
 * downloaded file.  The last songs the user opened are kept in the browser
 * (IndexedDB, which can hold the MIDI bytes; memory when it is unavailable),
 * so the start screen can offer "Продолжить" and a list to reopen.
 *
 * The store is an adapter over a few async calls so tests run without a
 * browser.
 *
 * @module recent-store
 */

const DB_NAME = "piano-trainer";
const CONTENTS_DB_NAME = "piano-trainer-pieces";
const STORE = "recent";

/**
 * @typedef {object} RecentEntry
 * @property {string} id
 * @property {'midi'|'example'|'audio'|'arrangement'|'project'} kind
 * @property {string} title
 * @property {string} openedAt ISO time
 * @property {ArrayBuffer|string|object|null} [payload] what reopens it
 * @property {{percent?: number, mastered?: number, total?: number,
 *             lastAccuracy?: number, fragmentId?: string, fragmentName?: string}} [progress]
 */

/**
 * @typedef {object} RecentAdapter
 * @property {() => Promise<any[]>} getAll
 * @property {(id: string) => Promise<any>} get
 * @property {(entry: any) => Promise<void>} put
 * @property {(id: string) => Promise<void>} remove
 */

/** @returns {RecentAdapter} */
export function memoryAdapter() {
  const map = new Map();
  return {
    getAll: async () => [...map.values()].map((entry) => ({ ...entry })),
    get: async (id) => (map.has(id) ? { ...map.get(id) } : null),
    put: async (entry) => { map.set(entry.id, { ...entry }); },
    remove: async (id) => { map.delete(id); },
  };
}

/**
 * IndexedDB when the browser offers it, memory otherwise (private mode,
 * blocked storage, tests).
 * @param {string} [name] database
 * @returns {RecentAdapter}
 */
export function browserAdapter(name = DB_NAME) {
  const idb = globalThis.indexedDB;
  if (!idb) {
    return memoryAdapter();
  }
  const fallback = memoryAdapter();
  /** @type {Promise<IDBDatabase|null>} */
  const opened = new Promise((resolve) => {
    try {
      const request = idb.open(name, 1);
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
    get: async (id) => {
      const row = await run("readonly", (store) => store.get(id));
      return row && typeof row === "object" ? row : fallback.get(id);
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

/** The part of the browser's storage that holds the notes themselves. */
export function browserContents() {
  return browserAdapter(CONTENTS_DB_NAME);
}

/**
 * Every opened piece stays until the user removes it.  The list is read often
 * and holds a line per piece; what reopens a piece (a recording has a megabyte
 * of notes) lies apart and is read only with the piece itself.
 *
 * @param {RecentAdapter} [adapter] the list
 * @param {{now?: () => Date, contents?: RecentAdapter, visible?: (id:string) => boolean}} [options]
 */
export function createRecentStore(adapter = browserAdapter(), { now = () => new Date(), contents = memoryAdapter(), visible = (id) => true } = {}) {
  // Changes read a row and write it back: one at a time, or two of the same
  // moment would overwrite each other.
  let last = Promise.resolve();
  /** @template T @param {() => Promise<T>} job @returns {Promise<T>} */
  function inTurn(job) {
    const result = last.then(job);
    last = result.then(() => {}, () => {});
    return result;
  }

  async function list() {
    const rows = await adapter.getAll();
    return rows
      .filter((row) => row && typeof row.id === "string" && visible(row.id))
      .sort((a, b) => String(b.openedAt).localeCompare(String(a.openedAt)));
  }

  /** Pieces saved before the contents moved out still carry them in the list. */
  async function read(id) {
    const [row, content] = await Promise.all([adapter.get(id), contents.get(id)]);
    return row ? { ...row, payload: content?.payload ?? row.payload ?? null } : null;
  }

  /** @param {RecentEntry} entry */
  async function write({ payload, ...row }) {
    await contents.put({ id: row.id, payload: payload ?? null });
    await adapter.put(row);
  }

  return {
    list,

    /** One piece with what reopens it. @param {string} id @returns {Promise<RecentEntry|null>} */
    read: (id) => inTurn(() => read(id)),

    /** Songs opened without signing in, wherever the list looks now. */
    async guests() {
      return (await adapter.getAll()).filter((row) => typeof row?.id === "string" && !row.id.startsWith("profile:"));
    },

    /**
     * Remember that a song was opened (keeps its earlier progress summary).
     * @param {Omit<RecentEntry, 'openedAt'|'progress'>} entry
     */
    remember: (entry) => inTurn(async () => {
      const existing = await adapter.get(entry.id);
      await write({ ...entry, openedAt: now().toISOString(), progress: existing?.progress ?? {} });
    }),

    /** @param {string} id @param {RecentEntry['progress']} progress */
    updateProgress: (id, progress) => inTurn(async () => {
      const row = await adapter.get(id);
      if (row) {
        await adapter.put({ ...row, progress: { ...row.progress, ...progress } });
      }
    }),

    /** Take a piece off the list; what was removed can be put back. @param {string} id */
    forget: (id) => inTurn(async () => {
      const removed = await read(id);
      await adapter.remove(id);
      await contents.remove(id);
      return removed;
    }),

    /** Put a removed piece in its place, as it was. @param {RecentEntry} entry */
    restore: (entry) => inTurn(() => write(entry)),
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
