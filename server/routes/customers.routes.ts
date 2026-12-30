import { Router, Request, Response } from 'express';
import crypto from 'crypto';
import {
  directusUrl,
  directusAdminToken,
  customersData,
  setCustomersData,
  contactsData,
  reportsData,
  personnelData,
  addDays,
} from '../config.ts';
import { directusFetch, directusFetchAllPages, directusSafeBatchPatch, chunkArray } from '../directus/client.ts';
import {
  ensureCustomersCache,
  ensureReportsCache,
  invalidateCustomersCache,
  upsertCustomerInCache,
  removeCustomerFromCache,
  invalidateReportsCache,
  computeCustomerExpiration,
  updateExpirationFlags,
  getNeverExpiringPersonnelIds,
  isMarketerNeverExpiring,
  activeCustomerCreationLocks,
  recentCustomerCreations,
} from '../directus/cache.ts';
import {
  resolvePersonnelId,
  getSafeDirectusPersonnelForeignKey,
  resolveDirectusTenantId,
  buildDirectusTenantFilter,
  syncAllCustomersFollowupFromReports,
} from '../directus/sync.ts';
import {
  cleanCustomerPayloadForDirectus,
  extractCustomerContacts,
  asyncCheckContactDuplicate,
  normalizeContactValue,
  normalizePersianString,
} from '../services/phoneNormalizer.ts';
import {
  getRequestTenantId,
  getRequestUser,
  matchesTenant,
} from '../middlewares/auth.middleware.ts';
import { CustomerContact, Customer } from '../types.ts';
import { checkCustomerQuota } from '../services/subscription.service.ts';
import { invalidateDashboardSummaryCache } from './system.routes.ts';
import { invalidateAnalyticsCache } from './analytics.routes.ts';

const router = Router();

export async function computePersonnelFreeQuota(
  targetPersonnelId: string,
  claimLimit = 20,
  targetPersonnelName?: string
) {
  const normTargetName = normalizePersianString(targetPersonnelName);

  if (directusUrl && directusAdminToken) {
    try {
      let activeUnclosedCount = 0;
      let successfulCount = 0;

      const contractStatusIn = `%D9%82%D8%B1%D8%A7%D8%B1%D8%AF%D8%A7%D8%AF,%D9%82%D8%B1%D8%A7%D8%B1%D8%AF%D8%A7%D8%AF%20%2F%20%D9%81%D8%A7%DA%A9%D8%AA%D9%88%D8%B1,%D9%82%D8%B1%D8%A7%D8%B1%D8%AF%D8%A7%D8%AF%2F%D9%81%D8%A7%DA%A9%D8%AA%D9%88%D8%B1`;
      const pFilter = `&filter[assigned_marketer_id][_eq]=${encodeURIComponent(targetPersonnelId)}`;

      const [contractsRes, activeRes] = await Promise.all([
        directusFetch(
          `/items/customers?aggregate[count]=*&filter[status][_in]=${contractStatusIn}${pFilter}`
        ).catch(() => null),
        directusFetch(
          `/items/customers?aggregate[count]=*&filter[claimed_from_pool][_eq]=true&filter[is_expired][_eq]=false&filter[status][_nin]=${contractStatusIn},%D9%84%DB%8C%D8%B3%D8%AA%20%D8%B3%DB%8C%D8%A7%D9%87${pFilter}`
        ).catch(() => null),
      ]);

      if (contractsRes?.data?.[0]?.count !== undefined) {
        successfulCount = Number(contractsRes.data[0].count || 0);
      }
      if (activeRes?.data?.[0]?.count !== undefined) {
        activeUnclosedCount = Number(activeRes.data[0].count || 0);
      }

      const remainingQuota = Math.max(0, claimLimit - activeUnclosedCount);
      const canClaim = activeUnclosedCount < claimLimit || successfulCount > 0;

      return {
        claimLimit,
        activeUnclosedCount,
        successfulCount,
        canClaim,
        remainingQuota,
        requiresSuccessToUnlock: activeUnclosedCount >= claimLimit && successfulCount === 0,
      };
    } catch (e: any) {
      console.warn('Quota check error in Directus:', e.message);
    }
  }

  updateExpirationFlags();
  const userCustomers = customersData.filter(
    (c) =>
      c.assigned_marketer_id === targetPersonnelId ||
      (targetPersonnelName && c.assigned_marketer_name === targetPersonnelName)
  );

  const successfulCount = userCustomers.filter((c) => c.status === 'قرارداد').length;
  const activeUnclosedCount = userCustomers.filter(
    (c) => Boolean(c.claimed_from_pool) && !c.is_expired && c.status !== 'قرارداد' && c.status !== 'لیست سیاه'
  ).length;

  const remainingQuota = Math.max(0, claimLimit - activeUnclosedCount);
  const canClaim = activeUnclosedCount < claimLimit || successfulCount > 0;

  return {
    claimLimit,
    activeUnclosedCount,
    successfulCount,
    canClaim,
    remainingQuota,
    requiresSuccessToUnlock: activeUnclosedCount >= claimLimit && successfulCount === 0,
  };
}

router.get('/free-quota', async (req: Request, res: Response) => {
  const { personnelId, userId, userName } = getRequestUser(req);
  const targetId = (req.query.personnel_id as string) || personnelId || userId;
  const targetName = (req.query.personnel_name as string) || userName;
  const limit = req.query.limit ? parseInt(req.query.limit as string, 10) : 20;

  if (!targetId) {
    return res.json({
      claimLimit: limit,
      activeUnclosedCount: 0,
      successfulCount: 0,
      canClaim: true,
      remainingQuota: limit,
      requiresSuccessToUnlock: false,
    });
  }

  const quota = await computePersonnelFreeQuota(targetId, limit, targetName);
  res.json(quota);
});

router.post('/check-duplicate', async (req: Request, res: Response) => {
  const { value, channel_type, customer_id } = req.body;
  if (!value || typeof value !== 'string') {
    return res.json({ isDuplicate: false });
  }
  const dup = await asyncCheckContactDuplicate(
    value,
    typeof channel_type === 'string' ? channel_type : undefined,
    typeof customer_id === 'string' ? customer_id : undefined
  );
  res.json(dup || { isDuplicate: false });
});

// ---------------------------------------------------------------------------
// LIVE CUSTOMER / PHONE FILE IMPORT (PREVIEW + COMMIT)
// ---------------------------------------------------------------------------
interface ParsedPhoneItem {
  raw: string;
  normalized: string;
  channel: 'mobile' | 'landline';
}

function sanitizeImportText(val: unknown, maxLen = 180): string {
  if (val === null || val === undefined) return '';
  return String(val).replace(/[\u0000-\u001F\u007F]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, maxLen);
}

function extractImportPhones(row: Record<string, any>): {
  validPhones: ParsedPhoneItem[];
  invalidPhones: string[];
} {
  const validPhones: ParsedPhoneItem[] = [];
  const invalidPhones: string[] = [];
  const seen = new Set<string>();

  const pushRawValue = (rawVal: unknown, hint: 'mobile' | 'landline' | 'auto') => {
    if (rawVal === null || rawVal === undefined) return;
    const str = String(rawVal).trim();
    if (!str) return;

    // Split multi-phone cells by comma, Arabic comma, semicolon, slash, pipe, or newline
    const tokens = str
      .split(/[,،;/|\n\r]+/)
      .map((t) => t.trim())
      .filter(Boolean);

    for (const token of tokens) {
      const normalized = normalizeContactValue(token, hint === 'auto' ? 'mobile' : hint);
      const digitsOnly = normalized.replace(/[^\d]/g, '');

      // Reject clearly invalid numbers (too short, too long, or all zeros)
      if (!digitsOnly || digitsOnly.length < 7 || digitsOnly.length > 15 || /^0+$/.test(digitsOnly)) {
        invalidPhones.push(token.slice(0, 40));
        continue;
      }

      // Normalize 10-digit Iranian mobile starting with 9 -> 09xxxxxxxxx
      let finalNorm = digitsOnly;
      if (/^9\d{9}$/.test(finalNorm)) {
        finalNorm = `0${finalNorm}`;
      } else if (/^989\d{9}$/.test(finalNorm)) {
        finalNorm = `0${finalNorm.slice(2)}`;
      } else if (/^00989\d{9}$/.test(finalNorm)) {
        finalNorm = `0${finalNorm.slice(4)}`;
      }

      // Iranian mobile numbers starting with 09 must be exactly 11 digits
      if (finalNorm.startsWith('09') && finalNorm.length !== 11) {
        invalidPhones.push(token.slice(0, 40));
        continue;
      }

      if (seen.has(finalNorm)) continue;
      seen.add(finalNorm);

      const channel: 'mobile' | 'landline' =
        hint === 'landline' && !/^09\d{9}$/.test(finalNorm)
          ? 'landline'
          : /^09\d{9}$/.test(finalNorm)
          ? 'mobile'
          : 'landline';

      validPhones.push({
        raw: token.slice(0, 40),
        normalized: finalNorm,
        channel,
      });
    }
  };

  if (Array.isArray(row.phones)) {
    for (const p of row.phones) pushRawValue(p, 'auto');
  }
  pushRawValue(row.phone, 'auto');
  pushRawValue(row.mobile, 'mobile');
  pushRawValue(row.mobile_number, 'mobile');
  pushRawValue(row.landline, 'landline');
  pushRawValue(row.manager_phone, 'auto');

  return { validPhones, invalidPhones };
}

function isMeaningfulCompanyName(name: string): boolean {
  const cleaned = sanitizeImportText(name, 160);
  if (cleaned.length < 3) return false;
  // Do not match on generic placeholders or pure phone numbers
  const norm = normalizePersianString(cleaned);
  if (!norm || norm === 'بدون نام' || norm === 'مشتری' || norm === 'مشتری جدید' || norm === 'نامشخص') {
    return false;
  }
  const digits = norm.replace(/[^\d]/g, '');
  if (digits.length >= 7 && digits.length >= norm.replace(/\s/g, '').length - 2) {
    return false;
  }
  return true;
}

function collectCustomerNormalizedPhones(c: any): Set<string> {
  const set = new Set<string>();
  const addVal = (val: any) => {
    if (!val) return;
    const norm = normalizeContactValue(String(val), 'mobile');
    const digits = norm.replace(/[^\d]/g, '');
    if (digits.length >= 7) set.add(digits);
  };

  const fields = [
    ...(Array.isArray(c.mobile_numbers) ? c.mobile_numbers : [c.mobile_numbers]),
    ...(Array.isArray(c.landline_numbers) ? c.landline_numbers : [c.landline_numbers]),
    ...(Array.isArray(c.manager_phones) ? c.manager_phones : [c.manager_phones]),
    ...(Array.isArray(c.negotiator_phones) ? c.negotiator_phones : [c.negotiator_phones]),
    c.telegram_phone,
  ];
  fields.forEach(addVal);

  if (Array.isArray(c.contacts)) {
    for (const ct of c.contacts) {
      if (ct?.value) addVal(ct.value);
      if (ct?.normalized_value) addVal(ct.normalized_value);
    }
  }
  return set;
}

async function buildTenantImportIndex(effectiveTenantId: string, forceRefresh = false) {
  let allCustomers: any[] = [];
  if (directusUrl && directusAdminToken) {
    allCustomers = await ensureCustomersCache(forceRefresh);
  } else {
    allCustomers = customersData;
  }

  const tenantCustomers = allCustomers.filter((c) => matchesTenant(c, effectiveTenantId));
  const phoneToCustomer = new Map<string, any>();
  const companyToCustomer = new Map<string, any>();

  for (const c of tenantCustomers) {
    const phones = collectCustomerNormalizedPhones(c);
    for (const ph of phones) {
      if (!phoneToCustomer.has(ph)) {
        phoneToCustomer.set(ph, c);
      }
    }
    if (isMeaningfulCompanyName(c.company_name || '')) {
      const compKey = normalizePersianString(c.company_name);
      if (compKey && !companyToCustomer.has(compKey)) {
        companyToCustomer.set(compKey, c);
      }
    }
  }

  return { tenantCustomers, phoneToCustomer, companyToCustomer };
}

