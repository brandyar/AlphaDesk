import React, { useState, useEffect, useRef, useCallback } from 'react';
import {
  ClipboardCheck,
  Plus,
  Calendar,
  PhoneCall,
  CheckCircle,
  TrendingUp,
  AlertCircle,
  Clock,
  User,
  Send,
  Award,
  ChevronDown,
  ChevronUp,
  ListTodo,
  Layers,
  Loader2,
  Edit2,
  Save,
  FileEdit,
  Lock,
  CloudCheck,
  CloudOff,
  Trash2,
} from 'lucide-react';
import { AdministrativeReport, Personnel, AuthUser, HourlyWorkLog } from '../types';
import { formatPersianDate, formatPersianDateTime, toPersianDigits, isPersonnelActive, sanitizeDigits, handleNumericFocus } from '../utils';
import { PersianDatePicker } from './PersianDatePicker';
import { fetchAdminReportsPaginated, deleteAdminReport } from '../api';
import { PaginationControl } from './PaginationControl';
import { PersonnelAvatar } from './PersonnelAvatar';

type AutoSaveStatus = 'idle' | 'dirty' | 'saving' | 'saved' | 'error';

interface AdminReportsViewProps {
  adminReports: AdministrativeReport[];
  personnelList: Personnel[];
  currentPersonnel: Personnel | null;
  currentUser?: AuthUser | null;
  isAdmin?: boolean;
  isSuperAdmin?: boolean;
  onSubmitReport: (
    report: Partial<AdministrativeReport>,
    options?: { silent?: boolean }
  ) => Promise<AdministrativeReport | void>;
}

const DRAFT_SUMMARY_PLACEHOLDER = 'پیش‌نویس در حال تکمیل...';
const LOCAL_DRAFT_STORAGE_PREFIX = 'alphadesk_admin_report_draft_v1:';

interface LocalDraftBackup {
  id?: string;
  personnel_id: string;
  personnel_name?: string;
  report_date: string;
  calls_count: number | null;
  successful_contacts: number | null;
  leads_converted: number | null;
  tasks_summary: string;
  challenges: string;
  tomorrow_plan: string;
  hourly_logs: { [slot: string]: string };
  updated_at: string;
}

