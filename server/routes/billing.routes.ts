import { Router, Request, Response } from 'express';
import crypto from 'crypto';
import {
  directusUrl,
  directusAdminToken,
  DIRECTUS_STAFF_ROLE_ID,
  tenantsData,
  personnelData,
  subscriptionPlansData,
  subscriptionsData,
  discountCodesData,
  paymentTransactionsData,
} from '../config.ts';
import { directusFetch, isDirectusCircuitOpen } from '../directus/client.ts';
import {
  syncDirectusSubscriptionPlans,
  syncDirectusDiscountCodes,
  resolveDirectusTenantId,
} from '../directus/sync.ts';
import { getRequestUser, matchesTenant } from '../middlewares/auth.middleware.ts';
import {
  requestZarinpalPayment,
  verifyZarinpalPayment,
} from '../services/zarinpal.service.ts';
import {
  findPlanByIdOrCode,
  findTenantRecord,
  computeEffectiveSubscriptionStatus,
  checkPersonnelQuota,
  checkCustomerQuota,
  validateAndCalculatePricing,
  provisionPaidTransaction,
  assignManualSubscriptionBySuperAdmin,
} from '../services/subscription.service.ts';
import {
  BillingCycle,
  DiscountCode,
  PaymentTransaction,
  SubscriptionPlan,
  TenantSubscriptionStatus,
} from '../types.ts';

const router = Router();

function buildAppBaseUrl(req: Request): string {
  const configured = String(process.env.APP_URL || process.env.PUBLIC_APP_URL || '').trim();
  if (configured) {
    return configured.replace(/\/$/, '');
  }
  const protoHeader = (req.headers['x-forwarded-proto'] as string) || req.protocol || 'http';
  const proto = protoHeader.split(',')[0].trim();
  const hostHeader = (req.headers['x-forwarded-host'] as string) || req.get('host') || 'localhost:3000';
  const host = hostHeader.split(',')[0].trim();
  return `${proto}://${host}`;
}

function normalizeSlug(raw: string): string {
  return String(raw || '')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9-]/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-|-$/g, '');
}

function sanitizeCtaLink(raw: any): string | null {
  const val = String(raw || '').trim();
  if (!val) return null;
  const lower = val.toLowerCase();
  if (
    lower.startsWith('https://') ||
    lower.startsWith('http://') ||
    lower.startsWith('tel:') ||
    lower.startsWith('mailto:')
  ) {
    return val;
  }
  // If user typed a phone number directly (e.g. 02188888888 or +98912...)
  if (/^\+?[\d\s\-()]{5,25}$/.test(val)) {
    return `tel:${val.replace(/[\s\-()]/g, '')}`;
  }
  return null;
}

// ============================================================
// PUBLIC STOREFRONT & CHECKOUT ENDPOINTS
// ============================================================

// GET /api/billing/plans
router.get('/plans', async (_req: Request, res: Response) => {
  if (directusUrl && directusAdminToken && !isDirectusCircuitOpen()) {
    await syncDirectusSubscriptionPlans();
  }
  const visible = subscriptionPlansData
    .filter((p) => p.is_active && p.is_public)
    .sort((a, b) => Number(a.sort_order || 0) - Number(b.sort_order || 0));
  res.json(visible);
});

// GET /api/billing/check-slug?slug=...
router.get('/check-slug', async (req: Request, res: Response) => {
  const raw = String(req.query.slug || '');
  const normalized = normalizeSlug(raw);
  if (!normalized || normalized.length < 3 || normalized.length > 40) {
    return res.json({
      available: false,
      normalized,
      message: 'شناسه انگلیسی سازمان باید بین ۳ تا ۴۰ کاراکتر (حروف انگلیسی، عدد یا خط تیره) باشد.',
    });
  }
  if (['all', 'default', 'admin', 'api', 'billing', 'system', 'root'].includes(normalized)) {
    return res.json({
      available: false,
      normalized,
      message: 'این شناسه رزرو شده است. لطفاً نام دیگری انتخاب کنید.',
    });
  }

  let exists = tenantsData.some((t) => t.slug && t.slug.toLowerCase() === normalized);
  if (!exists && directusUrl && directusAdminToken && !isDirectusCircuitOpen()) {
    const checkRes = await directusFetch(
      `/items/tenants?filter[slug][_ieq]=${encodeURIComponent(normalized)}&fields=id&limit=1`
    ).catch(() => null);
    if (checkRes?.data && Array.isArray(checkRes.data) && checkRes.data.length > 0) {
      exists = true;
    }
  }

  res.json({
    available: !exists,
    normalized,
    message: exists ? 'این شناسه قبلاً توسط سازمان دیگری ثبت شده است.' : 'این شناسه قابل استفاده است.',
  });
});

