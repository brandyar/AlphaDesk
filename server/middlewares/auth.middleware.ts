import { Request } from 'express';
import {
  tenantsData,
  personnelData,
  tenantMembershipsData,
  globalSessionRevocationTimestamp,
  DIRECTUS_ADMIN_ROLE_IDS,
  setLatestAccessToken,
} from '../config.ts';
import { RequestUserContext } from '../types.ts';

export interface ImpersonationOrigin {
  originalToken: string;
  adminUserId: string;
  adminPersonnelId: string;
  adminName: string;
  adminEmail: string;
  adminRoleId: string;
  adminIsDirectusAdmin: boolean;
  adminTenantId: string;
}

export interface VerifiedSessionRecord {
  userId: string;
  personnelId: string;
  email: string;
  roleId: string;
  isDirectusAdmin: boolean;
  createdAt: number;
  expiresAt?: number;
  impersonatedBy?: ImpersonationOrigin;
}

const verifiedSessionsMap = new Map<string, VerifiedSessionRecord>();
const revokedTokensMap = new Map<string, number>();
const SESSION_CACHE_MAX_AGE_MS = 24 * 60 * 60 * 1000;

export function revokeSessionToken(token?: string) {
  const clean = (token || '').trim();
  if (!clean) return;
  verifiedSessionsMap.delete(clean);
  revokedTokensMap.set(clean, Date.now());
  if (revokedTokensMap.size > 2000) {
    const now = Date.now();
    for (const [k, ts] of revokedTokensMap.entries()) {
      if (now - ts > SESSION_CACHE_MAX_AGE_MS) {
        revokedTokensMap.delete(k);
      }
    }
  }
}

export function isTokenRevoked(token?: string): boolean {
  const clean = (token || '').trim();
  if (!clean) return false;
  const ts = revokedTokensMap.get(clean);
  if (!ts) return false;
  if (Date.now() - ts > SESSION_CACHE_MAX_AGE_MS) {
    revokedTokensMap.delete(clean);
    return false;
  }
  return true;
}

export function registerVerifiedSession(token: string, record: Omit<VerifiedSessionRecord, 'createdAt'>) {
  const clean = (token || '').trim();
  if (!clean || isTokenRevoked(clean)) return;
  verifiedSessionsMap.set(clean, {
    ...record,
    createdAt: Date.now(),
  });
  // Periodic pruning if map grows large
  if (verifiedSessionsMap.size > 1000) {
    const now = Date.now();
    for (const [k, v] of verifiedSessionsMap.entries()) {
      if (now - v.createdAt > SESSION_CACHE_MAX_AGE_MS) {
        verifiedSessionsMap.delete(k);
      }
    }
  }
}

export function clearVerifiedSession(token?: string) {
  if (token) {
    verifiedSessionsMap.delete(token.trim());
  }
}

export function clearAllVerifiedSessions() {
  verifiedSessionsMap.clear();
}

export function getVerifiedSession(token?: string): VerifiedSessionRecord | null {
  if (!token) return null;
  const clean = token.trim();
  if (isTokenRevoked(clean)) {
    verifiedSessionsMap.delete(clean);
    return null;
  }
  const entry = verifiedSessionsMap.get(clean);
  if (!entry) return null;
  const now = Date.now();
  if (
    now - entry.createdAt > SESSION_CACHE_MAX_AGE_MS ||
    (entry.expiresAt && now > entry.expiresAt)
  ) {
    verifiedSessionsMap.delete(clean);
    return null;
  }
  return entry;
}

export function isSuperAdminPersonnel(p?: any | null): boolean {
  if (!p) return false;
  if (p.is_super_admin === true || p.is_super_admin === 1 || p.is_super_admin === 'true') return true;
  if (String(p.role || '').trim().toLowerCase() === 'super_admin') return true;
  const email = String(p.email || '').toLowerCase().trim();
  const username = String(p.username || '').toLowerCase().trim();
  if (
    email.includes('kiani') ||
    email === 'kiani@company.ir' ||
    username === 'kiani' ||
    String(p.id) === 'p-1'
  ) {
    return true;
  }
  return false;
}

