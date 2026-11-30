import 'dotenv/config';
import express, { Request, Response, NextFunction } from 'express';
import fs from 'fs';
import path from 'path';
import crypto from 'crypto';
import nodemailer from 'nodemailer';
import { fileURLToPath } from 'url';
import firebaseConfig from './firebase-applet-config.json';
import { isPostgresConfigured } from './src/db/index.ts';
import {
  getOrCreateUserByUid,
  loadSnapshotFromPostgres,
  syncSnapshotToPostgres,
  linkUserFirebaseUid,
} from './src/db/repository.ts';
import { verifyFirebaseBearerToken } from './src/middleware/auth.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const app = express();
const PORT = process.env.PORT ? parseInt(process.env.PORT, 10) : 3000;

app.use(express.json({ limit: '50mb' }));
app.use(express.urlencoded({ extended: true, limit: '50mb' }));

// Local database persistence directory & files on disk
const DATA_DIR = path.join(__dirname, 'data');
const BACKUP_DIR = path.join(DATA_DIR, 'backups');
const DB_FILE = path.join(DATA_DIR, 'hr_database.json');
const SECRET_FILE = path.join(DATA_DIR, '.server_secret');

if (!fs.existsSync(DATA_DIR)) {
  fs.mkdirSync(DATA_DIR, { recursive: true });
}
if (!fs.existsSync(BACKUP_DIR)) {
  fs.mkdirSync(BACKUP_DIR, { recursive: true });
}

// Persistent server-side HMAC signing secret (never exposed to client)
function getServerSecret(): string {
  if (process.env.AUTH_SECRET) return process.env.AUTH_SECRET;
  try {
    if (fs.existsSync(SECRET_FILE)) {
      const existing = fs.readFileSync(SECRET_FILE, 'utf-8').trim();
      if (existing.length >= 32) return existing;
    }
    const generated = crypto.randomBytes(48).toString('hex');
    fs.writeFileSync(SECRET_FILE, generated, { encoding: 'utf-8', mode: 0o600 });
    return generated;
  } catch {
    return crypto.randomBytes(32).toString('hex');
  }
}

const SERVER_SECRET = getServerSecret();

// Secure scrypt password hashing (auto-compatible with legacy plaintext passwords on login)
function hashPassword(plain: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(plain, salt, 64).toString('hex');
  return `scrypt$${salt}$${derived}`;
}

function verifyPassword(plain: string, stored: string): { valid: boolean; needsMigration: boolean } {
  if (!stored) return { valid: false, needsMigration: false };
  if (stored.startsWith('scrypt$')) {
    const parts = stored.split('$');
    if (parts.length !== 3) return { valid: false, needsMigration: false };
    const [, salt, originalHex] = parts;
    const derived = crypto.scryptSync(plain, salt, 64);
    const original = Buffer.from(originalHex, 'hex');
    if (derived.length !== original.length) return { valid: false, needsMigration: false };
    return { valid: crypto.timingSafeEqual(derived, original), needsMigration: false };
  }
  // Legacy plaintext comparison -> auto-upgrade hash upon valid login
  return { valid: stored === plain, needsMigration: stored === plain };
}

// HMAC-SHA256 Signed Auth Token (Strict 2-Hour Security Session)
const TOKEN_TTL_MS = 2 * 60 * 60 * 1000;

function createAuthToken(user: any): string {
  const payload = {
    uid: user.id,
    usr: user.username,
    iat: Date.now(),
    exp: Date.now() + TOKEN_TTL_MS,
  };
  const encoded = Buffer.from(JSON.stringify(payload)).toString('base64url');
  const sig = crypto.createHmac('sha256', SERVER_SECRET).update(encoded).digest('base64url');
  return `${encoded}.${sig}`;
}

function verifyAuthToken(token: string): { uid: string; usr: string; exp: number } | null {
  try {
    const parts = token.split('.');
    if (parts.length !== 2) return null;
    const [encoded, sig] = parts;
    const expectedSig = crypto.createHmac('sha256', SERVER_SECRET).update(encoded).digest('base64url');
    const sigBuf = Buffer.from(sig);
    const expectedBuf = Buffer.from(expectedSig);
    if (sigBuf.length !== expectedBuf.length || !crypto.timingSafeEqual(sigBuf, expectedBuf)) {
      return null;
    }
    const payload = JSON.parse(Buffer.from(encoded, 'base64url').toString('utf-8'));
    if (!payload.uid || !payload.exp || Date.now() > payload.exp) return null;
    return payload;
  } catch {
    return null;
  }
}

function faDateOnlyServer(dateInput?: Date | number | string): string {
  try {
    const d = dateInput instanceof Date ? dateInput : dateInput ? new Date(dateInput) : new Date();
    return new Intl.DateTimeFormat('fa-IR', {
      timeZone: 'Asia/Tehran',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).format(d);
  } catch {
    return new Date().toLocaleDateString('fa-IR');
  }
}

function faDateTimeServer(dateInput?: Date | number | string): string {
  try {
    const d = dateInput instanceof Date ? dateInput : dateInput ? new Date(dateInput) : new Date();
    const datePart = new Intl.DateTimeFormat('fa-IR', {
      timeZone: 'Asia/Tehran',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).format(d);
    const timePart = new Intl.DateTimeFormat('fa-IR', {
      timeZone: 'Asia/Tehran',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      hour12: false,
    }).format(d);
    return `${datePart} - ${timePart}`;
  } catch {
    return new Date().toLocaleString('fa-IR');
  }
}

function buildEditorMetaServer(authUser: any) {
  return {
    updatedByUserId: String(authUser?.id || ''),
    updatedByUsername: String(authUser?.username || ''),
    updatedByName: String(authUser?.fullName || authUser?.username || ''),
    updatedAt: faDateTimeServer(),
  };
}

const AUDIT_LABELS_SERVER: Record<string, Record<string, string>> = {
  users: {
    username: 'نام کاربری',
    fullName: 'نام و نام خانوادگی',
    role: 'نقش سازمانی',
    department: 'واحد اداری',
    email: 'ایمیل',
    isActive: 'وضعیت فعال بودن',
    permissions: 'سطوح دسترسی',
  },
  personnel: {
    personnelCode: 'کد پرسنلی',
    employeeId: 'شناسه کارمند',
    firstName: 'نام',
    lastName: 'نام خانوادگی',
    fullName: 'نام و نام خانوادگی',
    nationalId: 'کد ملی',
    department: 'واحد سازمانی',
    position: 'پست سازمانی',
    jobTitle: 'شغل',
    employmentType: 'نوع استخدام',
    status: 'وضعیت همکاری',
    baseSalary: 'حقوق پایه (ریال)',
    phone: 'تلفن همراه',
    education: 'مدرک تحصیلی',
    workLocation: 'محل خدمت',
    notes: 'توضیحات',
  },
  karaneh: {
    personnelCode: 'کد پرسنلی',
    fullName: 'نام و نام خانوادگی',
    department: 'واحد اداری',
    position: 'پست سازمانی',
    period: 'دوره',
    baseKaraneh: 'کارانه پایه',
    overtimeBonus: 'پاداش اضافه‌کاری',
    deductions: 'کسورات',
    finalKaraneh: 'کارانه نهایی',
    status: 'وضعیت ارسال',
    notes: 'توضیحات',
  },
  jobGroups: {
    code: 'کد گروه',
    title: 'عنوان گروه',
    grade: 'رتبه',
    minBaseSalary: 'حداقل حقوق پایه',
    maxBaseSalary: 'حداکثر حقوق پایه',
    maxKaranehCeiling: 'سقف کارانه',
    requiredExperienceYears: 'سابقه مورد نیاز',
    requiredDegree: 'مدرک مورد نیاز',
    description: 'توضیحات',
  },
  jobClassifications: {
    personnelCode: 'کد پرسنلی',
    firstName: 'نام',
    lastName: 'نام خانوادگی',
    department: 'واحد',
    workLocation: 'محل خدمت',
    jobGroup: 'گروه شغلی',
    jobTitle: 'شغل',
    position: 'پست',
    education: 'مدرک تحصیلی',
  },
  commitments: {
    personnelCode: 'کد پرسنلی',
    personnelName: 'نام پرسنل',
    commitmentType: 'نوع تعهد',
    amount: 'مبلغ تعهد',
    previouslyTakenAmount: 'مبلغ قبلی',
    maxAllowedAmount: 'سقف مجاز کل',
    status: 'وضعیت',
    isArchived: 'بایگانی شده',
    guarantorName: 'ضامن',
    startDate: 'تاریخ شروع',
    endDate: 'تاریخ پایان',
    notes: 'توضیحات',
  },
  miningVolumes: {
    period: 'دوره',
    unitName: 'نام واحد',
    activityType: 'نوع عملیات',
    metricTitle: 'عنوان شاخص',
    volumeValue: 'حجم محقق‌شده',
    targetVolume: 'برنامه ماه',
    unitLabel: 'یکا',
    status: 'وضعیت',
    notes: 'توضیحات',
  },
  miningMachinery: {
    machineCode: 'کد دستگاه',
    machineName: 'نام تجهیز',
    machineType: 'نوع تجهیز',
    unitName: 'واحد مستقر',
    status: 'وضعیت دستگاه',
    issueDescription: 'شرح خرابی',
    stoppedSince: 'تاریخ توقف',
    estimatedReadyDate: 'تخمین آماده‌به‌کار',
    operatorName: 'اپراتور / مسئول',
    notes: 'توضیحات',
  },
  unitReports: {
    period: 'دوره',
    unitName: 'نام واحد',
    reportCategory: 'دسته‌بندی گزارش',
    metricName: 'عنوان شاخص',
    actualValue: 'مقدار محقق‌شده',
    previousValue: 'مقدار ماه قبل',
    targetValue: 'هدف ماه',
    unitLabel: 'یکا',
    status: 'وضعیت',
    submittedBy: 'ثبت‌کننده',
    notes: 'توضیحات',
  },
};

function formatAuditValServer(v: any): string {
  if (v === undefined || v === null || v === '') return '—';
  if (typeof v === 'boolean') return v ? 'بله' : 'خیر';
  if (typeof v === 'number') return Number.isFinite(v) ? v.toLocaleString('fa-IR') : '0';
  if (Array.isArray(v)) return `${v.length} مورد`;
  if (typeof v === 'object') return '[ساختاری]';
  const s = String(v).trim();
  return s.length > 90 ? `${s.slice(0, 87)}...` : s;
}

function computeAuditDiffServer(
  oldObj: any,
  newObj: any,
  moduleKey: string,
  maxChanges = 15
): Array<{ field: string; label: string; oldValue: string; newValue: string }> {
  if (!oldObj || !newObj || typeof oldObj !== 'object' || typeof newObj !== 'object') return [];
  const labels = AUDIT_LABELS_SERVER[moduleKey] || {};
  const ignored = new Set([
    'id', 'password', 'documents', 'rawFields', 'updatedAt', 'updatedByUserId', 'updatedByUsername',
    'updatedByName', 'createdAt', 'createdByUserId', 'createdByUsername', 'createdByName', 'lastLogin',
  ]);
  const keys = Array.from(new Set([...Object.keys(labels), ...Object.keys(newObj)]));
  const diffs: Array<{ field: string; label: string; oldValue: string; newValue: string }> = [];
  for (const key of keys) {
    if (ignored.has(key)) continue;
    if (key === 'permissions') {
      if (JSON.stringify(oldObj.permissions || {}) !== JSON.stringify(newObj.permissions || {})) {
        diffs.push({
          field: 'permissions',
          label: labels.permissions || 'سطوح دسترسی',
          oldValue: 'دسترسی قبلی',
          newValue: 'تغییر سطوح دسترسی',
        });
      }
      continue;
    }
    const prevRaw = oldObj[key];
    const nextRaw = newObj[key];
    const prevStr = prevRaw === undefined || prevRaw === null ? '' : String(prevRaw).trim();
    const nextStr = nextRaw === undefined || nextRaw === null ? '' : String(nextRaw).trim();
    if (prevStr === nextStr) continue;
    diffs.push({
      field: key,
      label: labels[key] || key,
      oldValue: formatAuditValServer(prevRaw),
      newValue: formatAuditValServer(nextRaw),
    });
    if (diffs.length >= maxChanges) break;
  }
  return diffs;
}

function recordAuditLogServer(
  db: any,
  authUser: any,
  entry: {
    module: string;
    action: string;
    targetId?: string;
    targetLabel?: string;
    summary: string;
    changes?: Array<{ field: string; label: string; oldValue: string; newValue: string }>;
    recordCount?: number;
  }
) {
  try {
    if (!db || typeof db !== 'object') return;
    if (!Array.isArray(db.auditLogs)) db.auditLogs = [];
    const nowIso = new Date().toISOString();
    const logItem = {
      id: `aud-${Date.now()}-${Math.random().toString(36).substring(2, 7)}`,
      createdAtIso: nowIso,
      timestampIso: nowIso,
      persianDateTime: faDateTimeServer(),
      userId: String(authUser?.id || ''),
      username: String(authUser?.username || ''),
      userFullName: String(authUser?.fullName || authUser?.username || 'سیستم'),
      userRole: String(authUser?.role || ''),
      module: String(entry.module || 'system'),
      action: String(entry.action || 'update'),
      targetId: String(entry.targetId || ''),
      targetLabel: String(entry.targetLabel || ''),
      summary: String(entry.summary || ''),
      changes: Array.isArray(entry.changes) ? entry.changes.slice(0, 20) : [],
      recordCount: Number(entry.recordCount ?? 1),
    };
    db.auditLogs.unshift(logItem);
    if (db.auditLogs.length > 5000) {
      db.auditLogs = db.auditLogs.slice(0, 5000);
    }
  } catch {
    // Non-blocking audit safeguard
  }
}

// Initial default seed database (only used if hr_database.json does NOT exist)
function getInitialDatabase() {
  return {
    users: [
      {
        id: 'u-admin-1',
        username: 'javadabadiyan',
        password: hashPassword('javad_5221157'),
        fullName: 'جواد آبادیان (مدیر ارشد سامانه)',
        role: 'super_admin',
        department: 'مدیریت منابع انسانی و کارگزینی',
        permissions: getFullAdminPermissionsServer(),
        isActive: true,
        createdAt: '1403/01/01',
        lastLogin: 'هم‌اکنون',
      },
      {
        id: 'u-officer-2',
        username: 'karaneh_admin',
        password: hashPassword('12345678'),
        fullName: 'سارا کاظمی (کارشناس ارزیابی و کارانه)',
        role: 'karaneh_officer',
        department: 'اداره جبران خدمت و کارانه',
        permissions: normalizePermissionsServer({
          personnel: { view: true, exportExcel: true, viewSalary: true },
          karaneh: { view: true, create: true, edit: true, importExcel: true, exportExcel: true, submit: true, allowedUnits: [] },
          finalKaraneh: { view: true, edit: true, delete: false, deleteAll: false, exportExcel: true },
          jobGroups: { view: true, exportExcel: true },
          payroll: { view: true, exportExcel: true },
          smartDashboard: { view: true, exportExcel: true },
          system: { dashboardStats: true },
        }),
        isActive: true,
        createdAt: '1403/03/10',
        lastLogin: '۱۴۰۳/۰۸/۰۲',
      },
      {
        id: 'u-officer-3',
        username: 'hr_expert',
        password: hashPassword('12345678'),
        fullName: 'محمد امینی (کارشناس امور اداری و پرسنلی)',
        role: 'hr_officer',
        department: 'امور کارکنان و قراردادها',
        permissions: normalizePermissionsServer({
          personnel: { view: true, create: true, edit: true, importExcel: true, exportExcel: true, viewSalary: true, documents: true },
          karaneh: { view: true, exportExcel: true },
          jobGroups: { view: true, create: true, edit: true, importExcel: true, exportExcel: true },
          commitments: { view: true, create: true, edit: true, print: true, archive: true, importExcel: true, exportExcel: true },
          payroll: { view: true, create: true, edit: true, importExcel: true, exportExcel: true },
          smartDashboard: { view: true, exportExcel: true, print: true },
          system: { dashboardStats: true },
        }),
        isActive: true,
        createdAt: '1403/04/15',
        lastLogin: '۱۴۰۳/۰۸/۰۱',
      }
    ],
    jobGroups: [
      {
        id: 'jg-1',
        code: 'گروه ۱۶',
        title: 'مدیران ارشد و رؤسای ادارات',
        grade: 16,
        minBaseSalary: 280000000,
        maxBaseSalary: 450000000,
        maxKaranehCeiling: 120000000,
        requiredExperienceYears: 12,
        requiredDegree: 'کارشناسی ارشد یا دکتری',
        description: 'راهبری استراتژیک، مدیریت واحدهای ستادی و مسئولیت نهایی برنامه‌ها'
      },
      {
        id: 'jg-2',
        code: 'گروه ۱۴',
        title: 'کارشناسان مسئول و سرپرستان',
        grade: 14,
        minBaseSalary: 220000000,
        maxBaseSalary: 320000000,
        maxKaranehCeiling: 85000000,
        requiredExperienceYears: 8,
        requiredDegree: 'کارشناسی یا کارشناسی ارشد',
        description: 'نظارت اجرایی، هماهنگی پروژه‌ها و هدایت تیم‌های تخصصی'
      },
      {
        id: 'jg-3',
        code: 'گروه ۱۲',
        title: 'کارشناسان ارشد تخصصی',
        grade: 12,
        minBaseSalary: 180000000,
        maxBaseSalary: 260000000,
        maxKaranehCeiling: 65000000,
        requiredExperienceYears: 5,
        requiredDegree: 'کارشناسی مرتبط',
        description: 'اجرای وظایف تخصصی، تحلیل فرآیندها و توسعه سامانه‌ها'
      },
      {
        id: 'jg-4',
        code: 'گروه ۱۰',
        title: 'کارشناسان و تکنسین‌های فنی',
        grade: 10,
        minBaseSalary: 140000000,
        maxBaseSalary: 200000000,
        maxKaranehCeiling: 50000000,
        requiredExperienceYears: 3,
        requiredDegree: 'کارشناسی یا کاردانی فنی',
        description: 'پشتیبانی فنی، نگهداری تجهیزات و امور اجرایی'
      },
      {
        id: 'jg-5',
        code: 'گروه ۸',
        title: 'متصدیان اداری و پشتیبانی',
        grade: 8,
        minBaseSalary: 110000000,
        maxBaseSalary: 160000000,
        maxKaranehCeiling: 35000000,
        requiredExperienceYears: 1,
        requiredDegree: 'دیپلم یا کاردانی',
        description: 'دبیرخانه، بایگانی، خدمات دفتری و لجستیک'
      }
    ],
    jobClassifications: [],
    personnel: [
      {
        id: 'p-101',
        personnelCode: '10101',
        firstName: 'رضا',
        lastName: 'قاسمی',
        fullName: 'رضا قاسمی',
        nationalId: '0078912345',
        position: 'مدیر فناوری اطلاعات و سامانه‌ها',
        department: 'فناوری اطلاعات',
        hireDate: '1397/02/10',
        employmentType: 'رسمی',
        jobGroupId: 'jg-1',
        jobGroupName: 'گروه ۱۶ - مدیران ارشد و رؤسای ادارات',
        education: 'کارشناسی ارشد مهندسی نرم‌افزار',
        phone: '09121114567',
        email: 'r.ghasemi@org.ir',
        status: 'فعال',
        baseSalary: 340000000,
        notes: 'مسئول مستقیم تحول دیجیتال و سرورهای مرکزی',
        createdAt: '1403/01/01',
        updatedAt: '1403/08/01'
      },
      {
        id: 'p-102',
        personnelCode: '10102',
        firstName: 'زهرا',
        lastName: 'کریمی',
        fullName: 'زهرا کریمی',
        nationalId: '0065432109',
        position: 'رئیس حسابداری و بودجه',
        department: 'امور مالی و اقتصادی',
        hireDate: '1398/05/15',
        employmentType: 'رسمی',
        jobGroupId: 'jg-2',
        jobGroupName: 'گروه ۱۴ - کارشناسان مسئول و سرپرستان',
        education: 'کارشناسی ارشد حسابداری و مدیریت مالی',
        phone: '09122225678',
        email: 'z.karimi@org.ir',
        status: 'فعال',
        baseSalary: 290000000,
        notes: 'ناظر بر فرآیندهای مالیاتی و محاسبات کارانه',
        createdAt: '1403/01/01',
        updatedAt: '1403/08/01'
      },
      {
        id: 'p-103',
        personnelCode: '10103',
        firstName: 'امیرحسین',
        lastName: 'مرادی',
        fullName: 'امیرحسین مرادی',
        nationalId: '0451239876',
        position: 'کارشناس ارشد شبکه و امنیت',
        department: 'فناوری اطلاعات',
        hireDate: '1400/07/01',
        employmentType: 'پیمانی',
        jobGroupId: 'jg-3',
        jobGroupName: 'گروه ۱۲ - کارشناسان ارشد تخصصی',
        education: 'کارشناسی مهندسی فناوری اطلاعات',
        phone: '09123336789',
        email: 'a.moradi@org.ir',
        status: 'فعال',
        baseSalary: 235000000,
        notes: 'طراح معماری دیتابیس لوکال و تونل ارتباطی امن',
        createdAt: '1403/01/01',
        updatedAt: '1403/08/01'
      },
      {
        id: 'p-104',
        personnelCode: '10104',
        firstName: 'فاطمه',
        lastName: 'صادقی',
        fullName: 'فاطمه صادقی',
        nationalId: '0032165498',
        position: 'کارشناس کارگزینی و تشکیلات',
        department: 'منابع انسانی',
        hireDate: '1401/03/20',
        employmentType: 'قراردادی',
        jobGroupId: 'jg-3',
        jobGroupName: 'گروه ۱۲ - کارشناسان ارشد تخصصی',
        education: 'کارشناسی مدیریت دولتی',
        phone: '09124447890',
        email: 'f.sadeghi@org.ir',
        status: 'فعال',
        baseSalary: 195000000,
        notes: 'مسئول ثبت و پایش تعهدات پرسنلی و پرونده‌ها',
        createdAt: '1403/01/01',
        updatedAt: '1403/08/01'
      },
      {
        id: 'p-105',
        personnelCode: '10105',
        firstName: 'مهدی',
        lastName: 'نجفی',
        fullName: 'مهدی نجفی',
        nationalId: '0389874561',
        position: 'سرپرست خط تولید و تضمین کیفیت',
        department: 'تولید و عملیات',
        hireDate: '1399/11/12',
        employmentType: 'رسمی',
        jobGroupId: 'jg-2',
        jobGroupName: 'گروه ۱۴ - کارشناسان مسئول و سرپرستان',
        education: 'کارشناسی مهندسی صنایع',
        phone: '09125558901',
        email: 'm.najafi@org.ir',
        status: 'فعال',
        baseSalary: 275000000,
        notes: 'مدیریت شیفت‌های کارگاهی و راندمان خطوط',
        createdAt: '1403/01/01',
        updatedAt: '1403/08/01'
      },
      {
        id: 'p-106',
        personnelCode: '10106',
        firstName: 'سمیرا',
        lastName: 'پژمان',
        fullName: 'سمیرا پژمان',
        nationalId: '0081234567',
        position: 'مسئول دفتر مدیرعامل و دبیرخانه',
        department: 'مدیریت و پشتیبانی',
        hireDate: '1402/01/15',
        employmentType: 'قراردادی',
        jobGroupId: 'jg-5',
        jobGroupName: 'گروه ۸ - متصدیان اداری و پشتیبانی',
        education: 'کاردانی روابط عمومی',
        phone: '09126669012',
        email: 's.pezhman@org.ir',
        status: 'فعال',
        baseSalary: 145000000,
        notes: 'پیگیری مکاتبات اداری و ارجاعات کارگزینی',
        createdAt: '1403/01/01',
        updatedAt: '1403/08/01'
      }
    ],
    karaneh: [
      {
        id: 'k-101-07',
        personnelId: 'p-101',
        personnelCode: '10101',
        fullName: 'رضا قاسمی',
        department: 'فناوری اطلاعات',
        position: 'مدیر فناوری اطلاعات و سامانه‌ها',
        period: '1403-07',
        baseKaraneh: 60000000,
        overtimeBonus: 20000000,
        deductions: 0,
        finalKaraneh: 80000000,
        notes: 'تحویل فاز یک شبکه',
        updatedAt: '1403/07/28'
      },
      {
        id: 'k-102-07',
        personnelId: 'p-102',
        personnelCode: '10102',
        fullName: 'زهرا کریمی',
        department: 'امور مالی و اقتصادی',
        position: 'رئیس حسابداری و بودجه',
        period: '1403-07',
        baseKaraneh: 48000000,
        overtimeBonus: 12000000,
        deductions: 0,
        finalKaraneh: 60000000,
        notes: 'بستن حساب‌های شش‌ماهه',
        updatedAt: '1403/07/28'
      },
      {
        id: 'k-103-07',
        personnelId: 'p-103',
        personnelCode: '10103',
        fullName: 'امیرحسین مرادی',
        department: 'فناوری اطلاعات',
        position: 'کارشناس ارشد شبکه و امنیت',
        period: '1403-07',
        baseKaraneh: 38000000,
        overtimeBonus: 7000000,
        deductions: 0,
        finalKaraneh: 45000000,
        notes: 'پیکربندی فایروال',
        updatedAt: '1403/07/28'
      },
      {
        id: 'k-104-07',
        personnelId: 'p-104',
        personnelCode: '10104',
        fullName: 'فاطمه صادقی',
        department: 'منابع انسانی',
        position: 'کارشناس کارگزینی و تشکیلات',
        period: '1403-07',
        baseKaraneh: 32000000,
        overtimeBonus: 6000000,
        deductions: 0,
        finalKaraneh: 38000000,
        notes: 'ساماندهی پرونده‌های فیزیکی',
        updatedAt: '1403/07/28'
      },
      {
        id: 'k-105-07',
        personnelId: 'p-105',
        personnelCode: '10105',
        fullName: 'مهدی نجفی',
        department: 'تولید و عملیات',
        position: 'سرپرست خط تولید و تضمین کیفیت',
        period: '1403-07',
        baseKaraneh: 46000000,
        overtimeBonus: 14000000,
        deductions: 0,
        finalKaraneh: 60000000,
        notes: 'کاهش ضایعات خط A',
        updatedAt: '1403/07/28'
      },
      {
        id: 'k-106-07',
        personnelId: 'p-106',
        personnelCode: '10106',
        fullName: 'سمیرا پژمان',
        department: 'مدیریت و پشتیبانی',
        position: 'مسئول دفتر مدیرعامل و دبیرخانه',
        period: '1403-07',
        baseKaraneh: 22000000,
        overtimeBonus: 4000000,
        deductions: 0,
        finalKaraneh: 26000000,
        notes: 'نظم در مکاتبات جلسات هیئت‌مدیره',
        updatedAt: '1403/07/28'
      },
      {
        id: 'k-101-08',
        personnelId: 'p-101',
        personnelCode: '10101',
        fullName: 'رضا قاسمی',
        department: 'فناوری اطلاعات',
        position: 'مدیر فناوری اطلاعات و سامانه‌ها',
        period: '1403-08',
        baseKaraneh: 65000000,
        overtimeBonus: 28000000,
        deductions: 0,
        finalKaraneh: 93000000,
        notes: 'راه‌اندازی کامل دیتابیس لوکال و پشتیبانی ۲۴ ساعته (+۱۶.۲۵٪ رشد)',
        updatedAt: '1403/08/29'
      },
      {
        id: 'k-102-08',
        personnelId: 'p-102',
        personnelCode: '10102',
        fullName: 'زهرا کریمی',
        department: 'امور مالی و اقتصادی',
        position: 'رئیس حسابداری و بودجه',
        period: '1403-08',
        baseKaraneh: 52000000,
        overtimeBonus: 16000000,
        deductions: 0,
        finalKaraneh: 68000000,
        notes: 'ارائه گزارش تحلیلی سود و زیان واحدها (+۱۳.۳٪ رشد)',
        updatedAt: '1403/08/29'
      },
      {
        id: 'k-103-08',
        personnelId: 'p-103',
        personnelCode: '10103',
        fullName: 'امیرحسین مرادی',
        department: 'فناوری اطلاعات',
        position: 'کارشناس ارشد شبکه و امنیت',
        period: '1403-08',
        baseKaraneh: 42000000,
        overtimeBonus: 11000000,
        deductions: 0,
        finalKaraneh: 53000000,
        notes: 'پیاده‌سازی رمزنگاری اطلاعات و تونل اینترنتی (+۱۷.۸٪ رشد)',
        updatedAt: '1403/08/29'
      },
      {
        id: 'k-104-08',
        personnelId: 'p-104',
        personnelCode: '10104',
        fullName: 'فاطمه صادقی',
        department: 'منابع انسانی',
        position: 'کارشناس کارگزینی و تشکیلات',
        period: '1403-08',
        baseKaraneh: 34000000,
        overtimeBonus: 8000000,
        deductions: 0,
        finalKaraneh: 42000000,
        notes: 'ورود اطلاعات اکسل پرونده‌های پرسنلی (+۱۰.۵٪ رشد)',
        updatedAt: '1403/08/29'
      },
      {
        id: 'k-105-08',
        personnelId: 'p-105',
        personnelCode: '10105',
        fullName: 'مهدی نجفی',
        department: 'تولید و عملیات',
        position: 'سرپرست خط تولید و تضمین کیفیت',
        period: '1403-08',
        baseKaraneh: 42000000,
        overtimeBonus: 10000000,
        deductions: 4000000,
        finalKaraneh: 48000000,
        notes: 'کسر به دلیل تاخیر در تحویل محموله خط تولید (-۲۰٪ کاهش)',
        updatedAt: '1403/08/29'
      },
      {
        id: 'k-106-08',
        personnelId: 'p-106',
        personnelCode: '10106',
        fullName: 'سمیرا پژمان',
        department: 'مدیریت و پشتیبانی',
        position: 'مسئول دفتر مدیرعامل و دبیرخانه',
        period: '1403-08',
        baseKaraneh: 24000000,
        overtimeBonus: 5000000,
        deductions: 0,
        finalKaraneh: 29000000,
        notes: 'هماهنگی منظم همایش سالانه (+۱۱.۵٪ رشد)',
        updatedAt: '1403/08/29'
      }
    ],
    commitments: [
      {
        id: 'cmt-1',
        personnelId: 'p-101',
        personnelCode: '10101',
        personnelName: 'رضا قاسمی',
        commitmentType: 'تعهد خدمت',
        amount: 1500000000,
        previouslyTakenAmount: 300000000,
        maxAllowedAmount: 2500000000,
        startDate: '1397/02/10',
        endDate: '1407/02/10',
        status: 'جاری و معتبر',
        isArchived: false,
        guarantorName: 'مهندس احمد باقری',
        notes: 'تعهد خدمت ۱۰ ساله بابت بورسیه دوره‌های امنیت پیشرفته'
      },
      {
        id: 'cmt-2',
        personnelId: 'p-102',
        personnelCode: '10102',
        personnelName: 'زهرا کریمی',
        commitmentType: 'تعهد حسابداری',
        amount: 500000000,
        previouslyTakenAmount: 250000000,
        maxAllowedAmount: 1500000000,
        startDate: '1403/05/15',
        endDate: '1405/05/15',
        status: 'جاری و معتبر',
        isArchived: false,
        guarantorName: 'دکتر علیرضا کریمی',
        notes: 'تعهد حسابداری مسئول امور مالی و تنخواه گردان'
      },
      {
        id: 'cmt-3',
        personnelId: 'p-103',
        personnelCode: '10103',
        personnelName: 'امیرحسین مرادی',
        commitmentType: 'سفته حسن انجام کار',
        amount: 800000000,
        previouslyTakenAmount: 0,
        maxAllowedAmount: 1200000000,
        startDate: '1400/07/01',
        endDate: '1404/07/01',
        status: 'جاری و معتبر',
        isArchived: false,
        guarantorName: 'پدر - حسن مرادی',
        notes: 'تضمین اموال رایانه‌ای و دیتاسنتر'
      },
      {
        id: 'cmt-4',
        personnelId: 'p-104',
        personnelCode: '10104',
        personnelName: 'فاطمه صادقی',
        commitmentType: 'تعهد دوره‌های آموزشی',
        amount: 300000000,
        previouslyTakenAmount: 100000000,
        maxAllowedAmount: 600000000,
        startDate: '1402/06/01',
        endDate: '1404/06/01',
        status: 'جاری و معتبر',
        isArchived: false,
        guarantorName: '-',
        notes: 'تعهد خدمت دو ساله پس از گذراندن دوره طبقه‌بندی مشاغل'
      }
    ],
    payroll: [],
    miningVolumes: [
      { id: 'mv-140307-1', period: '1403-07', unitName: 'استخراج و معدن‌کاری', activityType: 'استخراج ماده معدنی', metricTitle: 'استخراج سینه کار اصلی', volumeValue: 44200, targetVolume: 48000, unitLabel: 'تن', status: 'تکمیل‌شده', notes: 'عملکرد مهرماه', updatedAt: '1403/07/30' },
      { id: 'mv-140307-2', period: '1403-07', unitName: 'تراش و باطله‌برداری', activityType: 'باطله‌برداری', metricTitle: 'باطله‌برداری جبهه شمالی', volumeValue: 56000, targetVolume: 58000, unitLabel: 'مترمکعب', status: 'تکمیل‌شده', notes: 'آمار بارگیری و حمل باطله', updatedAt: '1403/07/30' },
      { id: 'mv-140307-3', period: '1403-07', unitName: 'فرآوری و سنگ‌شکن', activityType: 'خردایش و دانه‌بندی', metricTitle: 'خوراک ورودی سنگ‌شکن', volumeValue: 39500, targetVolume: 42000, unitLabel: 'تن', status: 'تکمیل‌شده', notes: 'بهره‌برداری خط یک و دو', updatedAt: '1403/07/30' },
      { id: 'mv-140308-1', period: '1403-08', unitName: 'استخراج و معدن‌کاری', activityType: 'استخراج ماده معدنی', metricTitle: 'استخراج سینه کار اصلی', volumeValue: 49800, targetVolume: 50000, unitLabel: 'تن', status: 'نزدیک به هدف', notes: 'رشد ۱۲.۷ درصدی نسبت به مهرماه', updatedAt: '1403/08/29' },
      { id: 'mv-140308-2', period: '1403-08', unitName: 'تراش و باطله‌برداری', activityType: 'باطله‌برداری', metricTitle: 'باطله‌برداری جبهه شمالی', volumeValue: 63400, targetVolume: 60000, unitLabel: 'مترمکعب', status: 'فراتر از برنامه', notes: 'اضافه‌شدن یک دستگاه دامپتراک', updatedAt: '1403/08/29' },
      { id: 'mv-140308-3', period: '1403-08', unitName: 'فرآوری و سنگ‌شکن', activityType: 'خردایش و دانه‌بندی', metricTitle: 'خوراک ورودی سنگ‌شکن', volumeValue: 45100, targetVolume: 44000, unitLabel: 'تن', status: 'فراتر از برنامه', notes: 'کاهش توقفات خط سنگ‌شکن', updatedAt: '1403/08/29' },
    ],
    miningMachinery: [
      { id: 'mm-1', machineCode: 'EQ-DT-101', machineName: 'دامپتراک بلاز ۴۵ تن شماره ۱', machineType: 'دامپتراک', unitName: 'حمل و نقل و بارگیری', status: 'آماده به کار', issueDescription: 'سالم و فعال در شیفت روز و شب', stoppedSince: '-', estimatedReadyDate: '-', operatorName: 'حسین محمدی', notes: 'آماده سرویس کامل', updatedAt: '1403/08/29' },
      { id: 'mm-2', machineCode: 'EQ-DT-102', machineName: 'دامپتراک کوماتسو HD465 شماره ۲', machineType: 'دامپتراک', unitName: 'حمل و نقل و بارگیری', status: 'آماده به کار', issueDescription: 'فعال در مسیر جبهه استخراج به سنگ‌شکن', stoppedSince: '-', estimatedReadyDate: '-', operatorName: 'مجید کریمی', notes: '', updatedAt: '1403/08/29' },
      { id: 'mm-3', machineCode: 'EQ-EX-201', machineName: 'بیل مکانیکی کوماتسو PC400', machineType: 'بیل مکانیکی', unitName: 'استخراج و معدن‌کاری', status: 'خراب / در تعمیرگاه', issueDescription: 'نشتی جک بوم و تعویض پکینگ هیدرولیک در تعمیرگاه مرکزی', stoppedSince: '1403/08/22', estimatedReadyDate: '1403/08/28', operatorName: 'تیم تعمیرات سنگین', notes: 'کیت پکینگ تامین شد', updatedAt: '1403/08/29' },
      { id: 'mm-4', machineCode: 'EQ-LD-301', machineName: 'لودر کاترپیلار 966H شماره ۱', machineType: 'لودر', unitName: 'فرآوری و سنگ‌شکن', status: 'در انتظار قطعه', issueDescription: 'نیاز به تعویض پمپ گیربکس و فیلترهای فشار قوی', stoppedSince: '1403/08/19', estimatedReadyDate: '1403/09/02', operatorName: 'واحد تعمیرگاه', notes: 'درخواست خرید فوری ارسال شده', updatedAt: '1403/08/29' },
      { id: 'mm-5', machineCode: 'EQ-BD-401', machineName: 'بولدوزر کوماتسو D155A', machineType: 'بولدوزر', unitName: 'تراش و باطله‌برداری', status: 'سرویس دوره‌ای', issueDescription: 'تعویض روغن ۵۰۰ ساعته و آچارکشی زیربندی', stoppedSince: '1403/08/26', estimatedReadyDate: '1403/08/27', operatorName: 'سرویسکار سیار', notes: 'تحویل در شیفت صبح', updatedAt: '1403/08/29' },
    ],
    unitReports: [
      {
        id: 'ur-140308-1',
        period: '1403-08',
        unitName: 'واحد فرآوری و سنگ‌شکن',
        reportCategory: 'تولید و فرآوری',
        metricName: 'خوراک ورودی به سنگ‌شکن اولیه',
        actualValue: 45100,
        previousValue: 39500,
        targetValue: 44000,
        unitLabel: 'تن',
        status: 'تایید شده',
        submittedBy: 'سرپرست سنگ‌شکن',
        notes: 'افزایش راندمان خط خردایش شماره ۱ و ۲',
        rawFields: { 'شیفت فعال': '۳ شیفت', 'ساعات کارکرد مفید': 612, 'ضریب دسترسی': '۹۴٪' },
        updatedAt: '1403/08/29',
      },
      {
        id: 'ur-140308-2',
        period: '1403-08',
        unitName: 'واحد حفاری و آتشباری',
        reportCategory: 'عملیات استخراج',
        metricName: 'متراژ حفاری چال‌های انفجاری',
        actualValue: 12850,
        previousValue: 11400,
        targetValue: 12500,
        unitLabel: 'متر',
        status: 'تایید شده',
        submittedBy: 'واحد آتشباری معدن',
        notes: 'تکمیل الگوی حفاری پله ۴ و ۵ شمالی',
        rawFields: { 'تعداد چال': 1420, 'مصرف ماده منفجره (کیلوگرم)': 18400 },
        updatedAt: '1403/08/29',
      },
      {
        id: 'ur-140308-3',
        period: '1403-08',
        unitName: 'واحد ایمنی، بهداشت و محیط زیست (HSE)',
        reportCategory: 'ایمنی و بازرسی',
        metricName: 'نرخ انطباق ایمنی شیفت‌های معدن',
        actualValue: 98.5,
        previousValue: 96.2,
        targetValue: 98,
        unitLabel: 'درصد',
        status: 'تایید شده',
        submittedBy: 'مسئول HSE',
        notes: 'صفر بودن حوادث منجر به فوت یا توقف کار',
        rawFields: { 'تعداد بازرسی': 64, 'مانور ایمنی برگزارشده': 3 },
        updatedAt: '1403/08/29',
      },
      {
        id: 'ur-140308-4',
        period: '1403-08',
        unitName: 'واحد انبار، تدارکات و بازرگانی',
        reportCategory: 'پشتیبانی و تامین',
        metricName: 'نرخ تامین به‌موقع قطعات مصرفی',
        actualValue: 92,
        previousValue: 87,
        targetValue: 95,
        unitLabel: 'درصد',
        status: 'در انتظار بررسی',
        submittedBy: 'واحد انبار مرکزی',
        notes: 'سفارش‌گذاری فوری پمپ گیربکس لودر 966H',
        rawFields: { 'تعداد حواله صادره': 318, 'اقلام بحرانی در مسیر': 4 },
        updatedAt: '1403/08/29',
      },
    ],
    auditLogs: [] as any[],
  };
}

// Create rolling snapshot backup before destructive/major writes (never deletes primary data)
function createSafetySnapshot(reason: string) {
  try {
    if (!fs.existsSync(DB_FILE)) return;
    const timestamp = new Date().toISOString().replace(/[:.]/g, '-');
    const snapPath = path.join(BACKUP_DIR, `snapshot_${reason}_${timestamp}.json`);
    fs.copyFileSync(DB_FILE, snapPath);
    // Keep only latest 10 snapshots to save disk space
    const files = fs.readdirSync(BACKUP_DIR)
      .filter((f) => f.startsWith('snapshot_') && f.endsWith('.json'))
      .sort()
      .reverse();
    for (const oldFile of files.slice(10)) {
      fs.unlinkSync(path.join(BACKUP_DIR, oldFile));
    }
  } catch (err) {
    console.error('Snapshot backup warning:', err);
  }
}

// Load database non-destructively from disk
function loadDatabase() {
  try {
    if (!fs.existsSync(DB_FILE)) {
      const initial = getInitialDatabase();
      fs.writeFileSync(DB_FILE, JSON.stringify(initial, null, 2), 'utf-8');
      return initial;
    }
    const raw = fs.readFileSync(DB_FILE, 'utf-8');
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed.jobClassifications)) {
      parsed.jobClassifications = [];
    }
    if (!Array.isArray(parsed.commitments)) {
      parsed.commitments = [];
    }
    if (!Array.isArray(parsed.jobGroups)) {
      parsed.jobGroups = [];
    }
    if (!Array.isArray(parsed.personnel)) {
      parsed.personnel = [];
    }
    if (!Array.isArray(parsed.karaneh)) {
      parsed.karaneh = [];
    }
    if (!Array.isArray(parsed.users)) {
      parsed.users = [];
    }
    if (!Array.isArray(parsed.payroll)) {
      parsed.payroll = [];
    }
    if (!Array.isArray(parsed.miningVolumes)) {
      parsed.miningVolumes = [];
    }
    if (!Array.isArray(parsed.miningMachinery)) {
      parsed.miningMachinery = [];
    }
    if (!Array.isArray(parsed.unitReports)) {
      parsed.unitReports = [];
    }
    if (!Array.isArray(parsed.auditLogs)) {
      parsed.auditLogs = [];
    }
    return parsed;
  } catch (err) {
    console.error('Error reading local database file:', err);
    return getInitialDatabase();
  }
}

