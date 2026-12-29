import React, { useState, useMemo, useRef, useEffect } from 'react';
import * as XLSX from 'xlsx';
import {
  X,
  Upload,
  FileSpreadsheet,
  CheckCircle2,
  AlertTriangle,
  Copy,
  UserPlus,
  Users,
  Download,
  Loader2,
  RefreshCw,
  FileWarning,
  SlidersHorizontal,
  Sparkles,
} from 'lucide-react';
import { Personnel, AuthUser } from '../types';
import {
  CustomerImportRowInput,
  CustomerImportPreviewResponse,
  CustomerImportCommitRowResult,
  previewCustomerFileImport,
  commitCustomerFileImport,
} from '../api';
import {
  toPersianDigits,
  sanitizeDigits,
  handleNumericFocus,
  isPersonnelActive,
} from '../utils';

interface CustomerFileImportModalProps {
  isOpen: boolean;
  onClose: () => void;
  personnelList: Personnel[];
  currentPersonnel?: Personnel | null;
  currentUser?: AuthUser | null;
  isAdmin?: boolean;
  activeTenantId?: string;
  onImportCompleted: () => void;
}

type ColumnMap = {
  phone: string;
  landline: string;
  company_name: string;
  manager_name: string;
  business_type: string;
  province: string;
  city: string;
  notes: string;
};

type PreviewFilter = 'all' | 'new' | 'append_existing' | 'duplicate' | 'invalid';
type ResultFilter = 'all' | 'imported' | 'appended' | 'duplicate' | 'failed';

const EMPTY_MAP: ColumnMap = {
  phone: '',
  landline: '',
  company_name: '',
  manager_name: '',
  business_type: '',
  province: '',
  city: '',
  notes: '',
};

function looksLikePhone(val: string): boolean {
  const clean = String(val || '')
    .replace(/[۰-۹]/g, (d) => String('۰۱۲۳۴۵۶۷۸۹'.indexOf(d)))
    .replace(/[٠-٩]/g, (d) => String('٠١٢٣٤٥٦٧٨٩'.indexOf(d)))
    .replace(/[\s\-_()+]/g, '');
  return /^0?9\d{9}$/.test(clean) || /^989\d{9}$/.test(clean) || /^0\d{7,10}$/.test(clean);
}

function autoDetectColumns(headers: string[], sampleRows: Record<string, string>[]): ColumnMap {
  const map: ColumnMap = { ...EMPTY_MAP };
  const norm = (s: string) =>
    s
      .toLowerCase()
      .replace(/ي/g, 'ی')
      .replace(/ك/g, 'ک')
      .replace(/[\s_\-./]/g, '');

  const matchHeader = (patterns: RegExp[], exclude: string[] = []): string => {
    for (const h of headers) {
      if (exclude.includes(h)) continue;
      const nh = norm(h);
      if (patterns.some((p) => p.test(nh))) return h;
    }
    return '';
  };

  map.phone = matchHeader([
    /موبایل|تلفنهمراه|شمارهتماس|شمارهموبایل|شمارهتلفن|تلفن|شماره|همراه/,
    /^(mobile|mobiles|phone|phones|cell|tel|number|contact|phonenumber|mobilenumber)$/,
    /(mobile|phone|cell|tel)/,
  ]);

  map.landline = matchHeader(
    [/ثابت|تلفنثابت|داخلی/, /^(landline|landlines|phoneline|phonelines|officephone)$/],
    [map.phone]
  );

  map.company_name = matchHeader(
    [/شرکت|برند|فروشگاه|مجموعه|کسبوکار|نامشرکت|نامفروشگاه|ناممشتری|مشتری/, /(company|brand|business|shop|store|market|customer)/],
    [map.phone, map.landline]
  );

  map.manager_name = matchHeader(
    [/مدیر|ناممدیر|نامونامخانوادگی|نامشخص|ناممخاطب|مخاطب|نام/, /(manager|owner|fullname|contactname|person|name)/],
    [map.phone, map.landline, map.company_name]
  );

  map.business_type = matchHeader(
    [/صنف|حوزه|شغل|فعالیت/, /(job|category|industry|businesstype|guild)/],
    [map.phone, map.landline, map.company_name, map.manager_name]
  );

  map.province = matchHeader([/استان/, /province|state/], [map.phone, map.landline, map.company_name]);
  map.city = matchHeader([/شهر|شهرستان/, /city|town/], [map.phone, map.landline, map.company_name]);
  map.notes = matchHeader(
    [/توضیح|یادداشت|شرح|گزارش/, /(note|notes|desc|description|comment|report)/],
    [map.phone, map.landline, map.company_name, map.manager_name]
  );

  // Fallback: inspect data cells if no phone column header matched
  if (!map.phone && headers.length > 0) {
    let bestHeader = '';
    let bestHits = 0;
    for (const h of headers) {
      let hits = 0;
      for (const r of sampleRows.slice(0, 20)) {
        const val = String(r[h] || '');
        const tokens = val.split(/[,،;/|\n\r]+/).map((t) => t.trim());
        if (tokens.some((t) => looksLikePhone(t))) hits++;
      }
      if (hits > bestHits) {
        bestHits = hits;
        bestHeader = h;
      }
    }
    map.phone = bestHeader || headers[0];
  }

  return map;
}

