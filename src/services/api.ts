import {
  User,
  Personnel,
  KaranehRecord,
  JobGroup,
  JobClassificationRecord,
  PersonnelCommitment,
  PayrollRecord,
  MiningVolumeRecord,
  MiningMachineryRecord,
  UnitOperationalReport,
  DatabaseStatus,
  KaranehComparisonRow,
  SecurityAuditLog,
} from '../types';
import { embeddedDb } from './embeddedDb';
import { normalizePermissions, isCeoExecutiveUser } from '../utils/permissions';

export type StorageEngine = 'node' | 'php' | 'cloudflare' | 'indexeddb';

export interface BatchImportProgress {
  active: boolean;
  processedRows: number;
  totalRows: number;
  completedChunks: number;
  totalChunks: number;
  savedRows: number;
  failedRows: number;
}

const DEFAULT_BATCH_PROGRESS: BatchImportProgress = {
  active: false,
  processedRows: 0,
  totalRows: 0,
  completedChunks: 0,
  totalChunks: 0,
  savedRows: 0,
  failedRows: 0,
};

let activeBatchImportCount = 0;
let batchImportProgressState: BatchImportProgress = { ...DEFAULT_BATCH_PROGRESS };
const batchProgressListeners = new Set<(p: BatchImportProgress) => void>();

function emitBatchImportProgress(next: BatchImportProgress): void {
  batchImportProgressState = next;
  for (const listener of batchProgressListeners) {
    try {
      listener(next);
    } catch {
      // ignore listener errors
    }
  }
}

export function subscribeBatchImportProgress(listener: (p: BatchImportProgress) => void): () => void {
  batchProgressListeners.add(listener);
  try {
    listener(batchImportProgressState);
  } catch {
    // ignore
  }
  return () => {
    batchProgressListeners.delete(listener);
  };
}

export function isBatchImportActive(): boolean {
  return activeBatchImportCount > 0 || batchImportProgressState.active;
}

async function runEmbeddedBatchWithProgress<T>(items: any[], fn: () => Promise<T>): Promise<T> {
  const total = Array.isArray(items) ? items.length : 0;
  activeBatchImportCount++;
  emitBatchImportProgress({
    active: true,
    processedRows: 0,
    totalRows: total,
    completedChunks: 0,
    totalChunks: 1,
    savedRows: 0,
    failedRows: 0,
  });
  try {
    const res: any = await fn();
    const saved = Number(res?.data?.inserted ?? res?.added ?? 0) + Number(res?.data?.updated ?? res?.updated ?? 0);
    emitBatchImportProgress({
      active: false,
      processedRows: total,
      totalRows: total,
      completedChunks: 1,
      totalChunks: 1,
      savedRows: saved || (res?.success ? total : 0),
      failedRows: res?.success ? 0 : total,
    });
    return res;
  } finally {
    activeBatchImportCount = Math.max(0, activeBatchImportCount - 1);
    if (batchImportProgressState.active) {
      emitBatchImportProgress({ ...batchImportProgressState, active: false });
    }
  }
}

const LS_CLOUDFLARE_API_URL_KEY = 'npn_cloudflare_api_url_v1';
const LS_CLOUDFLARE_UNIFIED_FLAG = 'npn_cf_url_unified_v2';

export const DEFAULT_CLOUDFLARE_API_URL = 'https://neginparto-api.ci-runner-223bd6.workers.dev';

let detectedEngine: StorageEngine | null = null;
let engineDetectPromise: Promise<StorageEngine> | null = null;

function ensureUnifiedCloudflareDefault(): void {
  try {
    if (typeof localStorage === 'undefined') return;
    if (localStorage.getItem(LS_CLOUDFLARE_UNIFIED_FLAG) !== '1') {
      localStorage.removeItem(LS_CLOUDFLARE_API_URL_KEY);
      localStorage.setItem(LS_CLOUDFLARE_UNIFIED_FLAG, '1');
    }
  } catch {
    // ignore storage access error
  }
}

ensureUnifiedCloudflareDefault();

function toAsciiDigits(raw: string): string {
  return String(raw || '')
    .replace(/[۰-۹]/g, (d) => String('۰۱۲۳۴۵۶۷۸۹'.indexOf(d)))
    .replace(/[٠-٩]/g, (d) => String('٠١٢٣٤٥٦٧٨٩'.indexOf(d)));
}

export function normalizeCloudflareUrl(raw: string): string {
  const trimmed = toAsciiDigits(String(raw || ''))
    .replace(/[\u200c\u200e\u200f\ufeff]/g, '')
    .trim()
    .replace(/\/+$/, '');
  if (!trimmed) return '';
  if (!/^https?:\/\//i.test(trimmed)) return `https://${trimmed}`;
  return trimmed;
}

export function getCloudflareApiUrl(): string {
  ensureUnifiedCloudflareDefault();
  try {
    const lsVal = typeof localStorage !== 'undefined' ? localStorage.getItem(LS_CLOUDFLARE_API_URL_KEY) || '' : '';
    if (lsVal.trim()) return normalizeCloudflareUrl(lsVal);
  } catch {
    // ignore storage read error
  }
  const envVal = (import.meta as any)?.env?.VITE_CLOUDFLARE_API_URL || '';
  if (String(envVal).trim()) {
    return normalizeCloudflareUrl(String(envVal));
  }
  return DEFAULT_CLOUDFLARE_API_URL;
}

export function setCloudflareApiUrl(rawUrl: string): string {
  const normalized = normalizeCloudflareUrl(rawUrl);
  try {
    localStorage.setItem(LS_CLOUDFLARE_UNIFIED_FLAG, '1');
    if (normalized && normalized !== DEFAULT_CLOUDFLARE_API_URL) {
      localStorage.setItem(LS_CLOUDFLARE_API_URL_KEY, normalized);
    } else {
      localStorage.removeItem(LS_CLOUDFLARE_API_URL_KEY);
    }
  } catch {
    // ignore storage write error
  }
  resetDetectedEngine();
  return normalized || getCloudflareApiUrl();
}

export function resetCloudflareApiUrl(): string {
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.removeItem(LS_CLOUDFLARE_API_URL_KEY);
      localStorage.setItem(LS_CLOUDFLARE_UNIFIED_FLAG, '1');
    }
  } catch {
    // ignore
  }
  resetDetectedEngine();
  return getCloudflareApiUrl();
}

export function resetDetectedEngine(): void {
  detectedEngine = null;
  engineDetectPromise = null;
}

export async function testCloudflareConnection(rawUrl: string): Promise<{ ok: boolean; url: string; message: string }> {
  const url = normalizeCloudflareUrl(rawUrl);
  if (!url) {
    return { ok: false, url: '', message: 'آدرس Cloudflare Worker را وارد کنید.' };
  }
  try {
    const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
    const timer = controller ? setTimeout(() => controller.abort(), 8000) : null;
    const res = await fetch(`${url}/api/health`, {
      method: 'GET',
      headers: { Accept: 'application/json' },
      cache: 'no-store',
      ...(controller ? { signal: controller.signal } : {}),
    });
    if (timer) clearTimeout(timer);

    if (!res.ok) {
      return {
        ok: false,
        url,
        message: `سرور Cloudflare Worker خطای HTTP ${res.status} برگرداند. Binding دیتابیس D1 یا وضعیت Worker را بررسی کنید.`,
      };
    }

    const ct = (res.headers.get('content-type') || '').toLowerCase();
    if (!ct.includes('application/json')) {
      return {
        ok: false,
        url,
        message: 'آدرس واردشده پاسخ JSON برنگرداند. مطمئن شوید آدرس صحیح *.workers.dev را وارد کرده‌اید.',
      };
    }

    const json: any = await res.json().catch(() => null);
    if (json && json.success === true && json.engine === 'cloudflare') {
      return { ok: true, url, message: 'اتصال به سرور Cloudflare Worker و دیتابیس D1 با موفقیت برقرار شد.' };
    }
    return {
      ok: false,
      url,
      message: json?.message || 'پاسخ سلامت سرویس کلودفلر معتبر نیست.',
    };
  } catch (err: any) {
    const isAbort = err?.name === 'AbortError';
    return {
      ok: false,
      url,
      message: isAbort
        ? 'زمان انتظار برای اتصال به Cloudflare Worker به پایان رسید (Timeout). اتصال اینترنت را بررسی کنید.'
        : 'امکان برقراری ارتباط شبکه‌ای با Cloudflare Worker وجود ندارد. آدرس یا دسترسی اینترنت را بررسی کنید.',
    };
  }
}

async function probeJsonEndpoint(
  url: string,
  expectedEngine: 'node' | 'php' | 'cloudflare',
  timeoutMs = 7500
): Promise<boolean> {
  try {
    const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
    const timer = controller ? setTimeout(() => controller.abort(), timeoutMs) : null;
    const res = await fetch(url, {
      method: 'GET',
      headers: { Accept: 'application/json' },
      cache: 'no-store',
      ...(controller ? { signal: controller.signal } : {}),
    });
    if (timer) clearTimeout(timer);
    if (!res.ok) return false;
    const ct = (res.headers.get('content-type') || '').toLowerCase();
    if (!ct.includes('application/json')) return false;
    const json = await res.json();
    return Boolean(json && json.success === true && json.engine === expectedEngine);
  } catch {
    return false;
  }
}

export async function detectStorageEngine(): Promise<StorageEngine> {
  if (detectedEngine) return detectedEngine;

  const cfUrl = getCloudflareApiUrl();
  if (cfUrl) {
    // Immediate fast-path: go straight to Cloudflare D1 without wasting a startup /health round-trip
    detectedEngine = 'cloudflare';
    return 'cloudflare';
  }

  if (!engineDetectPromise) {
    engineDetectPromise = (async () => {
      if (await probeJsonEndpoint('./api/health', 'node', 1200)) {
        detectedEngine = 'node';
        return 'node';
      }
      if (await probeJsonEndpoint('./api.php?r=/health', 'php', 1200)) {
        detectedEngine = 'php';
        return 'php';
      }

      detectedEngine = 'indexeddb';
      return 'indexeddb';
    })();
  }
  return engineDetectPromise;
}

export function getDetectedEngine(): StorageEngine | null {
  return detectedEngine;
}

function getHeaders(extraTokenHeaders = false): Record<string, string> {
  const token = localStorage.getItem('hr_auth_token') || '';
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
  };
  if (token) {
    headers['Authorization'] = `Bearer ${token}`;
    if (extraTokenHeaders) {
      headers['X-HR-Auth'] = `Bearer ${token}`;
    }
  }
  return headers;
}

function buildPhpUrl(route: string, method: string): string {
  const [rawPath, rawQuery] = route.split('?');
  const params = new URLSearchParams(rawQuery || '');
  params.set('r', rawPath.startsWith('/') ? rawPath : `/${rawPath}`);
  if (method !== 'GET' && method !== 'POST') {
    params.set('_method', method);
  }
  return `./api.php?${params.toString()}`;
}

async function gzipPayloadBytes(text: string): Promise<Blob | null> {
  try {
    if (typeof CompressionStream === 'undefined' || text.length < 900) return null;
    const stream = new Blob([text]).stream().pipeThrough(new CompressionStream('gzip'));
    const buf = await new Response(stream).arrayBuffer();
    if (buf.byteLength >= text.length) return null;
    return new Blob([buf], { type: 'application/json' });
  } catch {
    return null;
  }
}

function encodeColumnarPayload(items: any[]): { __cols: string[]; __rows: any[][] } {
  const colIndex = new Map<string, number>();
  const cols: string[] = [];
  for (let i = 0; i < items.length; i++) {
    const row = items[i];
    if (!row || typeof row !== 'object') continue;
    const keys = Object.keys(row);
    for (let k = 0; k < keys.length; k++) {
      const key = keys[k];
      if (!colIndex.has(key)) {
        colIndex.set(key, cols.length);
        cols.push(key);
      }
    }
  }
  const rows: any[][] = new Array(items.length);
  for (let i = 0; i < items.length; i++) {
    const row = items[i];
    if (!row || typeof row !== 'object') {
      rows[i] = [];
      continue;
    }
    const arr: any[] = [];
    let lastNonNull = -1;
    for (let c = 0; c < cols.length; c++) {
      const val = row[cols[c]];
      if (val !== undefined && val !== null) {
        arr[c] = val;
        lastNonNull = c;
      } else {
        arr[c] = null;
      }
    }
    arr.length = lastNonNull + 1;
    rows[i] = arr;
  }
  return { __cols: cols, __rows: rows };
}

function buildFastBatchBody(
  engine: StorageEngine,
  items: any[],
  extra?: Record<string, any>
): Record<string, any> {
  if (engine === 'cloudflare') {
    return { ...(extra || {}), ...encodeColumnarPayload(items) };
  }
  return { ...(extra || {}), items };
}