// POST /api/billing/validate-discount
router.post('/validate-discount', async (req: Request, res: Response) => {
  const { code, plan_id, billing_cycle, transaction_type, tenant_id } = req.body || {};
  const plan = await findPlanByIdOrCode(String(plan_id || ''));
  if (!plan || !plan.is_active) {
    return res.status(404).json({ valid: false, error: 'پلن انتخاب‌شده یافت نشد.' });
  }
  if (plan.is_custom_pricing) {
    return res.status(400).json({
      valid: false,
      error: 'این پلن به صورت سفارشی و توافقی ارائه می‌شود و امکان پرداخت آنلاین مستقیم ندارد.',
    });
  }

  const cycle: BillingCycle = ['monthly', 'quarterly', 'yearly', 'trial'].includes(billing_cycle)
    ? billing_cycle
    : 'monthly';

  const txType: 'new_tenant' | 'renewal' | 'upgrade' =
    transaction_type === 'renewal' || transaction_type === 'upgrade'
      ? transaction_type
      : 'new_tenant';

  let targetTenant = null;
  if (txType !== 'new_tenant') {
    const reqUser = getRequestUser(req);
    const requestedTid = String(tenant_id || (reqUser.isAuthenticated ? reqUser.tenantId : '') || '').trim();
    if (
      reqUser.isAuthenticated &&
      requestedTid &&
      requestedTid !== 'all' &&
      (reqUser.isSuperAdmin || reqUser.allowedTenantIds.some((aid) => matchesTenant(aid, requestedTid)))
    ) {
      targetTenant = findTenantRecord(requestedTid);
    }
  }

  const pricing = await validateAndCalculatePricing({
    plan,
    billingCycle: cycle,
    discountCodeStr: code,
    transactionType: txType,
    tenant: targetTenant,
  });

  if (pricing.discountError) {
    return res.status(400).json({
      valid: false,
      error: pricing.discountError,
      subscription_amount: pricing.subscriptionAmount,
      setup_fee_amount: pricing.setupFeeAmount,
      raw_setup_fee: pricing.rawSetupFee,
      setup_fee_waived_on_yearly: pricing.setupFeeWaivedOnYearly,
      setup_fee_already_paid: pricing.setupFeeAlreadyPaid,
      setup_fee_waived_on_trial: pricing.setupFeeWaivedOnTrial,
      base_amount: pricing.baseAmount,
      discount_amount: 0,
      final_amount: pricing.baseAmount,
    });
  }

  return res.json({
    valid: Boolean(pricing.discountRecord),
    code: pricing.discountRecord?.code || '',
    discount_type: pricing.discountRecord?.discount_type || null,
    value: pricing.discountRecord?.value || 0,
    applies_to: pricing.discountRecord?.applies_to || 'all',
    subscription_amount: pricing.subscriptionAmount,
    setup_fee_amount: pricing.setupFeeAmount,
    raw_setup_fee: pricing.rawSetupFee,
    setup_fee_waived_on_yearly: pricing.setupFeeWaivedOnYearly,
    setup_fee_already_paid: pricing.setupFeeAlreadyPaid,
    setup_fee_waived_on_trial: pricing.setupFeeWaivedOnTrial,
    base_amount: pricing.baseAmount,
    discount_amount: pricing.discountAmount,
    tax_amount: pricing.taxAmount,
    final_amount: pricing.finalAmount,
  });
});

