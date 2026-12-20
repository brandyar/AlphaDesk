import { Router, Request, Response } from 'express';
import crypto from 'crypto';
import {
  directusUrl,
  directusAdminToken,
  latestAccessToken,
  adminReportsData,
  setAdminReportsData,
  personnelData,
} from '../config.ts';
import { directusFetch, directusFetchAllPages } from '../directus/client.ts';
import { getRequestUser, matchesTenant } from '../middlewares/auth.middleware.ts';
import { resolvePersonnelId, resolveDirectusTenantId } from '../directus/sync.ts';
import { normalizePersianString } from '../services/phoneNormalizer.ts';
import { AdministrativeReport } from '../types.ts';

const router = Router();

export const DRAFT_SUMMARY_PLACEHOLDER = 'پیش‌نویس در حال تکمیل...';
export const AUTO_SUBMIT_HOUR_TEHRAN = 22; // 10:00 PM Asia/Tehran
const AUTO_SUBMIT_POLL_INTERVAL_MS = 60 * 1000;
const AUTO_SUBMIT_ON_REQUEST_COOLDOWN_MS = 60 * 1000;

let isAutoSubmitRunning = false;
let lastAutoSubmitSweepMs = 0;
let schedulerStarted = false;

function hasDirectusAccess(): boolean {
  return Boolean(directusUrl && (directusAdminToken || latestAccessToken));
}

export function getTehranNowParts(timestampMs: number = Date.now()): {
  dateYmd: string;
  hour: number;
  minute: number;
} {
  const date = new Date(timestampMs);
  try {
    const parts = new Intl.DateTimeFormat('en-CA', {
      timeZone: 'Asia/Tehran',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
    }).formatToParts(date);

    const map: Record<string, string> = {};
    for (const part of parts) {
      if (part.type !== 'literal') {
        map[part.type] = part.value;
      }
    }

    const rawHour = parseInt(map.hour || '0', 10);
    const hour = isNaN(rawHour) ? 0 : rawHour === 24 ? 0 : rawHour;
    const rawMinute = parseInt(map.minute || '0', 10);
    const minute = isNaN(rawMinute) ? 0 : rawMinute;
    const dateYmd = `${map.year || '2026'}-${map.month || '01'}-${map.day || '01'}`;
    return { dateYmd, hour, minute };
  } catch {
    // Fallback: UTC+3:30
    const tehranDate = new Date(timestampMs + 210 * 60 * 1000);
    const dateYmd = tehranDate.toISOString().slice(0, 10);
    return {
      dateYmd,
      hour: tehranDate.getUTCHours(),
      minute: tehranDate.getUTCMinutes(),
    };
  }
}

function extractReportDateYmd(reportDate?: string | null, dateCreated?: string | null): string {
  if (reportDate && typeof reportDate === 'string') {
    const trimmed = reportDate.trim();
    const match = trimmed.match(/^(\d{4}-\d{2}-\d{2})/);
    if (match) return match[1];
  }
  if (dateCreated && typeof dateCreated === 'string') {
    const parsed = Date.parse(dateCreated);
    if (!isNaN(parsed)) {
      return getTehranNowParts(parsed).dateYmd;
    }
  }
  return getTehranNowParts().dateYmd;
}

export function normalizeReportStatus(rawStatus: any): 'draft' | 'submitted' {
  if (rawStatus === null || rawStatus === undefined) {
    return 'submitted';
  }
  let candidate: any = rawStatus;
  if (Array.isArray(candidate) && candidate.length > 0) {
    candidate = candidate[0];
  }
  if (typeof candidate === 'object' && candidate !== null) {
    candidate = candidate.value ?? candidate.status ?? '';
  }
  if (typeof candidate === 'string') {
    let cleaned = candidate.trim();
    // Handle cast-json double-encoded strings such as "\"draft\""
    if ((cleaned.startsWith('"') && cleaned.endsWith('"')) || (cleaned.startsWith("'") && cleaned.endsWith("'"))) {
      try {
        const parsed = JSON.parse(cleaned);
        if (typeof parsed === 'string') {
          cleaned = parsed.trim();
        }
      } catch {
        cleaned = cleaned.slice(1, -1).trim();
      }
    }
    if (cleaned.toLowerCase() === 'draft') {
      return 'draft';
    }
    if (cleaned.toLowerCase() === 'submitted') {
      return 'submitted';
    }
  }
  return 'submitted';
}

function extractPersonnelId(rawPersonnelId: any): string {
  if (rawPersonnelId === null || rawPersonnelId === undefined) return '';
  if (typeof rawPersonnelId === 'object') {
    return String(rawPersonnelId.id ?? '').trim();
  }
  return String(rawPersonnelId).trim();
}

function normalizeIdKey(val?: any): string {
  return extractPersonnelId(val).toLowerCase().replace(/^p-/, '');
}

