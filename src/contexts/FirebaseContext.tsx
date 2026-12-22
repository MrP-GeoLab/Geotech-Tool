import {
  createContext,
  ReactNode,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import {
  onAuthStateChanged,
  signInWithPopup,
  signOut,
  User,
} from 'firebase/auth';
import { AppDatabase, Project } from '../types/extensometer';
import {
  auth,
  googleProvider,
  isOfflineNetworkError,
} from '../firebase';
import {
  backupAllProjectsToCloud,
  backupSingleProjectToCloud,
  CloudProjectSummary,
  deleteCloudProject,
  fetchCloudProjectsSummary,
  fetchUserProfilePreferences,
  restoreProjectsFromCloud,
  upsertUserProfile,
} from '../utils/firebaseSync';
import { isAndroidApp } from '../utils/androidUpdater';

const AUTO_BACKUP_STORAGE_KEY = 'geotool_firebase_auto_backup_v1';
const LAST_SYNC_STORAGE_KEY = 'geotool_firebase_last_sync_v1';
const AUTO_BACKUP_DEBOUNCE_MS = 5000;

export interface CloudSyncNotice {
  type: 'success' | 'info' | 'warning' | 'error';
  text: string;
}

export interface FirebaseSyncContextValue {
  user: User | null;
  authReady: boolean;
  isOnline: boolean;
  isBusy: boolean;
  busyAction: string | null;
  autoBackupEnabled: boolean;
  pendingOfflineSync: boolean;
  lastSyncedAtIso: string | null;
  cloudProjects: CloudProjectSummary[];
  notice: CloudSyncNotice | null;
  clearNotice: () => void;
  signInWithGoogle: () => Promise<void>;
  signOutFromCloud: () => Promise<void>;
  setAutoBackupEnabled: (enabled: boolean) => Promise<void>;
  refreshCloudProjects: () => Promise<void>;
  backupAllProjects: (projects: Project[]) => Promise<void>;
  backupProject: (project: Project) => Promise<void>;
  restoreFromCloud: (
    mode: 'merge' | 'replace',
    onApply: (incoming: AppDatabase, mode: 'merge' | 'replace') => void,
    selectedCloudId?: string
  ) => Promise<void>;
  deleteFromCloud: (cloudProjectId: string) => Promise<void>;
}

const FirebaseSyncContext = createContext<FirebaseSyncContextValue | null>(null);

function loadStoredAutoBackup(): boolean {
  try {
    return localStorage.getItem(AUTO_BACKUP_STORAGE_KEY) === 'true';
  } catch {
    return false;
  }
}

function saveStoredAutoBackup(enabled: boolean): void {
  try {
    localStorage.setItem(AUTO_BACKUP_STORAGE_KEY, enabled ? 'true' : 'false');
  } catch {
    // ignore storage errors
  }
}

function loadStoredLastSync(): string | null {
  try {
    return localStorage.getItem(LAST_SYNC_STORAGE_KEY);
  } catch {
    return null;
  }
}

function saveStoredLastSync(iso: string | null): void {
  try {
    if (iso) {
      localStorage.setItem(LAST_SYNC_STORAGE_KEY, iso);
    } else {
      localStorage.removeItem(LAST_SYNC_STORAGE_KEY);
    }
  } catch {
    // ignore storage errors
  }
}

function computeProjectsFingerprint(projects: Project[]): string {
  try {
    return JSON.stringify(projects);
  } catch {
    return String(Date.now());
  }
}

function formatFriendlySyncError(error: unknown): string {
  if (isOfflineNetworkError(error)) {
    return 'Device is offline. All changes remain saved locally and can sync once you reconnect.';
  }
  const errObj = error as { code?: string; message?: string } | null;
  const code = String(errObj?.code || '');
  if (code === 'auth/popup-closed-by-user' || code === 'auth/cancelled-popup-request') {
    return 'Google Sign-In was closed before completing.';
  }
  if (code === 'auth/popup-blocked') {
    return 'Sign-In popup was blocked. Allow popups for this app and try again.';
  }
  if (
    code === 'auth/unauthorized-domain' ||
    code === 'auth/operation-not-supported-in-this-environment'
  ) {
    return isAndroidApp()
      ? 'Google Sign-In popup is restricted in this Android WebView environment. You can still use offline JSON backups or sign in from Chrome/PWA.'
      : 'This domain is not authorized for Google Sign-In yet.';
  }
  const msg = String(errObj?.message || '');
  try {
    const parsed = JSON.parse(msg) as { error?: string };
    if (parsed?.error) {
      if (parsed.error.toLowerCase().includes('permission')) {
        return 'Permission denied by Firestore rules. Ensure your Google account email is verified and sign in again.';
      }
      return parsed.error;
    }
  } catch {
    // Not structured JSON
  }
  return msg || 'Cloud sync request failed. Your local data is unaffected.';
}

interface FirebaseProviderProps {
  projects: Project[];
  children: ReactNode;
}

export function FirebaseProvider({ projects, children }: FirebaseProviderProps) {
  const [user, setUser] = useState<User | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [isOnline, setIsOnline] = useState<boolean>(() =>
    typeof navigator !== 'undefined' ? navigator.onLine : true
  );
  const [isBusy, setIsBusy] = useState(false);
  const [busyAction, setBusyAction] = useState<string | null>(null);
  const [autoBackupEnabled, setAutoBackupState] = useState<boolean>(() =>
    loadStoredAutoBackup()
  );
  const [pendingOfflineSync, setPendingOfflineSync] = useState(false);
  const [lastSyncedAtIso, setLastSyncedAtIso] = useState<string | null>(() =>
    loadStoredLastSync()
  );
  const [cloudProjects, setCloudProjects] = useState<CloudProjectSummary[]>([]);
  const [notice, setNotice] = useState<CloudSyncNotice | null>(null);

  const projectsRef = useRef<Project[]>(projects);
  projectsRef.current = projects;

  const lastSyncedFingerprintRef = useRef<string | null>(null);
  const mountedInitializedRef = useRef(false);
  const debounceTimerRef = useRef<number | null>(null);

  // Track browser & Android WebView online/offline connectivity
  useEffect(() => {
    const handleOnline = () => setIsOnline(true);
    const handleOffline = () => setIsOnline(false);
    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);
    return () => {
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
    };
  }, []);

  // Auth listener — strictly non-blocking so offline app boots instantaneously
  useEffect(() => {
    const unsubscribe = onAuthStateChanged(auth, (nextUser) => {
      setUser(nextUser);
      setAuthReady(true);
      if (!nextUser) {
        setCloudProjects([]);
        setPendingOfflineSync(false);
      }
    });
    return () => unsubscribe();
  }, []);

  const refreshCloudProjects = useCallback(async () => {
    const currentUser = auth.currentUser;
    if (!currentUser) return;
    if (typeof navigator !== 'undefined' && navigator.onLine === false) {
      setNotice({
        type: 'info',
        text: 'Offline mode active — cloud project list will refresh once internet returns.',
      });
      return;
    }

    setIsBusy(true);
    setBusyAction('Loading cloud projects…');
    try {
      const [prefs, list] = await Promise.all([
        fetchUserProfilePreferences(currentUser),
        fetchCloudProjectsSummary(currentUser.uid),
      ]);
      setCloudProjects(list);
      if (prefs.lastSyncedAtIso) {
        setLastSyncedAtIso(prefs.lastSyncedAtIso);
        saveStoredLastSync(prefs.lastSyncedAtIso);
      }
      if (prefs.autoBackupEnabled !== null) {
        setAutoBackupState(prefs.autoBackupEnabled);
        saveStoredAutoBackup(prefs.autoBackupEnabled);
      }
    } catch (error) {
      setNotice({
        type: isOfflineNetworkError(error) ? 'info' : 'error',
        text: formatFriendlySyncError(error),
      });
    } finally {
      setIsBusy(false);
      setBusyAction(null);
    }
  }, []);

  // Load cloud summary whenever a signed-in user comes online
  useEffect(() => {
    if (!authReady || !user || !isOnline) return;
    void refreshCloudProjects();
  }, [authReady, user, isOnline, refreshCloudProjects]);

  const signInWithGoogle = useCallback(async () => {
    if (typeof navigator !== 'undefined' && navigator.onLine === false) {
      setNotice({
        type: 'info',
        text: 'You are currently offline. Connect to the internet to sign in for cloud backup — your local offline workspace continues working normally.',
      });
      return;
    }

    setIsBusy(true);
    setBusyAction('Signing in with Google…');
    setNotice(null);
    try {
      const result = await signInWithPopup(auth, googleProvider);
      if (result.user) {
        const profile = await upsertUserProfile(
          result.user,
          loadStoredAutoBackup(),
          false
        );
        if (profile.lastSyncedAtIso) {
          setLastSyncedAtIso(profile.lastSyncedAtIso);
          saveStoredLastSync(profile.lastSyncedAtIso);
        }
        const list = await fetchCloudProjectsSummary(result.user.uid);
        setCloudProjects(list);
        setNotice({
          type: 'success',
          text: `Signed in as ${result.user.email || result.user.displayName || 'Google user'}. Ready to back up or restore projects.`,
        });
      }
    } catch (error) {
      setNotice({
        type: isOfflineNetworkError(error) ? 'info' : 'error',
        text: formatFriendlySyncError(error),
      });
    } finally {
      setIsBusy(false);
      setBusyAction(null);
    }
  }, []);

  const signOutFromCloud = useCallback(async () => {
    setIsBusy(true);
    setBusyAction('Signing out…');
    try {
      await signOut(auth);
      setCloudProjects([]);
      setPendingOfflineSync(false);
      setNotice({
        type: 'info',
        text: 'Signed out of Firebase Cloud Sync. All local projects remain stored offline on this device.',
      });
    } catch (error) {
      setNotice({
        type: 'error',
        text: formatFriendlySyncError(error),
      });
    } finally {
      setIsBusy(false);
      setBusyAction(null);
    }
  }, []);

  const setAutoBackupEnabled = useCallback(async (enabled: boolean) => {
    setAutoBackupState(enabled);
    saveStoredAutoBackup(enabled);
    const currentUser = auth.currentUser;
    if (currentUser && (typeof navigator === 'undefined' || navigator.onLine)) {
      try {
        await upsertUserProfile(currentUser, enabled, false);
      } catch (error) {
        if (!isOfflineNetworkError(error)) {
          setNotice({
            type: 'warning',
            text: formatFriendlySyncError(error),
          });
        }
      }
    }
  }, []);

  const backupAllProjects = useCallback(
    async (projectsToSync: Project[]) => {
      const currentUser = auth.currentUser;
      if (!currentUser) {
        setNotice({
          type: 'warning',
          text: 'Sign in with Google first to back up projects to Firebase.',
        });
        return;
      }
      if (typeof navigator !== 'undefined' && navigator.onLine === false) {
        setPendingOfflineSync(true);
        setNotice({
          type: 'info',
          text: 'Device is offline. Projects are safe locally and queued to sync when you reconnect.',
        });
        return;
      }

      setIsBusy(true);
      setBusyAction(`Backing up ${projectsToSync.length} project(s)…`);
      setNotice(null);
      try {
        const res = await backupAllProjectsToCloud(
          currentUser,
          projectsToSync,
          autoBackupEnabled
        );
        lastSyncedFingerprintRef.current =
          computeProjectsFingerprint(projectsToSync);
        setPendingOfflineSync(false);
        setLastSyncedAtIso(res.syncedAtIso);
        saveStoredLastSync(res.syncedAtIso);
        const list = await fetchCloudProjectsSummary(currentUser.uid);
        setCloudProjects(list);
        setNotice({
          type: res.omittedMediaCount > 0 ? 'warning' : 'success',
          text:
            res.omittedMediaCount > 0
              ? `Backed up ${res.projectsSynced} project(s) to Firebase. ${res.omittedMediaCount} oversized embedded photo(s)/map(s) were skipped to stay within Firestore document limits (full media remains stored locally on this device).`
              : `Backed up ${res.projectsSynced} project(s) to Firebase Cloud.`,
        });
      } catch (error) {
        if (isOfflineNetworkError(error)) {
          setPendingOfflineSync(true);
        }
        setNotice({
          type: isOfflineNetworkError(error) ? 'info' : 'error',
          text: formatFriendlySyncError(error),
        });
      } finally {
        setIsBusy(false);
        setBusyAction(null);
      }
    },
    [autoBackupEnabled]
  );

  const backupProject = useCallback(
    async (project: Project) => {
      const currentUser = auth.currentUser;
      if (!currentUser) {
        setNotice({
          type: 'warning',
          text: 'Sign in with Google first to back up this project.',
        });
        return;
      }
      if (typeof navigator !== 'undefined' && navigator.onLine === false) {
        setPendingOfflineSync(true);
        setNotice({
          type: 'info',
          text: 'Offline — project saved locally on this device. Reconnect to upload to cloud.',
        });
        return;
      }

      setIsBusy(true);
      setBusyAction(`Backing up "${project.name}"…`);
      setNotice(null);
      try {
        const res = await backupSingleProjectToCloud(
          currentUser,
          project,
          autoBackupEnabled,
          false
        );
        const nowIso = new Date().toISOString();
        setLastSyncedAtIso(nowIso);
        saveStoredLastSync(nowIso);
        const list = await fetchCloudProjectsSummary(currentUser.uid);
        setCloudProjects(list);
        setNotice({
          type: res.omittedMediaCount > 0 ? 'warning' : 'success',
          text:
            res.omittedMediaCount > 0
              ? `Backed up "${project.name}". ${res.omittedMediaCount} oversized embedded media item(s) were omitted from cloud copy (still stored locally).`
              : `Backed up "${project.name}" to Firebase Cloud.`,
        });
      } catch (error) {
        setNotice({
          type: isOfflineNetworkError(error) ? 'info' : 'error',
          text: formatFriendlySyncError(error),
        });
      } finally {
        setIsBusy(false);
        setBusyAction(null);
      }
    },
    [autoBackupEnabled]
  );

  const restoreFromCloud = useCallback(
    async (
      mode: 'merge' | 'replace',
      onApply: (incoming: AppDatabase, mode: 'merge' | 'replace') => void,
      selectedCloudId?: string
    ) => {
      const currentUser = auth.currentUser;
      if (!currentUser) {
        setNotice({
          type: 'warning',
          text: 'Sign in with Google first to restore projects from Firebase.',
        });
        return;
      }
      if (typeof navigator !== 'undefined' && navigator.onLine === false) {
        setNotice({
          type: 'info',
          text: 'Device is offline. Connect to the internet to download cloud backups.',
        });
        return;
      }

      setIsBusy(true);
      setBusyAction('Downloading cloud backup…');
      setNotice(null);
      try {
        const restoredProjects = await restoreProjectsFromCloud(
          currentUser.uid,
          selectedCloudId ? [selectedCloudId] : undefined
        );
        if (restoredProjects.length === 0) {
          setNotice({
            type: 'info',
            text: 'No backed-up projects found in your Firebase account yet.',
          });
          return;
        }
        const incomingDb: AppDatabase = {
          version: 1,
          exportedAt: new Date().toISOString(),
          projects: restoredProjects,
          activeProjectId: restoredProjects[0]?.id ?? null,
          activeBoreholeId: restoredProjects[0]?.boreholes[0]?.id ?? null,
        };
        onApply(incomingDb, mode);
        const boreholeTotal = restoredProjects.reduce(
          (sum, p) => sum + p.boreholes.length,
          0
        );
        setNotice({
          type: 'success',
          text:
            mode === 'merge'
              ? `Merged ${restoredProjects.length} cloud project(s) (${boreholeTotal} borehole(s)) into your local offline workspace.`
              : `Replaced local workspace with ${restoredProjects.length} cloud project(s) (${boreholeTotal} borehole(s)).`,
        });
      } catch (error) {
        setNotice({
          type: isOfflineNetworkError(error) ? 'info' : 'error',
          text: formatFriendlySyncError(error),
        });
      } finally {
        setIsBusy(false);
        setBusyAction(null);
      }
    },
    []
  );

  const deleteFromCloud = useCallback(async (cloudProjectId: string) => {
    const currentUser = auth.currentUser;
    if (!currentUser) return;
    if (typeof navigator !== 'undefined' && navigator.onLine === false) {
      setNotice({
        type: 'info',
        text: 'Offline — connect to the internet to remove a cloud backup.',
      });
      return;
    }

    setIsBusy(true);
    setBusyAction('Deleting cloud backup…');
    setNotice(null);
    try {
      await deleteCloudProject(currentUser.uid, cloudProjectId);
      setCloudProjects((prev) => prev.filter((p) => p.id !== cloudProjectId));
      setNotice({
        type: 'info',
        text: 'Removed project from Firebase Cloud backup (your local offline copy on this device was not modified).',
      });
    } catch (error) {
      setNotice({
        type: isOfflineNetworkError(error) ? 'info' : 'error',
        text: formatFriendlySyncError(error),
      });
    } finally {
      setIsBusy(false);
      setBusyAction(null);
    }
  }, []);

  // Debounced auto-backup (>= 5s) that skips unchanged snapshots and queues safely while offline
  useEffect(() => {
    const currentFingerprint = computeProjectsFingerprint(projects);

    if (!mountedInitializedRef.current) {
      mountedInitializedRef.current = true;
      lastSyncedFingerprintRef.current = currentFingerprint;
      return;
    }

    if (!autoBackupEnabled || !user) return;
    if (currentFingerprint === lastSyncedFingerprintRef.current) return;

    if (!isOnline) {
      setPendingOfflineSync(true);
      return;
    }

    if (debounceTimerRef.current !== null) {
      window.clearTimeout(debounceTimerRef.current);
    }

    debounceTimerRef.current = window.setTimeout(() => {
      debounceTimerRef.current = null;
      const latestProjects = projectsRef.current;
      const latestFp = computeProjectsFingerprint(latestProjects);
      if (
        !auth.currentUser ||
        !navigator.onLine ||
        latestFp === lastSyncedFingerprintRef.current
      ) {
        return;
      }
      void backupAllProjects(latestProjects);
    }, AUTO_BACKUP_DEBOUNCE_MS);

    return () => {
      if (debounceTimerRef.current !== null) {
        window.clearTimeout(debounceTimerRef.current);
        debounceTimerRef.current = null;
      }
    };
  }, [projects, autoBackupEnabled, user, isOnline, backupAllProjects]);

  // Flush queued offline edits automatically once the device regains signal
  useEffect(() => {
    if (!isOnline || !pendingOfflineSync || !autoBackupEnabled || !user) return;
    const timer = window.setTimeout(() => {
      void backupAllProjects(projectsRef.current);
    }, 2000);
    return () => window.clearTimeout(timer);
  }, [isOnline, pendingOfflineSync, autoBackupEnabled, user, backupAllProjects]);

  const value = useMemo<FirebaseSyncContextValue>(
    () => ({
      user,
      authReady,
      isOnline,
      isBusy,
      busyAction,
      autoBackupEnabled,
      pendingOfflineSync,
      lastSyncedAtIso,
      cloudProjects,
      notice,
      clearNotice: () => setNotice(null),
      signInWithGoogle,
      signOutFromCloud,
      setAutoBackupEnabled,
      refreshCloudProjects,
      backupAllProjects,
      backupProject,
      restoreFromCloud,
      deleteFromCloud,
    }),
    [
      user,
      authReady,
      isOnline,
      isBusy,
      busyAction,
      autoBackupEnabled,
      pendingOfflineSync,
      lastSyncedAtIso,
      cloudProjects,
      notice,
      signInWithGoogle,
      signOutFromCloud,
      setAutoBackupEnabled,
      refreshCloudProjects,
      backupAllProjects,
      backupProject,
      restoreFromCloud,
      deleteFromCloud,
    ]
  );

  return (
    <FirebaseSyncContext.Provider value={value}>
      {children}
    </FirebaseSyncContext.Provider>
  );
}

export function useFirebaseSync(): FirebaseSyncContextValue {
  const ctx = useContext(FirebaseSyncContext);
  if (!ctx) {
    throw new Error('useFirebaseSync must be used within a FirebaseProvider');
  }
  return ctx;
}