// POST /api/billing/checkout
router.post('/checkout', async (req: Request, res: Response) => {
  const reqUser = getRequestUser(req);
  const body = req.body || {};

  const txType: 'new_tenant' | 'renewal' | 'upgrade' =
    body.transaction_type === 'renewal' || body.transaction_type === 'upgrade'
      ? body.transaction_type
      : 'new_tenant';

  const cycle: BillingCycle = ['monthly', 'quarterly', 'yearly', 'trial'].includes(body.billing_cycle)
    ? body.billing_cycle
    : 'monthly';

  const plan = await findPlanByIdOrCode(String(body.plan_id || ''));
  if (!plan || !plan.is_active) {
    return res.status(404).json({ error: 'پلن انتخاب‌شده معتبر نیست یا غیرفعال شده است.' });
  }

  if (plan.is_custom_pricing) {
    return res.status(400).json({
      error: 'CUSTOM_PRICING_PLAN',
      message: 'این پلن به صورت سفارشی و توافقی ارائه می‌شود. لطفاً برای فعال‌سازی با واحد فروش تماس بگیرید.',
    });
  }

  if (cycle === 'trial' && (!plan.trial_days || Number(plan.trial_days) <= 0)) {
    return res.status(400).json({ error: 'دوره آزمایشی رایگان برای این پلن فعال نیست.' });
  }

  let buyerUserId: string | null = reqUser.isAuthenticated ? reqUser.userId || reqUser.personnelId : null;
  let buyerName = String(body.buyer_name || reqUser.userName || '').trim();
  let buyerEmail = String(body.buyer_email || reqUser.userEmail || '').trim().toLowerCase();
  let buyerPhone = String(body.buyer_phone || '').trim();
  let targetTenantId: string | null = null;
  let existingTenantForPricing: any = null;
  let checkoutPayload: Record<string, any> = {};

  if (txType === 'new_tenant') {
    const companyName = String(body.company_name || '').trim();
    const slug = normalizeSlug(body.slug || '');
    const companyPhone = String(body.company_phone || buyerPhone || '').trim();
    const companyAddress = String(body.company_address || '').trim();

    if (!companyName || companyName.length < 2) {
      return res.status(400).json({ error: 'نام سازمان یا شرکت الزامی است (حداقل ۲ کاراکتر).' });
    }
    if (!slug || slug.length < 3 || slug.length > 40) {
      return res.status(400).json({ error: 'شناسه انگلیسی سازمان باید بین ۳ تا ۴۰ کاراکتر باشد.' });
    }
    if (['all', 'default', 'admin', 'api', 'billing', 'system', 'root'].includes(slug)) {
      return res.status(400).json({ error: 'این شناسه انگلیسی رزرو شده است.' });
    }

    // Check slug availability
    let slugTaken = tenantsData.some((t) => t.slug && t.slug.toLowerCase() === slug);
    if (!slugTaken && directusUrl && directusAdminToken && !isDirectusCircuitOpen()) {
      const sRes = await directusFetch(
        `/items/tenants?filter[slug][_ieq]=${encodeURIComponent(slug)}&fields=id&limit=1`
      ).catch(() => null);
      if (sRes?.data && Array.isArray(sRes.data) && sRes.data.length > 0) {
        slugTaken = true;
      }
    }
    if (slugTaken) {
      return res.status(409).json({ error: 'این شناسه انگلیسی قبلاً ثبت شده است. لطفاً شناسه دیگری انتخاب کنید.' });
    }

    if (!buyerName) {
      return res.status(400).json({ error: 'نام و نام خانوادگی مدیر سازمان الزامی است.' });
    }
    if (!buyerEmail || !buyerEmail.includes('@')) {
      return res.status(400).json({ error: 'ایمیل معتبر مدیر سازمان الزامی است.' });
    }
    if (!buyerPhone || buyerPhone.replace(/\D/g, '').length < 10) {
      return res.status(400).json({ error: 'شماره موبایل معتبر الزامی است.' });
    }

    // For unauthenticated buyers, create the Directus user account immediately (so password is hashed by Directus and NEVER stored in checkout_payload)
    if (!reqUser.isAuthenticated) {
      const password = String(body.buyer_password || '');
      if (password.length < 6) {
        return res.status(400).json({ error: 'رمز عبور حساب مدیریت باید حداقل ۶ کاراکتر باشد.' });
      }

      if (directusUrl && directusAdminToken && !isDirectusCircuitOpen()) {
        const existingU = await directusFetch(
          `/users?filter[email][_ieq]=${encodeURIComponent(buyerEmail)}&fields=id&limit=1`
        ).catch(() => null);
        if (existingU?.data && Array.isArray(existingU.data) && existingU.data.length > 0) {
          return res.status(409).json({
            error: 'EMAIL_EXISTS',
            message: 'این ایمیل قبلاً در سامانه ثبت شده است. لطفاً ابتدا وارد حساب خود شوید و سپس سازمان جدید خریداری کنید.',
          });
        }

        const parts = buyerName.split(' ');
        const firstName = parts[0] || 'مدیر';
        const lastName = parts.slice(1).join(' ') || companyName;

        try {
          const createdU = await directusFetch('/users', {
            method: 'POST',
            body: JSON.stringify({
              email: buyerEmail,
              password,
              first_name: firstName,
              last_name: lastName,
              role: DIRECTUS_STAFF_ROLE_ID, // Never Directus Super Admin role!
              status: 'active',
            }),
          });
          if (createdU?.data?.id) {
            buyerUserId = String(createdU.data.id);
          }
        } catch (uErr: any) {
          return res.status(400).json({
            error: 'USER_CREATE_FAILED',
            message: `خطا در ایجاد حساب کاربری: ${uErr.message || 'مشکل در ارتباط با سرور'}`,
          });
        }
      } else {
        const localExists = personnelData.some(
          (p) => p.email && p.email.toLowerCase() === buyerEmail
        );
        if (localExists) {
          return res.status(409).json({
            error: 'EMAIL_EXISTS',
            message: 'این ایمیل قبلاً در سامانه ثبت شده است. لطفاً ابتدا وارد حساب خود شوید.',
          });
        }
        buyerUserId = `u-${crypto.randomUUID()}`;
      }
    }

    checkoutPayload = {
      company_name: companyName,
      slug,
      company_phone: companyPhone,
      company_address: companyAddress,
      buyer_name: buyerName,
      buyer_email: buyerEmail,
      buyer_phone: buyerPhone,
      buyer_username: String(body.buyer_username || buyerEmail.split('@')[0]).trim(),
    };
  } else {
    // Renewal or Upgrade
    if (!reqUser.isAuthenticated || !reqUser.isAdmin) {
      return res.status(403).json({
        error: 'FORBIDDEN',
        message: 'فقط مدیر سازمان مجاز به تمدید یا ارتقای اشتراک است.',
      });
    }

    const requestedTid = String(body.tenant_id || reqUser.tenantId || '').trim();
    if (!requestedTid || requestedTid === 'all') {
      return res.status(400).json({ error: 'لطفاً سازمان مورد نظر جهت تمدید یا ارتقا را مشخص کنید.' });
    }
    if (
      !reqUser.isSuperAdmin &&
      !reqUser.allowedTenantIds.some((aid) => matchesTenant(aid, requestedTid))
    ) {
      return res.status(403).json({
        error: 'FORBIDDEN_TENANT',
        message: 'شما مجاز به مدیریت اشتراک سازمان دیگر نیستید.',
      });
    }

    const existingTenant = findTenantRecord(requestedTid);
    if (!existingTenant) {
      return res.status(404).json({ error: 'سازمان مورد نظر یافت نشد.' });
    }
    if (cycle === 'trial' && existingTenant.trial_used) {
      return res.status(400).json({ error: 'دوره آزمایشی رایگان قبلاً برای این سازمان استفاده شده است.' });
    }

    targetTenantId = existingTenant.id;
    existingTenantForPricing = existingTenant;
    const pSelf = personnelData.find((p) => String(p.id) === String(reqUser.personnelId));
    buyerName = buyerName || pSelf?.name || existingTenant.name;
    buyerEmail = buyerEmail || pSelf?.email || '';
    buyerPhone = buyerPhone || pSelf?.phone || existingTenant.phone || '';
    checkoutPayload = {
      company_name: existingTenant.name,
      slug: existingTenant.slug || '',
      previous_plan_id: existingTenant.plan_id || null,
    };
  }

  // Server-side authoritative price calculation (includes one-time setup fee when applicable)
  const pricing = await validateAndCalculatePricing({
    plan,
    billingCycle: cycle,
    discountCodeStr: body.discount_code,
    transactionType: txType,
    tenant: existingTenantForPricing,
  });

  if (body.discount_code && pricing.discountError) {
    return res.status(400).json({ error: pricing.discountError });
  }

  const orderCode = `ORD-${Date.now().toString(36).toUpperCase()}-${crypto
    .randomBytes(2)
    .toString('hex')
    .toUpperCase()}`;
  const nowIso = new Date().toISOString();

  const txCreateBody: Record<string, any> = {
    order_code: orderCode,
    transaction_type: txType,
    tenant_id: targetTenantId ? resolveDirectusTenantId(targetTenantId) ?? targetTenantId : null,
    plan_id: plan.id,
    billing_cycle: cycle,
    buyer_user_id: buyerUserId,
    buyer_name: buyerName,
    buyer_email: buyerEmail,
    buyer_phone: buyerPhone,
    gateway: 'zarinpal',
    subscription_amount: pricing.subscriptionAmount,
    setup_fee_amount: pricing.setupFeeAmount,
    base_amount: pricing.baseAmount,
    discount_code_id: pricing.discountRecord?.id || null,
    discount_amount: pricing.discountAmount,
    tax_amount: pricing.taxAmount,
    final_amount: pricing.finalAmount,
    status: pricing.finalAmount === 0 ? 'paid' : 'pending',
    provisioning_status: 'not_started',
    checkout_payload: checkoutPayload,
    paid_at: pricing.finalAmount === 0 ? nowIso : null,
    verified_at: pricing.finalAmount === 0 ? nowIso : null,
    ref_id: pricing.finalAmount === 0 ? `FREE-${orderCode}` : null,
  };

  let txId: string = crypto.randomUUID();
  if (directusUrl && directusAdminToken && !isDirectusCircuitOpen()) {
    try {
      const createdTx = await directusFetch('/items/payment_transactions', {
        method: 'POST',
        body: JSON.stringify(txCreateBody),
      });
      if (createdTx?.data?.id) {
        txId = String(createdTx.data.id);
      }
    } catch (err: any) {
      console.warn('Directus payment_transactions create warning:', err.message);
    }
  }

  const txRecord: PaymentTransaction = {
    id: txId,
    order_code: orderCode,
    transaction_type: txType,
    tenant_id: targetTenantId,
    subscription_id: null,
    plan_id: plan.id,
    billing_cycle: cycle,
    buyer_user_id: buyerUserId,
    buyer_name: buyerName,
    buyer_email: buyerEmail,
    buyer_phone: buyerPhone,
    gateway: 'zarinpal',
    authority: null,
    ref_id: txCreateBody.ref_id,
    card_pan: null,
    subscription_amount: pricing.subscriptionAmount,
    setup_fee_amount: pricing.setupFeeAmount,
    base_amount: pricing.baseAmount,
    discount_code_id: pricing.discountRecord?.id || null,
    discount_amount: pricing.discountAmount,
    tax_amount: pricing.taxAmount,
    final_amount: pricing.finalAmount,
    status: txCreateBody.status,
    provisioning_status: 'not_started',
    provisioning_error: null,
    checkout_payload: checkoutPayload,
    gateway_response: null,
    paid_at: txCreateBody.paid_at,
    verified_at: txCreateBody.verified_at,
    date_created: nowIso,
  };
  paymentTransactionsData.unshift(txRecord);

  // Instant provisioning for 0-Toman orders (free trial or 100% discount)
  if (pricing.finalAmount === 0) {
    try {
      const result = await provisionPaidTransaction(txId);
      return res.status(201).json({
        success: true,
        instant: true,
        order_code: orderCode,
        status: 'paid',
        provisioning_status: 'completed',
        tenant: result.tenant,
        subscription: result.subscription,
        message:
          txType === 'new_tenant'
            ? 'سازمان جدید و اشتراک شما با موفقیت فعال شد!'
            : 'اشتراک سازمان شما با موفقیت بروزرسانی شد!',
      });
    } catch (provErr: any) {
      return res.status(500).json({
        error: 'PROVISION_FAILED',
        order_code: orderCode,
        message: provErr?.message || 'خطا در فعال‌سازی خودکار اشتراک.',
      });
    }
  }

  // Request Zarinpal payment link
  const baseUrl = buildAppBaseUrl(req);
  const callbackUrl = `${baseUrl}/api/billing/callback?order=${encodeURIComponent(orderCode)}`;
  const description =
    txType === 'new_tenant'
      ? `خرید اشتراک ${plan.name} آلفادسک - ${checkoutPayload.company_name}`
      : `تمدید/ارتقا اشتراک ${plan.name} آلفادسک - ${checkoutPayload.company_name}`;

  try {
    const zp = await requestZarinpalPayment({
      amountToman: pricing.finalAmount,
      description,
      callbackUrl,
      mobile: buyerPhone,
      email: buyerEmail,
      orderId: orderCode,
    });

    txRecord.authority = zp.authority;
    txRecord.gateway_response = zp.raw;

    if (directusUrl && directusAdminToken && !isDirectusCircuitOpen()) {
      await directusFetch(`/items/payment_transactions/${encodeURIComponent(txId)}`, {
        method: 'PATCH',
        body: JSON.stringify({
          authority: zp.authority,
          gateway_response: zp.raw,
        }),
      }).catch(() => {});
    }

    return res.status(201).json({
      success: true,
      instant: false,
      order_code: orderCode,
      authority: zp.authority,
      payment_url: zp.paymentUrl,
      subscription_amount: pricing.subscriptionAmount,
      setup_fee_amount: pricing.setupFeeAmount,
      base_amount: pricing.baseAmount,
      discount_amount: pricing.discountAmount,
      final_amount: pricing.finalAmount,
    });
  } catch (zpErr: any) {
    txRecord.status = 'failed';
    txRecord.provisioning_error = zpErr?.message || 'خطای اتصال به زرین‌پال';
    if (directusUrl && directusAdminToken && !isDirectusCircuitOpen()) {
      await directusFetch(`/items/payment_transactions/${encodeURIComponent(txId)}`, {
        method: 'PATCH',
        body: JSON.stringify({
          status: 'failed',
          provisioning_error: txRecord.provisioning_error,
        }),
      }).catch(() => {});
    }
    return res.status(502).json({
      error: 'GATEWAY_ERROR',
      order_code: orderCode,
      message: zpErr?.message || 'خطا در اتصال به درگاه زرین‌پال. لطفاً مجدداً تلاش کنید.',
    });
  }
});

