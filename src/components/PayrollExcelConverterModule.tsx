import React, { useMemo, useRef, useState } from 'react';
import ExcelJS from 'exceljs';
import * as XLSX from 'xlsx';
import {
  FileSpreadsheet,
  Upload,
  CheckCircle2,
  ArrowLeftRight,
  Download,
  AlertCircle,
  Sparkles,
  Layers,
  RefreshCw,
  Check,
  Table as TableIcon,
  Wand2
} from 'lucide-react';
import { ModulePageHeader } from './PageShell';
import {
  normalizeSmartHeader,
  normalizeCompactHeader,
  extractRowsFromSheet,
  detectHeaderRowIndex,
  getSmartModuleFields,
} from '../utils/smartExcel';
import { toEnglishDigits, toPersianDigits } from '../utils/persian';

interface SampleSheetInfo {
  name: string;
  sheetNumber: number;
  rows2D: any[][];
  detectedHeaderRowIndex: number; // 0-based
  totalRowsCount: number;
  formulaCellsCount: number;
  formulaColIndices: number[]; // 0-based column indices that have formulas in data rows
}

interface ParsedSourceSheet {
  name: string;
  rows2D: any[][];
  detectedHeaderRowIndex: number;
  headers: string[];
  rows: Record<string, any>[];
}

interface ColumnMatchSuggestion {
  sourceHeader: string; // '' means leave empty, '__KEEP_FORMULA__' means preserve template row formula
  matchType: 'exact' | 'synonym' | 'fuzzy' | 'formula' | 'unmatched';
  confidence: number;
}

const PAYROLL_COMPARISON_SYNONYMS: string[][] = [
  ['کد پرسنلی', 'كد پرسنلي', 'شماره پرسنلی', 'کد کارمندی', 'کد پرسنل', 'personnel code', 'emp code'],
  ['نام و نام خانوادگی', 'نام و نام خانوادگي', 'نام کامل', 'نام پرسنل', 'مشخصات', 'full name', 'fullname'],
  ['نام', 'نام کوچک', 'first name', 'firstname'],
  ['نام خانوادگی', 'نام خانوادگي', 'فامیل', 'فامیلی', 'last name', 'lastname'],
  ['کد ملی', 'كد ملي', 'کدملی', 'شماره ملی', 'national id'],
  ['واحد سازمانی', 'واحد سازماني', 'واحد اداری', 'واحد', 'دپارتمان', 'department'],
  ['محل خدمت', 'سایت معدن', 'کارگاه', 'محل کار', 'work location'],
  ['شغل', 'عنوان شغلی', 'عنوان شغل', 'job title'],
  ['پست', 'پست سازمانی', 'سمت', 'position'],
  ['سال/ماه', 'سال ماه', 'دوره', 'ماه کارکرد', 'period'],
  ['خالص پرداختی', 'خالص حقوق', 'قابل پرداخت', 'خالص دریافتی', 'خالص', 'net pay'],
  ['جمع مزایا', 'مجموع مزایا', 'کل مزایا', 'مزایای ناخالص', 'جمع ناخالص', 'gross pay'],
  ['جمع کسور', 'مجموع کسورات', 'کل کسور', 'مجموع کسور', 'deductions'],
  ['مالیات', 'مالیات حقوق', 'مالیات دستمزد', 'tax'],
  ['حقوق پایه', 'مزد شغل', 'پایه مزد شغل', 'مزد مبنا', 'base salary'],
  ['اضافه کاری', 'مبلغ اضافه کاری', 'اضافه کار', 'overtime'],
  ['کارانه', 'مبلغ کارانه', 'کارانه نهایی', 'پاداش کارانه', 'karaneh'],
  ['کارکرد موثر', 'روز کارکرد', 'کارکرد', 'کارکرد روز'],
  ['بیمه سهم کارمند', 'بیمه تامین اجتماعی', 'حق بیمه کارمند', 'بیمه'],
  ['عیدی و پاداش', 'پاداش', 'عیدی'],
  ['شماره حساب', 'شماره شبا', 'حساب بانکی'],
];

const TEXT_CODE_HEADER_HINTS = [
  'کد پرسنلی',
  'کد ملی',
  'شماره شناسنامه',
  'شناسه',
  'تلفن',
  'موبایل',
  'همراه',
  'حساب',
  'شبا',
  'کارت',
  'شماره حکم',
  'کد شغل',
  'کد پست',
  'سال/ماه',
  'تاریخ',
];

function extractExcelJsCellDisplayValue(rawVal: ExcelJS.CellValue): { value: any; isFormula: boolean; formula?: string } {
  if (rawVal === null || rawVal === undefined) return { value: '', isFormula: false };
  if (typeof rawVal === 'string' || typeof rawVal === 'number' || typeof rawVal === 'boolean') {
    return { value: rawVal, isFormula: false };
  }
  if (rawVal instanceof Date) {
    return { value: rawVal.toLocaleDateString('fa-IR'), isFormula: false };
  }
  if (typeof rawVal === 'object') {
    if ('formula' in rawVal || 'sharedFormula' in rawVal) {
      const fVal = rawVal as ExcelJS.CellFormulaValue;
      return {
        value: fVal.result !== undefined && fVal.result !== null ? fVal.result : '',
        isFormula: true,
        formula: fVal.formula,
      };
    }
    if ('richText' in rawVal && Array.isArray((rawVal as ExcelJS.CellRichTextValue).richText)) {
      return {
        value: (rawVal as ExcelJS.CellRichTextValue).richText.map((rt) => rt.text).join(''),
        isFormula: false,
      };
    }
    if ('text' in rawVal) {
      return { value: String((rawVal as ExcelJS.CellHyperlinkValue).text || ''), isFormula: false };
    }
    if ('error' in rawVal) {
      return { value: '', isFormula: false };
    }
  }
  return { value: String(rawVal), isFormula: false };
}

function bigramSimilarity(a: string, b: string): number {
  if (!a || !b) return 0;
  if (a === b) return 1;
  if (a.length < 2 || b.length < 2) return 0;
  const map = new Map<string, number>();
  for (let i = 0; i < a.length - 1; i++) {
    const bg = a.slice(i, i + 2);
    map.set(bg, (map.get(bg) || 0) + 1);
  }
  let hit = 0;
  for (let i = 0; i < b.length - 1; i++) {
    const bg = b.slice(i, i + 2);
    const c = map.get(bg) || 0;
    if (c > 0) {
      map.set(bg, c - 1);
      hit++;
    }
  }
  return (2 * hit) / (a.length + b.length - 2);
}

function findSynonymGroupIndex(compactHeader: string): number {
  for (let idx = 0; idx < PAYROLL_COMPARISON_SYNONYMS.length; idx++) {
    const group = PAYROLL_COMPARISON_SYNONYMS[idx];
    if (group.some((alias) => normalizeCompactHeader(alias) === compactHeader)) {
      return idx;
    }
  }
  return -1;
}

