import React, { useEffect, useMemo, useState } from 'react';
import { Download, Search, X, Layers } from 'lucide-react';
import { toPersianDigits } from '../utils/persian';

export interface DrilldownColumn {
  key: string;
  label: string;
  align?: 'right' | 'center' | 'left';
  isNumeric?: boolean;
  highlight?: boolean;
}

export interface DrilldownStatItem {
  label: string;
  value: string;
  tone?: 'neutral' | 'indigo' | 'emerald' | 'amber' | 'rose';
}

export interface DrilldownPayload {
  title: string;
  subtitle?: string;
  summaryStats?: DrilldownStatItem[];
  columns: DrilldownColumn[];
  rows: Record<string, any>[];
  excelSheetName?: string;
  excelFileName?: string;
  searchable?: boolean;
  emptyText?: string;
}

interface DetailDrilldownModalProps {
  payload: DrilldownPayload | null;
  onClose: () => void;
  canExportExcel?: boolean;
}

export const DetailDrilldownModal: React.FC<DetailDrilldownModalProps> = ({
  payload,
  onClose,
  canExportExcel = true,
}) => {
  const [searchTerm, setSearchTerm] = useState('');
  const [pageSize, setPageSize] = useState(50);

  useEffect(() => {
    setSearchTerm('');
    setPageSize(50);
  }, [payload]);

  useEffect(() => {
    if (!payload) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [payload, onClose]);

  const filteredRows = useMemo(() => {
    if (!payload) return [];
    const q = searchTerm.trim().toLowerCase();
    if (!q) return payload.rows;
    return payload.rows.filter((row) =>
      payload.columns.some((col) =>
        String(row[col.key] ?? '')
          .toLowerCase()
          .includes(q)
      )
    );
  }, [payload, searchTerm]);

  if (!payload) return null;

  const visibleRows = filteredRows.slice(0, pageSize);

  const handleExport = () => {
    const excelRows = filteredRows.map((row, idx) => {
      const out: Record<string, any> = { 'ردیف': idx + 1 };
      payload.columns.forEach((col) => {
        out[col.label] = row[`__raw_${col.key}`] ?? row[col.key] ?? '';
      });
      return out;
    });
    void import('../utils/excel').then(({ exportCeoSectionToExcel }) => {
      exportCeoSectionToExcel(
        payload.excelSheetName || 'جزئیات',
        excelRows,
        payload.excelFileName || 'گزارش_جزئیات.xlsx'
      );
    });
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-slate-900/65 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4 no-print"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
      role="dialog"
      aria-modal="true"
      aria-label={payload.title}
    >
      <div className="bg-white w-full sm:max-w-5xl rounded-t-2xl sm:rounded-2xl border border-slate-200 shadow-2xl max-h-[92dvh] flex flex-col overflow-hidden">
        {/* Header */}
        <div className="px-4 sm:px-6 py-4 bg-slate-900 text-white flex items-start justify-between gap-3 shrink-0">
          <div className="min-w-0">
            <h3 className="text-sm sm:text-base font-bold text-white leading-snug">
              {payload.title}
            </h3>
            {payload.subtitle && (
              <p className="text-[11px] sm:text-xs text-slate-300 mt-1 persian-num leading-relaxed">
                {payload.subtitle}
              </p>
            )}
          </div>
          <div className="flex items-center gap-2 shrink-0">
            {canExportExcel && filteredRows.length > 0 && (
              <button
                type="button"
                onClick={handleExport}
                className="flex items-center gap-1.5 px-3 py-2 min-h-[38px] bg-emerald-600 hover:bg-emerald-500 text-white rounded-xl text-xs font-bold transition-colors whitespace-nowrap cursor-pointer"
              >
                <Download className="w-3.5 h-3.5 shrink-0" />
                <span className="hidden sm:inline">خروجی اکسل جزئیات</span>
                <span className="sm:hidden">اکسل</span>
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              aria-label="بستن پنجره جزئیات"
              className="p-2 min-h-[38px] min-w-[38px] flex items-center justify-center rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200 transition-colors cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Summary Strip & Instant Search */}
        <div className="p-4 sm:px-6 bg-slate-50 border-b border-slate-200 space-y-3 shrink-0">
          {payload.summaryStats && payload.summaryStats.length > 0 && (
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
              {payload.summaryStats.map((st, idx) => {
                const valueTone =
                  st.tone === 'emerald'
                    ? 'text-emerald-700'
                    : st.tone === 'indigo'
                    ? 'text-indigo-700'
                    : st.tone === 'amber'
                    ? 'text-amber-700'
                    : st.tone === 'rose'
                    ? 'text-rose-700'
                    : 'text-slate-900';
                return (
                  <div
                    key={idx}
                    className="bg-white px-3 py-2.5 rounded-xl border border-slate-200 min-w-0"
                  >
                    <div className="text-[10.5px] text-slate-500 truncate">{st.label}</div>
                    <div
                      className={`text-xs sm:text-sm font-extrabold mt-0.5 tabular-nums persian-num truncate ${valueTone}`}
                    >
                      {st.value}
                    </div>
                  </div>
                );
              })}
            </div>
          )}

          {(payload.searchable ?? true) && payload.rows.length > 0 && (
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
              <div className="relative flex-1">
                <input
                  type="text"
                  value={searchTerm}
                  onChange={(e) => setSearchTerm(e.target.value)}
                  placeholder="جستجوی سریع در بین ردیف‌های جزئیات (نام، کد پرسنلی، واحد، پست، شرح)..."
                  className="w-full min-h-[40px] pr-9 pl-3 py-2 bg-white border border-slate-200 rounded-xl text-xs text-slate-900 focus:outline-hidden focus:ring-2 focus:ring-indigo-500 persian-num"
                />
                <Search className="w-4 h-4 text-slate-400 absolute right-3 top-1/2 -translate-y-1/2" />
              </div>
              <div className="text-[11px] font-semibold text-slate-600 whitespace-nowrap persian-num">
                تعداد ردیف: <b className="text-slate-900">{toPersianDigits(filteredRows.length)}</b> مورد
              </div>
            </div>
          )}
        </div>

        {/* Table Body */}
        <div className="flex-1 overflow-auto p-3 sm:p-5">
          {filteredRows.length === 0 ? (
            <div className="p-8 text-center text-xs text-slate-500 bg-slate-50 rounded-xl border border-slate-200">
              {payload.emptyText || 'موردی برای نمایش در این بخش ثبت نشده است.'}
            </div>
          ) : (
            <div className="space-y-3">
              <div className="overflow-x-auto border border-slate-200 rounded-xl">
                <table className="w-full text-right text-xs min-w-[640px]">
                  <thead>
                    <tr className="bg-slate-100/80 border-b border-slate-200 text-slate-700 font-bold">
                      <th className="py-2.5 px-3 text-center w-12">ردیف</th>
                      {payload.columns.map((col) => (
                        <th
                          key={col.key}
                          className={`py-2.5 px-3 whitespace-nowrap ${
                            col.align === 'center'
                              ? 'text-center'
                              : col.align === 'left'
                              ? 'text-left'
                              : 'text-right'
                          }`}
                        >
                          {col.label}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {visibleRows.map((row, idx) => (
                      <tr key={idx} className="hover:bg-slate-50/90 transition-colors">
                        <td className="py-2.5 px-3 text-center text-slate-500 tabular-nums persian-num">
                          {toPersianDigits(idx + 1)}
                        </td>
                        {payload.columns.map((col) => (
                          <td
                            key={col.key}
                            className={`py-2.5 px-3 ${
                              col.align === 'center'
                                ? 'text-center'
                                : col.align === 'left'
                                ? 'text-left'
                                : 'text-right'
                            } ${col.isNumeric ? 'tabular-nums persian-num whitespace-nowrap' : ''} ${
                              col.highlight ? 'font-bold text-slate-900' : 'text-slate-700'
                            }`}
                          >
                            {row[col.key] ?? '—'}
                          </td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              {filteredRows.length > pageSize && (
                <div className="flex items-center justify-center pt-1">
                  <button
                    type="button"
                    onClick={() => setPageSize((p) => p + 50)}
                    className="px-4 py-2 min-h-[38px] bg-slate-100 hover:bg-slate-200 text-slate-800 rounded-xl text-xs font-bold transition-colors cursor-pointer persian-num"
                  >
                    نمایش ۵۰ ردیف بیشتر (باقیمانده: {toPersianDigits(filteredRows.length - pageSize)} ردیف)
                  </button>
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};

interface ModulePageHeaderProps {
  title: string;
  subtitle?: string;
  icon?: React.ComponentType<{ className?: string }>;
  iconBgClass?: string;
  actions?: React.ReactNode;
  subBar?: React.ReactNode;
  variant?: 'light' | 'dark';
}

export const ModulePageHeader: React.FC<ModulePageHeaderProps> = ({
  title,
  subtitle,
  icon: Icon = Layers,
  iconBgClass = 'bg-indigo-50 text-indigo-600 border-indigo-200',
  actions,
  subBar,
  variant = 'light',
}) => {
  const isDark = variant === 'dark';
  return (
    <div
      className={`p-4 sm:p-5 rounded-2xl border space-y-4 no-print ${
        isDark
          ? 'bg-slate-900 text-white border-slate-800'
          : 'bg-white text-slate-900 border-slate-200'
      }`}
    >
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3.5">
        <div className="flex items-start gap-3 min-w-0">
          <div
            className={`w-10 h-10 sm:w-11 sm:h-11 rounded-xl border flex items-center justify-center shrink-0 ${iconBgClass}`}
          >
            <Icon className="w-5 h-5" />
          </div>
          <div className="min-w-0">
            <h2
              className={`text-base sm:text-lg font-extrabold tracking-tight leading-snug ${
                isDark ? 'text-white' : 'text-slate-900'
              }`}
            >
              {title}
            </h2>
            {subtitle && (
              <p
                className={`text-xs mt-1 leading-relaxed ${
                  isDark ? 'text-slate-300' : 'text-slate-600'
                }`}
              >
                {subtitle}
              </p>
            )}
          </div>
        </div>
        {actions && <div className="flex flex-wrap items-center gap-2 shrink-0">{actions}</div>}
      </div>
      {subBar && (
        <div className={`pt-3 border-t ${isDark ? 'border-slate-800' : 'border-slate-100'}`}>
          {subBar}
        </div>
      )}
    </div>
  );
};
