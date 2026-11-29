import React, { useEffect } from 'react';
import { Printer, Download, FileSpreadsheet, X, FileText } from 'lucide-react';
import { toPersianDigits } from '../utils/persian';

export interface CeoPrintTableBlock {
  heading: string;
  columns: string[];
  rows: (string | number)[][];
  emptyText?: string;
}

export interface CeoPrintSectionPayload {
  title: string;
  subtitle?: string;
  kpis?: { label: string; value: string; note?: string }[];
  tables: CeoPrintTableBlock[];
  fileNameBase?: string;
  triggerAutoPrint?: boolean;
  onExportExcel?: () => void;
}

interface CeoPrintModalProps {
  payload: CeoPrintSectionPayload | null;
  ceoBadgeText?: string;
  companyName?: string;
  onClose: () => void;
}

function escapeHtml(val: unknown): string {
  return String(val ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

export function buildStandalonePrintHtml(
  payload: CeoPrintSectionPayload,
  companyName = 'شرکت نگین پرتو نصر',
  ceoBadgeText = 'جناب آقای مهندس — مدیر عامل شرکت نگین پرتو نصر'
): string {
  const nowStr = new Date().toLocaleDateString('fa-IR');
  const kpiHtml =
    payload.kpis && payload.kpis.length > 0
      ? `<div class="kpis">${payload.kpis
          .map(
            (k) => `<div class="kpi"><div class="kpi-lbl">${escapeHtml(k.label)}</div><div class="kpi-val">${escapeHtml(
              k.value
            )}</div>${k.note ? `<div class="kpi-note">${escapeHtml(k.note)}</div>` : ''}</div>`
          )
          .join('')}</div>`
      : '';

  const tablesHtml = payload.tables
    .map((tbl) => {
      const thead = `<tr>${tbl.columns.map((c) => `<th>${escapeHtml(c)}</th>`).join('')}</tr>`;
      const tbody =
        tbl.rows.length > 0
          ? tbl.rows
              .map((r) => `<tr>${r.map((cell) => `<td>${escapeHtml(cell)}</td>`).join('')}</tr>`)
              .join('')
          : `<tr><td colspan="${Math.max(1, tbl.columns.length)}" style="text-align:center;color:#64748b">${escapeHtml(
              tbl.emptyText || 'داده‌ای ثبت نشده است.'
            )}</td></tr>`;
      return `
        <h2>${escapeHtml(tbl.heading)}</h2>
        <table>
          <thead>${thead}</thead>
          <tbody>${tbody}</tbody>
        </table>
      `;
    })
    .join('');

  return `<!doctype html>
<html lang="fa" dir="rtl">
<head>
<meta charset="UTF-8" />
<title>${escapeHtml(payload.title)} - ${escapeHtml(companyName)}</title>
<link rel="stylesheet" href="https://cdn.jsdelivr.net/gh/rastikerdar/vazirmatn@v33.003/Vazirmatn-font-face.css" />
<style>
  @page { size: A4; margin: 12mm; }
  body { font-family: 'Vazirmatn', Tahoma, sans-serif; direction: rtl; color: #0f172a; background: #fff; margin: 0; padding: 18px; line-height: 1.65; }
  .header { border-bottom: 2px solid #0f172a; padding-bottom: 10px; margin-bottom: 14px; display: flex; justify-content: space-between; align-items: flex-end; gap: 12px; }
  .header h1 { margin: 0; font-size: 16px; color: #0f172a; }
  .header p { margin: 3px 0 0; font-size: 11px; color: #475569; }
  .ceo-badge { background: #f8fafc; border: 1px solid #cbd5e1; padding: 6px 12px; border-radius: 8px; font-size: 11px; font-weight: 700; }
  .kpis { display: grid; grid-template-columns: repeat(4, 1fr); gap: 8px; margin-bottom: 14px; }
  .kpi { border: 1px solid #cbd5e1; border-radius: 8px; padding: 8px 10px; background: #f8fafc; }
  .kpi-lbl { font-size: 10px; color: #475569; }
  .kpi-val { font-size: 13px; font-weight: 800; color: #0f172a; margin-top: 2px; }
  .kpi-note { font-size: 9.5px; color: #64748b; margin-top: 2px; }
  h2 { font-size: 12.5px; margin: 14px 0 6px; padding-right: 8px; border-right: 4px solid #0f766e; color: #0f172a; }
  table { width: 100%; border-collapse: collapse; margin-bottom: 12px; font-size: 10.5px; page-break-inside: auto; }
  tr { page-break-inside: avoid; }
  th, td { border: 1px solid #cbd5e1; padding: 5px 7px; text-align: right; }
  th { background: #f1f5f9; font-weight: 700; }
  .footer { margin-top: 22px; padding-top: 12px; border-top: 1px dashed #94a3b8; display: flex; justify-content: space-between; font-size: 10.5px; color: #334155; }
</style>
</head>
<body>
  <div class="header">
    <div>
      <h1>${escapeHtml(companyName)} — ${escapeHtml(payload.title)}</h1>
      <p>${escapeHtml(payload.subtitle || '')} | تاریخ صدور: ${escapeHtml(nowStr)}</p>
    </div>
    <div class="ceo-badge">${escapeHtml(ceoBadgeText)}</div>
  </div>
  ${kpiHtml}
  ${tablesHtml}
  <div class="footer">
    <span>تنظیم‌کننده: سامانه جامع راهبردی منابع انسانی و عملیات معدن</span>
    <span>تایید واحد مربوطه: ..........................</span>
    <span>امضاء ${escapeHtml(ceoBadgeText)}: ..........................</span>
  </div>
</body>
</html>`;
}

export const CeoPrintModal: React.FC<CeoPrintModalProps> = ({
  payload,
  ceoBadgeText = 'جناب آقای مهندس — مدیر عامل شرکت نگین پرتو نصر',
  companyName = 'شرکت نگین پرتو نصر',
  onClose,
}) => {
  useEffect(() => {
    if (!payload?.triggerAutoPrint) return;
    const t = setTimeout(() => {
      window.focus();
      window.print();
    }, 150);
    return () => clearTimeout(t);
  }, [payload]);

  if (!payload) return null;

  const handlePrint = () => {
    window.focus();
    window.print();
  };

  const handleDownloadHtml = () => {
    const html = buildStandalonePrintHtml(payload, companyName, ceoBadgeText);
    const blob = new Blob(['\ufeff' + html], { type: 'text/html;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    const base = (payload.fileNameBase || payload.title || 'گزارش_رسمی').replace(/\s+/g, '_');
    a.download = `${base}_${toPersianDigits(new Date().toLocaleDateString('fa-IR')).replace(/\//g, '-')}.html`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  return (
    <div className="fixed inset-0 z-[70] bg-slate-950/75 backdrop-blur-xs flex items-center justify-center p-2 sm:p-5 overflow-y-auto print:static print:bg-white print:p-0">
      <div className="bg-white rounded-2xl shadow-2xl border border-slate-200 w-full max-w-5xl max-h-[92vh] flex flex-col overflow-hidden print-sheet">
        {/* Toolbar */}
        <div className="bg-slate-900 text-white px-4 py-3 flex flex-wrap items-center justify-between gap-2 shrink-0 no-print">
          <div className="flex items-center gap-2 text-xs font-bold">
            <FileText className="w-4 h-4 text-amber-400" />
            <span>پیش‌نمایش رسمی A4 جهت چاپ و خروجی PDF — {payload.title}</span>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {payload.onExportExcel && (
              <button
                type="button"
                onClick={payload.onExportExcel}
                className="flex items-center gap-1.5 px-3 py-1.5 bg-emerald-600 hover:bg-emerald-500 text-white rounded-xl text-xs font-bold cursor-pointer"
              >
                <FileSpreadsheet className="w-3.5 h-3.5" />
                <span>خروجی اکسل</span>
              </button>
            )}
            <button
              type="button"
              onClick={handlePrint}
              className="flex items-center gap-1.5 px-3.5 py-1.5 bg-amber-500 hover:bg-amber-400 text-slate-950 rounded-xl text-xs font-extrabold cursor-pointer"
            >
              <Printer className="w-3.5 h-3.5" />
              <span>چاپ / ذخیره PDF (A4)</span>
            </button>
            <button
              type="button"
              onClick={handleDownloadHtml}
              className="flex items-center gap-1.5 px-3 py-1.5 bg-indigo-600 hover:bg-indigo-500 text-white rounded-xl text-xs font-bold cursor-pointer"
            >
              <Download className="w-3.5 h-3.5" />
              <span>دانلود نسخه چاپی HTML</span>
            </button>
            <button
              type="button"
              onClick={onClose}
              className="p-1.5 bg-slate-800 hover:bg-slate-700 text-slate-200 rounded-xl cursor-pointer"
              title="بستن"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Printable A4 Sheet Content */}
        <div className="p-5 sm:p-8 overflow-y-auto flex-1 space-y-5 text-slate-900 bg-white print:overflow-visible print:p-0">
          <div className="border-b-2 border-slate-900 pb-3 flex flex-wrap items-end justify-between gap-3">
            <div>
              <h2 className="text-base sm:text-lg font-extrabold text-slate-900">
                {companyName} — {payload.title}
              </h2>
              <p className="text-[11px] text-slate-600 mt-1 persian-num">
                {payload.subtitle ? `${payload.subtitle} | ` : ''}
                تاریخ تنظیم گزارش: {toPersianDigits(new Date().toLocaleDateString('fa-IR'))}
              </p>
            </div>
            <div className="bg-slate-100 border border-slate-300 px-3 py-1.5 rounded-lg text-[11px] font-bold text-slate-800">
              {ceoBadgeText}
            </div>
          </div>

          {payload.kpis && payload.kpis.length > 0 && (
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 text-xs persian-num">
              {payload.kpis.map((k, idx) => (
                <div key={idx} className="p-2.5 border border-slate-300 rounded-lg bg-slate-50">
                  <div className="text-[10px] text-slate-600">{k.label}</div>
                  <div className="text-xs sm:text-sm font-extrabold text-slate-900 mt-0.5">{k.value}</div>
                  {k.note && <div className="text-[9.5px] text-slate-500 mt-0.5">{k.note}</div>}
                </div>
              ))}
            </div>
          )}

          {payload.tables.map((tbl, idx) => (
            <div key={idx} className="space-y-1.5">
              <h3 className="text-xs font-extrabold border-r-4 border-teal-700 pr-2 text-slate-900">
                {tbl.heading}
              </h3>
              <div className="overflow-x-auto">
                <table className="w-full border-collapse border border-slate-300 text-[10.5px] persian-num">
                  <thead>
                    <tr className="bg-slate-100 text-slate-800 font-bold">
                      {tbl.columns.map((c, ci) => (
                        <th key={ci} className="border border-slate-300 p-2 text-right">
                          {c}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {tbl.rows.length > 0 ? (
                      tbl.rows.map((r, ri) => (
                        <tr key={ri} className="even:bg-slate-50/50">
                          {r.map((cell, ci) => (
                            <td key={ci} className="border border-slate-300 p-2">
                              {cell}
                            </td>
                          ))}
                        </tr>
                      ))
                    ) : (
                      <tr>
                        <td
                          colSpan={Math.max(1, tbl.columns.length)}
                          className="border border-slate-300 p-4 text-center text-slate-500"
                        >
                          {tbl.emptyText || 'داده‌ای ثبت نشده است.'}
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          ))}

          <div className="pt-4 mt-4 border-t border-dashed border-slate-400 flex flex-wrap justify-between gap-4 text-[11px] text-slate-700">
            <span>تنظیم‌کننده: سامانه راهبردی منابع انسانی و عملیات معدن</span>
            <span>تایید سرپرست / مدیر مربوطه: ..........................</span>
            <span>امضاء {ceoBadgeText}: ..........................</span>
          </div>
        </div>
      </div>
    </div>
  );
};

interface SectionActionButtonsProps {
  canPrint?: boolean;
  canExportExcel?: boolean;
  onPrint?: () => void;
  onPdf?: () => void;
  onExcel?: () => void;
  compact?: boolean;
}

export const SectionActionButtons: React.FC<SectionActionButtonsProps> = ({
  canPrint = true,
  canExportExcel = true,
  onPrint,
  onPdf,
  onExcel,
  compact = true,
}) => {
  if ((!canPrint || (!onPrint && !onPdf)) && (!canExportExcel || !onExcel)) return null;
  const btnBase = compact
    ? 'inline-flex items-center gap-1 px-2 py-1 rounded-lg text-[10.5px] font-bold border transition-colors cursor-pointer whitespace-nowrap'
    : 'inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-bold border transition-colors cursor-pointer whitespace-nowrap';

  return (
    <div className="flex flex-wrap items-center gap-1.5 shrink-0 no-print">
      {canPrint && onPrint && (
        <button
          type="button"
          onClick={onPrint}
          title="پیش‌نمایش چاپ A4"
          className={`${btnBase} bg-slate-50 hover:bg-slate-200 text-slate-700 border-slate-200`}
        >
          <Printer className="w-3 h-3 text-slate-600" />
          <span>چاپ</span>
        </button>
      )}
      {canPrint && onPdf && (
        <button
          type="button"
          onClick={onPdf}
          title="خروجی PDF رسمی A4"
          className={`${btnBase} bg-rose-50 hover:bg-rose-100 text-rose-700 border-rose-200`}
        >
          <FileText className="w-3 h-3 text-rose-600" />
          <span>PDF</span>
        </button>
      )}
      {canExportExcel && onExcel && (
        <button
          type="button"
          onClick={onExcel}
          title="دانلود فایل اکسل"
          className={`${btnBase} bg-emerald-50 hover:bg-emerald-100 text-emerald-800 border-emerald-200`}
        >
          <FileSpreadsheet className="w-3 h-3 text-emerald-600" />
          <span>اکسل</span>
        </button>
      )}
    </div>
  );
};

