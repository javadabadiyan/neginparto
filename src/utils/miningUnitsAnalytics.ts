import {
  Personnel,
  PayrollRecord,
  KaranehRecord,
  PersonnelCommitment,
  JobClassificationRecord,
  MiningVolumeRecord,
  MiningMachineryRecord,
  UnitOperationalReport,
} from '../types';
import { toPersianDigits } from './persian';
import { unitNamesMatch, resolveCanonicalUnitCatalogEntry } from './unitCatalog';
import { getUnitWorkProfile } from './unitWorkTemplates';

export interface MiningUnitCatalogEntry {
  id: string;
  unitName: string;
  category: string;
  keywords: string[];
  description: string;
}

export const MINING_UNITS_CATALOG: MiningUnitCatalogEntry[] = [
  {
    id: 'dispatching',
    unitName: 'واحد دیسپچینگ و کنترل تولید',
    category: 'عملیات اصلی معدن',
    keywords: ['دیسپچینگ', 'ديسپچينگ', 'کنترل تولید', 'کنترل توليد', 'شیفت تولید', 'اعزام ناوگان', 'dispatching'],
    description: 'مانیتورینگ لحظه‌ای سیکل بارگیری و حمل، ثبت آمار حجم استخراج و باطله‌برداری ماهانه و تطبیق برنامه تولید',
  },
  {
    id: 'extraction',
    unitName: 'استخراج و معدن‌کاری',
    category: 'عملیات اصلی معدن',
    keywords: ['استخراج', 'معدن کاری', 'معدن‌کاری', 'بهره برداری', 'بهره‌برداری', 'پله', 'سینه کار', 'سینه كار'],
    description: 'مدیریت پله‌های استخراج، بارگیری کانسنگ، سرپرستی شیفت‌های استخراج و عملیات روباز/زیرزمینی',
  },
  {
    id: 'drilling-blasting',
    unitName: 'حفاری و آتشباری',
    category: 'عملیات اصلی معدن',
    keywords: ['حفاری', 'آتشباری', 'اتشباری', 'انفجار', 'چال', 'دریل'],
    description: 'طراحی الگوی چال‌زنی، عملیات دریل واگن، کنترل مواد ناریه و ایمنی انفجار',
  },
  {
    id: 'workshop',
    unitName: 'تعمیرگاه و ماشین‌آلات سنگین',
    category: 'پشتیبانی فنی و ناوگان',
    keywords: ['تعمیرگاه', 'ماشین آلات', 'ماشین‌آلات', 'ماشين آلات', 'مکانیک', 'مکانيك', 'لودر', 'دامپتراک', 'بلدوزر', 'بیل مکانیکی'],
    description: 'تعمیر و اورهال دامپتراک‌ها، لودرها، بیل‌های مکانیکی، هیدرولیک و آماده‌به‌کار ناوگان معدنی',
  },
  {
    id: 'processing',
    unitName: 'کارخانه فرآوری و سنگ‌شکن',
    category: 'تولید و فرآوری',
    keywords: ['فرآوری', 'فراوری', 'سنگ شکن', 'سنگ‌شکن', 'کارخانه', 'تولید', 'دانه بندی', 'دانه‌بندی', 'تغلیظ', 'کنسانتره'],
    description: 'خطوط سنگ‌شکن اولیه و ثانویه، سرند، آسیاب، کنسانتره و کنترل کیفیت خوراک کارخانه',
  },
  {
    id: 'haulage',
    unitName: 'حمل‌ونقل و ترابری معدنی',
    category: 'عملیات اصلی معدن',
    keywords: ['حمل و نقل', 'حمل‌ونقل', 'ترابری', 'باربری', 'راننده', 'کامیون', 'بایکول', 'باسکول'],
    description: 'حمل کانسنگ و باطله از معدن به کارخانه و دپو، مدیریت رانندگان، باسکول و لجستیک جاده‌ای',
  },
  {
    id: 'maintenance',
    unitName: 'نگهداری و تعمیرات (نت) و تاسیسات',
    category: 'پشتیبانی فنی و ناوگان',
    keywords: ['نگهداری', 'تعمیرات', 'نت', 'تاسیسات', 'تأسيسات', 'برق صنعتی', 'جوشکاری', 'ابزار دقیق'],
    description: 'نگهداری پیشگیرانه (PM) تجهیزات ثابت، پست‌های برق فشار قوی، پمپاژ آب و تاسیسات کارگاهی',
  },
  {
    id: 'geology',
    unitName: 'زمین‌شناسی، اکتشاف و نقشه‌برداری',
    category: 'مهندسی و فنی معدن',
    keywords: ['زمین شناسی', 'زمین‌شناسی', 'اکتشاف', 'نقشه برداری', 'نقشه‌برداری', 'کنترل عیار', 'آزمایشگاه', 'مغزه'],
    description: 'تخمین ذخیره، کنترل عیار سینه کار، نقشه‌برداری توپوگرافی پله‌ها و نمونه برداری مغزه',
  },
  {
    id: 'hse',
    unitName: 'ایمنی، بهداشت و محیط زیست (HSE)',
    category: 'انطباق و ایمنی',
    keywords: ['ایمنی', 'بهداشت', 'محیط زیست', 'hse', 'آتش نشانی', 'طب کار'],
    description: 'پایش ریسک‌های ایمنی معدن، تجهیزات حفاظت فردی، بهداشت حرفه‌ای و استانداردهای زیست‌محیطی',
  },
  {
    id: 'warehouse',
    unitName: 'انبار، تدارکات و بازرگانی',
    category: 'زنجیره تامین و ستاد',
    keywords: ['انبار', 'تدارکات', 'بازرگانی', 'خرید', 'فروش', 'لجستیک', 'قطعات'],
    description: 'انبار قطعات یدکی ماشین‌آلات سنگین، تامین سوخت و ملزومات، سفارشات خرید و فروش محصول',
  },
  {
    id: 'security',
    unitName: 'حراست و انتظامات معدن',
    category: 'انطباق و ایمنی',
    keywords: ['حراست', 'انتظامات', 'نگهبانی', 'کنترل تردد'],
    description: 'کنترل ورود و خروج ماشین‌آلات، حفاظت فیزیکی محوطه معدنی، انبارها و گیت باسکول',
  },
  {
    id: 'it-pmo',
    unitName: 'فناوری اطلاعات و کنترل پروژه',
    category: 'زنجیره تامین و ستاد',
    keywords: ['فناوری اطلاعات', 'فناوري اطلاعات', 'آی تی', 'کامپیوتر', 'شبکه', 'کنترل پروژه', 'برنامه ریزی', 'برنامه‌ریزی', 'سیستم'],
    description: 'زیرساخت شبکه معدن و ستاد، سامانه‌های پایش تولید و باسکول، برنامه‌ریزی و کنترل پیشرفت پروژه',
  },
  {
    id: 'finance-hr',
    unitName: 'امور مالی، اداری و منابع انسانی',
    category: 'زنجیره تامین و ستاد',
    keywords: ['مالی', 'حسابداری', 'اداری', 'منابع انسانی', 'کارگزینی', 'حقوق', 'بودجه', 'پشتیبانی اداری'],
    description: 'مدیریت بودجه و نقدینگی معدن، حسابداری بهای تمام‌شده، حقوق و دستمزد و امور اداری پرسنل',
  },
];

