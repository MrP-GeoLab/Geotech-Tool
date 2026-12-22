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
  nodeChannelNumber?: string;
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

export type DcpFormulaId =
  | 'trl_road_note_31'
  | 'usace_astm_d6951'
  | 'astm_d6951_cl_clay'
  | 'astm_d6951_ch_clay'
  | 'kleyn_1975_csir'
  | 'kleyn_van_heerden_1983';

export interface DcpReadingRow {
  id: string;
  cumulativeBlows: number;
  depthMm: number;
  notes?: string;
}

export interface DcpTestRecord {
  id: string;
  testId: string;
  location: string;
  chainage?: string;
  testDate: string;
  operator?: string;
  surfaceType?: string;
  groundwaterNotes?: string;
  hammerMassKg: number;
  coneAngleDeg: 60 | 30;
  seatingDepthMm: number;
  formulaId: DcpFormulaId;
  targetCbrPct: number;
  autoDetectLayers: boolean;
  layerSensitivity: number; // 1.0 - 3.0 (default 1.6)
  manualLayerDepthsMm?: number[];
  companyName?: string;
  companyLogoDataUrl?: string | null;
  useDefaultLogo?: boolean;
  notes?: string;
  readings: DcpReadingRow[];
}

export type TunnelProfileType = 'tunnel' | 'platform_left' | 'platform_right';

export type TunnelInstrumentType = 'prism' | 'tiltmeter';

export type TunnelInstrumentationFilter = 'both' | 'prisms' | 'tiltmeters';

export type TunnelSectionRole = 'A' | 'B' | 'C' | 'D' | 'E' | 'F' | 'G' | 'CUSTOM';

export interface TunnelAlertThreshold {
  id: string;
  label: string;
  thresholdMm: number;
  tiltThresholdMmPerM?: number;
  color: string;
}

export interface TunnelTube {
  id: string;
  name: string;
  /** Header printed on all sketches & graphs for this tunnel (e.g. "Northern Line - Northbound") */
  headerTitle: string;
  /** Optional subtitle (e.g. "Viewed Looking South") */
  defaultViewDirection?: string;
  color: string;
  notes?: string;
}

export interface TunnelCrossSectionSlot {
  id: string;
  /** Visual icon type placed on cross-section sketch */
  instrumentType: TunnelInstrumentType;
  /** Assigned instrument id (prism or tiltmeter), or undefined if unassigned slot */
  instrumentId?: string;
  /** Canonical suffix role A-G or CUSTOM */
  role?: TunnelSectionRole;
  /** Normalized SVG cross-section coordinates (0..1000 x 0..760 viewBox) */
  xPct: number; // 0..100 across cross-section canvas
  yPct: number; // 0..100 down cross-section canvas
  label?: string;
}

export interface TunnelConvergenceChord {
  id: string;
  label: string;
  fromSlotId: string;
  toSlotId: string;
  mode: 'diffX' | 'diffZ' | 'chord3d' | 'cant';
}

export interface TunnelSection {
  id: string;
  sectionCode: string; // e.g. "N2PP050", "N1PP058", "N1RP060"
  tunnelId: string;
  chainageLabel: string; // e.g. "Chainage 050m"
  chainageM: number;
  profileType: TunnelProfileType;
  /** Which side of the cross-section Prism A starts on ('left' = A..E left-to-right; 'right' = A..E right-to-left) */
  sideADirection?: 'left' | 'right';
  viewDirection: string; // e.g. "Viewed Looking South"
  centerE: number | null;
  centerN: number | null;
  centerRL: number | null;
  radiusM: number;
  bearingDeg?: number;
  slots: TunnelCrossSectionSlot[];
  chords: TunnelConvergenceChord[];
  notes?: string;
}

