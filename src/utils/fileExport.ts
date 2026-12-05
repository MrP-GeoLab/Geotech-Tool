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

interface CapacitorFilesystemPlugin {
  checkPermissions?: () => Promise<{ publicStorage?: string }>;
  requestPermissions?: () => Promise<{ publicStorage?: string }>;
  writeFile: (options: {
    path: string;
    data: string;
    directory: string;
    recursive?: boolean;
  }) => Promise<{ uri: string }>;
}

interface CapacitorSharePlugin {
  share: (options: {
    title?: string;
    text?: string;
    url?: string;
    files?: string[];
    dialogTitle?: string;
  }) => Promise<unknown>;
}

interface CapacitorGlobal {
  isNativePlatform?: () => boolean;
  Plugins?: {
    Filesystem?: CapacitorFilesystemPlugin;
    Share?: CapacitorSharePlugin;
  };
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
  let finalFilename = filename;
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

  const bytes =
    typeof data === 'string' ? new TextEncoder().encode(data) : data;
  const blob = new Blob([bytes.buffer as ArrayBuffer], { type: mimeType });

  let archivedInApp = false;
  if (!options?.skipArchive) {
    const savedMeta = await saveReportToArchive(bytes, {
      filename: finalFilename,
      mimeType,
      category: options?.category,
      projectId: options?.projectId ?? activeExportContext.projectId,
      projectName: options?.projectName ?? activeExportContext.projectName,
      boreholeName: options?.boreholeName ?? activeExportContext.boreholeName,
    });
    archivedInApp = Boolean(savedMeta);
  }

  if (isDesktopApp()) {
    const desktopRes = await saveFileViaDesktop(bytes, finalFilename, mimeType);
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

  const cap = (window as unknown as { Capacitor?: CapacitorGlobal }).Capacitor;
  const isNative = Boolean(cap?.isNativePlatform?.());

  if (isNative) {
    const fs = cap?.Plugins?.Filesystem;
    const share = cap?.Plugins?.Share;

    if (fs) {
      const base64 = uint8ArrayToBase64(bytes);

      // Request public storage permission when running on Android <= 10
      try {
        const perm = await fs.checkPermissions?.();
        if (perm && perm.publicStorage !== 'granted') {
          await fs.requestPermissions?.();
        }
      } catch {
        // Ignore if plugin version/Android SDK does not expose publicStorage prompt
      }

      // 1) Try public Documents/Geotechnical Installation Tool (works when permitted)
      let savedLocationLabel: string | null = null;
      try {
        await fs.writeFile({
          path: `Geotechnical Installation Tool/${finalFilename}`,
          data: base64,
          directory: 'DOCUMENTS',
          recursive: true,
        });
        savedLocationLabel = 'Documents/Geotechnical Installation Tool';
      } catch {
        // Try root of Documents in case subfolder creation is blocked by Scoped Storage
        try {
          await fs.writeFile({
            path: finalFilename,
            data: base64,
            directory: 'DOCUMENTS',
          });
          savedLocationLabel = 'Documents';
        } catch {
          // 2) Fallback to app-scoped External storage (no storage permission required on Android 11-15)
          try {
            await fs.writeFile({
              path: `Geotechnical Installation Tool/${finalFilename}`,
              data: base64,
              directory: 'EXTERNAL',
              recursive: true,
            });
            savedLocationLabel = 'Android/data app Files folder';
          } catch {
            // 3) Final fallback to app-private Data storage
            try {
              await fs.writeFile({
                path: `Geotechnical Installation Tool/${finalFilename}`,
                data: base64,
                directory: 'DATA',
                recursive: true,
              });
              savedLocationLabel = 'App Internal Storage';
            } catch {
              savedLocationLabel = null;
            }
          }
        }
      }

      try {
        const cacheResult = await fs.writeFile({
          path: finalFilename,
          data: base64,
          directory: 'CACHE',
        });

        if (share) {
          try {
            await share.share({
              title: finalFilename,
              files: [cacheResult.uri],
              dialogTitle: `Save or Share ${finalFilename}`,
            });
          } catch {
            try {
              await share.share({
                title: finalFilename,
                url: cacheResult.uri,
                dialogTitle: `Save or Share ${finalFilename}`,
              });
            } catch {
              // User cancelled share sheet; file may still be saved on device / Archive
            }
          }
          return {
            ok: true,
            message: savedLocationLabel
              ? `Saved ${finalFilename} to ${savedLocationLabel}${
                  archivedInApp ? ' & Saved Reports' : ''
                }`
              : archivedInApp
              ? `Exported ${finalFilename} (saved in Saved Reports)`
              : `Prepared ${finalFilename} for sharing/saving`,
          };
        }

        if (savedLocationLabel) {
          return {
            ok: true,
            message: `Saved ${finalFilename} to ${savedLocationLabel}${
              archivedInApp ? ' & Saved Reports' : ''
            }`,
          };
        }
      } catch (err) {
        if (savedLocationLabel) {
          return {
            ok: true,
            message: `Saved ${finalFilename} to ${savedLocationLabel}${
              archivedInApp ? ' & Saved Reports' : ''
            }`,
          };
        }
        const detail = err instanceof Error ? err.message : 'Write failed';
        return {
          ok: archivedInApp,
          message: archivedInApp
            ? `Saved ${finalFilename} to in-app Saved Reports (device file error: ${detail})`
            : `Could not export file on device: ${detail}`,
        };
      }
    }

    // Web Share API fallback if Capacitor Filesystem plugin is not installed
    if (
      typeof navigator !== 'undefined' &&
      typeof navigator.share === 'function' &&
      typeof navigator.canShare === 'function'
    ) {
      try {
        const file = new File([blob], finalFilename, { type: mimeType });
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
        'APK file export requires @capacitor/filesystem and @capacitor/share plugins. Run npm install @capacitor/filesystem @capacitor/share and npx cap sync android.',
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

