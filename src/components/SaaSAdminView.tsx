import React, { useEffect, useState } from 'react';
import {
  Crown,
  Package,
  Receipt,
  Tag,
  KeyRound,
  Plus,
  Edit2,
  Trash2,
  RefreshCw,
  CheckCircle2,
  AlertCircle,
  Loader2,
  Save,
  Eye,
  EyeOff,
  RotateCw,
  X,
  Wrench,
  PhoneCall,
  Copy,
  Check,
  Search,
  Building2,
  Clock,
  Users,
  MessageSquare,
} from 'lucide-react';
import {
  SubscriptionPlan,
  DiscountCode,
  DiscountAppliesTo,
  PaymentTransaction,
  ProjectSettings,
} from '../types';
import {
  fetchAdminBillingPlans,
  createAdminBillingPlan,
  updateAdminBillingPlan,
  deleteAdminBillingPlan,
  fetchAdminDiscountCodes,
  createAdminDiscountCode,
  updateAdminDiscountCode,
  deleteAdminDiscountCode,
  fetchAdminPaymentTransactions,
  retryAdminTransactionProvision,
  fetchProjectSettings,
  updateProjectSettings,
  fetchAdminConsultationRequests,
  updateAdminConsultationRequest,
  deleteAdminConsultationRequest,
  ConsultationRequestItem,
  ConsultationRequestStatus,
} from '../api';
import { formatToman, formatPersianDateTime, toPersianDigits, formatMoneyInput, parseMoneyInput, sanitizeDigits, handleNumericFocus } from '../utils';

const AVAILABLE_MODULES = [
  { key: 'dashboard', label: 'داشبورد' },
  { key: 'customers', label: 'پرونده مشتریان' },
  { key: 'free_customers', label: 'حوضچه مشتریان آزاد' },
  { key: 'reports', label: 'گزارش‌های مذاکره' },
  { key: 'analytics', label: 'گزارشات نموداری' },
  { key: 'cold_leads', label: 'بانک شماره‌ها' },
  { key: 'admin_reports', label: 'گزارش عملکرد پرسنل' },
  { key: 'payroll', label: 'حقوق و پورسانت' },
  { key: 'team', label: 'مدیریت همکاران' },
  { key: 'personal_portal', label: 'پنل شخصی' },
];

const DISCOUNT_SCOPE_LABELS: Record<DiscountAppliesTo, string> = {
  all: 'کل فاکتور (اشتراک + راه‌اندازی)',
  subscription_only: 'فقط هزینه اشتراک',
  setup_fee_only: 'فقط هزینه راه‌اندازی',
};

const CONSULTATION_STATUS_META: Record<
  ConsultationRequestStatus,
  { label: string; badgeClass: string }
> = {
  new: {
    label: 'جدید (در انتظار تماس)',
    badgeClass: 'bg-amber-500/15 text-amber-600 dark:text-amber-400 border border-amber-500/30',
  },
  contacted: {
    label: 'تماس گرفته شد',
    badgeClass: 'bg-sky-500/15 text-sky-600 dark:text-sky-400 border border-sky-500/30',
  },
  in_progress: {
    label: 'در حال پیگیری / دمو',
    badgeClass: 'bg-indigo-500/15 text-indigo-600 dark:text-indigo-400 border border-indigo-500/30',
  },
  converted: {
    label: 'تبدیل به مشتری',
    badgeClass: 'bg-[#1DB954]/15 text-emerald-700 dark:text-[#1DB954] border border-[#1DB954]/30',
  },
  cancelled: {
    label: 'انصراف / لغو شده',
    badgeClass: 'bg-rose-500/15 text-rose-600 dark:text-rose-400 border border-rose-500/30',
  },
};

