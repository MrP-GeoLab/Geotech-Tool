import React, { useEffect, useMemo, useState } from 'react';
import {
  Activity,
  ArrowDown,
  ArrowUp,
  ArrowUpDown,
  ArrowUpRight,
  Building2,
  Calendar,
  Download,
  Filter,
  Layers,
  LayoutGrid,
  List,
  MapPin,
  Radio,
  RotateCcw,
  Search,
  SlidersHorizontal,
  Table2,
} from 'lucide-react';
import {
  AppSection,
  AppView,
  InclinometerSubView,
  InstallationSubView,
  Project,
  VwpReadingPoint,
} from '../types/extensometer';
import {
  computeVwpHeadMh2o,
  formatDateTimeShort,
  hzToDigits,
  resolveVwpInitialReading,
  sortReadingsChronologically,
} from '../utils/calculations';
import {
  computeSingleSurveyProfile,
  sortManualSurveysChronologically,
} from '../utils/inclinometerUtils';
import {
  computeStrainReading,
  sortStrainReadingsChronologically,
  STRAIN_GAUGE_CATALOG,
} from '../utils/strainGaugeUtils';
import { saveOrShareFile } from '../utils/fileExport';

export type SensorInstrumentCategory =
  | 'vwp'
  | 'inclinometer'
  | 'ipi_sensor'
  | 'strain_gauge'
  | 'magex'
  | 'ipx'
  | 'crack_meter';

export interface SensorNavigationTarget {
  projectId: string;
  section: AppSection;
  boreholeId?: string;
  itemId?: string;
  inclinometerSubView?: InclinometerSubView;
  vwpSubView?: InstallationSubView;
  installationSubView?: InstallationSubView;
  readingsView?: AppView;
}

export interface InstalledSensorRow {
  uid: string;
  category: SensorInstrumentCategory;
  categoryLabel: string;
  subType: string;
  sensorName: string;
  serialNumber: string;
  nodeSerialNumber: string;
  nodeChannelNumber: string;
  nodeSummary: string;
  gatewaySerial: string;
  projectId: string;
  projectName: string;
  location: string;
  locationGroup: string;
  depthDisplay: string;
  depthNumeric: number | null;
  installDateIso: string;
  installDateDisplay: string;
  lastReadingIso: string;
  lastReadingDateDisplay: string;
  lastReadingValue: string;
  readingCount: number;
  notes: string;
  target: SensorNavigationTarget;
  searchText: string;
}

const CATEGORY_META: Record<
  SensorInstrumentCategory,
  { label: string; badgeClass: string }
> = {
  vwp: {
    label: 'VWP Piezometer',
    badgeClass: 'bg-sky-50 text-sky-800 border-sky-200',
  },
  inclinometer: {
    label: 'Inclinometer',
    badgeClass: 'bg-indigo-50 text-indigo-800 border-indigo-200',
  },
  ipi_sensor: {
    label: 'IPI Tilt Sensor',
    badgeClass: 'bg-teal-50 text-teal-800 border-teal-200',
  },
  strain_gauge: {
    label: 'Strain Gauge',
    badgeClass: 'bg-amber-50 text-amber-900 border-amber-200',
  },
  magex: {
    label: 'MagEx Extensometer',
    badgeClass: 'bg-emerald-50 text-emerald-800 border-emerald-200',
  },
  ipx: {
    label: 'IPX Extensometer',
    badgeClass: 'bg-cyan-50 text-cyan-800 border-cyan-200',
  },
  crack_meter: {
    label: 'Crack Meter',
    badgeClass: 'bg-rose-50 text-rose-800 border-rose-200',
  },
};

const CATEGORY_ORDER: SensorInstrumentCategory[] = [
  'vwp',
  'inclinometer',
  'ipi_sensor',
  'strain_gauge',
  'magex',
  'ipx',
  'crack_meter',
];

function formatNodePair(nodeSn?: string | null, nodeCh?: string | null): string {
  const sn = (nodeSn || '').trim();
  const ch = (nodeCh || '').trim();
  if (sn && ch) return `${sn} (${ch})`;
  if (sn) return sn;
  if (ch) return `Ch ${ch}`;
  return '';
}

function hasVwpReadingValue(pt?: VwpReadingPoint | null): boolean {
  if (!pt) return false;
  return (
    (pt.digits !== null && pt.digits !== undefined && Number.isFinite(pt.digits)) ||
    (pt.hz !== null && pt.hz !== undefined && Number.isFinite(pt.hz))
  );
}

function formatDateCompact(iso?: string | null): string {
  if (!iso || !iso.trim()) return '—';
  return formatDateTimeShort(iso);
}

function formatInstallDateOnly(iso?: string | null): string {
  if (!iso || !iso.trim()) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso.slice(0, 10);
  return d.toLocaleDateString('en-GB', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  });
}

function toTimestampMs(iso?: string | null): number {
  if (!iso) return 0;
  const t = new Date(iso).getTime();
  return Number.isFinite(t) ? t : 0;
}