// Atomic save to disk (writes temp file first, then renames atomically)
function saveDatabase(data: any): boolean {
  try {
    const tmpFile = `${DB_FILE}.tmp`;
    fs.writeFileSync(tmpFile, JSON.stringify(data, null, 2), 'utf-8');
    fs.renameSync(tmpFile, DB_FILE);
    return true;
  } catch (err) {
    console.error('Error saving database to disk:', err);
    return false;
  }
}

let postgresHydrated = false;
let postgresHydrationPromise: Promise<void> | null = null;
let postgresSyncChain: Promise<void> = Promise.resolve();

// Lazy request-time PostgreSQL hydration (never executes at startup)
async function ensurePostgresHydrated(): Promise<void> {
  if (postgresHydrated || !isPostgresConfigured()) return;
  if (!postgresHydrationPromise) {
    postgresHydrationPromise = (async () => {
      try {
        const pgSnap = await loadSnapshotFromPostgres();
        const localDb = loadDatabase();
        if (pgSnap && (pgSnap.users.length > 0 || pgSnap.personnel.length > 0)) {
          const localUserPassById = new Map<string, string>();
          for (const lu of localDb.users || []) {
            if (lu?.id && lu?.password) localUserPassById.set(String(lu.id), String(lu.password));
          }
          const mergedUsers = (pgSnap.users.length > 0 ? pgSnap.users : localDb.users).map((u: any) => ({
            ...u,
            password: u.password || localUserPassById.get(String(u.id)) || '',
          }));
          saveDatabase({
            ...localDb,
            users: mergedUsers,
            jobGroups: pgSnap.jobGroups.length > 0 ? pgSnap.jobGroups : localDb.jobGroups,
            personnel: pgSnap.personnel.length > 0 ? pgSnap.personnel : localDb.personnel,
            jobClassifications: pgSnap.jobClassifications,
            karaneh: pgSnap.karaneh,
            commitments: pgSnap.commitments,
            payroll: pgSnap.payroll,
            miningVolumes: (pgSnap.miningVolumes && pgSnap.miningVolumes.length > 0) ? pgSnap.miningVolumes : (localDb.miningVolumes || []),
            miningMachinery: (pgSnap.miningMachinery && pgSnap.miningMachinery.length > 0) ? pgSnap.miningMachinery : (localDb.miningMachinery || []),
            unitReports: (pgSnap.unitReports && pgSnap.unitReports.length > 0) ? pgSnap.unitReports : (localDb.unitReports || []),
            auditLogs: Array.isArray(localDb.auditLogs) ? localDb.auditLogs : [],
          });
        } else {
          // Non-destructive initial migration from existing local JSON baseline into PostgreSQL
          await syncSnapshotToPostgres(localDb);
        }
        postgresHydrated = true;
      } catch (err) {
        console.error('Lazy PostgreSQL hydration failed:', err);
        postgresHydrationPromise = null;
      }
    })();
  }
  await postgresHydrationPromise;
}

// Persist atomically to disk and serialize PostgreSQL synchronization
async function persistDatabase(data: any): Promise<boolean> {
  const savedDisk = saveDatabase(data);
  if (isPostgresConfigured()) {
    const run = postgresSyncChain.then(() => syncSnapshotToPostgres(data));
    postgresSyncChain = run.catch(() => undefined);
    await run;
  }
  return savedDisk;
}

// Ensure database exists & auto-hash any legacy plaintext passwords non-destructively
function initializeDatabaseSecurity() {
  const db = loadDatabase();
  let changed = false;
  for (const u of db.users) {
    if (u.password && !String(u.password).startsWith('scrypt$')) {
      u.password = hashPassword(String(u.password));
      changed = true;
    }
  }
  if (changed) {
    createSafetySnapshot('pre_hash_migration');
    saveDatabase(db);
  }
}
initializeDatabaseSecurity();

// ================= AUTH & RBAC MIDDLEWARE =================

interface AuthenticatedRequest extends Request {
  authUser?: any;
}

function isSuperAdminUser(user: any): boolean {
  return Boolean(user && (user.role === 'super_admin' || user.username === 'javadabadiyan'));
}

function getEmptyPermissionsServer() {
  return {
    personnel: { view: false, create: false, edit: false, delete: false, deleteAll: false, importExcel: false, exportExcel: false, viewSalary: false, documents: false },
    karaneh: { view: false, create: false, edit: false, delete: false, deleteAll: false, importExcel: false, exportExcel: false, viewAnalytics: false, exportAnalytics: false, submit: false, allowedUnits: [] as string[] },
    finalKaraneh: { view: false, edit: false, delete: false, deleteAll: false, exportExcel: false },
    jobGroups: { view: false, create: false, edit: false, delete: false, deleteAll: false, importExcel: false, exportExcel: false },
    commitments: { view: false, create: false, edit: false, delete: false, deleteAll: false, print: false, archive: false, importExcel: false, exportExcel: false },
    payroll: { view: false, create: false, edit: false, delete: false, deleteAll: false, importExcel: false, exportExcel: false },
    users: { view: false, create: false, edit: false, delete: false, deleteAll: false, importExcel: false, exportExcel: false },
    system: { dashboardStats: false, backupDatabase: false, restoreDatabase: false, securityLogs: false },
    smartDashboard: { view: false, exportExcel: false, print: false },
    ceoDashboard: { view: false, create: false, edit: false, delete: false, deleteAll: false, importExcel: false, exportExcel: false, print: false },
    unitOperations: { view: false, create: false, edit: false, delete: false, deleteAll: false, importExcel: false, exportExcel: false, allowedUnits: [] as string[] },
    canManagePersonnel: false,
    canManageKaraneh: false,
    canManageJobGroups: false,
    canManageCommitments: false,
    canManageUsers: false,
    canExportExcel: false,
    canImportExcel: false,
    canBackupRestore: false,
  };
}

function getFullAdminPermissionsServer() {
  return {
    personnel: { view: true, create: true, edit: true, delete: true, deleteAll: true, importExcel: true, exportExcel: true, viewSalary: true, documents: true },
    karaneh: { view: true, create: true, edit: true, delete: true, deleteAll: true, importExcel: true, exportExcel: true, viewAnalytics: true, exportAnalytics: true, submit: true, allowedUnits: [] as string[] },
    finalKaraneh: { view: true, edit: true, delete: true, deleteAll: true, exportExcel: true },
    jobGroups: { view: true, create: true, edit: true, delete: true, deleteAll: true, importExcel: true, exportExcel: true },
    commitments: { view: true, create: true, edit: true, delete: true, deleteAll: true, print: true, archive: true, importExcel: true, exportExcel: true },
    payroll: { view: true, create: true, edit: true, delete: true, deleteAll: true, importExcel: true, exportExcel: true },
    users: { view: true, create: true, edit: true, delete: true, deleteAll: true, importExcel: true, exportExcel: true },
    system: { dashboardStats: true, backupDatabase: true, restoreDatabase: true, securityLogs: true },
    smartDashboard: { view: true, exportExcel: true, print: true },
    ceoDashboard: { view: true, create: true, edit: true, delete: true, deleteAll: true, importExcel: true, exportExcel: true, print: true },
    unitOperations: { view: true, create: true, edit: true, delete: true, deleteAll: true, importExcel: true, exportExcel: true, allowedUnits: [] as string[] },
    canManagePersonnel: true,
    canManageKaraneh: true,
    canManageJobGroups: true,
    canManageCommitments: true,
    canManageUsers: true,
    canExportExcel: true,
    canImportExcel: true,
    canBackupRestore: true,
  };
}

function syncLegacyPermissionsServer(perms: any) {
  return {
    ...perms,
    canManagePersonnel: Boolean(perms.personnel.create || perms.personnel.edit || perms.personnel.delete),
    canManageKaraneh: Boolean(perms.karaneh.create || perms.karaneh.edit || perms.karaneh.delete),
    canManageJobGroups: Boolean(perms.jobGroups.create || perms.jobGroups.edit || perms.jobGroups.delete),
    canManageCommitments: Boolean(perms.commitments.create || perms.commitments.edit || perms.commitments.delete),
    canManageUsers: Boolean(perms.users.create || perms.users.edit || perms.users.delete),
    canExportExcel: Boolean(
      perms.personnel.exportExcel ||
      perms.karaneh.exportExcel ||
      perms.karaneh.exportAnalytics ||
      perms.finalKaraneh?.exportExcel ||
      perms.jobGroups.exportExcel ||
      perms.commitments.exportExcel ||
      perms.payroll.exportExcel ||
      perms.users.exportExcel ||
      perms.smartDashboard.exportExcel ||
      perms.ceoDashboard.exportExcel ||
      perms.unitOperations.exportExcel
    ),
    canImportExcel: Boolean(
      perms.personnel.importExcel ||
      perms.karaneh.importExcel ||
      perms.jobGroups.importExcel ||
      perms.commitments.importExcel ||
      perms.payroll.importExcel ||
      perms.users.importExcel ||
      perms.ceoDashboard.importExcel ||
      perms.unitOperations.importExcel
    ),
    canBackupRestore: Boolean(perms.system.backupDatabase || perms.system.restoreDatabase),
  };
}

function normalizePermissionsServer(raw: any) {
  if (!raw || typeof raw !== 'object') return getEmptyPermissionsServer();

  const hasModernSchema = Boolean(
    (raw.personnel && typeof raw.personnel === 'object') ||
    (raw.karaneh && typeof raw.karaneh === 'object') ||
    (raw.finalKaraneh && typeof raw.finalKaraneh === 'object') ||
    (raw.jobGroups && typeof raw.jobGroups === 'object') ||
    (raw.commitments && typeof raw.commitments === 'object') ||
    (raw.payroll && typeof raw.payroll === 'object') ||
    (raw.users && typeof raw.users === 'object') ||
    (raw.system && typeof raw.system === 'object') ||
    (raw.smartDashboard && typeof raw.smartDashboard === 'object') ||
    (raw.ceoDashboard && typeof raw.ceoDashboard === 'object') ||
    (raw.unitOperations && typeof raw.unitOperations === 'object')
  );

  if (!hasModernSchema) {
    const lp = raw.canManagePersonnel === true;
    const lk = raw.canManageKaraneh === true;
    const lj = raw.canManageJobGroups === true;
    const lc = raw.canManageCommitments === true;
    const lu = raw.canManageUsers === true;
    const le = raw.canExportExcel === true;
    const li = raw.canImportExcel === true;
    const lb = raw.canBackupRestore === true;

    return syncLegacyPermissionsServer({
      personnel: { view: lp, create: lp, edit: lp, delete: lp && lu, deleteAll: false, importExcel: lp && li, exportExcel: lp && le, viewSalary: lp, documents: lp },
      karaneh: { view: lk, create: lk, edit: lk, delete: lk && lu, deleteAll: false, importExcel: lk && li, exportExcel: lk && le, viewAnalytics: lk, exportAnalytics: lk && le, submit: false, allowedUnits: [] as string[] },
      finalKaraneh: { view: false, edit: false, delete: false, deleteAll: false, exportExcel: false },
      jobGroups: { view: lj, create: lj, edit: lj, delete: lj && lu, deleteAll: false, importExcel: lj && li, exportExcel: lj && le },
      commitments: { view: lc, create: lc, edit: lc, delete: lc && lu, deleteAll: false, print: lc, archive: lc, importExcel: lc && li, exportExcel: lc && le },
      payroll: { view: lk || lp, create: lk || lp, edit: lk || lp, delete: (lk || lp) && lu, deleteAll: false, importExcel: (lk || lp) && li, exportExcel: (lk || lp) && le },
      users: { view: lu, create: lu, edit: lu, delete: lu, deleteAll: false, importExcel: lu && li, exportExcel: lu && le },
      system: { dashboardStats: lp || lk || lj || lc || lu, backupDatabase: lb, restoreDatabase: lb, securityLogs: false },
      smartDashboard: { view: false, exportExcel: false, print: false },
      ceoDashboard: { view: false, create: false, edit: false, delete: false, deleteAll: false, importExcel: false, exportExcel: false, print: false },
      unitOperations: { view: false, create: false, edit: false, delete: false, deleteAll: false, importExcel: false, exportExcel: false, allowedUnits: [] },
    });
  }

  const p = raw.personnel || {};
  const k = raw.karaneh || {};
  const fk = raw.finalKaraneh || {};
  const jg = raw.jobGroups || {};
  const c = raw.commitments || {};
  const pr = raw.payroll || {};
  const u = raw.users || {};
  const s = raw.system || {};
  const sd = raw.smartDashboard || {};
  const cd = raw.ceoDashboard || {};
  const uo = raw.unitOperations || {};
  const b = (v: any) => v === true;

  return syncLegacyPermissionsServer({
    personnel: { view: b(p.view), create: b(p.create), edit: b(p.edit), delete: b(p.delete), deleteAll: b(p.deleteAll), importExcel: b(p.importExcel), exportExcel: b(p.exportExcel), viewSalary: b(p.viewSalary), documents: b(p.documents) },
    karaneh: {
      view: b(k.view),
      create: b(k.create),
      edit: b(k.edit),
      delete: b(k.delete),
      deleteAll: b(k.deleteAll),
      importExcel: b(k.importExcel),
      exportExcel: b(k.exportExcel),
      viewAnalytics: k.viewAnalytics === undefined ? b(k.view) : b(k.viewAnalytics),
      exportAnalytics: k.exportAnalytics === undefined ? b(k.exportExcel) : b(k.exportAnalytics),
      submit: b(k.submit),
      allowedUnits: Array.isArray(k.allowedUnits) ? k.allowedUnits.map(String).filter(Boolean) : [],
    },
    finalKaraneh: {
      view: b(fk.view),
      edit: b(fk.edit),
      delete: b(fk.delete),
      deleteAll: b(fk.deleteAll),
      exportExcel: b(fk.exportExcel),
    },
    jobGroups: { view: b(jg.view), create: b(jg.create), edit: b(jg.edit), delete: b(jg.delete), deleteAll: b(jg.deleteAll), importExcel: b(jg.importExcel), exportExcel: b(jg.exportExcel) },
    commitments: { view: b(c.view), create: b(c.create), edit: b(c.edit), delete: b(c.delete), deleteAll: b(c.deleteAll), print: b(c.print), archive: b(c.archive), importExcel: b(c.importExcel), exportExcel: b(c.exportExcel) },
    payroll: { view: b(pr.view), create: b(pr.create), edit: b(pr.edit), delete: b(pr.delete), deleteAll: b(pr.deleteAll), importExcel: b(pr.importExcel), exportExcel: b(pr.exportExcel) },
    users: { view: b(u.view), create: b(u.create), edit: b(u.edit), delete: b(u.delete), deleteAll: b(u.deleteAll), importExcel: b(u.importExcel), exportExcel: b(u.exportExcel) },
    system: { dashboardStats: b(s.dashboardStats), backupDatabase: b(s.backupDatabase), restoreDatabase: b(s.restoreDatabase), securityLogs: b(s.securityLogs) },
    smartDashboard: { view: b(sd.view), exportExcel: b(sd.exportExcel), print: b(sd.print) },
    ceoDashboard: { view: b(cd.view), create: b(cd.create), edit: b(cd.edit), delete: b(cd.delete), deleteAll: b(cd.deleteAll), importExcel: b(cd.importExcel), exportExcel: b(cd.exportExcel), print: b(cd.print) },
    unitOperations: { view: b(uo.view), create: b(uo.create), edit: b(uo.edit), delete: b(uo.delete), deleteAll: b(uo.deleteAll), importExcel: b(uo.importExcel), exportExcel: b(uo.exportExcel), allowedUnits: Array.isArray(uo.allowedUnits) ? uo.allowedUnits.map(String) : [] },
  });
}

function sanitizeUserServer(user: any) {
  if (!user || typeof user !== 'object') return user;
  const { password: _, ...rest } = user;
  return {
    ...rest,
    permissions: isSuperAdminUser(user)
      ? getFullAdminPermissionsServer()
      : normalizePermissionsServer(user.permissions),
  };
}

function checkPermission(user: any, section: string, action: string): boolean {
  if (!user || !user.isActive) return false;
  if (isSuperAdminUser(user)) return true;
  const perms: any = normalizePermissionsServer(user.permissions);
  return Boolean(perms?.[section]?.[action] === true);
}

function isCeoExecutiveUser(user: any): boolean {
  if (!user || user.isActive === false) return false;
  if (isSuperAdminUser(user)) return true;
  const perms: any = normalizePermissionsServer(user.permissions);
  if (perms?.ceoDashboard?.view === true) return true;
  const roleStr = String(user.role || '').replace(/\u200c/g, ' ').trim().toLowerCase();
  return roleStr.includes('مدیر عامل') || roleStr.includes('مدیرعامل') || roleStr === 'ceo';
}

function canReadAllCompanyData(user: any, section: string, action = 'view'): boolean {
  return checkPermission(user, section, action) || isCeoExecutiveUser(user);
}

function getAllowedUnitsForUser(user: any): string[] {
  const raw = user?.permissions?.unitOperations?.allowedUnits;
  if (!Array.isArray(raw)) return [];
  return raw.map((x: any) => String(x || '').trim()).filter(Boolean);
}

function isUnitAllowedForUser(user: any, unitName?: string): boolean {
  if (!user || !user.isActive) return false;
  if (isCeoExecutiveUser(user)) return true;
  if (!checkPermission(user, 'unitOperations', 'view')) return false;
  const allowed = getAllowedUnitsForUser(user);
  if (allowed.length === 0) return true;
  if (!unitName) return false;
  const norm = normPayrollKey(unitName);
  return allowed.some((a) => {
    const na = normPayrollKey(a);
    return na === norm || norm.includes(na) || na.includes(norm);
  });
}

function isDispatchingUnitExplicitlyAllowedServer(user: any): boolean {
  if (!user || !user.isActive) return false;
  if (isCeoExecutiveUser(user)) return true;
  if (!checkPermission(user, 'unitOperations', 'view')) return false;
  const allowed = getAllowedUnitsForUser(user);
  if (allowed.length === 0) return true;
  return allowed.some((a) => normPayrollKey(a).includes('دیسپچینگ'));
}

function isWorkshopUnitExplicitlyAllowedServer(user: any): boolean {
  if (!user || !user.isActive) return false;
  if (isCeoExecutiveUser(user)) return true;
  if (!checkPermission(user, 'unitOperations', 'view')) return false;
  const allowed = getAllowedUnitsForUser(user);
  if (allowed.length === 0) return true;
  return allowed.some((a) => normPayrollKey(a).includes('تعمیرگاه'));
}

function isWorkshopOrUnitAllowed(user: any, unitName?: string): boolean {
  return isWorkshopUnitExplicitlyAllowedServer(user) || isUnitAllowedForUser(user, unitName);
}

function isDispatchingOrUnitAllowed(user: any, unitName?: string): boolean {
  return isDispatchingUnitExplicitlyAllowedServer(user) || isUnitAllowedForUser(user, unitName);
}

function hasMiningOrUnitPerm(user: any, action: string): boolean {
  if (action === 'view' && isCeoExecutiveUser(user)) return true;
  return checkPermission(user, 'ceoDashboard', action) || checkPermission(user, 'unitOperations', action);
}

function getKaranehAllowedUnitsForUser(user: any): string[] {
  const raw = user?.permissions?.karaneh?.allowedUnits;
  if (!Array.isArray(raw)) return [];
  return raw.map((x: any) => String(x || '').trim()).filter(Boolean);
}

function hasFullKaranehScope(user: any): boolean {
  return Boolean(user && user.isActive && (isSuperAdminUser(user) || isCeoExecutiveUser(user)));
}

function isKaranehUnitAllowedForUser(user: any, deptName?: string): boolean {
  if (!user || !user.isActive) return false;
  if (hasFullKaranehScope(user)) return true;
  const allowed = getKaranehAllowedUnitsForUser(user);
  if (allowed.length === 0) return true;
  if (!deptName) return false;
  const norm = normPayrollKey(deptName);
  return allowed.some((a) => {
    const na = normPayrollKey(a);
    return na === norm || norm.includes(na) || na.includes(norm);
  });
}

function isOwnKaranehRecord(rec: any, user: any): boolean {
  if (!rec || !user) return false;
  const uid = String(user.id || '').trim();
  const uname = String(user.username || '').trim().toLowerCase();
  const createdById = String(rec.createdByUserId || '').trim();
  if (createdById) {
    return Boolean(uid && createdById === uid);
  }
  const updatedById = String(rec.updatedByUserId || '').trim();
  if (updatedById) {
    return Boolean(uid && updatedById === uid);
  }
  const createdByU = String(rec.createdByUsername || '').trim().toLowerCase();
  if (createdByU) {
    return Boolean(uname && createdByU === uname);
  }
  const updatedByU = String(rec.updatedByUsername || '').trim().toLowerCase();
  if (updatedByU) {
    return Boolean(uname && updatedByU === uname);
  }
  return false;
}

function buildCreatedByMetaServer(authUser: any, existing?: any) {
  const existingUid = String(existing?.createdByUserId || '').trim();
  const existingUname = String(existing?.createdByUsername || '').trim();
  const existingName = String(existing?.createdByName || '').trim();
  return {
    createdByUserId: existingUid || String(authUser?.id || ''),
    createdByUsername: existingUname || String(authUser?.username || ''),
    createdByName: existingName || String(authUser?.fullName || authUser?.username || ''),
  };
}

function resolveCeoProfileServer(usersList: any[]): { fullName: string; role: string } | null {
  const candidates = (usersList || []).filter((u: any) => u && u.isActive !== false);
  const isCeoRole = (role?: string) => {
    const r = String(role || '').replace(/\u200c/g, ' ').toLowerCase();
    return r.includes('مدیر عامل') || r.includes('مدیرعامل') || r === 'ceo';
  };
  const byRoleNonAdmin = candidates.find((u: any) => !isSuperAdminUser(u) && isCeoRole(u.role));
  const byRoleAny = candidates.find((u: any) => isCeoRole(u.role));
  const byPermission = candidates.find(
    (u: any) =>
      u.username !== 'javadabadiyan' &&
      !isSuperAdminUser(u) &&
      Boolean(u.permissions?.ceoDashboard?.view)
  );
  const matched = byRoleNonAdmin || byRoleAny || byPermission;
  if (!matched?.fullName?.trim()) return null;
  return {
    fullName: String(matched.fullName).trim(),
    role: String(matched.role || '').trim() || 'مدیر عامل شرکت نگین پرتو نصر',
  };
}

