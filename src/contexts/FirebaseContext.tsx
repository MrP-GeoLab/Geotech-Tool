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
  createUserWithEmailAndPassword,
  onAuthStateChanged,
  reload,
  sendEmailVerification,
  sendPasswordResetEmail,
  signInWithEmailAndPassword,
  signInWithPopup,
  signOut,
  updateProfile,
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
import { isDesktopApp } from '../utils/desktopBridge';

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
  isEmailVerified: boolean;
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
  signInWithEmail: (email: string, password: string) => Promise<void>;
  registerWithEmail: (
    email: string,
    password: string,
    displayName?: string
  ) => Promise<void>;
  sendPasswordReset: (email: string) => Promise<void>;
  resendVerificationEmail: () => Promise<void>;
  refreshEmailVerification: () => Promise<void>;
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
  if (code === 'auth/operation-not-allowed') {
    return 'Email & Password sign-in is not enabled yet in Firebase Console. Enable Authentication -> Sign-in method -> Email/Password first.';
  }
  if (
    code === 'auth/invalid-credential' ||
    code === 'auth/wrong-password' ||
    code === 'auth/user-not-found'
  ) {
    return 'Incorrect email or password. Double-check your details or use "Forgot password?" below.';
  }
  if (code === 'auth/email-already-in-use') {
    return 'An account already exists for this email. Switch to Sign In, or click "Forgot password?" to set a password for an existing Google account.';
  }
  if (code === 'auth/weak-password') {
    return 'Password must be at least 6 characters long.';
  }
  if (code === 'auth/invalid-email') {
    return 'Please enter a valid email address.';
  }
  if (code === 'auth/too-many-requests') {
    return 'Too many sign-in or email attempts. Please wait a minute and try again.';
  }
  if (
    code === 'auth/unauthorized-domain' ||
    code === 'auth/operation-not-supported-in-this-environment'
  ) {
    if (isDesktopApp()) {
      return 'Google blocks Sign-In popups inside the standalone Windows desktop app. Use Email & Password sign-in above (works natively across Windows, Android, and Web).';
    }
    if (isAndroidApp()) {
      return 'Google Sign-In popup is restricted inside the Android app. Use Email & Password sign-in above (works natively across Android, Windows, and Web).';
    }
    return 'This domain is not authorized for Google Sign-In yet.';
  }
  const msg = String(errObj?.message || '');
  try {
    const parsed = JSON.parse(msg) as { error?: string };
    if (parsed?.error) {
      if (parsed.error.toLowerCase().includes('permission')) {
        return 'Permission denied by Firestore rules. Please verify your email address and tap "I\'ve Verified — Continue".';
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
  const [isEmailVerified, setIsEmailVerified] = useState(false);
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
      setIsEmailVerified(Boolean(nextUser?.emailVerified));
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
    if (!currentUser || !currentUser.emailVerified) return;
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

  // Load cloud summary whenever a signed-in verified user comes online
  useEffect(() => {
    if (!authReady || !user || !isEmailVerified || !isOnline) return;
    void refreshCloudProjects();
  }, [authReady, user, isEmailVerified, isOnline, refreshCloudProjects]);

  const hydrateSignedInUser = useCallback(async (signedInUser: User) => {
    setIsEmailVerified(Boolean(signedInUser.emailVerified));
    if (!signedInUser.emailVerified) {
      setNotice({
        type: 'info',
        text: `Signed in as ${signedInUser.email || 'your account'}. Please verify your email address from the link in your inbox, then tap "I've Verified — Continue" to enable Cloud Sync.`,
      });
      return;
    }
    const profile = await upsertUserProfile(
      signedInUser,
      loadStoredAutoBackup(),
      false
    );
    if (profile.lastSyncedAtIso) {
      setLastSyncedAtIso(profile.lastSyncedAtIso);
      saveStoredLastSync(profile.lastSyncedAtIso);
    }
    const list = await fetchCloudProjectsSummary(signedInUser.uid);
    setCloudProjects(list);
    setNotice({
      type: 'success',
      text: `Signed in as ${signedInUser.email || signedInUser.displayName || 'user'}. Ready to back up or restore projects.`,
    });
  }, []);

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
        await hydrateSignedInUser(result.user);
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
  }, [hydrateSignedInUser]);

  const signInWithEmail = useCallback(
    async (email: string, password: string) => {
      const cleanEmail = email.trim();
      if (!cleanEmail || !password) {
        setNotice({
          type: 'warning',
          text: 'Enter both your email address and password to sign in.',
        });
        return;
      }
      if (typeof navigator !== 'undefined' && navigator.onLine === false) {
        setNotice({
          type: 'info',
          text: 'You are currently offline. Reconnect to sign in — all local projects continue working offline.',
        });
        return;
      }

      setIsBusy(true);
      setBusyAction('Signing in…');
      setNotice(null);
      try {
        const result = await signInWithEmailAndPassword(auth, cleanEmail, password);
        if (result.user) {
          await result.user.getIdToken(true);
          await hydrateSignedInUser(result.user);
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
    },
    [hydrateSignedInUser]
  );

  const registerWithEmail = useCallback(
    async (email: string, password: string, displayName?: string) => {
      const cleanEmail = email.trim();
      const cleanName = (displayName || '').trim().slice(0, 120);
      if (!cleanEmail || !password) {
        setNotice({
          type: 'warning',
          text: 'Enter an email address and a password (at least 6 characters).',
        });
        return;
      }
      if (password.length < 6) {
        setNotice({
          type: 'warning',
          text: 'Password must be at least 6 characters long.',
        });
        return;
      }
      if (typeof navigator !== 'undefined' && navigator.onLine === false) {
        setNotice({
          type: 'info',
          text: 'You are currently offline. Connect to the internet to create a Cloud Sync account.',
        });
        return;
      }

      setIsBusy(true);
      setBusyAction('Creating account…');
      setNotice(null);
      try {
        const result = await createUserWithEmailAndPassword(auth, cleanEmail, password);
        if (result.user) {
          if (cleanName) {
            try {
              await updateProfile(result.user, { displayName: cleanName });
            } catch {
              // Non-fatal profile name update
            }
          }
          try {
            await sendEmailVerification(result.user);
          } catch {
            // User can click Resend Verification Email below
          }
          setIsEmailVerified(Boolean(result.user.emailVerified));
          setNotice({
            type: 'success',
            text: `Account created for ${cleanEmail}. We sent a verification link to your inbox (check spam/junk too) — click it, then tap "I've Verified — Continue".`,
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
    },
    []
  );

  const sendPasswordReset = useCallback(async (email: string) => {
    const cleanEmail = email.trim();
    if (!cleanEmail) {
      setNotice({
        type: 'warning',
        text: 'Enter your email address first, then click "Forgot password?".',
      });
      return;
    }
    if (typeof navigator !== 'undefined' && navigator.onLine === false) {
      setNotice({
        type: 'info',
        text: 'Connect to the internet to send a password reset email.',
      });
      return;
    }

    setIsBusy(true);
    setBusyAction('Sending reset email…');
    setNotice(null);
    try {
      await sendPasswordResetEmail(auth, cleanEmail);
      setNotice({
        type: 'success',
        text: `Password reset email sent to ${cleanEmail}. Check your inbox (and spam folder) to set or reset your password.`,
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

  const resendVerificationEmail = useCallback(async () => {
    const currentUser = auth.currentUser;
    if (!currentUser) return;
    if (typeof navigator !== 'undefined' && navigator.onLine === false) {
      setNotice({
        type: 'info',
        text: 'Connect to the internet to resend the verification email.',
      });
      return;
    }

    setIsBusy(true);
    setBusyAction('Sending verification email…');
    setNotice(null);
    try {
      await sendEmailVerification(currentUser);
      setNotice({
        type: 'success',
        text: `Verification link resent to ${currentUser.email || 'your inbox'}. Open the link, then tap "I've Verified — Continue".`,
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

  const refreshEmailVerification = useCallback(async () => {
    const currentUser = auth.currentUser;
    if (!currentUser) return;
    if (typeof navigator !== 'undefined' && navigator.onLine === false) {
      setNotice({
        type: 'info',
        text: 'Connect to the internet to check verification status.',
      });
      return;
    }

    setIsBusy(true);
    setBusyAction('Checking verification…');
    setNotice(null);
    try {
      await reload(currentUser);
      await currentUser.getIdToken(true);
      if (currentUser.emailVerified) {
        setUser(currentUser);
        setIsEmailVerified(true);
        await hydrateSignedInUser(currentUser);
      } else {
        setIsEmailVerified(false);
        setNotice({
          type: 'warning',
          text: `Email is not verified yet. Open the verification email sent to ${currentUser.email || 'your address'} and click the link first.`,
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
  }, [hydrateSignedInUser]);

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
    if (
      currentUser &&
      currentUser.emailVerified &&
      (typeof navigator === 'undefined' || navigator.onLine)
    ) {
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
      if (!currentUser || !currentUser.emailVerified) {
        setNotice({
          type: 'warning',
          text: 'Sign in with a verified Cloud Sync account first to back up projects.',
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
      if (!currentUser || !currentUser.emailVerified) {
        setNotice({
          type: 'warning',
          text: 'Sign in with a verified Cloud Sync account first to back up this project.',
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
      if (!currentUser || !currentUser.emailVerified) {
        setNotice({
          type: 'warning',
          text: 'Sign in with a verified Cloud Sync account first to restore projects.',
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
    if (!currentUser || !currentUser.emailVerified) return;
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

    if (!autoBackupEnabled || !user || !isEmailVerified) return;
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
        !auth.currentUser.emailVerified ||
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
  }, [projects, autoBackupEnabled, user, isEmailVerified, isOnline, backupAllProjects]);

  // Flush queued offline edits automatically once the device regains signal
  useEffect(() => {
    if (!isOnline || !pendingOfflineSync || !autoBackupEnabled || !user || !isEmailVerified) return;
    const timer = window.setTimeout(() => {
      void backupAllProjects(projectsRef.current);
    }, 2000);
    return () => window.clearTimeout(timer);
  }, [isOnline, pendingOfflineSync, autoBackupEnabled, user, isEmailVerified, backupAllProjects]);

  const value = useMemo<FirebaseSyncContextValue>(
    () => ({
      user,
      authReady,
      isEmailVerified,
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
      signInWithEmail,
      registerWithEmail,
      sendPasswordReset,
      resendVerificationEmail,
      refreshEmailVerification,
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
      isEmailVerified,
      isOnline,
      isBusy,
      busyAction,
      autoBackupEnabled,
      pendingOfflineSync,
      lastSyncedAtIso,
      cloudProjects,
      notice,
      signInWithGoogle,
      signInWithEmail,
      registerWithEmail,
      sendPasswordReset,
      resendVerificationEmail,
      refreshEmailVerification,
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
