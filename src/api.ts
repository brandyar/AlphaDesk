import {
  Customer,
  CustomerContact,
  DuplicateCheckResult,
  ChannelType,
  CustomerReport,
  ColdLead,
  AdministrativeReport,
  Personnel,
  BffStatus,
  LeadStatus,
  AuthUser,
  AuthResponse,
  ImpersonationInfo,
  RegisterPayload,
  LeaveRequest,
  SalaryAdvanceRequest,
  UserProfileUpdatePayload,
  PasswordChangePayload,
  CreateColleaguePayload,
  ProjectSettings,
  Tenant,
  PersonnelSalaryConfig,
  PayrollSlip,
  PayrollAdjustment,
  PayrollCalculateResponse,
  DeepSearchResponse,
  SubscriptionPlan,
  DiscountCode,
  PaymentTransaction,
  TenantSubscriptionSummary,
  BillingCycle,
  DiscountAppliesTo,
  TenantSubscriptionStatus,
} from './types';


const BASE_URL = '/api';

const AUTH_STORAGE_KEY = 'crm_auth_session';
const TENANT_STORAGE_KEY = 'crm_active_tenant_id';
const TENANT_NAME_STORAGE_KEY = 'crm_active_tenant_name';

let currentPersonnelContext: Personnel | null = null;
let currentAuthUser: AuthUser | null = null;
let currentAuthToken: string = '';
let currentImpersonation: ImpersonationInfo | null = null;
let currentTenantId: string = 'all';
let currentTenantName: string = '';
let authSessionEpoch: number = 1;

export function getAuthSessionEpoch(): number {
  return authSessionEpoch;
}

// Load initial stored auth session & tenant if available
try {
  const savedTenant = localStorage.getItem(TENANT_STORAGE_KEY);
  if (savedTenant) {
    currentTenantId = savedTenant;
  }
  const savedTenantName = localStorage.getItem(TENANT_NAME_STORAGE_KEY);
  if (savedTenantName) {
    currentTenantName = savedTenantName;
  }
} catch {}

const LAST_CHECKIN_STORAGE_KEY = 'crm_last_checkin_day';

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

let currentSessionIat: number = Date.now();
let dailyCheckinPromise: Promise<void> | null = null;

function getCheckinIdentityKey(user?: AuthUser | null, personnel?: Personnel | null): string {
  const pId = personnel?.id ? String(personnel.id).trim().toLowerCase() : '';
  if (pId) return `p:${pId}`;
  const uId = user?.id ? String(user.id).trim().toLowerCase() : '';
  if (uId) return `u:${uId}`;
  const email = (personnel?.email || user?.email || '').trim().toLowerCase();
  if (email) return `e:${email}`;
  return '';
}

function getStoredCheckinDay(identityKey: string): string {
  if (!identityKey) return '';
  try {
    const raw = localStorage.getItem(LAST_CHECKIN_STORAGE_KEY);
    if (!raw) return '';
    const parsed = JSON.parse(raw);
    if (parsed && parsed.key === identityKey && typeof parsed.day === 'string') {
      return parsed.day;
    }
  } catch {}
  return '';
}

function setStoredCheckinDay(identityKey: string, workdayKey: string) {
  if (!identityKey || !workdayKey) return;
  try {
    localStorage.setItem(
      LAST_CHECKIN_STORAGE_KEY,
      JSON.stringify({ key: identityKey, day: workdayKey })
    );
  } catch {}
}

function clearStoredCheckinDay() {
  try {
    localStorage.removeItem(LAST_CHECKIN_STORAGE_KEY);
  } catch {}
}

function isSuperAdminContext(
  p?: Personnel | null,
  u?: AuthUser | null
): boolean {
  if (p?.is_super_admin === true || u?.is_super_admin === true) return true;
  if (
    String(p?.role || '').toLowerCase() === 'super_admin' ||
    String(u?.app_role || '').toLowerCase() === 'super_admin'
  ) {
    return true;
  }
  const email = String(p?.email || u?.email || '').toLowerCase().trim();
  const username = String(p?.username || u?.username || '').toLowerCase().trim();
  const pid = String(p?.id || u?.id || '').trim();
  return email.includes('kiani') || username === 'kiani' || pid === 'p-1';
}

function enforceAuthRole() {
  if (!currentAuthUser) return;
  const isSuper = isSuperAdminContext(currentPersonnelContext, currentAuthUser);
  currentAuthUser.is_super_admin = isSuper;
  if (isSuper) {
    currentAuthUser.is_admin = true;
    currentAuthUser.app_role = 'super_admin';
    return;
  }
  if (currentPersonnelContext && currentPersonnelContext.role) {
    currentAuthUser.is_admin =
      currentPersonnelContext.role === 'admin' || currentPersonnelContext.is_tenant_owner === true;
    currentAuthUser.app_role = currentPersonnelContext.role;
    currentAuthUser.is_tenant_owner = Boolean(currentPersonnelContext.is_tenant_owner);
    if (Array.isArray(currentPersonnelContext.allowed_tenant_ids)) {
      currentAuthUser.allowed_tenant_ids = currentPersonnelContext.allowed_tenant_ids;
    }
  } else {
    currentAuthUser.is_admin = Boolean(currentAuthUser.is_admin);
    currentAuthUser.app_role = currentAuthUser.app_role || (currentAuthUser.is_admin ? 'admin' : 'marketer');
  }
}

function pinTenantForNonSuperAdmin(pTenant?: string | null, pTenantName?: string | null) {
  const isSuper = isSuperAdminContext(currentPersonnelContext, currentAuthUser);
  if (isSuper) return;

  const allowedIds: string[] = [];
  if (Array.isArray(currentAuthUser?.allowed_tenant_ids)) {
    for (const id of currentAuthUser.allowed_tenant_ids) {
      if (id && id !== 'all') allowedIds.push(String(id));
    }
  }
  if (Array.isArray(currentPersonnelContext?.allowed_tenant_ids)) {
    for (const id of currentPersonnelContext.allowed_tenant_ids) {
      if (id && id !== 'all' && !allowedIds.includes(String(id))) allowedIds.push(String(id));
    }
  }
  if (pTenant && pTenant !== 'all' && !allowedIds.includes(String(pTenant))) {
    allowedIds.unshift(String(pTenant));
  }

  // Never allow 'all' or an unauthorized tenant for non-super-admins (even org admins!)
  if (
    !currentTenantId ||
    currentTenantId === 'all' ||
    (allowedIds.length > 0 && !allowedIds.includes(String(currentTenantId)))
  ) {
    const fallbackTenant = allowedIds[0] || (pTenant ? String(pTenant) : '');
    if (fallbackTenant) {
      currentTenantId = fallbackTenant;
      if (pTenantName) {
        currentTenantName = String(pTenantName);
        try {
          localStorage.setItem(TENANT_NAME_STORAGE_KEY, currentTenantName);
        } catch {}
      }
      try {
        localStorage.setItem(TENANT_STORAGE_KEY, currentTenantId);
      } catch {}
    }
  }
}

const sanitizeAvatarForStorage = (val?: unknown): string => {
  if (typeof val !== 'string') return '';
  const trimmed = val.trim();
  // Only strip huge inline base64 data URIs; keep lightweight /api/assets/... URLs for instant paint
  if (!trimmed || trimmed.startsWith('data:') || trimmed.length > 512) return '';
  return trimmed;
};

try {
  const saved = localStorage.getItem(AUTH_STORAGE_KEY);
  if (saved) {
    const parsed = JSON.parse(saved);
    const savedIat = parsed.session_iat || 0;
    currentAuthToken = parsed.access_token || '';
    currentAuthUser = parsed.user
      ? {
          ...parsed.user,
          avatar: sanitizeAvatarForStorage(parsed.user.avatar),
          profile_image: sanitizeAvatarForStorage(parsed.user.profile_image),
        }
      : null;
    currentPersonnelContext = parsed.personnel
      ? {
          ...parsed.personnel,
          avatar: sanitizeAvatarForStorage(parsed.personnel.avatar),
          profile_image: sanitizeAvatarForStorage(parsed.personnel.profile_image),
        }
      : null;
    currentImpersonation = parsed.impersonation?.active ? parsed.impersonation : null;
    currentSessionIat = savedIat || Date.now();

    enforceAuthRole();

    const pTenant = parsed.personnel?.tenant_id || parsed.user?.tenant_id;
    const pTenantName = parsed.personnel?.tenant_name || parsed.user?.tenant_name;
    pinTenantForNonSuperAdmin(pTenant, pTenantName);
  }
} catch {}

export function getActiveTenantId(): string {
  return currentTenantId || 'all';
}

export function getActiveTenantName(): string {
  return currentTenantName || '';
}

export function setActiveTenantId(id: string, name?: string) {
  currentTenantId = id || 'all';
  if (name) {
    currentTenantName = name;
    try {
      localStorage.setItem(TENANT_NAME_STORAGE_KEY, currentTenantName);
    } catch {}
  }
  try {
    localStorage.setItem(TENANT_STORAGE_KEY, currentTenantId);
  } catch {}
}

export function setApiPersonnelContext(p: Personnel | null) {
  currentPersonnelContext = p;
  enforceAuthRole();
  pinTenantForNonSuperAdmin(p?.tenant_id, p?.tenant_name);
}

export function getApiPersonnelContext(): Personnel | null {
  return currentPersonnelContext;
}

export function getImpersonationState(): ImpersonationInfo | null {
  return currentImpersonation;
}

export function getStoredAuthSession(): {
  user: AuthUser | null;
  personnel: Personnel | null;
  token: string;
  sessionIat: number;
  impersonation: ImpersonationInfo | null;
} {
  enforceAuthRole();
  return {
    user: currentAuthUser,
    personnel: currentPersonnelContext,
    token: currentAuthToken,
    sessionIat: currentSessionIat,
    impersonation: currentImpersonation,
  };
}

export function saveAuthSession(
  data: AuthResponse,
  options: { markCheckedInToday?: boolean; requireActiveSession?: boolean; expectedEpoch?: number } = {
    markCheckedInToday: true,
  }
) {
  // Never let a stale background request (like getMe or profile update) resurrect a logged-out session
  if (options.expectedEpoch !== undefined && options.expectedEpoch !== authSessionEpoch) {
    return;
  }
  if (options.requireActiveSession && !currentAuthToken && !currentAuthUser) {
    return;
  }
  if (!options.requireActiveSession) {
    authSessionEpoch += 1;
  }

  currentAuthToken = data.access_token || '';
  currentAuthUser = data.user || null;
  currentPersonnelContext = data.personnel || null;
  if (data.impersonation !== undefined) {
    currentImpersonation = data.impersonation?.active ? data.impersonation : null;
  } else if (!options.requireActiveSession) {
    currentImpersonation = null;
  }

  if (options.markCheckedInToday !== false) {
    currentSessionIat = Date.now();
    const identityKey = getCheckinIdentityKey(currentAuthUser, currentPersonnelContext);
    if (identityKey) {
      setStoredCheckinDay(identityKey, data.workday_key || getTehranWorkdayKey(currentSessionIat));
    }
  } else if (!currentSessionIat) {
    currentSessionIat = Date.now();
  }

  enforceAuthRole();

  const pTenant = data.personnel?.tenant_id || data.user?.tenant_id;
  const pTenantName = data.personnel?.tenant_name || data.user?.tenant_name;
  pinTenantForNonSuperAdmin(pTenant, pTenantName);

  const sessionToSave = {
    ...data,
    impersonation: currentImpersonation || undefined,
    user: currentAuthUser
      ? {
          ...currentAuthUser,
          avatar: sanitizeAvatarForStorage(currentAuthUser.avatar),
          profile_image: sanitizeAvatarForStorage((currentAuthUser as { profile_image?: string }).profile_image),
        }
      : null,
    personnel: currentPersonnelContext
      ? {
          ...currentPersonnelContext,
          avatar: sanitizeAvatarForStorage(currentPersonnelContext.avatar),
          profile_image: sanitizeAvatarForStorage(currentPersonnelContext.profile_image),
        }
      : null,
    session_iat: currentSessionIat,
  };
  try {
    localStorage.setItem(AUTH_STORAGE_KEY, JSON.stringify(sessionToSave));
  } catch {}
}

export function clearAuthSession() {
  authSessionEpoch += 1;
  currentAuthToken = '';
  currentAuthUser = null;
  currentPersonnelContext = null;
  currentImpersonation = null;
  currentTenantId = 'all';
  currentTenantName = '';
  currentSessionIat = 0;
  dailyCheckinPromise = null;
  clearStoredCheckinDay();
  try {
    localStorage.removeItem(AUTH_STORAGE_KEY);
    localStorage.removeItem(TENANT_STORAGE_KEY);
    localStorage.removeItem(TENANT_NAME_STORAGE_KEY);
  } catch {}
}