router.post('/import/preview', async (req: Request, res: Response) => {
  const userCtx = getRequestUser(req);
  if (!userCtx.isAuthenticated) {
    return res.status(401).json({
      error: 'UNAUTHORIZED',
      message: 'برای بررسی فایل ورود مشتریان، ابتدا وارد حساب کاربری خود شوید.',
    });
  }

  const requestedTenantId =
    userCtx.isSuperAdmin && req.body?.tenant_id && req.body.tenant_id !== 'all'
      ? String(req.body.tenant_id)
      : getRequestTenantId(req) || userCtx.tenantId || '';

  if (!requestedTenantId || requestedTenantId === 'all') {
    return res.status(400).json({
      error: 'TENANT_REQUIRED',
      message: 'لطفاً ابتدا یک سازمان مشخص را از منوی بالا انتخاب کنید و سپس فایل را بارگذاری نمایید.',
    });
  }

  const rawRows = req.body?.rows;
  if (!Array.isArray(rawRows) || rawRows.length === 0) {
    return res.status(400).json({
      error: 'EMPTY_ROWS',
      message: 'هیچ ردیفی برای بررسی در فایل یافت نشد.',
    });
  }
  if (rawRows.length > 2000) {
    return res.status(400).json({
      error: 'ROW_LIMIT_EXCEEDED',
      message: 'حداکثر ۲٬۰۰۰ ردیف در هر فایل قابل بررسی است. لطفاً فایل را به بخش‌های کوچک‌تر تقسیم کنید.',
    });
  }

  try {
    const { phoneToCustomer, companyToCustomer } = await buildTenantImportIndex(requestedTenantId, true);

    const seenPhonesInFile = new Map<string, { rowNumber: number; label: string }>();
    const seenCompaniesInFile = new Map<string, number>();

    let newCount = 0;
    let appendCount = 0;
    let duplicateCount = 0;
    let invalidCount = 0;

    const previewRows = rawRows.map((row: any, idx: number) => {
      const rowNumber = Number(row?.row_number) || idx + 1;
      const companyName = sanitizeImportText(row?.company_name, 160);
      const managerName = sanitizeImportText(row?.manager_name, 120);
      const businessType = sanitizeImportText(row?.business_type, 100);
      const province = sanitizeImportText(row?.province, 80);
      const city = sanitizeImportText(row?.city, 80);
      const notes = sanitizeImportText(row?.notes, 500);

      const { validPhones, invalidPhones } = extractImportPhones(row || {});

      if (validPhones.length === 0) {
        invalidCount++;
        const reason =
          invalidPhones.length > 0
            ? `فرمت شماره نامعتبر است (${invalidPhones.slice(0, 2).join('، ')})`
            : 'هیچ شماره تماسی در این ردیف وجود ندارد';
        return {
          row_number: rowNumber,
          company_name: companyName,
          manager_name: managerName,
          business_type: businessType,
          province,
          city,
          notes,
          phones: [],
          invalid_phones: invalidPhones,
          status: 'invalid' as const,
          reason,
        };
      }

      // Check existing customers in CRM by phone first
      let matchedCustomer: any = null;
      const existingPhones: string[] = [];
      const brandNewPhones: ParsedPhoneItem[] = [];

      for (const p of validPhones) {
        const foundCust = phoneToCustomer.get(p.normalized);
        if (foundCust) {
          existingPhones.push(p.normalized);
          if (!matchedCustomer) matchedCustomer = foundCust;
        } else {
          brandNewPhones.push(p);
        }
      }

      // If no phone matched an existing customer, check exact meaningful company name match in same tenant
      if (!matchedCustomer && isMeaningfulCompanyName(companyName)) {
        const compKey = normalizePersianString(companyName);
        if (compKey && companyToCustomer.has(compKey)) {
          matchedCustomer = companyToCustomer.get(compKey);
        }
      }

      if (matchedCustomer) {
        const existingSet = collectCustomerNormalizedPhones(matchedCustomer);
        const phonesToAdd = brandNewPhones.filter(
          (p) => !existingSet.has(p.normalized) && !seenPhonesInFile.has(p.normalized)
        );
        const custLabel = matchedCustomer.company_name || matchedCustomer.manager_name || 'مشتری موجود';
        const marketerLabel = matchedCustomer.assigned_marketer_name || 'تخصیص نیافته';

        if (phonesToAdd.length > 0) {
          appendCount++;
          phonesToAdd.forEach((p) =>
            seenPhonesInFile.set(p.normalized, { rowNumber, label: custLabel })
          );
          return {
            row_number: rowNumber,
            company_name: companyName || custLabel,
            manager_name: managerName,
            business_type: businessType,
            province,
            city,
            notes,
            phones: validPhones.map((p) => p.normalized),
            new_phones_to_add: phonesToAdd.map((p) => p.normalized),
            existing_phones: existingPhones,
            invalid_phones: invalidPhones,
            matched_customer_id: String(matchedCustomer.id),
            matched_customer_name: custLabel,
            matched_marketer_name: marketerLabel,
            status: 'append_existing' as const,
            reason: `${phonesToAdd.length} شماره جدید به مشتری از قبل موجود «${custLabel}» (بازاریاب: ${marketerLabel}) اضافه می‌شود`,
          };
        }

        duplicateCount++;
        return {
          row_number: rowNumber,
          company_name: companyName || custLabel,
          manager_name: managerName,
          business_type: businessType,
          province,
          city,
          notes,
          phones: validPhones.map((p) => p.normalized),
          existing_phones: existingPhones,
          invalid_phones: invalidPhones,
          matched_customer_id: String(matchedCustomer.id),
          matched_customer_name: custLabel,
          matched_marketer_name: marketerLabel,
          status: 'duplicate' as const,
          reason: `شماره قبلاً برای مشتری «${custLabel}» (بازاریاب: ${marketerLabel}) در سیستم ثبت شده است`,
        };
      }

      // Check duplicates against earlier rows inside the SAME uploaded file
      const fileNewPhones: ParsedPhoneItem[] = [];
      let fileConflictRow: { rowNumber: number; label: string } | null = null;
      for (const p of validPhones) {
        const prev = seenPhonesInFile.get(p.normalized);
        if (prev) {
          if (!fileConflictRow) fileConflictRow = prev;
        } else {
          fileNewPhones.push(p);
        }
      }

      if (fileNewPhones.length === 0 && fileConflictRow) {
        duplicateCount++;
        return {
          row_number: rowNumber,
          company_name: companyName,
          manager_name: managerName,
          business_type: businessType,
          province,
          city,
          notes,
          phones: validPhones.map((p) => p.normalized),
          invalid_phones: invalidPhones,
          status: 'duplicate' as const,
          reason: `شماره تکراری درون فایل (مشابه ردیف ${fileConflictRow.rowNumber}${
            fileConflictRow.label ? ` — ${fileConflictRow.label}` : ''
          })`,
        };
      }

      // Check if an earlier row in this same file already has the exact same meaningful company name
      const compKey = isMeaningfulCompanyName(companyName) ? normalizePersianString(companyName) : '';
      const earlierCompanyRow = compKey ? seenCompaniesInFile.get(compKey) : undefined;

      fileNewPhones.forEach((p) =>
        seenPhonesInFile.set(p.normalized, { rowNumber, label: companyName || managerName || p.normalized })
      );
      if (compKey && !earlierCompanyRow) {
        seenCompaniesInFile.set(compKey, rowNumber);
      }

      if (earlierCompanyRow) {
        appendCount++;
        return {
          row_number: rowNumber,
          company_name: companyName,
          manager_name: managerName,
          business_type: businessType,
          province,
          city,
          notes,
          phones: validPhones.map((p) => p.normalized),
          new_phones_to_add: fileNewPhones.map((p) => p.normalized),
          invalid_phones: invalidPhones,
          matched_customer_name: companyName,
          status: 'append_existing' as const,
          reason: `شماره جدید به مشتری «${companyName}» (ثبت‌شده در ردیف ${earlierCompanyRow} همین فایل) اضافه می‌شود`,
        };
      }

      newCount++;
      return {
        row_number: rowNumber,
        company_name: companyName || managerName || fileNewPhones[0].normalized,
        manager_name: managerName,
        business_type: businessType,
        province,
        city,
        notes,
        phones: fileNewPhones.map((p) => p.normalized),
        invalid_phones: invalidPhones,
        status: 'new' as const,
        reason:
          invalidPhones.length > 0
            ? `آماده ثبت مشتری جدید (${invalidPhones.length} مورد نامعتبر در همین ردیف نادیده گرفته شد)`
            : 'آماده ثبت به عنوان مشتری جدید',
      };
    });

    return res.json({
      summary: {
        total: rawRows.length,
        new_count: newCount,
        append_count: appendCount,
        duplicate_count: duplicateCount,
        invalid_count: invalidCount,
      },
      rows: previewRows,
    });
  } catch (err: any) {
    console.error('Customer import preview error:', err?.message || err);
    return res.status(500).json({
      error: 'IMPORT_PREVIEW_FAILED',
      message: 'خطا در بررسی فایل ورودی مشتریان. لطفاً دوباره تلاش کنید.',
    });
  }
});

router.post('/import/commit', async (req: Request, res: Response) => {
  const userCtx = getRequestUser(req);
  if (!userCtx.isAuthenticated) {
    return res.status(401).json({
      error: 'UNAUTHORIZED',
      message: 'برای درون‌ریزی مشتریان باید وارد حساب کاربری خود شوید.',
    });
  }

  const requestedTenantId =
    userCtx.isSuperAdmin && req.body?.tenant_id && req.body.tenant_id !== 'all'
      ? String(req.body.tenant_id)
      : getRequestTenantId(req) || userCtx.tenantId || '';

  if (!requestedTenantId || requestedTenantId === 'all') {
    return res.status(400).json({
      error: 'TENANT_REQUIRED',
      message: 'لطفاً ابتدا یک سازمان مشخص را انتخاب کنید.',
    });
  }

  const rawRows = req.body?.rows;
  if (!Array.isArray(rawRows) || rawRows.length === 0) {
    return res.status(400).json({
      error: 'EMPTY_ROWS',
      message: 'هیچ ردیفی برای ثبت ارسال نشده است.',
    });
  }
  if (rawRows.length > 250) {
    return res.status(400).json({
      error: 'CHUNK_TOO_LARGE',
      message: 'حداکثر ۲۵۰ ردیف در هر بسته قابل ثبت است.',
    });
  }

  const options = req.body?.options || {};
  const appendToExisting = options.append_to_existing !== false;
  const durationDaysRaw = parseInt(String(options.assignment_duration_days || 10), 10);
  const assignmentDurationDays =
    Number.isFinite(durationDaysRaw) && durationDaysRaw >= 1 && durationDaysRaw <= 365
      ? durationDaysRaw
      : 10;
  const defaultStatus = sanitizeImportText(options.default_status || 'تماس برقرار نشده', 60) || 'تماس برقرار نشده';

  // Role-safe marketer assignment: non-admins can ONLY assign to themselves
  const canAssignOthers = Boolean(
    userCtx.isSuperAdmin ||
      userCtx.isAdmin ||
      userCtx.userRole === 'admin' ||
      userCtx.userRole === 'sales_manager'
  );

  let marketerId: string | null =
    canAssignOthers && options.assigned_marketer_id
      ? sanitizeImportText(options.assigned_marketer_id, 100)
      : userCtx.personnelId || userCtx.userId || null;
  let marketerName: string =
    canAssignOthers && options.assigned_marketer_name
      ? sanitizeImportText(options.assigned_marketer_name, 120)
      : userCtx.userName || 'تخصیص نیافته';

  if (marketerId) {
    const resolved = await resolvePersonnelId(marketerId, marketerName);
    marketerId = resolved.personnelId;
    if (resolved.personnelName) marketerName = resolved.personnelName;
  }

  try {
    const { phoneToCustomer, companyToCustomer } = await buildTenantImportIndex(requestedTenantId, false);

    // Check remaining tenant customer quota once upfront for non-super-admins
    let remainingQuota = Infinity;
    let quotaMaxLabel = 0;
    if (!userCtx.isSuperAdmin) {
      const quota = await checkCustomerQuota(requestedTenantId);
      quotaMaxLabel = quota.max ?? 0;
      if (!quota.allowed) {
        remainingQuota = 0;
      } else if (typeof quota.max === 'number' && quota.max > 0) {
        remainingQuota = Math.max(0, quota.max - quota.current);
      }
    }

    let importedCount = 0;
    let appendedCount = 0;
    let duplicateCount = 0;
    let failedCount = 0;
    let anyMutation = false;

    const results: Array<{
      row_number: number;
      company_name: string;
      phones: string[];
      outcome: 'imported' | 'appended' | 'duplicate' | 'failed';
      reason: string;
      customer_id?: string;
      matched_customer_name?: string;
      added_phones?: string[];
    }> = [];

    for (let idx = 0; idx < rawRows.length; idx++) {
      const row = rawRows[idx] || {};
      const rowNumber = Number(row.row_number) || idx + 1;
      const companyName = sanitizeImportText(row.company_name, 160);
      const managerName = sanitizeImportText(row.manager_name, 120);
      const businessType = sanitizeImportText(row.business_type, 100);
      const province = sanitizeImportText(row.province, 80);
      const city = sanitizeImportText(row.city, 80);
      const notes = sanitizeImportText(row.notes, 500);

      const { validPhones, invalidPhones } = extractImportPhones(row);

      if (validPhones.length === 0) {
        failedCount++;
        results.push({
          row_number: rowNumber,
          company_name: companyName,
          phones: [],
          outcome: 'failed',
          reason:
            invalidPhones.length > 0
              ? `شماره تماس نامعتبر (${invalidPhones.slice(0, 2).join('، ')})`
              : 'شماره تماس وارد نشده است',
        });
        continue;
      }

      // Live re-check against current index (including items created earlier in this batch)
      let matchedCustomer: any = null;
      for (const p of validPhones) {
        const existing = phoneToCustomer.get(p.normalized);
        if (existing) {
          matchedCustomer = existing;
          break;
        }
      }
      if (!matchedCustomer && isMeaningfulCompanyName(companyName)) {
        const compKey = normalizePersianString(companyName);
        if (compKey && companyToCustomer.has(compKey)) {
          matchedCustomer = companyToCustomer.get(compKey);
        }
      }

      // CASE 1: Existing customer matched -> Append new phones or skip as duplicate
      if (matchedCustomer) {
        const existingSet = collectCustomerNormalizedPhones(matchedCustomer);
        const phonesToAdd = validPhones.filter(
          (p) => !existingSet.has(p.normalized) && !phoneToCustomer.has(p.normalized)
        );
        const custLabel = matchedCustomer.company_name || matchedCustomer.manager_name || 'مشتری موجود';
        const marketerLabel = matchedCustomer.assigned_marketer_name || 'تخصیص نیافته';

        if (phonesToAdd.length === 0) {
          duplicateCount++;
          results.push({
            row_number: rowNumber,
            company_name: companyName || custLabel,
            phones: validPhones.map((p) => p.normalized),
            outcome: 'duplicate',
            customer_id: String(matchedCustomer.id),
            matched_customer_name: custLabel,
            reason: `شماره تکراری — قبلاً برای «${custLabel}» (${marketerLabel}) ثبت شده است`,
          });
          continue;
        }

        if (!appendToExisting) {
          duplicateCount++;
          results.push({
            row_number: rowNumber,
            company_name: companyName || custLabel,
            phones: validPhones.map((p) => p.normalized),
            outcome: 'duplicate',
            customer_id: String(matchedCustomer.id),
            matched_customer_name: custLabel,
            reason: `مشتری «${custLabel}» از قبل وجود دارد (گزینه افزودن به مشتری موجود غیرفعال بود)`,
          });
          continue;
        }

        try {
          const existingMobiles = Array.isArray(matchedCustomer.mobile_numbers)
            ? [...matchedCustomer.mobile_numbers]
            : matchedCustomer.mobile_numbers
            ? [String(matchedCustomer.mobile_numbers)]
            : [];
          const existingLandlines = Array.isArray(matchedCustomer.landline_numbers)
            ? [...matchedCustomer.landline_numbers]
            : matchedCustomer.landline_numbers
            ? [String(matchedCustomer.landline_numbers)]
            : [];

          const newContactRecords: CustomerContact[] = [];
          const nowIso = new Date().toISOString();

          for (const p of phonesToAdd) {
            if (p.channel === 'mobile') {
              if (!existingMobiles.includes(p.normalized)) existingMobiles.push(p.normalized);
            } else {
              if (!existingLandlines.includes(p.normalized)) existingLandlines.push(p.normalized);
            }
            newContactRecords.push({
              id: crypto.randomUUID(),
              customer_id: String(matchedCustomer.id),
              channel_type: p.channel,
              value: p.normalized,
              normalized_value: p.normalized,
              contact_name: managerName || matchedCustomer.manager_name || 'شماره اضافه‌شده از فایل',
              contact_role: p.channel === 'mobile' ? 'موبایل اضافی' : 'تلفن ثابت اضافی',
              is_primary: false,
              notes: notes || 'افزوده‌شده از طریق ایمپورت فایل',
              date_created: nowIso,
              date_updated: nowIso,
            });
          }

          const patchBody: Record<string, any> = {
            mobile_numbers: existingMobiles,
            landline_numbers: existingLandlines,
            date_updated: nowIso,
          };

          if (directusUrl && directusAdminToken) {
            await directusFetch(`/items/customers/${encodeURIComponent(String(matchedCustomer.id))}`, {
              method: 'PATCH',
              body: JSON.stringify(patchBody),
            });
            for (const ct of newContactRecords) {
              await directusFetch('/items/customer_contacts', {
                method: 'POST',
                body: JSON.stringify(ct),
              }).catch((ctErr: any) => {
                console.warn('Import append contact notice:', ctErr?.message);
              });
            }
          } else {
            newContactRecords.forEach((ct) => contactsData.unshift(ct));
          }

          // Update in-memory customer & live indexes
          matchedCustomer.mobile_numbers = existingMobiles;
          matchedCustomer.landline_numbers = existingLandlines;
          matchedCustomer.contacts = [
            ...(Array.isArray(matchedCustomer.contacts) ? matchedCustomer.contacts : []),
            ...newContactRecords,
          ];
          upsertCustomerInCache(computeCustomerExpiration(matchedCustomer));
          phonesToAdd.forEach((p) => phoneToCustomer.set(p.normalized, matchedCustomer));

          appendedCount++;
          anyMutation = true;
          results.push({
            row_number: rowNumber,
            company_name: custLabel,
            phones: validPhones.map((p) => p.normalized),
            added_phones: phonesToAdd.map((p) => p.normalized),
            outcome: 'appended',
            customer_id: String(matchedCustomer.id),
            matched_customer_name: custLabel,
            reason: `${phonesToAdd.length} شماره جدید (${phonesToAdd.map((p) => p.normalized).join('، ')}) به مشتری «${custLabel}» اضافه شد`,
          });
        } catch (appendErr: any) {
          failedCount++;
          results.push({
            row_number: rowNumber,
            company_name: custLabel,
            phones: validPhones.map((p) => p.normalized),
            outcome: 'failed',
            reason: `خطا در افزودن شماره به مشتری موجود: ${appendErr?.message || 'خطای سرور'}`,
          });
        }
        continue;
      }

      // CASE 2: Brand-new customer -> enforce subscription quota
      if (remainingQuota <= 0) {
        failedCount++;
        results.push({
          row_number: rowNumber,
          company_name: companyName || managerName || validPhones[0].normalized,
          phones: validPhones.map((p) => p.normalized),
          outcome: 'failed',
          reason: `سقف مجاز پرونده‌های مشتری در پلن اشتراک سازمان (${quotaMaxLabel} پرونده) تکمیل شده است`,
        });
        continue;
      }

      try {
        const newId = crypto.randomUUID();
        const mobiles = validPhones.filter((p) => p.channel === 'mobile').map((p) => p.normalized);
        const landlines = validPhones.filter((p) => p.channel === 'landline').map((p) => p.normalized);
        const finalCompanyName = companyName || managerName || validPhones[0].normalized;

        const payload = {
          company_name: finalCompanyName,
          manager_name: managerName,
          business_type: businessType,
          province,
          city,
          mobile_numbers: mobiles,
          landline_numbers: landlines,
          interview_report: notes,
          status: defaultStatus,
          assignment_duration_days: assignmentDurationDays,
          tenant_id: requestedTenantId,
        };

        const cleanPayload = cleanCustomerPayloadForDirectus(payload, newId, marketerId, marketerName);
        const finalContacts = extractCustomerContacts(payload, newId);

        let createdCustomer: any;
        if (directusUrl && directusAdminToken) {
          const createdRes = await directusFetch('/items/customers', {
            method: 'POST',
            body: JSON.stringify(cleanPayload),
          });
          const createdContactsData: CustomerContact[] = [];
          for (const ct of finalContacts) {
            try {
              const ctRes = await directusFetch('/items/customer_contacts', {
                method: 'POST',
                body: JSON.stringify(ct),
              });
              createdContactsData.push(ctRes?.data || ct);
            } catch (ctErr: any) {
              console.warn('Import new contact notice:', ctErr?.message);
              createdContactsData.push(ct);
            }
          }
          createdCustomer = computeCustomerExpiration({
            ...(createdRes?.data || cleanPayload),
            contacts: createdContactsData,
          });
          upsertCustomerInCache(createdCustomer);
        } else {
          createdCustomer = computeCustomerExpiration({
            ...cleanPayload,
            contacts: finalContacts,
          });
          customersData.unshift(createdCustomer);
          finalContacts.forEach((ct) => contactsData.unshift(ct));
        }

        // Update live indexes immediately so subsequent rows see the newly created customer
        validPhones.forEach((p) => phoneToCustomer.set(p.normalized, createdCustomer));
        if (isMeaningfulCompanyName(finalCompanyName)) {
          const compKey = normalizePersianString(finalCompanyName);
          if (compKey && !companyToCustomer.has(compKey)) {
            companyToCustomer.set(compKey, createdCustomer);
          }
        }

        if (Number.isFinite(remainingQuota)) {
          remainingQuota = Math.max(0, remainingQuota - 1);
        }
        importedCount++;
        anyMutation = true;

        results.push({
          row_number: rowNumber,
          company_name: finalCompanyName,
          phones: validPhones.map((p) => p.normalized),
          outcome: 'imported',
          customer_id: String(createdCustomer.id),
          reason: 'با موفقیت به عنوان مشتری جدید ثبت شد',
        });
      } catch (createErr: any) {
        failedCount++;
        results.push({
          row_number: rowNumber,
          company_name: companyName || managerName || validPhones[0].normalized,
          phones: validPhones.map((p) => p.normalized),
          outcome: 'failed',
          reason: `خطا در ثبت مشتری جدید: ${createErr?.message || 'خطای ارتباط با سرور'}`,
        });
      }
    }

    if (anyMutation) {
      invalidateDashboardSummaryCache();
      invalidateAnalyticsCache();
    }

    return res.json({
      summary: {
        total: rawRows.length,
        imported_count: importedCount,
        appended_count: appendedCount,
        duplicate_count: duplicateCount,
        failed_count: failedCount,
      },
      results,
    });
  } catch (err: any) {
    console.error('Customer import commit error:', err?.message || err);
    return res.status(500).json({
      error: 'IMPORT_COMMIT_FAILED',
      message: 'خطا در اجرای درون‌ریزی مشتریان. لطفاً دوباره تلاش کنید.',
    });
  }
});

