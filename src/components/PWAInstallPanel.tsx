import { useState } from 'react';
import { Smartphone, Download, WifiOff, X } from 'lucide-react';
import { useOnlineStatus, usePWAInstall } from '../hooks/usePWAInstall';
import { isDesktopApp } from '../utils/desktopBridge';

export function PWAInstallBanner() {
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();
  const [dismissed, setDismissed] = useState(false);
  const [showGuide, setShowGuide] = useState(false);

  if (isDesktopApp() || isInstalled || dismissed) {
    return null;
  }

  if (!isInstallable && !isIOS) {
    return null;
  }

  return (
    <div className="rounded-lg border border-sky-200 bg-sky-50/70 px-4 py-3 flex flex-wrap items-center justify-between gap-3">
      <div className="flex items-center gap-3">
        <Smartphone className="w-5 h-5 text-sky-700 shrink-0" aria-hidden="true" />
        <div className="text-sm text-slate-800">
          <span className="font-semibold">
            Install Geotechnical Installation Tool on this device
          </span>
          <span className="text-slate-600 ml-1.5">
            Run full-screen and log borehole readings offline in the field.
          </span>
        </div>
      </div>

      <div className="flex items-center gap-2 shrink-0">
        {isInstallable ? (
          <button
            type="button"
            onClick={install}
            className="min-h-[42px] inline-flex items-center gap-1.5 rounded-lg bg-sky-600 px-4 py-2 text-sm font-semibold text-white hover:bg-sky-700"
          >
            <Download className="w-4 h-4" aria-hidden="true" />
            <span>Install App</span>
          </button>
        ) : (
          <button
            type="button"
            onClick={() => setShowGuide((v) => !v)}
            className="min-h-[42px] inline-flex items-center gap-1.5 rounded-lg bg-sky-600 px-4 py-2 text-sm font-semibold text-white hover:bg-sky-700"
          >
            <Download className="w-4 h-4" aria-hidden="true" />
            <span>How to Install</span>
          </button>
        )}

        <button
          type="button"
          onClick={() => setDismissed(true)}
          aria-label="Dismiss install banner"
          className="min-h-[42px] min-w-[42px] inline-flex items-center justify-center rounded-lg text-slate-500 hover:text-slate-800"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      {showGuide && isIOS && (
        <div className="w-full pt-2 border-t border-sky-200 text-sm text-slate-700">
          In Safari, tap the <strong>Share</strong> icon and choose{' '}
          <strong>Add to Home Screen</strong>.
        </div>
      )}
    </div>
  );
}

export function PWAInstallCard() {
  const { isInstallable, isInstalled, isIOS, isAndroid, install } = usePWAInstall();

  if (isDesktopApp()) {
    return null;
  }

  return (
    <section className="rounded-lg border border-slate-200 bg-white p-5 space-y-3">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="space-y-1">
          <div className="flex items-center gap-2">
            <Smartphone className="w-4 h-4 text-sky-700" aria-hidden="true" />
            <h3 className="text-base font-semibold text-slate-900">
              Install on Android / Mobile Device (Offline App)
            </h3>
          </div>
          <p className="text-sm text-slate-600 max-w-2xl">
            Geotechnical Installation Tool is configured as an installable Progressive
            Web App (PWA) with offline caching. Once installed on your Android phone, it
            opens from your home screen like a native app and works offline in tunnels
            and field sites.
          </p>
        </div>

        {isInstalled ? (
          <span className="text-sm font-semibold text-emerald-700">
            Installed (Standalone Mode)
          </span>
        ) : isInstallable ? (
          <button
            type="button"
            onClick={install}
            className="min-h-[44px] inline-flex items-center gap-2 rounded-lg bg-sky-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-sky-700 shrink-0"
          >
            <Download className="w-4 h-4" aria-hidden="true" />
            <span>Install Geotechnical Installation Tool</span>
          </button>
        ) : null}
      </div>

      {!isInstalled && !isInstallable && (
        <div className="rounded-md border border-slate-200 bg-slate-50 px-4 py-3 text-sm text-slate-700 space-y-1.5">
          {isIOS ? (
            <p>
              <strong>iPhone / iPad (Safari):</strong> Tap the <strong>Share</strong>{' '}
              button in Safari&apos;s toolbar, then tap{' '}
              <strong>Add to Home Screen</strong>.
            </p>
          ) : isAndroid ? (
            <p>
              <strong>Android (Chrome):</strong> Tap Chrome&apos;s{' '}
              <strong>⋮ menu</strong> (top right) and select{' '}
              <strong>Install app</strong> or <strong>Add to Home screen</strong>.
            </p>
          ) : (
            <p>
              Open this app&apos;s HTTPS preview URL in <strong>Chrome on Android</strong>{' '}
              and tap <strong>Install App</strong> (or Chrome menu{' '}
              <strong>⋮ → Install app</strong>) to install it on your phone without
              Google Play.
            </p>
          )}
        </div>
      )}
    </section>
  );
}

export function OfflineBanner() {
  const isOnline = useOnlineStatus();
  if (isOnline) return null;

  return (
    <div
      role="status"
      className="flex items-center gap-2 rounded-lg border border-amber-300 bg-amber-50 px-4 py-2.5 text-sm font-medium text-amber-900"
    >
      <WifiOff className="w-4 h-4 shrink-0 text-amber-700" aria-hidden="true" />
      <span>
        Offline Mode — Readings are saved locally on this device and cached for offline
        use.
      </span>
    </div>
  );
}
