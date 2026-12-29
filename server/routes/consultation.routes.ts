import { Router, Request, Response } from 'express';
import crypto from 'crypto';
import { directusUrl, directusAdminToken, latestAccessToken } from '../config.ts';
import { directusFetch, isDirectusCircuitOpen } from '../directus/client.ts';
import { getRequestUser } from '../middlewares/auth.middleware.ts';
import { normalizeContactValue } from '../services/phoneNormalizer.ts';

const router = Router();

export type ConsultationRequestStatus =
  | 'new'
  | 'contacted'
  | 'in_progress'
  | 'converted'
  | 'cancelled';

export interface ConsultationRequestRecord {
  id: string;
  tracking_code: string;
  full_name: string;
  phone: string;
  company_name: string;
  business_type: string;
  team_size: string;
  preferred_plan: string;
  preferred_contact_time: string;
  message: string;
  source: string;
  status: ConsultationRequestStatus;
  admin_notes: string;
  reviewed_by: string | null;
  reviewed_at: string | null;
  date_created: string;
}

const VALID_STATUSES = new Set<ConsultationRequestStatus>([
  'new',
  'contacted',
  'in_progress',
  'converted',
  'cancelled',
]);

// In-memory store for resilience when Directus is offline or collection is being provisioned
const consultationRequestsMemory: ConsultationRequestRecord[] = [];

// Sliding-window rate limit for unauthenticated public submissions (max 6 / 15 min per IP)
const RATE_WINDOW_MS = 15 * 60 * 1000;
const RATE_MAX_REQUESTS = 6;
const rateLimitMap = new Map<string, number[]>();

function hasDirectusAccess(): boolean {
  return Boolean(directusUrl && (directusAdminToken || latestAccessToken) && !isDirectusCircuitOpen());
}

function getClientIp(req: Request): string {
  const xff = req.headers['x-forwarded-for'];
  if (typeof xff === 'string' && xff.trim()) {
    return xff.split(',')[0].trim();
  }
  return req.socket?.remoteAddress || req.ip || 'unknown';
}

function isRateLimited(ip: string): boolean {
  const now = Date.now();
  const prev = rateLimitMap.get(ip) || [];
  const recent = prev.filter((ts) => now - ts < RATE_WINDOW_MS);
  if (recent.length >= RATE_MAX_REQUESTS) {
    rateLimitMap.set(ip, recent);
    return true;
  }
  recent.push(now);
  rateLimitMap.set(ip, recent);

  // Periodic map hygiene
  if (rateLimitMap.size > 1000) {
    for (const [key, timestamps] of rateLimitMap.entries()) {
      if (timestamps.every((ts) => now - ts >= RATE_WINDOW_MS)) {
        rateLimitMap.delete(key);
      }
    }
  }
  return false;
}

function toLatinDigits(str: string): string {
  return String(str || '')
    .replace(/[۰-۹]/g, (d) => String('۰۱۲۳۴۵۶۷۸۹'.indexOf(d)))
    .replace(/[٠-٩]/g, (d) => String('٠١٢٣٤٥٦٧٨٩'.indexOf(d)));
}

function sanitizeText(val: any, maxLen: number): string {
  if (val === null || val === undefined) return '';
  return String(val).replace(/\r\n/g, '\n').trim().slice(0, maxLen);
}

function generateTrackingCode(): string {
  const rand = crypto.randomInt(100000, 999999);
  return `CON-${rand}`;
}

function normalizeRecord(raw: any): ConsultationRequestRecord {
  const rawStatus = String(raw?.status || 'new').trim().toLowerCase() as ConsultationRequestStatus;
  const status: ConsultationRequestStatus = VALID_STATUSES.has(rawStatus) ? rawStatus : 'new';
  return {
    id: String(raw?.id || crypto.randomUUID()),
    tracking_code: String(raw?.tracking_code || '').trim() || generateTrackingCode(),
    full_name: String(raw?.full_name || '').trim(),
    phone: String(raw?.phone || '').trim(),
    company_name: String(raw?.company_name || '').trim(),
    business_type: String(raw?.business_type || '').trim(),
    team_size: String(raw?.team_size || '').trim(),
    preferred_plan: String(raw?.preferred_plan || '').trim(),
    preferred_contact_time: String(raw?.preferred_contact_time || '').trim(),
    message: String(raw?.message || '').trim(),
    source: String(raw?.source || 'consultation_page').trim(),
    status,
    admin_notes: String(raw?.admin_notes || '').trim(),
    reviewed_by: raw?.reviewed_by ? String(raw.reviewed_by) : null,
    reviewed_at: raw?.reviewed_at ? String(raw.reviewed_at) : null,
    date_created: String(raw?.date_created || new Date().toISOString()),
  };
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
      message: 'دسترسی به لیست درخواست‌های مشاوره خرید منحصراً برای سوپر ادمین مجاز است.',
    });
    return null;
  }
  return reqUser;
}

