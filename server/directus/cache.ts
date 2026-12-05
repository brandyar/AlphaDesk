import {
  directusUrl,
  directusAdminToken,
  customersData,
  setCustomersData,
  reportsData,
  tenantsData,
  personnelData,
} from '../config.ts';
import { fetchAllDirectusItems, directusFetchAllPages, directusFetch } from './client.ts';
import { normalizePersianString } from '../services/phoneNormalizer.ts';

interface DataCache<T> {
  timestamp: number;
  data: T;
  meta?: any;
}

let customersCache: DataCache<any[]> | null = null;
let customersCacheInFlight: Promise<any[]> | null = null;
let reportsCache: DataCache<any[]> | null = null;
const CACHE_TTL_MS = 300000; // 5 minutes cache

export function invalidateCustomersCache() {
  customersCache = null;
  customersCacheInFlight = null;
}

export function upsertCustomerInCache(customer: any) {
  if (!customer || !customer.id || !customersCache || !Array.isArray(customersCache.data)) return;
  const targetId = String(customer.id);
  const idx = customersCache.data.findIndex((c) => c && String(c.id) === targetId);
  if (idx >= 0) {
    customersCache.data[idx] = { ...customersCache.data[idx], ...customer };
  } else {
    customersCache.data.unshift(customer);
  }
  customersCache.meta = { total_count: customersCache.data.length };
}

export function removeCustomerFromCache(customerId: string) {
  if (!customerId || !customersCache || !Array.isArray(customersCache.data)) return;
  const targetId = String(customerId);
  customersCache.data = customersCache.data.filter((c) => c && String(c.id) !== targetId);
  customersCache.meta = { total_count: customersCache.data.length };
}

export function invalidateReportsCache() {
  reportsCache = null;
}

export async function ensureCustomersCache(forceRefresh = false): Promise<any[]> {
  const now = Date.now();
  if (!forceRefresh && customersCache && now - customersCache.timestamp < CACHE_TTL_MS) {
    return customersCache.data;
  }

  if (!forceRefresh && customersCacheInFlight) {
    return customersCacheInFlight;
  }

  const refreshPromise = (async () => {
    const res = await directusFetchAllPages('/items/customers?sort=-date_created', {}, 50000).catch(() => null);
    const items = res?.data || [];
    if (items && items.length > 0) {
      customersCache = {
        timestamp: Date.now(),
        data: items,
        meta: { total_count: items.length },
      };
      return items;
    }
    return customersCache?.data || customersData;
  })().finally(() => {
    if (customersCacheInFlight === refreshPromise) {
      customersCacheInFlight = null;
    }
  });

  customersCacheInFlight = refreshPromise;
  return refreshPromise;
}

export async function ensureReportsCache(forceRefresh = false): Promise<any[]> {
  const now = Date.now();
  if (!forceRefresh && reportsCache && now - reportsCache.timestamp < CACHE_TTL_MS) {
    return reportsCache.data;
  }

  const res = await directusFetch('/items/customer_reports?limit=500&sort=-date_created').catch(() => null);
  const items = res?.data || [];
  if (items && items.length > 0) {
    reportsCache = {
      timestamp: Date.now(),
      data: items,
      meta: { total_count: items.length },
    };
    return items;
  }
  return reportsCache?.data || reportsData;
}

export function isPersonnelNeverExpiringServer(p: any): boolean {
  if (!p) return false;
  const topVal = p.never_expire_customers;
  if (topVal === true || topVal === 1 || topVal === 'true') return true;
  if (topVal === false || topVal === 0 || topVal === 'false') return false;
  const permVal = p.permissions?.never_expire_customers;
  return permVal === true || permVal === 1 || permVal === 'true';
}

export function getNeverExpiringPersonnelIds(): string[] {
  const ids = new Set<string>();
  for (const p of personnelData) {
    if (!p || !isPersonnelNeverExpiringServer(p)) continue;
    if (p.id) {
      const s = String(p.id).trim();
      ids.add(s);
      const raw = s.replace(/^p-/i, '');
      if (raw && raw !== s) ids.add(raw);
    }
    if (p.user_id) {
      ids.add(String(p.user_id).trim());
    }
  }
  return Array.from(ids);
}

export function isMarketerNeverExpiring(
  assignedMarketerId?: string | null,
  assignedMarketerName?: string | null
): boolean {
  const cleanId = assignedMarketerId ? String(assignedMarketerId).trim().toLowerCase() : '';
  const rawId = cleanId.replace(/^p-/, '');
  const normName = normalizePersianString(assignedMarketerName);

  if (!cleanId && !normName) return false;

  for (const p of personnelData) {
    if (!p || !isPersonnelNeverExpiringServer(p)) continue;
    const pId = p.id ? String(p.id).trim().toLowerCase() : '';
    const rawPId = pId.replace(/^p-/, '');
    const pUserId = p.user_id ? String(p.user_id).trim().toLowerCase() : '';

    if (cleanId) {
      if (pId && (pId === cleanId || (rawId && rawPId === rawId))) return true;
      if (pUserId && (pUserId === cleanId || (rawId && pUserId === rawId))) return true;
    }
    if (normName && p.name) {
      const pNameNorm = normalizePersianString(p.name);
      if (pNameNorm && pNameNorm === normName) return true;
    }
  }

  return false;
}

