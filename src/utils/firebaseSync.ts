import { User } from 'firebase/auth';
import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  limit,
  query,
  serverTimestamp,
  setDoc,
  Timestamp,
  updateDoc,
  where,
} from 'firebase/firestore';
import {
  Borehole,
  DcpTestRecord,
  InclinometerBorehole,
  LevellingProjectData,
  Project,
  ProjectSurvey3dData,
  ShiftReport,
  StrainGaugeRecord,
  TellTaleCrackMeter,
  TunnelMonitoringProjectData,
} from '../types/extensometer';
import { db, handleFirestoreError, OperationType } from '../firebase';

export type ProjectModuleId =
  | 'boreholes'
  | 'shift_reports'
  | 'crack_meters'
  | 'levelling'
  | 'survey3d'
  | 'dcp'
  | 'tunnel'
  | 'inclinometers'
  | 'strain_gauges';

const ALL_MODULE_IDS: ProjectModuleId[] = [
  'boreholes',
  'shift_reports',
  'crack_meters',
  'levelling',
  'survey3d',
  'dcp',
  'tunnel',
  'inclinometers',
  'strain_gauges',
];

const MAX_CLOUD_PROJECTS_LIST = 50;
const SAFE_DOC_BYTE_BUDGET = 780_000; // Well below Firestore's 1,048,576 byte limit

export interface CloudProjectSummary {
  id: string;
  localProjectId: string;
  ownerId: string;
  name: string;
  client: string;
  unit: 'm' | 'ft';
  projectCreatedAt: string;
  boreholeCount: number;
  readingCount: number;
  moduleIds: ProjectModuleId[];
  omittedMediaCount: number;
  schemaVersion: number;
  updatedAtMs: number;
  updatedAtIso: string | null;
}

export interface BackupRunResult {
  projectsSynced: number;
  omittedMediaCount: number;
  syncedAtIso: string;
}

/**
 * Produces a deterministic Firestore-safe document ID matching ^[a-zA-Z0-9._-]+$ (1..128 chars).
 */
export function toSafeFirestoreId(rawId: string): string {
  const cleaned = rawId
    .trim()
    .replace(/[^a-zA-Z0-9._-]+/g, '_')
    .replace(/^_+|_+$/g, '');
  if (cleaned.length >= 1 && cleaned.length <= 120) {
    return cleaned;
  }
  let hash = 0;
  for (let i = 0; i < rawId.length; i += 1) {
    hash = (hash * 31 + rawId.charCodeAt(i)) >>> 0;
  }
  const prefix = cleaned.slice(0, 96) || 'proj';
  return `${prefix}_${hash.toString(36)}`;
}

interface SanitizeContext {
  stripDataUrls: boolean;
  omittedMediaCount: number;
}

function isInlineMediaDataUrl(value: string): boolean {
  return value.startsWith('data:image/') || value.startsWith('data:application/pdf');
}

function sanitizeValueForFirestore(
  value: unknown,
  ctx: SanitizeContext
): unknown {
  if (value === undefined) return undefined;
  if (value === null) return null;

  if (typeof value === 'number') {
    return Number.isFinite(value) ? value : null;
  }

  if (typeof value === 'boolean') {
    return value;
  }

  if (typeof value === 'string') {
    if (ctx.stripDataUrls && isInlineMediaDataUrl(value) && value.length > 2048) {
      ctx.omittedMediaCount += 1;
      return '';
    }
    return value;
  }

  if (Array.isArray(value)) {
    const out: unknown[] = [];
    for (const item of value) {
      const sanitized = sanitizeValueForFirestore(item, ctx);
      if (sanitized !== undefined) {
        out.push(sanitized);
      }
    }
    return out;
  }

  if (typeof value === 'object') {
    const out: Record<string, unknown> = {};
    for (const [key, entry] of Object.entries(value as Record<string, unknown>)) {
      if (entry === undefined) continue;
      const sanitized = sanitizeValueForFirestore(entry, ctx);
      if (sanitized !== undefined) {
        out[key] = sanitized;
      }
    }
    return out;
  }

  return undefined;
}

/**
 * Estimates Firestore document payload bytes natively without serializing for storage.
 */