async function requireAuth(req: AuthenticatedRequest, res: Response, next: NextFunction) {
  const authHeader = req.headers.authorization || '';
  const token = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
  if (!token) {
    return res.status(401).json({ success: false, message: 'احراز هویت انجام نشده است. لطفاً مجدداً وارد شوید.' });
  }

  const db = loadDatabase();
  const verified = verifyAuthToken(token);
  if (verified) {
    const user = db.users.find((u: any) => u.id === verified.uid);
    if (!user || !user.isActive) {
      return res.status(403).json({ success: false, message: 'حساب کاربری یافت نشد یا غیرفعال شده است.' });
    }
    req.authUser = user;
    return next();
  }

  // Fallback verification via Firebase Admin SDK Bearer ID token
  try {
    const decoded = await verifyFirebaseBearerToken(token);
    const fbEmail = String(decoded.email || '').trim().toLowerCase();
    const user = db.users.find(
      (u: any) =>
        (u.uid && u.uid === decoded.uid) ||
        (fbEmail && u.email && String(u.email).trim().toLowerCase() === fbEmail) ||
        (fbEmail === 'javadabadiyangoshi@gmail.com' && (u.username === 'javadabadiyan' || u.role === 'super_admin'))
    );
    if (!user || !user.isActive) {
      return res.status(403).json({ success: false, message: 'حساب کاربری مجاز برای این توکن یافت نشد یا غیرفعال است.' });
    }
    req.authUser = user;
    return next();
  } catch {
    return res.status(401).json({ success: false, message: 'نشست کاربری منقضی یا نامعتبر است. لطفاً مجدداً وارد شوید.' });
  }
}

function requirePerm(section: string, action: string) {
  return (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
    if (!checkPermission(req.authUser, section, action)) {
      return res.status(403).json({ success: false, message: 'شما مجوز لازم برای انجام این عملیات را ندارید.' });
    }
    next();
  };
}

// Lazy PostgreSQL hydration triggered strictly on incoming API requests
app.use('/api', async (_req: Request, _res: Response, next: NextFunction) => {
  await ensurePostgresHydrated();
  next();
});

// ================= API ROUTES =================

app.get('/api/health', (_req: Request, res: Response) => {
  res.json({ success: true, engine: 'node' });
});

// 1. Auth: Login & Session Verify
app.post('/api/auth/login', async (req: Request, res: Response) => {
  const { username, password } = req.body;
  if (!username || !password) {
    return res.status(400).json({ success: false, message: 'لطفاً نام کاربری و رمز عبور را وارد کنید.' });
  }
  const db = loadDatabase();
  const user = db.users.find((u: any) => u.username === String(username).trim());

  if (!user) {
    return res.status(401).json({ success: false, message: 'نام کاربری یا رمز عبور اشتباه است.' });
  }

  const check = verifyPassword(String(password), String(user.password || ''));
  if (!check.valid) {
    return res.status(401).json({ success: false, message: 'نام کاربری یا رمز عبور اشتباه است.' });
  }

  if (!user.isActive) {
    return res.status(403).json({ success: false, message: 'حساب کاربری شما غیرفعال شده است. لطفاً با مدیر ارشد تماس بگیرید.' });
  }

  try {
    if (check.needsMigration) {
      user.password = hashPassword(String(password));
    }
    user.lastLogin = faDateTimeServer();
    recordAuditLogServer(db, user, {
      module: 'auth',
      action: 'login',
      targetId: user.id,
      targetLabel: user.username,
      summary: `ورود موفق کاربر «${user.fullName || user.username}» به سامانه`,
    });
    await persistDatabase(db);

    return res.json({
      success: true,
      data: {
        user: sanitizeUserServer(user),
        token: createAuthToken(user),
        expiresAt: Date.now() + TOKEN_TTL_MS,
        ceoProfile: resolveCeoProfileServer(db.users),
      }
    });
  } catch (error) {
    console.error('Login persistence error:', error);
    return res.status(500).json({ success: false, message: 'خطا در برقراری ارتباط با پایگاه داده.' });
  }
});

app.post('/api/auth/firebase-login', async (req: Request, res: Response) => {
  const { idToken } = req.body || {};
  if (!idToken || typeof idToken !== 'string') {
    return res.status(400).json({ success: false, message: 'توکن احراز هویت گوگل ارسال نشده است.' });
  }

  if (!firebaseConfig?.projectId) {
    return res.status(503).json({ success: false, message: 'پیکربندی فایربیس روی سرور یافت نشد.' });
  }

  try {
    const decoded = await verifyFirebaseBearerToken(idToken);
    if (!decoded?.email || !decoded?.email_verified) {
      return res.status(401).json({ success: false, message: 'حساب گوگل باید دارای ایمیل تأییدشده باشد.' });
    }

    const email = String(decoded.email).trim().toLowerCase();
    const db = loadDatabase();
    let user =
      email === 'javadabadiyangoshi@gmail.com'
        ? db.users.find((u: any) => u.username === 'javadabadiyan' || u.role === 'super_admin')
        : db.users.find(
            (u: any) =>
              (u.uid && u.uid === decoded.uid) ||
              (u.email && String(u.email).trim().toLowerCase() === email) ||
              String(u.username || '').trim().toLowerCase() === email.split('@')[0]
          );

    if (!user) {
      return res.status(403).json({
        success: false,
        message: `ایمیل ${email} در لیست کاربران مجاز سامانه ثبت نشده است. لطفاً ابتدا از پنل مدیریت کاربران، ایمیل را ثبت کنید یا با نام کاربری وارد شوید.`,
      });
    }

    if (!user.isActive) {
      return res.status(403).json({ success: false, message: 'حساب کاربری شما غیرفعال شده است.' });
    }

    user.uid = decoded.uid;
    user.email = email;
    user.lastLogin = faDateTimeServer();
    recordAuditLogServer(db, user, {
      module: 'auth',
      action: 'login',
      targetId: user.id,
      targetLabel: user.username,
      summary: `ورود با حساب گوگل توسط «${user.fullName || user.username}»`,
    });
    await persistDatabase(db);
    await linkUserFirebaseUid(user.id, decoded.uid, email).catch(() =>
      getOrCreateUserByUid(decoded.uid, email, {
        id: user.id,
        username: user.username,
        fullName: user.fullName,
        role: user.role,
        permissions: user.permissions || {},
      })
    );

    return res.json({
      success: true,
      data: {
        user: sanitizeUserServer(user),
        token: createAuthToken(user),
        expiresAt: Date.now() + TOKEN_TTL_MS,
        ceoProfile: resolveCeoProfileServer(db.users),
      },
    });
  } catch (err) {
    console.error('Firebase login verification error:', err);
    return res.status(401).json({ success: false, message: 'اعتبارسنجی توکن گوگل توسط فایربیس ناموفق بود.' });
  }
});

app.get('/api/auth/me', requireAuth, (req: AuthenticatedRequest, res: Response) => {
  const db = loadDatabase();
  res.json({
    success: true,
    data: sanitizeUserServer(req.authUser),
    ceoProfile: resolveCeoProfileServer(db.users),
  });
});

const handleChangeOwnPasswordServer = async (req: AuthenticatedRequest, res: Response) => {
  const currentPassword = typeof req.body?.currentPassword === 'string' ? req.body.currentPassword : '';
  const newPassword = typeof req.body?.newPassword === 'string' ? req.body.newPassword : '';
  if (!currentPassword || !newPassword) {
    return res.status(400).json({ success: false, message: 'رمز عبور فعلی و رمز عبور جدید الزامی هستند.' });
  }
  if (newPassword.length < 6 || newPassword.length > 128) {
    return res.status(400).json({ success: false, message: 'رمز عبور جدید باید حداقل ۶ و حداکثر ۱۲۸ کاراکتر باشد.' });
  }
  if (currentPassword === newPassword) {
    return res.status(400).json({ success: false, message: 'رمز عبور جدید نباید با رمز عبور فعلی یکسان باشد.' });
  }

  const db = loadDatabase();
  const idx = db.users.findIndex((u: any) => u.id === req.authUser?.id);
  if (idx === -1) {
    return res.status(404).json({ success: false, message: 'حساب کاربری یافت نشد.' });
  }
  const user = db.users[idx];
  const check = verifyPassword(currentPassword, String(user.password || ''));
  if (!check.valid) {
    return res.status(400).json({ success: false, message: 'رمز عبور فعلی اشتباه است.' });
  }

  db.users[idx] = {
    ...user,
    password: hashPassword(newPassword),
    ...buildEditorMetaServer(user),
  };
  recordAuditLogServer(db, user, {
    module: 'auth',
    action: 'update',
    targetId: user.id,
    targetLabel: `${user.fullName || user.username} (${user.username})`,
    summary: `تغییر رمز عبور شخصی توسط «${user.fullName || user.username}»`,
    changes: [{ field: 'password', label: 'رمز عبور', oldValue: '••••••', newValue: 'تغییر یافت' }],
  });
  try {
    await persistDatabase(db);
    return res.json({ success: true, message: 'رمز عبور شما با موفقیت تغییر یافت.' });
  } catch (err) {
    console.error('Failed to change own password:', err);
    return res.status(500).json({ success: false, message: 'خطا در ذخیره‌سازی رمز عبور جدید.' });
  }
};

app.post('/api/auth/change-password', requireAuth, handleChangeOwnPasswordServer);
app.put('/api/auth/change-password', requireAuth, handleChangeOwnPasswordServer);

// 1b. Security Audit Logs (Append-only read endpoint with fail-closed RBAC)
app.get('/api/audit-logs', requireAuth, (req: AuthenticatedRequest, res: Response) => {
  if (!isCeoExecutiveUser(req.authUser) && !checkPermission(req.authUser, 'system', 'securityLogs')) {
    return res.status(403).json({ success: false, message: 'شما مجوز مشاهده گزارش امنیت و عملکرد کاربران را ندارید.' });
  }
  const db = loadDatabase();
  const limit = Math.max(1, Math.min(500, parseInt(String(req.query.limit || '100'), 10) || 100));
  const offset = Math.max(0, parseInt(String(req.query.offset || '0'), 10) || 0);
  const filterUserId = String(req.query.userId || '').trim();
  const filterModule = String(req.query.module || '').trim();
  const filterAction = String(req.query.action || '').trim();
  const search = String(req.query.search || '').trim().toLowerCase();

  let logs: any[] = Array.isArray(db.auditLogs) ? [...db.auditLogs] : [];
  logs.sort((a, b) => String(b.createdAtIso || b.timestampIso || '').localeCompare(String(a.createdAtIso || a.timestampIso || '')));

  if (filterUserId) logs = logs.filter((l) => String(l.userId || '') === filterUserId);
  if (filterModule) logs = logs.filter((l) => String(l.module || '') === filterModule);
  if (filterAction) logs = logs.filter((l) => String(l.action || '') === filterAction);
  if (search) {
    logs = logs.filter((l) => {
      const hay = `${l.username || ''} ${l.userFullName || ''} ${l.targetLabel || ''} ${l.summary || ''} ${JSON.stringify(l.changes || [])}`.toLowerCase();
      return hay.includes(search);
    });
  }

  const total = logs.length;
  const data = logs.slice(offset, offset + limit);
  res.json({
    success: true,
    data,
    total,
    limit,
    offset,
    hasMore: offset + limit < total,
  });
});

// 2. Users Management
app.get('/api/users', requireAuth, (req: AuthenticatedRequest, res: Response) => {
  if (!canReadAllCompanyData(req.authUser, 'users', 'view')) {
    return res.json({ success: true, data: [] });
  }
  const db = loadDatabase();
  const safeUsers = db.users.map(sanitizeUserServer);
  res.json({ success: true, data: safeUsers });
});

app.post('/api/users', requireAuth, requirePerm('users', 'create'), async (req: AuthenticatedRequest, res: Response) => {
  const db = loadDatabase();
  const { username, password, email, fullName, role, department, permissions } = req.body;

  if (!username || !password || !fullName) {
    return res.status(400).json({ success: false, message: 'تکمیل نام کاربری، رمز عبور و نام الزامی است.' });
  }

  if (String(role || '').trim() === 'super_admin' && !isSuperAdminUser(req.authUser)) {
    return res.status(403).json({ success: false, message: 'فقط مدیر ارشد سامانه مجاز به ایجاد حساب با نقش super_admin است.' });
  }

  if (db.users.some((u: any) => u.username.toLowerCase() === String(username).trim().toLowerCase())) {
    return res.status(400).json({ success: false, message: 'این نام کاربری قبلاً در سامانه ثبت شده است.' });
  }

  const normalizedPermissions = role === 'super_admin'
    ? getFullAdminPermissionsServer()
    : permissions && typeof permissions === 'object'
    ? normalizePermissionsServer(permissions)
    : getEmptyPermissionsServer();

  const newUser = {
    id: `u-${Date.now()}`,
    username: String(username).trim(),
    password: hashPassword(String(password)),
    email: email ? String(email).trim().toLowerCase() : '',
    fullName,
    role: role || 'کاربر سفارشی',
    department: department || '',
    permissions: normalizedPermissions,
    isActive: true,
    createdAt: faDateOnlyServer(),
    ...buildEditorMetaServer(req.authUser),
  };

  db.users.push(newUser);
  recordAuditLogServer(db, req.authUser, {
    module: 'users',
    action: 'create',
    targetId: newUser.id,
    targetLabel: `${newUser.fullName} (${newUser.username})`,
    summary: `ایجاد حساب کاربری جدید «${newUser.fullName}» (${newUser.username})`,
  });
  try {
    await persistDatabase(db);
    return res.json({ success: true, data: sanitizeUserServer(newUser), message: 'کاربر جدید با موفقیت ذخیره شد.' });
  } catch (err) {
    console.error('Failed to persist new user:', err);
    return res.status(500).json({ success: false, message: 'خطا در ذخیره‌سازی اطلاعات کاربر در پایگاه داده.' });
  }
});

app.put('/api/users/:id', requireAuth, requirePerm('users', 'edit'), async (req: AuthenticatedRequest, res: Response) => {
  const db = loadDatabase();
  const { id } = req.params;
  const index = db.users.findIndex((u: any) => u.id === id);

  if (index === -1) {
    return res.status(404).json({ success: false, message: 'کاربر یافت نشد.' });
  }

  const existing = db.users[index];
  const { fullName, email, role, department, permissions, isActive, password } = req.body;

  if (!isSuperAdminUser(req.authUser) && (isSuperAdminUser(existing) || role === 'super_admin')) {
    return res.status(403).json({ success: false, message: 'تغییر مشخصات یا ارتقای سطح به مدیر ارشد فقط توسط مدیر ارشد مجاز است.' });
  }

  if (existing.username === 'javadabadiyan' && isActive === false) {
    return res.status(400).json({ success: false, message: 'حساب ادمین ارشد (javadabadiyan) قابل غیرفعال‌سازی نیست.' });
  }

  const nextRole = role ?? existing.role;
  const nextPermissions = nextRole === 'super_admin' || existing.username === 'javadabadiyan'
    ? getFullAdminPermissionsServer()
    : permissions !== undefined
    ? normalizePermissionsServer(permissions)
    : normalizePermissionsServer(existing.permissions);

  const updatedUser = {
    ...existing,
    fullName: fullName ?? existing.fullName,
    email: email !== undefined ? String(email).trim().toLowerCase() : existing.email,
    role: nextRole,
    department: department ?? existing.department,
    permissions: nextPermissions,
    isActive: isActive ?? existing.isActive,
    password: password ? hashPassword(String(password)) : existing.password,
    ...buildEditorMetaServer(req.authUser),
  };
  db.users[index] = updatedUser;
  const diffs = computeAuditDiffServer(existing, updatedUser, 'users');
  if (password) {
    diffs.push({ field: 'password', label: 'رمز عبور', oldValue: '••••••', newValue: 'تغییر رمز عبور' });
  }
  recordAuditLogServer(db, req.authUser, {
    module: 'users',
    action: 'update',
    targetId: updatedUser.id,
    targetLabel: `${updatedUser.fullName} (${updatedUser.username})`,
    summary: `ویرایش حساب و دسترسی‌های «${updatedUser.fullName}»`,
    changes: diffs,
  });

  try {
    await persistDatabase(db);
    return res.json({ success: true, data: sanitizeUserServer(db.users[index]), message: 'اطلاعات و دسترسی‌های کاربر با موفقیت به‌روزرسانی شد.' });
  } catch (err) {
    console.error('Failed to update user:', err);
    return res.status(500).json({ success: false, message: 'خطا در به‌روزرسانی اطلاعات کاربر در پایگاه داده.' });
  }
});

app.delete('/api/users/:id', requireAuth, requirePerm('users', 'delete'), async (req: AuthenticatedRequest, res: Response) => {
  const db = loadDatabase();
  const { id } = req.params;
  const user = db.users.find((u: any) => u.id === id);

  if (!user) {
    return res.status(404).json({ success: false, message: 'کاربر یافت نشد.' });
  }

  if (user.username === 'javadabadiyan') {
    return res.status(400).json({ success: false, message: 'امکان حذف کاربر ارشد سامانه (javadabadiyan) وجود ندارد.' });
  }

  db.users = db.users.filter((u: any) => u.id !== id);
  recordAuditLogServer(db, req.authUser, {
    module: 'users',
    action: 'delete',
    targetId: id,
    targetLabel: `${user.fullName || ''} (${user.username || ''})`,
    summary: `حذف حساب کاربری «${user.fullName || user.username}»`,
  });
  try {
    await persistDatabase(db);
    return res.json({ success: true, message: 'کاربر با موفقیت حذف گردید.' });
  } catch (err) {
    console.error('Failed to delete user:', err);
    return res.status(500).json({ success: false, message: 'خطا در حذف کاربر از پایگاه داده.' });
  }
});

function buildPresetPermissionsServer(presetName: string) {
  const p = String(presetName || '').trim();
  if (p.includes('مدیر عامل') || p.includes('مدیرعامل')) {
    return normalizePermissionsServer({
      personnel: { view: true, create: false, edit: false, delete: false, deleteAll: false, importExcel: false, exportExcel: true, viewSalary: true, documents: true },
      karaneh: { view: true, create: false, edit: false, delete: false, deleteAll: false, importExcel: false, exportExcel: true, submit: false, allowedUnits: [] as string[] },
      finalKaraneh: { view: true, edit: false, delete: false, deleteAll: false, exportExcel: true },
      jobGroups: { view: true, create: false, edit: false, delete: false, deleteAll: false, importExcel: false, exportExcel: true },
      commitments: { view: true, create: false, edit: false, delete: false, deleteAll: false, print: true, archive: false, importExcel: false, exportExcel: true },
      payroll: { view: true, create: false, edit: false, delete: false, deleteAll: false, importExcel: false, exportExcel: true },
      users: { view: true, create: false, edit: false, delete: false, deleteAll: false, importExcel: false, exportExcel: true },
      system: { dashboardStats: true, backupDatabase: false, restoreDatabase: false, securityLogs: true },
      smartDashboard: { view: true, exportExcel: true, print: true },
      ceoDashboard: { view: true, create: true, edit: true, delete: true, deleteAll: false, importExcel: true, exportExcel: true, print: true },
      unitOperations: { view: true, create: true, edit: true, delete: true, deleteAll: false, importExcel: true, exportExcel: true, allowedUnits: [] as string[] },
      canManagePersonnel: false, canManageKaraneh: false, canManageJobGroups: false, canManageCommitments: false, canManageUsers: false, canExportExcel: true, canImportExcel: false, canBackupRestore: false,
    });
  }
  if (p.includes('دیسپچینگ')) {
    return normalizePermissionsServer({
      personnel: { view: true, exportExcel: false },
      system: { dashboardStats: true },
      unitOperations: {
        view: true,
        create: true,
        edit: true,
        delete: true,
        importExcel: true,
        exportExcel: true,
        allowedUnits: ['واحد دیسپچینگ و کنترل تولید'],
      },
      canExportExcel: true,
      canImportExcel: true,
    });
  }
  if (p.includes('تعمیرگاه')) {
    return normalizePermissionsServer({
      personnel: { view: true, exportExcel: false },
      system: { dashboardStats: true },
      unitOperations: {
        view: true,
        create: true,
        edit: true,
        delete: true,
        importExcel: true,
        exportExcel: true,
        allowedUnits: ['تعمیرگاه و ماشین‌آلات سنگین'],
      },
      canExportExcel: true,
      canImportExcel: true,
    });
  }
  if (p.includes('سرپرست واحد')) {
    return normalizePermissionsServer({
      personnel: { view: true, exportExcel: true },
      system: { dashboardStats: true },
      unitOperations: { view: true, create: true, edit: true, delete: true, importExcel: true, exportExcel: true, allowedUnits: [] as string[] },
      canExportExcel: true,
      canImportExcel: true,
    });
  }
  if (p.includes('واحد') && p.includes('کارانه')) {
    return normalizePermissionsServer({
      karaneh: { view: true, create: true, edit: true, delete: true, importExcel: true, exportExcel: true, submit: true, allowedUnits: [] as string[] },
      canManageKaraneh: true,
      canExportExcel: true,
      canImportExcel: true,
    });
  }
  if (p.includes('مدیر')) {
    return getFullAdminPermissionsServer();
  }
  if (p.includes('کارگزینی')) {
    return normalizePermissionsServer({
      personnel: { view: true, create: true, edit: true, delete: false, deleteAll: false, importExcel: true, exportExcel: true, viewSalary: true, documents: true },
      karaneh: { view: true, create: false, edit: false, delete: false, deleteAll: false, importExcel: false, exportExcel: true, submit: false, allowedUnits: [] as string[] },
      finalKaraneh: { view: true, edit: false, delete: false, deleteAll: false, exportExcel: true },
      jobGroups: { view: true, create: true, edit: true, delete: false, deleteAll: false, importExcel: true, exportExcel: true },
      commitments: { view: true, create: true, edit: true, delete: false, deleteAll: false, print: true, archive: true, importExcel: true, exportExcel: true },
      payroll: { view: true, create: true, edit: true, delete: false, deleteAll: false, importExcel: true, exportExcel: true },
      users: { view: false, create: false, edit: false, delete: false, deleteAll: false, importExcel: false, exportExcel: false },
      system: { dashboardStats: true, backupDatabase: false, restoreDatabase: false },
      smartDashboard: { view: true, exportExcel: true, print: true },
      ceoDashboard: { view: false, create: false, edit: false, delete: false, deleteAll: false, importExcel: false, exportExcel: false, print: false },
      unitOperations: { view: false, create: false, edit: false, delete: false, deleteAll: false, importExcel: false, exportExcel: false, allowedUnits: [] as string[] },
      canManagePersonnel: true, canManageKaraneh: false, canManageJobGroups: true, canManageCommitments: true, canManageUsers: false, canExportExcel: true, canImportExcel: true, canBackupRestore: false,
    });
  }
  if (p.includes('کارانه') || p.includes('حقوق')) {
    return normalizePermissionsServer({
      personnel: { view: true, create: false, edit: false, delete: false, deleteAll: false, importExcel: false, exportExcel: true, viewSalary: true, documents: false },
      karaneh: { view: true, create: true, edit: true, delete: false, deleteAll: false, importExcel: true, exportExcel: true, submit: true, allowedUnits: [] as string[] },
      finalKaraneh: { view: true, edit: true, delete: false, deleteAll: false, exportExcel: true },
      jobGroups: { view: true, create: false, edit: false, delete: false, deleteAll: false, importExcel: false, exportExcel: true },
      commitments: { view: false, create: false, edit: false, delete: false, deleteAll: false, print: false, archive: false, importExcel: false, exportExcel: false },
      payroll: { view: true, create: true, edit: true, delete: false, deleteAll: false, importExcel: true, exportExcel: true },
      users: { view: false, create: false, edit: false, delete: false, deleteAll: false, importExcel: false, exportExcel: false },
      system: { dashboardStats: true, backupDatabase: false, restoreDatabase: false },
      smartDashboard: { view: true, exportExcel: true, print: false },
      ceoDashboard: { view: false, create: false, edit: false, delete: false, deleteAll: false, importExcel: false, exportExcel: false, print: false },
      canManagePersonnel: false, canManageKaraneh: true, canManageJobGroups: false, canManageCommitments: false, canManageUsers: false, canExportExcel: true, canImportExcel: true, canBackupRestore: false,
    });
  }
  if (p.includes('مشاهده') || p.includes('بیننده') || p.toLowerCase().includes('viewer')) {
    return normalizePermissionsServer({
      personnel: { view: true, create: false, edit: false, delete: false, deleteAll: false, importExcel: false, exportExcel: true, viewSalary: false, documents: false },
      karaneh: { view: true, create: false, edit: false, delete: false, deleteAll: false, importExcel: false, exportExcel: true, viewAnalytics: true, exportAnalytics: false, submit: false, allowedUnits: [] as string[] },
      finalKaraneh: { view: true, edit: false, delete: false, deleteAll: false, exportExcel: true },
      jobGroups: { view: true, create: false, edit: false, delete: false, deleteAll: false, importExcel: false, exportExcel: true },
      commitments: { view: true, create: false, edit: false, delete: false, deleteAll: false, print: true, archive: false, importExcel: false, exportExcel: true },
      payroll: { view: true, create: false, edit: false, delete: false, deleteAll: false, importExcel: false, exportExcel: true },
      users: { view: false, create: false, edit: false, delete: false, deleteAll: false, importExcel: false, exportExcel: false },
      system: { dashboardStats: true, backupDatabase: false, restoreDatabase: false },
      smartDashboard: { view: true, exportExcel: true, print: true },
      ceoDashboard: { view: false, create: false, edit: false, delete: false, deleteAll: false, importExcel: false, exportExcel: false, print: false },
      canManagePersonnel: false, canManageKaraneh: false, canManageJobGroups: false, canManageCommitments: false, canManageUsers: false, canExportExcel: true, canImportExcel: false, canBackupRestore: false,
    });
  }
  return getEmptyPermissionsServer();
}

app.post('/api/users/batch-import', requireAuth, async (req: AuthenticatedRequest, res: Response) => {
  if (!checkPermission(req.authUser, 'users', 'importExcel') && !checkPermission(req.authUser, 'users', 'create')) {
    return res.status(403).json({ success: false, message: 'شما مجوز بارگذاری اکسل کاربران را ندارید.' });
  }
  const db = loadDatabase();
  const { items } = req.body;
  if (!Array.isArray(items) || items.length === 0) {
    return res.status(400).json({ success: false, message: 'فایل اکسل کاربران خالی است.' });
  }

  const userIdxMap = new Map<string, number>();
  (db.users || []).forEach((u: any, i: number) => {
    const k = String(u.username || '').trim().toLowerCase();
    if (k && !userIdxMap.has(k)) userIdxMap.set(k, i);
  });
  const todayFa = faDateOnlyServer();
  const editorMeta = buildEditorMetaServer(req.authUser);

  let added = 0;
  let updated = 0;
  for (const row of items) {
    const username = String(row.username || row['نام کاربری'] || '').trim();
    const fullName = String(row.fullName || row['نام و نام خانوادگی'] || '').trim();
    if (!username || !fullName) continue;
    const unameKey = username.toLowerCase();
    if (unameKey === 'javadabadiyan') continue; // never overwrite super admin via Excel

    const role = String(row.role || row['نقش سازمانی'] || 'کارشناس اداری').trim();
    if (role === 'super_admin' && !isSuperAdminUser(req.authUser)) continue;
    const department = String(row.department || row['واحد اداری'] || '').trim();
    const rawActive = String(row.isActive ?? row['وضعیت حساب'] ?? 'فعال').trim();
    const isActive = rawActive !== 'غیرفعال' && rawActive !== 'مسدود' && rawActive !== 'false' && rawActive !== '0';
    const presetLabel = String(row.preset || row['الگوی دسترسی'] || 'دسترسی صفر').trim();
    const rawPass = String(row.password || row['رمز عبور'] || '').trim();

    const idx = userIdxMap.get(unameKey) ?? -1;
    if (idx >= 0) {
      const existing = db.users[idx];
      if (isSuperAdminUser(existing) && !isSuperAdminUser(req.authUser)) continue;
      db.users[idx] = {
        ...existing,
        fullName,
        role,
        department,
        isActive,
        permissions: (row['الگوی دسترسی'] || row.preset)
          ? normalizePermissionsServer(buildPresetPermissionsServer(presetLabel))
          : normalizePermissionsServer(existing.permissions),
        password: rawPass ? hashPassword(rawPass) : existing.password,
        ...editorMeta,
      };
      updated++;
    } else {
      const initialPass = rawPass || '12345678';
      const newIdx = db.users.length;
      db.users.push({
        id: `u-${Date.now()}-${Math.random().toString(36).substring(2, 6)}`,
        username,
        password: hashPassword(initialPass),
        fullName,
        role,
        department,
        isActive,
        permissions: row['الگوی دسترسی'] || row.preset ? normalizePermissionsServer(buildPresetPermissionsServer(presetLabel)) : getEmptyPermissionsServer(),
        createdAt: todayFa,
        ...editorMeta,
      });
      userIdxMap.set(unameKey, newIdx);
      added++;
    }
  }

  if (added + updated > 0) {
    recordAuditLogServer(db, req.authUser, {
      module: 'users',
      action: 'import_excel',
      summary: `بارگذاری اکسل کاربران (${added} جدید، ${updated} به‌روزرسانی)`,
      recordCount: added + updated,
    });
  }

  try {
    await persistDatabase(db);
    return res.json({
      success: true,
      added,
      updated,
      data: { inserted: added, updated },
      message: `بارگذاری کاربران از اکسل با موفقیت انجام شد (${added} کاربر جدید، ${updated} کاربر به‌روزرسانی شد).`
    });
  } catch (err) {
    console.error('Failed to batch import users:', err);
    return res.status(500).json({ success: false, message: 'خطا در ذخیره‌سازی کاربران در پایگاه داده.' });
  }
});

app.post('/api/users/batch-delete', requireAuth, requirePerm('users', 'delete'), async (req: AuthenticatedRequest, res: Response) => {
  const db = loadDatabase();
  const { ids } = req.body;
  if (!Array.isArray(ids) || ids.length === 0) {
    return res.status(400).json({ success: false, message: 'موردی برای حذف انتخاب نشده است.' });
  }
  const idSet = new Set(ids.map((id: any) => String(id)));
  const before = (db.users || []).length;
  db.users = (db.users || []).filter((u: any) => {
    if (!idSet.has(u.id)) return true;
    if (u.username === 'javadabadiyan' || u.id === req.authUser?.id) return true;
    return false;
  });
  const deletedCount = before - db.users.length;
  if (deletedCount > 0) {
    recordAuditLogServer(db, req.authUser, {
      module: 'users',
      action: 'batch_delete',
      summary: `حذف گروهی ${deletedCount} حساب کاربری`,
      recordCount: deletedCount,
    });
  }
  try {
    await persistDatabase(db);
    return res.json({ success: true, deletedCount, message: `${deletedCount} کاربر با موفقیت حذف گردید.` });
  } catch (err) {
    console.error('Failed to batch delete users:', err);
    return res.status(500).json({ success: false, message: 'خطا در حذف گروهی کاربران از پایگاه داده.' });
  }
});

app.post('/api/users/delete-all', requireAuth, requirePerm('users', 'deleteAll'), async (req: AuthenticatedRequest, res: Response) => {
  createSafetySnapshot('pre_delete_all_users');
  const db = loadDatabase();
  const before = (db.users || []).length;
  db.users = (db.users || []).filter(
    (u: any) => u.username === 'javadabadiyan' || u.id === req.authUser?.id
  );
  const deletedCount = before - db.users.length;
  recordAuditLogServer(db, req.authUser, {
    module: 'users',
    action: 'delete_all',
    summary: `پاکسازی جدول کاربران (${deletedCount} حساب کاربری)`,
    recordCount: deletedCount,
  });
  try {
    await persistDatabase(db);
    return res.json({
      success: true,
      deletedCount,
      message: `${deletedCount} حساب کاربری حذف شدند (حساب مدیر ارشد و کاربر جاری حفظ گردید).`,
    });
  } catch (err) {
    console.error('Failed to delete all users:', err);
    return res.status(500).json({ success: false, message: 'خطا در پاکسازی جدول کاربران.' });
  }
});

// 3. Personnel Management
app.get('/api/personnel', requireAuth, (req: AuthenticatedRequest, res: Response) => {
  if (!canReadAllCompanyData(req.authUser, 'personnel', 'view')) {
    return res.json({ success: true, data: [] });
  }
  const db = loadDatabase();
  const canViewSalary = canReadAllCompanyData(req.authUser, 'personnel', 'viewSalary');
  const canViewDocs = canReadAllCompanyData(req.authUser, 'personnel', 'documents');
  const list = (db.personnel || []).map((p: any) => ({
    ...p,
    baseSalary: canViewSalary ? p.baseSalary : 0,
    documents: canViewDocs ? p.documents : undefined,
  }));
  res.json({ success: true, data: list });
});

