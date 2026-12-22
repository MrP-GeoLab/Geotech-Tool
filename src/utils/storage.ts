import { AppDatabase, Borehole, Project, ReadingSession } from '../types/extensometer';
import { ExportResult, saveOrShareFile } from './fileExport';

const STORAGE_KEY = 'magex_readings_db_v1';

function normalizeReading(r: ReadingSession): ReadingSession {
  return {
    ...r,
    casingDepth: r.casingDepth ?? null,
    datum: r.datum ?? null,
    magnets: Array.isArray(r.magnets) ? r.magnets : [],
    casingAdjustment:
      r.casingAdjustment && r.casingAdjustment.type !== 'none'
        ? r.casingAdjustment
        : undefined,
  };
}

function normalizeProjects(projects: Project[]): Project[] {
  return projects.map((p) => ({
    ...p,
    shiftReports: Array.isArray(p.shiftReports) ? p.shiftReports : [],
    tellTaleCrackMeters: Array.isArray(p.tellTaleCrackMeters)
      ? p.tellTaleCrackMeters
      : [],
    levellingData: p.levellingData
      ? {
          ...p.levellingData,
          points: Array.isArray(p.levellingData.points)
            ? p.levellingData.points
            : [],
          surveys: Array.isArray(p.levellingData.surveys)
            ? p.levellingData.surveys
            : [],
          referenceLines: Array.isArray(p.levellingData.referenceLines)
            ? p.levellingData.referenceLines
            : [],
        }
      : undefined,
    survey3dData: p.survey3dData
      ? {
          ...p.survey3dData,
          setups: Array.isArray(p.survey3dData.setups) ? p.survey3dData.setups : [],
          points: Array.isArray(p.survey3dData.points) ? p.survey3dData.points : [],
          surveys: Array.isArray(p.survey3dData.surveys) ? p.survey3dData.surveys : [],
          sketches: Array.isArray(p.survey3dData.sketches) ? p.survey3dData.sketches : [],
          structureLines: Array.isArray(p.survey3dData.structureLines)
            ? p.survey3dData.structureLines
            : [],
        }
      : undefined,
    dcpTests: Array.isArray(p.dcpTests) ? p.dcpTests : [],
    inclinometers: Array.isArray(p.inclinometers) ? p.inclinometers : [],
    strainGauges: Array.isArray(p.strainGauges) ? p.strainGauges : [],
    tunnelData: p.tunnelData
      ? {
          ...p.tunnelData,
          tunnels: Array.isArray(p.tunnelData.tunnels) ? p.tunnelData.tunnels : [],
          sections: Array.isArray(p.tunnelData.sections) ? p.tunnelData.sections : [],
          instruments: Array.isArray(p.tunnelData.instruments)
            ? p.tunnelData.instruments
            : [],
          epochs: Array.isArray(p.tunnelData.epochs) ? p.tunnelData.epochs : [],
          alerts: Array.isArray(p.tunnelData.alerts) ? p.tunnelData.alerts : [],
        }
      : undefined,
    boreholes: (p.boreholes || []).map((bh) => ({
      ...bh,
      readings: (bh.readings || []).map(normalizeReading),
      installation: bh.installation
        ? {
            ...bh.installation,
            planningMode:
              (bh.installation.planningMode as string) === 'spacings'
                ? 'between_points'
                : bh.installation.planningMode || 'depths',
            coordinateMode: bh.installation.coordinateMode || 'en',
            easting: bh.installation.easting ?? '',
            northing: bh.installation.northing ?? '',
            latitude: bh.installation.latitude ?? '',
            longitude: bh.installation.longitude ?? '',
            magnets: Array.isArray(bh.installation.magnets)
              ? bh.installation.magnets
              : [],
            strata: Array.isArray(bh.installation.strata)
              ? bh.installation.strata
              : [],
            photos: Array.isArray(bh.installation.photos)
              ? bh.installation.photos
              : [],
            siteDiary: Array.isArray(bh.installation.siteDiary)
              ? bh.installation.siteDiary
              : [],
          }
        : undefined,
      vwpInstallation: bh.vwpInstallation
        ? {
            ...bh.vwpInstallation,
            coordinateMode: bh.vwpInstallation.coordinateMode || 'en',
            easting: bh.vwpInstallation.easting ?? '',
            northing: bh.vwpInstallation.northing ?? '',
            latitude: bh.vwpInstallation.latitude ?? '',
            longitude: bh.vwpInstallation.longitude ?? '',
            sensors: Array.isArray(bh.vwpInstallation.sensors)
              ? bh.vwpInstallation.sensors
              : [],
            strata: Array.isArray(bh.vwpInstallation.strata)
              ? bh.vwpInstallation.strata
              : [],
            photos: Array.isArray(bh.vwpInstallation.photos)
              ? bh.vwpInstallation.photos
              : [],
            siteDiary: Array.isArray(bh.vwpInstallation.siteDiary)
              ? bh.vwpInstallation.siteDiary
              : [],
          }
        : undefined,
      ipxInstallation: bh.ipxInstallation
        ? {
            ...bh.ipxInstallation,
            magnets: Array.isArray(bh.ipxInstallation.magnets)
              ? bh.ipxInstallation.magnets
              : [],
          }
        : undefined,
    })),
  }));
}

