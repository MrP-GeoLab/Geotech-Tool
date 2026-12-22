import { Capacitor, registerPlugin } from '@capacitor/core';
import { Directory, Filesystem } from '@capacitor/filesystem';
import { Share } from '@capacitor/share';
import {
  saveReportToArchive,
  StoredReportCategory,
} from './reportsDb';
import { isDesktopApp, saveFileViaDesktop } from './desktopBridge';

export interface ExportResult {
  ok: boolean;
  message: string;
}

export interface ExportFileOptions {
  category?: StoredReportCategory;
  projectId?: string;
  projectName?: string;
  boreholeName?: string;
  skipArchive?: boolean;
  skipPrompt?: boolean;
}

interface ActiveExportContext {
  projectId?: string;
  projectName?: string;
  boreholeName?: string;
}

let activeExportContext: ActiveExportContext = {};

export function setActiveExportContext(ctx: ActiveExportContext): void {
  activeExportContext = ctx;
}

export type ExportFilenamePromptHandler = (
  suggestedFilename: string
) => Promise<string | null>;

let activeFilenamePromptHandler: ExportFilenamePromptHandler | null = null;

export function registerExportFilenamePrompt(
  handler: ExportFilenamePromptHandler | null
): void {
  activeFilenamePromptHandler = handler;
}

export function splitFilenameParts(filename: string): {
  stem: string;
  extension: string;
} {
  const trimmed = filename.trim() || 'export';
  const lastDot = trimmed.lastIndexOf('.');
  if (lastDot > 0 && lastDot < trimmed.length - 1) {
    return {
      stem: trimmed.slice(0, lastDot),
      extension: trimmed.slice(lastDot),
    };
  }
  return { stem: trimmed, extension: '' };
}

