import {
  clearDenzelOfflineQueue as clearLegacyQueue,
  loadDenzelOfflineQueue as loadLegacyQueue,
  removeDenzelOfflineCommand as removeLegacyQueueItem,
} from './storage';
import type { QueuedDenzelCommand } from './types';

const DB_NAME = 'gransheet-denzel-offline-v1';
const DB_VERSION = 1;
const STORE_NAME = 'commands';
const MAX_OFFLINE_ITEMS = 25;

let dbPromise: Promise<IDBDatabase | null> | null = null;
let migratedLegacy = false;

function openOfflineDb(): Promise<IDBDatabase | null> {
  if (typeof window === 'undefined' || !('indexedDB' in window)) {
    return Promise.resolve(null);
  }
  if (dbPromise) return dbPromise;

  dbPromise = new Promise<IDBDatabase | null>((resolve) => {
    try {
      const req = window.indexedDB.open(DB_NAME, DB_VERSION);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(STORE_NAME)) {
          db.createObjectStore(STORE_NAME, { keyPath: 'id' });
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
      req.onblocked = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
  return dbPromise;
}

function readAllFromStore(db: IDBDatabase): Promise<QueuedDenzelCommand[]> {
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const store = tx.objectStore(STORE_NAME);
      const req = store.getAll();
      req.onsuccess = () => {
        const raw = Array.isArray(req.result) ? (req.result as QueuedDenzelCommand[]) : [];
        const sorted = raw
          .filter(
            (x) =>
              Boolean(
                x &&
                  typeof x.id === 'string' &&
                  (typeof x.text === 'string' || typeof x.audioBase64 === 'string')
              )
          )
          .sort((a, b) => a.createdAt.localeCompare(b.createdAt))
          .slice(-MAX_OFFLINE_ITEMS);
        resolve(sorted);
      };
      req.onerror = () => resolve([]);
    } catch {
      resolve([]);
    }
  });
}

function putItemInStore(db: IDBDatabase, item: QueuedDenzelCommand): Promise<boolean> {
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      tx.objectStore(STORE_NAME).put(item);
      tx.oncomplete = () => resolve(true);
      tx.onerror = () => resolve(false);
      tx.onabort = () => resolve(false);
    } catch {
      resolve(false);
    }
  });
}

function deleteItemInStore(db: IDBDatabase, id: string): Promise<void> {
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      tx.objectStore(STORE_NAME).delete(id);
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    } catch {
      resolve();
    }
  });
}

function clearStore(db: IDBDatabase): Promise<void> {
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      tx.objectStore(STORE_NAME).clear();
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    } catch {
      resolve();
    }
  });
}

async function migrateLegacyLocalStorageOnce(db: IDBDatabase): Promise<void> {
  if (migratedLegacy) return;
  migratedLegacy = true;
  const legacy = loadLegacyQueue();
  if (legacy.length === 0) return;
  for (const item of legacy) {
    await putItemInStore(db, item);
  }
  clearLegacyQueue();
}

export async function loadOfflineQueueDb(): Promise<QueuedDenzelCommand[]> {
  const db = await openOfflineDb();
  if (!db) {
    return loadLegacyQueue();
  }
  await migrateLegacyLocalStorageOnce(db);
  return readAllFromStore(db);
}

export async function enqueueOfflineCommandDb(cmd: {
  text?: string;
  audioBase64?: string;
  audioMimeType?: string;
}): Promise<QueuedDenzelCommand[]> {
  const label = cmd.text?.trim()
    ? cmd.text.trim().slice(0, 60)
    : `Voice clip (${new Date().toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })})`;

  const item: QueuedDenzelCommand = {
    id: `oq-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    createdAt: new Date().toISOString(),
    label,
    ...(cmd.text ? { text: cmd.text } : {}),
    ...(cmd.audioBase64 ? { audioBase64: cmd.audioBase64 } : {}),
    ...(cmd.audioMimeType ? { audioMimeType: cmd.audioMimeType } : {}),
  };

  const db = await openOfflineDb();
  if (!db) {
    return loadLegacyQueue().concat(item).slice(-10);
  }

  await migrateLegacyLocalStorageOnce(db);
  await putItemInStore(db, item);

  const all = await readAllFromStore(db);
  if (all.length > MAX_OFFLINE_ITEMS) {
    const excess = all.slice(0, all.length - MAX_OFFLINE_ITEMS);
    for (const old of excess) {
      await deleteItemInStore(db, old.id);
    }
    return all.slice(-MAX_OFFLINE_ITEMS);
  }
  return all;
}

export async function removeOfflineCommandDb(id: string): Promise<QueuedDenzelCommand[]> {
  const db = await openOfflineDb();
  if (!db) {
    return removeLegacyQueueItem(id);
  }
  await deleteItemInStore(db, id);
  return readAllFromStore(db);
}

export async function clearOfflineQueueDb(): Promise<void> {
  clearLegacyQueue();
  const db = await openOfflineDb();
  if (!db) return;
  await clearStore(db);
}
