import { Router, Request, Response, NextFunction } from 'express';
import crypto from 'crypto';
import fs from 'fs';
import os from 'os';
import path from 'path';
import {
  directusUrl,
  directusAdminToken,
  setLatestAccessToken,
  personnelData,
  DIRECTUS_ADMIN_ROLE_ID,
  DIRECTUS_ADMIN_ROLE_IDS,
  DIRECTUS_STAFF_ROLE_ID,
  projectSettingsData,
  setGlobalSessionRevocationTimestamp,
} from '../config.ts';
import { directusFetch, isDirectusCircuitOpen } from '../directus/client.ts';
import {
  formatAvatarUrl,
  getRequestUser,
  getTehranWorkdayKey,
  registerVerifiedSession,
  getVerifiedSession,
  clearVerifiedSession,
  revokeSessionToken,
  clearAllVerifiedSessions,
  isSuperAdminPersonnel,
  resolveUserAllowedTenantIds,
  matchesTenant,
} from '../middlewares/auth.middleware.ts';
import { sendIppanelSmsPattern, sendTenantAdminsSmsPattern, getPersonnelFullName } from '../services/sms.service.ts';
import { enrichPersonnel } from './personnel.routes.ts';
import { localAvatarCacheMap, handleAssetProxy } from './system.routes.ts';

const router = Router();

const DAILY_CHECKIN_CACHE_FILE = path.join(os.tmpdir(), 'alphadesk-daily-checkin.json');
const dailyCheckinMap = new Map<string, string>();
const inFlightDailyCheckinKeys = new Set<string>();

try {
  if (fs.existsSync(DAILY_CHECKIN_CACHE_FILE)) {
    const raw = fs.readFileSync(DAILY_CHECKIN_CACHE_FILE, 'utf8');
    const parsed = JSON.parse(raw);
    if (parsed && typeof parsed === 'object') {
      for (const [k, v] of Object.entries(parsed)) {
        if (typeof k === 'string' && typeof v === 'string') {
          dailyCheckinMap.set(k, v);
        }
      }
    }
  }
} catch {}

function persistDailyCheckinMap() {
  try {
    const obj: Record<string, string> = {};
    for (const [k, v] of dailyCheckinMap.entries()) {
      obj[k] = v;
    }
    fs.writeFileSync(DAILY_CHECKIN_CACHE_FILE, JSON.stringify(obj), 'utf8');
  } catch {}
}

function buildDailyCheckinKey(
  personnelId?: string | null,
  userId?: string | null,
  email?: string | null
): string {
  const cleanP = personnelId ? String(personnelId).trim().toLowerCase() : '';
  if (cleanP) return `p:${cleanP}`;
  const cleanU = userId ? String(userId).trim().toLowerCase() : '';
  if (cleanU) return `u:${cleanU}`;
  const cleanE = email ? String(email).trim().toLowerCase() : '';
  if (cleanE) return `e:${cleanE}`;
  return '';
}

function hasCheckedInForWorkday(checkinKey: string, workdayKey: string): boolean {
  if (!checkinKey || !workdayKey) return false;
  return dailyCheckinMap.get(checkinKey) === workdayKey;
}

function markCheckedInForWorkday(checkinKey: string, workdayKey: string) {
  if (!checkinKey || !workdayKey) return;
  dailyCheckinMap.set(checkinKey, workdayKey);
  persistDailyCheckinMap();
}

function detectBrowserFaFromUa(ua: string): string {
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

function detectDeviceType(userAgent?: string, clientReported?: string): string {
  if (clientReported) {
    const cleaned = String(clientReported)
      .replace(/[\r\n\t]+/g, ' ')
      .replace(/\s{2,}/g, ' ')
      .trim()
      .slice(0, 95);
    const lower = cleaned.toLowerCase();
    // If client already sent a rich device+browser string (not generic), keep it
    if (
      cleaned.length > 8 &&
      lower !== 'mobile' &&
      lower !== 'desktop' &&
      cleaned !== 'موبایل' &&
      cleaned !== 'دسکتاپ'
    ) {
      return cleaned;
    }
  }

  const ua = String(userAgent || '');
  if (ua) {
    const browser = detectBrowserFaFromUa(ua);
    if (/iPhone/i.test(ua)) {
      const m = ua.match(/OS (\d+)[._](\d+)/i);
      const ver = m ? ` (iOS ${m[1]})` : '';
      return `موبایل آیفون${ver} با مرورگر ${browser}`;
    }
    if (/iPad/i.test(ua)) {
      const m = ua.match(/OS (\d+)[._](\d+)/i);
      const ver = m ? ` (iPadOS ${m[1]})` : '';
      return `تبلت آیپد${ver} با مرورگر ${browser}`;
    }
    if (/Android/i.test(ua)) {
      const verMatch = ua.match(/Android\s+([\d.]+)/i);
      const ver = verMatch ? ` (اندروید ${verMatch[1].split('.')[0]})` : '';
      const modelMatch = ua.match(/Android[^;]*;\s*([^;)]+?)(?:\s+Build\/|\))/i);
      const rawModel = modelMatch?.[1]?.trim() || '';
      const modelLabel = rawModel && rawModel !== 'K' && rawModel.length > 1 ? ` ${rawModel.slice(0, 28)}` : ' اندروید';
      const prefix = /Mobile/i.test(ua) ? 'موبایل' : 'تبلت';
      return `${prefix}${modelLabel}${modelLabel === ' اندروید' ? ver.replace(/[()]/g, '').replace('اندروید', '') : ver} با مرورگر ${browser}`.replace(/\s{2,}/g, ' ');
    }
    if (/Windows/i.test(ua)) {
      return `دسکتاپ ویندوز با مرورگر ${browser}`;
    }
    if (/Macintosh|Mac OS X/i.test(ua)) {
      return `دسکتاپ مک (macOS) با مرورگر ${browser}`;
    }
    if (/Linux/i.test(ua)) {
      return `دسکتاپ لینوکس با مرورگر ${browser}`;
    }
    const isMobile = /mobile|blackberry|iemobile|opera mini|windows phone/i.test(ua);
    return `${isMobile ? 'موبایل' : 'دسکتاپ'} با مرورگر ${browser}`;
  }

  if (clientReported) {
    const s = String(clientReported).trim();
    if (s.includes('موبایل') || s.toLowerCase() === 'mobile') return 'موبایل';
    if (s.includes('دسکتاپ') || s.toLowerCase() === 'desktop') return 'دسکتاپ';
  }
  return 'دسکتاپ';
}

