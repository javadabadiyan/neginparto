const DB_NAME = 'npn_client_cache_v1';
const DB_VERSION = 1;
const STORE_NAME = 'snapshots';

export interface CachedSnapshot {
  userId: string;
  syncVersion: string;
  savedAt: number;
  hasFullDocs?: boolean;
  hasFullPayroll?: boolean;
  bundle: any;
}

function openCacheDb(): Promise<IDBDatabase | null> {
  return new Promise((resolve) => {
    try {
      if (typeof indexedDB === 'undefined') {
        resolve(null);
        return;
      }
      const req = indexedDB.open(DB_NAME, DB_VERSION);
      req.onupgradeneeded = () => {
        try {
          const db = req.result;
          if (!db.objectStoreNames.contains(STORE_NAME)) {
            db.createObjectStore(STORE_NAME, { keyPath: 'userId' });
          }
        } catch {
          // ignore upgrade error
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
      req.onblocked = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

export async function getCachedSnapshot(userId: string): Promise<CachedSnapshot | null> {
  if (!userId) return null;
  const db = await openCacheDb();
  if (!db) return null;
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const store = tx.objectStore(STORE_NAME);
      const req = store.get(userId);
      req.onsuccess = () => {
        const res = req.result as CachedSnapshot | undefined;
        resolve(res && res.bundle ? res : null);
      };
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    } finally {
      try {
        db.close();
      } catch {
        // ignore
      }
    }
  });
}

export async function saveCachedSnapshot(snapshot: CachedSnapshot): Promise<void> {
  if (!snapshot?.userId || !snapshot?.bundle) return;
  const db = await openCacheDb();
  if (!db) return;
  await new Promise<void>((resolve) => {
    try {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      const store = tx.objectStore(STORE_NAME);
      store.put({
        userId: snapshot.userId,
        syncVersion: String(snapshot.syncVersion || ''),
        savedAt: snapshot.savedAt || Date.now(),
        hasFullDocs: Boolean(snapshot.hasFullDocs),
        hasFullPayroll: Boolean(snapshot.hasFullPayroll),
        bundle: snapshot.bundle,
      });
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
      tx.onabort = () => resolve();
    } catch {
      resolve();
    } finally {
      try {
        db.close();
      } catch {
        // ignore
      }
    }
  });
}

export async function clearCachedSnapshot(userId?: string): Promise<void> {
  const db = await openCacheDb();
  if (!db) return;
  await new Promise<void>((resolve) => {
    try {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      const store = tx.objectStore(STORE_NAME);
      if (userId) {
        store.delete(userId);
      } else {
        store.clear();
      }
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
      tx.onabort = () => resolve();
    } catch {
      resolve();
    } finally {
      try {
        db.close();
      } catch {
        // ignore
      }
    }
  });
}
