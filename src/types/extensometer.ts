export type ReadingUnit = 'm' | 'ft';

export type DeltaUnit = 'mm' | 'native';

export type InputMethod = 'manual' | 'voice' | 'excel';

export type CasingAdjustmentType = 'none' | 'extension' | 'reduction';

export interface CasingAdjustment {
  type: CasingAdjustmentType;
  /** Always stored as a positive magnitude in the project's unit (m or ft). */
  amount: number;
}

export interface MagnetReading {
  id: string;
  label: string;
  value: number | null;
}

export interface ReadingSession {
  id: string;
  timestamp: string;
  operator?: string;
  /** Survey comments / site conditions / borehole damage notes */
  notes?: string;
  inputMethod: InputMethod;
  casingDepth: number | null;
  datum: number | null;
  magnets: MagnetReading[];
  /** Optional casing extension or reduction occurring prior to this survey */
  casingAdjustment?: CasingAdjustment;
}

export interface StrataLayer {
  id: string;
  fromDepth: number;
  toDepth: number;
  description: string;
  color: string;
}

export type MagExPlanningMode = 'depths' | 'from_base' | 'between_points';

export type CoordinateMode = 'en' | 'latlon' | 'both';

export interface InstallationMagnet {
  id: string;
  label: string;
  /** Depth below Ground Level (mBGL or ftBGL) */
  depthBgl: number | null;
  /** Distance upward from Bottom of Casing when planningMode === 'from_base' */
  distanceFromBase?: number | null;
  /** Spacing upward from previous point (Datum->M01, M01->M02) when planningMode === 'between_points' */
  spacingFromPrev: number | null;
}

export interface CompressedPhoto {
  id: string;
  dataUrl: string;
  caption?: string;
  takenAt: string;
  sizeKb: number;
}

export type GroutInputMode = 'ratio' | 'amounts' | 'manual_batch';

export type GroutBaseMaterial = 'water' | 'cement' | 'bentonite';

export interface GroutStartEstimate {
  capturedAt: string;
  boreholeDiameterMm: number | null;
  casingOuterDiameterMm: number | null;
  wastagePercent: number;
  cementBagWeightKg: number;
  bentoniteBagWeightKg: number;
  waterRatio: number;
  cementRatio: number;
  bentoniteRatio: number;
  cementBagsPerMix: number;
  groutedLengthM: number;
  casedLengthM: number;
  openPocketLengthM: number;
  neatVolumeL: number;
  designVolumeL: number;
  cementPerMixKg: number;
  bentonitePerMixKg: number;
  waterPerMixL: number;
  yieldPerMixL: number;
  slurryDensityKgPerL: number;
  estimatedMixesExact: number;
  estimatedMixesCeil: number;
  estimatedCementKg: number;
  estimatedCementBagsExact: number;
  estimatedCementBagsCeil: number;
  estimatedBentoniteKg: number;
  estimatedBentoniteBagsExact: number;
  estimatedBentoniteBagsCeil: number;
  estimatedWaterL: number;
}

export interface GroutMixConfig {
  boreholeDiameterMm: number | null;
  casingOuterDiameterMm: number | null;
  wastagePercent: number;
  cementBagWeightKg: number;
  bentoniteBagWeightKg: number;
  /** Weight ratio parts: Water : Cement : Bentonite */
  waterRatio: number;
  cementRatio: number;
  bentoniteRatio: number;
  /** Cement bags per mixer batch (e.g. 1 bag = 25 kg cement per mix) */
  cementBagsPerMix: number;
  /** Input method: 'ratio' (ratio + bags/mix), 'manual_batch' (ratio + chosen material amount), or 'amounts' (water L, cement kg, bentonite kg per mix) */
  inputMode?: GroutInputMode;
  /** Driving material, ratio & measured quantity used exclusively by Manual Top-up */
  manualBaseMaterial?: GroutBaseMaterial;
  manualBaseAmount?: number | null;
  manualWaterRatio?: number;
  manualCementRatio?: number;
  manualBentoniteRatio?: number;
  /** Optional remaining depth (in project units: m or ft) to top up in Manual Top-up mode */
  topUpRemainingDepth?: number | null;
  /** Explicit per-mix quantities used when inputMode === 'amounts' (null while cleared) */
  batchWaterL?: number | null;
  batchCementKg?: number | null;
  batchBentoniteKg?: number | null;
  /** Baseline borehole design estimate captured before top-up or mid-pour batch edits */
  startEstimate?: GroutStartEstimate;
  /** Snapshot saved before bulk-recalculating legacy auto-notes so the user can revert anytime */
  legacyAutoRecalcSnapshot?: LegacyAutoRecalcSnapshot;
}