export function matchesCustomerSearch(c: any, searchStr?: string | null): boolean {
  if (!c) return false;
  if (!searchStr || !searchStr.trim()) return true;
  const raw = searchStr.trim().toLowerCase();
  const normRaw = normalizePersianString(raw);
  const normRawNoSpace = normRaw.replace(/\s+/g, '');

  const persianDigits = '۰۱۲۳۴۵۶۷۸۹';
  const arabicDigits = '٠١٢٣٤٥٦٧٨٩';
  const digitsOnly = raw
    .replace(/[۰-۹]/g, (w) => persianDigits.indexOf(w).toString())
    .replace(/[٠-٩]/g, (w) => arabicDigits.indexOf(w).toString())
    .replace(/[^\d]/g, '');

  const matchesTextField = (val?: string | null): boolean => {
    if (!val) return false;
    const str = String(val);
    if (str.toLowerCase().includes(raw)) return true;
    const normVal = normalizePersianString(str);
    if (normRaw && normVal.includes(normRaw)) return true;
    if (normRawNoSpace.length >= 3 && normVal.replace(/\s+/g, '').includes(normRawNoSpace)) return true;
    return false;
  };

  // 1. Text match in primary fields
  if (
    matchesTextField(c.company_name) ||
    matchesTextField(c.manager_name) ||
    matchesTextField(c.negotiator_name) ||
    matchesTextField(c.city) ||
    matchesTextField(c.province) ||
    matchesTextField(c.business_type) ||
    matchesTextField(c.assigned_marketer_name)
  ) {
    return true;
  }

  // 2. Phone / Contact number helper
  const isMatchVal = (val: any): boolean => {
    if (!val) return false;
    const sVal = String(val).trim().toLowerCase();
    if (!sVal) return false;

    if (sVal.includes(raw)) return true;

    if (digitsOnly.length >= 3) {
      const cleanPhoneDigits = sVal.replace(/[^\d]/g, '');
      if (cleanPhoneDigits.includes(digitsOnly)) return true;

      const pNoZero = cleanPhoneDigits.replace(/^(0|98|\+98)/, '');
      const sNoZero = digitsOnly.replace(/^(0|98|\+98)/, '');
      if (pNoZero && sNoZero && pNoZero.includes(sNoZero)) return true;
    }

    return false;
  };

  const phoneLists = [
    ...(Array.isArray(c.mobile_numbers) ? c.mobile_numbers : [c.mobile_numbers]),
    ...(Array.isArray(c.landline_numbers) ? c.landline_numbers : [c.landline_numbers]),
    ...(Array.isArray(c.manager_phones) ? c.manager_phones : [c.manager_phones]),
    ...(Array.isArray(c.negotiator_phones) ? c.negotiator_phones : [c.negotiator_phones]),
    c.telegram_phone,
    ...(Array.isArray(c.telegram_ids) ? c.telegram_ids : [c.telegram_ids]),
    ...(Array.isArray(c.instagram_ids) ? c.instagram_ids : [c.instagram_ids]),
    ...(Array.isArray(c.emails) ? c.emails : [c.emails]),
  ];

  if (phoneLists.some(isMatchVal)) return true;

  if (Array.isArray(c.contacts)) {
    for (const ct of c.contacts) {
      if (ct && (isMatchVal(ct.value) || isMatchVal(ct.normalized_value) || isMatchVal(ct.contact_name))) {
        return true;
      }
    }
  }

  return false;
}

export async function enrichCustomersWithLatestReportFollowup(items: any[]): Promise<any[]> {
  if (!items || items.length === 0) return items || [];
  const itemIds = items.map((c: any) => String(c.id)).filter(Boolean);
  if (itemIds.length === 0) return items;

  if (directusUrl && directusAdminToken) {
    try {
      const chunks = chunkArray(itemIds, 50);
      const latestMap = new Map<string, string | null>();

      await Promise.all(
        chunks.map(async (chunk) => {
          const repRes = await directusFetch(
            `/items/customer_reports?filter[customer_id][_in]=${encodeURIComponent(
              chunk.join(',')
            )}&sort=-date_created&fields=id,customer_id,next_followup_date,date_created&limit=1000`
          ).catch(() => null);

          if (repRes?.data && Array.isArray(repRes.data)) {
            for (const r of repRes.data) {
              const rawC = r.customer_id;
              const cId =
                typeof rawC === 'object' && rawC !== null
                  ? String(rawC.id || rawC.item || '')
                  : String(rawC || '');
              if (cId && !latestMap.has(cId)) {
                latestMap.set(cId, r.next_followup_date || null);
              }
            }
          }
        })
      );

      for (const c of items) {
        const cIdStr = String(c.id);
        if (latestMap.has(cIdStr)) {
          const val = latestMap.get(cIdStr);
          if (val !== undefined) {
            c.next_followup_date = val;
          }
        }
      }
    } catch (e: any) {
      console.warn('Error enriching customers with latest report followup:', e.message);
    }
  } else {
    const inMemLatestMap = new Map<string, string | null>();
    const sortedInMemReports = [...reportsData].sort(
      (a, b) => new Date(b.date_created || 0).getTime() - new Date(a.date_created || 0).getTime()
    );
    for (const r of sortedInMemReports) {
      const cId = String(r.customer_id || '');
      if (cId && !inMemLatestMap.has(cId)) {
        inMemLatestMap.set(cId, r.next_followup_date || null);
      }
    }
    for (const c of items) {
      const cIdStr = String(c.id);
      if (inMemLatestMap.has(cIdStr)) {
        c.next_followup_date = inMemLatestMap.get(cIdStr);
      }
    }
  }

  return items;
}

export function sortCustomersList(items: any[], sortKey?: string): any[] {
  if (!items || items.length <= 1) return items || [];
  const list = [...items];

  if (sortKey === 'next_followup_asc' || sortKey === 'next_followup_date') {
    return list.sort((a, b) => {
      const aTime = a.next_followup_date ? new Date(a.next_followup_date).getTime() : NaN;
      const bTime = b.next_followup_date ? new Date(b.next_followup_date).getTime() : NaN;
      const aValid = !isNaN(aTime);
      const bValid = !isNaN(bTime);
      if (!aValid && !bValid) return 0;
      if (!aValid) return 1;
      if (!bValid) return -1;

      // Chronological ascending: most overdue (oldest past) -> less overdue -> today -> future
      return aTime - bTime;
    });
  }

  if (sortKey === 'next_followup_desc' || sortKey === '-next_followup_date') {
    return list.sort((a, b) => {
      const aTime = a.next_followup_date ? new Date(a.next_followup_date).getTime() : NaN;
      const bTime = b.next_followup_date ? new Date(b.next_followup_date).getTime() : NaN;
      const aValid = !isNaN(aTime);
      const bValid = !isNaN(bTime);
      if (!aValid && !bValid) return 0;
      if (!aValid) return 1;
      if (!bValid) return -1;

      // Chronological descending: furthest future -> today -> least overdue -> most overdue
      return bTime - aTime;
    });
  }

  if (sortKey === 'company_name_asc') {
    return list.sort((a, b) => (a.company_name || '').localeCompare(b.company_name || '', 'fa'));
  }

  if (sortKey === 'deadline_asc') {
    return list.sort((a, b) => {
      if (!a.assignment_deadline && !b.assignment_deadline) return 0;
      if (!a.assignment_deadline) return 1;
      if (!b.assignment_deadline) return -1;
      return new Date(a.assignment_deadline).getTime() - new Date(b.assignment_deadline).getTime();
    });
  }

  // Default: date_created_desc
  return list.sort(
    (a, b) => new Date(b.date_created || 0).getTime() - new Date(a.date_created || 0).getTime()
  );
}

function isCustomerUnclaimedFreePool(c: any): boolean {
  if (!c) return false;
  if (c.status === 'لیست سیاه') return false;
  if (c.never_expires) return false;
  const isUnassigned = !c.assigned_marketer_id || c.assigned_marketer_name === 'تخصیص نیافته';
  if (isUnassigned) return true;
  if (c.assignment_deadline) {
    const deadlineMs = new Date(c.assignment_deadline).getTime();
    if (!isNaN(deadlineMs)) {
      return Date.now() > deadlineMs;
    }
  }
  return Boolean(c.is_expired);
}

function isRawPhoneLikeText(val?: string | null): boolean {
  if (!val) return false;
  const digits = String(val)
    .replace(/[۰-۹]/g, (d) => String('۰۱۲۳۴۵۶۷۸۹'.indexOf(d)))
    .replace(/[٠-٩]/g, (d) => String('٠١٢٣٤٥٦٧٨٩'.indexOf(d)))
    .replace(/[\s\-+()]/g, '');
  return /^((0098|98)?0?9\d{9}|0\d{2,3}\d{7,8})$/.test(digits);
}

function maskFreeCustomerContacts(c: any): any {
  if (!c) return c;
  const hasItems = (arr: any) => Array.isArray(arr) && arr.length > 0;
  const masked: any = {
    ...c,
    mobile_numbers: hasItems(c.mobile_numbers) ? ['09•••••••••'] : [],
    landline_numbers: hasItems(c.landline_numbers) ? ['0••••••••••'] : [],
    manager_phones: hasItems(c.manager_phones) ? ['09•••••••••'] : [],
    negotiator_phones: hasItems(c.negotiator_phones) ? ['09•••••••••'] : [],
    telegram_phone: c.telegram_phone ? '09•••••••••' : null,
    telegram_ids: hasItems(c.telegram_ids) ? ['@••••••••'] : [],
    instagram_ids: hasItems(c.instagram_ids) ? ['@••••••••'] : [],
    emails: hasItems(c.emails) ? ['•••@••••.•••'] : [],
    websites: hasItems(c.websites) ? ['••••••.••'] : [],
    contacts_masked: true,
  };

  if (isRawPhoneLikeText(c.company_name)) {
    masked.company_name = 'مشتری آزاد (شماره مخفی)';
  }
  if (isRawPhoneLikeText(c.manager_name)) {
    masked.manager_name = 'مدیر (شماره مخفی)';
  }
  if (isRawPhoneLikeText(c.negotiator_name)) {
    masked.negotiator_name = 'طرف مذاکره (شماره مخفی)';
  }
  if (Array.isArray(c.contacts)) {
    masked.contacts = c.contacts.map((ct: any) => ({
      ...ct,
      value: '••••••••••',
      normalized_value: '',
    }));
  }
  if (Array.isArray(c.reports)) {
    masked.reports = c.reports.map((rep: any) => ({
      ...rep,
      negotiation_phone: rep?.negotiation_phone ? '09•••••••••' : '',
    }));
  }

  return masked;
}

