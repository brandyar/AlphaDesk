import crypto from 'crypto';
import {
  directusUrl,
  directusAdminToken,
  tenantsData,
  personnelData,
  customersData,
  tenantMembershipsData,
  subscriptionPlansData,
  subscriptionsData,
  discountCodesData,
  paymentTransactionsData,
  tenantSettingsMap,
} from '../config.ts';
import { directusFetch, isDirectusCircuitOpen } from '../directus/client.ts';
import {
  mapDirectusTenant,
  resolveDirectusTenantId,
  syncDirectusTenantMemberships,
  syncDirectusSubscriptionPlans,
  syncDirectusDiscountCodes,
  ensureDirectusTenants,
} from '../directus/sync.ts';
import { matchesTenant } from '../middlewares/auth.middleware.ts';
import {
  BillingCycle,
  DiscountCode,
  PaymentTransaction,
  SubscriptionPlan,
  SubscriptionRecord,
  Tenant,
  TenantMembership,
  TenantSubscriptionStatus,
} from '../types.ts';

export const GRACE_PERIOD_DAYS = 5;

export const BILLING_CYCLE_DAYS: Record<BillingCycle, number> = {
  monthly: 30,
  quarterly: 90,
  yearly: 365,
  trial: 14,
  custom: 30,
};

export interface EffectiveSubscriptionState {
  status: TenantSubscriptionStatus;
  daysRemaining: number | null;
  graceDaysRemaining: number;
  isWriteAllowed: boolean;
  isSuspended: boolean;
  reason?: string;
}

export function findTenantRecord(tenantId: string): Tenant | null {
  if (!tenantId || tenantId === 'all') return null;
  return tenantsData.find((t) => matchesTenant(t.id, tenantId) || (t.slug && t.slug === tenantId)) || null;
}

export function computeEffectiveSubscriptionStatus(tenant?: Tenant | null): EffectiveSubscriptionState {
  if (!tenant) {
    return {
      status: 'active',
      daysRemaining: null,
      graceDaysRemaining: 0,
      isWriteAllowed: true,
      isSuspended: false,
    };
  }

  if (tenant.subscription_status === 'suspended' || tenant.status === 'inactive') {
    return {
      status: 'suspended',
      daysRemaining: 0,
      graceDaysRemaining: 0,
      isWriteAllowed: false,
      isSuspended: true,
      reason: tenant.suspended_reason || 'دسترسی این سازمان توسط مدیریت معلق شده است.',
    };
  }

  // Legacy/primary tenants without an expiry date remain active without interruption
  if (!tenant.subscription_expires_at) {
    const rawStatus = (tenant.subscription_status || 'active') as TenantSubscriptionStatus;
    return {
      status: rawStatus === 'expired' ? 'expired' : rawStatus,
      daysRemaining: null,
      graceDaysRemaining: 0,
      isWriteAllowed: rawStatus !== 'expired',
      isSuspended: false,
    };
  }

  const expiresAtMs = new Date(tenant.subscription_expires_at).getTime();
  if (isNaN(expiresAtMs)) {
    return {
      status: 'active',
      daysRemaining: null,
      graceDaysRemaining: 0,
      isWriteAllowed: true,
      isSuspended: false,
    };
  }

  const nowMs = Date.now();
  const diffMs = expiresAtMs - nowMs;

  if (diffMs > 0) {
    const daysRemaining = Math.ceil(diffMs / 86400000);
    const status: TenantSubscriptionStatus =
      tenant.subscription_status === 'trialing' ? 'trialing' : 'active';
    return {
      status,
      daysRemaining,
      graceDaysRemaining: 0,
      isWriteAllowed: true,
      isSuspended: false,
    };
  }

  const elapsedMs = Math.abs(diffMs);
  const graceWindowMs = GRACE_PERIOD_DAYS * 86400000;
  if (elapsedMs <= graceWindowMs) {
    const graceDaysRemaining = Math.max(1, Math.ceil((graceWindowMs - elapsedMs) / 86400000));
    return {
      status: 'grace_period',
      daysRemaining: 0,
      graceDaysRemaining,
      isWriteAllowed: true,
      isSuspended: false,
      reason: `مهلت اشتراک شما به پایان رسیده است و ${graceDaysRemaining} روز فرصت تمدید دارید.`,
    };
  }

  return {
    status: 'expired',
    daysRemaining: 0,
    graceDaysRemaining: 0,
    isWriteAllowed: false,
    isSuspended: false,
    reason: 'اشتراک سازمان منقضی شده است. جهت ادامه ثبت و ویرایش اطلاعات لطفاً اشتراک را تمدید کنید.',
  };
}

