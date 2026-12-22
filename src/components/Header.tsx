import {
  Menu,
  PanelLeftClose,
  PanelLeftOpen,
  Plus,
  RefreshCw,
} from 'lucide-react';
import {
  AppSection,
  AppView,
  InclinometerSubView,
  ManualMonitoringSubView,
} from '../types/extensometer';
import { APP_VERSION } from '../constants/version';
import { getFirstVisibleSection } from '../constants/workspaceTabs';
import { DesktopUpdateStatus, isDesktopApp } from '../utils/desktopBridge';
import { AndroidUpdateStatus, isAndroidApp } from '../utils/androidUpdater';

interface HeaderProps {
  activeSection: AppSection;
  activeView: AppView;
  activeManualMonitoringView?: ManualMonitoringSubView;
  activeInclinometerView?: InclinometerSubView;
  isSidebarOpen: boolean;
  onToggleSidebar: () => void;
  hiddenSections: Set<AppSection>;
  onSelectSection: (section: AppSection) => void;
  onSelectView: (view: AppView) => void;
  onStartNewReading: () => void;
  hasActiveBorehole: boolean;
  desktopUpdateStatus?: DesktopUpdateStatus | null;
  onOpenDesktopUpdates?: () => void;
  androidUpdateStatus?: AndroidUpdateStatus | null;
  onOpenAndroidUpdates?: () => void;
}

const SECTION_LABELS: Record<AppSection, string> = {
  sensor_register: 'Installed Sensors',
  materials: 'Materials & Suppliers',
  installation: 'MagEx Installation',
  vwp: 'VWP Installation',
  readings: 'MagEx Readings',
  ipx: 'IPX Installation',
  inclinometers: 'Inclinometers',
  strain_gauges: 'Strain Gauges',
  crack_meters: 'Crack Meters',
  manual_monitoring: 'Manual Monitoring',
  dcp_cbr: 'DCP to CBR',
  shift_report: 'Shift Report',
  project_reports: 'Project Reports',
  reports: 'Saved Reports',
  backup: 'Backup & Sync',
  changelog: 'Changelog',
};

const READINGS_SUBLABELS: Record<AppView, string> = {
  readings: 'Readings Log',
  profile: 'Depth Profile',
  graphs: 'Graphs',
  import: 'Import Excel',
};

