import { Router, Request, Response } from 'express';
import crypto from 'crypto';
import {
  directusUrl,
  directusAdminToken,
  reportsData,
  customersData,
} from '../config.ts';
import { directusFetch, directusFetchAllPages, directusSafeBatchPatch } from '../directus/client.ts';
import {
  ensureCustomersCache,
  ensureReportsCache,
  invalidateCustomersCache,
  invalidateReportsCache,
  getNeverExpiringPersonnelIds,
  isMarketerNeverExpiring,
} from '../directus/cache.ts';
import { getSafeDirectusPersonnelForeignKey, resolveDirectusTenantId, buildDirectusTenantFilter } from '../directus/sync.ts';
import { cleanCustomerPayloadForDirectus, normalizePersianString } from '../services/phoneNormalizer.ts';
import { getRequestUser, getRequestTenantId, matchesTenant } from '../middlewares/auth.middleware.ts';
import {
  CustomerReport,
  ReportCommissionType,
  ManualCommissionStatus,
  UnitCommissionItem,
} from '../types.ts';
import { invalidateDashboardSummaryCache } from './system.routes.ts';
import { invalidateAnalyticsCache } from './analytics.routes.ts';

export function normalizeCommissionType(raw: any): ReportCommissionType {
  if (!raw) return 'percentage';
  if (Array.isArray(raw)) {
    const first = raw.find((v) => typeof v === 'string' && v.trim());
    if (first && String(first).trim().toLowerCase() === 'unit') return 'unit';
    return 'percentage';
  }
  if (typeof raw === 'string') {
    const trimmed = raw.trim();
    if (trimmed.startsWith('[')) {
      try {
        const parsed = JSON.parse(trimmed);
        return normalizeCommissionType(parsed);
      } catch {}
    }
    const clean = trimmed.replace(/^"+|"+$/g, '').toLowerCase();
    if (clean === 'unit') return 'unit';
  }
  return 'percentage';
}

export function parseUnitCommissionItems(raw: any): UnitCommissionItem[] {
  if (!raw) return [];
  let arr: any = raw;
  if (typeof raw === 'string') {
    try {
      arr = JSON.parse(raw);
    } catch {
      return [];
    }
  }
  if (!Array.isArray(arr)) return [];
  return arr
    .filter((item) => item && typeof item === 'object')
    .map((item, idx) => {
      const qty = Number(item.quantity);
      const safeQty = Number.isFinite(qty) && qty > 0 ? Math.round(qty) : 1;
      const unitComm = Number(item.unit_commission);
      const safeUnitComm = Number.isFinite(unitComm) && unitComm >= 0 ? Math.round(unitComm) : 0;
      const totalComm = Math.round(safeQty * safeUnitComm);

      const rawStatus = String(item.status || 'pending');
      const status: 'pending' | 'approved' | 'rejected' =
        rawStatus === 'approved' || rawStatus === 'rejected' ? rawStatus : 'pending';

      const appQtyRaw = item.approved_quantity !== undefined && item.approved_quantity !== null ? Number(item.approved_quantity) : null;
      const approved_quantity = appQtyRaw !== null && Number.isFinite(appQtyRaw) && appQtyRaw >= 0 ? Math.round(appQtyRaw) : null;

      const appUnitRaw = item.approved_unit_commission !== undefined && item.approved_unit_commission !== null ? Number(item.approved_unit_commission) : null;
      const approved_unit_commission = appUnitRaw !== null && Number.isFinite(appUnitRaw) && appUnitRaw >= 0 ? Math.round(appUnitRaw) : null;

      let approved_total_commission: number | null = null;
      if (status === 'approved') {
        const finalQty = approved_quantity !== null ? approved_quantity : safeQty;
        const finalUnit = approved_unit_commission !== null ? approved_unit_commission : safeUnitComm;
        approved_total_commission = Math.round(finalQty * finalUnit);
      } else if (status === 'rejected') {
        approved_total_commission = 0;
      }

      return {
        id: String(item.id || `item-${idx + 1}`),
        product_name: String(item.product_name || '').trim().slice(0, 200),
        quantity: safeQty,
        unit_commission: safeUnitComm,
        total_commission: totalComm,
        status,
        approved_quantity,
        approved_unit_commission,
        approved_total_commission,
        manager_note: item.manager_note ? String(item.manager_note).trim().slice(0, 500) : null,
      };
    })
    .filter((it) => it.product_name.length > 0);
}

export function sanitizeNewUnitCommissionItems(rawItems: any): UnitCommissionItem[] {
  if (!Array.isArray(rawItems)) return [];
  const limited = rawItems.slice(0, 50);
  const sanitized: UnitCommissionItem[] = [];
  for (let i = 0; i < limited.length; i++) {
    const raw = limited[i];
    if (!raw || typeof raw !== 'object') continue;
    const product_name = String(raw.product_name || '').trim().slice(0, 200);
    const qty = Number(raw.quantity);
    const unitComm = Number(raw.unit_commission);
    if (!product_name) continue;
    if (!Number.isFinite(qty) || qty <= 0 || qty > 1000000) continue;
    if (!Number.isFinite(unitComm) || unitComm < 0 || unitComm > 100000000000) continue;
    const safeQty = Math.round(qty);
    const safeUnitComm = Math.round(unitComm);
    sanitized.push({
      id: typeof raw.id === 'string' && raw.id.trim() ? raw.id.trim().slice(0, 64) : crypto.randomUUID(),
      product_name,
      quantity: safeQty,
      unit_commission: safeUnitComm,
      total_commission: Math.round(safeQty * safeUnitComm),
      status: 'pending',
      approved_quantity: null,
      approved_unit_commission: null,
      approved_total_commission: null,
      manager_note: null,
    });
  }
  return sanitized;
}

export function normalizeReportRecord(r: any): any {
  if (!r || typeof r !== 'object') return r;
  const normalizedType = r.commission_type !== undefined && r.commission_type !== null
    ? normalizeCommissionType(r.commission_type)
    : undefined;
  const parsedItems = r.unit_commission_items ? parseUnitCommissionItems(r.unit_commission_items) : null;
  return {
    ...r,
    ...(normalizedType !== undefined ? { commission_type: normalizedType } : {}),
    ...(r.unit_commission_items !== undefined ? { unit_commission_items: parsedItems } : {}),
    ...(r.manual_commission_amount !== undefined && r.manual_commission_amount !== null
      ? { manual_commission_amount: Number(r.manual_commission_amount) || 0 }
      : {}),
    ...(r.approved_commission_amount !== undefined && r.approved_commission_amount !== null
      ? { approved_commission_amount: Number(r.approved_commission_amount) || 0 }
      : {}),
  };
}

