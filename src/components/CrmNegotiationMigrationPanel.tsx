import React, { useState, useMemo, useRef, useEffect } from 'react';
import {
  Database,
  UploadCloud,
  Users,
  CheckCircle2,
  AlertTriangle,
  ArrowRight,
  ArrowLeft,
  Building2,
  Play,
  RotateCcw,
  ShieldCheck,
  Terminal,
  Sparkles,
  FileSpreadsheet,
  Search,
  FlaskConical,
  Info,
  CheckSquare,
  Square,
  FileText,
  Phone,
  X,
} from 'lucide-react';
import { Tenant, Personnel } from '../types';
import {
  importCrmNegotiationsMigration,
  rollbackCrmNegotiationsMigration,
} from '../api';
import { toPersianDigits, formatStatusLabel, normalizeLegacyStatus } from '../utils';

interface CrmNegotiationMigrationPanelProps {
  tenants: Tenant[];
  activeTenantId: string;
  personnelList: Personnel[];
  onRefreshData: () => Promise<void>;
  showToast: (message: string, type?: 'success' | 'error' | 'info') => void;
}

interface ParsedRow {
  [key: string]: string;
}

interface BatchTrackState {
  batchId: string;
  tenantId: string;
  pilotMode: boolean;
  createdCustomerIds: string[];
  createdContactIds: string[];
  createdReportIds: string[];
  importedCustomersCount: number;
  mergedExistingCustomersCount: number;
  createdOrphanCustomersCount: number;
  skippedCustomersCount: number;
  importedContactsCount: number;
  importedReportsCount: number;
  skippedReportsCount: number;
  unmatchedUids: string[];
  errors: string[];
}

const SAMPLE_CUSTOMERS_TSV = `CallID\tuid\tInsertRecDate\tmobiles\tphonelines\tinstaID\ttelegID\ttlgMobile\tsystem\temails\twebsite\tmarketingWebsite\tCompanyName\tmarketName\tjob\tprovince\tcity\tmanagerName\tmanagerPhone\tCustomerID\texpire\tlockOwner\tlockGlobal\ttempLock\tClosedContact\tReferrals\tReferralsFrom\tlastStat\tblackList\tncode\trefrence\tjobChange\tcreated\tupdated
17625800352092\t2092\t14040817\t\t01333776655\t\t\t\tVlifeGaller\t\t\t\tمدرسه\t\tانتخاب کنید...\t\t\t\t\t1\t14050917\t0\t0\t17625801216092\tNULL\tNULL\tNULL\tنمیخواد\tno\tNULL\tNULL\tNULL\t2025-11-08 09:03:55\t2025-11-08 09:03:55
17625802312087\t2087\t14040817\t09141518845\t\t\t\t\tVlifeGaller\t\t\t\t09141518845\t\tانتخاب کنید...\t\t\t\t\t2\t14050917\t0\t1\t0\tNULL\t0\tNULL\tقرارداد\tno\tNULL\tNULL\tNULL\t2025-11-08 09:32:07\t2025-11-08 09:32:07
17625804242089\t2089\t14040817\t09385895596\t\t\t\t\tVlifeGaller\t\t\t\tگیل وین\t\tسایر\t25\t15\tزینب عابدی\t\t3\t14050917\t0\t1\t0\tNULL\t0\tNULL\tپیگیری قبل از انقضا\tno\tNULL\tNULL\tNULL\t2026-05-26 08:51:42\t2026-05-26 08:51:42
17625808642089\t2089\t14040817\t09118436450\t\t\t\t\tVlifeGaller\t\t\t\tقایق رانی آرین\t\tسایر\t25\t15\tحمید وکیلی\t\t4\t14050917\t0\t1\t0\tNULL\tNULL\tNULL\tپیگیری قرارداد\tno\tNULL\tNULL\tNULL\t2025-11-08 09:17:44\t2025-11-08 09:17:44
17625811142089\t2089\t14040817\t09199289755\t\t\t\t\tVlifeGaller\t\t\t\tمد روز\t\tسایر\t8\t6\tمهسا آل رحیم\t\t5\t14050917\t0\t1\t0\tNULL\tNULL\tNULL\tپاسخ نمیدهد\tno\tNULL\tNULL\tNULL\t2025-11-08 09:21:54\t2025-11-08 09:21:54`;

const SAMPLE_REPORTS_TSV = `ID\tCallID\treport\tdateTime\tnegotiator\tcallNum\tnextFollow\tstatus\trating\tuid\tcustomerID\tcustomer\tinsertDate\tupdateDate\tvarcharDate
1\t17625800352092\tدرخواست رل و سرکشی ماهانه داشت و توضیح داده شد که این موارد مربوط به دستگاه های امانی هستند\t14040817-0903\t\t\t\tنمیخواد\t1\t2092\t1\tNULL\t2025-11-08 09:03:55\t2025-11-08 09:03:55\tNULL
2\t17625802312087\tبرای انجام ثبت کشلس تماس گرفته شد اما پاسخ نداد\t14040817-0907\t\t\t1404/08/17  10:35\tپاسخ نمیدهد\t0\t2087\t2\tNULL\t2025-11-08 09:07:11\t2025-11-08 09:07:11\tNULL
3\t17625804242089\tمشتری جواب نداد\t14040817-0910\t\t\t1404/08/18  09:09\tپاسخ نمیدهد\t0\t2089\t3\tNULL\t2025-11-08 09:10:24\t2025-11-08 09:10:24\tNULL
4\t17625808642089\tآدرس داده شد
گفتن حضوری میان شرکت\t14040817-0917\t\t\t1404/08/24  09:00\tپیگیری قرارداد\t18\t2089\t4\tNULL\t2025-11-08 09:17:44\t2025-11-08 09:17:44\tNULL
5\t17625811142089\tپاسخ داده نشد\t14040817-0921\t\t\t1404/08/18  09:09\tپاسخ نمیدهد\t0\t2089\t5\tNULL\t2025-11-08 09:21:54\t2025-11-08 09:21:54\tNULL`;

function cleanCell(val: any): string {
  if (val === null || val === undefined) return '';
  const s = String(val).trim();
  if (!s || s.toUpperCase() === 'NULL' || s === 'انتخاب کنید...' || s === 'انتخاب کنید') return '';
  return s;
}

function cleanMultilineCell(val: any): string {
  if (val === null || val === undefined) return '';
  const s = String(val).replace(/\r\n/g, '\n').replace(/\r/g, '\n').trim();
  if (!s || s.toUpperCase() === 'NULL') return '';
  return s;
}

function normalizeRatingPreview(rawVal: any): number {
  const s = cleanCell(rawVal);
  if (!s) return 5;
  const num = parseFloat(s);
  if (isNaN(num)) return 5;
  if (num <= 0) return 0;
  if (num > 10) return Math.min(10, Math.max(1, Math.round(num / 2)));
  return Math.min(10, Math.max(0, Math.round(num)));
}

/**
 * تجزیه‌گر پیشرفته TSV/CSV/JSON با پشتیبانی کامل از:
 * 1) سلول‌های چندخطی داخل گیومه ("خط ۱\nخط ۲")
 * 2) خطوط شکسته‌شده بدون گیومه در ستون report (مثل خروجی مستقیم دیتابیس قدیمی)
 */
