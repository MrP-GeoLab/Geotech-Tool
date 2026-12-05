import {
  CheckCircle2,
  Download,
  RefreshCw,
  RotateCw,
  X,
  AlertCircle,
  Monitor,
} from 'lucide-react';
import {
  DesktopUpdateStatus,
  checkForDesktopUpdates,
  downloadDesktopUpdate,
  installDesktopUpdate,
} from '../utils/desktopBridge';

interface DesktopUpdateModalProps {
  isOpen: boolean;
  status: DesktopUpdateStatus;
  onClose: () => void;
}

function formatMegabytes(bytes?: number): string {
  if (!bytes || bytes <= 0) return '0.0 MB';
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export function DesktopUpdateModal({
  isOpen,
  status,
  onClose,
}: DesktopUpdateModalProps) {
  if (!isOpen) return null;

  const isBusy = status.state === 'checking' || status.state === 'downloading';

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4 backdrop-blur-[1px]"
      role="dialog"
      aria-modal="true"
      aria-labelledby="desktop-update-title"
    >
      <div className="w-full max-w-md rounded-2xl border border-slate-200 bg-white shadow-xl overflow-hidden">
        <div className="flex items-center justify-between border-b border-slate-200 px-5 py-4">
          <div className="flex items-center gap-2.5">
            <Monitor className="w-5 h-5 text-sky-700" aria-hidden="true" />
            <div>
              <h2
                id="desktop-update-title"
                className="text-base font-bold text-slate-900"
              >
                Windows Software Updates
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
                  Target release: v{status.availableVersion}
                </p>
              )}
            </div>
          </div>

          {status.state === 'downloading' && (
            <div className="space-y-1.5">
              <div className="flex justify-between text-xs font-mono text-slate-600">
                <span>Downloading installer...</span>
                <span>
                  {status.percent ?? 0}% ({formatMegabytes(status.transferredBytes)} /{' '}
                  {formatMegabytes(status.totalBytes)})
                </span>
              </div>
              <div className="h-2.5 w-full overflow-hidden rounded-full bg-slate-200">
                <div
                  className="h-full bg-sky-600 transition-all duration-200"
                  style={{ width: `${status.percent ?? 0}%` }}
                />
              </div>
            </div>
          )}

          {status.releaseNotes && (
            <div className="max-h-32 overflow-y-auto rounded-lg border border-slate-200 bg-slate-50 p-3 text-xs text-slate-700 whitespace-pre-wrap">
              {status.releaseNotes.replace(/<[^>]+>/g, '')}
            </div>
          )}
        </div>

        <div className="flex flex-wrap items-center justify-end gap-2 border-t border-slate-200 bg-slate-50 px-5 py-3.5">
          <button
            type="button"
            onClick={onClose}
            className="min-h-[40px] rounded-xl border border-slate-300 bg-white px-4 text-sm font-semibold text-slate-700 hover:bg-slate-100"
          >
            Close
          </button>

          {status.state === 'available' && (
            <button
              type="button"
              onClick={() => void downloadDesktopUpdate()}
              className="min-h-[40px] inline-flex items-center gap-1.5 rounded-xl bg-sky-600 px-4 text-sm font-semibold text-white hover:bg-sky-700"
            >
              <Download className="w-4 h-4" />
              <span>Download Update</span>
            </button>
          )}

          {status.state === 'downloaded' && (
            <button
              type="button"
              onClick={() => void installDesktopUpdate()}
              className="min-h-[40px] inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-4 text-sm font-semibold text-white hover:bg-emerald-700"
            >
              <RotateCw className="w-4 h-4" />
              <span>Restart &amp; Install</span>
            </button>
          )}

          {status.state !== 'available' && status.state !== 'downloaded' && (
            <button
              type="button"
              disabled={isBusy}
              onClick={() => void checkForDesktopUpdates()}
              className="min-h-[40px] inline-flex items-center gap-1.5 rounded-xl bg-slate-900 px-4 text-sm font-semibold text-white hover:bg-slate-800 disabled:bg-slate-400"
            >
              <RefreshCw className={`w-4 h-4 ${isBusy ? 'animate-spin' : ''}`} />
              <span>{isBusy ? 'Working...' : 'Check for Updates'}</span>
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
