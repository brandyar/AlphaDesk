import { Router, Request, Response } from 'express';
import crypto from 'crypto';
import {
  directusUrl,
  directusAdminToken,
  latestAccessToken,
  personnelData,
  customersData,
  reportsData,
  contactsData,
} from '../config.ts';
import {
  directusFetch,
  directusFetchAllPages,
  directusSafeBatchInsert,
  isDirectusCircuitOpen,
} from '../directus/client.ts';
import { getRequestUser, matchesTenant } from '../middlewares/auth.middleware.ts';
import { resolveDirectusTenantId } from '../directus/sync.ts';
import { invalidateCustomersCache, invalidateReportsCache } from '../directus/cache.ts';
import { normalizeContactValue } from '../services/phoneNormalizer.ts';

const router = Router();

const MAX_CUSTOMERS_PER_REQUEST = 500;
const MAX_REPORTS_PER_REQUEST = 600;

interface CrmMigrationBatchRecord {
  batchId: string;
  tenantId: string;
  tenantNum: number;
  createdCustomerIds: string[];
  createdContactIds: string[];
  createdReportIds: string[];
  createdAt: string;
}

const crmMigrationBatches = new Map<string, CrmMigrationBatchRecord>();

function hasDirectusAccess(): boolean {
  return Boolean(directusUrl && (directusAdminToken || latestAccessToken) && !isDirectusCircuitOpen());
}

function requireSuperAdmin(req: Request, res: Response): ReturnType<typeof getRequestUser> | null {
  const reqUser = getRequestUser(req);
  if (!reqUser.isAuthenticated) {
    res.status(401).json({ error: 'UNAUTHORIZED', message: 'لطفاً ابتدا وارد حساب کاربری خود شوید.' });
    return null;
  }
  if (!reqUser.isSuperAdmin) {
    res.status(403).json({
      error: 'FORBIDDEN',
      message: 'ابزار مهاجرت داده‌ها منحصراً برای سوپر ادمین مجاز است.',
    });
    return null;
  }
  return reqUser;
}

function cleanLegacyStr(val: any): string {
  if (val === null || val === undefined) return '';
  const s = String(val).trim();
  if (!s || s.toUpperCase() === 'NULL' || s === 'انتخاب کنید...' || s === 'انتخاب کنید') return '';
  return s;
}

function cleanMultilineReport(val: any): string {
  if (val === null || val === undefined) return '';
  const s = String(val).replace(/\r\n/g, '\n').replace(/\r/g, '\n').trim();
  if (!s || s.toUpperCase() === 'NULL') return '';
  return s;
}

function deterministicTenantUUID(tenantNum: number, entity: string, key: string): string {
  const hash = crypto
    .createHash('sha256')
    .update(`alphadesk-crm-v2:${tenantNum}:${entity}:${String(key || '').trim()}`)
    .digest('hex');
  return `${hash.substring(0, 8)}-${hash.substring(8, 12)}-4${hash.substring(13, 16)}-a${hash.substring(17, 20)}-${hash.substring(20, 32)}`;
}

