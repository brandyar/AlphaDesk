import { Router, Request, Response } from 'express';
import crypto from 'crypto';
import {
  directusUrl,
  directusAdminToken,
  personnelData,
  setPersonnelData,
  customersData,
  tenantsData,
  tenantMembershipsData,
  DIRECTUS_STAFF_ROLE_ID,
} from '../config.ts';
import { directusFetch, directusSafeBatchPatch, isDirectusCircuitOpen } from '../directus/client.ts';
import { invalidateCustomersCache, updateExpirationFlags } from '../directus/cache.ts';
import { resolveDirectusTenantId } from '../directus/sync.ts';
import {
  getRequestUser,
  formatAvatarUrl,
  extractFileId,
  matchesTenant,
  isSuperAdminPersonnel,
  resolveUserAllowedTenantIds,
} from '../middlewares/auth.middleware.ts';
import { checkPersonnelQuota } from '../services/subscription.service.ts';
import { invalidateDashboardSummaryCache } from './system.routes.ts';
import { invalidateAnalyticsCache } from './analytics.routes.ts';
import { Personnel, PersonnelBankAccount } from '../types.ts';

const router = Router();

const toAsciiDigits = (val?: any): string =>
  String(val ?? '')
    .replace(/[۰-۹]/g, (d) => String('۰۱۲۳۴۵۶۷۸۹'.indexOf(d)))
    .replace(/[٠-٩]/g, (d) => String('٠١٢٣٤٥٦٧٨٩'.indexOf(d)))
    .replace(/[^0-9]/g, '');

export function sanitizeBankAccounts(raw: any): PersonnelBankAccount[] {
  if (!Array.isArray(raw)) return [];
  const result: PersonnelBankAccount[] = [];
  const seen = new Set<string>();
  for (let i = 0; i < raw.length && result.length < 15; i++) {
    const item = raw[i];
    if (!item || typeof item !== 'object') continue;
    const card = toAsciiDigits(item.card_number ?? item.bank_card_number ?? '').slice(0, 16);
    const iban = String(item.iban ?? '').trim().toUpperCase().replace(/\s+/g, '').slice(0, 34);
    const accountNum = toAsciiDigits(item.account_number ?? '').slice(0, 30);
    const bankName = String(item.bank_name ?? '').trim().slice(0, 60);
    if (!card && !iban && !accountNum) continue;
    const key = `${card}|${iban}|${accountNum}`;
    if (seen.has(key)) continue;
    seen.add(key);
    result.push({
      id: String(item.id || `ba-${i + 1}`).slice(0, 64),
      bank_name: bankName || (result.length === 0 ? 'حساب اصلی' : `حساب ${result.length + 1}`),
      card_number: card,
      iban,
      account_number: accountNum,
      is_default: Boolean(item.is_default),
    });
  }
  if (result.length > 0 && !result.some((a) => a.is_default)) {
    result[0].is_default = true;
  }
  return result;
}

export function extractPersonnelBankAccounts(p: any): PersonnelBankAccount[] {
  if (!p) return [];
  const rawList =
    Array.isArray(p.bank_accounts) && p.bank_accounts.length > 0
      ? p.bank_accounts
      : Array.isArray(p.permissions?.bank_accounts) && p.permissions.bank_accounts.length > 0
      ? p.permissions.bank_accounts
      : [];
  const accounts = sanitizeBankAccounts(rawList);
  if (accounts.length > 0) return accounts;

  const legacyCard = toAsciiDigits(p.bank_card_number || '').slice(0, 16);
  const legacyIban = String(p.iban || '').trim().toUpperCase().replace(/\s+/g, '').slice(0, 34);
  if (legacyCard || legacyIban) {
    return [
      {
        id: 'primary',
        bank_name: 'حساب اصلی',
        card_number: legacyCard,
        iban: legacyIban,
        account_number: '',
        is_default: true,
      },
    ];
  }
  return [];
}

export function enrichPersonnel(p: any): any {
  if (!p) return p;
  let tid = 'default';
  let tName = p.tenant_name || '';

  if (p.tenant_id && typeof p.tenant_id === 'object') {
    tid = String(p.tenant_id.id || p.tenant_id.slug || 'default');
    if (!tName && p.tenant_id.name) tName = p.tenant_id.name;
  } else if (p.tenant_id !== undefined && p.tenant_id !== null) {
    tid = String(p.tenant_id);
  }

  if (!tName) {
    const matchedTenant = tenantsData.find((t) => matchesTenant(t.id, tid));
    if (matchedTenant?.name) {
      tName = matchedTenant.name;
    } else if (tid === 'default' || tid === '1') {
      tName = 'سازمان مرکزی آلفادسک';
    } else {
      tName = `سازمان / شعبه ${tid}`;
    }
  }

  const isSuperAdmin = isSuperAdminPersonnel(p);
  const allowed = isSuperAdmin
    ? ['all']
    : resolveUserAllowedTenantIds({
        personnel: p,
        userId: p.user_id,
        userEmail: p.email,
        isSuperAdmin: false,
      });

  const formattedProfileImg =
    formatAvatarUrl(p.profile_image) || (typeof p.profile_image === 'string' && p.profile_image.startsWith('/api/assets/') ? p.profile_image : '');
  const formattedAvatar =
    formattedProfileImg || formatAvatarUrl(p.avatar) || (typeof p.avatar === 'string' ? p.avatar : '');

  const statusLower = String(p.status || '').trim().toLowerCase();
  const isInactiveStatus =
    statusLower === 'inactive' ||
    statusLower === 'suspended' ||
    statusLower === 'disabled' ||
    statusLower === 'archived' ||
    statusLower === 'غیرفعال';
  const isActiveFlag =
    p.active !== false &&
    p.active !== 0 &&
    p.active !== 'false' &&
    p.active !== '0' &&
    !isInactiveStatus;

  const neverExpireCustomers =
    p.never_expire_customers !== undefined && p.never_expire_customers !== null
      ? p.never_expire_customers === true || p.never_expire_customers === 1 || p.never_expire_customers === 'true'
      : Boolean(p.permissions?.never_expire_customers);

  const bankAccounts = extractPersonnelBankAccounts(p);
  const primaryBank = bankAccounts.find((a) => a.is_default) || bankAccounts[0];
  const effectiveBankCard = String(p.bank_card_number || '').trim() || primaryBank?.card_number || '';
  const effectiveIban = String(p.iban || '').trim() || primaryBank?.iban || '';

  return {
    ...p,
    id: String(p.id),
    tenant_id: tid,
    tenant_name: tName,
    is_super_admin: isSuperAdmin,
    is_tenant_owner: Boolean(p.is_tenant_owner),
    allowed_tenant_ids: allowed,
    never_expire_customers: neverExpireCustomers,
    bank_card_number: effectiveBankCard,
    iban: effectiveIban,
    bank_accounts: bankAccounts,
    permissions: {
      ...(p.permissions || {}),
      allowed_tenant_ids: allowed,
      never_expire_customers: neverExpireCustomers,
      bank_accounts: bankAccounts,
    },
    active: isActiveFlag,
    profile_image: formattedProfileImg || formattedAvatar,
    avatar: formattedAvatar,
  };
}

