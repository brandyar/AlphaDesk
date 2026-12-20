import { Router, Request, Response } from 'express';
import { personnelData } from '../config.ts';
import { getRequestUser, matchesTenant, formatAvatarUrl } from '../middlewares/auth.middleware.ts';

const router = Router();

export interface OnlinePresenceEntry {
  key: string;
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
  last_seen_ms: number;
}

const ONLINE_WINDOW_MS = 90 * 1000; // Consider online if heartbeat received in last 90s
const PRUNE_AFTER_MS = 5 * 60 * 1000;

const presenceStore = new Map<string, OnlinePresenceEntry>();

function pruneStalePresence(nowMs: number = Date.now()) {
  for (const [k, entry] of presenceStore.entries()) {
    if (nowMs - entry.last_seen_ms > PRUNE_AFTER_MS) {
      presenceStore.delete(k);
    }
  }
}

function sanitizeText(raw: any, maxLen = 120): string {
  if (typeof raw !== 'string') return '';
  return raw
    .replace(/[<>]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, maxLen);
}

const TAB_FALLBACK_LABELS: Record<string, string> = {
  dashboard: 'در حال مشاهده داشبورد',
  customers: 'در حال مشاهده لیست مشتریان',
  customer_detail: 'در حال مشاهده پرونده مشتری',
  free_customers: 'در حال بررسی حوضچه مشتریان آزاد',
  reports: 'در حال بررسی گزارش‌های مذاکره',
  analytics: 'در حال مشاهده گزارشات نموداری',
  cold_leads: 'در حال بررسی بانک شماره‌های اولیه',
  admin_reports: 'در حال مشاهده گزارش عملکرد پرسنل',
  team: 'در حال مدیریت تیم و کاربران',
  personal_portal: 'در حال کار با پنل شخصی',
  payroll: 'در حال کار با بخش حقوق و پورسانت',
  tenants: 'در حال مدیریت سازمان‌ها',
  subscription: 'در حال مشاهده اشتراک و صورتحساب',
  saas_admin: 'در حال کار با پنل مدیریت پلتفرم',
};

// POST /api/presence/heartbeat
router.post('/api/presence/heartbeat', (req: Request, res: Response) => {
  const reqUser = getRequestUser(req);
  if (!reqUser.isAuthenticated) {
    return res.status(401).json({ error: 'لطفاً ابتدا وارد حساب کاربری خود شوید.' });
  }

  const nowMs = Date.now();
  pruneStalePresence(nowMs);

  const tab = sanitizeText(req.body?.tab, 40) || 'dashboard';
  const rawActivity = sanitizeText(req.body?.activity, 140);
  const detail = sanitizeText(req.body?.detail, 100);
  const activity = rawActivity || TAB_FALLBACK_LABELS[tab] || 'فعال در سامانه';

  const tenantId = reqUser.tenantId && reqUser.tenantId !== 'all' ? String(reqUser.tenantId) : 'default';
  const identityId = String(reqUser.personnelId || reqUser.userId || reqUser.userEmail || 'unknown').toLowerCase();
  const key = `${tenantId}:${identityId}`;

  // Resolve real name & avatar from server-side personnelData (never trust client-supplied identity)
  const pMatch = personnelData.find((p) => {
    const pid = String(p.id || '').toLowerCase();
    const pUid = String(p.user_id || '').toLowerCase();
    const cleanPId = String(reqUser.personnelId || '').toLowerCase();
    const cleanUId = String(reqUser.userId || '').toLowerCase();
    return (
      (cleanPId && (pid === cleanPId || pid.replace(/^p-/, '') === cleanPId.replace(/^p-/, ''))) ||
      (cleanUId && (pUid === cleanUId || pid === cleanUId))
    );
  });

  const displayName = pMatch?.name || reqUser.userName || reqUser.userEmail || 'کاربر سامانه';
  const role = reqUser.isSuperAdmin ? 'super_admin' : pMatch?.role || reqUser.userRole || 'marketer';
  const avatar = formatAvatarUrl(pMatch?.avatar) || '';

  const entry: OnlinePresenceEntry = {
    key,
    user_id: String(reqUser.userId || ''),
    personnel_id: String(pMatch?.id || reqUser.personnelId || ''),
    name: displayName,
    role,
    avatar,
    tenant_id: tenantId,
    tab,
    activity,
    detail: detail || undefined,
    last_seen_at: new Date(nowMs).toISOString(),
    last_seen_ms: nowMs,
  };

  presenceStore.set(key, entry);

  return res.json({
    ok: true,
    window_seconds: Math.round(ONLINE_WINDOW_MS / 1000),
  });
});

// GET /api/presence/online
router.get('/api/presence/online', (req: Request, res: Response) => {
  const reqUser = getRequestUser(req);
  if (!reqUser.isAuthenticated) {
    return res.status(401).json({ error: 'لطفاً ابتدا وارد حساب کاربری خود شوید.' });
  }

  const nowMs = Date.now();
  pruneStalePresence(nowMs);

  const activeTenantId = reqUser.tenantId || 'default';

  const onlineEntries = Array.from(presenceStore.values())
    .filter((entry) => nowMs - entry.last_seen_ms <= ONLINE_WINDOW_MS)
    .filter((entry) => {
      if (reqUser.isSuperAdmin && (!activeTenantId || activeTenantId === 'all')) {
        return true;
      }
      return matchesTenant(entry.tenant_id, activeTenantId);
    })
    .sort((a, b) => b.last_seen_ms - a.last_seen_ms);

  // Deduplicate by person (in case a user has multiple tabs open) keeping their latest activity
  const uniqueByUser = new Map<string, OnlinePresenceEntry>();
  for (const entry of onlineEntries) {
    const dedupKey = (entry.personnel_id || entry.user_id || entry.name).toLowerCase();
    if (!uniqueByUser.has(dedupKey)) {
      uniqueByUser.set(dedupKey, entry);
    }
  }

  const users = Array.from(uniqueByUser.values()).map((u) => ({
    user_id: u.user_id,
    personnel_id: u.personnel_id,
    name: u.name,
    role: u.role,
    avatar: u.avatar,
    tenant_id: u.tenant_id,
    tab: u.tab,
    activity: u.activity,
    detail: u.detail || '',
    last_seen_at: u.last_seen_at,
    seconds_ago: Math.max(0, Math.round((nowMs - u.last_seen_ms) / 1000)),
  }));

  return res.json({
    count: users.length,
    window_seconds: Math.round(ONLINE_WINDOW_MS / 1000),
    users,
  });
});

export default router;
