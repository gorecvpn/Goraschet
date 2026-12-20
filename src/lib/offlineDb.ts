"use client";

import type { OfflineQueueItem, OfflineSnapshot } from "./offlineSyncPure";

const DB_NAME = "goraschet-offline-v1";
const DB_VERSION = 1;
const STORE_SNAPSHOT = "snapshot";
const STORE_QUEUE = "queue";
const SNAPSHOT_KEY = "current";
export const OFFLINE_QUEUE_EVENT = "goraschet:offline-queue-changed";
export const OFFLINE_LAST_SYNC_STORAGE_KEY = "goraschet_offline_last_sync_ts";
export const OFFLINE_LAST_ORG_STORAGE_KEY = "goraschet_offline_last_org_id";

function hasIndexedDB(): boolean {
  return typeof window !== "undefined" && typeof indexedDB !== "undefined";
}

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (!hasIndexedDB()) {
      reject(new Error("IndexedDB недоступна"));
      return;
    }
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_SNAPSHOT)) {
        db.createObjectStore(STORE_SNAPSHOT);
      }
      if (!db.objectStoreNames.contains(STORE_QUEUE)) {
        db.createObjectStore(STORE_QUEUE, { keyPath: "opId" });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error ?? new Error("Ошибка открытия IndexedDB"));
  });
}

export function notifyOfflineQueueChanged(): void {
  if (typeof window !== "undefined") {
    window.dispatchEvent(new CustomEvent(OFFLINE_QUEUE_EVENT));
  }
}

export async function saveOfflineSnapshot(snapshot: OfflineSnapshot): Promise<void> {
  if (!hasIndexedDB()) return;
  const db = await openDb();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(STORE_SNAPSHOT, "readwrite");
    tx.objectStore(STORE_SNAPSHOT).put(snapshot, SNAPSHOT_KEY);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
  db.close();
  try {
    localStorage.setItem(OFFLINE_LAST_SYNC_STORAGE_KEY, String(Date.now()));
    localStorage.setItem(OFFLINE_LAST_ORG_STORAGE_KEY, snapshot.orgId);
  } catch {
    // ignore storage quota errors
  }
}

export async function loadOfflineSnapshot(): Promise<OfflineSnapshot | null> {
  if (!hasIndexedDB()) return null;
  const db = await openDb();
  const data = await new Promise<OfflineSnapshot | null>((resolve, reject) => {
    const tx = db.transaction(STORE_SNAPSHOT, "readonly");
    const req = tx.objectStore(STORE_SNAPSHOT).get(SNAPSHOT_KEY);
    req.onsuccess = () => resolve((req.result as OfflineSnapshot | undefined) ?? null);
    req.onerror = () => reject(req.error);
  });
  db.close();
  return data;
}

export async function enqueueOfflinePayment(op: OfflineQueueItem): Promise<void> {
  if (!hasIndexedDB()) throw new Error("Локальное хранилище недоступно в этом браузере");
  const db = await openDb();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(STORE_QUEUE, "readwrite");
    tx.objectStore(STORE_QUEUE).put(op);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
  db.close();
  notifyOfflineQueueChanged();
}

export async function listOfflineQueue(): Promise<OfflineQueueItem[]> {
  if (!hasIndexedDB()) return [];
  const db = await openDb();
  const items = await new Promise<OfflineQueueItem[]>((resolve, reject) => {
    const tx = db.transaction(STORE_QUEUE, "readonly");
    const req = tx.objectStore(STORE_QUEUE).getAll();
    req.onsuccess = () => resolve((req.result as OfflineQueueItem[]) ?? []);
    req.onerror = () => reject(req.error);
  });
  db.close();
  return items.sort((a, b) => a.createdAt.localeCompare(b.createdAt));
}

export async function removeOfflineOps(opIds: string[]): Promise<void> {
  if (!hasIndexedDB() || opIds.length === 0) return;
  const db = await openDb();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(STORE_QUEUE, "readwrite");
    const store = tx.objectStore(STORE_QUEUE);
    for (const id of opIds) store.delete(id);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
  db.close();
  notifyOfflineQueueChanged();
}

export async function markOfflineOpError(opId: string, error: string): Promise<void> {
  if (!hasIndexedDB()) return;
  const db = await openDb();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(STORE_QUEUE, "readwrite");
    const store = tx.objectStore(STORE_QUEUE);
    const getReq = store.get(opId);
    getReq.onsuccess = () => {
      const existing = getReq.result as OfflineQueueItem | undefined;
      if (existing) {
        store.put({ ...existing, status: "error", error });
      }
    };
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
  db.close();
  notifyOfflineQueueChanged();
}

export async function resetOfflineOpToPending(opId: string): Promise<void> {
  if (!hasIndexedDB()) return;
  const db = await openDb();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(STORE_QUEUE, "readwrite");
    const store = tx.objectStore(STORE_QUEUE);
    const getReq = store.get(opId);
    getReq.onsuccess = () => {
      const existing = getReq.result as OfflineQueueItem | undefined;
      if (existing) {
        store.put({ ...existing, status: "pending", error: undefined });
      }
    };
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
  db.close();
  notifyOfflineQueueChanged();
}

export async function clearOfflineData(): Promise<void> {
  try {
    localStorage.removeItem(OFFLINE_LAST_SYNC_STORAGE_KEY);
    localStorage.removeItem(OFFLINE_LAST_ORG_STORAGE_KEY);
  } catch {
    // ignore
  }
  if (!hasIndexedDB()) return;
  const db = await openDb();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction([STORE_SNAPSHOT, STORE_QUEUE], "readwrite");
    tx.objectStore(STORE_SNAPSHOT).clear();
    tx.objectStore(STORE_QUEUE).clear();
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
  db.close();
  notifyOfflineQueueChanged();
}
