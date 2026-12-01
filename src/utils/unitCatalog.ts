import { UserPermissions } from '../types';
import { getUnitWorkProfile } from './unitWorkTemplates';

export type UnitOperationsMode = 'dispatching' | 'workshop' | 'report';

export interface UnitCatalogEntry {
  id: string;
  unitName: string;
  shortTitle: string;
  category: string;
  description: string;
  mode: UnitOperationsMode;
  isFromKaraneh?: boolean;
}

export const UNIT_TAB_PREFIX = 'unit-ops:';
export const UNIT_ALL_TAB_ID = 'unit-ops:all';

export const DISPATCHING_UNIT_NAME = 'واحد دیسپچینگ و کنترل تولید';
export const WORKSHOP_UNIT_NAME = 'تعمیرگاه و ماشین‌آلات سنگین';

export const UNIT_OPERATIONS_CATALOG: UnitCatalogEntry[] = [
  {
    id: 'dispatching',
    unitName: DISPATCHING_UNIT_NAME,
    shortTitle: 'دیسپچینگ و کنترل تولید',
    category: 'عملیات اصلی معدن',
    description:
      'ثبت آمار حجم استخراج، باطله‌برداری، حمل و خردایش با مقایسه خودکار ماه جاری در برابر ماه قبل و نمودار روند ماهانه.',
    mode: 'dispatching',
  },
  {
    id: 'workshop',
    unitName: WORKSHOP_UNIT_NAME,
    shortTitle: 'تعمیرگاه و ماشین‌آلات',
    category: 'پشتیبانی فنی و ناوگان',
    description:
      'مدیریت وضعیت آماده‌به‌کار ناوگان سنگین، توقفات تعمیرگاه، انتظار قطعه و سرویس‌های دوره‌ای ماشین‌آلات.',
    mode: 'workshop',
  },
  {
    id: 'extraction',
    unitName: 'استخراج و معدن‌کاری',
    shortTitle: 'استخراج و معدن‌کاری',
    category: 'عملیات اصلی معدن',
    description: 'مدیریت پله‌های استخراج، بارگیری کانسنگ، سرپرستی شیفت‌های استخراج و عملیات روباز/زیرزمینی',
    mode: 'report',
  },
  {
    id: 'drilling-blasting',
    unitName: 'حفاری و آتشباری',
    shortTitle: 'حفاری و آتشباری',
    category: 'عملیات اصلی معدن',
    description: 'طراحی الگوی چال‌زنی، عملیات دریل واگن، کنترل مواد ناریه و ایمنی انفجار',
    mode: 'report',
  },
  {
    id: 'processing',
    unitName: 'کارخانه فرآوری و سنگ‌شکن',
    shortTitle: 'فرآوری و سنگ‌شکن',
    category: 'تولید و فرآوری',
    description: 'خطوط سنگ‌شکن اولیه و ثانویه، سرند، آسیاب، کنسانتره و کنترل کیفیت خوراک کارخانه',
    mode: 'report',
  },
  {
    id: 'haulage',
    unitName: 'حمل‌ونقل و ترابری معدنی',
    shortTitle: 'حمل‌ونقل و ترابری',
    category: 'عملیات اصلی معدن',
    description: 'حمل کانسنگ و باطله از معدن به کارخانه و دپو، مدیریت رانندگان، باسکول و لجستیک جاده‌ای',
    mode: 'report',
  },
  {
    id: 'maintenance',
    unitName: 'نگهداری و تعمیرات (نت) و تاسیسات',
    shortTitle: 'نگهداری و تعمیرات (نت)',
    category: 'پشتیبانی فنی و ناوگان',
    description: 'نگهداری پیشگیرانه (PM) تجهیزات ثابت، پست‌های برق فشار قوی، پمپاژ آب و تاسیسات کارگاهی',
    mode: 'report',
  },
  {
    id: 'geology',
    unitName: 'زمین‌شناسی، اکتشاف و نقشه‌برداری',
    shortTitle: 'زمین‌شناسی و نقشه‌برداری',
    category: 'مهندسی و فنی معدن',
    description: 'تخمین ذخیره، کنترل عیار سینه کار، نقشه‌برداری توپوگرافی پله‌ها و نمونه‌برداری مغزه',
    mode: 'report',
  },
  {
    id: 'hse',
    unitName: 'ایمنی، بهداشت و محیط زیست (HSE)',
    shortTitle: 'ایمنی و بهداشت (HSE)',
    category: 'انطباق و ایمنی',
    description: 'پایش ریسک‌های ایمنی معدن، تجهیزات حفاظت فردی، بهداشت حرفه‌ای و استانداردهای زیست‌محیطی',
    mode: 'report',
  },
  {
    id: 'warehouse',
    unitName: 'انبار، تدارکات و بازرگانی',
    shortTitle: 'انبار و تدارکات',
    category: 'زنجیره تامین و ستاد',
    description: 'انبار قطعات یدکی ماشین‌آلات سنگین، تامین سوخت و ملزومات، سفارشات خرید و فروش محصول',
    mode: 'report',
  },
  {
    id: 'security',
    unitName: 'حراست و انتظامات معدن',
    shortTitle: 'حراست و انتظامات',
    category: 'انطباق و ایمنی',
    description: 'کنترل ورود و خروج ماشین‌آلات، حفاظت فیزیکی محوطه معدنی، انبارها و گیت باسکول',
    mode: 'report',
  },
  {
    id: 'it-pmo',
    unitName: 'فناوری اطلاعات و کنترل پروژه',
    shortTitle: 'فناوری اطلاعات و پروژه',
    category: 'زنجیره تامین و ستاد',
    description: 'زیرساخت شبکه معدن و ستاد، سامانه‌های پایش تولید و باسکول، برنامه‌ریزی و کنترل پیشرفت پروژه',
    mode: 'report',
  },
  {
    id: 'finance-hr',
    unitName: 'امور مالی، اداری و منابع انسانی',
    shortTitle: 'مالی، اداری و منابع انسانی',
    category: 'زنجیره تامین و ستاد',
    description: 'مدیریت بودجه و نقدینگی معدن، حسابداری بهای تمام‌شده، حقوق و دستمزد و امور اداری پرسنل',
    mode: 'report',
  },
];