// POST /api/consultation-requests — Public endpoint (no login required)
router.post('/', async (req: Request, res: Response) => {
  const body = req.body || {};

  // Silent honeypot drop for automated spam bots
  if (typeof body.website_hp === 'string' && body.website_hp.trim().length > 0) {
    return res.status(201).json({
      success: true,
      tracking_code: generateTrackingCode(),
      message: 'درخواست مشاوره شما با موفقیت ثبت شد.',
    });
  }

  const clientIp = getClientIp(req);
  if (isRateLimited(clientIp)) {
    return res.status(429).json({
      error: 'RATE_LIMITED',
      message: 'تعداد درخواست‌های ارسالی شما بیش از حد مجاز است. لطفاً چند دقیقه دیگر دوباره تلاش کنید.',
    });
  }

  const fullName = sanitizeText(body.full_name, 120);
  if (fullName.length < 2) {
    return res.status(400).json({
      error: 'INVALID_FULL_NAME',
      message: 'لطفاً نام و نام خانوادگی خود را به‌درستی وارد کنید.',
    });
  }

  const rawPhoneLatin = toLatinDigits(sanitizeText(body.phone, 30));
  const normalizedPhone = normalizeContactValue(rawPhoneLatin) || rawPhoneLatin.replace(/\D/g, '');
  const phoneDigits = normalizedPhone.replace(/\D/g, '');
  if (phoneDigits.length < 8 || phoneDigits.length > 15) {
    return res.status(400).json({
      error: 'INVALID_PHONE',
      message: 'لطفاً شماره موبایل یا تلفن ثابت معتبر (مثلاً ۰۹۱۲۳۴۵۶۷۸۹) وارد کنید.',
    });
  }

  const companyName = sanitizeText(body.company_name, 160);
  const businessType = sanitizeText(body.business_type, 120);
  const teamSize = sanitizeText(body.team_size, 40);
  const preferredPlan = sanitizeText(body.preferred_plan, 100);
  const preferredContactTime = sanitizeText(body.preferred_contact_time, 80);
  const message = sanitizeText(body.message, 2000);
  const source = sanitizeText(body.source, 60) || 'consultation_page';

  const record: ConsultationRequestRecord = {
    id: crypto.randomUUID(),
    tracking_code: generateTrackingCode(),
    full_name: fullName,
    phone: normalizedPhone,
    company_name: companyName,
    business_type: businessType,
    team_size: teamSize,
    preferred_plan: preferredPlan,
    preferred_contact_time: preferredContactTime,
    message,
    source,
    status: 'new',
    admin_notes: '',
    reviewed_by: null,
    reviewed_at: null,
    date_created: new Date().toISOString(),
  };

  let persistedToDirectus = false;
  if (hasDirectusAccess()) {
    try {
      const created = await directusFetch('/items/consultation_requests', {
        method: 'POST',
        body: JSON.stringify(record),
      });
      if (created?.data?.id) {
        record.id = String(created.data.id);
        persistedToDirectus = true;
      }
    } catch (err: any) {
      // Fallback without optional tracking_code/source if Directus table has a minimal subset of columns
      try {
        const minimalPayload = {
          id: record.id,
          full_name: record.full_name,
          phone: record.phone,
          company_name: record.company_name,
          business_type: record.business_type,
          team_size: record.team_size,
          preferred_plan: record.preferred_plan,
          preferred_contact_time: record.preferred_contact_time,
          message: record.message,
          status: record.status,
          date_created: record.date_created,
        };
        const createdMin = await directusFetch('/items/consultation_requests', {
          method: 'POST',
          body: JSON.stringify(minimalPayload),
        });
        if (createdMin?.data?.id) {
          record.id = String(createdMin.data.id);
          persistedToDirectus = true;
        }
      } catch (err2: any) {
        console.warn('[Consultation] Directus insert warning (saved in memory fallback):', err2?.message || err?.message);
      }
    }
  }

  consultationRequestsMemory.unshift(record);
  if (consultationRequestsMemory.length > 500) {
    consultationRequestsMemory.length = 500;
  }

  return res.status(201).json({
    success: true,
    id: record.id,
    tracking_code: record.tracking_code,
    persisted_to_directus: persistedToDirectus,
    message: 'درخواست مشاوره خرید شما با موفقیت ثبت شد. کارشناسان فروش آلفادسک در کوتاه‌ترین زمان با شما تماس می‌گیرند.',
  });
});

