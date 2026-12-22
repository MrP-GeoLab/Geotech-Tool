import { useState } from 'react';
import {
  Download,
  Upload,
  FileSpreadsheet,
  Check,
  AlertCircle,
  RotateCcw,
} from 'lucide-react';
import { AppDatabase, DeltaUnit, Project } from '../types/extensometer';
import { exportProjectToExcel } from '../utils/excel';
import {
  exportDatabaseToJson,
  validateBackupJson,
} from '../utils/storage';
import { PWAInstallCard } from './PWAInstallPanel';
import { FirebaseCloudSyncCard } from './FirebaseCloudSyncCard';
import { APP_REVISION, APP_VERSION } from '../constants/version';

interface BackupSyncViewProps {
  database: AppDatabase;
  activeProject: Project | null;
  deltaUnit: DeltaUnit;
  onImportDatabase: (incoming: AppDatabase, mode: 'merge' | 'replace') => void;
  onResetToSample: () => void;
  onClearAll: () => void;
}

export function BackupSyncView({
  database,
  activeProject,
  deltaUnit,
  onImportDatabase,
  onResetToSample,
  onClearAll,
}: BackupSyncViewProps) {
  const [incomingDb, setIncomingDb] = useState<AppDatabase | null>(null);
  const [incomingFileName, setIncomingFileName] = useState<string | null>(null);
  const [importError, setImportError] = useState<string | null>(null);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [exportNotice, setExportNotice] = useState<{ ok: boolean; text: string } | null>(
    null
  );
  const [isExporting, setIsExporting] = useState(false);
  const [confirmClear, setConfirmClear] = useState(false);

  const totalBoreholes = database.projects.reduce(
    (acc, p) => acc + p.boreholes.length,
    0
  );
  const totalReadings = database.projects.reduce(
    (acc, p) => acc + p.boreholes.reduce((bAcc, b) => bAcc + b.readings.length, 0),
    0
  );

  const handleBackupFileChange = async (file: File) => {
    setImportError(null);
    setStatusMessage(null);
    setIncomingFileName(file.name);

    try {
      const text = await file.text();
      const validated = validateBackupJson(text);
      if (!validated) {
        setIncomingDb(null);
        setImportError(
          'Invalid backup file. Choose a JSON backup exported from Geotechnical Installation Tool.'
        );
        return;
      }
      setIncomingDb(validated);
    } catch {
      setIncomingDb(null);
      setImportError('Could not read the selected JSON file.');
    }
  };

  const applyImport = (mode: 'merge' | 'replace') => {
    if (!incomingDb) return;
    onImportDatabase(incomingDb, mode);
    const countP = incomingDb.projects.length;
    const countB = incomingDb.projects.reduce((a, p) => a + p.boreholes.length, 0);
    setStatusMessage(
      mode === 'merge'
        ? `Merged ${countP} projects and ${countB} boreholes from ${incomingFileName}.`
        : `Replaced workspace with ${countP} projects and ${countB} boreholes from ${incomingFileName}.`
    );
    setIncomingDb(null);
  };

  const incomingBoreholeCount = incomingDb
    ? incomingDb.projects.reduce((a, p) => a + p.boreholes.length, 0)
    : 0;
  const incomingReadingCount = incomingDb
    ? incomingDb.projects.reduce(
        (a, p) => a + p.boreholes.reduce((ba, b) => ba + b.readings.length, 0),
        0
      )
    : 0;

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 bg-white px-4 py-3.5">
        <div>
          <h1 className="text-lg sm:text-xl font-bold tracking-tight text-slate-900">
            Backup, Sync &amp; Device Transfer
          </h1>
          <p className="text-xs sm:text-sm text-slate-500">
            Back up projects to Firebase Cloud, export portable JSON backups, or
            install offline PWA
          </p>
        </div>
      </div>

      <FirebaseCloudSyncCard
        database={database}
        activeProject={activeProject}
        onImportDatabase={onImportDatabase}
      />

      <PWAInstallCard />

      {/* Device-to-Device Backup Export & Import */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        {/* Export */}
        <section className="rounded-lg border border-slate-200 bg-white p-5 flex flex-col justify-between space-y-4">
          <div className="space-y-2">
            <h2 className="text-base font-semibold text-slate-900">
              Export Data to Another Device
            </h2>
            <p className="text-sm text-slate-600">
              Download a portable JSON backup containing all projects, boreholes,
              casing depths, datum, M01/M02 readings, and field notes. Open that file on
              any other phone, tablet, or desktop to continue work seamlessly.
            </p>
            <div className="pt-2 text-sm font-mono tabular-nums text-slate-600">
              Current device storage: {database.projects.length} projects ·{' '}
              {totalBoreholes} boreholes · {totalReadings} readings
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-3 pt-2">
            <button
              type="button"
              onClick={async () => {
                setIsExporting(true);
                setExportNotice(null);
                try {
                  const res = await exportDatabaseToJson(database.projects);
                  setExportNotice({ ok: res.ok, text: res.message });
                } catch (err) {
                  setExportNotice({
                    ok: false,
                    text:
                      err instanceof Error
                        ? `Backup export failed: ${err.message}`
                        : 'Backup export failed.',
                  });
                } finally {
                  setIsExporting(false);
                }
              }}
              disabled={database.projects.length === 0 || isExporting}
              className="min-h-[44px] inline-flex items-center gap-2 rounded-lg bg-sky-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-sky-700 disabled:bg-slate-300"
            >
              <Download className="w-4 h-4" aria-hidden="true" />
              <span>{isExporting ? 'Exporting...' : 'Export All Data (.json)'}</span>
            </button>

            {activeProject && (
              <button
                type="button"
                onClick={async () => {
                  setIsExporting(true);
                  setExportNotice(null);
                  try {
                    const slug = activeProject.name
                      .replace(/[^a-zA-Z0-9_-]+/g, '_')
                      .replace(/_+/g, '_');
                    const res = await exportDatabaseToJson(
                      [activeProject],
                      `${slug || 'project'}-backup`
                    );
                    setExportNotice({ ok: res.ok, text: res.message });
                  } catch (err) {
                    setExportNotice({
                      ok: false,
                      text:
                        err instanceof Error
                          ? `Project backup failed: ${err.message}`
                          : 'Project backup failed.',
                    });
                  } finally {
                    setIsExporting(false);
                  }
                }}
                disabled={isExporting}
                className="min-h-[44px] inline-flex items-center gap-2 rounded-lg border border-sky-300 bg-sky-50 px-4 py-2.5 text-sm font-semibold text-sky-900 hover:bg-sky-100 disabled:opacity-50"
              >
                <Download className="w-4 h-4 text-sky-700" aria-hidden="true" />
                <span>Export Active Project (.json)</span>
              </button>
            )}

            {activeProject && (
              <button
                type="button"
                onClick={async () => {
                  setIsExporting(true);
                  setExportNotice(null);
                  try {
                    const res = await exportProjectToExcel(activeProject, deltaUnit);
                    setExportNotice({ ok: res.ok, text: res.message });
                  } catch (err) {
                    setExportNotice({
                      ok: false,
                      text:
                        err instanceof Error
                          ? `Excel export failed: ${err.message}`
                          : 'Excel export failed.',
                    });
                  } finally {
                    setIsExporting(false);
                  }
                }}
                disabled={isExporting}
                className="min-h-[44px] inline-flex items-center gap-2 rounded-lg border border-slate-300 bg-white px-4 py-2.5 text-sm font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50"
              >
                <FileSpreadsheet className="w-4 h-4 text-emerald-700" aria-hidden="true" />
                <span>Export Active Project Excel</span>
              </button>
            )}
          </div>

          {exportNotice && (
            <div
              className={`rounded-lg border px-3.5 py-2.5 text-sm ${
                exportNotice.ok
                  ? 'border-emerald-200 bg-emerald-50 text-emerald-900'
                  : 'border-amber-200 bg-amber-50 text-amber-900'
              }`}
            >
              {exportNotice.text}
            </div>
          )}
        </section>

        {/* Import */}
        <section className="rounded-lg border border-slate-200 bg-white p-5 space-y-4">
          <div className="space-y-1.5">
            <h2 className="text-base font-semibold text-slate-900">
              Import Backup from Another Device
            </h2>
            <p className="text-sm text-slate-600">
              Load a <span className="font-mono text-xs">.json</span> backup file
              exported from another device. Choose to merge new boreholes/readings with
              your existing data or replace everything.
            </p>
          </div>

          <label className="flex flex-col items-center justify-center rounded-lg border-2 border-dashed border-slate-300 bg-slate-50/70 px-4 py-6 text-center cursor-pointer hover:border-sky-500 hover:bg-sky-50/30 transition-colors">
            <Upload className="w-6 h-6 text-slate-400 mb-1.5" aria-hidden="true" />
            <span className="text-sm font-semibold text-slate-900">
              {incomingFileName ? `Loaded: ${incomingFileName}` : 'Select .json backup file'}
            </span>
            <input
              type="file"
              accept=".json,application/json,text/plain,application/octet-stream"
              className="sr-only"
              onChange={(e) => {
                const f = e.target.files?.[0];
                if (f) handleBackupFileChange(f);
                e.target.value = '';
              }}
            />
          </label>

          {importError && (
            <div className="flex items-start gap-2 rounded-lg border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-sm text-rose-900">
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
              <span>{importError}</span>
            </div>
          )}

          {statusMessage && (
            <div className="flex items-start gap-2 rounded-lg border border-emerald-200 bg-emerald-50 px-3.5 py-2.5 text-sm text-emerald-900">
              <Check className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
              <span>{statusMessage}</span>
            </div>
          )}

          {incomingDb && (
            <div className="rounded-lg border border-slate-200 bg-slate-50 p-3.5 space-y-3">
              <div className="text-sm text-slate-700 font-mono tabular-nums">
                Backup contains: {incomingDb.projects.length} projects ·{' '}
                {incomingBoreholeCount} boreholes · {incomingReadingCount} readings
              </div>
              <div className="flex flex-wrap items-center gap-2.5">
                <button
                  type="button"
                  onClick={() => applyImport('merge')}
                  className="min-h-[44px] rounded-lg bg-sky-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-sky-700"
                >
                  Merge with Existing Data
                </button>
                <button
                  type="button"
                  onClick={() => applyImport('replace')}
                  className="min-h-[44px] rounded-lg border border-slate-300 bg-white px-4 py-2.5 text-sm font-semibold text-slate-800 hover:bg-slate-100"
                >
                  Replace All Data
                </button>
              </div>
            </div>
          )}
        </section>
      </div>

      {/* Workspace Data Controls */}
      <section className="rounded-lg border border-slate-200 bg-white p-5 flex flex-wrap items-center justify-between gap-4">
        <div>
          <h3 className="text-base font-semibold text-slate-900">
            Workspace Storage · Geotechnical Installation Tool v{APP_VERSION} (Rev {APP_REVISION})
          </h3>
          <p className="text-sm text-slate-600 mt-0.5">
            All projects and readings are automatically saved locally in this browser.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <button
            type="button"
            onClick={onResetToSample}
            className="min-h-[44px] inline-flex items-center gap-2 rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-50"
          >
            <RotateCcw className="w-4 h-4" aria-hidden="true" />
            <span>Load Sample Survey</span>
          </button>

          {!confirmClear ? (
            <button
              type="button"
              onClick={() => setConfirmClear(true)}
              className="min-h-[44px] rounded-lg border border-rose-200 bg-white px-3.5 py-2 text-sm font-semibold text-rose-700 hover:bg-rose-50"
            >
              Clear All Local Data
            </button>
          ) : (
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setConfirmClear(false)}
                className="min-h-[44px] px-3 py-2 text-sm text-slate-600 hover:text-slate-900"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => {
                  onClearAll();
                  setConfirmClear(false);
                }}
                className="min-h-[44px] rounded-lg bg-rose-600 px-3.5 py-2 text-sm font-semibold text-white hover:bg-rose-700"
              >
                Confirm Clear
              </button>
            </div>
          )}
        </div>
      </section>
    </div>
  );
}
