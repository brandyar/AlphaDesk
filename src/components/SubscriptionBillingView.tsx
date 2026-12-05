import React, { useEffect, useState } from 'react';
import {
  CreditCard,
  Sparkles,
  Users,
  Briefcase,
  Calendar,
  CheckCircle2,
  AlertTriangle,
  ShieldAlert,
  RefreshCw,
  ArrowUpCircle,
  Receipt,
  Layers,
  Loader2,
} from 'lucide-react';
import { TenantSubscriptionSummary, Tenant } from '../types';
import { fetchMySubscription } from '../api';
import { formatPersianDate, formatPersianDateTime, formatToman, toPersianDigits } from '../utils';

interface SubscriptionBillingViewProps {
  activeTenantId: string;
  onOpenStoreModal: (mode: 'renewal' | 'upgrade', tenant: Tenant | null) => void;
}

const STATUS_BADGE_MAP: Record<
  string,
  { label: string; className: string }
> = {
  active: {
    label: 'فعال',
    className:
      'bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-[#1DB954]/15 dark:text-[#1DB954] dark:border-[#1DB954]/30',
  },
  trialing: {
    label: 'دوره آزمایشی',
    className:
      'bg-sky-50 text-sky-700 border-sky-200 dark:bg-sky-500/15 dark:text-sky-400 dark:border-sky-500/30',
  },
  grace_period: {
    label: 'مهلت تمدید',
    className:
      'bg-amber-50 text-amber-700 border-amber-200 dark:bg-[#F59B23]/15 dark:text-[#F59B23] dark:border-[#F59B23]/30',
  },
  expired: {
    label: 'منقضی شده',
    className:
      'bg-rose-50 text-rose-700 border-rose-200 dark:bg-[#E22134]/15 dark:text-[#E22134] dark:border-[#E22134]/30',
  },
  suspended: {
    label: 'معلق شده',
    className:
      'bg-rose-100 text-rose-800 border-rose-300 dark:bg-red-950/50 dark:text-red-400 dark:border-red-800',
  },
};

const MODULE_LABELS: Record<string, string> = {
  dashboard: 'داشبورد',
  customers: 'مشتریان',
  free_customers: 'حوضچه آزاد',
  reports: 'گزارش‌های مذاکره',
  analytics: 'گزارشات نموداری',
  cold_leads: 'بانک شماره‌ها',
  admin_reports: 'گزارش عملکرد پرسنل',
  payroll: 'حقوق و پورسانت',
  team: 'مدیریت تیم',
  personal_portal: 'پنل شخصی',
};

const TX_STATUS_LABELS: Record<string, { label: string; color: string }> = {
  paid: { label: 'پرداخت موفق', color: 'text-[#1DB954]' },
  pending: { label: 'در انتظار پرداخت', color: 'text-amber-500' },
  failed: { label: 'ناموفق', color: 'text-rose-500' },
  cancelled: { label: 'لغو شده', color: 'text-slate-400' },
  refunded: { label: 'عودت شده', color: 'text-sky-500' },
};