export interface AggregatedMiningUnit {
  id: string;
  unitName: string;
  category: string;
  description: string;
  isStandardCatalog: boolean;
  personnel: Personnel[];
  payrollRecords: PayrollRecord[];
  karanehRecords: KaranehRecord[];
  commitments: PersonnelCommitment[];
  classifications: JobClassificationRecord[];
  volumeRecords: MiningVolumeRecord[];
  machineryRecords: MiningMachineryRecord[];
  unitReports: UnitOperationalReport[];
  personnelCount: number;
  activeCount: number;
  relativesCount: number;
  payrollCount: number;
  totalNetPayroll: number;
  prevTotalNetPayroll: number;
  payrollGrowthPct: number;
  totalBenefits: number;
  overtimeCost: number;
  totalKaraneh: number;
  prevTotalKaraneh: number;
  karanehGrowthPct: number;
  totalOperationalCost: number;
  costPerCapita: number;
  avgNetPayroll: number;
  commitmentsCount: number;
  commitmentsAmount: number;
  classificationsCount: number;
  totalVolumeCurr: number;
  totalVolumePrev: number;
  totalVolumeTarget: number;
  volumeGrowthPct: number;
  volumeAchievementPct: number;
  readyMachineryCount: number;
  brokenMachineryCount: number;
  fleetTotal: number;
  fleetReadinessPct: number;
  unitReportsCount: number;
  unitReportsActualSum: number;
  unitReportsPrevSum: number;
  unitReportsTargetSum: number;
  unitReportsGrowthPct: number;
  unitReportsAchievementPct: number;
  performanceIndex: number;
  statusLevel: 'عالی' | 'مطلوب' | 'نیازمند پیگیری' | 'بدون داده';
  netMillion: number;
  karanehMillion: number;
  overtimeMillion: number;
  isFromKaraneh: boolean;
  workHighlights: string[];
}