// GET /api/billing/callback (Zarinpal browser redirect callback)
router.get('/callback', async (req: Request, res: Response) => {
  const authority = String(req.query.Authority || req.query.authority || '').trim();
  const statusParam = String(req.query.Status || req.query.status || '').trim().toUpperCase();
  const orderParam = String(req.query.order || '').trim();

  let tx: PaymentTransaction | null = null;

  if (directusUrl && directusAdminToken && !isDirectusCircuitOpen()) {
    try {
      if (authority) {
        const byAuth = await directusFetch(
          `/items/payment_transactions?filter[authority][_eq]=${encodeURIComponent(authority)}&limit=1`
        ).catch(() => null);
        if (byAuth?.data?.[0]) tx = { ...byAuth.data[0], id: String(byAuth.data[0].id) };
      }
      if (!tx && orderParam) {
        const byOrder = await directusFetch(
          `/items/payment_transactions?filter[order_code][_eq]=${encodeURIComponent(orderParam)}&limit=1`
        ).catch(() => null);
        if (byOrder?.data?.[0]) tx = { ...byOrder.data[0], id: String(byOrder.data[0].id) };
      }
    } catch {}
  }

  if (!tx) {
    tx =
      paymentTransactionsData.find(
        (t) =>
          (authority && t.authority === authority) ||
          (orderParam && t.order_code === orderParam)
      ) || null;
  }

  if (!tx) {
    return res.redirect('/?billing_result=1&status=not_found');
  }

  const orderCodeEnc = encodeURIComponent(tx.order_code);

  // Idempotent guard if browser refreshed callback URL after completion
  if (tx.status === 'paid' && tx.provisioning_status === 'completed') {
    return res.redirect(`/?billing_result=1&order=${orderCodeEnc}&status=success`);
  }

  const updateTx = async (patch: Record<string, any>) => {
    const idx = paymentTransactionsData.findIndex((t) => String(t.id) === String(tx!.id));
    if (idx !== -1) {
      paymentTransactionsData[idx] = { ...paymentTransactionsData[idx], ...patch };
    }
    Object.assign(tx!, patch);
    if (directusUrl && directusAdminToken && !isDirectusCircuitOpen()) {
      await directusFetch(`/items/payment_transactions/${encodeURIComponent(tx!.id)}`, {
        method: 'PATCH',
        body: JSON.stringify(patch),
      }).catch(() => {});
    }
  };

  if (statusParam !== 'OK' || !authority) {
    await updateTx({ status: 'cancelled' });
    return res.redirect(`/?billing_result=1&order=${orderCodeEnc}&status=cancelled`);
  }

  try {
    const verifyRes = await verifyZarinpalPayment({
      authority,
      amountToman: Number(tx.final_amount || 0),
    });

    if (!verifyRes.verified) {
      await updateTx({
        status: 'failed',
        gateway_response: verifyRes.raw,
      });
      return res.redirect(`/?billing_result=1&order=${orderCodeEnc}&status=failed`);
    }

    const nowIso = new Date().toISOString();
    await updateTx({
      status: 'paid',
      ref_id: verifyRes.refId,
      card_pan: verifyRes.cardPan,
      paid_at: nowIso,
      verified_at: nowIso,
      gateway_response: verifyRes.raw,
    });

    try {
      await provisionPaidTransaction(tx.id);
      return res.redirect(`/?billing_result=1&order=${orderCodeEnc}&status=success`);
    } catch (provErr: any) {
      console.error('[Billing] Paid transaction provisioning error:', provErr?.message || provErr);
      return res.redirect(`/?billing_result=1&order=${orderCodeEnc}&status=provision_pending`);
    }
  } catch (err: any) {
    console.error('[Billing] Zarinpal verify error:', err?.message || err);
    await updateTx({
      status: 'failed',
      provisioning_error: err?.message || 'خطا در تایید پرداخت با زرین‌پال',
    });
    return res.redirect(`/?billing_result=1&order=${orderCodeEnc}&status=failed`);
  }
});

