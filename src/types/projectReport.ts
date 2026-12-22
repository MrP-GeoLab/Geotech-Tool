export type ProjectReportCadence = 'weekly' | 'monthly' | 'post_survey';

export type ReportTemplateStyle = 'manual_survey' | 'standard';

export type Survey3dChartMode = 'by_group' | 'split_components' | 'both';

export type ProjectReportSectionKey =
  | 'magex_readings'
  | 'magex_installations'
  | 'vwp_installations'
  | 'ipx_installations'
  | 'inclinometers'
  | 'strain_gauges'
  | 'crack_meters'
  | 'levelling'
  | 'surveys_3d'
  | 'tunnel_monitoring'
  | 'dcp_cbr'
  | 'shift_reports';

export interface ReportSectionAvailability {
  key: ProjectReportSectionKey;
  label: string;
  category: string;
  available: boolean;
  recordCount: number;
  summaryHint: string;
  latestDateIso: string | null;
}

export interface ReportKpiMetric {
  id: string;
  label: string;
  value: string;
  context: string;
  status: 'normal' | 'warning' | 'alert';
}

export interface ReportTableRow {
  id: string;
  included: boolean;
  cells: string[];
  status?: 'normal' | 'warning' | 'alert';
}

export interface ReportTableSpec {
  id: string;
  title: string;
  columns: string[];
  alignments?: Array<'left' | 'right' | 'center'>;
  rows: ReportTableRow[];
  note?: string;
}

export interface ReportChartSeries {
  label: string;
  color: string;
  values: Array<number | null>;
}

export interface ReportChartSpec {
  id: string;
  title: string;
  subtitle: string;
  type: 'line' | 'bar';
  xLabels: string[];
  yLabel: string;
  series: ReportChartSeries[];
  referenceValue?: number;
  referenceLabel?: string;
  zeroLine?: boolean;
  /** Optional site header shown on UnEarthed-style chart cards */
  siteTitle?: string;
  /** Optional legend heading (e.g. "Monitoring Targets") */
  legendTitle?: string;
  /** Grouping hint for PDF stacking: 'stacked' fits 2 per portrait page; 'landscape' gets full width */
  layoutHint?: 'stacked' | 'landscape' | 'inline';
  /** Optional group name so combined table + chart pages can match them */
  groupName?: string;
}

export interface ReportPhotoItem {
  id: string;
  caption: string;
  sourceLabel: string;
  takenAt?: string;
  dataUrl: string;
  /** 'baseline' photos render 2-per-page portrait with centered header */
  kind?: 'site' | 'baseline' | 'location_plan';
}

export interface ReportDocumentHistoryRow {
  id: string;
  revision: string;
  date: string;
  preparedBy: string;
  status: string;
}

export interface ReportScheduleRow {
  id: string;
  included: boolean;
  date: string;
  survey: string;
  weather: string;
  surveyor: string;
}

export interface ReportEquipmentSpec {
  id: string;
  instrument: string;
  model: string;
  specs: string;
}

export interface ReportTriggerLimitsSummary {
  green: string;
  amber: string;
  red: string;
}

export interface GroupedPositionEpochMeta {
  id: string;
  label: string;
  dateText: string;
  /** True when delta-to-previous columns should be shown (omitted for first post-baseline epoch) */
  showDiffToPrev: boolean;
  isBaseline?: boolean;
}

export interface GroupedPositionPointEpochCell {
  epochId: string;
  easting: string;
  northing: string;
  level: string;
  dEBase: string;
  dNBase: string;
  dElevBase: string;
  dEPrev: string;
  dNPrev: string;
  dElevPrev: string;
  /** Non-empty when reading is missing (e.g. "Prism Destroyed", "Obstructed by new permanent fence") */
  statusText: string;
}

export interface GroupedPositionPointRow {
  id: string;
  included: boolean;
  pointId: string;
  description: string;
  baseEasting: string;
  baseNorthing: string;
  baseLevel: string;
  epochs: GroupedPositionPointEpochCell[];
  status?: 'normal' | 'warning' | 'alert';
}

export interface GroupedPositionGroup {
  id: string;
  title: string;
  included: boolean;
  rows: GroupedPositionPointRow[];
}

export interface GroupedPositionTableSpec {
  id: string;
  title: string;
  accuracyNote: string;
  baselineLabel: string;
  includeDescriptionColumn: boolean;
  epochs: GroupedPositionEpochMeta[];
  groups: GroupedPositionGroup[];
}