export interface TunnelInstrument {
  id: string;
  pointId: string; // e.g. "N2PP050-A" or "N2PP050-T1"
  instrumentType: TunnelInstrumentType;
  tunnelId?: string;
  sectionId?: string;
  role?: TunnelSectionRole;
  /** Local cross-section baseline coords (m) or global E/N/RL (m) */
  baseX: number | null;
  baseY: number | null;
  baseZ: number | null;
  /** Tiltmeter baseline readings (mm/m) if instrumentType === 'tiltmeter' */
  baseTiltA?: number | null;
  baseTiltB?: number | null;
  gaugeLengthM?: number | null;
  linkedPrismId?: string;
  notes?: string;
}

export interface TunnelReadingValue {
  x?: number | null;
  y?: number | null;
  z?: number | null;
  tiltA?: number | null;
  tiltB?: number | null;
}

export interface TunnelSurveyEpoch {
  id: string;
  timestamp: string;
  label?: string;
  operator?: string;
  readingsByInstrumentId: Record<string, TunnelReadingValue | null>;
  missingNotesByInstrumentId?: Record<string, string>;
  notes?: string;
}

export interface TunnelMonitoringProjectData {
  tunnels: TunnelTube[];
  sections: TunnelSection[];
  instruments: TunnelInstrument[];
  epochs: TunnelSurveyEpoch[];
  baselineEpochId?: string;
  instrumentationFilter: TunnelInstrumentationFilter;
  alerts: TunnelAlertThreshold[];
  showDeltaValuesOnSketch: boolean;
  showConvergenceBoxesOnSketch: boolean;
  useCustomLogo?: boolean;
  customLogoDataUrl?: string | null;
}

// ============================================================================
// Inclinometers (Installation, Manual Probe CSV, and IPI Automation)
// ============================================================================

export type InclinometerSubView = 'installation' | 'manual_surveys' | 'ipi_automation';

export type InclinometerCouplingType =
  | 'quick_lock'
  | 'snap_seal'
  | 'flush_threaded'
  | 'telescopic';

export type InclinometerCasingMaterial = 'ABS' | 'PVC' | 'Aluminium';

export type InclinometerReadingUnitType =
  | 'raw_units'
  | 'sin_theta'
  | 'degrees'
  | 'mm_per_m';

export interface InclinometerInstallationData {
  installationDate?: string;
  boreholeDepth: number | null;
  groundLevelMaod: number | null;
  tocAboveGl: number | null;
  casingBottomDepth: number | null;
  /** Embedment length into competent/stable base stratum (m or ft) */
  socketDepthM?: number | null;
  casingOuterDiameterMm: number;
  casingInnerDiameterMm?: number | null;
  sectionLength: number;
  couplingType: InclinometerCouplingType;
  casingMaterial: InclinometerCasingMaterial;
  /** Compass azimuth (0-359 deg clockwise from True/Grid North) of the A+ groove */
  grooveAzimuthADeg: number;
  aPlusDescription?: string;
  coordinateMode?: CoordinateMode;
  easting?: string;
  northing?: string;
  latitude?: string;
  longitude?: string;
  what3words?: string;
  strata: StrataLayer[];
  photos: CompressedPhoto[];
  groutMix?: GroutMixConfig;
  siteDiary?: SiteDiaryEntry[];
  notes?: string;
  updatedAt?: string;
}

export interface InclinometerProbeRow {
  depthM: number;
  a0: number;
  a180: number;
  b0: number;
  b180: number;
  tempC?: number | null;
}

export interface InclinometerAlertThreshold {
  id: string;
  label: string;
  thresholdMm: number;
  color: string;
  enabled?: boolean;
}

export interface InclinometerManualSurvey {
  id: string;
  label: string;
  timestamp: string;
  operator?: string;
  probeManufacturer?: 'RST' | 'Geokon' | 'Slope Indicator' | 'Sisgeo' | 'Generic';
  probeSerialNumber?: string;
  gaugeLengthM: number;
  readingUnitType: InclinometerReadingUnitType;
  /** Probe instrument constant K (e.g. 25000 for metric Digitilt/Geokon/RST raw units) */
  probeScaleFactor: number;
  /** QA/QC checksum flag threshold in raw units or mm depending on readingUnitType */
  checksumTolerance?: number;
  sourceFileName?: string;
  notes?: string;
  /** When false, this reading set is hidden from plots, comparisons, and exports */
  visible?: boolean;
  rows: InclinometerProbeRow[];
}

