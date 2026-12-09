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
import * as XLSX from 'xlsx';
import {
  UserCog,
  Users,
  Wallet,
  TrendingUp,
  Award,
  FileCheck,
  Printer,
  FileText,
  FileSpreadsheet,
  Filter,
  RotateCcw,
  Layers,
  Calendar,
  ArrowUpRight,
  ArrowDownRight,
  Minus,
  Coins,
} from 'lucide-react';
import {
  Personnel,
  KaranehRecord,
  PayrollRecord,
  JobGroup,
  JobClassificationRecord,
  PersonnelCommitment,
  GranularDashboardReportPermissions,
} from '../types';
import {
  formatRial,
  formatPercent,
  toPersianDigits,
  getPeriodLabel,
  toEnglishDigits,
} from '../utils/persian';
import {
  CeoPrintModal,
  CeoPrintSectionPayload,
  SectionActionButtons,
} from './CeoPrintModal';
import { classifyPayrollRoleTier, ROLE_TIER_ORDER } from '../utils/payrollAnalytics';

interface HrManagerDashboardProps {
  personnel: Personnel[];
  karanehList: KaranehRecord[];
  payrollList: PayrollRecord[];
  jobGroups: JobGroup[];
  jobClassifications: JobClassificationRecord[];
  commitments: PersonnelCommitment[];
  granularPermissions?: GranularDashboardReportPermissions;
  isSuperAdmin?: boolean;
}

type HrSectionTab = 'overview' | 'benefits' | 'payroll' | 'karaneh' | 'workforce' | 'commitments';

const PALETTE = [
  '#4338ca', // indigo-700
  '#0d9488', // teal-600
  '#0284c7', // sky-600
  '#d97706', // amber-600
  '#7c3aed', // violet-600
  '#059669', // emerald-600
  '#be123c', // rose-700
  '#475569', // slate-600
];

const num = (v: unknown): number => {
  if (typeof v === 'number') return Number.isFinite(v) ? v : 0;
  if (typeof v === 'string') {
    const clean = toEnglishDigits(v).replace(/[^\d.-]/g, '');
    const parsed = Number(clean);
    return Number.isFinite(parsed) ? parsed : 0;
  }
  return 0;
};

const normText = (v?: string): string =>
  String(v || '')
    .replace(/\u200c/g, ' ')
    .replace(/[يی]/g, 'ی')
    .replace(/[كک]/g, 'ک')
    .replace(/\s+/g, ' ')
    .trim();

const calcGrowth = (curr: number, prev: number): number => {
  if (prev > 0) return Number((((curr - prev) / prev) * 100).toFixed(1));
  if (curr > 0 && prev === 0) return 100;
  return 0;
};

const formatMillion = (rial: number): number => Number((rial / 1_000_000).toFixed(2));

