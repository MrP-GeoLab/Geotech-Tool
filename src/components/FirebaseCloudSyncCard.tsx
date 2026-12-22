import { FormEvent, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  Cloud,
  CloudDownload,
  CloudOff,
  CloudUpload,
  Eye,
  EyeOff,
  Info,
  KeyRound,
  Loader2,
  LogIn,
  LogOut,
  Mail,
  RefreshCw,
  ShieldCheck,
  Trash2,
  UserPlus,
} from 'lucide-react';
import { AppDatabase, Project } from '../types/extensometer';
import { useFirebaseSync } from '../contexts/FirebaseContext';
import { ProjectModuleId } from '../utils/firebaseSync';
import { isDesktopApp } from '../utils/desktopBridge';
import { isAndroidApp } from '../utils/androidUpdater';

interface FirebaseCloudSyncCardProps {
  database: AppDatabase;
  activeProject: Project | null;
  onImportDatabase: (incoming: AppDatabase, mode: 'merge' | 'replace') => void;
}

const MODULE_LABELS: Record<ProjectModuleId, string> = {
  boreholes: 'MagEx / VWP / IPX',
  shift_reports: 'Shift Reports',
  crack_meters: 'Crack Meters',
  levelling: 'Levelling',
  survey3d: '3D Surveys',
  dcp: 'DCP to CBR',
  tunnel: 'Tunnel Monitoring',
  inclinometers: 'Inclinometers',
  strain_gauges: 'Strain Gauges',
};

function formatSyncTimestamp(iso: string | null): string {
  if (!iso) return 'Not backed up yet';
  try {
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return iso;
    return d.toLocaleString(undefined, {
      year: 'numeric',
      month: 'short',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
    });
  } catch {
    return iso;
  }
}