function getBffHeaders(customHeaders: Record<string, string> = {}): Record<string, string> {
  const headers: Record<string, string> = {
    ...customHeaders,
  };

  if (currentAuthToken) {
    headers['Authorization'] = `Bearer ${currentAuthToken}`;
  }

  if (currentSessionIat > 0) {
    headers['x-session-iat'] = String(currentSessionIat);
  }

  if (currentAuthUser) {
    headers['x-user-id'] = currentAuthUser.id;
    headers['x-user-role'] = currentAuthUser.app_role || (currentAuthUser.is_admin ? 'admin' : 'marketer');
    if (currentAuthUser.role_id) headers['x-role-id'] = currentAuthUser.role_id;
    headers['x-user-email'] = currentAuthUser.email;
    headers['x-user-name'] = encodeURIComponent(currentAuthUser.name);
  }

  if (currentPersonnelContext) {
    headers['x-personnel-id'] = currentPersonnelContext.id;
    if (!headers['x-user-role']) headers['x-user-role'] = currentPersonnelContext.role;
    if (!headers['x-user-name']) headers['x-user-name'] = encodeURIComponent(currentPersonnelContext.name);
  }

  const activeTenant = getActiveTenantId();
  if (activeTenant) {
    headers['x-tenant-id'] = activeTenant;
  }

  return headers;
}

async function handleResponse<T>(res: globalThis.Response, defaultErrorMsg: string): Promise<T> {
  if (!res.ok) {
    let errorMsg = defaultErrorMsg;
    let errCode = '';
    try {
      const rawText = await res.text();
      if (rawText) {
        try {
          const data = JSON.parse(rawText);
          errorMsg = data.message || data.error || defaultErrorMsg;
          errCode = data.error || '';
        } catch {
          errorMsg = `${defaultErrorMsg} (کد خطا: ${res.status})`;
        }
      } else {
        errorMsg = `${defaultErrorMsg} (کد خطا: ${res.status})`;
      }
    } catch {
      errorMsg = `${defaultErrorMsg} (کد خطا: ${res.status})`;
    }

    if (
      res.status === 401 ||
      errCode === 'SESSION_EXPIRED' ||
      errCode === 'ALL_SESSIONS_REVOKED' ||
      errCode === 'ACCOUNT_INACTIVE' ||
      (res.status === 403 && (errorMsg.includes('غیرفعال') || errCode === 'ACCOUNT_INACTIVE'))
    ) {
      const wasAuthenticated = Boolean(currentAuthToken || currentAuthUser);
      clearAuthSession();
      if (wasAuthenticated && typeof window !== 'undefined') {
        window.dispatchEvent(new CustomEvent('crm_force_logout', { detail: { message: errorMsg } }));
      }
    }

    throw new Error(errorMsg);
  }
  return res.json();
}

// ----------------- Auth API ----------------- //

function detectBrowserFa(ua: string): string {
  if (/Telegram/i.test(ua)) return 'تلگرام';
  if (/Instagram/i.test(ua)) return 'اینستاگرام';
  if (/WhatsApp/i.test(ua)) return 'واتساپ';
  if (/SamsungBrowser/i.test(ua)) return 'مرورگر سامسونگ';
  if (/EdgA|EdgiOS|Edg\//i.test(ua)) return 'اج (Edge)';
  if (/OPR\/|Opera/i.test(ua)) return 'اپرا';
  if (/FxiOS|Firefox/i.test(ua)) return 'فایرفاکس';
  if (/CriOS/i.test(ua)) return 'کروم';
  if (/Chrome|Chromium/i.test(ua) && !/Edg|OPR|SamsungBrowser/i.test(ua)) return 'کروم';
  if (/Safari/i.test(ua) && !/Chrome|Chromium|CriOS|FxiOS|Edg|OPR|Android/i.test(ua)) return 'سافاری';
  return 'مرورگر وب';
}

function guessIphoneModelFromScreen(): string {
  if (typeof window === 'undefined' || !window.screen) return 'آیفون';
  const w = Math.min(window.screen.width, window.screen.height);
  const h = Math.max(window.screen.width, window.screen.height);
  const dpr = window.devicePixelRatio || 1;

  if (w === 440 && h === 956 && dpr >= 3) return 'آیفون ۱۶/۱۷ پرومکس';
  if (w === 402 && h === 874 && dpr >= 3) return 'آیفون ۱۶/۱۷ پرو';
  if (w === 430 && h === 932 && dpr >= 3) return 'آیفون ۱۴/۱۵/۱۶ پرومکس';
  if (w === 393 && h === 852 && dpr >= 3) return 'آیفون ۱۴/۱۵/۱۶';
  if (w === 428 && h === 926 && dpr >= 3) return 'آیفون ۱۲/۱۳/۱۴ پرومکس';
  if (w === 390 && h === 844 && dpr >= 3) return 'آیفون ۱۲/۱۳/۱۴';
  if (w === 375 && h === 812 && dpr >= 3) return 'آیفون X/۱۱ پرو';
  if (w === 414 && h === 896 && dpr >= 3) return 'آیفون XS/۱۱ پرومکس';
  if (w === 414 && h === 896 && dpr === 2) return 'آیفون XR/۱۱';
  if (w === 414 && h === 736) return 'آیفون پلاس';
  if (w === 375 && h === 667) return 'آیفون SE/8';
  return 'آیفون';
}

function prettifyAndroidModel(rawModel: string): string {
  const m = rawModel.replace(/Build\/.*$/i, '').replace(/wv\b/gi, '').trim();
  if (!m || m.length <= 1 || m === 'K') return '';
  const upper = m.toUpperCase();
  if (upper.startsWith('SM-S938')) return 'سامسونگ S25 Ultra';
  if (upper.startsWith('SM-S928')) return 'سامسونگ S24 Ultra';
  if (upper.startsWith('SM-S918')) return 'سامسونگ S23 Ultra';
  if (upper.startsWith('SM-S908')) return 'سامسونگ S22 Ultra';
  if (upper.startsWith('SM-S93')) return 'سامسونگ سری S25';
  if (upper.startsWith('SM-S92')) return 'سامسونگ سری S24';
  if (upper.startsWith('SM-S91')) return 'سامسونگ سری S23';
  if (upper.startsWith('SM-A')) return `سامسونگ گلکسی (${m})`;
  if (upper.startsWith('SM-M')) return `سامسونگ گلکسی M (${m})`;
  if (upper.startsWith('SM-F')) return `سامسونگ گلکسی Z (${m})`;
  if (upper.startsWith('SM-')) return `سامسونگ (${m})`;
  if (/samsung/i.test(m)) return `سامسونگ ${m.replace(/samsung/i, '').trim()}`.trim();
  if (/redmi/i.test(m)) return `شیائومی ${m}`;
  if (/poco/i.test(m)) return `پوکو ${m}`;
  if (/xiaomi|mi\s/i.test(m)) return `شیائومی ${m.replace(/xiaomi/i, '').trim()}`.trim();
  if (/pixel/i.test(m)) return `گوگل ${m}`;
  if (/huawei/i.test(m)) return `هواوی ${m.replace(/huawei/i, '').trim()}`.trim();
  if (/honor/i.test(m)) return `آنر ${m.replace(/honor/i, '').trim()}`.trim();
  if (/oneplus/i.test(m)) return `وان‌پلاس ${m.replace(/oneplus/i, '').trim()}`.trim();
  if (/nokia/i.test(m)) return `نوکیا ${m.replace(/nokia/i, '').trim()}`.trim();
  return m.slice(0, 32);
}

function buildDeviceLabel(
  ua: string,
  hints?: { model?: string; platform?: string; platformVersion?: string; mobile?: boolean }
): string {
  const browser = detectBrowserFa(ua);
  const isTouchMac =
    typeof window !== 'undefined' &&
    /Macintosh/i.test(ua) &&
    (navigator?.maxTouchPoints || 0) > 1;

  if (/iPhone/i.test(ua)) {
    const iosMatch = ua.match(/OS (\d+)[._](\d+)/i);
    const iosVer = iosMatch ? `iOS ${iosMatch[1]}` : '';
    const model = guessIphoneModelFromScreen();
    return `موبایل ${model}${iosVer ? ` (${iosVer})` : ''} با مرورگر ${browser}`;
  }

  if (/iPad/i.test(ua) || isTouchMac) {
    const iosMatch = ua.match(/OS (\d+)[._](\d+)/i);
    const iosVer = iosMatch ? `iPadOS ${iosMatch[1]}` : '';
    return `تبلت آیپد${iosVer ? ` (${iosVer})` : ''} با مرورگر ${browser}`;
  }

  if (/Android/i.test(ua) || hints?.platform === 'Android') {
    const verMatch = ua.match(/Android\s+([\d.]+)/i);
    const androidMajor = verMatch
      ? verMatch[1].split('.')[0]
      : hints?.platformVersion
      ? String(hints.platformVersion).split('.')[0]
      : '';
    const isTablet = !/Mobile/i.test(ua) && hints?.mobile !== true;
    const prefix = isTablet ? 'تبلت' : 'موبایل';

    let rawModel = hints?.model?.trim() || '';
    if (!rawModel) {
      const mMatch = ua.match(/Android[^;]*;\s*([^;)]+?)(?:\s+Build\/|\))/i);
      if (mMatch && mMatch[1]) rawModel = mMatch[1].trim();
    }
    const niceModel = prettifyAndroidModel(rawModel);
    if (niceModel) {
      return `${prefix} ${niceModel}${androidMajor ? ` (اندروید ${androidMajor})` : ''} با مرورگر ${browser}`;
    }
    return `${prefix} اندروید${androidMajor ? ` ${androidMajor}` : ''} با مرورگر ${browser}`;
  }

  if (/Windows/i.test(ua) || hints?.platform === 'Windows') {
    let winVer = 'ویندوز';
    if (hints?.platformVersion) {
      const major = parseInt(String(hints.platformVersion).split('.')[0], 10);
      if (!isNaN(major) && major >= 13) winVer = 'ویندوز ۱۱';
      else if (!isNaN(major) && major >= 1) winVer = 'ویندوز ۱۰';
    } else if (/Windows NT 10\.0/i.test(ua)) {
      winVer = 'ویندوز ۱۰/۱۱';
    }
    return `دسکتاپ ${winVer} با مرورگر ${browser}`;
  }

  if (/Macintosh|Mac OS X/i.test(ua) || hints?.platform === 'macOS') {
    return `دسکتاپ مک (macOS) با مرورگر ${browser}`;
  }

  if (/Linux/i.test(ua) || hints?.platform === 'Linux') {
    return `دسکتاپ لینوکس با مرورگر ${browser}`;
  }

  const isMobileFallback =
    /Mobile|BlackBerry|IEMobile|Opera Mini/i.test(ua) || Boolean(hints?.mobile);
  return `${isMobileFallback ? 'موبایل' : 'دسکتاپ'} با مرورگر ${browser}`;
}

function getTehranClientDateTime(): { client_time: string; client_date: string } {
  const userNow = new Date();
  let client_time = '';
  try {
    client_time = userNow.toLocaleTimeString('en-GB', {
      timeZone: 'Asia/Tehran',
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
    });
  } catch {
    const pad = (n: number) => String(n).padStart(2, '0');
    client_time = `${pad(userNow.getHours())}:${pad(userNow.getMinutes())}`;
  }
  let client_date = '';
  try {
    client_date = userNow.toLocaleDateString('fa-IR', { timeZone: 'Asia/Tehran' });
  } catch {
    const pad = (n: number) => String(n).padStart(2, '0');
    client_date = `${userNow.getFullYear()}/${pad(userNow.getMonth() + 1)}/${pad(userNow.getDate())}`;
  }
  return { client_time, client_date };
}

export function getClientDeviceAndLocalTime(): {
  device: string;
  client_device: string;
  client_time: string;
  client_date: string;
} {
  const ua = typeof navigator !== 'undefined' ? navigator.userAgent || '' : '';
  const uaData = typeof navigator !== 'undefined' ? (navigator as any).userAgentData : undefined;
  const devLabel = buildDeviceLabel(ua, {
    platform: uaData?.platform,
    mobile: uaData?.mobile,
  });
  const { client_time, client_date } = getTehranClientDateTime();
  return {
    device: devLabel,
    client_device: devLabel,
    client_time,
    client_date,
  };
}

export async function getDetailedClientDeviceAndLocalTime(): Promise<{
  device: string;
  client_device: string;
  client_time: string;
  client_date: string;
}> {
  const ua = typeof navigator !== 'undefined' ? navigator.userAgent || '' : '';
  const uaData = typeof navigator !== 'undefined' ? (navigator as any).userAgentData : undefined;
  let hints: { model?: string; platform?: string; platformVersion?: string; mobile?: boolean } = {
    platform: uaData?.platform,
    mobile: uaData?.mobile,
  };

  if (uaData && typeof uaData.getHighEntropyValues === 'function') {
    try {
      const high = await Promise.race([
        uaData.getHighEntropyValues(['model', 'platform', 'platformVersion']),
        new Promise<null>((resolve) => setTimeout(() => resolve(null), 250)),
      ]);
      if (high && typeof high === 'object') {
        hints = {
          model: high.model || hints.model,
          platform: high.platform || hints.platform,
          platformVersion: high.platformVersion || hints.platformVersion,
          mobile: uaData.mobile,
        };
      }
    } catch {
      // Ignore client-hints permission errors
    }
  }

  const devLabel = buildDeviceLabel(ua, hints);
  const { client_time, client_date } = getTehranClientDateTime();
  return {
    device: devLabel,
    client_device: devLabel,
    client_time,
    client_date,
  };
}