function resolveUserTimeAndDate(clientTime?: string, clientDate?: string): { time: string; date: string } {
  const userNow = new Date();
  const defaultTehranTime = userNow.toLocaleTimeString('fa-IR', {
    timeZone: 'Asia/Tehran',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  });
  const defaultTehranDate = userNow.toLocaleDateString('fa-IR', {
    timeZone: 'Asia/Tehran',
  });

  return {
    time: (clientTime || '').trim() || defaultTehranTime,
    date: (clientDate || '').trim() || defaultTehranDate,
  };
}

function dispatchLoginSms(
  req: Request,
  info: {
    fullName: string;
    phone?: string;
    username?: string;
    tenantId?: string | number | null;
  }
) {
  if (!projectSettingsData.login_pattern) return;

  const fullName = (info.fullName || 'همکار گرامی').trim();
  const uPhone = (info.phone || '').trim();
  const parts = fullName.split(' ');
  const fName = parts[0] || 'همکار';
  const lName = parts.length > 1 ? parts.slice(1).join(' ') : 'گرامی';

  const detectedDevice = detectDeviceType(
    req.headers['user-agent'] as string,
    req.body?.device || req.body?.client_device
  );
  const { time: finalTime, date: finalDate } = resolveUserTimeAndDate(
    req.body?.client_time || req.body?.time,
    req.body?.client_date || req.body?.date
  );

  const loginVars = {
    name: fullName,
    fullName: fullName,
    user_name: fullName,
    personnel_name: fullName,
    family: lName,
    first_name: fName,
    mobile: uPhone || 'نامشخص',
    phone: uPhone || 'نامشخص',
    date: finalDate,
    time: finalTime,
    client_date: finalDate,
    client_time: finalTime,
    ip: (req.headers['x-forwarded-for'] as string) || req.ip || '127.0.0.1',
    device: detectedDevice,
    client_device: detectedDevice,
    device_type: detectedDevice,
    username: info.username || fullName,
  };

  queueMicrotask(() => {
    if (uPhone) {
      sendIppanelSmsPattern(uPhone, projectSettingsData.login_pattern, loginVars).catch((e) =>
        console.warn('Login SMS pattern send to user warning:', e.message)
      );
    }

    sendTenantAdminsSmsPattern(
      info.tenantId || 'default',
      projectSettingsData.login_pattern,
      loginVars,
      { excludePhones: [uPhone] }
    ).catch((e) => console.warn('Login SMS pattern send to admin warning:', e.message));
  });
}

router.get('/assets/:id', handleAssetProxy);
router.get('/api/assets/:id', handleAssetProxy);

router.post('/register', async (req: Request, res: Response) => {
  const { email, password, name, phone, first_name, last_name } = req.body;

  if (!email || !password) {
    return res.status(400).json({ error: 'ایمیل و کلمه عبور الزامی هستند.' });
  }

  if (String(password).length < 6) {
    return res.status(400).json({ error: 'کلمه عبور باید حداقل ۶ کاراکتر باشد.' });
  }

  const cleanEmail = String(email).trim().toLowerCase();
  const fullName =
    (name || `${first_name || ''} ${last_name || ''}`).trim() || cleanEmail.split('@')[0];
  const fName = (first_name || fullName.split(' ')[0] || 'کاربر').trim();
  const lName = (last_name || fullName.split(' ').slice(1).join(' ') || 'جدید').trim();
  const cleanPhone = (phone || '').trim();

  if (directusUrl && directusAdminToken && !isDirectusCircuitOpen()) {
    try {
      const existingRes = await directusFetch(
        `/users?filter[email][_eq]=${encodeURIComponent(cleanEmail)}`
      );
      if (existingRes && Array.isArray(existingRes.data) && existingRes.data.length > 0) {
        return res.status(400).json({ error: 'این ایمیل قبلاً در سامانه ثبت شده است. لطفاً وارد شوید.' });
      }

      const newUserPayload = {
        email: cleanEmail,
        password: String(password),
        first_name: fName,
        last_name: lName,
        role: DIRECTUS_STAFF_ROLE_ID,
        status: 'active',
      };

      const createdUserRes = await directusFetch('/users', {
        method: 'POST',
        body: JSON.stringify(newUserPayload),
      });
      const createdUser = createdUserRes.data;

      const cleanUsername = String(req.body.username || '').trim() || cleanEmail.split('@')[0];
      const personnelId = crypto.randomUUID();
      const personnelPayload = {
        id: personnelId,
        name: fullName,
        username: cleanUsername,
        email: cleanEmail,
        phone: cleanPhone,
        role: 'marketer',
        status: 'active',
        user_id: createdUser.id,
      };

      await directusFetch('/items/personnel', {
        method: 'POST',
        body: JSON.stringify(personnelPayload),
      }).catch(async () => {
        const existP = await directusFetch(
          `/items/personnel?filter[email][_eq]=${encodeURIComponent(cleanEmail)}`
        ).catch(() => null);
        if (existP?.data && Array.isArray(existP.data) && existP.data.length > 0) {
          await directusFetch(`/items/personnel/${existP.data[0].id}`, {
            method: 'PATCH',
            body: JSON.stringify({ user_id: createdUser.id }),
          }).catch(() => {});
        }
      });

      const pObj = {
        id: personnelId,
        name: fullName,
        username: cleanUsername,
        role: 'marketer',
        email: cleanEmail,
        phone: cleanPhone,
        status: 'active',
        active: true,
        user_id: createdUser.id,
      };
      personnelData.push(pObj);

      return res.status(201).json({
        success: true,
        message: 'ثبت‌نام با موفقیت انجام شد. اکنون می‌توانید وارد حساب خود شوید.',
        user: {
          id: createdUser.id,
          email: createdUser.email,
          first_name: createdUser.first_name,
          last_name: createdUser.last_name,
        },
        personnel: pObj,
      });
    } catch (err: any) {
      return res.status(400).json({
        error: `خطا در ثبت‌نام کاربر در پایگاه داده: ${err.message || 'مشکل در برقراری ارتباط'}`,
      });
    }
  }

  const existingLocal = personnelData.find((p) => p.email?.toLowerCase() === cleanEmail);
  if (existingLocal) {
    return res.status(400).json({ error: 'این ایمیل قبلاً ثبت شده است.' });
  }

  const newId = 'p-' + Date.now();
  const cleanUsername = String(req.body.username || '').trim() || cleanEmail.split('@')[0];
  const newP = {
    id: newId,
    name: fullName,
    username: cleanUsername,
    role: 'marketer',
    email: cleanEmail,
    phone: cleanPhone,
    status: 'active',
    active: true,
  };
  personnelData.push(newP);

  res.status(201).json({
    success: true,
    message: 'ثبت‌نام با موفقیت انجام شد.',
    user: { id: newId, email: cleanEmail, name: fullName },
    personnel: newP,
  });
});

