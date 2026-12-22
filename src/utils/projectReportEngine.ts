import { Project } from '../types/extensometer';
import {
  GroupedPositionEpochMeta,
  GroupedPositionGroup,
  GroupedPositionPointEpochCell,
  GroupedPositionPointRow,
  GroupedPositionTableSpec,
  ProjectReportCadence,
  ProjectReportContentFlags,
  ProjectReportCoverConfig,
  ProjectReportDraft,
  ProjectReportSectionKey,
  ReportChartSpec,
  ReportGroupSummaryItem,
  ReportKpiMetric,
  ReportLocationPlanLine,
  ReportLocationPlanPoint,
  ReportLocationPlanSpec,
  ReportPhotoItem,
  ReportScheduleRow,
  ReportSectionAvailability,
  ReportSectionDraft,
  ReportTableRow,
  ReportTableSpec,
  TellTaleCrosshairEpoch,
  TellTaleCrosshairGaugeSpec,
} from '../types/projectReport';
import {
  computeSessionOffsets,
  computeVwpHeadMh2o,
  findMagnetValue,
  formatDateTimeShort,
  formatDelta,
  getAdjustedPointValue,
  getUnifiedMagnetLabels,
  resolveVwpInitialReading,
  roundPrecision,
  sortReadingsChronologically,
} from './calculations';
import {
  computeSurveyDisplacements,
  getEffectiveBaselineSurvey,
  getPointLevelFromSurvey,
  sortSurveysChronologically,
} from './levellingUtils';
import {
  computeSurvey3dDisplacements,
  getEffectiveBaselineSurvey3d,
  getPointCoordFromEpoch,
  getPointMissingNoteFromEpoch,
  sortSurvey3dEpochsChronologically,
} from './survey3dUtils';
import { computeTunnelMonitoringState } from './tunnelUtils';
import { computeDcpAnalysis } from './dcpUtils';
import {
  computeIpiProfile,
  computeSingleSurveyProfile,
  evaluateInclinometerAlert,
  getEffectiveInclinometerAlerts,
  getEnabledInclinometerAlerts,
  isManualSurveyVisible,
  sortManualSurveysChronologically,
} from './inclinometerUtils';
import {
  computeStrainReading,
  sortStrainReadingsChronologically,
  STRAIN_GAUGE_CATALOG,
} from './strainGaugeUtils';

const CHART_COLORS = [
  '#008080',
  '#4F46E5',
  '#EA580C',
  '#64748B',
  '#2563EB',
  '#65A30D',
  '#0F766E',
  '#1E293B',
  '#9A3412',
  '#475569',
];

export const ALL_REPORT_SECTION_META: Array<{
  key: ProjectReportSectionKey;
  label: string;
  category: string;
}> = [
  {
    key: 'magex_readings',
    label: 'MagEx Monitoring Readings',
    category: 'Borehole Monitoring',
  },
  {
    key: 'magex_installations',
    label: 'MagEx Borehole Installations',
    category: 'Borehole Installation',
  },
  {
    key: 'vwp_installations',
    label: 'VWP Piezometer Installations',
    category: 'Borehole Installation',
  },
  {
    key: 'ipx_installations',
    label: 'IPX Magnet Spacing Checks',
    category: 'Borehole Installation',
  },
  {
    key: 'inclinometers',
    label: 'Inclinometers (Manual & IPI)',
    category: 'Borehole Monitoring',
  },
  {
    key: 'strain_gauges',
    label: 'Strain Gauges (VW / Foil / FBG)',
    category: 'Structural Monitoring',
  },
  {
    key: 'crack_meters',
    label: 'Tell-Tale Crack Meters',
    category: 'Structural Monitoring',
  },
  {
    key: 'levelling',
    label: 'Precise Levelling Monitoring',
    category: 'Manual Monitoring',
  },
  {
    key: 'surveys_3d',
    label: '3D Prism Surveys',
    category: 'Manual Monitoring',
  },
  {
    key: 'tunnel_monitoring',
    label: 'Tunnel Convergence Monitoring',
    category: 'Manual Monitoring',
  },
  {
    key: 'dcp_cbr',
    label: 'DCP to CBR Ground Testing',
    category: 'Ground Testing',
  },
  {
    key: 'shift_reports',
    label: 'Daily Shift Reports & SHEQ',
    category: 'Site Documentation',
  },
];

function toDateInputValue(date: Date): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

function parseDateSafe(iso: string | undefined | null): Date | null {
  if (!iso) return null;
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? null : d;
}

function formatShortDate(iso: string | undefined | null): string {
  const d = parseDateSafe(iso);
  if (!d) return iso || '—';
  return d.toLocaleDateString('en-GB', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  });
}

function formatSlashDate(iso: string | undefined | null): string {
  const d = parseDateSafe(iso);
  if (!d) return iso || '—';
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${pad(d.getDate())}/${pad(d.getMonth() + 1)}/${d.getFullYear()}`;
}

function formatShortSlashDate(iso: string | undefined | null): string {
  const d = parseDateSafe(iso);
  if (!d) return iso || '—';
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${pad(d.getDate())}/${pad(d.getMonth() + 1)}/${String(d.getFullYear()).slice(-2)}`;
}