export function createStarterVwpBoreholes(): Borehole[] {
  return [
    {
      id: 'bh-pz-01',
      name: 'BH-PZ-01',
      location: 'North Wall Dewatering Cut · Ch 0+155',
      notes: 'Single-tip vibrating wire piezometer (Geokon 4500S) in London Clay',
      createdAt: '2026-11-06T09:00:00.000Z',
      readings: [],
      vwpInstallation: {
        installationDate: '2026-11-06T10:30',
        boreholeDepth: 16.0,
        groundLevelMaod: 48.25,
        tocAboveGl: 0.25,
        casingBottomDepth: null,
        coordinateMode: 'en',
        easting: '532418.42',
        northing: '181905.17',
        latitude: '',
        longitude: '',
        what3words: 'drill.strata.water',
        notes: 'Direct grouted-in VWP installation using 25 mm tremie pipe.',
        sensors: [
          {
            id: 'vwp-01-s1',
            label: 'VWP-01 (Main Clay)',
            tipDepthBgl: 14.5,
            sandFromDepth: 14.0,
            sandToDepth: 15.0,
            calibration: {
              serialNumber: '2418932',
              model: 'Geokon 4500S-350kPa',
              linearFactorKpa: -0.103095,
              linearFactorMh2o: -0.0105128033,
              calibrationZeroDigits: 8912.4,
              calibrationTempC: 21.5,
              certificateFileName: 'Cal_Cert_2418932.pdf',
            },
            airBaseReading: {
              hz: 2985.36,
              digits: 8912.37,
              timestamp: '2026-11-06T08:45',
              temperatureC: 11.2,
              notes: 'Free-air zero check prior to lowering',
            },
            bucketBaseReading: {
              hz: 2977.42,
              digits: 8865.03,
              timestamp: '2026-11-06T09:20',
              temperatureC: 10.8,
              notes: '24h de-aired water bucket saturation reading',
            },
            installedReading: {
              hz: 2853.56,
              digits: 8142.8,
              timestamp: '2026-11-06T14:15',
              temperatureC: 12.1,
              notes: 'Post-grout baseline connected to wireless node',
            },
            referenceBaseMode: 'bucket',
            nodeSerialNumber: 'LT-NODE-0419',
            nodeChannelNumber: 'CH1',
            gatewaySerialNumber: 'GW-RACK-0082',
            notes: 'Sensor verified stable prior to headworks cover installation',
          },
        ],
        strata: [
          {
            id: 'vwp1-st1',
            fromDepth: 0,
            toDepth: 2.8,
            description: 'Made Ground',
            color: '#D6C7B2',
          },
          {
            id: 'vwp1-st2',
            fromDepth: 2.8,
            toDepth: 6.5,
            description: 'River Terrace Gravel',
            color: '#E8D6A4',
          },
          {
            id: 'vwp1-st3',
            fromDepth: 6.5,
            toDepth: 16.0,
            description: 'Stiff Blue-Grey Clay',
            color: '#B5A68E',
          },
        ],
        photos: [],
        groutMix: {
          boreholeDiameterMm: 100,
          casingOuterDiameterMm: 25,
          wastagePercent: 15,
          cementBagWeightKg: 25,
          bentoniteBagWeightKg: 25,
          waterRatio: 2.5,
          cementRatio: 1,
          bentoniteRatio: 0.2,
          cementBagsPerMix: 1,
          inputMode: 'ratio',
          batchWaterL: 62.5,
          batchCementKg: 25,
          batchBentoniteKg: 5,
        },
        siteDiary: [
          {
            id: 'vwp1-sd1',
            timestamp: '2026-11-06T09:15',
            author: 'M. Kowalski',
            stage: 'VWP Filter Sand & Placement',
            mixesCount: 0,
            notes: 'Placed 1 m silica filter sand pocket (14.0-15.0 m); VWP-01 tip at 14.5 mBGL.',
          },
          {
            id: 'vwp1-sd2',
            timestamp: '2026-11-06T11:30',
            author: 'M. Kowalski',
            stage: 'Tremie Grouting',
            mixesCount: 2,
            notes: 'Tremie grouted to collar with cement-bentonite slurry, full return observed.',
          },
        ],
        updatedAt: '2026-11-06T14:20:00.000Z',
      },
    },
    {
      id: 'bh-pz-02',
      name: 'BH-PZ-02',
      location: 'South Cofferdam Toe · Ch 0+290',
      notes: 'Dual-level nested VWP borehole (Upper Clay + Lower Aquifer)',
      createdAt: '2026-11-08T08:15:00.000Z',
      readings: [],
      vwpInstallation: {
        installationDate: '2026-11-08T11:00',
        boreholeDepth: 22.0,
        groundLevelMaod: 46.8,
        tocAboveGl: 0.15,
        casingBottomDepth: null,
        coordinateMode: 'both',
        easting: '532490.10',
        northing: '181742.65',
        latitude: '51.519420',
        longitude: '-0.092814',
        what3words: 'gauge.depth.sensor',
        notes: 'Two VWP sensors grouted inside single borehole.',
        sensors: [
          {
            id: 'vwp-02-s1',
            label: 'VWP-01 (Upper Clay)',
            tipDepthBgl: 9.0,
            sandFromDepth: 8.5,
            sandToDepth: 9.5,
            calibration: {
              serialNumber: 'VW-88412',
              model: 'RST VW2100-0.35MPa',
              linearFactorKpa: -0.08942,
              linearFactorMh2o: -0.0091183362,
              calibrationZeroDigits: 9240.1,
              calibrationTempC: 20.0,
              certificateFileName: 'RST_Cal_VW88412.pdf',
            },
            airBaseReading: {
              hz: 3039.75,
              digits: 9240.08,
              timestamp: '2026-11-08T08:40',
              temperatureC: 10.5,
            },
            bucketBaseReading: {
              hz: 3032.15,
              digits: 9193.93,
              timestamp: '2026-11-08T09:10',
              temperatureC: 10.1,
            },
            installedReading: {
              hz: 2941.2,
              digits: 8650.66,
              timestamp: '2026-11-08T15:00',
              temperatureC: 11.4,
            },
            referenceBaseMode: 'bucket',
            nodeSerialNumber: 'LT-NODE-0501',
            nodeChannelNumber: 'CH1',
            gatewaySerialNumber: 'GW-RACK-0082',
          },
          {
            id: 'vwp-02-s2',
            label: 'VWP-02 (Lower Aquifer)',
            tipDepthBgl: 19.5,
            sandFromDepth: 19.0,
            sandToDepth: 20.0,
            calibration: {
              serialNumber: 'VW-88419',
              model: 'RST VW2100-0.70MPa',
              linearFactorKpa: -0.1425,
              linearFactorMh2o: -0.01453101,
              calibrationZeroDigits: 9105.0,
              calibrationTempC: 20.0,
              certificateFileName: 'RST_Cal_VW88419.pdf',
            },
            airBaseReading: {
              hz: 3017.45,
              digits: 9105.0,
              timestamp: '2026-11-08T08:42',
              temperatureC: 10.5,
            },
            bucketBaseReading: {
              hz: 3011.05,
              digits: 9066.42,
              timestamp: '2026-11-08T09:12',
              temperatureC: 10.1,
            },
            installedReading: {
              hz: 2825.8,
              digits: 7985.15,
              timestamp: '2026-11-08T15:05',
              temperatureC: 12.6,
            },
            referenceBaseMode: 'bucket',
            nodeSerialNumber: 'LT-NODE-0502',
            nodeChannelNumber: 'CH2',
            gatewaySerialNumber: 'GW-RACK-0082',
          },
        ],
        strata: [
          {
            id: 'vwp2-st1',
            fromDepth: 0,
            toDepth: 4.5,
            description: 'Alluvium & Silty Sand',
            color: '#C5CED4',
          },
          {
            id: 'vwp2-st2',
            fromDepth: 4.5,
            toDepth: 15.5,
            description: 'Firm to Stiff Clay',
            color: '#B5A68E',
          },
          {
            id: 'vwp2-st3',
            fromDepth: 15.5,
            toDepth: 22.0,
            description: 'Dense Lambeth Sand',
            color: '#E8D6A4',
          },
        ],
        photos: [],
        groutMix: {
          boreholeDiameterMm: 110,
          casingOuterDiameterMm: 25,
          wastagePercent: 15,
          cementBagWeightKg: 25,
          bentoniteBagWeightKg: 25,
          waterRatio: 2.5,
          cementRatio: 1,
          bentoniteRatio: 0.2,
          cementBagsPerMix: 1,
          inputMode: 'ratio',
          batchWaterL: 62.5,
          batchCementKg: 25,
          batchBentoniteKg: 5,
        },
        siteDiary: [
          {
            id: 'vwp2-sd1',
            timestamp: '2026-11-08T12:10',
            author: 'A. Novak',
            stage: 'Tremie Grouting',
            mixesCount: 3,
            notes: 'Bentonite-cement seal placed across both nested levels without cable snag.',
          },
        ],
        updatedAt: '2026-11-08T15:10:00.000Z',
      },
    },
  ];
}

