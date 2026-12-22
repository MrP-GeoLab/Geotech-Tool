export type StoredReportCategory =
  | 'shift_report'
  | 'vwp_report'
  | 'magex_report'
  | 'inclinometer_report'
  | 'strain_gauge_report'
  | 'schematic'
  | 'graph'
  | 'excel'
  | 'backup'
  | 'other';

export interface StoredReportMeta {
  id: string;
  filename: string;
  mimeType: string;
  category: StoredReportCategory;
  projectId?: string;
  projectName?: string;
  boreholeName?: string;
  sizeBytes: number;
  createdAt: string;
}

export interface StoredReportRecord extends StoredReportMeta {
  data: ArrayBuffer;
}

const DB_NAME = 'geotech_reports_archive_db';
const DB_VERSION = 1;
const STORE_NAME = 'reports';

export function inferReportCategory(
  filename: string,
  mimeType: string
): StoredReportCategory {
  const lower = filename.toLowerCase();
  if (lower.includes('shift_report') || lower.includes('shift report')) {
    return 'shift_report';
  }
  if (lower.includes('graph') || lower.includes('displacement')) {
    return 'graph';
  }
  if (lower.includes('schematic') || mimeType === 'image/png' || mimeType === 'image/svg+xml') {
    return 'schematic';
  }
  if (lower.includes('inclinometer')) {
    return 'inclinometer_report';
  }
  if (lower.includes('strain_gauge') || lower.includes('strain gauge')) {
    return 'strain_gauge_report';
  }
  if (lower.includes('vwp')) {
    return 'vwp_report';
  }
  if (lower.includes('magex')) {
    return 'magex_report';
  }
  if (
    lower.endsWith('.xlsx') ||
    lower.endsWith('.csv') ||
    mimeType.includes('spreadsheetml') ||
    mimeType === 'text/csv'
  ) {
    return 'excel';
  }
  if (lower.endsWith('.json') || mimeType === 'application/json') {
    return 'backup';
  }
  return 'other';
}

function openReportsDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('IndexedDB is not supported in this environment.'));
      return;
    }

    const request = indexedDB.open(DB_NAME, DB_VERSION);

    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        const store = db.createObjectStore(STORE_NAME, { keyPath: 'id' });
        store.createIndex('createdAt', 'createdAt', { unique: false });
        store.createIndex('category', 'category', { unique: false });
      }
    };

    request.onsuccess = () => resolve(request.result);
    request.onerror = () =>
      reject(request.error ?? new Error('Failed to open IndexedDB archive.'));
  });
}

type ArchiveListener = () => void;
const archiveListeners = new Set<ArchiveListener>();

export function subscribeReportsArchive(listener: ArchiveListener): () => void {
  archiveListeners.add(listener);
  return () => {
    archiveListeners.delete(listener);
  };
}

function notifyArchiveChanged(): void {
  archiveListeners.forEach((fn) => {
    try {
      fn();
    } catch {
      // Ignore listener errors
    }
  });
}

export async function saveReportToArchive(
  bytes: Uint8Array,
  meta: {
    id?: string;
    filename: string;
    mimeType: string;
    category?: StoredReportCategory;
    projectId?: string;
    projectName?: string;
    boreholeName?: string;
  }
): Promise<StoredReportMeta | null> {
  try {
    const db = await openReportsDb();
    const copyBuffer = bytes.slice().buffer;
    const record: StoredReportRecord = {
      id: meta.id ?? crypto.randomUUID(),
      filename: meta.filename,
      mimeType: meta.mimeType,
      category:
        meta.category ?? inferReportCategory(meta.filename, meta.mimeType),
      projectId: meta.projectId,
      projectName: meta.projectName,
      boreholeName: meta.boreholeName,
      sizeBytes: bytes.byteLength,
      createdAt: new Date().toISOString(),
      data: copyBuffer,
    };

    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      const store = tx.objectStore(STORE_NAME);
      store.put(record);
      tx.oncomplete = () => resolve();
      tx.onerror = () =>
        reject(tx.error ?? new Error('Failed to write report to archive.'));
      tx.onabort = () =>
        reject(tx.error ?? new Error('Archive write transaction aborted.'));
    });

    db.close();
    notifyArchiveChanged();

    const { data: _ignored, ...metaOnly } = record;
    void _ignored;
    return metaOnly;
  } catch {
    return null;
  }
}

export async function listArchivedReports(): Promise<StoredReportMeta[]> {
  try {
    const db = await openReportsDb();
    const items = await new Promise<StoredReportMeta[]>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const store = tx.objectStore(STORE_NAME);
      const index = store.index('createdAt');
      const results: StoredReportMeta[] = [];
      const req = index.openCursor(null, 'prev');

      req.onsuccess = () => {
        const cursor = req.result;
        if (!cursor) {
          resolve(results);
          return;
        }
        const val = cursor.value as StoredReportRecord;
        results.push({
          id: val.id,
          filename: val.filename,
          mimeType: val.mimeType,
          category: val.category,
          projectId: val.projectId,
          projectName: val.projectName,
          boreholeName: val.boreholeName,
          sizeBytes: val.sizeBytes,
          createdAt: val.createdAt,
        });
        cursor.continue();
      };

      req.onerror = () =>
        reject(req.error ?? new Error('Failed to list archived reports.'));
    });
    db.close();
    return items;
  } catch {
    return [];
  }
}

export async function getArchivedReportById(
  id: string
): Promise<StoredReportRecord | null> {
  try {
    const db = await openReportsDb();
    const record = await new Promise<StoredReportRecord | null>(
      (resolve, reject) => {
        const tx = db.transaction(STORE_NAME, 'readonly');
        const store = tx.objectStore(STORE_NAME);
        const req = store.get(id);
        req.onsuccess = () =>
          resolve((req.result as StoredReportRecord | undefined) ?? null);
        req.onerror = () =>
          reject(req.error ?? new Error('Failed to read archived report.'));
      }
    );
    db.close();
    return record;
  } catch {
    return null;
  }
}

export async function deleteArchivedReport(id: string): Promise<void> {
  const db = await openReportsDb();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readwrite');
    const store = tx.objectStore(STORE_NAME);
    store.delete(id);
    tx.oncomplete = () => resolve();
    tx.onerror = () =>
      reject(tx.error ?? new Error('Failed to delete archived report.'));
  });
  db.close();
  notifyArchiveChanged();
}

export async function clearArchivedReports(): Promise<void> {
  const db = await openReportsDb();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readwrite');
    const store = tx.objectStore(STORE_NAME);
    store.clear();
    tx.oncomplete = () => resolve();
    tx.onerror = () =>
      reject(tx.error ?? new Error('Failed to clear archived reports.'));
  });
  db.close();
  notifyArchiveChanged();
}