router.post('/login', async (req: Request, res: Response) => {
  const { email, username, phone, password } = req.body;
  const rawIdentifier = (email || username || phone || '').trim();

  if (!rawIdentifier || !password) {
    return res.status(400).json({ error: 'ایمیل/نام کاربری/شماره موبایل و کلمه عبور الزامی است.' });
  }

  const cleanIdentifier = rawIdentifier.toLowerCase();

  if (directusUrl && directusAdminToken && !isDirectusCircuitOpen()) {
    try {
      let directusUserEmail = cleanIdentifier;

      if (!cleanIdentifier.includes('@')) {
        const cleanDigits = rawIdentifier.replace(/\D/g, '');
        let pRes = await directusFetch(
          `/items/personnel?filter[_or][0][username][_ieq]=${encodeURIComponent(
            rawIdentifier
          )}&filter[_or][1][phone][_ieq]=${encodeURIComponent(rawIdentifier)}${
            cleanDigits.length >= 7 ? `&filter[_or][2][phone][_icontains]=${encodeURIComponent(cleanDigits)}` : ''
          }&limit=1`
        ).catch(() => null);

        if (!pRes?.data || !Array.isArray(pRes.data) || pRes.data.length === 0) {
          pRes = await directusFetch(
            `/items/personnel?filter[_or][0][username][_ieq]=${encodeURIComponent(
              cleanIdentifier
            )}&filter[_or][1][phone][_ieq]=${encodeURIComponent(cleanIdentifier)}&limit=1`
          ).catch(() => null);
        }

        if (pRes?.data && Array.isArray(pRes.data) && pRes.data.length > 0) {
          const foundPersonnel = pRes.data[0];
          if (foundPersonnel.email && foundPersonnel.email.trim()) {
            directusUserEmail = foundPersonnel.email.toLowerCase().trim();
          }
        }
      }

      const loginRes = await directusFetch('/auth/login', {
        method: 'POST',
        body: JSON.stringify({ email: directusUserEmail, password }),
      });

      if (loginRes?.data?.access_token) {
        const accessToken = loginRes.data.access_token;
        setLatestAccessToken(accessToken);

        const meRes = await directusFetch(
          '/users/me?fields=id,email,first_name,last_name,role.id,role.name,role.admin_access,avatar.*',
          {
            headers: { Authorization: `Bearer ${accessToken}` },
          }
        );

        const meUser = meRes.data;
        let roleId = '';
        let isDirectusAdmin = false;

        if (typeof meUser.role === 'object' && meUser.role !== null) {
          roleId = String(meUser.role.id || '');
          isDirectusAdmin = Boolean(meUser.role.admin_access === true);
        } else if (typeof meUser.role === 'string') {
          roleId = meUser.role;
          try {
            const roleRes = await directusFetch(
              `/roles/${encodeURIComponent(roleId)}?fields=id,name,admin_access`
            );
            isDirectusAdmin = Boolean(roleRes?.data?.admin_access === true);
          } catch {}
        }

        let pRes = await directusFetch(
          `/items/personnel?filter[user_id][_eq]=${encodeURIComponent(meUser.id)}`
        ).catch(() => null);

        if (!pRes?.data || !Array.isArray(pRes.data) || pRes.data.length === 0) {
          pRes = await directusFetch(
            `/items/personnel?filter[email][_ieq]=${encodeURIComponent(meUser.email)}`
          ).catch(() => null);
        }

        let pItem = pRes?.data?.[0] || null;

        if (pItem) {
          if (!pItem.user_id || pItem.user_id !== meUser.id) {
            pItem.user_id = meUser.id;
            await directusFetch(`/items/personnel/${pItem.id}`, {
              method: 'PATCH',
              body: JSON.stringify({ user_id: meUser.id }),
            }).catch(() => {});
          }
          const pIdx = personnelData.findIndex(
            (p) =>
              String(p.id) === String(pItem.id) ||
              (p.email && p.email.toLowerCase() === meUser.email.toLowerCase())
          );
          if (pIdx >= 0) {
            personnelData[pIdx] = { ...personnelData[pIdx], ...pItem, user_id: meUser.id };
          } else {
            personnelData.push({ ...pItem, user_id: meUser.id });
          }
        }

        if (!pItem) {
          const cleanPName =
            `${meUser.first_name || ''} ${meUser.last_name || ''}`.trim() || meUser.email;
          const newPId = crypto.randomUUID();
          const newPersonnelPayload = {
            id: newPId,
            name: cleanPName,
            username: meUser.email.split('@')[0],
            email: meUser.email,
            phone: '',
            role: isDirectusAdmin ? 'admin' : 'marketer',
            status: 'active',
            user_id: meUser.id,
          };

          const createdPRes = await directusFetch('/items/personnel', {
            method: 'POST',
            body: JSON.stringify(newPersonnelPayload),
          }).catch(() => null);

          pItem = createdPRes?.data || newPersonnelPayload;
          personnelData.push(pItem);
        }

        pItem = enrichPersonnel(pItem);

        // Block login if personnel account is inactive
        if (pItem && (pItem.status === 'inactive' || pItem.active === false)) {
          return res.status(403).json({
            error: 'ACCOUNT_INACTIVE',
            message: 'حساب کاربری شما توسط مدیریت غیرفعال شده است و امکان ورود به سامانه را ندارید. لطفاً با مدیر سیستم تماس بگیرید.',
          });
        }

        // Strict personnel-based role determination: the role defined in the personnel collection is the single source of truth
        const isSuperAdmin = Boolean(isSuperAdminPersonnel(pItem) || (!pItem && isDirectusAdmin));
        const isAdmin = Boolean(
          isSuperAdmin ||
            (pItem
              ? (pItem.role === 'admin' || pItem.role === 'sales_manager' || pItem.is_tenant_owner === true)
              : isDirectusAdmin)
        );
        const appRole = isSuperAdmin
          ? 'super_admin'
          : pItem
          ? pItem.role
          : (isAdmin ? 'admin' : 'marketer');

        const allowedTenantIds = resolveUserAllowedTenantIds({
          personnel: pItem,
          userId: meUser.id,
          userEmail: meUser.email,
          isSuperAdmin,
        });

        registerVerifiedSession(accessToken, {
          userId: String(meUser.id),
          personnelId: String(pItem?.id || meUser.id),
          email: String(meUser.email || ''),
          roleId,
          isDirectusAdmin,
        });

        let avatarUrl = formatAvatarUrl(meUser.avatar || pItem?.avatar);
        if (pItem && avatarUrl) {
          pItem.avatar = avatarUrl;
        }
        if (pItem) {
          pItem.is_super_admin = isSuperAdmin;
          pItem.allowed_tenant_ids = allowedTenantIds;
        }

        const fullName =
          pItem?.name ||
          `${meUser.first_name || ''} ${meUser.last_name || ''}`.trim() ||
          meUser.email;
        const todayWorkdayKey = getTehranWorkdayKey();
        const checkinKey = buildDailyCheckinKey(pItem?.id, meUser.id, meUser.email);
        if (checkinKey) {
          markCheckedInForWorkday(checkinKey, todayWorkdayKey);
        }

        // Manual login always sends the login notification SMS (even if re-logging in on the same workday)
        dispatchLoginSms(req, {
          fullName,
          phone: pItem?.phone || '',
          username: pItem?.username || meUser.email,
          tenantId: pItem?.tenant_id || 'default',
        });

        return res.json({
          success: true,
          access_token: accessToken,
          refresh_token: loginRes.data.refresh_token,
          workday_key: todayWorkdayKey,
          user: {
            id: meUser.id,
            email: meUser.email,
            name: `${meUser.first_name || ''} ${meUser.last_name || ''}`.trim() || meUser.email,
            role_id: roleId,
            avatar: avatarUrl,
            is_admin: isAdmin,
            is_super_admin: isSuperAdmin,
            is_tenant_owner: Boolean(pItem?.is_tenant_owner),
            app_role: appRole,
            tenant_id: pItem?.tenant_id || allowedTenantIds[0] || '1',
            allowed_tenant_ids: allowedTenantIds,
          },
          personnel_id: pItem?.id,
          personnel: pItem,
        });
      }
    } catch (err: any) {
      if (err.message !== 'DIRECTUS_UNREACHABLE_FALLBACK' && err.name !== 'AbortError' && !err.message?.includes('aborted')) {
        console.warn('Directus auth notice:', err.message);
      }
    }
  }

  const cleanDigits = cleanIdentifier.replace(/\D/g, '');

  const found = personnelData.find((p) => {
    if (!p) return false;
    const pEmail = p.email ? String(p.email).trim().toLowerCase() : '';
    const pUsername = p.username ? String(p.username).trim().toLowerCase() : '';
    const pPhone = p.phone ? String(p.phone).trim() : '';
    const pPhoneDigits = pPhone.replace(/\D/g, '');

    if (cleanIdentifier && pEmail && pEmail === cleanIdentifier) return true;
    if (cleanIdentifier && pUsername && pUsername === cleanIdentifier) return true;
    if (cleanDigits && cleanDigits.length >= 7 && pPhoneDigits && pPhoneDigits === cleanDigits) return true;
    if (cleanIdentifier && pPhone && pPhone.replace(/[\s\-_()]/g, '').toLowerCase() === cleanIdentifier.replace(/[\s\-_()]/g, '')) return true;

    return false;
  });

  if (found) {
    if (found.status === 'inactive' || found.active === false) {
      return res.status(403).json({
        error: 'ACCOUNT_INACTIVE',
        message: 'حساب کاربری شما توسط مدیریت غیرفعال شده است و امکان ورود به سامانه را ندارید. لطفاً با مدیر سیستم تماس بگیرید.',
      });
    }

    const todayWorkdayKey = getTehranWorkdayKey();
    const checkinKey = buildDailyCheckinKey(found.id, found.user_id || found.id, found.email);
    if (checkinKey) {
      markCheckedInForWorkday(checkinKey, todayWorkdayKey);
    }

    // Manual login always sends the login notification SMS
    dispatchLoginSms(req, {
      fullName: found.name || found.email,
      phone: found.phone || '',
      username: found.username || found.email,
      tenantId: found.tenant_id || 'default',
    });

    let fallbackAvatarUrl: string | undefined = undefined;
    if (directusUrl && directusAdminToken && !isDirectusCircuitOpen()) {
      try {
        let uData: any = null;
        if (found.user_id && !String(found.user_id).startsWith('p-')) {
          const uRes = await directusFetch(`/users/${found.user_id}?fields=id,email,avatar`).catch(() => null);
          if (uRes?.data) uData = uRes.data;
        }
        if (!uData && found.email) {
          const uRes = await directusFetch(
            `/users?filter[email][_eq]=${encodeURIComponent(found.email.toLowerCase().trim())}&fields=id,email,avatar&limit=1`
          ).catch(() => null);
          if (uRes?.data?.[0]) uData = uRes.data[0];
        }
        if (uData?.avatar) {
          fallbackAvatarUrl = formatAvatarUrl(uData.avatar);
        }
      } catch {}
    }
    if (!fallbackAvatarUrl && found.avatar) {
      fallbackAvatarUrl = formatAvatarUrl(found.avatar);
    }
    if (fallbackAvatarUrl) {
      found.avatar = fallbackAvatarUrl;
    }

    const enrichedFound = enrichPersonnel(found);
    const localSuperAdmin = isSuperAdminPersonnel(enrichedFound);
    const localAllowedTenants = resolveUserAllowedTenantIds({
      personnel: enrichedFound,
      userId: enrichedFound.user_id || enrichedFound.id,
      userEmail: enrichedFound.email,
      isSuperAdmin: localSuperAdmin,
    });
    const localToken = 'local-token-' + enrichedFound.id;
    registerVerifiedSession(localToken, {
      userId: String(enrichedFound.user_id || enrichedFound.id),
      personnelId: String(enrichedFound.id),
      email: String(enrichedFound.email || ''),
      roleId: localSuperAdmin ? DIRECTUS_ADMIN_ROLE_ID : DIRECTUS_STAFF_ROLE_ID,
      isDirectusAdmin: localSuperAdmin,
    });
    enrichedFound.is_super_admin = localSuperAdmin;
    enrichedFound.allowed_tenant_ids = localAllowedTenants;

    return res.json({
      success: true,
      access_token: localToken,
      workday_key: todayWorkdayKey,
      user: {
        id: enrichedFound.id,
        email: enrichedFound.email,
        username: enrichedFound.username,
        name: enrichedFound.name,
        role_id: localSuperAdmin ? DIRECTUS_ADMIN_ROLE_ID : DIRECTUS_STAFF_ROLE_ID,
        avatar: fallbackAvatarUrl || enrichedFound.avatar,
        is_admin: localSuperAdmin || enrichedFound.role === 'admin' || enrichedFound.is_tenant_owner === true,
        is_super_admin: localSuperAdmin,
        is_tenant_owner: Boolean(enrichedFound.is_tenant_owner),
        app_role: localSuperAdmin ? 'super_admin' : enrichedFound.role,
        tenant_id: enrichedFound.tenant_id || localAllowedTenants[0] || '1',
        allowed_tenant_ids: localAllowedTenants,
      },
      personnel: enrichedFound,
    });
  }

  res.status(401).json({ error: 'کاربری با این مشخصات یافت نشد.' });
});