router.get('/', async (req: Request, res: Response) => {
  const reqUser = getRequestUser(req);
  const tenantId = reqUser.tenantId;

  let userAvatarMap: Record<string, string> = {};
  if (directusUrl && !isDirectusCircuitOpen()) {
    try {
      const usersRes = await directusFetch('/users?fields=id,email,avatar.*&limit=500').catch(
        () => null
      );
      if (usersRes && Array.isArray(usersRes.data)) {
        for (const u of usersRes.data) {
          if (u.id && u.avatar) {
            const formatted = formatAvatarUrl(u.avatar);
            if (formatted) {
              userAvatarMap[String(u.id)] = formatted;
              if (u.email) userAvatarMap[u.email.toLowerCase().trim()] = formatted;
            }
          }
        }
      }

      const resp = await directusFetch('/items/personnel?sort=id&limit=500');
      if (resp?.data && Array.isArray(resp.data)) {
        setPersonnelData(resp.data);
        const mapped = await Promise.all(
          resp.data.map(async (p: any) => {
            const enriched = enrichPersonnel(p);
            let profileImg = formatAvatarUrl(p.profile_image || enriched.profile_image);
            let userAvatar = (enriched.user_id && userAvatarMap[enriched.user_id]) || (enriched.email && userAvatarMap[enriched.email.toLowerCase().trim()]);
            if (!userAvatar && enriched.user_id && !String(enriched.user_id).startsWith('p-')) {
              try {
                const uRes = await directusFetch(`/users/${enriched.user_id}?fields=id,avatar.*`).catch(() => null);
                if (uRes?.data?.avatar) {
                  userAvatar = formatAvatarUrl(uRes.data.avatar);
                }
              } catch {}
            }
            if (!userAvatar && enriched.email) {
              try {
                const em = String(enriched.email).toLowerCase().trim();
                const uRes = await directusFetch(`/users?filter[email][_ieq]=${encodeURIComponent(em)}&fields=id,avatar.*&limit=1`).catch(() => null);
                if (uRes?.data?.[0]?.avatar) {
                  userAvatar = formatAvatarUrl(uRes.data[0].avatar);
                }
              } catch {}
            }
            let avatar = profileImg || userAvatar || formatAvatarUrl(enriched.avatar) || (typeof enriched.avatar === 'string' ? enriched.avatar : '');
            return { ...enriched, profile_image: profileImg || avatar, avatar };
          })
        );

        if (tenantId && tenantId !== 'all') {
          const filtered = mapped.filter(
            (p: any) =>
              matchesTenant(p.tenant_id, tenantId) ||
              (Array.isArray(p.allowed_tenant_ids) &&
                p.allowed_tenant_ids.some(
                  (aid: string) => aid !== 'all' && matchesTenant(aid, tenantId)
                ))
          );
          return res.json(filtered);
        }
        return res.json(mapped);
      }
    } catch (e: any) {
      console.warn('Personnel query fallback:', e.message);
    }
  }

  let list = personnelData.map((p) => {
    const enriched = enrichPersonnel(p);
    let profileImg = formatAvatarUrl(enriched.profile_image || (p as any).profile_image);
    let userAvatar = (enriched.user_id && userAvatarMap[enriched.user_id]) || (enriched.email && userAvatarMap[enriched.email.toLowerCase().trim()]);
    let avatar = profileImg || userAvatar || formatAvatarUrl(enriched.avatar) || (typeof enriched.avatar === 'string' ? enriched.avatar : '');
    return { ...enriched, profile_image: profileImg || avatar, avatar };
  });

  if (tenantId && tenantId !== 'all') {
    list = list.filter(
      (p: any) =>
        matchesTenant(p.tenant_id, tenantId) ||
        (Array.isArray(p.allowed_tenant_ids) &&
          p.allowed_tenant_ids.some(
            (aid: string) => aid !== 'all' && matchesTenant(aid, tenantId)
          ))
    );
  }

  res.json(list);
});

