import React, { useMemo, useState, useEffect } from 'react';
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
  Users,
  Award,
  FileCheck,
  FileSpreadsheet,
  Printer,
  Filter,
  RotateCcw,
  BarChart3,
  PieChart as PieChartIcon,
  Layers,
  ShieldCheck,
  Download,
  Wallet,
  TrendingUp,
  TrendingDown,
  Building2,
  UserCog,
  Calendar,
} from 'lucide-react';
import {
  Personnel,
  JobGroup,
  JobClassificationRecord,
  PersonnelCommitment,
  KaranehRecord,
  PayrollRecord,
  GranularDashboardReportPermissions,
} from '../types';
import { formatRial, formatPercent, toPersianDigits, getPeriodLabel } from '../utils/persian';
import { classifyPayrollRoleTier, ROLE_TIER_ORDER } from '../utils/payrollAnalytics';
import { exportSmartPersonnelReportToExcel } from '../utils/excel';

interface SmartPersonnelDashboardProps {
  personnel: Personnel[];
  jobGroups: JobGroup[];
  jobClassifications: JobClassificationRecord[];
  commitments: PersonnelCommitment[];
  karanehList?: KaranehRecord[];
  payrollList?: PayrollRecord[];
  granularPermissions?: GranularDashboardReportPermissions;
  isSuperAdmin?: boolean;
}

const CHART_PALETTE = [
  '#4338ca', // indigo-700
  '#0d9488', // teal-600
  '#d97706', // amber-600
  '#7c3aed', // violet-600
  '#0284c7', // sky-600
  '#be123c', // rose-700
  '#059669', // emerald-600
  '#64748b', // slate-500
];

const COMMITMENT_STATUS_COLORS: Record<string, string> = {
  'جاری و معتبر': '#059669',
  'پایان یافته': '#64748b',
  'عودت داده شده': '#0284c7',
  'به اجرا گذاشته شده': '#be123c',
};

const sortPeriodsAsc = (periods: string[]) =>
  [...periods].sort((a, b) => a.localeCompare(b, 'en', { numeric: true }));

const sortPeriodsDesc = (periods: string[]) =>
  [...periods].sort((a, b) => b.localeCompare(a, 'en', { numeric: true }));

const calcGrowthPct = (curr: number, prev: number): number => {
  if (prev > 0) return Number((((curr - prev) / prev) * 100).toFixed(1));
  if (curr > 0 && prev === 0) return 100;
  return 0;
};

const toMillion = (val: number) => Number((val / 1_000_000).toFixed(2));

const formatDeltaBadge = (pct: number, hasPrev: boolean) => {
  if (!hasPrev) return 'دوره اول';
  if (Math.abs(pct) < 0.05) return '۰٪ بدون تغییر';
  const sign = pct > 0 ? '+' : '-';
  return `${sign}${toPersianDigits(Math.abs(pct).toFixed(1))}٪`;
};

const GrowthBadgeText: React.FC<{ pct: number; hasPrev?: boolean }> = ({ pct, hasPrev = true }) => {
  if (!hasPrev) {
    return <span className="text-[11px] font-semibold text-slate-500">دوره پایه</span>;
  }
  if (Math.abs(pct) < 0.05) {
    return <span className="text-[11px] font-semibold text-slate-500 tabular-nums persian-num">۰٪ بدون تغییر</span>;
  }
  const isPos = pct > 0;
  return (
    <span
      className={`inline-flex items-center gap-0.5 text-[11px] font-bold tabular-nums persian-num ${
        isPos ? 'text-emerald-700' : 'text-rose-700'
      }`}
    >
      {isPos ? <TrendingUp className="w-3 h-3 shrink-0" /> : <TrendingDown className="w-3 h-3 shrink-0" />}
      <span>{formatDeltaBadge(pct, true)}</span>
    </span>
  );
};

interface CompensationGroupRow {
  key: string;
  payrollCount: number;
  currNet: number;
  prevNet: number;
  netDiff: number;
  netGrowthPct: number;
  avgNet: number;
  prevAvgNet: number;
  avgNetGrowthPct: number;
  currBenefits: number;
  prevBenefits: number;
  benefitsDiff: number;
  benefitsGrowthPct: number;
  avgBenefits: number;
  prevAvgBenefits: number;
  avgBenefitsGrowthPct: number;
  karanehCount: number;
  currKaraneh: number;
  prevKaraneh: number;
  karanehDiff: number;
  karanehGrowthPct: number;
  avgKaraneh: number;
  prevAvgKaraneh: number;
  avgKaranehGrowthPct: number;
  currCombined: number;
  prevCombined: number;
  combinedGrowthPct: number;
  avgCombined: number;
  // Million-rial chart helpers
  currNetM: number;
  currBenefitsM: number;
  currKaranehM: number;
  avgNetM: number;
  avgBenefitsM: number;
  avgKaranehM: number;
}

function buildCompensationGroupRows<PItem extends PayrollRecord, KItem extends KaranehRecord>(
  currPayroll: PItem[],
  prevPayroll: PItem[],
  currKaraneh: KItem[],
  prevKaraneh: KItem[],
  getPayrollKey: (r: PItem) => string,
  getKaranehKey: (k: KItem) => string,
  preferredOrder?: string[]
): CompensationGroupRow[] {
  const buckets = new Map<
    string,
    {
      payrollCount: number;
      prevPayrollCount: number;
      currNet: number;
      prevNet: number;
      currBenefits: number;
      prevBenefits: number;
      karanehCount: number;
      prevKaranehCount: number;
      currKaraneh: number;
      prevKaraneh: number;
    }
  >();

  const ensure = (rawKey: string) => {
    const k = (rawKey || '').trim() || 'تعیین نشده';
    if (!buckets.has(k)) {
      buckets.set(k, {
        payrollCount: 0,
        prevPayrollCount: 0,
        currNet: 0,
        prevNet: 0,
        currBenefits: 0,
        prevBenefits: 0,
        karanehCount: 0,
        prevKaranehCount: 0,
        currKaraneh: 0,
        prevKaraneh: 0,
      });
    }
    return buckets.get(k)!;
  };

  currPayroll.forEach((r) => {
    const b = ensure(getPayrollKey(r));
    b.payrollCount += 1;
    b.currNet += Number(r.netPayable || 0);
    b.currBenefits += Number(r.totalBenefits || 0);
  });

  prevPayroll.forEach((r) => {
    const b = ensure(getPayrollKey(r));
    b.prevPayrollCount += 1;
    b.prevNet += Number(r.netPayable || 0);
    b.prevBenefits += Number(r.totalBenefits || 0);
  });

  currKaraneh.forEach((k) => {
    const b = ensure(getKaranehKey(k));
    b.karanehCount += 1;
    b.currKaraneh += Number(k.finalKaraneh || 0);
  });

  prevKaraneh.forEach((k) => {
    const b = ensure(getKaranehKey(k));
    b.prevKaranehCount += 1;
    b.prevKaraneh += Number(k.finalKaraneh || 0);
  });

  const rows: CompensationGroupRow[] = Array.from(buckets.entries())
    .filter(([, b]) => b.payrollCount > 0 || b.karanehCount > 0 || b.prevPayrollCount > 0 || b.prevKaranehCount > 0)
    .map(([key, b]) => {
      const avgNet = b.payrollCount > 0 ? Math.round(b.currNet / b.payrollCount) : 0;
      const prevAvgNet = b.prevPayrollCount > 0 ? Math.round(b.prevNet / b.prevPayrollCount) : 0;
      const avgBenefits = b.payrollCount > 0 ? Math.round(b.currBenefits / b.payrollCount) : 0;
      const prevAvgBenefits = b.prevPayrollCount > 0 ? Math.round(b.prevBenefits / b.prevPayrollCount) : 0;
      const avgKaraneh = b.karanehCount > 0 ? Math.round(b.currKaraneh / b.karanehCount) : 0;
      const prevAvgKaraneh = b.prevKaranehCount > 0 ? Math.round(b.prevKaraneh / b.prevKaranehCount) : 0;
      const currCombined = b.currNet + b.currKaraneh;
      const prevCombined = b.prevNet + b.prevKaraneh;
      const maxHeadcount = Math.max(b.payrollCount, b.karanehCount);

      return {
        key,
        payrollCount: b.payrollCount,
        currNet: b.currNet,
        prevNet: b.prevNet,
        netDiff: b.currNet - b.prevNet,
        netGrowthPct: calcGrowthPct(b.currNet, b.prevNet),
        avgNet,
        prevAvgNet,
        avgNetGrowthPct: calcGrowthPct(avgNet, prevAvgNet),
        currBenefits: b.currBenefits,
        prevBenefits: b.prevBenefits,
        benefitsDiff: b.currBenefits - b.prevBenefits,
        benefitsGrowthPct: calcGrowthPct(b.currBenefits, b.prevBenefits),
        avgBenefits,
        prevAvgBenefits,
        avgBenefitsGrowthPct: calcGrowthPct(avgBenefits, prevAvgBenefits),
        karanehCount: b.karanehCount,
        currKaraneh: b.currKaraneh,
        prevKaraneh: b.prevKaraneh,
        karanehDiff: b.currKaraneh - b.prevKaraneh,
        karanehGrowthPct: calcGrowthPct(b.currKaraneh, b.prevKaraneh),
        avgKaraneh,
        prevAvgKaraneh,
        avgKaranehGrowthPct: calcGrowthPct(avgKaraneh, prevAvgKaraneh),
        currCombined,
        prevCombined,
        combinedGrowthPct: calcGrowthPct(currCombined, prevCombined),
        avgCombined: maxHeadcount > 0 ? Math.round(currCombined / maxHeadcount) : 0,
        currNetM: toMillion(b.currNet),
        currBenefitsM: toMillion(b.currBenefits),
        currKaranehM: toMillion(b.currKaraneh),
        avgNetM: toMillion(avgNet),
        avgBenefitsM: toMillion(avgBenefits),
        avgKaranehM: toMillion(avgKaraneh),
      };
    });

  if (preferredOrder && preferredOrder.length > 0) {
    return rows.sort((a, b) => {
      const ia = preferredOrder.indexOf(a.key);
      const ib = preferredOrder.indexOf(b.key);
      if (ia !== -1 && ib !== -1) return ia - ib;
      if (ia !== -1) return -1;
      if (ib !== -1) return 1;
      return b.currCombined - a.currCombined;
    });
  }

  return rows.sort((a, b) => b.currCombined - a.currCombined || b.currBenefits - a.currBenefits);
}

const CustomPersianTooltip: React.FC<any> = ({ active, payload, label, mode }) => {
  if (!active || !payload || payload.length === 0) return null;
  return (
    <div
      dir="rtl"
      className="bg-white/95 backdrop-blur-xs border border-slate-200 rounded-xl shadow-lg p-3 text-xs text-slate-800 space-y-1.5 min-w-[185px]"
    >
      {label && <div className="font-bold text-slate-900 border-b border-slate-100 pb-1">{label}</div>}
      {payload.map((entry: any, idx: number) => {
        const val = Number(entry.value || 0);
        const formatted =
          mode === 'currency'
            ? formatRial(val)
            : mode === 'million'
            ? `${formatRial(val * 1_000_000)}`
            : mode === 'percent'
            ? `${val > 0 ? '+' : ''}${toPersianDigits(val.toFixed(1))}٪`
            : `${toPersianDigits(val)} ${entry.name?.includes('مبلغ') ? 'میلیون ریال' : 'فقره / نفر'}`;
        return (
          <div key={idx} className="flex items-center justify-between gap-4">
            <span className="flex items-center gap-1.5 text-slate-600">
              <span
                className="w-2.5 h-2.5 rounded-xs shrink-0"
                style={{ backgroundColor: entry.color || entry.payload?.fill || '#4338ca' }}
              />
              <span>{entry.name}</span>
            </span>
            <span className="font-bold text-slate-900 tabular-nums persian-num">{formatted}</span>
          </div>
        );
      })}
    </div>
  );
};

