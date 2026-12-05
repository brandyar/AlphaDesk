import {
  directusUrl,
  directusAdminToken,
  projectSettingsData,
  updateProjectSettingsData,
} from '../config.ts';
import { directusFetch, isDirectusCircuitOpen } from '../directus/client.ts';

export interface ZarinpalRequestInput {
  amountToman: number;
  description: string;
  callbackUrl: string;
  mobile?: string;
  email?: string;
  orderId?: string;
}

export interface ZarinpalRequestResult {
  authority: string;
  paymentUrl: string;
  raw: any;
}

export interface ZarinpalVerifyInput {
  authority: string;
  amountToman: number;
}

export interface ZarinpalVerifyResult {
  verified: boolean;
  alreadyVerified: boolean;
  code: number;
  refId: string;
  cardPan: string;
  raw: any;
}

export function isZarinpalSandbox(): boolean {
  return String(process.env.ZARINPAL_SANDBOX || '').trim().toLowerCase() === 'true';
}

export async function getZarinpalMerchantId(): Promise<string> {
  if (projectSettingsData.zarinpal_merchant && String(projectSettingsData.zarinpal_merchant).trim()) {
    return String(projectSettingsData.zarinpal_merchant).trim();
  }

  if (directusUrl && directusAdminToken && !isDirectusCircuitOpen()) {
    try {
      const resp = await directusFetch('/items/project_settings?limit=1').catch(() => null);
      if (resp?.data) {
        const item = Array.isArray(resp.data) ? resp.data[0] : resp.data;
        if (item) {
          updateProjectSettingsData(item);
          if (item.zarinpal_merchant && String(item.zarinpal_merchant).trim()) {
            return String(item.zarinpal_merchant).trim();
          }
        }
      }
    } catch {}
  }

  return String(process.env.ZARINPAL_MERCHANT || '').trim();
}

function getZarinpalEndpoints() {
  const sandbox = isZarinpalSandbox();
  const baseApi = sandbox
    ? 'https://sandbox.zarinpal.com/pg/v4/payment'
    : 'https://payment.zarinpal.com/pg/v4/payment';
  const startPayBase = sandbox
    ? 'https://sandbox.zarinpal.com/pg/StartPay'
    : 'https://payment.zarinpal.com/pg/StartPay';
  return { baseApi, startPayBase };
}

export async function requestZarinpalPayment(
  input: ZarinpalRequestInput
): Promise<ZarinpalRequestResult> {
  const merchantId = await getZarinpalMerchantId();
  if (!merchantId) {
    throw new Error(
      'مرچنت‌کد درگاه زرین‌پال در تنظیمات سیستم ثبت نشده است. لطفاً با مدیریت سامانه تماس بگیرید.'
    );
  }

  const amount = Math.round(Number(input.amountToman || 0));
  if (!Number.isFinite(amount) || amount < 1000) {
    throw new Error('مبلغ پرداخت برای درگاه زرین‌پال باید حداقل ۱,۰۰۰ تومان باشد.');
  }

  const { baseApi, startPayBase } = getZarinpalEndpoints();
  const metadata: Record<string, string> = {};
  if (input.mobile && input.mobile.trim()) metadata.mobile = input.mobile.trim();
  if (input.email && input.email.trim()) metadata.email = input.email.trim();
  if (input.orderId && input.orderId.trim()) metadata.order_id = input.orderId.trim();

  const body: Record<string, any> = {
    merchant_id: merchantId,
    amount,
    currency: 'IRT',
    callback_url: input.callbackUrl,
    description: (input.description || 'خرید اشتراک سامانه آلفادسک').slice(0, 250),
  };
  if (Object.keys(metadata).length > 0) {
    body.metadata = metadata;
  }

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 15000);
  try {
    const res = await fetch(`${baseApi}/request.json`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json',
      },
      body: JSON.stringify(body),
      signal: controller.signal,
    });

    const json: any = await res.json().catch(() => null);
    const code = Number(json?.data?.code ?? 0);
    const authority = String(json?.data?.authority || '').trim();

    if (!res.ok || code !== 100 || !authority) {
      const errCode = json?.errors?.code || code || res.status;
      const errMsg = json?.errors?.message || 'خطا در برقراری ارتباط با درگاه پرداخت زرین‌پال';
      throw new Error(`خطای درگاه زرین‌پال (${errCode}): ${errMsg}`);
    }

    return {
      authority,
      paymentUrl: `${startPayBase}/${authority}`,
      raw: json,
    };
  } finally {
    clearTimeout(timeout);
  }
}

export async function verifyZarinpalPayment(
  input: ZarinpalVerifyInput
): Promise<ZarinpalVerifyResult> {
  const merchantId = await getZarinpalMerchantId();
  if (!merchantId) {
    throw new Error('مرچنت‌کد درگاه زرین‌پال تنظیم نشده است.');
  }

  const amount = Math.round(Number(input.amountToman || 0));
  const authority = String(input.authority || '').trim();
  if (!authority) {
    throw new Error('کد Authority تراکنش معتبر نیست.');
  }

  const { baseApi } = getZarinpalEndpoints();
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 15000);

  try {
    const res = await fetch(`${baseApi}/verify.json`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json',
      },
      body: JSON.stringify({
        merchant_id: merchantId,
        amount,
        authority,
      }),
      signal: controller.signal,
    });

    const json: any = await res.json().catch(() => null);
    const code = Number(json?.data?.code ?? json?.errors?.code ?? 0);
    const refId = json?.data?.ref_id !== undefined && json?.data?.ref_id !== null
      ? String(json.data.ref_id)
      : '';
    const cardPan = json?.data?.card_pan ? String(json.data.card_pan) : '';

    return {
      verified: code === 100 || code === 101,
      alreadyVerified: code === 101,
      code,
      refId,
      cardPan,
      raw: json,
    };
  } finally {
    clearTimeout(timeout);
  }
}