export function createStarterDatabase(): AppDatabase {
  const projId = 'proj-metro-north';
  const bh1Id = 'bh-ex-01';
  const bh2Id = 'bh-ex-02';

  const starterProject: Project = {
    id: projId,
    name: 'North Shaft Excavation',
    client: 'Metro Civil Infrastructure',
    unit: 'm',
    createdAt: '2026-11-01T08:00:00.000Z',
    boreholes: [
      {
        id: bh1Id,
        name: 'BH-EX-01',
        location: 'North Retaining Wall · Ch 0+140',
        notes: '30 m PVC grouted magnetic extensometer casing',
        createdAt: '2026-11-01T08:30:00.000Z',
        readings: [
          {
            id: 'r-ex01-1',
            timestamp: '2026-11-03T08:30',
            operator: 'M. Kowalski',
            notes: 'Baseline survey prior to stage 1 excavation',
            inputMethod: 'manual',
            casingDepth: 1.240,
            datum: 24.650,
            magnets: [
              { id: 'm1-1', label: 'M01', value: 4.520 },
              { id: 'm1-2', label: 'M02', value: 9.815 },
              { id: 'm1-3', label: 'M03', value: 15.110 },
            ],
          },
          {
            id: 'r-ex01-2',
            timestamp: '2026-11-10T09:15',
            operator: 'M. Kowalski',
            notes: 'Post excavation lift 2 (-4.0 m)',
            inputMethod: 'manual',
            casingDepth: 1.242,
            datum: 24.650,
            magnets: [
              { id: 'm2-1', label: 'M01', value: 4.526 },
              { id: 'm2-2', label: 'M02', value: 9.819 },
              { id: 'm2-3', label: 'M03', value: 15.112 },
            ],
          },
          {
            id: 'r-ex01-3',
            timestamp: '2026-11-17T08:45',
            operator: 'A. Novak',
            notes: 'Weekly monitoring · prop pre-load installed',
            inputMethod: 'voice',
            casingDepth: 1.243,
            datum: 24.651,
            magnets: [
              { id: 'm3-1', label: 'M01', value: 4.529 },
              { id: 'm3-2', label: 'M02', value: 9.821 },
              { id: 'm3-3', label: 'M03', value: 15.111 },
            ],
          },
        ],
      },
      {
        id: bh2Id,
        name: 'BH-EX-02',
        location: 'East Crown Settlement · Ch 0+210',
        notes: 'Casing depth optional on collar-less flush head',
        createdAt: '2026-11-04T10:00:00.000Z',
        readings: [
          {
            id: 'r-ex02-1',
            timestamp: '2026-11-05T10:20',
            operator: 'A. Novak',
            notes: 'Initial baseline',
            inputMethod: 'manual',
            casingDepth: null,
            datum: 18.420,
            magnets: [
              { id: 'm4-1', label: 'M01', value: 3.180 },
              { id: 'm4-2', label: 'M02', value: 7.450 },
              { id: 'm4-3', label: 'M03', value: 12.900 },
            ],
          },
        ],
      },
      ...createStarterVwpBoreholes(),
    ],
  };

  return {
    version: 1,
    projects: [starterProject],
    activeProjectId: projId,
    activeBoreholeId: bh1Id,
  };
}

