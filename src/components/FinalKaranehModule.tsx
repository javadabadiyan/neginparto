import React, { useState, useEffect, useMemo } from 'react';
import {
  Send,
  Download,
  Edit2,
  Trash2,
  ArrowUpRight,
  ArrowDownRight,
  Calendar,
  AlertCircle,
  X,
  Briefcase,
  Building2,
  RotateCcw,
  ArrowLeftRight,
  CheckSquare,
  CheckCircle2,
  Sparkles,
  Undo2,
  RefreshCw,
  AlertTriangle,
  UserCheck,
  Check,
  Clock
} from 'lucide-react';
import { KaranehRecord, KaranehComparisonRow, Personnel } from '../types';
import {
  formatRial,
  formatPercent,
  toPersianDigits,
  toEnglishDigits,
  PERSIAN_MONTHS,
  YEARS_LIST,
  parsePeriod,
  buildPeriod,
  getPeriodLabel,
  getPreviousPeriodId,
  numberToPersianWords
} from '../utils/persian';
import { exportFinalKaranehToExcel, exportAllFinalKaranehMonthsToExcel } from '../utils/excel';
import { TablePagination } from './TablePagination';
import { EditorStampCell } from './EditorStampCell';
import { buildDuplicateIndex, normalizeDuplicateKey } from '../utils/duplicates';

interface FinalKaranehModuleProps {
  karanehList: KaranehRecord[];
  personnelList?: Personnel[];
  onSaveKaraneh: (record: Partial<KaranehRecord>) => Promise<boolean>;
  onDeleteKaraneh: (id: string) => Promise<boolean>;
  onBatchDeleteKaraneh: (ids: string[]) => Promise<boolean>;
  onDeleteAllKaraneh?: (period?: string, scope?: 'all' | 'submitted') => Promise<boolean>;
  onReopenKaraneh: (period: string, department?: string) => Promise<boolean>;
  canEdit?: boolean;
  canDelete?: boolean;
  canDeleteAll?: boolean;
  canExportExcel?: boolean;
  onRefreshData?: () => Promise<void> | void;
  isRefreshing?: boolean;
}

interface UnitSummaryRow {
  department: string;
  employeesCount: number;
  totalPrevious: number;
  totalCurrent: number;
  diffAmount: number;
  diffPercent: number;
  submittedAt?: string;
  submittedByName?: string;
}