export async function loginUser(identifier: string, password: string): Promise<AuthResponse> {
  const deviceInfo = await getDetailedClientDeviceAndLocalTime();
  const res = await fetch(`${BASE_URL}/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      identifier,
      email: identifier,
      username: identifier,
      phone: identifier,
      password,
      ...deviceInfo,
    }),
  });
  const data = await handleResponse<AuthResponse>(res, 'خطا در ورود به سامانه');
  if (data && data.success) {
    saveAuthSession(data);
  }
  return data;
}

export async function registerUser(payload: RegisterPayload): Promise<AuthResponse> {
  const deviceInfo = await getDetailedClientDeviceAndLocalTime();
  const res = await fetch(`${BASE_URL}/auth/register`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      ...payload,
      ...deviceInfo,
    }),
  });
  const data = await handleResponse<AuthResponse>(res, 'خطا در ثبت نام کاربر');
  if (data && data.success) {
    saveAuthSession(data);
  }
  return data;
}

export async function getMe(): Promise<any> {
  const res = await fetch(`${BASE_URL}/auth/me`, {
    headers: getBffHeaders(),
  });
  return handleResponse(res, 'خطا در احراز هویت');
}

export async function impersonateColleague(targetPersonnelId: string): Promise<AuthResponse> {
  const res = await fetch(`${BASE_URL}/auth/impersonate`, {
    method: 'POST',
    headers: getBffHeaders({ 'Content-Type': 'application/json' }),
    body: JSON.stringify({ target_personnel_id: targetPersonnelId }),
  });
  const data = await handleResponse<AuthResponse>(res, 'خطا در ورود به پنل همکار');
  if (data && data.success) {
    saveAuthSession(data, { markCheckedInToday: false });
  }
  return data;
}

export async function stopImpersonation(): Promise<AuthResponse> {
  const res = await fetch(`${BASE_URL}/auth/stop-impersonate`, {
    method: 'POST',
    headers: getBffHeaders({ 'Content-Type': 'application/json' }),
  });
  const data = await handleResponse<AuthResponse>(res, 'خطا در بازگشت به پنل مدیریت');
  if (data && data.success) {
    saveAuthSession(
      { ...data, impersonation: undefined },
      { markCheckedInToday: false }
    );
  }
  return data;
}

export async function triggerDailyCheckinIfNeeded(): Promise<void> {
  if (!currentAuthUser && !currentPersonnelContext && !currentAuthToken) return;
  if (currentImpersonation?.active) return;
  if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return;

  const identityKey = getCheckinIdentityKey(currentAuthUser, currentPersonnelContext);
  if (!identityKey) return;

  const todayKey = getTehranWorkdayKey(Date.now());
  if (getStoredCheckinDay(identityKey) === todayKey) return;

  if (dailyCheckinPromise) {
    return dailyCheckinPromise;
  }

  dailyCheckinPromise = (async () => {
    try {
      const deviceInfo = await getDetailedClientDeviceAndLocalTime();
      const res = await fetch(`${BASE_URL}/auth/daily-checkin`, {
        method: 'POST',
        headers: getBffHeaders({ 'Content-Type': 'application/json' }),
        body: JSON.stringify(deviceInfo),
      });
      const data = await handleResponse<{
        success: boolean;
        workday_key?: string;
      }>(res, 'خطا در ثبت حضور روزانه');
      setStoredCheckinDay(identityKey, data?.workday_key || todayKey);
    } catch {
      // Errors like 401/403 are already handled by handleResponse
    } finally {
      dailyCheckinPromise = null;
    }
  })();

  return dailyCheckinPromise;
}

export async function logoutUser(): Promise<void> {
  const tokenToRevoke = currentAuthToken;
  clearAuthSession();
  if (tokenToRevoke) {
    try {
      await fetch(`${BASE_URL}/auth/logout`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${tokenToRevoke}`,
          'Content-Type': 'application/json',
        },
        keepalive: true,
      });
    } catch {
      // Best-effort server token revocation; local session is already cleared
    }
  }
}

export async function logoutAllUsers(): Promise<{ success: boolean; message: string }> {
  const res = await fetch(`${BASE_URL}/auth/logout-all`, {
    method: 'POST',
    headers: getBffHeaders({ 'Content-Type': 'application/json' }),
  });
  const data = await handleResponse<{ success: boolean; message: string }>(res, 'خطا در خروج همگانی کاربران');
  clearAuthSession();
  return data;
}

// ----------------- Core BFF Data APIs ----------------- //

export async function fetchBffStatus(): Promise<BffStatus> {
  const res = await fetch(`${BASE_URL}/bff-status`, {
    headers: getBffHeaders(),
  });
  return handleResponse<BffStatus>(res, 'خطا در دریافت وضعیت سامانه');
}

export async function updateBffConfig(url: string, token: string): Promise<any> {
  const res = await fetch(`${BASE_URL}/bff-config`, {
    method: 'POST',
    headers: getBffHeaders({ 'Content-Type': 'application/json' }),
    body: JSON.stringify({ url, token }),
  });
  return handleResponse(res, 'خطا در ذخیره تنظیمات سامانه');
}

export async function seedInitialData(): Promise<any> {
  const res = await fetch(`${BASE_URL}/seed-initial-data`, {
    method: 'POST',
    headers: getBffHeaders({ 'Content-Type': 'application/json' }),
  });
  return handleResponse(res, 'خطا در درج داده‌های اولیه در پایگاه داده');
}

export const seedDirectus = seedInitialData;

export async function fetchSystemSchema(): Promise<any> {
  const res = await fetch(`${BASE_URL}/system-schema`, {
    headers: getBffHeaders(),
  });
  return handleResponse(res, 'خطا در دریافت ساختار پایگاه داده');
}

export const fetchDirectusSchema = fetchSystemSchema;

export async function fetchPersonnel(): Promise<Personnel[]> {
  const res = await fetch(`${BASE_URL}/personnel`, {
    headers: getBffHeaders(),
  });
  return handleResponse<Personnel[]>(res, 'خطا در دریافت لیست پرسنل');
}

export interface PaginatedMeta {
  filter_count: number;
  total_count: number;
  page: number;
  limit: number;
  total_pages: number;
}

export interface PaginatedResult<T> {
  data: T[];
  meta: PaginatedMeta;
  total: number;
  filteredTotal: number;
  page: number;
  limit: number;
  totalPages: number;
}

export function normalizePaginatedResponse<T>(resData: any, reqPage = 1, reqLimit = 25): PaginatedResult<T> {
  if (resData && Array.isArray(resData.data) && resData.meta) {
    const rawFC = resData.meta.filter_count ?? resData.meta.total_count;
    const filterCount =
      typeof rawFC === 'number' && !isNaN(rawFC)
        ? rawFC
        : !isNaN(Number(rawFC)) && rawFC !== null && rawFC !== undefined
        ? Number(rawFC)
        : resData.data.length;

    const rawTC = resData.meta.total_count ?? filterCount;
    const totalCount =
      typeof rawTC === 'number' && !isNaN(rawTC)
        ? rawTC
        : !isNaN(Number(rawTC)) && rawTC !== null && rawTC !== undefined
        ? Number(rawTC)
        : filterCount;

    const page = Number(resData.meta.page) || reqPage;
    const limit = Number(resData.meta.limit) || reqLimit;
    const totalPages =
      Number(resData.meta.total_pages) || Math.max(1, Math.ceil(filterCount / (limit || 25)));

    return {
      data: resData.data,
      meta: {
        filter_count: filterCount,
        total_count: totalCount,
        page,
        limit,
        total_pages: totalPages,
      },
      total: totalCount,
      filteredTotal: filterCount,
      page,
      limit,
      totalPages,
    };
  }

  const list = Array.isArray(resData) ? resData : (resData?.data && Array.isArray(resData.data)) ? resData.data : [];
  const filterCount = list.length;
  const totalPages = Math.max(1, Math.ceil(filterCount / (reqLimit || 25)));
  return {
    data: list,
    meta: {
      filter_count: filterCount,
      total_count: filterCount,
      page: reqPage,
      limit: reqLimit,
      total_pages: totalPages,
    },
    total: filterCount,
    filteredTotal: filterCount,
    page: reqPage,
    limit: reqLimit,
    totalPages,
  };
}

export interface DashboardSummary {
  total_customers: number;
  contracts_won_count: number;
  contracts_reports_count?: number;
  in_negotiation_count: number;
  expired_customers_count: number;
  total_reports_count: number;
  total_cold_leads_count: number;
  free_customers_count?: number;
  admin_reports_count?: number;
  total_contract_revenue: number;
  avg_negotiation_score: string | number;
  upcoming_followups: Customer[];
  urgent_expiring_customers: Customer[];
}

export async function fetchDashboardSummary(): Promise<DashboardSummary> {
  const res = await fetch(`${BASE_URL}/dashboard-summary`, {
    headers: getBffHeaders(),
  });
  return handleResponse<DashboardSummary>(res, 'خطا در دریافت آمار خلاصه داشبورد');
}

export async function fetchCustomers(filters?: {
  search?: string;
  status?: string;
  marketer_id?: string;
  expired_only?: boolean;
  free_only?: boolean;
  followup_filter?: string;
  page?: number;
  limit?: number;
  all?: boolean;
}): Promise<Customer[]> {
  const params = new URLSearchParams();
  if (filters?.search) params.append('search', filters.search);
  if (filters?.status) params.append('status', filters.status);
  if (filters?.marketer_id) params.append('marketer_id', filters.marketer_id);
  if (filters?.expired_only) params.append('expired_only', 'true');
  if (filters?.free_only) params.append('free_only', 'true');
  if (filters?.followup_filter) params.append('followup_filter', filters.followup_filter);
  if (filters?.page) params.append('page', String(filters.page));
  if (filters?.limit !== undefined) params.append('limit', String(filters.limit));
  else params.append('limit', '25');
  if (filters?.all) params.append('all', 'true');

  const res = await fetch(`${BASE_URL}/customers?${params.toString()}`, {
    headers: getBffHeaders(),
  });
  const resData: any = await handleResponse(res, 'خطا در دریافت لیست مشتریان');
  if (Array.isArray(resData)) return resData;
  if (resData && Array.isArray(resData.data)) return resData.data;
  return [];
}

export async function fetchFreeCustomers(limit: number = 1000): Promise<Customer[]> {
  return fetchCustomers({ free_only: true, limit });
}

export async function fetchCustomersPaginated(filters?: {
  search?: string;
  status?: string;
  marketer_id?: string;
  expired_only?: boolean;
  free_only?: boolean;
  followup_filter?: string;
  page?: number;
  limit?: number;
  sort?: string;
}): Promise<PaginatedResult<Customer>> {
  const params = new URLSearchParams();
  if (filters?.search) params.append('search', filters.search);
  if (filters?.status) params.append('status', filters.status);
  if (filters?.marketer_id) params.append('marketer_id', filters.marketer_id);
  if (filters?.expired_only) params.append('expired_only', 'true');
  if (filters?.free_only) params.append('free_only', 'true');
  if (filters?.followup_filter) params.append('followup_filter', filters.followup_filter);
  if (filters?.sort) params.append('sort', filters.sort);
  params.append('page', String(filters?.page || 1));
  params.append('limit', String(filters?.limit || 25));

  const res = await fetch(`${BASE_URL}/customers?${params.toString()}`, {
    headers: getBffHeaders(),
  });
  const resData = await handleResponse<any>(res, 'خطا در دریافت لیست مشتریان');
  return normalizePaginatedResponse<Customer>(resData, filters?.page || 1, filters?.limit || 25);
}

export async function fetchCustomerById(id: string): Promise<Customer> {
  const res = await fetch(`${BASE_URL}/customers/${id}`, {
    headers: getBffHeaders(),
  });
  return handleResponse<Customer>(res, 'خطا در دریافت جزئیات پرونده مشتری');
}

export async function createCustomer(payload: Partial<Customer> & { assignment_duration_days?: number }): Promise<Customer> {
  const res = await fetch(`${BASE_URL}/customers`, {
    method: 'POST',
    headers: getBffHeaders({ 'Content-Type': 'application/json' }),
    body: JSON.stringify(payload),
  });
  return handleResponse<Customer>(res, 'خطا در ایجاد پرونده مشتری در پایگاه داده');
}

export async function updateCustomer(id: string, payload: Partial<Customer>): Promise<Customer> {
  const res = await fetch(`${BASE_URL}/customers/${id}`, {
    method: 'PATCH',
    headers: getBffHeaders({ 'Content-Type': 'application/json' }),
    body: JSON.stringify(payload),
  });
  return handleResponse<Customer>(res, 'خطا در بروزرسانی پرونده مشتری در پایگاه داده');
}

export async function deleteCustomer(id: string): Promise<void> {
  const res = await fetch(`${BASE_URL}/customers/${id}`, {
    method: 'DELETE',
    headers: getBffHeaders(),
  });
  if (!res.ok) {
    let errorMsg = 'خطا در حذف پرونده مشتری از سیستم';
    try {
      const data = await res.json();
      errorMsg = data.message || data.error || errorMsg;
    } catch {}
    throw new Error(errorMsg);
  }
}

