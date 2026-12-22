import * as XLSX from 'xlsx';
import ExcelJS from 'exceljs';
import {
  Borehole,
  DeltaUnit,
  MagnetReading,
  Project,
  ReadingSession,
  ReadingUnit,
  TellTaleCrackMeter,
  VwpInstallationData,
  VwpSensorEntry,
  LevellingProjectData,
  ProjectSurvey3dData,
} from '../types/extensometer';
import {
  computeSurveyDisplacements,
  evaluateDisplacementColor,
  getPointLevelFromSurvey,
} from './levellingUtils';
import {
  computeLateralMovementMm,
  computePointPerpendicularMm,
  computeStructureLineVectors,
  computeSurvey3dDisplacements,
  getPointCoordFromEpoch,
  getPointMissingNoteFromEpoch,
  resolvePointStructureLine,
} from './survey3dUtils';
import {
  computeGroutSummary,
  computePointDelta,
  computeSessionOffsets,
  computeVwpHeadMh2o,
  digitsToHz,
  findMagnetValue,
  formatDateTimeShort,
  formatDelta,
  getAdjustedPointValue,
  getUnifiedMagnetLabels,
  hzToDigits,
  isReadingsBorehole,
  isVwpBorehole,
  resolveDiaryEntryMaterials,
  resolveVwpInitialReading,
  resolveVwpInstallationType,
  resolveVwpZoneInterval,
  roundPrecision,
  sortReadingsChronologically,
  toLocalDateTimeInputValue,
} from './calculations';
import { ExportResult, saveOrShareFile } from './fileExport';

function sanitizeSheetName(name: string): string {
  const cleaned = name.replace(/[\\/?*[\]:]/g, '-').trim();
  return (cleaned || 'Borehole').slice(0, 31);
}

function buildBoreholeSheetData(
  project: Project,
  borehole: Borehole,
  deltaUnit: DeltaUnit
): { readingsRows: (string | number | null)[][]; deltaRows: (string | number | null)[][] } {
  const sorted = sortReadingsChronologically(borehole.readings);
  const offsets = computeSessionOffsets(sorted);
  const magnetLabels = getUnifiedMagnetLabels(sorted);
  const hasAnyCasing = sorted.some((r) => r.casingDepth !== null);
  const hasAnyDatum = sorted.some((r) => (r.datum ?? null) !== null);
  const hasAnyAdjustment = sorted.some(
    (r) => r.casingAdjustment && r.casingAdjustment.type !== 'none'
  );

  const headerTimestamps = sorted.map((r) =>
    r.timestamp.includes('T') ? r.timestamp.replace('T', ' ') : r.timestamp
  );

  const readingsRows: (string | number | null)[][] = [
    ['Project', project.name],
    ['Borehole', borehole.name],
    ['Location', borehole.location || ''],
    ['Unit', project.unit],
    [],
    [
      'Point',
      ...headerTimestamps,
      `Latest Δ Prev (${deltaUnit === 'mm' ? (project.unit === 'm' ? 'mm' : 'in') : project.unit})`,
      `Cumulative Δ Base (${deltaUnit === 'mm' ? (project.unit === 'm' ? 'mm' : 'in') : project.unit})`,
    ],
  ];

  if (hasAnyAdjustment) {
    readingsRows.push([
      'Casing Ext/Red',
      ...sorted.map((r) => {
        const info = offsets.get(r.id);
        if (!info || info.type === 'none') {
          return info && Math.abs(info.cumulativeOffset) > 1e-6
            ? `Offset ${info.cumulativeOffset > 0 ? '+' : ''}${info.cumulativeOffset.toFixed(3)}`
            : '';
        }
        return info.type === 'extension'
          ? `Extended +${info.eventAmount.toFixed(3)} ${project.unit}`
          : `Reduced -${info.eventAmount.toFixed(3)} ${project.unit}`;
      }),
      '',
      '',
    ]);
  }

  const deltaRows: (string | number | null)[][] = [
    ['Project', project.name],
    ['Borehole', borehole.name],
    ['Delta Unit', deltaUnit === 'mm' ? (project.unit === 'm' ? 'mm' : 'in') : project.unit],
    [],
    ['Point', ...headerTimestamps.map((t) => `${t} (Δ Prev)`)],
  ];

  const getRaw = (getter: (r: ReadingSession) => number | null, r: ReadingSession) => getter(r);
  const getAdj = (getter: (r: ReadingSession) => number | null, r: ReadingSession) => {
    const off = offsets.get(r.id)?.cumulativeOffset ?? 0;
    return getAdjustedPointValue(getter(r), off);
  };

  const pushPointRow = (
    label: string,
    getter: (r: ReadingSession) => number | null
  ) => {
    const values = sorted.map((r) => {
      const v = getRaw(getter, r);
      return v !== null ? roundPrecision(v, 4) : '';
    });

    let latestDeltaPrevText = '';
    let latestDeltaBaseText = '';
    if (sorted.length >= 2) {
      const last = getAdj(getter, sorted[sorted.length - 1]);
      const prev = getAdj(getter, sorted[sorted.length - 2]);
      const base = getAdj(getter, sorted[0]);
      const d = computePointDelta(last, prev, base);
      latestDeltaPrevText =
        d.deltaPrev !== null ? formatDelta(d.deltaPrev, project.unit, deltaUnit) : '';
      latestDeltaBaseText =
        d.deltaBase !== null ? formatDelta(d.deltaBase, project.unit, deltaUnit) : '';
    }

    readingsRows.push([label, ...values, latestDeltaPrevText, latestDeltaBaseText]);

    if (hasAnyAdjustment) {
      readingsRows.push([
        `${label} (Adj incl. Ext/Red)`,
        ...sorted.map((r) => {
          const adjVal = getAdj(getter, r);
          return adjVal !== null ? roundPrecision(adjVal, 4) : '';
        }),
        '',
        '',
      ]);
    }

    const deltaValues = sorted.map((r, idx) => {
      if (idx === 0) return 'Baseline';
      const cur = getAdj(getter, r);
      const prv = getAdj(getter, sorted[idx - 1]);
      const d = computePointDelta(cur, prv, null);
      if (d.deltaPrev === null) return '';
      if (deltaUnit === 'mm' && project.unit === 'm') {
        return roundPrecision(d.deltaPrev * 1000, 1);
      }
      if (deltaUnit === 'mm' && project.unit === 'ft') {
        return roundPrecision(d.deltaPrev * 12, 2);
      }
      return roundPrecision(d.deltaPrev, 4);
    });
    deltaRows.push([label, ...deltaValues]);
  };

  if (hasAnyCasing) {
    pushPointRow('Casing Depth', (r) => r.casingDepth);
  }

  if (hasAnyDatum) {
    pushPointRow('Datum', (r) => r.datum ?? null);
  }

  for (const label of magnetLabels) {
    pushPointRow(label, (r) => findMagnetValue(r, label));
  }

  if (sorted.some((r) => Boolean(r.notes))) {
    readingsRows.push([
      'Comments',
      ...sorted.map((r) => r.notes || ''),
      '',
      '',
    ]);
  }

  return { readingsRows, deltaRows };
}

const XLSX_MIME =
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';

function workbookToUint8Array(wb: XLSX.WorkBook): Uint8Array {
  const out = XLSX.write(wb, { bookType: 'xlsx', type: 'array' }) as ArrayBuffer;
  return new Uint8Array(out);
}

export async function exportBoreholeToExcel(
  project: Project,
  borehole: Borehole,
  deltaUnit: DeltaUnit = 'mm'
): Promise<ExportResult> {
  const wb = XLSX.utils.book_new();
  const { readingsRows, deltaRows } = buildBoreholeSheetData(
    project,
    borehole,
    deltaUnit
  );

  const wsReadings = XLSX.utils.aoa_to_sheet(readingsRows);
  wsReadings['!cols'] = [
    { wch: 22 },
    ...Array(Math.max(borehole.readings.length + 2, 4)).fill({ wch: 18 }),
  ];
  XLSX.utils.book_append_sheet(
    wb,
    wsReadings,
    sanitizeSheetName(`${borehole.name} Readings`)
  );

  const wsDeltas = XLSX.utils.aoa_to_sheet(deltaRows);
  wsDeltas['!cols'] = [
    { wch: 22 },
    ...Array(Math.max(borehole.readings.length, 3)).fill({ wch: 18 }),
  ];
  XLSX.utils.book_append_sheet(wb, wsDeltas, sanitizeSheetName(`${borehole.name} Deltas`));

  const dateTag = new Date().toISOString().slice(0, 10);
  const safeName = `${project.name}-${borehole.name}-${dateTag}`
    .replace(/[^a-zA-Z0-9_-]+/g, '_')
    .replace(/_+/g, '_');
  return saveOrShareFile(workbookToUint8Array(wb), `${safeName}.xlsx`, XLSX_MIME, {
    category: 'excel',
    projectId: project.id,
    projectName: project.name,
    boreholeName: borehole.name,
  });
}

type ExcelCell = string | number | null;

