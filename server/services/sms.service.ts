import crypto from 'crypto';
import {
  directusUrl,
  directusAdminToken,
  personnelData,
  projectSettingsData,
  updateProjectSettingsData,
  tenantSettingsMap,
} from '../config.ts';
import { directusFetch } from '../directus/client.ts';
import {
  resolveDirectusTenantId,
  parseSmsPhones,
  extractDirectusTenantIdString,
} from '../directus/sync.ts';

/**
 * Resolves the full name of a user directly from the `personnel` collection (`name` field).
 * Searches local synchronized personnelData and queries Directus personnel collection if needed.
 */
export async function getPersonnelFullName(
  identifier?: string | null,
  fallback?: string
): Promise<{ fullName: string; phone?: string; id?: string }> {
  const clean = identifier ? String(identifier).trim() : '';
  const searchFallback = fallback ? String(fallback).trim() : '';

  // 1. Check in-memory synchronized personnelData
  if (clean) {
    const cleanLower = clean.toLowerCase();
    const rawUid = cleanLower.replace(/^p-/, '');
    const cleanDigits = clean.replace(/\D/g, '');

    const pLocal = personnelData.find((p) => {
      if (!p) return false;
      const pid = p.id ? String(p.id).toLowerCase() : '';
      const puid = (p as any).user_id ? String((p as any).user_id).toLowerCase() : '';
      const pemail = p.email ? String(p.email).toLowerCase() : '';
      const puname = (p as any).username ? String((p as any).username).toLowerCase() : '';
      const pphone = p.phone ? String(p.phone).replace(/\D/g, '') : '';

      return (
        pid === cleanLower ||
        (rawUid && (pid === rawUid || pid === `p-${rawUid}`)) ||
        puid === cleanLower ||
        pemail === cleanLower ||
        puname === cleanLower ||
        (cleanDigits.length >= 7 && pphone && (pphone === cleanDigits || pphone.endsWith(cleanDigits))) ||
        (p.name && p.name.trim().toLowerCase() === cleanLower)
      );
    });

    if (pLocal && pLocal.name && pLocal.name.trim()) {
      return {
        fullName: pLocal.name.trim(),
        phone: pLocal.phone,
        id: pLocal.id,
      };
    }
  }

  // Also check fallback in local personnelData
  if (searchFallback) {
    const pNameLocal = personnelData.find(
      (p) => p && p.name && p.name.trim().toLowerCase() === searchFallback.toLowerCase()
    );
    if (pNameLocal && pNameLocal.name && pNameLocal.name.trim()) {
      return {
        fullName: pNameLocal.name.trim(),
        phone: pNameLocal.phone,
        id: pNameLocal.id,
      };
    }
  }

  // 2. Query Directus personnel collection directly if connected
  if (directusUrl && directusAdminToken) {
    try {
      if (clean) {
        const cleanDigits = clean.replace(/\D/g, '');
        const queryParts = [
          `filter[_or][0][id][_eq]=${encodeURIComponent(clean)}`,
          `filter[_or][1][user_id][_eq]=${encodeURIComponent(clean)}`,
          `filter[_or][2][email][_eq]=${encodeURIComponent(clean)}`,
          `filter[_or][3][username][_eq]=${encodeURIComponent(clean)}`,
          `filter[_or][4][name][_eq]=${encodeURIComponent(clean)}`,
        ];
        if (cleanDigits.length >= 7) {
          queryParts.push(`filter[_or][5][phone][_icontains]=${encodeURIComponent(cleanDigits)}`);
        }

        const dRes = await directusFetch(`/items/personnel?${queryParts.join('&')}&limit=1`).catch(() => null);
        if (dRes?.data && Array.isArray(dRes.data) && dRes.data.length > 0) {
          const item = dRes.data[0];
          if (item?.name && item.name.trim()) {
            return {
              fullName: item.name.trim(),
              phone: item.phone,
              id: String(item.id),
            };
          }
        }
      }

      if (searchFallback && searchFallback.length > 2) {
        const dNameRes = await directusFetch(
          `/items/personnel?filter[name][_eq]=${encodeURIComponent(searchFallback)}&limit=1`
        ).catch(() => null);
        if (dNameRes?.data && Array.isArray(dNameRes.data) && dNameRes.data.length > 0) {
          const item = dNameRes.data[0];
          if (item?.name && item.name.trim()) {
            return {
              fullName: item.name.trim(),
              phone: item.phone,
              id: String(item.id),
            };
          }
        }
      }
    } catch (err: any) {
      console.warn('[IPPanel SMS] Directus personnel lookup warning:', err.message);
    }
  }

  // Fallback to provided name or default
  return {
    fullName: searchFallback || clean || 'همکار گرامی',
  };
}

