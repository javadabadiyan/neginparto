/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState, useEffect, useRef, lazy, Suspense } from 'react';
import { Navbar } from './components/Navbar';
import { LoginScreen } from './components/LoginScreen';
import { DashboardOverview } from './components/DashboardOverview';

const PersonnelModule = lazy(() => import('./components/PersonnelModule').then((m) => ({ default: m.PersonnelModule })));
const KaranehModule = lazy(() => import('./components/KaranehModule').then((m) => ({ default: m.KaranehModule })));
const FinalKaranehModule = lazy(() => import('./components/FinalKaranehModule').then((m) => ({ default: m.FinalKaranehModule })));
const JobGroupsModule = lazy(() => import('./components/JobGroupsModule').then((m) => ({ default: m.JobGroupsModule })));
const CommitmentsModule = lazy(() => import('./components/CommitmentsModule').then((m) => ({ default: m.CommitmentsModule })));
const UsersModule = lazy(() => import('./components/UsersModule').then((m) => ({ default: m.UsersModule })));
const PayrollModule = lazy(() => import('./components/PayrollModule').then((m) => ({ default: m.PayrollModule })));
const LocalHostDatabaseModule = lazy(() => import('./components/LocalHostDatabaseModule').then((m) => ({ default: m.LocalHostDatabaseModule })));
const SmartPersonnelDashboard = lazy(() => import('./components/SmartPersonnelDashboard').then((m) => ({ default: m.SmartPersonnelDashboard })));
const CeoDashboardModule = lazy(() => import('./components/CeoDashboardModule').then((m) => ({ default: m.CeoDashboardModule })));
const HrManagerDashboard = lazy(() => import('./components/HrManagerDashboard').then((m) => ({ default: m.HrManagerDashboard })));
const UnitOperationsModule = lazy(() => import('./components/UnitOperationsModule').then((m) => ({ default: m.UnitOperationsModule })));
const PayrollExcelConverterModule = lazy(() => import('./components/PayrollExcelConverterModule').then((m) => ({ default: m.PayrollExcelConverterModule })));
import { api, isBatchImportActive } from './services/api';
import {
  User,
  Personnel,
  KaranehRecord,
  PayrollRecord,
  JobGroup,
  JobClassificationRecord,
  PersonnelCommitment,
  MiningVolumeRecord,
  MiningMachineryRecord,
  UnitOperationalReport,
  DatabaseStatus,
  CeoProfileInfo
} from './types';
import { normalizePermissions, getFullAdminPermissions, getFirstAccessibleTab, isCeoExecutiveUser } from './utils/permissions';
import { isUnitOperationsTabId, isUnitTabPermitted, getFirstAccessibleUnitTab } from './utils/unitCatalog';
import { getCachedSnapshot, saveCachedSnapshot } from './services/clientCache';
import { buildEditorStamp } from './utils/audit';
import { toEnglishDigits } from './utils/persian';
import { parseYearMonthToPeriod } from './utils/payrollColumns';
import { CheckCircle2, AlertCircle, X, KeyRound, Lock, Eye, EyeOff } from 'lucide-react';
import type { User as FirebaseUser } from 'firebase/auth';
import {
  GitHubSecurityError,
  isGitHubAutoSyncEnabled,
  isGitHubVaultLocked,
  loadGitHubSyncConfig,
  lockGitHubSession,
  pullDatabaseFromGitHub,
  scheduleBackgroundGitHubPush,
} from './utils/githubSync';