export function loadDatabase(): AppDatabase {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) {
      const initial = createStarterDatabase();
      saveDatabase(initial);
      return initial;
    }
    const parsed = JSON.parse(raw) as AppDatabase;
    if (!parsed || !Array.isArray(parsed.projects)) {
      return createStarterDatabase();
    }
    return {
      ...parsed,
      projects: normalizeProjects(parsed.projects),
    };
  } catch {
    return createStarterDatabase();
  }
}

export function saveDatabase(db: AppDatabase): boolean {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(db));
    return true;
  } catch {
    return false;
  }
}

export function createEmptyDatabase(): AppDatabase {
  return {
    version: 1,
    projects: [],
    activeProjectId: null,
    activeBoreholeId: null,
  };
}

export async function exportDatabaseToJson(
  projects: Project[],
  filenamePrefix = 'magex-tool-backup'
): Promise<ExportResult> {
  const payload: AppDatabase = {
    version: 1,
    exportedAt: new Date().toISOString(),
    projects,
    activeProjectId: projects[0]?.id ?? null,
    activeBoreholeId: projects[0]?.boreholes[0]?.id ?? null,
  };

  const dateTag = new Date().toISOString().slice(0, 10);
  return saveOrShareFile(
    JSON.stringify(payload, null, 2),
    `${filenamePrefix}-${dateTag}.json`,
    'application/json',
    { category: 'backup' }
  );
}