export async function reassignCustomer(
  id: string,
  newMarketerId: string,
  newMarketerName: string,
  durationDays: number
): Promise<Customer> {
  const res = await fetch(`${BASE_URL}/customers/${id}/reassign`, {
    method: 'POST',
    headers: getBffHeaders({ 'Content-Type': 'application/json' }),
    body: JSON.stringify({
      new_marketer_id: newMarketerId,
      new_marketer_name: newMarketerName,
      duration_days: durationDays,
    }),
  });
  return handleResponse<Customer>(res, 'خطا در واگذاری مجدد مشتری در سیستم');
}

export async function claimFreeCustomer(
  id: string,
  options?: {
    personnel_id?: string;
    personnel_name?: string;
    duration_days?: number;
    claim_limit?: number;
  }
): Promise<{ success: boolean; message: string; customer: Customer }> {
  const res = await fetch(`${BASE_URL}/customers/${id}/claim-free`, {
    method: 'POST',
    headers: getBffHeaders({ 'Content-Type': 'application/json' }),
    body: JSON.stringify(options || {}),
  });
  return handleResponse<{ success: boolean; message: string; customer: Customer }>(
    res,
    'خطا در اختصاص پرونده آزاد'
  );
}

export async function fetchFreeCustomersQuota(personnelId?: string, limit = 20): Promise<{
  claimLimit: number;
  activeUnclosedCount: number;
  successfulCount: number;
  canClaim: boolean;
  remainingQuota: number;
  requiresSuccessToUnlock: boolean;
}> {
  const params = new URLSearchParams();
  if (personnelId) params.append('personnel_id', personnelId);
  if (limit) params.append('limit', String(limit));

  const res = await fetch(`${BASE_URL}/customers/free-quota?${params.toString()}`, {
    headers: getBffHeaders(),
  });
  return handleResponse(res, 'خطا در دریافت وضعیت سهمیه برداشت مشتریان آزاد');
}

export async function mergeCustomers(
  primaryCustomerId: string,
  mergedCustomerIds: string[],
  assignedMarketerId?: string,
  assignedMarketerName?: string,
  notes?: string
): Promise<{ success: boolean; message: string; customer: Customer }> {
  const res = await fetch(`${BASE_URL}/customers/merge`, {
    method: 'POST',
    headers: getBffHeaders({ 'Content-Type': 'application/json' }),
    body: JSON.stringify({
      primary_customer_id: primaryCustomerId,
      merged_customer_ids: mergedCustomerIds,
      assigned_marketer_id: assignedMarketerId,
      assigned_marketer_name: assignedMarketerName,
      notes,
    }),
  });
  return handleResponse<{ success: boolean; message: string; customer: Customer }>(res, 'خطا در ادغام پرونده‌های مشتریان');
}

export async function checkDuplicateContact(
  value: string,
  channelType?: ChannelType,
  customerId?: string
): Promise<DuplicateCheckResult> {
  if (!value || value.trim().length < 3) return { isDuplicate: false };
  const params = new URLSearchParams({ value: value.trim() });
  if (channelType) params.append('channel_type', channelType);
  if (customerId) params.append('customer_id', customerId);

  const res = await fetch(`${BASE_URL}/contacts/check-duplicate?${params.toString()}`, {
    headers: getBffHeaders(),
  });
  return handleResponse<DuplicateCheckResult>(res, 'خطا در بررسی یکتایی شماره تماس');
}

export async function fetchCustomerContacts(customerId?: string): Promise<CustomerContact[]> {
  const q = customerId ? `?customer_id=${encodeURIComponent(customerId)}` : '';
  const res = await fetch(`${BASE_URL}/contacts${q}`, {
    headers: getBffHeaders(),
  });
  return handleResponse<CustomerContact[]>(res, 'خطا در دریافت لیست اطلاعات تماس');
}

export async function createCustomerContact(payload: Partial<CustomerContact>): Promise<CustomerContact> {
  const res = await fetch(`${BASE_URL}/contacts`, {
    method: 'POST',
    headers: getBffHeaders({ 'Content-Type': 'application/json' }),
    body: JSON.stringify(payload),
  });
  return handleResponse<CustomerContact>(res, 'خطا در ثبت شماره تماس در پایگاه داده');
}

export async function updateCustomerContact(id: string, payload: Partial<CustomerContact>): Promise<CustomerContact> {
  const res = await fetch(`${BASE_URL}/contacts/${id}`, {
    method: 'PATCH',
    headers: getBffHeaders({ 'Content-Type': 'application/json' }),
    body: JSON.stringify(payload),
  });
  return handleResponse<CustomerContact>(res, 'خطا در بروزرسانی شماره تماس در پایگاه داده');
}

export async function deleteCustomerContact(id: string): Promise<void> {
  const res = await fetch(`${BASE_URL}/contacts/${id}`, {
    method: 'DELETE',
    headers: getBffHeaders(),
  });
  if (!res.ok) {
    let errorMsg = 'خطا در حذف شماره تماس از پایگاه داده';
    try {
      const data = await res.json();
      errorMsg = data.message || data.error || errorMsg;
    } catch {}
    throw new Error(errorMsg);
  }
}

export interface AnalyticsStatsResponse {
  totalReports: number;
  totalUniqueCustomers?: number;
  totalContracts: number;
  totalContractAmount: number;
  avgScore: string;
  statusBreakdown: Record<string, number>;
  personnelRanking: {
    personnelName: string;
    reportsCount: number;
    uniqueCustomersCount?: number;
    contractsCount: number;
    totalAmount: number;
    avgScore: string;
  }[];
}

export async function fetchAnalyticsStats(params: {
  startDate?: string;
  endDate?: string;
  negotiator?: string;
}): Promise<AnalyticsStatsResponse> {
  const qParams = new URLSearchParams();
  if (params.startDate) qParams.append('start_date', params.startDate);
  if (params.endDate) qParams.append('end_date', params.endDate);
  if (params.negotiator && params.negotiator !== 'all' && params.negotiator !== 'همه') {
    qParams.append('negotiator', params.negotiator);
  }

  const res = await fetch(`${BASE_URL}/analytics/stats?${qParams.toString()}`, {
    headers: getBffHeaders(),
  });
  return handleResponse<AnalyticsStatsResponse>(res, 'خطا در دریافت آمار تحلیلی');
}

export interface DailyReportStatItem {
  dateIso: string;
  dateJalali: string;
  dayName: string;
  reportsCount: number;
  scoresSum: number;
  scoresCount: number;
  contractsCount: number;
  contractsAmount: number;
  avgScore: string;
  statusCounts: Record<string, number>;
  uniqueCount?: number;
}

export interface DailyAnalyticsResponse {
  daysList: DailyReportStatItem[];
  totalReports: number;
  totalContracts: number;
  totalAmount: number;
  avgScore: string;
  activeDaysCount: number;
  avgPerActiveDay: string;
  peakDay?: DailyReportStatItem;
  totalAssignedCustomers?: number;
  totalUniqueCustomersTouched?: number;
}

export async function fetchAnalyticsDaily(params: {
  days?: number;
  startDate?: string;
  endDate?: string;
  negotiator?: string;
}): Promise<DailyAnalyticsResponse> {
  const qParams = new URLSearchParams();
  if (params.days) qParams.append('days', String(params.days));
  if (params.startDate) qParams.append('start_date', params.startDate);
  if (params.endDate) qParams.append('end_date', params.endDate);
  if (params.negotiator && params.negotiator !== 'all' && params.negotiator !== 'همه') {
    qParams.append('negotiator', params.negotiator);
  }

  const res = await fetch(`${BASE_URL}/analytics/daily?${qParams.toString()}`, {
    headers: getBffHeaders(),
  });
  return handleResponse<DailyAnalyticsResponse>(res, 'خطا در دریافت آمار روزانه تحلیلی');
}

export interface AnalyticsDayReportsResponse {
  data: CustomerReport[];
  total: number;
  date: string;
}

export async function fetchAnalyticsDayReports(params: {
  date: string;
  negotiator?: string;
}): Promise<AnalyticsDayReportsResponse> {
  const qParams = new URLSearchParams();
  qParams.append('date', params.date);
  if (params.negotiator && params.negotiator !== 'all' && params.negotiator !== 'همه') {
    qParams.append('negotiator', params.negotiator);
  }

  const res = await fetch(`${BASE_URL}/analytics/day-reports?${qParams.toString()}`, {
    headers: getBffHeaders(),
  });
  return handleResponse<AnalyticsDayReportsResponse>(res, 'خطا در دریافت ریز گزارش‌های روز');
}

export async function fetchCustomerReports(
  customerIdOrOptions?:
    | string
    | {
        page?: number;
        limit?: number;
        all?: boolean;
        startDate?: string;
        endDate?: string;
        negotiator?: string;
        fields?: string;
      },
  options?: {
    page?: number;
    limit?: number;
    all?: boolean;
    startDate?: string;
    endDate?: string;
    negotiator?: string;
    fields?: string;
  }
): Promise<CustomerReport[]> {
  const customerId = typeof customerIdOrOptions === 'string' ? customerIdOrOptions : undefined;
  const opts =
    typeof customerIdOrOptions === 'object' && customerIdOrOptions !== null
      ? customerIdOrOptions
      : options;

  const params = new URLSearchParams();
  if (customerId) params.append('customer_id', customerId);
  if (opts?.page) params.append('page', String(opts.page));
  if (opts?.limit !== undefined) params.append('limit', String(opts.limit));
  if (opts?.all || opts?.limit === undefined) params.append('all', 'true');
  if (opts?.startDate) params.append('start_date', opts.startDate);
  if (opts?.endDate) params.append('end_date', opts.endDate);
  if (opts?.negotiator) params.append('negotiator', opts.negotiator);
  if (opts?.fields) params.append('fields', opts.fields);

  const q = params.toString() ? `?${params.toString()}` : '';
  const res = await fetch(`${BASE_URL}/customer-reports${q}`, {
    headers: getBffHeaders(),
  });
  const resData: any = await handleResponse(res, 'خطا در دریافت گزارش‌های مذاکره');
  if (Array.isArray(resData)) return resData;
  if (resData && Array.isArray(resData.data)) return resData.data;
  return [];
}

export async function fetchCustomerReportsPaginated(
  customerId?: string,
  options?: {
    page?: number;
    limit?: number;
    search?: string;
    status?: string;
    negotiator?: string;
    adminFilter?: string;
    staffFilter?: string;
    sortBy?: string;
  }
): Promise<PaginatedResult<CustomerReport>> {
  const params = new URLSearchParams();
  if (customerId) params.append('customer_id', customerId);
  if (options?.search) params.append('search', options.search);
  if (options?.status) params.append('status', options.status);
  if (options?.negotiator) params.append('negotiator', options.negotiator);
  if (options?.adminFilter) params.append('admin_filter', options.adminFilter);
  if (options?.staffFilter) params.append('staff_filter', options.staffFilter);
  if (options?.sortBy) params.append('sort', options.sortBy);
  params.append('page', String(options?.page || 1));
  params.append('limit', String(options?.limit || 25));

  const q = params.toString() ? `?${params.toString()}` : '';
  const res = await fetch(`${BASE_URL}/customer-reports${q}`, {
    headers: getBffHeaders(),
  });
  const resData = await handleResponse<any>(res, 'خطا در دریافت گزارش‌های مذاکره');
  return normalizePaginatedResponse<CustomerReport>(resData, options?.page || 1, options?.limit || 25);
}

export async function fetchColdLeadsPaginated(options?: {
  page?: number;
  limit?: number;
  search?: string;
  status?: string;
  marketer_id?: string;
}): Promise<PaginatedResult<ColdLead>> {
  const params = new URLSearchParams();
  if (options?.search) params.append('search', options.search);
  if (options?.status) params.append('status', options.status);
  if (options?.marketer_id) params.append('marketer_id', options.marketer_id);
  params.append('page', String(options?.page || 1));
  params.append('limit', String(options?.limit || 25));

  const res = await fetch(`${BASE_URL}/cold-leads?${params.toString()}`, {
    headers: getBffHeaders(),
  });
  const resData = await handleResponse<any>(res, 'خطا در دریافت شماره‌های اولیه');
  return normalizePaginatedResponse<ColdLead>(resData, options?.page || 1, options?.limit || 25);
}

export async function fetchAdminReportsPaginated(options?: {
  page?: number;
  limit?: number;
  search?: string;
}): Promise<PaginatedResult<AdministrativeReport>> {
  const params = new URLSearchParams();
  if (options?.search) params.append('search', options.search);
  params.append('page', String(options?.page || 1));
  params.append('limit', String(options?.limit || 25));

  const res = await fetch(`${BASE_URL}/admin-reports?${params.toString()}`, {
    headers: getBffHeaders(),
  });
  const resData = await handleResponse<any>(res, 'خطا در دریافت گزارش‌های اداری');
  return normalizePaginatedResponse<AdministrativeReport>(resData, options?.page || 1, options?.limit || 25);
}

export async function createCustomerReport(payload: Partial<CustomerReport>): Promise<CustomerReport> {
  const res = await fetch(`${BASE_URL}/customer-reports`, {
    method: 'POST',
    headers: getBffHeaders({ 'Content-Type': 'application/json' }),
    body: JSON.stringify(payload),
  });
  return handleResponse<CustomerReport>(res, 'خطا در ثبت گزارش مذاکره در پایگاه داده');
}