export function FirebaseCloudSyncCard({
  database,
  activeProject,
  onImportDatabase,
}: FirebaseCloudSyncCardProps) {
  const {
    user,
    authReady,
    isEmailVerified,
    isOnline,
    isBusy,
    busyAction,
    autoBackupEnabled,
    pendingOfflineSync,
    lastSyncedAtIso,
    cloudProjects,
    notice,
    signInWithGoogle,
    signInWithEmail,
    registerWithEmail,
    sendPasswordReset,
    resendVerificationEmail,
    refreshEmailVerification,
    signOutFromCloud,
    setAutoBackupEnabled,
    refreshCloudProjects,
    backupAllProjects,
    backupProject,
    restoreFromCloud,
    deleteFromCloud,
  } = useFirebaseSync();

  const [confirmReplaceAll, setConfirmReplaceAll] = useState(false);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [authMode, setAuthMode] = useState<'signin' | 'register'>('signin');
  const [emailInput, setEmailInput] = useState('');
  const [passwordInput, setPasswordInput] = useState('');
  const [nameInput, setNameInput] = useState('');
  const [showPassword, setShowPassword] = useState(false);

  const isStandaloneShell = isDesktopApp() || isAndroidApp();

  const handleEmailAuthSubmit = (e: FormEvent) => {
    e.preventDefault();
    if (authMode === 'register') {
      void registerWithEmail(emailInput, passwordInput, nameInput);
    } else {
      void signInWithEmail(emailInput, passwordInput);
    }
  };

  return (
    <section className="rounded-xl border border-slate-200 bg-white overflow-hidden">
      {/* Header Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 bg-slate-50/70 px-5 py-4">
        <div className="flex items-start gap-3">
          <div className="rounded-lg bg-sky-600 p-2 text-white shrink-0">
            {isOnline ? (
              <Cloud className="w-5 h-5" aria-hidden="true" />
            ) : (
              <CloudOff className="w-5 h-5" aria-hidden="true" />
            )}
          </div>
          <div>
            <h2 className="text-base font-bold text-slate-900">
              Firebase Cloud Backup &amp; Sync
            </h2>
            <p className="text-xs sm:text-sm text-slate-600">
              Back up projects to your private cloud account and restore across
              devices. Local storage remains primary so Android &amp; web run
              100% offline.
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2 text-xs font-medium">
          <span
            className={`inline-flex items-center gap-1.5 rounded-md border px-2.5 py-1 ${
              isOnline
                ? 'border-emerald-200 bg-emerald-50 text-emerald-800'
                : 'border-amber-200 bg-amber-50 text-amber-900'
            }`}
          >
            <span
              className={`h-2 w-2 rounded-full ${
                isOnline ? 'bg-emerald-500' : 'bg-amber-500'
              }`}
            />
            {isOnline ? 'Online' : 'Offline Mode (Local Safe)'}
          </span>
        </div>
      </div>

      <div className="p-5 space-y-5">
        {/* Offline-First Guarantee Strip */}
        <div className="flex items-start gap-2.5 rounded-lg border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-xs sm:text-sm text-slate-700">
          <ShieldCheck
            className="w-4 h-4 text-sky-700 shrink-0 mt-0.5"
            aria-hidden="true"
          />
          <span>
            <strong>Offline-First Field Storage:</strong> Every reading,
            borehole log, tunnel survey, DCP test, and shift report saves
            instantly on your device first. Cloud sync never blocks offline
            Android or underground operation.
          </span>
        </div>

        {/* Auth & Account Bar */}
        {!authReady ? (
          <div className="flex items-center gap-2 text-sm text-slate-500 py-2">
            <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />
            <span>Checking cloud session…</span>
          </div>
        ) : !user ? (
          <div className="rounded-lg border border-slate-200 bg-white p-4 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="space-y-0.5">
                <div className="text-sm font-semibold text-slate-900">
                  Optional Cloud Sync Account
                </div>
                <p className="text-xs text-slate-600">
                  Sign in with Email &amp; Password to sync projects across Windows, Android, and Web. Every user&apos;s data stays private to their own account.
                </p>
              </div>
              <div className="inline-flex rounded-lg border border-slate-200 bg-slate-100 p-0.5">
                <button
                  type="button"
                  onClick={() => setAuthMode('signin')}
                  className={`rounded-md px-3 py-1.5 text-xs font-semibold transition-colors ${
                    authMode === 'signin'
                      ? 'bg-white text-slate-900 shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  Sign In
                </button>
                <button
                  type="button"
                  onClick={() => setAuthMode('register')}
                  className={`rounded-md px-3 py-1.5 text-xs font-semibold transition-colors ${
                    authMode === 'register'
                      ? 'bg-white text-slate-900 shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  Create Account
                </button>
              </div>
            </div>

            <form onSubmit={handleEmailAuthSubmit} className="space-y-3">
              <div
                className={`grid grid-cols-1 gap-2.5 ${
                  authMode === 'register' ? 'sm:grid-cols-3' : 'sm:grid-cols-2'
                }`}
              >
                {authMode === 'register' && (
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">
                      Your Name (optional)
                    </label>
                    <input
                      type="text"
                      autoComplete="name"
                      value={nameInput}
                      onChange={(e) => setNameInput(e.target.value)}
                      placeholder="e.g. Alex Smith"
                      disabled={isBusy || !isOnline}
                      className="w-full min-h-[42px] rounded-lg border border-slate-300 bg-white px-3 text-sm text-slate-900 focus:border-sky-600 focus:outline-none disabled:bg-slate-50"
                    />
                  </div>
                )}

                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Email Address
                  </label>
                  <input
                    type="email"
                    required
                    autoComplete="email"
                    value={emailInput}
                    onChange={(e) => setEmailInput(e.target.value)}
                    placeholder="name@company.com"
                    disabled={isBusy || !isOnline}
                    className="w-full min-h-[42px] rounded-lg border border-slate-300 bg-white px-3 text-sm text-slate-900 focus:border-sky-600 focus:outline-none disabled:bg-slate-50"
                  />
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Password
                  </label>
                  <div className="relative">
                    <input
                      type={showPassword ? 'text' : 'password'}
                      required
                      minLength={6}
                      autoComplete={
                        authMode === 'register' ? 'new-password' : 'current-password'
                      }
                      value={passwordInput}
                      onChange={(e) => setPasswordInput(e.target.value)}
                      placeholder={
                        authMode === 'register' ? 'Min 6 characters' : 'Your password'
                      }
                      disabled={isBusy || !isOnline}
                      className="w-full min-h-[42px] rounded-lg border border-slate-300 bg-white pl-3 pr-10 text-sm text-slate-900 focus:border-sky-600 focus:outline-none disabled:bg-slate-50"
                    />
                    <button
                      type="button"
                      onClick={() => setShowPassword((v) => !v)}
                      aria-label={showPassword ? 'Hide password' : 'Show password'}
                      className="absolute inset-y-0 right-0 flex items-center px-2.5 text-slate-500 hover:text-slate-800"
                    >
                      {showPassword ? (
                        <EyeOff className="w-4 h-4" aria-hidden="true" />
                      ) : (
                        <Eye className="w-4 h-4" aria-hidden="true" />
                      )}
                    </button>
                  </div>
                </div>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2.5 pt-1">
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="submit"
                    disabled={isBusy || !isOnline}
                    className="min-h-[42px] inline-flex items-center gap-2 rounded-lg bg-sky-700 px-4 py-2 text-sm font-semibold text-white hover:bg-sky-800 disabled:bg-slate-300"
                  >
                    {isBusy ? (
                      <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />
                    ) : authMode === 'register' ? (
                      <UserPlus className="w-4 h-4" aria-hidden="true" />
                    ) : (
                      <Mail className="w-4 h-4" aria-hidden="true" />
                    )}
                    <span>
                      {!isOnline
                        ? 'Reconnect to Sign In'
                        : isBusy
                          ? busyAction || 'Working…'
                          : authMode === 'register'
                            ? 'Create Cloud Account'
                            : 'Sign In with Email'}
                    </span>
                  </button>

                  {authMode === 'signin' && (
                    <button
                      type="button"
                      onClick={() => void sendPasswordReset(emailInput)}
                      disabled={isBusy || !isOnline}
                      className="min-h-[42px] inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50"
                    >
                      <KeyRound className="w-3.5 h-3.5" aria-hidden="true" />
                      <span>Forgot / Set Password</span>
                    </button>
                  )}
                </div>

                {!isStandaloneShell && (
                  <button
                    type="button"
                    onClick={() => void signInWithGoogle()}
                    disabled={isBusy || !isOnline}
                    className="min-h-[42px] inline-flex items-center gap-2 rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-xs sm:text-sm font-semibold text-slate-800 hover:bg-slate-50 disabled:opacity-50"
                  >
                    <LogIn className="w-4 h-4" aria-hidden="true" />
                    <span>Continue with Google</span>
                  </button>
                )}
              </div>
            </form>
          </div>
        ) : !isEmailVerified ? (
          <div className="rounded-lg border border-amber-300 bg-amber-50 p-4 space-y-3">
            <div className="flex items-start gap-2.5">
              <Mail className="w-5 h-5 text-amber-700 shrink-0 mt-0.5" aria-hidden="true" />
              <div className="space-y-1 min-w-0">
                <div className="text-sm font-bold text-amber-950">
                  Verify your email to unlock Cloud Sync
                </div>
                <p className="text-xs sm:text-sm text-amber-900">
                  Signed in as <strong className="font-mono">{user.email}</strong>. Open the
                  verification email in your inbox (check spam/junk too) and click the link, then
                  click <strong>I&apos;ve Verified — Continue</strong> below. Your local offline
                  projects continue working normally in the meantime.
                </p>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => void refreshEmailVerification()}
                disabled={isBusy || !isOnline}
                className="min-h-[40px] inline-flex items-center gap-1.5 rounded-lg bg-amber-700 px-3.5 py-2 text-xs sm:text-sm font-semibold text-white hover:bg-amber-800 disabled:bg-slate-300"
              >
                {isBusy ? (
                  <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />
                ) : (
                  <CheckCircle2 className="w-4 h-4" aria-hidden="true" />
                )}
                <span>I&apos;ve Verified — Continue</span>
              </button>

              <button
                type="button"
                onClick={() => void resendVerificationEmail()}
                disabled={isBusy || !isOnline}
                className="min-h-[40px] inline-flex items-center gap-1.5 rounded-lg border border-amber-300 bg-white px-3 py-2 text-xs sm:text-sm font-semibold text-amber-900 hover:bg-amber-100/60 disabled:opacity-50"
              >
                <RefreshCw className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Resend Verification Email</span>
              </button>

              <button
                type="button"
                onClick={() => void signOutFromCloud()}
                disabled={isBusy}
                className="min-h-[40px] inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs sm:text-sm font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50"
              >
                <LogOut className="w-4 h-4" aria-hidden="true" />
                <span>Sign Out</span>
              </button>
            </div>
          </div>
        ) : (
          <div className="space-y-4">
            {/* Signed-In Account Summary + Auto-Backup Toggle */}
            <div className="flex flex-wrap items-center justify-between gap-4 rounded-lg border border-slate-200 bg-slate-50/70 p-4">
              <div className="space-y-0.5 min-w-0">
                <div className="text-sm font-semibold text-slate-900 truncate">
                  {user.displayName || 'Google Account'}
                </div>
                <div className="text-xs font-mono text-slate-600 truncate">
                  {user.email}
                </div>
                <div className="text-xs text-slate-500 pt-0.5">
                  Last cloud backup:{' '}
                  <span className="font-mono text-slate-700">
                    {formatSyncTimestamp(lastSyncedAtIso)}
                  </span>
                  {pendingOfflineSync && (
                    <span className="ml-2 text-amber-700 font-medium">
                      · Changes queued for reconnect
                    </span>
                  )}
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-3">
                <label className="inline-flex items-center gap-2 cursor-pointer select-none rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs sm:text-sm font-medium text-slate-800">
                  <input
                    type="checkbox"
                    checked={autoBackupEnabled}
                    onChange={(e) => void setAutoBackupEnabled(e.target.checked)}
                    className="h-4 w-4 rounded border-slate-300 text-sky-600 focus:ring-sky-500"
                  />
                  <span>Auto-backup when online</span>
                </label>

                <button
                  type="button"
                  onClick={() => void signOutFromCloud()}
                  disabled={isBusy}
                  className="min-h-[40px] inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs sm:text-sm font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50"
                >
                  <LogOut className="w-4 h-4" aria-hidden="true" />
                  <span>Sign Out</span>
                </button>
              </div>
            </div>

            {/* Primary Backup & Restore Actions */}
            <div className="flex flex-wrap items-center gap-2.5">
              <button
                type="button"
                onClick={() => void backupAllProjects(database.projects)}
                disabled={isBusy || !isOnline || database.projects.length === 0}
                className="min-h-[44px] inline-flex items-center gap-2 rounded-lg bg-sky-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-sky-700 disabled:bg-slate-300"
              >
                {isBusy ? (
                  <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />
                ) : (
                  <CloudUpload className="w-4 h-4" aria-hidden="true" />
                )}
                <span>
                  {isBusy && busyAction
                    ? busyAction
                    : `Back Up All (${database.projects.length})`}
                </span>
              </button>

              {activeProject && (
                <button
                  type="button"
                  onClick={() => void backupProject(activeProject)}
                  disabled={isBusy || !isOnline}
                  className="min-h-[44px] inline-flex items-center gap-2 rounded-lg border border-sky-200 bg-sky-50 px-3.5 py-2.5 text-sm font-semibold text-sky-900 hover:bg-sky-100 disabled:opacity-50"
                >
                  <CloudUpload className="w-4 h-4" aria-hidden="true" />
                  <span>Back Up Active Project</span>
                </button>
              )}

              <button
                type="button"
                onClick={() =>
                  void restoreFromCloud('merge', onImportDatabase)
                }
                disabled={isBusy || !isOnline || cloudProjects.length === 0}
                className="min-h-[44px] inline-flex items-center gap-2 rounded-lg border border-slate-300 bg-white px-3.5 py-2.5 text-sm font-semibold text-slate-800 hover:bg-slate-50 disabled:opacity-50"
              >
                <CloudDownload className="w-4 h-4 text-sky-700" aria-hidden="true" />
                <span>Restore &amp; Merge All</span>
              </button>

              {!confirmReplaceAll ? (
                <button
                  type="button"
                  onClick={() => setConfirmReplaceAll(true)}
                  disabled={isBusy || !isOnline || cloudProjects.length === 0}
                  className="min-h-[44px] rounded-lg border border-slate-300 bg-white px-3.5 py-2.5 text-sm font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50"
                >
                  Replace Local With Cloud
                </button>
              ) : (
                <div className="inline-flex items-center gap-2 rounded-lg border border-amber-300 bg-amber-50 px-3 py-1.5">
                  <span className="text-xs font-medium text-amber-900">
                    Overwrite local workspace?
                  </span>
                  <button
                    type="button"
                    onClick={() => setConfirmReplaceAll(false)}
                    className="text-xs font-semibold text-slate-600 hover:text-slate-900 px-2 py-1"
                  >
                    Cancel
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setConfirmReplaceAll(false);
                      void restoreFromCloud('replace', onImportDatabase);
                    }}
                    className="rounded-md bg-amber-600 px-2.5 py-1 text-xs font-semibold text-white hover:bg-amber-700"
                  >
                    Confirm Replace
                  </button>
                </div>
              )}

              <button
                type="button"
                onClick={() => void refreshCloudProjects()}
                disabled={isBusy || !isOnline}
                className="min-h-[44px] inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs sm:text-sm font-medium text-slate-600 hover:bg-slate-50 disabled:opacity-50"
              >
                <RefreshCw
                  className={`w-4 h-4 ${isBusy ? 'animate-spin' : ''}`}
                  aria-hidden="true"
                />
                <span>Refresh</span>
              </button>
            </div>

            {/* Cloud Projects List */}
            <div className="space-y-2.5">
              <div className="flex items-center justify-between">
                <h3 className="text-sm font-semibold text-slate-900">
                  Projects Backed Up in Firebase ({cloudProjects.length})
                </h3>
              </div>

              {cloudProjects.length === 0 ? (
                <div className="rounded-lg border border-dashed border-slate-300 bg-slate-50/50 px-4 py-5 text-center text-sm text-slate-500">
                  No projects backed up in your Firebase account yet. Click{' '}
                  <strong className="text-slate-700">Back Up All</strong> above
                  to create your first cloud snapshot.
                </div>
              ) : (
                <div className="divide-y divide-slate-200 rounded-lg border border-slate-200 bg-white">
                  {cloudProjects.map((proj) => (
                    <div
                      key={proj.id}
                      className="flex flex-wrap items-center justify-between gap-3 px-4 py-3"
                    >
                      <div className="min-w-0 space-y-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="text-sm font-semibold text-slate-900 truncate">
                            {proj.name}
                          </span>
                          {proj.client && (
                            <span className="text-xs text-slate-500 truncate">
                              · {proj.client}
                            </span>
                          )}
                        </div>
                        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs font-mono tabular-nums text-slate-600">
                          <span>{proj.boreholeCount} boreholes</span>
                          <span>{proj.readingCount} readings</span>
                          <span>Unit: {proj.unit}</span>
                          <span>
                            Synced: {formatSyncTimestamp(proj.updatedAtIso)}
                          </span>
                        </div>
                        {proj.moduleIds.length > 0 && (
                          <div className="text-xs text-slate-500">
                            Modules:{' '}
                            {proj.moduleIds
                              .map((m) => MODULE_LABELS[m] || m)
                              .join(', ')}
                            {proj.omittedMediaCount > 0 && (
                              <span className="ml-2 text-amber-700">
                                ({proj.omittedMediaCount} oversized media kept
                                local only)
                              </span>
                            )}
                          </div>
                        )}
                      </div>

                      <div className="flex items-center gap-2 shrink-0">
                        <button
                          type="button"
                          onClick={() =>
                            void restoreFromCloud(
                              'merge',
                              onImportDatabase,
                              proj.id
                            )
                          }
                          disabled={isBusy || !isOnline}
                          className="min-h-[36px] inline-flex items-center gap-1.5 rounded-md border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50"
                        >
                          <CloudDownload className="w-3.5 h-3.5 text-sky-700" aria-hidden="true" />
                          <span>Restore (Merge)</span>
                        </button>

                        {confirmDeleteId !== proj.id ? (
                          <button
                            type="button"
                            onClick={() => setConfirmDeleteId(proj.id)}
                            disabled={isBusy || !isOnline}
                            aria-label={`Delete ${proj.name} from cloud`}
                            className="min-h-[36px] inline-flex items-center justify-center rounded-md border border-rose-200 bg-white px-2.5 py-1.5 text-xs font-semibold text-rose-700 hover:bg-rose-50 disabled:opacity-50"
                          >
                            <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                          </button>
                        ) : (
                          <div className="inline-flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteId(null)}
                              className="px-2 py-1 text-xs text-slate-600 hover:text-slate-900"
                            >
                              Cancel
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                setConfirmDeleteId(null);
                                void deleteFromCloud(proj.id);
                              }}
                              className="rounded-md bg-rose-600 px-2.5 py-1 text-xs font-semibold text-white hover:bg-rose-700"
                            >
                              Delete
                            </button>
                          </div>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        )}

        {/* Sync Status Notice */}
        {notice && (
          <div
            className={`flex items-start gap-2 rounded-lg border px-3.5 py-2.5 text-sm ${
              notice.type === 'success'
                ? 'border-emerald-200 bg-emerald-50 text-emerald-900'
                : notice.type === 'warning'
                  ? 'border-amber-200 bg-amber-50 text-amber-900'
                  : notice.type === 'error'
                    ? 'border-rose-200 bg-rose-50 text-rose-900'
                    : 'border-sky-200 bg-sky-50 text-sky-900'
            }`}
          >
            {notice.type === 'success' ? (
              <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
            ) : notice.type === 'info' ? (
              <Info className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
            ) : (
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
            )}
            <span>{notice.text}</span>
          </div>
        )}
      </div>
    </section>
  );
}