export async function checkPersonnelQuota(tenantId: string): Promise<{
  allowed: boolean;
  current: number;
  max: number | null;
}> {
  const tenant = findTenantRecord(tenantId);
  const max = tenant?.max_personnel && Number(tenant.max_personnel) > 0 ? Number(tenant.max_personnel) : null;

  let current = personnelData.filter(
    (p) => p && p.status !== 'inactive' && p.active !== false && matchesTenant(p.tenant_id, tenantId)
  ).length;

  if (directusUrl && directusAdminToken && !isDirectusCircuitOpen()) {
    try {
      const resolvedNum = resolveDirectusTenantId(tenantId);
      const tVal = resolvedNum !== null ? resolvedNum : tenantId;
      const res = await directusFetch(
        `/items/personnel?filter[tenant_id][_eq]=${encodeURIComponent(String(tVal))}&filter[status][_neq]=inactive&limit=1&meta=filter_count`
      ).catch(() => null);
      if (res?.meta?.filter_count !== undefined) {
        current = Number(res.meta.filter_count);
      }
    } catch {}
  }

  if (max === null) {
    return { allowed: true, current, max: null };
  }
  return { allowed: current < max, current, max };
}

export async function checkCustomerQuota(tenantId: string): Promise<{
  allowed: boolean;
  current: number;
  max: number | null;
}> {
  const tenant = findTenantRecord(tenantId);
  const max = tenant?.max_customers && Number(tenant.max_customers) > 0 ? Number(tenant.max_customers) : null;

  let current = customersData.filter((c) => c && matchesTenant(c.tenant_id, tenantId)).length;

  if (directusUrl && directusAdminToken && !isDirectusCircuitOpen()) {
    try {
      const resolvedNum = resolveDirectusTenantId(tenantId);
      const tVal = resolvedNum !== null ? resolvedNum : tenantId;
      const res = await directusFetch(
        `/items/customers?filter[tenant_id][_eq]=${encodeURIComponent(String(tVal))}&limit=1&meta=filter_count`
      ).catch(() => null);
      if (res?.meta?.filter_count !== undefined) {
        current = Number(res.meta.filter_count);
      }
    } catch {}
  }

  if (max === null) {
    return { allowed: true, current, max: null };
  }
  return { allowed: current < max, current, max };
}

export function checkModuleEnabled(tenantId: string, moduleKey: string): boolean {
  const tenant = findTenantRecord(tenantId);
  if (!tenant) return true;
  if (!Array.isArray(tenant.enabled_modules) || tenant.enabled_modules.length === 0) {
    return true;
  }
  return tenant.enabled_modules.includes(moduleKey);
}

export function getPlanPriceForCycle(plan: SubscriptionPlan, billingCycle: BillingCycle): number {
  if (billingCycle === 'trial') return 0;
  if (billingCycle === 'quarterly') {
    return Number(plan.price_quarterly ?? Number(plan.price_monthly || 0) * 3);
  }
  if (billingCycle === 'yearly') {
    return Number(plan.price_yearly ?? Number(plan.price_monthly || 0) * 10);
  }
  return Number(plan.price_monthly || 0);
}

export async function findPlanByIdOrCode(planIdOrCode: string): Promise<SubscriptionPlan | null> {
  const key = String(planIdOrCode || '').trim();
  if (!key) return null;

  if (subscriptionPlansData.length === 0 && directusUrl && directusAdminToken && !isDirectusCircuitOpen()) {
    await syncDirectusSubscriptionPlans();
  }

  const localMatch = subscriptionPlansData.find(
    (p) => String(p.id) === key || String(p.code).toLowerCase() === key.toLowerCase()
  );
  if (localMatch) return localMatch;

  if (directusUrl && directusAdminToken && !isDirectusCircuitOpen()) {
    await syncDirectusSubscriptionPlans();
    return (
      subscriptionPlansData.find(
        (p) => String(p.id) === key || String(p.code).toLowerCase() === key.toLowerCase()
      ) || null
    );
  }

  return null;
}

export function computeSetupFeeForOrder(params: {
  plan: SubscriptionPlan;
  billingCycle: BillingCycle;
  transactionType?: 'new_tenant' | 'renewal' | 'upgrade';
  tenant?: Tenant | null;
}): {
  setupFeeAmount: number;
  rawSetupFee: number;
  waivedOnYearly: boolean;
  alreadyPaid: boolean;
  waivedOnTrial: boolean;
} {
  const rawSetupFee = Math.max(0, Math.round(Number(params.plan.setup_fee || 0)));

  if (params.billingCycle === 'trial') {
    return {
      setupFeeAmount: 0,
      rawSetupFee,
      waivedOnYearly: false,
      alreadyPaid: false,
      waivedOnTrial: rawSetupFee > 0,
    };
  }

  const isExistingOrder =
    params.transactionType === 'renewal' || params.transactionType === 'upgrade';
  if (isExistingOrder && params.tenant?.setup_fee_paid) {
    return {
      setupFeeAmount: 0,
      rawSetupFee,
      waivedOnYearly: false,
      alreadyPaid: true,
      waivedOnTrial: false,
    };
  }

  if (rawSetupFee > 0 && params.billingCycle === 'yearly' && Boolean(params.plan.waive_setup_fee_on_yearly)) {
    return {
      setupFeeAmount: 0,
      rawSetupFee,
      waivedOnYearly: true,
      alreadyPaid: false,
      waivedOnTrial: false,
    };
  }

  return {
    setupFeeAmount: rawSetupFee,
    rawSetupFee,
    waivedOnYearly: false,
    alreadyPaid: false,
    waivedOnTrial: false,
  };
}