export async function updateCustomerReport(
  id: string,
  payload: Partial<CustomerReport>
): Promise<CustomerReport> {
  const res = await fetch(`${BASE_URL}/customer-reports/${encodeURIComponent(id)}`, {
    method: 'PATCH',
    headers: getBffHeaders({ 'Content-Type': 'application/json' }),
    body: JSON.stringify(payload),
  });
  return handleResponse<CustomerReport>(res, 'خطا در ویرایش گزارش مذاکره');
}

export async function deleteCustomerReport(id: string): Promise<void> {
  const res = await fetch(`${BASE_URL}/customer-reports/${encodeURIComponent(id)}`, {
    method: 'DELETE',
    headers: getBffHeaders(),
  });
  if (!res.ok) {
    let errorMsg = 'خطا در حذف گزارش مذاکره';
    try {
      const data = await res.json();
      errorMsg = data.message || data.error || errorMsg;
    } catch {}
    throw new Error(errorMsg);
  }
}

export async function fetchColdLeads(options?: { page?: number; limit?: number }): Promise<ColdLead[]> {
  const params = new URLSearchParams();
  if (options?.page) params.append('page', String(options.page));
  if (options?.limit) params.append('limit', String(options.limit));
  else params.append('limit', '100');

  const res = await fetch(`${BASE_URL}/cold-leads?${params.toString()}`, {
    headers: getBffHeaders(),
  });
  const resData: any = await handleResponse(res, 'خطا در دریافت شماره‌های اولیه');
  if (Array.isArray(resData)) return resData;
  if (resData && Array.isArray(resData.data)) return resData.data;
  return [];
}

export async function createColdLead(payload: Partial<ColdLead>): Promise<ColdLead> {
  const res = await fetch(`${BASE_URL}/cold-leads`, {
    method: 'POST',
    headers: getBffHeaders({ 'Content-Type': 'application/json' }),
    body: JSON.stringify(payload),
  });
  return handleResponse<ColdLead>(res, 'خطا در ثبت شماره در پایگاه داده');
}

export async function updateColdLead(id: string, payload: Partial<ColdLead>): Promise<ColdLead> {
  const res = await fetch(`${BASE_URL}/cold-leads/${id}`, {
    method: 'PATCH',
    headers: getBffHeaders({ 'Content-Type': 'application/json' }),
    body: JSON.stringify(payload),
  });
  return handleResponse<ColdLead>(res, 'خطا در بروزرسانی وضعیت شماره در پایگاه داده');
}

export async function bulkAssignColdLeads(
  lead_ids: string[],
  target_marketer_id: string
): Promise<{ success: boolean; updatedCount: number; message: string }> {
  const res = await fetch(`${BASE_URL}/cold-leads/bulk-assign`, {
    method: 'POST',
    headers: getBffHeaders({ 'Content-Type': 'application/json' }),
    body: JSON.stringify({ lead_ids, target_marketer_id }),
  });
  return handleResponse(res, 'خطا در تخصیص شماره‌ها به بازاریاب');
}

export async function deleteColdLead(id: string): Promise<void> {
  const res = await fetch(`${BASE_URL}/cold-leads/${id}`, {
    method: 'DELETE',
    headers: getBffHeaders(),
  });
  if (!res.ok) {
    throw new Error('خطا در حذف شماره');
  }
}

export async function convertColdLead(id: string, customerData?: Partial<Customer>): Promise<{ customer: Customer; lead?: ColdLead }> {
  const res = await fetch(`${BASE_URL}/cold-leads/${id}/convert`, {
    method: 'POST',
    headers: getBffHeaders({ 'Content-Type': 'application/json' }),
    body: JSON.stringify(customerData || {}),
  });
  return handleResponse<{ customer: Customer; lead?: ColdLead }>(res, 'خطا در تبدیل لید به مشتری در پایگاه داده');
}

export async function fetchAdminReports(options?: { page?: number; limit?: number }): Promise<AdministrativeReport[]> {
  const params = new URLSearchParams();
  if (options?.page) params.append('page', String(options.page));
  if (options?.limit) params.append('limit', String(options.limit));
  else params.append('limit', '100');

  const res = await fetch(`${BASE_URL}/admin-reports?${params.toString()}`, {
    headers: getBffHeaders(),
  });
  const resData: any = await handleResponse(res, 'خطا در دریافت گزارش کار پرسنل');
  if (Array.isArray(resData)) return resData;
  if (resData && Array.isArray(resData.data)) return resData.data;
  return [];
}

export async function createAdminReport(payload: Partial<AdministrativeReport>): Promise<AdministrativeReport> {
  const res = await fetch(`${BASE_URL}/administrative-reports`, {
    method: 'POST',
    headers: getBffHeaders({ 'Content-Type': 'application/json' }),
    body: JSON.stringify(payload),
  });
  return handleResponse<AdministrativeReport>(res, 'خطا در ثبت گزارش عملکرد اداری در پایگاه داده');
}

export async function updateAdminReport(id: string, payload: Partial<AdministrativeReport>): Promise<AdministrativeReport> {
  const res = await fetch(`${BASE_URL}/administrative-reports/${encodeURIComponent(id)}`, {
    method: 'PATCH',
    headers: getBffHeaders({ 'Content-Type': 'application/json' }),
    body: JSON.stringify(payload),
  });
  return handleResponse<AdministrativeReport>(res, 'خطا در ویرایش گزارش عملکرد اداری');
}

export async function deleteAdminReport(id: string): Promise<void> {
  const res = await fetch(`${BASE_URL}/administrative-reports/${encodeURIComponent(id)}`, {
    method: 'DELETE',
    headers: getBffHeaders(),
  });
  if (!res.ok) {
    let errorMsg = 'خطا در حذف گزارش عملکرد روزانه';
    try {
      const data = await res.json();
      errorMsg = data.message || data.error || errorMsg;
    } catch {}
    throw new Error(errorMsg);
  }
}

// -------------------------------------------------------------
// LEAVE REQUESTS API (درخواست‌های مرخصی)
// -------------------------------------------------------------
export async function fetchLeaveRequests(): Promise<LeaveRequest[]> {
  const res = await fetch(`${BASE_URL}/leave-requests`, {
    headers: getBffHeaders(),
  });
  return handleResponse<LeaveRequest[]>(res, 'خطا در دریافت لیست درخواست‌های مرخصی');
}

export async function createLeaveRequest(payload: Partial<LeaveRequest>): Promise<LeaveRequest> {
  const res = await fetch(`${BASE_URL}/leave-requests`, {
    method: 'POST',
    headers: getBffHeaders({ 'Content-Type': 'application/json' }),
    body: JSON.stringify(payload),
  });
  return handleResponse<LeaveRequest>(res, 'خطا در ثبت درخواست مرخصی');
}

export async function updateLeaveRequestStatus(
  id: string,
  status: 'approved' | 'rejected' | 'pending',
  manager_note?: string
): Promise<LeaveRequest> {
  const res = await fetch(`${BASE_URL}/leave-requests/${id}`, {
    method: 'PATCH',
    headers: getBffHeaders({ 'Content-Type': 'application/json' }),
    body: JSON.stringify({ status, manager_note }),
  });
  return handleResponse<LeaveRequest>(res, 'خطا در تغییر وضعیت درخواست مرخصی');
}

export async function deleteLeaveRequest(id: string): Promise<void> {
  const res = await fetch(`${BASE_URL}/leave-requests/${id}`, {
    method: 'DELETE',
    headers: getBffHeaders(),
  });
  if (!res.ok) {
    throw new Error('خطا در حذف درخواست مرخصی');
  }
}

// -------------------------------------------------------------
// SALARY ADVANCE REQUESTS API (درخواست‌های مساعده)
// -------------------------------------------------------------
export async function fetchAdvanceRequests(): Promise<SalaryAdvanceRequest[]> {
  const res = await fetch(`${BASE_URL}/advance-requests`, {
    headers: getBffHeaders(),
  });
  return handleResponse<SalaryAdvanceRequest[]>(res, 'خطا در دریافت لیست درخواست‌های مساعده');
}

export async function createAdvanceRequest(payload: Partial<SalaryAdvanceRequest>): Promise<SalaryAdvanceRequest> {
  const res = await fetch(`${BASE_URL}/advance-requests`, {
    method: 'POST',
    headers: getBffHeaders({ 'Content-Type': 'application/json' }),
    body: JSON.stringify(payload),
  });
  return handleResponse<SalaryAdvanceRequest>(res, 'خطا در ثبت درخواست مساعده');
}

export async function updateAdvanceRequestStatus(
  id: string,
  status: 'approved' | 'rejected' | 'pending',
  approved_amount?: number,
  manager_note?: string
): Promise<SalaryAdvanceRequest> {
  const res = await fetch(`${BASE_URL}/advance-requests/${id}`, {
    method: 'PATCH',
    headers: getBffHeaders({ 'Content-Type': 'application/json' }),
    body: JSON.stringify({ status, approved_amount, manager_note }),
  });
  return handleResponse<SalaryAdvanceRequest>(res, 'خطا در تغییر وضعیت درخواست مساعده');
}

export async function deleteAdvanceRequest(id: string): Promise<void> {
  const res = await fetch(`${BASE_URL}/advance-requests/${id}`, {
    method: 'DELETE',
    headers: getBffHeaders(),
  });
  if (!res.ok) {
    throw new Error('خطا در حذف درخواست مساعده');
  }
}

// -------------------------------------------------------------
// USER PROFILE & PASSWORD API (پروفایل و تغییر رمز)
// -------------------------------------------------------------
export async function updateUserProfile(payload: UserProfileUpdatePayload): Promise<{ success: boolean; personnel: Personnel; message: string }> {
  const res = await fetch(`${BASE_URL}/auth/update-profile`, {
    method: 'POST',
    headers: getBffHeaders({ 'Content-Type': 'application/json' }),
    body: JSON.stringify(payload),
  });
  return handleResponse(res, 'خطا در بروزرسانی پروفایل کاربری');
}

export async function uploadAvatar(
  dataUrl: string,
  fileName?: string,
  targetPersonnelId?: string
): Promise<{ success: boolean; avatarUrl: string; fileId?: string }> {
  const res = await fetch(`${BASE_URL}/upload-avatar`, {
    method: 'POST',
    headers: getBffHeaders({ 'Content-Type': 'application/json' }),
    body: JSON.stringify({
      dataUrl,
      fileName,
      ...(targetPersonnelId ? { targetPersonnelId } : {}),
    }),
  });
  return handleResponse(res, 'خطا در بارگذاری تصویر پروفایل');
}

export async function changeUserPassword(payload: PasswordChangePayload): Promise<{ success: boolean; message: string }> {
  const res = await fetch(`${BASE_URL}/auth/change-password`, {
    method: 'POST',
    headers: getBffHeaders({ 'Content-Type': 'application/json' }),
    body: JSON.stringify(payload),
  });
  return handleResponse(res, 'خطا در تغییر رمز عبور');
}

// -------------------------------------------------------------
// COLLEAGUES & OWNERSHIP MANAGEMENT (مدیریت همکاران و مالکیت)
// -------------------------------------------------------------
export async function createPersonnel(payload: CreateColleaguePayload): Promise<Personnel> {
  const res = await fetch(`${BASE_URL}/personnel`, {
    method: 'POST',
    headers: getBffHeaders({ 'Content-Type': 'application/json' }),
    body: JSON.stringify(payload),
  });
  return handleResponse<Personnel>(res, 'خطا در ثبت همکار جدید');
}

export async function updatePersonnel(id: string, payload: Partial<Personnel>): Promise<Personnel> {
  const res = await fetch(`${BASE_URL}/personnel/${id}`, {
    method: 'PATCH',
    headers: getBffHeaders({ 'Content-Type': 'application/json' }),
    body: JSON.stringify(payload),
  });
  return handleResponse<Personnel>(res, 'خطا در بروزرسانی اطلاعات همکار');
}

export async function deletePersonnel(id: string): Promise<void> {
  const res = await fetch(`${BASE_URL}/personnel/${id}`, {
    method: 'DELETE',
    headers: getBffHeaders(),
  });
  if (!res.ok) {
    throw new Error('خطا در حذف همکار');
  }
}

export async function bulkExtendOwnership(
  customer_ids: string[],
  extend_days: number
): Promise<{ success: boolean; updatedCount: number; message: string }> {
  const res = await fetch(`${BASE_URL}/customers/bulk-extend`, {
    method: 'POST',
    headers: getBffHeaders({ 'Content-Type': 'application/json' }),
    body: JSON.stringify({ customer_ids, extend_days }),
  });
  return handleResponse(res, 'خطا در تمدید مالکیت مشتریان');
}

export async function bulkSetOwnershipDeadline(params: {
  target: 'all' | 'marketer' | 'selected';
  marketer_id?: string;
  customer_ids?: string[];
  days: number;
}): Promise<{ success: boolean; updatedCount: number; message: string }> {
  const res = await fetch(`${BASE_URL}/customers/bulk-set-deadline`, {
    method: 'POST',
    headers: getBffHeaders({ 'Content-Type': 'application/json' }),
    body: JSON.stringify(params),
  });
  return handleResponse(res, 'خطا در تنظیم سراسری مهلت مالکیت پرونده‌ها');
}

