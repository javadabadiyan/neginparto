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
  Eye,
  ChevronLeft,
  ChevronDown,
  ChevronUp,
} from 'lucide-react';
import { DetailDrilldownModal, DrilldownPayload } from './PageShell';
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

type SectionTab = 'benefits' | 'karaneh' | 'net' | 'workforce';
type MetricDomainKey = 'benefits' | 'karaneh' | 'net';

interface SingleMetricGroupRow {
  key: string;
  count: number;
  prevCount: number;
  currTotal: number;
  prevTotal: number;
  diff: number;
  growthPct: number;
  currAvg: number;
  prevAvg: number;
  avgGrowthPct: number;
  currTotalM: number;
  currAvgM: number;
}

interface SingleMetricTrendRow {
  period: string;
  periodLabel: string;
  count: number;
  total: number;
  avg: number;
  diff: number;
  growthPct: number;
  totalM: number;
  avgM: number;
}

interface NormalizedMetricRecord {
  personnelCode: string;
  fullName: string;
  department: string;
  position: string;
  roleTier: string;
  submitter: string;
  period: string;
  amount: number;
}

interface SingleMetricDataset {
  domain: MetricDomainKey;
  title: string;
  subtitle: string;
  recordUnitLabel: string;
  accentHex: string;
  secondaryHex: string;
  activePeriod: string;
  prevPeriod: string;
  hasPrev: boolean;
  count: number;
  prevCount: number;
  currTotal: number;
  prevTotal: number;
  diff: number;
  growthPct: number;
  currAvg: number;
  prevAvg: number;
  avgGrowthPct: number;
  extraNote: string;
  topUnit: SingleMetricGroupRow | null;
  monthlyTrend: SingleMetricTrendRow[];
  unitRows: SingleMetricGroupRow[];
  operatorTitleRows: SingleMetricGroupRow[];
  roleTierRows: SingleMetricGroupRow[];
  submitterRows: SingleMetricGroupRow[];
  currItems: NormalizedMetricRecord[];
  prevItems: NormalizedMetricRecord[];
  allFilteredItems: NormalizedMetricRecord[];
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
  if (!hasPrev) return 'دوره پایه';
  if (Math.abs(pct) < 0.05) return '۰٪ بدون تغییر';
  const sign = pct > 0 ? '+' : '-';
  return `${sign}${toPersianDigits(Math.abs(pct).toFixed(1))}٪`;
};