app.post('/api/personnel', requireAuth, requirePerm('personnel', 'create'), async (req: AuthenticatedRequest, res: Response) => {
  const db = loadDatabase();
  const pData = req.body;

  if (!pData.personnelCode || !pData.firstName || !pData.lastName) {
    return res.status(400).json({ success: false, message: 'کد پرسنلی، نام و نام خانوادگی الزامی هستند.' });
  }

  if (db.personnel.some((p: any) => p.personnelCode === pData.personnelCode)) {
    return res.status(400).json({ success: false, message: `کد پرسنلی ${pData.personnelCode} قبلاً برای پرسنل دیگری ثبت شده است.` });
  }

  const editorMeta = buildEditorMetaServer(req.authUser);
  const newPersonnel = {
    id: `p-${Date.now()}`,
    ...pData,
    fullName: `${pData.firstName} ${pData.lastName}`.trim() || String(pData.fullName || ''),
    relatives: Array.isArray(pData.relatives)
      ? pData.relatives.map((r: any) => ({ ...r, ...editorMeta }))
      : [],
    createdAt: pData.createdAt || faDateOnlyServer(),
    ...editorMeta,
  };

  db.personnel.push(newPersonnel);
  recordAuditLogServer(db, req.authUser, {
    module: 'personnel',
    action: 'create',
    targetId: newPersonnel.id,
    targetLabel: `${newPersonnel.fullName} (${newPersonnel.personnelCode})`,
    summary: `ایجاد پرونده پرسنلی «${newPersonnel.fullName}» (کد ${newPersonnel.personnelCode})`,
  });
  try {
    await persistDatabase(db);
    return res.json({ success: true, data: newPersonnel, message: 'پرسنل جدید با موفقیت در پرونده‌های سازمانی ثبت گردید.' });
  } catch (err) {
    console.error('Failed to create personnel:', err);
    return res.status(500).json({ success: false, message: 'خطا در ذخیره‌سازی پرونده پرسنلی در پایگاه داده.' });
  }
});

app.put('/api/personnel/:id', requireAuth, requirePerm('personnel', 'edit'), async (req: AuthenticatedRequest, res: Response) => {
  const db = loadDatabase();
  const { id } = req.params;
  const index = db.personnel.findIndex((p: any) => p.id === id);

  if (index === -1) {
    return res.status(404).json({ success: false, message: 'پرسنل یافت نشد.' });
  }

  const pData = req.body;
  if (pData.personnelCode && pData.personnelCode !== db.personnel[index].personnelCode) {
    if (db.personnel.some((p: any) => p.id !== id && p.personnelCode === pData.personnelCode)) {
      return res.status(400).json({ success: false, message: `کد پرسنلی ${pData.personnelCode} متعلق به شخص دیگری است.` });
    }
  }

  const prev = db.personnel[index];
  const editorMeta = buildEditorMetaServer(req.authUser);
  const nextRelatives =
    pData.relatives !== undefined
      ? (Array.isArray(pData.relatives)
          ? pData.relatives.map((r: any) => ({
              ...r,
              updatedAt: r.updatedAt || editorMeta.updatedAt,
              updatedByUserId: r.updatedByUserId || editorMeta.updatedByUserId,
              updatedByUsername: r.updatedByUsername || editorMeta.updatedByUsername,
              updatedByName: r.updatedByName || editorMeta.updatedByName,
            }))
          : [])
      : (prev.relatives || []);
  const updatedPersonnel = {
    ...prev,
    ...pData,
    fullName: (pData.firstName && pData.lastName) ? `${pData.firstName} ${pData.lastName}`.trim() : (pData.fullName || prev.fullName),
    relatives: nextRelatives,
    createdAt: prev.createdAt || faDateOnlyServer(),
    ...editorMeta,
  };
  db.personnel[index] = updatedPersonnel;
  const diffs = computeAuditDiffServer(prev, updatedPersonnel, 'personnel');
  recordAuditLogServer(db, req.authUser, {
    module: 'personnel',
    action: 'update',
    targetId: updatedPersonnel.id,
    targetLabel: `${updatedPersonnel.fullName} (${updatedPersonnel.personnelCode})`,
    summary: `ویرایش پرونده پرسنلی «${updatedPersonnel.fullName}»`,
    changes: diffs,
  });

  try {
    await persistDatabase(db);
    return res.json({ success: true, data: db.personnel[index], message: 'اطلاعات پرسنلی با موفقیت ویرایش شد.' });
  } catch (err) {
    console.error('Failed to update personnel:', err);
    return res.status(500).json({ success: false, message: 'خطا در ویرایش پرونده پرسنلی در پایگاه داده.' });
  }
});

app.delete('/api/personnel/:id', requireAuth, requirePerm('personnel', 'delete'), async (req: AuthenticatedRequest, res: Response) => {
  const db = loadDatabase();
  const { id } = req.params;
  const p = db.personnel.find((item: any) => item.id === id);

  if (!p) {
    return res.status(404).json({ success: false, message: 'پرسنل یافت نشد.' });
  }

  db.personnel = db.personnel.filter((item: any) => item.id !== id);
  db.commitments = db.commitments.filter((c: any) => c.personnelId !== id && c.personnelCode !== p.personnelCode);
  recordAuditLogServer(db, req.authUser, {
    module: 'personnel',
    action: 'delete',
    targetId: id,
    targetLabel: `${p.fullName || ''} (${p.personnelCode || ''})`,
    summary: `حذف پرونده پرسنلی «${p.fullName || p.personnelCode}»`,
  });

  try {
    await persistDatabase(db);
    return res.json({ success: true, message: `پرسنل ${p.fullName} با موفقیت از سیستم حذف شد.` });
  } catch (err) {
    console.error('Failed to delete personnel:', err);
    return res.status(500).json({ success: false, message: 'خطا در حذف پرونده پرسنلی از پایگاه داده.' });
  }
});

app.post('/api/personnel/batch-import', requireAuth, requirePerm('personnel', 'importExcel'), async (req: AuthenticatedRequest, res: Response) => {
  const db = loadDatabase();
  const { items } = req.body;

  if (!Array.isArray(items) || items.length === 0) {
    return res.json({ success: true, added: 0, updated: 0, data: { inserted: 0, updated: 0, skipped: 0 }, message: 'رکوردی در این دسته وجود نداشت.' });
  }

  const pIdxMap = new Map<string, number>();
  (db.personnel || []).forEach((p: any, i: number) => {
    const k = String(p.personnelCode || '').trim();
    if (k && !pIdxMap.has(k)) pIdxMap.set(k, i);
  });
  const todayFa = faDateOnlyServer();
  const editorMeta = buildEditorMetaServer(req.authUser);

  let addedCount = 0;
  let updatedCount = 0;
  let skippedCount = 0;

  for (const row of items) {
    const code = String(getPayrollVal(row, 'personnelCode', 'كد پرسنلي', 'کد پرسنلی') || '').trim();
    if (!code) { skippedCount++; continue; }

    const existingIndex = pIdxMap.get(code) ?? -1;
    const firstName = String(getPayrollVal(row, 'firstName', 'نام') || '').trim();
    const lastName = String(getPayrollVal(row, 'lastName', 'نام خانوادگي', 'نام خانوادگی') || '').trim();
    const fullNameRaw = String(getPayrollVal(row, 'fullName', 'نام و نام خانوادگي', 'نام و نام خانوادگی') || '').trim();
    const fullName = `${firstName} ${lastName}`.trim() || fullNameRaw || 'پرسنل';
    const existing = existingIndex >= 0 ? db.personnel[existingIndex] : undefined;

    const itemData: Record<string, any> = {
      employeeId: String(getPayrollVal(row, 'employeeId', 'شناسه كارمند', 'شناسه کارمند') ?? existing?.employeeId ?? ''),
      personnelCode: code,
      firstName: firstName || fullName.split(' ')[0] || '',
      lastName: lastName || fullName.split(' ').slice(1).join(' ') || '',
      fullName,
      fatherName: String(getPayrollVal(row, 'fatherName', 'نام پدر') ?? existing?.fatherName ?? ''),
      shenasnamehNumber: String(getPayrollVal(row, 'shenasnamehNumber', 'شماره شناسنامه') ?? existing?.shenasnamehNumber ?? ''),
      nationalId: String(getPayrollVal(row, 'nationalId', 'كد ملي', 'کد ملی') ?? existing?.nationalId ?? ''),
      nationality: String(getPayrollVal(row, 'nationality', 'مليت', 'ملیت') ?? existing?.nationality ?? 'ایرانی'),
      citizenship: String(getPayrollVal(row, 'citizenship', 'تابعيت', 'تابعیت') ?? existing?.citizenship ?? 'جمهوری اسلامی ایران'),
      gender: String(getPayrollVal(row, 'gender', 'جنسيت', 'جنسیت') ?? existing?.gender ?? ''),
      phone: String(getPayrollVal(row, 'phone', 'تلفن همراه', 'شماره تماس', 'تلفن') ?? existing?.phone ?? ''),
      email: String(getPayrollVal(row, 'email', 'پست الكترونيك', 'پست الکترونیک', 'ایمیل') ?? existing?.email ?? ''),
      birthPlace: String(getPayrollVal(row, 'birthPlace', 'محل تولد') ?? existing?.birthPlace ?? ''),
      issuePlace: String(getPayrollVal(row, 'issuePlace', 'محل صدور') ?? existing?.issuePlace ?? ''),
      birthDate: String(getPayrollVal(row, 'birthDate', 'تاريخ تولد', 'تاریخ تولد') ?? existing?.birthDate ?? ''),
      issueDate: String(getPayrollVal(row, 'issueDate', 'تاريخ صدور', 'تاریخ صدور') ?? existing?.issueDate ?? ''),
      maritalStatus: String(getPayrollVal(row, 'maritalStatus', 'وضعيت تاهل', 'وضعیت تاهل', 'وضعیت تأهل') ?? existing?.maritalStatus ?? ''),
      militaryStatus: String(getPayrollVal(row, 'militaryStatus', 'وضعيت نظام وظيفه', 'وضعیت نظام وظیفه') ?? existing?.militaryStatus ?? ''),
      education: String(getPayrollVal(row, 'education', 'مدرك تحصيلي', 'مدرک تحصیلی', 'تحصیلات') ?? existing?.education ?? ''),
      fieldOfStudy: String(getPayrollVal(row, 'fieldOfStudy', 'رشته تحصيلي', 'رشته تحصیلی') ?? existing?.fieldOfStudy ?? ''),
      hireDate: String(getPayrollVal(row, 'hireDate', 'تاريخ استخدام', 'تاریخ استخدام') ?? existing?.hireDate ?? '1403/01/01'),
      workLocation: String(getPayrollVal(row, 'workLocation', 'محل خدمت') ?? existing?.workLocation ?? ''),
      department: String(getPayrollVal(row, 'department', 'واحد سازماني', 'واحد سازمانی', 'واحد') ?? existing?.department ?? 'عمومی'),
      jobTitle: String(getPayrollVal(row, 'jobTitle', 'شغل') ?? existing?.jobTitle ?? ''),
      jobCode: String(getPayrollVal(row, 'jobCode', 'كد شغل', 'کد شغل') ?? existing?.jobCode ?? ''),
      position: String(getPayrollVal(row, 'position', 'پست', 'پست و سمت', 'پست سازمانی') ?? existing?.position ?? 'کارشناس'),
      positionCode: String(getPayrollVal(row, 'positionCode', 'كد پست', 'کد پست') ?? existing?.positionCode ?? ''),
      employmentType: String(getPayrollVal(row, 'employmentType', 'نوع استخدام') ?? existing?.employmentType ?? 'قراردادی'),
      jobGroupId: String(getPayrollVal(row, 'jobGroupId') ?? existing?.jobGroupId ?? ''),
      status: String(getPayrollVal(row, 'status', 'وضعیت') ?? existing?.status ?? 'فعال'),
      baseSalary: Number(getPayrollVal(row, 'baseSalary', 'حقوق پایه', 'حقوق پایه (ریال)') ?? existing?.baseSalary ?? 0),
      notes: String(getPayrollVal(row, 'notes', 'یادداشت', 'توضیحات') ?? existing?.notes ?? ''),
      ...editorMeta,
    };

    if (existingIndex >= 0) {
      db.personnel[existingIndex] = {
        ...db.personnel[existingIndex],
        ...itemData,
      };
      updatedCount++;
    } else {
      const newIdx = db.personnel.length;
      db.personnel.push({
        id: `p-${Date.now()}-${Math.random().toString(36).substring(2, 6)}`,
        ...itemData,
        relatives: [],
        createdAt: todayFa,
      });
      pIdxMap.set(code, newIdx);
      addedCount++;
    }
  }

  if (addedCount + updatedCount > 0) {
    recordAuditLogServer(db, req.authUser, {
      module: 'personnel',
      action: 'import_excel',
      summary: `بارگذاری اکسل پرسنل (${addedCount} جدید، ${updatedCount} به‌روزرسانی)`,
      recordCount: addedCount + updatedCount,
    });
  }

  try {
    await persistDatabase(db);
    return res.json({
      success: true,
      added: addedCount,
      updated: updatedCount,
      data: { inserted: addedCount, updated: updatedCount, skipped: skippedCount },
      message: `ورود اطلاعات با موفقیت انجام شد: ${addedCount} نفر جدید اضافه شدند و ${updatedCount} پرونده به‌روزرسانی گردید.`
    });
  } catch (err) {
    console.error('Failed to batch import personnel:', err);
    return res.status(500).json({ success: false, message: 'خطا در ذخیره‌سازی گروهی پرسنل در پایگاه داده.' });
  }
});

app.post('/api/personnel/batch-delete', requireAuth, requirePerm('personnel', 'delete'), async (req: AuthenticatedRequest, res: Response) => {
  const db = loadDatabase();
  const { ids } = req.body;
  if (!Array.isArray(ids) || ids.length === 0) {
    return res.status(400).json({ success: false, message: 'موردی برای حذف انتخاب نشده است.' });
  }
  const idSet = new Set(ids.map((id: any) => String(id)));
  const before = (db.personnel || []).length;
  db.personnel = (db.personnel || []).filter((p: any) => !idSet.has(p.id));
  const deletedCount = before - db.personnel.length;
  if (deletedCount > 0) {
    recordAuditLogServer(db, req.authUser, {
      module: 'personnel',
      action: 'batch_delete',
      summary: `حذف گروهی ${deletedCount} پرونده پرسنلی`,
      recordCount: deletedCount,
    });
  }
  try {
    await persistDatabase(db);
    return res.json({ success: true, deletedCount, message: `${deletedCount} پرونده پرسنلی با موفقیت حذف شد.` });
  } catch (err) {
    console.error('Failed to batch delete personnel:', err);
    return res.status(500).json({ success: false, message: 'خطا در حذف گروهی پرسنل از پایگاه داده.' });
  }
});

app.post('/api/personnel/delete-all', requireAuth, requirePerm('personnel', 'deleteAll'), async (req: AuthenticatedRequest, res: Response) => {
  createSafetySnapshot('pre_delete_all_personnel');
  const db = loadDatabase();
  const deletedCount = (db.personnel || []).length;
  db.personnel = [];
  recordAuditLogServer(db, req.authUser, {
    module: 'personnel',
    action: 'delete_all',
    summary: `پاکسازی کامل جدول پرسنل (${deletedCount} پرونده)`,
    recordCount: deletedCount,
  });
  try {
    await persistDatabase(db);
    return res.json({ success: true, deletedCount, message: `کل جدول پرسنل (${deletedCount} پرونده) با موفقیت پاکسازی شد.` });
  } catch (err) {
    console.error('Failed to delete all personnel:', err);
    return res.status(500).json({ success: false, message: 'خطا در پاکسازی جدول پرسنل.' });
  }
});

app.post('/api/personnel/relatives/batch-import', requireAuth, requirePerm('personnel', 'importExcel'), async (req: AuthenticatedRequest, res: Response) => {
  const db = loadDatabase();
  const { items } = req.body;
  if (!Array.isArray(items) || items.length === 0) {
    return res.json({ success: true, added: 0, updated: 0, unmatched: 0, data: { inserted: 0, updated: 0, unmatched: 0 }, message: 'رکوردی در این دسته وجود نداشت.' });
  }

  const byCode = new Map<string, any>();
  const byEmpId = new Map<string, any>();
  const byNatId = new Map<string, any>();
  const byName = new Map<string, any>();
  for (const p of db.personnel || []) {
    const c = String(p.personnelCode || '').trim();
    const eid = String(p.employeeId || '').trim();
    const nid = String(p.nationalId || '').trim();
    const fn = normPayrollKey(String(p.fullName || ''));
    if (c && !byCode.has(c)) byCode.set(c, p);
    if (eid && !byEmpId.has(eid)) byEmpId.set(eid, p);
    if (nid && !byNatId.has(nid)) byNatId.set(nid, p);
    if (fn && !byName.has(fn)) byName.set(fn, p);
  }
  const todayFa = faDateOnlyServer();
  const editorMeta = buildEditorMetaServer(req.authUser);

  let added = 0;
  let updated = 0;
  let unmatched = 0;

  for (const row of items) {
    const pCode = String(getPayrollVal(row, 'personnelCode', 'كد پرسنلي', 'کد پرسنلی') || '').trim();
    const pEmpId = String(getPayrollVal(row, 'employeeId', 'شناسه كارمند', 'شناسه کارمند') || '').trim();
    const pNatId = String(getPayrollVal(row, 'personnelNationalId', 'کد ملی کارمند', 'کد ملی پرسنل') || '').trim();
    const pName = normPayrollKey(String(getPayrollVal(row, 'personnelName', 'نام کارمند', 'نام پرسنل', 'نام و نام خانوادگی کارمند') || ''));

    const parent =
      (pCode ? byCode.get(pCode) : undefined) ||
      (pEmpId ? byEmpId.get(pEmpId) : undefined) ||
      (pNatId ? byNatId.get(pNatId) : undefined) ||
      (pName ? byName.get(pName) : undefined);

    if (!parent) {
      unmatched++;
      continue;
    }

    const relFullName = String(getPayrollVal(row, 'fullName', 'نام و نام خانوادگی بستگان', 'نام بستگان', 'نام و نام خانوادگی') || '').trim();
    if (!relFullName) continue;

    const relation = String(getPayrollVal(row, 'relation', 'نسبت', 'نسبت با کارمند') || 'سایر').trim();
    const relNationalId = String(getPayrollVal(row, 'nationalId', 'کد ملی بستگان', 'كد ملي', 'کد ملی') || '').trim();
    const rawDep = String(getPayrollVal(row, 'isDependent', 'تحت تکفل', 'تحت تکفل؟') || '').trim();
    const rawIns = String(getPayrollVal(row, 'insuranceCovered', 'بیمه تکمیلی', 'مشمول بیمه', 'بیمه') || '').trim();

    const isDependent = rawDep === '' ? true : !['خیر', 'نه', 'false', '0', 'ندارد'].includes(rawDep);
    const insuranceCovered = rawIns === '' ? isDependent : !['خیر', 'نه', 'false', '0', 'ندارد'].includes(rawIns);

    if (!Array.isArray(parent.relatives)) parent.relatives = [];

    const existingIdx = parent.relatives.findIndex((r: any) =>
      (relNationalId && String(r.nationalId || '').trim() === relNationalId) ||
      (normPayrollKey(String(r.fullName || '')) === normPayrollKey(relFullName) && normPayrollKey(String(r.relation || '')) === normPayrollKey(relation))
    );

    const relPayload = {
      id: existingIdx >= 0 ? parent.relatives[existingIdx].id : `rel-${Date.now()}-${Math.random().toString(36).substring(2, 6)}`,
      personnelId: parent.id,
      personnelCode: parent.personnelCode,
      personnelName: parent.fullName,
      fullName: relFullName,
      relation,
      nationalId: relNationalId,
      shenasnamehNumber: String(getPayrollVal(row, 'shenasnamehNumber', 'شماره شناسنامه') || ''),
      fatherName: String(getPayrollVal(row, 'fatherName', 'نام پدر') || ''),
      birthDate: String(getPayrollVal(row, 'birthDate', 'تاریخ تولد', 'تاريخ تولد') || ''),
      gender: String(getPayrollVal(row, 'gender', 'جنسیت', 'جنسيت') || ''),
      phone: String(getPayrollVal(row, 'phone', 'تلفن همراه', 'شماره تماس') || ''),
      education: String(getPayrollVal(row, 'education', 'تحصیلات', 'مدرک تحصیلی') || ''),
      isDependent,
      insuranceCovered,
      notes: String(getPayrollVal(row, 'notes', 'توضیحات', 'یادداشت') || ''),
      createdAt: existingIdx >= 0 ? parent.relatives[existingIdx].createdAt : todayFa,
      ...editorMeta,
    };

    if (existingIdx >= 0) {
      parent.relatives[existingIdx] = { ...parent.relatives[existingIdx], ...relPayload };
      updated++;
    } else {
      parent.relatives.push(relPayload);
      added++;
    }
    parent.updatedAt = editorMeta.updatedAt;
    parent.updatedByUserId = editorMeta.updatedByUserId;
    parent.updatedByUsername = editorMeta.updatedByUsername;
    parent.updatedByName = editorMeta.updatedByName;
  }

  if (added + updated > 0) {
    recordAuditLogServer(db, req.authUser, {
      module: 'relatives',
      action: 'import_excel',
      summary: `بارگذاری اکسل بستگان پرسنل (${added} جدید، ${updated} به‌روزرسانی)`,
      recordCount: added + updated,
    });
  }

  try {
    await persistDatabase(db);
    return res.json({
      success: true,
      added,
      updated,
      unmatched,
      data: { inserted: added, updated, addedRelatives: added, unmatched },
      message: `اطلاعات بستگان با موفقیت ذخیره شد (${added} جدید، ${updated} به‌روزرسانی${unmatched > 0 ? `، ${unmatched} ردیف بدون تطابق کد پرسنلی` : ''}).`,
    });
  } catch (err) {
    console.error('Failed to batch import relatives:', err);
    return res.status(500).json({ success: false, message: 'خطا در ذخیره‌سازی گروهی بستگان پرسنل.' });
  }
});

app.post('/api/personnel/relatives/delete-all', requireAuth, requirePerm('personnel', 'deleteAll'), async (req: AuthenticatedRequest, res: Response) => {
  createSafetySnapshot('pre_delete_all_relatives');
  const db = loadDatabase();
  let deletedCount = 0;
  for (const p of db.personnel || []) {
    if (Array.isArray(p.relatives) && p.relatives.length > 0) {
      deletedCount += p.relatives.length;
      p.relatives = [];
    }
  }
  recordAuditLogServer(db, req.authUser, {
    module: 'relatives',
    action: 'delete_all',
    summary: `پاکسازی کامل جدول بستگان پرسنل (${deletedCount} رکورد)`,
    recordCount: deletedCount,
  });
  try {
    await persistDatabase(db);
    return res.json({
      success: true,
      deletedCount,
      message: `تمامی اطلاعات بستگان پرسنل (${deletedCount} رکورد) پاکسازی شد.`,
    });
  } catch (err) {
    console.error('Failed to delete all relatives:', err);
    return res.status(500).json({ success: false, message: 'خطا در پاکسازی اطلاعات بستگان پرسنل.' });
  }
});

// 4. Karaneh Management & Month-over-Month Comparison
app.get('/api/karaneh/unit-personnel', requireAuth, (req: AuthenticatedRequest, res: Response) => {
  const canAccess =
    isCeoExecutiveUser(req.authUser) ||
    checkPermission(req.authUser, 'karaneh', 'view') ||
    checkPermission(req.authUser, 'karaneh', 'create') ||
    checkPermission(req.authUser, 'karaneh', 'edit') ||
    checkPermission(req.authUser, 'finalKaraneh', 'view');
  if (!canAccess) {
    return res.json({ success: true, data: [] });
  }
  const db = loadDatabase();
  const rows = (db.personnel || [])
    .filter((p: any) => isKaranehUnitAllowedForUser(req.authUser, p.department))
    .map((p: any) => ({
      id: p.id,
      personnelCode: p.personnelCode,
      fullName: p.fullName,
      department: p.department,
      position: p.position,
    }));
  res.json({ success: true, data: rows });
});

app.get('/api/karaneh', requireAuth, (req: AuthenticatedRequest, res: Response) => {
  const canKarView = canReadAllCompanyData(req.authUser, 'karaneh', 'view');
  const canFinalView = canReadAllCompanyData(req.authUser, 'finalKaraneh', 'view');
  if (!canKarView && !canFinalView) {
    return res.json({ success: true, data: [] });
  }
  const db = loadDatabase();
  const { period, scope } = req.query;
  let list = db.karaneh || [];
  if (period) {
    list = list.filter((k: any) => k.period === period);
  }
  if (scope === 'submitted') {
    list =
      canFinalView || hasFullKaranehScope(req.authUser)
        ? list.filter((k: any) => k.status === 'submitted')
        : list.filter((k: any) => k.status === 'submitted' && isOwnKaranehRecord(k, req.authUser) && isKaranehUnitAllowedForUser(req.authUser, k.department));
  } else if (!hasFullKaranehScope(req.authUser) || !canKarView) {
    list = list.filter(
      (k: any) =>
        (canKarView && isOwnKaranehRecord(k, req.authUser) && isKaranehUnitAllowedForUser(req.authUser, k.department)) ||
        (canFinalView && k.status === 'submitted')
    );
  }

  res.json({ success: true, data: list });
});

app.get('/api/karaneh/comparison', requireAuth, (req: AuthenticatedRequest, res: Response) => {
  const canKarView = canReadAllCompanyData(req.authUser, 'karaneh', 'view');
  const canFinalView = canReadAllCompanyData(req.authUser, 'finalKaraneh', 'view');
  if (!canKarView && !canFinalView) {
    return res.status(403).json({ success: false, message: 'شما مجوز لازم برای مشاهده این بخش را ندارید.' });
  }
  const db = loadDatabase();
  const currentPeriod = (req.query.currentPeriod as string) || '1403-08';
  const previousPeriod = (req.query.previousPeriod as string) || '1403-07';
  const scope = req.query.scope as string | undefined;

  const filterForUser = (list: any[]) => {
    if (scope === 'submitted') {
      return canFinalView || isSuperAdminUser(req.authUser)
        ? list.filter((k: any) => k.status === 'submitted')
        : list.filter((k: any) => k.status === 'submitted' && isOwnKaranehRecord(k, req.authUser) && isKaranehUnitAllowedForUser(req.authUser, k.department));
    }
    if (canKarView && hasFullKaranehScope(req.authUser)) return list;
    return list.filter(
      (k: any) =>
        (canKarView && isOwnKaranehRecord(k, req.authUser) && isKaranehUnitAllowedForUser(req.authUser, k.department)) ||
        (canFinalView && k.status === 'submitted')
    );
  };

  const currentRecords = filterForUser((db.karaneh || []).filter((k: any) => k.period === currentPeriod));
  const previousRecords = filterForUser((db.karaneh || []).filter((k: any) => k.period === previousPeriod));

  const prevMap = new Map();
  for (const prev of previousRecords) {
    prevMap.set(String(prev.personnelCode).trim(), prev);
  }

  const comparisonRows = currentRecords.map((curr: any) => {
    const code = String(curr.personnelCode).trim();
    const prev = prevMap.get(code);

    const prevFinal = prev ? Number(prev.finalKaraneh || 0) : 0;
    const currFinal = Number(curr.finalKaraneh || 0);
    const diffAmount = currFinal - prevFinal;

    let diffPercent = 0;
    if (prevFinal > 0) {
      diffPercent = Number(((diffAmount / prevFinal) * 100).toFixed(1));
    } else if (currFinal > 0) {
      diffPercent = 100;
    }

    let trend: 'increase' | 'decrease' | 'unchanged' | 'new' = 'unchanged';
    if (!prev) {
      trend = 'new';
    } else if (diffAmount > 0) {
      trend = 'increase';
    } else if (diffAmount < 0) {
      trend = 'decrease';
    }

    const rawFull = String(curr.fullName || '').trim();
    const nameParts = rawFull ? rawFull.split(/\s+/).filter(Boolean) : [];
    const firstName = String(curr.firstName || '').trim() || nameParts[0] || '';
    const lastName = String(curr.lastName || '').trim() || nameParts.slice(1).join(' ') || '';

    return {
      id: curr.id,
      personnelId: curr.personnelId,
      personnelCode: curr.personnelCode,
      firstName,
      lastName,
      fullName: `${firstName} ${lastName}`.trim() || rawFull,
      department: curr.department,
      position: curr.position,
      currentKaraneh: currFinal,
      previousKaraneh: prevFinal,
      diffAmount,
      diffPercent,
      trend,
      notes: curr.notes || '',
      status: curr.status === 'submitted' ? 'submitted' : 'draft',
      submittedAt: curr.submittedAt || '',
      submittedBy: curr.submittedBy || '',
      submittedByName: curr.submittedByName || '',
      updatedAt: curr.updatedAt || '',
      updatedByUserId: curr.updatedByUserId || '',
      updatedByUsername: curr.updatedByUsername || '',
      updatedByName: curr.updatedByName || '',
      createdByUserId: curr.createdByUserId || '',
      createdByUsername: curr.createdByUsername || '',
      createdByName: curr.createdByName || '',
    };
  });

  const totalCurrent = comparisonRows.reduce((sum: number, r: any) => sum + r.currentKaraneh, 0);
  const totalPrevious = comparisonRows.reduce((sum: number, r: any) => sum + r.previousKaraneh, 0);
  const totalDiff = totalCurrent - totalPrevious;
  const overallGrowthPercent = totalPrevious > 0 ? Number(((totalDiff / totalPrevious) * 100).toFixed(1)) : 0;

  res.json({
    success: true,
    data: {
      currentPeriod,
      previousPeriod,
      comparisonRows,
      summary: {
        totalEmployees: comparisonRows.length,
        totalCurrent,
        totalPrevious,
        totalDiff,
        overallGrowthPercent,
        countIncreased: comparisonRows.filter((r: any) => r.trend === 'increase').length,
        countDecreased: comparisonRows.filter((r: any) => r.trend === 'decrease').length,
        countUnchanged: comparisonRows.filter((r: any) => r.trend === 'unchanged').length,
        countNew: comparisonRows.filter((r: any) => r.trend === 'new').length,
      }
    }
  });
});

app.post('/api/karaneh', requireAuth, async (req: AuthenticatedRequest, res: Response) => {
  const db = loadDatabase();
  const kData = req.body;
  const isEdit = !!kData.id;
  const hasKarPerm = checkPermission(req.authUser, 'karaneh', isEdit ? 'edit' : 'create');
  const hasFinalEditPerm = isEdit && checkPermission(req.authUser, 'finalKaraneh', 'edit');
  if (!hasKarPerm && !hasFinalEditPerm) {
    return res.status(403).json({ success: false, message: 'شما مجوز ثبت یا ویرایش کارانه را ندارید.' });
  }

  if (!kData.personnelCode || !kData.period) {
    return res.status(400).json({ success: false, message: 'کد پرسنلی و دوره کارانه الزامی است.' });
  }

  const fullScope = hasFullKaranehScope(req.authUser);
  let existingIndex = -1;
  if (kData.id) {
    existingIndex = db.karaneh.findIndex((k: any) => k.id === kData.id);
    if (existingIndex >= 0) {
      const targetRec = db.karaneh[existingIndex];
      if (!fullScope && !isOwnKaranehRecord(targetRec, req.authUser) && !(hasFinalEditPerm && targetRec.status === 'submitted')) {
        return res.status(403).json({ success: false, message: 'شما تنها مجاز به ویرایش رکوردهای کارانه ثبت‌شده توسط خودتان هستید.' });
      }
    }
  } else {
    existingIndex = db.karaneh.findIndex(
      (k: any) =>
        String(k.personnelCode).trim() === String(kData.personnelCode).trim() &&
        k.period === kData.period &&
        (fullScope || isOwnKaranehRecord(k, req.authUser))
    );
  }
  const existing = existingIndex >= 0 ? db.karaneh[existingIndex] : null;

  let effectiveDept = String(kData.department || existing?.department || '').trim();
  if (!fullScope) {
    const allowed = getKaranehAllowedUnitsForUser(req.authUser);
    if (!effectiveDept || effectiveDept === 'عمومی') {
      effectiveDept = allowed[0] || 'عمومی';
    }
    if (!isKaranehUnitAllowedForUser(req.authUser, effectiveDept) || (existing && !isKaranehUnitAllowedForUser(req.authUser, existing.department))) {
      return res.status(403).json({ success: false, message: `شما فقط مجاز به ثبت یا ویرایش کارانه واحد ${allowed.join('، ')} هستید.` });
    }
  } else if (!effectiveDept) {
    effectiveDept = 'عمومی';
  }

  const baseKaraneh = Number(kData.baseKaraneh || 0);
  const overtimeBonus = Number(kData.overtimeBonus || 0);
  const deductions = Number(kData.deductions || 0);
  const finalKaraneh = kData.finalKaraneh !== undefined ? Number(kData.finalKaraneh) : (baseKaraneh + overtimeBonus - deductions);
  const canKeepSubmitted = isSuperAdminUser(req.authUser) || checkPermission(req.authUser, 'finalKaraneh', 'edit');
  const resolvedStatus =
    kData.status === 'submitted' && canKeepSubmitted
      ? 'submitted'
      : kData.status === 'draft'
      ? 'draft'
      : existing?.status === 'submitted' && canKeepSubmitted
      ? 'submitted'
      : existing?.status || 'draft';

  const rawFull = String(kData.fullName || existing?.fullName || '').trim();
  const rawParts = rawFull ? rawFull.split(/\s+/).filter(Boolean) : [];
  const firstName = String(kData.firstName ?? existing?.firstName ?? '').trim() || rawParts[0] || '';
  const lastName = String(kData.lastName ?? existing?.lastName ?? '').trim() || rawParts.slice(1).join(' ') || '';
  const fullName = `${firstName} ${lastName}`.trim() || rawFull || 'پرسنل';

  const record = {
    id: existing?.id || kData.id || `k-${Date.now()}`,
    personnelId: kData.personnelId || existing?.personnelId || '',
    personnelCode: String(kData.personnelCode).trim(),
    firstName,
    lastName,
    fullName,
    department: effectiveDept,
    position: kData.position ?? existing?.position ?? '',
    period: kData.period,
    baseKaraneh,
    overtimeBonus,
    deductions,
    finalKaraneh,
    notes: kData.notes ?? existing?.notes ?? '',
    status: resolvedStatus,
    submittedAt: resolvedStatus === 'submitted' ? (kData.submittedAt || existing?.submittedAt || '') : '',
    submittedBy: resolvedStatus === 'submitted' ? (kData.submittedBy || existing?.submittedBy || '') : '',
    submittedByName: resolvedStatus === 'submitted' ? (kData.submittedByName || existing?.submittedByName || '') : '',
    ...buildCreatedByMetaServer(req.authUser, existing),
    ...buildEditorMetaServer(req.authUser),
  };

  if (existingIndex >= 0) {
    db.karaneh[existingIndex] = record;
  } else {
    db.karaneh.push(record);
  }
  recordAuditLogServer(db, req.authUser, {
    module: 'karaneh',
    action: existing ? 'update' : 'create',
    targetId: record.id,
    targetLabel: `${record.fullName} (${record.personnelCode} - ${record.period})`,
    summary: `${existing ? 'ویرایش' : 'ثبت'} کارانه «${record.fullName}» دوره ${record.period}`,
    changes: existing ? computeAuditDiffServer(existing, record, 'karaneh') : [],
  });

  try {
    await persistDatabase(db);
    return res.json({ success: true, data: record, message: 'کارانه پرسنل با موفقیت ثبت شد.' });
  } catch (err) {
    console.error('Failed to save karaneh:', err);
    return res.status(500).json({ success: false, message: 'خطا در ذخیره‌سازی کارانه در پایگاه داده.' });
  }
});