export function getPatternTextForCode(code: string | null | undefined): string {
  if (!code) return '';
  const c = String(code).trim();
  const ps: any = projectSettingsData || {};

  if (ps.login_pattern?.trim() === c) return ps.login_pattern_text || '';
  if ((ps.dayli_leave_request_pattern?.trim() === c) || (ps.daily_leave_request_pattern?.trim() === c)) {
    return ps.dayli_leave_request_text || ps.daily_leave_request_text || '';
  }
  if (ps.hourly_leave_request_pattern?.trim() === c) return ps.hourly_leave_request_text || '';
  if ((ps.dayli_leave_accept_pattern?.trim() === c) || (ps.daily_leave_accept_pattern?.trim() === c)) {
    return ps.dayli_leave_accept_text || ps.daily_leave_accept_text || '';
  }
  if ((ps.dayli_leave_reject_pattern?.trim() === c) || (ps.daily_leave_reject_pattern?.trim() === c)) {
    return ps.dayli_leave_reject_text || ps.daily_leave_reject_text || '';
  }
  if (ps.hourly_leave_accept_pattern?.trim() === c) return ps.hourly_leave_accept_text || '';
  if (ps.hourly_leave_reject_pattern?.trim() === c) return ps.hourly_leave_reject_text || '';
  if (ps.addvance_request_pattern?.trim() === c) return ps.addvance_request_text || '';
  if (ps.addvance_accept_pattern?.trim() === c) return ps.addvance_accept_text || '';
  if (ps.lower_addvance_accept_pattern?.trim() === c) return ps.lower_addvance_accept_text || '';
  if (ps.addvance_reject_pattern?.trim() === c) return ps.addvance_reject_text || '';
  return '';
}

