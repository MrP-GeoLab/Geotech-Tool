export type DesktopUpdateState =
  | 'idle'
  | 'checking'
  | 'available'
  | 'not-available'
  | 'downloading'
  | 'downloaded'
  | 'dev-mode'
  | 'not-configured'
  | 'error';

export interface DesktopUpdateStatus {
  state: DesktopUpdateState;
  currentVersion: string;
  availableVersion?: string;
  releaseNotes?: string;
  percent?: number;
  transferredBytes?: number;
  totalBytes?: number;
  message: string;
}

export interface DesktopSaveResult {
  ok: boolean;
  canceled?: boolean;
  filePath?: string;
  message: string;
}

export interface DesktopSupplierFetchResult {
  ok: boolean;
  status: number;
  url: string;
  text: string;
  error?: string;
}

interface GeotechDesktopApi {
  isDesktop: boolean;
  platform: string;
  getAppVersion: () => Promise<string>;
  getUpdateStatus: () => Promise<DesktopUpdateStatus>;
  checkForUpdates: () => Promise<DesktopUpdateStatus>;
  downloadUpdate: () => Promise<DesktopUpdateStatus>;
  installUpdate: () => Promise<void>;
  saveFile: (payload: {
    filename: string;
    dataBase64: string;
    mimeType: string;
  }) => Promise<DesktopSaveResult>;
  fetchSupplierUrl?: (url: string) => Promise<DesktopSupplierFetchResult>;
  onUpdateStatus: (cb: (status: DesktopUpdateStatus) => void) => () => void;
  onOpenUpdatesModal: (cb: () => void) => () => void;
}

declare global {
  interface Window {
    geotechDesktop?: GeotechDesktopApi;
  }
}

export function isDesktopApp(): boolean {
  return typeof window !== 'undefined' && Boolean(window.geotechDesktop?.isDesktop);
}

export async function getDesktopVersion(): Promise<string | null> {
  if (!isDesktopApp()) return null;
  try {
    return await window.geotechDesktop!.getAppVersion();
  } catch {
    return null;
  }
}

export async function getDesktopUpdateStatus(): Promise<DesktopUpdateStatus | null> {
  if (!isDesktopApp()) return null;
  try {
    return await window.geotechDesktop!.getUpdateStatus();
  } catch {
    return null;
  }
}

export async function checkForDesktopUpdates(): Promise<DesktopUpdateStatus | null> {
  if (!isDesktopApp()) return null;
  return window.geotechDesktop!.checkForUpdates();
}

export async function downloadDesktopUpdate(): Promise<DesktopUpdateStatus | null> {
  if (!isDesktopApp()) return null;
  return window.geotechDesktop!.downloadUpdate();
}

export async function installDesktopUpdate(): Promise<void> {
  if (!isDesktopApp()) return;
  await window.geotechDesktop!.installUpdate();
}

export function subscribeDesktopUpdates(
  cb: (status: DesktopUpdateStatus) => void
): () => void {
  if (!isDesktopApp()) return () => {};
  return window.geotechDesktop!.onUpdateStatus(cb);
}

export function subscribeOpenDesktopUpdatesModal(cb: () => void): () => void {
  if (!isDesktopApp()) return () => {};
  return window.geotechDesktop!.onOpenUpdatesModal(cb);
}

export async function saveFileViaDesktop(
  bytes: Uint8Array,
  filename: string,
  mimeType: string
): Promise<DesktopSaveResult | null> {
  if (!isDesktopApp()) return null;
  const chunkSize = 0x8000;
  let binary = '';
  for (let i = 0; i < bytes.length; i += chunkSize) {
    const chunk = bytes.subarray(i, i + chunkSize);
    binary += String.fromCharCode(...chunk);
  }
  const dataBase64 = btoa(binary);
  return window.geotechDesktop!.saveFile({
    filename,
    dataBase64,
    mimeType,
  });
}

export async function fetchSupplierUrlViaDesktop(
  url: string
): Promise<DesktopSupplierFetchResult | null> {
  if (!isDesktopApp() || typeof window.geotechDesktop?.fetchSupplierUrl !== 'function') {
    return null;
  }
  return window.geotechDesktop.fetchSupplierUrl(url);
}