// GET /api/billing/order-status?order=... (Safe public receipt summary)
router.get('/order-status', async (req: Request, res: Response) => {
  const orderCode = String(req.query.order || '').trim();
  if (!orderCode) {
    return res.status(400).json({ error: 'کد سفارش الزامی است.' });
  }

  let tx: PaymentTransaction | null = null;
  if (directusUrl && directusAdminToken && !isDirectusCircuitOpen()) {
    const dRes = await directusFetch(
      `/items/payment_transactions?filter[order_code][_eq]=${encodeURIComponent(orderCode)}&limit=1`
    ).catch(() => null);
    if (dRes?.data?.[0]) tx = { ...dRes.data[0], id: String(dRes.data[0].id) };
  }
  if (!tx) {
    tx = paymentTransactionsData.find((t) => t.order_code === orderCode) || null;
  }
  if (!tx) {
    return res.status(404).json({ error: 'سفارشی با این کد یافت نشد.' });
  }

  const tenant = tx.tenant_id ? findTenantRecord(String(tx.tenant_id)) : null;
  const plan = tx.plan_id ? await findPlanByIdOrCode(String(tx.plan_id)) : null;
  const payload = (tx.checkout_payload || {}) as Record<string, any>;

  return res.json({
    order_code: tx.order_code,
    transaction_type: tx.transaction_type,
    status: tx.status,
    provisioning_status: tx.provisioning_status,
    ref_id: tx.ref_id || null,
    subscription_amount: Number(tx.subscription_amount ?? tx.base_amount ?? 0),
    setup_fee_amount: Number(tx.setup_fee_amount || 0),
    discount_amount: Number(tx.discount_amount || 0),
    final_amount: Number(tx.final_amount || 0),
    plan_name: plan?.name || '',
    billing_cycle: tx.billing_cycle,
    tenant_name: tenant?.name || payload.company_name || '',
    tenant_slug: tenant?.slug || payload.slug || '',
    expires_at: tenant?.subscription_expires_at || null,
    paid_at: tx.paid_at || null,
  });
});

// ============================================================
// TENANT ADMIN SUBSCRIPTION ENDPOINT
// ============================================================