export function resolvePatternVariables(
  patternCode: string,
  recipientPhone: string,
  variables: Record<string, string | number> = {}
): Record<string, string> {
  const patternText = getPatternTextForCode(patternCode);
  const cleanVars: Record<string, string> = {};

  for (const [k, v] of Object.entries(variables || {})) {
    if (k && String(k).trim()) {
      cleanVars[String(k).trim()] = v !== null && v !== undefined ? String(v).trim() : '';
    }
  }

  const foundPlaceholders = new Set<string>();
  if (patternText) {
    const pPercent = patternText.match(/%([a-zA-Z0-9_]+)%/g);
    if (pPercent) {
      for (const m of pPercent) {
        foundPlaceholders.add(m.replace(/%/g, '').trim());
      }
    }
    const pBraces = patternText.match(/\{([a-zA-Z0-9_]+)\}/g);
    if (pBraces) {
      for (const m of pBraces) {
        foundPlaceholders.add(m.replace(/[{}]/g, '').trim());
      }
    }
  }

  const now = new Date();
  const defaultTehranDate = now.toLocaleDateString('fa-IR', { timeZone: 'Asia/Tehran' });
  const jalaliDate = defaultTehranDate;
  const defaultTehranTime = now.toLocaleTimeString('fa-IR', {
    timeZone: 'Asia/Tehran',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  });

  for (const ph of foundPlaceholders) {
    if (cleanVars[ph] !== undefined && cleanVars[ph] !== '') continue;

    const lower = ph.toLowerCase();
    if (lower === 'mobile' || lower === 'phone') {
      cleanVars[ph] = cleanVars.mobile || cleanVars.phone || recipientPhone || '09120000000';
    } else if (
      lower === 'name' ||
      lower === 'fullname' ||
      lower === 'full_name' ||
      lower === 'user_name' ||
      lower === 'personnel_name' ||
      lower === 'marketer_name' ||
      lower === 'applicant_name' ||
      lower === 'person' ||
      lower === 'user'
    ) {
      cleanVars[ph] =
        cleanVars.name ||
        cleanVars.fullName ||
        cleanVars.full_name ||
        cleanVars.user_name ||
        cleanVars.personnel_name ||
        cleanVars.applicant_name ||
        'همکار گرامی';
    } else if (lower === 'family' || lower === 'last_name') {
      const fullName =
        cleanVars.family ||
        cleanVars.last_name ||
        cleanVars.fullName ||
        cleanVars.name ||
        'همکار گرامی';
      const parts = fullName.split(' ');
      cleanVars[ph] = parts.length > 1 ? parts.slice(1).join(' ') : 'گرامی';
    } else if (lower === 'first_name') {
      const fullName = cleanVars.first_name || cleanVars.fullName || cleanVars.name || 'همکار';
      const parts = fullName.split(' ');
      cleanVars[ph] = parts[0] || 'همکار';
    } else if (lower === 'date' || lower === 'request_date' || lower === 'approval_date') {
      cleanVars[ph] = cleanVars.client_date || cleanVars.date || cleanVars.request_date || cleanVars.approval_date || defaultTehranDate;
    } else if (lower === 'time') {
      cleanVars[ph] = cleanVars.client_time || cleanVars.time || defaultTehranTime;
    } else if (lower === 'ip') {
      cleanVars[ph] = cleanVars.ip || '127.0.0.1';
    } else if (lower === 'device' || lower === 'device_type' || lower === 'client_device') {
      const rawDev = String(cleanVars.client_device || cleanVars.device || cleanVars.device_type || '')
        .replace(/[\r\n\t]+/g, ' ')
        .replace(/\s{2,}/g, ' ')
        .trim()
        .slice(0, 95);
      if (rawDev && rawDev.toLowerCase() !== 'mobile' && rawDev.toLowerCase() !== 'desktop') {
        cleanVars[ph] = rawDev;
      } else if (rawDev && rawDev.toLowerCase() === 'mobile') {
        cleanVars[ph] = 'موبایل';
      } else if (rawDev && rawDev.toLowerCase() === 'desktop') {
        cleanVars[ph] = 'دسکتاپ';
      } else if (cleanVars.is_mobile === 'true') {
        cleanVars[ph] = 'موبایل';
      } else {
        cleanVars[ph] = 'دسکتاپ';
      }
    } else if (lower === 'leave_type') {
      cleanVars[ph] = cleanVars.leave_type || 'مرخصی';
    } else if (lower === 'leave_date' || lower === 'from_date') {
      cleanVars[ph] = cleanVars.leave_date || cleanVars.from_date || cleanVars.start_date || cleanVars.date || jalaliDate;
    } else if (lower === 'to_date') {
      cleanVars[ph] = cleanVars.to_date || cleanVars.end_date || cleanVars.leave_date || cleanVars.start_date || jalaliDate;
    } else if (lower === 'from_time') {
      cleanVars[ph] = cleanVars.from_time || cleanVars.start_time || '09:00';
    } else if (lower === 'to_time') {
      cleanVars[ph] = cleanVars.to_time || cleanVars.end_time || '17:00';
    } else if (lower === 'start_time') {
      cleanVars[ph] = cleanVars.start_time || cleanVars.from_time || '09:00';
    } else if (lower === 'end_time') {
      cleanVars[ph] = cleanVars.end_time || cleanVars.to_time || '17:00';
    } else if (lower === 'start_date') {
      cleanVars[ph] = cleanVars.start_date || cleanVars.from_date || cleanVars.leave_date || jalaliDate;
    } else if (lower === 'end_date') {
      cleanVars[ph] = cleanVars.end_date || cleanVars.to_date || cleanVars.start_date || jalaliDate;
    } else if (lower === 'days' || lower === 'day' || lower === 'count') {
      cleanVars[ph] = cleanVars.days || cleanVars.day || cleanVars.count || '1';
    } else if (lower === 'hours' || lower === 'hour') {
      cleanVars[ph] = cleanVars.hours || cleanVars.hour || '1';
    } else if (lower === 'duration') {
      cleanVars[ph] = cleanVars.duration || cleanVars.days || cleanVars.hours || '1';
    } else if (lower === 'amount' || lower === 'requested_amount' || lower === 'approved_amount') {
      cleanVars[ph] =
        cleanVars[ph] ||
        cleanVars.amount ||
        cleanVars.requested_amount ||
        cleanVars.approved_amount ||
        '0';
    } else if (lower === 'reason' || lower === 'description') {
      cleanVars[ph] = cleanVars.reason || cleanVars.description || '-';
    } else if (lower === 'manager_note') {
      cleanVars[ph] = cleanVars.manager_note || 'بررسی شد';
    } else if (lower === 'reviewed_by') {
      cleanVars[ph] = cleanVars.reviewed_by || 'مدیریت';
    } else if (lower === 'username') {
      cleanVars[ph] = cleanVars.username || '-';
    } else {
      cleanVars[ph] = cleanVars[ph] || '-';
    }
  }

  return cleanVars;
}