router.get('/', async (req: Request, res: Response) => {
  const { search, status, marketer_id, expired_only, page, limit, free_only, all, sort, followup_filter } = req.query;
  const { userId, personnelId, isAdmin, userName, tenantId, canViewAllCustomers } = getRequestUser(req);

  const isUnlimited = all === 'true' || limit === 'all' || limit === '20000';
  const reqLimit = isUnlimited ? 500 : limit ? Math.min(Math.max(1, parseInt(String(limit), 10)), 500) : 25;
  const reqPage = page ? Math.max(1, parseInt(String(page), 10)) : 1;
  const isFreeOnly = free_only === 'true';
  const sortKey = typeof sort === 'string' && sort.trim() ? sort.trim() : 'next_followup_asc';

  const startOfToday = new Date();
  startOfToday.setHours(0, 0, 0, 0);
  const startOfTodayIso = startOfToday.toISOString();

  const endOfToday = new Date();
  endOfToday.setHours(23, 59, 59, 999);
  const endOfTodayIso = endOfToday.toISOString();

  const nowIso = new Date().toISOString();
  const in3DaysIso = new Date(Date.now() + 3 * 86400000).toISOString();
  const in7DaysIso = new Date(Date.now() + 7 * 86400000).toISOString();

  if (!isAdmin && !canViewAllCustomers && !userId && !personnelId && !isFreeOnly) {
    return res.json({
      data: [],
      meta: { filter_count: 0, total_count: 0, page: reqPage, limit: reqLimit, total_pages: 1 },
    });
  }

  if (isUnlimited) {
    const cachedList = await ensureCustomersCache().catch(() => customersData);
    updateExpirationFlags();
    let list = cachedList.map((c) => computeCustomerExpiration(c));
    if (tenantId && tenantId !== 'all') {
      list = list.filter((c) => matchesTenant(c.tenant_id, tenantId));
    }
    if (!isAdmin && !canViewAllCustomers && (userId || personnelId) && !isFreeOnly) {
      list = list.filter(
        (c) =>
          c.assigned_marketer_id === personnelId ||
          c.assigned_marketer_id === userId ||
          (userName && c.assigned_marketer_name === userName)
      );
    }
    if (search && typeof search === 'string' && search.trim()) {
      list = list.filter((c) => matchesCustomerSearch(c, search));
    }
    if (status && status !== 'همه') {
      list = list.filter((c) => c.status === status);
    }
    if (marketer_id && marketer_id !== 'همه') {
      list = list.filter((c) => c.assigned_marketer_id === marketer_id);
    }
    if (expired_only === 'true') {
      list = list.filter((c) => Boolean(c.is_expired) && !c.never_expires && c.status !== 'لیست سیاه');
    }
    if (isFreeOnly) {
      list = list.filter(
        (c) => !c.never_expires && c.status !== 'لیست سیاه' && (!c.assigned_marketer_id || c.is_expired)
      );
    }
    if (followup_filter && followup_filter !== 'همه' && followup_filter !== 'all') {
      const ff = String(followup_filter);
      const startTodayMs = startOfToday.getTime();
      const endTodayMs = endOfToday.getTime();
      const nowMs = Date.now();

      list = list.filter((c) => {
        if (!c.next_followup_date) return ff === 'no_followup';
        const fTime = new Date(c.next_followup_date).getTime();
        if (isNaN(fTime)) return ff === 'no_followup';

        if (ff === 'active') return fTime >= startTodayMs;
        if (ff === 'today') return fTime >= startTodayMs && fTime <= endTodayMs;
        if (ff === 'due_3_days') return fTime >= nowMs && fTime <= nowMs + 3 * 86400000;
        if (ff === 'due_7_days') return fTime >= nowMs && fTime <= nowMs + 7 * 86400000;
        if (ff === 'overdue') return fTime < startTodayMs;
        if (ff === 'no_followup') return false;
        return true;
      });
    }

    if (isUnlimited && list.length > reqLimit) {
      list = list.slice(0, reqLimit);
    }
    list = await enrichCustomersWithLatestReportFollowup(list);
    list = sortCustomersList(list, sortKey);
    if (isFreeOnly && !isAdmin) {
      list = list.map(maskFreeCustomerContacts);
    }
    return res.json(list);
  }

  if (directusUrl && directusAdminToken) {
    // Unified Persian-aware search path: guarantees 100% parity with GlobalSearch
    // (handles آ/ا, ی/ي, ک/ك, ZWNJ, space-collapsed names like محمدآبادی/محمد آبادی, Persian digits, marketer names & contacts)
    if (search && typeof search === 'string' && search.trim()) {
      try {
        const cleanSearch = search.trim();
        const persianDigits = '۰۱۲۳۴۵۶۷۸۹';
        const arabicDigits = '٠١٢٣٤٥٦٧٨٩';
        const digits = cleanSearch
          .replace(/[۰-۹]/g, (w) => persianDigits.indexOf(w).toString())
          .replace(/[٠-٩]/g, (w) => arabicDigits.indexOf(w).toString())
          .replace(/[^\d]/g, '');
        const persianVariant = cleanSearch.replace(/ي/g, 'ی').replace(/ك/g, 'ک');
        const arabicVariant = cleanSearch.replace(/ی/g, 'ي').replace(/ک/g, 'ك');
        const searchVariants = Array.from(new Set([cleanSearch, persianVariant, arabicVariant].filter(Boolean)));

        const contactOrFilters: string[] = [];
        let cOrIdx = 0;
        for (const sv of searchVariants) {
          contactOrFilters.push(`filter[_or][${cOrIdx++}][value][_icontains]=${encodeURIComponent(sv)}`);
          contactOrFilters.push(`filter[_or][${cOrIdx++}][normalized_value][_icontains]=${encodeURIComponent(sv)}`);
          contactOrFilters.push(`filter[_or][${cOrIdx++}][contact_name][_icontains]=${encodeURIComponent(sv)}`);
        }
        if (digits.length >= 3) {
          contactOrFilters.push(`filter[_or][${cOrIdx++}][value][_icontains]=${encodeURIComponent(digits)}`);
          contactOrFilters.push(`filter[_or][${cOrIdx++}][normalized_value][_icontains]=${encodeURIComponent(digits)}`);
        }

        const [cachedAll, contactsRes] = await Promise.all([
          ensureCustomersCache().catch(() => null),
          directusFetch(`/items/customer_contacts?${contactOrFilters.join('&')}&fields=customer_id&limit=500`).catch(
            () => null
          ),
        ]);

        if (Array.isArray(cachedAll) && cachedAll.length > 0) {
          const contactMatchedIdSet = new Set<string>(
            (contactsRes?.data && Array.isArray(contactsRes.data) ? contactsRes.data : [])
              .map((ct: any) => (typeof ct.customer_id === 'object' ? ct.customer_id?.id : ct.customer_id))
              .filter(Boolean)
              .map(String)
          );

          let list = cachedAll.map((c: any) => computeCustomerExpiration(c));

          if (tenantId && tenantId !== 'all') {
            list = list.filter((c: any) => matchesTenant(c.tenant_id, tenantId));
          }

          if (!isAdmin && !canViewAllCustomers && (userId || personnelId || userName) && !isFreeOnly) {
            const cleanPId = personnelId ? String(personnelId).trim().toLowerCase() : '';
            const rawUid = cleanPId.replace(/^p-/, '');
            const cleanUId = userId ? String(userId).trim().toLowerCase() : '';
            const normUserName = normalizePersianString(userName);

            list = list.filter((c: any) => {
              const cId = c.assigned_marketer_id ? String(c.assigned_marketer_id).trim().toLowerCase() : '';
              if (cleanPId && (cId === cleanPId || cId === rawUid || cId === `p-${rawUid}`)) return true;
              if (cleanUId && (cId === cleanUId || cId === rawUid || cId === `p-${rawUid}`)) return true;
              const cNameNorm = normalizePersianString(c.assigned_marketer_name);
              if (normUserName && cNameNorm && (cNameNorm === normUserName || cNameNorm.includes(normUserName))) {
                return true;
              }
              return false;
            });
          }

          if (status && status !== 'همه') {
            const normSt = (v: any) => {
              const s = String(v || '').trim();
              return s === 'قرارداد / فاکتور' || s === 'قرارداد/فاکتور' ? 'قرارداد' : s;
            };
            const targetSt = normSt(status);
            list = list.filter((c: any) => normSt(c.status) === targetSt);
          }

          if (marketer_id && marketer_id !== 'همه') {
            const targetM = String(marketer_id).trim().toLowerCase();
            const rawTargetM = targetM.replace(/^p-/, '');
            list = list.filter((c: any) => {
              const cM = String(c.assigned_marketer_id || '').trim().toLowerCase();
              return cM === targetM || cM === rawTargetM || cM === `p-${rawTargetM}`;
            });
          }

          if (expired_only === 'true') {
            list = list.filter((c: any) => Boolean(c.is_expired) && !c.never_expires && c.status !== 'لیست سیاه');
          }

          if (isFreeOnly) {
            list = list.filter(
              (c: any) =>
                !c.never_expires &&
                c.status !== 'لیست سیاه' &&
                (!c.assigned_marketer_id || c.is_expired)
            );
          }

          list = list.filter(
            (c: any) => contactMatchedIdSet.has(String(c.id)) || matchesCustomerSearch(c, cleanSearch)
          );

          if (followup_filter && followup_filter !== 'همه' && followup_filter !== 'all') {
            const ff = String(followup_filter);
            const startTodayMs = startOfToday.getTime();
            const endTodayMs = endOfToday.getTime();
            const nowMs = Date.now();

            list = list.filter((c: any) => {
              if (!c.next_followup_date) return ff === 'no_followup';
              const fTime = new Date(c.next_followup_date).getTime();
              if (isNaN(fTime)) return ff === 'no_followup';

              if (ff === 'active') return fTime >= startTodayMs;
              if (ff === 'today') return fTime >= startTodayMs && fTime <= endTodayMs;
              if (ff === 'due_3_days') return fTime >= nowMs && fTime <= nowMs + 3 * 86400000;
              if (ff === 'due_7_days') return fTime >= nowMs && fTime <= nowMs + 7 * 86400000;
              if (ff === 'overdue') return fTime < startTodayMs;
              if (ff === 'no_followup') return false;
              return true;
            });
          }

          list = sortCustomersList(list, sortKey);

          const filterCount = list.length;
          const totalPages = Math.max(1, Math.ceil(filterCount / reqLimit));
          const startIndex = (reqPage - 1) * reqLimit;
          let pagedItems = list.slice(startIndex, startIndex + reqLimit);

          pagedItems = await enrichCustomersWithLatestReportFollowup(pagedItems);
          pagedItems = sortCustomersList(pagedItems, sortKey);
          if (isFreeOnly && !isAdmin) {
            pagedItems = pagedItems.map(maskFreeCustomerContacts);
          }

          res.setHeader('X-Total-Count', String(filterCount));
          res.setHeader('X-Filter-Count', String(filterCount));
          res.setHeader('X-Page', String(reqPage));
          res.setHeader('X-Limit', String(reqLimit));

          if (isUnlimited) {
            return res.json(pagedItems);
          }

          return res.json({
            data: pagedItems,
            meta: {
              filter_count: filterCount,
              total_count: filterCount,
              page: reqPage,
              limit: reqLimit,
              total_pages: totalPages,
            },
          });
        }
      } catch (searchErr: any) {
        console.warn('Unified customer search cache fallback to Directus query:', searchErr?.message || searchErr);
      }
    }

    try {
      const isFollowupSort =
        sortKey === 'next_followup_asc' ||
        sortKey === 'next_followup_date' ||
        sortKey === 'next_followup_desc' ||
        sortKey === '-next_followup_date';
      const isAllFollowups = !followup_filter || followup_filter === 'همه' || followup_filter === 'all';

      let dSort = '-date_created';
      if (sortKey === 'next_followup_asc' || sortKey === 'next_followup_date') dSort = 'next_followup_date';
      else if (sortKey === 'next_followup_desc' || sortKey === '-next_followup_date') dSort = '-next_followup_date';
      else if (sortKey === 'company_name_asc') dSort = 'company_name';
      else if (sortKey === 'deadline_asc') dSort = 'assignment_deadline';
      else if (sortKey === 'date_updated_desc' || sortKey === '-date_updated') dSort = '-date_updated';

      const fieldsQuery = `&fields=id,company_name,business_type,province,city,manager_name,manager_phones,negotiator_name,negotiator_phones,mobile_numbers,landline_numbers,telegram_phone,telegram_ids,instagram_ids,emails,websites,next_followup_date,assigned_marketer_id,assigned_marketer_name,assignment_deadline,status,is_expired,claimed_from_pool,date_created,date_updated,tenant_id`;

      let filterQuery = '';
      let andIdx = 0;

      // Tenant filter (apply cleanly for all specific tenants including primary org)
      const tenantFilter = buildDirectusTenantFilter(tenantId, andIdx);
      if (tenantFilter.consumed) {
        filterQuery += tenantFilter.clause;
        andIdx++;
      }

      // Marketer scoping
      if (!isAdmin && !canViewAllCustomers && !isFreeOnly) {
        const cleanPId = personnelId ? String(personnelId).trim().toLowerCase() : '';
        const rawUid = cleanPId.replace(/^p-/, '');
        const cleanUId = userId ? String(userId).trim().toLowerCase() : '';
        const normUserName = userName ? userName.trim() : '';

        let mOrIdx = 0;
        if (cleanPId) {
          filterQuery += `&filter[_and][${andIdx}][_or][${mOrIdx++}][assigned_marketer_id][_eq]=${encodeURIComponent(cleanPId)}`;
          if (rawUid && rawUid !== cleanPId) {
            filterQuery += `&filter[_and][${andIdx}][_or][${mOrIdx++}][assigned_marketer_id][_eq]=${encodeURIComponent(rawUid)}`;
            filterQuery += `&filter[_and][${andIdx}][_or][${mOrIdx++}][assigned_marketer_id][_eq]=${encodeURIComponent('p-' + rawUid)}`;
          }
        }
        if (cleanUId && cleanUId !== cleanPId && cleanUId !== rawUid) {
          filterQuery += `&filter[_and][${andIdx}][_or][${mOrIdx++}][assigned_marketer_id][_eq]=${encodeURIComponent(cleanUId)}`;
        }
        if (normUserName) {
          filterQuery += `&filter[_and][${andIdx}][_or][${mOrIdx++}][assigned_marketer_name][_icontains]=${encodeURIComponent(normUserName)}`;
        }
        andIdx++;
      }

      if (status && status !== 'همه') {
        filterQuery += `&filter[_and][${andIdx++}][status][_eq]=${encodeURIComponent(String(status))}`;
      }
      if (marketer_id && marketer_id !== 'همه') {
        filterQuery += `&filter[_and][${andIdx++}][assigned_marketer_id][_eq]=${encodeURIComponent(String(marketer_id))}`;
      }
      const neverExpIds = getNeverExpiringPersonnelIds();
      const blacklistedEncoded = encodeURIComponent('لیست سیاه');
      if (expired_only === 'true') {
        filterQuery += `&filter[_and][${andIdx++}][status][_neq]=${blacklistedEncoded}`;
        filterQuery +=
          `&filter[_and][${andIdx}][_or][0][_and][0][assignment_deadline][_nnull]=true` +
          `&filter[_and][${andIdx}][_or][0][_and][1][assignment_deadline][_lt]=${encodeURIComponent(nowIso)}` +
          `&filter[_and][${andIdx}][_or][1][_and][0][assignment_deadline][_null]=true` +
          `&filter[_and][${andIdx}][_or][1][_and][1][is_expired][_eq]=true`;
        andIdx++;
        if (neverExpIds.length > 0) {
          filterQuery += `&filter[_and][${andIdx}][_or][0][assigned_marketer_id][_null]=true&filter[_and][${andIdx}][_or][1][assigned_marketer_id][_nin]=${encodeURIComponent(neverExpIds.join(','))}`;
          andIdx++;
        }
      }
      if (isFreeOnly) {
        filterQuery += `&filter[_and][${andIdx++}][status][_neq]=${blacklistedEncoded}`;
        filterQuery +=
          `&filter[_and][${andIdx}][_or][0][assigned_marketer_id][_null]=true` +
          `&filter[_and][${andIdx}][_or][1][_and][0][assignment_deadline][_nnull]=true` +
          `&filter[_and][${andIdx}][_or][1][_and][1][assignment_deadline][_lt]=${encodeURIComponent(nowIso)}` +
          `&filter[_and][${andIdx}][_or][2][_and][0][assignment_deadline][_null]=true` +
          `&filter[_and][${andIdx}][_or][2][_and][1][is_expired][_eq]=true`;
        andIdx++;
        if (neverExpIds.length > 0) {
          filterQuery += `&filter[_and][${andIdx}][_or][0][assigned_marketer_id][_null]=true&filter[_and][${andIdx}][_or][1][assigned_marketer_id][_nin]=${encodeURIComponent(neverExpIds.join(','))}`;
          andIdx++;
        }
      }

      if (!isAllFollowups) {
        const ff = String(followup_filter);
        if (ff === 'active') {
          filterQuery += `&filter[_and][${andIdx++}][next_followup_date][_gte]=${encodeURIComponent(startOfTodayIso)}`;
        } else if (ff === 'today') {
          filterQuery += `&filter[_and][${andIdx}][next_followup_date][_gte]=${encodeURIComponent(startOfTodayIso)}&filter[_and][${andIdx}][next_followup_date][_lte]=${encodeURIComponent(endOfTodayIso)}`;
          andIdx++;
        } else if (ff === 'due_3_days') {
          filterQuery += `&filter[_and][${andIdx}][next_followup_date][_gte]=${encodeURIComponent(nowIso)}&filter[_and][${andIdx}][next_followup_date][_lte]=${encodeURIComponent(in3DaysIso)}`;
          andIdx++;
        } else if (ff === 'due_7_days') {
          filterQuery += `&filter[_and][${andIdx}][next_followup_date][_gte]=${encodeURIComponent(nowIso)}&filter[_and][${andIdx}][next_followup_date][_lte]=${encodeURIComponent(in7DaysIso)}`;
          andIdx++;
        } else if (ff === 'overdue') {
          filterQuery += `&filter[_and][${andIdx}][next_followup_date][_nnull]=true&filter[_and][${andIdx}][next_followup_date][_lt]=${encodeURIComponent(startOfTodayIso)}`;
          andIdx++;
        } else if (ff === 'no_followup') {
          filterQuery += `&filter[_and][${andIdx++}][next_followup_date][_null]=true`;
        }
      }

      // Contact matching for phone numbers if search query is provided (fallback path)
      let contactMatchedCustomerIds: string[] = [];
      if (search && typeof search === 'string' && search.trim()) {
        const cleanSearch = search.trim();
        const digits = cleanSearch.replace(/[^\d]/g, '');
        const persianVariant = cleanSearch.replace(/ي/g, 'ی').replace(/ك/g, 'ک');
        const arabicVariant = cleanSearch.replace(/ی/g, 'ي').replace(/ک/g, 'ك');
        const searchVariants = Array.from(new Set([cleanSearch, persianVariant, arabicVariant].filter(Boolean)));

        try {
          const contactOrFilters: string[] = [];
          let cOrIdx = 0;
          for (const sv of searchVariants) {
            contactOrFilters.push(`filter[_or][${cOrIdx++}][value][_icontains]=${encodeURIComponent(sv)}`);
            contactOrFilters.push(`filter[_or][${cOrIdx++}][normalized_value][_icontains]=${encodeURIComponent(sv)}`);
            contactOrFilters.push(`filter[_or][${cOrIdx++}][contact_name][_icontains]=${encodeURIComponent(sv)}`);
          }
          if (digits.length >= 3) {
            contactOrFilters.push(`filter[_or][${cOrIdx++}][value][_icontains]=${encodeURIComponent(digits)}`);
            contactOrFilters.push(`filter[_or][${cOrIdx++}][normalized_value][_icontains]=${encodeURIComponent(digits)}`);
          }
          const cRes = await directusFetch(
            `/items/customer_contacts?${contactOrFilters.join('&')}&fields=customer_id&limit=100`
          ).catch(() => null);
          if (cRes?.data && Array.isArray(cRes.data)) {
            contactMatchedCustomerIds = cRes.data
              .map((ct: any) => (typeof ct.customer_id === 'object' ? ct.customer_id?.id : ct.customer_id))
              .filter(Boolean);
          }
        } catch {}

        let sOrIdx = 0;
        for (const s of searchVariants) {
          filterQuery += `&filter[_and][${andIdx}][_or][${sOrIdx++}][company_name][_icontains]=${encodeURIComponent(s)}`;
          filterQuery += `&filter[_and][${andIdx}][_or][${sOrIdx++}][manager_name][_icontains]=${encodeURIComponent(s)}`;
          filterQuery += `&filter[_and][${andIdx}][_or][${sOrIdx++}][negotiator_name][_icontains]=${encodeURIComponent(s)}`;
          filterQuery += `&filter[_and][${andIdx}][_or][${sOrIdx++}][city][_icontains]=${encodeURIComponent(s)}`;
          filterQuery += `&filter[_and][${andIdx}][_or][${sOrIdx++}][business_type][_icontains]=${encodeURIComponent(s)}`;
        }
        filterQuery += `&filter[_and][${andIdx}][_or][${sOrIdx++}][telegram_phone][_icontains]=${encodeURIComponent(cleanSearch)}`;

        if (contactMatchedCustomerIds.length > 0) {
          filterQuery += `&filter[_and][${andIdx}][_or][${sOrIdx++}][id][_in]=${encodeURIComponent(
            contactMatchedCustomerIds.slice(0, 80).join(',')
          )}`;
        }
        andIdx++;
      }

      let resData: any = null;

      if (isFollowupSort && isAllFollowups) {
        // Partition dated vs undated records so NULL next_followup_date items ALWAYS appear last
        // across all pages regardless of database NULL ordering (Postgres DESC NULLS FIRST / MySQL ASC NULLS FIRST)
        const offset = (reqPage - 1) * reqLimit;
        const nonNullFilter = `${filterQuery}&filter[_and][${andIdx}][next_followup_date][_nnull]=true`;
        const nullFilter = `${filterQuery}&filter[_and][${andIdx}][next_followup_date][_null]=true`;

        const [nonNullRes, nullMetaRes] = await Promise.all([
          directusFetch(
            `/items/customers?offset=${offset}&limit=${reqLimit}&meta=*&sort=${encodeURIComponent(dSort)}${fieldsQuery}${nonNullFilter}`,
            {},
            1
          ).catch(() => null),
          directusFetch(`/items/customers?limit=1&meta=*&fields=id${nullFilter}`, {}, 1).catch(() => null),
        ]);

        if (nonNullRes && Array.isArray(nonNullRes.data)) {
          const nonNullItems = nonNullRes.data;
          const nonNullCount = Number(nonNullRes.meta?.filter_count ?? nonNullItems.length);
          const nullCount = Number(nullMetaRes?.meta?.filter_count ?? 0);
          let combinedItems = [...nonNullItems];

          if (combinedItems.length < reqLimit && nullCount > 0) {
            const neededNulls = reqLimit - combinedItems.length;
            const nullOffset = Math.max(0, offset - nonNullCount);
            const nullItemsRes = await directusFetch(
              `/items/customers?offset=${nullOffset}&limit=${neededNulls}&sort=-date_created${fieldsQuery}${nullFilter}`,
              {},
              1
            ).catch(() => null);
            if (nullItemsRes?.data && Array.isArray(nullItemsRes.data)) {
              combinedItems = [...combinedItems, ...nullItemsRes.data];
            }
          }

          resData = {
            data: combinedItems,
            meta: {
              filter_count: nonNullCount + nullCount,
              total_count: nonNullRes.meta?.total_count ?? nonNullCount + nullCount,
            },
          };
        }
      } else {
        const directusPath = `/items/customers?page=${reqPage}&limit=${reqLimit}&meta=*&sort=${encodeURIComponent(dSort)}${fieldsQuery}${filterQuery}`;
        resData = await directusFetch(directusPath, {}, 1).catch(() => null);
      }

      if (resData && Array.isArray(resData.data)) {
        let items = resData.data.map((c: any) => computeCustomerExpiration(c));

        if (tenantId && tenantId !== 'all') {
          items = items.filter((c: any) => matchesTenant(c.tenant_id, tenantId));
        }

        if (!isAdmin && !canViewAllCustomers && (userId || personnelId || userName) && !isFreeOnly) {
          const cleanPId = personnelId ? String(personnelId).trim().toLowerCase() : '';
          const rawUid = cleanPId.replace(/^p-/, '');
          const cleanUId = userId ? String(userId).trim().toLowerCase() : '';
          const normUserName = normalizePersianString(userName);

          items = items.filter((c: any) => {
            const cId = c.assigned_marketer_id ? String(c.assigned_marketer_id).trim().toLowerCase() : '';
            if (cleanPId && (cId === cleanPId || cId === rawUid || cId === `p-${rawUid}`)) return true;
            if (cleanUId && (cId === cleanUId || cId === rawUid || cId === `p-${rawUid}`)) return true;
            const cNameNorm = normalizePersianString(c.assigned_marketer_name);
            if (normUserName && cNameNorm && (cNameNorm === normUserName || cNameNorm.includes(normUserName)))
              return true;
            return false;
          });
        }

        if (expired_only === 'true') {
          items = items.filter((c: any) => Boolean(c.is_expired) && !c.never_expires && c.status !== 'لیست سیاه');
        }
        if (isFreeOnly) {
          items = items.filter(
            (c: any) =>
              !c.never_expires &&
              c.status !== 'لیست سیاه' &&
              (!c.assigned_marketer_id || c.is_expired)
          );
        }

        if (search && typeof search === 'string' && search.trim()) {
          const contactMatchedIdSet = new Set(contactMatchedCustomerIds.map(String));
          items = items.filter(
            (c: any) => contactMatchedIdSet.has(String(c.id)) || matchesCustomerSearch(c, search)
          );
        }

        items = await enrichCustomersWithLatestReportFollowup(items);
        items = sortCustomersList(items, sortKey);
        if (isFreeOnly && !isAdmin) {
          items = items.map(maskFreeCustomerContacts);
        }

        const filterCount = resData.meta?.filter_count ?? items.length;
        const totalCount = resData.meta?.total_count ?? filterCount;
        const totalPages = Math.max(1, Math.ceil(filterCount / reqLimit));

        res.setHeader('X-Total-Count', String(totalCount));
        res.setHeader('X-Filter-Count', String(filterCount));
        res.setHeader('X-Page', String(reqPage));
        res.setHeader('X-Limit', String(reqLimit));

        if (isUnlimited) {
          return res.json(items);
        }

        return res.json({
          data: items,
          meta: {
            filter_count: filterCount,
            total_count: totalCount,
            page: reqPage,
            limit: reqLimit,
            total_pages: totalPages,
          },
        });
      }
    } catch (e: any) {
      console.warn('Directus customer query fallback to in-memory store:', e.message);
    }
  }

  updateExpirationFlags();
  let list = customersData.map((c) => computeCustomerExpiration(c));
  if (tenantId && tenantId !== 'all') {
    list = list.filter((c) => matchesTenant(c.tenant_id, tenantId));
  }
  if (!isAdmin && !canViewAllCustomers && (userId || personnelId) && !isFreeOnly) {
    list = list.filter(
      (c) =>
        c.assigned_marketer_id === personnelId ||
        c.assigned_marketer_id === userId ||
        (userName && c.assigned_marketer_name === userName)
    );
  }

  if (search && typeof search === 'string' && search.trim()) {
    list = list.filter((c) => matchesCustomerSearch(c, search));
  }
  if (status && status !== 'همه') {
    list = list.filter((c) => c.status === status);
  }
  if (marketer_id && marketer_id !== 'همه') {
    list = list.filter((c) => c.assigned_marketer_id === marketer_id);
  }
  if (expired_only === 'true') {
    list = list.filter((c) => Boolean(c.is_expired) && !c.never_expires && c.status !== 'لیست سیاه');
  }
  if (isFreeOnly) {
    list = list.filter(
      (c) => !c.never_expires && c.status !== 'لیست سیاه' && (!c.assigned_marketer_id || c.is_expired)
    );
  }
  list = await enrichCustomersWithLatestReportFollowup(list);

  if (followup_filter && followup_filter !== 'همه' && followup_filter !== 'all') {
    const ff = String(followup_filter);
    const startTodayMs = startOfToday.getTime();
    const endTodayMs = endOfToday.getTime();
    const nowMs = Date.now();

    list = list.filter((c) => {
      if (!c.next_followup_date) return ff === 'no_followup';
      const fTime = new Date(c.next_followup_date).getTime();
      if (isNaN(fTime)) return ff === 'no_followup';

      if (ff === 'active') return fTime >= startTodayMs;
      if (ff === 'today') return fTime >= startTodayMs && fTime <= endTodayMs;
      if (ff === 'due_3_days') return fTime >= nowMs && fTime <= nowMs + 3 * 86400000;
      if (ff === 'due_7_days') return fTime >= nowMs && fTime <= nowMs + 7 * 86400000;
      if (ff === 'overdue') return fTime < startTodayMs;
      if (ff === 'no_followup') return false;
      return true;
    });
  }

  list = sortCustomersList(list, sortKey);

  const totalCount = list.length;
  const totalPages = Math.max(1, Math.ceil(totalCount / reqLimit));
  const startIndex = (reqPage - 1) * reqLimit;
  let paginatedList = list.slice(startIndex, startIndex + reqLimit);
  if (isFreeOnly && !isAdmin) {
    paginatedList = paginatedList.map(maskFreeCustomerContacts);
  }

  res.json({
    data: paginatedList,
    meta: {
      filter_count: totalCount,
      total_count: totalCount,
      page: reqPage,
      limit: reqLimit,
      total_pages: totalPages,
    },
  });
});

