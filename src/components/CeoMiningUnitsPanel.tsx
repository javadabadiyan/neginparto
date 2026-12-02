import React, { useMemo, useState } from 'react';
import {
  ResponsiveContainer,
  BarChart,
  Bar,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  Legend
} from 'recharts';
import {
  Pickaxe,
  Wrench,
  Factory,
  Truck,
  Flame,
  Compass,
  ShieldCheck,
  Package,
  Lock,
  Cpu,
  Landmark,
  Cog,
  Eye,
  X,
  Users,
  Wallet,
  TrendingUp,
  FileCheck,
  HeartHandshake
} from 'lucide-react';
import {
  Personnel,
  PayrollRecord,
  KaranehRecord,
  PersonnelCommitment,
  JobClassificationRecord,
  MiningVolumeRecord,
  MiningMachineryRecord,
  UnitOperationalReport
} from '../types';
import { formatRial, toPersianDigits, getPeriodLabel } from '../utils/persian';
import { getUnitWorkProfile } from '../utils/unitWorkTemplates';
import {
  MINING_UNITS_CATALOG,
  resolveMiningUnitCatalog,
  buildMiningUnitsBreakdown,
  type MiningUnitCatalogEntry,
  type AggregatedMiningUnit,
} from '../utils/miningUnitsAnalytics';
import { CeoPrintModal, CeoPrintSectionPayload, SectionActionButtons } from './CeoPrintModal';

export {
  MINING_UNITS_CATALOG,
  resolveMiningUnitCatalog,
  buildMiningUnitsBreakdown,
};
export type { MiningUnitCatalogEntry, AggregatedMiningUnit };

const runCeoSectionExcel = (sheetName: string, rows: Record<string, any>[], fileName: string) => {
  void import('../utils/excel').then(({ exportCeoSectionToExcel }) => {
    exportCeoSectionToExcel(sheetName, rows, fileName);
  });
};

const getUnitIcon = (unitId: string) => {
  switch (unitId) {
    case 'dispatching': return <TrendingUp className="w-4 h-4 text-emerald-700" />;
    case 'extraction': return <Pickaxe className="w-4 h-4 text-amber-600" />;
    case 'drilling-blasting': return <Flame className="w-4 h-4 text-orange-600" />;
    case 'workshop': return <Wrench className="w-4 h-4 text-indigo-600" />;
    case 'processing': return <Factory className="w-4 h-4 text-emerald-600" />;
    case 'haulage': return <Truck className="w-4 h-4 text-sky-600" />;
    case 'maintenance': return <Cog className="w-4 h-4 text-violet-600" />;
    case 'geology': return <Compass className="w-4 h-4 text-teal-600" />;
    case 'hse': return <ShieldCheck className="w-4 h-4 text-rose-600" />;
    case 'warehouse': return <Package className="w-4 h-4 text-amber-700" />;
    case 'security': return <Lock className="w-4 h-4 text-slate-700" />;
    case 'it-pmo': return <Cpu className="w-4 h-4 text-cyan-600" />;
    case 'finance-hr': return <Landmark className="w-4 h-4 text-slate-800" />;
    default: return <Pickaxe className="w-4 h-4 text-slate-600" />;
  }
};

const getStatusBadgeStyle = (status: AggregatedMiningUnit['statusLevel']) => {
  switch (status) {
    case 'عالی':
      return 'bg-emerald-50 text-emerald-800 border-emerald-200';
    case 'مطلوب':
      return 'bg-indigo-50 text-indigo-800 border-indigo-200';
    case 'نیازمند پیگیری':
      return 'bg-rose-50 text-rose-800 border-rose-200';
    default:
      return 'bg-slate-100 text-slate-500 border-slate-200';
  }
};

interface CeoMiningUnitsPanelProps {
  units: AggregatedMiningUnit[];
  payrollPeriodLabel: string;
  karanehPeriodLabel: string;
  canPrint?: boolean;
  canExportExcel?: boolean;
  onOpenPrintModal?: (payload: CeoPrintSectionPayload) => void;
}