// In-memory cache for the fastest working IPPanel endpoint to achieve instant (~200ms) dispatch
let cachedWorkingAttemptLabel: string | null = null;
const tenantAdminPhonesCache = new Map<string, { phones: string[]; timestamp: number }>();

export function resetSmsEndpointCache() {
  cachedWorkingAttemptLabel = null;
}

export interface SendSmsResult {
  success: boolean;
  messageId?: string;
  endpoint?: string;
  durationMs?: number;
  error?: string;
  deduplicated?: boolean;
}

export interface SendSmsOptions {
  skipDedup?: boolean;
}

export interface SendTenantAdminsSmsOptions {
  excludePhones?: Array<string | null | undefined>;
}

const SMS_DEDUP_WINDOW_MS = 60 * 1000; // 60 seconds idempotency window
const MAX_RECENT_SMS_CACHE_SIZE = 2000;
const inFlightSmsMap = new Map<string, Promise<SendSmsResult>>();
const recentSentSmsMap = new Map<string, { timestamp: number; messageId?: string }>();

export function normalizeCanonicalSmsPhone(rawPhone: string | null | undefined): string | null {
  if (!rawPhone) return null;
  const ascii = String(rawPhone)
    .replace(/[۰-۹]/g, (d) => String(d.charCodeAt(0) - 1776))
    .replace(/[٠-٩]/g, (d) => String(d.charCodeAt(0) - 1632))
    .replace(/[\s\-_()]/g, '')
    .trim();

  if (!ascii) return null;

  let clean = ascii.replace(/^(\+98|0098)/, '0');
  if (/^98(9\d{9})$/.test(clean)) {
    clean = '0' + clean.slice(2);
  } else if (/^9\d{9}$/.test(clean)) {
    clean = '0' + clean;
  }

  return /^09\d{9}$/.test(clean) ? clean : null;
}

function pruneRecentSentSmsCache(now: number) {
  for (const [k, v] of recentSentSmsMap.entries()) {
    if (now - v.timestamp >= SMS_DEDUP_WINDOW_MS) {
      recentSentSmsMap.delete(k);
    }
  }
  if (recentSentSmsMap.size > MAX_RECENT_SMS_CACHE_SIZE) {
    const excess = recentSentSmsMap.size - MAX_RECENT_SMS_CACHE_SIZE;
    const keys = Array.from(recentSentSmsMap.keys()).slice(0, excess);
    for (const k of keys) recentSentSmsMap.delete(k);
  }
}

function buildSmsDedupKey(
  cleanPhone: string,
  patternCode: string,
  cleanVars: Record<string, string>
): string {
  // Exclude volatile current-clock fields so double-submits across a minute boundary are still deduplicated
  const stableEntries = Object.entries(cleanVars)
    .filter(([k]) => k !== 'time' && k !== 'client_time')
    .sort(([a], [b]) => a.localeCompare(b));
  const payload = JSON.stringify({
    phone: cleanPhone,
    pattern: patternCode.trim(),
    vars: stableEntries,
  });
  return crypto.createHash('sha256').update(payload).digest('hex');
}

export function invalidateTenantAdminPhonesCache(tenantId?: string | number | null) {
  if (tenantId !== undefined && tenantId !== null) {
    const raw = String(tenantId).trim();
    const resolved = resolveDirectusTenantId(raw);
    tenantAdminPhonesCache.delete(raw);
    if (resolved) tenantAdminPhonesCache.delete(String(resolved));
  } else {
    tenantAdminPhonesCache.clear();
  }
}