// GET /api/consultation-requests — Super Admin only
router.get('/', async (req: Request, res: Response) => {
  const reqUser = requireSuperAdmin(req, res);
  if (!reqUser) return;

  let items: ConsultationRequestRecord[] = [];
  let directusSynced = false;
  let directusWarning: string | null = null;

  if (hasDirectusAccess()) {
    try {
      const resp = await directusFetch('/items/consultation_requests?sort=-date_created&limit=500');
      if (Array.isArray(resp?.data)) {
        directusSynced = true;
        items = resp.data.map(normalizeRecord);
      }
    } catch (err: any) {
      directusWarning =
        'کالکشن consultation_requests در دایرکتوس یافت نشد یا دسترسی آن تنظیم نشده است؛ درخواست‌های ثبت‌شده موقتاً از حافظه نمایش داده می‌شوند.';
      console.warn('[Consultation] Directus fetch warning:', err?.message || err);
    }
  }

  // Merge any memory records not yet in Directus response
  const seenIds = new Set(items.map((it) => String(it.id)));
  for (const mem of consultationRequestsMemory) {
    if (!seenIds.has(String(mem.id))) {
      items.push(mem);
      seenIds.add(String(mem.id));
    }
  }

  items.sort((a, b) => Date.parse(b.date_created || '') - Date.parse(a.date_created || ''));

  return res.json({
    data: items,
    directus_synced: directusSynced,
    warning: directusWarning,
  });
});

// PATCH /api/consultation-requests/:id — Super Admin only
router.patch('/:id', async (req: Request, res: Response) => {
  const reqUser = requireSuperAdmin(req, res);
  if (!reqUser) return;

  const id = String(req.params.id || '').trim();
  if (!id) {
    return res.status(400).json({ error: 'INVALID_ID', message: 'شناسه درخواست معتبر نیست.' });
  }

  const body = req.body || {};
  const patch: Record<string, any> = {};

  if (body.status !== undefined) {
    const nextStatus = String(body.status).trim().toLowerCase() as ConsultationRequestStatus;
    if (!VALID_STATUSES.has(nextStatus)) {
      return res.status(400).json({ error: 'INVALID_STATUS', message: 'وضعیت انتخاب‌شده معتبر نیست.' });
    }
    patch.status = nextStatus;
  }

  if (body.admin_notes !== undefined) {
    patch.admin_notes = sanitizeText(body.admin_notes, 2000);
  }

  patch.reviewed_by = reqUser.userName || reqUser.userEmail || 'سوپر ادمین';
  patch.reviewed_at = new Date().toISOString();

  let updatedRecord: ConsultationRequestRecord | null = null;

  if (hasDirectusAccess()) {
    try {
      const patched = await directusFetch(`/items/consultation_requests/${encodeURIComponent(id)}`, {
        method: 'PATCH',
        body: JSON.stringify(patch),
      });
      if (patched?.data) {
        updatedRecord = normalizeRecord(patched.data);
      }
    } catch (err: any) {
      console.warn('[Consultation] Directus PATCH warning:', err?.message || err);
    }
  }

  const memIdx = consultationRequestsMemory.findIndex((r) => String(r.id) === id);
  if (memIdx >= 0) {
    consultationRequestsMemory[memIdx] = {
      ...consultationRequestsMemory[memIdx],
      ...patch,
    };
    if (!updatedRecord) updatedRecord = consultationRequestsMemory[memIdx];
  } else if (updatedRecord) {
    consultationRequestsMemory.unshift(updatedRecord);
  }

  if (!updatedRecord) {
    return res.status(404).json({ error: 'NOT_FOUND', message: 'درخواست مشاوره مورد نظر یافت نشد.' });
  }

  return res.json({
    success: true,
    data: updatedRecord,
    message: 'وضعیت و یادداشت درخواست با موفقیت ذخیره شد.',
  });
});

// DELETE /api/consultation-requests/:id — Super Admin only
router.delete('/:id', async (req: Request, res: Response) => {
  const reqUser = requireSuperAdmin(req, res);
  if (!reqUser) return;

  const id = String(req.params.id || '').trim();
  if (!id) {
    return res.status(400).json({ error: 'INVALID_ID', message: 'شناسه درخواست معتبر نیست.' });
  }

  if (hasDirectusAccess()) {
    try {
      await directusFetch(`/items/consultation_requests/${encodeURIComponent(id)}`, {
        method: 'DELETE',
      });
    } catch (err: any) {
      console.warn('[Consultation] Directus DELETE warning:', err?.message || err);
    }
  }

  const memIdx = consultationRequestsMemory.findIndex((r) => String(r.id) === id);
  if (memIdx >= 0) {
    consultationRequestsMemory.splice(memIdx, 1);
  }

  return res.json({
    success: true,
    message: 'درخواست مشاوره با موفقیت حذف شد.',
  });
});

export default router;
