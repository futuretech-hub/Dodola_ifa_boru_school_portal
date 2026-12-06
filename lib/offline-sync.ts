export type OfflineAttendanceMutation = {
  id: string;
  kind: "attendance";
  createdAt: string;
  payload: {
    teacherId: string;
    gradeSectionId: string;
    attendanceDate: string;
    title: string;
    records: Array<{ studentId: string; status: string; note: string | null }>;
  };
};

const DB_NAME = "dodola-ifa-boru-offline";
const STORE_NAME = "mutations";
const DB_VERSION = 1;

function isBrowser() {
  return typeof window !== "undefined" && "indexedDB" in window;
}

function openDatabase(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = window.indexedDB.open(DB_NAME, DB_VERSION);
    request.onupgradeneeded = () => {
      if (!request.result.objectStoreNames.contains(STORE_NAME)) request.result.createObjectStore(STORE_NAME, { keyPath: "id" });
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error("Could not open offline storage."));
  });
}

async function readMutations(): Promise<OfflineAttendanceMutation[]> {
  if (!isBrowser()) return [];
  const database = await openDatabase();
  return new Promise((resolve, reject) => {
    const request = database.transaction(STORE_NAME, "readonly").objectStore(STORE_NAME).getAll();
    request.onsuccess = () => resolve((request.result as OfflineAttendanceMutation[]).sort((a, b) => a.createdAt.localeCompare(b.createdAt)));
    request.onerror = () => reject(request.error ?? new Error("Could not read offline changes."));
  });
}

export async function queueOfflineAttendance(payload: OfflineAttendanceMutation["payload"]) {
  if (!isBrowser()) return;
  const database = await openDatabase();
  const mutation: OfflineAttendanceMutation = { id: crypto.randomUUID(), kind: "attendance", createdAt: new Date().toISOString(), payload };
  await new Promise<void>((resolve, reject) => {
    const request = database.transaction(STORE_NAME, "readwrite").objectStore(STORE_NAME).put(mutation);
    request.onsuccess = () => resolve();
    request.onerror = () => reject(request.error ?? new Error("Could not queue offline attendance."));
  });
  window.dispatchEvent(new CustomEvent("dodola-offline-queue-changed"));
}

export async function getOfflineMutationCount() {
  try { return (await readMutations()).length; } catch { return 0; }
}

export async function flushOfflineMutations(sync: (mutation: OfflineAttendanceMutation) => Promise<void>) {
  if (!isBrowser() || !navigator.onLine) return 0;
  const mutations = await readMutations();
  let flushed = 0;
  for (const mutation of mutations) {
    try {
      await sync(mutation);
      const database = await openDatabase();
      await new Promise<void>((resolve, reject) => {
        const request = database.transaction(STORE_NAME, "readwrite").objectStore(STORE_NAME).delete(mutation.id);
        request.onsuccess = () => resolve();
        request.onerror = () => reject(request.error ?? new Error("Could not remove synced change."));
      });
      flushed += 1;
    } catch {
      break;
    }
  }
  if (flushed) window.dispatchEvent(new CustomEvent("dodola-offline-queue-changed"));
  return flushed;
}

export function registerOfflineSyncEvents(onSync: () => void) {
  if (!isBrowser()) return () => undefined;
  const handleOnline = () => onSync();
  const handleQueueChange = () => onSync();
  window.addEventListener("online", handleOnline);
  window.addEventListener("dodola-offline-sync", handleOnline);
  window.addEventListener("dodola-offline-queue-changed", handleQueueChange);
  return () => {
    window.removeEventListener("online", handleOnline);
    window.removeEventListener("dodola-offline-sync", handleOnline);
    window.removeEventListener("dodola-offline-queue-changed", handleQueueChange);
  };
}
