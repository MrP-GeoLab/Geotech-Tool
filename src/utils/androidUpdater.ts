import { Capacitor, registerPlugin } from '@capacitor/core';
import { Browser } from '@capacitor/browser';
import { APP_VERSION } from '../constants/version';
import { isDesktopApp } from './desktopBridge';

interface NativeUrlOpenerPlugin {
  downloadApk: (options: {
    url: string;
    filename?: string;
  }) => Promise<{ started: boolean; downloadId?: number; filename?: string; error?: string }>;
  openExternalUrl: (options: { url: string }) => Promise<{ opened: boolean }>;
}

const NativeFileExportOpener = registerPlugin<NativeUrlOpenerPlugin>('NativeFileExport');

export type AndroidUpdateState =
  | 'idle'
  | 'not-configured'
  | 'checking'
  | 'available'
  | 'not-available'
  | 'downloading'
  | 'downloaded'
  | 'error';

export interface AndroidUpdateStatus {
  state: AndroidUpdateState;
  currentVersion: string;
  availableVersion?: string;
  releaseTag?: string;
  apkUrl?: string;
  apkFileName?: string;
  apkSizeBytes?: number;
  releasePageUrl?: string;
  releaseNotes?: string;
  publishedAt?: string;
  message: string;
}

export interface AndroidGithubRepoConfig {
  owner: string;
  repo: string;
}

interface GitHubReleaseAsset {
  name?: string;
  browser_download_url?: string;
  size?: number;
}

interface GitHubReleaseResponse {
  tag_name?: string;
  name?: string;
  body?: string;
  html_url?: string;
  published_at?: string;
  assets?: GitHubReleaseAsset[];
}

const REPO_STORAGE_KEY = 'geotech_android_github_repo_v1';

function parseRepoSlug(slug: string): AndroidGithubRepoConfig | null {
  const cleaned = slug.trim().replace(/^https?:\/\/github\.com\//i, '').replace(/\/+$/, '');
  const parts = cleaned.split('/').map((s) => s.trim()).filter(Boolean);
  if (parts.length < 2) return null;
  return { owner: parts[0], repo: parts[1] };
}

export function getDefaultAndroidRepo(): AndroidGithubRepoConfig {
  const envSlug =
    typeof import.meta !== 'undefined' &&
    import.meta.env &&
    typeof import.meta.env.VITE_GITHUB_REPO === 'string'
      ? import.meta.env.VITE_GITHUB_REPO
      : '';
  const fromEnv = parseRepoSlug(envSlug);
  if (fromEnv) return fromEnv;
  return {
    owner: '',
    repo: 'geopulse-extensometer',
  };
}

export function loadAndroidUpdateRepo(): AndroidGithubRepoConfig {
  const fallback = getDefaultAndroidRepo();
  if (typeof window === 'undefined') return fallback;
  try {
    const raw = window.localStorage.getItem(REPO_STORAGE_KEY);
    if (!raw) return fallback;
    const parsed = JSON.parse(raw) as Partial<AndroidGithubRepoConfig>;
    const owner = typeof parsed.owner === 'string' ? parsed.owner.trim() : fallback.owner;
    const repo = typeof parsed.repo === 'string' && parsed.repo.trim()
      ? parsed.repo.trim()
      : fallback.repo;
    return { owner, repo };
  } catch {
    return fallback;
  }
}

export function saveAndroidUpdateRepo(config: AndroidGithubRepoConfig): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(
      REPO_STORAGE_KEY,
      JSON.stringify({
        owner: config.owner.trim(),
        repo: config.repo.trim(),
      })
    );
  } catch {
    // Ignore storage errors
  }
}

export function isAndroidApp(): boolean {
  if (typeof window === 'undefined' || isDesktopApp()) return false;
  if (!Capacitor.isNativePlatform()) return false;
  return Capacitor.getPlatform().toLowerCase() === 'android';
}

function normalizeVersionParts(raw: string): number[] {
  const cleaned = raw.trim().replace(/^v/i, '').split(/[-+]/)[0] || '0';
  const parts = cleaned
    .split('.')
    .map((segment) => {
      const n = Number.parseInt(segment.replace(/[^\d]/g, ''), 10);
      return Number.isFinite(n) ? n : 0;
    });
  while (parts.length < 3) parts.push(0);
  return parts.slice(0, 3);
}

export function compareVersions(a: string, b: string): number {
  const pa = normalizeVersionParts(a);
  const pb = normalizeVersionParts(b);
  for (let i = 0; i < 3; i++) {
    if (pa[i] > pb[i]) return 1;
    if (pa[i] < pb[i]) return -1;
  }
  return 0;
}

export function createInitialAndroidUpdateStatus(): AndroidUpdateStatus {
  const cfg = loadAndroidUpdateRepo();
  if (!cfg.owner || cfg.owner === 'YOUR_GITHUB_USERNAME' || !cfg.repo) {
    return {
      state: 'not-configured',
      currentVersion: APP_VERSION,
      message:
        'Enter your GitHub repository (owner/repo) to check for Android APK releases.',
    };
  }
  return {
    state: 'idle',
    currentVersion: APP_VERSION,
    message: `Ready to check ${cfg.owner}/${cfg.repo} on GitHub for Android updates.`,
  };
}