function estimateFirestoreBytes(value: unknown): number {
  if (value === null || value === undefined) return 4;
  if (typeof value === 'boolean') return 4;
  if (typeof value === 'number') return 8;
  if (typeof value === 'string') return value.length * 2 + 8;
  if (Array.isArray(value)) {
    let total = 16;
    for (const item of value) {
      total += estimateFirestoreBytes(item);
    }
    return total;
  }
  if (typeof value === 'object') {
    let total = 24;
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      total += k.length + 8 + estimateFirestoreBytes(v);
    }
    return total;
  }
  return 8;
}

interface PreparedModulePayload {
  moduleId: ProjectModuleId;
  payload: Record<string, unknown>;
  itemCount: number;
  omittedMediaCount: number;
}

function buildModulePayloadWithBudget(
  moduleId: ProjectModuleId,
  rawPayload: Record<string, unknown>,
  itemCount: number
): PreparedModulePayload {
  const fullCtx: SanitizeContext = { stripDataUrls: false, omittedMediaCount: 0 };
  const fullPayload = sanitizeValueForFirestore(rawPayload, fullCtx) as Record<
    string,
    unknown
  >;

  if (estimateFirestoreBytes(fullPayload) <= SAFE_DOC_BYTE_BUDGET) {
    return {
      moduleId,
      payload: fullPayload,
      itemCount,
      omittedMediaCount: 0,
    };
  }

  // Strip oversized embedded base64 images/maps only when approaching Firestore's 1 MiB limit
  const leanCtx: SanitizeContext = { stripDataUrls: true, omittedMediaCount: 0 };
  const leanPayload = sanitizeValueForFirestore(rawPayload, leanCtx) as Record<
    string,
    unknown
  >;

  return {
    moduleId,
    payload: leanPayload,
    itemCount,
    omittedMediaCount: leanCtx.omittedMediaCount,
  };
}

function extractProjectModules(project: Project): PreparedModulePayload[] {
  const modules: PreparedModulePayload[] = [];

  if (Array.isArray(project.boreholes) && project.boreholes.length > 0) {
    modules.push(
      buildModulePayloadWithBudget(
        'boreholes',
        { items: project.boreholes },
        project.boreholes.length
      )
    );
  }

  if (Array.isArray(project.shiftReports) && project.shiftReports.length > 0) {
    modules.push(
      buildModulePayloadWithBudget(
        'shift_reports',
        { items: project.shiftReports },
        project.shiftReports.length
      )
    );
  }

  if (
    Array.isArray(project.tellTaleCrackMeters) &&
    project.tellTaleCrackMeters.length > 0
  ) {
    modules.push(
      buildModulePayloadWithBudget(
        'crack_meters',
        { items: project.tellTaleCrackMeters },
        project.tellTaleCrackMeters.length
      )
    );
  }

  if (project.levellingData) {
    const count =
      (project.levellingData.points?.length ?? 0) +
      (project.levellingData.surveys?.length ?? 0);
    modules.push(
      buildModulePayloadWithBudget(
        'levelling',
        { data: project.levellingData },
        count
      )
    );
  }

  if (project.survey3dData) {
    const count =
      (project.survey3dData.points?.length ?? 0) +
      (project.survey3dData.surveys?.length ?? 0);
    modules.push(
      buildModulePayloadWithBudget(
        'survey3d',
        { data: project.survey3dData },
        count
      )
    );
  }

  if (Array.isArray(project.dcpTests) && project.dcpTests.length > 0) {
    modules.push(
      buildModulePayloadWithBudget(
        'dcp',
        { items: project.dcpTests },
        project.dcpTests.length
      )
    );
  }

  if (project.tunnelData) {
    const count =
      (project.tunnelData.sections?.length ?? 0) +
      (project.tunnelData.instruments?.length ?? 0);
    modules.push(
      buildModulePayloadWithBudget('tunnel', { data: project.tunnelData }, count)
    );
  }

  if (Array.isArray(project.inclinometers) && project.inclinometers.length > 0) {
    modules.push(
      buildModulePayloadWithBudget(
        'inclinometers',
        { items: project.inclinometers },
        project.inclinometers.length
      )
    );
  }

  if (Array.isArray(project.strainGauges) && project.strainGauges.length > 0) {
    modules.push(
      buildModulePayloadWithBudget(
        'strain_gauges',
        { items: project.strainGauges },
        project.strainGauges.length
      )
    );
  }

  return modules;
}