export interface IpiSensorNode {
  id: string;
  label: string;
  sensorSerialNumber: string;
  depthM: number;
  gaugeLengthM: number;
  busAddress?: string;
  nodeSerialNumber: string;
  nodeChannelNumber: string;
  aAxisAzimuthDeg?: number;
  /** Zero/baseline tilt in mm/m (1000 * sin(theta)) */
  zeroTiltAMmPerM: number;
  zeroTiltBMmPerM: number;
  zeroTempC?: number | null;
  notes?: string;
}

export interface IpiSensorReadingValue {
  tiltAMmPerM: number | null;
  tiltBMmPerM: number | null;
  tempC?: number | null;
}

export interface IpiReadingEpoch {
  id: string;
  timestamp: string;
  label?: string;
  readingsBySensorId: Record<string, IpiSensorReadingValue>;
  notes?: string;
}

export interface InclinometerIpiConfig {
  enabled: boolean;
  systemType: 'mems_bus' | 'mems_individual' | 'vw_ipi';
  manufacturer?: string;
  busProtocol?: 'RS-485 Modbus' | 'SDI-12' | 'Wireless Node' | 'VW Multiplexer';
  /** Primary headworks / string node serial number */
  nodeSerialNumber?: string;
  /** Primary headworks / string node channel number (paired with nodeSerialNumber) */
  nodeChannelNumber?: string;
  nodeModel?: string;
  nodeLocation?: string;
  nodePowerType?: string;
  nodeAntennaSignal?: string;
  nodeInstalledDate?: string;
  nodeNotes?: string;
  gatewaySerialNumber: string;
  loggerSerialNumber?: string;
  samplingIntervalMin?: number;
  suspensionDepthM?: number | null;
  referenceFixity: 'bottom' | 'top';
  warningDisplacementMm?: number;
  actionDisplacementMm?: number;
  sensors: IpiSensorNode[];
  epochs: IpiReadingEpoch[];
  baselineEpochId?: string;
}

export interface InclinometerBorehole {
  id: string;
  name: string;
  location?: string;
  createdAt: string;
  updatedAt?: string;
  installation: InclinometerInstallationData;
  manualSurveys: InclinometerManualSurvey[];
  baselineSurveyId?: string;
  warningDisplacementMm?: number;
  actionDisplacementMm?: number;
  manualAlerts?: InclinometerAlertThreshold[];
  showAlertLines?: boolean;
  ipiConfig: InclinometerIpiConfig;
}

// ============================================================================
// Strain Gauges (All Geotechnical & Structural Types, Photos & Drawings)
// ============================================================================

export type StrainGaugeType =
  | 'arc_weldable_vw'
  | 'spot_weldable_vw'
  | 'embedment_vw'
  | 'sister_bar_vw'
  | 'surface_mount_vw'
  | 'foil_resistance'
  | 'fiber_optic_fbg';

export type StrainGaugeOrientation =
  | 'axial'
  | 'hoop'
  | 'bending_top'
  | 'bending_bottom'
  | 'rosette_0'
  | 'rosette_45'
  | 'rosette_90'
  | 'shear';

export type StrainSubstrateMaterial =
  | 'structural_steel'
  | 'reinforced_concrete'
  | 'cast_iron'
  | 'masonry'
  | 'rock'
  | 'custom';

export interface StrainGaugeDrawing {
  id: string;
  title: string;
  fileName: string;
  dataUrl: string;
  sizeKb: number;
  uploadedAt: string;
  notes?: string;
}