router.post('/', async (req: Request, res: Response) => {
  const reqUser = getRequestUser(req);
  if (!reqUser.isAdmin) {
    return res
      .status(403)
      .json({ error: 'FORBIDDEN', message: 'فقط مدیر سازمان مجاز به ایجاد همکار جدید است.' });
  }

  const payload = req.body;
  if (!payload.name) {
    return res.status(400).json({ error: 'نام و نام خانوادگی الزامی است.' });
  }

  // Non-super-admins can never assign super_admin role or create personnel in foreign tenants
  if (!reqUser.isSuperAdmin && (payload.is_super_admin === true || payload.role === 'super_admin')) {
    return res.status(403).json({
      error: 'FORBIDDEN',
      message: 'شما مجاز به ایجاد کاربر سوپر ادمین نیستید.',
    });
  }

  const requestedTenantId = payload.tenant_id ? String(payload.tenant_id).trim() : reqUser.tenantId;
  let targetTenantId = reqUser.isSuperAdmin
    ? (requestedTenantId && requestedTenantId !== 'all' ? requestedTenantId : '1')
    : reqUser.tenantId;

  if (!reqUser.isSuperAdmin && requestedTenantId && requestedTenantId !== 'all') {
    const allowedMatch = reqUser.allowedTenantIds.find((aid) => matchesTenant(aid, requestedTenantId));
    if (!allowedMatch) {
      return res.status(403).json({
        error: 'FORBIDDEN_TENANT',
        message: 'شما مجاز به افزودن همکار برای سازمان دیگری نیستید.',
      });
    }
    targetTenantId = allowedMatch;
  }

  // Enforce plan max_personnel quota (bypass for super admin)
  if (!reqUser.isSuperAdmin && targetTenantId && targetTenantId !== 'all') {
    const quota = await checkPersonnelQuota(targetTenantId);
    if (!quota.allowed) {
      return res.status(403).json({
        error: 'QUOTA_EXCEEDED',
        message: `سقف مجاز پرسنل در پلن فعلی سازمان (${quota.max} نفر) تکمیل شده است. جهت افزودن همکار جدید لطفاً پلن اشتراک خود را ارتقا دهید.`,
        quota,
      });
    }
  }

  const newPId = payload.id || crypto.randomUUID();
  const cleanEmail = payload.email ? String(payload.email).trim().toLowerCase() : '';
  const resolvedTenantNum = resolveDirectusTenantId(targetTenantId);

  let createdUserId: string | null = null;
  if (directusUrl && directusAdminToken && cleanEmail && payload.password) {
    try {
      const nameParts = String(payload.name).trim().split(' ');
      const fname = nameParts[0] || 'همکار';
      const lname = nameParts.slice(1).join(' ') || 'جدید';

      const createdU = await directusFetch('/users', {
        method: 'POST',
        body: JSON.stringify({
          email: cleanEmail,
          password: payload.password,
          first_name: fname,
          last_name: lname,
          role: DIRECTUS_STAFF_ROLE_ID,
          status: 'active',
        }),
      }).catch(() => null);

      if (createdU?.data?.id) {
        createdUserId = createdU.data.id;
      }
    } catch {}
  }

  const allowedTenants = reqUser.isSuperAdmin && Array.isArray(payload.allowed_tenant_ids)
    ? payload.allowed_tenant_ids
    : [targetTenantId];

  const neverExpireFlag = Boolean(
    payload.never_expire_customers ?? payload.permissions?.never_expire_customers
  );

  const newPersonnel: Personnel = {
    id: newPId,
    tenant_id: targetTenantId,
    allowed_tenant_ids: allowedTenants,
    name: String(payload.name).trim(),
    username: payload.username ? String(payload.username).trim() : cleanEmail.split('@')[0],
    role: payload.role || 'marketer',
    email: cleanEmail,
    phone: (payload.phone || '').trim(),
    phones: Array.isArray(payload.phones) ? payload.phones : [],
    emergency_contact_name: (payload.emergency_contact_name || '').trim(),
    emergency_contact_phone: (payload.emergency_contact_phone || '').trim(),
    emergency_contact_relation: (payload.emergency_contact_relation || '').trim(),
    family_contacts: payload.family_contacts || null,
    never_expire_customers: neverExpireFlag,
    permissions: {
      allowed_menus: payload.permissions?.allowed_menus || [
        'dashboard',
        'customers',
        'reports',
        'analytics',
      ],
      allowed_tenant_ids: allowedTenants,
      can_view_all_customers: Boolean(payload.permissions?.can_view_all_customers),
      can_edit_customer: Boolean(payload.permissions?.can_edit_customer),
      can_delete_customer: Boolean(payload.permissions?.can_delete_customer),
      can_export_data: Boolean(payload.permissions?.can_export_data),
      can_switch_ownership: Boolean(payload.permissions?.can_switch_ownership),
      can_extend_ownership: Boolean(payload.permissions?.can_extend_ownership),
      can_manage_leads: Boolean(payload.permissions?.can_manage_leads),
      can_approve_leaves: Boolean(payload.permissions?.can_approve_leaves),
      can_approve_advances: Boolean(payload.permissions?.can_approve_advances),
      can_request_bonus: Boolean(payload.permissions?.can_request_bonus),
      can_approve_bonuses: Boolean(payload.permissions?.can_approve_bonuses),
      can_manage_personnel: Boolean(payload.permissions?.can_manage_personnel),
      can_manage_tenants: Boolean(payload.permissions?.can_manage_tenants),
      never_expire_customers: neverExpireFlag,
      report_view_scope: payload.permissions?.report_view_scope || 'own_only',
      visible_report_personnel_ids: payload.permissions?.visible_report_personnel_ids || [],
      bank_accounts: (() => {
        const sanitized = sanitizeBankAccounts(payload.bank_accounts);
        if (sanitized.length > 0) return sanitized;
        const c = toAsciiDigits(payload.bank_card_number || '').slice(0, 16);
        const ib = String(payload.iban || '').trim().toUpperCase().slice(0, 34);
        return c || ib ? [{ id: 'primary', bank_name: 'حساب اصلی', card_number: c, iban: ib, account_number: '', is_default: true }] : [];
      })(),
    },
    avatar: payload.avatar || '',
    status: payload.status || 'active',
    active: payload.status !== 'inactive',
    user_id: createdUserId || payload.user_id || null,
    bank_card_number: (() => {
      const sanitized = sanitizeBankAccounts(payload.bank_accounts);
      const primary = sanitized.find((a) => a.is_default) || sanitized[0];
      return primary?.card_number || toAsciiDigits(payload.bank_card_number || '').slice(0, 16);
    })(),
    iban: (() => {
      const sanitized = sanitizeBankAccounts(payload.bank_accounts);
      const primary = sanitized.find((a) => a.is_default) || sanitized[0];
      return primary?.iban || String(payload.iban || '').trim().toUpperCase();
    })(),
    national_id: (payload.national_id || '').trim(),
  };

  if (directusUrl && directusAdminToken) {
    try {
      const directusPayload: Record<string, any> = {
        ...newPersonnel,
        tenant_id: resolvedTenantNum,
      };
      delete directusPayload.bank_accounts;
      let createdP: any = null;
      try {
        createdP = await directusFetch('/items/personnel', {
          method: 'POST',
          body: JSON.stringify(directusPayload),
        });
      } catch (firstErr: any) {
        const retryPayload = { ...directusPayload };
        delete retryPayload.never_expire_customers;
        createdP = await directusFetch('/items/personnel', {
          method: 'POST',
          body: JSON.stringify(retryPayload),
        });
      }
      if (createdP?.data) {
        const item = enrichPersonnel({
          ...newPersonnel,
          ...createdP.data,
          id: String(createdP.data.id),
        });
        personnelData.push(item);

        // Register tenant_memberships entry so multi-tenant membership stays authoritative
        const membershipRecord = {
          user_id: item.user_id || item.id,
          tenant_id: resolvedTenantNum ?? targetTenantId,
          personnel_id: item.id,
          role: item.role || 'marketer',
          is_owner: Boolean(item.is_tenant_owner),
          status: 'active' as const,
        };
        directusFetch('/items/tenant_memberships', {
          method: 'POST',
          body: JSON.stringify(membershipRecord),
        })
          .then((mRes) => {
            tenantMembershipsData.push({
              id: mRes?.data?.id ? String(mRes.data.id) : crypto.randomUUID(),
              user_id: String(membershipRecord.user_id),
              tenant_id: String(targetTenantId),
              personnel_id: String(item.id),
              role: String(membershipRecord.role),
              is_owner: membershipRecord.is_owner,
              status: 'active',
            });
          })
          .catch(() => {});

        return res.status(201).json(item);
      }
    } catch (e: any) {
      console.warn('Personnel create error in Directus:', e.message);
    }
  }

  personnelData.push(newPersonnel);
  tenantMembershipsData.push({
    id: crypto.randomUUID(),
    user_id: String(newPersonnel.user_id || newPersonnel.id),
    tenant_id: String(targetTenantId),
    personnel_id: String(newPersonnel.id),
    role: String(newPersonnel.role || 'marketer'),
    is_owner: false,
    status: 'active',
  });
  res.status(201).json(newPersonnel);
});