function buildVwpExportSheets(
  project: Project,
  boreholeName: string,
  vwp: VwpInstallationData,
  location?: string
): {
  overviewRows: ExcelCell[][];
  piezometerRows: ExcelCell[][];
  groutDiaryRows: ExcelCell[][];
  combinedRows: ExcelCell[][];
} {
  const unit = project.unit;
  const bglLabel = unit === 'm' ? 'mBGL' : 'ftBGL';
  const elevLabel = unit === 'm' ? 'mAOD' : 'ftAOD';
  const depthMode = vwp.depthInputMode ?? 'bgl';

  const hasGl =
    vwp.groundLevelMaod !== null &&
    vwp.groundLevelMaod !== undefined &&
    Number.isFinite(vwp.groundLevelMaod);
  const glVal = hasGl ? (vwp.groundLevelMaod as number) : null;
  const tocStickup = vwp.tocAboveGl ?? 0;
  const tocMaod = glVal !== null ? roundPrecision(glVal + tocStickup, 3) : null;
  const tocBglNum =
    Math.abs(tocStickup) < 0.0005 ? 0 : roundPrecision(-tocStickup, 3);

  const effectiveBoreholeDepth =
    vwp.boreholeDepth !== null && vwp.boreholeDepth !== undefined
      ? vwp.boreholeDepth
      : depthMode === 'maod' &&
          glVal !== null &&
          vwp.boreholeBaseMaod !== null &&
          vwp.boreholeBaseMaod !== undefined
        ? roundPrecision(Math.max(0, glVal - vwp.boreholeBaseMaod), 3)
        : null;

  const effectiveBaseMaod =
    glVal !== null && effectiveBoreholeDepth !== null
      ? roundPrecision(glVal - effectiveBoreholeDepth, 3)
      : vwp.boreholeBaseMaod ?? null;

  const baseDepthBgl = vwp.casingBottomDepth ?? effectiveBoreholeDepth;

  // Bottom-up sensor placement & spacing
  interface ResolvedSpacing {
    sensor: VwpSensorEntry;
    origIndex: number;
    tipDepthBgl: number | null;
    maod: number | null;
    fromToc: number | null;
    fromBase: number | null;
    spacingFromPrev: number | null;
    prevLabel: string;
  }

  const withDepth = vwp.sensors.map((sensor, origIndex) => {
    const resolvedTip =
      sensor.tipDepthBgl !== null && sensor.tipDepthBgl !== undefined
        ? sensor.tipDepthBgl
        : depthMode === 'maod' &&
            glVal !== null &&
            sensor.tipElevationMaod !== null &&
            sensor.tipElevationMaod !== undefined
          ? roundPrecision(Math.max(0, glVal - sensor.tipElevationMaod), 3)
          : null;
    return { sensor, origIndex, tipDepthBgl: resolvedTip };
  });

  const placed = withDepth
    .filter(
      (x): x is { sensor: VwpSensorEntry; origIndex: number; tipDepthBgl: number } =>
        x.tipDepthBgl !== null
    )
    .sort((a, b) => {
      if (Math.abs(b.tipDepthBgl - a.tipDepthBgl) > 1e-6) {
        return b.tipDepthBgl - a.tipDepthBgl;
      }
      return a.origIndex - b.origIndex;
    });

  const unplaced = withDepth.filter((x) => x.tipDepthBgl === null);

  let prevDepth: number | null = baseDepthBgl;
  let prevLbl = 'Bottom of Casing';

  const resolvedSpacings: ResolvedSpacing[] = placed.map((item) => {
    const fromToc = roundPrecision(item.tipDepthBgl + tocStickup, 3);
    const fromBase =
      baseDepthBgl !== null
        ? roundPrecision(baseDepthBgl - item.tipDepthBgl, 3)
        : null;
    const spacingFromPrev =
      prevDepth !== null ? roundPrecision(prevDepth - item.tipDepthBgl, 3) : null;
    const maod =
      glVal !== null
        ? roundPrecision(glVal - item.tipDepthBgl, 3)
        : item.sensor.tipElevationMaod ?? null;

    const out: ResolvedSpacing = {
      sensor: item.sensor,
      origIndex: item.origIndex,
      tipDepthBgl: item.tipDepthBgl,
      maod,
      fromToc,
      fromBase,
      spacingFromPrev,
      prevLabel: prevLbl,
    };
    prevDepth = item.tipDepthBgl;
    prevLbl = item.sensor.label || `VWP-${item.origIndex + 1}`;
    return out;
  });

  unplaced.forEach((item) => {
    resolvedSpacings.push({
      sensor: item.sensor,
      origIndex: item.origIndex,
      tipDepthBgl: null,
      maod: item.sensor.tipElevationMaod ?? null,
      fromToc: null,
      fromBase: null,
      spacingFromPrev: null,
      prevLabel: 'Bottom of Casing',
    });
  });

  const spacingById = new Map<string, ResolvedSpacing>(
    resolvedSpacings.map((sp) => [sp.sensor.id, sp])
  );
  const placedSpacings = resolvedSpacings.filter(
    (sp): sp is ResolvedSpacing & { tipDepthBgl: number } => sp.tipDepthBgl !== null
  );
  const highestPlaced =
    placedSpacings.length > 0 ? placedSpacings[placedSpacings.length - 1] : null;

  // ---------- Sheet 1: Overview, Elevations, Strata & Photos ----------
  const overviewRows: ExcelCell[][] = [
    ['Geotechnical Installation Tool — VWP Installation Export'],
    ['Project', project.name],
    ['Client', project.client || ''],
    ['Borehole', boreholeName],
    ['Location', location || ''],
    ['Unit', `${unit} (${bglLabel} / ${elevLabel})`],
    [
      'Installation Date & Time',
      vwp.installationDate ? formatDateTimeShort(vwp.installationDate) : '',
    ],
    [
      'Depth Input Mode',
      depthMode === 'maod' ? `Elevation (${elevLabel})` : `Depth (${bglLabel})`,
    ],
    [`Borehole Depth (${bglLabel})`, effectiveBoreholeDepth],
    [`Borehole Base Elevation (${elevLabel})`, effectiveBaseMaod],
    [`Ground Level (${elevLabel})`, glVal],
    [`Casing Bottom Depth (${bglLabel})`, vwp.casingBottomDepth ?? null],
    [`Headworks Stick-up (${unit})`, tocStickup],
    [`Headworks / TOC Depth (${bglLabel})`, tocBglNum],
    [`Headworks / TOC Elevation (${elevLabel})`, tocMaod],
    ['Coordinates Format', vwp.coordinateMode || 'en'],
    ['Easting (E)', vwp.easting || ''],
    ['Northing (N)', vwp.northing || ''],
    ['Latitude', vwp.latitude || ''],
    ['Longitude', vwp.longitude || ''],
    [
      'What3Words',
      vwp.what3words ? `///${vwp.what3words.replace(/^\/+/, '')}` : '',
    ],
    ['Installation Notes', vwp.notes || ''],
    ['Last Updated', vwp.updatedAt ? formatDateTimeShort(vwp.updatedAt) : ''],
    ['Exported', new Date().toLocaleString()],
    [],
    [`Calculated Elevations (${bglLabel} & ${elevLabel}) & Piezometer Spacings (Bottom-Up)`],
    [
      'Point',
      bglLabel,
      elevLabel,
      `From TOC (${unit})`,
      `From Base (${unit})`,
      `Spacing (${unit})`,
      'Spacing Reference',
    ],
  ];

  if (baseDepthBgl !== null) {
    overviewRows.push([
      'Bottom of Casing',
      roundPrecision(baseDepthBgl, 3),
      glVal !== null ? roundPrecision(glVal - baseDepthBgl, 3) : null,
      roundPrecision(baseDepthBgl + tocStickup, 3),
      0,
      null,
      '',
    ]);
  }

  for (const r of resolvedSpacings) {
    overviewRows.push([
      r.sensor.label || `VWP-${r.origIndex + 1}`,
      r.tipDepthBgl,
      r.maod,
      r.fromToc,
      r.fromBase,
      r.spacingFromPrev,
      r.spacingFromPrev !== null ? r.prevLabel : '',
    ]);
  }

  overviewRows.push([
    'Ground Level (GL)',
    0,
    glVal,
    roundPrecision(tocStickup, 3),
    baseDepthBgl !== null ? roundPrecision(baseDepthBgl, 3) : null,
    highestPlaced ? roundPrecision(highestPlaced.tipDepthBgl, 3) : null,
    highestPlaced ? highestPlaced.sensor.label : '',
  ]);
  overviewRows.push([
    'Headworks / TOC',
    tocBglNum,
    tocMaod,
    0,
    baseDepthBgl !== null ? roundPrecision(baseDepthBgl + tocStickup, 3) : null,
    roundPrecision(tocStickup, 3),
    'GL',
  ]);

  overviewRows.push([], [`Geological Strata Log (${vwp.strata.length} layers)`]);
  overviewRows.push([
    'Layer #',
    `From (${bglLabel})`,
    `To (${bglLabel})`,
    `Thickness (${unit})`,
    `From (${elevLabel})`,
    `To (${elevLabel})`,
    'Color Hex',
    'Soil / Rock Description',
  ]);

  if (vwp.strata.length === 0) {
    overviewRows.push(['', null, null, null, null, null, '', 'No strata layers entered']);
  } else {
    vwp.strata.forEach((st, idx) => {
      const thickness = roundPrecision(Math.abs(st.toDepth - st.fromDepth), 3);
      overviewRows.push([
        idx + 1,
        roundPrecision(st.fromDepth, 3),
        roundPrecision(st.toDepth, 3),
        thickness,
        glVal !== null ? roundPrecision(glVal - st.fromDepth, 3) : null,
        glVal !== null ? roundPrecision(glVal - st.toDepth, 3) : null,
        st.color || '',
        st.description || '',
      ]);
    });
  }

  overviewRows.push([], [`Installation Photo Records (${vwp.photos.length})`]);
  overviewRows.push(['Photo #', 'Taken At', 'Caption', 'Size (KB)']);
  if (vwp.photos.length === 0) {
    overviewRows.push(['', '', 'No photos attached', null]);
  } else {
    vwp.photos.forEach((ph, idx) => {
      overviewRows.push([
        idx + 1,
        ph.takenAt ? formatDateTimeShort(ph.takenAt) : '',
        ph.caption || '',
        ph.sizeKb,
      ]);
    });
  }

  // ---------- Sheet 2: All Piezometers (Calibration, Telemetry, Readings & Calculations) ----------
  const piezometerRows: ExcelCell[][] = [
    ['Vibrating Wire Piezometers — All Calibration, Telemetry, Readings & Head Calculations'],
    ['Project', project.name, 'Borehole', boreholeName, 'Unit', unit, 'Sensors', vwp.sensors.length],
    [],
    [
      '#',
      'Sensor Label',
      'Installation Type',
      `Tip Depth (${bglLabel})`,
      `Tip Elevation (${elevLabel})`,
      `From TOC (${unit})`,
      `From Base (${unit})`,
      `Spacing (${unit})`,
      'Spacing Reference',
      `Filter Sand From (${bglLabel})`,
      `Filter Sand To (${bglLabel})`,
      `Filter Sand Top (${elevLabel})`,
      `Filter Sand Bottom (${elevLabel})`,
      `Bentonite Above From (${bglLabel})`,
      `Bentonite Above To (${bglLabel})`,
      `Bentonite Above Top (${elevLabel})`,
      `Bentonite Above Bottom (${elevLabel})`,
      `Bentonite Below From (${bglLabel})`,
      `Bentonite Below To (${bglLabel})`,
      `Bentonite Below Top (${elevLabel})`,
      `Bentonite Below Bottom (${elevLabel})`,
      'VWP Serial Number',
      'Model / Manufacturer',
      'Calibration Cert PDF',
      'Linear Factor K (kPa/digit)',
      'Linear Factor (mH2O/digit)',
      'Cert Zero @ 0 PSI/kPa (Digits)',
      'Cert Calibration Temp (°C)',
      'Node Serial Number',
      'Node Channel Number',
      'Gateway Serial Number',
      'Reference Base Mode',
      'Air Base Digits',
      'Air Base Frequency (Hz)',
      'Air Base Date & Time',
      'Air Base Thermistor Unit',
      'Air Base Resistance (Ohms)',
      'Air Base Temp (°C)',
      'Air vs Cert Zero Diff (Digits)',
      'Bucket Base Digits',
      'Bucket Base Frequency (Hz)',
      'Bucket Base Date & Time',
      'Bucket Base Thermistor Unit',
      'Bucket Base Resistance (Ohms)',
      'Bucket Base Temp (°C)',
      'Installed Digits',
      'Installed Frequency (Hz)',
      'Installed Date & Time',
      'Installed Thermistor Unit',
      'Installed Resistance (Ohms)',
      'Installed Temp (°C)',
      'Delta Digits (Installed - Base)',
      'Calculated Pressure Head (mH2O)',
      'Equivalent Pressure (kPa)',
      'Sensor Notes',
    ],
  ];

  vwp.sensors.forEach((s, idx) => {
    const sp = spacingById.get(s.id);
    const tipBgl = sp?.tipDepthBgl ?? null;
    const tipElev = sp?.maod ?? s.tipElevationMaod ?? null;

    const installType = resolveVwpInstallationType(s);
    const isSandFilter = installType === 'sand_filter';
    const sandZone = isSandFilter
      ? resolveVwpZoneInterval(
          s.sandFromDepth,
          s.sandToDepth,
          s.sandFromMaod,
          s.sandToMaod,
          glVal
        )
      : null;
    const bentAboveZone =
      isSandFilter && s.bentoniteAboveEnabled
        ? resolveVwpZoneInterval(
            s.bentoniteAboveFromDepth,
            s.bentoniteAboveToDepth,
            s.bentoniteAboveFromMaod,
            s.bentoniteAboveToMaod,
            glVal
          )
        : null;
    const bentBelowZone =
      isSandFilter && s.bentoniteBelowEnabled
        ? resolveVwpZoneInterval(
            s.bentoniteBelowFromDepth,
            s.bentoniteBelowToDepth,
            s.bentoniteBelowFromMaod,
            s.bentoniteBelowToMaod,
            glVal
          )
        : null;

    const airD = s.airBaseReading.digits ?? hzToDigits(s.airBaseReading.hz);
    const airH = s.airBaseReading.hz ?? digitsToHz(airD);
    const bktD = s.bucketBaseReading.digits ?? hzToDigits(s.bucketBaseReading.hz);
    const bktH = s.bucketBaseReading.hz ?? digitsToHz(bktD);
    const insD = s.installedReading.digits ?? hzToDigits(s.installedReading.hz);
    const insH = s.installedReading.hz ?? digitsToHz(insD);

    const certZero = s.calibration.calibrationZeroDigits ?? null;
    const airVsCertDiff =
      certZero !== null && Number.isFinite(certZero) && airD !== null
        ? roundPrecision(airD - certZero, 2)
        : null;

    const init = resolveVwpInitialReading(s);
    const headCalc = computeVwpHeadMh2o(
      init.digits,
      insD,
      s.calibration.linearFactorMh2o
    );

    piezometerRows.push([
      idx + 1,
      s.label || `VWP-${idx + 1}`,
      isSandFilter ? 'Sand Filter' : 'Fully Grouted',
      tipBgl,
      tipElev,
      sp?.fromToc ?? null,
      sp?.fromBase ?? null,
      sp?.spacingFromPrev ?? null,
      sp?.spacingFromPrev !== null ? sp?.prevLabel ?? '' : '',
      sandZone?.fromBgl ?? null,
      sandZone?.toBgl ?? null,
      sandZone?.topElev ?? null,
      sandZone?.bottomElev ?? null,
      bentAboveZone?.fromBgl ?? null,
      bentAboveZone?.toBgl ?? null,
      bentAboveZone?.topElev ?? null,
      bentAboveZone?.bottomElev ?? null,
      bentBelowZone?.fromBgl ?? null,
      bentBelowZone?.toBgl ?? null,
      bentBelowZone?.topElev ?? null,
      bentBelowZone?.bottomElev ?? null,
      s.calibration.serialNumber || '',
      s.calibration.model || '',
      s.calibration.certificateFileName || '',
      s.calibration.linearFactorKpa ?? null,
      s.calibration.linearFactorMh2o ?? null,
      certZero,
      s.calibration.calibrationTempC ?? null,
      s.nodeSerialNumber || '',
      s.nodeChannelNumber || '',
      s.gatewaySerialNumber || '',
      s.referenceBaseMode || 'bucket',
      airD !== null ? roundPrecision(airD, 3) : null,
      airH !== null ? roundPrecision(airH, 2) : null,
      s.airBaseReading.timestamp ? formatDateTimeShort(s.airBaseReading.timestamp) : '',
      s.airBaseReading.thermistorInputUnit === 'ohms' ? 'Ohms' : '°C',
      s.airBaseReading.thermistorOhms ?? null,
      s.airBaseReading.temperatureC ?? null,
      airVsCertDiff,
      bktD !== null ? roundPrecision(bktD, 3) : null,
      bktH !== null ? roundPrecision(bktH, 2) : null,
      s.bucketBaseReading.timestamp
        ? formatDateTimeShort(s.bucketBaseReading.timestamp)
        : '',
      s.bucketBaseReading.thermistorInputUnit === 'ohms' ? 'Ohms' : '°C',
      s.bucketBaseReading.thermistorOhms ?? null,
      s.bucketBaseReading.temperatureC ?? null,
      insD !== null ? roundPrecision(insD, 3) : null,
      insH !== null ? roundPrecision(insH, 2) : null,
      s.installedReading.timestamp
        ? formatDateTimeShort(s.installedReading.timestamp)
        : '',
      s.installedReading.thermistorInputUnit === 'ohms' ? 'Ohms' : '°C',
      s.installedReading.thermistorOhms ?? null,
      s.installedReading.temperatureC ?? null,
      headCalc.deltaDigits,
      headCalc.headMh2o,
      headCalc.equivalentKpa,
      s.notes || '',
    ]);
  });

  // ---------- Sheet 3: Grout Mix Design, Manual Top-up, Casings & Site Diary ----------
  const gs = computeGroutSummary(vwp, unit);
  const se = gs.startEstimate;
  const cfg = gs.config;
  const mTop = gs.manualTopUp;

  const groutDiaryRows: ExcelCell[][] = [
    ['Grout Mix Design, Manual Top-up, Casings Used & Site Diary'],
    ['Project', project.name, 'Borehole', boreholeName, 'Unit', unit],
    [],
    ['Grout Borehole Geometry & Start Design Baseline', 'Value', 'Unit / Notes'],
    ['Borehole Diameter', se.boreholeDiameterMm, 'mm'],
    ['Casing / Tremie Outer Diameter', se.casingOuterDiameterMm, 'mm'],
    ['Overbreak / Wastage', se.wastagePercent, '%'],
    ['Grouted Borehole Length', se.groutedLengthM, 'm'],
    ['Cased Length', se.casedLengthM, 'm'],
    ['Open Pocket Length', se.openPocketLengthM, 'm'],
    ['Annular Area', gs.annularAreaM2, 'm²'],
    [
      'Main Mix Input Mode',
      cfg.inputMode === 'amounts' ? 'By Amounts / Mix' : 'By Mix Ratio (Bags)',
      '',
    ],
    ['Cement Bag Weight', se.cementBagWeightKg, 'kg'],
    ['Bentonite Bag Weight', se.bentoniteBagWeightKg, 'kg'],
    ['Start Design — Cement Bags per Mix', se.cementBagsPerMix, 'bags'],
    [
      'Start Design — Mix Ratio (Water : Cement : Bentonite)',
      `${se.waterRatio} : ${se.cementRatio} : ${se.bentoniteRatio}`,
      'by weight',
    ],
    ['Start Single Batch — Cement / Mix', se.cementPerMixKg, 'kg'],
    ['Start Single Batch — Bentonite / Mix', se.bentonitePerMixKg, 'kg'],
    ['Start Single Batch — Water / Mix', se.waterPerMixL, 'L'],
    ['Start Single Batch — Yield / Mix', se.yieldPerMixL, 'L'],
    ['Start Slurry Density (SG)', se.slurryDensityKgPerL, 'kg/L'],
    ['Active Batch Input Water (By Amounts mode)', cfg.batchWaterL ?? null, 'L'],
    ['Active Batch Input Cement (By Amounts mode)', cfg.batchCementKg ?? null, 'kg'],
    ['Active Batch Input Bentonite (By Amounts mode)', cfg.batchBentoniteKg ?? null, 'kg'],
    ['Active Single Batch — Cement / Mix', gs.cementPerMixKg, 'kg'],
    ['Active Single Batch — Bentonite / Mix', gs.bentonitePerMixKg, 'kg'],
    ['Active Single Batch — Water / Mix', gs.waterPerMixL, 'L'],
    ['Active Single Batch — Yield / Mix', gs.yieldPerMixL, 'L'],
    [],
    ['Start Estimate (Design) vs Actual Used (Site Diary)', 'Start Estimate (Design)', 'Actual Used (Diary)', 'Diff (Actual - Start)'],
    ['Grout Volume — Neat (L)', se.neatVolumeL, gs.totalGroutPumpedL, gs.volumeDiffVsNeatL],
    [
      `Grout Volume — Design (+${se.wastagePercent}%) (L)`,
      se.designVolumeL,
      gs.totalGroutPumpedL,
      roundPrecision(gs.totalGroutPumpedL - se.designVolumeL, 2),
    ],
    [
      'Batches / Mixes (Exact)',
      se.estimatedMixesExact,
      gs.totalMixesDone,
      roundPrecision(gs.totalMixesDone - se.estimatedMixesExact, 2),
    ],
    ['Batches / Mixes (Whole Est.)', se.estimatedMixesCeil, gs.totalMixesDone, null],
    [
      'Cement Weight (kg)',
      se.estimatedCementKg,
      gs.totalCementKg,
      roundPrecision(gs.totalCementKg - se.estimatedCementKg, 2),
    ],
    [
      'Cement Bags (Exact)',
      se.estimatedCementBagsExact,
      gs.totalCementBagsExact,
      roundPrecision(gs.totalCementBagsExact - se.estimatedCementBagsExact, 2),
    ],
    ['Cement Bags (Whole)', se.estimatedCementBagsCeil, gs.totalCementBagsCeil, null],
    [
      'Bentonite Weight (kg)',
      se.estimatedBentoniteKg,
      gs.totalBentoniteKg,
      roundPrecision(gs.totalBentoniteKg - se.estimatedBentoniteKg, 2),
    ],
    [
      'Bentonite Bags (Exact)',
      se.estimatedBentoniteBagsExact,
      gs.totalBentoniteBagsExact,
      roundPrecision(gs.totalBentoniteBagsExact - se.estimatedBentoniteBagsExact, 2),
    ],
    ['Bentonite Bags (Whole)', se.estimatedBentoniteBagsCeil, gs.totalBentoniteBagsCeil, null],
    [
      'Water Volume (L)',
      se.estimatedWaterL,
      gs.totalWaterL,
      roundPrecision(gs.totalWaterL - se.estimatedWaterL, 2),
    ],
    [],
    ['Manual Top-up Calculator Values', 'Value', 'Unit / Notes'],
    [
      'Top-up Mix Ratio (W : C : B)',
      `${mTop.waterRatio} : ${mTop.cementRatio} : ${mTop.bentoniteRatio}`,
      'by weight',
    ],
    ['Measured Material (Per Batch)', cfg.manualBaseMaterial ?? 'water', ''],
    ['Measured Amount', cfg.manualBaseAmount ?? null, cfg.manualBaseMaterial === 'water' ? 'L' : 'kg'],
    ['Top-up Batch Water', mTop.waterPerBatchL, 'L'],
    ['Top-up Batch Cement', mTop.cementPerBatchKg, 'kg'],
    ['Top-up Batch Bentonite', mTop.bentonitePerBatchKg, 'kg'],
    ['Top-up Batch Yield', mTop.yieldPerBatchL, 'L'],
    ['Top-up Slurry Density (SG)', mTop.slurryDensityKgPerL, 'kg/L'],
    [`Remaining Depth to Top Up (${unit})`, cfg.topUpRemainingDepth ?? null, unit],
    ['Top-up Volume (Neat)', mTop.neatVolumeL, 'L'],
    [`Top-up Design Volume (+${cfg.wastagePercent}%)`, mTop.designVolumeL, 'L'],
    ['Top-up Total Water Needed', mTop.totalWaterL, 'L'],
    ['Top-up Total Cement Needed', mTop.totalCementKg, 'kg'],
    ['Top-up Cement Bags (Exact / Whole)', mTop.cementBagsExact, mTop.cementBagsCeil !== null ? `${mTop.cementBagsCeil} whole` : ''],
    ['Top-up Total Bentonite Needed', mTop.totalBentoniteKg, 'kg'],
    ['Top-up Bentonite Bags (Exact / Whole)', mTop.bentoniteBagsExact, mTop.bentoniteBagsCeil !== null ? `${mTop.bentoniteBagsCeil} whole` : ''],
    ['Top-up Batches Needed (Exact / Whole)', mTop.batchesExact, mTop.batchesCeil !== null ? `${mTop.batchesCeil} whole` : ''],
  ];

  if (gs.casingUsageTotals.length > 0) {
    groutDiaryRows.push([], ['Casings Used Summary (from Site Diary)']);
    groutDiaryRows.push(['Casing Dimension', 'Sections Used', `Total Length (${unit})`]);
    for (const ct of gs.casingUsageTotals) {
      groutDiaryRows.push([ct.dimension, ct.totalSections, ct.totalLength]);
    }
    groutDiaryRows.push([
      'Total Casings Used',
      gs.totalCasingSections,
      gs.totalCasingLength,
    ]);
  }

  groutDiaryRows.push([], [`Recorded Site Diary Log (${gs.diaryEntries.length} entries)`]);
  groutDiaryRows.push([
    'Entry #',
    'Date & Time',
    'Author / Driller',
    'Activity / Stage',
    'Mixes Count',
    'Grout Vol (L)',
    'Cement (kg)',
    'Bentonite (kg)',
    'Water (L)',
    'Casing Dimension',
    'Casing Sections',
    `Section Length (${unit})`,
    `Casing Total (${unit})`,
    'Notes',
  ]);

  if (gs.diaryEntries.length === 0) {
    groutDiaryRows.push(['', '', '', '', null, null, null, null, null, '', null, null, null, 'No diary entries recorded']);
  } else {
    const fallbackPerMix = {
      waterL: gs.waterPerMixL,
      cementKg: gs.cementPerMixKg,
      bentoniteKg: gs.bentonitePerMixKg,
      volumeL: gs.yieldPerMixL,
    };
    gs.diaryEntries.forEach((entry, idx) => {
      const mCount = Number.isFinite(entry.mixesCount) ? Math.max(0, entry.mixesCount) : 0;
      const mat = resolveDiaryEntryMaterials(entry, fallbackPerMix);
      const cu = entry.casingUsage;
      const casingTotal =
        cu && cu.sectionsCount !== null && cu.sectionLength !== null
          ? roundPrecision(cu.sectionsCount * cu.sectionLength, 2)
          : null;
      groutDiaryRows.push([
        idx + 1,
        entry.timestamp ? formatDateTimeShort(entry.timestamp) : '',
        entry.author || '',
        entry.stage || '',
        mCount,
        roundPrecision(mat.volumeL, 2),
        roundPrecision(mat.cementKg, 2),
        roundPrecision(mat.bentoniteKg, 2),
        roundPrecision(mat.waterL, 2),
        cu?.dimension || '',
        cu?.sectionsCount ?? null,
        cu?.sectionLength ?? null,
        casingTotal,
        entry.notes || '',
      ]);
    });
  }

  const combinedRows: ExcelCell[][] = [
    ...overviewRows,
    [],
    [],
    ...piezometerRows,
    [],
    [],
    ...groutDiaryRows,
  ];

  return { overviewRows, piezometerRows, groutDiaryRows, combinedRows };
}

