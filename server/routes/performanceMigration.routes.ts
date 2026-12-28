import { Router, Request, Response } from 'express';
import crypto from 'crypto';
import {
  directusUrl,
  directusAdminToken,
  latestAccessToken,
  personnelData,
  adminReportsData,
  setAdminReportsData,
  tenantsData,
} from '../config.ts';
import {
  directusFetch,
  directusFetchAllPages,
  directusSafeBatchInsert,
  isDirectusCircuitOpen,
} from '../directus/client.ts';
import { getRequestUser, matchesTenant } from '../middlewares/auth.middleware.ts';
import { resolveDirectusTenantId } from '../directus/sync.ts';
import { normalizeContactValue, normalizePersianString } from '../services/phoneNormalizer.ts';
import { AdministrativeReport } from '../types.ts';

const router = Router();

const MAX_PERSONNEL_PER_REQUEST = 300;
const MAX_REPORTS_PER_REQUEST = 400;

function hasDirectusAccess(): boolean {
  return Boolean(directusUrl && (directusAdminToken || latestAccessToken) && !isDirectusCircuitOpen());
}

function cleanLegacyStr(val: any): string {
  if (val === null || val === undefined) return '';
  const s = String(val).trim();
  if (!s || s.toUpperCase() === 'NULL') return '';
  return s;
}

function deterministicUUID(input: string): string {
  const hash = crypto.createHash('sha256').update('alphadesk-perf-migration:' + input).digest('hex');
  return `${hash.substring(0, 8)}-${hash.substring(8, 12)}-4${hash.substring(13, 16)}-a${hash.substring(17, 20)}-${hash.substring(20, 32)}`;
}