// GET /api/customers/:id - Fetch single customer with full details, reports and contacts
router.get('/:id', async (req: Request, res: Response) => {
  const { id } = req.params;
  const { isAdmin } = getRequestUser(req);
  const targetId = String(id || '').trim();
  if (!targetId) {
    return res.status(400).json({ error: 'Invalid customer id' });
  }

  const normalizeStrArrayField = (val: any): string[] => {
    if (Array.isArray(val)) return val.map((v) => String(v ?? '').trim()).filter(Boolean);
    if (typeof val === 'string') {
      const s = val.trim();
      if (!s) return [];
      if (s.startsWith('[')) {
        try {
          const parsed = JSON.parse(s);
          if (Array.isArray(parsed)) return parsed.map((v) => String(v ?? '').trim()).filter(Boolean);
        } catch {}
      }
      return [s];
    }
    return [];
  };

  const normalizeCustomerFields = (raw: any) => ({
    ...raw,
    id: String(raw.id),
    mobile_numbers: normalizeStrArrayField(raw.mobile_numbers),
    landline_numbers: normalizeStrArrayField(raw.landline_numbers),
    manager_phones: normalizeStrArrayField(raw.manager_phones),
    negotiator_phones: normalizeStrArrayField(raw.negotiator_phones),
    telegram_ids: normalizeStrArrayField(raw.telegram_ids),
    instagram_ids: normalizeStrArrayField(raw.instagram_ids),
    emails: normalizeStrArrayField(raw.emails),
    websites: normalizeStrArrayField(raw.websites),
  });

  const matchesCustomerId = (r: any): boolean => {
    if (!r) return false;
    if (typeof r.customer_id === 'object' && r.customer_id !== null) {
      return String(r.customer_id.id ?? '') === targetId;
    }
    return String(r.customer_id ?? '') === targetId;
  };

  if (directusUrl && directusAdminToken) {
    try {
      const fetchCust = () =>
        directusFetch(`/items/customers/${encodeURIComponent(targetId)}`).catch(() => null);
      const fetchReps = () =>
        directusFetch(
          `/items/customer_reports?filter[customer_id][_eq]=${encodeURIComponent(targetId)}&sort=-date_created&limit=-1`
        ).catch(() => null);
      const fetchContacts = () =>
        directusFetch(
          `/items/customer_contacts?filter[customer_id][_eq]=${encodeURIComponent(targetId)}&limit=-1`
        ).catch(() => null);

      let [custRes, reportsRes, contactsRes] = await Promise.all([
        fetchCust(),
        fetchReps(),
        fetchContacts(),
      ]);

      // Single quick retry on transient Directus timeout/error for any failed sub-request
      if (!custRes?.data || !reportsRes?.data) {
        await new Promise((r) => setTimeout(r, 220));
        const [retryCust, retryReps] = await Promise.all([
          !custRes?.data ? fetchCust() : Promise.resolve(custRes),
          !reportsRes?.data ? fetchReps() : Promise.resolve(reportsRes),
        ]);
        if (retryCust?.data) custRes = retryCust;
        if (retryReps?.data) reportsRes = retryReps;
      }

      // Fallback to warm customers cache if direct fetch still missed transiently
      let rawCustData = custRes?.data || null;
      if (!rawCustData) {
        const cachedCustomers = await ensureCustomersCache().catch(() => []);
        rawCustData =
          (Array.isArray(cachedCustomers) ? cachedCustomers : []).find(
            (c: any) => String(c?.id) === targetId
          ) || null;
      }

      if (rawCustData) {
        const cust = computeCustomerExpiration(normalizeCustomerFields(rawCustData));
        let customerReports =
          reportsRes?.data && Array.isArray(reportsRes.data) ? reportsRes.data : [];
        const customerContacts =
          contactsRes?.data && Array.isArray(contactsRes.data) ? contactsRes.data : [];

        // If Directus reports query failed or returned empty, verify against warm reports cache + in-memory store
        if (customerReports.length === 0) {
          const warmReports = await ensureReportsCache().catch(() => []);
          const fromWarm = (Array.isArray(warmReports) ? warmReports : []).filter(matchesCustomerId);
          if (fromWarm.length > 0) {
            customerReports = fromWarm;
          } else {
            const fromMem = reportsData.filter(matchesCustomerId);
            if (fromMem.length > 0) customerReports = fromMem;
          }
        }

        // Normalize customer_id on reports to plain string ID
        customerReports = customerReports.map((r: any) => ({
          ...r,
          id: String(r.id),
          customer_id: targetId,
        }));

        if (customerReports.length > 0) {
          customerReports.sort(
            (a: any, b: any) =>
              new Date(b.date_created || 0).getTime() - new Date(a.date_created || 0).getTime()
          );
          const latestFollowup = customerReports[0].next_followup_date || null;
          cust.next_followup_date = latestFollowup;

          const currentCustFollowup = rawCustData.next_followup_date
            ? new Date(rawCustData.next_followup_date).toISOString()
            : null;
          const targetFollowupIso = latestFollowup ? new Date(latestFollowup).toISOString() : null;

          if (currentCustFollowup !== targetFollowupIso) {
            directusFetch(`/items/customers/${encodeURIComponent(targetId)}`, {
              method: 'PATCH',
              body: JSON.stringify({
                next_followup_date: targetFollowupIso,
                date_updated: new Date().toISOString(),
              }),
            }).catch(() => {});
          }
        }

        cust.reports = customerReports;
        cust.contacts = customerContacts;

        return res.json(!isAdmin && isCustomerUnclaimedFreePool(cust) ? maskFreeCustomerContacts(cust) : cust);
      }
    } catch (e: any) {
      console.warn(`Error fetching customer ${targetId} from Directus:`, e.message);
    }
  }

  updateExpirationFlags();
  const found = customersData.find((c) => String(c.id) === targetId);
  if (!found) {
    return res.status(404).json({ error: 'Customer not found' });
  }

  const cust = computeCustomerExpiration(normalizeCustomerFields(found));
  const foundReports = reportsData
    .filter(matchesCustomerId)
    .map((r) => ({ ...r, id: String(r.id), customer_id: targetId }))
    .sort((a, b) => new Date(b.date_created || 0).getTime() - new Date(a.date_created || 0).getTime());
  if (foundReports.length > 0) {
    cust.next_followup_date = foundReports[0].next_followup_date || null;
  }
  cust.reports = foundReports;
  cust.contacts = contactsData.filter((ct) => String(ct.customer_id) === targetId);

  res.json(!isAdmin && isCustomerUnclaimedFreePool(cust) ? maskFreeCustomerContacts(cust) : cust);
});