router.patch('/:id', async (req: Request, res: Response) => {
  const reqUser = getRequestUser(req);
  if (!reqUser.isAdmin) {
    return res
      .status(403)
      .json({ error: 'FORBIDDEN', message: 'فقط مدیر سازمان مجاز به ویرایش همکار است.' });
  }

  const { id } = req.params;
  const patch = { ...(req.body || {}) };
  const idx = personnelData.findIndex((p) => String(p.id) === String(id));
  const targetExisting = idx !== -1 ? personnelData[idx] : null;

  if (!reqUser.isSuperAdmin) {
    if (targetExisting && isSuperAdminPersonnel(targetExisting)) {
      return res.status(403).json({
        error: 'FORBIDDEN',
        message: 'شما مجاز به ویرایش حساب سوپر ادمین نیستید.',
      });
    }
    if (
      targetExisting &&
      !reqUser.allowedTenantIds.some((aid) => matchesTenant(targetExisting.tenant_id, aid))
    ) {
      return res.status(403).json({
        error: 'FORBIDDEN_TENANT',
        message: 'شما فقط مجاز به ویرایش پرسنل سازمان خود هستید.',
      });
    }
    // Strip privilege escalation & cross-tenant reassignment fields
    delete patch.is_super_admin;
    delete patch.is_tenant_owner;
    if (patch.role === 'super_admin') delete patch.role;
    if (patch.tenant_id && !reqUser.allowedTenantIds.some((aid) => matchesTenant(aid, patch.tenant_id))) {
      delete patch.tenant_id;
    }
    if (patch.allowed_tenant_ids) {
      delete patch.allowed_tenant_ids;
    }
    if (patch.permissions && patch.permissions.allowed_tenant_ids) {
      delete patch.permissions.allowed_tenant_ids;
    }
  }

  if (patch.status) {
    patch.active = patch.status !== 'inactive';
  } else if (patch.active !== undefined) {
    patch.status = patch.active ? 'active' : 'inactive';
  }

  const hasNeverExpireUpdate =
    patch.never_expire_customers !== undefined ||
    (patch.permissions && patch.permissions.never_expire_customers !== undefined);

  const resolvedNeverExpire = hasNeverExpireUpdate
    ? Boolean(
        patch.never_expire_customers !== undefined
          ? patch.never_expire_customers
          : patch.permissions?.never_expire_customers
      )
    : undefined;

  if (hasNeverExpireUpdate && resolvedNeverExpire !== undefined) {
    patch.never_expire_customers = resolvedNeverExpire;
    const existingPerms = idx !== -1 ? personnelData[idx]?.permissions || { allowed_menus: [] } : { allowed_menus: [] };
    patch.permissions = {
      ...existingPerms,
      ...(patch.permissions || {}),
      never_expire_customers: resolvedNeverExpire,
    };
  }

  // Normalize & sync multi-bank accounts (persisted in permissions.bank_accounts + legacy bank_card_number/iban)
  const hasBankAccountsUpdate = patch.bank_accounts !== undefined;
  if (hasBankAccountsUpdate) {
    const cleanAccounts = sanitizeBankAccounts(patch.bank_accounts);
    const primaryAcc = cleanAccounts.find((a) => a.is_default) || cleanAccounts[0];
    patch.bank_accounts = cleanAccounts;
    patch.bank_card_number = primaryAcc?.card_number || '';
    patch.iban = primaryAcc?.iban || '';
    const existingPerms = idx !== -1 ? personnelData[idx]?.permissions || { allowed_menus: [] } : { allowed_menus: [] };
    patch.permissions = {
      ...existingPerms,
      ...(patch.permissions || {}),
      bank_accounts: cleanAccounts,
    };
  } else if (patch.permissions && idx !== -1 && Array.isArray(personnelData[idx]?.permissions?.bank_accounts) && patch.permissions.bank_accounts === undefined) {
    // Preserve existing saved bank accounts when admin edits other permissions
    patch.permissions = {
      ...patch.permissions,
      bank_accounts: personnelData[idx].permissions.bank_accounts,
    };
  }

  if (idx !== -1) {
    personnelData[idx] = enrichPersonnel({ ...personnelData[idx], ...patch });
  }

  const syncNeverExpireSideEffects = async () => {
    if (!hasNeverExpireUpdate) return;
    updateExpirationFlags();
    invalidateCustomersCache();
    invalidateDashboardSummaryCache();
    invalidateAnalyticsCache();

    if (resolvedNeverExpire === true) {
      for (const c of customersData) {
        if (String(c.assigned_marketer_id || '') === String(id)) {
          c.is_expired = false;
          c.never_expires = true;
        }
      }
      if (directusUrl && directusAdminToken) {
        try {
          const expRes = await directusFetch(
            `/items/customers?filter[assigned_marketer_id][_eq]=${encodeURIComponent(id)}&filter[is_expired][_eq]=true&fields=id&limit=5000`
          ).catch(() => null);
          if (expRes?.data && Array.isArray(expRes.data) && expRes.data.length > 0) {
            const patchMap = new Map<string, any>();
            for (const row of expRes.data) {
              if (row?.id) {
                patchMap.set(String(row.id), { id: row.id, is_expired: false });
              }
            }
            if (patchMap.size > 0) {
              await directusSafeBatchPatch('customers', patchMap, 50).catch(() => {});
            }
          }
        } catch {}
      }
    }
  };

  if (directusUrl && directusAdminToken) {
    try {
      const directusPatch: Record<string, any> = { ...patch };
      delete directusPatch.bank_accounts;
      if (patch.tenant_id) {
        directusPatch.tenant_id = resolveDirectusTenantId(patch.tenant_id);
      }

      // Handle profile_image / avatar updates (including clearing to null)
      const hasAvatarUpdate = patch.profile_image !== undefined || patch.avatar !== undefined;
      const rawImgVal = patch.profile_image !== undefined ? patch.profile_image : patch.avatar;
      let resolvedDirectusFileId: string | null | undefined = undefined;
      if (hasAvatarUpdate) {
        delete directusPatch.avatar;
        if (!rawImgVal || String(rawImgVal).trim() === '') {
          directusPatch.profile_image = null;
          resolvedDirectusFileId = null;
        } else {
          const fileId = extractFileId(rawImgVal);
          if (fileId && !fileId.startsWith('avatar-')) {
            directusPatch.profile_image = fileId;
            resolvedDirectusFileId = fileId;
          } else {
            delete directusPatch.profile_image;
          }
        }
      }

      let patched: any = null;
      try {
        patched = await directusFetch(`/items/personnel/${encodeURIComponent(id)}`, {
          method: 'PATCH',
          body: JSON.stringify(directusPatch),
        });
      } catch (firstErr: any) {
        const retryPatch = { ...directusPatch };
        let shouldRetry = false;
        if (retryPatch.never_expire_customers !== undefined) {
          delete retryPatch.never_expire_customers;
          shouldRetry = true;
        }
        if (hasAvatarUpdate && retryPatch.profile_image !== undefined) {
          retryPatch.avatar = retryPatch.profile_image;
          delete retryPatch.profile_image;
          shouldRetry = true;
        }
        if (shouldRetry) {
          patched = await directusFetch(`/items/personnel/${encodeURIComponent(id)}`, {
            method: 'PATCH',
            body: JSON.stringify(retryPatch),
          });
        } else {
          throw firstErr;
        }
      }

      // Synchronize Directus user account status and avatar
      let targetUserId: string | null = patch.user_id || (idx !== -1 ? personnelData[idx]?.user_id : null) || null;
      const targetEmail = patch.email || (idx !== -1 ? personnelData[idx]?.email : null) || null;
      if (!targetUserId && hasAvatarUpdate && targetEmail) {
        const byEmail = await directusFetch(
          `/users?filter[email][_ieq]=${encodeURIComponent(String(targetEmail).toLowerCase().trim())}&fields=id&limit=1`
        ).catch(() => null);
        if (byEmail?.data?.[0]?.id) targetUserId = byEmail.data[0].id;
      }

      if (targetUserId) {
        const userPatch: Record<string, any> = {};
        if (patch.status) {
          userPatch.status = patch.status === 'inactive' ? 'suspended' : 'active';
        }
        if (hasAvatarUpdate && resolvedDirectusFileId !== undefined) {
          userPatch.avatar = resolvedDirectusFileId;
        }
        if (Object.keys(userPatch).length > 0) {
          await directusFetch(`/users/${encodeURIComponent(String(targetUserId))}`, {
            method: 'PATCH',
            body: JSON.stringify(userPatch),
          }).catch((e) => console.warn('Could not update directus_users:', e.message));
        }
      }

      if (patched?.data) {
        const mergedRaw: any = {
          ...(idx !== -1 ? personnelData[idx] : {}),
          ...patched.data,
          ...(hasNeverExpireUpdate && resolvedNeverExpire !== undefined
            ? { never_expire_customers: resolvedNeverExpire }
            : {}),
          id: String(patched.data.id),
        };
        if (hasAvatarUpdate) {
          const cleanAvatarStr = rawImgVal ? String(rawImgVal).trim() : '';
          mergedRaw.profile_image = cleanAvatarStr;
          mergedRaw.avatar = cleanAvatarStr;
        }
        const item = enrichPersonnel(mergedRaw);
        if (idx !== -1) personnelData[idx] = item;
        await syncNeverExpireSideEffects();
        return res.json(item);
      }
    } catch (e: any) {
      console.warn('Directus personnel patch error:', e.message);
    }
  }

  await syncNeverExpireSideEffects();
  if (idx === -1) return res.status(404).json({ error: 'همکار مورد نظر یافت نشد.' });
  res.json(personnelData[idx]);
});