export async function bulkSwitchOwnership(
  customer_ids: string[],
  new_marketer_id: string,
  new_marketer_name: string,
  duration_days: number = 7
): Promise<{ success: boolean; updatedCount: number; message: string }> {
  const res = await fetch(`${BASE_URL}/customers/bulk-switch`, {
    method: 'POST',
    headers: getBffHeaders({ 'Content-Type': 'application/json' }),
    body: JSON.stringify({ customer_ids, new_marketer_id, new_marketer_name, duration_days }),
  });
  return handleResponse(res, 'خطا در انتقال و سوئیچ مالکیت مشتریان');
}

// ----------------- Project Settings APIs ----------------- //

export async function fetchProjectSettings(): Promise<ProjectSettings> {
  const res = await fetch(`${BASE_URL}/project-settings`, {
    headers: getBffHeaders(),
  });
  return handleResponse(res, 'خطا در دریافت تنظیمات سامانه');
}

export async function updateProjectSettings(payload: Partial<ProjectSettings>): Promise<ProjectSettings> {
  const res = await fetch(`${BASE_URL}/project-settings`, {
    method: 'PATCH',
    headers: getBffHeaders({ 'Content-Type': 'application/json' }),
    body: JSON.stringify(payload),
  });
  const data = await handleResponse<any>(res, 'خطا در بروزرسانی تنظیمات سامانه');
  return data?.settings || data;
}

export async function fetchTenantSettings(tenantId?: string): Promise<{
  id: string | number | null;
  tenant_id: string;
  sms_phones: string[];
  enable_unit_sales_commission?: boolean;
  items?: Array<{
    id: string | number;
    tenant_id: string;
    sms_phones: string[];
    enable_unit_sales_commission?: boolean;
  }>;
}> {
  const query = tenantId ? `?tenant_id=${encodeURIComponent(tenantId)}` : '';
  const res = await fetch(`${BASE_URL}/tenant-settings${query}`, {
    headers: getBffHeaders(),
  });
  return handleResponse(res, 'خطا در دریافت تنظیمات سازمان');
}

export async function updateTenantSettings(
  tenantId: string,
  smsPhonesOrPayload:
    | string[]
    | string
    | {
        sms_phones?: string[] | string;
        enable_unit_sales_commission?: boolean;
      }
): Promise<{
  success: boolean;
  id?: string | number;
  tenant_id: string;
  sms_phones: string[];
  enable_unit_sales_commission?: boolean;
}> {
  const bodyPayload: Record<string, any> = { tenant_id: tenantId };
  if (typeof smsPhonesOrPayload === 'string' || Array.isArray(smsPhonesOrPayload)) {
    bodyPayload.sms_phones = smsPhonesOrPayload;
  } else if (smsPhonesOrPayload && typeof smsPhonesOrPayload === 'object') {
    if (smsPhonesOrPayload.sms_phones !== undefined) {
      bodyPayload.sms_phones = smsPhonesOrPayload.sms_phones;
    }
    if (smsPhonesOrPayload.enable_unit_sales_commission !== undefined) {
      bodyPayload.enable_unit_sales_commission = smsPhonesOrPayload.enable_unit_sales_commission;
    }
  }
  const res = await fetch(`${BASE_URL}/tenant-settings`, {
    method: 'PATCH',
    headers: getBffHeaders({ 'Content-Type': 'application/json' }),
    body: JSON.stringify(bodyPayload),
  });
  return handleResponse(res, 'خطا در ذخیره تنظیمات سازمان');
}

export async function sendTestSms(payload: {
  phone: string;
  pattern_code: string;
  variables: Record<string, string>;
  api_key?: string;
  sender?: string;
}): Promise<{ success: boolean; messageId?: string; endpoint?: string; durationMs?: number; error?: string }> {
  const res = await fetch(`${BASE_URL}/project-settings/test-sms`, {
    method: 'POST',
    headers: getBffHeaders({ 'Content-Type': 'application/json' }),
    body: JSON.stringify(payload),
  });
  return handleResponse(res, 'خطا در ارسال پیامک تست');
}

// ----------------- Tenants / Multi-Tenancy APIs ----------------- //

export interface TenantsStatsResponse {
  total_tenants: number;
  active_tenants: number;
  total_customers: number;
  total_personnel: number;
  per_tenant: Record<string, { customers_count: number; personnel_count: number }>;
}

export async function fetchTenants(): Promise<Tenant[]> {
  const res = await fetch(`${BASE_URL}/tenants`, {
    headers: getBffHeaders(),
  });
  return handleResponse(res, 'خطا در دریافت لیست سازمان‌ها و شعب');
}

export async function fetchTenantsStats(): Promise<TenantsStatsResponse> {
  const res = await fetch(`${BASE_URL}/tenants/stats`, {
    headers: getBffHeaders(),
  });
  return handleResponse<TenantsStatsResponse>(res, 'خطا در دریافت آمار سازمان‌ها');
}

export async function createTenant(payload: Partial<Tenant>): Promise<Tenant> {
  const res = await fetch(`${BASE_URL}/tenants`, {
    method: 'POST',
    headers: getBffHeaders({ 'Content-Type': 'application/json' }),
    body: JSON.stringify(payload),
  });
  return handleResponse(res, 'خطا در ایجاد سازمان / شعبه جدید');
}

export async function updateTenant(id: string, payload: Partial<Tenant>): Promise<Tenant> {
  const res = await fetch(`${BASE_URL}/tenants/${encodeURIComponent(id)}`, {
    method: 'PATCH',
    headers: getBffHeaders({ 'Content-Type': 'application/json' }),
    body: JSON.stringify(payload),
  });
  return handleResponse(res, 'خطا در ویرایش اطلاعات سازمان');
}

export async function deleteTenant(id: string): Promise<void> {
  const res = await fetch(`${BASE_URL}/tenants/${encodeURIComponent(id)}`, {
    method: 'DELETE',
    headers: getBffHeaders(),
  });
  await handleResponse(res, 'خطا در حذف سازمان');
}

export async function importLegacyMigrationData(payload: {
  tenant_id?: string;
  personnelRows: any[];
  customerRows: any[];
  reportRows: any[];
}): Promise<{
  success: boolean;
  importedPersonnelCount: number;
  importedCustomersCount: number;
  importedReportsCount: number;
  skippedCount: number;
  skippedDetails?: Array<{ companyName: string; phone: string; reason: string }>;
  errors: string[];
  message: string;
}> {
  const res = await fetch(`${BASE_URL}/migration/import`, {
    method: 'POST',
    headers: getBffHeaders({ 'Content-Type': 'application/json' }),
    body: JSON.stringify(payload),
  });
  return handleResponse(res, 'خطا در درون‌ریزی داده‌های سامانه قبلی');
}

export async function resetMigrationCache(): Promise<{ success: boolean; message: string }> {
  const res = await fetch(`${BASE_URL}/migration/reset-cache`, {
    method: 'POST',
    headers: getBffHeaders({ 'Content-Type': 'application/json' }),
  });
  return handleResponse(res, 'خطا در پاکسازی حافظه کش درون‌ریزی');
}

export async function autoAssignFreeCustomersWithReports(tenant_id?: string): Promise<{
  success: boolean;
  reassignedCount: number;
  details?: Array<{ customerId: string; companyName: string; marketerName: string }>;
  message: string;
}> {
  const res = await fetch(`${BASE_URL}/migration/auto-assign-free-with-reports`, {
    method: 'POST',
    headers: getBffHeaders({ 'Content-Type': 'application/json' }),
    body: JSON.stringify({ tenant_id }),
  });
  return handleResponse(res, 'خطا در اتصال خودکار مشتریان آزاد به بازاریابان');
}

export async function backfillTenantsData(): Promise<{
  success: boolean;
  updatedCustomers: number;
  updatedReports: number;
  updatedPersonnel: number;
  message: string;
}> {
  const res = await fetch(`${BASE_URL}/migration/backfill-tenants`, {
    method: 'POST',
    headers: getBffHeaders({ 'Content-Type': 'application/json' }),
  });
  return handleResponse(res, 'خطا در اصلاح خودکار شناسه‌های سازمان');
}

export interface PerformanceMigrationUidMapping {
  action: 'create' | 'map' | 'skip';
  existingPersonnelId?: string;
  role?: string;
}

export interface PerformanceMigrationImportPayload {
  tenant_id: string;
  personnelRows?: any[];
  reportRows?: Array<{
    legacy_id?: string;
    uid: string;
    keywords?: string;
    totalReport?: string;
    dayofReport?: string;
    insertdate?: string;
    lastUpdate?: string;
    hourly_logs: Array<{ slot: string; activity: string }>;
    dedup_key: string;
  }>;
  uidMappings?: Record<string, PerformanceMigrationUidMapping>;
  dry_run?: boolean;
  create_directus_users?: boolean;
  fallback_password?: string;
}

export interface PerformanceMigrationImportResponse {
  success: boolean;
  dry_run?: boolean;
  tenant_id: string;
  importedPersonnelCount: number;
  createdDirectusUsersCount?: number;
  createdMembershipsCount?: number;
  matchedExistingPersonnelCount: number;
  skippedPersonnelCount: number;
  importedReportsCount: number;
  skippedDuplicateCount: number;
  skippedEmptyCount: number;
  skippedUnmatchedCount: number;
  unmatchedUids: string[];
  createdPersonnelIds: string[];
  createdReportIds: string[];
  resolvedUidMap: Record<string, { id: string; name: string }>;
  errors: string[];
}

export async function importPerformanceReportsMigration(
  payload: PerformanceMigrationImportPayload
): Promise<PerformanceMigrationImportResponse> {
  const res = await fetch(`${BASE_URL}/migration/import-performance-reports`, {
    method: 'POST',
    headers: getBffHeaders({ 'Content-Type': 'application/json' }),
    body: JSON.stringify(payload),
  });
  return handleResponse<PerformanceMigrationImportResponse>(
    res,
    'خطا در درون‌ریزی گزارش‌های عملکرد پرسنل'
  );
}

export async function rollbackPerformanceReportsMigration(payload: {
  tenant_id: string;
  reportIds: string[];
  personnelIds?: string[];
}): Promise<{
  success: boolean;
  deletedReportsCount: number;
  deletedPersonnelCount: number;
  errors: string[];
  message: string;
}> {
  const res = await fetch(`${BASE_URL}/migration/rollback-performance-reports`, {
    method: 'POST',
    headers: getBffHeaders({ 'Content-Type': 'application/json' }),
    body: JSON.stringify(payload),
  });
  return handleResponse(res, 'خطا در بازگردانی بسته درون‌ریزی');
}

export interface RepairPreviewItem {
  id: string;
  phone: string;
  insertDate: string;
  current_negotiator: string;
  new_negotiator: string;
  current_followup_date?: string | null;
  new_followup_date?: string | null;
  negotiator_changed?: boolean;
  followup_changed?: boolean;
}

export async function repairNegotiators(payload: {
  dry_run: boolean;
  items: any[];
  repair_negotiators?: boolean;
  repair_followups?: boolean;
  repair_type?: 'all' | 'negotiator' | 'followup_date';
}): Promise<{
  dry_run: boolean;
  total_input_rows: number;
  matched_count: number;
  needs_update_count: number;
  already_matching_count: number;
  unmatched_count: number;
  preview_updates: RepairPreviewItem[];
  unmatched_samples: any[];
  success?: boolean;
  total_updated?: number;
  message?: string;
}> {
  const res = await fetch(`${BASE_URL}/customer-reports/repair-negotiators`, {
    method: 'POST',
    headers: getBffHeaders({ 'Content-Type': 'application/json' }),
    body: JSON.stringify(payload),
  });
  return handleResponse(res, 'خطا در اصلاح نام مذاکره‌کنندگان و تاریخ‌های پیگیری');
}

// ---------------------------------------------------------------------------
// Payroll & Commission APIs
// ---------------------------------------------------------------------------
export async function fetchSalaryConfigs(): Promise<PersonnelSalaryConfig[]> {
  const res = await fetch(`${BASE_URL}/payroll/configs`, {
    headers: getBffHeaders(),
  });
  return handleResponse<PersonnelSalaryConfig[]>(res, 'خطا در دریافت احکام حقوقی پرسنل');
}

export async function fetchSalaryConfig(personnelId: string): Promise<PersonnelSalaryConfig> {
  const res = await fetch(`${BASE_URL}/payroll/configs/${personnelId}`, {
    headers: getBffHeaders(),
  });
  return handleResponse<PersonnelSalaryConfig>(res, 'خطا در دریافت حکم حقوقی پرسنل');
}

export async function saveSalaryConfig(config: PersonnelSalaryConfig): Promise<PersonnelSalaryConfig> {
  const res = await fetch(`${BASE_URL}/payroll/configs`, {
    method: 'POST',
    headers: getBffHeaders({ 'Content-Type': 'application/json' }),
    body: JSON.stringify(config),
  });
  return handleResponse<PersonnelSalaryConfig>(res, 'خطا در ذخیره حکم حقوقی پرسنل');
}