function csvCell(v: string): string {
  const s = v ?? '';
  if (/[",\n\r]/.test(s)) return `"${s.replace(/"/g, '""')}"`;
  return s;
}

/**
 * Collects every installed sensor / borehole instrument across all projects
 * into a single normalized register for filtering, searching, and deep-linking.
 */
export function collectInstalledSensors(projects: Project[]): InstalledSensorRow[] {
  const rows: InstalledSensorRow[] = [];

  for (const project of projects) {
    const unit = project.unit || 'm';

    // 1. Boreholes (VWP sensors, MagEx extensometers, IPX extensometers)
    for (const bh of project.boreholes ?? []) {
      const bhLoc = (bh.location || '').trim();
      const bhLocationDisplay = bhLoc ? `${bh.name} · ${bhLoc}` : bh.name;
      const bhLocationGroup = bhLoc || bh.name;

      // 1A. VWP Piezometer Sensors
      if (bh.vwpInstallation && bh.vwpInstallation.sensors.length > 0) {
        const vwpInst = bh.vwpInstallation;
        const installIso = vwpInst.installationDate || bh.createdAt || '';

        for (const sensor of vwpInst.sensors) {
          const depthBgl = sensor.tipDepthBgl;
          const elevMaod = sensor.tipElevationMaod;
          const depthDisplay =
            depthBgl !== null && Number.isFinite(depthBgl)
              ? `${depthBgl.toFixed(2)} ${unit}BGL`
              : elevMaod !== null && elevMaod !== undefined && Number.isFinite(elevMaod)
              ? `${elevMaod.toFixed(2)} ${unit}AOD`
              : '—';

          // Determine latest reading stage (Installed -> Bucket -> Air)
          const stages: Array<{ tag: string; pt: VwpReadingPoint }> = [
            { tag: 'Installed', pt: sensor.installedReading },
            { tag: 'Bucket', pt: sensor.bucketBaseReading },
            { tag: 'Air', pt: sensor.airBaseReading },
          ];
          const recordedStages = stages.filter((s) => hasVwpReadingValue(s.pt));
          const latestStage = recordedStages[0] ?? null;

          let lastReadingValue = 'No readings';
          let lastReadingIso = '';
          if (latestStage) {
            const pt = latestStage.pt;
            lastReadingIso = pt.timestamp || installIso;
            const parts: string[] = [];
            if (latestStage.tag === 'Installed') {
              const initRef = resolveVwpInitialReading(sensor);
              const installedDigits = pt.digits ?? hzToDigits(pt.hz);
              const headCalc = computeVwpHeadMh2o(
                initRef.digits,
                installedDigits,
                sensor.calibration.linearFactorMh2o
              );
              if (headCalc.headMh2o !== null && Number.isFinite(headCalc.headMh2o)) {
                parts.push(`${headCalc.headMh2o.toFixed(2)} mH₂O`);
              }
            }
            if (pt.digits !== null && Number.isFinite(pt.digits)) {
              parts.push(`${pt.digits.toFixed(1)} B`);
            } else if (pt.hz !== null && Number.isFinite(pt.hz)) {
              parts.push(`${pt.hz.toFixed(1)} Hz`);
            }
            if (pt.temperatureC !== null && pt.temperatureC !== undefined && Number.isFinite(pt.temperatureC)) {
              parts.push(`${pt.temperatureC.toFixed(1)}°C`);
            }
            lastReadingValue = `${latestStage.tag}: ${parts.join(' · ')}`;
          }

          const sn = (sensor.calibration.serialNumber || '').trim();
          const nodeSn = (sensor.nodeSerialNumber || '').trim();
          const nodeCh = (sensor.nodeChannelNumber || '').trim();
          const nodeSummary = formatNodePair(nodeSn, nodeCh);
          const installTypeLabel =
            sensor.installationType === 'sand_filter'
              ? 'Sand Filter'
              : 'Fully Grouted';

          const sensorName = `${sensor.label || 'VWP'} (${bh.name})`;
          rows.push({
            uid: `vwp:${project.id}:${bh.id}:${sensor.id}`,
            category: 'vwp',
            categoryLabel: CATEGORY_META.vwp.label,
            subType: sensor.calibration.model
              ? `${sensor.calibration.model} · ${installTypeLabel}`
              : installTypeLabel,
            sensorName,
            serialNumber: sn,
            nodeSerialNumber: nodeSn,
            nodeChannelNumber: nodeCh,
            nodeSummary,
            gatewaySerial: (sensor.gatewaySerialNumber || '').trim(),
            projectId: project.id,
            projectName: project.name,
            location: bhLocationDisplay,
            locationGroup: bhLocationGroup,
            depthDisplay,
            depthNumeric:
              depthBgl !== null && Number.isFinite(depthBgl) ? depthBgl : null,
            installDateIso: installIso,
            installDateDisplay: formatInstallDateOnly(installIso),
            lastReadingIso,
            lastReadingDateDisplay: formatDateCompact(lastReadingIso),
            lastReadingValue,
            readingCount: recordedStages.length,
            notes: (sensor.notes || '').trim(),
            target: {
              projectId: project.id,
              section: 'vwp',
              boreholeId: bh.id,
              itemId: sensor.id,
              vwpSubView: 'schematic',
            },
            searchText: [
              sensorName,
              sn,
              nodeSummary,
              sensor.gatewaySerialNumber,
              sensor.calibration.model,
              project.name,
              bh.name,
              bhLoc,
              'vwp piezometer',
              sensor.notes,
            ]
              .filter(Boolean)
              .join(' ')
              .toLowerCase(),
          });
        }
      }

      // 1B. MagEx Extensometers (installation or readings)
      const hasMagEx = Boolean(bh.installation) || (bh.readings && bh.readings.length > 0);
      if (hasMagEx) {
        const inst = bh.installation;
        const sortedSessions = sortReadingsChronologically(bh.readings ?? []);
        const latestSession = sortedSessions[sortedSessions.length - 1] ?? null;
        const magnetCount =
          inst?.magnets.length ?? latestSession?.magnets.length ?? 0;
        const depthVal =
          inst?.casingBottomDepth ??
          inst?.boreholeDepth ??
          latestSession?.casingDepth ??
          bh.importedCasingBottomDepth ??
          null;
        const installIso = inst?.installationDate || bh.createdAt || '';
        const lastReadingIso = latestSession?.timestamp || '';

        let lastReadingValue = 'No readings';
        if (latestSession) {
          const validCount = latestSession.magnets.filter(
            (m) => m.value !== null && Number.isFinite(m.value)
          ).length;
          lastReadingValue = `${sortedSessions.length} survey${sortedSessions.length === 1 ? '' : 's'} · ${validCount} magnet${validCount === 1 ? '' : 's'}${latestSession.datum !== null ? ` · Datum ${latestSession.datum.toFixed(3)}${unit}` : ''}`;
        }

        rows.push({
          uid: `magex:${project.id}:${bh.id}`,
          category: 'magex',
          categoryLabel: CATEGORY_META.magex.label,
          subType: `${magnetCount} magnet${magnetCount === 1 ? '' : 's'}`,
          sensorName: bh.name,
          serialNumber: '',
          nodeSerialNumber: '',
          nodeChannelNumber: '',
          nodeSummary: '',
          gatewaySerial: '',
          projectId: project.id,
          projectName: project.name,
          location: bhLoc || bh.name,
          locationGroup: bhLocationGroup,
          depthDisplay:
            depthVal !== null && Number.isFinite(depthVal)
              ? `${depthVal.toFixed(2)} ${unit}`
              : '—',
          depthNumeric:
            depthVal !== null && Number.isFinite(depthVal) ? depthVal : null,
          installDateIso: installIso,
          installDateDisplay: formatInstallDateOnly(installIso),
          lastReadingIso,
          lastReadingDateDisplay: formatDateCompact(lastReadingIso),
          lastReadingValue,
          readingCount: sortedSessions.length,
          notes: (inst?.notes || bh.notes || '').trim(),
          target: {
            projectId: project.id,
            section: sortedSessions.length > 0 ? 'readings' : 'installation',
            boreholeId: bh.id,
            installationSubView: 'schematic',
            readingsView: 'readings',
          },
          searchText: [
            bh.name,
            bhLoc,
            project.name,
            'magex magnetic extensometer borehole',
            inst?.notes,
            bh.notes,
          ]
            .filter(Boolean)
            .join(' ')
            .toLowerCase(),
        });
      }

      // 1C. IPX Extensometers
      if (bh.ipxInstallation) {
        const ipx = bh.ipxInstallation;
        const depthVal = ipx.casingDepth ?? null;
        const installIso = ipx.updatedAt || bh.createdAt || '';
        const checkedMagnets = ipx.magnets.filter(
          (m) => m.top !== null || m.bottom !== null
        ).length;

        rows.push({
          uid: `ipx:${project.id}:${bh.id}`,
          category: 'ipx',
          categoryLabel: CATEGORY_META.ipx.label,
          subType: ipx.completed ? 'Completed' : 'In Progress',
          sensorName: `${bh.name} (IPX)`,
          serialNumber: '',
          nodeSerialNumber: '',
          nodeChannelNumber: '',
          nodeSummary: '',
          gatewaySerial: '',
          projectId: project.id,
          projectName: project.name,
          location: bhLoc || bh.name,
          locationGroup: bhLocationGroup,
          depthDisplay:
            depthVal !== null && Number.isFinite(depthVal)
              ? `${depthVal.toFixed(2)} ${unit}`
              : '—',
          depthNumeric:
            depthVal !== null && Number.isFinite(depthVal) ? depthVal : null,
          installDateIso: installIso,
          installDateDisplay: formatInstallDateOnly(installIso),
          lastReadingIso: checkedMagnets > 0 ? installIso : '',
          lastReadingDateDisplay:
            checkedMagnets > 0 ? formatDateCompact(installIso) : '—',
          lastReadingValue:
            checkedMagnets > 0
              ? `${checkedMagnets}/${ipx.magnets.length} magnets checked`
              : 'No checks logged',
          readingCount: checkedMagnets,
          notes: (ipx.notes || '').trim(),
          target: {
            projectId: project.id,
            section: 'ipx',
            boreholeId: bh.id,
          },
          searchText: [
            bh.name,
            bhLoc,
            project.name,
            'ipx extensometer',
            ipx.notes,
          ]
            .filter(Boolean)
            .join(' ')
            .toLowerCase(),
        });
      }
    }

    // 2. Inclinometers (Casing / Manual Probe + IPI Sensors)
    for (const inc of project.inclinometers ?? []) {
      const inst = inc.installation;
      const incLoc = (inc.location || '').trim();
      const incLocationDisplay = incLoc ? `${inc.name} · ${incLoc}` : inc.name;
      const incLocationGroup = incLoc || inc.name;
      const depthVal = inst.casingBottomDepth ?? inst.boreholeDepth ?? null;
      const installIso = inst.installationDate || inc.createdAt || '';

      const sortedSurveys = sortManualSurveysChronologically(
        inc.manualSurveys ?? []
      );
      const latestSurvey = sortedSurveys[sortedSurveys.length - 1] ?? null;
      const baselineSurvey =
        sortedSurveys.find((s) => s.id === inc.baselineSurveyId) ??
        sortedSurveys[0] ??
        null;

      let incLastReadingVal = 'No surveys';
      let incLastReadingIso = '';
      if (latestSurvey) {
        incLastReadingIso = latestSurvey.timestamp;
        const prof = computeSingleSurveyProfile(
          latestSurvey,
          baselineSurvey && latestSurvey.id !== baselineSurvey.id
            ? baselineSurvey
            : null,
          inst.grooveAzimuthADeg
        );
        incLastReadingVal =
          baselineSurvey && latestSurvey.id !== baselineSurvey.id
            ? `${sortedSurveys.length} surveys · Max ${prof.maxResultantDeltaMm.toFixed(1)} mm`
            : `${sortedSurveys.length} survey (Baseline)`;
      }

      const incNodeSn = inc.ipiConfig.enabled
        ? (inc.ipiConfig.nodeSerialNumber || '').trim()
        : '';
      const incNodeCh = inc.ipiConfig.enabled
        ? (inc.ipiConfig.nodeChannelNumber || '').trim()
        : '';
      const ipiStringNode = inc.ipiConfig.enabled
        ? formatNodePair(incNodeSn, incNodeCh)
        : '';

      rows.push({
        uid: `inc:${project.id}:${inc.id}`,
        category: 'inclinometer',
        categoryLabel: CATEGORY_META.inclinometer.label,
        subType: `${inst.casingOuterDiameterMm}mm ${inst.casingMaterial}${inc.ipiConfig.enabled ? ` · IPI (${inc.ipiConfig.sensors.length})` : ' · Manual'}`,
        sensorName: inc.name,
        serialNumber: latestSurvey?.probeSerialNumber || '',
        nodeSerialNumber: incNodeSn,
        nodeChannelNumber: incNodeCh,
        nodeSummary: ipiStringNode,
        gatewaySerial: inc.ipiConfig.enabled
          ? (inc.ipiConfig.gatewaySerialNumber || '').trim()
          : '',
        projectId: project.id,
        projectName: project.name,
        location: incLoc || inc.name,
        locationGroup: incLocationGroup,
        depthDisplay:
          depthVal !== null && Number.isFinite(depthVal)
            ? `${depthVal.toFixed(2)} ${unit}`
            : '—',
        depthNumeric:
          depthVal !== null && Number.isFinite(depthVal) ? depthVal : null,
        installDateIso: installIso,
        installDateDisplay: formatInstallDateOnly(installIso),
        lastReadingIso: incLastReadingIso,
        lastReadingDateDisplay: formatDateCompact(incLastReadingIso),
        lastReadingValue: incLastReadingVal,
        readingCount: sortedSurveys.length,
        notes: (inst.notes || '').trim(),
        target: {
          projectId: project.id,
          section: 'inclinometers',
          itemId: inc.id,
          inclinometerSubView:
            sortedSurveys.length > 0 ? 'manual_surveys' : 'installation',
        },
        searchText: [
          inc.name,
          incLoc,
          project.name,
          inst.casingMaterial,
          `${inst.casingOuterDiameterMm}mm`,
          ipiStringNode,
          inc.ipiConfig.gatewaySerialNumber,
          'inclinometer casing',
          inst.notes,
        ]
          .filter(Boolean)
          .join(' ')
          .toLowerCase(),
      });

      // 2B. Individual IPI Tilt Sensors when automated
      if (inc.ipiConfig.enabled && inc.ipiConfig.sensors.length > 0) {
        const sortedEpochs = [...(inc.ipiConfig.epochs ?? [])].sort(
          (a, b) => toTimestampMs(a.timestamp) - toTimestampMs(b.timestamp)
        );
        const latestEpoch = sortedEpochs[sortedEpochs.length - 1] ?? null;
        const ipiInstallIso =
          inc.ipiConfig.nodeInstalledDate || installIso;

        for (const sensor of inc.ipiConfig.sensors) {
          const sn = (sensor.sensorSerialNumber || '').trim();
          const ipiNodeSn = (
            sensor.nodeSerialNumber ||
            inc.ipiConfig.nodeSerialNumber ||
            ''
          ).trim();
          const ipiNodeCh = (
            sensor.nodeChannelNumber ||
            inc.ipiConfig.nodeChannelNumber ||
            ''
          ).trim();
          const nodeSummary = formatNodePair(ipiNodeSn, ipiNodeCh);
          const sensorReading = latestEpoch?.readingsBySensorId?.[sensor.id];
          let readingText = 'No epochs';
          let readingIso = '';
          if (latestEpoch && sensorReading && (sensorReading.tiltAMmPerM !== null || sensorReading.tiltBMmPerM !== null)) {
            readingIso = latestEpoch.timestamp;
            const aStr =
              sensorReading.tiltAMmPerM !== null
                ? `A ${sensorReading.tiltAMmPerM.toFixed(2)}`
                : 'A —';
            const bStr =
              sensorReading.tiltBMmPerM !== null
                ? `B ${sensorReading.tiltBMmPerM.toFixed(2)}`
                : 'B —';
            const tStr =
              sensorReading.tempC !== null && sensorReading.tempC !== undefined
                ? ` · ${sensorReading.tempC.toFixed(1)}°C`
                : '';
            readingText = `${aStr}, ${bStr} mm/m${tStr}`;
          }

          const sensorName = `${sensor.label} (${inc.name})`;
          rows.push({
            uid: `ipi:${project.id}:${inc.id}:${sensor.id}`,
            category: 'ipi_sensor',
            categoryLabel: CATEGORY_META.ipi_sensor.label,
            subType: `L=${sensor.gaugeLengthM}${unit} · ${inc.ipiConfig.busProtocol || inc.ipiConfig.systemType}`,
            sensorName,
            serialNumber: sn,
            nodeSerialNumber: ipiNodeSn,
            nodeChannelNumber: ipiNodeCh,
            nodeSummary,
            gatewaySerial: (inc.ipiConfig.gatewaySerialNumber || '').trim(),
            projectId: project.id,
            projectName: project.name,
            location: incLocationDisplay,
            locationGroup: incLocationGroup,
            depthDisplay: `${sensor.depthM.toFixed(2)} ${unit}`,
            depthNumeric: sensor.depthM,
            installDateIso: ipiInstallIso,
            installDateDisplay: formatInstallDateOnly(ipiInstallIso),
            lastReadingIso: readingIso,
            lastReadingDateDisplay: formatDateCompact(readingIso),
            lastReadingValue: readingText,
            readingCount: sortedEpochs.length,
            notes: (sensor.notes || '').trim(),
            target: {
              projectId: project.id,
              section: 'inclinometers',
              itemId: inc.id,
              inclinometerSubView: 'ipi_automation',
            },
            searchText: [
              sensorName,
              sn,
              nodeSummary,
              inc.ipiConfig.gatewaySerialNumber,
              inc.name,
              incLoc,
              project.name,
              'ipi in-place inclinometer tilt sensor',
              sensor.notes,
            ]
              .filter(Boolean)
              .join(' ')
              .toLowerCase(),
          });
        }
      }
    }

    // 3. Strain Gauges
    for (const sg of project.strainGauges ?? []) {
      const spec = STRAIN_GAUGE_CATALOG[sg.gaugeType];
      const sortedReadings = sortStrainReadingsChronologically(sg.readings ?? []);
      const latestReading = sortedReadings[sortedReadings.length - 1] ?? null;

      let lastReadingValue = 'No readings';
      let lastReadingIso = '';
      if (latestReading) {
        lastReadingIso = latestReading.timestamp;
        const calc = computeStrainReading(sg, latestReading);
        const parts: string[] = [];
        if (calc.loadMicrostrain !== null && Number.isFinite(calc.loadMicrostrain)) {
          parts.push(
            `${calc.loadMicrostrain >= 0 ? '+' : ''}${calc.loadMicrostrain.toFixed(1)} με`
          );
        } else if (
          latestReading.rawDigits !== null &&
          latestReading.rawDigits !== undefined
        ) {
          parts.push(`${latestReading.rawDigits.toFixed(1)} B`);
        } else if (
          latestReading.rawFrequencyHz !== null &&
          latestReading.rawFrequencyHz !== undefined
        ) {
          parts.push(`${latestReading.rawFrequencyHz.toFixed(1)} Hz`);
        }
        if (
          latestReading.temperatureC !== null &&
          latestReading.temperatureC !== undefined
        ) {
          parts.push(`${latestReading.temperatureC.toFixed(1)}°C`);
        }
        lastReadingValue = parts.length > 0 ? parts.join(' · ') : 'Recorded';
      }

      const depthVal = sg.sketchPlacement?.depthOrStationM ?? null;
      const slotTag = sg.sketchPlacement?.slotLabel
        ? ` (${sg.sketchPlacement.slotLabel})`
        : '';
      const elem = (sg.structuralElement || '').trim();
      const loc = (sg.location || '').trim();
      const locDisplay =
        elem && loc && elem.toLowerCase() !== loc.toLowerCase()
          ? `${elem} · ${loc}`
          : elem || loc || '—';
      const locGroup = elem || loc || 'Unassigned';

      const sgNodeSn = (sg.nodeSerialNumber || '').trim();
      const sgNodeCh = (sg.nodeChannelNumber || '').trim();
      const nodeSummary = formatNodePair(sgNodeSn, sgNodeCh);

      rows.push({
        uid: `sg:${project.id}:${sg.id}`,
        category: 'strain_gauge',
        categoryLabel: CATEGORY_META.strain_gauge.label,
        subType: `${spec?.shortLabel || sg.gaugeType}${slotTag}`,
        sensorName: sg.gaugeId,
        serialNumber: (sg.serialNumber || '').trim(),
        nodeSerialNumber: sgNodeSn,
        nodeChannelNumber: sgNodeCh,
        nodeSummary,
        gatewaySerial: (sg.gatewaySerialNumber || '').trim(),
        projectId: project.id,
        projectName: project.name,
        location: locDisplay,
        locationGroup: locGroup,
        depthDisplay:
          depthVal !== null && Number.isFinite(depthVal)
            ? `${depthVal.toFixed(2)} ${unit}`
            : '—',
        depthNumeric:
          depthVal !== null && Number.isFinite(depthVal) ? depthVal : null,
        installDateIso: sg.installationDate || '',
        installDateDisplay: formatInstallDateOnly(sg.installationDate),
        lastReadingIso,
        lastReadingDateDisplay: formatDateCompact(lastReadingIso),
        lastReadingValue,
        readingCount: sortedReadings.length,
        notes: (sg.notes || '').trim(),
        target: {
          projectId: project.id,
          section: 'strain_gauges',
          itemId: sg.id,
        },
        searchText: [
          sg.gaugeId,
          sg.serialNumber,
          sg.manufacturer,
          sg.model,
          spec?.label,
          spec?.shortLabel,
          elem,
          loc,
          nodeSummary,
          sg.gatewaySerialNumber,
          project.name,
          'strain gauge',
          sg.notes,
        ]
          .filter(Boolean)
          .join(' ')
          .toLowerCase(),
      });
    }

    // 4. Crack Meters (Tell-Tales)
    for (const cm of project.tellTaleCrackMeters ?? []) {
      const sortedReadings = [...(cm.readings ?? [])].sort(
        (a, b) => toTimestampMs(a.timestamp) - toTimestampMs(b.timestamp)
      );
      const latest = sortedReadings[sortedReadings.length - 1] ?? null;

      let lastReadingValue = 'No readings';
      let lastReadingIso = '';
      if (latest) {
        lastReadingIso = latest.timestamp;
        const hStr =
          latest.meanHorizontalMm !== null
            ? `H ${latest.meanHorizontalMm >= 0 ? '+' : ''}${latest.meanHorizontalMm.toFixed(2)}`
            : 'H —';
        const vStr =
          latest.meanVerticalMm !== null
            ? `V ${latest.meanVerticalMm >= 0 ? '+' : ''}${latest.meanVerticalMm.toFixed(2)}`
            : 'V —';
        lastReadingValue = `${hStr} / ${vStr} mm`;
      }

      const loc = (cm.location || '').trim();
      rows.push({
        uid: `cm:${project.id}:${cm.id}`,
        category: 'crack_meter',
        categoryLabel: CATEGORY_META.crack_meter.label,
        subType: cm.modelName ? cm.modelName.split('(')[0].trim() : 'Tell-Tale',
        sensorName: cm.refNo,
        serialNumber: '',
        nodeSerialNumber: '',
        nodeChannelNumber: '',
        nodeSummary: '',
        gatewaySerial: '',
        projectId: project.id,
        projectName: project.name,
        location: loc || '—',
        locationGroup: loc || 'Unassigned',
        depthDisplay: '—',
        depthNumeric: null,
        installDateIso: cm.installationDate || '',
        installDateDisplay: formatInstallDateOnly(cm.installationDate),
        lastReadingIso,
        lastReadingDateDisplay: formatDateCompact(lastReadingIso),
        lastReadingValue,
        readingCount: sortedReadings.length,
        notes: (cm.notes || '').trim(),
        target: {
          projectId: project.id,
          section: 'crack_meters',
          itemId: cm.id,
        },
        searchText: [
          cm.refNo,
          cm.location,
          cm.modelName,
          project.name,
          'crack meter tell tale',
          cm.notes,
        ]
          .filter(Boolean)
          .join(' ')
          .toLowerCase(),
      });
    }
  }

  return rows;
}

interface SensorRegisterViewProps {
  projects: Project[];
  activeProjectId: string | null;
  onOpenSensor: (target: SensorNavigationTarget) => void;
  onNotify: (msg: string) => void;
}

type SortKey =
  | 'project_name'
  | 'latest_reading'
  | 'install_date'
  | 'depth_asc'
  | 'instrument_type';

type SensorRegisterViewMode = 'compact' | 'full_table' | 'cards';

type TableColumnSortKey =
  | 'sensorName'
  | 'categoryLabel'
  | 'subType'
  | 'serialNumber'
  | 'nodeSerialNumber'
  | 'nodeChannelNumber'
  | 'gatewaySerial'
  | 'projectName'
  | 'location'
  | 'depthNumeric'
  | 'installDateIso'
  | 'readingCount'
  | 'lastReadingIso'
  | 'lastReadingValue';

const VIEW_MODE_STORAGE_KEY = 'geotech_sensor_register_view_v1';

function loadSavedViewMode(): SensorRegisterViewMode {
  if (typeof window === 'undefined') return 'compact';
  try {
    const raw = window.localStorage.getItem(VIEW_MODE_STORAGE_KEY);
    if (raw === 'compact' || raw === 'full_table' || raw === 'cards') {
      return raw;
    }
  } catch {
    // ignore storage errors
  }
  return 'compact';
}

export const SensorRegisterView: React.FC<SensorRegisterViewProps> = ({
  projects,
  activeProjectId,
  onOpenSensor,
  onNotify,
}) => {
  const [viewMode, setViewMode] = useState<SensorRegisterViewMode>(() =>
    loadSavedViewMode()
  );
  const [searchQuery, setSearchQuery] = useState('');
  const [typeFilter, setTypeFilter] = useState<SensorInstrumentCategory | 'all'>('all');
  const [projectFilter, setProjectFilter] = useState<string>('all');
  const [locationFilter, setLocationFilter] = useState<string>('all');
  const [readingFilter, setReadingFilter] = useState<'all' | 'has_readings' | 'no_readings'>('all');
  const [sortBy, setSortBy] = useState<SortKey>('project_name');
  const [tableSort, setTableSort] = useState<{
    col: TableColumnSortKey;
    dir: 'asc' | 'desc';
  } | null>(null);

  useEffect(() => {
    if (
      projectFilter !== 'all' &&
      !projects.some((p) => p.id === projectFilter)
    ) {
      setProjectFilter('all');
    }
  }, [projects, projectFilter]);

  const handleChangeViewMode = (mode: SensorRegisterViewMode) => {
    setViewMode(mode);
    try {
      window.localStorage.setItem(VIEW_MODE_STORAGE_KEY, mode);
    } catch {
      // ignore storage errors
    }
  };

  const handleToggleColumnSort = (col: TableColumnSortKey) => {
    setTableSort((prev) => {
      if (!prev || prev.col !== col) return { col, dir: 'asc' };
      if (prev.dir === 'asc') return { col, dir: 'desc' };
      return null;
    });
  };

  const allSensors = useMemo(() => collectInstalledSensors(projects), [projects]);

  // Available instrument types with counts (scoped to selected project)
  const typeCounts = useMemo(() => {
    const map = new Map<SensorInstrumentCategory, number>();
    for (const s of allSensors) {
      if (projectFilter !== 'all' && s.projectId !== projectFilter) continue;
      map.set(s.category, (map.get(s.category) ?? 0) + 1);
    }
    return map;
  }, [allSensors, projectFilter]);

  // Project counts (scoped to selected instrument type)
  const projectCounts = useMemo(() => {
    const map = new Map<string, number>();
    for (const s of allSensors) {
      if (typeFilter !== 'all' && s.category !== typeFilter) continue;
      map.set(s.projectId, (map.get(s.projectId) ?? 0) + 1);
    }
    return map;
  }, [allSensors, typeFilter]);

  // Dynamic locations dropdown scoped to active project & instrument filters
  const locationOptions = useMemo(() => {
    const map = new Map<string, number>();
    for (const s of allSensors) {
      if (projectFilter !== 'all' && s.projectId !== projectFilter) continue;
      if (typeFilter !== 'all' && s.category !== typeFilter) continue;
      const key = s.locationGroup.trim();
      if (!key) continue;
      map.set(key, (map.get(key) ?? 0) + 1);
    }
    return Array.from(map.entries()).sort((a, b) => a[0].localeCompare(b[0]));
  }, [allSensors, projectFilter, typeFilter]);

  const effectiveLocationFilter =
    locationFilter === 'all' ||
    locationOptions.some(([loc]) => loc === locationFilter)
      ? locationFilter
      : 'all';

  const filteredSensors = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const list = allSensors.filter((s) => {
      if (typeFilter !== 'all' && s.category !== typeFilter) return false;
      if (projectFilter !== 'all' && s.projectId !== projectFilter) return false;
      if (
        effectiveLocationFilter !== 'all' &&
        s.locationGroup !== effectiveLocationFilter
      ) {
        return false;
      }
      if (readingFilter === 'has_readings' && s.readingCount === 0) return false;
      if (readingFilter === 'no_readings' && s.readingCount > 0) return false;
      if (q && !s.searchText.includes(q)) return false;
      return true;
    });

    const sorted = [...list];
    sorted.sort((a, b) => {
      if (viewMode === 'full_table' && tableSort) {
        const dirMul = tableSort.dir === 'asc' ? 1 : -1;
        const col = tableSort.col;
        let cmp = 0;
        if (col === 'depthNumeric') {
          const da = a.depthNumeric ?? Number.POSITIVE_INFINITY;
          const db = b.depthNumeric ?? Number.POSITIVE_INFINITY;
          cmp = da - db;
        } else if (col === 'readingCount') {
          cmp = a.readingCount - b.readingCount;
        } else if (col === 'installDateIso' || col === 'lastReadingIso') {
          cmp = toTimestampMs(a[col]) - toTimestampMs(b[col]);
        } else {
          cmp = (a[col] || '').localeCompare(b[col] || '', undefined, {
            numeric: true,
          });
        }
        if (cmp !== 0) return cmp * dirMul;
      }

      if (sortBy === 'latest_reading') {
        const diff = toTimestampMs(b.lastReadingIso) - toTimestampMs(a.lastReadingIso);
        if (diff !== 0) return diff;
      } else if (sortBy === 'install_date') {
        const diff = toTimestampMs(b.installDateIso) - toTimestampMs(a.installDateIso);
        if (diff !== 0) return diff;
      } else if (sortBy === 'depth_asc') {
        const da = a.depthNumeric ?? Number.POSITIVE_INFINITY;
        const db = b.depthNumeric ?? Number.POSITIVE_INFINITY;
        if (da !== db) return da - db;
      } else if (sortBy === 'instrument_type') {
        const idxDiff =
          CATEGORY_ORDER.indexOf(a.category) - CATEGORY_ORDER.indexOf(b.category);
        if (idxDiff !== 0) return idxDiff;
      }
      const projDiff = a.projectName.localeCompare(b.projectName);
      if (projDiff !== 0) return projDiff;
      return a.sensorName.localeCompare(b.sensorName, undefined, { numeric: true });
    });

    return sorted;
  }, [
    allSensors,
    searchQuery,
    typeFilter,
    projectFilter,
    effectiveLocationFilter,
    readingFilter,
    sortBy,
    viewMode,
    tableSort,
  ]);

  const kpis = useMemo(() => {
    const distinctProjects = new Set(filteredSensors.map((s) => s.projectId)).size;
    const withReadings = filteredSensors.filter((s) => s.readingCount > 0).length;
    const distinctTypes = new Set(filteredSensors.map((s) => s.category)).size;
    return {
      total: filteredSensors.length,
      distinctProjects,
      withReadings,
      distinctTypes,
    };
  }, [filteredSensors]);

  const hasActiveFilters =
    searchQuery.trim().length > 0 ||
    typeFilter !== 'all' ||
    projectFilter !== 'all' ||
    effectiveLocationFilter !== 'all' ||
    readingFilter !== 'all';

  const handleResetFilters = () => {
    setSearchQuery('');
    setTypeFilter('all');
    setProjectFilter('all');
    setLocationFilter('all');
    setReadingFilter('all');
  };

  const handleExportCsv = async () => {
    if (filteredSensors.length === 0) {
      onNotify('No sensors in the current filter to export.');
      return;
    }
    const headers = [
      'Instrument Type',
      'Sub-Type / Spec',
      'Sensor / ID',
      'Serial Number',
      'Node S/N',
      'Channel',
      'Gateway S/N',
      'Project',
      'Location / Structure',
      'Depth',
      'Install Date',
      'Readings Count',
      'Last Reading Date',
      'Last Reading',
      'Notes',
    ];
    const lines = [
      headers.map(csvCell).join(','),
      ...filteredSensors.map((s) =>
        [
          s.categoryLabel,
          s.subType,
          s.sensorName,
          s.serialNumber,
          s.nodeSerialNumber,
          s.nodeChannelNumber,
          s.gatewaySerial,
          s.projectName,
          s.location,
          s.depthDisplay === '—' ? '' : s.depthDisplay,
          s.installDateDisplay === '—' ? '' : s.installDateDisplay,
          String(s.readingCount),
          s.lastReadingDateDisplay === '—' ? '' : s.lastReadingDateDisplay,
          s.lastReadingValue,
          s.notes,
        ]
          .map(csvCell)
          .join(',')
      ),
    ];
    const bytes = new TextEncoder().encode('\uFEFF' + lines.join('\r\n'));
    const fileName = `Installed_Sensors_Register_${new Date().toISOString().slice(0, 10)}.csv`;
    await saveOrShareFile(bytes, fileName, 'text/csv;charset=utf-8');
    onNotify(`Exported ${filteredSensors.length} sensors to CSV.`);
  };

  return (
    <div className="space-y-4">
      {/* Header Bar */}
      <section className="rounded-xl border border-slate-200 bg-white p-4 sm:p-5">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h1 className="text-lg sm:text-xl font-bold text-slate-900 flex items-center gap-2">
              <Layers className="w-5 h-5 text-sky-700 shrink-0" aria-hidden="true" />
              <span>Installed Sensors Register</span>
            </h1>
            <p className="mt-1 text-sm text-slate-600">
              All installed instruments across your projects in one searchable list. Click any sensor to open its details in the matching project and location.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {activeProjectId && (
              <button
                type="button"
                onClick={() =>
                  setProjectFilter((prev) =>
                    prev === activeProjectId ? 'all' : activeProjectId
                  )
                }
                className={`min-h-[40px] inline-flex items-center gap-1.5 rounded-lg border px-3 text-xs font-semibold transition-colors ${
                  projectFilter === activeProjectId
                    ? 'border-sky-300 bg-sky-50 text-sky-900'
                    : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                }`}
              >
                <Building2 className="w-3.5 h-3.5" aria-hidden="true" />
                <span>
                  {projectFilter === activeProjectId
                    ? 'Showing Current Project'
                    : 'Current Project Only'}
                </span>
              </button>
            )}
            <button
              type="button"
              onClick={handleExportCsv}
              disabled={filteredSensors.length === 0}
              className="min-h-[40px] inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-40"
            >
              <Download className="w-3.5 h-3.5 text-sky-700" aria-hidden="true" />
              <span>Export CSV</span>
            </button>
          </div>
        </div>

        {/* Summary KPI Strip */}
        <div className="mt-4 grid grid-cols-2 sm:grid-cols-4 gap-2.5">
          <div className="rounded-lg border border-slate-200 bg-slate-50/70 px-3 py-2.5">
            <div className="text-[11px] font-medium uppercase tracking-wide text-slate-500">
              Installed Sensors
            </div>
            <div className="mt-0.5 flex items-baseline gap-1.5">
              <span className="font-mono text-xl font-bold text-slate-900">
                {kpis.total}
              </span>
              {hasActiveFilters && (
                <span className="text-xs text-slate-500">
                  of {allSensors.length}
                </span>
              )}
            </div>
          </div>

          <div className="rounded-lg border border-slate-200 bg-slate-50/70 px-3 py-2.5">
            <div className="text-[11px] font-medium uppercase tracking-wide text-slate-500">
              Projects
            </div>
            <div className="mt-0.5 font-mono text-xl font-bold text-slate-900">
              {kpis.distinctProjects}
            </div>
          </div>

          <div className="rounded-lg border border-slate-200 bg-slate-50/70 px-3 py-2.5">
            <div className="text-[11px] font-medium uppercase tracking-wide text-slate-500">
              With Readings
            </div>
            <div className="mt-0.5 flex items-baseline gap-1.5">
              <span className="font-mono text-xl font-bold text-emerald-700">
                {kpis.withReadings}
              </span>
              {kpis.total > 0 && (
                <span className="text-xs text-slate-500">
                  ({Math.round((kpis.withReadings / kpis.total) * 100)}%)
                </span>
              )}
            </div>
          </div>

          <div className="rounded-lg border border-slate-200 bg-slate-50/70 px-3 py-2.5">
            <div className="text-[11px] font-medium uppercase tracking-wide text-slate-500">
              Instrument Types
            </div>
            <div className="mt-0.5 font-mono text-xl font-bold text-sky-800">
              {kpis.distinctTypes}
            </div>
          </div>
        </div>
      </section>

      {/* Filter & Search Toolbar */}
      <section className="rounded-xl border border-slate-200 bg-white p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-wide text-slate-600">
            <Filter className="w-3.5 h-3.5 text-sky-700" aria-hidden="true" />
            <span>Filter, Search &amp; View</span>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {/* View Mode Switcher */}
            <div
              role="group"
              aria-label="Sensor register view mode"
              className="inline-flex items-center rounded-lg border border-slate-200 bg-slate-50 p-0.5"
            >
              <button
                type="button"
                onClick={() => handleChangeViewMode('compact')}
                className={`inline-flex items-center gap-1.5 rounded-md px-2.5 py-1.5 text-xs font-semibold transition-colors ${
                  viewMode === 'compact'
                    ? 'bg-white text-sky-900 shadow-2xs border border-slate-200'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                <List className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Compact</span>
              </button>
              <button
                type="button"
                onClick={() => handleChangeViewMode('full_table')}
                className={`inline-flex items-center gap-1.5 rounded-md px-2.5 py-1.5 text-xs font-semibold transition-colors ${
                  viewMode === 'full_table'
                    ? 'bg-white text-sky-900 shadow-2xs border border-slate-200'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                <Table2 className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Full Table</span>
              </button>
              <button
                type="button"
                onClick={() => handleChangeViewMode('cards')}
                className={`inline-flex items-center gap-1.5 rounded-md px-2.5 py-1.5 text-xs font-semibold transition-colors ${
                  viewMode === 'cards'
                    ? 'bg-white text-sky-900 shadow-2xs border border-slate-200'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                <LayoutGrid className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Cards</span>
              </button>
            </div>

            {hasActiveFilters && (
              <button
                type="button"
                onClick={handleResetFilters}
                className="inline-flex items-center gap-1 text-xs font-semibold text-sky-700 hover:text-sky-900"
              >
                <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Clear Filters</span>
              </button>
            )}
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-12 gap-2.5">
          {/* Search Input */}
          <div className="lg:col-span-4 relative">
            <Search
              className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
              aria-hidden="true"
            />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search ID, S/N, Node, Location, Project..."
              className="w-full min-h-[42px] rounded-lg border border-slate-300 bg-white pl-9 pr-3 text-sm text-slate-900 placeholder:text-slate-400 focus:border-sky-600 focus:outline-none"
            />
          </div>

          {/* Instrument Type Filter */}
          <div className="lg:col-span-2">
            <select
              aria-label="Filter by instrument type"
              value={typeFilter}
              onChange={(e) =>
                setTypeFilter(e.target.value as SensorInstrumentCategory | 'all')
              }
              className="w-full min-h-[42px] rounded-lg border border-slate-300 bg-white px-2.5 text-sm text-slate-900 focus:border-sky-600 focus:outline-none"
            >
              <option value="all">All Instruments</option>
              {CATEGORY_ORDER.map((cat) => {
                const count = typeCounts.get(cat) ?? 0;
                return (
                  <option key={cat} value={cat}>
                    {CATEGORY_META[cat].label} ({count})
                  </option>
                );
              })}
            </select>
          </div>

          {/* Project Filter */}
          <div className="lg:col-span-2">
            <select
              aria-label="Filter by project"
              value={projectFilter}
              onChange={(e) => {
                setProjectFilter(e.target.value);
                setLocationFilter('all');
              }}
              className="w-full min-h-[42px] rounded-lg border border-slate-300 bg-white px-2.5 text-sm text-slate-900 focus:border-sky-600 focus:outline-none"
            >
              <option value="all">All Projects ({projects.length})</option>
              {projects.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name} ({projectCounts.get(p.id) ?? 0})
                </option>
              ))}
            </select>
          </div>

          {/* Location Filter */}
          <div className="lg:col-span-2">
            <select
              aria-label="Filter by location"
              value={effectiveLocationFilter}
              onChange={(e) => setLocationFilter(e.target.value)}
              className="w-full min-h-[42px] rounded-lg border border-slate-300 bg-white px-2.5 text-sm text-slate-900 focus:border-sky-600 focus:outline-none"
            >
              <option value="all">All Locations ({locationOptions.length})</option>
              {locationOptions.map(([loc, count]) => (
                <option key={loc} value={loc}>
                  {loc} ({count})
                </option>
              ))}
            </select>
          </div>

          {/* Readings Status / Sort */}
          <div className="lg:col-span-2 flex gap-2">
            <select
              aria-label="Filter by reading status"
              value={readingFilter}
              onChange={(e) =>
                setReadingFilter(
                  e.target.value as 'all' | 'has_readings' | 'no_readings'
                )
              }
              className="w-1/2 min-h-[42px] rounded-lg border border-slate-300 bg-white px-2 text-xs font-medium text-slate-900 focus:border-sky-600 focus:outline-none"
            >
              <option value="all">All Data</option>
              <option value="has_readings">Has Readings</option>
              <option value="no_readings">No Readings</option>
            </select>

            <select
              aria-label="Sort sensors"
              value={sortBy}
              onChange={(e) => setSortBy(e.target.value as SortKey)}
              className="w-1/2 min-h-[42px] rounded-lg border border-slate-300 bg-white px-2 text-xs font-medium text-slate-900 focus:border-sky-600 focus:outline-none"
            >
              <option value="project_name">Sort: Project</option>
              <option value="latest_reading">Sort: Latest Reading</option>
              <option value="install_date">Sort: Install Date</option>
              <option value="depth_asc">Sort: Depth</option>
              <option value="instrument_type">Sort: Type</option>
            </select>
          </div>
        </div>

        {/* Quick Instrument Type Filter Chips */}
        <div className="flex flex-wrap items-center gap-1.5 pt-1">
          <button
            type="button"
            onClick={() => setTypeFilter('all')}
            className={`rounded-lg border px-2.5 py-1 text-xs font-semibold transition-colors ${
              typeFilter === 'all'
                ? 'border-slate-800 bg-slate-900 text-white'
                : 'border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100'
            }`}
          >
            All ({Array.from(typeCounts.values()).reduce((a, b) => a + b, 0)})
          </button>
          {CATEGORY_ORDER.map((cat) => {
            const count = typeCounts.get(cat) ?? 0;
            if (count === 0 && typeFilter !== cat) return null;
            const active = typeFilter === cat;
            return (
              <button
                key={cat}
                type="button"
                onClick={() => setTypeFilter(active ? 'all' : cat)}
                className={`rounded-lg border px-2.5 py-1 text-xs font-semibold transition-colors ${
                  active
                    ? 'border-sky-700 bg-sky-700 text-white'
                    : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                }`}
              >
                {CATEGORY_META[cat].label} ({count})
              </button>
            );
          })}
        </div>
      </section>

      {/* Sensor List (Empty / Desktop Table / Mobile Cards) */}
      {allSensors.length === 0 ? (
        <div className="rounded-xl border border-slate-200 bg-white p-8 text-center space-y-2">
          <SlidersHorizontal
            className="w-8 h-8 text-slate-300 mx-auto"
            aria-hidden="true"
          />
          <h2 className="text-base font-bold text-slate-900">
            No installed sensors yet
          </h2>
          <p className="text-sm text-slate-600 max-w-md mx-auto">
            Add VWP piezometers, inclinometers, IPI strings, strain gauges, MagEx/IPX extensometers, or crack meters in any project and they will automatically appear here.
          </p>
        </div>
      ) : filteredSensors.length === 0 ? (
        <div className="rounded-xl border border-slate-200 bg-white p-8 text-center space-y-3">
          <h2 className="text-base font-bold text-slate-900">
            No sensors match your current filters
          </h2>
          <p className="text-sm text-slate-600">
            Try clearing your search or widening the project, instrument type, or location filter.
          </p>
          <button
            type="button"
            onClick={handleResetFilters}
            className="min-h-[40px] inline-flex items-center gap-1.5 rounded-lg bg-sky-600 px-4 text-sm font-semibold text-white hover:bg-sky-700"
          >
            <RotateCcw className="w-4 h-4" aria-hidden="true" />
            <span>Reset All Filters</span>
          </button>
        </div>
      ) : viewMode === 'full_table' ? (
        /* Full Details Table — One Dedicated Column Per Field (Works on All Screen Sizes) */
        <div className="rounded-xl border border-slate-200 bg-white overflow-hidden">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 bg-slate-50/70 px-4 py-2 text-xs text-slate-600">
            <span>
              Showing <strong className="text-slate-900">{filteredSensors.length}</strong> sensor{filteredSensors.length === 1 ? '' : 's'} with separate columns for every field. Click any column header to sort, or click a row to open its project details.
            </span>
            {tableSort && (
              <button
                type="button"
                onClick={() => setTableSort(null)}
                className="font-semibold text-sky-700 hover:text-sky-900"
              >
                Reset column sort
              </button>
            )}
          </div>

          <div className="overflow-x-auto" data-no-swipe="true">
            <table className="min-w-[1480px] w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50 text-[11px] font-bold uppercase tracking-wide text-slate-600">
                  {(
                    [
                      { key: 'sensorName', label: 'Sensor / ID', sticky: true },
                      { key: 'categoryLabel', label: 'Instrument Type' },
                      { key: 'subType', label: 'Sub-Type / Spec' },
                      { key: 'serialNumber', label: 'Serial No.' },
                      { key: 'nodeSerialNumber', label: 'Node S/N' },
                      { key: 'nodeChannelNumber', label: 'Channel' },
                      { key: 'gatewaySerial', label: 'Gateway S/N' },
                      { key: 'projectName', label: 'Project' },
                      { key: 'location', label: 'Location / Structure' },
                      { key: 'depthNumeric', label: 'Depth' },
                      { key: 'installDateIso', label: 'Install Date' },
                      { key: 'readingCount', label: 'Readings' },
                      { key: 'lastReadingIso', label: 'Last Reading Date' },
                      { key: 'lastReadingValue', label: 'Last Reading Value' },
                    ] as Array<{
                      key: TableColumnSortKey;
                      label: string;
                      sticky?: boolean;
                    }>
                  ).map((col) => {
                    const active = tableSort?.col === col.key;
                    return (
                      <th
                        key={col.key}
                        className={`py-2.5 px-3 whitespace-nowrap border-r border-slate-200/70 ${
                          col.sticky
                            ? 'sticky left-0 z-10 bg-slate-50 pl-4 shadow-[2px_0_4px_-2px_rgba(15,23,42,0.08)]'
                            : ''
                        }`}
                      >
                        <button
                          type="button"
                          onClick={() => handleToggleColumnSort(col.key)}
                          className="inline-flex items-center gap-1 hover:text-sky-800"
                        >
                          <span>{col.label}</span>
                          {active ? (
                            tableSort.dir === 'asc' ? (
                              <ArrowUp className="w-3 h-3 text-sky-700" aria-hidden="true" />
                            ) : (
                              <ArrowDown className="w-3 h-3 text-sky-700" aria-hidden="true" />
                            )
                          ) : (
                            <ArrowUpDown className="w-3 h-3 text-slate-300" aria-hidden="true" />
                          )}
                        </button>
                      </th>
                    );
                  })}
                  <th className="py-2.5 px-3 whitespace-nowrap border-r border-slate-200/70">
                    Notes
                  </th>
                  <th className="py-2.5 pl-2 pr-4 text-right whitespace-nowrap">
                    Open
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-xs">
                {filteredSensors.map((row) => {
                  const meta = CATEGORY_META[row.category];
                  return (
                    <tr
                      key={row.uid}
                      role="button"
                      tabIndex={0}
                      onClick={() => onOpenSensor(row.target)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' || e.key === ' ') {
                          e.preventDefault();
                          onOpenSensor(row.target);
                        }
                      }}
                      className="group cursor-pointer hover:bg-sky-50/60 focus:bg-sky-50/70 focus:outline-none transition-colors"
                    >
                      <td className="sticky left-0 z-10 bg-white group-hover:bg-sky-50 py-2.5 pl-4 pr-3 font-bold text-slate-900 group-hover:text-sky-800 whitespace-nowrap border-r border-slate-100 shadow-[2px_0_4px_-2px_rgba(15,23,42,0.06)]">
                        {row.sensorName}
                      </td>
                      <td className="py-2.5 px-3 whitespace-nowrap border-r border-slate-100">
                        <span
                          className={`inline-flex items-center rounded-md border px-2 py-0.5 text-[11px] font-bold ${meta.badgeClass}`}
                        >
                          {row.categoryLabel}
                        </span>
                      </td>
                      <td className="py-2.5 px-3 text-slate-700 whitespace-nowrap border-r border-slate-100">
                        {row.subType || <span className="text-slate-400">—</span>}
                      </td>
                      <td className="py-2.5 px-3 font-mono text-slate-800 whitespace-nowrap border-r border-slate-100">
                        {row.serialNumber || <span className="text-slate-400">—</span>}
                      </td>
                      <td className="py-2.5 px-3 font-mono text-slate-800 whitespace-nowrap border-r border-slate-100">
                        {row.nodeSerialNumber || <span className="text-slate-400">—</span>}
                      </td>
                      <td className="py-2.5 px-3 font-mono text-slate-800 whitespace-nowrap border-r border-slate-100">
                        {row.nodeChannelNumber || <span className="text-slate-400">—</span>}
                      </td>
                      <td className="py-2.5 px-3 font-mono text-slate-700 whitespace-nowrap border-r border-slate-100">
                        {row.gatewaySerial || <span className="text-slate-400">—</span>}
                      </td>
                      <td className="py-2.5 px-3 font-semibold text-slate-800 whitespace-nowrap border-r border-slate-100">
                        {row.projectName}
                      </td>
                      <td className="py-2.5 px-3 text-slate-700 whitespace-nowrap border-r border-slate-100">
                        {row.location}
                      </td>
                      <td className="py-2.5 px-3 font-mono text-slate-800 whitespace-nowrap border-r border-slate-100">
                        {row.depthDisplay}
                      </td>
                      <td className="py-2.5 px-3 font-mono text-slate-700 whitespace-nowrap border-r border-slate-100">
                        {row.installDateDisplay}
                      </td>
                      <td className="py-2.5 px-3 font-mono text-center text-slate-800 whitespace-nowrap border-r border-slate-100">
                        {row.readingCount > 0 ? (
                          <span className="inline-flex items-center justify-center rounded bg-emerald-50 px-1.5 py-0.5 font-bold text-emerald-800">
                            {row.readingCount}
                          </span>
                        ) : (
                          <span className="text-slate-400">0</span>
                        )}
                      </td>
                      <td className="py-2.5 px-3 font-mono text-slate-600 whitespace-nowrap border-r border-slate-100">
                        {row.lastReadingDateDisplay}
                      </td>
                      <td
                        className={`py-2.5 px-3 whitespace-nowrap border-r border-slate-100 ${
                          row.readingCount > 0
                            ? 'font-medium text-slate-900'
                            : 'text-slate-400'
                        }`}
                      >
                        {row.lastReadingValue}
                      </td>
                      <td className="py-2.5 px-3 text-slate-600 max-w-[220px] truncate border-r border-slate-100" title={row.notes || undefined}>
                        {row.notes || <span className="text-slate-400">—</span>}
                      </td>
                      <td className="py-2.5 pl-2 pr-4 text-right whitespace-nowrap">
                        <span className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-white px-2 py-1 text-xs font-semibold text-sky-700 group-hover:border-sky-300 group-hover:bg-sky-600 group-hover:text-white transition-colors">
                          <span>Open</span>
                          <ArrowUpRight className="w-3.5 h-3.5" aria-hidden="true" />
                        </span>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      ) : viewMode === 'cards' ? (
        /* Responsive Multi-Column Cards View (Desktop & Mobile) */
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
          {filteredSensors.map((row) => {
            const meta = CATEGORY_META[row.category];
            return (
              <button
                key={row.uid}
                type="button"
                onClick={() => onOpenSensor(row.target)}
                className="group w-full text-left rounded-xl border border-slate-200 bg-white p-4 space-y-3 hover:border-sky-300 hover:shadow-xs transition-all"
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <span
                      className={`inline-flex items-center rounded-md border px-2 py-0.5 text-[11px] font-bold ${meta.badgeClass}`}
                    >
                      {row.categoryLabel}
                    </span>
                    <div className="mt-1.5 font-bold text-slate-900 group-hover:text-sky-800 truncate">
                      {row.sensorName}
                    </div>
                    {row.subType && (
                      <div className="text-xs text-slate-500 truncate">
                        {row.subType}
                      </div>
                    )}
                  </div>
                  <span className="inline-flex items-center gap-0.5 rounded-md border border-slate-200 bg-slate-50 px-2 py-1 text-xs font-semibold text-sky-700 group-hover:border-sky-300 group-hover:bg-sky-600 group-hover:text-white transition-colors shrink-0">
                    <span>Open</span>
                    <ArrowUpRight className="w-3.5 h-3.5" aria-hidden="true" />
                  </span>
                </div>

                <div className="grid grid-cols-2 gap-x-3 gap-y-2 text-xs border-t border-slate-100 pt-2.5">
                  <div>
                    <span className="text-slate-400 block text-[11px]">Project</span>
                    <span className="font-semibold text-slate-800 truncate block">
                      {row.projectName}
                    </span>
                  </div>
                  <div>
                    <span className="text-slate-400 block text-[11px]">Location</span>
                    <span className="text-slate-700 truncate block">
                      {row.location}
                    </span>
                  </div>
                  <div>
                    <span className="text-slate-400 block text-[11px]">Serial No.</span>
                    <span className="font-mono text-slate-800 truncate block">
                      {row.serialNumber || '—'}
                    </span>
                  </div>
                  <div>
                    <span className="text-slate-400 block text-[11px]">Depth</span>
                    <span className="font-mono text-slate-800 block">
                      {row.depthDisplay}
                    </span>
                  </div>
                  <div>
                    <span className="text-slate-400 block text-[11px] inline-flex items-center gap-1">
                      <Calendar className="w-3 h-3" aria-hidden="true" />
                      Installed
                    </span>
                    <span className="font-mono text-slate-700 block">
                      {row.installDateDisplay}
                    </span>
                  </div>
                  <div>
                    <span className="text-slate-400 block text-[11px] inline-flex items-center gap-1">
                      <Activity className="w-3 h-3" aria-hidden="true" />
                      Last Reading
                    </span>
                    <span
                      className={`block truncate ${
                        row.readingCount > 0
                          ? 'font-medium text-slate-900'
                          : 'text-slate-400'
                      }`}
                    >
                      {row.lastReadingValue}
                    </span>
                  </div>
                </div>

                {(row.nodeSummary || row.gatewaySerial) && (
                  <div className="flex flex-wrap items-center gap-x-3 gap-y-1 border-t border-slate-100 pt-2 text-[11px] font-mono text-slate-600">
                    {row.nodeSummary && (
                      <span className="inline-flex items-center gap-1">
                        <Radio className="w-3 h-3 text-slate-400" aria-hidden="true" />
                        <span>Node: {row.nodeSummary}</span>
                      </span>
                    )}
                    {row.gatewaySerial && <span>GW: {row.gatewaySerial}</span>}
                  </div>
                )}
              </button>
            );
          })}
        </div>
      ) : (
        /* Compact View (Clean Summary Table on Desktop, Stacked Cards on Mobile) */
        <>
          {/* Desktop Table */}
          <div className="hidden md:block rounded-xl border border-slate-200 bg-white overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50 text-[11px] font-bold uppercase tracking-wide text-slate-600">
                    <th className="py-3 pl-4 pr-3">Instrument</th>
                    <th className="py-3 px-3">Sensor / ID</th>
                    <th className="py-3 px-3">Serial No.</th>
                    <th className="py-3 px-3">Project &amp; Location</th>
                    <th className="py-3 px-3">Depth</th>
                    <th className="py-3 px-3">Installed</th>
                    <th className="py-3 px-3">Last Reading</th>
                    <th className="py-3 pl-2 pr-4 text-right">Open</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 text-sm">
                  {filteredSensors.map((row) => {
                    const meta = CATEGORY_META[row.category];
                    return (
                      <tr
                        key={row.uid}
                        role="button"
                        tabIndex={0}
                        onClick={() => onOpenSensor(row.target)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter' || e.key === ' ') {
                            e.preventDefault();
                            onOpenSensor(row.target);
                          }
                        }}
                        className="group cursor-pointer hover:bg-sky-50/50 focus:bg-sky-50/70 focus:outline-none transition-colors"
                      >
                        <td className="py-3 pl-4 pr-3 align-top whitespace-nowrap">
                          <span
                            className={`inline-flex items-center rounded-md border px-2 py-0.5 text-[11px] font-bold ${meta.badgeClass}`}
                          >
                            {row.categoryLabel}
                          </span>
                          {row.subType && (
                            <div className="mt-1 text-[11px] text-slate-500 max-w-[165px] truncate">
                              {row.subType}
                            </div>
                          )}
                        </td>

                        <td className="py-3 px-3 align-top">
                          <div className="font-bold text-slate-900 group-hover:text-sky-800">
                            {row.sensorName}
                          </div>
                          {row.nodeSummary && (
                            <div className="mt-0.5 inline-flex items-center gap-1 text-[11px] font-mono text-slate-600">
                              <Radio className="w-3 h-3 text-slate-400 shrink-0" aria-hidden="true" />
                              <span>{row.nodeSummary}</span>
                            </div>
                          )}
                        </td>

                        <td className="py-3 px-3 align-top font-mono text-xs text-slate-800 whitespace-nowrap">
                          {row.serialNumber || (
                            <span className="text-slate-400">—</span>
                          )}
                        </td>

                        <td className="py-3 px-3 align-top">
                          <div className="text-xs font-semibold text-slate-800">
                            {row.projectName}
                          </div>
                          <div className="mt-0.5 text-xs text-slate-500 flex items-center gap-1">
                            <MapPin className="w-3 h-3 text-slate-400 shrink-0" aria-hidden="true" />
                            <span className="truncate max-w-[220px]">
                              {row.location}
                            </span>
                          </div>
                        </td>

                        <td className="py-3 px-3 align-top font-mono text-xs text-slate-800 whitespace-nowrap">
                          {row.depthDisplay}
                        </td>

                        <td className="py-3 px-3 align-top font-mono text-xs text-slate-700 whitespace-nowrap">
                          {row.installDateDisplay}
                        </td>

                        <td className="py-3 px-3 align-top">
                          <div
                            className={`text-xs font-medium ${
                              row.readingCount > 0
                                ? 'text-slate-900'
                                : 'text-slate-400'
                            }`}
                          >
                            {row.lastReadingValue}
                          </div>
                          {row.lastReadingDateDisplay !== '—' && (
                            <div className="mt-0.5 font-mono text-[11px] text-slate-500">
                              {row.lastReadingDateDisplay}
                            </div>
                          )}
                        </td>

                        <td className="py-3 pl-2 pr-4 align-top text-right whitespace-nowrap">
                          <span className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-white px-2.5 py-1 text-xs font-semibold text-sky-700 group-hover:border-sky-300 group-hover:bg-sky-600 group-hover:text-white transition-colors">
                            <span>Open</span>
                            <ArrowUpRight className="w-3.5 h-3.5" aria-hidden="true" />
                          </span>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>

          {/* Mobile Stacked Cards */}
          <div className="md:hidden space-y-2.5">
            {filteredSensors.map((row) => {
              const meta = CATEGORY_META[row.category];
              return (
                <button
                  key={row.uid}
                  type="button"
                  onClick={() => onOpenSensor(row.target)}
                  className="w-full text-left rounded-xl border border-slate-200 bg-white p-3.5 space-y-2.5 active:bg-sky-50/60"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <span
                        className={`inline-flex items-center rounded-md border px-2 py-0.5 text-[11px] font-bold ${meta.badgeClass}`}
                      >
                        {row.categoryLabel}
                      </span>
                      <div className="mt-1 font-bold text-slate-900 truncate">
                        {row.sensorName}
                      </div>
                      {row.subType && (
                        <div className="text-xs text-slate-500 truncate">
                          {row.subType}
                        </div>
                      )}
                    </div>
                    <span className="inline-flex items-center gap-0.5 rounded-md border border-sky-200 bg-sky-50 px-2 py-1 text-xs font-semibold text-sky-800 shrink-0">
                      <span>Open</span>
                      <ArrowUpRight className="w-3.5 h-3.5" aria-hidden="true" />
                    </span>
                  </div>

                  <div className="grid grid-cols-2 gap-x-3 gap-y-1.5 text-xs border-t border-slate-100 pt-2">
                    <div>
                      <span className="text-slate-400 block text-[11px]">Project</span>
                      <span className="font-semibold text-slate-800 truncate block">
                        {row.projectName}
                      </span>
                    </div>
                    <div>
                      <span className="text-slate-400 block text-[11px]">Location</span>
                      <span className="text-slate-700 truncate block">
                        {row.location}
                      </span>
                    </div>
                    <div>
                      <span className="text-slate-400 block text-[11px]">Serial No.</span>
                      <span className="font-mono text-slate-800">
                        {row.serialNumber || '—'}
                      </span>
                    </div>
                    <div>
                      <span className="text-slate-400 block text-[11px]">Depth</span>
                      <span className="font-mono text-slate-800">
                        {row.depthDisplay}
                      </span>
                    </div>
                    <div>
                      <span className="text-slate-400 block text-[11px] inline-flex items-center gap-1">
                        <Calendar className="w-3 h-3" aria-hidden="true" />
                        Installed
                      </span>
                      <span className="font-mono text-slate-700 block">
                        {row.installDateDisplay}
                      </span>
                    </div>
                    <div>
                      <span className="text-slate-400 block text-[11px] inline-flex items-center gap-1">
                        <Activity className="w-3 h-3" aria-hidden="true" />
                        Last Reading
                      </span>
                      <span
                        className={`block truncate ${
                          row.readingCount > 0
                            ? 'font-medium text-slate-900'
                            : 'text-slate-400'
                        }`}
                      >
                        {row.lastReadingValue}
                      </span>
                    </div>
                  </div>

                  {row.nodeSummary && (
                    <div className="text-[11px] font-mono text-slate-600 flex items-center gap-1 pt-0.5">
                      <Radio className="w-3 h-3 text-slate-400" aria-hidden="true" />
                      <span>Node: {row.nodeSummary}</span>
                    </div>
                  )}
                </button>
              );
            })}
          </div>
        </>
      )}
    </div>
  );
};