router.post('/daily-checkin', async (req: Request, res: Response) => {
  const { userId, personnelId, userName, userEmail, isSessionRevoked, isInactive, isAuthenticated } =
    getRequestUser(req);

  if (isInactive) {
    return res.status(403).json({
      error: 'ACCOUNT_INACTIVE',
      message: 'حساب کاربری شما توسط مدیریت غیرفعال شده است و امکان استفاده از سامانه را ندارید.',
    });
  }

  if (isSessionRevoked || !isAuthenticated || (!userId && !personnelId && !userEmail)) {
    return res.status(401).json({
      error: 'ALL_SESSIONS_REVOKED',
      message: 'نشست کاری شما معتبر نیست. لطفاً مجدداً وارد شوید.',
    });
  }

  let pItem: any = null;

  if (directusUrl && directusAdminToken && !isDirectusCircuitOpen() && personnelId) {
    try {
      const pRes = await directusFetch(`/items/personnel/${personnelId}`).catch(() => null);
      if (pRes?.data) pItem = pRes.data;
    } catch {}
  }

  if (!pItem) {
    pItem = personnelData.find((p) => {
      if (!p) return false;
      const pId = p.id ? String(p.id).trim().toLowerCase() : '';
      const pUserId = p.user_id ? String(p.user_id).trim().toLowerCase() : '';
      const pEmail = p.email ? String(p.email).trim().toLowerCase() : '';

      const cleanPId = personnelId ? String(personnelId).trim().toLowerCase() : '';
      const cleanUId = userId ? String(userId).trim().toLowerCase() : '';
      const cleanUEmail = userEmail ? String(userEmail).trim().toLowerCase() : '';

      if (cleanPId && pId && pId === cleanPId) return true;
      if (cleanUId && pUserId && pUserId === cleanUId) return true;
      if (cleanUId && pId && pId === cleanUId) return true;
      if (cleanUEmail && pEmail && pEmail === cleanUEmail) return true;
      return false;
    });
  }

  if (pItem && (pItem.status === 'inactive' || pItem.active === false)) {
    return res.status(403).json({
      error: 'ACCOUNT_INACTIVE',
      message: 'حساب کاربری شما توسط مدیریت غیرفعال شده است و امکان استفاده از سامانه را ندارید.',
    });
  }

  const todayWorkdayKey = getTehranWorkdayKey();
  const checkinKey = buildDailyCheckinKey(pItem?.id || personnelId, userId, pItem?.email || userEmail);
  const lockKey = `${checkinKey}:${todayWorkdayKey}`;

  if (!checkinKey) {
    return res.json({
      success: true,
      sms_sent: false,
      already_checked_in: true,
      workday_key: todayWorkdayKey,
    });
  }

  if (hasCheckedInForWorkday(checkinKey, todayWorkdayKey) || inFlightDailyCheckinKeys.has(lockKey)) {
    return res.json({
      success: true,
      sms_sent: false,
      already_checked_in: true,
      workday_key: todayWorkdayKey,
    });
  }

  inFlightDailyCheckinKeys.add(lockKey);
  try {
    markCheckedInForWorkday(checkinKey, todayWorkdayKey);

    const fullName = pItem?.name || userName || userEmail || 'همکار گرامی';
    const hasPattern = Boolean(projectSettingsData.login_pattern);

    dispatchLoginSms(req, {
      fullName,
      phone: pItem?.phone || '',
      username: pItem?.username || userEmail || fullName,
      tenantId: pItem?.tenant_id || 'default',
    });

    return res.json({
      success: true,
      sms_sent: hasPattern,
      already_checked_in: false,
      workday_key: todayWorkdayKey,
    });
  } finally {
    inFlightDailyCheckinKeys.delete(lockKey);
  }
});