// GET /api/billing/my-subscription
router.get('/my-subscription', async (req: Request, res: Response) => {
  const reqUser = getRequestUser(req);
  if (!reqUser.isAuthenticated) {
    return res.status(401).json({ error: 'UNAUTHORIZED', message: 'لطفاً وارد حساب کاربری خود شوید.' });
  }

  const requestedTid =
    (typeof req.query.tenant_id === 'string' && req.query.tenant_id.trim()) || reqUser.tenantId;

  let targetTid = requestedTid;
  if (!reqUser.isSuperAdmin) {
    const matched = reqUser.allowedTenantIds.find((aid) => matchesTenant(aid, requestedTid));
    targetTid = matched || reqUser.tenantId;
  } else if (targetTid === 'all') {
    targetTid = tenantsData[0]?.id || '1';
  }

  const tenant = findTenantRecord(targetTid);
  if (!tenant) {
    return res.status(404).json({ error: 'سازمان مورد نظر یافت نشد.' });
  }

  const effective = computeEffectiveSubscriptionStatus(tenant);
  const plan = tenant.plan_id ? await findPlanByIdOrCode(String(tenant.plan_id)) : null;
  const [personnelQuota, customerQuota] = await Promise.all([
    checkPersonnelQuota(tenant.id),
    checkCustomerQuota(tenant.id),
  ]);

  let subs = subscriptionsData.filter((s) => matchesTenant(s.tenant_id, tenant.id));
  let txs = paymentTransactionsData.filter((t) => t.tenant_id && matchesTenant(t.tenant_id, tenant.id));

  if (directusUrl && directusAdminToken && !isDirectusCircuitOpen()) {
    const resolvedNum = resolveDirectusTenantId(tenant.id) ?? tenant.id;
    const [subsRes, txsRes] = await Promise.all([
      directusFetch(
        `/items/subscriptions?filter[tenant_id][_eq]=${encodeURIComponent(String(resolvedNum))}&sort=-date_created&limit=50`
      ).catch(() => null),
      directusFetch(
        `/items/payment_transactions?filter[tenant_id][_eq]=${encodeURIComponent(String(resolvedNum))}&sort=-date_created&limit=50`
      ).catch(() => null),
    ]);
    if (subsRes?.data && Array.isArray(subsRes.data)) subs = subsRes.data;
    if (txsRes?.data && Array.isArray(txsRes.data)) txs = txsRes.data;
  }

  res.json({
    tenant,
    plan,
    effective_status: effective.status,
    days_remaining: effective.daysRemaining,
    grace_days_remaining: effective.graceDaysRemaining,
    is_write_allowed: effective.isWriteAllowed,
    is_suspended: effective.isSuspended,
    reason: effective.reason || null,
    usage: {
      personnel_current: personnelQuota.current,
      personnel_max: personnelQuota.max,
      customers_current: customerQuota.current,
      customers_max: customerQuota.max,
    },
    enabled_modules: tenant.enabled_modules || plan?.enabled_modules || [],
    subscriptions: subs,
    transactions: txs,
  });
});

// ============================================================
// SUPER ADMIN SAAS MANAGEMENT ENDPOINTS
// ============================================================

function requireSuperAdmin(req: Request, res: Response): boolean {
  const reqUser = getRequestUser(req);
  if (!reqUser.isSuperAdmin) {
    res.status(403).json({
      error: 'FORBIDDEN',
      message: 'این بخش منحصراً در اختیار سوپر ادمین سامانه است.',
    });
    return false;
  }
  return true;
}

// --- Plans CRUD ---
router.get('/admin/plans', async (req: Request, res: Response) => {
  if (!requireSuperAdmin(req, res)) return;
  if (directusUrl && directusAdminToken && !isDirectusCircuitOpen()) {
    await syncDirectusSubscriptionPlans();
  }
  res.json(
    [...subscriptionPlansData].sort(
      (a, b) => Number(a.sort_order || 0) - Number(b.sort_order || 0)
    )
  );
});

router.post('/admin/plans', async (req: Request, res: Response) => {
  if (!requireSuperAdmin(req, res)) return;
  const b = req.body || {};
  if (!b.name || !b.code) {
    return res.status(400).json({ error: 'نام و کد انگلیسی پلن الزامی است.' });
  }

  const payload: Record<string, any> = {
    code: normalizeSlug(b.code),
    name: String(b.name).trim(),
    description: String(b.description || '').trim(),
    price_monthly: Number(b.price_monthly || 0),
    price_quarterly: Number(b.price_quarterly ?? Number(b.price_monthly || 0) * 3),
    price_yearly: Number(b.price_yearly ?? Number(b.price_monthly || 0) * 10),
    setup_fee: Math.max(0, Number(b.setup_fee || 0)),
    waive_setup_fee_on_yearly: Boolean(b.waive_setup_fee_on_yearly),
    setup_fee_description: b.setup_fee_description ? String(b.setup_fee_description).trim() : null,
    is_custom_pricing: Boolean(b.is_custom_pricing),
    custom_price_label: b.custom_price_label ? String(b.custom_price_label).trim() : null,
    cta_label: b.cta_label ? String(b.cta_label).trim() : null,
    cta_link: sanitizeCtaLink(b.cta_link),
    trial_days: Number(b.trial_days || 0),
    max_personnel: b.max_personnel !== '' && b.max_personnel !== null && b.max_personnel !== undefined ? Number(b.max_personnel) : null,
    max_customers: b.max_customers !== '' && b.max_customers !== null && b.max_customers !== undefined ? Number(b.max_customers) : null,
    max_storage_mb: b.max_storage_mb !== '' && b.max_storage_mb !== null && b.max_storage_mb !== undefined ? Number(b.max_storage_mb) : null,
    enabled_modules: Array.isArray(b.enabled_modules) ? b.enabled_modules : [],
    features_list: Array.isArray(b.features_list) ? b.features_list : [],
    is_public: b.is_public !== false,
    is_active: b.is_active !== false,
    sort_order: Number(b.sort_order || 1),
  };

  if (directusUrl && directusAdminToken && !isDirectusCircuitOpen()) {
    try {
      const created = await directusFetch('/items/subscription_plans', {
        method: 'POST',
        body: JSON.stringify(payload),
      });
      if (created?.data) {
        const plan: SubscriptionPlan = { ...payload, ...created.data, id: String(created.data.id) } as any;
        subscriptionPlansData.push(plan);
        return res.status(201).json(plan);
      }
    } catch (err: any) {
      return res.status(500).json({ error: err.message });
    }
  }

  const localPlan: SubscriptionPlan = { id: `plan-${Date.now()}`, ...payload } as any;
  subscriptionPlansData.push(localPlan);
  res.status(201).json(localPlan);
});