async function callBackendOnce(
  route: string,
  options: { method?: 'GET' | 'POST' | 'PUT' | 'DELETE'; body?: any; skipAuthRedirect?: boolean; timeoutMs?: number; compress?: boolean } = {}
): Promise<any> {
  const engine = await detectStorageEngine();
  if (engine === 'indexeddb') {
    throw new Error('USE_EMBEDDED');
  }

  const method = options.method || 'GET';
  const isPhp = engine === 'php';
  const isCloudflare = engine === 'cloudflare';
  let url = isPhp
    ? buildPhpUrl(route, method)
    : isCloudflare
    ? `${getCloudflareApiUrl()}/api${route}`
    : `./api${route}`;
  const fetchMethod = isPhp && method !== 'GET' ? 'POST' : method;

  const headers = getHeaders(isPhp);
  let requestBody: BodyInit | undefined;
  if (options.body !== undefined) {
    const rawJson = JSON.stringify(options.body);
    if (isCloudflare && options.compress) {
      const gzBlob = await gzipPayloadBytes(rawJson);
      if (gzBlob) {
        url += `${url.includes('?') ? '&' : '?'}gz=1`;
        headers['X-Requested-With'] = 'npn-gzip';
        headers['Content-Type'] = 'application/octet-stream';
        requestBody = gzBlob;
      } else {
        requestBody = rawJson;
      }
    } else {
      requestBody = rawJson;
    }
  }

  const timeoutMs = options.timeoutMs ?? 35000;
  const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
  const timerId = controller ? setTimeout(() => controller.abort(), timeoutMs) : null;

  let res: Response;
  let text = '';
  try {
    res = await fetch(url, {
      method: fetchMethod,
      headers,
      cache: 'no-store',
      ...(requestBody !== undefined ? { body: requestBody } : {}),
      ...(controller ? { signal: controller.signal } : {}),
    });

    if (res.status === 401 && !options.skipAuthRedirect) {
      window.dispatchEvent(new CustomEvent('hr:unauthorized'));
    }

    text = await res.text();
  } catch (networkErr: any) {
    if (timerId) clearTimeout(timerId);
    const isAborted = networkErr?.name === 'AbortError';
    const isCorsOrOffline = networkErr instanceof TypeError;
    return {
      success: false,
      networkError: true,
      timeout: isAborted,
      message: isAborted
        ? 'مهلت پاسخ‌گویی سرور به پایان رسید. اتصال اینترنت یا سرور کلودفلر را بررسی کنید.'
        : isCorsOrOffline
        ? isCloudflare
          ? 'خطای ارتباط با سرور Cloudflare Worker. اتصال اینترنت، آدرس Worker یا حجم درخواست را بررسی کنید.'
          : 'خطای ارتباط شبکه‌ای با سرور پایگاه داده.'
        : networkErr?.message || 'خطا در ارسال درخواست به سرور.',
    };
  }
  if (timerId) clearTimeout(timerId);

  const D1_QUOTA_USER_MSG =
    'سقف خواندن روزانه دیتابیس رایگان کلودفلر (D1) تکمیل شده است. لطفاً پس از ریست سهمیه روزانه (ساعت ۰۰:۰۰ UTC / ۰۳:۳۰ بامداد) یا ارتقای پلن D1 مجدداً تلاش کنید.';
  const D1_QUOTA_RE = /D1_ERROR|row read limit|exceeded D1/i;

  try {
    const parsed = JSON.parse(text);
    const rawMsg = String(parsed?.message || parsed?.error || '');
    if (parsed?.code === 'D1_QUOTA_EXCEEDED' || D1_QUOTA_RE.test(rawMsg)) {
      return {
        ...parsed,
        success: false,
        status: res.status || 503,
        code: 'D1_QUOTA_EXCEEDED',
        message: D1_QUOTA_USER_MSG,
      };
    }
    if (!res.ok && parsed && typeof parsed === 'object') {
      return { ...parsed, success: false, status: res.status };
    }
    return parsed;
  } catch {
    if (D1_QUOTA_RE.test(text)) {
      return {
        success: false,
        status: res.status || 503,
        code: 'D1_QUOTA_EXCEEDED',
        message: D1_QUOTA_USER_MSG,
      };
    }
    const isCfWorkerLimit = res.status === 503 || res.status === 500 || /Worker|exceeded|1102/i.test(text);
    return {
      success: false,
      status: res.status,
      message: isCfWorkerLimit
        ? `خطای سرور (کد ${res.status}): پردازش یا محدودیت منابع سرور کلودفلر رخ داد. لطفاً بخش‌های کوچک‌تر یا نسخه به‌روز Worker را بررسی کنید.`
        : `پاسخ نامعتبر از سرور دریافت شد (کد وضعیت ${res.status}).`,
    };
  }
}

async function callBackend(
  route: string,
  options: { method?: 'GET' | 'POST' | 'PUT' | 'DELETE'; body?: any; skipAuthRedirect?: boolean; timeoutMs?: number; retries?: number; compress?: boolean } = {}
): Promise<any> {
  const method = options.method || 'GET';
  const maxRetries = options.retries ?? (method === 'GET' ? 2 : 0);
  let lastRes: any;
  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    lastRes = await callBackendOnce(route, options);
    if (lastRes && lastRes.success !== false) return lastRes;
    if (lastRes?.code === 'D1_QUOTA_EXCEEDED') return lastRes;
    const retryable = Boolean(lastRes?.networkError || lastRes?.timeout || (lastRes?.status && lastRes.status >= 502));
    if (!retryable || attempt >= maxRetries) return lastRes;
    await new Promise((r) => setTimeout(r, 700 * (attempt + 1)));
  }
  return lastRes;
}

const PERSIAN_DIGIT_TEST_RE = /[۰-۹٠-٩]/;
const ASCII_CONVERT_KEYS = new Set([
  'employeeId', 'personnelCode', 'nationalId', 'shenasnamehNumber', 'phone',
  'birthDate', 'issueDate', 'hireDate', 'baseSalary', 'jobCode', 'positionCode',
  'personnelNationalId', 'period', 'yearMonthLabel', 'baseKaraneh', 'overtimeBonus',
  'deductions', 'finalKaraneh', 'score', 'performanceCoeff', 'netPayable',
  'totalBenefits', 'amount', 'previouslyTakenAmount', 'maxAllowedAmount',
  'startDate', 'endDate', 'machineCode', 'stoppedSince', 'estimatedReadyDate',
  'volumeValue', 'targetVolume', 'actualValue', 'previousValue',
]);

function compactRowForUpload(row: any): any {
  if (!row || typeof row !== 'object') return row;
  const out: Record<string, any> = {};
  for (const [k, v] of Object.entries(row)) {
    if (k.startsWith('ستون_')) continue;
    if (v === undefined || v === null) continue;
    if (typeof v === 'string') {
      const t = v.trim();
      if (!t) continue;
      out[k] = ASCII_CONVERT_KEYS.has(k) && PERSIAN_DIGIT_TEST_RE.test(t) ? toAsciiDigits(t) : t;
      continue;
    }
    out[k] = v;
  }
  return out;
}

function compactPayrollItemForUpload(item: any): any {
  if (!item || typeof item !== 'object') return item;
  const raw = item.rawFields;
  const base = compactRowForUpload(item);
  if (!raw || typeof raw !== 'object') return base;
  return { ...base, rawFields: compactRowForUpload(raw) };
}

function extractBatchOverlapKey(row: any): string {
  if (!row || typeof row !== 'object') return '';
  const code = row.personnelCode ?? row['كد پرسنلي'] ?? row['کد پرسنلی'] ?? row.machineCode ?? row.username ?? '';
  if (code === undefined || code === null || code === '') return '';
  return toAsciiDigits(String(code)).trim();
}

async function sendBatchInChunks(
  items: any[],
  chunkSize: number,
  sendChunk: (
    chunk: any[],
    chunkIndex: number,
    totalChunks: number,
    attemptMeta?: { retryCount: number; disableCompress: boolean }
  ) => Promise<any>,
  concurrency = 2
): Promise<any> {
  const nonEmptyItems = Array.isArray(items)
    ? items.filter((item) => item && typeof item === 'object' && Object.keys(item).length > 0)
    : [];
  if (nonEmptyItems.length === 0) {
    return { success: false, message: 'هیچ ردیف معتبری در فایل اکسل برای ثبت وجود ندارد.' };
  }

  const totalRows = nonEmptyItems.length;
  const initialChunkSize = Math.max(1, Math.min(chunkSize, totalRows));
  const minChunkSize = Math.min(initialChunkSize, 5);
  const maxConcurrency = Math.max(1, Math.min(4, concurrency));
  let totalInserted = 0;
  let totalUpdated = 0;
  let totalSkipped = 0;
  let totalSkippedUnit = 0;
  let totalMatched = 0;
  let totalUnmatched = 0;
  let totalAddedRelatives = 0;
  let processedRows = 0;
  let completedChunks = 0;
  let dispatchedChunks = 0;
  const failedRows = 0;
  let lastMessage = '';
  let lastFailureMessage = '';

  const isAuthErr = (r: any) => r?.status === 401 || r?.status === 403;
  const isRetryable = (r: any) =>
    !isAuthErr(r) &&
    (Boolean(r?.networkError) ||
      Boolean(r?.timeout) ||
      r?.status === 408 ||
      r?.status === 413 ||
      r?.status === 429 ||
      (typeof r?.status === 'number' && r.status >= 500 && r.status <= 504));

  activeBatchImportCount++;
  const initialTotalChunks = Math.ceil(totalRows / initialChunkSize);
  emitBatchImportProgress({
    active: true,
    processedRows: 0,
    totalRows,
    completedChunks: 0,
    totalChunks: initialTotalChunks,
    savedRows: 0,
    failedRows: 0,
  });

  try {
    interface BatchRange {
      start: number;
      end: number;
      retries: number;
      disableCompress?: boolean;
      notBefore?: number;
    }

    let nextCursor = 0;
    const pendingRanges: BatchRange[] = [];
    let currentChunkSize = initialChunkSize;
    let activeConcurrency = maxConcurrency;
    let successStreak = 0;
    let fatalFailure: any = null;
    const inFlightRanges = new Set<BatchRange>();
    const inFlightKeyCounts = new Map<string, number>();

    const getRangeKeys = (r: BatchRange): string[] => {
      const keys: string[] = [];
      for (let idx = r.start; idx < r.end; idx++) {
        const k = extractBatchOverlapKey(nonEmptyItems[idx]);
        if (k) keys.push(k);
      }
      return keys;
    };

    const hasKeyOverlap = (keys: string[]): boolean => {
      if (inFlightRanges.size === 0 || keys.length === 0) return false;
      for (let i = 0; i < keys.length; i++) {
        if ((inFlightKeyCounts.get(keys[i]) || 0) > 0) return true;
      }
      return false;
    };

    const acquireKeys = (keys: string[]) => {
      for (let i = 0; i < keys.length; i++) {
        inFlightKeyCounts.set(keys[i], (inFlightKeyCounts.get(keys[i]) || 0) + 1);
      }
    };

    const releaseKeys = (keys: string[]) => {
      for (let i = 0; i < keys.length; i++) {
        const next = (inFlightKeyCounts.get(keys[i]) || 1) - 1;
        if (next <= 0) inFlightKeyCounts.delete(keys[i]);
        else inFlightKeyCounts.set(keys[i], next);
      }
    };

    const estimateTotalChunks = () => {
      const remainingUnqueued = Math.max(0, totalRows - nextCursor);
      return Math.max(
        completedChunks + inFlightRanges.size + pendingRanges.length,
        completedChunks +
          inFlightRanges.size +
          pendingRanges.length +
          Math.ceil(remainingUnqueued / Math.max(1, currentChunkSize))
      );
    };

    const pickNextRange = (): { range: BatchRange; keys: string[]; waitMs: number } | null => {
      const now = Date.now();
      let minWaitMs = 0;

      for (let i = 0; i < pendingRanges.length; i++) {
        const cand = pendingRanges[i];
        if (cand.notBefore && cand.notBefore > now) {
          const w = cand.notBefore - now;
          if (minWaitMs === 0 || w < minWaitMs) minWaitMs = w;
          continue;
        }
        const keys = getRangeKeys(cand);
        if (!hasKeyOverlap(keys)) {
          pendingRanges.splice(i, 1);
          return { range: cand, keys, waitMs: 0 };
        }
      }

      if (minWaitMs > 0) {
        return { range: { start: 0, end: 0, retries: 0 }, keys: [], waitMs: minWaitMs };
      }

      if (nextCursor < totalRows) {
        const end = Math.min(totalRows, nextCursor + currentChunkSize);
        const cand: BatchRange = { start: nextCursor, end, retries: 0 };
        const keys = getRangeKeys(cand);
        if (!hasKeyOverlap(keys)) {
          nextCursor = end;
          return { range: cand, keys, waitMs: 0 };
        }
      }

      return null;
    };

    // Pipelined worker pool: keeps D1 busy smoothly with <= 2 concurrent writers and zero head-of-line stalls
    const runWorker = async (): Promise<void> => {
      while (!fatalFailure) {
        if (inFlightRanges.size >= activeConcurrency) {
          await new Promise((r) => setTimeout(r, 40));
          continue;
        }

        const picked = pickNextRange();
        if (!picked) {
          if (pendingRanges.length === 0 && nextCursor >= totalRows) {
            return;
          }
          await new Promise((r) => setTimeout(r, 45));
          continue;
        }

        if (picked.waitMs > 0) {
          await new Promise((r) => setTimeout(r, Math.min(picked.waitMs, 500)));
          continue;
        }

        const { range, keys } = picked;
        inFlightRanges.add(range);
        acquireKeys(keys);

        const slice = nonEmptyItems.slice(range.start, range.end);
        const estTotal = estimateTotalChunks();
        const chunkIdx = dispatchedChunks++;

        let res: any;
        try {
          res = await sendChunk(slice, chunkIdx, estTotal, {
            retryCount: range.retries,
            disableCompress: Boolean(range.disableCompress),
          });
        } catch (err: any) {
          res = { success: false, networkError: true, message: err?.message || 'خطای ارسال دسته' };
        } finally {
          inFlightRanges.delete(range);
          releaseKeys(keys);
        }

        if (fatalFailure) return;

        if (res && res.success) {
          const sliceLen = range.end - range.start;
          completedChunks++;
          processedRows += sliceLen;
          const d = res.data || {};
          totalInserted += Number(d.inserted ?? res.added ?? 0);
          totalUpdated += Number(d.updated ?? res.updated ?? 0);
          totalSkipped += Number(d.skipped || 0);
          totalSkippedUnit += Number(d.skippedUnit ?? res.skippedUnit ?? 0);
          totalMatched += Number(d.matched || 0);
          totalUnmatched += Number(d.unmatched || 0);
          totalAddedRelatives += Number(d.addedRelatives ?? res.addedRelatives ?? 0);
          if (res.message) lastMessage = res.message;

          successStreak++;
          if (activeConcurrency < maxConcurrency && successStreak >= 4) {
            activeConcurrency = Math.min(maxConcurrency, activeConcurrency + 1);
            successStreak = 0;
          }
          if (successStreak >= 6 && currentChunkSize < initialChunkSize) {
            currentChunkSize = Math.min(initialChunkSize, Math.round(currentChunkSize * 1.25));
            successStreak = 0;
          }

          const liveSaved =
            totalInserted + totalUpdated + (totalInserted + totalUpdated === 0 ? totalMatched + totalAddedRelatives : 0);
          emitBatchImportProgress({
            active: true,
            processedRows,
            totalRows,
            completedChunks,
            totalChunks: estimateTotalChunks(),
            savedRows: liveSaved,
            failedRows,
          });
          continue;
        }

        const savedSoFar = totalInserted + totalUpdated + totalMatched + totalAddedRelatives;

        if (isAuthErr(res)) {
          const baseMsg = res?.message || 'دسترسی یا نشست کاربری معتبر نیست.';
          const savedNote = savedSoFar > 0 ? ` (${savedSoFar} ردیف تا پیش از این مرحله ثبت شد)` : '';
          const progressNote = estTotal > 1 ? ` (توقف در دسته ${completedChunks + 1} از ${estTotal}${savedNote})` : '';
          fatalFailure = {
            success: false,
            message: `${baseMsg}${progressNote}`,
            data: { ...(res?.data || {}), partialSaved: savedSoFar },
          };
          return;
        }

        if (res?.message) lastFailureMessage = res.message;
        successStreak = 0;
        activeConcurrency = 1;
        const sliceLen = range.end - range.start;
        currentChunkSize = Math.max(minChunkSize, Math.floor(currentChunkSize / 2));

        // Split oversized or persistently failing batches cleanly down to smaller sub-chunks (even 1 row if needed)
        const nextRetry = range.retries + 1;
        const canSplitFurther = isRetryable(res) && (sliceLen > minChunkSize || (sliceLen > 1 && range.retries >= 2));

        if (canSplitFurther) {
          const splitTarget = sliceLen > minChunkSize ? Math.max(minChunkSize, Math.floor(sliceLen / 2)) : Math.max(1, Math.floor(sliceLen / 2));
          const backoffMs = Math.min(3500, 600 * nextRetry);
          const readyAt = Date.now() + backoffMs;
          const subRanges: BatchRange[] = [];
          for (let s = range.start; s < range.end; s += splitTarget) {
            subRanges.push({
              start: s,
              end: Math.min(range.end, s + splitTarget),
              retries: range.retries >= 2 ? range.retries : 0,
              disableCompress: range.disableCompress || range.retries >= 1,
              notBefore: readyAt,
            });
          }
          pendingRanges.unshift(...subRanges);
          emitBatchImportProgress({
            active: true,
            processedRows,
            totalRows,
            completedChunks,
            totalChunks: estimateTotalChunks(),
            savedRows: savedSoFar,
            failedRows,
          });
          continue;
        }

        if (isRetryable(res) && range.retries < 6) {
          const backoffMs = Math.min(6000, 700 * nextRetry);
          pendingRanges.unshift({
            start: range.start,
            end: range.end,
            retries: nextRetry,
            disableCompress: range.disableCompress || nextRetry >= 1,
            notBefore: Date.now() + backoffMs,
          });
          continue;
        }

        const baseMsg = lastFailureMessage || 'خطای ارتباط با سرور پایگاه داده.';
        const savedNote = savedSoFar > 0 ? ` (${savedSoFar} ردیف تا پیش از این مرحله ثبت شد)` : '';
        const progressNote = estTotal > 1 ? ` (توقف در دسته ${completedChunks + 1} از ${estTotal}${savedNote})` : '';
        fatalFailure = {
          success: false,
          message: `${baseMsg}${progressNote}`,
          data: { ...(res?.data || {}), partialSaved: savedSoFar },
        };
        return;
      }
    };

    const workerCount = Math.max(1, maxConcurrency);
    await Promise.all(Array.from({ length: workerCount }, () => runWorker()));
    if (fatalFailure) {
      return fatalFailure;
    }

    const totalChunks = completedChunks;

    const totalSaved = totalInserted + totalUpdated + totalMatched;
    if (totalSaved === 0 && (failedRows > 0 || totalSkippedUnit > 0)) {
      return {
        success: false,
        message:
          totalSkippedUnit > 0
            ? `هیچ ردیفی ثبت نشد؛ ${totalSkippedUnit} ردیف متعلق به واحد سازمانی غیرمجاز بود.`
            : lastFailureMessage || 'هیچ ردیفی در پایگاه داده ثبت نشد.',
      };
    }

    if (totalChunks === 1 && lastMessage && failedRows === 0) {
      return {
        success: true,
        message: lastMessage,
        data: {
          totalProcessed: totalRows,
          inserted: totalInserted,
          updated: totalUpdated,
          skipped: totalSkipped,
          matched: totalMatched,
          unmatched: totalUnmatched,
          addedRelatives: totalAddedRelatives,
          failedRows,
        },
      };
    }

    const parts: string[] = [];
    if (totalInserted > 0) parts.push(`${totalInserted} ردیف جدید`);
    if (totalUpdated > 0) parts.push(`${totalUpdated} ردیف به‌روزرسانی`);
    if (totalAddedRelatives > 0) parts.push(`${totalAddedRelatives} بستگان`);
    if (totalMatched > 0) parts.push(`${totalMatched} ردیف منطبق`);
    if (totalSkipped > 0) parts.push(`${totalSkipped} ردیف ردشده`);
    if (failedRows > 0) parts.push(`${failedRows} ردیف ناموفق`);
    const summaryMsg =
      parts.length > 0
        ? `بارگذاری اکسل انجام شد (${parts.join('، ')}).`
        : lastMessage || `تعداد ${totalRows} ردیف با موفقیت در پایگاه داده ثبت شد.`;

    return {
      success: true,
      message: summaryMsg,
      data: {
        totalProcessed: totalRows,
        inserted: totalInserted,
        updated: totalUpdated,
        skipped: totalSkipped,
        matched: totalMatched,
        unmatched: totalUnmatched,
        addedRelatives: totalAddedRelatives,
        failedRows,
      },
    };
  } finally {
    activeBatchImportCount = Math.max(0, activeBatchImportCount - 1);
    emitBatchImportProgress({
      active: false,
      processedRows,
      totalRows,
      completedChunks,
      totalChunks: Math.max(completedChunks, initialTotalChunks),
      savedRows: totalInserted + totalUpdated,
      failedRows,
    });
  }
}