export async function sendIppanelSmsPattern(
  recipientPhone: string | null | undefined,
  patternCode: string | null | undefined,
  variables: Record<string, string | number> = {},
  overrideApiKey?: string,
  overrideSender?: string,
  options?: SendSmsOptions
): Promise<SendSmsResult> {
  if (
    (!projectSettingsData.ippanel_api || !projectSettingsData.ippanel_api.trim()) &&
    directusUrl &&
    directusAdminToken
  ) {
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

  const rawKey = (overrideApiKey || projectSettingsData.ippanel_api || '').trim();
  if (!rawKey || !patternCode || !recipientPhone) {
    return { success: false, error: 'کلید API سامانه پیامک، کد پترن یا شماره تلفن گیرنده وارد نشده است.' };
  }

  const cleanApiKey = rawKey.replace(/^(Bearer|AccessKey)\s+/i, '').trim();
  const cleanPhone = normalizeCanonicalSmsPhone(recipientPhone);

  if (!cleanPhone) {
    console.warn(`[IPPanel SMS] Skipped invalid phone number: ${recipientPhone}`);
    return { success: false, error: 'شماره تلفن گیرنده نامعتبر است (فرمت مجاز: 09xxxxxxxxx)' };
  }

  const cleanPattern = patternCode.trim();
  const cleanVars = resolvePatternVariables(cleanPattern, cleanPhone, variables);
  const dedupKey = buildSmsDedupKey(cleanPhone, cleanPattern, cleanVars);

  // 1. Coalesce any concurrent in-flight dispatch for the exact same SMS
  const existingInFlight = inFlightSmsMap.get(dedupKey);
  if (existingInFlight) {
    console.log(
      `[IPPanel SMS] Coalesced concurrent duplicate dispatch to ${cleanPhone} (pattern: '${cleanPattern}')`
    );
    const sharedRes = await existingInFlight;
    return { ...sharedRes, deduplicated: true };
  }

  // 2. Prevent duplicate dispatches within the idempotency window
  const now = Date.now();
  pruneRecentSentSmsCache(now);
  if (!options?.skipDedup) {
    const recent = recentSentSmsMap.get(dedupKey);
    if (recent && now - recent.timestamp < SMS_DEDUP_WINDOW_MS) {
      console.log(
        `[IPPanel SMS] Suppressed duplicate SMS to ${cleanPhone} (pattern: '${cleanPattern}', sent ${now - recent.timestamp}ms ago)`
      );
      return {
        success: true,
        messageId: recent.messageId || 'DEDUPLICATED',
        deduplicated: true,
      };
    }
  }

  const dispatchPromise = (async (): Promise<SendSmsResult> => {
    const senderLine = (
      overrideSender ||
      projectSettingsData.ippanel_sender ||
      projectSettingsData.ippanel_line_number ||
      '+983000505'
    ).trim();
    const senderDigits = senderLine
      .replace(/[۰-۹]/g, (d) => String(d.charCodeAt(0) - 1776))
      .replace(/[٠-٩]/g, (d) => String(d.charCodeAt(0) - 1632))
      .replace(/\s+/g, '');
    const senderE164 = senderDigits.startsWith('+98')
      ? senderDigits
      : senderDigits.startsWith('0098')
      ? '+' + senderDigits.slice(2)
      : senderDigits.startsWith('98') && senderDigits.length >= 7
      ? '+' + senderDigits
      : '+98' + senderDigits.replace(/^0+/, '');
    const senderWithoutPlus = senderE164.replace(/^\+/, '');
    const cleanPhoneE164 = cleanPhone.startsWith('0')
      ? '+98' + cleanPhone.substring(1)
      : cleanPhone.startsWith('+98')
      ? cleanPhone
      : '+98' + cleanPhone;
    const cleanPhone98 = cleanPhone.startsWith('0') ? '98' + cleanPhone.substring(1) : cleanPhone;

    const edgePayloadE164 = {
      sending_type: 'pattern',
      from_number: senderE164,
      code: cleanPattern,
      recipients: [cleanPhoneE164],
      params: cleanVars,
    };

    const edgePayloadRawSender = {
      sending_type: 'pattern',
      from_number: senderLine,
      code: cleanPattern,
      recipients: [cleanPhoneE164],
      params: cleanVars,
    };

    const api2Payload = {
      code: cleanPattern,
      sender: senderE164,
      recipient: cleanPhone,
      variable: cleanVars,
    };

    const restPayload98 = {
      pattern_code: cleanPattern,
      originator: senderE164,
      recipient: cleanPhone98,
      values: cleanVars,
    };

    const restPayload09 = {
      pattern_code: cleanPattern,
      originator: senderE164,
      recipient: cleanPhone,
      values: cleanVars,
    };

    const restPayloadAltSender = {
      pattern_code: cleanPattern,
      originator: senderWithoutPlus,
      recipient: cleanPhone98,
      values: cleanVars,
    };

    console.log(
      `[IPPanel SMS] Sending pattern '${cleanPattern}' to ${cleanPhone} (sender: ${senderE164}) with variables:`,
      cleanVars
    );

    const baseAttempts: Array<{
      url: string;
      headers: Record<string, string>;
      body: string;
      label: string;
    }> = [
      // Priority 1: IPPanel Edge API with official raw Authorization header
      {
        url: 'https://edge.ippanel.com/v1/api/send',
        headers: {
          'Content-Type': 'application/json',
          Authorization: cleanApiKey,
        },
        body: JSON.stringify(edgePayloadE164),
        label: 'edge.ippanel.com (Edge API)',
      },
      ...(senderLine !== senderE164
        ? [
            {
              url: 'https://edge.ippanel.com/v1/api/send',
              headers: {
                'Content-Type': 'application/json',
                Authorization: cleanApiKey,
              },
              body: JSON.stringify(edgePayloadRawSender),
              label: 'edge.ippanel.com (Edge API - raw sender)',
            },
          ]
        : []),
      // Priority 2: Legacy api2 pattern endpoint fallback
      {
        url: 'https://api2.ippanel.com/api/v1/sms/pattern/normal/send',
        headers: {
          'Content-Type': 'application/json',
          apikey: cleanApiKey,
        },
        body: JSON.stringify(api2Payload),
        label: 'api2.ippanel.com (apikey)',
      },
      // Priority 3: Legacy rest pattern endpoint fallbacks
      {
        url: 'https://rest.ippanel.com/v1/messages/patterns/send',
        headers: {
          'Content-Type': 'application/json',
          apikey: cleanApiKey,
        },
        body: JSON.stringify(restPayload98),
        label: 'rest.ippanel.com (apikey, 989...)',
      },
      {
        url: 'https://edge.ippanel.com/v1/api/send',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `AccessKey ${cleanApiKey}`,
        },
        body: JSON.stringify(edgePayloadE164),
        label: 'edge.ippanel.com (AccessKey)',
      },
      {
        url: 'https://api2.ippanel.com/api/v1/sms/pattern/normal/send',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `AccessKey ${cleanApiKey}`,
        },
        body: JSON.stringify(api2Payload),
        label: 'api2.ippanel.com (AccessKey)',
      },
      {
        url: 'https://rest.ippanel.com/v1/messages/patterns/send',
        headers: {
          'Content-Type': 'application/json',
          apikey: cleanApiKey,
        },
        body: JSON.stringify(restPayload09),
        label: 'rest.ippanel.com (apikey, 09...)',
      },
      {
        url: 'https://rest.ippanel.com/v1/messages/patterns/send',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `AccessKey ${cleanApiKey}`,
        },
        body: JSON.stringify(restPayload98),
        label: 'rest.ippanel.com (AccessKey)',
      },
      {
        url: 'https://rest.ippanel.com/v1/messages/patterns/send',
        headers: {
          'Content-Type': 'application/json',
          apikey: cleanApiKey,
        },
        body: JSON.stringify(restPayloadAltSender),
        label: 'rest.ippanel.com (alt sender)',
      },
    ];

    // If a specific endpoint succeeded previously (and credentials aren't overridden for a test), put it at index 0
    const attempts = [...baseAttempts];
    if (cachedWorkingAttemptLabel && !overrideApiKey && !overrideSender) {
      const cachedIdx = attempts.findIndex((a) => a.label === cachedWorkingAttemptLabel);
      if (cachedIdx > 0) {
        const [favored] = attempts.splice(cachedIdx, 1);
        attempts.unshift(favored);
      }
    }

    let lastError = '';

    for (const attempt of attempts) {
      const controller = new AbortController();
      const attemptStart = Date.now();
      // Use a generous 12s timeout so slow gateway replies don't prematurely abort and trigger duplicate fallback sends
      const timeoutTimer = setTimeout(() => controller.abort(), 12000);

      try {
        const res = await fetch(attempt.url, {
          method: 'POST',
          headers: attempt.headers,
          body: attempt.body,
          signal: controller.signal,
        });

        const durationMs = Date.now() - attemptStart;

        if (res.ok) {
          const json: any = await res.json().catch(() => ({}));
          const isPayloadError =
            json?.meta?.status === false ||
            String(json?.status || '').toLowerCase() === 'error' ||
            (typeof json?.code === 'number' && json.code >= 400);

          if (isPayloadError) {
            const payloadErrMsg =
              json?.meta?.message || json?.data?.error || json?.message || json?.error || 'خطا در پاسخ درگاه پیامک';
            console.warn(
              `[IPPanel SMS] ${attempt.label} returned logical error (${durationMs}ms):`,
              payloadErrMsg
            );
            lastError = String(payloadErrMsg);
            if (
              lastError.includes('اعتبار') ||
              lastError.includes('balance') ||
              lastError.includes('credit')
            ) {
              break;
            }
            continue;
          }

          cachedWorkingAttemptLabel = attempt.label; // Lock in the fast working endpoint!
          const rawMsgId =
            (Array.isArray(json?.data?.message_outbox_ids) && json.data.message_outbox_ids[0]) ||
            json?.data?.bulk_id ||
            json?.data?.message_id ||
            (typeof json?.data === 'string' || typeof json?.data === 'number' ? json.data : '') ||
            json?.bulk_id ||
            json?.message_id ||
            json?.id ||
            'OK';
          const msgId = String(rawMsgId);
          recentSentSmsMap.set(dedupKey, { timestamp: Date.now(), messageId: msgId });
          console.log(
            `[IPPanel SMS] Successfully sent via ${attempt.label} in ${durationMs}ms:`,
            json
          );
          return {
            success: true,
            messageId: msgId,
            endpoint: attempt.label,
            durationMs,
          };
        } else {
          const errBody = await res.text().catch(() => '');
          console.warn(
            `[IPPanel SMS] ${attempt.label} failed with status ${res.status} (${durationMs}ms):`,
            errBody
          );

          let detailedMsg = errBody;
          try {
            const parsed = JSON.parse(errBody);
            if (parsed?.data?.error) {
              detailedMsg = parsed.data.error;
            } else if (parsed?.message) {
              detailedMsg = parsed.message;
            } else if (parsed?.error) {
              detailedMsg = parsed.error;
            }
          } catch {
            if (res.status === 502 && (errBody.includes('ArvanCloud') || errBody.includes('502'))) {
              detailedMsg =
                'درگاه IPPanel به دلیل محدودیت شبکه (Geo-IP) به درخواست‌های خارج از کشور پاسخ نمی‌دهد (خطای 502 سرور میانی). پس از دیپلوی روی سرور ایران پیامک با موفقیت ارسال خواهد شد.';
            }
          }

          lastError = detailedMsg || `HTTP ${res.status}`;

          if (
            detailedMsg.includes('اعتبار') ||
            detailedMsg.includes('balance') ||
            detailedMsg.includes('credit')
          ) {
            break;
          }

          // If upstream timed out (504), or the known working endpoint returned 5xx,
          // or ArvanCloud blocked at edge (502), stop retrying to avoid duplicate SMS dispatch.
          if (
            res.status === 504 ||
            (res.status === 502 && errBody.includes('ArvanCloud')) ||
            (res.status >= 500 && cachedWorkingAttemptLabel === attempt.label)
          ) {
            if (res.status === 504 || res.status === 500) {
              recentSentSmsMap.set(dedupKey, { timestamp: Date.now(), messageId: 'AMBIGUOUS_5XX' });
            }
            break;
          }
        }
      } catch (fetchErr: any) {
        const isAbortTimeout =
          fetchErr?.name === 'AbortError' ||
          String(fetchErr?.message || '').toLowerCase().includes('aborted');
        lastError = `[${attempt.label}] Network error: ${fetchErr.message}`;
        console.warn(`[IPPanel SMS] Network error connecting to ${attempt.label}:`, fetchErr.message);

        // If the POST timed out after 12s, the gateway may have already accepted and sent the SMS.
        // Do NOT retry on another endpoint, and record in recentSentSmsMap to prevent duplicate retries.
        if (isAbortTimeout) {
          recentSentSmsMap.set(dedupKey, { timestamp: Date.now(), messageId: 'TIMEOUT_GUARD' });
          break;
        }
      } finally {
        clearTimeout(timeoutTimer);
      }
    }

    return { success: false, error: lastError || 'خطا در برقراری ارتباط با درگاه IPPanel' };
  })();

  inFlightSmsMap.set(dedupKey, dispatchPromise);
  try {
    return await dispatchPromise;
  } finally {
    inFlightSmsMap.delete(dedupKey);
  }
}

