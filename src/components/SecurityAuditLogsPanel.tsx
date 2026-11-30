import React, { useState, useEffect, useMemo } from 'react';
import {
  ShieldCheck,
  Search,
  RefreshCw,
  FileSpreadsheet,
  ChevronDown,
  ChevronUp,
  ChevronRight,
  ChevronLeft,
  AlertCircle,
  Clock,
  Users,
  Activity,
  FileEdit,
  LogIn,
  DatabaseZap,
  Calendar,
  Printer,
} from 'lucide-react';
import * as XLSX from 'xlsx';
import { SecurityAuditLog, User, AuditActionType } from '../types';
import { api } from '../services/api';
import { toPersianDigits } from '../utils/persian';
import { splitIranDateAndTime } from '../utils/audit';

interface SecurityAuditLogsPanelProps {
  users: User[];
}

const MODULE_LABELS: Record<string, string> = {
  auth: 'ورود و نشست امنیتی',
  users: 'کاربران و سطوح دسترسی',
  personnel: 'پرونده پرسنلی',
  relatives: 'بستگان و عائله',
  karaneh: 'کارانه ماهانه',
  finalKaraneh: 'کارانه نهایی ارسالی',
  payroll: 'حقوق و دستمزد',
  jobGroups: 'گروه‌های شغلی',
  jobClassifications: 'طبقه‌بندی مشاغل',
  commitments: 'تعهدات و تضامین',
  miningVolumes: 'حجم عملیات معدن',
  miningMachinery: 'ماشین‌آلات و تعمیرگاه',
  unitReports: 'گزارش واحدها',
  database: 'پایگاه داده و پشتیبان‌گیری',
};

const ACTION_META: Record<string, { label: string; toneClass: string; badgeClass: string }> = {
  login: { label: 'ورود به سامانه', toneClass: 'text-sky-700', badgeClass: 'bg-sky-50 text-sky-800 border-sky-200' },
  create: { label: 'ایجاد رکورد', toneClass: 'text-emerald-700', badgeClass: 'bg-emerald-50 text-emerald-800 border-emerald-200' },
  update: { label: 'ویرایش اطلاعات', toneClass: 'text-indigo-700', badgeClass: 'bg-indigo-50 text-indigo-800 border-indigo-200' },
  delete: { label: 'حذف رکورد', toneClass: 'text-rose-700', badgeClass: 'bg-rose-50 text-rose-800 border-rose-200' },
  batch_delete: { label: 'حذف گروهی', toneClass: 'text-rose-700', badgeClass: 'bg-rose-50 text-rose-800 border-rose-200' },
  delete_all: { label: 'پاکسازی کامل', toneClass: 'text-rose-800', badgeClass: 'bg-rose-100 text-rose-900 border-rose-300' },
  import_excel: { label: 'ورود اکسل', toneClass: 'text-amber-700', badgeClass: 'bg-amber-50 text-amber-800 border-amber-200' },
  submit: { label: 'تأیید و ارسال نهایی', toneClass: 'text-emerald-700', badgeClass: 'bg-emerald-50 text-emerald-800 border-emerald-200' },
  reopen: { label: 'بازگشت به پیش‌نویس', toneClass: 'text-amber-700', badgeClass: 'bg-amber-50 text-amber-800 border-amber-200' },
  backup: { label: 'دریافت بکاپ', toneClass: 'text-slate-700', badgeClass: 'bg-slate-100 text-slate-800 border-slate-200' },
  restore: { label: 'بازیابی دیتابیس', toneClass: 'text-indigo-700', badgeClass: 'bg-indigo-50 text-indigo-800 border-indigo-200' },
  reset_demo: { label: 'بازنشانی دمو', toneClass: 'text-rose-700', badgeClass: 'bg-rose-50 text-rose-800 border-rose-200' },
};

const PAGE_SIZE = 50;

type AuditSubTab = 'sessions' | 'users_summary' | 'all';

interface LoginSessionRow {
  loginLog: SecurityAuditLog;
  loginDate: string;
  loginTime: string;
  sessionEndIso: string;
  actions: SecurityAuditLog[];
  modulesUsed: string[];
}

interface UserAuditSummaryRow {
  key: string;
  userId: string;
  username: string;
  fullName: string;
  role: string;
  isActive: boolean;
  lastLoginDate: string;
  lastLoginTime: string;
  loginCount: number;
  mutationCount: number;
  opsCount: number;
  totalEvents: number;
  recentSummaries: string[];
}