function getTodayTehranIsoDate(): string {
  try {
    return new Intl.DateTimeFormat('en-CA', {
      timeZone: 'Asia/Tehran',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).format(new Date());
  } catch {
    return new Date().toISOString().split('T')[0];
  }
}

function normalizeIdKey(val?: string | null): string {
  return String(val || '').trim().toLowerCase().replace(/^p-/, '');
}

const DEFAULT_HOURLY_SLOTS = [
  'ساعت ۹ الی ۱۰',
  'ساعت ۱۰ الی ۱۱',
  'ساعت ۱۱ الی ۱۲',
  'ساعت ۱۲ الی ۱۳',
  'ساعت ۱۳ الی ۱۴',
  'ساعت ۱۴ الی ۱۵',
  'ساعت ۱۵ الی ۱۶',
  'ساعت ۱۶ الی ۱۷',
  'ساعت ۱۷ الی ۱۸',
  'ساعت ۱۸ الی ۱۹',
  'ساعت ۱۹ الی ۲۰',
];

export const AdminReportsView: React.FC<AdminReportsViewProps> = ({
  adminReports,
  personnelList,
  currentPersonnel,
  currentUser,
  isAdmin,
  isSuperAdmin = false,
  onSubmitReport,
}) => {
  const [showAddModal, setShowAddModal] = useState(false);
  const [editingReport, setEditingReport] = useState<AdministrativeReport | null>(null);
  const [deletingReport, setDeletingReport] = useState<AdministrativeReport | null>(null);
  const [isDeleting, setIsDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);
  const [modalError, setModalError] = useState<string | null>(null);

  const activePersonnelList = personnelList.filter((p) => isPersonnelActive(p));
  const [personnelId, setPersonnelId] = useState(currentPersonnel?.id || activePersonnelList[0]?.id || '');
  const [reportDate, setReportDate] = useState(() => getTodayTehranIsoDate());
  const [callsCount, setCallsCount] = useState<string>('');
  const [successfulContacts, setSuccessfulContacts] = useState<string>('');
  const [leadsConverted, setLeadsConverted] = useState<string>('');
  const [tasksSummary, setTasksSummary] = useState('');
  const [challenges, setChallenges] = useState('');
  const [tomorrowPlan, setTomorrowPlan] = useState('');
  const [submitting, setSubmitting] = useState(false);

  // Auto-save draft state & concurrency refs
  const [autoSaveStatus, setAutoSaveStatus] = useState<AutoSaveStatus>('idle');
  const [lastAutoSavedAt, setLastAutoSavedAt] = useState<string | null>(null);
  const [recoveredLocalDraft, setRecoveredLocalDraft] = useState<LocalDraftBackup | null>(null);
  const activeDraftIdRef = useRef<string | undefined>(undefined);
  const lastSavedSnapshotRef = useRef<string>('');
  const isAutoSavingRef = useRef<boolean>(false);
  const submittingRef = useRef<boolean>(false);
  const inFlightAutoSaveRef = useRef<Promise<AdministrativeReport | void> | null>(null);

  const localDraftStorageKey = `${LOCAL_DRAFT_STORAGE_PREFIX}${normalizeIdKey(
    currentPersonnel?.id || currentUser?.id || 'me'
  )}`;

  const readLocalDraftBackup = useCallback((): LocalDraftBackup | null => {
    try {
      const raw = localStorage.getItem(localDraftStorageKey);
      if (!raw) return null;
      const parsed = JSON.parse(raw) as LocalDraftBackup;
      if (!parsed || typeof parsed !== 'object') return null;
      return parsed;
    } catch {
      return null;
    }
  }, [localDraftStorageKey]);

  const clearLocalDraftBackup = useCallback(() => {
    try {
      localStorage.removeItem(localDraftStorageKey);
    } catch {}
    setRecoveredLocalDraft(null);
  }, [localDraftStorageKey]);

  // Pagination State
  const [currentPage, setCurrentPage] = useState<number>(1);
  const [pageSize, setPageSize] = useState<number>(25);
  const [items, setItems] = useState<AdministrativeReport[]>(adminReports);
  const [totalCount, setTotalCount] = useState<number>(adminReports.length);
  const [totalPages, setTotalPages] = useState<number>(1);
  const [isLoadingPage, setIsLoadingPage] = useState<boolean>(false);

  // Load / Reload paginated admin reports
  const reloadAdminReports = useCallback(
    (page = currentPage, silent = false) => {
      if (!silent) setIsLoadingPage(true);
      fetchAdminReportsPaginated({
        page,
        limit: pageSize,
      })
        .then((res) => {
          setItems(res.data);
          setTotalCount(res.meta.filter_count);
          setTotalPages(res.meta.total_pages);
        })
        .catch((err) => console.warn('Failed to load paginated admin reports:', err))
        .finally(() => {
          if (!silent) setIsLoadingPage(false);
        });
    },
    [currentPage, pageSize]
  );

  // Fetch paginated admin reports from Directus on page change & subscribe to background refresh
  useEffect(() => {
    reloadAdminReports(currentPage, false);
    const handleBgRefresh = () => {
      reloadAdminReports(currentPage, true);
    };
    window.addEventListener('crm_background_refresh', handleBgRefresh);
    return () => {
      window.removeEventListener('crm_background_refresh', handleBgRefresh);
    };
  }, [currentPage, pageSize, reloadAdminReports]);

  // Check if there is an unsynced local draft backup on mount
  useEffect(() => {
    const backup = readLocalDraftBackup();
    if (backup) {
      const hasContent = Boolean(
        (backup.tasks_summary || '').trim() ||
          (backup.challenges || '').trim() ||
          (backup.tomorrow_plan || '').trim() ||
          Object.values(backup.hourly_logs || {}).some((v) => String(v || '').trim().length > 0)
      );
      if (hasContent) {
        setRecoveredLocalDraft(backup);
      } else {
        clearLocalDraftBackup();
      }
    }
  }, [readLocalDraftBackup, clearLocalDraftBackup]);

  // Hourly logs state: keyed by slot
  const [hourlyLogs, setHourlyLogs] = useState<{ [slot: string]: string }>(() => {
    const initial: { [slot: string]: string } = {};
    DEFAULT_HOURLY_SLOTS.forEach((slot) => {
      initial[slot] = '';
    });
    return initial;
  });

  // Keep track of expanded card IDs
  const [expandedIds, setExpandedIds] = useState<Set<string>>(new Set());

  const toggleExpand = (id: string) => {
    setExpandedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) {
        next.delete(id);
      } else {
        next.add(id);
      }
      return next;
    });
  };

  // Listen to admin report save events to immediately show newly created or updated reports
  useEffect(() => {
    const handleSaved = (e: any) => {
      const saved: AdministrativeReport = e.detail;
      if (!saved || !saved.id) return;
      let wasNew = false;
      setItems((prev) => {
        const exists = prev.some((r) => r.id === saved.id);
        if (exists) {
          return prev.map((r) => (r.id === saved.id ? saved : r));
        }
        wasNew = true;
        return [saved, ...prev];
      });
      if (wasNew) {
        setTotalCount((prev) => prev + 1);
      }
    };
    const handleDeleted = (e: any) => {
      const deletedId = e.detail?.id;
      if (!deletedId) return;
      setItems((prev) => prev.filter((r) => String(r.id) !== String(deletedId)));
      setTotalCount((prev) => Math.max(0, prev - 1));
    };
    window.addEventListener('crm_admin_report_saved', handleSaved);
    window.addEventListener('crm_admin_report_deleted', handleDeleted);
    return () => {
      window.removeEventListener('crm_admin_report_saved', handleSaved);
      window.removeEventListener('crm_admin_report_deleted', handleDeleted);
    };
  }, []);

  const canViewAllAdminReports = Boolean(
    currentUser?.is_admin ||
    currentPersonnel?.permissions?.report_view_scope === 'all' ||
    (currentPersonnel?.role === 'admin' && currentPersonnel?.permissions?.report_view_scope !== 'own_only')
  );
  const userIsAdmin = canViewAllAdminReports;

  const isOwnReport = useCallback(
    (r: AdministrativeReport) => {
      const rKey = normalizeIdKey(r.personnel_id);
      const pKey = normalizeIdKey(currentPersonnel?.id);
      const uKey = normalizeIdKey(currentUser?.id);
      return Boolean(
        (rKey && pKey && rKey === pKey) ||
          (rKey && uKey && rKey === uKey) ||
          (r.personnel_name && currentPersonnel?.name && r.personnel_name.trim() === currentPersonnel.name.trim()) ||
          (r.personnel_name && currentUser?.name && r.personnel_name.trim() === currentUser.name.trim())
      );
    },
    [currentPersonnel, currentUser]
  );

  const visibleReports = items.filter((r) => {
    if (canViewAllAdminReports) return true;
    if (isOwnReport(r)) return true;

    const scope = currentPersonnel?.permissions?.report_view_scope;
    if (scope === 'specific_personnel') {
      const allowedKeys = new Set(
        (currentPersonnel?.permissions?.visible_report_personnel_ids || []).map((id) => normalizeIdKey(id))
      );
      return allowedKeys.has(normalizeIdKey(r.personnel_id));
    }
    return false;
  });

  // Open drafts belonging to the current user (so they can immediately resume)
  const myOpenDrafts = visibleReports.filter((r) => r.status === 'draft' && isOwnReport(r));

  // If the server already has the synced submitted version of a locally-backed-up draft, clear local backup
  useEffect(() => {
    if (!recoveredLocalDraft) return;
    if (recoveredLocalDraft.id) {
      const serverMatch = items.find((r) => r.id === recoveredLocalDraft.id);
      if (serverMatch && serverMatch.status === 'submitted') {
        clearLocalDraftBackup();
      }
    }
  }, [items, recoveredLocalDraft, clearLocalDraftBackup]);

  // Aggregated KPIs
  const totalCalls = visibleReports.reduce((acc, r) => acc + (r.calls_count || 0), 0);
  const totalSuccess = visibleReports.reduce((acc, r) => acc + (r.successful_contacts || 0), 0);
  const totalConverted = visibleReports.reduce((acc, r) => acc + (r.leads_converted || 0), 0);

  const handleHourlyChange = (slot: string, text: string) => {
    setHourlyLogs((prev) => ({
      ...prev,
      [slot]: text,
    }));
  };

  const buildDraftPayload = useCallback(() => {
    const activeHourlyList: HourlyWorkLog[] = Object.entries(hourlyLogs)
      .filter(([_, act]) => act.trim().length > 0)
      .map(([slot, activity]) => ({
        slot,
        activity: activity.trim(),
      }));

    let finalSummary = tasksSummary.trim();
    if (!finalSummary && activeHourlyList.length > 0) {
      finalSummary = activeHourlyList.map((h) => `• ${h.slot}: ${h.activity}`).join('\n');
    }

    const trimmedChallenges = challenges.trim();
    const trimmedTomorrow = tomorrowPlan.trim();
    const targetPId = userIsAdmin ? personnelId : (currentPersonnel?.id || currentUser?.id || personnelId);
    const selectedPerson = personnelList.find((p) => p.id === targetPId);
    const targetPName = userIsAdmin
      ? (selectedPerson?.name || 'کارشناس')
      : (currentPersonnel?.name || currentUser?.name || selectedPerson?.name || 'کارشناس');

    const hasMeaningfulContent = Boolean(
      finalSummary || activeHourlyList.length > 0 || trimmedChallenges || trimmedTomorrow
    );

    const parseCounterInput = (val: string): number | null => {
      const cleaned = String(val ?? '').trim();
      if (!cleaned) return null;
      const num = Number(cleaned);
      return Number.isFinite(num) ? Math.max(0, Math.round(num)) : null;
    };

    const payload: Partial<AdministrativeReport> = {
      personnel_id: targetPId,
      personnel_name: targetPName,
      report_date: reportDate,
      calls_count: parseCounterInput(callsCount),
      successful_contacts: parseCounterInput(successfulContacts),
      leads_converted: parseCounterInput(leadsConverted),
      tasks_summary: finalSummary,
      challenges: trimmedChallenges,
      tomorrow_plan: trimmedTomorrow,
      hourly_logs: activeHourlyList.length > 0 ? activeHourlyList : undefined,
    };

    const snapshotKey = JSON.stringify({
      personnel_id: payload.personnel_id,
      report_date: payload.report_date,
      calls_count: payload.calls_count,
      successful_contacts: payload.successful_contacts,
      leads_converted: payload.leads_converted,
      tasks_summary: payload.tasks_summary,
      challenges: payload.challenges,
      tomorrow_plan: payload.tomorrow_plan,
      hourly_logs: activeHourlyList,
    });

    return { payload, activeHourlyList, finalSummary, hasMeaningfulContent, snapshotKey };
  }, [
    hourlyLogs,
    tasksSummary,
    challenges,
    tomorrowPlan,
    userIsAdmin,
    personnelId,
    currentPersonnel,
    currentUser,
    personnelList,
    reportDate,
    callsCount,
    successfulContacts,
    leadsConverted,
  ]);

  const draftBuilderRef = useRef(buildDraftPayload);
  draftBuilderRef.current = buildDraftPayload;

  const formatCurrentPersianTime = () => {
    const now = new Date();
    const hh = String(now.getHours()).padStart(2, '0');
    const mm = String(now.getMinutes()).padStart(2, '0');
    return toPersianDigits(`${hh}:${mm}`);
  };

  const runAutoSave = useCallback(async () => {
    if (!showAddModal) return;
    if (editingReport && editingReport.status === 'submitted') return;
    if (submittingRef.current || isAutoSavingRef.current) return;

    const { payload, hasMeaningfulContent, snapshotKey } = draftBuilderRef.current();
    if (!hasMeaningfulContent) return;
    if (snapshotKey === lastSavedSnapshotRef.current) return;

    isAutoSavingRef.current = true;
    setAutoSaveStatus('saving');

    const savePromise = (async () => {
      try {
        const saved = await onSubmitReport(
          {
            ...payload,
            id: activeDraftIdRef.current,
            status: 'draft',
          },
          { silent: true }
        );

        lastSavedSnapshotRef.current = snapshotKey;
        if (saved && saved.id) {
          activeDraftIdRef.current = saved.id;
          setEditingReport(saved);
        }
        clearLocalDraftBackup();
        setLastAutoSavedAt(formatCurrentPersianTime());
        setAutoSaveStatus('saved');
        return saved;
      } catch (err) {
        console.warn('Auto-save draft failed:', err);
        setAutoSaveStatus('error');
      } finally {
        isAutoSavingRef.current = false;
        inFlightAutoSaveRef.current = null;
      }
    })();

    inFlightAutoSaveRef.current = savePromise;
    await savePromise;
  }, [showAddModal, editingReport, onSubmitReport, clearLocalDraftBackup]);

  const runAutoSaveRef = useRef(runAutoSave);
  runAutoSaveRef.current = runAutoSave;

  // Immediate localStorage backup whenever user types in the modal (zero-loss crash/offline safety net)
  useEffect(() => {
    if (!showAddModal) return;
    if (editingReport && editingReport.status === 'submitted') return;

    const { payload, hasMeaningfulContent } = buildDraftPayload();
    if (!hasMeaningfulContent) return;

    const localTimer = setTimeout(() => {
      try {
        const backup: LocalDraftBackup = {
          id: activeDraftIdRef.current || editingReport?.id,
          personnel_id: payload.personnel_id || currentPersonnel?.id || currentUser?.id || '',
          personnel_name: payload.personnel_name,
          report_date: payload.report_date || getTodayTehranIsoDate(),
          calls_count: callsCount.trim() === '' ? null : Math.max(0, Number(callsCount) || 0),
          successful_contacts:
            successfulContacts.trim() === '' ? null : Math.max(0, Number(successfulContacts) || 0),
          leads_converted: leadsConverted.trim() === '' ? null : Math.max(0, Number(leadsConverted) || 0),
          tasks_summary: tasksSummary,
          challenges,
          tomorrow_plan: tomorrowPlan,
          hourly_logs: hourlyLogs,
          updated_at: new Date().toISOString(),
        };
        localStorage.setItem(localDraftStorageKey, JSON.stringify(backup));
      } catch {}
    }, 300);

    return () => clearTimeout(localTimer);
  }, [
    showAddModal,
    editingReport,
    buildDraftPayload,
    localDraftStorageKey,
    currentPersonnel,
    currentUser,
    callsCount,
    successfulContacts,
    leadsConverted,
    tasksSummary,
    challenges,
    tomorrowPlan,
    hourlyLogs,
  ]);

  // Debounced auto-save: triggers 3 seconds after user pauses editing
  useEffect(() => {
    if (!showAddModal) return;
    if (editingReport && editingReport.status === 'submitted') return;

    const { hasMeaningfulContent, snapshotKey } = buildDraftPayload();
    if (!hasMeaningfulContent) return;

    if (snapshotKey !== lastSavedSnapshotRef.current) {
      if (!isAutoSavingRef.current) {
        setAutoSaveStatus('dirty');
      }
      const timer = setTimeout(() => {
        runAutoSaveRef.current();
      }, 3000);
      return () => clearTimeout(timer);
    }
  }, [showAddModal, editingReport, buildDraftPayload]);

  // Periodic safety-net auto-save + immediate flush when switching tab, locking phone, or reconnecting
  useEffect(() => {
    if (!showAddModal) return;
    const interval = setInterval(() => {
      runAutoSaveRef.current();
    }, 15000);
    const handleOnline = () => {
      runAutoSaveRef.current();
    };
    const handleVisibilityOrHide = () => {
      if (document.visibilityState === 'hidden') {
        runAutoSaveRef.current();
      }
    };
    const handlePageHide = () => {
      runAutoSaveRef.current();
    };
    window.addEventListener('online', handleOnline);
    document.addEventListener('visibilitychange', handleVisibilityOrHide);
    window.addEventListener('pagehide', handlePageHide);
    return () => {
      clearInterval(interval);
      window.removeEventListener('online', handleOnline);
      document.removeEventListener('visibilitychange', handleVisibilityOrHide);
      window.removeEventListener('pagehide', handlePageHide);
    };
  }, [showAddModal]);

  const handleCloseModal = () => {
    // If there are unsaved edits when user closes modal, flush draft save in background so work isn't lost
    if (!editingReport || editingReport.status !== 'submitted') {
      const { hasMeaningfulContent, snapshotKey } = draftBuilderRef.current();
      if (hasMeaningfulContent && snapshotKey !== lastSavedSnapshotRef.current) {
        runAutoSaveRef.current();
      }
    }
    setShowAddModal(false);
    setEditingReport(null);
    setModalError(null);
    activeDraftIdRef.current = undefined;
    lastSavedSnapshotRef.current = '';
    setAutoSaveStatus('idle');
    setLastAutoSavedAt(null);
  };

  const openFromLocalBackup = (backup: LocalDraftBackup) => {
    const existingServerDraft = backup.id ? items.find((r) => r.id === backup.id && r.status === 'draft') : null;
    setEditingReport(existingServerDraft || null);
    activeDraftIdRef.current = existingServerDraft?.id || backup.id;
    lastSavedSnapshotRef.current = '';
    setAutoSaveStatus('dirty');
    setLastAutoSavedAt(null);
    setModalError(null);
    setPersonnelId(backup.personnel_id || currentPersonnel?.id || activePersonnelList[0]?.id || '');
    setReportDate(backup.report_date || getTodayTehranIsoDate());
    setCallsCount(
      backup.calls_count === null || backup.calls_count === undefined ? '' : String(backup.calls_count)
    );
    setSuccessfulContacts(
      backup.successful_contacts === null || backup.successful_contacts === undefined
        ? ''
        : String(backup.successful_contacts)
    );
    setLeadsConverted(
      backup.leads_converted === null || backup.leads_converted === undefined ? '' : String(backup.leads_converted)
    );
    setTasksSummary(backup.tasks_summary === DRAFT_SUMMARY_PLACEHOLDER ? '' : backup.tasks_summary || '');
    setChallenges(backup.challenges || '');
    setTomorrowPlan(backup.tomorrow_plan || '');
    const restoredLogs: { [slot: string]: string } = {};
    DEFAULT_HOURLY_SLOTS.forEach((slot) => {
      restoredLogs[slot] = backup.hourly_logs?.[slot] || '';
    });
    setHourlyLogs(restoredLogs);
    setShowAddModal(true);
  };

  const handleOpenAddModal = () => {
    const todayIso = getTodayTehranIsoDate();
    // Smart resume: if current user already has an open draft for today, open it instead of creating a blank duplicate
    const existingTodayDraft = myOpenDrafts.find(
      (r) => (r.report_date || '').slice(0, 10) === todayIso
    );
    if (existingTodayDraft) {
      handleOpenEditModal(existingTodayDraft);
      return;
    }

    // If there's a recovered local backup for today, restore it immediately
    const localBackup = readLocalDraftBackup();
    if (localBackup && (localBackup.report_date || '').slice(0, 10) === todayIso) {
      openFromLocalBackup(localBackup);
      return;
    }

    setEditingReport(null);
    activeDraftIdRef.current = undefined;
    lastSavedSnapshotRef.current = '';
    setAutoSaveStatus('idle');
    setLastAutoSavedAt(null);
    setModalError(null);
    setPersonnelId(currentPersonnel?.id || activePersonnelList[0]?.id || '');
    setReportDate(todayIso);
    setCallsCount('');
    setSuccessfulContacts('');
    setLeadsConverted('');
    setTasksSummary('');
    setChallenges('');
    setTomorrowPlan('');
    const resetLogs: { [slot: string]: string } = {};
    DEFAULT_HOURLY_SLOTS.forEach((slot) => {
      resetLogs[slot] = '';
    });
    setHourlyLogs(resetLogs);
    setShowAddModal(true);
  };

  const handleOpenEditModal = (report: AdministrativeReport) => {
    // Only draft reports can be edited by regular users; Super Admin can edit submitted reports too
    if (report.status === 'submitted' && !isSuperAdmin) {
      return;
    }
    setEditingReport(report);
    activeDraftIdRef.current = report.id;
    setModalError(null);
    const normalizedDate = report.report_date ? report.report_date.split('T')[0] : getTodayTehranIsoDate();
    setPersonnelId(report.personnel_id);
    setReportDate(normalizedDate);
    setCallsCount(
      report.calls_count === null || report.calls_count === undefined ? '' : String(report.calls_count)
    );
    setSuccessfulContacts(
      report.successful_contacts === null || report.successful_contacts === undefined
        ? ''
        : String(report.successful_contacts)
    );
    setLeadsConverted(
      report.leads_converted === null || report.leads_converted === undefined ? '' : String(report.leads_converted)
    );
    const cleanSummary =
      (report.tasks_summary || '').trim() === DRAFT_SUMMARY_PLACEHOLDER ? '' : (report.tasks_summary || '');
    setTasksSummary(cleanSummary);
    setChallenges(report.challenges || '');
    setTomorrowPlan(report.tomorrow_plan || '');

    // Populate hourly logs
    const initialLogs: { [slot: string]: string } = {};
    DEFAULT_HOURLY_SLOTS.forEach((slot) => {
      initialLogs[slot] = '';
    });

    const parsedLogs = parseReportHourlyLogs(report);
    if (parsedLogs && parsedLogs.length > 0) {
      parsedLogs.forEach((item) => {
        if (item.slot) {
          initialLogs[item.slot] = item.activity || '';
        }
      });
    }

    const activeHourlyList: HourlyWorkLog[] = Object.entries(initialLogs)
      .filter(([_, act]) => act.trim().length > 0)
      .map(([slot, activity]) => ({
        slot,
        activity: activity.trim(),
      }));

    let initialSummary = cleanSummary.trim();
    if (!initialSummary && activeHourlyList.length > 0) {
      initialSummary = activeHourlyList.map((h) => `• ${h.slot}: ${h.activity}`).join('\n');
    }

    lastSavedSnapshotRef.current = JSON.stringify({
      personnel_id: report.personnel_id,
      report_date: normalizedDate,
      calls_count: report.calls_count ?? null,
      successful_contacts: report.successful_contacts ?? null,
      leads_converted: report.leads_converted ?? null,
      tasks_summary: initialSummary,
      challenges: (report.challenges || '').trim(),
      tomorrow_plan: (report.tomorrow_plan || '').trim(),
      hourly_logs: activeHourlyList,
    });
    setAutoSaveStatus('idle');
    setLastAutoSavedAt(null);
    setHourlyLogs(initialLogs);
    setShowAddModal(true);
  };

  const handleSubmit = async (targetStatus: 'draft' | 'submitted') => {
    // Prevent non-super-admins from editing submitted reports
    if (editingReport && editingReport.status === 'submitted' && !isSuperAdmin) {
      setModalError('فقط سوپر ادمین مجاز به ویرایش گزارش ثبت نهایی شده است.');
      return;
    }

    const { payload, activeHourlyList, finalSummary, hasMeaningfulContent } = buildDraftPayload();

    if (targetStatus === 'draft') {
      if (!hasMeaningfulContent) {
        setModalError('برای ذخیره پیش‌نویس، حداقل یک فیلد از گزارش (لاگ ساعتی، شرح اقدامات، چالش‌ها یا برنامه فردا) را تکمیل کنید.');
        return;
      }
    } else if (!finalSummary && activeHourlyList.length === 0) {
      setModalError('لطفاً شرح اقدامات روزانه یا حداقل یک گزارش ساعتی وارد کنید.');
      return;
    }

    submittingRef.current = true;
    setSubmitting(true);
    setModalError(null);
    try {
      // Wait for any in-flight auto-save first so we never create a duplicate draft
      if (inFlightAutoSaveRef.current) {
        await inFlightAutoSaveRef.current.catch(() => {});
      }

      const targetId = activeDraftIdRef.current || (editingReport ? editingReport.id : undefined);

      await onSubmitReport({
        ...payload,
        id: targetId,
        status: targetStatus,
      });

      clearLocalDraftBackup();
      // Mark snapshot as saved so closing modal doesn't trigger a second background save
      lastSavedSnapshotRef.current = buildDraftPayload().snapshotKey;

      // Instantly reload paginated list to show the new/updated report
      reloadAdminReports(1);
      setCurrentPage(1);

      setShowAddModal(false);
      setEditingReport(null);
      setModalError(null);
      activeDraftIdRef.current = undefined;
      setAutoSaveStatus('idle');
      setLastAutoSavedAt(null);
    } catch (err: any) {
      setModalError(err.message || 'خطا در ثبت یا بروزرسانی گزارش اداری');
    } finally {
      submittingRef.current = false;
      setSubmitting(false);
    }
  };

  // Helper to parse hourly logs from report if available
  const parseReportHourlyLogs = (report: AdministrativeReport): HourlyWorkLog[] => {
    if (report.hourly_logs && Array.isArray(report.hourly_logs)) {
      return report.hourly_logs;
    }
    if (typeof report.hourly_logs === 'string' && report.hourly_logs.startsWith('[')) {
      try {
        return JSON.parse(report.hourly_logs);
      } catch {}
    }
    // Check if tasks_summary has hourly bullet format
    if (report.tasks_summary && report.tasks_summary.includes('ساعت')) {
      const lines = report.tasks_summary.split('\n');
      const parsed: HourlyWorkLog[] = [];
      lines.forEach((line) => {
        const match = line.match(/(?:•\s*)?(ساعت\s*[\d\u06F0-\u06F9]+\s*(?:الی|تا)\s*[\d\u06F0-\u06F9]+)\s*[:：]\s*(.*)/i);
        if (match) {
          parsed.push({ slot: match[1].trim(), activity: match[2].trim() });
        }
      });
      if (parsed.length > 0) return parsed;
    }
    return [];
  };

  return (
    <div className="space-y-6">
      {/* Top Header */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="text-2xl font-black text-slate-900 dark:text-white tracking-tight flex items-center gap-2">
            <span>گزارش عملکرد روزانه پرسنل</span>
            <span className="text-xs font-mono px-2 py-0.5 rounded-full bg-emerald-500/15 text-emerald-700 dark:text-[#1DB954] font-bold">
              {toPersianDigits(totalCount)} گزارش ثبت شده
            </span>
          </h2>
          <p className="text-xs text-slate-500 dark:text-[#A7A7A7] mt-1">
            ثبت و رصد ساعت‌به‌ساعت (ساعت ۹ الی ۲۰) • پیش‌نویس‌های باز هر شب ساعت ۲۲:۰۰ به‌صورت خودکار بسته و ارسال نهایی می‌شوند.
          </p>
        </div>

        <button
          onClick={handleOpenAddModal}
          className="h-10 px-5 rounded-full bg-emerald-600 hover:bg-emerald-700 dark:bg-[#1DB954] dark:hover:bg-[#1ED760] text-white dark:text-black font-bold text-xs transition-all hover:scale-105 shadow-md shadow-emerald-500/20 dark:shadow-[#1DB954]/20 flex items-center gap-1.5 cursor-pointer"
        >
          <Plus className="w-4 h-4 stroke-[3]" />
          <span>
            {myOpenDrafts.some((r) => (r.report_date || '').slice(0, 10) === getTodayTehranIsoDate())
              ? 'ادامه پیش‌نویس امروز'
              : 'ثبت گزارش عملکرد امروز'}
          </span>
        </button>
      </div>

      {/* Unsynced Local Draft Recovery Banner */}
      {recoveredLocalDraft && (
        <div className="p-3.5 sm:p-4 rounded-2xl bg-amber-50 dark:bg-amber-500/10 border border-amber-300 dark:border-amber-500/35 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 text-xs text-amber-900 dark:text-amber-200">
            <FileEdit className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0" />
            <span>
              یک پیش‌نویس ذخیره‌شده محلی برای تاریخ{' '}
              <strong className="font-mono">{formatPersianDate(recoveredLocalDraft.report_date)}</strong> در دستگاه شما موجود است که هنوز همگام‌سازی نشده است.
            </span>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => openFromLocalBackup(recoveredLocalDraft)}
              className="h-8 px-3.5 rounded-full bg-amber-600 hover:bg-amber-700 text-white font-bold text-xs cursor-pointer transition-colors"
            >
              بازیابی و ادامه پیش‌نویس
            </button>
            <button
              type="button"
              onClick={clearLocalDraftBackup}
              className="h-8 px-3 rounded-full border border-amber-400/50 text-amber-800 dark:text-amber-300 text-xs hover:bg-amber-500/15 cursor-pointer"
            >
              نادیده گرفتن
            </button>
          </div>
        </div>
      )}

      {/* Open Drafts Quick-Resume Banner */}
      {myOpenDrafts.length > 0 && (
        <div className="p-3.5 sm:p-4 rounded-2xl bg-emerald-50/70 dark:bg-[#181818] border border-amber-300/80 dark:border-amber-500/35 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 text-xs text-slate-800 dark:text-slate-200">
            <Clock className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0" />
            <span>
              شما <strong className="font-mono">{toPersianDigits(myOpenDrafts.length)}</strong> پیش‌نویس باز دارید. پیش‌نویس‌ها سر ساعت ۲۲:۰۰ به وقت ایران به‌صورت خودکار بسته و ارسال می‌شوند.
            </span>
          </div>
          <button
            type="button"
            onClick={() => handleOpenEditModal(myOpenDrafts[0])}
            className="h-8 px-3.5 rounded-full bg-amber-500/20 hover:bg-amber-500/30 border border-amber-500/40 text-amber-800 dark:text-amber-300 font-bold text-xs flex items-center gap-1.5 cursor-pointer transition-colors"
          >
            <Edit2 className="w-3.5 h-3.5" />
            <span>ادامه و تکمیل پیش‌نویس ({formatPersianDate(myOpenDrafts[0].report_date)})</span>
          </button>
        </div>
      )}

      {/* KPI Stats Bar */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <div className="p-4 rounded-2xl bg-white dark:bg-[#181818] border border-slate-200 dark:border-[#282828] shadow-sm flex items-center justify-between">
          <div>
            <div className="text-xs text-slate-500 dark:text-[#A7A7A7]">مجموع تماس‌های گرفته شده</div>
            <div className="text-2xl font-black text-slate-900 dark:text-white font-mono mt-1">
              {toPersianDigits(totalCalls)}
            </div>
          </div>
          <div className="w-10 h-10 rounded-xl bg-slate-100 dark:bg-[#282828] flex items-center justify-center text-emerald-600 dark:text-[#1DB954]">
            <PhoneCall className="w-5 h-5" />
          </div>
        </div>

        <div className="p-4 rounded-2xl bg-white dark:bg-[#181818] border border-slate-200 dark:border-[#282828] shadow-sm flex items-center justify-between">
          <div>
            <div className="text-xs text-slate-500 dark:text-[#A7A7A7]">تماس‌های موفق و مذاکره شده</div>
            <div className="text-2xl font-black text-slate-900 dark:text-white font-mono mt-1">
              {toPersianDigits(totalSuccess)}
            </div>
          </div>
          <div className="w-10 h-10 rounded-xl bg-slate-100 dark:bg-[#282828] flex items-center justify-center text-emerald-600 dark:text-[#1ED760]">
            <CheckCircle className="w-5 h-5" />
          </div>
        </div>

        <div className="p-4 rounded-2xl bg-white dark:bg-[#181818] border border-slate-200 dark:border-[#282828] shadow-sm flex items-center justify-between">
          <div>
            <div className="text-xs text-slate-500 dark:text-[#A7A7A7]">مشتریان جذب یا نهایی شده</div>
            <div className="text-2xl font-black text-emerald-600 dark:text-[#1DB954] font-mono mt-1">
              {toPersianDigits(totalConverted)}
            </div>
          </div>
          <div className="w-10 h-10 rounded-xl bg-emerald-500/15 border border-emerald-500/30 flex items-center justify-center text-emerald-600 dark:text-[#1DB954]">
            <Award className="w-5 h-5" />
          </div>
        </div>
      </div>

      {/* Reports Feed */}
      <div className={`space-y-3 ${isLoadingPage ? 'opacity-50 pointer-events-none transition-opacity' : ''}`}>
        {isLoadingPage && visibleReports.length === 0 ? (
          <div className="p-16 text-center bg-white dark:bg-[#181818] rounded-2xl border border-slate-200 dark:border-[#282828] space-y-3">
            <Loader2 className="w-8 h-8 text-emerald-600 dark:text-[#1DB954] animate-spin mx-auto" />
            <p className="text-xs text-slate-500 dark:text-[#A7A7A7]">در حال بارگذاری گزارش‌های اداری...</p>
          </div>
        ) : visibleReports.length === 0 ? (
          <div className="p-12 text-center bg-white dark:bg-[#181818] rounded-2xl border border-slate-200 dark:border-[#282828] space-y-3">
            <ClipboardCheck className="w-10 h-10 text-slate-400 dark:text-[#535353] mx-auto" />
            <p className="text-xs text-slate-500 dark:text-[#A7A7A7]">هنوز هیچ گزارش اداری ثبت نشده است.</p>
          </div>
        ) : (
          visibleReports.map((report) => {
            const hourlyItems = parseReportHourlyLogs(report);
            const isExpanded = expandedIds.has(report.id);
            const isDraft = report.status === 'draft';
            const canEdit = isSuperAdmin || (isDraft && (userIsAdmin || isOwnReport(report)));

            return (
              <div
                key={report.id}
                className="bg-white dark:bg-[#181818] hover:bg-slate-50 dark:hover:bg-[#1a1a1a] rounded-2xl border border-slate-200 dark:border-[#282828] hover:border-slate-300 dark:hover:border-[#383838] transition-all overflow-hidden shadow-sm"
              >
                {/* Collapsed Main Bar (Always Visible) */}
                <div
                  onClick={() => toggleExpand(report.id)}
                  className="p-4 sm:p-5 flex flex-wrap items-center justify-between gap-3 cursor-pointer select-none"
                >
                  {/* Right side: Personnel avatar + Name + Date + Status Badge */}
                  <div className="flex items-center gap-3 min-w-[200px]">
                    <PersonnelAvatar
                      name={report.personnel_name}
                      personnelId={report.personnel_id}
                      personnelList={personnelList}
                      size="md"
                    />
                    <div>
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="font-bold text-sm text-slate-900 dark:text-white">{report.personnel_name}</span>
                        <span className="text-[11px] font-mono text-emerald-700 dark:text-[#1DB954] bg-emerald-50 dark:bg-[#1DB954]/10 px-2 py-0.5 rounded-full border border-emerald-200 dark:border-transparent">
                          {formatPersianDate(report.report_date)}
                        </span>
                        {/* Status Badge: draft vs submitted */}
                        <span
                          className={`text-[10px] font-bold px-2 py-0.5 rounded-full border flex items-center gap-1 ${
                            isDraft
                              ? 'bg-amber-500/15 text-amber-700 dark:text-amber-400 border-amber-500/30'
                              : 'bg-emerald-500/15 text-emerald-700 dark:text-[#1DB954] border-emerald-500/30'
                          }`}
                        >
                          {isDraft ? (
                            <>
                              <FileEdit className="w-2.5 h-2.5" />
                              <span>پیش‌نویس</span>
                            </>
                          ) : (
                            <>
                              <CheckCircle className="w-2.5 h-2.5" />
                              <span>ثبت نهایی</span>
                            </>
                          )}
                        </span>
                      </div>
                      <div className="text-xs text-slate-500 dark:text-[#888] mt-0.5 flex items-center gap-2">
                        <span>ثبت: {formatPersianDateTime(report.date_created)}</span>
                        {hourlyItems.length > 0 && (
                          <span>· {toPersianDigits(hourlyItems.length)} بازه ساعتی</span>
                        )}
                      </div>
                    </div>
                  </div>

                  {/* Center/Left: Key Metrics & Accordion Toggle Button */}
                  <div className="flex items-center gap-2 sm:gap-3">
                    {/* KPI Badges */}
                    <div className="hidden sm:flex items-center gap-2 text-xs">
                      <span className="px-2.5 py-1 rounded-lg bg-slate-100 dark:bg-[#222222] text-slate-900 dark:text-white font-mono border border-slate-200 dark:border-transparent">
                        تماس‌ها:{' '}
                        <strong className="text-emerald-600 dark:text-[#1DB954]">
                          {report.calls_count === null || report.calls_count === undefined
                            ? '—'
                            : toPersianDigits(report.calls_count)}
                        </strong>
                      </span>
                      <span className="px-2.5 py-1 rounded-lg bg-slate-100 dark:bg-[#222222] text-slate-900 dark:text-white font-mono border border-slate-200 dark:border-transparent">
                        موفق:{' '}
                        <strong className="text-emerald-600 dark:text-[#1ED760]">
                          {report.successful_contacts === null || report.successful_contacts === undefined
                            ? '—'
                            : toPersianDigits(report.successful_contacts)}
                        </strong>
                      </span>
                      <span className="px-2.5 py-1 rounded-lg bg-emerald-500/15 text-emerald-700 dark:text-[#1DB954] font-mono font-bold border border-emerald-500/30">
                        جذب:{' '}
                        {report.leads_converted === null || report.leads_converted === undefined
                          ? '—'
                          : toPersianDigits(report.leads_converted)}
                      </span>
                    </div>

                    {/* Edit Button (draft owner/admin OR super admin on any report) */}
                    {canEdit ? (
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          handleOpenEditModal(report);
                        }}
                        className="h-8 px-3 rounded-full text-xs font-bold bg-slate-100 dark:bg-[#242424] text-amber-700 dark:text-amber-400 hover:bg-amber-500/20 border border-amber-500/30 flex items-center gap-1 transition-colors cursor-pointer"
                        title={isDraft ? 'ویرایش پیش‌نویس گزارش' : 'ویرایش گزارش (ویژه سوپر ادمین)'}
                      >
                        <Edit2 className="w-3.5 h-3.5" />
                        <span>ویرایش</span>
                      </button>
                    ) : (
                      <div
                        className="h-8 px-2.5 rounded-full text-[11px] font-medium bg-slate-100 dark:bg-[#1c1c1c] text-slate-500 dark:text-[#888] border border-slate-200 dark:border-[#2a2a2a] flex items-center gap-1 select-none"
                        title="این گزارش ثبت نهایی شده و غیرقابل ویرایش است"
                      >
                        <Lock className="w-3 h-3 text-slate-400 dark:text-[#777]" />
                        <span className="hidden sm:inline">ثبت نهایی</span>
                      </div>
                    )}

                    {/* Delete Button (STRICTLY Super Admin ONLY) */}
                    {isSuperAdmin && (
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          setDeleteError(null);
                          setDeletingReport(report);
                        }}
                        className="h-8 px-2.5 rounded-full text-xs font-bold bg-rose-500/10 hover:bg-rose-500/20 text-rose-600 dark:text-rose-400 border border-rose-500/30 flex items-center gap-1 transition-colors cursor-pointer"
                        title="حذف گزارش (ویژه سوپر ادمین)"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                        <span className="hidden md:inline">حذف</span>
                      </button>
                    )}

                    {/* Expand/Collapse Trigger */}
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        toggleExpand(report.id);
                      }}
                      className={`h-8 px-3 rounded-full text-xs font-bold transition-all flex items-center gap-1.5 border ${
                        isExpanded
                          ? 'bg-emerald-600 hover:bg-emerald-700 dark:bg-[#1DB954] text-white dark:text-black border-emerald-600 dark:border-[#1DB954]'
                          : 'bg-slate-100 dark:bg-[#242424] text-slate-700 dark:text-[#d0d0d0] hover:text-slate-900 dark:hover:text-white hover:bg-slate-200 dark:hover:bg-[#303030] border-slate-200 dark:border-[#383838]'
                      }`}
                    >
                      <span>{isExpanded ? 'بستن جزئیات' : 'مشاهده جزئیات'}</span>
                      {isExpanded ? (
                        <ChevronUp className="w-3.5 h-3.5 stroke-[2.5]" />
                      ) : (
                        <ChevronDown className="w-3.5 h-3.5 stroke-[2.5]" />
                      )}
                    </button>
                  </div>
                </div>

                {/* Mobile Metrics Bar (if screen is small and not expanded) */}
                <div className="sm:hidden px-4 pb-3 flex items-center gap-2 text-[11px] border-t border-slate-200 dark:border-[#222] pt-2">
                  <span className="px-2 py-0.5 rounded bg-slate-100 dark:bg-[#222] text-slate-900 dark:text-white font-mono">
                    تماس:{' '}
                    <strong className="text-emerald-600 dark:text-[#1DB954]">
                      {report.calls_count === null || report.calls_count === undefined
                        ? '—'
                        : toPersianDigits(report.calls_count)}
                    </strong>
                  </span>
                  <span className="px-2 py-0.5 rounded bg-slate-100 dark:bg-[#222] text-slate-900 dark:text-white font-mono">
                    موفق:{' '}
                    <strong className="text-emerald-600 dark:text-[#1ED760]">
                      {report.successful_contacts === null || report.successful_contacts === undefined
                        ? '—'
                        : toPersianDigits(report.successful_contacts)}
                    </strong>
                  </span>
                  <span className="px-2 py-0.5 rounded bg-emerald-500/15 text-emerald-700 dark:text-[#1DB954] font-mono font-bold">
                    جذب:{' '}
                    {report.leads_converted === null || report.leads_converted === undefined
                      ? '—'
                      : toPersianDigits(report.leads_converted)}
                  </span>
                </div>

                {/* Expandable Sliding Details Section */}
                {isExpanded && (
                  <div className="p-4 sm:p-5 pt-0 border-t border-slate-200 dark:border-[#242424] space-y-4 animate-in fade-in duration-200 bg-slate-50 dark:bg-[#141414]">
                    {/* Hourly Logs Breakdown */}
                    {hourlyItems.length > 0 && (
                      <div className="p-4 rounded-xl bg-white dark:bg-[#181818] border border-slate-200 dark:border-[#2a2a2a] space-y-3 mt-4">
                        <div className="text-xs font-bold text-emerald-600 dark:text-[#1DB954] flex items-center gap-1.5">
                          <Clock className="w-4 h-4" />
                          <span>گزارش عملکرد ساعت‌به‌ساعت ({toPersianDigits(hourlyItems.length)} بازه کاری ثبت شده):</span>
                        </div>

                        <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
                          {hourlyItems.map((h, idx) => (
                            <div
                              key={idx}
                              className="p-2.5 rounded-xl bg-slate-50 dark:bg-[#121212] border border-slate-200 dark:border-[#282828] flex flex-col gap-1"
                            >
                              <span className="text-[11px] font-bold text-emerald-700 dark:text-[#1ED760] font-mono bg-emerald-500/10 px-2 py-0.5 rounded w-fit">
                                {h.slot}
                              </span>
                              <p className="text-xs text-slate-800 dark:text-[#ddd] leading-relaxed pr-1 whitespace-pre-wrap">
                                {h.activity}
                              </p>
                            </div>
                          ))}
                        </div>
                      </div>
                    )}

                    {/* Tasks Summary */}
                    {report.tasks_summary && (
                      <div className="space-y-1.5">
                        <span className="text-xs font-bold text-slate-900 dark:text-white block">
                          خلاصه و یادداشت تکمیلی عملکرد:
                        </span>
                        <p className="text-xs text-slate-800 dark:text-[#d1d1d1] leading-relaxed bg-white dark:bg-[#181818] p-3.5 rounded-xl border border-slate-200 dark:border-[#282828] whitespace-pre-wrap">
                          {report.tasks_summary}
                        </p>
                      </div>
                    )}

                    {/* Challenges & Tomorrow */}
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-xs">
                      {report.challenges ? (
                        <div className="p-3.5 rounded-xl bg-white dark:bg-[#181818] border border-slate-200 dark:border-[#282828] space-y-1">
                          <span className="font-bold text-amber-600 dark:text-[#F59B23] flex items-center gap-1">
                            <AlertCircle className="w-3.5 h-3.5" />
                            <span>چالش‌ها و موانع:</span>
                          </span>
                          <p className="text-slate-600 dark:text-[#B3B3B3] leading-relaxed whitespace-pre-wrap">{report.challenges}</p>
                        </div>
                      ) : null}

                      {report.tomorrow_plan ? (
                        <div className="p-3.5 rounded-xl bg-white dark:bg-[#181818] border border-slate-200 dark:border-[#282828] space-y-1">
                          <span className="font-bold text-emerald-600 dark:text-[#1DB954] flex items-center gap-1">
                            <Clock className="w-3.5 h-3.5" />
                            <span>برنامه کاری فردا:</span>
                          </span>
                          <p className="text-slate-600 dark:text-[#B3B3B3] leading-relaxed whitespace-pre-wrap">{report.tomorrow_plan}</p>
                        </div>
                      ) : null}
                    </div>
                  </div>
                )}
              </div>
            );
          })
        )}
      </div>

      {/* Pagination Controls */}
      <PaginationControl
        currentPage={currentPage}
        totalPages={totalPages}
        totalCount={totalCount}
        pageSize={pageSize}
        displayedCount={visibleReports.length}
        isLoading={isLoadingPage}
        onPageChange={(p) => setCurrentPage(p)}
        label="گزارش اداری"
      />

      {/* Add / Edit Admin Report Modal */}
      {showAddModal && (
        <div className="fixed inset-0 z-[75] flex items-center justify-center px-2 sm:px-4 pt-[calc(var(--safe-area-top)+0.5rem)] pb-[calc(var(--safe-area-bottom)+0.5rem)] bg-slate-900/60 dark:bg-black/85 backdrop-blur-sm overflow-y-auto">
          <div className="bg-white dark:bg-[#181818] border border-slate-200 dark:border-[#282828] w-full max-w-3xl rounded-2xl shadow-2xl overflow-hidden my-auto max-h-[calc(100dvh-var(--safe-area-top)-var(--safe-area-bottom)-1.5rem)] sm:max-h-[92vh] flex flex-col">
            <div className="p-3.5 sm:p-5 bg-slate-50 dark:bg-[#121212] border-b border-slate-200 dark:border-[#282828] flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-3 min-w-0">
                <div className="w-9 h-9 rounded-full bg-emerald-500/15 text-emerald-600 dark:text-[#1DB954] flex items-center justify-center flex-shrink-0">
                  <ClipboardCheck className="w-5 h-5" />
                </div>
                <div className="min-w-0">
                  <h3 className="text-sm font-bold text-slate-900 dark:text-white truncate">
                    {editingReport ? 'ویرایش گزارش عملکرد روزانه' : 'ثبت گزارش عملکرد روزانه پرسنل'}
                  </h3>
                  <div className="flex items-center flex-wrap gap-2 mt-0.5">
                    <p className="text-[11px] text-slate-500 dark:text-[#A7A7A7]">
                      بستن و ارسال خودکار پیش‌نویس‌ها ساعت ۲۲:۰۰
                    </p>
                    <span className="text-slate-300 dark:text-[#444]">•</span>
                    {autoSaveStatus === 'saving' ? (
                      <span className="inline-flex items-center gap-1 text-[11px] font-medium text-amber-600 dark:text-amber-400">
                        <Loader2 className="w-3 h-3 animate-spin" />
                        <span>در حال ذخیره خودکار پیش‌نویس...</span>
                      </span>
                    ) : autoSaveStatus === 'saved' ? (
                      <span className="inline-flex items-center gap-1 text-[11px] font-medium text-emerald-600 dark:text-[#1DB954]">
                        <CloudCheck className="w-3.5 h-3.5" />
                        <span>
                          پیش‌نویس خودکار ذخیره شد{lastAutoSavedAt ? ` (${lastAutoSavedAt})` : ''}
                        </span>
                      </span>
                    ) : autoSaveStatus === 'dirty' ? (
                      <span className="inline-flex items-center gap-1 text-[11px] text-amber-600/90 dark:text-amber-400/90">
                        <span className="w-1.5 h-1.5 rounded-full bg-amber-500 animate-pulse" />
                        <span>در انتظار ذخیره خودکار...</span>
                      </span>
                    ) : autoSaveStatus === 'error' ? (
                      <span className="inline-flex items-center gap-1 text-[11px] text-rose-600 dark:text-rose-400">
                        <CloudOff className="w-3 h-3" />
                        <span>خطا در ارسال به سرور (در دستگاه ذخیره شد - تلاش مجدد...)</span>
                      </span>
                    ) : (
                      <span className="text-[11px] text-slate-400 dark:text-[#777]">
                        ذخیره خودکار پیش‌نویس فعال است
                      </span>
                    )}
                  </div>
                </div>
              </div>
              <div className="flex items-center gap-2">
                {(!editingReport || editingReport.status !== 'submitted') && (
                  <button
                    type="button"
                    disabled={submitting}
                    onClick={() => handleSubmit('draft')}
                    className="h-8 px-3 rounded-full bg-amber-500/15 hover:bg-amber-500/25 border border-amber-500/40 text-amber-700 dark:text-amber-300 font-bold text-xs flex items-center gap-1.5 cursor-pointer transition-colors"
                  >
                    {submitting ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : (
                      <Save className="w-3.5 h-3.5" />
                    )}
                    <span className="hidden sm:inline">ذخیره پیش‌نویس</span>
                    <span className="sm:hidden">پیش‌نویس</span>
                  </button>
                )}
                <button
                  type="button"
                  disabled={submitting}
                  onClick={() => handleSubmit('submitted')}
                  className="h-8 px-3.5 sm:px-4 rounded-full bg-emerald-600 hover:bg-emerald-700 dark:bg-[#1DB954] dark:hover:bg-[#1ED760] text-white dark:text-black font-bold text-xs flex items-center gap-1.5 cursor-pointer transition-colors"
                >
                  {submitting ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <Send className="w-3.5 h-3.5 stroke-[2.5]" />
                  )}
                  <span>{editingReport ? 'ثبت نهایی' : 'ثبت و ارسال نهایی'}</span>
                </button>
                <button
                  type="button"
                  onClick={handleCloseModal}
                  className="w-8 h-8 rounded-full bg-slate-100 hover:bg-slate-200 dark:bg-[#282828] dark:hover:bg-[#333333] flex items-center justify-center text-slate-500 dark:text-[#A7A7A7] hover:text-slate-900 dark:hover:text-white cursor-pointer"
                >
                  ✕
                </button>
              </div>
            </div>

            <div className="p-4 sm:p-6 space-y-5 overflow-y-auto flex-1">
              {modalError && (
                <div className="p-3 bg-red-50 dark:bg-red-950/80 border border-red-200 dark:border-red-500/50 rounded-xl text-red-700 dark:text-red-300 text-xs flex items-center justify-between gap-2 animate-in fade-in">
                  <div className="flex items-center gap-2">
                    <AlertCircle className="w-4 h-4 text-red-500 flex-shrink-0" />
                    <span>{modalError}</span>
                  </div>
                  <button
                    type="button"
                    onClick={() => setModalError(null)}
                    className="text-red-500 hover:text-red-700 dark:hover:text-white text-xs px-1"
                  >
                    ✕
                  </button>
                </div>
              )}

              <div className={`grid gap-4 ${userIsAdmin ? 'grid-cols-1 sm:grid-cols-2' : 'grid-cols-1'}`}>
                {userIsAdmin && (
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 dark:text-[#B3B3B3] mb-1.5">
                      نام پرسنل (ویژه مدیر)
                    </label>
                    <select
                      value={personnelId}
                      onChange={(e) => setPersonnelId(e.target.value)}
                      className="w-full h-10 px-3 bg-slate-50 dark:bg-[#282828] border border-slate-300 dark:border-transparent rounded-xl text-xs text-slate-900 dark:text-white focus:outline-none focus:border-emerald-600 dark:focus:border-[#1DB954]"
                    >
                      {activePersonnelList.map((p) => (
                        <option key={p.id} value={p.id}>
                          {p.name} ({p.role === 'admin' ? 'مدیر' : 'کارشناس'})
                        </option>
                      ))}
                    </select>
                  </div>
                )}
                <div>
                  <PersianDatePicker
                    label="تاریخ روز کاری (شمسی)"
                    value={reportDate}
                    onChange={(iso) => setReportDate(iso || new Date().toISOString().split('T')[0])}
                  />
                </div>
              </div>

              {/* Counters (optional, default empty) */}
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 p-4 rounded-xl bg-slate-50 dark:bg-[#121212] border border-slate-200 dark:border-[#282828]">
                <div>
                  <label className="block text-[11px] font-semibold text-slate-600 dark:text-[#B3B3B3] mb-1">
                    تعداد کل تماس‌ها
                  </label>
                  <input
                    type="text"
                    inputMode="numeric"
                    pattern="[0-9]*"
                    dir="ltr"
                    value={callsCount}
                    placeholder="خالی"
                    onChange={(e) => setCallsCount(sanitizeDigits(e.target.value))}
                    onFocus={(e) => handleNumericFocus(e, () => setCallsCount(''))}
                    className="w-full h-9 px-3 bg-white dark:bg-[#282828] border border-slate-300 dark:border-transparent rounded-lg font-mono tabular-nums text-center text-xs text-slate-900 dark:text-white placeholder:text-slate-400 dark:placeholder:text-[#666] focus:outline-none focus:border-emerald-600 dark:focus:border-[#1DB954]"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-slate-600 dark:text-[#B3B3B3] mb-1">
                    تماس‌های موفق
                  </label>
                  <input
                    type="text"
                    inputMode="numeric"
                    pattern="[0-9]*"
                    dir="ltr"
                    value={successfulContacts}
                    placeholder="خالی"
                    onChange={(e) => setSuccessfulContacts(sanitizeDigits(e.target.value))}
                    onFocus={(e) => handleNumericFocus(e, () => setSuccessfulContacts(''))}
                    className="w-full h-9 px-3 bg-white dark:bg-[#282828] border border-slate-300 dark:border-transparent rounded-lg font-mono tabular-nums text-center text-xs text-slate-900 dark:text-white placeholder:text-slate-400 dark:placeholder:text-[#666] focus:outline-none focus:border-emerald-600 dark:focus:border-[#1DB954]"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-slate-600 dark:text-[#B3B3B3] mb-1">
                    مشتریان جذب شده
                  </label>
                  <input
                    type="text"
                    inputMode="numeric"
                    pattern="[0-9]*"
                    dir="ltr"
                    value={leadsConverted}
                    placeholder="خالی"
                    onChange={(e) => setLeadsConverted(sanitizeDigits(e.target.value))}
                    onFocus={(e) => handleNumericFocus(e, () => setLeadsConverted(''))}
                    className="w-full h-9 px-3 bg-white dark:bg-[#282828] border border-slate-300 dark:border-transparent rounded-lg font-mono tabular-nums text-center text-xs text-emerald-600 dark:text-[#1DB954] placeholder:text-slate-400 dark:placeholder:text-[#666] font-bold focus:outline-none focus:border-emerald-600 dark:focus:border-[#1DB954]"
                  />
                </div>
              </div>

              {/* Hourly Work Logs Section (ساعت ۹ الی ۲۰) */}
              <div className="p-4 rounded-2xl bg-slate-50 dark:bg-[#121212] border border-slate-200 dark:border-[#282828] space-y-3">
                <div className="flex items-center justify-between">
                  <div className="text-xs font-bold text-slate-900 dark:text-white flex items-center gap-2">
                    <Clock className="w-4 h-4 text-emerald-600 dark:text-[#1DB954]" />
                    <span>ثبت گزارش ساعت به ساعت (ساعت ۹ الی ۲۰)</span>
                  </div>
                  <span className="text-[11px] text-slate-500 dark:text-[#A7A7A7]">
                    بازه کاری مورد نظر خود را تکمیل کنید
                  </span>
                </div>

                <div className="space-y-2.5 max-h-80 overflow-y-auto pr-1">
                  {DEFAULT_HOURLY_SLOTS.map((slot) => {
                    const slotVal = hourlyLogs[slot] || '';
                    const lineCount = Math.min(6, Math.max(1, slotVal.split('\n').length));
                    return (
                      <div
                        key={slot}
                        className="p-2.5 rounded-xl bg-white dark:bg-[#1a1a1a] border border-slate-200 dark:border-[#2c2c2c] hover:border-slate-300 dark:hover:border-[#3a3a3a] transition-colors flex flex-col sm:flex-row items-start gap-2 sm:gap-3"
                      >
                        <div className="sm:w-36 shrink-0 sm:pt-2">
                          <span className="text-xs font-bold text-emerald-600 dark:text-[#1DB954] font-mono flex items-center gap-1.5">
                            <span className="w-2 h-2 rounded-full bg-emerald-600 dark:bg-[#1DB954]" />
                            <span>{slot} :</span>
                          </span>
                        </div>
                        <textarea
                          rows={lineCount}
                          value={slotVal}
                          onChange={(e) => {
                            handleHourlyChange(slot, e.target.value);
                            const el = e.currentTarget;
                            el.style.height = 'auto';
                            el.style.height = `${Math.min(180, Math.max(36, el.scrollHeight))}px`;
                          }}
                          placeholder={`شرح فعالیت ${slot} (برای نوشتن موارد زیر هم، کلید Enter بزنید)...`}
                          className="w-full min-h-[36px] py-2 px-3 bg-slate-50 dark:bg-[#282828] border border-slate-300 dark:border-transparent rounded-lg text-xs leading-relaxed text-slate-900 dark:text-white placeholder:text-slate-400 dark:placeholder:text-[#666] resize-y focus:outline-none focus:ring-1 focus:ring-emerald-600 dark:focus:ring-[#1DB954]"
                        />
                      </div>
                    );
                  })}
                </div>
              </div>

              {/* Tasks Summary */}
              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-[#B3B3B3] mb-1.5 flex items-center justify-between">
                  <span>خلاصه و یادداشت تکمیلی اقدامات روزانه</span>
                  <span className="text-[10px] text-slate-400 dark:text-[#777]">
                    (اختیاری - در صورت عدم ورود، از لاگ‌های ساعتی تولید می‌شود)
                  </span>
                </label>
                <textarea
                  rows={2}
                  value={tasksSummary}
                  onChange={(e) => setTasksSummary(e.target.value)}
                  placeholder="یادداشت کلی عملکرد، هماهنگی‌های کلیدی، دستاوردها..."
                  className="w-full p-3 bg-slate-50 dark:bg-[#282828] border border-slate-300 dark:border-transparent rounded-xl text-xs text-slate-900 dark:text-white resize-none focus:outline-none focus:ring-1 focus:ring-emerald-600 dark:focus:ring-[#1DB954]"
                />
              </div>

              {/* Challenges */}
              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-[#B3B3B3] mb-1.5">
                  چالش‌ها، موانع یا نیازمندی‌ها
                </label>
                <input
                  type="text"
                  value={challenges}
                  onChange={(e) => setChallenges(e.target.value)}
                  placeholder="موانع سیستمی، نیاز به مجوز مدیریت، مشکلات با مشتریان..."
                  className="w-full h-9 px-3 bg-slate-50 dark:bg-[#282828] border border-slate-300 dark:border-transparent rounded-xl text-xs text-slate-900 dark:text-white focus:outline-none focus:ring-1 focus:ring-emerald-600 dark:focus:ring-[#1DB954]"
                />
              </div>

              {/* Tomorrow Plan */}
              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-[#B3B3B3] mb-1.5">
                  برنامه کاری فردا
                </label>
                <input
                  type="text"
                  value={tomorrowPlan}
                  onChange={(e) => setTomorrowPlan(e.target.value)}
                  placeholder="مشتریانی که باید تماس گرفته شوند، قراردادهایی که باید بسته شوند..."
                  className="w-full h-9 px-3 bg-slate-50 dark:bg-[#282828] border border-slate-300 dark:border-transparent rounded-xl text-xs text-slate-900 dark:text-white focus:outline-none focus:ring-1 focus:ring-emerald-600 dark:focus:ring-[#1DB954]"
                />
              </div>

              {/* Submit Buttons (Draft vs Submitted) */}
              <div className="pt-4 border-t border-slate-200 dark:border-[#282828] flex flex-wrap items-center justify-between gap-3">
                <button
                  type="button"
                  onClick={handleCloseModal}
                  className="h-9 px-4 rounded-full border border-slate-300 dark:border-[#535353] text-xs text-slate-600 dark:text-[#B3B3B3] hover:text-slate-900 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-[#282828] cursor-pointer"
                >
                  انصراف
                </button>

                <div className="flex items-center gap-2">
                  {/* Button 1: Save as Draft */}
                  {(!editingReport || editingReport.status !== 'submitted') && (
                    <button
                      type="button"
                      disabled={submitting}
                      onClick={() => handleSubmit('draft')}
                      className="h-9 px-4 rounded-full bg-amber-500/15 hover:bg-amber-500/25 border border-amber-500/40 text-amber-700 dark:text-amber-300 font-bold text-xs flex items-center gap-1.5 cursor-pointer transition-colors"
                    >
                      {submitting ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      ) : (
                        <Save className="w-3.5 h-3.5" />
                      )}
                      <span>ذخیره به عنوان پیش‌نویس</span>
                    </button>
                  )}

                  {/* Button 2: Final Submit */}
                  <button
                    type="button"
                    disabled={submitting}
                    onClick={() => handleSubmit('submitted')}
                    className="h-9 px-5 rounded-full bg-emerald-600 hover:bg-emerald-700 dark:bg-[#1DB954] dark:hover:bg-[#1ED760] text-white dark:text-black font-bold text-xs flex items-center gap-1.5 cursor-pointer transition-colors"
                  >
                    {submitting ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : (
                      <Send className="w-3.5 h-3.5 stroke-[2.5]" />
                    )}
                    <span>{editingReport ? 'بروزرسانی و ثبت نهایی' : 'ثبت و ارسال نهایی'}</span>
                  </button>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Super Admin Delete Admin Report Confirm Modal */}
      {isSuperAdmin && deletingReport && (
        <div
          className="fixed inset-0 z-[95] flex items-center justify-center px-3 bg-black/75 backdrop-blur-sm"
          onClick={() => !isDeleting && setDeletingReport(null)}
        >
          <div
            className="bg-white dark:bg-[#181818] border border-slate-200 dark:border-[#282828] rounded-2xl w-full max-w-md p-5 space-y-4 shadow-2xl text-slate-900 dark:text-white"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start gap-3">
              <div className="w-10 h-10 rounded-full bg-rose-500/15 flex items-center justify-center text-rose-600 dark:text-rose-400 shrink-0">
                <Trash2 className="w-5 h-5" />
              </div>
              <div className="space-y-1">
                <h3 className="text-sm font-bold">حذف گزارش عملکرد روزانه</h3>
                <p className="text-xs text-slate-600 dark:text-[#A7A7A7] leading-relaxed">
                  آیا از حذف گزارش روزانه «{deletingReport.personnel_name}» مورخ{' '}
                  {formatPersianDate(deletingReport.report_date)} مطمئن هستید؟ این عملیات غیرقابل بازگشت است.
                </p>
              </div>
            </div>
            {deleteError && (
              <div className="p-2.5 rounded-lg bg-rose-50 dark:bg-rose-950/50 border border-rose-300 dark:border-rose-700 text-xs text-rose-700 dark:text-rose-300">
                {deleteError}
              </div>
            )}
            <div className="flex items-center justify-end gap-2 pt-2">
              <button
                type="button"
                disabled={isDeleting}
                onClick={() => setDeletingReport(null)}
                className="px-4 py-2 rounded-full bg-slate-100 hover:bg-slate-200 dark:bg-[#282828] dark:hover:bg-[#333] text-xs font-semibold cursor-pointer"
              >
                انصراف
              </button>
              <button
                type="button"
                disabled={isDeleting}
                onClick={async () => {
                  setIsDeleting(true);
                  setDeleteError(null);
                  try {
                    const deletedId = deletingReport.id;
                    await deleteAdminReport(deletedId);
                    setDeletingReport(null);
                    setItems((prev) => prev.filter((r) => String(r.id) !== String(deletedId)));
                    setTotalCount((prev) => Math.max(0, prev - 1));
                    window.dispatchEvent(new CustomEvent('crm_admin_report_deleted', { detail: { id: deletedId } }));
                  } catch (err: any) {
                    setDeleteError(err?.message || 'خطا در حذف گزارش عملکرد');
                  } finally {
                    setIsDeleting(false);
                  }
                }}
                className="px-5 py-2 rounded-full bg-rose-600 hover:bg-rose-700 disabled:opacity-60 text-white text-xs font-bold flex items-center gap-1.5 cursor-pointer"
              >
                {isDeleting && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                <span>تایید و حذف</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Super Admin Delete Admin Report Confirm Modal */}
      {isSuperAdmin && deletingReport && (
        <div
          className="fixed inset-0 z-[95] flex items-center justify-center px-3 bg-black/75 backdrop-blur-sm"
          onClick={() => !isDeleting && setDeletingReport(null)}
        >
          <div
            className="bg-white dark:bg-[#181818] border border-slate-200 dark:border-[#282828] rounded-2xl w-full max-w-md p-5 space-y-4 shadow-2xl text-slate-900 dark:text-white"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start gap-3">
              <div className="w-10 h-10 rounded-full bg-rose-500/15 flex items-center justify-center text-rose-600 dark:text-rose-400 shrink-0">
                <Trash2 className="w-5 h-5" />
              </div>
              <div className="space-y-1">
                <h3 className="text-sm font-bold">حذف گزارش عملکرد روزانه</h3>
                <p className="text-xs text-slate-600 dark:text-[#A7A7A7] leading-relaxed">
                  آیا از حذف گزارش روزانه «{deletingReport.personnel_name}» مورخ{' '}
                  {formatPersianDate(deletingReport.report_date)} مطمئن هستید؟ این عملیات غیرقابل بازگشت است.
                </p>
              </div>
            </div>
            {deleteError && (
              <div className="p-2.5 rounded-lg bg-rose-50 dark:bg-rose-950/50 border border-rose-300 dark:border-rose-700 text-xs text-rose-700 dark:text-rose-300">
                {deleteError}
              </div>
            )}
            <div className="flex items-center justify-end gap-2 pt-2">
              <button
                type="button"
                disabled={isDeleting}
                onClick={() => setDeletingReport(null)}
                className="px-4 py-2 rounded-full bg-slate-100 hover:bg-slate-200 dark:bg-[#282828] dark:hover:bg-[#333] text-xs font-semibold cursor-pointer"
              >
                انصراف
              </button>
              <button
                type="button"
                disabled={isDeleting}
                onClick={async () => {
                  setIsDeleting(true);
                  setDeleteError(null);
                  try {
                    const deletedId = deletingReport.id;
                    await deleteAdminReport(deletedId);
                    setDeletingReport(null);
                    setItems((prev) => prev.filter((r) => String(r.id) !== String(deletedId)));
                    setTotalCount((prev) => Math.max(0, prev - 1));
                    window.dispatchEvent(new CustomEvent('crm_admin_report_deleted', { detail: { id: deletedId } }));
                  } catch (err: any) {
                    setDeleteError(err?.message || 'خطا در حذف گزارش عملکرد');
                  } finally {
                    setIsDeleting(false);
                  }
                }}
                className="px-5 py-2 rounded-full bg-rose-600 hover:bg-rose-700 disabled:opacity-60 text-white text-xs font-bold flex items-center gap-1.5 cursor-pointer"
              >
                {isDeleting && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                <span>تایید و حذف</span>
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