function matchesReportOwner(
  report: { personnel_id?: any; personnel_name?: string },
  opts: { personnelId?: string; userId?: string; userName?: string; matchedPersonnelId?: string }
): boolean {
  const reportPId = extractPersonnelId(report.personnel_id).toLowerCase();
  const reportRawKey = reportPId.replace(/^p-/, '');

  const candidateIds = [opts.personnelId, opts.userId, opts.matchedPersonnelId]
    .filter(Boolean)
    .map((v) => String(v).trim().toLowerCase());

  for (const cid of candidateIds) {
    if (!cid) continue;
    const rawCid = cid.replace(/^p-/, '');
    if (reportPId && (reportPId === cid || (reportRawKey && rawCid && reportRawKey === rawCid))) {
      return true;
    }
  }

  if (opts.userName && report.personnel_name) {
    const normUser = normalizePersianString(opts.userName);
    const normReportName = normalizePersianString(report.personnel_name);
    if (normUser && normReportName && normUser === normReportName) {
      return true;
    }
  }

  return false;
}

function formatHourlyLogsForDb(hourlyLogs: any): any {
  if (!hourlyLogs) return null;
  if (Array.isArray(hourlyLogs)) {
    return hourlyLogs.length > 0 ? hourlyLogs : null;
  }
  if (typeof hourlyLogs === 'object' && hourlyLogs !== null) {
    return hourlyLogs;
  }
  if (typeof hourlyLogs === 'string') {
    const trimmed = hourlyLogs.trim();
    if (!trimmed) return null;
    try {
      const parsed = JSON.parse(trimmed);
      if (Array.isArray(parsed)) return parsed.length > 0 ? parsed : null;
      if (typeof parsed === 'object' && parsed !== null) return parsed;
      return null;
    } catch {
      return null;
    }
  }
  return null;
}

function buildSafeTasksSummary(
  rawSummary: any,
  hourlyLogs: any,
  status: 'draft' | 'submitted'
): string {
  const trimmed = typeof rawSummary === 'string' ? rawSummary.trim() : '';
  if (trimmed) return trimmed;

  const formattedLogs = formatHourlyLogsForDb(hourlyLogs);
  if (Array.isArray(formattedLogs) && formattedLogs.length > 0) {
    const derived = formattedLogs
      .filter((h: any) => h && typeof h.activity === 'string' && h.activity.trim())
      .map((h: any) => `• ${h.slot || 'فعالیت'}: ${h.activity.trim()}`)
      .join('\n');
    if (derived) return derived;
  }

  return status === 'draft' ? DRAFT_SUMMARY_PLACEHOLDER : 'ثبت گزارش عملکرد روزانه';
}

function parseOptionalCount(raw: any): number | null {
  if (raw === null || raw === undefined || raw === '') return null;
  const num = Number(raw);
  if (!Number.isFinite(num)) return null;
  return Math.max(0, Math.round(num));
}

function normalizeReport(r: any): AdministrativeReport {
  let hourly = r.hourly_logs;
  if (typeof hourly === 'string' && (hourly.startsWith('[') || hourly.startsWith('{'))) {
    try {
      hourly = JSON.parse(hourly);
    } catch {}
  }
  if (!hourly && r.tasks_summary && typeof r.tasks_summary === 'string' && r.tasks_summary.includes('ساعت')) {
    const lines = r.tasks_summary.split('\n');
    const parsed: any[] = [];
    lines.forEach((line: string) => {
      const match = line.match(/(?:•\s*)?(ساعت\s*[\d\u06F0-\u06F9]+\s*(?:الی|تا)\s*[\d\u06F0-\u06F9]+)\s*[:：]\s*(.*)/i);
      if (match) {
        parsed.push({ slot: match[1].trim(), activity: match[2].trim() });
      }
    });
    if (parsed.length > 0) {
      hourly = parsed;
    }
  }

  const pObj = typeof r.personnel_id === 'object' && r.personnel_id !== null ? r.personnel_id : null;
  const normalizedPersonnelId = extractPersonnelId(r.personnel_id);
  const normalizedPersonnelName =
    (typeof r.personnel_name === 'string' && r.personnel_name.trim()) ||
    pObj?.name ||
    'پرسنل شرکت';
  const normalizedTenantId =
    typeof r.tenant_id === 'object' && r.tenant_id !== null
      ? String(r.tenant_id.id ?? '')
      : r.tenant_id !== undefined && r.tenant_id !== null
      ? String(r.tenant_id)
      : undefined;

  return {
    ...r,
    id: String(r.id),
    tenant_id: normalizedTenantId,
    personnel_id: normalizedPersonnelId,
    personnel_name: normalizedPersonnelName,
    report_date: extractReportDateYmd(r.report_date, r.date_created),
    calls_count: parseOptionalCount(r.calls_count),
    successful_contacts: parseOptionalCount(r.successful_contacts),
    leads_converted: parseOptionalCount(r.leads_converted),
    tasks_summary: typeof r.tasks_summary === 'string' ? r.tasks_summary : '',
    challenges: typeof r.challenges === 'string' ? r.challenges : '',
    tomorrow_plan: typeof r.tomorrow_plan === 'string' ? r.tomorrow_plan : '',
    hourly_logs: Array.isArray(hourly) ? hourly : null,
    status: normalizeReportStatus(r.status),
    date_created: r.date_created || new Date().toISOString(),
  };
}