export const SmartPersonnelDashboard: React.FC<SmartPersonnelDashboardProps> = ({
  personnel,
  jobGroups,
  jobClassifications,
  commitments,
  karanehList = [],
  payrollList = [],
  granularPermissions,
  isSuperAdmin = false,
}) => {
  const canExport = isSuperAdmin || Boolean(granularPermissions?.exportExcel);
  const canPrint = isSuperAdmin || Boolean(granularPermissions?.print);

  // Global Filters
  const [sectionView, setSectionView] = useState<'all' | 'compensation' | 'workforce'>('all');
  const [deptFilter, setDeptFilter] = useState<string>('all');
  const [employmentFilter, setEmploymentFilter] = useState<string>('all');
  const [statusFilter, setStatusFilter] = useState<string>('all');
  const [includeArchivedCommitments, setIncludeArchivedCommitments] = useState<boolean>(true);

  // Period Selectors for Payroll & Karaneh
  const payrollPeriodsDesc = useMemo(() => {
    const set = new Set<string>();
    payrollList.forEach((p) => {
      if (p.period) set.add(p.period);
    });
    return sortPeriodsDesc(Array.from(set));
  }, [payrollList]);

  const karanehPeriodsDesc = useMemo(() => {
    const set = new Set<string>();
    karanehList.forEach((k) => {
      if (k.period) set.add(k.period);
    });
    return sortPeriodsDesc(Array.from(set));
  }, [karanehList]);

  const [selectedPayrollPeriod, setSelectedPayrollPeriod] = useState<string>('');
  const [selectedKaranehPeriod, setSelectedKaranehPeriod] = useState<string>('');

  useEffect(() => {
    if (payrollPeriodsDesc.length > 0 && (!selectedPayrollPeriod || !payrollPeriodsDesc.includes(selectedPayrollPeriod))) {
      setSelectedPayrollPeriod(payrollPeriodsDesc[0]);
    }
  }, [payrollPeriodsDesc, selectedPayrollPeriod]);

  useEffect(() => {
    if (karanehPeriodsDesc.length > 0 && (!selectedKaranehPeriod || !karanehPeriodsDesc.includes(selectedKaranehPeriod))) {
      setSelectedKaranehPeriod(karanehPeriodsDesc[0]);
    }
  }, [karanehPeriodsDesc, selectedKaranehPeriod]);

  // Chart Display Modes
  const [trendMode, setTrendMode] = useState<'total' | 'avg'>('total');
  const [unitChartMode, setUnitChartMode] = useState<'total' | 'avg' | 'growth'>('total');
  const [operatorViewTab, setOperatorViewTab] = useState<'titles' | 'roles' | 'submitters'>('titles');
  const [operatorChartMode, setOperatorChartMode] = useState<'total' | 'avg' | 'growth'>('total');
  const [jobGroupMetric, setJobGroupMetric] = useState<'count' | 'salary'>('count');
  const [commitmentMetric, setCommitmentMetric] = useState<'count' | 'amount'>('count');

  // Lookup Maps for Personnel attributes
  const personnelLookup = useMemo(() => {
    const byId = new Map<string, Personnel>();
    const byCode = new Map<string, Personnel>();
    personnel.forEach((p) => {
      byId.set(p.id, p);
      if (p.personnelCode) byCode.set(String(p.personnelCode).trim(), p);
    });
    return { byId, byCode };
  }, [personnel]);

  const departments = useMemo(() => {
    const set = new Set<string>();
    personnel.forEach((p) => {
      if (p.department?.trim()) set.add(p.department.trim());
    });
    payrollList.forEach((r) => {
      if (r.department?.trim()) set.add(r.department.trim());
    });
    karanehList.forEach((k) => {
      if (k.department?.trim()) set.add(k.department.trim());
    });
    return Array.from(set).sort((a, b) => a.localeCompare(b, 'fa'));
  }, [personnel, payrollList, karanehList]);

  const employmentTypes = useMemo(() => {
    const set = new Set<string>();
    personnel.forEach((p) => {
      if (p.employmentType?.trim()) set.add(p.employmentType.trim());
    });
    payrollList.forEach((r) => {
      if (r.employmentType?.trim()) set.add(r.employmentType.trim());
    });
    return Array.from(set);
  }, [personnel, payrollList]);

  const filteredPersonnel = useMemo(() => {
    return personnel.filter((p) => {
      if (deptFilter !== 'all' && p.department?.trim() !== deptFilter) return false;
      if (employmentFilter !== 'all' && p.employmentType?.trim() !== employmentFilter) return false;
      if (statusFilter !== 'all' && p.status?.trim() !== statusFilter) return false;
      return true;
    });
  }, [personnel, deptFilter, employmentFilter, statusFilter]);

  const filteredPersonnelIdSet = useMemo(
    () => new Set(filteredPersonnel.map((p) => p.id)),
    [filteredPersonnel]
  );
  const filteredPersonnelCodeSet = useMemo(
    () => new Set(filteredPersonnel.map((p) => String(p.personnelCode || '').trim())),
    [filteredPersonnel]
  );

  // Filter Payroll & Karaneh respecting global dept / employment / status filters
  const filteredPayrollAll = useMemo(() => {
    return payrollList.filter((r) => {
      const code = String(r.personnelCode || '').trim();
      const matchedP = personnelLookup.byCode.get(code);
      const dept = (r.department || matchedP?.department || '').trim();
      const empType = (r.employmentType || matchedP?.employmentType || '').trim();
      const st = (matchedP?.status || '').trim();

      if (deptFilter !== 'all' && dept !== deptFilter) return false;
      if (employmentFilter !== 'all' && empType !== employmentFilter) return false;
      if (statusFilter !== 'all' && st !== statusFilter) return false;
      return true;
    });
  }, [payrollList, personnelLookup, deptFilter, employmentFilter, statusFilter]);

  const filteredKaranehAll = useMemo(() => {
    return karanehList.filter((k) => {
      const code = String(k.personnelCode || '').trim();
      const matchedP = personnelLookup.byId.get(k.personnelId) || personnelLookup.byCode.get(code);
      const dept = (k.department || matchedP?.department || '').trim();
      const empType = (matchedP?.employmentType || '').trim();
      const st = (matchedP?.status || '').trim();

      if (deptFilter !== 'all' && dept !== deptFilter) return false;
      if (employmentFilter !== 'all' && empType !== employmentFilter) return false;
      if (statusFilter !== 'all' && st !== statusFilter) return false;
      return true;
    });
  }, [karanehList, personnelLookup, deptFilter, employmentFilter, statusFilter]);

  // Active & Previous Period Records
  const activePayrollPeriod = selectedPayrollPeriod || payrollPeriodsDesc[0] || '';
  const prevPayrollPeriod = useMemo(() => {
    const idx = payrollPeriodsDesc.indexOf(activePayrollPeriod);
    return idx >= 0 && idx + 1 < payrollPeriodsDesc.length ? payrollPeriodsDesc[idx + 1] : '';
  }, [payrollPeriodsDesc, activePayrollPeriod]);

  const activeKaranehPeriod = selectedKaranehPeriod || karanehPeriodsDesc[0] || '';
  const prevKaranehPeriod = useMemo(() => {
    const idx = karanehPeriodsDesc.indexOf(activeKaranehPeriod);
    return idx >= 0 && idx + 1 < karanehPeriodsDesc.length ? karanehPeriodsDesc[idx + 1] : '';
  }, [karanehPeriodsDesc, activeKaranehPeriod]);

  const currPayrollRecords = useMemo(
    () => (activePayrollPeriod ? filteredPayrollAll.filter((r) => r.period === activePayrollPeriod) : []),
    [filteredPayrollAll, activePayrollPeriod]
  );
  const prevPayrollRecords = useMemo(
    () => (prevPayrollPeriod ? filteredPayrollAll.filter((r) => r.period === prevPayrollPeriod) : []),
    [filteredPayrollAll, prevPayrollPeriod]
  );

  const currKaranehRecords = useMemo(
    () => (activeKaranehPeriod ? filteredKaranehAll.filter((k) => k.period === activeKaranehPeriod) : []),
    [filteredKaranehAll, activeKaranehPeriod]
  );
  const prevKaranehRecords = useMemo(
    () => (prevKaranehPeriod ? filteredKaranehAll.filter((k) => k.period === prevKaranehPeriod) : []),
    [filteredKaranehAll, prevKaranehPeriod]
  );

  // Top Compensation KPIs (Net Pay, Benefits, Karaneh, Operators)
  const compensationKpis = useMemo(() => {
    const currNet = currPayrollRecords.reduce((s, r) => s + Number(r.netPayable || 0), 0);
    const prevNet = prevPayrollRecords.reduce((s, r) => s + Number(r.netPayable || 0), 0);
    const avgNet = currPayrollRecords.length > 0 ? Math.round(currNet / currPayrollRecords.length) : 0;
    const prevAvgNet = prevPayrollRecords.length > 0 ? Math.round(prevNet / prevPayrollRecords.length) : 0;

    const currBenefits = currPayrollRecords.reduce((s, r) => s + Number(r.totalBenefits || 0), 0);
    const prevBenefits = prevPayrollRecords.reduce((s, r) => s + Number(r.totalBenefits || 0), 0);
    const avgBenefits = currPayrollRecords.length > 0 ? Math.round(currBenefits / currPayrollRecords.length) : 0;
    const prevAvgBenefits = prevPayrollRecords.length > 0 ? Math.round(prevBenefits / prevPayrollRecords.length) : 0;

    const currKaraneh = currKaranehRecords.reduce((s, k) => s + Number(k.finalKaraneh || 0), 0);
    const prevKaraneh = prevKaranehRecords.reduce((s, k) => s + Number(k.finalKaraneh || 0), 0);
    const avgKaraneh = currKaranehRecords.length > 0 ? Math.round(currKaraneh / currKaranehRecords.length) : 0;
    const prevAvgKaraneh = prevKaranehRecords.length > 0 ? Math.round(prevKaraneh / prevKaranehRecords.length) : 0;
    const submittedKaranehCount = currKaranehRecords.filter((k) => k.status === 'submitted').length;

    const currCombined = currNet + currKaraneh;
    const prevCombined = prevNet + prevKaraneh;
    const combinedHeadcount = Math.max(currPayrollRecords.length, currKaranehRecords.length);
    const prevCombinedHeadcount = Math.max(prevPayrollRecords.length, prevKaranehRecords.length);
    const avgCombined = combinedHeadcount > 0 ? Math.round(currCombined / combinedHeadcount) : 0;
    const prevAvgCombined = prevCombinedHeadcount > 0 ? Math.round(prevCombined / prevCombinedHeadcount) : 0;

    return {
      payrollCount: currPayrollRecords.length,
      prevPayrollCount: prevPayrollRecords.length,
      currNet,
      prevNet,
      netDiff: currNet - prevNet,
      netGrowthPct: calcGrowthPct(currNet, prevNet),
      avgNet,
      prevAvgNet,
      avgNetGrowthPct: calcGrowthPct(avgNet, prevAvgNet),

      currBenefits,
      prevBenefits,
      benefitsDiff: currBenefits - prevBenefits,
      benefitsGrowthPct: calcGrowthPct(currBenefits, prevBenefits),
      avgBenefits,
      prevAvgBenefits,
      avgBenefitsGrowthPct: calcGrowthPct(avgBenefits, prevAvgBenefits),

      karanehCount: currKaranehRecords.length,
      prevKaranehCount: prevKaranehRecords.length,
      submittedKaranehCount,
      currKaraneh,
      prevKaraneh,
      karanehDiff: currKaraneh - prevKaraneh,
      karanehGrowthPct: calcGrowthPct(currKaraneh, prevKaraneh),
      avgKaraneh,
      prevAvgKaraneh,
      avgKaranehGrowthPct: calcGrowthPct(avgKaraneh, prevAvgKaraneh),

      currCombined,
      prevCombined,
      combinedDiff: currCombined - prevCombined,
      combinedGrowthPct: calcGrowthPct(currCombined, prevCombined),
      avgCombined,
      prevAvgCombined,
      hasPrevPayroll: Boolean(prevPayrollPeriod),
      hasPrevKaraneh: Boolean(prevKaranehPeriod),
    };
  }, [currPayrollRecords, prevPayrollRecords, currKaranehRecords, prevKaranehRecords, prevPayrollPeriod, prevKaranehPeriod]);

  // Multi-Period Monthly Trend (Chronological Ascending)
  const monthlyTrendRows = useMemo(() => {
    const periodSet = new Set<string>();
    filteredPayrollAll.forEach((p) => {
      if (p.period) periodSet.add(p.period);
    });
    filteredKaranehAll.forEach((k) => {
      if (k.period) periodSet.add(k.period);
    });
    const sortedAsc = sortPeriodsAsc(Array.from(periodSet));

    let prevNet = 0;
    let prevBenefits = 0;
    let prevKaraneh = 0;

    return sortedAsc.map((period, idx) => {
      const pRows = filteredPayrollAll.filter((r) => r.period === period);
      const kRows = filteredKaranehAll.filter((k) => k.period === period);
      const totalNet = pRows.reduce((s, r) => s + Number(r.netPayable || 0), 0);
      const totalBenefits = pRows.reduce((s, r) => s + Number(r.totalBenefits || 0), 0);
      const totalKaraneh = kRows.reduce((s, k) => s + Number(k.finalKaraneh || 0), 0);
      const avgNet = pRows.length > 0 ? Math.round(totalNet / pRows.length) : 0;
      const avgBenefits = pRows.length > 0 ? Math.round(totalBenefits / pRows.length) : 0;
      const avgKaraneh = kRows.length > 0 ? Math.round(totalKaraneh / kRows.length) : 0;
      const maxCount = Math.max(pRows.length, kRows.length);
      const avgCombined = maxCount > 0 ? Math.round((totalNet + totalKaraneh) / maxCount) : 0;

      const netGrowthPct = idx === 0 ? 0 : calcGrowthPct(totalNet, prevNet);
      const benefitsGrowthPct = idx === 0 ? 0 : calcGrowthPct(totalBenefits, prevBenefits);
      const karanehGrowthPct = idx === 0 ? 0 : calcGrowthPct(totalKaraneh, prevKaraneh);

      prevNet = totalNet;
      prevBenefits = totalBenefits;
      prevKaraneh = totalKaraneh;

      return {
        period,
        periodLabel: getPeriodLabel(period),
        payrollCount: pRows.length,
        totalNet,
        avgNet,
        netGrowthPct,
        totalBenefits,
        avgBenefits,
        benefitsGrowthPct,
        karanehCount: kRows.length,
        totalKaraneh,
        avgKaraneh,
        karanehGrowthPct,
        avgCombined,
        totalNetM: toMillion(totalNet),
        totalBenefitsM: toMillion(totalBenefits),
        totalKaranehM: toMillion(totalKaraneh),
        avgNetM: toMillion(avgNet),
        avgBenefitsM: toMillion(avgBenefits),
        avgKaranehM: toMillion(avgKaraneh),
        avgCombinedM: toMillion(avgCombined),
      };
    });
  }, [filteredPayrollAll, filteredKaranehAll]);

  // Unit-Level Breakdown (خالص، مزایا، کارانه، میانگین و رشد/کاهش ماهانه)
  const unitCompensationStats = useMemo(
    () =>
      buildCompensationGroupRows(
        currPayrollRecords,
        prevPayrollRecords,
        currKaranehRecords,
        prevKaranehRecords,
        (r) => {
          const matchedP = personnelLookup.byCode.get(String(r.personnelCode || '').trim());
          return (r.department || matchedP?.department || r.workLocation || 'سایر واحدها').trim();
        },
        (k) => {
          const matchedP =
            personnelLookup.byId.get(k.personnelId) ||
            personnelLookup.byCode.get(String(k.personnelCode || '').trim());
          return (k.department || matchedP?.department || 'سایر واحدها').trim();
        }
      ),
    [currPayrollRecords, prevPayrollRecords, currKaranehRecords, prevKaranehRecords, personnelLookup]
  );

  // Role Tier Breakdown (مدیر، رئیس، مسئول، کارشناس، اپراتور، سایر رده‌ها)
  const roleTierCompensationStats = useMemo(
    () =>
      buildCompensationGroupRows(
        currPayrollRecords,
        prevPayrollRecords,
        currKaranehRecords,
        prevKaranehRecords,
        (r) => classifyPayrollRoleTier(r.position, r.jobTitle),
        (k) => {
          const matchedP =
            personnelLookup.byId.get(k.personnelId) ||
            personnelLookup.byCode.get(String(k.personnelCode || '').trim());
          return classifyPayrollRoleTier(k.position || matchedP?.position, matchedP?.jobTitle);
        },
        ROLE_TIER_ORDER
      ),
    [currPayrollRecords, prevPayrollRecords, currKaranehRecords, prevKaranehRecords, personnelLookup]
  );

  // Dedicated Operator Titles Breakdown (اپراتورها بر اساس عنوان دقیق پست / شغل + رده اپراتوری)
  const operatorTitlesCompensationStats = useMemo(() => {
    const isOperatorPayroll = (r: PayrollRecord) =>
      classifyPayrollRoleTier(r.position, r.jobTitle) === 'اپراتور';
    const isOperatorKaraneh = (k: KaranehRecord) => {
      const matchedP =
        personnelLookup.byId.get(k.personnelId) ||
        personnelLookup.byCode.get(String(k.personnelCode || '').trim());
      return classifyPayrollRoleTier(k.position || matchedP?.position, matchedP?.jobTitle) === 'اپراتور';
    };

    const opCurrPayroll = currPayrollRecords.filter(isOperatorPayroll);
    const opPrevPayroll = prevPayrollRecords.filter(isOperatorPayroll);
    const opCurrKaraneh = currKaranehRecords.filter(isOperatorKaraneh);
    const opPrevKaraneh = prevKaranehRecords.filter(isOperatorKaraneh);

    return buildCompensationGroupRows(
      opCurrPayroll,
      opPrevPayroll,
      opCurrKaraneh,
      opPrevKaraneh,
      (r) => (r.position || r.jobTitle || 'اپراتور عمومی').trim(),
      (k) => {
        const matchedP =
          personnelLookup.byId.get(k.personnelId) ||
          personnelLookup.byCode.get(String(k.personnelCode || '').trim());
        return (k.position || matchedP?.position || matchedP?.jobTitle || 'اپراتور عمومی').trim();
      }
    );
  }, [currPayrollRecords, prevPayrollRecords, currKaranehRecords, prevKaranehRecords, personnelLookup]);

  // System Submitter / Data-Entry Operator Breakdown (ثبت‌کننده / تأییدکننده حقوق و کارانه)
  const submitterCompensationStats = useMemo(
    () =>
      buildCompensationGroupRows(
        currPayrollRecords,
        prevPayrollRecords,
        currKaranehRecords,
        prevKaranehRecords,
        (r) => (r.updatedByName || r.updatedByUsername || 'ورود اکسل / سامانه').trim(),
        (k) => (k.submittedByName || k.updatedByName || k.createdByName || k.updatedByUsername || 'ثبت کارانه واحد').trim()
      ),
    [currPayrollRecords, prevPayrollRecords, currKaranehRecords, prevKaranehRecords]
  );

  const activeOperatorStats = useMemo(() => {
    if (operatorViewTab === 'titles') return operatorTitlesCompensationStats;
    if (operatorViewTab === 'roles') return roleTierCompensationStats;
    return submitterCompensationStats;
  }, [operatorViewTab, operatorTitlesCompensationStats, roleTierCompensationStats, submitterCompensationStats]);

  // Operator overall summary KPI
  const operatorTierRow = useMemo(
    () => roleTierCompensationStats.find((r) => r.key === 'اپراتور') || null,
    [roleTierCompensationStats]
  );

  // Existing Workforce & Commitments Analytics
  const filteredCommitments = useMemo(() => {
    const isPersonnelFiltered = deptFilter !== 'all' || employmentFilter !== 'all' || statusFilter !== 'all';
    return commitments.filter((c) => {
      if (!includeArchivedCommitments && c.isArchived) return false;
      if (!isPersonnelFiltered) return true;
      return (
        filteredPersonnelIdSet.has(c.personnelId) ||
        filteredPersonnelCodeSet.has(String(c.personnelCode || '').trim())
      );
    });
  }, [
    commitments,
    includeArchivedCommitments,
    deptFilter,
    employmentFilter,
    statusFilter,
    filteredPersonnelIdSet,
    filteredPersonnelCodeSet,
  ]);

  const jobGroupStats = useMemo(() => {
    const totalCount = filteredPersonnel.length;
    const classificationByCode = new Map<string, JobClassificationRecord>();
    jobClassifications.forEach((jc) => {
      if (jc.personnelCode) classificationByCode.set(String(jc.personnelCode).trim(), jc);
    });

    const buckets = new Map<
      string,
      {
        code: string;
        title: string;
        grade: number;
        count: number;
        totalSalary: number;
        maxKaranehCeiling: number;
      }
    >();

    jobGroups.forEach((jg) => {
      buckets.set(jg.id, {
        code: jg.code,
        title: jg.title,
        grade: jg.grade || 0,
        count: 0,
        totalSalary: 0,
        maxKaranehCeiling: jg.maxKaranehCeiling || 0,
      });
    });

    filteredPersonnel.forEach((p) => {
      const matchedJg = jobGroups.find((g) => g.id === p.jobGroupId);
      const jc = classificationByCode.get(String(p.personnelCode || '').trim());

      if (matchedJg) {
        const current = buckets.get(matchedJg.id)!;
        current.count += 1;
        current.totalSalary += Number(p.baseSalary || 0);
      } else {
        const fallbackCode = (jc?.jobGroup || p.jobGroupName || 'تعیین نشده').trim();
        const fallbackKey = `other:${fallbackCode}`;
        const existing = buckets.get(fallbackKey) || {
          code: fallbackCode,
          title: fallbackCode === 'تعیین نشده' ? 'فاقد گروه ثبت‌شده' : fallbackCode,
          grade: 0,
          count: 0,
          totalSalary: 0,
          maxKaranehCeiling: 0,
        };
        existing.count += 1;
        existing.totalSalary += Number(p.baseSalary || 0);
        buckets.set(fallbackKey, existing);
      }
    });

    return Array.from(buckets.values())
      .filter((b) => b.count > 0 || !b.code.startsWith('other:'))
      .sort((a, b) => b.grade - a.grade || b.count - a.count)
      .map((b, idx) => ({
        ...b,
        shortLabel: b.code,
        avgSalary: b.count > 0 ? Math.round(b.totalSalary / b.count) : 0,
        avgSalaryMillion: b.count > 0 ? Number((b.totalSalary / b.count / 1_000_000).toFixed(1)) : 0,
        totalSalaryMillion: Number((b.totalSalary / 1_000_000).toFixed(1)),
        percent: totalCount > 0 ? (b.count / totalCount) * 100 : 0,
        color: CHART_PALETTE[idx % CHART_PALETTE.length],
      }));
  }, [filteredPersonnel, jobGroups, jobClassifications]);

  const commitmentStatusStats = useMemo(() => {
    const statuses = ['جاری و معتبر', 'پایان یافته', 'عودت داده شده', 'به اجرا گذاشته شده'];
    const buckets = new Map<
      string,
      {
        status: string;
        count: number;
        archivedCount: number;
        totalAmount: number;
        previouslyTaken: number;
        maxAllowed: number;
      }
    >();
    statuses.forEach((st) =>
      buckets.set(st, { status: st, count: 0, archivedCount: 0, totalAmount: 0, previouslyTaken: 0, maxAllowed: 0 })
    );

    filteredCommitments.forEach((c) => {
      const st = c.status || 'جاری و معتبر';
      const entry = buckets.get(st) || {
        status: st,
        count: 0,
        archivedCount: 0,
        totalAmount: 0,
        previouslyTaken: 0,
        maxAllowed: 0,
      };
      entry.count += 1;
      if (c.isArchived) entry.archivedCount += 1;
      entry.totalAmount += Number(c.amount || 0);
      entry.previouslyTaken += Number(c.previouslyTakenAmount || 0);
      entry.maxAllowed += Number(c.maxAllowedAmount || c.amount || 0);
      buckets.set(st, entry);
    });

    const totalCount = filteredCommitments.length;
    return Array.from(buckets.values()).map((b, idx) => ({
      ...b,
      amountMillion: Number((b.totalAmount / 1_000_000).toFixed(1)),
      previouslyTakenMillion: Number((b.previouslyTaken / 1_000_000).toFixed(1)),
      maxAllowedMillion: Number((b.maxAllowed / 1_000_000).toFixed(1)),
      percent: totalCount > 0 ? (b.count / totalCount) * 100 : 0,
      color: COMMITMENT_STATUS_COLORS[b.status] || CHART_PALETTE[idx % CHART_PALETTE.length],
    }));
  }, [filteredCommitments]);

  const commitmentTypeStats = useMemo(() => {
    const map = new Map<string, { type: string; count: number; totalAmount: number }>();
    filteredCommitments.forEach((c) => {
      const t = c.commitmentType || 'سایر';
      const cur = map.get(t) || { type: t, count: 0, totalAmount: 0 };
      cur.count += 1;
      cur.totalAmount += Number(c.amount || 0);
      map.set(t, cur);
    });
    return Array.from(map.values())
      .sort((a, b) => b.count - a.count)
      .map((item, idx) => ({
        ...item,
        amountMillion: Number((item.totalAmount / 1_000_000).toFixed(1)),
        color: CHART_PALETTE[(idx + 2) % CHART_PALETTE.length],
      }));
  }, [filteredCommitments]);

  const departmentBreakdown = useMemo(() => {
    const map = new Map<
      string,
      { department: string; count: number; activeCount: number; totalSalary: number; commitmentsCount: number }
    >();
    const codeToDept = new Map<string, string>();

    filteredPersonnel.forEach((p) => {
      const dept = (p.department || 'تعیین نشده').trim();
      codeToDept.set(p.id, dept);
      codeToDept.set(String(p.personnelCode || '').trim(), dept);
      const cur = map.get(dept) || {
        department: dept,
        count: 0,
        activeCount: 0,
        totalSalary: 0,
        commitmentsCount: 0,
      };
      cur.count += 1;
      if (p.status === 'فعال') cur.activeCount += 1;
      cur.totalSalary += Number(p.baseSalary || 0);
      map.set(dept, cur);
    });

    filteredCommitments.forEach((c) => {
      const dept = codeToDept.get(c.personnelId) || codeToDept.get(String(c.personnelCode || '').trim());
      if (dept && map.has(dept)) {
        map.get(dept)!.commitmentsCount += 1;
      }
    });

    return Array.from(map.values()).sort((a, b) => b.count - a.count);
  }, [filteredPersonnel, filteredCommitments]);

  const activePersonnelCount = useMemo(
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
  const totalBaseSalary = useMemo(
    () => filteredPersonnel.reduce((sum, p) => sum + Number(p.baseSalary || 0), 0),
    [filteredPersonnel]
  );
  const totalCommitmentsAmount = useMemo(
    () => filteredCommitments.reduce((sum, c) => sum + Number(c.amount || 0), 0),
    [filteredCommitments]
  );
  const activeCommitmentsCount = useMemo(
    () => filteredCommitments.filter((c) => c.status === 'جاری و معتبر' && !c.isArchived).length,
    [filteredCommitments]
  );
  const dominantGroup = useMemo(() => {
    const nonZero = jobGroupStats.filter((g) => g.count > 0);
    if (nonZero.length === 0) return null;
    return [...nonZero].sort((a, b) => b.count - a.count)[0];
  }, [jobGroupStats]);

  const filterSummaryText = [
    deptFilter === 'all' ? 'همه واحدها' : `واحد: ${deptFilter}`,
    employmentFilter === 'all' ? 'همه نوع استخدام' : `استخدام: ${employmentFilter}`,
    statusFilter === 'all' ? 'همه وضعیت‌ها' : `وضعیت: ${statusFilter}`,
    activePayrollPeriod ? `حقوق: ${getPeriodLabel(activePayrollPeriod)}` : 'حقوق: —',
    activeKaranehPeriod ? `کارانه: ${getPeriodLabel(activeKaranehPeriod)}` : 'کارانه: —',
  ].join(' · ');

  const handleResetFilters = () => {
    setDeptFilter('all');
    setEmploymentFilter('all');
    setStatusFilter('all');
    setIncludeArchivedCommitments(true);
    if (payrollPeriodsDesc[0]) setSelectedPayrollPeriod(payrollPeriodsDesc[0]);
    if (karanehPeriodsDesc[0]) setSelectedKaranehPeriod(karanehPeriodsDesc[0]);
  };

  const handleExportExcel = () => {
    exportSmartPersonnelReportToExcel({
      filterSummary: filterSummaryText,
      totalPersonnel: filteredPersonnel.length,
      activePersonnel: activePersonnelCount,
      docsCompletedCount,
      totalBaseSalary,
      totalCommitmentsAmount,
      jobGroupDistribution: jobGroupStats.map((g) => ({
        code: g.code,
        title: g.title,
        count: g.count,
        percent: g.percent,
        avgSalary: g.avgSalary,
        totalSalary: g.totalSalary,
        maxKaranehCeiling: g.maxKaranehCeiling,
      })),
      commitmentStatusDistribution: commitmentStatusStats.map((c) => ({
        status: c.status,
        count: c.count,
        archivedCount: c.archivedCount,
        totalAmount: c.totalAmount,
        previouslyTaken: c.previouslyTaken,
        maxAllowed: c.maxAllowed,
        percent: c.percent,
      })),
      commitmentTypeDistribution: commitmentTypeStats.map((t) => ({
        type: t.type,
        count: t.count,
        totalAmount: t.totalAmount,
      })),
      departmentBreakdown,
      compensationAnalytics: {
        payrollPeriodLabel: activePayrollPeriod ? getPeriodLabel(activePayrollPeriod) : '—',
        prevPayrollPeriodLabel: prevPayrollPeriod ? getPeriodLabel(prevPayrollPeriod) : '—',
        karanehPeriodLabel: activeKaranehPeriod ? getPeriodLabel(activeKaranehPeriod) : '—',
        prevKaranehPeriodLabel: prevKaranehPeriod ? getPeriodLabel(prevKaranehPeriod) : '—',
        summaryRows: [
          {
            metric: 'خالص پرداختی حقوق',
            currentTotal: compensationKpis.currNet,
            prevTotal: compensationKpis.prevNet,
            diffAmount: compensationKpis.netDiff,
            growthPercent: compensationKpis.netGrowthPct,
            currentAvg: compensationKpis.avgNet,
            prevAvg: compensationKpis.prevAvgNet,
            count: compensationKpis.payrollCount,
          },
          {
            metric: 'جمع مزایای حقوق',
            currentTotal: compensationKpis.currBenefits,
            prevTotal: compensationKpis.prevBenefits,
            diffAmount: compensationKpis.benefitsDiff,
            growthPercent: compensationKpis.benefitsGrowthPct,
            currentAvg: compensationKpis.avgBenefits,
            prevAvg: compensationKpis.prevAvgBenefits,
            count: compensationKpis.payrollCount,
          },
          {
            metric: 'کارانه نهایی پرسنل',
            currentTotal: compensationKpis.currKaraneh,
            prevTotal: compensationKpis.prevKaraneh,
            diffAmount: compensationKpis.karanehDiff,
            growthPercent: compensationKpis.karanehGrowthPct,
            currentAvg: compensationKpis.avgKaraneh,
            prevAvg: compensationKpis.prevAvgKaraneh,
            count: compensationKpis.karanehCount,
          },
        ],
        unitRows: unitCompensationStats.map((u) => ({
          unitName: u.key,
          payrollCount: u.payrollCount,
          currNet: u.currNet,
          prevNet: u.prevNet,
          netGrowthPct: u.netGrowthPct,
          avgNet: u.avgNet,
          currBenefits: u.currBenefits,
          prevBenefits: u.prevBenefits,
          benefitsGrowthPct: u.benefitsGrowthPct,
          avgBenefits: u.avgBenefits,
          karanehCount: u.karanehCount,
          currKaraneh: u.currKaraneh,
          prevKaraneh: u.prevKaraneh,
          karanehGrowthPct: u.karanehGrowthPct,
          avgKaraneh: u.avgKaraneh,
        })),
        operatorTitleRows: operatorTitlesCompensationStats.map((o) => ({
          title: o.key,
          payrollCount: o.payrollCount,
          currNet: o.currNet,
          avgNet: o.avgNet,
          netGrowthPct: o.netGrowthPct,
          currBenefits: o.currBenefits,
          avgBenefits: o.avgBenefits,
          benefitsGrowthPct: o.benefitsGrowthPct,
          karanehCount: o.karanehCount,
          currKaraneh: o.currKaraneh,
          avgKaraneh: o.avgKaraneh,
          karanehGrowthPct: o.karanehGrowthPct,
        })),
        roleTierRows: roleTierCompensationStats.map((r) => ({
          tier: r.key,
          payrollCount: r.payrollCount,
          currNet: r.currNet,
          avgNet: r.avgNet,
          netGrowthPct: r.netGrowthPct,
          currBenefits: r.currBenefits,
          avgBenefits: r.avgBenefits,
          benefitsGrowthPct: r.benefitsGrowthPct,
          karanehCount: r.karanehCount,
          currKaraneh: r.currKaraneh,
          avgKaraneh: r.avgKaraneh,
          karanehGrowthPct: r.karanehGrowthPct,
        })),
        monthlyTrendRows: monthlyTrendRows.map((t) => ({
          periodLabel: t.periodLabel,
          payrollCount: t.payrollCount,
          totalNet: t.totalNet,
          avgNet: t.avgNet,
          netGrowthPct: t.netGrowthPct,
          totalBenefits: t.totalBenefits,
          avgBenefits: t.avgBenefits,
          benefitsGrowthPct: t.benefitsGrowthPct,
          karanehCount: t.karanehCount,
          totalKaraneh: t.totalKaraneh,
          avgKaraneh: t.avgKaraneh,
          karanehGrowthPct: t.karanehGrowthPct,
        })),
      },
    });
  };

  const buildPrintableHtml = () => {
    const unitCompRowsHtml = unitCompensationStats
      .map(
        (u, idx) => `
      <tr>
        <td>${toPersianDigits(idx + 1)}</td>
        <td><b>${u.key}</b></td>
        <td>${toPersianDigits(u.payrollCount)}</td>
        <td>${formatRial(u.currNet)}</td>
        <td>${formatRial(u.avgNet)}</td>
        <td>${formatDeltaBadge(u.netGrowthPct, Boolean(prevPayrollPeriod))}</td>
        <td>${formatRial(u.currBenefits)}</td>
        <td>${formatRial(u.avgBenefits)}</td>
        <td>${formatDeltaBadge(u.benefitsGrowthPct, Boolean(prevPayrollPeriod))}</td>
        <td>${toPersianDigits(u.karanehCount)}</td>
        <td>${formatRial(u.currKaraneh)}</td>
        <td>${formatRial(u.avgKaraneh)}</td>
        <td>${formatDeltaBadge(u.karanehGrowthPct, Boolean(prevKaranehPeriod))}</td>
      </tr>`
      )
      .join('');

    const opRowsHtml = activeOperatorStats
      .map(
        (o, idx) => `
      <tr>
        <td>${toPersianDigits(idx + 1)}</td>
        <td><b>${o.key}</b></td>
        <td>${toPersianDigits(o.payrollCount)}</td>
        <td>${formatRial(o.currNet)}</td>
        <td>${formatRial(o.avgNet)}</td>
        <td>${formatDeltaBadge(o.netGrowthPct, Boolean(prevPayrollPeriod))}</td>
        <td>${formatRial(o.currBenefits)}</td>
        <td>${formatRial(o.avgBenefits)}</td>
        <td>${formatRial(o.currKaraneh)}</td>
        <td>${formatRial(o.avgKaraneh)}</td>
        <td>${formatDeltaBadge(o.karanehGrowthPct, Boolean(prevKaranehPeriod))}</td>
      </tr>`
      )
      .join('');

    const jgRowsHtml = jobGroupStats
      .map(
        (g, idx) => `
      <tr>
        <td>${toPersianDigits(idx + 1)}</td>
        <td><b>${g.code}</b></td>
        <td>${g.title}</td>
        <td>${toPersianDigits(g.count)} نفر</td>
        <td>${formatPercent(g.percent)}</td>
        <td>${formatRial(g.avgSalary)}</td>
        <td>${formatRial(g.totalSalary)}</td>
      </tr>`
      )
      .join('');

    const csRowsHtml = commitmentStatusStats
      .map(
        (c, idx) => `
      <tr>
        <td>${toPersianDigits(idx + 1)}</td>
        <td><b>${c.status}</b></td>
        <td>${toPersianDigits(c.count)} فقره</td>
        <td>${toPersianDigits(c.archivedCount)}</td>
        <td>${formatPercent(c.percent)}</td>
        <td>${formatRial(c.totalAmount)}</td>
        <td>${formatRial(c.maxAllowed)}</td>
      </tr>`
      )
      .join('');

    return `<!DOCTYPE html>
<html lang="fa" dir="rtl">
<head>
  <meta charset="UTF-8" />
  <title>گزارش هوشمند پرسنل، کارانه و حقوق (خالص و جمع مزایا)</title>
  <link href="https://cdn.jsdelivr.net/gh/rastikerdar/vazirmatn@v33.003/Vazirmatn-font-face.css" rel="stylesheet" />
  <style>
    @page { size: A4 landscape; margin: 10mm; }
    * { box-sizing: border-box; font-family: 'Vazirmatn', Tahoma, sans-serif; }
    body { margin: 0; padding: 14px; color: #0f172a; background: #fff; font-size: 10.5px; direction: rtl; font-feature-settings: "ss01" 1, "tnum" 1; }
    .hdr { border-bottom: 2px solid #0f172a; padding-bottom: 8px; margin-bottom: 12px; display: flex; justify-content: space-between; align-items: flex-end; }
    .hdr h1 { margin: 0; font-size: 15px; font-weight: 800; }
    .hdr p { margin: 3px 0 0; font-size: 9.5px; color: #475569; }
    .kpi-grid { display: grid; grid-template-columns: repeat(4, 1fr); gap: 8px; margin-bottom: 12px; }
    .kpi { border: 1px solid #cbd5e1; border-radius: 8px; padding: 7px 9px; background: #f8fafc; }
    .kpi span { display: block; font-size: 9px; color: #475569; }
    .kpi b { display: block; font-size: 11.5px; margin-top: 2px; color: #0f172a; }
    h2 { font-size: 12px; margin: 12px 0 5px; padding-right: 6px; border-right: 3px solid #4338ca; }
    table { width: 100%; border-collapse: collapse; margin-bottom: 10px; }
    th, td { border: 1px solid #cbd5e1; padding: 4px 5px; text-align: right; font-size: 9.5px; }
    th { background: #f1f5f9; font-weight: 700; }
    @media print { body { padding: 0; } }
  </style>
</head>
<body>
  <div class="hdr">
    <div>
      <h1>گزارش هوشمند پرسنل، آنالیز کارانه و حقوق (خالص پرداختی و جمع مزایا)</h1>
      <p>محدوده گزارش: ${filterSummaryText}</p>
    </div>
    <div style="text-align:left; font-size:9.5px;">
      <div>تاریخ گزارش: <b>${new Date().toLocaleDateString('fa-IR')}</b></div>
    </div>
  </div>
  <div class="kpi-grid">
    <div class="kpi"><span>خالص پرداختی حقوق (${toPersianDigits(compensationKpis.payrollCount)} فیش)</span><b>${formatRial(compensationKpis.currNet)} (میانگین: ${formatRial(compensationKpis.avgNet)})</b></div>
    <div class="kpi"><span>جمع مزایای حقوق (تغییر: ${formatDeltaBadge(compensationKpis.benefitsGrowthPct, compensationKpis.hasPrevPayroll)})</span><b>${formatRial(compensationKpis.currBenefits)} (میانگین: ${formatRial(compensationKpis.avgBenefits)})</b></div>
    <div class="kpi"><span>کارانه نهایی (${toPersianDigits(compensationKpis.karanehCount)} نفر)</span><b>${formatRial(compensationKpis.currKaraneh)} (میانگین: ${formatRial(compensationKpis.avgKaraneh)})</b></div>
    <div class="kpi"><span>نیروی انسانی و تعهدات</span><b>${toPersianDigits(filteredPersonnel.length)} نفر · ${formatRial(totalCommitmentsAmount)}</b></div>
  </div>
  <h2>آنالیز کارانه و حقوق بر اساس واحد سازمانی (خالص پرداختی، جمع مزایا، کارانه و درصد رشد/کاهش)</h2>
  <table>
    <thead><tr><th>#</th><th>واحد</th><th>فیش</th><th>خالص حقوق</th><th>میانگین خالص</th><th>رشد خالص</th><th>جمع مزایا</th><th>میانگین مزایا</th><th>رشد مزایا</th><th>تعداد کارانه</th><th>جمع کارانه</th><th>میانگین کارانه</th><th>رشد کارانه</th></tr></thead>
    <tbody>${unitCompRowsHtml || '<tr><td colspan="13">داده‌ای یافت نشد</td></tr>'}</tbody>
  </table>
  <h2>آنالیز کارانه و حقوق بر اساس اپراتور / رده شغلی</h2>
  <table>
    <thead><tr><th>#</th><th>عنوان / اپراتور</th><th>فیش</th><th>خالص حقوق</th><th>میانگین خالص</th><th>رشد خالص</th><th>جمع مزایا</th><th>میانگین مزایا</th><th>جمع کارانه</th><th>میانگین کارانه</th><th>رشد کارانه</th></tr></thead>
    <tbody>${opRowsHtml || '<tr><td colspan="11">داده‌ای یافت نشد</td></tr>'}</tbody>
  </table>
  <h2>توزیع پرسنل و حقوق پایه در گروه‌های شغلی</h2>
  <table>
    <thead><tr><th>ردیف</th><th>کد گروه</th><th>عنوان گروه شغلی</th><th>تعداد</th><th>سهم</th><th>میانگین پایه</th><th>مجموع پایه</th></tr></thead>
    <tbody>${jgRowsHtml}</tbody>
  </table>
  <h2>وضعیت تعهدات و تضامین پرسنلی</h2>
  <table>
    <thead><tr><th>ردیف</th><th>وضعیت</th><th>تعداد فقره</th><th>بایگانی</th><th>سهم</th><th>مبلغ فعلی</th><th>سقف مجاز</th></tr></thead>
    <tbody>${csRowsHtml}</tbody>
  </table>
</body>
</html>`;
  };

  const handlePrintReport = () => {
    const html = buildPrintableHtml();
    const existing = document.getElementById('hr-smart-dashboard-print');
    if (existing) existing.remove();
    const iframe = document.createElement('iframe');
    iframe.id = 'hr-smart-dashboard-print';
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
      let triggered = false;
      try {
        iframe.contentWindow.addEventListener('beforeprint', () => {
          triggered = true;
        });
      } catch {
        // ignore
      }
      setTimeout(() => {
        try {
          iframe.contentWindow?.focus();
          iframe.contentWindow?.print();
        } catch {
          window.print();
        }
        setTimeout(() => {
          if (!triggered) {
            window.print();
          }
          setTimeout(() => iframe.remove(), 2000);
        }, 400);
      }, 250);
    } else {
      window.print();
    }
  };

  const handleDownloadHtml = () => {
    const html = buildPrintableHtml();
    const blob = new Blob([html], { type: 'text/html;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `گزارش_هوشمند_پرسنل_حقوق_کارانه_${Date.now()}.html`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  const showCompensation = sectionView === 'all' || sectionView === 'compensation';
  const showWorkforce = sectionView === 'all' || sectionView === 'workforce';

  return (
    <div className="space-y-6">
      {/* Header & Smart Filter Bar */}
      <div className="bg-white p-5 rounded-2xl border border-slate-200 space-y-4 no-print">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div>
            <div className="flex items-center gap-2">
              <BarChart3 className="w-5 h-5 text-indigo-600 shrink-0" />
              <h2 className="text-lg font-bold text-slate-900">
                داشبورد گزارش‌گیری هوشمند پرسنل، کارانه و حقوق و دستمزد
              </h2>
            </div>
            <p className="text-xs text-slate-500 mt-1 persian-num">
              آنالیز خالص پرداختی، جمع مزایا و کارانه بر اساس واحد و اپراتور با بررسی کاهش/افزایش و میانگین · {filterSummaryText}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            {canExport && (
              <button
                onClick={handleExportExcel}
                className="flex items-center gap-1.5 px-3.5 py-2 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl text-xs font-bold transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                <FileSpreadsheet className="w-4 h-4" />
                <span>خروجی اکسل جامع</span>
              </button>
            )}
            {canPrint && (
              <>
                <button
                  onClick={handlePrintReport}
                  className="flex items-center gap-1.5 px-3.5 py-2 bg-slate-900 hover:bg-slate-800 text-white rounded-xl text-xs font-bold transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <Printer className="w-4 h-4" />
                  <span>چاپ گزارش (A4)</span>
                </button>
                <button
                  onClick={handleDownloadHtml}
                  title="دانلود نسخه آماده چاپ مستقل برای زمانی که مرورگر پیش‌نمایش پرینت را محدود می‌کند"
                  className="flex items-center gap-1.5 px-3 py-2 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-xl text-xs font-bold transition-colors border border-slate-200 whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <Download className="w-3.5 h-3.5" />
                  <span>فایل چاپی</span>
                </button>
              </>
            )}
          </div>
        </div>

        {/* Section Navigation Switcher */}
        <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-slate-100">
          <div className="flex flex-wrap items-center gap-1 bg-slate-100 p-1 rounded-xl text-xs">
            <button
              type="button"
              onClick={() => setSectionView('all')}
              className={`px-3 py-1.5 rounded-lg font-bold transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                sectionView === 'all' ? 'bg-white text-slate-900 shadow-2xs' : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              نمای یکپارچه کامل
            </button>
            <button
              type="button"
              onClick={() => setSectionView('compensation')}
              className={`px-3 py-1.5 rounded-lg font-bold transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                sectionView === 'compensation' ? 'bg-white text-indigo-700 shadow-2xs' : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              آنالیز کارانه و حقوق (خالص و مزایا · واحد و اپراتور)
            </button>
            <button
              type="button"
              onClick={() => setSectionView('workforce')}
              className={`px-3 py-1.5 rounded-lg font-bold transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                sectionView === 'workforce' ? 'bg-white text-indigo-700 shadow-2xs' : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              پرسنل، گروه‌های شغلی و تعهدات
            </button>
          </div>
        </div>

        {/* Interactive Filters */}
        <div className="pt-3 border-t border-slate-100 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-3 items-end text-xs">
          <div>
            <label className="block text-[11px] font-semibold text-slate-600 mb-1">
              <Filter className="w-3 h-3 inline ml-1 text-indigo-600" />
              واحد سازمانی:
            </label>
            <select
              value={deptFilter}
              onChange={(e) => setDeptFilter(e.target.value)}
              className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs text-slate-800 focus:outline-hidden focus:border-indigo-500"
            >
              <option value="all">همه واحدهای سازمانی</option>
              {departments.map((d) => (
                <option key={d} value={d}>
                  {d}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="block text-[11px] font-semibold text-slate-600 mb-1">نوع استخدام:</label>
            <select
              value={employmentFilter}
              onChange={(e) => setEmploymentFilter(e.target.value)}
              className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs text-slate-800 focus:outline-hidden focus:border-indigo-500"
            >
              <option value="all">همه انواع استخدام</option>
              {employmentTypes.map((t) => (
                <option key={t} value={t}>
                  {t}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="block text-[11px] font-semibold text-slate-600 mb-1">وضعیت اشتغال:</label>
            <select
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
              className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs text-slate-800 focus:outline-hidden focus:border-indigo-500"
            >
              <option value="all">همه وضعیت‌ها</option>
              <option value="فعال">فعال</option>
              <option value="مرخصی">مرخصی</option>
              <option value="ماموریت">ماموریت</option>
              <option value="قطع همکاری">قطع همکاری</option>
            </select>
          </div>

          <div>
            <label className="block text-[11px] font-semibold text-slate-600 mb-1">
              <Calendar className="w-3 h-3 inline ml-1 text-emerald-600" />
              دوره مبنای حقوق:
            </label>
            <select
              value={activePayrollPeriod}
              onChange={(e) => setSelectedPayrollPeriod(e.target.value)}
              className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs text-slate-800 focus:outline-hidden focus:border-indigo-500 persian-num"
            >
              {payrollPeriodsDesc.length === 0 ? (
                <option value="">بدون داده حقوق</option>
              ) : (
                payrollPeriodsDesc.map((p) => (
                  <option key={p} value={p}>
                    {getPeriodLabel(p)}
                  </option>
                ))
              )}
            </select>
          </div>

          <div>
            <label className="block text-[11px] font-semibold text-slate-600 mb-1">
              <Calendar className="w-3 h-3 inline ml-1 text-teal-600" />
              دوره مبنای کارانه:
            </label>
            <select
              value={activeKaranehPeriod}
              onChange={(e) => setSelectedKaranehPeriod(e.target.value)}
              className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs text-slate-800 focus:outline-hidden focus:border-indigo-500 persian-num"
            >
              {karanehPeriodsDesc.length === 0 ? (
                <option value="">بدون داده کارانه</option>
              ) : (
                karanehPeriodsDesc.map((p) => (
                  <option key={p} value={p}>
                    {getPeriodLabel(p)}
                  </option>
                ))
              )}
            </select>
          </div>

          <button
            onClick={handleResetFilters}
            className="flex items-center justify-center gap-1.5 px-3 py-2 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-xl font-bold transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            <span>بازنشانی فیلترها</span>
          </button>
        </div>
      </div>

      {/* ===================================================================== */}
      {/* SECTION A: COMPREHENSIVE KARANEH & PAYROLL ANALYTICS (UNIT & OPERATOR) */}
      {/* ===================================================================== */}
      {showCompensation && (
        <div className="space-y-6">
          {/* 4 Compensation KPI Cards */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            <div className="bg-white p-5 rounded-2xl border border-slate-200 space-y-2">
              <div className="flex items-center justify-between text-slate-500 text-xs">
                <span>جمع خالص پرداختی حقوق</span>
                <Wallet className="w-4 h-4 text-indigo-600" />
              </div>
              <div className="text-xl font-extrabold text-slate-900 tabular-nums persian-num">
                {formatRial(compensationKpis.currNet)}
              </div>
              <div className="flex items-center justify-between gap-2 text-[11px] text-slate-600 persian-num">
                <span>میانگین: <b className="text-slate-900">{formatRial(compensationKpis.avgNet)}</b></span>
                <GrowthBadgeText pct={compensationKpis.netGrowthPct} hasPrev={compensationKpis.hasPrevPayroll} />
              </div>
              <div className="text-[10.5px] text-slate-500 tabular-nums persian-num">
                {toPersianDigits(compensationKpis.payrollCount)} فیش حقوق ·{' '}
                {compensationKpis.hasPrevPayroll
                  ? `ماه قبل: ${formatRial(compensationKpis.prevNet)}`
                  : 'بدون دوره قبل برای مقایسه'}
              </div>
            </div>

            <div className="bg-white p-5 rounded-2xl border border-slate-200 space-y-2">
              <div className="flex items-center justify-between text-slate-500 text-xs">
                <span>جمع کل مزایای حقوق</span>
                <TrendingUp className="w-4 h-4 text-emerald-600" />
              </div>
              <div className="text-xl font-extrabold text-slate-900 tabular-nums persian-num">
                {formatRial(compensationKpis.currBenefits)}
              </div>
              <div className="flex items-center justify-between gap-2 text-[11px] text-slate-600 persian-num">
                <span>میانگین مزایا: <b className="text-slate-900">{formatRial(compensationKpis.avgBenefits)}</b></span>
                <GrowthBadgeText pct={compensationKpis.benefitsGrowthPct} hasPrev={compensationKpis.hasPrevPayroll} />
              </div>
              <div className="text-[10.5px] text-slate-500 tabular-nums persian-num">
                {compensationKpis.hasPrevPayroll
                  ? `اختلاف ماه قبل: ${compensationKpis.benefitsDiff >= 0 ? '+' : ''}${formatRial(compensationKpis.benefitsDiff)}`
                  : `نسبت مزایا به خالص: ${compensationKpis.currNet > 0 ? formatPercent((compensationKpis.currBenefits / compensationKpis.currNet) * 100) : '۰٪'}`}
              </div>
            </div>

            <div className="bg-white p-5 rounded-2xl border border-slate-200 space-y-2">
              <div className="flex items-center justify-between text-slate-500 text-xs">
                <span>جمع کارانه نهایی ({activeKaranehPeriod ? getPeriodLabel(activeKaranehPeriod) : '—'})</span>
                <Award className="w-4 h-4 text-teal-600" />
              </div>
              <div className="text-xl font-extrabold text-slate-900 tabular-nums persian-num">
                {formatRial(compensationKpis.currKaraneh)}
              </div>
              <div className="flex items-center justify-between gap-2 text-[11px] text-slate-600 persian-num">
                <span>میانگین کارانه: <b className="text-slate-900">{formatRial(compensationKpis.avgKaraneh)}</b></span>
                <GrowthBadgeText pct={compensationKpis.karanehGrowthPct} hasPrev={compensationKpis.hasPrevKaraneh} />
              </div>
              <div className="text-[10.5px] text-slate-500 tabular-nums persian-num">
                {toPersianDigits(compensationKpis.karanehCount)} نفر مشمول · {toPersianDigits(compensationKpis.submittedKaranehCount)} ارسال نهایی
              </div>
            </div>

            <div className="bg-white p-5 rounded-2xl border border-slate-200 space-y-2">
              <div className="flex items-center justify-between text-slate-500 text-xs">
                <span>خلاصه دریافتی اپراتورها و کل جبران خدمت</span>
                <UserCog className="w-4 h-4 text-violet-600" />
              </div>
              <div className="text-xl font-extrabold text-slate-900 tabular-nums persian-num">
                {operatorTierRow && operatorTierRow.payrollCount > 0
                  ? formatRial(operatorTierRow.avgNet)
                  : formatRial(compensationKpis.avgCombined)}
              </div>
              <div className="flex items-center justify-between gap-2 text-[11px] text-slate-600 persian-num">
                <span>
                  {operatorTierRow && operatorTierRow.payrollCount > 0
                    ? `میانگین خالص اپراتور (${toPersianDigits(operatorTierRow.payrollCount)} نفر)`
                    : 'میانگین سرانه کل دریافتی'}
                </span>
                <GrowthBadgeText
                  pct={operatorTierRow && operatorTierRow.payrollCount > 0 ? operatorTierRow.avgNetGrowthPct : compensationKpis.combinedGrowthPct}
                  hasPrev={compensationKpis.hasPrevPayroll}
                />
              </div>
              <div className="text-[10.5px] text-slate-500 tabular-nums persian-num">
                مجموع خالص + کارانه: {formatRial(compensationKpis.currCombined)}
              </div>
            </div>
          </div>

          {/* 1. Multi-Period Monthly Trend Chart & Growth Table */}
          <div className="bg-white p-5 rounded-2xl border border-slate-200 space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div>
                <h3 className="text-sm font-bold text-slate-900 flex items-center gap-2">
                  <BarChart3 className="w-4 h-4 text-indigo-600" />
                  نمودار روند ماهانه کارانه، خالص پرداختی و جمع مزایا (بررسی کاهش و افزایش)
                </h3>
                <p className="text-[11px] text-slate-500 mt-0.5">
                  رصد تغییرات دوره‌ای مبالغ کل و میانگین سرانه دریافتی پرسنل بر حسب میلیون ریال
                </p>
              </div>
              <div className="flex items-center gap-1 bg-slate-100 p-1 rounded-xl text-[11px] no-print shrink-0">
                <button
                  type="button"
                  onClick={() => setTrendMode('total')}
                  className={`px-2.5 py-1 rounded-lg font-bold transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                    trendMode === 'total' ? 'bg-white text-indigo-700 shadow-2xs' : 'text-slate-600'
                  }`}
                >
                  مجموع ریالی (م.ر)
                </button>
                <button
                  type="button"
                  onClick={() => setTrendMode('avg')}
                  className={`px-2.5 py-1 rounded-lg font-bold transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                    trendMode === 'avg' ? 'bg-white text-indigo-700 shadow-2xs' : 'text-slate-600'
                  }`}
                >
                  میانگین سرانه هر نفر (م.ر)
                </button>
              </div>
            </div>

            <div className="h-72 w-full min-w-0" dir="ltr">
              {monthlyTrendRows.length > 0 ? (
                <ResponsiveContainer width="100%" height="100%">
                  <ComposedChart data={monthlyTrendRows} margin={{ top: 10, right: 16, left: 4, bottom: 16 }}>
                    <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" vertical={false} />
                    <XAxis
                      dataKey="periodLabel"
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
                    <Tooltip content={<CustomPersianTooltip mode="million" />} />
                    <Legend wrapperStyle={{ fontSize: '11px', fontFamily: 'Vazirmatn' }} />
                    <Bar
                      dataKey={trendMode === 'total' ? 'totalNetM' : 'avgNetM'}
                      name={trendMode === 'total' ? 'خالص پرداختی حقوق (م.ر)' : 'میانگین خالص حقوق (م.ر)'}
                      fill="#4338ca"
                      radius={[5, 5, 0, 0]}
                      maxBarSize={32}
                    />
                    <Bar
                      dataKey={trendMode === 'total' ? 'totalBenefitsM' : 'avgBenefitsM'}
                      name={trendMode === 'total' ? 'جمع مزایا (م.ر)' : 'میانگین مزایا (م.ر)'}
                      fill="#059669"
                      radius={[5, 5, 0, 0]}
                      maxBarSize={32}
                    />
                    <Bar
                      dataKey={trendMode === 'total' ? 'totalKaranehM' : 'avgKaranehM'}
                      name={trendMode === 'total' ? 'کارانه نهایی (م.ر)' : 'میانگین کارانه (م.ر)'}
                      fill="#0d9488"
                      radius={[5, 5, 0, 0]}
                      maxBarSize={32}
                    />
                    <Line
                      type="monotone"
                      dataKey="avgCombinedM"
                      name="میانگین سرانه کل دریافتی (م.ر)"
                      stroke="#d97706"
                      strokeWidth={2.5}
                      dot={{ r: 3.5 }}
                    />
                  </ComposedChart>
                </ResponsiveContainer>
              ) : (
                <div className="h-full flex items-center justify-center text-xs text-slate-400">
                  هنوز داده حقوق یا کارانه‌ای در سامانه برای رسم روند ماهانه ثبت نشده است.
                </div>
              )}
            </div>

            {monthlyTrendRows.length > 0 && (
              <div className="overflow-x-auto border border-slate-200 rounded-xl">
                <table className="w-full text-right text-xs min-w-[920px]">
                  <thead>
                    <tr className="bg-slate-50 border-b border-slate-200 text-slate-700 font-bold">
                      <th className="py-2.5 px-3">دوره</th>
                      <th className="py-2.5 px-3 text-center">تعداد فیش</th>
                      <th className="py-2.5 px-3">جمع خالص حقوق</th>
                      <th className="py-2.5 px-3">میانگین خالص</th>
                      <th className="py-2.5 px-3 text-center">تغییر خالص</th>
                      <th className="py-2.5 px-3">جمع مزایا</th>
                      <th className="py-2.5 px-3">میانگین مزایا</th>
                      <th className="py-2.5 px-3 text-center">تغییر مزایا</th>
                      <th className="py-2.5 px-3">جمع کارانه</th>
                      <th className="py-2.5 px-3">میانگین کارانه</th>
                      <th className="py-2.5 px-3 text-center">تغییر کارانه</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {monthlyTrendRows.map((row, idx) => (
                      <tr key={row.period} className="hover:bg-slate-50/70">
                        <td className="py-2.5 px-3 font-bold text-slate-900 whitespace-nowrap persian-num">{row.periodLabel}</td>
                        <td className="py-2.5 px-3 text-center tabular-nums persian-num">{toPersianDigits(row.payrollCount)}</td>
                        <td className="py-2.5 px-3 font-semibold text-slate-800 tabular-nums persian-num">{formatRial(row.totalNet)}</td>
                        <td className="py-2.5 px-3 text-slate-700 tabular-nums persian-num">{formatRial(row.avgNet)}</td>
                        <td className="py-2.5 px-3 text-center">
                          <GrowthBadgeText pct={row.netGrowthPct} hasPrev={idx > 0} />
                        </td>
                        <td className="py-2.5 px-3 font-semibold text-emerald-800 tabular-nums persian-num">{formatRial(row.totalBenefits)}</td>
                        <td className="py-2.5 px-3 text-slate-700 tabular-nums persian-num">{formatRial(row.avgBenefits)}</td>
                        <td className="py-2.5 px-3 text-center">
                          <GrowthBadgeText pct={row.benefitsGrowthPct} hasPrev={idx > 0} />
                        </td>
                        <td className="py-2.5 px-3 font-semibold text-teal-800 tabular-nums persian-num">{formatRial(row.totalKaraneh)}</td>
                        <td className="py-2.5 px-3 text-slate-700 tabular-nums persian-num">{formatRial(row.avgKaraneh)}</td>
                        <td className="py-2.5 px-3 text-center">
                          <GrowthBadgeText pct={row.karanehGrowthPct} hasPrev={idx > 0} />
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>

          {/* 2. Unit-by-Unit Analysis (خالص حقوق، جمع مزایا و کارانه) */}
          <div className="bg-white p-5 rounded-2xl border border-slate-200 space-y-4">
            <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
              <div>
                <h3 className="text-sm font-bold text-slate-900 flex items-center gap-2">
                  <Building2 className="w-4 h-4 text-indigo-600" />
                  آنالیز کارانه، خالص حقوق و جمع مزایا به تفکیک واحد سازمانی
                </h3>
                <p className="text-[11px] text-slate-500 mt-0.5 persian-num">
                  مقایسه مجموع، میانگین سرانه و درصد افزایش/کاهش هر واحد ({toPersianDigits(unitCompensationStats.length)} واحد)
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-1 bg-slate-100 p-1 rounded-xl text-[11px] no-print shrink-0">
                <button
                  type="button"
                  onClick={() => setUnitChartMode('total')}
                  className={`px-2.5 py-1 rounded-lg font-bold transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                    unitChartMode === 'total' ? 'bg-white text-indigo-700 shadow-2xs' : 'text-slate-600'
                  }`}
                >
                  جمع خالص، مزایا و کارانه
                </button>
                <button
                  type="button"
                  onClick={() => setUnitChartMode('avg')}
                  className={`px-2.5 py-1 rounded-lg font-bold transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                    unitChartMode === 'avg' ? 'bg-white text-indigo-700 shadow-2xs' : 'text-slate-600'
                  }`}
                >
                  میانگین سرانه واحدها
                </button>
                <button
                  type="button"
                  onClick={() => setUnitChartMode('growth')}
                  className={`px-2.5 py-1 rounded-lg font-bold transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                    unitChartMode === 'growth' ? 'bg-white text-indigo-700 shadow-2xs' : 'text-slate-600'
                  }`}
                >
                  درصد افزایش / کاهش (٪)
                </button>
              </div>
            </div>

            <div className="h-72 w-full min-w-0" dir="ltr">
              {unitCompensationStats.length > 0 ? (
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart
                    data={unitCompensationStats.slice(0, 12)}
                    margin={{ top: 10, right: 16, left: 4, bottom: 24 }}
                  >
                    <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" vertical={false} />
                    <XAxis
                      dataKey="key"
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
                    <Tooltip
                      content={
                        <CustomPersianTooltip mode={unitChartMode === 'growth' ? 'percent' : 'million'} />
                      }
                    />
                    <Legend wrapperStyle={{ fontSize: '11px', fontFamily: 'Vazirmatn' }} />
                    {unitChartMode === 'total' && (
                      <>
                        <Bar dataKey="currNetM" name="جمع خالص حقوق (م.ر)" fill="#4338ca" radius={[5, 5, 0, 0]} maxBarSize={24} />
                        <Bar dataKey="currBenefitsM" name="جمع مزایا (م.ر)" fill="#059669" radius={[5, 5, 0, 0]} maxBarSize={24} />
                        <Bar dataKey="currKaranehM" name="جمع کارانه (م.ر)" fill="#0d9488" radius={[5, 5, 0, 0]} maxBarSize={24} />
                      </>
                    )}
                    {unitChartMode === 'avg' && (
                      <>
                        <Bar dataKey="avgNetM" name="میانگین خالص حقوق (م.ر)" fill="#4338ca" radius={[5, 5, 0, 0]} maxBarSize={24} />
                        <Bar dataKey="avgBenefitsM" name="میانگین مزایا (م.ر)" fill="#059669" radius={[5, 5, 0, 0]} maxBarSize={24} />
                        <Bar dataKey="avgKaranehM" name="میانگین کارانه (م.ر)" fill="#0d9488" radius={[5, 5, 0, 0]} maxBarSize={24} />
                      </>
                    )}
                    {unitChartMode === 'growth' && (
                      <>
                        <Bar dataKey="netGrowthPct" name="تغییر خالص حقوق (٪)" fill="#4338ca" radius={[5, 5, 0, 0]} maxBarSize={24} />
                        <Bar dataKey="benefitsGrowthPct" name="تغییر جمع مزایا (٪)" fill="#059669" radius={[5, 5, 0, 0]} maxBarSize={24} />
                        <Bar dataKey="karanehGrowthPct" name="تغییر کارانه (٪)" fill="#d97706" radius={[5, 5, 0, 0]} maxBarSize={24} />
                      </>
                    )}
                  </BarChart>
                </ResponsiveContainer>
              ) : (
                <div className="h-full flex items-center justify-center text-xs text-slate-400">
                  داده‌ای برای مقایسه واحدها در این دوره یافت نشد.
                </div>
              )}
            </div>

            {unitCompensationStats.length > 0 && (
              <div className="overflow-x-auto border border-slate-200 rounded-xl">
                <table className="w-full text-right text-xs min-w-[1060px]">
                  <thead>
                    <tr className="bg-slate-50 border-b border-slate-200 text-slate-700 font-bold">
                      <th className="py-2.5 px-3 text-center w-10">ردیف</th>
                      <th className="py-2.5 px-3">واحد سازمانی</th>
                      <th className="py-2.5 px-3 text-center">فیش حقوق</th>
                      <th className="py-2.5 px-3">جمع خالص حقوق</th>
                      <th className="py-2.5 px-3">میانگین خالص</th>
                      <th className="py-2.5 px-3 text-center">تغییر خالص</th>
                      <th className="py-2.5 px-3">جمع مزایا</th>
                      <th className="py-2.5 px-3">میانگین مزایا</th>
                      <th className="py-2.5 px-3 text-center">تغییر مزایا</th>
                      <th className="py-2.5 px-3 text-center">تعداد کارانه</th>
                      <th className="py-2.5 px-3">جمع کارانه</th>
                      <th className="py-2.5 px-3">میانگین کارانه</th>
                      <th className="py-2.5 px-3 text-center">تغییر کارانه</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {unitCompensationStats.map((u, idx) => (
                      <tr key={u.key} className="hover:bg-slate-50/70">
                        <td className="py-2.5 px-3 text-center text-slate-500 tabular-nums persian-num">{toPersianDigits(idx + 1)}</td>
                        <td className="py-2.5 px-3 font-bold text-slate-900 whitespace-nowrap">{u.key}</td>
                        <td className="py-2.5 px-3 text-center tabular-nums persian-num">{toPersianDigits(u.payrollCount)}</td>
                        <td className="py-2.5 px-3 font-semibold text-indigo-900 tabular-nums persian-num">{formatRial(u.currNet)}</td>
                        <td className="py-2.5 px-3 text-slate-700 tabular-nums persian-num">{formatRial(u.avgNet)}</td>
                        <td className="py-2.5 px-3 text-center">
                          <GrowthBadgeText pct={u.netGrowthPct} hasPrev={Boolean(prevPayrollPeriod)} />
                        </td>
                        <td className="py-2.5 px-3 font-semibold text-emerald-800 tabular-nums persian-num">{formatRial(u.currBenefits)}</td>
                        <td className="py-2.5 px-3 text-slate-700 tabular-nums persian-num">{formatRial(u.avgBenefits)}</td>
                        <td className="py-2.5 px-3 text-center">
                          <GrowthBadgeText pct={u.benefitsGrowthPct} hasPrev={Boolean(prevPayrollPeriod)} />
                        </td>
                        <td className="py-2.5 px-3 text-center tabular-nums persian-num">{toPersianDigits(u.karanehCount)}</td>
                        <td className="py-2.5 px-3 font-semibold text-teal-800 tabular-nums persian-num">{formatRial(u.currKaraneh)}</td>
                        <td className="py-2.5 px-3 text-slate-700 tabular-nums persian-num">{formatRial(u.avgKaraneh)}</td>
                        <td className="py-2.5 px-3 text-center">
                          <GrowthBadgeText pct={u.karanehGrowthPct} hasPrev={Boolean(prevKaranehPeriod)} />
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>

          {/* 3. Operator-Level Deep Analytics (عنوان اپراتور / رده شغلی / کاربر ثبت‌کننده) */}
          <div className="bg-white p-5 rounded-2xl border border-slate-200 space-y-4">
            <div className="flex flex-col xl:flex-row xl:items-center justify-between gap-3">
              <div>
                <h3 className="text-sm font-bold text-slate-900 flex items-center gap-2">
                  <UserCog className="w-4 h-4 text-violet-600" />
                  تحلیل تخصصی کارانه و حقوق بر اساس اپراتور (خالص، جمع مزایا، میانگین و رشد/کاهش)
                </h3>
                <p className="text-[11px] text-slate-500 mt-0.5">
                  بررسی دقیق در ۳ سطح: عناوین شغلی اپراتورها، ۵ رده سازمانی و اپراتورهای ثبت/تأییدکننده سامانه
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-2 no-print">
                <div className="flex items-center gap-1 bg-slate-100 p-1 rounded-xl text-[11px]">
                  <button
                    type="button"
                    onClick={() => setOperatorViewTab('titles')}
                    className={`px-2.5 py-1 rounded-lg font-bold transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                      operatorViewTab === 'titles' ? 'bg-white text-violet-700 shadow-2xs' : 'text-slate-600'
                    }`}
                  >
                    عناوین اپراتوری ({toPersianDigits(operatorTitlesCompensationStats.length)})
                  </button>
                  <button
                    type="button"
                    onClick={() => setOperatorViewTab('roles')}
                    className={`px-2.5 py-1 rounded-lg font-bold transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                      operatorViewTab === 'roles' ? 'bg-white text-violet-700 shadow-2xs' : 'text-slate-600'
                    }`}
                  >
                    رده‌های سازمانی (اپراتور تا مدیر)
                  </button>
                  <button
                    type="button"
                    onClick={() => setOperatorViewTab('submitters')}
                    className={`px-2.5 py-1 rounded-lg font-bold transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                      operatorViewTab === 'submitters' ? 'bg-white text-violet-700 shadow-2xs' : 'text-slate-600'
                    }`}
                  >
                    اپراتور ثبت‌کننده سامانه ({toPersianDigits(submitterCompensationStats.length)})
                  </button>
                </div>

                <div className="flex items-center gap-1 bg-slate-100 p-1 rounded-xl text-[11px]">
                  <button
                    type="button"
                    onClick={() => setOperatorChartMode('total')}
                    className={`px-2 py-1 rounded-lg font-bold transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                      operatorChartMode === 'total' ? 'bg-white text-slate-900 shadow-2xs' : 'text-slate-600'
                    }`}
                  >
                    جمع
                  </button>
                  <button
                    type="button"
                    onClick={() => setOperatorChartMode('avg')}
                    className={`px-2 py-1 rounded-lg font-bold transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                      operatorChartMode === 'avg' ? 'bg-white text-slate-900 shadow-2xs' : 'text-slate-600'
                    }`}
                  >
                    میانگین
                  </button>
                  <button
                    type="button"
                    onClick={() => setOperatorChartMode('growth')}
                    className={`px-2 py-1 rounded-lg font-bold transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                      operatorChartMode === 'growth' ? 'bg-white text-slate-900 shadow-2xs' : 'text-slate-600'
                    }`}
                  >
                    رشد/کاهش ٪
                  </button>
                </div>
              </div>
            </div>

            <div className="h-72 w-full min-w-0" dir="ltr">
              {activeOperatorStats.length > 0 ? (
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart
                    data={activeOperatorStats.slice(0, 12)}
                    margin={{ top: 10, right: 16, left: 4, bottom: 24 }}
                  >
                    <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" vertical={false} />
                    <XAxis
                      dataKey="key"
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
                    <Tooltip
                      content={
                        <CustomPersianTooltip mode={operatorChartMode === 'growth' ? 'percent' : 'million'} />
                      }
                    />
                    <Legend wrapperStyle={{ fontSize: '11px', fontFamily: 'Vazirmatn' }} />
                    {operatorChartMode === 'total' && (
                      <>
                        <Bar dataKey="currNetM" name="خالص حقوق (م.ر)" fill="#6d28d9" radius={[5, 5, 0, 0]} maxBarSize={24} />
                        <Bar dataKey="currBenefitsM" name="جمع مزایا (م.ر)" fill="#059669" radius={[5, 5, 0, 0]} maxBarSize={24} />
                        <Bar dataKey="currKaranehM" name="کارانه نهایی (م.ر)" fill="#0d9488" radius={[5, 5, 0, 0]} maxBarSize={24} />
                      </>
                    )}
                    {operatorChartMode === 'avg' && (
                      <>
                        <Bar dataKey="avgNetM" name="میانگین خالص (م.ر)" fill="#6d28d9" radius={[5, 5, 0, 0]} maxBarSize={24} />
                        <Bar dataKey="avgBenefitsM" name="میانگین مزایا (م.ر)" fill="#059669" radius={[5, 5, 0, 0]} maxBarSize={24} />
                        <Bar dataKey="avgKaranehM" name="میانگین کارانه (م.ر)" fill="#0d9488" radius={[5, 5, 0, 0]} maxBarSize={24} />
                      </>
                    )}
                    {operatorChartMode === 'growth' && (
                      <>
                        <Bar dataKey="netGrowthPct" name="تغییر خالص (٪)" fill="#6d28d9" radius={[5, 5, 0, 0]} maxBarSize={24} />
                        <Bar dataKey="benefitsGrowthPct" name="تغییر مزایا (٪)" fill="#059669" radius={[5, 5, 0, 0]} maxBarSize={24} />
                        <Bar dataKey="karanehGrowthPct" name="تغییر کارانه (٪)" fill="#d97706" radius={[5, 5, 0, 0]} maxBarSize={24} />
                      </>
                    )}
                  </BarChart>
                </ResponsiveContainer>
              ) : (
                <div className="h-full flex items-center justify-center text-xs text-slate-400">
                  {operatorViewTab === 'titles'
                    ? 'در دوره فعلی ردیفی با عنوان شغلی «اپراتور» یافت نشد؛ برای مقایسه همه رده‌ها تب «رده‌های سازمانی» را بزنید.'
                    : 'داده‌ای در این دسته‌بندی یافت نشد.'}
                </div>
              )}
            </div>

            {activeOperatorStats.length > 0 && (
              <div className="overflow-x-auto border border-slate-200 rounded-xl">
                <table className="w-full text-right text-xs min-w-[1060px]">
                  <thead>
                    <tr className="bg-slate-50 border-b border-slate-200 text-slate-700 font-bold">
                      <th className="py-2.5 px-3 text-center w-10">ردیف</th>
                      <th className="py-2.5 px-3">
                        {operatorViewTab === 'titles'
                          ? 'عنوان شغل / پست اپراتوری'
                          : operatorViewTab === 'roles'
                          ? 'رده سازمانی'
                          : 'اپراتور ثبت / تأییدکننده'}
                      </th>
                      <th className="py-2.5 px-3 text-center">فیش حقوق</th>
                      <th className="py-2.5 px-3">جمع خالص حقوق</th>
                      <th className="py-2.5 px-3">میانگین خالص</th>
                      <th className="py-2.5 px-3 text-center">رشد خالص</th>
                      <th className="py-2.5 px-3">جمع مزایا</th>
                      <th className="py-2.5 px-3">میانگین مزایا</th>
                      <th className="py-2.5 px-3 text-center">رشد مزایا</th>
                      <th className="py-2.5 px-3 text-center">تعداد کارانه</th>
                      <th className="py-2.5 px-3">جمع کارانه</th>
                      <th className="py-2.5 px-3">میانگین کارانه</th>
                      <th className="py-2.5 px-3 text-center">رشد کارانه</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {activeOperatorStats.map((row, idx) => (
                      <tr key={row.key} className="hover:bg-slate-50/70">
                        <td className="py-2.5 px-3 text-center text-slate-500 tabular-nums persian-num">{toPersianDigits(idx + 1)}</td>
                        <td className="py-2.5 px-3 font-bold text-slate-900 whitespace-nowrap">{row.key}</td>
                        <td className="py-2.5 px-3 text-center tabular-nums persian-num">{toPersianDigits(row.payrollCount)}</td>
                        <td className="py-2.5 px-3 font-semibold text-violet-900 tabular-nums persian-num">{formatRial(row.currNet)}</td>
                        <td className="py-2.5 px-3 text-slate-700 tabular-nums persian-num">{formatRial(row.avgNet)}</td>
                        <td className="py-2.5 px-3 text-center">
                          <GrowthBadgeText pct={row.netGrowthPct} hasPrev={Boolean(prevPayrollPeriod)} />
                        </td>
                        <td className="py-2.5 px-3 font-semibold text-emerald-800 tabular-nums persian-num">{formatRial(row.currBenefits)}</td>
                        <td className="py-2.5 px-3 text-slate-700 tabular-nums persian-num">{formatRial(row.avgBenefits)}</td>
                        <td className="py-2.5 px-3 text-center">
                          <GrowthBadgeText pct={row.benefitsGrowthPct} hasPrev={Boolean(prevPayrollPeriod)} />
                        </td>
                        <td className="py-2.5 px-3 text-center tabular-nums persian-num">{toPersianDigits(row.karanehCount)}</td>
                        <td className="py-2.5 px-3 font-semibold text-teal-800 tabular-nums persian-num">{formatRial(row.currKaraneh)}</td>
                        <td className="py-2.5 px-3 text-slate-700 tabular-nums persian-num">{formatRial(row.avgKaraneh)}</td>
                        <td className="py-2.5 px-3 text-center">
                          <GrowthBadgeText pct={row.karanehGrowthPct} hasPrev={Boolean(prevKaranehPeriod)} />
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      )}

      {/* ===================================================================== */}
      {/* SECTION B: WORKFORCE, JOB GROUPS & COMMITMENTS ANALYTICS               */}
      {/* ===================================================================== */}
      {showWorkforce && (
        <div className="space-y-6">
          {/* Top 4 Workforce KPI Cards */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            <div className="bg-white p-5 rounded-2xl border border-slate-200 space-y-2">
              <div className="flex items-center justify-between text-slate-500 text-xs">
                <span>نیروی انسانی در محدوده</span>
                <Users className="w-4 h-4 text-indigo-600" />
              </div>
              <div className="text-2xl font-extrabold text-slate-900 tabular-nums persian-num">
                {toPersianDigits(filteredPersonnel.length)} <span className="text-xs font-semibold text-slate-500">نفر</span>
              </div>
              <div className="text-[11px] text-slate-600 persian-num">
                {toPersianDigits(activePersonnelCount)} فعال · {toPersianDigits(docsCompletedCount)} پرونده دارای مدارک هویتی
              </div>
            </div>

            <div className="bg-white p-5 rounded-2xl border border-slate-200 space-y-2">
              <div className="flex items-center justify-between text-slate-500 text-xs">
                <span>گروه‌های شغلی فعال</span>
                <Award className="w-4 h-4 text-violet-600" />
              </div>
              <div className="text-2xl font-extrabold text-slate-900 tabular-nums persian-num">
                {toPersianDigits(jobGroupStats.filter((g) => g.count > 0).length)}{' '}
                <span className="text-xs font-semibold text-slate-500">گروه</span>
              </div>
              <div className="text-[11px] text-slate-600 truncate">
                گروه غالب: <b className="text-slate-800">{dominantGroup ? `${dominantGroup.code} (${toPersianDigits(dominantGroup.count)} نفر)` : '—'}</b>
              </div>
            </div>

            <div className="bg-white p-5 rounded-2xl border border-slate-200 space-y-2">
              <div className="flex items-center justify-between text-slate-500 text-xs">
                <span>اسناد تعهدات و تضامین</span>
                <FileCheck className="w-4 h-4 text-amber-600" />
              </div>
              <div className="text-2xl font-extrabold text-slate-900 tabular-nums persian-num">
                {toPersianDigits(filteredCommitments.length)}{' '}
                <span className="text-xs font-semibold text-slate-500">فقره</span>
              </div>
              <div className="text-[11px] text-slate-600 persian-num">
                {toPersianDigits(activeCommitmentsCount)} جاری و معتبر · {toPersianDigits(filteredCommitments.filter((c) => c.isArchived).length)} بایگانی
              </div>
            </div>

            <div className="bg-white p-5 rounded-2xl border border-slate-200 space-y-2">
              <div className="flex items-center justify-between text-slate-500 text-xs">
                <span>مجموع تعهدات ریالی</span>
                <ShieldCheck className="w-4 h-4 text-emerald-600" />
              </div>
              <div className="text-xl font-extrabold text-slate-900 tabular-nums persian-num">
                {formatRial(totalCommitmentsAmount)}
              </div>
              <div className="flex items-center justify-between text-[11px] text-slate-600 persian-num">
                <span>حقوق پایه: {formatRial(totalBaseSalary)}</span>
                <label className="inline-flex items-center gap-1 cursor-pointer select-none no-print">
                  <input
                    type="checkbox"
                    checked={includeArchivedCommitments}
                    onChange={(e) => setIncludeArchivedCommitments(e.target.checked)}
                    className="w-3.5 h-3.5 rounded text-indigo-600"
                  />
                  <span>با بایگانی</span>
                </label>
              </div>
            </div>
          </div>

          {/* Primary Charts Row: Job Groups Distribution (Bar + Pie) */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
            <div className="lg:col-span-7 bg-white p-5 rounded-2xl border border-slate-200 space-y-4">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                <div>
                  <h3 className="text-sm font-bold text-slate-900 flex items-center gap-2">
                    <Layers className="w-4 h-4 text-indigo-600" />
                    نمودار میله‌ای توزیع گروه‌های شغلی پرسنل
                  </h3>
                  <p className="text-[11px] text-slate-500 mt-0.5">
                    مقایسه فراوانی نیروها و میانگین حقوق پایه در هر گروه شغلی
                  </p>
                </div>
                <div className="flex items-center gap-1 bg-slate-100 p-1 rounded-xl text-[11px] no-print">
                  <button
                    onClick={() => setJobGroupMetric('count')}
                    className={`px-2.5 py-1 rounded-lg font-bold transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                      jobGroupMetric === 'count' ? 'bg-white text-indigo-700 shadow-2xs' : 'text-slate-600'
                    }`}
                  >
                    تعداد پرسنل
                  </button>
                  <button
                    onClick={() => setJobGroupMetric('salary')}
                    className={`px-2.5 py-1 rounded-lg font-bold transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                      jobGroupMetric === 'salary' ? 'bg-white text-indigo-700 shadow-2xs' : 'text-slate-600'
                    }`}
                  >
                    میانگین پایه (میلیون ریال)
                  </button>
                </div>
              </div>

              <div className="h-72 w-full min-w-0" dir="ltr">
                {jobGroupStats.length > 0 ? (
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={jobGroupStats} margin={{ top: 10, right: 16, left: 4, bottom: 16 }}>
                      <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" vertical={false} />
                      <XAxis
                        dataKey="shortLabel"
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
                      <Tooltip
                        content={
                          <CustomPersianTooltip mode={jobGroupMetric === 'salary' ? 'million' : 'count'} />
                        }
                      />
                      <Bar
                        dataKey={jobGroupMetric === 'count' ? 'count' : 'avgSalaryMillion'}
                        name={jobGroupMetric === 'count' ? 'تعداد پرسنل' : 'میانگین حقوق پایه'}
                        radius={[8, 8, 0, 0]}
                        maxBarSize={52}
                      >
                        {jobGroupStats.map((entry, idx) => (
                          <Cell key={idx} fill={entry.color} />
                        ))}
                      </Bar>
                    </BarChart>
                  </ResponsiveContainer>
                ) : (
                  <div className="h-full flex items-center justify-center text-xs text-slate-400">
                    داده‌ای برای رسم نمودار گروه‌های شغلی در این فیلتر یافت نشد.
                  </div>
                )}
              </div>
            </div>

            <div className="lg:col-span-5 bg-white p-5 rounded-2xl border border-slate-200 space-y-4">
              <div>
                <h3 className="text-sm font-bold text-slate-900 flex items-center gap-2">
                  <PieChartIcon className="w-4 h-4 text-violet-600" />
                  نمودار دایره‌ای سهم گروه‌های شغلی
                </h3>
                <p className="text-[11px] text-slate-500 mt-0.5">
                  نسبت پراکندگی سرمایه انسانی در سطوح و گروه‌های شغلی
                </p>
              </div>

              <div className="h-60 w-full min-w-0" dir="ltr">
                {jobGroupStats.some((g) => g.count > 0) ? (
                  <ResponsiveContainer width="100%" height="100%">
                    <PieChart>
                      <Pie
                        data={jobGroupStats.filter((g) => g.count > 0)}
                        dataKey="count"
                        nameKey="shortLabel"
                        cx="50%"
                        cy="50%"
                        innerRadius={52}
                        outerRadius={86}
                        paddingAngle={3}
                      >
                        {jobGroupStats
                          .filter((g) => g.count > 0)
                          .map((entry, idx) => (
                            <Cell key={idx} fill={entry.color} stroke="#ffffff" strokeWidth={2} />
                          ))}
                      </Pie>
                      <Tooltip content={<CustomPersianTooltip mode="count" />} />
                    </PieChart>
                  </ResponsiveContainer>
                ) : (
                  <div className="h-full flex items-center justify-center text-xs text-slate-400">
                    پرسنلی با گروه شغلی در این محدوده یافت نشد.
                  </div>
                )}
              </div>

              <div className="grid grid-cols-2 gap-2 pt-1 text-[11px]">
                {jobGroupStats
                  .filter((g) => g.count > 0)
                  .map((g, idx) => (
                    <div
                      key={idx}
                      className="flex items-center justify-between gap-2 px-2.5 py-1.5 bg-slate-50 rounded-lg border border-slate-100"
                    >
                      <span className="flex items-center gap-1.5 text-slate-700 truncate">
                        <span className="w-2.5 h-2.5 rounded-xs shrink-0" style={{ backgroundColor: g.color }} />
                        <span className="truncate">{g.shortLabel}</span>
                      </span>
                      <span className="font-bold text-slate-900 tabular-nums persian-num shrink-0">
                        {toPersianDigits(g.count)} ({formatPercent(g.percent)})
                      </span>
                    </div>
                  ))}
              </div>
            </div>
          </div>

          {/* Secondary Charts Row: Commitments Status (Pie + Bar) */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
            <div className="lg:col-span-5 bg-white p-5 rounded-2xl border border-slate-200 space-y-4">
              <div className="flex items-center justify-between gap-2">
                <div>
                  <h3 className="text-sm font-bold text-slate-900 flex items-center gap-2">
                    <FileCheck className="w-4 h-4 text-emerald-600" />
                    نمودار دایره‌ای وضعیت تعهدات و تضامین
                  </h3>
                  <p className="text-[11px] text-slate-500 mt-0.5">
                    ترکیب وضعیت اسناد تعهد حسابداری، سفته، چک و تعهد خدمت
                  </p>
                </div>
                <div className="flex items-center gap-1 bg-slate-100 p-1 rounded-xl text-[11px] no-print shrink-0">
                  <button
                    onClick={() => setCommitmentMetric('count')}
                    className={`px-2 py-1 rounded-lg font-bold transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                      commitmentMetric === 'count' ? 'bg-white text-emerald-700 shadow-2xs' : 'text-slate-600'
                    }`}
                  >
                    تعداد
                  </button>
                  <button
                    onClick={() => setCommitmentMetric('amount')}
                    className={`px-2 py-1 rounded-lg font-bold transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                      commitmentMetric === 'amount' ? 'bg-white text-emerald-700 shadow-2xs' : 'text-slate-600'
                    }`}
                  >
                    مبلغ
                  </button>
                </div>
              </div>

              <div className="h-60 w-full min-w-0" dir="ltr">
                {commitmentStatusStats.some((s) => s.count > 0) ? (
                  <ResponsiveContainer width="100%" height="100%">
                    <PieChart>
                      <Pie
                        data={commitmentStatusStats.filter((s) =>
                          commitmentMetric === 'count' ? s.count > 0 : s.amountMillion > 0
                        )}
                        dataKey={commitmentMetric === 'count' ? 'count' : 'amountMillion'}
                        nameKey="status"
                        cx="50%"
                        cy="50%"
                        innerRadius={50}
                        outerRadius={84}
                        paddingAngle={3}
                      >
                        {commitmentStatusStats
                          .filter((s) => (commitmentMetric === 'count' ? s.count > 0 : s.amountMillion > 0))
                          .map((entry, idx) => (
                            <Cell key={idx} fill={entry.color} stroke="#ffffff" strokeWidth={2} />
                          ))}
                      </Pie>
                      <Tooltip
                        content={
                          <CustomPersianTooltip mode={commitmentMetric === 'amount' ? 'million' : 'count'} />
                        }
                      />
                    </PieChart>
                  </ResponsiveContainer>
                ) : (
                  <div className="h-full flex items-center justify-center text-xs text-slate-400">
                    سند تعهدی در محدوده فیلتر یافت نشد.
                  </div>
                )}
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-[11px]">
                {commitmentStatusStats.map((s, idx) => (
                  <div
                    key={idx}
                    className="flex items-center justify-between gap-2 px-2.5 py-1.5 bg-slate-50 rounded-lg border border-slate-100"
                  >
                    <span className="flex items-center gap-1.5 text-slate-700 truncate">
                      <span className="w-2.5 h-2.5 rounded-xs shrink-0" style={{ backgroundColor: s.color }} />
                      <span className="truncate">{s.status}</span>
                    </span>
                    <span className="font-bold text-slate-900 tabular-nums persian-num shrink-0">
                      {toPersianDigits(s.count)} ({formatPercent(s.percent)})
                    </span>
                  </div>
                ))}
              </div>
            </div>

            <div className="lg:col-span-7 bg-white p-5 rounded-2xl border border-slate-200 space-y-4">
              <div>
                <h3 className="text-sm font-bold text-slate-900 flex items-center gap-2">
                  <BarChart3 className="w-4 h-4 text-amber-600" />
                  نمودار میله‌ای وضعیت مالی تعهدات (تعهد فعلی، دریافتی قبلی و سقف مجاز)
                </h3>
                <p className="text-[11px] text-slate-500 mt-0.5">
                  مقایسه بار مالی تعهدات بر حسب میلیون ریال در تفکیک وضعیت اسناد
                </p>
              </div>

              <div className="h-72 w-full min-w-0" dir="ltr">
                {commitmentStatusStats.some((s) => s.count > 0) ? (
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart
                      data={commitmentStatusStats}
                      margin={{ top: 10, right: 16, left: 4, bottom: 16 }}
                    >
                      <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" vertical={false} />
                      <XAxis
                        dataKey="status"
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
                      <Tooltip content={<CustomPersianTooltip mode="million" />} />
                      <Legend wrapperStyle={{ fontSize: '11px', fontFamily: 'Vazirmatn' }} />
                      <Bar
                        dataKey="amountMillion"
                        name="مبلغ تعهد فعلی (م.ر)"
                        fill="#4338ca"
                        radius={[6, 6, 0, 0]}
                        maxBarSize={36}
                      />
                      <Bar
                        dataKey="previouslyTakenMillion"
                        name="قبلاً دریافت‌شده (م.ر)"
                        fill="#d97706"
                        radius={[6, 6, 0, 0]}
                        maxBarSize={36}
                      />
                      <Bar
                        dataKey="maxAllowedMillion"
                        name="سقف مجاز کل (م.ر)"
                        fill="#0d9488"
                        radius={[6, 6, 0, 0]}
                        maxBarSize={36}
                      />
                    </BarChart>
                  </ResponsiveContainer>
                ) : (
                  <div className="h-full flex items-center justify-center text-xs text-slate-400">
                    داده مالی تعهدات برای نمایش وجود ندارد.
                  </div>
                )}
              </div>
            </div>
          </div>

          {/* Detailed Workforce Tables */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
            <div className="bg-white rounded-2xl border border-slate-200 overflow-hidden">
              <div className="p-4 border-b border-slate-100 flex items-center justify-between">
                <h3 className="text-xs font-bold text-slate-900">جدول تحلیلی گروه‌های شغلی</h3>
                <span className="text-[11px] text-slate-500 persian-num">
                  جمع پرسنل: {toPersianDigits(filteredPersonnel.length)} نفر
                </span>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-right text-xs">
                  <thead>
                    <tr className="bg-slate-50 border-b border-slate-200 text-slate-700 font-bold">
                      <th className="py-2.5 px-3">گروه</th>
                      <th className="py-2.5 px-3">عنوان</th>
                      <th className="py-2.5 px-3 text-center">تعداد</th>
                      <th className="py-2.5 px-3 text-center">سهم</th>
                      <th className="py-2.5 px-3">میانگین حقوق پایه</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {jobGroupStats.map((g, i) => (
                      <tr key={i} className="hover:bg-slate-50">
                        <td className="py-2.5 px-3 font-bold text-slate-900">{g.code}</td>
                        <td className="py-2.5 px-3 text-slate-600">{g.title}</td>
                        <td className="py-2.5 px-3 text-center font-bold tabular-nums persian-num">{toPersianDigits(g.count)}</td>
                        <td className="py-2.5 px-3 text-center text-indigo-700 font-semibold tabular-nums persian-num">
                          {formatPercent(g.percent)}
                        </td>
                        <td className="py-2.5 px-3 font-semibold text-slate-800 tabular-nums persian-num">
                          {g.count > 0 ? formatRial(g.avgSalary) : '—'}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>

            <div className="bg-white rounded-2xl border border-slate-200 overflow-hidden">
              <div className="p-4 border-b border-slate-100 flex items-center justify-between">
                <h3 className="text-xs font-bold text-slate-900">خلاصه واحدهای سازمانی و ریسک تعهدات</h3>
                <span className="text-[11px] text-slate-500 persian-num">
                  {toPersianDigits(departmentBreakdown.length)} واحد فعال
                </span>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-right text-xs">
                  <thead>
                    <tr className="bg-slate-50 border-b border-slate-200 text-slate-700 font-bold">
                      <th className="py-2.5 px-3">واحد سازمانی</th>
                      <th className="py-2.5 px-3 text-center">کل / فعال</th>
                      <th className="py-2.5 px-3 text-center">تعداد تعهدات</th>
                      <th className="py-2.5 px-3">جمع حقوق پایه</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {departmentBreakdown.map((d, i) => (
                      <tr key={i} className="hover:bg-slate-50">
                        <td className="py-2.5 px-3 font-bold text-slate-900">{d.department}</td>
                        <td className="py-2.5 px-3 text-center tabular-nums persian-num">
                          {toPersianDigits(d.count)} / {toPersianDigits(d.activeCount)}
                        </td>
                        <td className="py-2.5 px-3 text-center font-semibold text-amber-700 tabular-nums persian-num">
                          {toPersianDigits(d.commitmentsCount)} فقره
                        </td>
                        <td className="py-2.5 px-3 font-semibold text-slate-800 tabular-nums persian-num">
                          {formatRial(d.totalSalary)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