export async function upsertUserProfile(
  user: User,
  autoBackupEnabled: boolean,
  markSynced = false
): Promise<{ autoBackupEnabled: boolean; lastSyncedAtIso: string | null }> {
  const path = `users/${user.uid}`;
  const userRef = doc(db, 'users', user.uid);
  const safeEmail = (user.email || 'user@example.com').slice(0, 320);
  const safeName = (user.displayName || '').slice(0, 120);

  let existingSnap;
  try {
    existingSnap = await getDoc(userRef);
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, path);
  }

  if (!existingSnap.exists()) {
    const createPayload: Record<string, unknown> = {
      uid: user.uid,
      email: safeEmail,
      displayName: safeName,
      autoBackupEnabled,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    };
    if (markSynced) {
      createPayload.lastSyncedAt = serverTimestamp();
    }
    try {
      await setDoc(userRef, createPayload);
    } catch (error) {
      handleFirestoreError(error, OperationType.CREATE, path);
    }
    return {
      autoBackupEnabled,
      lastSyncedAtIso: markSynced ? new Date().toISOString() : null,
    };
  }

  const existingData = existingSnap.data();
  const updatePayload: Record<string, unknown> = {
    email: safeEmail,
    displayName: safeName,
    autoBackupEnabled,
    updatedAt: serverTimestamp(),
  };
  if (markSynced) {
    updatePayload.lastSyncedAt = serverTimestamp();
  }
  try {
    await updateDoc(userRef, updatePayload);
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }

  const prevSynced = existingData?.lastSyncedAt as Timestamp | undefined;
  return {
    autoBackupEnabled,
    lastSyncedAtIso: markSynced
      ? new Date().toISOString()
      : prevSynced && typeof prevSynced.toDate === 'function'
        ? prevSynced.toDate().toISOString()
        : null,
  };
}

export async function fetchUserProfilePreferences(user: User): Promise<{
  autoBackupEnabled: boolean | null;
  lastSyncedAtIso: string | null;
}> {
  const path = `users/${user.uid}`;
  const userRef = doc(db, 'users', user.uid);
  try {
    const snap = await getDoc(userRef);
    if (!snap.exists()) {
      return { autoBackupEnabled: null, lastSyncedAtIso: null };
    }
    const data = snap.data();
    const ts = data?.lastSyncedAt as Timestamp | undefined;
    return {
      autoBackupEnabled:
        typeof data?.autoBackupEnabled === 'boolean'
          ? data.autoBackupEnabled
          : null,
      lastSyncedAtIso:
        ts && typeof ts.toDate === 'function' ? ts.toDate().toISOString() : null,
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, path);
  }
}