router.patch('/admin/plans/:id', async (req: Request, res: Response) => {
  if (!requireSuperAdmin(req, res)) return;
  const { id } = req.params;
  const b = req.body || {};
  const patch: Record<string, any> = {};

  if (b.code !== undefined) patch.code = normalizeSlug(b.code);
  if (b.name !== undefined) patch.name = String(b.name).trim();
  if (b.description !== undefined) patch.description = String(b.description || '').trim();
  if (b.price_monthly !== undefined) patch.price_monthly = Number(b.price_monthly || 0);
  if (b.price_quarterly !== undefined) patch.price_quarterly = Number(b.price_quarterly || 0);
  if (b.price_yearly !== undefined) patch.price_yearly = Number(b.price_yearly || 0);
  if (b.setup_fee !== undefined) patch.setup_fee = Math.max(0, Number(b.setup_fee || 0));
  if (b.waive_setup_fee_on_yearly !== undefined) patch.waive_setup_fee_on_yearly = Boolean(b.waive_setup_fee_on_yearly);
  if (b.setup_fee_description !== undefined) {
    patch.setup_fee_description = b.setup_fee_description ? String(b.setup_fee_description).trim() : null;
  }
  if (b.is_custom_pricing !== undefined) patch.is_custom_pricing = Boolean(b.is_custom_pricing);
  if (b.custom_price_label !== undefined) {
    patch.custom_price_label = b.custom_price_label ? String(b.custom_price_label).trim() : null;
  }
  if (b.cta_label !== undefined) {
    patch.cta_label = b.cta_label ? String(b.cta_label).trim() : null;
  }
  if (b.cta_link !== undefined) {
    patch.cta_link = sanitizeCtaLink(b.cta_link);
  }
  if (b.trial_days !== undefined) patch.trial_days = Number(b.trial_days || 0);
  if (b.max_personnel !== undefined) patch.max_personnel = b.max_personnel === '' || b.max_personnel === null ? null : Number(b.max_personnel);
  if (b.max_customers !== undefined) patch.max_customers = b.max_customers === '' || b.max_customers === null ? null : Number(b.max_customers);
  if (b.max_storage_mb !== undefined) patch.max_storage_mb = b.max_storage_mb === '' || b.max_storage_mb === null ? null : Number(b.max_storage_mb);
  if (b.enabled_modules !== undefined) patch.enabled_modules = Array.isArray(b.enabled_modules) ? b.enabled_modules : [];
  if (b.features_list !== undefined) patch.features_list = Array.isArray(b.features_list) ? b.features_list : [];
  if (b.is_public !== undefined) patch.is_public = Boolean(b.is_public);
  if (b.is_active !== undefined) patch.is_active = Boolean(b.is_active);
  if (b.sort_order !== undefined) patch.sort_order = Number(b.sort_order || 0);

  if (directusUrl && directusAdminToken && !isDirectusCircuitOpen()) {
    try {
      await directusFetch(`/items/subscription_plans/${encodeURIComponent(id)}`, {
        method: 'PATCH',
        body: JSON.stringify(patch),
      });
    } catch (err: any) {
      return res.status(500).json({ error: err.message });
    }
  }

  const idx = subscriptionPlansData.findIndex((p) => String(p.id) === String(id));
  if (idx !== -1) {
    subscriptionPlansData[idx] = { ...subscriptionPlansData[idx], ...patch };
    return res.json(subscriptionPlansData[idx]);
  }
  res.json({ id, ...patch });
});

router.delete('/admin/plans/:id', async (req: Request, res: Response) => {
  if (!requireSuperAdmin(req, res)) return;
  const { id } = req.params;
  if (directusUrl && directusAdminToken && !isDirectusCircuitOpen()) {
    await directusFetch(`/items/subscription_plans/${encodeURIComponent(id)}`, {
      method: 'DELETE',
    }).catch(() => {});
  }
  const idx = subscriptionPlansData.findIndex((p) => String(p.id) === String(id));
  if (idx !== -1) subscriptionPlansData.splice(idx, 1);
  res.json({ success: true });
});

// --- Discount Codes CRUD ---
router.get('/admin/discounts', async (req: Request, res: Response) => {
  if (!requireSuperAdmin(req, res)) return;
  if (directusUrl && directusAdminToken && !isDirectusCircuitOpen()) {
    await syncDirectusDiscountCodes();
  }
  res.json(discountCodesData);
});

router.post('/admin/discounts', async (req: Request, res: Response) => {
  if (!requireSuperAdmin(req, res)) return;
  const b = req.body || {};
  const cleanCode = String(b.code || '').trim().toUpperCase();
  if (!cleanCode) {
    return res.status(400).json({ error: 'کد تخفیف الزامی است.' });
  }

  const rawAppliesTo = String(b.applies_to || 'all').trim();
  const normalizedAppliesTo =
    rawAppliesTo === 'subscription_only' || rawAppliesTo === 'setup_fee_only'
      ? rawAppliesTo
      : 'all';

  const payload: Record<string, any> = {
    code: cleanCode,
    discount_type: b.discount_type === 'fixed' ? 'fixed' : 'percent',
    value: Number(b.value || 0),
    applies_to: normalizedAppliesTo,
    max_discount_amount: b.max_discount_amount ? Number(b.max_discount_amount) : null,
    usage_limit: b.usage_limit ? Number(b.usage_limit) : null,
    used_count: 0,
    valid_from: b.valid_from || null,
    valid_until: b.valid_until || null,
    applicable_plan_ids: Array.isArray(b.applicable_plan_ids) ? b.applicable_plan_ids : [],
    is_active: b.is_active !== false,
  };

  if (directusUrl && directusAdminToken && !isDirectusCircuitOpen()) {
    try {
      const created = await directusFetch('/items/discount_codes', {
        method: 'POST',
        body: JSON.stringify(payload),
      });
      if (created?.data) {
        const dc: DiscountCode = { ...payload, ...created.data, id: String(created.data.id) } as any;
        discountCodesData.unshift(dc);
        return res.status(201).json(dc);
      }
    } catch (err: any) {
      return res.status(500).json({ error: err.message });
    }
  }

  const localDc: DiscountCode = { id: `dc-${Date.now()}`, ...payload } as any;
  discountCodesData.unshift(localDc);
  res.status(201).json(localDc);
});