// POST /api/customers/sync-followups - Trigger synchronization of all customers' next_followup_date with latest reports
router.post('/sync-followups', async (req: Request, res: Response) => {
  res.json({
    success: true,
    message: 'همگام‌سازی موعد پیگیری مشتریان بر اساس آخرین گزارش در پس‌زمینه آغاز شد.',
  });
  syncAllCustomersFollowupFromReports().catch((err) => {
    console.error('[AlphaDesk] Background followup sync error:', err.message);
  });
});

// GET /api/customers/:id/contacts - Get contacts for a customer
router.get('/:id/contacts', async (req: Request, res: Response) => {
  const { id } = req.params;
  const { isAdmin } = getRequestUser(req);

  let shouldMask = false;
  if (!isAdmin) {
    const cachedList = await ensureCustomersCache().catch(() => customersData);
    const targetCust = cachedList.find((c: any) => String(c.id) === String(id));
    if (targetCust && isCustomerUnclaimedFreePool(computeCustomerExpiration(targetCust))) {
      shouldMask = true;
    }
  }

  const applyMask = (arr: any[]) =>
    shouldMask
      ? arr.map((ct: any) => ({ ...ct, value: '••••••••••', normalized_value: '' }))
      : arr;

  if (directusUrl && directusAdminToken) {
    try {
      const contactsRes = await directusFetch(
        `/items/customer_contacts?filter[customer_id][_eq]=${encodeURIComponent(id)}&sort=-date_created`
      );
      if (contactsRes?.data && Array.isArray(contactsRes.data)) {
        return res.json(applyMask(contactsRes.data));
      }
    } catch (e: any) {
      console.warn(`Error fetching contacts for customer ${id}:`, e.message);
    }
  }
  const filtered = contactsData.filter((ct) => String(ct.customer_id) === String(id));
  return res.json(applyMask(filtered));
});

// POST /api/customers/bulk-set-deadline
router.post('/bulk-set-deadline', async (req: Request, res: Response) => {
  const { target = 'all', marketer_id, customer_ids, days = 30 } = req.body;
  const daysCount = parseInt(String(days), 10) || 30;
  const nowMs = Date.now();
  const deadlineIso = new Date(nowMs + daysCount * 86400 * 1000).toISOString();

  let targetCustomerIds: string[] = [];

  if (target === 'selected' && Array.isArray(customer_ids) && customer_ids.length > 0) {
    targetCustomerIds = customer_ids.map(String);
  } else if (target === 'marketer' && marketer_id) {
    targetCustomerIds = customersData
      .filter((c) => String(c.assigned_marketer_id) === String(marketer_id))
      .map((c) => c.id);
  } else {
    // 'all'
    targetCustomerIds = customersData.map((c) => c.id);
  }

  if (directusUrl && directusAdminToken) {
    try {
      if (target === 'all' || target === 'marketer') {
        const queryFilter = target === 'marketer' && marketer_id
          ? `?filter[assigned_marketer_id][_eq]=${encodeURIComponent(marketer_id)}&limit=50000&fields=id`
          : '?limit=50000&fields=id';
        const dRes = await directusFetchAllPages(`/items/customers${queryFilter}`).catch(() => null);
        const dItems = Array.isArray(dRes) ? dRes : (dRes?.data || []);
        if (dItems.length > 0) {
          targetCustomerIds = Array.from(new Set([...targetCustomerIds, ...dItems.map((item: any) => String(item.id))]));
        }
      }

      const patchMap = new Map<string, any>();
      for (const cid of targetCustomerIds) {
        patchMap.set(cid, {
          id: cid,
          assignment_deadline: deadlineIso,
          is_expired: false,
        });
      }

      await directusSafeBatchPatch('customers', patchMap, 50);
    } catch (e: any) {
      console.warn('Error patching customers deadline in Directus:', e.message);
    }
  }

  // Update in-memory customersData
  let updatedCount = 0;
  for (const c of customersData) {
    if (targetCustomerIds.length === 0 || targetCustomerIds.includes(c.id)) {
      c.assignment_deadline = deadlineIso;
      c.is_expired = false;
      updatedCount++;
    }
  }

  invalidateCustomersCache();

  return res.json({
    success: true,
    updatedCount: targetCustomerIds.length || updatedCount,
    deadline: deadlineIso,
    message: `مهلت مالکیت ${targetCustomerIds.length || updatedCount} پرونده با موفقیت به ${daysCount} روز (تا تاریخ سررسید جدید) تنظیم گردید.`,
  });
});

// POST /api/customers/bulk-extend
router.post('/bulk-extend', async (req: Request, res: Response) => {
  const { customer_ids, extend_days = 7 } = req.body;
  const daysCount = parseInt(String(extend_days), 10) || 7;
  const nowMs = Date.now();
  const deadlineIso = new Date(nowMs + daysCount * 86400 * 1000).toISOString();

  const targetIds: string[] = Array.isArray(customer_ids) ? customer_ids.map(String) : [];
  if (targetIds.length === 0) {
    return res.status(400).json({ error: 'NO_CUSTOMERS', message: 'هیچ پرونده‌ای انتخاب نشده است.' });
  }

  if (directusUrl && directusAdminToken) {
    try {
      const patchMap = new Map<string, any>();
      for (const cid of targetIds) {
        patchMap.set(cid, {
          id: cid,
          assignment_deadline: deadlineIso,
          is_expired: false,
        });
      }
      await directusSafeBatchPatch('customers', patchMap, 50);
    } catch (e: any) {
      console.warn('Directus bulk-extend error:', e.message);
    }
  }

  for (const c of customersData) {
    if (targetIds.includes(c.id)) {
      c.assignment_deadline = deadlineIso;
      c.is_expired = false;
    }
  }

  invalidateCustomersCache();

  return res.json({
    success: true,
    updatedCount: targetIds.length,
    message: `مهلت مالکیت ${targetIds.length} پرونده با موفقیت به مدت ${daysCount} روز تمدید گردید.`,
  });
});

// POST /api/customers/bulk-switch
router.post('/bulk-switch', async (req: Request, res: Response) => {
  const { customer_ids, new_marketer_id, new_marketer_name, duration_days = 7 } = req.body;
  const daysCount = parseInt(String(duration_days), 10) || 7;
  const nowTime = new Date();
  const deadlineIso = new Date(nowTime.getTime() + daysCount * 86400 * 1000).toISOString();

  const targetIds: string[] = Array.isArray(customer_ids) ? customer_ids.map(String) : [];
  if (targetIds.length === 0) {
    return res.status(400).json({ error: 'NO_CUSTOMERS', message: 'هیچ پرونده‌ای انتخاب نشده است.' });
  }

  const resolved = await resolvePersonnelId(new_marketer_id, new_marketer_name);
  const targetPId = resolved.personnelId;
  const targetPName = resolved.personnelName || new_marketer_name || 'کارشناس فروش';

  if (directusUrl && directusAdminToken) {
    try {
      const patchMap = new Map<string, any>();
      for (const cid of targetIds) {
        patchMap.set(cid, {
          id: cid,
          assigned_marketer_id: targetPId,
          assigned_marketer_name: targetPName,
          assignment_deadline: deadlineIso,
          is_expired: false,
        });
      }
      await directusSafeBatchPatch('customers', patchMap, 50);
    } catch (e: any) {
      console.warn('Directus bulk-switch error:', e.message);
    }
  }

  for (const c of customersData) {
    if (targetIds.includes(c.id)) {
      c.assigned_marketer_id = targetPId;
      c.assigned_marketer_name = targetPName;
      c.assignment_deadline = deadlineIso;
      c.is_expired = false;
    }
  }

  invalidateCustomersCache();

  return res.json({
    success: true,
    updatedCount: targetIds.length,
    message: `تعداد ${targetIds.length} پرونده با موفقیت به «${targetPName}» واگذار شد.`,
  });
});

router.post('/', async (req: Request, res: Response) => {
  const { userId, personnelId, userName, tenantId, isSuperAdmin } = getRequestUser(req);
  const payload = req.body;

  if (!payload.company_name) {
    return res.status(400).json({ error: 'نام شرکت یا برند الزامی است.' });
  }

  const effectiveTenantId = isSuperAdmin
    ? (payload.tenant_id && payload.tenant_id !== 'all' ? payload.tenant_id : tenantId || 'default')
    : tenantId || 'default';

  if (!isSuperAdmin && effectiveTenantId && effectiveTenantId !== 'all') {
    const quota = await checkCustomerQuota(String(effectiveTenantId));
    if (!quota.allowed) {
      return res.status(403).json({
        error: 'QUOTA_EXCEEDED',
        message: `سقف مجاز ثبت پرونده مشتری در پلن فعلی سازمان (${quota.max} پرونده) تکمیل شده است. جهت ثبت مشتری جدید لطفاً پلن اشتراک خود را ارتقا دهید.`,
        quota,
      });
    }
  }

  const extractedContacts = extractCustomerContacts(payload, 'temp');
  const allPhones: string[] = [];

  extractedContacts.forEach((ct) => {
    if (ct.value) allPhones.push(ct.value);
    if (ct.normalized_value) allPhones.push(ct.normalized_value);
  });

  const nowMs = Date.now();
  const phoneLockKey = allPhones.sort().join('|') || (payload.company_name || '').trim();

  if (activeCustomerCreationLocks.has(phoneLockKey)) {
    return res.status(409).json({
      error: 'CONCURRENT_SAVE_LOCK',
      message: 'یک درخواست ثبت همزمان برای این مشتری در حال پردازش است. لطفاً چند ثانیه شکیبا باشید.',
    });
  }

  activeCustomerCreationLocks.add(phoneLockKey);

  try {
    const recent = recentCustomerCreations.find(
      (rc) =>
        nowMs - rc.timestamp < 10000 &&
        (rc.company_name === (payload.company_name || '').trim() ||
          rc.phones.some((p) => allPhones.includes(p)))
    );

    if (recent) {
      return res.json({
        ...recent.customer,
        isDuplicatePrevented: true,
        message: 'پرونده این مشتری لحظاتی پیش ثبت گردید.',
      });
    }

    for (const ct of extractedContacts) {
      if (ct.value) {
        const dup = await asyncCheckContactDuplicate(ct.value, ct.channel_type);
        if (dup && (dup.conflictType === 'active_marketer' || dup.isFreePool)) {
          return res.status(409).json({
            error: dup.isFreePool ? 'FREE_POOL_DUPLICATE' : 'DUPLICATE_CONTACT',
            message: dup.message,
            conflict: dup,
          });
        }
      }
    }

    const newId = payload.id || crypto.randomUUID();

    let marketerId = payload.assigned_marketer_id || personnelId || userId || null;
    let marketerName = payload.assigned_marketer_name || userName || 'تخصیص نیافته';

    if (marketerId) {
      const resolved = await resolvePersonnelId(marketerId, marketerName);
      marketerId = resolved.personnelId;
      if (resolved.personnelName) marketerName = resolved.personnelName;
    }

    const targetTenantId = effectiveTenantId;

    const cleanPayload = cleanCustomerPayloadForDirectus(
      {
        ...payload,
        tenant_id: targetTenantId,
      },
      newId,
      marketerId,
      marketerName
    );

    const finalContacts = extractCustomerContacts(payload, newId);

    if (directusUrl && directusAdminToken) {
      try {
        const createdCust = await directusFetch('/items/customers', {
          method: 'POST',
          body: JSON.stringify(cleanPayload),
        });

        const createdContactsData: CustomerContact[] = [];
        for (const ct of finalContacts) {
          try {
            const createdCt = await directusFetch('/items/customer_contacts', {
              method: 'POST',
              body: JSON.stringify(ct),
            });
            if (createdCt?.data) createdContactsData.push(createdCt.data);
            else createdContactsData.push(ct);
          } catch (ctErr: any) {
            console.warn('Contact insert warning:', ctErr.message);
            createdContactsData.push(ct);
          }
        }

        const fullCustomer = computeCustomerExpiration({
          ...(createdCust.data || cleanPayload),
          contacts: createdContactsData,
        });

        upsertCustomerInCache(fullCustomer);
        invalidateDashboardSummaryCache();
        invalidateAnalyticsCache();

        recentCustomerCreations.push({
          id: newId,
          company_name: (payload.company_name || '').trim(),
          phones: allPhones,
          customer: fullCustomer,
          timestamp: Date.now(),
        });

        return res.status(201).json(fullCustomer);
      } catch (err: any) {
        if (err.message !== 'DIRECTUS_UNREACHABLE_FALLBACK' && err.message !== 'DIRECTUS_URL_NOT_CONFIGURED') {
          console.warn('Customer create Directus notice, falling back to local store:', err.message);
        }
      }
    }

    const newCustomer = computeCustomerExpiration({
      ...cleanPayload,
      contacts: finalContacts,
    });

    customersData.unshift(newCustomer);
    finalContacts.forEach((ct) => contactsData.unshift(ct));

    recentCustomerCreations.push({
      id: newId,
      company_name: (payload.company_name || '').trim(),
      phones: allPhones,
      customer: newCustomer,
      timestamp: Date.now(),
    });

    invalidateDashboardSummaryCache();
    invalidateAnalyticsCache();
    res.status(201).json(newCustomer);
  } finally {
    activeCustomerCreationLocks.delete(phoneLockKey);
  }
});

