import React, { useEffect, useState, useMemo } from 'react';
import {
  X,
  Check,
  Sparkles,
  Building2,
  CreditCard,
  Tag,
  ShieldCheck,
  Loader2,
  AlertCircle,
  CheckCircle2,
  ArrowRight,
  ExternalLink,
  Users,
  Briefcase,
  Clock,
  Lock,
  Mail,
  Phone,
  User,
  Wrench,
  LogIn,
  LayoutDashboard,
  PhoneCall,
} from 'lucide-react';
import { SubscriptionPlan, BillingCycle, DiscountAppliesTo, AuthUser, Personnel, Tenant } from '../types';
import {
  fetchBillingPlans,
  checkTenantSlugAvailability,
  validateBillingDiscountCode,
  initiateBillingCheckout,
  fetchBillingOrderStatus,
  BillingOrderStatusResponse,
} from '../api';
import { formatToman, formatPersianDate, toPersianDigits } from '../utils';
import { BrandLogo } from './BrandLogo';
import { ThemeToggle } from './ThemeToggle';

type PaidBillingCycle = 'monthly' | 'quarterly' | 'yearly';

interface ServiceStoreModalProps {
  isOpen: boolean;
  onClose: () => void;
  variant?: 'modal' | 'page';
  initialCycle?: PaidBillingCycle;
  mode?: 'new_tenant' | 'renewal' | 'upgrade';
  targetTenant?: Tenant | null;
  currentUser?: AuthUser | null;
  currentPersonnel?: Personnel | null;
  onOpenConsultation?: (planHint?: string) => void;
  onProvisionSuccess?: (info: { orderCode: string; tenant?: Tenant; isNewTenant: boolean }) => void;
}

const CYCLE_LABELS: Record<BillingCycle, { title: string; badge?: string }> = {
  monthly: { title: 'ماهانه' },
  quarterly: { title: 'سه‌ماهه', badge: 'به‌صرفه' },
  yearly: { title: 'سالانه', badge: '۲ ماه رایگان' },
  trial: { title: 'آزمایشی رایگان' },
  custom: { title: 'سفارشی' },
};

function getSafeCtaHref(raw?: string | null): string | null {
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
  if (/^\+?[\d\s\-()]{5,25}$/.test(val)) {
    return `tel:${val.replace(/[\s\-()]/g, '')}`;
  }
  return null;
}