function formatDotDate(iso: string | undefined | null): string {
  const d = parseDateSafe(iso);
  if (!d) return iso || '—';
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${pad(d.getDate())}.${pad(d.getMonth() + 1)}.${d.getFullYear()}`;
}

function formatOrdinal(n: number): string {
  if (n === 0) return 'Base';
  const mod100 = n % 100;
  if (mod100 >= 11 && mod100 <= 13) return `${n}th`;
  switch (n % 10) {
    case 1:
      return `${n}st`;
    case 2:
      return `${n}nd`;
    case 3:
      return `${n}rd`;
    default:
      return `${n}th`;
  }
}

function fmtMmInt(val: number | null | undefined): string {
  if (val === null || val === undefined || !Number.isFinite(val)) return '';
  const rounded = Math.round(val);
  return Object.is(rounded, -0) ? '0' : String(rounded);
}

function fmtFixed(val: number | null | undefined, digits: number): string {
  if (val === null || val === undefined || !Number.isFinite(val)) return '';
  return val.toFixed(digits);
}

function isMissingDestroyed(note: string | null | undefined): boolean {
  if (!note) return false;
  return /destroy|lost|removed|missing|gone/i.test(note);
}

function isMissingObstructed(note: string | null | undefined): boolean {
  if (!note) return false;
  return /obstruct|block|fence|scaffold|vegetation|access|hidden/i.test(note);
}

function maxIsoDate(dates: Array<string | undefined | null>): string | null {
  let best: Date | null = null;
  let bestIso: string | null = null;
  for (const raw of dates) {
    const d = parseDateSafe(raw);
    if (d && (!best || d.getTime() > best.getTime())) {
      best = d;
      bestIso = d.toISOString();
    }
  }
  return bestIso;
}

function isWithinPeriod(
  iso: string | undefined | null,
  fromDateStr: string,
  toDateStr: string,
  enabled: boolean
): boolean {
  if (!enabled) return true;
  const d = parseDateSafe(iso);
  if (!d) return true;
  const from = fromDateStr ? new Date(`${fromDateStr}T00:00:00`) : null;
  const to = toDateStr ? new Date(`${toDateStr}T23:59:59.999`) : null;
  if (from && !Number.isNaN(from.getTime()) && d.getTime() < from.getTime()) {
    return false;
  }
  if (to && !Number.isNaN(to.getTime()) && d.getTime() > to.getTime()) {
    return false;
  }
  return true;
}

function makeCadenceTitle(cadence: ProjectReportCadence, projectName: string): string {
  const prefix =
    cadence === 'weekly'
      ? 'Weekly Geotechnical Monitoring Report'
      : cadence === 'monthly'
        ? 'Monthly Geotechnical Monitoring Report'
        : 'Post-Survey Geotechnical Monitoring Report';
  return `${prefix} — ${projectName}`;
}

export function getSuggestedPeriodForCadence(
  project: Project,
  cadence: ProjectReportCadence
): { periodFrom: string; periodTo: string } {
  const availability = inspectProjectReportAvailability(project);
  const latestOverall = maxIsoDate(availability.map((a) => a.latestDateIso));
  const end = parseDateSafe(latestOverall) ?? new Date();
  const start = new Date(end.getTime());

  if (cadence === 'weekly') {
    start.setDate(start.getDate() - 7);
  } else if (cadence === 'monthly') {
    start.setDate(start.getDate() - 30);
  } else {
    // Post-survey defaults to single latest survey day
    start.setDate(start.getDate() - 1);
  }

  return {
    periodFrom: toDateInputValue(start),
    periodTo: toDateInputValue(end),
  };
}

export function inspectProjectReportAvailability(
  project: Project
): ReportSectionAvailability[] {
  const magexReadingBhs = project.boreholes.filter((b) => b.readings.length > 0);
  const magexReadingCount = magexReadingBhs.reduce(
    (sum, b) => sum + b.readings.length,
    0
  );
  const magexReadingDates = magexReadingBhs.flatMap((b) =>
    b.readings.map((r) => r.timestamp)
  );

  const magexInstBhs = project.boreholes.filter((b) => Boolean(b.installation));
  const vwpBhs = project.boreholes.filter((b) => Boolean(b.vwpInstallation));
  const ipxBhs = project.boreholes.filter((b) => Boolean(b.ipxInstallation));

  const crackMeters = project.tellTaleCrackMeters ?? [];
  const crackReadingCount = crackMeters.reduce(
    (sum, g) => sum + g.readings.length,
    0
  );

  const lev = project.levellingData;
  const levPoints = lev?.points.length ?? 0;
  const levSurveys = lev?.surveys.length ?? 0;

  const s3d = project.survey3dData;
  const s3dPoints = s3d?.points.length ?? 0;
  const s3dSurveys = s3d?.surveys.length ?? 0;

  const tun = project.tunnelData;
  const tunSections = tun?.sections.length ?? 0;
  const tunEpochs = tun?.epochs.length ?? 0;

  const dcpTests = project.dcpTests ?? [];
  const shiftReports = project.shiftReports ?? [];
  const inclinometers = project.inclinometers ?? [];
  const incManualCount = inclinometers.reduce(
    (sum, b) => sum + b.manualSurveys.length,
    0
  );
  const incIpiCount = inclinometers.reduce(
    (sum, b) => sum + (b.ipiConfig?.enabled ? b.ipiConfig.sensors.length : 0),
    0
  );
  const strainGauges = project.strainGauges ?? [];
  const strainReadingCount = strainGauges.reduce(
    (sum, g) => sum + g.readings.length,
    0
  );

  return [
    {
      key: 'magex_readings',
      label: 'MagEx Monitoring Readings',
      category: 'Borehole Monitoring',
      available: magexReadingBhs.length > 0,
      recordCount: magexReadingCount,
      summaryHint:
        magexReadingBhs.length > 0
          ? `${magexReadingBhs.length} borehole(s) · ${magexReadingCount} survey(s)`
          : 'No MagEx survey readings logged yet',
      latestDateIso: maxIsoDate(magexReadingDates),
    },
    {
      key: 'magex_installations',
      label: 'MagEx Borehole Installations',
      category: 'Borehole Installation',
      available: magexInstBhs.length > 0,
      recordCount: magexInstBhs.length,
      summaryHint:
        magexInstBhs.length > 0
          ? `${magexInstBhs.length} installed borehole(s)`
          : 'No MagEx installation designs saved',
      latestDateIso: maxIsoDate(
        magexInstBhs.map((b) => b.installation?.installationDate || b.installation?.updatedAt)
      ),
    },
    {
      key: 'vwp_installations',
      label: 'VWP Piezometer Installations',
      category: 'Borehole Installation',
      available: vwpBhs.length > 0,
      recordCount: vwpBhs.reduce(
        (sum, b) => sum + (b.vwpInstallation?.sensors.length ?? 0),
        0
      ),
      summaryHint:
        vwpBhs.length > 0
          ? `${vwpBhs.length} borehole(s) · ${vwpBhs.reduce(
              (sum, b) => sum + (b.vwpInstallation?.sensors.length ?? 0),
              0
            )} sensor tip(s)`
          : 'No VWP installations saved',
      latestDateIso: maxIsoDate(
        vwpBhs.map((b) => b.vwpInstallation?.installationDate || b.vwpInstallation?.updatedAt)
      ),
    },
    {
      key: 'ipx_installations',
      label: 'IPX Magnet Spacing Checks',
      category: 'Borehole Installation',
      available: ipxBhs.length > 0,
      recordCount: ipxBhs.length,
      summaryHint:
        ipxBhs.length > 0
          ? `${ipxBhs.length} IPX check(s)`
          : 'No IPX spacing checks logged',
      latestDateIso: maxIsoDate(ipxBhs.map((b) => b.ipxInstallation?.updatedAt)),
    },
    {
      key: 'inclinometers',
      label: 'Inclinometers (Manual & IPI)',
      category: 'Borehole Monitoring',
      available: inclinometers.length > 0,
      recordCount: incManualCount + incIpiCount || inclinometers.length,
      summaryHint:
        inclinometers.length > 0
          ? `${inclinometers.length} borehole(s) · ${incManualCount} survey(s)${incIpiCount > 0 ? ` · ${incIpiCount} IPI` : ''}`
          : 'No inclinometer boreholes logged',
      latestDateIso: maxIsoDate(
        inclinometers.flatMap((b) => [
          b.installation.installationDate,
          ...b.manualSurveys.map((s) => s.timestamp),
          ...(b.ipiConfig?.epochs.map((e) => e.timestamp) ?? []),
        ])
      ),
    },
    {
      key: 'strain_gauges',
      label: 'Strain Gauges (VW / Foil / FBG)',
      category: 'Structural Monitoring',
      available: strainGauges.length > 0,
      recordCount: strainReadingCount || strainGauges.length,
      summaryHint:
        strainGauges.length > 0
          ? `${strainGauges.length} gauge(s) · ${strainReadingCount} reading(s)`
          : 'No strain gauges recorded',
      latestDateIso: maxIsoDate(
        strainGauges.flatMap((g) => [
          g.installationDate,
          ...g.readings.map((r) => r.timestamp),
        ])
      ),
    },
    {
      key: 'crack_meters',
      label: 'Tell-Tale Crack Meters',
      category: 'Structural Monitoring',
      available: crackMeters.length > 0,
      recordCount: crackReadingCount || crackMeters.length,
      summaryHint:
        crackMeters.length > 0
          ? `${crackMeters.length} gauge(s) · ${crackReadingCount} reading(s)`
          : 'No crack meters configured',
      latestDateIso: maxIsoDate(
        crackMeters.flatMap((g) => [
          g.installationDate,
          ...g.readings.map((r) => r.timestamp),
        ])
      ),
    },
    {
      key: 'levelling',
      label: 'Precise Levelling Monitoring',
      category: 'Manual Monitoring',
      available: levPoints > 0 && levSurveys > 0,
      recordCount: levSurveys,
      summaryHint:
        levPoints > 0 || levSurveys > 0
          ? `${levPoints} point(s) · ${levSurveys} epoch(s)`
          : 'No levelling surveys logged',
      latestDateIso: maxIsoDate(lev?.surveys.map((s) => s.timestamp) ?? []),
    },
    {
      key: 'surveys_3d',
      label: '3D Prism Surveys',
      category: 'Manual Monitoring',
      available: s3dPoints > 0 && s3dSurveys > 0,
      recordCount: s3dSurveys,
      summaryHint:
        s3dPoints > 0 || s3dSurveys > 0
          ? `${s3dPoints} prism(s) · ${s3dSurveys} epoch(s)`
          : 'No 3D prism surveys logged',
      latestDateIso: maxIsoDate(s3d?.surveys.map((s) => s.timestamp) ?? []),
    },
    {
      key: 'tunnel_monitoring',
      label: 'Tunnel Convergence Monitoring',
      category: 'Manual Monitoring',
      available: tunSections > 0 && tunEpochs > 0,
      recordCount: tunEpochs,
      summaryHint:
        tunSections > 0 || tunEpochs > 0
          ? `${tun?.tunnels.length ?? 0} tunnel(s) · ${tunSections} section(s) · ${tunEpochs} epoch(s)`
          : 'No tunnel monitoring data logged',
      latestDateIso: maxIsoDate(tun?.epochs.map((e) => e.timestamp) ?? []),
    },
    {
      key: 'dcp_cbr',
      label: 'DCP to CBR Ground Testing',
      category: 'Ground Testing',
      available: dcpTests.length > 0,
      recordCount: dcpTests.length,
      summaryHint:
        dcpTests.length > 0
          ? `${dcpTests.length} DCP test(s)`
          : 'No DCP to CBR tests recorded',
      latestDateIso: maxIsoDate(dcpTests.map((t) => t.testDate)),
    },
    {
      key: 'shift_reports',
      label: 'Daily Shift Reports & SHEQ',
      category: 'Site Documentation',
      available: shiftReports.length > 0,
      recordCount: shiftReports.length,
      summaryHint:
        shiftReports.length > 0
          ? `${shiftReports.length} shift report(s)`
          : 'No shift reports saved',
      latestDateIso: maxIsoDate(shiftReports.map((s) => s.date)),
    },
  ];
}

export function createDefaultCoverConfig(
  project: Project,
  cadence: ProjectReportCadence = 'post_survey'
): ProjectReportCoverConfig {
  const { periodFrom, periodTo } = getSuggestedPeriodForCadence(project, cadence);
  const today = toDateInputValue(new Date());
  const code =
    project.name
      .replace(/[^a-zA-Z0-9]+/g, '')
      .slice(0, 6)
      .toUpperCase() || 'PRJ';

  const has3d = (project.survey3dData?.points.length ?? 0) > 0 && (project.survey3dData?.surveys.length ?? 0) > 0;
  const hasLev = (project.levellingData?.points.length ?? 0) > 0 && (project.levellingData?.surveys.length ?? 0) > 0;
  const hasCrack = (project.tellTaleCrackMeters?.length ?? 0) > 0;
  const hasOther =
    project.boreholes.some((b) => b.readings.length > 0 || b.installation || b.vwpInstallation || b.ipxInstallation) ||
    (project.tunnelData?.epochs.length ?? 0) > 0 ||
    (project.dcpTests?.length ?? 0) > 0;

  const isManualSurveyHeavy = has3d || hasLev || (hasCrack && !hasOther);
  const templateStyle = isManualSurveyHeavy ? 'manual_survey' : 'standard';

  const surveyCount = has3d
    ? Math.max(0, (project.survey3dData?.surveys.length ?? 1) - 1)
    : hasLev
      ? Math.max(0, (project.levellingData?.surveys.length ?? 1) - 1)
      : hasCrack
        ? Math.max(
            0,
            Math.max(
              ...(project.tellTaleCrackMeters ?? []).map((g) => g.readings.length),
              1
            ) - 1
          )
        : 0;

  const setNumPad = String(Math.max(1, surveyCount)).padStart(2, '0');
  const jobNumber =
    project.shiftReports?.find((s) => s.jobNumber?.trim())?.jobNumber.trim() ||
    code.slice(0, 3);

  const s3dTriggers = [...(project.survey3dData?.triggers ?? [])].sort(
    (a, b) => a.thresholdMm - b.thresholdMm
  );
  const levTriggers = [...(project.levellingData?.heatmap.triggers ?? [])].sort(
    (a, b) => a.thresholdMm - b.thresholdMm
  );
  const refTriggers = s3dTriggers.length >= 3 ? s3dTriggers : levTriggers;
  const activePosTriggers = refTriggers.filter((t) => t.thresholdMm > 0);
  const triggerLimits =
    activePosTriggers.length >= 3
      ? {
          green: `±${activePosTriggers[0].thresholdMm} mm`,
          amber: `±${activePosTriggers[1].thresholdMm} mm`,
          red: `±${activePosTriggers[2].thresholdMm} mm`,
        }
      : {
          green: 'To be confirmed by the client',
          amber: 'To be confirmed by the client',
          red: 'To be confirmed by the client',
        };

  const latestEpochDate = has3d
    ? maxIsoDate(project.survey3dData?.surveys.map((s) => s.timestamp) ?? [])
    : hasLev
      ? maxIsoDate(project.levellingData?.surveys.map((s) => s.timestamp) ?? [])
      : null;

  const defaultTitle =
    templateStyle === 'manual_survey'
      ? has3d && !hasCrack
        ? 'Settlement Monitoring Survey Report'
        : 'Movement Monitoring Survey Report'
      : makeCadenceTitle(cadence, project.name);

  const defaultRef =
    templateStyle === 'manual_survey'
      ? `${jobNumber}-SUR-REP-${setNumPad}-00`
      : `GEO-${code}-${cadence === 'weekly' ? 'WK' : cadence === 'monthly' ? 'MO' : 'SV'}-${today.replace(/-/g, '')}`;

  const defaultStatus =
    templateStyle === 'manual_survey'
      ? surveyCount > 0
        ? `Issued following Survey ${setNumPad}`
        : 'Issued following Baseline Survey'
      : 'Issued for Review';

  const defaultSurveyor =
    project.survey3dData?.surveys.slice().reverse().find((s) => s.operator?.trim())?.operator?.trim() ||
    project.levellingData?.surveys.slice().reverse().find((s) => s.operator?.trim())?.operator?.trim() ||
    project.shiftReports?.find((s) => s.completedBy?.trim())?.completedBy?.trim() ||
    '';

  const s3dGroups = new Set(
    (project.survey3dData?.points ?? []).map((p) => (p.setName || '').trim()).filter(Boolean)
  );
  const survey3dChartMode = s3dGroups.size >= 2 ? 'by_group' : 'split_components';

  return {
    templateStyle,
    survey3dChartMode,
    title: defaultTitle,
    subtitle:
      templateStyle === 'manual_survey'
        ? ''
        : cadence === 'weekly'
          ? 'Weekly Instrumentation & Deformation Review'
          : cadence === 'monthly'
            ? 'Monthly Performance Summary & Engineering Assessment'
            : 'Single-Survey Verification & Trigger Check',
    cadence,
    reportRef: defaultRef,
    revision: '00',
    documentStatus: defaultStatus,
    jobNumber,
    companyName: 'UnEarthed Geotechnical Associates Ltd',
    siteLocation: project.name,
    periodFrom,
    periodTo,
    filterByPeriod: false,
    issueDate: today,
    clientName: project.client || '',
    contractName: project.name,
    preparedBy: defaultSurveyor,
    checkedBy: '',
    approvedBy: '',
    preparedBySignatureDataUrl: null,
    documentHistory: [
      {
        id: 'hist-0',
        revision: '00',
        date: formatSlashDate(today),
        preparedBy: defaultSurveyor || '—',
        status: defaultStatus,
      },
    ],
    surveyAccuracyNote: 'Absolute accuracy of horizontal readings: ±2mm',
    crackAccuracyNote: 'Absolute accuracy of horizontal and vertical readings: ±1mm',
    triggerLimits,
    equipmentSpecs: [
      {
        id: 'eq-ts',
        instrument: 'Total Station:',
        model: 'Trimble S9 0.5" Motorised Total Station',
        specs:
          'Angular Standard Deviation +/- 0.5"arc\nDistance Standard Deviation +/-1.0 mm + 2 ppm Prism / +/-2.0 mm + 2 ppm DR\nAbsolute accuracy of horizontal readings: ±2mm',
      },
      {
        id: 'eq-gnss',
        instrument: 'GNSS:',
        model: 'Trimble R12i',
        specs: 'TIP positioning performance RTK + 3mm + 0.15mm/° tilt',
      },
    ],
    scheduleNotes: [
      'Monitoring results are given as tabulated differences',
      'Differences are in millimetres',
      'The control is specific to the monitoring',
      'Tabulated data is given in millimetres, graphical data is given to 0.1mm',
    ],
    instrumentationInstalledNotes: [
      'Please read the information below in conjunction with the graphs, tables and drawings provided within this report.',
      'Monitoring prisms, targets and gauges are installed at key locations on site.',
      'All previous readings are included within this report for trend comparison.',
    ],
    summarySetHeading:
      surveyCount > 0
        ? `Summary of Results : Set ${setNumPad}${latestEpochDate ? ` Recorded ${formatShortDate(latestEpochDate)}` : ''}`
        : `Summary of Results${latestEpochDate ? ` : Recorded ${formatShortDate(latestEpochDate)}` : ''}`,
    useDefaultLogo: true,
    customLogoDataUrl: null,
  };
}

export function createDefaultContentFlags(): ProjectReportContentFlags {
  return {
    includeFrontCover: true,
    includeTableOfContents: false,
    includeSurveySchedule: true,
    includeExecutiveSummary: true,
    includeKpiSummary: false,
    includeTriggerLimits: true,
    includeEquipmentSpecs: true,
    includeDataTables: true,
    includeGraphs: true,
    includeLocationPlans: true,
    includeBaselineImages: true,
    includeRecommendations: false,
    includeSitePhotos: true,
    includeSignOff: false,
  };
}

export function buildSurveyScheduleRows(
  project: Project,
  selectedKeys: Record<ProjectReportSectionKey, boolean>
): ReportScheduleRow[] {
  const weatherByDate = new Map<string, string>();
  for (const sr of project.shiftReports ?? []) {
    const key = (sr.date || '').slice(0, 10);
    if (key && sr.weather?.trim() && !weatherByDate.has(key)) {
      weatherByDate.set(key, sr.weather.trim());
    }
  }

  interface RawEntry {
    ts: number;
    dateKey: string;
    dateText: string;
    label: string;
    operator: string;
    isBase: boolean;
    source: '3d' | 'lev' | 'tt' | 'magex' | 'tunnel';
  }

  const raw: RawEntry[] = [];

  if (selectedKeys.surveys_3d && project.survey3dData?.surveys.length) {
    const sorted = sortSurvey3dEpochsChronologically(project.survey3dData.surveys);
    const base = getEffectiveBaselineSurvey3d(project.survey3dData);
    sorted.forEach((ep, idx) => {
      const dateKey = ep.timestamp.slice(0, 10);
      raw.push({
        ts: new Date(ep.timestamp).getTime(),
        dateKey,
        dateText: formatSlashDate(ep.timestamp),
        label: ep.label?.trim() || (ep.id === base?.id ? 'Base Readings of Monitoring Targets' : `Monitoring Survey Set ${String(idx).padStart(2, '0')}`),
        operator: ep.operator?.trim() || '',
        isBase: ep.id === base?.id || idx === 0,
        source: '3d',
      });
    });
  } else if (selectedKeys.levelling && project.levellingData?.surveys.length) {
    const sorted = sortSurveysChronologically(project.levellingData.surveys);
    const base = getEffectiveBaselineSurvey(project.levellingData);
    sorted.forEach((ep, idx) => {
      const dateKey = ep.timestamp.slice(0, 10);
      raw.push({
        ts: new Date(ep.timestamp).getTime(),
        dateKey,
        dateText: formatSlashDate(ep.timestamp),
        label: ep.label?.trim() || (ep.id === base?.id ? 'Base Readings of Levelling Targets' : `Monitoring Survey Set ${String(idx).padStart(2, '0')}`),
        operator: ep.operator?.trim() || '',
        isBase: ep.id === base?.id || idx === 0,
        source: 'lev',
      });
    });
  }

  if (selectedKeys.crack_meters && (project.tellTaleCrackMeters?.length ?? 0) > 0) {
    for (const g of project.tellTaleCrackMeters ?? []) {
      const sorted = [...g.readings].sort(
        (a, b) => new Date(a.timestamp).getTime() - new Date(b.timestamp).getTime()
      );
      sorted.forEach((r, idx) => {
        const dateKey = r.timestamp.slice(0, 10);
        raw.push({
          ts: new Date(r.timestamp).getTime(),
          dateKey,
          dateText: formatSlashDate(r.timestamp),
          label: idx === 0 ? 'Base Readings of Tell-tales' : `Tell-tale Survey Set ${String(idx).padStart(2, '0')}`,
          operator: r.operator?.trim() || '',
          isBase: idx === 0,
          source: 'tt',
        });
      });
    }
  }

  if (raw.length === 0 && selectedKeys.magex_readings) {
    for (const bh of project.boreholes) {
      const sorted = sortReadingsChronologically(bh.readings);
      sorted.forEach((r, idx) => {
        raw.push({
          ts: new Date(r.timestamp).getTime(),
          dateKey: r.timestamp.slice(0, 10),
          dateText: formatSlashDate(r.timestamp),
          label: idx === 0 ? `Base Readings (${bh.name})` : `MagEx Survey Set ${String(idx).padStart(2, '0')}`,
          operator: r.operator?.trim() || '',
          isBase: idx === 0,
          source: 'magex',
        });
      });
    }
  }

  if (raw.length === 0 && selectedKeys.tunnel_monitoring && project.tunnelData?.epochs.length) {
    const sorted = [...project.tunnelData.epochs].sort(
      (a, b) => new Date(a.timestamp).getTime() - new Date(b.timestamp).getTime()
    );
    sorted.forEach((ep, idx) => {
      raw.push({
        ts: new Date(ep.timestamp).getTime(),
        dateKey: ep.timestamp.slice(0, 10),
        dateText: formatSlashDate(ep.timestamp),
        label: ep.label?.trim() || (idx === 0 ? 'Base Readings (Tunnel)' : `Tunnel Survey Set ${String(idx).padStart(2, '0')}`),
        operator: ep.operator?.trim() || '',
        isBase: idx === 0,
        source: 'tunnel',
      });
    });
  }

  // Group by dateKey to produce a clean chronological visit schedule
  raw.sort((a, b) => a.ts - b.ts);
  const grouped = new Map<string, { ts: number; dateText: string; labels: Set<string>; ops: Set<string>; hasBase: boolean; hasTT: boolean; hasTarget: boolean }>();
  for (const item of raw) {
    let bucket = grouped.get(item.dateKey);
    if (!bucket) {
      bucket = {
        ts: item.ts,
        dateText: item.dateText,
        labels: new Set(),
        ops: new Set(),
        hasBase: false,
        hasTT: false,
        hasTarget: false,
      };
      grouped.set(item.dateKey, bucket);
    }
    bucket.labels.add(item.label);
    if (item.operator) bucket.ops.add(item.operator);
    if (item.isBase) bucket.hasBase = true;
    if (item.source === 'tt') bucket.hasTT = true;
    if (item.source === '3d' || item.source === 'lev') bucket.hasTarget = true;
  }

  const rows: ReportScheduleRow[] = [];
  let monIdx = 1;
  for (const [dateKey, b] of Array.from(grouped.entries()).sort((a, b) => a[1].ts - b[1].ts)) {
    let surveyText = Array.from(b.labels)[0] || '';
    if (b.hasTarget && b.hasTT) {
      surveyText = b.hasBase && rows.length === 0
        ? 'Set 00 : Base Readings of Targets and tell-tales'
        : `Set ${String(monIdx).padStart(2, '0')} : ${formatOrdinal(monIdx)} Monitoring Survey`;
    } else if (b.labels.size > 1) {
      surveyText = Array.from(b.labels)[0];
    }
    if (!b.hasBase || rows.length > 0) monIdx += 1;

    rows.push({
      id: `sched-${dateKey}`,
      included: true,
      date: b.dateText,
      survey: surveyText,
      weather: weatherByDate.get(dateKey) || '—',
      surveyor: Array.from(b.ops).join(', ') || '—',
    });
  }

  return rows;
}

function buildMagexReadingsSection(
  project: Project,
  cover: ProjectReportCoverConfig
): ReportSectionDraft | null {
  const bhs = project.boreholes.filter((b) => b.readings.length > 0);
  if (bhs.length === 0) return null;

  const tables: ReportTableSpec[] = [];
  const charts: ReportChartSpec[] = [];
  let maxAbsDelta = 0;
  let peakLabel = '';
  let totalSurveys = 0;

  const summaryRows: ReportTableRow[] = [];

  for (const bh of bhs) {
    const sorted = sortReadingsChronologically(bh.readings);
    const offsets = computeSessionOffsets(sorted);
    const labels = getUnifiedMagnetLabels(sorted);
    const inPeriod = sorted.filter((r) =>
      isWithinPeriod(r.timestamp, cover.periodFrom, cover.periodTo, cover.filterByPeriod)
    );
    const displayReadings = inPeriod.length > 0 ? inPeriod : sorted;
    totalSurveys += displayReadings.length;

    const baseline = sorted[0];
    const latest = displayReadings[displayReadings.length - 1];
    const prevIdx = Math.max(0, sorted.findIndex((r) => r.id === latest.id) - 1);
    const previous = sorted[prevIdx];

    const baseOff = offsets.get(baseline.id)?.cumulativeOffset ?? 0;
    const latestOff = offsets.get(latest.id)?.cumulativeOffset ?? 0;
    const prevOff = offsets.get(previous.id)?.cumulativeOffset ?? 0;

    let bhPeakAbs = 0;
    let bhPeakText = '—';
    let bhPeakPoint = '—';

    for (const label of labels) {
      const cur = getAdjustedPointValue(findMagnetValue(latest, label), latestOff);
      const bVal = getAdjustedPointValue(findMagnetValue(baseline, label), baseOff);
      if (cur !== null && bVal !== null) {
        const diff = roundPrecision(cur - bVal, 4);
        if (Math.abs(diff) >= bhPeakAbs) {
          bhPeakAbs = Math.abs(diff);
          bhPeakText = formatDelta(diff, project.unit, 'mm');
          bhPeakPoint = label;
        }
        if (Math.abs(diff) > maxAbsDelta) {
          maxAbsDelta = Math.abs(diff);
          peakLabel = `${bh.name} (${label}: ${formatDelta(diff, project.unit, 'mm')})`;
        }
      }
    }

    summaryRows.push({
      id: `magex-sum-${bh.id}`,
      included: true,
      cells: [
        bh.name,
        String(displayReadings.length),
        String(labels.length),
        formatShortDate(latest.timestamp),
        bhPeakPoint,
        bhPeakText,
      ],
      status: bhPeakAbs >= 0.01 ? 'warning' : 'normal',
    });

    // Latest reading detail table per borehole
    const detailRows: ReportTableRow[] = [];
    if (latest.datum !== null) {
      const curD = getAdjustedPointValue(latest.datum, latestOff);
      const prevD = getAdjustedPointValue(previous.datum ?? null, prevOff);
      const baseD = getAdjustedPointValue(baseline.datum ?? null, baseOff);
      detailRows.push({
        id: `magex-${bh.id}-datum`,
        included: true,
        cells: [
          'Datum',
          baseD !== null ? `${baseD.toFixed(3)} ${project.unit}` : '—',
          curD !== null ? `${curD.toFixed(3)} ${project.unit}` : '—',
          curD !== null && prevD !== null
            ? formatDelta(curD - prevD, project.unit, 'mm')
            : '—',
          curD !== null && baseD !== null
            ? formatDelta(curD - baseD, project.unit, 'mm')
            : '—',
        ],
      });
    }

    for (const label of labels) {
      const cur = getAdjustedPointValue(findMagnetValue(latest, label), latestOff);
      const prev = getAdjustedPointValue(findMagnetValue(previous, label), prevOff);
      const base = getAdjustedPointValue(findMagnetValue(baseline, label), baseOff);
      const dBase = cur !== null && base !== null ? cur - base : null;
      detailRows.push({
        id: `magex-${bh.id}-${label}`,
        included: true,
        cells: [
          label,
          base !== null ? `${base.toFixed(3)} ${project.unit}` : '—',
          cur !== null ? `${cur.toFixed(3)} ${project.unit}` : '—',
          cur !== null && prev !== null
            ? formatDelta(cur - prev, project.unit, 'mm')
            : '—',
          dBase !== null ? formatDelta(dBase, project.unit, 'mm') : '—',
        ],
        status:
          dBase !== null && Math.abs(dBase) >= 0.015
            ? 'alert'
            : dBase !== null && Math.abs(dBase) >= 0.008
              ? 'warning'
              : 'normal',
      });
    }

    tables.push({
      id: `magex-detail-${bh.id}`,
      title: `${bh.name} — Latest Survey Comparison (${formatShortDate(latest.timestamp)})`,
      columns: ['Point', 'Baseline', 'Latest', 'Delta vs Prev', 'Delta vs Base'],
      alignments: ['left', 'right', 'right', 'right', 'right'],
      rows: detailRows,
      note: latest.notes ? `Field note: ${latest.notes}` : undefined,
    });

    // Time-series displacement chart (delta vs baseline in mm/in)
    if (sorted.length >= 2 && labels.length > 0) {
      const factor = project.unit === 'm' ? 1000 : 12;
      const yUnit = project.unit === 'm' ? 'mm' : 'in';
      const xLabels = sorted.map((r) => formatShortDate(r.timestamp));
      const chartSeries = labels.slice(0, 6).map((label, idx) => {
        const bVal = getAdjustedPointValue(findMagnetValue(baseline, label), baseOff);
        return {
          label,
          color: CHART_COLORS[idx % CHART_COLORS.length],
          values: sorted.map((r) => {
            const off = offsets.get(r.id)?.cumulativeOffset ?? 0;
            const cur = getAdjustedPointValue(findMagnetValue(r, label), off);
            return cur !== null && bVal !== null
              ? roundPrecision((cur - bVal) * factor, 2)
              : null;
          }),
        };
      });
      charts.push({
        id: `magex-chart-${bh.id}`,
        title: `${bh.name} — Cumulative Displacement vs Baseline`,
        subtitle: `Adjusted for TOC/casing offsets (${xLabels.length} surveys)`,
        type: 'line',
        xLabels,
        yLabel: `Delta vs Base (${yUnit})`,
        series: chartSeries,
        zeroLine: true,
      });
    }
  }

  tables.unshift({
    id: 'magex-summary-overview',
    title: 'Magnetic Extensometer Borehole Summary',
    columns: ['Borehole', 'Surveys', 'Magnets', 'Latest Survey', 'Peak Point', 'Max Delta vs Base'],
    alignments: ['left', 'right', 'right', 'left', 'left', 'right'],
    rows: summaryRows,
  });

  const narrative = `Monitoring covered ${bhs.length} magnetic extensometer borehole(s) across ${totalSurveys} survey session(s). ${
    peakLabel
      ? `Maximum cumulative movement relative to baseline was recorded at ${peakLabel}.`
      : 'All readings remained at baseline reference.'
  } Positive displacement values indicate downward movement (settlement) from the reference datum; negative values indicate heave.`;

  return {
    key: 'magex_readings',
    title: 'Magnetic Extensometer Monitoring',
    category: 'Borehole Monitoring',
    included: true,
    narrative,
    includeTables: true,
    includeGraphs: true,
    tables,
    charts,
    photos: [],
    peakMovementSummary: peakLabel || 'At baseline',
    alertCount: summaryRows.filter((r) => r.status === 'alert').length,
    warningCount: summaryRows.filter((r) => r.status === 'warning').length,
  };
}

function buildMagexInstallationsSection(
  project: Project
): ReportSectionDraft | null {
  const bhs = project.boreholes.filter((b) => Boolean(b.installation));
  if (bhs.length === 0) return null;

  const rows: ReportTableRow[] = [];
  const photos: ReportPhotoItem[] = [];

  for (const bh of bhs) {
    const inst = bh.installation!;
    rows.push({
      id: `minst-${bh.id}`,
      included: true,
      cells: [
        bh.name,
        inst.installationDate ? formatShortDate(inst.installationDate) : '—',
        inst.boreholeDepth !== null ? `${inst.boreholeDepth.toFixed(2)} ${project.unit}` : '—',
        inst.groundLevelMaod !== null ? `${inst.groundLevelMaod.toFixed(2)}` : '—',
        inst.casingBottomDepth !== null ? `${inst.casingBottomDepth.toFixed(2)} ${project.unit}` : '—',
        String(inst.magnets.length),
      ],
    });
    for (const p of inst.photos ?? []) {
      if (p.dataUrl) {
        photos.push({
          id: p.id,
          caption: p.caption || `${bh.name} MagEx installation photo`,
          sourceLabel: `MagEx · ${bh.name}`,
          takenAt: p.takenAt,
          dataUrl: p.dataUrl,
        });
      }
    }
  }

  return {
    key: 'magex_installations',
    title: 'MagEx Borehole Installations',
    category: 'Borehole Installation',
    included: true,
    narrative: `Summarizes ${bhs.length} magnetic extensometer borehole installation record(s), including final drilled depths, ground level elevations, casing base depths, and installed spider magnet counts.`,
    includeTables: true,
    includeGraphs: false,
    tables: [
      {
        id: 'magex-inst-summary',
        title: 'Installed MagEx Borehole Schedule',
        columns: ['Borehole', 'Install Date', 'Depth', 'GL (mAOD)', 'Casing Base', 'Magnets'],
        alignments: ['left', 'left', 'right', 'right', 'right', 'right'],
        rows,
      },
    ],
    charts: [],
    photos: photos.slice(0, 8),
    alertCount: 0,
    warningCount: 0,
  };
}

function buildVwpInstallationsSection(project: Project): ReportSectionDraft | null {
  const bhs = project.boreholes.filter((b) => Boolean(b.vwpInstallation));
  if (bhs.length === 0) return null;

  const rows: ReportTableRow[] = [];
  const chartLabels: string[] = [];
  const chartHeads: Array<number | null> = [];
  const photos: ReportPhotoItem[] = [];

  for (const bh of bhs) {
    const vwp = bh.vwpInstallation!;
    for (const sensor of vwp.sensors) {
      const refReading = resolveVwpInitialReading(sensor);
      const head = computeVwpHeadMh2o(
        refReading.digits,
        sensor.installedReading.digits,
        sensor.calibration.linearFactorMh2o
      );
      const tipElev =
        vwp.groundLevelMaod !== null && sensor.tipDepthBgl !== null
          ? (vwp.groundLevelMaod - sensor.tipDepthBgl).toFixed(2)
          : '—';

      rows.push({
        id: `vwp-${bh.id}-${sensor.id}`,
        included: true,
        cells: [
          bh.name,
          sensor.label,
          sensor.calibration.serialNumber || '—',
          sensor.tipDepthBgl !== null ? `${sensor.tipDepthBgl.toFixed(2)} ${project.unit}` : '—',
          tipElev,
          refReading.digits !== null ? refReading.digits.toFixed(2) : '—',
          head.headMh2o !== null ? `${head.headMh2o.toFixed(3)}` : '—',
          [sensor.nodeSerialNumber, sensor.nodeChannelNumber]
            .filter(Boolean)
            .join(' / ') || '—',
        ],
      });

      chartLabels.push(`${bh.name} ${sensor.label.split(' ')[0]}`);
      chartHeads.push(head.headMh2o !== null ? roundPrecision(head.headMh2o, 3) : null);
    }
    for (const p of vwp.photos ?? []) {
      if (p.dataUrl) {
        photos.push({
          id: p.id,
          caption: p.caption || `${bh.name} VWP installation photo`,
          sourceLabel: `VWP · ${bh.name}`,
          takenAt: p.takenAt,
          dataUrl: p.dataUrl,
        });
      }
    }
  }

  const charts: ReportChartSpec[] =
    chartLabels.length > 0 && chartHeads.some((v) => v !== null)
      ? [
          {
            id: 'vwp-head-chart',
            title: 'VWP Installed Water Head (mH2O)',
            subtitle: 'Initial installed reading relative to selected zero reference (bucket/air)',
            type: 'bar',
            xLabels: chartLabels,
            yLabel: 'Head (mH2O)',
            series: [{ label: 'Water Head (mH2O)', color: '#0284C7', values: chartHeads }],
            zeroLine: true,
          },
        ]
      : [];

  return {
    key: 'vwp_installations',
    title: 'Vibrating Wire Piezometer (VWP) Installations',
    category: 'Borehole Installation',
    included: true,
    narrative: `Documents ${bhs.length} VWP borehole(s) comprising ${rows.length} installed piezometer tip(s), including calibration serial numbers, tip elevations, wireless node/channel assignments, and calculated initial water head.`,
    includeTables: true,
    includeGraphs: charts.length > 0,
    tables: [
      {
        id: 'vwp-sensors-table',
        title: 'VWP Sensor Schedule & Initial Head Summary',
        columns: [
          'Borehole',
          'Sensor',
          'Serial No.',
          'Tip Depth',
          'Tip Elev',
          'Base Digits',
          'Head (mH2O)',
          'Node / Ch.',
        ],
        alignments: ['left', 'left', 'left', 'right', 'right', 'right', 'right', 'left'],
        rows,
      },
    ],
    charts,
    photos: photos.slice(0, 8),
    alertCount: 0,
    warningCount: 0,
  };
}

function buildIpxSection(project: Project): ReportSectionDraft | null {
  const bhs = project.boreholes.filter((b) => Boolean(b.ipxInstallation));
  if (bhs.length === 0) return null;

  const rows: ReportTableRow[] = [];
  let spreadAlerts = 0;

  for (const bh of bhs) {
    const ipx = bh.ipxInstallation!;
    for (const m of ipx.magnets) {
      const spreadMm =
        m.top !== null && m.bottom !== null
          ? roundPrecision(Math.abs(m.bottom - m.top) * 1000, 1)
          : null;
      const isAlert = spreadMm !== null && spreadMm > 500;
      if (isAlert) spreadAlerts += 1;
      rows.push({
        id: `ipx-${bh.id}-${m.id}`,
        included: true,
        cells: [
          bh.name,
          m.label,
          m.top !== null ? m.top.toFixed(3) : '—',
          m.bottom !== null ? m.bottom.toFixed(3) : '—',
          spreadMm !== null ? `${spreadMm.toFixed(1)} mm` : '—',
          isAlert ? 'Check (>500 mm)' : 'OK',
        ],
        status: isAlert ? 'alert' : 'normal',
      });
    }
  }

  return {
    key: 'ipx_installations',
    title: 'IPX Magnet Spacing Verification',
    category: 'Borehole Installation',
    included: true,
    narrative: `Verification of ${rows.length} magnet detection interval(s) across ${bhs.length} borehole(s). ${
      spreadAlerts > 0
        ? `${spreadAlerts} magnet(s) exceeded the 500 mm buzzer spread threshold and require engineering review.`
        : 'All detected magnet intervals are within the nominal 500 mm buzzer spread limit.'
    }`,
    includeTables: true,
    includeGraphs: false,
    tables: [
      {
        id: 'ipx-check-table',
        title: 'IPX Top / Bottom Detection Summary',
        columns: ['Borehole', 'Magnet', 'Top', 'Bottom', 'Spread', 'Status'],
        alignments: ['left', 'left', 'right', 'right', 'right', 'center'],
        rows,
      },
    ],
    charts: [],
    photos: [],
    alertCount: spreadAlerts,
    warningCount: 0,
  };
}

function buildCrackMetersSection(
  project: Project,
  cover: ProjectReportCoverConfig
): ReportSectionDraft | null {
  const gauges = project.tellTaleCrackMeters ?? [];
  if (gauges.length === 0) return null;

  const rows: ReportTableRow[] = [];
  const xLabels: string[] = [];
  const horizVals: Array<number | null> = [];
  const vertVals: Array<number | null> = [];
  const photos: ReportPhotoItem[] = [];
  const tellTaleCrosshairGauges: TellTaleCrosshairGaugeSpec[] = [];
  const groupSummaryLines: string[] = [];
  let maxMoveMm = 0;

  for (const g of gauges) {
    const sorted = [...g.readings].sort(
      (a, b) => new Date(a.timestamp).getTime() - new Date(b.timestamp).getTime()
    );
    const inPeriod = sorted.filter((r) =>
      isWithinPeriod(r.timestamp, cover.periodFrom, cover.periodTo, cover.filterByPeriod)
    );
    const activeList = inPeriod.length > 0 ? inPeriod : sorted;
    const base =
      sorted.find((r) => r.id === g.baselineReadingId) ?? sorted[0] ?? null;
    const latest = activeList[activeList.length - 1] ?? null;

    const dH =
      latest &&
      base &&
      latest.meanHorizontalMm !== null &&
      base.meanHorizontalMm !== null
        ? roundPrecision(latest.meanHorizontalMm - base.meanHorizontalMm, 2)
        : null;
    const dV =
      latest &&
      base &&
      latest.meanVerticalMm !== null &&
      base.meanVerticalMm !== null
        ? roundPrecision(latest.meanVerticalMm - base.meanVerticalMm, 2)
        : null;

    const mag = Math.max(Math.abs(dH ?? 0), Math.abs(dV ?? 0));
    if (mag > maxMoveMm) maxMoveMm = mag;

    rows.push({
      id: `tt-${g.id}`,
      included: true,
      cells: [
        g.refNo,
        g.location || '—',
        String(sorted.length),
        latest ? formatShortDate(latest.timestamp) : '—',
        dH !== null ? `${dH >= 0 ? '+' : ''}${dH.toFixed(2)} mm` : '—',
        dV !== null ? `${dV >= 0 ? '+' : ''}${dV.toFixed(2)} mm` : '—',
      ],
      status: mag >= 2 ? 'alert' : mag >= 1 ? 'warning' : 'normal',
    });

    xLabels.push(g.refNo);
    horizVals.push(dH);
    vertVals.push(dV);

    if (mag < 0.05) {
      groupSummaryLines.push(`${g.refNo} : Readings appear stable`);
    } else {
      const peakAxis = Math.abs(dH ?? 0) >= Math.abs(dV ?? 0) ? dH ?? 0 : dV ?? 0;
      groupSummaryLines.push(
        `${g.refNo} : Shows signs of movement of up to ${peakAxis >= 0 ? '+' : ''}${peakAxis.toFixed(2)}mm`
      );
    }

    // Build crosshair monitoring sheet entries (Baseline + last 3 surveys, up to 4 boxes)
    const crosshairList =
      sorted.length <= 4 ? sorted : [base ?? sorted[0], ...sorted.slice(-3)];
    const uniqueCrosshair = crosshairList.filter(
      (item, idx, arr) => item && arr.findIndex((x) => x.id === item.id) === idx
    );

    const epochs: TellTaleCrosshairEpoch[] = uniqueCrosshair.map((r, idx) => {
      const label =
        r.id === base?.id || idx === 0
          ? 'Base readings'
          : `${formatOrdinal(sorted.findIndex((s) => s.id === r.id))} Survey`;
      return {
        id: `${g.id}-ep-${r.id}`,
        label,
        dateText: formatDotDate(r.timestamp),
        tempText: '',
        topMm: r.topMm !== null && r.topMm !== undefined ? String(roundPrecision(r.topMm, 2)) : '0',
        bottomMm:
          r.bottomMm !== null && r.bottomMm !== undefined
            ? String(roundPrecision(r.bottomMm, 2))
            : '0',
        leftMm:
          r.leftMm !== null && r.leftMm !== undefined ? String(roundPrecision(r.leftMm, 2)) : '0',
        rightMm:
          r.rightMm !== null && r.rightMm !== undefined
            ? String(roundPrecision(r.rightMm, 2))
            : '0',
      };
    });

    const baselinePhoto = base?.photoDataUrl || sorted.find((r) => r.photoDataUrl)?.photoDataUrl;
    const latestPhoto = latest?.photoDataUrl || baselinePhoto;

    tellTaleCrosshairGauges.push({
      id: g.id,
      refNo: g.refNo,
      displayTitle: g.refNo.toLowerCase().includes('crack')
        ? g.refNo
        : `Crack Gauge "${g.refNo}" - Tell Tale`,
      location: g.location || '',
      included: true,
      baselineDateText: base ? formatShortSlashDate(base.timestamp) : '',
      baselinePhotoDataUrl: baselinePhoto,
      thumbnailPhotoDataUrl: latestPhoto,
      epochs,
    });

    if (baselinePhoto) {
      photos.push({
        id: `${g.id}-baseline`,
        caption: `Tell-tale ${g.refNo} : Base Line Image ${base ? formatShortSlashDate(base.timestamp) : ''}`,
        sourceLabel: 'Tell-Tale Baseline',
        takenAt: base?.timestamp,
        dataUrl: baselinePhoto,
        kind: 'baseline',
      });
    }
  }

  const groupSummaries: ReportGroupSummaryItem[] =
    groupSummaryLines.length > 0
      ? [
          {
            id: 'grp-tt-crack',
            heading: 'Tell Tale Crack Gauges',
            text: groupSummaryLines.join('\n'),
          },
        ]
      : [];

  return {
    key: 'crack_meters',
    title: 'Tell-Tale Crack Gauge Monitoring',
    category: 'Structural Monitoring',
    included: true,
    narrative: `Reviewed ${gauges.length} optical Tell-Tale crack meter(s). Peak net displacement from baseline across horizontal/vertical axes is ${maxMoveMm.toFixed(2)} mm.`,
    includeTables: true,
    includeGraphs: xLabels.length > 0,
    tables: [
      {
        id: 'crack-summary-table',
        title: 'Tell-Tale Crack Meter Movement Summary',
        columns: ['Gauge Ref', 'Location', 'Readings', 'Latest Date', 'Delta H (Base)', 'Delta V (Base)'],
        alignments: ['left', 'left', 'right', 'left', 'right', 'right'],
        rows,
      },
    ],
    charts: [
      {
        id: 'crack-bar-chart',
        title: 'Latest Crack Meter Displacement vs Baseline',
        subtitle: 'Horizontal and vertical movement components (mm)',
        type: 'bar',
        xLabels,
        yLabel: 'Movement (mm)',
        series: [
          { label: 'Horizontal (mm)', color: '#008080', values: horizVals },
          { label: 'Vertical (mm)', color: '#EA580C', values: vertVals },
        ],
        zeroLine: true,
        siteTitle: cover.siteLocation || project.name,
        legendTitle: 'Crack Gauges',
        layoutHint: 'inline',
      },
    ],
    photos,
    tellTaleCrosshairGauges,
    groupSummaries,
    statusFindings: [
      `${gauges.length}no Tell-tale crack gauge(s) installed and monitored.`,
    ],
    peakMovementSummary: `${maxMoveMm.toFixed(2)} mm`,
    alertCount: rows.filter((r) => r.status === 'alert').length,
    warningCount: rows.filter((r) => r.status === 'warning').length,
  };
}

function buildLevellingSection(
  project: Project,
  cover: ProjectReportCoverConfig
): ReportSectionDraft | null {
  const data = project.levellingData;
  if (!data || data.points.length === 0 || data.surveys.length === 0) return null;

  const sorted = sortSurveysChronologically(data.surveys);
  const inPeriod = sorted.filter((s) =>
    isWithinPeriod(s.timestamp, cover.periodFrom, cover.periodTo, cover.filterByPeriod)
  );
  const target = (inPeriod[inPeriod.length - 1] ?? sorted[sorted.length - 1])!;
  const computed = computeSurveyDisplacements(data, target.id);

  const thresholds = [...(data.heatmap.triggers ?? [])].sort(
    (a, b) => a.thresholdMm - b.thresholdMm
  );
  const warnThresh = thresholds[0]?.thresholdMm ?? 5;
  const alertThresh = thresholds[thresholds.length - 1]?.thresholdMm ?? 10;

  let peakMm = 0;
  let peakPt = '—';
  let alertCount = 0;
  let warningCount = 0;

  const rows: ReportTableRow[] = computed.rows.map((r) => {
    const absB = Math.abs(r.deltaBaseMm ?? 0);
    if (r.deltaBaseMm !== null && absB >= peakMm) {
      peakMm = absB;
      peakPt = `${r.point.pointId} (${r.deltaBaseMm >= 0 ? '+' : ''}${r.deltaBaseMm.toFixed(1)} mm)`;
    }
    const status: 'normal' | 'warning' | 'alert' =
      r.deltaBaseMm === null
        ? 'normal'
        : absB >= alertThresh
          ? 'alert'
          : absB >= warnThresh
            ? 'warning'
            : 'normal';
    if (status === 'alert') alertCount += 1;
    else if (status === 'warning') warningCount += 1;

    return {
      id: `lev-${r.point.id}`,
      included: true,
      cells: [
        r.point.pointId,
        r.point.setName || 'Default',
        r.baselineLevelM !== null ? r.baselineLevelM.toFixed(4) : '—',
        r.currentLevelM !== null ? r.currentLevelM.toFixed(4) : '—',
        r.deltaPrevMm !== null
          ? `${r.deltaPrevMm >= 0 ? '+' : ''}${r.deltaPrevMm.toFixed(1)} mm`
          : '—',
        r.deltaBaseMm !== null
          ? `${r.deltaBaseMm >= 0 ? '+' : ''}${r.deltaBaseMm.toFixed(1)} mm`
          : '—',
      ],
      status,
    };
  });

  // Bar chart of top 12 points by absolute displacement
  const topRows = [...computed.rows]
    .filter((r) => r.deltaBaseMm !== null)
    .sort((a, b) => Math.abs(b.deltaBaseMm ?? 0) - Math.abs(a.deltaBaseMm ?? 0))
    .slice(0, 12);

  const charts: ReportChartSpec[] =
    topRows.length > 0
      ? [
          {
            id: 'lev-displacement-chart',
            title: 'Precise Levelling — Cumulative Settlement / Heave',
            subtitle: `Epoch: ${target.label || formatShortDate(target.timestamp)} (top ${topRows.length} points)`,
            type: 'bar',
            xLabels: topRows.map((r) => r.point.pointId),
            yLabel: 'Delta vs Base (mm)',
            series: [
              {
                label: 'Delta vs Base (mm)',
                color: '#0F766E',
                values: topRows.map((r) => r.deltaBaseMm),
              },
            ],
            zeroLine: true,
          },
        ]
      : [];

  // Build multi-epoch grouped settlement trend charts & location plan for Levelling
  const levCharts: ReportChartSpec[] = [];
  const levGroups = new Map<string, typeof data.points>();
  for (const pt of data.points) {
    const g = (pt.setName || 'Levelling Targets').trim();
    const list = levGroups.get(g) ?? [];
    list.push(pt);
    levGroups.set(g, list);
  }
  const levBaseline = getEffectiveBaselineSurvey(data);
  if (sorted.length >= 2) {
    const xDates = sorted.map((s) => formatSlashDate(s.timestamp));
    for (const [gName, gPts] of Array.from(levGroups.entries())) {
      const series = gPts.slice(0, 12).map((pt, idx) => {
        const bLvl = getPointLevelFromSurvey(levBaseline, pt) ?? pt.initialLevelM;
        return {
          label: pt.pointId,
          color: CHART_COLORS[idx % CHART_COLORS.length],
          values: sorted.map((s) => {
            const cLvl = getPointLevelFromSurvey(s, pt);
            return cLvl !== null && bLvl !== null
              ? roundPrecision((cLvl - bLvl) * 1000, 1)
              : null;
          }),
        };
      });
      levCharts.push({
        id: `lev-trend-${gName.replace(/\W+/g, '_')}`,
        title: `${gName} - Settlement Monitoring (mm)`,
        subtitle: `Vertical displacement relative to baseline (${xDates.length} epochs)`,
        siteTitle: cover.siteLocation || project.name,
        legendTitle: 'Monitoring Targets',
        type: 'line',
        xLabels: xDates,
        yLabel: 'Settlement in mm',
        series,
        zeroLine: true,
        layoutHint: levGroups.size >= 2 ? 'stacked' : 'landscape',
        groupName: gName,
      });
    }
  } else if (topRows.length > 0) {
    levCharts.push(...charts);
  }

  const levLocationPlans: ReportLocationPlanSpec[] = [];
  const levBg = data.backgroundMaps?.find((m) => m.id === data.activeBackgroundMapId) ?? data.backgroundMap;
  if (data.points.some((p) => Number.isFinite(p.easting) && Number.isFinite(p.northing))) {
    levLocationPlans.push({
      id: 'lev-loc-plan',
      title: 'Levelling Monitoring Location Plan',
      points: data.points.map((p) => ({
        id: p.id,
        label: p.pointId,
        x: p.easting,
        y: p.northing,
        kind: 'levelling',
      })),
      lines: (data.referenceLines ?? []).map((rl) => ({
        id: rl.id,
        label: rl.label,
        x1: rl.startE,
        y1: rl.startN,
        x2: rl.endE,
        y2: rl.endN,
        color: rl.color || '#16A34A',
      })),
      backgroundDataUrl: levBg?.georeferenced ? levBg.dataUrl : undefined,
      backgroundBounds: levBg?.georeferenced
        ? {
            minE: levBg.minEasting,
            maxE: levBg.maxEasting,
            minN: levBg.minNorthing,
            maxN: levBg.maxNorthing,
          }
        : undefined,
      included: true,
    });
  }

  const levGroupSummaries: ReportGroupSummaryItem[] = Array.from(levGroups.entries()).map(
    ([gName, gPts]) => {
      const gRows = computed.rows.filter((r) => gPts.some((p) => p.id === r.point.id));
      let worst = 0;
      let worstId = '';
      let worstPrev: number | null = null;
      for (const r of gRows) {
        if (r.deltaBaseMm !== null && Math.abs(r.deltaBaseMm) >= Math.abs(worst)) {
          worst = r.deltaBaseMm;
          worstId = r.point.pointId;
          worstPrev = r.deltaPrevMm;
        }
      }
      return {
        id: `lev-sum-${gName.replace(/\W+/g, '_')}`,
        heading: `Levelling Targets — ${gName}`,
        text: worstId
          ? `Max settlement recording = ${worst.toFixed(1)}mm on point ${worstId}.${
              worstPrev !== null ? ` Difference since previous survey: ${worstPrev >= 0 ? '+' : ''}${worstPrev.toFixed(1)}mm.` : ''
            }`
          : 'All levelling targets recorded nominal values.',
      };
    }
  );

  return {
    key: 'levelling',
    title: 'Precise Levelling Monitoring',
    category: 'Manual Monitoring',
    included: true,
    narrative: `Analysed ${data.points.length} levelling point(s) over ${sorted.length} epoch(s), latest survey dated ${formatShortDate(
      target.timestamp
    )}. Peak cumulative change recorded at ${peakPt}. ${
      alertCount > 0 || warningCount > 0
        ? `${alertCount} point(s) exceeded action threshold (${alertThresh} mm) and ${warningCount} exceeded warning threshold (${warnThresh} mm).`
        : 'All monitored levelling points remained within configured thresholds.'
    }`,
    includeTables: true,
    includeGraphs: levCharts.length > 0,
    tables: [
      {
        id: 'lev-summary-table',
        title: `Levelling Results — ${target.label || formatShortDate(target.timestamp)}`,
        columns: ['Point ID', 'Set / Zone', 'Baseline (m)', 'Latest (m)', 'Delta vs Prev', 'Delta vs Base'],
        alignments: ['left', 'left', 'right', 'right', 'right', 'right'],
        rows,
      },
    ],
    charts: levCharts,
    photos: [],
    locationPlans: levLocationPlans,
    groupSummaries: levGroupSummaries,
    statusFindings: [
      `${data.points.length}no levelling monitoring target(s) installed across ${levGroups.size} group(s).`,
    ],
    peakMovementSummary: peakPt,
    alertCount,
    warningCount,
  };
}

function buildSurvey3dSection(
  project: Project,
  cover: ProjectReportCoverConfig
): ReportSectionDraft | null {
  const data = project.survey3dData;
  if (!data || data.points.length === 0 || data.surveys.length === 0) return null;

  const sorted = sortSurvey3dEpochsChronologically(data.surveys);
  const baselineEpoch = getEffectiveBaselineSurvey3d(data) ?? sorted[0];
  const monitoringEpochs = sorted.filter((s) => s.id !== baselineEpoch.id);
  const inPeriod = sorted.filter((s) =>
    isWithinPeriod(s.timestamp, cover.periodFrom, cover.periodTo, cover.filterByPeriod)
  );
  const target = (inPeriod[inPeriod.length - 1] ?? sorted[sorted.length - 1])!;
  const computed = computeSurvey3dDisplacements(data, target.id);

  // Pick up to the last 3 monitoring epochs for the side-by-side spreadsheet table
  const tableEpochPool =
    monitoringEpochs.length > 0 ? monitoringEpochs : sorted;
  const shownEpochs = tableEpochPool.slice(-3);

  let peak3d = 0;
  let peakPt = '—';
  let alertCount = 0;
  let warningCount = 0;

  const triggers = [...(data.triggers ?? [])].sort(
    (a, b) => a.thresholdMm - b.thresholdMm
  );
  const warnThresh = triggers[0]?.thresholdMm ?? 5;
  const alertThresh = triggers[triggers.length - 1]?.thresholdMm ?? 10;

  const rows: ReportTableRow[] = computed.rows.map((r) => {
    const d3d = r.deltaBase3dMm ?? 0;
    if (r.deltaBase3dMm !== null && d3d >= peak3d) {
      peak3d = d3d;
      peakPt = `${r.point.pointId} (${d3d.toFixed(1)} mm 3D)`;
    }
    const status: 'normal' | 'warning' | 'alert' =
      r.deltaBase3dMm === null
        ? 'normal'
        : d3d >= alertThresh
          ? 'alert'
          : d3d >= warnThresh
            ? 'warning'
            : 'normal';
    if (status === 'alert') alertCount += 1;
    else if (status === 'warning') warningCount += 1;

    return {
      id: `s3d-${r.point.id}`,
      included: true,
      cells: [
        r.point.pointId,
        r.point.setName || 'General',
        r.deltaBaseEastingMm !== null ? `${r.deltaBaseEastingMm.toFixed(1)}` : '—',
        r.deltaBaseNorthingMm !== null ? `${r.deltaBaseNorthingMm.toFixed(1)}` : '—',
        r.deltaBaseElevMm !== null ? `${r.deltaBaseElevMm.toFixed(1)}` : '—',
        r.deltaBase3dMm !== null ? `${r.deltaBase3dMm.toFixed(1)} mm` : '—',
      ],
      status,
    };
  });

  // Group points by setName
  const pointGroups = new Map<string, typeof data.points>();
  for (const pt of data.points) {
    const setKey = (pt.setName || 'Monitoring Targets').trim();
    const list = pointGroups.get(setKey) ?? [];
    list.push(pt);
    pointGroups.set(setKey, list);
  }
  const hasMultipleGroups = pointGroups.size >= 2;

  // Build Grouped Multi-Epoch 3D Position Monitoring Table (matching PDF 1 p.4 & PDF 2 p.5)
  const epochMetas: GroupedPositionEpochMeta[] = shownEpochs.map((ep) => {
    const globalIdx = sorted.findIndex((s) => s.id === ep.id);
    // Omit diff-to-previous on the very first monitoring epoch (index 1, where prev === baseline), matching PDF 2
    const showDiffToPrev = globalIdx > 1;
    return {
      id: ep.id,
      label: ep.label?.trim() || formatOrdinal(globalIdx),
      dateText: formatDotDate(ep.timestamp),
      showDiffToPrev,
      isBaseline: ep.id === baselineEpoch.id,
    };
  });

  const groupedGroups: GroupedPositionGroup[] = [];
  const statusFindings: string[] = [];
  const groupSummaries: ReportGroupSummaryItem[] = [];
  const destroyedGlobal = new Set<string>();
  const obstructedGlobal = new Set<string>();

  for (const [groupName, pts] of Array.from(pointGroups.entries())) {
    const gRows: GroupedPositionPointRow[] = [];
    let maxSettleMm = 0;
    let maxSettlePt = '';
    let maxSettlePrevMm: number | null = null;
    let maxLatMm = 0;
    const grpDestroyed: string[] = [];
    const grpObstructed: string[] = [];

    for (const pt of pts) {
      const baseCoord = getPointCoordFromEpoch(baselineEpoch, pt);
      const bE = baseCoord?.easting ?? pt.baseEasting;
      const bN = baseCoord?.northing ?? pt.baseNorthing;
      const bZ = baseCoord?.elevation ?? pt.baseElevation;

      const epochCells: GroupedPositionPointEpochCell[] = shownEpochs.map((ep) => {
        const globalIdx = sorted.findIndex((s) => s.id === ep.id);
        const prevEpoch = globalIdx > 0 ? sorted[globalIdx - 1] : null;
        const cur = getPointCoordFromEpoch(ep, pt);
        const missNote = getPointMissingNoteFromEpoch(ep, pt);

        if (!cur) {
          const text = missNote || '';
          if (ep.id === target.id && missNote) {
            if (isMissingDestroyed(missNote)) {
              grpDestroyed.push(pt.pointId);
              destroyedGlobal.add(pt.pointId);
            } else if (isMissingObstructed(missNote)) {
              grpObstructed.push(pt.pointId);
              obstructedGlobal.add(pt.pointId);
            }
          }
          return {
            epochId: ep.id,
            easting: '',
            northing: '',
            level: '',
            dEBase: '',
            dNBase: '',
            dElevBase: '',
            dEPrev: '',
            dNPrev: '',
            dElevPrev: '',
            statusText: text || '—',
          };
        }

        const prev = prevEpoch ? getPointCoordFromEpoch(prevEpoch, pt) : null;
        const dEBase = bE !== null ? (cur.easting - bE) * 1000 : null;
        const dNBase = bN !== null ? (cur.northing - bN) * 1000 : null;
        const dElevBase = bZ !== null ? (cur.elevation - bZ) * 1000 : null;

        const dEPrev = prev ? (cur.easting - prev.easting) * 1000 : null;
        const dNPrev = prev ? (cur.northing - prev.northing) * 1000 : null;
        const dElevPrev = prev ? (cur.elevation - prev.elevation) * 1000 : null;

        if (ep.id === target.id) {
          if (dElevBase !== null && Math.abs(dElevBase) >= Math.abs(maxSettleMm)) {
            maxSettleMm = dElevBase;
            maxSettlePt = pt.pointId;
            maxSettlePrevMm = dElevPrev;
          }
          if (dEBase !== null) maxLatMm = Math.max(maxLatMm, Math.abs(dEBase));
          if (dNBase !== null) maxLatMm = Math.max(maxLatMm, Math.abs(dNBase));
        }

        return {
          epochId: ep.id,
          easting: fmtFixed(cur.easting, 3),
          northing: fmtFixed(cur.northing, 3),
          level: fmtFixed(cur.elevation, 3),
          dEBase: fmtMmInt(dEBase),
          dNBase: fmtMmInt(dNBase),
          dElevBase: fmtMmInt(dElevBase),
          dEPrev: fmtMmInt(dEPrev),
          dNPrev: fmtMmInt(dNPrev),
          dElevPrev: fmtMmInt(dElevPrev),
          statusText: '',
        };
      });

      const compRow = computed.rows.find((cr) => cr.point.id === pt.id);
      const d3d = compRow?.deltaBase3dMm ?? 0;
      const rowStatus: 'normal' | 'warning' | 'alert' =
        compRow?.deltaBase3dMm === null || compRow?.deltaBase3dMm === undefined
          ? 'normal'
          : d3d >= alertThresh
            ? 'alert'
            : d3d >= warnThresh
              ? 'warning'
              : 'normal';

      gRows.push({
        id: `gp-${pt.id}`,
        included: true,
        pointId: pt.pointId,
        description: pt.setName || pt.notes || 'Monitoring point',
        baseEasting: fmtFixed(bE, 3),
        baseNorthing: fmtFixed(bN, 3),
        baseLevel: fmtFixed(bZ, 3),
        epochs: epochCells,
        status: rowStatus,
      });
    }

    groupedGroups.push({
      id: `grp-${groupName.replace(/\W+/g, '_')}`,
      title: groupName.toLowerCase().startsWith('target') ? groupName : `Targets on ${groupName}`,
      included: true,
      rows: gRows,
    });

    const summaryParts: string[] = [];
    if (grpDestroyed.length > 0) {
      summaryParts.push(`${grpDestroyed.join(', ')} destroyed.`);
    }
    if (grpObstructed.length > 0) {
      summaryParts.push(`${grpObstructed.join(', ')} obstructed during this visit.`);
    }
    if (maxLatMm > 0) {
      summaryParts.push(`Lateral movement of up to +/-${Math.round(maxLatMm)}mm surveyed across targets.`);
    }
    if (maxSettlePt) {
      const prevDiffStr =
        maxSettlePrevMm !== null
          ? Math.abs(Math.round(maxSettlePrevMm)) === 0
            ? 'This is the same as the last survey.'
            : `This is ${maxSettlePrevMm >= 0 ? '+' : ''}${Math.round(maxSettlePrevMm)}mm difference since the last survey.`
          : '';
      summaryParts.push(
        `Max settlement recording = ${Math.round(maxSettleMm)}mm on target ${maxSettlePt}. ${prevDiffStr}`.trim()
      );
    } else {
      summaryParts.push('All targets appear stable.');
    }

    groupSummaries.push({
      id: `s3d-sum-${groupName.replace(/\W+/g, '_')}`,
      heading: groupName.toLowerCase().startsWith('prism') || groupName.toLowerCase().startsWith('target')
        ? groupName
        : `Targets on ${groupName}`,
      text: summaryParts.join('\n'),
    });
  }

  if (destroyedGlobal.size > 0) {
    statusFindings.push(
      `Target(s) destroyed: ${Array.from(destroyedGlobal).join(', ')}.`
    );
  }
  if (obstructedGlobal.size > 0) {
    statusFindings.push(
      `Target(s) obstructed / inaccessible during latest visit: ${Array.from(obstructedGlobal).join(', ')}.`
    );
  }
  statusFindings.unshift(
    `${data.points.length}no monitoring target(s) tracked across ${pointGroups.size} group(s). Initial baseline survey completed ${formatShortDate(
      baselineEpoch.timestamp
    )}.`
  );

  const groupedPositionTable: GroupedPositionTableSpec = {
    id: 's3d-grouped-pos-table',
    title: '3D Position Monitoring',
    accuracyNote: cover.surveyAccuracyNote || 'Absolute accuracy of horizontal readings: ±2mm',
    baselineLabel: hasMultipleGroups ? 'Varies' : formatDotDate(baselineEpoch.timestamp),
    includeDescriptionColumn: !hasMultipleGroups,
    epochs: epochMetas,
    groups: groupedGroups,
  };

  // Multi-epoch line charts matching PDF 1 (per-group Settlement) & PDF 2 (split E/N/Elev)
  const charts: ReportChartSpec[] = [];
  const xDateLabels = sorted.map((s) => formatDotDate(s.timestamp));
  const chartMode = cover.survey3dChartMode || (hasMultipleGroups ? 'by_group' : 'split_components');

  if (sorted.length >= 2) {
    const wantGroups = chartMode === 'by_group' || chartMode === 'both';
    const wantSplit = chartMode === 'split_components' || chartMode === 'both';

    if (wantGroups) {
      for (const [groupName, pts] of Array.from(pointGroups.entries())) {
        const series = pts.slice(0, 12).map((pt, idx) => {
          const baseCoord = getPointCoordFromEpoch(baselineEpoch, pt);
          const bZ = baseCoord?.elevation ?? pt.baseElevation;
          return {
            label: pt.pointId,
            color: CHART_COLORS[idx % CHART_COLORS.length],
            values: sorted.map((ep) => {
              const cur = getPointCoordFromEpoch(ep, pt);
              return cur && bZ !== null ? roundPrecision((cur.elevation - bZ) * 1000, 1) : null;
            }),
          };
        });
        charts.push({
          id: `s3d-grp-settle-${groupName.replace(/\W+/g, '_')}`,
          title: `${groupName} - Settlement Monitoring (mm)`,
          subtitle: `Vertical displacement relative to baseline (${xDateLabels.length} surveys)`,
          siteTitle: cover.siteLocation || project.name,
          legendTitle: 'Monitoring Targets',
          type: 'line',
          xLabels: xDateLabels,
          yLabel: 'Settlement in mm',
          series,
          zeroLine: true,
          layoutHint: 'stacked',
          groupName,
        });
      }
    }

    if (wantSplit) {
      const components: Array<{
        key: 'easting' | 'northing' | 'elevation';
        title: string;
        yLabel: string;
      }> = [
        { key: 'easting', title: 'Eastings displacement (mm)', yLabel: 'Displacement in mm' },
        { key: 'northing', title: 'Northings displacement (mm)', yLabel: 'Displacement in mm' },
        { key: 'elevation', title: 'Elevation displacement (mm)', yLabel: 'Settlement in mm' },
      ];
      const plotPts = data.points.slice(0, 12);
      for (const comp of components) {
        const series = plotPts.map((pt, idx) => {
          const baseCoord = getPointCoordFromEpoch(baselineEpoch, pt);
          const bVal =
            comp.key === 'easting'
              ? baseCoord?.easting ?? pt.baseEasting
              : comp.key === 'northing'
                ? baseCoord?.northing ?? pt.baseNorthing
                : baseCoord?.elevation ?? pt.baseElevation;
          return {
            label: pt.pointId,
            color: CHART_COLORS[idx % CHART_COLORS.length],
            values: sorted.map((ep) => {
              const cur = getPointCoordFromEpoch(ep, pt);
              if (!cur || bVal === null) return null;
              return roundPrecision((cur[comp.key] - bVal) * 1000, 1);
            }),
          };
        });
        charts.push({
          id: `s3d-split-${comp.key}`,
          title: comp.title,
          subtitle: `${cover.siteLocation || project.name}`,
          siteTitle: cover.siteLocation || project.name,
          legendTitle: 'Monitoring Targets',
          type: 'line',
          xLabels: xDateLabels,
          yLabel: comp.yLabel,
          series,
          zeroLine: true,
          layoutHint: 'landscape',
        });
      }
    }
  } else {
    // Single-epoch fallback bar chart
    const topRows = [...computed.rows]
      .filter((r) => r.deltaBase3dMm !== null)
      .sort((a, b) => (b.deltaBase3dMm ?? 0) - (a.deltaBase3dMm ?? 0))
      .slice(0, 12);
    if (topRows.length > 0) {
      charts.push({
        id: 's3d-mag-chart',
        title: '3D Prism Surveys — Peak Vector Displacement vs Baseline',
        subtitle: `Epoch: ${target.label || formatShortDate(target.timestamp)} (mm)`,
        siteTitle: cover.siteLocation || project.name,
        legendTitle: 'Monitoring Targets',
        type: 'bar',
        xLabels: topRows.map((r) => r.point.pointId),
        yLabel: '3D Vector (mm)',
        series: [
          {
            label: '3D Displacement (mm)',
            color: '#008080',
            values: topRows.map((r) => r.deltaBase3dMm),
          },
          {
            label: 'Vertical dZ (mm)',
            color: '#EA580C',
            values: topRows.map((r) => r.deltaBaseElevMm),
          },
        ],
        zeroLine: true,
        layoutHint: 'landscape',
      });
    }
  }

  // Generate Location Plans (per group when multi-group, or combined site plan)
  const locationPlans: ReportLocationPlanSpec[] = [];
  const activeSketch = data.sketches.find((s) => s.id === data.activeSketchId) ?? data.sketches.find((s) => s.georeferenced);
  const bgBounds =
    activeSketch?.georeferenced &&
    activeSketch.minEasting !== undefined &&
    activeSketch.maxEasting !== undefined &&
    activeSketch.minNorthing !== undefined &&
    activeSketch.maxNorthing !== undefined
      ? {
          minE: activeSketch.minEasting,
          maxE: activeSketch.maxEasting,
          minN: activeSketch.minNorthing,
          maxN: activeSketch.maxNorthing,
        }
      : undefined;

  const makePlan = (id: string, title: string, pts: typeof data.points, groupName?: string): ReportLocationPlanSpec | null => {
    const valid = pts.filter((p) => {
      const c = getPointCoordFromEpoch(baselineEpoch, p);
      return Number.isFinite(c?.easting ?? p.baseEasting) && Number.isFinite(c?.northing ?? p.baseNorthing);
    });
    if (valid.length === 0) return null;

    const planPoints: ReportLocationPlanPoint[] = valid.map((p) => {
      const c = getPointCoordFromEpoch(baselineEpoch, p);
      const x = (c?.easting ?? p.baseEasting) as number;
      const y = (c?.northing ?? p.baseNorthing) as number;
      const missNote = getPointMissingNoteFromEpoch(target, p);
      const kind: ReportLocationPlanPoint['kind'] = isMissingDestroyed(missNote)
        ? 'destroyed'
        : isMissingObstructed(missNote)
          ? 'obstructed'
          : 'prism';
      return {
        id: p.id,
        label: p.pointId,
        x,
        y,
        kind,
        note: missNote || undefined,
      };
    });

    const planLines: ReportLocationPlanLine[] = (data.structureLines ?? [])
      .filter((sl) => {
        if (!groupName) return true;
        const gLower = groupName.toLowerCase();
        return (
          sl.name.toLowerCase().includes(gLower) ||
          (sl.assignedSetNames ?? []).some((sn) => sn.toLowerCase() === gLower) ||
          (sl.assignedPointIds ?? []).some((pid) => pts.some((p) => p.id === pid))
        );
      })
      .map((sl) => ({
        id: sl.id,
        label: sl.name,
        x1: sl.startE,
        y1: sl.startN,
        x2: sl.endE,
        y2: sl.endN,
        color: '#16A34A',
      }));

    return {
      id,
      title,
      groupName,
      points: planPoints,
      lines: planLines,
      backgroundDataUrl: activeSketch?.georeferenced ? activeSketch.dataUrl : undefined,
      backgroundBounds: bgBounds,
      included: true,
    };
  };

  if (hasMultipleGroups) {
    for (const [groupName, pts] of Array.from(pointGroups.entries())) {
      const plan = makePlan(
        `s3d-plan-${groupName.replace(/\W+/g, '_')}`,
        `${groupName} Location Plan`,
        pts,
        groupName
      );
      if (plan) locationPlans.push(plan);
    }
  } else {
    const plan = makePlan('s3d-plan-site', 'Site Location Plan', data.points);
    if (plan) locationPlans.push(plan);
  }

  return {
    key: 'surveys_3d',
    title: '3D Total Station Prism Surveys',
    category: 'Manual Monitoring',
    included: true,
    narrative: `Monitored ${data.points.length} 3D prism(s) across ${sorted.length} epoch(s), latest dated ${formatShortDate(
      target.timestamp
    )}. Maximum 3D vector displacement was ${peakPt}. ${
      alertCount > 0 || warningCount > 0
        ? `${alertCount} prism(s) exceeded action limit (${alertThresh} mm) and ${warningCount} exceeded warning limit (${warnThresh} mm).`
        : 'All prisms remain within trigger limits.'
    }`,
    includeTables: true,
    includeGraphs: charts.length > 0,
    tables: [
      {
        id: 's3d-table',
        title: `3D Prism Displacements vs Baseline — ${target.label || formatShortDate(target.timestamp)}`,
        columns: ['Prism ID', 'Set', 'dE (mm)', 'dN (mm)', 'dZ (mm)', '3D Vector'],
        alignments: ['left', 'left', 'right', 'right', 'right', 'right'],
        rows,
      },
    ],
    charts,
    photos: [],
    groupedPositionTable,
    locationPlans,
    groupSummaries,
    statusFindings,
    peakMovementSummary: peakPt,
    alertCount,
    warningCount,
  };
}

function buildTunnelSection(
  project: Project,
  cover: ProjectReportCoverConfig
): ReportSectionDraft | null {
  const data = project.tunnelData;
  if (!data || data.sections.length === 0 || data.epochs.length === 0) return null;

  const sortedEpochs = [...data.epochs].sort(
    (a, b) => new Date(a.timestamp).getTime() - new Date(b.timestamp).getTime()
  );
  const inPeriod = sortedEpochs.filter((e) =>
    isWithinPeriod(e.timestamp, cover.periodFrom, cover.periodTo, cover.filterByPeriod)
  );
  const target = inPeriod[inPeriod.length - 1] ?? sortedEpochs[sortedEpochs.length - 1];
  const computed = computeTunnelMonitoringState(data, target?.id ?? null);

  let peakMm = 0;
  let peakDesc = '—';
  let alertCount = 0;
  let warningCount = 0;

  const sectionRows: ReportTableRow[] = computed.sectionStates.map((st) => {
    const sevIdx = st.worstAlert.severityIndex;
    const status: 'normal' | 'warning' | 'alert' =
      sevIdx >= 2 ? 'alert' : sevIdx === 1 ? 'warning' : 'normal';
    if (status === 'alert') alertCount += 1;
    else if (status === 'warning') warningCount += 1;

    const maxD = st.maxSectionDispMm ?? 0;
    if (st.maxSectionDispMm !== null && maxD >= peakMm) {
      peakMm = maxD;
      peakDesc = `${st.section.sectionCode} (${maxD.toFixed(1)} mm)`;
    }

    const chordSummary =
      st.chordDeltas.length > 0
        ? st.chordDeltas
            .filter((c) => c.deltaMm !== null)
            .slice(0, 2)
            .map((c) => `${c.chord.label}: ${c.deltaMm!.toFixed(1)} mm`)
            .join('; ') || '—'
        : '—';

    return {
      id: `tun-sec-${st.section.id}`,
      included: true,
      cells: [
        st.tunnel?.name || 'Tunnel',
        st.section.sectionCode,
        st.sectionKind === 'track_only' ? 'Track Only' : 'Full Ring',
        st.maxSectionDispMm !== null ? `${st.maxSectionDispMm.toFixed(1)} mm` : '—',
        chordSummary,
        st.worstAlert.label || 'Nominal',
      ],
      status,
    };
  });

  const barStates = computed.sectionStates
    .filter((st) => st.maxSectionDispMm !== null)
    .slice(0, 14);

  const charts: ReportChartSpec[] =
    barStates.length > 0
      ? [
          {
            id: 'tunnel-section-disp',
            title: 'Tunnel Section Peak Displacement vs Baseline',
            subtitle: `Epoch: ${target?.label || formatShortDate(target?.timestamp)} (${data.tunnels.length} bore(s))`,
            type: 'bar',
            xLabels: barStates.map((st) => st.section.sectionCode),
            yLabel: 'Max Disp. (mm)',
            series: [
              {
                label: 'Max Section Displacement (mm)',
                color: '#0F766E',
                values: barStates.map((st) => st.maxSectionDispMm),
              },
            ],
            zeroLine: false,
          },
        ]
      : [];

  return {
    key: 'tunnel_monitoring',
    title: 'Tunnel Convergence & Ring Monitoring',
    category: 'Manual Monitoring',
    included: true,
    narrative: `Assessed ${data.tunnels.length} tunnel bore(s) comprising ${data.sections.length} cross-section(s) and ${data.instruments.length} instrument(s) for epoch ${
      target?.label || formatShortDate(target?.timestamp)
    }. Peak section movement recorded at ${peakDesc}. ${
      alertCount > 0 || warningCount > 0
        ? `${alertCount} section(s) are at Red/Action alert and ${warningCount} section(s) are at Amber/Warning.`
        : 'All monitored tunnel sections remain nominal.'
    }`,
    includeTables: true,
    includeGraphs: charts.length > 0,
    tables: [
      {
        id: 'tunnel-sections-table',
        title: `Tunnel Sections Status — ${target?.label || formatShortDate(target?.timestamp)}`,
        columns: ['Tunnel', 'Section', 'Type', 'Max Disp.', 'Key Chords', 'Alert Status'],
        alignments: ['left', 'left', 'left', 'right', 'left', 'center'],
        rows: sectionRows,
      },
    ],
    charts,
    photos: [],
    peakMovementSummary: peakDesc,
    alertCount,
    warningCount,
  };
}

function buildDcpSection(
  project: Project,
  cover: ProjectReportCoverConfig
): ReportSectionDraft | null {
  const tests = project.dcpTests ?? [];
  if (tests.length === 0) return null;

  const inPeriod = tests.filter((t) =>
    isWithinPeriod(t.testDate, cover.periodFrom, cover.periodTo, cover.filterByPeriod)
  );
  const activeTests = inPeriod.length > 0 ? inPeriod : tests;

  const rows: ReportTableRow[] = [];
  let minCbr = Infinity;
  let weakTest = '';

  const charts: ReportChartSpec[] = [];

  for (const t of activeTests) {
    const analysis = computeDcpAnalysis(t);
    const weightedCbr = analysis.weightedMeanCbrPct;
    const minLayer = analysis.minIntervalCbrPct;
    if (minLayer !== null && minLayer < minCbr) {
      minCbr = minLayer;
      weakTest = `${t.testId} (${minLayer.toFixed(1)}% CBR)`;
    }

    rows.push({
      id: `dcp-${t.id}`,
      included: true,
      cells: [
        t.testId,
        t.location || '—',
        formatShortDate(t.testDate),
        analysis.formula.shortName,
        `${analysis.totalDepthMm} mm`,
        minLayer !== null ? `${minLayer.toFixed(1)}%` : '—',
        weightedCbr !== null ? `${weightedCbr.toFixed(1)}%` : '—',
      ],
      status:
        minLayer !== null && minLayer < t.targetCbrPct
          ? 'warning'
          : 'normal',
    });

    if (analysis.intervals.length > 0 && charts.length < 2) {
      charts.push({
        id: `dcp-cbr-${t.id}`,
        title: `DCP Profile — ${t.testId} (${t.location || 'Site Test'})`,
        subtitle: `Estimated CBR (%) by depth using ${analysis.formula.shortName}`,
        type: 'bar',
        xLabels: analysis.intervals.slice(0, 12).map((iv) => `${iv.toDepthMm}mm`),
        yLabel: 'CBR (%)',
        series: [
          {
            label: 'Estimated CBR (%)',
            color: '#059669',
            values: analysis.intervals
              .slice(0, 12)
              .map((iv) => roundPrecision(iv.cbrPct, 1)),
          },
        ],
        referenceValue: t.targetCbrPct,
        referenceLabel: `Target ${t.targetCbrPct}%`,
      });
    }
  }

  return {
    key: 'dcp_cbr',
    title: 'DCP to CBR Ground Testing',
    category: 'Ground Testing',
    included: true,
    narrative: `Summarizes ${activeTests.length} Dynamic Cone Penetrometer (DCP) test(s) converted to California Bearing Ratio (CBR %). ${
      weakTest
        ? `Lowest recorded interval strength was ${weakTest}.`
        : ''
    }`,
    includeTables: true,
    includeGraphs: charts.length > 0,
    tables: [
      {
        id: 'dcp-summary-table',
        title: 'DCP to CBR Test Summary',
        columns: ['Test ID', 'Location', 'Date', 'Correlation', 'Max Depth', 'Min CBR', 'Avg CBR'],
        alignments: ['left', 'left', 'left', 'left', 'right', 'right', 'right'],
        rows,
      },
    ],
    charts,
    photos: [],
    alertCount: 0,
    warningCount: rows.filter((r) => r.status === 'warning').length,
  };
}

function buildShiftReportsSection(
  project: Project,
  cover: ProjectReportCoverConfig
): ReportSectionDraft | null {
  const reports = project.shiftReports ?? [];
  if (reports.length === 0) return null;

  const sorted = [...reports].sort(
    (a, b) => new Date(a.date).getTime() - new Date(b.date).getTime()
  );
  const inPeriod = sorted.filter((r) =>
    isWithinPeriod(r.date, cover.periodFrom, cover.periodTo, cover.filterByPeriod)
  );
  const list = inPeriod.length > 0 ? inPeriod : sorted;

  const photos: ReportPhotoItem[] = [];
  let sheqIssues = 0;

  const rows: ReportTableRow[] = list.map((sr) => {
    const hasIssue =
      sr.sheq.q3QualityIssues === 'yes' ||
      sr.sheq.q4HealthSafetyIssues === 'yes' ||
      sr.sheq.q5EnvironmentalIssues === 'yes';
    if (hasIssue) sheqIssues += 1;

    for (const p of sr.photos ?? []) {
      if (p.dataUrl && photos.length < 8) {
        photos.push({
          id: p.id,
          caption: p.caption || `Shift ${formatShortDate(sr.date)} site photo`,
          sourceLabel: `Shift · ${formatShortDate(sr.date)}`,
          takenAt: p.takenAt,
          dataUrl: p.dataUrl,
        });
      }
    }

    return {
      id: `sr-${sr.id}`,
      included: true,
      cells: [
        formatShortDate(sr.date),
        sr.jobNumber || '—',
        sr.siteSupervisorNames || '—',
        sr.shiftTotalHours || '—',
        String(sr.tasks.length),
        hasIssue ? 'Issue Logged' : 'Clear',
      ],
      status: hasIssue ? 'warning' : 'normal',
    };
  });

  return {
    key: 'shift_reports',
    title: 'Daily Shift Reports & SHEQ Summary',
    category: 'Site Documentation',
    included: true,
    narrative: `Compiled ${list.length} shift report(s) detailing site supervision, shift durations, completed tasks, and SHEQ compliance. ${
      sheqIssues > 0
        ? `${sheqIssues} shift(s) recorded a Quality, H&S, or Environmental observation requiring follow-up.`
        : 'No SHEQ incidents or quality non-conformances were recorded during the reporting period.'
    }`,
    includeTables: true,
    includeGraphs: false,
    tables: [
      {
        id: 'shift-summary-table',
        title: 'Shift Log & SHEQ Compliance Summary',
        columns: ['Date', 'Job No.', 'Supervisor', 'Hours', 'Tasks', 'SHEQ'],
        alignments: ['left', 'left', 'left', 'right', 'right', 'center'],
        rows,
      },
    ],
    charts: [],
    photos,
    alertCount: 0,
    warningCount: sheqIssues,
  };
}

function buildInclinometersSection(
  project: Project
): ReportSectionDraft | null {
  const bhs = project.inclinometers ?? [];
  if (bhs.length === 0) return null;

  const summaryRows: ReportTableRow[] = [];
  const charts: ReportChartSpec[] = [];
  const photos: ReportPhotoItem[] = [];
  let maxResultant = 0;
  let peakLabel = '';
  let warnings = 0;
  let alerts = 0;

  for (const bh of bhs) {
    const sorted = sortManualSurveysChronologically(bh.manualSurveys);
    const visibleSurveys = sorted.filter(isManualSurveyVisible);
    const baseline =
      sorted.find((s) => s.id === bh.baselineSurveyId) ?? sorted[0] ?? null;
    const latest =
      visibleSurveys.length > 0
        ? visibleSurveys[visibleSurveys.length - 1]
        : null;
    const prof = latest
      ? computeSingleSurveyProfile(
          latest,
          baseline && latest.id !== baseline.id ? baseline : null,
          bh.installation.grooveAzimuthADeg
        )
      : null;

    const ipiLatest =
      bh.ipiConfig?.enabled && bh.ipiConfig.epochs.length > 0
        ? computeIpiProfile(
            bh.ipiConfig,
            bh.ipiConfig.epochs[bh.ipiConfig.epochs.length - 1]
          )
        : null;

    const bhMaxRes = Math.max(
      prof?.maxResultantDeltaMm ?? 0,
      ipiLatest?.maxResultantMm ?? 0
    );
    const customAlerts = getEffectiveInclinometerAlerts(bh);
    const enabledAlerts = getEnabledInclinometerAlerts(customAlerts);
    const breached = evaluateInclinometerAlert(bhMaxRes, customAlerts);
    const highestThreshold =
      enabledAlerts.length > 0
        ? enabledAlerts[enabledAlerts.length - 1].thresholdMm
        : null;
    const status: 'normal' | 'warning' | 'alert' = !breached
      ? 'normal'
      : enabledAlerts.length >= 2 &&
        highestThreshold !== null &&
        breached.thresholdMm >= highestThreshold
      ? 'alert'
      : 'warning';
    if (status === 'alert') alerts += 1;
    else if (status === 'warning') warnings += 1;

    if (bhMaxRes > maxResultant) {
      maxResultant = bhMaxRes;
      peakLabel = `${bh.name} (${bhMaxRes.toFixed(2)} mm resultant${
        prof?.maxResultantDepthM !== null && prof?.maxResultantDepthM !== undefined
          ? ` @ ${prof.maxResultantDepthM.toFixed(1)} ${project.unit}`
          : ''
      })`;
    }

    summaryRows.push({
      id: `inc-sum-${bh.id}`,
      included: true,
      cells: [
        bh.name,
        bh.installation.casingBottomDepth !== null
          ? `${bh.installation.casingBottomDepth.toFixed(1)} ${project.unit}`
          : '—',
        `${bh.installation.grooveAzimuthADeg.toFixed(0)}°`,
        `${visibleSurveys.length}${visibleSurveys.length !== sorted.length ? `/${sorted.length}` : ''}`,
        bh.ipiConfig?.enabled ? `${bh.ipiConfig.sensors.length} IPI` : 'Manual',
        prof ? `${prof.maxAbsCumDeltaAMm.toFixed(2)} mm` : '—',
        bhMaxRes > 0 ? `${bhMaxRes.toFixed(2)} mm` : '0.00 mm',
      ],
      status,
    });

    if (prof && prof.rows.length >= 2) {
      charts.push({
        id: `inc-chart-${bh.id}`,
        title: `${bh.name} — Cumulative Lateral Displacement Profile`,
        subtitle: `Latest survey (${latest ? formatShortDate(latest.timestamp) : '—'}) vs Baseline`,
        type: 'line',
        xLabels: prof.rows.map((p) => `${p.depthM.toFixed(1)}${project.unit}`),
        yLabel: 'Cumulative Δ (mm)',
        series: [
          {
            label: 'Axis A (mm)',
            color: '#0284C7',
            values: prof.rows.map((p) =>
              roundPrecision(p.deltaCumAMm ?? p.cumAMm, 2)
            ),
          },
          {
            label: 'Axis B (mm)',
            color: '#EA580C',
            values: prof.rows.map((p) =>
              roundPrecision(p.deltaCumBMm ?? p.cumBMm, 2)
            ),
          },
        ],
        zeroLine: true,
      });
    }

    for (const p of bh.installation.photos ?? []) {
      if (p.dataUrl && photos.length < 6) {
        photos.push({
          id: p.id,
          caption: p.caption || `${bh.name} inclinometer installation`,
          sourceLabel: `Inclinometer · ${bh.name}`,
          takenAt: p.takenAt,
          dataUrl: p.dataUrl,
        });
      }
    }
  }

  return {
    key: 'inclinometers',
    title: 'Inclinometer Monitoring (Manual & IPI)',
    category: 'Borehole Monitoring',
    included: true,
    narrative: `Covers ${bhs.length} inclinometer borehole(s) including casing installation records, manual traversing probe profiles, and In-Place Inclinometer (IPI) strings. ${
      peakLabel
        ? `Peak cumulative resultant lateral displacement was recorded at ${peakLabel}.`
        : 'All boreholes remained at baseline reference.'
    }`,
    includeTables: true,
    includeGraphs: charts.length > 0,
    tables: [
      {
        id: 'inclinometers-summary-table',
        title: 'Inclinometer Borehole Summary & Peak Lateral Displacement',
        columns: [
          'Borehole',
          'Casing Base',
          'A+ Azimuth',
          'Manual Surveys',
          'IPI Config',
          'Max |ΔA|',
          'Max Resultant',
        ],
        alignments: ['left', 'right', 'right', 'right', 'left', 'right', 'right'],
        rows: summaryRows,
      },
    ],
    charts,
    photos,
    peakMovementSummary: peakLabel || 'At baseline',
    alertCount: alerts,
    warningCount: warnings,
  };
}

function buildStrainGaugesSection(
  project: Project
): ReportSectionDraft | null {
  const gauges = project.strainGauges ?? [];
  if (gauges.length === 0) return null;

  const rows: ReportTableRow[] = [];
  const charts: ReportChartSpec[] = [];
  const photos: ReportPhotoItem[] = [];
  let maxAbsUe = 0;
  let peakLabel = '';
  let warnings = 0;
  let alerts = 0;

  for (const g of gauges) {
    const spec = STRAIN_GAUGE_CATALOG[g.gaugeType];
    const sorted = sortStrainReadingsChronologically(g.readings);
    const computed = sorted.map((r) => computeStrainReading(g, r));
    const latest = computed.length > 0 ? computed[computed.length - 1] : null;
    const status =
      latest?.status === 'action'
        ? 'alert'
        : latest?.status === 'warning'
          ? 'warning'
          : 'normal';
    if (status === 'alert') alerts += 1;
    else if (status === 'warning') warnings += 1;

    if (
      latest?.loadMicrostrain !== null &&
      latest?.loadMicrostrain !== undefined &&
      Math.abs(latest.loadMicrostrain) > maxAbsUe
    ) {
      maxAbsUe = Math.abs(latest.loadMicrostrain);
      peakLabel = `${g.gaugeId} (${latest.loadMicrostrain > 0 ? '+' : ''}${latest.loadMicrostrain.toFixed(1)} με${
        latest.stressMpa !== null ? ` / ${latest.stressMpa.toFixed(1)} MPa` : ''
      })`;
    }

    rows.push({
      id: `sg-sum-${g.id}`,
      included: true,
      cells: [
        g.gaugeId,
        spec.shortLabel,
        g.structuralElement || '—',
        [g.nodeSerialNumber, g.nodeChannelNumber].filter(Boolean).join(' / ') || '—',
        latest?.loadMicrostrain !== null && latest?.loadMicrostrain !== undefined
          ? `${latest.loadMicrostrain > 0 ? '+' : ''}${latest.loadMicrostrain.toFixed(1)} με`
          : '—',
        latest?.stressMpa !== null && latest?.stressMpa !== undefined
          ? `${latest.stressMpa.toFixed(2)} MPa`
          : '—',
        latest ? formatShortDate(latest.reading.timestamp) : '—',
      ],
      status,
    });

    if (computed.length >= 2) {
      charts.push({
        id: `sg-chart-${g.id}`,
        title: `${g.gaugeId} — Load Microstrain Trend`,
        subtitle: `${spec.shortLabel} · Thermal-corrected load strain (με)`,
        type: 'line',
        xLabels: computed.map((c) => formatShortDate(c.reading.timestamp)),
        yLabel: 'Load Strain (με)',
        series: [
          {
            label: `${g.gaugeId} (με)`,
            color: '#0284C7',
            values: computed.map((c) => c.loadMicrostrain),
          },
        ],
        zeroLine: true,
      });
    }

    for (const p of g.photos ?? []) {
      if (p.dataUrl && photos.length < 6) {
        photos.push({
          id: p.id,
          caption: p.caption || `${g.gaugeId} strain gauge installation`,
          sourceLabel: `Strain Gauge · ${g.gaugeId}`,
          takenAt: p.takenAt,
          dataUrl: p.dataUrl,
        });
      }
    }
  }

  return {
    key: 'strain_gauges',
    title: 'Strain Gauge Structural Monitoring',
    category: 'Structural Monitoring',
    included: true,
    narrative: `Summarizes ${gauges.length} installed strain gauge(s) with automatic thermal expansion mismatch correction and elastic stress computation. ${
      peakLabel
        ? `Peak thermal-corrected load strain was recorded on ${peakLabel}.`
        : 'All gauges remained at baseline reference.'
    }`,
    includeTables: true,
    includeGraphs: charts.length > 0,
    tables: [
      {
        id: 'strain-gauges-summary',
        title: 'Strain Gauge Schedule & Latest Load Strain / Stress',
        columns: [
          'Gauge ID',
          'Type',
          'Structural Element',
          'Node / Ch.',
          'Load Strain',
          'Stress',
          'Latest Date',
        ],
        alignments: ['left', 'left', 'left', 'left', 'right', 'right', 'left'],
        rows,
      },
    ],
    charts,
    photos,
    peakMovementSummary: peakLabel || 'At baseline',
    alertCount: alerts,
    warningCount: warnings,
  };
}

export function synthesizeExecutiveContent(
  projectName: string,
  cover: ProjectReportCoverConfig,
  sections: ReportSectionDraft[]
): {
  executiveSummary: string;
  keyFindings: string[];
  recommendations: string[];
  kpis: ReportKpiMetric[];
} {
  const activeSections = sections.filter((s) => s.included);
  const cadenceLabel =
    cover.cadence === 'weekly'
      ? 'weekly'
      : cover.cadence === 'monthly'
        ? 'monthly'
        : 'post-survey';

  const periodText =
    cover.periodFrom && cover.periodTo
      ? `from ${formatShortDate(cover.periodFrom)} to ${formatShortDate(cover.periodTo)}`
      : `issued ${formatShortDate(cover.issueDate)}`;

  const totalAlerts = activeSections.reduce((sum, s) => sum + s.alertCount, 0);
  const totalWarnings = activeSections.reduce((sum, s) => sum + s.warningCount, 0);
  const totalTableRows = activeSections.reduce(
    (sum, s) =>
      sum +
      s.tables.reduce(
        (ts, tbl) => ts + tbl.rows.filter((r) => r.included).length,
        0
      ),
    0
  );
  const totalCharts = activeSections.reduce(
    (sum, s) => sum + (s.includeGraphs ? s.charts.length : 0),
    0
  );

  const sectionNames = activeSections.map((s) => s.title);

  let executiveSummary: string;
  if (activeSections.length === 0) {
    executiveSummary = `No instrumentation sections are currently selected for ${projectName}. Select one or more populated modules to generate a complete executive summary.`;
  } else {
    const scopeLine =
      sectionNames.length === 1
        ? sectionNames[0]
        : `${sectionNames.slice(0, -1).join(', ')} and ${sectionNames[sectionNames.length - 1]}`;
    const statusSentence =
      totalAlerts > 0
        ? `A total of ${totalAlerts} action/red alert item(s) and ${totalWarnings} warning/amber observation(s) were identified and require immediate engineering review.`
        : totalWarnings > 0
          ? `No action/red threshold breaches were recorded; however, ${totalWarnings} warning/amber observation(s) should continue to be monitored closely.`
          : `All selected instrumentation systems remained within nominal operating thresholds with zero alert breaches recorded.`;

    executiveSummary = `This ${cadenceLabel} geotechnical report presents the monitoring and installation findings for ${projectName} ${periodText}. The report covers ${activeSections.length} engineering module(s): ${scopeLine}. Across the included datasets (${totalTableRows} verified data rows and ${totalCharts} summary chart(s)), field measurements have been checked against baseline references and configured project triggers. ${statusSentence}`;
  }

  const keyFindings: string[] = [];
  for (const s of activeSections) {
    if (s.peakMovementSummary) {
      keyFindings.push(`${s.title}: Peak recorded response — ${s.peakMovementSummary}.`);
    } else if (s.alertCount > 0) {
      keyFindings.push(
        `${s.title}: ${s.alertCount} alert condition(s) flagged requiring engineering verification.`
      );
    } else if (s.warningCount > 0) {
      keyFindings.push(
        `${s.title}: ${s.warningCount} warning/observation item(s) noted.`
      );
    } else {
      keyFindings.push(
        `${s.title}: Data reviewed and nominal (${s.tables.reduce(
          (sum, t) => sum + t.rows.filter((r) => r.included).length,
          0
        )} tabulated entries).`
      );
    }
  }

  const recommendations: string[] = [];
  if (totalAlerts > 0) {
    recommendations.push(
      'Investigate and validate all Action/Red threshold exceedances with the site engineering team and confirm whether additional check surveys or mitigation measures are required.'
    );
  }
  if (totalWarnings > 0) {
    recommendations.push(
      'Increase monitoring observation frequency on Warning/Amber instruments to verify trend stabilization over the next reporting cycle.'
    );
  }
  recommendations.push(
    'Continue routine instrument monitoring on the scheduled frequency and maintain full offline/cloud backups of survey data and calibration certificates.'
  );
  recommendations.push(
    'Record any site activities, excavations, dewatering changes, or casing adjustments in the field diary to correlate structural/ground movement trends.'
  );

  const kpis: ReportKpiMetric[] = [
    {
      id: 'kpi-modules',
      label: 'Included Modules',
      value: String(activeSections.length),
      context: 'Selected instrumentation chapters',
      status: 'normal',
    },
    {
      id: 'kpi-rows',
      label: 'Verified Data Rows',
      value: String(totalTableRows),
      context: `${totalCharts} embedded chart(s)`,
      status: 'normal',
    },
    {
      id: 'kpi-warnings',
      label: 'Warnings / Amber',
      value: String(totalWarnings),
      context: totalWarnings > 0 ? 'Monitor closely' : 'None flagged',
      status: totalWarnings > 0 ? 'warning' : 'normal',
    },
    {
      id: 'kpi-alerts',
      label: 'Alerts / Red',
      value: String(totalAlerts),
      context: totalAlerts > 0 ? 'Review required' : 'All nominal',
      status: totalAlerts > 0 ? 'alert' : 'normal',
    },
  ];

  return { executiveSummary, keyFindings, recommendations, kpis };
}

export function buildProjectReportDraft(
  project: Project,
  options?: {
    cover?: ProjectReportCoverConfig;
    flags?: ProjectReportContentFlags;
    selectedSectionKeys?: Record<ProjectReportSectionKey, boolean>;
  }
): ProjectReportDraft {
  const availability = inspectProjectReportAvailability(project);
  const cover = options?.cover ?? createDefaultCoverConfig(project, 'weekly');
  const flags = options?.flags ?? createDefaultContentFlags();

  const selectedSectionKeys: Record<ProjectReportSectionKey, boolean> =
    options?.selectedSectionKeys ??
    availability.reduce(
      (acc, item) => {
        acc[item.key] = item.available;
        return acc;
      },
      {} as Record<ProjectReportSectionKey, boolean>
    );

  const builtSections: ReportSectionDraft[] = [];

  const builders: Array<{
    key: ProjectReportSectionKey;
    fn: () => ReportSectionDraft | null;
  }> = [
    { key: 'magex_readings', fn: () => buildMagexReadingsSection(project, cover) },
    { key: 'magex_installations', fn: () => buildMagexInstallationsSection(project) },
    { key: 'vwp_installations', fn: () => buildVwpInstallationsSection(project) },
    { key: 'ipx_installations', fn: () => buildIpxSection(project) },
    { key: 'inclinometers', fn: () => buildInclinometersSection(project) },
    { key: 'strain_gauges', fn: () => buildStrainGaugesSection(project) },
    { key: 'crack_meters', fn: () => buildCrackMetersSection(project, cover) },
    { key: 'levelling', fn: () => buildLevellingSection(project, cover) },
    { key: 'surveys_3d', fn: () => buildSurvey3dSection(project, cover) },
    { key: 'tunnel_monitoring', fn: () => buildTunnelSection(project, cover) },
    { key: 'dcp_cbr', fn: () => buildDcpSection(project, cover) },
    { key: 'shift_reports', fn: () => buildShiftReportsSection(project, cover) },
  ];

  for (const b of builders) {
    if (!selectedSectionKeys[b.key]) continue;
    const sec = b.fn();
    if (sec) {
      sec.includeTables = flags.includeDataTables;
      sec.includeGraphs = flags.includeGraphs && sec.charts.length > 0;
      builtSections.push(sec);
    }
  }

  const synth = synthesizeExecutiveContent(project.name, cover, builtSections);

  const groupSummaries: ReportGroupSummaryItem[] = builtSections.flatMap(
    (s) => s.groupSummaries ?? []
  );

  // Enrich cover's Instrumentation Installed notes with any auto-detected target/status notes
  const autoStatusBullets = builtSections.flatMap((s) => s.statusFindings ?? []);
  const effectiveCover: ProjectReportCoverConfig = {
    ...cover,
    instrumentationInstalledNotes:
      options?.cover?.instrumentationInstalledNotes &&
      options.cover.instrumentationInstalledNotes.length > 0
        ? options.cover.instrumentationInstalledNotes
        : [
            'Please read the information below in conjunction with the graphs, tables and drawings provided within this report.',
            ...autoStatusBullets,
            'All previous readings are shown within this report.',
          ],
  };

  const scheduleRows = buildSurveyScheduleRows(project, selectedSectionKeys);

  return {
    projectId: project.id,
    projectName: project.name,
    unit: project.unit,
    cover: effectiveCover,
    flags,
    selectedSectionKeys,
    scheduleRows,
    executiveSummary: synth.executiveSummary,
    groupSummaries,
    keyFindings: synth.keyFindings,
    recommendations: synth.recommendations,
    kpis: synth.kpis,
    sections: builtSections,
    generatedAtIso: new Date().toISOString(),
  };
}

export function formatCadenceLabel(cadence: ProjectReportCadence): string {
  return cadence === 'weekly'
    ? 'Weekly Report'
    : cadence === 'monthly'
      ? 'Monthly Report'
      : 'Post-Survey Report';
}

export function formatReportDateRange(cover: ProjectReportCoverConfig): string {
  if (cover.periodFrom && cover.periodTo) {
    return `${formatDateTimeShort(`${cover.periodFrom}T00:00:00`).split(',')[0]} — ${
      formatDateTimeShort(`${cover.periodTo}T00:00:00`).split(',')[0]
    }`;
  }
  return formatShortDate(cover.issueDate);
}