export const CeoMiningUnitsPanel: React.FC<CeoMiningUnitsPanelProps> = React.memo(({
  units,
  payrollPeriodLabel,
  karanehPeriodLabel,
  canPrint = true,
  canExportExcel = true,
  onOpenPrintModal,
}) => {
  const [showOnlyActiveUnits, setShowOnlyActiveUnits] = useState(false);
  const [chartMode, setChartMode] = useState<'kpi' | 'financial' | 'operations'>('kpi');
  const [hoveredUnitId, setHoveredUnitId] = useState<string | null>(null);
  const [selectedUnit, setSelectedUnit] = useState<AggregatedMiningUnit | null>(null);
  const [drillTab, setDrillTab] = useState<'summary' | 'reports' | 'personnel' | 'payroll' | 'karaneh' | 'commitments'>('summary');
  const [localPrintPayload, setLocalPrintPayload] = useState<CeoPrintSectionPayload | null>(null);

  const visibleUnits = useMemo(
    () =>
      showOnlyActiveUnits
        ? units.filter(
            u =>
              u.personnelCount > 0 ||
              u.payrollCount > 0 ||
              u.karanehRecords.length > 0 ||
              u.classificationsCount > 0 ||
              u.unitReportsCount > 0 ||
              u.volumeRecords.length > 0 ||
              u.fleetTotal > 0
          )
        : units,
    [units, showOnlyActiveUnits]
  );

  const chartUnits = useMemo(
    () =>
      units.filter(
        u =>
          u.totalNetPayroll > 0 ||
          u.totalKaraneh > 0 ||
          u.overtimeCost > 0 ||
          u.personnelCount > 0 ||
          u.unitReportsCount > 0 ||
          u.volumeRecords.length > 0 ||
          u.fleetTotal > 0
      ),
    [units]
  );

  const unitScoreboard = useMemo(() => {
    const active = units.filter(u => u.statusLevel !== 'بدون داده');
    const avgPerf =
      active.length > 0
        ? Math.round(active.reduce((s, u) => s + u.performanceIndex, 0) / active.length)
        : 0;
    const topUnit = [...active].sort((a, b) => b.performanceIndex - a.performanceIndex)[0] || null;
    const attentionUnits = active.filter(u => u.statusLevel === 'نیازمند پیگیری');
    const totalBrokenFleet = units.reduce((s, u) => s + u.brokenMachineryCount, 0);
    return {
      activeCount: active.length,
      totalUnits: units.length,
      avgPerf,
      topUnit,
      attentionCount: attentionUnits.length,
      totalBrokenFleet,
    };
  }, [units]);

  const hoveredUnit = useMemo(
    () => units.find(u => u.id === hoveredUnitId) || null,
    [units, hoveredUnitId]
  );

  const openDrillDown = (unit: AggregatedMiningUnit) => {
    setSelectedUnit(unit);
    setDrillTab('summary');
  };

  const emitPrint = (payload: CeoPrintSectionPayload) => {
    if (onOpenPrintModal) onOpenPrintModal(payload);
    else setLocalPrintPayload(payload);
  };

  const formatSignedPct = (pct: number) => `${pct >= 0 ? '+' : ''}${toPersianDigits(pct.toFixed(1))}٪`;

  const buildAllUnitsExcelRows = () =>
    visibleUnits.map((u, i) => ({
      'ردیف': i + 1,
      'نام واحد عملیاتی / پشتیبانی': u.unitName,
      'حوزه عملکرد': u.category,
      'شاخص عملکرد (۰ تا ۱۰۰)': u.performanceIndex,
      'وضعیت کلی واحد': u.statusLevel,
      'تعداد پرسنل': u.personnelCount,
      'پرسنل فعال': u.activeCount,
      'جمع خالص حقوق (ریال)': u.totalNetPayroll,
      'رشد حقوق ماهانه (%)': `${u.payrollGrowthPct.toFixed(1)}%`,
      'جمع کارانه (ریال)': u.totalKaraneh,
      'رشد کارانه ماهانه (%)': `${u.karanehGrowthPct.toFixed(1)}%`,
      'اضافه‌کاری (ریال)': u.overtimeCost,
      'سرانه هزینه کل (ریال)': u.costPerCapita,
      'تعداد گزارش واحد': u.unitReportsCount,
      'تحقق برنامه گزارش (%)': `${u.unitReportsAchievementPct.toFixed(1)}%`,
      'رشد گزارش ماهانه (%)': `${u.unitReportsGrowthPct.toFixed(1)}%`,
      'آمار حجم': u.volumeRecords.length,
      'تحقق هدف حجم (%)': `${u.volumeAchievementPct.toFixed(1)}%`,
      'ماشین‌آلات آماده': u.readyMachineryCount,
      'ماشین‌آلات متوقف': u.brokenMachineryCount,
      'آماده‌به‌کاری ناوگان (%)': `${u.fleetReadinessPct.toFixed(1)}%`,
      'تعداد تعهدات': u.commitmentsCount,
    }));

  const buildAllUnitsPrintPayload = (autoPrint: boolean): CeoPrintSectionPayload => ({
    title: 'گزارش جامع شاخص‌بندی و آنالیز واحدهای عملیاتی و پشتیبانی معدن',
    subtitle: `دوره حقوق: ${payrollPeriodLabel || 'ثبت نشده'} | دوره کارانه: ${karanehPeriodLabel || 'ثبت نشده'}`,
    kpis: [
      { label: 'واحدهای دارای رکورد', value: `${toPersianDigits(unitScoreboard.activeCount)} از ${toPersianDigits(unitScoreboard.totalUnits)} واحد` },
      { label: 'میانگین شاخص عملکرد واحدها', value: `${toPersianDigits(unitScoreboard.avgPerf)} از ۱۰۰` },
      { label: 'واحد پیشرو', value: unitScoreboard.topUnit ? `${unitScoreboard.topUnit.unitName} (${toPersianDigits(unitScoreboard.topUnit.performanceIndex)})` : 'ثبت نشده' },
      { label: 'واحد نیازمند پیگیری / ناوگان متوقف', value: `${toPersianDigits(unitScoreboard.attentionCount)} واحد / ${toPersianDigits(unitScoreboard.totalBrokenFleet)} دستگاه` },
    ],
    tables: [
      {
        heading: 'ماتریس شاخص‌بندی، رشد ماهانه، تحقق برنامه و هزینه واحدهای معدن',
        columns: ['نام واحد', 'شاخص', 'وضعیت', 'پرسنل', 'جمع خالص حقوق', 'جمع کارانه', 'گزارش / تحقق', 'حجم / تحقق', 'ناوگان (آماده‌به‌کاری)'],
        rows: visibleUnits.map((u) => [
          u.unitName,
          toPersianDigits(u.performanceIndex),
          u.statusLevel,
          toPersianDigits(u.personnelCount),
          formatRial(u.totalNetPayroll),
          formatRial(u.totalKaraneh),
          `${toPersianDigits(u.unitReportsCount)} (${toPersianDigits(u.unitReportsAchievementPct.toFixed(0))}٪)`,
          `${toPersianDigits(u.volumeRecords.length)} (${toPersianDigits(u.volumeAchievementPct.toFixed(0))}٪)`,
          u.fleetTotal > 0 ? `${toPersianDigits(u.readyMachineryCount)}/${toPersianDigits(u.fleetTotal)} (${toPersianDigits(u.fleetReadinessPct.toFixed(0))}٪)` : '—',
        ]),
      },
    ],
    fileNameBase: 'گزارش_شاخص_واحدهای_عملیاتی_معدن',
    triggerAutoPrint: autoPrint,
    onExportExcel: canExportExcel
      ? () => runCeoSectionExcel('واحدهای_معدنی', buildAllUnitsExcelRows(), 'پایش_شاخص_واحدهای_عملیاتی_معدن.xlsx')
      : undefined,
  });

  const buildSingleUnitPrintPayload = (u: AggregatedMiningUnit, autoPrint: boolean): CeoPrintSectionPayload => ({
    title: `گزارش اختصاصی واحد: ${u.unitName}`,
    subtitle: `${u.category} | شاخص عملکرد: ${toPersianDigits(u.performanceIndex)}/۱۰۰ (${u.statusLevel}) | حقوق: ${payrollPeriodLabel || '-'} | کارانه: ${karanehPeriodLabel || '-'}`,
    kpis: [
      { label: 'شاخص عملکرد واحد', value: `${toPersianDigits(u.performanceIndex)} از ۱۰۰`, note: `وضعیت: ${u.statusLevel}` },
      { label: 'پرسنل واحد', value: `${toPersianDigits(u.personnelCount)} نفر`, note: `${toPersianDigits(u.activeCount)} فعال` },
      { label: 'خالص حقوق و سرانه هزینه', value: formatRial(u.totalNetPayroll), note: `رشد ماهانه: ${formatSignedPct(u.payrollGrowthPct)}` },
      { label: 'کارانه دوره و ناوگان', value: formatRial(u.totalKaraneh), note: u.fleetTotal > 0 ? `آماده‌به‌کاری: ${toPersianDigits(u.fleetReadinessPct.toFixed(0))}٪` : `گزارش: ${toPersianDigits(u.unitReportsCount)}` },
    ],
    tables: [
      ...(u.unitReports.length > 0
        ? [
            {
              heading: 'گزارش‌های ارسالی و اکسل واحد',
              columns: ['دوره', 'شاخص / موضوع', 'مقدار ماه جاری', 'ماه قبل', 'هدف مصوب', 'ثبت‌کننده'],
              rows: u.unitReports.map((ur) => [
                getPeriodLabel(ur.period),
                ur.metricName,
                `${toPersianDigits(ur.actualValue)} ${ur.unitLabel || ''}`,
                `${toPersianDigits(ur.previousValue || 0)} ${ur.unitLabel || ''}`,
                `${toPersianDigits(ur.targetValue || 0)} ${ur.unitLabel || ''}`,
                ur.submittedBy || '-',
              ]),
            },
          ]
        : []),
      ...(u.personnel.length > 0
        ? [
            {
              heading: 'پرسنل منتسب به واحد',
              columns: ['کد پرسنلی', 'نام و نام خانوادگی', 'شغل / پست', 'محل خدمت', 'وضعیت'],
              rows: u.personnel.map((p) => [
                toPersianDigits(p.personnelCode),
                p.fullName,
                `${p.jobTitle || '-'} / ${p.position || '-'}`,
                p.workLocation || p.department,
                p.status,
              ]),
            },
          ]
        : []),
    ],
    fileNameBase: `گزارش_واحد_${u.unitName.replace(/\s+/g, '_')}`,
    triggerAutoPrint: autoPrint,
    onExportExcel: canExportExcel
      ? () =>
          runCeoSectionExcel(
            u.unitName.slice(0, 28),
            [
              {
                'نام واحد': u.unitName,
                'حوزه': u.category,
                'شاخص عملکرد (۰-۱۰۰)': u.performanceIndex,
                'وضعیت': u.statusLevel,
                'تعداد پرسنل': u.personnelCount,
                'پرسنل فعال': u.activeCount,
                'جمع خالص حقوق': u.totalNetPayroll,
                'جمع کارانه': u.totalKaraneh,
                'اضافه‌کاری': u.overtimeCost,
                'تعداد گزارش واحد': u.unitReportsCount,
                'تحقق گزارش (%)': `${u.unitReportsAchievementPct.toFixed(1)}%`,
                'ماشین‌آلات آماده': u.readyMachineryCount,
                'ماشین‌آلات متوقف': u.brokenMachineryCount,
                'آماده‌به‌کاری ناوگان (%)': `${u.fleetReadinessPct.toFixed(1)}%`,
              },
            ],
            `گزارش_${u.unitName.replace(/\s+/g, '_')}.xlsx`
          )
      : undefined,
  });

  return (
    <div className="bg-white rounded-2xl border border-slate-200 p-5 space-y-5">
      {/* Header */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-3 pb-3 border-b border-slate-100">
        <div>
          <h3 className="text-sm sm:text-base font-extrabold text-slate-900 flex items-center gap-2">
            <Pickaxe className="w-5 h-5 text-amber-600" />
            پایش، شاخص‌بندی و آنالیز جامع کلیه واحدهای مجزای عملیاتی و پشتیبانی
          </h3>
          <p className="text-[11px] text-slate-600 mt-1">
            تحلیل یکپارچه دیسپچینگ، تعمیرگاه، استخراج، حفاری، فرآوری، ترابری، نت، زمین‌شناسی، HSE، انبار، حراست، IT و مالی/اداری — شامل امتیاز شاخص عملکرد، درصد تحقق برنامه و رشد ماهانه
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0 no-print">
          <div className="flex items-center gap-2 bg-slate-100 p-1 rounded-xl text-xs">
            <button
              type="button"
              onClick={() => setShowOnlyActiveUnits(false)}
              className={`px-3 py-1.5 rounded-lg font-bold transition-colors cursor-pointer persian-num ${
                !showOnlyActiveUnits ? 'bg-white text-slate-900 shadow-2xs' : 'text-slate-600'
              }`}
            >
              همه واحدهای معدن ({toPersianDigits(units.length)})
            </button>
            <button
              type="button"
              onClick={() => setShowOnlyActiveUnits(true)}
              className={`px-3 py-1.5 rounded-lg font-bold transition-colors cursor-pointer persian-num ${
                showOnlyActiveUnits ? 'bg-white text-slate-900 shadow-2xs' : 'text-slate-600'
              }`}
            >
              واحدهای دارای رکورد ({toPersianDigits(chartUnits.length)})
            </button>
          </div>
          <SectionActionButtons
            canPrint={canPrint}
            canExportExcel={canExportExcel}
            onPrint={() => emitPrint(buildAllUnitsPrintPayload(false))}
            onPdf={() => emitPrint(buildAllUnitsPrintPayload(true))}
            onExcel={() => runCeoSectionExcel('واحدهای_معدنی', buildAllUnitsExcelRows(), 'پایش_واحدهای_عملیاتی_معدن.xlsx')}
          />
        </div>
      </div>

      {/* 4 Unit KPI Scoreboard Tiles */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 persian-num">
        <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200 space-y-1">
          <span className="text-[11px] text-slate-500 block">واحدهای فعال در گزارش‌دهی</span>
          <div className="text-lg font-extrabold text-slate-900">
            {toPersianDigits(unitScoreboard.activeCount)} <span className="text-xs font-semibold text-slate-500">از {toPersianDigits(unitScoreboard.totalUnits)} واحد</span>
          </div>
        </div>
        <div className="p-3.5 rounded-xl bg-indigo-50/70 border border-indigo-200 space-y-1">
          <span className="text-[11px] text-indigo-800 block">میانگین شاخص عملکرد کل واحدها</span>
          <div className="text-lg font-extrabold text-indigo-950">
            {toPersianDigits(unitScoreboard.avgPerf)} <span className="text-xs font-semibold text-indigo-700">از ۱۰۰ امتیاز</span>
          </div>
        </div>
        <div className="p-3.5 rounded-xl bg-emerald-50/70 border border-emerald-200 space-y-1">
          <span className="text-[11px] text-emerald-800 block">واحد پیشرو و برتر دوره</span>
          <div className="text-xs sm:text-sm font-extrabold text-emerald-950 truncate">
            {unitScoreboard.topUnit
              ? `${unitScoreboard.topUnit.unitName} (${toPersianDigits(unitScoreboard.topUnit.performanceIndex)})`
              : 'داده‌ای ثبت نشده'}
          </div>
        </div>
        <div className="p-3.5 rounded-xl bg-amber-50/70 border border-amber-200 space-y-1">
          <span className="text-[11px] text-amber-800 block">واحدهای نیازمند توجه / ناوگان متوقف</span>
          <div className="text-lg font-extrabold text-amber-950">
            {toPersianDigits(unitScoreboard.attentionCount)} واحد <span className="text-xs font-semibold text-rose-700">· {toPersianDigits(unitScoreboard.totalBrokenFleet)} متوقف</span>
          </div>
        </div>
      </div>

      {/* Multi-Mode Interactive Chart comparing units */}
      <div className="bg-slate-50/70 rounded-2xl border border-slate-200/80 p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <span className="text-xs font-bold text-slate-800 block">
              {chartMode === 'kpi'
                ? 'نمودار شاخص عملکرد (۰-۱۰۰)، تحقق برنامه و آماده‌به‌کاری ناوگان واحدهای معدن (%)'
                : chartMode === 'financial'
                ? 'مقایسه بهای تمام‌شده حقوق، کارانه و اضافه‌کاری در واحدهای معدنی (میلیون ریال)'
                : 'مقایسه نیروی انسانی، گزارش‌های ثبت‌شده و وضعیت ناوگان هر واحد'}
            </span>
            <span className="text-[11px] text-slate-500 persian-num">
              دوره حقوق: {toPersianDigits(payrollPeriodLabel || 'ثبت نشده')} · دوره کارانه: {toPersianDigits(karanehPeriodLabel || 'ثبت نشده')}
            </span>
          </div>
          <div className="flex flex-wrap items-center gap-2 no-print">
            <div className="flex items-center gap-1 bg-white border border-slate-200 p-1 rounded-xl text-[11px]">
              <button
                type="button"
                onClick={() => setChartMode('kpi')}
                className={`px-2.5 py-1 rounded-lg font-bold transition-colors cursor-pointer ${
                  chartMode === 'kpi' ? 'bg-slate-900 text-white' : 'text-slate-600 hover:bg-slate-100'
                }`}
              >
                شاخص‌بندی و تحقق ٪
              </button>
              <button
                type="button"
                onClick={() => setChartMode('financial')}
                className={`px-2.5 py-1 rounded-lg font-bold transition-colors cursor-pointer ${
                  chartMode === 'financial' ? 'bg-slate-900 text-white' : 'text-slate-600 hover:bg-slate-100'
                }`}
              >
                بهای تمام‌شده مالی
              </button>
              <button
                type="button"
                onClick={() => setChartMode('operations')}
                className={`px-2.5 py-1 rounded-lg font-bold transition-colors cursor-pointer ${
                  chartMode === 'operations' ? 'bg-slate-900 text-white' : 'text-slate-600 hover:bg-slate-100'
                }`}
              >
                عملیات، گزارش و ناوگان
              </button>
            </div>
            <SectionActionButtons
              canPrint={canPrint}
              canExportExcel={canExportExcel}
              onPrint={() => emitPrint(buildAllUnitsPrintPayload(false))}
              onPdf={() => emitPrint(buildAllUnitsPrintPayload(true))}
              onExcel={() => runCeoSectionExcel('مقایسه_واحدها', buildAllUnitsExcelRows(), 'مقایسه_جامع_واحدهای_معدنی.xlsx')}
            />
          </div>
        </div>
        <div className="h-64 w-full min-w-0" dir="ltr">
          {chartUnits.length > 0 ? (
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={chartUnits} margin={{ top: 10, right: 12, left: 4, bottom: 20 }}>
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
                  formatter={(value: any, name: any) => [
                    chartMode === 'financial'
                      ? formatRial(Math.round(Number(value || 0) * 1_000_000))
                      : chartMode === 'kpi'
                      ? `${toPersianDigits(Number(value || 0).toFixed(1))}٪ / امتیاز`
                      : toPersianDigits(Math.round(Number(value || 0))),
                    name
                  ]}
                  contentStyle={{
                    direction: 'rtl',
                    fontFamily: 'Vazirmatn',
                    fontSize: '11px',
                    borderRadius: '12px',
                    borderColor: '#cbd5e1'
                  }}
                />
                <Legend wrapperStyle={{ fontSize: '11px', fontFamily: 'Vazirmatn' }} />
                {chartMode === 'kpi' && (
                  <>
                    <Bar dataKey="performanceIndex" name="شاخص کل عملکرد (۰-۱۰۰)" fill="#4338ca" radius={[5, 5, 0, 0]} maxBarSize={26} />
                    <Bar dataKey="unitReportsAchievementPct" name="تحقق گزارش‌ها (%)" fill="#0f766e" radius={[5, 5, 0, 0]} maxBarSize={26} />
                    <Bar dataKey="fleetReadinessPct" name="آماده‌به‌کاری ناوگان (%)" fill="#d97706" radius={[5, 5, 0, 0]} maxBarSize={26} />
                  </>
                )}
                {chartMode === 'financial' && (
                  <>
                    <Bar dataKey="netMillion" name="خالص حقوق (م.ر)" fill="#1e293b" radius={[5, 5, 0, 0]} maxBarSize={28} />
                    <Bar dataKey="karanehMillion" name="کارانه مصوب (م.ر)" fill="#0f766e" radius={[5, 5, 0, 0]} maxBarSize={28} />
                    <Bar dataKey="overtimeMillion" name="اضافه‌کار (م.ر)" fill="#d97706" radius={[5, 5, 0, 0]} maxBarSize={28} />
                  </>
                )}
                {chartMode === 'operations' && (
                  <>
                    <Bar dataKey="personnelCount" name="تعداد پرسنل" fill="#1e293b" radius={[5, 5, 0, 0]} maxBarSize={26} />
                    <Bar dataKey="unitReportsCount" name="گزارش‌های ارسالی" fill="#4338ca" radius={[5, 5, 0, 0]} maxBarSize={26} />
                    <Bar dataKey="readyMachineryCount" name="ناوگان آماده" fill="#059669" radius={[5, 5, 0, 0]} maxBarSize={26} />
                    <Bar dataKey="brokenMachineryCount" name="ناوگان متوقف" fill="#e11d48" radius={[5, 5, 0, 0]} maxBarSize={26} />
                  </>
                )}
              </BarChart>
            </ResponsiveContainer>
          ) : (
            <div className="h-full flex items-center justify-center text-xs text-slate-500">
              هنوز پرسنل، گزارش واحد یا آماری برای واحدهای معدنی ثبت نشده است. با ثبت داده‌ها در واحدها، نمودار شاخص‌بندی به‌صورت خودکار ترسیم می‌شود.
            </div>
          )}
        </div>
      </div>

      {/* All-Units KPI Scoreboard Matrix Table */}
      <div className="border border-slate-200 rounded-2xl overflow-hidden">
        <div className="px-4 py-3 bg-slate-50 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2">
          <div>
            <h4 className="text-xs font-extrabold text-slate-900">
              ماتریس شاخص‌بندی و آنالیز مقایسه‌ای کلیه واحدهای مجزای شرکت ({toPersianDigits(visibleUnits.length)} واحد)
            </h4>
            <p className="text-[10.5px] text-slate-500 mt-0.5">
              برای مشاهده ریز گزارش‌ها، پرسنل، حقوق، کارانه و تعهدات هر واحد روی ردیف آن کلیک کنید
            </p>
          </div>
          <span className="text-[10.5px] text-slate-500 persian-num">
            مبنای رتبه‌بندی: شاخص ترکیبی تحقق هدف، پایداری ناوگان و حجم فعالیت
          </span>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-right text-[11px] min-w-[980px]">
            <thead>
              <tr className="bg-slate-100/80 border-b border-slate-200 text-slate-700 font-bold">
                <th className="py-2.5 px-3 text-center w-10">ردیف</th>
                <th className="py-2.5 px-3">نام واحد عملیاتی / پشتیبانی</th>
                <th className="py-2.5 px-3 w-36">شاخص عملکرد</th>
                <th className="py-2.5 px-2.5 text-center">وضعیت</th>
                <th className="py-2.5 px-2.5 text-center">پرسنل</th>
                <th className="py-2.5 px-3">جمع حقوق و کارانه</th>
                <th className="py-2.5 px-3">گزارش و حجم عملیات</th>
                <th className="py-2.5 px-3">آماده‌به‌کاری ناوگان</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 persian-num">
              {visibleUnits.map((u, idx) => (
                <tr
                  key={u.id}
                  onClick={() => openDrillDown(u)}
                  onMouseEnter={() => setHoveredUnitId(u.id)}
                  onMouseLeave={() => setHoveredUnitId(null)}
                  className="hover:bg-indigo-50/50 transition-colors cursor-pointer"
                >
                  <td className="py-2.5 px-3 text-center text-slate-500">{toPersianDigits(idx + 1)}</td>
                  <td className="py-2.5 px-3">
                    <div className="flex items-center gap-2 font-bold text-slate-900">
                      {getUnitIcon(u.id)}
                      <span>{u.unitName}</span>
                      {u.isFromKaraneh && (
                        <span className="text-[9.5px] font-bold px-1.5 py-0.5 rounded bg-teal-50 text-teal-700 border border-teal-200">
                          کارانه
                        </span>
                      )}
                    </div>
                    <div className="text-[10px] text-slate-500">{u.category}</div>
                    {u.workHighlights.length > 0 && (
                      <div className="text-[10px] text-indigo-700 mt-0.5 truncate max-w-[240px]" title={u.workHighlights[0]}>
                        کار: {u.workHighlights[0]}
                      </div>
                    )}
                  </td>
                  <td className="py-2.5 px-3">
                    <div className="flex items-center gap-2">
                      <div className="flex-1 h-2 bg-slate-100 rounded-full overflow-hidden">
                        <div
                          className={`h-full rounded-full ${
                            u.performanceIndex >= 85
                              ? 'bg-emerald-600'
                              : u.performanceIndex >= 65
                              ? 'bg-indigo-600'
                              : u.performanceIndex > 0
                              ? 'bg-rose-500'
                              : 'bg-slate-300'
                          }`}
                          style={{ width: `${Math.min(100, Math.max(0, u.performanceIndex))}%` }}
                        />
                      </div>
                      <span className="font-extrabold text-slate-800 w-7 text-left">
                        {toPersianDigits(u.performanceIndex)}
                      </span>
                    </div>
                  </td>
                  <td className="py-2.5 px-2.5 text-center">
                    <span className={`inline-block px-2 py-0.5 rounded-md border text-[10px] font-bold ${getStatusBadgeStyle(u.statusLevel)}`}>
                      {u.statusLevel}
                    </span>
                  </td>
                  <td className="py-2.5 px-2.5 text-center font-bold text-slate-800">
                    {toPersianDigits(u.personnelCount)} <span className="text-[10px] text-slate-500 font-normal">({toPersianDigits(u.activeCount)} فعال)</span>
                  </td>
                  <td className="py-2.5 px-3">
                    <div className="font-bold text-slate-900">{formatRial(u.totalOperationalCost)}</div>
                    <div className="text-[10px] text-slate-500">
                      حقوق: {formatRial(u.totalNetPayroll)} · کارانه: {formatRial(u.totalKaraneh)}
                    </div>
                  </td>
                  <td className="py-2.5 px-3">
                    <div className="font-bold text-indigo-800">
                      {toPersianDigits(u.unitReportsCount)} گزارش · {toPersianDigits(u.volumeRecords.length)} حجم
                    </div>
                    <div className="text-[10px] text-slate-600">
                      {u.unitReportsTargetSum > 0
                        ? `تحقق: ${toPersianDigits(u.unitReportsAchievementPct.toFixed(1))}٪`
                        : u.totalVolumeTarget > 0
                        ? `تحقق حجم: ${toPersianDigits(u.volumeAchievementPct.toFixed(1))}٪`
                        : u.unitReportsPrevSum > 0
                        ? `رشد: ${formatSignedPct(u.unitReportsGrowthPct)}`
                        : '—'}
                    </div>
                  </td>
                  <td className="py-2.5 px-3">
                    {u.fleetTotal > 0 ? (
                      <>
                        <div className="font-bold text-slate-900">
                          {toPersianDigits(u.fleetReadinessPct.toFixed(0))}٪ آماده به کار
                        </div>
                        <div className="text-[10px] text-slate-500">
                          {toPersianDigits(u.readyMachineryCount)} آماده / {toPersianDigits(u.brokenMachineryCount)} متوقف
                        </div>
                      </>
                    ) : (
                      <span className="text-slate-400">بدون دستگاه ثبت‌شده</span>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {/* Hover Live Preview Strip */}
      <div className="bg-indigo-50/70 border border-indigo-200/80 rounded-xl p-3.5 text-xs transition-all">
        {hoveredUnit ? (
          <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
            <div className="space-y-0.5">
              <div className="flex items-center gap-2 font-bold text-indigo-950">
                {getUnitIcon(hoveredUnit.id)}
                <span>پیش‌نمایش زنده واحد: {hoveredUnit.unitName}</span>
                <span className="text-[10px] px-2 py-0.5 bg-white text-indigo-700 rounded-md border border-indigo-200">
                  شاخص: {toPersianDigits(hoveredUnit.performanceIndex)} از ۱۰۰ ({hoveredUnit.statusLevel})
                </span>
              </div>
              <p className="text-[11px] text-indigo-800">{hoveredUnit.description}</p>
            </div>
            <div className="flex flex-wrap items-center gap-4 text-[11px] persian-num shrink-0">
              <span>پرسنل: <b>{toPersianDigits(hoveredUnit.personnelCount)} نفر</b></span>
              <span>خالص حقوق: <b className="text-slate-900">{formatRial(hoveredUnit.totalNetPayroll)}</b></span>
              <span>کارانه: <b className="text-teal-700">{formatRial(hoveredUnit.totalKaraneh)}</b></span>
              <span>گزارش‌های اکسل واحد: <b>{toPersianDigits(hoveredUnit.unitReportsCount)} مورد</b></span>
              <span>ناوگان: <b>{toPersianDigits(hoveredUnit.readyMachineryCount)} آماده / {toPersianDigits(hoveredUnit.brokenMachineryCount)} متوقف</b></span>
              <span className="text-indigo-700 font-bold">برای جزئیات کلیک کنید ←</span>
            </div>
          </div>
        ) : (
          <div className="text-[11px] text-indigo-900 font-medium">
            نشانگر ماوس را روی کارت یا ردیف هر واحد معدنی ببرید تا خلاصه آنی آن نمایش داده شود، یا برای مشاهده فهرست کامل پرسنل، گزارش‌های بارگذاری‌شده واحد، حقوق، کارانه و تعهدات روی آن کلیک کنید.
          </div>
        )}
      </div>

      {/* Mining Units Interactive Cards Grid */}
      <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-3.5">
        {visibleUnits.map(u => {
          const hasData = u.statusLevel !== 'بدون داده';
          return (
            <button
              key={u.id}
              type="button"
              onMouseEnter={() => setHoveredUnitId(u.id)}
              onMouseLeave={() => setHoveredUnitId(null)}
              onClick={() => openDrillDown(u)}
              className={`text-right p-4 rounded-2xl border transition-all cursor-pointer space-y-3 group ${
                hasData
                  ? 'bg-white border-slate-200 hover:border-indigo-400 hover:shadow-md'
                  : 'bg-slate-50/60 border-slate-200/70 hover:border-slate-300'
              }`}
            >
              <div className="flex items-start justify-between gap-2">
                <div className="flex items-center gap-2.5">
                  <div className="w-9 h-9 rounded-xl bg-slate-100 group-hover:bg-indigo-50 border border-slate-200 flex items-center justify-center shrink-0">
                    {getUnitIcon(u.id)}
                  </div>
                  <div>
                    <h4 className="text-xs font-extrabold text-slate-900 group-hover:text-indigo-700">
                      {u.unitName}
                    </h4>
                    <span className="text-[10px] text-slate-500 block">{u.category}</span>
                  </div>
                </div>
                <div className="flex items-center gap-1.5 shrink-0">
                  <span className={`px-2 py-0.5 rounded-lg text-[10px] font-bold border persian-num ${getStatusBadgeStyle(u.statusLevel)}`}>
                    {u.performanceIndex > 0 ? `${toPersianDigits(u.performanceIndex)}/۱۰۰` : 'بدون داده'}
                  </span>
                  <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg text-[10px] font-bold bg-slate-100 text-slate-700 group-hover:bg-indigo-600 group-hover:text-white transition-colors">
                    <Eye className="w-3 h-3" />
                    جزئیات
                  </span>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-2 text-[11px] pt-1 border-t border-slate-100 persian-num">
                <div className="bg-slate-50 p-2 rounded-lg">
                  <span className="text-slate-500 block text-[10px]">نیروی انسانی</span>
                  <b className="text-slate-900">
                    {toPersianDigits(u.personnelCount)} نفر ({toPersianDigits(u.activeCount)} فعال)
                  </b>
                </div>
                <div className="bg-slate-50 p-2 rounded-lg">
                  <span className="text-slate-500 block text-[10px]">گزارش / حجم عملیات</span>
                  <b className="text-indigo-800">
                    {toPersianDigits(u.unitReportsCount)} گزارش / {toPersianDigits(u.volumeRecords.length)} آمار
                  </b>
                </div>
                <div className="bg-emerald-50/60 p-2 rounded-lg">
                  <span className="text-slate-500 block text-[10px]">جمع خالص حقوق</span>
                  <b className="text-emerald-800">{formatRial(u.totalNetPayroll)}</b>
                </div>
                <div className="bg-teal-50/60 p-2 rounded-lg">
                  <span className="text-slate-500 block text-[10px]">جمع کارانه دوره</span>
                  <b className="text-teal-800">{formatRial(u.totalKaraneh)}</b>
                </div>
              </div>

              <div className="text-[10.5px] text-slate-700 bg-slate-50/90 border border-slate-200/70 rounded-lg px-2.5 py-1.5 line-clamp-2 min-h-[34px]">
                {u.workHighlights.length > 0 ? (
                  <>
                    <span className="font-bold text-indigo-800">کار انجام‌شده: </span>
                    <span>{u.workHighlights[0]}</span>
                  </>
                ) : (
                  <span className="text-slate-500">شرح وظایف: {u.description}</span>
                )}
              </div>

              <div className="flex items-center justify-between text-[10px] text-slate-500 pt-1 persian-num">
                <span>
                  ناوگان: {toPersianDigits(u.readyMachineryCount)} آماده / {toPersianDigits(u.brokenMachineryCount)} متوقف
                  {u.fleetTotal > 0 ? ` (${toPersianDigits(u.fleetReadinessPct.toFixed(0))}٪)` : ''}
                </span>
                <span>
                  {u.unitReportsTargetSum > 0
                    ? `تحقق: ${toPersianDigits(u.unitReportsAchievementPct.toFixed(0))}٪`
                    : `تعهدات: ${toPersianDigits(u.commitmentsCount)} فقره`}
                </span>
              </div>
            </button>
          );
        })}
      </div>

      {/* Drill-Down Modal for Selected Mining Unit */}
      {selectedUnit && (
        <div className="fixed inset-0 z-50 bg-slate-950/65 backdrop-blur-xs flex items-center justify-center p-3 sm:p-4 overflow-y-auto no-print">
          <div className="bg-white rounded-2xl shadow-2xl border border-slate-200 w-full max-w-5xl max-h-[90vh] flex flex-col overflow-hidden my-4">
            <div className="bg-slate-900 text-white p-4 sm:p-5 flex items-center justify-between shrink-0">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-xl bg-white/10 border border-white/20 flex items-center justify-center">
                  {getUnitIcon(selectedUnit.id)}
                </div>
                <div>
                  <h3 className="text-sm sm:text-base font-extrabold">{selectedUnit.unitName}</h3>
                  <p className="text-[11px] text-slate-300 mt-0.5">
                    {selectedUnit.category} · {selectedUnit.description}
                  </p>
                </div>
              </div>
              <div className="flex items-center gap-2">
                <SectionActionButtons
                  canPrint={canPrint}
                  canExportExcel={canExportExcel}
                  onPrint={() => emitPrint(buildSingleUnitPrintPayload(selectedUnit, false))}
                  onPdf={() => emitPrint(buildSingleUnitPrintPayload(selectedUnit, true))}
                  onExcel={() =>
                    runCeoSectionExcel(
                      selectedUnit.unitName.slice(0, 28),
                      [
                        {
                          'نام واحد': selectedUnit.unitName,
                          'حوزه': selectedUnit.category,
                          'شاخص عملکرد (۰-۱۰۰)': selectedUnit.performanceIndex,
                          'وضعیت': selectedUnit.statusLevel,
                          'تعداد پرسنل': selectedUnit.personnelCount,
                          'پرسنل فعال': selectedUnit.activeCount,
                          'جمع خالص حقوق': selectedUnit.totalNetPayroll,
                          'جمع کارانه': selectedUnit.totalKaraneh,
                          'اضافه‌کاری': selectedUnit.overtimeCost,
                          'تعداد گزارش واحد': selectedUnit.unitReportsCount,
                          'تحقق گزارش (%)': `${selectedUnit.unitReportsAchievementPct.toFixed(1)}%`,
                          'ماشین‌آلات آماده': selectedUnit.readyMachineryCount,
                          'ماشین‌آلات متوقف': selectedUnit.brokenMachineryCount,
                          'آماده‌به‌کاری ناوگان (%)': `${selectedUnit.fleetReadinessPct.toFixed(1)}%`,
                        },
                      ],
                      `گزارش_${selectedUnit.unitName.replace(/\s+/g, '_')}.xlsx`
                    )
                  }
                />
                <button
                  type="button"
                  onClick={() => setSelectedUnit(null)}
                  className="p-1.5 text-slate-400 hover:text-white rounded-lg cursor-pointer"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>
            </div>

            {/* Drill-down sub-tabs */}
            <div className="px-4 pt-3 bg-slate-50 border-b border-slate-200 flex flex-wrap gap-1.5 text-xs shrink-0">
              <button
                type="button"
                onClick={() => setDrillTab('summary')}
                className={`px-3 py-2 rounded-t-xl font-bold border-b-2 transition-colors cursor-pointer ${
                  drillTab === 'summary' ? 'bg-white border-indigo-600 text-indigo-700' : 'border-transparent text-slate-600'
                }`}
              >
                خلاصه شاخص‌های واحد
              </button>
              <button
                type="button"
                onClick={() => setDrillTab('reports')}
                className={`px-3 py-2 rounded-t-xl font-bold border-b-2 transition-colors cursor-pointer persian-num ${
                  drillTab === 'reports' ? 'bg-white border-indigo-600 text-indigo-700' : 'border-transparent text-slate-600'
                }`}
              >
                گزارش‌های اکسل و عملیات واحد ({toPersianDigits(selectedUnit.unitReportsCount + selectedUnit.volumeRecords.length + selectedUnit.machineryRecords.length)})
              </button>
              <button
                type="button"
                onClick={() => setDrillTab('personnel')}
                className={`px-3 py-2 rounded-t-xl font-bold border-b-2 transition-colors cursor-pointer persian-num ${
                  drillTab === 'personnel' ? 'bg-white border-indigo-600 text-indigo-700' : 'border-transparent text-slate-600'
                }`}
              >
                پرسنل واحد ({toPersianDigits(selectedUnit.personnelCount)})
              </button>
              <button
                type="button"
                onClick={() => setDrillTab('payroll')}
                className={`px-3 py-2 rounded-t-xl font-bold border-b-2 transition-colors cursor-pointer persian-num ${
                  drillTab === 'payroll' ? 'bg-white border-indigo-600 text-indigo-700' : 'border-transparent text-slate-600'
                }`}
              >
                حقوق و دستمزد ({toPersianDigits(selectedUnit.payrollCount)})
              </button>
              <button
                type="button"
                onClick={() => setDrillTab('karaneh')}
                className={`px-3 py-2 rounded-t-xl font-bold border-b-2 transition-colors cursor-pointer persian-num ${
                  drillTab === 'karaneh' ? 'bg-white border-indigo-600 text-indigo-700' : 'border-transparent text-slate-600'
                }`}
              >
                کارانه ({toPersianDigits(selectedUnit.karanehRecords.length)})
              </button>
              <button
                type="button"
                onClick={() => setDrillTab('commitments')}
                className={`px-3 py-2 rounded-t-xl font-bold border-b-2 transition-colors cursor-pointer persian-num ${
                  drillTab === 'commitments' ? 'bg-white border-indigo-600 text-indigo-700' : 'border-transparent text-slate-600'
                }`}
              >
                تعهدات و تضامین ({toPersianDigits(selectedUnit.commitmentsCount)})
              </button>
            </div>

            <div className="p-5 overflow-y-auto flex-1 text-xs space-y-4">
              {drillTab === 'reports' && (
                <div className="space-y-4">
                  <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200 space-y-1">
                    <div className="font-bold text-slate-900">شرح وظایف و مأموریت تخصصی {selectedUnit.unitName}:</div>
                    <p className="text-[11px] text-slate-600 leading-relaxed">
                      {getUnitWorkProfile(selectedUnit.unitName, selectedUnit.id).dutySummary}
                    </p>
                  </div>

                  <div className="space-y-2">
                    <h4 className="font-bold text-slate-900">گزارش کارها، شاخص‌ها و اکسل‌های ارسالی واحد ({toPersianDigits(selectedUnit.unitReports.length)} مورد):</h4>
                    {selectedUnit.unitReports.length === 0 ? (
                      <div className="p-4 text-center text-slate-500 bg-slate-50 rounded-xl">گزارش اکسل/عملیاتی برای این واحد هنوز ثبت نشده است.</div>
                    ) : (
                      <div className="overflow-x-auto border border-slate-200 rounded-xl">
                        <table className="w-full text-right">
                          <thead className="bg-slate-50 border-b border-slate-200 font-bold text-slate-700">
                            <tr>
                              <th className="p-2.5">دوره</th>
                              <th className="p-2.5">دسته‌بندی و عنوان کار / شاخص</th>
                              <th className="p-2.5">مقدار ماه جاری</th>
                              <th className="p-2.5">ماه قبل</th>
                              <th className="p-2.5">هدف مصوب</th>
                              <th className="p-2.5">شرح کار انجام‌شده واحد</th>
                              <th className="p-2.5">مسئول ثبت</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-slate-100">
                            {selectedUnit.unitReports.map((ur) => (
                              <tr key={ur.id} className="hover:bg-slate-50">
                                <td className="p-2.5 font-bold persian-num whitespace-nowrap">{getPeriodLabel(ur.period)}</td>
                                <td className="p-2.5">
                                  <div className="font-bold text-slate-900">{ur.metricName}</div>
                                  <div className="text-[10px] text-slate-500">{ur.reportCategory || 'عملیاتی'}</div>
                                </td>
                                <td className="p-2.5 font-extrabold text-indigo-700 persian-num whitespace-nowrap">{toPersianDigits(ur.actualValue)} {ur.unitLabel}</td>
                                <td className="p-2.5 persian-num whitespace-nowrap">{toPersianDigits(ur.previousValue || 0)} {ur.unitLabel}</td>
                                <td className="p-2.5 persian-num whitespace-nowrap">{toPersianDigits(ur.targetValue || 0)} {ur.unitLabel}</td>
                                <td className="p-2.5 text-slate-700 max-w-xs leading-relaxed">{ur.notes || '—'}</td>
                                <td className="p-2.5 text-slate-600 whitespace-nowrap">{ur.submittedBy || '—'}</td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    )}
                  </div>

                  {selectedUnit.volumeRecords.length > 0 && (
                    <div className="space-y-2">
                      <h4 className="font-bold text-slate-900">آمار حجم عملیات ثبت‌شده ({toPersianDigits(selectedUnit.volumeRecords.length)} مورد):</h4>
                      <div className="overflow-x-auto border border-slate-200 rounded-xl">
                        <table className="w-full text-right">
                          <thead className="bg-slate-50 border-b border-slate-200 font-bold text-slate-700">
                            <tr>
                              <th className="p-2.5">دوره</th>
                              <th className="p-2.5">عملیات / شاخص</th>
                              <th className="p-2.5">حجم محقق‌شده</th>
                              <th className="p-2.5">هدف ماه</th>
                              <th className="p-2.5">وضعیت</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-slate-100">
                            {selectedUnit.volumeRecords.map((v) => (
                              <tr key={v.id}>
                                <td className="p-2.5 font-bold persian-num">{getPeriodLabel(v.period)}</td>
                                <td className="p-2.5 font-bold">{v.metricTitle || v.activityType}</td>
                                <td className="p-2.5 font-bold text-emerald-700 persian-num">{toPersianDigits(v.volumeValue)} {v.unitLabel}</td>
                                <td className="p-2.5 persian-num">{toPersianDigits(v.targetVolume)} {v.unitLabel}</td>
                                <td className="p-2.5">{v.status || '—'}</td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    </div>
                  )}

                  {selectedUnit.machineryRecords.length > 0 && (
                    <div className="space-y-2">
                      <h4 className="font-bold text-slate-900">ماشین‌آلات مستقر یا مرتبط با واحد ({toPersianDigits(selectedUnit.machineryRecords.length)} دستگاه):</h4>
                      <div className="overflow-x-auto border border-slate-200 rounded-xl">
                        <table className="w-full text-right">
                          <thead className="bg-slate-50 border-b border-slate-200 font-bold text-slate-700">
                            <tr>
                              <th className="p-2.5">کد</th>
                              <th className="p-2.5">نام دستگاه</th>
                              <th className="p-2.5">وضعیت</th>
                              <th className="p-2.5">شرح تعمیر / خرابی</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-slate-100">
                            {selectedUnit.machineryRecords.map((m) => (
                              <tr key={m.id}>
                                <td className="p-2.5 font-bold persian-num">{toPersianDigits(m.machineCode)}</td>
                                <td className="p-2.5 font-bold">{m.machineName}</td>
                                <td className="p-2.5 font-bold">{m.status}</td>
                                <td className="p-2.5">{m.issueDescription || '—'}</td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    </div>
                  )}
                </div>
              )}

              {drillTab === 'summary' && (
                <div className="space-y-3.5 persian-num">
                  <div className="p-4 rounded-xl bg-indigo-50/70 border border-indigo-200 flex flex-wrap items-center justify-between gap-3">
                    <div>
                      <span className="text-[11px] font-bold text-indigo-800 block">شاخص کل عملکرد و رتبه‌بندی مدیریتی واحد</span>
                      <div className="flex items-center gap-2.5 mt-1">
                        <span className="text-2xl font-black text-indigo-950">{toPersianDigits(selectedUnit.performanceIndex)}</span>
                        <span className="text-xs text-indigo-700 font-bold">از ۱۰۰ امتیاز</span>
                        <span className={`px-2.5 py-0.5 rounded-lg border text-[11px] font-bold ${getStatusBadgeStyle(selectedUnit.statusLevel)}`}>
                          {selectedUnit.statusLevel}
                        </span>
                      </div>
                    </div>
                    <div className="flex flex-wrap items-center gap-4 text-[11px] text-slate-700">
                      <span>
                        گزارش‌های واحد: <b className="text-indigo-800">{toPersianDigits(selectedUnit.unitReportsCount)} مورد</b>
                        {selectedUnit.unitReportsTargetSum > 0 && ` (تحقق ${toPersianDigits(selectedUnit.unitReportsAchievementPct.toFixed(1))}٪)`}
                      </span>
                      <span>
                        ناوگان: <b>{toPersianDigits(selectedUnit.readyMachineryCount)} آماده / {toPersianDigits(selectedUnit.brokenMachineryCount)} متوقف</b>
                        {selectedUnit.fleetTotal > 0 && ` (${toPersianDigits(selectedUnit.fleetReadinessPct.toFixed(0))}٪)`}
                      </span>
                    </div>
                  </div>
                  {selectedUnit.workHighlights.length > 0 && (
                    <div className="p-3.5 rounded-xl bg-white border border-slate-200 space-y-1.5">
                      <span className="text-[11px] font-bold text-slate-900 block">خلاصه کارها و فعالیت‌های گزارش‌شده این واحد برای مدیرعامل:</span>
                      <ul className="space-y-1 text-[11px] text-slate-700">
                        {selectedUnit.workHighlights.map((wh, idx) => (
                          <li key={idx}>• {wh}</li>
                        ))}
                      </ul>
                    </div>
                  )}
                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3.5">
                    <div className="p-4 rounded-xl bg-slate-50 border border-slate-200 space-y-1">
                      <span className="text-slate-500 flex items-center gap-1.5"><Users className="w-4 h-4 text-indigo-600" />نیروی انسانی کارگزینی</span>
                      <div className="text-lg font-extrabold text-slate-900">{toPersianDigits(selectedUnit.personnelCount)} نفر</div>
                      <div className="text-[11px] text-slate-600">{toPersianDigits(selectedUnit.activeCount)} شاغل فعال</div>
                    </div>
                    <div className="p-4 rounded-xl bg-emerald-50 border border-emerald-200 space-y-1">
                      <span className="text-emerald-800 flex items-center gap-1.5"><Wallet className="w-4 h-4" />جمع خالص پرداختی حقوق</span>
                      <div className="text-lg font-extrabold text-emerald-950">{formatRial(selectedUnit.totalNetPayroll)}</div>
                      <div className="text-[11px] text-emerald-800">
                        سرانه: {formatRial(selectedUnit.avgNetPayroll)} · رشد: {formatSignedPct(selectedUnit.payrollGrowthPct)}
                      </div>
                    </div>
                    <div className="p-4 rounded-xl bg-teal-50 border border-teal-200 space-y-1">
                      <span className="text-teal-800 flex items-center gap-1.5"><TrendingUp className="w-4 h-4" />بودجه کارانه و اضافه‌کاری</span>
                      <div className="text-lg font-extrabold text-teal-950">{formatRial(selectedUnit.totalKaraneh)}</div>
                      <div className="text-[11px] text-teal-800">
                        اضافه‌کار: {formatRial(selectedUnit.overtimeCost)} · رشد: {formatSignedPct(selectedUnit.karanehGrowthPct)}
                      </div>
                    </div>
                    <div className="p-4 rounded-xl bg-amber-50 border border-amber-200 space-y-1">
                      <span className="text-amber-800 flex items-center gap-1.5"><FileCheck className="w-4 h-4" />تعهدات و تضامین پرسنل واحد</span>
                      <div className="text-lg font-extrabold text-amber-950">{formatRial(selectedUnit.commitmentsAmount)}</div>
                      <div className="text-[11px] text-amber-800">{toPersianDigits(selectedUnit.commitmentsCount)} فقره تعهد ثبت‌شده</div>
                    </div>
                    <div className="p-4 rounded-xl bg-rose-50 border border-rose-200 space-y-1">
                      <span className="text-rose-800 flex items-center gap-1.5"><HeartHandshake className="w-4 h-4" />بستگان و افراد تحت تکفل</span>
                      <div className="text-lg font-extrabold text-rose-950">{toPersianDigits(selectedUnit.relativesCount)} نفر</div>
                      <div className="text-[11px] text-rose-800">ثبت‌شده در پرونده پرسنل واحد</div>
                    </div>
                    <div className="p-4 rounded-xl bg-violet-50 border border-violet-200 space-y-1">
                      <span className="text-violet-800 flex items-center gap-1.5"><Pickaxe className="w-4 h-4" />طبقه‌بندی مشاغل معدنی</span>
                      <div className="text-lg font-extrabold text-violet-950">{toPersianDigits(selectedUnit.classificationsCount)} پرونده</div>
                      <div className="text-[11px] text-violet-800">سوابق ۱۸ ستونی ثبت‌شده</div>
                    </div>
                  </div>
                </div>
              )}

              {drillTab === 'personnel' && (
                selectedUnit.personnel.length === 0 ? (
                  <div className="p-8 text-center text-slate-500 bg-slate-50 rounded-xl">پرسنلی در این واحد ثبت نشده است.</div>
                ) : (
                  <div className="overflow-x-auto border border-slate-200 rounded-xl">
                    <table className="w-full text-right">
                      <thead className="bg-slate-50 border-b border-slate-200 font-bold text-slate-700">
                        <tr>
                          <th className="p-2.5">کد پرسنلی</th>
                          <th className="p-2.5">نام و نام خانوادگی</th>
                          <th className="p-2.5">کد ملی</th>
                          <th className="p-2.5">شغل / پست</th>
                          <th className="p-2.5">محل خدمت</th>
                          <th className="p-2.5">بستگان</th>
                          <th className="p-2.5">وضعیت</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {selectedUnit.personnel.map(p => (
                          <tr key={p.id} className="hover:bg-slate-50">
                            <td className="p-2.5 font-bold text-indigo-700 persian-num">{toPersianDigits(p.personnelCode)}</td>
                            <td className="p-2.5 font-bold">{p.fullName}</td>
                            <td className="p-2.5 persian-num">{toPersianDigits(p.nationalId)}</td>
                            <td className="p-2.5">{p.jobTitle || '—'} / {p.position}</td>
                            <td className="p-2.5">{p.workLocation || p.department}</td>
                            <td className="p-2.5 persian-num">{toPersianDigits((p.relatives || []).length)} نفر</td>
                            <td className="p-2.5">{p.status}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )
              )}

              {drillTab === 'payroll' && (
                selectedUnit.payrollRecords.length === 0 ? (
                  <div className="p-8 text-center text-slate-500 bg-slate-50 rounded-xl">فیش حقوقی در دوره فعال برای این واحد ثبت نشده است.</div>
                ) : (
                  <div className="overflow-x-auto border border-slate-200 rounded-xl">
                    <table className="w-full text-right">
                      <thead className="bg-slate-50 border-b border-slate-200 font-bold text-slate-700">
                        <tr>
                          <th className="p-2.5">کد پرسنلی</th>
                          <th className="p-2.5">نام و نام خانوادگی</th>
                          <th className="p-2.5">پست</th>
                          <th className="p-2.5">جمع مزایا</th>
                          <th className="p-2.5">اضافه‌کار</th>
                          <th className="p-2.5">جمع کسور</th>
                          <th className="p-2.5">خالص پرداختی</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {selectedUnit.payrollRecords.map(r => (
                          <tr key={r.id} className="hover:bg-slate-50">
                            <td className="p-2.5 font-bold text-indigo-700 persian-num">{toPersianDigits(r.personnelCode)}</td>
                            <td className="p-2.5 font-bold">{r.fullName}</td>
                            <td className="p-2.5">{r.position || r.jobTitle || '—'}</td>
                            <td className="p-2.5 persian-num">{formatRial(r.totalBenefits)}</td>
                            <td className="p-2.5 persian-num text-amber-700">{formatRial(r.overtimeAmount)}</td>
                            <td className="p-2.5 persian-num text-rose-700">{formatRial(r.totalDeductions)}</td>
                            <td className="p-2.5 font-bold persian-num text-emerald-700">{formatRial(r.netPayable)}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )
              )}

              {drillTab === 'karaneh' && (
                selectedUnit.karanehRecords.length === 0 ? (
                  <div className="p-8 text-center text-slate-500 bg-slate-50 rounded-xl">رکورد کارانه در دوره فعال برای این واحد ثبت نشده است.</div>
                ) : (
                  <div className="overflow-x-auto border border-slate-200 rounded-xl">
                    <table className="w-full text-right">
                      <thead className="bg-slate-50 border-b border-slate-200 font-bold text-slate-700">
                        <tr>
                          <th className="p-2.5">کد پرسنلی</th>
                          <th className="p-2.5">نام و نام خانوادگی</th>
                          <th className="p-2.5">پست</th>
                          <th className="p-2.5">کارانه پایه</th>
                          <th className="p-2.5">کارانه نهایی</th>
                          <th className="p-2.5">توضیحات</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {selectedUnit.karanehRecords.map(k => (
                          <tr key={k.id} className="hover:bg-slate-50">
                            <td className="p-2.5 font-bold text-indigo-700 persian-num">{toPersianDigits(k.personnelCode)}</td>
                            <td className="p-2.5 font-bold">{k.fullName}</td>
                            <td className="p-2.5">{k.position || '—'}</td>
                            <td className="p-2.5 persian-num">{formatRial(k.baseKaraneh)}</td>
                            <td className="p-2.5 font-bold persian-num text-teal-700">{formatRial(k.finalKaraneh)}</td>
                            <td className="p-2.5 text-slate-600">{k.notes || '—'}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )
              )}

              {drillTab === 'commitments' && (
                selectedUnit.commitments.length === 0 ? (
                  <div className="p-8 text-center text-slate-500 bg-slate-50 rounded-xl">تعهد یا تضمینی برای پرسنل این واحد ثبت نشده است.</div>
                ) : (
                  <div className="overflow-x-auto border border-slate-200 rounded-xl">
                    <table className="w-full text-right">
                      <thead className="bg-slate-50 border-b border-slate-200 font-bold text-slate-700">
                        <tr>
                          <th className="p-2.5">کد پرسنلی</th>
                          <th className="p-2.5">نام پرسنل</th>
                          <th className="p-2.5">نوع تعهد</th>
                          <th className="p-2.5">مبلغ فعلی</th>
                          <th className="p-2.5">سقف مجاز</th>
                          <th className="p-2.5">سررسید</th>
                          <th className="p-2.5">وضعیت</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {selectedUnit.commitments.map(c => (
                          <tr key={c.id} className="hover:bg-slate-50">
                            <td className="p-2.5 font-bold text-indigo-700 persian-num">{toPersianDigits(c.personnelCode)}</td>
                            <td className="p-2.5 font-bold">{c.personnelName}</td>
                            <td className="p-2.5">{c.commitmentType}</td>
                            <td className="p-2.5 font-bold persian-num">{formatRial(c.amount)}</td>
                            <td className="p-2.5 persian-num">{formatRial(c.maxAllowedAmount || c.amount)}</td>
                            <td className="p-2.5 persian-num">{toPersianDigits(c.endDate || '—')}</td>
                            <td className="p-2.5">{c.status}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )
              )}
            </div>
          </div>
        </div>
      )}
      {!onOpenPrintModal && (
        <CeoPrintModal
          payload={localPrintPayload}
          onClose={() => setLocalPrintPayload(null)}
        />
      )}
    </div>
  );
});