export const ServiceStoreModal: React.FC<ServiceStoreModalProps> = ({
  isOpen,
  onClose,
  variant = 'modal',
  initialCycle = 'monthly',
  mode = 'new_tenant',
  targetTenant = null,
  currentUser = null,
  currentPersonnel = null,
  onOpenConsultation,
  onProvisionSuccess,
}) => {
  const [plans, setPlans] = useState<SubscriptionPlan[]>([]);
  const [loadingPlans, setLoadingPlans] = useState(false);
  const [step, setStep] = useState<'plan' | 'checkout' | 'redirect'>('plan');

  const [selectedPlanId, setSelectedPlanId] = useState<string>('');
  const [selectedCycle, setSelectedCycle] = useState<PaidBillingCycle>(initialCycle);
  const [isTrialCheckout, setIsTrialCheckout] = useState(false);
  const checkoutCycle: BillingCycle = isTrialCheckout ? 'trial' : selectedCycle;

  // New organization fields
  const [companyName, setCompanyName] = useState('');
  const [slug, setSlug] = useState('');
  const [slugStatus, setSlugStatus] = useState<{
    checking: boolean;
    available?: boolean;
    message?: string;
  }>({ checking: false });
  const [companyPhone, setCompanyPhone] = useState('');
  const [companyAddress, setCompanyAddress] = useState('');

  // Buyer account fields
  const [buyerName, setBuyerName] = useState('');
  const [buyerEmail, setBuyerEmail] = useState('');
  const [buyerPhone, setBuyerPhone] = useState('');
  const [buyerPassword, setBuyerPassword] = useState('');

  // Discount state
  const [discountInput, setDiscountInput] = useState('');
  const [appliedDiscount, setAppliedDiscount] = useState<{
    code: string;
    appliesTo?: DiscountAppliesTo;
    baseAmount: number;
    discountAmount: number;
    finalAmount: number;
  } | null>(null);
  const [discountError, setDiscountError] = useState('');
  const [checkingDiscount, setCheckingDiscount] = useState(false);

  // Submission
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [paymentRedirectUrl, setPaymentRedirectUrl] = useState('');
  const [createdOrderCode, setCreatedOrderCode] = useState('');

  useEffect(() => {
    if (!isOpen) return;
    setStep('plan');
    setSelectedCycle(initialCycle);
    setIsTrialCheckout(false);
    setErrorMsg('');
    setDiscountError('');
    setAppliedDiscount(null);
    setDiscountInput('');
    setPaymentRedirectUrl('');
    setCreatedOrderCode('');

    if (currentUser || currentPersonnel) {
      setBuyerName(currentPersonnel?.name || currentUser?.name || '');
      setBuyerEmail(currentPersonnel?.email || currentUser?.email || '');
      setBuyerPhone(currentPersonnel?.phone || '');
    }

    setLoadingPlans(true);
    fetchBillingPlans()
      .then((list) => {
        setPlans(list);
        if (list.length > 0) {
          const selectablePlans = list.filter((p) => !p.is_custom_pricing);
          const preferred =
            targetTenant?.plan_id &&
            selectablePlans.some((p) => String(p.id) === String(targetTenant.plan_id))
              ? String(targetTenant.plan_id)
              : selectablePlans.length > 0
              ? selectablePlans[Math.min(1, selectablePlans.length - 1)].id
              : list[0].id;
          setSelectedPlanId(preferred);
        }
      })
      .catch((e) => setErrorMsg(e?.message || 'خطا در بارگذاری پلن‌ها'))
      .finally(() => setLoadingPlans(false));
  }, [isOpen, initialCycle, currentUser, currentPersonnel, targetTenant]);

  // Debounced slug check
  useEffect(() => {
    if (mode !== 'new_tenant' || step !== 'checkout') return;
    const clean = slug.trim();
    if (!clean) {
      setSlugStatus({ checking: false });
      return;
    }
    const timer = setTimeout(() => {
      setSlugStatus({ checking: true });
      checkTenantSlugAvailability(clean)
        .then((res) => {
          setSlugStatus({
            checking: false,
            available: res.available,
            message: res.message,
          });
        })
        .catch(() => setSlugStatus({ checking: false }));
    }, 400);
    return () => clearTimeout(timer);
  }, [slug, mode, step]);

  // Reset applied discount if plan or cycle changes
  useEffect(() => {
    setAppliedDiscount(null);
    setDiscountError('');
  }, [selectedPlanId, checkoutCycle]);

  const selectedPlan = useMemo(
    () => plans.find((p) => String(p.id) === String(selectedPlanId)) || plans[0] || null,
    [plans, selectedPlanId]
  );

  const getCyclePrice = (plan: SubscriptionPlan, cycle: BillingCycle): number => {
    if (cycle === 'trial') return 0;
    if (cycle === 'quarterly') return Number(plan.price_quarterly ?? plan.price_monthly * 3);
    if (cycle === 'yearly') return Number(plan.price_yearly ?? plan.price_monthly * 10);
    return Number(plan.price_monthly || 0);
  };

  const getSetupFeeInfo = (plan: SubscriptionPlan, cycle: BillingCycle) => {
    const rawSetupFee = Math.max(0, Math.round(Number(plan.setup_fee || 0)));
    const alreadyPaid =
      (mode === 'renewal' || mode === 'upgrade') && Boolean(targetTenant?.setup_fee_paid);
    const waivedOnTrial = cycle === 'trial' && rawSetupFee > 0;
    const waivedOnYearly =
      !alreadyPaid &&
      cycle === 'yearly' &&
      Boolean(plan.waive_setup_fee_on_yearly) &&
      rawSetupFee > 0;
    const amount = alreadyPaid || cycle === 'trial' || waivedOnYearly ? 0 : rawSetupFee;
    return { amount, rawSetupFee, alreadyPaid, waivedOnTrial, waivedOnYearly };
  };

  const subscriptionPrice = selectedPlan ? getCyclePrice(selectedPlan, checkoutCycle) : 0;
  const setupFeeInfo = selectedPlan
    ? getSetupFeeInfo(selectedPlan, checkoutCycle)
    : { amount: 0, rawSetupFee: 0, alreadyPaid: false, waivedOnTrial: false, waivedOnYearly: false };
  const basePrice = subscriptionPrice + setupFeeInfo.amount;
  const discountAmount = appliedDiscount ? appliedDiscount.discountAmount : 0;
  const finalPrice = Math.max(0, basePrice - discountAmount);

  const handleApplyDiscount = async () => {
    if (!selectedPlan || !discountInput.trim()) return;
    setCheckingDiscount(true);
    setDiscountError('');
    try {
      const res = await validateBillingDiscountCode({
        code: discountInput.trim(),
        plan_id: selectedPlan.id,
        billing_cycle: checkoutCycle,
        transaction_type: mode,
        tenant_id: targetTenant?.id,
      });
      if (res.valid) {
        setAppliedDiscount({
          code: res.code || discountInput.trim(),
          appliesTo: res.applies_to || 'all',
          baseAmount: res.base_amount,
          discountAmount: res.discount_amount,
          finalAmount: res.final_amount,
        });
      } else {
        setAppliedDiscount(null);
        setDiscountError(res.error || 'کد تخفیف معتبر نیست.');
      }
    } catch (e: any) {
      setAppliedDiscount(null);
      setDiscountError(e?.message || 'کد تخفیف معتبر نیست.');
    } finally {
      setCheckingDiscount(false);
    }
  };

  const handleSubmitCheckout = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedPlan) return;
    setErrorMsg('');

    if (mode === 'new_tenant') {
      if (!companyName.trim() || !slug.trim()) {
        setErrorMsg('نام سازمان و شناسه انگلیسی الزامی است.');
        return;
      }
      if (slugStatus.available === false) {
        setErrorMsg(slugStatus.message || 'شناسه انگلیسی واردشده قابل استفاده نیست.');
        return;
      }
      if (!buyerName.trim() || !buyerEmail.trim() || !buyerPhone.trim()) {
        setErrorMsg('تکمیل نام، ایمیل و شماره موبایل مدیر سازمان الزامی است.');
        return;
      }
      if (!currentUser && buyerPassword.length < 6) {
        setErrorMsg('کلمه عبور حساب مدیریت باید حداقل ۶ کاراکتر باشد.');
        return;
      }
    }

    setSubmitting(true);
    try {
      const res = await initiateBillingCheckout({
        transaction_type: mode,
        plan_id: selectedPlan.id,
        billing_cycle: checkoutCycle,
        discount_code: appliedDiscount?.code || undefined,
        tenant_id: targetTenant?.id,
        company_name: mode === 'new_tenant' ? companyName.trim() : undefined,
        slug: mode === 'new_tenant' ? slug.trim() : undefined,
        company_phone: mode === 'new_tenant' ? companyPhone.trim() || buyerPhone.trim() : undefined,
        company_address: mode === 'new_tenant' ? companyAddress.trim() : undefined,
        buyer_name: buyerName.trim() || undefined,
        buyer_email: buyerEmail.trim() || undefined,
        buyer_phone: buyerPhone.trim() || undefined,
        buyer_password: !currentUser && mode === 'new_tenant' ? buyerPassword : undefined,
      });

      setCreatedOrderCode(res.order_code);

      if (res.instant) {
        onProvisionSuccess?.({
          orderCode: res.order_code,
          tenant: res.tenant,
          isNewTenant: mode === 'new_tenant',
        });
        onClose();
        return;
      }

      if (res.payment_url) {
        setPaymentRedirectUrl(res.payment_url);
        setStep('redirect');
        // Redirect browser to Zarinpal StartPay
        try {
          window.location.assign(res.payment_url);
        } catch {}
      }
    } catch (err: any) {
      setErrorMsg(err?.message || 'خطا در ثبت سفارش و اتصال به درگاه زرین‌پال');
    } finally {
      setSubmitting(false);
    }
  };

  if (!isOpen) return null;

  const modalTitle =
    mode === 'new_tenant'
      ? 'خرید اشتراک و راه‌اندازی خودکار سازمان جدید'
      : mode === 'upgrade'
      ? `ارتقای پلن اشتراک ${targetTenant?.name || ''}`
      : `تمدید اشتراک ${targetTenant?.name || ''}`;

  const bodyContent = (
    <>
      {errorMsg && (
        <div className="mb-4 flex items-start gap-2.5 p-3.5 rounded-xl bg-rose-50 dark:bg-[#E22134]/10 border border-rose-200 dark:border-[#E22134]/30 text-rose-700 dark:text-[#ff6b7a] text-sm">
          <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
          <span>{errorMsg}</span>
        </div>
      )}

      {step === 'plan' && (
        <div className="space-y-6">
          {/* Billing Cycle Selector */}
          <div className="flex flex-wrap items-center justify-center gap-2">
            {(['monthly', 'quarterly', 'yearly'] as PaidBillingCycle[]).map((cycle) => (
              <button
                key={cycle}
                type="button"
                onClick={() => {
                  setIsTrialCheckout(false);
                  setSelectedCycle(cycle);
                }}
                className={`px-4 py-2 rounded-xl text-sm font-bold transition-all flex items-center gap-2 border cursor-pointer ${
                  selectedCycle === cycle
                    ? 'bg-[#1DB954] text-black border-[#1DB954] shadow-md shadow-[#1DB954]/20'
                    : 'bg-slate-100 dark:bg-[#222222] text-slate-700 dark:text-[#D1D1D1] border-slate-200 dark:border-[#333] hover:border-[#1DB954]/50'
                }`}
              >
                <span>{CYCLE_LABELS[cycle].title}</span>
                {CYCLE_LABELS[cycle].badge && (
                  <span
                    className={`text-[10px] px-1.5 py-0.5 rounded-md font-extrabold ${
                      selectedCycle === cycle
                        ? 'bg-black/15 text-black'
                        : 'bg-[#1DB954]/15 text-[#1DB954]'
                    }`}
                  >
                    {CYCLE_LABELS[cycle].badge}
                  </span>
                )}
              </button>
            ))}
          </div>

          {loadingPlans ? (
            <div className="flex flex-col items-center justify-center py-16 gap-3 text-slate-500 dark:text-[#A7A7A7]">
              <Loader2 className="w-8 h-8 animate-spin text-[#1DB954]" />
              <span className="text-sm">در حال دریافت تعرفه‌ها و پلن‌های اشتراک...</span>
            </div>
          ) : plans.length === 0 ? (
            <div className="text-center py-12 text-slate-500 dark:text-[#A7A7A7] text-sm">
              در حال حاضر پلن فعالی برای فروش تعریف نشده است.
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
              {plans.map((plan) => {
                const isCustom = Boolean(plan.is_custom_pricing);
                const safeCtaHref = getSafeCtaHref(plan.cta_link);
                const isSelected = !isCustom && String(selectedPlan?.id) === String(plan.id);
                const price = getCyclePrice(plan, selectedCycle);
                const planSetup = getSetupFeeInfo(plan, selectedCycle);
                    const canTrial =
                      !isCustom &&
                      Number(plan.trial_days || 0) > 0 &&
                      (mode === 'new_tenant' || !targetTenant?.trial_used);

                    return (
                      <div
                        key={plan.id}
                        onClick={() => {
                          if (!isCustom) setSelectedPlanId(plan.id);
                        }}
                        className={`rounded-2xl p-5 border-2 transition-all flex flex-col justify-between ${
                          isCustom
                            ? 'border-slate-200 dark:border-[#333] bg-gradient-to-b from-slate-50 to-white dark:from-[#1E1E1E] dark:to-[#181818]'
                            : isSelected
                            ? 'cursor-pointer border-[#1DB954] bg-emerald-50/50 dark:bg-[#1DB954]/5 shadow-lg shadow-[#1DB954]/10'
                            : 'cursor-pointer border-slate-200 dark:border-[#2C2C2C] bg-white dark:bg-[#1F1F1F] hover:border-slate-300 dark:hover:border-[#3E3E3E]'
                        }`}
                      >
                        <div>
                          <div className="flex items-center justify-between mb-2 gap-2">
                            <h3 className="text-lg font-extrabold text-slate-900 dark:text-white">
                              {plan.name}
                            </h3>
                            {isCustom ? (
                              <span className="px-2 py-0.5 rounded-lg text-[10px] font-extrabold bg-amber-500/15 text-amber-600 dark:text-amber-400 border border-amber-500/30">
                                سازمانی
                              </span>
                            ) : (
                              isSelected && (
                                <span className="w-6 h-6 rounded-full bg-[#1DB954] text-black flex items-center justify-center shrink-0">
                                  <Check className="w-4 h-4 stroke-[3]" />
                                </span>
                              )
                            )}
                          </div>
                          {plan.description && (
                            <p className="text-xs text-slate-500 dark:text-[#A7A7A7] mb-4 leading-relaxed">
                              {plan.description}
                            </p>
                          )}

                          <div className="py-3 px-3.5 rounded-xl bg-slate-100/80 dark:bg-[#141414] border border-slate-200/80 dark:border-[#2A2A2A] mb-4 space-y-1.5">
                            {isCustom ? (
                              <>
                                <div className="text-xl font-black text-slate-900 dark:text-white">
                                  {plan.custom_price_label || 'تماس بگیرید'}
                                </div>
                                <div className="text-[11px] text-slate-500 dark:text-[#A7A7A7]">
                                  تعرفه و شرایط اختصاصی بر اساس نیاز سازمان
                                </div>
                                {plan.setup_fee_description && (
                                  <div className="pt-1.5 mt-1 border-t border-slate-200/70 dark:border-[#262626] text-[11px] text-slate-600 dark:text-[#B3B3B3] flex items-start gap-1.5">
                                    <Wrench className="w-3 h-3 text-[#1DB954] shrink-0 mt-0.5" />
                                    <span>{plan.setup_fee_description}</span>
                                  </div>
                                )}
                              </>
                            ) : (
                              <>
                                <div className="text-xl font-black text-slate-900 dark:text-white">
                                  {price === 0 ? 'رایگان' : formatToman(price)}
                                </div>
                                <div className="text-[11px] text-slate-500 dark:text-[#A7A7A7]">
                                  حق اشتراک — بازه {CYCLE_LABELS[selectedCycle].title}
                                </div>
                                {planSetup.rawSetupFee > 0 && (
                                  <div className="pt-1.5 mt-1 border-t border-slate-200/70 dark:border-[#262626] text-[11px] flex items-center justify-between gap-1.5 flex-wrap">
                                    <span className="text-slate-600 dark:text-[#B3B3B3] flex items-center gap-1">
                                      <Wrench className="w-3 h-3 text-[#1DB954]" />
                                      <span>هزینه راه‌اندازی (یک‌باره):</span>
                                    </span>
                                    {planSetup.alreadyPaid ? (
                                      <span className="font-bold text-[#1DB954]">قبلاً تسویه شده</span>
                                    ) : planSetup.waivedOnYearly ? (
                                      <span className="flex items-center gap-1.5">
                                        <span className="line-through text-slate-400">
                                          {formatToman(planSetup.rawSetupFee)}
                                        </span>
                                        <span className="font-extrabold text-[#1DB954]">رایگان در سالانه</span>
                                      </span>
                                    ) : (
                                      <span className="font-bold text-slate-800 dark:text-white">
                                        +{formatToman(planSetup.amount)}
                                      </span>
                                    )}
                                  </div>
                                )}
                              </>
                            )}
                          </div>

                          <div className="grid grid-cols-2 gap-2 mb-4 text-xs">
                            <div className="flex items-center gap-1.5 text-slate-700 dark:text-[#D1D1D1] bg-slate-50 dark:bg-[#242424] px-2.5 py-1.5 rounded-lg">
                              <Users className="w-3.5 h-3.5 text-[#1DB954]" />
                              <span>
                                {plan.max_personnel
                                  ? `تا ${toPersianDigits(plan.max_personnel)} پرسنل`
                                  : 'پرسنل نامحدود'}
                              </span>
                            </div>
                            <div className="flex items-center gap-1.5 text-slate-700 dark:text-[#D1D1D1] bg-slate-50 dark:bg-[#242424] px-2.5 py-1.5 rounded-lg">
                              <Briefcase className="w-3.5 h-3.5 text-[#1DB954]" />
                              <span>
                                {plan.max_customers
                                  ? `تا ${toPersianDigits(plan.max_customers)} مشتری`
                                  : 'مشتری نامحدود'}
                              </span>
                            </div>
                          </div>

                          {Array.isArray(plan.features_list) && plan.features_list.length > 0 && (
                            <ul className="space-y-2 mb-4">
                              {plan.features_list.map((feat, idx) => (
                                <li
                                  key={idx}
                                  className="flex items-start gap-2 text-xs text-slate-600 dark:text-[#C5C5C5]"
                                >
                                  <CheckCircle2 className="w-3.5 h-3.5 text-[#1DB954] shrink-0 mt-0.5" />
                                  <span>{feat}</span>
                                </li>
                              ))}
                            </ul>
                          )}
                        </div>

                        <div className="space-y-2 pt-3 border-t border-slate-200/70 dark:border-[#2A2A2A]">
                          {isCustom ? (
                            safeCtaHref ? (
                              <a
                                href={safeCtaHref}
                                target={safeCtaHref.startsWith('http') ? '_blank' : undefined}
                                rel={safeCtaHref.startsWith('http') ? 'noopener noreferrer' : undefined}
                                onClick={(e) => e.stopPropagation()}
                                className="w-full py-2.5 px-4 rounded-xl text-sm font-extrabold bg-slate-900 dark:bg-white hover:bg-slate-800 dark:hover:bg-slate-200 text-white dark:text-black transition-colors flex items-center justify-center gap-2"
                              >
                                {safeCtaHref.startsWith('tel:') ? (
                                  <Phone className="w-4 h-4" />
                                ) : (
                                  <ExternalLink className="w-4 h-4" />
                                )}
                                <span>{plan.cta_label || 'تماس با واحد فروش'}</span>
                              </a>
                            ) : onOpenConsultation ? (
                              <a
                                href="/consultation"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  if (!e.metaKey && !e.ctrlKey && !e.shiftKey && !e.altKey) {
                                    e.preventDefault();
                                    onOpenConsultation(plan.name);
                                  }
                                }}
                                className="w-full py-2.5 px-4 rounded-xl text-sm font-extrabold bg-slate-900 dark:bg-white hover:bg-slate-800 dark:hover:bg-slate-200 text-white dark:text-black transition-colors flex items-center justify-center gap-2 cursor-pointer"
                              >
                                <PhoneCall className="w-4 h-4" />
                                <span>{plan.cta_label || 'درخواست مشاوره و استعلام قیمت'}</span>
                              </a>
                            ) : (
                              <div className="w-full py-2.5 px-4 rounded-xl text-sm font-bold text-center bg-slate-100 dark:bg-[#262626] text-slate-600 dark:text-[#B3B3B3]">
                                {plan.cta_label || 'تماس بگیرید'}
                              </div>
                            )
                          ) : (
                            <>
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  setSelectedPlanId(plan.id);
                                  setIsTrialCheckout(false);
                                  setStep('checkout');
                                }}
                                className={`w-full py-2.5 rounded-xl text-sm font-extrabold transition-colors cursor-pointer ${
                                  isSelected
                                    ? 'bg-[#1DB954] hover:bg-[#1ed760] text-black'
                                    : 'bg-slate-900 dark:bg-[#2C2C2C] hover:bg-slate-800 dark:hover:bg-[#383838] text-white'
                                }`}
                              >
                                انتخاب و ادامه
                              </button>
                              {canTrial && (
                                <button
                                  type="button"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    setSelectedPlanId(plan.id);
                                    setIsTrialCheckout(true);
                                    setStep('checkout');
                                  }}
                                  className="w-full py-2 rounded-xl text-xs font-bold text-[#1DB954] bg-[#1DB954]/10 hover:bg-[#1DB954]/20 transition-colors flex items-center justify-center gap-1.5 cursor-pointer"
                                >
                                  <Clock className="w-3.5 h-3.5" />
                                  <span>شروع {toPersianDigits(plan.trial_days || 14)} روز آزمایشی رایگان</span>
                                </button>
                              )}
                            </>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          )}

          {step === 'checkout' && selectedPlan && (
            <form onSubmit={handleSubmitCheckout} className="grid grid-cols-1 lg:grid-cols-12 gap-6">
              {/* Left Form Fields */}
              <div className="lg:col-span-7 space-y-5">
                <button
                  type="button"
                  onClick={() => {
                    setIsTrialCheckout(false);
                    setStep('plan');
                  }}
                  className="inline-flex items-center gap-1.5 text-xs font-bold text-slate-500 dark:text-[#A7A7A7] hover:text-[#1DB954] cursor-pointer"
                >
                  <ArrowRight className="w-4 h-4" />
                  <span>بازگشت به انتخاب پلن</span>
                </button>

                {mode === 'new_tenant' ? (
                  <>
                    <div className="p-4 rounded-2xl bg-slate-50 dark:bg-[#141414] border border-slate-200 dark:border-[#2A2A2A] space-y-4">
                      <h3 className="text-sm font-extrabold text-slate-900 dark:text-white flex items-center gap-2">
                        <Building2 className="w-4 h-4 text-[#1DB954]" />
                        <span>مشخصات سازمان جدید</span>
                      </h3>

                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                        <div>
                          <label className="block text-xs font-bold text-slate-600 dark:text-[#B3B3B3] mb-1.5">
                            نام سازمان / شرکت *
                          </label>
                          <input
                            type="text"
                            required
                            value={companyName}
                            onChange={(e) => setCompanyName(e.target.value)}
                            placeholder="مثلاً: شرکت بازرگانی سپهر"
                            className="w-full px-3.5 py-2.5 rounded-xl text-sm bg-white dark:bg-[#1E1E1E] border border-slate-300 dark:border-[#333] text-slate-900 dark:text-white focus:outline-none focus:border-[#1DB954]"
                          />
                        </div>

                        <div>
                          <label className="block text-xs font-bold text-slate-600 dark:text-[#B3B3B3] mb-1.5">
                            شناسه انگلیسی یکتا (Slug) *
                          </label>
                          <input
                            type="text"
                            required
                            dir="ltr"
                            value={slug}
                            onChange={(e) =>
                              setSlug(e.target.value.toLowerCase().replace(/[^a-z0-9-]/g, ''))
                            }
                            placeholder="sepehr-co"
                            className="w-full px-3.5 py-2.5 rounded-xl text-sm bg-white dark:bg-[#1E1E1E] border border-slate-300 dark:border-[#333] text-slate-900 dark:text-white focus:outline-none focus:border-[#1DB954]"
                          />
                          {slug.trim() && (
                            <div className="mt-1 text-[11px] flex items-center gap-1">
                              {slugStatus.checking ? (
                                <span className="text-slate-400">در حال بررسی...</span>
                              ) : slugStatus.available === true ? (
                                <span className="text-[#1DB954]">{slugStatus.message}</span>
                              ) : slugStatus.available === false ? (
                                <span className="text-rose-500">{slugStatus.message}</span>
                              ) : null}
                            </div>
                          )}
                        </div>
                      </div>

                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                        <div>
                          <label className="block text-xs font-bold text-slate-600 dark:text-[#B3B3B3] mb-1.5">
                            تلفن سازمان (اختیاری)
                          </label>
                          <input
                            type="text"
                            dir="ltr"
                            value={companyPhone}
                            onChange={(e) => setCompanyPhone(e.target.value)}
                            placeholder="021-88000000"
                            className="w-full px-3.5 py-2.5 rounded-xl text-sm bg-white dark:bg-[#1E1E1E] border border-slate-300 dark:border-[#333] text-slate-900 dark:text-white focus:outline-none focus:border-[#1DB954]"
                          />
                        </div>
                        <div>
                          <label className="block text-xs font-bold text-slate-600 dark:text-[#B3B3B3] mb-1.5">
                            آدرس (اختیاری)
                          </label>
                          <input
                            type="text"
                            value={companyAddress}
                            onChange={(e) => setCompanyAddress(e.target.value)}
                            placeholder="تهران، ..."
                            className="w-full px-3.5 py-2.5 rounded-xl text-sm bg-white dark:bg-[#1E1E1E] border border-slate-300 dark:border-[#333] text-slate-900 dark:text-white focus:outline-none focus:border-[#1DB954]"
                          />
                        </div>
                      </div>
                    </div>

                    <div className="p-4 rounded-2xl bg-slate-50 dark:bg-[#141414] border border-slate-200 dark:border-[#2A2A2A] space-y-4">
                      <h3 className="text-sm font-extrabold text-slate-900 dark:text-white flex items-center gap-2">
                        <User className="w-4 h-4 text-[#1DB954]" />
                        <span>مشخصات مدیر و مالک سازمان</span>
                      </h3>

                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                        <div>
                          <label className="block text-xs font-bold text-slate-600 dark:text-[#B3B3B3] mb-1.5">
                            نام و نام خانوادگی *
                          </label>
                          <input
                            type="text"
                            required
                            value={buyerName}
                            onChange={(e) => setBuyerName(e.target.value)}
                            placeholder="علی رضایی"
                            className="w-full px-3.5 py-2.5 rounded-xl text-sm bg-white dark:bg-[#1E1E1E] border border-slate-300 dark:border-[#333] text-slate-900 dark:text-white focus:outline-none focus:border-[#1DB954]"
                          />
                        </div>
                        <div>
                          <label className="block text-xs font-bold text-slate-600 dark:text-[#B3B3B3] mb-1.5">
                            شماره موبایل *
                          </label>
                          <div className="relative">
                            <Phone className="w-4 h-4 text-slate-400 absolute right-3 top-3" />
                            <input
                              type="tel"
                              required
                              dir="ltr"
                              value={buyerPhone}
                              onChange={(e) => setBuyerPhone(e.target.value)}
                              placeholder="09120000000"
                              className="w-full pr-9 pl-3.5 py-2.5 rounded-xl text-sm bg-white dark:bg-[#1E1E1E] border border-slate-300 dark:border-[#333] text-slate-900 dark:text-white focus:outline-none focus:border-[#1DB954]"
                            />
                          </div>
                        </div>
                      </div>

                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                        <div>
                          <label className="block text-xs font-bold text-slate-600 dark:text-[#B3B3B3] mb-1.5">
                            ایمیل (نام کاربری ورود) *
                          </label>
                          <div className="relative">
                            <Mail className="w-4 h-4 text-slate-400 absolute right-3 top-3" />
                            <input
                              type="email"
                              required
                              dir="ltr"
                              disabled={Boolean(currentUser?.email)}
                              value={buyerEmail}
                              onChange={(e) => setBuyerEmail(e.target.value)}
                              placeholder="admin@company.ir"
                              className="w-full pr-9 pl-3.5 py-2.5 rounded-xl text-sm bg-white dark:bg-[#1E1E1E] border border-slate-300 dark:border-[#333] text-slate-900 dark:text-white disabled:opacity-60 focus:outline-none focus:border-[#1DB954]"
                            />
                          </div>
                        </div>

                        {!currentUser && (
                          <div>
                            <label className="block text-xs font-bold text-slate-600 dark:text-[#B3B3B3] mb-1.5">
                              کلمه عبور ورود به پنل *
                            </label>
                            <div className="relative">
                              <Lock className="w-4 h-4 text-slate-400 absolute right-3 top-3" />
                              <input
                                type="password"
                                required
                                minLength={6}
                                dir="ltr"
                                value={buyerPassword}
                                onChange={(e) => setBuyerPassword(e.target.value)}
                                placeholder="حداقل ۶ کاراکتر"
                                className="w-full pr-9 pl-3.5 py-2.5 rounded-xl text-sm bg-white dark:bg-[#1E1E1E] border border-slate-300 dark:border-[#333] text-slate-900 dark:text-white focus:outline-none focus:border-[#1DB954]"
                              />
                            </div>
                          </div>
                        )}
                      </div>
                    </div>
                  </>
                ) : (
                  <div className="p-4 rounded-2xl bg-slate-50 dark:bg-[#141414] border border-slate-200 dark:border-[#2A2A2A] space-y-3">
                    <h3 className="text-sm font-extrabold text-slate-900 dark:text-white flex items-center gap-2">
                      <Building2 className="w-4 h-4 text-[#1DB954]" />
                      <span>سازمان هدف جهت {mode === 'upgrade' ? 'ارتقای پلن' : 'تمدید اشتراک'}</span>
                    </h3>
                    <div className="flex items-center justify-between text-sm py-2 px-3 rounded-xl bg-white dark:bg-[#1F1F1F] border border-slate-200 dark:border-[#2E2E2E]">
                      <span className="font-bold text-slate-900 dark:text-white">
                        {targetTenant?.name || 'سازمان فعال شما'}
                      </span>
                      {targetTenant?.slug && (
                        <span className="text-xs text-slate-500 font-mono" dir="ltr">
                          {targetTenant.slug}
                        </span>
                      )}
                    </div>
                    <p className="text-xs text-slate-500 dark:text-[#A7A7A7] leading-relaxed">
                      بلافاصله پس از تایید پرداخت توسط درگاه زرین‌پال، اعتبار اشتراک و سقف مجاز پرسنل و مشتریان سازمان شما به صورت خودکار بروزرسانی خواهد شد.
                    </p>
                  </div>
                )}
              </div>

              {/* Right Order Summary */}
              <div className="lg:col-span-5">
                <div className="p-5 rounded-2xl bg-slate-50 dark:bg-[#141414] border border-slate-200 dark:border-[#2A2A2A] space-y-4 sticky top-0">
                  <h3 className="text-sm font-extrabold text-slate-900 dark:text-white flex items-center gap-2">
                    <CreditCard className="w-4 h-4 text-[#1DB954]" />
                    <span>خلاصه سفارش و پرداخت</span>
                  </h3>

                  <div className="space-y-2.5 text-sm pb-3 border-b border-slate-200 dark:border-[#2A2A2A]">
                    <div className="flex items-center justify-between">
                      <span className="text-slate-500 dark:text-[#A7A7A7]">پلن انتخابی:</span>
                      <span className="font-bold text-slate-900 dark:text-white">{selectedPlan.name}</span>
                    </div>
                    <div className="flex items-center justify-between">
                      <span className="text-slate-500 dark:text-[#A7A7A7]">دوره اشتراک:</span>
                      <span className="font-bold text-slate-900 dark:text-white">
                        {checkoutCycle === 'trial'
                          ? `${toPersianDigits(selectedPlan.trial_days || 14)} روز آزمایشی رایگان`
                          : CYCLE_LABELS[checkoutCycle].title}
                      </span>
                    </div>
                    <div className="flex items-center justify-between">
                      <span className="text-slate-500 dark:text-[#A7A7A7]">حق اشتراک دوره:</span>
                      <span className="font-bold text-slate-900 dark:text-white">
                        {subscriptionPrice === 0 ? 'رایگان' : formatToman(subscriptionPrice)}
                      </span>
                    </div>
                    {setupFeeInfo.rawSetupFee > 0 && (
                      <div className="space-y-1">
                        <div className="flex items-center justify-between">
                          <span className="text-slate-500 dark:text-[#A7A7A7] flex items-center gap-1">
                            <Wrench className="w-3.5 h-3.5 text-[#1DB954]" />
                            <span>هزینه راه‌اندازی (یک‌باره):</span>
                          </span>
                          {setupFeeInfo.alreadyPaid ? (
                            <span className="text-xs font-bold text-[#1DB954]">قبلاً تسویه شده (۰ تومان)</span>
                          ) : setupFeeInfo.waivedOnTrial ? (
                            <span className="text-xs font-bold text-sky-500">معاف در دوره آزمایشی</span>
                          ) : setupFeeInfo.waivedOnYearly ? (
                            <span className="flex items-center gap-1.5 text-xs">
                              <span className="line-through text-slate-400">
                                {formatToman(setupFeeInfo.rawSetupFee)}
                              </span>
                              <span className="font-extrabold text-[#1DB954]">رایگان (سالانه)</span>
                            </span>
                          ) : (
                            <span className="font-bold text-slate-900 dark:text-white">
                              {formatToman(setupFeeInfo.amount)}
                            </span>
                          )}
                        </div>
                        {selectedPlan.setup_fee_description && setupFeeInfo.amount > 0 && (
                          <div className="text-[11px] text-slate-500 dark:text-[#8E8E8E] pr-4 leading-relaxed">
                            {selectedPlan.setup_fee_description}
                          </div>
                        )}
                      </div>
                    )}
                    {setupFeeInfo.amount > 0 && subscriptionPrice > 0 && (
                      <div className="flex items-center justify-between pt-1.5 border-t border-dashed border-slate-200 dark:border-[#2C2C2C] text-xs">
                        <span className="text-slate-500 dark:text-[#A7A7A7]">جمع پیش از تخفیف:</span>
                        <span className="font-bold text-slate-700 dark:text-[#D1D1D1]">
                          {formatToman(basePrice)}
                        </span>
                      </div>
                    )}
                  </div>

                  {/* Discount Code */}
                  {basePrice > 0 && (
                    <div className="space-y-2">
                      <label className="block text-xs font-bold text-slate-600 dark:text-[#B3B3B3]">
                        کد تخفیف دارید؟
                      </label>
                      <div className="flex gap-2">
                        <div className="relative flex-1">
                          <Tag className="w-4 h-4 text-slate-400 absolute right-3 top-2.5" />
                          <input
                            type="text"
                            dir="ltr"
                            value={discountInput}
                            onChange={(e) => setDiscountInput(e.target.value.toUpperCase())}
                            placeholder="OFF20"
                            className="w-full pr-9 pl-3 py-2 rounded-xl text-xs font-mono bg-white dark:bg-[#1E1E1E] border border-slate-300 dark:border-[#333] text-slate-900 dark:text-white focus:outline-none focus:border-[#1DB954]"
                          />
                        </div>
                        <button
                          type="button"
                          disabled={checkingDiscount || !discountInput.trim()}
                          onClick={handleApplyDiscount}
                          className="px-3.5 py-2 rounded-xl text-xs font-bold bg-slate-800 dark:bg-[#2C2C2C] text-white hover:bg-slate-700 disabled:opacity-50"
                        >
                          {checkingDiscount ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : 'اعمال'}
                        </button>
                      </div>
                      {discountError && <p className="text-xs text-rose-500">{discountError}</p>}
                      {appliedDiscount && (
                        <div className="flex items-center justify-between text-xs text-[#1DB954] bg-[#1DB954]/10 px-3 py-1.5 rounded-lg">
                          <span>
                            تخفیف ({appliedDiscount.code}
                            {appliedDiscount.appliesTo === 'subscription_only'
                              ? ' — فقط اشتراک'
                              : appliedDiscount.appliesTo === 'setup_fee_only'
                              ? ' — فقط راه‌اندازی'
                              : ''}
                            ):
                          </span>
                          <span className="font-bold">-{formatToman(appliedDiscount.discountAmount)}</span>
                        </div>
                      )}
                    </div>
                  )}

                  {/* Total */}
                  <div className="pt-3 border-t border-slate-200 dark:border-[#2A2A2A] flex items-center justify-between">
                    <span className="text-sm font-bold text-slate-700 dark:text-[#D1D1D1]">
                      مبلغ قابل پرداخت:
                    </span>
                    <span className="text-xl font-black text-[#1DB954]">
                      {finalPrice === 0 ? 'رایگان' : formatToman(finalPrice)}
                    </span>
                  </div>

                  <button
                    type="submit"
                    disabled={submitting}
                    className="w-full py-3.5 rounded-xl bg-[#1DB954] hover:bg-[#1ed760] text-black font-extrabold text-sm shadow-lg shadow-[#1DB954]/20 transition-all flex items-center justify-center gap-2 disabled:opacity-60"
                  >
                    {submitting ? (
                      <>
                        <Loader2 className="w-4 h-4 animate-spin" />
                        <span>در حال اتصال به درگاه زرین‌پال...</span>
                      </>
                    ) : finalPrice === 0 ? (
                      <>
                        <Sparkles className="w-4 h-4" />
                        <span>فعال‌سازی آنی رایگان</span>
                      </>
                    ) : (
                      <>
                        <ShieldCheck className="w-4 h-4" />
                        <span>پرداخت آنلاین از طریق زرین‌پال</span>
                      </>
                    )}
                  </button>

                  <p className="text-[11px] text-center text-slate-500 dark:text-[#8E8E8E]">
                    پس از تکمیل پرداخت، به صورت خودکار به پنل سازمان خود بازمی‌گردید.
                  </p>
                </div>
              </div>
            </form>
          )}

          {step === 'redirect' && (
            <div className="py-10 text-center max-w-md mx-auto space-y-4">
              <div className="w-16 h-16 rounded-2xl bg-[#1DB954]/15 text-[#1DB954] mx-auto flex items-center justify-center">
                <Loader2 className="w-8 h-8 animate-spin" />
              </div>
              <h3 className="text-lg font-extrabold text-slate-900 dark:text-white">
                در حال انتقال به درگاه پرداخت زرین‌پال...
              </h3>
              <p className="text-sm text-slate-500 dark:text-[#A7A7A7]">
                شماره سفارش شما:{' '}
                <span className="font-mono font-bold text-slate-800 dark:text-white" dir="ltr">
                  {createdOrderCode}
                </span>
              </p>
              {paymentRedirectUrl && (
                <a
                  href={paymentRedirectUrl}
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-2 px-5 py-3 rounded-xl bg-[#1DB954] hover:bg-[#1ed760] text-black font-extrabold text-sm transition-colors"
                >
                  <ExternalLink className="w-4 h-4" />
                  <span>ورود مستقیم به صفحه پرداخت زرین‌پال</span>
                </a>
              )}
            </div>
          )}
    </>
  );

  if (variant === 'page') {
    return (
      <div className="h-full w-full overflow-y-auto bg-slate-50 dark:bg-[#121212] text-slate-900 dark:text-white relative">
        {/* Ambient background accents */}
        <div className="pointer-events-none fixed inset-0 overflow-hidden">
          <div className="absolute -top-24 left-1/2 -translate-x-1/2 w-[540px] h-[360px] bg-[#1DB954]/10 rounded-full blur-3xl" />
          <div className="absolute bottom-0 right-0 w-72 h-72 bg-emerald-500/5 rounded-full blur-3xl" />
        </div>

        {/* Top Page Navigation Bar */}
        <header className="sticky top-0 z-30 border-b border-slate-200/80 dark:border-[#242424] bg-white/85 dark:bg-[#121212]/85 backdrop-blur-md pt-[var(--safe-area-top)]">
          <div className="max-w-6xl mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-3">
            <div className="flex items-center gap-3 min-w-0">
              <BrandLogo size="sm" />
              <div className="min-w-0">
                <div className="flex items-center gap-1.5">
                  <span className="font-extrabold text-sm sm:text-base text-slate-900 dark:text-white tracking-tight">
                    AlphaDesk
                  </span>
                  <span className="text-emerald-700 bg-emerald-100 dark:text-[#1DB954] dark:bg-[#1DB954]/15 text-[10px] font-mono font-bold px-1.5 py-0.5 rounded">
                    CRM
                  </span>
                </div>
                <p className="text-[11px] text-slate-500 dark:text-[#A7A7A7] truncate">
                  تعرفه‌ها و خرید اشتراک سامانه آلفادسک
                </p>
              </div>
            </div>

            <div className="flex items-center gap-2 shrink-0">
              {onOpenConsultation && (
                <a
                  href="/consultation"
                  onClick={(e) => {
                    if (!e.metaKey && !e.ctrlKey && !e.shiftKey && !e.altKey) {
                      e.preventDefault();
                      onOpenConsultation();
                    }
                  }}
                  className="inline-flex items-center gap-1.5 h-9 px-3 rounded-xl bg-emerald-50 hover:bg-emerald-100 dark:bg-[#1DB954]/10 dark:hover:bg-[#1DB954]/20 border border-emerald-200 dark:border-[#1DB954]/30 text-xs font-bold text-emerald-700 dark:text-[#1DB954] transition-colors cursor-pointer"
                >
                  <PhoneCall className="w-3.5 h-3.5" />
                  <span className="hidden sm:inline">درخواست مشاوره خرید</span>
                  <span className="sm:hidden">مشاوره</span>
                </a>
              )}
              <ThemeToggle />
              <button
                type="button"
                onClick={onClose}
                className="inline-flex items-center gap-1.5 h-9 px-3.5 rounded-xl bg-slate-100 hover:bg-slate-200 dark:bg-[#1E1E1E] dark:hover:bg-[#2A2A2A] border border-slate-200 dark:border-[#303030] text-xs font-bold text-slate-800 dark:text-white transition-colors cursor-pointer"
              >
                {currentUser ? (
                  <>
                    <LayoutDashboard className="w-3.5 h-3.5 text-[#1DB954]" />
                    <span>بازگشت به پنل</span>
                  </>
                ) : (
                  <>
                    <LogIn className="w-3.5 h-3.5 text-[#1DB954]" />
                    <span>ورود به حساب کاربری</span>
                  </>
                )}
              </button>
            </div>
          </div>
        </header>

        {/* Main Content */}
        <main className="relative z-10 max-w-6xl mx-auto px-4 sm:px-6 py-8 sm:py-12 pb-[calc(var(--safe-area-bottom)+2.5rem)]">
          <div className="text-center max-w-2xl mx-auto mb-8 space-y-2.5">
            <h1 className="text-2xl sm:text-3xl font-black text-slate-900 dark:text-white tracking-tight">
              {modalTitle}
            </h1>
            <p className="text-xs sm:text-sm text-slate-500 dark:text-[#A7A7A7] leading-relaxed">
              پلن متناسب با تیم فروش خود را انتخاب کنید؛ بلافاصله پس از ثبت‌نام یا پرداخت امن از طریق زرین‌پال، پنل اختصاصی سازمان شما فعال می‌شود.
            </p>
          </div>

          <div className="rounded-2xl bg-white dark:bg-[#181818] border border-slate-200 dark:border-[#2A2A2A] shadow-xl shadow-slate-900/5 dark:shadow-black/30 p-5 sm:p-8">
            {bodyContent}
          </div>
        </main>
      </div>
    );
  }

  return (
    <div className="fixed inset-0 z-[100] flex items-center justify-center bg-black/75 backdrop-blur-sm p-3 sm:p-5 overflow-y-auto">
      <div className="w-full max-w-5xl rounded-2xl bg-white dark:bg-[#181818] border border-slate-200 dark:border-[#2A2A2A] shadow-2xl overflow-hidden my-auto max-h-[92vh] flex flex-col">
        {/* Header */}
        <div className="flex items-center justify-between px-6 py-4 border-b border-slate-200 dark:border-[#282828] bg-slate-50/70 dark:bg-[#141414]">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-[#1DB954]/15 border border-[#1DB954]/30 flex items-center justify-center text-[#1DB954]">
              <Sparkles className="w-5 h-5" />
            </div>
            <div>
              <h2 className="text-base sm:text-lg font-extrabold text-slate-900 dark:text-white">
                {modalTitle}
              </h2>
              <p className="text-xs text-slate-500 dark:text-[#A7A7A7]">
                پرداخت امن آنلاین با درگاه زرین‌پال و فعال‌سازی آنی پنل اختصاصی سازمان
              </p>
            </div>
          </div>
          <button
            onClick={onClose}
            className="p-2 rounded-xl text-slate-400 hover:text-slate-700 dark:hover:text-white hover:bg-slate-200/60 dark:hover:bg-[#282828] transition-colors cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Body */}
        <div className="p-5 sm:p-6 overflow-y-auto flex-1">
          {bodyContent}
        </div>
      </div>
    </div>
  );
};

// ============================================================
// Payment Result Callback Receipt Modal
// ============================================================

interface PaymentResultModalProps {
  orderCode: string | null;
  statusHint?: string | null;
  onClose: () => void;
}

export const PaymentResultModal: React.FC<PaymentResultModalProps> = ({
  orderCode,
  statusHint,
  onClose,
}) => {
  const [loading, setLoading] = useState(false);
  const [receipt, setReceipt] = useState<BillingOrderStatusResponse | null>(null);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!orderCode) return;
    setLoading(true);
    setError('');
    fetchBillingOrderStatus(orderCode)
      .then((data) => setReceipt(data))
      .catch((e) => setError(e?.message || 'خطا در دریافت رسید سفارش'))
      .finally(() => setLoading(false));
  }, [orderCode]);

  if (!orderCode && !statusHint) return null;

  const isSuccess =
    receipt?.status === 'paid' && receipt?.provisioning_status === 'completed'
      ? true
      : statusHint === 'success' && !error;
  const isProvisionPending =
    (receipt?.status === 'paid' && receipt?.provisioning_status !== 'completed') ||
    statusHint === 'provision_pending';
  const isCancelled = receipt?.status === 'cancelled' || statusHint === 'cancelled';

  return (
    <div className="fixed inset-0 z-[110] flex items-center justify-center bg-black/75 backdrop-blur-sm p-4">
      <div className="w-full max-w-md rounded-2xl bg-white dark:bg-[#181818] border border-slate-200 dark:border-[#2C2C2C] shadow-2xl p-6 space-y-5 text-center">
        {loading ? (
          <div className="py-8 flex flex-col items-center gap-3 text-slate-500">
            <Loader2 className="w-8 h-8 animate-spin text-[#1DB954]" />
            <span className="text-sm">در حال استعلام وضعیت پرداخت...</span>
          </div>
        ) : (
          <>
            <div
              className={`w-16 h-16 rounded-2xl mx-auto flex items-center justify-center ${
                isSuccess
                  ? 'bg-[#1DB954]/15 text-[#1DB954]'
                  : isProvisionPending
                  ? 'bg-amber-500/15 text-amber-500'
                  : 'bg-rose-500/15 text-rose-500'
              }`}
            >
              {isSuccess ? (
                <CheckCircle2 className="w-9 h-9" />
              ) : (
                <AlertCircle className="w-9 h-9" />
              )}
            </div>

            <div>
              <h3 className="text-lg font-extrabold text-slate-900 dark:text-white">
                {isSuccess
                  ? 'پرداخت و فعال‌سازی با موفقیت انجام شد!'
                  : isProvisionPending
                  ? 'پرداخت تایید شد — در انتظار تکمیل راه‌اندازی'
                  : isCancelled
                  ? 'پرداخت توسط کاربر لغو شد'
                  : 'پرداخت ناموفق بود'}
              </h3>
              <p className="text-xs text-slate-500 dark:text-[#A7A7A7] mt-1.5 leading-relaxed">
                {isSuccess
                  ? receipt?.transaction_type === 'new_tenant'
                    ? 'سازمان جدید شما با موفقیت ساخته و فعال شد. اکنون می‌توانید با ایمیل و رمز عبوری که ثبت کردید وارد پنل شوید.'
                    : 'اشتراک سازمان شما با موفقیت تمدید و فعال‌سازی شد.'
                  : isProvisionPending
                  ? 'مبلغ با موفقیت در زرین‌پال تایید شده است. لطفاً کد پیگیری زیر را نگه دارید تا پشتیبانی فعال‌سازی را تکمیل کند.'
                  : error || 'در صورتی که مبلغی از حساب شما کسر شده باشد، حداکثر ظرف ۷۲ ساعت توسط بانک عودت داده می‌شود.'}
              </p>
            </div>

            {receipt && (
              <div className="rounded-xl bg-slate-50 dark:bg-[#121212] border border-slate-200 dark:border-[#2A2A2A] p-4 text-xs space-y-2 text-right">
                <div className="flex justify-between">
                  <span className="text-slate-500 dark:text-[#A7A7A7]">کد سفارش:</span>
                  <span className="font-mono font-bold text-slate-900 dark:text-white" dir="ltr">
                    {receipt.order_code}
                  </span>
                </div>
                {receipt.ref_id && (
                  <div className="flex justify-between">
                    <span className="text-slate-500 dark:text-[#A7A7A7]">کد رهگیری زرین‌پال:</span>
                    <span className="font-mono font-bold text-[#1DB954]" dir="ltr">
                      {receipt.ref_id}
                    </span>
                  </div>
                )}
                {receipt.tenant_name && (
                  <div className="flex justify-between">
                    <span className="text-slate-500 dark:text-[#A7A7A7]">نام سازمان:</span>
                    <span className="font-bold text-slate-900 dark:text-white">
                      {receipt.tenant_name}
                    </span>
                  </div>
                )}
                {receipt.plan_name && (
                  <div className="flex justify-between">
                    <span className="text-slate-500 dark:text-[#A7A7A7]">پلن:</span>
                    <span className="font-bold text-slate-900 dark:text-white">
                      {receipt.plan_name}
                    </span>
                  </div>
                )}
                {Number(receipt.setup_fee_amount || 0) > 0 && (
                  <>
                    <div className="flex justify-between">
                      <span className="text-slate-500 dark:text-[#A7A7A7]">حق اشتراک:</span>
                      <span className="font-bold text-slate-900 dark:text-white">
                        {formatToman(Number(receipt.subscription_amount || 0))}
                      </span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-slate-500 dark:text-[#A7A7A7]">هزینه راه‌اندازی:</span>
                      <span className="font-bold text-slate-900 dark:text-white">
                        {formatToman(Number(receipt.setup_fee_amount || 0))}
                      </span>
                    </div>
                  </>
                )}
                <div className="flex justify-between">
                  <span className="text-slate-500 dark:text-[#A7A7A7]">مبلغ پرداختی:</span>
                  <span className="font-bold text-slate-900 dark:text-white">
                    {receipt.final_amount === 0 ? 'رایگان' : formatToman(receipt.final_amount)}
                  </span>
                </div>
                {receipt.expires_at && (
                  <div className="flex justify-between">
                    <span className="text-slate-500 dark:text-[#A7A7A7]">اعتبار اشتراک تا:</span>
                    <span className="font-bold text-slate-900 dark:text-white">
                      {formatPersianDate(receipt.expires_at)}
                    </span>
                  </div>
                )}
              </div>
            )}

            <button
              onClick={onClose}
              className="w-full py-3 rounded-xl bg-[#1DB954] hover:bg-[#1ed760] text-black font-extrabold text-sm transition-colors"
            >
              ادامه و ورود به سامانه
            </button>
          </>
        )}
      </div>
    </div>
  );
};