app.post('/api/karaneh/batch-import', requireAuth, requirePerm('karaneh', 'importExcel'), async (req: AuthenticatedRequest, res: Response) => {
  const db = loadDatabase();
  const { period, items } = req.body;

  if (!period || !Array.isArray(items) || items.length === 0) {
    return res.status(400).json({ success: false, message: 'دوره کارانه و لیست رکوردها الزامی است.' });
  }

  const fullScope = hasFullKaranehScope(req.authUser);
  const allowedUnits = getKaranehAllowedUnitsForUser(req.authUser);
  const defaultUnit = !fullScope && allowedUnits.length > 0 ? allowedUnits[0] : 'عمومی';

  const pMap = new Map<string, any>();
  for (const p of db.personnel || []) {
    const c = String(p.personnelCode || '').trim();
    if (c && !pMap.has(c)) pMap.set(c, p);
  }
  const kIdxMap = new Map<string, number>();
  (db.karaneh || []).forEach((k: any, i: number) => {
    if (!fullScope && !isOwnKaranehRecord(k, req.authUser)) return;
    const key = `${String(k.personnelCode || '').trim()}::${k.period}`;
    if (!kIdxMap.has(key)) kIdxMap.set(key, i);
  });
  const editorMeta = buildEditorMetaServer(req.authUser);

  let added = 0;
  let updated = 0;
  let skippedUnit = 0;
  for (const row of items) {
    const code = String(row.personnelCode || row['کد پرسنلی'] || '').trim();
    if (!code) continue;

    const matchingPersonnel = pMap.get(code);
    const kKey = `${code}::${period}`;
    const existingIndex = kIdxMap.get(kKey) ?? -1;
    const existing = existingIndex >= 0 ? db.karaneh[existingIndex] : null;

    let department = String(
      row.department || row['واحد اداری'] || row['واحد سازمانی'] || row['واحد'] || (matchingPersonnel ? matchingPersonnel.department : existing?.department || '')
    ).trim();
    if (!department) department = defaultUnit;
    if (!fullScope && !isKaranehUnitAllowedForUser(req.authUser, department)) {
      skippedUnit++;
      continue;
    }

    const rawFullInput = String(row.fullName || row['نام و نام خانوادگی'] || '').trim();
    const baseFallbackFull = rawFullInput || (matchingPersonnel ? matchingPersonnel.fullName : existing?.fullName || '');
    const baseParts = baseFallbackFull ? baseFallbackFull.split(/\s+/).filter(Boolean) : [];
    const firstName = String(row.firstName || row['نام'] || '').trim() || String(matchingPersonnel?.firstName || existing?.firstName || '').trim() || baseParts[0] || '';
    const lastName = String(row.lastName || row['نام خانوادگی'] || row['فامیل'] || '').trim() || String(matchingPersonnel?.lastName || existing?.lastName || '').trim() || baseParts.slice(1).join(' ') || '';
    const fullName = `${firstName} ${lastName}`.trim() || baseFallbackFull || 'پرسنل';
    const position = row.position || row['پست سازمانی'] || row['پست و سمت'] || row['پست'] || row['سمت'] || (matchingPersonnel ? matchingPersonnel.position : existing?.position || '');

    const baseKaraneh = Number(row.baseKaraneh || row['کارانه پایه (ریال)'] || row['کارانه پایه'] || 0);
    const overtimeBonus = Number(row.overtimeBonus || row['پاداش تشویقی (ریال)'] || row['پاداش تشویقی'] || row['اضافه کاری'] || 0);
    const deductions = Number(row.deductions || row['کسورات (ریال)'] || row['کسورات'] || 0);

    const explicitFinal = row.finalKaraneh ?? row['مبلغ کارانه (ریال)'] ?? row['مبلغ کارانه'] ?? row['کارانه خالص نهایی (ریال)'] ?? row['کارانه خالص'] ?? row['کارانه'] ?? row['مبلغ'] ?? row.amount;
    const finalKaraneh = explicitFinal !== undefined ? Number(explicitFinal) : (baseKaraneh + overtimeBonus - deductions);
    const notes = row.notes || row['توضیحات'] || row['یادداشت'] || '';

    const record = {
      id: existing ? existing.id : `k-${Date.now()}-${Math.random().toString(36).substring(2, 6)}`,
      personnelId: matchingPersonnel ? matchingPersonnel.id : (existing?.personnelId || ''),
      personnelCode: code,
      firstName,
      lastName,
      fullName,
      department,
      position,
      period,
      baseKaraneh,
      overtimeBonus,
      deductions,
      finalKaraneh,
      notes,
      status: existing?.status === 'submitted' && fullScope ? 'submitted' : 'draft',
      submittedAt: existing?.status === 'submitted' && fullScope ? (existing.submittedAt || '') : '',
      submittedBy: existing?.status === 'submitted' && fullScope ? (existing.submittedBy || '') : '',
      submittedByName: existing?.status === 'submitted' && fullScope ? (existing.submittedByName || '') : '',
      ...buildCreatedByMetaServer(req.authUser, existing),
      ...editorMeta,
    };

    if (existingIndex >= 0) {
      db.karaneh[existingIndex] = record;
      updated++;
    } else {
      const newIdx = db.karaneh.length;
      db.karaneh.push(record);
      kIdxMap.set(kKey, newIdx);
      added++;
    }
  }

  const count = added + updated;
  if (count > 0) {
    recordAuditLogServer(db, req.authUser, {
      module: 'karaneh',
      action: 'import_excel',
      targetLabel: `دوره ${period}`,
      summary: `بارگذاری اکسل کارانه دوره ${period} (${added} جدید، ${updated} به‌روزرسانی)`,
      recordCount: count,
    });
  }
  try {
    if (count > 0) await persistDatabase(db);
    return res.json({
      success: true,
      added,
      updated,
      skippedUnit,
      data: { inserted: added, updated, skipped: skippedUnit, skippedUnit },
      message: count > 0
        ? `کارانه دوره با موفقیت بارگذاری شد (${count} رکورد ثبت و محاسبه گردید${skippedUnit > 0 ? `، ${skippedUnit} ردیف سایر واحدها نادیده گرفته شد` : ''}).`
        : skippedUnit > 0
        ? `هیچ‌یک از ردیف‌های این دسته متعلق به واحد مجاز شما (${allowedUnits.join('، ')}) نبود.`
        : 'رکورد معتبری در این دسته وجود نداشت.',
    });
  } catch (err) {
    console.error('Failed to batch import karaneh:', err);
    return res.status(500).json({ success: false, message: 'خطا در ذخیره‌سازی گروهی کارانه در پایگاه داده.' });
  }
});

app.post('/api/karaneh/submit', requireAuth, async (req: AuthenticatedRequest, res: Response) => {
  const canSubmit =
    isSuperAdminUser(req.authUser) ||
    checkPermission(req.authUser, 'karaneh', 'submit') ||
    checkPermission(req.authUser, 'finalKaraneh', 'edit');
  if (!canSubmit) {
    return res.status(403).json({ success: false, message: 'شما مجوز ارسال کارانه به کارانه نهایی را ندارید.' });
  }
  const db = loadDatabase();
  const { period, department } = req.body || {};
  const targetDept = String(department || '').trim();
  if (!period) return res.status(400).json({ success: false, message: 'دوره کارانه الزامی است.' });
  if (targetDept && !hasFullKaranehScope(req.authUser) && !isKaranehUnitAllowedForUser(req.authUser, targetDept)) {
    return res.status(403).json({ success: false, message: 'شما مجاز به ارسال کارانه سایر واحدها نیستید.' });
  }

  const fullScope = hasFullKaranehScope(req.authUser);
  const editorMeta = buildEditorMetaServer(req.authUser);
  const nowTime = editorMeta.updatedAt;
  let submittedCount = 0;

  db.karaneh = (db.karaneh || []).map((r: any) => {
    if (r.period !== period) return r;
    if (targetDept && normPayrollKey(String(r.department || '')) !== normPayrollKey(targetDept)) return r;
    if (!fullScope && (!isOwnKaranehRecord(r, req.authUser) || !isKaranehUnitAllowedForUser(req.authUser, r.department))) return r;
    submittedCount++;
    return {
      ...r,
      status: 'submitted',
      submittedAt: nowTime,
      submittedBy: req.authUser.username,
      submittedByName: req.authUser.fullName,
      ...buildCreatedByMetaServer(req.authUser, r),
      ...editorMeta,
    };
  });

  if (submittedCount === 0) {
    return res.status(400).json({ success: false, message: 'رکورد کارانه‌ای برای ارسال در این دوره و واحد یافت نشد.' });
  }
  recordAuditLogServer(db, req.authUser, {
    module: 'karaneh',
    action: 'submit',
    targetLabel: targetDept ? `${period} - ${targetDept}` : period,
    summary: `ارسال نهایی کارانه دوره ${period}${targetDept ? ` (${targetDept})` : ''} برای ${submittedCount} نفر`,
    recordCount: submittedCount,
  });
  await persistDatabase(db);
  return res.json({
    success: true,
    submittedCount,
    message: `کارانه ${submittedCount} نفر در دوره ${period} با موفقیت تأیید و به صفحه «کارانه نهایی ارسالی» ارسال گردید.`,
  });
});

app.post('/api/karaneh/reopen', requireAuth, async (req: AuthenticatedRequest, res: Response) => {
  if (!isSuperAdminUser(req.authUser) && !checkPermission(req.authUser, 'finalKaraneh', 'edit')) {
    return res.status(403).json({ success: false, message: 'شما مجوز بازگرداندن کارانه به حالت پیش‌نویس را ندارید.' });
  }
  const db = loadDatabase();
  const { period, department } = req.body || {};
  const targetDept = String(department || '').trim();
  if (!period) return res.status(400).json({ success: false, message: 'دوره کارانه الزامی است.' });
  const editorMeta = buildEditorMetaServer(req.authUser);
  let reopenedCount = 0;

  db.karaneh = (db.karaneh || []).map((r: any) => {
    if (r.period !== period || r.status !== 'submitted') return r;
    if (targetDept && normPayrollKey(String(r.department || '')) !== normPayrollKey(targetDept)) return r;
    reopenedCount++;
    return {
      ...r,
      status: 'draft',
      submittedAt: '',
      submittedBy: '',
      submittedByName: '',
      ...editorMeta,
    };
  });

  if (reopenedCount > 0) {
    recordAuditLogServer(db, req.authUser, {
      module: 'finalKaraneh',
      action: 'reopen',
      targetLabel: targetDept ? `${period} - ${targetDept}` : period,
      summary: `بازگرداندن کارانه دوره ${period}${targetDept ? ` (${targetDept})` : ''} به پیش‌نویس (${reopenedCount} نفر)`,
      recordCount: reopenedCount,
    });
  }
  await persistDatabase(db);
  return res.json({
    success: true,
    reopenedCount,
    message: `کارانه ${reopenedCount} نفر به حالت پیش‌نویس واحد بازگردانده شد.`,
  });
});

app.delete('/api/karaneh/:id', requireAuth, async (req: AuthenticatedRequest, res: Response) => {
  const canKarDel = checkPermission(req.authUser, 'karaneh', 'delete');
  const canFinalDel = checkPermission(req.authUser, 'finalKaraneh', 'delete');
  if (!canKarDel && !canFinalDel) {
    return res.status(403).json({ success: false, message: 'شما مجوز حذف کارانه را ندارید.' });
  }
  const db = loadDatabase();
  const { id } = req.params;
  const target = (db.karaneh || []).find((k: any) => k.id === id);
  if (!hasFullKaranehScope(req.authUser) && target) {
    const allowFinalSubmitted = canFinalDel && target.status === 'submitted';
    const allowOwn = canKarDel && isOwnKaranehRecord(target, req.authUser) && isKaranehUnitAllowedForUser(req.authUser, target.department);
    if (!allowFinalSubmitted && !allowOwn) {
      return res.status(403).json({ success: false, message: 'شما مجاز به حذف کارانه سایر کاربران یا واحدها نیستید.' });
    }
  }
  db.karaneh = db.karaneh.filter((k: any) => k.id !== id);
  if (target) {
    recordAuditLogServer(db, req.authUser, {
      module: 'karaneh',
      action: 'delete',
      targetId: id,
      targetLabel: `${target.fullName || ''} (${target.personnelCode || ''} - ${target.period || ''})`,
      summary: `حذف رکورد کارانه «${target.fullName || id}»`,
    });
  }
  try {
    await persistDatabase(db);
    return res.json({ success: true, message: 'رکورد کارانه با موفقیت حذف گردید.' });
  } catch (err) {
    console.error('Failed to delete karaneh:', err);
    return res.status(500).json({ success: false, message: 'خطا در حذف رکورد کارانه از پایگاه داده.' });
  }
});

app.post('/api/karaneh/batch-delete', requireAuth, async (req: AuthenticatedRequest, res: Response) => {
  const canKarDel = checkPermission(req.authUser, 'karaneh', 'delete');
  const canFinalDel = checkPermission(req.authUser, 'finalKaraneh', 'delete');
  if (!canKarDel && !canFinalDel) {
    return res.status(403).json({ success: false, message: 'شما مجوز حذف گروهی کارانه را ندارید.' });
  }
  const db = loadDatabase();
  const { ids } = req.body;
  if (!Array.isArray(ids) || ids.length === 0) {
    return res.status(400).json({ success: false, message: 'موردی برای حذف انتخاب نشده است.' });
  }
  const idSet = new Set(ids.map((id: any) => String(id)));
  const fullScope = hasFullKaranehScope(req.authUser);
  const before = (db.karaneh || []).length;
  db.karaneh = (db.karaneh || []).filter((k: any) => {
    if (!idSet.has(k.id)) return true;
    if (fullScope) return false;
    const allowFinalSubmitted = canFinalDel && k.status === 'submitted';
    const allowOwn = canKarDel && isOwnKaranehRecord(k, req.authUser) && isKaranehUnitAllowedForUser(req.authUser, k.department);
    if (!allowFinalSubmitted && !allowOwn) return true;
    return false;
  });
  const deletedCount = before - db.karaneh.length;
  if (deletedCount > 0) {
    recordAuditLogServer(db, req.authUser, {
      module: 'karaneh',
      action: 'batch_delete',
      summary: `حذف گروهی ${deletedCount} رکورد کارانه`,
      recordCount: deletedCount,
    });
  }
  try {
    await persistDatabase(db);
    return res.json({ success: true, deletedCount, message: `${deletedCount} رکورد کارانه با موفقیت حذف شد.` });
  } catch (err) {
    console.error('Failed to batch delete karaneh:', err);
    return res.status(500).json({ success: false, message: 'خطا در حذف گروهی کارانه از پایگاه داده.' });
  }
});

app.post('/api/karaneh/delete-all', requireAuth, async (req: AuthenticatedRequest, res: Response) => {
  const { period, scope } = req.body || {};
  const targetScope = scope === 'submitted' ? 'submitted' : 'all';
  const canFinalDelAll = checkPermission(req.authUser, 'finalKaraneh', 'deleteAll');
  const canKarDelAll = checkPermission(req.authUser, 'karaneh', 'deleteAll');
  const hasPerm = targetScope === 'submitted' ? (canFinalDelAll || canKarDelAll) : canKarDelAll;
  if (!hasPerm) {
    return res.status(403).json({ success: false, message: 'شما مجوز پاکسازی کامل کارانه را ندارید.' });
  }
  createSafetySnapshot('pre_delete_all_karaneh');
  const db = loadDatabase();
  const fullScope = hasFullKaranehScope(req.authUser);
  const before = (db.karaneh || []).length;
  db.karaneh = (db.karaneh || []).filter((k: any) => {
    if (period && k.period !== period) return true;
    if (targetScope === 'submitted') {
      if (k.status !== 'submitted') return true;
      if (!fullScope && !canFinalDelAll && !(isOwnKaranehRecord(k, req.authUser) && isKaranehUnitAllowedForUser(req.authUser, k.department))) {
        return true;
      }
      return false;
    }
    if (!fullScope && (!isOwnKaranehRecord(k, req.authUser) || !isKaranehUnitAllowedForUser(req.authUser, k.department))) return true;
    return false;
  });
  const deletedCount = before - db.karaneh.length;
  recordAuditLogServer(db, req.authUser, {
    module: targetScope === 'submitted' ? 'finalKaraneh' : 'karaneh',
    action: 'delete_all',
    targetLabel: period ? `دوره ${period}` : 'کل دوره‌ها',
    summary: `پاکسازی جدول ${targetScope === 'submitted' ? 'کارانه نهایی ارسالی' : 'کارانه'} (${deletedCount} رکورد)`,
    recordCount: deletedCount,
  });
  try {
    await persistDatabase(db);
    return res.json({
      success: true,
      deletedCount,
      message: period
        ? `تمام رکوردهای کارانه دوره ${period} (${deletedCount} رکورد) حذف شدند.`
        : `کل جدول کارانه (${deletedCount} رکورد) پاکسازی شد.`,
    });
  } catch (err) {
    console.error('Failed to delete all karaneh:', err);
    return res.status(500).json({ success: false, message: 'خطا در پاکسازی جدول کارانه.' });
  }
});

// 5. Job Groups & Grades Management
app.get('/api/job-groups', requireAuth, (req: AuthenticatedRequest, res: Response) => {
  if (!canReadAllCompanyData(req.authUser, 'jobGroups', 'view')) {
    return res.json({ success: true, data: [] });
  }
  const db = loadDatabase();
  res.json({ success: true, data: db.jobGroups || [] });
});

app.post('/api/job-groups', requireAuth, requirePerm('jobGroups', 'create'), async (req: AuthenticatedRequest, res: Response) => {
  const db = loadDatabase();
  const data = req.body;

  if (!data.code || !data.title) {
    return res.status(400).json({ success: false, message: 'کد گروه و عنوان شغلی الزامی است.' });
  }

  const newGroup = {
    id: `jg-${Date.now()}`,
    ...data,
    grade: Number(data.grade || 1),
    minBaseSalary: Number(data.minBaseSalary || 0),
    maxBaseSalary: Number(data.maxBaseSalary || 0),
    maxKaranehCeiling: Number(data.maxKaranehCeiling || 0),
    requiredExperienceYears: Number(data.requiredExperienceYears || 0),
    ...buildEditorMetaServer(req.authUser),
  };

  db.jobGroups.push(newGroup);
  recordAuditLogServer(db, req.authUser, {
    module: 'jobGroups',
    action: 'create',
    targetId: newGroup.id,
    targetLabel: `${newGroup.code} - ${newGroup.title}`,
    summary: `ایجاد گروه شغلی «${newGroup.code} - ${newGroup.title}»`,
  });
  try {
    await persistDatabase(db);
    return res.json({ success: true, data: newGroup, message: 'گروه شغلی جدید ایجاد شد.' });
  } catch (err) {
    console.error('Failed to create job group:', err);
    return res.status(500).json({ success: false, message: 'خطا در ثبت گروه شغلی در پایگاه داده.' });
  }
});

app.put('/api/job-groups/:id', requireAuth, requirePerm('jobGroups', 'edit'), async (req: AuthenticatedRequest, res: Response) => {
  const db = loadDatabase();
  const { id } = req.params;
  const index = db.jobGroups.findIndex((g: any) => g.id === id);

  if (index === -1) {
    return res.status(404).json({ success: false, message: 'گروه شغلی یافت نشد.' });
  }

  const prev = db.jobGroups[index];
  db.jobGroups[index] = {
    ...prev,
    ...req.body,
    ...buildEditorMetaServer(req.authUser),
  };
  const changes = computeAuditDiffServer(prev, db.jobGroups[index], 'jobGroups');
  recordAuditLogServer(db, req.authUser, {
    module: 'jobGroups',
    action: 'update',
    targetId: id,
    targetLabel: `${db.jobGroups[index].code} - ${db.jobGroups[index].title}`,
    summary: `ویرایش گروه شغلی «${db.jobGroups[index].code}»`,
    changes,
  });

  try {
    await persistDatabase(db);
    return res.json({ success: true, data: db.jobGroups[index], message: 'گروه شغلی با موفقیت ویرایش شد.' });
  } catch (err) {
    console.error('Failed to update job group:', err);
    return res.status(500).json({ success: false, message: 'خطا در ویرایش گروه شغلی در پایگاه داده.' });
  }
});

app.delete('/api/job-groups/:id', requireAuth, requirePerm('jobGroups', 'delete'), async (req: AuthenticatedRequest, res: Response) => {
  const db = loadDatabase();
  const { id } = req.params;
  const target = (db.jobGroups || []).find((g: any) => g.id === id);
  db.jobGroups = db.jobGroups.filter((g: any) => g.id !== id);
  if (target) {
    recordAuditLogServer(db, req.authUser, {
      module: 'jobGroups',
      action: 'delete',
      targetId: id,
      targetLabel: `${target.code || ''} - ${target.title || ''}`,
      summary: `حذف گروه شغلی «${target.code || id}»`,
    });
  }
  try {
    await persistDatabase(db);
    return res.json({ success: true, message: 'گروه شغلی حذف شد.' });
  } catch (err) {
    console.error('Failed to delete job group:', err);
    return res.status(500).json({ success: false, message: 'خطا در حذف گروه شغلی از پایگاه داده.' });
  }
});

app.post('/api/job-groups/batch-delete', requireAuth, requirePerm('jobGroups', 'delete'), async (req: AuthenticatedRequest, res: Response) => {
  const db = loadDatabase();
  const { ids } = req.body;
  if (!Array.isArray(ids) || ids.length === 0) {
    return res.status(400).json({ success: false, message: 'موردی برای حذف انتخاب نشده است.' });
  }
  const idSet = new Set(ids.map((id: any) => String(id)));
  const before = (db.jobGroups || []).length;
  db.jobGroups = (db.jobGroups || []).filter((g: any) => !idSet.has(g.id));
  const deletedCount = before - db.jobGroups.length;
  if (deletedCount > 0) {
    recordAuditLogServer(db, req.authUser, {
      module: 'jobGroups',
      action: 'batch_delete',
      summary: `حذف گروهی ${deletedCount} گروه شغلی`,
      recordCount: deletedCount,
    });
  }
  try {
    await persistDatabase(db);
    return res.json({ success: true, deletedCount, message: `${deletedCount} گروه شغلی با موفقیت حذف شد.` });
  } catch (err) {
    console.error('Failed to batch delete job groups:', err);
    return res.status(500).json({ success: false, message: 'خطا در حذف گروهی رتبه‌های شغلی از پایگاه داده.' });
  }
});

app.post('/api/job-groups/delete-all', requireAuth, requirePerm('jobGroups', 'deleteAll'), async (req: AuthenticatedRequest, res: Response) => {
  createSafetySnapshot('pre_delete_all_job_groups');
  const db = loadDatabase();
  const deletedCount = (db.jobGroups || []).length;
  db.jobGroups = [];
  recordAuditLogServer(db, req.authUser, {
    module: 'jobGroups',
    action: 'delete_all',
    summary: `پاکسازی کامل جدول گروه‌های شغلی (${deletedCount} رکورد)`,
    recordCount: deletedCount,
  });
  try {
    await persistDatabase(db);
    return res.json({ success: true, deletedCount, message: `کل جدول گروه‌های شغلی (${deletedCount} رکورد) پاکسازی شد.` });
  } catch (err) {
    console.error('Failed to delete all job groups:', err);
    return res.status(500).json({ success: false, message: 'خطا در پاکسازی جدول گروه‌های شغلی.' });
  }
});

// 5b. Job Classifications (18-column personnel classification table)
app.get('/api/job-classifications', requireAuth, (req: AuthenticatedRequest, res: Response) => {
  if (!canReadAllCompanyData(req.authUser, 'jobGroups', 'view')) {
    return res.json({ success: true, data: [] });
  }
  const db = loadDatabase();
  res.json({ success: true, data: db.jobClassifications || [] });
});

app.post('/api/job-classifications', requireAuth, requirePerm('jobGroups', 'create'), async (req: AuthenticatedRequest, res: Response) => {
  const db = loadDatabase();
  const data = req.body;
  if (!data.personnelCode) {
    return res.status(400).json({ success: false, message: 'کد پرسنلی الزامی است.' });
  }

  const newRecord = {
    id: `jc-${Date.now()}`,
    personnelCode: String(data.personnelCode || '').trim(),
    firstName: String(data.firstName || ''),
    lastName: String(data.lastName || ''),
    workLocation: String(data.workLocation || ''),
    department: String(data.department || ''),
    nationalId: String(data.nationalId || ''),
    education: String(data.education || ''),
    hireDate: String(data.hireDate || ''),
    hireMonth: String(data.hireMonth || ''),
    miningExperienceDays: String(data.miningExperienceDays || ''),
    totalInsuranceHistory: String(data.totalInsuranceHistory || ''),
    miningExperience: String(data.miningExperience || ''),
    nonMiningExperience: String(data.nonMiningExperience || ''),
    jobGroup: String(data.jobGroup || ''),
    groupGapFrom1405: String(data.groupGapFrom1405 || ''),
    nextGroupGap: String(data.nextGroupGap || ''),
    jobTitle: String(data.jobTitle || ''),
    position: String(data.position || ''),
    ...buildEditorMetaServer(req.authUser),
  };

  db.jobClassifications.push(newRecord);
  recordAuditLogServer(db, req.authUser, {
    module: 'jobClassifications',
    action: 'create',
    targetId: newRecord.id,
    targetLabel: `${newRecord.firstName} ${newRecord.lastName} (${newRecord.personnelCode})`.trim(),
    summary: `ثبت رکورد طبقه‌بندی شغلی برای کد پرسنلی ${newRecord.personnelCode}`,
  });
  try {
    await persistDatabase(db);
    return res.json({ success: true, data: newRecord, message: 'رکورد طبقه‌بندی شغلی با موفقیت ثبت شد.' });
  } catch (err) {
    console.error('Failed to create job classification:', err);
    return res.status(500).json({ success: false, message: 'خطا در ذخیره‌سازی طبقه‌بندی شغلی در پایگاه داده.' });
  }
});

app.put('/api/job-classifications/:id', requireAuth, requirePerm('jobGroups', 'edit'), async (req: AuthenticatedRequest, res: Response) => {
  const db = loadDatabase();
  const { id } = req.params;
  const index = db.jobClassifications.findIndex((item: any) => item.id === id);

  if (index === -1) {
    return res.status(404).json({ success: false, message: 'رکورد طبقه‌بندی یافت نشد.' });
  }

  const prev = db.jobClassifications[index];
  db.jobClassifications[index] = {
    ...prev,
    ...req.body,
    ...buildEditorMetaServer(req.authUser),
  };
  const changes = computeAuditDiffServer(prev, db.jobClassifications[index], 'jobClassifications');
  recordAuditLogServer(db, req.authUser, {
    module: 'jobClassifications',
    action: 'update',
    targetId: id,
    targetLabel: `${db.jobClassifications[index].firstName || ''} ${db.jobClassifications[index].lastName || ''} (${db.jobClassifications[index].personnelCode || ''})`.trim(),
    summary: `ویرایش طبقه‌بندی شغلی کد ${db.jobClassifications[index].personnelCode || id}`,
    changes,
  });

  try {
    await persistDatabase(db);
    return res.json({ success: true, data: db.jobClassifications[index], message: 'رکورد طبقه‌بندی شغلی ویرایش شد.' });
  } catch (err) {
    console.error('Failed to update job classification:', err);
    return res.status(500).json({ success: false, message: 'خطا در ویرایش طبقه‌بندی شغلی در پایگاه داده.' });
  }
});

app.delete('/api/job-classifications/:id', requireAuth, requirePerm('jobGroups', 'delete'), async (req: AuthenticatedRequest, res: Response) => {
  const db = loadDatabase();
  const { id } = req.params;
  const target = (db.jobClassifications || []).find((item: any) => item.id === id);
  db.jobClassifications = db.jobClassifications.filter((item: any) => item.id !== id);
  if (target) {
    recordAuditLogServer(db, req.authUser, {
      module: 'jobClassifications',
      action: 'delete',
      targetId: id,
      targetLabel: `${target.firstName || ''} ${target.lastName || ''} (${target.personnelCode || ''})`.trim(),
      summary: `حذف رکورد طبقه‌بندی شغلی کد ${target.personnelCode || id}`,
    });
  }
  try {
    await persistDatabase(db);
    return res.json({ success: true, message: 'رکورد طبقه‌بندی شغلی حذف شد.' });
  } catch (err) {
    console.error('Failed to delete job classification:', err);
    return res.status(500).json({ success: false, message: 'خطا در حذف طبقه‌بندی شغلی از پایگاه داده.' });
  }
});

app.post('/api/job-classifications/batch-import', requireAuth, requirePerm('jobGroups', 'importExcel'), async (req: AuthenticatedRequest, res: Response) => {
  const db = loadDatabase();
  const { items } = req.body;

  if (!Array.isArray(items) || items.length === 0) {
    return res.json({ success: true, added: 0, updated: 0, data: { inserted: 0, updated: 0 }, message: 'رکوردی در این دسته وجود نداشت.' });
  }

  const jcIdxMap = new Map<string, number>();
  (db.jobClassifications || []).forEach((item: any, i: number) => {
    const k = String(item.personnelCode || '').trim();
    if (k && !jcIdxMap.has(k)) jcIdxMap.set(k, i);
  });
  const editorMeta = buildEditorMetaServer(req.authUser);

  let added = 0;
  let updated = 0;

  for (const row of items) {
    const code = String(row.personnelCode ?? row['کد پرسنلی'] ?? '').trim();
    if (!code) continue;

    const mapped = {
      personnelCode: code,
      firstName: String(row.firstName ?? row['نام'] ?? ''),
      lastName: String(row.lastName ?? row['نام خانوادگی'] ?? ''),
      workLocation: String(row.workLocation ?? row['محل خدمت'] ?? ''),
      department: String(row.department ?? row['واحد'] ?? row['واحد سازمانی'] ?? ''),
      nationalId: String(row.nationalId ?? row['کد ملی'] ?? ''),
      education: String(row.education ?? row['مدرک تحصیلی'] ?? row['تحصیلات'] ?? ''),
      hireDate: String(row.hireDate ?? row['تاریخ استخدام'] ?? ''),
      hireMonth: String(row.hireMonth ?? row['ماه استخدام'] ?? ''),
      miningExperienceDays: String(row.miningExperienceDays ?? row['سابقه معدنی به روز'] ?? row['سابقه معدنی به‌روز'] ?? ''),
      totalInsuranceHistory: String(row.totalInsuranceHistory ?? row['سابقه بیمه کلی'] ?? ''),
      miningExperience: String(row.miningExperience ?? row['سابقه معدنی'] ?? ''),
      nonMiningExperience: String(row.nonMiningExperience ?? row['سابقه غیرمعدنی'] ?? row['سابقه غیر معدنی'] ?? ''),
      jobGroup: String(row.jobGroup ?? row['گروه شغلی'] ?? ''),
      groupGapFrom1405: String(row.groupGapFrom1405 ?? row['فاصله گروه از 1405 به بعد'] ?? row['فاصله گروه از ۱۴۰۵ به بعد'] ?? ''),
      nextGroupGap: String(row.nextGroupGap ?? row['فاصله گروه بعدی'] ?? ''),
      jobTitle: String(row.jobTitle ?? row['شغل'] ?? ''),
      position: String(row.position ?? row['پست'] ?? row['پست سازمانی'] ?? ''),
      ...editorMeta,
    };

    const idx = jcIdxMap.get(code) ?? -1;
    if (idx >= 0) {
      db.jobClassifications[idx] = { ...db.jobClassifications[idx], ...mapped };
      updated++;
    } else {
      const newIdx = db.jobClassifications.length;
      db.jobClassifications.push({
        id: `jc-${Date.now()}-${Math.random().toString(36).substring(2, 6)}`,
        ...mapped,
      });
      jcIdxMap.set(code, newIdx);
      added++;
    }
  }

  if (added + updated > 0) {
    recordAuditLogServer(db, req.authUser, {
      module: 'jobClassifications',
      action: 'import_excel',
      summary: `ورود اکسل طبقه‌بندی شغلی (${added} جدید، ${updated} به‌روزرسانی)`,
      recordCount: added + updated,
    });
  }

  try {
    await persistDatabase(db);
    return res.json({
      success: true,
      added,
      updated,
      data: { inserted: added, updated },
      message: `جدول طبقه‌بندی با موفقیت بارگذاری شد (${added} رکورد جدید و ${updated} رکورد به‌روزرسانی گردید).`
    });
  } catch (err) {
    console.error('Failed to batch import job classifications:', err);
    return res.status(500).json({ success: false, message: 'خطا در ذخیره‌سازی گروهی طبقه‌بندی شغلی در پایگاه داده.' });
  }
});