router.get('/me', async (req: Request, res: Response) => {
  const { userId, personnelId, userRole, isAdmin, userName, userEmail, isSessionRevoked, isInactive } =
    getRequestUser(req);
  if (isInactive) {
    return res.status(403).json({
      error: 'ACCOUNT_INACTIVE',
      message: 'حساب کاربری شما توسط مدیریت غیرفعال شده است و امکان استفاده از سامانه را ندارید.',
    });
  }
  if (isSessionRevoked || (!userId && !personnelId && !userEmail)) {
    return res.status(401).json({
      error: 'ALL_SESSIONS_REVOKED',
      message:
        'نشست‌های کاری تمامی کاربران توسط مدیریت لغو شده است. لطفاً مجدداً وارد شوید.',
    });
  }

  let avatarUrl: string | undefined = undefined;
  let pItem: any = null;
  let isDirectusAdmin = false;

  // 1. First fetch personnel record if personnelId is provided
  if (directusUrl && directusAdminToken && !isDirectusCircuitOpen()) {
    try {
      if (personnelId) {
        const pRes = await directusFetch(`/items/personnel/${personnelId}`).catch(() => null);
        if (pRes?.data) pItem = pRes.data;
      }
    } catch {}
  }

  // 2. Fallback to local in-memory personnel if not found yet
  if (!pItem) {
    pItem = personnelData.find((p) => {
      if (!p) return false;
      const pId = p.id ? String(p.id).trim().toLowerCase() : '';
      const pUserId = p.user_id ? String(p.user_id).trim().toLowerCase() : '';
      const pEmail = p.email ? String(p.email).trim().toLowerCase() : '';

      const cleanPId = personnelId ? String(personnelId).trim().toLowerCase() : '';
      const cleanUId = userId ? String(userId).trim().toLowerCase() : '';
      const cleanUEmail = userEmail ? String(userEmail).trim().toLowerCase() : '';

      if (cleanPId && pId && pId === cleanPId) return true;
      if (cleanUId && pUserId && pUserId === cleanUId) return true;
      if (cleanUId && pId && pId === cleanUId) return true;
      if (cleanUEmail && pEmail && pEmail === cleanUEmail) return true;

      return false;
    });
  }

  // 3. Query directus_users to resolve avatar and user details
  if (directusUrl && !isDirectusCircuitOpen()) {
    try {
      let directusUser: any = null;

      // Try current user endpoint if Authorization token is a real Directus token (never internal imp_ tokens)
      const authHeaderStr = String(req.headers['authorization'] || '');
      const rawBearerInMe = authHeaderStr.replace(/^Bearer\s+/i, '').trim();
      if (authHeaderStr && rawBearerInMe && !rawBearerInMe.startsWith('imp_')) {
        const meRes = await directusFetch(
          '/users/me?fields=id,email,avatar.*,first_name,last_name,role.id,role.name,role.admin_access',
          { headers: { Authorization: authHeaderStr } }
        ).catch(() => null);
        if (meRes?.data?.id) directusUser = meRes.data;
      }

      // Try userId if it's a UUID (not starting with 'p-')
      if (!directusUser && userId && !String(userId).startsWith('p-')) {
        const uRes = await directusFetch(
          `/users/${userId}?fields=id,email,avatar.*,first_name,last_name,role.id,role.name,role.admin_access`
        ).catch(() => null);
        if (uRes?.data?.id) directusUser = uRes.data;
      }

      // Try pItem.user_id if not found yet
      if (!directusUser && pItem?.user_id && !String(pItem.user_id).startsWith('p-')) {
        const uRes = await directusFetch(
          `/users/${pItem.user_id}?fields=id,email,avatar.*,first_name,last_name,role.id,role.name,role.admin_access`
        ).catch(() => null);
        if (uRes?.data?.id) directusUser = uRes.data;
      }

      // Try by email or username (userEmail or pItem.email or pItem.username)
      const targetEmail = (userEmail || pItem?.email || '').toLowerCase().trim();
      const targetUsername = (pItem?.username || '').toLowerCase().trim();
      if (!directusUser && (targetEmail || targetUsername)) {
        let filterQuery = '';
        if (targetEmail && targetUsername) {
          filterQuery = `filter[_or][0][email][_ieq]=${encodeURIComponent(targetEmail)}&filter[_or][1][username][_ieq]=${encodeURIComponent(targetUsername)}`;
        } else if (targetEmail) {
          filterQuery = `filter[email][_ieq]=${encodeURIComponent(targetEmail)}`;
        } else if (targetUsername) {
          filterQuery = `filter[username][_ieq]=${encodeURIComponent(targetUsername)}`;
        }
        const uRes = await directusFetch(
          `/users?${filterQuery}&fields=id,email,avatar.*,first_name,last_name,role.id,role.name,role.admin_access&limit=1`
        ).catch(() => null);
        if (uRes?.data?.[0]?.id) directusUser = uRes.data[0];
      }

      if (directusUser) {
        if (directusUser.avatar) {
          avatarUrl = formatAvatarUrl(directusUser.avatar);
        }
        if (directusUser.role?.admin_access === true) {
          isDirectusAdmin = true;
        }
      }
    } catch (e: any) {
      console.warn('Directus user query error in /me:', e?.message);
    }
  }

  if (pItem) {
    pItem = enrichPersonnel(pItem);
    const pImg = formatAvatarUrl(pItem.profile_image);
    if (pImg) {
      avatarUrl = pImg;
      pItem.profile_image = pImg;
      pItem.avatar = pImg;
    } else if (avatarUrl) {
      pItem.profile_image = avatarUrl;
      pItem.avatar = avatarUrl;
    } else if (pItem.avatar) {
      avatarUrl = formatAvatarUrl(pItem.avatar);
      pItem.profile_image = avatarUrl;
      pItem.avatar = avatarUrl;
    }
  }

  const effectiveIsSuperAdmin = Boolean(
    isSuperAdminPersonnel(pItem) || (!pItem && isDirectusAdmin)
  );
  const effectiveIsAdmin = Boolean(
    effectiveIsSuperAdmin ||
      (pItem
        ? (pItem.role === 'admin' || pItem.role === 'sales_manager' || pItem.is_tenant_owner === true)
        : isDirectusAdmin)
  );
  const effectiveRole = effectiveIsSuperAdmin
    ? 'super_admin'
    : pItem
    ? pItem.role
    : (effectiveIsAdmin ? 'admin' : 'marketer');

  const allowedTenantIds = resolveUserAllowedTenantIds({
    personnel: pItem,
    userId,
    userEmail,
    isSuperAdmin: effectiveIsSuperAdmin,
  });

  if (pItem) {
    pItem.is_super_admin = effectiveIsSuperAdmin;
    pItem.allowed_tenant_ids = allowedTenantIds;
  }

  const reqAuthHeader = (req.headers['authorization'] as string) || '';
  const bearerToken = reqAuthHeader.replace(/^Bearer\s+/i, '').trim();
  const existingVerifiedSession = bearerToken ? getVerifiedSession(bearerToken) : null;
  if (bearerToken && (userId || pItem?.id) && !existingVerifiedSession?.impersonatedBy) {
    registerVerifiedSession(bearerToken, {
      userId: String(userId || pItem?.user_id || pItem?.id || ''),
      personnelId: String(pItem?.id || personnelId || userId || ''),
      email: String(userEmail || pItem?.email || ''),
      roleId: existingVerifiedSession?.roleId || '',
      isDirectusAdmin,
    });
  }

  res.json({
    user: {
      id: userId || personnelId,
      name: userName || pItem?.name || 'کاربر سامانه',
      email: userEmail || pItem?.email,
      avatar: avatarUrl,
      is_admin: effectiveIsAdmin,
      is_super_admin: effectiveIsSuperAdmin,
      is_tenant_owner: Boolean(pItem?.is_tenant_owner),
      app_role: effectiveRole,
      tenant_id: pItem?.tenant_id || allowedTenantIds[0] || '1',
      allowed_tenant_ids: allowedTenantIds,
    },
    personnel_id: personnelId || pItem?.id,
    personnel: pItem,
    impersonation: existingVerifiedSession?.impersonatedBy
      ? {
          active: true,
          admin_name: existingVerifiedSession.impersonatedBy.adminName,
          admin_id: existingVerifiedSession.impersonatedBy.adminPersonnelId,
        }
      : undefined,
  });
});