export const SubscriptionBillingView: React.FC<SubscriptionBillingViewProps> = ({
  activeTenantId,
  onOpenStoreModal,
}) => {
  const [summary, setSummary] = useState<TenantSubscriptionSummary | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const loadData = async () => {
    setLoading(true);
    setError('');
    try {
      const data = await fetchMySubscription(
        activeTenantId && activeTenantId !== 'all' ? activeTenantId : undefined
      );
      setSummary(data);
    } catch (e: any) {
      setError(e?.message || 'خطا در دریافت اطلاعات اشتراک سازمان');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadData();
  }, [activeTenantId]);

  if (loading) {
    return (
      <div className="flex flex-col items-center justify-center py-24 gap-3 text-slate-500 dark:text-[#A7A7A7]">
        <Loader2 className="w-8 h-8 animate-spin text-[#1DB954]" />
        <span className="text-sm font-medium">در حال بارگذاری وضعیت اشتراک و فاکتورها...</span>
      </div>
    );
  }

  if (error || !summary) {
    return (
      <div className="p-6 rounded-2xl bg-rose-50 dark:bg-[#E22134]/10 border border-rose-200 dark:border-[#E22134]/30 text-center space-y-3">
        <AlertTriangle className="w-8 h-8 text-rose-500 mx-auto" />
        <p className="text-sm text-rose-700 dark:text-rose-300 font-bold">
          {error || 'اطلاعات اشتراک یافت نشد.'}
        </p>
        <button
          onClick={loadData}
          className="px-4 py-2 rounded-xl bg-slate-900 dark:bg-white text-white dark:text-black text-xs font-bold"
        >
          تلاش مجدد
        </button>
      </div>
    );
  }

  const badge = STATUS_BADGE_MAP[summary.effective_status] || STATUS_BADGE_MAP.active;
  const personnelPct =
    summary.usage.personnel_max && summary.usage.personnel_max > 0
      ? Math.min(100, Math.round((summary.usage.personnel_current / summary.usage.personnel_max) * 100))
      : 0;
  const customerPct =
    summary.usage.customers_max && summary.usage.customers_max > 0
      ? Math.min(100, Math.round((summary.usage.customers_current / summary.usage.customers_max) * 100))
      : 0;

  return (
    <div className="space-y-6 pb-8">
      {/* Page Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-black text-slate-900 dark:text-white flex items-center gap-2.5">
            <CreditCard className="w-7 h-7 text-[#1DB954]" />
            <span>اشتراک و صورت‌حساب سازمان</span>
          </h1>
          <p className="text-sm text-slate-500 dark:text-[#A7A7A7] mt-1">
            مدیریت پلن فعال، سهمیه منابع، تمدید آنلاین و تاریخچه پرداخت‌های {summary.tenant.name}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2.5">
          <button
            onClick={loadData}
            className="p-2.5 rounded-xl border border-slate-200 dark:border-[#2C2C2C] bg-white dark:bg-[#181818] text-slate-600 dark:text-[#B3B3B3] hover:text-slate-900 dark:hover:text-white transition-colors"
            title="بروزرسانی"
          >
            <RefreshCw className="w-4 h-4" />
          </button>
          <button
            onClick={() => onOpenStoreModal('renewal', summary.tenant)}
            className="px-4 py-2.5 rounded-xl bg-slate-900 dark:bg-[#282828] hover:bg-slate-800 dark:hover:bg-[#333] text-white text-sm font-bold flex items-center gap-2 transition-colors"
          >
            <Sparkles className="w-4 h-4 text-[#1DB954]" />
            <span>تمدید اشتراک</span>
          </button>
          <button
            onClick={() => onOpenStoreModal('upgrade', summary.tenant)}
            className="px-4 py-2.5 rounded-xl bg-[#1DB954] hover:bg-[#1ed760] text-black text-sm font-extrabold flex items-center gap-2 shadow-lg shadow-[#1DB954]/20 transition-colors"
          >
            <ArrowUpCircle className="w-4 h-4" />
            <span>ارتقای پلن</span>
          </button>
        </div>
      </div>

      {/* Warning banner for grace/expired/suspended */}
      {summary.reason && (
        <div
          className={`p-4 rounded-2xl border flex items-start gap-3 ${
            summary.is_suspended || !summary.is_write_allowed
              ? 'bg-rose-50 dark:bg-[#E22134]/10 border-rose-200 dark:border-[#E22134]/30 text-rose-800 dark:text-rose-200'
              : 'bg-amber-50 dark:bg-[#F59B23]/10 border-amber-200 dark:border-[#F59B23]/30 text-amber-800 dark:text-amber-200'
          }`}
        >
          <ShieldAlert className="w-5 h-5 shrink-0 mt-0.5" />
          <div className="text-sm font-medium">{summary.reason}</div>
        </div>
      )}

      {/* Overview Cards */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
        {/* Current Plan Card */}
        <div className="rounded-2xl p-5 bg-white dark:bg-[#181818] border border-slate-200 dark:border-[#282828] space-y-4">
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold text-slate-500 dark:text-[#A7A7A7]">پلن فعلی سازمان</span>
            <span className={`text-xs font-extrabold px-2.5 py-1 rounded-lg border ${badge.className}`}>
              {badge.label}
            </span>
          </div>
          <div>
            <div className="text-2xl font-black text-slate-900 dark:text-white">
              {summary.plan?.name || 'سازمانی / ویژه'}
            </div>
            {summary.plan?.description && (
              <p className="text-xs text-slate-500 dark:text-[#A7A7A7] mt-1">
                {summary.plan.description}
              </p>
            )}
          </div>
          <div className="pt-3 border-t border-slate-100 dark:border-[#262626] flex items-center justify-between text-xs">
            <span className="text-slate-500 dark:text-[#A7A7A7] flex items-center gap-1.5">
              <Calendar className="w-3.5 h-3.5 text-[#1DB954]" />
              <span>تاریخ انقضا:</span>
            </span>
            <span className="font-bold text-slate-900 dark:text-white">
              {summary.tenant.subscription_expires_at
                ? formatPersianDate(summary.tenant.subscription_expires_at)
                : 'بدون محدودیت زمانی'}
            </span>
          </div>
          {summary.days_remaining !== null && (
            <div className="text-xs text-[#1DB954] font-bold">
              {summary.days_remaining > 0
                ? `${toPersianDigits(summary.days_remaining)} روز تا پایان دوره فعلی`
                : 'نیازمند تمدید اشتراک'}
            </div>
          )}
          <div className="pt-2.5 border-t border-slate-100 dark:border-[#262626] flex items-center justify-between text-xs">
            <span className="text-slate-500 dark:text-[#A7A7A7]">هزینه راه‌اندازی اولیه:</span>
            <span
              className={`font-bold ${
                summary.tenant.setup_fee_paid ? 'text-[#1DB954]' : 'text-amber-500'
              }`}
            >
              {summary.tenant.setup_fee_paid ? 'تسویه‌شده' : 'در انتظار تسویه'}
            </span>
          </div>
        </div>

        {/* Personnel Quota Card */}
        <div className="rounded-2xl p-5 bg-white dark:bg-[#181818] border border-slate-200 dark:border-[#282828] flex flex-col justify-between space-y-4">
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold text-slate-500 dark:text-[#A7A7A7]">ظرفیت پرسنل فعال</span>
            <Users className="w-5 h-5 text-[#1DB954]" />
          </div>
          <div>
            <div className="flex items-baseline gap-1.5">
              <span className="text-2xl font-black text-slate-900 dark:text-white">
                {toPersianDigits(summary.usage.personnel_current)}
              </span>
              <span className="text-sm text-slate-500 dark:text-[#A7A7A7]">
                از {summary.usage.personnel_max ? toPersianDigits(summary.usage.personnel_max) : 'نامحدود'} نفر
              </span>
            </div>
            {summary.usage.personnel_max ? (
              <div className="mt-3">
                <div className="h-2.5 rounded-full bg-slate-100 dark:bg-[#282828] overflow-hidden">
                  <div
                    className={`h-full rounded-full transition-all ${
                      personnelPct >= 90 ? 'bg-rose-500' : personnelPct >= 75 ? 'bg-amber-500' : 'bg-[#1DB954]'
                    }`}
                    style={{ width: `${personnelPct}%` }}
                  />
                </div>
                <div className="text-[11px] text-slate-500 dark:text-[#A7A7A7] mt-1.5">
                  {toPersianDigits(personnelPct)}٪ از ظرفیت پرسنل مصرف شده است
                </div>
              </div>
            ) : (
              <p className="text-xs text-[#1DB954] mt-2 flex items-center gap-1">
                <CheckCircle2 className="w-3.5 h-3.5" />
                <span>بدون محدودیت تعداد پرسنل</span>
              </p>
            )}
          </div>
        </div>

        {/* Customers Quota Card */}
        <div className="rounded-2xl p-5 bg-white dark:bg-[#181818] border border-slate-200 dark:border-[#282828] flex flex-col justify-between space-y-4">
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold text-slate-500 dark:text-[#A7A7A7]">ظرفیت پرونده مشتریان</span>
            <Briefcase className="w-5 h-5 text-[#1DB954]" />
          </div>
          <div>
            <div className="flex items-baseline gap-1.5">
              <span className="text-2xl font-black text-slate-900 dark:text-white">
                {toPersianDigits(summary.usage.customers_current)}
              </span>
              <span className="text-sm text-slate-500 dark:text-[#A7A7A7]">
                از {summary.usage.customers_max ? toPersianDigits(summary.usage.customers_max) : 'نامحدود'} پرونده
              </span>
            </div>
            {summary.usage.customers_max ? (
              <div className="mt-3">
                <div className="h-2.5 rounded-full bg-slate-100 dark:bg-[#282828] overflow-hidden">
                  <div
                    className={`h-full rounded-full transition-all ${
                      customerPct >= 90 ? 'bg-rose-500' : customerPct >= 75 ? 'bg-amber-500' : 'bg-[#1DB954]'
                    }`}
                    style={{ width: `${customerPct}%` }}
                  />
                </div>
                <div className="text-[11px] text-slate-500 dark:text-[#A7A7A7] mt-1.5">
                  {toPersianDigits(customerPct)}٪ از ظرفیت مشتریان مصرف شده است
                </div>
              </div>
            ) : (
              <p className="text-xs text-[#1DB954] mt-2 flex items-center gap-1">
                <CheckCircle2 className="w-3.5 h-3.5" />
                <span>بدون محدودیت ثبت پرونده مشتری</span>
              </p>
            )}
          </div>
        </div>
      </div>

      {/* Enabled Modules */}
      {summary.enabled_modules && summary.enabled_modules.length > 0 && (
        <div className="rounded-2xl p-5 bg-white dark:bg-[#181818] border border-slate-200 dark:border-[#282828] space-y-3">
          <h2 className="text-sm font-extrabold text-slate-900 dark:text-white flex items-center gap-2">
            <Layers className="w-4 h-4 text-[#1DB954]" />
            <span>ماژول‌های فعال در پلن شما</span>
          </h2>
          <div className="flex flex-wrap gap-2">
            {summary.enabled_modules.map((mod) => (
              <span
                key={mod}
                className="px-3 py-1.5 rounded-xl text-xs font-bold bg-slate-100 dark:bg-[#242424] text-slate-700 dark:text-[#E1E1E1] border border-slate-200 dark:border-[#333] flex items-center gap-1.5"
              >
                <CheckCircle2 className="w-3.5 h-3.5 text-[#1DB954]" />
                <span>{MODULE_LABELS[mod] || mod}</span>
              </span>
            ))}
          </div>
        </div>
      )}

      {/* Payment History Table */}
      <div className="rounded-2xl bg-white dark:bg-[#181818] border border-slate-200 dark:border-[#282828] overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-200 dark:border-[#282828] flex items-center justify-between">
          <h2 className="text-sm font-extrabold text-slate-900 dark:text-white flex items-center gap-2">
            <Receipt className="w-4 h-4 text-[#1DB954]" />
            <span>تاریخچه پرداخت‌ها و فاکتورها</span>
          </h2>
          <span className="text-xs text-slate-500 dark:text-[#A7A7A7]">
            {toPersianDigits(summary.transactions.length)} تراکنش
          </span>
        </div>

        {summary.transactions.length === 0 ? (
          <div className="p-10 text-center text-sm text-slate-500 dark:text-[#A7A7A7]">
            هنوز هیچ تراکنش پرداختی برای این سازمان ثبت نشده است.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-right text-xs">
              <thead className="bg-slate-50 dark:bg-[#141414] text-slate-500 dark:text-[#A7A7A7] border-b border-slate-200 dark:border-[#282828]">
                <tr>
                  <th className="py-3 px-4 font-bold">کد سفارش</th>
                  <th className="py-3 px-4 font-bold">نوع</th>
                  <th className="py-3 px-4 font-bold">مبلغ نهایی</th>
                  <th className="py-3 px-4 font-bold">وضعیت</th>
                  <th className="py-3 px-4 font-bold">کد پیگیری زرین‌پال</th>
                  <th className="py-3 px-4 font-bold">تاریخ</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-[#262626]">
                {summary.transactions.map((tx) => {
                  const st = TX_STATUS_LABELS[tx.status] || {
                    label: tx.status,
                    color: 'text-slate-500',
                  };
                  return (
                    <tr key={tx.id} className="hover:bg-slate-50/70 dark:hover:bg-[#202020]">
                      <td className="py-3 px-4 font-mono font-bold text-slate-800 dark:text-white" dir="ltr">
                        {tx.order_code}
                      </td>
                      <td className="py-3 px-4 text-slate-700 dark:text-[#D1D1D1]">
                        {tx.transaction_type === 'new_tenant'
                          ? 'خرید اولیه'
                          : tx.transaction_type === 'upgrade'
                          ? 'ارتقای پلن'
                          : 'تمدید اشتراک'}
                      </td>
                      <td className="py-3 px-4">
                        <div className="font-bold text-slate-900 dark:text-white">
                          {tx.final_amount === 0 ? 'رایگان' : formatToman(tx.final_amount)}
                        </div>
                        {Number(tx.setup_fee_amount || 0) > 0 && (
                          <div className="text-[10px] text-slate-500 dark:text-[#8E8E8E] mt-0.5">
                            اشتراک: {formatToman(Number(tx.subscription_amount || 0))} + راه‌اندازی:{' '}
                            {formatToman(Number(tx.setup_fee_amount || 0))}
                          </div>
                        )}
                      </td>
                      <td className={`py-3 px-4 font-bold ${st.color}`}>{st.label}</td>
                      <td className="py-3 px-4 font-mono text-slate-600 dark:text-[#B3B3B3]" dir="ltr">
                        {tx.ref_id || '-'}
                      </td>
                      <td className="py-3 px-4 text-slate-500 dark:text-[#A7A7A7]">
                        {tx.date_created ? formatPersianDateTime(tx.date_created) : '-'}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
};