export default function App() {
  const [currentUser, setCurrentUser] = useState<User | null>(null);
  const [activeTab, setActiveTab] = useState<string>(() => {
    try {
      return sessionStorage.getItem('npn_active_tab') || 'dashboard';
    } catch {
      return 'dashboard';
    }
  });
  const [syncingData, setSyncingData] = useState<boolean>(false);
  const [syncError, setSyncError] = useState<string | null>(null);

  // Core Data Lists
  const [personnelList, setPersonnelList] = useState<Personnel[]>([]);
  const [karanehUnitPersonnel, setKaranehUnitPersonnel] = useState<Personnel[]>([]);
  const [commitmentsPersonnel, setCommitmentsPersonnel] = useState<Personnel[]>([]);
  const [loadingCommitmentsPersonnel, setLoadingCommitmentsPersonnel] = useState<boolean>(false);
  const [karanehList, setKaranehList] = useState<KaranehRecord[]>([]);
  const [payrollList, setPayrollList] = useState<PayrollRecord[]>([]);
  const [jobGroups, setJobGroups] = useState<JobGroup[]>([]);
  const [jobClassifications, setJobClassifications] = useState<JobClassificationRecord[]>([]);
  const [commitments, setCommitments] = useState<PersonnelCommitment[]>([]);
  const [miningVolumes, setMiningVolumes] = useState<MiningVolumeRecord[]>([]);
  const [miningMachinery, setMiningMachinery] = useState<MiningMachineryRecord[]>([]);
  const [unitReports, setUnitReports] = useState<UnitOperationalReport[]>([]);
  const [users, setUsers] = useState<User[]>([]);
  const [ceoProfile, setCeoProfile] = useState<CeoProfileInfo | null>(null);
  const [isChangePasswordOpen, setIsChangePasswordOpen] = useState(false);
  const [pwdForm, setPwdForm] = useState({
    currentPassword: '',
    newPassword: '',
    confirmPassword: '',
    showCur: false,
    showNew: false,
    loading: false,
    error: '',
  });
  const [dbStatus, setDbStatus] = useState<DatabaseStatus | null>(null);
  const [firebaseUser, setFirebaseUser] = useState<FirebaseUser | null>(null);
  const [firebaseSyncing, setFirebaseSyncing] = useState<boolean>(false);
  const githubAutoPulledRef = useRef<boolean>(false);
  const loadedForUserIdRef = useRef<string | null>(null);
  const lastSyncVersionRef = useRef<string | null>(null);
  const isReloadingDataRef = useRef<boolean>(false);
  const hasLoadedOnceRef = useRef<boolean>(false);
  const hasLoadedFullDocsRef = useRef<boolean>(false);
  const hasFullPayrollRawRef = useRef<boolean>(false);
  const payrollFetchModeRef = useRef<'none' | 'lite' | 'full'>('none');
  const lastSyncCheckAtRef = useRef<number>(0);
  const karanehAutoRecoverTriedRef = useRef<string | null>(null);

  const notifTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const mirrorTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const patchCachedBundle = (patch: Partial<{
    personnel: Personnel[];
    karaneh: KaranehRecord[];
    karanehPersonnel: Personnel[];
    payroll: PayrollRecord[];
    jobGroups: JobGroup[];
    jobClassifications: JobClassificationRecord[];
    commitments: PersonnelCommitment[];
    miningVolumes: MiningVolumeRecord[];
    miningMachinery: MiningMachineryRecord[];
    unitReports: UnitOperationalReport[];
    users: User[];
    dbStatus: DatabaseStatus | null;
  }>, newSyncVersion?: string) => {
    const uid = loadedForUserIdRef.current;
    if (!uid) return;
    setTimeout(() => {
      getCachedSnapshot(uid)
        .then((snap) => {
          if (!snap?.bundle) return;
          const resolvedSync = newSyncVersion || (patch.dbStatus as any)?.syncVersion || snap.syncVersion;
          return saveCachedSnapshot({
            ...snap,
            syncVersion: resolvedSync || snap.syncVersion,
            savedAt: Date.now(),
            bundle: { ...snap.bundle, ...patch },
          });
        })
        .catch(() => {});
    }, 250);
  };

  const refreshDbStatusAsync = () => {
    api.getDatabaseStatus().then((status) => {
      setDbStatus(status);
      const sv = (status as any)?.syncVersion;
      if (sv) {
        lastSyncVersionRef.current = String(sv);
      }
      patchCachedBundle({ dbStatus: status }, sv ? String(sv) : undefined);
    }).catch(() => {});
  };

  type RefreshDomain =
    | 'all'
    | 'personnel'
    | 'karaneh'
    | 'payroll'
    | 'jobGroups'
    | 'jobClassifications'
    | 'commitments'
    | 'users'
    | 'miningVolumes'
    | 'miningMachinery'
    | 'unitReports'
    | 'unitOperations';

  const refreshDomainData = async (
    domain: RefreshDomain = 'all',
    options?: { showSuccessToast?: boolean; silentBg?: boolean }
  ): Promise<boolean> => {
    const silentBg = Boolean(options?.silentBg);
    if (!silentBg) {
      setSyncingData(true);
      setSyncError(null);
    }
    try {
      if (domain === 'all') {
        await loadAllData({ silent: silentBg, force: !silentBg });
      } else if (domain === 'personnel') {
        const [liteList, latestStatus] = await Promise.all([
          api.getPersonnel({ lite: true }),
          api.getDatabaseStatus().catch(() => null),
        ]);
        if (Array.isArray(liteList) && (!silentBg || liteList.length > 0)) {
          setPersonnelList(liteList);
          patchCachedBundle({ personnel: liteList, ...(latestStatus ? { dbStatus: latestStatus } : {}) });
        }
        if (latestStatus) {
          setDbStatus(latestStatus);
          const sv = (latestStatus as any)?.syncVersion;
          if (sv) lastSyncVersionRef.current = String(sv);
        }
        const isAdmin = currentUser?.role === 'super_admin' || currentUser?.username === 'javadabadiyan';
        const isCeoExec = isCeoExecutiveUser(currentUser);
        const perms = currentUser
          ? (isAdmin ? getFullAdminPermissions() : normalizePermissions(currentUser.permissions))
          : null;
        const docsCount = Number((latestStatus as any)?.totalPersonnelWithDocs ?? (dbStatus as any)?.totalPersonnelWithDocs ?? 0);
        if (docsCount > 0 && (isAdmin || isCeoExec || perms?.personnel?.documents)) {
          api.getPersonnel({ lite: false }).then((fullList) => {
            if (Array.isArray(fullList) && fullList.length > 0) {
              setPersonnelList(fullList);
              patchCachedBundle({ personnel: fullList });
            }
          }).catch(() => {});
        }
      } else if (domain === 'karaneh') {
        const list = await api.getKaraneh();
        if (Array.isArray(list) && (!silentBg || list.length > 0)) {
          setKaranehList(list);
          patchCachedBundle({ karaneh: list });
        }
        refreshDbStatusAsync();
      } else if (domain === 'payroll') {
        const list = await api.getPayroll();
        if (Array.isArray(list) && (!silentBg || list.length > 0)) {
          setPayrollList(list);
          patchCachedBundle({ payroll: list });
        }
        refreshDbStatusAsync();
      } else if (domain === 'jobGroups' || domain === 'jobClassifications') {
        const [groups, classes] = await Promise.all([
          api.getJobGroups(),
          api.getJobClassifications(),
        ]);
        if (Array.isArray(groups) && (!silentBg || groups.length > 0)) {
          setJobGroups(groups);
        }
        if (Array.isArray(classes) && (!silentBg || classes.length > 0)) {
          setJobClassifications(classes);
        }
        patchCachedBundle({
          ...(Array.isArray(groups) && (!silentBg || groups.length > 0) ? { jobGroups: groups } : {}),
          ...(Array.isArray(classes) && (!silentBg || classes.length > 0) ? { jobClassifications: classes } : {}),
        });
        refreshDbStatusAsync();
      } else if (domain === 'commitments') {
        const list = await api.getCommitments();
        if (Array.isArray(list) && (!silentBg || list.length > 0)) {
          setCommitments(list);
          patchCachedBundle({ commitments: list });
        }
        refreshDbStatusAsync();
      } else if (domain === 'users') {
        const list = await api.getUsers();
        if (Array.isArray(list) && (!silentBg || list.length > 0)) {
          setUsers(list);
          patchCachedBundle({ users: list });
        }
        refreshDbStatusAsync();
      } else if (domain === 'miningVolumes') {
        const list = await api.getMiningVolumes();
        if (Array.isArray(list) && (!silentBg || list.length > 0)) {
          setMiningVolumes(list);
          patchCachedBundle({ miningVolumes: list });
        }
        refreshDbStatusAsync();
      } else if (domain === 'miningMachinery') {
        const list = await api.getMiningMachinery();
        if (Array.isArray(list) && (!silentBg || list.length > 0)) {
          setMiningMachinery(list);
          patchCachedBundle({ miningMachinery: list });
        }
        refreshDbStatusAsync();
      } else if (domain === 'unitReports') {
        const list = await api.getUnitReports();
        if (Array.isArray(list) && (!silentBg || list.length > 0)) {
          setUnitReports(list);
          patchCachedBundle({ unitReports: list });
        }
        refreshDbStatusAsync();
      } else if (domain === 'unitOperations') {
        const [vols, machs, reps] = await Promise.all([
          api.getMiningVolumes(),
          api.getMiningMachinery(),
          api.getUnitReports(),
        ]);
        if (Array.isArray(vols) && (!silentBg || vols.length > 0)) setMiningVolumes(vols);
        if (Array.isArray(machs) && (!silentBg || machs.length > 0)) setMiningMachinery(machs);
        if (Array.isArray(reps) && (!silentBg || reps.length > 0)) setUnitReports(reps);
        patchCachedBundle({
          ...(Array.isArray(vols) && (!silentBg || vols.length > 0) ? { miningVolumes: vols } : {}),
          ...(Array.isArray(machs) && (!silentBg || machs.length > 0) ? { miningMachinery: machs } : {}),
          ...(Array.isArray(reps) && (!silentBg || reps.length > 0) ? { unitReports: reps } : {}),
        });
        refreshDbStatusAsync();
      }

      if (options?.showSuccessToast) {
        showNotification('اطلاعات جدول با موفقیت از سرور بروزرسانی شد.');
      }
      return true;
    } catch (err: any) {
      if (!silentBg) {
        const msg = err?.message || 'خطا در بروزرسانی اطلاعات از سرور';
        setSyncError(msg);
        showNotification(msg, 'error');
      } else {
        console.warn('Background domain refresh skipped:', err?.message || err);
      }
      return false;
    } finally {
      if (!silentBg) {
        setSyncingData(false);
      }
    }
  };

  const handleManualRefreshData = async (domain: RefreshDomain = 'all'): Promise<void> => {
    await refreshDomainData(domain, { showSuccessToast: true });
  };

  const afterUploadRefresh = async (domain: RefreshDomain = 'all', options?: { silentBg?: boolean }) => {
    const ok = await refreshDomainData(domain, { silentBg: Boolean(options?.silentBg) });
    if (!options?.silentBg && typeof window !== 'undefined') {
      window.scrollTo({ top: 0, behavior: 'smooth' });
    }
    return ok;
  };

  useEffect(() => {
    try {
      sessionStorage.setItem('npn_active_tab', activeTab);
    } catch {
      // ignore storage errors
    }
  }, [activeTab]);

  // Notification Toast
  const [notification, setNotification] = useState<{
    type: 'success' | 'error';
    message: string;
  } | null>(null);

  const showNotification = (message: string, type: 'success' | 'error' = 'success') => {
    if (notifTimerRef.current) {
      clearTimeout(notifTimerRef.current);
    }
    setNotification({ message, type });
    notifTimerRef.current = setTimeout(() => {
      setNotification(null);
    }, type === 'error' ? 7500 : 4500);
  };

  const SESSION_TTL_MS = 2 * 60 * 60 * 1000;

  const getStoredSessionExpiresAt = (): number => {
    try {
      const candidates: number[] = [];
      const storedExp = Number(localStorage.getItem('hr_auth_expires_at') || 0);
      if (Number.isFinite(storedExp) && storedExp > 0) {
        candidates.push(storedExp);
      }
      const token = localStorage.getItem('hr_auth_token') || '';
      if (token.startsWith('emb.')) {
        const parts = token.split('.');
        if (parts.length >= 2) {
          const parsed = JSON.parse(atob(parts[1]));
          const exp = Number(parsed?.exp || 0);
          if (Number.isFinite(exp) && exp > 0) {
            candidates.push(exp < 1e12 ? exp * 1000 : exp);
          }
        }
      } else if (token.includes('.')) {
        const parts = token.split('.');
        if (parts.length >= 2) {
          const b64 = parts[1].replace(/-/g, '+').replace(/_/g, '/');
          const padded = b64 + '='.repeat((4 - (b64.length % 4)) % 4);
          const parsed = JSON.parse(atob(padded));
          const exp = Number(parsed?.exp || 0);
          if (Number.isFinite(exp) && exp > 0) {
            candidates.push(exp < 1e12 ? exp * 1000 : exp);
          }
        }
      }
      if (candidates.length === 0) return 0;
      return Math.min(...candidates);
    } catch {
      return 0;
    }
  };

  const resetWorkspaceState = () => {
    loadedForUserIdRef.current = null;
    lastSyncVersionRef.current = null;
    isReloadingDataRef.current = false;
    hasLoadedOnceRef.current = false;
    hasLoadedFullDocsRef.current = false;
    hasFullPayrollRawRef.current = false;
    payrollFetchModeRef.current = 'none';
    lastSyncCheckAtRef.current = 0;
    setSyncingData(false);
    setSyncError(null);
    setPersonnelList([]);
    setKaranehUnitPersonnel([]);
    setCommitmentsPersonnel([]);
    setLoadingCommitmentsPersonnel(false);
    setKaranehList([]);
    setPayrollList([]);
    setJobGroups([]);
    setJobClassifications([]);
    setCommitments([]);
    setMiningVolumes([]);
    setMiningMachinery([]);
    setUnitReports([]);
    setUsers([]);
    setCeoProfile(null);
    setIsChangePasswordOpen(false);
    setDbStatus(null);
  };

  const forceSessionExpire = (reason?: string) => {
    const msg =
      reason ||
      'به دلیل اتمام مهلت امنیتی ۲ ساعته، نشست کاربری شما بسته شد. لطفاً مجدداً وارد شوید.';
    try {
      localStorage.removeItem('hr_auth_token');
      localStorage.removeItem('hr_current_user');
      localStorage.removeItem('hr_auth_expires_at');
      sessionStorage.setItem('hr_logout_reason', msg);
    } catch {
      // ignore storage errors
    }
    // Keep per-user IndexedDB snapshot across automatic 2-hour session expiries so daily re-logins
    // render instantaneously from local cache and only perform a 1-row /sync-version check.
    resetWorkspaceState();
    setCurrentUser(null);
    setActiveTab('dashboard');
  };

  // Check stored auth session & listen for 401 unauthorized events
  useEffect(() => {
    const storedUser = localStorage.getItem('hr_current_user');
    const token = localStorage.getItem('hr_auth_token');
    if (storedUser && token) {
      const expAt = getStoredSessionExpiresAt();
      if (expAt > 0 && Date.now() >= expAt) {
        forceSessionExpire();
      } else {
        try {
          if (expAt <= 0) {
            localStorage.setItem('hr_auth_expires_at', String(Date.now() + SESSION_TTL_MS));
          }
          setCurrentUser(JSON.parse(storedUser));
          api.verifySession().then((res) => {
            if (res && res.success && res.data) {
              setCurrentUser(res.data);
              localStorage.setItem('hr_current_user', JSON.stringify(res.data));
              if ((res as any).ceoProfile) {
                setCeoProfile((res as any).ceoProfile);
              }
            } else if (res && (res.status === 401 || res.status === 403)) {
              forceSessionExpire((res as any)?.message);
            }
          }).catch(() => {
            // Keep cached state if offline, server check will run on API requests
          });
        } catch {
          localStorage.removeItem('hr_current_user');
          localStorage.removeItem('hr_auth_token');
          localStorage.removeItem('hr_auth_expires_at');
        }
      }
    }

    const onUnauthorized = (ev: Event) => {
      const customMsg = (ev as CustomEvent<{ message?: string }>)?.detail?.message;
      const reason =
        customMsg || 'نشست کاربری شما منقضی شده است (حداکثر زمان مجاز: ۲ ساعت). لطفاً مجدداً وارد شوید.';
      forceSessionExpire(reason);
      showNotification(reason, 'error');
    };

    window.addEventListener('hr:unauthorized', onUnauthorized);
    return () => window.removeEventListener('hr:unauthorized', onUnauthorized);
  }, []);

  // Strict 2-hour client-side security auto-logout watcher (timer + focus + tab visibility)
  useEffect(() => {
    if (!currentUser?.id) return;
    let expiresAt = getStoredSessionExpiresAt();
    if (!expiresAt || expiresAt <= 0) {
      expiresAt = Date.now() + SESSION_TTL_MS;
      try {
        localStorage.setItem('hr_auth_expires_at', String(expiresAt));
      } catch {
        // ignore storage errors
      }
    }

    const checkExpiry = () => {
      const currentExp = getStoredSessionExpiresAt() || expiresAt;
      if (Date.now() >= currentExp) {
        forceSessionExpire();
      }
    };

    const remainingMs = Math.max(1000, expiresAt - Date.now());
    const timeoutId = setTimeout(checkExpiry, remainingMs + 250);
    const intervalId = setInterval(checkExpiry, 30000);
    const onFocusOrVisibility = () => {
      if (typeof document === 'undefined' || document.visibilityState === 'visible') {
        checkExpiry();
      }
    };

    window.addEventListener('focus', onFocusOrVisibility);
    document.addEventListener('visibilitychange', onFocusOrVisibility);
    return () => {
      clearTimeout(timeoutId);
      clearInterval(intervalId);
      window.removeEventListener('focus', onFocusOrVisibility);
      document.removeEventListener('visibilitychange', onFocusOrVisibility);
    };
  }, [currentUser?.id]);

  // Keep lastSyncVersionRef aligned whenever dbStatus refreshes from any local mutation
  useEffect(() => {
    const sv = (dbStatus as any)?.syncVersion;
    if (sv) {
      lastSyncVersionRef.current = String(sv);
    }
  }, [dbStatus]);

  // Fetch data via fast Two-Phase Cloudflare D1 Bootstrap (never blocks UI render)
  const applyBundleToState = (bundle: Awaited<ReturnType<typeof api.getBootstrapData>>, preserveHeavyOnLite = false) => {
    const failed = new Set(bundle.failedDomains || []);
    if (!failed.has('personnel')) {
      if (!(preserveHeavyOnLite && bundle.isLite)) {
        setPersonnelList(bundle.personnel || []);
      } else if ((bundle.personnel || []).length > 0) {
        setPersonnelList(bundle.personnel || []);
      }
    }
    if (!failed.has('payroll')) {
      if (!(preserveHeavyOnLite && bundle.isLite) || (bundle.payroll || []).length > 0) {
        setPayrollList(bundle.payroll || []);
      }
    }
    if (!failed.has('karaneh')) {
      setKaranehList(bundle.karaneh || []);
    }
    if (Array.isArray(bundle.karanehPersonnel) && bundle.karanehPersonnel.length > 0) {
      setKaranehUnitPersonnel(bundle.karanehPersonnel);
    }
    if (!failed.has('jobGroups') && ((bundle.jobGroups || []).length > 0 || !hasLoadedOnceRef.current)) {
      setJobGroups(bundle.jobGroups || []);
    }
    if (!failed.has('jobClassifications')) {
      setJobClassifications(bundle.jobClassifications || []);
    }
    if (!failed.has('commitments')) {
      setCommitments(bundle.commitments || []);
    }
    if (!failed.has('miningVolumes') && ((bundle.miningVolumes || []).length > 0 || !hasLoadedOnceRef.current)) {
      setMiningVolumes(bundle.miningVolumes || []);
    }
    if (!failed.has('miningMachinery') && ((bundle.miningMachinery || []).length > 0 || !hasLoadedOnceRef.current)) {
      setMiningMachinery(bundle.miningMachinery || []);
    }
    if (!failed.has('unitReports')) {
      setUnitReports(bundle.unitReports || []);
    }
    if (!failed.has('users') && ((bundle.users || []).length > 0 || !hasLoadedOnceRef.current)) {
      setUsers(bundle.users || []);
    }
    if ((bundle as any).ceoProfile) {
      setCeoProfile((bundle as any).ceoProfile);
    }
    if (bundle.dbStatus) {
      setDbStatus(bundle.dbStatus);
    }

    const nextSync = bundle.syncVersion || (bundle.dbStatus as any)?.syncVersion;
    if (nextSync) {
      lastSyncVersionRef.current = String(nextSync);
    }
    hasLoadedOnceRef.current = true;
  };

  const loadAllData = async (options?: { silent?: boolean; force?: boolean }) => {
    const silent = Boolean(options?.silent);
    const force = Boolean(options?.force);
    if (isBatchImportActive() && !force) return;
    if (isReloadingDataRef.current && silent && !force) return;
    isReloadingDataRef.current = true;
    const activeUserId = loadedForUserIdRef.current;
    let firstPaintApplied = false;
    let cachedSnap: Awaited<ReturnType<typeof getCachedSnapshot>> = null;
    try {
      cachedSnap = activeUserId ? await getCachedSnapshot(activeUserId) : null;
      if (loadedForUserIdRef.current !== activeUserId) return;

      if (cachedSnap?.bundle && !hasLoadedOnceRef.current) {
        applyBundleToState(cachedSnap.bundle, Boolean(cachedSnap.hasFullPayroll));
        hasLoadedFullDocsRef.current = Boolean(cachedSnap.hasFullDocs);
        if (cachedSnap.hasFullPayroll && Array.isArray(cachedSnap.bundle.payroll)) {
          hasFullPayrollRawRef.current = cachedSnap.bundle.payroll.some(
            (r: any) => r?.rawFields && typeof r.rawFields === 'object' && Object.keys(r.rawFields).length > 0
          );
        }
      }

      if (!force && cachedSnap?.bundle && cachedSnap?.syncVersion) {
        try {
          lastSyncCheckAtRef.current = Date.now();
          const meta = await api.getSyncVersion();
          if (loadedForUserIdRef.current !== activeUserId) return;
          if (meta?.syncVersion && String(meta.syncVersion) === String(cachedSnap.syncVersion)) {
            lastSyncVersionRef.current = String(meta.syncVersion);
            setSyncError(null);
            if (!silent) setSyncingData(false);
            return;
          }
        } catch (svErr: any) {
          if (svErr?.code === 'D1_QUOTA_EXCEEDED') {
            setSyncError(
              'سقف خواندن روزانه دیتابیس رایگان کلودفلر تکمیل شده است؛ آخرین نسخه ذخیره‌شده در حافظه مرورگر نمایش داده می‌شود.'
            );
            if (!silent) setSyncingData(false);
            return;
          }
        }
      }

      if (!silent && (!cachedSnap?.bundle || force)) {
        setSyncingData(true);
        setSyncError(null);
      }

      lastSyncCheckAtRef.current = Date.now();
      const useLiteFirst = true;

      // Batch & throttle progressive pagination callbacks (~450ms) so multi-thousand-row
      // dashboards do not trigger 20-30 back-to-back React + memo recalculation storms.
      const pendingDomainUpdates = new Map<string, any[]>();
      let progressTimer: ReturnType<typeof setTimeout> | null = null;
      const flushDomainProgress = () => {
        if (progressTimer) {
          clearTimeout(progressTimer);
          progressTimer = null;
        }
        if (pendingDomainUpdates.size === 0) return;
        const entries = Array.from(pendingDomainUpdates.entries());
        pendingDomainUpdates.clear();
        for (const [domain, items] of entries) {
          if (domain === 'personnel') setPersonnelList(items);
          else if (domain === 'karaneh') setKaranehList(items);
          else if (domain === 'payroll') setPayrollList(items);
          else if (domain === 'jobClassifications') setJobClassifications(items);
          else if (domain === 'commitments') setCommitments(items);
          else if (domain === 'unitReports') setUnitReports(items);
        }
      };

      const bundle = await api.getBootstrapData({
        lite: useLiteFirst,
        priorityDomain: activeTab,
        onFirstPaint: (firstBundle) => {
          if (loadedForUserIdRef.current !== activeUserId || (isBatchImportActive() && !force)) return;
          firstPaintApplied = true;
          const keepCachedPayroll =
            useLiteFirst &&
            (firstBundle.payroll || []).length === 0 &&
            Array.isArray(cachedSnap?.bundle?.payroll) &&
            cachedSnap.bundle.payroll.length > 0;
          applyBundleToState(firstBundle, useLiteFirst && (payrollList.length > 0 || keepCachedPayroll));
          if (keepCachedPayroll && payrollList.length === 0) {
            setPayrollList(cachedSnap!.bundle.payroll);
          }
          if (activeUserId && !cachedSnap?.bundle && (firstBundle.karaneh?.length || firstBundle.personnel?.length)) {
            const firstSync = String(
              firstBundle.syncVersion || (firstBundle.dbStatus as any)?.syncVersion || Date.now()
            );
            setTimeout(() => {
              void saveCachedSnapshot({
                userId: activeUserId,
                syncVersion: firstSync,
                savedAt: Date.now(),
                hasFullDocs: false,
                hasFullPayroll: (firstBundle.payroll || []).length > 0,
                bundle: firstBundle,
              });
            }, 350);
          }
          if (!firstBundle.partialErrors?.length) {
            setSyncError(null);
          }
          if (!silent) {
            setSyncingData(false);
          }
        },
        onDomainProgress: (domain, items) => {
          if (loadedForUserIdRef.current !== activeUserId || (isBatchImportActive() && !force)) return;
          if (!Array.isArray(items)) return;
          pendingDomainUpdates.set(domain, items);
          if (!progressTimer) {
            progressTimer = setTimeout(flushDomainProgress, 450);
          }
        },
      });
      if (progressTimer) {
        clearTimeout(progressTimer);
        progressTimer = null;
      }
      pendingDomainUpdates.clear();
      if (loadedForUserIdRef.current !== activeUserId || (isBatchImportActive() && !force)) return;

      hasLoadedFullDocsRef.current =
        !bundle.isLite &&
        Boolean(
          bundle.personnel?.some((p: any) =>
            Boolean(
              p.nationalCardImage ||
                p.shenasnamehPages?.length ||
                p.documents?.nationalCardImage ||
                p.documents?.shenasnamehPages?.length
            )
          )
        );

      const cachedPayrollFallback =
        useLiteFirst &&
        (bundle.payroll || []).length === 0 &&
        Array.isArray(cachedSnap?.bundle?.payroll) &&
        cachedSnap.bundle.payroll.length > 0
          ? cachedSnap.bundle.payroll
          : null;

      const failedSet = new Set(bundle.failedDomains || []);
      const prevSnap = cachedSnap?.bundle;
      const safeMergeArr = <T,>(domain: string, incoming: T[] | undefined, prevArr: T[] | undefined): T[] => {
        if (failedSet.has(domain) && Array.isArray(prevArr) && prevArr.length > 0) {
          return prevArr;
        }
        return Array.isArray(incoming) ? incoming : prevArr || [];
      };

      const mergedBundleForState = {
        ...bundle,
        personnel: safeMergeArr('personnel', bundle.personnel, prevSnap?.personnel),
        karaneh: safeMergeArr('karaneh', bundle.karaneh, prevSnap?.karaneh),
        karanehPersonnel:
          (bundle.karanehPersonnel || []).length > 0
            ? bundle.karanehPersonnel
            : prevSnap?.karanehPersonnel || [],
        payroll: cachedPayrollFallback || safeMergeArr('payroll', bundle.payroll, prevSnap?.payroll),
        jobGroups: safeMergeArr('jobGroups', bundle.jobGroups, prevSnap?.jobGroups),
        jobClassifications: safeMergeArr('jobClassifications', bundle.jobClassifications, prevSnap?.jobClassifications),
        commitments: safeMergeArr('commitments', bundle.commitments, prevSnap?.commitments),
        miningVolumes: safeMergeArr('miningVolumes', bundle.miningVolumes, prevSnap?.miningVolumes),
        miningMachinery: safeMergeArr('miningMachinery', bundle.miningMachinery, prevSnap?.miningMachinery),
        unitReports: safeMergeArr('unitReports', bundle.unitReports, prevSnap?.unitReports),
        users: safeMergeArr('users', bundle.users, prevSnap?.users),
      };

      if (!firstPaintApplied) {
        applyBundleToState(mergedBundleForState, useLiteFirst && (payrollList.length > 0 || Boolean(cachedPayrollFallback)));
      } else {
        if (!failedSet.has('personnel') || mergedBundleForState.personnel.length > 0) {
          setPersonnelList(mergedBundleForState.personnel);
        }
        if (!failedSet.has('karaneh') || mergedBundleForState.karaneh.length > 0) {
          setKaranehList(mergedBundleForState.karaneh);
        }
        if (Array.isArray(mergedBundleForState.karanehPersonnel) && mergedBundleForState.karanehPersonnel.length > 0) {
          setKaranehUnitPersonnel(mergedBundleForState.karanehPersonnel);
        }
        if (!useLiteFirst || (mergedBundleForState.payroll || []).length > 0) {
          setPayrollList(mergedBundleForState.payroll || []);
        }
        if (!failedSet.has('jobGroups') && mergedBundleForState.jobGroups.length > 0) {
          setJobGroups(mergedBundleForState.jobGroups);
        }
        if (!failedSet.has('jobClassifications')) {
          setJobClassifications(mergedBundleForState.jobClassifications);
        }
        if (!failedSet.has('commitments')) {
          setCommitments(mergedBundleForState.commitments);
        }
        if (!failedSet.has('miningVolumes') && mergedBundleForState.miningVolumes.length > 0) {
          setMiningVolumes(mergedBundleForState.miningVolumes);
        }
        if (!failedSet.has('miningMachinery') && mergedBundleForState.miningMachinery.length > 0) {
          setMiningMachinery(mergedBundleForState.miningMachinery);
        }
        if (!failedSet.has('unitReports')) {
          setUnitReports(mergedBundleForState.unitReports);
        }
        if (!failedSet.has('users') && mergedBundleForState.users.length > 0) {
          setUsers(mergedBundleForState.users);
        }
        if (bundle.dbStatus) {
          setDbStatus(bundle.dbStatus);
        }
        hasLoadedOnceRef.current = true;
      }

      const hasAnyCachedUsefulData =
        (mergedBundleForState.personnel?.length || 0) > 0 ||
        (mergedBundleForState.karaneh?.length || 0) > 0 ||
        (mergedBundleForState.payroll?.length || 0) > 0 ||
        (mergedBundleForState.unitReports?.length || 0) > 0 ||
        (mergedBundleForState.users?.length || 0) > 0;

      if (activeUserId && (!bundle.partialErrors?.length || hasAnyCachedUsefulData)) {
        const resolvedSync = String(
          bundle.syncVersion || (bundle.dbStatus as any)?.syncVersion || Date.now()
        );
        setTimeout(() => {
          void saveCachedSnapshot({
            userId: activeUserId,
            syncVersion: bundle.partialErrors?.length ? `${resolvedSync}-partial` : resolvedSync,
            savedAt: Date.now(),
            hasFullDocs: hasLoadedFullDocsRef.current,
            hasFullPayroll:
              Boolean(cachedPayrollFallback) || (!bundle.isLite && (mergedBundleForState.payroll || []).length > 0),
            bundle: mergedBundleForState,
          });
        }, 350);
      }

      if (bundle.partialErrors && bundle.partialErrors.length > 0) {
        const errorText = Array.from(new Set(bundle.partialErrors)).slice(0, 3).join('، ');
        setSyncError(`برخی جداول به طور کامل دریافت نشدند (${errorText}). برای تکمیل روی «تلاش مجدد» کلیک کنید.`);
      } else {
        setSyncError(null);
      }
      if (!silent) {
        setSyncingData(false);
      }
    } catch (err: any) {
      console.error('Error loading data:', err);
      const isQuota = err?.code === 'D1_QUOTA_EXCEEDED';
      if (cachedSnap?.bundle || hasLoadedOnceRef.current) {
        setSyncError(
          isQuota
            ? 'سقف خواندن روزانه دیتابیس رایگان کلودفلر تکمیل شده است؛ آخرین نسخه ذخیره‌شده در مرورگر نمایش داده می‌شود.'
            : err?.message || 'ارتباط با سرور موقتاً برقرار نشد؛ اطلاعات ذخیره‌شده قبلی نمایش داده می‌شود.'
        );
      } else if (!silent && !isBatchImportActive()) {
        const msg = err?.message || 'خطا در بارگذاری اطلاعات از پایگاه داده سرور';
        setSyncError(msg);
        showNotification(msg, 'error');
      }
    } finally {
      isReloadingDataRef.current = false;
      if (!silent) {
        setSyncingData(false);
      }
    }
  };

  // Lazily attach Firebase Auth listener ONLY when database tab is opened or user previously connected Google Firebase
  useEffect(() => {
    if (!currentUser?.id) return;
    let shouldLoadFb = activeTab === 'database';
    try {
      if (localStorage.getItem('npn_fb_connected') === '1') shouldLoadFb = true;
    } catch {
      // ignore
    }
    if (!shouldLoadFb) return;

    let unsub: (() => void) | undefined;
    let cancelled = false;
    const timer = setTimeout(() => {
      Promise.all([import('firebase/auth'), import('./firebase')])
        .then(([{ onAuthStateChanged }, { auth }]) => {
          if (cancelled) return;
          unsub = onAuthStateChanged(auth, (fbUser) => {
            setFirebaseUser(fbUser);
            if (fbUser && fbUser.emailVerified) {
              import('./services/firebaseSync')
                .then(({ ensureAdminRoleDoc }) => ensureAdminRoleDoc())
                .catch((err) => {
                  console.warn('Admin bootstrap check deferred:', err);
                });
            }
          });
        })
        .catch(() => {});
    }, activeTab === 'database' ? 0 : 2500);

    return () => {
      cancelled = true;
      clearTimeout(timer);
      if (unsub) unsub();
    };
  }, [currentUser?.id, activeTab]);

  useEffect(() => {
    if (!currentUser) return;
    const isAdmin = currentUser.role === 'super_admin' || currentUser.username === 'javadabadiyan';
    const isCeoExec = isCeoExecutiveUser(currentUser);
    const perms = isAdmin ? getFullAdminPermissions() : normalizePermissions(currentUser.permissions);
    const isPermitted =
      isAdmin ||
      (activeTab === 'dashboard' && (perms.system?.dashboardStats || isCeoExec)) ||
      (activeTab === 'smart-dashboard' && (perms.smartDashboard?.view || isCeoExec)) ||
      (activeTab === 'ceo-dashboard' && (perms.ceoDashboard?.view || isCeoExec)) ||
      (activeTab === 'hr-manager' && perms.hrManager?.view) ||
      (isUnitOperationsTabId(activeTab) && (isCeoExec || isUnitTabPermitted(activeTab, perms, isAdmin))) ||
      (activeTab === 'personnel' && perms.personnel?.view) ||
      (activeTab === 'karaneh' && perms.karaneh?.view) ||
      (activeTab === 'final-karaneh' && perms.finalKaraneh?.view) ||
      (activeTab === 'payroll' && perms.payroll?.view) ||
      (activeTab === 'job-groups' && perms.jobGroups?.view) ||
      (activeTab === 'commitments' && perms.commitments?.view) ||
      (activeTab === 'tools-payroll-excel' && Boolean(perms.tools?.view && perms.tools?.payrollExcelConverter)) ||
      (activeTab === 'users' && (perms.users?.view || perms.system?.securityLogs)) ||
      (activeTab === 'database' && (perms.system?.backupDatabase || perms.system?.restoreDatabase));
    if (!isPermitted) {
      const nextTab = getFirstAccessibleTab(perms, isAdmin);
      if (nextTab !== activeTab) {
        setActiveTab(nextTab);
      }
    }
  }, [currentUser, activeTab]);

  // Lazy-load payroll slice ONLY when user navigates to payroll, ceo-dashboard, smart-dashboard, or hr-manager.
  // Use fast lite=1 mode (stripping massive 226-column rawFields) for analytical dashboards so CPU/network stay fast.
  useEffect(() => {
    if (!currentUser?.id || isBatchImportActive()) return;
    if (activeTab !== 'payroll' && activeTab !== 'ceo-dashboard' && activeTab !== 'smart-dashboard' && activeTab !== 'hr-manager') return;
    const needFullRaw = activeTab === 'payroll';
    if (payrollList.length > 0 && (!needFullRaw || hasFullPayrollRawRef.current)) return;
    const targetMode: 'lite' | 'full' = needFullRaw ? 'full' : 'lite';
    if (payrollFetchModeRef.current === 'full') return;
    if (payrollFetchModeRef.current === 'lite' && targetMode === 'lite') return;
    if (Number(dbStatus?.totalPayrollRecords || 0) <= 0) return;
    const isAdmin = currentUser.role === 'super_admin' || currentUser.username === 'javadabadiyan';
    const isCeoExec = isCeoExecutiveUser(currentUser);
    const perms = isAdmin ? getFullAdminPermissions() : normalizePermissions(currentUser.permissions);
    if (!isAdmin && !isCeoExec && !perms.payroll?.view && !perms.ceoDashboard?.view && !perms.smartDashboard?.view && !perms.hrManager?.view) return;
    const uid = currentUser.id;
    payrollFetchModeRef.current = targetMode;
    api.getPayroll(undefined, { lite: !needFullRaw })
      .then(async (payData) => {
        if (loadedForUserIdRef.current !== uid || isBatchImportActive() || !Array.isArray(payData)) return;
        if (targetMode === 'lite' && hasFullPayrollRawRef.current) return;
        if (needFullRaw) {
          hasFullPayrollRawRef.current = true;
        }
        setPayrollList(payData);
        const existingSnap = await getCachedSnapshot(uid).catch(() => null);
        if (existingSnap?.bundle) {
          setTimeout(() => {
            void saveCachedSnapshot({
              ...existingSnap,
              savedAt: Date.now(),
              hasFullPayroll: true,
              bundle: { ...existingSnap.bundle, payroll: payData },
            });
          }, 350);
        }
      })
      .catch((err: any) => {
        if (payrollFetchModeRef.current === targetMode) {
          payrollFetchModeRef.current = 'none';
        }
        if (loadedForUserIdRef.current !== uid || isBatchImportActive()) return;
        const msg = err?.message || 'خطا در دریافت جدول حقوق از سرور';
        setSyncError(msg);
        showNotification(msg, 'error');
      })
      .finally(() => {
        if (payrollFetchModeRef.current === targetMode) {
          payrollFetchModeRef.current = 'none';
        }
      });
  }, [activeTab, currentUser?.id, dbStatus?.totalPayrollRecords, payrollList.length]);

  // Lazy-load scanned personnel documents ONLY when user opens the personnel module
  useEffect(() => {
    if (!currentUser?.id || isBatchImportActive()) return;
    if (activeTab !== 'personnel') return;
    if (hasLoadedFullDocsRef.current) return;
    if (Number(dbStatus?.totalPersonnelWithDocs || 0) <= 0) return;
    const isAdmin = currentUser.role === 'super_admin' || currentUser.username === 'javadabadiyan';
    const isCeoExec = isCeoExecutiveUser(currentUser);
    const perms = isAdmin ? getFullAdminPermissions() : normalizePermissions(currentUser.permissions);
    if (!isAdmin && !isCeoExec && !perms.personnel?.documents) return;
    const uid = currentUser.id;
    let cancelled = false;
    api.getPersonnel({ lite: false })
      .then(async (fullList) => {
        if (cancelled || isBatchImportActive() || !Array.isArray(fullList) || fullList.length === 0) return;
        hasLoadedFullDocsRef.current = true;
        setPersonnelList(fullList);
        const existingSnap = await getCachedSnapshot(uid).catch(() => null);
        if (existingSnap?.bundle) {
          void saveCachedSnapshot({
            ...existingSnap,
            savedAt: Date.now(),
            hasFullDocs: true,
            bundle: { ...existingSnap.bundle, personnel: fullList },
          });
        }
      })
      .catch(() => {
        // Keep lite personnel table usable if full docs fetch fails
      });
    return () => {
      cancelled = true;
    };
  }, [activeTab, currentUser?.id, dbStatus?.totalPersonnelWithDocs]);

  // Auto-recover Karaneh list & lightweight unit-personnel when opening Karaneh / Final Karaneh after partial startup failure
  useEffect(() => {
    const uid = currentUser?.id;
    if (!uid || isBatchImportActive()) return;
    if (activeTab !== 'karaneh' && activeTab !== 'final-karaneh') {
      karanehAutoRecoverTriedRef.current = null;
      return;
    }
    const isAdmin = currentUser.role === 'super_admin' || currentUser.username === 'javadabadiyan';
    const isCeoExec = isCeoExecutiveUser(currentUser);
    const perms = isAdmin ? getFullAdminPermissions() : normalizePermissions(currentUser.permissions);
    if (!isAdmin && !isCeoExec && !perms.karaneh?.view && !perms.finalKaraneh?.view) return;

    if (personnelList.length === 0 && karanehUnitPersonnel.length === 0) {
      api.getKaranehUnitPersonnel()
        .then((kp) => {
          if (loadedForUserIdRef.current === uid && Array.isArray(kp) && kp.length > 0) {
            setKaranehUnitPersonnel(kp);
            patchCachedBundle({ karanehPersonnel: kp });
          }
        })
        .catch(() => {});
    }

    if (
      hasLoadedOnceRef.current &&
      !isReloadingDataRef.current &&
      karanehList.length === 0 &&
      Number(dbStatus?.totalKaranehRecords ?? 1) > 0 &&
      karanehAutoRecoverTriedRef.current !== uid
    ) {
      karanehAutoRecoverTriedRef.current = uid;
      void refreshDomainData('karaneh', { silentBg: false });
    }
  }, [activeTab, currentUser?.id, karanehList.length, personnelList.length, karanehUnitPersonnel.length, dbStatus?.totalKaranehRecords]);

  // Auto-load lightweight personnel directory from پرونده پرسنلی، مدارک هویتی و اطلاعات کارگزینی when opening Commitments
  const handleReloadCommitmentsPersonnel = async () => {
    const uid = currentUser?.id;
    if (!uid || isBatchImportActive()) return;
    setLoadingCommitmentsPersonnel(true);
    try {
      const cp = await api.getCommitmentsPersonnel();
      if (loadedForUserIdRef.current === uid && Array.isArray(cp)) {
        setCommitmentsPersonnel(cp);
      }
    } catch {
      // ignore fallback error
    } finally {
      setLoadingCommitmentsPersonnel(false);
    }
  };

  useEffect(() => {
    const uid = currentUser?.id;
    if (!uid || isBatchImportActive()) return;
    if (activeTab !== 'commitments') return;
    const isAdmin = currentUser.role === 'super_admin' || currentUser.username === 'javadabadiyan';
    const isCeoExec = isCeoExecutiveUser(currentUser);
    const perms = isAdmin ? getFullAdminPermissions() : normalizePermissions(currentUser.permissions);
    if (!isAdmin && !isCeoExec && !perms.commitments?.view && !perms.commitments?.create && !perms.commitments?.edit) return;
    const expectedTotal = Number(dbStatus?.totalPersonnel || 0);
    if (
      (personnelList.length === 0 || (expectedTotal > 0 && personnelList.length < expectedTotal)) &&
      commitmentsPersonnel.length === 0
    ) {
      void handleReloadCommitmentsPersonnel();
    }
  }, [activeTab, currentUser?.id, personnelList.length, commitmentsPersonnel.length, dbStatus?.totalPersonnel]);

  useEffect(() => {
    const uid = currentUser?.id;
    if (!uid) {
      loadedForUserIdRef.current = null;
      return;
    }
    if (loadedForUserIdRef.current === uid) return;
    loadedForUserIdRef.current = uid;

    loadAllData().then(async () => {
      if (githubAutoPulledRef.current) return;
      // Cloudflare D1 is the single authoritative multi-browser/multi-device database;
      // never auto-overwrite D1 records on startup with an older GitHub snapshot.
      const activeEngine = await api.detectEngine().catch(() => null);
      if (activeEngine === 'cloudflare') {
        githubAutoPulledRef.current = true;
        return;
      }
      const canRestore =
        currentUser.role === 'super_admin' ||
        currentUser.username === 'javadabadiyan' ||
        Boolean(normalizePermissions(currentUser.permissions).system?.restoreDatabase);
      if (!canRestore) return;

      if (isGitHubVaultLocked()) {
        githubAutoPulledRef.current = true;
        showNotification('گاوصندوق دیتابیس گیت‌هاب قفل است؛ برای همگام‌سازی خودکار، در بخش «دیتابیس و گیت‌هاب» رمز رمزنگاری را وارد کنید.');
        return;
      }

      if (!isGitHubAutoSyncEnabled()) return;
      githubAutoPulledRef.current = true;
      try {
        const cfg = loadGitHubSyncConfig();
        const pulled = await pullDatabaseFromGitHub(cfg);
        const merged = await api.mergeFirestoreSnapshot(pulled);
        if (merged?.success) {
          await loadAllData({ silent: true });
          showNotification(`دیتابیس از فایل گیت‌هاب (${cfg.repo}/${cfg.filePath}) همگام‌سازی شد.`);
        }
      } catch (err: any) {
        if (err instanceof GitHubSecurityError && err.code === 'E2E_LOCKED') {
          showNotification('دیتابیس گیت‌هاب با رمزنگاری AES-256 قفل است؛ در بخش «دیتابیس و گیت‌هاب» کلید را وارد کنید.');
        }
        // Silent if GitHub DB file has not been created yet or offline
      }
    });
  }, [currentUser?.id]);

  // Live Cloudflare D1 Cross-Browser / Cross-Device Sync Watcher
  useEffect(() => {
    if (!currentUser?.id) return;
    let disposed = false;
    let checking = false;

    const checkCloudChanges = async () => {
      if (disposed || checking || isReloadingDataRef.current || isBatchImportActive()) return;
      if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return;
      const now = Date.now();
      if (now - lastSyncCheckAtRef.current < 25000) return;
      lastSyncCheckAtRef.current = now;
      checking = true;
      try {
        const meta = await api.getSyncVersion();
        if (disposed || !meta?.syncVersion) return;
        const incoming = String(meta.syncVersion);
        if (lastSyncVersionRef.current === null) {
          lastSyncVersionRef.current = incoming;
          if (!hasLoadedOnceRef.current) {
            await loadAllData({ silent: true });
          }
          return;
        }
        if (incoming !== lastSyncVersionRef.current || !hasLoadedOnceRef.current) {
          lastSyncVersionRef.current = incoming;
          await loadAllData({ silent: true });
          if (!disposed) {
            showNotification('تغییرات جدید پایگاه داده همگام‌سازی شد.');
          }
        }
      } catch (err: any) {
        if (err?.code === 'D1_QUOTA_EXCEEDED' && !disposed) {
          setSyncError('سقف خواندن روزانه دیتابیس رایگان کلودفلر تکمیل شده است؛ آخرین نسخه ذخیره‌شده در مرورگر نمایش داده می‌شود.');
        }
      } finally {
        checking = false;
      }
    };

    const onVisibleOrFocus = () => {
      if (typeof document === 'undefined' || document.visibilityState === 'visible') {
        void checkCloudChanges();
      }
    };

    window.addEventListener('focus', onVisibleOrFocus);
    window.addEventListener('online', onVisibleOrFocus);
    document.addEventListener('visibilitychange', onVisibleOrFocus);
    const intervalId = setInterval(() => {
      void checkCloudChanges();
    }, 60000);

    return () => {
      disposed = true;
      window.removeEventListener('focus', onVisibleOrFocus);
      window.removeEventListener('online', onVisibleOrFocus);
      document.removeEventListener('visibilitychange', onVisibleOrFocus);
      clearInterval(intervalId);
    };
  }, [currentUser?.id]);

  // Automatic Frontend Deploy Version Watcher (auto-refreshes mobile/desktop after GitHub Pages push)
  useEffect(() => {
    if (!import.meta.env.PROD || typeof __APP_BUILD_ID__ !== 'string') return;
    let disposed = false;
    let triggeredReload = false;

    const checkBuildVersion = async () => {
      if (disposed || triggeredReload || isBatchImportActive()) return;
      if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return;
      try {
        const res = await fetch(`./version.json?t=${Date.now()}`, { cache: 'no-store' });
        if (!res.ok) return;
        const data = await res.json().catch(() => null);
        const remoteVersion = data?.version ? String(data.version) : '';
        if (remoteVersion && remoteVersion !== String(__APP_BUILD_ID__)) {
          triggeredReload = true;
          showNotification('نسخه جدید سامانه منتشر شد؛ در حال بروزرسانی خودکار...');
          setTimeout(() => {
            window.location.reload();
          }, 900);
        }
      } catch {
        // Ignore transient offline errors
      }
    };

    const onVisibility = () => {
      if (typeof document === 'undefined' || document.visibilityState === 'visible') {
        void checkBuildVersion();
      }
    };

    window.addEventListener('focus', onVisibility);
    document.addEventListener('visibilitychange', onVisibility);
    const timer = setInterval(() => {
      void checkBuildVersion();
    }, 45000);

    return () => {
      disposed = true;
      window.removeEventListener('focus', onVisibility);
      document.removeEventListener('visibilitychange', onVisibility);
      clearInterval(timer);
    };
  }, []);

  // Helper: non-blocking debounced push to GitHub file database when configured & enabled
  const triggerGitHubAutoSync = () => {
    api.getSyncVersion().then((meta) => {
      if (meta?.syncVersion) {
        lastSyncVersionRef.current = String(meta.syncVersion);
      }
    }).catch(() => {});
    scheduleBackgroundGitHubPush(
      () => api.exportDatabaseSnapshot(),
      undefined,
      (msg) => console.warn('Background GitHub DB sync skipped:', msg)
    );
  };

  const syncSingleRecordToFirestore = (
    col: 'personnel' | 'karaneh' | 'payroll' | 'jobGroups' | 'jobClassifications' | 'commitments' | 'users' | 'miningVolumes' | 'miningMachinery' | 'unitReports',
    record: any
  ) =>
    firebaseUser?.emailVerified
      ? import('./services/firebaseSync').then((m) => m.syncSingleRecordToFirestore(col, record))
      : Promise.resolve();

  const deleteSingleFromFirestore = (
    col: 'personnel' | 'karaneh' | 'payroll' | 'jobGroups' | 'jobClassifications' | 'commitments' | 'users' | 'miningVolumes' | 'miningMachinery' | 'unitReports',
    id: string
  ) =>
    firebaseUser?.emailVerified
      ? import('./services/firebaseSync').then((m) => m.deleteSingleFromFirestore(col, id))
      : Promise.resolve();

  const deleteIdsFromFirestore = (
    col: 'personnel' | 'karaneh' | 'payroll' | 'jobGroups' | 'jobClassifications' | 'commitments' | 'users' | 'miningVolumes' | 'miningMachinery' | 'unitReports',
    ids: string[]
  ) =>
    firebaseUser?.emailVerified
      ? import('./services/firebaseSync').then((m) => m.deleteIdsFromFirestore(col, ids))
      : Promise.resolve();

  // Helper: non-blocking mirror to Firestore + GitHub file DB
  const mirrorSnapshotInBackground = async () => {
    triggerGitHubAutoSync();
    if (!firebaseUser || !firebaseUser.emailVerified) return;
    try {
      const [{ auth }, { syncSnapshotToFirestore }] = await Promise.all([
        import('./firebase'),
        import('./services/firebaseSync'),
      ]);
      if (!auth.currentUser || !auth.currentUser.emailVerified) return;
      const snapRes = await api.exportDatabaseSnapshot();
      if (snapRes?.success && snapRes.data) {
        await syncSnapshotToFirestore(snapRes.data);
      }
    } catch (err) {
      console.warn('Background Firestore sync skipped:', err);
    }
  };

  // Defer snapshot mirroring by 4 seconds so immediate post-upload table views never contend with full-DB exports
  const scheduleMirrorSnapshot = () => {
    if (mirrorTimerRef.current) {
      clearTimeout(mirrorTimerRef.current);
    }
    mirrorTimerRef.current = setTimeout(() => {
      mirrorTimerRef.current = null;
      void mirrorSnapshotInBackground();
    }, 4000);
  };

  // Optimistic client-side normalization helpers for instant post-import table rendering
  const optVal = (row: Record<string, any>, ...keys: string[]) => {
    for (const k of keys) {
      const v = row?.[k];
      if (v !== undefined && v !== null && String(v).trim() !== '') return v;
    }
    return undefined;
  };
  const optNum = (v: any): number => {
    if (typeof v === 'number') return Number.isFinite(v) ? v : 0;
    if (v === undefined || v === null || v === '') return 0;
    const cleaned = toEnglishDigits(String(v)).replace(/[,٬،\s]/g, '').replace(/ریال/g, '');
    const n = Number(cleaned);
    return Number.isFinite(n) ? n : 0;
  };
  const optNorm = (v: any): string =>
    toEnglishDigits(String(v ?? '')).replace(/[يی]/g, 'ی').replace(/[كک]/g, 'ک').replace(/\s+/g, ' ').trim();

  const handleConnectGoogleFirebase = async (): Promise<boolean> => {
    try {
      setFirebaseSyncing(true);
      const [{ signInWithPopup }, { auth, googleProvider }, { ensureAdminRoleDoc }] = await Promise.all([
        import('firebase/auth'),
        import('./firebase'),
        import('./services/firebaseSync'),
      ]);
      const cred = await signInWithPopup(auth, googleProvider);
      setFirebaseUser(cred.user);
      try {
        localStorage.setItem('npn_fb_connected', '1');
      } catch {
        // ignore
      }
      await ensureAdminRoleDoc();
      showNotification(`حساب گوگل (${cred.user.email}) با موفقیت به Firebase متصل شد.`);
      return true;
    } catch (err: any) {
      showNotification('اتصال به حساب گوگل انجام نشد: ' + (err?.message || 'خطای شبکه'), 'error');
      return false;
    } finally {
      setFirebaseSyncing(false);
    }
  };

  const handleSyncToFirestore = async (): Promise<boolean> => {
    try {
      setFirebaseSyncing(true);
      const [{ auth }, { syncSnapshotToFirestore }] = await Promise.all([
        import('./firebase'),
        import('./services/firebaseSync'),
      ]);
      if (!auth.currentUser || !auth.currentUser.emailVerified) {
        const connected = await handleConnectGoogleFirebase();
        if (!connected) return false;
      }
      const snapRes = await api.exportDatabaseSnapshot();
      if (!snapRes?.success || !snapRes.data) {
        showNotification('امکان دریافت اسنپ‌شات سرور برای همگام‌سازی وجود ندارد.', 'error');
        return false;
      }
      const summary = await syncSnapshotToFirestore(snapRes.data);
      showNotification(
        `همگام‌سازی کامل با Firestore انجام شد (${summary.personnel} پرسنل، ${summary.karaneh} کارانه، ${summary.payroll} حقوق، ${summary.commitments} تعهد، ${summary.unitReports} گزارش واحد).`
      );
      return true;
    } catch (err: any) {
      const msg = String(err?.message || '');
      if (msg.includes('Quota exceeded')) {
        showNotification('سقف سهمیه روزانه رایگان Firestore پر شده است (فردا مجدداً بازنشانی می‌شود).', 'error');
      } else {
        showNotification('خطا در همگام‌سازی با Firestore: ' + msg, 'error');
      }
      return false;
    } finally {
      setFirebaseSyncing(false);
    }
  };

  const handlePullFromFirestore = async (): Promise<boolean> => {
    try {
      setFirebaseSyncing(true);
      const [{ auth }, { pullSnapshotFromFirestore }] = await Promise.all([
        import('./firebase'),
        import('./services/firebaseSync'),
      ]);
      if (!auth.currentUser || !auth.currentUser.emailVerified) {
        const connected = await handleConnectGoogleFirebase();
        if (!connected) return false;
      }
      const cloudSnapshot = await pullSnapshotFromFirestore();
      const res = await api.mergeFirestoreSnapshot(cloudSnapshot);
      if (res.success) {
        showNotification(res.message || 'اطلاعات ابری Firestore با موفقیت دریافت و ادغام شد.');
        await loadAllData();
        return true;
      }
      showNotification(res.message || 'خطا در ادغام داده‌های ابری.', 'error');
      return false;
    } catch (err: any) {
      showNotification('خطا در دریافت اطلاعات از Firestore: ' + (err?.message || ''), 'error');
      return false;
    } finally {
      setFirebaseSyncing(false);
    }
  };

  // Auth handlers
  const handleLoginSuccess = (user: User, loginCeoProfile?: CeoProfileInfo | null) => {
    const isAdmin = user.role === 'super_admin' || user.username === 'javadabadiyan';
    const perms = isAdmin ? getFullAdminPermissions() : normalizePermissions(user.permissions);
    try {
      if (!localStorage.getItem('hr_auth_expires_at')) {
        localStorage.setItem('hr_auth_expires_at', String(Date.now() + SESSION_TTL_MS));
      }
      sessionStorage.removeItem('hr_logout_reason');
    } catch {
      // ignore storage errors
    }
    if (loginCeoProfile) {
      setCeoProfile(loginCeoProfile);
    }
    setCurrentUser(user);
    setActiveTab(getFirstAccessibleTab(perms, isAdmin));
    showNotification(`خوش آمدید، جناب ${user.fullName}`);
  };

  const handleLogout = () => {
    localStorage.removeItem('hr_auth_token');
    localStorage.removeItem('hr_current_user');
    localStorage.removeItem('hr_auth_expires_at');
    localStorage.removeItem('npn_fb_connected');
    try {
      sessionStorage.removeItem('hr_logout_reason');
    } catch {
      // ignore storage errors
    }
    // Note: Cached snapshot in IndexedDB is strictly keyed by authenticated userId and is only hydrated
    // after server authentication succeeds; retaining it prevents full D1 cold downloads on next-day login.
    lockGitHubSession();
    githubAutoPulledRef.current = false;
    if (firebaseUser) {
      Promise.all([import('firebase/auth'), import('./firebase')])
        .then(([{ signOut }, { auth }]) => signOut(auth))
        .catch(() => {});
    }
    resetWorkspaceState();
    setFirebaseUser(null);
    setCurrentUser(null);
    setActiveTab('dashboard');
  };

  // Personnel handlers
  const handleSavePersonnel = async (pData: Partial<Personnel>): Promise<boolean> => {
    try {
      let res;
      if (pData.id) {
        res = await api.updatePersonnel(pData.id, pData);
      } else {
        res = await api.createPersonnel(pData);
      }

      if (res.success) {
        showNotification(res.message || 'اطلاعات پرسنلی با موفقیت در دیتابیس ثبت شد.');
        if (firebaseUser?.emailVerified && res.data) {
          syncSingleRecordToFirestore('personnel', res.data).catch(() => {});
        }
        const updated = await api.getPersonnel();
        setPersonnelList(updated);
        refreshDbStatusAsync();
        triggerGitHubAutoSync();
        return true;
      } else {
        showNotification(res.message || 'خطا در ثبت پرسنل.', 'error');
        return false;
      }
    } catch (e: any) {
      showNotification('خطای شبکه در ثبت پرسنل.', 'error');
      return false;
    }
  };

  const handleDeletePersonnel = async (id: string): Promise<boolean> => {
    try {
      const res = await api.deletePersonnel(id);
      if (res.success) {
        showNotification(res.message || 'پرونده پرسنلی حذف شد.');
        if (firebaseUser?.emailVerified) {
          deleteSingleFromFirestore('personnel', id).catch(() => {});
        }
        setPersonnelList(prev => prev.filter(p => p.id !== id));
        refreshDbStatusAsync();
        triggerGitHubAutoSync();
        return true;
      } else {
        showNotification(res.message || 'خطا در حذف پرسنل.', 'error');
        return false;
      }
    } catch (e) {
      showNotification('خطا در حذف پرسنل.', 'error');
      return false;
    }
  };

  const handleBatchImportPersonnel = async (items: any[]): Promise<boolean> => {
    try {
      const res = await api.batchImportPersonnel(items);
      if (res.success) {
        const nowStr = new Date().toLocaleDateString('fa-IR');
        setPersonnelList((prev) => {
          const next = [...prev];
          const idxByCode = new Map<string, number>();
          next.forEach((p, idx) => {
            const c = toEnglishDigits(p.personnelCode || '').trim();
            if (c) idxByCode.set(c, idx);
          });
          items.forEach((row, i) => {
            const code = toEnglishDigits(optVal(row, 'personnelCode', 'كد پرسنلي', 'کد پرسنلی', 'شماره پرسنلی') || '').trim();
            if (!code) return;
            const existingIdx = idxByCode.get(code);
            const existing = existingIdx !== undefined ? next[existingIdx] : undefined;
            const firstName = String(optVal(row, 'firstName', 'نام') || existing?.firstName || '').trim();
            const lastName = String(optVal(row, 'lastName', 'نام خانوادگي', 'نام خانوادگی') || existing?.lastName || '').trim();
            const fullName =
              `${firstName} ${lastName}`.trim() ||
              String(optVal(row, 'fullName', 'نام و نام خانوادگي', 'نام و نام خانوادگی') || existing?.fullName || 'پرسنل').trim();
            const merged: Personnel = {
              ...(existing || {}),
              id: existing?.id || `opt_p_${Date.now()}_${i}`,
              employeeId: String(optVal(row, 'employeeId', 'شناسه كارمند', 'شناسه کارمند') ?? existing?.employeeId ?? ''),
              personnelCode: code,
              firstName: firstName || fullName.split(' ')[0] || '',
              lastName: lastName || fullName.split(' ').slice(1).join(' ') || '',
              fullName,
              fatherName: String(optVal(row, 'fatherName', 'نام پدر') ?? existing?.fatherName ?? ''),
              shenasnamehNumber: String(optVal(row, 'shenasnamehNumber', 'شماره شناسنامه') ?? existing?.shenasnamehNumber ?? ''),
              nationalId: toEnglishDigits(optVal(row, 'nationalId', 'كد ملي', 'کد ملی') ?? existing?.nationalId ?? '').trim(),
              nationality: String(optVal(row, 'nationality', 'مليت', 'ملیت') ?? existing?.nationality ?? 'ایرانی'),
              citizenship: String(optVal(row, 'citizenship', 'تابعيت', 'تابعیت') ?? existing?.citizenship ?? 'جمهوری اسلامی ایران'),
              gender: String(optVal(row, 'gender', 'جنسيت', 'جنسیت') ?? existing?.gender ?? ''),
              phone: toEnglishDigits(optVal(row, 'phone', 'تلفن همراه', 'شماره تماس', 'تلفن') ?? existing?.phone ?? '').trim(),
              email: String(optVal(row, 'email', 'پست الكترونيك', 'پست الکترونیک', 'ایمیل') ?? existing?.email ?? ''),
              birthPlace: String(optVal(row, 'birthPlace', 'محل تولد') ?? existing?.birthPlace ?? ''),
              issuePlace: String(optVal(row, 'issuePlace', 'محل صدور') ?? existing?.issuePlace ?? ''),
              birthDate: toEnglishDigits(optVal(row, 'birthDate', 'تاريخ تولد', 'تاریخ تولد') ?? existing?.birthDate ?? '').trim(),
              issueDate: toEnglishDigits(optVal(row, 'issueDate', 'تاريخ صدور', 'تاریخ صدور') ?? existing?.issueDate ?? '').trim(),
              maritalStatus: String(optVal(row, 'maritalStatus', 'وضعيت تاهل', 'وضعیت تاهل', 'وضعیت تأهل') ?? existing?.maritalStatus ?? ''),
              militaryStatus: String(optVal(row, 'militaryStatus', 'وضعيت نظام وظيفه', 'وضعیت نظام وظیفه') ?? existing?.militaryStatus ?? ''),
              education: String(optVal(row, 'education', 'مدرك تحصيلي', 'مدرک تحصیلی', 'تحصیلات') ?? existing?.education ?? ''),
              fieldOfStudy: String(optVal(row, 'fieldOfStudy', 'رشته تحصيلي', 'رشته تحصیلی') ?? existing?.fieldOfStudy ?? ''),
              hireDate: toEnglishDigits(optVal(row, 'hireDate', 'تاريخ استخدام', 'تاریخ استخدام') ?? existing?.hireDate ?? '1403/01/01').trim(),
              workLocation: String(optVal(row, 'workLocation', 'محل خدمت') ?? existing?.workLocation ?? ''),
              department: String(optVal(row, 'department', 'واحد سازماني', 'واحد سازمانی', 'واحد') ?? existing?.department ?? 'عمومی'),
              jobTitle: String(optVal(row, 'jobTitle', 'شغل') ?? existing?.jobTitle ?? ''),
              jobCode: String(optVal(row, 'jobCode', 'كد شغل', 'کد شغل') ?? existing?.jobCode ?? ''),
              position: String(optVal(row, 'position', 'پست', 'پست و سمت', 'پست سازمانی') ?? existing?.position ?? 'کارشناس'),
              positionCode: String(optVal(row, 'positionCode', 'كد پست', 'کد پست') ?? existing?.positionCode ?? ''),
              employmentType: (optVal(row, 'employmentType', 'نوع استخدام') ?? existing?.employmentType ?? 'قراردادی') as any,
              jobGroupId: String(optVal(row, 'jobGroupId') ?? existing?.jobGroupId ?? ''),
              jobGroupName: String(optVal(row, 'jobGroupName', 'گروه شغلی') ?? existing?.jobGroupName ?? ''),
              status: (optVal(row, 'status', 'وضعیت') ?? existing?.status ?? 'فعال') as any,
              baseSalary: optNum(optVal(row, 'baseSalary', 'حقوق پایه', 'حقوق پایه (ریال)') ?? existing?.baseSalary ?? 0),
              notes: String(optVal(row, 'notes', 'یادداشت', 'توضیحات') ?? existing?.notes ?? ''),
              relatives: Array.isArray(existing?.relatives) ? existing.relatives : [],
              createdAt: existing?.createdAt || nowStr,
              ...buildEditorStamp(currentUser),
            };
            if (existingIdx !== undefined) {
              next[existingIdx] = merged;
            } else {
              idxByCode.set(code, next.length);
              next.push(merged);
            }
          });
          return next;
        });
        showNotification(res.message || 'بارگذاری پرونده‌ها از اکسل انجام شد.');
        void afterUploadRefresh('personnel', { silentBg: true });
        scheduleMirrorSnapshot();
        return true;
      } else {
        if (Number(res?.data?.partialSaved || 0) > 0) {
          void afterUploadRefresh('personnel', { silentBg: true });
        }
        showNotification(res.message || 'خطا در ورود اکسل.', 'error');
        return false;
      }
    } catch (e: any) {
      showNotification(e?.message || 'خطا در ارسال فایل اکسل.', 'error');
      return false;
    }
  };

  // Karaneh handlers
  const handleSaveKaraneh = async (record: Partial<KaranehRecord>): Promise<boolean> => {
    try {
      const res = await api.saveKaraneh(record);
      if (res.success) {
        showNotification(res.message || 'کارانه پرسنل با موفقیت ثبت شد.');
        if (firebaseUser?.emailVerified && res.data) {
          syncSingleRecordToFirestore('karaneh', res.data).catch(() => {});
        }
        const updated = await api.getKaraneh();
        setKaranehList(updated);
        refreshDbStatusAsync();
        triggerGitHubAutoSync();
        return true;
      } else {
        showNotification(res.message || 'خطا در ذخیره کارانه.', 'error');
        return false;
      }
    } catch (e) {
      showNotification('خطا در ذخیره کارانه.', 'error');
      return false;
    }
  };

  const handleDeleteKaraneh = async (id: string): Promise<boolean> => {
    try {
      const res = await api.deleteKaraneh(id);
      if (res.success) {
        showNotification('رکورد کارانه با موفقیت حذف شد.');
        if (firebaseUser?.emailVerified) {
          deleteSingleFromFirestore('karaneh', id).catch(() => {});
        }
        setKaranehList(prev => prev.filter(k => k.id !== id));
        refreshDbStatusAsync();
        triggerGitHubAutoSync();
        return true;
      } else {
        showNotification(res.message || 'خطا در حذف کارانه.', 'error');
        return false;
      }
    } catch (e) {
      showNotification('خطا در حذف کارانه.', 'error');
      return false;
    }
  };

  const handleBatchImportKaraneh = async (period: string, items: any[]): Promise<boolean> => {
    try {
      const res = await api.batchImportKaraneh(period, items);
      if (res.success) {
        const cleanPeriod = parseYearMonthToPeriod(period, period);
        setKaranehList((prev) => {
          const next = [...prev];
          const persMap = new Map<string, Personnel>();
          (personnelList.length > 0 ? personnelList : karanehUnitPersonnel).forEach((p) => {
            const c = toEnglishDigits(p.personnelCode || '').trim();
            if (c) persMap.set(c, p);
          });
          const isOwnedByCurrent = (k: KaranehRecord): boolean => {
            const ownerId = String(k.createdByUserId || k.updatedByUserId || '').trim();
            const ownerUsername = String(k.createdByUsername || k.updatedByUsername || '').trim().toLowerCase();
            const curId = String(currentUser?.id || '').trim();
            const curUname = String(currentUser?.username || '').trim().toLowerCase();
            return ownerId ? ownerId === curId : Boolean(curUname && ownerUsername === curUname);
          };
          const idxListByKey = new Map<string, number[]>();
          next.forEach((k, idx) => {
            if (k.period !== cleanPeriod) return;
            if (!isSuperAdmin && !isOwnedByCurrent(k)) return;
            const c = toEnglishDigits(k.personnelCode || '').trim();
            if (c) {
              const key = `${k.period}__${c}`;
              const list = idxListByKey.get(key) || [];
              list.push(idx);
              idxListByKey.set(key, list);
            }
          });
          idxListByKey.forEach((list) => {
            list.sort((ia, ib) => {
              const a = next[ia];
              const b = next[ib];
              const ownA = isOwnedByCurrent(a) ? 0 : 1;
              const ownB = isOwnedByCurrent(b) ? 0 : 1;
              if (ownA !== ownB) return ownA - ownB;
              return Number(a?.excelDupSeq ?? 0) - Number(b?.excelDupSeq ?? 0);
            });
          });
          const staleDeleteIds = new Set<string>();
          items.forEach((row, i) => {
            const code = toEnglishDigits(optVal(row, 'personnelCode', 'کد پرسنلی', 'كد پرسنلي', 'شماره پرسنلی') || '').trim();
            if (!code) return;
            const key = `${cleanPeriod}__${code}`;
            const idxList = idxListByKey.get(key) || [];
            const rawDupSeq = Number(row?.__excelDupSeq ?? row?.excelDupSeq ?? 0);
            const dupSeq = Number.isFinite(rawDupSeq) && rawDupSeq >= 0 ? Math.floor(rawDupSeq) : 0;
            const rawDupCount = Number(row?.excelDuplicateCount ?? 1);
            const excelDuplicateCount = Number.isFinite(rawDupCount) && rawDupCount > 1 ? Math.floor(rawDupCount) : 1;
            const excelDuplicateRows = Array.isArray(row?.excelDuplicateRows)
              ? row.excelDuplicateRows.map((n: any) => Number(n)).filter((n: number) => Number.isFinite(n) && n > 0).slice(0, 50)
              : undefined;
            const excelRowNumber = row?.excelRowNumber !== undefined && Number.isFinite(Number(row.excelRowNumber))
              ? Number(row.excelRowNumber)
              : undefined;

            const existingIdx = idxList[dupSeq];
            const existing = existingIdx !== undefined ? next[existingIdx] : undefined;
            if (dupSeq === 0 && idxList.length > excelDuplicateCount) {
              for (let extraIdx = excelDuplicateCount; extraIdx < idxList.length; extraIdx++) {
                const extraRec = next[idxList[extraIdx]];
                if (extraRec?.id && isOwnedByCurrent(extraRec)) {
                  staleDeleteIds.add(extraRec.id);
                }
              }
            }

            const matchingP = persMap.get(code);
            const baseKaraneh = optNum(optVal(row, 'baseKaraneh', 'مبلغ کارانه (ریال)', 'مبلغ کارانه', 'کارانه پایه', 'کارانه پایه (ریال)'));
            const overtimeBonus = optNum(optVal(row, 'overtimeBonus', 'پاداش اضافه‌کاری', 'پاداش', 'پاداش و اضافه‌کار', 'پاداش مازاد'));
            const deductions = optNum(optVal(row, 'deductions', 'کسورات کارانه', 'کسورات'));
            const finalRaw = optVal(row, 'finalKaraneh', 'کارانه نهایی قابل پرداخت', 'کارانه نهایی', 'کارانه نهایی (ریال)', 'کارانه', 'مبلغ');
            const finalKaraneh = finalRaw !== undefined ? optNum(finalRaw) : baseKaraneh + overtimeBonus - deductions;
            const rawFullInput = String(optVal(row, 'fullName', 'نام و نام خانوادگی', 'نام و نام خانوادگي') || '').trim();
            const fallbackFull = rawFullInput || String(matchingP?.fullName || existing?.fullName || '').trim();
            const fallbackParts = fallbackFull ? fallbackFull.split(/\s+/).filter(Boolean) : [];
            const firstName =
              String(optVal(row, 'firstName', 'نام') || '').trim() ||
              String(matchingP?.firstName || existing?.firstName || '').trim() ||
              fallbackParts[0] ||
              '';
            const lastName =
              String(optVal(row, 'lastName', 'نام خانوادگی', 'نام خانوادگي', 'فامیل', 'فامیلی') || '').trim() ||
              String(matchingP?.lastName || existing?.lastName || '').trim() ||
              fallbackParts.slice(1).join(' ') ||
              '';
            const fullName = `${firstName} ${lastName}`.trim() || fallbackFull || 'پرسنل';
            const rec: KaranehRecord = {
              id: existing?.id || `opt_k_${Date.now()}_${i}`,
              personnelId: matchingP?.id || existing?.personnelId || '',
              personnelCode: code,
              firstName,
              lastName,
              fullName,
              department: String(optVal(row, 'department', 'واحد اداری', 'واحد سازمانی', 'واحد') || matchingP?.department || existing?.department || 'عمومی').trim(),
              position: String(optVal(row, 'position', 'پست سازمانی', 'پست و سمت', 'پست', 'سمت') || matchingP?.position || existing?.position || '').trim(),
              period: cleanPeriod,
              baseKaraneh,
              overtimeBonus,
              deductions,
              finalKaraneh,
              notes: String(optVal(row, 'notes', 'توضیحات', 'یادداشت') || ''),
              status: existing?.status || 'draft',
              submittedAt: existing?.submittedAt || '',
              submittedBy: existing?.submittedBy || '',
              submittedByName: existing?.submittedByName || '',
              createdByUserId: existing?.createdByUserId || currentUser?.id,
              createdByUsername: existing?.createdByUsername || currentUser?.username,
              createdByName: existing?.createdByName || currentUser?.fullName || currentUser?.username,
              excelDupSeq: dupSeq,
              ...(excelDuplicateCount > 1 ? { excelDuplicateCount, ...(excelDuplicateRows?.length ? { excelDuplicateRows } : {}) } : {}),
              ...(excelRowNumber !== undefined ? { excelRowNumber } : {}),
              ...buildEditorStamp(currentUser),
            };
            if (existingIdx !== undefined) {
              next[existingIdx] = rec;
              staleDeleteIds.delete(rec.id);
            } else {
              idxList[dupSeq] = next.length;
              idxListByKey.set(key, idxList);
              next.push(rec);
            }
          });
          return staleDeleteIds.size > 0 ? next.filter((k) => !staleDeleteIds.has(k.id)) : next;
        });
        showNotification(res.message || 'کارانه ماهانه با موفقیت از اکسل بارگذاری گردید.');
        void afterUploadRefresh('karaneh', { silentBg: true });
        scheduleMirrorSnapshot();
        return true;
      } else {
        if (Number(res?.data?.partialSaved || 0) > 0) {
          void afterUploadRefresh('karaneh', { silentBg: true });
        }
        showNotification(res.message || 'خطا در بارگذاری کارانه.', 'error');
        return false;
      }
    } catch (e: any) {
      showNotification(e?.message || 'خطا در پردازش فایل اکسل کارانه.', 'error');
      return false;
    }
  };

  const handleSubmitKaraneh = async (period: string, department?: string): Promise<boolean> => {
    try {
      const res = await api.submitKaraneh(period, department);
      if (res.success) {
        showNotification(res.message || 'کارانه این دوره با موفقیت تأیید و به کارانه نهایی ارسالی ارسال شد.');
        await afterUploadRefresh('karaneh');
        triggerGitHubAutoSync();
        return true;
      }
      showNotification(res.message || 'خطا در ارسال کارانه به کارانه نهایی.', 'error');
      return false;
    } catch (e: any) {
      showNotification(e?.message || 'خطا در ارسال کارانه به کارانه نهایی.', 'error');
      return false;
    }
  };

  const handleReopenKaraneh = async (period: string, department?: string): Promise<boolean> => {
    try {
      const res = await api.reopenKaraneh(period, department);
      if (res.success) {
        showNotification(res.message || 'کارانه واحد با موفقیت به وضعیت پیش‌نویس بازگردانده شد.');
        await afterUploadRefresh('karaneh');
        triggerGitHubAutoSync();
        return true;
      }
      showNotification(res.message || 'خطا در بازگرداندن کارانه به پیش‌نویس.', 'error');
      return false;
    } catch (e: any) {
      showNotification(e?.message || 'خطا در بازگرداندن کارانه به پیش‌نویس.', 'error');
      return false;
    }
  };

  // Job Group handlers
  const handleSaveJobGroup = async (group: Partial<JobGroup>): Promise<boolean> => {
    try {
      let res;
      if (group.id) {
        res = await api.updateJobGroup(group.id, group);
      } else {
        res = await api.createJobGroup(group);
      }
      if (res.success) {
        showNotification(res.message || 'رتبه شغلی ذخیره شد.');
        if (firebaseUser?.emailVerified && res.data) {
          syncSingleRecordToFirestore('jobGroups', res.data).catch(() => {});
        }
        const updated = await api.getJobGroups();
        setJobGroups(updated);
        refreshDbStatusAsync();
        triggerGitHubAutoSync();
        return true;
      } else {
        showNotification(res.message || 'خطا در ثبت رتبه شغلی.', 'error');
        return false;
      }
    } catch (e) {
      showNotification('خطا در ثبت رتبه شغلی.', 'error');
      return false;
    }
  };

  const handleDeleteJobGroup = async (id: string): Promise<boolean> => {
    try {
      const res = await api.deleteJobGroup(id);
      if (res.success) {
        showNotification('رتبه شغلی حذف شد.');
        if (firebaseUser?.emailVerified) {
          deleteSingleFromFirestore('jobGroups', id).catch(() => {});
        }
        setJobGroups(prev => prev.filter(g => g.id !== id));
        refreshDbStatusAsync();
        triggerGitHubAutoSync();
        return true;
      } else {
        showNotification(res.message || 'خطا در حذف رتبه.', 'error');
        return false;
      }
    } catch (e) {
      showNotification('خطا در حذف رتبه.', 'error');
      return false;
    }
  };

  // Job Classifications (18-column table) handlers
  const handleSaveClassification = async (record: Partial<JobClassificationRecord>): Promise<boolean> => {
    try {
      const res = record.id
        ? await api.updateJobClassification(record.id, record)
        : await api.createJobClassification(record);
      if (res.success) {
        showNotification(res.message || 'اطلاعات طبقه‌بندی شغلی پرسنل ذخیره شد.');
        if (firebaseUser?.emailVerified && res.data) {
          syncSingleRecordToFirestore('jobClassifications', res.data).catch(() => {});
        }
        const updated = await api.getJobClassifications();
        setJobClassifications(updated);
        refreshDbStatusAsync();
        triggerGitHubAutoSync();
        return true;
      } else {
        showNotification(res.message || 'خطا در ثبت طبقه‌بندی شغلی.', 'error');
        return false;
      }
    } catch {
      showNotification('خطا در ذخیره طبقه‌بندی شغلی.', 'error');
      return false;
    }
  };

  const handleDeleteClassification = async (id: string): Promise<boolean> => {
    try {
      const res = await api.deleteJobClassification(id);
      if (res.success) {
        showNotification('ردیف طبقه‌بندی شغلی حذف شد.');
        if (firebaseUser?.emailVerified) {
          deleteSingleFromFirestore('jobClassifications', id).catch(() => {});
        }
        setJobClassifications(prev => prev.filter(item => item.id !== id));
        refreshDbStatusAsync();
        triggerGitHubAutoSync();
        return true;
      } else {
        showNotification(res.message || 'خطا در حذف ردیف طبقه‌بندی.', 'error');
        return false;
      }
    } catch {
      showNotification('خطا در حذف ردیف طبقه‌بندی.', 'error');
      return false;
    }
  };

  const handleBatchImportClassifications = async (items: any[]): Promise<boolean> => {
    try {
      const res = await api.batchImportJobClassifications(items);
      if (res.success) {
        const nowStr = new Date().toLocaleDateString('fa-IR');
        setJobClassifications((prev) => {
          const next = [...prev];
          const byCode = new Map<string, number>();
          const byNat = new Map<string, number>();
          next.forEach((c, idx) => {
            const pc = toEnglishDigits(c.personnelCode || '').trim();
            const nid = toEnglishDigits(c.nationalId || '').trim();
            if (pc) byCode.set(pc, idx);
            if (nid) byNat.set(nid, idx);
          });
          items.forEach((row, i) => {
            const code = toEnglishDigits(optVal(row, 'personnelCode', 'کد پرسنلی', 'كد پرسنلي') || '').trim();
            const nationalId = toEnglishDigits(optVal(row, 'nationalId', 'کد ملی', 'كد ملي') || '').trim();
            const firstName = String(optVal(row, 'firstName', 'نام') || '').trim();
            const lastName = String(optVal(row, 'lastName', 'نام خانوادگی', 'نام خانوادگي') || '').trim();
            if (!code && !nationalId && !lastName) return;
            const existingIdx = (code ? byCode.get(code) : undefined) ?? (nationalId ? byNat.get(nationalId) : undefined);
            const existing = existingIdx !== undefined ? next[existingIdx] : undefined;
            const rec: JobClassificationRecord = {
              id: existing?.id || `opt_jc_${Date.now()}_${i}`,
              personnelCode: code,
              firstName,
              lastName,
              workLocation: String(optVal(row, 'workLocation', 'محل خدمت') || '').trim(),
              department: String(optVal(row, 'department', 'واحد', 'واحد سازمانی') || '').trim(),
              nationalId,
              education: String(optVal(row, 'education', 'مدرک تحصیلی', 'مدرك تحصيلي') || '').trim(),
              hireDate: toEnglishDigits(optVal(row, 'hireDate', 'تاریخ استخدام', 'تاريخ استخدام') || '').trim(),
              hireMonth: String(optVal(row, 'hireMonth', 'ماه استخدام') || '').trim(),
              miningExperienceDays: String(optVal(row, 'miningExperienceDays', 'سابقه معدنی به روز') || '').trim(),
              totalInsuranceHistory: String(optVal(row, 'totalInsuranceHistory', 'سابقه بیمه کلی') || '').trim(),
              miningExperience: String(optVal(row, 'miningExperience', 'سابقه معدنی') || '').trim(),
              nonMiningExperience: String(optVal(row, 'nonMiningExperience', 'سابقه غیرمعدنی') || '').trim(),
              jobGroup: String(optVal(row, 'jobGroup', 'گروه شغلی') || '').trim(),
              groupGapFrom1405: String(optVal(row, 'groupGapFrom1405', 'فاصله گروه از 1405 به بعد', 'فاصله گروه از ۱۴۰۵ به بعد') || '').trim(),
              nextGroupGap: String(optVal(row, 'nextGroupGap', 'فاصله گروه بعدی') || '').trim(),
              jobTitle: String(optVal(row, 'jobTitle', 'شغل') || '').trim(),
              position: String(optVal(row, 'position', 'پست', 'سمت') || '').trim(),
              ...buildEditorStamp(currentUser),
            };
            if (existingIdx !== undefined) {
              next[existingIdx] = rec;
            } else {
              const newIdx = next.length;
              next.push(rec);
              if (code) byCode.set(code, newIdx);
              if (nationalId) byNat.set(nationalId, newIdx);
            }
          });
          return next;
        });
        showNotification(res.message || 'فایل اکسل طبقه‌بندی مشاغل با موفقیت بارگذاری شد.');
        void afterUploadRefresh('jobClassifications', { silentBg: true });
        scheduleMirrorSnapshot();
        return true;
      } else {
        if (Number(res?.data?.partialSaved || 0) > 0) {
          void afterUploadRefresh('jobClassifications', { silentBg: true });
        }
        showNotification(res.message || 'خطا در ورود اکسل طبقه‌بندی مشاغل.', 'error');
        return false;
      }
    } catch (e: any) {
      showNotification(e?.message || 'خطا در ارسال فایل اکسل طبقه‌بندی مشاغل.', 'error');
      return false;
    }
  };

  // Commitment handlers
  const handleSaveCommitment = async (c: Partial<PersonnelCommitment>): Promise<boolean> => {
    try {
      let res;
      if (c.id) {
        res = await api.updateCommitment(c.id, c);
      } else {
        res = await api.createCommitment(c);
      }
      if (res.success) {
        showNotification(res.message || 'سند تعهد با موفقیت ثبت شد.');
        if (firebaseUser?.emailVerified && res.data) {
          syncSingleRecordToFirestore('commitments', res.data).catch(() => {});
        }
        const updated = await api.getCommitments();
        setCommitments(updated);
        refreshDbStatusAsync();
        triggerGitHubAutoSync();
        return true;
      } else {
        showNotification(res.message || 'خطا در ثبت سند.', 'error');
        return false;
      }
    } catch (e) {
      showNotification('خطا در ثبت سند.', 'error');
      return false;
    }
  };

  const handleDeleteCommitment = async (id: string): Promise<boolean> => {
    try {
      const res = await api.deleteCommitment(id);
      if (res.success) {
        showNotification('سند تعهد حذف شد.');
        if (firebaseUser?.emailVerified) {
          deleteSingleFromFirestore('commitments', id).catch(() => {});
        }
        setCommitments(prev => prev.filter(c => c.id !== id));
        refreshDbStatusAsync();
        triggerGitHubAutoSync();
        return true;
      } else {
        showNotification(res.message || 'خطا در حذف سند.', 'error');
        return false;
      }
    } catch (e) {
      showNotification('خطا در حذف سند.', 'error');
      return false;
    }
  };

  const handleBatchImportCommitments = async (items: any[]): Promise<boolean> => {
    try {
      const res = await api.batchImportCommitments(items);
      if (res.success) {
        const nowStr = new Date().toLocaleDateString('fa-IR');
        const persMap = new Map<string, Personnel>();
        personnelList.forEach((p) => {
          const c = toEnglishDigits(p.personnelCode || '').trim();
          if (c) persMap.set(c, p);
        });
        const newCommitments: PersonnelCommitment[] = [];
        items.forEach((row, i) => {
          const code = toEnglishDigits(optVal(row, 'personnelCode', 'کد پرسنلی', 'كد پرسنلي') || '').trim();
          const matchingP = code ? persMap.get(code) : undefined;
          const rawName = String(optVal(row, 'personnelName', 'نام پرسنل', 'نام و نام خانوادگی') || matchingP?.fullName || '').trim();
          const name = rawName || (code ? `پرسنل ${code}` : '');
          if (!name) return;
          const rawArch = String(optVal(row, 'isArchived', 'بایگانی', 'وضعیت بایگانی') || '').trim();
          const isArchived = ['بله', 'آری', 'true', '1', 'بایگانی شده'].includes(rawArch);
          newCommitments.push({
            id: `opt_cmt_${Date.now()}_${i}`,
            personnelId: matchingP?.id || '',
            personnelCode: code,
            personnelName: name,
            commitmentType: String(optVal(row, 'commitmentType', 'نوع تعهد یا تضمین', 'نوع تعهد') || 'تعهد خدمت').trim() as any,
            amount: optNum(optVal(row, 'amount', 'مبلغ تعهد فعلی (ریال)', 'مبلغ تعهد فعلی', 'مبلغ تعهد', 'مبلغ')),
            previouslyTakenAmount: optNum(optVal(row, 'previouslyTakenAmount', 'مبلغ قبلاً دریافت شده (ریال)', 'مبلغ قبلی', 'مبلغی که قبلاً گرفته')),
            maxAllowedAmount: optNum(optVal(row, 'maxAllowedAmount', 'سقف مجاز کل (ریال)', 'سقف کل مجاز', 'سقف مجاز')),
            startDate: toEnglishDigits(optVal(row, 'startDate', 'تاریخ شروع') || nowStr).trim(),
            endDate: toEnglishDigits(optVal(row, 'endDate', 'تاریخ سررسید', 'تاریخ پایان') || '').trim(),
            status: String(optVal(row, 'status', 'وضعیت') || 'جاری و معتبر') as any,
            isArchived,
            guarantorName: String(optVal(row, 'guarantorName', 'نام ضامن', 'ضامن') || '-'),
            notes: String(optVal(row, 'notes', 'توضیحات') || ''),
            ...buildEditorStamp(currentUser),
          });
        });
        if (newCommitments.length > 0) {
          setCommitments((prev) => [...prev, ...newCommitments]);
        }
        showNotification(res.message || 'اسناد تعهدات از فایل اکسل با موفقیت ثبت شد.');
        void afterUploadRefresh('commitments', { silentBg: true });
        scheduleMirrorSnapshot();
        return true;
      } else {
        if (Number(res?.data?.partialSaved || 0) > 0) {
          void afterUploadRefresh('commitments', { silentBg: true });
        }
        showNotification(res.message || 'خطا در بارگذاری اکسل تعهدات.', 'error');
        return false;
      }
    } catch (e: any) {
      showNotification(e?.message || 'خطا در ارسال فایل اکسل تعهدات.', 'error');
      return false;
    }
  };

  // User management handlers
  const handleSaveUser = async (uData: Partial<User> & { password?: string }): Promise<boolean> => {
    try {
      let res;
      if (uData.id) {
        res = await api.updateUser(uData.id, uData);
      } else {
        res = await api.createUser(uData);
      }
      if (res.success) {
        showNotification(res.message || 'کاربر با موفقیت ذخیره شد.');
        if (res.data && currentUser && res.data.id === currentUser.id) {
          setCurrentUser(res.data);
          localStorage.setItem('hr_current_user', JSON.stringify(res.data));
        }
        if (firebaseUser?.emailVerified && res.data) {
          syncSingleRecordToFirestore('users', res.data).catch(() => {});
        }
        const updated = await api.getUsers();
        setUsers(updated);
        refreshDbStatusAsync();
        triggerGitHubAutoSync();
        return true;
      } else {
        showNotification(res.message || 'خطا در ثبت کاربر.', 'error');
        return false;
      }
    } catch (e) {
      showNotification('خطا در ثبت اطلاعات کاربر.', 'error');
      return false;
    }
  };

  const handleDeleteUser = async (id: string): Promise<boolean> => {
    try {
      const res = await api.deleteUser(id);
      if (res.success) {
        showNotification('کاربر با موفقیت حذف گردید.');
        if (firebaseUser?.emailVerified) {
          deleteSingleFromFirestore('users', id).catch(() => {});
        }
        setUsers(prev => prev.filter(u => u.id !== id));
        refreshDbStatusAsync();
        triggerGitHubAutoSync();
        return true;
      } else {
        showNotification(res.message || 'خطا در حذف کاربر.', 'error');
        return false;
      }
    } catch (e) {
      showNotification('خطا در حذف کاربر.', 'error');
      return false;
    }
  };

  const handleBatchImportUsers = async (items: any[]): Promise<boolean> => {
    try {
      const res = await api.batchImportUsers(items);
      if (res.success) {
        showNotification(res.message || 'کاربران با موفقیت از اکسل تعریف/به‌روزرسانی شدند.');
        void afterUploadRefresh('users', { silentBg: true });
        scheduleMirrorSnapshot();
        return true;
      } else {
        if (Number(res?.data?.partialSaved || 0) > 0) {
          void afterUploadRefresh('users', { silentBg: true });
        }
        showNotification(res.message || 'خطا در ورود گروهی کاربران.', 'error');
        return false;
      }
    } catch (e: any) {
      showNotification(e?.message || 'خطا در ارسال فایل اکسل کاربران.', 'error');
      return false;
    }
  };

  // Payroll handlers
  const handleBatchImportPayroll = async (
    period: string,
    items: any[],
    useRowYearMonth: boolean
  ): Promise<boolean> => {
    try {
      const res = await api.batchImportPayroll(period, items, useRowYearMonth);
      if (res.success) {
        const cleanFallback = parseYearMonthToPeriod(period, period);
        const nowStr = new Date().toLocaleDateString('fa-IR');
        setPayrollList((prev) => {
          const next = [...prev];
          const persMap = new Map<string, Personnel>();
          personnelList.forEach((p) => {
            const c = toEnglishDigits(p.personnelCode || '').trim();
            if (c) persMap.set(c, p);
          });
          const idxByKey = new Map<string, number>();
          next.forEach((r, idx) => {
            const c = toEnglishDigits(r.personnelCode || '').trim();
            if (r.period && c) idxByKey.set(`${r.period}__${c}`, idx);
          });
          items.forEach((row, i) => {
            const code = toEnglishDigits(optVal(row, 'كد پرسنلي', 'کد پرسنلی', 'شماره پرسنلی', 'personnelCode') || '').trim();
            if (!code) return;
            const rawYm = optVal(row, 'سال/ماه', 'سال ماه', 'دوره', 'yearMonthLabel');
            const targetPeriod = useRowYearMonth ? parseYearMonthToPeriod(rawYm, cleanFallback) : cleanFallback;
            const key = `${targetPeriod}__${code}`;
            const existingIdx = idxByKey.get(key);
            const existing = existingIdx !== undefined ? next[existingIdx] : undefined;
            const matchingP = persMap.get(code);
            const firstName = String(optVal(row, 'نام', 'firstName') || '').trim();
            const lastName = String(optVal(row, 'نام خانوادگي', 'نام خانوادگی', 'lastName') || '').trim();
            const fullNameRaw = String(optVal(row, 'نام و نام خانوادگي', 'نام و نام خانوادگی', 'fullName') || '').trim();
            const fullName = fullNameRaw || `${firstName} ${lastName}`.trim() || matchingP?.fullName || existing?.fullName || 'پرسنل';
            const rec: PayrollRecord = {
              id: existing?.id || `opt_pay_${Date.now()}_${i}`,
              period: targetPeriod,
              yearMonthLabel: toEnglishDigits(rawYm || targetPeriod.replace('-', '/')).trim(),
              employeeId: String(optVal(row, 'شناسه كارمند', 'شناسه کارمند', 'employeeId') || ''),
              personnelCode: code,
              firstName,
              lastName,
              fullName,
              nationalId: toEnglishDigits(optVal(row, 'كد ملي', 'کد ملی', 'nationalId') || matchingP?.nationalId || '').trim(),
              workLocation: String(optVal(row, 'محل خدمت', 'workLocation') || ''),
              department: String(optVal(row, 'واحد سازماني', 'واحد سازمانی', 'واحد', 'department') || matchingP?.department || ''),
              jobTitle: String(optVal(row, 'شغل', 'jobTitle') || ''),
              position: String(optVal(row, 'پست', 'پست سازمانی', 'position') || matchingP?.position || ''),
              jobGroupCode: String(optVal(row, 'کد گروه شغلي', 'کد گروه شغلی', 'jobGroupCode') || ''),
              jobGroupTitle: String(optVal(row, 'عنوان گروه شغلي', 'عنوان گروه شغلی', 'jobGroupTitle') || ''),
              employmentType: String(optVal(row, 'نوع استخدام', 'employmentType') || ''),
              effectiveDays: optNum(optVal(row, 'کارکرد موثر', 'effectiveDays')),
              netPayable: optNum(optVal(row, 'خالص پرداختی', 'netPayable')),
              totalBenefits: optNum(optVal(row, 'جمع مزایا', 'totalBenefits')),
              overtimeAmount: optNum(optVal(row, 'اضافه کاری', 'overtimeAmount')),
              fridayWorkAmount: optNum(optVal(row, 'جمعه کاری', 'fridayWorkAmount')),
              missionAmount: optNum(optVal(row, 'ماموریت ریالی', 'missionAmount')),
              bonusAmount: optNum(optVal(row, 'پاداش', 'پاداشِ', 'bonusAmount')),
              incentiveAmount: optNum(optVal(row, 'تشویقی', 'incentiveAmount')),
              otherBenefits: optNum(optVal(row, 'سایر مزایا', 'otherBenefits')),
              arrearsAmount: optNum(optVal(row, 'مابه التفاوت', 'arrearsAmount')),
              advanceAmount: optNum(optVal(row, 'مساعده', 'advanceAmount')),
              totalDeductions: optNum(optVal(row, 'جمع کسور', 'totalDeductions')),
              taxAmount: optNum(optVal(row, 'مالیات', 'taxAmount')),
              salaryTaxAmount: optNum(optVal(row, 'مالیات حقوق', 'salaryTaxAmount')),
              jobWage: optNum(optVal(row, 'مزد شغل', 'jobWage')),
              totalOrderFactors: optNum(optVal(row, 'جمع عوامل حکمی', 'جمع عوامل حكمي', 'totalOrderFactors')),
              baseSalaryOrder: optNum(optVal(row, 'حقوق پایه(حكم-اصلي)', 'حقوق پایه(حکم-اصلی)', 'baseSalaryOrder')),
              overtimeHours: optNum(optVal(row, 'ساعت اضافه کاری(کارکرد)', 'overtimeHours')),
              fridayWorkHours: optNum(optVal(row, 'ساعت جمعه کاری(کارکرد)', 'fridayWorkHours')),
              costCenterCode: String(optVal(row, 'مرکز هزینه(كد تفصيل)', 'مرکز هزینه(کد تفصیل)') || ''),
              costCenterTitle: String(optVal(row, 'مرکز هزینه(عنوان تفصيل)', 'مرکز هزینه(عنوان تفصیل)') || ''),
              projectCode: String(optVal(row, 'پروژه(كد تفصيل)', 'پروژه(کد تفصیل)') || ''),
              projectTitle: String(optVal(row, 'پروژه(عنوان تفصيل)', 'پروژه(عنوان تفصیل)') || ''),
              bankName: String(optVal(row, 'نام بانک') || ''),
              bankAccount: String(optVal(row, 'شماره حساب') || ''),
              rawFields: row,
              ...buildEditorStamp(currentUser),
            };
            if (existingIdx !== undefined) {
              next[existingIdx] = rec;
            } else {
              idxByKey.set(key, next.length);
              next.push(rec);
            }
          });
          return next;
        });
        showNotification(res.message || 'فایل اکسل حقوق با موفقیت در پایگاه داده ثبت شد.');
        void afterUploadRefresh('payroll', { silentBg: true });
        scheduleMirrorSnapshot();
        return true;
      } else {
        if (Number(res?.data?.partialSaved || 0) > 0) {
          void afterUploadRefresh('payroll', { silentBg: true });
        }
        showNotification(res.message || 'خطا در بارگذاری فایل حقوق.', 'error');
        return false;
      }
    } catch (e: any) {
      showNotification(e?.message || 'خطا در پردازش فایل اکسل حقوق.', 'error');
      return false;
    }
  };

  const handleDeletePayrollRecord = async (id: string): Promise<boolean> => {
    try {
      const res = await api.deletePayrollRecord(id);
      if (res.success) {
        showNotification(res.message || 'رکورد حقوقی حذف شد.');
        if (firebaseUser?.emailVerified) {
          deleteSingleFromFirestore('payroll', id).catch(() => {});
        }
        setPayrollList(prev => prev.filter(p => p.id !== id));
        refreshDbStatusAsync();
        triggerGitHubAutoSync();
        return true;
      } else {
        showNotification(res.message || 'خطا در حذف رکورد حقوق.', 'error');
        return false;
      }
    } catch {
      showNotification('خطا در حذف رکورد حقوق.', 'error');
      return false;
    }
  };

  const handleDeletePayrollPeriod = async (period: string): Promise<boolean> => {
    try {
      const matchingIds = payrollList.filter(p => p.period === period).map(p => p.id);
      const res = await api.deletePayrollPeriod(period);
      if (res.success) {
        showNotification(res.message || `اطلاعات حقوق دوره ${period} حذف شد.`);
        if (firebaseUser?.emailVerified && matchingIds.length > 0) {
          deleteIdsFromFirestore('payroll', matchingIds).catch(() => {});
        }
        setPayrollList(prev => prev.filter(p => p.period !== period));
        refreshDbStatusAsync();
        triggerGitHubAutoSync();
        return true;
      } else {
        showNotification(res.message || 'خطا در حذف دوره حقوقی.', 'error');
        return false;
      }
    } catch {
      showNotification('خطا در حذف دوره حقوقی.', 'error');
      return false;
    }
  };

  // Batch Delete Handlers (حذف گروهی انتخاب‌شده‌ها در تمام جداول)
  const handleBatchDeletePersonnel = async (ids: string[]): Promise<boolean> => {
    try {
      const res = await api.batchDeletePersonnel(ids);
      if (res.success) {
        const idSet = new Set(ids);
        setPersonnelList(prev => prev.filter(p => !idSet.has(p.id)));
        if (firebaseUser?.emailVerified) {
          deleteIdsFromFirestore('personnel', ids).catch(() => {});
        }
        showNotification(res.message || 'پرونده‌های انتخاب‌شده حذف شدند.');
        refreshDbStatusAsync();
        triggerGitHubAutoSync();
        return true;
      }
      showNotification(res.message || 'خطا در حذف گروهی پرسنل.', 'error');
      return false;
    } catch {
      showNotification('خطا در حذف گروهی پرسنل.', 'error');
      return false;
    }
  };

  const handleBatchDeleteKaraneh = async (ids: string[]): Promise<boolean> => {
    try {
      const res = await api.batchDeleteKaraneh(ids);
      if (res.success) {
        const idSet = new Set(ids);
        setKaranehList(prev => prev.filter(k => !idSet.has(k.id)));
        if (firebaseUser?.emailVerified) {
          deleteIdsFromFirestore('karaneh', ids).catch(() => {});
        }
        showNotification(res.message || 'رکوردهای کارانه انتخاب‌شده حذف شدند.');
        refreshDbStatusAsync();
        triggerGitHubAutoSync();
        return true;
      }
      showNotification(res.message || 'خطا در حذف گروهی کارانه.', 'error');
      return false;
    } catch {
      showNotification('خطا در حذف گروهی کارانه.', 'error');
      return false;
    }
  };

  const handleBatchDeletePayroll = async (ids: string[]): Promise<boolean> => {
    try {
      const res = await api.batchDeletePayroll(ids);
      if (res.success) {
        const idSet = new Set(ids);
        setPayrollList(prev => prev.filter(r => !idSet.has(r.id)));
        if (firebaseUser?.emailVerified) {
          deleteIdsFromFirestore('payroll', ids).catch(() => {});
        }
        showNotification(res.message || 'رکوردهای حقوق انتخاب‌شده حذف شدند.');
        refreshDbStatusAsync();
        triggerGitHubAutoSync();
        return true;
      }
      showNotification(res.message || 'خطا در حذف گروهی حقوق.', 'error');
      return false;
    } catch {
      showNotification('خطا در حذف گروهی حقوق.', 'error');
      return false;
    }
  };

  const handleBatchDeleteJobGroups = async (ids: string[]): Promise<boolean> => {
    try {
      const res = await api.batchDeleteJobGroups(ids);
      if (res.success) {
        const idSet = new Set(ids);
        setJobGroups(prev => prev.filter(g => !idSet.has(g.id)));
        if (firebaseUser?.emailVerified) {
          deleteIdsFromFirestore('jobGroups', ids).catch(() => {});
        }
        showNotification(res.message || 'گروه‌های شغلی انتخاب‌شده حذف شدند.');
        refreshDbStatusAsync();
        triggerGitHubAutoSync();
        return true;
      }
      showNotification(res.message || 'خطا در حذف گروهی رتبه‌ها.', 'error');
      return false;
    } catch {
      showNotification('خطا در حذف گروهی رتبه‌ها.', 'error');
      return false;
    }
  };

  const handleBatchDeleteClassifications = async (ids: string[]): Promise<boolean> => {
    try {
      const res = await api.batchDeleteJobClassifications(ids);
      if (res.success) {
        const idSet = new Set(ids);
        setJobClassifications(prev => prev.filter(c => !idSet.has(c.id)));
        if (firebaseUser?.emailVerified) {
          deleteIdsFromFirestore('jobClassifications', ids).catch(() => {});
        }
        showNotification(res.message || 'ردیف‌های طبقه‌بندی انتخاب‌شده حذف شدند.');
        refreshDbStatusAsync();
        triggerGitHubAutoSync();
        return true;
      }
      showNotification(res.message || 'خطا در حذف گروهی طبقه‌بندی مشاغل.', 'error');
      return false;
    } catch {
      showNotification('خطا در حذف گروهی طبقه‌بندی مشاغل.', 'error');
      return false;
    }
  };

  const handleBatchDeleteCommitments = async (ids: string[]): Promise<boolean> => {
    try {
      const res = await api.batchDeleteCommitments(ids);
      if (res.success) {
        const idSet = new Set(ids);
        setCommitments(prev => prev.filter(c => !idSet.has(c.id)));
        if (firebaseUser?.emailVerified) {
          deleteIdsFromFirestore('commitments', ids).catch(() => {});
        }
        showNotification(res.message || 'اسناد تعهد انتخاب‌شده حذف شدند.');
        refreshDbStatusAsync();
        triggerGitHubAutoSync();
        return true;
      }
      showNotification(res.message || 'خطا در حذف گروهی تعهدات.', 'error');
      return false;
    } catch {
      showNotification('خطا در حذف گروهی تعهدات.', 'error');
      return false;
    }
  };

  const handleBatchDeleteUsers = async (ids: string[]): Promise<boolean> => {
    try {
      const res = await api.batchDeleteUsers(ids);
      if (res.success) {
        const updated = await api.getUsers();
        setUsers(updated);
        if (firebaseUser?.emailVerified) {
          deleteIdsFromFirestore('users', ids).catch(() => {});
        }
        showNotification(res.message || 'کاربران انتخاب‌شده حذف شدند.');
        refreshDbStatusAsync();
        triggerGitHubAutoSync();
        return true;
      }
      showNotification(res.message || 'خطا در حذف گروهی کاربران.', 'error');
      return false;
    } catch {
      showNotification('خطا در حذف گروهی کاربران.', 'error');
      return false;
    }
  };

  // Relatives & Clear-All Table Handlers (حذف کامل جداول + ورود بستگان)
  const handleBatchImportRelatives = async (items: any[]): Promise<boolean> => {
    try {
      const res = await api.batchImportRelatives(items);
      if (res.success) {
        const nowStr = new Date().toLocaleDateString('fa-IR');
        setPersonnelList((prev) => {
          const next = [...prev];
          const byCode = new Map<string, number>();
          const byEmp = new Map<string, number>();
          const byNat = new Map<string, number>();
          const byName = new Map<string, number>();
          next.forEach((p, idx) => {
            const c = toEnglishDigits(p.personnelCode || '').trim();
            const e = toEnglishDigits(p.employeeId || '').trim();
            const n = toEnglishDigits(p.nationalId || '').trim();
            const nm = optNorm(p.fullName);
            if (c) byCode.set(c, idx);
            if (e) byEmp.set(e, idx);
            if (n) byNat.set(n, idx);
            if (nm) byName.set(nm, idx);
          });
          items.forEach((row, i) => {
            const pCode = toEnglishDigits(optVal(row, 'personnelCode', 'كد پرسنلي', 'کد پرسنلی') || '').trim();
            const pEmpId = toEnglishDigits(optVal(row, 'employeeId', 'شناسه كارمند', 'شناسه کارمند') || '').trim();
            const pNatId = toEnglishDigits(optVal(row, 'personnelNationalId', 'کد ملی کارمند', 'کد ملی پرسنل') || '').trim();
            const pName = optNorm(optVal(row, 'personnelName', 'نام کارمند', 'نام پرسنل', 'نام و نام خانوادگی کارمند') || '');
            const parentIdx =
              (pCode ? byCode.get(pCode) : undefined) ??
              (pEmpId ? byEmp.get(pEmpId) : undefined) ??
              (pNatId ? byNat.get(pNatId) : undefined) ??
              (pName ? byName.get(pName) : undefined);
            if (parentIdx === undefined) return;
            const relFullName = String(optVal(row, 'fullName', 'نام و نام خانوادگی بستگان', 'نام بستگان', 'نام و نام خانوادگی') || '').trim();
            if (!relFullName) return;
            const parent = next[parentIdx];
            const relNat = toEnglishDigits(optVal(row, 'nationalId', 'کد ملی بستگان', 'کد ملی', 'كد ملي') || '').trim();
            const relation = String(optVal(row, 'relation', 'نسبت', 'نسبت با کارمند') || 'سایر').trim();
            const depRaw = String(optVal(row, 'isDependent', 'تحت تکفل', 'تکفل') || '').trim();
            const insRaw = String(optVal(row, 'insuranceCovered', 'پوشش بیمه تکمیلی', 'بیمه تکمیلی', 'بیمه') || '').trim();
            const existingRels = Array.isArray(parent.relatives) ? [...parent.relatives] : [];
            const matchIdx = existingRels.findIndex((r) =>
              (relNat && r.nationalId === relNat) ||
              (optNorm(r.fullName) === optNorm(relFullName) && optNorm(r.relation) === optNorm(relation))
            );
            const relObj = {
              id: (matchIdx >= 0 ? existingRels[matchIdx].id : '') || `opt_rel_${Date.now()}_${i}`,
              personnelId: parent.id,
              personnelCode: parent.personnelCode,
              personnelName: parent.fullName,
              fullName: relFullName,
              relation,
              nationalId: relNat,
              shenasnamehNumber: toEnglishDigits(optVal(row, 'shenasnamehNumber', 'شماره شناسنامه', 'شناسنامه') || '').trim(),
              fatherName: String(optVal(row, 'fatherName', 'نام پدر') || '').trim(),
              birthDate: toEnglishDigits(optVal(row, 'birthDate', 'تاریخ تولد', 'تاريخ تولد') || '').trim(),
              gender: String(optVal(row, 'gender', 'جنسیت', 'جنسيت') || '').trim() as any,
              phone: toEnglishDigits(optVal(row, 'phone', 'شماره تماس', 'تلفن همراه', 'تلفن') || '').trim(),
              education: String(optVal(row, 'education', 'تحصیلات', 'مدرک تحصیلی') || '').trim(),
              isDependent: ['بله', 'آری', 'true', '1', 'دارد', 'تحت تکفل'].includes(depRaw),
              insuranceCovered: ['بله', 'آری', 'true', '1', 'دارد', 'تحت پوشش'].includes(insRaw),
              notes: String(optVal(row, 'notes', 'توضیحات', 'یادداشت') || '').trim(),
              ...buildEditorStamp(currentUser),
            };
            if (matchIdx >= 0) existingRels[matchIdx] = relObj;
            else existingRels.push(relObj);
            next[parentIdx] = { ...parent, relatives: existingRels, ...buildEditorStamp(currentUser) };
          });
          return next;
        });
        showNotification(res.message || 'اطلاعات بستگان با موفقیت در پرونده پرسنل ثبت شد.');
        void afterUploadRefresh('personnel', { silentBg: true });
        scheduleMirrorSnapshot();
        return true;
      }
      if (Number(res?.data?.partialSaved || 0) > 0) {
        void afterUploadRefresh('personnel', { silentBg: true });
      }
      showNotification(res.message || 'خطا در ورود اطلاعات بستگان.', 'error');
      return false;
    } catch (e: any) {
      showNotification(e?.message || 'خطا در ارسال اطلاعات بستگان.', 'error');
      return false;
    }
  };

  const handleDeleteAllRelatives = async (): Promise<boolean> => {
    try {
      const res = await api.deleteAllRelatives();
      if (res.success) {
        const updated = await api.getPersonnel();
        setPersonnelList(updated);
        refreshDbStatusAsync();
        mirrorSnapshotInBackground();
        showNotification(res.message || 'کلیه اطلاعات بستگان از پرونده‌ها پاک شد.');
        return true;
      }
      showNotification(res.message || 'خطا در پاکسازی اطلاعات بستگان.', 'error');
      return false;
    } catch {
      showNotification('خطا در پاکسازی اطلاعات بستگان.', 'error');
      return false;
    }
  };

  const handleDeleteAllPersonnel = async (): Promise<boolean> => {
    try {
      const existingIds = personnelList.map(p => p.id);
      const res = await api.deleteAllPersonnel();
      if (res.success) {
        setPersonnelList([]);
        if (firebaseUser?.emailVerified && existingIds.length > 0) {
          deleteIdsFromFirestore('personnel', existingIds).catch(() => {});
        }
        refreshDbStatusAsync();
        triggerGitHubAutoSync();
        showNotification(res.message || 'کلیه اطلاعات جدول پرسنل پاک شد.');
        return true;
      }
      showNotification(res.message || 'خطا در پاکسازی جدول پرسنل.', 'error');
      return false;
    } catch {
      showNotification('خطا در پاکسازی جدول پرسنل.', 'error');
      return false;
    }
  };

  const handleDeleteAllKaraneh = async (period?: string, scope?: 'all' | 'submitted'): Promise<boolean> => {
    try {
      const matchesTarget = (k: KaranehRecord) => {
        if (period && k.period !== period) return false;
        if (scope === 'submitted' && k.status !== 'submitted') return false;
        return true;
      };
      const matchingIds = karanehList.filter(matchesTarget).map(k => k.id);
      const res = await api.deleteAllKaraneh(period, scope);
      if (res.success) {
        setKaranehList(prev => prev.filter(k => !matchesTarget(k)));
        if (firebaseUser?.emailVerified && matchingIds.length > 0) {
          deleteIdsFromFirestore('karaneh', matchingIds).catch(() => {});
        }
        refreshDbStatusAsync();
        triggerGitHubAutoSync();
        showNotification(res.message || 'اطلاعات کارانه پاکسازی شد.');
        return true;
      }
      showNotification(res.message || 'خطا در پاکسازی جدول کارانه.', 'error');
      return false;
    } catch {
      showNotification('خطا در پاکسازی جدول کارانه.', 'error');
      return false;
    }
  };

  const handleDeleteAllPayroll = async (): Promise<boolean> => {
    try {
      const existingIds = payrollList.map(r => r.id);
      const res = await api.deleteAllPayroll();
      if (res.success) {
        setPayrollList([]);
        if (firebaseUser?.emailVerified && existingIds.length > 0) {
          deleteIdsFromFirestore('payroll', existingIds).catch(() => {});
        }
        refreshDbStatusAsync();
        triggerGitHubAutoSync();
        showNotification(res.message || 'کلیه فیش‌های حقوق و دستمزد پاکسازی شد.');
        return true;
      }
      showNotification(res.message || 'خطا در پاکسازی جدول حقوق.', 'error');
      return false;
    } catch {
      showNotification('خطا در پاکسازی جدول حقوق.', 'error');
      return false;
    }
  };

  const handleDeleteAllJobGroups = async (): Promise<boolean> => {
    try {
      const existingIds = jobGroups.map(g => g.id);
      const res = await api.deleteAllJobGroups();
      if (res.success) {
        setJobGroups([]);
        if (firebaseUser?.emailVerified && existingIds.length > 0) {
          deleteIdsFromFirestore('jobGroups', existingIds).catch(() => {});
        }
        refreshDbStatusAsync();
        triggerGitHubAutoSync();
        showNotification(res.message || 'کلیه گروه‌های شغلی پاکسازی شد.');
        return true;
      }
      showNotification(res.message || 'خطا در پاکسازی گروه‌های شغلی.', 'error');
      return false;
    } catch {
      showNotification('خطا در پاکسازی گروه‌های شغلی.', 'error');
      return false;
    }
  };

  const handleDeleteAllClassifications = async (): Promise<boolean> => {
    try {
      const existingIds = jobClassifications.map(c => c.id);
      const res = await api.deleteAllJobClassifications();
      if (res.success) {
        setJobClassifications([]);
        if (firebaseUser?.emailVerified && existingIds.length > 0) {
          deleteIdsFromFirestore('jobClassifications', existingIds).catch(() => {});
        }
        refreshDbStatusAsync();
        triggerGitHubAutoSync();
        showNotification(res.message || 'کلیه ردیف‌های جدول ۱۸ ستونی طبقه‌بندی مشاغل پاکسازی شد.');
        return true;
      }
      showNotification(res.message || 'خطا در پاکسازی جدول طبقه‌بندی مشاغل.', 'error');
      return false;
    } catch {
      showNotification('خطا در پاکسازی جدول طبقه‌بندی مشاغل.', 'error');
      return false;
    }
  };

  const handleDeleteAllCommitments = async (): Promise<boolean> => {
    try {
      const existingIds = commitments.map(c => c.id);
      const res = await api.deleteAllCommitments();
      if (res.success) {
        setCommitments([]);
        if (firebaseUser?.emailVerified && existingIds.length > 0) {
          deleteIdsFromFirestore('commitments', existingIds).catch(() => {});
        }
        refreshDbStatusAsync();
        triggerGitHubAutoSync();
        showNotification(res.message || 'کلیه اسناد تعهدات پاکسازی شد.');
        return true;
      }
      showNotification(res.message || 'خطا در پاکسازی جدول تعهدات.', 'error');
      return false;
    } catch {
      showNotification('خطا در پاکسازی جدول تعهدات.', 'error');
      return false;
    }
  };

  const handleDeleteAllUsers = async (): Promise<boolean> => {
    try {
      const protectedUserIds = new Set(
        users.filter(u => u.username === 'javadabadiyan' || u.id === currentUser?.id).map(u => u.id)
      );
      const deletedIds = users.filter(u => !protectedUserIds.has(u.id)).map(u => u.id);
      const res = await api.deleteAllUsers();
      if (res.success) {
        const updated = await api.getUsers();
        setUsers(updated);
        if (firebaseUser?.emailVerified && deletedIds.length > 0) {
          deleteIdsFromFirestore('users', deletedIds).catch(() => {});
        }
        refreshDbStatusAsync();
        triggerGitHubAutoSync();
        showNotification(res.message || 'سایر کاربران جدول حذف شدند (مدیر ارشد و کاربر فعلی محفوظ ماندند).');
        return true;
      }
      showNotification(res.message || 'خطا در پاکسازی جدول کاربران.', 'error');
      return false;
    } catch {
      showNotification('خطا در پاکسازی جدول کاربران.', 'error');
      return false;
    }
  };

  // Mining Operational Volumes & Workshop Machinery Handlers (داشبورد مدیر عامل نگین پرتو نصر)
  const handleSaveMiningVolume = async (record: Partial<MiningVolumeRecord>): Promise<{ success: boolean; message?: string }> => {
    try {
      const res = await api.saveMiningVolume(record);
      if (res.success) {
        if (firebaseUser?.emailVerified && res.data) {
          syncSingleRecordToFirestore('miningVolumes', res.data).catch(() => {});
        }
        setMiningVolumes(await api.getMiningVolumes());
        refreshDbStatusAsync();
        triggerGitHubAutoSync();
        showNotification(res.message || 'آمار حجم عملیات ماهانه ذخیره شد.');
        return { success: true, message: res.message };
      }
      showNotification(res.message || 'خطا در ذخیره آمار حجم عملیات.', 'error');
      return { success: false, message: res.message };
    } catch {
      showNotification('خطا در ذخیره آمار حجم عملیات.', 'error');
      return { success: false, message: 'خطای شبکه' };
    }
  };

  const handleBatchImportMiningVolumes = async (items: any[]): Promise<{ success: boolean; message?: string }> => {
    try {
      const res = await api.batchImportMiningVolumes(items);
      if (res.success) {
        const nowStr = new Date().toLocaleDateString('fa-IR');
        setMiningVolumes((prev) => {
          const next = [...prev];
          const idxMap = new Map<string, number>();
          next.forEach((v, idx) => {
            idxMap.set(`${toEnglishDigits(v.period || '').trim()}__${optNorm(v.unitName)}__${optNorm(v.metricTitle)}`, idx);
          });
          items.forEach((row, i) => {
            const unitName = String(optVal(row, 'unitName', 'واحد عملیاتی معدن', 'واحد معدن', 'واحد') || '').trim();
            if (!unitName) return;
            const rawP = optVal(row, 'period', 'دوره (سال-ماه)', 'دوره', 'سال-ماه', 'سال/ماه');
            const period = parseYearMonthToPeriod(rawP, '1403-08');
            const activityType = String(optVal(row, 'activityType', 'نوع عملیات / فعالیت', 'نوع عملیات', 'عملیات') || 'عملیات معدنی').trim();
            const metricTitle = String(optVal(row, 'metricTitle', 'عنوان شاخص حجم', 'عنوان شاخص', 'شرح عملیات') || activityType).trim();
            const volumeValue = optNum(optVal(row, 'volumeValue', 'حجم محقق‌شده ماه', 'حجم محقق شده', 'حجم', 'مقدار'));
            const targetVolume = optNum(optVal(row, 'targetVolume', 'برنامه / هدف ماه', 'برنامه ماه', 'هدف ماه', 'هدف'));
            const k = `${period}__${optNorm(unitName)}__${optNorm(metricTitle)}`;
            const existingIdx = idxMap.get(k);
            const rec: MiningVolumeRecord = {
              id: existingIdx !== undefined ? next[existingIdx].id : `opt_mv_${Date.now()}_${i}`,
              period,
              unitName,
              activityType,
              metricTitle,
              volumeValue,
              targetVolume,
              unitLabel: String(optVal(row, 'unitLabel', 'واحد اندازه‌گیری', 'واحد اندازه گیری', 'یکا') || 'تن').trim(),
              status: String(optVal(row, 'status', 'وضعیت تحقق', 'وضعیت') || (targetVolume > 0 && volumeValue >= targetVolume ? 'فراتر از برنامه' : 'در حال اجرا')).trim(),
              notes: String(optVal(row, 'notes', 'توضیحات', 'یادداشت') || '').trim(),
              ...buildEditorStamp(currentUser),
            };
            if (existingIdx !== undefined) next[existingIdx] = rec;
            else {
              idxMap.set(k, next.length);
              next.push(rec);
            }
          });
          return next;
        });
        void afterUploadRefresh('miningVolumes', { silentBg: true });
        scheduleMirrorSnapshot();
        showNotification(res.message || 'آمار حجم عملیات از اکسل بارگذاری شد.');
        return { success: true, message: res.message };
      }
      if (Number(res?.data?.partialSaved || 0) > 0) {
        void afterUploadRefresh('miningVolumes', { silentBg: true });
      }
      showNotification(res.message || 'خطا در ورود اکسل آمار حجم.', 'error');
      return { success: false, message: res.message };
    } catch (e: any) {
      const msg = e?.message || 'خطا در ورود اکسل آمار حجم.';
      showNotification(msg, 'error');
      return { success: false, message: msg };
    }
  };

  const handleDeleteMiningVolume = async (id: string): Promise<void> => {
    try {
      const res = await api.deleteMiningVolume(id);
      if (res.success) {
        setMiningVolumes(prev => prev.filter(v => v.id !== id));
        if (firebaseUser?.emailVerified) {
          deleteSingleFromFirestore('miningVolumes', id).catch(() => {});
        }
        refreshDbStatusAsync();
        triggerGitHubAutoSync();
        showNotification('ردیف آمار حجم حذف شد.');
      }
    } catch {
      showNotification('خطا در حذف ردیف آمار حجم.', 'error');
    }
  };

  const handleBatchDeleteMiningVolumes = async (ids: string[]): Promise<void> => {
    try {
      const res = await api.batchDeleteMiningVolumes(ids);
      if (res.success) {
        const idSet = new Set(ids);
        setMiningVolumes(prev => prev.filter(v => !idSet.has(v.id)));
        if (firebaseUser?.emailVerified) {
          deleteIdsFromFirestore('miningVolumes', ids).catch(() => {});
        }
        refreshDbStatusAsync();
        triggerGitHubAutoSync();
        showNotification('ردیف‌های انتخاب‌شده آمار حجم حذف شدند.');
      }
    } catch {
      showNotification('خطا در حذف گروهی آمار حجم.', 'error');
    }
  };

  const handleDeleteAllMiningVolumes = async (): Promise<void> => {
    try {
      const existingIds = miningVolumes.map(v => v.id);
      const res = await api.deleteAllMiningVolumes();
      if (res.success) {
        setMiningVolumes([]);
        if (firebaseUser?.emailVerified && existingIds.length > 0) {
          deleteIdsFromFirestore('miningVolumes', existingIds).catch(() => {});
        }
        refreshDbStatusAsync();
        triggerGitHubAutoSync();
        showNotification('کلیه آمار حجم عملیات پاکسازی شد.');
      }
    } catch {
      showNotification('خطا در پاکسازی آمار حجم.', 'error');
    }
  };

  const handleSaveMiningMachinery = async (record: Partial<MiningMachineryRecord>): Promise<{ success: boolean; message?: string }> => {
    try {
      const res = await api.saveMiningMachinery(record);
      if (res.success) {
        if (firebaseUser?.emailVerified && res.data) {
          syncSingleRecordToFirestore('miningMachinery', res.data).catch(() => {});
        }
        setMiningMachinery(await api.getMiningMachinery());
        refreshDbStatusAsync();
        triggerGitHubAutoSync();
        showNotification(res.message || 'وضعیت دستگاه و تعمیرگاه ثبت شد.');
        return { success: true, message: res.message };
      }
      showNotification(res.message || 'خطا در ثبت اطلاعات دستگاه.', 'error');
      return { success: false, message: res.message };
    } catch {
      showNotification('خطا در ثبت اطلاعات دستگاه.', 'error');
      return { success: false, message: 'خطای شبکه' };
    }
  };

  const handleBatchImportMiningMachinery = async (items: any[]): Promise<{ success: boolean; message?: string }> => {
    try {
      const res = await api.batchImportMiningMachinery(items);
      if (res.success) {
        const nowStr = new Date().toLocaleDateString('fa-IR');
        setMiningMachinery((prev) => {
          const next = [...prev];
          const idxMap = new Map<string, number>();
          next.forEach((m, idx) => {
            const mc = toEnglishDigits(m.machineCode || '').trim();
            if (mc) idxMap.set(mc, idx);
          });
          items.forEach((row, i) => {
            const machineCode = toEnglishDigits(optVal(row, 'machineCode', 'کد دستگاه / پلاک', 'کد دستگاه', 'پلاک تجهیزات', 'کد') || '').trim();
            const machineName = String(optVal(row, 'machineName', 'نام و مدل دستگاه', 'نام دستگاه', 'مدل') || '').trim();
            if (!machineCode || !machineName) return;
            const rawStatus = String(optVal(row, 'status', 'وضعیت دستگاه', 'وضعیت عملیاتی', 'وضعیت') || 'آماده به کار').trim();
            const status =
              rawStatus.includes('خراب') || rawStatus.includes('تعمیرگاه')
                ? 'خراب / در تعمیرگاه'
                : rawStatus.includes('قطعه')
                ? 'در انتظار قطعه'
                : rawStatus.includes('سرویس')
                ? 'سرویس دوره‌ای'
                : 'آماده به کار';
            const existingIdx = idxMap.get(machineCode);
            const rec: MiningMachineryRecord = {
              id: existingIdx !== undefined ? next[existingIdx].id : `opt_mm_${Date.now()}_${i}`,
              machineCode,
              machineName,
              machineType: String(optVal(row, 'machineType', 'نوع ماشین‌آلات', 'نوع تجهیز', 'نوع') || 'تجهیز معدنی').trim(),
              unitName: String(optVal(row, 'unitName', 'واحد مستقر / بهره‌بردار', 'واحد مستقر', 'واحد معدن', 'واحد') || 'تعمیرگاه و ماشین‌آلات سنگین').trim(),
              status,
              issueDescription: String(optVal(row, 'issueDescription', 'شرح خرابی / وضعیت تعمیر', 'شرح خرابی', 'علت توقف') || '').trim(),
              stoppedSince: toEnglishDigits(optVal(row, 'stoppedSince', 'تاریخ توقف / ورود به تعمیرگاه', 'تاریخ توقف', 'شروع توقف') || '-').trim(),
              estimatedReadyDate: toEnglishDigits(optVal(row, 'estimatedReadyDate', 'تاریخ تخمینی آماده‌به‌کار', 'تخمین آماده‌به‌کار', 'تاریخ تحویل') || '-').trim(),
              operatorName: String(optVal(row, 'operatorName', 'اپراتور / مسئول تعمیر', 'مسئول / اپراتور', 'اپراتور') || '').trim(),
              notes: String(optVal(row, 'notes', 'توضیحات', 'یادداشت') || '').trim(),
              ...buildEditorStamp(currentUser),
            };
            if (existingIdx !== undefined) next[existingIdx] = rec;
            else {
              idxMap.set(machineCode, next.length);
              next.push(rec);
            }
          });
          return next;
        });
        void afterUploadRefresh('miningMachinery', { silentBg: true });
        scheduleMirrorSnapshot();
        showNotification(res.message || 'لیست ماشین‌آلات از اکسل وارد شد.');
        return { success: true, message: res.message };
      }
      if (Number(res?.data?.partialSaved || 0) > 0) {
        void afterUploadRefresh('miningMachinery', { silentBg: true });
      }
      showNotification(res.message || 'خطا در ورود اکسل ماشین‌آلات.', 'error');
      return { success: false, message: res.message };
    } catch (e: any) {
      const msg = e?.message || 'خطا در ورود اکسل ماشین‌آلات.';
      showNotification(msg, 'error');
      return { success: false, message: msg };
    }
  };

  const handleDeleteMiningMachinery = async (id: string): Promise<void> => {
    try {
      const res = await api.deleteMiningMachinery(id);
      if (res.success) {
        setMiningMachinery(prev => prev.filter(m => m.id !== id));
        if (firebaseUser?.emailVerified) {
          deleteSingleFromFirestore('miningMachinery', id).catch(() => {});
        }
        refreshDbStatusAsync();
        triggerGitHubAutoSync();
        showNotification('دستگاه از لیست ناوگان حذف شد.');
      }
    } catch {
      showNotification('خطا در حذف دستگاه.', 'error');
    }
  };

  const handleBatchDeleteMiningMachinery = async (ids: string[]): Promise<void> => {
    try {
      const res = await api.batchDeleteMiningMachinery(ids);
      if (res.success) {
        const idSet = new Set(ids);
        setMiningMachinery(prev => prev.filter(m => !idSet.has(m.id)));
        if (firebaseUser?.emailVerified) {
          deleteIdsFromFirestore('miningMachinery', ids).catch(() => {});
        }
        refreshDbStatusAsync();
        triggerGitHubAutoSync();
        showNotification('دستگاه‌های انتخاب‌شده حذف شدند.');
      }
    } catch {
      showNotification('خطا در حذف گروهی ماشین‌آلات.', 'error');
    }
  };

  const handleDeleteAllMiningMachinery = async (): Promise<void> => {
    try {
      const existingIds = miningMachinery.map(m => m.id);
      const res = await api.deleteAllMiningMachinery();
      if (res.success) {
        setMiningMachinery([]);
        if (firebaseUser?.emailVerified && existingIds.length > 0) {
          deleteIdsFromFirestore('miningMachinery', existingIds).catch(() => {});
        }
        refreshDbStatusAsync();
        triggerGitHubAutoSync();
        showNotification('کلیه لیست ماشین‌آلات و تعمیرگاه پاکسازی شد.');
      }
    } catch {
      showNotification('خطا در پاکسازی جدول ماشین‌آلات.', 'error');
    }
  };

  // Per-Unit Operational Reports Handlers (دیسپچینگ، تعمیرگاه و کلیه واحدهای معدن)
  const handleSaveUnitReport = async (record: Partial<UnitOperationalReport>): Promise<{ success: boolean; message?: string }> => {
    try {
      const res = await api.saveUnitReport(record);
      if (res.success) {
        if (firebaseUser?.emailVerified && res.data) {
          syncSingleRecordToFirestore('unitReports', res.data).catch(() => {});
        }
        setUnitReports(await api.getUnitReports());
        refreshDbStatusAsync();
        triggerGitHubAutoSync();
        showNotification(res.message || 'گزارش عملیاتی واحد با موفقیت در دیتابیس ثبت شد.');
        return { success: true, message: res.message };
      }
      showNotification(res.message || 'خطا در ثبت گزارش واحد.', 'error');
      return { success: false, message: res.message };
    } catch {
      showNotification('خطا در ثبت گزارش واحد.', 'error');
      return { success: false, message: 'خطای شبکه' };
    }
  };

  const handleBatchImportUnitReports = async (items: any[]): Promise<{ success: boolean; message?: string }> => {
    try {
      const res = await api.batchImportUnitReports({ items });
      if (res.success) {
        const nowStr = new Date().toLocaleDateString('fa-IR');
        setUnitReports((prev) => {
          const next = [...prev];
          const idxMap = new Map<string, number>();
          next.forEach((r, idx) => {
            idxMap.set(`${toEnglishDigits(r.period || '').trim()}__${optNorm(r.unitName)}__${optNorm(r.metricName)}`, idx);
          });
          items.forEach((row, i) => {
            if (!row || typeof row !== 'object') return;
            const unitName = String(optVal(row, 'unitName', 'نام واحد عملیاتی', 'واحد عملیاتی معدن', 'نام واحد', 'واحد', 'بخش') || '').trim();
            const rawP = optVal(row, 'period', 'دوره (سال-ماه)', 'دوره', 'سال-ماه', 'سال/ماه');
            const period = parseYearMonthToPeriod(rawP, '1403-08');
            const metricName = String(optVal(row, 'metricName', 'عنوان شاخص / موضوع فعالیت', 'عنوان شاخص / فعالیت', 'شرح شاخص', 'فعالیت', 'عنوان', 'موضوع') || '').trim();
            if (!unitName || !metricName) return;
            const k = `${period}__${optNorm(unitName)}__${optNorm(metricName)}`;
            const existingIdx = idxMap.get(k);
            const rec: UnitOperationalReport = {
              id: existingIdx !== undefined ? next[existingIdx].id : `opt_ur_${Date.now()}_${i}`,
              period,
              unitName,
              reportCategory: String(optVal(row, 'reportCategory', 'دسته‌بندی / نوع گزارش', 'دسته‌بندی گزارش', 'نوع گزارش', 'گروه فعالیت') || 'گزارش عملیاتی واحد').trim(),
              metricName,
              actualValue: optNum(optVal(row, 'actualValue', 'مقدار محقق‌شده ماه', 'مقدار محقق‌شده', 'عملکرد ماه جاری', 'عملکرد', 'مقدار', 'مقدار فعلی')),
              previousValue: optNum(optVal(row, 'previousValue', 'مقدار ماه قبل', 'عملکرد ماه قبل', 'دوره قبل')),
              targetValue: optNum(optVal(row, 'targetValue', 'هدف / برنامه ماه', 'هدف / برنامه', 'برنامه ماه', 'هدف')),
              unitLabel: String(optVal(row, 'unitLabel', 'واحد سنجش (یکا)', 'واحد اندازه‌گیری', 'واحد اندازه گیری', 'یکا') || 'عدد').trim(),
              status: String(optVal(row, 'status', 'وضعیت / ارزیابی', 'وضعیت گزارش', 'وضعیت') || 'تایید شده').trim(),
              submittedBy: String(optVal(row, 'submittedBy', 'ثبت‌کننده / سرپرست واحد', 'ثبت‌کننده / مسئول واحد', 'مسئول واحد', 'ثبت‌کننده') || currentUser?.fullName || '').trim(),
              notes: String(optVal(row, 'notes', 'توضیحات / تحلیل واحد', 'توضیحات', 'یادداشت') || '').trim(),
              rawFields: row.rawFields || row,
              ...buildEditorStamp(currentUser),
            };
            if (existingIdx !== undefined) next[existingIdx] = rec;
            else {
              idxMap.set(k, next.length);
              next.push(rec);
            }
          });
          return next;
        });
        void afterUploadRefresh('unitReports', { silentBg: true });
        scheduleMirrorSnapshot();
        showNotification(res.message || 'گزارش اکسل واحد با موفقیت بارگذاری و به داشبورد مدیرعامل ارسال شد.');
        return { success: true, message: res.message };
      }
      if (Number(res?.data?.partialSaved || 0) > 0) {
        void afterUploadRefresh('unitReports', { silentBg: true });
      }
      showNotification(res.message || 'خطا در ورود اکسل گزارش واحد.', 'error');
      return { success: false, message: res.message };
    } catch (e: any) {
      const msg = e?.message || 'خطا در ورود اکسل گزارش واحد.';
      showNotification(msg, 'error');
      return { success: false, message: msg };
    }
  };

  const handleDeleteUnitReport = async (id: string): Promise<void> => {
    try {
      const res = await api.deleteUnitReport(id);
      if (res.success) {
        setUnitReports(prev => prev.filter(r => r.id !== id));
        if (firebaseUser?.emailVerified) {
          deleteSingleFromFirestore('unitReports', id).catch(() => {});
        }
        refreshDbStatusAsync();
        triggerGitHubAutoSync();
        showNotification('ردیف گزارش عملیاتی واحد حذف شد.');
      }
    } catch {
      showNotification('خطا در حذف گزارش واحد.', 'error');
    }
  };

  const handleBatchDeleteUnitReports = async (ids: string[]): Promise<void> => {
    try {
      const res = await api.batchDeleteUnitReports(ids);
      if (res.success) {
        const idSet = new Set(ids);
        setUnitReports(prev => prev.filter(r => !idSet.has(r.id)));
        if (firebaseUser?.emailVerified) {
          deleteIdsFromFirestore('unitReports', ids).catch(() => {});
        }
        refreshDbStatusAsync();
        triggerGitHubAutoSync();
        showNotification('ردیف‌های انتخاب‌شده گزارش واحد حذف شدند.');
      }
    } catch {
      showNotification('خطا در حذف گروهی گزارش‌های واحد.', 'error');
    }
  };

  const handleDeleteAllUnitReports = async (): Promise<void> => {
    try {
      const existingIds = unitReports.map(r => r.id);
      const res = await api.deleteAllUnitReports();
      if (res.success) {
        setUnitReports([]);
        if (firebaseUser?.emailVerified && existingIds.length > 0) {
          deleteIdsFromFirestore('unitReports', existingIds).catch(() => {});
        }
        refreshDbStatusAsync();
        triggerGitHubAutoSync();
        showNotification('کلیه گزارش‌های عملیاتی واحدها پاکسازی شد.');
      }
    } catch {
      showNotification('خطا در پاکسازی گزارش‌های واحدها.', 'error');
    }
  };

  // Database tools
  const handleRestoreBackup = async (
    backupData: any,
    onProgress?: (info: { stage: string; doneRows: number; totalRows: number }) => void
  ): Promise<boolean> => {
    try {
      const res = await api.restoreDatabase(backupData, onProgress);
      if (res.success) {
        showNotification('پایگاه داده با موفقیت بازگردانی شد.');
        await loadAllData();
        mirrorSnapshotInBackground();
        return true;
      } else {
        showNotification(res.message || 'خطا در بازیابی دیتابیس.', 'error');
        return false;
      }
    } catch (e) {
      showNotification('خطا در بازیابی.', 'error');
      return false;
    }
  };

  const handleResetDemo = async (): Promise<boolean> => {
    try {
      const res = await api.resetDemo();
      if (res.success) {
        showNotification('اطلاعات پیش‌فرض دمو بازنشانی گردید.');
        await loadAllData();
        return true;
      }
      return false;
    } catch (e) {
      showNotification('خطا در بازنشانی.', 'error');
      return false;
    }
  };

  // If not logged in, show Login Screen
  if (!currentUser) {
    return <LoginScreen onLoginSuccess={handleLoginSuccess} />;
  }

  // Permissions check
  const isSuperAdmin = currentUser.role === 'super_admin' || currentUser.username === 'javadabadiyan';
  const isCeoExec = isCeoExecutiveUser(currentUser);
  const userPerms = isSuperAdmin ? getFullAdminPermissions() : normalizePermissions(currentUser.permissions);

  const canManagePersonnel = isSuperAdmin || (userPerms.personnel.create || userPerms.personnel.edit);
  const canManageKaraneh = isSuperAdmin || (userPerms.karaneh.create || userPerms.karaneh.edit);
  const canManagePayroll = isSuperAdmin || (userPerms.payroll.create || userPerms.payroll.edit);
  const canManageJobGroups = isSuperAdmin || (userPerms.jobGroups.create || userPerms.jobGroups.edit);
  const canManageCommitments = isSuperAdmin || (userPerms.commitments.create || userPerms.commitments.edit);

  return (
    <div className="min-h-[100dvh] bg-slate-50 flex flex-col font-sans overflow-x-hidden">
      
      {/* Top Navbar */}
      <Navbar
        currentUser={currentUser}
        activeTab={activeTab}
        onSelectTab={setActiveTab}
        onLogout={handleLogout}
        onOpenDatabaseModal={() => setActiveTab('database')}
        onOpenChangePassword={() => {
          setPwdForm({
            currentPassword: '',
            newPassword: '',
            confirmPassword: '',
            showCur: false,
            showNew: false,
            loading: false,
            error: '',
          });
          setIsChangePasswordOpen(true);
        }}
      />

      {/* Responsive Toast Notification */}
      {notification && (
        <div className="fixed bottom-3 left-3 right-3 sm:right-auto sm:left-5 sm:max-w-lg z-50 transition-all no-print">
          <div className={`p-3.5 sm:p-4 rounded-xl shadow-lg border flex items-center justify-between gap-3 text-xs font-bold ${
            notification.type === 'success'
              ? 'bg-slate-900 text-white border-slate-700'
              : 'bg-red-600 text-white border-red-700'
          }`}>
            <div className="flex items-center gap-2.5 min-w-0">
              {notification.type === 'success' ? (
                <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
              ) : (
                <AlertCircle className="w-4 h-4 text-white shrink-0" />
              )}
              <span className="leading-relaxed break-words">{notification.message}</span>
            </div>
            <button
              type="button"
              onClick={() => setNotification(null)}
              aria-label="بستن پیام"
              className="p-1 text-slate-300 hover:text-white shrink-0 cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>
      )}

      {/* Main Content Area */}
      <main className="flex-1 w-full max-w-[1560px] mx-auto px-2.5 sm:px-5 lg:px-6 py-4 sm:py-6 min-w-0">
        {syncingData && (
          <div className="mb-3 px-3.5 py-2 rounded-xl bg-indigo-50 border border-indigo-100 flex items-center justify-between gap-2 text-xs text-indigo-700 font-semibold">
            <div className="flex items-center gap-2">
              <div className="w-3.5 h-3.5 border-2 border-indigo-600 border-t-transparent rounded-full animate-spin shrink-0"></div>
              <span>در حال دریافت اطلاعات ....</span>
            </div>
          </div>
        )}

        {syncError && !syncingData && (
          <div className="mb-3 px-3.5 py-2.5 rounded-xl bg-amber-50 border border-amber-200 flex flex-wrap items-center justify-between gap-2 text-xs text-amber-800 font-semibold">
            <span>{syncError}</span>
            <button
              type="button"
              onClick={() => loadAllData({ force: true })}
              className="px-3 py-1.5 rounded-lg bg-amber-600 hover:bg-amber-700 text-white font-bold transition cursor-pointer"
            >
              تلاش مجدد دریافت اطلاعات
            </button>
          </div>
        )}

        <Suspense
          fallback={
            <div className="py-12 text-center text-xs text-slate-500 font-semibold">
              در حال باز کردن صفحه...
            </div>
          }
        >
            {activeTab === 'dashboard' && (
              <DashboardOverview
                personnel={personnelList}
                karaneh={karanehList}
                commitments={commitments}
                dbStatus={dbStatus}
                isAdmin={isSuperAdmin}
                canViewDashboardStats={isSuperAdmin || Boolean(userPerms.system?.dashboardStats)}
                canViewSmartDashboard={isSuperAdmin || Boolean(userPerms.smartDashboard?.view)}
                canViewCeoDashboard={isSuperAdmin || Boolean(userPerms.ceoDashboard?.view)}
                canViewHrManager={isSuperAdmin || Boolean(userPerms.hrManager?.view)}
                canViewUnitOperations={isSuperAdmin || Boolean(userPerms.unitOperations?.view)}
                canViewPersonnel={isSuperAdmin || Boolean(userPerms.personnel?.view)}
                canCreatePersonnel={isSuperAdmin || Boolean(userPerms.personnel?.create)}
                canViewKaraneh={isSuperAdmin || Boolean(userPerms.karaneh?.view)}
                canImportKaraneh={isSuperAdmin || Boolean(userPerms.karaneh?.importExcel)}
                canViewFinalKaraneh={isSuperAdmin || Boolean(userPerms.finalKaraneh?.view)}
                canViewCommitments={isSuperAdmin || Boolean(userPerms.commitments?.view)}
                canViewJobGroups={isSuperAdmin || Boolean(userPerms.jobGroups?.view)}
                canViewPayroll={isSuperAdmin || Boolean(userPerms.payroll?.view)}
                canViewUsers={isSuperAdmin || Boolean(userPerms.users?.view)}
                canViewSecurityLogs={isSuperAdmin || Boolean(userPerms.system?.securityLogs)}
                canBackupDatabase={isSuperAdmin || Boolean(userPerms.system?.backupDatabase)}
                canRestoreDatabase={isSuperAdmin || Boolean(userPerms.system?.restoreDatabase)}
                unitOperationsTargetTab={getFirstAccessibleUnitTab(userPerms, isSuperAdmin)}
                onNavigate={setActiveTab}
                onOpenAddPersonnel={() => setActiveTab('personnel')}
                onOpenUploadKaraneh={() => setActiveTab('karaneh')}
              />
            )}

            {activeTab === 'smart-dashboard' && (
              (isSuperAdmin || userPerms.smartDashboard?.view) ? (
                <SmartPersonnelDashboard
                  personnel={personnelList}
                  jobGroups={jobGroups}
                  jobClassifications={jobClassifications}
                  commitments={commitments}
                  karanehList={karanehList}
                  payrollList={payrollList}
                  granularPermissions={userPerms.smartDashboard}
                  isSuperAdmin={isSuperAdmin}
                />
              ) : (
                <div className="bg-white p-8 rounded-2xl border border-slate-200 text-center text-xs text-slate-600 space-y-2">
                  <div className="font-bold text-slate-800 text-sm">عدم دسترسی به داشبورد گزارش‌گیری هوشمند</div>
                  <p>مجوز مشاهده نمودارها و گزارش‌های هوشمند پرسنل برای نقش کاربری شما فعال نشده است.</p>
                </div>
              )
            )}

            {activeTab === 'ceo-dashboard' && (
              (isSuperAdmin || isCeoExec || userPerms.ceoDashboard?.view) ? (
                <CeoDashboardModule
                  users={users}
                  currentUser={currentUser}
                  ceoProfile={ceoProfile}
                  personnel={personnelList}
                  karanehList={karanehList}
                  payrollList={payrollList}
                  jobGroups={jobGroups}
                  jobClassifications={jobClassifications}
                  commitments={commitments}
                  miningVolumes={miningVolumes}
                  miningMachinery={miningMachinery}
                  unitReports={unitReports}
                  granularPermissions={userPerms.ceoDashboard}
                  isSuperAdmin={isSuperAdmin}
                />
              ) : (
                <div className="bg-white p-8 rounded-2xl border border-slate-200 text-center text-xs text-slate-600 space-y-2">
                  <div className="font-bold text-slate-800 text-sm">دسترسی اختصاصی مدیر عامل</div>
                  <p>مجوز مشاهده داشبورد راهبردی مدیر عامل شرکت نگین پرتو نصر برای حساب کاربری شما تعریف نشده است.</p>
                </div>
              )
            )}

            {activeTab === 'hr-manager' && (
              (isSuperAdmin || userPerms.hrManager?.view) ? (
                <HrManagerDashboard
                  personnel={personnelList}
                  karanehList={karanehList}
                  payrollList={payrollList}
                  jobGroups={jobGroups}
                  jobClassifications={jobClassifications}
                  commitments={commitments}
                  granularPermissions={userPerms.hrManager}
                  isSuperAdmin={isSuperAdmin}
                />
              ) : (
                <div className="bg-white p-8 rounded-2xl border border-slate-200 text-center text-xs text-slate-600 space-y-2">
                  <div className="font-bold text-slate-800 text-sm">عدم دسترسی به داشبورد مدیر منابع انسانی</div>
                  <p>مجوز مشاهده آنالیزها و گزارش‌های جامع مدیر منابع انسانی برای حساب کاربری شما فعال نشده است.</p>
                </div>
              )
            )}

            {isUnitOperationsTabId(activeTab) && (
              (isSuperAdmin || isCeoExec || isUnitTabPermitted(activeTab, userPerms, isSuperAdmin)) ? (
                <UnitOperationsModule
                  activeUnitTab={activeTab}
                  currentUser={currentUser}
                  miningVolumes={miningVolumes}
                  miningMachinery={miningMachinery}
                  unitReports={unitReports}
                  granularPermissions={userPerms.unitOperations}
                  isSuperAdmin={isSuperAdmin}
                  onSaveVolume={handleSaveMiningVolume}
                  onBatchImportVolumes={handleBatchImportMiningVolumes}
                  onDeleteVolume={handleDeleteMiningVolume}
                  onBatchDeleteVolumes={handleBatchDeleteMiningVolumes}
                  onDeleteAllVolumes={handleDeleteAllMiningVolumes}
                  onSaveMachinery={handleSaveMiningMachinery}
                  onBatchImportMachinery={handleBatchImportMiningMachinery}
                  onDeleteMachinery={handleDeleteMiningMachinery}
                  onBatchDeleteMachinery={handleBatchDeleteMiningMachinery}
                  onDeleteAllMachinery={handleDeleteAllMiningMachinery}
                  onSaveUnitReport={handleSaveUnitReport}
                  onBatchImportUnitReports={handleBatchImportUnitReports}
                  onDeleteUnitReport={handleDeleteUnitReport}
                  onBatchDeleteUnitReports={handleBatchDeleteUnitReports}
                  onDeleteAllUnitReports={handleDeleteAllUnitReports}
                  onRefreshData={() => handleManualRefreshData('unitOperations')}
                  isRefreshing={syncingData}
                />
              ) : (
                <div className="bg-white p-8 rounded-2xl border border-slate-200 text-center text-xs text-slate-600 space-y-2">
                  <div className="font-bold text-slate-800 text-sm">عدم دسترسی به پنل عملیات واحدهای معدن</div>
                  <p>مجوز مشاهده و بارگذاری اطلاعات واحدهای عملیاتی، دیسپچینگ و تعمیرگاه برای حساب کاربری شما فعال نشده است.</p>
                </div>
              )
            )}

            {activeTab === 'personnel' && (
              (isSuperAdmin || userPerms.personnel.view) ? (
                <PersonnelModule
                  personnelList={personnelList}
                  jobGroups={jobGroups}
                  onSavePersonnel={handleSavePersonnel}
                  onDeletePersonnel={handleDeletePersonnel}
                  onBatchDeletePersonnel={handleBatchDeletePersonnel}
                  onDeleteAllPersonnel={handleDeleteAllPersonnel}
                  onBatchImportPersonnel={handleBatchImportPersonnel}
                  onBatchImportRelatives={handleBatchImportRelatives}
                  onDeleteAllRelatives={handleDeleteAllRelatives}
                  canManage={canManagePersonnel}
                  canExport={isSuperAdmin || Boolean(userPerms.personnel.exportExcel)}
                  canImport={isSuperAdmin || Boolean(userPerms.personnel.importExcel)}
                  granularPermissions={userPerms.personnel}
                  onRefreshData={() => handleManualRefreshData('personnel')}
                  isRefreshing={syncingData}
                />
              ) : (
                <div className="bg-white p-8 rounded-2xl border border-slate-200 text-center text-xs text-slate-600 space-y-2">
                  <div className="font-bold text-slate-800 text-sm">عدم دسترسی به ماژول پرونده پرسنلی</div>
                  <p>مجوز مشاهده پرونده‌های پرسنلی برای نقش کاربری شما فعال نشده است.</p>
                </div>
              )
            )}

            {activeTab === 'karaneh' && (
              (isSuperAdmin || userPerms.karaneh.view) ? (
                <KaranehModule
                  personnelList={personnelList.length > 0 ? personnelList : karanehUnitPersonnel}
                  karanehList={karanehList}
                  onSaveKaraneh={handleSaveKaraneh}
                  onDeleteKaraneh={handleDeleteKaraneh}
                  onBatchDeleteKaraneh={handleBatchDeleteKaraneh}
                  onDeleteAllKaraneh={handleDeleteAllKaraneh}
                  onBatchImportKaraneh={handleBatchImportKaraneh}
                  onSubmitKaraneh={handleSubmitKaraneh}
                  canManage={canManageKaraneh}
                  canExport={isSuperAdmin || Boolean(userPerms.karaneh.exportExcel)}
                  canImport={isSuperAdmin || Boolean(userPerms.karaneh.importExcel)}
                  granularPermissions={userPerms.karaneh}
                  userPermissions={userPerms}
                  currentUser={currentUser}
                  isAdmin={isSuperAdmin}
                  onRefreshData={() => handleManualRefreshData('karaneh')}
                  isRefreshing={syncingData}
                />
              ) : (
                <div className="bg-white p-8 rounded-2xl border border-slate-200 text-center text-xs text-slate-600 space-y-2">
                  <div className="font-bold text-slate-800 text-sm">عدم دسترسی به سامانه کارانه</div>
                  <p>مجوز مشاهده و تحلیل کارانه پرسنل برای شما تعریف نشده است.</p>
                </div>
              )
            )}

            {activeTab === 'final-karaneh' && (
              (isSuperAdmin || userPerms.finalKaraneh?.view) ? (
                <FinalKaranehModule
                  karanehList={karanehList}
                  personnelList={personnelList.length > 0 ? personnelList : karanehUnitPersonnel}
                  onSaveKaraneh={handleSaveKaraneh}
                  onDeleteKaraneh={handleDeleteKaraneh}
                  onBatchDeleteKaraneh={handleBatchDeleteKaraneh}
                  onDeleteAllKaraneh={handleDeleteAllKaraneh}
                  onReopenKaraneh={handleReopenKaraneh}
                  canEdit={isSuperAdmin || Boolean(userPerms.finalKaraneh?.edit)}
                  canDelete={isSuperAdmin || Boolean(userPerms.finalKaraneh?.delete)}
                  canDeleteAll={isSuperAdmin || Boolean(userPerms.finalKaraneh?.deleteAll)}
                  canExportExcel={isSuperAdmin || Boolean(userPerms.finalKaraneh?.exportExcel)}
                  onRefreshData={() => handleManualRefreshData('karaneh')}
                  isRefreshing={syncingData}
                />
              ) : (
                <div className="bg-white p-8 rounded-2xl border border-slate-200 text-center text-xs text-slate-600 space-y-2">
                  <div className="font-bold text-slate-800 text-sm">عدم دسترسی به کارانه نهایی ارسالی</div>
                  <p>مجوز مشاهده کارانه نهایی ارسالی واحدها برای حساب کاربری شما فعال نشده است.</p>
                </div>
              )
            )}

            {activeTab === 'payroll' && (
              (isSuperAdmin || userPerms.payroll.view) ? (
                <PayrollModule
                  payrollList={payrollList}
                  personnelList={personnelList}
                  onBatchImportPayroll={handleBatchImportPayroll}
                  onDeletePayrollRecord={handleDeletePayrollRecord}
                  onBatchDeletePayroll={handleBatchDeletePayroll}
                  onDeleteAllPayroll={handleDeleteAllPayroll}
                  onDeletePayrollPeriod={handleDeletePayrollPeriod}
                  canManage={canManagePayroll}
                  granularPermissions={userPerms.payroll}
                  onRefreshData={() => handleManualRefreshData('payroll')}
                  isRefreshing={syncingData}
                />
              ) : (
                <div className="bg-white p-8 rounded-2xl border border-slate-200 text-center text-xs text-slate-600 space-y-2">
                  <div className="font-bold text-slate-800 text-sm">عدم دسترسی به سامانه حقوق و دستمزد</div>
                  <p>مجوز مشاهده و تحلیل فیش‌های حقوقی برای حساب کاربری شما فعال نشده است.</p>
                </div>
              )
            )}

            {activeTab === 'job-groups' && (
              (isSuperAdmin || userPerms.jobGroups.view) ? (
                <JobGroupsModule
                  jobGroups={jobGroups}
                  classifications={jobClassifications}
                  personnelList={personnelList}
                  onSaveJobGroup={handleSaveJobGroup}
                  onDeleteJobGroup={handleDeleteJobGroup}
                  onBatchDeleteJobGroups={handleBatchDeleteJobGroups}
                  onDeleteAllJobGroups={handleDeleteAllJobGroups}
                  onSaveClassification={handleSaveClassification}
                  onDeleteClassification={handleDeleteClassification}
                  onBatchDeleteClassifications={handleBatchDeleteClassifications}
                  onDeleteAllClassifications={handleDeleteAllClassifications}
                  onBatchImportClassifications={handleBatchImportClassifications}
                  canManage={canManageJobGroups}
                  granularPermissions={userPerms.jobGroups}
                  onRefreshData={() => handleManualRefreshData('jobClassifications')}
                  isRefreshing={syncingData}
                />
              ) : (
                <div className="bg-white p-8 rounded-2xl border border-slate-200 text-center text-xs text-slate-600 space-y-2">
                  <div className="font-bold text-slate-800 text-sm">عدم دسترسی به رتبه‌های شغلی</div>
                  <p>مجوز مشاهده و تنظیم گروه‌های شغلی برای حساب کاربری شما محدود شده است.</p>
                </div>
              )
            )}

            {activeTab === 'commitments' && (
              (isSuperAdmin || userPerms.commitments.view) ? (
                <CommitmentsModule
                  commitments={commitments}
                  personnelList={commitmentsPersonnel.length > personnelList.length ? commitmentsPersonnel : personnelList}
                  onSaveCommitment={handleSaveCommitment}
                  onDeleteCommitment={handleDeleteCommitment}
                  onBatchDeleteCommitments={handleBatchDeleteCommitments}
                  onDeleteAllCommitments={handleDeleteAllCommitments}
                  onBatchImportCommitments={handleBatchImportCommitments}
                  canManage={canManageCommitments}
                  granularPermissions={userPerms.commitments}
                  onRefreshData={() => handleManualRefreshData('commitments')}
                  isRefreshing={syncingData}
                  isLoadingPersonnelDirectory={loadingCommitmentsPersonnel}
                  onReloadPersonnelDirectory={handleReloadCommitmentsPersonnel}
                />
              ) : (
                <div className="bg-white p-8 rounded-2xl border border-slate-200 text-center text-xs text-slate-600 space-y-2">
                  <div className="font-bold text-slate-800 text-sm">عدم دسترسی به اسناد تعهدات</div>
                  <p>مجوز دسترسی به بخش اسناد و تضامین پرسنلی برای شما تعریف نشده است.</p>
                </div>
              )
            )}

            {activeTab === 'tools-payroll-excel' && (
              (isSuperAdmin || (userPerms.tools?.view && userPerms.tools?.payrollExcelConverter)) ? (
                <PayrollExcelConverterModule />
              ) : (
                <div className="bg-white p-8 rounded-2xl border border-slate-200 text-center text-xs text-slate-600 space-y-2">
                  <div className="font-bold text-slate-800 text-sm">عدم دسترسی به ابزار مبدل مقایسه حقوق اکسل</div>
                  <p>مجوز استفاده از بخش ابزارها برای حساب کاربری شما فعال نشده است.</p>
                </div>
              )
            )}

            {activeTab === 'database' && (
              (isSuperAdmin || userPerms.system.backupDatabase || userPerms.system.restoreDatabase) ? (
                <LocalHostDatabaseModule
                  dbStatus={dbStatus}
                  firebaseUserEmail={firebaseUser?.email || null}
                  firebaseSyncing={firebaseSyncing}
                  canBackup={isSuperAdmin || Boolean(userPerms.system.backupDatabase)}
                  canRestore={isSuperAdmin || Boolean(userPerms.system.restoreDatabase)}
                  onConnectGoogleFirebase={handleConnectGoogleFirebase}
                  onSyncToFirestore={handleSyncToFirestore}
                  onPullFromFirestore={handlePullFromFirestore}
                  onRefreshStatus={async () => {
                    const s = await api.getDatabaseStatus();
                    setDbStatus(s);
                  }}
                  onDataReload={() => loadAllData()}
                  onRestoreBackup={handleRestoreBackup}
                  onResetDemo={handleResetDemo}
                />
              ) : (
                <div className="bg-white p-8 rounded-2xl border border-slate-200 text-center text-xs text-slate-600 space-y-2">
                  <div className="font-bold text-slate-800 text-sm">دسترسی محدود شده</div>
                  <p>بخش پشتیبان‌گیری، بازیابی و راهنمای پایگاه داده منحصراً در اختیار کاربران مجاز و مدیر ارشد سامانه است.</p>
                </div>
              )
            )}

            {activeTab === 'users' && (
              (isSuperAdmin || userPerms.users.view || userPerms.system?.securityLogs || isCeoExec) ? (
                <UsersModule
                  users={users}
                  currentUser={currentUser}
                  onSaveUser={handleSaveUser}
                  onDeleteUser={handleDeleteUser}
                  onBatchDeleteUsers={handleBatchDeleteUsers}
                  onDeleteAllUsers={handleDeleteAllUsers}
                  onBatchImportUsers={handleBatchImportUsers}
                  granularPermissions={userPerms.users}
                  canViewUsers={isSuperAdmin || Boolean(userPerms.users?.view)}
                  canViewSecurityLogs={isSuperAdmin || isCeoExec || Boolean(userPerms.system?.securityLogs)}
                  onRefreshData={() => handleManualRefreshData('users')}
                  isRefreshing={syncingData}
                />
              ) : (
                <div className="bg-white p-8 rounded-2xl border border-slate-200 text-center text-xs text-slate-600 space-y-2">
                  <div className="font-bold text-slate-800 text-sm">دسترسی محدود شده</div>
                  <p>مدیریت کاربران، سطوح دسترسی و گزارش امنیت منحصراً در اختیار کاربران مجاز و مدیر ارشد می‌باشد.</p>
                </div>
              )
            )}
          </Suspense>
      </main>

      {/* Footer */}
      <footer className="no-print border-t border-slate-200 bg-white py-3.5 text-center text-xs text-slate-500">
        <div className="max-w-[1560px] mx-auto px-4 text-center font-medium">
          طراحی و کد نویسی جواد آبادیان
        </div>
      </footer>

      {/* Self-Service Change Password Modal */}
      {isChangePasswordOpen && currentUser && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4 no-print">
          <div className="bg-white rounded-t-2xl sm:rounded-2xl border border-slate-200 shadow-2xl w-full max-w-md max-h-[92dvh] overflow-y-auto">
            <div className="px-5 py-4 bg-slate-900 text-white flex items-center justify-between">
              <div className="flex items-center gap-2">
                <KeyRound className="w-5 h-5 text-amber-400" />
                <div>
                  <h3 className="text-sm font-bold">تغییر رمز عبور شخصی</h3>
                  <p className="text-[11px] text-slate-300 mt-0.5">
                    حساب کاربری: {currentUser.fullName} ({currentUser.username})
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setIsChangePasswordOpen(false)}
                className="p-1.5 rounded-lg text-slate-300 hover:text-white hover:bg-white/10 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form
              onSubmit={async (e) => {
                e.preventDefault();
                const cur = pwdForm.currentPassword;
                const next = pwdForm.newPassword;
                const conf = pwdForm.confirmPassword;
                if (!cur.trim()) {
                  setPwdForm((p) => ({ ...p, error: 'لطفاً رمز عبور فعلی خود را وارد کنید.' }));
                  return;
                }
                if (next.length < 6) {
                  setPwdForm((p) => ({ ...p, error: 'رمز عبور جدید باید حداقل ۶ کاراکتر باشد.' }));
                  return;
                }
                if (next !== conf) {
                  setPwdForm((p) => ({ ...p, error: 'رمز عبور جدید و تکرار آن یکسان نیستند.' }));
                  return;
                }
                if (cur === next) {
                  setPwdForm((p) => ({ ...p, error: 'رمز عبور جدید باید با رمز عبور فعلی متفاوت باشد.' }));
                  return;
                }
                setPwdForm((p) => ({ ...p, loading: true, error: '' }));
                try {
                  const res = await api.changeOwnPassword(cur, next);
                  if (res && res.success) {
                    setIsChangePasswordOpen(false);
                    showNotification('رمز عبور شما با موفقیت تغییر یافت و در پایگاه داده ثبت شد.');
                  } else {
                    setPwdForm((p) => ({
                      ...p,
                      loading: false,
                      error: res?.message || 'خطا در تغییر رمز عبور. رمز عبور فعلی را بررسی کنید.',
                    }));
                  }
                } catch (err: any) {
                  setPwdForm((p) => ({
                    ...p,
                    loading: false,
                    error: err?.message || 'خطا در برقراری ارتباط با سرور برای تغییر رمز عبور.',
                  }));
                }
              }}
              className="p-5 space-y-4 text-right"
            >
              {pwdForm.error && (
                <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-800 text-xs font-semibold flex items-center gap-2">
                  <AlertCircle className="w-4 h-4 shrink-0 text-rose-600" />
                  <span>{pwdForm.error}</span>
                </div>
              )}

              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1.5">رمز عبور فعلی</label>
                <div className="relative">
                  <Lock className="w-4 h-4 text-slate-400 absolute right-3 top-1/2 -translate-y-1/2" />
                  <input
                    type={pwdForm.showCur ? 'text' : 'password'}
                    value={pwdForm.currentPassword}
                    onChange={(e) => setPwdForm((p) => ({ ...p, currentPassword: e.target.value, error: '' }))}
                    placeholder="رمز عبور فعلی خود را وارد کنید"
                    className="w-full pr-9 pl-9 py-2.5 text-xs border border-slate-300 rounded-xl focus:ring-2 focus:ring-indigo-500 focus:border-indigo-500 outline-none"
                    autoComplete="current-password"
                  />
                  <button
                    type="button"
                    onClick={() => setPwdForm((p) => ({ ...p, showCur: !p.showCur }))}
                    className="absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700 cursor-pointer"
                  >
                    {pwdForm.showCur ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1.5">رمز عبور جدید (حداقل ۶ کاراکتر)</label>
                <div className="relative">
                  <KeyRound className="w-4 h-4 text-slate-400 absolute right-3 top-1/2 -translate-y-1/2" />
                  <input
                    type={pwdForm.showNew ? 'text' : 'password'}
                    value={pwdForm.newPassword}
                    onChange={(e) => setPwdForm((p) => ({ ...p, newPassword: e.target.value, error: '' }))}
                    placeholder="رمز عبور جدید"
                    className="w-full pr-9 pl-9 py-2.5 text-xs border border-slate-300 rounded-xl focus:ring-2 focus:ring-indigo-500 focus:border-indigo-500 outline-none"
                    autoComplete="new-password"
                  />
                  <button
                    type="button"
                    onClick={() => setPwdForm((p) => ({ ...p, showNew: !p.showNew }))}
                    className="absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700 cursor-pointer"
                  >
                    {pwdForm.showNew ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1.5">تکرار رمز عبور جدید</label>
                <div className="relative">
                  <KeyRound className="w-4 h-4 text-slate-400 absolute right-3 top-1/2 -translate-y-1/2" />
                  <input
                    type={pwdForm.showNew ? 'text' : 'password'}
                    value={pwdForm.confirmPassword}
                    onChange={(e) => setPwdForm((p) => ({ ...p, confirmPassword: e.target.value, error: '' }))}
                    placeholder="تکرار رمز عبور جدید"
                    className="w-full pr-9 pl-3 py-2.5 text-xs border border-slate-300 rounded-xl focus:ring-2 focus:ring-indigo-500 focus:border-indigo-500 outline-none"
                    autoComplete="new-password"
                  />
                </div>
              </div>

              <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setIsChangePasswordOpen(false)}
                  disabled={pwdForm.loading}
                  className="px-4 py-2 text-xs font-bold text-slate-600 bg-slate-100 hover:bg-slate-200 rounded-xl transition-colors cursor-pointer"
                >
                  انصراف
                </button>
                <button
                  type="submit"
                  disabled={pwdForm.loading}
                  className="px-5 py-2 text-xs font-bold text-white bg-indigo-600 hover:bg-indigo-700 disabled:opacity-60 rounded-xl transition-colors cursor-pointer"
                >
                  {pwdForm.loading ? 'در حال ذخیره...' : 'ذخیره رمز عبور جدید'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

    </div>
  );
}