export const SaaSAdminView: React.FC = () => {
  const [activeTab, setActiveTab] = useState<
    'plans' | 'transactions' | 'discounts' | 'consultations' | 'gateway'
  >('plans');
  const [loading, setLoading] = useState(false);
  const [toast, setToast] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  // Plans
  const [plans, setPlans] = useState<SubscriptionPlan[]>([]);
  const [editingPlan, setEditingPlan] = useState<Partial<SubscriptionPlan> | null>(null);
  const [featuresText, setFeaturesText] = useState('');
  const [savingPlan, setSavingPlan] = useState(false);

  // Transactions
  const [transactions, setTransactions] = useState<PaymentTransaction[]>([]);
  const [retryingTxId, setRetryingTxId] = useState<string | null>(null);

  // Discounts
  const [discounts, setDiscounts] = useState<DiscountCode[]>([]);
  const [editingDiscount, setEditingDiscount] = useState<Partial<DiscountCode> | null>(null);
  const [savingDiscount, setSavingDiscount] = useState(false);

  // Purchase Consultation Requests
  const [consultations, setConsultations] = useState<ConsultationRequestItem[]>([]);
  const [consultationsSynced, setConsultationsSynced] = useState<boolean>(true);
  const [consultationsWarning, setConsultationsWarning] = useState<string | null>(null);
  const [consultationSearch, setConsultationSearch] = useState('');
  const [consultationStatusFilter, setConsultationStatusFilter] = useState<
    'all' | ConsultationRequestStatus
  >('all');
  const [consultationDrafts, setConsultationDrafts] = useState<
    Record<string, { status: ConsultationRequestStatus; admin_notes: string }>
  >({});
  const [savingConsultationId, setSavingConsultationId] = useState<string | null>(null);
  const [confirmDeleteConsultationId, setConfirmDeleteConsultationId] = useState<string | null>(null);
  const [deletingConsultationId, setDeletingConsultationId] = useState<string | null>(null);
  const [copiedConsultLink, setCopiedConsultLink] = useState(false);

  // Gateway (Zarinpal merchant in project_settings)
  const [projectSettings, setProjectSettings] = useState<ProjectSettings | null>(null);
  const [merchantInput, setMerchantInput] = useState('');
  const [showMerchant, setShowMerchant] = useState(false);
  const [savingGateway, setSavingGateway] = useState(false);

  const showToast = (type: 'success' | 'error', text: string) => {
    setToast({ type, text });
    setTimeout(() => setToast(null), 4000);
  };

  const loadAll = async () => {
    setLoading(true);
    try {
      const [pList, tList, dList, settings, cRes] = await Promise.all([
        fetchAdminBillingPlans().catch(() => []),
        fetchAdminPaymentTransactions().catch(() => []),
        fetchAdminDiscountCodes().catch(() => []),
        fetchProjectSettings().catch(() => null),
        fetchAdminConsultationRequests().catch(() => ({
          data: [],
          directus_synced: false,
          warning: null,
        })),
      ]);
      setPlans(pList);
      setTransactions(tList);
      setDiscounts(dList);
      setConsultations(cRes.data || []);
      setConsultationsSynced(cRes.directus_synced);
      setConsultationsWarning(cRes.warning);
      const nextDrafts: Record<string, { status: ConsultationRequestStatus; admin_notes: string }> = {};
      for (const item of cRes.data || []) {
        nextDrafts[item.id] = {
          status: item.status,
          admin_notes: item.admin_notes || '',
        };
      }
      setConsultationDrafts(nextDrafts);
      if (settings) {
        setProjectSettings(settings);
        setMerchantInput(settings.zarinpal_merchant || '');
      }
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadAll();
  }, []);

  const handleOpenPlanForm = (plan?: SubscriptionPlan) => {
    if (plan) {
      setEditingPlan({ ...plan });
      setFeaturesText((plan.features_list || []).join('\n'));
    } else {
      setEditingPlan({
        code: '',
        name: '',
        description: '',
        price_monthly: 990000,
        price_quarterly: 2690000,
        price_yearly: 9900000,
        setup_fee: 0,
        waive_setup_fee_on_yearly: false,
        setup_fee_description: 'راه‌اندازی اولیه، پیکربندی سازمان و آموزش کاربری',
        is_custom_pricing: false,
        custom_price_label: 'تماس بگیرید',
        cta_label: 'تماس با فروش سازمانی',
        cta_link: '',
        trial_days: 7,
        max_personnel: 10,
        max_customers: 2000,
        enabled_modules: AVAILABLE_MODULES.map((m) => m.key),
        is_public: true,
        is_active: true,
        sort_order: plans.length + 1,
      });
      setFeaturesText('');
    }
  };

  const handleSavePlan = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingPlan) return;
    setSavingPlan(true);
    try {
      const payload: Partial<SubscriptionPlan> = {
        ...editingPlan,
        features_list: featuresText
          .split('\n')
          .map((s) => s.trim())
          .filter(Boolean),
      };
      if (editingPlan.id) {
        await updateAdminBillingPlan(editingPlan.id, payload);
        showToast('success', 'پلن اشتراک با موفقیت بروزرسانی شد.');
      } else {
        await createAdminBillingPlan(payload);
        showToast('success', 'پلن اشتراک جدید با موفقیت ایجاد شد.');
      }
      setEditingPlan(null);
      const updated = await fetchAdminBillingPlans();
      setPlans(updated);
    } catch (err: any) {
      showToast('error', err?.message || 'خطا در ذخیره پلن');
    } finally {
      setSavingPlan(false);
    }
  };

  const handleDeletePlan = async (id: string) => {
    try {
      await deleteAdminBillingPlan(id);
      setPlans((prev) => prev.filter((p) => p.id !== id));
      showToast('success', 'پلن حذف شد.');
    } catch (err: any) {
      showToast('error', err?.message || 'خطا در حذف پلن');
    }
  };

  const handleSaveDiscount = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingDiscount) return;
    setSavingDiscount(true);
    try {
      if (editingDiscount.id) {
        await updateAdminDiscountCode(editingDiscount.id, editingDiscount);
        showToast('success', 'کد تخفیف بروزرسانی شد.');
      } else {
        await createAdminDiscountCode(editingDiscount);
        showToast('success', 'کد تخفیف جدید ساخته شد.');
      }
      setEditingDiscount(null);
      const updated = await fetchAdminDiscountCodes();
      setDiscounts(updated);
    } catch (err: any) {
      showToast('error', err?.message || 'خطا در ذخیره کد تخفیف');
    } finally {
      setSavingDiscount(false);
    }
  };

  const handleDeleteDiscount = async (id: string) => {
    try {
      await deleteAdminDiscountCode(id);
      setDiscounts((prev) => prev.filter((d) => d.id !== id));
      showToast('success', 'کد تخفیف حذف شد.');
    } catch (err: any) {
      showToast('error', err?.message || 'خطا در حذف کد تخفیف');
    }
  };

  const handleRetryProvision = async (txId: string) => {
    setRetryingTxId(txId);
    try {
      await retryAdminTransactionProvision(txId);
      showToast('success', 'فعال‌سازی سفارش با موفقیت تکمیل شد.');
      const updated = await fetchAdminPaymentTransactions();
      setTransactions(updated);
    } catch (err: any) {
      showToast('error', err?.message || 'خطا در فعال‌سازی مجدد سفارش');
    } finally {
      setRetryingTxId(null);
    }
  };

  const handleSaveGateway = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingGateway(true);
    try {
      const res = await updateProjectSettings({
        zarinpal_merchant: merchantInput.trim(),
      });
      setProjectSettings(res);
      showToast('success', 'مرچنت‌کد زرین‌پال با موفقیت در تنظیمات مرکزی (project_settings) ذخیره شد.');
    } catch (err: any) {
      showToast('error', err?.message || 'خطا در ذخیره مرچنت‌کد زرین‌پال');
    } finally {
      setSavingGateway(false);
    }
  };

  const handleSaveConsultation = async (item: ConsultationRequestItem) => {
    const draft = consultationDrafts[item.id] || {
      status: item.status,
      admin_notes: item.admin_notes || '',
    };
    setSavingConsultationId(item.id);
    try {
      const res = await updateAdminConsultationRequest(item.id, {
        status: draft.status,
        admin_notes: draft.admin_notes,
      });
      setConsultations((prev) => prev.map((c) => (c.id === item.id ? res.data : c)));
      showToast('success', res.message || 'وضعیت درخواست مشاوره ذخیره شد.');
    } catch (err: any) {
      showToast('error', err?.message || 'خطا در بروزرسانی درخواست مشاوره');
    } finally {
      setSavingConsultationId(null);
    }
  };

  const handleDeleteConsultation = async (id: string) => {
    setDeletingConsultationId(id);
    try {
      await deleteAdminConsultationRequest(id);
      setConsultations((prev) => prev.filter((c) => c.id !== id));
      setConfirmDeleteConsultationId(null);
      showToast('success', 'درخواست مشاوره با موفقیت حذف شد.');
    } catch (err: any) {
      showToast('error', err?.message || 'خطا در حذف درخواست مشاوره');
    } finally {
      setDeletingConsultationId(null);
    }
  };

  const handleCopyConsultationLink = async () => {
    try {
      const url = `${window.location.origin}/consultation`;
      await navigator.clipboard.writeText(url);
      setCopiedConsultLink(true);
      setTimeout(() => setCopiedConsultLink(false), 2500);
    } catch {
      showToast('error', 'امکان کپی خودکار لینک در این مرورگر نبود.');
    }
  };

  const newConsultationsCount = consultations.filter((c) => c.status === 'new').length;
  const filteredConsultations = consultations.filter((c) => {
    if (consultationStatusFilter !== 'all' && c.status !== consultationStatusFilter) return false;
    const q = consultationSearch.trim().toLowerCase();
    if (!q) return true;
    return [
      c.full_name,
      c.phone,
      c.company_name,
      c.business_type,
      c.preferred_plan,
      c.tracking_code,
      c.message,
      c.admin_notes,
    ]
      .join(' ')
      .toLowerCase()
      .includes(q);
  });

  const paidTransactions = transactions.filter((t) => t.status === 'paid');
  const totalRevenue = paidTransactions.reduce((acc, t) => acc + Number(t.final_amount || 0), 0);
  const totalSetupFeeRevenue = paidTransactions.reduce(
    (acc, t) => acc + Number(t.setup_fee_amount || 0),
    0
  );

  return (
    <div className="space-y-6 pb-8">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-black text-slate-900 dark:text-white flex items-center gap-2.5">
            <Crown className="w-7 h-7 text-[#1DB954]" />
            <span>مدیریت فروش سرویس و اشتراک‌ها (سوپر ادمین)</span>
          </h1>
          <p className="text-sm text-slate-500 dark:text-[#A7A7A7] mt-1">
            تعریف پلن‌ها، پایش تراکنش‌های زرین‌پال، کدهای تخفیف و تنظیمات درگاه پرداخت
          </p>
        </div>
        <button
          onClick={loadAll}
          className="px-4 py-2.5 rounded-xl bg-white dark:bg-[#181818] border border-slate-200 dark:border-[#2C2C2C] text-xs font-bold text-slate-700 dark:text-[#D1D1D1] hover:border-[#1DB954] flex items-center gap-2 self-start"
        >
          <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin text-[#1DB954]' : ''}`} />
          <span>بروزرسانی اطلاعات</span>
        </button>
      </div>

      {toast && (
        <div
          className={`p-3.5 rounded-xl border text-sm font-bold flex items-center gap-2 ${
            toast.type === 'success'
              ? 'bg-emerald-50 dark:bg-[#1DB954]/15 border-emerald-200 dark:border-[#1DB954]/30 text-emerald-800 dark:text-[#1DB954]'
              : 'bg-rose-50 dark:bg-[#E22134]/15 border-rose-200 dark:border-[#E22134]/30 text-rose-700 dark:text-[#ff6b7a]'
          }`}
        >
          {toast.type === 'success' ? (
            <CheckCircle2 className="w-4 h-4" />
          ) : (
            <AlertCircle className="w-4 h-4" />
          )}
          <span>{toast.text}</span>
        </div>
      )}

      {/* KPI Row */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3.5">
        <div className="p-4 rounded-2xl bg-white dark:bg-[#181818] border border-slate-200 dark:border-[#282828]">
          <div className="text-xs text-slate-500 dark:text-[#A7A7A7]">درآمد کل تاییدشده</div>
          <div className="text-lg font-black text-[#1DB954] mt-1">{formatToman(totalRevenue) || '۰ تومان'}</div>
          {totalSetupFeeRevenue > 0 && (
            <div className="text-[11px] text-slate-500 dark:text-[#8E8E8E] mt-1">
              شامل {formatToman(totalSetupFeeRevenue)} هزینه راه‌اندازی
            </div>
          )}
        </div>
        <div className="p-4 rounded-2xl bg-white dark:bg-[#181818] border border-slate-200 dark:border-[#282828]">
          <div className="text-xs text-slate-500 dark:text-[#A7A7A7]">تراکنش‌های موفق</div>
          <div className="text-lg font-black text-slate-900 dark:text-white mt-1">
            {toPersianDigits(transactions.filter((t) => t.status === 'paid').length)} سفارش
          </div>
        </div>
        <div className="p-4 rounded-2xl bg-white dark:bg-[#181818] border border-slate-200 dark:border-[#282828]">
          <div className="text-xs text-slate-500 dark:text-[#A7A7A7]">پلن‌های فعال</div>
          <div className="text-lg font-black text-slate-900 dark:text-white mt-1">
            {toPersianDigits(plans.filter((p) => p.is_active).length)} پلن
          </div>
        </div>
        <div className="p-4 rounded-2xl bg-white dark:bg-[#181818] border border-slate-200 dark:border-[#282828]">
          <div className="text-xs text-slate-500 dark:text-[#A7A7A7]">وضعیت درگاه زرین‌پال</div>
          <div className="text-sm font-extrabold mt-1.5 flex items-center gap-1.5">
            {projectSettings?.zarinpal_configured || merchantInput.trim() ? (
              <span className="text-[#1DB954]">متصل و آماده فروش</span>
            ) : (
              <span className="text-amber-500">مرچنت ثبت نشده</span>
            )}
          </div>
        </div>
      </div>

      {/* Sub-tabs */}
      <div className="flex flex-wrap gap-2 border-b border-slate-200 dark:border-[#282828] pb-3">
        {[
          { id: 'plans', label: 'پلن‌های اشتراک', icon: Package },
          { id: 'transactions', label: 'سفارش‌ها و تراکنش‌ها', icon: Receipt },
          { id: 'discounts', label: 'کدهای تخفیف', icon: Tag },
          {
            id: 'consultations',
            label: 'درخواست‌های مشاوره خرید',
            icon: PhoneCall,
            badgeCount: newConsultationsCount,
          },
          { id: 'gateway', label: 'تنظیمات درگاه زرین‌پال', icon: KeyRound },
        ].map((tab) => {
          const Icon = tab.icon;
          const active = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              onClick={() => setActiveTab(tab.id as any)}
              className={`px-4 py-2.5 rounded-xl text-xs sm:text-sm font-bold flex items-center gap-2 transition-colors cursor-pointer ${
                active
                  ? 'bg-[#1DB954] text-black'
                  : 'bg-white dark:bg-[#181818] text-slate-600 dark:text-[#B3B3B3] border border-slate-200 dark:border-[#2C2C2C] hover:border-[#1DB954]/50'
              }`}
            >
              <Icon className="w-4 h-4" />
              <span>{tab.label}</span>
              {typeof tab.badgeCount === 'number' && tab.badgeCount > 0 && (
                <span
                  className={`px-1.5 py-0.5 rounded-md text-[10px] font-black leading-none ${
                    active ? 'bg-black/20 text-black' : 'bg-amber-500 text-black'
                  }`}
                >
                  {toPersianDigits(tab.badgeCount)}
                </span>
              )}
            </button>
          );
        })}
      </div>

      {/* TAB 1: PLANS */}
      {activeTab === 'plans' && (
        <div className="space-y-4">
          <div className="flex justify-end">
            <button
              onClick={() => handleOpenPlanForm()}
              className="px-4 py-2.5 rounded-xl bg-[#1DB954] hover:bg-[#1ed760] text-black font-extrabold text-xs flex items-center gap-1.5"
            >
              <Plus className="w-4 h-4" />
              <span>افزودن پلن جدید</span>
            </button>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            {plans.map((plan) => (
              <div
                key={plan.id}
                className="rounded-2xl p-5 bg-white dark:bg-[#181818] border border-slate-200 dark:border-[#282828] space-y-3"
              >
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <h3 className="font-extrabold text-slate-900 dark:text-white">{plan.name}</h3>
                    <span className="text-[11px] font-mono text-slate-500">{plan.code}</span>
                  </div>
                  <div className="flex items-center gap-1">
                    <button
                      onClick={() => handleOpenPlanForm(plan)}
                      className="p-1.5 rounded-lg hover:bg-slate-100 dark:hover:bg-[#282828] text-slate-500 hover:text-[#1DB954]"
                    >
                      <Edit2 className="w-4 h-4" />
                    </button>
                    <button
                      onClick={() => handleDeletePlan(plan.id)}
                      className="p-1.5 rounded-lg hover:bg-rose-50 dark:hover:bg-rose-950/30 text-slate-500 hover:text-rose-500"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                </div>

                <div className="text-xs space-y-1.5 pt-2 border-t border-slate-100 dark:border-[#262626]">
                  {plan.is_custom_pricing ? (
                    <>
                      <div className="flex justify-between">
                        <span className="text-slate-500">نوع تعرفه:</span>
                        <span className="font-extrabold text-amber-600 dark:text-amber-400">
                          {plan.custom_price_label || 'تماس بگیرید'}
                        </span>
                      </div>
                      <div className="flex justify-between">
                        <span className="text-slate-500">متن دکمه:</span>
                        <span className="font-bold text-slate-900 dark:text-white">
                          {plan.cta_label || 'تماس با واحد فروش'}
                        </span>
                      </div>
                      <div className="flex justify-between gap-2">
                        <span className="text-slate-500 shrink-0">لینک تماس:</span>
                        <span
                          className="font-mono text-[11px] text-slate-700 dark:text-[#C5C5C5] truncate"
                          dir="ltr"
                          title={plan.cta_link || ''}
                        >
                          {plan.cta_link || 'تنظیم نشده'}
                        </span>
                      </div>
                    </>
                  ) : (
                    <>
                      <div className="flex justify-between">
                        <span className="text-slate-500">ماهانه:</span>
                        <span className="font-bold text-slate-900 dark:text-white">
                          {formatToman(plan.price_monthly) || '۰ تومان'}
                        </span>
                      </div>
                      <div className="flex justify-between">
                        <span className="text-slate-500">سه‌ماهه:</span>
                        <span className="font-bold text-slate-900 dark:text-white">
                          {formatToman(plan.price_quarterly) || '-'}
                        </span>
                      </div>
                      <div className="flex justify-between">
                        <span className="text-slate-500">سالانه:</span>
                        <span className="font-bold text-slate-900 dark:text-white">
                          {formatToman(plan.price_yearly) || '-'}
                        </span>
                      </div>
                      <div className="flex justify-between">
                        <span className="text-slate-500 flex items-center gap-1">
                          <Wrench className="w-3 h-3 text-[#1DB954]" />
                          <span>هزینه راه‌اندازی:</span>
                        </span>
                        <span className="font-bold text-amber-600 dark:text-amber-400">
                          {Number(plan.setup_fee || 0) > 0 ? formatToman(plan.setup_fee) : 'رایگان'}
                        </span>
                      </div>
                    </>
                  )}
                  <div className="flex justify-between">
                    <span className="text-slate-500">سقف پرسنل / مشتری:</span>
                    <span className="font-bold text-slate-900 dark:text-white">
                      {plan.max_personnel ? toPersianDigits(plan.max_personnel) : '∞'} /{' '}
                      {plan.max_customers ? toPersianDigits(plan.max_customers) : '∞'}
                    </span>
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-1.5 pt-2 text-[11px]">
                  <span
                    className={`px-2 py-0.5 rounded-md font-bold ${
                      plan.is_active
                        ? 'bg-[#1DB954]/15 text-[#1DB954]'
                        : 'bg-rose-500/15 text-rose-500'
                    }`}
                  >
                    {plan.is_active ? 'فعال' : 'غیرفعال'}
                  </span>
                  <span className="px-2 py-0.5 rounded-md font-bold bg-slate-100 dark:bg-[#262626] text-slate-600 dark:text-[#B3B3B3]">
                    {plan.is_public ? 'عمومی' : 'اختصاصی'}
                  </span>
                  {plan.is_custom_pricing && (
                    <span className="px-2 py-0.5 rounded-md font-bold bg-purple-500/15 text-purple-600 dark:text-purple-400">
                      سفارشی / توافقی
                    </span>
                  )}
                  {!plan.is_custom_pricing && Number(plan.trial_days || 0) > 0 && (
                    <span className="px-2 py-0.5 rounded-md font-bold bg-sky-500/15 text-sky-500">
                      {toPersianDigits(plan.trial_days)} روز تست
                    </span>
                  )}
                  {!plan.is_custom_pricing && plan.waive_setup_fee_on_yearly && Number(plan.setup_fee || 0) > 0 && (
                    <span className="px-2 py-0.5 rounded-md font-bold bg-amber-500/15 text-amber-600 dark:text-amber-400">
                      راه‌اندازی رایگان در سالانه
                    </span>
                  )}
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* TAB 2: TRANSACTIONS */}
      {activeTab === 'transactions' && (
        <div className="rounded-2xl bg-white dark:bg-[#181818] border border-slate-200 dark:border-[#282828] overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-right text-xs">
              <thead className="bg-slate-50 dark:bg-[#141414] text-slate-500 dark:text-[#A7A7A7] border-b border-slate-200 dark:border-[#282828]">
                <tr>
                  <th className="py-3 px-4 font-bold">کد سفارش</th>
                  <th className="py-3 px-4 font-bold">خریدار / سازمان</th>
                  <th className="py-3 px-4 font-bold">نوع</th>
                  <th className="py-3 px-4 font-bold">مبلغ</th>
                  <th className="py-3 px-4 font-bold">پرداخت</th>
                  <th className="py-3 px-4 font-bold">فعال‌سازی</th>
                  <th className="py-3 px-4 font-bold">کد رهگیری</th>
                  <th className="py-3 px-4 font-bold">تاریخ</th>
                  <th className="py-3 px-4 font-bold">عملیات</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-[#262626]">
                {transactions.length === 0 ? (
                  <tr>
                    <td colSpan={9} className="py-10 text-center text-slate-500">
                      هنوز تراکنشی ثبت نشده است.
                    </td>
                  </tr>
                ) : (
                  transactions.map((tx) => (
                    <tr key={tx.id} className="hover:bg-slate-50/70 dark:hover:bg-[#202020]">
                      <td className="py-3 px-4 font-mono font-bold text-slate-900 dark:text-white" dir="ltr">
                        {tx.order_code}
                      </td>
                      <td className="py-3 px-4">
                        <div className="font-bold text-slate-900 dark:text-white">
                          {tx.buyer_name || '-'}
                        </div>
                        <div className="text-[11px] text-slate-500">
                          {(tx.checkout_payload as any)?.company_name || tx.buyer_email || ''}
                        </div>
                      </td>
                      <td className="py-3 px-4 text-slate-700 dark:text-[#D1D1D1]">
                        {tx.transaction_type === 'new_tenant'
                          ? 'سازمان جدید'
                          : tx.transaction_type === 'upgrade'
                          ? 'ارتقا'
                          : 'تمدید'}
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
                      <td className="py-3 px-4">
                        <span
                          className={`font-bold ${
                            tx.status === 'paid'
                              ? 'text-[#1DB954]'
                              : tx.status === 'pending'
                              ? 'text-amber-500'
                              : 'text-rose-500'
                          }`}
                        >
                          {tx.status === 'paid'
                            ? 'موفق'
                            : tx.status === 'pending'
                            ? 'در انتظار'
                            : tx.status === 'cancelled'
                            ? 'لغو'
                            : 'ناموفق'}
                        </span>
                      </td>
                      <td className="py-3 px-4">
                        <span
                          className={`font-bold ${
                            tx.provisioning_status === 'completed'
                              ? 'text-[#1DB954]'
                              : tx.provisioning_status === 'failed'
                              ? 'text-rose-500'
                              : 'text-slate-400'
                          }`}
                        >
                          {tx.provisioning_status === 'completed'
                            ? 'تکمیل شده'
                            : tx.provisioning_status === 'failed'
                            ? 'خطا'
                            : tx.provisioning_status === 'in_progress'
                            ? 'در حال اجرا'
                            : 'شروع نشده'}
                        </span>
                        {tx.provisioning_error && (
                          <div className="text-[10px] text-rose-500 max-w-[180px] truncate" title={tx.provisioning_error}>
                            {tx.provisioning_error}
                          </div>
                        )}
                      </td>
                      <td className="py-3 px-4 font-mono text-slate-600 dark:text-[#B3B3B3]" dir="ltr">
                        {tx.ref_id || '-'}
                      </td>
                      <td className="py-3 px-4 text-slate-500">
                        {tx.date_created ? formatPersianDateTime(tx.date_created) : '-'}
                      </td>
                      <td className="py-3 px-4">
                        {tx.status === 'paid' && tx.provisioning_status !== 'completed' && (
                          <button
                            disabled={retryingTxId === tx.id}
                            onClick={() => handleRetryProvision(tx.id)}
                            className="px-2.5 py-1.5 rounded-lg bg-[#1DB954] text-black font-bold text-[11px] flex items-center gap-1 disabled:opacity-50"
                          >
                            <RotateCw className={`w-3.5 h-3.5 ${retryingTxId === tx.id ? 'animate-spin' : ''}`} />
                            <span>فعال‌سازی مجدد</span>
                          </button>
                        )}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* TAB 3: DISCOUNTS */}
      {activeTab === 'discounts' && (
        <div className="space-y-4">
          <div className="flex justify-end">
            <button
              onClick={() =>
                setEditingDiscount({
                  code: '',
                  discount_type: 'percent',
                  value: 20,
                  applies_to: 'all',
                  max_discount_amount: null,
                  usage_limit: 50,
                  is_active: true,
                })
              }
              className="px-4 py-2.5 rounded-xl bg-[#1DB954] hover:bg-[#1ed760] text-black font-extrabold text-xs flex items-center gap-1.5"
            >
              <Plus className="w-4 h-4" />
              <span>کد تخفیف جدید</span>
            </button>
          </div>

          <div className="rounded-2xl bg-white dark:bg-[#181818] border border-slate-200 dark:border-[#282828] overflow-hidden">
            <table className="w-full text-right text-xs">
              <thead className="bg-slate-50 dark:bg-[#141414] text-slate-500 dark:text-[#A7A7A7] border-b border-slate-200 dark:border-[#282828]">
                <tr>
                  <th className="py-3 px-4 font-bold">کد</th>
                  <th className="py-3 px-4 font-bold">مقدار تخفیف</th>
                  <th className="py-3 px-4 font-bold">دامنه اعمال</th>
                  <th className="py-3 px-4 font-bold">سقف استفاده</th>
                  <th className="py-3 px-4 font-bold">وضعیت</th>
                  <th className="py-3 px-4 font-bold">عملیات</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-[#262626]">
                {discounts.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="py-10 text-center text-slate-500">
                      کد تخفیفی تعریف نشده است.
                    </td>
                  </tr>
                ) : (
                  discounts.map((d) => (
                    <tr key={d.id}>
                      <td className="py-3 px-4 font-mono font-extrabold text-slate-900 dark:text-white" dir="ltr">
                        {d.code}
                      </td>
                      <td className="py-3 px-4 font-bold text-[#1DB954]">
                        {d.discount_type === 'percent'
                          ? `${toPersianDigits(d.value)}٪`
                          : formatToman(d.value)}
                      </td>
                      <td className="py-3 px-4">
                        <span className="px-2 py-0.5 rounded-md text-[11px] font-bold bg-slate-100 dark:bg-[#262626] text-slate-700 dark:text-[#D1D1D1]">
                          {DISCOUNT_SCOPE_LABELS[(d.applies_to || 'all') as DiscountAppliesTo] ||
                            DISCOUNT_SCOPE_LABELS.all}
                        </span>
                      </td>
                      <td className="py-3 px-4 text-slate-700 dark:text-[#D1D1D1]">
                        {toPersianDigits(d.used_count || 0)} /{' '}
                        {d.usage_limit ? toPersianDigits(d.usage_limit) : 'نامحدود'}
                      </td>
                      <td className="py-3 px-4">
                        <span
                          className={`px-2 py-0.5 rounded-md font-bold ${
                            d.is_active
                              ? 'bg-[#1DB954]/15 text-[#1DB954]'
                              : 'bg-rose-500/15 text-rose-500'
                          }`}
                        >
                          {d.is_active ? 'فعال' : 'غیرفعال'}
                        </span>
                      </td>
                      <td className="py-3 px-4 flex items-center gap-1.5">
                        <button
                          onClick={() => setEditingDiscount({ applies_to: 'all', ...d })}
                          className="p-1.5 rounded-lg hover:bg-slate-100 dark:hover:bg-[#282828] text-slate-500 hover:text-[#1DB954]"
                        >
                          <Edit2 className="w-4 h-4" />
                        </button>
                        <button
                          onClick={() => handleDeleteDiscount(d.id)}
                          className="p-1.5 rounded-lg hover:bg-rose-50 dark:hover:bg-rose-950/30 text-slate-500 hover:text-rose-500"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* TAB 4: PURCHASE CONSULTATION REQUESTS */}
      {activeTab === 'consultations' && (
        <div className="space-y-4">
          {/* Top Bar: Public URL Share + Search */}
          <div className="rounded-2xl p-4 bg-white dark:bg-[#181818] border border-slate-200 dark:border-[#282828] flex flex-col lg:flex-row lg:items-center justify-between gap-3">
            <div className="space-y-1">
              <div className="text-sm font-extrabold text-slate-900 dark:text-white flex items-center gap-2">
                <PhoneCall className="w-4 h-4 text-[#1DB954]" />
                <span>فرم عمومی درخواست مشاوره خرید</span>
              </div>
              <p className="text-xs text-slate-500 dark:text-[#A7A7A7]">
                لینک مستقیم صفحه عمومی (بدون نیاز به ورود) جهت قرار دادن در وب‌سایت و شبکه‌های اجتماعی:
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <code
                dir="ltr"
                className="px-3 py-2 rounded-xl text-xs font-mono bg-slate-100 dark:bg-[#121212] border border-slate-200 dark:border-[#2E2E2E] text-slate-700 dark:text-[#D1D1D1] select-all"
              >
                {typeof window !== 'undefined' ? `${window.location.origin}/consultation` : '/consultation'}
              </code>
              <button
                type="button"
                onClick={handleCopyConsultationLink}
                className="px-3.5 py-2 rounded-xl bg-[#1DB954] hover:bg-[#1ed760] text-black font-extrabold text-xs inline-flex items-center gap-1.5 transition-colors cursor-pointer"
              >
                {copiedConsultLink ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                <span>{copiedConsultLink ? 'کپی شد' : 'کپی لینک'}</span>
              </button>
            </div>
          </div>

          {!consultationsSynced && (
            <div className="rounded-xl p-3.5 bg-amber-50 dark:bg-amber-500/10 border border-amber-200 dark:border-amber-500/30 text-amber-800 dark:text-amber-300 text-xs leading-relaxed flex items-start gap-2.5">
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              <div className="space-y-1">
                <div className="font-bold">
                  {consultationsWarning ||
                    'اتصال به کالکشن consultation_requests در دایرکتوس برقرار نشد (نمایش موقت از حافظه).'}
                </div>
                <div className="text-[11px] opacity-90">
                  برای ذخیره دائمی در دایرکتوس، کالکشن <span className="font-mono font-bold">consultation_requests</span> را با کلید UUID و فیلدهای متنی <span className="font-mono">tracking_code, full_name, phone, company_name, business_type, team_size, preferred_plan, preferred_contact_time, message, source, status, admin_notes, reviewed_by, reviewed_at, date_created</span> ایجاد کنید.
                </div>
              </div>
            </div>
          )}

          {/* Filter & Search Bar */}
          <div className="flex flex-col md:flex-row gap-3 items-stretch md:items-center justify-between">
            <div className="flex flex-wrap gap-1.5">
              {(
                [
                  { id: 'all', label: `همه (${toPersianDigits(consultations.length)})` },
                  {
                    id: 'new',
                    label: `جدید (${toPersianDigits(
                      consultations.filter((c) => c.status === 'new').length
                    )})`,
                  },
                  { id: 'contacted', label: 'تماس گرفته شد' },
                  { id: 'in_progress', label: 'در حال پیگیری' },
                  { id: 'converted', label: 'تبدیل به مشتری' },
                  { id: 'cancelled', label: 'لغو شده' },
                ] as { id: 'all' | ConsultationRequestStatus; label: string }[]
              ).map((f) => (
                <button
                  key={f.id}
                  type="button"
                  onClick={() => setConsultationStatusFilter(f.id)}
                  className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-colors cursor-pointer ${
                    consultationStatusFilter === f.id
                      ? 'bg-[#1DB954] text-black'
                      : 'bg-white dark:bg-[#181818] text-slate-600 dark:text-[#B3B3B3] border border-slate-200 dark:border-[#2C2C2C] hover:border-[#1DB954]/50'
                  }`}
                >
                  {f.label}
                </button>
              ))}
            </div>

            <div className="relative w-full md:w-72">
              <Search className="w-4 h-4 text-slate-400 absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={consultationSearch}
                onChange={(e) => setConsultationSearch(e.target.value)}
                placeholder="جستجو در نام، شماره، سازمان یا کد پیگیری..."
                className="w-full h-9 pr-9 pl-3 rounded-xl text-xs bg-white dark:bg-[#181818] border border-slate-200 dark:border-[#2C2C2C] text-slate-900 dark:text-white focus:outline-none focus:border-[#1DB954]"
              />
            </div>
          </div>

          {/* Requests List */}
          {filteredConsultations.length === 0 ? (
            <div className="rounded-2xl p-10 text-center bg-white dark:bg-[#181818] border border-slate-200 dark:border-[#282828] space-y-2">
              <PhoneCall className="w-8 h-8 mx-auto text-slate-400 dark:text-[#555]" />
              <div className="text-sm font-bold text-slate-700 dark:text-[#D1D1D1]">
                هیچ درخواست مشاوره‌ای مطابق فیلتر فعلی ثبت نشده است
              </div>
              <p className="text-xs text-slate-500 dark:text-[#8E8E8E]">
                درخواست‌هایی که کاربران از طریق صفحه <span className="font-mono">/consultation</span> ثبت می‌کنند، به‌صورت لحظه‌ای اینجا نمایش داده می‌شوند.
              </p>
            </div>
          ) : (
            <div className="space-y-3">
              {filteredConsultations.map((item) => {
                const draft = consultationDrafts[item.id] || {
                  status: item.status,
                  admin_notes: item.admin_notes || '',
                };
                const statusMeta = CONSULTATION_STATUS_META[item.status] || CONSULTATION_STATUS_META.new;
                const telDigits = String(item.phone || '').replace(/[^\d+]/g, '');
                const isDirty =
                  draft.status !== item.status ||
                  (draft.admin_notes || '') !== (item.admin_notes || '');

                return (
                  <div
                    key={item.id}
                    className="rounded-2xl p-4 sm:p-5 bg-white dark:bg-[#181818] border border-slate-200 dark:border-[#282828] space-y-4"
                  >
                    {/* Row Header */}
                    <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
                      <div className="space-y-1.5 min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <h3 className="text-sm sm:text-base font-extrabold text-slate-900 dark:text-white">
                            {item.full_name}
                          </h3>
                          <span
                            className={`px-2 py-0.5 rounded-md text-[11px] font-bold ${statusMeta.badgeClass}`}
                          >
                            {statusMeta.label}
                          </span>
                          <span
                            dir="ltr"
                            className="text-[11px] font-mono text-slate-500 dark:text-[#8E8E8E]"
                          >
                            {item.tracking_code}
                          </span>
                        </div>

                        <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-slate-600 dark:text-[#B3B3B3]">
                          {telDigits && (
                            <a
                              href={`tel:${telDigits}`}
                              dir="ltr"
                              className="inline-flex items-center gap-1 font-mono font-bold text-emerald-700 dark:text-[#1DB954] hover:underline"
                            >
                              <PhoneCall className="w-3.5 h-3.5" />
                              <span>{item.phone}</span>
                            </a>
                          )}
                          {item.company_name && (
                            <span className="inline-flex items-center gap-1">
                              <Building2 className="w-3.5 h-3.5 text-slate-400" />
                              <span>{item.company_name}</span>
                              {item.business_type && (
                                <span className="text-slate-400">({item.business_type})</span>
                              )}
                            </span>
                          )}
                          {item.team_size && (
                            <span className="inline-flex items-center gap-1">
                              <Users className="w-3.5 h-3.5 text-slate-400" />
                              <span>تیم: {toPersianDigits(item.team_size)} نفر</span>
                            </span>
                          )}
                          {item.preferred_contact_time && (
                            <span className="inline-flex items-center gap-1">
                              <Clock className="w-3.5 h-3.5 text-slate-400" />
                              <span>زمان تماس: {item.preferred_contact_time}</span>
                            </span>
                          )}
                        </div>
                      </div>

                      <div className="flex items-center gap-2 shrink-0 text-[11px] text-slate-500 dark:text-[#8E8E8E]">
                        <span>{formatPersianDateTime(item.date_created)}</span>
                      </div>
                    </div>

                    {/* Topic & User Message */}
                    {(item.preferred_plan || item.message) && (
                      <div className="rounded-xl p-3 bg-slate-50 dark:bg-[#121212] border border-slate-200/80 dark:border-[#252525] space-y-1.5 text-xs">
                        {item.preferred_plan && (
                          <div className="text-slate-700 dark:text-[#D1D1D1]">
                            <span className="text-slate-500 dark:text-[#8E8E8E] ml-1.5">
                              موضوع / پلن مدنظر:
                            </span>
                            <span className="font-bold">{item.preferred_plan}</span>
                          </div>
                        )}
                        {item.message && (
                          <div className="flex items-start gap-1.5 text-slate-700 dark:text-[#C5C5C5] leading-relaxed whitespace-pre-wrap">
                            <MessageSquare className="w-3.5 h-3.5 text-slate-400 shrink-0 mt-0.5" />
                            <span>{item.message}</span>
                          </div>
                        )}
                      </div>
                    )}

                    {/* Super Admin Follow-up Controls */}
                    <div className="pt-3 border-t border-slate-100 dark:border-[#262626] grid grid-cols-1 md:grid-cols-12 gap-3 items-end">
                      <div className="md:col-span-3">
                        <label className="block text-[11px] font-bold text-slate-500 dark:text-[#A7A7A7] mb-1">
                          وضعیت پیگیری
                        </label>
                        <select
                          value={draft.status}
                          onChange={(e) =>
                            setConsultationDrafts((prev) => ({
                              ...prev,
                              [item.id]: {
                                ...draft,
                                status: e.target.value as ConsultationRequestStatus,
                              },
                            }))
                          }
                          className="w-full h-9 px-2.5 rounded-xl text-xs bg-slate-50 dark:bg-[#121212] border border-slate-300 dark:border-[#333] text-slate-900 dark:text-white focus:outline-none focus:border-[#1DB954]"
                        >
                          {(
                            Object.keys(CONSULTATION_STATUS_META) as ConsultationRequestStatus[]
                          ).map((st) => (
                            <option key={st} value={st}>
                              {CONSULTATION_STATUS_META[st].label}
                            </option>
                          ))}
                        </select>
                      </div>

                      <div className="md:col-span-6">
                        <label className="block text-[11px] font-bold text-slate-500 dark:text-[#A7A7A7] mb-1">
                          یادداشت داخلی سوپر ادمین
                        </label>
                        <input
                          type="text"
                          value={draft.admin_notes}
                          onChange={(e) =>
                            setConsultationDrafts((prev) => ({
                              ...prev,
                              [item.id]: { ...draft, admin_notes: e.target.value },
                            }))
                          }
                          placeholder="نتیجه تماس، تاریخ دمو یا پیشنهاد قیمت..."
                          className="w-full h-9 px-3 rounded-xl text-xs bg-slate-50 dark:bg-[#121212] border border-slate-300 dark:border-[#333] text-slate-900 dark:text-white focus:outline-none focus:border-[#1DB954]"
                        />
                      </div>

                      <div className="md:col-span-3 flex items-center justify-end gap-2">
                        <button
                          type="button"
                          onClick={() => handleSaveConsultation(item)}
                          disabled={savingConsultationId === item.id || !isDirty}
                          className="h-9 px-3.5 rounded-xl bg-[#1DB954] hover:bg-[#1ed760] disabled:opacity-45 text-black font-extrabold text-xs inline-flex items-center gap-1.5 transition-colors cursor-pointer"
                        >
                          {savingConsultationId === item.id ? (
                            <Loader2 className="w-3.5 h-3.5 animate-spin" />
                          ) : (
                            <Save className="w-3.5 h-3.5" />
                          )}
                          <span>ذخیره</span>
                        </button>

                        {confirmDeleteConsultationId === item.id ? (
                          <div className="flex items-center gap-1">
                            <button
                              type="button"
                              onClick={() => handleDeleteConsultation(item.id)}
                              disabled={deletingConsultationId === item.id}
                              className="h-9 px-2.5 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-[11px] font-bold cursor-pointer"
                            >
                              {deletingConsultationId === item.id ? '...' : 'تایید حذف'}
                            </button>
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteConsultationId(null)}
                              className="h-9 px-2 rounded-xl bg-slate-100 dark:bg-[#282828] text-slate-600 dark:text-[#D1D1D1] text-[11px] font-bold cursor-pointer"
                            >
                              لغو
                            </button>
                          </div>
                        ) : (
                          <button
                            type="button"
                            onClick={() => setConfirmDeleteConsultationId(item.id)}
                            className="h-9 w-9 rounded-xl flex items-center justify-center text-slate-400 hover:text-rose-500 hover:bg-rose-50 dark:hover:bg-rose-950/30 transition-colors cursor-pointer"
                            title="حذف درخواست"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        )}
                      </div>
                    </div>

                    {item.reviewed_by && item.reviewed_at && (
                      <div className="text-[11px] text-slate-400 dark:text-[#777]">
                        آخرین بررسی توسط {item.reviewed_by} در {formatPersianDateTime(item.reviewed_at)}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* TAB 5: ZARINPAL GATEWAY */}
      {activeTab === 'gateway' && (
        <form
          onSubmit={handleSaveGateway}
          className="max-w-xl rounded-2xl p-6 bg-white dark:bg-[#181818] border border-slate-200 dark:border-[#282828] space-y-4"
        >
          <div>
            <h3 className="text-base font-extrabold text-slate-900 dark:text-white flex items-center gap-2">
              <KeyRound className="w-5 h-5 text-[#1DB954]" />
              <span>تنظیمات درگاه پرداخت زرین‌پال</span>
            </h3>
            <p className="text-xs text-slate-500 dark:text-[#A7A7A7] mt-1 leading-relaxed">
              کد پذیرنده (Merchant ID) مستقیماً از کالکشن <span className="font-mono">project_settings</span> در فیلد{' '}
              <span className="font-mono">zarinpal_merchant</span> خوانده و ذخیره می‌شود.
            </p>
          </div>

          <div>
            <label className="block text-xs font-bold text-slate-600 dark:text-[#B3B3B3] mb-1.5">
              مرچنت‌کد زرین‌پال (zarinpal_merchant)
            </label>
            <div className="relative">
              <input
                type={showMerchant ? 'text' : 'password'}
                dir="ltr"
                value={merchantInput}
                onChange={(e) => setMerchantInput(e.target.value)}
                placeholder="xxxxxxxx-xxxx-xxxx-xxxx-xxxxxxxxxxxx"
                className="w-full pl-10 pr-3.5 py-2.5 rounded-xl text-sm font-mono bg-slate-50 dark:bg-[#121212] border border-slate-300 dark:border-[#333] text-slate-900 dark:text-white focus:outline-none focus:border-[#1DB954]"
              />
              <button
                type="button"
                onClick={() => setShowMerchant((v) => !v)}
                className="absolute left-3 top-2.5 text-slate-400 hover:text-slate-700 dark:hover:text-white"
              >
                {showMerchant ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
              </button>
            </div>
          </div>

          <button
            type="submit"
            disabled={savingGateway}
            className="px-5 py-2.5 rounded-xl bg-[#1DB954] hover:bg-[#1ed760] text-black font-extrabold text-sm flex items-center gap-2 disabled:opacity-60"
          >
            {savingGateway ? <Loader2 className="w-4 h-4 animate-spin" /> : <Save className="w-4 h-4" />}
            <span>ذخیره مرچنت‌کد</span>
          </button>
        </form>
      )}

      {/* PLAN EDIT MODAL */}
      {editingPlan && (
        <div className="fixed inset-0 z-[105] flex items-center justify-center bg-black/75 backdrop-blur-sm p-4 overflow-y-auto">
          <form
            onSubmit={handleSavePlan}
            className="w-full max-w-2xl rounded-2xl bg-white dark:bg-[#181818] border border-slate-200 dark:border-[#2C2C2C] p-6 space-y-4 my-auto max-h-[90vh] overflow-y-auto"
          >
            <div className="flex items-center justify-between pb-3 border-b border-slate-200 dark:border-[#282828]">
              <h3 className="text-base font-extrabold text-slate-900 dark:text-white">
                {editingPlan.id ? 'ویرایش پلن اشتراک' : 'ایجاد پلن اشتراک جدید'}
              </h3>
              <button type="button" onClick={() => setEditingPlan(null)} className="text-slate-400 hover:text-white">
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
              <div>
                <label className="block text-xs font-bold mb-1 text-slate-600 dark:text-[#B3B3B3]">نام پلن *</label>
                <input
                  required
                  value={editingPlan.name || ''}
                  onChange={(e) => setEditingPlan({ ...editingPlan, name: e.target.value })}
                  className="w-full px-3 py-2 rounded-xl text-sm bg-slate-50 dark:bg-[#121212] border border-slate-300 dark:border-[#333] text-slate-900 dark:text-white"
                />
              </div>
              <div>
                <label className="block text-xs font-bold mb-1 text-slate-600 dark:text-[#B3B3B3]">کد انگلیسی *</label>
                <input
                  required
                  dir="ltr"
                  value={editingPlan.code || ''}
                  onChange={(e) => setEditingPlan({ ...editingPlan, code: e.target.value })}
                  className="w-full px-3 py-2 rounded-xl text-sm font-mono bg-slate-50 dark:bg-[#121212] border border-slate-300 dark:border-[#333] text-slate-900 dark:text-white"
                />
              </div>
            </div>

            <div>
              <label className="block text-xs font-bold mb-1 text-slate-600 dark:text-[#B3B3B3]">توضیح کوتاه</label>
              <input
                value={editingPlan.description || ''}
                onChange={(e) => setEditingPlan({ ...editingPlan, description: e.target.value })}
                className="w-full px-3 py-2 rounded-xl text-sm bg-slate-50 dark:bg-[#121212] border border-slate-300 dark:border-[#333] text-slate-900 dark:text-white"
              />
            </div>

            {/* Custom Pricing Toggle */}
            <label className="flex items-start gap-2.5 p-3.5 rounded-xl bg-purple-50/60 dark:bg-purple-500/10 border border-purple-200 dark:border-purple-500/25 cursor-pointer">
              <input
                type="checkbox"
                checked={Boolean(editingPlan.is_custom_pricing)}
                onChange={(e) =>
                  setEditingPlan({
                    ...editingPlan,
                    is_custom_pricing: e.target.checked,
                    custom_price_label:
                      e.target.checked && !editingPlan.custom_price_label
                        ? 'تماس بگیرید'
                        : editingPlan.custom_price_label,
                    cta_label:
                      e.target.checked && !editingPlan.cta_label
                        ? 'تماس با فروش سازمانی'
                        : editingPlan.cta_label,
                  })
                }
                className="accent-[#1DB954] mt-0.5"
              />
              <div>
                <div className="text-xs font-extrabold text-purple-900 dark:text-purple-300 flex items-center gap-1.5">
                  <PhoneCall className="w-3.5 h-3.5" />
                  <span>پلن سفارشی / سازمانی بدون قیمت ثابت (تماس بگیرید)</span>
                </div>
                <div className="text-[11px] text-slate-600 dark:text-[#A7A7A7] mt-0.5">
                  در این حالت به جای قیمت و درگاه زرین‌پال، برچسب دلخواه و لینک تماس نمایش داده می‌شود و خرید مستقیم آنلاین برای این پلن غیرفعال می‌گردد.
                </div>
              </div>
            </label>

            {editingPlan.is_custom_pricing ? (
              <div className="p-4 rounded-xl bg-slate-50 dark:bg-[#141414] border border-slate-200 dark:border-[#2C2C2C] space-y-3">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-bold mb-1 text-slate-600 dark:text-[#B3B3B3]">
                      برچسب به جای قیمت (custom_price_label)
                    </label>
                    <input
                      type="text"
                      value={editingPlan.custom_price_label || ''}
                      onChange={(e) =>
                        setEditingPlan({ ...editingPlan, custom_price_label: e.target.value })
                      }
                      placeholder="تماس بگیرید"
                      className="w-full px-3 py-2 rounded-xl text-sm bg-white dark:bg-[#121212] border border-slate-300 dark:border-[#333] text-slate-900 dark:text-white"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-bold mb-1 text-slate-600 dark:text-[#B3B3B3]">
                      متن دکمه اقدام (cta_label)
                    </label>
                    <input
                      type="text"
                      value={editingPlan.cta_label || ''}
                      onChange={(e) =>
                        setEditingPlan({ ...editingPlan, cta_label: e.target.value })
                      }
                      placeholder="تماس با فروش سازمانی"
                      className="w-full px-3 py-2 rounded-xl text-sm bg-white dark:bg-[#121212] border border-slate-300 dark:border-[#333] text-slate-900 dark:text-white"
                    />
                  </div>
                </div>
                <div>
                  <label className="block text-xs font-bold mb-1 text-slate-600 dark:text-[#B3B3B3]">
                    لینک تماس دلخواه (cta_link)
                  </label>
                  <input
                    type="text"
                    dir="ltr"
                    value={editingPlan.cta_link || ''}
                    onChange={(e) =>
                      setEditingPlan({ ...editingPlan, cta_link: e.target.value })
                    }
                    placeholder="tel:02188888888 یا https://t.me/username یا https://wa.me/98912..."
                    className="w-full px-3 py-2 rounded-xl text-sm font-mono bg-white dark:bg-[#121212] border border-slate-300 dark:border-[#333] text-slate-900 dark:text-white"
                  />
                  <p className="text-[11px] text-slate-500 dark:text-[#8E8E8E] mt-1">
                    می‌توانید شماره تماس مستقیم، لینک تلگرام، واتساپ، ایمیل (<span className="font-mono">mailto:</span>) یا لینک صفحه تماس خود را وارد کنید.
                  </p>
                </div>
                <div>
                  <label className="block text-xs font-bold mb-1 text-slate-600 dark:text-[#B3B3B3]">
                    توضیح راه‌اندازی اختصاصی (اختیاری)
                  </label>
                  <input
                    type="text"
                    value={editingPlan.setup_fee_description || ''}
                    onChange={(e) =>
                      setEditingPlan({ ...editingPlan, setup_fee_description: e.target.value })
                    }
                    placeholder="مثلاً: پیاده‌سازی اختصاصی، انتقال داده‌ها و آموزش تیم"
                    className="w-full px-3 py-2 rounded-xl text-sm bg-white dark:bg-[#121212] border border-slate-300 dark:border-[#333] text-slate-900 dark:text-white"
                  />
                </div>
              </div>
            ) : (
              <>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <div>
                    <label className="block text-xs font-bold mb-1 text-slate-600 dark:text-[#B3B3B3]">قیمت ماهانه (تومان)</label>
                    <input
                      type="text"
                      inputMode="numeric"
                      pattern="[0-9,]*"
                      dir="ltr"
                      value={editingPlan.price_monthly ? formatMoneyInput(editingPlan.price_monthly) : ''}
                      placeholder="0"
                      onChange={(e) => setEditingPlan({ ...editingPlan, price_monthly: parseMoneyInput(e.target.value) })}
                      onFocus={(e) => handleNumericFocus(e)}
                      className="w-full px-3 py-2 rounded-xl text-sm font-mono tabular-nums bg-slate-50 dark:bg-[#121212] border border-slate-300 dark:border-[#333] text-slate-900 dark:text-white"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-bold mb-1 text-slate-600 dark:text-[#B3B3B3]">قیمت سه‌ماهه (تومان)</label>
                    <input
                      type="text"
                      inputMode="numeric"
                      pattern="[0-9,]*"
                      dir="ltr"
                      value={editingPlan.price_quarterly ? formatMoneyInput(editingPlan.price_quarterly) : ''}
                      placeholder="0"
                      onChange={(e) => setEditingPlan({ ...editingPlan, price_quarterly: parseMoneyInput(e.target.value) })}
                      onFocus={(e) => handleNumericFocus(e)}
                      className="w-full px-3 py-2 rounded-xl text-sm font-mono tabular-nums bg-slate-50 dark:bg-[#121212] border border-slate-300 dark:border-[#333] text-slate-900 dark:text-white"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-bold mb-1 text-slate-600 dark:text-[#B3B3B3]">قیمت سالانه (تومان)</label>
                    <input
                      type="text"
                      inputMode="numeric"
                      pattern="[0-9,]*"
                      dir="ltr"
                      value={editingPlan.price_yearly ? formatMoneyInput(editingPlan.price_yearly) : ''}
                      placeholder="0"
                      onChange={(e) => setEditingPlan({ ...editingPlan, price_yearly: parseMoneyInput(e.target.value) })}
                      onFocus={(e) => handleNumericFocus(e)}
                      className="w-full px-3 py-2 rounded-xl text-sm font-mono tabular-nums bg-slate-50 dark:bg-[#121212] border border-slate-300 dark:border-[#333] text-slate-900 dark:text-white"
                    />
                  </div>
                </div>

                {/* Setup Fee Section */}
                <div className="p-4 rounded-xl bg-amber-50/50 dark:bg-amber-500/5 border border-amber-200/80 dark:border-amber-500/20 space-y-3">
                  <div className="flex items-center gap-2 text-xs font-extrabold text-amber-800 dark:text-amber-300">
                    <Wrench className="w-4 h-4" />
                    <span>تنظیمات هزینه راه‌اندازی اولیه (Setup Fee)</span>
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label className="block text-xs font-bold mb-1 text-slate-600 dark:text-[#B3B3B3]">
                        مبلغ هزینه راه‌اندازی (تومان — ۰ = رایگان)
                      </label>
                      <input
                        type="text"
                        inputMode="numeric"
                        pattern="[0-9,]*"
                        dir="ltr"
                        value={editingPlan.setup_fee ? formatMoneyInput(editingPlan.setup_fee) : ''}
                        placeholder="0"
                        onChange={(e) =>
                          setEditingPlan({ ...editingPlan, setup_fee: Math.max(0, parseMoneyInput(e.target.value)) })
                        }
                        onFocus={(e) => handleNumericFocus(e)}
                        className="w-full px-3 py-2 rounded-xl text-sm font-mono tabular-nums bg-white dark:bg-[#121212] border border-slate-300 dark:border-[#333] text-slate-900 dark:text-white"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-bold mb-1 text-slate-600 dark:text-[#B3B3B3]">
                        توضیح هزینه راه‌اندازی در فاکتور
                      </label>
                      <input
                        type="text"
                        value={editingPlan.setup_fee_description || ''}
                        onChange={(e) =>
                          setEditingPlan({ ...editingPlan, setup_fee_description: e.target.value })
                        }
                        placeholder="مثلاً: راه‌اندازی، پیکربندی و آموزش اولیه"
                        className="w-full px-3 py-2 rounded-xl text-sm bg-white dark:bg-[#121212] border border-slate-300 dark:border-[#333] text-slate-900 dark:text-white"
                      />
                    </div>
                  </div>
                  <label className="flex items-center gap-2 text-xs cursor-pointer text-slate-700 dark:text-[#D1D1D1]">
                    <input
                      type="checkbox"
                      checked={Boolean(editingPlan.waive_setup_fee_on_yearly)}
                      onChange={(e) =>
                        setEditingPlan({ ...editingPlan, waive_setup_fee_on_yearly: e.target.checked })
                      }
                      className="accent-[#1DB954]"
                    />
                    <span>در صورت خرید اشتراک سالانه، هزینه راه‌اندازی رایگان (معاف) شود</span>
                  </label>
                </div>
              </>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div>
                <label className="block text-xs font-bold mb-1 text-slate-600 dark:text-[#B3B3B3]">سقف پرسنل (خالی=نامحدود)</label>
                <input
                  type="text"
                  inputMode="numeric"
                  pattern="[0-9]*"
                  dir="ltr"
                  value={editingPlan.max_personnel ?? ''}
                  placeholder="نامحدود"
                  onChange={(e) => {
                    const d = sanitizeDigits(e.target.value);
                    setEditingPlan({
                      ...editingPlan,
                      max_personnel: d === '' ? null : Number(d),
                    });
                  }}
                  onFocus={(e) => handleNumericFocus(e)}
                  className="w-full px-3 py-2 rounded-xl text-sm font-mono tabular-nums bg-slate-50 dark:bg-[#121212] border border-slate-300 dark:border-[#333] text-slate-900 dark:text-white"
                />
              </div>
              <div>
                <label className="block text-xs font-bold mb-1 text-slate-600 dark:text-[#B3B3B3]">سقف مشتری (خالی=نامحدود)</label>
                <input
                  type="text"
                  inputMode="numeric"
                  pattern="[0-9]*"
                  dir="ltr"
                  value={editingPlan.max_customers ?? ''}
                  placeholder="نامحدود"
                  onChange={(e) => {
                    const d = sanitizeDigits(e.target.value);
                    setEditingPlan({
                      ...editingPlan,
                      max_customers: d === '' ? null : Number(d),
                    });
                  }}
                  onFocus={(e) => handleNumericFocus(e)}
                  className="w-full px-3 py-2 rounded-xl text-sm font-mono tabular-nums bg-slate-50 dark:bg-[#121212] border border-slate-300 dark:border-[#333] text-slate-900 dark:text-white"
                />
              </div>
              <div>
                <label className="block text-xs font-bold mb-1 text-slate-600 dark:text-[#B3B3B3]">روزهای تست رایگان</label>
                <input
                  type="text"
                  inputMode="numeric"
                  pattern="[0-9]*"
                  dir="ltr"
                  value={editingPlan.trial_days ? String(editingPlan.trial_days) : ''}
                  placeholder="0"
                  onChange={(e) => setEditingPlan({ ...editingPlan, trial_days: parseMoneyInput(e.target.value) })}
                  onFocus={(e) => handleNumericFocus(e)}
                  className="w-full px-3 py-2 rounded-xl text-sm font-mono tabular-nums bg-slate-50 dark:bg-[#121212] border border-slate-300 dark:border-[#333] text-slate-900 dark:text-white"
                />
              </div>
            </div>

            <div>
              <label className="block text-xs font-bold mb-2 text-slate-600 dark:text-[#B3B3B3]">ماژول‌های مجاز در پلن</label>
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                {AVAILABLE_MODULES.map((m) => {
                  const checked = (editingPlan.enabled_modules || []).includes(m.key);
                  return (
                    <label
                      key={m.key}
                      className="flex items-center gap-2 text-xs p-2 rounded-lg bg-slate-50 dark:bg-[#121212] border border-slate-200 dark:border-[#2C2C2C] cursor-pointer"
                    >
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={(e) => {
                          const curr = editingPlan.enabled_modules || [];
                          setEditingPlan({
                            ...editingPlan,
                            enabled_modules: e.target.checked
                              ? [...curr, m.key]
                              : curr.filter((k) => k !== m.key),
                          });
                        }}
                        className="accent-[#1DB954]"
                      />
                      <span className="text-slate-800 dark:text-[#E1E1E1]">{m.label}</span>
                    </label>
                  );
                })}
              </div>
            </div>

            <div>
              <label className="block text-xs font-bold mb-1 text-slate-600 dark:text-[#B3B3B3]">
                امکانات نمایشی کارت (هر مورد در یک خط)
              </label>
              <textarea
                rows={3}
                value={featuresText}
                onChange={(e) => setFeaturesText(e.target.value)}
                className="w-full px-3 py-2 rounded-xl text-sm bg-slate-50 dark:bg-[#121212] border border-slate-300 dark:border-[#333] text-slate-900 dark:text-white"
              />
            </div>

            <div className="flex items-center gap-6 text-xs">
              <label className="flex items-center gap-2 cursor-pointer text-slate-700 dark:text-[#D1D1D1]">
                <input
                  type="checkbox"
                  checked={editingPlan.is_active !== false}
                  onChange={(e) => setEditingPlan({ ...editingPlan, is_active: e.target.checked })}
                  className="accent-[#1DB954]"
                />
                <span>پلن فعال باشد</span>
              </label>
              <label className="flex items-center gap-2 cursor-pointer text-slate-700 dark:text-[#D1D1D1]">
                <input
                  type="checkbox"
                  checked={editingPlan.is_public !== false}
                  onChange={(e) => setEditingPlan({ ...editingPlan, is_public: e.target.checked })}
                  className="accent-[#1DB954]"
                />
                <span>نمایش در فروشگاه عمومی</span>
              </label>
            </div>

            <div className="flex justify-end gap-2 pt-3 border-t border-slate-200 dark:border-[#282828]">
              <button
                type="button"
                onClick={() => setEditingPlan(null)}
                className="px-4 py-2 rounded-xl text-xs font-bold bg-slate-100 dark:bg-[#282828] text-slate-700 dark:text-[#D1D1D1]"
              >
                انصراف
              </button>
              <button
                type="submit"
                disabled={savingPlan}
                className="px-5 py-2 rounded-xl text-xs font-extrabold bg-[#1DB954] text-black flex items-center gap-1.5"
              >
                {savingPlan && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                <span>ذخیره پلن</span>
              </button>
            </div>
          </form>
        </div>
      )}

      {/* DISCOUNT EDIT MODAL */}
      {editingDiscount && (
        <div className="fixed inset-0 z-[105] flex items-center justify-center bg-black/75 backdrop-blur-sm p-4">
          <form
            onSubmit={handleSaveDiscount}
            className="w-full max-w-md rounded-2xl bg-white dark:bg-[#181818] border border-slate-200 dark:border-[#2C2C2C] p-6 space-y-4"
          >
            <div className="flex items-center justify-between pb-3 border-b border-slate-200 dark:border-[#282828]">
              <h3 className="text-base font-extrabold text-slate-900 dark:text-white">
                {editingDiscount.id ? 'ویرایش کد تخفیف' : 'ایجاد کد تخفیف جدید'}
              </h3>
              <button type="button" onClick={() => setEditingDiscount(null)} className="text-slate-400">
                <X className="w-5 h-5" />
              </button>
            </div>

            <div>
              <label className="block text-xs font-bold mb-1 text-slate-600 dark:text-[#B3B3B3]">کد تخفیف *</label>
              <input
                required
                dir="ltr"
                value={editingDiscount.code || ''}
                onChange={(e) => setEditingDiscount({ ...editingDiscount, code: e.target.value.toUpperCase() })}
                placeholder="WELCOME30"
                className="w-full px-3 py-2 rounded-xl text-sm font-mono bg-slate-50 dark:bg-[#121212] border border-slate-300 dark:border-[#333] text-slate-900 dark:text-white"
              />
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-bold mb-1 text-slate-600 dark:text-[#B3B3B3]">نوع تخفیف</label>
                <select
                  value={editingDiscount.discount_type || 'percent'}
                  onChange={(e) =>
                    setEditingDiscount({
                      ...editingDiscount,
                      discount_type: e.target.value as 'percent' | 'fixed',
                    })
                  }
                  className="w-full px-3 py-2 rounded-xl text-sm bg-slate-50 dark:bg-[#121212] border border-slate-300 dark:border-[#333] text-slate-900 dark:text-white"
                >
                  <option value="percent">درصدی (%)</option>
                  <option value="fixed">مبلغ ثابت (تومان)</option>
                </select>
              </div>
              <div>
                <label className="block text-xs font-bold mb-1 text-slate-600 dark:text-[#B3B3B3]">مقدار</label>
                <input
                  type="text"
                  inputMode="numeric"
                  pattern="[0-9,]*"
                  dir="ltr"
                  required
                  value={
                    editingDiscount.value
                      ? editingDiscount.discount_type === 'fixed'
                        ? formatMoneyInput(editingDiscount.value)
                        : String(editingDiscount.value)
                      : ''
                  }
                  placeholder={editingDiscount.discount_type === 'fixed' ? '500,000' : '20'}
                  onChange={(e) => setEditingDiscount({ ...editingDiscount, value: parseMoneyInput(e.target.value) })}
                  onFocus={(e) => handleNumericFocus(e)}
                  className="w-full px-3 py-2 rounded-xl text-sm font-mono tabular-nums bg-slate-50 dark:bg-[#121212] border border-slate-300 dark:border-[#333] text-slate-900 dark:text-white"
                />
              </div>
            </div>

            <div>
              <label className="block text-xs font-bold mb-1 text-slate-600 dark:text-[#B3B3B3]">
                دامنه اعمال کد تخفیف
              </label>
              <select
                value={editingDiscount.applies_to || 'all'}
                onChange={(e) =>
                  setEditingDiscount({
                    ...editingDiscount,
                    applies_to: e.target.value as DiscountAppliesTo,
                  })
                }
                className="w-full px-3 py-2 rounded-xl text-sm bg-slate-50 dark:bg-[#121212] border border-slate-300 dark:border-[#333] text-slate-900 dark:text-white"
              >
                <option value="all">کل فاکتور (اشتراک + هزینه راه‌اندازی)</option>
                <option value="subscription_only">فقط روی هزینه اشتراک دوره</option>
                <option value="setup_fee_only">فقط روی هزینه راه‌اندازی اولیه</option>
              </select>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-bold mb-1 text-slate-600 dark:text-[#B3B3B3]">سقف مبلغ (تومان)</label>
                <input
                  type="text"
                  inputMode="numeric"
                  pattern="[0-9,]*"
                  dir="ltr"
                  value={editingDiscount.max_discount_amount ? formatMoneyInput(editingDiscount.max_discount_amount) : ''}
                  placeholder="نامحدود"
                  onChange={(e) => {
                    const d = sanitizeDigits(e.target.value);
                    setEditingDiscount({
                      ...editingDiscount,
                      max_discount_amount: d === '' ? null : Number(d),
                    });
                  }}
                  onFocus={(e) => handleNumericFocus(e)}
                  className="w-full px-3 py-2 rounded-xl text-sm font-mono tabular-nums bg-slate-50 dark:bg-[#121212] border border-slate-300 dark:border-[#333] text-slate-900 dark:text-white"
                />
              </div>
              <div>
                <label className="block text-xs font-bold mb-1 text-slate-600 dark:text-[#B3B3B3]">سقف دفعات</label>
                <input
                  type="text"
                  inputMode="numeric"
                  pattern="[0-9]*"
                  dir="ltr"
                  value={editingDiscount.usage_limit ?? ''}
                  placeholder="نامحدود"
                  onChange={(e) => {
                    const d = sanitizeDigits(e.target.value);
                    setEditingDiscount({
                      ...editingDiscount,
                      usage_limit: d === '' ? null : Number(d),
                    });
                  }}
                  onFocus={(e) => handleNumericFocus(e)}
                  className="w-full px-3 py-2 rounded-xl text-sm font-mono tabular-nums bg-slate-50 dark:bg-[#121212] border border-slate-300 dark:border-[#333] text-slate-900 dark:text-white"
                />
              </div>
            </div>

            <label className="flex items-center gap-2 text-xs cursor-pointer text-slate-700 dark:text-[#D1D1D1]">
              <input
                type="checkbox"
                checked={editingDiscount.is_active !== false}
                onChange={(e) => setEditingDiscount({ ...editingDiscount, is_active: e.target.checked })}
                className="accent-[#1DB954]"
              />
              <span>کد تخفیف فعال باشد</span>
            </label>

            <div className="flex justify-end gap-2 pt-3 border-t border-slate-200 dark:border-[#282828]">
              <button
                type="button"
                onClick={() => setEditingDiscount(null)}
                className="px-4 py-2 rounded-xl text-xs font-bold bg-slate-100 dark:bg-[#282828] text-slate-700 dark:text-[#D1D1D1]"
              >
                انصراف
              </button>
              <button
                type="submit"
                disabled={savingDiscount}
                className="px-5 py-2 rounded-xl text-xs font-extrabold bg-[#1DB954] text-black flex items-center gap-1.5"
              >
                {savingDiscount && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                <span>ذخیره</span>
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};
