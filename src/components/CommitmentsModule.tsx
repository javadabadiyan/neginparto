import React, { useState, useEffect, useMemo, useRef } from 'react';
import {
  FileCheck,
  Plus,
  Edit2,
  Trash2,
  X,
  CheckCircle2,
  Printer,
  Archive,
  ArchiveRestore,
  Download,
  Upload,
  AlertCircle,
  Wallet,
  CheckSquare,
  RefreshCw,
  AlertTriangle,
  FileText,
  Search,
  ChevronDown,
  UserCheck
} from 'lucide-react';
import {
  PersonnelCommitment,
  Personnel,
  CommitmentType,
  CommitmentStatus,
  GranularCommitmentsPermissions
} from '../types';
import {
  formatRial,
  toPersianDigits,
  toEnglishDigits,
  numberToPersianWords
} from '../utils/persian';
import {
  exportCommitmentsToExcel,
  downloadCommitmentsTemplate
} from '../utils/excel';
import { SmartExcelImportMapper } from './SmartExcelImportMapper';
import { TablePagination } from './TablePagination';
import { EditorStampCell } from './EditorStampCell';
import { buildDuplicateIndex, normalizeDuplicateKey } from '../utils/duplicates';

interface CommitmentsModuleProps {
  commitments: PersonnelCommitment[];
  personnelList: Personnel[];
  onSaveCommitment: (commitment: Partial<PersonnelCommitment>) => Promise<boolean>;
  onDeleteCommitment: (id: string) => Promise<boolean>;
  onBatchDeleteCommitments: (ids: string[]) => Promise<boolean>;
  onDeleteAllCommitments?: () => Promise<boolean>;
  onBatchImportCommitments: (items: any[]) => Promise<boolean>;
  canManage?: boolean;
  granularPermissions?: GranularCommitmentsPermissions;
  onRefreshData?: () => Promise<void> | void;
  isRefreshing?: boolean;
  isLoadingPersonnelDirectory?: boolean;
  onReloadPersonnelDirectory?: () => Promise<void> | void;
}