export async function validateAndCalculatePricing(params: {
  plan: SubscriptionPlan;
  billingCycle: BillingCycle;
  discountCodeStr?: string | null;
  transactionType?: 'new_tenant' | 'renewal' | 'upgrade';
  tenant?: Tenant | null;
}): Promise<{
  subscriptionAmount: number;
  setupFeeAmount: number;
  rawSetupFee: number;
  setupFeeWaivedOnYearly: boolean;
  setupFeeAlreadyPaid: boolean;
  setupFeeWaivedOnTrial: boolean;
  baseAmount: number;
  discountAmount: number;
  taxAmount: number;
  finalAmount: number;
  discountRecord: DiscountCode | null;
  discountError?: string;
}> {
  const subscriptionAmount = Math.max(
    0,
    Math.round(getPlanPriceForCycle(params.plan, params.billingCycle))
  );
  const setupCalc = computeSetupFeeForOrder({
    plan: params.plan,
    billingCycle: params.billingCycle,
    transactionType: params.transactionType || 'new_tenant',
    tenant: params.tenant || null,
  });
  const setupFeeAmount = setupCalc.setupFeeAmount;
  const baseAmount = subscriptionAmount + setupFeeAmount;

  let discountAmount = 0;
  let discountRecord: DiscountCode | null = null;
  let discountError: string | undefined;

  const rawCode = String(params.discountCodeStr || '').trim();
  if (rawCode && baseAmount > 0) {
    if (directusUrl && directusAdminToken && !isDirectusCircuitOpen()) {
      await syncDirectusDiscountCodes();
    }

    const found = discountCodesData.find(
      (d) => String(d.code || '').trim().toLowerCase() === rawCode.toLowerCase()
    );

    if (!found) {
      discountError = 'کد تخفیف وارد شده معتبر نیست.';
    } else if (!found.is_active) {
      discountError = 'این کد تخفیف غیرفعال شده است.';
    } else {
      const nowMs = Date.now();
      if (found.valid_from && new Date(found.valid_from).getTime() > nowMs) {
        discountError = 'زمان استفاده از این کد تخفیف هنوز فرا نرسیده است.';
      } else if (found.valid_until && new Date(found.valid_until).getTime() < nowMs) {
        discountError = 'مهلت استفاده از این کد تخفیف به پایان رسیده است.';
      } else if (
        found.usage_limit !== null &&
        found.usage_limit !== undefined &&
        Number(found.usage_limit) > 0 &&
        Number(found.used_count || 0) >= Number(found.usage_limit)
      ) {
        discountError = 'سقف تعداد دفعات استفاده از این کد تخفیف تکمیل شده است.';
      } else if (
        Array.isArray(found.applicable_plan_ids) &&
        found.applicable_plan_ids.length > 0 &&
        !found.applicable_plan_ids.some(
          (pid) =>
            String(pid) === String(params.plan.id) ||
            String(pid).toLowerCase() === String(params.plan.code).toLowerCase()
        )
      ) {
        discountError = 'این کد تخفیف برای پلن انتخاب‌شده قابل اعمال نیست.';
      } else {
        const appliesTo = found.applies_to || 'all';
        const eligibleAmount =
          appliesTo === 'subscription_only'
            ? subscriptionAmount
            : appliesTo === 'setup_fee_only'
            ? setupFeeAmount
            : baseAmount;

        if (eligibleAmount <= 0) {
          if (appliesTo === 'setup_fee_only') {
            discountError =
              'این کد تخفیف فقط روی هزینه راه‌اندازی قابل اعمال است و سفارش فعلی فاقد هزینه راه‌اندازی می‌باشد.';
          } else if (appliesTo === 'subscription_only') {
            discountError = 'این کد تخفیف فقط روی هزینه اشتراک قابل اعمال است.';
          } else {
            discountError = 'مبلغ مشمول تخفیف برای این سفارش صفر است.';
          }
        } else {
          discountRecord = found;
          if (found.discount_type === 'percent') {
            const pct = Math.min(100, Math.max(0, Number(found.value || 0)));
            discountAmount = Math.round((eligibleAmount * pct) / 100);
            if (
              found.max_discount_amount !== null &&
              found.max_discount_amount !== undefined &&
              Number(found.max_discount_amount) > 0
            ) {
              discountAmount = Math.min(discountAmount, Number(found.max_discount_amount));
            }
          } else {
            discountAmount = Math.max(0, Math.round(Number(found.value || 0)));
          }
          discountAmount = Math.min(eligibleAmount, discountAmount);
        }
      }
    }
  }

  const taxAmount = 0;
  const finalAmount = Math.max(0, baseAmount - discountAmount + taxAmount);

  return {
    subscriptionAmount,
    setupFeeAmount,
    rawSetupFee: setupCalc.rawSetupFee,
    setupFeeWaivedOnYearly: setupCalc.waivedOnYearly,
    setupFeeAlreadyPaid: setupCalc.alreadyPaid,
    setupFeeWaivedOnTrial: setupCalc.waivedOnTrial,
    baseAmount,
    discountAmount,
    taxAmount,
    finalAmount,
    discountRecord,
    discountError,
  };
}