export function matchesTenant(itemTenantId: any, activeTenantId: string): boolean {
  if (!activeTenantId || activeTenantId === 'all') return true;
  const activeStr = String(activeTenantId).trim();
  const primaryId = tenantsData.length > 0 ? String(tenantsData[0].id) : '1';
  const primarySlug = tenantsData.length > 0 && tenantsData[0].slug ? String(tenantsData[0].slug) : '';
  const isActivePrimary =
    activeStr === 'default' ||
    activeStr === '1' ||
    activeStr === primaryId ||
    (Boolean(primarySlug) && activeStr === primarySlug);

  const itemStr =
    typeof itemTenantId === 'object' && itemTenantId !== null
      ? String(itemTenantId.id ?? '')
      : itemTenantId !== null && itemTenantId !== undefined
      ? String(itemTenantId).trim()
      : '';

  if (itemStr === 'all') return true;
  // Legacy records without tenant_id belong to the primary/default organization only
  if (itemStr === '' || itemStr === 'null' || itemStr === 'undefined') {
    return isActivePrimary;
  }
  if (itemStr === activeStr) return true;

  if (isActivePrimary) {
    if (
      itemStr === 'default' ||
      itemStr === '1' ||
      itemStr === primaryId ||
      (Boolean(primarySlug) && itemStr === primarySlug)
    ) {
      return true;
    }
  }

  const activeTenant = tenantsData.find(
    (t) => String(t.id) === activeStr || (t.slug && t.slug === activeStr)
  );
  if (activeTenant) {
    if (itemStr === String(activeTenant.id) || (activeTenant.slug && itemStr === activeTenant.slug)) {
      return true;
    }
  }
  return false;
}

export function resolveUserAllowedTenantIds(params: {
  personnel?: any | null;
  userId?: string;
  userEmail?: string;
  isSuperAdmin: boolean;
}): string[] {
  if (params.isSuperAdmin) {
    return ['all'];
  }

  const set = new Set<string>();
  const cleanUserId = String(params.userId || params.personnel?.user_id || '').trim().toLowerCase();
  const cleanEmail = String(params.userEmail || params.personnel?.email || '').trim().toLowerCase();
  const cleanPId = String(params.personnel?.id || '').trim().toLowerCase();

  const addTenantId = (rawTid: any) => {
    if (rawTid === null || rawTid === undefined) return;
    const tid =
      typeof rawTid === 'object' ? String(rawTid.id ?? '').trim() : String(rawTid).trim();
    if (!tid || tid === 'all' || tid === 'null' || tid === 'undefined') return;
    // Normalize 'default' to actual primary tenant ID if known
    if (tid === 'default' && tenantsData.length > 0) {
      set.add(String(tenantsData[0].id));
    } else {
      set.add(tid);
    }
  };

  // 1. Direct personnel tenant_id
  if (params.personnel?.tenant_id) {
    addTenantId(params.personnel.tenant_id);
  }

  // 2. Explicit non-all allowed_tenant_ids on personnel
  if (Array.isArray(params.personnel?.allowed_tenant_ids)) {
    for (const tid of params.personnel.allowed_tenant_ids) {
      addTenantId(tid);
    }
  }
  if (Array.isArray(params.personnel?.permissions?.allowed_tenant_ids)) {
    for (const tid of params.personnel.permissions.allowed_tenant_ids) {
      addTenantId(tid);
    }
  }

  // 3. Active records in tenant_memberships collection
  for (const m of tenantMembershipsData) {
    if (!m || m.status !== 'active') continue;
    const mUser = String(m.user_id || '').trim().toLowerCase();
    const mPers = String(m.personnel_id || '').trim().toLowerCase();
    if ((cleanUserId && mUser && mUser === cleanUserId) || (cleanPId && mPers && mPers === cleanPId)) {
      addTenantId(m.tenant_id);
    }
  }

  // 4. Multiple active personnel records for the same user_id or email across different tenants
  for (const p of personnelData) {
    if (!p || p.status === 'inactive' || p.active === false) continue;
    const pUser = String(p.user_id || '').trim().toLowerCase();
    const pEmail = String(p.email || '').trim().toLowerCase();
    if ((cleanUserId && pUser && pUser === cleanUserId) || (cleanEmail && pEmail && pEmail === cleanEmail)) {
      addTenantId(p.tenant_id);
    }
  }

  // 5. Tenants where user is owner_user_id
  if (cleanUserId) {
    for (const t of tenantsData) {
      if (t.owner_user_id && String(t.owner_user_id).trim().toLowerCase() === cleanUserId) {
        addTenantId(t.id);
      }
    }
  }

  if (set.size === 0) {
    const fallback = tenantsData.length > 0 ? String(tenantsData[0].id) : '1';
    set.add(fallback);
  }

  return Array.from(set);
}