async function deletePersonnelFromDirectus(id: string): Promise<{ deleted: boolean; error?: string }> {
  const localRecord = personnelData.find((p) => String(p.id) === String(id));
  let targetUserId: string | null = localRecord?.user_id ? String(localRecord.user_id) : null;
  let targetEmail: string | null = localRecord?.email ? String(localRecord.email).trim().toLowerCase() : null;

  if (!directusUrl || !directusAdminToken) {
    return { deleted: true };
  }

  // 1. Fetch authoritative personnel record from Directus (for user_id / email)
  try {
    const pRes = await directusFetch(
      `/items/personnel/${encodeURIComponent(id)}?fields=id,user_id,email,name`
    );
    if (pRes?.data) {
      if (pRes.data.user_id) targetUserId = String(pRes.data.user_id);
      if (pRes.data.email) targetEmail = String(pRes.data.email).trim().toLowerCase();
    }
  } catch (e: any) {
    const msg = String(e?.message || '');
    if (msg.includes('404') || msg.includes('FORBIDDEN') || msg.includes('not found')) {
      // Already missing from personnel; still attempt linked directus_users cleanup if known
    }
  }

  // 2. Clean up child records with NOT NULL / FK constraints that block DELETE on personnel
  // administrative_reports.personnel_id is NOT NULL with ON DELETE SET DEFAULT (null), which causes PostgreSQL FK failure!
  try {
    const adminRepsRes = await directusFetch(
      `/items/administrative_reports?filter[personnel_id][_eq]=${encodeURIComponent(id)}&fields=id&limit=-1`
    ).catch(() => null);
    if (adminRepsRes?.data && Array.isArray(adminRepsRes.data) && adminRepsRes.data.length > 0) {
      for (const rep of adminRepsRes.data) {
        if (rep?.id) {
          await directusFetch(`/items/administrative_reports/${encodeURIComponent(rep.id)}`, {
            method: 'DELETE',
          }).catch(() => {});
        }
      }
    }
  } catch {}

  // Proactively unlink nullable FK references so deletion never fails even if DB constraint is NO ACTION
  const nullableFkTables: Array<{ collection: string; field: string }> = [
    { collection: 'customers', field: 'assigned_marketer_id' },
    { collection: 'cold_leads', field: 'assigned_to' },
    { collection: 'leave_requests', field: 'personnel_id' },
    { collection: 'advance_requests', field: 'personnel_id' },
    { collection: 'payroll_adjustments', field: 'personnel_id' },
    { collection: 'payroll_slips', field: 'personnel_id' },
    { collection: 'personnel_salary_configs', field: 'personnel_id' },
  ];

  await Promise.all(
    nullableFkTables.map(async ({ collection, field }) => {
      try {
        const res = await directusFetch(
          `/items/${collection}?filter[${field}][_eq]=${encodeURIComponent(id)}&fields=id&limit=-1`
        ).catch(() => null);
        if (res?.data && Array.isArray(res.data) && res.data.length > 0) {
          for (const row of res.data) {
            if (row?.id) {
              await directusFetch(`/items/${collection}/${encodeURIComponent(row.id)}`, {
                method: 'PATCH',
                body: JSON.stringify({ [field]: null }),
              }).catch(() => {});
            }
          }
        }
      } catch {}
    })
  );

  // 3. Delete the personnel row from Directus
  let personnelDeleted = false;
  let lastError = '';
  try {
    await directusFetch(`/items/personnel/${encodeURIComponent(id)}`, { method: 'DELETE' });
    personnelDeleted = true;
  } catch (e: any) {
    const msg = String(e?.message || '');
    if (msg.includes('404') || msg.toLowerCase().includes('not found')) {
      personnelDeleted = true;
    } else {
      console.warn(`Directus personnel delete error for ${id}:`, msg);
      lastError = msg;
    }
  }

  // 4. Delete the linked Directus user (directus_users) ONLY after personnel row is deleted (to avoid orphaned personnel!)
  if (personnelDeleted) {
    let directusUserIdToDelete = targetUserId;
    if (!directusUserIdToDelete && targetEmail) {
      try {
        const uRes = await directusFetch(
          `/users?filter[email][_ieq]=${encodeURIComponent(targetEmail)}&fields=id,email&limit=1`
        ).catch(() => null);
        if (uRes?.data?.[0]?.id) {
          directusUserIdToDelete = String(uRes.data[0].id);
        }
      } catch {}
    }

    if (
      directusUserIdToDelete &&
      !directusUserIdToDelete.startsWith('p-') &&
      targetEmail !== 'kiani@company.ir'
    ) {
      try {
        await directusFetch(`/users/${encodeURIComponent(directusUserIdToDelete)}`, {
          method: 'DELETE',
        });
      } catch (ue: any) {
        const uMsg = String(ue?.message || '');
        if (!uMsg.includes('404') && !uMsg.toLowerCase().includes('not found')) {
          console.warn(`Directus user delete warning for ${directusUserIdToDelete}:`, uMsg);
        }
      }
    }
  }

  return personnelDeleted ? { deleted: true } : { deleted: false, error: lastError };
}