export interface StrainGaugeReading {
  id: string;
  timestamp: string;
  operator?: string;
  rawFrequencyHz?: number | null;
  rawDigits?: number | null;
  rawBridgeMvPerV?: number | null;
  rawWavelengthNm?: number | null;
  directMicrostrain?: number | null;
  temperatureC: number | null;
  thermistorOhms?: number | null;
  notes?: string;
}

export type StrainGaugeSketchKind =
  | 'mounting_detail'
  | 'pile_cage_profile'
  | 'dwall_cage_profile'
  | 'steel_prop_section'
  | 'concrete_slab_section'
  | 'sheet_pile_profile';

export interface StrainGaugeSketchPlacement {
  sketchKind: StrainGaugeSketchKind;
  slotId?: string;
  slotLabel?: string;
  depthOrStationM?: number | null;
  cageDiameterOrWidthMm?: number | null;
  cageDepthOrLengthM?: number | null;
  notes?: string;
}

export interface StrainGaugeRecord {
  id: string;
  gaugeId: string;
  gaugeType: StrainGaugeType;
  manufacturer: string;
  model: string;
  serialNumber: string;
  structuralElement: string;
  location: string;
  installationDate: string;
  orientation: StrainGaugeOrientation;
  substrateMaterial: StrainSubstrateMaterial;
  gaugeLengthMm: number;
  rebarDiameterMm?: number | null;
  bridgeConfig?: 'quarter' | 'half' | 'full';
  resistanceOhms?: 120 | 350 | 1000;
  /** VW: Gauge Factor G (ue/digit); Foil: GF (~2.0); FBG: sensitivity (pm/ue ~1.2) */
  gaugeFactor: number;
  /** VW batch factor B (~0.95-1.05); 1.0 for Foil/FBG */
  batchFactor: number;
  /** Thermal expansion coefficient of gauge element (ppm/degC, e.g. 12.2 for VW steel wire) */
  thermalCoeffGauge: number;
  /** Thermal expansion coefficient of host structure (ppm/degC, e.g. 12.2 steel, 10.4 concrete) */
  thermalCoeffSubstrate: number;
  /** Young's modulus E (GPa) for optional stress conversion (sigma = E * epsilon) */
  youngsModulusGpa: number | null;
  zeroFrequencyHz?: number | null;
  zeroDigits?: number | null;
  zeroWavelengthNm?: number | null;
  zeroTempC: number | null;
  certificateFileName?: string;
  certificateNumber?: string;
  calibrationDate?: string;
  nodeSerialNumber: string;
  nodeChannelNumber: string;
  gatewaySerialNumber: string;
  cableLengthM?: number | null;
  warningMicrostrain?: number | null;
  actionMicrostrain?: number | null;
  installationChecklist: Record<string, boolean>;
  sketchPlacement?: StrainGaugeSketchPlacement;
  coordinateMode?: CoordinateMode;
  easting?: string;
  northing?: string;
  latitude?: string;
  longitude?: string;
  elevationMaod?: number | null;
  readings: StrainGaugeReading[];
  photos: CompressedPhoto[];
  drawings: StrainGaugeDrawing[];
  notes?: string;
  updatedAt?: string;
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
  dcpTests?: DcpTestRecord[];
  tunnelData?: TunnelMonitoringProjectData;
  inclinometers?: InclinometerBorehole[];
  strainGauges?: StrainGaugeRecord[];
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
  | 'sensor_register'
  | 'materials'
  | 'installation'
  | 'vwp'
  | 'inclinometers'
  | 'strain_gauges'
  | 'readings'
  | 'ipx'
  | 'crack_meters'
  | 'manual_monitoring'
  | 'dcp_cbr'
  | 'shift_report'
  | 'project_reports'
  | 'reports'
  | 'backup'
  | 'changelog';

export type InstallationSubView = 'schematic' | 'grout' | 'diary';

export type CrackMeterSubView = 'tell_tale';

export type ManualMonitoringSubView = 'levelling' | 'surveys_3d' | 'tunnel_monitoring';

export type AppView = 'readings' | 'profile' | 'graphs' | 'import';