export async function exportVwpInstallationToExcel(
  project: Project,
  boreholeName: string,
  vwp: VwpInstallationData,
  location?: string
): Promise<ExportResult> {
  const wb = XLSX.utils.book_new();
  const { overviewRows, piezometerRows, groutDiaryRows } = buildVwpExportSheets(
    project,
    boreholeName,
    vwp,
    location
  );

  const wsOverview = XLSX.utils.aoa_to_sheet(overviewRows);
  wsOverview['!cols'] = [
    { wch: 36 },
    { wch: 24 },
    { wch: 16 },
    { wch: 18 },
    { wch: 18 },
    { wch: 18 },
    { wch: 22 },
    { wch: 42 },
  ];
  XLSX.utils.book_append_sheet(wb, wsOverview, 'VWP Overview');

  const wsSensors = XLSX.utils.aoa_to_sheet(piezometerRows);
  wsSensors['!cols'] = [
    { wch: 6 },
    { wch: 22 },
    ...Array(42).fill({ wch: 18 }),
    { wch: 36 },
  ];
  XLSX.utils.book_append_sheet(wb, wsSensors, 'Piezometers');

  const wsGrout = XLSX.utils.aoa_to_sheet(groutDiaryRows);
  wsGrout['!cols'] = [
    { wch: 38 },
    { wch: 22 },
    { wch: 22 },
    { wch: 22 },
    { wch: 14 },
    { wch: 14 },
    { wch: 14 },
    { wch: 14 },
    { wch: 14 },
    { wch: 20 },
    { wch: 16 },
    { wch: 18 },
    { wch: 18 },
    { wch: 44 },
  ];
  XLSX.utils.book_append_sheet(wb, wsGrout, 'Grout & Diary');

  const dateTag = new Date().toISOString().slice(0, 10);
  const safeName = `${project.name}-${boreholeName}-VWP-Installation-${dateTag}`
    .replace(/[^a-zA-Z0-9_-]+/g, '_')
    .replace(/_+/g, '_');

  return saveOrShareFile(workbookToUint8Array(wb), `${safeName}.xlsx`, XLSX_MIME, {
    category: 'excel',
    projectId: project.id,
    projectName: project.name,
    boreholeName,
  });
}

export async function exportProjectToExcel(
  project: Project,
  deltaUnit: DeltaUnit = 'mm'
): Promise<ExportResult> {
  const wb = XLSX.utils.book_new();

  const summaryRows: (string | number)[][] = [
    ['Geotechnical Installation Tool — Project Summary'],
    ['Project', project.name],
    ['Client', project.client || ''],
    ['Unit', project.unit],
    ['Exported', new Date().toLocaleString()],
    [],
    ['Borehole', 'Type', 'Location', 'Readings / Sensors', 'Latest Survey / Install Date'],
  ];

  const magExBoreholes = project.boreholes.filter(isReadingsBorehole);
  const vwpBoreholes = project.boreholes.filter(isVwpBorehole);
  if (magExBoreholes.length === 0 && vwpBoreholes.length === 0) {
    return {
      ok: false,
      message: 'No MagEx or VWP boreholes in this project to export.',
    };
  }

  for (const bh of magExBoreholes) {
    const sorted = sortReadingsChronologically(bh.readings);
    const latest = sorted[sorted.length - 1];
    summaryRows.push([
      bh.name,
      'MagEx',
      bh.location || '',
      `${sorted.length} reading(s)`,
      latest ? formatDateTimeShort(latest.timestamp) : 'No readings',
    ]);
  }

  for (const bh of vwpBoreholes) {
    const sensorsCount = bh.vwpInstallation?.sensors.length ?? 0;
    const installDate = bh.vwpInstallation?.installationDate;
    summaryRows.push([
      bh.name,
      'VWP Installation',
      bh.location || '',
      `${sensorsCount} sensor(s)`,
      installDate ? formatDateTimeShort(installDate) : 'Not set',
    ]);
  }

  const wsSummary = XLSX.utils.aoa_to_sheet(summaryRows);
  wsSummary['!cols'] = [{ wch: 22 }, { wch: 18 }, { wch: 24 }, { wch: 20 }, { wch: 24 }];
  XLSX.utils.book_append_sheet(wb, wsSummary, 'Summary');

  const usedNames = new Set<string>(['Summary']);
  const reserveSheetName = (rawName: string): string => {
    let sheetName = sanitizeSheetName(rawName);
    let suffix = 2;
    while (usedNames.has(sheetName)) {
      sheetName = sanitizeSheetName(`${rawName.slice(0, 27)}_${suffix}`);
      suffix++;
    }
    usedNames.add(sheetName);
    return sheetName;
  };

  for (const bh of magExBoreholes) {
    const { readingsRows } = buildBoreholeSheetData(project, bh, deltaUnit);
    const ws = XLSX.utils.aoa_to_sheet(readingsRows);
    ws['!cols'] = [
      { wch: 22 },
      ...Array(Math.max(bh.readings.length + 2, 4)).fill({ wch: 18 }),
    ];
    XLSX.utils.book_append_sheet(wb, ws, reserveSheetName(bh.name));
  }

  for (const bh of vwpBoreholes) {
    if (!bh.vwpInstallation) continue;
    const { combinedRows } = buildVwpExportSheets(
      project,
      bh.name,
      bh.vwpInstallation,
      bh.location
    );
    const ws = XLSX.utils.aoa_to_sheet(combinedRows);
    ws['!cols'] = [
      { wch: 36 },
      { wch: 24 },
      ...Array(14).fill({ wch: 18 }),
    ];
    XLSX.utils.book_append_sheet(wb, ws, reserveSheetName(`${bh.name} VWP`));
  }

  const dateTag = new Date().toISOString().slice(0, 10);
  const safeName = `${project.name}-All_Boreholes-${dateTag}`
    .replace(/[^a-zA-Z0-9_-]+/g, '_')
    .replace(/_+/g, '_');
  return saveOrShareFile(workbookToUint8Array(wb), `${safeName}.xlsx`, XLSX_MIME, {
    category: 'excel',
    projectId: project.id,
    projectName: project.name,
  });
}