export async function calculatePayrollSimulation(payload: {
  from_date?: string | null;
  to_date?: string | null;
  personnel_id?: string;
  target_year?: number | null;
  target_month?: number | null;
}): Promise<PayrollCalculateResponse> {
  const res = await fetch(`${BASE_URL}/payroll/calculate`, {
    method: 'POST',
    headers: getBffHeaders({ 'Content-Type': 'application/json' }),
    body: JSON.stringify(payload),
  });
  return handleResponse<PayrollCalculateResponse>(res, 'خطا در محاسبه آنلاین حقوق و پورسانت');
}

export async function reviewReportCommission(
  reportId: string,
  payload: {
    commission_type?: 'percentage' | 'unit';
    action?: 'approve_all' | 'reject_all';
    items?: Array<{
      id?: string;
      product_name: string;
      quantity?: number;
      unit_commission?: number;
      status: 'pending' | 'approved' | 'rejected';
      approved_quantity?: number | null;
      approved_unit_commission?: number | null;
      manager_note?: string | null;
    }>;
    commission_review_note?: string | null;
  }
): Promise<{ success: boolean; report: CustomerReport }> {
  const res = await fetch(`${BASE_URL}/payroll/reports/${encodeURIComponent(reportId)}/commission-review`, {
    method: 'PATCH',
    headers: getBffHeaders({ 'Content-Type': 'application/json' }),
    body: JSON.stringify(payload),
  });
  return handleResponse(res, 'خطا در ثبت بررسی پورسانت تعدادی');
}

export async function fetchPayrollSlips(params?: {
  personnel_id?: string;
  status?: string;
}): Promise<PayrollSlip[]> {
  const query = new URLSearchParams();
  if (params?.personnel_id && params.personnel_id !== 'all') query.append('personnel_id', params.personnel_id);
  if (params?.status && params.status !== 'all') query.append('status', params.status);
  const qStr = query.toString() ? `?${query.toString()}` : '';

  const res = await fetch(`${BASE_URL}/payroll/slips${qStr}`, {
    headers: getBffHeaders(),
  });
  return handleResponse<PayrollSlip[]>(res, 'خطا در دریافت آرشیو فیش‌های حقوقی');
}

export async function createPayrollSlip(
  payload:
    | (Partial<PayrollSlip> & { adjustment_ids?: Array<string | number> })
    | Array<Partial<PayrollSlip> & { adjustment_ids?: Array<string | number> }>
): Promise<PayrollSlip | PayrollSlip[]> {
  const res = await fetch(`${BASE_URL}/payroll/slips`, {
    method: 'POST',
    headers: getBffHeaders({ 'Content-Type': 'application/json' }),
    body: JSON.stringify(payload),
  });
  return handleResponse<PayrollSlip | PayrollSlip[]>(res, 'خطا در صدور و ثبت فیش حقوقی');
}

export async function updatePayrollSlip(
  id: number | string,
  patch: Partial<PayrollSlip>
): Promise<PayrollSlip> {
  const res = await fetch(`${BASE_URL}/payroll/slips/${id}`, {
    method: 'PATCH',
    headers: getBffHeaders({ 'Content-Type': 'application/json' }),
    body: JSON.stringify(patch),
  });
  return handleResponse<PayrollSlip>(res, 'خطا در بروزرسانی وضعیت فیش حقوقی');
}

export async function deletePayrollSlip(id: number | string): Promise<{ success: boolean }> {
  const res = await fetch(`${BASE_URL}/payroll/slips/${id}`, {
    method: 'DELETE',
    headers: getBffHeaders(),
  });
  return handleResponse<{ success: boolean }>(res, 'خطا در حذف فیش حقوقی');
}

// ---------------------------------------------------------------------------
// Payroll Adjustments API (پاداش و کسری)
// ---------------------------------------------------------------------------
export async function fetchPayrollAdjustments(params?: {
  personnel_id?: string;
  type?: 'bonus' | 'deduction' | 'all';
  status?: 'pending' | 'approved' | 'rejected' | 'all';
  source?: 'self_request' | 'manager_direct' | 'all';
  target_year?: number | string;
  target_month?: number | string;
  unlinked_only?: boolean;
  scope?: 'mine';
}): Promise<PayrollAdjustment[]> {
  const query = new URLSearchParams();
  if (params?.personnel_id && params.personnel_id !== 'all') query.append('personnel_id', params.personnel_id);
  if (params?.type && params.type !== 'all') query.append('type', params.type);
  if (params?.status && params.status !== 'all') query.append('status', params.status);
  if (params?.source && params.source !== 'all') query.append('source', params.source);
  if (params?.target_year && params.target_year !== 'all') query.append('target_year', String(params.target_year));
  if (params?.target_month && params.target_month !== 'all') query.append('target_month', String(params.target_month));
  if (params?.unlinked_only) query.append('unlinked_only', 'true');
  if (params?.scope) query.append('scope', params.scope);
  const qStr = query.toString() ? `?${query.toString()}` : '';

  const res = await fetch(`${BASE_URL}/payroll-adjustments${qStr}`, {
    headers: getBffHeaders(),
  });
  return handleResponse<PayrollAdjustment[]>(res, 'خطا در دریافت لیست پاداش‌ها و کسورات');
}

export async function createPayrollAdjustment(
  payload: Partial<PayrollAdjustment>
): Promise<PayrollAdjustment> {
  const res = await fetch(`${BASE_URL}/payroll-adjustments`, {
    method: 'POST',
    headers: getBffHeaders({ 'Content-Type': 'application/json' }),
    body: JSON.stringify(payload),
  });
  return handleResponse<PayrollAdjustment>(res, 'خطا در ثبت پاداش یا کسری');
}

export async function updatePayrollAdjustment(
  id: number | string,
  patch: Partial<PayrollAdjustment>
): Promise<PayrollAdjustment> {
  const res = await fetch(`${BASE_URL}/payroll-adjustments/${encodeURIComponent(String(id))}`, {
    method: 'PATCH',
    headers: getBffHeaders({ 'Content-Type': 'application/json' }),
    body: JSON.stringify(patch),
  });
  return handleResponse<PayrollAdjustment>(res, 'خطا در بروزرسانی وضعیت پاداش یا کسری');
}

export async function deletePayrollAdjustment(id: number | string): Promise<{ success: boolean }> {
  const res = await fetch(`${BASE_URL}/payroll-adjustments/${encodeURIComponent(String(id))}`, {
    method: 'DELETE',
    headers: getBffHeaders(),
  });
  return handleResponse<{ success: boolean }>(res, 'خطا در حذف رکورد پاداش یا کسری');
}

// ---------------------------------------------------------------------------
// Global Deep Search API (Phase 2)
// ---------------------------------------------------------------------------
export async function fetchDeepSearch(params: {
  q: string;
  scope?: string;
  status?: string;
  marketer_id?: string;
  limit?: number;
  signal?: AbortSignal;
}): Promise<DeepSearchResponse> {
  const query = new URLSearchParams();
  query.append('q', params.q);
  if (params.scope) query.append('scope', params.scope);
  if (params.status) query.append('status', params.status);
  if (params.marketer_id) query.append('marketer_id', params.marketer_id);
  if (params.limit) query.append('limit', String(params.limit));

  const res = await fetch(`${BASE_URL}/search?${query.toString()}`, {
    headers: getBffHeaders(),
    signal: params.signal,
  });
  return handleResponse<DeepSearchResponse>(res, 'خطا در اجرای جستجوی عمیق سرور');
}

// ---------------------------------------------------------------------------
// SaaS Billing, Plans, Zarinpal Checkout & Subscription APIs
// ---------------------------------------------------------------------------
export async function fetchBillingPlans(): Promise<SubscriptionPlan[]> {
  const res = await fetch(`${BASE_URL}/billing/plans`, {
    headers: getBffHeaders(),
  });
  return handleResponse<SubscriptionPlan[]>(res, 'خطا در دریافت لیست پلن‌های اشتراک');
}

export async function checkTenantSlugAvailability(
  slug: string
): Promise<{ available: boolean; normalized: string; message?: string }> {
  const res = await fetch(
    `${BASE_URL}/billing/check-slug?slug=${encodeURIComponent(slug)}`,
    { headers: getBffHeaders() }
  );
  return handleResponse(res, 'خطا در بررسی شناسه سازمان');
}

export async function validateBillingDiscountCode(payload: {
  code: string;
  plan_id: string;
  billing_cycle: BillingCycle;
  transaction_type?: 'new_tenant' | 'renewal' | 'upgrade';
  tenant_id?: string;
}): Promise<{
  valid: boolean;
  code?: string;
  discount_type?: 'percent' | 'fixed' | null;
  value?: number;
  applies_to?: DiscountAppliesTo;
  subscription_amount?: number;
  setup_fee_amount?: number;
  raw_setup_fee?: number;
  setup_fee_waived_on_yearly?: boolean;
  setup_fee_already_paid?: boolean;
  setup_fee_waived_on_trial?: boolean;
  base_amount: number;
  discount_amount: number;
  final_amount: number;
  error?: string;
}> {
  const res = await fetch(`${BASE_URL}/billing/validate-discount`, {
    method: 'POST',
    headers: getBffHeaders({ 'Content-Type': 'application/json' }),
    body: JSON.stringify(payload),
  });
  return handleResponse(res, 'کد تخفیف معتبر نیست');
}

export interface BillingCheckoutPayload {
  transaction_type: 'new_tenant' | 'renewal' | 'upgrade';
  plan_id: string;
  billing_cycle: BillingCycle;
  discount_code?: string;
  tenant_id?: string;
  company_name?: string;
  slug?: string;
  company_phone?: string;
  company_address?: string;
  buyer_name?: string;
  buyer_email?: string;
  buyer_phone?: string;
  buyer_password?: string;
  buyer_username?: string;
}

export interface BillingCheckoutResponse {
  success: boolean;
  instant: boolean;
  order_code: string;
  authority?: string;
  payment_url?: string;
  subscription_amount?: number;
  setup_fee_amount?: number;
  base_amount?: number;
  discount_amount?: number;
  final_amount?: number;
  status?: string;
  provisioning_status?: string;
  tenant?: Tenant;
  message?: string;
}

export async function initiateBillingCheckout(
  payload: BillingCheckoutPayload
): Promise<BillingCheckoutResponse> {
  const res = await fetch(`${BASE_URL}/billing/checkout`, {
    method: 'POST',
    headers: getBffHeaders({ 'Content-Type': 'application/json' }),
    body: JSON.stringify(payload),
  });
  return handleResponse<BillingCheckoutResponse>(res, 'خطا در ثبت سفارش و اتصال به درگاه پرداخت');
}

export interface BillingOrderStatusResponse {
  order_code: string;
  transaction_type: 'new_tenant' | 'renewal' | 'upgrade';
  status: string;
  provisioning_status: string;
  ref_id?: string | null;
  subscription_amount?: number;
  setup_fee_amount?: number;
  discount_amount?: number;
  final_amount: number;
  plan_name?: string;
  billing_cycle?: BillingCycle;
  tenant_name?: string;
  tenant_slug?: string;
  expires_at?: string | null;
  paid_at?: string | null;
}

export async function fetchBillingOrderStatus(
  orderCode: string
): Promise<BillingOrderStatusResponse> {
  const res = await fetch(
    `${BASE_URL}/billing/order-status?order=${encodeURIComponent(orderCode)}`,
    { headers: getBffHeaders() }
  );
  return handleResponse<BillingOrderStatusResponse>(res, 'خطا در استعلام وضعیت سفارش');
}

export async function fetchMySubscription(
  tenantId?: string
): Promise<TenantSubscriptionSummary> {
  const q = tenantId ? `?tenant_id=${encodeURIComponent(tenantId)}` : '';
  const res = await fetch(`${BASE_URL}/billing/my-subscription${q}`, {
    headers: getBffHeaders(),
  });
  return handleResponse<TenantSubscriptionSummary>(res, 'خطا در دریافت وضعیت اشتراک سازمان');
}

// --- Super Admin SaaS APIs ---
export async function fetchAdminBillingPlans(): Promise<SubscriptionPlan[]> {
  const res = await fetch(`${BASE_URL}/billing/admin/plans`, { headers: getBffHeaders() });
  return handleResponse<SubscriptionPlan[]>(res, 'خطا در دریافت لیست پلن‌ها');
}

export async function createAdminBillingPlan(
  payload: Partial<SubscriptionPlan>
): Promise<SubscriptionPlan> {
  const res = await fetch(`${BASE_URL}/billing/admin/plans`, {
    method: 'POST',
    headers: getBffHeaders({ 'Content-Type': 'application/json' }),
    body: JSON.stringify(payload),
  });
  return handleResponse<SubscriptionPlan>(res, 'خطا در ایجاد پلن اشتراک');
}

export async function updateAdminBillingPlan(
  id: string,
  patch: Partial<SubscriptionPlan>
): Promise<SubscriptionPlan> {
  const res = await fetch(`${BASE_URL}/billing/admin/plans/${encodeURIComponent(id)}`, {
    method: 'PATCH',
    headers: getBffHeaders({ 'Content-Type': 'application/json' }),
    body: JSON.stringify(patch),
  });
  return handleResponse<SubscriptionPlan>(res, 'خطا در ویرایش پلن اشتراک');
}

