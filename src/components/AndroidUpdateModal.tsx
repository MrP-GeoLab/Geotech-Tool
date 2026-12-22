import { useEffect, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  Download,
  ExternalLink,
  RefreshCw,
  Smartphone,
  X,
} from 'lucide-react';
import {
  AndroidGithubRepoConfig,
  AndroidUpdateStatus,
  loadAndroidUpdateRepo,
  openAndroidUpdateDownload,
  saveAndroidUpdateRepo,
} from '../utils/androidUpdater';

interface AndroidUpdateModalProps {
  isOpen: boolean;
  status: AndroidUpdateStatus;
  onStatusChange: (next: AndroidUpdateStatus) => void;
  onCheckUpdates: (repoOverride?: AndroidGithubRepoConfig) => Promise<void>;
  onClose: () => void;
}

function formatMegabytes(bytes?: number): string {
  if (!bytes || bytes <= 0) return '';
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export function AndroidUpdateModal({
  isOpen,
  status,
  onStatusChange,
  onCheckUpdates,
  onClose,
}: AndroidUpdateModalProps) {
  const [owner, setOwner] = useState('');
  const [repo, setRepo] = useState('');
  const [showRepoEditor, setShowRepoEditor] = useState(false);

  useEffect(() => {
    if (!isOpen) return;
    const saved = loadAndroidUpdateRepo();
    setOwner(saved.owner);
    setRepo(saved.repo);
    setShowRepoEditor(!saved.owner || saved.owner === 'YOUR_GITHUB_USERNAME');
  }, [isOpen]);

  if (!isOpen) return null;

  const isBusy = status.state === 'checking' || status.state === 'downloading';

  const handleSaveAndCheck = async () => {
    const cleanConfig: AndroidGithubRepoConfig = {
      owner: owner.trim(),
      repo: repo.trim() || 'geopulse-extensometer',
    };
    saveAndroidUpdateRepo(cleanConfig);
    await onCheckUpdates(cleanConfig);
  };

  const handleDownloadApk = async () => {
    const targetUrl = status.apkUrl || status.releasePageUrl;
    if (!targetUrl) return;
    const method = await openAndroidUpdateDownload(targetUrl, status.apkFileName);
    if (method) {
      onStatusChange({
        ...status,
        state: 'downloaded',
        message:
          method === 'download-manager'
            ? `Downloading ${status.apkFileName || 'APK'} to Android Downloads. Pull down your notification bar and tap the finished download to install.`
            : 'Opened update download in your Android browser. Once saved to Downloads, tap the .apk file to install.',
      });
    } else {
      onStatusChange({
        ...status,
        state: 'error',
        message:
          'Could not launch Android downloader automatically. Use "Release Page" below in Chrome.',
      });
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4 backdrop-blur-[1px]"
      role="dialog"
      aria-modal="true"
      aria-labelledby="android-update-title"
    >
      <div className="w-full max-w-md rounded-2xl border border-slate-200 bg-white shadow-xl overflow-hidden">
        <div className="flex items-center justify-between border-b border-slate-200 px-5 py-4">
          <div className="flex items-center gap-2.5">
            <Smartphone className="w-5 h-5 text-sky-700" aria-hidden="true" />
            <div>
              <h2
                id="android-update-title"
                className="text-base font-bold text-slate-900"
              >
                Android App Updates
              </h2>
              <p className="text-xs font-mono text-slate-500">
                Installed version v{status.currentVersion}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close update dialog"
            className="min-h-[38px] min-w-[38px] inline-flex items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100 hover:text-slate-800"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 space-y-4">
          <div
            className={`rounded-xl border px-4 py-3 text-sm flex items-start gap-2.5 ${
              status.state === 'downloaded' || status.state === 'not-available'
                ? 'border-emerald-200 bg-emerald-50 text-emerald-900'
                : status.state === 'available'
                ? 'border-sky-200 bg-sky-50 text-sky-900'
                : status.state === 'error' || status.state === 'not-configured'
                ? 'border-amber-200 bg-amber-50 text-amber-900'
                : 'border-slate-200 bg-slate-50 text-slate-800'
            }`}
          >
            {status.state === 'downloaded' || status.state === 'not-available' ? (
              <CheckCircle2 className="w-4 h-4 mt-0.5 shrink-0 text-emerald-700" />
            ) : status.state === 'error' || status.state === 'not-configured' ? (
              <AlertCircle className="w-4 h-4 mt-0.5 shrink-0 text-amber-700" />
            ) : (
              <RefreshCw
                className={`w-4 h-4 mt-0.5 shrink-0 text-sky-700 ${
                  isBusy ? 'animate-spin' : ''
                }`}
              />
            )}
            <div className="space-y-1 min-w-0">
              <p className="font-medium leading-snug">{status.message}</p>
              {status.availableVersion && (
                <p className="text-xs font-mono opacity-80">
                  Latest release: v{status.availableVersion}
                  {status.apkSizeBytes ? ` · ${formatMegabytes(status.apkSizeBytes)}` : ''}
                </p>
              )}
            </div>
          </div>

          {status.state === 'available' && status.apkUrl && (
            <p className="rounded-lg border border-sky-200 bg-sky-50/70 px-3 py-2 text-xs text-sky-950 leading-relaxed">
              Tapping <strong>Download APK</strong> downloads the signed installer from your
              GitHub Release. Once finished, tap the APK notification (enable{' '}
              <em>Install unknown apps</em> if Android asks once).
            </p>
          )}

          {status.releaseNotes && (
            <div className="max-h-32 overflow-y-auto rounded-lg border border-slate-200 bg-slate-50 p-3 text-xs text-slate-700 whitespace-pre-wrap">
              {status.releaseNotes.replace(/<[^>]+>/g, '')}
            </div>
          )}

          <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-3 space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-semibold text-slate-700">
                GitHub Source:{' '}
                <span className="font-mono text-slate-900">
                  {owner ? `${owner}/${repo || 'geopulse-extensometer'}` : 'Not set'}
                </span>
              </span>
              <button
                type="button"
                onClick={() => setShowRepoEditor((v) => !v)}
                className="text-xs font-semibold text-sky-700 hover:underline"
              >
                {showRepoEditor ? 'Hide' : 'Change Repo'}
              </button>
            </div>

            {showRepoEditor && (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 pt-1">
                <div>
                  <label className="block text-[11px] font-medium text-slate-600 mb-1">
                    GitHub Username / Org
                  </label>
                  <input
                    type="text"
                    value={owner}
                    onChange={(e) => setOwner(e.target.value)}
                    placeholder="e.g. your-github-name"
                    className="w-full min-h-[38px] rounded-lg border border-slate-300 bg-white px-2.5 text-xs font-mono text-slate-900 focus:border-sky-600 focus:outline-none"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-medium text-slate-600 mb-1">
                    Repository Name
                  </label>
                  <input
                    type="text"
                    value={repo}
                    onChange={(e) => setRepo(e.target.value)}
                    placeholder="geopulse-extensometer"
                    className="w-full min-h-[38px] rounded-lg border border-slate-300 bg-white px-2.5 text-xs font-mono text-slate-900 focus:border-sky-600 focus:outline-none"
                  />
                </div>
              </div>
            )}
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-end gap-2 border-t border-slate-200 bg-slate-50 px-5 py-3.5">
          <button
            type="button"
            onClick={onClose}
            className="min-h-[40px] rounded-xl border border-slate-300 bg-white px-4 text-sm font-semibold text-slate-700 hover:bg-slate-100"
          >
            Close
          </button>

          {status.releasePageUrl && (
            <button
              type="button"
              onClick={() => void openAndroidUpdateDownload(status.releasePageUrl!)}
              className="min-h-[40px] inline-flex items-center gap-1.5 rounded-xl border border-slate-300 bg-white px-3.5 text-xs sm:text-sm font-semibold text-slate-700 hover:bg-slate-100"
            >
              <ExternalLink className="w-4 h-4" />
              <span>Release Page</span>
            </button>
          )}

          {status.state === 'available' && status.apkUrl ? (
            <button
              type="button"
              onClick={() => void handleDownloadApk()}
              className="min-h-[40px] inline-flex items-center gap-1.5 rounded-xl bg-sky-600 px-4 text-sm font-semibold text-white hover:bg-sky-700"
            >
              <Download className="w-4 h-4" />
              <span>Download APK</span>
            </button>
          ) : (
            <button
              type="button"
              disabled={isBusy}
              onClick={() => void handleSaveAndCheck()}
              className="min-h-[40px] inline-flex items-center gap-1.5 rounded-xl bg-slate-900 px-4 text-sm font-semibold text-white hover:bg-slate-800 disabled:bg-slate-400"
            >
              <RefreshCw className={`w-4 h-4 ${isBusy ? 'animate-spin' : ''}`} />
              <span>{isBusy ? 'Checking...' : 'Check for Updates'}</span>
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