app.post('/api/job-classifications/batch-delete', requireAuth, requirePerm('jobGroups', 'delete'), async (req: AuthenticatedRequest, res: Response) => {
  const db = loadDatabase();
  const { ids } = req.body;
  if (!Array.isArray(ids) || ids.length === 0) {
    return res.status(400).json({ success: false, message: 'موردی برای حذف انتخاب نشده است.' });
  }
  const idSet = new Set(ids.map((id: any) => String(id)));
  const before = (db.jobClassifications || []).length;
  db.jobClassifications = (db.jobClassifications || []).filter((c: any) => !idSet.has(c.id));
  const deletedCount = before - db.jobClassifications.length;
  if (deletedCount > 0) {
    recordAuditLogServer(db, req.authUser, {
      module: 'jobClassifications',
      action: 'batch_delete',
      summary: `حذف گروهی ${deletedCount} رکورد طبقه‌بندی شغلی`,
      recordCount: deletedCount,
    });
  }
  try {
    await persistDatabase(db);
    return res.json({ success: true, deletedCount, message: `${deletedCount} ردیف طبقه‌بندی شغلی با موفقیت حذف شد.` });
  } catch (err) {
    console.error('Failed to batch delete job classifications:', err);
    return res.status(500).json({ success: false, message: 'خطا در حذف گروهی طبقه‌بندی شغلی از پایگاه داده.' });
  }
});

app.post('/api/job-classifications/delete-all', requireAuth, requirePerm('jobGroups', 'deleteAll'), async (req: AuthenticatedRequest, res: Response) => {
  createSafetySnapshot('pre_delete_all_job_classifications');
  const db = loadDatabase();
  const deletedCount = (db.jobClassifications || []).length;
  db.jobClassifications = [];
  recordAuditLogServer(db, req.authUser, {
    module: 'jobClassifications',
    action: 'delete_all',
    summary: `پاکسازی کامل جدول طبقه‌بندی مشاغل (${deletedCount} رکورد)`,
    recordCount: deletedCount,
  });
  try {
    await persistDatabase(db);
    return res.json({ success: true, deletedCount, message: `کل جدول طبقه‌بندی مشاغل ۱۸ ستونی (${deletedCount} رکورد) پاکسازی شد.` });
  } catch (err) {
    console.error('Failed to delete all job classifications:', err);
    return res.status(500).json({ success: false, message: 'خطا در پاکسازی جدول طبقه‌بندی مشاغل.' });
  }
});

// 6. Personnel Commitments
app.get('/api/commitments', requireAuth, (req: AuthenticatedRequest, res: Response) => {
  if (!canReadAllCompanyData(req.authUser, 'commitments', 'view')) {
    return res.json({ success: true, data: [] });
  }
  const db = loadDatabase();
  res.json({ success: true, data: db.commitments || [] });
});

app.post('/api/commitments', requireAuth, requirePerm('commitments', 'create'), async (req: AuthenticatedRequest, res: Response) => {
  const db = loadDatabase();
  const data = req.body;

  if (!data.personnelCode || !data.commitmentType) {
    return res.status(400).json({ success: false, message: 'کد پرسنلی و نوع تعهد الزامی است.' });
  }

  const matchingP = db.personnel.find((p: any) => String(p.personnelCode).trim() === String(data.personnelCode).trim());

  const newCommitment = {
    id: `cmt-${Date.now()}`,
    ...data,
    personnelId: matchingP ? matchingP.id : (data.personnelId || ''),
    personnelName: matchingP ? matchingP.fullName : (data.personnelName || 'پرسنل'),
    amount: Number(data.amount || 0),
    previouslyTakenAmount: Number(data.previouslyTakenAmount || 0),
    maxAllowedAmount: Number(data.maxAllowedAmount || 0),
    isArchived: Boolean(data.isArchived),
    archivedAt: data.isArchived ? (data.archivedAt || faDateOnlyServer()) : undefined,
    archiveCode: data.isArchived ? (data.archiveCode || `ARC-${Date.now().toString().slice(-5)}`) : undefined,
    status: data.status || 'جاری و معتبر',
    ...buildEditorMetaServer(req.authUser),
  };

  db.commitments.push(newCommitment);
  recordAuditLogServer(db, req.authUser, {
    module: 'commitments',
    action: 'create',
    targetId: newCommitment.id,
    targetLabel: `${newCommitment.personnelName} (${newCommitment.personnelCode})`,
    summary: `ثبت تعهد جدید «${newCommitment.commitmentType}» برای ${newCommitment.personnelName}`,
  });
  try {
    await persistDatabase(db);
    return res.json({ success: true, data: newCommitment, message: 'تعهد پرسنلی جدید با موفقیت ثبت شد.' });
  } catch (err) {
    console.error('Failed to create commitment:', err);
    return res.status(500).json({ success: false, message: 'خطا در ثبت سند تعهد در پایگاه داده.' });
  }
});

app.put('/api/commitments/:id', requireAuth, async (req: AuthenticatedRequest, res: Response) => {
  const db = loadDatabase();
  const { id } = req.params;
  const index = db.commitments.findIndex((c: any) => c.id === id);

  if (index === -1) {
    return res.status(404).json({ success: false, message: 'تعهد پرسنلی یافت نشد.' });
  }

  const isOnlyArchiveToggle = Object.keys(req.body).every((k) => ['isArchived', 'archivedAt', 'archiveCode'].includes(k));
  if (isOnlyArchiveToggle) {
    if (!checkPermission(req.authUser, 'commitments', 'archive') && !checkPermission(req.authUser, 'commitments', 'edit')) {
      return res.status(403).json({ success: false, message: 'شما مجوز بایگانی تعهدات را ندارید.' });
    }
  } else if (!checkPermission(req.authUser, 'commitments', 'edit')) {
    return res.status(403).json({ success: false, message: 'شما مجوز ویرایش تعهدات را ندارید.' });
  }

  const prev = db.commitments[index];
  const nextArchived = req.body.isArchived !== undefined ? Boolean(req.body.isArchived) : prev.isArchived;

  db.commitments[index] = {
    ...prev,
    ...req.body,
    amount: req.body.amount !== undefined ? Number(req.body.amount) : prev.amount,
    previouslyTakenAmount: req.body.previouslyTakenAmount !== undefined ? Number(req.body.previouslyTakenAmount) : prev.previouslyTakenAmount,
    maxAllowedAmount: req.body.maxAllowedAmount !== undefined ? Number(req.body.maxAllowedAmount) : prev.maxAllowedAmount,
    isArchived: nextArchived,
    archivedAt: nextArchived ? (req.body.archivedAt || prev.archivedAt || faDateOnlyServer()) : undefined,
    archiveCode: nextArchived ? (req.body.archiveCode || prev.archiveCode || `ARC-${Date.now().toString().slice(-5)}`) : undefined,
    ...buildEditorMetaServer(req.authUser),
  };
  const changes = computeAuditDiffServer(prev, db.commitments[index], 'commitments');
  recordAuditLogServer(db, req.authUser, {
    module: 'commitments',
    action: 'update',
    targetId: id,
    targetLabel: `${db.commitments[index].personnelName || ''} (${db.commitments[index].personnelCode || ''})`.trim(),
    summary: `${isOnlyArchiveToggle ? 'تغییر وضعیت بایگانی' : 'ویرایش'} سند تعهد «${db.commitments[index].personnelName || id}»`,
    changes,
  });

  try {
    await persistDatabase(db);
    return res.json({ success: true, data: db.commitments[index], message: 'تعهد پرسنلی با موفقیت به‌روزرسانی شد.' });
  } catch (err) {
    console.error('Failed to update commitment:', err);
    return res.status(500).json({ success: false, message: 'خطا در به‌روزرسانی سند تعهد در پایگاه داده.' });
  }
});

app.delete('/api/commitments/:id', requireAuth, requirePerm('commitments', 'delete'), async (req: AuthenticatedRequest, res: Response) => {
  const db = loadDatabase();
  const { id } = req.params;
  const target = (db.commitments || []).find((c: any) => c.id === id);
  db.commitments = db.commitments.filter((c: any) => c.id !== id);
  if (target) {
    recordAuditLogServer(db, req.authUser, {
      module: 'commitments',
      action: 'delete',
      targetId: id,
      targetLabel: `${target.personnelName || ''} (${target.personnelCode || ''})`.trim(),
      summary: `حذف سند تعهد «${target.personnelName || id}»`,
    });
  }
  try {
    await persistDatabase(db);
    return res.json({ success: true, message: 'سند تعهد پرسنلی حذف شد.' });
  } catch (err) {
    console.error('Failed to delete commitment:', err);
    return res.status(500).json({ success: false, message: 'خطا در حذف سند تعهد از پایگاه داده.' });
  }
});

app.post('/api/commitments/batch-import', requireAuth, requirePerm('commitments', 'importExcel'), async (req: AuthenticatedRequest, res: Response) => {
  const db = loadDatabase();
  const { items } = req.body;

  if (!Array.isArray(items) || items.length === 0) {
    return res.json({ success: true, added: 0, data: { inserted: 0, updated: 0 }, message: 'رکوردی در این دسته وجود نداشت.' });
  }

  const pMap = new Map<string, any>();
  for (const p of db.personnel || []) {
    const c = String(p.personnelCode || '').trim();
    if (c && !pMap.has(c)) pMap.set(c, p);
  }
  const todayFa = faDateOnlyServer();
  const editorMeta = buildEditorMetaServer(req.authUser);

  let added = 0;
  for (const row of items) {
    const code = String(row.personnelCode || row['کد پرسنلی'] || '').trim();
    if (!code) continue;

    const matchingP = pMap.get(code);
    const archivedVal = String(row['بایگانی'] || row['وضعیت بایگانی'] || '').trim();
    const isArchived = archivedVal === 'بله' || archivedVal === 'بایگانی شده' || row.isArchived === true;

    const newCommitment = {
      id: `cmt-${Date.now()}-${Math.random().toString(36).substring(2, 6)}`,
      personnelId: matchingP ? matchingP.id : '',
      personnelCode: code,
      personnelName: row.personnelName || row['نام پرسنل'] || row['نام و نام خانوادگی'] || (matchingP ? matchingP.fullName : 'پرسنل'),
      commitmentType: row.commitmentType || row['نوع تعهد یا تضمین'] || row['نوع تعهد'] || 'تعهد حسابداری',
      amount: Number(row.amount ?? row['مبلغ تعهد فعلی (ریال)'] ?? row['مبلغ تعهد (ریال)'] ?? row['مبلغ'] ?? 0),
      previouslyTakenAmount: Number(row.previouslyTakenAmount ?? row['مبلغ قبلاً دریافت شده (ریال)'] ?? row['مبلغ قبلا دریافت شده'] ?? 0),
      maxAllowedAmount: Number(row.maxAllowedAmount ?? row['سقف مجاز کل (ریال)'] ?? row['سقف مجاز'] ?? 0),
      startDate: String(row.startDate || row['تاریخ شروع'] || '1403/01/01'),
      endDate: String(row.endDate || row['تاریخ سررسید'] || '1405/01/01'),
      status: row.status || row['وضعیت'] || 'جاری و معتبر',
      isArchived,
      archivedAt: isArchived ? todayFa : undefined,
      archiveCode: isArchived ? `ARC-${Date.now().toString().slice(-5)}` : undefined,
      guarantorName: row.guarantorName || row['نام ضامن'] || '',
      notes: row.notes || row['توضیحات'] || '',
      ...editorMeta,
    };

    db.commitments.push(newCommitment);
    added++;
  }

  if (added > 0) {
    recordAuditLogServer(db, req.authUser, {
      module: 'commitments',
      action: 'import_excel',
      summary: `ورود اکسل ${added} سند تعهد پرسنلی`,
      recordCount: added,
    });
  }

  try {
    await persistDatabase(db);
    return res.json({ success: true, added, data: { inserted: added, updated: 0 }, message: `${added} فقره تعهد پرسنلی با موفقیت از اکسل ثبت گردید.` });
  } catch (err) {
    console.error('Failed to batch import commitments:', err);
    return res.status(500).json({ success: false, message: 'خطا در ثبت گروهی تعهدات در پایگاه داده.' });
  }
});

app.post('/api/commitments/batch-delete', requireAuth, requirePerm('commitments', 'delete'), async (req: AuthenticatedRequest, res: Response) => {
  const db = loadDatabase();
  const { ids } = req.body;
  if (!Array.isArray(ids) || ids.length === 0) {
    return res.status(400).json({ success: false, message: 'موردی برای حذف انتخاب نشده است.' });
  }
  const idSet = new Set(ids.map((id: any) => String(id)));
  const before = (db.commitments || []).length;
  db.commitments = (db.commitments || []).filter((c: any) => !idSet.has(c.id));
  const deletedCount = before - db.commitments.length;
  if (deletedCount > 0) {
    recordAuditLogServer(db, req.authUser, {
      module: 'commitments',
      action: 'batch_delete',
      summary: `حذف گروهی ${deletedCount} سند تعهد پرسنلی`,
      recordCount: deletedCount,
    });
  }
  try {
    await persistDatabase(db);
    return res.json({ success: true, deletedCount, message: `${deletedCount} سند تعهد پرسنلی با موفقیت حذف شد.` });
  } catch (err) {
    console.error('Failed to batch delete commitments:', err);
    return res.status(500).json({ success: false, message: 'خطا در حذف گروهی تعهدات از پایگاه داده.' });
  }
});

app.post('/api/commitments/delete-all', requireAuth, requirePerm('commitments', 'deleteAll'), async (req: AuthenticatedRequest, res: Response) => {
  createSafetySnapshot('pre_delete_all_commitments');
  const db = loadDatabase();
  const deletedCount = (db.commitments || []).length;
  db.commitments = [];
  recordAuditLogServer(db, req.authUser, {
    module: 'commitments',
    action: 'delete_all',
    summary: `پاکسازی کامل جدول تعهدات پرسنلی (${deletedCount} سند)`,
    recordCount: deletedCount,
  });
  try {
    await persistDatabase(db);
    return res.json({ success: true, deletedCount, message: `کل جدول تعهدات پرسنلی (${deletedCount} سند) پاکسازی شد.` });
  } catch (err) {
    console.error('Failed to delete all commitments:', err);
    return res.status(500).json({ success: false, message: 'خطا در پاکسازی جدول تعهدات.' });
  }
});

// 7. Payroll (حقوق و دستمزد - 226 columns + comparison)
function normPayrollKey(key: string): string {
  return String(key || '')
    .replace(/\u200c/g, ' ')
    .replace(/ي/g, 'ی')
    .replace(/ك/g, 'ک')
    .replace(/أ|إ/g, 'ا')
    .replace(/\s+/g, ' ')
    .trim();
}

function getPayrollVal(row: Record<string, any>, ...keys: string[]): any {
  for (const k of keys) {
    if (row[k] !== undefined && row[k] !== null && row[k] !== '') return row[k];
  }
  const map = new Map<string, any>();
  for (const [rk, rv] of Object.entries(row)) {
    if (rv !== undefined && rv !== null && rv !== '') {
      const nk = normPayrollKey(rk);
      if (!map.has(nk)) map.set(nk, rv);
    }
  }
  for (const k of keys) {
    const found = map.get(normPayrollKey(k));
    if (found !== undefined) return found;
  }
  return undefined;
}

function parseNumPayroll(val: any): number {
  if (val === undefined || val === null || val === '') return 0;
  if (typeof val === 'number') return Number.isFinite(val) ? val : 0;
  const eng = String(val)
    .replace(/[۰-۹]/g, (d) => String('۰۱۲۳۴۵۶۷۸۹'.indexOf(d)))
    .replace(/[٠-٩]/g, (d) => String('٠١٢٣٤٥٦٧٨٩'.indexOf(d)))
    .replace(/[,٬،\s]/g, '')
    .replace(/ریال/g, '');
  const n = Number(eng);
  return Number.isFinite(n) ? n : 0;
}

function parseYearMonthServer(rawYm: any, fallbackPeriod: string): string {
  const eng = String(rawYm || '')
    .replace(/[۰-۹]/g, (d) => String('۰۱۲۳۴۵۶۷۸۹'.indexOf(d)))
    .replace(/[٠-٩]/g, (d) => String('٠١٢٣٤٥٦٧٨٩'.indexOf(d)))
    .trim();
  if (!eng) return fallbackPeriod;
  const m1 = eng.match(/^(\d{4})\s*[-/]\s*(\d{1,2})$/);
  if (m1) {
    const mo = m1[2].padStart(2, '0');
    if (Number(mo) >= 1 && Number(mo) <= 12) return `${m1[1]}-${mo}`;
  }
  const m2 = eng.match(/^(\d{4})(\d{2})$/);
  if (m2 && Number(m2[2]) >= 1 && Number(m2[2]) <= 12) {
    return `${m2[1]}-${m2[2]}`;
  }
  return fallbackPeriod;
}

app.get('/api/payroll', requireAuth, (req: AuthenticatedRequest, res: Response) => {
  if (!canReadAllCompanyData(req.authUser, 'payroll', 'view')) {
    return res.json({ success: true, data: [] });
  }
  const db = loadDatabase();
  const { period } = req.query;
  let records = db.payroll || [];
  if (period) {
    records = records.filter((r: any) => r.period === period);
  }
  res.json({ success: true, data: records });
});

app.post('/api/payroll/batch-import', requireAuth, requirePerm('payroll', 'importExcel'), async (req: AuthenticatedRequest, res: Response) => {
  const db = loadDatabase();
  const { period, useRowYearMonth, items } = req.body;

  if (!period || !Array.isArray(items) || items.length === 0) {
    return res.json({ success: true, added: 0, updated: 0, data: { inserted: 0, updated: 0 }, message: 'رکوردی در این دسته وجود نداشت.' });
  }

  const pMap = new Map<string, any>();
  for (const p of db.personnel || []) {
    const c = String(p.personnelCode || '').trim();
    if (c && !pMap.has(c)) pMap.set(c, p);
  }
  const payIdxMap = new Map<string, number>();
  (db.payroll || []).forEach((r: any, i: number) => {
    const key = `${String(r.personnelCode || '').trim()}::${r.period}`;
    if (!payIdxMap.has(key)) payIdxMap.set(key, i);
  });
  const editorMeta = buildEditorMetaServer(req.authUser);

  let added = 0;
  let updated = 0;

  for (const row of items) {
    const code = String(getPayrollVal(row, 'كد پرسنلي', 'کد پرسنلی', 'personnelCode') || '').trim();
    if (!code) continue;

    const rawYm = getPayrollVal(row, 'سال/ماه', 'yearMonthLabel');
    const targetPeriod = useRowYearMonth ? parseYearMonthServer(rawYm, String(period)) : String(period);

    const firstName = String(getPayrollVal(row, 'نام', 'firstName') || '').trim();
    const lastName = String(getPayrollVal(row, 'نام خانوادگي', 'نام خانوادگی', 'lastName') || '').trim();
    const fullNameRaw = String(getPayrollVal(row, 'نام و نام خانوادگي', 'نام و نام خانوادگی', 'fullName') || '').trim();
    const matchingP = pMap.get(code);
    const fullName = fullNameRaw || `${firstName} ${lastName}`.trim() || (matchingP ? matchingP.fullName : 'پرسنل');

    const record = {
      period: targetPeriod,
      yearMonthLabel: String(rawYm || targetPeriod.replace('-', '/')),
      employeeId: String(getPayrollVal(row, 'شناسه كارمند', 'شناسه کارمند', 'employeeId') || ''),
      personnelCode: code,
      firstName,
      lastName,
      fullName,
      nationalId: String(getPayrollVal(row, 'كد ملي', 'کد ملی', 'nationalId') || (matchingP?.nationalId || '')),
      workLocation: String(getPayrollVal(row, 'محل خدمت', 'workLocation') || ''),
      department: String(getPayrollVal(row, 'واحد سازماني', 'واحد سازمانی', 'واحد', 'department') || (matchingP?.department || '')),
      jobTitle: String(getPayrollVal(row, 'شغل', 'jobTitle') || ''),
      position: String(getPayrollVal(row, 'پست', 'پست سازمانی', 'position') || (matchingP?.position || '')),
      jobGroupCode: String(getPayrollVal(row, 'کد گروه شغلي', 'کد گروه شغلی', 'jobGroupCode') || ''),
      jobGroupTitle: String(getPayrollVal(row, 'عنوان گروه شغلي', 'عنوان گروه شغلی', 'jobGroupTitle') || ''),
      employmentType: String(getPayrollVal(row, 'نوع استخدام', 'employmentType') || ''),
      effectiveDays: parseNumPayroll(getPayrollVal(row, 'کارکرد موثر', 'effectiveDays')),
      netPayable: parseNumPayroll(getPayrollVal(row, 'خالص پرداختی', 'netPayable')),
      totalBenefits: parseNumPayroll(getPayrollVal(row, 'جمع مزایا', 'totalBenefits')),
      overtimeAmount: parseNumPayroll(getPayrollVal(row, 'اضافه کاری', 'overtimeAmount')),
      fridayWorkAmount: parseNumPayroll(getPayrollVal(row, 'جمعه کاری', 'fridayWorkAmount')),
      missionAmount: parseNumPayroll(getPayrollVal(row, 'ماموریت ریالی', 'missionAmount')),
      bonusAmount: parseNumPayroll(getPayrollVal(row, 'پاداش', 'پاداشِ', 'bonusAmount')),
      incentiveAmount: parseNumPayroll(getPayrollVal(row, 'تشویقی', 'incentiveAmount')),
      otherBenefits: parseNumPayroll(getPayrollVal(row, 'سایر مزایا', 'otherBenefits')),
      arrearsAmount: parseNumPayroll(getPayrollVal(row, 'مابه التفاوت', 'arrearsAmount')),
      advanceAmount: parseNumPayroll(getPayrollVal(row, 'مساعده', 'advanceAmount')),
      totalDeductions: parseNumPayroll(getPayrollVal(row, 'جمع کسور', 'totalDeductions')),
      taxAmount: parseNumPayroll(getPayrollVal(row, 'مالیات', 'taxAmount')),
      salaryTaxAmount: parseNumPayroll(getPayrollVal(row, 'مالیات حقوق', 'salaryTaxAmount')),
      jobWage: parseNumPayroll(getPayrollVal(row, 'مزد شغل', 'jobWage')),
      totalOrderFactors: parseNumPayroll(getPayrollVal(row, 'جمع عوامل حکمی', 'جمع عوامل حكمي', 'totalOrderFactors')),
      baseSalaryOrder: parseNumPayroll(getPayrollVal(row, 'حقوق پایه(حكم-اصلي)', 'حقوق پایه(حکم-اصلی)', 'baseSalaryOrder')),
      overtimeHours: parseNumPayroll(getPayrollVal(row, 'ساعت اضافه کاری(کارکرد)', 'overtimeHours')),
      fridayWorkHours: parseNumPayroll(getPayrollVal(row, 'ساعت جمعه کاری(کارکرد)', 'fridayWorkHours')),
      costCenterCode: String(getPayrollVal(row, 'مرکز هزینه(كد تفصيل)', 'مرکز هزینه(کد تفصیل)') || ''),
      costCenterTitle: String(getPayrollVal(row, 'مرکز هزینه(عنوان تفصيل)', 'مرکز هزینه(عنوان تفصیل)') || ''),
      projectCode: String(getPayrollVal(row, 'پروژه(كد تفصيل)', 'پروژه(کد تفصیل)') || ''),
      projectTitle: String(getPayrollVal(row, 'پروژه(عنوان تفصيل)', 'پروژه(عنوان تفصیل)') || ''),
      bankName: String(getPayrollVal(row, 'نام بانک') || ''),
      bankAccount: String(getPayrollVal(row, 'شماره حساب') || ''),
      rawFields: row,
      ...editorMeta,
    };

    const payKey = `${code}::${targetPeriod}`;
    const existingIdx = payIdxMap.get(payKey) ?? -1;

    if (existingIdx >= 0) {
      db.payroll[existingIdx] = { ...db.payroll[existingIdx], ...record };
      updated++;
    } else {
      const newIdx = db.payroll.length;
      db.payroll.push({
        id: `pay-${Date.now()}-${Math.random().toString(36).substring(2, 6)}`,
        ...record,
      });
      payIdxMap.set(payKey, newIdx);
      added++;
    }
  }

  if (added + updated > 0) {
    recordAuditLogServer(db, req.authUser, {
      module: 'payroll',
      action: 'import_excel',
      targetLabel: `دوره ${period}`,
      summary: `ورود اکسل لیست حقوق دوره ${period} (${added} جدید، ${updated} به‌روزرسانی)`,
      recordCount: added + updated,
    });
  }

  try {
    await persistDatabase(db);
    return res.json({
      success: true,
      added,
      updated,
      data: { inserted: added, updated },
      message: `فایل حقوق با موفقیت در دیتابیس ذخیره شد (${added} رکورد جدید، ${updated} رکورد به‌روزرسانی گردید).`
    });
  } catch (err) {
    console.error('Failed to batch import payroll:', err);
    return res.status(500).json({ success: false, message: 'خطا در ذخیره‌سازی لیست حقوق در پایگاه داده.' });
  }
});

app.delete('/api/payroll/:id', requireAuth, requirePerm('payroll', 'delete'), async (req: AuthenticatedRequest, res: Response) => {
  const db = loadDatabase();
  const { id } = req.params;
  const target = (db.payroll || []).find((r: any) => r.id === id);
  db.payroll = (db.payroll || []).filter((r: any) => r.id !== id);
  if (target) {
    recordAuditLogServer(db, req.authUser, {
      module: 'payroll',
      action: 'delete',
      targetId: id,
      targetLabel: `${target.fullName || ''} (${target.personnelCode || ''} - ${target.period || ''})`,
      summary: `حذف فیش حقوق «${target.fullName || id}»`,
    });
  }
  try {
    await persistDatabase(db);
    return res.json({ success: true, message: 'رکورد حقوق حذف گردید.' });
  } catch (err) {
    console.error('Failed to delete payroll:', err);
    return res.status(500).json({ success: false, message: 'خطا در حذف رکورد حقوق از پایگاه داده.' });
  }
});

app.delete('/api/payroll/by-period/:period', requireAuth, requirePerm('payroll', 'delete'), async (req: AuthenticatedRequest, res: Response) => {
  const db = loadDatabase();
  const { period } = req.params;
  const before = (db.payroll || []).length;
  db.payroll = (db.payroll || []).filter((r: any) => r.period !== period);
  const deletedCount = before - db.payroll.length;
  if (deletedCount > 0) {
    recordAuditLogServer(db, req.authUser, {
      module: 'payroll',
      action: 'batch_delete',
      targetLabel: `دوره ${period}`,
      summary: `حذف تمامی فیش‌های حقوق دوره ${period} (${deletedCount} فیش)`,
      recordCount: deletedCount,
    });
  }
  try {
    await persistDatabase(db);
    return res.json({ success: true, message: `تمام رکوردهای حقوق دوره ${period} حذف شدند.` });
  } catch (err) {
    console.error('Failed to delete payroll period:', err);
    return res.status(500).json({ success: false, message: 'خطا در حذف رکوردهای دوره حقوق از پایگاه داده.' });
  }
});

app.post('/api/payroll/batch-delete', requireAuth, requirePerm('payroll', 'delete'), async (req: AuthenticatedRequest, res: Response) => {
  const db = loadDatabase();
  const { ids } = req.body;
  if (!Array.isArray(ids) || ids.length === 0) {
    return res.status(400).json({ success: false, message: 'موردی برای حذف انتخاب نشده است.' });
  }
  const idSet = new Set(ids.map((id: any) => String(id)));
  const before = (db.payroll || []).length;
  db.payroll = (db.payroll || []).filter((r: any) => !idSet.has(r.id));
  const deletedCount = before - db.payroll.length;
  if (deletedCount > 0) {
    recordAuditLogServer(db, req.authUser, {
      module: 'payroll',
      action: 'batch_delete',
      summary: `حذف گروهی ${deletedCount} فیش حقوق و دستمزد`,
      recordCount: deletedCount,
    });
  }
  try {
    await persistDatabase(db);
    return res.json({ success: true, deletedCount, message: `${deletedCount} رکورد حقوقی با موفقیت حذف شد.` });
  } catch (err) {
    console.error('Failed to batch delete payroll:', err);
    return res.status(500).json({ success: false, message: 'خطا در حذف گروهی حقوق از پایگاه داده.' });
  }
});

app.post('/api/payroll/delete-all', requireAuth, requirePerm('payroll', 'deleteAll'), async (req: AuthenticatedRequest, res: Response) => {
  createSafetySnapshot('pre_delete_all_payroll');
  const db = loadDatabase();
  const deletedCount = (db.payroll || []).length;
  db.payroll = [];
  recordAuditLogServer(db, req.authUser, {
    module: 'payroll',
    action: 'delete_all',
    summary: `پاکسازی کامل جدول حقوق و دستمزد (${deletedCount} فیش)`,
    recordCount: deletedCount,
  });
  try {
    await persistDatabase(db);
    return res.json({ success: true, deletedCount, message: `کل جدول حقوق و دستمزد (${deletedCount} فیش) با موفقیت پاکسازی شد.` });
  } catch (err) {
    console.error('Failed to delete all payroll:', err);
    return res.status(500).json({ success: false, message: 'خطا در پاکسازی جدول حقوق و دستمزد.' });
  }
});

// 7B. Mining Volumes, Fleet Machinery Workshop Status & Per-Unit Operational Reports
app.get('/api/mining-volumes', requireAuth, (req: AuthenticatedRequest, res: Response) => {
  if (!hasMiningOrUnitPerm(req.authUser, 'view')) {
    return res.json({ success: true, data: [] });
  }
  const db = loadDatabase();
  const { period } = req.query;
  let records = db.miningVolumes || [];
  if (period) records = records.filter((v: any) => v.period === period);
  if (!isCeoExecutiveUser(req.authUser)) {
    records = records.filter((v: any) => isDispatchingOrUnitAllowed(req.authUser, v.unitName));
  }
  res.json({ success: true, data: records });
});

app.post('/api/mining-volumes', requireAuth, async (req: AuthenticatedRequest, res: Response) => {
  const db = loadDatabase();
  const body = req.body || {};
  const action = body.id ? 'edit' : 'create';
  const hasCeoPerm = checkPermission(req.authUser, 'ceoDashboard', action);
  const hasUnitPerm = checkPermission(req.authUser, 'unitOperations', action) && isDispatchingOrUnitAllowed(req.authUser, body.unitName);
  if (!hasCeoPerm && !hasUnitPerm) {
    return res.status(403).json({ success: false, message: 'عدم دسترسی ثبت یا ویرایش آمار حجم معدن.' });
  }
  if (!body.period || !body.unitName) {
    return res.status(400).json({ success: false, message: 'دوره و نام واحد عملیاتی الزامی است.' });
  }
  if (!Array.isArray(db.miningVolumes)) db.miningVolumes = [];
  const volumeValue = Number(body.volumeValue || 0);
  const targetVolume = Number(body.targetVolume || 0);
  const idx = body.id ? db.miningVolumes.findIndex((v: any) => v.id === body.id) : -1;
  const prev = idx >= 0 ? db.miningVolumes[idx] : null;
  const rec = {
    id: idx >= 0 ? db.miningVolumes[idx].id : `mv-${Date.now()}-${Math.random().toString(36).substring(2, 6)}`,
    period: String(body.period).trim(),
    unitName: String(body.unitName).trim(),
    activityType: String(body.activityType || 'عملیات معدنی').trim(),
    metricTitle: String(body.metricTitle || body.activityType || body.unitName).trim(),
    volumeValue: Number.isFinite(volumeValue) ? volumeValue : 0,
    targetVolume: Number.isFinite(targetVolume) ? targetVolume : 0,
    unitLabel: String(body.unitLabel || 'تن').trim(),
    status: String(body.status || (targetVolume > 0 && volumeValue >= targetVolume ? 'فراتر از برنامه' : 'در حال اجرا')).trim(),
    notes: String(body.notes || '').trim(),
    ...buildEditorMetaServer(req.authUser),
  };
  if (idx >= 0) db.miningVolumes[idx] = rec; else db.miningVolumes.push(rec);
  recordAuditLogServer(db, req.authUser, {
    module: 'miningVolumes',
    action: idx >= 0 ? 'update' : 'create',
    targetId: rec.id,
    targetLabel: `${rec.unitName} - ${rec.metricTitle} (${rec.period})`,
    summary: `${idx >= 0 ? 'ویرایش' : 'ثبت'} آمار حجم عملیات «${rec.metricTitle}» واحد ${rec.unitName}`,
    changes: prev ? computeAuditDiffServer(prev, rec, 'miningVolumes') : undefined,
  });
  await persistDatabase(db);
  return res.json({ success: true, data: rec, message: 'آمار حجم عملیات ماهانه با موفقیت ذخیره شد.' });
});