export interface LegacyAutoRecalcEntryBackup {
  id: string;
  notes: string;
  materials?: DiaryEntryMaterials;
}

export interface LegacyAutoRecalcSnapshot {
  recalculatedAt: string;
  hadStartEstimateBefore: boolean;
  entries: LegacyAutoRecalcEntryBackup[];
}

export interface CasingDiaryUsage {
  dimension: string;
  sectionLength: number | null;
  sectionsCount: number | null;
}

export type DiaryBatchSource = 'main' | 'manual_topup' | 'custom';

export interface DiaryEntryMaterials {
  waterL: number;
  cementKg: number;
  bentoniteKg: number;
  volumeL: number;
  source?: DiaryBatchSource;
}

export interface SiteDiaryEntry {
  id: string;
  timestamp: string;
  author?: string;
  stage?: string;
  mixesCount: number;
  /** Snapshot of actual materials used in this specific entry (prevents retroactive recalculation) */
  materials?: DiaryEntryMaterials;
  casingUsage?: CasingDiaryUsage;
  notes: string;
}

export interface MagExInstallationData {
  installationDate?: string;
  boreholeDepth: number | null;
  groundLevelMaod: number | null;
  tocAboveGl: number | null;
  casingBottomDepth: number | null;
  sectionLength: number;
  planningMode: MagExPlanningMode;
  /** Distance upward from Bottom of Casing to Datum (used in from_base & between_points modes) */
  datumSpacingFromBase?: number | null;
  coordinateMode?: CoordinateMode;
  easting?: string;
  northing?: string;
  latitude?: string;
  longitude?: string;
  /** Legacy combined coordinates string kept for backward compatibility */
  coordinates?: string;
  what3words?: string;
  datumDepthBgl: number | null;
  magnets: InstallationMagnet[];
  strata: StrataLayer[];
  photos: CompressedPhoto[];
  groutMix?: GroutMixConfig;
  siteDiary?: SiteDiaryEntry[];
  notes?: string;
  updatedAt?: string;
}

export interface VwpCalibrationData {
  serialNumber: string;
  model?: string;
  linearFactorKpa: number | null;
  linearFactorMh2o: number | null;
  calibrationZeroDigits?: number | null;
  calibrationTempC?: number | null;
  certificateFileName?: string;
  extractedSnippet?: string;
}

export type VwpThermistorUnit = 'C' | 'ohms';

export type VwpDepthInputMode = 'bgl' | 'maod';

export type VwpInstallationType = 'fully_grouted' | 'sand_filter';

export interface VwpReadingPoint {
  hz: number | null;
  digits: number | null;
  timestamp?: string;
  temperatureC?: number | null;
  thermistorOhms?: number | null;
  thermistorInputUnit?: VwpThermistorUnit;
  notes?: string;
}