export async function downloadSampleExcelTemplate(): Promise<ExportResult> {
  const wb = XLSX.utils.book_new();
  const rows = [
    ['Project', 'Sample Monitoring Project'],
    ['Borehole', 'BH-IMP-01'],
    ['Unit', 'm'],
    [],
    ['Point', '2026-11-01 09:00', '2026-11-08 09:30', '2026-11-15 10:00'],
    ['Casing Depth', 1.250, 1.252, 1.253],
    ['Datum', 22.800, 22.800, 22.801],
    ['M01', 4.100, 4.104, 4.107],
    ['M02', 8.650, 8.652, 8.653],
    ['M03', 14.200, 14.200, 14.201],
  ];
  const ws = XLSX.utils.aoa_to_sheet(rows);
  ws['!cols'] = [{ wch: 18 }, { wch: 20 }, { wch: 20 }, { wch: 20 }];
  XLSX.utils.book_append_sheet(wb, ws, 'BH-IMP-01');
  return saveOrShareFile(
    workbookToUint8Array(wb),
    'magex-import-template.xlsx',
    XLSX_MIME,
    { category: 'excel' }
  );
}

export type SheetOrientation = 'points-as-rows' | 'dates-as-rows';

export interface ParsedExcelSheet {
  sheetName: string;
  rawMatrix: (string | number | boolean | null)[][];
  detectedProjectName?: string;
  detectedBoreholeName?: string;
  detectedLocation?: string;
  detectedUnit?: ReadingUnit;
  detectedCasingBottomDepth?: number;
  recommendedOrientation: SheetOrientation;
}

export interface BatchExcelImportItem {
  projectName?: string;
  fallbackProjectId?: string | 'new';
  boreholeName: string;
  location?: string;
  unit?: ReadingUnit;
  casingBottomDepth?: number;
  readings: ReadingSession[];
}

function cellToString(val: unknown): string {
  if (val === null || val === undefined) return '';
  if (val instanceof Date) {
    return toLocalDateTimeInputValue(val).replace('T', ' ');
  }
  return String(val).trim();
}

function cellToNumber(val: unknown): number | null {
  if (val === null || val === undefined || val === '') return null;
  if (typeof val === 'number') return Number.isFinite(val) ? Math.abs(val) : null;
  let str = String(val).trim();
  if (!str || str === '—' || str === '-' || str === '–' || /^n\/?a$/i.test(str)) {
    return null;
  }
  // Normalize Unicode minus / en-dash and optional space after sign (e.g. "- 4.52 m")
  str = str.replace(/^[−–-]\s*/, '-');
  // Strip common unit suffixes like "-24.50 m", "12.5 ft", "1200 mm"
  str = str.replace(/\s*(?:meters?|metres?|feet|foot|inches?|mm|cm|in|ft|m)\.?$/i, '').trim();
  // Normalize European decimal commas (when no dot is present, or comma is decimal)
  if (str.includes(',') && !str.includes('.')) {
    str = str.replace(',', '.');
  } else {
    str = str.replace(/,/g, '');
  }
  if (!str) return null;
  const num = Number(str);
  return Number.isFinite(num) ? Math.abs(num) : null;
}

function isExcelSerialDate(val: unknown): boolean {
  return typeof val === 'number' && Number.isFinite(val) && val > 20000 && val < 80000;
}