router.post('/change-password', async (req: Request, res: Response) => {
  const reqAuth = (req.headers['authorization'] as string) || '';
  const bearerToken = reqAuth.replace(/^Bearer\s+/i, '').trim();
  const activeSession = bearerToken ? getVerifiedSession(bearerToken) : null;
  if (activeSession?.impersonatedBy) {
    return res.status(403).json({
      error: 'IMPERSONATION_RESTRICTED',
      message: 'در حالت مشاهده پنل همکار امکان تغییر رمز عبور وجود ندارد.',
    });
  }

  const { current_password, new_password } = req.body;
  const { userId, personnelId, userEmail } = getRequestUser(req);

  if (!new_password || String(new_password).trim().length < 6) {
    return res.status(400).json({ error: 'رمز عبور جدید باید حداقل ۶ کاراکتر باشد.' });
  }

  if (directusUrl && directusAdminToken && !isDirectusCircuitOpen()) {
    try {
      let targetDirectusUserId: string | null = null;

      if (userId && !String(userId).startsWith('p-')) {
        targetDirectusUserId = String(userId);
      }

      if (!targetDirectusUserId && (personnelId || userEmail)) {
        const pMatch = personnelData.find(
          (p) =>
            (personnelId && String(p.id).toLowerCase() === String(personnelId).toLowerCase()) ||
            (userEmail && p.email && p.email.toLowerCase() === userEmail.toLowerCase())
        );
        if (pMatch?.user_id) {
          targetDirectusUserId = String(pMatch.user_id);
        }
      }

      if (!targetDirectusUserId && userEmail) {
        const uRes = await directusFetch(
          `/users?filter[email][_eq]=${encodeURIComponent(userEmail.toLowerCase())}`
        ).catch(() => null);
        if (uRes?.data && uRes.data.length > 0) {
          targetDirectusUserId = String(uRes.data[0].id);
        }
      }

      if (targetDirectusUserId) {
        await directusFetch(`/users/${targetDirectusUserId}`, {
          method: 'PATCH',
          body: JSON.stringify({ password: String(new_password).trim() }),
        });
        return res.json({ success: true, message: 'رمز عبور با موفقیت تغییر یافت.' });
      }
    } catch (err: any) {
      console.warn('Change password Directus warning:', err.message);
    }
  }

  res.json({ success: true, message: 'رمز عبور با موفقیت تغییر یافت.' });
});