// Direct 1-to-1 unit aliases (only unequivocal naming variants of the exact same unit, never collapsing distinct Karaneh units)
const CANONICAL_UNIT_ALIASES: Record<string, string[]> = {
  dispatching: ['دیسپچینگ', 'کنترل تولید', 'دیسپچینگ و کنترل تولید', 'واحد دیسپچینگ'],
  workshop: ['تعمیرگاه', 'تعمیرگاه مرکزی', 'ماشین آلات سنگین', 'تعمیرگاه ماشین آلات'],
  extraction: ['استخراج', 'معدن کاری', 'استخراج معدن'],
  'drilling-blasting': ['حفاری و آتشباری', 'آتشباری', 'حفاری'],
  processing: ['فرآوری و سنگ شکن', 'فراوری و سنگ شکن', 'کارخانه فرآوری', 'کارخانه فراوری', 'سنگ شکن'],
  haulage: ['حمل و نقل و بارگیری', 'حمل و نقل معدنی', 'ترابری معدنی', 'حمل و نقل'],
  maintenance: ['نگهداری و تعمیرات', 'نت و تاسیسات', 'تاسیسات و نت', 'برق و تاسیسات'],
  geology: ['زمین شناسی', 'اکتشاف و نقشه برداری', 'نقشه برداری و زمین شناسی'],
  hse: ['hse', 'ایمنی و بهداشت', 'ایمنی، بهداشت و محیط زیست', 'بهداشت و ایمنی'],
  warehouse: ['انبار و تدارکات', 'انبار مرکزی', 'انبار، تدارکات و بازرگانی'],
  security: ['حراست و انتظامات', 'حراست', 'انتظامات'],
};