export async function checkForAndroidUpdates(
  repoOverride?: AndroidGithubRepoConfig
): Promise<AndroidUpdateStatus> {
  const cfg = repoOverride ?? loadAndroidUpdateRepo();
  const owner = cfg.owner.trim();
  const repo = cfg.repo.trim();

  if (!owner || !repo || owner === 'YOUR_GITHUB_USERNAME') {
    return {
      state: 'not-configured',
      currentVersion: APP_VERSION,
      message:
        'Enter your GitHub username and repository name above to check for APK releases.',
    };
  }

  const controller = new AbortController();
  const timeout = window.setTimeout(() => controller.abort(), 12000);

  try {
    const apiUrl = `https://api.github.com/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/releases/latest`;
    const response = await fetch(apiUrl, {
      headers: {
        Accept: 'application/vnd.github+json',
      },
      cache: 'no-store',
      signal: controller.signal,
    });

    if (response.status === 404) {
      return {
        state: 'not-available',
        currentVersion: APP_VERSION,
        message: `No published releases found yet on ${owner}/${repo}. Push a tag like v${APP_VERSION}.0 to publish your first APK.`,
      };
    }

    if (!response.ok) {
      return {
        state: 'error',
        currentVersion: APP_VERSION,
        message: `GitHub returned HTTP ${response.status} while checking ${owner}/${repo}.`,
      };
    }

    const release = (await response.json()) as GitHubReleaseResponse;
    const rawTag = (release.tag_name || release.name || '').trim();
    const latestVersion = rawTag.replace(/^v/i, '');
    const assets = Array.isArray(release.assets) ? release.assets : [];
    const apkAsset =
      assets.find(
        (a) =>
          typeof a.name === 'string' &&
          a.name.toLowerCase().endsWith('.apk') &&
          Boolean(a.browser_download_url)
      ) ?? null;

    if (!latestVersion) {
      return {
        state: 'error',
        currentVersion: APP_VERSION,
        releasePageUrl: release.html_url,
        message: 'Latest GitHub release is missing a version tag.',
      };
    }

    if (compareVersions(latestVersion, APP_VERSION) > 0) {
      return {
        state: 'available',
        currentVersion: APP_VERSION,
        availableVersion: latestVersion,
        releaseTag: rawTag,
        apkUrl: apkAsset?.browser_download_url,
        apkFileName: apkAsset?.name,
        apkSizeBytes: apkAsset?.size,
        releasePageUrl: release.html_url,
        releaseNotes: release.body,
        publishedAt: release.published_at,
        message: apkAsset
          ? `Version v${latestVersion} is ready to download (${apkAsset.name}).`
          : `Release v${latestVersion} is published on GitHub (open release page to view APK assets).`,
      };
    }

    return {
      state: 'not-available',
      currentVersion: APP_VERSION,
      availableVersion: latestVersion,
      releaseTag: rawTag,
      apkUrl: apkAsset?.browser_download_url,
      apkFileName: apkAsset?.name,
      releasePageUrl: release.html_url,
      publishedAt: release.published_at,
      message: `You are up to date (installed v${APP_VERSION}, latest release v${latestVersion}).`,
    };
  } catch (err) {
    const msg =
      err instanceof Error && err.name === 'AbortError'
        ? 'Timed out connecting to GitHub.'
        : err instanceof Error
        ? err.message
        : 'Could not reach GitHub Releases.';
    return {
      state: 'error',
      currentVersion: APP_VERSION,
      message: `Update check failed: ${msg}`,
    };
  } finally {
    window.clearTimeout(timeout);
  }
}

export async function openAndroidUpdateDownload(
  url: string,
  fileName?: string
): Promise<'download-manager' | 'external-browser' | 'fallback' | false> {
  if (!url) return false;
  const isDirectApk =
    url.toLowerCase().includes('.apk') || Boolean(fileName?.toLowerCase().endsWith('.apk'));

  if (Capacitor.isNativePlatform()) {
    if (Capacitor.isPluginAvailable('NativeFileExport')) {
      // 1. For direct .apk links, use Android's native DownloadManager so the APK
      //    downloads directly into Downloads with notification progress (never freezes
      //    inside a Chrome Custom Tab redirect).
      if (isDirectApk) {
        try {
          const dlRes = await NativeFileExportOpener.downloadApk({
            url,
            filename: fileName || 'GeotechTool-update.apk',
          });
          if (dlRes?.started) return 'download-manager';
        } catch {
          // Older APK without downloadApk method — fall through to full external browser
        }
      }

      // 2. Open in the full external system browser (Intent.ACTION_VIEW) rather than a
      //    Chrome Custom Tab so GitHub release downloads hand off cleanly to Android Downloads.
      try {
        const res = await NativeFileExportOpener.openExternalUrl({ url });
        if (res?.opened) return 'external-browser';
      } catch {
        // Fall through to Browser plugin below
      }
    }

    // 3. Last-resort native fallback for regular release pages
    if (!isDirectApk && Capacitor.isPluginAvailable('Browser')) {
      try {
        await Browser.open({ url });
        return 'fallback';
      } catch {
        // Fallback below
      }
    }
  }
  try {
    const link = document.createElement('a');
    link.href = url;
    link.target = '_blank';
    link.rel = 'noopener noreferrer';
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    return 'fallback';
  } catch {
    return false;
  }
}