export async function sendTenantAdminsSmsPattern(
  tenantId: string | number | null | undefined,
  patternCode: string | null | undefined,
  variables: Record<string, string | number> = {},
  options?: SendTenantAdminsSmsOptions
) {
  if (!patternCode) return;
  const rawTenantStr = tenantId !== undefined && tenantId !== null ? String(tenantId).trim() : 'default';
  const resolvedNum = resolveDirectusTenantId(rawTenantStr);
  const effectiveKey = resolvedNum ? String(resolvedNum) : rawTenantStr || 'default';

  const collectedPhones = new Set<string>();
  const addNormalizedPhone = (raw: string | null | undefined) => {
    const clean = normalizeCanonicalSmsPhone(raw);
    if (clean) collectedPhones.add(clean);
  };

  const now = Date.now();
  const cached = tenantAdminPhonesCache.get(effectiveKey);

  if (cached && now - cached.timestamp < 60000) {
    cached.phones.forEach((p) => addNormalizedPhone(p));
  } else if (directusUrl && directusAdminToken) {
    try {
      const filterTarget = resolvedNum ? String(resolvedNum) : rawTenantStr;
      let res = await directusFetch(
        `/items/tenant_settings?filter[tenant_id][_eq]=${encodeURIComponent(filterTarget)}&limit=10`
      ).catch(() => null);

      if (!res?.data || (Array.isArray(res.data) && res.data.length === 0)) {
        // Fallback: fetch all tenant_settings and match by extracted tenant_id
        const allRes = await directusFetch('/items/tenant_settings?limit=200').catch(() => null);
        if (allRes?.data && Array.isArray(allRes.data)) {
          const matched = allRes.data.filter((item: any) => {
            const itemTId = extractDirectusTenantIdString(item?.tenant_id);
            return itemTId === effectiveKey || itemTId === rawTenantStr;
          });
          res = { data: matched };
        }
      }

      if (res?.data) {
        const items = Array.isArray(res.data) ? res.data : [res.data];
        for (const item of items) {
          const phones = parseSmsPhones(item?.sms_phones);
          phones.forEach((cp) => addNormalizedPhone(cp));
        }
        const uniqueFetchedPhones = Array.from(collectedPhones);
        if (items[0]?.id) {
          tenantSettingsMap.set(effectiveKey, {
            id: String(items[0].id),
            tenant_id: effectiveKey,
            sms_phones: uniqueFetchedPhones,
          });
        }
        tenantAdminPhonesCache.set(effectiveKey, { phones: uniqueFetchedPhones, timestamp: now });
      }
    } catch (err: any) {
      console.warn('[IPPanel SMS] Directus tenant_settings lookup warning:', err.message);
    }
  }

  // Fallback to in-memory tenantSettingsMap for this specific tenant only
  if (collectedPhones.size === 0) {
    const localEntry = tenantSettingsMap.get(effectiveKey) || tenantSettingsMap.get(rawTenantStr);
    if (localEntry?.sms_phones) {
      parseSmsPhones(localEntry.sms_phones).forEach((p) => addNormalizedPhone(p));
    }
  }

  // Exclude phones that already received (or are receiving) this exact notification directly (e.g. applicant/user)
  const excludedSet = new Set<string>();
  if (options?.excludePhones) {
    for (const ex of options.excludePhones) {
      const cleanEx = normalizeCanonicalSmsPhone(ex);
      if (cleanEx) excludedSet.add(cleanEx);
    }
  }

  const phoneList = Array.from(collectedPhones).filter((p) => !excludedSet.has(p));

  if (phoneList.length === 0) {
    if (collectedPhones.size === 0) {
      console.warn(
        `[IPPanel SMS] No admin phone numbers found in tenant_settings for tenant ${effectiveKey} to send notification.`
      );
    }
    return;
  }

  console.log(
    `[IPPanel SMS] Notifying ${phoneList.length} tenant (${effectiveKey}) admins concurrently with pattern '${patternCode}'...`
  );

  await Promise.allSettled(
    phoneList.map((phone) =>
      sendIppanelSmsPattern(phone, patternCode, variables).catch((e) =>
        console.warn(`[IPPanel SMS] Failed to notify tenant admin ${phone}:`, e.message)
      )
    )
  );
}