function shouldKeepHeaderAsText(headerName: string): boolean {
  const norm = normalizeSmartHeader(headerName);
  return TEXT_CODE_HEADER_HINTS.some((hint) => norm.includes(normalizeSmartHeader(hint)));
}

function normalizeCellWriteValue(raw: any, targetHeader: string, convertNumericStrings: boolean): any {
  if (raw === undefined || raw === null) return '';
  if (typeof raw === 'number') return Number.isFinite(raw) ? raw : '';
  if (typeof raw === 'boolean') return raw ? 'بله' : 'خیر';
  if (raw instanceof Date) return raw;

  const str = String(raw).trim();
  if (!str) return '';

  if (!convertNumericStrings || shouldKeepHeaderAsText(targetHeader)) {
    return str;
  }

  // Convert formatted Persian/English numeric strings (e.g. "12,500,000" or "۱۲٬۵۰۰٬۰۰۰") to real Excel numbers
  const eng = toEnglishDigits(str)
    .replace(/[٬,]/g, '')
    .replace(/\u200c/g, '')
    .trim();
  // Exclude dates like 1403/08/01 or codes with leading zeros like 00789
  if (/^-?(0|[1-9]\d*)(\.\d+)?$/.test(eng)) {
    const n = Number(eng);
    if (Number.isFinite(n) && Math.abs(n) <= 999_999_999_999_999) {
      return n;
    }
  }
  return str;
}

function buildSmartSheetColumnMapping(
  targetHeaders: string[],
  sourceHeaders: string[],
  formulaTargetHeaders: Set<string>
): Record<string, ColumnMatchSuggestion> {
  const mapping: Record<string, ColumnMatchSuggestion> = {};
  const usedSources = new Set<string>();

  const sourceMeta = sourceHeaders.map((h) => ({
    raw: h,
    norm: normalizeSmartHeader(h),
    compact: normalizeCompactHeader(h),
    synGroup: findSynonymGroupIndex(normalizeCompactHeader(h)),
  }));

  // Pass 1: Exact normalized / compact header match
  for (const target of targetHeaders) {
    const tNorm = normalizeSmartHeader(target);
    const tCompact = normalizeCompactHeader(target);
    const exact = sourceMeta.find(
      (s) => !usedSources.has(s.raw) && ((tNorm && s.norm === tNorm) || (tCompact && s.compact === tCompact))
    );
    if (exact) {
      mapping[target] = { sourceHeader: exact.raw, matchType: 'exact', confidence: 1 };
      usedSources.add(exact.raw);
    }
  }

  // Pass 2: Synonym group match (e.g. کد پرسنلی <-> شماره پرسنلی, جمع مزایا <-> کل مزایا)
  for (const target of targetHeaders) {
    if (mapping[target]) continue;
    const tCompact = normalizeCompactHeader(target);
    const tSynGroup = findSynonymGroupIndex(tCompact);
    if (tSynGroup >= 0) {
      const synMatch = sourceMeta.find((s) => !usedSources.has(s.raw) && s.synGroup === tSynGroup);
      if (synMatch) {
        mapping[target] = { sourceHeader: synMatch.raw, matchType: 'synonym', confidence: 0.92 };
        usedSources.add(synMatch.raw);
      }
    }
  }

  // Pass 3: Fuzzy / substring match OR preserve formula column if no direct match
  for (const target of targetHeaders) {
    if (mapping[target]) continue;
    const tCompact = normalizeCompactHeader(target);

    let bestSrc = '';
    let bestScore = 0;

    if (tCompact.length >= 2) {
      for (const s of sourceMeta) {
        if (usedSources.has(s.raw) || s.compact.length < 2) continue;
        let score = bigramSimilarity(tCompact, s.compact);
        if (s.compact.includes(tCompact) && tCompact.length >= 4) {
          score = Math.max(score, 0.8);
        } else if (tCompact.includes(s.compact) && s.compact.length >= 4) {
          score = Math.max(score, 0.76);
        }
        if (score > bestScore) {
          bestScore = score;
          bestSrc = s.raw;
        }
      }
    }

    if (bestSrc && bestScore >= 0.62) {
      mapping[target] = { sourceHeader: bestSrc, matchType: 'fuzzy', confidence: bestScore };
      usedSources.add(bestSrc);
    } else if (formulaTargetHeaders.has(target)) {
      mapping[target] = { sourceHeader: '__KEEP_FORMULA__', matchType: 'formula', confidence: 1 };
    } else {
      mapping[target] = { sourceHeader: '', matchType: 'unmatched', confidence: 0 };
    }
  }

  return mapping;
}

function getColumnHeaderEntries(rows2D: any[][], headerRowIndex: number): { colIdx: number; headerName: string }[] {
  const rawHeaderRow = rows2D[headerRowIndex] || [];
  const usedCounts = new Map<string, number>();
  const entries: { colIdx: number; headerName: string }[] = [];
  const rowSampleEnd = Math.min(rows2D.length, headerRowIndex + 25);

  for (let c = 0; c < rawHeaderRow.length; c++) {
    let h = String(rawHeaderRow[c] ?? '').replace(/\s+/g, ' ').trim();
    if (!h) {
      let hasData = false;
      for (let r = headerRowIndex + 1; r < rowSampleEnd; r++) {
        if (String(rows2D[r]?.[c] ?? '').trim() !== '') {
          hasData = true;
          break;
        }
      }
      if (!hasData) continue;
      h = `ستون_${c + 1}`;
    }
    const count = usedCounts.get(h) || 0;
    usedCounts.set(h, count + 1);
    const uniqueName = count > 0 ? `${h}_${count + 1}` : h;
    entries.push({ colIdx: c, headerName: uniqueName });
  }
  return entries;
}

async function normalizeWorkbookBufferToXlsx(file: File): Promise<ArrayBuffer> {
  const rawBuffer = await file.arrayBuffer();
  const ext = file.name.toLowerCase().split('.').pop() || '';
  if (ext === 'xlsx' || ext === 'xlsm') {
    return rawBuffer;
  }
  // Convert legacy .xls or .csv cleanly to .xlsx ArrayBuffer via SheetJS so ExcelJS can preserve & export
  const sheetJsWb = XLSX.read(rawBuffer, { type: 'array' });
  const xlsxOut = XLSX.write(sheetJsWb, { bookType: 'xlsx', type: 'array' });
  return xlsxOut as ArrayBuffer;
}