export function normalizeExportFilename(
  rawInput: string,
  defaultFilename: string
): string {
  const { stem: defaultStem, extension } = splitFilenameParts(defaultFilename);
  let cleaned = rawInput
    .trim()
    .replace(/[\\/:*?"<>|]+/g, '_')
    .replace(/^\.+/, '');

  if (extension && cleaned.toLowerCase().endsWith(extension.toLowerCase())) {
    cleaned = cleaned.slice(0, cleaned.length - extension.length).trim();
  }

  const finalStem = cleaned || defaultStem || 'export';
  return extension ? `${finalStem}${extension}` : finalStem;
}

interface NativeFileExportPluginInterface {
  saveAndShareFile: (options: {
    filename: string;
    mimeType: string;
    base64: string;
    title?: string;
    openShare?: boolean;
  }) => Promise<{
    saved: boolean;
    shared: boolean;
    uri?: string;
    shareUri?: string;
    location?: string;
    error?: string;
  }>;
  saveToDownloads: (options: {
    filename: string;
    mimeType: string;
    base64: string;
  }) => Promise<{ saved: boolean; uri?: string; location?: string; error?: string }>;
  shareFile: (options: {
    filename: string;
    mimeType: string;
    base64: string;
    title?: string;
  }) => Promise<{ shared: boolean; uri?: string; error?: string }>;
  openExternalUrl: (options: {
    url: string;
  }) => Promise<{ opened: boolean; error?: string }>;
}

const NativeFileExport = registerPlugin<NativeFileExportPluginInterface>('NativeFileExport');

function isPluginAvailable(name: string): boolean {
  try {
    return Capacitor.isPluginAvailable(name);
  } catch {
    return false;
  }
}

function uint8ArrayToBase64(bytes: Uint8Array): string {
  const chunkSize = 0x8000;
  let binary = '';
  for (let i = 0; i < bytes.length; i += chunkSize) {
    const chunk = bytes.subarray(i, i + chunkSize);
    binary += String.fromCharCode(...chunk);
  }
  return btoa(binary);
}

export async function saveOrShareFile(
  data: Uint8Array | string,
  filename: string,
  mimeType: string,
  options?: ExportFileOptions
): Promise<ExportResult> {
  let finalFilename = normalizeExportFilename(filename, filename);
  if (!options?.skipPrompt && activeFilenamePromptHandler) {
    const userChoice = await activeFilenamePromptHandler(filename);
    if (userChoice === null) {
      return {
        ok: false,
        message: 'Export cancelled.',
      };
    }
    finalFilename = normalizeExportFilename(userChoice, filename);
  }

  const cleanMimeType =
    mimeType.split(';')[0]?.trim() || 'application/octet-stream';

  const bytes =
    typeof data === 'string' ? new TextEncoder().encode(data) : data;
  const blob = new Blob([bytes.buffer as ArrayBuffer], { type: mimeType });

  let archivedInApp = false;
  if (!options?.skipArchive) {
    try {
      const savedMeta = await saveReportToArchive(bytes, {
        filename: finalFilename,
        mimeType: cleanMimeType,
        category: options?.category,
        projectId: options?.projectId ?? activeExportContext.projectId,
        projectName: options?.projectName ?? activeExportContext.projectName,
        boreholeName: options?.boreholeName ?? activeExportContext.boreholeName,
      });
      archivedInApp = Boolean(savedMeta);
    } catch {
      // Never let IndexedDB archive quota errors block actual file export
      archivedInApp = false;
    }
  }

  if (isDesktopApp()) {
    const desktopRes = await saveFileViaDesktop(bytes, finalFilename, cleanMimeType);
    if (desktopRes) {
      if (desktopRes.canceled) {
        return {
          ok: false,
          message: archivedInApp
            ? `Save cancelled (archived in Saved Reports)`
            : 'Save cancelled.',
        };
      }
      return {
        ok: desktopRes.ok,
        message: desktopRes.ok
          ? `${desktopRes.message}${archivedInApp ? ' & Saved Reports' : ''}`
          : desktopRes.message,
      };
    }
  }

  const isNative = Capacitor.isNativePlatform();

  if (isNative) {
    const base64 = uint8ArrayToBase64(bytes);
    const hasNativeExport = isPluginAvailable('NativeFileExport');
    const hasFilesystem = isPluginAvailable('Filesystem');
    const hasShare = isPluginAvailable('Share');

    let savedLocationLabel: string | null = null;
    let sharedOk = false;

    // 1) Atomic single-bridge native Android save (Downloads/Geotechnical Installation Tool)
    //    + native FileProvider Share / Open With sheet. Runs on a background thread so
    //    large JSON backups and photo-heavy PDF/Word project reports never freeze the UI.
    if (hasNativeExport) {
      try {
        const res = await NativeFileExport.saveAndShareFile({
          filename: finalFilename,
          mimeType: cleanMimeType,
          base64,
          title: `Save or Share ${finalFilename}`,
          openShare: true,
        });
        if (res?.saved) {
          savedLocationLabel = res.location || 'Downloads/Geotechnical Installation Tool';
        }
        if (res?.shared) {
          sharedOk = true;
        }
      } catch {
        // Fall through to @capacitor/filesystem + @capacitor/share below
      }
    }

    // 2) Fallback / supplement via official @capacitor/filesystem (Documents / External / Data)
    if (!savedLocationLabel && hasFilesystem) {
      try {
        const perm = await Filesystem.checkPermissions();
        if (perm && perm.publicStorage !== 'granted') {
          await Filesystem.requestPermissions();
        }
      } catch {
        // Ignore on Android 11+ where publicStorage permission is not required
      }

      try {
        await Filesystem.writeFile({
          path: `Geotechnical Installation Tool/${finalFilename}`,
          data: base64,
          directory: Directory.Documents,
          recursive: true,
        });
        savedLocationLabel = 'Documents/Geotechnical Installation Tool';
      } catch {
        try {
          await Filesystem.writeFile({
            path: finalFilename,
            data: base64,
            directory: Directory.Documents,
          });
          savedLocationLabel = 'Documents';
        } catch {
          try {
            await Filesystem.writeFile({
              path: `Geotechnical Installation Tool/${finalFilename}`,
              data: base64,
              directory: Directory.External,
              recursive: true,
            });
            savedLocationLabel = 'Android/data app Files folder';
          } catch {
            try {
              await Filesystem.writeFile({
                path: `Geotechnical Installation Tool/${finalFilename}`,
                data: base64,
                directory: Directory.Data,
                recursive: true,
              });
              savedLocationLabel = 'App Internal Storage';
            } catch {
              savedLocationLabel = null;
            }
          }
        }
      }
    }

    // 3) Fallback Share via official @capacitor/share + @capacitor/filesystem Cache URI
    if (!sharedOk && hasFilesystem && hasShare) {
      try {
        const cacheResult = await Filesystem.writeFile({
          path: finalFilename,
          data: base64,
          directory: Directory.Cache,
        });
        const shareUri = cacheResult.uri;
        try {
          await Share.share({
            title: finalFilename,
            files: [shareUri],
            dialogTitle: `Save or Share ${finalFilename}`,
          });
          sharedOk = true;
        } catch {
          try {
            await Share.share({
              title: finalFilename,
              url: shareUri,
              dialogTitle: `Save or Share ${finalFilename}`,
            });
            sharedOk = true;
          } catch {
            // User may have dismissed the share sheet; file is still saved on device
            sharedOk = true;
          }
        }
      } catch {
        sharedOk = false;
      }
    }

    if (savedLocationLabel || sharedOk) {
      return {
        ok: true,
        message: savedLocationLabel
          ? `Saved ${finalFilename} to ${savedLocationLabel}${
              archivedInApp ? ' & Saved Reports' : ''
            }`
          : archivedInApp
          ? `Exported ${finalFilename} (also saved in Saved Reports)`
          : `Prepared ${finalFilename} for sharing/saving`,
      };
    }

    // 4) Web Share API fallback if running an older APK without synced Capacitor plugins
    if (
      typeof navigator !== 'undefined' &&
      typeof navigator.share === 'function' &&
      typeof navigator.canShare === 'function'
    ) {
      try {
        const file = new File([blob], finalFilename, { type: cleanMimeType });
        if (navigator.canShare({ files: [file] })) {
          await navigator.share({ title: finalFilename, files: [file] });
          return {
            ok: true,
            message: archivedInApp
              ? `Shared ${finalFilename} (also saved in Saved Reports)`
              : `Shared ${finalFilename}`,
          };
        }
      } catch {
        // Fall through
      }
    }

    if (archivedInApp) {
      return {
        ok: true,
        message: `Saved ${finalFilename} inside in-app Saved Reports Archive`,
      };
    }

    return {
      ok: false,
      message:
        'Could not export file in this older Android APK. Please install the latest Android APK release.',
    };
  }

  // Standard browser / Chrome PWA download
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = finalFilename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);

  return {
    ok: true,
    message: archivedInApp
      ? `Downloaded ${finalFilename} & saved to Saved Reports`
      : `Downloaded ${finalFilename}`,
  };
}