export function validateBackupJson(text: string): AppDatabase | null {
  try {
    const parsed = JSON.parse(text);
    if (!parsed || !Array.isArray(parsed.projects)) {
      return null;
    }
    const validProjects: Project[] = parsed.projects.filter(
      (p: unknown): p is Project =>
        typeof p === 'object' &&
        p !== null &&
        typeof (p as Project).id === 'string' &&
        typeof (p as Project).name === 'string' &&
        Array.isArray((p as Project).boreholes)
    );
    if (validProjects.length === 0 && parsed.projects.length > 0) {
      return null;
    }
    const normalized = normalizeProjects(validProjects);
    return {
      version: typeof parsed.version === 'number' ? parsed.version : 1,
      exportedAt: parsed.exportedAt,
      projects: normalized,
      activeProjectId: parsed.activeProjectId ?? normalized[0]?.id ?? null,
      activeBoreholeId:
        parsed.activeBoreholeId ?? normalized[0]?.boreholes[0]?.id ?? null,
    };
  } catch {
    return null;
  }
}

export function mergeDatabases(
  current: AppDatabase,
  incoming: AppDatabase
): AppDatabase {
  const projectMap = new Map<string, Project>();

  for (const p of current.projects) {
    projectMap.set(p.id, structuredClone(p));
  }

  for (const incProj of incoming.projects) {
    const existingProj =
      projectMap.get(incProj.id) ||
      Array.from(projectMap.values()).find(
        (p) => p.name.trim().toLowerCase() === incProj.name.trim().toLowerCase()
      );

    if (!existingProj) {
      projectMap.set(incProj.id, structuredClone(incProj));
      continue;
    }

    const boreholeMap = new Map<string, Borehole>();
    for (const bh of existingProj.boreholes) {
      boreholeMap.set(bh.id, bh);
    }

    for (const incBh of incProj.boreholes) {
      const existingBh =
        boreholeMap.get(incBh.id) ||
        Array.from(boreholeMap.values()).find(
          (b) => b.name.trim().toLowerCase() === incBh.name.trim().toLowerCase()
        );

      if (!existingBh) {
        existingProj.boreholes.push(structuredClone(incBh));
      } else {
        if (!existingBh.installation && incBh.installation) {
          existingBh.installation = structuredClone(incBh.installation);
        }
        if (!existingBh.vwpInstallation && incBh.vwpInstallation) {
          existingBh.vwpInstallation = structuredClone(incBh.vwpInstallation);
        }
        if (!existingBh.ipxInstallation && incBh.ipxInstallation) {
          existingBh.ipxInstallation = structuredClone(incBh.ipxInstallation);
        }
        const readingIds = new Set(existingBh.readings.map((r) => r.id));
        for (const incReading of incBh.readings) {
          if (!readingIds.has(incReading.id)) {
            existingBh.readings.push(normalizeReading(structuredClone(incReading)));
          }
        }
      }
    }

    if (Array.isArray(incProj.shiftReports) && incProj.shiftReports.length > 0) {
      const existingShifts = existingProj.shiftReports ?? [];
      const shiftIds = new Set(existingShifts.map((s) => s.id));
      for (const incShift of incProj.shiftReports) {
        if (!shiftIds.has(incShift.id)) {
          existingShifts.push(structuredClone(incShift));
        }
      }
      existingProj.shiftReports = existingShifts;
    }

    if (
      Array.isArray(incProj.tellTaleCrackMeters) &&
      incProj.tellTaleCrackMeters.length > 0
    ) {
      const existingGauges = existingProj.tellTaleCrackMeters ?? [];
      const gaugeIds = new Set(existingGauges.map((g) => g.id));
      for (const incGauge of incProj.tellTaleCrackMeters) {
        const match =
          existingGauges.find((g) => g.id === incGauge.id) ||
          existingGauges.find(
            (g) =>
              g.refNo.trim().toLowerCase() === incGauge.refNo.trim().toLowerCase()
          );
        if (!match && !gaugeIds.has(incGauge.id)) {
          existingGauges.push(structuredClone(incGauge));
        } else if (match) {
          const rIds = new Set(match.readings.map((r) => r.id));
          for (const incR of incGauge.readings) {
            if (!rIds.has(incR.id)) {
              match.readings.push(structuredClone(incR));
            }
          }
        }
      }
      existingProj.tellTaleCrackMeters = existingGauges;
    }

    if (incProj.levellingData) {
      if (!existingProj.levellingData) {
        existingProj.levellingData = structuredClone(incProj.levellingData);
      } else {
        const curLev = existingProj.levellingData;
        const incLev = incProj.levellingData;
        const existingPtIds = new Set(
          curLev.points.map((pt) => pt.pointId.trim().toLowerCase())
        );
        for (const incPt of incLev.points) {
          if (!existingPtIds.has(incPt.pointId.trim().toLowerCase())) {
            curLev.points.push(structuredClone(incPt));
            existingPtIds.add(incPt.pointId.trim().toLowerCase());
          }
        }
        const existingSurveyIds = new Set(curLev.surveys.map((s) => s.id));
        for (const incSurvey of incLev.surveys) {
          if (!existingSurveyIds.has(incSurvey.id)) {
            curLev.surveys.push(structuredClone(incSurvey));
          }
        }
        if (!curLev.backgroundMap && incLev.backgroundMap) {
          curLev.backgroundMap = structuredClone(incLev.backgroundMap);
        }
        if (Array.isArray(incLev.referenceLines)) {
          const curLines = curLev.referenceLines ?? [];
          const existingLineIds = new Set(curLines.map((l) => l.id));
          for (const incLine of incLev.referenceLines) {
            if (!existingLineIds.has(incLine.id)) {
              curLines.push(structuredClone(incLine));
            }
          }
          curLev.referenceLines = curLines;
        }
      }
    }

    if (incProj.survey3dData) {
      if (!existingProj.survey3dData) {
        existingProj.survey3dData = structuredClone(incProj.survey3dData);
      } else {
        const cur3d = existingProj.survey3dData;
        const inc3d = incProj.survey3dData;
        const existingSetupIds = new Set(cur3d.setups.map((s) => s.id));
        for (const st of inc3d.setups) {
          if (!existingSetupIds.has(st.id)) {
            cur3d.setups.push(structuredClone(st));
            existingSetupIds.add(st.id);
          }
        }
        const existingPtIds = new Set(
          cur3d.points.map((pt) => pt.pointId.trim().toLowerCase())
        );
        for (const pt of inc3d.points) {
          if (!existingPtIds.has(pt.pointId.trim().toLowerCase())) {
            cur3d.points.push(structuredClone(pt));
            existingPtIds.add(pt.pointId.trim().toLowerCase());
          }
        }
        const existingEpIds = new Set(cur3d.surveys.map((s) => s.id));
        for (const ep of inc3d.surveys) {
          if (!existingEpIds.has(ep.id)) {
            cur3d.surveys.push(structuredClone(ep));
          }
        }
        const existingSkIds = new Set(cur3d.sketches.map((sk) => sk.id));
        for (const sk of inc3d.sketches) {
          if (!existingSkIds.has(sk.id)) {
            cur3d.sketches.push(structuredClone(sk));
          }
        }
        if (Array.isArray(inc3d.structureLines)) {
          const curLines = cur3d.structureLines ?? [];
          const existingLineIds = new Set(curLines.map((l) => l.id));
          for (const line of inc3d.structureLines) {
            if (!existingLineIds.has(line.id)) {
              curLines.push(structuredClone(line));
            }
          }
          cur3d.structureLines = curLines;
        }
      }
    }

    if (Array.isArray(incProj.dcpTests) && incProj.dcpTests.length > 0) {
      const curDcp = existingProj.dcpTests ?? [];
      const existingIds = new Set(curDcp.map((d) => d.id));
      for (const incTest of incProj.dcpTests) {
        if (!existingIds.has(incTest.id)) {
          curDcp.push(structuredClone(incTest));
          existingIds.add(incTest.id);
        }
      }
      existingProj.dcpTests = curDcp;
    }

    if (incProj.tunnelData) {
      if (!existingProj.tunnelData) {
        existingProj.tunnelData = structuredClone(incProj.tunnelData);
      } else {
        const curTun = existingProj.tunnelData;
        const incTun = incProj.tunnelData;
        const tIds = new Set(curTun.tunnels.map((t) => t.id));
        for (const t of incTun.tunnels) {
          if (!tIds.has(t.id)) {
            curTun.tunnels.push(structuredClone(t));
            tIds.add(t.id);
          }
        }
        const sIds = new Set(curTun.sections.map((s) => s.id));
        for (const s of incTun.sections) {
          if (!sIds.has(s.id)) {
            curTun.sections.push(structuredClone(s));
            sIds.add(s.id);
          }
        }
        const iKeys = new Set(
          curTun.instruments.map((i) => i.pointId.trim().toLowerCase())
        );
        for (const inst of incTun.instruments) {
          if (!iKeys.has(inst.pointId.trim().toLowerCase())) {
            curTun.instruments.push(structuredClone(inst));
            iKeys.add(inst.pointId.trim().toLowerCase());
          }
        }
        const eIds = new Set(curTun.epochs.map((e) => e.id));
        for (const ep of incTun.epochs) {
          if (!eIds.has(ep.id)) {
            curTun.epochs.push(structuredClone(ep));
            eIds.add(ep.id);
          }
        }
      }
    }

    if (Array.isArray(incProj.inclinometers) && incProj.inclinometers.length > 0) {
      const curIncs = existingProj.inclinometers ?? [];
      for (const incBh of incProj.inclinometers) {
        const match =
          curIncs.find((b) => b.id === incBh.id) ||
          curIncs.find(
            (b) => b.name.trim().toLowerCase() === incBh.name.trim().toLowerCase()
          );
        if (!match) {
          curIncs.push(structuredClone(incBh));
        } else {
          const sIds = new Set(match.manualSurveys.map((s) => s.id));
          for (const s of incBh.manualSurveys) {
            if (!sIds.has(s.id)) {
              match.manualSurveys.push(structuredClone(s));
            }
          }
          const eIds = new Set((match.ipiConfig?.epochs ?? []).map((e) => e.id));
          for (const ep of incBh.ipiConfig?.epochs ?? []) {
            if (!eIds.has(ep.id)) {
              match.ipiConfig.epochs.push(structuredClone(ep));
            }
          }
        }
      }
      existingProj.inclinometers = curIncs;
    }

    if (Array.isArray(incProj.strainGauges) && incProj.strainGauges.length > 0) {
      const curSgs = existingProj.strainGauges ?? [];
      for (const incSg of incProj.strainGauges) {
        const match =
          curSgs.find((g) => g.id === incSg.id) ||
          curSgs.find(
            (g) => g.gaugeId.trim().toLowerCase() === incSg.gaugeId.trim().toLowerCase()
          );
        if (!match) {
          curSgs.push(structuredClone(incSg));
        } else {
          const rIds = new Set(match.readings.map((r) => r.id));
          for (const r of incSg.readings) {
            if (!rIds.has(r.id)) match.readings.push(structuredClone(r));
          }
          const pIds = new Set(match.photos.map((p) => p.id));
          for (const p of incSg.photos) {
            if (!pIds.has(p.id)) match.photos.push(structuredClone(p));
          }
          const dIds = new Set(match.drawings.map((d) => d.id));
          for (const d of incSg.drawings) {
            if (!dIds.has(d.id)) match.drawings.push(structuredClone(d));
          }
        }
      }
      existingProj.strainGauges = curSgs;
    }
  }

  const mergedProjects = Array.from(projectMap.values());
  return {
    version: 1,
    projects: mergedProjects,
    activeProjectId: current.activeProjectId ?? mergedProjects[0]?.id ?? null,
    activeBoreholeId:
      current.activeBoreholeId ?? mergedProjects[0]?.boreholes[0]?.id ?? null,
  };
}
