import { UserPermissions } from '../types';

export type UnitOperationsMode = 'dispatching' | 'workshop' | 'report';

export interface UnitCatalogEntry {
  id: string;
  unitName: string;
  shortTitle: string;
  category: string;
  description: string;
  mode: UnitOperationsMode;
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

export function normalizeUnitNameText(s: string): string {
  return String(s || '')
    .replace(/[\u200c\u200e\u200f\ufeff]/g, ' ')
    .replace(/[يیئى]/g, 'ی')
    .replace(/[كک]/g, 'ک')
    .replace(/[أإآ]/g, 'ا')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();
}

export function unitNamesMatch(a: string, b: string): boolean {
  const na = normalizeUnitNameText(a);
  const nb = normalizeUnitNameText(b);
  if (!na || !nb) return false;
  if (na === nb) return true;
  // Normalize known alias for workshop ("واحد تعمیرگاه و ماشین‌آلات سنگین" == "تعمیرگاه و ماشین‌آلات سنگین")
  const stripUnitPrefix = (x: string) => x.replace(/^واحد\s+/, '').trim();
  const sa = stripUnitPrefix(na);
  const sb = stripUnitPrefix(nb);
  if (sa === sb) return true;
  return false;
}

export function isDispatchingUnitName(unitName: string): boolean {
  const n = normalizeUnitNameText(unitName);
  return unitNamesMatch(unitName, DISPATCHING_UNIT_NAME) || n === 'دیسپچینگ';
}

export function isWorkshopUnitName(unitName: string): boolean {
  const n = normalizeUnitNameText(unitName);
  return unitNamesMatch(unitName, WORKSHOP_UNIT_NAME) || n === 'تعمیرگاه';
}

export function isUnitOperationsTabId(tabId: string): boolean {
  return tabId === 'unit-operations' || tabId.startsWith(UNIT_TAB_PREFIX);
}

export function getUnitTabId(unitNameOrId: string): string {
  const raw = String(unitNameOrId || '').trim();
  if (!raw) return UNIT_ALL_TAB_ID;
  const byId = UNIT_OPERATIONS_CATALOG.find((u) => u.id === raw);
  if (byId) return `${UNIT_TAB_PREFIX}${byId.id}`;
  const byName = UNIT_OPERATIONS_CATALOG.find((u) => unitNamesMatch(u.unitName, raw));
  if (byName) return `${UNIT_TAB_PREFIX}${byName.id}`;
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
    return {
      mode: 'report',
      unitId: rawId,
      unitName: customName,
      entry: {
        id: rawId,
        unitName: customName,
        shortTitle: customName,
        category: 'واحد اختصاصی',
        description: `پنل اختصاصی ثبت و پایش گزارش‌های ماهانه ${customName}`,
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

export function getAccessibleUnitCatalogEntries(
  perms: UserPermissions | undefined,
  isAdmin: boolean,
  extraUnitNames: string[] = []
): UnitCatalogEntry[] {
  if (!isAdmin && !perms?.ceoDashboard?.view && !perms?.unitOperations?.view) {
    return [];
  }
  const baseEntries = UNIT_OPERATIONS_CATALOG.filter((entry) =>
    isCatalogUnitAllowed(perms, isAdmin, entry.unitName)
  );
  const knownNames = new Set(UNIT_OPERATIONS_CATALOG.map((u) => normalizeUnitNameText(u.unitName)));
  const extras: UnitCatalogEntry[] = [];
  const seenExtras = new Set<string>();

  for (const rawName of extraUnitNames) {
    const clean = String(rawName || '').trim();
    const norm = normalizeUnitNameText(clean);
    if (!clean || knownNames.has(norm) || seenExtras.has(norm)) continue;
    if (!isCatalogUnitAllowed(perms, isAdmin, clean)) continue;
    seenExtras.add(norm);
    extras.push({
      id: `custom:${encodeURIComponent(clean)}`,
      unitName: clean,
      shortTitle: clean,
      category: 'واحد اختصاصی',
      description: `پنل اختصاصی ثبت و پایش گزارش‌های ماهانه ${clean}`,
      mode: 'report',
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
  isAdmin: boolean
): string {
  const entries = getAccessibleUnitCatalogEntries(perms, isAdmin);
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