function parseLegacyTable(raw: string): ParsedRow[] {
  const text = raw.replace(/^\uFEFF/, '').trim();
  if (!text) return [];

  if (text.startsWith('[') && text.endsWith(']')) {
    try {
      const parsed = JSON.parse(text);
      if (Array.isArray(parsed)) return parsed;
    } catch {
      // fallback to delimited parser
    }
  }

  const firstNewline = text.indexOf('\n');
  const firstLine = firstNewline !== -1 ? text.slice(0, firstNewline) : text;
  const tabCount = (firstLine.match(/\t/g) || []).length;
  const commaCount = (firstLine.match(/,/g) || []).length;
  const delimiter = tabCount >= commaCount ? '\t' : ',';

  // مرحله ۱: ماشین حالت استاندارد (پشتیبانی از سلول‌های چندخطی گیومه‌دار)
  const rawRows: string[][] = [];
  let currentRow: string[] = [];
  let currentField = '';
  let insideQuotes = false;

  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    const next = i + 1 < text.length ? text[i + 1] : '';

    if (ch === '"') {
      if (insideQuotes && next === '"') {
        currentField += '"';
        i++;
      } else {
        insideQuotes = !insideQuotes;
      }
    } else if (ch === delimiter && !insideQuotes) {
      currentRow.push(currentField);
      currentField = '';
    } else if ((ch === '\n' || ch === '\r') && !insideQuotes) {
      if (ch === '\r' && next === '\n') i++;
      currentRow.push(currentField);
      if (currentRow.some((c) => c.trim() !== '')) {
        rawRows.push(currentRow);
      }
      currentRow = [];
      currentField = '';
    } else {
      currentField += ch;
    }
  }

  if (currentField !== '' || currentRow.length > 0) {
    currentRow.push(currentField);
    if (currentRow.some((c) => c.trim() !== '')) {
      rawRows.push(currentRow);
    }
  }

  if (rawRows.length < 2) return [];

  const headers = rawRows[0].map((h, idx) => {
    const clean = h.trim().replace(/^"|"$/g, '');
    return clean || `col_${idx}`;
  });
  const expectedCols = headers.length;

  // مرحله ۲: بازسازی خطوط شکسته‌شده بدون گیومه (مثلاً Enter داخل متن report)
  const repairedRows: string[][] = [];
  let pendingRow: string[] | null = null;

  for (let i = 1; i < rawRows.length; i++) {
    const row = rawRows[i];

    if (pendingRow) {
      // اتصال خط ادامه به آخرین سلولِ سطر ناقص قبلی
      const lastIdx = pendingRow.length - 1;
      pendingRow[lastIdx] = `${pendingRow[lastIdx]}\n${row[0] ?? ''}`;
      for (let j = 1; j < row.length; j++) {
        pendingRow.push(row[j]);
      }
      if (pendingRow.length >= expectedCols) {
        repairedRows.push(pendingRow);
        pendingRow = null;
      }
      continue;
    }

    if (row.length < expectedCols && expectedCols >= 5) {
      pendingRow = [...row];
    } else {
      repairedRows.push(row);
    }
  }

  if (pendingRow) {
    repairedRows.push(pendingRow);
  }

  return repairedRows.map((vals) => {
    const obj: ParsedRow = {};
    headers.forEach((h, idx) => {
      const rawVal = vals[idx] ?? '';
      obj[h] = h.toLowerCase() === 'report' ? rawVal.trim() : rawVal.trim();
    });
    return obj;
  });
}

function getRowUid(row: ParsedRow): string {
  return cleanCell(row.uid ?? row.UID ?? row.Uid);
}

function getPersonnelTenantId(p: Personnel): string {
  const raw = (p as any).tenant_id;
  if (raw && typeof raw === 'object') return String(raw.id ?? '');
  return raw !== undefined && raw !== null ? String(raw) : '';
}