const inFlightProvisionIds = new Set<string>();

function addDaysIso(baseDate: Date, days: number): string {
  return new Date(baseDate.getTime() + days * 86400000).toISOString();
}

async function persistTransactionPatch(txId: string, patch: Record<string, any>) {
  const localIdx = paymentTransactionsData.findIndex((t) => String(t.id) === String(txId));
  if (localIdx !== -1) {
    paymentTransactionsData[localIdx] = {
      ...paymentTransactionsData[localIdx],
      ...patch,
    };
  }
  if (directusUrl && directusAdminToken && !isDirectusCircuitOpen()) {
    await directusFetch(`/items/payment_transactions/${encodeURIComponent(txId)}`, {
      method: 'PATCH',
      body: JSON.stringify(patch),
    }).catch((e) => console.warn('Directus payment_transactions patch warning:', e.message));
  }
}

export async function provisionPaidTransaction(transactionId: string): Promise<{
  alreadyProvisioned?: boolean;
  transaction: PaymentTransaction;
  tenant?: Tenant | null;
  subscription?: SubscriptionRecord | null;
}> {
  const cleanTxId = String(transactionId);
  if (inFlightProvisionIds.has(cleanTxId)) {
    throw new Error('فرآیند فعال‌سازی این سفارش هم‌اکنون در حال اجرا است.');
  }

  inFlightProvisionIds.add(cleanTxId);
  try {
    let tx: PaymentTransaction | null = null;

    if (directusUrl && directusAdminToken && !isDirectusCircuitOpen()) {
      const res = await directusFetch(
        `/items/payment_transactions/${encodeURIComponent(cleanTxId)}`
      ).catch(() => null);
      if (res?.data) {
        tx = { ...res.data, id: String(res.data.id) };
      }
    }
    if (!tx) {
      tx = paymentTransactionsData.find((t) => String(t.id) === cleanTxId) || null;
    }
    if (!tx) {
      throw new Error('تراکنش مورد نظر جهت فعال‌سازی یافت نشد.');
    }

    if (tx.provisioning_status === 'completed') {
      const existingTenant = tx.tenant_id ? findTenantRecord(String(tx.tenant_id)) : null;
      return {
        alreadyProvisioned: true,
        transaction: tx,
        tenant: existingTenant,
      };
    }

    if (tx.status !== 'paid') {
      throw new Error('تراکنش هنوز در وضعیت پرداخت‌شده تایید نشده است.');
    }

    await persistTransactionPatch(cleanTxId, {
      provisioning_status: 'in_progress',
      provisioning_error: null,
    });

    const plan = tx.plan_id ? await findPlanByIdOrCode(String(tx.plan_id)) : null;
    if (!plan) {
      throw new Error('پلن اشتراک مرتبط با این سفارش یافت نشد.');
    }

    const cycle: BillingCycle = tx.billing_cycle || 'monthly';
    const cycleDays =
      cycle === 'trial'
        ? Math.max(1, Number(plan.trial_days || 14))
        : BILLING_CYCLE_DAYS[cycle] || 30;
    const now = new Date();
    const nowIso = now.toISOString();

    const snapshotLimits = {
      max_personnel: plan.max_personnel ?? null,
      max_customers: plan.max_customers ?? null,
      max_storage_mb: plan.max_storage_mb ?? null,
      enabled_modules: Array.isArray(plan.enabled_modules) ? plan.enabled_modules : [],
    };

    let provisionedTenant: Tenant | null = null;
    let createdSubscription: SubscriptionRecord | null = null;

    if (tx.transaction_type === 'new_tenant') {
      const payload = (tx.checkout_payload && typeof tx.checkout_payload === 'object'
        ? tx.checkout_payload
        : {}) as Record<string, any>;

      const orgName = String(payload.company_name || payload.tenant_name || 'سازمان جدید').trim();
      let orgSlug = String(payload.slug || '')
        .trim()
        .toLowerCase()
        .replace(/[^a-z0-9-]/g, '-')
        .replace(/-+/g, '-')
        .replace(/^-|-$/g, '');
      if (!orgSlug) {
        orgSlug = `org-${Date.now().toString(36)}`;
      }
      // Guarantee uniqueness if slug collided while payment was pending
      if (tenantsData.some((t) => t.slug && t.slug.toLowerCase() === orgSlug)) {
        orgSlug = `${orgSlug}-${Math.floor(100 + Math.random() * 900)}`;
      }

      const expiresAtIso = addDaysIso(now, cycleDays);
      const graceEndsIso = addDaysIso(new Date(expiresAtIso), GRACE_PERIOD_DAYS);
      const subStatus: TenantSubscriptionStatus = cycle === 'trial' ? 'trialing' : 'active';

      // 1. Create Tenant
      let createdTenantId: string = crypto.randomUUID();
      const setupFeeSettled = cycle !== 'trial';
      const tenantCreateBody: Record<string, any> = {
        name: orgName,
        slug: orgSlug,
        phone: String(payload.company_phone || tx.buyer_phone || '').trim(),
        address: String(payload.company_address || '').trim(),
        description: String(payload.company_description || '').trim(),
        status: 'active',
        owner_user_id: tx.buyer_user_id || null,
        plan_id: plan.id,
        subscription_status: subStatus,
        subscription_expires_at: expiresAtIso,
        max_personnel: plan.max_personnel ?? null,
        max_customers: plan.max_customers ?? null,
        enabled_modules: snapshotLimits.enabled_modules,
        trial_used: cycle === 'trial',
        setup_fee_paid: setupFeeSettled,
        setup_fee_paid_at: setupFeeSettled ? nowIso : null,
      };

      if (directusUrl && directusAdminToken && !isDirectusCircuitOpen()) {
        const tRes = await directusFetch('/items/tenants', {
          method: 'POST',
          body: JSON.stringify(tenantCreateBody),
        });
        if (tRes?.data?.id !== undefined) {
          createdTenantId = String(tRes.data.id);
          provisionedTenant = mapDirectusTenant(tRes.data);
        }
      }

      if (!provisionedTenant) {
        provisionedTenant = mapDirectusTenant({
          id: createdTenantId,
          ...tenantCreateBody,
          date_created: nowIso,
        });
      }
      tenantsData.push(provisionedTenant);

      const resolvedDirectusTenantVal = resolveDirectusTenantId(createdTenantId) ?? createdTenantId;

      // 2. Create Default tenant_settings
      const buyerPhone = String(tx.buyer_phone || payload.buyer_phone || '').trim();
      if (directusUrl && directusAdminToken && !isDirectusCircuitOpen()) {
        await directusFetch('/items/tenant_settings', {
          method: 'POST',
          body: JSON.stringify({
            tenant_id: resolvedDirectusTenantVal,
            sms_phones: buyerPhone,
            enable_unit_sales_commission: false,
          }),
        }).catch(() => {});
      }
      tenantSettingsMap.set(createdTenantId, {
        id: `ts-${createdTenantId}`,
        tenant_id: createdTenantId,
        sms_phones: buyerPhone ? [buyerPhone] : [],
        enable_unit_sales_commission: false,
      });

      // 3. Create Owner Personnel record in this tenant (role = 'admin', is_tenant_owner = true, is_super_admin = false)
      const ownerPersonnelId = crypto.randomUUID();
      const buyerEmail = String(tx.buyer_email || payload.buyer_email || '').trim().toLowerCase();
      const buyerName = String(tx.buyer_name || payload.buyer_name || orgName).trim();
      const buyerUsername =
        String(payload.buyer_username || '').trim() ||
        (buyerEmail ? buyerEmail.split('@')[0] : `admin_${orgSlug}`);

      const ownerPersonnelPayload: Record<string, any> = {
        id: ownerPersonnelId,
        tenant_id: resolvedDirectusTenantVal,
        name: buyerName,
        username: buyerUsername,
        email: buyerEmail,
        phone: buyerPhone,
        role: 'admin',
        is_super_admin: false,
        is_tenant_owner: true,
        status: 'active',
        user_id: tx.buyer_user_id || null,
        permissions: {
          allowed_menus: [
            'dashboard',
            'customers',
            'free_customers',
            'reports',
            'analytics',
            'cold_leads',
            'admin_reports',
            'payroll',
            'team',
            'personal_portal',
            'subscription',
          ],
          allowed_tenant_ids: [createdTenantId],
          can_view_all_customers: true,
          can_edit_customer: true,
          can_delete_customer: true,
          can_export_data: true,
          can_switch_ownership: true,
          can_extend_ownership: true,
          can_manage_leads: true,
          can_approve_leaves: true,
          can_approve_advances: true,
          can_request_bonus: true,
          can_approve_bonuses: true,
          can_manage_personnel: true,
          can_manage_tenants: false,
          report_view_scope: 'all',
          visible_report_personnel_ids: [],
        },
      };

      let savedPersonnelId: string = ownerPersonnelId;
      if (directusUrl && directusAdminToken && !isDirectusCircuitOpen()) {
        const pRes = await directusFetch('/items/personnel', {
          method: 'POST',
          body: JSON.stringify(ownerPersonnelPayload),
        }).catch((e) => {
          console.warn('Directus owner personnel create warning:', e.message);
          return null;
        });
        if (pRes?.data?.id) {
          savedPersonnelId = String(pRes.data.id);
        }
      }

      personnelData.push({
        ...(ownerPersonnelPayload as any),
        id: savedPersonnelId,
        tenant_id: createdTenantId,
        tenant_name: orgName,
        allowed_tenant_ids: [createdTenantId],
        active: true,
      });

      // 4. Create tenant_memberships link
      const membershipPayload: Record<string, any> = {
        user_id: tx.buyer_user_id || savedPersonnelId,
        tenant_id: resolvedDirectusTenantVal,
        personnel_id: savedPersonnelId,
        role: 'admin',
        is_owner: true,
        status: 'active',
      };
      let membershipId: string = crypto.randomUUID();
      if (directusUrl && directusAdminToken && !isDirectusCircuitOpen()) {
        const mRes = await directusFetch('/items/tenant_memberships', {
          method: 'POST',
          body: JSON.stringify(membershipPayload),
        }).catch((e) => {
          console.warn('Directus tenant_memberships create warning:', e.message);
          return null;
        });
        if (mRes?.data?.id) membershipId = String(mRes.data.id);
      }
      const membershipRecord: TenantMembership = {
        id: membershipId,
        user_id: String(membershipPayload.user_id),
        tenant_id: createdTenantId,
        personnel_id: savedPersonnelId,
        role: 'admin',
        is_owner: true,
        status: 'active',
        date_created: nowIso,
      };
      tenantMembershipsData.push(membershipRecord);

      // 5. Create Subscription record
      const subPayload: Record<string, any> = {
        tenant_id: resolvedDirectusTenantVal,
        plan_id: plan.id,
        billing_cycle: cycle,
        status: subStatus,
        starts_at: nowIso,
        expires_at: expiresAtIso,
        grace_ends_at: graceEndsIso,
        snapshot_limits: snapshotLimits,
        price_paid: Number(tx.final_amount || 0),
        created_by: tx.buyer_user_id || savedPersonnelId,
      };

      let subId: string = crypto.randomUUID();
      if (directusUrl && directusAdminToken && !isDirectusCircuitOpen()) {
        const sRes = await directusFetch('/items/subscriptions', {
          method: 'POST',
          body: JSON.stringify(subPayload),
        }).catch((e) => {
          console.warn('Directus subscriptions create warning:', e.message);
          return null;
        });
        if (sRes?.data?.id) subId = String(sRes.data.id);

        await directusFetch(`/items/tenants/${encodeURIComponent(createdTenantId)}`, {
          method: 'PATCH',
          body: JSON.stringify({ current_subscription_id: subId }),
        }).catch(() => {});
      }

      createdSubscription = {
        id: subId,
        tenant_id: createdTenantId,
        plan_id: plan.id,
        billing_cycle: cycle,
        status: subStatus,
        starts_at: nowIso,
        expires_at: expiresAtIso,
        grace_ends_at: graceEndsIso,
        snapshot_limits: snapshotLimits,
        price_paid: Number(tx.final_amount || 0),
        created_by: tx.buyer_user_id || savedPersonnelId,
        date_created: nowIso,
      };
      subscriptionsData.unshift(createdSubscription);

      provisionedTenant.current_subscription_id = subId;

      // Update transaction links
      await persistTransactionPatch(cleanTxId, {
        tenant_id: resolvedDirectusTenantVal,
        subscription_id: subId,
        provisioning_status: 'completed',
        provisioning_error: null,
      });

      tx.tenant_id = createdTenantId;
      tx.subscription_id = subId;
      tx.provisioning_status = 'completed';
    } else {
      // Renewal or Upgrade for an existing tenant
      const targetTenantId = String(tx.tenant_id || '');
      const existingTenant = findTenantRecord(targetTenantId);
      if (!existingTenant) {
        throw new Error('سازمان مرتبط با این سفارش تمدید/ارتقا یافت نشد.');
      }

      const currentExpMs = existingTenant.subscription_expires_at
        ? new Date(existingTenant.subscription_expires_at).getTime()
        : 0;
      const anchorDate =
        tx.transaction_type === 'renewal' && currentExpMs > Date.now()
          ? new Date(currentExpMs)
          : now;
      const newExpiresAtIso = addDaysIso(anchorDate, cycleDays);
      const graceEndsIso = addDaysIso(new Date(newExpiresAtIso), GRACE_PERIOD_DAYS);
      const subStatus: TenantSubscriptionStatus = cycle === 'trial' ? 'trialing' : 'active';
      const resolvedDirectusTenantVal =
        resolveDirectusTenantId(existingTenant.id) ?? existingTenant.id;

      // Mark previous subscription as upgraded if this is an upgrade
      if (tx.transaction_type === 'upgrade' && existingTenant.current_subscription_id) {
        const prevSubId = String(existingTenant.current_subscription_id);
        const prevIdx = subscriptionsData.findIndex((s) => String(s.id) === prevSubId);
        if (prevIdx !== -1) subscriptionsData[prevIdx].status = 'upgraded';
        if (directusUrl && directusAdminToken && !isDirectusCircuitOpen()) {
          await directusFetch(`/items/subscriptions/${encodeURIComponent(prevSubId)}`, {
            method: 'PATCH',
            body: JSON.stringify({ status: 'upgraded' }),
          }).catch(() => {});
        }
      }

      const subPayload: Record<string, any> = {
        tenant_id: resolvedDirectusTenantVal,
        plan_id: plan.id,
        billing_cycle: cycle,
        status: subStatus,
        starts_at: anchorDate.toISOString(),
        expires_at: newExpiresAtIso,
        grace_ends_at: graceEndsIso,
        snapshot_limits: snapshotLimits,
        price_paid: Number(tx.final_amount || 0),
        created_by: tx.buyer_user_id || null,
      };

      let subId: string = crypto.randomUUID();
      if (directusUrl && directusAdminToken && !isDirectusCircuitOpen()) {
        const sRes = await directusFetch('/items/subscriptions', {
          method: 'POST',
          body: JSON.stringify(subPayload),
        }).catch(() => null);
        if (sRes?.data?.id) subId = String(sRes.data.id);
      }

      createdSubscription = {
        id: subId,
        tenant_id: existingTenant.id,
        plan_id: plan.id,
        billing_cycle: cycle,
        status: subStatus,
        starts_at: anchorDate.toISOString(),
        expires_at: newExpiresAtIso,
        grace_ends_at: graceEndsIso,
        snapshot_limits: snapshotLimits,
        price_paid: Number(tx.final_amount || 0),
        created_by: tx.buyer_user_id || null,
        date_created: nowIso,
      };
      subscriptionsData.unshift(createdSubscription);

      const tenantPatch: Record<string, any> = {
        status: 'active',
        plan_id: plan.id,
        current_subscription_id: subId,
        subscription_status: subStatus,
        subscription_expires_at: newExpiresAtIso,
        max_personnel: plan.max_personnel ?? null,
        max_customers: plan.max_customers ?? null,
        enabled_modules: snapshotLimits.enabled_modules,
        suspended_reason: null,
      };
      if (cycle !== 'trial' && !existingTenant.setup_fee_paid) {
        tenantPatch.setup_fee_paid = true;
        tenantPatch.setup_fee_paid_at = nowIso;
      }

      if (directusUrl && directusAdminToken && !isDirectusCircuitOpen()) {
        await directusFetch(`/items/tenants/${encodeURIComponent(existingTenant.id)}`, {
          method: 'PATCH',
          body: JSON.stringify(tenantPatch),
        }).catch((e) => console.warn('Directus tenant renewal patch warning:', e.message));
      }

      Object.assign(existingTenant, tenantPatch);
      provisionedTenant = existingTenant;

      await persistTransactionPatch(cleanTxId, {
        subscription_id: subId,
        provisioning_status: 'completed',
        provisioning_error: null,
      });

      tx.subscription_id = subId;
      tx.provisioning_status = 'completed';
    }

    // Increment discount code used_count if applied
    if (tx.discount_code_id) {
      const dId = String(tx.discount_code_id);
      const dIdx = discountCodesData.findIndex((d) => String(d.id) === dId);
      const nextCount = (dIdx !== -1 ? Number(discountCodesData[dIdx].used_count || 0) : 0) + 1;
      if (dIdx !== -1) discountCodesData[dIdx].used_count = nextCount;
      if (directusUrl && directusAdminToken && !isDirectusCircuitOpen()) {
        await directusFetch(`/items/discount_codes/${encodeURIComponent(dId)}`, {
          method: 'PATCH',
          body: JSON.stringify({ used_count: nextCount }),
        }).catch(() => {});
      }
    }

    // Refresh memberships & tenants in background if Directus is online
    if (directusUrl && directusAdminToken && !isDirectusCircuitOpen()) {
      syncDirectusTenantMemberships().catch(() => {});
      ensureDirectusTenants().catch(() => {});
    }

    return {
      alreadyProvisioned: false,
      transaction: tx,
      tenant: provisionedTenant,
      subscription: createdSubscription,
    };
  } catch (err: any) {
    await persistTransactionPatch(cleanTxId, {
      provisioning_status: 'failed',
      provisioning_error: err?.message || 'خطا در فعال‌سازی خودکار اشتراک',
    }).catch(() => {});
    throw err;
  } finally {
    inFlightProvisionIds.delete(cleanTxId);
  }
}