export function normalizeToIsoDateTime(dateVal?: any): string | null {
  if (dateVal === undefined || dateVal === null || dateVal === '') return null;

  const num = typeof dateVal === 'number' ? dateVal : Number(String(dateVal).trim());
  if (!isNaN(num) && num > 20000 && num < 60000) {
    try {
      const ms = Math.round((num - 25569) * 86400 * 1000);
      const d = new Date(ms);
      if (!isNaN(d.getTime())) return d.toISOString();
    } catch {}
  }

  const str = String(dateVal).trim();

  if (/^1[34]\d\d[\/\-]/.test(str)) {
    try {
      const parts = str.split(/\s+/);
      const datePart = parts[0];
      const timePart = parts[1] || '00:00:00';
      const [jy, jm, jd] = datePart.split(/[\/\-]/).map((p) => parseInt(p, 10));
      if (!isNaN(jy) && !isNaN(jm) && !isNaN(jd)) {
        let y = jy - 979, m = jm - 1, d = jd - 1;
        let j_day_no = 365 * y + Math.floor(y / 33) * 8 + Math.floor(((y % 33) + 3) / 4);
        for (let i = 0; i < m; ++i) j_day_no += i < 6 ? 31 : 30;
        j_day_no += d;
        let g_day_no = j_day_no + 79;
        let gy = 1600 + 400 * Math.floor(g_day_no / 146097);
        g_day_no = g_day_no % 146097;
        let leap = true;
        if (g_day_no >= 36525) {
          g_day_no--; gy += 100 * Math.floor(g_day_no / 36524); g_day_no = g_day_no % 36524;
          if (g_day_no >= 365) gy++; else leap = false;
        }
        gy += 4 * Math.floor(g_day_no / 1461); g_day_no %= 1461;
        if (g_day_no >= 366) { leap = false; g_day_no--; gy += Math.floor(g_day_no / 365); g_day_no = g_day_no % 365; }
        const g_days_in_month = [31, leap ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
        let gm = 0;
        while (gm < 12 && g_day_no >= g_days_in_month[gm]) { g_day_no -= g_days_in_month[gm]; gm++; }
        const isoStr = `${gy}-${String(gm + 1).padStart(2, '0')}-${String(g_day_no + 1).padStart(2, '0')}T${timePart}`;
        const dt = new Date(isoStr);
        if (!isNaN(dt.getTime())) return dt.toISOString();
      }
    } catch {}
  }

  let d = new Date(str);
  if (isNaN(d.getTime())) d = new Date(str.replace(' ', 'T'));
  if (!isNaN(d.getTime())) return d.toISOString();

  return null;
}

export async function syncCustomerFollowupFromLatestReport(customerId: string): Promise<string | null> {
  if (!customerId) return null;

  let latestFollowupDate: string | null = null;
  const nowIso = new Date().toISOString();

  if (directusUrl && directusAdminToken) {
    try {
      const res = await directusFetch(
        `/items/customer_reports?filter[customer_id][_eq]=${encodeURIComponent(customerId)}&sort=-date_created&limit=1&fields=id,next_followup_date,date_created`
      ).catch(() => null);

      if (res?.data && res.data.length > 0) {
        latestFollowupDate = res.data[0].next_followup_date || null;
      }

      await directusFetch(`/items/customers/${encodeURIComponent(customerId)}`, {
        method: 'PATCH',
        body: JSON.stringify({
          next_followup_date: latestFollowupDate,
          date_updated: nowIso,
        }),
      }).catch(() => {});

      invalidateCustomersCache();
    } catch (e: any) {
      console.warn(`Failed to sync customer followup for ${customerId}:`, e.message);
    }
  }

  // Update in-memory fallback
  const cIdx = customersData.findIndex((c) => String(c.id) === String(customerId));
  if (cIdx >= 0) {
    const localReports = reportsData
      .filter((r) => String(r.customer_id) === String(customerId))
      .sort((a, b) => new Date(b.date_created || 0).getTime() - new Date(a.date_created || 0).getTime());

    if (localReports.length > 0) {
      latestFollowupDate = localReports[0].next_followup_date || null;
    }
    customersData[cIdx].next_followup_date = latestFollowupDate;
    customersData[cIdx].date_updated = nowIso;
  }

  return latestFollowupDate;
}

const CONTRACT_EXTENSION_DAYS = 20;
const CONTRACT_MAX_DEADLINE_DAYS = 30;
const DAY_MS = 24 * 60 * 60 * 1000;

function computeContractExtendedDeadline(
  existingDeadline?: string | null,
  extensionDays = CONTRACT_EXTENSION_DAYS,
  maxDeadlineDays = CONTRACT_MAX_DEADLINE_DAYS
): string {
  const nowMs = Date.now();
  const existingMs = existingDeadline ? new Date(existingDeadline).getTime() : NaN;
  const baseMs = !isNaN(existingMs) && existingMs > nowMs ? existingMs : nowMs;
  const extendedMs = baseMs + extensionDays * DAY_MS;
  const maxAllowedMs = nowMs + maxDeadlineDays * DAY_MS;
  return new Date(Math.min(extendedMs, maxAllowedMs)).toISOString();
}

const router = Router();


router.get('/', async (req: Request, res: Response) => {
  const {
    customer_id,
    page,
    limit,
    all,
    status,
    negotiator,
    search,
    admin_filter,
    staff_filter,
    start_date,
    end_date,
    fields,
    sort,
  } = req.query;
  const {
    userId,
    personnelId,
    isAdmin,
    isPersonnelAdmin,
    canViewAllCustomers,
    reportViewScope,
    userName,
    tenantId,
  } = getRequestUser(req);

  const canViewAllReports = Boolean(
    isAdmin ||
    isPersonnelAdmin ||
    canViewAllCustomers ||
    reportViewScope === 'all'
  );

  const isUnlimited = all === 'true' || limit === 'all' || limit === '50000';
  const reqLimit = isUnlimited
    ? 10000
    : limit
    ? Math.min(Math.max(1, parseInt(String(limit), 10)), 500)
    : 25;
  const reqPage = page ? Math.max(1, parseInt(String(page), 10)) : 1;

  const activeFilter = String(admin_filter || staff_filter || '');

  // Determine sort parameter (default: -date_created -> newest first, or next_followup_date for active_followups)
  let sortParam = '-date_created';
  if (sort === 'oldest') {
    sortParam = 'date_created';
  } else if (sort === 'highest_score') {
    sortParam = '-negotiation_score,-date_created';
  } else if (sort === 'followup_soonest' || (activeFilter === 'active_followups' && sort !== 'oldest' && sort !== 'highest_score' && sort !== 'newest_explicit')) {
    sortParam = 'next_followup_date,-date_created';
  } else if (activeFilter === 'overdue_followups' && sort !== 'oldest' && sort !== 'highest_score' && sort !== 'newest_explicit') {
    sortParam = '-next_followup_date,-date_created';
  }

  // Query Directus directly with pagination and server-side filters
  if (directusUrl && directusAdminToken && !isUnlimited) {
    try {
      const directusPageLimit = Math.min(reqLimit, 100);
      let directusPath = `/items/customer_reports?page=${reqPage}&limit=${directusPageLimit}&meta=total_count,filter_count&sort=${sortParam}`;

      let andIdx = 0;

      // Tenant filter: apply cleanly for all specific tenants including primary org
      const tFilter = buildDirectusTenantFilter(tenantId, andIdx);
      if (tFilter.consumed) {
        directusPath += tFilter.clause;
        andIdx++;
      }

      if (customer_id) {
        directusPath += `&filter[_and][${andIdx++}][customer_id][_eq]=${encodeURIComponent(String(customer_id))}`;
      } else if (!canViewAllReports && (userName || personnelId || userId)) {
        let repOr = 0;
        if (userName) {
          directusPath += `&filter[_and][${andIdx}][_or][${repOr++}][negotiator_name][_icontains]=${encodeURIComponent(userName)}`;
          directusPath += `&filter[_and][${andIdx}][_or][${repOr++}][customer_id][assigned_marketer_name][_icontains]=${encodeURIComponent(userName)}`;
        }
        if (personnelId) {
          directusPath += `&filter[_and][${andIdx}][_or][${repOr++}][customer_id][assigned_marketer_id][_eq]=${encodeURIComponent(String(personnelId))}`;
          const rawP = String(personnelId).replace(/^p-/, '');
          if (rawP !== String(personnelId)) {
            directusPath += `&filter[_and][${andIdx}][_or][${repOr++}][customer_id][assigned_marketer_id][_eq]=${encodeURIComponent(rawP)}`;
          }
        }
        if (userId) {
          directusPath += `&filter[_and][${andIdx}][_or][${repOr++}][customer_id][assigned_marketer_id][_eq]=${encodeURIComponent(String(userId))}`;
        }
        andIdx++;
      }

      const startOfToday = new Date();
      startOfToday.setHours(0, 0, 0, 0);
      const startOfTodayIso = startOfToday.toISOString();

      // Handle category tab filters directly in Directus
      if (activeFilter === 'active_followups') {
        // Active follow-ups MUST only include dates that have not passed yet (>= start of today)
        // and must match customers whose current next_followup_date is still >= start of today
        directusPath += `&filter[_and][${andIdx++}][next_followup_date][_gte]=${encodeURIComponent(startOfTodayIso)}`;
        directusPath += `&filter[_and][${andIdx++}][customer_id][next_followup_date][_gte]=${encodeURIComponent(startOfTodayIso)}`;
      } else if (activeFilter === 'overdue_followups') {
        // Overdue follow-ups: customer's current follow-up date is in the past (< start of today)
        directusPath += `&filter[_and][${andIdx++}][next_followup_date][_nnull]=true`;
        directusPath += `&filter[_and][${andIdx++}][next_followup_date][_lt]=${encodeURIComponent(startOfTodayIso)}`;
        directusPath += `&filter[_and][${andIdx++}][customer_id][next_followup_date][_nnull]=true`;
        directusPath += `&filter[_and][${andIdx++}][customer_id][next_followup_date][_lt]=${encodeURIComponent(startOfTodayIso)}`;
      } else if (activeFilter === 'no_followup') {
        directusPath += `&filter[_and][${andIdx++}][next_followup_date][_null]=true`;
        directusPath += `&filter[_and][${andIdx++}][customer_id][next_followup_date][_null]=true`;
      } else if (activeFilter === 'expired_customers' || activeFilter === 'expired') {
        const nowIso = new Date().toISOString();
        const neverExpIds = getNeverExpiringPersonnelIds();
        directusPath += `&filter[_and][${andIdx}][_or][0][customer_id][is_expired][_eq]=true` +
          `&filter[_and][${andIdx}][_or][1][customer_id][assignment_deadline][_lt]=${encodeURIComponent(nowIso)}`;
        andIdx++;
        if (neverExpIds.length > 0) {
          directusPath += `&filter[_and][${andIdx}][_or][0][customer_id][assigned_marketer_id][_null]=true&filter[_and][${andIdx}][_or][1][customer_id][assigned_marketer_id][_nin]=${encodeURIComponent(neverExpIds.join(','))}`;
          andIdx++;
        }
      } else if (activeFilter === 'near_expiry_customers') {
        const nowIso = new Date().toISOString();
        const in3DaysIso = new Date(Date.now() + 3 * 86400000).toISOString();
        const neverExpIds = getNeverExpiringPersonnelIds();
        directusPath += `&filter[_and][${andIdx}][_or][0][customer_id][status][_eq]=%D9%BE%DB%8C%DA%AF%DB%8C%D8%B1%DB%8C%20%D9%82%D8%A8%D9%84%20%D8%A7%D8%B2%20%D8%A7%D9%86%D9%82%D8%B6%D8%A7` +
          `&filter[_and][${andIdx}][_or][1][_and][0][customer_id][assignment_deadline][_gte]=${encodeURIComponent(nowIso)}` +
          `&filter[_and][${andIdx}][_or][1][_and][1][customer_id][assignment_deadline][_lte]=${encodeURIComponent(in3DaysIso)}`;
        andIdx++;
        if (neverExpIds.length > 0) {
          directusPath += `&filter[_and][${andIdx}][_or][0][customer_id][assigned_marketer_id][_null]=true&filter[_and][${andIdx}][_or][1][customer_id][assigned_marketer_id][_nin]=${encodeURIComponent(neverExpIds.join(','))}`;
          andIdx++;
        }
      } else if (activeFilter === 'due_less_3_days' || activeFilter === 'due_less_7_days' || activeFilter === 'due_less_10_days') {
        const daysNum = activeFilter === 'due_less_3_days' ? 3 : activeFilter === 'due_less_7_days' ? 7 : 10;
        const nowIso = new Date().toISOString();
        const maxIso = new Date(Date.now() + daysNum * 86400000).toISOString();
        const isCurrentUserNeverExp = !canViewAllReports && isMarketerNeverExpiring(personnelId || userId, userName);
        if (isCurrentUserNeverExp) {
          directusPath += `&filter[_and][${andIdx}][customer_id][next_followup_date][_gte]=${encodeURIComponent(nowIso)}` +
            `&filter[_and][${andIdx}][customer_id][next_followup_date][_lte]=${encodeURIComponent(maxIso)}`;
          andIdx++;
        } else {
          directusPath += `&filter[_and][${andIdx}][_or][0][_and][0][customer_id][next_followup_date][_gte]=${encodeURIComponent(nowIso)}` +
            `&filter[_and][${andIdx}][_or][0][_and][1][customer_id][next_followup_date][_lte]=${encodeURIComponent(maxIso)}` +
            `&filter[_and][${andIdx}][_or][1][_and][0][customer_id][assignment_deadline][_gte]=${encodeURIComponent(nowIso)}` +
            `&filter[_and][${andIdx}][_or][1][_and][1][customer_id][assignment_deadline][_lte]=${encodeURIComponent(maxIso)}`;
          andIdx++;
        }
      }

      if (status && status !== 'همه') {
        if (String(status) === 'قرارداد' || String(status) === 'قرارداد / فاکتور') {
          directusPath += `&filter[_and][${andIdx++}][negotiation_status][_in]=%D9%82%D8%B1%D8%A7%D8%B1%D8%AF%D8%A7%D8%AF,%D9%82%D8%B1%D8%A7%D8%B1%D8%AF%D8%A7%D8%AF%20%2F%20%D9%81%D8%A7%DA%A9%D8%AA%D9%88%D8%B1,%D9%82%D8%B1%D8%A7%D8%B1%D8%AF%D8%A7%D8%AF%2F%D9%81%D8%A7%DA%A9%D8%AA%D9%88%D8%B1`;
        } else {
          directusPath += `&filter[_and][${andIdx++}][negotiation_status][_eq]=${encodeURIComponent(String(status))}`;
        }
      }

      if (negotiator && negotiator !== 'همه') {
        directusPath += `&filter[_and][${andIdx++}][negotiator_name][_eq]=${encodeURIComponent(String(negotiator))}`;
      }

      if (search && typeof search === 'string' && search.trim()) {
        const s = search.trim();
        directusPath += `&filter[_and][${andIdx}][_or][0][report_text][_icontains]=${encodeURIComponent(s)}` +
          `&filter[_and][${andIdx}][_or][1][negotiator_name][_icontains]=${encodeURIComponent(s)}` +
          `&filter[_and][${andIdx}][_or][2][negotiation_phone][_icontains]=${encodeURIComponent(s)}` +
          `&filter[_and][${andIdx}][_or][3][customer_id][company_name][_icontains]=${encodeURIComponent(s)}` +
          `&filter[_and][${andIdx}][_or][4][customer_id][manager_name][_icontains]=${encodeURIComponent(s)}`;
        andIdx++;
      }

      if (start_date) {
        directusPath += `&filter[_and][${andIdx++}][date_created][_gte]=${encodeURIComponent(String(start_date))}`;
      }
      if (end_date) {
        directusPath += `&filter[_and][${andIdx++}][date_created][_lte]=${encodeURIComponent(String(end_date))}`;
      }

      const defaultReportFields =
        '*,customer_id.id,customer_id.company_name,customer_id.manager_name,customer_id.status,customer_id.province,customer_id.city,customer_id.next_followup_date,customer_id.assignment_deadline,customer_id.is_expired,customer_id.assigned_marketer_id,customer_id.assigned_marketer_name';
      directusPath += `&fields=${encodeURIComponent(fields ? String(fields) : defaultReportFields)}`;

      const resData = await directusFetch(directusPath, {}, 1).catch((err) => {
        if (err.message !== 'DIRECTUS_UNREACHABLE_FALLBACK' && err.message !== 'DIRECTUS_URL_NOT_CONFIGURED') {
          console.warn('[Directus Reports Query Warning]:', err.message);
        }
        return null;
      });
      console.log('[Directus Reports Query] resData meta:', resData?.meta);
      if (resData && Array.isArray(resData.data)) {
        let items = resData.data;
        let totalCount = resData.meta?.filter_count ?? resData.meta?.total_count ?? items.length;

        // If client specifically requested more than 100 items (e.g. export or unlimited)
        if (reqLimit > 100 && totalCount > items.length && items.length >= 100) {
          const allRes = await directusFetchAllPages(directusPath, {}).catch(() => null);
          if (allRes && Array.isArray(allRes.data) && allRes.data.length > 0) {
            items = allRes.data.slice(0, reqLimit);
          }
        }

        // For customer follow-up queue tabs, remove superseded older reports of the same customer
        const isFollowupQueueTab = [
          'active_followups',
          'overdue_followups',
          'no_followup',
          'due_less_3_days',
          'due_less_7_days',
          'due_less_10_days',
          'latest_reports',
        ].includes(activeFilter);

        if (isFollowupQueueTab && !customer_id) {
          const beforeLen = items.length;

          // 1. Drop reports whose follow-up date was superseded by a newer customer.next_followup_date
          if (activeFilter !== 'latest_reports') {
            items = items.filter((r: any) => {
              const custObj = typeof r.customer_id === 'object' && r.customer_id !== null ? r.customer_id : null;
              if (!custObj || custObj.next_followup_date === undefined) return true;
              const rTime = r.next_followup_date ? new Date(r.next_followup_date).getTime() : null;
              const cTime = custObj.next_followup_date ? new Date(custObj.next_followup_date).getTime() : null;
              if (rTime === null && cTime === null) return true;
              if (rTime === null || cTime === null) return false;
              return Math.abs(rTime - cTime) <= 60000;
            });
          }

          // 2. Deduplicate by customer_id keeping only the latest report by date_created
          const bestByCust = new Map<string, any>();
          for (const r of items) {
            const cId = typeof r.customer_id === 'object' && r.customer_id !== null
              ? String(r.customer_id.id || '')
              : String(r.customer_id || '');
            if (!cId) continue;
            const prev = bestByCust.get(cId);
            if (!prev) {
              bestByCust.set(cId, r);
            } else {
              const prevTime = new Date(prev.date_created || 0).getTime();
              const curTime = new Date(r.date_created || 0).getTime();
              if (curTime > prevTime) {
                bestByCust.set(cId, r);
              }
            }
          }
          const keepIds = new Set(Array.from(bestByCust.values()).map((r) => String(r.id)));
          items = items.filter((r: any) => {
            const cId = typeof r.customer_id === 'object' && r.customer_id !== null
              ? String(r.customer_id.id || '')
              : String(r.customer_id || '');
            return !cId || keepIds.has(String(r.id));
          });

          const removedCount = beforeLen - items.length;
          if (removedCount > 0) {
            totalCount = Math.max(items.length, totalCount - removedCount);
          }
        }

        const totalPages = Math.max(1, Math.ceil(totalCount / reqLimit));
        res.setHeader('X-Total-Count', String(totalCount));
        res.setHeader('X-Filter-Count', String(totalCount));
        res.setHeader('X-Page', String(reqPage));
        res.setHeader('X-Limit', String(reqLimit));

        return res.json({
          data: items.map(normalizeReportRecord),
          meta: {
            filter_count: totalCount,
            total_count: totalCount,
            page: reqPage,
            limit: reqLimit,
            total_pages: totalPages,
          },
        });
      }
    } catch (err: any) {
      console.warn('Directus paginated reports query error, falling back to local filter:', err.message);
    }
  }

  const allCustomers = await ensureCustomersCache().catch(() => customersData);
  const rawReports = await ensureReportsCache().catch(() => reportsData);

  // Track the single latest report ID per customer so superseded reports leave follow-up queues
  const latestReportIdByCust = new Map<string, string>();
  const sortedForLatest = [...rawReports].sort(
    (a, b) => new Date(b.date_created || 0).getTime() - new Date(a.date_created || 0).getTime()
  );
  for (const r of sortedForLatest) {
    const cId = typeof r.customer_id === 'object' && r.customer_id !== null
      ? String((r.customer_id as any).id || '')
      : String(r.customer_id || '');
    if (cId && !latestReportIdByCust.has(cId)) {
      latestReportIdByCust.set(cId, String(r.id));
    }
  }
  const isLatestCustomerReport = (r: any): boolean => {
    const cId = typeof r.customer_id === 'object' && r.customer_id !== null
      ? String((r.customer_id as any).id || '')
      : String(r.customer_id || '');
    if (!cId) return true;
    return latestReportIdByCust.get(cId) === String(r.id);
  };

  // Sort according to requested sort option (default: newest first)
  const allReports = [...rawReports].sort((a, b) => {
    const tA = new Date(a.date_created || 0).getTime();
    const tB = new Date(b.date_created || 0).getTime();
    if (sort === 'oldest') {
      return tA - tB;
    } else if (sort === 'highest_score') {
      const sA = Number(a.negotiation_score) || 0;
      const sB = Number(b.negotiation_score) || 0;
      if (sB !== sA) return sB - sA;
      return tB - tA;
    } else if (sort === 'followup_soonest') {
      const fA = a.next_followup_date ? new Date(a.next_followup_date).getTime() : Infinity;
      const fB = b.next_followup_date ? new Date(b.next_followup_date).getTime() : Infinity;
      if (fA !== fB) return fA - fB;
      return tB - tA;
    }
    return tB - tA;
  });

  const getDaysUntil = (dateIso?: string | null): number | null => {
    if (!dateIso) return null;
    try {
      const target = new Date(dateIso).getTime();
      const now = new Date().getTime();
      const diffMs = target - now;
      return Math.ceil(diffMs / (1000 * 60 * 60 * 24));
    } catch {
      return null;
    }
  };

  const isActiveDate = (dateIso?: string | null): boolean => {
    if (!dateIso) return false;
    const days = getDaysUntil(dateIso);
    return days !== null && days >= 0;
  };

  const isExpiredCustomer = (c?: any): boolean => {
    if (!c) return false;
    if (c.never_expires || isMarketerNeverExpiring(c.assigned_marketer_id, c.assigned_marketer_name)) {
      return false;
    }
    if (c.is_expired) return true;
    if (c.status === 'قرارداد' || c.status === 'لیست سیاه') return false;
    if (c.assignment_deadline) {
      const days = getDaysUntil(c.assignment_deadline);
      if (days !== null && days < 0) return true;
    }
    return false;
  };

  const applyFilters = (list: any[]) => {
    let result = list;

    if (tenantId && tenantId !== 'all') {
      result = result.filter((r) => matchesTenant(r.tenant_id, tenantId));
    }

    if (customer_id) {
      result = result.filter(
        (r) =>
          String(r.customer_id) === String(customer_id) ||
          (typeof r.customer_id === 'object' &&
            r.customer_id !== null &&
            String((r.customer_id as any).id) === String(customer_id))
      );
    } else if (!canViewAllReports) {
      result = result.filter((r) => {
        const normUserName = normalizePersianString(userName);
        const normNeg = normalizePersianString(r.negotiator_name);
        const matchNegotiator = normUserName && normNeg && (normNeg === normUserName || normNeg.includes(normUserName));
        const matchCreatedBy =
          (userId && String(r.created_by) === String(userId)) ||
          (personnelId && String(r.created_by) === String(personnelId)) ||
          (userName && r.created_by === userName);
        const customer = allCustomers.find(
          (c) =>
            c.id === r.customer_id ||
            (typeof r.customer_id === 'object' && r.customer_id !== null && (r.customer_id as any).id === c.id)
        );
        const matchCustomer =
          customer &&
          (customer.assigned_marketer_id === personnelId ||
            customer.assigned_marketer_id === userId ||
            (userName && customer.assigned_marketer_name === userName));
        return matchNegotiator || matchCreatedBy || matchCustomer;
      });
    }

    if (status && status !== 'همه') {
      if (String(status) === 'قرارداد' || String(status) === 'قرارداد / فاکتور') {
        result = result.filter((r) => {
          const stStr = String(r.negotiation_status);
          return (
            stStr === 'قرارداد' ||
            stStr === 'قرارداد / فاکتور' ||
            stStr === 'قرارداد/فاکتور'
          );
        });
      } else {
        result = result.filter((r) => r.negotiation_status === status);
      }
    }

    if (negotiator && negotiator !== 'همه') {
      result = result.filter((r) => r.negotiator_name === negotiator);
    }

    if (search && typeof search === 'string' && search.trim()) {
      const q = search.trim().toLowerCase();
      result = result.filter((rep) => {
        const customer = allCustomers.find((c) => c.id === rep.customer_id);
        const matchCompany = customer?.company_name?.toLowerCase().includes(q);
        const matchReport = rep.report_text?.toLowerCase().includes(q);
        const matchPhone = rep.negotiation_phone?.includes(q);
        const matchNegotiator = rep.negotiator_name?.toLowerCase().includes(q);
        return Boolean(matchCompany || matchReport || matchPhone || matchNegotiator);
      });
    }

    if (start_date) {
      const sMs = new Date(String(start_date)).getTime();
      result = result.filter((r) => r.date_created && new Date(r.date_created).getTime() >= sMs);
    }
    if (end_date) {
      const eMs = new Date(String(end_date)).getTime();
      result = result.filter((r) => r.date_created && new Date(r.date_created).getTime() <= eMs);
    }

    if (canViewAllReports && admin_filter && admin_filter !== 'all') {
      switch (admin_filter) {
        case 'active_followups':
          result = result.filter((r) => {
            if (!isLatestCustomerReport(r)) return false;
            const customer = allCustomers.find((c) => c.id === r.customer_id);
            const followupDate = customer?.next_followup_date !== undefined ? customer.next_followup_date : r.next_followup_date;
            return isActiveDate(followupDate);
          });
          break;
        case 'overdue_followups':
          result = result.filter((r) => {
            if (!isLatestCustomerReport(r)) return false;
            const customer = allCustomers.find((c) => c.id === r.customer_id);
            const followupDate = customer?.next_followup_date !== undefined ? customer.next_followup_date : r.next_followup_date;
            if (!followupDate) return false;
            const days = getDaysUntil(followupDate);
            return days !== null && days < 0;
          });
          break;
        case 'no_followup':
          result = result.filter((r) => {
            if (!isLatestCustomerReport(r)) return false;
            const customer = allCustomers.find((c) => c.id === r.customer_id);
            const followupDate = customer?.next_followup_date !== undefined ? customer.next_followup_date : r.next_followup_date;
            return !followupDate;
          });
          break;
        case 'latest_reports': {
          result = result.filter((r) => isLatestCustomerReport(r));
          break;
        }
        case 'expired_customers':
          result = result.filter((r) => {
            const customer = allCustomers.find((c) => c.id === r.customer_id);
            return isExpiredCustomer(customer);
          });
          break;
        case 'near_expiry_customers':
          result = result.filter((r) => {
            const customer = allCustomers.find((c) => c.id === r.customer_id);
            if (!customer) return false;
            if (
              customer.never_expires ||
              isMarketerNeverExpiring(customer.assigned_marketer_id, customer.assigned_marketer_name)
            ) {
              return false;
            }
            if (customer.status === 'پیگیری قبل از انقضا') return true;
            if (customer.assignment_deadline) {
              const days = getDaysUntil(customer.assignment_deadline);
              return days !== null && days >= 0 && days <= 3;
            }
            return false;
          });
          break;
      }
    } else if (!canViewAllReports && staff_filter) {
      switch (staff_filter) {
        case 'active_followups':
          result = result.filter((r) => {
            if (!isLatestCustomerReport(r)) return false;
            const customer = allCustomers.find((c) => c.id === r.customer_id);
            const followupDate = customer?.next_followup_date !== undefined ? customer.next_followup_date : r.next_followup_date;
            return isActiveDate(followupDate);
          });
          break;
        case 'overdue_followups':
          result = result.filter((r) => {
            if (!isLatestCustomerReport(r)) return false;
            const customer = allCustomers.find((c) => c.id === r.customer_id);
            const followupDate = customer?.next_followup_date !== undefined ? customer.next_followup_date : r.next_followup_date;
            if (!followupDate) return false;
            const days = getDaysUntil(followupDate);
            return days !== null && days < 0;
          });
          break;
        case 'no_followup':
          result = result.filter((r) => {
            if (!isLatestCustomerReport(r)) return false;
            const customer = allCustomers.find((c) => c.id === r.customer_id);
            const followupDate = customer?.next_followup_date !== undefined ? customer.next_followup_date : r.next_followup_date;
            return !followupDate;
          });
          break;
        case 'due_less_3_days':
        case 'due_less_7_days':
        case 'due_less_10_days': {
          const maxDays = staff_filter === 'due_less_3_days' ? 3 : staff_filter === 'due_less_7_days' ? 7 : 10;
          result = result.filter((r) => {
            if (!isLatestCustomerReport(r)) return false;
            const customer = allCustomers.find((c) => c.id === r.customer_id);
            const neverExp = Boolean(
              customer?.never_expires ||
                isMarketerNeverExpiring(customer?.assigned_marketer_id, customer?.assigned_marketer_name)
            );
            const followupDate = customer?.next_followup_date !== undefined ? customer.next_followup_date : r.next_followup_date;
            const deadline = neverExp ? null : customer?.assignment_deadline;
            const daysF = getDaysUntil(followupDate);
            const daysD = getDaysUntil(deadline);
            return (
              (daysF !== null && daysF >= 0 && daysF <= maxDays) ||
              (daysD !== null && daysD >= 0 && daysD <= maxDays)
            );
          });
          break;
        }
        case 'expired':
          result = result.filter((r) => {
            const customer = allCustomers.find((c) => c.id === r.customer_id);
            return isExpiredCustomer(customer);
          });
          break;
      }
    }

    return result;
  };

  const filtered = applyFilters(allReports);

  // Apply in-memory sort before slicing for pagination
  const effectiveSort = (sort === 'followup_soonest' || (activeFilter === 'active_followups' && sort !== 'oldest' && sort !== 'highest_score' && sort !== 'newest_explicit'))
    ? 'followup_soonest'
    : (activeFilter === 'overdue_followups' && sort !== 'oldest' && sort !== 'highest_score' && sort !== 'newest_explicit')
    ? 'followup_overdue'
    : (sort || 'newest');

  filtered.sort((a: any, b: any) => {
    if (effectiveSort === 'followup_soonest') {
      const customerA = allCustomers.find((c) => c.id === a.customer_id);
      const customerB = allCustomers.find((c) => c.id === b.customer_id);
      const dateAStr = a.next_followup_date || customerA?.next_followup_date;
      const dateBStr = b.next_followup_date || customerB?.next_followup_date;
      const tA = dateAStr ? new Date(dateAStr).getTime() : Infinity;
      const tB = dateBStr ? new Date(dateBStr).getTime() : Infinity;
      if (tA !== tB) return tA - tB;
      const cA = a.date_created ? new Date(a.date_created).getTime() : 0;
      const cB = b.date_created ? new Date(b.date_created).getTime() : 0;
      return cB - cA;
    } else if (effectiveSort === 'followup_overdue') {
      const customerA = allCustomers.find((c) => c.id === a.customer_id);
      const customerB = allCustomers.find((c) => c.id === b.customer_id);
      const dateAStr = a.next_followup_date || customerA?.next_followup_date;
      const dateBStr = b.next_followup_date || customerB?.next_followup_date;
      const tA = dateAStr ? new Date(dateAStr).getTime() : -Infinity;
      const tB = dateBStr ? new Date(dateBStr).getTime() : -Infinity;
      if (tA !== tB) return tB - tA;
      const cA = a.date_created ? new Date(a.date_created).getTime() : 0;
      const cB = b.date_created ? new Date(b.date_created).getTime() : 0;
      return cB - cA;
    } else if (effectiveSort === 'oldest') {
      const cA = a.date_created ? new Date(a.date_created).getTime() : 0;
      const cB = b.date_created ? new Date(b.date_created).getTime() : 0;
      return cA - cB;
    } else if (effectiveSort === 'highest_score') {
      const sA = Number(a.negotiation_score) || 0;
      const sB = Number(b.negotiation_score) || 0;
      if (sB !== sA) return sB - sA;
      const cA = a.date_created ? new Date(a.date_created).getTime() : 0;
      const cB = b.date_created ? new Date(b.date_created).getTime() : 0;
      return cB - cA;
    } else {
      const cA = a.date_created ? new Date(a.date_created).getTime() : 0;
      const cB = b.date_created ? new Date(b.date_created).getTime() : 0;
      return cB - cA;
    }
  });

  const totalCount = filtered.length;
  const totalPages = Math.max(1, Math.ceil(totalCount / reqLimit));
  const startIndex = (reqPage - 1) * reqLimit;
  const paginatedList = isUnlimited
    ? filtered
    : filtered.slice(startIndex, startIndex + reqLimit);

  res.setHeader('X-Total-Count', String(totalCount));
  res.setHeader('X-Filter-Count', String(totalCount));
  res.setHeader('X-Page', String(reqPage));
  res.setHeader('X-Limit', String(reqLimit));

  const normalizedPage = paginatedList.map(normalizeReportRecord);

  if (isUnlimited) {
    return res.json(normalizedPage);
  }

  res.json({
    data: normalizedPage,
    meta: {
      filter_count: totalCount,
      total_count: totalCount,
      page: reqPage,
      limit: reqLimit,
      total_pages: totalPages,
    },
  });
});

router.post('/', async (req: Request, res: Response) => {
  const { userId, personnelId, userName } = getRequestUser(req);
  const payload = req.body;

  if (!payload.customer_id || !payload.report_text) {
    return res.status(400).json({ error: 'شناسه مشتری و متن گزارش الزامی است.' });
  }

  const nowIso = new Date().toISOString();
  const newReportId = payload.id || crypto.randomUUID();

  let rawCreatorId = payload.created_by || personnelId || userId || null;
  const safeCreatedByFk = await getSafeDirectusPersonnelForeignKey(
    rawCreatorId,
    payload.negotiator_name || userName
  );

  let nextFollowupIso: string | null = payload.next_followup_date || null;
  if (!nextFollowupIso || String(nextFollowupIso).trim() === '') {
    nextFollowupIso = null;
  } else {
    try {
      const followupDateObj = new Date(nextFollowupIso);
      if (!isNaN(followupDateObj.getTime())) {
        // Validation: Next followup date and time cannot be in the past (allow 1 minute tolerance for network lag)
        if (followupDateObj.getTime() < Date.now() - 60000) {
          return res.status(400).json({
            error: 'تاریخ و ساعت پیگیری بعدی نمی‌تواند در گذشته باشد. لطفاً زمان پیگیری را در آینده تنظیم کنید.',
          });
        }
        nextFollowupIso = followupDateObj.toISOString();
      } else {
        nextFollowupIso = null;
      }
    } catch {
      nextFollowupIso = null;
    }
  }

  let contractDateIso: string | null = payload.contract_date || null;
  if (contractDateIso) {
    try {
      contractDateIso = new Date(contractDateIso).toISOString();
    } catch {
      contractDateIso = null;
    }
  }



  const statusStr = String(payload.negotiation_status || 'تماس برقرار نشده').trim();
  const isContractStatus =
    statusStr === 'قرارداد' ||
    statusStr === 'قرارداد / فاکتور' ||
    statusStr === 'قرارداد/فاکتور';
  const normalizedStatusStr = isContractStatus ? 'قرارداد' : statusStr;

  const effectiveCommissionType: ReportCommissionType | null = isContractStatus
    ? normalizeCommissionType(payload.commission_type)
    : null;

  let sanitizedUnitItems: UnitCommissionItem[] | null = null;
  let manualCommissionAmount: number | null = null;
  let manualCommissionStatus: ManualCommissionStatus | null = null;

  if (isContractStatus && effectiveCommissionType === 'unit') {
    sanitizedUnitItems = sanitizeNewUnitCommissionItems(payload.unit_commission_items);
    if (sanitizedUnitItems.length === 0) {
      return res.status(400).json({
        error: 'برای فروش تعدادی، ثبت حداقل یک ردیف محصول با تعداد و مبلغ پورسانت معتبر الزامی است.',
      });
    }
    manualCommissionAmount = sanitizedUnitItems.reduce((sum, item) => sum + item.total_commission, 0);
    manualCommissionStatus = 'pending';
  } else if (isContractStatus) {
    manualCommissionAmount = 0;
    manualCommissionStatus = null;
  }

  const newReport: CustomerReport = {
    id: newReportId,
    customer_id: payload.customer_id,
    negotiator_name: (payload.negotiator_name || userName || 'کارشناس').trim(),
    customer_negotiator_name: payload.customer_negotiator_name ? String(payload.customer_negotiator_name).trim() : null,
    negotiation_phone: (payload.negotiation_phone || '').trim(),
    report_text: (payload.report_text || '').trim(),
    negotiation_score: Number(payload.negotiation_score) || 5,
    next_followup_date: nextFollowupIso,
    negotiation_status: normalizedStatusStr,
    created_by: safeCreatedByFk || undefined,
    date_created: (payload.date_created ? normalizeToIsoDateTime(payload.date_created) : null) || nowIso,
    contract_number: payload.contract_number ? String(payload.contract_number).trim() : null,
    contract_date: contractDateIso,
    contract_items: payload.contract_items ? String(payload.contract_items).trim() : null,
    contract_amount: payload.contract_amount ? Number(payload.contract_amount) : null,
    commission_type: effectiveCommissionType,
    unit_commission_items: sanitizedUnitItems,
    manual_commission_amount: manualCommissionAmount,
    approved_commission_amount: null,
    manual_commission_status: manualCommissionStatus,
    commission_review_note: null,
    commission_reviewed_by: null,
    commission_reviewed_at: null,
  };

  let updatedCustomerDeadline: string | null = null;
  let updatedCustomerIsExpired: boolean | undefined = undefined;

  if (directusUrl && directusAdminToken) {
    try {
      const targetTenantId = payload.tenant_id || getRequestTenantId(req) || 'default';
      const tenantNum = resolveDirectusTenantId(targetTenantId) || 1;
      const directusReportPayload: Record<string, any> = {
        ...newReport,
        tenant_id: tenantNum,
        // Directus schema defines commission_type as JSON (select-multiple-dropdown)
        commission_type: effectiveCommissionType ? [effectiveCommissionType] : null,
      };
      delete directusReportPayload.created_by;

      const created = await directusFetch('/items/customer_reports', {
        method: 'POST',
        body: JSON.stringify(directusReportPayload),
      });

      if (payload.customer_id) {
        await syncCustomerFollowupFromLatestReport(payload.customer_id);
      }

      const custRes = await directusFetch(`/items/customers/${payload.customer_id}`).catch(
        () => null
      );
      if (custRes?.data) {
        const custPatch: Record<string, any> = {
          status: normalizedStatusStr || custRes.data.status,
          next_followup_date: nextFollowupIso,
          date_updated: nowIso,
        };

        if (isContractStatus) {
          updatedCustomerDeadline = computeContractExtendedDeadline(custRes.data.assignment_deadline);
          updatedCustomerIsExpired = false;
          custPatch.assignment_deadline = updatedCustomerDeadline;
          custPatch.is_expired = false;
        }

        const cleanCustPatch = cleanCustomerPayloadForDirectus(
          { ...custRes.data, ...custPatch },
          payload.customer_id
        );
        delete cleanCustPatch.date_created;
        if (isContractStatus && updatedCustomerDeadline) {
          cleanCustPatch.assignment_deadline = updatedCustomerDeadline;
          cleanCustPatch.is_expired = false;
        }

        await directusFetch(`/items/customers/${payload.customer_id}`, {
          method: 'PATCH',
          body: JSON.stringify(cleanCustPatch),
        }).catch(() => {});

        // Keep in-memory mirror aligned too
        const memCustIdx = customersData.findIndex((c) => String(c.id) === String(payload.customer_id));
        if (memCustIdx >= 0) {
          customersData[memCustIdx].status = normalizedStatusStr || customersData[memCustIdx].status;
          customersData[memCustIdx].next_followup_date = nextFollowupIso;
          customersData[memCustIdx].date_updated = nowIso;
          if (isContractStatus && updatedCustomerDeadline) {
            customersData[memCustIdx].assignment_deadline = updatedCustomerDeadline;
            customersData[memCustIdx].is_expired = false;
          }
        }
      }

      if (payload.customer_id) {
        await syncCustomerFollowupFromLatestReport(payload.customer_id);
      }

      invalidateCustomersCache();
      invalidateReportsCache();
      invalidateDashboardSummaryCache();
      invalidateAnalyticsCache();

      const respBody: any = normalizeReportRecord(created.data || newReport);
      if (updatedCustomerDeadline) {
        respBody.updated_customer_deadline = updatedCustomerDeadline;
        respBody.updated_customer_is_expired = false;
      }
      return res.status(201).json(respBody);
    } catch (err: any) {
      if (err.message !== 'DIRECTUS_UNREACHABLE_FALLBACK' && err.message !== 'DIRECTUS_URL_NOT_CONFIGURED') {
        console.warn('Customer report create Directus notice, falling back to local store:', err.message);
      }
    }
  }

  reportsData.unshift(newReport);

  const custIdx = customersData.findIndex((c) => String(c.id) === String(payload.customer_id));
  if (custIdx >= 0) {
    customersData[custIdx].status = normalizedStatusStr || customersData[custIdx].status;
    customersData[custIdx].next_followup_date = nextFollowupIso;
    customersData[custIdx].date_updated = nowIso;
    if (isContractStatus) {
      updatedCustomerDeadline = computeContractExtendedDeadline(customersData[custIdx].assignment_deadline);
      updatedCustomerIsExpired = false;
      customersData[custIdx].assignment_deadline = updatedCustomerDeadline;
      customersData[custIdx].is_expired = false;
    }
  } else if (isContractStatus) {
    updatedCustomerDeadline = computeContractExtendedDeadline(null);
    updatedCustomerIsExpired = false;
  }

  invalidateCustomersCache();
  invalidateReportsCache();
  invalidateDashboardSummaryCache();
  invalidateAnalyticsCache();

  const fallbackRespBody: any = normalizeReportRecord(newReport);
  if (updatedCustomerDeadline) {
    fallbackRespBody.updated_customer_deadline = updatedCustomerDeadline;
    fallbackRespBody.updated_customer_is_expired = updatedCustomerIsExpired ?? false;
  }
  res.status(201).json(fallbackRespBody);
});

function isValidCustomerReportId(id: string): boolean {
  return typeof id === 'string' && id.trim().length > 0 && id.trim().length <= 128 && /^[a-zA-Z0-9_-]+$/.test(id.trim());
}

router.patch('/:id', async (req: Request, res: Response) => {
  const reqUser = getRequestUser(req);
  if (!reqUser.isAuthenticated) {
    return res.status(401).json({ error: 'لطفاً ابتدا وارد حساب کاربری خود شوید.' });
  }
  if (!reqUser.isSuperAdmin) {
    return res.status(403).json({ error: 'فقط سوپر ادمین مجاز به ویرایش گزارش مذاکره است.' });
  }

  const { id } = req.params;
  if (!isValidCustomerReportId(id)) {
    return res.status(400).json({ error: 'شناسه گزارش مذاکره نامعتبر است.' });
  }

  const payload = req.body || {};
  const allowedUpdate: Record<string, any> = {};

  if (payload.report_text !== undefined) {
    const cleanText = String(payload.report_text ?? '').trim();
    if (!cleanText) {
      return res.status(400).json({ error: 'متن گزارش مذاکره نمی‌تواند خالی باشد.' });
    }
    allowedUpdate.report_text = cleanText;
  }
  if (payload.customer_negotiator_name !== undefined) {
    allowedUpdate.customer_negotiator_name = String(payload.customer_negotiator_name ?? '').trim();
  }
  if (payload.negotiation_phone !== undefined) {
    allowedUpdate.negotiation_phone = String(payload.negotiation_phone ?? '').trim();
  }
  if (payload.negotiation_status !== undefined) {
    const st = String(payload.negotiation_status ?? '').trim();
    allowedUpdate.negotiation_status =
      st === 'قرارداد / فاکتور' || st === 'قرارداد/فاکتور' ? 'قرارداد' : st;
  }
  if (payload.negotiation_score !== undefined) {
    const sc = Number(payload.negotiation_score);
    if (Number.isFinite(sc)) {
      allowedUpdate.negotiation_score = Math.min(10, Math.max(1, Math.round(sc)));
    }
  }
  if (payload.next_followup_date !== undefined) {
    allowedUpdate.next_followup_date = payload.next_followup_date
      ? normalizeToIsoDateTime(payload.next_followup_date)
      : null;
  }
  if (payload.contract_number !== undefined) {
    allowedUpdate.contract_number = String(payload.contract_number ?? '').trim() || null;
  }
  if (payload.contract_date !== undefined) {
    allowedUpdate.contract_date = payload.contract_date
      ? normalizeToIsoDateTime(payload.contract_date)
      : null;
  }
  if (payload.contract_items !== undefined) {
    allowedUpdate.contract_items = String(payload.contract_items ?? '').trim() || null;
  }
  if (payload.contract_amount !== undefined) {
    if (payload.contract_amount === null || payload.contract_amount === '') {
      allowedUpdate.contract_amount = null;
    } else {
      const amt = Number(payload.contract_amount);
      allowedUpdate.contract_amount = Number.isFinite(amt) && amt >= 0 ? Math.round(amt) : null;
    }
  }

  if (Object.keys(allowedUpdate).length === 0) {
    return res.status(400).json({ error: 'هیچ فیلد معتبری برای ویرایش ارسال نشده است.' });
  }

  let affectedCustomerId: string | null = null;
  const localIdx = reportsData.findIndex((r) => String(r.id) === String(id));
  if (localIdx >= 0 && reportsData[localIdx].customer_id) {
    affectedCustomerId = String(reportsData[localIdx].customer_id);
  }

  let updatedRecord: any = null;

  let previousReportStatus: string | null =
    localIdx >= 0 ? String(reportsData[localIdx]?.negotiation_status || '').trim() : null;

  if (directusUrl && directusAdminToken) {
    try {
      const existingRes = await directusFetch(
        `/items/customer_reports/${encodeURIComponent(id)}?fields=id,customer_id,negotiation_status`
      ).catch(() => null);
      if (existingRes?.data?.customer_id) {
        affectedCustomerId =
          typeof existingRes.data.customer_id === 'object'
            ? String(existingRes.data.customer_id.id)
            : String(existingRes.data.customer_id);
      }
      if (existingRes?.data?.negotiation_status !== undefined) {
        previousReportStatus = String(existingRes.data.negotiation_status || '').trim();
      }

      const patched = await directusFetch(`/items/customer_reports/${encodeURIComponent(id)}`, {
        method: 'PATCH',
        body: JSON.stringify(allowedUpdate),
      });
      updatedRecord = patched?.data || { ...(localIdx >= 0 ? reportsData[localIdx] : { id }), ...allowedUpdate };
    } catch (err: any) {
      return res.status(500).json({
        error: 'REPORT_UPDATE_FAILED',
        message: `خطا در ویرایش گزارش مذاکره: ${err.message}`,
      });
    }
  }

  if (localIdx >= 0) {
    reportsData[localIdx] = { ...reportsData[localIdx], ...allowedUpdate };
    if (!updatedRecord) updatedRecord = reportsData[localIdx];
  } else if (!updatedRecord) {
    return res.status(404).json({ error: 'گزارش مورد نظر یافت نشد.' });
  }

  const transitionedToContract =
    allowedUpdate.negotiation_status === 'قرارداد' &&
    previousReportStatus !== 'قرارداد' &&
    previousReportStatus !== 'قرارداد / فاکتور' &&
    previousReportStatus !== 'قرارداد/فاکتور';

  let patchExtendedDeadline: string | null = null;

  if (affectedCustomerId) {
    await syncCustomerFollowupFromLatestReport(affectedCustomerId);

    if (transitionedToContract) {
      if (directusUrl && directusAdminToken) {
        const custRes = await directusFetch(`/items/customers/${encodeURIComponent(affectedCustomerId)}`).catch(
          () => null
        );
        if (custRes?.data) {
          patchExtendedDeadline = computeContractExtendedDeadline(custRes.data.assignment_deadline);
          await directusFetch(`/items/customers/${encodeURIComponent(affectedCustomerId)}`, {
            method: 'PATCH',
            body: JSON.stringify({
              status: 'قرارداد',
              assignment_deadline: patchExtendedDeadline,
              is_expired: false,
              date_updated: new Date().toISOString(),
            }),
          }).catch(() => {});
        }
      }
      const cIdx = customersData.findIndex((c) => String(c.id) === String(affectedCustomerId));
      if (cIdx >= 0) {
        patchExtendedDeadline =
          patchExtendedDeadline || computeContractExtendedDeadline(customersData[cIdx].assignment_deadline);
        customersData[cIdx].status = 'قرارداد';
        customersData[cIdx].assignment_deadline = patchExtendedDeadline;
        customersData[cIdx].is_expired = false;
      }
    } else if (allowedUpdate.negotiation_status) {
      const cIdx = customersData.findIndex((c) => String(c.id) === String(affectedCustomerId));
      if (cIdx >= 0) {
        const custReports = reportsData
          .filter((r) => String(r.customer_id) === String(affectedCustomerId))
          .sort((a, b) => new Date(b.date_created || 0).getTime() - new Date(a.date_created || 0).getTime());
        if (custReports[0] && String(custReports[0].id) === String(id)) {
          customersData[cIdx].status = allowedUpdate.negotiation_status;
        }
      }
    }
  }

  invalidateCustomersCache();
  invalidateReportsCache();
  invalidateDashboardSummaryCache();
  invalidateAnalyticsCache();

  const normalizedPatchResp: any = normalizeReportRecord(updatedRecord);
  if (patchExtendedDeadline) {
    normalizedPatchResp.updated_customer_deadline = patchExtendedDeadline;
    normalizedPatchResp.updated_customer_is_expired = false;
  }
  return res.json(normalizedPatchResp);
});

router.delete('/:id', async (req: Request, res: Response) => {
  const { id } = req.params;
  const reqUser = getRequestUser(req);

  if (!reqUser.isAuthenticated) {
    return res.status(401).json({ error: 'لطفاً ابتدا وارد حساب کاربری خود شوید.' });
  }
  if (!reqUser.isSuperAdmin) {
    return res.status(403).json({ error: 'فقط سوپر ادمین اجازه حذف گزارش مذاکره را دارد.' });
  }
  if (!isValidCustomerReportId(id)) {
    return res.status(400).json({ error: 'شناسه گزارش مذاکره نامعتبر است.' });
  }

  let deletedCustId: string | null = null;
  const foundReport = reportsData.find((r) => String(r.id) === String(id));
  if (foundReport) deletedCustId = String(foundReport.customer_id);

  if (directusUrl && directusAdminToken) {
    try {
      const repRes = await directusFetch(
        `/items/customer_reports/${encodeURIComponent(id)}?fields=customer_id`
      ).catch(() => null);
      if (repRes?.data?.customer_id) {
        deletedCustId =
          typeof repRes.data.customer_id === 'object'
            ? String(repRes.data.customer_id.id)
            : String(repRes.data.customer_id);
      }

      await directusFetch(`/items/customer_reports/${encodeURIComponent(id)}`, { method: 'DELETE' });

      const localIdx = reportsData.findIndex((r) => String(r.id) === String(id));
      if (localIdx >= 0) {
        reportsData.splice(localIdx, 1);
      }

      if (deletedCustId) {
        await syncCustomerFollowupFromLatestReport(deletedCustId);
      }

      invalidateCustomersCache();
      invalidateReportsCache();
      invalidateDashboardSummaryCache();
      invalidateAnalyticsCache();
      return res.status(204).send();
    } catch (err: any) {
      return res.status(500).json({
        error: 'REPORT_DELETE_FAILED',
        message: `خطا در حذف گزارش: ${err.message}`,
      });
    }
  }

  const idx = reportsData.findIndex((r) => String(r.id) === String(id));
  if (idx >= 0) {
    reportsData.splice(idx, 1);
  }
  if (deletedCustId) {
    await syncCustomerFollowupFromLatestReport(deletedCustId);
  }
  invalidateCustomersCache();
  invalidateReportsCache();
  invalidateDashboardSummaryCache();
  invalidateAnalyticsCache();
  res.status(204).send();
});

let repairReportsCache: any[] | null = null;
let repairReportsCacheTime = 0;

// POST /api/reports/repair-negotiators - Fast & Safe Repair of negotiator_name & next_followup_date for legacy imported reports
router.post('/repair-negotiators', async (req: Request, res: Response) => {
  const { items, dry_run, repair_negotiators, repair_followups, repair_type } = req.body;
  if (!Array.isArray(items) || items.length === 0) {
    return res.status(400).json({ error: 'آرایه رکوردهای فایل ارسال نشده است.' });
  }

  const repairNegotiatorsOpt = repair_negotiators !== false && repair_type !== 'followup_date';
  const repairFollowupsOpt = repair_followups !== false && repair_type !== 'negotiator';

  const isDryRun = dry_run !== false;

  // 1. Fetch all existing customer reports with in-memory caching
  let existingReports: any[] = [];
  if (repairReportsCache && Date.now() - repairReportsCacheTime < 5 * 60 * 1000) {
    existingReports = repairReportsCache;
  } else if (directusUrl && directusAdminToken) {
    try {
      const directusRes = await directusFetchAllPages(
        '/items/customer_reports?fields=id,negotiation_phone,date_created,negotiator_name,customer_negotiator_name,next_followup_date,report_text',
        {},
        100000
      );
      existingReports = directusRes.data || [];
      repairReportsCache = existingReports;
      repairReportsCacheTime = Date.now();
    } catch (e: any) {
      console.warn('Failed to fetch Directus reports for repair, fallback to cache:', e.message);
      existingReports = await ensureReportsCache().catch(() => reportsData);
    }
  } else {
    existingReports = await ensureReportsCache().catch(() => reportsData);
  }

  const getPhoneDigits = (str?: string | null): string => {
    if (!str) return '';
    let clean = String(str).replace(/[^\d]/g, '');
    if (clean.startsWith('0098') && clean.length > 12) {
      clean = clean.slice(4);
    } else if (clean.startsWith('98') && clean.length === 12) {
      clean = clean.slice(2);
    }
    return clean.replace(/^0+/, '');
  };

  const CP1252_REVERSE_MAP: Record<number, number> = {
    0x20AC: 0x80, 0x201A: 0x82, 0x0192: 0x83, 0x201E: 0x84, 0x2026: 0x85, 0x2020: 0x86,
    0x2021: 0x87, 0x02C6: 0x88, 0x2030: 0x89, 0x0160: 0x8A, 0x2039: 0x8B, 0x0152: 0x8C,
    0x017D: 0x8E, 0x2018: 0x91, 0x2019: 0x92, 0x201C: 0x93, 0x201D: 0x94, 0x2022: 0x95,
    0x2013: 0x96, 0x2014: 0x97, 0x02DC: 0x98, 0x2122: 0x99, 0x0161: 0x9A, 0x203A: 0x9B,
    0x0153: 0x9C, 0x017E: 0x9E, 0x0178: 0x9F,
  };

  const fixMojibake = (str?: string | null): string => {
    if (!str || typeof str !== 'string') return '';
    if (/[ØÙÛÚ]/.test(str)) {
      try {
        const bytes = new Uint8Array(
          [...str].map((ch) => {
            const code = ch.charCodeAt(0);
            return CP1252_REVERSE_MAP[code] || (code <= 0xFF ? code : 0x3F);
          })
        );
        const decoded = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
        if (decoded && !/[\uFFFD]/.test(decoded)) {
          return decoded;
        }
      } catch {}
    }
    return str;
  };

  const jalaliToGregorian = (jy: number, jm: number, jd: number) => {
    jy = jy - 979;
    jm = jm - 1;
    jd = jd - 1;
    let j_day_no = 365 * jy + Math.floor(jy / 33) * 8 + Math.floor(((jy % 33) + 3) / 4);
    for (let i = 0; i < jm; ++i) j_day_no += i < 6 ? 31 : 30;
    j_day_no += jd;
    let g_day_no = j_day_no + 79;
    let gy = 1600 + 400 * Math.floor(g_day_no / 146097);
    g_day_no = g_day_no % 146097;
    let leap = true;
    if (g_day_no >= 36525) {
      g_day_no--;
      gy += 100 * Math.floor(g_day_no / 36524);
      g_day_no = g_day_no % 36524;
      if (g_day_no >= 365) g_day_no++;
      else leap = false;
    }
    gy += 4 * Math.floor(g_day_no / 1461);
    g_day_no %= 1461;
    if (g_day_no >= 366) {
      leap = false;
      g_day_no--;
      gy += Math.floor(g_day_no / 365);
      g_day_no = g_day_no % 365;
    }
    const g_days_in_month = [31, leap ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
    let gm = 0;
    while (gm < 12 && g_day_no >= g_days_in_month[gm]) {
      g_day_no -= g_days_in_month[gm];
      gm++;
    }
    return { gy, gm: gm + 1, gd: g_day_no + 1 };
  };

  const parseTimeMs = (dateVal?: any): number => {
    if (!dateVal) return NaN;
    if (typeof dateVal === 'number' && dateVal > 20000 && dateVal < 60000) {
      return Math.round((dateVal - 25569) * 86400 * 1000);
    }
    const str = String(dateVal).trim();
    const num = Number(str);
    if (!isNaN(num) && num > 20000 && num < 60000) {
      return Math.round((num - 25569) * 86400 * 1000);
    }
    if (/^1[34]\d\d[\/\-]/.test(str)) {
      try {
        const parts = str.split(/\s+/);
        const datePart = parts[0];
        const timePart = parts[1] || '00:00:00';
        const [jy, jm, jd] = datePart.split(/[\/\-]/).map((p) => parseInt(p, 10));
        if (!isNaN(jy) && !isNaN(jm) && !isNaN(jd)) {
          const g = jalaliToGregorian(jy, jm, jd);
          const iso = `${g.gy}-${String(g.gm).padStart(2, '0')}-${String(g.gd).padStart(2, '0')}T${timePart}`;
          const t = new Date(iso).getTime();
          if (!isNaN(t)) return t;
        }
      } catch {}
    }
    let ms = new Date(str).getTime();
    if (isNaN(ms)) {
      ms = new Date(str.replace(' ', 'T')).getTime();
    }
    return ms;
  };

  // Build O(1) phone and minute time indexes
  const phoneMap = new Map<string, any[]>();
  const minuteMap = new Map<number, any[]>();

  for (const rep of existingReports) {
    const pDigits = getPhoneDigits(rep.negotiation_phone);
    if (pDigits) {
      if (!phoneMap.has(pDigits)) phoneMap.set(pDigits, []);
      phoneMap.get(pDigits)!.push(rep);

      if (pDigits.length > 10) {
        const last10 = pDigits.slice(-10);
        if (!phoneMap.has(last10)) phoneMap.set(last10, []);
        phoneMap.get(last10)!.push(rep);
      }
    }

    if (rep.date_created) {
      const ms = parseTimeMs(rep.date_created);
      if (!isNaN(ms)) {
        const minKey = Math.floor(ms / 60000);
        if (!minuteMap.has(minKey)) minuteMap.set(minKey, []);
        minuteMap.get(minKey)!.push(rep);
      }
    }
  }

  const totalInputRows = items.length;
  let matchedCount = 0;
  let needsUpdateCount = 0;
  let alreadyMatchingCount = 0;
  let unmatchedCount = 0;

  const patchItemsMap = new Map<string, any>();
  const previewUpdates: any[] = [];
  const unmatchedSamples: any[] = [];

  for (const r of items) {
    const getVal = (aliases: string[]): string => {
      for (const a of aliases) {
        if (r[a] !== undefined && r[a] !== null && String(r[a]).trim() !== '') {
          return String(r[a]).trim();
        }
        const found = Object.keys(r).find((k) => k.trim().toLowerCase() === a.toLowerCase());
        if (found && r[found] !== undefined && r[found] !== null && String(r[found]).trim() !== '') {
          return String(r[found]).trim();
        }
      }
      return '';
    };

    const rawPhone = getVal(['callNum', 'call_num', 'negotiation_phone', 'phone', 'mobile', 'شماره تماس', 'تلفن', 'موبایل', 'شماره']);
    const rawDate = getVal(['insertDate', 'insert_date', 'date_created', 'dateTime', 'datetime', 'updateDate', 'تاریخ ثبت', 'تاریخ']);
    const rawNegotiator = getVal(['negotiator', 'negotiator_name', 'user', 'personnel_name', 'مذاکره‌کننده', 'مذاکره کننده', 'نام مذاکره کننده', 'طرف مذاکره']);
    const rawReportSnippet = getVal(['report', 'report_text', 'گزارش', 'متن گزارش', 'شرح مذاکره']);

    let rawNextDate = getVal([
      'nextFollow',
      'next_followup_date',
      'next_followup',
      'next_date',
      'nextDate',
      'next_follow',
      'تاریخ پیگیری بعدی',
      'تاریخ پیگیری',
      'موعد پیگیری',
    ]);

    if (!rawNextDate) {
      const nextP = getVal(['next', 'تاریخ پیگیری']);
      const followP = getVal(['follow', 'زمان پیگیری', 'ساعت پیگیری']);
      if (nextP) {
        rawNextDate = followP ? `${nextP} ${followP}` : nextP;
      }
    }

    if (!rawNegotiator && !rawNextDate) {
      unmatchedCount++;
      if (unmatchedSamples.length < 20) unmatchedSamples.push({ ...r, reason: 'اطلاعات نام یا تاریخ پیگیری در فایل موجود نیست' });
      continue;
    }

    const cleanTargetNegotiator = fixMojibake(rawNegotiator.trim());
    const normNextDate = normalizeToIsoDateTime(rawNextDate);
    const pDigits = getPhoneDigits(rawPhone);

    let candidates: any[] = [];
    if (pDigits) {
      candidates = phoneMap.get(pDigits) || (pDigits.length > 10 ? phoneMap.get(pDigits.slice(-10)) : undefined) || [];
    }

    // Fallback search by time window +/- 15 minutes if no phone match
    if (candidates.length === 0) {
      const incomingTime = parseTimeMs(rawDate);
      if (!isNaN(incomingTime)) {
        const incMin = Math.floor(incomingTime / 60000);
        for (let m = incMin - 15; m <= incMin + 15; m++) {
          const list = minuteMap.get(m);
          if (list) {
            candidates.push(...list);
          }
        }
      }
    }

    if (candidates.length === 0) {
      unmatchedCount++;
      if (unmatchedSamples.length < 20) unmatchedSamples.push({ ...r, reason: 'گزارشی با این شماره یا تاریخ در سیستم پیدا نشد' });
      continue;
    }

    let bestMatch: any = null;
    let bestScore = -1;
    const incomingTime = parseTimeMs(rawDate);

    for (const c of candidates) {
      let score = 0;

      // 1. Phone match score
      if (pDigits && c.negotiation_phone) {
        const cPhoneDigits = getPhoneDigits(c.negotiation_phone);
        if (cPhoneDigits && (cPhoneDigits === pDigits || cPhoneDigits.endsWith(pDigits) || pDigits.endsWith(cPhoneDigits))) {
          score += 100;
        }
      }

      // 2. Time proximity score (minute window tolerance)
      if (!isNaN(incomingTime) && c.date_created) {
        const cTime = parseTimeMs(c.date_created);
        if (!isNaN(cTime)) {
          const diffMinutes = Math.abs(Math.round((cTime - incomingTime) / 60000));
          if (diffMinutes === 0) {
            score += 120; // Exact minute match!
          } else if (diffMinutes <= 2) {
            score += 90;  // Within 2 minutes
          } else if (diffMinutes <= 10) {
            score += 50;  // Within 10 minutes
          } else if (diffMinutes <= 60) {
            score += 20;  // Within 1 hour
          }
        }
      }

      // 3. Report snippet text match
      if (rawReportSnippet && c.report_text) {
        const cleanSnippet = rawReportSnippet.slice(0, 15).replace(/[^\w\u0600-\u06FF]/g, '').trim();
        const cleanCReport = c.report_text.slice(0, 30).replace(/[^\w\u0600-\u06FF]/g, '').trim();
        if (cleanSnippet && cleanCReport && (cleanCReport.includes(cleanSnippet) || cleanSnippet.includes(cleanCReport))) {
          score += 150; // High confidence on report text match
        }
      }

      // 4. Negotiator / Staff name match
      if (rawNegotiator && c.negotiator_name) {
        const normN1 = fixMojibake(rawNegotiator).trim();
        const normN2 = fixMojibake(c.negotiator_name).trim();
        if (normN1 && normN2 && (normN1 === normN2 || normN1.includes(normN2) || normN2.includes(normN1))) {
          score += 30;
        }
      }

      if (score > bestScore) {
        bestScore = score;
        bestMatch = c;
      }
    }

    // Threshold check for non-phone matching: require score >= 80 to avoid false positives
    if (!pDigits && bestScore < 80) {
      unmatchedCount++;
      if (unmatchedSamples.length < 20) unmatchedSamples.push({ ...r, reason: 'گزارش بدون شماره تلفن، تطبیق زمان یا متن کافی در سیستم نداشت' });
      continue;
    }

    if (!bestMatch) {
      unmatchedCount++;
      if (unmatchedSamples.length < 20) unmatchedSamples.push({ ...r, reason: 'هیچ رکوردی برای تطبیق یافت نشد' });
      continue;
    }

    matchedCount++;
    const currentCustomerNegotiator = (bestMatch.customer_negotiator_name || '').trim();
    const currentFollowupDate = bestMatch.next_followup_date || null;

    const negotiatorNeedsUpdate = repairNegotiatorsOpt && Boolean(cleanTargetNegotiator) && (currentCustomerNegotiator !== cleanTargetNegotiator);
    const followupNeedsUpdate = repairFollowupsOpt && Boolean(normNextDate) && (currentFollowupDate !== normNextDate);

    if (negotiatorNeedsUpdate || followupNeedsUpdate) {
      needsUpdateCount++;
      const patchObj: Record<string, any> = { id: bestMatch.id };
      if (negotiatorNeedsUpdate) {
        patchObj.customer_negotiator_name = cleanTargetNegotiator;
      }
      if (followupNeedsUpdate) {
        patchObj.next_followup_date = normNextDate;
      }
      patchItemsMap.set(bestMatch.id, patchObj);

      if (previewUpdates.length < 100) {
        previewUpdates.push({
          id: bestMatch.id,
          phone: bestMatch.negotiation_phone || rawPhone,
          insertDate: bestMatch.date_created || rawDate,
          current_negotiator: fixMojibake(currentCustomerNegotiator) || '(خالی)',
          new_negotiator: fixMojibake(cleanTargetNegotiator),
          current_followup_date: currentFollowupDate,
          new_followup_date: normNextDate,
          negotiator_changed: negotiatorNeedsUpdate,
          followup_changed: followupNeedsUpdate,
        });
      }
    } else {
      alreadyMatchingCount++;
    }
  }

  if (isDryRun) {
    return res.json({
      dry_run: true,
      total_input_rows: totalInputRows,
      matched_count: matchedCount,
      needs_update_count: needsUpdateCount,
      already_matching_count: alreadyMatchingCount,
      unmatched_count: unmatchedCount,
      preview_updates: previewUpdates,
      unmatched_samples: unmatchedSamples,
    });
  }

  // Execute Batch Patching
  if (directusUrl && directusAdminToken && patchItemsMap.size > 0) {
    await directusSafeBatchPatch('customer_reports', patchItemsMap, 50);
  }

  // Update in-memory fallback
  for (const [id, patch] of patchItemsMap.entries()) {
    const idx = reportsData.findIndex((r) => r.id === id);
    if (idx >= 0) {
      if (patch.customer_negotiator_name !== undefined) {
        reportsData[idx].customer_negotiator_name = patch.customer_negotiator_name;
      }
      if (patch.next_followup_date !== undefined) {
        reportsData[idx].next_followup_date = patch.next_followup_date;
      }
    }
  }

  repairReportsCache = null;
  invalidateReportsCache();
  invalidateDashboardSummaryCache();
  invalidateAnalyticsCache();

  return res.json({
    dry_run: false,
    success: true,
    total_updated: patchItemsMap.size,
    message: `اطلاعات (طرف مذاکره و تاریخ پیگیری بعدی) برای ${patchItemsMap.size} گزارش با موفقیت در پایگاه داده ترمیم و ذخیره شد.`,
  });
});

export default router;
