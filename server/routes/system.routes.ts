import { Router, Request, Response } from 'express';
import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import {
  directusUrl,
  directusAdminToken,
  latestAccessToken,
  setLatestAccessToken,
  projectSettingsData,
  updateProjectSettingsData,
  personnelData,
  setPersonnelData,
  customersData,
  setCustomersData,
  reportsData,
  setReportsData,
  contactsData,
  setContactsData,
  initialPersonnel,
  tenantSettingsMap,
} from '../config.ts';
import { directusFetch, directusFetchAllPages, directusSafeBatchInsert, directusSafeBatchPatch, isDirectusCircuitOpen } from '../directus/client.ts';
import { getRequestUser, getRequestTenantId, extractFileId, formatAvatarUrl, matchesTenant, isSuperAdminPersonnel } from '../middlewares/auth.middleware.ts';
import {
  invalidateCustomersCache,
  invalidateReportsCache,
  getNeverExpiringPersonnelIds,
  isMarketerNeverExpiring,
} from '../directus/cache.ts';
import {
  resolveDirectusTenantId,
  buildDirectusTenantFilter,
  backfillNullTenantsDirectus,
  parseSmsPhones,
  extractDirectusTenantIdString,
} from '../directus/sync.ts';
import { normalizeContactValue, normalizePersianString } from '../services/phoneNormalizer.ts';
import { sendIppanelSmsPattern, invalidateTenantAdminPhonesCache, resetSmsEndpointCache } from '../services/sms.service.ts';
import { Personnel } from '../types.ts';

const router = Router();


// GET /api/health & /health for Docker container healthchecks
router.get('/api/health', (req: Request, res: Response) => {
  res.json({ status: 'ok', uptime: process.uptime(), timestamp: new Date().toISOString() });
});
router.get('/health', (req: Request, res: Response) => {
  res.json({ status: 'ok', uptime: process.uptime(), timestamp: new Date().toISOString() });
});

router.get('/bff-status', (req: Request, res: Response) => {
  const isOnline = Boolean(directusUrl && directusAdminToken && !isDirectusCircuitOpen());
  res.json({
    online: isOnline,
    mode: isOnline ? 'online_database' : 'in_memory_fallback',
    url: directusUrl || '',
    database: isOnline ? 'Directus' : 'In-Memory Store',
  });
});
router.get('/api/bff-status', (req: Request, res: Response) => {
  const isOnline = Boolean(directusUrl && directusAdminToken && !isDirectusCircuitOpen());
  res.json({
    online: isOnline,
    mode: isOnline ? 'online_database' : 'in_memory_fallback',
    url: directusUrl || '',
    database: isOnline ? 'Directus' : 'In-Memory Store',
  });
});

// In-memory cache for dashboard summary to prevent repeated heavy queries and 429/503 pressure
interface DashboardSummaryCacheItem {
  data: any;
  timestamp: number;
}
const dashboardSummaryCacheMap = new Map<string, DashboardSummaryCacheItem>();
const globalCallIdToUUIDMap = new Map<string, string>();
const uidToPersonnelMap = new Map<string, any>();
let migrationPersonnelCache: any[] | null = null;
let migrationCustomersCache: any[] | null = null;
let migrationCacheLastFetch = 0;
const DASHBOARD_CACHE_TTL_MS = 30000; // 30 seconds

export function invalidateDashboardSummaryCache() {
  dashboardSummaryCacheMap.clear();
}

// GET /api/dashboard-summary & /api/dashboard/summary
const handleDashboardSummary = async (req: Request, res: Response) => {
  const { userId, personnelId, isAdmin, isPersonnelAdmin, canViewAllCustomers, reportViewScope, userName, tenantId } = getRequestUser(req);
  const canViewAll = Boolean(isAdmin || isPersonnelAdmin || canViewAllCustomers || reportViewScope === 'all');
  const cacheKey = `${tenantId || 'all'}_${canViewAll ? 'admin' : userId || userName || 'staff'}`;
  const now = Date.now();
  const cached = dashboardSummaryCacheMap.get(cacheKey);
  if (cached && now - cached.timestamp < DASHBOARD_CACHE_TTL_MS) {
    return res.json(cached.data);
  }

  if (directusUrl && directusAdminToken && !isDirectusCircuitOpen()) {
    try {
      const tenantFilterAt0 = buildDirectusTenantFilter(tenantId, 0);
      const tenantFilterStr = tenantFilterAt0.consumed ? tenantFilterAt0.clause : '';

      const cleanPId = personnelId ? String(personnelId).trim().toLowerCase() : '';
      const rawUid = cleanPId.replace(/^p-/, '');
      const cleanUId = userId ? String(userId).trim().toLowerCase() : '';
      let resolvedUserName = userName ? userName.trim() : '';
      if (!resolvedUserName && cleanPId) {
        const matchedP = personnelData.find(
          (p) => String(p.id).toLowerCase() === cleanPId || String(p.user_id || '').toLowerCase() === cleanPId
        );
        if (matchedP?.name) resolvedUserName = matchedP.name.trim();
      }
      const normPersianName = resolvedUserName ? normalizePersianString(resolvedUserName) : '';

      const contractStatusIn =
        '%D9%82%D8%B1%D8%A7%D8%B1%D8%AF%D8%A7%D8%AF,%D9%82%D8%B1%D8%A7%D8%B1%D8%AF%D8%A7%D8%AF%20%2F%20%D9%81%D8%A7%DA%A9%D8%AA%D9%88%D8%B1,%D9%82%D8%B1%D8%A7%D8%B1%D8%AF%D8%A7%D8%AF%2F%D9%81%D8%A7%DA%A9%D8%AA%D9%88%D8%B1';

      // Build properly nested filter[_and] clauses for customers
      const buildCustFilter = (extraClauses: string[] = []): string => {
        let idx = 0;
        let out = '';
        const tFilter = buildDirectusTenantFilter(tenantId, idx);
        if (tFilter.consumed) {
          out += tFilter.clause;
          idx++;
        }
        if (!canViewAll) {
          let orIdx = 0;
          if (cleanPId) {
            out += `&filter[_and][${idx}][_or][${orIdx++}][assigned_marketer_id][_eq]=${encodeURIComponent(cleanPId)}`;
            if (rawUid && rawUid !== cleanPId) {
              out += `&filter[_and][${idx}][_or][${orIdx++}][assigned_marketer_id][_eq]=${encodeURIComponent(rawUid)}`;
              out += `&filter[_and][${idx}][_or][${orIdx++}][assigned_marketer_id][_eq]=${encodeURIComponent('p-' + rawUid)}`;
            }
          }
          if (cleanUId && cleanUId !== cleanPId) {
            out += `&filter[_and][${idx}][_or][${orIdx++}][assigned_marketer_id][_eq]=${encodeURIComponent(cleanUId)}`;
          }
          if (resolvedUserName) {
            out += `&filter[_and][${idx}][_or][${orIdx++}][assigned_marketer_name][_icontains]=${encodeURIComponent(resolvedUserName)}`;
            if (normPersianName && normPersianName !== resolvedUserName) {
              out += `&filter[_and][${idx}][_or][${orIdx++}][assigned_marketer_name][_icontains]=${encodeURIComponent(normPersianName)}`;
            }
          }
          if (orIdx > 0) idx++;
        }
        for (const clause of extraClauses) {
          out += clause.replace(/__IDX__/g, String(idx++));
        }
        return out;
      };

      // Build properly nested filter[_and] clauses for customer_reports (aligned with reports.routes.ts & analytics.routes.ts)
      const buildRepFilter = (includeContractClause = false): string => {
        let idx = 0;
        let out = '';
        const tFilter = buildDirectusTenantFilter(tenantId, idx);
        if (tFilter.consumed) {
          out += tFilter.clause;
          idx++;
        }
        if (!canViewAll) {
          let orIdx = 0;
          if (resolvedUserName) {
            out += `&filter[_and][${idx}][_or][${orIdx++}][negotiator_name][_icontains]=${encodeURIComponent(resolvedUserName)}`;
            if (normPersianName && normPersianName !== resolvedUserName) {
              out += `&filter[_and][${idx}][_or][${orIdx++}][negotiator_name][_icontains]=${encodeURIComponent(normPersianName)}`;
            }
          } else if (cleanPId) {
            out += `&filter[_and][${idx}][_or][${orIdx++}][customer_id][assigned_marketer_id][_eq]=${encodeURIComponent(cleanPId)}`;
          }
          if (orIdx > 0) idx++;
        }
        if (includeContractClause) {
          out +=
            `&filter[_and][${idx}][_or][0][negotiation_status][_in]=${contractStatusIn}` +
            `&filter[_and][${idx}][_or][1][contract_amount][_gt]=0` +
            `&filter[_and][${idx}][_or][2][contract_number][_nempty]=true`;
          idx++;
        }
        return out;
      };

      const neverExpIds = getNeverExpiringPersonnelIds();
      const nowSummaryIso = new Date().toISOString();
      const blacklistedSummaryEncoded = encodeURIComponent('لیست سیاه');
      const excludeNeverExpClause =
        neverExpIds.length > 0
          ? `&filter[_and][__IDX__][_or][0][assigned_marketer_id][_null]=true&filter[_and][__IDX__][_or][1][assigned_marketer_id][_nin]=${encodeURIComponent(neverExpIds.join(','))}`
          : '';
      const expiredTimeClause =
        `&filter[_and][__IDX__][_or][0][_and][0][assignment_deadline][_nnull]=true` +
        `&filter[_and][__IDX__][_or][0][_and][1][assignment_deadline][_lt]=${encodeURIComponent(nowSummaryIso)}` +
        `&filter[_and][__IDX__][_or][1][_and][0][assignment_deadline][_null]=true` +
        `&filter[_and][__IDX__][_or][1][_and][1][is_expired][_eq]=true`;

      const baseCustFilter = buildCustFilter();
      const expiredCustFilter = buildCustFilter(
        excludeNeverExpClause
          ? [`&filter[_and][__IDX__][status][_neq]=${blacklistedSummaryEncoded}`, expiredTimeClause, excludeNeverExpClause]
          : [`&filter[_and][__IDX__][status][_neq]=${blacklistedSummaryEncoded}`, expiredTimeClause]
      );
      const contractCustFilter = buildCustFilter([`&filter[_and][__IDX__][status][_in]=${contractStatusIn}`]);
      const baseRepFilter = buildRepFilter(false);
      const contractRepFilter = buildRepFilter(true);

      let nextTenantIdx = tenantFilterAt0.consumed ? 1 : 0;
      let freeIdx = nextTenantIdx;
      let freeCustFilter = `${tenantFilterStr}&filter[_and][${freeIdx++}][status][_neq]=${blacklistedSummaryEncoded}`;
      freeCustFilter +=
        `&filter[_and][${freeIdx}][_or][0][assigned_marketer_id][_null]=true` +
        `&filter[_and][${freeIdx}][_or][1][_and][0][assignment_deadline][_nnull]=true` +
        `&filter[_and][${freeIdx}][_or][1][_and][1][assignment_deadline][_lt]=${encodeURIComponent(nowSummaryIso)}` +
        `&filter[_and][${freeIdx}][_or][2][_and][0][assignment_deadline][_null]=true` +
        `&filter[_and][${freeIdx}][_or][2][_and][1][is_expired][_eq]=true`;
      freeIdx++;
      if (neverExpIds.length > 0) {
        freeCustFilter += `&filter[_and][${freeIdx}][_or][0][assigned_marketer_id][_null]=true&filter[_and][${freeIdx}][_or][1][assigned_marketer_id][_nin]=${encodeURIComponent(neverExpIds.join(','))}`;
      }
      const pendingStatusFilter = `${tenantFilterStr}&filter[_and][${nextTenantIdx}][status][_eq]=pending`;
      const leadFilter = `${tenantFilterStr}${!canViewAll && cleanPId ? `&filter[_and][${nextTenantIdx}][assigned_to][_eq]=${encodeURIComponent(cleanPId)}` : ''}`;

      // Fast, lightweight parallel queries
      const [
        totalCustomersRes,
        freeCustomersRes,
        expiredCustomersRes,
        contractsWonCustomersRes,
        reportsAggregateRes,
        contractReportsAggregateRes,
        totalColdLeadsRes,
        adminReportsRes,
        pendingLeavesRes,
        pendingAdvancesRes,
      ] = await Promise.all([
        directusFetch(`/items/customers?limit=1&meta=filter_count${baseCustFilter}`).catch(() => null),
        directusFetch(`/items/customers?limit=1&meta=filter_count${freeCustFilter}`).catch(() => null),
        directusFetch(`/items/customers?limit=1&meta=filter_count${expiredCustFilter}`).catch(() => null),
        directusFetch(`/items/customers?limit=1&meta=filter_count${contractCustFilter}`).catch(() => null),
        directusFetch(`/items/customer_reports?aggregate[count]=*&aggregate[sum]=contract_amount&aggregate[avg]=negotiation_score${baseRepFilter}`).catch((e) => {
          console.warn('[Dashboard Summary] reportsAggregateRes error:', e?.message);
          return null;
        }),
        directusFetch(`/items/customer_reports?aggregate[count]=*&aggregate[sum]=contract_amount${contractRepFilter}`).catch((e) => {
          console.warn('[Dashboard Summary] contractReportsAggregateRes error:', e?.message);
          return null;
        }),
        directusFetch(`/items/cold_leads?limit=1&meta=filter_count${leadFilter}`).catch(() => null),
        directusFetch(`/items/administrative_reports?limit=1&meta=filter_count${tenantFilterStr}`).catch(() => null),
        directusFetch(`/items/leave_requests?limit=1&meta=filter_count${pendingStatusFilter}`).catch(() => null),
        directusFetch(`/items/advance_requests?limit=1&meta=filter_count${pendingStatusFilter}`).catch(() => null),
      ]);

      const extractCount = (v: any): number => {
        if (v === null || v === undefined) return 0;
        if (typeof v === 'object') return Number(v['*'] ?? Object.values(v)[0] ?? 0) || 0;
        return Number(v || 0) || 0;
      };

      const totalCustomers = totalCustomersRes?.meta?.filter_count ?? totalCustomersRes?.meta?.total_count ?? 0;
      const freeCustomers = freeCustomersRes?.meta?.filter_count ?? 0;
      const isSelfNeverExpiring = !canViewAll && isMarketerNeverExpiring(personnelId || userId, userName);
      const expiredCustomers = isSelfNeverExpiring ? 0 : (expiredCustomersRes?.meta?.filter_count ?? 0);
      const contractsWon = contractsWonCustomersRes?.meta?.filter_count ?? 0;

      let totalReports = 0;
      let totalRevenue = 0;
      let avgScore = 8.5;

      if (reportsAggregateRes?.data && Array.isArray(reportsAggregateRes.data) && reportsAggregateRes.data.length > 0) {
        const repItem = reportsAggregateRes.data[0];
        totalReports = extractCount(repItem.count);
        totalRevenue = Number(repItem.sum?.contract_amount || 0);
        const rawAvg = Number(repItem.avg?.negotiation_score);
        if (!isNaN(rawAvg) && rawAvg > 0) {
          avgScore = Math.round(rawAvg * 10) / 10;
        }
      }

      let contractsReportsCount = contractsWon;
      if (
        contractReportsAggregateRes?.data &&
        Array.isArray(contractReportsAggregateRes.data) &&
        contractReportsAggregateRes.data.length > 0
      ) {
        const cItem = contractReportsAggregateRes.data[0];
        contractsReportsCount = extractCount(cItem.count);
        const cRev = Number(cItem.sum?.contract_amount || 0);
        if (cRev > totalRevenue) {
          totalRevenue = cRev;
        }
      }

      const totalColdLeads = totalColdLeadsRes?.meta?.filter_count ?? totalColdLeadsRes?.meta?.total_count ?? 0;
      const adminReportsCount = adminReportsRes?.meta?.filter_count ?? adminReportsRes?.meta?.total_count ?? 0;
      const pendingLeaves = pendingLeavesRes?.meta?.filter_count ?? 0;
      const pendingAdvances = pendingAdvancesRes?.meta?.filter_count ?? 0;

      const upcomingFollowups: any[] = [];
      const urgentExpiringCustomers: any[] = [];
      const inNegotiationCount = Math.max(0, totalCustomers - contractsWon);

      const resultPayload = {
        total_customers: totalCustomers,
        contracts_won_count: contractsWon,
        contracts_reports_count: contractsReportsCount,
        in_negotiation_count: inNegotiationCount,
        expired_customers_count: expiredCustomers,
        free_customers_count: freeCustomers,
        total_reports_count: totalReports,
        total_cold_leads_count: totalColdLeads,
        admin_reports_count: adminReportsCount,
        pending_leave_count: pendingLeaves,
        pending_advance_count: pendingAdvances,
        total_contract_revenue: totalRevenue,
        avg_negotiation_score: avgScore,
        upcoming_followups: upcomingFollowups,
        urgent_expiring_customers: urgentExpiringCustomers,
      };

      dashboardSummaryCacheMap.set(cacheKey, { data: resultPayload, timestamp: Date.now() });
      return res.json(resultPayload);
    } catch (err: any) {
      console.warn('Dashboard summary error:', err.message);
    }
  }

  const normMe = normalizePersianString(userName);
  const cleanPIdLocal = personnelId ? String(personnelId).trim().toLowerCase() : '';
  const rawPIdLocal = cleanPIdLocal.replace(/^p-/, '');
  const cleanUIdLocal = userId ? String(userId).trim().toLowerCase() : '';

  const scopedCustomersLocal = canViewAll
    ? customersData
    : customersData.filter((c) => {
        const mId = String(c.assigned_marketer_id || '').trim().toLowerCase();
        const rawMId = mId.replace(/^p-/, '');
        if (cleanPIdLocal && (mId === cleanPIdLocal || (rawPIdLocal && rawMId === rawPIdLocal))) return true;
        if (cleanUIdLocal && (mId === cleanUIdLocal || rawMId === cleanUIdLocal)) return true;
        const mName = normalizePersianString(c.assigned_marketer_name);
        if (normMe && mName && (mName === normMe || mName.includes(normMe))) return true;
        return false;
      });

  const scopedCustIds = new Set(scopedCustomersLocal.map((c) => String(c.id)));
  const scopedReportsLocal = canViewAll
    ? reportsData
    : reportsData.filter((r) => {
        const rNeg = normalizePersianString(r.negotiator_name);
        if (normMe && rNeg && (rNeg === normMe || rNeg.includes(normMe))) return true;
        if (!normMe && r.customer_id && scopedCustIds.has(String(r.customer_id))) return true;
        return false;
      });

  const isContractReportLocal = (r: any) => {
    const st = String(r.negotiation_status || '').trim();
    return (
      st === 'قرارداد' ||
      st === 'قرارداد / فاکتور' ||
      st === 'قرارداد/فاکتور' ||
      Boolean(r.contract_number && String(r.contract_number).trim()) ||
      (r.contract_amount && Number(r.contract_amount) > 0)
    );
  };

  const contractReportsLocal = scopedReportsLocal.filter(isContractReportLocal);
  const totalRevenueLocal = contractReportsLocal.reduce((acc, r) => acc + (Number(r.contract_amount) || 0), 0);
  const scoredLocal = scopedReportsLocal.filter((r) => r.negotiation_score && Number(r.negotiation_score) > 0);
  const avgScoreLocal =
    scoredLocal.length > 0
      ? Math.round((scoredLocal.reduce((acc, r) => acc + Number(r.negotiation_score || 0), 0) / scoredLocal.length) * 10) / 10
      : 8.5;

  const startOfTodayMs = new Date().setHours(0, 0, 0, 0);
  const sortedUpcomingFollowups = scopedCustomersLocal
    .filter((c) => Boolean(c.next_followup_date) && !isNaN(new Date(c.next_followup_date!).getTime()))
    .sort((a, b) => {
      const aTime = new Date(a.next_followup_date!).getTime();
      const bTime = new Date(b.next_followup_date!).getTime();
      const aUp = aTime >= startOfTodayMs;
      const bUp = bTime >= startOfTodayMs;
      if (aUp && !bUp) return -1;
      if (!aUp && bUp) return 1;
      if (aUp && bUp) return aTime - bTime;
      return bTime - aTime;
    })
    .slice(0, 5);

  const urgentExpiring = scopedCustomersLocal
    .filter((c) => {
      if (
        c.never_expires ||
        isMarketerNeverExpiring(c.assigned_marketer_id, c.assigned_marketer_name)
      ) {
        return false;
      }
      if (!c.assignment_deadline || c.is_expired || c.status === 'لیست سیاه') return false;
      const days = Math.ceil((new Date(c.assignment_deadline).getTime() - Date.now()) / 86400000);
      return days >= 0 && days <= 3;
    })
    .slice(0, 5);

  const contractsWonCustLocal = scopedCustomersLocal.filter(
    (c) => c.status === 'قرارداد' || c.status === 'قرارداد / فاکتور'
  ).length;

  res.json({
    total_customers: scopedCustomersLocal.length,
    contracts_won_count: contractsWonCustLocal,
    contracts_reports_count: contractReportsLocal.length,
    in_negotiation_count: Math.max(0, scopedCustomersLocal.length - contractsWonCustLocal),
    expired_customers_count: scopedCustomersLocal.filter(
      (c) =>
        c.status !== 'لیست سیاه' &&
        c.is_expired &&
        !c.never_expires &&
        !isMarketerNeverExpiring(c.assigned_marketer_id, c.assigned_marketer_name)
    ).length,
    free_customers_count: customersData.filter(
      (c) =>
        c.status !== 'لیست سیاه' &&
        !c.never_expires &&
        !isMarketerNeverExpiring(c.assigned_marketer_id, c.assigned_marketer_name) &&
        (!c.assigned_marketer_id || c.is_expired)
    ).length,
    total_reports_count: scopedReportsLocal.length,
    total_cold_leads_count: 0,
    admin_reports_count: 0,
    pending_leave_count: 0,
    pending_advance_count: 0,
    total_contract_revenue: totalRevenueLocal,
    avg_negotiation_score: avgScoreLocal,
    upcoming_followups: sortedUpcomingFollowups,
    urgent_expiring_customers: urgentExpiring,
  });
};