export interface VwpSensorEntry {
  id: string;
  label: string;
  installationType?: VwpInstallationType;
  tipDepthBgl: number | null;
  /** Stored elevation in mAOD/ftAOD when entering in mAOD mode (preserved even before GL is set) */
  tipElevationMaod?: number | null;
  sandFromDepth?: number | null;
  sandToDepth?: number | null;
  sandFromMaod?: number | null;
  sandToMaod?: number | null;
  bentoniteAboveEnabled?: boolean;
  bentoniteAboveFromDepth?: number | null;
  bentoniteAboveToDepth?: number | null;
  bentoniteAboveFromMaod?: number | null;
  bentoniteAboveToMaod?: number | null;
  bentoniteBelowEnabled?: boolean;
  bentoniteBelowFromDepth?: number | null;
  bentoniteBelowToDepth?: number | null;
  bentoniteBelowFromMaod?: number | null;
  bentoniteBelowToMaod?: number | null;
  calibration: VwpCalibrationData;
  airBaseReading: VwpReadingPoint;
  bucketBaseReading: VwpReadingPoint;
  installedReading: VwpReadingPoint;
  referenceBaseMode: 'bucket' | 'air';
  nodeSerialNumber: string;
  gatewaySerialNumber: string;
  notes?: string;
}

export interface VwpInstallationData {
  installationDate?: string;
  boreholeDepth: number | null;
  /** Stored borehole base elevation in mAOD/ftAOD when entering in mAOD mode */
  boreholeBaseMaod?: number | null;
  groundLevelMaod: number | null;
  tocAboveGl: number | null;
  casingBottomDepth: number | null;
  /** Selected depth entry mode: 'bgl' (depth below GL) or 'maod' (elevation AOD) */
  depthInputMode?: VwpDepthInputMode;
  coordinateMode?: CoordinateMode;
  easting?: string;
  northing?: string;
  latitude?: string;
  longitude?: string;
  coordinates?: string;
  what3words?: string;
  sensors: VwpSensorEntry[];
  strata: StrataLayer[];
  photos: CompressedPhoto[];
  groutMix?: GroutMixConfig;
  siteDiary?: SiteDiaryEntry[];
  notes?: string;
  updatedAt?: string;
}

export interface IpxMagnetEntry {
  id: string;
  label: string;
  top: number | null;
  bottom: number | null;
}

export interface IpxInstallationData {
  casingDepth: number | null;
  datumTop: number | null;
  datumBottom: number | null;
  magnets: IpxMagnetEntry[];
  completed: boolean;
  notes?: string;
  updatedAt?: string;
}

export type ShiftWorkType =
  | 'inspection'
  | 'installation'
  | 'maintenance'
  | 'monitoring'
  | 'ground_investigations'
  | 'geophysical'
  | 'utilities_drainage'
  | 'topographical';

export interface ShiftTaskRow {
  id: string;
  from: string;
  to: string;
  description: string;
}

export interface ShiftQuantityItem {
  id: string;
  item: string;
  quantity: string;
}

export type SheqAnswer = 'yes' | 'no' | 'na';

export interface ShiftAgencyStaff {
  ts: string;
  tfl: string;
  coss: string;
  t002: string;
  labour: string;
  pwtEh: string;
  other: string;
}

export interface ShiftReport {
  id: string;
  date: string;
  jobNumber: string;
  siteName: string;
  clientAndContact: string;
  siteSupervisorNames: string;
  siteConditions: string;
  weather: string;
  shiftStartTime: string;
  shiftEndTime: string;
  shiftTotalHours: string;
  workStartTime: string;
  workEndTime: string;
  workTotalHours: string;
  workTypes: ShiftWorkType[];
  operativeNames: string;
  tasks: ShiftTaskRow[];
  delaysStandingTime: string;
  allEquipmentForNextShift: 'yes' | 'no' | null;
  equipmentNeededNextShift: string;
  equipmentUsedList: string;
  instructionsReceivedGiven: string;
  agencyStaff: ShiftAgencyStaff;
  installedQuantities: ShiftQuantityItem[];
  sheq: {
    q1Briefing: SheqAnswer;
    q2Tidy: SheqAnswer;
    q3QualityIssues: SheqAnswer;
    q4HealthSafetyIssues: SheqAnswer;
    q5EnvironmentalIssues: SheqAnswer;
    details: string;
  };
  completedBy: string;
  sign: string;
  signatureImageDataUrl?: string;
  signDate: string;
  photos: CompressedPhoto[];
  updatedAt: string;
}