export async function assignManualSubscriptionBySuperAdmin(params: {
  tenantId: string;
  planId?: string | null;
  billingCycle?: BillingCycle;
  durationDays?: number;
  statusOverride?: TenantSubscriptionStatus;
  maxPersonnel?: number | null;
  maxCustomers?: number | null;
  enabledModules?: string[] | null;
  suspendedReason?: string | null;
  setupFeePaid?: boolean;
  adminId?: string;
}): Promise<{ tenant: Tenant; subscription?: SubscriptionRecord | null }> {
  const tenant = findTenantRecord(params.tenantId);
  if (!tenant) {
    throw new Error('سازمان مورد نظر یافت نشد.');
  }

  const now = new Date();
  const nowIso = now.toISOString();
  const plan = params.planId ? await findPlanByIdOrCode(params.planId) : null;

  if (params.statusOverride === 'suspended') {
    const patch: Record<string, any> = {
      subscription_status: 'suspended',
      suspended_reason: params.suspendedReason || 'معلق‌شده توسط مدیریت ارشد سامانه',
    };
    if (params.setupFeePaid !== undefined) {
      patch.setup_fee_paid = Boolean(params.setupFeePaid);
      patch.setup_fee_paid_at = params.setupFeePaid ? tenant.setup_fee_paid_at || nowIso : null;
    }
    if (directusUrl && directusAdminToken && !isDirectusCircuitOpen()) {
      await directusFetch(`/items/tenants/${encodeURIComponent(tenant.id)}`, {
        method: 'PATCH',
        body: JSON.stringify(patch),
      }).catch(() => {});
    }
    Object.assign(tenant, patch);
    return { tenant };
  }

  const cycle: BillingCycle = params.billingCycle || 'custom';
  const days =
    params.durationDays && Number(params.durationDays) > 0
      ? Number(params.durationDays)
      : BILLING_CYCLE_DAYS[cycle] || 30;

  const currentExpMs = tenant.subscription_expires_at
    ? new Date(tenant.subscription_expires_at).getTime()
    : 0;
  const anchor = currentExpMs > Date.now() ? new Date(currentExpMs) : now;
  const expiresAtIso = addDaysIso(anchor, days);
  const graceEndsIso = addDaysIso(new Date(expiresAtIso), GRACE_PERIOD_DAYS);
  const effectiveStatus: TenantSubscriptionStatus =
    params.statusOverride || (cycle === 'trial' ? 'trialing' : 'active');

  const resolvedMaxPersonnel =
    params.maxPersonnel !== undefined
      ? params.maxPersonnel
      : plan
      ? plan.max_personnel ?? null
      : tenant.max_personnel ?? null;
  const resolvedMaxCustomers =
    params.maxCustomers !== undefined
      ? params.maxCustomers
      : plan
      ? plan.max_customers ?? null
      : tenant.max_customers ?? null;
  const resolvedModules =
    params.enabledModules !== undefined
      ? params.enabledModules
      : plan
      ? plan.enabled_modules || []
      : tenant.enabled_modules || [];

  const resolvedDirectusTenantVal = resolveDirectusTenantId(tenant.id) ?? tenant.id;
  const subPayload: Record<string, any> = {
    tenant_id: resolvedDirectusTenantVal,
    plan_id: plan?.id || tenant.plan_id || null,
    billing_cycle: cycle,
    status: effectiveStatus,
    starts_at: nowIso,
    expires_at: expiresAtIso,
    grace_ends_at: graceEndsIso,
    snapshot_limits: {
      max_personnel: resolvedMaxPersonnel,
      max_customers: resolvedMaxCustomers,
      enabled_modules: resolvedModules,
    },
    price_paid: 0,
    created_by: params.adminId || 'super_admin',
  };

  let subId: string = crypto.randomUUID();
  if (directusUrl && directusAdminToken && !isDirectusCircuitOpen()) {
    const sRes = await directusFetch('/items/subscriptions', {
      method: 'POST',
      body: JSON.stringify(subPayload),
    }).catch(() => null);
    if (sRes?.data?.id) subId = String(sRes.data.id);
  }

  const subRecord: SubscriptionRecord = {
    id: subId,
    tenant_id: tenant.id,
    plan_id: plan?.id || tenant.plan_id || '',
    billing_cycle: cycle,
    status: effectiveStatus,
    starts_at: nowIso,
    expires_at: expiresAtIso,
    grace_ends_at: graceEndsIso,
    snapshot_limits: subPayload.snapshot_limits,
    price_paid: 0,
    created_by: params.adminId || 'super_admin',
    date_created: nowIso,
  };
  subscriptionsData.unshift(subRecord);

  const tenantPatch: Record<string, any> = {
    status: 'active',
    plan_id: plan?.id || tenant.plan_id || null,
    current_subscription_id: subId,
    subscription_status: effectiveStatus,
    subscription_expires_at: expiresAtIso,
    max_personnel: resolvedMaxPersonnel,
    max_customers: resolvedMaxCustomers,
    enabled_modules: resolvedModules,
    suspended_reason: null,
  };
  if (params.setupFeePaid !== undefined) {
    tenantPatch.setup_fee_paid = Boolean(params.setupFeePaid);
    tenantPatch.setup_fee_paid_at = params.setupFeePaid ? tenant.setup_fee_paid_at || nowIso : null;
  }

  if (directusUrl && directusAdminToken && !isDirectusCircuitOpen()) {
    await directusFetch(`/items/tenants/${encodeURIComponent(tenant.id)}`, {
      method: 'PATCH',
      body: JSON.stringify(tenantPatch),
    }).catch(() => {});
  }

  Object.assign(tenant, tenantPatch);
  return { tenant, subscription: subRecord };
}