router.get('/api/dashboard-summary', handleDashboardSummary);
router.get('/api/dashboard/summary', handleDashboardSummary);

// GET /api/project-settings
router.get('/api/project-settings', async (req: Request, res: Response) => {
  const { isSuperAdmin } = getRequestUser(req);

  if (directusUrl && directusAdminToken) {
    try {
      const resp = await directusFetch('/items/project_settings').catch(() => null);
      if (resp?.data) {
        const item = Array.isArray(resp.data) ? resp.data[0] : resp.data;
        if (item) {
          updateProjectSettingsData(item);
        }
      }
    } catch {}
  }

  const zarinpalConfigured = Boolean(
    (projectSettingsData.zarinpal_merchant && String(projectSettingsData.zarinpal_merchant).trim()) ||
      (process.env.ZARINPAL_MERCHANT && String(process.env.ZARINPAL_MERCHANT).trim())
  );

  if (!isSuperAdmin) {
    // Never expose global API secrets, sender line, or SMS patterns/texts to non-super-admins
    return res.json({
      zarinpal_configured: zarinpalConfigured,
    });
  }

  res.json({
    ...projectSettingsData,
    zarinpal_configured: zarinpalConfigured,
  });
});

// PATCH /api/project-settings
router.patch('/api/project-settings', async (req: Request, res: Response) => {
  const payload = req.body;
  const { isSuperAdmin } = getRequestUser(req);

  if (!isSuperAdmin) {
    return res.status(403).json({
      error: 'FORBIDDEN',
      message: 'تنها سوپر ادمین سامانه دسترسی به ویرایش تنظیمات کلان، پترن‌های پیامک و درگاه پرداخت را دارد.',
    });
  }

  updateProjectSettingsData(payload);

  if (directusUrl && directusAdminToken) {
    try {
      const fetchExist = await directusFetch('/items/project_settings').catch(() => null);
      const existingList = fetchExist?.data;
      if (Array.isArray(existingList) && existingList.length > 0) {
        const existingId = existingList[0].id;
        await directusFetch(`/items/project_settings/${existingId}`, {
          method: 'PATCH',
          body: JSON.stringify(payload)
        });
      } else {
        await directusFetch('/items/project_settings', {
          method: 'POST',
          body: JSON.stringify(payload)
        });
      }
    } catch (err: any) {
      console.warn('Directus project_settings save error:', err.message);
    }
  }

  resetSmsEndpointCache();

  res.json({
    success: true,
    settings: {
      ...projectSettingsData,
      zarinpal_configured: Boolean(
        projectSettingsData.zarinpal_merchant || process.env.ZARINPAL_MERCHANT
      ),
    },
  });
});

// POST /api/project-settings/test-sms
router.post('/api/project-settings/test-sms', async (req: Request, res: Response) => {
  const reqUser = getRequestUser(req);
  if (!reqUser.isAuthenticated) {
    return res.status(401).json({ success: false, error: 'لطفاً ابتدا وارد حساب کاربری خود شوید.' });
  }
  if (!reqUser.isSuperAdmin) {
    return res.status(403).json({
      success: false,
      error: 'ارسال پیامک تست و مدیریت پترن‌ها منحصراً برای سوپر ادمین مجاز است.',
    });
  }

  const { phone, pattern_code, variables, api_key, sender } = req.body;
  if (!phone || !pattern_code) {
    return res.status(400).json({ success: false, error: 'شماره تلفن و کد پترن الزامی هستند.' });
  }

  const result = await sendIppanelSmsPattern(phone, pattern_code, variables || {}, api_key, sender, {
    skipDedup: true,
  });
  if (result.success) {
    return res.json({
      success: true,
      messageId: result.messageId,
      endpoint: result.endpoint,
      durationMs: result.durationMs,
    });
  } else {
    return res.status(400).json({ success: false, error: result.error });
  }
});