export const CommitmentsModule: React.FC<CommitmentsModuleProps> = ({
  commitments,
  personnelList,
  onSaveCommitment,
  onDeleteCommitment,
  onBatchDeleteCommitments,
  onDeleteAllCommitments,
  onBatchImportCommitments,
  canManage = false,
  granularPermissions,
  onRefreshData,
  isRefreshing = false,
  isLoadingPersonnelDirectory = false,
  onReloadPersonnelDirectory
}) => {
  const canCreate = granularPermissions ? Boolean(granularPermissions.create) : canManage;
  const canEdit = granularPermissions ? Boolean(granularPermissions.edit) : canManage;
  const canDelete = granularPermissions ? Boolean(granularPermissions.delete) : canManage;
  const allowDeleteAll = Boolean(granularPermissions?.deleteAll);
  const canPrint = granularPermissions ? Boolean(granularPermissions.print) : false;
  const canArchive = granularPermissions ? Boolean(granularPermissions.archive) : false;
  const allowExport = granularPermissions ? Boolean(granularPermissions.exportExcel) : false;
  const allowImport = granularPermissions ? Boolean(granularPermissions.importExcel) : false;

  const [searchTerm, setSearchTerm] = useState('');
  const [filterType, setFilterType] = useState('all');
  const [filterStatus, setFilterStatus] = useState('all');
  const [archiveTab, setArchiveTab] = useState<'active' | 'archived' | 'all'>('active');
  const [onlyDuplicates, setOnlyDuplicates] = useState(false);
  const [currentPage, setCurrentPage] = useState(1);
  const [pageSize, setPageSize] = useState(50);

  const [isFormOpen, setIsFormOpen] = useState(false);
  const [editingCommitment, setEditingCommitment] = useState<PersonnelCommitment | null>(null);
  const [formError, setFormError] = useState('');
  const [personnelSearchQuery, setPersonnelSearchQuery] = useState('');
  const [isPersonnelDropdownOpen, setIsPersonnelDropdownOpen] = useState(false);
  const personnelPickerRef = useRef<HTMLDivElement | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<PersonnelCommitment | null>(null);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [confirmBatchDeleteOpen, setConfirmBatchDeleteOpen] = useState(false);
  const [batchDeleting, setBatchDeleting] = useState(false);
  const [printingCommitment, setPrintingCommitment] = useState<PersonnelCommitment | null>(null);
  const [printMode, setPrintMode] = useState<'letterhead' | 'form'>('letterhead');
  const [letterDraft, setLetterDraft] = useState<{
    recipient: string;
    subject: string;
    honorific: 'آقای' | 'خانم';
    fullName: string;
    fatherName: string;
    nationalId: string;
    amount: number;
    letterDate: string;
    letterNumber: string;
    signerName: string;
    signerTitle: string;
    usePreprintedMargin: boolean;
  }>({
    recipient: 'ریاست محترم بانک رفاه شعبه مرکزی سیرجان',
    subject: 'تعهد حسابداری',
    honorific: 'آقای',
    fullName: 'مسعود زارعی',
    fatherName: 'عبدالحسین',
    nationalId: '3071150679',
    amount: 3000000000,
    letterDate: '',
    letterNumber: '',
    signerName: 'احسان شهسواری',
    signerTitle: 'مدیر توسعه سرمایه انسانی، ایمنی و بهداشت',
    usePreprintedMargin: true,
  });

  const [isImportOpen, setIsImportOpen] = useState(false);
  const [confirmDeleteAllOpen, setConfirmDeleteAllOpen] = useState(false);

  const openLetterheadSampleModal = () => {
    setPrintMode('letterhead');
    setLetterDraft({
      recipient: 'ریاست محترم بانک رفاه شعبه مرکزی سیرجان',
      subject: 'تعهد حسابداری',
      honorific: 'آقای',
      fullName: 'مسعود زارعی',
      fatherName: 'عبدالحسین',
      nationalId: '3071150679',
      amount: 3000000000,
      letterDate: '',
      letterNumber: '',
      signerName: 'احسان شهسواری',
      signerTitle: 'مدیر توسعه سرمایه انسانی، ایمنی و بهداشت',
      usePreprintedMargin: true,
    });
    setPrintingCommitment({
      id: '__sample_letter__',
      personnelId: '',
      personnelCode: '—',
      personnelName: 'مسعود زارعی',
      commitmentType: 'تعهد حسابداری',
      amount: 3000000000,
      previouslyTakenAmount: 0,
      maxAllowedAmount: 3000000000,
      startDate: new Date().toLocaleDateString('fa-IR'),
      endDate: '—',
      status: 'جاری و معتبر',
      isArchived: false,
      guarantorName: '',
      notes: '',
    });
  };

  const openCommitmentPrintModal = (c: PersonnelCommitment) => {
    const matchedPerson =
      (c.personnelId && personnelList.find((p) => p.id === c.personnelId)) ||
      personnelList.find(
        (p) => normalizeDuplicateKey(p.personnelCode) === normalizeDuplicateKey(c.personnelCode)
      );
    const isFemale =
      String(matchedPerson?.gender || '').includes('زن') ||
      String(matchedPerson?.gender || '').includes('مونث');
    setPrintMode(c.commitmentType === 'تعهد حسابداری' ? 'letterhead' : 'form');
    setLetterDraft({
      recipient: 'ریاست محترم بانک رفاه شعبه مرکزی سیرجان',
      subject: c.commitmentType || 'تعهد حسابداری',
      honorific: isFemale ? 'خانم' : 'آقای',
      fullName: c.personnelName || matchedPerson?.fullName || '',
      fatherName: matchedPerson?.fatherName || '',
      nationalId: matchedPerson?.nationalId || '',
      amount: Number(c.amount || 0),
      letterDate: c.startDate || '',
      letterNumber: c.archiveCode || '',
      signerName: 'احسان شهسواری',
      signerTitle: 'مدیر توسعه سرمایه انسانی، ایمنی و بهداشت',
      usePreprintedMargin: true,
    });
    setPrintingCommitment(c);
  };

  useEffect(() => {
    const validIds = new Set(commitments.map(c => c.id));
    setSelectedIds(prev => prev.filter(id => validIds.has(id)));
  }, [commitments]);

  const [formData, setFormData] = useState<Partial<PersonnelCommitment>>({
    personnelCode: '',
    personnelName: '',
    commitmentType: 'تعهد حسابداری',
    amount: 500000000,
    previouslyTakenAmount: 0,
    maxAllowedAmount: 1500000000,
    startDate: '1403/01/01',
    endDate: '1405/01/01',
    status: 'جاری و معتبر',
    isArchived: false,
    guarantorName: '',
    notes: ''
  });

  // Compute remaining eligible allowance for any commitment row
  const computeRemaining = (c: Partial<PersonnelCommitment>) => {
    const prev = Number(c.previouslyTakenAmount || 0);
    const curr = Number(c.amount || 0);
    const ceiling = Number(c.maxAllowedAmount || 0);
    if (ceiling <= 0) return 0;
    return Math.max(0, ceiling - prev - curr);
  };

  // Compute cumulative prior taken for selected employee across existing commitments
  const getEmployeeExistingTotal = (code: string, excludeId?: string) => {
    return commitments
      .filter(c => String(c.personnelCode).trim() === String(code).trim() && c.id !== excludeId)
      .reduce((sum, c) => sum + Number(c.amount || 0), 0);
  };

  const personnelNationalIdMap = React.useMemo(() => {
    const byCode = new Map<string, string>();
    const byId = new Map<string, string>();
    personnelList.forEach((p) => {
      if (p.id && p.nationalId) byId.set(p.id, p.nationalId);
      const code = normalizeDuplicateKey(p.personnelCode);
      if (code && p.nationalId) byCode.set(code, p.nationalId);
    });
    return { byCode, byId };
  }, [personnelList]);

  const getCommitmentNationalId = (c: PersonnelCommitment) =>
    (c.personnelId && personnelNationalIdMap.byId.get(c.personnelId)) ||
    personnelNationalIdMap.byCode.get(normalizeDuplicateKey(c.personnelCode)) ||
    '';

  const duplicateIndex = React.useMemo(
    () =>
      buildDuplicateIndex(
        commitments,
        (c) => c.personnelCode,
        (c) => getCommitmentNationalId(c)
      ),
    [commitments, personnelNationalIdMap]
  );

  const filtered = commitments.filter(c => {
    const term = toEnglishDigits(searchTerm).toLowerCase();
    const nid = toEnglishDigits(getCommitmentNationalId(c)).toLowerCase();
    const matchesSearch =
      c.personnelName.toLowerCase().includes(term) ||
      toEnglishDigits(c.personnelCode).toLowerCase().includes(term) ||
      nid.includes(term) ||
      c.commitmentType.toLowerCase().includes(term) ||
      (c.guarantorName && c.guarantorName.toLowerCase().includes(term)) ||
      (c.archiveCode && toEnglishDigits(c.archiveCode).toLowerCase().includes(term));

    const matchesType = filterType === 'all' || c.commitmentType === filterType;
    const matchesStatus = filterStatus === 'all' || c.status === filterStatus;
    const matchesArchive =
      archiveTab === 'all' ||
      (archiveTab === 'archived' && !!c.isArchived) ||
      (archiveTab === 'active' && !c.isArchived);
    const matchesDup = !onlyDuplicates || duplicateIndex.isDuplicateRow(c);

    return matchesSearch && matchesType && matchesStatus && matchesArchive && matchesDup;
  });

  useEffect(() => {
    setCurrentPage(1);
  }, [searchTerm, filterType, filterStatus, archiveTab, onlyDuplicates]);

  const totalPages = Math.max(1, Math.ceil(filtered.length / pageSize));
  const safePage = Math.min(currentPage, totalPages);
  const paginatedCommitments = React.useMemo(
    () => filtered.slice((safePage - 1) * pageSize, safePage * pageSize),
    [filtered, safePage, pageSize]
  );

  useEffect(() => {
    if (!isPersonnelDropdownOpen) return;
    const handleClickOutside = (ev: MouseEvent) => {
      if (personnelPickerRef.current && !personnelPickerRef.current.contains(ev.target as Node)) {
        setIsPersonnelDropdownOpen(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, [isPersonnelDropdownOpen]);

  const normalizeForPersonnelSearch = (val: unknown) =>
    toEnglishDigits(String(val ?? ''))
      .replace(/ي/g, 'ی')
      .replace(/ك/g, 'ک')
      .replace(/\u200c/g, ' ')
      .replace(/\s+/g, ' ')
      .trim()
      .toLowerCase();

  const selectedModalPersonnel = useMemo(() => {
    if (formData.personnelId) {
      const byId = personnelList.find((p) => p.id === formData.personnelId);
      if (byId) return byId;
    }
    if (formData.personnelCode) {
      const targetCode = normalizeDuplicateKey(formData.personnelCode);
      return personnelList.find((p) => normalizeDuplicateKey(p.personnelCode) === targetCode) || null;
    }
    return null;
  }, [personnelList, formData.personnelId, formData.personnelCode]);

  const filteredModalPersonnel = useMemo(() => {
    const q = normalizeForPersonnelSearch(personnelSearchQuery);
    if (!q) return personnelList;
    const tokens = q.split(' ').filter(Boolean);
    return personnelList.filter((p) => {
      const haystack = normalizeForPersonnelSearch(
        [
          p.personnelCode,
          p.employeeId,
          p.fullName,
          p.firstName,
          p.lastName,
          p.fatherName,
          p.nationalId,
          p.shenasnamehNumber,
          p.phone,
          p.department,
          p.workLocation,
          p.jobTitle,
          p.position,
          p.employmentType,
          p.status,
        ]
          .filter(Boolean)
          .join(' ')
      );
      return tokens.every((t) => haystack.includes(t));
    });
  }, [personnelList, personnelSearchQuery]);

  const handleOpenAdd = () => {
    setEditingCommitment(null);
    setFormError('');
    setPersonnelSearchQuery('');
    setIsPersonnelDropdownOpen(false);
    if (personnelList.length === 0 && onReloadPersonnelDirectory) {
      void onReloadPersonnelDirectory();
    }
    setFormData({
      personnelCode: '',
      personnelName: '',
      personnelId: '',
      commitmentType: 'تعهد حسابداری',
      amount: 300000000,
      previouslyTakenAmount: 0,
      maxAllowedAmount: 1500000000,
      startDate: '1403/08/01',
      endDate: '1405/08/01',
      status: 'جاری و معتبر',
      isArchived: false,
      guarantorName: '',
      notes: ''
    });
    setIsFormOpen(true);
  };

  const handleOpenEdit = (c: PersonnelCommitment) => {
    setEditingCommitment(c);
    setFormError('');
    setPersonnelSearchQuery('');
    setIsPersonnelDropdownOpen(false);
    if (personnelList.length === 0 && onReloadPersonnelDirectory) {
      void onReloadPersonnelDirectory();
    }
    setFormData({
      ...c,
      previouslyTakenAmount: c.previouslyTakenAmount ?? 0,
      maxAllowedAmount: c.maxAllowedAmount ?? 0,
      isArchived: !!c.isArchived
    });
    setIsFormOpen(true);
  };

  const handleSelectPersonnel = (found: Personnel) => {
    const prior = getEmployeeExistingTotal(found.personnelCode, editingCommitment?.id);
    setFormData(prev => ({
      ...prev,
      personnelCode: found.personnelCode,
      personnelName: found.fullName,
      personnelId: found.id,
      previouslyTakenAmount: prev.previouslyTakenAmount && editingCommitment ? prev.previouslyTakenAmount : prior
    }));
    setPersonnelSearchQuery('');
    setIsPersonnelDropdownOpen(false);
    setFormError('');
  };

  const handleFormSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError('');
    if (!formData.personnelCode || !formData.commitmentType) {
      setFormError('انتخاب پرسنل و نوع تعهد الزامی است.');
      return;
    }

    const payload: Partial<PersonnelCommitment> = {
      ...formData,
      id: editingCommitment ? editingCommitment.id : undefined,
      personnelCode: toEnglishDigits(formData.personnelCode).trim(),
      startDate: toEnglishDigits(formData.startDate || '').trim(),
      endDate: toEnglishDigits(formData.endDate || '').trim(),
      amount: Number(toEnglishDigits(formData.amount)) || 0,
      previouslyTakenAmount: Number(toEnglishDigits(formData.previouslyTakenAmount)) || 0,
      maxAllowedAmount: Number(toEnglishDigits(formData.maxAllowedAmount)) || 0,
    };

    const success = await onSaveCommitment(payload);
    if (success) {
      setIsFormOpen(false);
    }
  };

  const handleToggleArchive = async (c: PersonnelCommitment) => {
    await onSaveCommitment({
      id: c.id,
      isArchived: !c.isArchived,
      archivedAt: !c.isArchived ? new Date().toLocaleDateString('fa-IR') : undefined,
      archiveCode: !c.isArchived ? (c.archiveCode || `ARC-${Date.now().toString().slice(-5)}`) : c.archiveCode
    });
  };

  const handleConfirmDelete = async () => {
    if (!deleteTarget) return;
    await onDeleteCommitment(deleteTarget.id);
    setDeleteTarget(null);
  };

  const filteredIds = filtered.map(c => c.id);
  const allFilteredSelected = filteredIds.length > 0 && filteredIds.every(id => selectedIds.includes(id));

  const toggleSelectAll = () => {
    if (allFilteredSelected) {
      setSelectedIds(prev => prev.filter(id => !filteredIds.includes(id)));
    } else {
      setSelectedIds(prev => Array.from(new Set([...prev, ...filteredIds])));
    }
  };

  const toggleSelectOne = (id: string) => {
    setSelectedIds(prev => (prev.includes(id) ? prev.filter(item => item !== id) : [...prev, id]));
  };

  const handleConfirmBatchDelete = async () => {
    if (selectedIds.length === 0) return;
    setBatchDeleting(true);
    const ok = await onBatchDeleteCommitments(selectedIds);
    setBatchDeleting(false);
    if (ok) {
      setSelectedIds([]);
      setConfirmBatchDeleteOpen(false);
    }
  };

  const handleSmartCommitmentsImport = async (mappedRows: Record<string, any>[]) => {
    if (mappedRows.length === 0) return;
    const success = await onBatchImportCommitments(mappedRows);
    if (success) {
      setArchiveTab('all');
      setSearchTerm('');
      setFilterType('all');
      setFilterStatus('all');
      setOnlyDuplicates(false);
      setIsImportOpen(false);
    }
  };

  const handleConfirmDeleteAll = async () => {
    if (!onDeleteAllCommitments) return;
    setBatchDeleting(true);
    const ok = await onDeleteAllCommitments();
    setBatchDeleting(false);
    if (ok) {
      setSelectedIds([]);
      setConfirmDeleteAllOpen(false);
    }
  };

  const totalAmount = filtered.reduce((sum, c) => sum + (c.amount || 0), 0);
  const totalPreviouslyTaken = filtered.reduce((sum, c) => sum + (c.previouslyTakenAmount || 0), 0);
  const archivedCount = commitments.filter(c => c.isArchived).length;
  const activeCount = commitments.length - archivedCount;
  const modalRemaining = computeRemaining(formData);

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="bg-white p-4 sm:p-5 rounded-2xl border border-slate-200 shadow-xs flex flex-col lg:flex-row lg:items-center justify-between gap-4 no-print">
        <div>
          <div className="flex items-center gap-2">
            <FileCheck className="w-5 h-5 text-indigo-600 shrink-0" />
            <h2 className="text-base sm:text-lg font-bold text-slate-900">
              سامانه تعهدات حسابداری، تضامین، سفته‌های پرسنلی و بایگانی
            </h2>
          </div>
          <p className="text-xs text-slate-600 mt-1">
            ثبت تعهد حسابداری، محاسبه مبالغ قبلاً دریافت‌شده و مانده قابل دریافت، چاپ رسمی تعهدنامه و بایگانی الکترونیک
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {onRefreshData && (
            <button
              type="button"
              onClick={() => onRefreshData()}
              disabled={Boolean(isRefreshing)}
              className="flex items-center gap-1.5 px-3 py-2 min-h-[40px] bg-indigo-50 hover:bg-indigo-100 text-indigo-800 rounded-xl text-xs font-bold transition-colors border border-indigo-200 cursor-pointer disabled:opacity-60"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${isRefreshing ? 'animate-spin' : ''}`} />
              <span>بروزرسانی اطلاعات</span>
            </button>
          )}
          {allowExport && (
            <button
              onClick={() => exportCommitmentsToExcel(filtered)}
              className="flex items-center gap-1.5 px-3 py-2 min-h-[40px] bg-emerald-50 hover:bg-emerald-100 text-emerald-800 rounded-xl text-xs font-bold transition-colors border border-emerald-200 cursor-pointer"
            >
              <Download className="w-3.5 h-3.5" />
              <span className="persian-num">خروجی اکسل ({toPersianDigits(filtered.length)})</span>
            </button>
          )}

          {allowImport && (
            <button
              onClick={() => setIsImportOpen(true)}
              className="flex items-center gap-1.5 px-3 py-2 min-h-[40px] bg-slate-100 hover:bg-slate-200 text-slate-800 rounded-xl text-xs font-bold transition-colors border border-slate-200 cursor-pointer"
            >
              <Upload className="w-3.5 h-3.5 text-indigo-600" />
              <span>ورود هوشمند اکسل</span>
            </button>
          )}

          <button
            onClick={downloadCommitmentsTemplate}
            className="flex items-center gap-1.5 px-3 py-2 min-h-[40px] bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl text-xs font-bold transition-colors shadow-xs cursor-pointer"
          >
            <Download className="w-3.5 h-3.5" />
            <span>فایل نمونه اکسل</span>
          </button>

          {allowDeleteAll && onDeleteAllCommitments && commitments.length > 0 && (
            <button
              onClick={() => setConfirmDeleteAllOpen(true)}
              className="flex items-center gap-1.5 px-3 py-2 min-h-[40px] bg-rose-50 hover:bg-rose-100 text-rose-700 rounded-xl text-xs font-bold transition-colors border border-rose-200 cursor-pointer"
            >
              <Trash2 className="w-3.5 h-3.5" />
              <span>حذف کل جدول تعهدات</span>
            </button>
          )}

          <button
            type="button"
            onClick={openLetterheadSampleModal}
            className="flex items-center gap-1.5 px-3 py-2 min-h-[40px] bg-amber-50 hover:bg-amber-100 text-amber-900 rounded-xl text-xs font-bold transition-colors border border-amber-300 cursor-pointer"
          >
            <FileText className="w-3.5 h-3.5 text-amber-700" />
            <span>نمونه نامه تعهد حسابداری (کاغذ آرم‌دار)</span>
          </button>

          {canCreate && (
            <button
              onClick={handleOpenAdd}
              className="flex items-center gap-1.5 px-4 py-2 min-h-[40px] bg-indigo-600 hover:bg-indigo-700 text-white rounded-xl text-xs font-bold transition-colors shadow-xs cursor-pointer"
            >
              <Plus className="w-4 h-4" />
              <span>ثبت تعهد جدید</span>
            </button>
          )}
        </div>
      </div>

      {/* Summary Strip */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 no-print">
        <div className="bg-white p-4 rounded-xl border border-slate-200 shadow-xs">
          <span className="text-xs text-slate-600 block">تعداد تعهدات فیلترشده</span>
          <span className="text-xl font-bold text-slate-800 mt-1 block persian-num">
            {toPersianDigits(filtered.length)} فقره
          </span>
        </div>

        <div className="bg-white p-4 rounded-xl border border-slate-200 shadow-xs">
          <span className="text-xs text-slate-600 block">مجموع مبالغ تعهدات فعلی</span>
          <span className="text-lg font-bold text-indigo-700 mt-1 block persian-num">
            {formatRial(totalAmount)}
          </span>
        </div>

        <div className="bg-white p-4 rounded-xl border border-slate-200 shadow-xs">
          <span className="text-xs text-slate-600 block">مجموع مبالغ قبلاً دریافت‌شده</span>
          <span className="text-lg font-bold text-amber-700 mt-1 block persian-num">
            {formatRial(totalPreviouslyTaken)}
          </span>
        </div>

        <div className="bg-white p-4 rounded-xl border border-slate-200 shadow-xs">
          <span className="text-xs text-slate-600 block">وضعیت بایگانی اسناد</span>
          <span className="text-xs font-bold text-emerald-700 mt-2 flex items-center gap-1.5 persian-num">
            <CheckCircle2 className="w-4 h-4 shrink-0" />
            <span>{toPersianDigits(activeCount)} جاری · {toPersianDigits(archivedCount)} بایگانی‌شده</span>
          </span>
        </div>
      </div>

      {/* Duplicate Personnel Warning Banner */}
      {duplicateIndex.totalDuplicateRows > 0 && (
        <div className="bg-amber-50 border border-amber-300 rounded-2xl p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3 no-print">
          <div className="flex items-center gap-2.5 text-xs text-amber-950">
            <AlertTriangle className="w-5 h-5 text-amber-600 shrink-0" />
            <div className="persian-num">
              <span className="font-bold">هشدار رکوردهای تعهد برای پرسنل تکراری:</span>{' '}
              <span>
                <b>{toPersianDigits(duplicateIndex.totalDuplicateRows)} سند تعهد</b> متعلق به پرسنل با کد پرسنلی یا کد ملی تکراری است
                ({toPersianDigits(duplicateIndex.dupCodeCount)} کد پرسنلی و {toPersianDigits(duplicateIndex.dupNationalIdCount)} کد ملی تکراری).
              </span>
            </div>
          </div>
          <button
            type="button"
            onClick={() => setOnlyDuplicates((prev) => !prev)}
            className={`px-3 py-1.5 rounded-xl text-xs font-bold border transition-colors shrink-0 cursor-pointer persian-num ${
              onlyDuplicates
                ? 'bg-amber-600 text-white border-amber-700'
                : 'bg-white text-amber-900 border-amber-300 hover:bg-amber-100'
            }`}
          >
            {onlyDuplicates
              ? 'نمایش همه تعهدات'
              : `مشاهده فقط تکراری‌ها (${toPersianDigits(duplicateIndex.totalDuplicateRows)})`}
          </button>
        </div>
      )}

      {/* Archive Tabs & Filters */}
      <div className="bg-white p-4 rounded-xl border border-slate-200 shadow-xs space-y-3 no-print">
        <div className="flex flex-wrap items-center gap-2 pb-3 border-b border-slate-100">
          <button
            onClick={() => setArchiveTab('active')}
            className={`px-3.5 py-1.5 rounded-lg text-xs font-bold transition-colors persian-num ${
              archiveTab === 'active'
                ? 'bg-indigo-600 text-white'
                : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
            }`}
          >
            اسناد جاری ({toPersianDigits(activeCount)})
          </button>
          <button
            onClick={() => setArchiveTab('archived')}
            className={`flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg text-xs font-bold transition-colors persian-num ${
              archiveTab === 'archived'
                ? 'bg-amber-600 text-white'
                : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
            }`}
          >
            <Archive className="w-3.5 h-3.5" />
            <span>بایگانی تعهدات ({toPersianDigits(archivedCount)})</span>
          </button>
          <button
            onClick={() => setArchiveTab('all')}
            className={`px-3.5 py-1.5 rounded-lg text-xs font-bold transition-colors persian-num ${
              archiveTab === 'all'
                ? 'bg-slate-900 text-white'
                : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
            }`}
          >
            نمایش همه ({toPersianDigits(commitments.length)})
          </button>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-12 gap-3">
          <div className="md:col-span-4">
            <input
              type="text"
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              placeholder="جستجو بر اساس نام، کد پرسنلی، کد ملی، ضامن یا بایگانی..."
              className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-lg text-xs text-slate-900 focus:outline-hidden focus:ring-2 focus:ring-indigo-500 persian-num"
            />
          </div>

          <div className="md:col-span-3">
            <select
              value={filterType}
              onChange={(e) => setFilterType(e.target.value)}
              className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-lg text-xs text-slate-900 focus:outline-hidden focus:ring-2 focus:ring-indigo-500"
            >
              <option value="all">همه انواع تعهدات</option>
              <option value="تعهد حسابداری">تعهد حسابداری</option>
              <option value="سفته حسن انجام کار">سفته حسن انجام کار</option>
              <option value="چک تضمین">چک تضمین</option>
              <option value="تعهد خدمت">تعهد خدمت سازمانی</option>
              <option value="تعهد دوره‌های آموزشی">تعهد دوره‌های آموزشی</option>
              <option value="محرمانگی و عدم رقابت">محرمانگی و عدم رقابت</option>
            </select>
          </div>

          <div className="md:col-span-3">
            <select
              value={filterStatus}
              onChange={(e) => setFilterStatus(e.target.value)}
              className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-lg text-xs text-slate-900 focus:outline-hidden focus:ring-2 focus:ring-indigo-500"
            >
              <option value="all">همه وضعیت‌ها</option>
              <option value="جاری و معتبر">جاری و معتبر</option>
              <option value="پایان یافته">پایان یافته</option>
              <option value="عودت داده شده">عودت داده شده</option>
              <option value="به اجرا گذاشته شده">به اجرا گذاشته شده</option>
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
      </div>

      {/* Bulk Action Bar */}
      {canDelete && selectedIds.length > 0 && (
        <div className="bg-rose-50 border border-rose-200 rounded-2xl p-3.5 flex flex-wrap items-center justify-between gap-3 no-print">
          <div className="flex items-center gap-2 text-xs font-bold text-rose-900 persian-num">
            <CheckSquare className="w-4 h-4 text-rose-600" />
            <span>{toPersianDigits(selectedIds.length)} سند تعهد انتخاب شده است</span>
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

      {/* Commitments Table (Without شماره سند / لاشه چک) */}
      <div className="bg-white rounded-2xl border border-slate-200 shadow-xs overflow-hidden no-print">
        <div className="responsive-table-container">
          <table className="w-full text-right text-xs min-w-[1050px]">
            <thead>
              <tr className="bg-slate-50/90 border-b border-slate-200 text-slate-700 font-bold">
                {canDelete && (
                  <th className="py-3 px-2.5 text-center w-10">
                    <input
                      type="checkbox"
                      checked={allFilteredSelected}
                      onChange={toggleSelectAll}
                      title="انتخاب همه ردیف‌های فیلترشده"
                      className="w-4 h-4 rounded text-indigo-600 cursor-pointer"
                    />
                  </th>
                )}
                <th className="py-3 px-3 text-center w-12">ردیف</th>
                <th className="py-3 px-3">کد پرسنلی</th>
                <th className="py-3 px-3">نام پرسنل</th>
                <th className="py-3 px-3">نوع تعهد یا تضمین</th>
                <th className="py-3 px-3">مبلغ فعلی (ریال)</th>
                <th className="py-3 px-3">قبلاً دریافت‌شده</th>
                <th className="py-3 px-3">مانده قابل دریافت</th>
                <th className="py-3 px-3">تاریخ شروع</th>
                <th className="py-3 px-3">تاریخ سررسید</th>
                <th className="py-3 px-3">نام ضامن</th>
                <th className="py-3 px-3 text-center">وضعیت / بایگانی</th>
                <th className="py-3 px-3">ثبت / آخرین ویرایش</th>
                <th className="py-3 px-3 text-center w-36">عملیات و چاپ</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {filtered.length === 0 ? (
                <tr>
                  <td colSpan={canDelete ? 14 : 13} className="py-12 text-center text-slate-600">
                    تعهدی با شرایط انتخاب‌شده یافت نشد.
                  </td>
                </tr>
              ) : (
                paginatedCommitments.map((c, idx) => {
                  const remaining = computeRemaining(c);
                  const isSelected = selectedIds.includes(c.id);
                  const dupReasons = duplicateIndex.getRowDuplicateReasons(c);
                  const isDup = dupReasons.length > 0;
                  const nid = getCommitmentNationalId(c);
                  return (
                    <tr
                      key={c.id}
                      className={
                        isSelected
                          ? 'bg-indigo-50/40 transition-colors'
                          : isDup
                          ? 'bg-amber-50/60 hover:bg-amber-100/50 transition-colors'
                          : 'hover:bg-slate-50/70 transition-colors'
                      }
                    >
                      {canDelete && (
                        <td className="py-3.5 px-2.5 text-center">
                          <input
                            type="checkbox"
                            checked={isSelected}
                            onChange={() => toggleSelectOne(c.id)}
                            className="w-4 h-4 rounded text-indigo-600 cursor-pointer"
                          />
                        </td>
                      )}
                      <td className="py-3.5 px-3 text-center text-slate-600 persian-num">
                        {toPersianDigits((safePage - 1) * pageSize + idx + 1)}
                      </td>
                      <td className="py-3.5 px-3 font-bold text-indigo-700 persian-num">
                        <div>{toPersianDigits(c.personnelCode)}</div>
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
                      <td className="py-3.5 px-3 font-bold text-slate-900">
                        <div>{c.personnelName}</div>
                        {nid && (
                          <div className="text-[10px] text-slate-500 font-normal persian-num">
                            کد ملی: {toPersianDigits(nid)}
                          </div>
                        )}
                      </td>
                      <td className="py-3.5 px-3 text-slate-800 font-medium">
                        <span className={`px-2 py-0.5 rounded-lg text-[11px] font-bold ${
                          c.commitmentType === 'تعهد حسابداری'
                            ? 'bg-indigo-50 text-indigo-800 border border-indigo-200'
                            : 'bg-slate-100 text-slate-800'
                        }`}>
                          {c.commitmentType}
                        </span>
                      </td>
                      <td className="py-3.5 px-3 font-bold text-emerald-800 persian-num">
                        {formatRial(c.amount)}
                      </td>
                      <td className="py-3.5 px-3 font-semibold text-amber-700 persian-num">
                        {formatRial(c.previouslyTakenAmount || 0)}
                      </td>
                      <td className="py-3.5 px-3 font-bold text-indigo-700 persian-num">
                        {c.maxAllowedAmount && c.maxAllowedAmount > 0 ? formatRial(remaining) : <span className="text-slate-400 font-normal">سقف نامشخص</span>}
                      </td>
                      <td className="py-3.5 px-3 text-slate-600 persian-num">
                        {toPersianDigits(c.startDate)}
                      </td>
                      <td className="py-3.5 px-3 font-medium text-slate-700 persian-num">
                        {toPersianDigits(c.endDate)}
                      </td>
                      <td className="py-3.5 px-3 text-slate-600">
                        {c.guarantorName || '—'}
                      </td>
                      <td className="py-3.5 px-3 text-center">
                        <div className="flex flex-col items-center gap-1">
                          <span className={`inline-block px-2 py-0.5 rounded-full text-[10px] font-bold ${
                            c.status === 'جاری و معتبر'
                              ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                              : c.status === 'پایان یافته'
                              ? 'bg-slate-100 text-slate-600'
                              : 'bg-amber-50 text-amber-700'
                          }`}>
                            {c.status}
                          </span>
                          {c.isArchived && (
                            <span className="inline-block px-2 py-0.5 rounded-md bg-amber-100 text-amber-900 text-[10px] font-bold persian-num">
                              بایگانی {c.archiveCode ? `(${toPersianDigits(c.archiveCode)})` : ''}
                            </span>
                          )}
                        </div>
                      </td>
                      <td className="py-3.5 px-3">
                        <EditorStampCell record={c} />
                      </td>
                      <td className="py-3.5 px-3 text-center">
                        <div className="flex items-center justify-center gap-1">
                          {canPrint && (
                            <button
                              onClick={() => openCommitmentPrintModal(c)}
                              title="چاپ نامه تعهد حسابداری (کاغذ آرم‌دار) / فرم تعهد"
                              className="p-1.5 text-indigo-600 hover:bg-indigo-50 rounded-lg transition-colors cursor-pointer"
                            >
                              <Printer className="w-4 h-4" />
                            </button>
                          )}
                          {canArchive && (
                            <button
                              onClick={() => handleToggleArchive(c)}
                              title={c.isArchived ? 'بازگردانی از بایگانی' : 'ارسال به بایگانی'}
                              className="p-1.5 text-amber-600 hover:bg-amber-50 rounded-lg transition-colors"
                            >
                              {c.isArchived ? <ArchiveRestore className="w-4 h-4" /> : <Archive className="w-4 h-4" />}
                            </button>
                          )}
                          {canEdit && (
                            <button
                              onClick={() => handleOpenEdit(c)}
                              title="ویرایش تعهد"
                              className="p-1.5 text-slate-600 hover:text-amber-600 hover:bg-amber-50 rounded-lg transition-colors"
                            >
                              <Edit2 className="w-4 h-4" />
                            </button>
                          )}
                          {canDelete && (
                            <button
                              onClick={() => setDeleteTarget(c)}
                              title="حذف تعهد"
                              className="p-1.5 text-slate-600 hover:text-rose-600 hover:bg-rose-50 rounded-lg transition-colors"
                            >
                              <Trash2 className="w-4 h-4" />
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
        <TablePagination
          currentPage={safePage}
          totalItems={filtered.length}
          pageSize={pageSize}
          onPageChange={setCurrentPage}
          onPageSizeChange={setPageSize}
        />
      </div>

      {/* Add / Edit Commitment Modal */}
      {isFormOpen && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-3 sm:p-4 overflow-y-auto no-print">
          <div className="bg-white rounded-2xl shadow-2xl border border-slate-200 w-full max-w-2xl overflow-hidden my-6 max-h-[92vh] flex flex-col">
            <div className="bg-slate-900 text-white p-4 sm:p-5 flex items-center justify-between shrink-0">
              <div className="flex items-center gap-2">
                <FileCheck className="w-5 h-5 text-indigo-400" />
                <h3 className="font-bold text-sm sm:text-base">
                  {editingCommitment ? `ویرایش تعهد (${formData.personnelName})` : 'ثبت تعهد حسابداری / تضمین پرسنلی جدید'}
                </h3>
              </div>
              <button
                onClick={() => setIsFormOpen(false)}
                className="p-1.5 text-slate-400 hover:text-white rounded-lg"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleFormSubmit} className="p-4 sm:p-6 space-y-4 text-xs overflow-y-auto flex-1">
              {formError && (
                <div className="p-3 bg-red-50 border border-red-200 text-red-700 rounded-xl flex items-center gap-2">
                  <AlertCircle className="w-4 h-4 shrink-0" />
                  <span>{formError}</span>
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div ref={personnelPickerRef}>
                  <div className="flex items-center justify-between gap-2 mb-1">
                    <label className="block font-semibold text-slate-700">
                      جستجوی پرسنل (پرونده پرسنلی، مدارک هویتی و کارگزینی) *
                    </label>
                    {onReloadPersonnelDirectory && (
                      <button
                        type="button"
                        onClick={() => onReloadPersonnelDirectory()}
                        disabled={isLoadingPersonnelDirectory}
                        title="دریافت و بروزرسانی لیست پرسنل از پرونده پرسنلی"
                        className="text-[11px] font-bold text-indigo-600 hover:text-indigo-800 flex items-center gap-1 cursor-pointer disabled:opacity-50 shrink-0"
                      >
                        <RefreshCw className={`w-3 h-3 ${isLoadingPersonnelDirectory ? 'animate-spin' : ''}`} />
                        <span>بروزرسانی</span>
                      </button>
                    )}
                  </div>
                  <div className="relative">
                    <Search className="w-4 h-4 text-slate-400 absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                    <input
                      type="text"
                      value={personnelSearchQuery}
                      onFocus={() => setIsPersonnelDropdownOpen(true)}
                      onChange={(e) => {
                        setPersonnelSearchQuery(e.target.value);
                        setIsPersonnelDropdownOpen(true);
                      }}
                      onKeyDown={(e) => {
                        if (e.key === 'Escape') {
                          setIsPersonnelDropdownOpen(false);
                        } else if (e.key === 'Enter' && isPersonnelDropdownOpen && filteredModalPersonnel.length > 0) {
                          e.preventDefault();
                          handleSelectPersonnel(filteredModalPersonnel[0]);
                        }
                      }}
                      placeholder={
                        isLoadingPersonnelDirectory && personnelList.length === 0
                          ? 'در حال دریافت اطلاعات از پرونده پرسنلی...'
                          : selectedModalPersonnel || formData.personnelName
                          ? `تغییر پرسنل (${formData.personnelName || selectedModalPersonnel?.fullName})...`
                          : 'نام، نام پدر، کد پرسنلی، کد ملی، شناسنامه یا واحد...'
                      }
                      className="w-full pr-9 pl-14 py-2 bg-slate-50 focus:bg-white border border-slate-200 focus:border-indigo-400 rounded-lg text-slate-900 placeholder:text-slate-400 outline-none transition-colors persian-num"
                    />
                    <div className="absolute left-2 top-1/2 -translate-y-1/2 flex items-center gap-1">
                      {personnelSearchQuery && (
                        <button
                          type="button"
                          onClick={() => {
                            setPersonnelSearchQuery('');
                            setIsPersonnelDropdownOpen(true);
                          }}
                          title="پاک کردن جستجو"
                          className="p-0.5 text-slate-400 hover:text-slate-600 rounded cursor-pointer"
                        >
                          <X className="w-3.5 h-3.5" />
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => setIsPersonnelDropdownOpen((prev) => !prev)}
                        title="نمایش لیست پرسنل"
                        className="p-0.5 text-slate-400 hover:text-indigo-600 rounded cursor-pointer"
                      >
                        <ChevronDown className={`w-4 h-4 transition-transform ${isPersonnelDropdownOpen ? 'rotate-180' : ''}`} />
                      </button>
                    </div>

                    {/* Searchable Personnel Results Dropdown */}
                    {isPersonnelDropdownOpen && (
                      <div className="absolute left-0 right-0 top-full mt-1 z-30 bg-white border border-slate-200 rounded-xl shadow-xl overflow-hidden">
                        <div className="px-3 py-1.5 bg-slate-50 border-b border-slate-100 flex items-center justify-between text-[11px] text-slate-500 persian-num">
                          <span>
                            {isLoadingPersonnelDirectory && personnelList.length === 0
                              ? 'در حال دریافت از پرونده پرسنلی...'
                              : `${toPersianDigits(filteredModalPersonnel.length)} پرسنل از پرونده پرسنلی یافت شد${
                                  filteredModalPersonnel.length > 80 ? ' (نمایش ۸۰ مورد اول)' : ''
                                }`}
                          </span>
                          <button
                            type="button"
                            onClick={() => setIsPersonnelDropdownOpen(false)}
                            className="text-slate-500 hover:text-slate-800 font-semibold cursor-pointer"
                          >
                            بستن
                          </button>
                        </div>
                        <div className="max-h-60 overflow-y-auto divide-y divide-slate-100">
                          {isLoadingPersonnelDirectory && personnelList.length === 0 ? (
                            <div className="p-4 text-center text-indigo-600 text-xs flex items-center justify-center gap-2">
                              <RefreshCw className="w-4 h-4 animate-spin" />
                              <span>در حال دریافت لیست پرسنل از پرونده پرسنلی، مدارک هویتی و اطلاعات کارگزینی...</span>
                            </div>
                          ) : filteredModalPersonnel.length === 0 ? (
                            <div className="p-4 text-center text-slate-500 text-xs">
                              {personnelList.length === 0
                                ? 'هیچ پرسنلی در پرونده پرسنلی ثبت نشده یا هنوز دریافت نشده است.'
                                : `پرسنلی با مشخصات «${personnelSearchQuery}» در پرونده پرسنلی یافت نشد.`}
                            </div>
                          ) : (
                            filteredModalPersonnel.slice(0, 80).map((p) => {
                              const isSelected =
                                (formData.personnelId && p.id === formData.personnelId) ||
                                (formData.personnelCode && normalizeDuplicateKey(p.personnelCode) === normalizeDuplicateKey(formData.personnelCode));
                              return (
                                <button
                                  key={p.id || p.personnelCode}
                                  type="button"
                                  onClick={() => handleSelectPersonnel(p)}
                                  className={`w-full text-right px-3 py-2.5 flex items-center justify-between gap-2 hover:bg-indigo-50 transition-colors cursor-pointer persian-num ${
                                    isSelected ? 'bg-indigo-50/90 text-indigo-900' : 'text-slate-800'
                                  }`}
                                >
                                  <div className="min-w-0">
                                    <div className="font-bold text-xs truncate flex flex-wrap items-center gap-1.5">
                                      <span>{p.fullName}</span>
                                      {p.fatherName && (
                                        <span className="text-[10px] font-medium text-slate-500">
                                          (فرزند {p.fatherName})
                                        </span>
                                      )}
                                      {p.department && (
                                        <span className="text-[10px] font-semibold text-indigo-700 bg-indigo-50 px-1.5 py-0.5 rounded">
                                          {p.department}
                                        </span>
                                      )}
                                    </div>
                                    <div className="text-[11px] text-slate-600 mt-1 flex flex-wrap items-center gap-x-2 gap-y-0.5">
                                      <span>کد پرسنلی: {toPersianDigits(p.personnelCode)}</span>
                                      {p.nationalId && <span>· کدملی: {toPersianDigits(p.nationalId)}</span>}
                                      {p.shenasnamehNumber && <span>· شناسنامه: {toPersianDigits(p.shenasnamehNumber)}</span>}
                                      {(p.position || p.jobTitle) && <span>· {p.position || p.jobTitle}</span>}
                                      {p.workLocation && <span>· {p.workLocation}</span>}
                                      {p.phone && <span>· همراه: {toPersianDigits(p.phone)}</span>}
                                    </div>
                                  </div>
                                  {isSelected && (
                                    <CheckCircle2 className="w-4 h-4 text-indigo-600 shrink-0" />
                                  )}
                                </button>
                              );
                            })
                          )}
                        </div>
                      </div>
                    )}
                  </div>

                  {/* Selected Personnel Details Card from پرونده پرسنلی، مدارک هویتی و اطلاعات کارگزینی */}
                  {(selectedModalPersonnel || formData.personnelCode) && (
                    <div className="mt-1.5 px-2.5 py-2 bg-emerald-50 border border-emerald-200 rounded-lg flex items-start justify-between gap-2 text-[11px] text-emerald-950 persian-num">
                      <div className="min-w-0 space-y-0.5">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <UserCheck className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                          <span className="font-bold">
                            {selectedModalPersonnel?.fullName || formData.personnelName}
                          </span>
                          {selectedModalPersonnel?.fatherName && (
                            <span className="text-emerald-800">
                              (فرزند {selectedModalPersonnel.fatherName})
                            </span>
                          )}
                          <span className="text-emerald-700 font-semibold">
                            · کد پرسنلی: {toPersianDigits(selectedModalPersonnel?.personnelCode || formData.personnelCode || '')}
                          </span>
                        </div>
                        {(selectedModalPersonnel?.nationalId ||
                          selectedModalPersonnel?.shenasnamehNumber ||
                          selectedModalPersonnel?.department ||
                          selectedModalPersonnel?.position ||
                          selectedModalPersonnel?.jobTitle) && (
                          <div className="text-[10px] text-slate-600 flex flex-wrap items-center gap-x-2 gap-y-0.5 pr-5">
                            {selectedModalPersonnel?.nationalId && (
                              <span>کدملی: {toPersianDigits(selectedModalPersonnel.nationalId)}</span>
                            )}
                            {selectedModalPersonnel?.shenasnamehNumber && (
                              <span>· شناسنامه: {toPersianDigits(selectedModalPersonnel.shenasnamehNumber)}</span>
                            )}
                            {selectedModalPersonnel?.department && (
                              <span>· واحد: {selectedModalPersonnel.department}</span>
                            )}
                            {(selectedModalPersonnel?.position || selectedModalPersonnel?.jobTitle) && (
                              <span>· {selectedModalPersonnel.position || selectedModalPersonnel.jobTitle}</span>
                            )}
                          </div>
                        )}
                      </div>
                      {!editingCommitment && (
                        <button
                          type="button"
                          onClick={() => {
                            setFormData((prev) => ({
                              ...prev,
                              personnelCode: '',
                              personnelName: '',
                              personnelId: '',
                              previouslyTakenAmount: 0,
                            }));
                            setPersonnelSearchQuery('');
                            setIsPersonnelDropdownOpen(true);
                          }}
                          title="حذف انتخاب و جستجوی مجدد"
                          className="text-emerald-700 hover:text-rose-600 p-0.5 rounded shrink-0 cursor-pointer"
                        >
                          <X className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>
                  )}
                </div>

                <div>
                  <label className="block font-semibold text-slate-700 mb-1">نوع تعهد یا ضمانت *</label>
                  <select
                    value={formData.commitmentType}
                    onChange={(e) => setFormData({ ...formData, commitmentType: e.target.value as CommitmentType })}
                    className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-lg text-slate-900 font-bold"
                  >
                    <option value="تعهد حسابداری">تعهد حسابداری</option>
                    <option value="سفته حسن انجام کار">سفته حسن انجام کار</option>
                    <option value="چک تضمین">چک تضمین</option>
                    <option value="تعهد خدمت">تعهد خدمت سازمانی</option>
                    <option value="تعهد دوره‌های آموزشی">تعهد دوره‌های آموزشی</option>
                    <option value="محرمانگی و عدم رقابت">محرمانگی و عدم رقابت</option>
                  </select>
                </div>
              </div>

              {/* Financial Quota Section: قبلاً چقدر گرفته و چقدر دیگه می‌تونه بگیره */}
              <div className="bg-indigo-50/60 border border-indigo-200 rounded-xl p-4 space-y-3">
                <div className="flex items-center gap-1.5 font-bold text-indigo-950">
                  <Wallet className="w-4 h-4 text-indigo-600" />
                  <span>محاسبه مبالغ تعهد، دریافتی قبلی و سقف مانده قابل دریافت</span>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <div>
                    <label className="block font-semibold text-slate-700 mb-1">مبلغ تعهد فعلی (ریال) *</label>
                    <input
                      type="text"
                      inputMode="numeric"
                      value={toPersianDigits(formData.amount ?? '')}
                      onChange={(e) => {
                        const clean = toEnglishDigits(e.target.value).replace(/[^\d]/g, '');
                        setFormData({ ...formData, amount: Number(clean || 0) });
                      }}
                      className="w-full px-3 py-2 bg-white border border-indigo-300 rounded-lg text-slate-900 persian-num font-bold"
                    />
                    <span className="text-[11px] text-emerald-700 mt-1 block persian-num font-bold">
                      {formatRial(formData.amount)}
                    </span>
                  </div>

                  <div>
                    <label className="block font-semibold text-slate-700 mb-1">قبلاً چقدر گرفته؟ (ریال)</label>
                    <input
                      type="text"
                      inputMode="numeric"
                      value={toPersianDigits(formData.previouslyTakenAmount ?? '')}
                      onChange={(e) => {
                        const clean = toEnglishDigits(e.target.value).replace(/[^\d]/g, '');
                        setFormData({ ...formData, previouslyTakenAmount: Number(clean || 0) });
                      }}
                      className="w-full px-3 py-2 bg-white border border-slate-200 rounded-lg text-slate-900 persian-num font-bold"
                    />
                    <span className="text-[11px] text-amber-700 mt-1 block persian-num">
                      {formatRial(formData.previouslyTakenAmount)}
                    </span>
                  </div>

                  <div>
                    <label className="block font-semibold text-slate-700 mb-1">سقف مجاز کل (ریال)</label>
                    <input
                      type="text"
                      inputMode="numeric"
                      value={toPersianDigits(formData.maxAllowedAmount ?? '')}
                      onChange={(e) => {
                        const clean = toEnglishDigits(e.target.value).replace(/[^\d]/g, '');
                        setFormData({ ...formData, maxAllowedAmount: Number(clean || 0) });
                      }}
                      className="w-full px-3 py-2 bg-white border border-slate-200 rounded-lg text-slate-900 persian-num font-bold"
                    />
                    <span className="text-[11px] text-slate-600 mt-1 block persian-num">
                      {formatRial(formData.maxAllowedAmount)}
                    </span>
                  </div>
                </div>

                <div className="p-3 bg-white rounded-lg border border-indigo-200 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                  <span className="font-bold text-slate-700">مانده مجاز (چقدر دیگر می‌تواند بگیرد؟):</span>
                  <span className={`text-sm font-bold persian-num ${modalRemaining > 0 ? 'text-emerald-700' : 'text-rose-700'}`}>
                    {formData.maxAllowedAmount && formData.maxAllowedAmount > 0
                      ? `${formatRial(modalRemaining)} (${numberToPersianWords(modalRemaining)} ریال)`
                      : 'سقف کل وارد نشده است'}
                  </span>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">تاریخ شروع / اخذ تعهد (شمسی)</label>
                  <input
                    type="text"
                    value={toPersianDigits(formData.startDate || '')}
                    onChange={(e) => setFormData({ ...formData, startDate: toEnglishDigits(e.target.value) })}
                    placeholder="۱۴۰۳/۰۱/۰۱"
                    className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-lg text-slate-900 persian-num"
                  />
                </div>

                <div>
                  <label className="block font-semibold text-slate-700 mb-1">تاریخ سررسید / خاتمه تعهد (شمسی)</label>
                  <input
                    type="text"
                    value={toPersianDigits(formData.endDate || '')}
                    onChange={(e) => setFormData({ ...formData, endDate: toEnglishDigits(e.target.value) })}
                    placeholder="۱۴۰۵/۰۱/۰۱"
                    className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-lg text-slate-900 persian-num"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">نام و مشخصات ضامن</label>
                  <input
                    type="text"
                    value={formData.guarantorName || ''}
                    onChange={(e) => setFormData({ ...formData, guarantorName: e.target.value })}
                    placeholder="نام ضامن و نسبت"
                    className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-lg text-slate-900"
                  />
                </div>

                <div>
                  <label className="block font-semibold text-slate-700 mb-1">وضعیت تعهد</label>
                  <select
                    value={formData.status}
                    onChange={(e) => setFormData({ ...formData, status: e.target.value as CommitmentStatus })}
                    className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-lg text-slate-900"
                  >
                    <option value="جاری و معتبر">جاری و معتبر</option>
                    <option value="پایان یافته">پایان یافته</option>
                    <option value="عودت داده شده">عودت داده شده به پرسنل</option>
                    <option value="به اجرا گذاشته شده">به اجرا گذاشته شده</option>
                  </select>
                </div>
              </div>

              <label className="flex items-center gap-2 cursor-pointer select-none p-2.5 bg-amber-50/70 border border-amber-200 rounded-lg">
                <input
                  type="checkbox"
                  checked={!!formData.isArchived}
                  onChange={(e) => setFormData({ ...formData, isArchived: e.target.checked })}
                  className="w-4 h-4 rounded text-amber-600"
                />
                <span className="font-bold text-amber-900">ارسال مستقیم به بایگانی تعهدات</span>
              </label>

              <div>
                <label className="block font-semibold text-slate-700 mb-1">توضیحات و شرایط تعهدنامه</label>
                <textarea
                  rows={2}
                  value={formData.notes || ''}
                  onChange={(e) => setFormData({ ...formData, notes: e.target.value })}
                  placeholder="موضوع تعهد حسابداری، شرایط بازپرداخت یا کسر از کارانه..."
                  className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-lg text-slate-900"
                />
              </div>

              <div className="pt-4 border-t border-slate-200 flex items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setIsFormOpen(false)}
                  className="px-4 py-2 border border-slate-200 text-slate-700 hover:bg-slate-100 rounded-xl font-bold"
                >
                  انصراف
                </button>
                <button
                  type="submit"
                  className="px-5 py-2 bg-indigo-600 hover:bg-indigo-700 text-white rounded-xl font-bold shadow-sm"
                >
                  ذخیره تعهد در سیستم
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Printable Accounting Commitment Sheet Modal (Letterhead Letter + Full Form) */}
      {printingCommitment && (
        <div className="fixed inset-0 z-50 bg-slate-900/70 flex items-center justify-center p-2 sm:p-4 overflow-y-auto print:static print:bg-white print:p-0">
          <div className="bg-white rounded-2xl shadow-2xl border border-slate-300 w-full max-w-4xl overflow-hidden my-4 max-h-[94vh] flex flex-col print:max-h-none print:border-0 print:shadow-none print:rounded-none print-sheet">
            <div className="bg-slate-900 text-white p-4 flex flex-wrap items-center justify-between gap-2 shrink-0 no-print">
              <div className="flex items-center gap-2">
                <FileText className="w-4 h-4 text-amber-400" />
                <span className="font-bold text-sm">
                  {printMode === 'letterhead'
                    ? 'نامه تعهد حسابداری جهت چاپ بر روی کاغذ آرم‌دار شرکت'
                    : 'پیش‌نمایش چاپ فرم مشخصات تعهدنامه حسابداری'}
                </span>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <div className="flex items-center bg-slate-800 p-0.5 rounded-lg text-[11px]">
                  <button
                    type="button"
                    onClick={() => setPrintMode('letterhead')}
                    className={`px-2.5 py-1 rounded-md font-bold transition-colors cursor-pointer ${
                      printMode === 'letterhead' ? 'bg-amber-400 text-slate-950' : 'text-slate-300 hover:text-white'
                    }`}
                  >
                    نامه کاغذ آرم‌دار
                  </button>
                  {printingCommitment.id !== '__sample_letter__' && (
                    <button
                      type="button"
                      onClick={() => setPrintMode('form')}
                      className={`px-2.5 py-1 rounded-md font-bold transition-colors cursor-pointer ${
                        printMode === 'form' ? 'bg-amber-400 text-slate-950' : 'text-slate-300 hover:text-white'
                      }`}
                    >
                      فرم کامل تعهد
                    </button>
                  )}
                </div>
                <button
                  type="button"
                  onClick={() => window.print()}
                  className="flex items-center gap-1.5 px-4 py-1.5 bg-emerald-600 hover:bg-emerald-700 text-white rounded-lg text-xs font-bold cursor-pointer"
                >
                  <Printer className="w-4 h-4" />
                  <span>چاپ بر روی کاغذ آرم‌دار</span>
                </button>
                <button
                  type="button"
                  onClick={() => setPrintingCommitment(null)}
                  className="p-1.5 text-slate-300 hover:text-white rounded-lg cursor-pointer"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>
            </div>

            {printMode === 'letterhead' && (
              <div className="bg-slate-50 border-b border-slate-200 p-4 space-y-3 text-xs shrink-0 no-print">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="font-bold text-slate-800">
                    ویرایش مشخصات نامه قبل از چاپ بر روی کاغذ آرم‌دار شرکت:
                  </span>
                  <label className="flex items-center gap-2 cursor-pointer select-none text-[11px] font-semibold text-slate-700 bg-white px-2.5 py-1 rounded-lg border border-slate-200">
                    <input
                      type="checkbox"
                      checked={letterDraft.usePreprintedMargin}
                      onChange={(e) =>
                        setLetterDraft((prev) => ({ ...prev, usePreprintedMargin: e.target.checked }))
                      }
                      className="w-3.5 h-3.5 rounded text-indigo-600"
                    />
                    <span>در نظر گرفتن فاصله بالای کاغذ آرم‌دار چاپی (۴۰ میلی‌متر)</span>
                  </label>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5">
                  <div className="sm:col-span-2">
                    <label className="block text-[11px] font-semibold text-slate-600 mb-1">خطاب به (گیرنده نامه)</label>
                    <input
                      type="text"
                      value={letterDraft.recipient}
                      onChange={(e) => setLetterDraft((p) => ({ ...p, recipient: e.target.value }))}
                      className="w-full px-2.5 py-1.5 bg-white border border-slate-200 rounded-lg text-slate-900"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-semibold text-slate-600 mb-1">موضوع نامه</label>
                    <input
                      type="text"
                      value={letterDraft.subject}
                      onChange={(e) => setLetterDraft((p) => ({ ...p, subject: e.target.value }))}
                      className="w-full px-2.5 py-1.5 bg-white border border-slate-200 rounded-lg text-slate-900"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-semibold text-slate-600 mb-1">مبلغ وام / تعهد (ریال)</label>
                    <input
                      type="text"
                      inputMode="numeric"
                      value={toPersianDigits(letterDraft.amount || 0)}
                      onChange={(e) => {
                        const clean = toEnglishDigits(e.target.value).replace(/[^\d]/g, '');
                        setLetterDraft((p) => ({ ...p, amount: Number(clean || 0) }));
                      }}
                      className="w-full px-2.5 py-1.5 bg-white border border-slate-200 rounded-lg text-slate-900 persian-num font-bold"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-semibold text-slate-600 mb-1">عنوان</label>
                    <select
                      value={letterDraft.honorific}
                      onChange={(e) =>
                        setLetterDraft((p) => ({ ...p, honorific: e.target.value as 'آقای' | 'خانم' }))
                      }
                      className="w-full px-2.5 py-1.5 bg-white border border-slate-200 rounded-lg text-slate-900"
                    >
                      <option value="آقای">آقای</option>
                      <option value="خانم">خانم</option>
                    </select>
                  </div>
                  <div>
                    <label className="block text-[11px] font-semibold text-slate-600 mb-1">نام و نام خانوادگی</label>
                    <input
                      type="text"
                      value={letterDraft.fullName}
                      onChange={(e) => setLetterDraft((p) => ({ ...p, fullName: e.target.value }))}
                      className="w-full px-2.5 py-1.5 bg-white border border-slate-200 rounded-lg text-slate-900"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-semibold text-slate-600 mb-1">نام پدر</label>
                    <input
                      type="text"
                      value={letterDraft.fatherName}
                      onChange={(e) => setLetterDraft((p) => ({ ...p, fatherName: e.target.value }))}
                      placeholder="مثال: عبدالحسین"
                      className="w-full px-2.5 py-1.5 bg-white border border-slate-200 rounded-lg text-slate-900"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-semibold text-slate-600 mb-1">کد ملی</label>
                    <input
                      type="text"
                      value={toPersianDigits(letterDraft.nationalId)}
                      onChange={(e) =>
                        setLetterDraft((p) => ({ ...p, nationalId: toEnglishDigits(e.target.value) }))
                      }
                      placeholder="3071150679"
                      className="w-full px-2.5 py-1.5 bg-white border border-slate-200 rounded-lg text-slate-900 persian-num"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-semibold text-slate-600 mb-1">شماره نامه (اختیاری)</label>
                    <input
                      type="text"
                      value={toPersianDigits(letterDraft.letterNumber)}
                      onChange={(e) => setLetterDraft((p) => ({ ...p, letterNumber: toEnglishDigits(e.target.value) }))}
                      placeholder="روی سربرگ"
                      className="w-full px-2.5 py-1.5 bg-white border border-slate-200 rounded-lg text-slate-900 persian-num"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-semibold text-slate-600 mb-1">تاریخ نامه (اختیاری)</label>
                    <input
                      type="text"
                      value={toPersianDigits(letterDraft.letterDate)}
                      onChange={(e) => setLetterDraft((p) => ({ ...p, letterDate: toEnglishDigits(e.target.value) }))}
                      placeholder="روی سربرگ"
                      className="w-full px-2.5 py-1.5 bg-white border border-slate-200 rounded-lg text-slate-900 persian-num"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-semibold text-slate-600 mb-1">نام امضاکننده</label>
                    <input
                      type="text"
                      value={letterDraft.signerName}
                      onChange={(e) => setLetterDraft((p) => ({ ...p, signerName: e.target.value }))}
                      className="w-full px-2.5 py-1.5 bg-white border border-slate-200 rounded-lg text-slate-900"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-semibold text-slate-600 mb-1">سمت امضاکننده</label>
                    <input
                      type="text"
                      value={letterDraft.signerTitle}
                      onChange={(e) => setLetterDraft((p) => ({ ...p, signerTitle: e.target.value }))}
                      className="w-full px-2.5 py-1.5 bg-white border border-slate-200 rounded-lg text-slate-900"
                    />
                  </div>
                </div>
              </div>
            )}

            {/* Printable Body */}
            <div className="overflow-y-auto flex-1 bg-slate-100/70 p-3 sm:p-6 print:overflow-visible print:bg-white print:p-0">
              {printMode === 'letterhead' ? (
                <div
                  dir="rtl"
                  className={`mx-auto bg-white text-slate-950 border border-slate-200 shadow-xs rounded-xl px-8 sm:px-14 pb-16 print:border-0 print:shadow-none print:rounded-none print:px-10 ${
                    letterDraft.usePreprintedMargin
                      ? 'pt-24 sm:pt-28 print:pt-[42mm]'
                      : 'pt-8 sm:pt-10 print:pt-[14mm]'
                  }`}
                >
                  {(letterDraft.letterNumber || letterDraft.letterDate) && (
                    <div className="flex justify-end mb-6 text-xs text-slate-800 persian-num">
                      <div className="space-y-1 text-right min-w-[140px]">
                        {letterDraft.letterDate && (
                          <div>تاریخ: <b>{toPersianDigits(letterDraft.letterDate)}</b></div>
                        )}
                        {letterDraft.letterNumber && (
                          <div>شماره: <b>{toPersianDigits(letterDraft.letterNumber)}</b></div>
                        )}
                      </div>
                    </div>
                  )}

                  <div className="space-y-4 text-[14px] sm:text-[15px] leading-9 text-slate-950 persian-num">
                    <div className="font-extrabold text-[15px] sm:text-[16px]">
                      {letterDraft.recipient}
                    </div>
                    <div className="font-bold">
                      موضوع: {letterDraft.subject || 'تعهد حسابداری'}
                    </div>
                    <div className="font-bold pt-1">
                      با سلام و احترام
                    </div>
                    <p className="text-justify leading-9">
                      حسابداری این شرکت تعهد می‌نماید در صورت عدم پرداخت اقساط وام به مبلغ{' '}
                      <b>
                        {toPersianDigits(Number(letterDraft.amount || 0).toLocaleString('en-US')).replace(/,/g, '،')} ریال
                      </b>{' '}
                      بنام {letterDraft.honorific}{' '}
                      <b>{letterDraft.fullName || '................'}</b>{' '}
                      فرزند{' '}
                      <b>{letterDraft.fatherName || '................'}</b>{' '}
                      با کد ملی{' '}
                      <b>{toPersianDigits(letterDraft.nationalId || '................')}</b>{' '}
                      از حقوق نامبرده مادامیکه در این شرکت شاغل باشد بعد از اعلام بانک و با رعایت سقف قانونی کسر و به حساب آن بانک واریز نماید.
                    </p>
                    <p className="pr-4 font-medium">
                      این نامه بدون مهر برجسته فاقد اعتبار می‌باشد.
                    </p>
                  </div>

                  <div className="mt-14 flex justify-end pl-4 sm:pl-10">
                    <div className="text-center space-y-2 min-w-[230px] text-[14px] sm:text-[15px]">
                      <div className="font-bold">با تشکر</div>
                      <div className="font-extrabold pt-2">{letterDraft.signerName}</div>
                      <div className="font-bold text-slate-800">{letterDraft.signerTitle}</div>
                    </div>
                  </div>
                </div>
              ) : (
                /* Formal A4 Document Content (Full Form) */
                <div className="bg-white p-6 sm:p-10 space-y-6 text-slate-900 text-xs sm:text-sm leading-relaxed rounded-xl border border-slate-200 print:border-0 print:p-0">
                  <div className="border-b-2 border-slate-800 pb-4 flex items-center justify-between">
                    <div>
                      <h2 className="text-lg font-extrabold text-slate-900">فرم رسمی تعهد حسابداری و مالی پرسنل</h2>
                      <p className="text-xs text-slate-600 mt-1">امور کارگزینی و واحد حسابداری منابع انسانی</p>
                    </div>
                    <div className="text-left text-xs space-y-1 persian-num">
                      <div>تاریخ تنظیم: <b>{toPersianDigits(printingCommitment.startDate)}</b></div>
                      <div>تاریخ سررسید: <b>{toPersianDigits(printingCommitment.endDate)}</b></div>
                      {printingCommitment.archiveCode && (
                        <div>کد بایگانی: <b>{toPersianDigits(printingCommitment.archiveCode)}</b></div>
                      )}
                    </div>
                  </div>

                  <div className="grid grid-cols-2 gap-3 bg-slate-50 p-4 rounded-xl border border-slate-300 text-xs persian-num">
                    <div>نام و نام خانوادگی متعهد: <b>{printingCommitment.personnelName}</b></div>
                    <div>کد پرسنلی: <b>{toPersianDigits(printingCommitment.personnelCode)}</b></div>
                    <div>نوع تعهد: <b>{printingCommitment.commitmentType}</b></div>
                    <div>نام ضامن: <b>{printingCommitment.guarantorName || 'ندارد'}</b></div>
                  </div>

                  <div className="space-y-2 text-justify leading-7">
                    <p>
                      اینجانب <b className="mx-1">{printingCommitment.personnelName}</b> با کد پرسنلی{' '}
                      <b className="persian-num mx-1">{toPersianDigits(printingCommitment.personnelCode)}</b>، متعهد می‌گردم مبلغ{' '}
                      <b className="persian-num mx-1">{formatRial(printingCommitment.amount)}</b> (به حروف:{' '}
                      <b>{numberToPersianWords(printingCommitment.amount)} ریال</b>) بابت{' '}
                      <b>{printingCommitment.commitmentType}</b> را در چارچوب ضوابط مالی و حسابداری سازمان تعهد نموده و در صورت عدم تسویه تا تاریخ{' '}
                      <b className="persian-num">{toPersianDigits(printingCommitment.endDate)}</b>، واحد حسابداری مجاز به کسر از حقوق، کارانه و مزایای اینجانب می‌باشد.
                    </p>
                    {printingCommitment.notes && (
                      <p className="text-xs text-slate-700 bg-slate-50 p-3 rounded-lg border border-slate-200">
                        <b>توضیحات تکمیلی:</b> {printingCommitment.notes}
                      </p>
                    )}
                  </div>

                  {/* Financial Quota Box */}
                  <div className="grid grid-cols-3 gap-3 border border-slate-300 rounded-xl p-4 bg-slate-50/70 text-xs persian-num">
                    <div>
                      <span className="text-slate-600 block">قبلاً دریافت‌شده:</span>
                      <b className="text-slate-900">{formatRial(printingCommitment.previouslyTakenAmount || 0)}</b>
                    </div>
                    <div>
                      <span className="text-slate-600 block">تعهد فعلی:</span>
                      <b className="text-slate-900">{formatRial(printingCommitment.amount)}</b>
                    </div>
                    <div>
                      <span className="text-slate-600 block">مانده قابل دریافت از سقف:</span>
                      <b className="text-slate-900">
                        {printingCommitment.maxAllowedAmount && printingCommitment.maxAllowedAmount > 0
                          ? formatRial(computeRemaining(printingCommitment))
                          : 'تعیین نشده'}
                      </b>
                    </div>
                  </div>

                  {/* Signature Blocks */}
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-4 pt-8 text-center text-xs">
                    <div className="border-t border-slate-400 pt-2">
                      <div className="font-bold">امضاء و اثر انگشت متعهد</div>
                      <div className="text-slate-500 mt-1">{printingCommitment.personnelName}</div>
                    </div>
                    <div className="border-t border-slate-400 pt-2">
                      <div className="font-bold">امضاء ضامن</div>
                      <div className="text-slate-500 mt-1">{printingCommitment.guarantorName || '—'}</div>
                    </div>
                    <div className="border-t border-slate-400 pt-2">
                      <div className="font-bold">تایید واحد حسابداری</div>
                      <div className="text-slate-500 mt-1">مهر و امضاء</div>
                    </div>
                    <div className="border-t border-slate-400 pt-2">
                      <div className="font-bold">تایید امور کارگزینی</div>
                      <div className="text-slate-500 mt-1">مهر و امضاء</div>
                    </div>
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Smart Excel Batch Import Modal */}
      {isImportOpen && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4 overflow-y-auto no-print">
          <div className="bg-white rounded-2xl shadow-2xl border border-slate-200 w-full max-w-5xl overflow-hidden my-6 p-5 max-h-[92vh] overflow-y-auto">
            <SmartExcelImportMapper
              moduleType="commitments"
              title="ورود هوشمند فایل اکسل تعهدات حسابداری و تضامین پرسنل"
              subtitle="تشخیص و تطبیق خودکار ستون‌های کد پرسنلی، نوع تعهد، مبلغ فعلی، مبلغ قبلاً دریافت‌شده، سقف مجاز، ضامن و وضعیت با هر فایل اکسل"
              onDownloadTemplate={downloadCommitmentsTemplate}
              templateLabel="دانلود فایل نمونه تعهدات"
              onImport={handleSmartCommitmentsImport}
              onCancel={() => setIsImportOpen(false)}
              accentColor="amber"
              confirmLabel="تأیید و ثبت تعهدات در دیتابیس"
            />
          </div>
        </div>
      )}

      {/* Delete Confirmation Modal */}
      {deleteTarget && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4 no-print">
          <div className="bg-white rounded-2xl shadow-2xl border border-slate-200 max-w-md w-full p-6 space-y-4 text-xs">
            <h3 className="text-sm font-bold text-slate-900">تأیید حذف تعهد</h3>
            <p className="text-slate-600">
              آیا از حذف سند تعهد پرسنل <b>{deleteTarget.personnelName}</b> اطمینان دارید؟
            </p>
            <div className="flex justify-end gap-2 pt-2">
              <button
                onClick={() => setDeleteTarget(null)}
                className="px-4 py-2 border border-slate-200 rounded-xl font-bold text-slate-700 hover:bg-slate-100"
              >
                انصراف
              </button>
              <button
                onClick={handleConfirmDelete}
                className="px-4 py-2 bg-red-600 hover:bg-red-700 text-white rounded-xl font-bold"
              >
                حذف قطعی
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Batch Delete Confirmation Modal */}
      {confirmBatchDeleteOpen && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4 no-print">
          <div className="bg-white rounded-2xl shadow-2xl border border-slate-200 max-w-md w-full p-6 space-y-4 text-xs">
            <div className="flex items-center gap-2 text-rose-700">
              <AlertCircle className="w-5 h-5 shrink-0" />
              <h3 className="text-sm font-bold">تأیید حذف گروهی اسناد تعهدات</h3>
            </div>
            <p className="text-slate-600 leading-relaxed persian-num">
              آیا از حذف قطعی <b>{toPersianDigits(selectedIds.length)} سند تعهد</b> انتخاب‌شده از پایگاه داده اطمینان دارید؟
            </p>
            <div className="flex justify-end gap-2 pt-2">
              <button
                onClick={() => setConfirmBatchDeleteOpen(false)}
                disabled={batchDeleting}
                className="px-4 py-2 border border-slate-200 rounded-xl font-bold text-slate-700 hover:bg-slate-100"
              >
                انصراف
              </button>
              <button
                onClick={handleConfirmBatchDelete}
                disabled={batchDeleting}
                className="px-4 py-2 bg-rose-600 hover:bg-rose-700 text-white rounded-xl font-bold disabled:opacity-50 persian-num"
              >
                {batchDeleting ? 'در حال حذف...' : `بله، حذف ${toPersianDigits(selectedIds.length)} سند`}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Delete All Commitments Confirmation Modal */}
      {confirmDeleteAllOpen && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4 no-print">
          <div className="bg-white rounded-2xl shadow-2xl border border-rose-200 max-w-md w-full p-6 space-y-4 text-xs">
            <div className="flex items-center gap-2 text-rose-700">
              <AlertCircle className="w-5 h-5 shrink-0" />
              <h3 className="text-sm font-bold">حذف کامل جدول تعهدات و تضامین</h3>
            </div>
            <p className="text-slate-600 leading-relaxed persian-num">
              آیا از حذف قطعی تمامی <b>{toPersianDigits(commitments.length)} سند تعهد</b> (جاری و بایگانی‌شده) از پایگاه داده اطمینان دارید؟
            </p>
            <div className="flex justify-end gap-2 pt-2">
              <button
                onClick={() => setConfirmDeleteAllOpen(false)}
                disabled={batchDeleting}
                className="px-4 py-2 border border-slate-200 rounded-xl font-bold text-slate-700 hover:bg-slate-100"
              >
                انصراف
              </button>
              <button
                onClick={handleConfirmDeleteAll}
                disabled={batchDeleting}
                className="px-4 py-2 bg-rose-600 hover:bg-rose-700 text-white rounded-xl font-bold disabled:opacity-50"
              >
                {batchDeleting ? 'در حال پاکسازی...' : 'بله، جدول تعهدات پاک شود'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