router.patch('/admin/discounts/:id', async (req: Request, res: Response) => {
  if (!requireSuperAdmin(req, res)) return;
  const { id } = req.params;
  const b = req.body || {};
  const patch: Record<string, any> = {};

  if (b.code !== undefined) patch.code = String(b.code).trim().toUpperCase();
  if (b.discount_type !== undefined) patch.discount_type = b.discount_type === 'fixed' ? 'fixed' : 'percent';
  if (b.value !== undefined) patch.value = Number(b.value || 0);
  if (b.applies_to !== undefined) {
    const raw = String(b.applies_to || 'all').trim();
    patch.applies_to = raw === 'subscription_only' || raw === 'setup_fee_only' ? raw : 'all';
  }
  if (b.max_discount_amount !== undefined) patch.max_discount_amount = b.max_discount_amount ? Number(b.max_discount_amount) : null;
  if (b.usage_limit !== undefined) patch.usage_limit = b.usage_limit ? Number(b.usage_limit) : null;
  if (b.valid_from !== undefined) patch.valid_from = b.valid_from || null;
  if (b.valid_until !== undefined) patch.valid_until = b.valid_until || null;
  if (b.applicable_plan_ids !== undefined) patch.applicable_plan_ids = Array.isArray(b.applicable_plan_ids) ? b.applicable_plan_ids : [];
  if (b.is_active !== undefined) patch.is_active = Boolean(b.is_active);

  if (directusUrl && directusAdminToken && !isDirectusCircuitOpen()) {
    try {
      await directusFetch(`/items/discount_codes/${encodeURIComponent(id)}`, {
        method: 'PATCH',
        body: JSON.stringify(patch),
      });
    } catch (err: any) {
      return res.status(500).json({ error: err.message });
    }
  }

  const idx = discountCodesData.findIndex((d) => String(d.id) === String(id));
  if (idx !== -1) {
    discountCodesData[idx] = { ...discountCodesData[idx], ...patch };
    return res.json(discountCodesData[idx]);
  }
  res.json({ id, ...patch });
});

router.delete('/admin/discounts/:id', async (req: Request, res: Response) => {
  if (!requireSuperAdmin(req, res)) return;
  const { id } = req.params;
  if (directusUrl && directusAdminToken && !isDirectusCircuitOpen()) {
    await directusFetch(`/items/discount_codes/${encodeURIComponent(id)}`, {
      method: 'DELETE',
    }).catch(() => {});
  }
  const idx = discountCodesData.findIndex((d) => String(d.id) === String(id));
  if (idx !== -1) discountCodesData.splice(idx, 1);
  res.json({ success: true });
});

// --- Transactions & Provision Retry ---
router.get('/admin/transactions', async (req: Request, res: Response) => {
  if (!requireSuperAdmin(req, res)) return;
  if (directusUrl && directusAdminToken && !isDirectusCircuitOpen()) {
    try {
      const resp = await directusFetch(
        '/items/payment_transactions?sort=-date_created&limit=200'
      ).catch(() => null);
      if (resp?.data && Array.isArray(resp.data)) {
        return res.json(resp.data.map((t: any) => ({ ...t, id: String(t.id) })));
      }
    } catch {}
  }
  res.json(paymentTransactionsData);
});

router.post('/admin/transactions/:id/retry-provision', async (req: Request, res: Response) => {
  if (!requireSuperAdmin(req, res)) return;
  const { id } = req.params;
  try {
    const result = await provisionPaidTransaction(id);
    return res.json({
      success: true,
      alreadyProvisioned: Boolean(result.alreadyProvisioned),
      transaction: result.transaction,
      tenant: result.tenant,
      subscription: result.subscription,
    });
  } catch (err: any) {
    return res.status(400).json({
      error: 'PROVISION_RETRY_FAILED',
      message: err?.message || 'خطا در تلاش مجدد فعال‌سازی سفارش.',
    });
  }
});

// --- Manual Super Admin Tenant Subscription Assignment / Suspension ---
router.post('/admin/tenants/:tenantId/assign-subscription', async (req: Request, res: Response) => {
  if (!requireSuperAdmin(req, res)) return;
  const { tenantId } = req.params;
  const b = req.body || {};
  const reqUser = getRequestUser(req);

  try {
    const result = await assignManualSubscriptionBySuperAdmin({
      tenantId,
      planId: b.plan_id ?? null,
      billingCycle: b.billing_cycle as BillingCycle,
      durationDays: b.duration_days ? Number(b.duration_days) : undefined,
      statusOverride: b.status_override as TenantSubscriptionStatus,
      maxPersonnel: b.max_personnel !== undefined ? (b.max_personnel === '' || b.max_personnel === null ? null : Number(b.max_personnel)) : undefined,
      maxCustomers: b.max_customers !== undefined ? (b.max_customers === '' || b.max_customers === null ? null : Number(b.max_customers)) : undefined,
      enabledModules: b.enabled_modules !== undefined ? b.enabled_modules : undefined,
      suspendedReason: b.suspended_reason ?? null,
      setupFeePaid: b.setup_fee_paid !== undefined ? Boolean(b.setup_fee_paid) : undefined,
      adminId: reqUser.userId || reqUser.personnelId,
    });
    return res.json({ success: true, ...result });
  } catch (err: any) {
    return res.status(400).json({ error: err?.message || 'خطا در بروزرسانی اشتراک سازمان.' });
  }
});

export default router;