router.post('/logout', async (req: Request, res: Response) => {
  const reqAuth = (req.headers['authorization'] as string) || '';
  const bearerToken = reqAuth.replace(/^Bearer\s+/i, '').trim();
  if (bearerToken) {
    const existing = getVerifiedSession(bearerToken);
    if (existing?.impersonatedBy?.originalToken) {
      clearVerifiedSession(existing.impersonatedBy.originalToken);
      revokeSessionToken(existing.impersonatedBy.originalToken);
    }
    clearVerifiedSession(bearerToken);
    revokeSessionToken(bearerToken);
  }
  return res.json({
    success: true,
    message: 'نشست کاربری شما با موفقیت بسته شد.',
  });
});

// ---------------------------------------------------------------------------
// SECURE ADMIN-TO-COLLEAGUE IMPERSONATION & RETURN TO ADMIN PANEL
// ---------------------------------------------------------------------------
const IMPERSONATION_TTL_MS = 2 * 60 * 60 * 1000; // 2 hours

async function buildAuthPayloadForPersonnel(targetRaw: any) {
  let pItem = enrichPersonnel({ ...targetRaw });
  let avatarUrl = formatAvatarUrl(pItem.profile_image || pItem.avatar);
  if (avatarUrl) {
    pItem.profile_image = avatarUrl;
    pItem.avatar = avatarUrl;
  }

  const effectiveIsSuperAdmin = isSuperAdminPersonnel(pItem);
  const effectiveIsAdmin = Boolean(
    effectiveIsSuperAdmin ||
      pItem.role === 'admin' ||
      pItem.role === 'sales_manager' ||
      pItem.is_tenant_owner === true
  );
  const effectiveRole = effectiveIsSuperAdmin ? 'super_admin' : pItem.role || 'marketer';

  const allowedTenantIds = resolveUserAllowedTenantIds({
    personnel: pItem,
    userId: pItem.user_id || pItem.id,
    userEmail: pItem.email,
    isSuperAdmin: effectiveIsSuperAdmin,
  });

  pItem.is_super_admin = effectiveIsSuperAdmin;
  pItem.allowed_tenant_ids = allowedTenantIds;

  return {
    user: {
      id: String(pItem.user_id || pItem.id),
      name: pItem.name || 'کاربر سامانه',
      email: pItem.email || '',
      username: pItem.username,
      avatar: avatarUrl,
      is_admin: effectiveIsAdmin,
      is_super_admin: effectiveIsSuperAdmin,
      is_tenant_owner: Boolean(pItem.is_tenant_owner),
      app_role: effectiveRole,
      tenant_id: pItem.tenant_id || allowedTenantIds[0] || '1',
      allowed_tenant_ids: allowedTenantIds,
    },
    personnel: pItem,
  };
}

router.post('/impersonate', async (req: Request, res: Response) => {
  const reqAuth = (req.headers['authorization'] as string) || '';
  const callerBearer = reqAuth.replace(/^Bearer\s+/i, '').trim();
  const callerVerified = callerBearer ? getVerifiedSession(callerBearer) : null;

  // Prevent chaining impersonations (must return to admin panel first)
  if (callerVerified?.impersonatedBy) {
    return res.status(403).json({
      error: 'ALREADY_IMPERSONATING',
      message: 'ابتدا باید به پنل مدیریت خود بازگردید و سپس وارد پنل همکار دیگری شوید.',
    });
  }

  const adminCtx = getRequestUser(req);
  if (!adminCtx.isAuthenticated) {
    return res.status(401).json({
      error: 'UNAUTHORIZED',
      message: 'برای استفاده از این قابلیت ابتدا وارد حساب مدیریتی خود شوید.',
    });
  }

  // Only verified Super Admins or Organization Admins / Owners may impersonate
  if (!adminCtx.isSuperAdmin && !adminCtx.isAdmin) {
    return res.status(403).json({
      error: 'FORBIDDEN',
      message: 'فقط مدیر سیستم یا مدیر سازمان مجاز به ورود به پنل همکاران است.',
    });
  }

  const targetPersonnelId = String(req.body?.target_personnel_id || '').trim();
  if (!targetPersonnelId || targetPersonnelId.length > 100) {
    return res.status(400).json({
      error: 'INVALID_TARGET',
      message: 'شناسه همکار هدف معتبر نیست.',
    });
  }

  // Reject self-impersonation
  if (
    adminCtx.personnelId &&
    String(adminCtx.personnelId).trim().toLowerCase() === targetPersonnelId.toLowerCase()
  ) {
    return res.status(400).json({
      error: 'SELF_IMPERSONATE',
      message: 'شما هم‌اکنون در حساب کاربری خودتان هستید.',
    });
  }

  try {
    let targetPersonnel: any = null;
    if (directusUrl && directusAdminToken && !isDirectusCircuitOpen()) {
      const pRes = await directusFetch(
        `/items/personnel/${encodeURIComponent(targetPersonnelId)}`
      ).catch(() => null);
      if (pRes?.data) targetPersonnel = pRes.data;
    }
    if (!targetPersonnel) {
      targetPersonnel = personnelData.find(
        (p) => p && String(p.id).trim().toLowerCase() === targetPersonnelId.toLowerCase()
      );
    }

    if (!targetPersonnel) {
      return res.status(404).json({
        error: 'TARGET_NOT_FOUND',
        message: 'اطلاعات همکار مورد نظر یافت نشد.',
      });
    }

    if (targetPersonnel.status === 'inactive' || targetPersonnel.active === false) {
      return res.status(400).json({
        error: 'TARGET_INACTIVE',
        message: 'این همکار غیرفعال است. ابتدا وضعیت حساب او را فعال کنید.',
      });
    }

    // Security boundary 1: Never allow non-super-admin to impersonate a super_admin
    if (isSuperAdminPersonnel(targetPersonnel) && !adminCtx.isSuperAdmin) {
      return res.status(403).json({
        error: 'FORBIDDEN_TARGET',
        message: 'امکان ورود به پنل سوپر ادمین وجود ندارد.',
      });
    }

    // Security boundary 2: Strict tenant isolation for organization admins
    if (!adminCtx.isSuperAdmin) {
      const targetTenant = targetPersonnel.tenant_id;
      const inAllowedTenant = adminCtx.allowedTenantIds.some((tid) =>
        matchesTenant(targetTenant, tid)
      );
      if (!inAllowedTenant) {
        return res.status(403).json({
          error: 'CROSS_TENANT_FORBIDDEN',
          message: 'شما فقط مجاز به ورود به پنل همکاران سازمان خود هستید.',
        });
      }
    }

    const { user, personnel } = await buildAuthPayloadForPersonnel(targetPersonnel);

    // Ensure the original admin token stays valid in server memory if present
    const adminOriginalToken = callerBearer || `adm_${crypto.randomBytes(24).toString('hex')}`;
    if (!callerVerified) {
      registerVerifiedSession(adminOriginalToken, {
        userId: String(adminCtx.userId || adminCtx.personnelId),
        personnelId: String(adminCtx.personnelId || adminCtx.userId),
        email: String(adminCtx.userEmail || ''),
        roleId: String(adminCtx.roleId || ''),
        isDirectusAdmin: Boolean(adminCtx.isSuperAdmin),
      });
    }

    const impersonationToken = `imp_${crypto.randomBytes(32).toString('hex')}`;
    registerVerifiedSession(impersonationToken, {
      userId: String(user.id),
      personnelId: String(personnel.id),
      email: String(user.email || ''),
      roleId: '',
      isDirectusAdmin: false,
      expiresAt: Date.now() + IMPERSONATION_TTL_MS,
      impersonatedBy: {
        originalToken: adminOriginalToken,
        adminUserId: String(adminCtx.userId || adminCtx.personnelId),
        adminPersonnelId: String(adminCtx.personnelId || adminCtx.userId),
        adminName: adminCtx.userName || 'مدیر سیستم',
        adminEmail: adminCtx.userEmail || '',
        adminRoleId: adminCtx.roleId || '',
        adminIsDirectusAdmin: Boolean(callerVerified?.isDirectusAdmin || adminCtx.isSuperAdmin),
        adminTenantId: adminCtx.tenantId || 'all',
      },
    });

    console.info(
      `[AUTH AUDIT] Impersonation started: admin=${adminCtx.personnelId} (${adminCtx.userName}) -> target=${personnel.id} (${personnel.name})`
    );

    return res.json({
      success: true,
      access_token: impersonationToken,
      user,
      personnel,
      impersonation: {
        active: true,
        admin_name: adminCtx.userName || 'مدیر سیستم',
        admin_id: String(adminCtx.personnelId || adminCtx.userId),
      },
      message: `با موفقیت وارد پنل «${personnel.name}» شدید.`,
    });
  } catch (err: any) {
    console.error('Impersonate error:', err?.message || err);
    return res.status(500).json({
      error: 'IMPERSONATE_FAILED',
      message: 'خطا در ورود به پنل همکار. لطفاً دوباره تلاش کنید.',
    });
  }
});