router.patch('/:id', async (req: Request, res: Response) => {
  const { id } = req.params;
  const payload = req.body;
  const userCtx = getRequestUser(req);

  if (!userCtx.isAuthenticated) {
    return res.status(401).json({
      error: 'UNAUTHORIZED',
      message: 'برای ویرایش پرونده مشتری باید وارد حساب کاربری خود شوید.',
    });
  }

  if (payload.contacts && Array.isArray(payload.contacts)) {
    for (const ct of payload.contacts) {
      if (ct.value) {
        const dup = await asyncCheckContactDuplicate(ct.value, ct.channel_type, id);
        if (dup && dup.conflictType === 'active_marketer') {
          return res.status(409).json({
            error: 'DUPLICATE_CONTACT',
            message: dup.message,
            conflict: dup,
          });
        }
      }
    }
  }

  let marketerId = payload.assigned_marketer_id;
  let marketerName = payload.assigned_marketer_name;

  if (marketerId !== undefined) {
    if (!marketerId || marketerId === 'همه' || String(marketerId).trim() === '' || marketerId === 'none') {
      marketerId = null;
      marketerName = 'تخصیص نیافته';
    } else {
      const resolved = await resolvePersonnelId(marketerId, marketerName);
      marketerId = resolved.personnelId;
      if (resolved.personnelName) marketerName = resolved.personnelName;
    }
  }

  const patchPayload = cleanCustomerPayloadForDirectus(
    payload,
    id,
    marketerId,
    marketerName
  );

  delete patchPayload.date_created;
  // Never overwrite existing tenant, pool, expiration, followup, or deadline metadata unless explicitly provided
  if (payload.tenant_id === undefined) {
    delete patchPayload.tenant_id;
  } else {
    // Guard against accidentally resetting a non-default tenant customer back to default (1)
    const explicitTenantNum = resolveDirectusTenantId(payload.tenant_id);
    const reqTenantNum = userCtx.tenantId && userCtx.tenantId !== 'all' ? resolveDirectusTenantId(userCtx.tenantId) : null;
    if (explicitTenantNum === 1 && reqTenantNum && reqTenantNum > 1) {
      patchPayload.tenant_id = reqTenantNum;
    }
  }
  if (payload.claimed_from_pool === undefined) delete patchPayload.claimed_from_pool;
  if (payload.claimed_from_pool_at === undefined) delete patchPayload.claimed_from_pool_at;
  if (payload.is_expired === undefined) delete patchPayload.is_expired;
  if (payload.next_followup_date === undefined) delete patchPayload.next_followup_date;
  if (payload.assignment_deadline === undefined && payload.assignment_duration_days === undefined) {
    delete patchPayload.assignment_deadline;
    delete patchPayload.assignment_duration_days;
  }

  if (directusUrl && directusAdminToken) {
    try {
      const needsOwnershipCheck = !userCtx.isAdmin && !userCtx.isPersonnelAdmin && !userCtx.canViewAllCustomers;
      const existingRes =
        needsOwnershipCheck || patchPayload.tenant_id === undefined
          ? await directusFetch(
              `/items/customers/${encodeURIComponent(id)}?fields=id,tenant_id,assigned_marketer_id,assigned_marketer_name,is_expired,assignment_deadline`
            ).catch(() => null)
          : null;

      if (needsOwnershipCheck && existingRes?.data) {
        const ex = computeCustomerExpiration(existingRes.data);
        const cleanPId = userCtx.personnelId ? String(userCtx.personnelId).trim().toLowerCase() : '';
        const rawUid = cleanPId.replace(/^p-/, '');
        const cleanUId = userCtx.userId ? String(userCtx.userId).trim().toLowerCase() : '';
        const normUserName = normalizePersianString(userCtx.userName);
        const exMarketerId = ex.assigned_marketer_id ? String(ex.assigned_marketer_id).trim().toLowerCase() : '';
        const exMarketerName = normalizePersianString(ex.assigned_marketer_name);

        const isOwner =
          (cleanPId && (exMarketerId === cleanPId || exMarketerId === rawUid || exMarketerId === `p-${rawUid}`)) ||
          (cleanUId && (exMarketerId === cleanUId || exMarketerId === rawUid || exMarketerId === `p-${rawUid}`)) ||
          (normUserName && exMarketerName && (exMarketerName === normUserName || exMarketerName.includes(normUserName)));
        const isFree = !exMarketerId || Boolean(ex.is_expired);

        if (!isOwner && !isFree) {
          return res.status(403).json({
            error: 'FORBIDDEN',
            message: 'شما مجاز به ویرایش پرونده متعلق به بازاریاب دیگر نیستید.',
          });
        }
      }

      // Auto-heal if the existing DB record had its tenant_id corrupted to 1 while the marketer/request belongs to a specific tenant
      if (patchPayload.tenant_id === undefined) {
        const effectiveMarketerId = marketerId || existingRes?.data?.assigned_marketer_id;
        const marketerMatch = effectiveMarketerId
          ? personnelData.find(
              (p) =>
                p &&
                (String(p.id).toLowerCase() === String(effectiveMarketerId).toLowerCase() ||
                  String(p.id).toLowerCase() === `p-${String(effectiveMarketerId).replace(/^p-/i, '').toLowerCase()}`)
            )
          : null;
        const marketerTenantNum = marketerMatch ? resolveDirectusTenantId(marketerMatch.tenant_id) : null;
        const reqTenantNum =
          userCtx.tenantId && userCtx.tenantId !== 'all' ? resolveDirectusTenantId(userCtx.tenantId) : null;
        const expectedTenant =
          marketerTenantNum && marketerTenantNum > 1
            ? marketerTenantNum
            : reqTenantNum && reqTenantNum > 1
            ? reqTenantNum
            : null;

        if (expectedTenant && expectedTenant > 1) {
          const existingTenantNum = resolveDirectusTenantId(existingRes?.data?.tenant_id);
          if (!existingTenantNum || existingTenantNum === 1) {
            patchPayload.tenant_id = expectedTenant;
          }
        }
      }

      const patchedCust = await directusFetch(`/items/customers/${encodeURIComponent(id)}`, {
        method: 'PATCH',
        body: JSON.stringify(patchPayload),
      });

      let savedContacts: CustomerContact[] | undefined = undefined;
      if (payload.contacts && Array.isArray(payload.contacts)) {
        try {
          const oldContacts = await directusFetch(
            `/items/customer_contacts?filter[customer_id][_eq]=${encodeURIComponent(id)}`
          );
          if (oldContacts?.data && Array.isArray(oldContacts.data)) {
            for (const oldCt of oldContacts.data) {
              await directusFetch(`/items/customer_contacts/${encodeURIComponent(oldCt.id)}`, {
                method: 'DELETE',
              }).catch(() => {});
            }
          }
        } catch {}

        const newContacts = extractCustomerContacts(payload, id);
        savedContacts = [];
        for (const ct of newContacts) {
          try {
            const createdCt = await directusFetch('/items/customer_contacts', {
              method: 'POST',
              body: JSON.stringify(ct),
            });
            savedContacts.push(createdCt?.data || ct);
          } catch {
            savedContacts.push(ct);
          }
        }
      }

      const updatedCust = computeCustomerExpiration({
        ...(patchedCust.data || patchPayload),
        ...(savedContacts ? { contacts: savedContacts } : {}),
      });

      upsertCustomerInCache(updatedCust);
      invalidateDashboardSummaryCache();
      invalidateAnalyticsCache();

      // Keep local fallback store aligned if record exists there
      const memIdx = customersData.findIndex((c) => String(c.id) === String(id));
      if (memIdx !== -1) {
        customersData[memIdx] = { ...customersData[memIdx], ...updatedCust };
      }

      return res.json(updatedCust);
    } catch (err: any) {
      if (err.message !== 'DIRECTUS_UNREACHABLE_FALLBACK' && err.message !== 'DIRECTUS_URL_NOT_CONFIGURED') {
        console.warn('Customer patch Directus notice, falling back to local store:', err.message);
      }
    }
  }

  const index = customersData.findIndex((c) => c.id === id);
  if (index === -1) {
    return res.status(404).json({ error: 'Customer not found' });
  }

  let updatedContacts = customersData[index].contacts;
  if (payload.contacts && Array.isArray(payload.contacts)) {
    const extracted = extractCustomerContacts(payload, id);
    contactsData.splice(0, contactsData.length, ...contactsData.filter((ct) => String(ct.customer_id) !== String(id)));
    extracted.forEach((ct) => contactsData.unshift(ct));
    updatedContacts = extracted;
  }

  const updatedCustomer = computeCustomerExpiration({
    ...customersData[index],
    ...patchPayload,
    contacts: updatedContacts,
  });

  customersData[index] = updatedCustomer;
  invalidateCustomersCache();
  invalidateDashboardSummaryCache();
  invalidateAnalyticsCache();

  res.json(updatedCustomer);
});

router.delete('/:id', async (req: Request, res: Response) => {
  const { id } = req.params;
  const { isAdmin, isPersonnelAdmin } = getRequestUser(req);

  if (!isAdmin && !isPersonnelAdmin) {
    return res.status(403).json({ error: 'فقط مدیر سیستم اجازه حذف پرونده مشتری را دارد.' });
  }

  if (directusUrl && directusAdminToken) {
    try {
      // 1. Delete all related customer contacts FIRST to prevent PostgreSQL foreign key constraint violation
      const contactsRes = await directusFetch(
        `/items/customer_contacts?filter[customer_id][_eq]=${encodeURIComponent(id)}&fields=id`
      ).catch(() => null);
      if (contactsRes?.data && Array.isArray(contactsRes.data) && contactsRes.data.length > 0) {
        for (const ct of contactsRes.data) {
          if (ct?.id) {
            await directusFetch(`/items/customer_contacts/${ct.id}`, { method: 'DELETE' }).catch(() => {});
          }
        }
      }

      // 2. Delete all related negotiation reports for this customer
      const reportsRes = await directusFetch(
        `/items/customer_reports?filter[customer_id][_eq]=${encodeURIComponent(id)}&fields=id`
      ).catch(() => null);
      if (reportsRes?.data && Array.isArray(reportsRes.data) && reportsRes.data.length > 0) {
        for (const rep of reportsRes.data) {
          if (rep?.id) {
            await directusFetch(`/items/customer_reports/${rep.id}`, { method: 'DELETE' }).catch(() => {});
          }
        }
      }

      // 3. Clear converted_customer_id in cold leads referencing this customer
      const coldLeadsRes = await directusFetch(
        `/items/cold_leads?filter[converted_customer_id][_eq]=${encodeURIComponent(id)}&fields=id`
      ).catch(() => null);
      if (coldLeadsRes?.data && Array.isArray(coldLeadsRes.data) && coldLeadsRes.data.length > 0) {
        for (const lead of coldLeadsRes.data) {
          if (lead?.id) {
            await directusFetch(`/items/cold_leads/${lead.id}`, {
              method: 'PATCH',
              body: JSON.stringify({ converted_customer_id: null }),
            }).catch(() => {});
          }
        }
      }

      // 4. Now safely delete the parent customer record
      await directusFetch(`/items/customers/${encodeURIComponent(id)}`, { method: 'DELETE' });

      // Clean memory store
      setCustomersData(customersData.filter((c) => c.id !== id));
      contactsData.splice(0, contactsData.length, ...contactsData.filter((ct) => String(ct.customer_id) !== String(id)));
      reportsData.splice(0, reportsData.length, ...reportsData.filter((r) => String(r.customer_id) !== String(id)));

      removeCustomerFromCache(id);
      invalidateReportsCache();
      invalidateDashboardSummaryCache();
      invalidateAnalyticsCache();
      return res.status(204).send();
    } catch (err: any) {
      if (err.message !== 'DIRECTUS_UNREACHABLE_FALLBACK' && err.message !== 'DIRECTUS_URL_NOT_CONFIGURED') {
        console.warn('Delete customer Directus notice, falling back to local store:', err.message);
      }
    }
  }

  setCustomersData(customersData.filter((c) => c.id !== id));
  contactsData.splice(0, contactsData.length, ...contactsData.filter((ct) => String(ct.customer_id) !== String(id)));
  reportsData.splice(0, reportsData.length, ...reportsData.filter((r) => String(r.customer_id) !== String(id)));
  removeCustomerFromCache(id);
  invalidateReportsCache();
  invalidateDashboardSummaryCache();
  invalidateAnalyticsCache();
  res.status(204).send();
});

router.post('/:id/reassign', async (req: Request, res: Response) => {
  const { id } = req.params;
  const userCtx = getRequestUser(req);

  if (!userCtx.isAuthenticated) {
    return res.status(401).json({
      error: 'UNAUTHORIZED',
      message: 'برای تغییر همکار پرونده باید وارد حساب کاربری خود شوید.',
    });
  }

  if (!userCtx.isAdmin && !userCtx.isPersonnelAdmin) {
    return res.status(403).json({
      error: 'FORBIDDEN',
      message: 'فقط مدیر سیستم یا مدیر فروش مجاز به تغییر همکار پرونده است.',
    });
  }

  const { new_marketer_id, new_marketer_name, duration_days } = req.body || {};
  const days = Math.max(1, parseInt(String(duration_days ?? 7), 10) || 7);

  if (!new_marketer_id && !new_marketer_name) {
    return res.status(400).json({
      error: 'INVALID_MARKETER',
      message: 'لطفاً همکار جدید را برای تخصیص پرونده انتخاب کنید.',
    });
  }

  const resolved = await resolvePersonnelId(new_marketer_id, new_marketer_name);
  const safeFkId =
    directusUrl && directusAdminToken
      ? await getSafeDirectusPersonnelForeignKey(
          resolved.personnelId || new_marketer_id,
          resolved.personnelName || new_marketer_name
        )
      : resolved.personnelId || (new_marketer_id ? String(new_marketer_id).trim() : null);

  const targetMarketerId = safeFkId || resolved.personnelId || null;
  const targetMarketerName = (
    resolved.personnelName ||
    new_marketer_name ||
    'کارشناس فروش'
  ).trim();

  if (!targetMarketerId && directusUrl && directusAdminToken) {
    return res.status(400).json({
      error: 'PERSONNEL_NOT_FOUND',
      message: `همکار انتخاب‌شده («${targetMarketerName}») در پایگاه داده پرسنل یافت نشد.`,
    });
  }

  const nowTime = new Date();
  const nowIso = nowTime.toISOString();
  const deadline = addDays(nowTime, days);

  const patchData = {
    assigned_marketer_id: targetMarketerId,
    assigned_marketer_name: targetMarketerName,
    assignment_deadline: deadline,
    assignment_duration_days: days,
    is_expired: false,
    date_updated: nowIso,
  };

  if (directusUrl && directusAdminToken) {
    try {
      const patchedRes = await directusFetch(`/items/customers/${encodeURIComponent(id)}`, {
        method: 'PATCH',
        body: JSON.stringify(patchData),
      });

      const [reportsRes, contactsRes] = await Promise.all([
        directusFetch(
          `/items/customer_reports?filter[customer_id][_eq]=${encodeURIComponent(id)}&sort=-date_created`
        ).catch(() => null),
        directusFetch(
          `/items/customer_contacts?filter[customer_id][_eq]=${encodeURIComponent(id)}`
        ).catch(() => null),
      ]);

      const customerReports =
        reportsRes?.data && Array.isArray(reportsRes.data)
          ? reportsRes.data.sort(
              (a: any, b: any) =>
                new Date(b.date_created || 0).getTime() - new Date(a.date_created || 0).getTime()
            )
          : undefined;
      const customerContacts =
        contactsRes?.data && Array.isArray(contactsRes.data) ? contactsRes.data : undefined;

      const mergedRaw: any = {
        ...(patchedRes?.data || { id, ...patchData }),
      };
      if (customerReports !== undefined) {
        mergedRaw.reports = customerReports;
        if (customerReports.length > 0) {
          mergedRaw.next_followup_date = customerReports[0].next_followup_date || null;
        }
      }
      if (customerContacts !== undefined) {
        mergedRaw.contacts = customerContacts;
      }

      const finalCust = computeCustomerExpiration(mergedRaw);

      upsertCustomerInCache(finalCust);
      const memIdx = customersData.findIndex((c) => String(c.id) === String(id));
      if (memIdx !== -1) {
        customersData[memIdx] = { ...customersData[memIdx], ...finalCust };
      }

      invalidateCustomersCache();
      invalidateDashboardSummaryCache();
      invalidateAnalyticsCache();

      return res.json(finalCust);
    } catch (err: any) {
      const msg = String(err?.message || '');
      if (msg !== 'DIRECTUS_UNREACHABLE_FALLBACK' && msg !== 'DIRECTUS_URL_NOT_CONFIGURED') {
        console.error(`Reassign customer ${id} Directus error:`, msg);
        return res.status(500).json({
          error: 'DIRECTUS_REASSIGN_ERROR',
          message: `خطا در ثبت تغییر همکار در پایگاه داده: ${msg}`,
        });
      }
    }
  }

  const idx = customersData.findIndex((c) => String(c.id) === String(id));
  if (idx === -1) {
    return res.status(404).json({
      error: 'NOT_FOUND',
      message: 'پرونده مشتری مورد نظر در سامانه یافت نشد.',
    });
  }

  const foundReports = reportsData
    .filter((r) => String(r.customer_id) === String(id))
    .sort((a, b) => new Date(b.date_created || 0).getTime() - new Date(a.date_created || 0).getTime());
  const foundContacts = contactsData.filter((ct) => String(ct.customer_id) === String(id));

  const updatedCustomer = computeCustomerExpiration({
    ...customersData[idx],
    ...patchData,
    reports: foundReports,
    contacts: foundContacts,
  });

  customersData[idx] = updatedCustomer;
  upsertCustomerInCache(updatedCustomer);
  invalidateCustomersCache();
  invalidateDashboardSummaryCache();
  invalidateAnalyticsCache();

  return res.json(updatedCustomer);
});

