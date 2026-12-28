import React, { useState, useMemo, useRef, useEffect } from 'react';
import {
  UploadCloud,
  Users,
  ClipboardCheck,
  CheckCircle2,
  AlertTriangle,
  ArrowRight,
  ArrowLeft,
  Building2,
  Play,
  RotateCcw,
  ShieldCheck,
  Clock,
  Terminal,
  ChevronDown,
  ChevronUp,
  Sparkles,
  FileSpreadsheet,
  Search,
  FlaskConical,
  Info,
} from 'lucide-react';
import { Tenant, Personnel } from '../types';
import {
  importPerformanceReportsMigration,
  rollbackPerformanceReportsMigration,
  PerformanceMigrationUidMapping,
} from '../api';
import { toPersianDigits } from '../utils';

interface PerformanceReportsMigrationPanelProps {
  tenants: Tenant[];
  activeTenantId: string;
  personnelList: Personnel[];
  onRefreshData: () => Promise<void>;
  showToast: (message: string, type?: 'success' | 'error' | 'info') => void;
}

const HOURLY_COLUMNS: Array<{ key: string; label: string }> = [
  { key: 'h7to8', label: 'ساعت ۷ الی ۸' },
  { key: 'h8to9', label: 'ساعت ۸ الی ۹' },
  { key: 'h9to10', label: 'ساعت ۹ الی ۱۰' },
  { key: 'h10to11', label: 'ساعت ۱۰ الی ۱۱' },
  { key: 'h11to12', label: 'ساعت ۱۱ الی ۱۲' },
  { key: 'h12to13', label: 'ساعت ۱۲ الی ۱۳' },
  { key: 'h13to14', label: 'ساعت ۱۳ الی ۱۴' },
  { key: 'h14to15', label: 'ساعت ۱۴ الی ۱۵' },
  { key: 'h15to16', label: 'ساعت ۱۵ الی ۱۶' },
  { key: 'h16to17', label: 'ساعت ۱۶ الی ۱۷' },
  { key: 'h17to18', label: 'ساعت ۱۷ الی ۱۸' },
  { key: 'h18to19', label: 'ساعت ۱۸ الی ۱۹' },
  { key: 'h19to20', label: 'ساعت ۱۹ الی ۲۰' },
  { key: 'h20to21', label: 'ساعت ۲۰ الی ۲۱' },
  { key: 'h21to22', label: 'ساعت ۲۱ الی ۲۲' },
  { key: 'h22to23', label: 'ساعت ۲۲ الی ۲۳' },
  { key: 'h23to24', label: 'ساعت ۲۳ الی ۲۴' },
];

const ROLE_OPTIONS: Array<{ value: string; label: string }> = [
  { value: 'office_staff', label: 'کارشناس اداری / عملیاتی' },
  { value: 'marketer', label: 'بازاریاب / فروش' },
  { value: 'operator', label: 'اپراتور / پشتیبانی' },
  { value: 'sales_manager', label: 'مدیر فروش' },
  { value: 'admin', label: 'مدیر سازمان' },
  { value: 'finance', label: 'مالی / حسابداری' },
  { value: 'remote_task', label: 'دورکار / تسک‌محور' },
];

const SAMPLE_PERSONNEL_TSV = `uid\tpass\tfname\tlname\tgender\tactive\tbirth\taddress\tincomingDate\tendJobDate\tcontractType\tprecentage\tplusPrecent\tcode\tshenasname\tcontacts\temail\tresume\tpic\tuserlevel\tacctype\tusername\tshift\tinsertDate
2086\t***\tمنصوره\tعلی نیای\tزن\t1\t1373/10/04\tگیلان رشت\t1404/08/13\tNULL\t2\t1\tNULL\t2580805974\t2580805974\t09117080661\ttcv.m.alinia@gmail.com\tNULL\tNULL\t1\tVlifeGaller\tmansooreh\t25\t2025-11-04 17:22:57
2088\t***\tمهیار\tصنعتی\tمرد\t1\t1371/07/29\tگیلان خشکبیجار\t1404/08/13\tNULL\t2\t1\tNULL\t5180052513\t5180052513\t09376961003\t\tNULL\tNULL\t1\tVlifeGaller\tmahyars\t25\t2025-11-04 17:33:50`;

const SAMPLE_REPORTS_TSV = `\tuid\tkeywords\th7to8\th8to9\th9to10\th10to11\th11to12\th12to13\th13to14\th14to15\th15to16\th16to17\th17to18\th18to19\th19to20\th20to21\th21to22\th22to23\th23to24\ttotalReport\tdayofReport\tinsertdate\tlastUpdate
1\t2086\t0559968949\t\t\t"پیگیری محل نصب دستگاه تعمیری مازندگستر\nتکمیل مدارک پذیرنده"\t"ثبت مجدد پرداخت نوین"\t"تکمیل مدارک و ثبتنام مالیاتی"\t"تماس تلفنی ۶ مورد"\t\t\t\t\t\t\t\t\t\t\t\t\t14040817\t2025-11-08 08:31:08\t2025-11-08 17:05:38
2\t2086\t\t\t\t\t\t\t\t\t\t\t\t\t\t\t\t\t\t\t\t14040817\t2025-11-08 08:42:20\t2025-11-08 09:15:45
4\t2088\t\t\t\t\t"آموزش دیدن برای پنل گزارشات\nچک کردن خروجی های روز گذشته"\t\t\t\t\t\t\t\t\t\t\t\t\t\t\t14040817\t2025-11-08 08:44:58\t2025-11-08 08:44:58
8\t2088\t\t\t\t\t"پاسخ به 2 تماس تلفنی\nآموزش دیدن برای پنل گزارشات\nچک کردن خروجی های روز گذشته"\t"راه‌اندازی دستگاه نوری\nصدور فاکتور خروجی‌ها"\t\t\t\t\t\t\t\t\t\t\t\t\t\t14040817\t2025-11-08 09:26:12\t2025-11-08 17:24:47`;

function cleanCell(val: any): string {
  if (val === null || val === undefined) return '';
  const s = String(val).trim();
  if (!s || s.toUpperCase() === 'NULL') return '';
  return s;
}

function normalizeFa(str: string): string {
  return String(str || '')
    .trim()
    .replace(/ي/g, 'ی')
    .replace(/ك/g, 'ک')
    .replace(/\u200c/g, ' ')
    .replace(/\s+/g, ' ')
    .toLowerCase();
}

function formatJalaliCompact(rawDay: string): string {
  const digits = String(rawDay || '').replace(/\D/g, '');
  if (digits.length === 8 && (digits.startsWith('13') || digits.startsWith('14'))) {
    return toPersianDigits(`${digits.slice(0, 4)}/${digits.slice(4, 6)}/${digits.slice(6, 8)}`);
  }
  return toPersianDigits(rawDay || '—');
}