export async function backupSingleProjectToCloud(
  user: User,
  project: Project,
  autoBackupEnabled: boolean,
  skipUserUpsert = false
): Promise<{ cloudId: string; omittedMediaCount: number }> {
  if (!skipUserUpsert) {
    await upsertUserProfile(user, autoBackupEnabled, false);
  }

  const cloudId = toSafeFirestoreId(project.id);
  const projectPath = `users/${user.uid}/projects/${cloudId}`;
  const projectRef = doc(db, 'users', user.uid, 'projects', cloudId);

  const preparedModules = extractProjectModules(project);
  const moduleIds = preparedModules.map((m) => m.moduleId);
  const totalOmittedMedia = preparedModules.reduce(
    (sum, m) => sum + m.omittedMediaCount,
    0
  );
  const readingCount = project.boreholes.reduce(
    (sum, bh) => sum + (bh.readings?.length ?? 0),
    0
  );

  const commonProjectFields = {
    localProjectId: project.id.slice(0, 200),
    name: (project.name || 'Untitled Project').trim().slice(0, 200) || 'Untitled Project',
    client: (project.client || '').trim().slice(0, 200),
    unit: project.unit === 'ft' ? 'ft' : 'm',
    projectCreatedAt: (project.createdAt || new Date().toISOString()).slice(0, 64),
    boreholeCount: Math.min(5000, Math.max(0, project.boreholes.length)),
    readingCount: Math.min(100000, Math.max(0, readingCount)),
    moduleIds,
    omittedMediaCount: Math.min(10000, Math.max(0, totalOmittedMedia)),
    schemaVersion: 1,
  };

  let projectSnap;
  try {
    projectSnap = await getDoc(projectRef);
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, projectPath);
  }

  const prevModuleIds: ProjectModuleId[] = projectSnap.exists()
    ? ((projectSnap.data()?.moduleIds as ProjectModuleId[]) || [])
    : [];

  if (!projectSnap.exists()) {
    try {
      await setDoc(projectRef, {
        id: cloudId,
        ownerId: user.uid,
        ...commonProjectFields,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } catch (error) {
      handleFirestoreError(error, OperationType.CREATE, projectPath);
    }
  } else {
    try {
      await updateDoc(projectRef, {
        ...commonProjectFields,
        updatedAt: serverTimestamp(),
      });
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, projectPath);
    }
  }

  for (const mod of preparedModules) {
    const modPath = `${projectPath}/modules/${mod.moduleId}`;
    const modRef = doc(
      db,
      'users',
      user.uid,
      'projects',
      cloudId,
      'modules',
      mod.moduleId
    );
    const clampedCount = Math.min(50000, Math.max(0, mod.itemCount));
    const clampedOmitted = Math.min(10000, Math.max(0, mod.omittedMediaCount));

    let modSnap;
    try {
      modSnap = await getDoc(modRef);
    } catch (error) {
      handleFirestoreError(error, OperationType.GET, modPath);
    }

    if (!modSnap.exists()) {
      try {
        await setDoc(modRef, {
          moduleId: mod.moduleId,
          projectId: cloudId,
          ownerId: user.uid,
          payload: mod.payload,
          itemCount: clampedCount,
          omittedMediaCount: clampedOmitted,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      } catch (error) {
        handleFirestoreError(error, OperationType.CREATE, modPath);
      }
    } else {
      try {
        await updateDoc(modRef, {
          payload: mod.payload,
          itemCount: clampedCount,
          omittedMediaCount: clampedOmitted,
          updatedAt: serverTimestamp(),
        });
      } catch (error) {
        handleFirestoreError(error, OperationType.UPDATE, modPath);
      }
    }
  }

  // Clean up modules removed from this project since last sync
  const nextModuleSet = new Set<ProjectModuleId>(moduleIds);
  for (const oldModId of prevModuleIds) {
    if (!nextModuleSet.has(oldModId) && ALL_MODULE_IDS.includes(oldModId)) {
      const stalePath = `${projectPath}/modules/${oldModId}`;
      const staleRef = doc(
        db,
        'users',
        user.uid,
        'projects',
        cloudId,
        'modules',
        oldModId
      );
      try {
        await deleteDoc(staleRef);
      } catch (error) {
        handleFirestoreError(error, OperationType.DELETE, stalePath);
      }
    }
  }

  return { cloudId, omittedMediaCount: totalOmittedMedia };
}

export async function backupAllProjectsToCloud(
  user: User,
  projects: Project[],
  autoBackupEnabled: boolean
): Promise<BackupRunResult> {
  await upsertUserProfile(user, autoBackupEnabled, false);

  let totalOmittedMedia = 0;
  for (const project of projects) {
    const res = await backupSingleProjectToCloud(
      user,
      project,
      autoBackupEnabled,
      true
    );
    totalOmittedMedia += res.omittedMediaCount;
  }

  await upsertUserProfile(user, autoBackupEnabled, true);

  return {
    projectsSynced: projects.length,
    omittedMediaCount: totalOmittedMedia,
    syncedAtIso: new Date().toISOString(),
  };
}

export async function fetchCloudProjectsSummary(
  uid: string
): Promise<CloudProjectSummary[]> {
  const path = `users/${uid}/projects`;
  const q = query(
    collection(db, 'users', uid, 'projects'),
    where('ownerId', '==', uid),
    limit(MAX_CLOUD_PROJECTS_LIST)
  );

  let snap;
  try {
    snap = await getDocs(q);
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }

  const summaries: CloudProjectSummary[] = snap.docs.map((d) => {
    const data = d.data();
    const ts = data.updatedAt as Timestamp | undefined;
    const updatedDate =
      ts && typeof ts.toDate === 'function' ? ts.toDate() : null;
    return {
      id: d.id,
      localProjectId:
        typeof data.localProjectId === 'string' && data.localProjectId
          ? data.localProjectId
          : d.id,
      ownerId: String(data.ownerId || uid),
      name: String(data.name || 'Untitled Project'),
      client: String(data.client || ''),
      unit: data.unit === 'ft' ? 'ft' : 'm',
      projectCreatedAt: String(
        data.projectCreatedAt || new Date().toISOString()
      ),
      boreholeCount: Number(data.boreholeCount || 0),
      readingCount: Number(data.readingCount || 0),
      moduleIds: Array.isArray(data.moduleIds)
        ? (data.moduleIds as ProjectModuleId[])
        : [],
      omittedMediaCount: Number(data.omittedMediaCount || 0),
      schemaVersion: Number(data.schemaVersion || 1),
      updatedAtMs: updatedDate ? updatedDate.getTime() : 0,
      updatedAtIso: updatedDate ? updatedDate.toISOString() : null,
    };
  });

  summaries.sort((a, b) => b.updatedAtMs - a.updatedAtMs);
  return summaries;
}

export async function restoreProjectsFromCloud(
  uid: string,
  selectedCloudIds?: string[]
): Promise<Project[]> {
  const allSummaries = await fetchCloudProjectsSummary(uid);
  const targets =
    selectedCloudIds && selectedCloudIds.length > 0
      ? allSummaries.filter((s) => selectedCloudIds.includes(s.id))
      : allSummaries;

  const restored: Project[] = [];

  for (const summary of targets) {
    const modulesPath = `users/${uid}/projects/${summary.id}/modules`;
    const modQuery = query(
      collection(db, 'users', uid, 'projects', summary.id, 'modules'),
      where('ownerId', '==', uid),
      limit(15)
    );

    let modSnap;
    try {
      modSnap = await getDocs(modQuery);
    } catch (error) {
      handleFirestoreError(error, OperationType.LIST, modulesPath);
    }

    const project: Project = {
      id: summary.localProjectId || summary.id,
      name: summary.name,
      client: summary.client || undefined,
      unit: summary.unit,
      createdAt: summary.projectCreatedAt,
      boreholes: [],
      shiftReports: [],
      tellTaleCrackMeters: [],
      dcpTests: [],
      inclinometers: [],
      strainGauges: [],
    };

    for (const modDoc of modSnap.docs) {
      const modData = modDoc.data();
      const modId = modDoc.id as ProjectModuleId;
      const payload = (modData.payload || {}) as Record<string, unknown>;

      switch (modId) {
        case 'boreholes':
          if (Array.isArray(payload.items)) {
            project.boreholes = payload.items as Borehole[];
          }
          break;
        case 'shift_reports':
          if (Array.isArray(payload.items)) {
            project.shiftReports = payload.items as ShiftReport[];
          }
          break;
        case 'crack_meters':
          if (Array.isArray(payload.items)) {
            project.tellTaleCrackMeters = payload.items as TellTaleCrackMeter[];
          }
          break;
        case 'levelling':
          if (payload.data && typeof payload.data === 'object') {
            project.levellingData = payload.data as LevellingProjectData;
          }
          break;
        case 'survey3d':
          if (payload.data && typeof payload.data === 'object') {
            project.survey3dData = payload.data as ProjectSurvey3dData;
          }
          break;
        case 'dcp':
          if (Array.isArray(payload.items)) {
            project.dcpTests = payload.items as DcpTestRecord[];
          }
          break;
        case 'tunnel':
          if (payload.data && typeof payload.data === 'object') {
            project.tunnelData = payload.data as TunnelMonitoringProjectData;
          }
          break;
        case 'inclinometers':
          if (Array.isArray(payload.items)) {
            project.inclinometers = payload.items as InclinometerBorehole[];
          }
          break;
        case 'strain_gauges':
          if (Array.isArray(payload.items)) {
            project.strainGauges = payload.items as StrainGaugeRecord[];
          }
          break;
        default:
          break;
      }
    }

    restored.push(project);
  }

  return restored;
}

export async function deleteCloudProject(
  uid: string,
  cloudProjectId: string
): Promise<void> {
  const modulesPath = `users/${uid}/projects/${cloudProjectId}/modules`;
  const modQuery = query(
    collection(db, 'users', uid, 'projects', cloudProjectId, 'modules'),
    where('ownerId', '==', uid),
    limit(15)
  );

  let modSnap;
  try {
    modSnap = await getDocs(modQuery);
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, modulesPath);
  }

  for (const modDoc of modSnap.docs) {
    const modPath = `${modulesPath}/${modDoc.id}`;
    try {
      await deleteDoc(modDoc.ref);
    } catch (error) {
      handleFirestoreError(error, OperationType.DELETE, modPath);
    }
  }

  const projectPath = `users/${uid}/projects/${cloudProjectId}`;
  const projectRef = doc(db, 'users', uid, 'projects', cloudProjectId);
  try {
    await deleteDoc(projectRef);
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, projectPath);
  }
}