router.delete('/:id', async (req: Request, res: Response) => {
  const reqUser = getRequestUser(req);
  if (!reqUser.isAdmin) {
    return res
      .status(403)
      .json({ error: 'FORBIDDEN', message: 'فقط مدیر سازمان مجاز به حذف همکار است.' });
  }

  const { id } = req.params;
  const targetExisting = personnelData.find((p) => String(p.id) === String(id));
  if (!reqUser.isSuperAdmin) {
    if (targetExisting && (isSuperAdminPersonnel(targetExisting) || targetExisting.is_tenant_owner)) {
      return res.status(403).json({
        error: 'FORBIDDEN',
        message: 'امکان حذف مالک سازمان یا سوپر ادمین وجود ندارد.',
      });
    }
    if (
      targetExisting &&
      !reqUser.allowedTenantIds.some((aid) => matchesTenant(targetExisting.tenant_id, aid))
    ) {
      return res.status(403).json({
        error: 'FORBIDDEN_TENANT',
        message: 'شما فقط مجاز به حذف پرسنل سازمان خود هستید.',
      });
    }
  }

  const result = await deletePersonnelFromDirectus(id);
  if (!result.deleted) {
    return res.status(500).json({
      error: 'DELETE_FAILED',
      message: `حذف همکار از پایگاه داده با خطا مواجه شد: ${result.error || 'خطای نامشخص'}`,
    });
  }

  setPersonnelData(personnelData.filter((p) => String(p.id) !== String(id)));
  invalidateCustomersCache();
  invalidateDashboardSummaryCache();
  invalidateAnalyticsCache();

  res.json({ success: true });
});