export function Header({
  activeSection,
  activeView,
  activeManualMonitoringView = 'levelling',
  activeInclinometerView = 'installation',
  isSidebarOpen,
  onToggleSidebar,
  hiddenSections,
  onSelectSection,
  onSelectView,
  onStartNewReading,
  hasActiveBorehole,
  desktopUpdateStatus,
  onOpenDesktopUpdates,
  androidUpdateStatus,
  onOpenAndroidUpdates,
}: HeaderProps) {
  const currentTabText =
    activeSection === 'readings'
      ? `${SECTION_LABELS.readings} · ${READINGS_SUBLABELS[activeView]}`
      : activeSection === 'inclinometers'
      ? `${SECTION_LABELS.inclinometers} · ${
          activeInclinometerView === 'manual_surveys'
            ? 'Manual Probe & CSV'
            : activeInclinometerView === 'ipi_automation'
            ? 'IPI Automation'
            : 'Installation & Grout'
        }`
      : activeSection === 'manual_monitoring'
      ? `${SECTION_LABELS.manual_monitoring} · ${
          activeManualMonitoringView === 'surveys_3d'
            ? '3D Surveys'
            : activeManualMonitoringView === 'tunnel_monitoring'
            ? 'Tunnel Monitoring'
            : 'Levelling'
        }`
      : SECTION_LABELS[activeSection];

  const desktopMode = isDesktopApp();
  const androidMode = !desktopMode && isAndroidApp();

  const hasReadyDesktopUpdate =
    desktopUpdateStatus?.state === 'available' ||
    desktopUpdateStatus?.state === 'downloaded';

  const hasReadyAndroidUpdate =
    androidUpdateStatus?.state === 'available' ||
    androidUpdateStatus?.state === 'downloaded';

  return (
    <header className="sticky top-0 z-30 border-b border-slate-200 bg-white/95 backdrop-blur-sm">
      <div className="mx-auto flex min-h-[60px] max-w-[1440px] items-center justify-between gap-2 sm:gap-5 px-3 py-2 sm:px-6">
        <div className="flex items-center gap-1.5 sm:gap-2.5 min-w-0 flex-1 md:flex-initial">
          <button
            type="button"
            onClick={onToggleSidebar}
            title={isSidebarOpen ? 'Hide Menu' : 'Open Menu'}
            aria-label={isSidebarOpen ? 'Hide Menu' : 'Open Menu'}
            className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center gap-2 rounded-xl border border-slate-200 bg-slate-50 px-2.5 sm:px-3 text-sm font-semibold text-slate-800 hover:bg-slate-100 whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-600"
          >
            <Menu className="w-5 h-5 lg:hidden text-slate-700" aria-hidden="true" />
            {isSidebarOpen ? (
              <PanelLeftClose className="hidden lg:block w-4 h-4 text-slate-700" aria-hidden="true" />
            ) : (
              <PanelLeftOpen className="hidden lg:block w-4 h-4 text-slate-700" aria-hidden="true" />
            )}
            <span className="hidden sm:inline">Menu</span>
          </button>

          <button
            type="button"
            onClick={() => {
              const target = getFirstVisibleSection(hiddenSections, 'readings');
              onSelectSection(target);
              if (target === 'readings') {
                onSelectView('readings');
              }
            }}
            className="inline-flex items-center gap-2 sm:gap-2.5 text-left min-w-0 flex-1 md:flex-initial focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-600 rounded-lg py-1 pr-1"
          >
            <img
              src="/assets/aistudio/Logo2_6e3aa37c.jpg"
              alt="Geotechnical Installation Tool logo"
              className="h-8 w-8 sm:h-9 sm:w-9 rounded-lg object-cover shrink-0 border border-slate-200"
            />
            <span className="flex flex-col leading-tight min-w-0">
              <span className="text-sm sm:text-base font-bold tracking-tight text-slate-900 leading-tight truncate">
                <span className="sm:hidden">Geotech Tool</span>
                <span className="hidden sm:inline">Geotechnical Installation Tool</span>
              </span>
              <span className="text-[11px] font-mono font-medium text-slate-500 leading-tight">
                v{APP_VERSION}
              </span>
            </span>
          </button>
        </div>

        <div className="hidden md:flex items-center justify-center min-w-0">
          <span className="text-sm font-semibold text-slate-600 truncate">
            {currentTabText}
          </span>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          {desktopMode && onOpenDesktopUpdates && (
            <button
              type="button"
              onClick={onOpenDesktopUpdates}
              title="Check for Windows software updates"
              className={`inline-flex min-h-[44px] items-center gap-1.5 rounded-xl border px-3 text-xs sm:text-sm font-semibold transition-colors whitespace-nowrap shrink-0 ${
                desktopUpdateStatus?.state === 'downloaded'
                  ? 'border-emerald-300 bg-emerald-50 text-emerald-900 hover:bg-emerald-100'
                  : desktopUpdateStatus?.state === 'available'
                  ? 'border-sky-300 bg-sky-50 text-sky-900 hover:bg-sky-100'
                  : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
              }`}
            >
              <RefreshCw
                className={`w-4 h-4 shrink-0 ${
                  desktopUpdateStatus?.state === 'checking' ||
                  desktopUpdateStatus?.state === 'downloading'
                    ? 'animate-spin'
                    : ''
                }`}
                aria-hidden="true"
              />
              <span>
                {desktopUpdateStatus?.state === 'downloaded'
                  ? 'Install Update'
                  : desktopUpdateStatus?.state === 'available'
                  ? `Update v${desktopUpdateStatus.availableVersion || ''}`
                  : desktopUpdateStatus?.state === 'downloading'
                  ? `${desktopUpdateStatus.percent ?? 0}%`
                  : 'Updates'}
              </span>
              {hasReadyDesktopUpdate && (
                <span className="h-2 w-2 rounded-full bg-sky-600" aria-hidden="true" />
              )}
            </button>
          )}

          {androidMode && onOpenAndroidUpdates && (
            <button
              type="button"
              onClick={onOpenAndroidUpdates}
              title="Check for Android app updates on GitHub"
              className={`inline-flex min-h-[44px] items-center gap-1.5 rounded-xl border px-3 text-xs sm:text-sm font-semibold transition-colors whitespace-nowrap shrink-0 ${
                androidUpdateStatus?.state === 'downloaded'
                  ? 'border-emerald-300 bg-emerald-50 text-emerald-900 hover:bg-emerald-100'
                  : androidUpdateStatus?.state === 'available'
                  ? 'border-sky-300 bg-sky-50 text-sky-900 hover:bg-sky-100'
                  : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
              }`}
            >
              <RefreshCw
                className={`w-4 h-4 shrink-0 ${
                  androidUpdateStatus?.state === 'checking' ||
                  androidUpdateStatus?.state === 'downloading'
                    ? 'animate-spin'
                    : ''
                }`}
                aria-hidden="true"
              />
              <span>
                {androidUpdateStatus?.state === 'available'
                  ? `Update v${androidUpdateStatus.availableVersion || ''}`
                  : androidUpdateStatus?.state === 'downloaded'
                  ? 'APK Ready'
                  : 'Updates'}
              </span>
              {hasReadyAndroidUpdate && (
                <span className="h-2 w-2 rounded-full bg-sky-600" aria-hidden="true" />
              )}
            </button>
          )}

          {activeSection !== 'sensor_register' &&
            activeSection !== 'materials' &&
            activeSection !== 'vwp' &&
            activeSection !== 'inclinometers' &&
            activeSection !== 'strain_gauges' &&
            activeSection !== 'crack_meters' &&
            activeSection !== 'manual_monitoring' &&
            activeSection !== 'dcp_cbr' &&
            activeSection !== 'shift_report' &&
            activeSection !== 'project_reports' &&
            activeSection !== 'reports' &&
            activeSection !== 'backup' &&
            activeSection !== 'changelog' && (
            <button
              type="button"
              onClick={onStartNewReading}
              disabled={!hasActiveBorehole}
              title={
                hasActiveBorehole
                  ? 'Add manual reading for MagEx borehole'
                  : 'Manual readings are only available for MagEx boreholes'
              }
              className="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl bg-sky-600 px-3 sm:px-4 text-xs sm:text-sm font-semibold text-white transition-colors hover:bg-sky-700 active:scale-[0.98] disabled:cursor-not-allowed disabled:bg-slate-300 whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-600 focus-visible:ring-offset-2"
            >
              <Plus className="w-4 h-4 shrink-0" aria-hidden="true" />
              <span>New Reading</span>
            </button>
          )}
        </div>
      </div>
    </header>
  );
}