export const PayrollExcelConverterModule: React.FC = () => {
  const sampleInputRef = useRef<HTMLInputElement | null>(null);
  const sourceInputRef = useRef<HTMLInputElement | null>(null);
  const payrollFields = useMemo(() => getSmartModuleFields('payroll'), []);

  // Step 1 & 2: Sample workbook & target sheet selection
  const [sampleFileName, setSampleFileName] = useState<string>('');
  const [sampleBuffer, setSampleBuffer] = useState<ArrayBuffer | null>(null);
  const [sampleSheets, setSampleSheets] = useState<SampleSheetInfo[]>([]);
  const [selectedTargetSheetName, setSelectedTargetSheetName] = useState<string>('');
  const [targetHeaderRowIndex, setTargetHeaderRowIndex] = useState<number>(0);
  const [loadingSample, setLoadingSample] = useState(false);

  // Step 3: New source Excel workbook & smart mapping
  const [sourceFileName, setSourceFileName] = useState<string>('');
  const [sourceSheets, setSourceSheets] = useState<ParsedSourceSheet[]>([]);
  const [selectedSourceSheetIndex, setSelectedSourceSheetIndex] = useState<number>(0);
  const [sourceHeaderRowIndex, setSourceHeaderRowIndex] = useState<number>(0);
  const [loadingSource, setLoadingSource] = useState(false);
  const [columnMapping, setColumnMapping] = useState<Record<string, ColumnMatchSuggestion>>({});
  const [convertNumericStrings, setConvertNumericStrings] = useState<boolean>(true);
  const [syncColumnHeaders, setSyncColumnHeaders] = useState<boolean>(false);

  // Step 4: Status & download
  const [exporting, setExporting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string>('');
  const [successMsg, setSuccessMsg] = useState<string>('');

  const selectedSampleSheet = useMemo(
    () => sampleSheets.find((s) => s.name === selectedTargetSheetName) || null,
    [sampleSheets, selectedTargetSheetName]
  );

  const targetColumnEntries = useMemo(() => {
    if (!selectedSampleSheet) return [];
    return getColumnHeaderEntries(selectedSampleSheet.rows2D, targetHeaderRowIndex);
  }, [selectedSampleSheet, targetHeaderRowIndex]);

  const targetHeaders = useMemo(
    () => targetColumnEntries.map((e) => e.headerName),
    [targetColumnEntries]
  );

  const formulaTargetHeaderSet = useMemo(() => {
    const set = new Set<string>();
    if (!selectedSampleSheet) return set;
    const formulaColSet = new Set(selectedSampleSheet.formulaColIndices);
    targetColumnEntries.forEach((entry) => {
      if (formulaColSet.has(entry.colIdx)) set.add(entry.headerName);
    });
    return set;
  }, [selectedSampleSheet, targetColumnEntries]);

  const targetExistingDataCount = useMemo(() => {
    if (!selectedSampleSheet) return 0;
    return extractRowsFromSheet(selectedSampleSheet.rows2D, targetHeaderRowIndex).rows.length;
  }, [selectedSampleSheet, targetHeaderRowIndex]);

  const activeSourceSheet = sourceSheets[selectedSourceSheetIndex] || null;
  const sourceExtracted = useMemo(() => {
    if (!activeSourceSheet) return { headers: [] as string[], rows: [] as Record<string, any>[] };
    return extractRowsFromSheet(activeSourceSheet.rows2D, sourceHeaderRowIndex);
  }, [activeSourceSheet, sourceHeaderRowIndex]);

  // Re-run smart column auto-matching whenever target sheet/header or source sheet/header changes
  const runAutoMapping = (
    tHeaders: string[],
    sHeaders: string[],
    fTargets: Set<string>
  ) => {
    if (tHeaders.length === 0 || sHeaders.length === 0) {
      setColumnMapping({});
      return;
    }
    setColumnMapping(buildSmartSheetColumnMapping(tHeaders, sHeaders, fTargets));
  };

  const handleSampleFileUpload = async (file: File | undefined) => {
    if (!file) return;
    setErrorMsg('');
    setSuccessMsg('');
    setLoadingSample(true);
    try {
      const normalizedBuffer = await normalizeWorkbookBufferToXlsx(file);
      const wb = new ExcelJS.Workbook();
      await wb.xlsx.load(normalizedBuffer);

      if (!wb.worksheets || wb.worksheets.length === 0) {
        throw new Error('هیچ شیتی در فایل اکسل نمونه یافت نشد.');
      }

      const parsedSheets: SampleSheetInfo[] = wb.worksheets.map((ws, idx) => {
        const rows2D: any[][] = [];
        const formulaColCounts = new Map<number, number>();
        let formulaCellsCount = 0;

        const maxRow = Math.min(ws.rowCount || 0, 10000);
        const maxCol = Math.min(ws.columnCount || 0, 300);

        for (let r = 1; r <= maxRow; r++) {
          const row = ws.getRow(r);
          const rowVals: any[] = [];
          let hasAny = false;
          const colLimit = Math.max(maxCol, row.cellCount || 0);
          for (let c = 1; c <= colLimit; c++) {
            const cell = row.getCell(c);
            const extracted = extractExcelJsCellDisplayValue(cell.value);
            if (extracted.isFormula) {
              formulaCellsCount++;
              formulaColCounts.set(c - 1, (formulaColCounts.get(c - 1) || 0) + 1);
            }
            const val = extracted.value;
            rowVals.push(val);
            if (val !== '' && val !== null && val !== undefined) hasAny = true;
          }
          if (hasAny || r <= 15) {
            rows2D.push(rowVals);
          }
        }

        const detectedHeaderRowIndex = detectHeaderRowIndex(rows2D, payrollFields);
        const extracted = extractRowsFromSheet(rows2D, detectedHeaderRowIndex);
        const formulaColIndices: number[] = [];
        formulaColCounts.forEach((cnt, colIdx) => {
          if (cnt > 0) formulaColIndices.push(colIdx);
        });

        return {
          name: ws.name,
          sheetNumber: idx + 1,
          rows2D,
          detectedHeaderRowIndex,
          totalRowsCount: extracted.rows.length,
          formulaCellsCount,
          formulaColIndices,
        };
      });

      setSampleFileName(file.name);
      setSampleBuffer(normalizedBuffer);
      setSampleSheets(parsedSheets);

      // Default to NO target sheet auto-finalized if multiple sheets exist? Wait: user asked "قبلش بپرسه کدوم شیت میخوای اطلاعاتشو برات جایگزین کنم"
      // So if there are multiple sheets, force user to confirm/pick explicitly OR clearly show selection prompt right away!
      if (parsedSheets.length === 1) {
        const only = parsedSheets[0];
        setSelectedTargetSheetName(only.name);
        setTargetHeaderRowIndex(only.detectedHeaderRowIndex);
        if (sourceExtracted.headers.length > 0) {
          const tCols = getColumnHeaderEntries(only.rows2D, only.detectedHeaderRowIndex).map((e) => e.headerName);
          const fSet = new Set<string>();
          runAutoMapping(tCols, sourceExtracted.headers, fSet);
        }
      } else {
        setSelectedTargetSheetName('');
        setTargetHeaderRowIndex(0);
      }
    } catch (err: any) {
      setErrorMsg(err?.message || 'خطا در خواندن فایل اکسل نمونه. لطفاً فایل معتبر .xlsx یا .xls انتخاب کنید.');
    } finally {
      setLoadingSample(false);
    }
  };

  const handleSelectTargetSheet = (sheet: SampleSheetInfo) => {
    setSelectedTargetSheetName(sheet.name);
    setTargetHeaderRowIndex(sheet.detectedHeaderRowIndex);
    setSuccessMsg('');
    setErrorMsg('');
    if (sourceExtracted.headers.length > 0) {
      const entries = getColumnHeaderEntries(sheet.rows2D, sheet.detectedHeaderRowIndex);
      const tHeaders = entries.map((e) => e.headerName);
      const fColSet = new Set(sheet.formulaColIndices);
      const fTargets = new Set<string>();
      entries.forEach((e) => {
        if (fColSet.has(e.colIdx)) fTargets.add(e.headerName);
      });
      runAutoMapping(tHeaders, sourceExtracted.headers, fTargets);
    }
  };

  const handleTargetHeaderRowChange = (newRowIdx: number) => {
    setTargetHeaderRowIndex(newRowIdx);
    if (!selectedSampleSheet) return;
    if (sourceExtracted.headers.length > 0) {
      const entries = getColumnHeaderEntries(selectedSampleSheet.rows2D, newRowIdx);
      const tHeaders = entries.map((e) => e.headerName);
      const fColSet = new Set(selectedSampleSheet.formulaColIndices);
      const fTargets = new Set<string>();
      entries.forEach((e) => {
        if (fColSet.has(e.colIdx)) fTargets.add(e.headerName);
      });
      runAutoMapping(tHeaders, sourceExtracted.headers, fTargets);
    }
  };

  const handleSourceFileUpload = async (file: File | undefined) => {
    if (!file) return;
    setErrorMsg('');
    setSuccessMsg('');
    setLoadingSource(true);
    try {
      const buffer = await file.arrayBuffer();
      const workbook = XLSX.read(buffer, { type: 'array' });
      if (!workbook.SheetNames.length) {
        throw new Error('هیچ شیتی در فایل اکسل جدید یافت نشد.');
      }

      let bestIdx = 0;
      let bestScore = -1;

      const sheets: ParsedSourceSheet[] = workbook.SheetNames.map((name, idx) => {
        const ws = workbook.Sheets[name];
        const rows2D = XLSX.utils.sheet_to_json<any[]>(ws, { header: 1, blankrows: false });
        const detectedHeaderRowIndex = detectHeaderRowIndex(rows2D, payrollFields);
        const extracted = extractRowsFromSheet(rows2D, detectedHeaderRowIndex);
        let score = extracted.rows.length > 0 ? 10 : 0;
        if (targetHeaders.length > 0) {
          const previewMap = buildSmartSheetColumnMapping(targetHeaders, extracted.headers, formulaTargetHeaderSet);
          score += Object.values(previewMap).filter((m) => m.sourceHeader && m.sourceHeader !== '__KEEP_FORMULA__').length * 100;
        } else {
          score += extracted.headers.length * 5;
        }
        if (score > bestScore) {
          bestScore = score;
          bestIdx = idx;
        }
        return {
          name,
          rows2D,
          detectedHeaderRowIndex,
          headers: extracted.headers,
          rows: extracted.rows,
        };
      });

      setSourceFileName(file.name);
      setSourceSheets(sheets);
      setSelectedSourceSheetIndex(bestIdx);
      const chosen = sheets[bestIdx];
      setSourceHeaderRowIndex(chosen.detectedHeaderRowIndex);
      runAutoMapping(targetHeaders, chosen.headers, formulaTargetHeaderSet);
    } catch (err: any) {
      setErrorMsg(err?.message || 'خطا در خواندن فایل اکسل جدید.');
    } finally {
      setLoadingSource(false);
    }
  };

  const handleSelectSourceSheet = (idx: number) => {
    setSelectedSourceSheetIndex(idx);
    const chosen = sourceSheets[idx];
    if (!chosen) return;
    setSourceHeaderRowIndex(chosen.detectedHeaderRowIndex);
    runAutoMapping(targetHeaders, chosen.headers, formulaTargetHeaderSet);
  };

  const handleSourceHeaderRowChange = (newRowIdx: number) => {
    setSourceHeaderRowIndex(newRowIdx);
    if (!activeSourceSheet) return;
    const ext = extractRowsFromSheet(activeSourceSheet.rows2D, newRowIdx);
    runAutoMapping(targetHeaders, ext.headers, formulaTargetHeaderSet);
  };

  const mappingStats = useMemo(() => {
    let matchedCount = 0;
    let formulaKeptCount = 0;
    let unmatchedCount = 0;
    targetHeaders.forEach((h) => {
      const m = columnMapping[h];
      if (!m || !m.sourceHeader) {
        unmatchedCount++;
      } else if (m.sourceHeader === '__KEEP_FORMULA__') {
        formulaKeptCount++;
      } else {
        matchedCount++;
      }
    });
    return { matchedCount, formulaKeptCount, unmatchedCount };
  }, [targetHeaders, columnMapping]);

  const mappedPreviewRows = useMemo(() => {
    if (targetHeaders.length === 0 || sourceExtracted.rows.length === 0) return [];
    return sourceExtracted.rows.slice(0, 20).map((srcRow) => {
      const out: Record<string, any> = {};
      targetHeaders.forEach((tHeader) => {
        const mapCfg = columnMapping[tHeader];
        if (!mapCfg || !mapCfg.sourceHeader) {
          out[tHeader] = '';
        } else if (mapCfg.sourceHeader === '__KEEP_FORMULA__') {
          out[tHeader] = '[فرمول شیت نمونه حفظ می‌شود]';
        } else {
          out[tHeader] = normalizeCellWriteValue(
            srcRow[mapCfg.sourceHeader],
            tHeader,
            convertNumericStrings
          );
        }
      });
      return out;
    });
  }, [targetHeaders, sourceExtracted.rows, columnMapping, convertNumericStrings]);

  const handleGenerateAndDownload = async () => {
    if (!sampleBuffer || !selectedSampleSheet || sourceExtracted.rows.length === 0) return;
    setErrorMsg('');
    setSuccessMsg('');
    setExporting(true);
    try {
      const wb = new ExcelJS.Workbook();
      await wb.xlsx.load(sampleBuffer);

      const ws = wb.getWorksheet(selectedSampleSheet.name);
      if (!ws) {
        throw new Error(`شیت «${selectedSampleSheet.name}» در فایل نمونه یافت نشد.`);
      }

      const headerRowNumber = targetHeaderRowIndex + 1; // ExcelJS uses 1-based row indices
      const templateDataRowNumber = headerRowNumber + 1;
      const oldMaxRow = ws.rowCount;

      // Capture template styles and any existing formulas from first data row of target sheet
      const colConfigs = targetColumnEntries.map((entry) => {
        const col1Based = entry.colIdx + 1;
        const tplCell = ws.getRow(templateDataRowNumber).getCell(col1Based);
        const tplFormula =
          tplCell.value && typeof tplCell.value === 'object' && 'formula' in tplCell.value
            ? String((tplCell.value as ExcelJS.CellFormulaValue).formula || '')
            : '';
        return {
          ...entry,
          col1Based,
          style: tplCell.style ? JSON.parse(JSON.stringify(tplCell.style)) : undefined,
          numFmt: tplCell.numFmt,
          templateFormula: tplFormula,
        };
      });

      // Optionally update header cells if user checked syncColumnHeaders
      if (syncColumnHeaders) {
        const headerRow = ws.getRow(headerRowNumber);
        colConfigs.forEach((cfg) => {
          const mapCfg = columnMapping[cfg.headerName];
          if (mapCfg?.sourceHeader && mapCfg.sourceHeader !== '__KEEP_FORMULA__') {
            headerRow.getCell(cfg.col1Based).value = mapCfg.sourceHeader;
          }
        });
        headerRow.commit();
      }

      const newRows = sourceExtracted.rows;
      const maxRowToProcess = Math.max(oldMaxRow, headerRowNumber + newRows.length);

      for (let idx = 0; idx < maxRowToProcess - headerRowNumber; idx++) {
        const targetExcelRowNum = headerRowNumber + 1 + idx;
        const row = ws.getRow(targetExcelRowNum);

        if (idx < newRows.length) {
          const srcRow = newRows[idx];
          for (const cfg of colConfigs) {
            const cell = row.getCell(cfg.col1Based);
            const mapCfg = columnMapping[cfg.headerName];

            if (cfg.style) {
              cell.style = JSON.parse(JSON.stringify(cfg.style));
            }

            if (!mapCfg || !mapCfg.sourceHeader) {
              cell.value = null;
            } else if (mapCfg.sourceHeader === '__KEEP_FORMULA__') {
              if (cfg.templateFormula) {
                // Adjust row references in formula from templateDataRowNumber to targetExcelRowNum
                const shiftedFormula = cfg.templateFormula.replace(
                  new RegExp(`(\\$?[A-Z]{1,3})(${templateDataRowNumber})(?!\\d)`, 'g'),
                  `$1${targetExcelRowNum}`
                );
                cell.value = { formula: shiftedFormula };
              } else {
                cell.value = null;
              }
            } else {
              cell.value = normalizeCellWriteValue(
                srcRow[mapCfg.sourceHeader],
                cfg.headerName,
                convertNumericStrings
              );
            }
          }
          row.commit();
        } else {
          // Clear leftover old rows from sample sheet that exceed the new row count
          for (let c = 1; c <= Math.max(ws.columnCount || 0, colConfigs.length); c++) {
            row.getCell(c).value = null;
          }
          row.commit();
        }
      }

      // Ensure Excel recalculates all cross-sheet comparison formulas on file open
      wb.calcProperties.fullCalcOnLoad = true;

      const outBuffer = await wb.xlsx.writeBuffer();
      const blob = new Blob([outBuffer], {
        type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      const baseSample = sampleFileName.replace(/\.(xlsx|xlsm|xls|csv)$/i, '') || 'مقایسه_حقوق';
      a.href = url;
      a.download = `${baseSample}_نهایی_شده.xlsx`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      setTimeout(() => URL.revokeObjectURL(url), 1500);

      setSuccessMsg(
        `فایل اکسل نهایی با موفقیت ساخته و دانلود شد. شیت «${selectedSampleSheet.name}» با ${toPersianDigits(newRows.length)} ردیف جایگزین گردید و سایر شیت‌ها و فرمول‌های مقایسه دست‌نخورده حفظ شدند.`
      );
    } catch (err: any) {
      setErrorMsg(err?.message || 'خطا در تولید فایل اکسل نهایی.');
    } finally {
      setExporting(false);
    }
  };

  const handleResetAll = () => {
    setSampleFileName('');
    setSampleBuffer(null);
    setSampleSheets([]);
    setSelectedTargetSheetName('');
    setTargetHeaderRowIndex(0);
    setSourceFileName('');
    setSourceSheets([]);
    setSelectedSourceSheetIndex(0);
    setSourceHeaderRowIndex(0);
    setColumnMapping({});
    setErrorMsg('');
    setSuccessMsg('');
    if (sampleInputRef.current) sampleInputRef.current.value = '';
    if (sourceInputRef.current) sourceInputRef.current.value = '';
  };

  const readyToDownload =
    Boolean(sampleBuffer) &&
    Boolean(selectedSampleSheet) &&
    sourceExtracted.rows.length > 0 &&
    mappingStats.matchedCount > 0;

  return (
    <div className="space-y-6">
      <ModulePageHeader
        title="مبدل مقایسه حقوق اکسل (جایگزینی هوشمند شیت در اکسل نمونه)"
        subtitle="فایل اکسل نمونه مقایسه حقوق را وارد کنید، شیت مورد نظر برای جایگزینی را مشخص نمایید، فایل اکسل جدید را بارگذاری کنید تا ستون‌ها هوشمندانه تطبیق و جایگزین شوند و در پایان فایل نهایی را دانلود کنید."
        icon={FileSpreadsheet}
        iconBgClass="bg-emerald-50 text-emerald-700 border-emerald-200"
        actions={
          (sampleFileName || sourceFileName) && (
            <button
              type="button"
              onClick={handleResetAll}
              className="flex items-center gap-1.5 px-3.5 py-2 min-h-[40px] bg-slate-100 hover:bg-slate-200 text-slate-800 rounded-xl text-xs font-bold border border-slate-200 transition-colors cursor-pointer"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              <span>شروع مجدد مبدل</span>
            </button>
          )
        }
      />

      {errorMsg && (
        <div className="p-4 rounded-xl bg-rose-50 border border-rose-200 text-rose-800 text-xs font-bold flex items-center gap-2.5">
          <AlertCircle className="w-4 h-4 shrink-0 text-rose-600" />
          <span>{errorMsg}</span>
        </div>
      )}

      {successMsg && (
        <div className="p-4 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-900 text-xs font-bold flex items-center gap-2.5 persian-num">
          <CheckCircle2 className="w-4 h-4 shrink-0 text-emerald-600" />
          <span>{successMsg}</span>
        </div>
      )}

      {/* Step 1: Upload Sample Excel */}
      <section className="bg-white rounded-2xl border border-slate-200 p-4 sm:p-5 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-start gap-3">
            <div className="w-8 h-8 rounded-lg bg-slate-900 text-white font-extrabold text-xs flex items-center justify-center shrink-0 persian-num">
              ۱
            </div>
            <div>
              <h3 className="text-sm font-extrabold text-slate-900">
                ورود فایل اکسل نمونه (الگوی مقایسه حقوق)
              </h3>
              <p className="text-xs text-slate-600 mt-0.5">
                تمام شیت‌ها، فرمول‌های مقایسه، استایل‌ها و قالب‌بندی فایل نمونه شما حفظ خواهد شد.
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <input
              ref={sampleInputRef}
              type="file"
              accept=".xlsx,.xlsm,.xls,.csv"
              className="hidden"
              onChange={(e) => {
                void handleSampleFileUpload(e.target.files?.[0]);
              }}
            />
            <button
              type="button"
              disabled={loadingSample}
              onClick={() => sampleInputRef.current?.click()}
              className="flex items-center gap-2 px-4 py-2.5 min-h-[42px] bg-indigo-600 hover:bg-indigo-700 text-white rounded-xl text-xs font-bold transition-colors cursor-pointer disabled:opacity-60"
            >
              <Upload className="w-4 h-4" />
              <span>
                {loadingSample
                  ? 'در حال بررسی شیت‌ها...'
                  : sampleFileName
                  ? 'تغییر فایل اکسل نمونه'
                  : 'انتخاب فایل اکسل نمونه'}
              </span>
            </button>
          </div>
        </div>

        {sampleFileName && (
          <div className="p-3 rounded-xl bg-slate-50 border border-slate-200 flex flex-wrap items-center justify-between gap-2 text-xs persian-num">
            <div className="flex items-center gap-2 text-slate-800 font-bold">
              <FileSpreadsheet className="w-4 h-4 text-emerald-600 shrink-0" />
              <span>فایل نمونه بارگذاری‌شده: {sampleFileName}</span>
            </div>
            <span className="text-slate-600 font-semibold">
              تعداد شیت‌های شناسایی‌شده: <b className="text-slate-900">{toPersianDigits(sampleSheets.length)} شیت</b>
            </span>
          </div>
        )}
      </section>

      {/* Step 2: Explicitly Ask Which Sheet of Sample Excel to Replace */}
      {sampleSheets.length > 0 && (
        <section className="bg-white rounded-2xl border border-indigo-200 p-4 sm:p-5 space-y-4">
          <div className="flex items-start gap-3">
            <div className="w-8 h-8 rounded-lg bg-indigo-600 text-white font-extrabold text-xs flex items-center justify-center shrink-0 persian-num">
              ۲
            </div>
            <div>
              <h3 className="text-sm font-extrabold text-slate-900">
                کدام شیت از فایل اکسل نمونه را می‌خواهید اطلاعات آن را برایتان جایگزین کنم؟
              </h3>
              <p className="text-xs text-slate-600 mt-0.5">
                شیت مقصد را انتخاب کنید. سایر شیت‌ها (مانند شیت فرمول‌های مقایسه یا ماه قبل) بدون هیچ تغییری باقی می‌مانند.
              </p>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
            {sampleSheets.map((sheet) => {
              const isSelected = selectedTargetSheetName === sheet.name;
              const previewCols = getColumnHeaderEntries(sheet.rows2D, sheet.detectedHeaderRowIndex)
                .slice(0, 5)
                .map((e) => e.headerName);
              return (
                <button
                  key={sheet.name}
                  type="button"
                  onClick={() => handleSelectTargetSheet(sheet)}
                  className={`text-right p-3.5 rounded-xl border transition-colors cursor-pointer space-y-2 ${
                    isSelected
                      ? 'bg-indigo-50 border-indigo-500 ring-2 ring-indigo-200'
                      : 'bg-slate-50/70 border-slate-200 hover:bg-slate-100/80'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2 min-w-0">
                      <Layers className={`w-4 h-4 shrink-0 ${isSelected ? 'text-indigo-700' : 'text-slate-500'}`} />
                      <span className="font-extrabold text-xs text-slate-900 truncate">{sheet.name}</span>
                    </div>
                    {isSelected && (
                      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-indigo-600 text-white text-[10px] font-bold shrink-0">
                        <Check className="w-3 h-3" />
                        <span>انتخاب‌شده</span>
                      </span>
                    )}
                  </div>

                  <div className="flex flex-wrap items-center gap-2 text-[11px] text-slate-600 persian-num">
                    <span>شیت {toPersianDigits(sheet.sheetNumber)}</span>
                    <span className="text-slate-300">·</span>
                    <span>{toPersianDigits(sheet.totalRowsCount)} ردیف داده</span>
                    {sheet.formulaCellsCount > 0 && (
                      <>
                        <span className="text-slate-300">·</span>
                        <span className="text-amber-700 font-semibold">
                          دارای {toPersianDigits(sheet.formulaCellsCount)} سلول فرمول
                        </span>
                      </>
                    )}
                  </div>

                  {previewCols.length > 0 && (
                    <div className="text-[10.5px] text-slate-500 truncate">
                      ستون‌ها: {previewCols.join('، ')}
                    </div>
                  )}
                </button>
              );
            })}
          </div>

          {selectedSampleSheet && (
            <div className="p-3.5 rounded-xl bg-indigo-50/60 border border-indigo-200 flex flex-wrap items-center justify-between gap-3 text-xs">
              <div className="flex items-center gap-2 text-indigo-950 font-bold persian-num">
                <CheckCircle2 className="w-4 h-4 text-indigo-600 shrink-0" />
                <span>
                  شیت مقصد انتخاب‌شده برای جایگزینی: <b>«{selectedSampleSheet.name}»</b> ({toPersianDigits(targetHeaders.length)} ستون و {toPersianDigits(targetExistingDataCount)} ردیف فعلی)
                </span>
              </div>

              <div className="flex items-center gap-2">
                <label className="text-[11px] font-bold text-slate-700 whitespace-nowrap">
                  ردیف سرستون شیت مقصد:
                </label>
                <select
                  value={targetHeaderRowIndex}
                  onChange={(e) => handleTargetHeaderRowChange(Number(e.target.value))}
                  className="bg-white border border-indigo-300 rounded-lg px-2.5 py-1.5 text-xs font-bold text-slate-900 persian-num"
                >
                  {selectedSampleSheet.rows2D.slice(0, 12).map((_, rIdx) => (
                    <option key={rIdx} value={rIdx}>
                      ردیف {toPersianDigits(rIdx + 1)}
                    </option>
                  ))}
                </select>
              </div>
            </div>
          )}
        </section>
      )}

      {/* Step 3: Upload New Excel & Smart Column Matching */}
      {selectedSampleSheet && (
        <section className="bg-white rounded-2xl border border-slate-200 p-4 sm:p-5 space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="flex items-start gap-3">
              <div className="w-8 h-8 rounded-lg bg-emerald-600 text-white font-extrabold text-xs flex items-center justify-center shrink-0 persian-num">
                ۳
              </div>
              <div>
                <h3 className="text-sm font-extrabold text-slate-900">
                  ورود فایل اکسل جدید و شناسایی هوشمند ستون‌های شیت «{selectedSampleSheet.name}»
                </h3>
                <p className="text-xs text-slate-600 mt-0.5">
                  ستون‌های فایل جدید حتی اگر ترتیب یا نگارش متفاوتی داشته باشند به صورت هوشمند با ستون‌های شیت مقصد تطبیق داده می‌شوند.
                </p>
              </div>
            </div>

            <div className="flex items-center gap-2 shrink-0">
              <input
                ref={sourceInputRef}
                type="file"
                accept=".xlsx,.xlsm,.xls,.csv"
                className="hidden"
                onChange={(e) => {
                  void handleSourceFileUpload(e.target.files?.[0]);
                }}
              />
              <button
                type="button"
                disabled={loadingSource}
                onClick={() => sourceInputRef.current?.click()}
                className="flex items-center gap-2 px-4 py-2.5 min-h-[42px] bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl text-xs font-bold transition-colors cursor-pointer disabled:opacity-60"
              >
                <Upload className="w-4 h-4" />
                <span>
                  {loadingSource
                    ? 'در حال تحلیل هوشمند...'
                    : sourceFileName
                    ? 'انتخاب اکسل جدید دیگر'
                    : 'ورود فایل اکسل جدید'}
                </span>
              </button>
            </div>
          </div>

          {sourceSheets.length > 0 && activeSourceSheet && (
            <div className="space-y-4">
              {/* Source Sheet & Header Controls */}
              <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200 grid grid-cols-1 md:grid-cols-3 gap-3 text-xs">
                <div className="flex items-center gap-2 font-bold text-slate-800 persian-num">
                  <Sparkles className="w-4 h-4 text-emerald-600 shrink-0" />
                  <span className="truncate">فایل جدید: {sourceFileName} ({toPersianDigits(sourceExtracted.rows.length)} ردیف)</span>
                </div>

                <div className="flex items-center gap-2">
                  <label className="font-bold text-slate-700 whitespace-nowrap">شیت فایل جدید:</label>
                  <select
                    value={selectedSourceSheetIndex}
                    onChange={(e) => handleSelectSourceSheet(Number(e.target.value))}
                    className="flex-1 bg-white border border-slate-300 rounded-lg px-2.5 py-1.5 text-xs font-bold text-slate-900"
                  >
                    {sourceSheets.map((s, idx) => (
                      <option key={s.name} value={idx}>
                        {s.name} ({toPersianDigits(s.rows.length)} ردیف)
                      </option>
                    ))}
                  </select>
                </div>

                <div className="flex items-center gap-2">
                  <label className="font-bold text-slate-700 whitespace-nowrap">ردیف سرستون فایل جدید:</label>
                  <select
                    value={sourceHeaderRowIndex}
                    onChange={(e) => handleSourceHeaderRowChange(Number(e.target.value))}
                    className="flex-1 bg-white border border-slate-300 rounded-lg px-2.5 py-1.5 text-xs font-bold text-slate-900 persian-num"
                  >
                    {activeSourceSheet.rows2D.slice(0, 12).map((_, rIdx) => (
                      <option key={rIdx} value={rIdx}>
                        ردیف {toPersianDigits(rIdx + 1)}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              {/* Matching Options & Stats */}
              <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3 p-3.5 rounded-xl bg-emerald-50/60 border border-emerald-200 text-xs">
                <div className="flex flex-wrap items-center gap-3 persian-num">
                  <span className="font-bold text-emerald-950">
                    وضعیت تطبیق هوشمند:
                  </span>
                  <span className="font-bold text-emerald-800">
                    {toPersianDigits(mappingStats.matchedCount)} ستون متصل
                  </span>
                  {mappingStats.formulaKeptCount > 0 && (
                    <span className="font-bold text-indigo-800">
                      · {toPersianDigits(mappingStats.formulaKeptCount)} ستون فرمول‌دار حفظ‌شده
                    </span>
                  )}
                  {mappingStats.unmatchedCount > 0 && (
                    <span className="font-bold text-amber-800">
                      · {toPersianDigits(mappingStats.unmatchedCount)} ستون خالی
                    </span>
                  )}
                </div>

                <div className="flex flex-wrap items-center gap-4">
                  <label className="inline-flex items-center gap-2 cursor-pointer font-semibold text-slate-800">
                    <input
                      type="checkbox"
                      checked={convertNumericStrings}
                      onChange={(e) => setConvertNumericStrings(e.target.checked)}
                      className="w-4 h-4 rounded text-emerald-600"
                    />
                    <span>تبدیل مبالغ به عدد واقعی برای محاسبه فرمول‌ها</span>
                  </label>
                  <label className="inline-flex items-center gap-2 cursor-pointer font-semibold text-slate-800">
                    <input
                      type="checkbox"
                      checked={syncColumnHeaders}
                      onChange={(e) => setSyncColumnHeaders(e.target.checked)}
                      className="w-4 h-4 rounded text-emerald-600"
                    />
                    <span>به‌روزرسانی عنوان سرستون‌ها</span>
                  </label>
                  <button
                    type="button"
                    onClick={() => runAutoMapping(targetHeaders, sourceExtracted.headers, formulaTargetHeaderSet)}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-white hover:bg-emerald-100 text-emerald-800 border border-emerald-300 rounded-lg font-bold cursor-pointer"
                  >
                    <Wand2 className="w-3.5 h-3.5" />
                    <span>تطبیق مجدد خودکار</span>
                  </button>
                </div>
              </div>

              {/* Column Mapping Grid */}
              <div className="border border-slate-200 rounded-xl overflow-hidden">
                <div className="max-h-[360px] overflow-y-auto overflow-x-auto">
                  <table className="w-full text-right text-xs">
                    <thead className="sticky top-0 z-10 bg-slate-100 border-b border-slate-200 text-slate-700 font-bold">
                      <tr>
                        <th className="py-2.5 px-3 text-center w-12">ردیف</th>
                        <th className="py-2.5 px-3">ستون شیت مقصد ({selectedSampleSheet.name})</th>
                        <th className="py-2.5 px-3 text-center w-36">تشخیص هوشمند</th>
                        <th className="py-2.5 px-3">ستون متناظر در اکسل جدید</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {targetHeaders.map((tHeader, idx) => {
                        const mapCfg = columnMapping[tHeader] || {
                          sourceHeader: '',
                          matchType: 'unmatched',
                          confidence: 0,
                        };
                        const hasFormula = formulaTargetHeaderSet.has(tHeader);
                        return (
                          <tr key={tHeader} className="hover:bg-slate-50/80">
                            <td className="py-2 px-3 text-center text-slate-500 tabular-nums persian-num">
                              {toPersianDigits(idx + 1)}
                            </td>
                            <td className="py-2 px-3 font-bold text-slate-900">
                              <div className="flex items-center gap-2">
                                <span>{tHeader}</span>
                                {hasFormula && (
                                  <span className="px-1.5 py-0.5 rounded bg-indigo-50 text-indigo-700 border border-indigo-200 text-[10px] font-bold">
                                    فرمول‌دار
                                  </span>
                                )}
                              </div>
                            </td>
                            <td className="py-2 px-3 text-center">
                              {mapCfg.sourceHeader === '__KEEP_FORMULA__' ? (
                                <span className="px-2 py-0.5 rounded bg-indigo-50 text-indigo-800 border border-indigo-200 text-[10.5px] font-bold">
                                  حفظ فرمول نمونه
                                </span>
                              ) : mapCfg.matchType === 'exact' ? (
                                <span className="px-2 py-0.5 rounded bg-emerald-50 text-emerald-800 border border-emerald-200 text-[10.5px] font-bold">
                                  تطبیق دقیق
                                </span>
                              ) : mapCfg.matchType === 'synonym' ? (
                                <span className="px-2 py-0.5 rounded bg-teal-50 text-teal-800 border border-teal-200 text-[10.5px] font-bold">
                                  تطبیق هم‌معنی
                                </span>
                              ) : mapCfg.matchType === 'fuzzy' ? (
                                <span className="px-2 py-0.5 rounded bg-sky-50 text-sky-800 border border-sky-200 text-[10.5px] font-bold">
                                  تطبیق مشابه
                                </span>
                              ) : (
                                <span className="px-2 py-0.5 rounded bg-amber-50 text-amber-800 border border-amber-200 text-[10.5px] font-bold">
                                  انتخاب‌نشده
                                </span>
                              )}
                            </td>
                            <td className="py-2 px-3">
                              <div className="flex items-center gap-2">
                                <ArrowLeftRight className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                                <select
                                  value={mapCfg.sourceHeader}
                                  onChange={(e) => {
                                    const nextVal = e.target.value;
                                    setColumnMapping((prev) => ({
                                      ...prev,
                                      [tHeader]: {
                                        sourceHeader: nextVal,
                                        matchType:
                                          nextVal === '__KEEP_FORMULA__'
                                            ? 'formula'
                                            : nextVal
                                            ? 'exact'
                                            : 'unmatched',
                                        confidence: nextVal ? 1 : 0,
                                      },
                                    }));
                                  }}
                                  className={`w-full px-2.5 py-1.5 rounded-lg border text-xs font-semibold ${
                                    mapCfg.sourceHeader
                                      ? 'bg-white border-emerald-300 text-slate-900'
                                      : 'bg-amber-50/60 border-amber-200 text-slate-700'
                                  }`}
                                >
                                  <option value="">— خالی بماند (بدون جایگزینی) —</option>
                                  {hasFormula && (
                                    <option value="__KEEP_FORMULA__">
                                      حفظ فرمول سطر نمونه در این ستون
                                    </option>
                                  )}
                                  {sourceExtracted.headers.map((sH) => (
                                    <option key={sH} value={sH}>
                                      {sH}
                                    </option>
                                  ))}
                                </select>
                              </div>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>
          )}
        </section>
      )}

      {/* Step 4: Preview & Download Finalized Excel */}
      {readyToDownload && selectedSampleSheet && (
        <section className="bg-white rounded-2xl border border-slate-200 p-4 sm:p-5 space-y-4">
          <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
            <div className="flex items-start gap-3">
              <div className="w-8 h-8 rounded-lg bg-violet-600 text-white font-extrabold text-xs flex items-center justify-center shrink-0 persian-num">
                ۴
              </div>
              <div>
                <h3 className="text-sm font-extrabold text-slate-900">
                  پیش‌نمایش نهایی و دانلود اکسل مقایسه حقوق جایگزین‌شده
                </h3>
                <p className="text-xs text-slate-600 mt-0.5 persian-num">
                  شیت <b>«{selectedSampleSheet.name}»</b> با <b>{toPersianDigits(sourceExtracted.rows.length)} ردیف</b> از اکسل جدید جایگزین می‌شود و همه شیت‌ها و فرمول‌های اکسل نمونه حفظ می‌گردند.
                </p>
              </div>
            </div>

            <button
              type="button"
              disabled={exporting}
              onClick={handleGenerateAndDownload}
              className="flex items-center justify-center gap-2 px-5 py-3 min-h-[44px] bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl text-xs font-extrabold shadow-xs transition-colors cursor-pointer disabled:opacity-60 whitespace-nowrap shrink-0"
            >
              <Download className="w-4 h-4 shrink-0" />
              <span>
                {exporting
                  ? 'در حال تولید فایل اکسل نهایی...'
                  : 'تأیید و دانلود فایل اکسل نهایی‌شده (.xlsx)'}
              </span>
            </button>
          </div>

          <div className="space-y-2">
            <div className="flex items-center gap-2 text-xs font-bold text-slate-700 persian-num">
              <TableIcon className="w-4 h-4 text-violet-600" />
              <span>
                پیش‌نمایش {toPersianDigits(mappedPreviewRows.length)} ردیف اول داده‌های جایگزین‌شده در شیت «{selectedSampleSheet.name}»
              </span>
            </div>

            <div className="overflow-x-auto border border-slate-200 rounded-xl">
              <table className="w-full text-right text-xs">
                <thead>
                  <tr className="bg-slate-50 border-b border-slate-200 text-slate-700 font-bold">
                    <th className="py-2.5 px-3 text-center w-12">ردیف</th>
                    {targetHeaders.slice(0, 14).map((h) => (
                      <th key={h} className="py-2.5 px-3 whitespace-nowrap">
                        {h}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {mappedPreviewRows.map((row, rIdx) => (
                    <tr key={rIdx} className="hover:bg-slate-50/70">
                      <td className="py-2 px-3 text-center text-slate-500 tabular-nums persian-num">
                        {toPersianDigits(rIdx + 1)}
                      </td>
                      {targetHeaders.slice(0, 14).map((h) => {
                        const val = row[h];
                        const display =
                          typeof val === 'number'
                            ? toPersianDigits(val.toLocaleString('en-US'))
                            : toPersianDigits(String(val ?? ''));
                        return (
                          <td
                            key={h}
                            className="py-2 px-3 text-slate-800 whitespace-nowrap max-w-[200px] truncate tabular-nums persian-num"
                            title={display}
                          >
                            {display || '—'}
                          </td>
                        );
                      })}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            {targetHeaders.length > 14 && (
              <div className="text-[11px] text-slate-500 persian-num">
                در پیش‌نمایش ۱۴ ستون اول نمایش داده شده است، اما هنگام دانلود تمام {toPersianDigits(targetHeaders.length)} ستون شیت مقصد به صورت کامل ذخیره می‌شوند.
              </div>
            )}
          </div>
        </section>
      )}
    </div>
  );
};