router.post('/:id/claim-free', async (req: Request, res: Response) => {
  const { userId, personnelId, userName, isAdmin, isPersonnelAdmin } = getRequestUser(req);
  const canAssignOthers = Boolean(isAdmin || isPersonnelAdmin);
  const targetPersonnelId = canAssignOthers
    ? req.body.personnel_id || personnelId || userId
    : personnelId || userId;
  const targetPersonnelName = canAssignOthers
    ? req.body.personnel_name || userName
    : userName;
  const days = req.body.duration_days ? parseInt(req.body.duration_days, 10) : 10;
  const limit = req.body.claim_limit ? parseInt(req.body.claim_limit, 10) : 20;

  if (!targetPersonnelId) {
    return res.status(401).json({
      error: 'UNAUTHORIZED',
      message: 'شناسه کارشناس متقاضی یافت نشد. لطفاً مجدداً وارد سامانه شوید.',
    });
  }

  const quota = await computePersonnelFreeQuota(targetPersonnelId, limit, targetPersonnelName);
  if (!quota.canClaim) {
    return res.status(403).json({
      error: 'QUOTA_LIMIT_REACHED',
      message: `شما به سقف مجاز (${limit} پرونده برداشته‌شده از حوضچه آزاد) رسیده‌اید. برای اختصاص پرونده جدید از بخش مشتریان آزاد، باید حداقل یک قرارداد موفق به ثبت برسانید.`,
      quota,
    });
  }

  let targetCustomer: any = null;

  if (directusUrl && directusAdminToken) {
    try {
      const custRes = await directusFetch(`/items/customers/${req.params.id}`);
      if (custRes?.data) {
        targetCustomer = computeCustomerExpiration(custRes.data);
      }
    } catch {}
  }

  if (!targetCustomer) {
    const local = customersData.find((c) => c.id === req.params.id);
    if (local) {
      targetCustomer = computeCustomerExpiration(local);
    }
  }

  if (!targetCustomer) {
    return res.status(404).json({
      error: 'NOT_FOUND',
      message: 'پرونده مشتری مورد نظر در سامانه یافت نشد.',
    });
  }

  if (targetCustomer.status === 'لیست سیاه') {
    return res.status(400).json({
      error: 'BLACKLISTED',
      message: 'این پرونده در لیست سیاه قرار دارد و قابل واگذاری نیست.',
    });
  }

  if (
    targetCustomer.never_expires ||
    isMarketerNeverExpiring(targetCustomer.assigned_marketer_id, targetCustomer.assigned_marketer_name)
  ) {
    return res.status(400).json({
      error: 'NEVER_EXPIRES',
      message: `پرونده‌های همکار «${targetCustomer.assigned_marketer_name}» مشمول انقضا نیستند و قابلیت برداشت از مشتریان آزاد را ندارند.`,
    });
  }

  const isFree =
    targetCustomer.is_expired ||
    !targetCustomer.assigned_marketer_id ||
    targetCustomer.assigned_marketer_name === 'تخصیص نیافته' ||
    (targetCustomer.assignment_deadline &&
      new Date().getTime() > new Date(targetCustomer.assignment_deadline).getTime());

  if (!isFree) {
    if (targetCustomer.status === 'قرارداد') {
      return res.status(400).json({
        error: 'ALREADY_CLOSED',
        message: `این پرونده دارای قرارداد فعال تحت مهلت پیگیری «${targetCustomer.assigned_marketer_name}» است و هنوز وارد مشتریان آزاد نشده است.`,
      });
    }
    return res.status(400).json({
      error: 'NOT_FREE',
      message: `این پرونده در حال حاضر تحت مهلت فعال پیگیری توسط «${targetCustomer.assigned_marketer_name}» قرار دارد و آزاد نیست.`,
    });
  }

  const resolved = await resolvePersonnelId(targetPersonnelId, targetPersonnelName);
  const nowTime = new Date();
  const deadline = addDays(nowTime, days);
  const nextClaimStatus =
    targetCustomer.status && targetCustomer.status !== 'قرارداد'
      ? targetCustomer.status
      : 'پیگیری قبل از انقضا';

  const patchData = {
    assigned_marketer_id: resolved.personnelId,
    assigned_marketer_name: (resolved.personnelName || targetPersonnelName || 'کارشناس فروش').trim(),
    assignment_date: nowTime.toISOString(),
    assignment_deadline: deadline,
    assignment_duration_days: days,
    is_expired: false,
    claimed_from_pool: true,
    claimed_from_pool_at: nowTime.toISOString(),
    ...(targetCustomer.status === 'قرارداد' ? { status: nextClaimStatus } : {}),
  };

  const auditReport = {
    id: crypto.randomUUID(),
    customer_id: req.params.id,
    negotiator_name: patchData.assigned_marketer_name,
    negotiation_phone: targetCustomer.manager_phones?.[0] || targetCustomer.mobile_numbers?.[0] || '-',
    report_text: `[انتقال سیستمی]: پرونده از حوضچه مشتریان آزاد توسط «${patchData.assigned_marketer_name}» با مهلت پیگیری ${days} روزه اختصاص داده شد.`,
    negotiation_score: 8,
    next_followup_date: addDays(nowTime, 2),
    negotiation_status: nextClaimStatus,
    created_by: patchData.assigned_marketer_id,
    date_created: nowTime.toISOString(),
  };

  if (directusUrl && directusAdminToken) {
    try {
      const patchedRes = await directusFetch(`/items/customers/${req.params.id}`, {
        method: 'PATCH',
        body: JSON.stringify(patchData),
      });

      await directusFetch('/items/customer_reports', {
        method: 'POST',
        body: JSON.stringify(auditReport),
      }).catch(() => {});

      const [reportsRes, contactsRes] = await Promise.all([
        directusFetch(
          `/items/customer_reports?filter[customer_id][_eq]=${encodeURIComponent(req.params.id)}&sort=-date_created`
        ).catch(() => null),
        directusFetch(
          `/items/customer_contacts?filter[customer_id][_eq]=${encodeURIComponent(req.params.id)}`
        ).catch(() => null),
      ]);

      const customerReports =
        reportsRes?.data && Array.isArray(reportsRes.data)
          ? reportsRes.data.sort(
              (a: any, b: any) => new Date(b.date_created || 0).getTime() - new Date(a.date_created || 0).getTime()
            )
          : [auditReport];
      const customerContacts =
        contactsRes?.data && Array.isArray(contactsRes.data) ? contactsRes.data : targetCustomer.contacts || [];

      invalidateCustomersCache();
      invalidateReportsCache();
      invalidateDashboardSummaryCache();
      invalidateAnalyticsCache();

      const finalCust = computeCustomerExpiration({
        ...(patchedRes.data || { ...targetCustomer, ...patchData }),
        reports: customerReports,
        contacts: customerContacts,
      });
      return res.json({
        success: true,
        message: `پرونده «${finalCust.company_name}» با مهلت ${days} روز به شما اختصاص داده شد.`,
        customer: finalCust,
      });
    } catch (e: any) {
      if (e.message !== 'DIRECTUS_UNREACHABLE_FALLBACK' && e.message !== 'DIRECTUS_URL_NOT_CONFIGURED') {
        console.warn('Claim customer Directus notice, falling back to local store:', e.message);
      }
    }
  }

  reportsData.unshift(auditReport as any);
  const foundReports = reportsData
    .filter((r) => String(r.customer_id) === String(req.params.id))
    .sort((a, b) => new Date(b.date_created || 0).getTime() - new Date(a.date_created || 0).getTime());
  const foundContacts = contactsData.filter((ct) => String(ct.customer_id) === String(req.params.id));

  const idx = customersData.findIndex((c) => c.id === req.params.id);
  if (idx !== -1) {
    customersData[idx] = computeCustomerExpiration({
      ...customersData[idx],
      ...patchData,
      reports: foundReports,
      contacts: foundContacts,
    });
  }

  invalidateCustomersCache();
  invalidateReportsCache();
  invalidateDashboardSummaryCache();
  invalidateAnalyticsCache();
  res.json({
    success: true,
    message: `پرونده «${customersData[idx]?.company_name || targetCustomer.company_name}» با مهلت ${days} روز به شما اختصاص داده شد.`,
    customer: customersData[idx] || computeCustomerExpiration({
      ...targetCustomer,
      ...patchData,
      reports: foundReports,
      contacts: foundContacts,
    }),
  });
});

router.post('/merge', async (req: Request, res: Response) => {
  const { primary_customer_id, merged_customer_ids, assigned_marketer_id, assigned_marketer_name } = req.body;
  const { isAdmin, userName } = getRequestUser(req);

  if (!isAdmin) {
    return res.status(403).json({ error: 'FORBIDDEN', message: 'فقط مدیر سیستم اجازه ادغام پرونده‌های تکراری را دارد.' });
  }

  if (!primary_customer_id || !Array.isArray(merged_customer_ids) || merged_customer_ids.length === 0) {
    return res.status(400).json({ error: 'INVALID_PARAMS', message: 'شناسه مشتری اصلی و پرونده‌های تکراری الزامی است.' });
  }

  const nowTime = new Date();
  const nowIso = nowTime.toISOString();

  function mergeUnique<T>(primaryArr: T[] = [], ...sourceArrs: T[][]): T[] {
    const set = new Set<string>();
    const result: T[] = [];
    const add = (val: any) => {
      if (!val) return;
      const str = String(val).trim();
      if (!str) return;
      const key = str.toLowerCase();
      if (!set.has(key)) {
        set.add(key);
        result.push(val);
      }
    };
    (primaryArr || []).forEach(add);
    sourceArrs.forEach((arr) => (arr || []).forEach(add));
    return result;
  }

  if (directusUrl && directusAdminToken) {
    try {
      const primaryRes = await directusFetch(`/items/customers/${primary_customer_id}`);
      if (!primaryRes?.data) {
        return res.status(404).json({ error: 'PRIMARY_NOT_FOUND', message: 'مشتری اصلی یافت نشد.' });
      }
      const primaryCust = primaryRes.data;

      const sourceCustomers: any[] = [];
      for (const mId of merged_customer_ids) {
        const sRes = await directusFetch(`/items/customers/${mId}`).catch(() => null);
        if (sRes?.data) sourceCustomers.push(sRes.data);
      }

      let targetMarketerId = primaryCust.assigned_marketer_id;
      let targetMarketerName = primaryCust.assigned_marketer_name;
      if (assigned_marketer_id || assigned_marketer_name) {
        const resolved = await resolvePersonnelId(assigned_marketer_id, assigned_marketer_name);
        targetMarketerId = resolved.personnelId || targetMarketerId;
        targetMarketerName = resolved.personnelName || assigned_marketer_name || targetMarketerName;
      }

      const combinedMobiles = mergeUnique(
        primaryCust.mobile_numbers,
        ...sourceCustomers.map((c) => c.mobile_numbers)
      );
      const combinedLandlines = mergeUnique(
        primaryCust.landline_numbers,
        ...sourceCustomers.map((c) => c.landline_numbers)
      );
      const combinedManagerPhones = mergeUnique(
        primaryCust.manager_phones,
        ...sourceCustomers.map((c) => c.manager_phones)
      );
      const combinedNegotiatorPhones = mergeUnique(
        primaryCust.negotiator_phones,
        ...sourceCustomers.map((c) => c.negotiator_phones)
      );

      for (const mId of merged_customer_ids) {
        const reportsRes = await directusFetch(
          `/items/customer_reports?filter[customer_id][_eq]=${encodeURIComponent(mId)}`
        ).catch(() => null);

        if (reportsRes?.data && Array.isArray(reportsRes.data)) {
          for (const rep of reportsRes.data) {
            await directusFetch(`/items/customer_reports/${rep.id}`, {
              method: 'PATCH',
              body: JSON.stringify({ customer_id: primary_customer_id }),
            }).catch(() => {});
          }
        }

        const contactsRes = await directusFetch(
          `/items/customer_contacts?filter[customer_id][_eq]=${encodeURIComponent(mId)}`
        ).catch(() => null);

        if (contactsRes?.data && Array.isArray(contactsRes.data)) {
          for (const ct of contactsRes.data) {
            await directusFetch(`/items/customer_contacts/${ct.id}`, {
              method: 'PATCH',
              body: JSON.stringify({ customer_id: primary_customer_id }),
            }).catch(() => {});
          }
        }
      }

      await directusFetch('/items/customer_reports', {
        method: 'POST',
        body: JSON.stringify({
          id: crypto.randomUUID(),
          customer_id: primary_customer_id,
          negotiator_name: userName || 'مدیریت سیستم',
          negotiation_phone:
            primaryCust.manager_phones?.[0] || primaryCust.mobile_numbers?.[0] || '-',
          report_text: `[ادغام سیستمی پرونده‌ها]: سوابق و شماره‌های تماس ${sourceCustomers.length} پرونده مشتری با این پرونده ادغام شد.`,
          negotiation_score: 8,
          next_followup_date: primaryCust.next_followup_date || addDays(nowTime, 2),
          negotiation_status: primaryCust.status || 'پیگیری قبل از انقضا',
          date_created: nowIso,
        }),
      }).catch(() => {});

      const primaryPatch = {
        assigned_marketer_id: targetMarketerId,
        assigned_marketer_name: targetMarketerName,
        mobile_numbers: combinedMobiles,
        landline_numbers: combinedLandlines,
        manager_phones: combinedManagerPhones,
        negotiator_phones: combinedNegotiatorPhones,
        date_updated: nowIso,
      };

      const updatedPrimaryRes = await directusFetch(`/items/customers/${primary_customer_id}`, {
        method: 'PATCH',
        body: JSON.stringify(primaryPatch),
      });

      for (const mId of merged_customer_ids) {
        const resCt = await directusFetch(
          `/items/customer_contacts?filter[customer_id][_eq]=${encodeURIComponent(mId)}&fields=id`
        ).catch(() => null);
        if (resCt?.data && Array.isArray(resCt.data)) {
          for (const ct of resCt.data) {
            if (ct?.id) {
              await directusFetch(`/items/customer_contacts/${ct.id}`, { method: 'DELETE' }).catch(() => {});
            }
          }
        }
        await directusFetch(`/items/customers/${mId}`, { method: 'DELETE' }).catch(() => {});
      }

      invalidateCustomersCache();
      invalidateReportsCache();
      invalidateDashboardSummaryCache();
      invalidateAnalyticsCache();

      const finalCustomer = computeCustomerExpiration(updatedPrimaryRes.data || primaryCust);
      return res.json({
        success: true,
        message: `تعداد ${sourceCustomers.length} پرونده با موفقیت در پرونده «${primaryCust.company_name}» ادغام گردیدند.`,
        customer: finalCustomer,
      });
    } catch (err: any) {
      if (err.message !== 'DIRECTUS_UNREACHABLE_FALLBACK' && err.message !== 'DIRECTUS_URL_NOT_CONFIGURED') {
        console.warn('Merge customers Directus notice, falling back to local store:', err.message);
      }
    }
  }

  const primaryIndex = customersData.findIndex((c) => c.id === primary_customer_id);
  if (primaryIndex === -1) {
    return res.status(404).json({ error: 'PRIMARY_NOT_FOUND', message: 'مشتری اصلی یافت نشد.' });
  }

  const primaryCust = customersData[primaryIndex];
  const sourceCustomers = customersData.filter((c) => merged_customer_ids.includes(c.id));

  let targetMarketerId = primaryCust.assigned_marketer_id;
  let targetMarketerName = primaryCust.assigned_marketer_name;
  if (assigned_marketer_id || assigned_marketer_name) {
    targetMarketerId = assigned_marketer_id || targetMarketerId;
    targetMarketerName = assigned_marketer_name || targetMarketerName;
  }

  const combinedMobiles = mergeUnique(
    primaryCust.mobile_numbers,
    ...sourceCustomers.map((c) => c.mobile_numbers)
  );
  const combinedLandlines = mergeUnique(
    primaryCust.landline_numbers,
    ...sourceCustomers.map((c) => c.landline_numbers)
  );
  const combinedManagerPhones = mergeUnique(
    primaryCust.manager_phones,
    ...sourceCustomers.map((c) => c.manager_phones)
  );
  const combinedNegotiatorPhones = mergeUnique(
    primaryCust.negotiator_phones,
    ...sourceCustomers.map((c) => c.negotiator_phones)
  );

  setCustomersData(customersData.filter((c) => !merged_customer_ids.includes(c.id)));

  invalidateCustomersCache();
  invalidateReportsCache();
  invalidateDashboardSummaryCache();
  invalidateAnalyticsCache();
  return res.json({
    success: true,
    message: 'ادغام مشتریان با موفقیت انجام شد.',
    customer: customersData[primaryIndex],
  });
});

export default router;