router.post('/batch-permissions', async (req: Request, res: Response) => {
  const reqUser = getRequestUser(req);
  if (!reqUser.isAdmin) {
    return res
      .status(403)
      .json({ error: 'FORBIDDEN', message: 'فقط مدیر سازمان مجاز به بروزرسانی دسترسی‌ها است.' });
  }

  const { personnel_ids, permissions } = req.body;
  if (!Array.isArray(personnel_ids) || personnel_ids.length === 0 || !permissions) {
    return res.status(400).json({ error: 'شناسه‌های همکاران و ماتریس دسترسی الزامی است.' });
  }

  const safePermissions = { ...permissions };
  if (!reqUser.isSuperAdmin) {
    delete safePermissions.allowed_tenant_ids;
    safePermissions.can_manage_tenants = false;
  }

  let updatedCount = 0;
  for (const pid of personnel_ids) {
    const idx = personnelData.findIndex((p) => String(p.id) === String(pid));
    if (idx !== -1) {
      const target = personnelData[idx];
      if (
        !reqUser.isSuperAdmin &&
        (isSuperAdminPersonnel(target) ||
          !reqUser.allowedTenantIds.some((aid) => matchesTenant(target.tenant_id, aid)))
      ) {
        continue;
      }
      personnelData[idx].permissions = {
        ...(personnelData[idx].permissions || { allowed_menus: [] }),
        ...safePermissions,
      };
    }

    if (directusUrl && directusAdminToken) {
      try {
        await directusFetch(`/items/personnel/${encodeURIComponent(pid)}`, {
          method: 'PATCH',
          body: JSON.stringify({ permissions: safePermissions }),
        });
      } catch {}
    }
    updatedCount++;
  }

  res.json({ success: true, updatedCount });
});

router.post('/batch-delete', async (req: Request, res: Response) => {
  const reqUser = getRequestUser(req);
  if (!reqUser.isAdmin) {
    return res
      .status(403)
      .json({ error: 'FORBIDDEN', message: 'فقط مدیر سازمان مجاز به حذف گروهی همکاران است.' });
  }

  const { personnel_ids } = req.body;
  if (!Array.isArray(personnel_ids) || personnel_ids.length === 0) {
    return res.status(400).json({ error: 'شناسه‌های همکاران الزامی است.' });
  }

  const deletedIds = new Set<string>();
  const failedIds: Array<{ id: string; error?: string }> = [];

  for (const pid of personnel_ids) {
    const target = personnelData.find((p) => String(p.id) === String(pid));
    if (
      !reqUser.isSuperAdmin &&
      target &&
      (isSuperAdminPersonnel(target) ||
        target.is_tenant_owner ||
        !reqUser.allowedTenantIds.some((aid) => matchesTenant(target.tenant_id, aid)))
    ) {
      failedIds.push({ id: String(pid), error: 'عدم دسترسی به حذف این همکار' });
      continue;
    }

    const resDel = await deletePersonnelFromDirectus(String(pid));
    if (resDel.deleted) {
      deletedIds.add(String(pid));
    } else {
      failedIds.push({ id: String(pid), error: resDel.error });
    }
  }

  if (deletedIds.size > 0) {
    setPersonnelData(personnelData.filter((p) => !deletedIds.has(String(p.id))));
    invalidateCustomersCache();
    invalidateDashboardSummaryCache();
    invalidateAnalyticsCache();
  }

  if (failedIds.length > 0 && deletedIds.size === 0) {
    return res.status(500).json({
      error: 'BATCH_DELETE_FAILED',
      message: `حذف همکاران از پایگاه داده ناموفق بود: ${failedIds[0].error || 'خطای نامشخص'}`,
      failedIds,
    });
  }

  res.json({ success: true, deletedCount: deletedIds.size, failedCount: failedIds.length });
});