function parseFlexibleDate(val: unknown, fallbackIndex: number): string {
  if (val instanceof Date && !Number.isNaN(val.getTime())) {
    return toLocalDateTimeInputValue(val);
  }

  if (isExcelSerialDate(val)) {
    const dc = XLSX.SSF?.parse_date_code?.(val as number);
    if (dc && dc.y >= 1970) {
      const dt = new Date(dc.y, (dc.m || 1) - 1, dc.d || 1, dc.H || 9, dc.M || 0);
      if (!Number.isNaN(dt.getTime())) {
        return toLocalDateTimeInputValue(dt);
      }
    }
  }

  const str = cellToString(val);
  if (!str) {
    const d = new Date();
    d.setDate(d.getDate() - (10 - fallbackIndex));
    return toLocalDateTimeInputValue(d);
  }

  // YYYY-MM-DD or YYYY/MM/DD or YYYY.MM.DD with optional HH:MM
  const isoLike = str.match(
    /^(\d{4})[./-](\d{1,2})[./-](\d{1,2})(?:[T\s]+(\d{1,2}):(\d{2})(?::\d{2})?)?/
  );
  if (isoLike) {
    const year = Number(isoLike[1]);
    const month = Number(isoLike[2]);
    const day = Number(isoLike[3]);
    const hour = isoLike[4] ? Number(isoLike[4]) : 9;
    const min = isoLike[5] ? Number(isoLike[5]) : 0;
    const dt = new Date(year, month - 1, day, hour, min);
    if (!Number.isNaN(dt.getTime()) && dt.getFullYear() >= 1970) {
      return toLocalDateTimeInputValue(dt);
    }
  }

  // DD.MM.YYYY or DD/MM/YYYY or DD-MM-YYYY (with optional HH:MM)
  const dmyLike = str.match(
    /^(\d{1,2})([./-])(\d{1,2})\2(\d{2,4})(?:\s+(\d{1,2}):(\d{2})(?::\d{2})?)?/
  );
  if (dmyLike) {
    const p1 = Number(dmyLike[1]);
    const sep = dmyLike[2];
    const p2 = Number(dmyLike[3]);
    let year = Number(dmyLike[4]);
    if (year < 100) year += 2000;
    const hour = dmyLike[5] ? Number(dmyLike[5]) : 9;
    const min = dmyLike[6] ? Number(dmyLike[6]) : 0;
    // Treat dot separator or p1 > 12 as DD/MM; if p2 > 12 treat as MM/DD
    const isDayFirst = sep === '.' || p1 > 12 || p2 <= 12;
    const day = isDayFirst ? p1 : p2;
    const month = isDayFirst ? p2 : p1;
    const dt = new Date(year, month - 1, day, hour, min);
    if (!Number.isNaN(dt.getTime()) && dt.getFullYear() >= 1970) {
      return toLocalDateTimeInputValue(dt);
    }
  }

  const normalized = str.replace(/\//g, '-');
  const parsed = new Date(normalized);
  if (!Number.isNaN(parsed.getTime()) && parsed.getFullYear() >= 1990) {
    return toLocalDateTimeInputValue(parsed);
  }

  const d = new Date();
  d.setDate(d.getDate() + fallbackIndex);
  return toLocalDateTimeInputValue(d);
}

function isSummaryOrDeltaHeader(header: string): boolean {
  const low = header.toLowerCase();
  return (
    low.includes('delta') ||
    low.includes('Δ') ||
    low.includes('diff') ||
    low.includes('cumulative') ||
    low.includes('adj incl') ||
    low.includes('ext/red')
  );
}

function looksLikeDateOrSurveyHeader(val: unknown): boolean {
  if (val instanceof Date) return true;
  if (isExcelSerialDate(val)) return true;
  const s = cellToString(val);
  if (!s) return false;
  if (isSummaryOrDeltaHeader(s)) return false;
  if (/\d{4}[-/.]\d{1,2}[-/.]\d{1,2}/.test(s)) return true;
  if (/\d{1,2}[-/.]\d{1,2}[-/.]\d{2,4}/.test(s)) return true;
  if (/reading|survey|baseline|date|scan/i.test(s)) return true;
  const d = new Date(s);
  return !Number.isNaN(d.getTime()) && /[a-zA-Z]{3}/.test(s);
}

function isPointLabelMatch(label: string): boolean {
  return /casing|collar|toc|datum|magnet|ring|^m\s*\d+/i.test(label);
}

function isCasingLabel(label: string): boolean {
  return /casing|collar|toc/i.test(label);
}

function isDatumLabel(label: string): boolean {
  return /^datum\b|base\s*datum|reference\s*datum/i.test(label.trim());
}

function isMetadataKey(key: string): boolean {
  const clean = key.toLowerCase().replace(/:$/, '').trim();
  return (
    clean === 'project' ||
    clean === 'project name' ||
    clean === 'borehole' ||
    clean === 'borehole name' ||
    clean === 'bh' ||
    clean === 'location' ||
    clean === 'client' ||
    clean === 'unit' ||
    clean === 'units' ||
    clean === 'casing bottom' ||
    clean === 'bottom of casing' ||
    clean === 'casing bottom depth' ||
    clean === 'casing length' ||
    clean === 'borehole depth' ||
    clean === 'total borehole depth' ||
    clean === 'total depth' ||
    clean === 'bh depth' ||
    clean === 'installation depth'
  );
}

function extractSheetMetadata(rows: (string | number | boolean | null)[][]): {
  projectName?: string;
  boreholeName?: string;
  location?: string;
  unit?: ReadingUnit;
  casingBottomDepth?: number;
} {
  let projectName: string | undefined;
  let boreholeName: string | undefined;
  let location: string | undefined;
  let unit: ReadingUnit | undefined;
  let casingBottomDepth: number | undefined;

  for (let r = 0; r < Math.min(12, rows.length); r++) {
    const c0 = cellToString(rows[r][0]).toLowerCase().replace(/:$/, '').trim();
    const c1 = cellToString(rows[r][1]);
    if (!c1) continue;
    if ((c0 === 'project' || c0 === 'project name') && !projectName) {
      projectName = c1;
    } else if (
      (c0 === 'borehole' || c0 === 'borehole name' || c0 === 'bh') &&
      !boreholeName
    ) {
      boreholeName = c1;
    } else if (c0 === 'location' && !location) {
      location = c1;
    } else if ((c0 === 'unit' || c0 === 'units') && !unit) {
      unit = /\b(?:ft|feet|foot)\b/i.test(c1) ? 'ft' : 'm';
    } else if (
      (c0 === 'casing bottom' ||
        c0 === 'bottom of casing' ||
        c0 === 'casing bottom depth' ||
        c0 === 'casing length' ||
        c0 === 'borehole depth' ||
        c0 === 'total borehole depth' ||
        c0 === 'total depth' ||
        c0 === 'bh depth' ||
        c0 === 'installation depth') &&
      casingBottomDepth === undefined
    ) {
      const n = cellToNumber(rows[r][1]);
      if (n !== null && n > 0) {
        casingBottomDepth = n;
      }
    }
  }

  return { projectName, boreholeName, location, unit, casingBottomDepth };
}

export async function parseExcelWorkbook(file: File): Promise<ParsedExcelSheet[]> {
  const buffer = await file.arrayBuffer();
  const wb = XLSX.read(buffer, { type: 'array', cellDates: true });

  // Capture project/unit metadata from a Summary tab if present so borehole tabs without a repeated Project header inherit it
  let summaryProjectName: string | undefined;
  let summaryUnit: ReadingUnit | undefined;
  if (wb.SheetNames.length > 1) {
    const summaryName = wb.SheetNames.find((n) => n.toLowerCase() === 'summary');
    if (summaryName) {
      const summaryWs = wb.Sheets[summaryName];
      const summaryMatrix = XLSX.utils.sheet_to_json<
        (string | number | boolean | null)[]
      >(summaryWs, { header: 1, defval: null, raw: true });
      const summaryNonEmpty = summaryMatrix.filter(
        (row) => Array.isArray(row) && row.some((c) => c !== null && String(c).trim() !== '')
      );
      const meta = extractSheetMetadata(summaryNonEmpty);
      summaryProjectName = meta.projectName;
      summaryUnit = meta.unit;
    }
  }

  const sheets: ParsedExcelSheet[] = [];

  for (const sheetName of wb.SheetNames) {
    if (sheetName.toLowerCase() === 'summary' && wb.SheetNames.length > 1) {
      continue;
    }
    const ws = wb.Sheets[sheetName];
    const matrix = XLSX.utils.sheet_to_json<(string | number | boolean | null)[]>(ws, {
      header: 1,
      defval: null,
      raw: true,
    });

    const nonEmptyRows = matrix.filter(
      (row) => Array.isArray(row) && row.some((c) => c !== null && String(c).trim() !== '')
    );
    if (nonEmptyRows.length < 2) continue;

    const meta = extractSheetMetadata(nonEmptyRows);

    let col0PointScore = 0;
    for (const row of nonEmptyRows) {
      const label = cellToString(row[0]);
      if (isMetadataKey(label)) continue;
      if (isPointLabelMatch(label)) {
        col0PointScore++;
      }
    }

    let maxRowPointScore = 0;
    for (let r = 0; r < Math.min(12, nonEmptyRows.length); r++) {
      let rowScore = 0;
      for (const cell of nonEmptyRows[r] || []) {
        const label = cellToString(cell);
        if (isPointLabelMatch(label)) {
          rowScore++;
        }
      }
      if (rowScore > maxRowPointScore) {
        maxRowPointScore = rowScore;
      }
    }

    const recommendedOrientation: SheetOrientation =
      maxRowPointScore > col0PointScore ? 'dates-as-rows' : 'points-as-rows';

    sheets.push({
      sheetName,
      rawMatrix: matrix,
      detectedProjectName: meta.projectName || summaryProjectName,
      detectedBoreholeName: meta.boreholeName,
      detectedLocation: meta.location,
      detectedUnit: meta.unit || summaryUnit,
      detectedCasingBottomDepth: meta.casingBottomDepth,
      recommendedOrientation,
    });
  }

  // If only the first borehole tab specified a Project header, propagate it to any subsequent tabs without an explicit Project row
  const firstDetectedProject = sheets.find((s) => s.detectedProjectName)?.detectedProjectName;
  if (firstDetectedProject) {
    for (const s of sheets) {
      if (!s.detectedProjectName) {
        s.detectedProjectName = firstDetectedProject;
      }
    }
  }

  return sheets;
}

export function extractReadingsFromSheet(
  sheet: ParsedExcelSheet,
  orientation: SheetOrientation
): {
  readings: ReadingSession[];
  pointLabels: string[];
  hasCasing: boolean;
  hasDatum: boolean;
  warnings: string[];
} {
  const warnings: string[] = [];
  const rows = sheet.rawMatrix.filter(
    (row) => Array.isArray(row) && row.some((c) => c !== null && String(c).trim() !== '')
  );

  if (rows.length < 2) {
    return {
      readings: [],
      pointLabels: [],
      hasCasing: false,
      hasDatum: false,
      warnings: ['Sheet does not contain enough rows to extract readings.'],
    };
  }

  if (orientation === 'points-as-rows') {
    let headerIdx = 0;
    for (let r = 0; r < Math.min(12, rows.length); r++) {
      const firstCell = cellToString(rows[r][0]).toLowerCase();
      if (isMetadataKey(firstCell)) continue;
      const dateCount = rows[r].slice(1).filter((c) => looksLikeDateOrSurveyHeader(c)).length;
      if (
        firstCell === 'point' ||
        firstCell === 'sensor' ||
        firstCell === 'target' ||
        firstCell === 'depth point' ||
        firstCell === 'magnet' ||
        firstCell === 'depth' ||
        firstCell === 'label' ||
        dateCount >= 1
      ) {
        headerIdx = r;
        break;
      }
    }

    const headerRow = rows[headerIdx];
    const surveyCols: { colIdx: number; timestamp: string; label: string }[] = [];

    for (let c = 1; c < headerRow.length; c++) {
      const rawH = headerRow[c];
      const hStr = cellToString(rawH);
      if (!hStr) continue;
      if (isSummaryOrDeltaHeader(hStr)) continue;
      surveyCols.push({
        colIdx: c,
        timestamp: parseFlexibleDate(rawH, surveyCols.length),
        label: hStr,
      });
    }

    if (surveyCols.length === 0) {
      return {
        readings: [],
        pointLabels: [],
        hasCasing: false,
        hasDatum: false,
        warnings: ['No reading date columns were detected in the header row.'],
      };
    }

    let casingRowIdx: number | null = null;
    let datumRowIdx: number | null = null;
    const magnetRowIndices: { rowIdx: number; label: string }[] = [];

    for (let r = headerIdx + 1; r < rows.length; r++) {
      const label = cellToString(rows[r][0]);
      if (!label) continue;
      if (isSummaryOrDeltaHeader(label)) continue;
      if (/^comments?$|^notes?$/i.test(label)) continue;

      const hasNumeric = surveyCols.some((sc) => cellToNumber(rows[r][sc.colIdx]) !== null);
      if (!hasNumeric) continue;

      if (isCasingLabel(label) && casingRowIdx === null) {
        casingRowIdx = r;
      } else if (isDatumLabel(label) && datumRowIdx === null) {
        datumRowIdx = r;
      } else {
        magnetRowIndices.push({ rowIdx: r, label });
      }
    }

    const readings: ReadingSession[] = surveyCols.map((sc) => {
      const casingDepth =
        casingRowIdx !== null ? cellToNumber(rows[casingRowIdx][sc.colIdx]) : null;
      const datum =
        datumRowIdx !== null ? cellToNumber(rows[datumRowIdx][sc.colIdx]) : null;
      const magnets: MagnetReading[] = magnetRowIndices.map((mr) => ({
        id: crypto.randomUUID(),
        label: mr.label,
        value: cellToNumber(rows[mr.rowIdx][sc.colIdx]),
      }));

      return {
        id: crypto.randomUUID(),
        timestamp: sc.timestamp,
        notes: `Imported from ${sheet.sheetName} (${sc.label})`,
        inputMethod: 'excel',
        casingDepth,
        datum,
        magnets,
      };
    });

    const validReadings = readings.filter(
      (r) =>
        r.casingDepth !== null ||
        r.datum !== null ||
        r.magnets.some((m) => m.value !== null)
    );

    return {
      readings: sortReadingsChronologically(validReadings),
      pointLabels: magnetRowIndices.map((m) => m.label),
      hasCasing: casingRowIdx !== null,
      hasDatum: datumRowIdx !== null,
      warnings,
    };
  }

  // Orientation: dates-as-rows
  let headerIdx = 0;
  for (let r = 0; r < Math.min(12, rows.length); r++) {
    const firstCell = cellToString(rows[r][0]);
    if (isMetadataKey(firstCell)) continue;
    const pointCols = rows[r]
      .filter((c) => isPointLabelMatch(cellToString(c))).length;
    if (pointCols >= 1) {
      headerIdx = r;
      break;
    }
  }

  const headerRow = rows[headerIdx];
  let dateColIdx = 0;
  for (let c = 0; c < headerRow.length; c++) {
    const h = cellToString(headerRow[c]).toLowerCase();
    if (/date|time|survey|reading/.test(h)) {
      dateColIdx = c;
      break;
    }
  }

  let casingColIdx: number | null = null;
  let datumColIdx: number | null = null;
  const magnetCols: { colIdx: number; label: string }[] = [];

  for (let c = 0; c < headerRow.length; c++) {
    if (c === dateColIdx) continue;
    const label = cellToString(headerRow[c]);
    if (!label || isSummaryOrDeltaHeader(label)) continue;
    if (/note|comment|operator/i.test(label)) continue;

    if (isCasingLabel(label) && casingColIdx === null) {
      casingColIdx = c;
    } else if (isDatumLabel(label) && datumColIdx === null) {
      datumColIdx = c;
    } else {
      magnetCols.push({ colIdx: c, label });
    }
  }

  const readings: ReadingSession[] = [];
  for (let r = headerIdx + 1; r < rows.length; r++) {
    const row = rows[r];
    const casingDepth = casingColIdx !== null ? cellToNumber(row[casingColIdx]) : null;
    const datum = datumColIdx !== null ? cellToNumber(row[datumColIdx]) : null;
    const magnets: MagnetReading[] = magnetCols.map((mc) => ({
      id: crypto.randomUUID(),
      label: mc.label,
      value: cellToNumber(row[mc.colIdx]),
    }));

    if (
      casingDepth === null &&
      datum === null &&
      !magnets.some((m) => m.value !== null)
    ) {
      continue;
    }

    readings.push({
      id: crypto.randomUUID(),
      timestamp: parseFlexibleDate(row[dateColIdx], r - headerIdx),
      notes: `Imported from ${sheet.sheetName}`,
      inputMethod: 'excel',
      casingDepth,
      datum,
      magnets,
    });
  }

  return {
    readings: sortReadingsChronologically(readings),
    pointLabels: magnetCols.map((m) => m.label),
    hasCasing: casingColIdx !== null,
    hasDatum: datumColIdx !== null,
    warnings,
  };
}

export async function exportTellTaleCrackMeterToExcel(
  project: Project,
  gauge: TellTaleCrackMeter
): Promise<ExportResult> {
  const wb = XLSX.utils.book_new();
  const sorted = [...gauge.readings].sort(
    (a, b) => new Date(a.timestamp).getTime() - new Date(b.timestamp).getTime()
  );
  const baseline =
    sorted.find((r) => r.id === gauge.baselineReadingId) ?? sorted[0] ?? null;
  const latest = sorted[sorted.length - 1] ?? null;

  const fmt2 = (v: number | null | undefined) =>
    v !== null && v !== undefined && Number.isFinite(v) ? roundPrecision(v, 2) : null;

  const baseDx =
    baseline && latest && baseline.meanHorizontalMm !== null && latest.meanHorizontalMm !== null
      ? roundPrecision(latest.meanHorizontalMm - baseline.meanHorizontalMm, 2)
      : null;
  const baseDy =
    baseline && latest && baseline.meanVerticalMm !== null && latest.meanVerticalMm !== null
      ? roundPrecision(latest.meanVerticalMm - baseline.meanVerticalMm, 2)
      : null;

  const summaryRows: ExcelCell[][] = [
    ['Tell-Tale Crack Meter — Summary'],
    ['Project', project.name],
    ['Client', project.client || ''],
    ['Gauge Ref No', gauge.refNo],
    ['Location / Crack ID', gauge.location || ''],
    ['Model', gauge.modelName || 'Avongard Standard (-25..+25 / +10..-10 mm)'],
    ['Tick Spacing (mm)', gauge.tickSpacingMm],
    ['Horizontal Grid Span (mm)', `-${gauge.horizontalHalfSpanMm} to +${gauge.horizontalHalfSpanMm}`],
    ['Vertical Grid Span (mm)', `+${gauge.verticalHalfSpanMm} to -${gauge.verticalHalfSpanMm}`],
    ['Installation Date', gauge.installationDate ? formatDateTimeShort(gauge.installationDate) : ''],
    ['Exported', new Date().toLocaleString()],
    [],
    ['Baseline Reference', baseline ? formatDateTimeShort(baseline.timestamp) : 'None'],
    ['Baseline Mean Horizontal X (mm)', fmt2(baseline?.meanHorizontalMm)],
    ['Baseline Mean Vertical Y (mm)', fmt2(baseline?.meanVerticalMm)],
    ['Latest Survey', latest ? formatDateTimeShort(latest.timestamp) : 'None'],
    ['Latest Mean Horizontal X (mm)', fmt2(latest?.meanHorizontalMm)],
    ['Latest Mean Vertical Y (mm)', fmt2(latest?.meanVerticalMm)],
    ['Cumulative Shift ΔX vs Baseline (mm)', baseDx],
    ['Cumulative Shear ΔY vs Baseline (mm)', baseDy],
  ];

  const wsSummary = XLSX.utils.aoa_to_sheet(summaryRows);
  wsSummary['!cols'] = [{ wch: 36 }, { wch: 32 }];
  XLSX.utils.book_append_sheet(wb, wsSummary, 'Tell-Tale Summary');

  const readingRows: ExcelCell[][] = [
    [
      '#',
      'Date & Time',
      'Operator',
      'Scan Mode',
      'Top (mm)',
      'Bottom (mm)',
      'Left (mm)',
      'Right (mm)',
      'Mean X (mm)',
      'Mean Y (mm)',
      'Skew |Top-Bot| (mm)',
      'ΔX vs Baseline (mm)',
      'ΔY vs Baseline (mm)',
      'Avg Scale (px/mm)',
      'Notes',
    ],
  ];

  sorted.forEach((r, idx) => {
    const dxBase =
      baseline && baseline.meanHorizontalMm !== null && r.meanHorizontalMm !== null
        ? roundPrecision(r.meanHorizontalMm - baseline.meanHorizontalMm, 2)
        : null;
    const dyBase =
      baseline && baseline.meanVerticalMm !== null && r.meanVerticalMm !== null
        ? roundPrecision(r.meanVerticalMm - baseline.meanVerticalMm, 2)
        : null;
    readingRows.push([
      idx + 1,
      formatDateTimeShort(r.timestamp),
      r.operator || '',
      r.scanMode,
      fmt2(r.topMm),
      fmt2(r.bottomMm),
      fmt2(r.leftMm),
      fmt2(r.rightMm),
      fmt2(r.meanHorizontalMm),
      fmt2(r.meanVerticalMm),
      fmt2(r.rotationSkewMm),
      dxBase,
      dyBase,
      fmt2(r.localPxPerMmAvg),
      r.notes || '',
    ]);
  });

  const wsReadings = XLSX.utils.aoa_to_sheet(readingRows);
  wsReadings['!cols'] = [
    { wch: 5 },
    { wch: 20 },
    { wch: 16 },
    { wch: 12 },
    { wch: 12 },
    { wch: 12 },
    { wch: 12 },
    { wch: 12 },
    { wch: 14 },
    { wch: 14 },
    { wch: 18 },
    { wch: 18 },
    { wch: 18 },
    { wch: 16 },
    { wch: 36 },
  ];
  XLSX.utils.book_append_sheet(wb, wsReadings, 'Tell-Tale Readings');

  const dateTag = new Date().toISOString().slice(0, 10);
  const safeName = `${project.name}-${gauge.refNo}-TellTale-${dateTag}`
    .replace(/[^a-zA-Z0-9_-]+/g, '_')
    .replace(/_+/g, '_');

  return saveOrShareFile(workbookToUint8Array(wb), `${safeName}.xlsx`, XLSX_MIME, {
    category: 'excel',
    projectId: project.id,
    projectName: project.name,
    boreholeName: gauge.refNo,
  });
}

export async function downloadLevellingCoordinatesTemplateExcel(): Promise<ExportResult> {
  const wb = XLSX.utils.book_new();
  const rows: ExcelCell[][] = [
    ['Point ID', 'Set', 'Easting (m)', 'Northing (m)', 'Initial Level (m)', 'Notes'],
    ['LP-01', 'Ground Grid North', 532400.0, 181900.0, 24.5, 'Benchmark / Grid NW'],
    ['LP-02', 'Ground Grid North', 532410.0, 181900.0, 24.48, ''],
    ['LP-03', 'Ground Grid South', 532400.0, 181910.0, 24.54, ''],
    ['WALL-01', 'Retaining Wall', 532396.0, 181912.0, 25.12, 'Top of capping beam'],
  ];
  const ws = XLSX.utils.aoa_to_sheet(rows);
  ws['!cols'] = [
    { wch: 14 },
    { wch: 20 },
    { wch: 15 },
    { wch: 15 },
    { wch: 18 },
    { wch: 28 },
  ];
  XLSX.utils.book_append_sheet(wb, ws, 'Levelling Coordinates');

  return saveOrShareFile(
    workbookToUint8Array(wb),
    'Levelling_Coordinates_Template.xlsx',
    XLSX_MIME,
    { category: 'excel', skipArchive: true }
  );
}

export async function downloadLevellingLevelsTemplateExcel(
  points: LevellingProjectData['points'] = []
): Promise<ExportResult> {
  const wb = XLSX.utils.book_new();
  const sampleIds =
    points.length > 0
      ? points.map((p) => ({
          id: p.pointId,
          level: p.initialLevelM ?? 24.5,
        }))
      : [
          { id: 'LP-01', level: 24.498 },
          { id: 'LP-02', level: 24.474 },
          { id: 'LP-03', level: 24.539 },
          { id: 'WALL-01', level: 25.118 },
        ];

  const singleRows: ExcelCell[][] = [
    ['Point ID', 'Level (m)'],
    ...sampleIds.map((p) => [p.id, p.level]),
  ];
  const wsSingle = XLSX.utils.aoa_to_sheet(singleRows);
  wsSingle['!cols'] = [{ wch: 16 }, { wch: 16 }];
  XLSX.utils.book_append_sheet(wb, wsSingle, 'Single Survey Levels');

  const wideRows: ExcelCell[][] = [
    ['Point ID', '2026-11-01', '2026-11-08'],
    ...sampleIds.map((p) => [p.id, p.level, roundPrecision(p.level - 0.003, 4)]),
  ];
  const wsWide = XLSX.utils.aoa_to_sheet(wideRows);
  wsWide['!cols'] = [{ wch: 16 }, { wch: 16 }, { wch: 16 }];
  XLSX.utils.book_append_sheet(wb, wsWide, 'Multi-Date Example');

  return saveOrShareFile(
    workbookToUint8Array(wb),
    'Levelling_Levels_Template.xlsx',
    XLSX_MIME,
    { category: 'excel', skipArchive: true }
  );
}

export async function exportLevellingToExcel(
  project: Project,
  levelling: LevellingProjectData,
  selectedSurveyId?: string
): Promise<ExportResult> {
  const wb = XLSX.utils.book_new();
  const computed = computeSurveyDisplacements(levelling, selectedSurveyId);
  const { sortedSurveys, targetSurvey, baselineSurvey, previousSurvey, rows } = computed;

  const overviewRows: ExcelCell[][] = [
    ['Manual Monitoring — Precise Levelling Export'],
    ['Project', project.name],
    ['Client', project.client || ''],
    ['Exported', new Date().toLocaleString()],
    ['Total Points', levelling.points.length],
    ['Total Survey Epochs', sortedSurveys.length],
    [
      'Baseline Survey',
      baselineSurvey
        ? `${formatDateTimeShort(baselineSurvey.timestamp)}${
            baselineSurvey.label ? ` (${baselineSurvey.label})` : ''
          }`
        : 'Initial Point Levels',
    ],
    [
      'Active / Selected Survey',
      targetSurvey
        ? `${formatDateTimeShort(targetSurvey.timestamp)}${
            targetSurvey.label ? ` (${targetSurvey.label})` : ''
          }`
        : 'None',
    ],
    [
      'Previous Survey',
      previousSurvey ? formatDateTimeShort(previousSurvey.timestamp) : 'None',
    ],
    [],
    ['Background Drawing / Map', levelling.backgroundMap ? levelling.backgroundMap.fileName : 'None'],
    [
      'Map Extent Easting (Min .. Max)',
      levelling.backgroundMap
        ? `${levelling.backgroundMap.minEasting} .. ${levelling.backgroundMap.maxEasting}`
        : '-',
    ],
    [
      'Map Extent Northing (Min .. Max)',
      levelling.backgroundMap
        ? `${levelling.backgroundMap.minNorthing} .. ${levelling.backgroundMap.maxNorthing}`
        : '-',
    ],
    [],
    ['Configured Heatmap Trigger Thresholds'],
    ['Label', 'Threshold (mm)', 'Colour Hex'],
    ...levelling.heatmap.triggers.map((t) => [t.label, t.thresholdMm, t.color]),
  ];

  const wsOverview = XLSX.utils.aoa_to_sheet(overviewRows);
  wsOverview['!cols'] = [{ wch: 32 }, { wch: 28 }, { wch: 16 }];
  XLSX.utils.book_append_sheet(wb, wsOverview, 'Overview & Triggers');

  const coordRows: ExcelCell[][] = [
    [
      'Point ID',
      'Set',
      'Easting (m)',
      'Northing (m)',
      'Initial Level (m)',
      'Baseline Level (m)',
      'Selected Level (m)',
      'Δ vs Baseline (mm)',
      'Δ vs Previous (mm)',
      'Trigger Status',
      'Notes',
    ],
  ];

  for (const r of rows) {
    const trig = evaluateDisplacementColor(r.deltaBaseMm, levelling.heatmap);
    coordRows.push([
      r.point.pointId,
      r.point.setName,
      r.point.easting,
      r.point.northing,
      r.point.initialLevelM,
      r.baselineLevelM,
      r.currentLevelM,
      r.deltaBaseMm,
      r.deltaPrevMm,
      trig.triggerLabel,
      r.point.notes || '',
    ]);
  }
  const wsCoords = XLSX.utils.aoa_to_sheet(coordRows);
  wsCoords['!cols'] = [
    { wch: 14 },
    { wch: 20 },
    { wch: 14 },
    { wch: 14 },
    { wch: 16 },
    { wch: 16 },
    { wch: 16 },
    { wch: 18 },
    { wch: 18 },
    { wch: 16 },
    { wch: 26 },
  ];
  XLSX.utils.book_append_sheet(wb, wsCoords, 'Points & Displacements');

  const ptIds = levelling.points.map((p) => p.pointId);
  const levelMatrix: ExcelCell[][] = [
    ['Survey Date & Time', 'Label', 'Operator', ...ptIds],
  ];
  const dispMatrix: ExcelCell[][] = [
    ['Survey Date & Time', 'Label', ...ptIds],
  ];

  for (const ep of sortedSurveys) {
    const lvlRow: ExcelCell[] = [
      formatDateTimeShort(ep.timestamp),
      ep.label || '',
      ep.operator || '',
    ];
    const dispRow: ExcelCell[] = [
      formatDateTimeShort(ep.timestamp),
      ep.label || '',
    ];
    for (const pt of levelling.points) {
      const cur = getPointLevelFromSurvey(ep, pt);
      const base =
        getPointLevelFromSurvey(baselineSurvey, pt) ?? pt.initialLevelM;
      lvlRow.push(cur);
      dispRow.push(
        cur !== null && base !== null ? roundPrecision((cur - base) * 1000, 2) : null
      );
    }
    levelMatrix.push(lvlRow);
    dispMatrix.push(dispRow);
  }

  const wsLevels = XLSX.utils.aoa_to_sheet(levelMatrix);
  wsLevels['!cols'] = [{ wch: 20 }, { wch: 22 }, { wch: 16 }, ...ptIds.map(() => ({ wch: 12 }))];
  XLSX.utils.book_append_sheet(wb, wsLevels, 'Levels History (m)');

  const wsDisp = XLSX.utils.aoa_to_sheet(dispMatrix);
  wsDisp['!cols'] = [{ wch: 20 }, { wch: 22 }, ...ptIds.map(() => ({ wch: 12 }))];
  XLSX.utils.book_append_sheet(wb, wsDisp, 'Displacements (mm)');

  const dateTag = new Date().toISOString().slice(0, 10);
  const safeName = `${project.name}-Levelling-${dateTag}`
    .replace(/[^a-zA-Z0-9_-]+/g, '_')
    .replace(/_+/g, '_');

  return saveOrShareFile(workbookToUint8Array(wb), `${safeName}.xlsx`, XLSX_MIME, {
    category: 'excel',
    projectId: project.id,
    projectName: project.name,
    boreholeName: 'Levelling',
  });
}

export async function downloadSurvey3dCoordinatesTemplateExcel(): Promise<ExportResult> {
  const wb = XLSX.utils.book_new();
  const rows: ExcelCell[][] = [
    ['Point ID', 'Set', 'Setup', 'Easting (m)', 'Northing (m)', 'Elevation (m)', 'Notes'],
    ['MP-01', 'North Wall', 'STN-01', 532402.0, 181928.0, 25.412, 'Prism on top capping'],
    ['MP-02', 'North Wall', 'STN-01', 532412.0, 181928.0, 25.425, ''],
    ['MP-03', 'North Wall', 'STN-01, STN-02', 532422.0, 181928.0, 25.398, 'Read from both setups'],
    ['MP-05', 'East Pile Cap', 'STN-02', 532434.0, 181916.0, 24.85, ''],
  ];
  const ws = XLSX.utils.aoa_to_sheet(rows);
  ws['!cols'] = [
    { wch: 12 },
    { wch: 18 },
    { wch: 18 },
    { wch: 15 },
    { wch: 15 },
    { wch: 15 },
    { wch: 26 },
  ];
  XLSX.utils.book_append_sheet(wb, ws, '3D Prism Points');

  return saveOrShareFile(
    workbookToUint8Array(wb),
    '3D_Surveys_Points_Template.xlsx',
    XLSX_MIME,
    { category: 'excel', skipArchive: true }
  );
}

export async function downloadSurvey3dEpochsTemplateExcel(
  points: ProjectSurvey3dData['points'] = []
): Promise<ExportResult> {
  const wb = XLSX.utils.book_new();
  const samplePts =
    points.length > 0
      ? points.map((p) => ({
          id: p.pointId,
          e: p.baseEasting ?? 532400.0,
          n: p.baseNorthing ?? 181900.0,
          z: p.baseElevation ?? 25.0,
        }))
      : [
          { id: 'MP-01', e: 532402.0, n: 181928.0, z: 25.412 },
          { id: 'MP-02', e: 532412.0, n: 181928.0, z: 25.425 },
          { id: 'MP-03', e: 532422.0, n: 181928.0, z: 25.398 },
        ];

  const singleRows: ExcelCell[][] = [
    ['Point ID', 'Easting (m)', 'Northing (m)', 'Elevation (m)'],
    ...samplePts.map((p) => [p.id, p.e, p.n, p.z]),
  ];
  const wsSingle = XLSX.utils.aoa_to_sheet(singleRows);
  wsSingle['!cols'] = [{ wch: 14 }, { wch: 16 }, { wch: 16 }, { wch: 16 }];
  XLSX.utils.book_append_sheet(wb, wsSingle, 'Single 3D Survey');

  const longRows: ExcelCell[][] = [
    ['Point ID', 'Date', 'Easting (m)', 'Northing (m)', 'Elevation (m)'],
    ...samplePts.map((p) => [p.id, '2026-11-01', p.e, p.n, p.z]),
    ...samplePts.map((p) => [
      p.id,
      '2026-11-08',
      roundPrecision(p.e + 0.002, 4),
      roundPrecision(p.n - 0.003, 4),
      roundPrecision(p.z - 0.002, 4),
    ]),
  ];
  const wsLong = XLSX.utils.aoa_to_sheet(longRows);
  wsLong['!cols'] = [{ wch: 14 }, { wch: 14 }, { wch: 16 }, { wch: 16 }, { wch: 16 }];
  XLSX.utils.book_append_sheet(wb, wsLong, 'Previous Sets (Multi-Date)');

  return saveOrShareFile(
    workbookToUint8Array(wb),
    '3D_Surveys_Sets_Template.xlsx',
    XLSX_MIME,
    { category: 'excel', skipArchive: true }
  );
}

async function loadCompanyLogoForExcel(): Promise<{
  base64: string;
  width: number;
  height: number;
} | null> {
  if (typeof window === 'undefined' || typeof fetch === 'undefined') return null;
  try {
    const resp = await fetch('/assets/aistudio/image_59022db4.png');
    if (!resp.ok) return null;
    const blob = await resp.blob();
    const dataUrl = await new Promise<string>((resolve, reject) => {
      const reader = new FileReader();
      reader.onloadend = () => resolve(String(reader.result || ''));
      reader.onerror = () => reject(new Error('Failed to read logo'));
      reader.readAsDataURL(blob);
    });
    if (!dataUrl) return null;
    const dims = await new Promise<{ width: number; height: number }>((resolve) => {
      if (typeof Image === 'undefined') {
        resolve({ width: 320, height: 100 });
        return;
      }
      const img = new Image();
      img.onload = () =>
        resolve({
          width: img.naturalWidth || 320,
          height: img.naturalHeight || 100,
        });
      img.onerror = () => resolve({ width: 320, height: 100 });
      img.src = dataUrl;
    });
    return { base64: dataUrl, ...dims };
  } catch {
    return null;
  }
}

function appendAoaToExcelJsSheet(
  wb: ExcelJS.Workbook,
  sheetName: string,
  rows: ExcelCell[][],
  colWidths?: number[]
) {
  const ws = wb.addWorksheet(sanitizeSheetName(sheetName));
  for (const row of rows) {
    ws.addRow(row.map((cell) => (cell === null || cell === undefined ? '' : cell)));
  }
  if (colWidths && colWidths.length > 0) {
    ws.columns = colWidths.map((w) => ({ width: w }));
  }
  const headerRow = ws.getRow(1);
  if (headerRow) {
    headerRow.font = { bold: true };
  }
  return ws;
}

async function addPositionMonitoringExcelJsSheet(
  wb: ExcelJS.Workbook,
  project: Project,
  survey3d: ProjectSurvey3dData,
  selectedSurveyId?: string,
  tableOptions?: {
    includeTableCoords?: boolean;
    includeTableLateral?: boolean;
    includeTablePerp?: boolean;
  }
) {
  const includeTableCoords = tableOptions?.includeTableCoords ?? true;
  const includeTableLateral = tableOptions?.includeTableLateral ?? false;
  const includeTablePerp = tableOptions?.includeTablePerp ?? false;

  const computed = computeSurvey3dDisplacements(survey3d, selectedSurveyId);
  const { sortedSurveys, targetSurvey, baselineSurvey, rows } = computed;
  const structureLines = survey3d.structureLines ?? [];

  const timelineSurveys = (() => {
    if (!targetSurvey) return sortedSurveys;
    const idx = sortedSurveys.findIndex((s) => s.id === targetSurvey.id);
    return idx >= 0 ? sortedSurveys.slice(0, idx + 1) : sortedSurveys;
  })();

  const hasDupDay = (() => {
    const seen = new Set<string>();
    for (const s of sortedSurveys) {
      const d = new Date(s.timestamp);
      if (Number.isNaN(d.getTime())) continue;
      const k = `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`;
      if (seen.has(k)) return true;
      seen.add(k);
    }
    return false;
  })();

  const fmtDotDateExcel = (ts: string | undefined): string => {
    if (!ts) return 'Base Coords';
    const d = new Date(ts);
    if (Number.isNaN(d.getTime())) return ts;
    const dd = String(d.getDate()).padStart(2, '0');
    const mm = String(d.getMonth() + 1).padStart(2, '0');
    const yyyy = d.getFullYear();
    if (!hasDupDay) return `${dd}.${mm}.${yyyy}`;
    const hh = String(d.getHours()).padStart(2, '0');
    const min = String(d.getMinutes()).padStart(2, '0');
    return `${dd}.${mm}.${yyyy} ${hh}:${min}`;
  };

  const recent3 = timelineSurveys
    .filter((s) => s.id !== baselineSurvey?.id)
    .slice(-3)
    .map((ep) => {
      const idx = timelineSurveys.findIndex((s) => s.id === ep.id);
      const prevEpoch =
        idx > 0
          ? timelineSurveys[idx - 1]
          : baselineSurvey && baselineSurvey.id !== ep.id
          ? baselineSurvey
          : null;
      const showPrev = Boolean(prevEpoch && prevEpoch.id !== baselineSurvey?.id);
      return { epoch: ep, prevEpoch, showPrev };
    });

  const ws = wb.addWorksheet('3D Position Monitoring', {
    views: [{ showGridLines: true }],
    pageSetup: {
      orientation: 'landscape',
      fitToPage: true,
      fitToWidth: 1,
      fitToHeight: 0,
      paperSize: 9, // A4
    },
  });

  // Top banner (Rows 1–2): Title + Project subtitle on left, Company Logo on top-right
  ws.getRow(1).height = 24;
  ws.getRow(2).height = 20;
  ws.getCell(1, 1).value = '3D Position Monitoring';
  ws.getCell(1, 1).font = {
    name: 'Calibri',
    size: 15,
    bold: true,
    color: { argb: 'FF0F172A' },
  };
  ws.getCell(1, 1).alignment = { horizontal: 'left', vertical: 'middle' };

  ws.getCell(2, 1).value = project.client
    ? `${project.name} (${project.client})`
    : project.name;
  ws.getCell(2, 1).font = {
    name: 'Calibri',
    size: 10,
    italic: true,
    color: { argb: 'FF475569' },
  };
  ws.getCell(2, 1).alignment = { horizontal: 'left', vertical: 'middle' };

  const baseDiffColsCount =
    3 + (includeTableLateral ? 1 : 0) + (includeTablePerp ? 1 : 0);

  // Build 3-tier headers starting on Row 3 (1-based ExcelJS row indices)
  const R_T1 = 3;
  const R_T2 = 4;
  const R_T3 = 5;

  ws.getRow(R_T1).height = 19;
  ws.getRow(R_T2).height = 18;
  ws.getRow(R_T3).height = 24;

  const colKinds: Array<'id' | 'desc' | 'coord' | 'diff' | 'latperp'> = [
    'id',
    'desc',
  ];

  // Fixed left two columns merged vertically R3:R5
  ws.getCell(R_T1, 1).value = 'Monitoring Point ID';
  ws.getCell(R_T1, 2).value = 'Description';
  ws.mergeCells(R_T1, 1, R_T3, 1);
  ws.mergeCells(R_T1, 2, R_T3, 2);

  let colCursor = 3; // 1-based

  if (includeTableCoords) {
    ws.getCell(R_T1, colCursor).value = 'Average Base readings';
    ws.mergeCells(R_T1, colCursor, R_T1, colCursor + 2);

    ws.getCell(R_T2, colCursor).value = fmtDotDateExcel(baselineSurvey?.timestamp);
    ws.mergeCells(R_T2, colCursor, R_T2, colCursor + 2);

    ws.getCell(R_T3, colCursor).value = 'Easting (m)';
    ws.getCell(R_T3, colCursor + 1).value = 'Northing (m)';
    ws.getCell(R_T3, colCursor + 2).value = 'Level (m)';
    colKinds.push('coord', 'coord', 'coord');
    colCursor += 3;
  }

  for (const ts of recent3) {
    const startCol = colCursor;
    const coordCnt = includeTableCoords ? 3 : 0;
    const prevCnt = ts.showPrev ? 3 : 0;
    const span = coordCnt + baseDiffColsCount + prevCnt;

    if (includeTableCoords) {
      ws.getCell(R_T1, colCursor).value = 'Target Readings';
      ws.mergeCells(R_T1, colCursor, R_T1, colCursor + 2);
      ws.getCell(R_T3, colCursor).value = 'Easting';
      ws.getCell(R_T3, colCursor + 1).value = 'Northing';
      ws.getCell(R_T3, colCursor + 2).value = 'Level';
      colKinds.push('coord', 'coord', 'coord');
    }

    const diffBaseStart = colCursor + coordCnt;
    ws.getCell(R_T1, diffBaseStart).value = 'Diff to base (mm)';
    ws.mergeCells(
      R_T1,
      diffBaseStart,
      R_T1,
      diffBaseStart + baseDiffColsCount - 1
    );
    ws.getCell(R_T3, diffBaseStart).value = 'dE';
    ws.getCell(R_T3, diffBaseStart + 1).value = 'dN';
    ws.getCell(R_T3, diffBaseStart + 2).value = 'dElev';
    colKinds.push('diff', 'diff', 'diff');
    let subOffset = 3;
    if (includeTableLateral) {
      ws.getCell(R_T3, diffBaseStart + subOffset).value = 'Lat';
      colKinds.push('latperp');
      subOffset += 1;
    }
    if (includeTablePerp) {
      ws.getCell(R_T3, diffBaseStart + subOffset).value = 'Perp';
      colKinds.push('latperp');
    }

    if (ts.showPrev) {
      const prevStart = diffBaseStart + baseDiffColsCount;
      ws.getCell(R_T1, prevStart).value = 'Diff to previous (mm)';
      ws.mergeCells(R_T1, prevStart, R_T1, prevStart + 2);
      ws.getCell(R_T3, prevStart).value = 'dE';
      ws.getCell(R_T3, prevStart + 1).value = 'dN';
      ws.getCell(R_T3, prevStart + 2).value = 'dElev';
      colKinds.push('diff', 'diff', 'diff');
    }

    ws.getCell(R_T2, startCol).value = fmtDotDateExcel(ts.epoch.timestamp);
    ws.mergeCells(R_T2, startCol, R_T2, startCol + span - 1);
    colCursor += span;
  }

  const totalCols = Math.max(2, colCursor - 1);

  // Merge Title cells on Rows 1–2 cleanly without covering the right logo area
  const titleEndCol = Math.max(2, Math.min(totalCols - 2, 5));
  if (titleEndCol > 1) {
    ws.mergeCells(1, 1, 1, titleEndCol);
    ws.mergeCells(2, 1, 2, titleEndCol);
  }

  // Embed company logo in top-right corner matching reports
  const logo = await loadCompanyLogoForExcel();
  if (logo) {
    const imgId = wb.addImage({
      base64: logo.base64,
      extension: 'png',
    });
    const targetH = 44;
    const targetW = Math.max(
      90,
      Math.round((logo.width / Math.max(1, logo.height)) * targetH)
    );
    // Anchor on the rightmost ~2.4 columns (0-based ExcelJS col anchor)
    const anchorCol = Math.max(2, totalCols - 2.35);
    ws.addImage(imgId, {
      tl: { col: anchorCol, row: 0.08 },
      ext: { width: targetW, height: targetH },
    });
  }

  // Style header cells (Rows 3–5)
  const thinDark: Partial<ExcelJS.Border> = {
    style: 'thin',
    color: { argb: 'FF1E293B' },
  };
  const mediumDark: Partial<ExcelJS.Border> = {
    style: 'medium',
    color: { argb: 'FF0F172A' },
  };

  for (let r = R_T1; r <= R_T3; r++) {
    for (let c = 1; c <= totalCols; c++) {
      const cell = ws.getCell(r, c);
      cell.font = {
        name: 'Calibri',
        size: r === R_T3 ? 9.5 : 10,
        bold: true,
        color: { argb: 'FF0F172A' },
      };
      cell.alignment = {
        horizontal: 'center',
        vertical: 'middle',
        wrapText: true,
      };
      cell.fill = {
        type: 'pattern',
        pattern: 'solid',
        fgColor: { argb: r === R_T2 ? 'FFFFFFFF' : 'FFF8FAFC' },
      };
      cell.border = {
        top: r === R_T1 ? mediumDark : thinDark,
        bottom: r === R_T3 ? mediumDark : thinDark,
        left: c === 1 ? mediumDark : thinDark,
        right: c === totalCols ? mediumDark : thinDark,
      };
    }
  }

  // Data rows starting on Row 6
  const fmtDiffNumFmt = (v: number | null): string => {
    if (v === null || !Number.isFinite(v)) return '0';
    return Math.abs(v - Math.round(v)) < 0.05 ? '0' : '0.0';
  };

  let curRowIdx = 6;
  for (const r of rows) {
    const excelRow = ws.getRow(curRowIdx);
    excelRow.height = 18;

    const baseCoord = getPointCoordFromEpoch(baselineSurvey, r.point);
    const baseE = baseCoord?.easting ?? r.point.baseEasting ?? null;
    const baseN = baseCoord?.northing ?? r.point.baseNorthing ?? null;
    const baseZ = baseCoord?.elevation ?? r.point.baseElevation ?? null;
    const baseMissingNote =
      baseE === null || baseN === null || baseZ === null
        ? getPointMissingNoteFromEpoch(baselineSurvey, r.point)
        : null;
    const desc = (r.point.notes || '').trim() || (r.point.setName || '').trim() || '';
    const wallLine = resolvePointStructureLine(r.point, structureLines);

    ws.getCell(curRowIdx, 1).value = r.point.pointId;
    ws.getCell(curRowIdx, 2).value = desc;

    let cCursor = 3;
    const noteCellRanges: Array<{ startCol: number; endCol: number }> = [];

    if (includeTableCoords) {
      if (baseMissingNote && (baseE === null || baseN === null || baseZ === null)) {
        ws.getCell(curRowIdx, cCursor).value = baseMissingNote;
        ws.mergeCells(curRowIdx, cCursor, curRowIdx, cCursor + 2);
        noteCellRanges.push({ startCol: cCursor, endCol: cCursor + 2 });
      } else {
        if (baseE !== null) {
          const c = ws.getCell(curRowIdx, cCursor);
          c.value = roundPrecision(baseE, 3);
          c.numFmt = '0.000';
        } else {
          ws.getCell(curRowIdx, cCursor).value = '-';
        }
        if (baseN !== null) {
          const c = ws.getCell(curRowIdx, cCursor + 1);
          c.value = roundPrecision(baseN, 3);
          c.numFmt = '0.000';
        } else {
          ws.getCell(curRowIdx, cCursor + 1).value = '-';
        }
        if (baseZ !== null) {
          const c = ws.getCell(curRowIdx, cCursor + 2);
          c.value = roundPrecision(baseZ, 3);
          c.numFmt = '0.000';
        } else {
          ws.getCell(curRowIdx, cCursor + 2).value = '-';
        }
      }
      cCursor += 3;
    }

    for (const ts of recent3) {
      const cur = getPointCoordFromEpoch(ts.epoch, r.point);
      const curE = cur?.easting ?? null;
      const curN = cur?.northing ?? null;
      const curZ = cur?.elevation ?? null;
      const curMissing =
        curE === null || curN === null || curZ === null
          ? getPointMissingNoteFromEpoch(ts.epoch, r.point)
          : null;

      const dEB =
        curE !== null && baseE !== null ? roundPrecision((curE - baseE) * 1000, 1) : null;
      const dNB =
        curN !== null && baseN !== null ? roundPrecision((curN - baseN) * 1000, 1) : null;
      const dZB =
        curZ !== null && baseZ !== null ? roundPrecision((curZ - baseZ) * 1000, 1) : null;

      if (includeTableCoords) {
        if (curMissing && (curE === null || curN === null || curZ === null)) {
          ws.getCell(curRowIdx, cCursor).value = curMissing;
          ws.mergeCells(curRowIdx, cCursor, curRowIdx, cCursor + 2);
          noteCellRanges.push({ startCol: cCursor, endCol: cCursor + 2 });
        } else {
          if (curE !== null) {
            const c = ws.getCell(curRowIdx, cCursor);
            c.value = roundPrecision(curE, 3);
            c.numFmt = '0.000';
          } else {
            ws.getCell(curRowIdx, cCursor).value = '-';
          }
          if (curN !== null) {
            const c = ws.getCell(curRowIdx, cCursor + 1);
            c.value = roundPrecision(curN, 3);
            c.numFmt = '0.000';
          } else {
            ws.getCell(curRowIdx, cCursor + 1).value = '-';
          }
          if (curZ !== null) {
            const c = ws.getCell(curRowIdx, cCursor + 2);
            c.value = roundPrecision(curZ, 3);
            c.numFmt = '0.000';
          } else {
            ws.getCell(curRowIdx, cCursor + 2).value = '-';
          }
        }
        cCursor += 3;
      }

      if (!includeTableCoords && curMissing && (curE === null || curN === null || curZ === null)) {
        ws.getCell(curRowIdx, cCursor).value = curMissing;
        ws.mergeCells(curRowIdx, cCursor, curRowIdx, cCursor + baseDiffColsCount - 1);
        noteCellRanges.push({
          startCol: cCursor,
          endCol: cCursor + baseDiffColsCount - 1,
        });
        cCursor += baseDiffColsCount;
      } else {
        for (const dv of [dEB, dNB, dZB]) {
          const cell = ws.getCell(curRowIdx, cCursor);
          if (dv !== null) {
            cell.value = dv;
            cell.numFmt = fmtDiffNumFmt(dv);
          } else {
            cell.value = '-';
          }
          cCursor += 1;
        }
        if (includeTableLateral) {
          const lat = computeLateralMovementMm(dEB, dNB).lateralMm;
          const cell = ws.getCell(curRowIdx, cCursor);
          if (lat !== null) {
            cell.value = roundPrecision(lat, 1);
            cell.numFmt = '0.0';
          } else {
            cell.value = '-';
          }
          cCursor += 1;
        }
        if (includeTablePerp) {
          const perp = wallLine
            ? computePointPerpendicularMm(dEB, dNB, wallLine).perpMm
            : null;
          const cell = ws.getCell(curRowIdx, cCursor);
          if (perp !== null) {
            const rPerp = roundPrecision(perp, 1);
            cell.value = rPerp;
            cell.numFmt = fmtDiffNumFmt(rPerp);
          } else {
            cell.value = '-';
          }
          cCursor += 1;
        }
      }

      if (ts.showPrev && ts.prevEpoch) {
        const prevC = getPointCoordFromEpoch(ts.prevEpoch, r.point);
        const pE = prevC?.easting ?? r.point.baseEasting ?? null;
        const pN = prevC?.northing ?? r.point.baseNorthing ?? null;
        const pZ = prevC?.elevation ?? r.point.baseElevation ?? null;
        const dEP =
          curE !== null && pE !== null ? roundPrecision((curE - pE) * 1000, 1) : null;
        const dNP =
          curN !== null && pN !== null ? roundPrecision((curN - pN) * 1000, 1) : null;
        const dZP =
          curZ !== null && pZ !== null ? roundPrecision((curZ - pZ) * 1000, 1) : null;
        for (const pv of [dEP, dNP, dZP]) {
          const cell = ws.getCell(curRowIdx, cCursor);
          if (pv !== null) {
            cell.value = pv;
            cell.numFmt = fmtDiffNumFmt(pv);
          } else {
            cell.value = '-';
          }
          cCursor += 1;
        }
      }
    }

    const isLastDataRow = curRowIdx === 5 + rows.length;
    for (let c = 1; c <= totalCols; c++) {
      const cell = ws.getCell(curRowIdx, c);
      const isNoteCell = noteCellRanges.some(
        (rng) => c >= rng.startCol && c <= rng.endCol
      );
      cell.font = isNoteCell
        ? { name: 'Calibri', size: 9.5, italic: true, color: { argb: 'FF92400E' } }
        : {
            name: 'Calibri',
            size: 10,
            bold: c === 1,
            color: { argb: 'FF0F172A' },
          };
      cell.alignment = {
        horizontal: 'center',
        vertical: 'middle',
      };
      if (isNoteCell) {
        cell.fill = {
          type: 'pattern',
          pattern: 'solid',
          fgColor: { argb: 'FFFFFBEB' },
        };
      }
      cell.border = {
        top: thinDark,
        bottom: isLastDataRow ? mediumDark : thinDark,
        left: c === 1 ? mediumDark : thinDark,
        right: c === totalCols ? mediumDark : thinDark,
      };
    }

    curRowIdx += 1;
  }

  // Column widths tuned to match attachment proportions cleanly
  ws.columns = colKinds.map((kind) => {
    if (kind === 'id') return { width: 17 };
    if (kind === 'desc') return { width: 22 };
    if (kind === 'coord') return { width: 13.5 };
    return { width: 8.5 };
  });

  return ws;
}

export async function exportSurvey3dPositionTableToExcel(
  project: Project,
  survey3d: ProjectSurvey3dData,
  selectedSurveyId?: string,
  tableOptions?: {
    includeTableCoords?: boolean;
    includeTableLateral?: boolean;
    includeTablePerp?: boolean;
  }
): Promise<ExportResult> {
  const wb = new ExcelJS.Workbook();
  wb.creator = 'Geotechnical Installation Tool';
  wb.created = new Date();
  await addPositionMonitoringExcelJsSheet(
    wb,
    project,
    survey3d,
    selectedSurveyId,
    tableOptions
  );

  const buf = await wb.xlsx.writeBuffer();
  const bytes = new Uint8Array(buf);
  const dateTag = new Date().toISOString().slice(0, 10);
  const safeName = `${project.name}-3D_Position_Monitoring-${dateTag}`
    .replace(/[^a-zA-Z0-9_-]+/g, '_')
    .replace(/_+/g, '_');

  return saveOrShareFile(bytes, `${safeName}.xlsx`, XLSX_MIME, {
    category: 'excel',
    projectId: project.id,
    projectName: project.name,
    boreholeName: '3D Surveys Table',
  });
}

export async function exportSurvey3dToExcel(
  project: Project,
  survey3d: ProjectSurvey3dData,
  scope: 'recent' | 'all' = 'all',
  selectedSurveyId?: string,
  tableOptions?: {
    includeTableCoords?: boolean;
    includeTableLateral?: boolean;
    includeTablePerp?: boolean;
  }
): Promise<ExportResult> {
  const wb = new ExcelJS.Workbook();
  wb.creator = 'Geotechnical Installation Tool';
  wb.created = new Date();
  const computed = computeSurvey3dDisplacements(survey3d, selectedSurveyId);
  const { sortedSurveys, targetSurvey, baselineSurvey, previousSurvey, rows } = computed;
  const setupMap = new Map(survey3d.setups.map((s) => [s.id, s.name]));

  const epochsToExport =
    scope === 'recent'
      ? sortedSurveys.filter(
          (s) =>
            s.id === baselineSurvey?.id ||
            s.id === previousSurvey?.id ||
            s.id === targetSurvey?.id
        )
      : sortedSurveys;

  const structureLines = survey3d.structureLines ?? [];
  const overviewRows: ExcelCell[][] = [
    ['Manual Monitoring — 3D Surveys Export'],
    ['Project', project.name],
    ['Client', project.client || ''],
    ['Export Scope', scope === 'recent' ? 'Recent / Active Survey' : 'All Survey Epochs'],
    ['Exported', new Date().toLocaleString()],
    ['Total Prism Points', survey3d.points.length],
    ['Total Survey Epochs', sortedSurveys.length],
    [
      'Baseline Survey',
      baselineSurvey
        ? `${formatDateTimeShort(baselineSurvey.timestamp)}${
            baselineSurvey.label ? ` (${baselineSurvey.label})` : ''
          }`
        : 'Base Coordinates',
    ],
    [
      'Active / Latest Survey',
      targetSurvey
        ? `${formatDateTimeShort(targetSurvey.timestamp)}${
            targetSurvey.label ? ` (${targetSurvey.label})` : ''
          }`
        : 'None',
    ],
    [],
    ['Total Station Setups'],
    ['Setup Name', 'Easting (m)', 'Northing (m)', 'Elevation (m)', 'Notes'],
    ...survey3d.setups.map((st) => [
      st.name,
      st.easting,
      st.northing,
      st.elevation ?? null,
      st.notes || '',
    ]),
    [],
    ['Configured Movement Triggers'],
    ['Label', 'Threshold (mm)', 'Colour Hex'],
    ...survey3d.triggers.map((t) => [t.label, t.thresholdMm, t.color]),
    ...(structureLines.length > 0
      ? [
          [],
          ['Configured Structure / Wall Lines (Perpendicular Formula: ΔE·nE + ΔN·nN)'],
          [
            'Name',
            'Start E (m)',
            'Start N (m)',
            'End E (m)',
            'End N (m)',
            'Normal Vector (nE, nN)',
            '+ Meaning',
            '- Meaning',
            'Assigned Sets',
          ],
          ...structureLines.map((line) => {
            const vec = computeStructureLineVectors(line);
            const normalStr = vec
              ? `(${roundPrecision(vec.normalE, 4)}, ${roundPrecision(vec.normalN, 4)})`
              : '';
            return [
              line.name,
              line.startE,
              line.startN,
              line.endE,
              line.endN,
              normalStr,
              line.positiveLabel || '+',
              line.negativeLabel || '-',
              (line.assignedSetNames ?? []).join(', '),
            ];
          }),
        ]
      : []),
  ];

  appendAoaToExcelJsSheet(wb, 'Overview & Setups', overviewRows, [
    28, 22, 16, 16, 26, 22, 22, 22, 24,
  ]);

  // Formatted 3D Position Monitoring sheet matching attachment + Company Logo
  await addPositionMonitoringExcelJsSheet(
    wb,
    project,
    survey3d,
    selectedSurveyId,
    tableOptions
  );

  const summaryRows: ExcelCell[][] = [
    [
      'Point ID',
      'Set',
      'Assigned Setup(s)',
      'Base E (m)',
      'Base N (m)',
      'Base Elev (m)',
      'Current E (m)',
      'Current N (m)',
      'Current Elev (m)',
      'ΔE vs Base (mm)',
      'ΔN vs Base (mm)',
      'ΔElev vs Base (mm)',
      'Lateral Base (mm)',
      'Lateral Bearing (deg)',
      'Assigned Wall Line',
      'Perp Base (mm)',
      '3D Vector (mm)',
      'ΔE vs Prev (mm)',
      'ΔN vs Prev (mm)',
      'ΔElev vs Prev (mm)',
      'Lateral Prev (mm)',
      'Perp Prev (mm)',
      'Status / Note',
    ],
  ];

  for (const r of rows) {
    const setupNames = (r.point.assignedSetupIds ?? [])
      .map((id) => setupMap.get(id) ?? id)
      .join(', ');
    const targetMissingNote =
      !r.current && targetSurvey
        ? getPointMissingNoteFromEpoch(targetSurvey, r.point)
        : null;
    summaryRows.push([
      r.point.pointId,
      r.point.setName,
      setupNames,
      r.baseline?.easting ?? null,
      r.baseline?.northing ?? null,
      r.baseline?.elevation ?? null,
      r.current?.easting ?? null,
      r.current?.northing ?? null,
      r.current?.elevation ?? null,
      r.deltaBaseEastingMm,
      r.deltaBaseNorthingMm,
      r.deltaBaseElevMm,
      r.deltaBaseLateralMm,
      r.deltaBaseLateralBearingDeg,
      r.assignedStructureLine?.name || '',
      r.deltaBasePerpMm,
      r.deltaBase3dMm,
      r.deltaPrevEastingMm,
      r.deltaPrevNorthingMm,
      r.deltaPrevElevMm,
      r.deltaPrevLateralMm,
      r.deltaPrevPerpMm,
      targetMissingNote ? `No Reading: ${targetMissingNote}` : r.triggerLabel,
    ]);
  }
  appendAoaToExcelJsSheet(wb, 'Displacements Summary', summaryRows, [
    12,
    16,
    20,
    ...Array.from({ length: 19 }, () => 15),
    18,
  ]);

  const ptIds = survey3d.points.map((p) => p.pointId);
  const makeDeltaMatrix = (
    axis: 'easting' | 'northing' | 'elevation' | 'lateral' | 'perpendicular'
  ): ExcelCell[][] => {
    const out: ExcelCell[][] = [['Survey Date & Time', 'Label', 'Operator', ...ptIds]];
    for (const ep of epochsToExport) {
      const row: ExcelCell[] = [
        formatDateTimeShort(ep.timestamp),
        ep.label || '',
        ep.operator || '',
      ];
      for (const pt of survey3d.points) {
        const cur = getPointCoordFromEpoch(ep, pt);
        if (!cur) {
          const note = getPointMissingNoteFromEpoch(ep, pt);
          row.push(note || null);
          continue;
        }
        const baseEp = getPointCoordFromEpoch(baselineSurvey, pt);
        if (axis === 'lateral' || axis === 'perpendicular') {
          const baseE = baseEp?.easting ?? pt.baseEasting ?? null;
          const baseN = baseEp?.northing ?? pt.baseNorthing ?? null;
          const dE =
            cur.easting !== null && baseE !== null
              ? (cur.easting - baseE) * 1000
              : null;
          const dN =
            cur.northing !== null && baseN !== null
              ? (cur.northing - baseN) * 1000
              : null;
          if (axis === 'lateral') {
            row.push(computeLateralMovementMm(dE, dN).lateralMm);
          } else {
            const line = resolvePointStructureLine(pt, structureLines);
            row.push(computePointPerpendicularMm(dE, dN, line).perpMm);
          }
        } else {
          const baseVal =
            baseEp?.[axis] ??
            (axis === 'easting'
              ? pt.baseEasting
              : axis === 'northing'
              ? pt.baseNorthing
              : pt.baseElevation);
          const curVal = cur[axis] ?? null;
          row.push(
            curVal !== null && baseVal !== null
              ? roundPrecision((curVal - baseVal) * 1000, 2)
              : null
          );
        }
      }
      out.push(row);
    }
    return out;
  };

  const matrixWidths = [20, 20, 16, ...ptIds.map(() => 14)];
  appendAoaToExcelJsSheet(wb, 'Delta E (mm)', makeDeltaMatrix('easting'), matrixWidths);
  appendAoaToExcelJsSheet(wb, 'Delta N (mm)', makeDeltaMatrix('northing'), matrixWidths);
  appendAoaToExcelJsSheet(wb, 'Delta Elev (mm)', makeDeltaMatrix('elevation'), matrixWidths);
  appendAoaToExcelJsSheet(wb, 'Lateral (mm)', makeDeltaMatrix('lateral'), matrixWidths);

  if (structureLines.length > 0) {
    appendAoaToExcelJsSheet(
      wb,
      'Perpendicular (mm)',
      makeDeltaMatrix('perpendicular'),
      matrixWidths
    );
  }

  // Long format coordinate history sheet (all selected epochs)
  const coordHistory: ExcelCell[][] = [
    [
      'Survey Date & Time',
      'Label',
      'Point ID',
      'Set',
      'Easting (m)',
      'Northing (m)',
      'Elevation (m)',
      'No Reading Note',
    ],
  ];
  for (const ep of epochsToExport) {
    for (const pt of survey3d.points) {
      const c = getPointCoordFromEpoch(ep, pt);
      const note = !c ? getPointMissingNoteFromEpoch(ep, pt) : null;
      if (!c && !note) continue;
      coordHistory.push([
        formatDateTimeShort(ep.timestamp),
        ep.label || '',
        pt.pointId,
        pt.setName,
        c?.easting ?? null,
        c?.northing ?? null,
        c?.elevation ?? null,
        note || '',
      ]);
    }
  }
  appendAoaToExcelJsSheet(wb, '3D Coordinates History', coordHistory, [
    20, 20, 12, 16, 15, 15, 15, 22,
  ]);

  const dateTag = new Date().toISOString().slice(0, 10);
  const safeName = `${project.name}-3D_Surveys-${scope === 'recent' ? 'Recent' : 'All'}-${dateTag}`
    .replace(/[^a-zA-Z0-9_-]+/g, '_')
    .replace(/_+/g, '_');

  const buf = await wb.xlsx.writeBuffer();
  return saveOrShareFile(new Uint8Array(buf), `${safeName}.xlsx`, XLSX_MIME, {
    category: 'excel',
    projectId: project.id,
    projectName: project.name,
    boreholeName: '3D Surveys',
  });
}