export const CustomerFileImportModal: React.FC<CustomerFileImportModalProps> = ({
  isOpen,
  onClose,
  personnelList,
  currentPersonnel,
  currentUser,
  isAdmin,
  activeTenantId,
  onImportCompleted,
}) => {
  const fileInputRef = useRef<HTMLInputElement>(null);

  const [fileName, setFileName] = useState<string>('');
  const [headers, setHeaders] = useState<string[]>([]);
  const [rawRecords, setRawRecords] = useState<Record<string, string>[]>([]);
  const [columnMap, setColumnMap] = useState<ColumnMap>(EMPTY_MAP);
  const [showMapping, setShowMapping] = useState<boolean>(false);

  const [isCheckingLive, setIsCheckingLive] = useState<boolean>(false);
  const [previewData, setPreviewData] = useState<CustomerImportPreviewResponse | null>(null);
  const [previewError, setPreviewError] = useState<string | null>(null);
  const [previewFilter, setPreviewFilter] = useState<PreviewFilter>('all');

  // Options
  const [appendToExisting, setAppendToExisting] = useState<boolean>(true);
  const [durationDays, setDurationDays] = useState<string>('10');
  const [selectedMarketerId, setSelectedMarketerId] = useState<string>('');

  // Commit execution & final report state
  const [isCommitting, setIsCommitting] = useState<boolean>(false);
  const [commitProgress, setCommitProgress] = useState<{ done: number; total: number }>({
    done: 0,
    total: 0,
  });
  const [liveCounters, setLiveCounters] = useState({
    imported: 0,
    appended: 0,
    duplicate: 0,
    failed: 0,
  });
  const [finalResults, setFinalResults] = useState<CustomerImportCommitRowResult[] | null>(null);
  const [resultFilter, setResultFilter] = useState<ResultFilter>('all');
  const [isDragging, setIsDragging] = useState<boolean>(false);

  const canAssignOthers = Boolean(
    isAdmin ||
      currentPersonnel?.role === 'admin' ||
      currentPersonnel?.role === 'sales_manager' ||
      currentUser?.is_super_admin
  );

  const activePersonnelOptions = useMemo(
    () => (Array.isArray(personnelList) ? personnelList.filter((p) => isPersonnelActive(p)) : []),
    [personnelList]
  );

  // Default marketer selection
  useEffect(() => {
    if (!isOpen) return;
    if (!selectedMarketerId) {
      const selfId = currentPersonnel?.id || currentUser?.id || '';
      setSelectedMarketerId(selfId ? String(selfId) : '');
    }
  }, [isOpen, currentPersonnel, currentUser, selectedMarketerId]);

  const resetAll = () => {
    setFileName('');
    setHeaders([]);
    setRawRecords([]);
    setColumnMap(EMPTY_MAP);
    setShowMapping(false);
    setPreviewData(null);
    setPreviewError(null);
    setPreviewFilter('all');
    setIsCommitting(false);
    setCommitProgress({ done: 0, total: 0 });
    setLiveCounters({ imported: 0, appended: 0, duplicate: 0, failed: 0 });
    setFinalResults(null);
    setResultFilter('all');
    if (fileInputRef.current) fileInputRef.current.value = '';
  };

  const buildPayloadRows = (
    records: Record<string, string>[],
    map: ColumnMap
  ): CustomerImportRowInput[] => {
    return records.map((rec, idx) => ({
      row_number: idx + 1,
      phone: map.phone ? rec[map.phone] || '' : '',
      landline: map.landline ? rec[map.landline] || '' : '',
      company_name: map.company_name ? rec[map.company_name] || '' : '',
      manager_name: map.manager_name ? rec[map.manager_name] || '' : '',
      business_type: map.business_type ? rec[map.business_type] || '' : '',
      province: map.province ? rec[map.province] || '' : '',
      city: map.city ? rec[map.city] || '' : '',
      notes: map.notes ? rec[map.notes] || '' : '',
    }));
  };

  const runLivePreview = async (records: Record<string, string>[], map: ColumnMap) => {
    if (!records.length) return;
    setIsCheckingLive(true);
    setPreviewError(null);
    setFinalResults(null);
    try {
      const rows = buildPayloadRows(records, map);
      const res = await previewCustomerFileImport({
        rows,
        tenant_id: activeTenantId && activeTenantId !== 'all' ? activeTenantId : undefined,
      });
      setPreviewData(res);
    } catch (err: any) {
      setPreviewData(null);
      setPreviewError(err?.message || 'خطا در بررسی زنده فایل. لطفاً دوباره تلاش کنید.');
    } finally {
      setIsCheckingLive(false);
    }
  };

  const parseUploadedFile = async (file: File) => {
    setPreviewError(null);
    setFinalResults(null);
    setPreviewData(null);
    setFileName(file.name);

    const ext = file.name.split('.').pop()?.toLowerCase() || '';

    try {
      let matrix: string[][] = [];

      if (ext === 'txt') {
        const text = await file.text();
        const lines = text
          .replace(/^\uFEFF/, '')
          .split(/\r?\n/)
          .map((l) => l.trim())
          .filter(Boolean);
        matrix = lines.map((line) => {
          if (line.includes('\t')) return line.split('\t').map((c) => c.trim());
          if (line.includes(',') || line.includes(';') || line.includes('،')) {
            return line.split(/[,;،]/).map((c) => c.trim());
          }
          return [line];
        });
      } else {
        const buffer = await file.arrayBuffer();
        const workbook = XLSX.read(buffer, { type: 'array', raw: false, codepage: 65001 });
        const firstSheet = workbook.SheetNames[0];
        if (!firstSheet) {
          throw new Error('فایل اکسل انتخاب‌شده هیچ شیت معتبری ندارد.');
        }
        const sheet = workbook.Sheets[firstSheet];
        const rawMatrix = XLSX.utils.sheet_to_json<any[]>(sheet, {
          header: 1,
          defval: '',
          blankrows: false,
        });
        matrix = rawMatrix
          .map((r) => (Array.isArray(r) ? r.map((cell) => String(cell ?? '').trim()) : []))
          .filter((r) => r.some((cell) => cell.length > 0));
      }

      if (matrix.length === 0) {
        setPreviewError('فایل انتخاب‌شده خالی است یا هیچ داده‌ای در آن یافت نشد.');
        return;
      }

      // Detect whether row 0 is a header row or actual data (e.g. a phone number)
      const firstRow = matrix[0];
      const firstRowHasPhone = firstRow.some((cell) => looksLikePhone(cell));

      let detectedHeaders: string[];
      let dataRows: string[][];

      if (firstRowHasPhone) {
        const maxCols = Math.max(...matrix.map((r) => r.length));
        detectedHeaders = Array.from({ length: maxCols }, (_, i) => `ستون ${i + 1}`);
        dataRows = matrix;
      } else {
        const seenNames = new Map<string, number>();
        detectedHeaders = firstRow.map((h, i) => {
          const base = h || `ستون ${i + 1}`;
          const count = seenNames.get(base) || 0;
          seenNames.set(base, count + 1);
          return count > 0 ? `${base} (${count + 1})` : base;
        });
        dataRows = matrix.slice(1);
      }

      if (dataRows.length === 0) {
        setPreviewError('در این فایل فقط ردیف عنوان وجود دارد و هیچ ردیف داده‌ای ثبت نشده است.');
        return;
      }

      if (dataRows.length > 2000) {
        setPreviewError(
          `تعداد ردیف‌های فایل (${toPersianDigits(dataRows.length)}) بیشتر از سقف مجاز ۲٬۰۰۰ ردیف است. لطفاً فایل را به بخش‌های کوچک‌تر تقسیم کنید.`
        );
        return;
      }

      const records: Record<string, string>[] = dataRows.map((row) => {
        const obj: Record<string, string> = {};
        detectedHeaders.forEach((h, i) => {
          obj[h] = String(row[i] ?? '').trim();
        });
        return obj;
      });

      const autoMap = autoDetectColumns(detectedHeaders, records);
      setHeaders(detectedHeaders);
      setRawRecords(records);
      setColumnMap(autoMap);
      setShowMapping(false);

      // Immediately trigger live duplicate check against server!
      await runLivePreview(records, autoMap);
    } catch (err: any) {
      setPreviewError(err?.message || 'خطا در خواندن فایل. لطفاً فایل Excel، CSV یا TXT معتبر بارگذاری کنید.');
    }
  };

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) parseUploadedFile(file);
  };

  const handleDrop = (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setIsDragging(false);
    const file = e.dataTransfer.files?.[0];
    if (file) parseUploadedFile(file);
  };

  const handleColumnMapChange = (key: keyof ColumnMap, value: string) => {
    const updated = { ...columnMap, [key]: value };
    setColumnMap(updated);
    runLivePreview(rawRecords, updated);
  };

  const handleDownloadSampleTemplate = () => {
    const sampleData = [
      {
        'نام شرکت / برند': 'فروشگاه نمونه پارس',
        'نام مدیر / مخاطب': 'علی رضایی',
        'شماره موبایل': '09123456789',
        'تلفن ثابت': '02188776655',
        'صنف': 'فروشگاه لوازم خانگی',
        'استان': 'تهران',
        'شهر': 'تهران',
        'توضیحات': 'لید ورودی از نمایشگاه',
      },
      {
        'نام شرکت / برند': 'شرکت بازرگانی سپهر',
        'نام مدیر / مخاطب': 'مریم کریمی',
        'شماره موبایل': '09198765432, 09351112233',
        'تلفن ثابت': '',
        'صنف': 'بازرگانی',
        'استان': 'گیلان',
        'شهر': 'رشت',
        'توضیحات': 'دارای دو شماره تماس',
      },
    ];
    const ws = XLSX.utils.json_to_sheet(sampleData);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, 'Customers');
    XLSX.writeFile(wb, 'alphadesk_customers_import_template.xlsx');
  };

  const handleStartCommit = async () => {
    if (!rawRecords.length || isCommitting) return;

    const allPayloadRows = buildPayloadRows(rawRecords, columnMap);
    const selectedPersonnel = activePersonnelOptions.find(
      (p) => String(p.id) === String(selectedMarketerId)
    );

    const parsedDuration = Math.max(1, Math.min(365, parseInt(durationDays || '10', 10) || 10));

    setIsCommitting(true);
    setPreviewError(null);
    setCommitProgress({ done: 0, total: allPayloadRows.length });
    setLiveCounters({ imported: 0, appended: 0, duplicate: 0, failed: 0 });

    const aggregatedResults: CustomerImportCommitRowResult[] = [];
    let accImported = 0;
    let accAppended = 0;
    let accDuplicate = 0;
    let accFailed = 0;

    const CHUNK_SIZE = 45;
    try {
      for (let i = 0; i < allPayloadRows.length; i += CHUNK_SIZE) {
        const chunk = allPayloadRows.slice(i, i + CHUNK_SIZE);
        const res = await commitCustomerFileImport({
          rows: chunk,
          tenant_id: activeTenantId && activeTenantId !== 'all' ? activeTenantId : undefined,
          options: {
            append_to_existing: appendToExisting,
            assigned_marketer_id: canAssignOthers
              ? selectedMarketerId || undefined
              : currentPersonnel?.id || currentUser?.id || undefined,
            assigned_marketer_name: canAssignOthers
              ? selectedPersonnel?.name || currentPersonnel?.name || currentUser?.name
              : currentPersonnel?.name || currentUser?.name,
            assignment_duration_days: parsedDuration,
          },
        });

        accImported += res.summary.imported_count;
        accAppended += res.summary.appended_count;
        accDuplicate += res.summary.duplicate_count;
        accFailed += res.summary.failed_count;
        aggregatedResults.push(...res.results);

        setLiveCounters({
          imported: accImported,
          appended: accAppended,
          duplicate: accDuplicate,
          failed: accFailed,
        });
        setCommitProgress({
          done: Math.min(allPayloadRows.length, i + chunk.length),
          total: allPayloadRows.length,
        });
      }

      setFinalResults(aggregatedResults);
      setResultFilter('all');
      if (accImported > 0 || accAppended > 0) {
        window.dispatchEvent(new CustomEvent('crm_customer_saved'));
        onImportCompleted();
      }
    } catch (err: any) {
      setPreviewError(err?.message || 'خطا در ثبت اطلاعات مشتریان. بخشی از ردیف‌ها ممکن است ثبت نشده باشند.');
      if (aggregatedResults.length > 0) {
        setFinalResults(aggregatedResults);
      }
    } finally {
      setIsCommitting(false);
    }
  };

  const handleDownloadReportCsv = () => {
    if (!finalResults || finalResults.length === 0) return;
    const outcomeLabels: Record<string, string> = {
      imported: 'ایمپورت شد (مشتری جدید)',
      appended: 'به مشتری از قبل موجود اضافه شد',
      duplicate: 'تکراری (رد شد)',
      failed: 'ناموفق',
    };
    const escapeCsv = (val: string) => `"${String(val || '').replace(/"/g, '""')}"`;
    const headerLine = ['ردیف', 'نام مشتری/شرکت', 'شماره‌ها', 'نتیجه', 'توضیح / دلیل'].map(escapeCsv).join(',');
    const bodyLines = finalResults.map((r) =>
      [
        String(r.row_number),
        r.company_name || '-',
        (r.phones || []).join(' | '),
        outcomeLabels[r.outcome] || r.outcome,
        r.reason || '',
      ]
        .map(escapeCsv)
        .join(',')
    );
    const csvContent = '\uFEFF' + [headerLine, ...bodyLines].join('\n');
    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `customer_import_report_${Date.now()}.csv`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  };

  const filteredPreviewRows = useMemo(() => {
    if (!previewData?.rows) return [];
    if (previewFilter === 'all') return previewData.rows;
    return previewData.rows.filter((r) => r.status === previewFilter);
  }, [previewData, previewFilter]);

  const filteredFinalResults = useMemo(() => {
    if (!finalResults) return [];
    if (resultFilter === 'all') return finalResults;
    return finalResults.filter((r) => r.outcome === resultFilter);
  }, [finalResults, resultFilter]);

  const failureReasonSummary = useMemo(() => {
    if (!finalResults) return [];
    const map = new Map<string, number>();
    for (const r of finalResults) {
      if (r.outcome === 'failed') {
        const key = r.reason || 'خطای نامشخص';
        map.set(key, (map.get(key) || 0) + 1);
      }
    }
    return Array.from(map.entries()).sort((a, b) => b[1] - a[1]);
  }, [finalResults]);

  const actionableCount = useMemo(() => {
    if (!previewData) return 0;
    return previewData.summary.new_count + (appendToExisting ? previewData.summary.append_count : 0);
  }, [previewData, appendToExisting]);

  if (!isOpen) return null;

  return (
    <div
      className="fixed inset-0 z-[90] flex items-center justify-center p-2.5 sm:p-4 bg-black/75 backdrop-blur-xs"
      onClick={() => {
        if (!isCommitting) onClose();
      }}
    >
      <div
        className="w-full max-w-5xl max-h-[92dvh] bg-white dark:bg-[#161616] border border-slate-200 dark:border-[#2A2A2A] rounded-2xl shadow-2xl flex flex-col overflow-hidden text-slate-900 dark:text-white"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Modal Header */}
        <div className="px-4 sm:px-6 py-4 bg-slate-50 dark:bg-[#111111] border-b border-slate-200 dark:border-[#262626] flex items-center justify-between gap-3 flex-shrink-0">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-10 h-10 rounded-xl bg-emerald-50 dark:bg-[#1DB954]/15 border border-emerald-200 dark:border-[#1DB954]/30 flex items-center justify-center text-emerald-600 dark:text-[#1DB954] flex-shrink-0">
              <FileSpreadsheet className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <h2 className="text-sm sm:text-base font-extrabold truncate">
                ورود گروهی مشتریان و شماره‌ها با فایل
              </h2>
              <p className="text-[11px] text-slate-500 dark:text-[#A7A7A7] truncate">
                بررسی زنده تکراری‌ها همزمان با آپلود • تشخیص مشتریان موجود و گزارش کامل نتیجه
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 flex-shrink-0">
            <button
              type="button"
              onClick={handleDownloadSampleTemplate}
              className="hidden sm:inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-white dark:bg-[#1E1E1E] hover:bg-slate-100 dark:hover:bg-[#262626] border border-slate-200 dark:border-[#333] text-xs font-semibold text-slate-700 dark:text-[#CCC] transition-colors cursor-pointer"
            >
              <Download className="w-3.5 h-3.5 text-emerald-600 dark:text-[#1DB954]" />
              <span>دانلود فایل نمونه</span>
            </button>
            <button
              type="button"
              onClick={() => {
                if (!isCommitting) onClose();
              }}
              disabled={isCommitting}
              className="w-9 h-9 rounded-xl bg-slate-100 hover:bg-slate-200 dark:bg-[#222] dark:hover:bg-[#2D2D2D] flex items-center justify-center text-slate-600 dark:text-[#B3B3B3] disabled:opacity-40 cursor-pointer"
              aria-label="بستن"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        {/* Scrollable Content */}
        <div className="flex-1 overflow-y-auto p-4 sm:p-6 space-y-5">
          {/* STEP 1: FILE UPLOAD DROPZONE (when no file loaded yet) */}
          {!rawRecords.length && (
            <div className="space-y-4">
              <div
                onDragOver={(e) => {
                  e.preventDefault();
                  setIsDragging(true);
                }}
                onDragLeave={() => setIsDragging(false)}
                onDrop={handleDrop}
                onClick={() => fileInputRef.current?.click()}
                className={`border-2 border-dashed rounded-2xl p-8 sm:p-12 text-center transition-all cursor-pointer ${
                  isDragging
                    ? 'border-emerald-500 bg-emerald-50/70 dark:bg-[#1DB954]/10'
                    : 'border-slate-300 dark:border-[#333] hover:border-emerald-500/70 dark:hover:border-[#1DB954]/60 bg-slate-50/70 dark:bg-[#121212]'
                }`}
              >
                <input
                  ref={fileInputRef}
                  type="file"
                  accept=".xlsx,.xls,.csv,.txt"
                  onChange={handleFileChange}
                  className="hidden"
                />
                <div className="w-14 h-14 mx-auto rounded-2xl bg-emerald-50 dark:bg-[#1DB954]/15 border border-emerald-200 dark:border-[#1DB954]/30 flex items-center justify-center text-emerald-600 dark:text-[#1DB954] mb-4">
                  <Upload className="w-7 h-7" />
                </div>
                <p className="text-sm sm:text-base font-extrabold text-slate-900 dark:text-white">
                  فایل Excel، CSV یا لیست متنی شماره‌ها را اینجا بکشید یا کلیک کنید
                </p>
                <p className="text-xs text-slate-500 dark:text-[#A7A7A7] mt-2 max-w-lg mx-auto leading-relaxed">
                  بلافاصله پس از انتخاب فایل، تمام شماره‌ها به صورت زنده با بانک مشتریان سازمان شما بررسی می‌شوند تا شماره‌های تکراری، شماره‌های قابل افزودن به مشتریان قبلی و ردیف‌های نامعتبر مشخص شوند.
                </p>
                <div className="mt-4 flex flex-wrap items-center justify-center gap-2 text-[11px] text-slate-500 dark:text-[#888]">
                  <span className="px-2.5 py-1 rounded-lg bg-white dark:bg-[#1C1C1C] border border-slate-200 dark:border-[#2C2C2C]">
                    فرمت‌ها: XLSX / XLS / CSV / TXT
                  </span>
                  <span className="px-2.5 py-1 rounded-lg bg-white dark:bg-[#1C1C1C] border border-slate-200 dark:border-[#2C2C2C]">
                    حداکثر ۲٬۰۰۰ ردیف در هر بار
                  </span>
                  <span className="px-2.5 py-1 rounded-lg bg-white dark:bg-[#1C1C1C] border border-slate-200 dark:border-[#2C2C2C]">
                    پشتیبانی از فایل تک‌ستونه (فقط شماره)
                  </span>
                </div>
              </div>

              <div className="sm:hidden">
                <button
                  type="button"
                  onClick={handleDownloadSampleTemplate}
                  className="w-full py-2.5 rounded-xl bg-slate-100 dark:bg-[#1E1E1E] border border-slate-200 dark:border-[#333] text-xs font-bold flex items-center justify-center gap-2"
                >
                  <Download className="w-4 h-4 text-emerald-600 dark:text-[#1DB954]" />
                  <span>دانلود فایل نمونه اکسل</span>
                </button>
              </div>
            </div>
          )}

          {/* Error Banner */}
          {previewError && (
            <div className="p-3.5 rounded-xl bg-rose-50 dark:bg-rose-500/10 border border-rose-200 dark:border-rose-500/30 text-rose-700 dark:text-rose-300 text-xs flex items-start gap-2.5">
              <AlertTriangle className="w-4 h-4 flex-shrink-0 mt-0.5" />
              <span className="leading-relaxed">{previewError}</span>
            </div>
          )}

          {/* FILE LOADED BAR */}
          {rawRecords.length > 0 && (
            <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-[#121212] border border-slate-200 dark:border-[#262626] flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2.5 min-w-0">
                <FileSpreadsheet className="w-5 h-5 text-emerald-600 dark:text-[#1DB954] flex-shrink-0" />
                <div className="min-w-0">
                  <div className="text-xs font-bold truncate">{fileName}</div>
                  <div className="text-[11px] text-slate-500 dark:text-[#999] tabular-nums">
                    {toPersianDigits(rawRecords.length)} ردیف خوانده شد · {toPersianDigits(headers.length)} ستون
                  </div>
                </div>
              </div>

              {!isCommitting && !finalResults && (
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setShowMapping((s) => !s)}
                    className={`px-3 py-1.5 rounded-lg text-xs font-semibold border flex items-center gap-1.5 cursor-pointer transition-colors ${
                      showMapping
                        ? 'bg-emerald-50 text-emerald-700 border-emerald-300 dark:bg-[#1DB954]/15 dark:text-[#1DB954] dark:border-[#1DB954]/40'
                        : 'bg-white dark:bg-[#1C1C1C] text-slate-700 dark:text-[#CCC] border-slate-200 dark:border-[#333]'
                    }`}
                  >
                    <SlidersHorizontal className="w-3.5 h-3.5" />
                    <span>تنظیم ستون‌ها</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => runLivePreview(rawRecords, columnMap)}
                    disabled={isCheckingLive}
                    className="px-3 py-1.5 rounded-lg text-xs font-semibold bg-white dark:bg-[#1C1C1C] border border-slate-200 dark:border-[#333] text-slate-700 dark:text-[#CCC] hover:text-emerald-600 dark:hover:text-[#1DB954] flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                  >
                    <RefreshCw className={`w-3.5 h-3.5 ${isCheckingLive ? 'animate-spin' : ''}`} />
                    <span>بررسی مجدد</span>
                  </button>
                  <button
                    type="button"
                    onClick={resetAll}
                    className="px-3 py-1.5 rounded-lg text-xs font-semibold bg-white dark:bg-[#1C1C1C] border border-slate-200 dark:border-[#333] text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-500/10 cursor-pointer"
                  >
                    تغییر فایل
                  </button>
                </div>
              )}
            </div>
          )}

          {/* OPTIONAL COLUMN MAPPING PANEL */}
          {rawRecords.length > 0 && showMapping && !finalResults && !isCommitting && (
            <div className="p-4 rounded-xl bg-slate-50 dark:bg-[#121212] border border-slate-200 dark:border-[#262626] space-y-3">
              <div className="text-xs font-bold text-slate-700 dark:text-slate-200">
                نگاشت ستون‌های فایل (با هر تغییر، بررسی تکراری‌ها بلافاصله بروزرسانی می‌شود)
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 text-xs">
                {(
                  [
                    ['phone', 'شماره موبایل / تماس *'],
                    ['landline', 'تلفن ثابت'],
                    ['company_name', 'نام شرکت / برند'],
                    ['manager_name', 'نام مدیر / مخاطب'],
                    ['business_type', 'صنف / حوزه فعالیت'],
                    ['province', 'استان'],
                    ['city', 'شهر'],
                    ['notes', 'توضیحات'],
                  ] as Array<[keyof ColumnMap, string]>
                ).map(([fieldKey, label]) => (
                  <label key={fieldKey} className="space-y-1">
                    <span className="text-[11px] text-slate-500 dark:text-[#A7A7A7] block">{label}</span>
                    <select
                      value={columnMap[fieldKey]}
                      onChange={(e) => handleColumnMapChange(fieldKey, e.target.value)}
                      className="w-full h-9 px-2.5 rounded-lg bg-white dark:bg-[#1C1C1C] border border-slate-200 dark:border-[#333] text-xs focus:outline-none focus:border-emerald-500 dark:focus:border-[#1DB954]"
                    >
                      <option value="">— انتخاب نشده —</option>
                      {headers.map((h) => (
                        <option key={h} value={h}>
                          {h}
                        </option>
                      ))}
                    </select>
                  </label>
                ))}
              </div>
            </div>
          )}

          {/* LIVE CHECKING INDICATOR */}
          {isCheckingLive && (
            <div className="p-8 rounded-2xl bg-slate-50 dark:bg-[#121212] border border-slate-200 dark:border-[#262626] flex flex-col items-center justify-center gap-3 text-center">
              <Loader2 className="w-8 h-8 text-emerald-600 dark:text-[#1DB954] animate-spin" />
              <div className="text-sm font-bold">در حال بررسی زنده شماره‌ها با بانک مشتریان سازمان...</div>
              <p className="text-xs text-slate-500 dark:text-[#999]">
                تشخیص شماره‌های تکراری، شماره‌های قابل افزودن به مشتریان قبلی و اعتبارسنجی فرمت‌ها
              </p>
            </div>
          )}

          {/* LIVE PREVIEW SUMMARY + OPTIONS + TABLE (before commit) */}
          {!isCheckingLive && previewData && !finalResults && !isCommitting && (
            <div className="space-y-4">
              {/* 4 Live Preview KPI Cards */}
              <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
                <button
                  type="button"
                  onClick={() => setPreviewFilter(previewFilter === 'new' ? 'all' : 'new')}
                  className={`p-3.5 rounded-xl border text-right transition-all cursor-pointer ${
                    previewFilter === 'new'
                      ? 'bg-emerald-50 dark:bg-[#1DB954]/15 border-emerald-500 dark:border-[#1DB954]'
                      : 'bg-white dark:bg-[#121212] border-slate-200 dark:border-[#262626] hover:border-emerald-500/50'
                  }`}
                >
                  <div className="flex items-center justify-between text-[11px] text-slate-500 dark:text-[#A7A7A7]">
                    <span>آماده ثبت جدید</span>
                    <UserPlus className="w-4 h-4 text-emerald-600 dark:text-[#1DB954]" />
                  </div>
                  <div className="text-2xl font-black font-mono tabular-nums text-emerald-600 dark:text-[#1DB954] mt-1.5">
                    {toPersianDigits(previewData.summary.new_count)}
                  </div>
                </button>

                <button
                  type="button"
                  onClick={() =>
                    setPreviewFilter(previewFilter === 'append_existing' ? 'all' : 'append_existing')
                  }
                  className={`p-3.5 rounded-xl border text-right transition-all cursor-pointer ${
                    previewFilter === 'append_existing'
                      ? 'bg-blue-50 dark:bg-blue-500/15 border-blue-500'
                      : 'bg-white dark:bg-[#121212] border-slate-200 dark:border-[#262626] hover:border-blue-500/50'
                  }`}
                >
                  <div className="flex items-center justify-between text-[11px] text-slate-500 dark:text-[#A7A7A7]">
                    <span>افزودن به مشتری موجود</span>
                    <Users className="w-4 h-4 text-blue-600 dark:text-blue-400" />
                  </div>
                  <div className="text-2xl font-black font-mono tabular-nums text-blue-600 dark:text-blue-400 mt-1.5">
                    {toPersianDigits(previewData.summary.append_count)}
                  </div>
                </button>

                <button
                  type="button"
                  onClick={() => setPreviewFilter(previewFilter === 'duplicate' ? 'all' : 'duplicate')}
                  className={`p-3.5 rounded-xl border text-right transition-all cursor-pointer ${
                    previewFilter === 'duplicate'
                      ? 'bg-amber-50 dark:bg-amber-500/15 border-amber-500'
                      : 'bg-white dark:bg-[#121212] border-slate-200 dark:border-[#262626] hover:border-amber-500/50'
                  }`}
                >
                  <div className="flex items-center justify-between text-[11px] text-slate-500 dark:text-[#A7A7A7]">
                    <span>تکراری (ثبت نمی‌شود)</span>
                    <Copy className="w-4 h-4 text-amber-600 dark:text-amber-400" />
                  </div>
                  <div className="text-2xl font-black font-mono tabular-nums text-amber-600 dark:text-amber-400 mt-1.5">
                    {toPersianDigits(previewData.summary.duplicate_count)}
                  </div>
                </button>

                <button
                  type="button"
                  onClick={() => setPreviewFilter(previewFilter === 'invalid' ? 'all' : 'invalid')}
                  className={`p-3.5 rounded-xl border text-right transition-all cursor-pointer ${
                    previewFilter === 'invalid'
                      ? 'bg-rose-50 dark:bg-rose-500/15 border-rose-500'
                      : 'bg-white dark:bg-[#121212] border-slate-200 dark:border-[#262626] hover:border-rose-500/50'
                  }`}
                >
                  <div className="flex items-center justify-between text-[11px] text-slate-500 dark:text-[#A7A7A7]">
                    <span>نامعتبر / خطادار</span>
                    <FileWarning className="w-4 h-4 text-rose-600 dark:text-rose-400" />
                  </div>
                  <div className="text-2xl font-black font-mono tabular-nums text-rose-600 dark:text-rose-400 mt-1.5">
                    {toPersianDigits(previewData.summary.invalid_count)}
                  </div>
                </button>
              </div>

              {/* Import Settings Strip */}
              <div className="p-4 rounded-xl bg-slate-50 dark:bg-[#121212] border border-slate-200 dark:border-[#262626] grid grid-cols-1 md:grid-cols-3 gap-4 items-end">
                <label className="flex items-center gap-2.5 cursor-pointer select-none md:col-span-1 py-1.5">
                  <input
                    type="checkbox"
                    checked={appendToExisting}
                    onChange={(e) => setAppendToExisting(e.target.checked)}
                    className="w-4 h-4 rounded accent-emerald-600 dark:accent-[#1DB954] cursor-pointer"
                  />
                  <div>
                    <div className="text-xs font-bold">افزودن به مشتریان از قبل موجود</div>
                    <div className="text-[10px] text-slate-500 dark:text-[#888]">
                      شماره‌های جدید را به پرونده مشتری موجود اضافه کند
                    </div>
                  </div>
                </label>

                <label className="space-y-1">
                  <span className="text-[11px] text-slate-500 dark:text-[#A7A7A7] block">
                    بازاریاب مسئول مشتریان جدید
                  </span>
                  <select
                    value={selectedMarketerId}
                    onChange={(e) => setSelectedMarketerId(e.target.value)}
                    disabled={!canAssignOthers}
                    className="w-full h-9 px-2.5 rounded-lg bg-white dark:bg-[#1C1C1C] border border-slate-200 dark:border-[#333] text-xs disabled:opacity-60 focus:outline-none focus:border-emerald-500 dark:focus:border-[#1DB954]"
                  >
                    {canAssignOthers ? (
                      <>
                        {activePersonnelOptions.map((p) => (
                          <option key={p.id} value={String(p.id)}>
                            {p.name}
                          </option>
                        ))}
                      </>
                    ) : (
                      <option value={String(currentPersonnel?.id || currentUser?.id || '')}>
                        {currentPersonnel?.name || currentUser?.name || 'خودم'}
                      </option>
                    )}
                  </select>
                </label>

                <label className="space-y-1">
                  <span className="text-[11px] text-slate-500 dark:text-[#A7A7A7] block">
                    مهلت پیگیری (روز)
                  </span>
                  <input
                    type="text"
                    inputMode="numeric"
                    value={durationDays}
                    onFocus={handleNumericFocus}
                    onChange={(e) => setDurationDays(sanitizeDigits(e.target.value).slice(0, 3))}
                    placeholder="10"
                    className="w-full h-9 px-3 rounded-lg bg-white dark:bg-[#1C1C1C] border border-slate-200 dark:border-[#333] text-xs font-mono tabular-nums focus:outline-none focus:border-emerald-500 dark:focus:border-[#1DB954]"
                  />
                </label>
              </div>

              {/* Filter Bar */}
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-1.5 text-xs">
                  {(
                    [
                      ['all', `همه (${toPersianDigits(previewData.summary.total)})`],
                      ['new', `جدید (${toPersianDigits(previewData.summary.new_count)})`],
                      ['append_existing', `افزودن به موجود (${toPersianDigits(previewData.summary.append_count)})`],
                      ['duplicate', `تکراری (${toPersianDigits(previewData.summary.duplicate_count)})`],
                      ['invalid', `نامعتبر (${toPersianDigits(previewData.summary.invalid_count)})`],
                    ] as Array<[PreviewFilter, string]>
                  ).map(([key, label]) => (
                    <button
                      key={key}
                      type="button"
                      onClick={() => setPreviewFilter(key)}
                      className={`px-2.5 py-1 rounded-lg font-semibold transition-colors cursor-pointer ${
                        previewFilter === key
                          ? 'bg-emerald-600 dark:bg-[#1DB954] text-white dark:text-black'
                          : 'bg-slate-100 dark:bg-[#1E1E1E] text-slate-600 dark:text-[#B3B3B3] hover:bg-slate-200 dark:hover:bg-[#282828]'
                      }`}
                    >
                      {label}
                    </button>
                  ))}
                </div>
                <span className="text-[11px] text-slate-500 dark:text-[#888] tabular-nums">
                  نمایش {toPersianDigits(Math.min(filteredPreviewRows.length, 300))} از{' '}
                  {toPersianDigits(filteredPreviewRows.length)} ردیف
                </span>
              </div>

              {/* Preview Table */}
              <div className="rounded-xl border border-slate-200 dark:border-[#262626] overflow-hidden">
                <div className="max-h-72 overflow-auto">
                  <table className="w-full text-right text-xs">
                    <thead className="bg-slate-100 dark:bg-[#111111] text-slate-600 dark:text-[#A7A7A7] sticky top-0 z-10">
                      <tr>
                        <th className="py-2.5 px-3 font-bold w-14">ردیف</th>
                        <th className="py-2.5 px-3 font-bold">مشتری / نام</th>
                        <th className="py-2.5 px-3 font-bold">شماره‌ها</th>
                        <th className="py-2.5 px-3 font-bold w-32">وضعیت زنده</th>
                        <th className="py-2.5 px-3 font-bold">جزئیات بررسی</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-200/70 dark:divide-[#242424]">
                      {filteredPreviewRows.slice(0, 300).map((row) => (
                        <tr
                          key={row.row_number}
                          className="hover:bg-slate-50 dark:hover:bg-[#1B1B1B] transition-colors"
                        >
                          <td className="py-2.5 px-3 font-mono tabular-nums text-slate-500">
                            {toPersianDigits(row.row_number)}
                          </td>
                          <td className="py-2.5 px-3 font-semibold max-w-[180px] truncate">
                            {row.company_name || row.manager_name || '—'}
                          </td>
                          <td className="py-2.5 px-3 font-mono tabular-nums text-[11px]" dir="ltr">
                            {row.phones.length > 0 ? row.phones.join(' , ') : '—'}
                          </td>
                          <td className="py-2.5 px-3">
                            {row.status === 'new' && (
                              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-emerald-50 dark:bg-[#1DB954]/15 text-emerald-700 dark:text-[#1DB954] font-bold text-[11px]">
                                جدید
                              </span>
                            )}
                            {row.status === 'append_existing' && (
                              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-blue-50 dark:bg-blue-500/15 text-blue-700 dark:text-blue-400 font-bold text-[11px]">
                                افزودن به موجود
                              </span>
                            )}
                            {row.status === 'duplicate' && (
                              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-amber-50 dark:bg-amber-500/15 text-amber-700 dark:text-amber-400 font-bold text-[11px]">
                                تکراری
                              </span>
                            )}
                            {row.status === 'invalid' && (
                              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-rose-50 dark:bg-rose-500/15 text-rose-700 dark:text-rose-400 font-bold text-[11px]">
                                نامعتبر
                              </span>
                            )}
                          </td>
                          <td className="py-2.5 px-3 text-[11px] text-slate-600 dark:text-[#B3B3B3]">
                            {row.reason}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>
          )}

          {/* LIVE COMMITTING PROGRESS */}
          {isCommitting && (
            <div className="p-6 rounded-2xl bg-slate-50 dark:bg-[#121212] border border-slate-200 dark:border-[#262626] space-y-5">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2.5 font-bold text-sm">
                  <Loader2 className="w-5 h-5 text-emerald-600 dark:text-[#1DB954] animate-spin" />
                  <span>در حال ثبت مشتریان در سیستم...</span>
                </div>
                <span className="text-xs font-mono font-bold tabular-nums text-emerald-600 dark:text-[#1DB954]">
                  {toPersianDigits(commitProgress.done)} / {toPersianDigits(commitProgress.total)}
                </span>
              </div>

              <div className="h-3 rounded-full bg-slate-200 dark:bg-[#222] overflow-hidden">
                <div
                  className="h-full bg-emerald-600 dark:bg-[#1DB954] transition-all duration-300"
                  style={{
                    width: `${
                      commitProgress.total > 0
                        ? Math.round((commitProgress.done / commitProgress.total) * 100)
                        : 0
                    }%`,
                  }}
                />
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-center">
                <div className="p-3 rounded-xl bg-white dark:bg-[#181818] border border-slate-200 dark:border-[#282828]">
                  <div className="text-[11px] text-slate-500">ایمپورت جدید</div>
                  <div className="text-xl font-black font-mono tabular-nums text-emerald-600 dark:text-[#1DB954] mt-1">
                    {toPersianDigits(liveCounters.imported)}
                  </div>
                </div>
                <div className="p-3 rounded-xl bg-white dark:bg-[#181818] border border-slate-200 dark:border-[#282828]">
                  <div className="text-[11px] text-slate-500">افزوده‌شده به موجود</div>
                  <div className="text-xl font-black font-mono tabular-nums text-blue-600 dark:text-blue-400 mt-1">
                    {toPersianDigits(liveCounters.appended)}
                  </div>
                </div>
                <div className="p-3 rounded-xl bg-white dark:bg-[#181818] border border-slate-200 dark:border-[#282828]">
                  <div className="text-[11px] text-slate-500">تکراری</div>
                  <div className="text-xl font-black font-mono tabular-nums text-amber-600 dark:text-amber-400 mt-1">
                    {toPersianDigits(liveCounters.duplicate)}
                  </div>
                </div>
                <div className="p-3 rounded-xl bg-white dark:bg-[#181818] border border-slate-200 dark:border-[#282828]">
                  <div className="text-[11px] text-slate-500">ناموفق</div>
                  <div className="text-xl font-black font-mono tabular-nums text-rose-600 dark:text-rose-400 mt-1">
                    {toPersianDigits(liveCounters.failed)}
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* FINAL DETAILED REPORT */}
          {!isCommitting && finalResults && (
            <div className="space-y-4">
              <div className="p-4 rounded-2xl bg-emerald-50/80 dark:bg-[#1DB954]/10 border border-emerald-200 dark:border-[#1DB954]/30 flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-3">
                  <CheckCircle2 className="w-6 h-6 text-emerald-600 dark:text-[#1DB954] flex-shrink-0" />
                  <div>
                    <div className="text-sm font-extrabold text-emerald-800 dark:text-[#1DB954]">
                      عملیات ورود اطلاعات با موفقیت پایان یافت
                    </div>
                    <div className="text-xs text-slate-600 dark:text-[#B3B3B3] mt-0.5 tabular-nums">
                      از مجموع {toPersianDigits(finalResults.length)} ردیف: {toPersianDigits(liveCounters.imported)} مشتری جدید ایمپورت شد،{' '}
                      {toPersianDigits(liveCounters.appended)} مورد به مشتریان از قبل موجود اضافه شد،{' '}
                      {toPersianDigits(liveCounters.duplicate)} مورد تکراری بود و{' '}
                      {toPersianDigits(liveCounters.failed)} مورد ثبت نشد.
                    </div>
                  </div>
                </div>

                <button
                  type="button"
                  onClick={handleDownloadReportCsv}
                  className="px-3.5 py-2 rounded-xl bg-white dark:bg-[#181818] hover:bg-slate-50 dark:hover:bg-[#222] border border-emerald-300 dark:border-[#1DB954]/40 text-xs font-bold text-emerald-700 dark:text-[#1DB954] flex items-center gap-1.5 cursor-pointer"
                >
                  <Download className="w-3.5 h-3.5" />
                  <span>دانلود گزارش کامل (CSV)</span>
                </button>
              </div>

              {/* 4 Final Result Summary Cards */}
              <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
                <button
                  type="button"
                  onClick={() => setResultFilter(resultFilter === 'imported' ? 'all' : 'imported')}
                  className={`p-3.5 rounded-xl border text-right cursor-pointer transition-all ${
                    resultFilter === 'imported'
                      ? 'bg-emerald-50 dark:bg-[#1DB954]/15 border-emerald-500'
                      : 'bg-white dark:bg-[#121212] border-slate-200 dark:border-[#262626]'
                  }`}
                >
                  <div className="text-[11px] text-slate-500 dark:text-[#A7A7A7]">ایمپورت شد (مشتری جدید)</div>
                  <div className="text-2xl font-black font-mono tabular-nums text-emerald-600 dark:text-[#1DB954] mt-1">
                    {toPersianDigits(liveCounters.imported)}
                  </div>
                </button>

                <button
                  type="button"
                  onClick={() => setResultFilter(resultFilter === 'appended' ? 'all' : 'appended')}
                  className={`p-3.5 rounded-xl border text-right cursor-pointer transition-all ${
                    resultFilter === 'appended'
                      ? 'bg-blue-50 dark:bg-blue-500/15 border-blue-500'
                      : 'bg-white dark:bg-[#121212] border-slate-200 dark:border-[#262626]'
                  }`}
                >
                  <div className="text-[11px] text-slate-500 dark:text-[#A7A7A7]">به مشتری قبلی اضافه شد</div>
                  <div className="text-2xl font-black font-mono tabular-nums text-blue-600 dark:text-blue-400 mt-1">
                    {toPersianDigits(liveCounters.appended)}
                  </div>
                </button>

                <button
                  type="button"
                  onClick={() => setResultFilter(resultFilter === 'duplicate' ? 'all' : 'duplicate')}
                  className={`p-3.5 rounded-xl border text-right cursor-pointer transition-all ${
                    resultFilter === 'duplicate'
                      ? 'bg-amber-50 dark:bg-amber-500/15 border-amber-500'
                      : 'bg-white dark:bg-[#121212] border-slate-200 dark:border-[#262626]'
                  }`}
                >
                  <div className="text-[11px] text-slate-500 dark:text-[#A7A7A7]">تکراری بود</div>
                  <div className="text-2xl font-black font-mono tabular-nums text-amber-600 dark:text-amber-400 mt-1">
                    {toPersianDigits(liveCounters.duplicate)}
                  </div>
                </button>

                <button
                  type="button"
                  onClick={() => setResultFilter(resultFilter === 'failed' ? 'all' : 'failed')}
                  className={`p-3.5 rounded-xl border text-right cursor-pointer transition-all ${
                    resultFilter === 'failed'
                      ? 'bg-rose-50 dark:bg-rose-500/15 border-rose-500'
                      : 'bg-white dark:bg-[#121212] border-slate-200 dark:border-[#262626]'
                  }`}
                >
                  <div className="text-[11px] text-slate-500 dark:text-[#A7A7A7]">ثبت نشد (ناموفق)</div>
                  <div className="text-2xl font-black font-mono tabular-nums text-rose-600 dark:text-rose-400 mt-1">
                    {toPersianDigits(liveCounters.failed)}
                  </div>
                </button>
              </div>

              {/* Failure Reasons Breakdown Box */}
              {failureReasonSummary.length > 0 && (
                <div className="p-3.5 rounded-xl bg-rose-50/80 dark:bg-rose-500/10 border border-rose-200 dark:border-rose-500/30 space-y-2">
                  <div className="text-xs font-bold text-rose-700 dark:text-rose-300 flex items-center gap-1.5">
                    <AlertTriangle className="w-4 h-4" />
                    <span>تفکیک دلایل عدم ثبت ({toPersianDigits(liveCounters.failed)} مورد):</span>
                  </div>
                  <ul className="space-y-1 text-[11px] text-rose-700 dark:text-rose-200">
                    {failureReasonSummary.map(([reason, count], i) => (
                      <li key={i} className="flex items-center justify-between gap-2">
                        <span>• {reason}</span>
                        <span className="font-mono font-bold tabular-nums">{toPersianDigits(count)} مورد</span>
                      </li>
                    ))}
                  </ul>
                </div>
              )}

              {/* Final Report Table */}
              <div className="rounded-xl border border-slate-200 dark:border-[#262626] overflow-hidden">
                <div className="max-h-72 overflow-auto">
                  <table className="w-full text-right text-xs">
                    <thead className="bg-slate-100 dark:bg-[#111111] text-slate-600 dark:text-[#A7A7A7] sticky top-0 z-10">
                      <tr>
                        <th className="py-2.5 px-3 font-bold w-14">ردیف</th>
                        <th className="py-2.5 px-3 font-bold">نام مشتری</th>
                        <th className="py-2.5 px-3 font-bold">شماره‌ها</th>
                        <th className="py-2.5 px-3 font-bold w-36">نتیجه</th>
                        <th className="py-2.5 px-3 font-bold">دلیل / توضیح</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-200/70 dark:divide-[#242424]">
                      {filteredFinalResults.slice(0, 400).map((row) => (
                        <tr key={`${row.row_number}-${row.outcome}`} className="hover:bg-slate-50 dark:hover:bg-[#1B1B1B]">
                          <td className="py-2.5 px-3 font-mono tabular-nums text-slate-500">
                            {toPersianDigits(row.row_number)}
                          </td>
                          <td className="py-2.5 px-3 font-semibold max-w-[180px] truncate">
                            {row.company_name || '—'}
                          </td>
                          <td className="py-2.5 px-3 font-mono tabular-nums text-[11px]" dir="ltr">
                            {row.phones.length > 0 ? row.phones.join(' , ') : '—'}
                          </td>
                          <td className="py-2.5 px-3">
                            {row.outcome === 'imported' && (
                              <span className="px-2 py-0.5 rounded-md bg-emerald-50 dark:bg-[#1DB954]/15 text-emerald-700 dark:text-[#1DB954] font-bold text-[11px]">
                                ایمپورت شد
                              </span>
                            )}
                            {row.outcome === 'appended' && (
                              <span className="px-2 py-0.5 rounded-md bg-blue-50 dark:bg-blue-500/15 text-blue-700 dark:text-blue-400 font-bold text-[11px]">
                                به موجود اضافه شد
                              </span>
                            )}
                            {row.outcome === 'duplicate' && (
                              <span className="px-2 py-0.5 rounded-md bg-amber-50 dark:bg-amber-500/15 text-amber-700 dark:text-amber-400 font-bold text-[11px]">
                                تکراری
                              </span>
                            )}
                            {row.outcome === 'failed' && (
                              <span className="px-2 py-0.5 rounded-md bg-rose-50 dark:bg-rose-500/15 text-rose-700 dark:text-rose-400 font-bold text-[11px]">
                                ثبت نشد
                              </span>
                            )}
                          </td>
                          <td className="py-2.5 px-3 text-[11px] text-slate-600 dark:text-[#B3B3B3]">
                            {row.reason}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>
          )}
        </div>

        {/* Footer Actions */}
        <div className="px-4 sm:px-6 py-3.5 bg-slate-50 dark:bg-[#111111] border-t border-slate-200 dark:border-[#262626] flex items-center justify-between gap-3 flex-shrink-0">
          {!finalResults ? (
            <>
              <div className="text-[11px] text-slate-500 dark:text-[#999] tabular-nums">
                {previewData
                  ? `${toPersianDigits(actionableCount)} ردیف قابل ثبت/افزودن از مجموع ${toPersianDigits(
                      previewData.summary.total
                    )} ردیف`
                  : 'فایل را انتخاب کنید تا بررسی زنده انجام شود'}
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={onClose}
                  disabled={isCommitting}
                  className="px-4 py-2 rounded-xl bg-white dark:bg-[#1E1E1E] border border-slate-200 dark:border-[#333] text-xs font-bold text-slate-700 dark:text-[#CCC] hover:bg-slate-100 dark:hover:bg-[#282828] cursor-pointer disabled:opacity-50"
                >
                  انصراف
                </button>
                <button
                  type="button"
                  onClick={handleStartCommit}
                  disabled={!previewData || isCheckingLive || isCommitting || actionableCount === 0}
                  className="px-5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 dark:bg-[#1DB954] dark:hover:bg-[#1ED760] text-white dark:text-black text-xs font-extrabold flex items-center gap-2 shadow-sm disabled:opacity-45 disabled:cursor-not-allowed cursor-pointer transition-colors"
                >
                  <Sparkles className="w-4 h-4" />
                  <span>شروع ایمپورت ({toPersianDigits(actionableCount)} مورد)</span>
                </button>
              </div>
            </>
          ) : (
            <>
              <button
                type="button"
                onClick={resetAll}
                className="px-4 py-2 rounded-xl bg-white dark:bg-[#1E1E1E] border border-slate-200 dark:border-[#333] text-xs font-bold text-slate-700 dark:text-[#CCC] hover:bg-slate-100 dark:hover:bg-[#282828] cursor-pointer"
              >
                آپلود فایل جدید
              </button>
              <button
                type="button"
                onClick={onClose}
                className="px-5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 dark:bg-[#1DB954] dark:hover:bg-[#1ED760] text-white dark:text-black text-xs font-extrabold cursor-pointer"
              >
                بستن و مشاهده لیست مشتریان
              </button>
            </>
          )}
        </div>
      </div>
    </div>
  );
};