function jalaliToGregorianDate(jy: number, jm: number, jd: number, hour = 12, min = 0): Date | null {
  if (!Number.isInteger(jy) || !Number.isInteger(jm) || !Number.isInteger(jd)) return null;
  if (jy < 1300 || jy > 1500 || jm < 1 || jm > 12 || jd < 1 || jd > 31) return null;

  let gy = jy <= 979 ? 621 : 1600;
  let jYear = jy <= 979 ? jy : jy - 979;
  let days =
    365 * jYear +
    Math.floor(jYear / 33) * 8 +
    Math.floor(((jYear % 33) + 3) / 4) +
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
  const salA = [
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
  let gm = 1;
  let rem = gd;
  while (gm <= 12 && rem > salA[gm]) {
    rem -= salA[gm];
    gm++;
  }
  // Convert Tehran local time (UTC+03:30) to UTC timestamp
  const safeHour = Math.min(23, Math.max(0, hour));
  const safeMin = Math.min(59, Math.max(0, min));
  const utcMs = Date.UTC(gy, gm - 1, rem, safeHour, safeMin, 0) - 210 * 60 * 1000;
  return new Date(utcMs);
}

function parseLegacyTimestamp(val: any): string | null {
  const raw = cleanLegacyStr(val);
  if (!raw) return null;

  // 1. Gregorian ISO or MySQL datetime: 2025-11-08 09:03:55
  const mysqlMatch = raw.match(/^((?:19|20)\d{2})-(\d{2})-(\d{2})(?:[T\s]+(\d{2}):(\d{2})(?::(\d{2}))?)?/);
  if (mysqlMatch) {
    const isoLike = mysqlMatch[4]
      ? `${mysqlMatch[1]}-${mysqlMatch[2]}-${mysqlMatch[3]}T${mysqlMatch[4]}:${mysqlMatch[5]}:${mysqlMatch[6] || '00'}+03:30`
      : `${mysqlMatch[1]}-${mysqlMatch[2]}-${mysqlMatch[3]}T09:00:00+03:30`;
    const d = new Date(isoLike);
    if (!isNaN(d.getTime())) return d.toISOString();
  }

  // 2. Compact Jalali + time: 14040817-0903
  const compactTime = raw.match(/^(1[34]\d{2})(\d{2})(\d{2})-(\d{2})(\d{2})/);
  if (compactTime) {
    const d = jalaliToGregorianDate(
      parseInt(compactTime[1], 10),
      parseInt(compactTime[2], 10),
      parseInt(compactTime[3], 10),
      parseInt(compactTime[4], 10),
      parseInt(compactTime[5], 10)
    );
    if (d && !isNaN(d.getTime())) return d.toISOString();
  }

  // 3. Compact 8-digit Jalali: 14050917
  if (/^1[34]\d{6}$/.test(raw)) {
    const d = jalaliToGregorianDate(
      parseInt(raw.slice(0, 4), 10),
      parseInt(raw.slice(4, 6), 10),
      parseInt(raw.slice(6, 8), 10),
      12,
      0
    );
    if (d && !isNaN(d.getTime())) return d.toISOString();
  }

  // 4. Slash/dash Jalali with optional time (handles double spaces like "1404/08/17  10:35")
  const slashJalali = raw.match(/^(1[34]\d{2})[\/\-](\d{1,2})[\/\-](\d{1,2})(?:\s+(\d{1,2}):(\d{1,2}))?/);
  if (slashJalali) {
    const d = jalaliToGregorianDate(
      parseInt(slashJalali[1], 10),
      parseInt(slashJalali[2], 10),
      parseInt(slashJalali[3], 10),
      slashJalali[4] ? parseInt(slashJalali[4], 10) : 10,
      slashJalali[5] ? parseInt(slashJalali[5], 10) : 0
    );
    if (d && !isNaN(d.getTime())) return d.toISOString();
  }

  // 5. Fallback native Date parse (e.g., 6/13/26)
  const fallback = new Date(raw);
  if (!isNaN(fallback.getTime())) return fallback.toISOString();
  return null;
}

function normalizeLegacyStatus(rawStatus?: string | null, isBlacklisted = false): string {
  if (isBlacklisted) return 'لیست سیاه';
  const s = cleanLegacyStr(rawStatus);
  if (!s) return 'تماس برقرار نشده';
  if (
    s === 'اصلا تماس برقرار نشده' ||
    s === 'اصلاً تماس برقرار نشده' ||
    s === 'تماس نگرفته' ||
    s === 'تماس برقرار نشده' ||
    s === 'بدون تماس'
  ) {
    return 'تماس برقرار نشده';
  }
  if (s === 'پاسخ نمیدهد' || s === 'پاسخ نمی‌دهد' || s === 'پاسخ نداد' || s === 'جواب نمیدهد') {
    return 'پاسخ نمیدهد';
  }
  if (s === 'نمیخواد' || s === 'نمی‌خواهد' || s === 'نمی خواهد' || s === 'عدم تمایل') {
    return 'نمیخواد';
  }
  if (s === 'پیگیری قبل از انقضا' || s === 'پیگیری قبل از انقضاء') {
    return 'پیگیری قبل از انقضا';
  }
  if (s === 'پیگیری بلند مدت' || s === 'پیگیری بلندمدت') {
    return 'پیگیری بلند مدت';
  }
  if (s === 'پیگیری قرارداد') return 'پیگیری قرارداد';
  if (s === 'پیش نویس قرارداد' || s === 'پیش‌نویس قرارداد') return 'پیش نویس قرارداد';
  if (s === 'قرارداد' || s === 'قرارداد / فاکتور' || s === 'قرارداد/فاکتور' || s === 'فاکتور') {
    return 'قرارداد';
  }
  if (s === 'لیست سیاه') return 'لیست سیاه';
  return s;
}

function normalizeRatingToTenScale(rawVal: any): number {
  const s = cleanLegacyStr(rawVal);
  if (!s) return 5;
  const num = parseFloat(s);
  if (isNaN(num)) return 5;
  if (num <= 0) return 0;
  // Legacy CRM uses 0-20 rating scale (e.g., 15, 18); scale > 10 smoothly down to 1-10
  if (num > 10) {
    return Math.min(10, Math.max(1, Math.round(num / 2)));
  }
  return Math.min(10, Math.max(0, Math.round(num)));
}

function splitAndNormalizePhones(rawVal: any, minDigits = 8): string[] {
  const cleaned = cleanLegacyStr(rawVal);
  if (!cleaned) return [];
  const parts = cleaned.split(/[,،;\n\r\s]+/);
  const result: string[] = [];
  for (const part of parts) {
    const norm = normalizeContactValue(part);
    const digits = norm.replace(/\D/g, '');
    if (norm && digits.length >= minDigits && !result.includes(norm)) {
      result.push(norm);
    }
  }
  return result;
}

// POST /api/migration/import-crm-negotiations
router.post('/import-crm-negotiations', async (req: Request, res: Response) => {
  const reqUser = requireSuperAdmin(req, res);
  if (!reqUser) return;

  const {
    tenant_id,
    customerRows = [],
    reportRows = [],
    uidMappings = {},
    selectedUids = null,
    pilotMode = false,
    mergeByPhone = true,
    createMissingCustomers = true,
    batchId: incomingBatchId,
  } = req.body || {};

  const targetTenantId = String(tenant_id || '').trim();
  if (!targetTenantId || targetTenantId === 'all') {
    return res.status(400).json({
      error: 'TENANT_REQUIRED',
      message: 'لطفاً یک سازمان مشخص را برای ایمپورت انتخاب کنید (حالت «همه سازمان‌ها» مجاز نیست).',
    });
  }

  const targetTenantNum = resolveDirectusTenantId(targetTenantId);
  if (!targetTenantNum || targetTenantNum <= 0) {
    return res.status(400).json({
      error: 'INVALID_TENANT',
      message: 'شناسه سازمان انتخاب‌شده معتبر نیست.',
    });
  }

  if (!Array.isArray(customerRows) || !Array.isArray(reportRows)) {
    return res.status(400).json({
      error: 'INVALID_PAYLOAD',
      message: 'فرمت داده‌های ارسالی مشتریان یا گزارش‌های مذاکره معتبر نیست.',
    });
  }

  if (customerRows.length > MAX_CUSTOMERS_PER_REQUEST || reportRows.length > MAX_REPORTS_PER_REQUEST) {
    return res.status(400).json({
      error: 'CHUNK_TOO_LARGE',
      message: `حداکثر ${MAX_CUSTOMERS_PER_REQUEST} مشتری و ${MAX_REPORTS_PER_REQUEST} گزارش در هر بسته مجاز است.`,
    });
  }

  const batchId = String(incomingBatchId || '').trim() || `crm-${Date.now()}-${crypto.randomBytes(3).toString('hex')}`;
  const selectedUidSet: Set<string> | null =
    Array.isArray(selectedUids) && selectedUids.length > 0
      ? new Set(selectedUids.map((u: any) => String(u).trim()).filter(Boolean))
      : null;

  // 1. Fetch personnel STRICTLY within targetTenantNum
  const tenantPersonnelMapById = new Map<string, any>();
  const tenantPersonnelMapByLegacyPid = new Map<string, any>();

  const localTenantPersonnel = personnelData.filter((p) =>
    matchesTenant(p.tenant_id, targetTenantId) || Number(p.tenant_id) === targetTenantNum
  );
  for (const p of localTenantPersonnel) {
    if (p.id) tenantPersonnelMapById.set(String(p.id), p);
    if ((p as any).personnel_id !== undefined && (p as any).personnel_id !== null && String((p as any).personnel_id).trim() !== '') {
      tenantPersonnelMapByLegacyPid.set(String((p as any).personnel_id).trim(), p);
    }
  }

  if (hasDirectusAccess()) {
    try {
      const pRes = await directusFetchAllPages(
        `/items/personnel?filter[tenant_id][_eq]=${encodeURIComponent(String(targetTenantNum))}&fields=id,name,username,email,phone,personnel_id,role,status,tenant_id&limit=1000`
      );
      const pList = Array.isArray(pRes) ? pRes : Array.isArray(pRes?.data) ? pRes.data : [];
      for (const p of pList) {
        if (p?.id) {
          tenantPersonnelMapById.set(String(p.id), p);
          if (p.personnel_id !== undefined && p.personnel_id !== null && String(p.personnel_id).trim() !== '') {
            tenantPersonnelMapByLegacyPid.set(String(p.personnel_id).trim(), p);
          }
        }
      }
    } catch (err: any) {
      console.warn('[CrmMigration] Directus personnel fetch warning:', err?.message || err);
    }
  }

  const resolvePersonnelForUid = (rawUid: any): { personnel: any | null; skippedByMapping: boolean } => {
    const uid = cleanLegacyStr(rawUid);
    if (!uid || uid === '0') return { personnel: null, skippedByMapping: false };

    const explicit = uidMappings && typeof uidMappings === 'object' ? String(uidMappings[uid] || '').trim() : '';
    if (explicit === '__skip__') {
      return { personnel: null, skippedByMapping: true };
    }
    if (explicit && tenantPersonnelMapById.has(explicit)) {
      return { personnel: tenantPersonnelMapById.get(explicit), skippedByMapping: false };
    }
    if (tenantPersonnelMapByLegacyPid.has(uid)) {
      return { personnel: tenantPersonnelMapByLegacyPid.get(uid), skippedByMapping: false };
    }
    return { personnel: null, skippedByMapping: false };
  };

  // 2. Fetch existing customers & reports STRICTLY within targetTenantNum
  const existingCustomerById = new Map<string, any>();
  const existingCustomerByPhone = new Map<string, any>();
  const existingReportIds = new Set<string>();

  for (const c of customersData) {
    if (matchesTenant(c.tenant_id, targetTenantId) || Number(c.tenant_id) === targetTenantNum) {
      existingCustomerById.set(String(c.id), c);
      if (mergeByPhone) {
        for (const ph of [...(c.mobile_numbers || []), ...(c.landline_numbers || [])]) {
          const norm = normalizeContactValue(ph);
          if (norm && !existingCustomerByPhone.has(norm)) existingCustomerByPhone.set(norm, c);
        }
      }
    }
  }
  for (const r of reportsData) {
    if (matchesTenant(r.tenant_id, targetTenantId) || Number(r.tenant_id) === targetTenantNum) {
      existingReportIds.add(String(r.id));
    }
  }

  if (hasDirectusAccess()) {
    try {
      const [cRes, rRes] = await Promise.all([
        directusFetchAllPages(
          `/items/customers?filter[tenant_id][_eq]=${encodeURIComponent(String(targetTenantNum))}&fields=id,company_name,mobile_numbers,landline_numbers,assigned_marketer_id,assigned_marketer_name,next_followup_date&limit=2000`
        ).catch(() => ({ data: [] })),
        directusFetchAllPages(
          `/items/customer_reports?filter[tenant_id][_eq]=${encodeURIComponent(String(targetTenantNum))}&fields=id&limit=2000`
        ).catch(() => ({ data: [] })),
      ]);
      const cList = Array.isArray(cRes) ? cRes : Array.isArray(cRes?.data) ? cRes.data : [];
      const rList = Array.isArray(rRes) ? rRes : Array.isArray(rRes?.data) ? rRes.data : [];
      for (const c of cList) {
        if (!c?.id) continue;
        existingCustomerById.set(String(c.id), c);
        if (mergeByPhone) {
          const phones = [
            ...(Array.isArray(c.mobile_numbers) ? c.mobile_numbers : []),
            ...(Array.isArray(c.landline_numbers) ? c.landline_numbers : []),
          ];
          for (const ph of phones) {
            const norm = normalizeContactValue(ph);
            if (norm && !existingCustomerByPhone.has(norm)) {
              existingCustomerByPhone.set(norm, c);
            }
          }
        }
      }
      for (const r of rList) {
        if (r?.id) existingReportIds.add(String(r.id));
      }
    } catch (err: any) {
      console.warn('[CrmMigration] Directus existing records fetch warning:', err?.message || err);
    }
  }

  // Apply selectedUids filter + pilotMode cap
  let filteredCustomers = customerRows.filter((row: any) => {
    const uid = cleanLegacyStr(row.uid);
    if (selectedUidSet && uid && !selectedUidSet.has(uid)) return false;
    return true;
  });

  let filteredReports = reportRows.filter((row: any) => {
    const uid = cleanLegacyStr(row.uid);
    if (selectedUidSet && uid && !selectedUidSet.has(uid)) return false;
    return true;
  });

  if (pilotMode) {
    if (filteredCustomers.length > 0) {
      filteredCustomers = filteredCustomers.slice(0, 5);
      const pilotCallIds = new Set(
        filteredCustomers.map((c: any) => cleanLegacyStr(c.CallID || c.callid)).filter(Boolean)
      );
      const linkedReports = filteredReports.filter((r: any) =>
        pilotCallIds.has(cleanLegacyStr(r.CallID || r.callid))
      );
      filteredReports = linkedReports.length > 0 ? linkedReports.slice(0, 15) : filteredReports.slice(0, 5);
    } else {
      filteredReports = filteredReports.slice(0, 5);
    }
  }

  const callIdToCustomerId = new Map<string, string>();
  const customersToInsert: any[] = [];
  const contactsToInsert: any[] = [];
  const reportsToInsert: any[] = [];
  const customerLatestFollowup = new Map<string, { reportDateMs: number; nextFollowIso: string }>();

  let importedCustomersCount = 0;
  let mergedExistingCustomersCount = 0;
  let skippedCustomersCount = 0;
  let importedContactsCount = 0;
  let importedReportsCount = 0;
  let skippedReportsCount = 0;
  let createdOrphanCustomersCount = 0;
  const unmatchedUids = new Set<string>();
  const errors: string[] = [];

  // 3. Process Customers
  for (const r of filteredCustomers) {
    const callId = cleanLegacyStr(r.CallID || r.callid || r.id);
    const uid = cleanLegacyStr(r.uid);
    const { personnel: matchedP, skippedByMapping } = resolvePersonnelForUid(uid);
    if (skippedByMapping) {
      skippedCustomersCount++;
      continue;
    }
    if (uid && uid !== '0' && !matchedP) {
      unmatchedUids.add(uid);
    }

    const mobileNumbers = splitAndNormalizePhones(
      [r.mobiles, r.mobile_numbers, r.managerPhone].filter(Boolean).join(','),
      8
    );
    const landlineNumbers = splitAndNormalizePhones(r.phonelines || r.landline_numbers, 4);
    const managerPhones = splitAndNormalizePhones(r.managerPhone, 4);
    const allLookupPhones = [...mobileNumbers, ...landlineNumbers];

    const deterministicId = callId
      ? deterministicTenantUUID(targetTenantNum, 'customer', callId)
      : crypto.randomUUID();

    // Check existing by deterministic ID first
    if (existingCustomerById.has(deterministicId)) {
      if (callId) callIdToCustomerId.set(callId, deterministicId);
      skippedCustomersCount++;
      continue;
    }

    // Check existing by normalized phone inside same tenant
    if (mergeByPhone && allLookupPhones.length > 0) {
      let existingMatch: any = null;
      for (const ph of allLookupPhones) {
        if (existingCustomerByPhone.has(ph)) {
          existingMatch = existingCustomerByPhone.get(ph);
          break;
        }
      }
      if (existingMatch) {
        if (callId) callIdToCustomerId.set(callId, String(existingMatch.id));
        mergedExistingCustomersCount++;
        continue;
      }
    }

    const companyName =
      cleanLegacyStr(r.CompanyName) ||
      cleanLegacyStr(r.marketName) ||
      cleanLegacyStr(r.managerName) ||
      mobileNumbers[0] ||
      landlineNumbers[0] ||
      (callId ? `مشتری ${callId}` : 'مشتری بدون نام');

    const managerName = cleanLegacyStr(r.managerName);
    const businessType = cleanLegacyStr(r.job || r.business_type);
    const province = cleanLegacyStr(r.province);
    const city = cleanLegacyStr(r.city);
    const isBlacklisted = ['yes', '1', 'true'].includes(cleanLegacyStr(r.blackList).toLowerCase());
    const status = normalizeLegacyStatus(r.lastStat || r.status, isBlacklisted);
    const deadlineIso = parseLegacyTimestamp(r.expire || r.assignment_deadline);
    const isExpired = Boolean(
      status !== 'قرارداد' &&
        status !== 'لیست سیاه' &&
        deadlineIso &&
        Date.now() > new Date(deadlineIso).getTime()
    );
    const dateCreated =
      parseLegacyTimestamp(r.created) ||
      parseLegacyTimestamp(r.InsertRecDate) ||
      new Date().toISOString();

    const instaRaw = cleanLegacyStr(r.instaID);
    const instaList = instaRaw ? [instaRaw.replace(/^@/, '')] : [];
    const telegRaw = cleanLegacyStr(r.telegID);
    const telegList = telegRaw ? [telegRaw.replace(/^@/, '')] : [];
    const tlgPhone = normalizeContactValue(cleanLegacyStr(r.tlgMobile)) || '';
    const emailsRaw = cleanLegacyStr(r.emails);
    const emailList = emailsRaw
      ? emailsRaw
          .split(/[,;\s]+/)
          .map((e) => e.trim().toLowerCase())
          .filter((e) => e.includes('@'))
      : [];
    const websitesList = [cleanLegacyStr(r.website), cleanLegacyStr(r.marketingWebsite)].filter(Boolean);

    const custObj: any = {
      id: deterministicId,
      company_name: companyName,
      business_type: businessType,
      province,
      city,
      manager_name: managerName,
      manager_phones: managerPhones,
      mobile_numbers: mobileNumbers,
      landline_numbers: landlineNumbers,
      telegram_phone: tlgPhone,
      telegram_ids: telegList,
      instagram_ids: instaList,
      emails: emailList,
      websites: websitesList,
      assigned_marketer_id: matchedP ? String(matchedP.id) : null,
      assigned_marketer_name: matchedP ? String(matchedP.name) : null,
      assignment_deadline: deadlineIso,
      status,
      is_expired: isExpired,
      tenant_id: targetTenantNum,
      date_created: dateCreated,
    };

    if (callId) callIdToCustomerId.set(callId, deterministicId);
    existingCustomerById.set(deterministicId, custObj);
    for (const ph of allLookupPhones) {
      if (!existingCustomerByPhone.has(ph)) existingCustomerByPhone.set(ph, custObj);
    }

    customersToInsert.push(custObj);
    importedCustomersCount++;

    // Build customer_contacts rows
    const pushContact = (channelType: string, value: string, normalized: string, isPrimary: boolean) => {
      const cId = deterministicTenantUUID(
        targetTenantNum,
        'contact',
        `${deterministicId}:${channelType}:${normalized || value}`
      );
      contactsToInsert.push({
        id: cId,
        customer_id: deterministicId,
        channel_type: channelType,
        value,
        normalized_value: normalized || value,
        contact_name: managerName || companyName,
        is_primary: isPrimary,
        tenant_id: targetTenantNum,
        date_created: dateCreated,
      });
      importedContactsCount++;
    };

    mobileNumbers.forEach((m, idx) => pushContact('mobile', m, m, idx === 0));
    landlineNumbers.forEach((l) => pushContact('landline', l, l, false));
    instaList.forEach((ig) => pushContact('instagram', ig, ig, false));
    telegList.forEach((tg) => pushContact('telegram', tg, tg, false));
    if (tlgPhone) pushContact('telegram', tlgPhone, tlgPhone, false);
    emailList.forEach((em) => pushContact('email', em, em, false));
    websitesList.forEach((wb) => pushContact('website', wb, wb.replace(/^https?:\/\//i, ''), false));
  }

  // 4. Process Negotiation Reports
  for (let idx = 0; idx < filteredReports.length; idx++) {
    const r = filteredReports[idx];
    const legacyRepId = cleanLegacyStr(r.ID || r.id);
    const callId = cleanLegacyStr(r.CallID || r.callid);
    const uid = cleanLegacyStr(r.uid);
    const { personnel: matchedP, skippedByMapping } = resolvePersonnelForUid(uid);
    if (skippedByMapping) {
      skippedReportsCount++;
      continue;
    }
    if (uid && uid !== '0' && !matchedP) {
      unmatchedUids.add(uid);
    }

    const repText = cleanMultilineReport(r.report || r.report_text) || 'ثبت پیگیری';
    const rawNegotiator = cleanLegacyStr(r.negotiator || r.negotiator_name);
    const callNum = normalizeContactValue(cleanLegacyStr(r.callNum || r.negotiation_phone)) || '';
    const status = normalizeLegacyStatus(r.status || r.negotiation_status, false);
    const score = normalizeRatingToTenScale(r.rating ?? r.negotiation_score);
    const nextFollowIso = parseLegacyTimestamp(r.nextFollow || r.next_followup_date);
    const dateCreated =
      parseLegacyTimestamp(r.insertDate) ||
      parseLegacyTimestamp(r.dateTime) ||
      parseLegacyTimestamp(r.updateDate) ||
      new Date().toISOString();

    const repId = deterministicTenantUUID(
      targetTenantNum,
      'report',
      legacyRepId ? `${legacyRepId}:${callId}` : `${idx}:${callId}:${dateCreated}:${repText.slice(0, 40)}`
    );

    if (existingReportIds.has(repId)) {
      skippedReportsCount++;
      continue;
    }

    // Resolve Customer strictly inside targetTenantNum
    let matchedCustomerId: string | null = null;
    if (callId && callIdToCustomerId.has(callId)) {
      matchedCustomerId = callIdToCustomerId.get(callId)!;
    }
    if (!matchedCustomerId && callId) {
      const detCustId = deterministicTenantUUID(targetTenantNum, 'customer', callId);
      if (existingCustomerById.has(detCustId)) {
        matchedCustomerId = detCustId;
        callIdToCustomerId.set(callId, detCustId);
      }
    }
    if (!matchedCustomerId && callNum && existingCustomerByPhone.has(callNum)) {
      matchedCustomerId = String(existingCustomerByPhone.get(callNum).id);
    }

    if (!matchedCustomerId) {
      if (!createMissingCustomers) {
        skippedReportsCount++;
        continue;
      }
      const orphanCustId = callId
        ? deterministicTenantUUID(targetTenantNum, 'customer', callId)
        : crypto.randomUUID();

      const orphanCust: any = {
        id: orphanCustId,
        company_name: callNum ? `مشتری ${callNum}` : `مشتری کد ${callId || legacyRepId || 'جدید'}`,
        business_type: '',
        province: '',
        city: '',
        manager_name: rawNegotiator || '',
        manager_phones: [],
        mobile_numbers: callNum ? [callNum] : [],
        landline_numbers: [],
        assigned_marketer_id: matchedP ? String(matchedP.id) : null,
        assigned_marketer_name: matchedP ? String(matchedP.name) : null,
        assignment_deadline: null,
        status: status || 'پیگیری قبل از انقضا',
        is_expired: false,
        tenant_id: targetTenantNum,
        date_created: dateCreated,
      };
      existingCustomerById.set(orphanCustId, orphanCust);
      if (callId) callIdToCustomerId.set(callId, orphanCustId);
      if (callNum && !existingCustomerByPhone.has(callNum)) {
        existingCustomerByPhone.set(callNum, orphanCust);
      }
      customersToInsert.push(orphanCust);
      importedCustomersCount++;
      createdOrphanCustomersCount++;
      matchedCustomerId = orphanCustId;
    }

    const targetCust = existingCustomerById.get(matchedCustomerId);
    const createdBy = matchedP
      ? String(matchedP.id)
      : targetCust?.assigned_marketer_id
      ? String(targetCust.assigned_marketer_id)
      : null;
    const negotiatorName = matchedP
      ? String(matchedP.name)
      : rawNegotiator || targetCust?.assigned_marketer_name || 'کارشناس';

    const effectivePhone =
      callNum ||
      targetCust?.mobile_numbers?.[0] ||
      targetCust?.landline_numbers?.[0] ||
      '';

    const repObj: any = {
      id: repId,
      customer_id: matchedCustomerId,
      report_text: repText,
      negotiator_name: negotiatorName,
      created_by: createdBy,
      negotiation_phone: effectivePhone,
      negotiation_status: status,
      negotiation_score: score,
      next_followup_date: nextFollowIso,
      tenant_id: targetTenantNum,
      date_created: dateCreated,
    };

    existingReportIds.add(repId);
    reportsToInsert.push(repObj);
    importedReportsCount++;

    if (nextFollowIso) {
      const repMs = Date.parse(dateCreated) || 0;
      const prev = customerLatestFollowup.get(matchedCustomerId);
      if (!prev || repMs >= prev.reportDateMs) {
        customerLatestFollowup.set(matchedCustomerId, {
          reportDateMs: repMs,
          nextFollowIso,
        });
      }
    }
  }

  // 5. Persist to Directus in strict FK order (customers -> contacts -> reports)
  const createdCustomerIds: string[] = [];
  const createdContactIds: string[] = [];
  const createdReportIds: string[] = [];

  if (hasDirectusAccess()) {
    if (customersToInsert.length > 0) {
      try {
        await directusSafeBatchInsert('customers', customersToInsert, 40);
        customersToInsert.forEach((c) => createdCustomerIds.push(String(c.id)));
      } catch (err: any) {
        // Retry with minimal guaranteed Directus columns if any extended JSON field was rejected
        try {
          const minimalCustomers = customersToInsert.map((c) => ({
            id: c.id,
            company_name: c.company_name,
            business_type: c.business_type,
            province: c.province,
            city: c.city,
            manager_name: c.manager_name,
            mobile_numbers: c.mobile_numbers,
            landline_numbers: c.landline_numbers,
            assigned_marketer_id: c.assigned_marketer_id,
            assigned_marketer_name: c.assigned_marketer_name,
            assignment_deadline: c.assignment_deadline,
            status: c.status,
            is_expired: c.is_expired,
            tenant_id: c.tenant_id,
            date_created: c.date_created,
          }));
          await directusSafeBatchInsert('customers', minimalCustomers, 40);
          customersToInsert.forEach((c) => createdCustomerIds.push(String(c.id)));
        } catch (err2: any) {
          errors.push(`خطا در ثبت مشتریان در دایرکتوس: ${err2?.message || err?.message}`);
        }
      }
    }

    if (contactsToInsert.length > 0) {
      try {
        await directusSafeBatchInsert('customer_contacts', contactsToInsert, 50);
        contactsToInsert.forEach((c) => createdContactIds.push(String(c.id)));
      } catch (err: any) {
        console.warn('[CrmMigration] customer_contacts insert warning:', err?.message || err);
      }
    }

    if (reportsToInsert.length > 0) {
      try {
        await directusSafeBatchInsert('customer_reports', reportsToInsert, 50);
        reportsToInsert.forEach((r) => createdReportIds.push(String(r.id)));
      } catch (err: any) {
        // Retry without created_by ONLY if Directus rejected created_by schema/FK
        try {
          const fallbackReports = reportsToInsert.map(({ created_by: _cb, ...rest }) => rest);
          await directusSafeBatchInsert('customer_reports', fallbackReports, 50);
          reportsToInsert.forEach((r) => createdReportIds.push(String(r.id)));
        } catch (err2: any) {
          errors.push(`خطا در ثبت گزارش‌های مذاکره در دایرکتوس: ${err2?.message || err?.message}`);
        }
      }
    }

    // Best-effort sync of latest next_followup_date onto touched customers
    for (const [custId, info] of customerLatestFollowup.entries()) {
      try {
        await directusFetch(`/items/customers/${encodeURIComponent(custId)}`, {
          method: 'PATCH',
          body: JSON.stringify({ next_followup_date: info.nextFollowIso }),
        });
      } catch {
        // non-fatal
      }
    }
  } else {
    customersToInsert.forEach((c) => createdCustomerIds.push(String(c.id)));
    contactsToInsert.forEach((c) => createdContactIds.push(String(c.id)));
    reportsToInsert.forEach((r) => createdReportIds.push(String(r.id)));
  }

  // Update in-memory stores
  for (const c of customersToInsert) {
    if (!customersData.some((ec) => String(ec.id) === String(c.id))) {
      customersData.push(c);
    }
  }
  for (const ct of contactsToInsert) {
    if (!contactsData.some((ect) => String(ect.id) === String(ct.id))) {
      contactsData.push(ct as any);
    }
  }
  for (const rep of reportsToInsert) {
    if (!reportsData.some((er) => String(er.id) === String(rep.id))) {
      reportsData.push(rep);
    }
  }

  // Track batch for one-click rollback
  const existingBatch = crmMigrationBatches.get(batchId);
  if (existingBatch) {
    existingBatch.createdCustomerIds.push(...createdCustomerIds);
    existingBatch.createdContactIds.push(...createdContactIds);
    existingBatch.createdReportIds.push(...createdReportIds);
  } else {
    crmMigrationBatches.set(batchId, {
      batchId,
      tenantId: targetTenantId,
      tenantNum: targetTenantNum,
      createdCustomerIds: [...createdCustomerIds],
      createdContactIds: [...createdContactIds],
      createdReportIds: [...createdReportIds],
      createdAt: new Date().toISOString(),
    });
  }

  invalidateCustomersCache();
  invalidateReportsCache();

  return res.json({
    success: errors.length === 0 || importedCustomersCount > 0 || importedReportsCount > 0,
    batchId,
    pilotMode: Boolean(pilotMode),
    importedCustomersCount,
    mergedExistingCustomersCount,
    createdOrphanCustomersCount,
    skippedCustomersCount,
    importedContactsCount,
    importedReportsCount,
    skippedReportsCount,
    createdCustomerIds,
    createdContactIds,
    createdReportIds,
    unmatchedUids: Array.from(unmatchedUids),
    errors,
    message: `ایمپورت${pilotMode ? ' آزمایشی' : ''} انجام شد: ${importedCustomersCount} مشتری جدید${
      mergedExistingCustomersCount > 0 ? ` (${mergedExistingCustomersCount} ادغام با مشتری موجود)` : ''
    } و ${importedReportsCount} گزارش مذاکره ثبت شد.`,
  });
});

// POST /api/migration/rollback-crm-negotiations
router.post('/rollback-crm-negotiations', async (req: Request, res: Response) => {
  const reqUser = requireSuperAdmin(req, res);
  if (!reqUser) return;

  const {
    batchId,
    tenant_id,
    reportIds: fallbackReportIds = [],
    contactIds: fallbackContactIds = [],
    customerIds: fallbackCustomerIds = [],
  } = req.body || {};

  const savedBatch = batchId ? crmMigrationBatches.get(String(batchId)) : undefined;
  const targetTenantNum = savedBatch?.tenantNum || resolveDirectusTenantId(String(tenant_id || ''));

  const repIds = Array.from(
    new Set([...(savedBatch?.createdReportIds || []), ...(Array.isArray(fallbackReportIds) ? fallbackReportIds : [])])
  ).filter(Boolean);
  const ctIds = Array.from(
    new Set([...(savedBatch?.createdContactIds || []), ...(Array.isArray(fallbackContactIds) ? fallbackContactIds : [])])
  ).filter(Boolean);
  const custIds = Array.from(
    new Set([...(savedBatch?.createdCustomerIds || []), ...(Array.isArray(fallbackCustomerIds) ? fallbackCustomerIds : [])])
  ).filter(Boolean);

  if (repIds.length === 0 && ctIds.length === 0 && custIds.length === 0) {
    return res.status(404).json({
      success: false,
      message: 'رکوردی برای بازگردانی در این دسته یافت نشد.',
    });
  }

  let deletedReports = 0;
  let deletedContacts = 0;
  let deletedCustomers = 0;
  const errors: string[] = [];

  const deleteFromDirectusInChunks = async (collection: string, ids: string[]) => {
    let count = 0;
    for (let i = 0; i < ids.length; i += 50) {
      const chunk = ids.slice(i, i + 50);
      try {
        await directusFetch(`/items/${collection}`, {
          method: 'DELETE',
          body: JSON.stringify(chunk),
        });
        count += chunk.length;
      } catch {
        // Fallback one-by-one if bulk delete fails on already-deleted item
        for (const id of chunk) {
          try {
            await directusFetch(`/items/${collection}/${encodeURIComponent(id)}`, {
              method: 'DELETE',
            });
            count++;
          } catch {
            // ignore missing
          }
        }
      }
    }
    return count;
  };

  if (hasDirectusAccess()) {
    try {
      if (repIds.length > 0) deletedReports = await deleteFromDirectusInChunks('customer_reports', repIds);
      if (ctIds.length > 0) deletedContacts = await deleteFromDirectusInChunks('customer_contacts', ctIds);
      if (custIds.length > 0) deletedCustomers = await deleteFromDirectusInChunks('customers', custIds);
    } catch (err: any) {
      errors.push(err?.message || 'خطا در حذف رکوردها از دایرکتوس');
    }
  } else {
    deletedReports = repIds.length;
    deletedContacts = ctIds.length;
    deletedCustomers = custIds.length;
  }

  // Clean in-memory stores
  const repIdSet = new Set(repIds);
  const ctIdSet = new Set(ctIds);
  const custIdSet = new Set(custIds);

  for (let i = reportsData.length - 1; i >= 0; i--) {
    if (repIdSet.has(String(reportsData[i].id))) reportsData.splice(i, 1);
  }
  for (let i = contactsData.length - 1; i >= 0; i--) {
    if (ctIdSet.has(String(contactsData[i].id))) contactsData.splice(i, 1);
  }
  for (let i = customersData.length - 1; i >= 0; i--) {
    if (custIdSet.has(String(customersData[i].id))) customersData.splice(i, 1);
  }

  if (batchId) {
    crmMigrationBatches.delete(String(batchId));
  }

  invalidateCustomersCache();
  invalidateReportsCache();

  return res.json({
    success: true,
    tenantNum: targetTenantNum,
    deletedReports,
    deletedContacts,
    deletedCustomers,
    errors,
    message: `بازگردانی با موفقیت انجام شد: ${deletedReports} گزارش مذاکره و ${deletedCustomers} مشتری از این دسته حذف شدند.`,
  });
});

export default router;