export interface ReportLocationPlanPoint {
  id: string;
  label: string;
  x: number;
  y: number;
  kind: 'prism' | 'destroyed' | 'obstructed' | 'telltale' | 'levelling';
  note?: string;
}

export interface ReportLocationPlanLine {
  id: string;
  label: string;
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  color: string;
}

export interface ReportLocationPlanSpec {
  id: string;
  title: string;
  groupName?: string;
  points: ReportLocationPlanPoint[];
  lines: ReportLocationPlanLine[];
  backgroundDataUrl?: string;
  backgroundBounds?: {
    minE: number;
    maxE: number;
    minN: number;
    maxN: number;
  };
  included: boolean;
}

export interface TellTaleCrosshairEpoch {
  id: string;
  label: string;
  dateText: string;
  tempText: string;
  topMm: string;
  bottomMm: string;
  leftMm: string;
  rightMm: string;
}

export interface TellTaleCrosshairGaugeSpec {
  id: string;
  refNo: string;
  displayTitle: string;
  location: string;
  included: boolean;
  baselineDateText: string;
  baselinePhotoDataUrl?: string;
  thumbnailPhotoDataUrl?: string;
  epochs: TellTaleCrosshairEpoch[];
}

export interface ReportGroupSummaryItem {
  id: string;
  heading: string;
  text: string;
}

export interface ReportSectionDraft {
  key: ProjectReportSectionKey;
  title: string;
  category: string;
  included: boolean;
  narrative: string;
  includeTables: boolean;
  includeGraphs: boolean;
  tables: ReportTableSpec[];
  charts: ReportChartSpec[];
  photos: ReportPhotoItem[];
  /** Multi-epoch spreadsheet-style table matching UnEarthed manual survey reports */
  groupedPositionTable?: GroupedPositionTableSpec;
  /** Auto-generated CAD-style location plans for 3D Prism / Levelling sets */
  locationPlans?: ReportLocationPlanSpec[];
  /** Tell-tale crack gauge crosshair sheet data (matching PDF 2 page 11) */
  tellTaleCrosshairGauges?: TellTaleCrosshairGaugeSpec[];
  /** Per-group executive summary snippets */
  groupSummaries?: ReportGroupSummaryItem[];
  /** Bullet lines describing lost/obstructed points for Executive Summary */
  statusFindings?: string[];
  peakMovementSummary?: string;
  alertCount: number;
  warningCount: number;
}

export interface ProjectReportCoverConfig {
  templateStyle: ReportTemplateStyle;
  survey3dChartMode: Survey3dChartMode;
  title: string;
  subtitle: string;
  cadence: ProjectReportCadence;
  reportRef: string;
  revision: string;
  documentStatus: string;
  jobNumber: string;
  companyName: string;
  siteLocation: string;
  periodFrom: string;
  periodTo: string;
  filterByPeriod: boolean;
  issueDate: string;
  clientName: string;
  contractName: string;
  preparedBy: string;
  checkedBy: string;
  approvedBy: string;
  preparedBySignatureDataUrl: string | null;
  documentHistory: ReportDocumentHistoryRow[];
  surveyAccuracyNote: string;
  crackAccuracyNote: string;
  triggerLimits: ReportTriggerLimitsSummary;
  equipmentSpecs: ReportEquipmentSpec[];
  scheduleNotes: string[];
  instrumentationInstalledNotes: string[];
  summarySetHeading: string;
  useDefaultLogo: boolean;
  customLogoDataUrl: string | null;
}

export interface ProjectReportContentFlags {
  includeFrontCover: boolean;
  includeTableOfContents: boolean;
  includeSurveySchedule: boolean;
  includeExecutiveSummary: boolean;
  includeKpiSummary: boolean;
  includeTriggerLimits: boolean;
  includeEquipmentSpecs: boolean;
  includeDataTables: boolean;
  includeGraphs: boolean;
  includeLocationPlans: boolean;
  includeBaselineImages: boolean;
  includeRecommendations: boolean;
  includeSitePhotos: boolean;
  includeSignOff: boolean;
}

export interface ProjectReportDraft {
  projectId: string;
  projectName: string;
  unit: 'm' | 'ft';
  cover: ProjectReportCoverConfig;
  flags: ProjectReportContentFlags;
  selectedSectionKeys: Record<ProjectReportSectionKey, boolean>;
  scheduleRows: ReportScheduleRow[];
  executiveSummary: string;
  groupSummaries: ReportGroupSummaryItem[];
  keyFindings: string[];
  recommendations: string[];
  kpis: ReportKpiMetric[];
  sections: ReportSectionDraft[];
  generatedAtIso: string;
}