function isDraftDueForAutoSubmit(report: AdministrativeReport, nowMs: number = Date.now()): boolean {
  if (normalizeReportStatus(report.status) !== 'draft') return false;
  const { dateYmd: todayYmd, hour: tehranHour } = getTehranNowParts(nowMs);
  const reportDateYmd = extractReportDateYmd(report.report_date, report.date_created);

  // Any open draft from a previous Tehran calendar day is overdue and must be closed immediately
  if (reportDateYmd < todayYmd) {
    return true;
  }
  // Any open draft for today is closed & submitted automatically at or after 22:00 Tehran time
  if (reportDateYmd === todayYmd && tehranHour >= AUTO_SUBMIT_HOUR_TEHRAN) {
    return true;
  }
  return false;
}

function upsertInMemoryReport(report: AdministrativeReport) {
  const exists = adminReportsData.some((r) => r.id === report.id);
  if (exists) {
    setAdminReportsData(adminReportsData.map((r) => (r.id === report.id ? report : r)));
  } else {
    setAdminReportsData([report, ...adminReportsData]);
  }
}

async function fetchAllAdminReportsFromDirectus(): Promise<AdministrativeReport[]> {
  try {
    const result = await directusFetchAllPages('/items/administrative_reports?sort=-report_date,-date_created');
    if (result && Array.isArray(result.data)) {
      return result.data.map(normalizeReport);
    }
  } catch {
    const fallback = await directusFetchAllPages('/items/administrative_reports?sort=-report_date');
    if (fallback && Array.isArray(fallback.data)) {
      return fallback.data.map(normalizeReport);
    }
  }
  return [];
}

/**
 * Closes and final-submits every open daily report draft whose report_date
 * is before today (Tehran) or is today at/after 22:00 (10 PM Tehran time).
 */
export async function autoSubmitExpiredAdminReportDrafts(options?: {
  force?: boolean;
}): Promise<{ submittedCount: number }> {
  const nowMs = Date.now();
  if (isAutoSubmitRunning) {
    return { submittedCount: 0 };
  }
  const nowParts = getTehranNowParts(nowMs);
  const lastParts = lastAutoSubmitSweepMs > 0 ? getTehranNowParts(lastAutoSubmitSweepMs) : null;
  const crossedCutoffBoundary = Boolean(
    lastParts &&
      ((nowParts.dateYmd > lastParts.dateYmd) ||
        (nowParts.dateYmd === lastParts.dateYmd &&
          nowParts.hour >= AUTO_SUBMIT_HOUR_TEHRAN &&
          lastParts.hour < AUTO_SUBMIT_HOUR_TEHRAN))
  );

  if (
    !options?.force &&
    !crossedCutoffBoundary &&
    nowMs - lastAutoSubmitSweepMs < AUTO_SUBMIT_ON_REQUEST_COOLDOWN_MS
  ) {
    return { submittedCount: 0 };
  }

  isAutoSubmitRunning = true;
  lastAutoSubmitSweepMs = nowMs;
  const submittedIds = new Set<string>();

  try {
    // 1. Always sweep in-memory store
    if (adminReportsData.length > 0) {
      let memoryChanged = false;
      const updatedMemory = adminReportsData.map((r) => {
        if (isDraftDueForAutoSubmit(r, nowMs)) {
          memoryChanged = true;
          submittedIds.add(r.id);
          return {
            ...r,
            tasks_summary:
              r.tasks_summary && r.tasks_summary !== DRAFT_SUMMARY_PLACEHOLDER
                ? r.tasks_summary
                : buildSafeTasksSummary('', r.hourly_logs, 'submitted'),
            status: 'submitted' as const,
          };
        }
        return r;
      });
      if (memoryChanged) {
        setAdminReportsData(updatedMemory);
      }
    }

    // 2. Sweep Directus database
    if (hasDirectusAccess()) {
      const allReports = await fetchAllAdminReportsFromDirectus();
      const dueDrafts = allReports.filter((r) => isDraftDueForAutoSubmit(r, nowMs));

      for (const draft of dueDrafts) {
        const patchBody: Record<string, any> = {
          status: 'submitted',
        };
        if (!draft.tasks_summary || draft.tasks_summary.trim() === DRAFT_SUMMARY_PLACEHOLDER) {
          patchBody.tasks_summary = buildSafeTasksSummary('', draft.hourly_logs, 'submitted');
        }

        try {
          await directusFetch(`/items/administrative_reports/${encodeURIComponent(draft.id)}`, {
            method: 'PATCH',
            body: JSON.stringify(patchBody),
          });
          submittedIds.add(draft.id);
        } catch (patchErr: any) {
          console.warn(
            `[AdminReports Auto-Submit] Failed to auto-submit draft ${draft.id}:`,
            patchErr?.message || patchErr
          );
        }
      }
    }

    if (submittedIds.size > 0) {
      console.log(
        `[AdminReports Auto-Submit] Automatically closed and submitted ${submittedIds.size} daily report draft(s) at Tehran cutoff (${AUTO_SUBMIT_HOUR_TEHRAN}:00).`
      );
    }
  } catch (err: any) {
    console.warn('[AdminReports Auto-Submit] Sweep warning:', err?.message || err);
  } finally {
    isAutoSubmitRunning = false;
  }

  return { submittedCount: submittedIds.size };
}