export function computeCustomerExpiration(c: any): any {
  if (!c) return c;
  const neverExpires = isMarketerNeverExpiring(c.assigned_marketer_id, c.assigned_marketer_name);
  const isExpired = neverExpires
    ? false
    : Boolean(
        c.assignment_deadline &&
          c.status !== 'قرارداد' &&
          c.status !== 'لیست سیاه' &&
          new Date().getTime() > new Date(c.assignment_deadline).getTime()
      );

  const rawTenant = c.tenant_id;
  const tId =
    typeof rawTenant === 'object' && rawTenant !== null
      ? String(rawTenant.id)
      : rawTenant !== null && rawTenant !== undefined
      ? String(rawTenant)
      : 'default';
  const tObj = tenantsData.find((t) => String(t.id) === tId || t.slug === tId);

  const contacts = Array.isArray(c.contacts) ? c.contacts : [];

  const rawMobiles = Array.isArray(c.mobile_numbers)
    ? c.mobile_numbers
    : typeof c.mobile_numbers === 'string'
    ? [c.mobile_numbers]
    : [];
  const mobileNumbers =
    rawMobiles.length > 0
      ? rawMobiles
      : contacts
          .filter((ct: any) => ct.channel_type === 'mobile')
          .map((ct: any) => ct.normalized_value || ct.value);

  const rawLandlines = Array.isArray(c.landline_numbers)
    ? c.landline_numbers
    : typeof c.landline_numbers === 'string'
    ? [c.landline_numbers]
    : [];
  const landlineNumbers =
    rawLandlines.length > 0
      ? rawLandlines
      : contacts
          .filter((ct: any) => ct.channel_type === 'landline')
          .map((ct: any) => ct.normalized_value || ct.value);

  const rawTelegram = Array.isArray(c.telegram_ids)
    ? c.telegram_ids
    : typeof c.telegram_ids === 'string'
    ? [c.telegram_ids]
    : [];
  const telegramIds =
    rawTelegram.length > 0
      ? rawTelegram
      : contacts
          .filter((ct: any) => ct.channel_type === 'telegram')
          .map((ct: any) => ct.value);

  const rawInstagram = Array.isArray(c.instagram_ids)
    ? c.instagram_ids
    : typeof c.instagram_ids === 'string'
    ? [c.instagram_ids]
    : [];
  const instagramIds =
    rawInstagram.length > 0
      ? rawInstagram
      : contacts
          .filter((ct: any) => ct.channel_type === 'instagram')
          .map((ct: any) => ct.value);

  const rawEmails = Array.isArray(c.emails)
    ? c.emails
    : typeof c.emails === 'string'
    ? [c.emails]
    : [];
  const emails =
    rawEmails.length > 0
      ? rawEmails
      : contacts
          .filter((ct: any) => ct.channel_type === 'email')
          .map((ct: any) => ct.value);

  const rawWebsites = Array.isArray(c.websites)
    ? c.websites
    : typeof c.websites === 'string'
    ? [c.websites]
    : [];
  const websites =
    rawWebsites.length > 0
      ? rawWebsites
      : contacts
          .filter((ct: any) => ct.channel_type === 'website')
          .map((ct: any) => ct.value);

  return {
    ...c,
    company_name: c.company_name || 'بدون نام',
    business_type: c.business_type || '',
    city: c.city || 'نامشخص',
    province: c.province || '',
    status: c.status || 'تماس برقرار نشده',
    assigned_marketer_name: c.assigned_marketer_name || 'تخصیص نیافته',
    mobile_numbers: mobileNumbers,
    landline_numbers: landlineNumbers,
    telegram_ids: telegramIds,
    instagram_ids: instagramIds,
    emails: emails,
    websites: websites,
    manager_phones: Array.isArray(c.manager_phones)
      ? c.manager_phones
      : typeof c.manager_phones === 'string'
      ? [c.manager_phones]
      : [],
    negotiator_phones: Array.isArray(c.negotiator_phones)
      ? c.negotiator_phones
      : typeof c.negotiator_phones === 'string'
      ? [c.negotiator_phones]
      : [],
    contacts: contacts,
    is_expired: isExpired,
    never_expires: neverExpires,
    claimed_from_pool: Boolean(c.claimed_from_pool),
    claimed_from_pool_at: c.claimed_from_pool_at || null,
    tenant_id: tId,
    tenant_name:
      (typeof rawTenant === 'object' && rawTenant?.name) || (tObj ? tObj.name : 'سازمان مرکزی'),
  };
}

export function updateExpirationFlags() {
  setCustomersData(customersData.map((c) => computeCustomerExpiration(c)));
}

export const activeCustomerCreationLocks = new Set<string>();

export interface RecentCustomerCache {
  id: string;
  company_name: string;
  phones: string[];
  customer: any;
  timestamp: number;
}

export const recentCustomerCreations: RecentCustomerCache[] = [];