export interface Borehole {
  id: string;
  name: string;
  location?: string;
  notes?: string;
  createdAt: string;
  /** True when created via Excel Import (kept separate from MagEx Installation until installation data is explicitly added) */
  isExcelImported?: boolean;
  /** Optional casing bottom depth detected from an Excel import header */
  importedCasingBottomDepth?: number | null;
  readings: ReadingSession[];
  installation?: MagExInstallationData;
  vwpInstallation?: VwpInstallationData;
  ipxInstallation?: IpxInstallationData;
}

export interface TellTaleReading {
  id: string;
  timestamp: string;
  operator?: string;
  topMm: number | null;
  bottomMm: number | null;
  leftMm: number | null;
  rightMm: number | null;
  meanHorizontalMm: number | null;
  meanVerticalMm: number | null;
  rotationSkewMm: number | null;
  localPxPerMmAvg?: number | null;
  scanMode: 'auto' | 'adjusted' | 'manual';
  photoDataUrl?: string;
  photoSizeKb?: number;
  notes?: string;
}

export interface TellTaleCrackMeter {
  id: string;
  refNo: string;
  location?: string;
  modelName?: string;
  tickSpacingMm: number;
  horizontalHalfSpanMm: number;
  verticalHalfSpanMm: number;
  installationDate?: string;
  baselineReadingId?: string;
  notes?: string;
  readings: TellTaleReading[];
}

export interface LevellingPoint {
  id: string;
  pointId: string;
  setName: string;
  easting: number;
  northing: number;
  initialLevelM: number | null;
  notes?: string;
}

export interface LevellingSurveyEpoch {
  id: string;
  timestamp: string;
  label?: string;
  operator?: string;
  levelsByPointId: Record<string, number | null>;
  notes?: string;
}

export interface LevellingBackgroundMap {
  id?: string;
  name?: string;
  dataUrl: string;
  fileName: string;
  widthPx: number;
  heightPx: number;
  sizeKb: number;
  minEasting: number;
  maxEasting: number;
  minNorthing: number;
  maxNorthing: number;
  centerEasting?: number;
  centerNorthing?: number;
  worldWidthM?: number;
  worldHeightM?: number;
  rotationDeg?: number;
  opacity: number;
  contrastBoost?: boolean;
  georeferenced: boolean;
}

export interface LevellingTriggerLevel {
  id: string;
  label: string;
  thresholdMm: number;
  color: string;
}

export interface LevellingHeatmapConfig {
  enabled: boolean;
  mode: 'abs' | 'signed';
  smoothGradient: boolean;
  triggers: LevellingTriggerLevel[];
}

export interface LevellingReferenceLine {
  id: string;
  label: string;
  startE: number;
  startN: number;
  endE: number;
  endN: number;
  color: string;
}

export interface LevellingProjectData {
  points: LevellingPoint[];
  surveys: LevellingSurveyEpoch[];
  referenceLines?: LevellingReferenceLine[];
  connectSetLines?: boolean;
  baselineSurveyId?: string;
  backgroundMap?: LevellingBackgroundMap;
  backgroundMaps?: LevellingBackgroundMap[];
  activeBackgroundMapId?: string | null;
  heatmap: LevellingHeatmapConfig;
  verticalExaggeration: number;
  surfaceOpacity?: number;
  show3dSurface: boolean;
  showZeroPlane: boolean;
  showWireframe: boolean;
  showPointLabels: boolean;
}

export interface Survey3dSetup {
  id: string;
  name: string;
  easting: number;
  northing: number;
  elevation?: number | null;
  color: string;
  notes?: string;
}

export interface Survey3dPoint {
  id: string;
  pointId: string;
  setName: string;
  /** Setup IDs that read this prism/point */
  assignedSetupIds?: string[];
  baseEasting: number | null;
  baseNorthing: number | null;
  baseElevation: number | null;
  notes?: string;
}

