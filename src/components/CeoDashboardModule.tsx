import React, { useMemo, useState, useEffect, Suspense } from 'react';
import {
  ResponsiveContainer,
  BarChart,
  Bar,
  PieChart,
  Pie,
  Cell,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  Legend,
  ComposedChart,
  Line,
} from 'recharts';
import {
  Briefcase,
  Users,
  Wallet,
  TrendingUp,
  TrendingDown,
  ShieldAlert,
  Award,
  FileSpreadsheet,
  Printer,
  FileText,
  Download,
  Building2,
  Pickaxe,
  CheckCircle2,
  AlertTriangle,
  FileCheck,
  X,
  Crown,
  BarChart3,
  Layers,
  Wrench,
  Mountain,
  Eye,
  ChevronLeft,
} from 'lucide-react';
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
  GranularDashboardReportPermissions,
  CeoProfileInfo,
} from '../types';
import { formatRial, formatPercent, toPersianDigits, getPeriodLabel } from '../utils/persian';
import { isCeoExecutiveUser } from '../utils/permissions';
import {
  classifyPayrollRoleTier,
  ROLE_TIER_ORDER,
} from '../utils/payrollAnalytics';
import {
  MINING_UNITS_CATALOG,
  buildMiningUnitsBreakdown,
} from '../utils/miningUnitsAnalytics';
import { CeoPrintModal, CeoPrintSectionPayload, SectionActionButtons } from './CeoPrintModal';
import { DetailDrilldownModal, DrilldownPayload } from './PageShell';

const CeoMiningUnitsPanel = React.lazy(() =>
  import('./CeoMiningUnitsPanel').then((m) => ({ default: m.CeoMiningUnitsPanel }))
);
const CeoVolumesPanel = React.lazy(() =>
  import('./CeoVolumesPanel').then((m) => ({ default: m.CeoVolumesPanel }))
);
const CeoMachineryPanel = React.lazy(() =>
  import('./CeoMachineryPanel').then((m) => ({ default: m.CeoMachineryPanel }))
);

const runCeoSectionExcel = (sheetName: string, rows: Record<string, any>[], fileName: string) => {
  void import('../utils/excel').then(({ exportCeoSectionToExcel }) => {
    exportCeoSectionToExcel(sheetName, rows, fileName);
  });
};

const CeoPanelFallback = () => (
  <div className="bg-white rounded-2xl border border-slate-200 p-8 text-center text-xs text-slate-500">
    در حال بارگذاری پنل تحلیلی...
  </div>
);

interface CeoDashboardModuleProps {
  users?: User[];
  currentUser?: User | null;
  ceoProfile?: CeoProfileInfo | null;
  personnel: Personnel[];
  karanehList: KaranehRecord[];
  payrollList: PayrollRecord[];
  jobGroups: JobGroup[];
  jobClassifications: JobClassificationRecord[];
  commitments: PersonnelCommitment[];
  miningVolumes: MiningVolumeRecord[];
  miningMachinery: MiningMachineryRecord[];
  unitReports?: UnitOperationalReport[];
  granularPermissions?: GranularDashboardReportPermissions;
  isSuperAdmin?: boolean;
}

const CEO_CHART_PALETTE = [
  '#1e293b', // slate-800
  '#4338ca', // indigo-700
  '#0f766e', // teal-700
  '#b45309', // amber-700
  '#6d28d9', // violet-700
  '#be123c', // rose-700
  '#0369a1', // sky-700
];

const parseFirstNumber = (raw?: string | number): number => {
  if (typeof raw === 'number') return Number.isFinite(raw) ? raw : 0;
  if (!raw) return 0;
  const persianFixed = String(raw)
    .replace(/[۰-۹]/g, (d) => String('۰۱۲۳۴۵۶۷۸۹'.indexOf(d)))
    .replace(/[٠-٩]/g, (d) => String('٠١٢٣٤٥٦٧٨٩'.indexOf(d)));
  const match = persianFixed.match(/[\d.]+/);
  return match ? Number(match[0]) || 0 : 0;
};

const sortPeriodsDesc = (periods: string[]) =>
  [...periods].sort((a, b) => b.localeCompare(a, 'en', { numeric: true }));

const formatGrowthBadge = (pct: number) => {
  if (!Number.isFinite(pct) || Math.abs(pct) < 0.05) return '۰٪ بدون تغییر';
  const sign = pct > 0 ? '+' : '-';
  return `${sign}${toPersianDigits(Math.abs(pct).toFixed(1))}٪`;
};

const ExecutiveTooltip: React.FC<any> = ({ active, payload, label, unit = 'million' }) => {
  if (!active || !payload || payload.length === 0) return null;
  return (
    <div
      dir="rtl"
      className="bg-white/95 backdrop-blur-xs border border-slate-200 rounded-xl shadow-lg p-3 text-xs text-slate-800 space-y-1.5 min-w-[190px]"
    >
      {label && <div className="font-bold text-slate-900 border-b border-slate-100 pb-1">{label}</div>}
      {payload.map((entry: any, idx: number) => {
        const val = Number(entry.value || 0);
        const isPercentSeries = String(entry.name || '').includes('٪') || String(entry.name || '').includes('درصد') || String(entry.name || '').includes('رشد');
        const formatted = isPercentSeries
          ? `${val > 0 ? '+' : ''}${toPersianDigits(val.toFixed(1))}٪`
          : unit === 'million'
          ? formatRial(Math.round(val * 1_000_000))
          : unit === 'rial'
          ? formatRial(Math.round(val))
          : unit === 'raw'
          ? toPersianDigits(Math.round(val).toLocaleString('en-US'))
          : `${toPersianDigits(val)} نفر`;
        return (
          <div key={idx} className="flex items-center justify-between gap-4">
            <span className="flex items-center gap-1.5 text-slate-600">
              <span
                className="w-2.5 h-2.5 rounded-xs shrink-0"
                style={{ backgroundColor: entry.color || entry.payload?.fill || '#1e293b' }}
              />
              <span>{entry.name}</span>
            </span>
            <span className="font-bold text-slate-900 persian-num">{formatted}</span>
          </div>
        );
      })}
    </div>
  );
};