export function startAdminReportAutoSubmitScheduler() {
  if (schedulerStarted) return;
  schedulerStarted = true;

  // Startup catch-up sweep (e.g. if server restarted after 22:00 Tehran)
  const initialTimer = setTimeout(() => {
    autoSubmitExpiredAdminReportDrafts({ force: true }).catch(() => {});
  }, 5000);
  if (typeof initialTimer.unref === 'function') {
    initialTimer.unref();
  }

  // Poll every 60 seconds so drafts close right at 22:00 Asia/Tehran
  const intervalTimer = setInterval(() => {
    const { hour } = getTehranNowParts();
    // Run every minute during the 22:00-23:59 cutoff window, and every 15 minutes otherwise for overdue catch-up
    const isCutoffWindow = hour >= AUTO_SUBMIT_HOUR_TEHRAN;
    const elapsedSinceLast = Date.now() - lastAutoSubmitSweepMs;
    if (isCutoffWindow || elapsedSinceLast >= 15 * 60 * 1000) {
      autoSubmitExpiredAdminReportDrafts({ force: isCutoffWindow }).catch(() => {});
    }
  }, AUTO_SUBMIT_POLL_INTERVAL_MS);

  if (typeof intervalTimer.unref === 'function') {
    intervalTimer.unref();
  }
}

function sortReportsForDisplay(reports: AdministrativeReport[]): AdministrativeReport[] {
  return [...reports].sort((a, b) => {
    // Open drafts always surface first so users never miss or lose them across days/pages
    const aIsDraft = a.status === 'draft' ? 1 : 0;
    const bIsDraft = b.status === 'draft' ? 1 : 0;
    if (aIsDraft !== bIsDraft) return bIsDraft - aIsDraft;

    const dateCmp = String(b.report_date || '').localeCompare(String(a.report_date || ''));
    if (dateCmp !== 0) return dateCmp;

    return String(b.date_created || '').localeCompare(String(a.date_created || ''));
  });
}

function resolveMatchedPersonnelId(personnelId?: string, userId?: string): string {
  const cleanPId = personnelId ? String(personnelId).trim().toLowerCase() : '';
  const rawPId = cleanPId.replace(/^p-/, '');
  const cleanUId = userId ? String(userId).trim().toLowerCase() : '';
  const pMatch = personnelData.find((p) => {
    const pid = String(p.id || '').toLowerCase();
    const pUid = String(p.user_id || '').toLowerCase();
    return (
      (cleanPId && (pid === cleanPId || pid.replace(/^p-/, '') === rawPId)) ||
      (cleanUId && (pUid === cleanUId || pid === cleanUId))
    );
  });
  return pMatch?.id ? String(pMatch.id) : '';
}

function isValidReportId(id: string): boolean {
  return typeof id === 'string' && id.trim().length > 0 && id.trim().length <= 128 && /^[a-zA-Z0-9_-]+$/.test(id.trim());
}

// GET /api/administrative-reports and alias /api/admin-reports
const getHandler = async (req: Request, res: Response) => {
  const reqUser = getRequestUser(req);
  const {
    userId,
    personnelId,
    isAdmin,
    userName,
    tenantId,
    reportViewScope,
    visibleReportPersonnelIds,
    isAuthenticated,
  } = reqUser;

  if (!isAuthenticated) {
    return res.status(401).json({ error: 'لطفاً ابتدا وارد حساب کاربری خود شوید.' });
  }

  // Trigger a fast, rate-limited catch-up sweep so overdue / post-22:00 drafts close even after idle periods
  await Promise.race([
    autoSubmitExpiredAdminReportDrafts({ force: false }),
    new Promise((resolve) => setTimeout(resolve, 2500)),
  ]).catch(() => {});

  let reports: AdministrativeReport[] = [];

  if (hasDirectusAccess()) {
    try {
      reports = await fetchAllAdminReportsFromDirectus();
    } catch (e: any) {
      return res.status(502).json({ error: `خطا در دریافت گزارش‌های اداری از پایگاه داده مرکزی: ${e.message}` });
    }
  } else {
    reports = adminReportsData.map(normalizeReport);
  }

  if (tenantId && tenantId !== 'all') {
    reports = reports.filter((r) => matchesTenant(r.tenant_id, tenantId));
  }

  const matchedPId = resolveMatchedPersonnelId(personnelId, userId);

  if (!isAdmin) {
    const scope = reportViewScope || 'own_only';
    if (scope === 'own_only') {
      reports = reports.filter((r) =>
        matchesReportOwner(r, { personnelId, userId, userName, matchedPersonnelId: matchedPId })
      );
    } else if (scope === 'specific_personnel') {
      const allowedNormalized = new Set(
        [personnelId, userId, matchedPId, ...(visibleReportPersonnelIds || [])]
          .filter(Boolean)
          .map((id) => normalizeIdKey(id))
      );
      reports = reports.filter((r) => {
        const rKey = normalizeIdKey(r.personnel_id);
        return (
          (rKey && allowedNormalized.has(rKey)) ||
          matchesReportOwner(r, { personnelId, userId, userName, matchedPersonnelId: matchedPId })
        );
      });
    }
    // if scope === 'all', keep all tenant reports
  }

  // Optional search query
  const rawSearch = typeof req.query.search === 'string' ? req.query.search.trim() : '';
  if (rawSearch) {
    const q = normalizePersianString(rawSearch);
    reports = reports.filter((r) => {
      const haystack = normalizePersianString(
        `${r.personnel_name} ${r.tasks_summary} ${r.challenges} ${r.tomorrow_plan} ${r.report_date}`
      );
      return haystack.includes(q);
    });
  }

  reports = sortReportsForDisplay(reports);

  // Support true server-side pagination when page or limit is requested
  const wantsPagination = req.query.page !== undefined || req.query.limit !== undefined;
  const wantsAll = req.query.all === 'true';

  if (wantsPagination && !wantsAll) {
    const totalCount = reports.length;
    const page = Math.max(1, parseInt(String(req.query.page || '1'), 10) || 1);
    const limit = Math.min(200, Math.max(1, parseInt(String(req.query.limit || '25'), 10) || 25));
    const totalPages = Math.max(1, Math.ceil(totalCount / limit));
    const safePage = Math.min(page, totalPages);
    const startIdx = (safePage - 1) * limit;
    const sliced = reports.slice(startIdx, startIdx + limit);

    return res.json({
      data: sliced,
      meta: {
        filter_count: totalCount,
        total_count: totalCount,
        page: safePage,
        limit,
        total_pages: totalPages,
      },
    });
  }

  return res.json(reports);
};