export interface Survey3dCoordValue {
  easting: number;
  northing: number;
  elevation: number;
}

export interface Survey3dEpoch {
  id: string;
  timestamp: string;
  label?: string;
  operator?: string;
  setupId?: string;
  coordsByPointId: Record<string, Survey3dCoordValue | null>;
  /** Optional reason/note when a prism has no reading in this epoch (e.g. "Prism obstructed") */
  missingNotesByPointId?: Record<string, string>;
  notes?: string;
}

export interface Survey3dSketch {
  id: string;
  name: string;
  fileName: string;
  dataUrl: string;
  widthPx: number;
  heightPx: number;
  sizeKb: number;
  surveyDate?: string;
  uploadedAt: string;
  notes?: string;
  /** True once aligned to Easting/Northing coordinates for Point & Setup Map background */
  georeferenced?: boolean;
  minEasting?: number;
  maxEasting?: number;
  minNorthing?: number;
  maxNorthing?: number;
  centerEasting?: number;
  centerNorthing?: number;
  worldWidthM?: number;
  worldHeightM?: number;
  rotationDeg?: number;
  opacity?: number;
  contrastBoost?: boolean;
}

export interface Survey3dStructureLine {
  id: string;
  name: string;
  startE: number;
  startN: number;
  endE: number;
  endN: number;
  color: string;
  /** Flip perpendicular normal direction by 180 degrees */
  flipNormal?: boolean;
  /** User-defined meaning of + perpendicular movement (e.g. "Into Excavation") */
  positiveLabel?: string;
  /** User-defined meaning of - perpendicular movement (e.g. "Away from Wall") */
  negativeLabel?: string;
  /** Set/Group names assigned to this structure/wall line */
  assignedSetNames?: string[];
  /** Individual prism point.id overrides assigned to this structure/wall line */
  assignedPointIds?: string[];
}

export interface Survey3dGraphSettings {
  customTitle?: string;
  xAxisLabel?: string;
  yAxisLabel?: string;
  showLogo?: boolean;
  groupByStructure?: boolean;
}

export interface ProjectSurvey3dData {
  setups: Survey3dSetup[];
  points: Survey3dPoint[];
  surveys: Survey3dEpoch[];
  sketches: Survey3dSketch[];
  structureLines?: Survey3dStructureLine[];
  activeSketchId?: string | null;
  showSketchBackground?: boolean;
  baselineSurveyId?: string;
  showPointIds: boolean;
  showSetupIds: boolean;
  showSightLines: boolean;
  showStructureLines?: boolean;
  showLateralVectors?: boolean;
  graphSettings?: Survey3dGraphSettings;
  triggers: LevellingTriggerLevel[];
}

export interface Project {
  id: string;
  name: string;
  client?: string;
  unit: ReadingUnit;
  createdAt: string;
  boreholes: Borehole[];
  shiftReports?: ShiftReport[];
  tellTaleCrackMeters?: TellTaleCrackMeter[];
  levellingData?: LevellingProjectData;
  survey3dData?: ProjectSurvey3dData;
}

export interface AppDatabase {
  version: number;
  exportedAt?: string;
  projects: Project[];
  activeProjectId: string | null;
  activeBoreholeId: string | null;
}

export interface PointDelta {
  current: number | null;
  previous: number | null;
  baseline: number | null;
  deltaPrev: number | null;
  deltaBase: number | null;
}

export type AppSection =
  | 'installation'
  | 'vwp'
  | 'readings'
  | 'ipx'
  | 'crack_meters'
  | 'manual_monitoring'
  | 'shift_report'
  | 'reports'
  | 'backup'
  | 'changelog';

export type InstallationSubView = 'schematic' | 'grout' | 'diary';

export type CrackMeterSubView = 'tell_tale';

export type ManualMonitoringSubView = 'levelling' | 'surveys_3d';

export type AppView = 'readings' | 'profile' | 'graphs' | 'import';
