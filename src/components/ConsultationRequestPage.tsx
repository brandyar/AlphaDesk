import React, { useState } from 'react';
import {
  PhoneCall,
  CheckCircle2,
  AlertCircle,
  Loader2,
  ArrowRight,
  Building2,
  User,
  Phone,
  Briefcase,
  MessageSquare,
  Clock,
  CreditCard,
  ShieldCheck,
} from 'lucide-react';
import { submitConsultationRequest } from '../api';
import { BrandLogo } from './BrandLogo';
import { toPersianDigits } from '../utils';

interface ConsultationRequestPageProps {
  onBackToApp: () => void;
  onOpenPricing: () => void;
  isLoggedIn?: boolean;
  initialPlanHint?: string;
}

const TEAM_SIZE_OPTIONS = [
  { value: '1-5', label: '۱ تا ۵ نفر' },
  { value: '6-15', label: '۶ تا ۱۵ نفر' },
  { value: '16-50', label: '۱۶ تا ۵۰ نفر' },
  { value: '50+', label: 'بیش از ۵۰ نفر' },
];

const TOPIC_OPTIONS = [
  'انتخاب پلن مناسب و برآورد هزینه',
  'پلن سازمانی و امکانات اختصاصی',
  'دموی آنلاین و معرفی قابلیت‌ها',
  'مهاجرت داده‌ها از سیستم قبلی',
];

const CONTACT_TIME_OPTIONS = [
  'صبح (۹ الی ۱۳)',
  'بعدازظهر (۱۳ الی ۱۷)',
  'عصر (۱۷ الی ۲۰)',
  'هر زمان مناسب باشد',
];