export const SecurityAuditLogsPanel: React.FC<SecurityAuditLogsPanelProps> = ({ users }) => {
  const [logs, setLogs] = useState<SecurityAuditLog[]>([]);
  const [total, setTotal] = useState<number>(0);
  const [hasMoreFromServer, setHasMoreFromServer] = useState<boolean>(false);
  const [loading, setLoading] = useState<boolean>(true);
  const [loadingMore, setLoadingMore] = useState<boolean>(false);
  const [error, setError] = useState<string>('');

  const [subTab, setSubTab] = useState<AuditSubTab>('sessions');
  const [batchLimit, setBatchLimit] = useState<200 | 350 | 500>(200);
  const [fetchMode, setFetchMode] = useState<'all' | 'login'>('all');

  // 100% local in-memory filters (ZERO extra D1 database reads)
  const [search, setSearch] = useState<string>('');
  const [selectedUserId, setSelectedUserId] = useState<string>('');
  const [selectedModule, setSelectedModule] = useState<string>('');
  const [selectedAction, setSelectedAction] = useState<string>('');
  const [page, setPage] = useState<number>(1);
  const [expandedIds, setExpandedIds] = useState<Record<string, boolean>>({});
  const [expandedSessionIds, setExpandedSessionIds] = useState<Record<string, boolean>>({});
  const [exportStatusMsg, setExportStatusMsg] = useState<string>('');

  const fetchBatch = async (mode: 'all' | 'login' = fetchMode, limit = batchLimit) => {
    try {
      setLoading(true);
      setError('');
      const res = await api.getAuditLogs({
        limit,
        offset: 0,
        action: mode === 'login' ? 'login' : undefined,
      });
      setLogs(res.data || []);
      setTotal(Number(res.total || 0));
      setHasMoreFromServer(Boolean(res.hasMore));
      setPage(1);
    } catch (err: any) {
      setError(err?.message || 'خطا در دریافت تاریخچه امنیت و عملکرد کاربران');
    } finally {
      setLoading(false);
    }
  };

  const fetchNextBatchAppend = async () => {
    if (loadingMore || loading || !hasMoreFromServer) return;
    try {
      setLoadingMore(true);
      setError('');
      const res = await api.getAuditLogs({
        limit: batchLimit,
        offset: logs.length,
        action: fetchMode === 'login' ? 'login' : undefined,
      });
      const incoming = res.data || [];
      setLogs((prev) => {
        const seen = new Set(prev.map((l) => l.id));
        const merged = [...prev];
        incoming.forEach((item) => {
          if (!seen.has(item.id)) {
            seen.add(item.id);
            merged.push(item);
          }
        });
        return merged;
      });
      setTotal(Number(res.total || 0));
      setHasMoreFromServer(Boolean(res.hasMore));
    } catch (err: any) {
      setError(err?.message || 'خطا در دریافت بسته بعدی تاریخچه امنیت');
    } finally {
      setLoadingMore(false);
    }
  };

  useEffect(() => {
    void fetchBatch(fetchMode, batchLimit);
  }, [fetchMode, batchLimit]);

  const toggleExpand = (id: string) => {
    setExpandedIds((prev) => ({ ...prev, [id]: !prev[id] }));
  };

  const toggleSessionExpand = (id: string) => {
    setExpandedSessionIds((prev) => ({ ...prev, [id]: !prev[id] }));
  };

  const userOptions = useMemo(() => {
    const map = new Map<string, { id: string; username: string; label: string }>();
    users.forEach((u) => {
      if (u.id || u.username) {
        const key = u.id || u.username;
        map.set(key, {
          id: key,
          username: u.username,
          label: `${u.fullName} (${u.username})`,
        });
      }
    });
    logs.forEach((l) => {
      const key = l.userId || l.username;
      if (key && !map.has(key)) {
        map.set(key, {
          id: key,
          username: l.username || key,
          label: `${l.userFullName || l.username} (${l.username || '—'})`,
        });
      }
    });
    return Array.from(map.values());
  }, [users, logs]);

  // Client-side filtered logs (0 DB reads)
  const filteredLogs = useMemo(() => {
    const q = search.trim().toLowerCase();
    return logs.filter((log) => {
      if (selectedUserId) {
        const matchUser = log.userId === selectedUserId || log.username === selectedUserId;
        if (!matchUser) return false;
      }
      if (selectedModule && log.module !== selectedModule) return false;
      if (selectedAction && log.action !== selectedAction) return false;
      if (q) {
        const haystack = [
          log.username,
          log.userFullName,
          log.userRole,
          log.targetLabel,
          log.summary,
          log.persianDateTime,
          MODULE_LABELS[log.module] || log.module,
          ACTION_META[log.action]?.label || log.action,
          ...(Array.isArray(log.changes) ? log.changes.map((c) => `${c.label} ${c.oldValue} ${c.newValue}`) : []),
        ]
          .filter(Boolean)
          .join(' ')
          .toLowerCase();
        if (!haystack.includes(q)) return false;
      }
      return true;
    });
  }, [logs, selectedUserId, selectedModule, selectedAction, search]);

  useEffect(() => {
    setPage(1);
  }, [search, selectedUserId, selectedModule, selectedAction, subTab]);

  // Correlate each login with subsequent actions done by that user before their next login (100% in memory)
  const loginSessions = useMemo<LoginSessionRow[]>(() => {
    // Group all loaded logs by user identity (userId preferred, fallback username)
    const byUser = new Map<string, SecurityAuditLog[]>();
    logs.forEach((l) => {
      const actorKey = (l.userId || l.username || 'unknown').trim();
      if (!byUser.has(actorKey)) byUser.set(actorKey, []);
      byUser.get(actorKey)!.push(l);
    });

    const sessions: LoginSessionRow[] = [];
    byUser.forEach((userLogs) => {
      // Sort chronological descending (newest first)
      const sortedDesc = [...userLogs].sort((a, b) =>
        (b.createdAtIso || '').localeCompare(a.createdAtIso || '')
      );
      const loginIndices: number[] = [];
      sortedDesc.forEach((item, idx) => {
        if (item.action === 'login') loginIndices.push(idx);
      });

      loginIndices.forEach((loginIdx, pos) => {
        const loginLog = sortedDesc[loginIdx];
        // Actions occurring AFTER this login and BEFORE the previous (newer) login
        const newerLoginIdx = pos > 0 ? loginIndices[pos - 1] : -1;
        const sliceStart = newerLoginIdx + 1;
        const sliceEnd = loginIdx;
        const sessionActions = sortedDesc
          .slice(sliceStart, sliceEnd)
          .filter((a) => a.action !== 'login')
          .sort((a, b) => (a.createdAtIso || '').localeCompare(b.createdAtIso || ''));

        const dt = splitIranDateAndTime(loginLog.persianDateTime, loginLog.createdAtIso);
        const sessionEndIso = newerLoginIdx >= 0 ? (sortedDesc[newerLoginIdx].createdAtIso || '') : '';
        const modulesUsed = Array.from(
          new Set(sessionActions.map((a) => MODULE_LABELS[a.module] || a.module).filter(Boolean))
        );

        sessions.push({
          loginLog,
          loginDate: dt.date,
          loginTime: dt.time,
          sessionEndIso,
          actions: sessionActions,
          modulesUsed,
        });
      });
    });

    // Apply local filters cleanly to sessions
    const q = search.trim().toLowerCase();
    return sessions
      .filter((s) => {
        if (selectedUserId) {
          const matchUser =
            s.loginLog.userId === selectedUserId || s.loginLog.username === selectedUserId;
          if (!matchUser) return false;
        }
        if (selectedModule) {
          const hasModule = s.actions.some((a) => a.module === selectedModule);
          if (!hasModule && s.loginLog.module !== selectedModule) return false;
        }
        if (selectedAction && selectedAction !== 'login') {
          const hasAction = s.actions.some((a) => a.action === selectedAction);
          if (!hasAction) return false;
        }
        if (q) {
          const sessionText = [
            s.loginLog.username,
            s.loginLog.userFullName,
            s.loginLog.userRole,
            s.loginDate,
            s.loginTime,
            s.loginLog.summary,
            ...s.actions.map((a) => `${a.summary} ${a.targetLabel || ''} ${MODULE_LABELS[a.module] || a.module}`),
          ]
            .join(' ')
            .toLowerCase();
          if (!sessionText.includes(q)) return false;
        }
        return true;
      })
      .sort((a, b) => (b.loginLog.createdAtIso || '').localeCompare(a.loginLog.createdAtIso || ''));
  }, [logs, selectedUserId, selectedModule, selectedAction, search]);

  // Per-user login & activity summary (100% in memory)
  const userSummaries = useMemo<UserAuditSummaryRow[]>(() => {
    const map = new Map<string, UserAuditSummaryRow>();

    users.forEach((u) => {
      const key = u.id || u.username;
      const lastDt = u.lastLogin ? splitIranDateAndTime(u.lastLogin) : { date: '—', time: '—', full: '—' };
      map.set(key, {
        key,
        userId: u.id,
        username: u.username,
        fullName: u.fullName,
        role: u.role || 'کاربر سامانه',
        isActive: Boolean(u.isActive),
        lastLoginDate: lastDt.date,
        lastLoginTime: lastDt.time,
        loginCount: 0,
        mutationCount: 0,
        opsCount: 0,
        totalEvents: 0,
        recentSummaries: [],
      });
    });

    const sortedLogsDesc = [...logs].sort((a, b) =>
      (b.createdAtIso || '').localeCompare(a.createdAtIso || '')
    );

    sortedLogsDesc.forEach((log) => {
      const key = log.userId || log.username;
      if (!key) return;
      if (!map.has(key)) {
        map.set(key, {
          key,
          userId: log.userId || '',
          username: log.username || '—',
          fullName: log.userFullName || log.username || 'کاربر سامانه',
          role: log.userRole || '—',
          isActive: true,
          lastLoginDate: '—',
          lastLoginTime: '—',
          loginCount: 0,
          mutationCount: 0,
          opsCount: 0,
          totalEvents: 0,
          recentSummaries: [],
        });
      }
      const row = map.get(key)!;
      row.totalEvents += 1;
      if (log.action === 'login') {
        row.loginCount += 1;
        if (row.lastLoginDate === '—') {
          const dt = splitIranDateAndTime(log.persianDateTime, log.createdAtIso);
          row.lastLoginDate = dt.date;
          row.lastLoginTime = dt.time;
        }
      } else if (['create', 'update', 'delete', 'batch_delete', 'delete_all'].includes(log.action)) {
        row.mutationCount += 1;
      } else {
        row.opsCount += 1;
      }

      if (log.action !== 'login' && row.recentSummaries.length < 3) {
        const dt = splitIranDateAndTime(log.persianDateTime, log.createdAtIso);
        row.recentSummaries.push(`${dt.date} (${dt.time}): ${log.summary}`);
      }
    });

    const q = search.trim().toLowerCase();
    return Array.from(map.values())
      .filter((row) => {
        if (selectedUserId && row.userId !== selectedUserId && row.username !== selectedUserId) {
          return false;
        }
        if (q) {
          const text = `${row.fullName} ${row.username} ${row.role} ${row.recentSummaries.join(' ')}`.toLowerCase();
          if (!text.includes(q)) return false;
        }
        return true;
      })
      .sort((a, b) => b.totalEvents - a.totalEvents || b.loginCount - a.loginCount);
  }, [users, logs, selectedUserId, search]);

  const stats = useMemo(() => {
    const loginCount = filteredLogs.filter((l) => l.action === 'login').length;
    const editOrDeleteCount = filteredLogs.filter((l) =>
      ['create', 'update', 'delete', 'batch_delete', 'delete_all'].includes(l.action)
    ).length;
    const importOrSubmitCount = filteredLogs.filter((l) =>
      ['import_excel', 'submit', 'reopen', 'backup', 'restore'].includes(l.action)
    ).length;
    const uniqueActors = new Set(filteredLogs.map((l) => l.username || l.userId).filter(Boolean)).size;
    return { loginCount, editOrDeleteCount, importOrSubmitCount, uniqueActors };
  }, [filteredLogs]);

  const totalPages = Math.max(1, Math.ceil(filteredLogs.length / PAGE_SIZE));
  const pagedLogs = useMemo(() => {
    const start = (page - 1) * PAGE_SIZE;
    return filteredLogs.slice(start, start + PAGE_SIZE);
  }, [filteredLogs, page]);

  // Zero-DB-Read Excel Export over already-loaded in-memory records
  const handleExportExcel = () => {
    const sessionRows = loginSessions.map((s, i) => ({
      ردیف: i + 1,
      'تاریخ ورود': s.loginDate,
      'ساعت دقیق ورود': s.loginTime,
      'نام کاربر': s.loginLog.userFullName || s.loginLog.username,
      'نام کاربری': s.loginLog.username,
      'نقش سازمانی': s.loginLog.userRole || '—',
      'تعداد اقدامات نشست': s.actions.length,
      'بخش‌های استفاده‌شده': s.modulesUsed.length > 0 ? s.modulesUsed.join('، ') : 'فقط ورود و مشاهده',
      'شرح کارهای انجام‌شده پس از ورود':
        s.actions.length > 0
          ? s.actions
              .map((a) => {
                const adt = splitIranDateAndTime(a.persianDateTime, a.createdAtIso);
                return `[${adt.time}] ${MODULE_LABELS[a.module] || a.module}: ${a.summary}`;
              })
              .join(' | ')
          : 'در این نشست تغییری ثبت نشده است',
    }));

    const userSummaryRows = userSummaries.map((u, i) => ({
      ردیف: i + 1,
      'نام و نام خانوادگی': u.fullName,
      'نام کاربری': u.username,
      'نقش سازمانی': u.role,
      'وضعیت حساب': u.isActive ? 'فعال' : 'مسدود',
      'تاریخ آخرین ورود': u.lastLoginDate,
      'ساعت آخرین ورود': u.lastLoginTime,
      'تعداد ورود (بازه بارگذاری‌شده)': u.loginCount,
      'ایجاد / ویرایش / حذف': u.mutationCount,
      'اکسل / ارسال / بکاپ': u.opsCount,
      'مجموع رویدادها': u.totalEvents,
      'خلاصه آخرین فعالیت‌ها': u.recentSummaries.join(' | ') || '—',
    }));

    const detailRows = filteredLogs.map((log, i) => {
      const dt = splitIranDateAndTime(log.persianDateTime, log.createdAtIso);
      return {
        ردیف: i + 1,
        'تاریخ (شمسی)': dt.date,
        'ساعت دقیق': dt.time,
        'نام کاربر': log.userFullName || log.username,
        'نام کاربری': log.username,
        'نقش سازمانی': log.userRole || '—',
        'بخش سامانه': MODULE_LABELS[log.module] || log.module,
        'نوع عملیات': ACTION_META[log.action]?.label || log.action,
        'رکورد هدف': log.targetLabel || '—',
        'تعداد رکورد': log.recordCount ?? 1,
        'شرح عملیات': log.summary,
        'جزئیات تغییرات':
          Array.isArray(log.changes) && log.changes.length > 0
            ? log.changes.map((c) => `${c.label}: «${c.oldValue}» ← «${c.newValue}»`).join(' | ')
            : '—',
      };
    });

    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(
      wb,
      XLSX.utils.json_to_sheet(
        sessionRows.length > 0
          ? sessionRows
          : [{ پیام: 'رویداد ورود در بسته فعلی یافت نشد' }]
      ),
      'ورود_و_اقدامات_نشست'
    );
    XLSX.utils.book_append_sheet(
      wb,
      XLSX.utils.json_to_sheet(
        userSummaryRows.length > 0
          ? userSummaryRows
          : [{ پیام: 'اطلاعات کاربری یافت نشد' }]
      ),
      'خلاصه_کاربران'
    );
    XLSX.utils.book_append_sheet(
      wb,
      XLSX.utils.json_to_sheet(
        detailRows.length > 0
          ? detailRows
          : [{ پیام: 'رویدادی یافت نشد' }]
      ),
      'ریز_رویدادها'
    );
    XLSX.writeFile(wb, `گزارش_امنیت_ورود_و_عملکرد_${Date.now()}.xlsx`);
    setExportStatusMsg(
      `فایل اکسل ۳ کاربرگه (${toPersianDigits(loginSessions.length)} نشست ورود و ${toPersianDigits(filteredLogs.length)} رویداد) بدون هیچ درخواست اضافه به دیتابیس دانلود شد.`
    );
  };

  const handlePrintAuditReport = () => {
    const activeRowsHtml = filteredLogs
      .slice(0, 300)
      .map((log, idx) => {
        const dt = splitIranDateAndTime(log.persianDateTime, log.createdAtIso);
        const aLabel = ACTION_META[log.action]?.label || log.action;
        const mLabel = MODULE_LABELS[log.module] || log.module;
        const diffHtml =
          Array.isArray(log.changes) && log.changes.length > 0
            ? `<div style="margin-top:4px;font-size:9.5px;color:#475569;">${log.changes
                .slice(0, 4)
                .map(
                  (c) =>
                    `<b>${c.label || c.field}:</b> <span style="text-decoration:line-through;color:#be123c;">${c.oldValue || 'خالی'}</span> ← <span style="color:#047857;font-weight:700;">${c.newValue || 'خالی'}</span>`
                )
                .join(' | ')}</div>`
            : '';
        return `
          <tr>
            <td style="text-align:center;">${toPersianDigits(idx + 1)}</td>
            <td style="white-space:nowrap;">${dt.date} — <b dir="ltr">${dt.time}</b></td>
            <td><b>${log.userFullName || log.username || 'کاربر'}</b><div style="font-size:9px;color:#64748b;">${log.userRole || log.username || ''}</div></td>
            <td>${mLabel}</td>
            <td><b>${aLabel}</b></td>
            <td>${log.targetLabel ? `<b>[${log.targetLabel}]</b> ` : ''}${log.summary || '—'}${diffHtml}</td>
          </tr>
        `;
      })
      .join('');

    const html = `<!DOCTYPE html>
<html lang="fa" dir="rtl">
<head>
  <meta charset="UTF-8" />
  <title>گزارش امنیت، ثبت‌ها و تغییرات کاربران سامانه</title>
  <link href="https://cdn.jsdelivr.net/gh/rastikerdar/vazirmatn@v33.003/Vazirmatn-font-face.css" rel="stylesheet" />
  <style>
    @page { size: A4 landscape; margin: 10mm; }
    * { box-sizing: border-box; font-family: 'Vazirmatn', Tahoma, sans-serif; }
    body { margin: 0; padding: 12px; color: #0f172a; background: #fff; font-size: 10.5px; direction: rtl; font-feature-settings: "ss01" 1, "tnum" 1; }
    .hdr { border-bottom: 2px solid #0f172a; padding-bottom: 8px; margin-bottom: 12px; display: flex; justify-content: space-between; align-items: flex-end; }
    .hdr h1 { margin: 0; font-size: 15px; font-weight: 800; }
    .hdr p { margin: 3px 0 0; font-size: 10px; color: #475569; }
    table { width: 100%; border-collapse: collapse; }
    th, td { border: 1px solid #cbd5e1; padding: 5px 6px; text-align: right; font-size: 9.8px; vertical-align: top; }
    th { background: #f1f5f9; font-weight: 700; }
    @media print { body { padding: 0; } }
  </style>
</head>
<body>
  <div class="hdr">
    <div>
      <h1>گزارش مرکز امنیت، ثبت‌ها و تغییرات کاربران — شرکت نگین پرتو نصر</h1>
      <p>تعداد کل رویدادهای فیلترشده: ${toPersianDigits(filteredLogs.length)} مورد (نمایش تا ۳۰۰ ردیف اول) · نشست‌های ورود: ${toPersianDigits(loginSessions.length)}</p>
    </div>
    <div style="text-align:left;font-size:10px;">تاریخ چاپ: <b>${new Date().toLocaleDateString('fa-IR')}</b></div>
  </div>
  <table>
    <thead>
      <tr>
        <th style="width:36px;text-align:center;">ردیف</th>
        <th style="width:125px;">تاریخ و ساعت</th>
        <th style="width:140px;">کاربر و نقش</th>
        <th style="width:120px;">بخش سامانه</th>
        <th style="width:105px;">عملیات</th>
        <th>شرح عملیات و جزئیات تغییرات (قبل ← بعد)</th>
      </tr>
    </thead>
    <tbody>${activeRowsHtml || '<tr><td colspan="6" style="text-align:center;">رویدادی یافت نشد</td></tr>'}</tbody>
  </table>
</body>
</html>`;

    const existing = document.getElementById('hr-security-audit-print');
    if (existing) existing.remove();
    const iframe = document.createElement('iframe');
    iframe.id = 'hr-security-audit-print';
    iframe.style.position = 'fixed';
    iframe.style.width = '0';
    iframe.style.height = '0';
    iframe.style.border = '0';
    iframe.style.opacity = '0';
    document.body.appendChild(iframe);

    const doc = iframe.contentWindow?.document;
    if (doc && iframe.contentWindow) {
      doc.open();
      doc.write(html);
      doc.close();
      setTimeout(() => {
        try {
          iframe.contentWindow?.focus();
          iframe.contentWindow?.print();
        } catch {
          window.print();
        }
        setTimeout(() => iframe.remove(), 2500);
      }, 250);
    } else {
      window.print();
    }
  };

  return (
    <div className="space-y-4">
      {/* Header Card */}
      <div className="bg-white rounded-2xl border border-slate-200 p-5 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div className="flex items-start gap-3">
          <div className="w-10 h-10 rounded-xl bg-indigo-50 text-indigo-700 flex items-center justify-center shrink-0 border border-indigo-100">
            <ShieldCheck className="w-5 h-5" />
          </div>
          <div>
            <h3 className="text-sm font-bold text-slate-900">
              مرکز امنیت، زمان ورود و ردیابی تاریخچه عملکرد کاربران
            </h3>
            <p className="text-xs text-slate-600 mt-1">
              ردیابی دقیق تاریخ و ساعت ورود هر کاربر و تمامی تغییرات و اقدامات انجام‌شده در نشست، با پردازش و خروجی اکسل کاملاً آفلاین روی حافظه مرورگر (بدون فشار روی دیتابیس Cloudflare D1)
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <select
            value={batchLimit}
            onChange={(e) => setBatchLimit(Number(e.target.value) as 200 | 350 | 500)}
            className="px-2.5 py-2 bg-slate-50 border border-slate-200 rounded-xl text-[11px] font-bold text-slate-700 outline-none persian-num"
            title="تعداد رکورد در هر بار دریافت از سرور (کاهش مصرف خواندن دیتابیس)"
          >
            <option value={200}>دریافت اقتصادی (۲۰۰ رویداد)</option>
            <option value={350}>دریافت متوسط (۳۵۰ رویداد)</option>
            <option value={500}>حداکثر مجاز (۵۰۰ رویداد)</option>
          </select>

          <button
            type="button"
            onClick={() => setFetchMode((m) => (m === 'all' ? 'login' : 'all'))}
            disabled={loading}
            className={`flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-bold border transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              fetchMode === 'login'
                ? 'bg-sky-600 text-white border-sky-600'
                : 'bg-sky-50 hover:bg-sky-100 text-sky-800 border-sky-200'
            }`}
          >
            <LogIn className="w-3.5 h-3.5" />
            <span>{fetchMode === 'login' ? 'فقط ورودها (فعال)' : 'فقط بارگذاری ورودهای سامانه (سبک)'}</span>
          </button>

          <button
            type="button"
            onClick={() => void fetchBatch(fetchMode, batchLimit)}
            disabled={loading}
            className="flex items-center gap-1.5 px-3.5 py-2 bg-slate-100 hover:bg-slate-200 text-slate-800 rounded-xl text-xs font-bold transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            <span>بروزرسانی از سرور</span>
          </button>

          <button
            type="button"
            onClick={handlePrintAuditReport}
            disabled={loading || filteredLogs.length === 0}
            className="flex items-center gap-1.5 px-3.5 py-2 bg-slate-900 hover:bg-slate-800 disabled:opacity-50 text-white rounded-xl text-xs font-bold transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Printer className="w-3.5 h-3.5" />
            <span>چاپ / PDF گزارش</span>
          </button>

          <button
            type="button"
            onClick={handleExportExcel}
            disabled={loading || (logs.length === 0 && users.length === 0)}
            className="flex items-center gap-1.5 px-4 py-2 bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white rounded-xl text-xs font-bold transition-colors whitespace-nowrap shrink-0 cursor-pointer shadow-xs"
          >
            <FileSpreadsheet className="w-4 h-4" />
            <span>خروجی اکسل ورود و عملکرد (۰ فشار دیتابیس)</span>
          </button>
        </div>
      </div>

      {/* Zero-DB-Load Status Strip */}
      <div className="bg-emerald-50/70 border border-emerald-200 rounded-xl px-4 py-2.5 flex flex-wrap items-center justify-between gap-2 text-[11px] text-emerald-900 persian-num">
        <div className="flex items-center gap-2 font-semibold">
          <DatabaseZap className="w-4 h-4 text-emerald-700 shrink-0" />
          <span>
            حالت بهینه محافظت از سهمیه دیتابیس فعال است: {toPersianDigits(logs.length)} از {toPersianDigits(total)} رویداد در حافظه مرورگر بارگذاری شده — جابه‌جایی بین تب‌ها، جستجو، فیلتر و دانلود اکسل با <b>۰ خواندن از D1</b> انجام می‌شود.
          </span>
        </div>
        {hasMoreFromServer && (
          <button
            type="button"
            disabled={loadingMore || loading}
            onClick={() => void fetchNextBatchAppend()}
            className="px-3 py-1 bg-white hover:bg-emerald-100 text-emerald-800 border border-emerald-300 rounded-lg font-bold transition-colors cursor-pointer disabled:opacity-50"
          >
            {loadingMore ? 'در حال دریافت...' : `بارگذاری ${toPersianDigits(batchLimit)} رویداد قدیمی‌تر`}
          </button>
        )}
      </div>

      {exportStatusMsg && (
        <div className="px-4 py-2.5 bg-indigo-50 border border-indigo-200 text-indigo-900 rounded-xl text-xs font-semibold flex items-center justify-between gap-2">
          <span>{exportStatusMsg}</span>
          <button
            type="button"
            onClick={() => setExportStatusMsg('')}
            className="text-[11px] text-indigo-600 hover:underline font-bold"
          >
            بستن
          </button>
        </div>
      )}

      {/* KPI Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="bg-white rounded-xl border border-slate-200 p-4">
          <div className="flex items-center justify-between text-xs text-slate-500">
            <span>تعداد ورودهای ثبت‌شده (در حافظه)</span>
            <LogIn className="w-4 h-4 text-sky-600" />
          </div>
          <div className="text-lg font-bold text-sky-700 mt-1.5 tabular-nums persian-num">
            {toPersianDigits(stats.loginCount)} ورود
          </div>
        </div>
        <div className="bg-white rounded-xl border border-slate-200 p-4">
          <div className="flex items-center justify-between text-xs text-slate-500">
            <span>ایجاد، ویرایش و حذف (فیلترشده)</span>
            <FileEdit className="w-4 h-4 text-indigo-600" />
          </div>
          <div className="text-lg font-bold text-indigo-700 mt-1.5 tabular-nums persian-num">
            {toPersianDigits(stats.editOrDeleteCount)} مورد
          </div>
        </div>
        <div className="bg-white rounded-xl border border-slate-200 p-4">
          <div className="flex items-center justify-between text-xs text-slate-500">
            <span>اکسل، ارسال نهایی و پشتیبان</span>
            <Clock className="w-4 h-4 text-emerald-600" />
          </div>
          <div className="text-lg font-bold text-emerald-700 mt-1.5 tabular-nums persian-num">
            {toPersianDigits(stats.importOrSubmitCount)} مورد
          </div>
        </div>
        <div className="bg-white rounded-xl border border-slate-200 p-4">
          <div className="flex items-center justify-between text-xs text-slate-500">
            <span>کاربران فعال شناسایی‌شده</span>
            <Users className="w-4 h-4 text-slate-500" />
          </div>
          <div className="text-lg font-bold text-slate-800 mt-1.5 tabular-nums persian-num">
            {toPersianDigits(stats.uniqueActors)} کاربر <span className="text-[11px] text-slate-500 font-normal">(کل ثبت: {toPersianDigits(total)})</span>
          </div>
        </div>
      </div>

      {/* View Sub-Tabs */}
      <div className="flex flex-wrap items-center gap-1.5 bg-white p-1.5 rounded-2xl border border-slate-200 text-xs">
        <button
          type="button"
          onClick={() => setSubTab('sessions')}
          className={`flex items-center gap-1.5 px-3.5 py-2 rounded-xl font-bold transition-colors cursor-pointer persian-num ${
            subTab === 'sessions' ? 'bg-slate-900 text-white' : 'text-slate-600 hover:bg-slate-100'
          }`}
        >
          <LogIn className="w-3.5 h-3.5" />
          <span>زمان‌بندی ورود و اقدامات نشست کاربران ({toPersianDigits(loginSessions.length)})</span>
        </button>

        <button
          type="button"
          onClick={() => setSubTab('users_summary')}
          className={`flex items-center gap-1.5 px-3.5 py-2 rounded-xl font-bold transition-colors cursor-pointer persian-num ${
            subTab === 'users_summary' ? 'bg-slate-900 text-white' : 'text-slate-600 hover:bg-slate-100'
          }`}
        >
          <Users className="w-3.5 h-3.5" />
          <span>خلاصه ورود و عملکرد هر کاربر ({toPersianDigits(userSummaries.length)})</span>
        </button>

        <button
          type="button"
          onClick={() => setSubTab('all')}
          className={`flex items-center gap-1.5 px-3.5 py-2 rounded-xl font-bold transition-colors cursor-pointer persian-num ${
            subTab === 'all' ? 'bg-slate-900 text-white' : 'text-slate-600 hover:bg-slate-100'
          }`}
        >
          <Activity className="w-3.5 h-3.5" />
          <span>ثبت‌ها، تغییرات و تاریخچه کامل رویدادها ({toPersianDigits(filteredLogs.length)})</span>
        </button>
      </div>

      {/* Filters Toolbar (100% client-side) */}
      <div className="bg-white rounded-2xl border border-slate-200 p-3.5 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="relative">
          <Search className="w-4 h-4 text-slate-400 absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="جستجوی فوری در کاربر، ساعت، تاریخ یا شرح..."
            className="w-full pr-9 pl-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs text-slate-900 focus:bg-white focus:border-indigo-500 outline-none"
          />
        </div>

        <select
          value={selectedUserId}
          onChange={(e) => setSelectedUserId(e.target.value)}
          className="px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs text-slate-800 focus:bg-white focus:border-indigo-500 outline-none"
        >
          <option value="">همه کاربران سامانه</option>
          {userOptions.map((u) => (
            <option key={u.id} value={u.id}>
              {u.label}
            </option>
          ))}
        </select>

        <select
          value={selectedModule}
          onChange={(e) => setSelectedModule(e.target.value)}
          className="px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs text-slate-800 focus:bg-white focus:border-indigo-500 outline-none"
        >
          <option value="">همه بخش‌های سامانه</option>
          {Object.entries(MODULE_LABELS).map(([k, label]) => (
            <option key={k} value={k}>
              {label}
            </option>
          ))}
        </select>

        <select
          value={selectedAction}
          onChange={(e) => setSelectedAction(e.target.value as AuditActionType | '')}
          className="px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs text-slate-800 focus:bg-white focus:border-indigo-500 outline-none"
        >
          <option value="">همه نوع عملیات‌ها</option>
          {Object.entries(ACTION_META).map(([k, meta]) => (
            <option key={k} value={k}>
              {meta.label}
            </option>
          ))}
        </select>
      </div>

      {error && (
        <div className="p-3.5 bg-rose-50 border border-rose-200 text-rose-800 rounded-xl text-xs font-semibold flex items-center gap-2">
          <AlertCircle className="w-4 h-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {/* TAB 1: Login Sessions & Actions Performed */}
      {subTab === 'sessions' && (
        <div className="bg-white rounded-2xl border border-slate-200 overflow-hidden">
          <div className="px-4 py-3 bg-slate-50 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2 text-xs">
            <span className="font-bold text-slate-900 flex items-center gap-1.5">
              <Calendar className="w-4 h-4 text-sky-600" />
              جدول تاریخ و ساعت ورود کاربران و کارهای انجام‌شده در هر نشست
            </span>
            <span className="text-[11px] text-slate-500">
              {fetchMode === 'login'
                ? 'توجه: در حالت «فقط بارگذاری ورودها» فقط زمان‌های ورود دریافت شده‌اند؛ برای دیدن ریز تغییرات داخل هر نشست حالت دریافت کامل را بزنید.'
                : 'روی «مشاهده کارهای نشست» کلیک کنید تا تمام اقدامات آن کاربر پس از آن ورود نمایش داده شود.'}
            </span>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-right text-xs min-w-[920px]">
              <thead>
                <tr className="bg-slate-50 border-b border-slate-200 text-slate-700 font-bold">
                  <th className="py-3 px-3 text-center w-12">ردیف</th>
                  <th className="py-3 px-3 w-32">تاریخ ورود (شمسی)</th>
                  <th className="py-3 px-3 w-24">ساعت دقیق</th>
                  <th className="py-3 px-3 w-52">کاربر و نقش سازمانی</th>
                  <th className="py-3 px-3 w-44">بخش‌های استفاده‌شده</th>
                  <th className="py-3 px-3">خلاصه فعالیت در این نشست</th>
                  <th className="py-3 px-3 text-center w-40">اقدامات نشست</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {loading && logs.length === 0 ? (
                  Array.from({ length: 5 }).map((_, i) => (
                    <tr key={i}>
                      <td colSpan={7} className="py-3.5 px-4">
                        <div className="h-4 bg-slate-100 rounded animate-pulse w-full" />
                      </td>
                    </tr>
                  ))
                ) : loginSessions.length === 0 ? (
                  <tr>
                    <td colSpan={7} className="py-12 text-center text-slate-500">
                      رویداد ورودی با فیلترهای انتخابی در بسته بارگذاری‌شده یافت نشد.
                    </td>
                  </tr>
                ) : (
                  loginSessions.map((session, idx) => {
                    const isExpanded = Boolean(expandedSessionIds[session.loginLog.id]);
                    return (
                      <React.Fragment key={session.loginLog.id}>
                        <tr className="hover:bg-slate-50/70 transition-colors">
                          <td className="py-3 px-3 text-center text-slate-500 persian-num">{toPersianDigits(idx + 1)}</td>
                          <td className="py-3 px-3 font-bold text-slate-900 persian-num whitespace-nowrap">{session.loginDate}</td>
                          <td className="py-3 px-3 font-extrabold text-sky-700 persian-num whitespace-nowrap" dir="ltr">
                            {session.loginTime}
                          </td>
                          <td className="py-3 px-3">
                            <div className="font-bold text-slate-900">
                              {session.loginLog.userFullName || session.loginLog.username}
                            </div>
                            <div className="text-[10px] text-slate-500 mt-0.5 flex items-center gap-1.5">
                              <span dir="ltr">{session.loginLog.username}</span>
                              {session.loginLog.userRole && <span>· {session.loginLog.userRole}</span>}
                            </div>
                          </td>
                          <td className="py-3 px-3 text-[11px] text-slate-700">
                            {session.modulesUsed.length > 0 ? session.modulesUsed.join('، ') : 'ورود / مشاهده'}
                          </td>
                          <td className="py-3 px-3 text-slate-700">
                            {session.actions.length > 0 ? (
                              <div className="space-y-0.5">
                                <span className="font-bold text-indigo-700 persian-num">
                                  {toPersianDigits(session.actions.length)} اقدام ثبت‌شده
                                </span>
                                <div className="text-[11px] text-slate-500 truncate max-w-md">
                                  {session.actions.slice(0, 2).map((a) => a.summary).join(' · ')}
                                </div>
                              </div>
                            ) : (
                              <span className="text-slate-400">ورود و بررسی سامانه بدون تغییر داده</span>
                            )}
                          </td>
                          <td className="py-3 px-3 text-center">
                            {session.actions.length > 0 ? (
                              <button
                                type="button"
                                onClick={() => toggleSessionExpand(session.loginLog.id)}
                                className="inline-flex items-center gap-1 px-2.5 py-1 bg-indigo-50 hover:bg-indigo-100 text-indigo-800 rounded-lg text-[11px] font-bold transition-colors persian-num cursor-pointer"
                              >
                                <span>کارهای نشست ({toPersianDigits(session.actions.length)})</span>
                                {isExpanded ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
                              </button>
                            ) : (
                              <span className="text-[10px] text-slate-400">فقط ورود</span>
                            )}
                          </td>
                        </tr>

                        {isExpanded && session.actions.length > 0 && (
                          <tr className="bg-slate-50/80">
                            <td colSpan={7} className="px-5 py-3 border-t border-slate-200/70">
                              <div className="text-[11px] font-bold text-slate-800 mb-2">
                                فهرست دقیق کارهای انجام‌شده پس از ورود ساعت {session.loginTime} ({session.loginDate}):
                              </div>
                              <div className="overflow-x-auto bg-white border border-slate-200 rounded-xl">
                                <table className="w-full text-right text-[11px]">
                                  <thead>
                                    <tr className="bg-slate-50 border-b border-slate-200 text-slate-600 font-bold">
                                      <th className="py-2 px-3 w-24">ساعت</th>
                                      <th className="py-2 px-3 w-36">بخش سامانه</th>
                                      <th className="py-2 px-3 w-32">عملیات</th>
                                      <th className="py-2 px-3">شرح و جزئیات تغییرات</th>
                                    </tr>
                                  </thead>
                                  <tbody className="divide-y divide-slate-100">
                                    {session.actions.map((act) => {
                                      const adt = splitIranDateAndTime(act.persianDateTime, act.createdAtIso);
                                      const aMeta = ACTION_META[act.action] || { label: act.action, toneClass: 'text-slate-700', badgeClass: '' };
                                      return (
                                        <tr key={act.id}>
                                          <td className="py-2 px-3 persian-num font-bold text-slate-700 whitespace-nowrap" dir="ltr">
                                            {adt.time}
                                          </td>
                                          <td className="py-2 px-3 font-semibold text-slate-800">
                                            {MODULE_LABELS[act.module] || act.module}
                                          </td>
                                          <td className={`py-2 px-3 font-bold ${aMeta.toneClass}`}>
                                            {aMeta.label}
                                          </td>
                                          <td className="py-2 px-3 text-slate-800">
                                            <div>{act.summary}</div>
                                            {Array.isArray(act.changes) && act.changes.length > 0 && (
                                              <div className="text-[10px] text-slate-500 mt-1 persian-num">
                                                {act.changes.map((c) => `${c.label}: «${c.oldValue}» ← «${c.newValue}»`).join(' | ')}
                                              </div>
                                            )}
                                          </td>
                                        </tr>
                                      );
                                    })}
                                  </tbody>
                                </table>
                              </div>
                            </td>
                          </tr>
                        )}
                      </React.Fragment>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* TAB 2: Per-User Login & Performance Summary */}
      {subTab === 'users_summary' && (
        <div className="bg-white rounded-2xl border border-slate-200 overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-right text-xs min-w-[920px]">
              <thead>
                <tr className="bg-slate-50 border-b border-slate-200 text-slate-700 font-bold">
                  <th className="py-3 px-3 text-center w-12">ردیف</th>
                  <th className="py-3 px-3 w-48">نام کاربر و نقش سازمانی</th>
                  <th className="py-3 px-3 w-32">تاریخ آخرین ورود</th>
                  <th className="py-3 px-3 w-24">ساعت آخرین ورود</th>
                  <th className="py-3 px-3 text-center w-24">تعداد ورود</th>
                  <th className="py-3 px-3 text-center w-28">ایجاد / ویرایش / حذف</th>
                  <th className="py-3 px-3 text-center w-28">اکسل / ارسال / بکاپ</th>
                  <th className="py-3 px-3">خلاصه آخرین اقدامات</th>
                  <th className="py-3 px-3 text-center w-28">جزئیات</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {userSummaries.length === 0 ? (
                  <tr>
                    <td colSpan={9} className="py-10 text-center text-slate-500">
                      کاربری با فیلترهای انتخابی یافت نشد.
                    </td>
                  </tr>
                ) : (
                  userSummaries.map((u, idx) => (
                    <tr key={u.key} className="hover:bg-slate-50/70 transition-colors">
                      <td className="py-3 px-3 text-center text-slate-500 persian-num">{toPersianDigits(idx + 1)}</td>
                      <td className="py-3 px-3">
                        <div className="font-bold text-slate-900">{u.fullName}</div>
                        <div className="text-[10px] text-slate-500 mt-0.5 flex items-center gap-1.5">
                          <span dir="ltr">{u.username}</span>
                          <span>· {u.role}</span>
                        </div>
                      </td>
                      <td className="py-3 px-3 font-bold text-slate-800 persian-num whitespace-nowrap">{u.lastLoginDate}</td>
                      <td className="py-3 px-3 font-extrabold text-sky-700 persian-num whitespace-nowrap" dir="ltr">{u.lastLoginTime}</td>
                      <td className="py-3 px-3 text-center font-bold text-sky-800 persian-num">{toPersianDigits(u.loginCount)}</td>
                      <td className="py-3 px-3 text-center font-bold text-indigo-700 persian-num">{toPersianDigits(u.mutationCount)}</td>
                      <td className="py-3 px-3 text-center font-bold text-emerald-700 persian-num">{toPersianDigits(u.opsCount)}</td>
                      <td className="py-3 px-3 text-[11px] text-slate-600">
                        {u.recentSummaries.length > 0 ? u.recentSummaries.join(' · ') : '—'}
                      </td>
                      <td className="py-3 px-3 text-center">
                        <button
                          type="button"
                          onClick={() => {
                            setSelectedUserId(u.userId || u.username);
                            setSubTab('sessions');
                          }}
                          className="px-2.5 py-1 bg-slate-100 hover:bg-indigo-50 text-slate-700 hover:text-indigo-700 rounded-lg text-[11px] font-bold cursor-pointer"
                        >
                          مشاهده نشست‌ها
                        </button>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* TAB 3: Full Event Log Table (Client-Side Paginated) */}
      {subTab === 'all' && (
        <div className="bg-white rounded-2xl border border-slate-200 overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-right text-xs min-w-[980px]">
              <thead>
                <tr className="bg-slate-50 border-b border-slate-200 text-slate-700 font-bold">
                  <th className="py-3 px-3 text-center w-12">ردیف</th>
                  <th className="py-3 px-3 w-28">تاریخ (شمسی)</th>
                  <th className="py-3 px-3 w-24">ساعت دقیق</th>
                  <th className="py-3 px-3 w-48">کاربر انجام‌دهنده</th>
                  <th className="py-3 px-3 w-36">بخش سامانه</th>
                  <th className="py-3 px-3 w-32">نوع عملیات</th>
                  <th className="py-3 px-4">شرح اقدام و رکورد هدف</th>
                  <th className="py-3 px-3 text-center w-36">جزئیات تغییرات</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {loading && logs.length === 0 ? (
                  Array.from({ length: 5 }).map((_, i) => (
                    <tr key={i}>
                      <td colSpan={8} className="py-3.5 px-4">
                        <div className="h-4 bg-slate-100 rounded animate-pulse w-full" />
                      </td>
                    </tr>
                  ))
                ) : pagedLogs.length === 0 ? (
                  <tr>
                    <td colSpan={8} className="py-12 text-center text-slate-500 space-y-2">
                      <div className="font-bold text-slate-800">هیچ رویداد امنیتی با فیلترهای انتخابی یافت نشد.</div>
                      <p className="text-[11px] text-slate-500">
                        پس از ورود کاربران یا ثبت و ویرایش رکوردها، تاریخچه کامل در این بخش نمایش داده می‌شود.
                      </p>
                    </td>
                  </tr>
                ) : (
                  pagedLogs.map((log, idx) => {
                    const rowNum = (page - 1) * PAGE_SIZE + idx + 1;
                    const actionInfo = ACTION_META[log.action] || { label: log.action, toneClass: 'text-slate-700', badgeClass: '' };
                    const hasChanges = Array.isArray(log.changes) && log.changes.length > 0;
                    const isExpanded = Boolean(expandedIds[log.id]);
                    const dt = splitIranDateAndTime(log.persianDateTime, log.createdAtIso);

                    return (
                      <React.Fragment key={log.id}>
                        <tr className="hover:bg-slate-50/70 transition-colors">
                          <td className="py-3 px-3 text-center text-slate-500 tabular-nums persian-num">
                            {toPersianDigits(rowNum)}
                          </td>
                          <td className="py-3 px-3 text-[11px] font-bold text-slate-800 tabular-nums persian-num whitespace-nowrap">
                            {dt.date}
                          </td>
                          <td className="py-3 px-3 text-[11px] font-bold text-sky-700 tabular-nums persian-num whitespace-nowrap" dir="ltr">
                            {dt.time}
                          </td>
                          <td className="py-3 px-3">
                            <div className="font-bold text-slate-900">{log.userFullName || log.username || 'کاربر سامانه'}</div>
                            <div className="text-[10px] text-slate-500 mt-0.5 flex items-center gap-1.5">
                              <span dir="ltr">{log.username || '—'}</span>
                              {log.userRole && (
                                <>
                                  <span aria-hidden="true">·</span>
                                  <span>{log.userRole}</span>
                                </>
                              )}
                            </div>
                          </td>
                          <td className="py-3 px-3 font-semibold text-slate-700">
                            {MODULE_LABELS[log.module] || log.module}
                          </td>
                          <td className={`py-3 px-3 font-bold whitespace-nowrap ${actionInfo.toneClass}`}>
                            {actionInfo.label}
                          </td>
                          <td className="py-3 px-4">
                            <div className="text-slate-900 font-medium leading-relaxed">{log.summary}</div>
                            {(log.targetLabel || (log.recordCount && log.recordCount > 1)) && (
                              <div className="text-[10px] text-slate-500 mt-0.5 flex flex-wrap items-center gap-1.5">
                                {log.targetLabel && <span>هدف: {log.targetLabel}</span>}
                                {log.targetLabel && log.recordCount && log.recordCount > 1 && <span aria-hidden="true">·</span>}
                                {log.recordCount && log.recordCount > 1 && (
                                  <span className="tabular-nums persian-num">تعداد رکورد: {toPersianDigits(log.recordCount)}</span>
                                )}
                              </div>
                            )}
                            {hasChanges && !isExpanded && (
                              <div className="mt-1.5 text-[10.5px] text-slate-600 bg-slate-50 border border-slate-200 rounded-lg px-2.5 py-1 space-y-0.5 persian-num">
                                {log.changes!.slice(0, 3).map((ch, cIdx) => (
                                  <div key={cIdx}>
                                    <span className="font-bold text-slate-800">{ch.label || ch.field}:</span>{' '}
                                    <span className="line-through text-rose-700">{ch.oldValue || 'خالی'}</span>{' '}
                                    ←{' '}
                                    <span className="font-bold text-emerald-700">{ch.newValue || 'خالی'}</span>
                                  </div>
                                ))}
                                {log.changes!.length > 3 && (
                                  <div className="text-[10px] text-indigo-700 font-semibold">
                                    + {toPersianDigits(log.changes!.length - 3)} تغییر دیگر (برای جدول کامل دکمه روبرو را بزنید)
                                  </div>
                                )}
                              </div>
                            )}
                          </td>
                          <td className="py-3 px-3 text-center">
                            {hasChanges ? (
                              <button
                                type="button"
                                onClick={() => toggleExpand(log.id)}
                                className="inline-flex items-center gap-1 px-2.5 py-1 bg-slate-100 hover:bg-indigo-50 text-slate-700 hover:text-indigo-700 rounded-lg text-[11px] font-bold transition-colors whitespace-nowrap persian-num cursor-pointer"
                              >
                                <span>مشاهده تغییرات ({toPersianDigits(log.changes!.length)})</span>
                                {isExpanded ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
                              </button>
                            ) : (
                              <span className="text-[10px] text-slate-400">ثبت بدون تغییر فیلد</span>
                            )}
                          </td>
                        </tr>

                        {isExpanded && hasChanges && (
                          <tr className="bg-slate-50/80">
                            <td colSpan={8} className="px-6 py-3.5 border-t border-slate-200/70">
                              <div className="text-[11px] font-bold text-slate-700 mb-2">
                                جدول مقایسه مقادیر قبل و بعد از ویرایش:
                              </div>
                              <div className="overflow-x-auto bg-white border border-slate-200 rounded-xl">
                                <table className="w-full text-right text-[11px]">
                                  <thead>
                                    <tr className="bg-slate-50 border-b border-slate-200 text-slate-600 font-bold">
                                      <th className="py-2 px-3 w-48">فیلد تغییریافته</th>
                                      <th className="py-2 px-3">مقدار قبلی</th>
                                      <th className="py-2 px-3">مقدار جدید</th>
                                    </tr>
                                  </thead>
                                  <tbody className="divide-y divide-slate-100">
                                    {log.changes!.map((ch, cIdx) => (
                                      <tr key={`${log.id}-ch-${cIdx}`}>
                                        <td className="py-2 px-3 font-bold text-slate-800">{ch.label || ch.field}</td>
                                        <td className="py-2 px-3 text-rose-700 tabular-nums persian-num">{ch.oldValue || '—'}</td>
                                        <td className="py-2 px-3 text-emerald-700 font-semibold tabular-nums persian-num">{ch.newValue || '—'}</td>
                                      </tr>
                                    ))}
                                  </tbody>
                                </table>
                              </div>
                            </td>
                          </tr>
                        )}
                      </React.Fragment>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>

          {/* Client-Side Pagination Footer */}
          <div className="px-4 py-3 border-t border-slate-200 bg-slate-50/70 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs text-slate-600">
            <div className="tabular-nums persian-num">
              صفحه {toPersianDigits(page)} از {toPersianDigits(totalPages)} · {toPersianDigits(filteredLogs.length)} رویداد فیلترشده در حافظه (کل سرور: {toPersianDigits(total)})
            </div>
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                disabled={page <= 1}
                onClick={() => setPage((p) => Math.max(1, p - 1))}
                className="flex items-center gap-1 px-3 py-1.5 bg-white border border-slate-200 rounded-lg hover:bg-slate-100 disabled:opacity-40 font-semibold cursor-pointer"
              >
                <ChevronRight className="w-3.5 h-3.5" />
                <span>صفحه قبل</span>
              </button>
              <button
                type="button"
                disabled={page >= totalPages}
                onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                className="flex items-center gap-1 px-3 py-1.5 bg-white border border-slate-200 rounded-lg hover:bg-slate-100 disabled:opacity-40 font-semibold cursor-pointer"
              >
                <span>صفحه بعد</span>
                <ChevronLeft className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