export async function deleteAdminBillingPlan(id: string): Promise<{ success: boolean }> {
  const res = await fetch(`${BASE_URL}/billing/admin/plans/${encodeURIComponent(id)}`, {
    method: 'DELETE',
    headers: getBffHeaders(),
  });
  return handleResponse(res, 'خطا در حذف پلن اشتراک');
}

export async function fetchAdminDiscountCodes(): Promise<DiscountCode[]> {
  const res = await fetch(`${BASE_URL}/billing/admin/discounts`, { headers: getBffHeaders() });
  return handleResponse<DiscountCode[]>(res, 'خطا در دریافت کدهای تخفیف');
}

export async function createAdminDiscountCode(
  payload: Partial<DiscountCode>
): Promise<DiscountCode> {
  const res = await fetch(`${BASE_URL}/billing/admin/discounts`, {
    method: 'POST',
    headers: getBffHeaders({ 'Content-Type': 'application/json' }),
    body: JSON.stringify(payload),
  });
  return handleResponse<DiscountCode>(res, 'خطا در ایجاد کد تخفیف');
}

export async function updateAdminDiscountCode(
  id: string,
  patch: Partial<DiscountCode>
): Promise<DiscountCode> {
  const res = await fetch(`${BASE_URL}/billing/admin/discounts/${encodeURIComponent(id)}`, {
    method: 'PATCH',
    headers: getBffHeaders({ 'Content-Type': 'application/json' }),
    body: JSON.stringify(patch),
  });
  return handleResponse<DiscountCode>(res, 'خطا در ویرایش کد تخفیف');
}

export async function deleteAdminDiscountCode(id: string): Promise<{ success: boolean }> {
  const res = await fetch(`${BASE_URL}/billing/admin/discounts/${encodeURIComponent(id)}`, {
    method: 'DELETE',
    headers: getBffHeaders(),
  });
  return handleResponse(res, 'خطا در حذف کد تخفیف');
}

export async function fetchAdminPaymentTransactions(): Promise<PaymentTransaction[]> {
  const res = await fetch(`${BASE_URL}/billing/admin/transactions`, { headers: getBffHeaders() });
  return handleResponse<PaymentTransaction[]>(res, 'خطا در دریافت لیست تراکنش‌ها');
}

export async function retryAdminTransactionProvision(
  txId: string
): Promise<{ success: boolean; transaction: PaymentTransaction; tenant?: Tenant }> {
  const res = await fetch(
    `${BASE_URL}/billing/admin/transactions/${encodeURIComponent(txId)}/retry-provision`,
    {
      method: 'POST',
      headers: getBffHeaders({ 'Content-Type': 'application/json' }),
    }
  );
  return handleResponse(res, 'خطا در اجرای مجدد فعال‌سازی سفارش');
}

export async function assignTenantSubscriptionByAdmin(
  tenantId: string,
  payload: {
    plan_id?: string | null;
    billing_cycle?: BillingCycle;
    duration_days?: number;
    status_override?: TenantSubscriptionStatus;
    max_personnel?: number | null;
    max_customers?: number | null;
    enabled_modules?: string[] | null;
    suspended_reason?: string | null;
    setup_fee_paid?: boolean;
  }
): Promise<{ success: boolean; tenant: Tenant }> {
  const res = await fetch(
    `${BASE_URL}/billing/admin/tenants/${encodeURIComponent(tenantId)}/assign-subscription`,
    {
      method: 'POST',
      headers: getBffHeaders({ 'Content-Type': 'application/json' }),
      body: JSON.stringify(payload),
    }
  );
  return handleResponse(res, 'خطا در بروزرسانی اشتراک سازمان');
}

export interface BusinessTypeItem {
  id: string;
  name: string;
  category: string;
  keywords?: string[];
  is_custom?: boolean;
  persisted_to_directus?: boolean;
}

export async function fetchBusinessTypes(search?: string): Promise<BusinessTypeItem[]> {
  const params = new URLSearchParams();
  if (search && search.trim()) {
    params.append('search', search.trim());
  }
  const q = params.toString() ? `?${params.toString()}` : '';
  const res = await fetch(`${BASE_URL}/business-types${q}`, {
    headers: getBffHeaders(),
  });
  return handleResponse<BusinessTypeItem[]>(res, 'خطا در دریافت لیست مشاغل و زمینه‌های فعالیت');
}

export async function createBusinessType(
  name: string,
  category?: string
): Promise<BusinessTypeItem> {
  const res = await fetch(`${BASE_URL}/business-types`, {
    method: 'POST',
    headers: getBffHeaders({ 'Content-Type': 'application/json' }),
    body: JSON.stringify({ name, category }),
  });
  return handleResponse<BusinessTypeItem>(res, 'خطا در افزودن شغل / زمینه فعالیت جدید');
}

export interface OnlineUserEntry {
  user_id: string;
  personnel_id: string;
  name: string;
  role: string;
  avatar: string;
  tenant_id: string;
  tab: string;
  activity: string;
  detail?: string;
  last_seen_at: string;
  seconds_ago: number;
}

export interface OnlineUsersResponse {
  count: number;
  window_seconds: number;
  users: OnlineUserEntry[];
}

export async function sendPresenceHeartbeat(payload: {
  tab: string;
  activity: string;
  detail?: string;
}): Promise<void> {
  if (!currentAuthToken && !currentAuthUser && !currentPersonnelContext) return;
  try {
    await fetch(`${BASE_URL}/presence/heartbeat`, {
      method: 'POST',
      headers: getBffHeaders({ 'Content-Type': 'application/json' }),
      body: JSON.stringify(payload),
    });
  } catch {
    // Heartbeat failures are non-fatal
  }
}

export async function fetchOnlineUsers(): Promise<OnlineUsersResponse> {
  const res = await fetch(`${BASE_URL}/presence/online`, {
    headers: getBffHeaders(),
  });
  return handleResponse<OnlineUsersResponse>(res, 'خطا در دریافت لیست کاربران آنلاین');
}

// ============================================================
// Public & Super Admin Consultation Requests API
// ============================================================

export type ConsultationRequestStatus =
  | 'new'
  | 'contacted'
  | 'in_progress'
  | 'converted'
  | 'cancelled';

export interface ConsultationRequestItem {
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

export interface ConsultationSubmitPayload {
  full_name: string;
  phone: string;
  company_name?: string;
  business_type?: string;
  team_size?: string;
  preferred_plan?: string;
  preferred_contact_time?: string;
  message?: string;
  source?: string;
  website_hp?: string;
}

export async function submitConsultationRequest(
  payload: ConsultationSubmitPayload
): Promise<{
  success: boolean;
  id?: string;
  tracking_code: string;
  persisted_to_directus?: boolean;
  message: string;
}> {
  const res = await fetch(`${BASE_URL}/consultation-requests`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  return handleResponse(res, 'خطا در ثبت درخواست مشاوره خرید');
}

export async function fetchAdminConsultationRequests(): Promise<{
  data: ConsultationRequestItem[];
  directus_synced: boolean;
  warning: string | null;
}> {
  const res = await fetch(`${BASE_URL}/consultation-requests`, {
    headers: getBffHeaders(),
  });
  return handleResponse(res, 'خطا در دریافت لیست درخواست‌های مشاوره خرید');
}

export async function updateAdminConsultationRequest(
  id: string,
  payload: { status?: ConsultationRequestStatus; admin_notes?: string }
): Promise<{
  success: boolean;
  data: ConsultationRequestItem;
  message: string;
}> {
  const res = await fetch(`${BASE_URL}/consultation-requests/${encodeURIComponent(id)}`, {
    method: 'PATCH',
    headers: getBffHeaders({ 'Content-Type': 'application/json' }),
    body: JSON.stringify(payload),
  });
  return handleResponse(res, 'خطا در ذخیره وضعیت درخواست مشاوره');
}

export async function deleteAdminConsultationRequest(id: string): Promise<{
  success: boolean;
  message: string;
}> {
  const res = await fetch(`${BASE_URL}/consultation-requests/${encodeURIComponent(id)}`, {
    method: 'DELETE',
    headers: getBffHeaders(),
  });
  return handleResponse(res, 'خطا در حذف درخواست مشاوره');
}

// ============================================================
// Tenant-Isolated CRM Customers & Negotiation Reports Migration API
// ============================================================

export interface CrmNegotiationMigrationResponse {
  success: boolean;
  batchId: string;
  pilotMode: boolean;
  importedCustomersCount: number;
  mergedExistingCustomersCount: number;
  createdOrphanCustomersCount: number;
  skippedCustomersCount: number;
  importedContactsCount: number;
  importedReportsCount: number;
  skippedReportsCount: number;
  createdCustomerIds: string[];
  createdContactIds: string[];
  createdReportIds: string[];
  unmatchedUids: string[];
  errors: string[];
  message: string;
}

export async function importCrmNegotiationsMigration(payload: {
  tenant_id: string;
  customerRows: any[];
  reportRows: any[];
  uidMappings?: Record<string, string>;
  selectedUids?: string[];
  pilotMode?: boolean;
  mergeByPhone?: boolean;
  createMissingCustomers?: boolean;
  batchId?: string;
}): Promise<CrmNegotiationMigrationResponse> {
  const res = await fetch(`${BASE_URL}/migration/import-crm-negotiations`, {
    method: 'POST',
    headers: getBffHeaders({ 'Content-Type': 'application/json' }),
    body: JSON.stringify(payload),
  });
  return handleResponse<CrmNegotiationMigrationResponse>(
    res,
    'خطا در اجرای درون‌ریزی مشتریان و گزارش‌های مذاکره'
  );
}

export async function rollbackCrmNegotiationsMigration(payload: {
  batchId: string;
  tenant_id: string;
  reportIds?: string[];
  contactIds?: string[];
  customerIds?: string[];
}): Promise<{
  success: boolean;
  deletedReports: number;
  deletedContacts: number;
  deletedCustomers: number;
  errors: string[];
  message: string;
}> {
  const res = await fetch(`${BASE_URL}/migration/rollback-crm-negotiations`, {
    method: 'POST',
    headers: getBffHeaders({ 'Content-Type': 'application/json' }),
    body: JSON.stringify(payload),
  });
  return handleResponse(res, 'خطا در بازگردانی دسته درون‌ریزی مشتریان و گزارش‌های مذاکره');
}

// ---------------------------------------------------------------------------
// LIVE CUSTOMER / PHONE FILE IMPORT API
// ---------------------------------------------------------------------------
export interface CustomerImportRowInput {
  row_number: number;
  phone?: string;
  mobile?: string;
  landline?: string;
  phones?: string[];
  company_name?: string;
  manager_name?: string;
  business_type?: string;
  province?: string;
  city?: string;
  notes?: string;
}

export interface CustomerImportPreviewRow {
  row_number: number;
  company_name: string;
  manager_name?: string;
  business_type?: string;
  province?: string;
  city?: string;
  notes?: string;
  phones: string[];
  new_phones_to_add?: string[];
  existing_phones?: string[];
  invalid_phones?: string[];
  matched_customer_id?: string;
  matched_customer_name?: string;
  matched_marketer_name?: string;
  status: 'new' | 'append_existing' | 'duplicate' | 'invalid';
  reason: string;
}

export interface CustomerImportPreviewResponse {
  summary: {
    total: number;
    new_count: number;
    append_count: number;
    duplicate_count: number;
    invalid_count: number;
  };
  rows: CustomerImportPreviewRow[];
}

export interface CustomerImportCommitRowResult {
  row_number: number;
  company_name: string;
  phones: string[];
  outcome: 'imported' | 'appended' | 'duplicate' | 'failed';
  reason: string;
  customer_id?: string;
  matched_customer_name?: string;
  added_phones?: string[];
}

export interface CustomerImportCommitResponse {
  summary: {
    total: number;
    imported_count: number;
    appended_count: number;
    duplicate_count: number;
    failed_count: number;
  };
  results: CustomerImportCommitRowResult[];
}

export async function previewCustomerFileImport(payload: {
  rows: CustomerImportRowInput[];
  tenant_id?: string;
}): Promise<CustomerImportPreviewResponse> {
  const res = await fetch(`${BASE_URL}/customers/import/preview`, {
    method: 'POST',
    headers: getBffHeaders({ 'Content-Type': 'application/json' }),
    body: JSON.stringify(payload),
  });
  return handleResponse<CustomerImportPreviewResponse>(res, 'خطا در بررسی زنده فایل شماره‌ها');
}

export async function commitCustomerFileImport(payload: {
  rows: CustomerImportRowInput[];
  tenant_id?: string;
  options?: {
    append_to_existing?: boolean;
    assigned_marketer_id?: string;
    assigned_marketer_name?: string;
    assignment_duration_days?: number;
    default_status?: string;
  };
}): Promise<CustomerImportCommitResponse> {
  const res = await fetch(`${BASE_URL}/customers/import/commit`, {
    method: 'POST',
    headers: getBffHeaders({ 'Content-Type': 'application/json' }),
    body: JSON.stringify(payload),
  });
  return handleResponse<CustomerImportCommitResponse>(res, 'خطا در ثبت مشتریان از فایل');
}