// GET /api/tenant-settings (fetch per-tenant settings including SMS phones & unit sales commission toggle)
const handleGetTenantSettings = async (req: Request, res: Response) => {
  const reqUser = getRequestUser(req);
  const requestedRaw =
    (typeof req.query.tenant_id === 'string' && req.query.tenant_id.trim()) ||
    reqUser.tenantId ||
    getRequestTenantId(req) ||
    'default';

  let rawTenantId = requestedRaw;
  if (reqUser.isAuthenticated && !reqUser.isSuperAdmin) {
    const matchedAllowed = reqUser.allowedTenantIds.find((aid) => matchesTenant(aid, requestedRaw));
    rawTenantId = matchedAllowed || reqUser.tenantId;
  }

  const resolvedNum = rawTenantId !== 'all' ? resolveDirectusTenantId(rawTenantId) : null;
  const targetKey = resolvedNum ? String(resolvedNum) : rawTenantId;

  const allItems: Array<{
    id: string | number;
    tenant_id: string;
    sms_phones: string[];
    enable_unit_sales_commission: boolean;
  }> = [];

  if (directusUrl && directusAdminToken && !isDirectusCircuitOpen()) {
    try {
      const resp = await directusFetch('/items/tenant_settings?limit=200&sort=id');
      if (resp && Array.isArray(resp.data)) {
        tenantSettingsMap.clear();
        for (const item of resp.data) {
          const tId = extractDirectusTenantIdString(item?.tenant_id);
          if (!tId) continue;
          const phones = parseSmsPhones(item?.sms_phones);
          const enableUnit = Boolean(item?.enable_unit_sales_commission);
          const entry = {
            id: item.id !== undefined ? String(item.id) : `ts-${tId}`,
            tenant_id: tId,
            sms_phones: phones,
            enable_unit_sales_commission: enableUnit,
          };
          tenantSettingsMap.set(tId, entry);
          allItems.push({
            id: item.id,
            tenant_id: tId,
            sms_phones: phones,
            enable_unit_sales_commission: enableUnit,
          });
        }

        const visibleItems = reqUser.isSuperAdmin
          ? allItems
          : allItems.filter((it) =>
              reqUser.allowedTenantIds.some((aid) => matchesTenant(it.tenant_id, aid))
            );

        const matched = visibleItems.find(
          (it) =>
            it.tenant_id === targetKey ||
            it.tenant_id === rawTenantId ||
            (resolvedNum !== null && it.tenant_id === String(resolvedNum))
        );

        return res.json({
          id: matched?.id ?? null,
          tenant_id: targetKey,
          sms_phones: matched ? matched.sms_phones : [],
          enable_unit_sales_commission: matched ? matched.enable_unit_sales_commission : false,
          items: visibleItems,
        });
      }
    } catch (err: any) {
      console.warn('Directus tenant_settings fetch error:', err.message);
    }
  }

  for (const [, v] of tenantSettingsMap.entries()) {
    if (
      !reqUser.isSuperAdmin &&
      !reqUser.allowedTenantIds.some((aid) => matchesTenant(String(v.tenant_id), aid))
    ) {
      continue;
    }
    allItems.push({
      id: v.id ?? `ts-${v.tenant_id}`,
      tenant_id: String(v.tenant_id),
      sms_phones: parseSmsPhones(v.sms_phones),
      enable_unit_sales_commission: Boolean(v.enable_unit_sales_commission),
    });
  }

  const localMatched =
    tenantSettingsMap.get(targetKey) ||
    tenantSettingsMap.get(rawTenantId) ||
    (resolvedNum !== null ? tenantSettingsMap.get(String(resolvedNum)) : undefined);

  return res.json({
    id: localMatched?.id ?? null,
    tenant_id: targetKey,
    sms_phones: localMatched ? parseSmsPhones(localMatched.sms_phones) : [],
    enable_unit_sales_commission: Boolean(localMatched?.enable_unit_sales_commission),
    items: allItems,
  });
};

router.get('/api/tenant-settings', handleGetTenantSettings);
router.get('/tenant-settings', handleGetTenantSettings);

// PATCH / POST /api/tenant-settings
const handleSaveTenantSettings = async (req: Request, res: Response) => {
  const reqUser = getRequestUser(req);
  if (!reqUser.isAuthenticated || (!reqUser.isAdmin && reqUser.userRole !== 'admin')) {
    return res.status(403).json({
      error: 'FORBIDDEN',
      message: 'تنها مدیر سازمان مجاز به ویرایش تنظیمات سازمان است.',
    });
  }

  const rawTenantId =
    (req.body?.tenant_id !== undefined && req.body?.tenant_id !== null
      ? String(req.body.tenant_id).trim()
      : '') ||
    (typeof req.query.tenant_id === 'string' ? req.query.tenant_id.trim() : '') ||
    reqUser.tenantId;

  if (!rawTenantId || rawTenantId === 'all') {
    return res.status(400).json({
      error: 'INVALID_TENANT',
      message: 'لطفاً یک سازمان مشخص را برای ذخیره تنظیمات انتخاب کنید.',
    });
  }

  if (!reqUser.isSuperAdmin && !reqUser.allowedTenantIds.some((aid) => matchesTenant(aid, rawTenantId))) {
    return res.status(403).json({
      error: 'FORBIDDEN_TENANT',
      message: 'شما مجاز به ویرایش تنظیمات سازمان دیگر نیستید.',
    });
  }

  const resolvedNum = resolveDirectusTenantId(rawTenantId);
  const effectiveTenantId = resolvedNum ? String(resolvedNum) : rawTenantId;

  const hasSmsField = req.body?.sms_phones !== undefined;
  const hasUnitSalesField = req.body?.enable_unit_sales_commission !== undefined;

  const existingLocal =
    tenantSettingsMap.get(effectiveTenantId) ||
    tenantSettingsMap.get(rawTenantId) ||
    undefined;

  let phonesArr = hasSmsField
    ? parseSmsPhones(req.body.sms_phones)
    : parseSmsPhones(existingLocal?.sms_phones);
  let enableUnitSales = hasUnitSalesField
    ? Boolean(req.body.enable_unit_sales_commission)
    : Boolean(existingLocal?.enable_unit_sales_commission);

  let savedId: string | number = existingLocal?.id ?? `ts-${effectiveTenantId}`;

  if (directusUrl && directusAdminToken && !isDirectusCircuitOpen()) {
    try {
      const targetFilterId = resolvedNum || rawTenantId;
      const existingRes = await directusFetch(
        `/items/tenant_settings?filter[tenant_id][_eq]=${encodeURIComponent(String(targetFilterId))}&limit=1`
      ).catch(() => null);

      const existingItem =
        existingRes?.data && Array.isArray(existingRes.data) && existingRes.data.length > 0
          ? existingRes.data[0]
          : null;

      if (existingItem?.id) {
        if (!hasSmsField) {
          phonesArr = parseSmsPhones(existingItem.sms_phones);
        }
        if (!hasUnitSalesField) {
          enableUnitSales = Boolean(existingItem.enable_unit_sales_commission);
        }
        const patchBody: Record<string, any> = {};
        if (hasSmsField) patchBody.sms_phones = phonesArr.join(', ');
        if (hasUnitSalesField) patchBody.enable_unit_sales_commission = enableUnitSales;

        const patched = await directusFetch(`/items/tenant_settings/${existingItem.id}`, {
          method: 'PATCH',
          body: JSON.stringify(patchBody),
        });
        savedId = patched?.data?.id ?? existingItem.id;
      } else {
        const created = await directusFetch('/items/tenant_settings', {
          method: 'POST',
          body: JSON.stringify({
            tenant_id: resolvedNum || rawTenantId,
            sms_phones: phonesArr.join(', '),
            enable_unit_sales_commission: enableUnitSales,
          }),
        });
        if (created?.data?.id) {
          savedId = created.data.id;
        }
      }
    } catch (err: any) {
      console.warn('Directus tenant_settings save error:', err.message);
      return res.status(500).json({
        error: 'DIRECTUS_ERROR',
        message: 'خطا در ذخیره تنظیمات سازمان در پایگاه داده: ' + err.message,
      });
    }
  }

  tenantSettingsMap.set(effectiveTenantId, {
    id: String(savedId),
    tenant_id: effectiveTenantId,
    sms_phones: phonesArr,
    enable_unit_sales_commission: enableUnitSales,
  });
  invalidateTenantAdminPhonesCache(effectiveTenantId);
  invalidateTenantAdminPhonesCache(rawTenantId);

  return res.json({
    success: true,
    id: savedId,
    tenant_id: effectiveTenantId,
    sms_phones: phonesArr,
    enable_unit_sales_commission: enableUnitSales,
  });
};

router.patch('/api/tenant-settings', handleSaveTenantSettings);
router.post('/api/tenant-settings', handleSaveTenantSettings);
router.patch('/tenant-settings', handleSaveTenantSettings);
router.post('/tenant-settings', handleSaveTenantSettings);

// POST /api/auth/update-profile
router.post('/api/auth/update-profile', async (req: Request, res: Response) => {
  const {
    name,
    username,
    phone,
    profile_image,
    avatar,
    bank_card_number,
    iban,
    bank_accounts,
    national_id,
    emergency_contact_name,
    emergency_contact_phone,
    emergency_contact_relation,
    family_contacts,
  } = req.body;
  const reqUser = getRequestUser(req);
  if (!reqUser.isAuthenticated) {
    return res.status(401).json({
      error: 'UNAUTHORIZED',
      message: 'نشست کاربری معتبر نیست. لطفاً مجدداً وارد شوید.',
    });
  }
  const { userId, personnelId, userEmail, userName, isAdmin } = reqUser;

  const existingPersonnel = personnelData.find(
    p =>
      (personnelId && (p.id === personnelId || p.user_id === personnelId)) ||
      (userId && (p.id === userId || p.user_id === userId)) ||
      (userEmail && p.email?.toLowerCase() === userEmail?.toLowerCase())
  );
  const currentAvatar = existingPersonnel?.profile_image || existingPersonnel?.avatar || '';

  if (!isAdmin) {
    const hasUnauthorizedIdentityChange =
      (name !== undefined && String(name).trim() !== String(existingPersonnel?.name || '').trim()) ||
      (username !== undefined && String(username).trim() !== String(existingPersonnel?.username || '').trim()) ||
      (phone !== undefined && String(phone).trim() !== String(existingPersonnel?.phone || '').trim()) ||
      (national_id !== undefined && String(national_id).trim() !== String(existingPersonnel?.national_id || '').trim()) ||
      (profile_image !== undefined && String(profile_image || '').trim() !== String(currentAvatar || '').trim()) ||
      (avatar !== undefined && String(avatar || '').trim() !== String(currentAvatar || '').trim()) ||
      emergency_contact_name !== undefined ||
      emergency_contact_phone !== undefined ||
      emergency_contact_relation !== undefined ||
      family_contacts !== undefined;

    if (hasUnauthorizedIdentityChange) {
      return res.status(403).json({
        error: 'FORBIDDEN',
        message: 'تنها مدیر سیستم مجاز به تغییر اطلاعات هویتی و پرسنلی می‌باشد. شما فقط می‌توانید شماره کارت بانکی و شماره شبا را ویرایش کنید.',
      });
    }
  }

  const incomingImage = isAdmin ? (profile_image !== undefined ? profile_image : avatar) : undefined;
  const effectiveAvatar = isAdmin
    ? ((incomingImage !== undefined && incomingImage !== null && String(incomingImage).trim() !== '')
      ? incomingImage
      : (incomingImage === null ? '' : currentAvatar))
    : undefined;

  const personnelPatch: Record<string, any> = {};
  if (isAdmin) {
    if (name) personnelPatch.name = String(name).trim();
    if (username !== undefined) personnelPatch.username = String(username).trim();
    if (phone !== undefined) personnelPatch.phone = String(phone).trim();
    if (effectiveAvatar !== undefined) {
      personnelPatch.profile_image = effectiveAvatar;
      personnelPatch.avatar = effectiveAvatar;
    }
    if (national_id !== undefined) personnelPatch.national_id = String(national_id).trim();
    if (emergency_contact_name !== undefined) personnelPatch.emergency_contact_name = String(emergency_contact_name).trim();
    if (emergency_contact_phone !== undefined) personnelPatch.emergency_contact_phone = String(emergency_contact_phone).trim();
    if (emergency_contact_relation !== undefined) personnelPatch.emergency_contact_relation = String(emergency_contact_relation).trim();
    if (family_contacts !== undefined) personnelPatch.family_contacts = family_contacts;
  }
  if (Array.isArray(bank_accounts)) {
    const cleanAccounts = bank_accounts
      .filter((a: any) => a && typeof a === 'object')
      .slice(0, 15)
      .map((a: any, idx: number) => ({
        id: String(a.id || `ba-${idx + 1}`).slice(0, 64),
        bank_name: String(a.bank_name || '').trim().slice(0, 60) || (idx === 0 ? 'حساب اصلی' : `حساب ${idx + 1}`),
        card_number: String(a.card_number || '').replace(/[^0-9]/g, '').slice(0, 16),
        iban: String(a.iban || '').trim().toUpperCase().replace(/\s+/g, '').slice(0, 34),
        account_number: String(a.account_number || '').replace(/[^0-9]/g, '').slice(0, 30),
        is_default: Boolean(a.is_default) || idx === 0,
      }))
      .filter((a: any) => a.card_number || a.iban || a.account_number);
    const primaryAcc = cleanAccounts.find((a: any) => a.is_default) || cleanAccounts[0];
    personnelPatch.bank_card_number = primaryAcc?.card_number || '';
    personnelPatch.iban = primaryAcc?.iban || '';
    personnelPatch.permissions = {
      ...(existingPersonnel?.permissions || { allowed_menus: [] }),
      bank_accounts: cleanAccounts,
    };
  } else {
    if (bank_card_number !== undefined) personnelPatch.bank_card_number = String(bank_card_number).trim();
    if (iban !== undefined) personnelPatch.iban = String(iban).trim();
  }

  let targetPersonnel: any = null;

  const activeToken = directusAdminToken || latestAccessToken;
  if (directusUrl && activeToken) {
    try {
      let foundPId: string | null = null;
      if (personnelId) {
        const byId = await directusFetch(`/items/personnel/${personnelId}`).catch(() => null);
        if (byId?.data?.id) foundPId = byId.data.id;
      }
      if (!foundPId && userId) {
        const byUser = await directusFetch(`/items/personnel?filter[user_id][_eq]=${userId}`).catch(() => null);
        if (byUser?.data && Array.isArray(byUser.data) && byUser.data.length > 0) {
          foundPId = byUser.data[0].id;
        }
      }
      if (!foundPId && userEmail) {
        const byEmail = await directusFetch(`/items/personnel?filter[email][_eq]=${encodeURIComponent(userEmail)}`).catch(() => null);
        if (byEmail?.data && Array.isArray(byEmail.data) && byEmail.data.length > 0) {
          foundPId = byEmail.data[0].id;
        }
      }

      const directusFileId = isAdmin ? extractFileId(effectiveAvatar) : null;
      const directusPersonnelPatch: Record<string, any> = { ...personnelPatch };
      if (isAdmin) {
        if (directusFileId) {
          directusPersonnelPatch.profile_image = directusFileId;
        } else if (effectiveAvatar !== undefined) {
          directusPersonnelPatch.profile_image = effectiveAvatar || null;
        }
        delete directusPersonnelPatch.avatar;
      }

      if (foundPId) {
        const updatedRes = await directusFetch(`/items/personnel/${foundPId}`, {
          method: 'PATCH',
          body: JSON.stringify(directusPersonnelPatch)
        }).catch(() => null);
        targetPersonnel = updatedRes?.data || { ...(existingPersonnel || {}), id: foundPId, ...personnelPatch };
      } else if (isAdmin) {
        const newPId = personnelId || crypto.randomUUID();
        const createdRes = await directusFetch('/items/personnel', {
          method: 'POST',
          body: JSON.stringify({
            id: newPId,
            name: name || userName || 'کاربر سیستم',
            email: userEmail || '',
            phone: phone || '',
            role: 'marketer',
            status: 'active',
            user_id: userId || null,
            ...directusPersonnelPatch
          })
        }).catch(() => null);
        targetPersonnel = createdRes?.data || { id: newPId, ...personnelPatch };
      }

      // Determine the actual directus_users ID to patch avatar and first_name (admins only)
      if (isAdmin) {
        let actualDirectusUserId: string | null = null;
        if (userId && !String(userId).startsWith('p-')) {
          const uCheck = await directusFetch(`/users/${userId}?fields=id`).catch(() => null);
          if (uCheck?.data?.id) actualDirectusUserId = uCheck.data.id;
        }
        if (!actualDirectusUserId && targetPersonnel?.user_id) {
          actualDirectusUserId = targetPersonnel.user_id;
        }
        if (!actualDirectusUserId && (userEmail || targetPersonnel?.email)) {
          const em = (userEmail || targetPersonnel?.email || '').toLowerCase().trim();
          const byEmail = await directusFetch(`/users?filter[email][_eq]=${encodeURIComponent(em)}&fields=id&limit=1`).catch(() => null);
          if (byEmail?.data?.[0]?.id) actualDirectusUserId = byEmail.data[0].id;
        }

        if (actualDirectusUserId) {
          const userPatch: Record<string, any> = {};
          if (name) userPatch.first_name = name;
          if (effectiveAvatar !== undefined) {
            if (directusFileId) {
              userPatch.avatar = directusFileId;
            } else if (!effectiveAvatar) {
              userPatch.avatar = null;
            }
          }
          if (Object.keys(userPatch).length > 0) {
            await directusFetch(`/users/${actualDirectusUserId}`, {
              method: 'PATCH',
              body: JSON.stringify(userPatch)
            }).catch((e) => console.warn('Could not update directus user profile:', e.message));
          }
        }
      }
    } catch (err: any) {
      console.error('Directus personnel profile update error:', err.message);
    }
  }

  const finalAvatarUrl = isAdmin
    ? (formatAvatarUrl(effectiveAvatar) || (typeof effectiveAvatar === 'string' ? effectiveAvatar : currentAvatar))
    : currentAvatar;
  if (targetPersonnel) {
    targetPersonnel.profile_image = finalAvatarUrl || targetPersonnel.profile_image || currentAvatar;
    targetPersonnel.avatar = finalAvatarUrl || targetPersonnel.avatar || currentAvatar;
  }

  const targetId = personnelId || userId;
  const idx = personnelData.findIndex(
    p =>
      (targetId && (p.id === targetId || p.user_id === targetId)) ||
      (userEmail && p.email?.toLowerCase() === userEmail?.toLowerCase())
  );
  if (idx >= 0) {
    personnelData[idx] = {
      ...personnelData[idx],
      ...personnelPatch,
      profile_image: finalAvatarUrl || personnelData[idx].profile_image || currentAvatar,
      avatar: finalAvatarUrl || personnelData[idx].avatar || currentAvatar,
    };
    if (!targetPersonnel) targetPersonnel = personnelData[idx];
    else {
      targetPersonnel.profile_image = personnelData[idx].profile_image;
      targetPersonnel.avatar = personnelData[idx].avatar;
    }
  } else {
    const newLocal: Personnel = {
      id: targetId || 'p-1',
      name: (isAdmin ? name : undefined) || userName || 'کاربر سیستم',
      email: userEmail || '',
      phone: (isAdmin ? phone : undefined) || '',
      role: 'marketer',
      status: 'active',
      active: true,
      ...personnelPatch,
      profile_image: finalAvatarUrl || currentAvatar,
      avatar: finalAvatarUrl || currentAvatar,
    };
    personnelData.push(newLocal);
    if (!targetPersonnel) targetPersonnel = newLocal;
  }

  res.json({ success: true, personnel: targetPersonnel, message: 'مشخصات پروفایل با موفقیت در پایگاه داده مرکزی ذخیره شد.' });
});