const normalizeMatchText = (val?: string) =>
  String(val || '')
    .replace(/\u200c/g, ' ')
    .replace(/[يی]/g, 'ی')
    .replace(/[كک]/g, 'ک')
    .trim()
    .toLowerCase();

const PREPARED_CATALOG = MINING_UNITS_CATALOG.map((unit) => ({
  unit,
  normalizedKeywords: unit.keywords.map((kw) => normalizeMatchText(kw)),
}));

export function resolveMiningUnitCatalog(
  department?: string,
  workLocation?: string,
  jobTitle?: string
): MiningUnitCatalogEntry | null {
  const rawFields = [department, workLocation, jobTitle].filter(Boolean) as string[];
  for (const field of rawFields) {
    const direct = MINING_UNITS_CATALOG.find((unit) => unitNamesMatch(unit.unitName, field));
    if (direct) return direct;
  }
  const combined = normalizeMatchText(`${department || ''} ${workLocation || ''} ${jobTitle || ''}`);
  if (!combined) return null;
  for (const { unit, normalizedKeywords } of PREPARED_CATALOG) {
    if (normalizedKeywords.some((kw) => combined.includes(kw))) {
      return unit;
    }
  }
  return null;
}

const createEmptyUnitBucket = (
  id: string,
  unitName: string,
  category: string,
  description: string,
  isStandardCatalog: boolean
): AggregatedMiningUnit => ({
  id,
  unitName,
  category,
  description,
  isStandardCatalog,
  personnel: [],
  payrollRecords: [],
  karanehRecords: [],
  commitments: [],
  classifications: [],
  volumeRecords: [],
  machineryRecords: [],
  unitReports: [],
  personnelCount: 0,
  activeCount: 0,
  relativesCount: 0,
  payrollCount: 0,
  totalNetPayroll: 0,
  prevTotalNetPayroll: 0,
  payrollGrowthPct: 0,
  totalBenefits: 0,
  overtimeCost: 0,
  totalKaraneh: 0,
  prevTotalKaraneh: 0,
  karanehGrowthPct: 0,
  totalOperationalCost: 0,
  costPerCapita: 0,
  avgNetPayroll: 0,
  commitmentsCount: 0,
  commitmentsAmount: 0,
  classificationsCount: 0,
  totalVolumeCurr: 0,
  totalVolumePrev: 0,
  totalVolumeTarget: 0,
  volumeGrowthPct: 0,
  volumeAchievementPct: 0,
  readyMachineryCount: 0,
  brokenMachineryCount: 0,
  fleetTotal: 0,
  fleetReadinessPct: 0,
  unitReportsCount: 0,
  unitReportsActualSum: 0,
  unitReportsPrevSum: 0,
  unitReportsTargetSum: 0,
  unitReportsGrowthPct: 0,
  unitReportsAchievementPct: 0,
  performanceIndex: 0,
  statusLevel: 'بدون داده',
  netMillion: 0,
  karanehMillion: 0,
  overtimeMillion: 0,
  isFromKaraneh: false,
  workHighlights: [],
});