router.get('/api/administrative-reports', getHandler);
router.get('/api/admin-reports', getHandler);

// POST /api/administrative-reports and alias /api/admin-reports
const postHandler = async (req: Request, res: Response) => {
  const payload = req.body || {};
  const reqUser = getRequestUser(req);
  const { userId, personnelId, userName, tenantId, isAdmin, isPersonnelAdmin, isAuthenticated } = reqUser;

  if (!isAuthenticated) {
    return res.status(401).json({ error: 'لطفاً ابتدا وارد حساب کاربری خود شوید.' });
  }

  const nowIso = new Date().toISOString();
  const status: 'draft' | 'submitted' = payload.status === 'submitted' ? 'submitted' : 'draft';

  // Non-admin staff can only submit/save reports for themselves
  const canActForOthers = Boolean(isAdmin || isPersonnelAdmin);
  const rawPId = canActForOthers ? (payload.personnel_id || personnelId || userId) : (personnelId || userId);
  const rawPName = canActForOthers ? (payload.personnel_name || userName) : (userName || payload.personnel_name);
  const resolved = await resolvePersonnelId(rawPId, rawPName);

  const targetTenantId = (isAdmin && payload.tenant_id) ? payload.tenant_id : (tenantId && tenantId !== 'all' ? tenantId : 'default');
  const dbHourlyLogs = formatHourlyLogsForDb(payload.hourly_logs);
  const reportDateYmd = extractReportDateYmd(payload.report_date, nowIso);
  const safeTasksSummary = buildSafeTasksSummary(payload.tasks_summary, dbHourlyLogs, status);

  const newAdmId =
    payload.id && typeof payload.id === 'string' && isValidReportId(payload.id) && payload.id.length >= 10
      ? payload.id.trim()
      : crypto.randomUUID();

  const newReport: AdministrativeReport = {
    id: newAdmId,
    tenant_id: targetTenantId,
    personnel_id: resolved.personnelId || personnelId || userId || 'p-1',
    personnel_name: resolved.personnelName || rawPName || 'پرسنل شرکت',
    report_date: reportDateYmd,
    calls_count: parseOptionalCount(payload.calls_count),
    successful_contacts: parseOptionalCount(payload.successful_contacts),
    leads_converted: parseOptionalCount(payload.leads_converted),
    tasks_summary: safeTasksSummary,
    challenges: typeof payload.challenges === 'string' ? payload.challenges : '',
    tomorrow_plan: typeof payload.tomorrow_plan === 'string' ? payload.tomorrow_plan : '',
    hourly_logs: dbHourlyLogs as any,
    status,
    date_created: nowIso,
  };

  if (hasDirectusAccess()) {
    // Prevent duplicate open drafts for the same personnel on the same report_date
    try {
      const existingAll = await fetchAllAdminReportsFromDirectus();
      const targetPKey = normalizeIdKey(newReport.personnel_id);
      const existingDraft = existingAll.find(
        (r) =>
          r.status === 'draft' &&
          extractReportDateYmd(r.report_date, r.date_created) === reportDateYmd &&
          normalizeIdKey(r.personnel_id) === targetPKey &&
          matchesTenant(r.tenant_id, targetTenantId)
      );

      if (existingDraft) {
        const updatePayload: Record<string, any> = {
          report_date: newReport.report_date,
          calls_count: newReport.calls_count,
          successful_contacts: newReport.successful_contacts,
          leads_converted: newReport.leads_converted,
          tasks_summary: newReport.tasks_summary,
          challenges: newReport.challenges,
          tomorrow_plan: newReport.tomorrow_plan,
          hourly_logs: dbHourlyLogs,
          status: newReport.status,
        };
        try {
          const patched = await directusFetch(
            `/items/administrative_reports/${encodeURIComponent(existingDraft.id)}`,
            {
              method: 'PATCH',
              body: JSON.stringify(updatePayload),
            }
          );
          const normalized = normalizeReport(patched?.data || { ...existingDraft, ...updatePayload });
          upsertInMemoryReport(normalized);
          return res.status(200).json(normalized);
        } catch (mergePatchErr: any) {
          const msg = (mergePatchErr?.message || '').toLowerCase();
          if (msg.includes('hourly_logs') || msg.includes('type json') || msg.includes('syntax for type json')) {
            delete updatePayload.hourly_logs;
            const patched = await directusFetch(
              `/items/administrative_reports/${encodeURIComponent(existingDraft.id)}`,
              {
                method: 'PATCH',
                body: JSON.stringify(updatePayload),
              }
            );
            const normalized = normalizeReport({
              ...(patched?.data || { ...existingDraft, ...updatePayload }),
              hourly_logs: dbHourlyLogs,
            });
            upsertInMemoryReport(normalized);
            return res.status(200).json(normalized);
          }
          throw mergePatchErr;
        }
      }
    } catch (dedupErr: any) {
      console.warn('Admin report draft deduplication warning:', dedupErr?.message || dedupErr);
    }

    const directusReportPayload: Record<string, any> = {
      id: newReport.id,
      tenant_id: resolveDirectusTenantId(targetTenantId),
      personnel_id: newReport.personnel_id,
      personnel_name: newReport.personnel_name,
      report_date: newReport.report_date,
      calls_count: newReport.calls_count,
      successful_contacts: newReport.successful_contacts,
      leads_converted: newReport.leads_converted,
      tasks_summary: newReport.tasks_summary,
      challenges: newReport.challenges,
      tomorrow_plan: newReport.tomorrow_plan,
      hourly_logs: newReport.hourly_logs,
      status: newReport.status,
      date_created: newReport.date_created,
    };

    try {
      const created = await directusFetch('/items/administrative_reports', {
        method: 'POST',
        body: JSON.stringify(directusReportPayload),
      });
      const normalized = normalizeReport(created?.data || newReport);
      upsertInMemoryReport(normalized);
      return res.status(201).json(normalized);
    } catch (err: any) {
      const errStr = (err.message || '').toLowerCase();
      if (errStr.includes('hourly_logs') || errStr.includes('type json') || errStr.includes('syntax for type json')) {
        try {
          const { hourly_logs, ...fallbackReport } = directusReportPayload;
          const created = await directusFetch('/items/administrative_reports', {
            method: 'POST',
            body: JSON.stringify(fallbackReport),
          });
          const normalized = normalizeReport({
            ...(created?.data || fallbackReport),
            hourly_logs: newReport.hourly_logs,
          });
          upsertInMemoryReport(normalized);
          return res.status(201).json(normalized);
        } catch (fbErr: any) {
          console.error('Fallback admin report create error:', fbErr.message);
        }
      }
      console.error('Admin report create error:', err.message);
      return res.status(500).json({
        error: 'ADMIN_REPORT_FAILED',
        message: `خطا در ثبت گزارش اداری در پایگاه داده مرکزی: ${err.message}`,
      });
    }
  }

  // Offline / In-memory persistence (prevent duplicate open drafts too)
  const targetPKey = normalizeIdKey(newReport.personnel_id);
  const existingMemDraft = adminReportsData.find(
    (r) =>
      normalizeReportStatus(r.status) === 'draft' &&
      extractReportDateYmd(r.report_date, r.date_created) === reportDateYmd &&
      normalizeIdKey(r.personnel_id) === targetPKey &&
      matchesTenant(r.tenant_id, targetTenantId)
  );
  if (existingMemDraft) {
    const merged: AdministrativeReport = normalizeReport({
      ...existingMemDraft,
      ...newReport,
      id: existingMemDraft.id,
      date_created: existingMemDraft.date_created,
    });
    upsertInMemoryReport(merged);
    return res.status(200).json(merged);
  }

  upsertInMemoryReport(newReport);
  return res.status(201).json(newReport);
};