interface LocalAvatarCacheItem {
  buffer: Buffer;
  contentType: string;
}
export const localAvatarCacheMap = new Map<string, LocalAvatarCacheItem>();
const inFlightAssetFetches = new Map<string, Promise<LocalAvatarCacheItem | null>>();
const AVATAR_UPLOADS_DIR = path.resolve(process.cwd(), 'public/uploads/avatars');

function isImmutableAssetKey(key: string): boolean {
  return (
    /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(key) ||
    /^avatar-[a-zA-Z0-9_-]+$/.test(key)
  );
}

function getSafeDiskCachePaths(cacheKey: string): { binPath: string; metaPath: string } | null {
  const hash = crypto.createHash('sha256').update(cacheKey).digest('hex').slice(0, 32);
  const binPath = path.resolve(AVATAR_UPLOADS_DIR, `cache-${hash}.bin`);
  const metaPath = path.resolve(AVATAR_UPLOADS_DIR, `cache-${hash}.json`);
  const baseWithSep = AVATAR_UPLOADS_DIR + path.sep;
  if (!binPath.startsWith(baseWithSep) || !metaPath.startsWith(baseWithSep)) {
    return null;
  }
  return { binPath, metaPath };
}

function readAvatarFromDisk(cacheKey: string): LocalAvatarCacheItem | null {
  try {
    // 1. Check direct uploaded avatar file (e.g. avatar-<uuid>.webp)
    if (/^avatar-[a-zA-Z0-9_-]+$/.test(cacheKey)) {
      const uploadedPath = path.resolve(AVATAR_UPLOADS_DIR, `${cacheKey}.webp`);
      if (uploadedPath.startsWith(AVATAR_UPLOADS_DIR + path.sep) && fs.existsSync(uploadedPath)) {
        return { buffer: fs.readFileSync(uploadedPath), contentType: 'image/webp' };
      }
    }
    // 2. Check hashed proxy cache file
    const paths = getSafeDiskCachePaths(cacheKey);
    if (paths && fs.existsSync(paths.binPath)) {
      let contentType = 'image/jpeg';
      if (fs.existsSync(paths.metaPath)) {
        try {
          const meta = JSON.parse(fs.readFileSync(paths.metaPath, 'utf8'));
          if (meta?.contentType && typeof meta.contentType === 'string') {
            contentType = meta.contentType;
          }
        } catch {}
      }
      return { buffer: fs.readFileSync(paths.binPath), contentType };
    }
  } catch {}
  return null;
}

function writeAvatarToDisk(cacheKey: string, item: LocalAvatarCacheItem): void {
  try {
    if (!fs.existsSync(AVATAR_UPLOADS_DIR)) {
      fs.mkdirSync(AVATAR_UPLOADS_DIR, { recursive: true });
    }
    const paths = getSafeDiskCachePaths(cacheKey);
    if (!paths) return;
    fs.writeFileSync(paths.binPath, item.buffer);
    fs.writeFileSync(paths.metaPath, JSON.stringify({ contentType: item.contentType }), 'utf8');
  } catch {}
}

function sendCachedAvatarResponse(req: Request, res: Response, cacheKey: string, item: LocalAvatarCacheItem) {
  const etag = `"av-${crypto.createHash('sha1').update(item.buffer).digest('hex').slice(0, 16)}"`;
  const cacheControl = isImmutableAssetKey(cacheKey)
    ? 'public, max-age=31536000, immutable'
    : 'public, max-age=86400, stale-while-revalidate=604800';
  res.setHeader('ETag', etag);
  res.setHeader('Cache-Control', cacheControl);
  if (req.headers['if-none-match'] === etag) {
    return res.status(304).end();
  }
  res.setHeader('Content-Type', item.contentType || 'image/jpeg');
  return res.send(item.buffer);
}