function unwrapArrayResponse<T>(json: any, fallbackError: string): T[] {
  if (!json || json.success === false || !Array.isArray(json.data)) {
    throw new Error(json?.message || fallbackError);
  }
  return json.data as T[];
}

async function fetchPaginatedCloudflareList<T>(
  baseRoute: string,
  pageSize: number,
  fallbackError: string,
  startOffset = 0,
  initialItems: T[] = [],
  knownTotal?: number,
  options?: {
    concurrency?: number;
    timeoutMs?: number;
    retries?: number;
    minPageSize?: number;
    initialCursor?: number | null;
    onProgress?: (itemsSoFar: T[], total: number) => void;
  }
): Promise<T[]> {
  if (options && 'initialCursor' in options && options.initialCursor === null) {
    return [...initialItems];
  }

  const sep = baseRoute.includes('?') ? '&' : '?';
  const reqTimeout = options?.timeoutMs ?? 20000;
  const reqRetries = options?.retries ?? 1;
  const minPageSize = Math.max(5, options?.minPageSize ?? 15);
  let results = [...initialItems];

  const handleFatal = (res: any) => {
    if (res?.code === 'D1_QUOTA_EXCEEDED') {
      const qErr: any = new Error(res?.message || 'سقف خواندن روزانه دیتابیس کلودفلر تکمیل شده است.');
      qErr.code = 'D1_QUOTA_EXCEEDED';
      qErr.status = res?.status || 503;
      if (results.length > 0) qErr.partialItems = results;
      throw qErr;
    }
    if (res?.status === 401 || res?.status === 403) {
      const authErr: any = new Error(res?.message || 'عدم دسترسی به این بخش');
      authErr.status = res.status;
      throw authErr;
    }
  };

  const fetchCursorSlice = async (cursorVal: number, lim: number, retriesOverride?: number): Promise<{ items: T[]; raw: any }> => {
    const res = await callBackend(`${baseRoute}${sep}limit=${lim}&cursor=${cursorVal}`, {
      timeoutMs: reqTimeout,
      retries: retriesOverride ?? reqRetries,
    });
    handleFatal(res);
    const items = unwrapArrayResponse<T>(res, fallbackError);
    return { items, raw: res };
  };

  const fetchOffsetSlice = async (off: number, lim: number, retriesOverride?: number): Promise<{ items: T[]; raw: any }> => {
    const res = await callBackend(`${baseRoute}${sep}limit=${lim}&offset=${off}`, {
      timeoutMs: reqTimeout,
      retries: retriesOverride ?? reqRetries,
    });
    handleFatal(res);
    const items = unwrapArrayResponse<T>(res, fallbackError);
    return { items, raw: res };
  };

  // Prefer keyset cursor pagination when initialCursor is provided or starting at 0
  let cursor: number | null =
    options?.initialCursor !== undefined
      ? options.initialCursor
      : startOffset === 0
      ? 0
      : null;

  let legacyNextOffset = startOffset;
  let legacyTotal = knownTotal;
  let useLegacyOffset = false;

  if (cursor !== null) {
    let curSize = pageSize;
    while (cursor !== null) {
      let batch: { items: T[]; raw: any } | null = null;
      let lastErr: any = null;
      while (!batch) {
        try {
          const allowRetries = curSize <= minPageSize ? reqRetries : 0;
          batch = await fetchCursorSlice(cursor, curSize, allowRetries);
        } catch (err: any) {
          if (err?.status === 401 || err?.status === 403 || err?.code === 'D1_QUOTA_EXCEEDED') {
            throw err;
          }
          lastErr = err;
          if (curSize > minPageSize) {
            curSize = Math.max(minPageSize, Math.floor(curSize / 2));
          } else {
            break;
          }
        }
      }
      if (!batch) {
        if (results.length > 0 && lastErr && typeof lastErr === 'object') {
          lastErr.partialItems = results;
        }
        throw lastErr || new Error(fallbackError);
      }

      if (batch.items.length > 0) {
        results = results.concat(batch.items);
        const reportedTotal =
          typeof batch.raw?.total === 'number'
            ? batch.raw.total
            : knownTotal ?? results.length;
        options?.onProgress?.(results, reportedTotal);
      }

      if (batch.raw?.nextCursor !== undefined) {
        cursor = batch.raw?.hasMore && batch.items.length > 0 && batch.raw.nextCursor !== null
          ? Number(batch.raw.nextCursor)
          : null;
      } else {
        // Backward compatibility if connected to an older Worker without cursor support
        const resolvedLegacyTotal: number =
          typeof batch.raw?.total === 'number' ? batch.raw.total : knownTotal ?? results.length;
        legacyTotal = resolvedLegacyTotal;
        const moreLegacy =
          batch.raw?.hasMore !== undefined
            ? Boolean(batch.raw.hasMore)
            : batch.items.length === curSize && results.length < resolvedLegacyTotal;
        if (!moreLegacy || batch.items.length === 0) {
          return results;
        }
        legacyNextOffset = startOffset + batch.items.length;
        useLegacyOffset = true;
        break;
      }
    }
    if (!useLegacyOffset) {
      return results;
    }
  } else {
    useLegacyOffset = true;
  }

  // Legacy offset continuation fallback for older Worker deployments or resume without initialCursor
  const totalEst = legacyTotal ?? Number.MAX_SAFE_INTEGER;
  let curOffset = legacyNextOffset;
  let curSize = pageSize;
  while (curOffset < totalEst) {
    let batch: { items: T[]; raw: any } | null = null;
    let lastErr: any = null;
    while (!batch) {
      try {
        const allowRetries = curSize <= minPageSize ? reqRetries : 0;
        batch = await fetchOffsetSlice(curOffset, curSize, allowRetries);
      } catch (err: any) {
        if (err?.status === 401 || err?.status === 403 || err?.code === 'D1_QUOTA_EXCEEDED') {
          throw err;
        }
        lastErr = err;
        if (curSize > minPageSize) {
          curSize = Math.max(minPageSize, Math.floor(curSize / 2));
        } else {
          break;
        }
      }
    }
    if (!batch) {
      if (results.length > 0 && lastErr && typeof lastErr === 'object') {
        lastErr.partialItems = results;
      }
      throw lastErr || new Error(fallbackError);
    }
    if (batch.items.length === 0) break;
    results = results.concat(batch.items);
    const t = typeof batch.raw?.total === 'number' ? batch.raw.total : legacyTotal ?? results.length;
    options?.onProgress?.(results, t);
    const hasMore =
      batch.raw?.hasMore !== undefined
        ? Boolean(batch.raw.hasMore)
        : batch.items.length === curSize && results.length < t;
    if (!hasMore) break;
    curOffset += batch.items.length;
  }

  return results;
}