const GrowthBadgeText: React.FC<{ pct: number; hasPrev?: boolean }> = ({ pct, hasPrev = true }) => {
  if (!hasPrev) {
    return <span className="text-[11px] font-semibold text-slate-500">دوره پایه</span>;
  }
  if (Math.abs(pct) < 0.05) {
    return (
      <span className="text-[11px] font-semibold text-slate-500 tabular-nums persian-num">
        ۰٪ بدون تغییر
      </span>
    );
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

function buildSingleMetricGroupRows<T>(
  currItems: T[],
  prevItems: T[],
  getKey: (item: T) => string,
  getAmount: (item: T) => number,
  preferredOrder?: string[]
): SingleMetricGroupRow[] {
  const buckets = new Map<
    string,
    { count: number; prevCount: number; currTotal: number; prevTotal: number }
  >();

  const ensure = (rawKey: string) => {
    const k = (rawKey || '').trim() || 'تعیین نشده';
    if (!buckets.has(k)) {
      buckets.set(k, { count: 0, prevCount: 0, currTotal: 0, prevTotal: 0 });
    }
    return buckets.get(k)!;
  };

  currItems.forEach((item) => {
    const b = ensure(getKey(item));
    b.count += 1;
    b.currTotal += Number(getAmount(item) || 0);
  });

  prevItems.forEach((item) => {
    const b = ensure(getKey(item));
    b.prevCount += 1;
    b.prevTotal += Number(getAmount(item) || 0);
  });

  const rows: SingleMetricGroupRow[] = Array.from(buckets.entries())
    .filter(([, b]) => b.count > 0 || b.prevCount > 0)
    .map(([key, b]) => {
      const currAvg = b.count > 0 ? Math.round(b.currTotal / b.count) : 0;
      const prevAvg = b.prevCount > 0 ? Math.round(b.prevTotal / b.prevCount) : 0;
      return {
        key,
        count: b.count,
        prevCount: b.prevCount,
        currTotal: b.currTotal,
        prevTotal: b.prevTotal,
        diff: b.currTotal - b.prevTotal,
        growthPct: calcGrowthPct(b.currTotal, b.prevTotal),
        currAvg,
        prevAvg,
        avgGrowthPct: calcGrowthPct(currAvg, prevAvg),
        currTotalM: toMillion(b.currTotal),
        currAvgM: toMillion(currAvg),
      };
    });

  if (preferredOrder && preferredOrder.length > 0) {
    return rows.sort((a, b) => {
      const ia = preferredOrder.indexOf(a.key);
      const ib = preferredOrder.indexOf(b.key);
      if (ia !== -1 && ib !== -1) return ia - ib;
      if (ia !== -1) return -1;
      if (ib !== -1) return 1;
      return b.currTotal - a.currTotal;
    });
  }

  return rows.sort((a, b) => b.currTotal - a.currTotal || b.count - a.count);
}

function buildSingleMetricTrend<T>(
  items: T[],
  getPeriod: (item: T) => string,
  getAmount: (item: T) => number
): SingleMetricTrendRow[] {
  const map = new Map<string, { count: number; total: number }>();
  items.forEach((item) => {
    const p = (getPeriod(item) || '').trim();
    if (!p) return;
    const cur = map.get(p) || { count: 0, total: 0 };
    cur.count += 1;
    cur.total += Number(getAmount(item) || 0);
    map.set(p, cur);
  });

  const periodsAsc = sortPeriodsAsc(Array.from(map.keys()));
  let prevTotal = 0;

  return periodsAsc.map((period, idx) => {
    const entry = map.get(period)!;
    const avg = entry.count > 0 ? Math.round(entry.total / entry.count) : 0;
    const diff = idx === 0 ? 0 : entry.total - prevTotal;
    const growthPct = idx === 0 ? 0 : calcGrowthPct(entry.total, prevTotal);
    prevTotal = entry.total;

    return {
      period,
      periodLabel: getPeriodLabel(period),
      count: entry.count,
      total: entry.total,
      avg,
      diff,
      growthPct,
      totalM: toMillion(entry.total),
      avgM: toMillion(avg),
    };
  });
}

const CustomPersianTooltip: React.FC<any> = ({ active, payload, label, mode }) => {
  if (!active || !payload || payload.length === 0) return null;
  return (
    <div
      dir="rtl"
      className="bg-white/95 backdrop-blur-xs border border-slate-200 rounded-xl shadow-lg p-3 text-xs text-slate-800 space-y-1.5 min-w-[190px]"
    >
      {label && <div className="font-bold text-slate-900 border-b border-slate-100 pb-1">{label}</div>}
      {payload.map((entry: any, idx: number) => {
        const val = Number(entry.value || 0);
        const formatted =
          mode === 'currency'
            ? formatRial(val)
            : mode === 'million'
            ? formatRial(Math.round(val * 1_000_000))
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

interface SingleMetricAnalysisViewProps {
  dataset: SingleMetricDataset;
  onInspectPayload: (payload: DrilldownPayload) => void;
}

const SingleMetricAnalysisView: React.FC<SingleMetricAnalysisViewProps> = ({ dataset, onInspectPayload }) => {
  const [subView, setSubView] = useState<'trend' | 'units' | 'operators'>('trend');
  const [trendMode, setTrendMode] = useState<'total' | 'avg' | 'growth'>('total');
  const [unitMode, setUnitMode] = useState<'total' | 'avg' | 'growth'>('total');
  const [operatorLens, setOperatorLens] = useState<'titles' | 'roles' | 'submitters'>('titles');
  const [operatorMode, setOperatorMode] = useState<'total' | 'avg' | 'growth'>('total');

  const activeOperatorRows = useMemo(() => {
    if (operatorLens === 'titles') return dataset.operatorTitleRows;
    if (operatorLens === 'roles') return dataset.roleTierRows;
    return dataset.submitterRows;
  }, [operatorLens, dataset]);

  const trendChartData = useMemo(() => dataset.monthlyTrend, [dataset.monthlyTrend]);

  const buildRecordsModal = (
    title: string,
    subtitle: string,
    currList: NormalizedMetricRecord[],
    prevList: NormalizedMetricRecord[],
    sheetName: string
  ) => {
    const prevByCode = new Map<string, number>();
    prevList.forEach((p) => {
      const code = p.personnelCode || p.fullName;
      prevByCode.set(code, (prevByCode.get(code) || 0) + p.amount);
    });
    const sumCurr = currList.reduce((s, r) => s + r.amount, 0);
    const sumPrev = prevList.reduce((s, r) => s + r.amount, 0);
    const avgCurr = currList.length > 0 ? Math.round(sumCurr / currList.length) : 0;

    onInspectPayload({
      title,
      subtitle,
      excelSheetName: sheetName,
      excelFileName: `${sheetName}.xlsx`,
      summaryStats: [
        { label: `مجموع ${dataset.title}`, value: formatRial(sumCurr), tone: 'indigo' },
        { label: `تعداد ${dataset.recordUnitLabel}`, value: `${toPersianDigits(currList.length)} نفر`, tone: 'neutral' },
        { label: 'میانگین سرانه', value: formatRial(avgCurr), tone: 'emerald' },
        {
          label: 'دوره قبل / اختلاف',
          value: dataset.hasPrev ? formatRial(sumCurr - sumPrev) : 'دوره پایه',
          tone: sumCurr - sumPrev >= 0 ? 'emerald' : 'rose',
        },
      ],
      columns: [
        { key: 'code', label: 'کد پرسنلی', isNumeric: true },
        { key: 'name', label: 'نام و نام خانوادگی', highlight: true },
        { key: 'dept', label: 'واحد سازمانی' },
        { key: 'pos', label: 'پست / رده' },
        { key: 'curr', label: `${dataset.title} دوره جاری`, isNumeric: true, highlight: true },
        { key: 'prev', label: `${dataset.title} دوره قبل`, isNumeric: true },
        { key: 'diff', label: 'تغییر ریالی', isNumeric: true },
      ],
      rows: [...currList]
        .sort((a, b) => b.amount - a.amount)
        .map((r) => {
          const prevAmt = prevByCode.get(r.personnelCode || r.fullName) || 0;
          const d = r.amount - prevAmt;
          return {
            code: r.personnelCode || '—',
            name: r.fullName || '—',
            dept: r.department,
            pos: `${r.position} (${r.roleTier})`,
            curr: formatRial(r.amount),
            prev: dataset.hasPrev ? formatRial(prevAmt) : '—',
            diff: dataset.hasPrev ? `${d > 0 ? '+' : ''}${formatRial(d)}` : '—',
          };
        }),
    });
  };

  const inspectTrendPeriod = (period: string) => {
    const periodItems = dataset.allFilteredItems.filter((item) => item.period === period);
    const label = getPeriodLabel(period);
    const idx = dataset.monthlyTrend.findIndex((t) => t.period === period);
    const prevPeriodKey = idx > 0 ? dataset.monthlyTrend[idx - 1].period : '';
    const prevPeriodItems = prevPeriodKey
      ? dataset.allFilteredItems.filter((item) => item.period === prevPeriodKey)
      : [];
    buildRecordsModal(
      `جزئیات ${dataset.title} — دوره ${label}`,
      `${toPersianDigits(periodItems.length)} رکورد ثبت‌شده در ماه انتخابی`,
      periodItems,
      prevPeriodItems,
      `${dataset.title}_${period}`
    );
  };

  const inspectUnit = (unitKey: string) => {
    const currU = dataset.currItems.filter((i) => i.department === unitKey);
    const prevU = dataset.prevItems.filter((i) => i.department === unitKey);
    buildRecordsModal(
      `جزئیات ${dataset.title} — واحد «${unitKey}»`,
      `دوره مبنا: ${dataset.activePeriod ? getPeriodLabel(dataset.activePeriod) : '—'}`,
      currU,
      prevU,
      `${dataset.title}_واحد`
    );
  };

  const inspectOperatorGroup = (groupKey: string) => {
    const matcher = (i: NormalizedMetricRecord) =>
      operatorLens === 'titles'
        ? i.roleTier === 'اپراتور' && i.position === groupKey
        : operatorLens === 'roles'
        ? i.roleTier === groupKey
        : i.submitter === groupKey;

    const currO = dataset.currItems.filter(matcher);
    const prevO = dataset.prevItems.filter(matcher);
    buildRecordsModal(
      `جزئیات ${dataset.title} — ${groupKey}`,
      `مقایسه پرسنل این رده/اپراتور با دوره قبل`,
      currO,
      prevO,
      `${dataset.title}_اپراتور`
    );
  };

  return (
    <div className="space-y-4 sm:space-y-5">
      {/* 4 Dedicated Single-Metric Clickable KPIs */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
        <button
          type="button"
          onClick={() =>
            buildRecordsModal(
              `تمام رکوردهای ${dataset.title}`,
              `دوره ${dataset.activePeriod ? getPeriodLabel(dataset.activePeriod) : '—'}`,
              dataset.currItems,
              dataset.prevItems,
              `کل_${dataset.title}`
            )
          }
          className="text-right bg-white p-4 sm:p-5 rounded-2xl border border-slate-200 space-y-2 interactive-drilldown cursor-pointer"
        >
          <div className="flex items-center justify-between text-slate-500 text-xs">
            <span>مجموع {dataset.title}</span>
            <span className="inline-flex items-center gap-1 text-[10px] font-bold text-indigo-600">
              <Eye className="w-3.5 h-3.5" />
              جزئیات
            </span>
          </div>
          <div className="text-lg sm:text-xl font-extrabold text-slate-900 tabular-nums persian-num">
            {formatRial(dataset.currTotal)}
          </div>
          <div className="flex items-center justify-between gap-2 text-[11px] text-slate-600 persian-num">
            <span>
              {toPersianDigits(dataset.count)} {dataset.recordUnitLabel}
            </span>
            <GrowthBadgeText pct={dataset.growthPct} hasPrev={dataset.hasPrev} />
          </div>
          <div className="text-[10.5px] text-slate-500 tabular-nums persian-num">
            {dataset.hasPrev
              ? `دوره قبل: ${formatRial(dataset.prevTotal)}`
              : dataset.extraNote || 'نخستین دوره ثبت‌شده'}
          </div>
        </button>

        <button
          type="button"
          onClick={() =>
            buildRecordsModal(
              `تحلیل سرانه نفرات — ${dataset.title}`,
              `مرتب‌شده از بیشترین مبلغ فردی در دوره ${dataset.activePeriod ? getPeriodLabel(dataset.activePeriod) : '—'}`,
              dataset.currItems,
              dataset.prevItems,
              `سرانه_${dataset.title}`
            )
          }
          className="text-right bg-white p-4 sm:p-5 rounded-2xl border border-slate-200 space-y-2 interactive-drilldown cursor-pointer"
        >
          <div className="flex items-center justify-between text-slate-500 text-xs">
            <span>میانگین سرانه {dataset.title}</span>
            <BarChart3 className="w-4 h-4 shrink-0" style={{ color: dataset.secondaryHex }} />
          </div>
          <div className="text-lg sm:text-xl font-extrabold text-slate-900 tabular-nums persian-num">
            {formatRial(dataset.currAvg)}
          </div>
          <div className="flex items-center justify-between gap-2 text-[11px] text-slate-600 persian-num">
            <span>میانگین هر نفر</span>
            <GrowthBadgeText pct={dataset.avgGrowthPct} hasPrev={dataset.hasPrev} />
          </div>
          <div className="text-[10.5px] text-slate-500 tabular-nums persian-num">
            {dataset.hasPrev
              ? `میانگین دوره قبل: ${formatRial(dataset.prevAvg)}`
              : 'مبنای محاسبه سرانه هر فرد'}
          </div>
        </button>

        <button
          type="button"
          onClick={() =>
            buildRecordsModal(
              `مقایسه افزایش و کاهش فردی ${dataset.title}`,
              `دوره جاری در برابر ${dataset.prevPeriod ? getPeriodLabel(dataset.prevPeriod) : 'دوره پایه'}`,
              dataset.currItems,
              dataset.prevItems,
              `تغییرات_${dataset.title}`
            )
          }
          className="text-right bg-white p-4 sm:p-5 rounded-2xl border border-slate-200 space-y-2 interactive-drilldown cursor-pointer"
        >
          <div className="flex items-center justify-between text-slate-500 text-xs">
            <span>میزان افزایش / کاهش ماهانه</span>
            {dataset.diff >= 0 ? (
              <TrendingUp className="w-4 h-4 text-emerald-600 shrink-0" />
            ) : (
              <TrendingDown className="w-4 h-4 text-rose-600 shrink-0" />
            )}
          </div>
          <div
            className={`text-lg sm:text-xl font-extrabold tabular-nums persian-num ${
              !dataset.hasPrev
                ? 'text-slate-800'
                : dataset.diff >= 0
                ? 'text-emerald-700'
                : 'text-rose-700'
            }`}
          >
            {dataset.hasPrev
              ? `${dataset.diff > 0 ? '+' : ''}${formatRial(dataset.diff)}`
              : '—'}
          </div>
          <div className="flex items-center justify-between gap-2 text-[11px] text-slate-600 persian-num">
            <span>
              تغییر درصدی:{' '}
              <b className="text-slate-900">{formatDeltaBadge(dataset.growthPct, dataset.hasPrev)}</b>
            </span>
          </div>
          <div className="text-[10.5px] text-slate-500 persian-num truncate">
            {dataset.activePeriod ? `دوره جاری: ${getPeriodLabel(dataset.activePeriod)}` : 'بدون دوره انتخابی'}
            {dataset.prevPeriod ? ` · قبل: ${getPeriodLabel(dataset.prevPeriod)}` : ''}
          </div>
        </button>

        <button
          type="button"
          disabled={!dataset.topUnit}
          onClick={() => dataset.topUnit && inspectUnit(dataset.topUnit.key)}
          className="text-right bg-white p-4 sm:p-5 rounded-2xl border border-slate-200 space-y-2 interactive-drilldown cursor-pointer disabled:opacity-60 disabled:cursor-default"
        >
          <div className="flex items-center justify-between text-slate-500 text-xs">
            <span>بیشترین واحد در {dataset.title}</span>
            <Building2 className="w-4 h-4 text-slate-600 shrink-0" />
          </div>
          <div className="text-base font-extrabold text-slate-900 truncate">
            {dataset.topUnit ? dataset.topUnit.key : '—'}
          </div>
          <div className="flex items-center justify-between gap-2 text-[11px] text-slate-600 persian-num">
            <span>
              سهم واحد:{' '}
              <b className="text-slate-900">
                {dataset.topUnit && dataset.currTotal > 0
                  ? formatPercent((dataset.topUnit.currTotal / dataset.currTotal) * 100)
                  : '۰٪'}
              </b>
            </span>
            {dataset.topUnit && (
              <GrowthBadgeText pct={dataset.topUnit.growthPct} hasPrev={dataset.hasPrev} />
            )}
          </div>
          <div className="text-[10.5px] text-slate-500 tabular-nums persian-num">
            {dataset.topUnit
              ? `میانگین واحد: ${formatRial(dataset.topUnit.currAvg)}`
              : 'داده‌ای ثبت نشده است'}
          </div>
        </button>
      </div>

      {/* Focused Sub-Navigation: eliminates multi-screen clutter by showing one crisp lens at a time */}
      <div className="bg-white px-3 py-2 rounded-2xl border border-slate-200 flex items-center gap-1.5 overflow-x-auto no-scrollbar no-print">
        <button
          type="button"
          onClick={() => setSubView('trend')}
          className={`flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-bold transition-colors whitespace-nowrap shrink-0 cursor-pointer min-h-[38px] ${
            subView === 'trend'
              ? 'bg-slate-900 text-white'
              : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
          }`}
        >
          <BarChart3 className="w-3.5 h-3.5" />
          <span>روند ماهانه و تغییرات ({toPersianDigits(dataset.monthlyTrend.length)})</span>
        </button>
        <button
          type="button"
          onClick={() => setSubView('units')}
          className={`flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-bold transition-colors whitespace-nowrap shrink-0 cursor-pointer min-h-[38px] ${
            subView === 'units'
              ? 'bg-slate-900 text-white'
              : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
          }`}
        >
          <Building2 className="w-3.5 h-3.5" />
          <span>تفکیک واحدهای سازمانی ({toPersianDigits(dataset.unitRows.length)})</span>
        </button>
        <button
          type="button"
          onClick={() => setSubView('operators')}
          className={`flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-bold transition-colors whitespace-nowrap shrink-0 cursor-pointer min-h-[38px] ${
            subView === 'operators'
              ? 'bg-slate-900 text-white'
              : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
          }`}
        >
          <UserCog className="w-3.5 h-3.5" />
          <span>اپراتورها و رده‌های سازمانی</span>
        </button>
      </div>

      {/* SUB-VIEW 1: Dedicated Monthly Trend */}
      {subView === 'trend' && (
        <div className="bg-white p-4 sm:p-5 rounded-2xl border border-slate-200 space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <h3 className="text-sm font-bold text-slate-900 flex items-center gap-2">
                <BarChart3 className="w-4 h-4 shrink-0" style={{ color: dataset.accentHex }} />
                نمودار روند ماهانه {dataset.title} (برای جزئیات روی هر دوره کلیک کنید)
              </h3>
              <p className="text-[11px] text-slate-500 mt-0.5">{dataset.subtitle}</p>
            </div>
            <div className="flex flex-wrap items-center gap-1 bg-slate-100 p-1 rounded-xl text-[11px] no-print shrink-0">
              <button
                type="button"
                onClick={() => setTrendMode('total')}
                className={`px-2.5 py-1.5 rounded-lg font-bold transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  trendMode === 'total' ? 'bg-white text-slate-900 shadow-2xs' : 'text-slate-600'
                }`}
              >
                مجموع ماهانه (م.ر)
              </button>
              <button
                type="button"
                onClick={() => setTrendMode('avg')}
                className={`px-2.5 py-1.5 rounded-lg font-bold transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  trendMode === 'avg' ? 'bg-white text-slate-900 shadow-2xs' : 'text-slate-600'
                }`}
              >
                میانگین سرانه (م.ر)
              </button>
              <button
                type="button"
                onClick={() => setTrendMode('growth')}
                className={`px-2.5 py-1.5 rounded-lg font-bold transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  trendMode === 'growth' ? 'bg-white text-slate-900 shadow-2xs' : 'text-slate-600'
                }`}
              >
                درصد تغییر (٪)
              </button>
            </div>
          </div>

          <div className="h-56 sm:h-64 lg:h-72 w-full min-w-0" dir="ltr">
            {trendChartData.length > 0 ? (
              <ResponsiveContainer width="100%" height="100%">
                <ComposedChart data={trendChartData} margin={{ top: 10, right: 16, left: 4, bottom: 16 }}>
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
                  <Tooltip
                    content={
                      <CustomPersianTooltip mode={trendMode === 'growth' ? 'percent' : 'million'} />
                    }
                  />
                  <Legend wrapperStyle={{ fontSize: '11px', fontFamily: 'Vazirmatn' }} />
                  {trendMode === 'total' && (
                    <>
                      <Bar
                        dataKey="totalM"
                        name={`مجموع ${dataset.title} (م.ر)`}
                        fill={dataset.accentHex}
                        radius={[6, 6, 0, 0]}
                        maxBarSize={42}
                        className="cursor-pointer"
                        onClick={(barData: any) => {
                          const p = barData?.payload?.period ?? barData?.period;
                          if (p) inspectTrendPeriod(p);
                        }}
                      />
                      <Line
                        type="monotone"
                        dataKey="avgM"
                        name={`میانگین سرانه ${dataset.title} (م.ر)`}
                        stroke="#d97706"
                        strokeWidth={2.5}
                        dot={{ r: 3.5 }}
                      />
                    </>
                  )}
                  {trendMode === 'avg' && (
                    <Bar
                      dataKey="avgM"
                      name={`میانگین سرانه ${dataset.title} (م.ر)`}
                      fill={dataset.secondaryHex}
                      radius={[6, 6, 0, 0]}
                      maxBarSize={44}
                      className="cursor-pointer"
                      onClick={(barData: any) => {
                        const p = barData?.payload?.period ?? barData?.period;
                        if (p) inspectTrendPeriod(p);
                      }}
                    />
                  )}
                  {trendMode === 'growth' && (
                    <Bar
                      dataKey="growthPct"
                      name={`درصد تغییر ماهانه ${dataset.title} (٪)`}
                      radius={[6, 6, 0, 0]}
                      maxBarSize={42}
                      className="cursor-pointer"
                      onClick={(barData: any) => {
                        const p = barData?.payload?.period ?? barData?.period;
                        if (p) inspectTrendPeriod(p);
                      }}
                    >
                      {trendChartData.map((entry, idx) => (
                        <Cell key={idx} fill={entry.growthPct >= 0 ? '#059669' : '#be123c'} />
                      ))}
                    </Bar>
                  )}
                </ComposedChart>
              </ResponsiveContainer>
            ) : (
              <div className="h-full flex items-center justify-center text-xs text-slate-400">
                هنوز داده‌ای در بخش «{dataset.title}» برای رسم نمودار روند ماهانه ثبت نشده است.
              </div>
            )}
          </div>

          {dataset.monthlyTrend.length > 0 && (
            <div className="overflow-x-auto border border-slate-200 rounded-xl">
              <table className="w-full text-right text-xs min-w-[740px]">
                <thead>
                  <tr className="bg-slate-50 border-b border-slate-200 text-slate-700 font-bold">
                    <th className="py-2.5 px-3 text-center w-12">ردیف</th>
                    <th className="py-2.5 px-3">دوره ماهانه</th>
                    <th className="py-2.5 px-3 text-center">تعداد {dataset.recordUnitLabel}</th>
                    <th className="py-2.5 px-3">مجموع {dataset.title} (ریال)</th>
                    <th className="py-2.5 px-3">میانگین سرانه هر نفر (ریال)</th>
                    <th className="py-2.5 px-3">تغییر ریالی نسبت به ماه قبل</th>
                    <th className="py-2.5 px-3 text-center">درصد افزایش / کاهش</th>
                    <th className="py-2.5 px-3 text-center w-16">جزئیات</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {dataset.monthlyTrend.map((row, idx) => (
                    <tr
                      key={row.period}
                      onClick={() => inspectTrendPeriod(row.period)}
                      className="hover:bg-indigo-50/40 cursor-pointer transition-colors"
                    >
                      <td className="py-2.5 px-3 text-center text-slate-500 tabular-nums persian-num">
                        {toPersianDigits(idx + 1)}
                      </td>
                      <td className="py-2.5 px-3 font-bold text-slate-900 whitespace-nowrap persian-num">
                        {row.periodLabel}
                      </td>
                      <td className="py-2.5 px-3 text-center tabular-nums persian-num">
                        {toPersianDigits(row.count)}
                      </td>
                      <td className="py-2.5 px-3 font-bold text-slate-900 tabular-nums persian-num">
                        {formatRial(row.total)}
                      </td>
                      <td className="py-2.5 px-3 text-slate-700 tabular-nums persian-num">
                        {formatRial(row.avg)}
                      </td>
                      <td
                        className={`py-2.5 px-3 font-semibold tabular-nums persian-num ${
                          idx === 0 ? 'text-slate-400' : row.diff >= 0 ? 'text-emerald-700' : 'text-rose-700'
                        }`}
                      >
                        {idx === 0 ? '—' : `${row.diff > 0 ? '+' : ''}${formatRial(row.diff)}`}
                      </td>
                      <td className="py-2.5 px-3 text-center">
                        <GrowthBadgeText pct={row.growthPct} hasPrev={idx > 0} />
                      </td>
                      <td className="py-2.5 px-3 text-center text-indigo-600">
                        <ChevronLeft className="w-4 h-4 inline" />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {/* SUB-VIEW 2: Unit-by-Unit Dedicated Breakdown */}
      {subView === 'units' && (
        <div className="bg-white p-4 sm:p-5 rounded-2xl border border-slate-200 space-y-4">
          <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
            <div>
              <h3 className="text-sm font-bold text-slate-900 flex items-center gap-2">
                <Building2 className="w-4 h-4 shrink-0" style={{ color: dataset.accentHex }} />
                آنالیز «{dataset.title}» بر اساس واحد سازمانی (کلیک برای مشاهده افراد)
              </h3>
              <p className="text-[11px] text-slate-500 mt-0.5 persian-num">
                مقایسه مجموع، میانگین سرانه و درصد کاهش/افزایش {dataset.title} در {toPersianDigits(dataset.unitRows.length)} واحد
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-1 bg-slate-100 p-1 rounded-xl text-[11px] no-print shrink-0">
              <button
                type="button"
                onClick={() => setUnitMode('total')}
                className={`px-2.5 py-1.5 rounded-lg font-bold transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  unitMode === 'total' ? 'bg-white text-slate-900 shadow-2xs' : 'text-slate-600'
                }`}
              >
                مجموع واحد (م.ر)
              </button>
              <button
                type="button"
                onClick={() => setUnitMode('avg')}
                className={`px-2.5 py-1.5 rounded-lg font-bold transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  unitMode === 'avg' ? 'bg-white text-slate-900 shadow-2xs' : 'text-slate-600'
                }`}
              >
                میانگین سرانه واحد (م.ر)
              </button>
              <button
                type="button"
                onClick={() => setUnitMode('growth')}
                className={`px-2.5 py-1.5 rounded-lg font-bold transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  unitMode === 'growth' ? 'bg-white text-slate-900 shadow-2xs' : 'text-slate-600'
                }`}
              >
                درصد تغییر (٪)
              </button>
            </div>
          </div>

          <div className="h-56 sm:h-64 lg:h-72 w-full min-w-0" dir="ltr">
            {dataset.unitRows.length > 0 ? (
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={dataset.unitRows.slice(0, 12)} margin={{ top: 10, right: 16, left: 4, bottom: 24 }}>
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
                      <CustomPersianTooltip mode={unitMode === 'growth' ? 'percent' : 'million'} />
                    }
                  />
                  <Bar
                    dataKey={unitMode === 'total' ? 'currTotalM' : unitMode === 'avg' ? 'currAvgM' : 'growthPct'}
                    name={
                      unitMode === 'total'
                        ? `مجموع ${dataset.title} (م.ر)`
                        : unitMode === 'avg'
                        ? `میانگین سرانه ${dataset.title} (م.ر)`
                        : `درصد تغییر ${dataset.title} (٪)`
                    }
                    radius={[6, 6, 0, 0]}
                    maxBarSize={42}
                    className="cursor-pointer"
                    onClick={(barData: any) => {
                      const k = barData?.payload?.key ?? barData?.key;
                      if (k) inspectUnit(k);
                    }}
                  >
                    {dataset.unitRows.slice(0, 12).map((entry, idx) => (
                      <Cell
                        key={idx}
                        fill={
                          unitMode === 'growth'
                            ? entry.growthPct >= 0
                              ? '#059669'
                              : '#be123c'
                            : unitMode === 'avg'
                            ? dataset.secondaryHex
                            : dataset.accentHex
                        }
                      />
                    ))}
                  </Bar>
                </BarChart>
              </ResponsiveContainer>
            ) : (
              <div className="h-full flex items-center justify-center text-xs text-slate-400">
                داده‌ای برای تفکیک واحدهای سازمانی در بخش «{dataset.title}» ثبت نشده است.
              </div>
            )}
          </div>

          {dataset.unitRows.length > 0 && (
            <div className="overflow-x-auto border border-slate-200 rounded-xl">
              <table className="w-full text-right text-xs min-w-[780px]">
                <thead>
                  <tr className="bg-slate-50 border-b border-slate-200 text-slate-700 font-bold">
                    <th className="py-2.5 px-3 text-center w-12">ردیف</th>
                    <th className="py-2.5 px-3">واحد سازمانی</th>
                    <th className="py-2.5 px-3 text-center">تعداد {dataset.recordUnitLabel}</th>
                    <th className="py-2.5 px-3">جمع {dataset.title} (دوره جاری)</th>
                    <th className="py-2.5 px-3">میانگین سرانه واحد</th>
                    <th className="py-2.5 px-3">جمع دوره قبل</th>
                    <th className="py-2.5 px-3">اختلاف ریالی</th>
                    <th className="py-2.5 px-3 text-center">افزایش / کاهش</th>
                    <th className="py-2.5 px-3 text-center w-16">جزئیات</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {dataset.unitRows.map((u, idx) => (
                    <tr
                      key={u.key}
                      onClick={() => inspectUnit(u.key)}
                      className="hover:bg-indigo-50/40 cursor-pointer transition-colors"
                    >
                      <td className="py-2.5 px-3 text-center text-slate-500 tabular-nums persian-num">
                        {toPersianDigits(idx + 1)}
                      </td>
                      <td className="py-2.5 px-3 font-bold text-slate-900 whitespace-nowrap">{u.key}</td>
                      <td className="py-2.5 px-3 text-center tabular-nums persian-num">
                        {toPersianDigits(u.count)}
                      </td>
                      <td className="py-2.5 px-3 font-bold text-slate-900 tabular-nums persian-num">
                        {formatRial(u.currTotal)}
                      </td>
                      <td className="py-2.5 px-3 text-slate-700 tabular-nums persian-num">
                        {formatRial(u.currAvg)}
                      </td>
                      <td className="py-2.5 px-3 text-slate-600 tabular-nums persian-num">
                        {dataset.hasPrev ? formatRial(u.prevTotal) : '—'}
                      </td>
                      <td
                        className={`py-2.5 px-3 font-semibold tabular-nums persian-num ${
                          !dataset.hasPrev
                            ? 'text-slate-400'
                            : u.diff >= 0
                            ? 'text-emerald-700'
                            : 'text-rose-700'
                        }`}
                      >
                        {dataset.hasPrev ? `${u.diff > 0 ? '+' : ''}${formatRial(u.diff)}` : '—'}
                      </td>
                      <td className="py-2.5 px-3 text-center">
                        <GrowthBadgeText pct={u.growthPct} hasPrev={dataset.hasPrev} />
                      </td>
                      <td className="py-2.5 px-3 text-center text-indigo-600">
                        <ChevronLeft className="w-4 h-4 inline" />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {/* SUB-VIEW 3: Operator-Level Dedicated Breakdown */}
      {subView === 'operators' && (
        <div className="bg-white p-4 sm:p-5 rounded-2xl border border-slate-200 space-y-4">
          <div className="flex flex-col xl:flex-row xl:items-center justify-between gap-3">
            <div>
              <h3 className="text-sm font-bold text-slate-900 flex items-center gap-2">
                <UserCog className="w-4 h-4 shrink-0" style={{ color: dataset.accentHex }} />
                آنالیز «{dataset.title}» بر اساس اپراتور (کلیک برای جزئیات نفرات)
              </h3>
              <p className="text-[11px] text-slate-500 mt-0.5">
                بررسی تخصصی عناوین اپراتوری، رده‌های شغلی و اپراتورهای ثبت/تأییدکننده سامانه فقط برای شاخص {dataset.title}
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2 no-print">
              <div className="flex items-center gap-1 bg-slate-100 p-1 rounded-xl text-[11px] overflow-x-auto max-w-full">
                <button
                  type="button"
                  onClick={() => setOperatorLens('titles')}
                  className={`px-2.5 py-1.5 rounded-lg font-bold transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                    operatorLens === 'titles' ? 'bg-white text-slate-900 shadow-2xs' : 'text-slate-600'
                  }`}
                >
                  عناوین اپراتوری ({toPersianDigits(dataset.operatorTitleRows.length)})
                </button>
                <button
                  type="button"
                  onClick={() => setOperatorLens('roles')}
                  className={`px-2.5 py-1.5 rounded-lg font-bold transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                    operatorLens === 'roles' ? 'bg-white text-slate-900 shadow-2xs' : 'text-slate-600'
                  }`}
                >
                  رده‌های سازمانی
                </button>
                <button
                  type="button"
                  onClick={() => setOperatorLens('submitters')}
                  className={`px-2.5 py-1.5 rounded-lg font-bold transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                    operatorLens === 'submitters' ? 'bg-white text-slate-900 shadow-2xs' : 'text-slate-600'
                  }`}
                >
                  اپراتور ثبت‌کننده ({toPersianDigits(dataset.submitterRows.length)})
                </button>
              </div>

              <div className="flex items-center gap-1 bg-slate-100 p-1 rounded-xl text-[11px]">
                <button
                  type="button"
                  onClick={() => setOperatorMode('total')}
                  className={`px-2 py-1.5 rounded-lg font-bold transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                    operatorMode === 'total' ? 'bg-white text-slate-900 shadow-2xs' : 'text-slate-600'
                  }`}
                >
                  جمع
                </button>
                <button
                  type="button"
                  onClick={() => setOperatorMode('avg')}
                  className={`px-2 py-1.5 rounded-lg font-bold transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                    operatorMode === 'avg' ? 'bg-white text-slate-900 shadow-2xs' : 'text-slate-600'
                  }`}
                >
                  میانگین
                </button>
                <button
                  type="button"
                  onClick={() => setOperatorMode('growth')}
                  className={`px-2 py-1.5 rounded-lg font-bold transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                    operatorMode === 'growth' ? 'bg-white text-slate-900 shadow-2xs' : 'text-slate-600'
                  }`}
                >
                  رشد/کاهش ٪
                </button>
              </div>
            </div>
          </div>

          <div className="h-56 sm:h-64 lg:h-72 w-full min-w-0" dir="ltr">
            {activeOperatorRows.length > 0 ? (
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={activeOperatorRows.slice(0, 12)} margin={{ top: 10, right: 16, left: 4, bottom: 24 }}>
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
                      <CustomPersianTooltip mode={operatorMode === 'growth' ? 'percent' : 'million'} />
                    }
                  />
                  <Bar
                    dataKey={
                      operatorMode === 'total' ? 'currTotalM' : operatorMode === 'avg' ? 'currAvgM' : 'growthPct'
                    }
                    name={
                      operatorMode === 'total'
                        ? `مجموع ${dataset.title} (م.ر)`
                        : operatorMode === 'avg'
                        ? `میانگین سرانه ${dataset.title} (م.ر)`
                        : `درصد تغییر ${dataset.title} (٪)`
                    }
                    radius={[6, 6, 0, 0]}
                    maxBarSize={42}
                    className="cursor-pointer"
                    onClick={(barData: any) => {
                      const k = barData?.payload?.key ?? barData?.key;
                      if (k) inspectOperatorGroup(k);
                    }}
                  >
                    {activeOperatorRows.slice(0, 12).map((entry, idx) => (
                      <Cell
                        key={idx}
                        fill={
                          operatorMode === 'growth'
                            ? entry.growthPct >= 0
                              ? '#059669'
                              : '#be123c'
                            : operatorMode === 'avg'
                            ? dataset.secondaryHex
                            : dataset.accentHex
                        }
                      />
                    ))}
                  </Bar>
                </BarChart>
              </ResponsiveContainer>
            ) : (
              <div className="h-full flex items-center justify-center text-xs text-slate-400">
                {operatorLens === 'titles'
                  ? 'در دوره فعلی پستی با عنوان شغلی «اپراتور» یافت نشد؛ تب «رده‌های سازمانی» یا «اپراتور ثبت‌کننده» را بررسی کنید.'
                  : 'داده‌ای در این دسته‌بندی یافت نشد.'}
              </div>
            )}
          </div>

          {activeOperatorRows.length > 0 && (
            <div className="overflow-x-auto border border-slate-200 rounded-xl">
              <table className="w-full text-right text-xs min-w-[780px]">
                <thead>
                  <tr className="bg-slate-50 border-b border-slate-200 text-slate-700 font-bold">
                    <th className="py-2.5 px-3 text-center w-12">ردیف</th>
                    <th className="py-2.5 px-3">
                      {operatorLens === 'titles'
                        ? 'عنوان شغل / پست اپراتوری'
                        : operatorLens === 'roles'
                        ? 'رده سازمانی'
                        : 'اپراتور ثبت / تأییدکننده'}
                    </th>
                    <th className="py-2.5 px-3 text-center">تعداد {dataset.recordUnitLabel}</th>
                    <th className="py-2.5 px-3">جمع {dataset.title} (جاری)</th>
                    <th className="py-2.5 px-3">میانگین سرانه</th>
                    <th className="py-2.5 px-3">جمع دوره قبل</th>
                    <th className="py-2.5 px-3">اختلاف ریالی</th>
                    <th className="py-2.5 px-3 text-center">افزایش / کاهش</th>
                    <th className="py-2.5 px-3 text-center w-16">جزئیات</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {activeOperatorRows.map((row, idx) => (
                    <tr
                      key={row.key}
                      onClick={() => inspectOperatorGroup(row.key)}
                      className="hover:bg-indigo-50/40 cursor-pointer transition-colors"
                    >
                      <td className="py-2.5 px-3 text-center text-slate-500 tabular-nums persian-num">
                        {toPersianDigits(idx + 1)}
                      </td>
                      <td className="py-2.5 px-3 font-bold text-slate-900 whitespace-nowrap">{row.key}</td>
                      <td className="py-2.5 px-3 text-center tabular-nums persian-num">
                        {toPersianDigits(row.count)}
                      </td>
                      <td className="py-2.5 px-3 font-bold text-slate-900 tabular-nums persian-num">
                        {formatRial(row.currTotal)}
                      </td>
                      <td className="py-2.5 px-3 text-slate-700 tabular-nums persian-num">
                        {formatRial(row.currAvg)}
                      </td>
                      <td className="py-2.5 px-3 text-slate-600 tabular-nums persian-num">
                        {dataset.hasPrev ? formatRial(row.prevTotal) : '—'}
                      </td>
                      <td
                        className={`py-2.5 px-3 font-semibold tabular-nums persian-num ${
                          !dataset.hasPrev
                            ? 'text-slate-400'
                            : row.diff >= 0
                            ? 'text-emerald-700'
                            : 'text-rose-700'
                        }`}
                      >
                        {dataset.hasPrev ? `${row.diff > 0 ? '+' : ''}${formatRial(row.diff)}` : '—'}
                      </td>
                      <td className="py-2.5 px-3 text-center">
                        <GrowthBadgeText pct={row.growthPct} hasPrev={dataset.hasPrev} />
                      </td>
                      <td className="py-2.5 px-3 text-center text-indigo-600">
                        <ChevronLeft className="w-4 h-4 inline" />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}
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

  // 4 strictly separated modules — zero mixing between Benefits, Karaneh, and Net Pay
  const [sectionView, setSectionView] = useState<SectionTab>('benefits');
  const [workforceSubTab, setWorkforceSubTab] = useState<'jobgroups' | 'commitments'>('jobgroups');
  const [mobileFiltersOpen, setMobileFiltersOpen] = useState(false);
  const [drilldownPayload, setDrilldownPayload] = useState<DrilldownPayload | null>(null);
  const [deptFilter, setDeptFilter] = useState<string>('all');
  const [employmentFilter, setEmploymentFilter] = useState<string>('all');
  const [statusFilter, setStatusFilter] = useState<string>('all');
  const [includeArchivedCommitments, setIncludeArchivedCommitments] = useState<boolean>(true);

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
    if (
      payrollPeriodsDesc.length > 0 &&
      (!selectedPayrollPeriod || !payrollPeriodsDesc.includes(selectedPayrollPeriod))
    ) {
      setSelectedPayrollPeriod(payrollPeriodsDesc[0]);
    }
  }, [payrollPeriodsDesc, selectedPayrollPeriod]);

  useEffect(() => {
    if (
      karanehPeriodsDesc.length > 0 &&
      (!selectedKaranehPeriod || !karanehPeriodsDesc.includes(selectedKaranehPeriod))
    ) {
      setSelectedKaranehPeriod(karanehPeriodsDesc[0]);
    }
  }, [karanehPeriodsDesc, selectedKaranehPeriod]);

  const [jobGroupMetric, setJobGroupMetric] = useState<'count' | 'salary'>('count');
  const [commitmentMetric, setCommitmentMetric] = useState<'count' | 'amount'>('count');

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

  // Build 100% SEPARATE Payroll-based helper
  const buildPayrollMetricDataset = (
    domain: 'benefits' | 'net',
    title: string,
    subtitle: string,
    accentHex: string,
    secondaryHex: string,
    getAmount: (r: PayrollRecord) => number
  ): SingleMetricDataset => {
    const currTotal = currPayrollRecords.reduce((s, r) => s + Number(getAmount(r) || 0), 0);
    const prevTotal = prevPayrollRecords.reduce((s, r) => s + Number(getAmount(r) || 0), 0);
    const currAvg = currPayrollRecords.length > 0 ? Math.round(currTotal / currPayrollRecords.length) : 0;
    const prevAvg = prevPayrollRecords.length > 0 ? Math.round(prevTotal / prevPayrollRecords.length) : 0;
    const hasPrev = Boolean(prevPayrollPeriod);

    const unitRows = buildSingleMetricGroupRows(
      currPayrollRecords,
      prevPayrollRecords,
      (r) => {
        const matchedP = personnelLookup.byCode.get(String(r.personnelCode || '').trim());
        return (r.department || matchedP?.department || r.workLocation || 'سایر واحدها').trim();
      },
      getAmount
    );

    const roleTierRows = buildSingleMetricGroupRows(
      currPayrollRecords,
      prevPayrollRecords,
      (r) => classifyPayrollRoleTier(r.position, r.jobTitle),
      getAmount,
      ROLE_TIER_ORDER
    );

    const opCurr = currPayrollRecords.filter(
      (r) => classifyPayrollRoleTier(r.position, r.jobTitle) === 'اپراتور'
    );
    const opPrev = prevPayrollRecords.filter(
      (r) => classifyPayrollRoleTier(r.position, r.jobTitle) === 'اپراتور'
    );
    const operatorTitleRows = buildSingleMetricGroupRows(
      opCurr,
      opPrev,
      (r) => (r.position || r.jobTitle || 'اپراتور عمومی').trim(),
      getAmount
    );

    const submitterRows = buildSingleMetricGroupRows(
      currPayrollRecords,
      prevPayrollRecords,
      (r) => (r.updatedByName || r.updatedByUsername || 'ثبت اکسل / سامانه').trim(),
      getAmount
    );

    const normalizePayrollRecord = (r: PayrollRecord): NormalizedMetricRecord => {
      const matchedP = personnelLookup.byCode.get(String(r.personnelCode || '').trim());
      return {
        personnelCode: r.personnelCode || '',
        fullName: r.fullName || matchedP?.fullName || '—',
        department: (r.department || matchedP?.department || r.workLocation || 'سایر واحدها').trim(),
        position: (r.position || r.jobTitle || 'سایر').trim(),
        roleTier: classifyPayrollRoleTier(r.position, r.jobTitle),
        submitter: (r.updatedByName || r.updatedByUsername || 'ثبت اکسل / سامانه').trim(),
        period: r.period || '',
        amount: Number(getAmount(r) || 0),
      };
    };

    const monthlyTrend = buildSingleMetricTrend(filteredPayrollAll, (r) => r.period, getAmount);

    return {
      domain,
      title,
      subtitle,
      recordUnitLabel: 'فیش حقوق',
      accentHex,
      secondaryHex,
      activePeriod: activePayrollPeriod,
      prevPeriod: prevPayrollPeriod,
      hasPrev,
      count: currPayrollRecords.length,
      prevCount: prevPayrollRecords.length,
      currTotal,
      prevTotal,
      diff: currTotal - prevTotal,
      growthPct: calcGrowthPct(currTotal, prevTotal),
      currAvg,
      prevAvg,
      avgGrowthPct: calcGrowthPct(currAvg, prevAvg),
      extraNote:
        payrollPeriodsDesc.length === 0
          ? 'برای مشاهده این تحلیل، جدول حقوق را بارگذاری کنید یا ثبت نمایید'
          : 'نخستین دوره حقوقی ثبت‌شده',
      topUnit: unitRows[0] || null,
      monthlyTrend,
      unitRows,
      operatorTitleRows,
      roleTierRows,
      submitterRows,
      currItems: currPayrollRecords.map(normalizePayrollRecord),
      prevItems: prevPayrollRecords.map(normalizePayrollRecord),
      allFilteredItems: filteredPayrollAll.map(normalizePayrollRecord),
    };
  };

  // DATASET 1: ONLY Total Benefits (جمع مزایا)
  const benefitsDataset = useMemo(
    () =>
      buildPayrollMetricDataset(
        'benefits',
        'جمع مزایا',
        'رصد اختصاصی مجموع و میانگین مزایای پرداختی پرسنل در دوره‌های مختلف بر حسب میلیون ریال',
        '#059669',
        '#0d9488',
        (r) => Number(r.totalBenefits || 0)
      ),
    [currPayrollRecords, prevPayrollRecords, filteredPayrollAll, activePayrollPeriod, prevPayrollPeriod, personnelLookup, payrollPeriodsDesc.length]
  );

  // DATASET 2: ONLY Karaneh (کارانه)
  const karanehDataset: SingleMetricDataset = useMemo(() => {
    const getKarAmount = (k: KaranehRecord) => Number(k.finalKaraneh || 0);
    const getKarDept = (k: KaranehRecord) => {
      const matchedP =
        personnelLookup.byId.get(k.personnelId) ||
        personnelLookup.byCode.get(String(k.personnelCode || '').trim());
      return (k.department || matchedP?.department || 'سایر واحدها').trim();
    };
    const getKarRoleTier = (k: KaranehRecord) => {
      const matchedP =
        personnelLookup.byId.get(k.personnelId) ||
        personnelLookup.byCode.get(String(k.personnelCode || '').trim());
      return classifyPayrollRoleTier(k.position || matchedP?.position, matchedP?.jobTitle);
    };
    const getKarOpTitle = (k: KaranehRecord) => {
      const matchedP =
        personnelLookup.byId.get(k.personnelId) ||
        personnelLookup.byCode.get(String(k.personnelCode || '').trim());
      return (k.position || matchedP?.position || matchedP?.jobTitle || 'اپراتور عمومی').trim();
    };

    const currTotal = currKaranehRecords.reduce((s, k) => s + getKarAmount(k), 0);
    const prevTotal = prevKaranehRecords.reduce((s, k) => s + getKarAmount(k), 0);
    const currAvg = currKaranehRecords.length > 0 ? Math.round(currTotal / currKaranehRecords.length) : 0;
    const prevAvg = prevKaranehRecords.length > 0 ? Math.round(prevTotal / prevKaranehRecords.length) : 0;
    const submittedCount = currKaranehRecords.filter((k) => k.status === 'submitted').length;
    const hasPrev = Boolean(prevKaranehPeriod);

    const unitRows = buildSingleMetricGroupRows(
      currKaranehRecords,
      prevKaranehRecords,
      getKarDept,
      getKarAmount
    );

    const roleTierRows = buildSingleMetricGroupRows(
      currKaranehRecords,
      prevKaranehRecords,
      getKarRoleTier,
      getKarAmount,
      ROLE_TIER_ORDER
    );

    const opCurr = currKaranehRecords.filter((k) => getKarRoleTier(k) === 'اپراتور');
    const opPrev = prevKaranehRecords.filter((k) => getKarRoleTier(k) === 'اپراتور');
    const operatorTitleRows = buildSingleMetricGroupRows(opCurr, opPrev, getKarOpTitle, getKarAmount);

    const submitterRows = buildSingleMetricGroupRows(
      currKaranehRecords,
      prevKaranehRecords,
      (k) =>
        (k.submittedByName || k.updatedByName || k.createdByName || k.updatedByUsername || 'ثبت کارانه واحد').trim(),
      getKarAmount
    );

    const normalizeKaranehRecord = (k: KaranehRecord): NormalizedMetricRecord => {
      const matchedP =
        personnelLookup.byId.get(k.personnelId) ||
        personnelLookup.byCode.get(String(k.personnelCode || '').trim());
      return {
        personnelCode: k.personnelCode || matchedP?.personnelCode || '',
        fullName: k.fullName || matchedP?.fullName || '—',
        department: getKarDept(k),
        position: getKarOpTitle(k),
        roleTier: getKarRoleTier(k),
        submitter: (k.submittedByName || k.updatedByName || k.createdByName || k.updatedByUsername || 'ثبت کارانه واحد').trim(),
        period: k.period || '',
        amount: getKarAmount(k),
      };
    };

    const monthlyTrend = buildSingleMetricTrend(filteredKaranehAll, (k) => k.period, getKarAmount);

    return {
      domain: 'karaneh',
      title: 'کارانه',
      subtitle: 'رصد اختصاصی مجموع و میانگین کارانه پرسنل و اپراتورها در دوره‌های مختلف بر حسب میلیون ریال',
      recordUnitLabel: 'نفر مشمول',
      accentHex: '#0284c7',
      secondaryHex: '#0d9488',
      activePeriod: activeKaranehPeriod,
      prevPeriod: prevKaranehPeriod,
      hasPrev,
      count: currKaranehRecords.length,
      prevCount: prevKaranehRecords.length,
      currTotal,
      prevTotal,
      diff: currTotal - prevTotal,
      growthPct: calcGrowthPct(currTotal, prevTotal),
      currAvg,
      prevAvg,
      avgGrowthPct: calcGrowthPct(currAvg, prevAvg),
      extraNote: `${toPersianDigits(submittedCount)} ردیف ارسال نهایی شده`,
      topUnit: unitRows[0] || null,
      monthlyTrend,
      unitRows,
      operatorTitleRows,
      roleTierRows,
      submitterRows,
      currItems: currKaranehRecords.map(normalizeKaranehRecord),
      prevItems: prevKaranehRecords.map(normalizeKaranehRecord),
      allFilteredItems: filteredKaranehAll.map(normalizeKaranehRecord),
    };
  }, [currKaranehRecords, prevKaranehRecords, filteredKaranehAll, activeKaranehPeriod, prevKaranehPeriod, personnelLookup]);

  // DATASET 3: ONLY Net Pay (خالص پرداختی)
  const netPayDataset = useMemo(
    () =>
      buildPayrollMetricDataset(
        'net',
        'خالص پرداختی',
        'رصد اختصاصی مجموع و میانگین خالص پرداختی حقوق پرسنل در دوره‌های مختلف بر حسب میلیون ریال',
        '#4338ca',
        '#6d28d9',
        (r) => Number(r.netPayable || 0)
      ),
    [currPayrollRecords, prevPayrollRecords, filteredPayrollAll, activePayrollPeriod, prevPayrollPeriod, personnelLookup, payrollPeriodsDesc.length]
  );

  // Workforce, Job Groups & Commitments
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

  const activePeriodSummary =
    sectionView === 'karaneh'
      ? `دوره کارانه: ${activeKaranehPeriod ? getPeriodLabel(activeKaranehPeriod) : '—'}`
      : sectionView === 'benefits' || sectionView === 'net'
      ? `دوره حقوق: ${activePayrollPeriod ? getPeriodLabel(activePayrollPeriod) : '—'}`
      : `پرسنل: ${toPersianDigits(filteredPersonnel.length)} نفر`;

  const filterSummaryText = [
    deptFilter === 'all' ? 'همه واحدها' : `واحد: ${deptFilter}`,
    employmentFilter === 'all' ? 'همه نوع استخدام' : `استخدام: ${employmentFilter}`,
    statusFilter === 'all' ? 'همه وضعیت‌ها' : `وضعیت: ${statusFilter}`,
    activePeriodSummary,
  ].join(' · ');

  const handleResetFilters = () => {
    setDeptFilter('all');
    setEmploymentFilter('all');
    setStatusFilter('all');
    setIncludeArchivedCommitments(true);
    if (payrollPeriodsDesc[0]) setSelectedPayrollPeriod(payrollPeriodsDesc[0]);
    if (karanehPeriodsDesc[0]) setSelectedKaranehPeriod(karanehPeriodsDesc[0]);
  };

  const toExcelBlock = (ds: SingleMetricDataset) => ({
    periodLabel: ds.activePeriod ? getPeriodLabel(ds.activePeriod) : '—',
    prevPeriodLabel: ds.prevPeriod ? getPeriodLabel(ds.prevPeriod) : '—',
    count: ds.count,
    currentTotal: ds.currTotal,
    prevTotal: ds.prevTotal,
    diffAmount: ds.diff,
    growthPercent: ds.growthPct,
    currentAvg: ds.currAvg,
    prevAvg: ds.prevAvg,
    unitRows: ds.unitRows.map((u) => ({
      name: u.key,
      count: u.count,
      currTotal: u.currTotal,
      prevTotal: u.prevTotal,
      diff: u.diff,
      growthPct: u.growthPct,
      currAvg: u.currAvg,
    })),
    operatorTitleRows: ds.operatorTitleRows.map((o) => ({
      name: o.key,
      count: o.count,
      currTotal: o.currTotal,
      prevTotal: o.prevTotal,
      growthPct: o.growthPct,
      currAvg: o.currAvg,
    })),
    roleTierRows: ds.roleTierRows.map((r) => ({
      name: r.key,
      count: r.count,
      currTotal: r.currTotal,
      prevTotal: r.prevTotal,
      growthPct: r.growthPct,
      currAvg: r.currAvg,
    })),
    submitterRows: ds.submitterRows.map((s) => ({
      name: s.key,
      count: s.count,
      currTotal: s.currTotal,
      prevTotal: s.prevTotal,
      growthPct: s.growthPct,
      currAvg: s.currAvg,
    })),
    monthlyTrendRows: ds.monthlyTrend.map((t) => ({
      periodLabel: t.periodLabel,
      count: t.count,
      total: t.total,
      avg: t.avg,
      diff: t.diff,
      growthPct: t.growthPct,
    })),
  });

  const handleExportExcel = () => {
    void import('../utils/excel').then(({ exportSmartPersonnelReportToExcel }) => {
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
      benefitsAnalytics: toExcelBlock(benefitsDataset),
      karanehAnalytics: toExcelBlock(karanehDataset),
      netPayAnalytics: toExcelBlock(netPayDataset),
      });
    });
  };

  const buildPrintableHtml = () => {
    const activeDs: SingleMetricDataset | null =
      sectionView === 'benefits'
        ? benefitsDataset
        : sectionView === 'karaneh'
        ? karanehDataset
        : sectionView === 'net'
        ? netPayDataset
        : null;

    let reportTitle = 'گزارش هوشمند پرسنل، گروه‌های شغلی و تعهدات';
    let bodyContentHtml = '';

    if (activeDs) {
      reportTitle = `گزارش اختصاصی آنالیز ${activeDs.title} (تفکیک واحد، اپراتور و روند ماهانه)`;
      const unitHtml = activeDs.unitRows
        .map(
          (u, idx) => `
          <tr>
            <td>${toPersianDigits(idx + 1)}</td>
            <td><b>${u.key}</b></td>
            <td>${toPersianDigits(u.count)}</td>
            <td>${formatRial(u.currTotal)}</td>
            <td>${formatRial(u.currAvg)}</td>
            <td>${activeDs.hasPrev ? formatRial(u.prevTotal) : '—'}</td>
            <td>${activeDs.hasPrev ? `${u.diff > 0 ? '+' : ''}${formatRial(u.diff)}` : '—'}</td>
            <td>${formatDeltaBadge(u.growthPct, activeDs.hasPrev)}</td>
          </tr>`
        )
        .join('');

      const opHtml = activeDs.operatorTitleRows
        .map(
          (o, idx) => `
          <tr>
            <td>${toPersianDigits(idx + 1)}</td>
            <td><b>${o.key}</b></td>
            <td>${toPersianDigits(o.count)}</td>
            <td>${formatRial(o.currTotal)}</td>
            <td>${formatRial(o.currAvg)}</td>
            <td>${activeDs.hasPrev ? formatRial(o.prevTotal) : '—'}</td>
            <td>${formatDeltaBadge(o.growthPct, activeDs.hasPrev)}</td>
          </tr>`
        )
        .join('');

      const roleHtml = activeDs.roleTierRows
        .map(
          (r, idx) => `
          <tr>
            <td>${toPersianDigits(idx + 1)}</td>
            <td><b>${r.key}</b></td>
            <td>${toPersianDigits(r.count)}</td>
            <td>${formatRial(r.currTotal)}</td>
            <td>${formatRial(r.currAvg)}</td>
            <td>${activeDs.hasPrev ? formatRial(r.prevTotal) : '—'}</td>
            <td>${formatDeltaBadge(r.growthPct, activeDs.hasPrev)}</td>
          </tr>`
        )
        .join('');

      const trendHtml = activeDs.monthlyTrend
        .map(
          (t, idx) => `
          <tr>
            <td>${toPersianDigits(idx + 1)}</td>
            <td><b>${t.periodLabel}</b></td>
            <td>${toPersianDigits(t.count)}</td>
            <td>${formatRial(t.total)}</td>
            <td>${formatRial(t.avg)}</td>
            <td>${idx === 0 ? '—' : `${t.diff > 0 ? '+' : ''}${formatRial(t.diff)}`}</td>
            <td>${formatDeltaBadge(t.growthPct, idx > 0)}</td>
          </tr>`
        )
        .join('');

      bodyContentHtml = `
        <div class="kpi-grid">
          <div class="kpi"><span>مجموع ${activeDs.title}</span><b>${formatRial(activeDs.currTotal)}</b></div>
          <div class="kpi"><span>میانگین سرانه هر نفر</span><b>${formatRial(activeDs.currAvg)}</b></div>
          <div class="kpi"><span>میزان تغییر ماهانه</span><b>${formatDeltaBadge(activeDs.growthPct, activeDs.hasPrev)}</b></div>
          <div class="kpi"><span>بیشترین واحد</span><b>${activeDs.topUnit ? `${activeDs.topUnit.key} (${formatRial(activeDs.topUnit.currAvg)})` : '—'}</b></div>
        </div>
        <h2>روند ماهانه ${activeDs.title}</h2>
        <table>
          <thead><tr><th>#</th><th>دوره</th><th>تعداد</th><th>مجموع</th><th>میانگین سرانه</th><th>تغییر ریالی</th><th>درصد رشد/کاهش</th></tr></thead>
          <tbody>${trendHtml || '<tr><td colspan="7">داده‌ای یافت نشد</td></tr>'}</tbody>
        </table>
        <h2>تفکیک واحدهای سازمانی — ${activeDs.title}</h2>
        <table>
          <thead><tr><th>#</th><th>واحد</th><th>تعداد</th><th>مجموع جاری</th><th>میانگین سرانه</th><th>دوره قبل</th><th>اختلاف ریالی</th><th>رشد/کاهش</th></tr></thead>
          <tbody>${unitHtml || '<tr><td colspan="8">داده‌ای یافت نشد</td></tr>'}</tbody>
        </table>
        <h2>تفکیک عناوین اپراتوری — ${activeDs.title}</h2>
        <table>
          <thead><tr><th>#</th><th>عنوان اپراتوری</th><th>تعداد</th><th>مجموع</th><th>میانگین سرانه</th><th>دوره قبل</th><th>رشد/کاهش</th></tr></thead>
          <tbody>${opHtml || '<tr><td colspan="7">اپراتوری یافت نشد</td></tr>'}</tbody>
        </table>
        <h2>تفکیک رده‌های سازمانی — ${activeDs.title}</h2>
        <table>
          <thead><tr><th>#</th><th>رده سازمانی</th><th>تعداد</th><th>مجموع</th><th>میانگین سرانه</th><th>دوره قبل</th><th>رشد/کاهش</th></tr></thead>
          <tbody>${roleHtml || '<tr><td colspan="7">داده‌ای یافت نشد</td></tr>'}</tbody>
        </table>
      `;
    } else {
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

      bodyContentHtml = `
        <div class="kpi-grid">
          <div class="kpi"><span>کل پرسنل</span><b>${toPersianDigits(filteredPersonnel.length)} نفر</b></div>
          <div class="kpi"><span>پرسنل فعال</span><b>${toPersianDigits(activePersonnelCount)} نفر</b></div>
          <div class="kpi"><span>اسناد تعهدات</span><b>${toPersianDigits(filteredCommitments.length)} فقره</b></div>
          <div class="kpi"><span>جمع مبلغ تعهدات</span><b>${formatRial(totalCommitmentsAmount)}</b></div>
        </div>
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
      `;
    }

    return `<!DOCTYPE html>
<html lang="fa" dir="rtl">
<head>
  <meta charset="UTF-8" />
  <title>${reportTitle}</title>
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
      <h1>${reportTitle}</h1>
      <p>محدوده گزارش: ${filterSummaryText}</p>
    </div>
    <div style="text-align:left; font-size:9.5px;">
      <div>تاریخ گزارش: <b>${new Date().toLocaleDateString('fa-IR')}</b></div>
    </div>
  </div>
  ${bodyContentHtml}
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
    a.download = `گزارش_هوشمند_${sectionView}_${Date.now()}.html`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  const inspectPersonnelList = (title: string, subtitle: string, list: Personnel[], sheetName: string) => {
    const sumBase = list.reduce((s, p) => s + Number(p.baseSalary || 0), 0);
    setDrilldownPayload({
      title,
      subtitle,
      excelSheetName: sheetName,
      excelFileName: `${sheetName}.xlsx`,
      summaryStats: [
        { label: 'تعداد نفرات', value: `${toPersianDigits(list.length)} نفر`, tone: 'indigo' },
        { label: 'شاغل فعال', value: `${toPersianDigits(list.filter((p) => p.status === 'فعال').length)} نفر`, tone: 'emerald' },
        { label: 'جمع حقوق پایه', value: formatRial(sumBase), tone: 'amber' },
        { label: 'دارای مدارک هویتی', value: `${toPersianDigits(list.filter((p) => Boolean(p.documents?.nationalCardImage)).length)} نفر`, tone: 'neutral' },
      ],
      columns: [
        { key: 'code', label: 'کد پرسنلی', isNumeric: true },
        { key: 'name', label: 'نام و نام خانوادگی', highlight: true },
        { key: 'dept', label: 'واحد سازمانی' },
        { key: 'pos', label: 'پست / سمت' },
        { key: 'emp', label: 'نوع استخدام' },
        { key: 'salary', label: 'حقوق پایه کارگزینی', isNumeric: true },
        { key: 'status', label: 'وضعیت' },
      ],
      rows: list.map((p) => ({
        code: p.personnelCode || '—',
        name: p.fullName || '—',
        dept: p.department || '—',
        pos: p.position || p.jobTitle || '—',
        emp: p.employmentType || '—',
        salary: formatRial(p.baseSalary || 0),
        status: p.status || '—',
      })),
    });
  };

  const inspectJobGroup = (groupCode: string) => {
    const classificationByCode = new Map<string, JobClassificationRecord>();
    jobClassifications.forEach((jc) => {
      if (jc.personnelCode) classificationByCode.set(String(jc.personnelCode).trim(), jc);
    });
    const matched = filteredPersonnel.filter((p) => {
      const matchedJg = jobGroups.find((g) => g.id === p.jobGroupId);
      const jc = classificationByCode.get(String(p.personnelCode || '').trim());
      const resolved = matchedJg ? matchedJg.code : (jc?.jobGroup || p.jobGroupName || 'تعیین نشده').trim();
      return resolved === groupCode;
    });
    inspectPersonnelList(
      `پرسنل گروه شغلی «${groupCode}»`,
      `توزیع نیروی انسانی و حقوق پایه در این گروه شغلی`,
      matched,
      `گروه_${groupCode}`
    );
  };

  const inspectCommitments = (title: string, list: PersonnelCommitment[], sheetName: string) => {
    const totalAmt = list.reduce((s, c) => s + Number(c.amount || 0), 0);
    const totalMax = list.reduce((s, c) => s + Number(c.maxAllowedAmount || c.amount || 0), 0);
    setDrilldownPayload({
      title,
      subtitle: `${toPersianDigits(list.length)} فقره سند تعهد و تضمین`,
      excelSheetName: sheetName,
      excelFileName: `${sheetName}.xlsx`,
      summaryStats: [
        { label: 'تعداد اسناد', value: `${toPersianDigits(list.length)} فقره`, tone: 'indigo' },
        { label: 'مجموع مبلغ تعهد', value: formatRial(totalAmt), tone: 'amber' },
        { label: 'سقف مجاز کل', value: formatRial(totalMax), tone: 'emerald' },
        { label: 'بایگانی‌شده', value: `${toPersianDigits(list.filter((c) => c.isArchived).length)} فقره`, tone: 'neutral' },
      ],
      columns: [
        { key: 'code', label: 'کد پرسنلی', isNumeric: true },
        { key: 'name', label: 'نام و نام خانوادگی', highlight: true },
        { key: 'type', label: 'نوع تعهد / تضمین' },
        { key: 'amount', label: 'مبلغ تعهد (ریال)', isNumeric: true, highlight: true },
        { key: 'max', label: 'سقف مجاز (ریال)', isNumeric: true },
        { key: 'status', label: 'وضعیت' },
      ],
      rows: list.map((c) => ({
        code: c.personnelCode || '—',
        name: c.personnelName || '—',
        type: c.commitmentType || '—',
        amount: formatRial(c.amount || 0),
        max: formatRial(c.maxAllowedAmount || c.amount || 0),
        status: c.status || '—',
      })),
    });
  };

  return (
    <div className="space-y-4 sm:space-y-5">
      {/* Unified Header, 4 Separated Domain Tabs & Responsive Filters */}
      <div className="bg-white p-4 sm:p-5 rounded-2xl border border-slate-200 space-y-3.5 no-print">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
          <div>
            <div className="flex items-center gap-2">
              <BarChart3 className="w-5 h-5 text-indigo-600 shrink-0" />
              <h2 className="text-base sm:text-lg font-bold text-slate-900">
                داشبورد گزارش‌گیری هوشمند پرسنل
              </h2>
            </div>
            <p className="text-[11px] sm:text-xs text-slate-500 mt-1 persian-num">
              آنالیز کاملاً تفکیک‌شده جمع مزایا، کارانه، خالص پرداختی و سرمایه انسانی · {filterSummaryText}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            {canExport && (
              <button
                type="button"
                onClick={handleExportExcel}
                className="flex items-center gap-1.5 px-3.5 py-2 min-h-[40px] bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl text-xs font-bold transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                <FileSpreadsheet className="w-4 h-4" />
                <span>خروجی اکسل تفکیک‌شده</span>
              </button>
            )}
            {canPrint && (
              <>
                <button
                  type="button"
                  onClick={handlePrintReport}
                  className="flex items-center gap-1.5 px-3.5 py-2 min-h-[40px] bg-slate-900 hover:bg-slate-800 text-white rounded-xl text-xs font-bold transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <Printer className="w-4 h-4" />
                  <span>چاپ بخش فعال (A4)</span>
                </button>
                <button
                  type="button"
                  onClick={handleDownloadHtml}
                  title="دانلود نسخه آماده چاپ مستقل برای زمانی که مرورگر پیش‌نمایش پرینت را محدود می‌کند"
                  className="flex items-center gap-1.5 px-3 py-2 min-h-[40px] bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-xl text-xs font-bold transition-colors border border-slate-200 whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <Download className="w-3.5 h-3.5" />
                  <span className="hidden sm:inline">فایل چاپی</span>
                </button>
              </>
            )}
          </div>
        </div>

        {/* 4 Completely Separate Analytics Domains + Mobile Filter Toggle */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 pt-2.5 border-t border-slate-100">
          <div className="flex items-center gap-1.5 bg-slate-100 p-1 rounded-xl text-xs overflow-x-auto no-scrollbar">
            <button
              type="button"
              onClick={() => setSectionView('benefits')}
              className={`px-3.5 py-2 rounded-lg font-bold transition-colors whitespace-nowrap shrink-0 cursor-pointer min-h-[38px] ${
                sectionView === 'benefits'
                  ? 'bg-emerald-600 text-white shadow-2xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              آنالیز جمع مزایا
            </button>
            <button
              type="button"
              onClick={() => setSectionView('karaneh')}
              className={`px-3.5 py-2 rounded-lg font-bold transition-colors whitespace-nowrap shrink-0 cursor-pointer min-h-[38px] ${
                sectionView === 'karaneh'
                  ? 'bg-sky-600 text-white shadow-2xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              آنالیز کارانه
            </button>
            <button
              type="button"
              onClick={() => setSectionView('net')}
              className={`px-3.5 py-2 rounded-lg font-bold transition-colors whitespace-nowrap shrink-0 cursor-pointer min-h-[38px] ${
                sectionView === 'net'
                  ? 'bg-indigo-600 text-white shadow-2xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              آنالیز خالص پرداختی
            </button>
            <button
              type="button"
              onClick={() => setSectionView('workforce')}
              className={`px-3.5 py-2 rounded-lg font-bold transition-colors whitespace-nowrap shrink-0 cursor-pointer min-h-[38px] ${
                sectionView === 'workforce'
                  ? 'bg-slate-900 text-white shadow-2xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              پرسنل، گروه‌های شغلی و تعهدات
            </button>
          </div>

          <button
            type="button"
            onClick={() => setMobileFiltersOpen((prev) => !prev)}
            className="sm:hidden flex items-center justify-between gap-2 px-3 py-2 min-h-[40px] bg-slate-50 border border-slate-200 rounded-xl text-xs font-bold text-slate-700 cursor-pointer"
          >
            <span className="flex items-center gap-1.5">
              <Filter className="w-3.5 h-3.5 text-indigo-600" />
              فیلتر واحد، استخدام و دوره مبنا
            </span>
            {mobileFiltersOpen ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
          </button>
        </div>

        {/* Contextual Interactive Filters (collapsible on phones, always open on sm+) */}
        <div
          className={`${
            mobileFiltersOpen ? 'grid' : 'hidden sm:grid'
          } pt-3 border-t border-slate-100 grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3 items-end text-xs`}
        >
          <div>
            <label className="block text-[11px] font-semibold text-slate-600 mb-1">
              <Filter className="w-3 h-3 inline ml-1 text-indigo-600" />
              واحد سازمانی:
            </label>
            <select
              value={deptFilter}
              onChange={(e) => setDeptFilter(e.target.value)}
              className="w-full px-3 py-2 min-h-[40px] bg-slate-50 border border-slate-200 rounded-xl text-xs text-slate-800 focus:outline-hidden focus:border-indigo-500"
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
              className="w-full px-3 py-2 min-h-[40px] bg-slate-50 border border-slate-200 rounded-xl text-xs text-slate-800 focus:outline-hidden focus:border-indigo-500"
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
              className="w-full px-3 py-2 min-h-[40px] bg-slate-50 border border-slate-200 rounded-xl text-xs text-slate-800 focus:outline-hidden focus:border-indigo-500"
            >
              <option value="all">همه وضعیت‌ها</option>
              <option value="فعال">فعال</option>
              <option value="مرخصی">مرخصی</option>
              <option value="ماموریت">ماموریت</option>
              <option value="قطع همکاری">قطع همکاری</option>
            </select>
          </div>

          {sectionView === 'karaneh' ? (
            <div>
              <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                <Calendar className="w-3 h-3 inline ml-1 text-sky-600" />
                دوره مبنای کارانه:
              </label>
              <select
                value={activeKaranehPeriod}
                onChange={(e) => setSelectedKaranehPeriod(e.target.value)}
                className="w-full px-3 py-2 min-h-[40px] bg-slate-50 border border-slate-200 rounded-xl text-xs text-slate-800 focus:outline-hidden focus:border-sky-500 persian-num"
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
          ) : sectionView === 'benefits' || sectionView === 'net' ? (
            <div>
              <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                <Calendar className="w-3 h-3 inline ml-1 text-emerald-600" />
                دوره مبنای حقوق:
              </label>
              <select
                value={activePayrollPeriod}
                onChange={(e) => setSelectedPayrollPeriod(e.target.value)}
                className="w-full px-3 py-2 min-h-[40px] bg-slate-50 border border-slate-200 rounded-xl text-xs text-slate-800 focus:outline-hidden focus:border-indigo-500 persian-num"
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
          ) : (
            <div className="flex items-center min-h-[40px] px-3 bg-slate-50 border border-slate-200 rounded-xl text-xs text-slate-600">
              <label className="inline-flex items-center gap-2 cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={includeArchivedCommitments}
                  onChange={(e) => setIncludeArchivedCommitments(e.target.checked)}
                  className="w-3.5 h-3.5 rounded text-indigo-600"
                />
                <span>شامل تعهدات بایگانی‌شده</span>
              </label>
            </div>
          )}

          <button
            type="button"
            onClick={handleResetFilters}
            className="flex items-center justify-center gap-1.5 px-3 py-2 min-h-[40px] bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-xl font-bold transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            <span>بازنشانی فیلترها</span>
          </button>
        </div>
      </div>

      {/* ===================================================================== */}
      {/* 1. SEPARATE BENEFITS ANALYSIS                                         */}
      {/* ===================================================================== */}
      {sectionView === 'benefits' && (
        <SingleMetricAnalysisView key="benefits" dataset={benefitsDataset} onInspectPayload={setDrilldownPayload} />
      )}

      {/* ===================================================================== */}
      {/* 2. SEPARATE KARANEH ANALYSIS                                          */}
      {/* ===================================================================== */}
      {sectionView === 'karaneh' && (
        <SingleMetricAnalysisView key="karaneh" dataset={karanehDataset} onInspectPayload={setDrilldownPayload} />
      )}

      {/* ===================================================================== */}
      {/* 3. SEPARATE NET PAY ANALYSIS                                          */}
      {/* ===================================================================== */}
      {sectionView === 'net' && (
        <SingleMetricAnalysisView key="net" dataset={netPayDataset} onInspectPayload={setDrilldownPayload} />
      )}

      {/* ===================================================================== */}
      {/* 4. WORKFORCE, JOB GROUPS & COMMITMENTS ANALYTICS                      */}
      {/* ===================================================================== */}
      {sectionView === 'workforce' && (
        <div className="space-y-4 sm:space-y-5">
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
            <button
              type="button"
              onClick={() =>
                inspectPersonnelList(
                  'لیست پرسنل در محدوده فیلتر',
                  filterSummaryText,
                  filteredPersonnel,
                  'فهرست_پرسنل'
                )
              }
              className="text-right bg-white p-4 sm:p-5 rounded-2xl border border-slate-200 space-y-2 interactive-drilldown cursor-pointer"
            >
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
            </button>

            <button
              type="button"
              onClick={() => dominantGroup && inspectJobGroup(dominantGroup.code)}
              className="text-right bg-white p-4 sm:p-5 rounded-2xl border border-slate-200 space-y-2 interactive-drilldown cursor-pointer"
            >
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
            </button>

            <button
              type="button"
              onClick={() =>
                inspectCommitments('تمام اسناد تعهدات و تضامین در محدوده', filteredCommitments, 'اسناد_تعهدات')
              }
              className="text-right bg-white p-4 sm:p-5 rounded-2xl border border-slate-200 space-y-2 interactive-drilldown cursor-pointer"
            >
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
            </button>

            <button
              type="button"
              onClick={() =>
                inspectCommitments(
                  'تعهدات جاری و معتبر',
                  filteredCommitments.filter((c) => c.status === 'جاری و معتبر' && !c.isArchived),
                  'تعهدات_جاری'
                )
              }
              className="text-right bg-white p-4 sm:p-5 rounded-2xl border border-slate-200 space-y-2 interactive-drilldown cursor-pointer"
            >
              <div className="flex items-center justify-between text-slate-500 text-xs">
                <span>مجموع تعهدات ریالی</span>
                <ShieldCheck className="w-4 h-4 text-emerald-600" />
              </div>
              <div className="text-lg sm:text-xl font-extrabold text-slate-900 tabular-nums persian-num">
                {formatRial(totalCommitmentsAmount)}
              </div>
              <div className="text-[11px] text-slate-600 persian-num">
                حقوق پایه کل: {formatRial(totalBaseSalary)}
              </div>
            </button>
          </div>

          {/* Sub-tabs to avoid stacking job-group + commitment walls simultaneously */}
          <div className="bg-white px-3 py-2 rounded-2xl border border-slate-200 flex items-center gap-1.5 overflow-x-auto no-scrollbar no-print">
            <button
              type="button"
              onClick={() => setWorkforceSubTab('jobgroups')}
              className={`flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-bold transition-colors whitespace-nowrap shrink-0 cursor-pointer min-h-[38px] ${
                workforceSubTab === 'jobgroups'
                  ? 'bg-slate-900 text-white'
                  : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
              }`}
            >
              <Layers className="w-3.5 h-3.5" />
              <span>گروه‌های شغلی و واحدهای سازمانی</span>
            </button>
            <button
              type="button"
              onClick={() => setWorkforceSubTab('commitments')}
              className={`flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-bold transition-colors whitespace-nowrap shrink-0 cursor-pointer min-h-[38px] ${
                workforceSubTab === 'commitments'
                  ? 'bg-slate-900 text-white'
                  : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
              }`}
            >
              <FileCheck className="w-3.5 h-3.5" />
              <span>تعهدات، تضامین و ریسک اعتباری ({toPersianDigits(filteredCommitments.length)})</span>
            </button>
          </div>

          {workforceSubTab === 'jobgroups' && (
            <>
              <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 sm:gap-5">
                <div className="lg:col-span-7 bg-white p-4 sm:p-5 rounded-2xl border border-slate-200 space-y-4">
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                    <div>
                      <h3 className="text-sm font-bold text-slate-900 flex items-center gap-2">
                        <Layers className="w-4 h-4 text-indigo-600" />
                        نمودار میله‌ای توزیع گروه‌های شغلی (کلیک برای لیست نفرات)
                      </h3>
                      <p className="text-[11px] text-slate-500 mt-0.5">
                        مقایسه فراوانی نیروها و میانگین حقوق پایه در هر گروه شغلی
                      </p>
                    </div>
                    <div className="flex items-center gap-1 bg-slate-100 p-1 rounded-xl text-[11px] no-print self-start">
                      <button
                        type="button"
                        onClick={() => setJobGroupMetric('count')}
                        className={`px-2.5 py-1.5 rounded-lg font-bold transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                          jobGroupMetric === 'count' ? 'bg-white text-indigo-700 shadow-2xs' : 'text-slate-600'
                        }`}
                      >
                        تعداد پرسنل
                      </button>
                      <button
                        type="button"
                        onClick={() => setJobGroupMetric('salary')}
                        className={`px-2.5 py-1.5 rounded-lg font-bold transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                          jobGroupMetric === 'salary' ? 'bg-white text-indigo-700 shadow-2xs' : 'text-slate-600'
                        }`}
                      >
                        میانگین پایه (م.ر)
                      </button>
                    </div>
                  </div>

                  <div className="h-56 sm:h-64 lg:h-72 w-full min-w-0" dir="ltr">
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
                            className="cursor-pointer"
                            onClick={(barData: any) => {
                              const code = barData?.payload?.code ?? barData?.code;
                              if (code) inspectJobGroup(code);
                            }}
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

                <div className="lg:col-span-5 bg-white p-4 sm:p-5 rounded-2xl border border-slate-200 space-y-4">
                  <div>
                    <h3 className="text-sm font-bold text-slate-900 flex items-center gap-2">
                      <PieChartIcon className="w-4 h-4 text-violet-600" />
                      سهم گروه‌های شغلی (کلیک برای جزئیات)
                    </h3>
                    <p className="text-[11px] text-slate-500 mt-0.5">
                      نسبت پراکندگی سرمایه انسانی در سطوح و گروه‌های شغلی
                    </p>
                  </div>

                  <div className="h-52 sm:h-60 w-full min-w-0" dir="ltr">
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
                            outerRadius={84}
                            paddingAngle={3}
                            className="cursor-pointer"
                            onClick={(pieData: any) => {
                              const code = pieData?.payload?.code ?? pieData?.code;
                              if (code) inspectJobGroup(code);
                            }}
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

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 pt-1 text-[11px]">
                    {jobGroupStats
                      .filter((g) => g.count > 0)
                      .map((g, idx) => (
                        <button
                          key={idx}
                          type="button"
                          onClick={() => inspectJobGroup(g.code)}
                          className="flex items-center justify-between gap-2 px-2.5 py-2 bg-slate-50 hover:bg-indigo-50/50 rounded-lg border border-slate-100 cursor-pointer text-right transition-colors"
                        >
                          <span className="flex items-center gap-1.5 text-slate-700 truncate">
                            <span className="w-2.5 h-2.5 rounded-xs shrink-0" style={{ backgroundColor: g.color }} />
                            <span className="truncate">{g.shortLabel}</span>
                          </span>
                          <span className="font-bold text-slate-900 tabular-nums persian-num shrink-0">
                            {toPersianDigits(g.count)} ({formatPercent(g.percent)})
                          </span>
                        </button>
                      ))}
                  </div>
                </div>
              </div>

              <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 sm:gap-5">
                <div className="bg-white rounded-2xl border border-slate-200 overflow-hidden">
                  <div className="p-4 border-b border-slate-100 flex items-center justify-between">
                    <h3 className="text-xs font-bold text-slate-900">جدول تحلیلی گروه‌های شغلی</h3>
                    <span className="text-[11px] text-slate-500 persian-num">
                      جمع پرسنل: {toPersianDigits(filteredPersonnel.length)} نفر
                    </span>
                  </div>
                  <div className="overflow-x-auto">
                    <table className="w-full text-right text-xs min-w-[480px]">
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
                          <tr
                            key={i}
                            onClick={() => g.count > 0 && inspectJobGroup(g.code)}
                            className="hover:bg-indigo-50/40 cursor-pointer transition-colors"
                          >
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
                    <table className="w-full text-right text-xs min-w-[460px]">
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
                          <tr
                            key={i}
                            onClick={() =>
                              inspectPersonnelList(
                                `پرسنل واحد «${d.department}»`,
                                `${toPersianDigits(d.count)} نفر پرسنل و ${toPersianDigits(d.commitmentsCount)} فقره تعهد`,
                                filteredPersonnel.filter((p) => (p.department || 'تعیین نشده').trim() === d.department),
                                `واحد_${d.department}`
                              )
                            }
                            className="hover:bg-indigo-50/40 cursor-pointer transition-colors"
                          >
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
            </>
          )}

          {workforceSubTab === 'commitments' && (
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 sm:gap-5">
              <div className="lg:col-span-5 bg-white p-4 sm:p-5 rounded-2xl border border-slate-200 space-y-4">
                <div className="flex items-center justify-between gap-2">
                  <div>
                    <h3 className="text-sm font-bold text-slate-900 flex items-center gap-2">
                      <FileCheck className="w-4 h-4 text-emerald-600" />
                      وضعیت تعهدات و تضامین (کلیک برای مشاهده اسناد)
                    </h3>
                    <p className="text-[11px] text-slate-500 mt-0.5">
                      ترکیب وضعیت اسناد تعهد حسابداری، سفته، چک و تعهد خدمت
                    </p>
                  </div>
                  <div className="flex items-center gap-1 bg-slate-100 p-1 rounded-xl text-[11px] no-print shrink-0">
                    <button
                      type="button"
                      onClick={() => setCommitmentMetric('count')}
                      className={`px-2 py-1 rounded-lg font-bold transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                        commitmentMetric === 'count' ? 'bg-white text-emerald-700 shadow-2xs' : 'text-slate-600'
                      }`}
                    >
                      تعداد
                    </button>
                    <button
                      type="button"
                      onClick={() => setCommitmentMetric('amount')}
                      className={`px-2 py-1 rounded-lg font-bold transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                        commitmentMetric === 'amount' ? 'bg-white text-emerald-700 shadow-2xs' : 'text-slate-600'
                      }`}
                    >
                      مبلغ
                    </button>
                  </div>
                </div>

                <div className="h-52 sm:h-60 w-full min-w-0" dir="ltr">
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
                          className="cursor-pointer"
                          onClick={(pieData: any) => {
                            const st = pieData?.payload?.status ?? pieData?.status;
                            if (st) {
                              inspectCommitments(
                                `اسناد تعهد — وضعیت «${st}»`,
                                filteredCommitments.filter((c) => (c.status || 'جاری و معتبر') === st),
                                `تعهد_${st}`
                              );
                            }
                          }}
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
                    <button
                      key={idx}
                      type="button"
                      onClick={() =>
                        inspectCommitments(
                          `اسناد تعهد — وضعیت «${s.status}»`,
                          filteredCommitments.filter((c) => (c.status || 'جاری و معتبر') === s.status),
                          `تعهد_${s.status}`
                        )
                      }
                      className="flex items-center justify-between gap-2 px-2.5 py-2 bg-slate-50 hover:bg-indigo-50/40 rounded-lg border border-slate-100 cursor-pointer transition-colors text-right"
                    >
                      <span className="flex items-center gap-1.5 text-slate-700 truncate">
                        <span className="w-2.5 h-2.5 rounded-xs shrink-0" style={{ backgroundColor: s.color }} />
                        <span className="truncate">{s.status}</span>
                      </span>
                      <span className="font-bold text-slate-900 tabular-nums persian-num shrink-0">
                        {toPersianDigits(s.count)} ({formatPercent(s.percent)})
                      </span>
                    </button>
                  ))}
                </div>
              </div>

              <div className="lg:col-span-7 bg-white p-4 sm:p-5 rounded-2xl border border-slate-200 space-y-4">
                <div>
                  <h3 className="text-sm font-bold text-slate-900 flex items-center gap-2">
                    <BarChart3 className="w-4 h-4 text-amber-600" />
                    نمودار میله‌ای وضعیت مالی تعهدات (کلیک روی وضعیت برای جزئیات)
                  </h3>
                  <p className="text-[11px] text-slate-500 mt-0.5">
                    مقایسه بار مالی تعهدات بر حسب میلیون ریال در تفکیک وضعیت اسناد
                  </p>
                </div>

                <div className="h-56 sm:h-64 lg:h-72 w-full min-w-0" dir="ltr">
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
                          className="cursor-pointer"
                          onClick={(barData: any) => {
                            const st = barData?.payload?.status ?? barData?.status;
                            if (st) {
                              inspectCommitments(
                                `اسناد تعهد — وضعیت «${st}»`,
                                filteredCommitments.filter((c) => (c.status || 'جاری و معتبر') === st),
                                `تعهد_${st}`
                              );
                            }
                          }}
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
          )}
        </div>
      )}

      <DetailDrilldownModal
        payload={drilldownPayload}
        onClose={() => setDrilldownPayload(null)}
        canExportExcel={canExport}
      />
    </div>
  );
};