router.post('/api/administrative-reports', postHandler);
router.post('/api/admin-reports', postHandler);

// PATCH /api/administrative-reports/:id and alias /api/admin-reports/:id
const patchHandler = async (req: Request, res: Response) => {
  const { id } = req.params;
  if (!isValidReportId(id)) {
    return res.status(400).json({ error: 'شناسه گزارش اداری نامعتبر است.' });
  }

  const payload = req.body || {};
  const reqUser = getRequestUser(req);
  const {
    isAdmin,
    isSuperAdmin,
    isPersonnelAdmin,
    tenantId,
    userId,
    personnelId,
    userName,
    isAuthenticated,
  } = reqUser;

  if (!isAuthenticated) {
    return res.status(401).json({ error: 'لطفاً ابتدا وارد حساب کاربری خود شوید.' });
  }

  const matchedPId = resolveMatchedPersonnelId(personnelId, userId);
  const nextStatus: 'draft' | 'submitted' | undefined =
    payload.status === 'submitted'
      ? 'submitted'
      : payload.status === 'draft'
      ? 'draft'
      : undefined;

  if (hasDirectusAccess()) {
    try {
      const existingRes = await directusFetch(`/items/administrative_reports/${encodeURIComponent(id)}`).catch(() => null);
      const existingNormalized = existingRes?.data ? normalizeReport(existingRes.data) : null;

      if (existingNormalized) {
        // Enforce tenant isolation
        if (!isSuperAdmin && tenantId && tenantId !== 'all' && !matchesTenant(existingNormalized.tenant_id, tenantId)) {
          return res.status(403).json({ error: 'دسترسی به این گزارش در سازمان انتخاب‌شده مجاز نیست.' });
        }

        // Enforce ownership for non-admin staff
        const canEditOthers = Boolean(isAdmin || isPersonnelAdmin);
        if (
          !canEditOthers &&
          !matchesReportOwner(existingNormalized, {
            personnelId,
            userId,
            userName,
            matchedPersonnelId: matchedPId,
          })
        ) {
          return res.status(403).json({ error: 'شما فقط مجاز به ویرایش پیش‌نویس گزارش‌های خود هستید.' });
        }

        if (existingNormalized.status === 'submitted' && !isSuperAdmin) {
          return res.status(403).json({ error: 'فقط سوپر ادمین مجاز به ویرایش گزارش ثبت نهایی شده است.' });
        }
      }

      const effectiveStatus: 'draft' | 'submitted' = nextStatus || existingNormalized?.status || 'draft';
      const formattedHourlyLogs =
        payload.hourly_logs !== undefined ? formatHourlyLogsForDb(payload.hourly_logs) : undefined;

      // Only send columns that actually exist in Directus administrative_reports schema (no date_updated!)
      const updateData: Record<string, any> = {
        report_date: payload.report_date ? extractReportDateYmd(payload.report_date) : undefined,
        calls_count: payload.calls_count !== undefined ? parseOptionalCount(payload.calls_count) : undefined,
        successful_contacts:
          payload.successful_contacts !== undefined ? parseOptionalCount(payload.successful_contacts) : undefined,
        leads_converted:
          payload.leads_converted !== undefined ? parseOptionalCount(payload.leads_converted) : undefined,
        tasks_summary:
          payload.tasks_summary !== undefined || formattedHourlyLogs !== undefined
            ? buildSafeTasksSummary(
                payload.tasks_summary !== undefined ? payload.tasks_summary : existingNormalized?.tasks_summary,
                formattedHourlyLogs !== undefined ? formattedHourlyLogs : existingNormalized?.hourly_logs,
                effectiveStatus
              )
            : undefined,
        challenges: payload.challenges !== undefined ? String(payload.challenges || '') : undefined,
        tomorrow_plan: payload.tomorrow_plan !== undefined ? String(payload.tomorrow_plan || '') : undefined,
        hourly_logs: formattedHourlyLogs,
        status: nextStatus,
      };

      if (isAdmin && payload.tenant_id) {
        updateData.tenant_id = resolveDirectusTenantId(payload.tenant_id);
      }

      Object.keys(updateData).forEach((k) => updateData[k] === undefined && delete updateData[k]);

      let updatedData: any;
      try {
        const updated = await directusFetch(`/items/administrative_reports/${encodeURIComponent(id)}`, {
          method: 'PATCH',
          body: JSON.stringify(updateData),
        });
        updatedData = updated?.data || { ...(existingNormalized || { id }), ...updateData };
      } catch (patchErr: any) {
        const patchErrStr = (patchErr.message || '').toLowerCase();
        if (patchErrStr.includes('not found') || patchErrStr.includes('404') || patchErrStr.includes('forbidden')) {
          // Record did not exist in Directus yet — insert it cleanly
          const canActForOthers = Boolean(isAdmin || isPersonnelAdmin);
          const targetTenantId =
            isAdmin && payload.tenant_id
              ? payload.tenant_id
              : tenantId && tenantId !== 'all'
              ? tenantId
              : 'default';
          const resolved = await resolvePersonnelId(
            canActForOthers ? (payload.personnel_id || personnelId || userId) : (personnelId || userId),
            canActForOthers ? (payload.personnel_name || userName) : (userName || payload.personnel_name)
          );
          const insertStatus: 'draft' | 'submitted' = nextStatus || 'draft';
          const insertHourly = formatHourlyLogsForDb(payload.hourly_logs);
          const insertPayload = {
            id,
            tenant_id: resolveDirectusTenantId(targetTenantId),
            personnel_id: resolved.personnelId || personnelId || userId || 'p-1',
            personnel_name: resolved.personnelName || payload.personnel_name || userName || 'پرسنل شرکت',
            report_date: extractReportDateYmd(payload.report_date),
            calls_count: parseOptionalCount(payload.calls_count),
            successful_contacts: parseOptionalCount(payload.successful_contacts),
            leads_converted: parseOptionalCount(payload.leads_converted),
            tasks_summary: buildSafeTasksSummary(payload.tasks_summary, insertHourly, insertStatus),
            challenges: typeof payload.challenges === 'string' ? payload.challenges : '',
            tomorrow_plan: typeof payload.tomorrow_plan === 'string' ? payload.tomorrow_plan : '',
            hourly_logs: insertHourly,
            status: insertStatus,
            date_created: new Date().toISOString(),
          };
          const created = await directusFetch('/items/administrative_reports', {
            method: 'POST',
            body: JSON.stringify(insertPayload),
          });
          const normalizedCreated = normalizeReport(created?.data || insertPayload);
          upsertInMemoryReport(normalizedCreated);
          return res.json(normalizedCreated);
        } else if (
          patchErrStr.includes('hourly_logs') ||
          patchErrStr.includes('type json') ||
          patchErrStr.includes('syntax for type json')
        ) {
          delete updateData.hourly_logs;
          const updatedFallback = await directusFetch(`/items/administrative_reports/${encodeURIComponent(id)}`, {
            method: 'PATCH',
            body: JSON.stringify(updateData),
          });
          updatedData = {
            ...(updatedFallback?.data || { ...(existingNormalized || { id }), ...updateData }),
            hourly_logs: payload.hourly_logs,
          };
        } else {
          throw patchErr;
        }
      }

      const normalizedUpdated = normalizeReport(updatedData);
      upsertInMemoryReport(normalizedUpdated);
      return res.json(normalizedUpdated);
    } catch (err: any) {
      return res.status(500).json({ error: `خطا در ویرایش گزارش اداری: ${err.message}` });
    }
  }

  // Offline / In-memory store update
  const existingIdx = adminReportsData.findIndex((r) => r.id === id);
  if (existingIdx !== -1) {
    const existing = normalizeReport(adminReportsData[existingIdx]);
    if (!isSuperAdmin && tenantId && tenantId !== 'all' && !matchesTenant(existing.tenant_id, tenantId)) {
      return res.status(403).json({ error: 'دسترسی به این گزارش در سازمان انتخاب‌شده مجاز نیست.' });
    }
    const canEditOthers = Boolean(isAdmin || isPersonnelAdmin);
    if (
      !canEditOthers &&
      !matchesReportOwner(existing, { personnelId, userId, userName, matchedPersonnelId: matchedPId })
    ) {
      return res.status(403).json({ error: 'شما فقط مجاز به ویرایش پیش‌نویس گزارش‌های خود هستید.' });
    }
    if (existing.status === 'submitted' && !isSuperAdmin) {
      return res.status(403).json({ error: 'فقط سوپر ادمین مجاز به ویرایش گزارش ثبت نهایی شده است.' });
    }
    const merged = normalizeReport({
      ...existing,
      ...payload,
      id: existing.id,
      calls_count: payload.calls_count !== undefined ? parseOptionalCount(payload.calls_count) : existing.calls_count,
      successful_contacts:
        payload.successful_contacts !== undefined
          ? parseOptionalCount(payload.successful_contacts)
          : existing.successful_contacts,
      leads_converted:
        payload.leads_converted !== undefined ? parseOptionalCount(payload.leads_converted) : existing.leads_converted,
      status: nextStatus || existing.status,
      tasks_summary: buildSafeTasksSummary(
        payload.tasks_summary !== undefined ? payload.tasks_summary : existing.tasks_summary,
        payload.hourly_logs !== undefined ? payload.hourly_logs : existing.hourly_logs,
        nextStatus || existing.status || 'draft'
      ),
    });
    upsertInMemoryReport(merged);
    return res.json(merged);
  }

  const createdFallback = normalizeReport({
    id,
    tenant_id: tenantId && tenantId !== 'all' ? tenantId : 'default',
    personnel_id: personnelId || userId || 'p-1',
    personnel_name: userName || payload.personnel_name || 'پرسنل شرکت',
    ...payload,
    status: nextStatus || 'draft',
    date_created: new Date().toISOString(),
  });
  upsertInMemoryReport(createdFallback);
  return res.json(createdFallback);
};