export const CeoDashboardModule: React.FC<CeoDashboardModuleProps> = React.memo(({
  users = [],
  currentUser = null,
  ceoProfile = null,
  personnel,
  karanehList,
  payrollList,
  jobGroups,
  jobClassifications,
  commitments,
  miningVolumes,
  miningMachinery,
  unitReports = [],
  granularPermissions,
  isSuperAdmin = false,
}) => {
  const isCeoExec = isCeoExecutiveUser(currentUser);
  const canExport = isSuperAdmin || isCeoExec || (granularPermissions?.exportExcel ?? false);
  const canPrint = isSuperAdmin || isCeoExec || (granularPermissions?.print ?? false);
  const [showPrintPreview, setShowPrintPreview] = useState(false);
  const [sectionPrintPayload, setSectionPrintPayload] = useState<CeoPrintSectionPayload | null>(null);
  const [drilldownPayload, setDrilldownPayload] = useState<DrilldownPayload | null>(null);
  const [activeSectionTab, setActiveSectionTab] = useState<'overview' | 'finance' | 'volumes' | 'machinery' | 'units' | 'risks'>('overview');

  const { ceoDisplayName, ceoRoleTitle, ceoBadgeLabel } = useMemo(() => {
    const isCeoRoleStr = (r?: string) => {
      const s = String(r || '').trim();
      return s.includes('مدیر عامل') || s.includes('مدیرعامل') || s.toLowerCase() === 'ceo';
    };
    const candidates = (users || []).filter((u) => u.isActive !== false);
    const byRoleNonAdmin = candidates.find((u) => u.role !== 'super_admin' && isCeoRoleStr(u.role));
    const byRoleAny = candidates.find((u) => isCeoRoleStr(u.role));
    const byPermission = candidates.find(
      (u) =>
        u.username !== 'javadabadiyan' &&
        u.role !== 'super_admin' &&
        Boolean(u.permissions?.ceoDashboard?.view)
    );
    const matchedUser = byRoleNonAdmin || byRoleAny || byPermission;

    let rawFullName = '';
    let rawRole = '';
    if (matchedUser?.fullName?.trim()) {
      rawFullName = matchedUser.fullName.trim();
      rawRole = (matchedUser.role || '').trim();
    } else if (ceoProfile?.fullName?.trim()) {
      rawFullName = ceoProfile.fullName.trim();
      rawRole = (ceoProfile.role || '').trim();
    } else if (
      currentUser?.fullName?.trim() &&
      (isCeoRoleStr(currentUser.role) || (!isSuperAdmin && Boolean(granularPermissions?.view)))
    ) {
      rawFullName = currentUser.fullName.trim();
      rawRole = (currentUser.role || '').trim();
    }

    const cleanName = rawFullName
      .replace(/^(جناب\s+آقای\s+)?(آقای\s+)?(مهندس\s+)?/u, '')
      .trim();
    const displayName = cleanName ? `جناب آقای مهندس ${cleanName}` : 'جناب آقای مهندس';
    const roleLabel =
      !rawRole || rawRole.toLowerCase() === 'ceo' || rawRole === 'super_admin'
        ? 'مدیر عامل شرکت نگین پرتو نصر'
        : rawRole;
    const badgeText = `${displayName} — ${roleLabel}`;
    return { ceoDisplayName: displayName, ceoRoleTitle: roleLabel, ceoBadgeLabel: badgeText };
  }, [users, ceoProfile, currentUser, isSuperAdmin, granularPermissions?.view]);

  const payrollPeriods = useMemo(() => {
    const s = new Set<string>();
    payrollList.forEach((p) => {
      if (p.period) s.add(p.period);
    });
    return sortPeriodsDesc(Array.from(s));
  }, [payrollList]);

  const karanehPeriods = useMemo(() => {
    const s = new Set<string>();
    karanehList.forEach((k) => {
      if (k.period) s.add(k.period);
    });
    return sortPeriodsDesc(Array.from(s));
  }, [karanehList]);

  const [selectedPayrollPeriod, setSelectedPayrollPeriod] = useState<string>(() => payrollPeriods[0] || '');
  const [selectedKaranehPeriod, setSelectedKaranehPeriod] = useState<string>(() => karanehPeriods[0] || '');
  const [siteOrDeptFilter, setSiteOrDeptFilter] = useState<string>('all');
  const [activeRegisterTab, setActiveRegisterTab] = useState<'alerts' | 'commitments' | 'sites' | 'mining'>('alerts');

  const activePayrollPeriod =
    selectedPayrollPeriod && payrollPeriods.includes(selectedPayrollPeriod)
      ? selectedPayrollPeriod
      : payrollPeriods[0] || '';
  const prevPayrollPeriod = useMemo(() => {
    const idx = payrollPeriods.indexOf(activePayrollPeriod);
    return idx >= 0 && idx + 1 < payrollPeriods.length ? payrollPeriods[idx + 1] : '';
  }, [payrollPeriods, activePayrollPeriod]);

  const activeKaranehPeriod =
    selectedKaranehPeriod && karanehPeriods.includes(selectedKaranehPeriod)
      ? selectedKaranehPeriod
      : karanehPeriods[0] || '';
  const prevKaranehPeriod = useMemo(() => {
    const idx = karanehPeriods.indexOf(activeKaranehPeriod);
    return idx >= 0 && idx + 1 < karanehPeriods.length ? karanehPeriods[idx + 1] : '';
  }, [karanehPeriods, activeKaranehPeriod]);

  // Distinct work locations + departments for executive filter
  const siteAndDeptOptions = useMemo(() => {
    const locations = new Set<string>();
    const depts = new Set<string>();
    payrollList.forEach((p) => {
      if (p.workLocation) locations.add(p.workLocation.trim());
      if (p.department) depts.add(p.department.trim());
    });
    jobClassifications.forEach((jc) => {
      if (jc.workLocation) locations.add(jc.workLocation.trim());
      if (jc.department) depts.add(jc.department.trim());
    });
    personnel.forEach((p) => {
      if (p.department) depts.add(p.department.trim());
    });
    return {
      locations: Array.from(locations).sort((a, b) => a.localeCompare(b, 'fa')),
      departments: Array.from(depts).sort((a, b) => a.localeCompare(b, 'fa')),
    };
  }, [payrollList, jobClassifications, personnel]);

  const matchesSiteFilter = (workLocation?: string, dept?: string) => {
    if (siteOrDeptFilter === 'all') return true;
    if (siteOrDeptFilter.startsWith('loc:')) {
      return (workLocation || '').trim() === siteOrDeptFilter.slice(4);
    }
    if (siteOrDeptFilter.startsWith('dept:')) {
      return (dept || '').trim() === siteOrDeptFilter.slice(5);
    }
    return true;
  };

  const classificationByCode = useMemo(() => {
    const m = new Map<string, JobClassificationRecord>();
    jobClassifications.forEach((jc) => {
      if (jc.personnelCode) m.set(String(jc.personnelCode).trim(), jc);
    });
    return m;
  }, [jobClassifications]);

  const filteredPersonnel = useMemo(() => {
    return personnel.filter((p) => {
      const jc = classificationByCode.get(String(p.personnelCode || '').trim());
      return matchesSiteFilter(jc?.workLocation, p.department);
    });
  }, [personnel, classificationByCode, siteOrDeptFilter]);

  const filteredPersonnelCodes = useMemo(
    () => new Set(filteredPersonnel.map((p) => String(p.personnelCode || '').trim())),
    [filteredPersonnel]
  );

  const currPayrollRecords = useMemo(
    () =>
      payrollList.filter(
        (r) => r.period === activePayrollPeriod && matchesSiteFilter(r.workLocation, r.department)
      ),
    [payrollList, activePayrollPeriod, siteOrDeptFilter]
  );

  const prevPayrollRecords = useMemo(
    () =>
      payrollList.filter(
        (r) => r.period === prevPayrollPeriod && matchesSiteFilter(r.workLocation, r.department)
      ),
    [payrollList, prevPayrollPeriod, siteOrDeptFilter]
  );

  const currKaranehRecords = useMemo(
    () =>
      karanehList.filter((k) => {
        if (k.period !== activeKaranehPeriod) return false;
        const jc = classificationByCode.get(String(k.personnelCode || '').trim());
        return matchesSiteFilter(jc?.workLocation, k.department);
      }),
    [karanehList, activeKaranehPeriod, classificationByCode, siteOrDeptFilter]
  );

  const prevKaranehRecords = useMemo(
    () =>
      karanehList.filter((k) => {
        if (k.period !== prevKaranehPeriod) return false;
        const jc = classificationByCode.get(String(k.personnelCode || '').trim());
        return matchesSiteFilter(jc?.workLocation, k.department);
      }),
    [karanehList, prevKaranehPeriod, classificationByCode, siteOrDeptFilter]
  );

  const filteredCommitments = useMemo(() => {
    if (siteOrDeptFilter === 'all') return commitments;
    return commitments.filter((c) => filteredPersonnelCodes.has(String(c.personnelCode || '').trim()));
  }, [commitments, siteOrDeptFilter, filteredPersonnelCodes]);

  const filteredClassifications = useMemo(
    () => jobClassifications.filter((jc) => matchesSiteFilter(jc.workLocation, jc.department)),
    [jobClassifications, siteOrDeptFilter]
  );

  // Financial & Executive KPIs + Full MoM Growth/Decline Percentages
  const payrollTotals = useMemo(() => {
    const net = currPayrollRecords.reduce((s, r) => s + Number(r.netPayable || 0), 0);
    const prevNet = prevPayrollRecords.reduce((s, r) => s + Number(r.netPayable || 0), 0);
    const benefits = currPayrollRecords.reduce((s, r) => s + Number(r.totalBenefits || 0), 0);
    const prevBenefits = prevPayrollRecords.reduce((s, r) => s + Number(r.totalBenefits || 0), 0);
    const deductions = currPayrollRecords.reduce((s, r) => s + Number(r.totalDeductions || 0), 0);
    const tax = currPayrollRecords.reduce((s, r) => s + Number(r.taxAmount || 0), 0);
    const prevTax = prevPayrollRecords.reduce((s, r) => s + Number(r.taxAmount || 0), 0);
    const overtime = currPayrollRecords.reduce((s, r) => s + Number(r.overtimeAmount || 0), 0);
    const prevOvertime = prevPayrollRecords.reduce((s, r) => s + Number(r.overtimeAmount || 0), 0);
    const growthPct = prevNet > 0 ? ((net - prevNet) / prevNet) * 100 : 0;
    const benefitsGrowthPct = prevBenefits > 0 ? ((benefits - prevBenefits) / prevBenefits) * 100 : 0;
    const overtimeGrowthPct = prevOvertime > 0 ? ((overtime - prevOvertime) / prevOvertime) * 100 : 0;
    const taxGrowthPct = prevTax > 0 ? ((tax - prevTax) / prevTax) * 100 : 0;
    const avgNet = currPayrollRecords.length > 0 ? Math.round(net / currPayrollRecords.length) : 0;
    const prevAvgNet = prevPayrollRecords.length > 0 ? Math.round(prevNet / prevPayrollRecords.length) : 0;
    const avgNetGrowthPct = prevAvgNet > 0 ? ((avgNet - prevAvgNet) / prevAvgNet) * 100 : 0;
    const headcountGrowthPct =
      prevPayrollRecords.length > 0
        ? ((currPayrollRecords.length - prevPayrollRecords.length) / prevPayrollRecords.length) * 100
        : 0;
    return {
      net,
      prevNet,
      benefits,
      prevBenefits,
      deductions,
      tax,
      prevTax,
      overtime,
      prevOvertime,
      growthPct,
      benefitsGrowthPct,
      overtimeGrowthPct,
      taxGrowthPct,
      avgNet,
      prevAvgNet,
      avgNetGrowthPct,
      headcountGrowthPct,
    };
  }, [currPayrollRecords, prevPayrollRecords]);

  const karanehTotals = useMemo(() => {
    const vals = currKaranehRecords.map((k) => Number(k.finalKaraneh || 0));
    const total = vals.reduce((s, v) => s + v, 0);
    const prevTotal = prevKaranehRecords.reduce((s, k) => s + Number(k.finalKaraneh || 0), 0);
    const overtimeBonus = currKaranehRecords.reduce((s, k) => s + Number(k.overtimeBonus || 0), 0);
    const growthPct = prevTotal > 0 ? ((total - prevTotal) / prevTotal) * 100 : 0;
    const avg = currKaranehRecords.length > 0 ? Math.round(total / currKaranehRecords.length) : 0;
    const prevAvg = prevKaranehRecords.length > 0 ? Math.round(prevTotal / prevKaranehRecords.length) : 0;
    const avgGrowthPct = prevAvg > 0 ? ((avg - prevAvg) / prevAvg) * 100 : 0;
    const max = vals.length > 0 ? Math.max(...vals) : 0;
    const min = vals.length > 0 ? Math.min(...vals) : 0;
    return { total, prevTotal, overtimeBonus, growthPct, avg, prevAvg, avgGrowthPct, max, min };
  }, [currKaranehRecords, prevKaranehRecords]);

  const activeWorkforce = useMemo(
    () => filteredPersonnel.filter((p) => p.status === 'فعال').length,
    [filteredPersonnel]
  );
  const docsCompletedCount = useMemo(
    () =>
      filteredPersonnel.filter(
        (p) =>
          Boolean(p.documents?.nationalCardImage) ||
          Boolean(p.documents?.shenasnamehPages && p.documents.shenasnamehPages.length > 0)
      ).length,
    [filteredPersonnel]
  );
  const totalBaseSalaryOrder = useMemo(
    () => filteredPersonnel.reduce((s, p) => s + Number(p.baseSalary || 0), 0),
    [filteredPersonnel]
  );

  // Commitment financial exposure & alerts
  const commitmentAnalysis = useMemo(() => {
    const active = filteredCommitments.filter((c) => !c.isArchived && c.status === 'جاری و معتبر');
    const totalCurrentAmount = active.reduce((s, c) => s + Number(c.amount || 0), 0);
    const totalTaken = active.reduce((s, c) => s + Number(c.previouslyTakenAmount || 0), 0);
    const totalCeiling = active.reduce((s, c) => s + Number(c.maxAllowedAmount || c.amount || 0), 0);
    const utilizationPct = totalCeiling > 0 ? ((totalCurrentAmount + totalTaken) / totalCeiling) * 100 : 0;

    const riskRows = active.map((c) => {
      const ceiling = Number(c.maxAllowedAmount || c.amount || 0);
      const used = Number(c.amount || 0) + Number(c.previouslyTakenAmount || 0);
      const util = ceiling > 0 ? (used / ceiling) * 100 : 0;
      let riskNote = 'وضعیت عادی';
      if (util > 100) riskNote = 'تجاوز از سقف مجاز تعهد';
      else if (util >= 85) riskNote = 'نزدیک به سقف مجاز (بالای ۸۵٪)';
      else if (!c.guarantorName) riskNote = 'بدون ضامن ثبت‌شده';
      return {
        personnelCode: c.personnelCode,
        personnelName: c.personnelName,
        commitmentType: c.commitmentType,
        status: c.status,
        amount: Number(c.amount || 0),
        previouslyTaken: Number(c.previouslyTakenAmount || 0),
        maxAllowed: ceiling,
        utilizationPercent: util,
        endDate: c.endDate || 'نامشخص',
        riskNote,
        isHighRisk: util >= 85 || !c.guarantorName,
      };
    });

    return {
      activeCount: active.length,
      archivedCount: filteredCommitments.filter((c) => c.isArchived).length,
      totalCurrentAmount,
      totalCeiling,
      utilizationPct,
      riskRows,
      highRiskCount: riskRows.filter((r) => r.isHighRisk).length,
    };
  }, [filteredCommitments]);

  // Mining Classification Metrics
  const miningMetrics = useMemo(() => {
    const total = filteredClassifications.length;
    const totalMiningDays = filteredClassifications.reduce(
      (s, jc) => s + parseFirstNumber(jc.miningExperienceDays),
      0
    );
    const avgMiningDays = total > 0 ? Math.round(totalMiningDays / total) : 0;
    const nearUpgradeCount = filteredClassifications.filter((jc) => {
      const gap = (jc.nextGroupGap || '').trim();
      if (!gap) return false;
      const num = parseFirstNumber(gap);
      return gap.includes('آماده') || gap.includes('ماه') || (num > 0 && num <= 1);
    }).length;

    return { total, avgMiningDays, nearUpgradeCount };
  }, [filteredClassifications]);

  // Site / Department Consolidated Cost Breakdown + MoM Growth %
  const siteAndDeptCosts = useMemo(() => {
    const map = new Map<
      string,
      {
        name: string;
        personnelCount: number;
        payrollRecordsCount: number;
        totalNetPayroll: number;
        prevNetPayroll: number;
        totalBenefits: number;
        totalTax: number;
        overtimeCost: number;
        totalKaraneh: number;
        prevKaraneh: number;
      }
    >();

    const ensure = (name: string) => {
      const key = (name || 'تعیین نشده').trim();
      if (!map.has(key)) {
        map.set(key, {
          name: key,
          personnelCount: 0,
          payrollRecordsCount: 0,
          totalNetPayroll: 0,
          prevNetPayroll: 0,
          totalBenefits: 0,
          totalTax: 0,
          overtimeCost: 0,
          totalKaraneh: 0,
          prevKaraneh: 0,
        });
      }
      return map.get(key)!;
    };

    filteredPersonnel.forEach((p) => {
      const jc = classificationByCode.get(String(p.personnelCode || '').trim());
      const bucketName = jc?.workLocation || p.department || 'ستاد و نامشخص';
      ensure(bucketName).personnelCount += 1;
    });

    currPayrollRecords.forEach((r) => {
      const bucketName = r.workLocation || r.department || 'ستاد و نامشخص';
      const b = ensure(bucketName);
      b.payrollRecordsCount += 1;
      b.totalNetPayroll += Number(r.netPayable || 0);
      b.totalBenefits += Number(r.totalBenefits || 0);
      b.totalTax += Number(r.taxAmount || 0);
      b.overtimeCost += Number(r.overtimeAmount || 0);
    });

    prevPayrollRecords.forEach((r) => {
      const bucketName = r.workLocation || r.department || 'ستاد و نامشخص';
      ensure(bucketName).prevNetPayroll += Number(r.netPayable || 0);
    });

    currKaranehRecords.forEach((k) => {
      const jc = classificationByCode.get(String(k.personnelCode || '').trim());
      const bucketName = jc?.workLocation || k.department || 'ستاد و نامشخص';
      ensure(bucketName).totalKaraneh += Number(k.finalKaraneh || 0);
    });

    prevKaranehRecords.forEach((k) => {
      const jc = classificationByCode.get(String(k.personnelCode || '').trim());
      const bucketName = jc?.workLocation || k.department || 'ستاد و نامشخص';
      ensure(bucketName).prevKaraneh += Number(k.finalKaraneh || 0);
    });

    return Array.from(map.values())
      .map((item) => ({
        ...item,
        avgNetPayroll:
          item.payrollRecordsCount > 0 ? Math.round(item.totalNetPayroll / item.payrollRecordsCount) : 0,
        payrollGrowthPct:
          item.prevNetPayroll > 0 ? ((item.totalNetPayroll - item.prevNetPayroll) / item.prevNetPayroll) * 100 : 0,
        karanehGrowthPct:
          item.prevKaraneh > 0 ? ((item.totalKaraneh - item.prevKaraneh) / item.prevKaraneh) * 100 : 0,
        netMillion: Number((item.totalNetPayroll / 1_000_000).toFixed(1)),
        karanehMillion: Number((item.totalKaraneh / 1_000_000).toFixed(1)),
        overtimeMillion: Number((item.overtimeCost / 1_000_000).toFixed(1)),
      }))
      .sort((a, b) => b.totalNetPayroll + b.totalKaraneh - (a.totalNetPayroll + a.totalKaraneh));
  }, [filteredPersonnel, currPayrollRecords, prevPayrollRecords, currKaranehRecords, prevKaranehRecords, classificationByCode]);

  // Multi-Period Trend (Payroll Net + Karaneh + MoM Growth % across periods) — single O(N) Map pass
  const monthlyTrendData = useMemo(() => {
    const payrollByPeriod = new Map<string, { total: number; count: number }>();
    const karanehByPeriod = new Map<string, { total: number; count: number }>();
    const allPeriodsSet = new Set<string>();

    for (let i = 0; i < payrollList.length; i++) {
      const r = payrollList[i];
      if (!r.period) continue;
      allPeriodsSet.add(r.period);
      if (!matchesSiteFilter(r.workLocation, r.department)) continue;
      let entry = payrollByPeriod.get(r.period);
      if (!entry) {
        entry = { total: 0, count: 0 };
        payrollByPeriod.set(r.period, entry);
      }
      entry.total += Number(r.netPayable || 0);
      entry.count += 1;
    }

    for (let i = 0; i < karanehList.length; i++) {
      const k = karanehList[i];
      if (!k.period) continue;
      allPeriodsSet.add(k.period);
      const jc = classificationByCode.get(String(k.personnelCode || '').trim());
      if (!matchesSiteFilter(jc?.workLocation, k.department)) continue;
      let entry = karanehByPeriod.get(k.period);
      if (!entry) {
        entry = { total: 0, count: 0 };
        karanehByPeriod.set(k.period, entry);
      }
      entry.total += Number(k.finalKaraneh || 0);
      entry.count += 1;
    }

    const sliced = Array.from(allPeriodsSet)
      .sort((a, b) => a.localeCompare(b, 'en', { numeric: true }))
      .slice(-8);

    return sliced.map((period, idx) => {
      const pr = payrollByPeriod.get(period);
      const kr = karanehByPeriod.get(period);
      const prTotal = pr?.total || 0;
      const krTotal = kr?.total || 0;
      const prevPr = idx > 0 ? (payrollByPeriod.get(sliced[idx - 1])?.total || 0) : 0;
      const growthPct = prevPr > 0 ? Number((((prTotal - prevPr) / prevPr) * 100).toFixed(1)) : 0;
      return {
        period: toPersianDigits(period),
        rawPeriod: period,
        payrollTotal: prTotal,
        karanehTotal: krTotal,
        payrollMillion: Number((prTotal / 1_000_000).toFixed(1)),
        karanehMillion: Number((krTotal / 1_000_000).toFixed(1)),
        growthPct,
        headcount: Math.max(pr?.count || 0, kr?.count || 0),
      };
    });
  }, [payrollList, karanehList, classificationByCode, siteOrDeptFilter]);

  // Unit Karaneh Min / Avg / Max + MoM Growth %
  const unitKaranehBreakdown = useMemo(() => {
    const map = new Map<string, { unitName: string; vals: number[]; prevTotal: number }>();
    currKaranehRecords.forEach((k) => {
      const u = (k.department || 'نامشخص').trim();
      if (!map.has(u)) map.set(u, { unitName: u, vals: [], prevTotal: 0 });
      map.get(u)!.vals.push(Number(k.finalKaraneh || 0));
    });
    prevKaranehRecords.forEach((k) => {
      const u = (k.department || 'نامشخص').trim();
      if (!map.has(u)) map.set(u, { unitName: u, vals: [], prevTotal: 0 });
      map.get(u)!.prevTotal += Number(k.finalKaraneh || 0);
    });
    return Array.from(map.values())
      .map((item) => {
        const count = item.vals.length;
        const total = item.vals.reduce((s, v) => s + v, 0);
        const avg = count > 0 ? Math.round(total / count) : 0;
        const max = count > 0 ? Math.max(...item.vals) : 0;
        const min = count > 0 ? Math.min(...item.vals) : 0;
        const growthPct = item.prevTotal > 0 ? ((total - item.prevTotal) / item.prevTotal) * 100 : 0;
        return {
          unitName: item.unitName,
          count,
          total,
          prevTotal: item.prevTotal,
          avg,
          max,
          min,
          growthPct,
          avgMillion: Number((avg / 1_000_000).toFixed(2)),
          maxMillion: Number((max / 1_000_000).toFixed(2)),
          minMillion: Number((min / 1_000_000).toFixed(2)),
        };
      })
      .sort((a, b) => b.total - a.total);
  }, [currKaranehRecords, prevKaranehRecords]);

  // Role Tier Analysis (مدیر / رئیس / مسئول / کارشناس / اپراتور / سایر) + MoM Growth %
  const roleTierStats = useMemo(() => {
    const map = new Map<string, { tier: string; count: number; totalNet: number; prevTotalNet: number; values: number[] }>();
    ROLE_TIER_ORDER.forEach((t) => map.set(t, { tier: t, count: 0, totalNet: 0, prevTotalNet: 0, values: [] }));

    if (currPayrollRecords.length > 0) {
      currPayrollRecords.forEach((r) => {
        const tier = classifyPayrollRoleTier(r.position, r.jobTitle);
        const entry = map.get(tier)!;
        const net = Number(r.netPayable || 0);
        entry.count += 1;
        entry.totalNet += net;
        entry.values.push(net);
      });
      prevPayrollRecords.forEach((r) => {
        const tier = classifyPayrollRoleTier(r.position, r.jobTitle);
        const entry = map.get(tier)!;
        entry.prevTotalNet += Number(r.netPayable || 0);
      });
    } else {
      filteredPersonnel.forEach((p) => {
        const tier = classifyPayrollRoleTier(p.position, '');
        const entry = map.get(tier)!;
        const sal = Number(p.baseSalary || 0);
        entry.count += 1;
        entry.totalNet += sal;
        entry.values.push(sal);
      });
    }

    return Array.from(map.values())
      .filter((x) => x.count > 0)
      .map((x, idx) => ({
        tier: x.tier,
        count: x.count,
        totalNet: x.totalNet,
        prevTotalNet: x.prevTotalNet,
        growthPct: x.prevTotalNet > 0 ? ((x.totalNet - x.prevTotalNet) / x.prevTotalNet) * 100 : 0,
        avgNet: x.count > 0 ? Math.round(x.totalNet / x.count) : 0,
        maxNet: x.values.length > 0 ? Math.max(...x.values) : 0,
        minNet: x.values.length > 0 ? Math.min(...x.values) : 0,
        totalMillion: Number((x.totalNet / 1_000_000).toFixed(1)),
        avgMillion: x.count > 0 ? Number((x.totalNet / x.count / 1_000_000).toFixed(1)) : 0,
        color: CEO_CHART_PALETTE[idx % CEO_CHART_PALETTE.length],
      }));
  }, [currPayrollRecords, prevPayrollRecords, filteredPersonnel]);

  // Job Groups Distribution for CEO View
  const ceoJobGroupStats = useMemo(() => {
    const map = new Map<string, { label: string; count: number; totalSalary: number }>();
    filteredPersonnel.forEach((p) => {
      const matched = jobGroups.find((g) => g.id === p.jobGroupId);
      const jc = classificationByCode.get(String(p.personnelCode || '').trim());
      const label = matched ? matched.code : jc?.jobGroup || p.jobGroupName || 'سایر';
      const cur = map.get(label) || { label, count: 0, totalSalary: 0 };
      cur.count += 1;
      cur.totalSalary += Number(p.baseSalary || 0);
      map.set(label, cur);
    });
    return Array.from(map.values())
      .sort((a, b) => b.count - a.count)
      .map((item, idx) => ({
        ...item,
        avgSalary: item.count > 0 ? Math.round(item.totalSalary / item.count) : 0,
        color: CEO_CHART_PALETTE[idx % CEO_CHART_PALETTE.length],
      }));
  }, [filteredPersonnel, jobGroups, classificationByCode]);

  // Executive Risk & Action Alerts
  const executiveAlerts = useMemo(() => {
    const alerts: { severity: 'high' | 'medium' | 'info'; category: string; title: string; detail: string }[] = [];

    const overCeiling = commitmentAnalysis.riskRows.filter((r) => r.utilizationPercent >= 85);
    if (overCeiling.length > 0) {
      alerts.push({
        severity: 'high',
        category: 'ریسک مالی تعهدات',
        title: `${toPersianDigits(overCeiling.length)} فقره تعهد پرسنلی در آستانه یا بالاتر از سقف مجاز`,
        detail: `بالاترین مورد: ${overCeiling[0].personnelName} (${formatPercent(overCeiling[0].utilizationPercent)} مصرف سقف)`,
      });
    }

    const missingDocs = filteredPersonnel.filter(
      (p) => !p.documents?.nationalCardImage && !(p.documents?.shenasnamehPages && p.documents.shenasnamehPages.length > 0)
    );
    if (missingDocs.length > 0) {
      alerts.push({
        severity: 'medium',
        category: 'انطباق پرونده پرسنلی',
        title: `${toPersianDigits(missingDocs.length)} پرونده پرسنلی فاقد تصویر کارت ملی یا شناسنامه اسکن‌شده`,
        detail: `پوشش مدارک فعلی: ${formatPercent(
          filteredPersonnel.length > 0 ? (docsCompletedCount / filteredPersonnel.length) * 100 : 0
        )}`,
      });
    }

    if (miningMetrics.nearUpgradeCount > 0) {
      alerts.push({
        severity: 'info',
        category: 'طبقه‌بندی مشاغل معدنی',
        title: `${toPersianDigits(miningMetrics.nearUpgradeCount)} نفر از کارکنان در آستانه ارتقای گروه شغلی`,
        detail: 'نیازمند پیش‌بینی بودجه اصلاح احکام و سابقه معدنی در دوره آتی',
      });
    }

    if (payrollTotals.overtime > 0 && payrollTotals.net > 0) {
      const overtimeRatio = (payrollTotals.overtime / payrollTotals.net) * 100;
      if (overtimeRatio >= 12) {
        alerts.push({
          severity: 'medium',
          category: 'هزینه اضافه‌کاری',
          title: `سهم اضافه‌کاری ${formatPercent(overtimeRatio)} از خالص پرداختی دوره است`,
          detail: `مجموع اضافه‌کار دوره: ${formatRial(payrollTotals.overtime)}`,
        });
      }
    }

    if (prevPayrollRecords.length > 0 && currPayrollRecords.length > 0) {
      const prevMap = new Map(prevPayrollRecords.map((r) => [String(r.personnelCode).trim(), r]));
      const jumps = currPayrollRecords.filter((r) => {
        const prev = prevMap.get(String(r.personnelCode).trim());
        if (!prev || prev.netPayable <= 0) return false;
        return Math.abs((r.netPayable - prev.netPayable) / prev.netPayable) >= 0.25;
      });
      if (jumps.length > 0) {
        alerts.push({
          severity: 'high',
          category: 'نوسان حقوقی بالای ۲۵٪',
          title: `${toPersianDigits(jumps.length)} فیش حقوقی دارای جهش یا افت بیش از ۲۵٪ نسبت به ماه قبل`,
          detail: `نمونه: ${jumps[0].fullName} (${jumps[0].workLocation || jumps[0].department || 'ستاد'})`,
        });
      }
    }

    return alerts;
  }, [
    commitmentAnalysis.riskRows,
    filteredPersonnel,
    docsCompletedCount,
    miningMetrics.nearUpgradeCount,
    payrollTotals,
    prevPayrollRecords,
    currPayrollRecords,
  ]);

  const miningUnitsBreakdown = useMemo(
    () =>
      buildMiningUnitsBreakdown({
        personnel: filteredPersonnel,
        currPayrollRecords,
        prevPayrollRecords,
        currKaranehRecords,
        prevKaranehRecords,
        commitments: filteredCommitments,
        classifications: filteredClassifications,
        miningVolumes,
        miningMachinery,
        unitReports,
      }),
    [filteredPersonnel, currPayrollRecords, prevPayrollRecords, currKaranehRecords, prevKaranehRecords, filteredCommitments, filteredClassifications, miningVolumes, miningMachinery, unitReports]
  );

  const unitReportsSummaryByUnit = useMemo(() => {
    const map = new Map<string, { unitName: string; reportsCount: number; actualSum: number; prevSum: number; targetSum: number; latestPeriod: string }>();
    unitReports.forEach((r) => {
      const key = (r.unitName || 'نامشخص').trim();
      if (!map.has(key)) {
        map.set(key, {
          unitName: key,
          reportsCount: 0,
          actualSum: 0,
          prevSum: 0,
          targetSum: 0,
          latestPeriod: r.period || '',
        });
      }
      const bucket = map.get(key)!;
      bucket.reportsCount += 1;
      bucket.actualSum += Number(r.actualValue || 0);
      bucket.prevSum += Number(r.previousValue || 0);
      bucket.targetSum += Number(r.targetValue || 0);
      if ((r.period || '').localeCompare(bucket.latestPeriod) > 0) {
        bucket.latestPeriod = r.period;
      }
    });
    return Array.from(map.values()).sort((a, b) => b.actualSum - a.actualSum);
  }, [unitReports]);

  const latestVolPeriod = useMemo(() => {
    const ps = Array.from(new Set(miningVolumes.map((v) => v.period).filter(Boolean))).sort((a, b) =>
      b.localeCompare(a)
    );
    return ps[0] || '';
  }, [miningVolumes]);

  const prevVolPeriod = useMemo(() => {
    const ps = Array.from(new Set(miningVolumes.map((v) => v.period).filter(Boolean))).sort((a, b) =>
      b.localeCompare(a)
    );
    return ps[1] || '';
  }, [miningVolumes]);

  const miningOpsSummary = useMemo(() => {
    const currVolList = miningVolumes.filter((v) => v.period === latestVolPeriod);
    const prevVolList = miningVolumes.filter((v) => v.period === prevVolPeriod);
    const currVolSum = currVolList.reduce((s, v) => s + Number(v.volumeValue || 0), 0);
    const prevVolSum = prevVolList.reduce((s, v) => s + Number(v.volumeValue || 0), 0);
    const targetVolSum = currVolList.reduce((s, v) => s + Number(v.targetVolume || 0), 0);
    const volGrowthPct = prevVolSum > 0 ? ((currVolSum - prevVolSum) / prevVolSum) * 100 : 0;
    const volAchievementPct = targetVolSum > 0 ? (currVolSum / targetVolSum) * 100 : 0;

    const unitMap = new Map<string, { unitName: string; prevVol: number; currVol: number; targetVol: number }>();
    currVolList.forEach((v) => {
      const u = (v.unitName || 'نامشخص').trim();
      if (!unitMap.has(u)) unitMap.set(u, { unitName: u, prevVol: 0, currVol: 0, targetVol: 0 });
      const b = unitMap.get(u)!;
      b.currVol += Number(v.volumeValue || 0);
      b.targetVol += Number(v.targetVolume || 0);
    });
    prevVolList.forEach((v) => {
      const u = (v.unitName || 'نامشخص').trim();
      if (!unitMap.has(u)) unitMap.set(u, { unitName: u, prevVol: 0, currVol: 0, targetVol: 0 });
      unitMap.get(u)!.prevVol += Number(v.volumeValue || 0);
    });
    const perUnitVolumeRows = Array.from(unitMap.values()).map((u) => ({
      ...u,
      growthPct: u.prevVol > 0 ? ((u.currVol - u.prevVol) / u.prevVol) * 100 : 0,
      achievementPct: u.targetVol > 0 ? (u.currVol / u.targetVol) * 100 : 0,
    }));

    const totalFleet = miningMachinery.length;
    const readyFleet = miningMachinery.filter((m) => m.status === 'آماده به کار').length;
    const brokenFleet = miningMachinery.filter((m) => m.status === 'خراب / در تعمیرگاه').length;
    const waitingPartsFleet = miningMachinery.filter((m) => m.status === 'در انتظار قطعه').length;
    const periodicFleet = miningMachinery.filter((m) => m.status === 'سرویس دوره‌ای').length;
    const readinessPct = totalFleet > 0 ? (readyFleet / totalFleet) * 100 : 0;

    return {
      currVolSum,
      prevVolSum,
      targetVolSum,
      volGrowthPct,
      volAchievementPct,
      perUnitVolumeRows,
      totalFleet,
      readyFleet,
      brokenFleet,
      waitingPartsFleet,
      periodicFleet,
      readinessPct,
    };
  }, [miningVolumes, miningMachinery, latestVolPeriod, prevVolPeriod]);

  const growthSummaryRows = useMemo(
    () => [
      {
        section: 'حقوق و دستمزد',
        metric: 'جمع خالص پرداختی حقوق',
        prevValue: formatRial(payrollTotals.prevNet),
        currValue: formatRial(payrollTotals.net),
        changePct: formatGrowthBadge(payrollTotals.growthPct),
        note: `مقایسه ${activePayrollPeriod || '-'} نسبت به ${prevPayrollPeriod || 'ماه قبل'}`,
      },
      {
        section: 'حقوق و دستمزد',
        metric: 'میانگین سرانه دریافتی پرسنل',
        prevValue: formatRial(payrollTotals.prevAvgNet),
        currValue: formatRial(payrollTotals.avgNet),
        changePct: formatGrowthBadge(payrollTotals.avgNetGrowthPct),
        note: `تعداد فیش دوره: ${toPersianDigits(currPayrollRecords.length)}`,
      },
      {
        section: 'حقوق و دستمزد',
        metric: 'جمع هزینه اضافه‌کاری',
        prevValue: formatRial(payrollTotals.prevOvertime),
        currValue: formatRial(payrollTotals.overtime),
        changePct: formatGrowthBadge(payrollTotals.overtimeGrowthPct),
        note: 'سنجش روند اضافه‌کاری ماهانه',
      },
      {
        section: 'حقوق و دستمزد',
        metric: 'جمع مزایا و فوق‌العاده‌ها',
        prevValue: formatRial(payrollTotals.prevBenefits),
        currValue: formatRial(payrollTotals.benefits),
        changePct: formatGrowthBadge(payrollTotals.benefitsGrowthPct),
        note: 'روند پرداخت مزایا نسبت به ماه قبل',
      },
      {
        section: 'کارانه و بهره‌وری',
        metric: 'بودجه کل کارانه دوره',
        prevValue: formatRial(karanehTotals.prevTotal),
        currValue: formatRial(karanehTotals.total),
        changePct: formatGrowthBadge(karanehTotals.growthPct),
        note: `مقایسه ${activeKaranehPeriod || '-'} نسبت به ${prevKaranehPeriod || 'ماه قبل'}`,
      },
      {
        section: 'کارانه و بهره‌وری',
        metric: 'میانگین کارانه هر نفر',
        prevValue: formatRial(karanehTotals.prevAvg),
        currValue: formatRial(karanehTotals.avg),
        changePct: formatGrowthBadge(karanehTotals.avgGrowthPct),
        note: `بیشترین: ${formatRial(karanehTotals.max)} | کمترین: ${formatRial(karanehTotals.min)}`,
      },
      {
        section: 'عملیات و تولید معدن',
        metric: 'حجم کل عملیات و استخراج',
        prevValue: toPersianDigits(miningOpsSummary.prevVolSum.toLocaleString('en-US')),
        currValue: toPersianDigits(miningOpsSummary.currVolSum.toLocaleString('en-US')),
        changePct: formatGrowthBadge(miningOpsSummary.volGrowthPct),
        note: `تحقق هدف مصوب: ${toPersianDigits(miningOpsSummary.volAchievementPct.toFixed(1))}٪`,
      },
      {
        section: 'ناوگان و تعمیرگاه',
        metric: 'ضریب آماده‌به‌کاری ناوگان سنگین',
        prevValue: `${toPersianDigits(miningOpsSummary.totalFleet)} کل دستگاه`,
        currValue: `${toPersianDigits(miningOpsSummary.readyFleet)} آماده / ${toPersianDigits(miningOpsSummary.totalFleet - miningOpsSummary.readyFleet)} متوقف`,
        changePct: `${toPersianDigits(miningOpsSummary.readinessPct.toFixed(1))}٪ آماده به کار`,
        note: `خراب: ${toPersianDigits(miningOpsSummary.brokenFleet)} | انتظار قطعه: ${toPersianDigits(miningOpsSummary.waitingPartsFleet)}`,
      },
    ],
    [payrollTotals, karanehTotals, miningOpsSummary, activePayrollPeriod, prevPayrollPeriod, activeKaranehPeriod, prevKaranehPeriod, currPayrollRecords.length]
  );

  const selectedFilterLabel =
    siteOrDeptFilter === 'all'
      ? 'کل شرکت و تمام مجتمع‌های معدنی'
      : siteOrDeptFilter.startsWith('loc:')
      ? `محل خدمت: ${siteOrDeptFilter.slice(4)}`
      : `واحد: ${siteOrDeptFilter.slice(5)}`;

  // --- Universal Interactive Drill-Down Builders ---
  const openPersonnelDrilldown = (title: string, subtitle: string, list: Personnel[]) => {
    setDrilldownPayload({
      title,
      subtitle,
      summaryStats: [
        { label: 'تعداد کل', value: `${toPersianDigits(list.length)} نفر`, tone: 'indigo' },
        { label: 'شاغل فعال', value: `${toPersianDigits(list.filter((p) => p.status === 'فعال').length)} نفر`, tone: 'emerald' },
        { label: 'جمع حقوق پایه حکم', value: formatRial(list.reduce((s, p) => s + Number(p.baseSalary || 0), 0)) },
      ],
      columns: [
        { key: 'code', label: 'کد پرسنلی', isNumeric: true },
        { key: 'fullName', label: 'نام و نام خانوادگی', highlight: true },
        { key: 'dept', label: 'واحد / محل خدمت' },
        { key: 'position', label: 'پست سازمانی' },
        { key: 'employment', label: 'نوع استخدام' },
        { key: 'status', label: 'وضعیت' },
        { key: 'baseSalary', label: 'حقوق پایه حکم', isNumeric: true },
      ],
      rows: list.map((p) => {
        const jc = classificationByCode.get(String(p.personnelCode || '').trim());
        return {
          code: toPersianDigits(p.personnelCode || '—'),
          __raw_code: p.personnelCode || '',
          fullName: p.fullName,
          dept: jc?.workLocation ? `${p.department || '—'} (${jc.workLocation})` : (p.department || '—'),
          position: p.position || jc?.position || '—',
          employment: p.employmentType || '—',
          status: p.status || '—',
          baseSalary: formatRial(p.baseSalary || 0),
          __raw_baseSalary: Number(p.baseSalary || 0),
        };
      }),
      excelSheetName: 'جزئیات_پرسنل',
      excelFileName: 'جزئیات_پرسنل_مدیرعامل.xlsx',
    });
  };

  const openPayrollDrilldown = (
    title: string,
    subtitle: string,
    currList: PayrollRecord[],
    prevList: PayrollRecord[] = []
  ) => {
    const prevByCode = new Map<string, PayrollRecord>();
    prevList.forEach((r) => {
      if (r.personnelCode) prevByCode.set(String(r.personnelCode).trim(), r);
    });
    const totalNet = currList.reduce((s, r) => s + Number(r.netPayable || 0), 0);
    const totalOvertime = currList.reduce((s, r) => s + Number(r.overtimeAmount || 0), 0);
    const totalBenefits = currList.reduce((s, r) => s + Number(r.totalBenefits || 0), 0);
    setDrilldownPayload({
      title,
      subtitle,
      summaryStats: [
        { label: 'تعداد فیش', value: `${toPersianDigits(currList.length)} نفر`, tone: 'indigo' },
        { label: 'جمع خالص پرداختی', value: formatRial(totalNet), tone: 'emerald' },
        { label: 'جمع مزایا', value: formatRial(totalBenefits) },
        { label: 'جمع اضافه‌کاری', value: formatRial(totalOvertime), tone: 'amber' },
      ],
      columns: [
        { key: 'code', label: 'کد پرسنلی', isNumeric: true },
        { key: 'fullName', label: 'نام و نام خانوادگی', highlight: true },
        { key: 'location', label: 'مرکز / واحد' },
        { key: 'position', label: 'پست / عنوان شغل' },
        { key: 'benefits', label: 'جمع مزایا', isNumeric: true },
        { key: 'overtime', label: 'اضافه‌کاری', isNumeric: true },
        { key: 'net', label: 'خالص پرداختی', isNumeric: true, highlight: true },
        { key: 'prevNet', label: 'خالص ماه قبل', isNumeric: true },
        { key: 'changePct', label: 'تغییر', align: 'center', isNumeric: true },
      ],
      rows: [...currList]
        .sort((a, b) => Number(b.netPayable || 0) - Number(a.netPayable || 0))
        .map((r) => {
          const prev = prevByCode.get(String(r.personnelCode || '').trim());
          const pNet = prev ? Number(prev.netPayable || 0) : 0;
          const cNet = Number(r.netPayable || 0);
          const gPct = pNet > 0 ? ((cNet - pNet) / pNet) * 100 : 0;
          return {
            code: toPersianDigits(r.personnelCode || '—'),
            __raw_code: r.personnelCode || '',
            fullName: r.fullName,
            location: `${r.workLocation || '—'} · ${r.department || '—'}`,
            position: r.position || r.jobTitle || '—',
            benefits: formatRial(r.totalBenefits || 0),
            __raw_benefits: Number(r.totalBenefits || 0),
            overtime: formatRial(r.overtimeAmount || 0),
            __raw_overtime: Number(r.overtimeAmount || 0),
            net: formatRial(cNet),
            __raw_net: cNet,
            prevNet: pNet > 0 ? formatRial(pNet) : '—',
            __raw_prevNet: pNet,
            changePct: pNet > 0 ? formatGrowthBadge(gPct) : '—',
          };
        }),
      excelSheetName: 'جزئیات_حقوق',
      excelFileName: 'جزئیات_حقوق_مدیرعامل.xlsx',
    });
  };

  const openKaranehDrilldown = (
    title: string,
    subtitle: string,
    currList: KaranehRecord[],
    prevList: KaranehRecord[] = []
  ) => {
    const prevByCode = new Map<string, KaranehRecord>();
    prevList.forEach((k) => {
      if (k.personnelCode) prevByCode.set(String(k.personnelCode).trim(), k);
    });
    const total = currList.reduce((s, k) => s + Number(k.finalKaraneh || 0), 0);
    const avg = currList.length > 0 ? Math.round(total / currList.length) : 0;
    setDrilldownPayload({
      title,
      subtitle,
      summaryStats: [
        { label: 'مشمولین', value: `${toPersianDigits(currList.length)} نفر`, tone: 'indigo' },
        { label: 'جمع کارانه', value: formatRial(total), tone: 'emerald' },
        { label: 'میانگین سرانه', value: formatRial(avg) },
      ],
      columns: [
        { key: 'code', label: 'کد پرسنلی', isNumeric: true },
        { key: 'fullName', label: 'نام و نام خانوادگی', highlight: true },
        { key: 'dept', label: 'واحد' },
        { key: 'position', label: 'پست سازمانی' },
        { key: 'base', label: 'پایه / امتیاز', isNumeric: true },
        { key: 'final', label: 'کارانه نهایی', isNumeric: true, highlight: true },
        { key: 'prev', label: 'کارانه ماه قبل', isNumeric: true },
        { key: 'changePct', label: 'تغییر', align: 'center', isNumeric: true },
      ],
      rows: [...currList]
        .sort((a, b) => Number(b.finalKaraneh || 0) - Number(a.finalKaraneh || 0))
        .map((k) => {
          const prev = prevByCode.get(String(k.personnelCode || '').trim());
          const pVal = prev ? Number(prev.finalKaraneh || 0) : 0;
          const cVal = Number(k.finalKaraneh || 0);
          const gPct = pVal > 0 ? ((cVal - pVal) / pVal) * 100 : 0;
          return {
            code: toPersianDigits(k.personnelCode || '—'),
            __raw_code: k.personnelCode || '',
            fullName: k.fullName,
            dept: k.department || '—',
            position: k.position || '—',
            base: toPersianDigits(k.performanceCoeff ?? k.score ?? 0),
            final: formatRial(cVal),
            __raw_final: cVal,
            prev: pVal > 0 ? formatRial(pVal) : '—',
            __raw_prev: pVal,
            changePct: pVal > 0 ? formatGrowthBadge(gPct) : '—',
          };
        }),
      excelSheetName: 'جزئیات_کارانه',
      excelFileName: 'جزئیات_کارانه_مدیرعامل.xlsx',
    });
  };

  const openUnitDetailDrilldown = (unitName: string) => {
    const unitNorm = unitName.trim();
    const matchName = (v?: string) => (v || '').trim() === unitNorm;
    const unitPayroll = currPayrollRecords.filter((r) => matchName(r.workLocation) || matchName(r.department));
    const unitPrevPayroll = prevPayrollRecords.filter((r) => matchName(r.workLocation) || matchName(r.department));
    const unitKaraneh = currKaranehRecords.filter((k) => {
      const jc = classificationByCode.get(String(k.personnelCode || '').trim());
      return matchName(k.department) || matchName(jc?.workLocation);
    });
    const unitPersonnel = filteredPersonnel.filter((p) => {
      const jc = classificationByCode.get(String(p.personnelCode || '').trim());
      return matchName(p.department) || matchName(jc?.workLocation);
    });
    const unitRepList = unitReports.filter((r) => matchName(r.unitName));

    if (unitPayroll.length > 0) {
      openPayrollDrilldown(
        `جزئیات پرسنل و حقوق: ${unitName}`,
        `پرسنل: ${toPersianDigits(unitPersonnel.length)} نفر · فیش حقوقی: ${toPersianDigits(unitPayroll.length)} · کارانه: ${toPersianDigits(unitKaraneh.length)} · گزارش واحد: ${toPersianDigits(unitRepList.length)}`,
        unitPayroll,
        unitPrevPayroll
      );
      return;
    }
    if (unitKaraneh.length > 0) {
      openKaranehDrilldown(
        `جزئیات کارانه: ${unitName}`,
        `محدوده: ${selectedFilterLabel} | دوره: ${getPeriodLabel(activeKaranehPeriod || '-')}`,
        unitKaraneh
      );
      return;
    }
    if (unitRepList.length > 0) {
      setDrilldownPayload({
        title: `گزارش‌های ارسالی واحد: ${unitName}`,
        subtitle: `تعداد ${toPersianDigits(unitRepList.length)} شاخص گزارش‌شده`,
        summaryStats: [
          { label: 'تعداد گزارش', value: `${toPersianDigits(unitRepList.length)} مورد`, tone: 'indigo' },
          { label: 'جمع عملکرد', value: toPersianDigits(Math.round(unitRepList.reduce((s, r) => s + Number(r.actualValue || 0), 0)).toLocaleString('en-US')), tone: 'emerald' },
          { label: 'جمع هدف مصوب', value: toPersianDigits(Math.round(unitRepList.reduce((s, r) => s + Number(r.targetValue || 0), 0)).toLocaleString('en-US')) },
        ],
        columns: [
          { key: 'period', label: 'دوره', isNumeric: true },
          { key: 'category', label: 'حوزه گزارش' },
          { key: 'metric', label: 'عنوان شاخص', highlight: true },
          { key: 'prev', label: 'ماه قبل', isNumeric: true },
          { key: 'actual', label: 'عملکرد جاری', isNumeric: true, highlight: true },
          { key: 'target', label: 'هدف مصوب', isNumeric: true },
          { key: 'status', label: 'وضعیت' },
          { key: 'submittedBy', label: 'ثبت‌کننده' },
        ],
        rows: unitRepList.map((r) => ({
          period: getPeriodLabel(r.period),
          category: r.reportCategory || '—',
          metric: r.metricName,
          prev: `${toPersianDigits(Number(r.previousValue || 0).toLocaleString('en-US'))} ${r.unitLabel || ''}`,
          actual: `${toPersianDigits(Number(r.actualValue || 0).toLocaleString('en-US'))} ${r.unitLabel || ''}`,
          target: `${toPersianDigits(Number(r.targetValue || 0).toLocaleString('en-US'))} ${r.unitLabel || ''}`,
          status: r.status || '—',
          submittedBy: r.submittedBy || '—',
        })),
        excelSheetName: 'گزارش_واحد',
        excelFileName: `گزارش_${unitName}.xlsx`,
      });
      return;
    }
    openPersonnelDrilldown(
      `فهرست پرسنل: ${unitName}`,
      `محدوده: ${selectedFilterLabel}`,
      unitPersonnel
    );
  };

  const openPeriodDrilldown = (rawPeriod: string) => {
    const periodPayroll = payrollList.filter(
      (r) => r.period === rawPeriod && matchesSiteFilter(r.workLocation, r.department)
    );
    const periodKaraneh = karanehList.filter((k) => {
      if (k.period !== rawPeriod) return false;
      const jc = classificationByCode.get(String(k.personnelCode || '').trim());
      return matchesSiteFilter(jc?.workLocation, k.department);
    });
    if (periodPayroll.length > 0) {
      const idx = payrollPeriods.indexOf(rawPeriod);
      const prevP = idx >= 0 && idx + 1 < payrollPeriods.length ? payrollPeriods[idx + 1] : '';
      const prevList = prevP
        ? payrollList.filter((r) => r.period === prevP && matchesSiteFilter(r.workLocation, r.department))
        : [];
      openPayrollDrilldown(
        `جزئیات حقوق دوره ${getPeriodLabel(rawPeriod)}`,
        `محدوده: ${selectedFilterLabel} | فیش حقوقی: ${toPersianDigits(periodPayroll.length)} | کارانه ثبت‌شده: ${toPersianDigits(periodKaraneh.length)}`,
        periodPayroll,
        prevList
      );
    } else {
      openKaranehDrilldown(
        `جزئیات کارانه دوره ${getPeriodLabel(rawPeriod)}`,
        `محدوده: ${selectedFilterLabel}`,
        periodKaraneh
      );
    }
  };

  const openVolumesAndFleetDrilldown = (unitFilter?: string) => {
    const volRows = unitFilter
      ? miningVolumes.filter((v) => (v.unitName || '').trim() === unitFilter.trim())
      : miningVolumes;
    const fleetRows = unitFilter
      ? miningMachinery.filter((m) => (m.unitName || '').trim() === unitFilter.trim())
      : miningMachinery;
    if (volRows.length > 0) {
      setDrilldownPayload({
        title: unitFilter ? `جزئیات عملیات تولید و استخراج: ${unitFilter}` : 'جزئیات حجم عملیات تولید معدن و ناوگان',
        subtitle: `رکوردهای تولید: ${toPersianDigits(volRows.length)} مورد · ناوگان ثبت‌شده: ${toPersianDigits(fleetRows.length)} دستگاه (${toPersianDigits(fleetRows.filter((m) => m.status === 'آماده به کار').length)} آماده به کار)`,
        summaryStats: [
          { label: 'رکوردهای حجم عملیات', value: `${toPersianDigits(volRows.length)} مورد`, tone: 'indigo' },
          { label: 'حجم دوره جاری', value: toPersianDigits(miningOpsSummary.currVolSum.toLocaleString('en-US')), tone: 'emerald' },
          { label: 'ناوگان آماده به کار', value: `${toPersianDigits(miningOpsSummary.readyFleet)} از ${toPersianDigits(miningOpsSummary.totalFleet)}`, tone: 'amber' },
        ],
        columns: [
          { key: 'period', label: 'دوره', isNumeric: true },
          { key: 'unit', label: 'واحد', highlight: true },
          { key: 'activity', label: 'نوع فعالیت' },
          { key: 'metric', label: 'عنوان شاخص' },
          { key: 'actual', label: 'حجم محقق‌شده', isNumeric: true, highlight: true },
          { key: 'target', label: 'هدف مصوب', isNumeric: true },
          { key: 'status', label: 'وضعیت' },
        ],
        rows: volRows.map((v) => ({
          period: getPeriodLabel(v.period),
          unit: v.unitName || '—',
          activity: v.activityType || '—',
          metric: v.metricTitle || '—',
          actual: `${toPersianDigits(Number(v.volumeValue || 0).toLocaleString('en-US'))} ${v.unitLabel || ''}`,
          __raw_actual: Number(v.volumeValue || 0),
          target: `${toPersianDigits(Number(v.targetVolume || 0).toLocaleString('en-US'))} ${v.unitLabel || ''}`,
          __raw_target: Number(v.targetVolume || 0),
          status: v.status || '—',
        })),
        excelSheetName: 'حجم_تولید_معدن',
        excelFileName: 'جزئیات_تولید_معدن.xlsx',
      });
    } else {
      setDrilldownPayload({
        title: unitFilter ? `وضعیت ماشین‌آلات و ناوگان: ${unitFilter}` : 'وضعیت کامل ناوگان و ماشین‌آلات سنگین',
        subtitle: `تعداد کل ناوگان: ${toPersianDigits(fleetRows.length)} دستگاه`,
        columns: [
          { key: 'code', label: 'کد دستگاه', isNumeric: true },
          { key: 'name', label: 'نام ماشین / تجهیز', highlight: true },
          { key: 'unit', label: 'واحد مستقر' },
          { key: 'status', label: 'وضعیت' },
          { key: 'operator', label: 'اپراتور' },
          { key: 'issue', label: 'شرح وضعیت / خرابی' },
        ],
        rows: fleetRows.map((m) => ({
          code: toPersianDigits(m.machineCode || '—'),
          name: m.machineName || '—',
          unit: m.unitName || '—',
          status: m.status || '—',
          operator: m.operatorName || '—',
          issue: m.issueDescription || m.notes || 'بدون مشکل گزارش‌شده',
        })),
        excelSheetName: 'وضعیت_ناوگان',
        excelFileName: 'جزئیات_ناوگان_معدن.xlsx',
      });
    }
  };

  const openCommitmentsDrilldown = (title: string, rowsList = commitmentAnalysis.riskRows) => {
    setDrilldownPayload({
      title,
      subtitle: `محدوده: ${selectedFilterLabel} | نرخ مصرف سقف: ${formatPercent(commitmentAnalysis.utilizationPct)}`,
      summaryStats: [
        { label: 'تعداد اسناد', value: `${toPersianDigits(rowsList.length)} فقره`, tone: 'indigo' },
        { label: 'جمع تعهدات جاری', value: formatRial(rowsList.reduce((s, c) => s + c.amount, 0)), tone: 'emerald' },
        { label: 'موارد پرریسک', value: `${toPersianDigits(rowsList.filter((r) => r.isHighRisk).length)} مورد`, tone: 'rose' },
      ],
      columns: [
        { key: 'code', label: 'کد پرسنلی', isNumeric: true },
        { key: 'name', label: 'نام و نام خانوادگی', highlight: true },
        { key: 'type', label: 'نوع تعهد' },
        { key: 'amount', label: 'مبلغ جاری', isNumeric: true, highlight: true },
        { key: 'ceiling', label: 'سقف مجاز', isNumeric: true },
        { key: 'util', label: 'درصد مصرف', align: 'center', isNumeric: true },
        { key: 'risk', label: 'وضعیت ریسک' },
      ],
      rows: rowsList.map((c) => ({
        code: toPersianDigits(c.personnelCode || '—'),
        __raw_code: c.personnelCode || '',
        name: c.personnelName,
        type: c.commitmentType,
        amount: formatRial(c.amount),
        __raw_amount: c.amount,
        ceiling: formatRial(c.maxAllowed),
        __raw_ceiling: c.maxAllowed,
        util: `${toPersianDigits(c.utilizationPercent.toFixed(1))}٪`,
        risk: c.riskNote,
      })),
      excelSheetName: 'جزئیات_تعهدات',
      excelFileName: 'جزئیات_ریسک_تعهدات.xlsx',
    });
  };

  const handleExportExcel = () => {
    void import('../utils/excel').then(({ exportCeoExecutiveReportToExcel }) => {
      exportCeoExecutiveReportToExcel({
      reportTitle: 'گزارش جامع راهبردی مدیر عامل شرکت نگین پرتو نصر',
      companyName: 'شرکت نگین پرتو نصر',
      ceoDisplayName: ceoBadgeLabel,
      payrollPeriodLabel: activePayrollPeriod || 'ثبت نشده',
      karanehPeriodLabel: activeKaranehPeriod || 'ثبت نشده',
      selectedSiteOrDept: selectedFilterLabel,
      growthSummaryRows,
      volumeRecords: miningVolumes.map((v) => ({
        period: v.period,
        unitName: v.unitName,
        activityType: v.activityType,
        metricTitle: v.metricTitle,
        volumeValue: v.volumeValue,
        targetVolume: v.targetVolume,
        unitLabel: v.unitLabel,
        status: v.status,
        notes: v.notes,
      })),
      machineryRecords: miningMachinery.map((m) => ({
        machineCode: m.machineCode,
        machineName: m.machineName,
        machineType: m.machineType,
        unitName: m.unitName,
        status: m.status,
        issueDescription: m.issueDescription,
        stoppedSince: m.stoppedSince,
        estimatedReadyDate: m.estimatedReadyDate,
        operatorName: m.operatorName,
        notes: m.notes,
      })),
      unitReports: unitReports.map((r) => ({
        period: r.period,
        unitName: r.unitName,
        reportCategory: r.reportCategory,
        metricName: r.metricName,
        actualValue: r.actualValue,
        previousValue: r.previousValue,
        targetValue: r.targetValue,
        unitLabel: r.unitLabel,
        status: r.status,
        submittedBy: r.submittedBy,
        notes: r.notes,
      })),
      kpis: [
        { label: 'کل پرسنل محدوده', value: `${filteredPersonnel.length} نفر (${activeWorkforce} فعال)`, note: `تکمیل مدارک: ${docsCompletedCount} نفر` },
        { label: 'جمع خالص پرداختی حقوق دوره', value: payrollTotals.net, note: `تغییر نسبت به ماه قبل: ${payrollTotals.growthPct.toFixed(1)}%` },
        { label: 'جمع مزایا / مالیات / اضافه‌کار دوره', value: `${formatRial(payrollTotals.benefits)} / ${formatRial(payrollTotals.tax)} / ${formatRial(payrollTotals.overtime)}`, note: `رشد اضافه‌کار: ${payrollTotals.overtimeGrowthPct.toFixed(1)}%` },
        { label: 'بودجه کارانه دوره', value: karanehTotals.total, note: `میانگین کارانه: ${formatRial(karanehTotals.avg)} | رشد ماهانه: ${karanehTotals.growthPct.toFixed(1)}%` },
        { label: 'مجموع حقوق پایه احکام کارگزینی', value: totalBaseSalaryOrder, note: 'جمع کل پایه‌های ثبت‌شده' },
        { label: 'سقف و ریسک تعهدات جاری', value: commitmentAnalysis.totalCurrentAmount, note: `نرخ مصرف سقف: ${commitmentAnalysis.utilizationPct.toFixed(1)}% | موارد پرریسک: ${commitmentAnalysis.highRiskCount}` },
        { label: 'میانگین سابقه معدنی (روز)', value: `${miningMetrics.avgMiningDays} روز`, note: `نفرات در آستانه ارتقای گروه: ${miningMetrics.nearUpgradeCount} نفر` },
      ],
      siteAndDeptCosts: siteAndDeptCosts.map((s) => ({
        name: s.name,
        personnelCount: s.personnelCount,
        payrollRecordsCount: s.payrollRecordsCount,
        totalNetPayroll: s.totalNetPayroll,
        totalBenefits: s.totalBenefits,
        totalTax: s.totalTax,
        overtimeCost: s.overtimeCost,
        totalKaraneh: s.totalKaraneh,
        avgNetPayroll: s.avgNetPayroll,
      })),
      roleTierSummary: roleTierStats.map((r) => ({
        tier: r.tier,
        count: r.count,
        totalNet: r.totalNet,
        avgNet: r.avgNet,
        maxNet: r.maxNet,
        minNet: r.minNet,
      })),
      jobGroupDistribution: ceoJobGroupStats.map((g) => ({
        label: g.label,
        count: g.count,
        avgSalary: g.avgSalary,
        totalSalary: g.totalSalary,
      })),
      commitmentsRiskRows: commitmentAnalysis.riskRows,
      miningClassificationRows: filteredClassifications.map((jc) => ({
        personnelCode: jc.personnelCode,
        fullName: `${jc.firstName} ${jc.lastName}`.trim(),
        workLocation: jc.workLocation,
        department: jc.department,
        jobTitle: jc.jobTitle,
        position: jc.position,
        jobGroup: jc.jobGroup,
        miningExperienceDays: jc.miningExperienceDays,
        miningExperience: jc.miningExperience,
        nonMiningExperience: jc.nonMiningExperience,
        groupGapFrom1405: jc.groupGapFrom1405,
        nextGroupGap: jc.nextGroupGap,
      })),
      miningUnitsBreakdown: miningUnitsBreakdown.map((u) => ({
        unitName: u.unitName,
        category: u.category,
        performanceIndex: u.performanceIndex,
        statusLevel: u.statusLevel,
        personnelCount: u.personnelCount,
        activeCount: u.activeCount,
        relativesCount: u.relativesCount,
        payrollCount: u.payrollCount,
        totalNetPayroll: u.totalNetPayroll,
        totalBenefits: u.totalBenefits,
        overtimeCost: u.overtimeCost,
        totalKaraneh: u.totalKaraneh,
        avgNetPayroll: u.avgNetPayroll,
        commitmentsCount: u.commitmentsCount,
        commitmentsAmount: u.commitmentsAmount,
        classificationsCount: u.classificationsCount,
        unitReportsCount: u.unitReportsCount,
        unitReportsGrowthPct: u.unitReportsGrowthPct,
        unitReportsAchievementPct: u.unitReportsAchievementPct,
        volumeRecordsCount: u.volumeRecords.length,
        volumeGrowthPct: u.volumeGrowthPct,
        volumeAchievementPct: u.volumeAchievementPct,
        readyMachineryCount: u.readyMachineryCount,
        brokenMachineryCount: u.brokenMachineryCount,
        fleetReadinessPct: u.fleetReadinessPct,
      })),
      });
    });
  };

  const buildCeoPrintableHtml = () => {
    const siteRowsHtml = siteAndDeptCosts
      .slice(0, 14)
      .map(
        (s, idx) => `
      <tr>
        <td>${toPersianDigits(idx + 1)}</td>
        <td><b>${s.name}</b></td>
        <td>${toPersianDigits(s.personnelCount)}</td>
        <td>${toPersianDigits(s.payrollRecordsCount)}</td>
        <td>${formatRial(s.totalNetPayroll)}</td>
        <td>${formatRial(s.overtimeCost)}</td>
        <td>${formatRial(s.totalKaraneh)}</td>
      </tr>`
      )
      .join('');

    const tierRowsHtml = roleTierStats
      .map(
        (r, idx) => `
      <tr>
        <td>${toPersianDigits(idx + 1)}</td>
        <td><b>${r.tier}</b></td>
        <td>${toPersianDigits(r.count)} نفر</td>
        <td>${formatRial(r.totalNet)}</td>
        <td>${formatRial(r.avgNet)}</td>
        <td>${formatRial(r.maxNet)}</td>
        <td>${formatRial(r.minNet)}</td>
      </tr>`
      )
      .join('');

    const alertsHtml = executiveAlerts
      .map(
        (a) => `
      <tr>
        <td><b>${a.category}</b></td>
        <td>${a.title}</td>
        <td>${a.detail}</td>
      </tr>`
      )
      .join('');

    const miningUnitRowsHtml = miningUnitsBreakdown
      .filter((u) => u.personnelCount > 0 || u.payrollCount > 0 || u.totalKaraneh > 0 || u.unitReportsCount > 0 || u.volumeRecords.length > 0 || u.fleetTotal > 0 || u.isStandardCatalog)
      .map(
        (u, idx) => `
      <tr>
        <td>${toPersianDigits(idx + 1)}</td>
        <td><b>${u.unitName}</b> <span style="color:#64748b;font-size:8.5px;">(${u.category})</span></td>
        <td><b>${toPersianDigits(u.performanceIndex)}/۱۰۰</b> <span style="color:#475569;font-size:8.5px;">(${u.statusLevel})</span></td>
        <td>${toPersianDigits(u.personnelCount)} (${toPersianDigits(u.activeCount)} فعال)</td>
        <td>${toPersianDigits(u.unitReportsCount)} گزارش · ${u.fleetTotal > 0 ? `${toPersianDigits(u.fleetReadinessPct.toFixed(0))}٪ ناوگان` : '—'}</td>
        <td>${formatRial(u.totalNetPayroll)}</td>
        <td>${formatRial(u.totalKaraneh)}</td>
        <td>${toPersianDigits(u.commitmentsCount)} فقره</td>
      </tr>`
      )
      .join('');

    const volCurrList = miningVolumes.filter((v) => v.period === latestVolPeriod);
    const volPrevList = miningVolumes.filter((v) => v.period === prevVolPeriod);
    const volumeRowsHtml = volCurrList
      .map((v, idx) => {
        const matchPrev = volPrevList.find(
          (p) => p.unitName === v.unitName && (p.metricTitle || p.activityType) === (v.metricTitle || v.activityType)
        );
        const prevVal = matchPrev ? Number(matchPrev.volumeValue || 0) : 0;
        const diff = Number(v.volumeValue || 0) - prevVal;
        return `
      <tr>
        <td>${toPersianDigits(idx + 1)}</td>
        <td><b>${v.unitName}</b></td>
        <td>${v.metricTitle || v.activityType}</td>
        <td>${toPersianDigits(prevVal.toLocaleString('en-US'))} ${v.unitLabel}</td>
        <td><b>${toPersianDigits(Number(v.volumeValue || 0).toLocaleString('en-US'))} ${v.unitLabel}</b></td>
        <td>${diff >= 0 ? '+' : ''}${toPersianDigits(diff.toLocaleString('en-US'))}</td>
        <td>${toPersianDigits(Number(v.targetVolume || 0).toLocaleString('en-US'))} ${v.unitLabel}</td>
      </tr>`;
      })
      .join('');

    const machineryRowsHtml = miningMachinery
      .map(
        (m, idx) => `
      <tr>
        <td>${toPersianDigits(idx + 1)}</td>
        <td><b>${toPersianDigits(m.machineCode)}</b></td>
        <td>${m.machineName} (${m.machineType})</td>
        <td>${m.unitName}</td>
        <td><b>${m.status}</b></td>
        <td>${m.issueDescription || '-'}</td>
        <td>${toPersianDigits(m.stoppedSince || '-')} / تحویل: ${toPersianDigits(m.estimatedReadyDate || '-')}</td>
      </tr>`
      )
      .join('');

    const unitReportRowsHtml = unitReports
      .slice(0, 35)
      .map(
        (r, idx) => `
      <tr>
        <td>${toPersianDigits(idx + 1)}</td>
        <td>${getPeriodLabel(r.period)}</td>
        <td><b>${r.unitName}</b></td>
        <td>${r.metricName}</td>
        <td>${toPersianDigits(Number(r.previousValue || 0).toLocaleString('en-US'))} ${r.unitLabel}</td>
        <td><b>${toPersianDigits(Number(r.actualValue || 0).toLocaleString('en-US'))} ${r.unitLabel}</b></td>
        <td>${toPersianDigits(Number(r.targetValue || 0).toLocaleString('en-US'))} ${r.unitLabel}</td>
        <td>${r.submittedBy || '-'}</td>
      </tr>`
      )
      .join('');

    return `<!DOCTYPE html>
<html lang="fa" dir="rtl">
<head>
  <meta charset="UTF-8" />
  <title>گزارش رسمی مدیر عامل شرکت نگین پرتو نصر</title>
  <link href="https://cdn.jsdelivr.net/gh/rastikerdar/vazirmatn@v33.003/Vazirmatn-font-face.css" rel="stylesheet" />
  <style>
    @page { size: A4; margin: 10mm; }
    * { box-sizing: border-box; font-family: 'Vazirmatn', Tahoma, sans-serif; }
    body { margin: 0; padding: 14px; color: #0f172a; background: #fff; font-size: 10.5px; direction: rtl; font-feature-settings: "ss01" 1, "tnum" 1; }
    .hdr { border-bottom: 2.5px solid #0f172a; padding-bottom: 10px; margin-bottom: 12px; display: flex; justify-content: space-between; align-items: flex-end; }
    .hdr h1 { margin: 0; font-size: 16px; font-weight: 800; }
    .hdr p { margin: 3px 0 0; font-size: 10px; color: #475569; }
    .ceo-badge { font-size: 11.5px; font-weight: 800; color: #b45309; margin-top: 4px; }
    .kpi-grid { display: grid; grid-template-columns: repeat(3, 1fr); gap: 8px; margin-bottom: 12px; }
    .kpi { border: 1px solid #cbd5e1; border-radius: 8px; padding: 8px 10px; background: #f8fafc; }
    .kpi span { display: block; font-size: 9px; color: #475569; }
    .kpi b { display: block; font-size: 12px; margin-top: 2px; color: #0f172a; }
    h2 { font-size: 12px; margin: 12px 0 6px; padding-right: 6px; border-right: 3px solid #1e293b; }
    table { width: 100%; border-collapse: collapse; margin-bottom: 10px; }
    th, td { border: 1px solid #cbd5e1; padding: 4.5px 6px; text-align: right; font-size: 9.5px; }
    th { background: #f1f5f9; font-weight: 700; }
    .sign-grid { display: grid; grid-template-columns: repeat(3, 1fr); gap: 18px; margin-top: 24px; text-align: center; }
    .sign-box { border-top: 1px solid #64748b; padding-top: 6px; font-size: 10px; font-weight: bold; }
    @media print { .no-print { display: none; } body { padding: 0; } }
  </style>
</head>
<body>
  <div class="hdr">
    <div>
      <h1>گزارش راهبردی مدیر عامل شرکت نگین پرتو نصر</h1>
      <div class="ceo-badge">${ceoBadgeLabel}</div>
      <p>محدوده: ${selectedFilterLabel} | دوره حقوق: ${toPersianDigits(activePayrollPeriod || '—')} | دوره کارانه: ${toPersianDigits(activeKaranehPeriod || '—')}</p>
    </div>
    <div style="text-align:left; font-size:9.5px;">
      <div>تاریخ تهیه گزارش: <b>${new Date().toLocaleDateString('fa-IR')}</b></div>
      <div>سطح محرمانگی: <b>گزارش رسمی مدیریت عامل نگین پرتو نصر</b></div>
    </div>
  </div>

  <div class="kpi-grid">
    <div class="kpi"><span>نیروی انسانی کل / فعال</span><b>${toPersianDigits(filteredPersonnel.length)} نفر (${toPersianDigits(activeWorkforce)} فعال)</b></div>
    <div class="kpi"><span>جمع خالص حقوق دوره</span><b>${formatRial(payrollTotals.net)}</b></div>
    <div class="kpi"><span>بودجه کارانه دوره</span><b>${formatRial(karanehTotals.total)}</b></div>
    <div class="kpi"><span>تعهدات جاری / مصرف سقف</span><b>${formatRial(commitmentAnalysis.totalCurrentAmount)} (${formatPercent(commitmentAnalysis.utilizationPct)})</b></div>
    <div class="kpi"><span>دستگاه‌های آماده / در تعمیرگاه</span><b>${toPersianDigits(miningMachinery.filter((m) => m.status === 'آماده به کار').length)} آماده / ${toPersianDigits(miningMachinery.filter((m) => m.status !== 'آماده به کار').length)} متوقف</b></div>
    <div class="kpi"><span>تکمیل مدارک هویتی پرسنل</span><b>${toPersianDigits(docsCompletedCount)} از ${toPersianDigits(filteredPersonnel.length)} پرونده</b></div>
  </div>

  <h2>۱. مقایسه آمار حجم عملیات ماه جاری (${getPeriodLabel(latestVolPeriod || '-')}) نسبت به ماه قبل (${getPeriodLabel(prevVolPeriod || '-')})</h2>
  <table>
    <thead><tr><th>ردیف</th><th>واحد معدن</th><th>شاخص / عملیات</th><th>حجم ماه قبل</th><th>حجم ماه جاری</th><th>اختلاف</th><th>هدف مصوب</th></tr></thead>
    <tbody>${volumeRowsHtml || '<tr><td colspan="7">آمار حجم عملیاتی ثبت نشده است</td></tr>'}</tbody>
  </table>

  <h2>۲. وضعیت ماشین‌آلات آماده به کار و دستگاه‌های خراب در تعمیرگاه</h2>
  <table>
    <thead><tr><th>ردیف</th><th>کد دستگاه</th><th>نام و نوع</th><th>واحد مستقر</th><th>وضعیت</th><th>شرح خرابی / سرویس</th><th>توقف / تخمین تحویل</th></tr></thead>
    <tbody>${machineryRowsHtml || '<tr><td colspan="7">ماشین‌آلاتی ثبت نشده است</td></tr>'}</tbody>
  </table>

  <h2>۳. پایش و شاخص‌بندی واحدهای عملیاتی و پشتیبانی شرکت نگین پرتو نصر</h2>
  <table>
    <thead><tr><th>ردیف</th><th>واحد معدنی</th><th>شاخص و وضعیت</th><th>پرسنل</th><th>گزارش / ناوگان</th><th>خالص حقوق</th><th>کارانه مصوب</th><th>تعهدات</th></tr></thead>
    <tbody>${miningUnitRowsHtml}</tbody>
  </table>

  <h2>۴. تحلیل هزینه‌های حقوق، اضافه‌کار و کارانه مراکز معدنی و واحدها</h2>
  <table>
    <thead><tr><th>ردیف</th><th>مرکز / واحد</th><th>پرسنل</th><th>فیش حقوقی</th><th>خالص پرداختی</th><th>اضافه‌کاری</th><th>کارانه مصوب</th></tr></thead>
    <tbody>${siteRowsHtml || '<tr><td colspan="7">داده‌ای ثبت نشده است</td></tr>'}</tbody>
  </table>

  <h2>۵. تحلیل جبران خدمت بر اساس رده‌های شغلی</h2>
  <table>
    <thead><tr><th>ردیف</th><th>رده سازمانی</th><th>تعداد</th><th>مجموع پرداختی</th><th>میانگین</th><th>بیشترین</th><th>کمترین</th></tr></thead>
    <tbody>${tierRowsHtml || '<tr><td colspan="7">داده‌ای ثبت نشده است</td></tr>'}</tbody>
  </table>

  ${alertsHtml ? `
  <h2>۶. کارتابل ریسک‌ها و هشدارهای راهبردی مدیریت عامل</h2>
  <table>
    <thead><tr><th>حوزه</th><th>شرح هشدار</th><th>جزئیات</th></tr></thead>
    <tbody>${alertsHtml}</tbody>
  </table>` : ''}

  ${unitReportRowsHtml ? `
  <h2>۷. تجمیع گزارش‌های بارگذاری‌شده واحدهای عملیاتی معدن</h2>
  <table>
    <thead><tr><th>ردیف</th><th>دوره</th><th>واحد</th><th>عنوان شاخص</th><th>ماه قبل</th><th>ماه جاری</th><th>هدف</th><th>مسئول ثبت</th></tr></thead>
    <tbody>${unitReportRowsHtml}</tbody>
  </table>` : ''}

  <div class="sign-grid">
    <div class="sign-box">تهیه و تنظیم: امور اداری و منابع انسانی</div>
    <div class="sign-box">تایید معاونت مالی و فنی معدن</div>
    <div class="sign-box">ملاحظه و دستور ${ceoDisplayName}</div>
  </div>
</body>
</html>`;
  };

  const handlePrintExecutiveReport = () => {
    setShowPrintPreview(true);
  };

  const handleTriggerBrowserPrint = () => {
    try {
      window.focus();
      window.print();
    } catch {
      handleDownloadExecutiveHtml();
    }
  };

  const handleDownloadExecutiveHtml = () => {
    const html = buildCeoPrintableHtml();
    const blob = new Blob([html], { type: 'text/html;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `گزارش_رسمی_مدیرعامل_نگین_پرتو_نصر_${Date.now()}.html`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  const renderOfficialA4PrintContent = () => {
    const volCurrList = miningVolumes.filter((v) => v.period === latestVolPeriod);
    const volPrevList = miningVolumes.filter((v) => v.period === prevVolPeriod);
    const readyMach = miningMachinery.filter((m) => m.status === 'آماده به کار').length;
    const stoppedMach = miningMachinery.length - readyMach;

    return (
      <div className="space-y-4 text-[11px] text-slate-900">
        <div className="border-b-2 border-slate-900 pb-3 flex flex-wrap justify-between items-end gap-3">
          <div>
            <h1 className="text-base font-black text-slate-900">
              گزارش راهبردی مدیر عامل شرکت نگین پرتو نصر
            </h1>
            <div className="text-xs font-extrabold text-amber-700 mt-1">
              {ceoBadgeLabel}
            </div>
            <p className="text-[10px] text-slate-600 mt-1">
              محدوده: {selectedFilterLabel} | دوره حقوق: {toPersianDigits(activePayrollPeriod || '—')} | دوره کارانه: {toPersianDigits(activeKaranehPeriod || '—')}
            </p>
          </div>
          <div className="text-left text-[10px] text-slate-700">
            <div>تاریخ تهیه گزارش: <b>{new Date().toLocaleDateString('fa-IR')}</b></div>
            <div>سطح محرمانگی: <b>گزارش رسمی مدیریت عامل</b></div>
          </div>
        </div>

        <div className="grid grid-cols-3 gap-2">
          <div className="border border-slate-300 rounded-lg p-2 bg-slate-50">
            <span className="block text-[9px] text-slate-500">نیروی انسانی کل / فعال</span>
            <b className="text-xs">{toPersianDigits(filteredPersonnel.length)} نفر ({toPersianDigits(activeWorkforce)} فعال)</b>
          </div>
          <div className="border border-slate-300 rounded-lg p-2 bg-slate-50">
            <span className="block text-[9px] text-slate-500">جمع خالص حقوق دوره</span>
            <b className="text-xs">{formatRial(payrollTotals.net)}</b>
          </div>
          <div className="border border-slate-300 rounded-lg p-2 bg-slate-50">
            <span className="block text-[9px] text-slate-500">بودجه کارانه دوره</span>
            <b className="text-xs">{formatRial(karanehTotals.total)}</b>
          </div>
          <div className="border border-slate-300 rounded-lg p-2 bg-slate-50">
            <span className="block text-[9px] text-slate-500">تعهدات جاری / مصرف سقف</span>
            <b className="text-xs">{formatRial(commitmentAnalysis.totalCurrentAmount)} ({formatPercent(commitmentAnalysis.utilizationPct)})</b>
          </div>
          <div className="border border-slate-300 rounded-lg p-2 bg-slate-50">
            <span className="block text-[9px] text-slate-500">ناوگان آماده به کار / در تعمیرگاه</span>
            <b className="text-xs">{toPersianDigits(readyMach)} آماده / {toPersianDigits(stoppedMach)} متوقف</b>
          </div>
          <div className="border border-slate-300 rounded-lg p-2 bg-slate-50">
            <span className="block text-[9px] text-slate-500">میانگین سابقه معدنی</span>
            <b className="text-xs">{toPersianDigits(miningMetrics.avgMiningDays)} روز</b>
          </div>
        </div>

        <div>
          <h3 className="font-bold text-xs border-r-4 border-slate-900 pr-2 mb-1.5">
            ۱. مقایسه آمار حجم عملیات ماه جاری ({getPeriodLabel(latestVolPeriod || '-')}) با ماه قبل ({getPeriodLabel(prevVolPeriod || '-')})
          </h3>
          <table className="w-full border-collapse border border-slate-300 text-[10px]">
            <thead>
              <tr className="bg-slate-100">
                <th className="border border-slate-300 p-1">ردیف</th>
                <th className="border border-slate-300 p-1">واحد معدن</th>
                <th className="border border-slate-300 p-1">شرح شاخص</th>
                <th className="border border-slate-300 p-1">حجم ماه قبل</th>
                <th className="border border-slate-300 p-1">حجم ماه جاری</th>
                <th className="border border-slate-300 p-1">اختلاف</th>
                <th className="border border-slate-300 p-1">برنامه هدف</th>
              </tr>
            </thead>
            <tbody>
              {volCurrList.length === 0 ? (
                <tr><td colSpan={7} className="border border-slate-300 p-2 text-center text-slate-500">آمار حجم عملیات ثبت نشده است</td></tr>
              ) : (
                volCurrList.map((v, idx) => {
                  const mp = volPrevList.find(
                    (p) => p.unitName === v.unitName && (p.metricTitle || p.activityType) === (v.metricTitle || v.activityType)
                  );
                  const prevVal = mp ? Number(mp.volumeValue || 0) : 0;
                  const diff = Number(v.volumeValue || 0) - prevVal;
                  return (
                    <tr key={v.id}>
                      <td className="border border-slate-300 p-1">{toPersianDigits(idx + 1)}</td>
                      <td className="border border-slate-300 p-1 font-bold">{v.unitName}</td>
                      <td className="border border-slate-300 p-1">{v.metricTitle || v.activityType}</td>
                      <td className="border border-slate-300 p-1">{toPersianDigits(prevVal.toLocaleString('en-US'))} {v.unitLabel}</td>
                      <td className="border border-slate-300 p-1 font-bold">{toPersianDigits(Number(v.volumeValue || 0).toLocaleString('en-US'))} {v.unitLabel}</td>
                      <td className="border border-slate-300 p-1">{diff >= 0 ? '+' : ''}{toPersianDigits(diff.toLocaleString('en-US'))}</td>
                      <td className="border border-slate-300 p-1">{toPersianDigits(Number(v.targetVolume || 0).toLocaleString('en-US'))} {v.unitLabel}</td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>

        <div>
          <h3 className="font-bold text-xs border-r-4 border-slate-900 pr-2 mb-1.5">
            ۲. وضعیت ماشین‌آلات آماده به کار و دستگاه‌های تعمیرگاه
          </h3>
          <table className="w-full border-collapse border border-slate-300 text-[10px]">
            <thead>
              <tr className="bg-slate-100">
                <th className="border border-slate-300 p-1">ردیف</th>
                <th className="border border-slate-300 p-1">کد</th>
                <th className="border border-slate-300 p-1">نام دستگاه</th>
                <th className="border border-slate-300 p-1">واحد</th>
                <th className="border border-slate-300 p-1">وضعیت</th>
                <th className="border border-slate-300 p-1">شرح خرابی / وضعیت</th>
              </tr>
            </thead>
            <tbody>
              {miningMachinery.length === 0 ? (
                <tr><td colSpan={6} className="border border-slate-300 p-2 text-center text-slate-500">دستگاهی ثبت نشده است</td></tr>
              ) : (
                miningMachinery.map((m, idx) => (
                  <tr key={m.id}>
                    <td className="border border-slate-300 p-1">{toPersianDigits(idx + 1)}</td>
                    <td className="border border-slate-300 p-1 font-bold">{toPersianDigits(m.machineCode)}</td>
                    <td className="border border-slate-300 p-1">{m.machineName}</td>
                    <td className="border border-slate-300 p-1">{m.unitName}</td>
                    <td className="border border-slate-300 p-1 font-bold">{m.status}</td>
                    <td className="border border-slate-300 p-1">{m.issueDescription || '-'}</td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>

        <div>
          <h3 className="font-bold text-xs border-r-4 border-slate-900 pr-2 mb-1.5">
            ۳. پایش و شاخص‌بندی واحدهای عملیاتی و پشتیبانی شرکت نگین پرتو نصر
          </h3>
          <table className="w-full border-collapse border border-slate-300 text-[10px]">
            <thead>
              <tr className="bg-slate-100">
                <th className="border border-slate-300 p-1">ردیف</th>
                <th className="border border-slate-300 p-1">واحد</th>
                <th className="border border-slate-300 p-1">شاخص / وضعیت</th>
                <th className="border border-slate-300 p-1">پرسنل</th>
                <th className="border border-slate-300 p-1">گزارش / ناوگان</th>
                <th className="border border-slate-300 p-1">خالص حقوق</th>
                <th className="border border-slate-300 p-1">کارانه</th>
              </tr>
            </thead>
            <tbody>
              {miningUnitsBreakdown
                .filter((u) => u.personnelCount > 0 || u.payrollCount > 0 || u.totalKaraneh > 0 || u.unitReportsCount > 0 || u.volumeRecords.length > 0 || u.fleetTotal > 0 || u.isStandardCatalog)
                .map((u, idx) => (
                  <tr key={u.unitName}>
                    <td className="border border-slate-300 p-1">{toPersianDigits(idx + 1)}</td>
                    <td className="border border-slate-300 p-1 font-bold">{u.unitName}</td>
                    <td className="border border-slate-300 p-1">{toPersianDigits(u.performanceIndex)}/۱۰۰ ({u.statusLevel})</td>
                    <td className="border border-slate-300 p-1">{toPersianDigits(u.personnelCount)} ({toPersianDigits(u.activeCount)} فعال)</td>
                    <td className="border border-slate-300 p-1">{toPersianDigits(u.unitReportsCount)} گزارش · {u.fleetTotal > 0 ? `${toPersianDigits(u.fleetReadinessPct.toFixed(0))}٪ ناوگان` : '—'}</td>
                    <td className="border border-slate-300 p-1">{formatRial(u.totalNetPayroll)}</td>
                    <td className="border border-slate-300 p-1">{formatRial(u.totalKaraneh)}</td>
                  </tr>
                ))}
            </tbody>
          </table>
        </div>

        {unitReports.length > 0 && (
          <div>
            <h3 className="font-bold text-xs border-r-4 border-slate-900 pr-2 mb-1.5">
              ۴. تجمیع گزارش‌های عملکردی و اکسل واحدهای عملیاتی معدن
            </h3>
            <table className="w-full border-collapse border border-slate-300 text-[10px]">
              <thead>
                <tr className="bg-slate-100">
                  <th className="border border-slate-300 p-1">ردیف</th>
                  <th className="border border-slate-300 p-1">دوره</th>
                  <th className="border border-slate-300 p-1">واحد</th>
                  <th className="border border-slate-300 p-1">شاخص</th>
                  <th className="border border-slate-300 p-1">ماه قبل</th>
                  <th className="border border-slate-300 p-1">ماه جاری</th>
                  <th className="border border-slate-300 p-1">هدف</th>
                </tr>
              </thead>
              <tbody>
                {unitReports.slice(0, 30).map((ur, idx) => (
                  <tr key={ur.id}>
                    <td className="border border-slate-300 p-1">{toPersianDigits(idx + 1)}</td>
                    <td className="border border-slate-300 p-1">{getPeriodLabel(ur.period)}</td>
                    <td className="border border-slate-300 p-1 font-bold">{ur.unitName}</td>
                    <td className="border border-slate-300 p-1">{ur.metricName}</td>
                    <td className="border border-slate-300 p-1">{toPersianDigits(Number(ur.previousValue || 0).toLocaleString('en-US'))} {ur.unitLabel}</td>
                    <td className="border border-slate-300 p-1 font-bold">{toPersianDigits(Number(ur.actualValue || 0).toLocaleString('en-US'))} {ur.unitLabel}</td>
                    <td className="border border-slate-300 p-1">{toPersianDigits(Number(ur.targetValue || 0).toLocaleString('en-US'))} {ur.unitLabel}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        <div className="grid grid-cols-3 gap-6 pt-8 text-center text-[10px] font-bold">
          <div className="border-t border-slate-500 pt-2">تهیه و تنظیم: امور اداری و منابع انسانی</div>
          <div className="border-t border-slate-500 pt-2">تایید معاونت مالی و فنی معدن</div>
          <div className="border-t border-slate-500 pt-2">ملاحظه و دستور {ceoDisplayName}</div>
        </div>
      </div>
    );
  };

  return (
    <>
      <div className="space-y-6 no-print">
      {/* Executive Header & Filter Control Strip */}
      <div className="bg-slate-900 text-white p-5 sm:p-6 rounded-2xl border border-slate-800 space-y-5">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div className="flex items-start gap-3.5">
            <div className="w-12 h-12 rounded-2xl bg-amber-500/15 border border-amber-400/30 text-amber-300 flex items-center justify-center shrink-0">
              <Pickaxe className="w-6 h-6" />
            </div>
            <div>
              <h2 className="text-base sm:text-xl font-extrabold tracking-tight text-white">
                داشبورد راهبردی مدیر عامل شرکت نگین پرتو نصر
              </h2>
              <div className="flex items-center gap-1.5 mt-1.5 text-amber-300 text-xs font-bold">
                <Crown className="w-4 h-4 shrink-0" />
                <span>{ceoBadgeLabel}</span>
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {canExport && (
              <button
                onClick={handleExportExcel}
                className="flex items-center gap-1.5 px-3.5 py-2.5 min-h-[40px] bg-emerald-600 hover:bg-emerald-500 text-white rounded-xl text-xs font-bold transition-colors cursor-pointer whitespace-nowrap"
              >
                <FileSpreadsheet className="w-4 h-4 shrink-0" />
                <span>خروجی اکسل جامع مدیرعامل</span>
              </button>
            )}
            {canPrint && (
              <>
                <button
                  onClick={() => {
                    setShowPrintPreview(true);
                    setTimeout(() => handleTriggerBrowserPrint(), 180);
                  }}
                  className="flex items-center gap-1.5 px-3.5 py-2.5 min-h-[40px] bg-rose-600 hover:bg-rose-500 text-white rounded-xl text-xs font-bold transition-colors cursor-pointer whitespace-nowrap"
                >
                  <FileText className="w-4 h-4 shrink-0" />
                  <span>خروجی PDF جامع</span>
                </button>
                <button
                  onClick={handlePrintExecutiveReport}
                  className="flex items-center gap-1.5 px-3.5 py-2.5 min-h-[40px] bg-white text-slate-900 hover:bg-slate-100 rounded-xl text-xs font-bold transition-colors cursor-pointer whitespace-nowrap"
                >
                  <Printer className="w-4 h-4 text-slate-800 shrink-0" />
                  <span>چاپ رسمی گزارش (A4)</span>
                </button>
                <button
                  onClick={handleDownloadExecutiveHtml}
                  title="دانلود نسخه آماده چاپ مستقل A4"
                  className="flex items-center gap-1.5 px-3 py-2.5 min-h-[40px] bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-700 rounded-xl text-xs font-bold transition-colors cursor-pointer whitespace-nowrap"
                >
                  <Download className="w-4 h-4 shrink-0" />
                  <span>فایل چاپی</span>
                </button>
              </>
            )}
          </div>
        </div>

        {/* Executive Slice Filters */}
        <div className="pt-4 border-t border-slate-800 grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
          <div>
            <label className="block text-[11px] text-slate-400 mb-1">محل خدمت / مجتمع معدنی یا واحد:</label>
            <select
              value={siteOrDeptFilter}
              onChange={(e) => setSiteOrDeptFilter(e.target.value)}
              className="w-full min-h-[40px] px-3 py-2 bg-slate-800 border border-slate-700 rounded-xl text-xs text-white focus:outline-hidden focus:border-amber-400"
            >
              <option value="all">کل شرکت (ستاد + کلیه مجتمع‌های معدنی)</option>
              {siteAndDeptOptions.locations.length > 0 && (
                <optgroup label="مراکز و مجتمع‌های محل خدمت">
                  {siteAndDeptOptions.locations.map((loc) => (
                    <option key={`loc:${loc}`} value={`loc:${loc}`}>
                      محل خدمت: {loc}
                    </option>
                  ))}
                </optgroup>
              )}
              {siteAndDeptOptions.departments.length > 0 && (
                <optgroup label="واحدهای سازمانی">
                  {siteAndDeptOptions.departments.map((d) => (
                    <option key={`dept:${d}`} value={`dept:${d}`}>
                      واحد: {d}
                    </option>
                  ))}
                </optgroup>
              )}
            </select>
          </div>

          <div>
            <label className="block text-[11px] text-slate-400 mb-1">دوره حقوق و دستمزد مبنا:</label>
            <select
              value={activePayrollPeriod}
              onChange={(e) => setSelectedPayrollPeriod(e.target.value)}
              className="w-full min-h-[40px] px-3 py-2 bg-slate-800 border border-slate-700 rounded-xl text-xs text-white focus:outline-hidden focus:border-amber-400 persian-num"
            >
              {payrollPeriods.length === 0 ? (
                <option value="">دوره حقوقی بارگذاری نشده</option>
              ) : (
                payrollPeriods.map((p) => (
                  <option key={p} value={p}>
                    دوره {toPersianDigits(p)}
                  </option>
                ))
              )}
            </select>
          </div>

          <div>
            <label className="block text-[11px] text-slate-400 mb-1">دوره کارانه و بهره‌وری مبنا:</label>
            <select
              value={activeKaranehPeriod}
              onChange={(e) => setSelectedKaranehPeriod(e.target.value)}
              className="w-full min-h-[40px] px-3 py-2 bg-slate-800 border border-slate-700 rounded-xl text-xs text-white focus:outline-hidden focus:border-amber-400 persian-num"
            >
              {karanehPeriods.length === 0 ? (
                <option value="">دوره کارانه ثبت نشده</option>
              ) : (
                karanehPeriods.map((p) => (
                  <option key={p} value={p}>
                    دوره {toPersianDigits(p)}
                  </option>
                ))
              )}
            </select>
          </div>
        </div>
      </div>

      {/* 4-Card Executive Pulse Strip (Click any KPI card to inspect records) */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-3.5">
        {/* 1. Workforce */}
        <button
          type="button"
          onClick={() =>
            openPersonnelDrilldown(
              'جزئیات نیروی انسانی شرکت',
              `محدوده: ${selectedFilterLabel} | شاغل فعال: ${toPersianDigits(activeWorkforce)} از ${toPersianDigits(filteredPersonnel.length)} نفر`,
              filteredPersonnel
            )
          }
          className="bg-white p-4 rounded-2xl border border-slate-200 space-y-1.5 text-right interactive-drilldown w-full"
        >
          <div className="flex items-center justify-between text-slate-500 text-xs">
            <span className="font-semibold">نیروی انسانی شرکت</span>
            <Users className="w-4 h-4 text-indigo-600" />
          </div>
          <div className="flex items-baseline justify-between gap-2 tabular-nums persian-num">
            <div className="text-xl font-extrabold text-slate-900">
              {toPersianDigits(filteredPersonnel.length)}{' '}
              <span className="text-xs font-semibold text-slate-500">نفر</span>
            </div>
            {prevPayrollPeriod && currPayrollRecords.length > 0 && (
              <span
                className={`text-[11px] font-bold ${
                  payrollTotals.headcountGrowthPct >= 0 ? 'text-emerald-700' : 'text-rose-700'
                }`}
              >
                {formatGrowthBadge(payrollTotals.headcountGrowthPct)}
              </span>
            )}
          </div>
          <div className="flex items-center justify-between gap-2 text-[11px] text-slate-500 tabular-nums persian-num">
            <span className="truncate">
              {toPersianDigits(activeWorkforce)} شاغل فعال · مدارک: {toPersianDigits(docsCompletedCount)}
            </span>
            <span className="text-[10px] font-bold text-indigo-600 shrink-0 flex items-center gap-0.5">
              <span>جزئیات</span>
              <ChevronLeft className="w-3 h-3" />
            </span>
          </div>
        </button>

        {/* 2. Payroll & Karaneh */}
        <button
          type="button"
          onClick={() =>
            currPayrollRecords.length > 0
              ? openPayrollDrilldown(
                  `جزئیات فیش‌های حقوقی دوره ${getPeriodLabel(activePayrollPeriod || 'مبنا')}`,
                  `محدوده: ${selectedFilterLabel} | جمع خالص: ${formatRial(payrollTotals.net)}`,
                  currPayrollRecords,
                  prevPayrollRecords
                )
              : openPersonnelDrilldown(
                  'جزئیات احکام حقوق پایه پرسنل',
                  `محدوده: ${selectedFilterLabel}`,
                  filteredPersonnel
                )
          }
          className="bg-white p-4 rounded-2xl border border-slate-200 space-y-1.5 text-right interactive-drilldown w-full"
        >
          <div className="flex items-center justify-between text-slate-500 text-xs">
            <span className="font-semibold truncate">
              خالص حقوق ({toPersianDigits(activePayrollPeriod || 'مبنا')})
            </span>
            <Wallet className="w-4 h-4 text-emerald-600 shrink-0" />
          </div>
          <div className="flex items-baseline justify-between gap-2 tabular-nums persian-num">
            <div className="text-lg font-extrabold text-slate-900 truncate">
              {currPayrollRecords.length > 0 ? formatRial(payrollTotals.net) : formatRial(totalBaseSalaryOrder)}
            </div>
            {prevPayrollPeriod && payrollTotals.prevNet > 0 && (
              <span
                className={`text-[11px] font-bold shrink-0 ${
                  payrollTotals.growthPct >= 0 ? 'text-amber-700' : 'text-emerald-700'
                }`}
              >
                {formatGrowthBadge(payrollTotals.growthPct)}
              </span>
            )}
          </div>
          <div className="flex items-center justify-between gap-2 text-[11px] text-slate-500 tabular-nums persian-num">
            <span className="truncate">
              کارانه ({toPersianDigits(activeKaranehPeriod || 'دوره')}): {formatRial(karanehTotals.total)}
            </span>
            <span className="text-[10px] font-bold text-emerald-700 shrink-0 flex items-center gap-0.5">
              <span>جزئیات</span>
              <ChevronLeft className="w-3 h-3" />
            </span>
          </div>
        </button>

        {/* 3. Mining Production & Fleet */}
        <button
          type="button"
          onClick={() => openVolumesAndFleetDrilldown()}
          className="bg-white p-4 rounded-2xl border border-slate-200 space-y-1.5 text-right interactive-drilldown w-full"
        >
          <div className="flex items-center justify-between text-slate-500 text-xs">
            <span className="font-semibold">تولید معدن و ناوگان</span>
            <Mountain className="w-4 h-4 text-teal-600" />
          </div>
          <div className="flex items-baseline justify-between gap-2 tabular-nums persian-num">
            <div className="text-xl font-extrabold text-slate-900">
              {toPersianDigits(miningOpsSummary.currVolSum.toLocaleString('en-US'))}{' '}
              <span className="text-xs font-semibold text-slate-500">حجم دوره</span>
            </div>
            <span
              className={`text-[11px] font-bold ${
                miningOpsSummary.volGrowthPct >= 0 ? 'text-emerald-700' : 'text-rose-700'
              }`}
            >
              {formatGrowthBadge(miningOpsSummary.volGrowthPct)}
            </span>
          </div>
          <div className="flex items-center justify-between gap-2 text-[11px] text-slate-500 tabular-nums persian-num">
            <span className="truncate">
              تحقق هدف: {toPersianDigits(miningOpsSummary.volAchievementPct.toFixed(1))}٪ · ناوگان:{' '}
              {toPersianDigits(miningOpsSummary.readyFleet)}/{toPersianDigits(miningOpsSummary.totalFleet)}
            </span>
            <span className="text-[10px] font-bold text-teal-700 shrink-0 flex items-center gap-0.5">
              <span>جزئیات</span>
              <ChevronLeft className="w-3 h-3" />
            </span>
          </div>
        </button>

        {/* 4. Commitments & Executive Alerts */}
        <button
          type="button"
          onClick={() => openCommitmentsDrilldown('جزئیات کامل تعهدات و تضامین جاری')}
          className="bg-white p-4 rounded-2xl border border-slate-200 space-y-1.5 text-right interactive-drilldown w-full"
        >
          <div className="flex items-center justify-between text-slate-500 text-xs">
            <span className="font-semibold">تعهدات جاری و هشدارها</span>
            <ShieldAlert
              className={`w-4 h-4 ${
                executiveAlerts.some((a) => a.severity === 'high') ? 'text-rose-600' : 'text-amber-600'
              }`}
            />
          </div>
          <div className="flex items-baseline justify-between gap-2 tabular-nums persian-num">
            <div className="text-lg font-extrabold text-slate-900 truncate">
              {formatRial(commitmentAnalysis.totalCurrentAmount)}
            </div>
            <span
              className={`text-[11px] font-bold shrink-0 ${
                executiveAlerts.length > 0 ? 'text-rose-700' : 'text-emerald-700'
              }`}
            >
              {toPersianDigits(executiveAlerts.length)} هشدار
            </span>
          </div>
          <div className="flex items-center justify-between gap-2 text-[11px] text-slate-500 tabular-nums persian-num">
            <span className="truncate">
              مصرف سقف: {formatPercent(commitmentAnalysis.utilizationPct)} · پرریسک:{' '}
              {toPersianDigits(commitmentAnalysis.highRiskCount)}
            </span>
            <span className="text-[10px] font-bold text-rose-700 shrink-0 flex items-center gap-0.5">
              <span>جزئیات</span>
              <ChevronLeft className="w-3 h-3" />
            </span>
          </div>
        </button>
      </div>

      {/* Categorized 6-Tab Executive Navigation */}
      <div className="bg-white p-1.5 rounded-2xl border border-slate-200 flex items-center gap-1 overflow-x-auto no-print">
        <button
          type="button"
          onClick={() => setActiveSectionTab('overview')}
          className={`flex items-center gap-2 px-3.5 py-2.5 rounded-xl text-xs font-bold transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
            activeSectionTab === 'overview'
              ? 'bg-slate-900 text-white'
              : 'text-slate-600 hover:bg-slate-100'
          }`}
        >
          <TrendingUp className="w-4 h-4" />
          <span>نمای کلی و روند رشد</span>
        </button>

        <button
          type="button"
          onClick={() => setActiveSectionTab('finance')}
          className={`flex items-center gap-2 px-3.5 py-2.5 rounded-xl text-xs font-bold transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
            activeSectionTab === 'finance'
              ? 'bg-slate-900 text-white'
              : 'text-slate-600 hover:bg-slate-100'
          }`}
        >
          <Wallet className="w-4 h-4" />
          <span>حقوق، کارانه و رده‌های شغلی</span>
        </button>

        <button
          type="button"
          onClick={() => setActiveSectionTab('volumes')}
          className={`flex items-center gap-2 px-3.5 py-2.5 rounded-xl text-xs font-bold transition-colors cursor-pointer whitespace-nowrap shrink-0 persian-num ${
            activeSectionTab === 'volumes'
              ? 'bg-slate-900 text-white'
              : 'text-slate-600 hover:bg-slate-100'
          }`}
        >
          <Mountain className="w-4 h-4" />
          <span>تولید و حجم استخراج</span>
          <span
            className={`px-1.5 py-0.5 rounded-md text-[10px] tabular-nums ${
              activeSectionTab === 'volumes' ? 'bg-white/15 text-white' : 'bg-slate-100 text-slate-700'
            }`}
          >
            {toPersianDigits(miningVolumes.length)}
          </span>
        </button>

        <button
          type="button"
          onClick={() => setActiveSectionTab('machinery')}
          className={`flex items-center gap-2 px-3.5 py-2.5 rounded-xl text-xs font-bold transition-colors cursor-pointer whitespace-nowrap shrink-0 persian-num ${
            activeSectionTab === 'machinery'
              ? 'bg-slate-900 text-white'
              : 'text-slate-600 hover:bg-slate-100'
          }`}
        >
          <Wrench className="w-4 h-4" />
          <span>ناوگان و تعمیرگاه</span>
          <span
            className={`px-1.5 py-0.5 rounded-md text-[10px] tabular-nums ${
              activeSectionTab === 'machinery' ? 'bg-white/15 text-white' : 'bg-slate-100 text-slate-700'
            }`}
          >
            {toPersianDigits(miningMachinery.length)}
          </span>
        </button>

        <button
          type="button"
          onClick={() => setActiveSectionTab('units')}
          className={`flex items-center gap-2 px-3.5 py-2.5 rounded-xl text-xs font-bold transition-colors cursor-pointer whitespace-nowrap shrink-0 persian-num ${
            activeSectionTab === 'units'
              ? 'bg-slate-900 text-white'
              : 'text-slate-600 hover:bg-slate-100'
          }`}
        >
          <Layers className="w-4 h-4" />
          <span>واحدهای عملیاتی و گزارش‌ها</span>
          <span
            className={`px-1.5 py-0.5 rounded-md text-[10px] tabular-nums ${
              activeSectionTab === 'units' ? 'bg-white/15 text-white' : 'bg-slate-100 text-slate-700'
            }`}
          >
            {toPersianDigits(unitReports.length)}
          </span>
        </button>

        <button
          type="button"
          onClick={() => setActiveSectionTab('risks')}
          className={`flex items-center gap-2 px-3.5 py-2.5 rounded-xl text-xs font-bold transition-colors cursor-pointer whitespace-nowrap shrink-0 persian-num ${
            activeSectionTab === 'risks'
              ? 'bg-slate-900 text-white'
              : 'text-slate-600 hover:bg-slate-100'
          }`}
        >
          <ShieldAlert className="w-4 h-4" />
          <span>ریسک، تعهدات و مشاغل</span>
          <span
            className={`px-1.5 py-0.5 rounded-md text-[10px] tabular-nums ${
              activeSectionTab === 'risks' ? 'bg-white/15 text-white' : 'bg-slate-100 text-slate-700'
            }`}
          >
            {toPersianDigits(executiveAlerts.length)}
          </span>
        </button>
      </div>

      {/* Tab 1: Executive Overview & MoM Growth Pulse (Focused & Decluttered) */}
      {activeSectionTab === 'overview' && (
        <div className="space-y-5">
          {/* 1. MoM Growth Matrix */}
          <div className="bg-white rounded-2xl border border-slate-200 overflow-hidden">
            <div className="px-5 py-4 border-b border-slate-100 flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="text-sm font-bold text-slate-900 flex items-center gap-2">
                  <TrendingUp className="w-4 h-4 text-emerald-600" />
                  شاخص‌های کلان رشد و کاهش ماهانه شرکت
                </h3>
                <p className="text-[11px] text-slate-500 mt-0.5">
                  مقایسه تغییرات دوره جاری نسبت به ماه قبل در حقوق، کارانه، اضافه‌کاری و تولید
                </p>
              </div>
              <SectionActionButtons
                canPrint={canPrint}
                canExportExcel={canExport}
                onPrint={() =>
                  setSectionPrintPayload({
                    title: 'تحلیل درصد رشد و کاهش شاخص‌های کلان شرکت',
                    subtitle: `محدوده: ${selectedFilterLabel} | حقوق: ${activePayrollPeriod || '-'} | کارانه: ${activeKaranehPeriod || '-'}`,
                    tables: [
                      {
                        heading: 'جدول تغییرات درصدی ماه به ماه (رشد / کاهش)',
                        columns: ['حوزه', 'شاخص', 'دوره قبل', 'دوره جاری', 'درصد رشد / کاهش', 'توضیح تحلیلی'],
                        rows: growthSummaryRows.map((g) => [
                          g.section,
                          g.metric,
                          g.prevValue,
                          g.currValue,
                          g.changePct,
                          g.note,
                        ]),
                      },
                    ],
                    fileNameBase: 'تحلیل_رشد_و_کاهش_کلان',
                    triggerAutoPrint: false,
                  })
                }
                onPdf={() =>
                  setSectionPrintPayload({
                    title: 'تحلیل درصد رشد و کاهش شاخص‌های کلان شرکت',
                    subtitle: `محدوده: ${selectedFilterLabel} | حقوق: ${activePayrollPeriod || '-'} | کارانه: ${activeKaranehPeriod || '-'}`,
                    tables: [
                      {
                        heading: 'جدول تغییرات درصدی ماه به ماه (رشد / کاهش)',
                        columns: ['حوزه', 'شاخص', 'دوره قبل', 'دوره جاری', 'درصد رشد / کاهش', 'توضیح تحلیلی'],
                        rows: growthSummaryRows.map((g) => [
                          g.section,
                          g.metric,
                          g.prevValue,
                          g.currValue,
                          g.changePct,
                          g.note,
                        ]),
                      },
                    ],
                    fileNameBase: 'تحلیل_رشد_و_کاهش_کلان',
                    triggerAutoPrint: true,
                  })
                }
                onExcel={() =>
                  runCeoSectionExcel(
                    'رشد_و_کاهش_شاخص_ها',
                    growthSummaryRows.map((g, i) => ({
                      'ردیف': i + 1,
                      'حوزه': g.section,
                      'شاخص': g.metric,
                      'مقدار دوره قبل': g.prevValue,
                      'مقدار دوره جاری': g.currValue,
                      'درصد رشد/کاهش': g.changePct,
                      'تفسیر': g.note,
                    })),
                    'تحلیل_رشد_و_کاهش_کلان.xlsx'
                  )
                }
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 divide-y sm:divide-y-0 sm:divide-x sm:divide-x-reverse divide-slate-100 tabular-nums persian-num">
              {[
                {
                  title: 'خالص حقوق ماهانه',
                  pct: payrollTotals.growthPct,
                  val: formatRial(payrollTotals.net),
                  sub: `ماه قبل: ${formatRial(payrollTotals.prevNet)}`,
                  invertColor: true,
                  onClick: () =>
                    openPayrollDrilldown(
                      `تحلیل خالص حقوق دوره ${getPeriodLabel(activePayrollPeriod || 'مبنا')}`,
                      `مقایسه با دوره قبل: ${getPeriodLabel(prevPayrollPeriod || 'ثبت نشده')}`,
                      currPayrollRecords,
                      prevPayrollRecords
                    ),
                },
                {
                  title: 'بودجه کارانه مصوب',
                  pct: karanehTotals.growthPct,
                  val: formatRial(karanehTotals.total),
                  sub: `میانگین کارانه: ${formatRial(karanehTotals.avg)}`,
                  invertColor: false,
                  onClick: () =>
                    openKaranehDrilldown(
                      `جزئیات بودجه کارانه دوره ${getPeriodLabel(activeKaranehPeriod || 'مبنا')}`,
                      `مقایسه با دوره قبل: ${getPeriodLabel(prevKaranehPeriod || 'ثبت نشده')}`,
                      currKaranehRecords,
                      prevKaranehRecords
                    ),
                },
                {
                  title: 'هزینه اضافه‌کاری',
                  pct: payrollTotals.overtimeGrowthPct,
                  val: formatRial(payrollTotals.overtime),
                  sub: `ماه قبل: ${formatRial(payrollTotals.prevOvertime)}`,
                  invertColor: true,
                  onClick: () =>
                    openPayrollDrilldown(
                      `جزئیات هزینه اضافه‌کاری دوره ${getPeriodLabel(activePayrollPeriod || 'مبنا')}`,
                      `جمع اضافه‌کار دوره: ${formatRial(payrollTotals.overtime)}`,
                      [...currPayrollRecords].sort((a, b) => Number(b.overtimeAmount || 0) - Number(a.overtimeAmount || 0)),
                      prevPayrollRecords
                    ),
                },
                {
                  title: 'تولید و حجم استخراج',
                  pct: miningOpsSummary.volGrowthPct,
                  val: `${toPersianDigits(miningOpsSummary.currVolSum.toLocaleString('en-US'))}`,
                  sub: `تحقق هدف: ${toPersianDigits(miningOpsSummary.volAchievementPct.toFixed(1))}٪`,
                  invertColor: false,
                  onClick: () => openVolumesAndFleetDrilldown(),
                },
              ].map((item, idx) => {
                const isUp = item.pct >= 0;
                const pctColor = item.invertColor
                  ? isUp
                    ? 'text-amber-700'
                    : 'text-emerald-700'
                  : isUp
                  ? 'text-emerald-700'
                  : 'text-rose-700';
                return (
                  <button
                    key={idx}
                    type="button"
                    onClick={item.onClick}
                    className="p-4 space-y-1 text-right hover:bg-indigo-50/50 transition-colors cursor-pointer w-full"
                  >
                    <div className="flex items-center justify-between gap-2 text-[11px] font-semibold text-slate-500">
                      <span>{item.title}</span>
                      <span className={`font-extrabold ${pctColor}`}>{formatGrowthBadge(item.pct)}</span>
                    </div>
                    <div className="text-sm font-black text-slate-900 truncate">{item.val}</div>
                    <div className="flex items-center justify-between gap-2 text-[11px] text-slate-500">
                      <span className="truncate">{item.sub}</span>
                      <Eye className="w-3.5 h-3.5 text-indigo-500 shrink-0" />
                    </div>
                  </button>
                );
              })}
            </div>
          </div>

          {/* 2. Monthly Payroll vs Karaneh Trend + Quick Executive Navigation */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
            <div className="lg:col-span-7 bg-white p-4 sm:p-5 rounded-2xl border border-slate-200 space-y-4">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div>
                  <h3 className="text-sm font-bold text-slate-900 flex items-center gap-2">
                    <BarChart3 className="w-4 h-4 text-teal-600" />
                    روند ماهانه هزینه حقوق و کارانه
                  </h3>
                  <p className="text-[11px] text-slate-500 mt-0.5">
                    مقایسه دوره‌ای خالص حقوق در برابر کارانه پرداختی (میلیون ریال · برای مشاهده جزئیات روی هر دوره کلیک کنید)
                  </p>
                </div>
                <SectionActionButtons
                  canPrint={canPrint}
                  canExportExcel={canExport}
                  onPrint={() =>
                    setSectionPrintPayload({
                      title: 'روند دوره‌ای هزینه حقوق، کارانه و درصد رشد',
                      subtitle: `محدوده: ${selectedFilterLabel}`,
                      tables: [
                        {
                          heading: 'آمار دوره‌ای حقوق و کارانه',
                          columns: ['دوره', 'نفرات / فیش', 'جمع خالص حقوق', 'درصد رشد حقوق', 'بودجه کارانه'],
                          rows: monthlyTrendData.map((m) => [
                            m.period,
                            toPersianDigits(m.headcount),
                            formatRial(m.payrollTotal),
                            formatGrowthBadge(m.growthPct),
                            formatRial(m.karanehTotal),
                          ]),
                        },
                      ],
                      fileNameBase: 'روند_ماهانه_حقوق_و_کارانه',
                      triggerAutoPrint: false,
                    })
                  }
                  onPdf={() =>
                    setSectionPrintPayload({
                      title: 'روند دوره‌ای هزینه حقوق، کارانه و درصد رشد',
                      subtitle: `محدوده: ${selectedFilterLabel}`,
                      tables: [
                        {
                          heading: 'آمار دوره‌ای حقوق و کارانه',
                          columns: ['دوره', 'نفرات / فیش', 'جمع خالص حقوق', 'درصد رشد حقوق', 'بودجه کارانه'],
                          rows: monthlyTrendData.map((m) => [
                            m.period,
                            toPersianDigits(m.headcount),
                            formatRial(m.payrollTotal),
                            formatGrowthBadge(m.growthPct),
                            formatRial(m.karanehTotal),
                          ]),
                        },
                      ],
                      fileNameBase: 'روند_ماهانه_حقوق_و_کارانه',
                      triggerAutoPrint: true,
                    })
                  }
                  onExcel={() =>
                    runCeoSectionExcel(
                      'روند_دوره_ای_حقوق_کارانه',
                      monthlyTrendData.map((m, i) => ({
                        'ردیف': i + 1,
                        'دوره': m.rawPeriod,
                        'تعداد پرسنل': m.headcount,
                        'جمع خالص حقوق': m.payrollTotal,
                        'رشد ماهانه حقوق (%)': `${m.growthPct.toFixed(1)}%`,
                        'بودجه کارانه': m.karanehTotal,
                      })),
                      'روند_دوره_ای_حقوق_کارانه.xlsx'
                    )
                  }
                />
              </div>
              <div className="h-56 sm:h-64 lg:h-72 w-full min-w-0" dir="ltr">
                {monthlyTrendData.length > 0 ? (
                  <ResponsiveContainer width="100%" height="100%">
                    <ComposedChart data={monthlyTrendData} margin={{ top: 10, right: 16, left: 4, bottom: 20 }}>
                      <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" vertical={false} />
                      <XAxis
                        dataKey="period"
                        tick={{ fill: '#334155', fontSize: 10.5, fontFamily: 'Vazirmatn' }}
                        axisLine={{ stroke: '#cbd5e1' }}
                        tickLine={false}
                      />
                      <YAxis
                        tick={{ fill: '#475569', fontSize: 11, fontFamily: 'Vazirmatn' }}
                        axisLine={false}
                        tickLine={false}
                        tickFormatter={(v) => toPersianDigits(v)}
                      />
                      <Tooltip content={<ExecutiveTooltip unit="million" />} />
                      <Legend wrapperStyle={{ fontSize: '11px', fontFamily: 'Vazirmatn' }} />
                      <Bar
                        dataKey="payrollMillion"
                        name="خالص حقوق (م.ر)"
                        fill="#4338ca"
                        radius={[6, 6, 0, 0]}
                        maxBarSize={36}
                        className="cursor-pointer"
                        onClick={(barData: any) => {
                          const p = barData?.payload?.rawPeriod || barData?.rawPeriod;
                          if (p) openPeriodDrilldown(p);
                        }}
                      />
                      <Line type="monotone" dataKey="karanehMillion" name="کارانه دوره (م.ر)" stroke="#0f766e" strokeWidth={2.5} dot={{ r: 4 }} />
                    </ComposedChart>
                  </ResponsiveContainer>
                ) : (
                  <div className="h-full flex items-center justify-center text-xs text-slate-400">
                    برای نمایش روند ماهانه حداقل یک دوره حقوق یا کارانه لازم است.
                  </div>
                )}
              </div>
              {monthlyTrendData.length > 0 && (
                <div className="flex flex-wrap items-center gap-1.5 pt-1 border-t border-slate-100">
                  <span className="text-[11px] text-slate-500 font-semibold">مشاهده جزئیات دوره:</span>
                  {monthlyTrendData.map((m) => (
                    <button
                      key={m.rawPeriod}
                      type="button"
                      onClick={() => openPeriodDrilldown(m.rawPeriod)}
                      className="px-2.5 py-1 rounded-lg bg-slate-100 hover:bg-indigo-100 text-slate-800 hover:text-indigo-800 text-[11px] font-bold transition-colors cursor-pointer persian-num"
                    >
                      {m.period}
                    </button>
                  ))}
                </div>
              )}
            </div>

            {/* 3. Unit Performance Snapshot */}
            {(() => {
              const activeUnitsList = miningUnitsBreakdown.filter((u) => u.statusLevel !== 'بدون داده');
              const avgUnitIndex = activeUnitsList.length > 0
                ? Math.round(activeUnitsList.reduce((sum, u) => sum + u.performanceIndex, 0) / activeUnitsList.length)
                : 0;
              const sortedActive = [...activeUnitsList].sort((a, b) => b.performanceIndex - a.performanceIndex);
              const topUnits = sortedActive.slice(0, 4);
              const weakUnits = sortedActive.filter((u) => u.performanceIndex < 65).slice(0, 4);

              return (
                <div className="lg:col-span-5 bg-white p-4 sm:p-5 rounded-2xl border border-slate-200 flex flex-col justify-between gap-4">
                  <div className="space-y-4">
                    <div className="flex items-start justify-between gap-2 pb-3 border-b border-slate-100">
                      <div>
                        <h3 className="text-sm font-bold text-slate-900 flex items-center gap-2">
                          <Layers className="w-4 h-4 text-indigo-600" />
                          کارنامه خلاصه واحدهای شرکت
                        </h3>
                        <p className="text-[11px] text-slate-500 mt-0.5 tabular-nums persian-num">
                          {toPersianDigits(activeUnitsList.length)} واحد فعال · میانگین شاخص کل: <b>{toPersianDigits(avgUnitIndex)}/۱۰۰</b>
                        </p>
                      </div>
                      <SectionActionButtons
                        canPrint={canPrint}
                        canExportExcel={canExport}
                        onPrint={() =>
                          setSectionPrintPayload({
                            title: 'کارنامه و شاخص‌بندی واحدهای مجزای شرکت نگین پرتو نصر',
                            subtitle: `محدوده: ${selectedFilterLabel} | دوره حقوق: ${activePayrollPeriod || '-'} | کارانه: ${activeKaranehPeriod || '-'}`,
                            tables: [
                              {
                                heading: 'رتبه‌بندی شاخص عملکرد واحدها',
                                columns: ['واحد', 'حوزه', 'شاخص (۰-۱۰۰)', 'وضعیت', 'پرسنل', 'گزارش', 'آماده‌به‌کاری ناوگان', 'خالص حقوق', 'کارانه'],
                                rows: miningUnitsBreakdown.map((u) => [
                                  u.unitName,
                                  u.category,
                                  toPersianDigits(u.performanceIndex),
                                  u.statusLevel,
                                  toPersianDigits(u.personnelCount),
                                  toPersianDigits(u.unitReportsCount),
                                  u.fleetTotal > 0 ? `${toPersianDigits(u.fleetReadinessPct.toFixed(0))}٪` : '—',
                                  formatRial(u.totalNetPayroll),
                                  formatRial(u.totalKaraneh),
                                ]),
                              },
                            ],
                            fileNameBase: 'شاخص_عملکرد_واحدهای_مجزای_شرکت',
                            triggerAutoPrint: false,
                          })
                        }
                        onPdf={() =>
                          setSectionPrintPayload({
                            title: 'کارنامه و شاخص‌بندی واحدهای مجزای شرکت نگین پرتو نصر',
                            subtitle: `محدوده: ${selectedFilterLabel} | دوره حقوق: ${activePayrollPeriod || '-'} | کارانه: ${activeKaranehPeriod || '-'}`,
                            tables: [
                              {
                                heading: 'رتبه‌بندی شاخص عملکرد واحدها',
                                columns: ['واحد', 'حوزه', 'شاخص (۰-۱۰۰)', 'وضعیت', 'پرسنل', 'گزارش', 'آماده‌به‌کاری ناوگان', 'خالص حقوق', 'کارانه'],
                                rows: miningUnitsBreakdown.map((u) => [
                                  u.unitName,
                                  u.category,
                                  toPersianDigits(u.performanceIndex),
                                  u.statusLevel,
                                  toPersianDigits(u.personnelCount),
                                  toPersianDigits(u.unitReportsCount),
                                  u.fleetTotal > 0 ? `${toPersianDigits(u.fleetReadinessPct.toFixed(0))}٪` : '—',
                                  formatRial(u.totalNetPayroll),
                                  formatRial(u.totalKaraneh),
                                ]),
                              },
                            ],
                            fileNameBase: 'شاخص_عملکرد_واحدهای_مجزای_شرکت',
                            triggerAutoPrint: true,
                          })
                        }
                        onExcel={() =>
                          runCeoSectionExcel(
                            'شاخص_واحدهای_مجزا',
                            miningUnitsBreakdown.map((u, idx) => ({
                              'ردیف': idx + 1,
                              'نام واحد': u.unitName,
                              'حوزه': u.category,
                              'شاخص عملکرد (۰-۱۰۰)': u.performanceIndex,
                              'وضعیت': u.statusLevel,
                              'تعداد پرسنل': u.personnelCount,
                              'تعداد گزارش واحد': u.unitReportsCount,
                              'آماده‌به‌کاری ناوگان (%)': u.fleetTotal > 0 ? `${u.fleetReadinessPct.toFixed(1)}%` : '—',
                              'جمع خالص حقوق': u.totalNetPayroll,
                              'جمع کارانه': u.totalKaraneh,
                            })),
                            'شاخص_عملکرد_واحدهای_مجزا.xlsx'
                          )
                        }
                      />
                    </div>

                    <div className="space-y-3 text-xs tabular-nums persian-num">
                      <div className="space-y-1.5">
                        <div className="text-[11px] font-bold text-emerald-800">واحدهای برتر در شاخص عملکرد (کلیک برای جزئیات)</div>
                        {topUnits.length > 0 ? (
                          <div className="divide-y divide-slate-100 border border-slate-200 rounded-xl overflow-hidden">
                            {topUnits.map((u) => (
                              <button
                                key={u.id}
                                type="button"
                                onClick={() => openUnitDetailDrilldown(u.unitName)}
                                className="w-full flex items-center justify-between px-3 py-2.5 bg-slate-50/60 hover:bg-indigo-50/70 transition-colors cursor-pointer text-right"
                              >
                                <span className="font-semibold text-slate-800 truncate">{u.unitName}</span>
                                <span className="font-extrabold text-emerald-700 shrink-0 flex items-center gap-1.5">
                                  <span>{toPersianDigits(u.performanceIndex)}/۱۰۰</span>
                                  <ChevronLeft className="w-3.5 h-3.5 text-slate-400" />
                                </span>
                              </button>
                            ))}
                          </div>
                        ) : (
                          <div className="text-[11px] text-slate-400">داده‌ای برای ارزیابی واحدها ثبت نشده است.</div>
                        )}
                      </div>

                      <div className="space-y-1.5">
                        <div className="text-[11px] font-bold text-amber-800">واحدهای نیازمند پایش و پیگیری</div>
                        {weakUnits.length > 0 ? (
                          <div className="divide-y divide-slate-100 border border-amber-200/70 rounded-xl overflow-hidden">
                            {weakUnits.map((u) => (
                              <button
                                key={u.id}
                                type="button"
                                onClick={() => openUnitDetailDrilldown(u.unitName)}
                                className="w-full flex items-center justify-between px-3 py-2.5 bg-amber-50/40 hover:bg-amber-100/60 transition-colors cursor-pointer text-right"
                              >
                                <span className="font-semibold text-slate-800 truncate">{u.unitName}</span>
                                <span className="font-extrabold text-rose-700 shrink-0 flex items-center gap-1.5">
                                  <span>{toPersianDigits(u.performanceIndex)}/۱۰۰</span>
                                  <ChevronLeft className="w-3.5 h-3.5 text-amber-600" />
                                </span>
                              </button>
                            ))}
                          </div>
                        ) : (
                          <div className="text-[11px] text-emerald-700 font-semibold">
                            {activeUnitsList.length > 0 ? 'تمام واحدهای فعال در وضعیت مطلوب قرار دارند.' : 'در انتظار ثبت داده‌های عملیاتی واحدها'}
                          </div>
                        )}
                      </div>
                    </div>
                  </div>

                  <div className="pt-2 border-t border-slate-100 flex flex-wrap gap-2">
                    <button
                      type="button"
                      onClick={() => setActiveSectionTab('units')}
                      className="flex-1 min-h-[40px] py-2 px-3 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-bold transition-colors cursor-pointer text-center"
                    >
                      تحلیل و جزئیات تمام واحدها ←
                    </button>
                    <button
                      type="button"
                      onClick={() => setActiveSectionTab('finance')}
                      className="min-h-[40px] py-2 px-3 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-800 text-xs font-bold transition-colors cursor-pointer"
                    >
                      نمودارهای مالی ←
                    </button>
                  </div>
                </div>
              );
            })()}
          </div>
        </div>
      )}

      {/* Tab 2: Finance, Payroll, Karaneh & Role Structure */}
      {activeSectionTab === 'finance' && (
        <div className="space-y-5">
          {/* Row 1: Mining Sites Costs + Unit Karaneh Breakdown */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
            <div className="lg:col-span-6 bg-white p-5 rounded-2xl border border-slate-200 space-y-4">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div>
                  <h3 className="text-sm font-bold text-slate-900 flex items-center gap-2">
                    <Building2 className="w-4 h-4 text-indigo-600" />
                    بهای تمام‌شده حقوق، اضافه‌کار و کارانه در مراکز و واحدها
                  </h3>
                  <p className="text-[11px] text-slate-500 mt-0.5">
                    توزیع هزینه نیروی انسانی بر حسب میلیون ریال به تفکیک محل خدمت / واحد
                  </p>
                </div>
                <SectionActionButtons
                  canPrint={canPrint}
                  canExportExcel={canExport}
                  onPrint={() =>
                    setSectionPrintPayload({
                      title: 'بهای تمام‌شده حقوق، اضافه‌کار و کارانه مراکز معدنی',
                      subtitle: `دوره حقوق: ${activePayrollPeriod || '-'} | کارانه: ${activeKaranehPeriod || '-'}`,
                      tables: [
                        {
                          heading: 'مراکز معدنی و واحدها همراه با درصد تغییر ماهانه',
                          columns: ['مرکز / واحد', 'پرسنل', 'خالص حقوق', 'تغییر حقوق', 'اضافه‌کار', 'کارانه دوره', 'تغییر کارانه'],
                          rows: siteAndDeptCosts.map((s) => [
                            s.name,
                            toPersianDigits(s.personnelCount),
                            formatRial(s.totalNetPayroll),
                            formatGrowthBadge(s.payrollGrowthPct),
                            formatRial(s.overtimeCost),
                            formatRial(s.totalKaraneh),
                            formatGrowthBadge(s.karanehGrowthPct),
                          ]),
                        },
                      ],
                      fileNameBase: 'هزینه_مراکز_معدنی',
                      triggerAutoPrint: false,
                    })
                  }
                  onPdf={() =>
                    setSectionPrintPayload({
                      title: 'بهای تمام‌شده حقوق، اضافه‌کار و کارانه مراکز معدنی',
                      subtitle: `دوره حقوق: ${activePayrollPeriod || '-'} | کارانه: ${activeKaranehPeriod || '-'}`,
                      tables: [
                        {
                          heading: 'مراکز معدنی و واحدها همراه با درصد تغییر ماهانه',
                          columns: ['مرکز / واحد', 'پرسنل', 'خالص حقوق', 'تغییر حقوق', 'اضافه‌کار', 'کارانه دوره', 'تغییر کارانه'],
                          rows: siteAndDeptCosts.map((s) => [
                            s.name,
                            toPersianDigits(s.personnelCount),
                            formatRial(s.totalNetPayroll),
                            formatGrowthBadge(s.payrollGrowthPct),
                            formatRial(s.overtimeCost),
                            formatRial(s.totalKaraneh),
                            formatGrowthBadge(s.karanehGrowthPct),
                          ]),
                        },
                      ],
                      fileNameBase: 'هزینه_مراکز_معدنی',
                      triggerAutoPrint: true,
                    })
                  }
                  onExcel={() =>
                    runCeoSectionExcel(
                      'هزینه_مراکز_معدنی',
                      siteAndDeptCosts.map((s, i) => ({
                        'ردیف': i + 1,
                        'مرکز / واحد': s.name,
                        'تعداد پرسنل': s.personnelCount,
                        'خالص پرداختی حقوق': s.totalNetPayroll,
                        'رشد حقوق (%)': `${s.payrollGrowthPct.toFixed(1)}%`,
                        'اضافه‌کار': s.overtimeCost,
                        'کارانه دوره': s.totalKaraneh,
                        'رشد کارانه (%)': `${s.karanehGrowthPct.toFixed(1)}%`,
                      })),
                      'مقایسه_هزینه_مراکز_معدنی.xlsx'
                    )
                  }
                />
              </div>
              <div className="h-56 sm:h-64 lg:h-72 w-full min-w-0" dir="ltr">
                {siteAndDeptCosts.length > 0 ? (
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart
                      data={siteAndDeptCosts.slice(0, 8)}
                      margin={{ top: 10, right: 16, left: 4, bottom: 20 }}
                    >
                      <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" vertical={false} />
                      <XAxis
                        dataKey="name"
                        tick={{ fill: '#334155', fontSize: 10, fontFamily: 'Vazirmatn' }}
                        axisLine={{ stroke: '#cbd5e1' }}
                        tickLine={false}
                      />
                      <YAxis
                        tick={{ fill: '#475569', fontSize: 11, fontFamily: 'Vazirmatn' }}
                        axisLine={false}
                        tickLine={false}
                        tickFormatter={(v) => toPersianDigits(v)}
                      />
                      <Tooltip content={<ExecutiveTooltip unit="million" />} />
                      <Legend wrapperStyle={{ fontSize: '11px', fontFamily: 'Vazirmatn' }} />
                      <Bar
                        dataKey="netMillion"
                        name="خالص حقوق (م.ر)"
                        fill="#1e293b"
                        radius={[6, 6, 0, 0]}
                        maxBarSize={30}
                        className="cursor-pointer"
                        onClick={(barData: any) => {
                          const name = barData?.payload?.name || barData?.name;
                          if (name) openUnitDetailDrilldown(name);
                        }}
                      />
                      <Bar
                        dataKey="karanehMillion"
                        name="کارانه مصوب (م.ر)"
                        fill="#0f766e"
                        radius={[6, 6, 0, 0]}
                        maxBarSize={30}
                        className="cursor-pointer"
                        onClick={(barData: any) => {
                          const name = barData?.payload?.name || barData?.name;
                          if (name) openUnitDetailDrilldown(name);
                        }}
                      />
                      <Bar
                        dataKey="overtimeMillion"
                        name="اضافه‌کار (م.ر)"
                        fill="#b45309"
                        radius={[6, 6, 0, 0]}
                        maxBarSize={30}
                        className="cursor-pointer"
                        onClick={(barData: any) => {
                          const name = barData?.payload?.name || barData?.name;
                          if (name) openUnitDetailDrilldown(name);
                        }}
                      />
                    </BarChart>
                  </ResponsiveContainer>
                ) : (
                  <div className="h-full flex items-center justify-center text-xs text-slate-400">
                    اطلاعات مالی مراکز و واحدها در این محدوده موجود نیست.
                  </div>
                )}
              </div>
            </div>

            <div className="lg:col-span-6 bg-white p-5 rounded-2xl border border-slate-200 space-y-4">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div>
                  <h3 className="text-sm font-bold text-slate-900 flex items-center gap-2">
                    <BarChart3 className="w-4 h-4 text-teal-700" />
                    تحلیل کارانه واحدها (میانگین، بیشترین، کمترین)
                  </h3>
                  <p className="text-[11px] text-slate-500 mt-0.5">
                    مقایسه دامنه پرداخت کارانه هر واحد بر حسب میلیون ریال در دوره {toPersianDigits(activeKaranehPeriod || 'جاری')}
                  </p>
                </div>
                <SectionActionButtons
                  canPrint={canPrint}
                  canExportExcel={canExport}
                  onPrint={() =>
                    setSectionPrintPayload({
                      title: 'آنالیز کارانه واحدها (میانگین، بیشترین، کمترین و رشد ماهانه)',
                      subtitle: `دوره کارانه: ${activeKaranehPeriod || '-'} در برابر ${prevKaranehPeriod || 'ماه قبل'}`,
                      tables: [
                        {
                          heading: 'خلاصه کارانه به تفکیک واحد',
                          columns: ['واحد', 'نفرات', 'جمع کارانه', 'میانگین', 'بیشترین', 'کمترین', 'درصد رشد/کاهش'],
                          rows: unitKaranehBreakdown.map((u) => [
                            u.unitName,
                            toPersianDigits(u.count),
                            formatRial(u.total),
                            formatRial(u.avg),
                            formatRial(u.max),
                            formatRial(u.min),
                            formatGrowthBadge(u.growthPct),
                          ]),
                        },
                      ],
                      fileNameBase: 'آنالیز_کارانه_واحدها',
                      triggerAutoPrint: false,
                    })
                  }
                  onPdf={() =>
                    setSectionPrintPayload({
                      title: 'آنالیز کارانه واحدها (میانگین، بیشترین، کمترین و رشد ماهانه)',
                      subtitle: `دوره کارانه: ${activeKaranehPeriod || '-'} در برابر ${prevKaranehPeriod || 'ماه قبل'}`,
                      tables: [
                        {
                          heading: 'خلاصه کارانه به تفکیک واحد',
                          columns: ['واحد', 'نفرات', 'جمع کارانه', 'میانگین', 'بیشترین', 'کمترین', 'درصد رشد/کاهش'],
                          rows: unitKaranehBreakdown.map((u) => [
                            u.unitName,
                            toPersianDigits(u.count),
                            formatRial(u.total),
                            formatRial(u.avg),
                            formatRial(u.max),
                            formatRial(u.min),
                            formatGrowthBadge(u.growthPct),
                          ]),
                        },
                      ],
                      fileNameBase: 'آنالیز_کارانه_واحدها',
                      triggerAutoPrint: true,
                    })
                  }
                  onExcel={() =>
                    runCeoSectionExcel(
                      'آنالیز_کارانه_واحدها',
                      unitKaranehBreakdown.map((u, i) => ({
                        'ردیف': i + 1,
                        'نام واحد': u.unitName,
                        'تعداد مشمول': u.count,
                        'جمع کارانه ماه جاری': u.total,
                        'جمع ماه قبل': u.prevTotal,
                        'درصد رشد/کاهش': `${u.growthPct.toFixed(1)}%`,
                        'میانگین کارانه': u.avg,
                        'بیشترین کارانه': u.max,
                        'کمترین کارانه': u.min,
                      })),
                      `آنالیز_کارانه_واحدها_${activeKaranehPeriod || 'دوره'}.xlsx`
                    )
                  }
                />
              </div>
              <div className="h-56 sm:h-64 lg:h-72 w-full min-w-0" dir="ltr">
                {unitKaranehBreakdown.length > 0 ? (
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={unitKaranehBreakdown.slice(0, 8)} margin={{ top: 10, right: 16, left: 4, bottom: 20 }}>
                      <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" vertical={false} />
                      <XAxis
                        dataKey="unitName"
                        tick={{ fill: '#334155', fontSize: 10, fontFamily: 'Vazirmatn' }}
                        axisLine={{ stroke: '#cbd5e1' }}
                        tickLine={false}
                      />
                      <YAxis
                        tick={{ fill: '#475569', fontSize: 11, fontFamily: 'Vazirmatn' }}
                        axisLine={false}
                        tickLine={false}
                        tickFormatter={(v) => toPersianDigits(v)}
                      />
                      <Tooltip content={<ExecutiveTooltip unit="million" />} />
                      <Legend wrapperStyle={{ fontSize: '11px', fontFamily: 'Vazirmatn' }} />
                      <Bar
                        dataKey="maxMillion"
                        name="بیشترین کارانه (م.ر)"
                        fill="#0f766e"
                        radius={[5, 5, 0, 0]}
                        maxBarSize={24}
                        className="cursor-pointer"
                        onClick={(barData: any) => {
                          const uName = barData?.payload?.unitName || barData?.unitName;
                          if (!uName) return;
                          openKaranehDrilldown(
                            `جزئیات کارانه واحد: ${uName}`,
                            `دوره: ${getPeriodLabel(activeKaranehPeriod || 'مبنا')}`,
                            currKaranehRecords.filter((k) => (k.department || 'نامشخص').trim() === uName),
                            prevKaranehRecords.filter((k) => (k.department || 'نامشخص').trim() === uName)
                          );
                        }}
                      />
                      <Bar
                        dataKey="avgMillion"
                        name="میانگین کارانه (م.ر)"
                        fill="#4338ca"
                        radius={[5, 5, 0, 0]}
                        maxBarSize={24}
                        className="cursor-pointer"
                        onClick={(barData: any) => {
                          const uName = barData?.payload?.unitName || barData?.unitName;
                          if (!uName) return;
                          openKaranehDrilldown(
                            `جزئیات کارانه واحد: ${uName}`,
                            `دوره: ${getPeriodLabel(activeKaranehPeriod || 'مبنا')}`,
                            currKaranehRecords.filter((k) => (k.department || 'نامشخص').trim() === uName),
                            prevKaranehRecords.filter((k) => (k.department || 'نامشخص').trim() === uName)
                          );
                        }}
                      />
                      <Bar
                        dataKey="minMillion"
                        name="کمترین کارانه (م.ر)"
                        fill="#f59e0b"
                        radius={[5, 5, 0, 0]}
                        maxBarSize={24}
                        className="cursor-pointer"
                        onClick={(barData: any) => {
                          const uName = barData?.payload?.unitName || barData?.unitName;
                          if (!uName) return;
                          openKaranehDrilldown(
                            `جزئیات کارانه واحد: ${uName}`,
                            `دوره: ${getPeriodLabel(activeKaranehPeriod || 'مبنا')}`,
                            currKaranehRecords.filter((k) => (k.department || 'نامشخص').trim() === uName),
                            prevKaranehRecords.filter((k) => (k.department || 'نامشخص').trim() === uName)
                          );
                        }}
                      />
                    </BarChart>
                  </ResponsiveContainer>
                ) : (
                  <div className="h-full flex items-center justify-center text-xs text-slate-400">
                    اطلاعات کارانه برای تحلیل واحدها ثبت نشده است.
                  </div>
                )}
              </div>
            </div>
          </div>

          {/* Row 2: Role Tier Analysis + Job Groups Mix */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
            <div className="lg:col-span-7 bg-white p-5 rounded-2xl border border-slate-200 space-y-4">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div>
                  <h3 className="text-sm font-bold text-slate-900 flex items-center gap-2">
                    <Briefcase className="w-4 h-4 text-violet-600" />
                    ساختار هزینه‌ای رده‌های سازمانی (مدیر، رئیس، مسئول، کارشناس، اپراتور)
                  </h3>
                  <p className="text-[11px] text-slate-500 mt-0.5">
                    مقایسه میانگین، مجموع پرداختی و نرخ رشد ماهانه هر رده سازمانی
                  </p>
                </div>
                <SectionActionButtons
                  canPrint={canPrint}
                  canExportExcel={canExport}
                  onPrint={() =>
                    setSectionPrintPayload({
                      title: 'ساختار جبران خدمت رده‌های سازمانی',
                      subtitle: `دوره حقوق: ${activePayrollPeriod || 'مبنا'}`,
                      tables: [
                        {
                          heading: 'تحلیل رده‌های شغلی همراه با درصد رشد',
                          columns: ['رده سازمانی', 'تعداد', 'مجموع پرداختی', 'رشد ماهانه', 'میانگین سرانه', 'بیشترین', 'کمترین'],
                          rows: roleTierStats.map((r) => [
                            r.tier,
                            toPersianDigits(r.count),
                            formatRial(r.totalNet),
                            formatGrowthBadge(r.growthPct),
                            formatRial(r.avgNet),
                            formatRial(r.maxNet),
                            formatRial(r.minNet),
                          ]),
                        },
                      ],
                      fileNameBase: 'تحلیل_رده_های_سازمانی',
                      triggerAutoPrint: false,
                    })
                  }
                  onPdf={() =>
                    setSectionPrintPayload({
                      title: 'ساختار جبران خدمت رده‌های سازمانی',
                      subtitle: `دوره حقوق: ${activePayrollPeriod || 'مبنا'}`,
                      tables: [
                        {
                          heading: 'تحلیل رده‌های شغلی همراه با درصد رشد',
                          columns: ['رده سازمانی', 'تعداد', 'مجموع پرداختی', 'رشد ماهانه', 'میانگین سرانه', 'بیشترین', 'کمترین'],
                          rows: roleTierStats.map((r) => [
                            r.tier,
                            toPersianDigits(r.count),
                            formatRial(r.totalNet),
                            formatGrowthBadge(r.growthPct),
                            formatRial(r.avgNet),
                            formatRial(r.maxNet),
                            formatRial(r.minNet),
                          ]),
                        },
                      ],
                      fileNameBase: 'تحلیل_رده_های_سازمانی',
                      triggerAutoPrint: true,
                    })
                  }
                  onExcel={() =>
                    runCeoSectionExcel(
                      'تحلیل_رده_های_سازمانی',
                      roleTierStats.map((r, i) => ({
                        'ردیف': i + 1,
                        'رده سازمانی': r.tier,
                        'تعداد نفرات': r.count,
                        'مجموع پرداختی': r.totalNet,
                        'مجموع ماه قبل': r.prevTotalNet,
                        'رشد ماهانه (%)': `${r.growthPct.toFixed(1)}%`,
                        'میانگین سرانه': r.avgNet,
                        'بیشترین': r.maxNet,
                        'کمترین': r.minNet,
                      })),
                      'تحلیل_رده_های_سازمانی.xlsx'
                    )
                  }
                />
              </div>
              <div className="h-56 sm:h-64 lg:h-72 w-full min-w-0" dir="ltr">
                {roleTierStats.length > 0 ? (
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={roleTierStats} margin={{ top: 10, right: 16, left: 4, bottom: 16 }}>
                      <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" vertical={false} />
                      <XAxis
                        dataKey="tier"
                        tick={{ fill: '#334155', fontSize: 11, fontFamily: 'Vazirmatn' }}
                        axisLine={{ stroke: '#cbd5e1' }}
                        tickLine={false}
                      />
                      <YAxis
                        tick={{ fill: '#475569', fontSize: 11, fontFamily: 'Vazirmatn' }}
                        axisLine={false}
                        tickLine={false}
                        tickFormatter={(v) => toPersianDigits(v)}
                      />
                      <Tooltip content={<ExecutiveTooltip unit="million" />} />
                      <Legend wrapperStyle={{ fontSize: '11px', fontFamily: 'Vazirmatn' }} />
                      <Bar
                        dataKey="totalMillion"
                        name="مجموع پرداختی رده (م.ر)"
                        fill="#4338ca"
                        radius={[6, 6, 0, 0]}
                        maxBarSize={38}
                        className="cursor-pointer"
                        onClick={(barData: any) => {
                          const tier = barData?.payload?.tier || barData?.tier;
                          if (!tier) return;
                          if (currPayrollRecords.length > 0) {
                            openPayrollDrilldown(
                              `جزئیات پرسنل رده سازمانی: ${tier}`,
                              `دوره: ${getPeriodLabel(activePayrollPeriod || 'مبنا')}`,
                              currPayrollRecords.filter((r) => classifyPayrollRoleTier(r.position, r.jobTitle) === tier),
                              prevPayrollRecords.filter((r) => classifyPayrollRoleTier(r.position, r.jobTitle) === tier)
                            );
                          } else {
                            openPersonnelDrilldown(
                              `پرسنل رده سازمانی: ${tier}`,
                              `محدوده: ${selectedFilterLabel}`,
                              filteredPersonnel.filter((p) => classifyPayrollRoleTier(p.position, '') === tier)
                            );
                          }
                        }}
                      />
                      <Bar
                        dataKey="avgMillion"
                        name="میانگین سرانه رده (م.ر)"
                        fill="#b45309"
                        radius={[6, 6, 0, 0]}
                        maxBarSize={38}
                        className="cursor-pointer"
                        onClick={(barData: any) => {
                          const tier = barData?.payload?.tier || barData?.tier;
                          if (!tier) return;
                          if (currPayrollRecords.length > 0) {
                            openPayrollDrilldown(
                              `جزئیات پرسنل رده سازمانی: ${tier}`,
                              `دوره: ${getPeriodLabel(activePayrollPeriod || 'مبنا')}`,
                              currPayrollRecords.filter((r) => classifyPayrollRoleTier(r.position, r.jobTitle) === tier),
                              prevPayrollRecords.filter((r) => classifyPayrollRoleTier(r.position, r.jobTitle) === tier)
                            );
                          } else {
                            openPersonnelDrilldown(
                              `پرسنل رده سازمانی: ${tier}`,
                              `محدوده: ${selectedFilterLabel}`,
                              filteredPersonnel.filter((p) => classifyPayrollRoleTier(p.position, '') === tier)
                            );
                          }
                        }}
                      />
                    </BarChart>
                  </ResponsiveContainer>
                ) : (
                  <div className="h-full flex items-center justify-center text-xs text-slate-400">
                    داده رده‌های شغلی یافت نشد.
                  </div>
                )}
              </div>
            </div>

            <div className="lg:col-span-5 bg-white p-5 rounded-2xl border border-slate-200 space-y-4">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div>
                  <h3 className="text-sm font-bold text-slate-900 flex items-center gap-2">
                    <Award className="w-4 h-4 text-amber-600" />
                    هرم نیروی انسانی بر اساس گروه شغلی
                  </h3>
                  <p className="text-[11px] text-slate-500 mt-0.5">
                    پراکندگی ترکیب پرسنل در گروه‌های شغلی ثبت‌شده (برای مشاهده افراد روی هر گروه کلیک کنید)
                  </p>
                </div>
                <SectionActionButtons
                  canPrint={canPrint}
                  canExportExcel={canExport}
                  onPrint={() =>
                    setSectionPrintPayload({
                      title: 'گزارش هرم نیروی انسانی بر اساس گروه شغلی',
                      subtitle: `محدوده: ${selectedFilterLabel}`,
                      tables: [
                        {
                          heading: 'توزیع پرسنل و حقوق پایه گروه‌های شغلی',
                          columns: ['گروه شغلی', 'تعداد پرسنل', 'میانگین حقوق پایه', 'مجموع حقوق پایه'],
                          rows: ceoJobGroupStats.map((g) => [
                            g.label,
                            toPersianDigits(g.count),
                            formatRial(g.avgSalary),
                            formatRial(g.totalSalary),
                          ]),
                        },
                      ],
                      fileNameBase: 'گروه_های_شغلی_معدن',
                      triggerAutoPrint: false,
                    })
                  }
                  onPdf={() =>
                    setSectionPrintPayload({
                      title: 'گزارش هرم نیروی انسانی بر اساس گروه شغلی',
                      subtitle: `محدوده: ${selectedFilterLabel}`,
                      tables: [
                        {
                          heading: 'توزیع پرسنل و حقوق پایه گروه‌های شغلی',
                          columns: ['گروه شغلی', 'تعداد پرسنل', 'میانگین حقوق پایه', 'مجموع حقوق پایه'],
                          rows: ceoJobGroupStats.map((g) => [
                            g.label,
                            toPersianDigits(g.count),
                            formatRial(g.avgSalary),
                            formatRial(g.totalSalary),
                          ]),
                        },
                      ],
                      fileNameBase: 'گروه_های_شغلی_معدن',
                      triggerAutoPrint: true,
                    })
                  }
                  onExcel={() =>
                    runCeoSectionExcel(
                      'گروه_های_شغلی',
                      ceoJobGroupStats.map((g, i) => ({
                        'ردیف': i + 1,
                        'گروه شغلی': g.label,
                        'تعداد پرسنل': g.count,
                        'میانگین حقوق پایه': g.avgSalary,
                        'مجموع حقوق پایه': g.totalSalary,
                      })),
                      'گروه_های_شغلی_معدن.xlsx'
                    )
                  }
                />
              </div>
              <div className="h-52 w-full min-w-0" dir="ltr">
                {ceoJobGroupStats.length > 0 ? (
                  <ResponsiveContainer width="100%" height="100%">
                    <PieChart>
                      <Pie
                        data={ceoJobGroupStats}
                        dataKey="count"
                        nameKey="label"
                        cx="50%"
                        cy="50%"
                        innerRadius={45}
                        outerRadius={78}
                        paddingAngle={3}
                        className="cursor-pointer"
                        onClick={(pieData: any) => {
                          const label = pieData?.label || pieData?.name || pieData?.payload?.label;
                          if (!label) return;
                          const matchedPersonnel = filteredPersonnel.filter((p) => {
                            const matched = jobGroups.find((g) => g.id === p.jobGroupId);
                            const jc = classificationByCode.get(String(p.personnelCode || '').trim());
                            const l = matched ? matched.code : jc?.jobGroup || p.jobGroupName || 'سایر';
                            return l === label;
                          });
                          openPersonnelDrilldown(
                            `پرسنل گروه شغلی: ${label}`,
                            `تعداد ${toPersianDigits(matchedPersonnel.length)} نفر`,
                            matchedPersonnel
                          );
                        }}
                      >
                        {ceoJobGroupStats.map((entry, idx) => (
                          <Cell key={idx} fill={entry.color} stroke="#ffffff" strokeWidth={2} />
                        ))}
                      </Pie>
                      <Tooltip content={<ExecutiveTooltip unit="count" />} />
                    </PieChart>
                  </ResponsiveContainer>
                ) : (
                  <div className="h-full flex items-center justify-center text-xs text-slate-400">
                    گروه شغلی ثبت نشده است.
                  </div>
                )}
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5 text-[11px]">
                {ceoJobGroupStats.slice(0, 6).map((g, idx) => (
                  <button
                    key={idx}
                    type="button"
                    onClick={() => {
                      const matchedPersonnel = filteredPersonnel.filter((p) => {
                        const matched = jobGroups.find((jg) => jg.id === p.jobGroupId);
                        const jc = classificationByCode.get(String(p.personnelCode || '').trim());
                        const l = matched ? matched.code : jc?.jobGroup || p.jobGroupName || 'سایر';
                        return l === g.label;
                      });
                      openPersonnelDrilldown(
                        `پرسنل گروه شغلی: ${g.label}`,
                        `تعداد ${toPersianDigits(matchedPersonnel.length)} نفر · میانگین پایه: ${formatRial(g.avgSalary)}`,
                        matchedPersonnel
                      );
                    }}
                    className="flex items-center justify-between gap-2 px-2.5 py-2 bg-slate-50 hover:bg-indigo-50 rounded-lg border border-slate-200/80 transition-colors cursor-pointer text-right"
                  >
                    <span className="flex items-center gap-1.5 text-slate-700 truncate">
                      <span className="w-2.5 h-2.5 rounded-xs shrink-0" style={{ backgroundColor: g.color }} />
                      <span className="truncate font-semibold">{g.label}</span>
                    </span>
                    <span className="font-bold text-slate-900 tabular-nums persian-num shrink-0">{toPersianDigits(g.count)} نفر</span>
                  </button>
                ))}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Tab 3: Mining Production Growth Chart + Volumes Register */}
      {activeSectionTab === 'volumes' && (
        <div className="space-y-5">
          <div className="bg-white p-5 rounded-2xl border border-slate-200 space-y-4">
            <div className="flex flex-wrap items-start justify-between gap-2">
              <div>
                <h3 className="text-sm font-bold text-slate-900 flex items-center gap-2">
                  <Mountain className="w-4 h-4 text-emerald-700" />
                  تحلیل عملیات تولید و حجم استخراج ماه جاری نسبت به ماه قبل
                </h3>
                <p className="text-[11px] text-slate-500 mt-0.5">
                  مقایسه حجم محقق‌شده، ماه قبل و هدف مصوب به تفکیک واحدهای معدن ({getPeriodLabel(latestVolPeriod || '-')})
                </p>
              </div>
              <SectionActionButtons
                canPrint={canPrint}
                canExportExcel={canExport}
                onPrint={() =>
                  setSectionPrintPayload({
                    title: 'گزارش مقایسه تولید، استخراج و تحقق هدف واحدها',
                    subtitle: `دوره: ${getPeriodLabel(latestVolPeriod || '-')} در برابر ${getPeriodLabel(prevVolPeriod || '-')}`,
                    tables: [
                      {
                        heading: 'تغییرات حجم عملیات و درصد رشد واحدها',
                        columns: ['واحد', 'ماه قبل', 'ماه جاری', 'درصد رشد/کاهش', 'هدف مصوب', 'درصد تحقق'],
                        rows: miningOpsSummary.perUnitVolumeRows.map((v) => [
                          v.unitName,
                          toPersianDigits(v.prevVol.toLocaleString('en-US')),
                          toPersianDigits(v.currVol.toLocaleString('en-US')),
                          formatGrowthBadge(v.growthPct),
                          toPersianDigits(v.targetVol.toLocaleString('en-US')),
                          `${toPersianDigits(v.achievementPct.toFixed(1))}٪`,
                        ]),
                      },
                    ],
                    fileNameBase: 'تحلیل_رشد_تولید_معدن',
                    triggerAutoPrint: false,
                  })
                }
                onPdf={() =>
                  setSectionPrintPayload({
                    title: 'گزارش مقایسه تولید، استخراج و تحقق هدف واحدها',
                    subtitle: `دوره: ${getPeriodLabel(latestVolPeriod || '-')} در برابر ${getPeriodLabel(prevVolPeriod || '-')}`,
                    tables: [
                      {
                        heading: 'تغییرات حجم عملیات و درصد رشد واحدها',
                        columns: ['واحد', 'ماه قبل', 'ماه جاری', 'درصد رشد/کاهش', 'هدف مصوب', 'درصد تحقق'],
                        rows: miningOpsSummary.perUnitVolumeRows.map((v) => [
                          v.unitName,
                          toPersianDigits(v.prevVol.toLocaleString('en-US')),
                          toPersianDigits(v.currVol.toLocaleString('en-US')),
                          formatGrowthBadge(v.growthPct),
                          toPersianDigits(v.targetVol.toLocaleString('en-US')),
                          `${toPersianDigits(v.achievementPct.toFixed(1))}٪`,
                        ]),
                      },
                    ],
                    fileNameBase: 'تحلیل_رشد_تولید_معدن',
                    triggerAutoPrint: true,
                  })
                }
                onExcel={() =>
                  runCeoSectionExcel(
                    'رشد_تولید_معدن',
                    miningOpsSummary.perUnitVolumeRows.map((v, i) => ({
                      'ردیف': i + 1,
                      'واحد': v.unitName,
                      'حجم ماه قبل': v.prevVol,
                      'حجم ماه جاری': v.currVol,
                      'درصد رشد/کاهش': `${v.growthPct.toFixed(1)}%`,
                      'هدف مصوب': v.targetVol,
                      'درصد تحقق': `${v.achievementPct.toFixed(1)}%`,
                    })),
                    'تحلیل_رشد_تولید_معدن.xlsx'
                  )
                }
              />
            </div>
            <div className="h-56 sm:h-64 lg:h-72 w-full min-w-0" dir="ltr">
              {miningOpsSummary.perUnitVolumeRows.length > 0 ? (
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={miningOpsSummary.perUnitVolumeRows.slice(0, 8)} margin={{ top: 10, right: 16, left: 4, bottom: 20 }}>
                    <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" vertical={false} />
                    <XAxis
                      dataKey="unitName"
                      tick={{ fill: '#334155', fontSize: 10, fontFamily: 'Vazirmatn' }}
                      axisLine={{ stroke: '#cbd5e1' }}
                      tickLine={false}
                    />
                    <YAxis
                      tick={{ fill: '#475569', fontSize: 11, fontFamily: 'Vazirmatn' }}
                      axisLine={false}
                      tickLine={false}
                      tickFormatter={(v) => toPersianDigits(v)}
                    />
                    <Tooltip content={<ExecutiveTooltip unit="raw" />} />
                    <Legend wrapperStyle={{ fontSize: '11px', fontFamily: 'Vazirmatn' }} />
                    <Bar
                      dataKey="prevVol"
                      name="عملکرد ماه قبل"
                      fill="#94a3b8"
                      radius={[5, 5, 0, 0]}
                      maxBarSize={24}
                      className="cursor-pointer"
                      onClick={(barData: any) => {
                        const uName = barData?.payload?.unitName || barData?.unitName;
                        if (uName) openVolumesAndFleetDrilldown(uName);
                      }}
                    />
                    <Bar
                      dataKey="currVol"
                      name="عملکرد ماه جاری"
                      fill="#0f766e"
                      radius={[5, 5, 0, 0]}
                      maxBarSize={24}
                      className="cursor-pointer"
                      onClick={(barData: any) => {
                        const uName = barData?.payload?.unitName || barData?.unitName;
                        if (uName) openVolumesAndFleetDrilldown(uName);
                      }}
                    />
                    <Bar
                      dataKey="targetVol"
                      name="برنامه هدف"
                      fill="#4338ca"
                      radius={[5, 5, 0, 0]}
                      maxBarSize={24}
                      className="cursor-pointer"
                      onClick={(barData: any) => {
                        const uName = barData?.payload?.unitName || barData?.unitName;
                        if (uName) openVolumesAndFleetDrilldown(uName);
                      }}
                    />
                  </BarChart>
                </ResponsiveContainer>
              ) : (
                <div className="h-full flex items-center justify-center text-xs text-slate-400">
                  آمار حجم تولید از واحد دیسپچینگ ثبت نشده است.
                </div>
              )}
            </div>
          </div>

          <Suspense fallback={<CeoPanelFallback />}>
            <CeoVolumesPanel
              readOnly
              records={miningVolumes}
              unitNames={MINING_UNITS_CATALOG.map((u) => u.unitName)}
              canExportExcel={canExport}
              canPrint={canPrint}
              onOpenPrintModal={setSectionPrintPayload}
            />
          </Suspense>
        </div>
      )}

      {/* Tab 4: Workshop & Fleet Machinery Readiness */}
      {activeSectionTab === 'machinery' && (
        <Suspense fallback={<CeoPanelFallback />}>
          <CeoMachineryPanel
            readOnly
            records={miningMachinery}
            unitNames={MINING_UNITS_CATALOG.map((u) => u.unitName)}
            canExportExcel={canExport}
            canPrint={canPrint}
            onOpenPrintModal={setSectionPrintPayload}
          />
        </Suspense>
      )}

      {/* Tab 5: Separated Units + Aggregated Reports */}
      {activeSectionTab === 'units' && (
        <div className="space-y-5">
          <Suspense fallback={<CeoPanelFallback />}>
            <CeoMiningUnitsPanel
              units={miningUnitsBreakdown}
              payrollPeriodLabel={activePayrollPeriod}
              karanehPeriodLabel={activeKaranehPeriod}
              canPrint={canPrint}
              canExportExcel={canExport}
              onOpenPrintModal={setSectionPrintPayload}
            />
          </Suspense>

          <div className="bg-white rounded-2xl border border-slate-200 p-5 space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pb-3 border-b border-slate-100">
              <div>
                <h3 className="text-sm sm:text-base font-extrabold text-slate-900 flex items-center gap-2">
                  <FileSpreadsheet className="w-5 h-5 text-indigo-600" />
                  تجمیع، پایش و مقایسه گزارش‌های ارسالی واحدهای عملیاتی معدن
                </h3>
                <p className="text-[11px] text-slate-600 mt-0.5">
                  خلاصه و مقایسه لحظه‌ای داده‌های ثبت‌شده توسط سرپرستان واحدهای عملیاتی معدن همراه با درصد رشد/کاهش
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2 shrink-0">
                <span className="text-xs font-bold bg-indigo-50 text-indigo-700 px-3 py-1 rounded-xl border border-indigo-200 tabular-nums persian-num">
                  کل گزارش‌های تجمیع‌شده: {toPersianDigits(unitReports.length)} ردیف
                </span>
                <SectionActionButtons
                  canPrint={canPrint}
                  canExportExcel={canExport}
                  onPrint={() =>
                    setSectionPrintPayload({
                      title: 'گزارش تجمیعی عملکرد واحدهای عملیاتی معدن',
                      subtitle: `محدوده: ${selectedFilterLabel}`,
                      tables: [
                        {
                          heading: 'جدول مقایسه عملکرد و درصد رشد واحدها',
                          columns: ['واحد معدن', 'تعداد گزارش', 'جمع ماه قبل', 'جمع عملکرد', 'رشد / کاهش', 'هدف مصوب', 'تحقق'],
                          rows: unitReportsSummaryByUnit.map((row) => {
                            const gPct = row.prevSum > 0 ? ((row.actualSum - row.prevSum) / row.prevSum) * 100 : 0;
                            const pct = row.targetSum > 0 ? Math.round((row.actualSum / row.targetSum) * 100) : 0;
                            return [
                              row.unitName,
                              toPersianDigits(row.reportsCount),
                              toPersianDigits(Math.round(row.prevSum)),
                              toPersianDigits(Math.round(row.actualSum)),
                              formatGrowthBadge(gPct),
                              toPersianDigits(Math.round(row.targetSum)),
                              `${toPersianDigits(pct)}٪`,
                            ];
                          }),
                        },
                      ],
                      fileNameBase: 'گزارش_تجمیعی_واحدها',
                      triggerAutoPrint: false,
                    })
                  }
                  onPdf={() =>
                    setSectionPrintPayload({
                      title: 'گزارش تجمیعی عملکرد واحدهای عملیاتی معدن',
                      subtitle: `محدوده: ${selectedFilterLabel}`,
                      tables: [
                        {
                          heading: 'جدول مقایسه عملکرد و درصد رشد واحدها',
                          columns: ['واحد معدن', 'تعداد گزارش', 'جمع ماه قبل', 'جمع عملکرد', 'رشد / کاهش', 'هدف مصوب', 'تحقق'],
                          rows: unitReportsSummaryByUnit.map((row) => {
                            const gPct = row.prevSum > 0 ? ((row.actualSum - row.prevSum) / row.prevSum) * 100 : 0;
                            const pct = row.targetSum > 0 ? Math.round((row.actualSum / row.targetSum) * 100) : 0;
                            return [
                              row.unitName,
                              toPersianDigits(row.reportsCount),
                              toPersianDigits(Math.round(row.prevSum)),
                              toPersianDigits(Math.round(row.actualSum)),
                              formatGrowthBadge(gPct),
                              toPersianDigits(Math.round(row.targetSum)),
                              `${toPersianDigits(pct)}٪`,
                            ];
                          }),
                        },
                      ],
                      fileNameBase: 'گزارش_تجمیعی_واحدها',
                      triggerAutoPrint: true,
                    })
                  }
                  onExcel={() =>
                    runCeoSectionExcel(
                      'تجمیع_گزارش_واحدها',
                      unitReportsSummaryByUnit.map((row, i) => {
                        const gPct = row.prevSum > 0 ? ((row.actualSum - row.prevSum) / row.prevSum) * 100 : 0;
                        const pct = row.targetSum > 0 ? Math.round((row.actualSum / row.targetSum) * 100) : 0;
                        return {
                          'ردیف': i + 1,
                          'واحد معدن': row.unitName,
                          'تعداد گزارش': row.reportsCount,
                          'جمع ماه قبل': Math.round(row.prevSum),
                          'جمع عملکرد': Math.round(row.actualSum),
                          'درصد رشد/کاهش': `${gPct.toFixed(1)}%`,
                          'هدف مصوب': Math.round(row.targetSum),
                          'درصد تحقق': `${pct}%`,
                        };
                      }),
                      'گزارش_تجمیعی_عملکرد_واحدها.xlsx'
                    )
                  }
                />
              </div>
            </div>

            {unitReportsSummaryByUnit.length > 0 ? (
              <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
                <div className="lg:col-span-6 h-64 min-w-0" dir="ltr">
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={unitReportsSummaryByUnit} margin={{ top: 10, right: 12, left: 4, bottom: 20 }}>
                      <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" vertical={false} />
                      <XAxis
                        dataKey="unitName"
                        tick={{ fill: '#334155', fontSize: 10, fontFamily: 'Vazirmatn' }}
                        axisLine={{ stroke: '#cbd5e1' }}
                        tickLine={false}
                      />
                      <YAxis
                        tick={{ fill: '#475569', fontSize: 10.5, fontFamily: 'Vazirmatn' }}
                        axisLine={false}
                        tickLine={false}
                        tickFormatter={(v) => toPersianDigits(v)}
                      />
                      <Tooltip
                        formatter={(val: any, name: any) => [toPersianDigits(Math.round(Number(val || 0))), name]}
                        contentStyle={{ direction: 'rtl', fontFamily: 'Vazirmatn', fontSize: '11px', borderRadius: '12px' }}
                      />
                      <Legend wrapperStyle={{ fontSize: '11px', fontFamily: 'Vazirmatn' }} />
                      <Bar dataKey="prevSum" name="جمع ماه قبل" fill="#94a3b8" radius={[5, 5, 0, 0]} maxBarSize={26} />
                      <Bar dataKey="actualSum" name="عملکرد محقق‌شده" fill="#4338ca" radius={[5, 5, 0, 0]} maxBarSize={26} />
                      <Bar dataKey="targetSum" name="هدف مصوب" fill="#10b981" radius={[5, 5, 0, 0]} maxBarSize={26} />
                    </BarChart>
                  </ResponsiveContainer>
                </div>
                <div className="lg:col-span-6 overflow-x-auto border border-slate-200 rounded-xl">
                  <table className="w-full text-right text-xs">
                    <thead>
                      <tr className="bg-slate-50 border-b border-slate-200 font-bold text-slate-700">
                        <th className="p-2.5">واحد معدن</th>
                        <th className="p-2.5 text-center">تعداد گزارش</th>
                        <th className="p-2.5">جمع ماه قبل</th>
                        <th className="p-2.5">جمع عملکرد</th>
                        <th className="p-2.5">تحقق هدف</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 tabular-nums persian-num">
                      {unitReportsSummaryByUnit.map((row) => {
                        const pct = row.targetSum > 0 ? Math.round((row.actualSum / row.targetSum) * 100) : 0;
                        return (
                          <tr
                            key={row.unitName}
                            onClick={() => openUnitDetailDrilldown(row.unitName)}
                            className="hover:bg-indigo-50/70 transition-colors cursor-pointer"
                          >
                            <td className="p-2.5 font-bold text-slate-900 flex items-center justify-between gap-1.5">
                              <span>{row.unitName}</span>
                              <Eye className="w-3.5 h-3.5 text-indigo-500 shrink-0" />
                            </td>
                            <td className="p-2.5 text-center">{toPersianDigits(row.reportsCount)}</td>
                            <td className="p-2.5 text-slate-600">{toPersianDigits(Math.round(row.prevSum))}</td>
                            <td className="p-2.5 font-bold text-indigo-700">{toPersianDigits(Math.round(row.actualSum))}</td>
                            <td className="p-2.5 font-bold text-teal-700">{toPersianDigits(pct)}٪</td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </div>
            ) : (
              <div className="p-6 text-center text-xs text-slate-500 bg-slate-50 rounded-xl">
                هنوز گزارشی از پنل عملیات واحدها ثبت نشده است.
              </div>
            )}
          </div>
        </div>
      )}

      {/* Tab 6: Governance, Risks, Commitments & Mining Job Classifications */}
      {activeSectionTab === 'risks' && (
        <div className="bg-white rounded-2xl border border-slate-200 overflow-hidden">
          <div className="p-4 border-b border-slate-100 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              <ShieldAlert className="w-4 h-4 text-slate-800" />
              <h3 className="text-sm font-bold text-slate-900">کارتابل ریسک، تعهدات، مراکز هزینه و مشاغل معدنی</h3>
            </div>
            <div className="flex flex-wrap items-center gap-2 no-print">
              <div className="flex flex-wrap items-center gap-1 bg-slate-100 p-1 rounded-xl text-xs">
                <button
                  onClick={() => setActiveRegisterTab('alerts')}
                  className={`px-3 py-1.5 rounded-lg font-bold transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                    activeRegisterTab === 'alerts' ? 'bg-white text-slate-900 shadow-2xs' : 'text-slate-600'
                  }`}
                >
                  هشدارها ({toPersianDigits(executiveAlerts.length)})
                </button>
                <button
                  onClick={() => setActiveRegisterTab('commitments')}
                  className={`px-3 py-1.5 rounded-lg font-bold transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                    activeRegisterTab === 'commitments' ? 'bg-white text-slate-900 shadow-2xs' : 'text-slate-600'
                  }`}
                >
                  ریسک تعهدات ({toPersianDigits(commitmentAnalysis.riskRows.length)})
                </button>
                <button
                  onClick={() => setActiveRegisterTab('sites')}
                  className={`px-3 py-1.5 rounded-lg font-bold transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                    activeRegisterTab === 'sites' ? 'bg-white text-slate-900 shadow-2xs' : 'text-slate-600'
                  }`}
                >
                  مراکز هزینه ({toPersianDigits(siteAndDeptCosts.length)})
                </button>
                <button
                  onClick={() => setActiveRegisterTab('mining')}
                  className={`px-3 py-1.5 rounded-lg font-bold transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                    activeRegisterTab === 'mining' ? 'bg-white text-slate-900 shadow-2xs' : 'text-slate-600'
                  }`}
                >
                  طبقه‌بندی مشاغل ({toPersianDigits(filteredClassifications.length)})
                </button>
              </div>

              <SectionActionButtons
                canPrint={canPrint}
                canExportExcel={canExport}
                onPrint={() => {
                  if (activeRegisterTab === 'alerts') {
                    setSectionPrintPayload({
                      title: 'کارتابل هشدارها و ریسک‌های مدیریتی',
                      subtitle: `محدوده: ${selectedFilterLabel}`,
                      tables: [
                        {
                          heading: 'فهرست هشدارها و موارد نیازمند پیگیری',
                          columns: ['سطح', 'حوزه', 'عنوان هشدار', 'جزئیات'],
                          rows: executiveAlerts.map((a) => [
                            a.severity === 'high' ? 'فوری' : a.severity === 'medium' ? 'پیگیری' : 'اطلاعات',
                            a.category,
                            a.title,
                            a.detail,
                          ]),
                        },
                      ],
                      fileNameBase: 'هشدارهای_مدیریتی',
                      triggerAutoPrint: false,
                    });
                  } else if (activeRegisterTab === 'commitments') {
                    setSectionPrintPayload({
                      title: 'گزارش اعتبار و ریسک تعهدات و تضامین پرسنل',
                      subtitle: `محدوده: ${selectedFilterLabel}`,
                      tables: [
                        {
                          heading: 'فهرست تعهدات جاری و درصد مصرف سقف مجاز',
                          columns: ['کد پرسنلی', 'نام و نام خانوادگی', 'نوع تعهد', 'مبلغ جاری', 'سقف مجاز', 'درصد مصرف', 'تحلیل ریسک'],
                          rows: commitmentAnalysis.riskRows.map((c) => [
                            toPersianDigits(c.personnelCode),
                            c.personnelName,
                            c.commitmentType,
                            formatRial(c.amount),
                            formatRial(c.maxAllowed),
                            `${toPersianDigits(c.utilizationPercent.toFixed(1))}٪`,
                            c.riskNote,
                          ]),
                        },
                      ],
                      fileNameBase: 'ریسک_تعهدات_پرسنل',
                      triggerAutoPrint: false,
                    });
                  } else if (activeRegisterTab === 'sites') {
                    setSectionPrintPayload({
                      title: 'گزارش عملکرد مالی مراکز معدنی و واحدها',
                      subtitle: `دوره حقوق: ${activePayrollPeriod || '-'} | کارانه: ${activeKaranehPeriod || '-'}`,
                      tables: [
                        {
                          heading: 'مقایسه مراکز هزینه با درصد رشد ماهانه',
                          columns: ['مرکز / واحد', 'پرسنل', 'فیش', 'خالص حقوق', 'تغییر حقوق', 'اضافه‌کار', 'کارانه دوره', 'تغییر کارانه'],
                          rows: siteAndDeptCosts.map((s) => [
                            s.name,
                            toPersianDigits(s.personnelCount),
                            toPersianDigits(s.payrollRecordsCount),
                            formatRial(s.totalNetPayroll),
                            formatGrowthBadge(s.payrollGrowthPct),
                            formatRial(s.overtimeCost),
                            formatRial(s.totalKaraneh),
                            formatGrowthBadge(s.karanehGrowthPct),
                          ]),
                        },
                      ],
                      fileNameBase: 'عملکرد_مراکز_معدنی',
                      triggerAutoPrint: false,
                    });
                  } else {
                    setSectionPrintPayload({
                      title: 'گزارش طبقه‌بندی مشاغل معدنی پرسنل',
                      subtitle: `محدوده: ${selectedFilterLabel}`,
                      tables: [
                        {
                          heading: 'سوابق طبقه‌بندی مشاغل و ارتقای گروه',
                          columns: ['کد', 'نام و نام خانوادگی', 'محل خدمت', 'شغل / پست', 'گروه', 'سابقه معدنی', 'فاصله گروه بعدی'],
                          rows: filteredClassifications.map((jc) => [
                            toPersianDigits(jc.personnelCode),
                            `${jc.firstName} ${jc.lastName}`.trim(),
                            `${jc.workLocation || '-'} · ${jc.department || '-'}`,
                            `${jc.jobTitle || '-'} / ${jc.position || '-'}`,
                            jc.jobGroup || '-',
                            jc.miningExperience || jc.miningExperienceDays || '-',
                            jc.nextGroupGap || '-',
                          ]),
                        },
                      ],
                      fileNameBase: 'طبقه_بندی_مشاغل_معدنی',
                      triggerAutoPrint: false,
                    });
                  }
                }}
                onPdf={() => {
                  if (activeRegisterTab === 'alerts') {
                    setSectionPrintPayload({
                      title: 'کارتابل هشدارها و ریسک‌های مدیریتی',
                      subtitle: `محدوده: ${selectedFilterLabel}`,
                      tables: [
                        {
                          heading: 'فهرست هشدارها و موارد نیازمند پیگیری',
                          columns: ['سطح', 'حوزه', 'عنوان هشدار', 'جزئیات'],
                          rows: executiveAlerts.map((a) => [
                            a.severity === 'high' ? 'فوری' : a.severity === 'medium' ? 'پیگیری' : 'اطلاعات',
                            a.category,
                            a.title,
                            a.detail,
                          ]),
                        },
                      ],
                      fileNameBase: 'هشدارهای_مدیریتی',
                      triggerAutoPrint: true,
                    });
                  } else if (activeRegisterTab === 'commitments') {
                    setSectionPrintPayload({
                      title: 'گزارش اعتبار و ریسک تعهدات و تضامین پرسنل',
                      subtitle: `محدوده: ${selectedFilterLabel}`,
                      tables: [
                        {
                          heading: 'فهرست تعهدات جاری و درصد مصرف سقف مجاز',
                          columns: ['کد پرسنلی', 'نام و نام خانوادگی', 'نوع تعهد', 'مبلغ جاری', 'سقف مجاز', 'درصد مصرف', 'تحلیل ریسک'],
                          rows: commitmentAnalysis.riskRows.map((c) => [
                            toPersianDigits(c.personnelCode),
                            c.personnelName,
                            c.commitmentType,
                            formatRial(c.amount),
                            formatRial(c.maxAllowed),
                            `${toPersianDigits(c.utilizationPercent.toFixed(1))}٪`,
                            c.riskNote,
                          ]),
                        },
                      ],
                      fileNameBase: 'ریسک_تعهدات_پرسنل',
                      triggerAutoPrint: true,
                    });
                  } else if (activeRegisterTab === 'sites') {
                    setSectionPrintPayload({
                      title: 'گزارش عملکرد مالی مراکز معدنی و واحدها',
                      subtitle: `دوره حقوق: ${activePayrollPeriod || '-'} | کارانه: ${activeKaranehPeriod || '-'}`,
                      tables: [
                        {
                          heading: 'مقایسه مراکز هزینه با درصد رشد ماهانه',
                          columns: ['مرکز / واحد', 'پرسنل', 'فیش', 'خالص حقوق', 'تغییر حقوق', 'اضافه‌کار', 'کارانه دوره', 'تغییر کارانه'],
                          rows: siteAndDeptCosts.map((s) => [
                            s.name,
                            toPersianDigits(s.personnelCount),
                            toPersianDigits(s.payrollRecordsCount),
                            formatRial(s.totalNetPayroll),
                            formatGrowthBadge(s.payrollGrowthPct),
                            formatRial(s.overtimeCost),
                            formatRial(s.totalKaraneh),
                            formatGrowthBadge(s.karanehGrowthPct),
                          ]),
                        },
                      ],
                      fileNameBase: 'عملکرد_مراکز_معدنی',
                      triggerAutoPrint: true,
                    });
                  } else {
                    setSectionPrintPayload({
                      title: 'گزارش طبقه‌بندی مشاغل معدنی پرسنل',
                      subtitle: `محدوده: ${selectedFilterLabel}`,
                      tables: [
                        {
                          heading: 'سوابق طبقه‌بندی مشاغل و ارتقای گروه',
                          columns: ['کد', 'نام و نام خانوادگی', 'محل خدمت', 'شغل / پست', 'گروه', 'سابقه معدنی', 'فاصله گروه بعدی'],
                          rows: filteredClassifications.map((jc) => [
                            toPersianDigits(jc.personnelCode),
                            `${jc.firstName} ${jc.lastName}`.trim(),
                            `${jc.workLocation || '-'} · ${jc.department || '-'}`,
                            `${jc.jobTitle || '-'} / ${jc.position || '-'}`,
                            jc.jobGroup || '-',
                            jc.miningExperience || jc.miningExperienceDays || '-',
                            jc.nextGroupGap || '-',
                          ]),
                        },
                      ],
                      fileNameBase: 'طبقه_بندی_مشاغل_معدنی',
                      triggerAutoPrint: true,
                    });
                  }
                }}
                onExcel={() => {
                  if (activeRegisterTab === 'alerts') {
                    runCeoSectionExcel(
                      'هشدارهای_مدیریتی',
                      executiveAlerts.map((a, i) => ({
                        'ردیف': i + 1,
                        'اولویت': a.severity === 'high' ? 'فوری' : a.severity === 'medium' ? 'پیگیری' : 'اطلاعات',
                        'حوزه': a.category,
                        'عنوان': a.title,
                        'جزئیات': a.detail,
                      })),
                      'کارتابل_هشدارهای_مدیریتی.xlsx'
                    );
                  } else if (activeRegisterTab === 'commitments') {
                    runCeoSectionExcel(
                      'ریسک_تعهدات',
                      commitmentAnalysis.riskRows.map((c, i) => ({
                        'ردیف': i + 1,
                        'کد پرسنلی': c.personnelCode,
                        'نام و نام خانوادگی': c.personnelName,
                        'نوع تعهد': c.commitmentType,
                        'مبلغ جاری': c.amount,
                        'سقف مجاز': c.maxAllowed,
                        'درصد مصرف (%)': `${c.utilizationPercent.toFixed(1)}%`,
                        'تحلیل ریسک': c.riskNote,
                      })),
                      'ریسک_تعهدات_پرسنل.xlsx'
                    );
                  } else if (activeRegisterTab === 'sites') {
                    runCeoSectionExcel(
                      'عملکرد_مراکز_معدنی',
                      siteAndDeptCosts.map((s, i) => ({
                        'ردیف': i + 1,
                        'مرکز / واحد': s.name,
                        'پرسنل': s.personnelCount,
                        'تعداد فیش': s.payrollRecordsCount,
                        'خالص حقوق': s.totalNetPayroll,
                        'رشد حقوق (%)': `${s.payrollGrowthPct.toFixed(1)}%`,
                        'اضافه‌کار': s.overtimeCost,
                        'مالیات': s.totalTax,
                        'کارانه دوره': s.totalKaraneh,
                        'رشد کارانه (%)': `${s.karanehGrowthPct.toFixed(1)}%`,
                      })),
                      'عملکرد_مراکز_معدنی.xlsx'
                    );
                  } else {
                    runCeoSectionExcel(
                      'طبقه_بندی_مشاغل',
                      filteredClassifications.map((jc, i) => ({
                        'ردیف': i + 1,
                        'کد پرسنلی': jc.personnelCode,
                        'نام و نام خانوادگی': `${jc.firstName} ${jc.lastName}`.trim(),
                        'محل خدمت': jc.workLocation,
                        'واحد': jc.department,
                        'شغل': jc.jobTitle,
                        'پست': jc.position,
                        'گروه شغلی': jc.jobGroup,
                        'سابقه معدنی': jc.miningExperience || jc.miningExperienceDays,
                        'فاصله گروه بعدی': jc.nextGroupGap,
                      })),
                      'طبقه_بندی_مشاغل_معدنی.xlsx'
                    );
                  }
                }}
              />
            </div>
          </div>

          {activeRegisterTab === 'alerts' && (
            <div className="p-4 space-y-3">
              {executiveAlerts.length === 0 ? (
                <div className="p-6 text-center text-xs text-emerald-700 bg-emerald-50 rounded-xl border border-emerald-200 flex items-center justify-center gap-2 font-bold">
                  <CheckCircle2 className="w-4 h-4" />
                  <span>در محدوده انتخاب‌شده هیچ هشدار بحرانی یا انحراف پرریسک شناسایی نشد.</span>
                </div>
              ) : (
                <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                  {executiveAlerts.map((al, i) => (
                    <button
                      key={i}
                      type="button"
                      onClick={() => {
                        if (al.category === 'ریسک مالی تعهدات') {
                          openCommitmentsDrilldown(
                            'تعهدات در آستانه یا بالاتر از سقف مجاز',
                            commitmentAnalysis.riskRows.filter((r) => r.utilizationPercent >= 85)
                          );
                        } else if (al.category === 'انطباق پرونده پرسنلی') {
                          openPersonnelDrilldown(
                            'پرونده‌های پرسنلی نیازمند تکمیل مدارک هویتی',
                            'فاقد تصویر کارت ملی یا شناسنامه اسکن‌شده',
                            filteredPersonnel.filter(
                              (p) =>
                                !p.documents?.nationalCardImage &&
                                !(p.documents?.shenasnamehPages && p.documents.shenasnamehPages.length > 0)
                            )
                          );
                        } else if (al.category === 'طبقه‌بندی مشاغل معدنی') {
                          const nearList = filteredClassifications.filter((jc) => {
                            const gap = (jc.nextGroupGap || '').trim();
                            if (!gap) return false;
                            const num = parseFirstNumber(gap);
                            return gap.includes('آماده') || gap.includes('ماه') || (num > 0 && num <= 1);
                          });
                          setDrilldownPayload({
                            title: 'پرسنل در آستانه ارتقای گروه شغلی',
                            subtitle: `تعداد ${toPersianDigits(nearList.length)} نفر`,
                            columns: [
                              { key: 'code', label: 'کد پرسنلی', isNumeric: true },
                              { key: 'name', label: 'نام و نام خانوادگی', highlight: true },
                              { key: 'dept', label: 'محل خدمت / واحد' },
                              { key: 'jobGroup', label: 'گروه فعلی' },
                              { key: 'exp', label: 'سابقه معدنی' },
                              { key: 'gap', label: 'فاصله گروه بعدی', highlight: true },
                            ],
                            rows: nearList.map((jc) => ({
                              code: toPersianDigits(jc.personnelCode),
                              name: `${jc.firstName} ${jc.lastName}`.trim(),
                              dept: `${jc.workLocation || '—'} · ${jc.department || '—'}`,
                              jobGroup: jc.jobGroup || '—',
                              exp: jc.miningExperience || jc.miningExperienceDays || '—',
                              gap: jc.nextGroupGap || '—',
                            })),
                            excelSheetName: 'ارتقای_گروه',
                            excelFileName: 'افراد_در_آستانه_ارتقا.xlsx',
                          });
                        } else if (al.category === 'هزینه اضافه‌کاری') {
                          openPayrollDrilldown(
                            'فیش‌های با بیشترین هزینه اضافه‌کاری',
                            `دوره ${getPeriodLabel(activePayrollPeriod || 'مبنا')}`,
                            [...currPayrollRecords]
                              .filter((r) => Number(r.overtimeAmount || 0) > 0)
                              .sort((a, b) => Number(b.overtimeAmount || 0) - Number(a.overtimeAmount || 0)),
                            prevPayrollRecords
                          );
                        } else if (al.category === 'نوسان حقوق بالای ۲۵٪') {
                          const prevMap = new Map(prevPayrollRecords.map((r) => [String(r.personnelCode).trim(), r]));
                          const jumps = currPayrollRecords.filter((r) => {
                            const prev = prevMap.get(String(r.personnelCode).trim());
                            if (!prev || prev.netPayable <= 0) return false;
                            return Math.abs((r.netPayable - prev.netPayable) / prev.netPayable) >= 0.25;
                          });
                          openPayrollDrilldown(
                            'فیش‌های دارای نوسان حقوق بیش از ۲۵٪',
                            `مقایسه ${getPeriodLabel(activePayrollPeriod || '-')} با ${getPeriodLabel(prevPayrollPeriod || '-')}`,
                            jumps,
                            prevPayrollRecords
                          );
                        }
                      }}
                      className={`p-4 rounded-xl border space-y-1 text-xs text-right cursor-pointer transition-colors hover:border-indigo-400 w-full ${
                        al.severity === 'high'
                          ? 'bg-rose-50/70 border-rose-200'
                          : al.severity === 'medium'
                          ? 'bg-amber-50/70 border-amber-200'
                          : 'bg-slate-50 border-slate-200'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span
                          className={`font-bold flex items-center gap-1.5 ${
                            al.severity === 'high'
                              ? 'text-rose-800'
                              : al.severity === 'medium'
                              ? 'text-amber-800'
                              : 'text-slate-800'
                          }`}
                        >
                          <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                          <span>{al.category}</span>
                        </span>
                        <span className="text-[10px] font-bold text-slate-500 flex items-center gap-1">
                          <span>{al.severity === 'high' ? 'اولویت فوری' : al.severity === 'medium' ? 'نیازمند پیگیری' : 'اطلاعات راهبردی'}</span>
                          <Eye className="w-3 h-3 text-indigo-600" />
                        </span>
                      </div>
                      <div className="font-bold text-slate-900">{al.title}</div>
                      <div className="text-[11px] text-slate-600">{al.detail}</div>
                    </button>
                  ))}
                </div>
              )}
            </div>
          )}

          {activeRegisterTab === 'commitments' && (
            <div className="overflow-x-auto">
              {commitmentAnalysis.riskRows.length === 0 ? (
                <div className="p-6 text-center text-xs text-slate-500">
                  در محدوده انتخاب‌شده سند تعهد یا تضمین جاری ثبت نشده است.
                </div>
              ) : (
                <table className="w-full text-right text-xs min-w-[680px]">
                  <thead>
                    <tr className="bg-slate-50 border-b border-slate-200 text-slate-700 font-bold">
                      <th className="py-2.5 px-3">کد پرسنلی</th>
                      <th className="py-2.5 px-3">نام و نام خانوادگی</th>
                      <th className="py-2.5 px-3">نوع تعهد</th>
                      <th className="py-2.5 px-3">مبلغ تعهد جاری</th>
                      <th className="py-2.5 px-3">سقف مجاز</th>
                      <th className="py-2.5 px-3">نرخ مصرف</th>
                      <th className="py-2.5 px-3">وضعیت ریسک</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 tabular-nums persian-num">
                    {commitmentAnalysis.riskRows.slice(0, 35).map((c, i) => (
                      <tr
                        key={i}
                        onClick={() => openCommitmentsDrilldown(`سوابق تعهدات: ${c.personnelName}`, commitmentAnalysis.riskRows.filter((x) => x.personnelCode === c.personnelCode))}
                        className="hover:bg-indigo-50/70 transition-colors cursor-pointer"
                      >
                        <td className="py-2.5 px-3 font-bold">{toPersianDigits(c.personnelCode)}</td>
                        <td className="py-2.5 px-3 font-bold text-slate-900">{c.personnelName}</td>
                        <td className="py-2.5 px-3 text-slate-600">{c.commitmentType}</td>
                        <td className="py-2.5 px-3 font-bold text-slate-900">{formatRial(c.amount)}</td>
                        <td className="py-2.5 px-3 text-slate-600">{formatRial(c.maxAllowed)}</td>
                        <td className="py-2.5 px-3 font-bold text-indigo-700">{toPersianDigits(c.utilizationPercent.toFixed(1))}٪</td>
                        <td className="py-2.5 px-3">
                          <span
                            className={`font-bold text-[11px] ${
                              c.utilizationPercent >= 80 ? 'text-rose-700' : c.utilizationPercent >= 55 ? 'text-amber-700' : 'text-emerald-700'
                            }`}
                          >
                            {c.riskNote}
                          </span>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </div>
          )}

          {activeRegisterTab === 'sites' && (
            <div className="overflow-x-auto">
              <table className="w-full text-right text-xs min-w-[740px]">
                <thead>
                  <tr className="bg-slate-50 border-b border-slate-200 text-slate-700 font-bold">
                    <th className="py-2.5 px-3">مرکز / محل خدمت / واحد</th>
                    <th className="py-2.5 px-3 text-center">پرسنل</th>
                    <th className="py-2.5 px-3 text-center">فیش حقوقی</th>
                    <th className="py-2.5 px-3">خالص پرداختی حقوق</th>
                    <th className="py-2.5 px-3">تغییر حقوق</th>
                    <th className="py-2.5 px-3">اضافه‌کار</th>
                    <th className="py-2.5 px-3">کارانه دوره</th>
                    <th className="py-2.5 px-3">تغییر کارانه</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 tabular-nums persian-num">
                  {siteAndDeptCosts.map((s, i) => (
                    <tr
                      key={i}
                      onClick={() => openUnitDetailDrilldown(s.name)}
                      className="hover:bg-indigo-50/70 transition-colors cursor-pointer"
                    >
                      <td className="py-2.5 px-3 font-bold text-slate-900 flex items-center gap-1.5">
                        <span>{s.name}</span>
                        <Eye className="w-3.5 h-3.5 text-indigo-500 shrink-0" />
                      </td>
                      <td className="py-2.5 px-3 text-center">{toPersianDigits(s.personnelCount)}</td>
                      <td className="py-2.5 px-3 text-center">{toPersianDigits(s.payrollRecordsCount)}</td>
                      <td className="py-2.5 px-3 font-bold text-slate-900">{formatRial(s.totalNetPayroll)}</td>
                      <td className="py-2.5 px-3">
                        <span className={`font-bold text-[11px] ${s.payrollGrowthPct >= 0 ? 'text-amber-700' : 'text-emerald-700'}`}>
                          {formatGrowthBadge(s.payrollGrowthPct)}
                        </span>
                      </td>
                      <td className="py-2.5 px-3 text-amber-700 font-semibold">{formatRial(s.overtimeCost)}</td>
                      <td className="py-2.5 px-3 font-bold text-teal-700">{formatRial(s.totalKaraneh)}</td>
                      <td className="py-2.5 px-3">
                        <span className={`font-bold text-[11px] ${s.karanehGrowthPct >= 0 ? 'text-emerald-700' : 'text-rose-700'}`}>
                          {formatGrowthBadge(s.karanehGrowthPct)}
                        </span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          {activeRegisterTab === 'mining' && (
            <div className="overflow-x-auto">
              {filteredClassifications.length === 0 ? (
                <div className="p-6 text-center text-xs text-slate-500">
                  هنوز اطلاعات ۱۸ ستونی طبقه‌بندی مشاغل معدنی ثبت یا آپلود نشده است.
                </div>
              ) : (
                <table className="w-full text-right text-xs min-w-[740px]">
                  <thead>
                    <tr className="bg-slate-50 border-b border-slate-200 text-slate-700 font-bold">
                      <th className="py-2.5 px-3">کد</th>
                      <th className="py-2.5 px-3">نام و نام خانوادگی</th>
                      <th className="py-2.5 px-3">محل خدمت / واحد</th>
                      <th className="py-2.5 px-3">شغل / پست</th>
                      <th className="py-2.5 px-3">گروه شغلی</th>
                      <th className="py-2.5 px-3">سابقه معدنی</th>
                      <th className="py-2.5 px-3">فاصله از ۱۴۰۵</th>
                      <th className="py-2.5 px-3">فاصله گروه بعدی</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 tabular-nums persian-num">
                    {filteredClassifications.slice(0, 25).map((jc, i) => (
                      <tr
                        key={jc.id || i}
                        onClick={() =>
                          setDrilldownPayload({
                            title: `پرونده طبقه‌بندی شغلی: ${jc.firstName} ${jc.lastName}`.trim(),
                            subtitle: `کد پرسنلی: ${toPersianDigits(jc.personnelCode)} | گروه شغلی: ${jc.jobGroup || '—'}`,
                            columns: [
                              { key: 'field', label: 'مشخصه', highlight: true },
                              { key: 'val', label: 'مقدار ثبت‌شده' },
                            ],
                            rows: [
                              { field: 'نام و نام خانوادگی', val: `${jc.firstName} ${jc.lastName}`.trim() },
                              { field: 'کد ملی', val: toPersianDigits(jc.nationalId || '—') },
                              { field: 'محل خدمت', val: jc.workLocation || '—' },
                              { field: 'واحد اداری / عملیاتی', val: jc.department || '—' },
                              { field: 'عنوان شغل و پست', val: `${jc.jobTitle || '—'} / ${jc.position || '—'}` },
                              { field: 'گروه شغلی فعلی', val: jc.jobGroup || '—' },
                              { field: 'سابقه بیمه‌ای معدن', val: jc.miningExperience || jc.miningExperienceDays || '—' },
                              { field: 'سابقه غیرمعدنی', val: jc.nonMiningExperience || '—' },
                              { field: 'فاصله گروه تا سال ۱۴۰۵', val: jc.groupGapFrom1405 || '—' },
                              { field: 'فاصله تا ارتقای گروه بعدی', val: jc.nextGroupGap || '—' },
                            ],
                            searchable: false,
                            excelSheetName: 'طبقه_بندی_فرد',
                            excelFileName: `طبقه_بندی_${jc.personnelCode}.xlsx`,
                          })
                        }
                        className="hover:bg-indigo-50/70 transition-colors cursor-pointer"
                      >
                        <td className="py-2.5 px-3 font-bold">{toPersianDigits(jc.personnelCode)}</td>
                        <td className="py-2.5 px-3 font-bold text-slate-900">
                          {`${jc.firstName} ${jc.lastName}`.trim()}
                        </td>
                        <td className="py-2.5 px-3 text-slate-600">
                          {jc.workLocation || '—'} · {jc.department || '—'}
                        </td>
                        <td className="py-2.5 px-3 text-slate-700">
                          {jc.jobTitle || '—'} / {jc.position || '—'}
                        </td>
                        <td className="py-2.5 px-3 font-bold text-indigo-700">{jc.jobGroup || '—'}</td>
                        <td className="py-2.5 px-3">
                          {jc.miningExperience || jc.miningExperienceDays || '—'}
                        </td>
                        <td className="py-2.5 px-3 text-slate-600">{jc.groupGapFrom1405 || '—'}</td>
                        <td className="py-2.5 px-3 font-semibold text-amber-700">
                          {jc.nextGroupGap || '—'}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </div>
          )}
        </div>
      )}
      </div>

      {/* Interactive Drill-Down Details Modal */}
      <DetailDrilldownModal
        payload={drilldownPayload}
        onClose={() => setDrilldownPayload(null)}
        canExportExcel={canExport}
      />

      {/* Section-Specific Print & PDF Modal */}
      <CeoPrintModal
        payload={sectionPrintPayload}
        ceoBadgeText={ceoBadgeLabel}
        companyName="شرکت نگین پرتو نصر"
        onClose={() => setSectionPrintPayload(null)}
      />

      {/* A4 Official Full Print Preview Modal (Interactive, hidden during actual print) */}
      {showPrintPreview && (
        <div className="fixed inset-0 z-50 bg-slate-900/70 backdrop-blur-xs flex items-center justify-center p-3 sm:p-6 no-print">
          <div className="bg-white rounded-3xl shadow-2xl border border-slate-200 max-w-4xl w-full max-h-[92vh] flex flex-col overflow-hidden">
            <div className="p-4 sm:p-5 bg-slate-900 text-white flex flex-wrap items-center justify-between gap-3 shrink-0">
              <div>
                <h3 className="text-sm sm:text-base font-bold">
                  پیش‌نمایش چاپ رسمی گزارش مدیر عامل (قطع A4)
                </h3>
                <p className="text-[11px] text-slate-300 mt-0.5">{ceoBadgeLabel} · شرکت نگین پرتو نصر</p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  onClick={handleTriggerBrowserPrint}
                  className="flex items-center gap-1.5 px-4 py-2 bg-amber-400 hover:bg-amber-300 text-slate-950 rounded-xl text-xs font-extrabold cursor-pointer"
                >
                  <Printer className="w-4 h-4" />
                  <span>چاپ مستقیم / ذخیره PDF (A4)</span>
                </button>
                <button
                  onClick={handleDownloadExecutiveHtml}
                  className="flex items-center gap-1.5 px-3.5 py-2 bg-slate-700 hover:bg-slate-600 text-white rounded-xl text-xs font-bold cursor-pointer"
                >
                  <Download className="w-4 h-4" />
                  <span>دانلود نسخه HTML</span>
                </button>
                <button
                  onClick={() => setShowPrintPreview(false)}
                  className="p-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-300 cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>

            <div className="p-5 sm:p-7 overflow-y-auto flex-1 bg-slate-100">
              <div className="bg-white p-6 rounded-2xl border border-slate-200 shadow-sm max-w-[210mm] mx-auto">
                {renderOfficialA4PrintContent()}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Official In-DOM A4 Print Sheet (Only when no single-section print modal is open) */}
      {!sectionPrintPayload && (
        <div className="hidden print:block print-sheet bg-white text-slate-900 p-2">
          {renderOfficialA4PrintContent()}
        </div>
      )}
    </>
  );
});