export const ConsultationRequestPage: React.FC<ConsultationRequestPageProps> = ({
  onBackToApp,
  onOpenPricing,
  isLoggedIn = false,
  initialPlanHint = '',
}) => {
  const [fullName, setFullName] = useState('');
  const [phone, setPhone] = useState('');
  const [companyName, setCompanyName] = useState('');
  const [businessType, setBusinessType] = useState('');
  const [teamSize, setTeamSize] = useState('6-15');
  const [preferredPlan, setPreferredPlan] = useState(
    initialPlanHint || TOPIC_OPTIONS[0]
  );
  const [preferredContactTime, setPreferredContactTime] = useState(CONTACT_TIME_OPTIONS[0]);
  const [message, setMessage] = useState('');
  const [websiteHp, setWebsiteHp] = useState('');

  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [submittedReceipt, setSubmittedReceipt] = useState<{
    trackingCode: string;
    fullName: string;
    phone: string;
    companyName: string;
  } | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    const cleanName = fullName.trim();
    const cleanPhone = phone.trim();
    if (cleanName.length < 2) {
      setError('لطفاً نام و نام خانوادگی خود را وارد کنید.');
      return;
    }
    if (cleanPhone.replace(/[^\d۰-۹]/g, '').length < 8) {
      setError('لطفاً شماره موبایل یا تلفن ثابت معتبر وارد کنید.');
      return;
    }

    setSubmitting(true);
    try {
      const res = await submitConsultationRequest({
        full_name: cleanName,
        phone: cleanPhone,
        company_name: companyName.trim(),
        business_type: businessType.trim(),
        team_size: teamSize,
        preferred_plan: preferredPlan,
        preferred_contact_time: preferredContactTime,
        message: message.trim(),
        source: initialPlanHint ? 'pricing_page' : 'consultation_page',
        website_hp: websiteHp,
      });

      setSubmittedReceipt({
        trackingCode: res.tracking_code,
        fullName: cleanName,
        phone: cleanPhone,
        companyName: companyName.trim(),
      });
    } catch (err: any) {
      setError(err?.message || 'خطا در ثبت درخواست مشاوره. لطفاً دوباره تلاش کنید.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleReset = () => {
    setSubmittedReceipt(null);
    setFullName('');
    setPhone('');
    setCompanyName('');
    setBusinessType('');
    setMessage('');
    setError(null);
  };

  return (
    <div
      dir="rtl"
      className="h-full w-full overflow-y-auto bg-slate-50 dark:bg-[#121212] text-slate-900 dark:text-white"
    >
      <div className="min-h-full flex flex-col">
      {/* Clean 3-Zone Top Navigation Bar */}
      <header className="sticky top-0 z-30 bg-white/90 dark:bg-[#121212]/90 backdrop-blur-md border-b border-slate-200 dark:border-[#242424]">
        <div className="max-w-6xl mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-6">
          {/* Zone 1: Brand wordmark */}
          <a
            href="/"
            onClick={(e) => {
              if (!e.metaKey && !e.ctrlKey && !e.shiftKey && !e.altKey) {
                e.preventDefault();
                onBackToApp();
              }
            }}
            className="flex items-center gap-2.5 whitespace-nowrap shrink-0"
          >
            <BrandLogo size="sm" />
            <span className="font-extrabold text-base tracking-tight text-slate-900 dark:text-white">
              آلفادسک
            </span>
          </a>

          {/* Zone 2: Concise single-line navigation links */}
          <nav className="hidden sm:flex items-center gap-6 text-xs font-semibold text-slate-600 dark:text-[#A7A7A7]">
            <a
              href="/pricing"
              onClick={(e) => {
                if (!e.metaKey && !e.ctrlKey && !e.shiftKey && !e.altKey) {
                  e.preventDefault();
                  onOpenPricing();
                }
              }}
              className="hover:text-slate-900 dark:hover:text-white transition-colors whitespace-nowrap shrink-0"
            >
              تعرفه‌ها و پلن‌ها
            </a>
            <span className="text-emerald-700 dark:text-[#1DB954] font-bold whitespace-nowrap shrink-0">
              مشاوره خرید
            </span>
          </nav>

          {/* Zone 3: Single Primary Action */}
          <button
            type="button"
            onClick={onBackToApp}
            className="px-4 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 dark:bg-[#222] dark:hover:bg-[#2c2c2c] text-white text-xs font-bold flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <ArrowRight className="w-3.5 h-3.5" />
            <span>{isLoggedIn ? 'بازگشت به داشبورد' : 'ورود به سامانه'}</span>
          </button>
        </div>
      </header>

      {/* Main Split Content */}
      <main className="flex-1 max-w-6xl w-full mx-auto px-4 sm:px-6 py-10 sm:py-14">
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 lg:gap-12 items-start">
          {/* Right Column: Editorial Value Proposition & Consultation Agenda */}
          <div className="lg:col-span-5 space-y-8">
            <div className="space-y-4">
              <div className="text-xs font-semibold text-emerald-700 dark:text-[#1DB954]">
                مشاوره اختصاصی فروش سازمانی · بدون نیاز به ثبت‌نام
              </div>
              <h1
                className="text-3xl sm:text-4xl font-black text-slate-900 dark:text-white leading-tight"
                style={{ textWrap: 'balance' }}
              >
                درخواست مشاوره خرید و دمو اختصاصی آلفادسک
              </h1>
              <p className="text-sm sm:text-base text-slate-600 dark:text-[#A7A7A7] leading-relaxed">
                اطلاعات تماس و نیاز تیم فروش خود را ثبت کنید تا کارشناسان ما در زمان انتخابی شما تماس بگیرند، بهترین پلن را پیشنهاد دهند و مسیر استقرار یا انتقال داده‌های قبلی شما را مشخص کنند.
              </p>
            </div>

            <div className="border-t border-slate-200 dark:border-[#262626] pt-6 space-y-5">
              <h2 className="text-xs font-bold text-slate-500 dark:text-[#8E8E8E]">
                در جلسه مشاوره چه مواردی بررسی می‌شود؟
              </h2>

              <ol className="space-y-4 text-sm">
                <li className="flex items-start gap-3">
                  <span className="font-mono text-xs font-bold text-emerald-700 dark:text-[#1DB954] pt-0.5 tabular-nums">
                    ۰۱.
                  </span>
                  <div>
                    <div className="font-bold text-slate-900 dark:text-white">
                      انتخاب پلن دقیق متناسب با ابعاد تیم شما
                    </div>
                    <p className="text-xs text-slate-500 dark:text-[#A7A7A7] mt-1 leading-relaxed">
                      بررسی تعداد پرسنل، سقف پرونده مشتریان، ماژول حقوق و پورسانت و هزینه راه‌اندازی.
                    </p>
                  </div>
                </li>

                <li className="flex items-start gap-3">
                  <span className="font-mono text-xs font-bold text-emerald-700 dark:text-[#1DB954] pt-0.5 tabular-nums">
                    ۰۲.
                  </span>
                  <div>
                    <div className="font-bold text-slate-900 dark:text-white">
                      برنامه‌ریزی انتقال داده‌های قبلی (اکسل یا CRM قدیمی)
                    </div>
                    <p className="text-xs text-slate-500 dark:text-[#A7A7A7] mt-1 leading-relaxed">
                      بررسی فایل مشتریان، تاریخچه مذاکرات و گزارش عملکرد پرسنل جهت مهاجرت بدون خطا.
                    </p>
                  </div>
                </li>

                <li className="flex items-start gap-3">
                  <span className="font-mono text-xs font-bold text-emerald-700 dark:text-[#1DB954] pt-0.5 tabular-nums">
                    ۰۳.
                  </span>
                  <div>
                    <div className="font-bold text-slate-900 dark:text-white">
                      معرفی زنده سامانه و فعال‌سازی دوره آزمایشی
                    </div>
                    <p className="text-xs text-slate-500 dark:text-[#A7A7A7] mt-1 leading-relaxed">
                      نمایش گردش کار واقعی بازاریابان، داشبورد مدیر فروش، پیامک‌های خودکار و راه‌اندازی سریع سازمان.
                    </p>
                  </div>
                </li>
              </ol>
            </div>

            <div className="border-t border-slate-200 dark:border-[#262626] pt-6 flex flex-wrap items-center justify-between gap-3 text-xs text-slate-500 dark:text-[#A7A7A7]">
              <div className="flex items-center gap-2">
                <ShieldCheck className="w-4 h-4 text-emerald-600 dark:text-[#1DB954]" />
                <span>پاسخ‌گویی در کمتر از یک روز کاری</span>
              </div>
              <button
                type="button"
                onClick={onOpenPricing}
                className="inline-flex items-center gap-1.5 font-bold text-emerald-700 dark:text-[#1DB954] hover:underline cursor-pointer"
              >
                <CreditCard className="w-3.5 h-3.5" />
                <span>مشاهده مستقیم تعرفه‌ها</span>
              </button>
            </div>
          </div>

          {/* Left Column: Single-Elevation Consultation Form Card */}
          <div className="lg:col-span-7">
            <div className="bg-white dark:bg-[#181818] border border-slate-200 dark:border-[#282828] rounded-2xl p-6 sm:p-8">
              {submittedReceipt ? (
                <div className="py-6 text-center space-y-6">
                  <div className="w-14 h-14 mx-auto rounded-2xl bg-emerald-500/15 text-emerald-600 dark:text-[#1DB954] flex items-center justify-center">
                    <CheckCircle2 className="w-8 h-8" />
                  </div>

                  <div className="space-y-2">
                    <h2 className="text-xl font-black text-slate-900 dark:text-white">
                      درخواست مشاوره شما با موفقیت ثبت شد
                    </h2>
                    <p className="text-xs sm:text-sm text-slate-600 dark:text-[#A7A7A7] max-w-md mx-auto leading-relaxed">
                      سپاسگزاریم {submittedReceipt.fullName} عزیز. درخواست شما در کارتابل تیم فروش آلفادسک ثبت شد و در بازه زمانی انتخابی با شماره{' '}
                      <span className="font-mono font-bold text-slate-900 dark:text-white" dir="ltr">
                        {toPersianDigits(submittedReceipt.phone)}
                      </span>{' '}
                      تماس خواهیم گرفت.
                    </p>
                  </div>

                  <div className="max-w-sm mx-auto p-4 rounded-xl bg-slate-50 dark:bg-[#121212] border border-slate-200 dark:border-[#2a2a2a] flex items-center justify-between text-xs">
                    <span className="text-slate-500 dark:text-[#A7A7A7]">کد پیگیری درخواست:</span>
                    <span className="font-mono font-black text-sm text-emerald-700 dark:text-[#1DB954] tabular-nums" dir="ltr">
                      {submittedReceipt.trackingCode}
                    </span>
                  </div>

                  <div className="flex flex-wrap items-center justify-center gap-3 pt-2">
                    <button
                      type="button"
                      onClick={onOpenPricing}
                      className="px-5 py-2.5 rounded-xl bg-[#1DB954] hover:bg-[#1ed760] text-black font-extrabold text-xs transition-colors cursor-pointer"
                    >
                      مشاهده پلن‌ها و تعرفه‌ها
                    </button>
                    <button
                      type="button"
                      onClick={handleReset}
                      className="px-4 py-2.5 rounded-xl bg-slate-100 hover:bg-slate-200 dark:bg-[#242424] dark:hover:bg-[#303030] text-slate-700 dark:text-white font-bold text-xs transition-colors cursor-pointer"
                    >
                      ثبت درخواست جدید
                    </button>
                  </div>
                </div>
              ) : (
                <form onSubmit={handleSubmit} className="space-y-5" noValidate>
                  <div className="pb-4 border-b border-slate-200 dark:border-[#262626] flex items-center justify-between gap-3">
                    <div>
                      <h2 className="text-base font-extrabold text-slate-900 dark:text-white flex items-center gap-2">
                        <PhoneCall className="w-4 h-4 text-emerald-600 dark:text-[#1DB954]" />
                        <span>فرم درخواست مشاوره خرید</span>
                      </h2>
                      <p className="text-xs text-slate-500 dark:text-[#A7A7A7] mt-1">
                        فیلدهای ستاره‌دار جهت تماس کارشناس فروش الزامی هستند.
                      </p>
                    </div>
                  </div>

                  {error && (
                    <div className="p-3.5 rounded-xl bg-rose-50 dark:bg-rose-500/10 border border-rose-200 dark:border-rose-500/30 text-rose-700 dark:text-rose-300 text-xs font-semibold flex items-center gap-2">
                      <AlertCircle className="w-4 h-4 shrink-0" />
                      <span>{error}</span>
                    </div>
                  )}

                  {/* Honeypot field for spam bots */}
                  <input
                    type="text"
                    name="website_hp"
                    value={websiteHp}
                    onChange={(e) => setWebsiteHp(e.target.value)}
                    tabIndex={-1}
                    autoComplete="off"
                    aria-hidden="true"
                    className="sr-only"
                  />

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    <div>
                      <label className="block text-xs font-bold text-slate-700 dark:text-[#CFCFCF] mb-1.5">
                        نام و نام خانوادگی <span className="text-rose-500">*</span>
                      </label>
                      <div className="relative">
                        <input
                          type="text"
                          required
                          value={fullName}
                          onChange={(e) => setFullName(e.target.value)}
                          placeholder="مثلاً: محمد رضایی"
                          className="w-full h-11 pr-10 pl-3 rounded-xl bg-slate-50 dark:bg-[#121212] border border-slate-300 dark:border-[#2e2e2e] focus:border-emerald-600 dark:focus:border-[#1DB954] text-sm text-slate-900 dark:text-white placeholder:text-slate-400 dark:placeholder:text-[#666] focus:outline-none transition-colors"
                        />
                        <User className="w-4 h-4 text-slate-400 dark:text-[#777] absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                      </div>
                    </div>

                    <div>
                      <label className="block text-xs font-bold text-slate-700 dark:text-[#CFCFCF] mb-1.5">
                        شماره موبایل یا تلفن تماس <span className="text-rose-500">*</span>
                      </label>
                      <div className="relative">
                        <input
                          type="tel"
                          required
                          dir="ltr"
                          value={phone}
                          onChange={(e) => setPhone(e.target.value)}
                          placeholder="09123456789"
                          className="w-full h-11 pr-10 pl-3 rounded-xl bg-slate-50 dark:bg-[#121212] border border-slate-300 dark:border-[#2e2e2e] focus:border-emerald-600 dark:focus:border-[#1DB954] text-sm font-mono text-left text-slate-900 dark:text-white placeholder:text-slate-400 dark:placeholder:text-[#666] focus:outline-none transition-colors"
                        />
                        <Phone className="w-4 h-4 text-slate-400 dark:text-[#777] absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                      </div>
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    <div>
                      <label className="block text-xs font-bold text-slate-700 dark:text-[#CFCFCF] mb-1.5">
                        نام شرکت / مجموعه
                      </label>
                      <div className="relative">
                        <input
                          type="text"
                          value={companyName}
                          onChange={(e) => setCompanyName(e.target.value)}
                          placeholder="مثلاً: گروه تجاری پارس"
                          className="w-full h-11 pr-10 pl-3 rounded-xl bg-slate-50 dark:bg-[#121212] border border-slate-300 dark:border-[#2e2e2e] focus:border-emerald-600 dark:focus:border-[#1DB954] text-sm text-slate-900 dark:text-white placeholder:text-slate-400 dark:placeholder:text-[#666] focus:outline-none transition-colors"
                        />
                        <Building2 className="w-4 h-4 text-slate-400 dark:text-[#777] absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                      </div>
                    </div>

                    <div>
                      <label className="block text-xs font-bold text-slate-700 dark:text-[#CFCFCF] mb-1.5">
                        حوزه فعالیت / صنف
                      </label>
                      <div className="relative">
                        <input
                          type="text"
                          value={businessType}
                          onChange={(e) => setBusinessType(e.target.value)}
                          placeholder="مثلاً: فروش تجهیزات، خدمات، بازرگانی..."
                          className="w-full h-11 pr-10 pl-3 rounded-xl bg-slate-50 dark:bg-[#121212] border border-slate-300 dark:border-[#2e2e2e] focus:border-emerald-600 dark:focus:border-[#1DB954] text-sm text-slate-900 dark:text-white placeholder:text-slate-400 dark:placeholder:text-[#666] focus:outline-none transition-colors"
                        />
                        <Briefcase className="w-4 h-4 text-slate-400 dark:text-[#777] absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                      </div>
                    </div>
                  </div>

                  {/* Team Size Segmented Selector */}
                  <div>
                    <label className="block text-xs font-bold text-slate-700 dark:text-[#CFCFCF] mb-2">
                      تعداد تقریبی اعضای تیم فروش / پرسنل
                    </label>
                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                      {TEAM_SIZE_OPTIONS.map((opt) => {
                        const active = teamSize === opt.value;
                        return (
                          <button
                            key={opt.value}
                            type="button"
                            onClick={() => setTeamSize(opt.value)}
                            className={`h-10 px-3 rounded-xl text-xs font-bold border transition-colors cursor-pointer whitespace-nowrap ${
                              active
                                ? 'bg-emerald-50 dark:bg-[#1DB954]/15 border-emerald-600 dark:border-[#1DB954] text-emerald-800 dark:text-[#1DB954]'
                                : 'bg-slate-50 dark:bg-[#121212] border-slate-200 dark:border-[#2e2e2e] text-slate-600 dark:text-[#B3B3B3] hover:border-slate-300 dark:hover:border-[#444]'
                            }`}
                          >
                            {opt.label}
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    <div>
                      <label className="block text-xs font-bold text-slate-700 dark:text-[#CFCFCF] mb-1.5">
                        موضوع یا پلن مورد نظر
                      </label>
                      <select
                        value={preferredPlan}
                        onChange={(e) => setPreferredPlan(e.target.value)}
                        className="w-full h-11 px-3 rounded-xl bg-slate-50 dark:bg-[#121212] border border-slate-300 dark:border-[#2e2e2e] focus:border-emerald-600 dark:focus:border-[#1DB954] text-xs font-semibold text-slate-900 dark:text-white focus:outline-none"
                      >
                        {initialPlanHint && !TOPIC_OPTIONS.includes(initialPlanHint) && (
                          <option value={initialPlanHint}>{initialPlanHint}</option>
                        )}
                        {TOPIC_OPTIONS.map((t) => (
                          <option key={t} value={t}>
                            {t}
                          </option>
                        ))}
                      </select>
                    </div>

                    <div>
                      <label className="block text-xs font-bold text-slate-700 dark:text-[#CFCFCF] mb-1.5 flex items-center gap-1">
                        <Clock className="w-3.5 h-3.5 text-slate-400" />
                        <span>بهترین زمان برای تماس</span>
                      </label>
                      <select
                        value={preferredContactTime}
                        onChange={(e) => setPreferredContactTime(e.target.value)}
                        className="w-full h-11 px-3 rounded-xl bg-slate-50 dark:bg-[#121212] border border-slate-300 dark:border-[#2e2e2e] focus:border-emerald-600 dark:focus:border-[#1DB954] text-xs font-semibold text-slate-900 dark:text-white focus:outline-none"
                      >
                        {CONTACT_TIME_OPTIONS.map((slot) => (
                          <option key={slot} value={slot}>
                            {slot}
                          </option>
                        ))}
                      </select>
                    </div>
                  </div>

                  <div>
                    <label className="block text-xs font-bold text-slate-700 dark:text-[#CFCFCF] mb-1.5 flex items-center gap-1">
                      <MessageSquare className="w-3.5 h-3.5 text-slate-400" />
                      <span>توضیحات یا سوالات شما (اختیاری)</span>
                    </label>
                    <textarea
                      rows={3}
                      value={message}
                      onChange={(e) => setMessage(e.target.value)}
                      placeholder="اگر نیاز خاصی مثل انتقال اطلاعات از سیستم قبلی، اتصال پیامک یا ماژول پورسانت دارید بنویسید..."
                      className="w-full p-3 rounded-xl bg-slate-50 dark:bg-[#121212] border border-slate-300 dark:border-[#2e2e2e] focus:border-emerald-600 dark:focus:border-[#1DB954] text-xs leading-relaxed text-slate-900 dark:text-white placeholder:text-slate-400 dark:placeholder:text-[#666] focus:outline-none resize-y"
                    />
                  </div>

                  <button
                    type="submit"
                    disabled={submitting}
                    className="w-full h-12 rounded-xl bg-[#1DB954] hover:bg-[#1ed760] disabled:opacity-50 text-black font-black text-sm flex items-center justify-center gap-2 transition-colors cursor-pointer"
                  >
                    {submitting ? (
                      <>
                        <Loader2 className="w-4 h-4 animate-spin" />
                        <span>در حال ثبت درخواست...</span>
                      </>
                    ) : (
                      <>
                        <PhoneCall className="w-4 h-4" />
                        <span>ثبت درخواست مشاوره خرید</span>
                      </>
                    )}
                  </button>
                </form>
              )}
            </div>
          </div>
        </div>
      </main>

      {/* Quiet Footer */}
      <footer className="border-t border-slate-200 dark:border-[#242424] py-5">
        <div className="max-w-6xl mx-auto px-4 sm:px-6 flex flex-col sm:flex-row items-center justify-between gap-2 text-xs text-slate-500 dark:text-[#777]">
          <span>آلفادسک — سامانه جامع مدیریت ارتباط با مشتریان و عملکرد تیم فروش</span>
          <div className="flex items-center gap-4">
            <button
              type="button"
              onClick={onOpenPricing}
              className="hover:text-slate-900 dark:hover:text-white transition-colors cursor-pointer"
            >
              تعرفه‌ها و اشتراک
            </button>
            <button
              type="button"
              onClick={onBackToApp}
              className="hover:text-slate-900 dark:hover:text-white transition-colors cursor-pointer"
            >
              ورود به پنل کاربری
            </button>
          </div>
        </div>
      </footer>
      </div>
    </div>
  );
};