router.patch('/api/administrative-reports/:id', patchHandler);
router.patch('/api/admin-reports/:id', patchHandler);

// DELETE /api/administrative-reports/:id and alias /api/admin-reports/:id (STRICTLY Super Admin ONLY)
const deleteHandler = async (req: Request, res: Response) => {
  const reqUser = getRequestUser(req);
  if (!reqUser.isAuthenticated) {
    return res.status(401).json({ error: 'لطفاً ابتدا وارد حساب کاربری خود شوید.' });
  }
  if (!reqUser.isSuperAdmin) {
    return res.status(403).json({ error: 'فقط سوپر ادمین مجاز به حذف گزارش عملکرد روزانه است.' });
  }

  const { id } = req.params;
  if (!isValidReportId(id)) {
    return res.status(400).json({ error: 'شناسه گزارش اداری نامعتبر است.' });
  }

  if (hasDirectusAccess()) {
    try {
      await directusFetch(`/items/administrative_reports/${encodeURIComponent(id)}`, {
        method: 'DELETE',
      });
    } catch (err: any) {
      const msg = String(err?.message || '').toLowerCase();
      if (!msg.includes('404') && !msg.includes('not found')) {
        return res.status(500).json({ error: `خطا در حذف گزارش اداری: ${err.message}` });
      }
    }
  }

  setAdminReportsData(adminReportsData.filter((r) => String(r.id) !== String(id)));
  return res.status(204).send();
};

router.delete('/api/administrative-reports/:id', deleteHandler);
router.delete('/api/admin-reports/:id', deleteHandler);

export default router;