router.post('/stop-impersonate', async (req: Request, res: Response) => {
  const reqAuth = (req.headers['authorization'] as string) || '';
  const impBearer = reqAuth.replace(/^Bearer\s+/i, '').trim();
  const impSession = impBearer ? getVerifiedSession(impBearer) : null;

  if (!impSession || !impSession.impersonatedBy) {
    return res.status(400).json({
      error: 'NOT_IMPERSONATING',
      message: 'نشست فعلی در حالت مشاهده پنل همکار نیست یا منقضی شده است.',
    });
  }

  const origin = impSession.impersonatedBy;

  // Immediately revoke the temporary impersonation token
  clearVerifiedSession(impBearer);
  revokeSessionToken(impBearer);

  try {
    let adminPersonnel: any = null;
    if (directusUrl && directusAdminToken && !isDirectusCircuitOpen() && origin.adminPersonnelId) {
      const pRes = await directusFetch(
        `/items/personnel/${encodeURIComponent(origin.adminPersonnelId)}`
      ).catch(() => null);
      if (pRes?.data) adminPersonnel = pRes.data;
    }
    if (!adminPersonnel) {
      adminPersonnel = personnelData.find(
        (p) =>
          p &&
          ((origin.adminPersonnelId &&
            String(p.id).trim().toLowerCase() === origin.adminPersonnelId.toLowerCase()) ||
            (origin.adminEmail &&
              p.email &&
              p.email.toLowerCase() === origin.adminEmail.toLowerCase()))
      );
    }

    if (!adminPersonnel) {
      return res.status(401).json({
        error: 'ADMIN_SESSION_UNAVAILABLE',
        message: 'اطلاعات حساب مدیر یافت نشد. لطفاً مجدداً وارد حساب خود شوید.',
      });
    }

    const { user, personnel } = await buildAuthPayloadForPersonnel(adminPersonnel);

    // Ensure the original admin token is registered & valid in server memory
    registerVerifiedSession(origin.originalToken, {
      userId: origin.adminUserId || String(user.id),
      personnelId: origin.adminPersonnelId || String(personnel.id),
      email: origin.adminEmail || String(user.email || ''),
      roleId: origin.adminRoleId || '',
      isDirectusAdmin: origin.adminIsDirectusAdmin,
    });

    console.info(
      `[AUTH AUDIT] Impersonation stopped: admin=${origin.adminPersonnelId} (${origin.adminName}) returned from target=${impSession.personnelId}`
    );

    return res.json({
      success: true,
      access_token: origin.originalToken,
      user,
      personnel,
      admin_tenant_id: origin.adminTenantId,
      message: `با موفقیت به پنل مدیریت (${user.name}) بازگشتید.`,
    });
  } catch (err: any) {
    console.error('Stop impersonate error:', err?.message || err);
    return res.status(500).json({
      error: 'STOP_IMPERSONATE_FAILED',
      message: 'خطا در بازگشت به پنل مدیریت.',
    });
  }
});

router.post('/logout-all', async (req: Request, res: Response) => {
  const { isSuperAdmin } = getRequestUser(req);
  if (!isSuperAdmin) {
    return res.status(403).json({
      error: 'FORBIDDEN',
      message: 'فقط سوپر ادمین سامانه مجاز به خروج همگانی کاربران است.',
    });
  }

  const revTs = Date.now();
  setGlobalSessionRevocationTimestamp(revTs);
  clearAllVerifiedSessions();

  return res.json({
    success: true,
    revocationTimestamp: revTs,
    message:
      'تمامی نشست‌های کاری فعال در سامانه با موفقیت لغو شدند و تمامی کاربران لاگین‌شده خارج گردیدند.',
  });
});

export default router;