app.post('/api/mining-volumes/batch-import', requireAuth, async (req: AuthenticatedRequest, res: Response) => {
  const canCeo = checkPermission(req.authUser, 'ceoDashboard', 'importExcel') || checkPermission(req.authUser, 'ceoDashboard', 'create');
  const canUnit = checkPermission(req.authUser, 'unitOperations', 'importExcel') || checkPermission(req.authUser, 'unitOperations', 'create');
  if (!canCeo && !canUnit) {
    return res.status(403).json({ success: false, message: 'عدم دسترسی ورود اکسل آمار حجم عملیات.' });
  }
  const db = loadDatabase();
  if (!Array.isArray(db.miningVolumes)) db.miningVolumes = [];
  const { items } = req.body;
  const mvIdxMap = new Map<string, number>();
  db.miningVolumes.forEach((v: any, i: number) => {
    const key = `${v.period}::${normPayrollKey(v.unitName)}::${normPayrollKey(v.metricTitle)}`;
    if (!mvIdxMap.has(key)) mvIdxMap.set(key, i);
  });
  const editorMeta = buildEditorMetaServer(req.authUser);
  let added = 0; let updated = 0;
  for (const row of items || []) {
    const unitName = String(getPayrollVal(row, 'unitName', 'واحد عملیاتی معدن', 'واحد معدن', 'واحد') || '').trim();
    const rawPeriod = getPayrollVal(row, 'period', 'دوره (سال-ماه)', 'دوره', 'سال-ماه', 'سال/ماه');
    const period = parseYearMonthServer(rawPeriod, '1403-08');
    if (!unitName) continue;
    if (!canCeo && !isDispatchingOrUnitAllowed(req.authUser, unitName)) continue;
    const activityType = String(getPayrollVal(row, 'activityType', 'نوع عملیات / فعالیت', 'نوع عملیات', 'عملیات') || 'عملیات معدنی').trim();
    const metricTitle = String(getPayrollVal(row, 'metricTitle', 'عنوان شاخص حجم', 'عنوان شاخص', 'شرح عملیات') || activityType).trim();
    const volumeValue = parseNumPayroll(getPayrollVal(row, 'volumeValue', 'حجم محقق‌شده ماه', 'حجم محقق شده', 'حجم', 'مقدار'));
    const targetVolume = parseNumPayroll(getPayrollVal(row, 'targetVolume', 'برنامه / هدف ماه', 'برنامه ماه', 'هدف ماه', 'هدف'));
    const unitLabel = String(getPayrollVal(row, 'unitLabel', 'واحد اندازه‌گیری', 'واحد اندازه گیری', 'یکا') || 'تن').trim();
    const status = String(getPayrollVal(row, 'status', 'وضعیت تحقق', 'وضعیت') || (targetVolume > 0 && volumeValue >= targetVolume ? 'فراتر از برنامه' : 'در حال اجرا')).trim();
    const notes = String(getPayrollVal(row, 'notes', 'توضیحات', 'یادداشت') || '').trim();
    const mvKey = `${period}::${normPayrollKey(unitName)}::${normPayrollKey(metricTitle)}`;
    const idx = mvIdxMap.get(mvKey) ?? -1;
    const rec = {
      id: idx >= 0 ? db.miningVolumes[idx].id : `mv-${Date.now()}-${Math.random().toString(36).substring(2, 6)}`,
      period, unitName, activityType, metricTitle, volumeValue, targetVolume, unitLabel, status, notes,
      ...editorMeta,
    };
    if (idx >= 0) { db.miningVolumes[idx] = rec; updated++; }
    else { const newIdx = db.miningVolumes.length; db.miningVolumes.push(rec); mvIdxMap.set(mvKey, newIdx); added++; }
  }
  if (added + updated > 0) {
    recordAuditLogServer(db, req.authUser, {
      module: 'miningVolumes',
      action: 'import_excel',
      summary: `ورود اکسل آمار حجم عملیات (${added} جدید، ${updated} به‌روزرسانی)`,
      recordCount: added + updated,
    });
  }
  await persistDatabase(db);
  return res.json({ success: true, added, updated, data: { inserted: added, updated }, message: `آمار حجم عملیات وارد شد (${added} جدید، ${updated} به‌روزرسانی).` });
});

app.delete('/api/mining-volumes/:id', requireAuth, async (req: AuthenticatedRequest, res: Response) => {
  if (!hasMiningOrUnitPerm(req.authUser, 'delete')) {
    return res.status(403).json({ success: false, message: 'شما مجوز حذف آمار حجم عملیات را ندارید.' });
  }
  const db = loadDatabase();
  const target = (db.miningVolumes || []).find((v: any) => v.id === req.params.id);
  if (target && !checkPermission(req.authUser, 'ceoDashboard', 'delete') && !isDispatchingOrUnitAllowed(req.authUser, target.unitName)) {
    return res.status(403).json({ success: false, message: 'دسترسی حذف برای این واحد محدود شده است.' });
  }
  db.miningVolumes = (db.miningVolumes || []).filter((v: any) => v.id !== req.params.id);
  if (target) {
    recordAuditLogServer(db, req.authUser, {
      module: 'miningVolumes',
      action: 'delete',
      targetId: req.params.id,
      targetLabel: `${target.unitName || ''} - ${target.metricTitle || ''}`,
      summary: `حذف آمار حجم «${target.metricTitle || req.params.id}»`,
    });
  }
  await persistDatabase(db);
  return res.json({ success: true, message: 'ردیف آمار حجم حذف شد.' });
});

app.post('/api/mining-volumes/batch-delete', requireAuth, async (req: AuthenticatedRequest, res: Response) => {
  if (!hasMiningOrUnitPerm(req.authUser, 'delete')) {
    return res.status(403).json({ success: false, message: 'شما مجوز حذف گروهی آمار حجم را ندارید.' });
  }
  const db = loadDatabase();
  const idSet = new Set((req.body?.ids || []).map(String));
  const canAll = isSuperAdminUser(req.authUser) || checkPermission(req.authUser, 'ceoDashboard', 'delete');
  const before = (db.miningVolumes || []).length;
  db.miningVolumes = (db.miningVolumes || []).filter((v: any) => {
    if (!idSet.has(v.id)) return true;
    return !canAll && !isDispatchingOrUnitAllowed(req.authUser, v.unitName);
  });
  const deletedCount = before - db.miningVolumes.length;
  if (deletedCount > 0) {
    recordAuditLogServer(db, req.authUser, {
      module: 'miningVolumes',
      action: 'batch_delete',
      summary: `حذف گروهی ${deletedCount} ردیف آمار حجم عملیات`,
      recordCount: deletedCount,
    });
  }
  await persistDatabase(db);
  return res.json({ success: true, deletedCount, message: `${deletedCount} ردیف آمار حجم حذف شد.` });
});

app.post('/api/mining-volumes/delete-all', requireAuth, async (req: AuthenticatedRequest, res: Response) => {
  if (!hasMiningOrUnitPerm(req.authUser, 'deleteAll')) {
    return res.status(403).json({ success: false, message: 'شما مجوز پاکسازی کامل آمار حجم عملیات را ندارید.' });
  }
  createSafetySnapshot('pre_delete_all_mining_volumes');
  const db = loadDatabase();
  const canAll = isSuperAdminUser(req.authUser) || checkPermission(req.authUser, 'ceoDashboard', 'deleteAll');
  const before = (db.miningVolumes || []).length;
  db.miningVolumes = canAll
    ? []
    : (db.miningVolumes || []).filter((v: any) => !isDispatchingOrUnitAllowed(req.authUser, v.unitName));
  const deletedCount = before - db.miningVolumes.length;
  recordAuditLogServer(db, req.authUser, {
    module: 'miningVolumes',
    action: 'delete_all',
    summary: `پاکسازی جدول آمار حجم عملیات (${deletedCount} ردیف)`,
    recordCount: deletedCount,
  });
  await persistDatabase(db);
  return res.json({ success: true, deletedCount, message: `جدول آمار حجم عملیات (${deletedCount} ردیف) پاکسازی شد.` });
});

app.get('/api/mining-machinery', requireAuth, (req: AuthenticatedRequest, res: Response) => {
  if (!hasMiningOrUnitPerm(req.authUser, 'view')) {
    return res.json({ success: true, data: [] });
  }
  const db = loadDatabase();
  let records = db.miningMachinery || [];
  if (!isCeoExecutiveUser(req.authUser)) {
    records = records.filter((m: any) => isWorkshopOrUnitAllowed(req.authUser, m.unitName));
  }
  res.json({ success: true, data: records });
});

app.post('/api/mining-machinery', requireAuth, async (req: AuthenticatedRequest, res: Response) => {
  const db = loadDatabase();
  const body = req.body || {};
  const action = body.id ? 'edit' : 'create';
  const hasCeoPerm = checkPermission(req.authUser, 'ceoDashboard', action);
  const hasUnitPerm = checkPermission(req.authUser, 'unitOperations', action) && isWorkshopOrUnitAllowed(req.authUser, body.unitName);
  if (!hasCeoPerm && !hasUnitPerm) {
    return res.status(403).json({ success: false, message: 'عدم دسترسی ثبت یا ویرایش وضعیت ماشین‌آلات.' });
  }
  if (!body.machineCode || !body.machineName) {
    return res.status(400).json({ success: false, message: 'کد دستگاه و نام تجهیز الزامی است.' });
  }
  if (!Array.isArray(db.miningMachinery)) db.miningMachinery = [];
  const idx = body.id
    ? db.miningMachinery.findIndex((m: any) => m.id === body.id)
    : db.miningMachinery.findIndex((m: any) => String(m.machineCode).trim() === String(body.machineCode).trim());
  const prev = idx >= 0 ? db.miningMachinery[idx] : null;
  const rawStatus = String(body.status || 'آماده به کار').trim();
  const status = rawStatus.includes('خراب') || rawStatus.includes('تعمیرگاه')
    ? 'خراب / در تعمیرگاه'
    : rawStatus.includes('قطعه')
    ? 'در انتظار قطعه'
    : rawStatus.includes('سرویس')
    ? 'سرویس دوره‌ای'
    : 'آماده به کار';
  const rec = {
    id: idx >= 0 ? db.miningMachinery[idx].id : `mm-${Date.now()}-${Math.random().toString(36).substring(2, 6)}`,
    machineCode: String(body.machineCode).trim(),
    machineName: String(body.machineName).trim(),
    machineType: String(body.machineType || 'تجهیز معدنی').trim(),
    unitName: String(body.unitName || 'استخراج و معدن‌کاری').trim(),
    status,
    issueDescription: String(body.issueDescription || '').trim(),
    stoppedSince: String(body.stoppedSince || '').trim(),
    estimatedReadyDate: String(body.estimatedReadyDate || '').trim(),
    operatorName: String(body.operatorName || '').trim(),
    notes: String(body.notes || '').trim(),
    ...buildEditorMetaServer(req.authUser),
  };
  if (idx >= 0) db.miningMachinery[idx] = rec; else db.miningMachinery.push(rec);
  recordAuditLogServer(db, req.authUser, {
    module: 'miningMachinery',
    action: idx >= 0 ? 'update' : 'create',
    targetId: rec.id,
    targetLabel: `${rec.machineName} (${rec.machineCode})`,
    summary: `${idx >= 0 ? 'ویرایش' : 'ثبت'} وضعیت تجهیز «${rec.machineName}»`,
    changes: prev ? computeAuditDiffServer(prev, rec, 'miningMachinery') : undefined,
  });
  await persistDatabase(db);
  return res.json({ success: true, data: rec, message: 'وضعیت دستگاه و تعمیرگاه ذخیره شد.' });
});

app.post('/api/mining-machinery/batch-import', requireAuth, async (req: AuthenticatedRequest, res: Response) => {
  const canCeo = checkPermission(req.authUser, 'ceoDashboard', 'importExcel') || checkPermission(req.authUser, 'ceoDashboard', 'create');
  const canUnit = checkPermission(req.authUser, 'unitOperations', 'importExcel') || checkPermission(req.authUser, 'unitOperations', 'create');
  if (!canCeo && !canUnit) {
    return res.status(403).json({ success: false, message: 'عدم دسترسی ورود اکسل ماشین‌آلات.' });
  }
  const db = loadDatabase();
  if (!Array.isArray(db.miningMachinery)) db.miningMachinery = [];
  const { items } = req.body;
  const mmIdxMap = new Map<string, number>();
  db.miningMachinery.forEach((m: any, i: number) => {
    const k = String(m.machineCode || '').trim();
    if (k && !mmIdxMap.has(k)) mmIdxMap.set(k, i);
  });
  const editorMeta = buildEditorMetaServer(req.authUser);
  let added = 0; let updated = 0;
  for (const row of items || []) {
    const machineCode = String(getPayrollVal(row, 'machineCode', 'کد دستگاه / پلاک', 'کد دستگاه', 'کد تجهیز', 'پلاک تجهیز') || '').trim();
    const machineName = String(getPayrollVal(row, 'machineName', 'نام و مدل دستگاه', 'نام دستگاه', 'مدل دستگاه') || '').trim();
    if (!machineCode || !machineName) continue;
    const unitName = String(getPayrollVal(row, 'unitName', 'واحد مستقر / بهره‌بردار', 'واحد مستقر', 'واحد') || 'استخراج و معدن‌کاری').trim();
    if (!canCeo && !isWorkshopOrUnitAllowed(req.authUser, unitName)) continue;
    const rawStatus = String(getPayrollVal(row, 'status', 'وضعیت دستگاه', 'وضعیت') || 'آماده به کار').trim();
    const status = rawStatus.includes('خراب') || rawStatus.includes('تعمیرگاه')
      ? 'خراب / در تعمیرگاه'
      : rawStatus.includes('قطعه')
      ? 'در انتظار قطعه'
      : rawStatus.includes('سرویس')
      ? 'سرویس دوره‌ای'
      : 'آماده به کار';
    const idx = mmIdxMap.get(machineCode) ?? -1;
    const rec = {
      id: idx >= 0 ? db.miningMachinery[idx].id : `mm-${Date.now()}-${Math.random().toString(36).substring(2, 6)}`,
      machineCode, machineName,
      machineType: String(getPayrollVal(row, 'machineType', 'نوع ماشین‌آلات', 'نوع دستگاه') || 'تجهیز معدنی').trim(),
      unitName,
      status,
      issueDescription: String(getPayrollVal(row, 'issueDescription', 'شرح خرابی / وضعیت تعمیر', 'شرح خرابی') || '').trim(),
      stoppedSince: String(getPayrollVal(row, 'stoppedSince', 'تاریخ توقف / ورود به تعمیرگاه', 'تاریخ توقف') || '').trim(),
      estimatedReadyDate: String(getPayrollVal(row, 'estimatedReadyDate', 'تاریخ تخمینی آماده‌به‌کار', 'تاریخ آماده به کار') || '').trim(),
      operatorName: String(getPayrollVal(row, 'operatorName', 'اپراتور / مسئول تعمیر', 'اپراتور') || '').trim(),
      notes: String(getPayrollVal(row, 'notes', 'یادداشت', 'توضیحات') || '').trim(),
      ...editorMeta,
    };
    if (idx >= 0) { db.miningMachinery[idx] = rec; updated++; }
    else { const newIdx = db.miningMachinery.length; db.miningMachinery.push(rec); mmIdxMap.set(machineCode, newIdx); added++; }
  }
  if (added + updated > 0) {
    recordAuditLogServer(db, req.authUser, {
      module: 'miningMachinery',
      action: 'import_excel',
      summary: `ورود اکسل لیست ماشین‌آلات (${added} جدید، ${updated} به‌روزرسانی)`,
      recordCount: added + updated,
    });
  }
  await persistDatabase(db);
  return res.json({ success: true, added, updated, data: { inserted: added, updated }, message: `لیست ماشین‌آلات و تعمیرگاه وارد شد (${added} جدید، ${updated} به‌روزرسانی).` });
});

app.delete('/api/mining-machinery/:id', requireAuth, async (req: AuthenticatedRequest, res: Response) => {
  if (!hasMiningOrUnitPerm(req.authUser, 'delete')) {
    return res.status(403).json({ success: false, message: 'شما مجوز حذف ماشین‌آلات را ندارید.' });
  }
  const db = loadDatabase();
  const target = (db.miningMachinery || []).find((m: any) => m.id === req.params.id);
  if (target && !checkPermission(req.authUser, 'ceoDashboard', 'delete') && !isWorkshopOrUnitAllowed(req.authUser, target.unitName)) {
    return res.status(403).json({ success: false, message: 'دسترسی حذف برای این واحد محدود شده است.' });
  }
  db.miningMachinery = (db.miningMachinery || []).filter((m: any) => m.id !== req.params.id);
  if (target) {
    recordAuditLogServer(db, req.authUser, {
      module: 'miningMachinery',
      action: 'delete',
      targetId: req.params.id,
      targetLabel: `${target.machineName || ''} (${target.machineCode || ''})`,
      summary: `حذف تجهیز «${target.machineName || req.params.id}»`,
    });
  }
  await persistDatabase(db);
  return res.json({ success: true, message: 'دستگاه از فهرست حذف شد.' });
});

app.post('/api/mining-machinery/batch-delete', requireAuth, async (req: AuthenticatedRequest, res: Response) => {
  if (!hasMiningOrUnitPerm(req.authUser, 'delete')) {
    return res.status(403).json({ success: false, message: 'شما مجوز حذف گروهی ماشین‌آلات را ندارید.' });
  }
  const db = loadDatabase();
  const idSet = new Set((req.body?.ids || []).map(String));
  const canAll = isSuperAdminUser(req.authUser) || checkPermission(req.authUser, 'ceoDashboard', 'delete');
  const before = (db.miningMachinery || []).length;
  db.miningMachinery = (db.miningMachinery || []).filter((m: any) => {
    if (!idSet.has(m.id)) return true;
    return !canAll && !isWorkshopOrUnitAllowed(req.authUser, m.unitName);
  });
  const deletedCount = before - db.miningMachinery.length;
  if (deletedCount > 0) {
    recordAuditLogServer(db, req.authUser, {
      module: 'miningMachinery',
      action: 'batch_delete',
      summary: `حذف گروهی ${deletedCount} تجهیز از لیست ماشین‌آلات`,
      recordCount: deletedCount,
    });
  }
  await persistDatabase(db);
  return res.json({ success: true, deletedCount, message: `${deletedCount} دستگاه حذف شد.` });
});

app.post('/api/mining-machinery/delete-all', requireAuth, async (req: AuthenticatedRequest, res: Response) => {
  if (!hasMiningOrUnitPerm(req.authUser, 'deleteAll')) {
    return res.status(403).json({ success: false, message: 'شما مجوز پاکسازی لیست ماشین‌آلات را ندارید.' });
  }
  createSafetySnapshot('pre_delete_all_mining_machinery');
  const db = loadDatabase();
  const canAll = isSuperAdminUser(req.authUser) || checkPermission(req.authUser, 'ceoDashboard', 'deleteAll');
  const before = (db.miningMachinery || []).length;
  db.miningMachinery = canAll
    ? []
    : (db.miningMachinery || []).filter((m: any) => !isWorkshopOrUnitAllowed(req.authUser, m.unitName));
  const deletedCount = before - db.miningMachinery.length;
  recordAuditLogServer(db, req.authUser, {
    module: 'miningMachinery',
    action: 'delete_all',
    summary: `پاکسازی لیست ماشین‌آلات و تعمیرگاه (${deletedCount} دستگاه)`,
    recordCount: deletedCount,
  });
  await persistDatabase(db);
  return res.json({ success: true, deletedCount, message: `لیست ماشین‌آلات و تعمیرگاه (${deletedCount} دستگاه) پاکسازی شد.` });
});

// 7C. Per-Unit Operational Reports & Excel Uploads (گزارش‌های عملیاتی واحدهای معدن)
app.get('/api/unit-reports', requireAuth, (req: AuthenticatedRequest, res: Response) => {
  if (!hasMiningOrUnitPerm(req.authUser, 'view')) {
    return res.json({ success: true, data: [] });
  }
  const db = loadDatabase();
  const { period, unitName } = req.query;
  let records = db.unitReports || [];
  if (period) records = records.filter((r: any) => r.period === period);
  if (unitName) records = records.filter((r: any) => normPayrollKey(String(r.unitName || '')) === normPayrollKey(String(unitName)));
  if (!isCeoExecutiveUser(req.authUser)) {
    records = records.filter((r: any) => isUnitAllowedForUser(req.authUser, r.unitName));
  }
  res.json({ success: true, data: records });
});

app.post('/api/unit-reports', requireAuth, async (req: AuthenticatedRequest, res: Response) => {
  const db = loadDatabase();
  const body = req.body || {};
  const action = body.id ? 'edit' : 'create';
  const hasCeoPerm = checkPermission(req.authUser, 'ceoDashboard', action);
  const hasUnitPerm = checkPermission(req.authUser, 'unitOperations', action) && isUnitAllowedForUser(req.authUser, body.unitName);
  if (!hasCeoPerm && !hasUnitPerm) {
    return res.status(403).json({ success: false, message: 'عدم دسترسی ثبت یا ویرایش گزارش عملیاتی واحد.' });
  }
  if (!body.period || !body.unitName || !body.metricName) {
    return res.status(400).json({ success: false, message: 'دوره، نام واحد و عنوان شاخص / فعالیت الزامی است.' });
  }
  if (!Array.isArray(db.unitReports)) db.unitReports = [];
  const actualValue = Number(body.actualValue || 0);
  const previousValue = Number(body.previousValue || 0);
  const targetValue = Number(body.targetValue || 0);
  const idx = body.id ? db.unitReports.findIndex((r: any) => r.id === body.id) : -1;
  const prev = idx >= 0 ? db.unitReports[idx] : null;
  const sanitizedRaw: Record<string, string | number> = {};
  if (body.rawFields && typeof body.rawFields === 'object') {
    for (const [k, v] of Object.entries(body.rawFields).slice(0, 100)) {
      if (v !== undefined && v !== null && String(v).trim() !== '') {
        sanitizedRaw[String(k).slice(0, 120)] = typeof v === 'number' ? (Number.isFinite(v) ? v : 0) : String(v).slice(0, 300);
      }
    }
  }
  const rec = {
    id: idx >= 0 ? db.unitReports[idx].id : `ur-${Date.now()}-${Math.random().toString(36).substring(2, 6)}`,
    period: String(body.period).trim(),
    unitName: String(body.unitName).trim(),
    reportCategory: String(body.reportCategory || 'گزارش عملیاتی واحد').trim(),
    metricName: String(body.metricName).trim(),
    actualValue: Number.isFinite(actualValue) ? actualValue : 0,
    previousValue: Number.isFinite(previousValue) ? previousValue : 0,
    targetValue: Number.isFinite(targetValue) ? targetValue : 0,
    unitLabel: String(body.unitLabel || 'عدد').trim(),
    status: String(body.status || 'تایید شده').trim(),
    submittedBy: String(body.submittedBy || req.authUser?.fullName || '').trim(),
    notes: String(body.notes || '').trim(),
    rawFields: sanitizedRaw,
    ...buildEditorMetaServer(req.authUser),
  };
  if (idx >= 0) db.unitReports[idx] = rec; else db.unitReports.push(rec);
  recordAuditLogServer(db, req.authUser, {
    module: 'unitReports',
    action: idx >= 0 ? 'update' : 'create',
    targetId: rec.id,
    targetLabel: `${rec.unitName} - ${rec.metricName} (${rec.period})`,
    summary: `${idx >= 0 ? 'ویرایش' : 'ثبت'} گزارش عملیاتی «${rec.metricName}» واحد ${rec.unitName}`,
    changes: prev ? computeAuditDiffServer(prev, rec, 'unitReports') : undefined,
  });
  await persistDatabase(db);
  return res.json({ success: true, data: rec, message: 'گزارش عملیاتی واحد با موفقیت ذخیره شد.' });
});

app.post('/api/unit-reports/batch-import', requireAuth, async (req: AuthenticatedRequest, res: Response) => {
  const canCeo = checkPermission(req.authUser, 'ceoDashboard', 'importExcel') || checkPermission(req.authUser, 'ceoDashboard', 'create');
  const canUnit = checkPermission(req.authUser, 'unitOperations', 'importExcel') || checkPermission(req.authUser, 'unitOperations', 'create');
  if (!canCeo && !canUnit) {
    return res.status(403).json({ success: false, message: 'عدم دسترسی ورود اکسل گزارش واحدها.' });
  }
  const db = loadDatabase();
  if (!Array.isArray(db.unitReports)) db.unitReports = [];
  const { items, unitName: defaultUnitName, period: defaultPeriod, reportCategory: defaultCategory } = req.body || {};
  const urIdxMap = new Map<string, number>();
  db.unitReports.forEach((r: any, i: number) => {
    const key = `${r.period}::${normPayrollKey(r.unitName)}::${normPayrollKey(r.metricName)}`;
    if (!urIdxMap.has(key)) urIdxMap.set(key, i);
  });
  const editorMeta = buildEditorMetaServer(req.authUser);
  let added = 0; let updated = 0;
  for (const row of items || []) {
    if (!row || typeof row !== 'object') continue;
    const unitName = String(getPayrollVal(row, 'unitName', 'واحد عملیاتی معدن', 'نام واحد', 'واحد', 'بخش') || defaultUnitName || '').trim();
    const rawPeriod = getPayrollVal(row, 'period', 'دوره (سال-ماه)', 'دوره', 'سال-ماه', 'سال/ماه');
    const period = parseYearMonthServer(rawPeriod || defaultPeriod || '1403-08', '1403-08');
    const metricName = String(getPayrollVal(row, 'metricName', 'عنوان شاخص / فعالیت', 'شرح شاخص', 'فعالیت', 'عنوان', 'موضوع') || '').trim();
    if (!unitName || !metricName) continue;
    if (!canCeo && !isUnitAllowedForUser(req.authUser, unitName)) continue;

    const reportCategory = String(getPayrollVal(row, 'reportCategory', 'دسته‌بندی گزارش', 'نوع گزارش', 'گروه فعالیت') || defaultCategory || 'گزارش عملیاتی واحد').trim();
    const actualValue = parseNumPayroll(getPayrollVal(row, 'actualValue', 'مقدار محقق‌شده', 'عملکرد ماه جاری', 'عملکرد', 'مقدار', 'مقدار فعلی'));
    const previousValue = parseNumPayroll(getPayrollVal(row, 'previousValue', 'مقدار ماه قبل', 'عملکرد ماه قبل', 'دوره قبل'));
    const targetValue = parseNumPayroll(getPayrollVal(row, 'targetValue', 'هدف / برنامه', 'برنامه ماه', 'هدف'));
    const unitLabel = String(getPayrollVal(row, 'unitLabel', 'واحد اندازه‌گیری', 'واحد اندازه گیری', 'یکا') || 'عدد').trim();
    const status = String(getPayrollVal(row, 'status', 'وضعیت گزارش', 'وضعیت') || 'تایید شده').trim();
    const submittedBy = String(getPayrollVal(row, 'submittedBy', 'ثبت‌کننده / مسئول واحد', 'مسئول واحد', 'ثبت‌کننده') || req.authUser?.fullName || '').trim();
    const notes = String(getPayrollVal(row, 'notes', 'توضیحات / تحلیل واحد', 'توضیحات', 'یادداشت') || '').trim();

    const rawFields: Record<string, string | number> = {};
    const incomingRaw = (row.rawFields && typeof row.rawFields === 'object') ? row.rawFields : row;
    let rawCount = 0;
    for (const [k, v] of Object.entries(incomingRaw)) {
      if (rawCount >= 100) break;
      if (k.startsWith('ستون_')) continue;
      if (v !== undefined && v !== null && String(v).trim() !== '') {
        rawFields[String(k).slice(0, 120)] = typeof v === 'number' ? (Number.isFinite(v) ? v : 0) : String(v).slice(0, 300);
        rawCount++;
      }
    }

    const urKey = `${period}::${normPayrollKey(unitName)}::${normPayrollKey(metricName)}`;
    const idx = urIdxMap.get(urKey) ?? -1;
    const rec = {
      id: idx >= 0 ? db.unitReports[idx].id : `ur-${Date.now()}-${Math.random().toString(36).substring(2, 6)}`,
      period, unitName, reportCategory, metricName, actualValue, previousValue, targetValue, unitLabel, status, submittedBy, notes, rawFields,
      ...editorMeta,
    };
    if (idx >= 0) { db.unitReports[idx] = rec; updated++; }
    else { const newIdx = db.unitReports.length; db.unitReports.push(rec); urIdxMap.set(urKey, newIdx); added++; }
  }
  if (added + updated > 0) {
    recordAuditLogServer(db, req.authUser, {
      module: 'unitReports',
      action: 'import_excel',
      summary: `ورود اکسل گزارش واحدها (${added} جدید، ${updated} به‌روزرسانی)`,
      recordCount: added + updated,
    });
  }
  await persistDatabase(db);
  return res.json({ success: true, added, updated, data: { inserted: added, updated }, message: `گزارش اکسل واحدها با موفقیت ثبت شد (${added} جدید، ${updated} به‌روزرسانی).` });
});

app.delete('/api/unit-reports/:id', requireAuth, async (req: AuthenticatedRequest, res: Response) => {
  if (!hasMiningOrUnitPerm(req.authUser, 'delete')) {
    return res.status(403).json({ success: false, message: 'شما مجوز حذف گزارش واحد را ندارید.' });
  }
  const db = loadDatabase();
  const target = (db.unitReports || []).find((r: any) => r.id === req.params.id);
  if (target && !checkPermission(req.authUser, 'ceoDashboard', 'delete') && !isUnitAllowedForUser(req.authUser, target.unitName)) {
    return res.status(403).json({ success: false, message: 'دسترسی حذف برای این واحد محدود شده است.' });
  }
  db.unitReports = (db.unitReports || []).filter((r: any) => r.id !== req.params.id);
  if (target) {
    recordAuditLogServer(db, req.authUser, {
      module: 'unitReports',
      action: 'delete',
      targetId: req.params.id,
      targetLabel: `${target.unitName || ''} - ${target.metricName || ''}`,
      summary: `حذف گزارش واحد «${target.metricName || req.params.id}»`,
    });
  }
  await persistDatabase(db);
  return res.json({ success: true, message: 'ردیف گزارش عملیاتی واحد حذف شد.' });
});

app.post('/api/unit-reports/batch-delete', requireAuth, async (req: AuthenticatedRequest, res: Response) => {
  if (!hasMiningOrUnitPerm(req.authUser, 'delete')) {
    return res.status(403).json({ success: false, message: 'شما مجوز حذف گروهی گزارش واحدها را ندارید.' });
  }
  const db = loadDatabase();
  const idSet = new Set((req.body?.ids || []).map(String));
  const canAll = isSuperAdminUser(req.authUser) || checkPermission(req.authUser, 'ceoDashboard', 'delete');
  const before = (db.unitReports || []).length;
  db.unitReports = (db.unitReports || []).filter((r: any) => {
    if (!idSet.has(r.id)) return true;
    return !canAll && !isUnitAllowedForUser(req.authUser, r.unitName);
  });
  const deletedCount = before - db.unitReports.length;
  if (deletedCount > 0) {
    recordAuditLogServer(db, req.authUser, {
      module: 'unitReports',
      action: 'batch_delete',
      summary: `حذف گروهی ${deletedCount} ردیف گزارش واحد`,
      recordCount: deletedCount,
    });
  }
  await persistDatabase(db);
  return res.json({ success: true, deletedCount, message: `${deletedCount} ردیف گزارش واحد حذف شد.` });
});