router.post('/me/profile', async (req: Request, res: Response) => {
  const reqUser = getRequestUser(req);
  if (!reqUser.isAuthenticated) {
    return res.status(401).json({
      error: 'UNAUTHORIZED',
      message: 'نشست کاربری معتبر نیست. لطفاً مجدداً وارد شوید.',
    });
  }
  const { userId, personnelId, userEmail, userName, isAdmin } = reqUser;
  const {
    name,
    phone,
    username,
    bank_card_number,
    iban,
    bank_accounts,
    national_id,
    avatar,
    profile_image,
    emergency_contact_name,
    emergency_contact_phone,
    emergency_contact_relation,
    family_contacts,
    phones,
  } = req.body || {};

  const targetId = personnelId || userId;
  const existing = personnelData.find(
    (p) =>
      p.id === targetId ||
      (userId && p.user_id === userId) ||
      (userEmail && p.email?.toLowerCase() === userEmail?.toLowerCase())
  );

  // Validate avatar URL if supplied (allow empty string to clear, /api/assets/<id>, or http/https URLs)
  const hasAvatarInput = profile_image !== undefined || avatar !== undefined;
  const incomingAvatarRaw = profile_image !== undefined ? profile_image : avatar;
  let safeAvatarValue: string | undefined = undefined;
  if (hasAvatarInput) {
    const trimmed = String(incomingAvatarRaw || '').trim();
    if (
      trimmed === '' ||
      /^\/api\/assets\/[a-zA-Z0-9\-_]+$/.test(trimmed) ||
      /^https?:\/\/[^\s<>'"]+$/.test(trimmed) ||
      /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(trimmed)
    ) {
      safeAvatarValue = trimmed;
    } else {
      return res.status(400).json({
        error: 'INVALID_AVATAR_URL',
        message: 'آدرس تصویر پروفایل معتبر نیست.',
      });
    }
  }

  if (!isAdmin) {
    const hasUnauthorizedIdentityChange =
      (name !== undefined && String(name).trim() !== String(existing?.name || '').trim()) ||
      (phone !== undefined && String(phone).trim() !== String(existing?.phone || '').trim()) ||
      (username !== undefined && String(username).trim() !== String(existing?.username || '').trim()) ||
      (national_id !== undefined && String(national_id).trim() !== String(existing?.national_id || '').trim()) ||
      emergency_contact_name !== undefined ||
      emergency_contact_phone !== undefined ||
      emergency_contact_relation !== undefined ||
      family_contacts !== undefined ||
      phones !== undefined;

    if (hasUnauthorizedIdentityChange) {
      return res.status(403).json({
        error: 'FORBIDDEN',
        message: 'تنها مدیر سیستم مجاز به تغییر اطلاعات هویتی و پرسنلی می‌باشد. شما می‌توانید تصویر پروفایل، شماره کارت بانکی و شماره شبا را ویرایش کنید.',
      });
    }
  }

  const personnelPatch: Record<string, any> = {};
  if (isAdmin) {
    if (name !== undefined) personnelPatch.name = String(name).trim();
    if (phone !== undefined) personnelPatch.phone = String(phone).trim();
    if (username !== undefined) personnelPatch.username = String(username).trim();
    if (national_id !== undefined) personnelPatch.national_id = String(national_id).trim();
    if (emergency_contact_name !== undefined) personnelPatch.emergency_contact_name = String(emergency_contact_name).trim();
    if (emergency_contact_phone !== undefined) personnelPatch.emergency_contact_phone = String(emergency_contact_phone).trim();
    if (emergency_contact_relation !== undefined) personnelPatch.emergency_contact_relation = String(emergency_contact_relation).trim();
    if (family_contacts !== undefined) personnelPatch.family_contacts = family_contacts;
    if (phones !== undefined) personnelPatch.phones = phones;
  }
  if (hasAvatarInput && safeAvatarValue !== undefined) {
    personnelPatch.profile_image = safeAvatarValue;
    personnelPatch.avatar = safeAvatarValue;
  }
  if (bank_accounts !== undefined) {
    const cleanAccounts = sanitizeBankAccounts(bank_accounts);
    const primaryAcc = cleanAccounts.find((a) => a.is_default) || cleanAccounts[0];
    personnelPatch.bank_accounts = cleanAccounts;
    personnelPatch.bank_card_number = primaryAcc?.card_number || '';
    personnelPatch.iban = primaryAcc?.iban || '';
    // Preserve all existing permissions untouched while saving bank_accounts inside permissions JSON
    const existingPerms = existing?.permissions || { allowed_menus: [] };
    personnelPatch.permissions = {
      ...existingPerms,
      bank_accounts: cleanAccounts,
    };
  } else {
    if (bank_card_number !== undefined) personnelPatch.bank_card_number = toAsciiDigits(bank_card_number).slice(0, 16);
    if (iban !== undefined) personnelPatch.iban = String(iban).trim().toUpperCase();
  }

  let targetPersonnel: any = null;

  if (directusUrl && directusAdminToken && targetId) {
    try {
      const directusPersonnelPatch: Record<string, any> = { ...personnelPatch };
      delete directusPersonnelPatch.bank_accounts;
      let resolvedFileId: string | null | undefined = undefined;
      if (hasAvatarInput && safeAvatarValue !== undefined) {
        delete directusPersonnelPatch.avatar;
        if (!safeAvatarValue) {
          directusPersonnelPatch.profile_image = null;
          resolvedFileId = null;
        } else {
          const fileId = extractFileId(safeAvatarValue);
          if (fileId && !fileId.startsWith('avatar-')) {
            directusPersonnelPatch.profile_image = fileId;
            resolvedFileId = fileId;
          } else {
            delete directusPersonnelPatch.profile_image;
          }
        }
      }

      if (Object.keys(directusPersonnelPatch).length > 0) {
        let patched: any = null;
        try {
          patched = await directusFetch(`/items/personnel/${encodeURIComponent(targetId)}`, {
            method: 'PATCH',
            body: JSON.stringify(directusPersonnelPatch),
          });
        } catch (patchErr: any) {
          if (directusPersonnelPatch.profile_image !== undefined) {
            const fallbackPatch: Record<string, any> = {
              ...directusPersonnelPatch,
              avatar: directusPersonnelPatch.profile_image,
            };
            delete fallbackPatch.profile_image;
            patched = await directusFetch(`/items/personnel/${encodeURIComponent(targetId)}`, {
              method: 'PATCH',
              body: JSON.stringify(fallbackPatch),
            });
          } else {
            throw patchErr;
          }
        }
        if (patched?.data) {
          const mergedData: any = { ...patched.data };
          if (hasAvatarInput && safeAvatarValue !== undefined) {
            mergedData.profile_image = safeAvatarValue;
            mergedData.avatar = safeAvatarValue;
          }
          targetPersonnel = enrichPersonnel(mergedData);
        }
      }

      // Sync directus_users avatar (for ALL users) and first_name (for admins)
      let actualDirectusUserId: string | null =
        userId && !String(userId).startsWith('p-') ? String(userId) : existing?.user_id || null;
      if (!actualDirectusUserId && userEmail) {
        const byEmail = await directusFetch(
          `/users?filter[email][_ieq]=${encodeURIComponent(userEmail.toLowerCase().trim())}&fields=id&limit=1`
        ).catch(() => null);
        if (byEmail?.data?.[0]?.id) actualDirectusUserId = byEmail.data[0].id;
      }

      if (actualDirectusUserId) {
        const userPatch: Record<string, any> = {};
        if (isAdmin && name !== undefined) userPatch.first_name = String(name).trim();
        if (hasAvatarInput && resolvedFileId !== undefined) {
          userPatch.avatar = resolvedFileId;
        }
        if (Object.keys(userPatch).length > 0) {
          await directusFetch(`/users/${encodeURIComponent(actualDirectusUserId)}`, {
            method: 'PATCH',
            body: JSON.stringify(userPatch),
          }).catch(() => {});
        }
      }
    } catch (err: any) {
      console.warn('Directus personnel profile PATCH warning:', err.message);
    }
  }

  const idx = personnelData.findIndex(
    (p) =>
      p.id === targetId ||
      (userId && p.user_id === userId) ||
      (userEmail && p.email?.toLowerCase() === userEmail?.toLowerCase())
  );
  if (idx >= 0) {
    personnelData[idx] = enrichPersonnel({ ...personnelData[idx], ...personnelPatch });
    if (!targetPersonnel) targetPersonnel = personnelData[idx];
  } else {
    const newLocal: Personnel = {
      id: targetId || 'p-1',
      name: (isAdmin ? name : undefined) || userName || 'کاربر سیستم',
      email: userEmail || '',
      phone: (isAdmin ? phone : undefined) || '',
      role: 'marketer',
      status: 'active',
      active: true,
      ...personnelPatch,
    };
    personnelData.push(newLocal);
    if (!targetPersonnel) targetPersonnel = newLocal;
  }

  res.json({
    success: true,
    personnel: targetPersonnel,
    message: 'مشخصات پروفایل با موفقیت در پایگاه داده مرکزی ذخیره شد.',
  });
});

export default router;