export function getRequestTenantId(req: Request): string {
  const headerTenant = req.headers['x-tenant-id'];
  if (headerTenant && typeof headerTenant === 'string' && headerTenant.trim()) {
    return headerTenant.trim();
  }
  const queryTenant = req.query.tenant_id;
  if (queryTenant && typeof queryTenant === 'string' && queryTenant.trim()) {
    return queryTenant.trim();
  }
  return 'all';
}

export function safeDecodeURIComponent(str?: string | null): string {
  if (!str) return '';
  try {
    return decodeURIComponent(str);
  } catch {
    return String(str);
  }
}

export function formatAvatarUrl(avatar: any, reqToken?: string): string | undefined {
  if (!avatar) return undefined;
  let raw = '';
  if (typeof avatar === 'object' && avatar !== null) {
    raw = avatar.id || avatar.filename_disk || avatar.filename_download || avatar.profile_image || avatar.avatar || avatar.url || '';
  } else if (typeof avatar === 'string') {
    raw = avatar.trim();
  }
  if (!raw) return undefined;

  raw = raw.replace(/^["']+|["']+$/g, '').trim();
  if (!raw) return undefined;

  if (raw.startsWith('data:')) return raw;

  raw = raw.replace(/([?&])access_token=[^&]+(&|$)/, '$1').replace(/[?&]$/, '');

  let cleanId = raw;
  const directusAssetsMatch = cleanId.match(/\/assets\/([a-zA-Z0-9\-_.]+)/);
  if (directusAssetsMatch && directusAssetsMatch[1]) {
    cleanId = directusAssetsMatch[1];
  } else if (cleanId.startsWith('https://api.alphadesk.ir/assets/')) {
    cleanId = cleanId.replace('https://api.alphadesk.ir/assets/', '');
  } else if (cleanId.startsWith('http://api.alphadesk.ir/assets/')) {
    cleanId = cleanId.replace('http://api.alphadesk.ir/assets/', '');
  } else if (cleanId.startsWith('/assets/')) {
    cleanId = cleanId.replace('/assets/', '');
  } else if (cleanId.startsWith('/api/assets/')) {
    cleanId = cleanId.replace('/api/assets/', '');
  }

  cleanId = cleanId.split('?')[0].split('#')[0];

  if ((cleanId.startsWith('http://') || cleanId.startsWith('https://')) && !cleanId.includes('alphadesk.ir')) {
    return cleanId;
  }

  if (cleanId.startsWith('/') && !cleanId.startsWith('/api/assets/')) {
    return cleanId;
  }

  if (cleanId) {
    return `/api/assets/${cleanId}`;
  }

  return undefined;
}

export function extractFileId(avatar: any): string | null {
  if (!avatar) return null;
  if (typeof avatar === 'object' && avatar !== null) {
    return avatar.id || avatar.filename_disk || avatar.filename_download || avatar.fileId || avatar.profile_image || avatar.avatar || null;
  }
  if (typeof avatar !== 'string') return null;
  let str = avatar.trim().replace(/^["']+|["']+$/g, '').trim();
  if (!str) return null;
  if (str.startsWith('data:')) return null;
  const match = str.match(/\/api\/assets\/([a-zA-Z0-9\-_.]+)/) || str.match(/\/assets\/([a-zA-Z0-9\-_.]+)/);
  if (match && match[1]) return match[1];
  if (!str.startsWith('http://') && !str.startsWith('https://') && !str.startsWith('/')) {
    return str;
  }
  return null;
}

export function resolveUserAvatar(user?: any, personnel?: any): string {
  if (!user && !personnel) return '';
  const candidate =
    personnel?.profile_image ||
    user?.profile_image ||
    personnel?.avatar ||
    user?.avatar ||
    (typeof user === 'string' ? user : '') ||
    '';
  return formatAvatarUrl(candidate) || '';
}

export const WORKDAY_CUTOFF_HOUR = 4;

export function getTehranWorkdayKey(
  timestampMs: number = Date.now(),
  timeZone = 'Asia/Tehran',
  cutoffHour: number = WORKDAY_CUTOFF_HOUR
): string {
  const safeTs = !timestampMs || isNaN(timestampMs) ? Date.now() : timestampMs;
  const shiftedDate = new Date(safeTs - cutoffHour * 60 * 60 * 1000);

  try {
    const dtf = new Intl.DateTimeFormat('en-CA', {
      timeZone,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    });
    return dtf.format(shiftedDate);
  } catch {
    return `${shiftedDate.getFullYear()}-${String(shiftedDate.getMonth() + 1).padStart(2, '0')}-${String(
      shiftedDate.getDate()
    ).padStart(2, '0')}`;
  }
}

export function isSessionFromPreviousDay(sessionIat: number, timeZone = 'Asia/Tehran'): boolean {
  if (!sessionIat || sessionIat <= 0 || isNaN(sessionIat)) return false;
  const sessionDate = new Date(sessionIat);
  if (isNaN(sessionDate.getTime())) return false;
  return getTehranWorkdayKey(sessionIat, timeZone) !== getTehranWorkdayKey(Date.now(), timeZone);
}

export function getRequestUser(req: Request): RequestUserContext {
  const reqAuth = (req.headers['authorization'] as string) || '';
  let bearerToken = '';
  if (reqAuth) {
    bearerToken = reqAuth.replace(/^Bearer\s+/i, '').trim();
  }
  const isImpersonationToken = bearerToken.startsWith('imp_');
  const rawTokenRevoked = Boolean(bearerToken && isTokenRevoked(bearerToken));
  // Prefer server-verified session bound to the Bearer token to prevent header spoofing
  const verifiedSession = rawTokenRevoked ? null : getVerifiedSession(bearerToken);
  // Any imp_ token that is NOT backed by an active server-side verified session is immediately rejected
  const tokenRevoked = Boolean(rawTokenRevoked || (isImpersonationToken && !verifiedSession));
  if (bearerToken && !tokenRevoked && !isImpersonationToken) {
    setLatestAccessToken(bearerToken);
  }

  const userId =
    verifiedSession?.userId ||
    (req.headers['x-user-id'] as string) ||
    (req.query.user_id as string) ||
    '';
  const personnelId =
    verifiedSession?.personnelId ||
    (req.headers['x-personnel-id'] as string) ||
    (req.query.personnel_id as string) ||
    userId;
  const userRole = verifiedSession?.impersonatedBy
    ? ''
    : (req.headers['x-user-role'] as string) || (req.query.user_role as string) || '';
  const roleId =
    verifiedSession?.roleId ||
    (req.headers['x-role-id'] as string) ||
    (req.query.role_id as string) ||
    '';
  const rawUserName = req.headers['x-user-name'] as string;
  let userName = safeDecodeURIComponent(rawUserName);
  const userEmail =
    verifiedSession?.email ||
    (req.headers['x-user-email'] as string) ||
    '';
  const requestedTenantId = getRequestTenantId(req);

  const rawSessionIat = req.headers['x-session-iat'] as string;
  const sessionIat = rawSessionIat ? parseInt(rawSessionIat, 10) : 0;
  const isDayExpired = false;
  const isSessionRevoked = Boolean(
    tokenRevoked ||
      (globalSessionRevocationTimestamp > 0 &&
        (!sessionIat || sessionIat < globalSessionRevocationTimestamp))
  );

  const cleanPId = personnelId ? String(personnelId).trim().toLowerCase() : '';
  const rawUid = cleanPId ? cleanPId.replace(/^p-/, '') : '';
  const cleanUId = userId ? String(userId).trim().toLowerCase() : '';
  const cleanEmail = userEmail ? String(userEmail).trim().toLowerCase() : '';

  // Find matching personnel records (a user might belong to multiple organizations)
  const matchingPersonnelList = personnelData.filter((p) => {
    if (!p) return false;
    const pId = p.id ? String(p.id).trim().toLowerCase() : '';
    const pUserId = p.user_id ? String(p.user_id).trim().toLowerCase() : '';
    const pEmail = p.email ? String(p.email).trim().toLowerCase() : '';

    if (cleanPId && pId && pId === cleanPId) return true;
    if (cleanPId && rawUid && pId && (pId === `p-${rawUid}` || pId === rawUid)) return true;
    if (cleanUId && pUserId && pUserId === cleanUId) return true;
    if (cleanUId && pId && pId === cleanUId) return true;
    if (cleanEmail && pEmail && pEmail === cleanEmail) return true;

    return false;
  });

  // Prefer the personnel record matching the requested tenant if user has multiple memberships
  let pMatch =
    (requestedTenantId && requestedTenantId !== 'all'
      ? matchingPersonnelList.find((p) => matchesTenant(p.tenant_id, requestedTenantId))
      : null) ||
    matchingPersonnelList[0] ||
    null;

  if (!userName && pMatch?.name) {
    userName = pMatch.name;
  }

  // Check if personnel account is inactive/suspended
  const isInactive = Boolean(
    pMatch && (pMatch.status === 'inactive' || pMatch.active === false)
  );

  const hasUserContext = Boolean(
    (verifiedSession || userId || personnelId || userEmail || req.headers['authorization']) &&
      !isSessionRevoked &&
      !isInactive
  );

  const isDirectusSystemAdmin = Boolean(
    verifiedSession?.isDirectusAdmin || DIRECTUS_ADMIN_ROLE_IDS.includes(roleId)
  );

  // Platform-wide Super Admin (ONLY super_admin sees all organizations across the platform)
  const isSuperAdmin = Boolean(
    hasUserContext &&
      (matchingPersonnelList.some((p) => isSuperAdminPersonnel(p)) ||
        (!pMatch && isDirectusSystemAdmin))
  );

  // Compute strictly allowed tenant IDs for this user
  const allowedTenantIds = hasUserContext
    ? resolveUserAllowedTenantIds({
        personnel: pMatch,
        userId,
        userEmail,
        isSuperAdmin,
      })
    : [];

  // Enforce strict tenant isolation server-side:
  // Even organization admins (role === 'admin') can ONLY access tenants they are a member of!
  let effectiveTenantId = requestedTenantId;
  if (hasUserContext && !isSuperAdmin) {
    const isRequestedAllowed =
      requestedTenantId &&
      requestedTenantId !== 'all' &&
      allowedTenantIds.some((aid) => matchesTenant(aid, requestedTenantId));

    if (isRequestedAllowed) {
      // Resolve canonical tenant id
      const matchedAllowed = allowedTenantIds.find((aid) => matchesTenant(aid, requestedTenantId));
      effectiveTenantId = matchedAllowed || requestedTenantId;
    } else {
      effectiveTenantId = allowedTenantIds[0] || (tenantsData.length > 0 ? String(tenantsData[0].id) : '1');
    }

    // Re-resolve personnel record for the effectiveTenantId if user has per-tenant records
    const tenantSpecificP = matchingPersonnelList.find((p) =>
      matchesTenant(p.tenant_id, effectiveTenantId)
    );
    if (tenantSpecificP) {
      pMatch = tenantSpecificP;
    }
  }

  // Check membership role in the effective tenant if present
  const effectiveMembership =
    !isSuperAdmin && hasUserContext
      ? tenantMembershipsData.find(
          (m) =>
            m.status === 'active' &&
            matchesTenant(m.tenant_id, effectiveTenantId) &&
            ((cleanUId && String(m.user_id || '').toLowerCase() === cleanUId) ||
              (pMatch?.id && String(m.personnel_id || '').toLowerCase() === String(pMatch.id).toLowerCase()))
        )
      : null;

  const effectiveRole = isSuperAdmin
    ? 'super_admin'
    : effectiveMembership?.role || pMatch?.role || userRole || 'marketer';

  const isTenantOwner = Boolean(
    hasUserContext &&
      (pMatch?.is_tenant_owner === true || effectiveMembership?.is_owner === true)
  );

  // Organization Admin (within their own tenant) OR Platform Super Admin
  const isOrgAdmin = Boolean(
    hasUserContext &&
      (isSuperAdmin ||
        effectiveRole === 'admin' ||
        pMatch?.role === 'admin' ||
        isTenantOwner)
  );

  // Personnel-level admin/manager (admin or sales_manager)
  const isPersonnelAdmin = Boolean(
    hasUserContext &&
      (isOrgAdmin || effectiveRole === 'sales_manager' || pMatch?.role === 'sales_manager')
  );

  // Customer visibility rule: Org Admin OR sales manager OR explicitly enabled in permissions
  const canViewAllCustomers = Boolean(
    isOrgAdmin ||
      effectiveRole === 'sales_manager' ||
      pMatch?.role === 'sales_manager' ||
      pMatch?.permissions?.can_view_all_customers === true
  );

  // Administrative report view scope
  const reportViewScope: 'all' | 'own_only' | 'specific_personnel' =
    isOrgAdmin || effectiveRole === 'sales_manager' || pMatch?.role === 'sales_manager'
      ? (pMatch?.permissions?.report_view_scope as any) || 'all'
      : (pMatch?.permissions?.report_view_scope as any) || 'own_only';

  const visibleReportPersonnelIds: string[] =
    pMatch?.permissions?.visible_report_personnel_ids || [];

  return {
    userId: isSessionRevoked || isInactive ? '' : userId,
    personnelId: isSessionRevoked || isInactive ? '' : (pMatch?.id || personnelId),
    userRole: effectiveRole,
    roleId,
    isSuperAdmin,
    isAdmin: isOrgAdmin,
    isTenantOwner,
    isPersonnelAdmin,
    canViewAllCustomers,
    reportViewScope,
    visibleReportPersonnelIds,
    allowedTenantIds,
    userName: isSessionRevoked || isInactive ? '' : userName,
    userEmail: isSessionRevoked || isInactive ? '' : userEmail,
    tenantId: effectiveTenantId,
    isAuthenticated: hasUserContext,
    isSessionRevoked,
    isDayExpired,
    isInactive,
  };
}

export function isCentralAdmin(req: Request): boolean {
  const user = getRequestUser(req);
  return Boolean(user.isSuperAdmin);
}

export function checkInactivePersonnel(req: Request, res: any, next: any) {
  // Allow health checks, login, public billing storefront/callback, and static assets
  const path = req.path || '';
  if (
    path.startsWith('/health') ||
    path.startsWith('/api/health') ||
    path.startsWith('/api/auth/login') ||
    path.startsWith('/auth/login') ||
    path.startsWith('/api/auth/logout') ||
    path.startsWith('/auth/logout') ||
    path.startsWith('/api/auth/register') ||
    path.startsWith('/api/billing/plans') ||
    path.startsWith('/api/billing/validate-discount') ||
    path.startsWith('/api/billing/check-slug') ||
    path.startsWith('/api/billing/checkout') ||
    path.startsWith('/api/billing/callback') ||
    path.startsWith('/api/billing/order-status') ||
    path.startsWith('/api/assets') ||
    path.startsWith('/assets')
  ) {
    return next();
  }

  const user = getRequestUser(req);

  if (user.isInactive) {
    return res.status(403).json({
      error: 'ACCOUNT_INACTIVE',
      message: 'حساب کاربری شما توسط مدیریت غیرفعال شده است و امکان استفاده از سامانه را ندارید. لطفاً با مدیر سیستم تماس بگیرید.',
    });
  }

  next();
}