export function normalizeUnitNameText(s: string): string {
  return String(s || '')
    .replace(/[\u200c\u200e\u200f\ufeff]/g, ' ')
    .replace(/[يیئى]/g, 'ی')
    .replace(/[كک]/g, 'ک')
    .replace(/[أإآ]/g, 'ا')
    .replace(/[-–—]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();
}

function stripUnitPrefix(norm: string): string {
  return norm.replace(/^(واحد|بخش|اداره|کارخانه|دفتر|مدیریت)\s+/, '').trim();
}

export function resolveCanonicalUnitCatalogEntry(rawName: string): UnitCatalogEntry | null {
  const norm = normalizeUnitNameText(rawName);
  if (!norm) return null;
  const stripped = stripUnitPrefix(norm);

  for (const entry of UNIT_OPERATIONS_CATALOG) {
    const en = normalizeUnitNameText(entry.unitName);
    const es = stripUnitPrefix(en);
    if (norm === en || stripped === es || norm === normalizeUnitNameText(entry.shortTitle)) {
      return entry;
    }
    const aliases = CANONICAL_UNIT_ALIASES[entry.id];
    if (aliases && aliases.some((a) => {
      const na = normalizeUnitNameText(a);
      return na === norm || na === stripped;
    })) {
      return entry;
    }
  }
  return null;
}

export function unitNamesMatch(a: string, b: string): boolean {
  const na = normalizeUnitNameText(a);
  const nb = normalizeUnitNameText(b);
  if (!na || !nb) return false;
  if (na === nb) return true;
  if (stripUnitPrefix(na) === stripUnitPrefix(nb)) return true;
  const ca = resolveCanonicalUnitCatalogEntry(a);
  const cb = resolveCanonicalUnitCatalogEntry(b);
  if (ca && cb && ca.id === cb.id) return true;
  return false;
}

export function isDispatchingUnitName(unitName: string): boolean {
  const ca = resolveCanonicalUnitCatalogEntry(unitName);
  return ca?.id === 'dispatching' || unitNamesMatch(unitName, DISPATCHING_UNIT_NAME);
}

export function isWorkshopUnitName(unitName: string): boolean {
  const ca = resolveCanonicalUnitCatalogEntry(unitName);
  return ca?.id === 'workshop' || unitNamesMatch(unitName, WORKSHOP_UNIT_NAME);
}

export function isUnitOperationsTabId(tabId: string): boolean {
  return tabId === 'unit-operations' || tabId.startsWith(UNIT_TAB_PREFIX);
}

export function getUnitTabId(unitNameOrId: string): string {
  const raw = String(unitNameOrId || '').trim();
  if (!raw) return UNIT_ALL_TAB_ID;
  const byId = UNIT_OPERATIONS_CATALOG.find((u) => u.id === raw);
  if (byId) return `${UNIT_TAB_PREFIX}${byId.id}`;
  const canonical = resolveCanonicalUnitCatalogEntry(raw);
  if (canonical) return `${UNIT_TAB_PREFIX}${canonical.id}`;
  return `${UNIT_TAB_PREFIX}custom:${encodeURIComponent(raw)}`;
}

export function resolveUnitFromTabId(tabId: string): {
  mode: 'all' | UnitOperationsMode;
  unitId: string;
  unitName: string;
  entry: UnitCatalogEntry | null;
} | null {
  if (!tabId) return null;
  if (tabId === UNIT_ALL_TAB_ID) {
    return { mode: 'all', unitId: 'all', unitName: 'ALL', entry: null };
  }
  if (!tabId.startsWith(UNIT_TAB_PREFIX)) return null;
  const rawId = tabId.slice(UNIT_TAB_PREFIX.length);
  if (rawId.startsWith('custom:')) {
    let customName = '';
    try {
      customName = decodeURIComponent(rawId.slice('custom:'.length));
    } catch {
      customName = rawId.slice('custom:'.length);
    }
    const profile = getUnitWorkProfile(customName);
    return {
      mode: 'report',
      unitId: rawId,
      unitName: customName,
      entry: {
        id: rawId,
        unitName: customName,
        shortTitle: customName,
        category: profile.category,
        description: profile.dutySummary,
        mode: 'report',
      },
    };
  }
  const found = UNIT_OPERATIONS_CATALOG.find((u) => u.id === rawId);
  if (!found) return null;
  return {
    mode: found.mode,
    unitId: found.id,
    unitName: found.unitName,
    entry: found,
  };
}

export function isCatalogUnitAllowed(
  perms: UserPermissions | undefined,
  isAdmin: boolean,
  unitName: string
): boolean {
  if (isAdmin || perms?.ceoDashboard?.view) return true;
  if (!perms?.unitOperations?.view) return false;
  const allowed = (perms.unitOperations.allowedUnits || []).map((x) => String(x || '').trim()).filter(Boolean);
  if (allowed.length === 0) return true;
  return allowed.some((a) => {
    if (unitNamesMatch(a, unitName)) return true;
    const na = normalizeUnitNameText(a);
    const nb = normalizeUnitNameText(unitName);
    if (na === 'دیسپچینگ' && isDispatchingUnitName(unitName)) return true;
    if (na === 'تعمیرگاه' && isWorkshopUnitName(unitName)) return true;
    return na === nb;
  });
}

export function collectDynamicUnitNames(sources: {
  karanehList?: Array<{ department?: string }>;
  unitReports?: Array<{ unitName?: string }>;
  miningVolumes?: Array<{ unitName?: string }>;
  miningMachinery?: Array<{ unitName?: string }>;
  personnelList?: Array<{ department?: string }>;
  payrollList?: Array<{ department?: string }>;
}): { allExtraUnitNames: string[]; karanehUnitNames: string[] } {
  const seenNorms = new Set<string>();
  const allExtras: string[] = [];
  const karanehSeen = new Set<string>();
  const karanehListNames: string[] = [];

  const pushCandidate = (raw?: string, isKaraneh = false) => {
    const clean = String(raw || '').trim();
    if (!clean) return;
    const canonical = resolveCanonicalUnitCatalogEntry(clean);
    if (isKaraneh) {
      const kDisplay = canonical ? canonical.unitName : clean;
      const kn = normalizeUnitNameText(kDisplay);
      if (kn && !karanehSeen.has(kn)) {
        karanehSeen.add(kn);
        karanehListNames.push(kDisplay);
      }
    }
    if (canonical) return; // Already represented in UNIT_OPERATIONS_CATALOG
    const stripped = stripUnitPrefix(normalizeUnitNameText(clean));
    if (!stripped || seenNorms.has(stripped)) return;
    seenNorms.add(stripped);
    allExtras.push(clean);
  };

  // Prioritize Karaneh table units first so their exact names win deduplication
  (sources.karanehList || []).forEach((k) => pushCandidate(k.department, true));
  (sources.unitReports || []).forEach((r) => pushCandidate(r.unitName, false));
  (sources.miningVolumes || []).forEach((v) => pushCandidate(v.unitName, false));
  (sources.miningMachinery || []).forEach((m) => pushCandidate(m.unitName, false));
  (sources.personnelList || []).forEach((p) => pushCandidate(p.department, false));
  (sources.payrollList || []).forEach((r) => pushCandidate(r.department, false));

  return { allExtraUnitNames: allExtras, karanehUnitNames: karanehListNames };
}

export function getAccessibleUnitCatalogEntries(
  perms: UserPermissions | undefined,
  isAdmin: boolean,
  extraUnitNames: string[] = [],
  karanehUnitNames: string[] = []
): UnitCatalogEntry[] {
  if (!isAdmin && !perms?.ceoDashboard?.view && !perms?.unitOperations?.view) {
    return [];
  }
  const karanehNormSet = new Set(karanehUnitNames.map((k) => normalizeUnitNameText(k)));

  const baseEntries = UNIT_OPERATIONS_CATALOG.filter((entry) =>
    isCatalogUnitAllowed(perms, isAdmin, entry.unitName)
  ).map((entry) => ({
    ...entry,
    isFromKaraneh:
      karanehNormSet.has(normalizeUnitNameText(entry.unitName)) ||
      karanehUnitNames.some((k) => unitNamesMatch(k, entry.unitName)),
  }));

  const extras: UnitCatalogEntry[] = [];
  const seenExtras = new Set<string>();

  for (const rawName of extraUnitNames) {
    const clean = String(rawName || '').trim();
    if (!clean) continue;
    if (resolveCanonicalUnitCatalogEntry(clean)) continue;
    const norm = stripUnitPrefix(normalizeUnitNameText(clean));
    if (!norm || seenExtras.has(norm)) continue;
    if (!isCatalogUnitAllowed(perms, isAdmin, clean)) continue;
    seenExtras.add(norm);
    const profile = getUnitWorkProfile(clean);
    extras.push({
      id: `custom:${encodeURIComponent(clean)}`,
      unitName: clean,
      shortTitle: clean,
      category: profile.category,
      description: profile.dutySummary,
      mode: 'report',
      isFromKaraneh:
        karanehNormSet.has(normalizeUnitNameText(clean)) ||
        karanehUnitNames.some((k) => unitNamesMatch(k, clean)),
    });
  }

  return [...baseEntries, ...extras];
}

export function canAccessAllUnitsSummary(
  perms: UserPermissions | undefined,
  isAdmin: boolean
): boolean {
  if (isAdmin || perms?.ceoDashboard?.view) return true;
  if (!perms?.unitOperations?.view) return false;
  const allowed = (perms.unitOperations.allowedUnits || []).map((x) => String(x || '').trim()).filter(Boolean);
  return allowed.length === 0 || allowed.length > 1;
}

export function getFirstAccessibleUnitTab(
  perms: UserPermissions | undefined,
  isAdmin: boolean,
  extraUnitNames: string[] = []
): string {
  const entries = getAccessibleUnitCatalogEntries(perms, isAdmin, extraUnitNames);
  if (entries.length > 0) {
    return `${UNIT_TAB_PREFIX}${entries[0].id}`;
  }
  if (canAccessAllUnitsSummary(perms, isAdmin)) {
    return UNIT_ALL_TAB_ID;
  }
  return 'dashboard';
}

export function isUnitTabPermitted(
  tabId: string,
  perms: UserPermissions | undefined,
  isAdmin: boolean,
  extraUnitNames: string[] = []
): boolean {
  if (isAdmin || perms?.ceoDashboard?.view) return true;
  if (!perms?.unitOperations?.view) return false;
  if (tabId === 'unit-operations') return true;
  if (tabId === UNIT_ALL_TAB_ID) {
    return canAccessAllUnitsSummary(perms, isAdmin);
  }
  const resolved = resolveUnitFromTabId(tabId);
  if (!resolved) return false;
  const accessible = getAccessibleUnitCatalogEntries(perms, isAdmin, extraUnitNames);
  return accessible.some((e) => e.id === resolved.unitId || unitNamesMatch(e.unitName, resolved.unitName));
}