// GET /api/assets/:id (Fast resized avatars with memory + disk persistence, request deduplication & Directus sync)
export const handleAssetProxy = async (req: Request, res: Response, next?: any) => {
  const { id } = req.params;
  if (!id) {
    return res.status(400).send('Asset ID is required');
  }

  // Pass through web code assets like js/css if misrouted
  if (id && /\.(js|css|map|woff2?|ttf|eot|ico)$/i.test(id)) {
    if (typeof next === 'function') return next();
    return res.status(404).send('Not static asset');
  }

  const cleanId = id.replace(/\.[a-zA-Z0-9]+$/, '').replace(/^["']+|["']+$/g, '').trim();
  if (!cleanId || cleanId.includes('..') || cleanId.includes('/') || cleanId.includes('\\')) {
    return res.status(400).send('Invalid asset ID');
  }

  // 1. Check in-memory cache (instant <1ms)
  const memCached = localAvatarCacheMap.get(cleanId) || localAvatarCacheMap.get(id);
  if (memCached) {
    return sendCachedAvatarResponse(req, res, cleanId, memCached);
  }

  // 2. Check persistent disk cache (survives container/server restarts without hitting Directus)
  const diskCached = readAvatarFromDisk(cleanId) || (id !== cleanId ? readAvatarFromDisk(id) : null);
  if (diskCached) {
    localAvatarCacheMap.set(cleanId, diskCached);
    if (id !== cleanId) localAvatarCacheMap.set(id, diskCached);
    return sendCachedAvatarResponse(req, res, cleanId, diskCached);
  }

  // 3. Deduplicate concurrent cold-start requests for the same avatar
  let fetchPromise = inFlightAssetFetches.get(cleanId);
  if (!fetchPromise) {
    fetchPromise = (async (): Promise<LocalAvatarCacheItem | null> => {
      const activeDirectusUrl = (directusUrl || process.env.DIRECTUS_URL || 'https://api.alphadesk.ir').replace(/\/$/, '');
      const serverAdminToken = directusAdminToken || process.env.DIRECTUS_ADMIN_TOKEN || latestAccessToken || '';

      const headers: Record<string, string> = {
        'User-Agent': 'AlphaDesk-CRM/1.0',
        'Accept': 'image/webp,image/avif,image/*,*/*;q=0.8',
      };
      if (serverAdminToken) {
        headers['Authorization'] = `Bearer ${serverAdminToken}`;
      }

      const fetchDirectusImage = async (targetFileId: string): Promise<LocalAvatarCacheItem | null> => {
        if (!activeDirectusUrl || !targetFileId) return null;

        // Check caches for the resolved file ID too
        const resolvedMem = localAvatarCacheMap.get(targetFileId);
        if (resolvedMem) return resolvedMem;
        const resolvedDisk = readAvatarFromDisk(targetFileId);
        if (resolvedDisk) {
          localAvatarCacheMap.set(targetFileId, resolvedDisk);
          return resolvedDisk;
        }

        // Request a lightweight 256x256 cropped thumbnail first (~10-25KB instead of multi-MB originals)
        const encodedId = encodeURIComponent(targetFileId);
        const candidateUrls = [
          `${activeDirectusUrl}/assets/${encodedId}?width=256&height=256&fit=cover&quality=82`,
          `${activeDirectusUrl}/assets/${encodedId}`,
          `${activeDirectusUrl}/files/${encodedId}/download`,
        ];

        for (const url of candidateUrls) {
          try {
            const controller = new AbortController();
            const timeoutId = setTimeout(() => controller.abort(), 5000);
            const assetRes = await fetch(url, { headers, signal: controller.signal }).catch(() => null);
            clearTimeout(timeoutId);

            if (assetRes && assetRes.ok) {
              const contentType = assetRes.headers.get('content-type') || 'image/jpeg';
              if (!contentType.startsWith('image/') && !contentType.includes('octet-stream')) {
                continue;
              }
              const buffer = Buffer.from(await assetRes.arrayBuffer());
              if (buffer.length > 0) {
                const item: LocalAvatarCacheItem = { buffer, contentType };
                localAvatarCacheMap.set(cleanId, item);
                localAvatarCacheMap.set(id, item);
                localAvatarCacheMap.set(targetFileId, item);
                writeAvatarToDisk(cleanId, item);
                if (targetFileId !== cleanId) {
                  writeAvatarToDisk(targetFileId, item);
                }
                return item;
              }
            }
          } catch (err: any) {
            console.warn(`[Asset Proxy] Error fetching Directus asset ${targetFileId}:`, err?.message);
          }
        }
        return null;
      };

      // If cleanId clearly looks like a personnel ID or email, resolve fileId from local personnelData first to avoid wasted 404 roundtrips
      const looksLikePersonnelOrEmail = cleanId.startsWith('p-') || cleanId.includes('@');
      if (!looksLikePersonnelOrEmail) {
        const directItem = await fetchDirectusImage(cleanId);
        if (directItem) return directItem;
      }

      // Resolve via local personnelData or Directus users
      try {
        let directusFileId: string | null = null;
        const pMatch = personnelData.find(
          (p) => String(p.id) === cleanId || String(p.user_id) === cleanId || p.email?.toLowerCase() === cleanId.toLowerCase()
        );
        if (pMatch?.profile_image) {
          const fileIdFromProfile = extractFileId(pMatch.profile_image);
          if (fileIdFromProfile && fileIdFromProfile !== cleanId) {
            directusFileId = fileIdFromProfile;
          }
        }
        if (!directusFileId && pMatch?.avatar) {
          const fileIdFromAvatar = extractFileId(pMatch.avatar);
          if (fileIdFromAvatar && fileIdFromAvatar !== cleanId) {
            directusFileId = fileIdFromAvatar;
          }
        }

        if (!directusFileId) {
          const targetUserId = pMatch?.user_id || (!looksLikePersonnelOrEmail ? cleanId : null);
          const targetEmail = pMatch?.email || (cleanId.includes('@') ? cleanId : null);

          if (targetUserId) {
            const uRes = await directusFetch(`/users/${encodeURIComponent(targetUserId)}?fields=id,avatar.*`).catch(() => null);
            if (uRes?.data?.avatar) {
              const av = uRes.data.avatar;
              directusFileId = typeof av === 'object' && av !== null ? (av.id || av.filename_disk || av.fileId) : String(av);
            }
          } else if (targetEmail) {
            const uRes = await directusFetch(`/users?filter[email][_ieq]=${encodeURIComponent(targetEmail)}&fields=id,avatar.*&limit=1`).catch(() => null);
            if (uRes?.data?.[0]?.avatar) {
              const av = uRes.data[0].avatar;
              directusFileId = typeof av === 'object' && av !== null ? (av.id || av.filename_disk || av.fileId) : String(av);
            }
          }
        }

        if (directusFileId && directusFileId !== cleanId) {
          const resolvedItem = await fetchDirectusImage(directusFileId);
          if (resolvedItem) return resolvedItem;
        }
      } catch {}

      return null;
    })();

    inFlightAssetFetches.set(cleanId, fetchPromise);
    fetchPromise.finally(() => {
      inFlightAssetFetches.delete(cleanId);
    });
  }

  const fetched = await fetchPromise;
  if (fetched) {
    return sendCachedAvatarResponse(req, res, cleanId, fetched);
  }

  // 4. Fallback if user has no avatar uploaded in directus_users (XML-escaped initial)
  const pMatch = personnelData.find(
    (p) => String(p.id) === cleanId || String(p.user_id) === cleanId || p.email?.toLowerCase() === cleanId.toLowerCase()
  );
  const nameToUse = pMatch?.name || cleanId || 'کاربر';
  const rawInitial = nameToUse.trim().charAt(0).toUpperCase() || 'U';
  const safeInitial = rawInitial.replace(/[<>&"']/g, '') || 'U';
  const svgContent = `<svg xmlns="http://www.w3.org/2000/svg" width="128" height="128" viewBox="0 0 128 128"><rect width="128" height="128" rx="32" fill="#1DB954"/><text x="50%" y="54%" dominant-baseline="middle" text-anchor="middle" fill="#000000" font-family="sans-serif" font-size="56" font-weight="900">${safeInitial}</text></svg>`;
  const buffer = Buffer.from(svgContent, 'utf-8');
  res.setHeader('Content-Type', 'image/svg+xml');
  res.setHeader('Cache-Control', 'public, max-age=3600');
  return res.send(buffer);
};

router.get('/api/assets/:id', handleAssetProxy);
router.get('/assets/:id', handleAssetProxy);

// POST /api/upload-avatar
router.post('/api/upload-avatar', async (req: Request, res: Response) => {
  const { dataUrl, fileName, mimeType, targetPersonnelId } = req.body || {};
  const reqUser = getRequestUser(req);
  if (!reqUser.isAuthenticated) {
    return res.status(401).json({
      error: 'UNAUTHORIZED',
      message: 'لطفاً ابتدا وارد حساب کاربری خود شوید.',
    });
  }

  if (!dataUrl || typeof dataUrl !== 'string') {
    return res.status(400).json({ error: 'فایلی ارسال نشده است.' });
  }

  const ALLOWED_IMAGE_MIME: Record<string, string> = {
    'image/jpeg': '.jpg',
    'image/jpg': '.jpg',
    'image/png': '.png',
    'image/webp': '.webp',
    'image/gif': '.gif',
  };

  const matches = dataUrl.match(/^data:([A-Za-z0-9\-+\/]+);base64,([A-Za-z0-9+/=\s]+)$/);
  if (!matches || matches.length !== 3) {
    return res.status(400).json({
      error: 'INVALID_IMAGE',
      message: 'فرمت تصویر ارسالی معتبر نیست.',
    });
  }

  const detectedMime = String(matches[1] || mimeType || '').toLowerCase().trim();
  const safeExt = ALLOWED_IMAGE_MIME[detectedMime];
  if (!safeExt) {
    return res.status(400).json({
      error: 'UNSUPPORTED_IMAGE_TYPE',
      message: 'فقط فرمت‌های تصویری JPG، PNG، WEBP و GIF مجاز هستند.',
    });
  }

  const fileBuffer = Buffer.from(matches[2].replace(/\s/g, ''), 'base64');
  const MAX_AVATAR_BYTES = 5 * 1024 * 1024;
  if (!fileBuffer.length || fileBuffer.length > MAX_AVATAR_BYTES) {
    return res.status(400).json({
      error: 'FILE_TOO_LARGE',
      message: 'حجم تصویر انتخاب‌شده نباید بیشتر از ۵ مگابایت باشد.',
    });
  }

  // Determine target personnel: self OR colleague (strictly admin/super-admin within allowed tenant)
  const requestedTargetId = targetPersonnelId ? String(targetPersonnelId).trim() : '';
  const callerPersonnelId = reqUser.personnelId ? String(reqUser.personnelId).trim() : '';
  const isEditingOther = Boolean(requestedTargetId && requestedTargetId !== callerPersonnelId);

  let targetPersonnel: Personnel | null = null;
  if (isEditingOther) {
    if (!reqUser.isAdmin && !reqUser.isSuperAdmin) {
      return res.status(403).json({
        error: 'FORBIDDEN',
        message: 'تنها مدیر سازمان مجاز به تغییر تصویر پروفایل سایر همکاران می‌باشد.',
      });
    }
    targetPersonnel =
      personnelData.find((p) => String(p.id) === requestedTargetId) || null;

    if (!targetPersonnel && directusUrl && (directusAdminToken || latestAccessToken)) {
      const remoteP = await directusFetch(
        `/items/personnel/${encodeURIComponent(requestedTargetId)}?fields=id,name,email,user_id,tenant_id,role,is_super_admin`
      ).catch(() => null);
      if (remoteP?.data?.id) {
        targetPersonnel = remoteP.data;
      }
    }

    if (!targetPersonnel) {
      return res.status(404).json({
        error: 'NOT_FOUND',
        message: 'همکار مورد نظر یافت نشد.',
      });
    }

    if (!reqUser.isSuperAdmin) {
      if (isSuperAdminPersonnel(targetPersonnel)) {
        return res.status(403).json({
          error: 'FORBIDDEN',
          message: 'شما مجاز به تغییر تصویر پروفایل سوپر ادمین نیستید.',
        });
      }
      const targetTenantVal =
        typeof (targetPersonnel as any).tenant_id === 'object' && (targetPersonnel as any).tenant_id !== null
          ? String((targetPersonnel as any).tenant_id.id ?? '')
          : String(targetPersonnel.tenant_id ?? '');
      const allowedInTenant = reqUser.allowedTenantIds.some((aid) =>
        matchesTenant(targetTenantVal, aid)
      );
      if (!allowedInTenant) {
        return res.status(403).json({
          error: 'FORBIDDEN_TENANT',
          message: 'شما فقط مجاز به ویرایش تصویر پرسنل سازمان خود هستید.',
        });
      }
    }
  } else {
    targetPersonnel =
      personnelData.find(
        (p) =>
          (callerPersonnelId && String(p.id) === callerPersonnelId) ||
          (reqUser.userId && String(p.user_id) === String(reqUser.userId)) ||
          (reqUser.userEmail && p.email?.toLowerCase() === reqUser.userEmail.toLowerCase())
      ) || null;
  }

  const effectivePersonnelId = isEditingOther
    ? requestedTargetId
    : targetPersonnel?.id || callerPersonnelId || '';
  const effectiveUserId = isEditingOther
    ? targetPersonnel?.user_id || ''
    : targetPersonnel?.user_id || reqUser.userId || '';
  const effectiveEmail = isEditingOther
    ? targetPersonnel?.email || ''
    : targetPersonnel?.email || reqUser.userEmail || '';
  const effectiveName = isEditingOther
    ? targetPersonnel?.name || 'Colleague'
    : targetPersonnel?.name || reqUser.userName || 'User';

  let finalAvatarUrl = '';
  let resolvedFileId = '';

  try {
    const fileType = detectedMime === 'image/jpg' ? 'image/jpeg' : detectedMime;
    const fileId = 'avatar-' + crypto.randomUUID();
    resolvedFileId = fileId;
    const uploadsDir = path.resolve(process.cwd(), 'public/uploads/avatars');
    if (!fs.existsSync(uploadsDir)) fs.mkdirSync(uploadsDir, { recursive: true });
    const targetFilePath = path.resolve(uploadsDir, `${fileId}.webp`);
    if (!targetFilePath.startsWith(uploadsDir + path.sep)) {
      return res.status(400).json({ error: 'مسیر فایل نامعتبر است.' });
    }
    fs.writeFileSync(targetFilePath, fileBuffer);

    localAvatarCacheMap.set(fileId, { buffer: fileBuffer, contentType: fileType });
    finalAvatarUrl = `/api/assets/${fileId}`;

    const activeToken = directusAdminToken || latestAccessToken;
    if (directusUrl && activeToken) {
      try {
        const cleanBaseUrl = directusUrl.replace(/\/$/, '');
        const formData = new FormData();
        const blob = new Blob([fileBuffer], { type: fileType });
        const rawBaseName = String(fileName || `avatar${safeExt}`).replace(/[^a-zA-Z0-9.\-_]/g, '_');
        const safeFileName = rawBaseName.slice(0, 80) || `avatar${safeExt}`;
        formData.append('file', blob, safeFileName);
        formData.append('title', 'Avatar ' + (effectiveName || effectiveUserId || 'User'));

        const uploadRes = await fetch(`${cleanBaseUrl}/files`, {
          method: 'POST',
          headers: { Authorization: `Bearer ${activeToken}` },
          body: formData,
        }).catch(() => null);

        if (uploadRes && uploadRes.ok) {
          const uploadJson: any = await uploadRes.json().catch(() => null);
          const directusFileId = uploadJson?.data?.id;
          if (directusFileId) {
            resolvedFileId = directusFileId;
            localAvatarCacheMap.set(directusFileId, { buffer: fileBuffer, contentType: fileType });

            let actualDirectusUserId: string | null = null;
            if (effectiveUserId && !String(effectiveUserId).startsWith('p-')) {
              const uCheck = await directusFetch(`/users/${encodeURIComponent(String(effectiveUserId))}?fields=id`).catch(() => null);
              if (uCheck?.data?.id) actualDirectusUserId = uCheck.data.id;
            }
            if (!actualDirectusUserId && effectiveEmail) {
              const byEmail = await directusFetch(
                `/users?filter[email][_ieq]=${encodeURIComponent(effectiveEmail.toLowerCase().trim())}&fields=id&limit=1`
              ).catch(() => null);
              if (byEmail?.data?.[0]?.id) actualDirectusUserId = byEmail.data[0].id;
            }

            if (actualDirectusUserId) {
              await directusFetch(`/users/${encodeURIComponent(actualDirectusUserId)}`, {
                method: 'PATCH',
                body: JSON.stringify({ avatar: directusFileId }),
              }).catch((e: any) => console.warn('Could not patch directus_users avatar:', e?.message));
            }

            // Patch items/personnel profile_image field
            let foundPId: string | null = effectivePersonnelId || null;
            if (!foundPId && effectiveUserId) {
              const byUser = await directusFetch(
                `/items/personnel?filter[user_id][_eq]=${encodeURIComponent(String(effectiveUserId))}`
              ).catch(() => null);
              if (byUser?.data?.[0]?.id) foundPId = byUser.data[0].id;
            }
            if (!foundPId && effectiveEmail) {
              const byEmail = await directusFetch(
                `/items/personnel?filter[email][_ieq]=${encodeURIComponent(effectiveEmail.toLowerCase().trim())}`
              ).catch(() => null);
              if (byEmail?.data?.[0]?.id) foundPId = byEmail.data[0].id;
            }
            if (foundPId) {
              await directusFetch(`/items/personnel/${encodeURIComponent(String(foundPId))}`, {
                method: 'PATCH',
                body: JSON.stringify({ profile_image: directusFileId }),
              }).catch(async () => {
                await directusFetch(`/items/personnel/${encodeURIComponent(String(foundPId))}`, {
                  method: 'PATCH',
                  body: JSON.stringify({ avatar: directusFileId }),
                }).catch((e: any) => console.warn('Could not patch items/personnel avatar:', e?.message));
              });
            }

            finalAvatarUrl = `/api/assets/${directusFileId}`;
          }
        }
      } catch (uploadErr: any) {
        console.warn('Directus avatar sync warning:', uploadErr?.message);
      }
    }
  } catch (e: any) {
    console.error('Error caching avatar:', e.message);
    return res.status(500).json({ error: 'خطا در ذخیره‌سازی تصویر پروفایل.' });
  }

  const idx = personnelData.findIndex(
    (p) =>
      (effectivePersonnelId && String(p.id) === String(effectivePersonnelId)) ||
      (!isEditingOther && effectiveUserId && String(p.user_id) === String(effectiveUserId)) ||
      (!isEditingOther && effectiveEmail && p.email?.toLowerCase() === effectiveEmail.toLowerCase())
  );
  if (idx >= 0) {
    personnelData[idx].profile_image = finalAvatarUrl;
    personnelData[idx].avatar = finalAvatarUrl;
  }

  res.json({ success: true, avatarUrl: finalAvatarUrl, fileId: resolvedFileId });
});

// POST /api/auth/change-password
router.post('/api/auth/change-password', async (req: Request, res: Response) => {
  const { current_password, new_password } = req.body;
  const { userId } = getRequestUser(req);

  if (!new_password || new_password.length < 6) {
    return res.status(400).json({ error: 'رمز عبور جدید باید حداقل ۶ کاراکتر باشد.' });
  }

  if (directusUrl && directusAdminToken && userId) {
    try {
      await directusFetch(`/users/${userId}`, {
        method: 'PATCH',
        body: JSON.stringify({ password: new_password })
      });
      return res.json({ success: true, message: 'رمز عبور با موفقیت تغییر یافت.' });
    } catch (err: any) {
      return res.status(500).json({ error: `خطا در تغییر رمز عبور: ${err.message}` });
    }
  }

  res.json({ success: true, message: 'رمز عبور با موفقیت تغییر یافت.' });
});

// POST /api/check-expirations
router.post('/api/check-expirations', (req: Request, res: Response) => {
  res.json({ success: true });
});

// POST /api/migration/reset-cache
const handleResetMigrationCache = (req: Request, res: Response) => {
  setCustomersData([]);
  setReportsData([]);
  setContactsData([]);
  setPersonnelData([...initialPersonnel]);
  migrationPersonnelCache = null;
  migrationCustomersCache = null;
  migrationCacheLastFetch = 0;
  globalCallIdToUUIDMap.clear();
  uidToPersonnelMap.clear();
  invalidateCustomersCache();
  invalidateReportsCache();
  return res.json({ success: true, message: 'حافظه موقت کش درون‌ریزی با موفقیت پاکسازی شد.' });
};

router.post('/api/migration/reset-cache', handleResetMigrationCache);
router.post('/migration/reset-cache', handleResetMigrationCache);

// Helper to convert Jalali to Gregorian date
function jalaliToGregorian(jy: number, jm: number, jd: number): Date {
  let gy = jy <= 979 ? 621 : 1600;
  jy -= jy <= 979 ? 0 : 979;
  let days =
    365 * jy +
    Math.floor(jy / 33) * 8 +
    Math.floor(((jy % 33) + 3) / 4) +
    78 +
    jd +
    (jm < 7 ? (jm - 1) * 31 : (jm - 7) * 30 + 186);
  gy += 400 * Math.floor(days / 146097);
  days %= 146097;
  if (days > 36524) {
    gy += 100 * Math.floor(--days / 36524);
    days %= 36524;
    if (days >= 365) days++;
  }
  gy += 4 * Math.floor(days / 1461);
  days %= 1461;
  if (days > 365) {
    gy += Math.floor((days - 1) / 365);
    days = (days - 1) % 365;
  }
  const gd = days + 1;
  const sal_a = [
    0,
    31,
    (gy % 4 === 0 && gy % 100 !== 0) || gy % 400 === 0 ? 29 : 28,
    31,
    30,
    31,
    30,
    31,
    31,
    30,
    31,
    30,
    31,
  ];
  let gm = 0;
  for (gm = 0; gm < 13; gm++) {
    const v = sal_a[gm];
    if (days < v) break;
    days -= v;
  }
  return new Date(Date.UTC(gy, gm - 1, gd));
}

function parseLegacyDate(dateVal?: any): string | null {
  if (!dateVal) return null;
  const str = String(dateVal).trim();
  if (!str || str === 'NULL' || str === 'null') return null;

  if (/^\d{4}-\d{2}-\d{2}/.test(str)) {
    const d = new Date(str);
    if (!isNaN(d.getTime())) return d.toISOString();
  }

  if (/^\d{8}$/.test(str)) {
    const jy = parseInt(str.substring(0, 4), 10);
    const jm = parseInt(str.substring(4, 6), 10);
    const jd = parseInt(str.substring(6, 8), 10);
    try {
      return jalaliToGregorian(jy, jm, jd).toISOString();
    } catch {}
  }

  const slashMatch = str.match(/^(\d{4})[\/\-](\d{1,2})[\/\-](\d{1,2})(?:\s+(\d{1,2}):(\d{1,2}))?/);
  if (slashMatch) {
    const jy = parseInt(slashMatch[1], 10);
    const jm = parseInt(slashMatch[2], 10);
    const jd = parseInt(slashMatch[3], 10);
    const hour = slashMatch[4] ? parseInt(slashMatch[4], 10) : 12;
    const min = slashMatch[5] ? parseInt(slashMatch[5], 10) : 0;
    try {
      const gDate = jalaliToGregorian(jy, jm, jd);
      gDate.setUTCHours(hour, min, 0, 0);
      return gDate.toISOString();
    } catch {}
  }

  const dashTimeMatch = str.match(/^(\d{4})(\d{2})(\d{2})-(\d{2})(\d{2})/);
  if (dashTimeMatch) {
    const jy = parseInt(dashTimeMatch[1], 10);
    const jm = parseInt(dashTimeMatch[2], 10);
    const jd = parseInt(dashTimeMatch[3], 10);
    const hour = parseInt(dashTimeMatch[4], 10);
    const min = parseInt(dashTimeMatch[5], 10);
    try {
      const gDate = jalaliToGregorian(jy, jm, jd);
      gDate.setUTCHours(hour, min, 0, 0);
      return gDate.toISOString();
    } catch {}
  }

  try {
    const d = new Date(str);
    if (!isNaN(d.getTime())) return d.toISOString();
  } catch {}

  return null;
}

function normalizeLegacyStatus(rawStatus?: string | null): string {
  if (!rawStatus) return 'تماس برقرار نشده';
  const s = String(rawStatus).trim();
  if (
    s === 'اصلا تماس برقرار نشده' ||
    s === 'تماس نگرفته' ||
    s === 'تماس برقرار نشده' ||
    s === 'بدون تماس' ||
    s === 'اصلاً تماس برقرار نشده'
  ) {
    return 'تماس برقرار نشده';
  }
  if (s === 'پاسخ نمیدهد' || s === 'پاسخ نمی‌دهد' || s === 'پاسخ نداد' || s === 'جواب نمیدهد') {
    return 'پاسخ نمیدهد';
  }
  if (s === 'نمیخواد' || s === 'نمی‌خواهد' || s === 'عدم تمایل' || s === 'نمی خواهد') {
    return 'نمیخواد';
  }
  if (s === 'پیگیری قبل از انقضا' || s === 'پیگیری قبل از انقضاء') {
    return 'پیگیری قبل از انقضا';
  }
  if (s === 'پیگیری بلند مدت' || s === 'پیگیری بلندمدت') {
    return 'پیگیری بلند مدت';
  }
  if (s === 'پیگیری قرارداد') {
    return 'پیگیری قرارداد';
  }
  if (s === 'پیش نویس قرارداد' || s === 'پیش‌نویس قرارداد') {
    return 'پیش نویس قرارداد';
  }
  if (s === 'قرارداد' || s === 'قرارداد / فاکتور' || s === 'قرارداد/فاکتور' || s === 'فاکتور') {
    return 'قرارداد';
  }
  if (s === 'لیست سیاه') {
    return 'لیست سیاه';
  }
  if (s === 'ثبت شماره') {
    return 'ثبت شماره';
  }
  return s;
}

function isValidUUID(str: any): boolean {
  if (typeof str !== 'string') return false;
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(str.trim());
}

function deterministicUUID(input: string): string {
  if (!input) return crypto.randomUUID();
  const cleanInput = String(input).trim();
  if (isValidUUID(cleanInput)) return cleanInput;
  const hash = crypto.createHash('md5').update('alphadesk-crm:' + cleanInput).digest('hex');
  return `${hash.substring(0, 8)}-${hash.substring(8, 12)}-4${hash.substring(13, 16)}-a${hash.substring(17, 20)}-${hash.substring(20, 32)}`;
}

function sanitizeCustomerForDirectus(cust: any, validPersonnelIds?: Set<string>): any {
  const tNum = cust.tenant_id !== undefined && cust.tenant_id !== null ? Number(cust.tenant_id) : 1;
  const tenantNum = !isNaN(tNum) && tNum > 0 ? tNum : 1;
  let assignedMarketerId = cust.assigned_marketer_id || null;
  if (assignedMarketerId && validPersonnelIds && validPersonnelIds.size > 0 && !validPersonnelIds.has(assignedMarketerId)) {
    assignedMarketerId = null;
  }
  return {
    id: cust.id,
    company_name: cust.company_name || 'بدون نام',
    business_type: cust.business_type || '',
    province: cust.province || '',
    city: cust.city || '',
    manager_name: cust.manager_name || '',
    mobile_numbers: Array.isArray(cust.mobile_numbers) ? cust.mobile_numbers : [],
    landline_numbers: Array.isArray(cust.landline_numbers) ? cust.landline_numbers : [],
    assigned_marketer_id: assignedMarketerId,
    assigned_marketer_name: cust.assigned_marketer_name || null,
    assignment_deadline: cust.assignment_deadline || null,
    status: cust.status || 'تماس برقرار نشده',
    is_expired: Boolean(cust.is_expired),
    tenant_id: tenantNum,
    date_created: cust.date_created || new Date().toISOString(),
  };
}

function sanitizeContactForDirectus(c: any): any {
  const tNum = c.tenant_id !== undefined && c.tenant_id !== null ? Number(c.tenant_id) : 1;
  const tenantNum = !isNaN(tNum) && tNum > 0 ? tNum : 1;
  return {
    id: isValidUUID(c.id) ? c.id : deterministicUUID(`${c.customer_id}-${c.channel_type}-${c.value}`),
    customer_id: c.customer_id,
    channel_type: c.channel_type || 'mobile',
    value: String(c.value || '').trim(),
    normalized_value: c.normalized_value ? String(c.normalized_value).trim() : null,
    contact_name: c.contact_name ? String(c.contact_name).trim() : null,
    is_primary: Boolean(c.is_primary),
    tenant_id: tenantNum,
    date_created: c.date_created || new Date().toISOString(),
  };
}

function sanitizeReportForDirectus(rep: any): any {
  const tNum = rep.tenant_id !== undefined && rep.tenant_id !== null ? Number(rep.tenant_id) : 1;
  const tenantNum = !isNaN(tNum) && tNum > 0 ? tNum : 1;
  return {
    id: rep.id,
    customer_id: rep.customer_id,
    report_text: rep.report_text || '',
    negotiator_name: rep.negotiator_name || 'کارشناس',
    negotiation_phone: rep.negotiation_phone || '',
    negotiation_status: rep.negotiation_status || 'پیگیری قبل از انقضا',
    negotiation_score: typeof rep.negotiation_score === 'number' ? rep.negotiation_score : 8,
    next_followup_date: rep.next_followup_date || null,
    tenant_id: tenantNum,
    date_created: rep.date_created || new Date().toISOString(),
  };
}

function sanitizePersonnelForDirectus(p: any): any {
  const tNum = p.tenant_id !== undefined && p.tenant_id !== null ? Number(p.tenant_id) : 1;
  const tenantNum = !isNaN(tNum) && tNum > 0 ? tNum : 1;
  return {
    id: p.id,
    name: p.name || 'کارشناس',
    username: p.username || '',
    email: p.email || '',
    phone: p.phone || '',
    role: p.role || 'marketer',
    status: p.status || 'active',
    tenant_id: tenantNum,
    national_id: p.national_id || null,
  };
}

// POST /api/migration/import
const handleMigrationImport = async (req: Request, res: Response) => {
  const { tenant_id, personnelRows, customerRows, reportRows } = req.body;
  const { tenantId: authTenantId } = getRequestUser(req);
  const targetTenantId = tenant_id || authTenantId || 'default';
  const targetTenantNum = resolveDirectusTenantId(targetTenantId);

  let importedPersonnelCount = 0;
  let importedCustomersCount = 0;
  let importedReportsCount = 0;
  let skippedCount = 0;
  const skippedDetails: Array<{ companyName: string; phone: string; reason: string }> = [];
  const errors: string[] = [];

  // Pre-fetch existing personnel and customers quickly (avoiding heavy 50k pagination)
  if (!migrationPersonnelCache || !migrationCustomersCache || Date.now() - migrationCacheLastFetch > 300000) {
    migrationPersonnelCache = [...personnelData];
    migrationCustomersCache = [...customersData];

    if (directusUrl && directusAdminToken) {
      try {
        const [pRes, cRes] = await Promise.all([
          directusFetchAllPages('/items/personnel?fields=id,username,email,name,phone&limit=1000').catch(() => null),
          directusFetch('/items/customers?fields=id,assigned_marketer_id,assigned_marketer_name&limit=5000').catch(() => null),
        ]);
        const pList = Array.isArray(pRes) ? pRes : (pRes?.data || []);
        const cList = Array.isArray(cRes) ? cRes : (cRes?.data || []);

        for (const p of pList) {
          if (!migrationPersonnelCache.some((ep) => ep.id === p.id || (p.username && ep.username === p.username))) {
            migrationPersonnelCache.push(p);
          }
        }
        for (const c of cList) {
          if (!migrationCustomersCache.some((ec) => ec.id === c.id)) {
            migrationCustomersCache.push(c);
          }
        }
        migrationCacheLastFetch = Date.now();
      } catch (e: any) {
        console.warn('Warning pre-fetching Directus records for migration:', e.message);
      }
    }
  }

  const existingPersonnel: any[] = migrationPersonnelCache;
  const existingCustomers: any[] = migrationCustomersCache;

  // Build O(1) set of existing customer IDs and Directus personnel IDs
  const existingCustomerIdsSet = new Set<string>();
  for (const c of existingCustomers) {
    if (c.id) existingCustomerIdsSet.add(c.id);
  }

  const directusPersonnelIdsSet = new Set<string>();
  for (const p of existingPersonnel) {
    if (p.id) directusPersonnelIdsSet.add(String(p.id).trim());
  }

  // Populate global callIdToUUIDMap from existing customers
  for (const c of existingCustomers) {
    if (c.id) {
      if ((c as any).legacyCallId) globalCallIdToUUIDMap.set((c as any).legacyCallId, c.id);
      if (c.id.startsWith('c-')) globalCallIdToUUIDMap.set(c.id.substring(2), c.id);
      globalCallIdToUUIDMap.set(c.id, c.id);
    }
  }

  // Populate initial uidToPersonnelMap from existingPersonnel
  for (const p of existingPersonnel) {
    if (p.id) {
      const cleanId = String(p.id).trim();
      uidToPersonnelMap.set(cleanId, p);
      const rawNum = cleanId.replace(/^p-/, '');
      uidToPersonnelMap.set(rawNum, p);
      uidToPersonnelMap.set(`p-${rawNum}`, p);
    }
    if (p.username) {
      uidToPersonnelMap.set(String(p.username).trim().toLowerCase(), p);
    }
    if (p.legacyUid) {
      uidToPersonnelMap.set(String(p.legacyUid).trim(), p);
    }
    if (p.name) {
      const normName = normalizePersianString(p.name);
      if (normName) uidToPersonnelMap.set(normName, p);
    }
  }

  const personnelToInsert: any[] = [];

  // 1. Process personnelRows
  if (Array.isArray(personnelRows) && personnelRows.length > 0) {
    for (const r of personnelRows) {
      const rawUid = String(r.uid || r.id || '').trim();
      if (!rawUid) continue;
      const cleanUsername = String(r.username || `user_${rawUid}`).trim();
      const fullName = String(
        r.fname ? `${r.fname} ${r.lname || ''}` : r.name || cleanUsername || `کارشناس ${rawUid}`
      ).trim();
      const cleanEmail = String(r.email || `${cleanUsername}@alphadesk.ir`).trim().toLowerCase();
      const rawPhones = String(r.contacts || r.phone || '').split(/[,\s]+/);
      const normPhone = normalizeContactValue(rawPhones[0] || '');

      const normFullName = normalizePersianString(fullName);
      const existIdx = existingPersonnel.findIndex(
        (p) =>
          (cleanUsername && p.username && p.username.toLowerCase() === cleanUsername.toLowerCase()) ||
          (normFullName && p.name && normalizePersianString(p.name) === normFullName) ||
          p.id === rawUid ||
          p.id === `p-${rawUid}` ||
          (p.id && String(p.id).replace(/^p-/, '') === rawUid.replace(/^p-/, '')) ||
          (p.username && p.username.toLowerCase() === rawUid.toLowerCase()) ||
          (cleanEmail && p.email && p.email.toLowerCase() === cleanEmail.toLowerCase())
      );

      const targetPId = existIdx >= 0 ? existingPersonnel[existIdx].id : (rawUid.startsWith('p-') ? rawUid : `p-${rawUid}`);

      const pObj: any = {
        id: targetPId,
        name: fullName,
        username: cleanUsername,
        email: cleanEmail,
        phone: normPhone,
        role: r.userlevel === '0' || r.userlevel === 0 || r.role === 'admin' ? 'admin' : 'marketer',
        status: r.active === '0' || r.active === 0 || r.status === 'inactive' ? 'inactive' : 'active',
        tenant_id: targetTenantNum || 1,
        national_id: String(r.code || r.shenasname || '').trim() || null,
        legacyUid: rawUid,
      };

      if (existIdx >= 0) {
        existingPersonnel[existIdx] = { ...existingPersonnel[existIdx], ...pObj };
        const localIdx = personnelData.findIndex((p) => p.id === targetPId || p.username === cleanUsername);
        if (localIdx >= 0) personnelData[localIdx] = { ...personnelData[localIdx], ...pObj };
        uidToPersonnelMap.set(rawUid, existingPersonnel[existIdx]);
        uidToPersonnelMap.set(targetPId, existingPersonnel[existIdx]);
        if (cleanUsername) uidToPersonnelMap.set(cleanUsername.toLowerCase(), existingPersonnel[existIdx]);
        if (fullName) uidToPersonnelMap.set(normalizePersianString(fullName), existingPersonnel[existIdx]);
        if (directusUrl && directusAdminToken && !directusPersonnelIdsSet.has(targetPId)) {
          personnelToInsert.push(pObj);
          directusPersonnelIdsSet.add(targetPId);
        } else {
          skippedCount++;
        }
      } else {
        existingPersonnel.push(pObj);
        personnelData.push(pObj);
        personnelToInsert.push(pObj);
        directusPersonnelIdsSet.add(targetPId);
        uidToPersonnelMap.set(rawUid, pObj);
        uidToPersonnelMap.set(targetPId, pObj);
        if (cleanUsername) uidToPersonnelMap.set(cleanUsername.toLowerCase(), pObj);
        if (fullName) uidToPersonnelMap.set(normalizePersianString(fullName), pObj);
        importedPersonnelCount++;
      }
    }

    if (directusUrl && directusAdminToken && personnelToInsert.length > 0) {
      const sanitizedPersonnel = personnelToInsert.map(sanitizePersonnelForDirectus);
      await directusSafeBatchInsert('personnel', sanitizedPersonnel, 25).catch((err) => {
        errors.push(`خطا در ثبت پرسنل در دایرکتوس: ${err.message}`);
      });
      personnelToInsert.length = 0;
    }
  }

  // 2. Process customerRows (Import 100% of customer records 1:1)
  const customersToInsert: any[] = [];
  const contactsToInsert: any[] = [];

  if (Array.isArray(customerRows) && customerRows.length > 0) {
    for (const r of customerRows) {
      const callId = String(r.CallID || r.callid || r.id || '').trim();
      const companyName = String(r.CompanyName || r.marketName || r.company_name || 'بدون نام').trim();
      const managerName = String(r.managerName || r.manager_name || '').trim();
      const businessType = String(r.job || r.business_type || '').trim();
      const province = String(r.province || '').trim();
      const city = String(r.city || '').trim();

      // Phones
      const rawMobiles = String(r.mobiles || r.mobile_numbers || r.managerPhone || r.phone || '').split(
        /[,;\n]+/
      );
      const mobileNumbers: string[] = [];
      for (const m of rawMobiles) {
        const norm = normalizeContactValue(m);
        if (norm && norm.length >= 8 && !mobileNumbers.includes(norm)) {
          mobileNumbers.push(norm);
        }
      }

      const rawLandlines = String(r.phonelines || r.landline_numbers || '').split(/[,;\n]+/);
      const landlineNumbers: string[] = [];
      for (const l of rawLandlines) {
        const norm = normalizeContactValue(l);
        if (norm && norm.length >= 4 && !landlineNumbers.includes(norm)) {
          landlineNumbers.push(norm);
        }
      }

      // Status: mapped and normalized
      const rawStatus = r.lastStat || r.status || r.ClosedContact || '';
      const status = normalizeLegacyStatus(rawStatus);

      // Marketer:
      // The marketer column in contacts TSV is strictly r.uid!
      const rawMarketerUid = String(r.uid || r.assigned_marketer_id || '').trim();
      let assignedMarketerId: string | null = null;
      let assignedMarketerName: string | null = null;

      if (rawMarketerUid && rawMarketerUid !== '0' && rawMarketerUid !== 'NULL' && rawMarketerUid !== 'null') {
        let matchedP = uidToPersonnelMap.get(rawMarketerUid) ||
                        uidToPersonnelMap.get(rawMarketerUid.replace(/^p-/, '')) ||
                        uidToPersonnelMap.get(`p-${rawMarketerUid}`) ||
                        uidToPersonnelMap.get(rawMarketerUid.toLowerCase());

        if (!matchedP) {
          matchedP = existingPersonnel.find(
            (p) =>
              p.legacyUid === rawMarketerUid ||
              p.id === rawMarketerUid ||
              p.id === `p-${rawMarketerUid}` ||
              (p.id && String(p.id).replace(/^p-/, '') === rawMarketerUid.replace(/^p-/, '')) ||
              (p.username && p.username.toLowerCase() === rawMarketerUid.toLowerCase()) ||
              (p.name && (p.name === rawMarketerUid || p.name.includes(rawMarketerUid) || rawMarketerUid.includes(p.name)))
          );
        }
        if (!matchedP && rawMarketerUid === '1') {
          matchedP = existingPersonnel.find((p) => p.role === 'admin' || p.username === 'admin');
        }

        if (matchedP) {
          assignedMarketerId = matchedP.id;
          assignedMarketerName = matchedP.name;
        } else {
          assignedMarketerId = rawMarketerUid.startsWith('p-') ? rawMarketerUid : `p-${rawMarketerUid}`;
          assignedMarketerName = `کارشناس ${rawMarketerUid}`;

          const newPlaceholderP: any = {
            id: assignedMarketerId,
            name: assignedMarketerName,
            username: `user_${rawMarketerUid}`,
            email: `user_${rawMarketerUid}@alphadesk.ir`,
            phone: '',
            role: 'marketer',
            status: 'active',
            tenant_id: targetTenantNum || 1,
            legacyUid: rawMarketerUid,
          };
          existingPersonnel.push(newPlaceholderP);
          personnelData.push(newPlaceholderP);
          personnelToInsert.push(newPlaceholderP);
          uidToPersonnelMap.set(rawMarketerUid, newPlaceholderP);
          uidToPersonnelMap.set(assignedMarketerId, newPlaceholderP);
        }
      }

      const deadlineIso = parseLegacyDate(r.expire || r.assignment_deadline);
      const isExpired = Boolean(
        status !== 'قرارداد' &&
          status !== 'لیست سیاه' &&
          deadlineIso &&
          new Date().getTime() > new Date(deadlineIso).getTime()
      );

      let custId: string;
      if (isValidUUID(r.id)) {
        custId = String(r.id).trim();
      } else if (callId) {
        custId = deterministicUUID(callId);
      } else {
        custId = crypto.randomUUID();
      }

      if (callId) {
        globalCallIdToUUIDMap.set(callId, custId);
      }
      globalCallIdToUUIDMap.set(custId, custId);

      // Check O(1) set to prevent duplicate inserts of identical customer IDs in same batch
      if (existingCustomerIdsSet.has(custId)) {
        skippedCount++;
      } else {
        existingCustomerIdsSet.add(custId);

        const custObj: any = {
          id: custId,
          company_name: companyName,
          business_type: businessType,
          province,
          city,
          manager_name: managerName,
          mobile_numbers: mobileNumbers,
          landline_numbers: landlineNumbers,
          assigned_marketer_id: assignedMarketerId,
          assigned_marketer_name: assignedMarketerName,
          assignment_deadline: deadlineIso,
          status,
          is_expired: isExpired,
          tenant_id: targetTenantNum || 1,
          legacyCallId: callId || null,
          date_created: parseLegacyDate(r.created || r.InsertRecDate) || new Date().toISOString(),
        };

        existingCustomers.push(custObj);
        customersData.push(custObj);
        customersToInsert.push(custObj);
        importedCustomersCount++;

        for (const m of mobileNumbers) {
          const cObj = {
            id: crypto.randomUUID(),
            customer_id: custId,
            channel_type: 'mobile',
            value: m,
            normalized_value: m,
            contact_name: managerName || companyName,
            is_primary: true,
            tenant_id: targetTenantNum || 1,
            date_created: custObj.date_created,
          };
          contactsToInsert.push(cObj);
          contactsData.push(cObj as any);
        }
        for (const l of landlineNumbers) {
          const cObj = {
            id: crypto.randomUUID(),
            customer_id: custId,
            channel_type: 'landline',
            value: l,
            normalized_value: l,
            contact_name: managerName || companyName,
            is_primary: false,
            tenant_id: targetTenantNum || 1,
            date_created: custObj.date_created,
          };
          contactsToInsert.push(cObj);
          contactsData.push(cObj as any);
        }
        const insta = String(r.instaID || r.instagram_ids || '').trim();
        if (insta && insta !== 'NULL' && insta !== 'null') {
          const cObj = {
            id: crypto.randomUUID(),
            customer_id: custId,
            channel_type: 'instagram',
            value: insta,
            normalized_value: insta.replace(/^@/, ''),
            contact_name: managerName || companyName,
            is_primary: false,
            tenant_id: targetTenantNum || 1,
            date_created: custObj.date_created,
          };
          contactsToInsert.push(cObj);
          contactsData.push(cObj as any);
        }
        const teleg = String(r.telegID || r.telegram_ids || r.tlgMobile || r.telegram_phone || '').trim();
        if (teleg && teleg !== 'NULL' && teleg !== 'null') {
          const cObj = {
            id: crypto.randomUUID(),
            customer_id: custId,
            channel_type: 'telegram',
            value: teleg,
            normalized_value: teleg.replace(/^@/, ''),
            contact_name: managerName || companyName,
            is_primary: false,
            tenant_id: targetTenantNum || 1,
            date_created: custObj.date_created,
          };
          contactsToInsert.push(cObj);
          contactsData.push(cObj as any);
        }
        const emails = String(r.emails || r.email || '').trim();
        if (emails && emails !== 'NULL' && emails !== 'null') {
          for (const em of emails.split(/[,;\s]+/)) {
            if (em && em.includes('@')) {
              const cObj = {
                id: crypto.randomUUID(),
                customer_id: custId,
                channel_type: 'email',
                value: em.toLowerCase(),
                normalized_value: em.toLowerCase(),
                contact_name: managerName || companyName,
                is_primary: false,
                tenant_id: targetTenantNum || 1,
                date_created: custObj.date_created,
              };
              contactsToInsert.push(cObj);
              contactsData.push(cObj as any);
            }
          }
        }
        const web = String(r.website || r.websites || r.marketingWebsite || '').trim();
        if (web && web !== 'NULL' && web !== 'null') {
          const cObj = {
            id: crypto.randomUUID(),
            customer_id: custId,
            channel_type: 'website',
            value: web,
            normalized_value: web.replace(/^https?:\/\//i, ''),
            contact_name: managerName || companyName,
            is_primary: false,
            tenant_id: targetTenantNum || 1,
            date_created: custObj.date_created,
          };
          contactsToInsert.push(cObj);
          contactsData.push(cObj as any);
        }
      }
    }
  }

  // 3. Process reportRows
  if (Array.isArray(reportRows) && reportRows.length > 0) {
    const reportsToInsert: any[] = [];

    for (const r of reportRows) {
      const callId = String(r.CallID || r.callid || '').trim();
      const repText = String(r.report || r.report_text || 'ثبت پیگیری').trim();
      
      const uidRef = String(r.uid || r.user_id || '').trim();
      const rawNegotiator = String(r.negotiator || r.negotiator_name || '').trim();

      const callNum = normalizeContactValue(r.callNum || r.negotiation_phone || '');
      const status = normalizeLegacyStatus(r.status || r.negotiation_status);
      const rawRating = parseFloat(String(r.rating ?? '').trim());
      const score = !isNaN(rawRating) ? Math.round(rawRating) : 8;
      const nextFollow = parseLegacyDate(r.nextFollow || r.next_followup_date);
      const dateCreated =
        parseLegacyDate(r.insertDate || r.dateTime || r.date_created) || new Date().toISOString();

      let matchedCustomerId: string | null = null;
      if (callId) {
        const deterministicId = deterministicUUID(callId);
        if (existingCustomerIdsSet.has(deterministicId) || existingCustomers.some((c) => c.id === deterministicId)) {
          matchedCustomerId = deterministicId;
        } else if (globalCallIdToUUIDMap.has(callId)) {
          matchedCustomerId = globalCallIdToUUIDMap.get(callId)!;
        } else {
          const byCallId = existingCustomers.find((c) => c.id === callId || (c as any).legacyCallId === callId || c.id === deterministicId);
          if (byCallId) matchedCustomerId = byCallId.id;
        }
      }
      if (!matchedCustomerId && callNum && globalCallIdToUUIDMap.has(callNum)) {
        matchedCustomerId = globalCallIdToUUIDMap.get(callNum)!;
      }
      if (!matchedCustomerId && callNum) {
        const byPhone = existingCustomers.find(
          (c) => c.mobile_numbers?.includes(callNum) || c.landline_numbers?.includes(callNum)
        );
        if (byPhone) matchedCustomerId = byPhone.id;
      }

      if (!matchedCustomerId) {
        matchedCustomerId = callId ? deterministicUUID(callId) : crypto.randomUUID();
        if (callId) globalCallIdToUUIDMap.set(callId, matchedCustomerId);

        // Create orphan customer to satisfy Foreign Key constraint in Directus
        const orphanCust: any = {
          id: matchedCustomerId,
          company_name: callNum ? `مشتری پیگیری ${callNum}` : `مشتری کد ${callId || 'جدید'}`,
          mobile_numbers: callNum ? [callNum] : [],
          status: status || 'پیگیری قبل از انقضا',
          is_expired: false,
          tenant_id: targetTenantNum || 1,
          date_created: dateCreated,
        };
        existingCustomers.push(orphanCust);
        customersData.push(orphanCust);
        customersToInsert.push(orphanCust);
        existingCustomerIdsSet.add(matchedCustomerId);
        importedCustomersCount++;
      }

      const targetCust = existingCustomers.find((c) => c.id === matchedCustomerId);

      // Determine negotiator & creator for the report
      let matchedP = uidRef ? uidToPersonnelMap.get(uidRef) : null;
      if (!matchedP && rawNegotiator) {
        matchedP = uidToPersonnelMap.get(rawNegotiator) || uidToPersonnelMap.get(normalizePersianString(rawNegotiator));
      }
      if (!matchedP && targetCust && targetCust.assigned_marketer_id) {
        matchedP = uidToPersonnelMap.get(targetCust.assigned_marketer_id) ||
                   existingPersonnel.find((p) => p.id === targetCust.assigned_marketer_id);
      }

      const createdBy = matchedP ? matchedP.id : (targetCust?.assigned_marketer_id || null);
      const negotiatorName = matchedP ? matchedP.name : (targetCust?.assigned_marketer_name || rawNegotiator || 'کارشناس');

      const repId = isValidUUID(r.ID || r.id)
        ? String(r.ID || r.id).trim()
        : deterministicUUID(`${callId || ''}-${r.ID || r.id || ''}-${dateCreated}`);

      const repObj: any = {
        id: repId,
        customer_id: matchedCustomerId,
        report_text: repText,
        negotiator_name: negotiatorName,
        created_by: createdBy,
        negotiation_phone: callNum,
        negotiation_status: status,
        negotiation_score: score,
        next_followup_date: nextFollow,
        tenant_id: targetTenantNum || 1,
        date_created: dateCreated,
      };

      reportsData.push(repObj);
      reportsToInsert.push(repObj);
      importedReportsCount++;
    }

    if (directusUrl && directusAdminToken) {
      if (personnelToInsert.length > 0) {
        const sanitizedPersonnel = personnelToInsert.map(sanitizePersonnelForDirectus);
        await directusSafeBatchInsert('personnel', sanitizedPersonnel, 25).catch((err) => {
          errors.push(`خطا در ثبت پرسنل در دایرکتوس: ${err.message}`);
        });
        personnelToInsert.length = 0;
      }
      if (customersToInsert.length > 0) {
        const sanitizedCusts = customersToInsert.map((c) => sanitizeCustomerForDirectus(c, directusPersonnelIdsSet));
        await directusSafeBatchInsert('customers', sanitizedCusts, 50).catch((err) => {
          errors.push(`خطا در ثبت مشتریان در دایرکتوس: ${err.message}`);
        });
        customersToInsert.length = 0;
      }
      if (contactsToInsert.length > 0) {
        const sanitizedContacts = contactsToInsert.map(sanitizeContactForDirectus);
        await directusSafeBatchInsert('customer_contacts', sanitizedContacts, 50).catch((err) => {
          console.warn('Customer contacts insert warning:', err.message);
        });
        contactsToInsert.length = 0;
      }
      if (reportsToInsert.length > 0) {
        const sanitizedReps = reportsToInsert.map(sanitizeReportForDirectus);
        await directusSafeBatchInsert('customer_reports', sanitizedReps, 50).catch((err) => {
          errors.push(`خطا در ثبت گزارش‌ها در دایرکتوس: ${err.message}`);
        });
        reportsToInsert.length = 0;
      }
    }
  }

  if (directusUrl && directusAdminToken) {
    if (personnelToInsert.length > 0) {
      const sanitizedPersonnel = personnelToInsert.map(sanitizePersonnelForDirectus);
      await directusSafeBatchInsert('personnel', sanitizedPersonnel, 25).catch((err) => {
        errors.push(`خطا در ثبت پرسنل در دایرکتوس: ${err.message}`);
      });
      personnelToInsert.length = 0;
    }
    if (customersToInsert.length > 0) {
      const sanitizedCusts = customersToInsert.map((c) => sanitizeCustomerForDirectus(c, directusPersonnelIdsSet));
      await directusSafeBatchInsert('customers', sanitizedCusts, 50).catch((err) => {
        errors.push(`خطا در ثبت مشتریان در دایرکتوس: ${err.message}`);
      });
      customersToInsert.length = 0;
    }
    if (contactsToInsert.length > 0) {
      const sanitizedContacts = contactsToInsert.map(sanitizeContactForDirectus);
      await directusSafeBatchInsert('customer_contacts', sanitizedContacts, 50).catch((err) => {
        console.warn('Customer contacts insert warning:', err.message);
      });
      contactsToInsert.length = 0;
    }
  }

  // 4. Auto-connect free customers with reports (only when explicitly requested)
  let autoAssignedCount = 0;
  if (req.body.autoAssign === true) {
    try {
      const autoRes = await autoAssignFreeCustomersWithReports(targetTenantId);
      autoAssignedCount = autoRes.reassignedCount;
    } catch (autoErr: any) {
      console.warn('Auto-assign free customers post-import warning:', autoErr.message);
    }
  }

  invalidateCustomersCache();
  invalidateReportsCache();

  return res.json({
    success:
      errors.length === 0 ||
      importedCustomersCount > 0 ||
      importedReportsCount > 0 ||
      importedPersonnelCount > 0,
    importedPersonnelCount,
    importedCustomersCount,
    importedReportsCount,
    autoAssignedCount,
    skippedCount,
    skippedDetails,
    errors,
    message: `درون‌ریزی با موفقیت انجام شد: ${importedPersonnelCount} کارشناس جدید، ${importedCustomersCount} مشتری جدید، و ${importedReportsCount} گزارش ثبت شدند. (${skippedCount} رکورد موجود نادیده گرفته شد) ${autoAssignedCount > 0 ? `تعداد ${autoAssignedCount} مشتری آزاد گزارش‌دار به آخرین بازاریاب مربوطه متصل گردیدند.` : ''}`,
  });
};

router.post('/api/migration/import', handleMigrationImport);
router.post('/migration/import', handleMigrationImport);
router.post('/api/migration/reset-cache', handleResetMigrationCache);
router.post('/migration/reset-cache', handleResetMigrationCache);

// Helper function to connect free customers with reports to their latest report's negotiator
export async function autoAssignFreeCustomersWithReports(targetTenantId?: string) {
  let reassignedCount = 0;
  const reassignedDetails: Array<{ customerId: string; companyName: string; marketerName: string }> = [];

  let allCustomersList = [...customersData];
  let allReportsList = [...reportsData];
  let allPersonnelList = [...personnelData];

  if (directusUrl && directusAdminToken) {
    try {
      const [cRes, rRes, pRes] = await Promise.all([
        directusFetchAllPages('/items/customers?limit=10000').catch(() => null),
        directusFetchAllPages('/items/customer_reports?limit=50000&sort=-date_created').catch(() => null),
        directusFetchAllPages('/items/personnel?limit=1000').catch(() => null),
      ]);
      if (cRes?.data && Array.isArray(cRes.data)) allCustomersList = cRes.data;
      if (rRes?.data && Array.isArray(rRes.data)) allReportsList = rRes.data;
      if (pRes?.data && Array.isArray(pRes.data)) allPersonnelList = pRes.data;
    } catch (e: any) {
      console.warn('Error fetching data for auto-assignment:', e.message);
    }
  }

  const freeCustomers = allCustomersList.filter((c: any) => {
    if (c.status === 'قرارداد' || c.status === 'لیست سیاه') return false;
    const isUnassigned = !c.assigned_marketer_id || c.assigned_marketer_name === 'تخصیص نیافته' || !c.assigned_marketer_name;
    const isExpired = Boolean(c.is_expired);
    return isUnassigned || isExpired;
  });

  const nowMs = Date.now();
  const defaultDeadlineIso = new Date(nowMs + 10 * 86400 * 1000).toISOString();
  const patchesMap = new Map<string, any>();

  for (const cust of freeCustomers) {
    const custId = String(cust.id);
    const custMobiles = Array.isArray(cust.mobile_numbers) ? cust.mobile_numbers : [];
    const custLandlines = Array.isArray(cust.landline_numbers) ? cust.landline_numbers : [];

    const custReports = allReportsList.filter((r: any) => {
      if (String(r.customer_id) === custId || (typeof r.customer_id === 'object' && r.customer_id !== null && String(r.customer_id.id) === custId)) {
        return true;
      }
      if (r.negotiation_phone) {
        const normPhone = normalizeContactValue(r.negotiation_phone);
        if (normPhone && (custMobiles.includes(normPhone) || custLandlines.includes(normPhone))) {
          return true;
        }
      }
      return false;
    });

    if (custReports.length === 0) continue;

    custReports.sort((a: any, b: any) => {
      const tA = new Date(a.date_created || 0).getTime();
      const tB = new Date(b.date_created || 0).getTime();
      return tB - tA;
    });

    const lastReport: any = custReports[0];
    const negotiatorName = String(lastReport?.negotiator_name || lastReport?.negotiator || '').trim();
    if (!negotiatorName || negotiatorName === 'کارشناس') continue;

    const normNegotiator = normalizePersianString(negotiatorName);

    const matchedP = allPersonnelList.find((p: any) => {
      const normPName = normalizePersianString(p.name);
      if (normPName && normNegotiator && (normPName === normNegotiator || normPName.includes(normNegotiator) || normNegotiator.includes(normPName))) {
        return true;
      }
      if (p.username && normalizePersianString(p.username) === normNegotiator) return true;
      if (String(p.id) === String(lastReport.created_by) || String(p.user_id) === String(lastReport.created_by)) return true;
      return false;
    });

    const targetMarketerId = matchedP ? String(matchedP.id) : (lastReport.created_by ? String(lastReport.created_by) : `p-${negotiatorName}`);
    const targetMarketerName = matchedP ? String(matchedP.name) : negotiatorName;

    const custPatch: Record<string, any> = {
      id: custId,
      assigned_marketer_id: targetMarketerId,
      assigned_marketer_name: targetMarketerName,
      assignment_deadline: defaultDeadlineIso,
      is_expired: false,
      claimed_from_pool: false,
      date_updated: new Date().toISOString(),
    };

    patchesMap.set(custId, custPatch);

    const localIdx = customersData.findIndex((c) => String(c.id) === custId);
    if (localIdx >= 0) {
      customersData[localIdx] = {
        ...customersData[localIdx],
        ...custPatch,
      };
    }

    reassignedCount++;
    reassignedDetails.push({
      customerId: custId,
      companyName: cust.company_name || 'بدون نام',
      marketerName: targetMarketerName,
    });
  }

  if (directusUrl && directusAdminToken && patchesMap.size > 0) {
    try {
      await directusSafeBatchPatch('customers', patchesMap, 50);
    } catch (err: any) {
      console.warn(`Failed to auto-reassign free customers batch in Directus:`, err.message);
    }
  }

  invalidateCustomersCache();
  invalidateReportsCache();

  return {
    success: true,
    reassignedCount,
    details: reassignedDetails,
    message: `عملیات خودکار تکمیل شد: ${reassignedCount} مشتری آزاد گزارش‌دار با موفقیت به آخرین بازاریاب گزارش‌دهنده متصل گردیدند.`,
  };
}

const handleAutoAssignFreeWithReports = async (req: Request, res: Response) => {
  const { tenant_id } = req.body;
  const result = await autoAssignFreeCustomersWithReports(tenant_id);
  res.json(result);
};

router.post('/api/migration/auto-assign-free-with-reports', handleAutoAssignFreeWithReports);
router.post('/migration/auto-assign-free-with-reports', handleAutoAssignFreeWithReports);

const handleBackfillTenants = async (req: Request, res: Response) => {
  const result = await backfillNullTenantsDirectus();
  invalidateCustomersCache();
  invalidateReportsCache();
  res.json({
    success: true,
    ...result,
    message: `اصلاح شناسه سازمان با موفقیت انجام شد: ${result.updatedCustomers} مشتری و ${result.updatedReports} گزارش بروزرسانی شدند.`,
  });
};

router.post('/api/migration/backfill-tenants', handleBackfillTenants);
router.post('/migration/backfill-tenants', handleBackfillTenants);

export default router;