export const FinalKaranehModule: React.FC<FinalKaranehModuleProps> = ({
  karanehList,
  personnelList = [],
  onSaveKaraneh,
  onDeleteKaraneh,
  onBatchDeleteKaraneh,
  onDeleteAllKaraneh,
  onReopenKaraneh,
  canEdit = false,
  canDelete = false,
  canDeleteAll = false,
  canExportExcel = false,
  onRefreshData,
  isRefreshing = false
}) => {
  const allSubmittedRecords = useMemo(
    () => karanehList.filter((k) => k.status === 'submitted'),
    [karanehList]
  );

  const submittedPeriods = useMemo(() => {
    return Array.from(new Set(allSubmittedRecords.map((k) => k.period).filter(Boolean))).sort().reverse();
  }, [allSubmittedRecords]);

  // Period selectors (default to latest submitted period if any, else 1403-08)
  const initialPeriod = submittedPeriods[0] || '1403-08';
  const initialParsed = parsePeriod(initialPeriod);
  const initialPrevParsed = parsePeriod(getPreviousPeriodId(initialPeriod));

  const [currentYear, setCurrentYear] = useState<string>(initialParsed.year);
  const [currentMonthIndex, setCurrentMonthIndex] = useState<number>(initialParsed.monthIndex);
  const [prevYear, setPrevYear] = useState<string>(initialPrevParsed.year);
  const [prevMonthIndex, setPrevMonthIndex] = useState<number>(initialPrevParsed.monthIndex);
  const [hasAutoAlignedPeriod, setHasAutoAlignedPeriod] = useState<boolean>(submittedPeriods.length > 0);

  useEffect(() => {
    if (!hasAutoAlignedPeriod && submittedPeriods.length > 0) {
      const latest = submittedPeriods[0];
      const p = parsePeriod(latest);
      const pp = parsePeriod(getPreviousPeriodId(latest));
      setCurrentYear(p.year);
      setCurrentMonthIndex(p.monthIndex);
      setPrevYear(pp.year);
      setPrevMonthIndex(pp.monthIndex);
      setHasAutoAlignedPeriod(true);
    }
  }, [submittedPeriods, hasAutoAlignedPeriod]);

  const currentPeriod = buildPeriod(currentYear, currentMonthIndex);
  const previousPeriod = buildPeriod(prevYear, prevMonthIndex);

  // Export month selector ('current' | 'all' | 'custom' | 'YYYY-MM')
  const [exportChoice, setExportChoice] = useState<string>('current');
  const [customExportYear, setCustomExportYear] = useState<string>(initialParsed.year);
  const [customExportMonthIndex, setCustomExportMonthIndex] = useState<number>(initialParsed.monthIndex);

  const submittedCountByPeriod = useMemo(() => {
    const counts = new Map<string, number>();
    for (const r of allSubmittedRecords) {
      if (!r.period) continue;
      counts.set(r.period, (counts.get(r.period) || 0) + 1);
    }
    return counts;
  }, [allSubmittedRecords]);

  // Filters
  const [searchTerm, setSearchTerm] = useState('');
  const [filterDepartment, setFilterDepartment] = useState<string>('all');
  const [filterTrend, setFilterTrend] = useState<string>('all');
  const [onlyDuplicates, setOnlyDuplicates] = useState(false);
  const [currentPage, setCurrentPage] = useState(1);
  const [pageSize, setPageSize] = useState(50);

  // Selection & Modals
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [editingRecord, setEditingRecord] = useState<KaranehRecord | null>(null);
  const [editForm, setEditForm] = useState({
    firstName: '',
    lastName: '',
    position: '',
    department: '',
    finalKaraneh: 0,
    notes: ''
  });
  const [editError, setEditError] = useState('');
  const [savingEdit, setSavingEdit] = useState(false);

  const [deleteTarget, setDeleteTarget] = useState<KaranehRecord | null>(null);
  const [confirmBatchDeleteOpen, setConfirmBatchDeleteOpen] = useState(false);
  const [confirmDeleteAllOpen, setConfirmDeleteAllOpen] = useState(false);
  const [deleteAllScope, setDeleteAllScope] = useState<'period' | 'all'>('period');
  const [batchDeleting, setBatchDeleting] = useState(false);
  const [reopeningUnit, setReopeningUnit] = useState<string | null>(null);

  // Duplicate Resolution State
  const [selectedFinalByGroup, setSelectedFinalByGroup] = useState<Record<string, string>>({});
  const [resolutionMode, setResolutionMode] = useState<'delete' | 'draft'>(canDelete ? 'delete' : 'draft');
  const [resolvingGroupKey, setResolvingGroupKey] = useState<string | null>(null);
  const [resolvingAllDuplicates, setResolvingAllDuplicates] = useState(false);
  const [highlightedDupKey, setHighlightedDupKey] = useState<string | null>(null);
  const [resolutionFeedback, setResolutionFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  useEffect(() => {
    setResolutionMode((prev) => {
      if (prev === 'delete' && !canDelete && canEdit) return 'draft';
      if (prev === 'draft' && !canEdit && canDelete) return 'delete';
      return prev;
    });
  }, [canDelete, canEdit]);

  const handleSelectPeriodShortcut = (period: string) => {
    const p = parsePeriod(period);
    const pp = parsePeriod(getPreviousPeriodId(period));
    setCurrentYear(p.year);
    setCurrentMonthIndex(p.monthIndex);
    setPrevYear(pp.year);
    setPrevMonthIndex(pp.monthIndex);
  };

  const handleAutoSetPreviousMonth = () => {
    const pp = parsePeriod(getPreviousPeriodId(currentPeriod));
    setPrevYear(pp.year);
    setPrevMonthIndex(pp.monthIndex);
  };

  // Records for selected currentPeriod (only submitted!) and previousPeriod (all records for comparison baseline)
  const currentSubmittedRecords = useMemo(
    () => allSubmittedRecords.filter((k) => k.period === currentPeriod),
    [allSubmittedRecords, currentPeriod]
  );

  const { submittedById, submittedByCode } = useMemo(() => {
    const byId = new Map<string, KaranehRecord>();
    const byCode = new Map<string, KaranehRecord>();
    for (const k of currentSubmittedRecords) {
      if (k.id) byId.set(k.id, k);
      const code = String(k.personnelCode || '').trim();
      if (code && !byCode.has(code)) byCode.set(code, k);
    }
    return { submittedById: byId, submittedByCode: byCode };
  }, [currentSubmittedRecords]);

  useEffect(() => {
    setSelectedIds((prev) => {
      if (prev.length === 0) return prev;
      const filtered = prev.filter((id) => submittedById.has(id));
      return filtered.length === prev.length ? prev : filtered;
    });
  }, [submittedById]);

  const personnelByCode = useMemo(() => {
    const map = new Map<string, Personnel>();
    personnelList.forEach((p) => {
      const code = normalizeDuplicateKey(p.personnelCode);
      if (code) map.set(code, p);
    });
    return map;
  }, [personnelList]);

  const computePeriodComparison = (
    targetPeriod: string,
    comparePeriod: string,
    deptFilter = 'all'
  ): { rows: KaranehComparisonRow[]; unitSummaries: UnitSummaryRow[] } => {
    const submittedForPeriod = allSubmittedRecords.filter(
      (k) => k.period === targetPeriod && (deptFilter === 'all' || (k.department || 'عمومی') === deptFilter)
    );
    const compareMap = new Map<string, KaranehRecord>();
    karanehList
      .filter((k) => k.period === comparePeriod)
      .forEach((p) => {
        const normCode = normalizeDuplicateKey(p.personnelCode);
        if (!normCode) return;
        const prevExisting = compareMap.get(normCode);
        if (!prevExisting || (p.status === 'submitted' && prevExisting.status !== 'submitted')) {
          compareMap.set(normCode, p);
        }
      });

    const rows: KaranehComparisonRow[] = submittedForPeriod.map((curr) => {
      const code = String(curr.personnelCode).trim();
      const prev = compareMap.get(normalizeDuplicateKey(code));
      const pMatch = personnelByCode.get(normalizeDuplicateKey(code));
      const prevFinal = prev ? Number(prev.finalKaraneh || 0) : 0;
      const currFinal = Number(curr.finalKaraneh || 0);
      const diffAmount = currFinal - prevFinal;
      const diffPercent =
        prevFinal > 0
          ? Number(((diffAmount / prevFinal) * 100).toFixed(1))
          : currFinal > 0
          ? 100
          : 0;
      const trend: 'increase' | 'decrease' | 'unchanged' | 'new' = !prev
        ? 'new'
        : diffAmount > 0
        ? 'increase'
        : diffAmount < 0
        ? 'decrease'
        : 'unchanged';

      const rawFull = String(curr.fullName || pMatch?.fullName || '').trim();
      const parts = rawFull ? rawFull.split(/\s+/).filter(Boolean) : [];
      const firstName = String(curr.firstName || '').trim() || String(pMatch?.firstName || '').trim() || parts[0] || '';
      const lastName = String(curr.lastName || '').trim() || String(pMatch?.lastName || '').trim() || parts.slice(1).join(' ') || '';

      return {
        id: curr.id,
        personnelCode: curr.personnelCode,
        firstName,
        lastName,
        fullName: `${firstName} ${lastName}`.trim() || rawFull,
        department: curr.department || 'عمومی',
        position: curr.position || '',
        currentKaraneh: currFinal,
        previousKaraneh: prevFinal,
        diffAmount,
        diffPercent,
        trend,
        notes: curr.notes || '',
        status: 'submitted',
        submittedAt: curr.submittedAt,
        submittedBy: curr.submittedBy,
        submittedByName: curr.submittedByName,
        updatedAt: curr.updatedAt,
        updatedByName: curr.updatedByName,
        updatedByUsername: curr.updatedByUsername,
        createdByUserId: curr.createdByUserId,
        createdByUsername: curr.createdByUsername,
        createdByName: curr.createdByName,
      };
    });

    const grouped = new Map<string, UnitSummaryRow>();
    rows.forEach((row) => {
      const dept = row.department || 'عمومی';
      const existing = grouped.get(dept) || {
        department: dept,
        employeesCount: 0,
        totalPrevious: 0,
        totalCurrent: 0,
        diffAmount: 0,
        diffPercent: 0,
        submittedAt: row.submittedAt,
        submittedByName: row.submittedByName
      };
      existing.employeesCount += 1;
      existing.totalPrevious += row.previousKaraneh;
      existing.totalCurrent += row.currentKaraneh;
      if (!existing.submittedAt && row.submittedAt) existing.submittedAt = row.submittedAt;
      if (!existing.submittedByName && row.submittedByName) existing.submittedByName = row.submittedByName;
      grouped.set(dept, existing);
    });

    const summaries = Array.from(grouped.values())
      .map((u) => {
        const diffAmount = u.totalCurrent - u.totalPrevious;
        const diffPercent =
          u.totalPrevious > 0
            ? Number(((diffAmount / u.totalPrevious) * 100).toFixed(1))
            : u.totalCurrent > 0
            ? 100
            : 0;
        return { ...u, diffAmount, diffPercent };
      })
      .sort((a, b) => b.totalCurrent - a.totalCurrent);

    return { rows, unitSummaries: summaries };
  };

  const { rows: comparisonRows, unitSummaries } = useMemo(
    () => computePeriodComparison(currentPeriod, previousPeriod),
    [allSubmittedRecords, karanehList, personnelByCode, currentPeriod, previousPeriod]
  );

  const departments = useMemo(
    () => Array.from(new Set(comparisonRows.map((r) => r.department))).filter(Boolean),
    [comparisonRows]
  );

  // Overall KPIs
  const totalCurrent = comparisonRows.reduce((s, r) => s + r.currentKaraneh, 0);
  const totalPrevious = comparisonRows.reduce((s, r) => s + r.previousKaraneh, 0);
  const totalDiff = totalCurrent - totalPrevious;
  const growthPercent =
    totalPrevious > 0 ? Number(((totalDiff / totalPrevious) * 100).toFixed(1)) : totalCurrent > 0 ? 100 : 0;

  const personnelNationalIdByCode = useMemo(() => {
    const map = new Map<string, string>();
    personnelList.forEach((p) => {
      const code = normalizeDuplicateKey(p.personnelCode);
      if (code && p.nationalId) map.set(code, p.nationalId);
    });
    return map;
  }, [personnelList]);

  const duplicateIndex = useMemo(
    () =>
      buildDuplicateIndex(
        comparisonRows,
        (r) => r.personnelCode,
        (r) => personnelNationalIdByCode.get(normalizeDuplicateKey(r.personnelCode)) || ''
      ),
    [comparisonRows, personnelNationalIdByCode]
  );

  // Build interactive duplicate groups for separate verification & resolution
  const duplicateGroups = useMemo(() => {
    const byKey = new Map<string, KaranehComparisonRow[]>();
    for (const r of comparisonRows) {
      const codeKey = normalizeDuplicateKey(r.personnelCode);
      const nid = personnelNationalIdByCode.get(codeKey) || '';
      const nidKey = normalizeDuplicateKey(nid);
      const groupKey = codeKey ? `code:${codeKey}` : nidKey ? `nid:${nidKey}` : '';
      if (!groupKey) continue;
      const arr = byKey.get(groupKey) || [];
      arr.push(r);
      byKey.set(groupKey, arr);
    }

    const groups: Array<{
      key: string;
      personnelCode: string;
      nationalId: string;
      fullName: string;
      entries: Array<{
        row: KaranehComparisonRow;
        record?: KaranehRecord;
        entryId: string;
        senderName: string;
        senderUsername: string;
        submittedTime: string;
      }>;
      hasDifferentAmounts: boolean;
      hasDifferentUnits: boolean;
      hasMultipleSenders: boolean;
    }> = [];

    byKey.forEach((rowsInGroup, key) => {
      if (rowsInGroup.length <= 1) return;
      const entries = rowsInGroup.map((row, idx) => {
        const record = row.id ? submittedById.get(row.id) : undefined;
        const entryId = String(row.id || record?.id || `${key}-${idx}`);
        const senderName =
          String(
            row.submittedByName ||
              record?.submittedByName ||
              row.createdByName ||
              record?.createdByName ||
              row.updatedByName ||
              record?.updatedByName ||
              'کاربر واحد'
          ).trim();
        const senderUsername =
          String(
            row.submittedBy ||
              record?.submittedBy ||
              row.createdByUsername ||
              record?.createdByUsername ||
              row.updatedByUsername ||
              record?.updatedByUsername ||
              ''
          ).trim();
        const submittedTime = String(row.submittedAt || record?.submittedAt || row.updatedAt || record?.updatedAt || '—').trim();
        return {
          row,
          record,
          entryId,
          senderName,
          senderUsername,
          submittedTime,
        };
      });

      const distinctAmounts = new Set(entries.map((e) => e.row.currentKaraneh));
      const distinctUnits = new Set(entries.map((e) => e.row.department));
      const distinctSenders = new Set(entries.map((e) => e.senderUsername || e.senderName));
      const firstRow = entries[0].row;
      const nid = personnelNationalIdByCode.get(normalizeDuplicateKey(firstRow.personnelCode)) || '';

      groups.push({
        key,
        personnelCode: firstRow.personnelCode,
        nationalId: nid,
        fullName: firstRow.fullName || `${firstRow.firstName || ''} ${firstRow.lastName || ''}`.trim() || 'نامشخص',
        entries,
        hasDifferentAmounts: distinctAmounts.size > 1,
        hasDifferentUnits: distinctUnits.size > 1,
        hasMultipleSenders: distinctSenders.size > 1,
      });
    });

    return groups.sort((a, b) => b.entries.length - a.entries.length || a.personnelCode.localeCompare(b.personnelCode, 'en'));
  }, [comparisonRows, submittedById, personnelNationalIdByCode]);

  const uniqueEmployeesCount = useMemo(() => {
    const keys = new Set<string>();
    comparisonRows.forEach((r, idx) => {
      const k = normalizeDuplicateKey(r.personnelCode);
      keys.add(k || `row:${r.id || idx}`);
    });
    return keys.size;
  }, [comparisonRows]);

  const duplicateCountByDepartment = useMemo(() => {
    const counts = new Map<string, number>();
    comparisonRows.forEach((r) => {
      if (duplicateIndex.isDuplicateRow(r)) {
        const d = r.department || 'عمومی';
        counts.set(d, (counts.get(d) || 0) + 1);
      }
    });
    return counts;
  }, [comparisonRows, duplicateIndex]);

  useEffect(() => {
    setSelectedFinalByGroup((prev) => {
      const next: Record<string, string> = {};
      let changed = Object.keys(prev).length !== duplicateGroups.length;
      for (const g of duplicateGroups) {
        const existingPick = prev[g.key];
        const valid = existingPick && g.entries.some((e) => e.entryId === existingPick);
        if (valid) {
          next[g.key] = existingPick;
        } else {
          // Default to the latest entry (last submitted/updated)
          const latestEntry = [...g.entries].sort((a, b) =>
            String(b.submittedTime || '').localeCompare(String(a.submittedTime || ''), 'en')
          )[0] || g.entries[g.entries.length - 1];
          next[g.key] = latestEntry.entryId;
          changed = true;
        }
      }
      return changed ? next : prev;
    });
  }, [duplicateGroups]);

  const applyAutoPickPreset = (mode: 'latest' | 'highest' | 'lowest') => {
    const next: Record<string, string> = {};
    for (const g of duplicateGroups) {
      const sorted = [...g.entries].sort((a, b) => {
        if (mode === 'highest') return b.row.currentKaraneh - a.row.currentKaraneh;
        if (mode === 'lowest') return a.row.currentKaraneh - b.row.currentKaraneh;
        return String(b.submittedTime || '').localeCompare(String(a.submittedTime || ''), 'en');
      });
      if (sorted[0]) next[g.key] = sorted[0].entryId;
    }
    setSelectedFinalByGroup(next);
  };

  const resolveRejectedEntries = async (
    rejectedEntries: Array<{ record?: KaranehRecord; entryId: string }>,
    labelForFeedback: string
  ): Promise<boolean> => {
    const validIds = rejectedEntries.map((e) => e.record?.id || e.entryId).filter(Boolean);
    if (validIds.length === 0) return false;
    setResolutionFeedback(null);

    if (resolutionMode === 'delete' && canDelete) {
      const ok = await onBatchDeleteKaraneh(validIds);
      setResolutionFeedback({
        type: ok ? 'success' : 'error',
        text: ok
          ? `نسخه نهایی تأیید شد و ${toPersianDigits(validIds.length)} ردیف تکراری اضافی (${labelForFeedback}) حذف گردید.`
          : 'خطا در حذف ردیف‌های تکراری.',
      });
      return ok;
    }

    if (canEdit) {
      let successCount = 0;
      for (const item of rejectedEntries) {
        if (!item.record) continue;
        const ok = await onSaveKaraneh({
          ...item.record,
          status: 'draft',
          submittedAt: '',
          submittedBy: '',
          submittedByName: '',
        });
        if (ok) successCount++;
      }
      const allOk = successCount > 0;
      setResolutionFeedback({
        type: allOk ? 'success' : 'error',
        text: allOk
          ? `نسخه نهایی تأیید شد و ${toPersianDigits(successCount)} ردیف اضافی (${labelForFeedback}) به پیش‌نویس واحد بازگردانده شد.`
          : 'خطا در بازگرداندن ردیف‌های تکراری به پیش‌نویس.',
      });
      return allOk;
    }

    return false;
  };

  const handleConfirmSingleDuplicate = async (group: (typeof duplicateGroups)[number]) => {
    const chosenId = selectedFinalByGroup[group.key] || group.entries[0]?.entryId;
    const rejected = group.entries.filter((e) => e.entryId !== chosenId);
    if (rejected.length === 0) return;
    setResolvingGroupKey(group.key);
    await resolveRejectedEntries(rejected, `${group.fullName} - کد ${toPersianDigits(group.personnelCode)}`);
    setResolvingGroupKey(null);
  };

  const handleConfirmAllDuplicates = async () => {
    const allRejected: Array<{ record?: KaranehRecord; entryId: string }> = [];
    for (const g of duplicateGroups) {
      const chosenId = selectedFinalByGroup[g.key] || g.entries[0]?.entryId;
      g.entries.forEach((e) => {
        if (e.entryId !== chosenId) allRejected.push(e);
      });
    }
    if (allRejected.length === 0) return;
    setResolvingAllDuplicates(true);
    await resolveRejectedEntries(allRejected, `${toPersianDigits(duplicateGroups.length)} پرسنل تکراری`);
    setResolvingAllDuplicates(false);
  };

  const jumpToDuplicateGroup = (personnelCode: string) => {
    const key = `code:${normalizeDuplicateKey(personnelCode)}`;
    setHighlightedDupKey(key);
    const el = document.getElementById(`dup-group-${normalizeDuplicateKey(personnelCode)}`);
    if (el) {
      el.scrollIntoView({ behavior: 'smooth', block: 'center' });
    } else {
      const panel = document.getElementById('final-karaneh-duplicates-panel');
      panel?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  };

  // Filtered rows
  const filteredRows = useMemo(() => {
    const term = searchTerm.trim().toLowerCase();
    return comparisonRows.filter((r) => {
      const nid = personnelNationalIdByCode.get(normalizeDuplicateKey(r.personnelCode)) || '';
      const matchesSearch =
        !term ||
        (r.firstName || '').toLowerCase().includes(term) ||
        (r.lastName || '').toLowerCase().includes(term) ||
        r.fullName.toLowerCase().includes(term) ||
        r.personnelCode.toLowerCase().includes(term) ||
        nid.toLowerCase().includes(term) ||
        r.department.toLowerCase().includes(term) ||
        r.position.toLowerCase().includes(term);
      const matchesDept = filterDepartment === 'all' || r.department === filterDepartment;
      const matchesTrend = filterTrend === 'all' || r.trend === filterTrend;
      const matchesDup = !onlyDuplicates || duplicateIndex.isDuplicateRow(r);
      return matchesSearch && matchesDept && matchesTrend && matchesDup;
    });
  }, [comparisonRows, searchTerm, filterDepartment, filterTrend, onlyDuplicates, duplicateIndex, personnelNationalIdByCode]);

  useEffect(() => {
    setCurrentPage(1);
  }, [searchTerm, filterDepartment, filterTrend, onlyDuplicates, currentPeriod, previousPeriod]);

  const totalPages = Math.max(1, Math.ceil(filteredRows.length / pageSize));
  const safePage = Math.min(currentPage, totalPages);
  const paginatedRows = useMemo(
    () => filteredRows.slice((safePage - 1) * pageSize, safePage * pageSize),
    [filteredRows, safePage, pageSize]
  );

  const selectedIdSet = useMemo(() => new Set(selectedIds), [selectedIds]);
  const filteredRecordIds = useMemo(
    () => filteredRows.map((r) => r.id).filter((id): id is string => Boolean(id)),
    [filteredRows]
  );
  const allFilteredSelected = useMemo(
    () => filteredRecordIds.length > 0 && filteredRecordIds.every((id) => selectedIdSet.has(id)),
    [filteredRecordIds, selectedIdSet]
  );

  const toggleSelectAll = () => {
    if (allFilteredSelected) {
      const filteredSet = new Set(filteredRecordIds);
      setSelectedIds((prev) => prev.filter((id) => !filteredSet.has(id)));
    } else {
      setSelectedIds((prev) => Array.from(new Set([...prev, ...filteredRecordIds])));
    }
  };

  const toggleSelectOne = (id: string) => {
    setSelectedIds((prev) => (prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]));
  };

  // Edit Handlers
  const handleOpenEdit = (row: KaranehComparisonRow) => {
    const rec =
      (row.id ? submittedById.get(row.id) : undefined) ||
      submittedByCode.get(String(row.personnelCode || '').trim());
    if (!rec) return;
    setEditingRecord(rec);
    setEditError('');
    const parts = (rec.fullName || '').trim().split(/\s+/).filter(Boolean);
    setEditForm({
      firstName: rec.firstName || row.firstName || parts[0] || '',
      lastName: rec.lastName || row.lastName || parts.slice(1).join(' ') || '',
      position: rec.position || '',
      department: rec.department || '',
      finalKaraneh: Number(rec.finalKaraneh || 0),
      notes: rec.notes || ''
    });
  };

  const handleSaveEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingRecord) return;
    setEditError('');
    const fn = editForm.firstName.trim();
    const ln = editForm.lastName.trim();
    if (!fn && !ln) {
      setEditError('لطفاً نام و نام خانوادگی را وارد کنید.');
      return;
    }
    setSavingEdit(true);
    const ok = await onSaveKaraneh({
      ...editingRecord,
      firstName: fn,
      lastName: ln,
      fullName: `${fn} ${ln}`.trim(),
      position: editForm.position.trim(),
      department: editForm.department.trim(),
      finalKaraneh: Number(toEnglishDigits(editForm.finalKaraneh)) || 0,
      baseKaraneh: Number(toEnglishDigits(editForm.finalKaraneh)) || 0,
      notes: editForm.notes.trim(),
      status: 'submitted'
    });
    setSavingEdit(false);
    if (ok) {
      setEditingRecord(null);
    } else {
      setEditError('ذخیره تغییرات با خطا مواجه شد.');
    }
  };

  // Delete Handlers
  const handleConfirmDeleteOne = async () => {
    if (!deleteTarget) return;
    await onDeleteKaraneh(deleteTarget.id);
    setDeleteTarget(null);
  };

  const handleConfirmBatchDelete = async () => {
    if (selectedIds.length === 0) return;
    setBatchDeleting(true);
    const ok = await onBatchDeleteKaraneh(selectedIds);
    setBatchDeleting(false);
    if (ok) {
      setSelectedIds([]);
      setConfirmBatchDeleteOpen(false);
    }
  };

  const handleConfirmDeleteAll = async () => {
    if (!onDeleteAllKaraneh) return;
    setBatchDeleting(true);
    const ok = await onDeleteAllKaraneh(
      deleteAllScope === 'period' ? currentPeriod : undefined,
      'submitted'
    );
    setBatchDeleting(false);
    if (ok) {
      setSelectedIds([]);
      setConfirmDeleteAllOpen(false);
    }
  };

  const handleReopenUnit = async (dept: string) => {
    setReopeningUnit(dept);
    await onReopenKaraneh(currentPeriod, dept);
    setReopeningUnit(null);
  };

  const resolvedExportPeriod =
    exportChoice === 'current'
      ? currentPeriod
      : exportChoice === 'custom'
      ? buildPeriod(customExportYear, customExportMonthIndex)
      : exportChoice;

  const exportRowCount =
    exportChoice === 'all'
      ? allSubmittedRecords.length
      : exportChoice === 'current' || resolvedExportPeriod === currentPeriod
      ? filteredRows.length
      : submittedCountByPeriod.get(resolvedExportPeriod) || 0;

  const handleExportSpecificPeriod = (targetPeriod: string) => {
    if (targetPeriod === currentPeriod) {
      const activeUnitSummaries =
        filterDepartment === 'all'
          ? unitSummaries
          : unitSummaries.filter((u) => u.department === filterDepartment);
      exportFinalKaranehToExcel(
        filteredRows,
        activeUnitSummaries,
        getPeriodLabel(currentPeriod),
        getPeriodLabel(previousPeriod)
      );
      return;
    }

    const compPrev = getPreviousPeriodId(targetPeriod);
    const { rows, unitSummaries: summaries } = computePeriodComparison(
      targetPeriod,
      compPrev,
      filterDepartment
    );
    exportFinalKaranehToExcel(
      rows,
      summaries,
      getPeriodLabel(targetPeriod),
      getPeriodLabel(compPrev)
    );
  };

  const handleExportAll = () => {
    if (exportChoice === 'all') {
      const periodsPayload = submittedPeriods.map((pId) => {
        const compPrev = getPreviousPeriodId(pId);
        const { rows, unitSummaries: summaries } = computePeriodComparison(pId, compPrev, filterDepartment);
        return {
          periodId: pId,
          periodLabel: getPeriodLabel(pId),
          previousPeriodLabel: getPeriodLabel(compPrev),
          rows,
          unitSummaries: summaries,
        };
      });
      exportAllFinalKaranehMonthsToExcel(periodsPayload);
      return;
    }

    handleExportSpecificPeriod(resolvedExportPeriod);
  };

  const handleExportSingleUnit = (unit: UnitSummaryRow) => {
    const unitRows = comparisonRows.filter((r) => r.department === unit.department);
    exportFinalKaranehToExcel(
      unitRows,
      [unit],
      getPeriodLabel(currentPeriod),
      getPeriodLabel(previousPeriod),
      `کارانه_نهایی_${unit.department}_${getPeriodLabel(currentPeriod)}.xlsx`
    );
  };

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="bg-white p-4 sm:p-5 rounded-2xl border border-slate-200 shadow-xs flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div>
          <div className="flex items-center gap-2">
            <div className="w-9 h-9 rounded-xl bg-violet-100 text-violet-700 flex items-center justify-center shrink-0">
              <Send className="w-5 h-5" />
            </div>
            <div>
              <h2 className="text-base sm:text-lg font-bold text-slate-900">
                کارانه نهایی ارسالی واحدها (تجمیع، آنالیز رشد و خروجی جامع)
              </h2>
              <p className="text-xs text-slate-600 mt-0.5">
                تمامی کارانه‌های تأیید و ارسال‌شده توسط مدیران واحدها در این صفحه تجمیع و با ماه قبل مقایسه می‌شوند
              </p>
            </div>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {onRefreshData && (
            <button
              type="button"
              onClick={() => onRefreshData()}
              disabled={Boolean(isRefreshing)}
              className="flex items-center gap-1.5 px-3 py-2 min-h-[40px] bg-violet-50 hover:bg-violet-100 text-violet-800 rounded-xl text-xs font-bold transition-colors border border-violet-200 cursor-pointer disabled:opacity-60"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${isRefreshing ? 'animate-spin' : ''}`} />
              <span>بروزرسانی اطلاعات</span>
            </button>
          )}
          {canExportExcel && (
            <div className="flex flex-wrap items-center gap-1.5 bg-emerald-50/70 border border-emerald-200 p-1.5 rounded-xl">
              <div className="flex items-center gap-1.5">
                <span className="text-[11px] font-bold text-emerald-950 px-1 whitespace-nowrap">
                  ماه خروجی:
                </span>
                <select
                  value={exportChoice}
                  onChange={(e) => setExportChoice(e.target.value)}
                  className="bg-white text-slate-900 border border-emerald-300 rounded-lg px-2 py-1.5 min-h-[36px] text-xs font-bold focus:outline-hidden focus:ring-2 focus:ring-emerald-500 persian-num"
                >
                  <option value="current">
                    ماه جاری جدول ({getPeriodLabel(currentPeriod)} - {toPersianDigits(filteredRows.length)})
                  </option>
                  {submittedPeriods
                    .filter((p) => p !== currentPeriod)
                    .map((p) => (
                      <option key={p} value={p}>
                        {getPeriodLabel(p)} ({toPersianDigits(submittedCountByPeriod.get(p) || 0)} ردیف)
                      </option>
                    ))}
                  <option value="custom">انتخاب ماه و سال دلخواه...</option>
                  {submittedPeriods.length > 1 && (
                    <option value="all">
                      همه ماه‌های ارسالی ({toPersianDigits(submittedPeriods.length)} ماه - {toPersianDigits(allSubmittedRecords.length)} ردیف)
                    </option>
                  )}
                </select>
              </div>

              {exportChoice === 'custom' && (
                <div className="flex items-center gap-1">
                  <select
                    value={customExportMonthIndex}
                    onChange={(e) => setCustomExportMonthIndex(Number(e.target.value))}
                    className="bg-white text-slate-900 border border-emerald-300 rounded-lg px-2 py-1.5 min-h-[36px] text-xs font-bold focus:outline-hidden focus:ring-2 focus:ring-emerald-500"
                  >
                    {PERSIAN_MONTHS.map((m, idx) => (
                      <option key={m} value={idx}>{m}</option>
                    ))}
                  </select>
                  <select
                    value={customExportYear}
                    onChange={(e) => setCustomExportYear(e.target.value)}
                    className="bg-white text-slate-900 border border-emerald-300 rounded-lg px-2 py-1.5 min-h-[36px] text-xs font-bold focus:outline-hidden focus:ring-2 focus:ring-emerald-500 persian-num"
                  >
                    {YEARS_LIST.map((y) => (
                      <option key={y} value={y}>{toPersianDigits(y)}</option>
                    ))}
                  </select>
                </div>
              )}

              <button
                type="button"
                onClick={handleExportAll}
                disabled={exportRowCount === 0}
                className="flex items-center gap-1.5 px-3.5 py-1.5 min-h-[36px] bg-emerald-600 hover:bg-emerald-700 text-white rounded-lg text-xs font-bold transition-colors shadow-xs disabled:opacity-50 cursor-pointer persian-num"
              >
                <Download className="w-3.5 h-3.5" />
                <span>
                  {exportChoice === 'all'
                    ? `دانلود خروجی جامع همه ماه‌ها (${toPersianDigits(exportRowCount)})`
                    : `دانلود خروجی ${getPeriodLabel(resolvedExportPeriod)} (${toPersianDigits(exportRowCount)})`}
                </span>
              </button>
            </div>
          )}

          {canDeleteAll && onDeleteAllKaraneh && allSubmittedRecords.length > 0 && (
            <button
              onClick={() => {
                setDeleteAllScope(currentSubmittedRecords.length > 0 ? 'period' : 'all');
                setConfirmDeleteAllOpen(true);
              }}
              className="flex items-center gap-1.5 px-3 py-2 min-h-[40px] bg-rose-50 hover:bg-rose-100 text-rose-700 rounded-xl text-xs font-bold transition-colors border border-rose-200 cursor-pointer"
            >
              <Trash2 className="w-3.5 h-3.5" />
              <span>پاکسازی کارانه‌های ارسالی</span>
            </button>
          )}
        </div>
      </div>

      {/* Period Selector & Submitted Periods Quick Pills */}
      <div className="bg-slate-900 text-white p-4.5 rounded-2xl shadow-sm space-y-3">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div className="flex flex-wrap items-center gap-3 text-xs">
            <div className="flex items-center gap-1.5 bg-slate-800/90 p-1.5 px-2.5 rounded-xl border border-slate-700">
              <Calendar className="w-4 h-4 text-violet-400 shrink-0" />
              <span className="font-bold text-white whitespace-nowrap">دوره کارانه ارسالی:</span>

              <select
                value={currentMonthIndex}
                onChange={(e) => setCurrentMonthIndex(Number(e.target.value))}
                className="bg-slate-900 text-white font-bold px-2 py-1 rounded-lg border border-slate-600 focus:ring-1 focus:ring-violet-400"
              >
                {PERSIAN_MONTHS.map((m, idx) => (
                  <option key={m} value={idx}>{m}</option>
                ))}
              </select>

              <select
                value={currentYear}
                onChange={(e) => setCurrentYear(e.target.value)}
                className="bg-slate-900 text-white font-bold px-2 py-1 rounded-lg border border-slate-600 focus:ring-1 focus:ring-violet-400 persian-num"
              >
                {YEARS_LIST.map((y) => (
                  <option key={y} value={y}>{toPersianDigits(y)}</option>
                ))}
              </select>
            </div>

            <ArrowLeftRight className="w-4 h-4 text-slate-500 hidden sm:inline" />

            <div className="flex items-center gap-1.5 bg-slate-800/90 p-1.5 px-2.5 rounded-xl border border-slate-700">
              <span className="font-bold text-amber-300 whitespace-nowrap">ماه قبل (مبنای مقایسه):</span>

              <select
                value={prevMonthIndex}
                onChange={(e) => setPrevMonthIndex(Number(e.target.value))}
                className="bg-slate-900 text-white font-bold px-2 py-1 rounded-lg border border-slate-600 focus:ring-1 focus:ring-amber-400"
              >
                {PERSIAN_MONTHS.map((m, idx) => (
                  <option key={m} value={idx}>{m}</option>
                ))}
              </select>

              <select
                value={prevYear}
                onChange={(e) => setPrevYear(e.target.value)}
                className="bg-slate-900 text-white font-bold px-2 py-1 rounded-lg border border-slate-600 focus:ring-1 focus:ring-amber-400 persian-num"
              >
                {YEARS_LIST.map((y) => (
                  <option key={y} value={y}>{toPersianDigits(y)}</option>
                ))}
              </select>
            </div>

            <button
              onClick={handleAutoSetPreviousMonth}
              title="تنظیم خودکار به ۱ ماه قبل"
              className="flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-violet-600/30 hover:bg-violet-600/50 text-violet-200 border border-violet-500/30 font-medium transition-colors"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              <span>ماه قبل از این</span>
            </button>
          </div>

          <div className="text-xs text-slate-300 flex items-center gap-2">
            <Sparkles className="w-4 h-4 text-amber-400 shrink-0" />
            <span className="text-[11px]">
              تحلیل تجمیعی <b>{getPeriodLabel(previousPeriod)}</b> در برابر <b>{getPeriodLabel(currentPeriod)}</b>
            </span>
          </div>
        </div>

        {submittedPeriods.length > 0 && (
          <div className="pt-2.5 border-t border-slate-800 flex flex-wrap items-center gap-2 text-[11px]">
            <span className="text-slate-400 font-semibold">دوره‌های دارای کارانه ارسالی:</span>
            {submittedPeriods.map((p) => {
              const pCount = submittedCountByPeriod.get(p) || 0;
              return (
                <div
                  key={p}
                  className={`inline-flex items-center rounded-lg overflow-hidden border transition-colors ${
                    p === currentPeriod
                      ? 'border-violet-500 bg-violet-600 text-white'
                      : 'border-slate-700 bg-slate-800 text-slate-300'
                  }`}
                >
                  <button
                    type="button"
                    onClick={() => handleSelectPeriodShortcut(p)}
                    className={`px-2.5 py-1 font-bold transition-colors persian-num cursor-pointer ${
                      p === currentPeriod ? 'hover:bg-violet-700' : 'hover:bg-slate-700'
                    }`}
                  >
                    {getPeriodLabel(p)} ({toPersianDigits(pCount)})
                  </button>
                  {canExportExcel && pCount > 0 && (
                    <button
                      type="button"
                      onClick={() => handleExportSpecificPeriod(p)}
                      title={`دانلود مستقیم خروجی اکسل ${getPeriodLabel(p)}`}
                      className={`px-2 py-1 border-r transition-colors cursor-pointer ${
                        p === currentPeriod
                          ? 'border-violet-500 bg-emerald-600 hover:bg-emerald-500 text-white'
                          : 'border-slate-700 bg-slate-900/70 hover:bg-emerald-600 text-emerald-400 hover:text-white'
                      }`}
                    >
                      <Download className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* KPI Strip */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white p-4 rounded-xl border border-slate-200 shadow-xs">
          <span className="text-xs text-slate-600 block">واحدها و پرسنل تجمیع‌شده</span>
          <div className="flex flex-wrap items-baseline gap-2 mt-1 tabular-nums persian-num">
            <span className="text-xl font-bold text-slate-900">{toPersianDigits(unitSummaries.length)} واحد</span>
            <span className="text-xs text-slate-600">
              ({toPersianDigits(uniqueEmployeesCount)} پرسنل یکتا
              {comparisonRows.length > uniqueEmployeesCount
                ? ` · ${toPersianDigits(comparisonRows.length)} رکورد`
                : ''}
              )
            </span>
          </div>
          {duplicateGroups.length > 0 && (
            <div className="text-[11px] font-bold text-amber-700 mt-1 persian-num">
              {toPersianDigits(duplicateGroups.length)} پرسنل دارای ارسال تکراری نیازمند تأیید نهایی
            </div>
          )}
        </div>

        <div className="bg-white p-4 rounded-xl border border-slate-200 shadow-xs">
          <span className="text-xs text-slate-600 block">
            مجموع مبنا در {getPeriodLabel(previousPeriod)} (ماه قبل)
          </span>
          <span className="text-lg font-bold text-slate-700 mt-1 block persian-num">
            {formatRial(totalPrevious)}
          </span>
        </div>

        <div className="bg-white p-4 rounded-xl border border-violet-200 shadow-xs">
          <span className="text-xs text-slate-600 block">
            جمع کارانه نهایی ارسالی ({getPeriodLabel(currentPeriod)})
          </span>
          <span className="text-lg font-bold text-violet-800 mt-1 block persian-num">
            {formatRial(totalCurrent)}
          </span>
        </div>

        <div className="bg-white p-4 rounded-xl border border-slate-200 shadow-xs">
          <span className="text-xs text-slate-600 block">تغییر ریالی و درصد افزایش کل</span>
          <div className="flex items-center justify-between mt-1 persian-num">
            <span className={`text-sm font-bold ${totalDiff >= 0 ? 'text-emerald-700' : 'text-rose-700'}`}>
              {totalDiff >= 0 ? `+${formatRial(totalDiff)}` : formatRial(totalDiff)}
            </span>
            <span className={`inline-flex items-center gap-0.5 px-2 py-0.5 rounded-md font-bold text-xs ${
              growthPercent >= 0 ? 'bg-emerald-50 text-emerald-700' : 'bg-rose-50 text-rose-700'
            }`}>
              {growthPercent > 0 && <ArrowUpRight className="w-3.5 h-3.5" />}
              {growthPercent < 0 && <ArrowDownRight className="w-3.5 h-3.5" />}
              {growthPercent > 0 ? `+${toPersianDigits(growthPercent)}٪` : `${toPersianDigits(growthPercent)}٪`}
            </span>
          </div>
        </div>
      </div>

      {/* Unit Summary & Analysis Table */}
      <div className="bg-white rounded-2xl border border-slate-200 shadow-xs overflow-hidden">
        <div className="p-4 border-b border-slate-100 flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Building2 className="w-4 h-4 text-violet-700" />
            <h3 className="font-bold text-xs text-slate-900">
              جدول خلاصه و آنالیز کارانه ارسالی به تفکیک هر واحد سازمانی ({getPeriodLabel(currentPeriod)})
            </h3>
          </div>
          {filterDepartment !== 'all' && (
            <button
              type="button"
              onClick={() => setFilterDepartment('all')}
              className="text-[11px] px-2.5 py-1 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-lg font-bold"
            >
              نمایش همه واحدها
            </button>
          )}
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-right text-xs">
            <thead>
              <tr className="bg-slate-50 border-b border-slate-200 text-slate-700 font-bold">
                <th className="py-3 px-3 text-center w-12">ردیف</th>
                <th className="py-3 px-4">نام واحد سازمانی</th>
                <th className="py-3 px-3 text-center">تعداد پرسنل</th>
                <th className="py-3 px-3">جمع ماه قبل</th>
                <th className="py-3 px-3">جمع کارانه ارسالی جدید</th>
                <th className="py-3 px-3">اختلاف مبلغ (ریال)</th>
                <th className="py-3 px-3 text-center">درصد افزایش / تغییر</th>
                <th className="py-3 px-4">تأییدکننده و زمان ارسال</th>
                <th className="py-3 px-3 text-center">عملیات واحد</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {unitSummaries.length === 0 ? (
                <tr>
                  <td colSpan={9} className="py-10 text-center text-slate-500">
                    هنوز هیچ واحدی کارانه دوره <b>{getPeriodLabel(currentPeriod)}</b> را تأیید و ارسال نهایی نکرده است.
                  </td>
                </tr>
              ) : (
                unitSummaries.map((u, idx) => {
                  const isFocused = filterDepartment === u.department;
                  return (
                    <tr
                      key={u.department}
                      className={isFocused ? 'bg-violet-50/50' : 'hover:bg-slate-50/70 transition-colors'}
                    >
                      <td className="py-3 px-3 text-center text-slate-500 persian-num">{toPersianDigits(idx + 1)}</td>
                      <td className="py-3 px-4 font-bold text-slate-900">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => setFilterDepartment(isFocused ? 'all' : u.department)}
                            className="hover:text-violet-700 text-right font-bold cursor-pointer"
                          >
                            {u.department}
                          </button>
                          {(duplicateCountByDepartment.get(u.department) || 0) > 0 && (
                            <span className="px-1.5 py-0.5 rounded bg-amber-100 text-amber-900 border border-amber-300 text-[10px] font-bold persian-num">
                              {toPersianDigits(duplicateCountByDepartment.get(u.department) || 0)} تکراری
                            </span>
                          )}
                        </div>
                      </td>
                      <td className="py-3 px-3 text-center font-bold persian-num">
                        {toPersianDigits(u.employeesCount)} نفر
                      </td>
                      <td className="py-3 px-3 text-slate-600 persian-num">
                        {u.totalPrevious > 0 ? formatRial(u.totalPrevious) : '—'}
                      </td>
                      <td className="py-3 px-3 font-bold text-violet-800 persian-num">
                        {formatRial(u.totalCurrent)}
                      </td>
                      <td className="py-3 px-3 font-bold persian-num">
                        <span className={u.diffAmount >= 0 ? 'text-emerald-700' : 'text-rose-700'}>
                          {u.diffAmount >= 0 ? `+${formatRial(u.diffAmount)}` : formatRial(u.diffAmount)}
                        </span>
                      </td>
                      <td className="py-3 px-3 text-center">
                        <span
                          className={`inline-flex items-center gap-0.5 px-2 py-0.5 rounded-md font-bold text-[11px] persian-num ${
                            u.diffPercent > 0
                              ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                              : u.diffPercent < 0
                              ? 'bg-rose-50 text-rose-700 border border-rose-200'
                              : 'bg-slate-100 text-slate-600'
                          }`}
                        >
                          {u.diffPercent > 0 && <ArrowUpRight className="w-3 h-3" />}
                          {u.diffPercent < 0 && <ArrowDownRight className="w-3 h-3" />}
                          {formatPercent(u.diffPercent)}
                        </span>
                      </td>
                      <td className="py-3 px-4 text-[11px] text-slate-600 persian-num">
                        <div className="font-bold text-slate-800">{u.submittedByName || 'مدیر واحد'}</div>
                        <div className="text-[10px] text-slate-500">{u.submittedAt || '—'}</div>
                      </td>
                      <td className="py-3 px-3 text-center">
                        <div className="flex items-center justify-center gap-1.5">
                          {canExportExcel && (
                            <button
                              type="button"
                              onClick={() => handleExportSingleUnit(u)}
                              title={`خروجی اکسل ${u.department}`}
                              className="px-2 py-1 bg-emerald-50 hover:bg-emerald-100 text-emerald-800 border border-emerald-200 rounded-lg text-[10.5px] font-bold flex items-center gap-1"
                            >
                              <Download className="w-3 h-3" />
                              <span>اکسل</span>
                            </button>
                          )}
                          {canEdit && (
                            <button
                              type="button"
                              disabled={reopeningUnit === u.department}
                              onClick={() => handleReopenUnit(u.department)}
                              title="بازگرداندن به پیش‌نویس جهت اصلاح توسط واحد"
                              className="px-2 py-1 bg-amber-50 hover:bg-amber-100 text-amber-800 border border-amber-200 rounded-lg text-[10.5px] font-bold flex items-center gap-1 disabled:opacity-50"
                            >
                              <Undo2 className="w-3 h-3" />
                              <span>{reopeningUnit === u.department ? '...' : 'بازگشت به پیش‌نویس'}</span>
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Separate Duplicate Consolidation & Resolution Panel */}
      {resolutionFeedback && (
        <div
          className={`rounded-xl border px-4 py-3 text-xs font-bold flex items-center justify-between gap-2 persian-num ${
            resolutionFeedback.type === 'success'
              ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
              : 'bg-rose-50 border-rose-200 text-rose-900'
          }`}
        >
          <span>{resolutionFeedback.text}</span>
          <button
            type="button"
            onClick={() => setResolutionFeedback(null)}
            className="text-slate-500 hover:text-slate-800 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {(duplicateGroups.length > 0 || duplicateIndex.totalDuplicateRows > 0) && (
        <section
          id="final-karaneh-duplicates-panel"
          className="bg-amber-50/70 border border-amber-300 rounded-2xl overflow-hidden"
        >
          {/* Panel Header */}
          <div className="p-4 sm:p-5 bg-amber-100/70 border-b border-amber-200 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
            <div className="flex items-start gap-3">
              <div className="w-10 h-10 rounded-xl bg-amber-600 text-white flex items-center justify-center shrink-0">
                <AlertTriangle className="w-5 h-5" />
              </div>
              <div className="space-y-1">
                <h3 className="text-sm font-extrabold text-amber-950">
                  کارانه تکراری شناسایی شد — تفکیک و تأیید نسخه نهایی ({toPersianDigits(duplicateGroups.length)} پرسنل)
                </h3>
                <p className="text-xs text-amber-900 leading-relaxed persian-num">
                  برای پرسنل زیر بیش از یک رکورد کارانه (توسط کاربران یا واحدهای مختلف یا ارسال مجدد) به کارانه نهایی ارسال شده است.
                  نسخه معتبر هر پرسنل را انتخاب و تأیید کنید تا تنها یک کارانه نهایی برای او باقی بماند.
                </p>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={() => setOnlyDuplicates((prev) => !prev)}
                className={`px-3 py-2 min-h-[38px] rounded-xl text-xs font-bold border transition-colors cursor-pointer persian-num ${
                  onlyDuplicates
                    ? 'bg-amber-700 text-white border-amber-800'
                    : 'bg-white text-amber-950 border-amber-300 hover:bg-amber-50'
                }`}
              >
                {onlyDuplicates
                  ? 'نمایش کل جدول اصلی'
                  : `فیلتر جدول اصلی روی تکراری‌ها (${toPersianDigits(duplicateIndex.totalDuplicateRows)})`}
              </button>
            </div>
          </div>

          {/* Controls & Bulk Finalization Bar */}
          {duplicateGroups.length > 0 && (
            <div className="p-4 space-y-4">
              <div className="bg-white border border-amber-200 rounded-xl p-3 flex flex-col xl:flex-row xl:items-center justify-between gap-3 text-xs">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-bold text-slate-700">انتخاب سریع نسخه پیشنهادی:</span>
                  <button
                    type="button"
                    onClick={() => applyAutoPickPreset('latest')}
                    className="px-2.5 py-1.5 min-h-[34px] rounded-lg border border-slate-200 bg-slate-50 hover:bg-slate-100 text-slate-800 font-semibold cursor-pointer"
                  >
                    آخرین زمان ارسال
                  </button>
                  <button
                    type="button"
                    onClick={() => applyAutoPickPreset('highest')}
                    className="px-2.5 py-1.5 min-h-[34px] rounded-lg border border-slate-200 bg-slate-50 hover:bg-slate-100 text-slate-800 font-semibold cursor-pointer"
                  >
                    بیشترین مبلغ کارانه
                  </button>
                  <button
                    type="button"
                    onClick={() => applyAutoPickPreset('lowest')}
                    className="px-2.5 py-1.5 min-h-[34px] rounded-lg border border-slate-200 bg-slate-50 hover:bg-slate-100 text-slate-800 font-semibold cursor-pointer"
                  >
                    کمترین مبلغ کارانه
                  </button>
                </div>

                {(canDelete || canEdit) ? (
                  <div className="flex flex-wrap items-center gap-2.5">
                    {canDelete && canEdit && (
                      <div className="flex items-center gap-1.5 bg-slate-100 p-1 rounded-lg border border-slate-200">
                        <button
                          type="button"
                          onClick={() => setResolutionMode('delete')}
                          className={`px-2.5 py-1 rounded-md text-[11px] font-bold cursor-pointer ${
                            resolutionMode === 'delete'
                              ? 'bg-white text-rose-700 shadow-2xs'
                              : 'text-slate-600 hover:text-slate-900'
                          }`}
                        >
                          حذف ردیف‌های اضافی
                        </button>
                        <button
                          type="button"
                          onClick={() => setResolutionMode('draft')}
                          className={`px-2.5 py-1 rounded-md text-[11px] font-bold cursor-pointer ${
                            resolutionMode === 'draft'
                              ? 'bg-white text-amber-800 shadow-2xs'
                              : 'text-slate-600 hover:text-slate-900'
                          }`}
                        >
                          بازگشت اضافی‌ها به پیش‌نویس
                        </button>
                      </div>
                    )}

                    <button
                      type="button"
                      disabled={resolvingAllDuplicates || resolvingGroupKey !== null}
                      onClick={handleConfirmAllDuplicates}
                      className="flex items-center gap-1.5 px-4 py-2 min-h-[40px] bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl text-xs font-bold transition-colors cursor-pointer disabled:opacity-50 persian-num"
                    >
                      <UserCheck className="w-4 h-4 shrink-0" />
                      <span>
                        {resolvingAllDuplicates
                          ? 'در حال نهایی‌سازی...'
                          : `تأیید و نهایی‌سازی همه تکراری‌ها (${toPersianDigits(duplicateGroups.length)} پرسنل)`}
                      </span>
                    </button>
                  </div>
                ) : (
                  <span className="text-[11px] font-semibold text-amber-800">
                    برای تأیید نسخه نهایی و حذف تکراری‌ها، مجوز ویرایش یا حذف «کارانه نهایی ارسالی» لازم است.
                  </span>
                )}
              </div>

              {/* Separate Group Cards for Each Duplicated Employee */}
              <div className="space-y-3">
                {duplicateGroups.map((group) => {
                  const chosenId = selectedFinalByGroup[group.key] || group.entries[0]?.entryId;
                  const cleanCodeId = normalizeDuplicateKey(group.personnelCode);
                  const isHighlighted = highlightedDupKey === group.key;
                  const isBusy = resolvingGroupKey === group.key || resolvingAllDuplicates;

                  return (
                    <div
                      key={group.key}
                      id={`dup-group-${cleanCodeId}`}
                      className={`bg-white rounded-xl border overflow-hidden transition-colors ${
                        isHighlighted ? 'border-amber-500 ring-2 ring-amber-300' : 'border-amber-200'
                      }`}
                    >
                      <div className="px-4 py-3 bg-slate-50 border-b border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
                        <div className="flex flex-wrap items-center gap-2 text-xs">
                          <span className="font-extrabold text-slate-900 text-sm">{group.fullName}</span>
                          <span className="text-slate-300" aria-hidden="true">·</span>
                          <span className="font-bold text-slate-700 persian-num">
                            کد پرسنلی: {toPersianDigits(group.personnelCode)}
                          </span>
                          {group.nationalId && (
                            <>
                              <span className="text-slate-300" aria-hidden="true">·</span>
                              <span className="text-slate-600 persian-num">
                                کد ملی: {toPersianDigits(group.nationalId)}
                              </span>
                            </>
                          )}
                          <span className="px-2 py-0.5 rounded bg-amber-100 text-amber-950 border border-amber-300 text-[11px] font-bold persian-num">
                            {toPersianDigits(group.entries.length)} ارسال تکراری
                          </span>
                          {group.hasMultipleSenders && (
                            <span className="px-2 py-0.5 rounded bg-rose-50 text-rose-800 border border-rose-200 text-[11px] font-bold">
                              ارسال توسط چند کاربر
                            </span>
                          )}
                          {group.hasDifferentUnits && (
                            <span className="px-2 py-0.5 rounded bg-indigo-50 text-indigo-800 border border-indigo-200 text-[11px] font-bold">
                              واحدهای متفاوت
                            </span>
                          )}
                          {group.hasDifferentAmounts && (
                            <span className="px-2 py-0.5 rounded bg-amber-50 text-amber-800 border border-amber-200 text-[11px] font-bold">
                              مبالغ متفاوت
                            </span>
                          )}
                        </div>

                        {(canDelete || canEdit) && (
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => handleConfirmSingleDuplicate(group)}
                            className="flex items-center justify-center gap-1.5 px-3.5 py-2 min-h-[38px] bg-violet-600 hover:bg-violet-700 text-white rounded-xl text-xs font-bold transition-colors shrink-0 cursor-pointer disabled:opacity-50"
                          >
                            <Check className="w-3.5 h-3.5" />
                            <span>{isBusy ? 'در حال ثبت...' : 'تأیید نسخه انتخاب‌شده'}</span>
                          </button>
                        )}
                      </div>

                      <div className="overflow-x-auto">
                        <table className="w-full text-right text-xs">
                          <thead>
                            <tr className="bg-slate-50/60 border-b border-slate-100 text-slate-600 font-bold">
                              <th className="py-2.5 px-3 text-center w-24">انتخاب نهایی</th>
                              <th className="py-2.5 px-3">کاربر ارسال‌کننده</th>
                              <th className="py-2.5 px-3">واحد و پست ارسالی</th>
                              <th className="py-2.5 px-3">زمان ارسال / ثبت</th>
                              <th className="py-2.5 px-3">کارانه ماه قبل</th>
                              <th className="py-2.5 px-3">کارانه ارسالی جدید</th>
                              <th className="py-2.5 px-3">توضیحات</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-slate-100">
                            {group.entries.map((entry) => {
                              const isChosen = entry.entryId === chosenId;
                              return (
                                <tr
                                  key={entry.entryId}
                                  onClick={() =>
                                    setSelectedFinalByGroup((prev) => ({ ...prev, [group.key]: entry.entryId }))
                                  }
                                  className={`cursor-pointer transition-colors ${
                                    isChosen
                                      ? 'bg-emerald-50/80 hover:bg-emerald-50'
                                      : 'hover:bg-slate-50'
                                  }`}
                                >
                                  <td className="py-2.5 px-3 text-center">
                                    <label className="inline-flex items-center gap-1.5 cursor-pointer font-bold">
                                      <input
                                        type="radio"
                                        name={`dup-final-${group.key}`}
                                        checked={isChosen}
                                        onChange={() =>
                                          setSelectedFinalByGroup((prev) => ({ ...prev, [group.key]: entry.entryId }))
                                        }
                                        className="w-4 h-4 text-emerald-600 cursor-pointer"
                                      />
                                      <span className={isChosen ? 'text-emerald-800' : 'text-slate-500'}>
                                        {isChosen ? 'نهایی' : 'انتخاب'}
                                      </span>
                                    </label>
                                  </td>
                                  <td className="py-2.5 px-3">
                                    <div className="font-bold text-slate-900">{entry.senderName}</div>
                                    {entry.senderUsername && (
                                      <div className="text-[10.5px] text-slate-500" dir="ltr">
                                        @{entry.senderUsername}
                                      </div>
                                    )}
                                  </td>
                                  <td className="py-2.5 px-3">
                                    <div className="font-semibold text-slate-800">{entry.row.department}</div>
                                    <div className="text-[10.5px] text-slate-500">{entry.row.position || '—'}</div>
                                  </td>
                                  <td className="py-2.5 px-3 text-[11px] text-slate-600 tabular-nums persian-num">
                                    <span className="inline-flex items-center gap-1">
                                      <Clock className="w-3 h-3 text-slate-400 shrink-0" />
                                      <span>{entry.submittedTime}</span>
                                    </span>
                                  </td>
                                  <td className="py-2.5 px-3 text-slate-600 tabular-nums persian-num">
                                    {entry.row.previousKaraneh > 0 ? formatRial(entry.row.previousKaraneh) : 'بدون سابقه'}
                                  </td>
                                  <td className="py-2.5 px-3 font-extrabold text-violet-900 tabular-nums persian-num">
                                    {formatRial(entry.row.currentKaraneh)}
                                  </td>
                                  <td className="py-2.5 px-3 text-slate-600 max-w-xs truncate" title={entry.row.notes}>
                                    {entry.row.notes || '—'}
                                  </td>
                                </tr>
                              );
                            })}
                          </tbody>
                        </table>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}
        </section>
      )}

      {/* Filters Toolbar */}
      <div className="grid grid-cols-1 md:grid-cols-12 gap-3 bg-white p-4 rounded-xl border border-slate-200 shadow-xs">
        <div className="md:col-span-4">
          <input
            type="text"
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
            placeholder="جستجوی پرسنل بر اساس نام، کد پرسنلی، کد ملی، پست یا واحد..."
            className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-lg text-xs text-slate-900 focus:outline-hidden focus:ring-2 focus:ring-violet-500"
          />
        </div>
        <div className="md:col-span-3">
          <select
            value={filterDepartment}
            onChange={(e) => setFilterDepartment(e.target.value)}
            className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-lg text-xs text-slate-900 focus:outline-hidden focus:ring-2 focus:ring-violet-500"
          >
            <option value="all">همه واحدهای ارسالی ({toPersianDigits(departments.length)})</option>
            {departments.map((d) => (
              <option key={d} value={d}>{d}</option>
            ))}
          </select>
        </div>
        <div className="md:col-span-3">
          <select
            value={filterTrend}
            onChange={(e) => setFilterTrend(e.target.value)}
            className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-lg text-xs text-slate-900 focus:outline-hidden focus:ring-2 focus:ring-violet-500"
          >
            <option value="all">تمام وضعیت‌های تغییر</option>
            <option value="increase">افزایشی</option>
            <option value="decrease">کاهشی</option>
            <option value="new">پرسنل جدید</option>
            <option value="unchanged">بدون تغییر</option>
          </select>
        </div>
        <div className="md:col-span-2 flex items-center">
          <button
            type="button"
            onClick={() => setOnlyDuplicates((prev) => !prev)}
            className={`w-full px-3 py-2 rounded-lg text-xs font-bold border transition-colors flex items-center justify-center gap-1.5 cursor-pointer persian-num ${
              onlyDuplicates
                ? 'bg-amber-600 text-white border-amber-700'
                : duplicateIndex.totalDuplicateRows > 0
                ? 'bg-amber-50 text-amber-900 border-amber-300 hover:bg-amber-100'
                : 'bg-slate-50 text-slate-500 border-slate-200'
            }`}
          >
            <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
            <span>فقط تکراری‌ها ({toPersianDigits(duplicateIndex.totalDuplicateRows)})</span>
          </button>
        </div>
      </div>

      {/* Bulk Action Bar */}
      {canDelete && selectedIds.length > 0 && (
        <div className="bg-rose-50 border border-rose-200 rounded-2xl p-3.5 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2 text-xs font-bold text-rose-900 persian-num">
            <CheckSquare className="w-4 h-4 text-rose-600" />
            <span>{toPersianDigits(selectedIds.length)} رکورد انتخاب شده است</span>
          </div>
          <div className="flex items-center gap-2">
            <button
              onClick={() => setSelectedIds([])}
              className="px-3 py-1.5 bg-white border border-slate-200 text-slate-700 hover:bg-slate-100 rounded-xl text-xs font-bold"
            >
              لغو انتخاب
            </button>
            <button
              onClick={() => setConfirmBatchDeleteOpen(true)}
              className="flex items-center gap-1.5 px-4 py-1.5 bg-rose-600 hover:bg-rose-700 text-white rounded-xl text-xs font-bold shadow-xs persian-num"
            >
              <Trash2 className="w-3.5 h-3.5" />
              <span>حذف انتخاب‌شده‌ها ({toPersianDigits(selectedIds.length)})</span>
            </button>
          </div>
        </div>
      )}

      {/* Employee Consolidated Comparison Table */}
      <div className="bg-white rounded-2xl border border-slate-200 shadow-xs overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-right text-xs">
            <thead>
              <tr className="bg-slate-50/90 border-b border-slate-200 text-slate-700 font-bold">
                {canDelete && (
                  <th className="py-3 px-2.5 text-center w-10">
                    <input
                      type="checkbox"
                      checked={allFilteredSelected}
                      onChange={toggleSelectAll}
                      className="w-4 h-4 rounded text-violet-600 cursor-pointer"
                    />
                  </th>
                )}
                <th className="py-3 px-3 text-center w-12">ردیف</th>
                <th className="py-3 px-3">کد پرسنلی</th>
                <th className="py-3 px-3">نام</th>
                <th className="py-3 px-3">نام خانوادگی</th>
                <th className="py-3 px-3">واحد</th>
                <th className="py-3 px-4">پست سازمانی</th>
                <th className="py-3 px-3 bg-slate-100/70">کارانه ماه قبل</th>
                <th className="py-3 px-3 bg-violet-50/60 text-violet-900">کارانه نهایی جدید</th>
                <th className="py-3 px-3">تغییر مبلغ (ریال)</th>
                <th className="py-3 px-3 text-center">درصد تغییر</th>
                <th className="py-3 px-3 text-center">وضعیت</th>
                <th className="py-3 px-4">توضیحات</th>
                <th className="py-3 px-3">ثبت / آخرین ویرایش</th>
                {(canEdit || canDelete) && <th className="py-3 px-3 text-center w-24">عملیات</th>}
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {filteredRows.length === 0 ? (
                <tr>
                  <td colSpan={13 + (canDelete ? 1 : 0) + ((canEdit || canDelete) ? 1 : 0)} className="py-12 text-center text-slate-500">
                    {isRefreshing && karanehList.length === 0 ? (
                      <div className="inline-flex items-center gap-2 text-violet-700 font-medium">
                        <RefreshCw className="w-4 h-4 animate-spin" />
                        <span>در حال دریافت اطلاعات کارانه از سرور...</span>
                      </div>
                    ) : (
                      <>ردیف کارانه ارسالی برای این دوره یا فیلتر یافت نشد.</>
                    )}
                  </td>
                </tr>
              ) : (
                paginatedRows.map((row, idx) => {
                  const isSelected = Boolean(row.id) && selectedIdSet.has(row.id!);
                  const orig =
                    (row.id ? submittedById.get(row.id) : undefined) ||
                    submittedByCode.get(String(row.personnelCode || '').trim());
                  const dupReasons = duplicateIndex.getRowDuplicateReasons(row);
                  const isDup = dupReasons.length > 0;
                  const nid = personnelNationalIdByCode.get(normalizeDuplicateKey(row.personnelCode)) || '';
                  return (
                    <tr
                      key={row.id || `${row.personnelCode}-${idx}`}
                      className={
                        isSelected
                          ? 'bg-violet-50/40'
                          : isDup
                          ? 'bg-amber-50/60 hover:bg-amber-100/50 transition-colors'
                          : 'hover:bg-slate-50/70 transition-colors'
                      }
                    >
                      {canDelete && (
                        <td className="py-3 px-2.5 text-center">
                          {row.id && (
                            <input
                              type="checkbox"
                              checked={isSelected}
                              onChange={() => toggleSelectOne(row.id!)}
                              className="w-4 h-4 rounded text-violet-600 cursor-pointer"
                            />
                          )}
                        </td>
                      )}
                      <td className="py-3 px-3 text-center text-slate-500 persian-num">{toPersianDigits((safePage - 1) * pageSize + idx + 1)}</td>
                      <td className="py-3 px-3 font-bold text-slate-800 persian-num">
                        <div>{toPersianDigits(row.personnelCode)}</div>
                        {dupReasons.includes('personnelCode') && (
                          <span className="inline-block mt-0.5 px-1.5 py-0.5 rounded bg-amber-200/80 text-amber-950 text-[10px] font-bold">
                            تکراری: کد پرسنلی
                          </span>
                        )}
                        {dupReasons.includes('nationalId') && (
                          <span className="inline-block mt-0.5 px-1.5 py-0.5 rounded bg-rose-100 text-rose-800 text-[10px] font-bold">
                            تکراری: کد ملی
                          </span>
                        )}
                      </td>
                      <td className="py-3 px-3 font-bold text-slate-900">
                        <div>{row.firstName || '—'}</div>
                        {nid && (
                          <div className="text-[10px] text-slate-500 font-normal persian-num">
                            کد ملی: {toPersianDigits(nid)}
                          </div>
                        )}
                      </td>
                      <td className="py-3 px-3 font-bold text-slate-900">
                        {row.lastName || '—'}
                      </td>
                      <td className="py-3 px-3 text-slate-700 font-semibold">{row.department}</td>
                      <td className="py-3 px-4 text-slate-700">
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-slate-100 text-[11px] border border-slate-200">
                          <Briefcase className="w-3 h-3 text-violet-600 shrink-0" />
                          <span>{row.position || '—'}</span>
                        </span>
                      </td>
                      <td className="py-3 px-3 bg-slate-50/50 text-slate-600 persian-num">
                        {row.previousKaraneh > 0 ? formatRial(row.previousKaraneh) : <span className="text-slate-400">بدون سابقه</span>}
                      </td>
                      <td className="py-3 px-3 bg-violet-50/30 font-bold text-violet-900 persian-num">
                        {formatRial(row.currentKaraneh)}
                      </td>
                      <td className="py-3 px-3 font-bold persian-num">
                        <span className={row.diffAmount > 0 ? 'text-emerald-700' : row.diffAmount < 0 ? 'text-rose-700' : 'text-slate-500'}>
                          {row.diffAmount > 0 ? `+${formatRial(row.diffAmount)}` : formatRial(row.diffAmount)}
                        </span>
                      </td>
                      <td className="py-3 px-3 text-center">
                        <span className={`inline-flex items-center gap-0.5 px-2 py-0.5 rounded-md font-bold text-[11px] persian-num ${
                          row.trend === 'increase'
                            ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                            : row.trend === 'decrease'
                            ? 'bg-rose-50 text-rose-700 border border-rose-200'
                            : row.trend === 'new'
                            ? 'bg-blue-50 text-blue-700 border border-blue-200'
                            : 'bg-slate-100 text-slate-600'
                        }`}>
                          {row.trend === 'increase' && <ArrowUpRight className="w-3 h-3" />}
                          {row.trend === 'decrease' && <ArrowDownRight className="w-3 h-3" />}
                          {row.trend === 'new' ? 'جدید' : formatPercent(row.diffPercent)}
                        </span>
                      </td>
                      <td className="py-3 px-3 text-center">
                        <div className="flex flex-col items-center gap-1">
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[10px] font-bold bg-emerald-50 text-emerald-800 border border-emerald-200">
                            <CheckCircle2 className="w-3 h-3 text-emerald-600" />
                            <span>نهایی ارسالی</span>
                          </span>
                          {isDup && (
                            <button
                              type="button"
                              onClick={() => jumpToDuplicateGroup(row.personnelCode)}
                              className="px-2 py-0.5 rounded bg-amber-100 hover:bg-amber-200 text-amber-950 border border-amber-300 text-[10px] font-bold cursor-pointer"
                            >
                              تعیین نهایی (تکراری)
                            </button>
                          )}
                        </div>
                      </td>
                      <td className="py-3 px-4 text-slate-600 max-w-xs truncate" title={row.notes}>
                        {row.notes || '—'}
                      </td>
                      <td className="py-3 px-3">
                        <EditorStampCell
                          record={orig || row}
                          fallbackName={orig?.submittedByName || row.submittedByName || row.createdByName}
                          fallbackAt={orig?.submittedAt || row.submittedAt}
                        />
                      </td>
                      {(canEdit || canDelete) && (
                        <td className="py-3 px-3 text-center">
                          <div className="flex items-center justify-center gap-1">
                            {canEdit && (
                              <button
                                onClick={() => handleOpenEdit(row)}
                                title="ویرایش کارانه نهایی"
                                className="p-1.5 text-slate-600 hover:text-amber-600 hover:bg-amber-50 rounded-lg transition-colors"
                              >
                                <Edit2 className="w-4 h-4" />
                              </button>
                            )}
                            {canDelete && orig && (
                              <button
                                onClick={() => setDeleteTarget(orig)}
                                title="حذف رکورد"
                                className="p-1.5 text-slate-600 hover:text-rose-600 hover:bg-rose-50 rounded-lg transition-colors"
                              >
                                <Trash2 className="w-4 h-4" />
                              </button>
                            )}
                          </div>
                        </td>
                      )}
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
        <TablePagination
          currentPage={safePage}
          totalItems={filteredRows.length}
          pageSize={pageSize}
          onPageChange={setCurrentPage}
          onPageSizeChange={setPageSize}
        />
      </div>

      {/* Edit Submitted Record Modal */}
      {editingRecord && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl shadow-2xl border border-slate-200 w-full max-w-lg overflow-hidden">
            <div className="bg-slate-900 text-white p-4.5 flex items-center justify-between">
              <h3 className="font-bold text-sm">
                ویرایش کارانه نهایی ارسالی ({editingRecord.fullName})
              </h3>
              <button onClick={() => setEditingRecord(null)} className="text-slate-400 hover:text-white">
                <X className="w-5 h-5" />
              </button>
            </div>
            <form onSubmit={handleSaveEdit} className="p-5 space-y-4 text-xs">
              {editError && (
                <div className="p-2.5 bg-rose-50 border border-rose-200 text-rose-700 rounded-xl font-bold">
                  {editError}
                </div>
              )}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">نام *</label>
                  <input
                    type="text"
                    required
                    value={editForm.firstName}
                    onChange={(e) => setEditForm({ ...editForm, firstName: e.target.value })}
                    className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-lg font-bold"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">نام خانوادگی *</label>
                  <input
                    type="text"
                    required
                    value={editForm.lastName}
                    onChange={(e) => setEditForm({ ...editForm, lastName: e.target.value })}
                    className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-lg font-bold"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">واحد سازمانی</label>
                  <input
                    type="text"
                    required
                    value={editForm.department}
                    onChange={(e) => setEditForm({ ...editForm, department: e.target.value })}
                    className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">پست سازمانی</label>
                  <input
                    type="text"
                    value={editForm.position}
                    onChange={(e) => setEditForm({ ...editForm, position: e.target.value })}
                    className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-lg"
                  />
                </div>
              </div>

              <div className="p-3.5 bg-violet-50/70 border border-violet-200 rounded-xl space-y-2">
                <label className="block font-bold text-violet-950">مبلغ کارانه نهایی (ریال)</label>
                <input
                  type="text"
                  inputMode="numeric"
                  required
                  value={toPersianDigits(editForm.finalKaraneh)}
                  onChange={(e) => {
                    const raw = toEnglishDigits(e.target.value).replace(/[^\d]/g, '');
                    setEditForm({ ...editForm, finalKaraneh: Number(raw) || 0 });
                  }}
                  className="w-full px-3 py-2 bg-white border border-violet-300 rounded-lg text-sm font-bold text-violet-900 persian-num"
                />
                <div className="flex flex-wrap justify-between text-[11px] text-slate-700">
                  <span className="font-bold text-emerald-800 persian-num">{formatRial(editForm.finalKaraneh)}</span>
                  <span>{numberToPersianWords(editForm.finalKaraneh)} ریال</span>
                </div>
              </div>

              <div>
                <label className="block font-semibold text-slate-700 mb-1">توضیحات</label>
                <textarea
                  rows={2}
                  value={editForm.notes}
                  onChange={(e) => setEditForm({ ...editForm, notes: e.target.value })}
                  className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-lg"
                />
              </div>

              <div className="flex justify-end gap-2 pt-2 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setEditingRecord(null)}
                  className="px-4 py-2 border border-slate-200 rounded-xl font-bold text-slate-700"
                >
                  انصراف
                </button>
                <button
                  type="submit"
                  disabled={savingEdit}
                  className="px-5 py-2 bg-violet-600 hover:bg-violet-700 text-white rounded-xl font-bold disabled:opacity-50"
                >
                  {savingEdit ? 'در حال ذخیره...' : 'ذخیره تغییرات نهایی'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Single Delete Modal */}
      {deleteTarget && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl shadow-2xl border border-slate-200 w-full max-w-md p-6 space-y-4 text-xs">
            <div className="flex items-center gap-2 text-rose-700">
              <AlertCircle className="w-5 h-5 shrink-0" />
              <h3 className="font-bold text-sm">حذف رکورد کارانه نهایی ارسالی</h3>
            </div>
            <p className="text-slate-600 leading-relaxed">
              آیا از حذف کارانه نهایی ارسالی <b>{deleteTarget.fullName}</b> (واحد <b>{deleteTarget.department}</b>) اطمینان دارید؟
            </p>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setDeleteTarget(null)}
                className="px-4 py-2 border border-slate-200 rounded-xl font-bold text-slate-700"
              >
                انصراف
              </button>
              <button
                type="button"
                onClick={handleConfirmDeleteOne}
                className="px-4 py-2 bg-rose-600 hover:bg-rose-700 text-white rounded-xl font-bold"
              >
                بله، حذف شود
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Batch Delete Modal */}
      {confirmBatchDeleteOpen && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl shadow-2xl border border-slate-200 w-full max-w-md p-6 space-y-4 text-xs">
            <div className="flex items-center gap-2 text-rose-700">
              <AlertCircle className="w-5 h-5 shrink-0" />
              <h3 className="font-bold text-sm">تأیید حذف گروهی کارانه نهایی</h3>
            </div>
            <p className="text-slate-600 persian-num">
              آیا از حذف قطعی <b>{toPersianDigits(selectedIds.length)} رکورد انتخاب‌شده</b> اطمینان دارید؟
            </p>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setConfirmBatchDeleteOpen(false)}
                disabled={batchDeleting}
                className="px-4 py-2 border border-slate-200 rounded-xl font-bold text-slate-700"
              >
                انصراف
              </button>
              <button
                type="button"
                onClick={handleConfirmBatchDelete}
                disabled={batchDeleting}
                className="px-4 py-2 bg-rose-600 hover:bg-rose-700 text-white rounded-xl font-bold disabled:opacity-50"
              >
                {batchDeleting ? 'در حال حذف...' : 'بله، حذف شود'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Delete All Submitted Modal */}
      {confirmDeleteAllOpen && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl shadow-2xl border border-rose-200 w-full max-w-md p-6 space-y-4 text-xs">
            <div className="flex items-center gap-2 text-rose-700">
              <AlertCircle className="w-5 h-5 shrink-0" />
              <h3 className="font-bold text-sm">پاکسازی کارانه‌های نهایی ارسالی</h3>
            </div>
            <div className="space-y-2">
              <label className="flex items-center gap-2 p-2.5 rounded-xl border border-slate-200 cursor-pointer">
                <input
                  type="radio"
                  name="finalKaranehDeleteScope"
                  checked={deleteAllScope === 'period'}
                  onChange={() => setDeleteAllScope('period')}
                />
                <span className="font-bold text-slate-800 persian-num">
                  فقط دوره {getPeriodLabel(currentPeriod)} ({toPersianDigits(currentSubmittedRecords.length)} رکورد)
                </span>
              </label>
              <label className="flex items-center gap-2 p-2.5 rounded-xl border border-rose-200 bg-rose-50/40 cursor-pointer">
                <input
                  type="radio"
                  name="finalKaranehDeleteScope"
                  checked={deleteAllScope === 'all'}
                  onChange={() => setDeleteAllScope('all')}
                />
                <span className="font-bold text-rose-800 persian-num">
                  تمام کارانه‌های ارسالی در همه دوره‌ها ({toPersianDigits(allSubmittedRecords.length)} رکورد)
                </span>
              </label>
            </div>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setConfirmDeleteAllOpen(false)}
                disabled={batchDeleting}
                className="px-4 py-2 border border-slate-200 rounded-xl font-bold text-slate-700"
              >
                انصراف
              </button>
              <button
                type="button"
                onClick={handleConfirmDeleteAll}
                disabled={batchDeleting}
                className="px-4 py-2 bg-rose-600 hover:bg-rose-700 text-white rounded-xl font-bold disabled:opacity-50"
              >
                {batchDeleting ? 'در حال پاکسازی...' : 'تأیید و پاکسازی'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