export const CrmNegotiationMigrationPanel: React.FC<CrmNegotiationMigrationPanelProps> = ({
  tenants,
  activeTenantId,
  personnelList,
  onRefreshData,
  showToast,
}) => {
  const [step, setStep] = useState<1 | 2 | 3>(1);

  // انتخاب سازمان مقصد (هرگز اجازه «همه سازمان‌ها» نمی‌دهیم)
  const [selectedTenantId, setSelectedTenantId] = useState<string>(() => {
    if (activeTenantId && activeTenantId !== 'all') return String(activeTenantId);
    return tenants[0]?.id ? String(tenants[0].id) : '';
  });

  useEffect(() => {
    if (activeTenantId && activeTenantId !== 'all') {
      setSelectedTenantId(String(activeTenantId));
    }
  }, [activeTenantId]);

  // ورودی خام فایل مشتریان و فایل گزارش‌های مذاکره
  const [customersRaw, setCustomersRaw] = useState('');
  const [customersFileName, setCustomersFileName] = useState('');
  const [reportsRaw, setReportsRaw] = useState('');
  const [reportsFileName, setReportsFileName] = useState('');

  // تنظیمات و فیلترها
  const [selectedUids, setSelectedUids] = useState<Set<string>>(new Set());
  const [uidOverrides, setUidOverrides] = useState<Record<string, string>>({});
  const [uidSearch, setUidSearch] = useState('');
  const [mergeByPhone, setMergeByPhone] = useState(true);
  const [createMissingCustomers, setCreateMissingCustomers] = useState(true);

  // وضعیت اجرا و لاگ
  const [isExecuting, setIsExecuting] = useState(false);
  const [isRollingBack, setIsRollingBack] = useState(false);
  const [confirmRollbackOpen, setConfirmRollbackOpen] = useState(false);
  const [progressPercent, setProgressPercent] = useState(0);
  const [logs, setLogs] = useState<string[]>([]);
  const [lastBatch, setLastBatch] = useState<BatchTrackState | null>(null);
  const logEndRef = useRef<HTMLDivElement>(null);

  const appendLog = (msg: string) => {
    const time = new Date().toLocaleTimeString('fa-IR', { hour12: false });
    setLogs((prev) => [...prev, `[${time}] ${msg}`]);
  };

  useEffect(() => {
    logEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [logs]);

  const selectedTenant = useMemo(
    () => tenants.find((t) => String(t.id) === String(selectedTenantId)) || null,
    [tenants, selectedTenantId]
  );

  // پرسنل متعلق به سازمان انتخاب‌شده
  const tenantPersonnel = useMemo(() => {
    if (!selectedTenantId) return [];
    return personnelList.filter((p) => {
      const pTid = getPersonnelTenantId(p);
      return pTid === String(selectedTenantId);
    });
  }, [personnelList, selectedTenantId]);

  const personnelByLegacyId = useMemo(() => {
    const map = new Map<string, Personnel>();
    for (const p of tenantPersonnel) {
      const pid = (p as any).personnel_id;
      if (pid !== null && pid !== undefined && String(pid).trim() !== '') {
        map.set(String(pid).trim(), p);
      }
    }
    return map;
  }, [tenantPersonnel]);

  const parsedCustomers = useMemo(() => parseLegacyTable(customersRaw), [customersRaw]);
  const parsedReports = useMemo(() => parseLegacyTable(reportsRaw), [reportsRaw]);

  // استخراج آمار هر uid از دو فایل
  const uidSummaries = useMemo(() => {
    const map = new Map<
      string,
      {
        uid: string;
        customerCount: number;
        reportCount: number;
        autoMatchedPersonnel: Personnel | null;
      }
    >();

    const touch = (uid: string) => {
      const key = uid || '__empty__';
      if (!map.has(key)) {
        map.set(key, {
          uid: key,
          customerCount: 0,
          reportCount: 0,
          autoMatchedPersonnel: key !== '__empty__' ? personnelByLegacyId.get(key) || null : null,
        });
      }
      return map.get(key)!;
    };

    for (const row of parsedCustomers) {
      touch(getRowUid(row)).customerCount++;
    }
    for (const row of parsedReports) {
      touch(getRowUid(row)).reportCount++;
    }

    return Array.from(map.values()).sort((a, b) => b.reportCount + b.customerCount - (a.reportCount + a.customerCount));
  }, [parsedCustomers, parsedReports, personnelByLegacyId]);

  // همگام‌سازی خودکار انتخاب همه uidها وقتی فایل جدید بارگذاری می‌شود
  const uidListSignature = useMemo(() => uidSummaries.map((u) => u.uid).join(','), [uidSummaries]);
  useEffect(() => {
    setSelectedUids(new Set(uidSummaries.map((u) => u.uid)));
  }, [uidListSignature]);

  // پاکسازی overrideهای نامعتبر وقتی سازمان تغییر می‌کند
  useEffect(() => {
    setUidOverrides({});
  }, [selectedTenantId]);

  const filteredUidSummaries = useMemo(() => {
    const q = uidSearch.trim().toLowerCase();
    if (!q) return uidSummaries;
    return uidSummaries.filter((item) => {
      const matched = item.autoMatchedPersonnel;
      const overrideId = uidOverrides[item.uid];
      const overrideP = overrideId ? tenantPersonnel.find((p) => String(p.id) === overrideId) : null;
      return (
        item.uid.toLowerCase().includes(q) ||
        (matched?.name || '').toLowerCase().includes(q) ||
        (matched?.username || '').toLowerCase().includes(q) ||
        (overrideP?.name || '').toLowerCase().includes(q)
      );
    });
  }, [uidSummaries, uidSearch, uidOverrides, tenantPersonnel]);

  const resolveEffectivePersonnel = (uid: string): { personnel: Personnel | null; skipped: boolean } => {
    const override = uidOverrides[uid];
    if (override === '__skip__') return { personnel: null, skipped: true };
    if (override) {
      const found = tenantPersonnel.find((p) => String(p.id) === String(override)) || null;
      return { personnel: found, skipped: false };
    }
    return { personnel: personnelByLegacyId.get(uid) || null, skipped: false };
  };

  // رکوردهای فیلترشده بر اساس کاربران انتخاب‌شده
  const activeCustomers = useMemo(() => {
    return parsedCustomers.filter((r) => {
      const uid = getRowUid(r) || '__empty__';
      return selectedUids.has(uid);
    });
  }, [parsedCustomers, selectedUids]);

  const activeReports = useMemo(() => {
    return parsedReports.filter((r) => {
      const uid = getRowUid(r) || '__empty__';
      return selectedUids.has(uid);
    });
  }, [parsedReports, selectedUids]);

  const unmatchedSelectedCount = useMemo(() => {
    let count = 0;
    for (const item of uidSummaries) {
      if (!selectedUids.has(item.uid)) continue;
      if (item.uid === '__empty__') continue;
      const res = resolveEffectivePersonnel(item.uid);
      if (!res.skipped && !res.personnel) count++;
    }
    return count;
  }, [uidSummaries, selectedUids, uidOverrides, tenantPersonnel, personnelByLegacyId]);

  const handleFileUpload = (file: File, target: 'customers' | 'reports') => {
    const reader = new FileReader();
    reader.onload = (e) => {
      const content = String(e.target?.result || '');
      if (target === 'customers') {
        setCustomersRaw(content);
        setCustomersFileName(file.name);
      } else {
        setReportsRaw(content);
        setReportsFileName(file.name);
      }
      showToast(`فایل «${file.name}» با موفقیت خوانده شد.`, 'success');
    };
    reader.readAsText(file, 'UTF-8');
  };

  const handleLoadSample = () => {
    setCustomersRaw(SAMPLE_CUSTOMERS_TSV);
    setCustomersFileName('sample_customers_vlife.tsv');
    setReportsRaw(SAMPLE_REPORTS_TSV);
    setReportsFileName('sample_reports_vlife.tsv');
    showToast('داده‌های نمونه (شامل گزارش چندخطی) بارگذاری شد.', 'info');
  };

  const toggleUid = (uid: string) => {
    setSelectedUids((prev) => {
      const next = new Set(prev);
      if (next.has(uid)) next.delete(uid);
      else next.add(uid);
      return next;
    });
  };

  const selectOnlyUid = (uid: string) => {
    setSelectedUids(new Set([uid]));
  };

  const buildApiUidMappings = (): Record<string, string> => {
    const mapping: Record<string, string> = {};
    for (const [uid, targetId] of Object.entries(uidOverrides)) {
      if (uid !== '__empty__' && targetId) {
        mapping[uid] = targetId;
      }
    }
    return mapping;
  };

  const buildSelectedUidsArray = (): string[] | undefined => {
    const allRealUids = uidSummaries.filter((u) => u.uid !== '__empty__').map((u) => u.uid);
    const chosenRealUids = allRealUids.filter((u) => selectedUids.has(u));
    if (chosenRealUids.length === allRealUids.length) return undefined;
    return chosenRealUids;
  };

  const runMigration = async (pilotMode: boolean) => {
    if (!selectedTenantId || selectedTenantId === 'all') {
      showToast('لطفاً ابتدا یک سازمان مشخص را انتخاب کنید.', 'error');
      return;
    }
    if (activeCustomers.length === 0 && activeReports.length === 0) {
      showToast('هیچ رکوردی برای درون‌ریزی انتخاب نشده است.', 'error');
      return;
    }

    setIsExecuting(true);
    setConfirmRollbackOpen(false);
    setProgressPercent(5);
    setLogs([]);

    const batchId = `crm-mig-${pilotMode ? 'pilot-' : ''}${Date.now()}`;
    const uidMappings = buildApiUidMappings();
    const selectedUidsArr = buildSelectedUidsArray();

    appendLog(
      pilotMode
        ? `شروع تست آزمایشی ۵ رکورد در سازمان «${selectedTenant?.name || selectedTenantId}»...`
        : `شروع درون‌ریزی کامل در سازمان «${selectedTenant?.name || selectedTenantId}» (${toPersianDigits(activeCustomers.length)} مشتری و ${toPersianDigits(activeReports.length)} گزارش)...`
    );

    const acc: BatchTrackState = {
      batchId,
      tenantId: selectedTenantId,
      pilotMode,
      createdCustomerIds: [],
      createdContactIds: [],
      createdReportIds: [],
      importedCustomersCount: 0,
      mergedExistingCustomersCount: 0,
      createdOrphanCustomersCount: 0,
      skippedCustomersCount: 0,
      importedContactsCount: 0,
      importedReportsCount: 0,
      skippedReportsCount: 0,
      unmatchedUids: [],
      errors: [],
    };

    const mergeResult = (res: Awaited<ReturnType<typeof importCrmNegotiationsMigration>>) => {
      acc.importedCustomersCount += res.importedCustomersCount || 0;
      acc.mergedExistingCustomersCount += res.mergedExistingCustomersCount || 0;
      acc.createdOrphanCustomersCount += res.createdOrphanCustomersCount || 0;
      acc.skippedCustomersCount += res.skippedCustomersCount || 0;
      acc.importedContactsCount += res.importedContactsCount || 0;
      acc.importedReportsCount += res.importedReportsCount || 0;
      acc.skippedReportsCount += res.skippedReportsCount || 0;
      if (Array.isArray(res.createdCustomerIds)) acc.createdCustomerIds.push(...res.createdCustomerIds);
      if (Array.isArray(res.createdContactIds)) acc.createdContactIds.push(...res.createdContactIds);
      if (Array.isArray(res.createdReportIds)) acc.createdReportIds.push(...res.createdReportIds);
      if (Array.isArray(res.unmatchedUids)) {
        for (const u of res.unmatchedUids) {
          if (!acc.unmatchedUids.includes(u)) acc.unmatchedUids.push(u);
        }
      }
      if (Array.isArray(res.errors)) {
        acc.errors.push(...res.errors);
      }
    };

    try {
      if (pilotMode) {
        // در حالت تست ۵تایی، حداکثر ۵ مشتری (و گزارش‌های متناظرشان) یا ۵ گزارش را یکجا می‌فرستیم
        const pilotCustomers = activeCustomers.slice(0, 5);
        const pilotCallIds = new Set(
          pilotCustomers.map((c) => cleanCell(c.CallID || c.callid)).filter(Boolean)
        );
        let pilotReports =
          pilotCallIds.size > 0
            ? activeReports.filter((r) => pilotCallIds.has(cleanCell(r.CallID || r.callid)))
            : activeReports.slice(0, 5);
        if (pilotReports.length === 0 && activeReports.length > 0) {
          pilotReports = activeReports.slice(0, 5);
        }

        appendLog(
          `ارسال دسته آزمایشی: ${toPersianDigits(pilotCustomers.length)} مشتری و ${toPersianDigits(pilotReports.length)} گزارش...`
        );

        const res = await importCrmNegotiationsMigration({
          tenant_id: selectedTenantId,
          customerRows: pilotCustomers,
          reportRows: pilotReports,
          uidMappings,
          selectedUids: selectedUidsArr,
          pilotMode: true,
          mergeByPhone,
          createMissingCustomers,
          batchId,
        });
        mergeResult(res);
        setProgressPercent(100);
        appendLog(res.message || 'تست آزمایشی با موفقیت تکمیل شد.');
      } else {
        // حالت اجرای کامل: ابتدا مشتریان در دسته‌های ۳۰۰تایی، سپس گزارش‌ها در دسته‌های ۳۵۰تایی
        const CUST_CHUNK = 300;
        const REP_CHUNK = 350;
        const totalCustChunks = Math.ceil(activeCustomers.length / CUST_CHUNK);
        const totalRepChunks = Math.ceil(activeReports.length / REP_CHUNK);
        const totalSteps = Math.max(1, totalCustChunks + totalRepChunks);
        let completedSteps = 0;

        for (let i = 0; i < totalCustChunks; i++) {
          const chunk = activeCustomers.slice(i * CUST_CHUNK, (i + 1) * CUST_CHUNK);
          appendLog(
            `ارسال دسته مشتریان ${toPersianDigits(i + 1)} از ${toPersianDigits(totalCustChunks)} (${toPersianDigits(chunk.length)} ردیف)...`
          );
          const res = await importCrmNegotiationsMigration({
            tenant_id: selectedTenantId,
            customerRows: chunk,
            reportRows: [],
            uidMappings,
            selectedUids: selectedUidsArr,
            pilotMode: false,
            mergeByPhone,
            createMissingCustomers,
            batchId,
          });
          mergeResult(res);
          completedSteps++;
          setProgressPercent(Math.min(98, Math.round((completedSteps / totalSteps) * 100)));
          appendLog(
            `✓ دسته مشتریان ${toPersianDigits(i + 1)}: ${toPersianDigits(res.importedCustomersCount)} جدید، ${toPersianDigits(res.mergedExistingCustomersCount)} ادغام‌شده، ${toPersianDigits(res.skippedCustomersCount)} ردشده.`
          );
        }

        for (let i = 0; i < totalRepChunks; i++) {
          const chunk = activeReports.slice(i * REP_CHUNK, (i + 1) * REP_CHUNK);
          appendLog(
            `ارسال دسته گزارش‌های مذاکره ${toPersianDigits(i + 1)} از ${toPersianDigits(totalRepChunks)} (${toPersianDigits(chunk.length)} ردیف)...`
          );
          const res = await importCrmNegotiationsMigration({
            tenant_id: selectedTenantId,
            customerRows: [],
            reportRows: chunk,
            uidMappings,
            selectedUids: selectedUidsArr,
            pilotMode: false,
            mergeByPhone,
            createMissingCustomers,
            batchId,
          });
          mergeResult(res);
          completedSteps++;
          setProgressPercent(Math.min(99, Math.round((completedSteps / totalSteps) * 100)));
          appendLog(
            `✓ دسته گزارش‌ها ${toPersianDigits(i + 1)}: ${toPersianDigits(res.importedReportsCount)} ثبت‌شده، ${toPersianDigits(res.skippedReportsCount)} ردشده.`
          );
        }

        setProgressPercent(100);
        appendLog('عملیات درون‌ریزی دسته‌ای با موفقیت به پایان رسید.');
      }

      // یکتاسازی لیست شناسه‌ها برای Rollback دقیق
      acc.createdCustomerIds = Array.from(new Set(acc.createdCustomerIds));
      acc.createdContactIds = Array.from(new Set(acc.createdContactIds));
      acc.createdReportIds = Array.from(new Set(acc.createdReportIds));
      setLastBatch(acc);

      if (acc.errors.length > 0) {
        appendLog(`⚠ ${toPersianDigits(acc.errors.length)} هشدار/خطا در جریان ثبت رخ داد.`);
      }

      showToast(
        pilotMode
          ? `تست آزمایشی انجام شد: ${toPersianDigits(acc.importedCustomersCount)} مشتری و ${toPersianDigits(acc.importedReportsCount)} گزارش ثبت شد.`
          : `درون‌ریزی تکمیل شد: ${toPersianDigits(acc.importedCustomersCount)} مشتری جدید و ${toPersianDigits(acc.importedReportsCount)} گزارش مذاکره ثبت شد.`,
        acc.errors.length > 0 ? 'info' : 'success'
      );

      await onRefreshData();
    } catch (err: any) {
      appendLog(`❌ خطا: ${err?.message || 'خطای غیرمنتظره در ارتباط با سرور'}`);
      showToast(err?.message || 'خطا در اجرای درون‌ریزی داده‌ها', 'error');
    } finally {
      setIsExecuting(false);
    }
  };

  const handleRollback = async () => {
    if (!lastBatch) return;
    setIsRollingBack(true);
    setConfirmRollbackOpen(false);
    appendLog(`شروع بازگردانی (Rollback) دسته ${lastBatch.batchId}...`);

    try {
      const res = await rollbackCrmNegotiationsMigration({
        batchId: lastBatch.batchId,
        tenant_id: lastBatch.tenantId,
        reportIds: lastBatch.createdReportIds,
        contactIds: lastBatch.createdContactIds,
        customerIds: lastBatch.createdCustomerIds,
      });

      appendLog(
        `✓ بازگردانی انجام شد: ${toPersianDigits(res.deletedReports)} گزارش، ${toPersianDigits(res.deletedContacts)} کانال تماس و ${toPersianDigits(res.deletedCustomers)} مشتری حذف شدند.`
      );
      showToast(res.message || 'دسته درون‌ریزی با موفقیت بازگردانی شد.', 'success');
      setLastBatch(null);
      await onRefreshData();
    } catch (err: any) {
      appendLog(`❌ خطا در بازگردانی: ${err?.message || 'خطای ناشناخته'}`);
      showToast(err?.message || 'خطا در بازگردانی دسته درون‌ریزی', 'error');
    } finally {
      setIsRollingBack(false);
    }
  };

  const canGoStep2 = Boolean(selectedTenantId && selectedTenantId !== 'all' && (parsedCustomers.length > 0 || parsedReports.length > 0));
  const canGoStep3 = canGoStep2 && (activeCustomers.length > 0 || activeReports.length > 0);

  return (
    <div className="space-y-5">
      {/* نوار مراحل ۳گانه + انتخاب سازمان مقصد */}
      <div className="bg-white dark:bg-[#181818] border border-slate-200 dark:border-[#282828] rounded-2xl p-5 shadow-sm dark:shadow-none space-y-5">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div className="flex items-start gap-3">
            <div className="w-11 h-11 rounded-2xl bg-emerald-500/15 dark:bg-[#1DB954]/15 border border-emerald-500/30 dark:border-[#1DB954]/30 flex items-center justify-center text-emerald-600 dark:text-[#1DB954] shrink-0">
              <ShieldCheck className="w-5 h-5" />
            </div>
            <div>
              <h2 className="text-sm sm:text-base font-black text-slate-900 dark:text-white flex flex-wrap items-center gap-2">
                <span>درون‌ریزی ایزوله مشتریان و گزارش‌های مذاکره</span>
                <span className="text-[10px] px-2 py-0.5 rounded-full bg-emerald-500/15 text-emerald-700 dark:text-[#1DB954] font-bold">
                  تطبیق با personnel_id + فیلتر تک‌کاربره
                </span>
              </h2>
              <p className="text-xs text-slate-500 dark:text-[#999] mt-1 leading-relaxed">
                کلیه پرونده‌ها و گزارش‌های مذاکره (شامل گزارش‌های چندخطی) منحصراً در سازمان انتخاب‌شده ثبت می‌شوند و قابلیت انتخاب یک کاربر خاص، تست ۵تایی و بازگردانی کامل دارند.
              </p>
            </div>
          </div>

          {/* انتخابگر اجباری سازمان مقصد */}
          <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2.5 shrink-0">
            <div className="flex items-center gap-2 px-3 py-2 rounded-xl bg-slate-50 dark:bg-[#121212] border border-slate-200 dark:border-[#303030]">
              <Building2 className="w-4 h-4 text-emerald-600 dark:text-[#1DB954] shrink-0" />
              <span className="text-[11px] font-bold text-slate-500 dark:text-[#888] whitespace-nowrap">سازمان مقصد:</span>
              <select
                value={selectedTenantId}
                onChange={(e) => setSelectedTenantId(e.target.value)}
                disabled={isExecuting || isRollingBack}
                className="bg-transparent text-xs font-extrabold text-slate-900 dark:text-white focus:outline-none cursor-pointer min-w-[160px]"
              >
                <option value="" className="bg-white dark:bg-[#181818]">-- انتخاب سازمان --</option>
                {tenants.map((t) => (
                  <option key={t.id} value={String(t.id)} className="bg-white dark:bg-[#181818]">
                    {t.name} (#{toPersianDigits(t.id)})
                  </option>
                ))}
              </select>
            </div>

            <button
              type="button"
              onClick={handleLoadSample}
              disabled={isExecuting}
              className="px-3.5 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 dark:bg-[#242424] dark:hover:bg-[#2f2f2f] border border-slate-200 dark:border-[#363636] text-xs font-bold text-slate-700 dark:text-[#DDD] flex items-center justify-center gap-1.5 cursor-pointer transition-colors"
            >
              <Sparkles className="w-3.5 h-3.5 text-emerald-600 dark:text-[#1DB954]" />
              <span>بارگذاری نمونه تست</span>
            </button>
          </div>
        </div>

        {!selectedTenantId && (
          <div className="p-3 rounded-xl bg-amber-50 dark:bg-amber-500/10 border border-amber-300 dark:border-amber-500/30 text-amber-800 dark:text-amber-300 text-xs font-bold flex items-center gap-2">
            <AlertTriangle className="w-4 h-4 shrink-0" />
            <span>برای حفظ ایزوله‌سازی کامل بین سازمان‌ها، حتماً یک سازمان مشخص را از منوی بالا انتخاب کنید.</span>
          </div>
        )}

        {/* دکمه‌های مراحل */}
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 pt-2 border-t border-slate-200 dark:border-[#252525]">
          {[
            {
              num: 1 as const,
              title: '۱. بارگذاری فایل‌ها',
              sub: `${toPersianDigits(parsedCustomers.length)} مشتری | ${toPersianDigits(parsedReports.length)} گزارش`,
            },
            {
              num: 2 as const,
              title: '۲. انتخاب کاربر و تطبیق uid',
              sub: `${toPersianDigits(selectedUids.size)} از ${toPersianDigits(uidSummaries.length)} کاربر انتخاب‌شده`,
            },
            {
              num: 3 as const,
              title: '۳. تست ۵تایی و اجرای نهایی',
              sub: `${toPersianDigits(activeCustomers.length)} مشتری | ${toPersianDigits(activeReports.length)} گزارش آماده`,
            },
          ].map((s) => {
            const isCurrent = step === s.num;
            const isDone = step > s.num;
            const disabled =
              (s.num === 2 && !canGoStep2) ||
              (s.num === 3 && !canGoStep3) ||
              isExecuting;
            return (
              <button
                key={s.num}
                type="button"
                disabled={disabled}
                onClick={() => setStep(s.num)}
                className={`p-3 rounded-xl border text-right transition-all flex items-center justify-between gap-2 ${
                  disabled ? 'opacity-50 cursor-not-allowed' : 'cursor-pointer'
                } ${
                  isCurrent
                    ? 'bg-emerald-50 dark:bg-[#1DB954]/10 border-emerald-500 dark:border-[#1DB954] text-slate-900 dark:text-white'
                    : isDone
                    ? 'bg-slate-50 dark:bg-[#202020] border-slate-300 dark:border-[#333] text-slate-700 dark:text-[#CCC]'
                    : 'bg-slate-50 dark:bg-[#141414] border-slate-200 dark:border-[#242424] text-slate-500 dark:text-[#777]'
                }`}
              >
                <div className="min-w-0">
                  <div className="text-xs font-extrabold truncate">{s.title}</div>
                  <div className="text-[10px] opacity-80 mt-0.5 truncate">{s.sub}</div>
                </div>
                <span
                  className={`w-6 h-6 rounded-full text-[11px] font-black flex items-center justify-center shrink-0 ${
                    isCurrent
                      ? 'bg-emerald-600 dark:bg-[#1DB954] text-white dark:text-black'
                      : isDone
                      ? 'bg-emerald-500/20 text-emerald-700 dark:text-[#1DB954]'
                      : 'bg-slate-200 dark:bg-[#262626] text-slate-500'
                  }`}
                >
                  {isDone ? <CheckCircle2 className="w-3.5 h-3.5" /> : toPersianDigits(s.num)}
                </span>
              </button>
            );
          })}
        </div>
      </div>

      {/* ========================================================= */}
      {/* گام ۱: بارگذاری فایل مشتریان و فایل گزارش‌های مذاکره */}
      {/* ========================================================= */}
      {step === 1 && (
        <div className="space-y-5">
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
            {/* باکس فایل مشتریان */}
            <div className="bg-white dark:bg-[#181818] border border-slate-200 dark:border-[#282828] rounded-2xl p-5 space-y-3 shadow-sm dark:shadow-none">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2.5">
                  <div className="w-9 h-9 rounded-xl bg-blue-500/10 border border-blue-500/20 flex items-center justify-center text-blue-600 dark:text-blue-400">
                    <Database className="w-4 h-4" />
                  </div>
                  <div>
                    <h3 className="text-sm font-extrabold text-slate-900 dark:text-white">
                      فایل پرونده مشتریان (اختیاری)
                    </h3>
                    <p className="text-[11px] text-slate-500 dark:text-[#888]">
                      ستون‌های CallID, uid, mobiles, phonelines, CompanyName, lastStat, expire ...
                    </p>
                  </div>
                </div>
                <span className="text-[11px] font-bold px-2.5 py-1 rounded-lg bg-blue-500/10 text-blue-700 dark:text-blue-300 border border-blue-500/20">
                  {toPersianDigits(parsedCustomers.length)} رکورد
                </span>
              </div>

              <div className="flex items-center justify-between gap-2">
                <label className="px-3 py-1.5 rounded-lg bg-slate-100 hover:bg-slate-200 dark:bg-[#222] dark:hover:bg-[#2c2c2c] border border-slate-200 dark:border-[#333] text-xs font-bold text-emerald-700 dark:text-[#1DB954] flex items-center gap-1.5 cursor-pointer transition-colors">
                  <UploadCloud className="w-3.5 h-3.5" />
                  <span>{customersFileName || 'انتخاب فایل (.tsv / .csv / .txt)'}</span>
                  <input
                    type="file"
                    accept=".tsv,.csv,.txt,.json"
                    className="hidden"
                    onChange={(e) => {
                      const f = e.target.files?.[0];
                      if (f) handleFileUpload(f, 'customers');
                      e.target.value = '';
                    }}
                  />
                </label>
                {customersRaw && (
                  <button
                    type="button"
                    onClick={() => {
                      setCustomersRaw('');
                      setCustomersFileName('');
                    }}
                    className="text-[11px] text-red-500 hover:text-red-400 font-bold flex items-center gap-1 cursor-pointer"
                  >
                    <X className="w-3.5 h-3.5" />
                    <span>پاک کردن</span>
                  </button>
                )}
              </div>

              <textarea
                rows={8}
                value={customersRaw}
                onChange={(e) => setCustomersRaw(e.target.value)}
                placeholder="محتوای فایل مشتریان را اینجا کپی و پیست کنید یا از دکمه بالا آپلود نمایید..."
                className="w-full bg-slate-50 dark:bg-[#121212] border border-slate-200 dark:border-[#2e2e2e] rounded-xl p-3 text-[11px] font-mono text-slate-800 dark:text-[#DDD] focus:outline-none focus:border-emerald-500 dark:focus:border-[#1DB954] resize-y leading-relaxed"
                dir="ltr"
              />
            </div>

            {/* باکس فایل گزارش‌های مذاکره */}
            <div className="bg-white dark:bg-[#181818] border border-slate-200 dark:border-[#282828] rounded-2xl p-5 space-y-3 shadow-sm dark:shadow-none">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2.5">
                  <div className="w-9 h-9 rounded-xl bg-emerald-500/10 border border-emerald-500/20 flex items-center justify-center text-emerald-600 dark:text-[#1DB954]">
                    <FileText className="w-4 h-4" />
                  </div>
                  <div>
                    <h3 className="text-sm font-extrabold text-slate-900 dark:text-white">
                      فایل گزارش‌های مذاکره
                    </h3>
                    <p className="text-[11px] text-slate-500 dark:text-[#888]">
                      ستون‌های ID, CallID, report, dateTime, nextFollow, status, rating, uid ...
                    </p>
                  </div>
                </div>
                <span className="text-[11px] font-bold px-2.5 py-1 rounded-lg bg-emerald-500/10 text-emerald-700 dark:text-[#1DB954] border border-emerald-500/20">
                  {toPersianDigits(parsedReports.length)} رکورد
                </span>
              </div>

              <div className="flex items-center justify-between gap-2">
                <label className="px-3 py-1.5 rounded-lg bg-slate-100 hover:bg-slate-200 dark:bg-[#222] dark:hover:bg-[#2c2c2c] border border-slate-200 dark:border-[#333] text-xs font-bold text-emerald-700 dark:text-[#1DB954] flex items-center gap-1.5 cursor-pointer transition-colors">
                  <UploadCloud className="w-3.5 h-3.5" />
                  <span>{reportsFileName || 'انتخاب فایل (.tsv / .csv / .txt)'}</span>
                  <input
                    type="file"
                    accept=".tsv,.csv,.txt,.json"
                    className="hidden"
                    onChange={(e) => {
                      const f = e.target.files?.[0];
                      if (f) handleFileUpload(f, 'reports');
                      e.target.value = '';
                    }}
                  />
                </label>
                {reportsRaw && (
                  <button
                    type="button"
                    onClick={() => {
                      setReportsRaw('');
                      setReportsFileName('');
                    }}
                    className="text-[11px] text-red-500 hover:text-red-400 font-bold flex items-center gap-1 cursor-pointer"
                  >
                    <X className="w-3.5 h-3.5" />
                    <span>پاک کردن</span>
                  </button>
                )}
              </div>

              <textarea
                rows={8}
                value={reportsRaw}
                onChange={(e) => setReportsRaw(e.target.value)}
                placeholder="محتوای فایل گزارش‌های مذاکره را اینجا کپی و پیست کنید یا آپلود نمایید (متن‌های چندخطی به‌صورت خودکار تشخیص داده می‌شوند)..."
                className="w-full bg-slate-50 dark:bg-[#121212] border border-slate-200 dark:border-[#2e2e2e] rounded-xl p-3 text-[11px] font-mono text-slate-800 dark:text-[#DDD] focus:outline-none focus:border-emerald-500 dark:focus:border-[#1DB954] resize-y leading-relaxed"
                dir="ltr"
              />
            </div>
          </div>

          <div className="bg-slate-50 dark:bg-[#141414] border border-slate-200 dark:border-[#262626] rounded-2xl p-4 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3">
            <div className="flex items-start gap-2.5 text-xs text-slate-600 dark:text-[#AAA]">
              <Info className="w-4 h-4 text-emerald-600 dark:text-[#1DB954] shrink-0 mt-0.5" />
              <div>
                توصیه می‌شود هر دو فایل مشتریان و گزارش‌ها را همزمان بارگذاری کنید تا اتصال <span className="font-mono font-bold">CallID</span>، نام شرکت، شماره‌های تماس و مالک پرونده با دقت ۱۰۰٪ انجام شود. در مرحله بعد می‌توانید فقط یک کاربر (یک <span className="font-mono font-bold">uid</span>) را تیک بزنید.
              </div>
            </div>
            <button
              type="button"
              disabled={!canGoStep2}
              onClick={() => setStep(2)}
              className="w-full sm:w-auto px-6 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 dark:bg-[#1DB954] dark:hover:bg-[#1ed760] disabled:opacity-40 text-white dark:text-black font-black text-xs flex items-center justify-center gap-2 cursor-pointer transition-all shrink-0"
            >
              <span>مرحله بعد: انتخاب کاربر و تطبیق</span>
              <ArrowLeft className="w-4 h-4" />
            </button>
          </div>
        </div>
      )}

      {/* ========================================================= */}
      {/* گام ۲: فیلتر تک‌کاربره / چندکاربره، تطبیق personnel_id و پیش‌نمایش */}
      {/* ========================================================= */}
      {step === 2 && (
        <div className="space-y-5">
          {/* جدول تطبیق و انتخاب کاربران */}
          <div className="bg-white dark:bg-[#181818] border border-slate-200 dark:border-[#282828] rounded-2xl p-5 space-y-4 shadow-sm dark:shadow-none">
            <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
              <div>
                <h3 className="text-sm font-black text-slate-900 dark:text-white flex items-center gap-2">
                  <Users className="w-4 h-4 text-emerald-600 dark:text-[#1DB954]" />
                  <span>انتخاب کاربران و تطبیق شناسه قدیمی (uid) با پرسنل سازمان «{selectedTenant?.name}»</span>
                </h3>
                <p className="text-xs text-slate-500 dark:text-[#888] mt-1">
                  اگر قصد درون‌ریزی گزارش‌های فقط یک کاربر را دارید، روی دکمه «فقط همین کاربر» روبه‌روی نام او کلیک کنید.
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <div className="relative">
                  <Search className="w-3.5 h-3.5 text-slate-400 absolute right-3 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    value={uidSearch}
                    onChange={(e) => setUidSearch(e.target.value)}
                    placeholder="جستجوی uid یا نام..."
                    className="pr-8 pl-3 py-1.5 rounded-lg bg-slate-50 dark:bg-[#121212] border border-slate-200 dark:border-[#303030] text-xs text-slate-800 dark:text-white focus:outline-none focus:border-emerald-500 dark:focus:border-[#1DB954] w-44"
                  />
                </div>
                <button
                  type="button"
                  onClick={() => setSelectedUids(new Set(uidSummaries.map((u) => u.uid)))}
                  className="px-2.5 py-1.5 rounded-lg bg-slate-100 hover:bg-slate-200 dark:bg-[#242424] dark:hover:bg-[#303030] text-[11px] font-bold text-slate-700 dark:text-[#DDD] cursor-pointer"
                >
                  انتخاب همه
                </button>
                <button
                  type="button"
                  onClick={() => setSelectedUids(new Set())}
                  className="px-2.5 py-1.5 rounded-lg bg-slate-100 hover:bg-slate-200 dark:bg-[#242424] dark:hover:bg-[#303030] text-[11px] font-bold text-slate-700 dark:text-[#DDD] cursor-pointer"
                >
                  لغو همه
                </button>
              </div>
            </div>

            {unmatchedSelectedCount > 0 && (
              <div className="p-3 rounded-xl bg-amber-50 dark:bg-amber-500/10 border border-amber-300 dark:border-amber-500/30 text-amber-800 dark:text-amber-300 text-xs font-medium flex items-center gap-2">
                <AlertTriangle className="w-4 h-4 shrink-0" />
                <span>
                  برای {toPersianDigits(unmatchedSelectedCount)} شناسه انتخاب‌شده، همکار متناظر با فیلد <span className="font-mono font-bold">personnel_id</span> در سازمان «{selectedTenant?.name}» یافت نشد. می‌توانید از ستون سمت چپ، همکار مقصد را دستی انتخاب کنید.
                </span>
              </div>
            )}

            <div className="overflow-x-auto rounded-xl border border-slate-200 dark:border-[#2A2A2A]">
              <table className="w-full text-right text-xs">
                <thead className="bg-slate-50 dark:bg-[#141414] text-slate-500 dark:text-[#888] border-b border-slate-200 dark:border-[#2A2A2A]">
                  <tr>
                    <th className="py-2.5 px-3 font-bold w-10">انتخاب</th>
                    <th className="py-2.5 px-3 font-bold">شناسه قدیمی (uid)</th>
                    <th className="py-2.5 px-3 font-bold">تعداد مشتری</th>
                    <th className="py-2.5 px-3 font-bold">تعداد گزارش</th>
                    <th className="py-2.5 px-3 font-bold">وضعیت تطبیق در سازمان</th>
                    <th className="py-2.5 px-3 font-bold">همکار مقصد در سازمان</th>
                    <th className="py-2.5 px-3 font-bold text-left">اقدام سریع</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-[#242424]">
                  {filteredUidSummaries.map((item) => {
                    const isChecked = selectedUids.has(item.uid);
                    const eff = resolveEffectivePersonnel(item.uid);
                    const currentOverride = uidOverrides[item.uid] || '';

                    return (
                      <tr
                        key={item.uid}
                        className={`transition-colors ${
                          isChecked
                            ? 'bg-white dark:bg-[#181818]'
                            : 'bg-slate-50/70 dark:bg-[#131313] opacity-60'
                        }`}
                      >
                        <td className="py-2.5 px-3">
                          <button
                            type="button"
                            onClick={() => toggleUid(item.uid)}
                            className="text-emerald-600 dark:text-[#1DB954] cursor-pointer"
                            aria-label={`انتخاب ${item.uid}`}
                          >
                            {isChecked ? <CheckSquare className="w-4 h-4" /> : <Square className="w-4 h-4 text-slate-400" />}
                          </button>
                        </td>
                        <td className="py-2.5 px-3 font-mono font-bold text-slate-900 dark:text-white">
                          {item.uid === '__empty__' ? 'بدون uid' : item.uid}
                        </td>
                        <td className="py-2.5 px-3 text-slate-700 dark:text-[#CCC]">
                          {toPersianDigits(item.customerCount)}
                        </td>
                        <td className="py-2.5 px-3 font-bold text-emerald-700 dark:text-[#1DB954]">
                          {toPersianDigits(item.reportCount)}
                        </td>
                        <td className="py-2.5 px-3">
                          {eff.skipped ? (
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-slate-200 dark:bg-[#2A2A2A] text-slate-600 dark:text-[#AAA]">
                              نادیده گرفته می‌شود
                            </span>
                          ) : eff.personnel ? (
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-500/15 text-emerald-700 dark:text-[#1DB954]">
                              <CheckCircle2 className="w-3 h-3" />
                              {currentOverride ? 'انتخاب دستی' : 'تطبیق خودکار personnel_id'}
                            </span>
                          ) : (
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-amber-500/15 text-amber-700 dark:text-amber-300">
                              <AlertTriangle className="w-3 h-3" />
                              تطبیق نیافت
                            </span>
                          )}
                        </td>
                        <td className="py-2.5 px-3">
                          {item.uid !== '__empty__' ? (
                            <select
                              value={currentOverride}
                              onChange={(e) =>
                                setUidOverrides((prev) => ({
                                  ...prev,
                                  [item.uid]: e.target.value,
                                }))
                              }
                              className="w-full max-w-[230px] px-2.5 py-1.5 rounded-lg bg-slate-50 dark:bg-[#121212] border border-slate-200 dark:border-[#303030] text-[11px] font-bold text-slate-800 dark:text-white focus:outline-none focus:border-emerald-500 dark:focus:border-[#1DB954]"
                            >
                              <option value="">
                                {item.autoMatchedPersonnel
                                  ? `خودکار: ${item.autoMatchedPersonnel.name}`
                                  : '-- انتخاب دستی همکار --'}
                              </option>
                              {tenantPersonnel.map((p) => (
                                <option key={p.id} value={String(p.id)}>
                                  {p.name}
                                  {(p as any).personnel_id ? ` (ID: ${(p as any).personnel_id})` : ''}
                                </option>
                              ))}
                              <option value="__skip__">⛔ رد کردن رکوردهای این uid</option>
                            </select>
                          ) : (
                            <span className="text-[11px] text-slate-400">مشتری آزاد / بدون مالک</span>
                          )}
                        </td>
                        <td className="py-2.5 px-3 text-left">
                          <button
                            type="button"
                            onClick={() => selectOnlyUid(item.uid)}
                            className="px-2.5 py-1 rounded-lg bg-emerald-500/10 hover:bg-emerald-500/20 text-emerald-700 dark:text-[#1DB954] text-[11px] font-bold cursor-pointer transition-colors"
                          >
                            فقط همین کاربر
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>

            {/* تنظیمات نحوه ادغام */}
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3 pt-2">
              <label className="flex items-start gap-2.5 p-3 rounded-xl bg-slate-50 dark:bg-[#141414] border border-slate-200 dark:border-[#262626] cursor-pointer">
                <input
                  type="checkbox"
                  checked={mergeByPhone}
                  onChange={(e) => setMergeByPhone(e.target.checked)}
                  className="mt-0.5 accent-emerald-600 dark:accent-[#1DB954]"
                />
                <div>
                  <div className="text-xs font-bold text-slate-900 dark:text-white">
                    ادغام هوشمند با مشتریان هم‌شماره موجود در سازمان
                  </div>
                  <div className="text-[11px] text-slate-500 dark:text-[#888] mt-0.5">
                    اگر شماره‌ای قبلاً در همین سازمان ثبت شده باشد، مشتری تکراری ساخته نمی‌شود و گزارش‌ها به پرونده موجود متصل می‌شوند.
                  </div>
                </div>
              </label>

              <label className="flex items-start gap-2.5 p-3 rounded-xl bg-slate-50 dark:bg-[#141414] border border-slate-200 dark:border-[#262626] cursor-pointer">
                <input
                  type="checkbox"
                  checked={createMissingCustomers}
                  onChange={(e) => setCreateMissingCustomers(e.target.checked)}
                  className="mt-0.5 accent-emerald-600 dark:accent-[#1DB954]"
                />
                <div>
                  <div className="text-xs font-bold text-slate-900 dark:text-white">
                    ایجاد پرونده خودکار برای گزارش‌های بدون فایل مشتری
                  </div>
                  <div className="text-[11px] text-slate-500 dark:text-[#888] mt-0.5">
                    اگر CallID یک گزارش در فایل مشتریان نباشد، پرونده متناظر برایش ساخته می‌شود تا هیچ گزارشی از دست نرود.
                  </div>
                </div>
              </label>
            </div>
          </div>

          {/* پیش‌نمایش ۵ رکورد اول مشتریان و ۵ رکورد اول گزارش‌ها */}
          <div className="grid grid-cols-1 xl:grid-cols-2 gap-5">
            {activeCustomers.length > 0 && (
              <div className="bg-white dark:bg-[#181818] border border-slate-200 dark:border-[#282828] rounded-2xl p-5 space-y-3 shadow-sm dark:shadow-none">
                <div className="flex items-center justify-between">
                  <h4 className="text-xs font-black text-slate-900 dark:text-white flex items-center gap-2">
                    <Phone className="w-4 h-4 text-blue-500" />
                    <span>پیش‌نمایش ۵ مشتری اول (از {toPersianDigits(activeCustomers.length)} مورد)</span>
                  </h4>
                </div>
                <div className="overflow-x-auto rounded-xl border border-slate-200 dark:border-[#2A2A2A]">
                  <table className="w-full text-right text-[11px]">
                    <thead className="bg-slate-50 dark:bg-[#141414] text-slate-500 dark:text-[#888]">
                      <tr>
                        <th className="py-2 px-2.5">نام شرکت / مشتری</th>
                        <th className="py-2 px-2.5">شماره تماس</th>
                        <th className="py-2 px-2.5">وضعیت</th>
                        <th className="py-2 px-2.5">کارشناس</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 dark:divide-[#242424]">
                      {activeCustomers.slice(0, 5).map((c, idx) => {
                        const uid = getRowUid(c);
                        const matched = resolveEffectivePersonnel(uid).personnel;
                        const name = cleanCell(c.CompanyName) || cleanCell(c.marketName) || cleanCell(c.managerName) || cleanCell(c.mobiles) || 'بدون نام';
                        const phone = cleanCell(c.mobiles) || cleanCell(c.phonelines) || '—';
                        const st = normalizeLegacyStatus(cleanCell(c.lastStat));
                        return (
                          <tr key={idx}>
                            <td className="py-2 px-2.5 font-bold text-slate-900 dark:text-white">{name}</td>
                            <td className="py-2 px-2.5 font-mono text-slate-600 dark:text-[#BBB]" dir="ltr">{phone}</td>
                            <td className="py-2 px-2.5 text-slate-700 dark:text-[#CCC]">{formatStatusLabel(st)}</td>
                            <td className="py-2 px-2.5 text-emerald-700 dark:text-[#1DB954] font-bold">
                              {matched ? matched.name : uid ? `uid:${uid}` : 'آزاد'}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </div>
            )}

            {activeReports.length > 0 && (
              <div className="bg-white dark:bg-[#181818] border border-slate-200 dark:border-[#282828] rounded-2xl p-5 space-y-3 shadow-sm dark:shadow-none">
                <div className="flex items-center justify-between">
                  <h4 className="text-xs font-black text-slate-900 dark:text-white flex items-center gap-2">
                    <FileSpreadsheet className="w-4 h-4 text-emerald-500" />
                    <span>پیش‌نمایش ۵ گزارش مذاکره اول (از {toPersianDigits(activeReports.length)} مورد)</span>
                  </h4>
                </div>
                <div className="overflow-x-auto rounded-xl border border-slate-200 dark:border-[#2A2A2A]">
                  <table className="w-full text-right text-[11px]">
                    <thead className="bg-slate-50 dark:bg-[#141414] text-slate-500 dark:text-[#888]">
                      <tr>
                        <th className="py-2 px-2.5">متن گزارش (چندخطی)</th>
                        <th className="py-2 px-2.5">وضعیت / امتیاز</th>
                        <th className="py-2 px-2.5">پیگیری بعدی</th>
                        <th className="py-2 px-2.5">ثبت‌کننده</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 dark:divide-[#242424]">
                      {activeReports.slice(0, 5).map((r, idx) => {
                        const uid = getRowUid(r);
                        const matched = resolveEffectivePersonnel(uid).personnel;
                        const repText = cleanMultilineCell(r.report) || '—';
                        const st = normalizeLegacyStatus(cleanCell(r.status));
                        const score = normalizeRatingPreview(r.rating);
                        return (
                          <tr key={idx}>
                            <td className="py-2 px-2.5 text-slate-800 dark:text-[#DDD] whitespace-pre-line max-w-[240px]">
                              {repText}
                            </td>
                            <td className="py-2 px-2.5 whitespace-nowrap">
                              <div className="font-bold text-slate-800 dark:text-white">{formatStatusLabel(st)}</div>
                              <div className="text-[10px] text-slate-500">امتیاز: {toPersianDigits(score)} از ۱۰</div>
                            </td>
                            <td className="py-2 px-2.5 font-mono text-[10px] text-slate-600 dark:text-[#AAA]" dir="ltr">
                              {cleanCell(r.nextFollow) || '—'}
                            </td>
                            <td className="py-2 px-2.5 text-emerald-700 dark:text-[#1DB954] font-bold whitespace-nowrap">
                              {matched ? matched.name : uid ? `uid:${uid}` : 'نامشخص'}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </div>
            )}
          </div>

          <div className="flex flex-col sm:flex-row items-center justify-between gap-3">
            <button
              type="button"
              onClick={() => setStep(1)}
              className="w-full sm:w-auto px-4 py-2.5 rounded-xl bg-slate-100 hover:bg-slate-200 dark:bg-[#242424] dark:hover:bg-[#303030] text-slate-700 dark:text-[#CCC] font-bold text-xs flex items-center justify-center gap-2 cursor-pointer"
            >
              <ArrowRight className="w-4 h-4" />
              <span>بازگشت به بارگذاری فایل</span>
            </button>

            <button
              type="button"
              disabled={!canGoStep3}
              onClick={() => setStep(3)}
              className="w-full sm:w-auto px-6 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 dark:bg-[#1DB954] dark:hover:bg-[#1ed760] disabled:opacity-40 text-white dark:text-black font-black text-xs flex items-center justify-center gap-2 cursor-pointer"
            >
              <span>مرحله بعد: تست آزمایشی و اجرا</span>
              <ArrowLeft className="w-4 h-4" />
            </button>
          </div>
        </div>
      )}

      {/* ========================================================= */}
      {/* گام ۳: تست ۵تایی، اجرای دسته‌ای و بازگردانی (Rollback) */}
      {/* ========================================================= */}
      {step === 3 && (
        <div className="space-y-5">
          {/* کارت خلاصه عملیات */}
          <div className="bg-white dark:bg-[#181818] border border-slate-200 dark:border-[#282828] rounded-2xl p-5 space-y-5 shadow-sm dark:shadow-none">
            <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
              <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-[#121212] border border-slate-200 dark:border-[#262626]">
                <div className="text-[11px] text-slate-500 dark:text-[#888]">سازمان مقصد</div>
                <div className="text-sm font-black text-slate-900 dark:text-white mt-1 truncate">
                  {selectedTenant?.name || '—'}
                </div>
              </div>
              <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-[#121212] border border-slate-200 dark:border-[#262626]">
                <div className="text-[11px] text-slate-500 dark:text-[#888]">کاربران انتخاب‌شده</div>
                <div className="text-sm font-black text-emerald-700 dark:text-[#1DB954] mt-1">
                  {toPersianDigits(selectedUids.size)} از {toPersianDigits(uidSummaries.length)} کاربر
                </div>
              </div>
              <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-[#121212] border border-slate-200 dark:border-[#262626]">
                <div className="text-[11px] text-slate-500 dark:text-[#888]">مشتریان آماده درون‌ریزی</div>
                <div className="text-sm font-black text-blue-600 dark:text-blue-400 mt-1">
                  {toPersianDigits(activeCustomers.length)} پرونده
                </div>
              </div>
              <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-[#121212] border border-slate-200 dark:border-[#262626]">
                <div className="text-[11px] text-slate-500 dark:text-[#888]">گزارش‌های مذاکره آماده</div>
                <div className="text-sm font-black text-emerald-600 dark:text-[#1DB954] mt-1">
                  {toPersianDigits(activeReports.length)} گزارش
                </div>
              </div>
            </div>

            {/* دکمه‌های اجرا */}
            <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3 pt-2 border-t border-slate-200 dark:border-[#252525]">
              <button
                type="button"
                disabled={isExecuting || isRollingBack}
                onClick={() => setStep(2)}
                className="px-4 py-2.5 rounded-xl bg-slate-100 hover:bg-slate-200 dark:bg-[#242424] dark:hover:bg-[#303030] text-slate-700 dark:text-[#CCC] font-bold text-xs flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50"
              >
                <ArrowRight className="w-4 h-4" />
                <span>بازگشت و ویرایش انتخاب‌ها</span>
              </button>

              <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2.5">
                <button
                  type="button"
                  disabled={isExecuting || isRollingBack}
                  onClick={() => runMigration(true)}
                  className="px-5 py-2.5 rounded-xl bg-amber-500/15 hover:bg-amber-500/25 border border-amber-500/40 text-amber-800 dark:text-amber-300 font-extrabold text-xs flex items-center justify-center gap-2 cursor-pointer transition-all disabled:opacity-50"
                >
                  <FlaskConical className="w-4 h-4" />
                  <span>تست آزمایشی ۵ رکورد</span>
                </button>

                <button
                  type="button"
                  disabled={isExecuting || isRollingBack}
                  onClick={() => runMigration(false)}
                  className="px-6 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 dark:bg-[#1DB954] dark:hover:bg-[#1ed760] text-white dark:text-black font-black text-xs flex items-center justify-center gap-2 cursor-pointer transition-all shadow-md shadow-emerald-600/20 dark:shadow-[#1DB954]/20 disabled:opacity-50"
                >
                  <Play className="w-4 h-4 fill-current" />
                  <span>
                    {isExecuting
                      ? `در حال درون‌ریزی... (${toPersianDigits(progressPercent)}٪)`
                      : `اجرای نهایی درون‌ریزی در «${selectedTenant?.name}»`}
                  </span>
                </button>
              </div>
            </div>

            {/* نوار پیشرفت */}
            {(isExecuting || progressPercent > 0) && (
              <div className="space-y-1.5">
                <div className="flex items-center justify-between text-[11px] font-bold text-slate-600 dark:text-[#AAA]">
                  <span>پیشرفت عملیات</span>
                  <span>{toPersianDigits(progressPercent)}٪</span>
                </div>
                <div className="w-full h-2.5 rounded-full bg-slate-200 dark:bg-[#242424] overflow-hidden">
                  <div
                    className="h-full bg-emerald-600 dark:bg-[#1DB954] transition-all duration-300"
                    style={{ width: `${progressPercent}%` }}
                  />
                </div>
              </div>
            )}

            {/* گزارش نتیجه آخرین دسته + دکمه Rollback */}
            {lastBatch && (
              <div className="p-4 rounded-2xl bg-emerald-50/70 dark:bg-[#1DB954]/10 border border-emerald-300 dark:border-[#1DB954]/30 space-y-4">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div>
                    <div className="text-xs sm:text-sm font-black text-emerald-900 dark:text-white flex items-center gap-2">
                      <CheckCircle2 className="w-4 h-4 text-emerald-600 dark:text-[#1DB954]" />
                      <span>
                        {lastBatch.pilotMode
                          ? 'نتیجه تست آزمایشی ۵ رکورد'
                          : 'نتیجه درون‌ریزی نهایی'}
                      </span>
                    </div>
                    <div className="text-[11px] text-slate-600 dark:text-[#BBB] mt-1">
                      شناسه دسته: <span className="font-mono font-bold">{lastBatch.batchId}</span>
                    </div>
                  </div>

                  {!confirmRollbackOpen ? (
                    <button
                      type="button"
                      disabled={isRollingBack || isExecuting}
                      onClick={() => setConfirmRollbackOpen(true)}
                      className="px-4 py-2 rounded-xl bg-red-500/15 hover:bg-red-500/25 border border-red-500/30 text-red-700 dark:text-red-300 font-extrabold text-xs flex items-center justify-center gap-1.5 cursor-pointer transition-colors disabled:opacity-50"
                    >
                      <RotateCcw className="w-3.5 h-3.5" />
                      <span>بازگردانی (Rollback) این دسته</span>
                    </button>
                  ) : (
                    <div className="flex items-center gap-2 bg-red-500/15 border border-red-500/40 rounded-xl p-2">
                      <span className="text-[11px] font-bold text-red-700 dark:text-red-300">
                        همه رکوردهای این دسته حذف شوند؟
                      </span>
                      <button
                        type="button"
                        disabled={isRollingBack}
                        onClick={handleRollback}
                        className="px-3 py-1 rounded-lg bg-red-600 hover:bg-red-700 text-white text-[11px] font-black cursor-pointer"
                      >
                        {isRollingBack ? 'در حال حذف...' : 'بله، حذف کن'}
                      </button>
                      <button
                        type="button"
                        disabled={isRollingBack}
                        onClick={() => setConfirmRollbackOpen(false)}
                        className="px-2.5 py-1 rounded-lg bg-slate-200 dark:bg-[#2A2A2A] text-slate-700 dark:text-[#CCC] text-[11px] font-bold cursor-pointer"
                      >
                        انصراف
                      </button>
                    </div>
                  )}
                </div>

                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 text-center">
                  <div className="p-2.5 rounded-xl bg-white dark:bg-[#141414] border border-slate-200 dark:border-[#262626]">
                    <div className="text-base font-black text-emerald-600 dark:text-[#1DB954]">
                      {toPersianDigits(lastBatch.importedCustomersCount)}
                    </div>
                    <div className="text-[10px] text-slate-500">مشتری جدید</div>
                  </div>
                  <div className="p-2.5 rounded-xl bg-white dark:bg-[#141414] border border-slate-200 dark:border-[#262626]">
                    <div className="text-base font-black text-blue-600 dark:text-blue-400">
                      {toPersianDigits(lastBatch.mergedExistingCustomersCount)}
                    </div>
                    <div className="text-[10px] text-slate-500">ادغام با هم‌شماره</div>
                  </div>
                  <div className="p-2.5 rounded-xl bg-white dark:bg-[#141414] border border-slate-200 dark:border-[#262626]">
                    <div className="text-base font-black text-emerald-600 dark:text-[#1DB954]">
                      {toPersianDigits(lastBatch.importedReportsCount)}
                    </div>
                    <div className="text-[10px] text-slate-500">گزارش مذاکره ثبت‌شده</div>
                  </div>
                  <div className="p-2.5 rounded-xl bg-white dark:bg-[#141414] border border-slate-200 dark:border-[#262626]">
                    <div className="text-base font-black text-amber-600 dark:text-amber-400">
                      {toPersianDigits(lastBatch.skippedReportsCount + lastBatch.skippedCustomersCount)}
                    </div>
                    <div className="text-[10px] text-slate-500">ردشده / تکراری</div>
                  </div>
                </div>

                {lastBatch.errors.length > 0 && (
                  <div className="p-3 rounded-xl bg-amber-50 dark:bg-amber-500/10 border border-amber-300 dark:border-amber-500/30 text-[11px] text-amber-800 dark:text-amber-300 space-y-1 max-h-36 overflow-y-auto">
                    <div className="font-black">هشدارها / خطاهای ثبت‌شده:</div>
                    {lastBatch.errors.slice(0, 30).map((errMsg, i) => (
                      <div key={i} className="font-mono">• {errMsg}</div>
                    ))}
                  </div>
                )}
              </div>
            )}

            {/* ترمینال گزارش زنده */}
            {logs.length > 0 && (
              <div className="rounded-xl bg-[#0e0e0e] border border-[#262626] p-3.5 space-y-2">
                <div className="flex items-center gap-2 text-[11px] font-bold text-[#888]">
                  <Terminal className="w-3.5 h-3.5 text-[#1DB954]" />
                  <span>گزارش لحظه‌ای عملیات</span>
                </div>
                <div className="max-h-48 overflow-y-auto space-y-1 font-mono text-[11px] text-[#D4D4D4]">
                  {logs.map((line, idx) => (
                    <div key={idx} className="leading-relaxed">{line}</div>
                  ))}
                  <div ref={logEndRef} />
                </div>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