export function buildMiningUnitsBreakdown(params: {
  personnel: Personnel[];
  currPayrollRecords: PayrollRecord[];
  prevPayrollRecords?: PayrollRecord[];
  currKaranehRecords: KaranehRecord[];
  prevKaranehRecords?: KaranehRecord[];
  commitments: PersonnelCommitment[];
  classifications: JobClassificationRecord[];
  miningVolumes?: MiningVolumeRecord[];
  miningMachinery?: MiningMachineryRecord[];
  unitReports?: UnitOperationalReport[];
}): AggregatedMiningUnit[] {
  const {
    personnel,
    currPayrollRecords,
    prevPayrollRecords = [],
    currKaranehRecords,
    prevKaranehRecords = [],
    commitments,
    classifications,
    miningVolumes = [],
    miningMachinery = [],
    unitReports = [],
  } = params;

  const map = new Map<string, AggregatedMiningUnit>();

  MINING_UNITS_CATALOG.forEach((cat) => {
    map.set(cat.id, createEmptyUnitBucket(cat.id, cat.unitName, cat.category, cat.description, true));
  });

  const ensureDynamicUnit = (deptName: string): AggregatedMiningUnit => {
    const cleanName = deptName.trim();
    const key = `custom:${normalizeMatchText(cleanName)}`;
    if (!map.has(key)) {
      const profile = getUnitWorkProfile(cleanName);
      map.set(
        key,
        createEmptyUnitBucket(
          key,
          cleanName,
          profile.category || 'واحد اختصاصی ثبت‌شده در کارانه و پایگاه داده',
          profile.dutySummary,
          false
        )
      );
    }
    return map.get(key)!;
  };

  // Preserve distinct Karaneh / unit-report department names so they are never swallowed into broad generic buckets
  const explicitDynamicNorms = new Map<string, string>();
  const seenKaranehDept = new Set<string>();
  const registerExplicitDept = (raw?: string) => {
    const clean = String(raw || '').trim();
    if (!clean || seenKaranehDept.has(clean)) return;
    seenKaranehDept.add(clean);
    if (resolveCanonicalUnitCatalogEntry(clean)) return;
    const norm = normalizeMatchText(clean);
    if (norm && !explicitDynamicNorms.has(norm)) {
      explicitDynamicNorms.set(norm, clean);
      ensureDynamicUnit(clean);
    }
  };
  for (let i = 0; i < currKaranehRecords.length; i++) registerExplicitDept(currKaranehRecords[i].department);
  for (let i = 0; i < prevKaranehRecords.length; i++) registerExplicitDept(prevKaranehRecords[i].department);
  for (let i = 0; i < unitReports.length; i++) registerExplicitDept(unitReports[i].unitName);

  // Per-call resolution cache converts thousands of O(14 * regex) lookups into O(1) Map hits
  const bucketCache = new Map<string, AggregatedMiningUnit | null>();
  const resolveBucket = (dept?: string, loc?: string, job?: string): AggregatedMiningUnit | null => {
    const cacheKey = `${dept || ''}\x00${loc || ''}\x00${job || ''}`;
    if (bucketCache.has(cacheKey)) {
      return bucketCache.get(cacheKey)!;
    }

    let resolved: AggregatedMiningUnit | null = null;
    const cleanDept = String(dept || '').trim();
    if (cleanDept) {
      const canonical = resolveCanonicalUnitCatalogEntry(cleanDept);
      if (canonical && map.has(canonical.id)) {
        resolved = map.get(canonical.id)!;
      } else {
        const dynNorm = normalizeMatchText(cleanDept);
        if (explicitDynamicNorms.has(dynNorm)) {
          resolved = ensureDynamicUnit(explicitDynamicNorms.get(dynNorm)!);
        }
      }
    }
    if (!resolved) {
      const matched = resolveMiningUnitCatalog(dept, loc, job);
      if (matched) {
        resolved = map.get(matched.id)!;
      } else {
        const fallbackName = (dept || loc || '').trim();
        if (fallbackName) {
          resolved = ensureDynamicUnit(fallbackName);
        }
      }
    }

    bucketCache.set(cacheKey, resolved);
    return resolved;
  };

  const personnelByCode = new Map<string, Personnel>();
  for (let i = 0; i < personnel.length; i++) {
    const p = personnel[i];
    if (p.personnelCode) personnelByCode.set(String(p.personnelCode).trim(), p);
    const bucket = resolveBucket(p.department, p.workLocation, p.jobTitle || p.position);
    if (bucket) {
      bucket.personnel.push(p);
      bucket.personnelCount += 1;
      if (p.status === 'فعال') bucket.activeCount += 1;
      bucket.relativesCount += Array.isArray(p.relatives) ? p.relatives.length : 0;
    }
  }

  for (let i = 0; i < currPayrollRecords.length; i++) {
    const r = currPayrollRecords[i];
    const linkedP = personnelByCode.get(String(r.personnelCode || '').trim());
    const bucket = resolveBucket(
      r.department || linkedP?.department,
      r.workLocation || linkedP?.workLocation,
      r.jobTitle || r.position
    );
    if (bucket) {
      bucket.payrollRecords.push(r);
      bucket.payrollCount += 1;
      bucket.totalNetPayroll += Number(r.netPayable || 0);
      bucket.totalBenefits += Number(r.totalBenefits || 0);
      bucket.overtimeCost += Number(r.overtimeAmount || 0);
    }
  }

  for (let i = 0; i < prevPayrollRecords.length; i++) {
    const r = prevPayrollRecords[i];
    const linkedP = personnelByCode.get(String(r.personnelCode || '').trim());
    const bucket = resolveBucket(
      r.department || linkedP?.department,
      r.workLocation || linkedP?.workLocation,
      r.jobTitle || r.position
    );
    if (bucket) {
      bucket.prevTotalNetPayroll += Number(r.netPayable || 0);
    }
  }

  for (let i = 0; i < currKaranehRecords.length; i++) {
    const k = currKaranehRecords[i];
    const linkedP = personnelByCode.get(String(k.personnelCode || '').trim());
    const bucket = resolveBucket(
      k.department || linkedP?.department,
      linkedP?.workLocation,
      k.position || linkedP?.jobTitle
    );
    if (bucket) {
      bucket.karanehRecords.push(k);
      bucket.totalKaraneh += Number(k.finalKaraneh || 0);
    }
  }

  for (let i = 0; i < prevKaranehRecords.length; i++) {
    const k = prevKaranehRecords[i];
    const linkedP = personnelByCode.get(String(k.personnelCode || '').trim());
    const bucket = resolveBucket(
      k.department || linkedP?.department,
      linkedP?.workLocation,
      k.position || linkedP?.jobTitle
    );
    if (bucket) {
      bucket.prevTotalKaraneh += Number(k.finalKaraneh || 0);
    }
  }

  for (let i = 0; i < commitments.length; i++) {
    const c = commitments[i];
    const linkedP = personnelByCode.get(String(c.personnelCode || '').trim());
    if (!linkedP) continue;
    const bucket = resolveBucket(linkedP.department, linkedP.workLocation, linkedP.jobTitle || linkedP.position);
    if (bucket) {
      bucket.commitments.push(c);
      bucket.commitmentsCount += 1;
      bucket.commitmentsAmount += Number(c.amount || 0);
    }
  }

  for (let i = 0; i < classifications.length; i++) {
    const jc = classifications[i];
    const bucket = resolveBucket(jc.department, jc.workLocation, jc.jobTitle || jc.position);
    if (bucket) {
      bucket.classifications.push(jc);
      bucket.classificationsCount += 1;
    }
  }

  const sortedVolPeriods = Array.from(new Set(miningVolumes.map((v) => v.period).filter(Boolean))).sort((a, b) =>
    b.localeCompare(a)
  );
  const latestVolPeriod = sortedVolPeriods[0] || '';
  const prevVolPeriod = sortedVolPeriods[1] || '';

  for (let i = 0; i < miningVolumes.length; i++) {
    const v = miningVolumes[i];
    const bucket = resolveBucket(v.unitName, '', v.activityType);
    if (bucket) {
      bucket.volumeRecords.push(v);
      if (!latestVolPeriod || v.period === latestVolPeriod) {
        bucket.totalVolumeCurr += Number(v.volumeValue || 0);
        bucket.totalVolumeTarget += Number(v.targetVolume || 0);
      } else if (prevVolPeriod && v.period === prevVolPeriod) {
        bucket.totalVolumePrev += Number(v.volumeValue || 0);
      }
    }
  }

  for (let i = 0; i < miningMachinery.length; i++) {
    const m = miningMachinery[i];
    const bucket = resolveBucket(m.unitName, '', m.machineType);
    if (bucket) {
      bucket.machineryRecords.push(m);
      if (m.status === 'آماده به کار') bucket.readyMachineryCount += 1;
      else bucket.brokenMachineryCount += 1;
    }
  }

  for (let i = 0; i < unitReports.length; i++) {
    const ur = unitReports[i];
    const bucket = resolveBucket(ur.unitName, '', ur.reportCategory);
    if (bucket) {
      bucket.unitReports.push(ur);
      bucket.unitReportsCount += 1;
      bucket.unitReportsActualSum += Number(ur.actualValue || 0);
      bucket.unitReportsPrevSum += Number(ur.previousValue || 0);
      bucket.unitReportsTargetSum += Number(ur.targetValue || 0);
    }
  }

  return Array.from(map.values())
    .map((u) => {
      const payrollGrowthPct =
        u.prevTotalNetPayroll > 0 ? ((u.totalNetPayroll - u.prevTotalNetPayroll) / u.prevTotalNetPayroll) * 100 : 0;
      const karanehGrowthPct =
        u.prevTotalKaraneh > 0 ? ((u.totalKaraneh - u.prevTotalKaraneh) / u.prevTotalKaraneh) * 100 : 0;
      const totalOperationalCost = u.totalNetPayroll + u.totalKaraneh;
      const headcountRef = Math.max(u.personnelCount, u.payrollCount, u.karanehRecords.length);
      const costPerCapita = headcountRef > 0 ? Math.round(totalOperationalCost / headcountRef) : 0;
      const volumeGrowthPct =
        u.totalVolumePrev > 0 ? ((u.totalVolumeCurr - u.totalVolumePrev) / u.totalVolumePrev) * 100 : 0;
      const volumeAchievementPct =
        u.totalVolumeTarget > 0 ? (u.totalVolumeCurr / u.totalVolumeTarget) * 100 : 0;
      const unitReportsGrowthPct =
        u.unitReportsPrevSum > 0
          ? ((u.unitReportsActualSum - u.unitReportsPrevSum) / u.unitReportsPrevSum) * 100
          : 0;
      const unitReportsAchievementPct =
        u.unitReportsTargetSum > 0 ? (u.unitReportsActualSum / u.unitReportsTargetSum) * 100 : 0;
      const fleetTotal = u.readyMachineryCount + u.brokenMachineryCount;
      const fleetReadinessPct = fleetTotal > 0 ? (u.readyMachineryCount / fleetTotal) * 100 : 0;

      const hasAnyData =
        u.personnelCount > 0 ||
        u.payrollCount > 0 ||
        u.karanehRecords.length > 0 ||
        u.classificationsCount > 0 ||
        u.unitReportsCount > 0 ||
        u.volumeRecords.length > 0 ||
        fleetTotal > 0;

      let weightedSum = 0;
      let weightTotal = 0;

      if (u.unitReportsCount > 0) {
        const repScore =
          u.unitReportsTargetSum > 0
            ? Math.min(100, Math.max(0, unitReportsAchievementPct))
            : u.unitReportsPrevSum > 0
            ? Math.min(100, Math.max(35, 75 + unitReportsGrowthPct * 0.5))
            : 80;
        weightedSum += repScore * 30;
        weightTotal += 30;
      }

      if (u.volumeRecords.length > 0) {
        const volScore =
          u.totalVolumeTarget > 0
            ? Math.min(100, Math.max(0, volumeAchievementPct))
            : u.totalVolumePrev > 0
            ? Math.min(100, Math.max(35, 75 + volumeGrowthPct * 0.5))
            : 82;
        weightedSum += volScore * 30;
        weightTotal += 30;
      }

      if (fleetTotal > 0) {
        weightedSum += fleetReadinessPct * 25;
        weightTotal += 25;
      }

      if (u.personnelCount > 0) {
        const activeRatio = (u.activeCount / u.personnelCount) * 100;
        weightedSum += Math.min(100, Math.max(40, activeRatio)) * 15;
        weightTotal += 15;
      } else if (u.payrollCount > 0 || u.karanehRecords.length > 0) {
        weightedSum += 82 * 15;
        weightTotal += 15;
      }

      const performanceIndex = !hasAnyData
        ? 0
        : weightTotal > 0
        ? Math.round(weightedSum / weightTotal)
        : 75;

      const statusLevel: AggregatedMiningUnit['statusLevel'] = !hasAnyData
        ? 'بدون داده'
        : performanceIndex >= 85
        ? 'عالی'
        : performanceIndex >= 65
        ? 'مطلوب'
        : 'نیازمند پیگیری';

      const workHighlights: string[] = [];
      u.unitReports.slice(0, 3).forEach((ur) => {
        const snippet = ur.notes?.trim()
          ? `${ur.metricName}: ${ur.notes.trim()}`
          : `${ur.metricName} (${toPersianDigits(ur.actualValue)} ${ur.unitLabel || ''})`;
        if (snippet && !workHighlights.includes(snippet)) workHighlights.push(snippet);
      });
      if (workHighlights.length < 3) {
        u.volumeRecords.slice(0, 2).forEach((v) => {
          const snippet = `${v.activityType} - ${v.metricTitle} (${toPersianDigits(v.volumeValue)} ${v.unitLabel})`;
          if (!workHighlights.includes(snippet)) workHighlights.push(snippet);
        });
      }
      if (workHighlights.length < 3 && u.machineryRecords.length > 0) {
        const broken = u.machineryRecords.filter((m) => m.status !== 'آماده به کار');
        if (broken.length > 0) {
          workHighlights.push(`تعمیر و نگهداری ${toPersianDigits(broken.length)} دستگاه (${broken[0].machineName})`);
        } else {
          workHighlights.push(`تامین ${toPersianDigits(u.readyMachineryCount)} دستگاه آماده به‌کار`);
        }
      }

      return {
        ...u,
        payrollGrowthPct,
        karanehGrowthPct,
        totalOperationalCost,
        costPerCapita,
        volumeGrowthPct,
        volumeAchievementPct,
        unitReportsGrowthPct,
        unitReportsAchievementPct,
        fleetTotal,
        fleetReadinessPct,
        performanceIndex,
        statusLevel,
        avgNetPayroll: u.payrollCount > 0 ? Math.round(u.totalNetPayroll / u.payrollCount) : 0,
        netMillion: Number((u.totalNetPayroll / 1_000_000).toFixed(1)),
        karanehMillion: Number((u.totalKaraneh / 1_000_000).toFixed(1)),
        overtimeMillion: Number((u.overtimeCost / 1_000_000).toFixed(1)),
        isFromKaraneh: u.karanehRecords.length > 0 || u.prevTotalKaraneh > 0,
        workHighlights,
      };
    })
    .sort((a, b) => {
      const aActivity =
        a.performanceIndex * 10000 +
        a.totalOperationalCost +
        a.personnelCount * 1000 +
        a.unitReportsCount * 500 +
        a.volumeRecords.length * 500;
      const bActivity =
        b.performanceIndex * 10000 +
        b.totalOperationalCost +
        b.personnelCount * 1000 +
        b.unitReportsCount * 500 +
        b.volumeRecords.length * 500;
      return bActivity - aActivity;
    });
}