const DeltaBadge: React.FC<{ value: number; hasBaseline: boolean }> = ({ value, hasBaseline }) => {
  if (!hasBaseline) {
    return <span className="text-[11px] text-slate-400">بدون ماه مبنا</span>;
  }
  if (value > 0) {
    return (
      <span className="inline-flex items-center gap-0.5 text-[11px] font-bold text-emerald-700 persian-num tabular-nums">
        <ArrowUpRight className="w-3.5 h-3.5 shrink-0" />
        +{formatPercent(value)}
      </span>
    );
  }
  if (value < 0) {
    return (
      <span className="inline-flex items-center gap-0.5 text-[11px] font-bold text-rose-700 persian-num tabular-nums">
        <ArrowDownRight className="w-3.5 h-3.5 shrink-0" />
        {formatPercent(value)}
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-0.5 text-[11px] font-semibold text-slate-500 persian-num tabular-nums">
      <Minus className="w-3 h-3 shrink-0" />
      ۰٪ (ثابت)
    </span>
  );
};

export const HrManagerDashboard: React.FC<HrManagerDashboardProps> = ({
  personnel,
  karanehList,
  payrollList,
  jobGroups,
  jobClassifications,
  commitments,
  granularPermissions,
  isSuperAdmin = false,
}) => {
  const canPrint = isSuperAdmin || Boolean(granularPermissions?.print);
  const canExportExcel = isSuperAdmin || Boolean(granularPermissions?.exportExcel);

  const [activeSection, setActiveSection] = useState<HrSectionTab>('overview');
  const [deptFilter, setDeptFilter] = useState<string>('all');
  const [currentPeriod, setCurrentPeriod] = useState<string>('');
  const [baselinePeriod, setBaselinePeriod] = useState<string>('');
  const [printPayload, setPrintPayload] = useState<CeoPrintSectionPayload | null>(null);

  // Personnel quick map by code/id for filling missing departments
  const personnelMap = useMemo(() => {
    const byCode = new Map<string, Personnel>();
    const byId = new Map<string, Personnel>();
    for (const p of personnel) {
      byId.set(p.id, p);
      const code = toEnglishDigits(p.personnelCode || '').trim();
      if (code && !byCode.has(code)) byCode.set(code, p);
    }
    return { byCode, byId };
  }, [personnel]);

  const resolveDept = (explicitDept?: string, code?: string, pid?: string): string => {
    const clean = normText(explicitDept);
    if (clean) return clean;
    const p =
      (pid ? personnelMap.byId.get(pid) : undefined) ||
      (code ? personnelMap.byCode.get(toEnglishDigits(code).trim()) : undefined);
    return normText(p?.department) || 'سایر واحدها';
  };

  // All sorted periods across Payroll & Karaneh (descending for selector, ascending for charts)
  const allPeriodsDesc = useMemo(() => {
    const set = new Set<string>();
    payrollList.forEach((r) => {
      if (r.period?.trim()) set.add(toEnglishDigits(r.period).trim());
    });
    karanehList.forEach((k) => {
      if (k.period?.trim()) set.add(toEnglishDigits(k.period).trim());
    });
    return Array.from(set).sort((a, b) => b.localeCompare(a, 'en', { numeric: true }));
  }, [payrollList, karanehList]);

  const allPeriodsAsc = useMemo(() => [...allPeriodsDesc].reverse(), [allPeriodsDesc]);

  useEffect(() => {
    if (allPeriodsDesc.length === 0) return;
    if (!currentPeriod || !allPeriodsDesc.includes(currentPeriod)) {
      setCurrentPeriod(allPeriodsDesc[0]);
      setBaselinePeriod(allPeriodsDesc[1] || '');
    } else if (baselinePeriod && !allPeriodsDesc.includes(baselinePeriod)) {
      setBaselinePeriod(allPeriodsDesc.find((p) => p !== currentPeriod) || '');
    }
  }, [allPeriodsDesc, currentPeriod, baselinePeriod]);

  // All departments across datasets
  const departmentOptions = useMemo(() => {
    const set = new Set<string>();
    personnel.forEach((p) => {
      const d = normText(p.department);
      if (d) set.add(d);
    });
    payrollList.forEach((r) => {
      const d = normText(r.department);
      if (d) set.add(d);
    });
    karanehList.forEach((k) => {
      const d = normText(k.department);
      if (d) set.add(d);
    });
    return Array.from(set).sort((a, b) => a.localeCompare(b, 'fa'));
  }, [personnel, payrollList, karanehList]);

  // Department-filtered slices
  const filteredPersonnel = useMemo(() => {
    if (deptFilter === 'all') return personnel;
    return personnel.filter((p) => normText(p.department) === deptFilter);
  }, [personnel, deptFilter]);

  const filteredPayroll = useMemo(() => {
    if (deptFilter === 'all') return payrollList;
    return payrollList.filter(
      (r) => resolveDept(r.department, r.personnelCode) === deptFilter
    );
  }, [payrollList, deptFilter, personnelMap]);

  const filteredKaraneh = useMemo(() => {
    if (deptFilter === 'all') return karanehList;
    return karanehList.filter(
      (k) => resolveDept(k.department, k.personnelCode, k.personnelId) === deptFilter
    );
  }, [karanehList, deptFilter, personnelMap]);

  const filteredClassifications = useMemo(() => {
    if (deptFilter === 'all') return jobClassifications;
    return jobClassifications.filter(
      (jc) => resolveDept(jc.department, jc.personnelCode) === deptFilter
    );
  }, [jobClassifications, deptFilter, personnelMap]);

  const filteredCommitments = useMemo(() => {
    if (deptFilter === 'all') return commitments;
    return commitments.filter(
      (c) => resolveDept(undefined, c.personnelCode, c.personnelId) === deptFilter
    );
  }, [commitments, deptFilter, personnelMap]);

  // ---------------- 1. MULTI-MONTH TIMELINE ----------------
  const monthlyTimeline = useMemo(() => {
    return allPeriodsAsc.map((period, idx) => {
      const payRows = filteredPayroll.filter(
        (r) => toEnglishDigits(r.period || '').trim() === period
      );
      const karRows = filteredKaraneh.filter(
        (k) => toEnglishDigits(k.period || '').trim() === period
      );
      const karSubmitted = karRows.filter((k) => k.status === 'submitted');

      const totalBenefits = payRows.reduce((s, r) => s + num(r.totalBenefits), 0);
      const totalNet = payRows.reduce((s, r) => s + num(r.netPayable), 0);
      const totalDeductions = payRows.reduce((s, r) => s + num(r.totalDeductions), 0);
      const totalTax = payRows.reduce((s, r) => s + num(r.taxAmount) + num(r.salaryTaxAmount), 0);
      const totalOvertime = payRows.reduce((s, r) => s + num(r.overtimeAmount), 0);
      const totalBaseOrder = payRows.reduce((s, r) => s + num(r.baseSalaryOrder), 0);

      const totalKaraneh = karRows.reduce((s, k) => s + num(k.finalKaraneh), 0);
      const totalKaranehSubmitted = karSubmitted.reduce((s, k) => s + num(k.finalKaraneh), 0);
      const totalKaranehDraft = totalKaraneh - totalKaranehSubmitted;

      return {
        idx,
        period,
        periodLabel: getPeriodLabel(period),
        payrollCount: payRows.length,
        totalBenefits,
        totalNet,
        totalDeductions,
        totalTax,
        totalOvertime,
        totalBaseOrder,
        benefitsM: formatMillion(totalBenefits),
        avgBenefits: payRows.length > 0 ? Math.round(totalBenefits / payRows.length) : 0,
        avgBenefitsM: payRows.length > 0 ? formatMillion(Math.round(totalBenefits / payRows.length)) : 0,
        netM: formatMillion(totalNet),
        karanehCount: karRows.length,
        submittedKaranehCount: karSubmitted.length,
        totalKaraneh,
        totalKaranehSubmitted,
        totalKaranehDraft,
        karanehM: formatMillion(totalKaraneh),
        karanehSubmittedM: formatMillion(totalKaranehSubmitted),
        karanehDraftM: formatMillion(totalKaranehDraft),
        benefitsGrowthVsPrev: 0,
        netGrowthVsPrev: 0,
        karanehGrowthVsPrev: 0,
      };
    }).map((row, idx, arr) => {
      if (idx === 0) return row;
      const prev = arr[idx - 1];
      return {
        ...row,
        benefitsGrowthVsPrev: calcGrowth(row.totalBenefits, prev.totalBenefits),
        netGrowthVsPrev: calcGrowth(row.totalNet, prev.totalNet),
        karanehGrowthVsPrev: calcGrowth(row.totalKaraneh, prev.totalKaraneh),
      };
    });
  }, [allPeriodsAsc, filteredPayroll, filteredKaraneh]);

  const hasBaseline = Boolean(baselinePeriod && baselinePeriod !== currentPeriod);

  // Current & Baseline month snapshots
  const periodStats = useMemo(() => {
    const empty = {
      payrollCount: 0,
      totalBenefits: 0,
      totalNet: 0,
      totalDeductions: 0,
      totalTax: 0,
      totalOvertime: 0,
      totalBaseOrder: 0,
      totalJobWage: 0,
      totalBonusIncentive: 0,
      avgNet: 0,
      avgBenefits: 0,
      karanehCount: 0,
      submittedKaranehCount: 0,
      totalKaraneh: 0,
      totalSubmittedKaraneh: 0,
      totalDraftKaraneh: 0,
      avgKaraneh: 0,
    };
    const build = (period: string) => {
      if (!period) return empty;
      const pRows = filteredPayroll.filter(
        (r) => toEnglishDigits(r.period || '').trim() === period
      );
      const kRows = filteredKaraneh.filter(
        (k) => toEnglishDigits(k.period || '').trim() === period
      );
      const kSub = kRows.filter((k) => k.status === 'submitted');
      const totalBenefits = pRows.reduce((s, r) => s + num(r.totalBenefits), 0);
      const totalNet = pRows.reduce((s, r) => s + num(r.netPayable), 0);
      const totalDeductions = pRows.reduce((s, r) => s + num(r.totalDeductions), 0);
      const totalTax = pRows.reduce((s, r) => s + num(r.taxAmount) + num(r.salaryTaxAmount), 0);
      const totalOvertime = pRows.reduce((s, r) => s + num(r.overtimeAmount), 0);
      const totalBaseOrder = pRows.reduce((s, r) => s + num(r.baseSalaryOrder), 0);
      const totalJobWage = pRows.reduce((s, r) => s + num(r.jobWage), 0);
      const totalBonusIncentive = pRows.reduce(
        (s, r) => s + num(r.bonusAmount) + num(r.incentiveAmount),
        0
      );
      const totalKaraneh = kRows.reduce((s, k) => s + num(k.finalKaraneh), 0);
      const totalSubmittedKaraneh = kSub.reduce((s, k) => s + num(k.finalKaraneh), 0);

      return {
        payrollCount: pRows.length,
        totalBenefits,
        totalNet,
        totalDeductions,
        totalTax,
        totalOvertime,
        totalBaseOrder,
        totalJobWage,
        totalBonusIncentive,
        avgNet: pRows.length > 0 ? Math.round(totalNet / pRows.length) : 0,
        avgBenefits: pRows.length > 0 ? Math.round(totalBenefits / pRows.length) : 0,
        karanehCount: kRows.length,
        submittedKaranehCount: kSub.length,
        totalKaraneh,
        totalSubmittedKaraneh,
        totalDraftKaraneh: totalKaraneh - totalSubmittedKaraneh,
        avgKaraneh: kRows.length > 0 ? Math.round(totalKaraneh / kRows.length) : 0,
      };
    };
    const curr = build(currentPeriod);
    const prev = hasBaseline ? build(baselinePeriod) : empty;
    return { curr, prev };
  }, [currentPeriod, baselinePeriod, hasBaseline, filteredPayroll, filteredKaraneh]);

  // ---------------- 2. PAYROLL COMPARISON ANALYTICS ----------------
  const payrollComponentsComparison = useMemo(() => {
    const c = periodStats.curr;
    const p = periodStats.prev;
    return [
      { name: 'جمع مزایا', currentM: formatMillion(c.totalBenefits), prevM: formatMillion(p.totalBenefits) },
      { name: 'خالص پرداختی', currentM: formatMillion(c.totalNet), prevM: formatMillion(p.totalNet) },
      { name: 'پایه حکم', currentM: formatMillion(c.totalBaseOrder), prevM: formatMillion(p.totalBaseOrder) },
      { name: 'اضافه‌کاری', currentM: formatMillion(c.totalOvertime), prevM: formatMillion(p.totalOvertime) },
      { name: 'پاداش و تشویقی', currentM: formatMillion(c.totalBonusIncentive), prevM: formatMillion(p.totalBonusIncentive) },
      { name: 'جمع کسورات', currentM: formatMillion(c.totalDeductions), prevM: formatMillion(p.totalDeductions) },
    ];
  }, [periodStats]);

  const payrollUnitComparison = useMemo(() => {
    const map = new Map<
      string,
      {
        unit: string;
        currCount: number;
        prevCount: number;
        currBenefits: number;
        prevBenefits: number;
        currNet: number;
        prevNet: number;
        currDeductions: number;
      }
    >();
    const ensure = (u: string) => {
      if (!map.has(u)) {
        map.set(u, {
          unit: u,
          currCount: 0,
          prevCount: 0,
          currBenefits: 0,
          prevBenefits: 0,
          currNet: 0,
          prevNet: 0,
          currDeductions: 0,
        });
      }
      return map.get(u)!;
    };
    for (const r of filteredPayroll) {
      const per = toEnglishDigits(r.period || '').trim();
      if (per !== currentPeriod && (!hasBaseline || per !== baselinePeriod)) continue;
      const row = ensure(resolveDept(r.department, r.personnelCode));
      if (per === currentPeriod) {
        row.currCount++;
        row.currBenefits += num(r.totalBenefits);
        row.currNet += num(r.netPayable);
        row.currDeductions += num(r.totalDeductions);
      } else if (hasBaseline && per === baselinePeriod) {
        row.prevCount++;
        row.prevBenefits += num(r.totalBenefits);
        row.prevNet += num(r.netPayable);
      }
    }
    const rows = Array.from(map.values());
    const grandCurrBenefits = rows.reduce((s, r) => s + r.currBenefits, 0);
    return rows
      .map((r) => ({
        ...r,
        currBenefitsM: formatMillion(r.currBenefits),
        prevBenefitsM: formatMillion(r.prevBenefits),
        avgBenefits: r.currCount > 0 ? Math.round(r.currBenefits / r.currCount) : 0,
        benefitsDiff: r.currBenefits - r.prevBenefits,
        benefitsSharePct: grandCurrBenefits > 0 ? Number(((r.currBenefits / grandCurrBenefits) * 100).toFixed(1)) : 0,
        avgNet: r.currCount > 0 ? Math.round(r.currNet / r.currCount) : 0,
        netDiff: r.currNet - r.prevNet,
        netGrowthPct: calcGrowth(r.currNet, r.prevNet),
        benefitsGrowthPct: calcGrowth(r.currBenefits, r.prevBenefits),
      }))
      .sort((a, b) => b.currNet - a.currNet);
  }, [filteredPayroll, currentPeriod, baselinePeriod, hasBaseline, personnelMap]);

  const benefitsUnitSorted = useMemo(
    () => [...payrollUnitComparison].sort((a, b) => b.currBenefits - a.currBenefits),
    [payrollUnitComparison]
  );

  const payrollRoleTierStats = useMemo(() => {
    const map = new Map<
      string,
      { tier: string; currCount: number; currBenefits: number; prevBenefits: number; currNet: number; prevNet: number }
    >();
    ROLE_TIER_ORDER.forEach((t) =>
      map.set(t, { tier: t, currCount: 0, currBenefits: 0, prevBenefits: 0, currNet: 0, prevNet: 0 })
    );
    for (const r of filteredPayroll) {
      const per = toEnglishDigits(r.period || '').trim();
      if (per !== currentPeriod && (!hasBaseline || per !== baselinePeriod)) continue;
      const tier = classifyPayrollRoleTier(r.position, r.jobTitle);
      const entry = map.get(tier)!;
      if (per === currentPeriod) {
        entry.currCount++;
        entry.currBenefits += num(r.totalBenefits);
        entry.currNet += num(r.netPayable);
      } else if (hasBaseline && per === baselinePeriod) {
        entry.prevBenefits += num(r.totalBenefits);
        entry.prevNet += num(r.netPayable);
      }
    }
    const activeRows = Array.from(map.values()).filter((x) => x.currCount > 0 || x.prevNet > 0 || x.prevBenefits > 0);
    const totalCurrBenefits = activeRows.reduce((s, x) => s + x.currBenefits, 0);
    return activeRows.map((x) => ({
      ...x,
      avgBenefits: x.currCount > 0 ? Math.round(x.currBenefits / x.currCount) : 0,
      benefitsDiff: x.currBenefits - x.prevBenefits,
      benefitsGrowthPct: calcGrowth(x.currBenefits, x.prevBenefits),
      benefitsSharePct: totalCurrBenefits > 0 ? Number(((x.currBenefits / totalCurrBenefits) * 100).toFixed(1)) : 0,
      avgNet: x.currCount > 0 ? Math.round(x.currNet / x.currCount) : 0,
      growthPct: calcGrowth(x.currNet, x.prevNet),
    }));
  }, [filteredPayroll, currentPeriod, baselinePeriod, hasBaseline]);

  const topBenefitsEmployees = useMemo(() => {
    if (!currentPeriod) return [];
    const prevByCode = new Map<string, PayrollRecord>();
    if (hasBaseline) {
      for (const r of filteredPayroll) {
        if (toEnglishDigits(r.period || '').trim() === baselinePeriod) {
          const c = toEnglishDigits(r.personnelCode || '').trim();
          if (c) prevByCode.set(c, r);
        }
      }
    }
    return filteredPayroll
      .filter((r) => toEnglishDigits(r.period || '').trim() === currentPeriod)
      .map((r) => {
        const code = toEnglishDigits(r.personnelCode || '').trim();
        const prev = code ? prevByCode.get(code) : undefined;
        const currBenefits = num(r.totalBenefits);
        const prevBenefits = prev ? num(prev.totalBenefits) : 0;
        return {
          id: r.id,
          personnelCode: r.personnelCode,
          fullName: r.fullName,
          department: resolveDept(r.department, r.personnelCode),
          position: r.position || r.jobTitle || '—',
          baseSalaryOrder: num(r.baseSalaryOrder),
          overtimeAmount: num(r.overtimeAmount),
          currBenefits,
          prevBenefits,
          benefitsDiff: currBenefits - prevBenefits,
          benefitsGrowthPct: calcGrowth(currBenefits, prevBenefits),
          netPayable: num(r.netPayable),
        };
      })
      .sort((a, b) => b.currBenefits - a.currBenefits)
      .slice(0, 20);
  }, [filteredPayroll, currentPeriod, baselinePeriod, hasBaseline, personnelMap]);

  // ---------------- 3. KARANEH UNIT & VARIANCE ANALYTICS ----------------
  const karanehUnitComparison = useMemo(() => {
    const map = new Map<
      string,
      {
        unit: string;
        currCount: number;
        prevCount: number;
        submittedCount: number;
        currTotal: number;
        prevTotal: number;
        submittedTotal: number;
      }
    >();
    const ensure = (u: string) => {
      if (!map.has(u)) {
        map.set(u, {
          unit: u,
          currCount: 0,
          prevCount: 0,
          submittedCount: 0,
          currTotal: 0,
          prevTotal: 0,
          submittedTotal: 0,
        });
      }
      return map.get(u)!;
    };
    for (const k of filteredKaraneh) {
      const per = toEnglishDigits(k.period || '').trim();
      if (per !== currentPeriod && (!hasBaseline || per !== baselinePeriod)) continue;
      const row = ensure(resolveDept(k.department, k.personnelCode, k.personnelId));
      const amt = num(k.finalKaraneh);
      if (per === currentPeriod) {
        row.currCount++;
        row.currTotal += amt;
        if (k.status === 'submitted') {
          row.submittedCount++;
          row.submittedTotal += amt;
        }
      } else if (hasBaseline && per === baselinePeriod) {
        row.prevCount++;
        row.prevTotal += amt;
      }
    }
    return Array.from(map.values())
      .map((r) => ({
        ...r,
        currM: formatMillion(r.currTotal),
        prevM: formatMillion(r.prevTotal),
        avgCurr: r.currCount > 0 ? Math.round(r.currTotal / r.currCount) : 0,
        diff: r.currTotal - r.prevTotal,
        growthPct: calcGrowth(r.currTotal, r.prevTotal),
      }))
      .sort((a, b) => b.currTotal - a.currTotal);
  }, [filteredKaraneh, currentPeriod, baselinePeriod, hasBaseline, personnelMap]);

  const topKaranehMovers = useMemo(() => {
    if (!currentPeriod) return [];
    const currByCode = new Map<string, KaranehRecord>();
    const prevByCode = new Map<string, KaranehRecord>();
    for (const k of filteredKaraneh) {
      const per = toEnglishDigits(k.period || '').trim();
      const code = toEnglishDigits(k.personnelCode || '').trim();
      if (!code) continue;
      if (per === currentPeriod) currByCode.set(code, k);
      else if (hasBaseline && per === baselinePeriod) prevByCode.set(code, k);
    }
    return Array.from(currByCode.values())
      .map((c) => {
        const code = toEnglishDigits(c.personnelCode || '').trim();
        const prev = prevByCode.get(code);
        const currAmt = num(c.finalKaraneh);
        const prevAmt = prev ? num(prev.finalKaraneh) : 0;
        const diff = currAmt - prevAmt;
        return {
          personnelCode: c.personnelCode,
          fullName: c.fullName,
          department: resolveDept(c.department, c.personnelCode, c.personnelId),
          currAmt,
          prevAmt,
          diff,
          growthPct: calcGrowth(currAmt, prevAmt),
          status: c.status === 'submitted' ? 'نهایی شده' : 'پیش‌نویس',
        };
      })
      .sort((a, b) => Math.abs(b.diff) - Math.abs(a.diff))
      .slice(0, 12);
  }, [filteredKaraneh, currentPeriod, baselinePeriod, hasBaseline, personnelMap]);

  // ---------------- 4. WORKFORCE, STRUCTURE & JOB GROUPS ----------------
  const workforceSummary = useMemo(() => {
    const total = filteredPersonnel.length;
    const active = filteredPersonnel.filter((p) => normText(p.status) === 'فعال').length;
    const onLeaveOrMission = filteredPersonnel.filter((p) => {
      const s = normText(p.status);
      return s === 'مرخصی' || s === 'ماموریت';
    }).length;
    const inactive = filteredPersonnel.filter((p) => normText(p.status) === 'قطع همکاری').length;
    const withDocs = filteredPersonnel.filter((p) => {
      const d = p.documents;
      return Boolean(d?.nationalCardImage || (d?.shenasnamehPages && d.shenasnamehPages.length > 0));
    }).length;
    const totalRelatives = filteredPersonnel.reduce(
      (s, p) => s + (Array.isArray(p.relatives) ? p.relatives.length : 0),
      0
    );
    const positiveSalaries = filteredPersonnel.map((p) => num(p.baseSalary)).filter((n) => n > 0);
    const avgBaseSalary =
      positiveSalaries.length > 0
        ? Math.round(positiveSalaries.reduce((a, b) => a + b, 0) / positiveSalaries.length)
        : 0;

    const byDeptMap = new Map<string, { name: string; active: number; total: number }>();
    const byTypeMap = new Map<string, number>();
    const byEduMap = new Map<string, number>();

    for (const p of filteredPersonnel) {
      const d = normText(p.department) || 'سایر واحدها';
      const curD = byDeptMap.get(d) || { name: d, active: 0, total: 0 };
      curD.total++;
      if (normText(p.status) === 'فعال') curD.active++;
      byDeptMap.set(d, curD);

      const empType = normText(p.employmentType) || 'نامشخص';
      byTypeMap.set(empType, (byTypeMap.get(empType) || 0) + 1);

      const edu = normText(p.education) || 'ثبت‌نشده';
      byEduMap.set(edu, (byEduMap.get(edu) || 0) + 1);
    }

    const byDept = Array.from(byDeptMap.values()).sort((a, b) => b.total - a.total);
    const byEmploymentType = Array.from(byTypeMap.entries())
      .map(([name, value]) => ({ name, value }))
      .sort((a, b) => b.value - a.value);
    const byEducation = Array.from(byEduMap.entries())
      .map(([name, value]) => ({ name, value }))
      .sort((a, b) => b.value - a.value);

    return {
      total,
      active,
      onLeaveOrMission,
      inactive,
      withDocs,
      docsPct: total > 0 ? Number(((withDocs / total) * 100).toFixed(1)) : 0,
      totalRelatives,
      avgBaseSalary,
      byDept,
      byEmploymentType,
      byEducation,
    };
  }, [filteredPersonnel]);

  const jobGroupsBreakdown = useMemo(() => {
    return jobGroups
      .map((jg) => {
        const persCount = filteredPersonnel.filter(
          (p) =>
            p.jobGroupId === jg.id ||
            normText(p.jobGroupName) === normText(jg.title) ||
            normText(p.jobGroupName) === normText(jg.code)
        ).length;
        const jcCount = filteredClassifications.filter(
          (jc) =>
            normText(jc.jobGroup) === normText(jg.title) ||
            normText(jc.jobGroup) === normText(jg.code)
        ).length;
        return {
          ...jg,
          persCount,
          jcCount,
        };
      })
      .sort((a, b) => a.grade - b.grade);
  }, [jobGroups, filteredPersonnel, filteredClassifications]);

  // ---------------- 5. COMMITMENTS ANALYTICS ----------------
  const commitmentsSummary = useMemo(() => {
    const total = filteredCommitments.length;
    const validCount = filteredCommitments.filter(
      (c) => normText(c.status) === 'جاری و معتبر'
    ).length;
    const archivedCount = filteredCommitments.filter((c) => c.isArchived).length;
    const totalAmount = filteredCommitments.reduce((s, c) => s + num(c.amount), 0);
    const validAmount = filteredCommitments
      .filter((c) => normText(c.status) === 'جاری و معتبر')
      .reduce((s, c) => s + num(c.amount), 0);
    const prevTakenTotal = filteredCommitments.reduce(
      (s, c) => s + num(c.previouslyTakenAmount),
      0
    );
    const maxAllowedTotal = filteredCommitments.reduce(
      (s, c) => s + num(c.maxAllowedAmount),
      0
    );

    const byTypeMap = new Map<
      string,
      {
        type: string;
        count: number;
        validCount: number;
        otherCount: number;
        amount: number;
        previouslyTaken: number;
        maxAllowed: number;
      }
    >();

    for (const c of filteredCommitments) {
      const t = normText(c.commitmentType) || 'سایر تعهدات';
      const entry = byTypeMap.get(t) || {
        type: t,
        count: 0,
        validCount: 0,
        otherCount: 0,
        amount: 0,
        previouslyTaken: 0,
        maxAllowed: 0,
      };
      entry.count++;
      if (normText(c.status) === 'جاری و معتبر') entry.validCount++;
      else entry.otherCount++;
      entry.amount += num(c.amount);
      entry.previouslyTaken += num(c.previouslyTakenAmount);
      entry.maxAllowed += num(c.maxAllowedAmount);
      byTypeMap.set(t, entry);
    }

    const byStatusMap = new Map<string, number>();
    for (const c of filteredCommitments) {
      const st = normText(c.status) || 'نامشخص';
      byStatusMap.set(st, (byStatusMap.get(st) || 0) + 1);
    }

    return {
      total,
      validCount,
      archivedCount,
      totalAmount,
      validAmount,
      prevTakenTotal,
      maxAllowedTotal,
      byType: Array.from(byTypeMap.values()).sort((a, b) => b.amount - a.amount),
      byStatus: Array.from(byStatusMap.entries()).map(([name, value]) => ({ name, value })),
    };
  }, [filteredCommitments]);

  // ---------------- PRINT / PDF & EXCEL BUILDERS ----------------
  const periodSubtitle = useMemo(() => {
    const currLbl = currentPeriod ? getPeriodLabel(currentPeriod) : 'نامشخص';
    const baseLbl = hasBaseline ? getPeriodLabel(baselinePeriod) : 'بدون مبنا';
    const deptLbl = deptFilter === 'all' ? 'کل شرکت' : `واحد: ${deptFilter}`;
    return `دوره جاری: ${currLbl} | مقایسه با: ${baseLbl} | محدوده: ${deptLbl}`;
  }, [currentPeriod, baselinePeriod, hasBaseline, deptFilter]);

  const exportFullExcel = () => {
    if (!canExportExcel) return;
    const wb = XLSX.utils.book_new();

    const timelineSheet = XLSX.utils.json_to_sheet(
      monthlyTimeline.map((m) => ({
        'دوره': m.period,
        'ماه': m.periodLabel,
        'تعداد پرسنل حقوق‌بگیر': m.payrollCount,
        'جمع مزایا (ریال)': m.totalBenefits,
        'سرانه جمع مزایا (ریال)': m.avgBenefits,
        'رشد جمع مزایا (٪)': m.benefitsGrowthVsPrev,
        'خالص پرداختی (ریال)': m.totalNet,
        'جمع کسورات (ریال)': m.totalDeductions,
        'تعداد پرسنل کارانه': m.karanehCount,
        'کارانه کل (ریال)': m.totalKaraneh,
        'کارانه نهایی ارسالی (ریال)': m.totalKaranehSubmitted,
        'درصد رشد خالص حقوق': m.netGrowthVsPrev,
        'درصد رشد کارانه': m.karanehGrowthVsPrev,
      }))
    );
    XLSX.utils.book_append_sheet(wb, timelineSheet, 'روند ماهانه منابع انسانی');

    const benefitsUnitSheet = XLSX.utils.json_to_sheet(
      benefitsUnitSorted.map((u, idx) => ({
        'ردیف': idx + 1,
        'واحد سازمانی': u.unit,
        'پرسنل جاری': u.currCount,
        'پرسنل مبنا': u.prevCount,
        'جمع مزایا حقوق جاری (ریال)': u.currBenefits,
        'جمع مزایا حقوق مبنا (ریال)': u.prevBenefits,
        'اختلاف ریالی مزایا': u.benefitsDiff,
        'میانگین سرانه مزایا (ریال)': u.avgBenefits,
        'سهم از کل مزایا (٪)': u.benefitsSharePct,
        'درصد رشد مزایا': u.benefitsGrowthPct,
      }))
    );
    XLSX.utils.book_append_sheet(wb, benefitsUnitSheet, 'گزارش جمع مزایا حقوق');

    const payUnitSheet = XLSX.utils.json_to_sheet(
      payrollUnitComparison.map((u) => ({
        'واحد سازمانی': u.unit,
        'تعداد جاری': u.currCount,
        'تعداد مبنا': u.prevCount,
        'جمع مزایا جاری': u.currBenefits,
        'جمع مزایا مبنا': u.prevBenefits,
        'خالص پرداختی جاری': u.currNet,
        'خالص پرداختی مبنا': u.prevNet,
        'میانگین خالص سرانه': u.avgNet,
        'درصد رشد خالص': u.netGrowthPct,
      }))
    );
    XLSX.utils.book_append_sheet(wb, payUnitSheet, 'مقایسه حقوق واحدها');

    const karUnitSheet = XLSX.utils.json_to_sheet(
      karanehUnitComparison.map((u) => ({
        'واحد سازمانی': u.unit,
        'پرسنل جاری': u.currCount,
        'تعداد ارسال نهایی': u.submittedCount,
        'کارانه جاری (ریال)': u.currTotal,
        'کارانه مبنا (ریال)': u.prevTotal,
        'اختلاف (ریال)': u.diff,
        'درصد رشد': u.growthPct,
        'میانگین سرانه کارانه': u.avgCurr,
      }))
    );
    XLSX.utils.book_append_sheet(wb, karUnitSheet, 'مقایسه کارانه واحدها');

    const wfSheet = XLSX.utils.json_to_sheet(
      workforceSummary.byDept.map((d) => ({
        'واحد سازمانی': d.name,
        'کل پرونده‌ها': d.total,
        'پرسنل فعال': d.active,
      }))
    );
    XLSX.utils.book_append_sheet(wb, wfSheet, 'ترکیب پرسنل واحدها');

    const cmtSheet = XLSX.utils.json_to_sheet(
      commitmentsSummary.byType.map((c) => ({
        'نوع تعهد': c.type,
        'کل فقرات': c.count,
        'جاری و معتبر': c.validCount,
        'مبلغ کل تعهد (ریال)': c.amount,
        'مبلغ قبلاً گرفته‌شده': c.previouslyTaken,
        'سقف مجاز ثبت‌شده': c.maxAllowed,
      }))
    );
    XLSX.utils.book_append_sheet(wb, cmtSheet, 'تعهدات و تضامین');

    XLSX.writeFile(wb, `گزارش_جامع_مدیر_منابع_انسانی_${currentPeriod || 'کل'}.xlsx`);
  };

  const openPrintForSection = (
    target: 'all' | HrSectionTab,
    autoPrint = false
  ) => {
    if (!canPrint) return;
    const kpis = [
      {
        label: 'کل پرونده‌ها / فعال',
        value: `${toPersianDigits(workforceSummary.total)} / ${toPersianDigits(workforceSummary.active)} نفر`,
        note: `تکمیل مدارک: ${formatPercent(workforceSummary.docsPct)}`,
      },
      {
        label: 'خالص پرداختی ماه جاری',
        value: formatRial(periodStats.curr.totalNet),
        note: hasBaseline ? `تغییر: ${formatPercent(calcGrowth(periodStats.curr.totalNet, periodStats.prev.totalNet))}` : 'بدون ماه مبنا',
      },
      {
        label: 'جمع کارانه ماه جاری',
        value: formatRial(periodStats.curr.totalKaraneh),
        note: `تغییر: ${formatPercent(calcGrowth(periodStats.curr.totalKaraneh, periodStats.prev.totalKaraneh))}`,
      },
      {
        label: 'تعهدات جاری و معتبر',
        value: `${toPersianDigits(commitmentsSummary.validCount)} فقره`,
        note: formatRial(commitmentsSummary.validAmount),
      },
    ];

    const timelineBlock = {
      heading: 'روند ماه‌به‌ماه منابع انسانی، حقوق و کارانه',
      columns: ['ماه / دوره', 'تعداد حقوق‌بگیر', 'جمع مزایا (ریال)', 'خالص پرداختی (ریال)', 'جمع کارانه (ریال)', 'نهایی ارسالی', 'رشد کارانه'],
      rows: monthlyTimeline.map((m) => [
        `${m.periodLabel} (${toPersianDigits(m.period)})`,
        toPersianDigits(m.payrollCount),
        formatRial(m.totalBenefits),
        formatRial(m.totalNet),
        formatRial(m.totalKaraneh),
        toPersianDigits(m.submittedKaranehCount),
        m.idx === 0 ? '—' : formatPercent(m.karanehGrowthVsPrev),
      ]),
    };

    const benefitsUnitBlock = {
      heading: `گزارش واحدهای سازمانی بر اساس جمع مزایا حقوق (${currentPeriod ? getPeriodLabel(currentPeriod) : ''})`,
      columns: ['واحد سازمانی', 'تعداد (جاری/مبنا)', 'جمع مزایا جاری (ریال)', 'جمع مزایا مبنا (ریال)', 'اختلاف ریالی', 'سرانه مزایا', 'سهم کل', 'رشد'],
      rows: benefitsUnitSorted.map((u) => [
        u.unit,
        `${toPersianDigits(u.currCount)} / ${toPersianDigits(u.prevCount)}`,
        formatRial(u.currBenefits),
        formatRial(u.prevBenefits),
        formatRial(u.benefitsDiff),
        formatRial(u.avgBenefits),
        formatPercent(u.benefitsSharePct),
        hasBaseline ? formatPercent(u.benefitsGrowthPct) : '—',
      ]),
    };

    const benefitsTierBlock = {
      heading: 'توزیع جمع مزایا حقوق بر اساس رده سازمانی',
      columns: ['رده سازمانی', 'نفر', 'جمع مزایا جاری', 'جمع مزایا مبنا', 'سرانه مزایا', 'سهم کل', 'رشد'],
      rows: payrollRoleTierStats.map((t) => [
        t.tier,
        toPersianDigits(t.currCount),
        formatRial(t.currBenefits),
        formatRial(t.prevBenefits),
        formatRial(t.avgBenefits),
        formatPercent(t.benefitsSharePct),
        hasBaseline ? formatPercent(t.benefitsGrowthPct) : '—',
      ]),
    };

    const benefitsTopBlock = {
      heading: `فهرست نفرات برتر بر اساس جمع مزایا حقوق (${currentPeriod ? getPeriodLabel(currentPeriod) : ''})`,
      columns: ['کد پرسنلی', 'نام و نام خانوادگی', 'واحد سازمانی', 'حقوق پایه حکم', 'جمع مزایا جاری', 'جمع مزایا مبنا', 'رشد'],
      rows: topBenefitsEmployees.map((emp) => [
        toPersianDigits(emp.personnelCode),
        emp.fullName,
        emp.department,
        formatRial(emp.baseSalaryOrder),
        formatRial(emp.currBenefits),
        formatRial(emp.prevBenefits),
        hasBaseline ? formatPercent(emp.benefitsGrowthPct) : '—',
      ]),
    };

    const payrollBlock = {
      heading: `مقایسه واحدهای سازمانی در حقوق و دستمزد (${currentPeriod ? getPeriodLabel(currentPeriod) : ''})`,
      columns: ['واحد سازمانی', 'تعداد جاری / مبنا', 'جمع مزایا جاری', 'خالص پرداختی جاری', 'خالص ماه مبنا', 'میانگین سرانه خالص', 'رشد'],
      rows: payrollUnitComparison.map((u) => [
        u.unit,
        `${toPersianDigits(u.currCount)} / ${toPersianDigits(u.prevCount)}`,
        formatRial(u.currBenefits),
        formatRial(u.currNet),
        formatRial(u.prevNet),
        formatRial(u.avgNet),
        hasBaseline ? formatPercent(u.netGrowthPct) : '—',
      ]),
    };

    const karanehBlock = {
      heading: `آنالیز کارانه واحدها و وضعیت ارسال نهایی (${currentPeriod ? getPeriodLabel(currentPeriod) : ''})`,
      columns: ['واحد سازمانی', 'تعداد پرسنل', 'نهایی‌شده', 'مبلغ جاری (ریال)', 'مبلغ مبنا (ریال)', 'اختلاف', 'رشد'],
      rows: karanehUnitComparison.map((u) => [
        u.unit,
        toPersianDigits(u.currCount),
        toPersianDigits(u.submittedCount),
        formatRial(u.currTotal),
        formatRial(u.prevTotal),
        formatRial(u.diff),
        hasBaseline ? formatPercent(u.growthPct) : '—',
      ]),
    };

    const workforceBlock = {
      heading: 'توزیع نیروی انسانی به تفکیک واحدهای سازمانی',
      columns: ['واحد سازمانی', 'تعداد کل پرونده‌ها', 'پرسنل فعال', 'سهم از کل نیرو'],
      rows: workforceSummary.byDept.map((d) => [
        d.name,
        toPersianDigits(d.total),
        toPersianDigits(d.active),
        workforceSummary.total > 0
          ? formatPercent(Number(((d.total / workforceSummary.total) * 100).toFixed(1)))
          : '۰٪',
      ]),
    };

    const jobGroupBlock = {
      heading: 'گروه‌های شغلی، کف و سقف حقوق و طبقه‌بندی مشاغل',
      columns: ['کد و عنوان گروه', 'ردیف', 'پرسنل پرونده', 'طبقه‌بندی ۱۸ ستونی', 'حداقل حقوق گروه', 'سقف کارانه'],
      rows: jobGroupsBreakdown.map((jg) => [
        `${jg.code} — ${jg.title}`,
        toPersianDigits(jg.grade),
        toPersianDigits(jg.persCount),
        toPersianDigits(jg.jcCount),
        formatRial(jg.minBaseSalary),
        formatRial(jg.maxKaranehCeiling),
      ]),
    };

    const commitmentsBlock = {
      heading: 'خلاصه تعهدات و تضامین پرسنلی به تفکیک نوع تعهد',
      columns: ['نوع تعهد', 'کل فقرات', 'جاری و معتبر', 'جمع مبلغ تعهد', 'قبلاً گرفته‌شده', 'سقف کل مجاز'],
      rows: commitmentsSummary.byType.map((c) => [
        c.type,
        toPersianDigits(c.count),
        toPersianDigits(c.validCount),
        formatRial(c.amount),
        formatRial(c.previouslyTaken),
        formatRial(c.maxAllowed),
      ]),
    };

    const titleMap: Record<'all' | HrSectionTab, string> = {
      all: 'گزارش جامع و تحلیلی مدیر منابع انسانی',
      overview: 'گزارش روند ماه‌ها و خلاصه کلان منابع انسانی',
      benefits: 'گزارش تحلیلی و مقایسه‌ای بر اساس جمع مزایا حقوق',
      payroll: 'گزارش تحلیلی مقایسه ماهانه حقوق و مزایا',
      karaneh: 'گزارش جامع آنالیز کارانه و رشد واحدها',
      workforce: 'گزارش ترکیب نیروی انسانی و طبقه‌بندی مشاغل',
      commitments: 'گزارش وضعیت تعهدات و تضامین پرسنلی',
    };

    const tables =
      target === 'all'
        ? [timelineBlock, benefitsUnitBlock, payrollBlock, karanehBlock, workforceBlock, jobGroupBlock, commitmentsBlock]
        : target === 'overview'
        ? [timelineBlock]
        : target === 'benefits'
        ? [benefitsUnitBlock, benefitsTierBlock, benefitsTopBlock]
        : target === 'payroll'
        ? [payrollBlock]
        : target === 'karaneh'
        ? [karanehBlock]
        : target === 'workforce'
        ? [workforceBlock, jobGroupBlock]
        : [commitmentsBlock];

    setPrintPayload({
      title: titleMap[target],
      subtitle: periodSubtitle,
      kpis,
      tables,
      fileNameBase: `گزارش_منابع_انسانی_${target}`,
      triggerAutoPrint: autoPrint,
      onExportExcel: canExportExcel ? exportFullExcel : undefined,
    });
  };

  const sectionTabs: { id: HrSectionTab; label: string; icon: React.ComponentType<{ className?: string }> }[] = [
    { id: 'overview', label: 'خلاصه و روند ماه‌ها', icon: Layers },
    { id: 'benefits', label: 'گزارش جمع مزایا حقوق', icon: Coins },
    { id: 'payroll', label: 'مقایسه ماهانه حقوق', icon: Wallet },
    { id: 'karaneh', label: 'تحلیل کارانه واحدها', icon: TrendingUp },
    { id: 'workforce', label: 'نیروی انسانی و مشاغل', icon: Users },
    { id: 'commitments', label: 'تعهدات و تضامین', icon: FileCheck },
  ];

  return (
    <div className="space-y-5">
      {/* Executive Header & Global Actions */}
      <div className="bg-white border border-slate-200 rounded-2xl p-4 sm:p-5 shadow-2xs space-y-4">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div className="flex items-start gap-3">
            <div className="w-10 h-10 rounded-xl bg-slate-900 text-white flex items-center justify-center shrink-0">
              <UserCog className="w-5 h-5 text-amber-300" />
            </div>
            <div>
              <h1 className="text-base sm:text-lg font-extrabold text-slate-900">
                پنل تحلیل و گزارش‌گیری مدیر منابع انسانی
              </h1>
              <p className="text-xs text-slate-600 mt-0.5 persian-num">
                شرکت نگین پرتو نصر · {periodSubtitle}
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0 no-print">
            {canPrint && (
              <>
                <button
                  type="button"
                  onClick={() => openPrintForSection('all', false)}
                  className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 text-slate-800 text-xs font-bold cursor-pointer"
                >
                  <Printer className="w-4 h-4 text-slate-600" />
                  <span>پیش‌نمایش چاپ جامع</span>
                </button>
                <button
                  type="button"
                  onClick={() => openPrintForSection('all', true)}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-bold cursor-pointer shadow-xs"
                >
                  <FileText className="w-4 h-4" />
                  <span>چاپ / خروجی PDF کامل (A4)</span>
                </button>
              </>
            )}
            {canExportExcel && (
              <button
                type="button"
                onClick={exportFullExcel}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold cursor-pointer shadow-xs"
              >
                <FileSpreadsheet className="w-4 h-4" />
                <span>خروجی اکسل چندشیتی</span>
              </button>
            )}
          </div>
        </div>

        {/* Clean 3-Control Filter Row */}
        <div className="pt-3 border-t border-slate-100 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 items-end">
          <div>
            <label className="block text-[11px] font-bold text-slate-700 mb-1 flex items-center gap-1">
              <Calendar className="w-3.5 h-3.5 text-indigo-600" />
              <span>ماه جاری / هدف تحلیل</span>
            </label>
            <select
              value={currentPeriod}
              onChange={(e) => setCurrentPeriod(e.target.value)}
              className="w-full px-3 py-2 text-xs bg-slate-50 border border-slate-200 rounded-xl font-bold text-slate-800 focus:ring-2 focus:ring-indigo-500 outline-none persian-num"
            >
              {allPeriodsDesc.length === 0 ? (
                <option value="">دوره‌ای ثبت نشده است</option>
              ) : (
                allPeriodsDesc.map((p) => (
                  <option key={p} value={p}>
                    {getPeriodLabel(p)} ({toPersianDigits(p)})
                  </option>
                ))
              )}
            </select>
          </div>

          <div>
            <label className="block text-[11px] font-bold text-slate-700 mb-1 flex items-center gap-1">
              <Calendar className="w-3.5 h-3.5 text-teal-600" />
              <span>ماه مبنا (جهت مقایسه دو ماه)</span>
            </label>
            <select
              value={baselinePeriod}
              onChange={(e) => setBaselinePeriod(e.target.value)}
              className="w-full px-3 py-2 text-xs bg-slate-50 border border-slate-200 rounded-xl font-bold text-slate-800 focus:ring-2 focus:ring-teal-500 outline-none persian-num"
            >
              <option value="">بدون مقایسه ماه مبنا</option>
              {allPeriodsDesc
                .filter((p) => p !== currentPeriod)
                .map((p) => (
                  <option key={p} value={p}>
                    {getPeriodLabel(p)} ({toPersianDigits(p)})
                  </option>
                ))}
            </select>
          </div>

          <div>
            <label className="block text-[11px] font-bold text-slate-700 mb-1 flex items-center gap-1">
              <Filter className="w-3.5 h-3.5 text-slate-600" />
              <span>تفکیک واحد سازمانی</span>
            </label>
            <select
              value={deptFilter}
              onChange={(e) => setDeptFilter(e.target.value)}
              className="w-full px-3 py-2 text-xs bg-slate-50 border border-slate-200 rounded-xl font-bold text-slate-800 focus:ring-2 focus:ring-indigo-500 outline-none"
            >
              <option value="all">همه واحدهای سازمانی ({toPersianDigits(departmentOptions.length)} واحد)</option>
              {departmentOptions.map((d) => (
                <option key={d} value={d}>
                  {d}
                </option>
              ))}
            </select>
          </div>

          <div className="flex items-center justify-end">
            <button
              type="button"
              onClick={() => {
                setDeptFilter('all');
                if (allPeriodsDesc.length > 0) {
                  setCurrentPeriod(allPeriodsDesc[0]);
                  setBaselinePeriod(allPeriodsDesc[1] || '');
                }
              }}
              className="w-full sm:w-auto inline-flex items-center justify-center gap-1.5 px-3.5 py-2 rounded-xl border border-slate-200 bg-slate-50 hover:bg-slate-100 text-slate-700 text-xs font-bold cursor-pointer"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              <span>بازنشانی فیلترها</span>
            </button>
          </div>
        </div>

        {/* Categorized Navigation Tabs */}
        <div className="pt-2 border-t border-slate-100 flex flex-wrap gap-1.5 no-print">
          {sectionTabs.map((tab) => {
            const Icon = tab.icon;
            const active = activeSection === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setActiveSection(tab.id)}
                className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-bold transition-colors cursor-pointer ${
                  active
                    ? 'bg-slate-900 text-white shadow-xs'
                    : 'bg-slate-100 hover:bg-slate-200 text-slate-700'
                }`}
              >
                <Icon className={`w-3.5 h-3.5 ${active ? 'text-amber-300' : 'text-slate-500'}`} />
                <span>{tab.label}</span>
              </button>
            );
          })}
        </div>
      </div>

      {/* SECTION 1: OVERVIEW & MONTHLY TIMELINE */}
      {activeSection === 'overview' && (
        <div className="space-y-5">
          {/* 4 Core KPIs */}
          <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-3.5">
            <div className="bg-white border border-slate-200 rounded-2xl p-4 space-y-2">
              <div className="flex items-center justify-between text-xs text-slate-500 font-semibold">
                <span>نیروی انسانی و پرونده پرسنلی</span>
                <Users className="w-4 h-4 text-indigo-600" />
              </div>
              <div className="text-xl font-extrabold text-slate-900 persian-num tabular-nums">
                {toPersianDigits(workforceSummary.active)} نفر فعال
              </div>
              <div className="text-[11px] text-slate-600 persian-num">
                از مجموع {toPersianDigits(workforceSummary.total)} پرونده · {toPersianDigits(workforceSummary.byDept.length)} واحد
              </div>
            </div>

            <div className="bg-white border border-slate-200 rounded-2xl p-4 space-y-2">
              <div className="flex items-center justify-between text-xs text-slate-500 font-semibold">
                <span>خالص پرداختی حقوق ({currentPeriod ? getPeriodLabel(currentPeriod) : '—'})</span>
                <Wallet className="w-4 h-4 text-teal-600" />
              </div>
              <div className="text-xl font-extrabold text-slate-900 persian-num tabular-nums">
                {formatRial(periodStats.curr.totalNet)}
              </div>
              <div className="flex items-center justify-between gap-2 text-[11px] text-slate-600 persian-num">
                <span>{toPersianDigits(periodStats.curr.payrollCount)} فیش حقوق</span>
                <DeltaBadge
                  value={calcGrowth(periodStats.curr.totalNet, periodStats.prev.totalNet)}
                  hasBaseline={hasBaseline}
                />
              </div>
            </div>

            <div className="bg-white border border-slate-200 rounded-2xl p-4 space-y-2">
              <div className="flex items-center justify-between text-xs text-slate-500 font-semibold">
                <span>جمع کارانه دوره ({currentPeriod ? getPeriodLabel(currentPeriod) : '—'})</span>
                <TrendingUp className="w-4 h-4 text-emerald-600" />
              </div>
              <div className="text-xl font-extrabold text-slate-900 persian-num tabular-nums">
                {formatRial(periodStats.curr.totalKaraneh)}
              </div>
              <div className="flex items-center justify-between gap-2 text-[11px] text-slate-600 persian-num">
                <span>{toPersianDigits(periodStats.curr.submittedKaranehCount)} نهایی‌شده</span>
                <DeltaBadge
                  value={calcGrowth(periodStats.curr.totalKaraneh, periodStats.prev.totalKaraneh)}
                  hasBaseline={hasBaseline}
                />
              </div>
            </div>

            <div className="bg-white border border-slate-200 rounded-2xl p-4 space-y-2">
              <div className="flex items-center justify-between text-xs text-slate-500 font-semibold">
                <span>تعهدات و تضامین جاری</span>
                <FileCheck className="w-4 h-4 text-amber-600" />
              </div>
              <div className="text-xl font-extrabold text-slate-900 persian-num tabular-nums">
                {toPersianDigits(commitmentsSummary.validCount)} فقره معتبر
              </div>
              <div className="text-[11px] text-slate-600 persian-num">
                ارزش تعهدات جاری: {formatRial(commitmentsSummary.validAmount)}
              </div>
            </div>
          </div>

          {/* Multi-Month Combined Chart */}
          <div className="bg-white border border-slate-200 rounded-2xl p-4 sm:p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="text-sm font-extrabold text-slate-900">
                  نمودار روند ماه‌به‌ماه مزایا، خالص پرداختی و کارانه (میلیون ریال)
                </h2>
                <p className="text-[11px] text-slate-500 mt-0.5">
                  مقایسه هم‌زمان هزینه‌های حقوق و کارانه در کنار تعداد پرسنل حقوق‌بگیر هر ماه
                </p>
              </div>
              <SectionActionButtons
                canPrint={canPrint}
                canExportExcel={canExportExcel}
                onPrint={() => openPrintForSection('overview', false)}
                onPdf={() => openPrintForSection('overview', true)}
                onExcel={exportFullExcel}
              />
            </div>

            {monthlyTimeline.length === 0 ? (
              <div className="py-12 text-center text-xs text-slate-500 bg-slate-50 rounded-xl border border-dashed border-slate-200">
                هنوز داده ماهانه‌ای در بخش حقوق یا کارانه برای رسم روند زمانی ثبت نشده است.
              </div>
            ) : (
              <div className="h-[320px] w-full" dir="ltr">
                <ResponsiveContainer width="100%" height="100%">
                  <ComposedChart data={monthlyTimeline} margin={{ top: 10, right: 16, left: 8, bottom: 8 }}>
                    <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                    <XAxis dataKey="periodLabel" tick={{ fontSize: 11, fill: '#334155' }} />
                    <YAxis yAxisId="left" tick={{ fontSize: 11, fill: '#334155' }} />
                    <YAxis yAxisId="right" orientation="right" tick={{ fontSize: 11, fill: '#7c3aed' }} />
                    <Tooltip
                      formatter={(value: any, name: any) => [
                        name === 'پرسنل حقوق‌بگیر'
                          ? `${toPersianDigits(value)} نفر`
                          : `${toPersianDigits(Number(value).toLocaleString('en-US'))} م.ر`,
                        name,
                      ]}
                    />
                    <Legend wrapperStyle={{ fontSize: 11 }} />
                    <Bar yAxisId="left" dataKey="benefitsM" name="جمع مزایا (م.ر)" fill="#4338ca" radius={[4, 4, 0, 0]} />
                    <Bar yAxisId="left" dataKey="netM" name="خالص پرداختی (م.ر)" fill="#0d9488" radius={[4, 4, 0, 0]} />
                    <Bar yAxisId="left" dataKey="karanehM" name="جمع کارانه (م.ر)" fill="#d97706" radius={[4, 4, 0, 0]} />
                    <Line yAxisId="right" type="monotone" dataKey="payrollCount" name="پرسنل حقوق‌بگیر" stroke="#7c3aed" strokeWidth={2.5} dot={{ r: 3.5 }} />
                  </ComposedChart>
                </ResponsiveContainer>
              </div>
            )}
          </div>

          {/* Month-by-Month Executive Table */}
          <div className="bg-white border border-slate-200 rounded-2xl p-4 sm:p-5 space-y-3">
            <h2 className="text-sm font-extrabold text-slate-900">
              جدول تحلیلی عملکرد ماه‌های ثبت‌شده
            </h2>
            <div className="overflow-x-auto">
              <table className="w-full text-xs border-collapse persian-num tabular-nums">
                <thead>
                  <tr className="bg-slate-100 text-slate-700 border-b border-slate-200">
                    <th className="py-2.5 px-3 text-right">ماه / دوره</th>
                    <th className="py-2.5 px-3 text-center">حقوق‌بگیر</th>
                    <th className="py-2.5 px-3 text-right">جمع مزایا</th>
                    <th className="py-2.5 px-3 text-right">خالص پرداختی</th>
                    <th className="py-2.5 px-3 text-right">جمع کسورات</th>
                    <th className="py-2.5 px-3 text-center">کارانه (کل / نهایی)</th>
                    <th className="py-2.5 px-3 text-right">جمع کارانه</th>
                    <th className="py-2.5 px-3 text-center">تغییر کارانه از ماه قبل</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {monthlyTimeline.length === 0 ? (
                    <tr>
                      <td colSpan={8} className="py-8 text-center text-slate-500">
                        دوره ثبت‌شده‌ای یافت نشد.
                      </td>
                    </tr>
                  ) : (
                    monthlyTimeline.map((m) => {
                      const isCurr = m.period === currentPeriod;
                      const isBase = hasBaseline && m.period === baselinePeriod;
                      return (
                        <tr
                          key={m.period}
                          className={
                            isCurr
                              ? 'bg-indigo-50/60 font-bold'
                              : isBase
                              ? 'bg-teal-50/50 font-semibold'
                              : 'hover:bg-slate-50'
                          }
                        >
                          <td className="py-2.5 px-3 text-slate-900">
                            {m.periodLabel} ({toPersianDigits(m.period)})
                            {isCurr && <span className="mr-1.5 text-[10px] text-indigo-700">· جاری</span>}
                            {isBase && <span className="mr-1.5 text-[10px] text-teal-700">· مبنا</span>}
                          </td>
                          <td className="py-2.5 px-3 text-center">{toPersianDigits(m.payrollCount)}</td>
                          <td className="py-2.5 px-3">{formatRial(m.totalBenefits)}</td>
                          <td className="py-2.5 px-3 font-bold text-slate-900">{formatRial(m.totalNet)}</td>
                          <td className="py-2.5 px-3 text-rose-700">{formatRial(m.totalDeductions)}</td>
                          <td className="py-2.5 px-3 text-center">
                            {toPersianDigits(m.karanehCount)} / {toPersianDigits(m.submittedKaranehCount)}
                          </td>
                          <td className="py-2.5 px-3 font-bold text-emerald-800">{formatRial(m.totalKaraneh)}</td>
                          <td className="py-2.5 px-3 text-center">
                            <DeltaBadge value={m.karanehGrowthVsPrev} hasBaseline={m.idx > 0} />
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* SECTION 1B: TOTAL PAYROLL BENEFITS REPORT (جمع مزایا حقوق) */}
      {activeSection === 'benefits' && (
        <div className="space-y-5">
          {/* 4 Focused Benefits KPIs */}
          <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-3.5">
            <div className="bg-white border border-indigo-200 rounded-2xl p-4 space-y-1.5">
              <div className="flex items-center justify-between text-xs text-slate-600 font-semibold">
                <span>کل جمع مزایا حقوق ({currentPeriod ? getPeriodLabel(currentPeriod) : '—'})</span>
                <Coins className="w-4 h-4 text-indigo-600" />
              </div>
              <div className="text-lg font-extrabold text-indigo-900 persian-num tabular-nums">
                {formatRial(periodStats.curr.totalBenefits)}
              </div>
              <div className="flex items-center justify-between text-[11px] text-slate-600 persian-num">
                <span>{toPersianDigits(periodStats.curr.payrollCount)} فیش حقوق ثبت‌شده</span>
                <DeltaBadge
                  value={calcGrowth(periodStats.curr.totalBenefits, periodStats.prev.totalBenefits)}
                  hasBaseline={hasBaseline}
                />
              </div>
            </div>

            <div className="bg-white border border-slate-200 rounded-2xl p-4 space-y-1.5">
              <div className="text-xs text-slate-500 font-semibold">میانگین سرانه جمع مزایا (به‌ازای هر نفر)</div>
              <div className="text-lg font-extrabold text-teal-800 persian-num tabular-nums">
                {formatRial(periodStats.curr.avgBenefits)}
              </div>
              <div className="flex items-center justify-between text-[11px] text-slate-600 persian-num">
                <span>سرانه مبنا: {hasBaseline ? formatRial(periodStats.prev.avgBenefits) : '—'}</span>
                <DeltaBadge
                  value={calcGrowth(periodStats.curr.avgBenefits, periodStats.prev.avgBenefits)}
                  hasBaseline={hasBaseline}
                />
              </div>
            </div>

            <div className="bg-white border border-slate-200 rounded-2xl p-4 space-y-1.5">
              <div className="text-xs text-slate-500 font-semibold">
                جمع مزایای ماه مبنا ({hasBaseline ? getPeriodLabel(baselinePeriod) : 'انتخاب‌نشده'})
              </div>
              <div className="text-lg font-extrabold text-slate-900 persian-num tabular-nums">
                {hasBaseline ? formatRial(periodStats.prev.totalBenefits) : '—'}
              </div>
              <div className="text-[11px] text-slate-600 persian-num">
                اختلاف دو ماه:{' '}
                <b className={periodStats.curr.totalBenefits - periodStats.prev.totalBenefits >= 0 ? 'text-emerald-700' : 'text-rose-700'}>
                  {hasBaseline ? formatRial(periodStats.curr.totalBenefits - periodStats.prev.totalBenefits) : '—'}
                </b>
              </div>
            </div>

            <div className="bg-white border border-slate-200 rounded-2xl p-4 space-y-1.5">
              <div className="text-xs text-slate-500 font-semibold">بیشترین سهم جمع مزایا در واحدها</div>
              <div className="text-base font-extrabold text-slate-900 truncate">
                {benefitsUnitSorted[0]?.unit || '—'}
              </div>
              <div className="text-[11px] text-slate-600 persian-num flex items-center justify-between">
                <span>{benefitsUnitSorted[0] ? formatRial(benefitsUnitSorted[0].currBenefits) : '—'}</span>
                <span className="font-bold text-indigo-700">
                  {benefitsUnitSorted[0] ? formatPercent(benefitsUnitSorted[0].benefitsSharePct) : '۰٪'}
                </span>
              </div>
            </div>
          </div>

          {/* Dual Charts: Monthly Benefits Trend + Unit Benefits Comparison */}
          <div className="grid grid-cols-1 xl:grid-cols-2 gap-5">
            <div className="bg-white border border-slate-200 rounded-2xl p-4 sm:p-5 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h2 className="text-sm font-extrabold text-slate-900">
                    روند ماه‌به‌ماه جمع مزایا حقوق (میلیون ریال)
                  </h2>
                  <p className="text-[11px] text-slate-500 mt-0.5">
                    جمع کل مزایا در کنار میانگین سرانه مزایا در طول ماه‌های ثبت‌شده
                  </p>
                </div>
              </div>
              {monthlyTimeline.length === 0 ? (
                <div className="py-12 text-center text-xs text-slate-500 bg-slate-50 rounded-xl border border-dashed border-slate-200">
                  اطلاعات حقوقی برای نمایش روند جمع مزایا ثبت نشده است.
                </div>
              ) : (
                <div className="h-[290px] w-full" dir="ltr">
                  <ResponsiveContainer width="100%" height="100%">
                    <ComposedChart data={monthlyTimeline} margin={{ top: 10, right: 16, left: 8, bottom: 8 }}>
                      <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                      <XAxis dataKey="periodLabel" tick={{ fontSize: 11, fill: '#334155' }} />
                      <YAxis yAxisId="left" tick={{ fontSize: 11, fill: '#334155' }} />
                      <YAxis yAxisId="right" orientation="right" tick={{ fontSize: 11, fill: '#0d9488' }} />
                      <Tooltip
                        formatter={(val: any, name: any) => [
                          `${toPersianDigits(Number(val).toLocaleString('en-US'))} م.ر`,
                          name,
                        ]}
                      />
                      <Legend wrapperStyle={{ fontSize: 11 }} />
                      <Bar yAxisId="left" dataKey="benefitsM" name="جمع مزایا (م.ر)" fill="#4338ca" radius={[4, 4, 0, 0]} />
                      <Line yAxisId="right" type="monotone" dataKey="avgBenefitsM" name="میانگین سرانه مزایا (م.ر)" stroke="#0d9488" strokeWidth={2.5} dot={{ r: 3.5 }} />
                    </ComposedChart>
                  </ResponsiveContainer>
                </div>
              )}
            </div>

            <div className="bg-white border border-slate-200 rounded-2xl p-4 sm:p-5 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h2 className="text-sm font-extrabold text-slate-900">
                    مقایسه جمع مزایا حقوق واحدهای سازمانی (میلیون ریال)
                  </h2>
                  <p className="text-[11px] text-slate-500 mt-0.5 persian-num">
                    {currentPeriod ? getPeriodLabel(currentPeriod) : '—'} در برابر {hasBaseline ? getPeriodLabel(baselinePeriod) : 'بدون مبنا'}
                  </p>
                </div>
                <SectionActionButtons
                  canPrint={canPrint}
                  canExportExcel={canExportExcel}
                  onPrint={() => openPrintForSection('benefits', false)}
                  onPdf={() => openPrintForSection('benefits', true)}
                  onExcel={exportFullExcel}
                />
              </div>
              {benefitsUnitSorted.length === 0 ? (
                <div className="py-12 text-center text-xs text-slate-500 bg-slate-50 rounded-xl border border-dashed border-slate-200">
                  واحدی در دوره انتخاب‌شده یافت نشد.
                </div>
              ) : (
                <div className="h-[290px] w-full" dir="ltr">
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={benefitsUnitSorted.slice(0, 12)} margin={{ top: 10, right: 16, left: 8, bottom: 20 }}>
                      <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                      <XAxis dataKey="unit" tick={{ fontSize: 10, fill: '#334155' }} />
                      <YAxis tick={{ fontSize: 11, fill: '#334155' }} />
                      <Tooltip formatter={(val: any) => `${toPersianDigits(Number(val).toLocaleString('en-US'))} م.ر`} />
                      <Legend wrapperStyle={{ fontSize: 11 }} />
                      <Bar dataKey="currBenefitsM" name="جمع مزایا جاری (م.ر)" fill="#4338ca" radius={[4, 4, 0, 0]} />
                      {hasBaseline && <Bar dataKey="prevBenefitsM" name="جمع مزایا مبنا (م.ر)" fill="#94a3b8" radius={[4, 4, 0, 0]} />}
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              )}
            </div>
          </div>

          {/* Unit Breakdown Table Based on Total Benefits */}
          <div className="bg-white border border-slate-200 rounded-2xl p-4 sm:p-5 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-sm font-extrabold text-slate-900">
                جدول گزارش جامع واحدهای سازمانی بر اساس «جمع مزایا حقوق»
              </h2>
              <SectionActionButtons
                canPrint={canPrint}
                canExportExcel={canExportExcel}
                onPrint={() => openPrintForSection('benefits', false)}
                onPdf={() => openPrintForSection('benefits', true)}
                onExcel={exportFullExcel}
              />
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-xs border-collapse persian-num tabular-nums">
                <thead>
                  <tr className="bg-slate-100 text-slate-700 border-b border-slate-200">
                    <th className="py-2.5 px-3 text-center w-12">ردیف</th>
                    <th className="py-2.5 px-3 text-right">واحد سازمانی</th>
                    <th className="py-2.5 px-3 text-center">نفر (جاری / مبنا)</th>
                    <th className="py-2.5 px-3 text-right">جمع مزایا حقوق جاری</th>
                    <th className="py-2.5 px-3 text-right">جمع مزایا حقوق مبنا</th>
                    <th className="py-2.5 px-3 text-right">اختلاف ریالی</th>
                    <th className="py-2.5 px-3 text-right">سرانه مزایا</th>
                    <th className="py-2.5 px-3 text-center">سهم از کل</th>
                    <th className="py-2.5 px-3 text-center">رشد</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {benefitsUnitSorted.length === 0 ? (
                    <tr>
                      <td colSpan={9} className="py-8 text-center text-slate-500">
                        اطلاعات حقوقی برای دوره انتخاب‌شده ثبت نشده است.
                      </td>
                    </tr>
                  ) : (
                    <>
                      {benefitsUnitSorted.map((u, idx) => (
                        <tr key={u.unit} className="hover:bg-slate-50">
                          <td className="py-2.5 px-3 text-center text-slate-500">{toPersianDigits(idx + 1)}</td>
                          <td className="py-2.5 px-3 font-bold text-slate-900">{u.unit}</td>
                          <td className="py-2.5 px-3 text-center">
                            {toPersianDigits(u.currCount)} / {toPersianDigits(u.prevCount)}
                          </td>
                          <td className="py-2.5 px-3 font-extrabold text-indigo-900">{formatRial(u.currBenefits)}</td>
                          <td className="py-2.5 px-3 text-slate-600">{formatRial(u.prevBenefits)}</td>
                          <td className={`py-2.5 px-3 font-bold ${u.benefitsDiff >= 0 ? 'text-emerald-700' : 'text-rose-700'}`}>
                            {hasBaseline ? formatRial(u.benefitsDiff) : '—'}
                          </td>
                          <td className="py-2.5 px-3 text-teal-800 font-semibold">{formatRial(u.avgBenefits)}</td>
                          <td className="py-2.5 px-3 text-center font-semibold text-slate-700">{formatPercent(u.benefitsSharePct)}</td>
                          <td className="py-2.5 px-3 text-center">
                            <DeltaBadge value={u.benefitsGrowthPct} hasBaseline={hasBaseline} />
                          </td>
                        </tr>
                      ))}
                      <tr className="bg-indigo-50/70 font-extrabold border-t-2 border-indigo-200 text-slate-900">
                        <td className="py-2.5 px-3 text-center">—</td>
                        <td className="py-2.5 px-3">جمع کل شرکت (محدوده انتخاب‌شده)</td>
                        <td className="py-2.5 px-3 text-center">
                          {toPersianDigits(periodStats.curr.payrollCount)} / {toPersianDigits(periodStats.prev.payrollCount)}
                        </td>
                        <td className="py-2.5 px-3 text-indigo-950">{formatRial(periodStats.curr.totalBenefits)}</td>
                        <td className="py-2.5 px-3">{hasBaseline ? formatRial(periodStats.prev.totalBenefits) : '—'}</td>
                        <td className="py-2.5 px-3">
                          {hasBaseline ? formatRial(periodStats.curr.totalBenefits - periodStats.prev.totalBenefits) : '—'}
                        </td>
                        <td className="py-2.5 px-3 text-teal-900">{formatRial(periodStats.curr.avgBenefits)}</td>
                        <td className="py-2.5 px-3 text-center">۱۰۰٪</td>
                        <td className="py-2.5 px-3 text-center">
                          <DeltaBadge
                            value={calcGrowth(periodStats.curr.totalBenefits, periodStats.prev.totalBenefits)}
                            hasBaseline={hasBaseline}
                          />
                        </td>
                      </tr>
                    </>
                  )}
                </tbody>
              </table>
            </div>
          </div>

          {/* Role Tier Breakdown + Top 20 Employees by Total Benefits */}
          <div className="grid grid-cols-1 xl:grid-cols-12 gap-5">
            <div className="xl:col-span-5 bg-white border border-slate-200 rounded-2xl p-4 sm:p-5 space-y-3">
              <h2 className="text-sm font-extrabold text-slate-900">
                توزیع جمع مزایا حقوق بر اساس رده سازمانی
              </h2>
              <div className="overflow-x-auto">
                <table className="w-full text-xs border-collapse persian-num tabular-nums">
                  <thead>
                    <tr className="bg-slate-100 text-slate-700 border-b border-slate-200">
                      <th className="py-2 px-2.5 text-right">رده</th>
                      <th className="py-2 px-2.5 text-center">نفر</th>
                      <th className="py-2 px-2.5 text-right">جمع مزایا جاری</th>
                      <th className="py-2 px-2.5 text-right">سرانه مزایا</th>
                      <th className="py-2 px-2.5 text-center">سهم</th>
                      <th className="py-2 px-2.5 text-center">رشد</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {payrollRoleTierStats.length === 0 ? (
                      <tr>
                        <td colSpan={6} className="py-6 text-center text-slate-500">
                          داده‌ای یافت نشد.
                        </td>
                      </tr>
                    ) : (
                      payrollRoleTierStats.map((t) => (
                        <tr key={t.tier} className="hover:bg-slate-50">
                          <td className="py-2 px-2.5 font-bold text-slate-900">{t.tier}</td>
                          <td className="py-2 px-2.5 text-center">{toPersianDigits(t.currCount)}</td>
                          <td className="py-2 px-2.5 font-bold text-indigo-900">{formatRial(t.currBenefits)}</td>
                          <td className="py-2 px-2.5">{formatRial(t.avgBenefits)}</td>
                          <td className="py-2 px-2.5 text-center">{formatPercent(t.benefitsSharePct)}</td>
                          <td className="py-2 px-2.5 text-center">
                            <DeltaBadge value={t.benefitsGrowthPct} hasBaseline={hasBaseline} />
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            </div>

            <div className="xl:col-span-7 bg-white border border-slate-200 rounded-2xl p-4 sm:p-5 space-y-3">
              <h2 className="text-sm font-extrabold text-slate-900">
                فهرست ۲۰ نفر برتر بر اساس بیشترین جمع مزایا حقوق ({currentPeriod ? getPeriodLabel(currentPeriod) : '—'})
              </h2>
              <div className="overflow-x-auto max-h-[420px]">
                <table className="w-full text-xs border-collapse persian-num tabular-nums">
                  <thead className="sticky top-0 bg-slate-100 text-slate-700 border-b border-slate-200">
                    <tr>
                      <th className="py-2 px-2.5 text-center">کد</th>
                      <th className="py-2 px-2.5 text-right">نام و نام خانوادگی</th>
                      <th className="py-2 px-2.5 text-right">واحد سازمانی</th>
                      <th className="py-2 px-2.5 text-right">جمع مزایا جاری</th>
                      <th className="py-2 px-2.5 text-right">جمع مزایا مبنا</th>
                      <th className="py-2 px-2.5 text-right">خالص پرداختی</th>
                      <th className="py-2 px-2.5 text-center">رشد</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {topBenefitsEmployees.length === 0 ? (
                      <tr>
                        <td colSpan={7} className="py-6 text-center text-slate-500">
                          رکورد حقوقی یافت نشد.
                        </td>
                      </tr>
                    ) : (
                      topBenefitsEmployees.map((emp) => (
                        <tr key={emp.id} className="hover:bg-slate-50">
                          <td className="py-2 px-2.5 text-center text-slate-600">{toPersianDigits(emp.personnelCode)}</td>
                          <td className="py-2 px-2.5 font-bold text-slate-900">{emp.fullName}</td>
                          <td className="py-2 px-2.5 text-slate-700">{emp.department}</td>
                          <td className="py-2 px-2.5 font-extrabold text-indigo-900">{formatRial(emp.currBenefits)}</td>
                          <td className="py-2 px-2.5 text-slate-600">{hasBaseline ? formatRial(emp.prevBenefits) : '—'}</td>
                          <td className="py-2 px-2.5 text-teal-800">{formatRial(emp.netPayable)}</td>
                          <td className="py-2 px-2.5 text-center">
                            <DeltaBadge value={emp.benefitsGrowthPct} hasBaseline={hasBaseline} />
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* SECTION 2: PAYROLL MONTHLY COMPARISON */}
      {activeSection === 'payroll' && (
        <div className="space-y-5">
          <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-3.5">
            <div className="bg-white border border-slate-200 rounded-2xl p-4 space-y-1.5">
              <div className="text-xs text-slate-500 font-semibold">جمع مزایای ناخالص</div>
              <div className="text-lg font-extrabold text-slate-900 persian-num tabular-nums">
                {formatRial(periodStats.curr.totalBenefits)}
              </div>
              <div className="flex items-center justify-between text-[11px] text-slate-600 persian-num">
                <span>سرانه: {formatRial(periodStats.curr.avgBenefits)}</span>
                <DeltaBadge
                  value={calcGrowth(periodStats.curr.totalBenefits, periodStats.prev.totalBenefits)}
                  hasBaseline={hasBaseline}
                />
              </div>
            </div>

            <div className="bg-white border border-slate-200 rounded-2xl p-4 space-y-1.5">
              <div className="text-xs text-slate-500 font-semibold">خالص پرداختی نهایی</div>
              <div className="text-lg font-extrabold text-teal-800 persian-num tabular-nums">
                {formatRial(periodStats.curr.totalNet)}
              </div>
              <div className="flex items-center justify-between text-[11px] text-slate-600 persian-num">
                <span>سرانه: {formatRial(periodStats.curr.avgNet)}</span>
                <DeltaBadge
                  value={calcGrowth(periodStats.curr.totalNet, periodStats.prev.totalNet)}
                  hasBaseline={hasBaseline}
                />
              </div>
            </div>

            <div className="bg-white border border-slate-200 rounded-2xl p-4 space-y-1.5">
              <div className="text-xs text-slate-500 font-semibold">جمع کسورات و مالیات حقوق</div>
              <div className="text-lg font-extrabold text-rose-700 persian-num tabular-nums">
                {formatRial(periodStats.curr.totalDeductions)}
              </div>
              <div className="text-[11px] text-slate-600 persian-num">
                مالیات ثبت‌شده: {formatRial(periodStats.curr.totalTax)}
              </div>
            </div>

            <div className="bg-white border border-slate-200 rounded-2xl p-4 space-y-1.5">
              <div className="text-xs text-slate-500 font-semibold">حقوق پایه حکم و اضافه‌کاری</div>
              <div className="text-lg font-extrabold text-indigo-800 persian-num tabular-nums">
                {formatRial(periodStats.curr.totalBaseOrder)}
              </div>
              <div className="text-[11px] text-slate-600 persian-num">
                اضافه‌کاری: {formatRial(periodStats.curr.totalOvertime)}
              </div>
            </div>
          </div>

          {/* Payroll Components Comparison Chart */}
          <div className="bg-white border border-slate-200 rounded-2xl p-4 sm:p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="text-sm font-extrabold text-slate-900">
                  مقایسه سرفصل‌های حقوق: ماه جاری در برابر ماه مبنا (میلیون ریال)
                </h2>
                <p className="text-[11px] text-slate-500 mt-0.5 persian-num">
                  مقایسه مستقیم اجزای اصلی فیش حقوق بین {currentPeriod ? getPeriodLabel(currentPeriod) : '—'} و {hasBaseline ? getPeriodLabel(baselinePeriod) : 'بدون مبنا'}
                </p>
              </div>
              <SectionActionButtons
                canPrint={canPrint}
                canExportExcel={canExportExcel}
                onPrint={() => openPrintForSection('payroll', false)}
                onPdf={() => openPrintForSection('payroll', true)}
                onExcel={exportFullExcel}
              />
            </div>

            <div className="h-[300px] w-full" dir="ltr">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={payrollComponentsComparison} margin={{ top: 10, right: 16, left: 8, bottom: 8 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                  <XAxis dataKey="name" tick={{ fontSize: 11, fill: '#334155' }} />
                  <YAxis tick={{ fontSize: 11, fill: '#334155' }} />
                  <Tooltip formatter={(val: any) => `${toPersianDigits(Number(val).toLocaleString('en-US'))} م.ر`} />
                  <Legend wrapperStyle={{ fontSize: 11 }} />
                  <Bar dataKey="currentM" name="ماه جاری (م.ر)" fill="#4338ca" radius={[4, 4, 0, 0]} />
                  {hasBaseline && <Bar dataKey="prevM" name="ماه مبنا (م.ر)" fill="#94a3b8" radius={[4, 4, 0, 0]} />}
                </BarChart>
              </ResponsiveContainer>
            </div>
          </div>

          {/* Unit-by-Unit Payroll Comparison Table */}
          <div className="bg-white border border-slate-200 rounded-2xl p-4 sm:p-5 space-y-3">
            <h2 className="text-sm font-extrabold text-slate-900">
              تفکیک واحدهای سازمانی در حقوق و دستمزد (مقایسه با ماه مبنا)
            </h2>
            <div className="overflow-x-auto">
              <table className="w-full text-xs border-collapse persian-num tabular-nums">
                <thead>
                  <tr className="bg-slate-100 text-slate-700 border-b border-slate-200">
                    <th className="py-2.5 px-3 text-right">واحد سازمانی</th>
                    <th className="py-2.5 px-3 text-center">نفر (جاری / مبنا)</th>
                    <th className="py-2.5 px-3 text-right">جمع مزایا جاری</th>
                    <th className="py-2.5 px-3 text-right">خالص پرداختی جاری</th>
                    <th className="py-2.5 px-3 text-right">خالص ماه مبنا</th>
                    <th className="py-2.5 px-3 text-right">میانگین سرانه خالص</th>
                    <th className="py-2.5 px-3 text-center">تغییر نسبت به مبنا</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {payrollUnitComparison.length === 0 ? (
                    <tr>
                      <td colSpan={7} className="py-8 text-center text-slate-500">
                        اطلاعات حقوقی برای دوره انتخاب‌شده ثبت نشده است.
                      </td>
                    </tr>
                  ) : (
                    payrollUnitComparison.map((u) => (
                      <tr key={u.unit} className="hover:bg-slate-50">
                        <td className="py-2.5 px-3 font-bold text-slate-900">{u.unit}</td>
                        <td className="py-2.5 px-3 text-center">
                          {toPersianDigits(u.currCount)} / {toPersianDigits(u.prevCount)}
                        </td>
                        <td className="py-2.5 px-3">{formatRial(u.currBenefits)}</td>
                        <td className="py-2.5 px-3 font-bold text-slate-900">{formatRial(u.currNet)}</td>
                        <td className="py-2.5 px-3 text-slate-600">{formatRial(u.prevNet)}</td>
                        <td className="py-2.5 px-3 text-indigo-800 font-semibold">{formatRial(u.avgNet)}</td>
                        <td className="py-2.5 px-3 text-center">
                          <DeltaBadge value={u.netGrowthPct} hasBaseline={hasBaseline} />
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>

          {/* Role Tier Summary */}
          {payrollRoleTierStats.length > 0 && (
            <div className="bg-white border border-slate-200 rounded-2xl p-4 sm:p-5 space-y-3">
              <h2 className="text-sm font-extrabold text-slate-900">
                توزیع حقوق بر اساس رده سازمانی (مدیر، رئیس، مسئول، کارشناس، اپراتور)
              </h2>
              <div className="overflow-x-auto">
                <table className="w-full text-xs border-collapse persian-num tabular-nums">
                  <thead>
                    <tr className="bg-slate-100 text-slate-700 border-b border-slate-200">
                      <th className="py-2.5 px-3 text-right">رده سازمانی</th>
                      <th className="py-2.5 px-3 text-center">تعداد نفر</th>
                      <th className="py-2.5 px-3 text-right">خالص پرداختی جاری</th>
                      <th className="py-2.5 px-3 text-right">میانگین سرانه خالص</th>
                      <th className="py-2.5 px-3 text-center">رشد نسبت به مبنا</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {payrollRoleTierStats.map((t) => (
                      <tr key={t.tier} className="hover:bg-slate-50">
                        <td className="py-2.5 px-3 font-bold text-slate-900">{t.tier}</td>
                        <td className="py-2.5 px-3 text-center">{toPersianDigits(t.currCount)}</td>
                        <td className="py-2.5 px-3 font-bold">{formatRial(t.currNet)}</td>
                        <td className="py-2.5 px-3">{formatRial(t.avgNet)}</td>
                        <td className="py-2.5 px-3 text-center">
                          <DeltaBadge value={t.growthPct} hasBaseline={hasBaseline} />
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </div>
      )}

      {/* SECTION 3: KARANEH & GROWTH ANALYTICS */}
      {activeSection === 'karaneh' && (
        <div className="space-y-5">
          <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-3.5">
            <div className="bg-white border border-slate-200 rounded-2xl p-4 space-y-1.5">
              <div className="text-xs text-slate-500 font-semibold">جمع کارانه دوره جاری</div>
              <div className="text-lg font-extrabold text-slate-900 persian-num tabular-nums">
                {formatRial(periodStats.curr.totalKaraneh)}
              </div>
              <div className="flex items-center justify-between text-[11px] text-slate-600 persian-num">
                <span>{toPersianDigits(periodStats.curr.karanehCount)} نفر</span>
                <DeltaBadge
                  value={calcGrowth(periodStats.curr.totalKaraneh, periodStats.prev.totalKaraneh)}
                  hasBaseline={hasBaseline}
                />
              </div>
            </div>

            <div className="bg-white border border-slate-200 rounded-2xl p-4 space-y-1.5">
              <div className="text-xs text-slate-500 font-semibold">کارانه نهایی ارسالی (تاییدشده)</div>
              <div className="text-lg font-extrabold text-emerald-700 persian-num tabular-nums">
                {formatRial(periodStats.curr.totalSubmittedKaraneh)}
              </div>
              <div className="text-[11px] text-slate-600 persian-num">
                {toPersianDigits(periodStats.curr.submittedKaranehCount)} ردیف نهایی‌شده
              </div>
            </div>

            <div className="bg-white border border-slate-200 rounded-2xl p-4 space-y-1.5">
              <div className="text-xs text-slate-500 font-semibold">کارانه در وضعیت پیش‌نویس</div>
              <div className="text-lg font-extrabold text-amber-700 persian-num tabular-nums">
                {formatRial(periodStats.curr.totalDraftKaraneh)}
              </div>
              <div className="text-[11px] text-slate-600 persian-num">
                {toPersianDigits(periodStats.curr.karanehCount - periodStats.curr.submittedKaranehCount)} ردیف در انتظار ارسال
              </div>
            </div>

            <div className="bg-white border border-slate-200 rounded-2xl p-4 space-y-1.5">
              <div className="text-xs text-slate-500 font-semibold">میانگین سرانه کارانه</div>
              <div className="text-lg font-extrabold text-indigo-800 persian-num tabular-nums">
                {formatRial(periodStats.curr.avgKaraneh)}
              </div>
              <div className="flex items-center justify-between text-[11px] text-slate-600 persian-num">
                <span>مبنا: {formatRial(periodStats.prev.avgKaraneh)}</span>
                <DeltaBadge
                  value={calcGrowth(periodStats.curr.avgKaraneh, periodStats.prev.avgKaraneh)}
                  hasBaseline={hasBaseline}
                />
              </div>
            </div>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            {/* Monthly Submitted vs Draft Trend */}
            <div className="bg-white border border-slate-200 rounded-2xl p-4 sm:p-5 space-y-4">
              <div>
                <h2 className="text-sm font-extrabold text-slate-900">
                  روند ماهانه کارانه نهایی ارسالی و پیش‌نویس (میلیون ریال)
                </h2>
                <p className="text-[11px] text-slate-500 mt-0.5">
                  نسبت کارانه‌های تایید و ارسال‌شده به پیش‌نویس‌ها در طول ماه‌ها
                </p>
              </div>
              <div className="h-[270px] w-full" dir="ltr">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={monthlyTimeline} margin={{ top: 8, right: 12, left: 4, bottom: 8 }}>
                    <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                    <XAxis dataKey="periodLabel" tick={{ fontSize: 11, fill: '#334155' }} />
                    <YAxis tick={{ fontSize: 11, fill: '#334155' }} />
                    <Tooltip formatter={(val: any) => `${toPersianDigits(Number(val).toLocaleString('en-US'))} م.ر`} />
                    <Legend wrapperStyle={{ fontSize: 11 }} />
                    <Bar dataKey="karanehSubmittedM" stackId="a" name="کارانه نهایی ارسالی (م.ر)" fill="#059669" />
                    <Bar dataKey="karanehDraftM" stackId="a" name="پیش‌نویس (م.ر)" fill="#f59e0b" radius={[4, 4, 0, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </div>

            {/* Unit Current vs Baseline Bar Chart */}
            <div className="bg-white border border-slate-200 rounded-2xl p-4 sm:p-5 space-y-4">
              <div className="flex items-start justify-between gap-2">
                <div>
                  <h2 className="text-sm font-extrabold text-slate-900">
                    مقایسه کارانه واحدها: ماه جاری با ماه مبنا (میلیون ریال)
                  </h2>
                  <p className="text-[11px] text-slate-500 mt-0.5">
                    واحدهای با بیشترین سهم کارانه در دوره انتخاب‌شده
                  </p>
                </div>
                <SectionActionButtons
                  canPrint={canPrint}
                  canExportExcel={canExportExcel}
                  onPrint={() => openPrintForSection('karaneh', false)}
                  onPdf={() => openPrintForSection('karaneh', true)}
                  onExcel={exportFullExcel}
                />
              </div>
              <div className="h-[270px] w-full" dir="ltr">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={karanehUnitComparison.slice(0, 8)} margin={{ top: 8, right: 12, left: 4, bottom: 8 }}>
                    <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                    <XAxis dataKey="unit" tick={{ fontSize: 10, fill: '#334155' }} />
                    <YAxis tick={{ fontSize: 11, fill: '#334155' }} />
                    <Tooltip formatter={(val: any) => `${toPersianDigits(Number(val).toLocaleString('en-US'))} م.ر`} />
                    <Legend wrapperStyle={{ fontSize: 11 }} />
                    <Bar dataKey="currM" name="ماه جاری (م.ر)" fill="#0284c7" radius={[4, 4, 0, 0]} />
                    {hasBaseline && <Bar dataKey="prevM" name="ماه مبنا (م.ر)" fill="#cbd5e1" radius={[4, 4, 0, 0]} />}
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </div>
          </div>

          {/* Unit Karaneh Breakdown Table */}
          <div className="bg-white border border-slate-200 rounded-2xl p-4 sm:p-5 space-y-3">
            <h2 className="text-sm font-extrabold text-slate-900">
              جدول تحلیلی کارانه واحدهای سازمانی و وضعیت ارسال نهایی
            </h2>
            <div className="overflow-x-auto">
              <table className="w-full text-xs border-collapse persian-num tabular-nums">
                <thead>
                  <tr className="bg-slate-100 text-slate-700 border-b border-slate-200">
                    <th className="py-2.5 px-3 text-right">واحد سازمانی</th>
                    <th className="py-2.5 px-3 text-center">تعداد پرسنل</th>
                    <th className="py-2.5 px-3 text-center">نهایی‌شده</th>
                    <th className="py-2.5 px-3 text-right">جمع کارانه جاری</th>
                    <th className="py-2.5 px-3 text-right">جمع کارانه مبنا</th>
                    <th className="py-2.5 px-3 text-right">اختلاف مبلغ</th>
                    <th className="py-2.5 px-3 text-right">میانگین سرانه</th>
                    <th className="py-2.5 px-3 text-center">درصد رشد</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {karanehUnitComparison.length === 0 ? (
                    <tr>
                      <td colSpan={8} className="py-8 text-center text-slate-500">
                        اطلاعات کارانه‌ای برای این دوره یافت نشد.
                      </td>
                    </tr>
                  ) : (
                    karanehUnitComparison.map((u) => (
                      <tr key={u.unit} className="hover:bg-slate-50">
                        <td className="py-2.5 px-3 font-bold text-slate-900">{u.unit}</td>
                        <td className="py-2.5 px-3 text-center">{toPersianDigits(u.currCount)}</td>
                        <td className="py-2.5 px-3 text-center text-emerald-700 font-bold">{toPersianDigits(u.submittedCount)}</td>
                        <td className="py-2.5 px-3 font-bold text-slate-900">{formatRial(u.currTotal)}</td>
                        <td className="py-2.5 px-3 text-slate-600">{formatRial(u.prevTotal)}</td>
                        <td className={`py-2.5 px-3 font-bold ${u.diff >= 0 ? 'text-emerald-700' : 'text-rose-700'}`}>
                          {u.diff > 0 ? `+${formatRial(u.diff)}` : formatRial(u.diff)}
                        </td>
                        <td className="py-2.5 px-3">{formatRial(u.avgCurr)}</td>
                        <td className="py-2.5 px-3 text-center">
                          <DeltaBadge value={u.growthPct} hasBaseline={hasBaseline} />
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>

          {/* Top Personnel Variance */}
          {topKaranehMovers.length > 0 && (
            <div className="bg-white border border-slate-200 rounded-2xl p-4 sm:p-5 space-y-3">
              <h2 className="text-sm font-extrabold text-slate-900">
                بیشترین تغییرات کارانه پرسنلی در مقایسه دو ماه
              </h2>
              <div className="overflow-x-auto">
                <table className="w-full text-xs border-collapse persian-num tabular-nums">
                  <thead>
                    <tr className="bg-slate-100 text-slate-700 border-b border-slate-200">
                      <th className="py-2.5 px-3 text-right">کد پرسنلی</th>
                      <th className="py-2.5 px-3 text-right">نام و نام خانوادگی</th>
                      <th className="py-2.5 px-3 text-right">واحد سازمانی</th>
                      <th className="py-2.5 px-3 text-right">کارانه جاری</th>
                      <th className="py-2.5 px-3 text-right">کارانه مبنا</th>
                      <th className="py-2.5 px-3 text-right">اختلاف</th>
                      <th className="py-2.5 px-3 text-center">وضعیت</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {topKaranehMovers.map((m) => (
                      <tr key={`${m.personnelCode}-${m.department}`} className="hover:bg-slate-50">
                        <td className="py-2 px-3">{toPersianDigits(m.personnelCode)}</td>
                        <td className="py-2 px-3 font-bold text-slate-900">{m.fullName}</td>
                        <td className="py-2 px-3 text-slate-600">{m.department}</td>
                        <td className="py-2 px-3 font-bold">{formatRial(m.currAmt)}</td>
                        <td className="py-2 px-3 text-slate-600">{formatRial(m.prevAmt)}</td>
                        <td className={`py-2 px-3 font-bold ${m.diff >= 0 ? 'text-emerald-700' : 'text-rose-700'}`}>
                          {m.diff > 0 ? `+${formatRial(m.diff)}` : formatRial(m.diff)}
                        </td>
                        <td className="py-2 px-3 text-center text-slate-700">{m.status}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </div>
      )}

      {/* SECTION 4: WORKFORCE & JOB CLASSIFICATIONS */}
      {activeSection === 'workforce' && (
        <div className="space-y-5">
          <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-3.5">
            <div className="bg-white border border-slate-200 rounded-2xl p-4 space-y-1.5">
              <div className="text-xs text-slate-500 font-semibold">جمع کل پرونده‌های پرسنلی</div>
              <div className="text-lg font-extrabold text-slate-900 persian-num tabular-nums">
                {toPersianDigits(workforceSummary.total)} نفر
              </div>
              <div className="text-[11px] text-slate-600 persian-num">
                فعال: {toPersianDigits(workforceSummary.active)} · مرخصی/ماموریت: {toPersianDigits(workforceSummary.onLeaveOrMission)}
              </div>
            </div>

            <div className="bg-white border border-slate-200 rounded-2xl p-4 space-y-1.5">
              <div className="text-xs text-slate-500 font-semibold">میانگین حقوق پایه حکمی پرونده‌ها</div>
              <div className="text-lg font-extrabold text-indigo-800 persian-num tabular-nums">
                {formatRial(workforceSummary.avgBaseSalary)}
              </div>
              <div className="text-[11px] text-slate-600 persian-num">
                بر اساس حقوق پایه ثبت‌شده در کارگزینی
              </div>
            </div>

            <div className="bg-white border border-slate-200 rounded-2xl p-4 space-y-1.5">
              <div className="text-xs text-slate-500 font-semibold">پوشش اسکن مدارک و بستگان</div>
              <div className="text-lg font-extrabold text-emerald-700 persian-num tabular-nums">
                {formatPercent(workforceSummary.docsPct)} تکمیل مدارک
              </div>
              <div className="text-[11px] text-slate-600 persian-num">
                {toPersianDigits(workforceSummary.withDocs)} پرونده دارای تصویر مدرک · {toPersianDigits(workforceSummary.totalRelatives)} فرد تحت تکفل/بستگان
              </div>
            </div>

            <div className="bg-white border border-slate-200 rounded-2xl p-4 space-y-1.5">
              <div className="text-xs text-slate-500 font-semibold">گروه‌ها و ردیف‌های طبقه‌بندی</div>
              <div className="text-lg font-extrabold text-purple-800 persian-num tabular-nums">
                {toPersianDigits(jobGroups.length)} گروه شغلی
              </div>
              <div className="text-[11px] text-slate-600 persian-num">
                {toPersianDigits(filteredClassifications.length)} ردیف در جدول طبقه‌بندی مشاغل
              </div>
            </div>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            {/* Workforce by Department */}
            <div className="bg-white border border-slate-200 rounded-2xl p-4 sm:p-5 space-y-4">
              <div className="flex items-start justify-between gap-2">
                <div>
                  <h2 className="text-sm font-extrabold text-slate-900">
                    توزیع پرسنل در واحدهای سازمانی
                  </h2>
                  <p className="text-[11px] text-slate-500 mt-0.5">
                    مقایسه تعداد کل پرونده‌ها با پرسنل فعال هر واحد
                  </p>
                </div>
                <SectionActionButtons
                  canPrint={canPrint}
                  canExportExcel={canExportExcel}
                  onPrint={() => openPrintForSection('workforce', false)}
                  onPdf={() => openPrintForSection('workforce', true)}
                  onExcel={exportFullExcel}
                />
              </div>
              <div className="h-[280px] w-full" dir="ltr">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={workforceSummary.byDept.slice(0, 10)} margin={{ top: 8, right: 12, left: 4, bottom: 8 }}>
                    <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                    <XAxis dataKey="name" tick={{ fontSize: 10, fill: '#334155' }} />
                    <YAxis tick={{ fontSize: 11, fill: '#334155' }} />
                    <Tooltip formatter={(val: any) => `${toPersianDigits(val)} نفر`} />
                    <Legend wrapperStyle={{ fontSize: 11 }} />
                    <Bar dataKey="total" name="کل پرونده‌ها" fill="#6366f1" radius={[4, 4, 0, 0]} />
                    <Bar dataKey="active" name="پرسنل فعال" fill="#10b981" radius={[4, 4, 0, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </div>

            {/* Employment Type Breakdown Pie */}
            <div className="bg-white border border-slate-200 rounded-2xl p-4 sm:p-5 space-y-4">
              <div>
                <h2 className="text-sm font-extrabold text-slate-900">
                  ترکیب قراردادها و نوع استخدام نیروی انسانی
                </h2>
                <p className="text-[11px] text-slate-500 mt-0.5">
                  سهم نیروهای رسمی، پیمانی، قراردادی و شرکتی
                </p>
              </div>
              <div className="h-[280px] w-full" dir="ltr">
                <ResponsiveContainer width="100%" height="100%">
                  <PieChart>
                    <Pie
                      data={workforceSummary.byEmploymentType}
                      dataKey="value"
                      nameKey="name"
                      cx="50%"
                      cy="50%"
                      outerRadius={90}
                      label={({ name, value }) => `${name} (${toPersianDigits(value)})`}
                    >
                      {workforceSummary.byEmploymentType.map((entry, idx) => (
                        <Cell key={entry.name} fill={PALETTE[idx % PALETTE.length]} />
                      ))}
                    </Pie>
                    <Tooltip formatter={(val: any) => `${toPersianDigits(val)} نفر`} />
                  </PieChart>
                </ResponsiveContainer>
              </div>
            </div>
          </div>

          {/* Job Groups & Classifications Breakdown Table */}
          <div className="bg-white border border-slate-200 rounded-2xl p-4 sm:p-5 space-y-3">
            <h2 className="text-sm font-extrabold text-slate-900 flex items-center gap-2">
              <Award className="w-4 h-4 text-purple-600" />
              <span>ساختار گروه‌های شغلی، کف و سقف حقوق و پوشش طبقه‌بندی مشاغل</span>
            </h2>
            <div className="overflow-x-auto">
              <table className="w-full text-xs border-collapse persian-num tabular-nums">
                <thead>
                  <tr className="bg-slate-100 text-slate-700 border-b border-slate-200">
                    <th className="py-2.5 px-3 text-right">کد / عنوان گروه</th>
                    <th className="py-2.5 px-3 text-center">رتبه</th>
                    <th className="py-2.5 px-3 text-center">پرسنل کارگزینی</th>
                    <th className="py-2.5 px-3 text-center">ردیف طبقه‌بندی</th>
                    <th className="py-2.5 px-3 text-right">حداقل حقوق گروه</th>
                    <th className="py-2.5 px-3 text-right">حداکثر حقوق گروه</th>
                    <th className="py-2.5 px-3 text-right">سقف کارانه مصوب</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {jobGroupsBreakdown.length === 0 ? (
                    <tr>
                      <td colSpan={7} className="py-8 text-center text-slate-500">
                        گروه شغلی ثبت نشده است.
                      </td>
                    </tr>
                  ) : (
                    jobGroupsBreakdown.map((jg) => (
                      <tr key={jg.id} className="hover:bg-slate-50">
                        <td className="py-2.5 px-3 font-bold text-slate-900">{jg.code} — {jg.title}</td>
                        <td className="py-2.5 px-3 text-center">{toPersianDigits(jg.grade)}</td>
                        <td className="py-2.5 px-3 text-center">{toPersianDigits(jg.persCount)}</td>
                        <td className="py-2.5 px-3 text-center">{toPersianDigits(jg.jcCount)}</td>
                        <td className="py-2.5 px-3">{formatRial(jg.minBaseSalary)}</td>
                        <td className="py-2.5 px-3">{formatRial(jg.maxBaseSalary)}</td>
                        <td className="py-2.5 px-3 font-bold text-indigo-800">{formatRial(jg.maxKaranehCeiling)}</td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* SECTION 5: COMMITMENTS & GUARANTEES */}
      {activeSection === 'commitments' && (
        <div className="space-y-5">
          <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-3.5">
            <div className="bg-white border border-slate-200 rounded-2xl p-4 space-y-1.5">
              <div className="text-xs text-slate-500 font-semibold">کل فقرات تعهد و تضمین</div>
              <div className="text-lg font-extrabold text-slate-900 persian-num tabular-nums">
                {toPersianDigits(commitmentsSummary.total)} سند
              </div>
              <div className="text-[11px] text-slate-600 persian-num">
                بایگانی‌شده: {toPersianDigits(commitmentsSummary.archivedCount)} مورد
              </div>
            </div>

            <div className="bg-white border border-slate-200 rounded-2xl p-4 space-y-1.5">
              <div className="text-xs text-slate-500 font-semibold">اسناد جاری و معتبر</div>
              <div className="text-lg font-extrabold text-emerald-700 persian-num tabular-nums">
                {toPersianDigits(commitmentsSummary.validCount)} فقره
              </div>
              <div className="text-[11px] text-slate-600 persian-num">
                مبلغ جاری: {formatRial(commitmentsSummary.validAmount)}
              </div>
            </div>

            <div className="bg-white border border-slate-200 rounded-2xl p-4 space-y-1.5">
              <div className="text-xs text-slate-500 font-semibold">ارزش کل تعهدات ثبت‌شده</div>
              <div className="text-lg font-extrabold text-indigo-800 persian-num tabular-nums">
                {formatRial(commitmentsSummary.totalAmount)}
              </div>
              <div className="text-[11px] text-slate-600 persian-num">
                قبلاً گرفته‌شده: {formatRial(commitmentsSummary.prevTakenTotal)}
              </div>
            </div>

            <div className="bg-white border border-slate-200 rounded-2xl p-4 space-y-1.5">
              <div className="text-xs text-slate-500 font-semibold">جمع سقف کل مجاز ثبت‌شده</div>
              <div className="text-lg font-extrabold text-slate-900 persian-num tabular-nums">
                {formatRial(commitmentsSummary.maxAllowedTotal)}
              </div>
              <div className="text-[11px] text-slate-600 persian-num">
                مانده تا سقف: {formatRial(Math.max(0, commitmentsSummary.maxAllowedTotal - commitmentsSummary.totalAmount - commitmentsSummary.prevTakenTotal))}
              </div>
            </div>
          </div>

          <div className="bg-white border border-slate-200 rounded-2xl p-4 sm:p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="text-sm font-extrabold text-slate-900">
                  توزیع اسناد تعهد پرسنلی بر اساس نوع و وضعیت
                </h2>
                <p className="text-[11px] text-slate-500 mt-0.5">
                  تفکیک سفته‌ها، تعهدات حسابداری، چک تضمین و سایر اسناد منابع انسانی
                </p>
              </div>
              <SectionActionButtons
                canPrint={canPrint}
                canExportExcel={canExportExcel}
                onPrint={() => openPrintForSection('commitments', false)}
                onPdf={() => openPrintForSection('commitments', true)}
                onExcel={exportFullExcel}
              />
            </div>

            {commitmentsSummary.byStatus.length > 0 && (
              <div className="h-[260px] w-full" dir="ltr">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={commitmentsSummary.byType} margin={{ top: 8, right: 12, left: 4, bottom: 8 }}>
                    <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                    <XAxis dataKey="type" tick={{ fontSize: 11, fill: '#334155' }} />
                    <YAxis tick={{ fontSize: 11, fill: '#334155' }} />
                    <Tooltip formatter={(val: any) => `${toPersianDigits(val)} فقره`} />
                    <Legend wrapperStyle={{ fontSize: 11 }} />
                    <Bar dataKey="validCount" name="جاری و معتبر" fill="#059669" radius={[4, 4, 0, 0]} />
                    <Bar dataKey="otherCount" name="سایر وضعیت‌ها" fill="#94a3b8" radius={[4, 4, 0, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            )}

            <div className="overflow-x-auto">
              <table className="w-full text-xs border-collapse persian-num tabular-nums">
                <thead>
                  <tr className="bg-slate-100 text-slate-700 border-b border-slate-200">
                    <th className="py-2.5 px-3 text-right">نوع تعهد / تضمین</th>
                    <th className="py-2.5 px-3 text-center">کل فقرات</th>
                    <th className="py-2.5 px-3 text-center">جاری و معتبر</th>
                    <th className="py-2.5 px-3 text-right">جمع مبلغ تعهد</th>
                    <th className="py-2.5 px-3 text-right">قبلاً گرفته‌شده</th>
                    <th className="py-2.5 px-3 text-right">سقف مجاز ثبت‌شده</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {commitmentsSummary.byType.length === 0 ? (
                    <tr>
                      <td colSpan={6} className="py-8 text-center text-slate-500">
                        سند تعهدی ثبت نشده است.
                      </td>
                    </tr>
                  ) : (
                    commitmentsSummary.byType.map((c) => (
                      <tr key={c.type} className="hover:bg-slate-50">
                        <td className="py-2.5 px-3 font-bold text-slate-900">{c.type}</td>
                        <td className="py-2.5 px-3 text-center">{toPersianDigits(c.count)}</td>
                        <td className="py-2.5 px-3 text-center text-emerald-700 font-bold">{toPersianDigits(c.validCount)}</td>
                        <td className="py-2.5 px-3 font-bold text-slate-900">{formatRial(c.amount)}</td>
                        <td className="py-2.5 px-3">{formatRial(c.previouslyTaken)}</td>
                        <td className="py-2.5 px-3">{formatRial(c.maxAllowed)}</td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* A4 Official Print & PDF Modal */}
      <CeoPrintModal
        payload={printPayload}
        ceoBadgeText="مدیر منابع انسانی شرکت نگین پرتو نصر"
        onClose={() => setPrintPayload(null)}
      />
    </div>
  );
};