app.post('/api/unit-reports/delete-all', requireAuth, async (req: AuthenticatedRequest, res: Response) => {
  if (!hasMiningOrUnitPerm(req.authUser, 'deleteAll')) {
    return res.status(403).json({ success: false, message: 'شما مجوز پاکسازی کامل گزارش واحدها را ندارید.' });
  }
  createSafetySnapshot('pre_delete_all_unit_reports');
  const db = loadDatabase();
  const canAll = isSuperAdminUser(req.authUser) || checkPermission(req.authUser, 'ceoDashboard', 'deleteAll');
  const before = (db.unitReports || []).length;
  db.unitReports = canAll
    ? []
    : (db.unitReports || []).filter((r: any) => !isUnitAllowedForUser(req.authUser, r.unitName));
  const deletedCount = before - db.unitReports.length;
  recordAuditLogServer(db, req.authUser, {
    module: 'unitReports',
    action: 'delete_all',
    summary: `پاکسازی گزارش‌های واحدهای عملیاتی (${deletedCount} ردیف)`,
    recordCount: deletedCount,
  });
  await persistDatabase(db);
  return res.json({ success: true, deletedCount, message: `گزارش‌های واحدهای عملیاتی (${deletedCount} ردیف) پاکسازی شد.` });
});

// 8. Database Status, Backup & Restore
app.get('/api/database/status', requireAuth, (req: AuthenticatedRequest, res: Response) => {
  const db = loadDatabase();
  let fileSize = 0;
  let lastSaved = 'ثبت نشده';

  try {
    if (fs.existsSync(DB_FILE)) {
      const stats = fs.statSync(DB_FILE);
      fileSize = stats.size;
      lastSaved = new Date(stats.mtime).toLocaleString('fa-IR');
    }
  } catch {
    // ignore
  }

  const payrollPeriodsCount = new Set((db.payroll || []).map((p: any) => p.period).filter(Boolean)).size;
  const karanehPeriodsCount = new Set((db.karaneh || []).map((k: any) => k.period).filter(Boolean)).size;
  const totalPersonnelWithDocs = (db.personnel || []).filter((p: any) => {
    const d = p.documents || {};
    return Boolean(d.nationalCardImage || (d.shenasnamehPages && d.shenasnamehPages.length > 0));
  }).length;
  const totalActiveUsers = (db.users || []).filter((u: any) => u.isActive !== false).length;
  const totalRelatives = (db.personnel || []).reduce((sum: number, p: any) => sum + (Array.isArray(p.relatives) ? p.relatives.length : 0), 0);

  const isCeoExec = isCeoExecutiveUser(req.authUser);
  const canStats = isCeoExec || checkPermission(req.authUser, 'system', 'dashboardStats') || checkPermission(req.authUser, 'system', 'backupDatabase') || checkPermission(req.authUser, 'system', 'restoreDatabase');
  const canPers = canStats || checkPermission(req.authUser, 'personnel', 'view');
  const canKar = canStats || checkPermission(req.authUser, 'karaneh', 'view') || checkPermission(req.authUser, 'finalKaraneh', 'view');
  const canPay = canStats || checkPermission(req.authUser, 'payroll', 'view');
  const canUsers = canStats || checkPermission(req.authUser, 'users', 'view');
  const canJg = canStats || checkPermission(req.authUser, 'jobGroups', 'view');
  const canCmt = canStats || checkPermission(req.authUser, 'commitments', 'view');
  const canMining = canStats || hasMiningOrUnitPerm(req.authUser, 'view');

  const submittedKaraneh = (db.karaneh || []).filter((k: any) => k.status === 'submitted');
  const submittedKaranehPeriodsCount = new Set(submittedKaraneh.map((k: any) => k.period).filter(Boolean)).size;

  res.json({
    success: true,
    data: {
      storageLocation: 'سرور ابری و پایگاه داده مرکزی',
      totalPersonnel: canPers ? (db.personnel || []).length : 0,
      totalRelatives: canPers ? totalRelatives : 0,
      totalKaranehRecords: canKar ? (db.karaneh || []).length : 0,
      totalSubmittedKaranehRecords: canKar ? submittedKaraneh.length : 0,
      submittedKaranehPeriodsCount: canKar ? submittedKaranehPeriodsCount : 0,
      totalPayrollRecords: canPay ? (db.payroll || []).length : 0,
      totalUsers: canUsers ? (db.users || []).length : 0,
      totalActiveUsers: canUsers ? totalActiveUsers : 0,
      totalPersonnelWithDocs: canPers ? totalPersonnelWithDocs : 0,
      payrollPeriodsCount: canPay ? payrollPeriodsCount : 0,
      karanehPeriodsCount: canKar ? karanehPeriodsCount : 0,
      totalJobGroups: canJg ? (db.jobGroups || []).length : 0,
      totalJobClassifications: canJg ? (db.jobClassifications || []).length : 0,
      totalCommitments: canCmt ? (db.commitments || []).length : 0,
      totalArchivedCommitments: canCmt ? (db.commitments || []).filter((c: any) => c.isArchived).length : 0,
      totalMiningVolumes: canMining ? (db.miningVolumes || []).length : 0,
      totalMiningMachinery: canMining ? (db.miningMachinery || []).length : 0,
      totalUnitReports: canMining ? (db.unitReports || []).length : 0,
      totalAuditLogs: (isCeoExec || checkPermission(req.authUser, 'system', 'securityLogs')) ? (db.auditLogs || []).length : 0,
      storageEngine: isPostgresConfigured() ? 'postgres+disk' : 'node-disk',
      fileSizeBytes: canStats ? fileSize : 0,
      lastSaved,
      isLocalHost: true,
      hostPlatform: process.platform,
      authProtected: true,
      firebaseProjectId: firebaseConfig.projectId || '',
      firestoreDatabaseId: firebaseConfig.firestoreDatabaseId || '',
      schemaVersion: '5.1-negin-parto-nasr-full-sync',
    }
  });
});

app.get('/api/database/export-snapshot', requireAuth, (req: AuthenticatedRequest, res: Response) => {
  if (!isSuperAdminUser(req.authUser) && !checkPermission(req.authUser, 'system', 'backupDatabase')) {
    return res.status(403).json({ success: false, message: 'شما مجوز دریافت اسنپ‌شات همگام‌سازی را ندارید.' });
  }
  const db = loadDatabase();
  const safeUsers = (db.users || []).map(sanitizeUserServer);
  res.json({
    success: true,
    data: {
      users: safeUsers,
      personnel: db.personnel || [],
      karaneh: db.karaneh || [],
      jobGroups: db.jobGroups || [],
      jobClassifications: db.jobClassifications || [],
      commitments: db.commitments || [],
      payroll: db.payroll || [],
      miningVolumes: db.miningVolumes || [],
      miningMachinery: db.miningMachinery || [],
      unitReports: db.unitReports || [],
    },
  });
});

app.post('/api/database/merge-firestore', requireAuth, requirePerm('system', 'restoreDatabase'), async (req: AuthenticatedRequest, res: Response) => {
  const incoming = req.body;
  if (!incoming || typeof incoming !== 'object') {
    return res.status(400).json({ success: false, message: 'ساختار داده‌های ارسالی نامعتبر است.' });
  }

  createSafetySnapshot('before_firestore_merge');
  const db = loadDatabase();

  const mergeById = (existingArr: any[], incomingArr: any[]) => {
    const map = new Map<string, any>();
    for (const item of existingArr || []) {
      if (item && item.id) map.set(String(item.id), item);
    }
    for (const item of incomingArr || []) {
      if (!item || !item.id) continue;
      const prev = map.get(String(item.id)) || {};
      map.set(String(item.id), { ...prev, ...item });
    }
    return Array.from(map.values());
  };

  if (Array.isArray(incoming.personnel)) db.personnel = mergeById(db.personnel, incoming.personnel);
  if (Array.isArray(incoming.karaneh)) db.karaneh = mergeById(db.karaneh, incoming.karaneh);
  if (Array.isArray(incoming.jobGroups)) db.jobGroups = mergeById(db.jobGroups, incoming.jobGroups);
  if (Array.isArray(incoming.jobClassifications)) db.jobClassifications = mergeById(db.jobClassifications, incoming.jobClassifications);
  if (Array.isArray(incoming.commitments)) db.commitments = mergeById(db.commitments, incoming.commitments);
  if (Array.isArray(incoming.payroll)) db.payroll = mergeById(db.payroll, incoming.payroll);
  if (Array.isArray(incoming.miningVolumes)) db.miningVolumes = mergeById(db.miningVolumes || [], incoming.miningVolumes);
  if (Array.isArray(incoming.miningMachinery)) db.miningMachinery = mergeById(db.miningMachinery || [], incoming.miningMachinery);
  if (Array.isArray(incoming.unitReports)) db.unitReports = mergeById(db.unitReports || [], incoming.unitReports);

  if (Array.isArray(incoming.users)) {
    const userMap = new Map<string, any>();
    for (const u of db.users || []) {
      if (u && u.id) userMap.set(String(u.id), u);
    }
    for (const u of incoming.users) {
      if (!u || !u.id || u.username === 'javadabadiyan') continue;
      const prev = userMap.get(String(u.id));
      const nextPerms = isSuperAdminUser(u)
        ? getFullAdminPermissionsServer()
        : normalizePermissionsServer(u.permissions);
      userMap.set(
        String(u.id),
        prev
          ? { ...prev, ...u, permissions: nextPerms, password: prev.password }
          : { ...u, permissions: nextPerms, password: hashPassword('12345678') }
      );
    }
    db.users = Array.from(userMap.values());
  }

  recordAuditLogServer(db, req.authUser, {
    module: 'system',
    action: 'restore',
    targetLabel: 'ادغام اسنپ‌شات ابری',
    summary: 'ادغام داده‌های ابری در پایگاه داده مرکزی',
  });
  try {
    await persistDatabase(db);
    return res.json({ success: true, message: 'اطلاعات ابری با موفقیت در پایگاه داده ادغام و ذخیره شد.' });
  } catch (err) {
    console.error('Failed to merge Firestore snapshot:', err);
    return res.status(500).json({ success: false, message: 'خطا در ادغام و ذخیره‌سازی اطلاعات در پایگاه داده.' });
  }
});

app.get('/api/database/backup', requireAuth, requirePerm('system', 'backupDatabase'), async (req: AuthenticatedRequest, res: Response) => {
  const db = loadDatabase();
  const totalRelatives = (db.personnel || []).reduce((sum: number, p: any) => sum + (Array.isArray(p.relatives) ? p.relatives.length : 0), 0);
  const submittedKaranehCount = (db.karaneh || []).filter((k: any) => k.status === 'submitted').length;
  recordAuditLogServer(db, req.authUser, {
    module: 'system',
    action: 'backup',
    targetLabel: 'فایل پشتیبان JSON',
    summary: 'دریافت فایل پشتیبان کامل از پایگاه داده',
  });
  await persistDatabase(db).catch(() => {});
  const backupPayload = {
    ...db,
    _backupMetadata: {
      version: '5.1-negin-parto-nasr-full-sync',
      exportedAt: new Date().toISOString(),
      modules: ['personnel', 'relatives', 'documents', 'karaneh', 'finalKaraneh', 'karanehAnalytics', 'payroll', 'jobGroups', 'jobClassifications', 'commitments', 'users', 'permissionsV5', 'smartDashboard', 'ceoDashboard', 'unitOperations', 'miningVolumes', 'miningMachinery', 'unitReports', 'smartExcel', 'auditLogs'],
      counts: {
        users: (db.users || []).length,
        personnel: (db.personnel || []).length,
        relatives: totalRelatives,
        karaneh: (db.karaneh || []).length,
        submittedKaraneh: submittedKaranehCount,
        payroll: (db.payroll || []).length,
        jobGroups: (db.jobGroups || []).length,
        jobClassifications: (db.jobClassifications || []).length,
        commitments: (db.commitments || []).length,
        miningVolumes: (db.miningVolumes || []).length,
        miningMachinery: (db.miningMachinery || []).length,
        unitReports: (db.unitReports || []).length,
        auditLogs: (db.auditLogs || []).length,
      },
    },
  };
  res.setHeader('Content-Type', 'application/json');
  res.setHeader('Content-Disposition', `attachment; filename=hr_database_backup_${Date.now()}.json`);
  res.send(JSON.stringify(backupPayload, null, 2));
});

app.post('/api/database/restore', requireAuth, requirePerm('system', 'restoreDatabase'), async (req: AuthenticatedRequest, res: Response) => {
  const incomingBackup = req.body;
  if (!incomingBackup || !Array.isArray(incomingBackup.users) || !Array.isArray(incomingBackup.personnel)) {
    return res.status(400).json({ success: false, message: 'ساختار فایل پشتیبان معتبر نیست.' });
  }

  createSafetySnapshot('before_restore');
  const { _backupMetadata: _meta, ...backup } = incomingBackup;
  if (!Array.isArray(backup.auditLogs)) backup.auditLogs = [];
  // Re-hash any legacy plaintext passwords and normalize permissions inside restored backup
  for (const u of backup.users) {
    if (u.password && !String(u.password).startsWith('scrypt$')) {
      u.password = hashPassword(String(u.password));
    }
    u.permissions = isSuperAdminUser(u)
      ? getFullAdminPermissionsServer()
      : normalizePermissionsServer(u.permissions);
  }
  recordAuditLogServer(backup, req.authUser, {
    module: 'system',
    action: 'restore',
    targetLabel: 'بازیابی فایل پشتیبان',
    summary: 'بازیابی کامل پایگاه داده از فایل پشتیبان',
  });
  try {
    await persistDatabase(backup);
    return res.json({ success: true, message: 'پایگاه داده سیستم (تمامی ماژول‌ها، مجوزها و اسناد) با موفقیت بازیابی گردید.' });
  } catch (err) {
    console.error('Failed to restore database:', err);
    return res.status(500).json({ success: false, message: 'خطا در بازیابی پایگاه داده.' });
  }
});

app.post('/api/database/reset-demo', requireAuth, requirePerm('system', 'restoreDatabase'), async (req: AuthenticatedRequest, res: Response) => {
  createSafetySnapshot('before_reset_demo');
  const initial = getInitialDatabase();
  recordAuditLogServer(initial, req.authUser, {
    module: 'system',
    action: 'reset_demo',
    targetLabel: 'داده‌های اولیه',
    summary: 'بازنشانی پایگاه داده به حالت اولیه و دمو',
  });
  try {
    await persistDatabase(initial);
    return res.json({ success: true, message: 'داده‌های اولیه و دمو با موفقیت بازنشانی شدند (بکاپ خودکار از اطلاعات قبلی ذخیره شد).' });
  } catch (err) {
    console.error('Failed to reset demo database:', err);
    return res.status(500).json({ success: false, message: 'خطا در بازنشانی پایگاه داده.' });
  }
});

const EMAIL_BACKUP_CONFIG_FILE = path.join(DATA_DIR, 'email_backup_config.json');

interface EmailBackupConfig {
  enabled: boolean;
  recipientEmail: string;
  dailyHour: number;
  dailyMinute: number;
  smtpHost: string;
  smtpPort: number;
  smtpSecure: boolean;
  smtpUser: string;
  smtpPass: string;
  lastSentDateKey: string;
  lastSentAt: string;
  lastAutoAttemptDateKey?: string;
  lastStatus: '' | 'success' | 'error';
  lastError: string;
}

const EMAIL_RE = /^[^\s@<>()[\]\\,;:'"]+@[^\s@<>()[\]\\,;:'"]+\.[^\s@<>()[\]\\,;:'"]{2,}$/;
const HOSTNAME_RE = /^(?=.{1,253}$)(?:[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?\.)+[a-zA-Z]{2,63}$|^localhost$|^(?:\d{1,3}\.){3}\d{1,3}$/;

function isValidEmailAddress(value: string): boolean {
  return EMAIL_RE.test(String(value || '').trim());
}

function isValidSmtpHost(value: string): boolean {
  const host = String(value || '').trim();
  return Boolean(host) && HOSTNAME_RE.test(host);
}

function isValidSmtpPort(value: unknown): boolean {
  const port = Number(value);
  return Number.isInteger(port) && port >= 1 && port <= 65535;
}

function loadEmailBackupConfig(): EmailBackupConfig {
  const defaultHost = isValidSmtpHost(process.env.SMTP_HOST || '')
    ? String(process.env.SMTP_HOST).trim()
    : 'smtp.gmail.com';
  const defaultPort = isValidSmtpPort(process.env.SMTP_PORT)
    ? Number(process.env.SMTP_PORT)
    : 465;
  const defaultRecipient = isValidEmailAddress(process.env.BACKUP_RECIPIENT_EMAIL || '')
    ? String(process.env.BACKUP_RECIPIENT_EMAIL).trim()
    : 'abadiyanjavad@gmail.com';
  const defaultSmtpUser = isValidEmailAddress(process.env.SMTP_USER || '')
    ? String(process.env.SMTP_USER).trim()
    : '';

  const defaults: EmailBackupConfig = {
    enabled: true,
    recipientEmail: defaultRecipient,
    dailyHour: 8,
    dailyMinute: 0,
    smtpHost: defaultHost,
    smtpPort: defaultPort,
    smtpSecure: process.env.SMTP_SECURE !== 'false',
    smtpUser: defaultSmtpUser,
    smtpPass: process.env.SMTP_PASS || '',
    lastSentDateKey: '',
    lastSentAt: '',
    lastAutoAttemptDateKey: '',
    lastStatus: '',
    lastError: '',
  };
  try {
    if (fs.existsSync(EMAIL_BACKUP_CONFIG_FILE)) {
      const raw = JSON.parse(fs.readFileSync(EMAIL_BACKUP_CONFIG_FILE, 'utf-8'));
      const rawRecipient = String(raw.recipientEmail || '').trim();
      const rawHost = String(raw.smtpHost || '').trim();
      const rawUser = String(raw.smtpUser || '').trim();
      const hasCorruptedFields =
        (rawRecipient && !isValidEmailAddress(rawRecipient)) ||
        (rawHost && !isValidSmtpHost(rawHost)) ||
        (raw.smtpPort !== undefined && !isValidSmtpPort(raw.smtpPort)) ||
        (rawUser && !isValidEmailAddress(rawUser));

      const sanitized: EmailBackupConfig = {
        ...defaults,
        ...raw,
        recipientEmail: isValidEmailAddress(rawRecipient) ? rawRecipient : defaults.recipientEmail,
        dailyHour: Number.isFinite(Number(raw.dailyHour)) ? Math.max(0, Math.min(23, Math.trunc(Number(raw.dailyHour)))) : 8,
        dailyMinute: Number.isFinite(Number(raw.dailyMinute)) ? Math.max(0, Math.min(59, Math.trunc(Number(raw.dailyMinute)))) : 0,
        smtpHost: isValidSmtpHost(rawHost) ? rawHost : defaults.smtpHost,
        smtpPort: isValidSmtpPort(raw.smtpPort) ? Number(raw.smtpPort) : defaults.smtpPort,
        smtpSecure: typeof raw.smtpSecure === 'boolean' ? raw.smtpSecure : defaults.smtpSecure,
        smtpUser: isValidEmailAddress(rawUser) ? rawUser : '',
        smtpPass: isValidEmailAddress(rawUser) && typeof raw.smtpPass === 'string' ? raw.smtpPass : '',
        lastStatus: hasCorruptedFields ? '' : (raw.lastStatus || ''),
        lastError: hasCorruptedFields ? '' : String(raw.lastError || ''),
      };

      if (hasCorruptedFields) {
        saveEmailBackupConfig(sanitized);
      }
      return sanitized;
    }
  } catch {
    // fallback to defaults
  }
  return defaults;
}

function saveEmailBackupConfig(cfg: EmailBackupConfig): void {
  fs.writeFileSync(EMAIL_BACKUP_CONFIG_FILE, JSON.stringify(cfg, null, 2), { encoding: 'utf-8', mode: 0o600 });
}

function getTehranDateParts(now = new Date()) {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Tehran',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).formatToParts(now);
  const pick = (type: string) => parts.find((p) => p.type === type)?.value || '00';
  const dateKey = `${pick('year')}-${pick('month')}-${pick('day')}`;
  const hour = parseInt(pick('hour'), 10);
  const minute = parseInt(pick('minute'), 10);
  return { dateKey, hour, minute };
}

function buildFullBackupPayload() {
  const db = loadDatabase();
  const totalRelatives = (db.personnel || []).reduce(
    (sum: number, p: any) => sum + (Array.isArray(p.relatives) ? p.relatives.length : 0),
    0
  );
  return {
    ...db,
    _backupMetadata: {
      version: '5.0-negin-parto-nasr-units-hub',
      exportedAt: new Date().toISOString(),
      modules: [
        'personnel', 'relatives', 'documents', 'karaneh', 'payroll',
        'jobGroups', 'jobClassifications', 'commitments', 'users',
        'smartDashboard', 'ceoDashboard', 'unitOperations',
        'miningVolumes', 'miningMachinery', 'unitReports', 'smartExcel', 'auditLogs',
      ],
      counts: {
        users: (db.users || []).length,
        personnel: (db.personnel || []).length,
        relatives: totalRelatives,
        karaneh: (db.karaneh || []).length,
        payroll: (db.payroll || []).length,
        jobGroups: (db.jobGroups || []).length,
        jobClassifications: (db.jobClassifications || []).length,
        commitments: (db.commitments || []).length,
        miningVolumes: (db.miningVolumes || []).length,
        miningMachinery: (db.miningMachinery || []).length,
        unitReports: (db.unitReports || []).length,
        auditLogs: (db.auditLogs || []).length,
      },
    },
  };
}

let emailSendInProgress = false;

async function sendBackupEmailNow(trigger: 'manual' | 'daily_auto'): Promise<{ sentAt: string; recipientEmail: string }> {
  if (emailSendInProgress) {
    throw new Error('ارسال ایمیل پشتیبان در حال انجام است؛ چند ثانیه صبر کنید.');
  }
  const cfg = loadEmailBackupConfig();
  if (!cfg.recipientEmail || !isValidEmailAddress(cfg.recipientEmail)) {
    throw new Error('نشانی ایمیل گیرنده معتبر نیست.');
  }
  if (!cfg.smtpHost || !isValidSmtpHost(cfg.smtpHost) || !isValidSmtpPort(cfg.smtpPort)) {
    throw new Error('آدرس یا پورت سرور ارسال ایمیل (SMTP) معتبر نیست.');
  }
  if (!cfg.smtpUser || !isValidEmailAddress(cfg.smtpUser) || !cfg.smtpPass) {
    throw new Error('تنظیمات سرور ارسال ایمیل (SMTP User / App Password) هنوز تکمیل نشده است.');
  }

  emailSendInProgress = true;
  const { dateKey } = getTehranDateParts();
  try {
    const transporter = nodemailer.createTransport({
      host: cfg.smtpHost,
      port: cfg.smtpPort,
      secure: cfg.smtpSecure,
      auth: {
        user: cfg.smtpUser,
        pass: cfg.smtpPass,
      },
    });

    const payload = buildFullBackupPayload();
    const counts = payload._backupMetadata.counts;
    const jsonString = JSON.stringify(payload, null, 2);
    const sizeKb = (Buffer.byteLength(jsonString, 'utf-8') / 1024).toFixed(1);
    const faTime = new Date().toLocaleString('fa-IR', { timeZone: 'Asia/Tehran' });

    await transporter.sendMail({
      from: `"سامانه جامع شرکت نگین پرتو نصر" <${cfg.smtpUser}>`,
      to: cfg.recipientEmail,
      subject: `پشتیبان ${trigger === 'daily_auto' ? 'خودکار روزانه' : 'فوری'} سامانه نگین پرتو نصر — ${dateKey}`,
      html: `
        <div dir="rtl" style="font-family: Tahoma, Arial, sans-serif; line-height: 1.8; color: #0f172a; background: #f8fafc; padding: 20px;">
          <div style="max-width: 600px; margin: 0 auto; background: #ffffff; border: 1px solid #e2e8f0; border-radius: 12px; padding: 24px;">
            <h2 style="margin: 0 0 8px; color: #1e293b;">نسخه پشتیبان کامل سامانه جامع شرکت نگین پرتو نصر</h2>
            <p style="margin: 0 0 16px; color: #475569; font-size: 13px;">
              زمان ارسال (تهران): <b>${faTime}</b> | نوع ارسال: <b>${trigger === 'daily_auto' ? 'اتوماتیک روزانه' : 'ارسال دستی'}</b>
            </p>
            <table style="width: 100%; border-collapse: collapse; font-size: 13px;">
              <tr><td style="padding: 6px; border-bottom: 1px solid #f1f5f9;">تعداد پرسنل</td><td style="padding: 6px; border-bottom: 1px solid #f1f5f9;"><b>${counts.personnel}</b></td></tr>
              <tr><td style="padding: 6px; border-bottom: 1px solid #f1f5f9;">رکوردهای حقوق ۲۲۶ ستونی</td><td style="padding: 6px; border-bottom: 1px solid #f1f5f9;"><b>${counts.payroll}</b></td></tr>
              <tr><td style="padding: 6px; border-bottom: 1px solid #f1f5f9;">رکوردهای کارانه</td><td style="padding: 6px; border-bottom: 1px solid #f1f5f9;"><b>${counts.karaneh}</b></td></tr>
              <tr><td style="padding: 6px; border-bottom: 1px solid #f1f5f9;">آمار حجم عملیات و دیسپچینگ</td><td style="padding: 6px; border-bottom: 1px solid #f1f5f9;"><b>${counts.miningVolumes}</b></td></tr>
              <tr><td style="padding: 6px; border-bottom: 1px solid #f1f5f9;">ناوگان و تعمیرگاه</td><td style="padding: 6px; border-bottom: 1px solid #f1f5f9;"><b>${counts.miningMachinery}</b></td></tr>
              <tr><td style="padding: 6px; border-bottom: 1px solid #f1f5f9;">گزارش واحدهای معدن</td><td style="padding: 6px; border-bottom: 1px solid #f1f5f9;"><b>${counts.unitReports}</b></td></tr>
              <tr><td style="padding: 6px;">حجم فایل پیوست</td><td style="padding: 6px;"><b>${sizeKb} کیلوبایت</b></td></tr>
            </table>
            <p style="margin: 16px 0 0; font-size: 12px; color: #64748b;">
              فایل JSON کامل پایگاه داده در پیوست همین ایمیل قرار دارد و در صورت نیاز از بخش «پشتیبان‌گیری و بازیابی» قابل بازگردانی است.
            </p>
          </div>
        </div>
      `,
      attachments: [
        {
          filename: `negin_parto_nasr_backup_${dateKey}.json`,
          content: jsonString,
          contentType: 'application/json',
        },
      ],
    });

    const updated: EmailBackupConfig = {
      ...cfg,
      lastSentDateKey: dateKey,
      lastSentAt: faTime,
      lastAutoAttemptDateKey: dateKey,
      lastStatus: 'success',
      lastError: '',
    };
    saveEmailBackupConfig(updated);
    return { sentAt: faTime, recipientEmail: cfg.recipientEmail };
  } catch (err: any) {
    const failed: EmailBackupConfig = {
      ...cfg,
      lastAutoAttemptDateKey: trigger === 'daily_auto' ? dateKey : cfg.lastAutoAttemptDateKey,
      lastStatus: 'error',
      lastError: err?.message || 'خطا در ارسال ایمیل SMTP',
    };
    saveEmailBackupConfig(failed);
    throw err;
  } finally {
    emailSendInProgress = false;
  }
}

app.get('/api/backup/email-config', requireAuth, requirePerm('system', 'backupDatabase'), (_req: AuthenticatedRequest, res: Response) => {
  const cfg = loadEmailBackupConfig();
  const { smtpPass, ...safeCfg } = cfg;
  res.json({
    success: true,
    data: {
      ...safeCfg,
      hasSmtpPass: Boolean(smtpPass),
    },
  });
});

app.post('/api/backup/email-config', requireAuth, requirePerm('system', 'backupDatabase'), (req: AuthenticatedRequest, res: Response) => {
  const current = loadEmailBackupConfig();
  const body = req.body || {};

  const recipientEmail = body.recipientEmail !== undefined
    ? String(body.recipientEmail).trim()
    : current.recipientEmail;
  if (!isValidEmailAddress(recipientEmail)) {
    return res.status(400).json({
      success: false,
      message: 'نشانی ایمیل گیرنده نامعتبر است.',
    });
  }

  const smtpHost = body.smtpHost !== undefined
    ? (String(body.smtpHost).trim() || 'smtp.gmail.com')
    : current.smtpHost;
  if (!isValidSmtpHost(smtpHost)) {
    return res.status(400).json({
      success: false,
      message: 'آدرس سرور SMTP نامعتبر است (مثال: smtp.gmail.com).',
    });
  }

  const rawPort = body.smtpPort !== undefined ? Number(body.smtpPort) : current.smtpPort;
  if (!isValidSmtpPort(rawPort)) {
    return res.status(400).json({
      success: false,
      message: 'شماره پورت SMTP باید بین ۱ تا ۶۵۵۳۵ باشد (مثال: ۴۶۵).',
    });
  }

  const smtpUser = body.smtpUser !== undefined
    ? String(body.smtpUser).trim()
    : current.smtpUser;
  if (smtpUser && !isValidEmailAddress(smtpUser)) {
    return res.status(400).json({
      success: false,
      message: 'نشانی ایمیل فرستنده (SMTP User) معتبر نیست.',
    });
  }

  const next: EmailBackupConfig = {
    ...current,
    enabled: body.enabled !== undefined ? Boolean(body.enabled) : current.enabled,
    recipientEmail,
    dailyHour: Number.isFinite(Number(body.dailyHour)) ? Math.max(0, Math.min(23, Math.trunc(Number(body.dailyHour)))) : current.dailyHour,
    dailyMinute: Number.isFinite(Number(body.dailyMinute)) ? Math.max(0, Math.min(59, Math.trunc(Number(body.dailyMinute)))) : current.dailyMinute,
    smtpHost,
    smtpPort: rawPort,
    smtpSecure: body.smtpSecure !== undefined ? Boolean(body.smtpSecure) : current.smtpSecure,
    smtpUser,
    smtpPass: body.smtpPass && String(body.smtpPass).trim() ? String(body.smtpPass).trim() : current.smtpPass,
    lastStatus: '',
    lastError: '',
  };
  saveEmailBackupConfig(next);
  const { smtpPass, ...safeNext } = next;
  res.json({
    success: true,
    message: 'تنظیمات ارسال خودکار روزانه بک‌آپ به ایمیل ذخیره شد.',
    data: { ...safeNext, hasSmtpPass: Boolean(smtpPass) },
  });
});

app.post('/api/backup/send-email-now', requireAuth, requirePerm('system', 'backupDatabase'), async (_req: AuthenticatedRequest, res: Response) => {
  try {
    const result = await sendBackupEmailNow('manual');
    res.json({
      success: true,
      message: `فایل پشتیبان کامل سامانه با موفقیت به ایمیل ${result.recipientEmail} ارسال شد.`,
      data: result,
    });
  } catch (err: any) {
    res.status(400).json({
      success: false,
      message: err?.message || 'خطا در ارسال ایمیل پشتیبان.',
    });
  }
});

function startDailyEmailBackupScheduler() {
  const checkAndSend = async () => {
    try {
      const cfg = loadEmailBackupConfig();
      if (
        !cfg.enabled ||
        !isValidEmailAddress(cfg.smtpUser) ||
        !cfg.smtpPass ||
        !isValidEmailAddress(cfg.recipientEmail) ||
        !isValidSmtpHost(cfg.smtpHost) ||
        !isValidSmtpPort(cfg.smtpPort)
      ) {
        return;
      }
      const { dateKey, hour, minute } = getTehranDateParts();
      if (cfg.lastSentDateKey === dateKey || cfg.lastAutoAttemptDateKey === dateKey) return;
      const currentTotalMinutes = hour * 60 + minute;
      const targetTotalMinutes = cfg.dailyHour * 60 + cfg.dailyMinute;
      if (currentTotalMinutes >= targetTotalMinutes) {
        await sendBackupEmailNow('daily_auto');
        console.log(`📧 Automated daily backup sent to ${cfg.recipientEmail} for ${dateKey}`);
      }
    } catch (err: any) {
      console.info('Daily auto-email backup skipped:', err?.message || err);
    }
  };
  // Check every 5 minutes
  setInterval(checkAndSend, 5 * 60 * 1000);
}

// Start server
async function startServer() {
  const distPath = path.join(__dirname, 'dist');
  const hasBuiltClient = fs.existsSync(path.join(distPath, 'index.html'));

  if (process.env.NODE_ENV === 'production' && hasBuiltClient) {
    app.use(express.static(distPath));
    app.get('*', (req: Request, res: Response) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  } else {
    if (process.env.NODE_ENV === 'production' && !hasBuiltClient) {
      console.warn('⚠️ dist/index.html not found; falling back to Vite middleware. Run "npm run build" for optimized production serving.');
    }
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  }

  startDailyEmailBackupScheduler();

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`🚀 Persian HR & Karaneh Server running on http://0.0.0.0:${PORT}`);
    console.log(`📁 Local Database Disk File: ${DB_FILE}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
});