// Preserves leading tabs/commas on header line (critical when col0 header is blank like "\tuid\tkeywords...")
function parseDelimitedText(raw: string, mode: 'personnel' | 'reports'): {
  rows: Record<string, string>[];
  incompleteStubCount: number;
  detectedDelimiter: '\t' | ',';
} {
  // Strip BOM and leading/trailing BLANK LINES only — never strip leading \t!
  const cleaned = raw
    .replace(/^\uFEFF/, '')
    .replace(/^[\r\n]+/, '')
    .replace(/[\r\n]+$/, '');

  if (!cleaned) {
    return { rows: [], incompleteStubCount: 0, detectedDelimiter: '\t' };
  }

  const firstNewline = cleaned.search(/\r?\n/);
  const firstLine = firstNewline === -1 ? cleaned : cleaned.slice(0, firstNewline);
  const tabCount = (firstLine.match(/\t/g) || []).length;
  const commaCount = (firstLine.match(/,/g) || []).length;
  const delimiter: '\t' | ',' = tabCount >= commaCount ? '\t' : ',';

  // RFC 4180 compliant state machine (handles multi-line quoted fields cleanly)
  const matrix: string[][] = [];
  let currentRow: string[] = [];
  let currentField = '';
  let inQuotes = false;

  for (let i = 0; i < cleaned.length; i++) {
    const ch = cleaned[i];
    const next = i + 1 < cleaned.length ? cleaned[i + 1] : '';

    if (ch === '"') {
      if (inQuotes && next === '"') {
        currentField += '"';
        i++;
      } else {
        inQuotes = !inQuotes;
      }
    } else if (ch === delimiter && !inQuotes) {
      currentRow.push(currentField);
      currentField = '';
    } else if ((ch === '\r' || ch === '\n') && !inQuotes) {
      if (ch === '\r' && next === '\n') i++;
      currentRow.push(currentField);
      currentField = '';
      // Keep row if it has any non-empty cell or multiple columns (never drop header)
      if (matrix.length === 0 || currentRow.some((c) => c.trim().length > 0) || currentRow.length > 1) {
        matrix.push(currentRow);
      }
      currentRow = [];
    } else {
      currentField += ch;
    }
  }
  if (currentField.length > 0 || currentRow.length > 0) {
    currentRow.push(currentField);
    if (currentRow.some((c) => c.trim().length > 0)) {
      matrix.push(currentRow);
    }
  }

  if (matrix.length < 2) {
    return { rows: [], incompleteStubCount: 0, detectedDelimiter: delimiter };
  }

  let headers = matrix[0].map((h) => h.trim().replace(/^["']|["']$/g, ''));

  // Auto-fix blank first header cell for legacy report exports ("\tuid\tkeywords...")
  if (mode === 'reports') {
    if (headers[0] === '' && headers[1]?.toLowerCase() === 'uid') {
      headers[0] = 'report_id';
    } else if (
      headers[0]?.toLowerCase() === 'uid' &&
      matrix[1] &&
      matrix[1].length >= headers.length + 1 &&
      /^\d+$/.test((matrix[1][0] || '').trim()) &&
      /^\d+$/.test((matrix[1][1] || '').trim())
    ) {
      headers = ['report_id', ...headers];
    }
  }

  const expectedCols = headers.length;
  const isTimestamp = (s: string) => /^\d{4}-\d{2}-\d{2}\s+\d{2}:\d{2}:\d{2}$/.test(s.trim());
  const isJalali8 = (s: string) => /^1[34]\d{6}$/.test(s.trim());

  // Reconstruct unquoted multi-line rows gracefully if any row was split across lines
  const unified: string[][] = [];
  for (let r = 1; r < matrix.length; r++) {
    const row = matrix[r];
    if (unified.length === 0) {
      unified.push([...row]);
      continue;
    }

    const prev = unified[unified.length - 1];
    const prevEndsWithTail =
      mode === 'reports' &&
      prev.length >= 3 &&
      isTimestamp(prev[prev.length - 1] || '') &&
      isTimestamp(prev[prev.length - 2] || '') &&
      isJalali8(prev[prev.length - 3] || '');

    const rowLooksLikeNewReportRecord =
      mode === 'reports' &&
      row.length >= 2 &&
      /^\d+$/.test((row[0] || '').trim()) &&
      /^\d+$/.test((row[1] || '').trim());

    const rowLooksLikeTrailingStub =
      mode === 'reports' &&
      row.length === 1 &&
      /^\d+$/.test((row[0] || '').trim()) &&
      prevEndsWithTail;

    if (rowLooksLikeTrailingStub) {
      unified.push([...row]);
      continue;
    }

    if (prev.length < expectedCols && !prevEndsWithTail) {
      if (rowLooksLikeNewReportRecord && prev.length >= 4 && isJalali8(prev[prev.length - 1] || '')) {
        unified.push([...row]);
      } else {
        // Merge continuation line into the last cell of previous row, then append remaining cells
        const prevTail = prev[prev.length - 1] || '';
        const nextHead = row[0] || '';
        prev[prev.length - 1] = prevTail && nextHead ? `${prevTail}\n${nextHead}` : (prevTail || nextHead);
        for (let c = 1; c < row.length; c++) {
          prev.push(row[c]);
        }
      }
    } else if (
      prev.length >= expectedCols &&
      !rowLooksLikeNewReportRecord &&
      mode === 'reports' &&
      row.length < expectedCols &&
      !prevEndsWithTail
    ) {
      prev[prev.length - 1] = `${prev[prev.length - 1]}\n${row.join(delimiter)}`.trim();
    } else {
      unified.push([...row]);
    }
  }

  let incompleteStubCount = 0;
  const results: Record<string, string>[] = [];

  for (const rawRow of unified) {
    const row = [...rawRow];

    // If report row had collapsed empty middle tabs in copy-paste, align tail [dayofReport, insertdate, lastUpdate]
    if (
      mode === 'reports' &&
      row.length < expectedCols &&
      row.length >= 4 &&
      isTimestamp(row[row.length - 1] || '') &&
      isTimestamp(row[row.length - 2] || '') &&
      isJalali8(row[row.length - 3] || '')
    ) {
      const tail = row.splice(row.length - 3, 3);
      while (row.length < expectedCols - 3) {
        row.push('');
      }
      row.push(...tail);
    }

    const obj: Record<string, string> = {};
    headers.forEach((h, idx) => {
      if (!h) return;
      obj[h] = row[idx] !== undefined ? row[idx].trim() : '';
    });

    if (mode === 'reports') {
      const uidVal = cleanCell(obj.uid);
      if (!uidVal || !/^\d+$/.test(uidVal)) {
        incompleteStubCount++;
        continue;
      }
    } else {
      const uidVal = cleanCell(obj.uid || obj.id);
      if (!uidVal) {
        incompleteStubCount++;
        continue;
      }
    }

    results.push(obj);
  }

  return { rows: results, incompleteStubCount, detectedDelimiter: delimiter };
}

interface ParsedPersonnelPreview {
  uid: string;
  fullName: string;
  username: string;
  phone: string;
  phoneRescuedFromIncomingDate: boolean;
  email: string;
  nationalId: string;
  active: boolean;
  defaultRole: string;
  acctype: string;
  raw: Record<string, string>;
  autoMatchedExisting?: Personnel;
  matchedByPersonnelId?: boolean;
  sharedEmailWarning: boolean;
  hasLegacyPass: boolean;
}

interface PreparedReportItem {
  legacy_id: string;
  uid: string;
  keywords: string;
  totalReport: string;
  dayofReport: string;
  insertdate: string;
  lastUpdate: string;
  hourly_logs: Array<{ slot: string; activity: string }>;
  dedup_key: string;
  mergedSourceCount: number;
}

function mergeSlotActivity(existing: string, incoming: string): string {
  const a = existing.trim();
  const b = incoming.trim();
  if (!a) return b;
  if (!b) return a;
  if (a === b) return a;
  // If one contains the other (common when a user edited/saved a later version of the same day's report)
  if (b.includes(a)) return b;
  if (a.includes(b)) return a;
  // Deduplicate line-by-line while preserving order
  const linesA = a.split('\n').map((l) => l.trim()).filter(Boolean);
  const linesB = b.split('\n').map((l) => l.trim()).filter(Boolean);
  const seen = new Set(linesA);
  const combined = [...linesA];
  for (const lb of linesB) {
    if (!seen.has(lb)) {
      seen.add(lb);
      combined.push(lb);
    }
  }
  return combined.join('\n');
}

export const PerformanceReportsMigrationPanel: React.FC<PerformanceReportsMigrationPanelProps> = ({
  tenants,
  activeTenantId,
  personnelList,
  onRefreshData,
  showToast,
}) => {
  const [step, setStep] = useState<1 | 2 | 3>(1);

  // Strict target tenant selection — defaults to active organization (never 'all')
  const [selectedTenantId, setSelectedTenantId] = useState<string>(() =>
    activeTenantId && activeTenantId !== 'all' ? activeTenantId : ''
  );

  useEffect(() => {
    if (activeTenantId && activeTenantId !== 'all') {
      setSelectedTenantId(activeTenantId);
    }
  }, [activeTenantId]);

  const [personnelText, setPersonnelText] = useState('');
  const [personnelFileName, setPersonnelFileName] = useState('');
  const [reportsText, setReportsText] = useState('');
  const [reportsFileName, setReportsFileName] = useState('');

  // Per-UID mapping overrides (create / map to existing / skip + role)
  const [uidMappings, setUidMappings] = useState<Record<string, PerformanceMigrationUidMapping>>({});

  // Smart processing toggles (defaults ON for cleanest import)
  const [skipEmptyReports, setSkipEmptyReports] = useState(true);
  const [mergeSameDayReports, setMergeSameDayReports] = useState(true);
  const [createDirectusUsers, setCreateDirectusUsers] = useState(true);
  const [fallbackPassword, setFallbackPassword] = useState('');

  // Preview search & accordion
  const [previewSearch, setPreviewSearch] = useState('');
  const [expandedPreviewKey, setExpandedPreviewKey] = useState<string | null>(null);

  // Execution & Rollback state
  const [isRunning, setIsRunning] = useState(false);
  const [isRollingBack, setIsRollingBack] = useState(false);
  const [progressPercent, setProgressPercent] = useState(0);
  const [phaseText, setPhaseText] = useState('');
  const [logs, setLogs] = useState<string[]>([]);
  const [lastBatchSummary, setLastBatchSummary] = useState<{
    isPilot: boolean;
    tenantId: string;
    tenantName: string;
    importedPersonnelCount: number;
    createdDirectusUsersCount: number;
    matchedExistingPersonnelCount: number;
    importedReportsCount: number;
    skippedDuplicateCount: number;
    skippedUnmatchedCount: number;
    createdReportIds: string[];
    createdPersonnelIds: string[];
    errors: string[];
  } | null>(null);

  const logBoxRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (logBoxRef.current) {
      logBoxRef.current.scrollTop = logBoxRef.current.scrollHeight;
    }
  }, [logs]);

  const addLog = (msg: string) => {
    const now = new Date();
    const ts = `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}:${String(now.getSeconds()).padStart(2, '0')}`;
    setLogs((prev) => [...prev, `[${ts}] ${msg}`]);
  };

  // Existing personnel STRICTLY inside selectedTenantId
  const tenantExistingPersonnel = useMemo(() => {
    if (!selectedTenantId || selectedTenantId === 'all') return [];
    return personnelList.filter((p) => {
      const pTid = String(p.tenant_id || 'default');
      const target = String(selectedTenantId);
      if (pTid === target) return true;
      if ((pTid === '1' || pTid === 'default') && (target === '1' || target === 'default')) return true;
      return false;
    });
  }, [personnelList, selectedTenantId]);

  const existingWithLegacyId = useMemo(
    () =>
      tenantExistingPersonnel.filter(
        (ep) => ep.personnel_id !== null && ep.personnel_id !== undefined && String(ep.personnel_id).trim() !== ''
      ),
    [tenantExistingPersonnel]
  );

  const currentTenantObj = useMemo(
    () =>
      tenants.find(
        (t) =>
          String(t.id) === String(selectedTenantId) ||
          ((t.id === '1' || t.id === 'default') && (selectedTenantId === '1' || selectedTenantId === 'default'))
      ),
    [tenants, selectedTenantId]
  );

  // Parse Personnel CSV/TSV
  const parsedPersonnelResult = useMemo(() => parseDelimitedText(personnelText, 'personnel'), [personnelText]);

  const personnelPreviewList = useMemo<ParsedPersonnelPreview[]>(() => {
    const emailCounts = new Map<string, number>();
    for (const r of parsedPersonnelResult.rows) {
      const em = cleanCell(r.email).toLowerCase();
      if (em) emailCounts.set(em, (emailCounts.get(em) || 0) + 1);
    }

    const seenUids = new Set<string>();
    const list: ParsedPersonnelPreview[] = [];

    for (const r of parsedPersonnelResult.rows) {
      const uid = cleanCell(r.uid || r.id);
      if (!uid || seenUids.has(uid)) continue;
      seenUids.add(uid);

      const fname = cleanCell(r.fname);
      const lname = cleanCell(r.lname);
      const username = cleanCell(r.username) || `user_${uid}`;
      const fullName = cleanCell(r.name) || `${fname} ${lname}`.trim() || username;
      const rawContacts = cleanCell(r.contacts || r.phone);
      const rawIncoming = cleanCell(r.incomingDate);
      let phone = rawContacts.split(/[,;\s]+/).find((s) => s.replace(/\D/g, '').length >= 8) || '';
      let phoneRescuedFromIncomingDate = false;
      if (!phone && /^09\d{9}$/.test(rawIncoming)) {
        phone = rawIncoming;
        phoneRescuedFromIncomingDate = true;
      }
      const email = cleanCell(r.email).toLowerCase();
      const nationalId = cleanCell(r.code || r.shenasname);
      const active = !(cleanCell(r.active) === '0');
      const defaultRole = cleanCell(r.userlevel) === '0' ? 'admin' : 'office_staff';
      const acctype = cleanCell(r.acctype);

      // Auto-match ONLY against existing personnel inside THIS target organization
      // Priority 1: Directus integer `personnel_id` exact match
      const matchedByLegacyId = tenantExistingPersonnel.find(
        (ep) =>
          ep.personnel_id !== null &&
          ep.personnel_id !== undefined &&
          String(ep.personnel_id).trim() === uid
      );
      const normName = normalizeFa(fullName);
      const autoMatchedExisting =
        matchedByLegacyId ||
        tenantExistingPersonnel.find((ep) => {
          if (ep.username && ep.username.trim().toLowerCase() === username.toLowerCase()) return true;
          if (normName && ep.name && normalizeFa(ep.name) === normName) return true;
          return false;
        });

      const rawPass = cleanCell(r.pass || r.password);
      const hasLegacyPass = Boolean(rawPass && rawPass !== '***');

      list.push({
        uid,
        fullName,
        username,
        phone,
        phoneRescuedFromIncomingDate,
        email,
        nationalId,
        active,
        defaultRole,
        acctype,
        raw: r,
        autoMatchedExisting,
        matchedByPersonnelId: Boolean(matchedByLegacyId),
        sharedEmailWarning: Boolean(email && (emailCounts.get(email) || 0) > 1),
        hasLegacyPass,
      });
    }

    return list;
  }, [parsedPersonnelResult.rows, tenantExistingPersonnel]);

  // Effective mapping per UID
  const getEffectiveMapping = (p: ParsedPersonnelPreview): PerformanceMigrationUidMapping => {
    const override = uidMappings[p.uid];
    if (override) return override;
    if (p.autoMatchedExisting) {
      return {
        action: 'map',
        existingPersonnelId: p.autoMatchedExisting.id,
        role: p.defaultRole,
      };
    }
    return {
      action: 'create',
      role: p.defaultRole,
    };
  };

  const uidDisplayNameMap = useMemo(() => {
    const map = new Map<string, { name: string; status: 'create' | 'map' | 'skip' }>();
    // Pre-populate directly from Directus `personnel.personnel_id` in THIS organization
    // so users can even skip Step 1 if all personnel already exist with `personnel_id` filled
    for (const ep of existingWithLegacyId) {
      const key = String(ep.personnel_id).trim();
      if (key) {
        map.set(key, { name: ep.name, status: 'map' });
      }
    }
    for (const p of personnelPreviewList) {
      const m = getEffectiveMapping(p);
      if (m.action === 'map' && m.existingPersonnelId) {
        const existing = tenantExistingPersonnel.find((ep) => String(ep.id) === String(m.existingPersonnelId));
        map.set(p.uid, { name: existing?.name || p.fullName, status: 'map' });
      } else {
        map.set(p.uid, { name: p.fullName, status: m.action });
      }
    }
    return map;
  }, [existingWithLegacyId, personnelPreviewList, uidMappings, tenantExistingPersonnel]);

  // Parse Reports CSV/TSV & compute audit metrics
  const parsedReportsAudit = useMemo(() => {
    const { rows, incompleteStubCount, detectedDelimiter } = parseDelimitedText(reportsText, 'reports');
    let emptyRowsCount = 0;
    let mergedDuplicateCount = 0;
    const unmatchedUidCounts = new Map<string, number>();
    const skippedByUserUidCounts = new Map<string, number>();

    const nonEmptyItems: PreparedReportItem[] = [];

    for (let idx = 0; idx < rows.length; idx++) {
      const r = rows[idx];
      const uid = cleanCell(r.uid);
      const legacyId = cleanCell(r.report_id || r.id || r.ID) || String(idx + 1);
      const keywords = cleanCell(r.keywords);
      const totalReport = cleanCell(r.totalReport);
      const dayofReport = cleanCell(r.dayofReport);
      const insertdate = cleanCell(r.insertdate || r.insertDate);
      const lastUpdate = cleanCell(r.lastUpdate || r.lastupdate);

      const hourly_logs: Array<{ slot: string; activity: string }> = [];
      for (const col of HOURLY_COLUMNS) {
        const val = cleanCell(r[col.key]);
        if (val) {
          hourly_logs.push({ slot: col.label, activity: val });
        }
      }

      const isEmpty = hourly_logs.length === 0 && !totalReport && !keywords;
      if (isEmpty) {
        emptyRowsCount++;
        if (skipEmptyReports) continue;
      }

      nonEmptyItems.push({
        legacy_id: legacyId,
        uid,
        keywords,
        totalReport,
        dayofReport,
        insertdate,
        lastUpdate,
        hourly_logs,
        dedup_key: mergeSameDayReports ? `${uid}:${dayofReport || insertdate.slice(0, 10) || legacyId}` : `legacy:${legacyId}`,
        mergedSourceCount: 1,
      });
    }

    // Optional smart merge of multiple rows for the SAME (uid, day)
    let prepared: PreparedReportItem[] = [];
    if (mergeSameDayReports) {
      const byDayMap = new Map<string, PreparedReportItem>();
      for (const item of nonEmptyItems) {
        const dayKey = item.dayofReport || item.insertdate.slice(0, 10) || `row-${item.legacy_id}`;
        const key = `${item.uid}::${dayKey}`;
        const existing = byDayMap.get(key);
        if (!existing) {
          byDayMap.set(key, {
            ...item,
            dedup_key: `${item.uid}:${dayKey}`,
            hourly_logs: item.hourly_logs.map((h) => ({ ...h })),
          });
        } else {
          mergedDuplicateCount++;
          existing.mergedSourceCount += 1;
          // Merge hourly slots in order
          const slotMap = new Map<string, string>();
          for (const h of existing.hourly_logs) slotMap.set(h.slot, h.activity);
          for (const h of item.hourly_logs) {
            slotMap.set(h.slot, mergeSlotActivity(slotMap.get(h.slot) || '', h.activity));
          }
          existing.hourly_logs = HOURLY_COLUMNS.map((c) => c.label)
            .filter((label) => slotMap.has(label))
            .map((label) => ({ slot: label, activity: slotMap.get(label)! }));

          existing.keywords = mergeSlotActivity(existing.keywords, item.keywords);
          existing.totalReport = mergeSlotActivity(existing.totalReport, item.totalReport);
          // Keep earliest insertdate and latest lastUpdate
          if (item.insertdate && (!existing.insertdate || item.insertdate < existing.insertdate)) {
            existing.insertdate = item.insertdate;
          }
          if (item.lastUpdate && (!existing.lastUpdate || item.lastUpdate > existing.lastUpdate)) {
            existing.lastUpdate = item.lastUpdate;
          }
        }
      }
      prepared = Array.from(byDayMap.values());
    } else {
      prepared = nonEmptyItems;
    }

    // Check UID resolution against personnelPreviewList
    const matchedReady: PreparedReportItem[] = [];
    let minDay = '';
    let maxDay = '';

    for (const item of prepared) {
      const personInfo = uidDisplayNameMap.get(item.uid);
      if (!personInfo) {
        unmatchedUidCounts.set(item.uid, (unmatchedUidCounts.get(item.uid) || 0) + 1);
        continue;
      }
      if (personInfo.status === 'skip') {
        skippedByUserUidCounts.set(item.uid, (skippedByUserUidCounts.get(item.uid) || 0) + 1);
        continue;
      }
      matchedReady.push(item);
      if (item.dayofReport && /^1[34]\d{6}$/.test(item.dayofReport)) {
        if (!minDay || item.dayofReport < minDay) minDay = item.dayofReport;
        if (!maxDay || item.dayofReport > maxDay) maxDay = item.dayofReport;
      }
    }

    return {
      totalRawRows: rows.length,
      incompleteStubCount,
      emptyRowsCount,
      mergedDuplicateCount,
      matchedReady,
      unmatchedUids: Array.from(unmatchedUidCounts.entries()),
      skippedByUserUids: Array.from(skippedByUserUidCounts.entries()),
      minDay,
      maxDay,
      detectedDelimiter,
    };
  }, [reportsText, skipEmptyReports, mergeSameDayReports, uidDisplayNameMap]);

  const filteredPreviewReports = useMemo(() => {
    const q = normalizeFa(previewSearch);
    const list = parsedReportsAudit.matchedReady;
    if (!q) return list.slice(0, 20);
    return list
      .filter((item) => {
        const pName = normalizeFa(uidDisplayNameMap.get(item.uid)?.name || '');
        const dayStr = item.dayofReport || '';
        const text = normalizeFa(
          `${pName} ${item.uid} ${dayStr} ${item.keywords} ${item.totalReport} ${item.hourly_logs.map((h) => h.activity).join(' ')}`
        );
        return text.includes(q);
      })
      .slice(0, 20);
  }, [parsedReportsAudit.matchedReady, previewSearch, uidDisplayNameMap]);

  const handleFileUpload = (file: File, target: 'personnel' | 'reports') => {
    if (!file) return;
    const reader = new FileReader();
    reader.onload = (e) => {
      const content = String(e.target?.result || '');
      if (target === 'personnel') {
        setPersonnelText(content);
        setPersonnelFileName(file.name);
        setUidMappings({});
      } else {
        setReportsText(content);
        setReportsFileName(file.name);
      }
      showToast(`فایل «${file.name}» با موفقیت خوانده شد.`, 'success');
    };
    reader.onerror = () => showToast('خطا در خواندن فایل انتخاب‌شده.', 'error');
    reader.readAsText(file, 'utf-8');
  };

  const handleLoadSample = () => {
    setPersonnelText(SAMPLE_PERSONNEL_TSV);
    setPersonnelFileName('sample_personnel.tsv');
    setReportsText(SAMPLE_REPORTS_TSV);
    setReportsFileName('sample_daily_reports.tsv');
    setUidMappings({});
    showToast('داده‌های نمونه جهت بررسی و تست بارگذاری شد.', 'info');
  };

  const executeImport = async (pilotLimit?: number) => {
    if (!selectedTenantId || selectedTenantId === 'all') {
      showToast('ابتدا سازمان مقصد را به‌صورت دقیق انتخاب کنید.', 'error');
      return;
    }
    if (personnelPreviewList.length === 0 && parsedReportsAudit.matchedReady.length === 0) {
      showToast('هیچ رکورد آماده‌ای برای درون‌ریزی وجود ندارد.', 'error');
      return;
    }

    const reportsToSend = pilotLimit
      ? parsedReportsAudit.matchedReady.slice(0, pilotLimit)
      : parsedReportsAudit.matchedReady;

    // Build final uidMappings object (starting with Directus personnel_id matches in THIS org)
    const finalMappings: Record<string, PerformanceMigrationUidMapping> = {};
    for (const ep of existingWithLegacyId) {
      const key = String(ep.personnel_id).trim();
      if (key) {
        finalMappings[key] = {
          action: 'map',
          existingPersonnelId: ep.id,
        };
      }
    }
    for (const p of personnelPreviewList) {
      finalMappings[p.uid] = getEffectiveMapping(p);
    }

    // When running a 5-report pilot, only send personnel referenced by those 5 reports (or all if no reports)
    const pilotUidSet = pilotLimit ? new Set(reportsToSend.map((r) => r.uid)) : null;
    const personnelToSend = personnelPreviewList
      .filter((p) => !pilotUidSet || pilotUidSet.has(p.uid))
      .map((p) => p.raw);

    setIsRunning(true);
    setProgressPercent(5);
    setLogs([]);
    setLastBatchSummary(null);

    const tenantName = currentTenantObj?.name || `سازمان ${selectedTenantId}`;
    addLog(
      pilotLimit
        ? `آغاز تست سریع (فقط ${toPersianDigits(reportsToSend.length)} گزارش اول) در سازمان «${tenantName}»...`
        : `آغاز درون‌ریزی کامل (${toPersianDigits(personnelToSend.length)} پرسنل و ${toPersianDigits(reportsToSend.length)} گزارش عملکرد) در سازمان «${tenantName}»...`
    );

    const allCreatedReportIds: string[] = [];
    const allCreatedPersonnelIds: string[] = [];
    const allErrors: string[] = [];
    let sumImportedPersonnel = 0;
    let sumCreatedDirectusUsers = 0;
    let sumMatchedExisting = 0;
    let sumImportedReports = 0;
    let sumSkippedDup = 0;
    let sumSkippedUnmatched = 0;

    try {
      // Phase 1: Personnel upsert/mapping strictly inside targetTenantId
      const resolvedMappingsAfterPhase1: Record<string, PerformanceMigrationUidMapping> = { ...finalMappings };

      if (personnelToSend.length > 0) {
        setPhaseText(`مرحله ۱: ثبت و تطبیق ${toPersianDigits(personnelToSend.length)} پرسنل در سازمان «${tenantName}»...`);
        addLog(
          createDirectusUsers
            ? `ارسال ${toPersianDigits(personnelToSend.length)} رکورد پرسنل (همراه با ساخت اکانت ورود Directus و عضویت سازمانی با رمز ستون pass)...`
            : `ارسال ${toPersianDigits(personnelToSend.length)} رکورد پرسنل (فقط جدول پرسنل بدون ساخت اکانت ورود)...`
        );

        const pRes = await importPerformanceReportsMigration({
          tenant_id: selectedTenantId,
          personnelRows: personnelToSend,
          reportRows: [],
          uidMappings: finalMappings,
          create_directus_users: createDirectusUsers,
          fallback_password: fallbackPassword.trim() || undefined,
        });

        sumImportedPersonnel += pRes.importedPersonnelCount || 0;
        sumCreatedDirectusUsers += pRes.createdDirectusUsersCount || 0;
        sumMatchedExisting += pRes.matchedExistingPersonnelCount || 0;
        if (pRes.createdPersonnelIds?.length) allCreatedPersonnelIds.push(...pRes.createdPersonnelIds);
        if (pRes.errors?.length) allErrors.push(...pRes.errors);

        // Lock resolved IDs into uidMappings for subsequent report chunks
        if (pRes.resolvedUidMap) {
          for (const [uid, info] of Object.entries(pRes.resolvedUidMap)) {
            resolvedMappingsAfterPhase1[uid] = {
              action: 'map',
              existingPersonnelId: info.id,
            };
          }
        }

        addLog(
          `پرسنل انجام شد: ${toPersianDigits(sumImportedPersonnel)} همکار جدید (${toPersianDigits(sumCreatedDirectusUsers)} اکانت ورود Directus) ساخته شد و ${toPersianDigits(sumMatchedExisting)} نفر به همکاران موجود همین سازمان متصل شدند.`
        );
      }

      setProgressPercent(20);

      // Phase 2: Reports in safe chunks of 200
      const CHUNK_SIZE = 200;
      const totalChunks = Math.ceil(reportsToSend.length / CHUNK_SIZE);

      for (let i = 0; i < totalChunks; i++) {
        const start = i * CHUNK_SIZE;
        const end = Math.min(start + CHUNK_SIZE, reportsToSend.length);
        const chunk = reportsToSend.slice(start, end).map((item) => ({
          legacy_id: item.legacy_id,
          uid: item.uid,
          keywords: item.keywords,
          totalReport: item.totalReport,
          dayofReport: item.dayofReport,
          insertdate: item.insertdate,
          lastUpdate: item.lastUpdate,
          hourly_logs: item.hourly_logs,
          dedup_key: item.dedup_key,
        }));

        const pct = Math.round(20 + ((i + 1) / Math.max(1, totalChunks)) * 78);
        setProgressPercent(pct);
        setPhaseText(
          `مرحله ۲: ثبت گزارش‌های عملکرد (بسته ${toPersianDigits(i + 1)} از ${toPersianDigits(totalChunks)}: رکورد ${toPersianDigits(start + 1)} تا ${toPersianDigits(end)})...`
        );

        const rRes = await importPerformanceReportsMigration({
          tenant_id: selectedTenantId,
          personnelRows: [],
          reportRows: chunk,
          uidMappings: resolvedMappingsAfterPhase1,
        });

        sumImportedReports += rRes.importedReportsCount || 0;
        sumSkippedDup += rRes.skippedDuplicateCount || 0;
        sumSkippedUnmatched += rRes.skippedUnmatchedCount || 0;
        if (rRes.createdReportIds?.length) allCreatedReportIds.push(...rRes.createdReportIds);
        if (rRes.errors?.length) allErrors.push(...rRes.errors);

        addLog(
          `بسته ${toPersianDigits(i + 1)}/${toPersianDigits(totalChunks)}: ${toPersianDigits(rRes.importedReportsCount || 0)} گزارش ثبت شد${rRes.skippedDuplicateCount ? ` (${toPersianDigits(rRes.skippedDuplicateCount)} تکراری رد شد)` : ''}.`
        );
      }

      setProgressPercent(100);
      setPhaseText('درون‌ریزی گزارش‌های عملکرد با موفقیت به پایان رسید.');
      addLog(
        `پایان عملیات: ${toPersianDigits(sumImportedPersonnel)} پرسنل جدید و ${toPersianDigits(sumImportedReports)} گزارش عملکرد در سازمان «${tenantName}» ثبت شد.`
      );

      setLastBatchSummary({
        isPilot: Boolean(pilotLimit),
        tenantId: selectedTenantId,
        tenantName,
        importedPersonnelCount: sumImportedPersonnel,
        createdDirectusUsersCount: sumCreatedDirectusUsers,
        matchedExistingPersonnelCount: sumMatchedExisting,
        importedReportsCount: sumImportedReports,
        skippedDuplicateCount: sumSkippedDup,
        skippedUnmatchedCount: sumSkippedUnmatched,
        createdReportIds: allCreatedReportIds,
        createdPersonnelIds: allCreatedPersonnelIds,
        errors: allErrors,
      });

      showToast(
        pilotLimit
          ? `تست سریع انجام شد: ${toPersianDigits(sumImportedReports)} گزارش در سازمان «${tenantName}» ثبت شد. می‌توانید نتیجه را در بخش گزارش عملکرد بررسی کنید.`
          : `درون‌ریزی کامل با موفقیت انجام شد: ${toPersianDigits(sumImportedPersonnel)} پرسنل و ${toPersianDigits(sumImportedReports)} گزارش ثبت شد.`,
        allErrors.length > 0 ? 'info' : 'success'
      );

      await onRefreshData();
    } catch (err: any) {
      addLog(`خطا در فرآیند درون‌ریزی: ${err?.message || 'خطای ناشناخته'}`);
      showToast(err?.message || 'خطا در اجرای درون‌ریزی', 'error');
    } finally {
      setIsRunning(false);
    }
  };

  const handleRollbackBatch = async (includeCreatedPersonnel: boolean) => {
    if (!lastBatchSummary) return;
    setIsRollingBack(true);
    try {
      const res = await rollbackPerformanceReportsMigration({
        tenant_id: lastBatchSummary.tenantId,
        reportIds: lastBatchSummary.createdReportIds,
        personnelIds: includeCreatedPersonnel ? lastBatchSummary.createdPersonnelIds : [],
      });
      addLog(res.message);
      showToast(res.message, res.errors?.length ? 'info' : 'success');
      setLastBatchSummary(null);
      await onRefreshData();
    } catch (err: any) {
      showToast(err?.message || 'خطا در بازگردانی بسته ایمپورت', 'error');
    } finally {
      setIsRollingBack(false);
    }
  };

  const personnelCreateCount = personnelPreviewList.filter((p) => getEffectiveMapping(p).action === 'create').length;
  const personnelMapCount = personnelPreviewList.filter((p) => getEffectiveMapping(p).action === 'map').length;
  const personnelSkipCount = personnelPreviewList.filter((p) => getEffectiveMapping(p).action === 'skip').length;

  return (
    <div className="space-y-5">
      {/* Strict Target Organization Lock Banner */}
      <div className="p-4 rounded-2xl bg-emerald-50/70 dark:bg-[#141f18] border border-emerald-200 dark:border-[#1DB954]/30 flex flex-col md:flex-row md:items-center justify-between gap-3">
        <div className="flex items-start gap-3">
          <div className="w-10 h-10 rounded-xl bg-emerald-600 dark:bg-[#1DB954] text-white dark:text-black flex items-center justify-center shrink-0">
            <Building2 className="w-5 h-5" />
          </div>
          <div>
            <div className="text-xs font-bold text-emerald-800 dark:text-[#1DB954]">
              سازمان مقصد ایمپورت (ایزولاسیون کامل داده‌ها)
            </div>
            <div className="text-sm font-black text-slate-900 dark:text-white mt-0.5">
              {currentTenantObj ? currentTenantObj.name : 'لطفاً سازمان مقصد را انتخاب کنید'}
            </div>
            <p className="text-[11px] text-slate-600 dark:text-[#A7A7A7] mt-0.5">
              تمامی پرسنل و گزارش‌ها با شناسه اختصاصی همین سازمان ثبت می‌شوند و هیچ تداخلی با کدهای uid مشابه در سایر سازمان‌ها نخواهند داشت.
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2 shrink-0 flex-wrap">
          <select
            value={selectedTenantId}
            onChange={(e) => {
              setSelectedTenantId(e.target.value);
              setUidMappings({});
            }}
            className="h-9 px-3 rounded-xl bg-white dark:bg-[#1E1E1E] border border-slate-300 dark:border-[#333] text-xs font-bold text-slate-900 dark:text-white focus:outline-none focus:border-[#1DB954]"
          >
            {!selectedTenantId && <option value="">— انتخاب سازمان مقصد —</option>}
            {tenants.map((t) => (
              <option key={t.id} value={t.id}>
                {t.name}
              </option>
            ))}
          </select>

          <button
            type="button"
            onClick={handleLoadSample}
            className="h-9 px-3 rounded-xl bg-white dark:bg-[#222] hover:bg-slate-100 dark:hover:bg-[#2c2c2c] border border-slate-200 dark:border-[#383838] text-xs font-bold text-slate-700 dark:text-[#ccc] flex items-center gap-1.5 cursor-pointer transition-colors"
          >
            <Sparkles className="w-3.5 h-3.5 text-[#1DB954]" />
            <span>نمونه تستی</span>
          </button>
        </div>
      </div>

      {/* 3-Step Navigation Bar */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
        {[
          {
            num: 1 as const,
            title: 'گام ۱: فایل پرسنل و تطبیق uid',
            subtitle:
              personnelPreviewList.length > 0
                ? `${toPersianDigits(personnelPreviewList.length)} پرسنل از فایل شناسایی شد`
                : existingWithLegacyId.length > 0
                ? `${toPersianDigits(existingWithLegacyId.length)} همکار با personnel_id آماده تطبیق`
                : 'آپلود خروجی جدول کاربران',
            icon: Users,
          },
          {
            num: 2 as const,
            title: 'گام ۲: فایل گزارش عملکرد و بازبینی',
            subtitle:
              parsedReportsAudit.totalRawRows > 0
                ? `${toPersianDigits(parsedReportsAudit.matchedReady.length)} گزارش آماده ثبت`
                : 'آپلود خروجی گزارش‌های ساعتی',
            icon: ClipboardCheck,
          },
          {
            num: 3 as const,
            title: 'گام ۳: تست ۵تایی، اجرا و بازگردانی',
            subtitle: 'بررسی نهایی و درون‌ریزی امن',
            icon: ShieldCheck,
          },
        ].map((s) => {
          const Icon = s.icon;
          const isActive = step === s.num;
          const isDone = step > s.num;
          return (
            <button
              key={s.num}
              type="button"
              onClick={() => setStep(s.num)}
              className={`p-3.5 rounded-xl border text-right transition-all cursor-pointer flex items-center gap-3 ${
                isActive
                  ? 'bg-emerald-50 dark:bg-[#1DB954]/10 border-emerald-500 dark:border-[#1DB954] text-slate-900 dark:text-white'
                  : isDone
                  ? 'bg-slate-100 dark:bg-[#1e1e1e] border-slate-300 dark:border-[#333] text-slate-700 dark:text-[#bbb]'
                  : 'bg-white dark:bg-[#161616] border-slate-200 dark:border-[#262626] text-slate-500 dark:text-[#888]'
              }`}
            >
              <div
                className={`w-9 h-9 rounded-lg flex items-center justify-center shrink-0 ${
                  isActive
                    ? 'bg-emerald-600 dark:bg-[#1DB954] text-white dark:text-black'
                    : isDone
                    ? 'bg-emerald-500/20 text-emerald-600 dark:text-[#1DB954]'
                    : 'bg-slate-100 dark:bg-[#242424] text-slate-400'
                }`}
              >
                <Icon className="w-4 h-4" />
              </div>
              <div className="min-w-0">
                <div className="text-xs font-extrabold truncate">{s.title}</div>
                <div className="text-[11px] opacity-80 truncate mt-0.5">{s.subtitle}</div>
              </div>
            </button>
          );
        })}
      </div>

      {/* ===================== STEP 1: PERSONNEL ===================== */}
      {step === 1 && (
        <div className="bg-white dark:bg-[#181818] border border-slate-200 dark:border-[#282828] rounded-2xl p-5 sm:p-6 space-y-5">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <h2 className="text-base font-extrabold text-slate-900 dark:text-white flex items-center gap-2">
                <Users className="w-5 h-5 text-[#1DB954]" />
                <span>بارگذاری فایل پرسنل (جدول کاربران با ستون uid)</span>
              </h2>
              <p className="text-xs text-slate-500 dark:text-[#A7A7A7] mt-1">
                فایل CSV یا TSV خروجی دیتابیس پرسنل را انتخاب کنید تا هر کد <code className="font-mono text-emerald-600 dark:text-[#1DB954]">uid</code> در همین سازمان ثبت یا تطبیق داده شود. اکانت ورود دایرکتوس (<code className="font-mono">directus_users</code>) و عضویت سازمانی با رمز عبور ستون <code className="font-mono">pass</code> به‌صورت امن و خودکار ساخته می‌شود.
              </p>
            </div>

            <label className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-[#1DB954] hover:bg-[#1ed760] text-black font-extrabold text-xs cursor-pointer transition-colors shrink-0">
              <UploadCloud className="w-4 h-4" />
              <span>{personnelFileName ? `فایل: ${personnelFileName}` : 'انتخاب فایل پرسنل (.csv / .tsv)'}</span>
              <input
                type="file"
                accept=".csv,.tsv,.txt"
                className="hidden"
                onChange={(e) => e.target.files?.[0] && handleFileUpload(e.target.files[0], 'personnel')}
              />
            </label>
          </div>

          {existingWithLegacyId.length > 0 && (
            <div className="p-3.5 rounded-xl bg-sky-50 dark:bg-sky-500/10 border border-sky-200 dark:border-sky-500/30 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 text-xs">
              <div className="text-sky-900 dark:text-sky-200">
                <strong className="font-extrabold">
                  {toPersianDigits(existingWithLegacyId.length)} همکار در این سازمان دارای فیلد <span className="font-mono">personnel_id</span> در دایرکتوس هستند.
                </strong>
                <span className="block text-[11px] opacity-85 mt-0.5">
                  اگر همه پرسنل از قبل در دایرکتوس تعریف شده و کد عددی آن‌ها در ستون <span className="font-mono">personnel_id</span> ثبت شده است، می‌توانید بدون آپلود فایل پرسنل مستقیم به گام ۲ بروید (یا فایل پرسنل را برای افزودن افراد جدید و تکمیل کدها بارگذاری کنید).
                </span>
              </div>
              <button
                type="button"
                onClick={() => setStep(2)}
                className="px-3.5 py-2 rounded-lg bg-sky-600 hover:bg-sky-700 text-white font-bold text-[11px] shrink-0 cursor-pointer transition-colors"
              >
                رفتن مستقیم به گام ۲ (فقط گزارش‌ها)
              </button>
            </div>
          )}

          <textarea
            value={personnelText}
            onChange={(e) => {
              setPersonnelText(e.target.value);
              setUidMappings({});
            }}
            rows={5}
            dir="ltr"
            placeholder="یا محتوای خروجی جدول پرسنل (دارای ستون uid، pass، fname، lname، username، contacts، email...) را مستقیماً اینجا Paste کنید..."
            className="w-full p-3.5 rounded-xl bg-slate-50 dark:bg-[#121212] border border-slate-300 dark:border-[#2e2e2e] text-xs font-mono text-slate-900 dark:text-[#ddd] focus:outline-none focus:border-[#1DB954]"
          />

          {/* Automatic Directus User & Password Provisioning Options */}
          <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-[#141414] border border-slate-200 dark:border-[#2a2a2a] flex flex-col md:flex-row md:items-center justify-between gap-3">
            <label className="flex items-start gap-2.5 cursor-pointer">
              <input
                type="checkbox"
                checked={createDirectusUsers}
                onChange={(e) => setCreateDirectusUsers(e.target.checked)}
                className="mt-0.5 accent-[#1DB954]"
              />
              <div>
                <div className="text-xs font-bold text-slate-900 dark:text-white">
                  ساخت خودکار حساب کاربری ورود (Directus User) و عضویت سازمانی با رمز ستون <code className="font-mono text-emerald-600 dark:text-[#1DB954]">pass</code>
                </div>
                <div className="text-[11px] text-slate-500 dark:text-[#999] mt-0.5">
                  همکاران جدید بلافاصله می‌توانند با نام کاربری (<code className="font-mono">username</code>) یا موبایل و رمز ستون <code className="font-mono">pass</code> وارد سامانه شوند. در صورت ایمیل تکراری، ایمیل ورود اختصاصی برای نفر دوم تولید می‌شود تا تداخلی پیش نیاید.
                </div>
              </div>
            </label>

            {createDirectusUsers && (
              <div className="shrink-0 w-full md:w-56">
                <label className="block text-[10px] font-bold text-slate-500 dark:text-[#999] mb-1">
                  رمز جایگزین (فقط اگر pass خالی بود)
                </label>
                <input
                  type="password"
                  value={fallbackPassword}
                  onChange={(e) => setFallbackPassword(e.target.value)}
                  placeholder="اختیاری (در غیر اینصورت تصادفی)"
                  className="w-full h-8 px-2.5 rounded-lg bg-white dark:bg-[#1E1E1E] border border-slate-300 dark:border-[#333] text-xs text-slate-900 dark:text-white focus:outline-none focus:border-[#1DB954]"
                />
              </div>
            )}
          </div>

          {personnelPreviewList.length > 0 && (
            <div className="space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-2 text-xs">
                  <span className="px-2.5 py-1 rounded-lg bg-emerald-500/15 text-emerald-700 dark:text-[#1DB954] font-bold">
                    ایجاد جدید: {toPersianDigits(personnelCreateCount)} نفر
                  </span>
                  <span className="px-2.5 py-1 rounded-lg bg-sky-500/15 text-sky-700 dark:text-sky-400 font-bold">
                    اتصال به موجود همین سازمان: {toPersianDigits(personnelMapCount)} نفر
                  </span>
                  {personnelSkipCount > 0 && (
                    <span className="px-2.5 py-1 rounded-lg bg-slate-200 dark:bg-[#2a2a2a] text-slate-600 dark:text-[#aaa] font-bold">
                      نادیده‌گرفته شده: {toPersianDigits(personnelSkipCount)} نفر
                    </span>
                  )}
                </div>
                <span className="text-[11px] text-slate-500 dark:text-[#888]">
                  می‌توانید برای هر ردیف انتخاب کنید ساخته شود، به همکار موجود متصل شود یا نادیده گرفته شود.
                </span>
              </div>

              <div className="overflow-x-auto rounded-xl border border-slate-200 dark:border-[#2a2a2a]">
                <table className="w-full text-right text-xs">
                  <thead className="bg-slate-100 dark:bg-[#141414] text-slate-600 dark:text-[#A7A7A7] border-b border-slate-200 dark:border-[#282828]">
                    <tr>
                      <th className="py-2.5 px-3 font-bold">UID</th>
                      <th className="py-2.5 px-3 font-bold">نام و نام خانوادگی</th>
                      <th className="py-2.5 px-3 font-bold">نام کاربری</th>
                      <th className="py-2.5 px-3 font-bold">موبایل / ایمیل</th>
                      <th className="py-2.5 px-3 font-bold">عملیات در همین سازمان</th>
                      <th className="py-2.5 px-3 font-bold">نقش / همکار مقصد</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200 dark:divide-[#242424]">
                    {personnelPreviewList.map((p) => {
                      const m = getEffectiveMapping(p);
                      return (
                        <tr
                          key={p.uid}
                          className={`${
                            m.action === 'skip'
                              ? 'opacity-50 bg-slate-50 dark:bg-[#121212]'
                              : 'bg-white dark:bg-[#181818]'
                          }`}
                        >
                          <td className="py-2.5 px-3 font-mono font-bold text-emerald-700 dark:text-[#1DB954]">
                            {p.uid}
                          </td>
                          <td className="py-2.5 px-3">
                            <div className="font-bold text-slate-900 dark:text-white flex items-center gap-1.5 flex-wrap">
                              <span>{p.fullName}</span>
                              {p.matchedByPersonnelId && (
                                <span className="px-1.5 py-0.5 rounded bg-emerald-500/15 text-emerald-700 dark:text-[#1DB954] text-[10px] font-bold">
                                  تطبیق مستقیم با personnel_id
                                </span>
                              )}
                            </div>
                            {p.acctype && (
                              <div className="text-[10px] text-slate-400 font-mono">{p.acctype}</div>
                            )}
                          </td>
                          <td className="py-2.5 px-3 font-mono text-slate-600 dark:text-[#bbb]" dir="ltr">
                            <div>{p.username}</div>
                            {m.action === 'create' && createDirectusUsers && (
                              <span
                                className={`text-[10px] font-sans inline-block mt-0.5 ${
                                  p.hasLegacyPass
                                    ? 'text-emerald-600 dark:text-[#1DB954]'
                                    : 'text-amber-600 dark:text-amber-400'
                                }`}
                                dir="rtl"
                              >
                                {p.hasLegacyPass ? 'رمز ستون pass آماده ست شدن ✓' : 'بدون pass (رمز جایگزین/تصادفی)'}
                              </span>
                            )}
                          </td>
                          <td className="py-2.5 px-3">
                            <div className="font-mono text-[11px] text-slate-700 dark:text-[#ccc]" dir="ltr">
                              {p.phone || '—'}
                            </div>
                            {p.phoneRescuedFromIncomingDate && (
                              <span className="text-[10px] text-amber-600 dark:text-amber-400">
                                استخراج خودکار از ستون incomingDate
                              </span>
                            )}
                            {p.email && (
                              <div className="text-[10px] text-slate-400 font-mono truncate max-w-[180px]" dir="ltr">
                                {p.email}
                              </div>
                            )}
                            {p.sharedEmailWarning && (
                              <span className="text-[10px] text-amber-600 dark:text-amber-400 block">
                                ایمیل مشترک (برای اکانت دوم ایمیل ورود یکتا ساخته می‌شود)
                              </span>
                            )}
                          </td>
                          <td className="py-2.5 px-3">
                            <select
                              value={m.action}
                              onChange={(e) => {
                                const nextAction = e.target.value as 'create' | 'map' | 'skip';
                                setUidMappings((prev) => ({
                                  ...prev,
                                  [p.uid]: {
                                    action: nextAction,
                                    existingPersonnelId:
                                      nextAction === 'map'
                                        ? m.existingPersonnelId || tenantExistingPersonnel[0]?.id
                                        : undefined,
                                    role: m.role || p.defaultRole,
                                  },
                                }));
                              }}
                              className="h-8 px-2 rounded-lg bg-slate-50 dark:bg-[#222] border border-slate-300 dark:border-[#333] text-[11px] font-bold text-slate-900 dark:text-white"
                            >
                              <option value="create">ساخت همکار جدید</option>
                              {tenantExistingPersonnel.length > 0 && (
                                <option value="map">اتصال به همکار موجود</option>
                              )}
                              <option value="skip">نادیده گرفتن (عدم ورود)</option>
                            </select>
                          </td>
                          <td className="py-2.5 px-3">
                            {m.action === 'map' ? (
                              <select
                                value={m.existingPersonnelId || ''}
                                onChange={(e) =>
                                  setUidMappings((prev) => ({
                                    ...prev,
                                    [p.uid]: { ...m, action: 'map', existingPersonnelId: e.target.value },
                                  }))
                                }
                                className="h-8 px-2 rounded-lg bg-sky-50 dark:bg-sky-500/10 border border-sky-300 dark:border-sky-500/30 text-[11px] font-bold text-sky-900 dark:text-sky-300 max-w-[180px]"
                              >
                                {tenantExistingPersonnel.map((ep) => (
                                  <option key={ep.id} value={ep.id}>
                                    {ep.name}
                                    {ep.personnel_id !== null && ep.personnel_id !== undefined
                                      ? ` (کد: ${ep.personnel_id})`
                                      : ep.username
                                      ? ` (${ep.username})`
                                      : ''}
                                  </option>
                                ))}
                              </select>
                            ) : m.action === 'create' ? (
                              <select
                                value={m.role || p.defaultRole}
                                onChange={(e) =>
                                  setUidMappings((prev) => ({
                                    ...prev,
                                    [p.uid]: { ...m, action: 'create', role: e.target.value },
                                  }))
                                }
                                className="h-8 px-2 rounded-lg bg-slate-50 dark:bg-[#222] border border-slate-300 dark:border-[#333] text-[11px] text-slate-800 dark:text-[#ddd]"
                              >
                                {ROLE_OPTIONS.map((ro) => (
                                  <option key={ro.value} value={ro.value}>
                                    {ro.label}
                                  </option>
                                ))}
                              </select>
                            ) : (
                              <span className="text-[11px] text-slate-400">گزارش‌های این uid وارد نمی‌شود</span>
                            )}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          <div className="flex justify-end pt-2">
            <button
              type="button"
              onClick={() => setStep(2)}
              disabled={personnelPreviewList.length === 0 && existingWithLegacyId.length === 0}
              className="px-5 py-2.5 rounded-xl bg-[#1DB954] hover:bg-[#1ed760] text-black font-extrabold text-xs flex items-center gap-2 disabled:opacity-40 cursor-pointer transition-colors"
            >
              <span>ادامه به گام ۲: فایل گزارش عملکرد</span>
              <ArrowLeft className="w-4 h-4" />
            </button>
          </div>
        </div>
      )}

      {/* ===================== STEP 2: REPORTS & AUDIT ===================== */}
      {step === 2 && (
        <div className="bg-white dark:bg-[#181818] border border-slate-200 dark:border-[#282828] rounded-2xl p-5 sm:p-6 space-y-5">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <h2 className="text-base font-extrabold text-slate-900 dark:text-white flex items-center gap-2">
                <FileSpreadsheet className="w-5 h-5 text-[#1DB954]" />
                <span>بارگذاری فایل گزارش‌های عملکرد روزانه (ساعت‌به‌ساعت)</span>
              </h2>
              <p className="text-xs text-slate-500 dark:text-[#A7A7A7] mt-1">
                پیشنهاد مهم: فایل خروجی <code className="font-mono">.csv</code> یا <code className="font-mono">.tsv</code> گرفته‌شده مستقیم از دیتابیس (با کوتیشن استاندارد برای متن‌های چندخطی) را آپلود کنید تا تمام بازه‌های ساعتی <code className="font-mono">h7to8</code> تا <code className="font-mono">h23to24</code> بدون هیچ شکستگی خوانده شوند.
              </p>
            </div>

            <label className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-[#1DB954] hover:bg-[#1ed760] text-black font-extrabold text-xs cursor-pointer transition-colors shrink-0">
              <UploadCloud className="w-4 h-4" />
              <span>{reportsFileName ? `فایل: ${reportsFileName}` : 'انتخاب فایل گزارش‌ها (.csv / .tsv)'}</span>
              <input
                type="file"
                accept=".csv,.tsv,.txt"
                className="hidden"
                onChange={(e) => e.target.files?.[0] && handleFileUpload(e.target.files[0], 'reports')}
              />
            </label>
          </div>

          <textarea
            value={reportsText}
            onChange={(e) => setReportsText(e.target.value)}
            rows={5}
            dir="ltr"
            placeholder="یا محتوای خروجی جدول گزارش عملکرد را اینجا Paste کنید..."
            className="w-full p-3.5 rounded-xl bg-slate-50 dark:bg-[#121212] border border-slate-300 dark:border-[#2e2e2e] text-xs font-mono text-slate-900 dark:text-[#ddd] focus:outline-none focus:border-[#1DB954]"
          />

          {/* Smart Cleaning Options */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            <label className="flex items-start gap-2.5 p-3.5 rounded-xl bg-slate-50 dark:bg-[#141414] border border-slate-200 dark:border-[#2a2a2a] cursor-pointer">
              <input
                type="checkbox"
                checked={skipEmptyReports}
                onChange={(e) => setSkipEmptyReports(e.target.checked)}
                className="mt-0.5 accent-[#1DB954] w-4 h-4"
              />
              <div className="text-xs">
                <div className="font-bold text-slate-900 dark:text-white">حذف خودکار گزارش‌های کاملاً خالی</div>
                <div className="text-[11px] text-slate-500 dark:text-[#999] mt-0.5">
                  ردیف‌هایی که هیچ متن ساعتی، گزارش کل یا کلمه کلیدی ندارند (مانند رکوردهای خالی) وارد دیتابیس نمی‌شوند.
                </div>
              </div>
            </label>

            <label className="flex items-start gap-2.5 p-3.5 rounded-xl bg-slate-50 dark:bg-[#141414] border border-slate-200 dark:border-[#2a2a2a] cursor-pointer">
              <input
                type="checkbox"
                checked={mergeSameDayReports}
                onChange={(e) => setMergeSameDayReports(e.target.checked)}
                className="mt-0.5 accent-[#1DB954] w-4 h-4"
              />
              <div className="text-xs">
                <div className="font-bold text-slate-900 dark:text-white">ادغام هوشمند گزارش‌های هم‌روز یک پرسنل</div>
                <div className="text-[11px] text-slate-500 dark:text-[#999] mt-0.5">
                  اگر یک کارمند در یک روز چند بار رکورد ثبت کرده باشد، بازه‌های ساعتی بدون تکرار متن در یک گزارش روزانه ادغام می‌شوند.
                </div>
              </div>
            </label>
          </div>

          {/* Audit Summary Cards */}
          {parsedReportsAudit.totalRawRows > 0 && (
            <div className="space-y-4">
              <div className="grid grid-cols-2 sm:grid-cols-5 gap-2.5">
                <div className="p-3 rounded-xl bg-slate-50 dark:bg-[#141414] border border-slate-200 dark:border-[#262626]">
                  <div className="text-[11px] text-slate-500 dark:text-[#999]">کل ردیف‌های خوانده‌شده</div>
                  <div className="text-lg font-black text-slate-900 dark:text-white font-mono mt-0.5">
                    {toPersianDigits(parsedReportsAudit.totalRawRows)}
                  </div>
                </div>
                <div className="p-3 rounded-xl bg-emerald-50 dark:bg-[#1DB954]/10 border border-emerald-200 dark:border-[#1DB954]/30">
                  <div className="text-[11px] text-emerald-700 dark:text-[#1DB954]">آماده ثبت نهایی</div>
                  <div className="text-lg font-black text-emerald-700 dark:text-[#1DB954] font-mono mt-0.5">
                    {toPersianDigits(parsedReportsAudit.matchedReady.length)}
                  </div>
                </div>
                <div className="p-3 rounded-xl bg-slate-50 dark:bg-[#141414] border border-slate-200 dark:border-[#262626]">
                  <div className="text-[11px] text-slate-500 dark:text-[#999]">گزارش‌های خالی حذف‌شده</div>
                  <div className="text-lg font-black text-amber-600 dark:text-amber-400 font-mono mt-0.5">
                    {toPersianDigits(parsedReportsAudit.emptyRowsCount)}
                  </div>
                </div>
                <div className="p-3 rounded-xl bg-slate-50 dark:bg-[#141414] border border-slate-200 dark:border-[#262626]">
                  <div className="text-[11px] text-slate-500 dark:text-[#999]">ردیف‌های هم‌روز ادغام‌شده</div>
                  <div className="text-lg font-black text-sky-600 dark:text-sky-400 font-mono mt-0.5">
                    {toPersianDigits(parsedReportsAudit.mergedDuplicateCount)}
                  </div>
                </div>
                <div className="p-3 rounded-xl bg-slate-50 dark:bg-[#141414] border border-slate-200 dark:border-[#262626]">
                  <div className="text-[11px] text-slate-500 dark:text-[#999]">بازه تاریخی شمسی</div>
                  <div className="text-xs font-black text-slate-800 dark:text-white font-mono mt-1.5">
                    {parsedReportsAudit.minDay
                      ? `${formatJalaliCompact(parsedReportsAudit.minDay)} تا ${formatJalaliCompact(parsedReportsAudit.maxDay)}`
                      : '—'}
                  </div>
                </div>
              </div>

              {/* Unmatched UIDs Warning */}
              {parsedReportsAudit.unmatchedUids.length > 0 && (
                <div className="p-3.5 rounded-xl bg-rose-50 dark:bg-rose-500/10 border border-rose-200 dark:border-rose-500/30 flex items-start gap-2.5 text-xs text-rose-700 dark:text-rose-300">
                  <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                  <div className="space-y-1">
                    <div className="font-bold">
                      هشدار: کدهای uid زیر در فایل گزارش وجود دارند اما در فایل پرسنل گام ۱ پیدا نشدند (گزارش‌هایشان وارد نخواهد شد):
                    </div>
                    <div className="flex flex-wrap gap-1.5">
                      {parsedReportsAudit.unmatchedUids.map(([uid, cnt]) => (
                        <span
                          key={uid}
                          className="px-2 py-0.5 rounded bg-rose-100 dark:bg-rose-500/20 font-mono font-bold"
                        >
                          uid={uid} ({toPersianDigits(cnt)} گزارش)
                        </span>
                      ))}
                    </div>
                  </div>
                </div>
              )}

              {parsedReportsAudit.incompleteStubCount > 0 && (
                <div className="p-3 rounded-xl bg-amber-50 dark:bg-amber-500/10 border border-amber-200 dark:border-amber-500/30 text-xs text-amber-800 dark:text-amber-300 flex items-center gap-2">
                  <Info className="w-4 h-4 shrink-0" />
                  <span>
                    {toPersianDigits(parsedReportsAudit.incompleteStubCount)} ردیف ناقص (فاقد uid معتبر، مانند شماره ردیف خالی در انتهای فایل) به‌صورت خودکار نادیده گرفته شد.
                  </span>
                </div>
              )}

              {/* Live Expandable Preview of Parsed Reports */}
              <div className="space-y-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h3 className="text-xs font-extrabold text-slate-900 dark:text-white">
                    پیش‌نمایش دقیق گزارش‌های پردازش‌شده (نمایش حداکثر ۲۰ مورد اول — قبل از ذخیره در دیتابیس)
                  </h3>
                  <div className="relative w-60">
                    <Search className="w-3.5 h-3.5 text-slate-400 absolute right-2.5 top-2.5" />
                    <input
                      type="text"
                      value={previewSearch}
                      onChange={(e) => setPreviewSearch(e.target.value)}
                      placeholder="جستجو بر اساس نام یا متن..."
                      className="w-full pr-8 pl-2.5 py-1.5 rounded-lg bg-slate-50 dark:bg-[#121212] border border-slate-200 dark:border-[#333] text-xs text-slate-900 dark:text-white focus:outline-none focus:border-[#1DB954]"
                    />
                  </div>
                </div>

                <div className="space-y-2 max-h-[380px] overflow-y-auto pl-1">
                  {filteredPreviewReports.map((item) => {
                    const personName = uidDisplayNameMap.get(item.uid)?.name || `UID ${item.uid}`;
                    const isExp = expandedPreviewKey === item.dedup_key;
                    return (
                      <div
                        key={item.dedup_key}
                        className="rounded-xl border border-slate-200 dark:border-[#2a2a2a] bg-slate-50/70 dark:bg-[#141414] overflow-hidden"
                      >
                        <button
                          type="button"
                          onClick={() => setExpandedPreviewKey(isExp ? null : item.dedup_key)}
                          className="w-full px-3.5 py-2.5 flex items-center justify-between gap-2 text-right cursor-pointer hover:bg-slate-100/70 dark:hover:bg-[#1b1b1b]"
                        >
                          <div className="flex items-center gap-2.5 flex-wrap text-xs">
                            <span className="font-extrabold text-slate-900 dark:text-white">{personName}</span>
                            <span className="font-mono text-[10px] px-1.5 py-0.5 rounded bg-slate-200 dark:bg-[#262626] text-slate-600 dark:text-[#aaa]">
                              uid: {item.uid}
                            </span>
                            <span className="font-mono text-[11px] px-2 py-0.5 rounded-full bg-emerald-500/15 text-emerald-700 dark:text-[#1DB954] font-bold">
                              {formatJalaliCompact(item.dayofReport)}
                            </span>
                            <span className="text-[11px] text-slate-500 dark:text-[#999] flex items-center gap-1">
                              <Clock className="w-3 h-3" />
                              {toPersianDigits(item.hourly_logs.length)} بازه ساعتی
                            </span>
                            {item.mergedSourceCount > 1 && (
                              <span className="text-[10px] px-1.5 py-0.5 rounded bg-sky-500/15 text-sky-600 dark:text-sky-400 font-bold">
                                ادغام {toPersianDigits(item.mergedSourceCount)} ردیف
                              </span>
                            )}
                          </div>
                          {isExp ? (
                            <ChevronUp className="w-4 h-4 text-slate-400 shrink-0" />
                          ) : (
                            <ChevronDown className="w-4 h-4 text-slate-400 shrink-0" />
                          )}
                        </button>

                        {isExp && (
                          <div className="p-3.5 pt-2 border-t border-slate-200 dark:border-[#242424] space-y-2.5 bg-white dark:bg-[#181818]">
                            {item.hourly_logs.length > 0 && (
                              <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
                                {item.hourly_logs.map((h, i) => (
                                  <div
                                    key={i}
                                    className="p-2.5 rounded-lg bg-slate-50 dark:bg-[#121212] border border-slate-200 dark:border-[#282828]"
                                  >
                                    <div className="text-[10px] font-bold text-emerald-700 dark:text-[#1DB954] mb-1">
                                      {h.slot}
                                    </div>
                                    <div className="text-[11px] text-slate-700 dark:text-[#ddd] whitespace-pre-wrap leading-relaxed">
                                      {h.activity}
                                    </div>
                                  </div>
                                ))}
                              </div>
                            )}
                            {(item.totalReport || item.keywords) && (
                              <div className="text-[11px] text-slate-600 dark:text-[#bbb] bg-slate-50 dark:bg-[#121212] p-2.5 rounded-lg border border-slate-200 dark:border-[#282828] whitespace-pre-wrap">
                                {item.totalReport && <div>{item.totalReport}</div>}
                                {item.keywords && (
                                  <div className="text-emerald-700 dark:text-[#1DB954] mt-1">
                                    کلمات کلیدی: {item.keywords}
                                  </div>
                                )}
                              </div>
                            )}
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>
            </div>
          )}

          <div className="flex items-center justify-between pt-2">
            <button
              type="button"
              onClick={() => setStep(1)}
              className="px-4 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 dark:bg-[#242424] dark:hover:bg-[#303030] text-slate-700 dark:text-white text-xs font-bold flex items-center gap-1.5 cursor-pointer"
            >
              <ArrowRight className="w-4 h-4" />
              <span>بازگشت به پرسنل</span>
            </button>

            <button
              type="button"
              onClick={() => setStep(3)}
              disabled={parsedReportsAudit.matchedReady.length === 0 && personnelCreateCount === 0}
              className="px-5 py-2.5 rounded-xl bg-[#1DB954] hover:bg-[#1ed760] text-black font-extrabold text-xs flex items-center gap-2 disabled:opacity-40 cursor-pointer"
            >
              <span>ادامه به گام ۳: تایید نهایی و اجرا</span>
              <ArrowLeft className="w-4 h-4" />
            </button>
          </div>
        </div>
      )}

      {/* ===================== STEP 3: EXECUTE & ROLLBACK ===================== */}
      {step === 3 && (
        <div className="bg-white dark:bg-[#181818] border border-slate-200 dark:border-[#282828] rounded-2xl p-5 sm:p-6 space-y-5">
          <div className="p-4 rounded-xl bg-slate-50 dark:bg-[#141414] border border-slate-200 dark:border-[#2a2a2a] space-y-3">
            <h3 className="text-sm font-extrabold text-slate-900 dark:text-white flex items-center gap-2">
              <ShieldCheck className="w-4 h-4 text-[#1DB954]" />
              <span>خلاصه نهایی پیش از ثبت در پایگاه داده</span>
            </h3>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
              <div className="p-3 rounded-lg bg-white dark:bg-[#1c1c1c] border border-slate-200 dark:border-[#282828]">
                <div className="text-slate-500 dark:text-[#999]">سازمان مقصد</div>
                <div className="font-black text-emerald-700 dark:text-[#1DB954] mt-1">
                  {currentTenantObj?.name || 'انتخاب نشده!'}
                </div>
              </div>
              <div className="p-3 rounded-lg bg-white dark:bg-[#1c1c1c] border border-slate-200 dark:border-[#282828]">
                <div className="text-slate-500 dark:text-[#999]">پرسنل</div>
                <div className="font-bold text-slate-900 dark:text-white mt-1">
                  {toPersianDigits(personnelCreateCount)} جدید · {toPersianDigits(personnelMapCount)} متصل به موجود
                </div>
              </div>
              <div className="p-3 rounded-lg bg-white dark:bg-[#1c1c1c] border border-slate-200 dark:border-[#282828]">
                <div className="text-slate-500 dark:text-[#999]">گزارش‌های عملکرد آماده ثبت</div>
                <div className="font-black text-slate-900 dark:text-white mt-1">
                  {toPersianDigits(parsedReportsAudit.matchedReady.length)} گزارش نهایی
                </div>
              </div>
            </div>
            <p className="text-[11px] text-slate-500 dark:text-[#A7A7A7] leading-relaxed">
              توصیه ایمنی: ابتدا دکمه <strong>«تست سریع (ایمپورت فقط ۵ گزارش اول)»</strong> را بزنید، در بخش «گزارش عملکرد پرسنل» نتیجه را بررسی کنید و پس از اطمینان، روی <strong>«درون‌ریزی کامل»</strong> بزنید. به دلیل شناسه یکتا، آن ۵ گزارش تست مجدداً تکراری ثبت نخواهند شد و هر زمان نیاز بود می‌توانید همین بسته را با یک کلیک حذف (بازگردانی) کنید.
            </p>
          </div>

          {/* Action Buttons */}
          <div className="flex flex-wrap items-center gap-3">
            <button
              type="button"
              disabled={isRunning || isRollingBack || !selectedTenantId || parsedReportsAudit.matchedReady.length === 0}
              onClick={() => executeImport(5)}
              className="px-4 py-3 rounded-xl bg-amber-500/15 hover:bg-amber-500/25 border border-amber-500/40 text-amber-800 dark:text-amber-300 font-extrabold text-xs flex items-center gap-2 disabled:opacity-40 cursor-pointer transition-colors"
            >
              <FlaskConical className="w-4 h-4" />
              <span>تست سریع (ایمپورت فقط ۵ گزارش اول)</span>
            </button>

            <button
              type="button"
              disabled={isRunning || isRollingBack || !selectedTenantId || (parsedReportsAudit.matchedReady.length === 0 && personnelCreateCount === 0)}
              onClick={() => executeImport()}
              className="px-6 py-3 rounded-xl bg-[#1DB954] hover:bg-[#1ed760] text-black font-extrabold text-xs flex items-center gap-2 shadow-lg shadow-[#1DB954]/20 disabled:opacity-40 cursor-pointer transition-colors"
            >
              <Play className="w-4 h-4 fill-current" />
              <span>
                {isRunning
                  ? 'در حال درون‌ریزی...'
                  : `شروع درون‌ریزی کامل (${toPersianDigits(parsedReportsAudit.matchedReady.length)} گزارش)`}
              </span>
            </button>

            <button
              type="button"
              disabled={isRunning}
              onClick={() => setStep(2)}
              className="px-4 py-3 rounded-xl bg-slate-100 hover:bg-slate-200 dark:bg-[#242424] text-slate-700 dark:text-white text-xs font-bold flex items-center gap-1.5 cursor-pointer mr-auto"
            >
              <ArrowRight className="w-4 h-4" />
              <span>بازگشت</span>
            </button>
          </div>

          {/* Progress Bar & Live Terminal Logs */}
          {(isRunning || logs.length > 0) && (
            <div className="space-y-3">
              <div className="space-y-1.5">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-bold text-slate-700 dark:text-[#ccc]">{phaseText}</span>
                  <span className="font-mono font-bold text-[#1DB954]">{toPersianDigits(progressPercent)}٪</span>
                </div>
                <div className="w-full h-2.5 rounded-full bg-slate-200 dark:bg-[#242424] overflow-hidden">
                  <div
                    className="h-full bg-[#1DB954] transition-all duration-300"
                    style={{ width: `${progressPercent}%` }}
                  />
                </div>
              </div>

              <div
                ref={logBoxRef}
                className="p-3.5 rounded-xl bg-slate-900 text-emerald-300 font-mono text-[11px] max-h-48 overflow-y-auto space-y-1 border border-slate-700"
              >
                <div className="flex items-center gap-1.5 text-slate-400 pb-1 border-b border-slate-800 mb-1">
                  <Terminal className="w-3.5 h-3.5" />
                  <span>گزارش زنده عملیات</span>
                </div>
                {logs.map((line, i) => (
                  <div key={i}>{line}</div>
                ))}
              </div>
            </div>
          )}

          {/* Post-Import Result + Safe One-Click Rollback */}
          {lastBatchSummary && (
            <div className="p-4 rounded-2xl bg-emerald-50 dark:bg-[#132219] border border-emerald-300 dark:border-[#1DB954]/40 space-y-4">
              <div className="flex items-start gap-3">
                <CheckCircle2 className="w-6 h-6 text-emerald-600 dark:text-[#1DB954] shrink-0 mt-0.5" />
                <div className="space-y-1 text-xs">
                  <div className="font-black text-sm text-slate-900 dark:text-white">
                    {lastBatchSummary.isPilot
                      ? `تست ۵تایی در «${lastBatchSummary.tenantName}» با موفقیت انجام شد!`
                      : `درون‌ریزی در «${lastBatchSummary.tenantName}» با موفقیت تکمیل شد!`}
                  </div>
                  <div className="text-slate-700 dark:text-[#ccc]">
                    • پرسنل جدید ثبت‌شده: <strong>{toPersianDigits(lastBatchSummary.importedPersonnelCount)}</strong> نفر (متصل به موجود: {toPersianDigits(lastBatchSummary.matchedExistingPersonnelCount)}
                    {lastBatchSummary.createdDirectusUsersCount > 0
                      ? ` · اکانت ورود Directus ساخته‌شده: ${toPersianDigits(lastBatchSummary.createdDirectusUsersCount)}`
                      : ''}
                    )
                    <br />• گزارش عملکرد ثبت‌شده: <strong>{toPersianDigits(lastBatchSummary.importedReportsCount)}</strong> گزارش
                    {lastBatchSummary.skippedDuplicateCount > 0 && (
                      <>
                        <br />• تکراری شناسایی و رد شده: <strong>{toPersianDigits(lastBatchSummary.skippedDuplicateCount)}</strong> مورد
                      </>
                    )}
                  </div>
                  {lastBatchSummary.errors.length > 0 && (
                    <div className="text-rose-600 dark:text-rose-400 pt-1">
                      خطاها: {lastBatchSummary.errors.join(' | ')}
                    </div>
                  )}
                </div>
              </div>

              {(lastBatchSummary.createdReportIds.length > 0 || lastBatchSummary.createdPersonnelIds.length > 0) && (
                <div className="pt-3 border-t border-emerald-200 dark:border-[#1DB954]/20 flex flex-wrap items-center justify-between gap-2">
                  <span className="text-[11px] text-slate-600 dark:text-[#aaa]">
                    در صورت مشاهده هرگونه ایراد در داده‌های واردشده، می‌توانید دقیقاً همین بسته را بدون آسیب به سایر اطلاعات پاک کنید:
                  </span>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      disabled={isRollingBack}
                      onClick={() => handleRollbackBatch(false)}
                      className="px-3 py-1.5 rounded-lg bg-rose-500/15 hover:bg-rose-500/25 border border-rose-500/30 text-rose-700 dark:text-rose-300 text-[11px] font-bold flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                    >
                      <RotateCcw className="w-3.5 h-3.5" />
                      <span>
                        {isRollingBack ? 'در حال حذف...' : `حذف فقط ${toPersianDigits(lastBatchSummary.createdReportIds.length)} گزارش این بسته`}
                      </span>
                    </button>
                    {lastBatchSummary.createdPersonnelIds.length > 0 && (
                      <button
                        type="button"
                        disabled={isRollingBack}
                        onClick={() => handleRollbackBatch(true)}
                        className="px-3 py-1.5 rounded-lg bg-rose-600 hover:bg-rose-700 text-white text-[11px] font-bold flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                      >
                        <RotateCcw className="w-3.5 h-3.5" />
                        <span>حذف گزارش‌ها + پرسنل ساخته‌شده همین بسته</span>
                      </button>
                    )}
                  </div>
                </div>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
};