export const api = {
  detectEngine: detectStorageEngine,

  // Auth
  async login(username: string, password: string) {
    const engine = await detectStorageEngine();
    if (engine === 'indexeddb') return embeddedDb.login(username, password);
    return callBackend('/auth/login', {
      method: 'POST',
      body: { username, password },
      skipAuthRedirect: true,
      timeoutMs: 16000,
      retries: 1,
    });
  },

  async firebaseLogin(idToken: string) {
    const engine = await detectStorageEngine();
    if (engine === 'indexeddb') return embeddedDb.firebaseLogin(idToken);
    return callBackend('/auth/firebase-login', {
      method: 'POST',
      body: { idToken },
      skipAuthRedirect: true,
    });
  },

  async verifySession() {
    const engine = await detectStorageEngine();
    if (engine === 'indexeddb') return embeddedDb.verifySession();
    return callBackend('/auth/me');
  },

  async changeOwnPassword(currentPassword: string, newPassword: string) {
    const engine = await detectStorageEngine();
    if (engine === 'indexeddb') return embeddedDb.changeOwnPassword(currentPassword, newPassword);
    return callBackend('/auth/change-password', {
      method: 'POST',
      body: { currentPassword, newPassword },
    });
  },

  // Users
  async getUsers(): Promise<User[]> {
    const engine = await detectStorageEngine();
    if (engine === 'indexeddb') return embeddedDb.getUsers();
    const json = await callBackend('/users');
    return unwrapArrayResponse<User>(json, 'خطا در دریافت لیست کاربران');
  },

  async createUser(user: Partial<User> & { password?: string }) {
    const engine = await detectStorageEngine();
    if (engine === 'indexeddb') return embeddedDb.createUser(user);
    return callBackend('/users', { method: 'POST', body: user });
  },

  async updateUser(id: string, user: Partial<User> & { password?: string }) {
    const engine = await detectStorageEngine();
    if (engine === 'indexeddb') return embeddedDb.updateUser(id, user);
    return callBackend(`/users/${encodeURIComponent(id)}`, { method: 'PUT', body: user });
  },

  async deleteUser(id: string) {
    const engine = await detectStorageEngine();
    if (engine === 'indexeddb') return embeddedDb.deleteUser(id);
    return callBackend(`/users/${encodeURIComponent(id)}`, { method: 'DELETE' });
  },

  async batchImportUsers(items: any[]) {
    const engine = await detectStorageEngine();
    if (engine === 'indexeddb') return runEmbeddedBatchWithProgress(items, () => embeddedDb.batchImportUsers(items));
    return sendBatchInChunks(
      items,
      35,
      (chunk, _i, _t, meta) =>
        callBackend('/users/batch-import', {
          method: 'POST',
          body: buildFastBatchBody(engine, chunk),
          timeoutMs: 45000,
          compress: !meta?.disableCompress,
        }),
      2
    );
  },

  async batchDeleteUsers(ids: string[]) {
    const engine = await detectStorageEngine();
    if (engine === 'indexeddb') return embeddedDb.batchDeleteUsers(ids);
    return callBackend('/users/batch-delete', { method: 'POST', body: { ids } });
  },

  async deleteAllUsers() {
    const engine = await detectStorageEngine();
    if (engine === 'indexeddb') return embeddedDb.deleteAllUsers();
    return callBackend('/users/delete-all', { method: 'POST' });
  },

  // Personnel
  async getPersonnel(options?: {
    lite?: boolean;
    onProgress?: (itemsSoFar: Personnel[], total: number) => void;
  }): Promise<Personnel[]> {
    const engine = await detectStorageEngine();
    if (engine === 'indexeddb') return embeddedDb.getPersonnel();
    if (engine === 'cloudflare') {
      const route = options?.lite ? '/personnel?lite=1' : '/personnel';
      return fetchPaginatedCloudflareList<Personnel>(
        route,
        options?.lite ? 80 : 40,
        'خطا در دریافت اطلاعات پرسنل',
        0,
        [],
        undefined,
        {
          concurrency: 1,
          timeoutMs: options?.lite ? 16000 : 18000,
          retries: 1,
          minPageSize: options?.lite ? 10 : 8,
          onProgress: options?.onProgress,
        }
      );
    }
    const json = await callBackend('/personnel');
    return unwrapArrayResponse<Personnel>(json, 'خطا در دریافت اطلاعات پرسنل');
  },

  async createPersonnel(personnel: Partial<Personnel>) {
    const engine = await detectStorageEngine();
    if (engine === 'indexeddb') return embeddedDb.createPersonnel(personnel);
    return callBackend('/personnel', { method: 'POST', body: personnel });
  },

  async updatePersonnel(id: string, personnel: Partial<Personnel>) {
    const engine = await detectStorageEngine();
    if (engine === 'indexeddb') return embeddedDb.updatePersonnel(id, personnel);
    return callBackend(`/personnel/${encodeURIComponent(id)}`, { method: 'PUT', body: personnel });
  },

  async deletePersonnel(id: string) {
    const engine = await detectStorageEngine();
    if (engine === 'indexeddb') return embeddedDb.deletePersonnel(id);
    return callBackend(`/personnel/${encodeURIComponent(id)}`, { method: 'DELETE' });
  },

  async batchImportPersonnel(items: any[]) {
    const engine = await detectStorageEngine();
    if (engine === 'indexeddb') return runEmbeddedBatchWithProgress(items, () => embeddedDb.batchImportPersonnel(items));
    const compacted = Array.isArray(items) ? items.map(compactRowForUpload) : items;
    const totalCount = Array.isArray(compacted) ? compacted.length : 0;
    return sendBatchInChunks(
      compacted,
      50,
      (chunk, chunkIdx) =>
        callBackend('/personnel/batch-import', {
          method: 'POST',
          body: buildFastBatchBody(
            engine,
            chunk,
            chunkIdx === 0 ? { totalImportRows: totalCount } : { skipAudit: true }
          ),
          timeoutMs: 45000,
          compress: false,
        }),
      1
    );
  },

  async batchDeletePersonnel(ids: string[]) {
    const engine = await detectStorageEngine();
    if (engine === 'indexeddb') return embeddedDb.batchDeletePersonnel(ids);
    return callBackend('/personnel/batch-delete', { method: 'POST', body: { ids } });
  },

  async deleteAllPersonnel() {
    const engine = await detectStorageEngine();
    if (engine === 'indexeddb') return embeddedDb.deleteAllPersonnel();
    return callBackend('/personnel/delete-all', { method: 'POST' });
  },

  async batchImportRelatives(items: any[]) {
    const engine = await detectStorageEngine();
    if (engine === 'indexeddb') return runEmbeddedBatchWithProgress(items, () => embeddedDb.batchImportRelatives(items));
    const compacted = Array.isArray(items) ? items.map(compactRowForUpload) : items;
    return sendBatchInChunks(
      compacted,
      55,
      (chunk) =>
        callBackend('/personnel/relatives/batch-import', {
          method: 'POST',
          body: buildFastBatchBody(engine, chunk),
          timeoutMs: 45000,
          compress: false,
        }),
      1
    );
  },

  async deleteAllRelatives() {
    const engine = await detectStorageEngine();
    if (engine === 'indexeddb') return embeddedDb.deleteAllRelatives();
    return callBackend('/personnel/relatives/delete-all', { method: 'POST' });
  },

  // Karaneh
  async getKaraneh(period?: string): Promise<KaranehRecord[]> {
    const engine = await detectStorageEngine();
    if (engine === 'indexeddb') return embeddedDb.getKaraneh(period);
    const route = period ? `/karaneh?period=${encodeURIComponent(period)}` : '/karaneh';
    if (engine === 'cloudflare') {
      return fetchPaginatedCloudflareList<KaranehRecord>(route, 300, 'خطا در دریافت اطلاعات کارانه', 0, [], undefined, {
        timeoutMs: 16000,
        retries: 1,
        minPageSize: 40,
      });
    }
    const json = await callBackend(route);
    return unwrapArrayResponse<KaranehRecord>(json, 'خطا در دریافت اطلاعات کارانه');
  },

  async getKaranehComparison(currentPeriod: string, previousPeriod: string): Promise<{
    currentPeriod: string;
    previousPeriod: string;
    comparisonRows: KaranehComparisonRow[];
    summary: {
      totalEmployees: number;
      totalCurrent: number;
      totalPrevious: number;
      totalDiff: number;
      overallGrowthPercent: number;
      countIncreased: number;
      countDecreased: number;
      countUnchanged: number;
      countNew: number;
    };
  }> {
    const engine = await detectStorageEngine();
    if (engine === 'indexeddb') return embeddedDb.getKaranehComparison(currentPeriod, previousPeriod);
    const route = `/karaneh/comparison?currentPeriod=${encodeURIComponent(currentPeriod)}&previousPeriod=${encodeURIComponent(previousPeriod)}`;
    const json = await callBackend(route);
    return json.data;
  },

  async getKaranehUnitPersonnel(): Promise<Personnel[]> {
    const engine = await detectStorageEngine();
    if (engine === 'indexeddb') return embeddedDb.getKaranehUnitPersonnel();
    if (engine === 'cloudflare') {
      return fetchPaginatedCloudflareList<Personnel>('/karaneh/unit-personnel', 300, 'خطا در دریافت لیست پرسنل واحد');
    }
    const json = await callBackend('/karaneh/unit-personnel');
    return unwrapArrayResponse<Personnel>(json, 'خطا در دریافت لیست پرسنل واحد');
  },

  async saveKaraneh(record: Partial<KaranehRecord>) {
    const engine = await detectStorageEngine();
    if (engine === 'indexeddb') return embeddedDb.saveKaraneh(record);
    return callBackend('/karaneh', { method: 'POST', body: record });
  },

  async batchImportKaraneh(period: string, items: any[]) {
    const engine = await detectStorageEngine();
    if (engine === 'indexeddb') return runEmbeddedBatchWithProgress(items, () => embeddedDb.batchImportKaraneh(period, items));
    const compacted = Array.isArray(items) ? items.map(compactRowForUpload) : items;
    return sendBatchInChunks(
      compacted,
      220,
      (chunk, _i, _t, meta) =>
        callBackend('/karaneh/batch-import', {
          method: 'POST',
          body: buildFastBatchBody(engine, chunk, { period }),
          timeoutMs: 45000,
          compress: !meta?.disableCompress,
        }),
      2
    );
  },

  async submitKaraneh(period: string, department?: string) {
    const engine = await detectStorageEngine();
    if (engine === 'indexeddb') return embeddedDb.submitKaraneh(period, department);
    return callBackend('/karaneh/submit', { method: 'POST', body: { period, ...(department ? { department } : {}) } });
  },

  async reopenKaraneh(period: string, department?: string) {
    const engine = await detectStorageEngine();
    if (engine === 'indexeddb') return embeddedDb.reopenKaraneh(period, department);
    return callBackend('/karaneh/reopen', { method: 'POST', body: { period, ...(department ? { department } : {}) } });
  },

  async deleteKaraneh(id: string) {
    const engine = await detectStorageEngine();
    if (engine === 'indexeddb') return embeddedDb.deleteKaraneh(id);
    return callBackend(`/karaneh/${encodeURIComponent(id)}`, { method: 'DELETE' });
  },

  async batchDeleteKaraneh(ids: string[]) {
    const engine = await detectStorageEngine();
    if (engine === 'indexeddb') return embeddedDb.batchDeleteKaraneh(ids);
    return callBackend('/karaneh/batch-delete', { method: 'POST', body: { ids } });
  },

  async deleteAllKaraneh(period?: string, scope?: 'all' | 'submitted') {
    const engine = await detectStorageEngine();
    if (engine === 'indexeddb') return embeddedDb.deleteAllKaraneh(period, scope);
    return callBackend('/karaneh/delete-all', {
      method: 'POST',
      body: {
        ...(period ? { period } : {}),
        ...(scope ? { scope } : {}),
      },
    });
  },

  // Job Groups
  async getJobGroups(): Promise<JobGroup[]> {
    const engine = await detectStorageEngine();
    if (engine === 'indexeddb') return embeddedDb.getJobGroups();
    const json = await callBackend('/job-groups');
    return unwrapArrayResponse<JobGroup>(json, 'خطا در دریافت گروه‌های شغلی');
  },

  async createJobGroup(group: Partial<JobGroup>) {
    const engine = await detectStorageEngine();
    if (engine === 'indexeddb') return embeddedDb.createJobGroup(group);
    return callBackend('/job-groups', { method: 'POST', body: group });
  },

  async updateJobGroup(id: string, group: Partial<JobGroup>) {
    const engine = await detectStorageEngine();
    if (engine === 'indexeddb') return embeddedDb.updateJobGroup(id, group);
    return callBackend(`/job-groups/${encodeURIComponent(id)}`, { method: 'PUT', body: group });
  },

  async deleteJobGroup(id: string) {
    const engine = await detectStorageEngine();
    if (engine === 'indexeddb') return embeddedDb.deleteJobGroup(id);
    return callBackend(`/job-groups/${encodeURIComponent(id)}`, { method: 'DELETE' });
  },

  async batchDeleteJobGroups(ids: string[]) {
    const engine = await detectStorageEngine();
    if (engine === 'indexeddb') return embeddedDb.batchDeleteJobGroups(ids);
    return callBackend('/job-groups/batch-delete', { method: 'POST', body: { ids } });
  },

  async deleteAllJobGroups() {
    const engine = await detectStorageEngine();
    if (engine === 'indexeddb') return embeddedDb.deleteAllJobGroups();
    return callBackend('/job-groups/delete-all', { method: 'POST' });
  },

  // Job Classifications (18-column table)
  async getJobClassifications(): Promise<JobClassificationRecord[]> {
    const engine = await detectStorageEngine();
    if (engine === 'indexeddb') return embeddedDb.getJobClassifications();
    if (engine === 'cloudflare') {
      return fetchPaginatedCloudflareList<JobClassificationRecord>('/job-classifications', 300, 'خطا در دریافت طبقه‌بندی مشاغل');
    }
    const json = await callBackend('/job-classifications');
    return unwrapArrayResponse<JobClassificationRecord>(json, 'خطا در دریافت طبقه‌بندی مشاغل');
  },

  async createJobClassification(record: Partial<JobClassificationRecord>) {
    const engine = await detectStorageEngine();
    if (engine === 'indexeddb') return embeddedDb.createJobClassification(record);
    return callBackend('/job-classifications', { method: 'POST', body: record });
  },

  async updateJobClassification(id: string, record: Partial<JobClassificationRecord>) {
    const engine = await detectStorageEngine();
    if (engine === 'indexeddb') return embeddedDb.updateJobClassification(id, record);
    return callBackend(`/job-classifications/${encodeURIComponent(id)}`, { method: 'PUT', body: record });
  },

  async deleteJobClassification(id: string) {
    const engine = await detectStorageEngine();
    if (engine === 'indexeddb') return embeddedDb.deleteJobClassification(id);
    return callBackend(`/job-classifications/${encodeURIComponent(id)}`, { method: 'DELETE' });
  },

  async batchImportJobClassifications(items: any[]) {
    const engine = await detectStorageEngine();
    if (engine === 'indexeddb') return runEmbeddedBatchWithProgress(items, () => embeddedDb.batchImportJobClassifications(items));
    const compacted = Array.isArray(items) ? items.map(compactRowForUpload) : items;
    return sendBatchInChunks(
      compacted,
      200,
      (chunk, _i, _t, meta) =>
        callBackend('/job-classifications/batch-import', {
          method: 'POST',
          body: buildFastBatchBody(engine, chunk),
          timeoutMs: 45000,
          compress: !meta?.disableCompress,
        }),
      2
    );
  },

  async batchDeleteJobClassifications(ids: string[]) {
    const engine = await detectStorageEngine();
    if (engine === 'indexeddb') return embeddedDb.batchDeleteJobClassifications(ids);
    return callBackend('/job-classifications/batch-delete', { method: 'POST', body: { ids } });
  },

  async deleteAllJobClassifications() {
    const engine = await detectStorageEngine();
    if (engine === 'indexeddb') return embeddedDb.deleteAllJobClassifications();
    return callBackend('/job-classifications/delete-all', { method: 'POST' });
  },

  // Commitments
  async getCommitmentsPersonnel(): Promise<Personnel[]> {
    const engine = await detectStorageEngine();
    if (engine === 'indexeddb') return embeddedDb.getCommitmentsPersonnel();
    if (engine === 'cloudflare') {
      return fetchPaginatedCloudflareList<Personnel>(
        '/commitments/personnel',
        300,
        'خطا در دریافت لیست پرسنل از پرونده پرسنلی'
      );
    }
    const json = await callBackend('/commitments/personnel');
    return unwrapArrayResponse<Personnel>(json, 'خطا در دریافت لیست پرسنل از پرونده پرسنلی');
  },

  async getCommitments(): Promise<PersonnelCommitment[]> {
    const engine = await detectStorageEngine();
    if (engine === 'indexeddb') return embeddedDb.getCommitments();
    if (engine === 'cloudflare') {
      return fetchPaginatedCloudflareList<PersonnelCommitment>('/commitments', 300, 'خطا در دریافت تعهدات پرسنلی');
    }
    const json = await callBackend('/commitments');
    return unwrapArrayResponse<PersonnelCommitment>(json, 'خطا در دریافت تعهدات پرسنلی');
  },

  async createCommitment(commitment: Partial<PersonnelCommitment>) {
    const engine = await detectStorageEngine();
    if (engine === 'indexeddb') return embeddedDb.createCommitment(commitment);
    return callBackend('/commitments', { method: 'POST', body: commitment });
  },

  async updateCommitment(id: string, commitment: Partial<PersonnelCommitment>) {
    const engine = await detectStorageEngine();
    if (engine === 'indexeddb') return embeddedDb.updateCommitment(id, commitment);
    return callBackend(`/commitments/${encodeURIComponent(id)}`, { method: 'PUT', body: commitment });
  },

  async deleteCommitment(id: string) {
    const engine = await detectStorageEngine();
    if (engine === 'indexeddb') return embeddedDb.deleteCommitment(id);
    return callBackend(`/commitments/${encodeURIComponent(id)}`, { method: 'DELETE' });
  },

  async batchImportCommitments(items: any[]) {
    const engine = await detectStorageEngine();
    if (engine === 'indexeddb') return runEmbeddedBatchWithProgress(items, () => embeddedDb.batchImportCommitments(items));
    const compacted = Array.isArray(items) ? items.map(compactRowForUpload) : items;
    return sendBatchInChunks(
      compacted,
      220,
      (chunk, _i, _t, meta) =>
        callBackend('/commitments/batch-import', {
          method: 'POST',
          body: buildFastBatchBody(engine, chunk),
          timeoutMs: 45000,
          compress: !meta?.disableCompress,
        }),
      2
    );
  },

  async batchDeleteCommitments(ids: string[]) {
    const engine = await detectStorageEngine();
    if (engine === 'indexeddb') return embeddedDb.batchDeleteCommitments(ids);
    return callBackend('/commitments/batch-delete', { method: 'POST', body: { ids } });
  },

  async deleteAllCommitments() {
    const engine = await detectStorageEngine();
    if (engine === 'indexeddb') return embeddedDb.deleteAllCommitments();
    return callBackend('/commitments/delete-all', { method: 'POST' });
  },

  // Payroll (حقوق و دستمزد)
  async getPayroll(
    period?: string,
    options?: { lite?: boolean; onProgress?: (itemsSoFar: PayrollRecord[], total: number) => void }
  ): Promise<PayrollRecord[]> {
    const engine = await detectStorageEngine();
    if (engine === 'indexeddb') return embeddedDb.getPayroll(period);
    const params = new URLSearchParams();
    if (period) params.set('period', period);
    if (options?.lite && engine === 'cloudflare') params.set('lite', '1');
    const qs = params.toString();
    const route = qs ? `/payroll?${qs}` : '/payroll';
    if (engine === 'cloudflare') {
      return fetchPaginatedCloudflareList<PayrollRecord>(
        route,
        options?.lite ? 340 : 140,
        'خطا در دریافت لیست حقوق و دستمزد',
        0,
        [],
        undefined,
        {
          concurrency: 2,
          timeoutMs: 42000,
          retries: 3,
          onProgress: options?.onProgress,
        }
      );
    }
    const json = await callBackend(route, { timeoutMs: 35000 });
    return unwrapArrayResponse<PayrollRecord>(json, 'خطا در دریافت لیست حقوق و دستمزد');
  },

  async batchImportPayroll(period: string, items: any[], useRowYearMonth = true) {
    const engine = await detectStorageEngine();
    if (engine === 'indexeddb') return runEmbeddedBatchWithProgress(items, () => embeddedDb.batchImportPayroll(period, items, useRowYearMonth));
    const compacted = Array.isArray(items) ? items.map(compactPayrollItemForUpload) : items;
    return sendBatchInChunks(
      compacted,
      100,
      (chunk, _i, _t, meta) =>
        callBackend('/payroll/batch-import', {
          method: 'POST',
          body: buildFastBatchBody(engine, chunk, { period, useRowYearMonth }),
          timeoutMs: 55000,
          compress: !meta?.disableCompress,
        }),
      2
    );
  },

  async deletePayrollRecord(id: string) {
    const engine = await detectStorageEngine();
    if (engine === 'indexeddb') return embeddedDb.deletePayrollRecord(id);
    return callBackend(`/payroll/${encodeURIComponent(id)}`, { method: 'DELETE' });
  },

  async deletePayrollPeriod(period: string) {
    const engine = await detectStorageEngine();
    if (engine === 'indexeddb') return embeddedDb.deletePayrollPeriod(period);
    return callBackend(`/payroll/by-period/${encodeURIComponent(period)}`, { method: 'DELETE' });
  },

  async batchDeletePayroll(ids: string[]) {
    const engine = await detectStorageEngine();
    if (engine === 'indexeddb') return embeddedDb.batchDeletePayroll(ids);
    return callBackend('/payroll/batch-delete', { method: 'POST', body: { ids } });
  },

  async deleteAllPayroll() {
    const engine = await detectStorageEngine();
    if (engine === 'indexeddb') return embeddedDb.deleteAllPayroll();
    return callBackend('/payroll/delete-all', { method: 'POST' });
  },

  // Mining Volumes & Workshop Machinery (داشبورد راهبردی مدیرعامل)
  async getMiningVolumes(period?: string): Promise<MiningVolumeRecord[]> {
    const engine = await detectStorageEngine();
    if (engine === 'indexeddb') return embeddedDb.getMiningVolumes(period);
    const route = period ? `/mining-volumes?period=${encodeURIComponent(period)}` : '/mining-volumes';
    const json = await callBackend(route);
    return unwrapArrayResponse<MiningVolumeRecord>(json, 'خطا در دریافت آمار تولید معدن');
  },

  async saveMiningVolume(record: Partial<MiningVolumeRecord>) {
    const engine = await detectStorageEngine();
    if (engine === 'indexeddb') return embeddedDb.saveMiningVolume(record);
    return callBackend('/mining-volumes', { method: 'POST', body: record });
  },

  async batchImportMiningVolumes(items: any[]) {
    const engine = await detectStorageEngine();
    if (engine === 'indexeddb') return runEmbeddedBatchWithProgress(items, () => embeddedDb.batchImportMiningVolumes(items));
    const compacted = Array.isArray(items) ? items.map(compactRowForUpload) : items;
    return sendBatchInChunks(
      compacted,
      200,
      (chunk, _i, _t, meta) =>
        callBackend('/mining-volumes/batch-import', {
          method: 'POST',
          body: buildFastBatchBody(engine, chunk),
          timeoutMs: 45000,
          compress: !meta?.disableCompress,
        }),
      2
    );
  },

  async deleteMiningVolume(id: string) {
    const engine = await detectStorageEngine();
    if (engine === 'indexeddb') return embeddedDb.deleteMiningVolume(id);
    return callBackend(`/mining-volumes/${encodeURIComponent(id)}`, { method: 'DELETE' });
  },

  async batchDeleteMiningVolumes(ids: string[]) {
    const engine = await detectStorageEngine();
    if (engine === 'indexeddb') return embeddedDb.batchDeleteMiningVolumes(ids);
    return callBackend('/mining-volumes/batch-delete', { method: 'POST', body: { ids } });
  },

  async deleteAllMiningVolumes() {
    const engine = await detectStorageEngine();
    if (engine === 'indexeddb') return embeddedDb.deleteAllMiningVolumes();
    return callBackend('/mining-volumes/delete-all', { method: 'POST' });
  },

  async getMiningMachinery(): Promise<MiningMachineryRecord[]> {
    const engine = await detectStorageEngine();
    if (engine === 'indexeddb') return embeddedDb.getMiningMachinery();
    const json = await callBackend('/mining-machinery');
    return unwrapArrayResponse<MiningMachineryRecord>(json, 'خطا در دریافت وضعیت ماشین‌آلات');
  },

  async saveMiningMachinery(record: Partial<MiningMachineryRecord>) {
    const engine = await detectStorageEngine();
    if (engine === 'indexeddb') return embeddedDb.saveMiningMachinery(record);
    return callBackend('/mining-machinery', { method: 'POST', body: record });
  },

  async batchImportMiningMachinery(items: any[]) {
    const engine = await detectStorageEngine();
    if (engine === 'indexeddb') return runEmbeddedBatchWithProgress(items, () => embeddedDb.batchImportMiningMachinery(items));
    const compacted = Array.isArray(items) ? items.map(compactRowForUpload) : items;
    return sendBatchInChunks(
      compacted,
      200,
      (chunk, _i, _t, meta) =>
        callBackend('/mining-machinery/batch-import', {
          method: 'POST',
          body: buildFastBatchBody(engine, chunk),
          timeoutMs: 45000,
          compress: !meta?.disableCompress,
        }),
      2
    );
  },

  async deleteMiningMachinery(id: string) {
    const engine = await detectStorageEngine();
    if (engine === 'indexeddb') return embeddedDb.deleteMiningMachinery(id);
    return callBackend(`/mining-machinery/${encodeURIComponent(id)}`, { method: 'DELETE' });
  },

  async batchDeleteMiningMachinery(ids: string[]) {
    const engine = await detectStorageEngine();
    if (engine === 'indexeddb') return embeddedDb.batchDeleteMiningMachinery(ids);
    return callBackend('/mining-machinery/batch-delete', { method: 'POST', body: { ids } });
  },

  async deleteAllMiningMachinery() {
    const engine = await detectStorageEngine();
    if (engine === 'indexeddb') return embeddedDb.deleteAllMiningMachinery();
    return callBackend('/mining-machinery/delete-all', { method: 'POST' });
  },

  // Per-Unit Operational Reports & Excel Uploads
  async getUnitReports(period?: string, unitName?: string): Promise<UnitOperationalReport[]> {
    const engine = await detectStorageEngine();
    if (engine === 'indexeddb') return embeddedDb.getUnitReports(period, unitName);
    const params = new URLSearchParams();
    if (period) params.set('period', period);
    if (unitName) params.set('unitName', unitName);
    const qs = params.toString();
    const route = qs ? `/unit-reports?${qs}` : '/unit-reports';
    if (engine === 'cloudflare') {
      return fetchPaginatedCloudflareList<UnitOperationalReport>(route, 300, 'خطا در دریافت گزارش واحدها');
    }
    const json = await callBackend(route);
    return unwrapArrayResponse<UnitOperationalReport>(json, 'خطا در دریافت گزارش واحدها');
  },

  async saveUnitReport(record: Partial<UnitOperationalReport>) {
    const engine = await detectStorageEngine();
    if (engine === 'indexeddb') return embeddedDb.saveUnitReport(record);
    return callBackend('/unit-reports', { method: 'POST', body: record });
  },

  async batchImportUnitReports(payload: { unitName?: string; period?: string; reportCategory?: string; items: any[] }) {
    const engine = await detectStorageEngine();
    if (engine === 'indexeddb') return runEmbeddedBatchWithProgress(payload?.items || [], () => embeddedDb.batchImportUnitReports(payload));
    const items = Array.isArray(payload?.items) ? payload.items.map(compactRowForUpload) : [];
    const { items: _ignored, ...extra } = payload || {};
    return sendBatchInChunks(
      items,
      180,
      (chunk, _i, _t, meta) =>
        callBackend('/unit-reports/batch-import', {
          method: 'POST',
          body: buildFastBatchBody(engine, chunk, extra),
          timeoutMs: 45000,
          compress: !meta?.disableCompress,
        }),
      2
    );
  },

  async deleteUnitReport(id: string) {
    const engine = await detectStorageEngine();
    if (engine === 'indexeddb') return embeddedDb.deleteUnitReport(id);
    return callBackend(`/unit-reports/${encodeURIComponent(id)}`, { method: 'DELETE' });
  },

  async batchDeleteUnitReports(ids: string[]) {
    const engine = await detectStorageEngine();
    if (engine === 'indexeddb') return embeddedDb.batchDeleteUnitReports(ids);
    return callBackend('/unit-reports/batch-delete', { method: 'POST', body: { ids } });
  },

  async deleteAllUnitReports() {
    const engine = await detectStorageEngine();
    if (engine === 'indexeddb') return embeddedDb.deleteAllUnitReports();
    return callBackend('/unit-reports/delete-all', { method: 'POST' });
  },

  // Database status, fast single-request bootstrap & real-time sync version
  async getSyncVersion(): Promise<{ syncVersion: string; lastSaved?: string } | null> {
    const engine = await detectStorageEngine();
    if (engine === 'indexeddb') return null;
    if (engine === 'cloudflare') {
      const cfUrl = getCloudflareApiUrl();
      const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
      const timer = controller ? setTimeout(() => controller.abort(), 10000) : null;
      try {
        const res = await fetch(`${cfUrl}/api/sync-version`, {
          method: 'GET',
          headers: getHeaders(false),
          cache: 'no-store',
          ...(controller ? { signal: controller.signal } : {}),
        });
        if (timer) clearTimeout(timer);
        const text = await res.text().catch(() => '');
        let json: any = null;
        try {
          json = text ? JSON.parse(text) : null;
        } catch {
          json = null;
        }
        if (
          res.status === 503 ||
          json?.code === 'D1_QUOTA_EXCEEDED' ||
          /D1_ERROR|row read limit|exceeded D1/i.test(String(json?.message || text))
        ) {
          const quotaErr: any = new Error(
            'سقف خواندن روزانه دیتابیس رایگان کلودفلر (D1) تکمیل شده است. لطفاً پس از ریست سهمیه روزانه (ساعت ۰۰:۰۰ UTC / ۰۳:۳۰ بامداد) یا ارتقای پلن D1 مجدداً تلاش کنید.'
          );
          quotaErr.code = 'D1_QUOTA_EXCEEDED';
          quotaErr.status = res.status || 503;
          throw quotaErr;
        }
        if (res.ok && json?.success && json?.data?.syncVersion) {
          return {
            syncVersion: String(json.data.syncVersion),
            lastSaved: json.data.lastSaved,
          };
        }
        if (res.status === 404) {
          // Fallback to /health on older Worker deployments
          const hController = typeof AbortController !== 'undefined' ? new AbortController() : null;
          const hTimer = hController ? setTimeout(() => hController.abort(), 8000) : null;
          try {
            const hRes = await fetch(`${cfUrl}/api/health`, {
              cache: 'no-store',
              ...(hController ? { signal: hController.signal } : {}),
            });
            const hJson: any = await hRes.json().catch(() => null);
            if (hJson?.syncVersion) {
              return { syncVersion: String(hJson.syncVersion) };
            }
          } finally {
            if (hTimer) clearTimeout(hTimer);
          }
        }
      } catch (err: any) {
        if (timer) clearTimeout(timer);
        if (err?.code === 'D1_QUOTA_EXCEEDED') throw err;
        return null;
      }
    }
    return null;
  },

  async getBootstrapData(options?: {
    lite?: boolean;
    priorityDomain?: string;
    onFirstPaint?: (bundle: {
      personnel: Personnel[];
      karaneh: KaranehRecord[];
      karanehPersonnel?: Personnel[];
      payroll: PayrollRecord[];
      jobGroups: JobGroup[];
      jobClassifications: JobClassificationRecord[];
      commitments: PersonnelCommitment[];
      miningVolumes: MiningVolumeRecord[];
      miningMachinery: MiningMachineryRecord[];
      unitReports: UnitOperationalReport[];
      users: User[];
      dbStatus: DatabaseStatus | null;
      syncVersion?: string;
      isLite?: boolean;
      partialErrors?: string[];
      failedDomains?: string[];
    }) => void;
    onDomainProgress?: (
      domain: 'personnel' | 'karaneh' | 'payroll' | 'jobClassifications' | 'commitments' | 'unitReports',
      items: any[],
      isComplete: boolean
    ) => void;
  }): Promise<{
    personnel: Personnel[];
    karaneh: KaranehRecord[];
    karanehPersonnel?: Personnel[];
    payroll: PayrollRecord[];
    jobGroups: JobGroup[];
    jobClassifications: JobClassificationRecord[];
    commitments: PersonnelCommitment[];
    miningVolumes: MiningVolumeRecord[];
    miningMachinery: MiningMachineryRecord[];
    unitReports: UnitOperationalReport[];
    users: User[];
    dbStatus: DatabaseStatus | null;
    syncVersion?: string;
    isLite?: boolean;
    partialErrors?: string[];
    failedDomains?: string[];
  }> {
    const engine = await detectStorageEngine();
    const wantLite = Boolean(options?.lite);
    const pri = options?.priorityDomain || '';

    if (engine === 'cloudflare') {
      const bootParams: string[] = [];
      if (wantLite) bootParams.push('lite=1');
      if (pri) bootParams.push(`priority=${encodeURIComponent(pri)}`);
      const bootRoute = bootParams.length > 0 ? `/bootstrap?${bootParams.join('&')}` : '/bootstrap';

      const json = await callBackend(bootRoute, {
        timeoutMs: wantLite ? 12000 : 30000,
        retries: wantLite ? 0 : 1,
      });

      let d: any = null;
      const partialErrors: string[] = [];
      const failedDomains = new Set<string>();
      let deferSecondaryFallback = false;
      let fallbackScope: {
        can: (section: string, action?: string) => boolean;
        canKaranehAny: boolean;
        canMiningAny: boolean;
      } | null = null;

      if (json?.success && json?.data) {
        d = json.data;
      } else if (json?.code === 'D1_QUOTA_EXCEEDED') {
        const quotaErr: any = new Error(json?.message || 'سقف خواندن روزانه دیتابیس رایگان کلودفلر تکمیل شده است.');
        quotaErr.code = 'D1_QUOTA_EXCEEDED';
        quotaErr.status = json?.status || 503;
        throw quotaErr;
      } else if (json?.status === 401 || json?.status === 403) {
        throw new Error(json?.message || 'نشست کاربری معتبر نیست.');
      } else if (json?.status !== 404) {
        let storedUser: any = null;
        try {
          const rawUser = localStorage.getItem('hr_current_user');
          if (rawUser) storedUser = JSON.parse(rawUser);
        } catch {
          storedUser = null;
        }
        const isSuper = Boolean(storedUser && (storedUser.role === 'super_admin' || storedUser.username === 'javadabadiyan'));
        const isCeoOrSuper = isSuper || isCeoExecutiveUser(storedUser);
        const perms = storedUser ? normalizePermissions(storedUser.permissions) : null;
        const isHrMgr = Boolean(perms?.hrManager?.view);
        const can = (section: string, action = 'view') => {
          if (!perms) return true;
          if (isCeoOrSuper) return true;
          if (isHrMgr && action === 'view' && ['personnel', 'karaneh', 'finalKaraneh', 'jobGroups', 'commitments', 'payroll'].includes(section)) {
            return true;
          }
          return Boolean((perms as any)?.[section]?.[action]);
        };
        const canKaranehAny = can('karaneh', 'view') || can('finalKaraneh', 'view');
        const canMiningAny = can('ceoDashboard', 'view') || can('unitOperations', 'view');
        fallbackScope = { can, canKaranehAny, canMiningAny };
        const emptyOk = () => Promise.resolve({ success: true, data: [], total: 0 });
        const fbPriorityOpts = { timeoutMs: 16000, retries: 1 };
        const fbFastOpts = { timeoutMs: 14000, retries: 0 };
        const okVal = (r: PromiseSettledResult<any>) =>
          r.status === 'fulfilled' && r.value && r.value.success !== false ? r.value : null;

        const isKaranehPriority = (pri === 'karaneh' || pri === 'final-karaneh') && canKaranehAny;

        if (isKaranehPriority) {
          // Priority fast-path for Karaneh / Final Karaneh: paint immediately as soon as Karaneh slice + unit-personnel arrive
          deferSecondaryFallback = true;
          let [kRes, sRes, kpRes] = await Promise.allSettled([
            callBackend('/karaneh?limit=250&cursor=0', fbPriorityOpts),
            callBackend('/database/status', fbFastOpts),
            callBackend('/karaneh/unit-personnel?limit=300&cursor=0', fbFastOpts),
          ]);
          if (!okVal(kRes)) {
            kRes = (await Promise.allSettled([callBackend('/karaneh?limit=80&cursor=0', fbPriorityOpts)]))[0];
          }

          const kOk = okVal(kRes);
          const sOk = okVal(sRes);
          const kpOk = okVal(kpRes);

          if (!kOk && !sOk && !kpOk) {
            // Still try continuing with deferred secondary tables before failing completely
            deferSecondaryFallback = false;
          } else {
            if (!kOk) {
              partialErrors.push('خطا در دریافت لیست کارانه');
              failedDomains.add('karaneh');
            }
            const statusData = sOk?.data || null;
            const initialKaraneh = Array.isArray(kOk?.data) ? kOk.data : [];
            const karanehNextCursor =
              kOk?.nextCursor !== undefined
                ? kOk.hasMore && initialKaraneh.length > 0 && kOk.nextCursor !== null
                  ? Number(kOk.nextCursor)
                  : null
                : undefined;

            d = {
              personnel: [],
              karaneh: initialKaraneh,
              karanehPersonnel: Array.isArray(kpOk?.data) ? kpOk.data : [],
              payroll: [],
              jobGroups: [],
              jobClassifications: [],
              commitments: [],
              miningVolumes: [],
              miningMachinery: [],
              unitReports: [],
              users: [],
              dbStatus: statusData,
              syncVersion: statusData?.syncVersion,
              lite: wantLite,
              cursors: {
                personnel: can('personnel') ? 0 : null,
                karaneh: karanehNextCursor !== undefined ? karanehNextCursor : undefined,
                payroll: null,
                jobClassifications: can('jobGroups') ? 0 : null,
                commitments: can('commitments') ? 0 : null,
                unitReports: canMiningAny ? 0 : null,
              },
              personnelTotal: can('personnel') ? Number(statusData?.totalPersonnel ?? 0) : 0,
              karanehTotal: Number(
                kOk?.total ?? statusData?.totalKaranehRecords ?? (kOk?.hasMore ? initialKaraneh.length + 1 : initialKaraneh.length)
              ),
              payrollTotal: 0,
              jobClassificationsTotal: can('jobGroups') ? Number(statusData?.totalJobClassifications ?? 0) : 0,
              commitmentsTotal: can('commitments') ? Number(statusData?.totalCommitments ?? 0) : 0,
              unitReportsTotal: canMiningAny ? Number(statusData?.totalUnitReports ?? 0) : 0,
            };
          }
        }

        if (!d) {
          const [sRes, pRes, kRes] = await Promise.allSettled([
            callBackend('/database/status', fbFastOpts),
            can('personnel') ? callBackend('/personnel?lite=1&limit=40&cursor=0', fbPriorityOpts) : emptyOk(),
            canKaranehAny ? callBackend('/karaneh?limit=200&cursor=0', fbPriorityOpts) : emptyOk(),
          ]);
          const kpRes: PromiseSettledResult<any> = { status: 'fulfilled', value: { success: true, data: [], total: 0 } };
          const [jgRes, jcRes, cRes, uRes] = await Promise.allSettled([
            can('jobGroups') ? callBackend('/job-groups', fbFastOpts) : emptyOk(),
            can('jobGroups') ? callBackend('/job-classifications?limit=80&cursor=0', fbFastOpts) : emptyOk(),
            can('commitments') ? callBackend('/commitments?limit=80&cursor=0', fbFastOpts) : emptyOk(),
            can('users') ? callBackend('/users', fbFastOpts) : emptyOk(),
          ]);
          const [mvRes, mmRes, urRes] = await Promise.allSettled([
            canMiningAny ? callBackend('/mining-volumes', fbFastOpts) : emptyOk(),
            canMiningAny ? callBackend('/mining-machinery', fbFastOpts) : emptyOk(),
            canMiningAny ? callBackend('/unit-reports?limit=80&cursor=0', fbFastOpts) : emptyOk(),
          ]);

          const sOk = okVal(sRes);
          const pOk = okVal(pRes);
          const kOk = okVal(kRes);
          const kpOk = okVal(kpRes);
          const jgOk = okVal(jgRes);
          const jcOk = okVal(jcRes);
          const cOk = okVal(cRes);
          const mvOk = okVal(mvRes);
          const mmOk = okVal(mmRes);
          const urOk = okVal(urRes);
          const uOk = okVal(uRes);

          const anyOk = Boolean(sOk || pOk || kOk || jgOk || jcOk || cOk || mvOk || mmOk || urOk || uOk);
          if (!anyOk) {
            throw new Error(json?.message || 'خطا در اتصال به سرور کلودفلر');
          }

          if (!pOk && can('personnel')) {
            partialErrors.push('خطا در دریافت لیست پرسنل');
            failedDomains.add('personnel');
          }
          if (!kOk && canKaranehAny) {
            partialErrors.push('خطا در دریافت لیست کارانه');
            failedDomains.add('karaneh');
          }

          const statusData = sOk?.data || null;
          const pDataArr = Array.isArray(pOk?.data) ? pOk.data : [];
          const kDataArr = Array.isArray(kOk?.data) ? kOk.data : [];
          const jcDataArr = Array.isArray(jcOk?.data) ? jcOk.data : [];
          const cDataArr = Array.isArray(cOk?.data) ? cOk.data : [];
          const urDataArr = Array.isArray(urOk?.data) ? urOk.data : [];

          d = {
            personnel: pDataArr,
            karaneh: kDataArr,
            karanehPersonnel: Array.isArray(kpOk?.data) ? kpOk.data : [],
            payroll: [],
            jobGroups: Array.isArray(jgOk?.data) ? jgOk.data : [],
            jobClassifications: jcDataArr,
            commitments: cDataArr,
            miningVolumes: Array.isArray(mvOk?.data) ? mvOk.data : [],
            miningMachinery: Array.isArray(mmOk?.data) ? mmOk.data : [],
            unitReports: urDataArr,
            users: Array.isArray(uOk?.data) ? uOk.data : [],
            dbStatus: statusData,
            syncVersion: statusData?.syncVersion,
            lite: wantLite,
            cursors: {
              personnel: pOk ? (pOk.hasMore && pOk.nextCursor != null ? Number(pOk.nextCursor) : pOk.nextCursor === null ? null : undefined) : can('personnel') ? 0 : null,
              karaneh: kOk ? (kOk.hasMore && kOk.nextCursor != null ? Number(kOk.nextCursor) : kOk.nextCursor === null ? null : undefined) : canKaranehAny ? 0 : null,
              payroll: null,
              jobClassifications: jcOk ? (jcOk.hasMore && jcOk.nextCursor != null ? Number(jcOk.nextCursor) : jcOk.nextCursor === null ? null : undefined) : null,
              commitments: cOk ? (cOk.hasMore && cOk.nextCursor != null ? Number(cOk.nextCursor) : cOk.nextCursor === null ? null : undefined) : null,
              unitReports: urOk ? (urOk.hasMore && urOk.nextCursor != null ? Number(urOk.nextCursor) : urOk.nextCursor === null ? null : undefined) : null,
            },
            personnelTotal: can('personnel')
              ? Number(pOk?.total ?? statusData?.totalPersonnel ?? pDataArr.length)
              : 0,
            karanehTotal: canKaranehAny
              ? Number(kOk?.total ?? statusData?.totalKaranehRecords ?? (kOk?.hasMore ? kDataArr.length + 1 : kDataArr.length))
              : 0,
            payrollTotal: !wantLite && can('payroll') ? Number(statusData?.totalPayrollRecords ?? 0) : 0,
            jobClassificationsTotal: can('jobGroups')
              ? Number(jcOk?.total ?? statusData?.totalJobClassifications ?? jcDataArr.length)
              : 0,
            commitmentsTotal: can('commitments')
              ? Number(cOk?.total ?? statusData?.totalCommitments ?? cDataArr.length)
              : 0,
            unitReportsTotal: canMiningAny
              ? Number(urOk?.total ?? statusData?.totalUnitReports ?? urDataArr.length)
              : 0,
          };
        }
      }

      if (d) {
        let personnelList: Personnel[] = Array.isArray(d.personnel) ? d.personnel : [];
        let karanehList: KaranehRecord[] = Array.isArray(d.karaneh) ? d.karaneh : [];
        let karanehPersonnelList: Personnel[] = Array.isArray(d.karanehPersonnel) ? d.karanehPersonnel : [];
        let payrollList: PayrollRecord[] = Array.isArray(d.payroll) ? d.payroll : [];
        let jcList: JobClassificationRecord[] = Array.isArray(d.jobClassifications) ? d.jobClassifications : [];
        let cmtList: PersonnelCommitment[] = Array.isArray(d.commitments) ? d.commitments : [];
        let urList: UnitOperationalReport[] = Array.isArray(d.unitReports) ? d.unitReports : [];
        let jobGroupsList: JobGroup[] = Array.isArray(d.jobGroups) ? d.jobGroups : [];
        let usersList: User[] = Array.isArray(d.users) ? d.users : [];
        let mvList: MiningVolumeRecord[] = Array.isArray(d.miningVolumes) ? d.miningVolumes : [];
        let mmList: MiningMachineryRecord[] = Array.isArray(d.miningMachinery) ? d.miningMachinery : [];

        const personnelTotal = Number(d.personnelTotal ?? d.dbStatus?.totalPersonnel ?? personnelList.length);
        const karanehTotal = Number(d.karanehTotal ?? d.dbStatus?.totalKaranehRecords ?? karanehList.length);
        const payrollTotal = Number(d.payrollTotal ?? d.dbStatus?.totalPayrollRecords ?? payrollList.length);
        const jcTotal = Number(d.jobClassificationsTotal ?? d.dbStatus?.totalJobClassifications ?? jcList.length);
        const cmtTotal = Number(d.commitmentsTotal ?? d.dbStatus?.totalCommitments ?? cmtList.length);
        const urTotal = Number(d.unitReportsTotal ?? d.dbStatus?.totalUnitReports ?? urList.length);

        // First-paint UI immediately with initial compact bundle so tables never sit empty waiting for remaining pages
        options?.onFirstPaint?.({
          ...d,
          personnel: personnelList,
          karaneh: karanehList,
          karanehPersonnel: karanehPersonnelList,
          payroll: payrollList,
          jobGroups: jobGroupsList,
          jobClassifications: jcList,
          commitments: cmtList,
          miningVolumes: mvList,
          miningMachinery: mmList,
          unitReports: urList,
          users: usersList,
          isLite: Boolean(d.lite),
          partialErrors: partialErrors.length > 0 ? [...partialErrors] : undefined,
          failedDomains: failedDomains.size > 0 ? Array.from(failedDomains) : undefined,
        });

        type DomainKey = 'personnel' | 'karaneh' | 'payroll' | 'jobClassifications' | 'commitments' | 'unitReports';
        interface HydrationTask {
          domain: DomainKey | 'meta';
          priority: number;
          run: () => Promise<void>;
        }

        const priorityOf = (domain: DomainKey): number => {
          if (
            (pri === 'personnel' && domain === 'personnel') ||
            ((pri === 'karaneh' || pri === 'final-karaneh') && domain === 'karaneh') ||
            (pri === 'payroll' && domain === 'payroll') ||
            (pri === 'job-groups' && domain === 'jobClassifications') ||
            (pri === 'commitments' && domain === 'commitments') ||
            ((pri === 'unit-operations' || pri === 'ceo-dashboard') && domain === 'unitReports')
          ) {
            return 0;
          }
          if (domain === 'personnel') return 1;
          if (domain === 'karaneh') return 2;
          return 3;
        };

        const tasks: HydrationTask[] = [];
        const cursors = d.cursors && typeof d.cursors === 'object' ? d.cursors : null;

        const needMorePersonnel =
          (cursors && cursors.personnel !== undefined ? cursors.personnel !== null : personnelTotal > personnelList.length) ||
          failedDomains.has('personnel');
        if (needMorePersonnel && (fallbackScope ? fallbackScope.can('personnel') : true)) {
          tasks.push({
            domain: 'personnel',
            priority: priorityOf('personnel'),
            run: async () => {
              try {
                const startCur = failedDomains.has('personnel') ? 0 : cursors?.personnel;
                const seedList = failedDomains.has('personnel') ? [] : personnelList;
                const full = await fetchPaginatedCloudflareList<Personnel>(
                  wantLite ? '/personnel?lite=1' : '/personnel',
                  80,
                  'خطا در دریافت ادامه لیست پرسنل',
                  seedList.length,
                  seedList,
                  personnelTotal,
                  {
                    concurrency: 1,
                    timeoutMs: 16000,
                    retries: 1,
                    minPageSize: 10,
                    initialCursor: startCur,
                    onProgress: (itemsSoFar) => {
                      personnelList = itemsSoFar;
                      options?.onDomainProgress?.('personnel', itemsSoFar, false);
                    },
                  }
                );
                personnelList = full;
                failedDomains.delete('personnel');
                options?.onDomainProgress?.('personnel', full, true);
              } catch (err: any) {
                if (Array.isArray(err?.partialItems) && err.partialItems.length > personnelList.length) {
                  personnelList = err.partialItems;
                  options?.onDomainProgress?.('personnel', personnelList, false);
                }
                failedDomains.add('personnel');
                partialErrors.push(err?.message || 'بخش پرسنل به صورت ناقص بارگذاری شد');
                // Ensure Karaneh modules still have light personnel metadata if full personnel failed
                if (karanehPersonnelList.length === 0) {
                  const kpFallback = await fetchPaginatedCloudflareList<Personnel>(
                    '/karaneh/unit-personnel',
                    300,
                    'خطا در دریافت لیست پرسنل واحد',
                    0,
                    [],
                    undefined,
                    { timeoutMs: 14000, retries: 0, minPageSize: 60 }
                  ).catch(() => [] as Personnel[]);
                  if (kpFallback.length > 0) {
                    karanehPersonnelList = kpFallback;
                  }
                }
              }
            },
          });
        }

        const needMoreKaraneh =
          (cursors && cursors.karaneh !== undefined ? cursors.karaneh !== null : karanehTotal > karanehList.length) ||
          failedDomains.has('karaneh');
        if (needMoreKaraneh && (fallbackScope ? fallbackScope.canKaranehAny : true)) {
          tasks.push({
            domain: 'karaneh',
            priority: priorityOf('karaneh'),
            run: async () => {
              try {
                const startCur = failedDomains.has('karaneh') ? 0 : cursors?.karaneh;
                const seedList = failedDomains.has('karaneh') ? [] : karanehList;
                const full = await fetchPaginatedCloudflareList<KaranehRecord>(
                  '/karaneh',
                  300,
                  'خطا در دریافت ادامه لیست کارانه',
                  seedList.length,
                  seedList,
                  karanehTotal,
                  {
                    concurrency: 1,
                    timeoutMs: 16000,
                    retries: 1,
                    minPageSize: 40,
                    initialCursor: startCur,
                    onProgress: (itemsSoFar) => {
                      karanehList = itemsSoFar;
                      options?.onDomainProgress?.('karaneh', itemsSoFar, false);
                    },
                  }
                );
                karanehList = full;
                failedDomains.delete('karaneh');
                options?.onDomainProgress?.('karaneh', full, true);
              } catch (err: any) {
                if (Array.isArray(err?.partialItems) && err.partialItems.length > karanehList.length) {
                  karanehList = err.partialItems;
                  options?.onDomainProgress?.('karaneh', karanehList, false);
                }
                failedDomains.add('karaneh');
                partialErrors.push(err?.message || 'بخش کارانه به صورت ناقص بارگذاری شد');
              }
            },
          });
        }

        const needMorePayroll = !wantLite && (cursors ? cursors.payroll !== null : payrollTotal > payrollList.length);
        if (needMorePayroll) {
          tasks.push({
            domain: 'payroll',
            priority: priorityOf('payroll'),
            run: async () => {
              try {
                const full = await fetchPaginatedCloudflareList<PayrollRecord>(
                  '/payroll',
                  120,
                  'خطا در دریافت ادامه لیست حقوق',
                  payrollList.length,
                  payrollList,
                  payrollTotal,
                  {
                    concurrency: 1,
                    timeoutMs: 18000,
                    retries: 1,
                    minPageSize: 20,
                    initialCursor: cursors ? cursors.payroll : undefined,
                    onProgress: (itemsSoFar) => {
                      payrollList = itemsSoFar;
                      options?.onDomainProgress?.('payroll', itemsSoFar, false);
                    },
                  }
                );
                payrollList = full;
                options?.onDomainProgress?.('payroll', full, true);
              } catch (err: any) {
                if (Array.isArray(err?.partialItems) && err.partialItems.length > payrollList.length) {
                  payrollList = err.partialItems;
                  options?.onDomainProgress?.('payroll', payrollList, false);
                }
                failedDomains.add('payroll');
                partialErrors.push(err?.message || 'بخش حقوق به صورت ناقص بارگذاری شد');
              }
            },
          });
        }

        const needMoreJc = cursors ? cursors.jobClassifications !== null : jcTotal > jcList.length;
        if (needMoreJc) {
          tasks.push({
            domain: 'jobClassifications',
            priority: priorityOf('jobClassifications'),
            run: async () => {
              try {
                const full = await fetchPaginatedCloudflareList<JobClassificationRecord>(
                  '/job-classifications',
                  220,
                  'خطا در دریافت ادامه لیست طبقه‌بندی مشاغل',
                  jcList.length,
                  jcList,
                  jcTotal,
                  {
                    concurrency: 1,
                    timeoutMs: 16000,
                    retries: 1,
                    minPageSize: 30,
                    initialCursor: cursors ? cursors.jobClassifications : undefined,
                    onProgress: (itemsSoFar) => {
                      jcList = itemsSoFar;
                      options?.onDomainProgress?.('jobClassifications', itemsSoFar, false);
                    },
                  }
                );
                jcList = full;
                options?.onDomainProgress?.('jobClassifications', full, true);
              } catch (err: any) {
                if (Array.isArray(err?.partialItems) && err.partialItems.length > jcList.length) {
                  jcList = err.partialItems;
                  options?.onDomainProgress?.('jobClassifications', jcList, false);
                }
                failedDomains.add('jobClassifications');
                partialErrors.push(err?.message || 'بخش طبقه‌بندی مشاغل به صورت ناقص بارگذاری شد');
              }
            },
          });
        }

        const needMoreCmt = cursors ? cursors.commitments !== null : cmtTotal > cmtList.length;
        if (needMoreCmt) {
          tasks.push({
            domain: 'commitments',
            priority: priorityOf('commitments'),
            run: async () => {
              try {
                const full = await fetchPaginatedCloudflareList<PersonnelCommitment>(
                  '/commitments',
                  220,
                  'خطا در دریافت ادامه لیست تعهدات',
                  cmtList.length,
                  cmtList,
                  cmtTotal,
                  {
                    concurrency: 1,
                    timeoutMs: 16000,
                    retries: 1,
                    minPageSize: 30,
                    initialCursor: cursors ? cursors.commitments : undefined,
                    onProgress: (itemsSoFar) => {
                      cmtList = itemsSoFar;
                      options?.onDomainProgress?.('commitments', itemsSoFar, false);
                    },
                  }
                );
                cmtList = full;
                options?.onDomainProgress?.('commitments', full, true);
              } catch (err: any) {
                if (Array.isArray(err?.partialItems) && err.partialItems.length > cmtList.length) {
                  cmtList = err.partialItems;
                  options?.onDomainProgress?.('commitments', cmtList, false);
                }
                failedDomains.add('commitments');
                partialErrors.push(err?.message || 'بخش تعهدات به صورت ناقص بارگذاری شد');
              }
            },
          });
        }

        const needMoreUr = cursors ? cursors.unitReports !== null : urTotal > urList.length;
        if (needMoreUr) {
          tasks.push({
            domain: 'unitReports',
            priority: priorityOf('unitReports'),
            run: async () => {
              try {
                const full = await fetchPaginatedCloudflareList<UnitOperationalReport>(
                  '/unit-reports',
                  220,
                  'خطا در دریافت ادامه گزارش واحدها',
                  urList.length,
                  urList,
                  urTotal,
                  {
                    concurrency: 1,
                    timeoutMs: 16000,
                    retries: 1,
                    minPageSize: 30,
                    initialCursor: cursors ? cursors.unitReports : undefined,
                    onProgress: (itemsSoFar) => {
                      urList = itemsSoFar;
                      options?.onDomainProgress?.('unitReports', itemsSoFar, false);
                    },
                  }
                );
                urList = full;
                options?.onDomainProgress?.('unitReports', full, true);
              } catch (err: any) {
                if (Array.isArray(err?.partialItems) && err.partialItems.length > urList.length) {
                  urList = err.partialItems;
                  options?.onDomainProgress?.('unitReports', urList, false);
                }
                failedDomains.add('unitReports');
                partialErrors.push(err?.message || 'بخش گزارش واحدها به صورت ناقص بارگذاری شد');
              }
            },
          });
        }

        if (deferSecondaryFallback && fallbackScope) {
          const scope = fallbackScope;
          tasks.push({
            domain: 'meta',
            priority: 3,
            run: async () => {
              const bgOpts = { timeoutMs: 14000, retries: 0 };
              const [jgRes, uRes, mvRes, mmRes] = await Promise.allSettled([
                scope.can('jobGroups') ? callBackend('/job-groups', bgOpts) : Promise.resolve({ success: true, data: [] }),
                scope.can('users') ? callBackend('/users', bgOpts) : Promise.resolve({ success: true, data: [] }),
                scope.canMiningAny ? callBackend('/mining-volumes', bgOpts) : Promise.resolve({ success: true, data: [] }),
                scope.canMiningAny ? callBackend('/mining-machinery', bgOpts) : Promise.resolve({ success: true, data: [] }),
              ]);
              if (jgRes.status === 'fulfilled' && Array.isArray(jgRes.value?.data)) jobGroupsList = jgRes.value.data;
              else if (scope.can('jobGroups')) failedDomains.add('jobGroups');
              if (uRes.status === 'fulfilled' && Array.isArray(uRes.value?.data)) usersList = uRes.value.data;
              else if (scope.can('users')) failedDomains.add('users');
              if (mvRes.status === 'fulfilled' && Array.isArray(mvRes.value?.data)) mvList = mvRes.value.data;
              else if (scope.canMiningAny) failedDomains.add('miningVolumes');
              if (mmRes.status === 'fulfilled' && Array.isArray(mmRes.value?.data)) mmList = mmRes.value.data;
              else if (scope.canMiningAny) failedDomains.add('miningMachinery');
            },
          });
        }

        // Hydrate priority-0 active view first, then run remaining background domain slices in batches of 3
        tasks.sort((a, b) => a.priority - b.priority);
        const primaryTasks = tasks.filter((t) => t.priority === 0);
        const secondaryTasks = tasks.filter((t) => t.priority > 0);
        if (primaryTasks.length > 0) {
          await Promise.allSettled(primaryTasks.map((t) => t.run()));
        }
        for (let i = 0; i < secondaryTasks.length; i += 3) {
          const trio = secondaryTasks.slice(i, i + 3);
          await Promise.allSettled(trio.map((t) => t.run()));
        }

        const uniqueErrors = Array.from(new Set(partialErrors.filter(Boolean)));
        return {
          ...d,
          personnel: personnelList,
          karaneh: karanehList,
          karanehPersonnel: karanehPersonnelList,
          payroll: payrollList,
          jobGroups: jobGroupsList,
          jobClassifications: jcList,
          commitments: cmtList,
          miningVolumes: mvList,
          miningMachinery: mmList,
          unitReports: urList,
          users: usersList,
          isLite: Boolean(d.lite),
          partialErrors: uniqueErrors.length > 0 ? uniqueErrors : undefined,
          failedDomains: failedDomains.size > 0 ? Array.from(failedDomains) : undefined,
        };
      }
    }

    const [pData, kData, kpData, payData, jData, jcData, cData, volData, machData, urData, uData, sData, sessionMeta] = await Promise.all([
      api.getPersonnel({ lite: wantLite }),
      api.getKaraneh(),
      api.getKaranehUnitPersonnel().catch(() => [] as Personnel[]),
      wantLite ? Promise.resolve([] as PayrollRecord[]) : api.getPayroll(),
      api.getJobGroups(),
      api.getJobClassifications(),
      api.getCommitments(),
      api.getMiningVolumes(),
      api.getMiningMachinery(),
      api.getUnitReports(),
      api.getUsers(),
      api.getDatabaseStatus(),
      engine === 'indexeddb'
        ? embeddedDb.getCeoProfile().then((ceoProfile) => ({ ceoProfile })).catch(() => ({ ceoProfile: null }))
        : api.verifySession().catch(() => ({ ceoProfile: null })),
    ]);

    const fallbackBundle = {
      personnel: pData || [],
      karaneh: kData || [],
      karanehPersonnel: kpData || [],
      payroll: payData || [],
      jobGroups: jData || [],
      jobClassifications: jcData || [],
      commitments: cData || [],
      miningVolumes: volData || [],
      miningMachinery: machData || [],
      unitReports: urData || [],
      users: uData || [],
      ceoProfile: (sessionMeta as any)?.ceoProfile || null,
      dbStatus: sData || null,
      syncVersion: (sData as any)?.syncVersion,
      isLite: wantLite,
    };
    options?.onFirstPaint?.(fallbackBundle);
    return fallbackBundle;
  },

  async getDatabaseStatus(): Promise<DatabaseStatus> {
    const engine = await detectStorageEngine();
    if (engine === 'indexeddb') return embeddedDb.getDatabaseStatus();
    const json = await callBackend('/database/status');
    if (!json || json.success === false || !json.data) {
      throw new Error(json?.message || 'خطا در دریافت وضعیت پایگاه داده');
    }
    return json.data;
  },

  async downloadBackup(): Promise<boolean> {
    const engine = await detectStorageEngine();
    if (engine === 'indexeddb') return embeddedDb.downloadBackup();
    const url =
      engine === 'php'
        ? buildPhpUrl('/database/backup', 'GET')
        : engine === 'cloudflare'
        ? `${getCloudflareApiUrl()}/api/database/backup`
        : './api/database/backup';
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 120000);
    try {
      const res = await fetch(url, { headers: getHeaders(engine === 'php'), signal: controller.signal, cache: 'no-store' });
      if (!res.ok) return false;
      const blob = await res.blob();
      const blobUrl = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = blobUrl;
      a.download = `negin_parto_nasr_backup_${Date.now()}.json`;
      a.click();
      URL.revokeObjectURL(blobUrl);
      return true;
    } finally {
      clearTimeout(timer);
    }
  },

  async restoreDatabase(
    backupData: any,
    onProgress?: (info: { stage: string; doneRows: number; totalRows: number }) => void
  ) {
    const engine = await detectStorageEngine();
    if (engine === 'indexeddb') return embeddedDb.restoreDatabase(backupData);
    if (engine === 'cloudflare') {
      const tableKeys: Array<{ key: string; label: string; batchSize: number }> = [
        { key: 'users', label: 'کاربران و دسترسی‌ها', batchSize: 60 },
        { key: 'jobGroups', label: 'گروه‌های شغلی', batchSize: 150 },
        { key: 'jobClassifications', label: 'طبقه‌بندی مشاغل', batchSize: 100 },
        { key: 'personnel', label: 'پرونده پرسنلی و مدارک', batchSize: 50 },
        { key: 'karaneh', label: 'کارانه و کارانه نهایی', batchSize: 150 },
        { key: 'commitments', label: 'اسناد تعهدات', batchSize: 100 },
        { key: 'payroll', label: 'فیش‌های حقوق ۲۲۶ ستونی', batchSize: 40 },
        { key: 'miningVolumes', label: 'حجم عملیات معدن', batchSize: 120 },
        { key: 'miningMachinery', label: 'ماشین‌آلات تعمیرگاه', batchSize: 120 },
        { key: 'unitReports', label: 'گزارش‌های واحدها', batchSize: 120 },
        { key: 'auditLogs', label: 'گزارش‌های امنیت و عملکرد', batchSize: 150 },
      ];
      const totalRows = tableKeys.reduce(
        (sum, t) => sum + (Array.isArray(backupData?.[t.key]) ? backupData[t.key].length : 0),
        0
      );
      if (totalRows > 50) {
        onProgress?.({ stage: 'پاکسازی جداول قبلی...', doneRows: 0, totalRows });
        await callBackend('/database/restore-chunk', {
          method: 'POST',
          body: { clearAll: true, mode: 'replace' },
          timeoutMs: 45000,
        });

        let doneRows = 0;
        const sendSliceResilient = async (key: string, label: string, slice: any[]) => {
          try {
            const res = await callBackend('/database/restore-chunk', {
              method: 'POST',
              body: { table: key, items: slice, mode: 'replace' },
              timeoutMs: 45000,
            });
            if (!res?.success) {
              throw new Error(res?.message || `خطا در بازیابی بخش ${label}`);
            }
          } catch (err: any) {
            if (slice.length <= 5) throw err;
            const mid = Math.ceil(slice.length / 2);
            await sendSliceResilient(key, label, slice.slice(0, mid));
            await sendSliceResilient(key, label, slice.slice(mid));
          }
        };

        for (const { key, label, batchSize } of tableKeys) {
          const rows = Array.isArray(backupData?.[key]) ? backupData[key] : [];
          for (let i = 0; i < rows.length; i += batchSize) {
            const slice = rows.slice(i, i + batchSize);
            onProgress?.({ stage: `در حال بازیابی ${label}...`, doneRows, totalRows });
            await sendSliceResilient(key, label, slice);
            doneRows += slice.length;
            onProgress?.({ stage: `در حال بازیابی ${label}...`, doneRows, totalRows });
          }
        }
        onProgress?.({ stage: 'تثبیت نهایی دیتابیس...', doneRows: totalRows, totalRows });
        return callBackend('/database/restore-chunk', {
          method: 'POST',
          body: { finalize: true, mode: 'replace' },
          timeoutMs: 30000,
        });
      }
    }
    return callBackend('/database/restore', { method: 'POST', body: backupData, timeoutMs: 120000 });
  },

  async exportDatabaseSnapshot() {
    const engine = await detectStorageEngine();
    if (engine === 'indexeddb') return embeddedDb.exportDatabaseSnapshot();
    return callBackend('/database/export-snapshot', { timeoutMs: 90000 });
  },

  async mergeFirestoreSnapshot(snapshot: any) {
    const engine = await detectStorageEngine();
    if (engine === 'indexeddb') return embeddedDb.mergeFirestoreSnapshot(snapshot);
    if (engine === 'cloudflare') {
      const tableKeys: Array<{ key: string; batchSize: number }> = [
        { key: 'users', batchSize: 100 },
        { key: 'jobGroups', batchSize: 200 },
        { key: 'jobClassifications', batchSize: 120 },
        { key: 'personnel', batchSize: 80 },
        { key: 'karaneh', batchSize: 200 },
        { key: 'commitments', batchSize: 150 },
        { key: 'payroll', batchSize: 60 },
        { key: 'miningVolumes', batchSize: 150 },
        { key: 'miningMachinery', batchSize: 150 },
        { key: 'unitReports', batchSize: 150 },
        { key: 'auditLogs', batchSize: 150 },
      ];
      const totalRows = tableKeys.reduce(
        (sum, t) => sum + (Array.isArray(snapshot?.[t.key]) ? snapshot[t.key].length : 0),
        0
      );
      if (totalRows > 200) {
        for (const { key, batchSize } of tableKeys) {
          const rows = Array.isArray(snapshot?.[key]) ? snapshot[key] : [];
          for (let i = 0; i < rows.length; i += batchSize) {
            const slice = rows.slice(i, i + batchSize);
            const res = await callBackend('/database/restore-chunk', {
              method: 'POST',
              body: { table: key, items: slice, mode: 'merge' },
              timeoutMs: 45000,
            });
            if (!res?.success) return res;
          }
        }
        return callBackend('/database/restore-chunk', {
          method: 'POST',
          body: { finalize: true, mode: 'merge' },
          timeoutMs: 30000,
        });
      }
    }
    return callBackend('/database/merge-firestore', { method: 'POST', body: snapshot, timeoutMs: 90000 });
  },

  async resetDemo() {
    const engine = await detectStorageEngine();
    if (engine === 'indexeddb') return embeddedDb.resetDemo();
    return callBackend('/database/reset-demo', { method: 'POST' });
  },

  async getAuditLogs(params?: {
    limit?: number;
    offset?: number;
    userId?: string;
    module?: string;
    action?: string;
    search?: string;
  }): Promise<{ data: SecurityAuditLog[]; total: number; limit: number; offset: number; hasMore: boolean }> {
    const engine = await detectStorageEngine();
    if (engine === 'indexeddb') {
      return embeddedDb.getAuditLogs(params);
    }
    const qs = new URLSearchParams();
    if (params?.limit !== undefined) qs.set('limit', String(params.limit));
    if (params?.offset !== undefined) qs.set('offset', String(params.offset));
    if (params?.userId) qs.set('userId', params.userId);
    if (params?.module) qs.set('module', params.module);
    if (params?.action) qs.set('action', params.action);
    if (params?.search) qs.set('search', params.search);
    const qStr = qs.toString();
    const json = await callBackend(`/audit-logs${qStr ? `?${qStr}` : ''}`, { timeoutMs: 25000, retries: 1 });
    if (!json || json.success === false) {
      throw new Error(json?.message || 'خطا در دریافت تاریخچه امنیت و عملکرد کاربران');
    }
    return {
      data: Array.isArray(json.data) ? json.data : [],
      total: Number(json.total ?? (Array.isArray(json.data) ? json.data.length : 0)),
      limit: Number(json.limit ?? params?.limit ?? 100),
      offset: Number(json.offset ?? params?.offset ?? 0),
      hasMore: Boolean(json.hasMore),
    };
  },

  async getEmailBackupConfig() {
    const engine = await detectStorageEngine();
    if (engine !== 'node') {
      return { success: false, supported: false };
    }
    const res = await callBackend('/backup/email-config');
    return { ...res, supported: true };
  },

  async saveEmailBackupConfig(config: Record<string, any>) {
    const engine = await detectStorageEngine();
    if (engine !== 'node') {
      return { success: false, supported: false, message: 'ارسال ایمیل مستقیم نیازمند سرور Node.js یا GitHub Actions است.' };
    }
    return callBackend('/backup/email-config', { method: 'POST', body: config });
  },

  async sendBackupEmailNow() {
    const engine = await detectStorageEngine();
    if (engine !== 'node') {
      return { success: false, supported: false, message: 'در حالت استاتیک GitHub Pages، از گردش‌کار روزانه GitHub Actions یا دانلود دستی استفاده کنید.' };
    }
    return callBackend('/backup/send-email-now', { method: 'POST' });
  },
};