// Accurate Jalali to Gregorian conversion (returns YYYY-MM-DD)
function jalaliToGregorianYmd(jy: number, jm: number, jd: number): string | null {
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
  gy += Math.floor((days - 1) / 365);
  if (days > 365) days = (days - 1) % 365;

  let gd = days + 1;
  const salA = [0, 31, (gy % 4 === 0 && gy % 100 !== 0) || gy % 400 === 0 ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
  let gm = 1;
  while (gm <= 12 && gd > salA[gm]) {
    gd -= salA[gm];
    gm++;
  }
  return `${String(gy).padStart(4, '0')}-${String(gm).padStart(2, '0')}-${String(gd).padStart(2, '0')}`;
}

function parseReportDateYmd(rawDayOfReport: any, rawInsertDate: any, rawLastUpdate: any): string {
  const dayStr = cleanLegacyStr(rawDayOfReport).replace(/[^\d/-]/g, '');

  // Case 1: YYYY-MM-DD already Gregorian
  if (/^(19|20)\d{2}-\d{2}-\d{2}$/.test(dayStr)) {
    return dayStr;
  }

  // Case 2: 8-digit Jalali e.g. 14040817
  if (/^1[34]\d{6}$/.test(dayStr)) {
    const jy = parseInt(dayStr.slice(0, 4), 10);
    const jm = parseInt(dayStr.slice(4, 6), 10);
    const jd = parseInt(dayStr.slice(6, 8), 10);
    const conv = jalaliToGregorianYmd(jy, jm, jd);
    if (conv) return conv;
  }

  // Case 3: Slash/dash Jalali e.g. 1404/08/17
  const slashMatch = dayStr.match(/^(1[34]\d{2})[/-](\d{1,2})[/-](\d{1,2})$/);
  if (slashMatch) {
    const conv = jalaliToGregorianYmd(
      parseInt(slashMatch[1], 10),
      parseInt(slashMatch[2], 10),
      parseInt(slashMatch[3], 10)
    );
    if (conv) return conv;
  }

  // Fallback to insertdate or lastUpdate Gregorian prefix
  for (const fallback of [rawInsertDate, rawLastUpdate]) {
    const s = cleanLegacyStr(fallback);
    const isoMatch = s.match(/^((?:19|20)\d{2}-\d{2}-\d{2})/);
    if (isoMatch) return isoMatch[1];
  }

  return new Date().toISOString().slice(0, 10);
}

function parseIranTimestampIso(rawDate: any, fallbackYmd: string): string {
  const s = cleanLegacyStr(rawDate);
  if (s) {
    // Format: "2025-11-08 08:31:08" -> preserve local Asia/Tehran (+03:30) wall clock time
    const sqlMatch = s.match(/^(\d{4}-\d{2}-\d{2})[ T](\d{2}:\d{2}:\d{2})$/);
    if (sqlMatch) {
      const d = new Date(`${sqlMatch[1]}T${sqlMatch[2]}+03:30`);
      if (!isNaN(d.getTime())) return d.toISOString();
    }
    const parsed = new Date(s);
    if (!isNaN(parsed.getTime())) return parsed.toISOString();
  }
  const fallbackDate = new Date(`${fallbackYmd}T12:00:00+03:30`);
  return isNaN(fallbackDate.getTime()) ? new Date().toISOString() : fallbackDate.toISOString();
}

function authorizeTenantMigration(req: Request, res: Response, requestedTenantId: any): {
  ok: boolean;
  targetTenantId?: string;
  targetTenantNum?: number;
} {
  const reqUser = getRequestUser(req);
  if (!reqUser.isAuthenticated) {
    res.status(401).json({ error: 'UNAUTHORIZED', message: 'لطفاً ابتدا وارد حساب کاربری خود شوید.' });
    return { ok: false };
  }
  if (!reqUser.isSuperAdmin && !reqUser.isAdmin && !reqUser.isPersonnelAdmin) {
    res.status(403).json({ error: 'FORBIDDEN', message: 'فقط مدیر سیستم یا مدیر سازمان مجاز به مهاجرت داده است.' });
    return { ok: false };
  }

  const rawTenant = String(requestedTenantId || reqUser.tenantId || '').trim();
  if (!rawTenant || rawTenant === 'all') {
    res.status(400).json({
      error: 'TENANT_REQUIRED',
      message: 'لطفاً یک سازمان مشخص را به‌عنوان مقصد درون‌ریزی انتخاب کنید (در حالت «همه سازمان‌ها» امکان ایمپورت وجود ندارد).',
    });
    return { ok: false };
  }

  if (!reqUser.isSuperAdmin) {
    const allowedMatch = reqUser.allowedTenantIds.find((aid) => matchesTenant(aid, rawTenant));
    if (!allowedMatch) {
      res.status(403).json({
        error: 'FORBIDDEN_TENANT',
        message: 'شما مجاز به درون‌ریزی یا تغییر داده‌های این سازمان نیستید.',
      });
      return { ok: false };
    }
  }

  const targetTenantNum = resolveDirectusTenantId(rawTenant);
  const validTenantExists =
    rawTenant === 'default' ||
    rawTenant === '1' ||
    tenantsData.length === 0 ||
    tenantsData.some((t) => matchesTenant(t.id, rawTenant) || matchesTenant(t.slug, rawTenant));

  if ((!validTenantExists && !targetTenantNum) || targetTenantNum === null) {
    res.status(400).json({ error: 'INVALID_TENANT', message: 'سازمان مقصد معتبر نیست.' });
    return { ok: false };
  }

  return { ok: true, targetTenantId: rawTenant, targetTenantNum };
}

function toPersianDigitsServer(val: number | string): string {
  const map = ['۰', '۱', '۲', '۳', '۴', '۵', '۶', '۷', '۸', '۹'];
  return String(val).replace(/\d/g, (d) => map[Number(d)]);
}

const VALID_ROLES = new Set([
  'admin',
  'sales_manager',
  'marketer',
  'office_staff',
  'remote_task',
  'finance',
  'operator',
  'custom',
]);

function parseLegacyIntUid(rawUid: string): number | null {
  const s = String(rawUid || '').trim();
  if (!/^\d+$/.test(s)) return null;
  const n = Number(s);
  if (!Number.isSafeInteger(n) || n < 0 || n > 2147483647) return null;
  return n;
}

// POST /api/migration/import-performance-reports
router.post('/import-performance-reports', async (req: Request, res: Response) => {
  const { tenant_id, personnelRows, reportRows, uidMappings, dry_run } = req.body || {};

  const auth = authorizeTenantMigration(req, res, tenant_id);
  if (!auth.ok || !auth.targetTenantId || !auth.targetTenantNum) return;

  const targetTenantId = auth.targetTenantId;
  const targetTenantNum = auth.targetTenantNum;
  const isDryRun = Boolean(dry_run);

  const safePersonnelRows = Array.isArray(personnelRows) ? personnelRows : [];
  const safeReportRows = Array.isArray(reportRows) ? reportRows : [];
  const safeMappings: Record<string, { action?: string; existingPersonnelId?: string; role?: string }> =
    uidMappings && typeof uidMappings === 'object' ? uidMappings : {};

  if (safePersonnelRows.length > MAX_PERSONNEL_PER_REQUEST) {
    return res.status(400).json({
      error: 'CHUNK_TOO_LARGE',
      message: `حداکثر تعداد پرسنل در هر بسته ${MAX_PERSONNEL_PER_REQUEST} نفر است.`,
    });
  }
  if (safeReportRows.length > MAX_REPORTS_PER_REQUEST) {
    return res.status(400).json({
      error: 'CHUNK_TOO_LARGE',
      message: `حداکثر تعداد گزارش در هر بسته ${MAX_REPORTS_PER_REQUEST} رکورد است.`,
    });
  }

  try {
    // 1. Load existing personnel STRICTLY scoped to targetTenantId (never match foreign tenants!)
    let tenantPersonnel: any[] = personnelData.filter((p) => matchesTenant(p.tenant_id, targetTenantId));
    const allDirectusPersonnelIds = new Set<string>(personnelData.map((p) => String(p.id)));

    if (hasDirectusAccess()) {
      try {
        const allP = await directusFetchAllPages(
          '/items/personnel?fields=id,personnel_id,name,username,email,phone,role,status,tenant_id,national_id&limit=500'
        );
        const list = Array.isArray(allP) ? allP : [];
        for (const p of list) {
          if (p?.id) allDirectusPersonnelIds.add(String(p.id));
        }
        const directusTenantP = list.filter((p: any) => {
          const pTid = typeof p.tenant_id === 'object' && p.tenant_id !== null ? p.tenant_id.id : p.tenant_id;
          return matchesTenant(pTid, targetTenantId);
        });
        for (const dp of directusTenantP) {
          const existingIdx = tenantPersonnel.findIndex((tp) => String(tp.id) === String(dp.id));
          if (existingIdx >= 0) {
            tenantPersonnel[existingIdx] = { ...tenantPersonnel[existingIdx], ...dp };
          } else {
            tenantPersonnel.push(dp);
          }
        }
      } catch (err: any) {
        console.warn('[PerfMigration] Warning fetching Directus personnel:', err?.message || err);
      }
    }

    // Build tenant-scoped UID -> Personnel (Directus UUID + name) resolution map
    const uidMap = new Map<string, { id: string; name: string }>();
    const createdPersonnelIds: string[] = [];
    const personnelToInsert: any[] = [];
    const personnelIdBackfills: Array<{ id: string; personnel_id: number }> = [];
    let importedPersonnelCount = 0;
    let matchedExistingPersonnelCount = 0;
    let skippedPersonnelCount = 0;
    const errors: string[] = [];

    // Pre-populate uidMap from existing personnel in THIS tenant using Directus integer `personnel_id` FIRST
    for (const tp of tenantPersonnel) {
      const idStr = String(tp.id || '').trim();
      const nameStr = String(tp.name || '').trim();
      if (!idStr) continue;

      if (tp.personnel_id !== null && tp.personnel_id !== undefined && String(tp.personnel_id).trim() !== '') {
        uidMap.set(String(tp.personnel_id).trim(), { id: idStr, name: nameStr });
      }
      if ((tp as any).legacyUid) {
        uidMap.set(String((tp as any).legacyUid).trim(), { id: idStr, name: nameStr });
      }
    }

    // Apply explicit client mappings (e.g. user mapped uid -> existing personnel UUID in THIS tenant)
    for (const [uidKey, mapping] of Object.entries(safeMappings)) {
      const cleanUid = cleanLegacyStr(uidKey);
      if (!cleanUid || !mapping) continue;
      if (mapping.action === 'map' && mapping.existingPersonnelId) {
        const targetExisting = tenantPersonnel.find(
          (tp) => String(tp.id) === String(mapping.existingPersonnelId)
        );
        if (targetExisting) {
          uidMap.set(cleanUid, { id: String(targetExisting.id), name: String(targetExisting.name || 'پرسنل') });
        }
      }
    }

    // 2. Process personnelRows (create with valid UUID + integer personnel_id, or match strictly inside targetTenantId)
    for (const raw of safePersonnelRows) {
      const rawUid = cleanLegacyStr(raw.uid ?? raw.id);
      if (!rawUid) continue;
      const intLegacyUid = parseLegacyIntUid(rawUid);

      const userMapping = safeMappings[rawUid];
      if (userMapping?.action === 'skip') {
        skippedPersonnelCount++;
        continue;
      }

      if (userMapping?.action === 'map' && userMapping.existingPersonnelId) {
        const mappedExisting = tenantPersonnel.find(
          (tp) => String(tp.id) === String(userMapping.existingPersonnelId)
        );
        if (mappedExisting) {
          uidMap.set(rawUid, { id: String(mappedExisting.id), name: String(mappedExisting.name || 'پرسنل') });
          if (!isDryRun && intLegacyUid !== null && (mappedExisting.personnel_id === null || mappedExisting.personnel_id === undefined)) {
            mappedExisting.personnel_id = intLegacyUid;
            personnelIdBackfills.push({ id: String(mappedExisting.id), personnel_id: intLegacyUid });
          }
          matchedExistingPersonnelCount++;
          continue;
        }
      }

      const fname = cleanLegacyStr(raw.fname);
      const lname = cleanLegacyStr(raw.lname);
      const rawUsername = cleanLegacyStr(raw.username);
      const cleanUsername = rawUsername || `user_t${targetTenantNum}_${rawUid}`;
      const fullName = cleanLegacyStr(raw.name) || `${fname} ${lname}`.trim() || cleanUsername;
      const normFullName = normalizePersianString(fullName);

      // Extract phone (also rescue phone if mistakenly placed in incomingDate like 09117041518)
      const rawContacts = cleanLegacyStr(raw.contacts || raw.phone);
      const rawIncoming = cleanLegacyStr(raw.incomingDate);
      const phoneCandidates = rawContacts
        .split(/[,;\s]+/)
        .map((c) => normalizeContactValue(c))
        .filter((c) => c && c.length >= 8);
      if (phoneCandidates.length === 0 && /^09\d{9}$/.test(rawIncoming)) {
        phoneCandidates.push(rawIncoming);
      }
      const normPhone = phoneCandidates[0] || '';
      const cleanEmail = cleanLegacyStr(raw.email).toLowerCase();
      const rawNationalId = cleanLegacyStr(raw.code || raw.shenasname);
      const nationalId = rawNationalId.length >= 4 ? rawNationalId : null;

      // Always generate a valid RFC-4122 UUID scoped to (tenant, uid) so Directus UUID PK accepts it cleanly
      const deterministicPersonnelUuid = deterministicUUID(`personnel:t${targetTenantNum}:${rawUid}`);

      // Match ONLY inside THIS tenant:
      // 1) Directus integer `personnel_id` match
      // 2) Deterministic tenant-scoped UUID match
      // 3) Exact username match
      // 4) Exact normalized full name match
      // (NEVER match by email alone since multiple staff can share one email!)
      const existingInTenant = tenantPersonnel.find((tp) => {
        if (
          intLegacyUid !== null &&
          tp.personnel_id !== null &&
          tp.personnel_id !== undefined &&
          Number(tp.personnel_id) === intLegacyUid
        ) {
          return true;
        }
        if (String(tp.id) === deterministicPersonnelUuid) return true;
        if (rawUsername && tp.username && String(tp.username).trim().toLowerCase() === rawUsername.toLowerCase()) {
          return true;
        }
        if (normFullName && tp.name && normalizePersianString(tp.name) === normFullName) {
          return true;
        }
        return false;
      });

      if (existingInTenant) {
        uidMap.set(rawUid, { id: String(existingInTenant.id), name: String(existingInTenant.name || fullName) });
        if (!isDryRun && intLegacyUid !== null && (existingInTenant.personnel_id === null || existingInTenant.personnel_id === undefined)) {
          existingInTenant.personnel_id = intLegacyUid;
          personnelIdBackfills.push({ id: String(existingInTenant.id), personnel_id: intLegacyUid });
        }
        matchedExistingPersonnelCount++;
        continue;
      }

      // Determine role safely
      const requestedRole = userMapping?.role && VALID_ROLES.has(userMapping.role) ? userMapping.role : null;
      const defaultRole =
        String(raw.userlevel) === '0' || raw.role === 'admin'
          ? 'admin'
          : 'office_staff';
      const finalRole = requestedRole || defaultRole;
      const isActive = !(String(raw.active) === '0' || raw.active === false || raw.status === 'inactive');

      // Ensure unique valid UUID even if somehow taken
      let newPId = deterministicPersonnelUuid;
      if (allDirectusPersonnelIds.has(newPId)) {
        newPId = crypto.randomUUID();
      }

      const newPersonnelObj: any = {
        id: newPId,
        personnel_id: intLegacyUid,
        name: fullName,
        username: cleanUsername,
        email: cleanEmail || `${cleanUsername}@org${targetTenantNum}.alphadesk.ir`,
        phone: normPhone,
        role: finalRole,
        status: isActive ? 'active' : 'inactive',
        active: isActive,
        tenant_id: targetTenantNum,
        national_id: nationalId,
        permissions: {
          allowed_menus:
            finalRole === 'admin'
              ? ['dashboard', 'customers', 'free_customers', 'reports', 'analytics', 'admin_reports', 'team', 'personal_portal']
              : ['dashboard', 'admin_reports', 'personal_portal'],
          allowed_tenant_ids: [String(targetTenantId)],
          report_view_scope: finalRole === 'admin' ? 'all' : 'own_only',
        },
        legacyUid: rawUid,
      };

      uidMap.set(rawUid, { id: newPId, name: fullName });
      allDirectusPersonnelIds.add(newPId);
      tenantPersonnel.push(newPersonnelObj);

      if (!isDryRun) {
        personnelData.push({
          ...newPersonnelObj,
          tenant_id: String(targetTenantId),
        });
        personnelToInsert.push({
          id: newPersonnelObj.id,
          personnel_id: intLegacyUid,
          name: newPersonnelObj.name,
          username: newPersonnelObj.username,
          email: newPersonnelObj.email,
          phone: newPersonnelObj.phone,
          role: newPersonnelObj.role,
          status: newPersonnelObj.status,
          tenant_id: targetTenantNum,
          national_id: newPersonnelObj.national_id,
          permissions: newPersonnelObj.permissions,
        });
        createdPersonnelIds.push(newPId);
      }
      importedPersonnelCount++;
    }

    // Backfill Directus `personnel_id` integer on matched existing personnel in THIS tenant when empty
    if (!isDryRun && hasDirectusAccess() && personnelIdBackfills.length > 0) {
      for (const bf of personnelIdBackfills) {
        try {
          await directusFetch(`/items/personnel/${encodeURIComponent(bf.id)}`, {
            method: 'PATCH',
            body: JSON.stringify({ personnel_id: bf.personnel_id }),
          });
          const memIdx = personnelData.findIndex((p) => String(p.id) === bf.id);
          if (memIdx >= 0) personnelData[memIdx].personnel_id = bf.personnel_id;
        } catch (bfErr: any) {
          console.warn(`[PerfMigration] Optional personnel_id backfill skipped for ${bf.id}:`, bfErr?.message || bfErr);
        }
      }
    }

    if (!isDryRun && hasDirectusAccess() && personnelToInsert.length > 0) {
      try {
        await directusSafeBatchInsert('personnel', personnelToInsert, 20);
      } catch (err: any) {
        const msg = String(err?.message || '').toLowerCase();
        // Fallback without permissions JSON (and only strip personnel_id if Directus explicitly rejects it)
        try {
          const minimal = personnelToInsert.map(({ permissions: _p, personnel_id, ...rest }) =>
            msg.includes('personnel_id') ? rest : { ...rest, personnel_id }
          );
          await directusSafeBatchInsert('personnel', minimal, 20);
        } catch (err2: any) {
          errors.push(`خطا در ثبت پرسنل در دایرکتوس: ${err2?.message || err?.message}`);
        }
      }
    }

    // 3. Load existing report IDs for THIS tenant to guarantee 100% idempotency (zero duplicates!)
    const existingReportIds = new Set<string>(
      adminReportsData
        .filter((r) => matchesTenant(r.tenant_id, targetTenantId))
        .map((r) => String(r.id))
    );

    if (safeReportRows.length > 0 && hasDirectusAccess()) {
      try {
        const directusReports = await directusFetchAllPages(
          `/items/administrative_reports?fields=id,tenant_id&filter[tenant_id][_eq]=${encodeURIComponent(String(targetTenantNum))}&limit=1000`
        );
        if (Array.isArray(directusReports)) {
          for (const dr of directusReports) {
            if (dr?.id) existingReportIds.add(String(dr.id));
          }
        }
      } catch (err: any) {
        console.warn('[PerfMigration] Warning fetching existing report IDs:', err?.message || err);
      }
    }

    // 4. Transform & validate report rows
    const reportsToInsertDirectus: any[] = [];
    const reportsToInsertMemory: AdministrativeReport[] = [];
    const createdReportIds: string[] = [];
    let importedReportsCount = 0;
    let skippedDuplicateCount = 0;
    let skippedEmptyCount = 0;
    let skippedUnmatchedCount = 0;
    const unmatchedUidsSet = new Set<string>();

    for (const row of safeReportRows) {
      const rawUid = cleanLegacyStr(row.uid);
      if (!rawUid) {
        skippedUnmatchedCount++;
        continue;
      }

      // Resolve personnel strictly within targetTenantId
      const resolvedPerson = uidMap.get(rawUid);
      if (!resolvedPerson) {
        unmatchedUidsSet.add(rawUid);
        skippedUnmatchedCount++;
        continue;
      }

      const hourlyLogs: Array<{ slot: string; activity: string }> = Array.isArray(row.hourly_logs)
        ? row.hourly_logs
            .filter((h: any) => h && cleanLegacyStr(h.slot) && cleanLegacyStr(h.activity))
            .map((h: any) => ({
              slot: cleanLegacyStr(h.slot),
              activity: cleanLegacyStr(h.activity),
            }))
        : [];

      const totalReportText = cleanLegacyStr(row.totalReport ?? row.tasks_summary);
      const keywordsText = cleanLegacyStr(row.keywords);

      if (hourlyLogs.length === 0 && !totalReportText && !keywordsText) {
        skippedEmptyCount++;
        continue;
      }

      // Build clean tasks_summary without duplicating entire hourly logs verbatim
      const summaryParts: string[] = [];
      if (totalReportText) summaryParts.push(totalReportText);
      if (keywordsText) summaryParts.push(`کلمات کلیدی / شناسه‌ها: ${keywordsText}`);
      const tasksSummary =
        summaryParts.join('\n\n') ||
        `گزارش عملکرد ساعتی (${toPersianDigitsServer(hourlyLogs.length)} بازه کاری ثبت‌شده)`;

      const reportDateYmd = parseReportDateYmd(row.dayofReport ?? row.report_date, row.insertdate, row.lastUpdate);
      const dateCreatedIso = parseIranTimestampIso(row.insertdate ?? row.lastUpdate, reportDateYmd);

      // Deterministic UUID for idempotency
      const dedupKey = cleanLegacyStr(row.dedup_key) || `${rawUid}:${reportDateYmd}:${cleanLegacyStr(row.legacy_id) || 'day'}`;
      const reportUuid = deterministicUUID(`tenant:${targetTenantNum}:report:${dedupKey}`);

      if (existingReportIds.has(reportUuid)) {
        skippedDuplicateCount++;
        continue;
      }

      existingReportIds.add(reportUuid);

      const memReport: AdministrativeReport = {
        id: reportUuid,
        tenant_id: String(targetTenantId),
        personnel_id: resolvedPerson.id,
        personnel_name: resolvedPerson.name,
        report_date: reportDateYmd,
        calls_count: null,
        successful_contacts: null,
        leads_converted: null,
        tasks_summary: tasksSummary,
        challenges: '',
        tomorrow_plan: '',
        hourly_logs: hourlyLogs.length > 0 ? hourlyLogs : null,
        status: 'submitted',
        date_created: dateCreatedIso,
      };

      const directusReport = {
        id: reportUuid,
        tenant_id: targetTenantNum,
        personnel_id: resolvedPerson.id,
        personnel_name: resolvedPerson.name,
        report_date: reportDateYmd,
        calls_count: null,
        successful_contacts: null,
        leads_converted: null,
        tasks_summary: tasksSummary,
        challenges: '',
        tomorrow_plan: '',
        hourly_logs: hourlyLogs.length > 0 ? hourlyLogs : null,
        status: 'submitted',
        date_created: dateCreatedIso,
      };

      if (!isDryRun) {
        reportsToInsertMemory.push(memReport);
        reportsToInsertDirectus.push(directusReport);
        createdReportIds.push(reportUuid);
      }
      importedReportsCount++;
    }

    // 5. Persist reports in Directus (with hourly_logs fallback) and in-memory store
    if (!isDryRun && reportsToInsertDirectus.length > 0) {
      if (hasDirectusAccess()) {
        try {
          await directusSafeBatchInsert('administrative_reports', reportsToInsertDirectus, 25);
        } catch (err: any) {
          const msg = String(err?.message || '').toLowerCase();
          if (msg.includes('hourly_logs') || msg.includes('json')) {
            // Fallback: serialize hourly logs into tasks_summary if Directus hourly_logs field rejects JSON
            const fallbackPayload = reportsToInsertDirectus.map((r) => {
              const { hourly_logs, ...rest } = r;
              const hourlyText = Array.isArray(hourly_logs)
                ? hourly_logs.map((h: any) => `• ${h.slot}: ${h.activity}`).join('\n')
                : '';
              return {
                ...rest,
                tasks_summary: hourlyText
                  ? `${hourlyText}\n\n${rest.tasks_summary || ''}`.trim()
                  : rest.tasks_summary,
              };
            });
            await directusSafeBatchInsert('administrative_reports', fallbackPayload, 25).catch((err2: any) => {
              errors.push(`خطا در ثبت گزارش‌ها در دایرکتوس: ${err2?.message || err?.message}`);
            });
          } else {
            errors.push(`خطا در ثبت گزارش‌ها در دایرکتوس: ${err?.message || 'خطای ناشناخته'}`);
          }
        }
      }

      // Sync into in-memory adminReportsData so UI updates immediately
      const existingMemMap = new Map(adminReportsData.map((r) => [String(r.id), r]));
      for (const mr of reportsToInsertMemory) {
        existingMemMap.set(String(mr.id), mr);
      }
      setAdminReportsData(Array.from(existingMemMap.values()));
    }

    // Return uid -> resolved personnel mapping for subsequent chunks
    const resolvedUidMap: Record<string, { id: string; name: string }> = {};
    for (const [k, v] of uidMap.entries()) {
      resolvedUidMap[k] = v;
    }

    return res.json({
      success: errors.length === 0,
      dry_run: isDryRun,
      tenant_id: targetTenantId,
      importedPersonnelCount,
      matchedExistingPersonnelCount,
      skippedPersonnelCount,
      importedReportsCount,
      skippedDuplicateCount,
      skippedEmptyCount,
      skippedUnmatchedCount,
      unmatchedUids: Array.from(unmatchedUidsSet),
      createdPersonnelIds,
      createdReportIds,
      resolvedUidMap,
      errors,
    });
  } catch (err: any) {
    console.error('[PerfMigration] Import error:', err);
    return res.status(500).json({
      error: 'IMPORT_FAILED',
      message: err?.message || 'خطا در اجرای درون‌ریزی گزارش‌های عملکرد پرسنل',
    });
  }
});

// POST /api/migration/rollback-performance-reports
// Safely deletes ONLY the exact records created in an import batch, verified to belong to targetTenantId
router.post('/rollback-performance-reports', async (req: Request, res: Response) => {
  const { tenant_id, reportIds, personnelIds } = req.body || {};

  const auth = authorizeTenantMigration(req, res, tenant_id);
  if (!auth.ok || !auth.targetTenantId || !auth.targetTenantNum) return;

  const targetTenantId = auth.targetTenantId;
  const targetTenantNum = auth.targetTenantNum;

  const safeReportIds: string[] = Array.isArray(reportIds)
    ? reportIds.map((id) => String(id).trim()).filter(Boolean).slice(0, 5000)
    : [];
  const safePersonnelIds: string[] = Array.isArray(personnelIds)
    ? personnelIds.map((id) => String(id).trim()).filter(Boolean).slice(0, 500)
    : [];

  let deletedReportsCount = 0;
  let deletedPersonnelCount = 0;
  const errors: string[] = [];

  try {
    // 1. Delete verified tenant-owned reports
    if (safeReportIds.length > 0) {
      const reportIdSet = new Set(safeReportIds);

      if (hasDirectusAccess()) {
        // Verify tenant ownership in Directus before deleting in chunks
        for (let i = 0; i < safeReportIds.length; i += 50) {
          const chunk = safeReportIds.slice(i, i + 50);
          try {
            const checkRes = await directusFetch(
              `/items/administrative_reports?fields=id,tenant_id&filter[id][_in]=${encodeURIComponent(chunk.join(','))}&filter[tenant_id][_eq]=${encodeURIComponent(String(targetTenantNum))}&limit=100`
            );
            const ownedIds: string[] = (Array.isArray(checkRes?.data) ? checkRes.data : [])
              .map((r: any) => String(r.id))
              .filter(Boolean);

            if (ownedIds.length > 0) {
              try {
                await directusFetch('/items/administrative_reports', {
                  method: 'DELETE',
                  body: JSON.stringify(ownedIds),
                });
                deletedReportsCount += ownedIds.length;
              } catch {
                // Fallback to per-item DELETE if proxy/server strips DELETE body
                for (const oid of ownedIds) {
                  try {
                    await directusFetch(`/items/administrative_reports/${encodeURIComponent(oid)}`, {
                      method: 'DELETE',
                    });
                    deletedReportsCount++;
                  } catch (itemErr: any) {
                    errors.push(`خطا در حذف گزارش ${oid}: ${itemErr?.message || 'خطا'}`);
                  }
                }
              }
            }
          } catch (err: any) {
            errors.push(`خطا در حذف دسته‌ای گزارش‌ها: ${err?.message || 'خطا'}`);
          }
        }
      } else {
        const before = adminReportsData.length;
        const remaining = adminReportsData.filter(
          (r) => !(reportIdSet.has(String(r.id)) && matchesTenant(r.tenant_id, targetTenantId))
        );
        deletedReportsCount = before - remaining.length;
      }

      // Sync in-memory adminReportsData
      setAdminReportsData(
        adminReportsData.filter(
          (r) => !(reportIdSet.has(String(r.id)) && matchesTenant(r.tenant_id, targetTenantId))
        )
      );
    }

    // 2. Optionally delete ONLY newly created tenant-owned personnel from this batch
    if (safePersonnelIds.length > 0) {
      const pIdSet = new Set(safePersonnelIds);
      if (hasDirectusAccess()) {
        for (const pid of safePersonnelIds) {
          try {
            const checkRes = await directusFetch(
              `/items/personnel/${encodeURIComponent(pid)}?fields=id,tenant_id`
            ).catch(() => null);
            const pTid =
              typeof checkRes?.data?.tenant_id === 'object' && checkRes?.data?.tenant_id !== null
                ? checkRes.data.tenant_id.id
                : checkRes?.data?.tenant_id;
            if (checkRes?.data?.id && matchesTenant(pTid, targetTenantId)) {
              await directusFetch(`/items/personnel/${encodeURIComponent(pid)}`, {
                method: 'DELETE',
              });
              deletedPersonnelCount++;
            }
          } catch (err: any) {
            errors.push(`خطا در حذف پرسنل ${pid}: ${err?.message || 'خطا'}`);
          }
        }
      } else {
        for (let i = personnelData.length - 1; i >= 0; i--) {
          if (pIdSet.has(String(personnelData[i].id)) && matchesTenant(personnelData[i].tenant_id, targetTenantId)) {
            personnelData.splice(i, 1);
            deletedPersonnelCount++;
          }
        }
      }

      for (let i = personnelData.length - 1; i >= 0; i--) {
        if (pIdSet.has(String(personnelData[i].id)) && matchesTenant(personnelData[i].tenant_id, targetTenantId)) {
          personnelData.splice(i, 1);
        }
      }
    }

    return res.json({
      success: errors.length === 0,
      deletedReportsCount,
      deletedPersonnelCount,
      errors,
      message: `بازگردانی با موفقیت انجام شد: ${deletedReportsCount} گزارش و ${deletedPersonnelCount} پرسنل اضافه‌شده در این بسته حذف شدند.`,
    });
  } catch (err: any) {
    console.error('[PerfMigration] Rollback error:', err);
    return res.status(500).json({
      error: 'ROLLBACK_FAILED',
      message: err?.message || 'خطا در بازگردانی بسته ایمپورت',
    });
  }
});

export default router;
