import { AppSection } from '../types/extensometer';

export interface WorkspaceTabMeta {
  id: AppSection;
  label: string;
  description: string;
}

export const WORKSPACE_TABS: WorkspaceTabMeta[] = [
  {
    id: 'vwp',
    label: 'VWP Installation',
    description: 'Piezometer schematics, grout mix & site diary',
  },
  {
    id: 'installation',
    label: 'MagEx Installation',
    description: 'Extensometer borehole schematics, grout & diary',
  },
  {
    id: 'readings',
    label: 'MagEx Readings',
    description: 'Readings log, depth profile, graphs & Excel import',
  },
  {
    id: 'ipx',
    label: 'IPX Installation',
    description: 'Magnet Top/Bottom checks & spacing sketches',
  },
  {
    id: 'inclinometers',
    label: 'Inclinometers',
    description: 'Casing installation, grout calculator, manual probe CSV & IPI automation',
  },
  {
    id: 'strain_gauges',
    label: 'Strain Gauges',
    description: 'All 7 strain gauge types, installation drawings, photos & microstrain logs',
  },
  {
    id: 'crack_meters',
    label: 'Crack Meters',
    description: 'Tell-Tale optical scanner & movement history',
  },
  {
    id: 'manual_monitoring',
    label: 'Manual Monitoring',
    description: '3D Levelling, 3D Surveys & Tunnel Monitoring (3D/2D & convergence)',
  },
  {
    id: 'dcp_cbr',
    label: 'DCP to CBR',
    description: 'Dynamic Cone Penetrometer to CBR profile, breakpoints & reports',
  },
  {
    id: 'shift_report',
    label: 'Shift Report',
    description: 'Daily shift logs, crew, SHEQ & PDF/Word exports',
  },
  {
    id: 'project_reports',
    label: 'Project Reports',
    description: 'Weekly, monthly & post-survey PDF/Word report builder',
  },
  {
    id: 'reports',
    label: 'Saved Reports',
    description: 'Offline archive of exported PDFs, PNGs & workbooks',
  },
  {
    id: 'sensor_register',
    label: 'Installed Sensors',
    description: 'Master register of all installed sensors across projects with filters & quick jump',
  },
  {
    id: 'materials',
    label: 'Materials & Suppliers',
    description: 'Search verified suppliers, live prices, stock & manage site reorder lists',
  },
  {
    id: 'backup',
    label: 'Backup & Sync',
    description: 'JSON workspace backup, merge & project reset',
  },
  {
    id: 'changelog',
    label: 'Changelog',
    description: 'Version history & release notes',
  },
];

const HIDDEN_TABS_STORAGE_KEY = 'geotech_hidden_sections_v1';
const VALID_SECTION_IDS = new Set<AppSection>(WORKSPACE_TABS.map((t) => t.id));

export function loadHiddenSections(): Set<AppSection> {
  if (typeof window === 'undefined') return new Set();
  try {
    const raw = window.localStorage.getItem(HIDDEN_TABS_STORAGE_KEY);
    if (!raw) return new Set();
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return new Set();
    const filtered = parsed.filter(
      (item): item is AppSection =>
        typeof item === 'string' && VALID_SECTION_IDS.has(item as AppSection)
    );
    // Guarantee at least one workspace tab stays visible
    if (filtered.length >= WORKSPACE_TABS.length) {
      return new Set(filtered.filter((id) => id !== 'readings'));
    }
    return new Set(filtered);
  } catch {
    return new Set();
  }
}

export function saveHiddenSections(hidden: Set<AppSection>): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(
      HIDDEN_TABS_STORAGE_KEY,
      JSON.stringify(Array.from(hidden))
    );
  } catch {
    // Ignore storage quota / private mode errors
  }
}

export function getFirstVisibleSection(
  hidden: Set<AppSection>,
  preferred: AppSection = 'readings'
): AppSection {
  if (!hidden.has(preferred)) return preferred;
  const match = WORKSPACE_TABS.find((t) => !hidden.has(t.id));
  return match ? match.id : 'readings';
}
