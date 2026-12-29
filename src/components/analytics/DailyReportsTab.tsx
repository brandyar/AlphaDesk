import React from 'react';
import {
  Clock,
  Calendar,
  MessageSquareText,
  FileCheck2,
  Star,
  Zap,
  TrendingUp,
  Layers,
  Phone,
  FolderOpen,
  Loader2,
} from 'lucide-react';
import { Customer, CustomerReport } from '../../types';
import { DailyRangeSelection, DailyReportStats } from './types';
import { PersonnelAvatar } from '../PersonnelAvatar';
import {
  formatPersianDateTime,
  formatToman,
  formatStatusLabel,
  getStatusTheme,
  toPersianDigits,
  gregorianIsoToJalali,
  JalaliMonthOption,
} from '../../utils';

interface DailyReportsTabProps {
  dailyRange: DailyRangeSelection;
  setDailyRange: (range: DailyRangeSelection) => void;
  jalaliMonths: JalaliMonthOption[];
  rangeLabel: string;
  selectedDayDetail: string | null;
  setSelectedDayDetail: (day: string | null) => void;
  dailyReportStats: DailyReportStats;
  customers: Customer[];
  isLoadingDayReports?: boolean;
  onSelectCustomer?: (customer: Customer) => void;
}

function extractFirstPhone(arr: unknown): string {
  if (!arr) return '';
  if (typeof arr === 'string') {
    const trimmed = arr.trim();
    if (trimmed.startsWith('[')) {
      try {
        return extractFirstPhone(JSON.parse(trimmed));
      } catch {
        return trimmed;
      }
    }
    return trimmed;
  }
  if (Array.isArray(arr)) {
    for (const item of arr) {
      if (typeof item === 'string' && item.trim()) return item.trim();
      if (item && typeof item === 'object' && typeof (item as any).value === 'string' && (item as any).value.trim()) {
        return (item as any).value.trim();
      }
    }
  }
  return '';
}

function buildSelectableCustomer(rep: CustomerReport, customers: Customer[]): Customer | null {
  const embeddedCust =
    rep.customer && typeof rep.customer === 'object'
      ? rep.customer
      : typeof rep.customer_id === 'object' && rep.customer_id !== null
      ? (rep.customer_id as unknown as Partial<Customer>)
      : null;

  const custId = embeddedCust?.id
    ? String(embeddedCust.id)
    : typeof rep.customer_id === 'string'
    ? rep.customer_id
    : '';

  if (!custId) return null;

  const fullFromState = customers.find((c) => String(c.id) === custId);
  if (fullFromState) return fullFromState;

  const resolvedPhone =
    rep.customer_phone ||
    rep.negotiation_phone ||
    extractFirstPhone(embeddedCust?.mobile_numbers) ||
    extractFirstPhone(embeddedCust?.manager_phones) ||
    extractFirstPhone(embeddedCust?.negotiator_phones) ||
    extractFirstPhone(embeddedCust?.landline_numbers) ||
    embeddedCust?.telegram_phone ||
    '';

  return {
    id: custId,
    company_name: embeddedCust?.company_name || rep.customer_name || 'پرونده مشتری',
    business_type: embeddedCust?.business_type || '',
    province: embeddedCust?.province || '',
    city: embeddedCust?.city || '',
    manager_name: embeddedCust?.manager_name || '',
    manager_phones: Array.isArray(embeddedCust?.manager_phones) ? embeddedCust.manager_phones : [],
    negotiator_name: embeddedCust?.negotiator_name || '',
    negotiator_phones: Array.isArray(embeddedCust?.negotiator_phones) ? embeddedCust.negotiator_phones : [],
    mobile_numbers: Array.isArray(embeddedCust?.mobile_numbers)
      ? embeddedCust.mobile_numbers
      : resolvedPhone
      ? [resolvedPhone]
      : [],
    landline_numbers: Array.isArray(embeddedCust?.landline_numbers) ? embeddedCust.landline_numbers : [],
    telegram_phone: embeddedCust?.telegram_phone || '',
    telegram_ids: Array.isArray(embeddedCust?.telegram_ids) ? embeddedCust.telegram_ids : [],
    instagram_ids: Array.isArray(embeddedCust?.instagram_ids) ? embeddedCust.instagram_ids : [],
    emails: Array.isArray(embeddedCust?.emails) ? embeddedCust.emails : [],
    websites: Array.isArray(embeddedCust?.websites) ? embeddedCust.websites : [],
    is_ecommerce: Boolean(embeddedCust?.is_ecommerce),
    interview_status: embeddedCust?.interview_status || '',
    interview_report: embeddedCust?.interview_report || '',
    interview_score: Number(embeddedCust?.interview_score) || 0,
    next_followup_date: embeddedCust?.next_followup_date ?? rep.next_followup_date ?? null,
    assigned_marketer_id: embeddedCust?.assigned_marketer_id ?? null,
    assigned_marketer_name: embeddedCust?.assigned_marketer_name || '',
    assignment_deadline: embeddedCust?.assignment_deadline ?? null,
    status: (embeddedCust?.status || rep.negotiation_status || 'پیگیری قبل از انقضا') as Customer['status'],
    is_expired: embeddedCust?.is_expired,
    date_created: embeddedCust?.date_created || rep.date_created,
    date_updated: embeddedCust?.date_updated || rep.date_created,
  };
}

function resolveReportPhone(rep: CustomerReport, cust: Customer | null): string {
  if (rep.customer_phone && String(rep.customer_phone).trim()) {
    return String(rep.customer_phone).trim();
  }
  if (rep.negotiation_phone && String(rep.negotiation_phone).trim()) {
    return String(rep.negotiation_phone).trim();
  }
  const source = cust || rep.customer;
  if (source && typeof source === 'object') {
    const candidate =
      extractFirstPhone(source.mobile_numbers) ||
      extractFirstPhone(source.manager_phones) ||
      extractFirstPhone(source.negotiator_phones) ||
      extractFirstPhone(source.landline_numbers) ||
      (typeof source.telegram_phone === 'string' ? source.telegram_phone.trim() : '');
    if (candidate) return candidate;
    if (Array.isArray(source.contacts)) {
      const ct = source.contacts.find(
        (item) =>
          item?.value &&
          ['mobile', 'landline', 'whatsapp', 'telegram'].includes(String(item.channel_type || ''))
      );
      if (ct?.value) return String(ct.value).trim();
    }
  }
  return '';
}

export const DailyReportsTab: React.FC<DailyReportsTabProps> = ({
  dailyRange,
  setDailyRange,
  jalaliMonths,
  rangeLabel,
  selectedDayDetail,
  setSelectedDayDetail,
  dailyReportStats,
  customers,
  isLoadingDayReports = false,
  onSelectCustomer,
}) => {
  const maxDailyReports = Math.max(...dailyReportStats.daysList.map((d) => d.reportsCount), 5);
  const selectedDayEntry = selectedDayDetail
    ? dailyReportStats.daysList.find((d) => d.dateIso === selectedDayDetail) || null
    : null;
  const quickMonths = jalaliMonths.slice(0, 3);
  const totalDaysInView = dailyReportStats.daysList.length || (dailyRange.type === 'days' ? dailyRange.days : 30);

  return (
    <div className="space-y-6">
      {/* Controls & Range Selector */}
      <div className="flex flex-wrap items-center justify-between gap-3 bg-white dark:bg-[#181818] border border-slate-200 dark:border-[#282828] p-3.5 rounded-2xl shadow-sm">
        <div className="flex flex-wrap items-center gap-2.5">
          <div className="flex items-center gap-1.5">
            <Clock className="w-4 h-4 text-emerald-600 dark:text-[#1DB954]" />
            <span className="text-xs font-bold text-slate-900 dark:text-white">بازه تحلیل:</span>
          </div>

          {/* Rolling days */}
          <div className="flex items-center gap-1 bg-slate-100 dark:bg-[#121212] p-1 rounded-xl border border-slate-200 dark:border-[#282828]">
            {[7, 14, 30].map((days) => {
              const isActive = dailyRange.type === 'days' && dailyRange.days === days;
              return (
                <button
                  key={days}
                  type="button"
                  onClick={() => {
                    setDailyRange({ type: 'days', days });
                    setSelectedDayDetail(null);
                  }}
                  className={`px-2.5 py-1 rounded-lg text-xs font-bold transition-all cursor-pointer ${
                    isActive
                      ? 'bg-emerald-600 dark:bg-[#1DB954] text-white dark:text-black font-mono shadow-sm'
                      : 'text-slate-500 dark:text-[#888] hover:text-slate-900 dark:hover:text-white font-mono'
                  }`}
                >
                  {toPersianDigits(days)} روز
                </button>
              );
            })}
          </div>

          {/* Jalali Month Quick Filters + All Months Select */}
          <div className="flex flex-wrap items-center gap-1 bg-slate-100 dark:bg-[#121212] p-1 rounded-xl border border-slate-200 dark:border-[#282828]">
            <Calendar className="w-3.5 h-3.5 text-emerald-600 dark:text-[#1DB954] mr-1.5 ml-0.5 hidden sm:block" />
            {quickMonths.map((m) => {
              const isActive = dailyRange.type === 'month' && dailyRange.monthKey === m.key;
              return (
                <button
                  key={m.key}
                  type="button"
                  onClick={() => {
                    setDailyRange({ type: 'month', monthKey: m.key });
                    setSelectedDayDetail(null);
                  }}
                  className={`px-2.5 py-1 rounded-lg text-xs font-bold transition-all cursor-pointer whitespace-nowrap ${
                    isActive
                      ? 'bg-emerald-600 dark:bg-[#1DB954] text-white dark:text-black shadow-sm'
                      : 'text-slate-600 dark:text-[#999] hover:text-slate-900 dark:hover:text-white'
                  }`}
                  title={m.label}
                >
                  {m.shortLabel}
                </button>
              );
            })}

            <select
              aria-label="انتخاب ماه شمسی"
              value={dailyRange.type === 'month' ? dailyRange.monthKey : ''}
              onChange={(e) => {
                if (!e.target.value) return;
                setDailyRange({ type: 'month', monthKey: e.target.value });
                setSelectedDayDetail(null);
              }}
              className={`h-7 px-2 rounded-lg text-xs font-bold border transition-all cursor-pointer focus:outline-none ${
                dailyRange.type === 'month' && !quickMonths.some((qm) => qm.key === dailyRange.monthKey)
                  ? 'bg-emerald-600 dark:bg-[#1DB954] text-white dark:text-black border-transparent'
                  : 'bg-white dark:bg-[#1a1a1a] text-slate-700 dark:text-slate-200 border-slate-200 dark:border-[#333]'
              }`}
            >
              <option value="" className="bg-white dark:bg-[#181818] text-slate-500">
                سایر ماه‌ها...
              </option>
              {jalaliMonths.map((m) => (
                <option
                  key={m.key}
                  value={m.key}
                  className="bg-white dark:bg-[#181818] text-slate-900 dark:text-white"
                >
                  {m.label}
                </option>
              ))}
            </select>
          </div>
        </div>

        <div className="text-xs text-slate-500 dark:text-[#888] flex items-center gap-2">
          <span>روزهای با فعالیت ثبت شده:</span>
          <span className="font-mono font-bold text-emerald-600 dark:text-[#1DB954] bg-slate-100 dark:bg-[#121212] px-2 py-0.5 rounded border border-slate-200 dark:border-[#282828]">
            {toPersianDigits(dailyReportStats.activeDaysCount)} از {toPersianDigits(totalDaysInView)} روز
          </span>
        </div>
      </div>

      {/* Top KPI Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="p-4 rounded-2xl bg-white dark:bg-[#181818] border border-slate-200 dark:border-[#282828] space-y-2 hover:border-slate-300 dark:hover:border-[#383838] transition-all shadow-sm">
          <div className="flex items-center justify-between">
            <span className="text-xs text-slate-500 dark:text-[#A7A7A7]">کل گزارش‌های بازه</span>
            <div className="w-8 h-8 rounded-xl bg-emerald-500/15 text-emerald-600 dark:text-[#1DB954] flex items-center justify-center">
              <MessageSquareText className="w-4 h-4" />
            </div>
          </div>
          <div className="flex items-baseline gap-2">
            <span className="text-2xl font-black text-slate-900 dark:text-white font-mono">
              {toPersianDigits(dailyReportStats.totalReports)}
            </span>
            <span className="text-[11px] text-slate-500 dark:text-[#888]">گزارش ثبت شده</span>
          </div>
          <div className="text-[11px] text-slate-500 dark:text-[#A7A7A7] flex items-center gap-1 pt-1 border-t border-slate-200 dark:border-[#242424]">
            <span>میانگین روزانه:</span>
            <span className="text-slate-900 dark:text-white font-bold font-mono">{toPersianDigits(dailyReportStats.avgPerActiveDay)}</span>
            <span>در روزهای فعال</span>
          </div>
        </div>

        <div className="p-4 rounded-2xl bg-white dark:bg-[#181818] border border-slate-200 dark:border-[#282828] space-y-2 hover:border-slate-300 dark:hover:border-[#383838] transition-all shadow-sm">
          <div className="flex items-center justify-between">
            <span className="text-xs text-slate-500 dark:text-[#A7A7A7]">قراردادها و فاکتورها</span>
            <div className="w-8 h-8 rounded-xl bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 flex items-center justify-center">
              <FileCheck2 className="w-4 h-4" />
            </div>
          </div>
          <div className="flex items-baseline gap-2">
            <span className="text-2xl font-black text-emerald-600 dark:text-emerald-400 font-mono">
              {toPersianDigits(dailyReportStats.totalContracts)}
            </span>
            <span className="text-[11px] text-slate-500 dark:text-[#888]">قرارداد موفق</span>
          </div>
          <div className="text-[11px] text-slate-500 dark:text-[#A7A7A7] flex items-center gap-1 pt-1 border-t border-slate-200 dark:border-[#242424]">
            <span>مجموع مبالغ:</span>
            <span className="text-emerald-600 dark:text-[#1DB954] font-bold font-mono">
              {dailyReportStats.totalAmount > 0 ? formatToman(dailyReportStats.totalAmount) : '۰ تومان'}
            </span>
          </div>
        </div>

        <div className="p-4 rounded-2xl bg-white dark:bg-[#181818] border border-slate-200 dark:border-[#282828] space-y-2 hover:border-slate-300 dark:hover:border-[#383838] transition-all shadow-sm">
          <div className="flex items-center justify-between">
            <span className="text-xs text-slate-500 dark:text-[#A7A7A7]">میانگین کیفیت مکالمات</span>
            <div className="w-8 h-8 rounded-xl bg-amber-500/15 text-amber-600 dark:text-amber-400 flex items-center justify-center">
              <Star className="w-4 h-4" />
            </div>
          </div>
          <div className="flex items-baseline gap-2">
            <span className="text-2xl font-black text-amber-600 dark:text-amber-400 font-mono">
              {toPersianDigits(dailyReportStats.avgScore)}
            </span>
            <span className="text-xs text-slate-500 dark:text-[#888]">از ۱۰</span>
          </div>
          <div className="text-[11px] text-slate-500 dark:text-[#A7A7A7] flex items-center gap-1 pt-1 border-t border-slate-200 dark:border-[#242424]">
            <span>امتیاز ثبت‌شده توسط کارشناسان</span>
          </div>
        </div>

        <div className="p-4 rounded-2xl bg-white dark:bg-[#181818] border border-slate-200 dark:border-[#282828] space-y-2 hover:border-slate-300 dark:hover:border-[#383838] transition-all shadow-sm">
          <div className="flex items-center justify-between">
            <span className="text-xs text-slate-500 dark:text-[#A7A7A7]">روز اوج ثبت گزارش</span>
            <div className="w-8 h-8 rounded-xl bg-purple-500/15 text-purple-600 dark:text-purple-400 flex items-center justify-center">
              <Zap className="w-4 h-4" />
            </div>
          </div>
          <div className="flex items-baseline gap-2">
            <span className="text-xl font-bold text-slate-900 dark:text-white font-mono">
              {dailyReportStats.peakDay && dailyReportStats.peakDay.reportsCount > 0
                ? `${toPersianDigits(dailyReportStats.peakDay.reportsCount)} گزارش`
                : 'بدون ثبت'}
            </span>
          </div>
          <div className="text-[11px] text-slate-500 dark:text-[#A7A7A7] flex items-center gap-1 pt-1 border-t border-slate-200 dark:border-[#242424]">
            <span>تاریخ:</span>
            <span className="text-slate-900 dark:text-white font-mono font-bold">
              {dailyReportStats.peakDay && dailyReportStats.peakDay.reportsCount > 0
                ? `${dailyReportStats.peakDay.dayName} ${toPersianDigits(dailyReportStats.peakDay.dateJalali)}`
                : '-'}
            </span>
          </div>
        </div>
      </div>

      {/* Daily Interactive Bar & Area Chart */}
      <div className="p-5 rounded-2xl bg-white dark:bg-[#181818] border border-slate-200 dark:border-[#282828] space-y-4 shadow-sm">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 dark:border-[#282828] pb-3">
          <div className="flex items-center gap-2">
            <TrendingUp className="w-4 h-4 text-emerald-600 dark:text-[#1DB954]" />
            <h3 className="text-sm font-bold text-slate-900 dark:text-white">
              نمودار ستونی و روند ثبت گزارش‌ها در {rangeLabel}
            </h3>
          </div>
          <div className="flex items-center gap-4 text-xs">
            <div className="flex items-center gap-1.5">
              <span className="w-3 h-3 rounded bg-emerald-600 dark:bg-[#1DB954]" />
              <span className="text-slate-500 dark:text-[#A7A7A7]">تعداد گزارش روزانه</span>
            </div>
            <div className="flex items-center gap-1.5">
              <span className="w-3 h-3 rounded bg-amber-500 dark:bg-amber-400" />
              <span className="text-slate-500 dark:text-[#A7A7A7]">قرارداد / فاکتور</span>
            </div>
          </div>
        </div>

        {/* Custom Interactive SVG / HTML Bar Chart */}
        <div className="pt-4 pb-2 overflow-x-auto">
          <div className={`flex items-end gap-1 sm:gap-1.5 h-56 px-2 ${dailyReportStats.daysList.length > 16 ? 'min-w-[680px]' : ''}`}>
            {dailyReportStats.daysList.map((day, idx) => {
              const heightPercent = maxDailyReports > 0 ? (day.reportsCount / maxDailyReports) * 100 : 0;
              const isSelected = selectedDayDetail === day.dateIso;
              const hasContract = day.contractsCount > 0;
              const isCompact = dailyReportStats.daysList.length > 16;

              return (
                <div
                  key={day.dateIso}
                  onClick={() => setSelectedDayDetail(isSelected ? null : day.dateIso)}
                  className="group flex-1 min-w-0 flex flex-col items-center justify-end h-full cursor-pointer relative"
                >
                  {/* Tooltip on Hover */}
                  <div className="opacity-0 group-hover:opacity-100 pointer-events-none absolute -top-14 z-30 transition-all bg-slate-900 dark:bg-[#0d0d0d] border border-slate-700 dark:border-[#333] px-2.5 py-1.5 rounded-xl shadow-2xl text-[11px] text-white whitespace-nowrap">
                    <div className="font-bold text-emerald-400 dark:text-[#1DB954]">{day.dayName} {toPersianDigits(day.dateJalali)}</div>
                    <div>{toPersianDigits(day.reportsCount)} گزارش ثبت شده</div>
                    {day.contractsCount > 0 && (
                      <div className="text-amber-400 font-bold font-mono">
                        {toPersianDigits(day.contractsCount)} قرارداد ({formatToman(day.contractsAmount)})
                      </div>
                    )}
                  </div>

                  {/* Number on top of bar */}
                  <div
                    className={`${isCompact ? 'text-[9px]' : 'text-[10px]'} font-mono font-bold mb-1 transition-colors ${
                      day.reportsCount > 0 ? (isSelected ? 'text-emerald-600 dark:text-[#1DB954]' : 'text-slate-900 dark:text-white') : 'text-slate-400 dark:text-[#444]'
                    }`}
                  >
                    {day.reportsCount > 0 ? toPersianDigits(day.reportsCount) : '۰'}
                  </div>

                  {/* Bar Pillar */}
                  <div className="w-full max-w-[28px] bg-slate-100 dark:bg-[#242424] rounded-t-lg h-full flex flex-col justify-end p-0.5 overflow-hidden">
                    <div
                      style={{ height: `${Math.max(heightPercent, day.reportsCount > 0 ? 8 : 0)}%` }}
                      className={`w-full rounded-t-md transition-all duration-300 ${
                        isSelected
                          ? 'bg-gradient-to-t from-emerald-700 to-emerald-500 dark:from-[#14833b] dark:to-[#1ED760] shadow-lg shadow-emerald-500/50 dark:shadow-[#1DB954]/50'
                          : hasContract
                          ? 'bg-gradient-to-t from-emerald-600 to-amber-500 dark:from-[#1DB954] dark:to-amber-400 group-hover:brightness-125'
                          : day.reportsCount > 0
                          ? 'bg-gradient-to-t from-emerald-700 to-emerald-500 dark:from-[#14833b] dark:to-[#1DB954] group-hover:brightness-125'
                          : 'bg-transparent'
                      }`}
                    />
                  </div>

                  {/* X-axis date label */}
                  <div className="mt-2 text-center w-full overflow-hidden">
                    <div className={`${isCompact ? 'text-[9px]' : 'text-[10px]'} text-slate-500 dark:text-[#777] font-mono group-hover:text-slate-900 dark:group-hover:text-white transition-colors truncate`}>
                      {isCompact && idx % 2 !== 0 && !hasContract && !isSelected
                        ? toPersianDigits(day.dateJalali.split('/').slice(2).join(''))
                        : toPersianDigits(day.dateJalali.split('/').slice(1).join('/'))}
                    </div>
                    {!isCompact && (
                      <div className="text-[9px] text-slate-400 dark:text-[#555]">{day.dayName}</div>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </div>

        <div className="text-center text-[11px] text-slate-500 dark:text-[#777] pt-2 border-t border-slate-200 dark:border-[#222]">
          برای مشاهده گزارش‌های ثبت‌شده هر روز، روی ستون مربوط به آن روز کلیک کنید.
        </div>
      </div>

      {/* Details of Selected Day or Full Day Breakdown Table */}
      <div className="p-5 rounded-2xl bg-white dark:bg-[#181818] border border-slate-200 dark:border-[#282828] space-y-4 shadow-sm">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Layers className="w-4 h-4 text-emerald-600 dark:text-[#1DB954]" />
            <h3 className="text-sm font-bold text-slate-900 dark:text-white">
              {selectedDayDetail
                ? `جزئیات گزارش‌های روز ${toPersianDigits(gregorianIsoToJalali(selectedDayDetail))}`
                : 'جدول تفکیکی گزارش‌های روزانه'}
            </h3>
          </div>

          {selectedDayDetail && (
            <button
              onClick={() => setSelectedDayDetail(null)}
              className="text-xs text-emerald-600 dark:text-[#1DB954] hover:underline"
            >
              نمایش همه روزها
            </button>
          )}
        </div>

        {/* Table */}
        <div className="overflow-x-auto">
          <table className="w-full text-right text-xs">
            <thead>
              <tr className="border-b border-slate-200 dark:border-[#282828] text-slate-500 dark:text-[#888]">
                <th className="py-2.5 px-3 font-semibold">تاریخ (شمسی)</th>
                <th className="py-2.5 px-3 font-semibold">روز هفته</th>
                <th className="py-2.5 px-3 font-semibold">تعداد گزارش</th>
                <th className="py-2.5 px-3 font-semibold">قرارداد / فاکتور</th>
                <th className="py-2.5 px-3 font-semibold">مبلغ قراردادها</th>
                <th className="py-2.5 px-3 font-semibold">میانگین امتیاز</th>
                <th className="py-2.5 px-3 font-semibold">عملیات</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200 dark:divide-[#222]">
              {dailyReportStats.daysList
                .filter((d) => (selectedDayDetail ? d.dateIso === selectedDayDetail : true))
                .map((day) => (
                  <tr
                    key={day.dateIso}
                    className={`hover:bg-slate-50 dark:hover:bg-[#202020] transition-colors ${
                      day.reportsCount > 0 ? 'text-slate-900 dark:text-white' : 'text-slate-400 dark:text-[#666]'
                    }`}
                  >
                    <td className="py-3 px-3 font-mono font-bold text-slate-900 dark:text-white">
                      {toPersianDigits(day.dateJalali)}
                    </td>
                    <td className="py-3 px-3 text-slate-500 dark:text-[#A7A7A7]">{day.dayName}</td>
                    <td className="py-3 px-3 font-mono font-bold">
                      {day.reportsCount > 0 ? (
                        <span className="px-2 py-0.5 rounded bg-emerald-500/15 text-emerald-700 dark:text-[#1DB954] border border-emerald-500/30">
                          {toPersianDigits(day.reportsCount)} گزارش
                        </span>
                      ) : (
                        <span className="text-slate-400 dark:text-[#555]">۰</span>
                      )}
                    </td>
                    <td className="py-3 px-3 font-mono">
                      {day.contractsCount > 0 ? (
                        <span className="px-2 py-0.5 rounded bg-amber-500/15 text-amber-700 dark:text-amber-400 font-bold border border-amber-500/30">
                          {toPersianDigits(day.contractsCount)} قرارداد
                        </span>
                      ) : (
                        '-'
                      )}
                    </td>
                    <td className="py-3 px-3 font-mono font-bold text-emerald-600 dark:text-[#1DB954]">
                      {day.contractsAmount > 0 ? formatToman(day.contractsAmount) : '-'}
                    </td>
                    <td className="py-3 px-3 font-mono">
                      {day.scoresCount > 0
                        ? `${toPersianDigits((day.scoresSum / day.scoresCount).toFixed(1))} / ۱۰`
                        : '-'}
                    </td>
                    <td className="py-3 px-3">
                      {day.reportsCount > 0 ? (
                        <button
                          onClick={() => setSelectedDayDetail(day.dateIso)}
                          className="px-2.5 py-1 rounded-lg bg-slate-100 hover:bg-slate-200 dark:bg-[#282828] dark:hover:bg-[#333] text-slate-700 dark:text-white text-[11px] transition-colors"
                        >
                          مشاهده ریز گزارش‌ها
                        </button>
                      ) : (
                        <span className="text-slate-400 dark:text-[#555]">-</span>
                      )}
                    </td>
                  </tr>
                ))}
            </tbody>
          </table>
        </div>

        {/* List of reports for selected single day */}
        {selectedDayDetail && (
          <div className="pt-4 border-t border-slate-200 dark:border-[#282828] space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="font-bold text-xs text-slate-900 dark:text-white flex items-center gap-2">
                <span>
                  فهرست گزارش‌های ثبت شده در تاریخ {toPersianDigits(gregorianIsoToJalali(selectedDayDetail))}:
                </span>
                {!isLoadingDayReports && selectedDayEntry && (
                  <span className="px-2 py-0.5 rounded-md bg-emerald-500/15 text-emerald-700 dark:text-[#1DB954] border border-emerald-500/30 font-mono text-[11px]">
                    {toPersianDigits(selectedDayEntry.reports.length)} گزارش
                  </span>
                )}
              </div>
            </div>

            {isLoadingDayReports ? (
              <div className="flex items-center justify-center gap-2 py-8 text-xs text-slate-500 dark:text-[#A7A7A7]">
                <Loader2 className="w-4 h-4 animate-spin text-emerald-600 dark:text-[#1DB954]" />
                <span>در حال بارگذاری ریز گزارش‌های این تاریخ...</span>
              </div>
            ) : !selectedDayEntry || selectedDayEntry.reports.length === 0 ? (
              <div className="py-6 text-center text-xs text-slate-500 dark:text-[#888]">
                گزارشی برای این تاریخ یافت نشد.
              </div>
            ) : (
              selectedDayEntry.reports.map((rep) => {
                const cust = buildSelectableCustomer(rep, customers);
                const customerPhone = resolveReportPhone(rep, cust);
                const stTheme = getStatusTheme(rep.negotiation_status);
                const displayName =
                  cust?.company_name ||
                  cust?.manager_name ||
                  rep.customer?.company_name ||
                  rep.customer?.manager_name ||
                  rep.customer_name ||
                  'مشتری نامشخص';
                const managerSubtitle =
                  cust?.manager_name && cust.company_name && cust.manager_name !== cust.company_name
                    ? cust.manager_name
                    : '';

                return (
                  <div
                    key={rep.id}
                    className="p-3.5 rounded-xl bg-slate-50 dark:bg-[#121212] border border-slate-200 dark:border-[#262626] space-y-2.5 hover:border-slate-300 dark:hover:border-[#3a3a3a] transition-all"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex flex-wrap items-center gap-2">
                        {cust && onSelectCustomer ? (
                          <button
                            type="button"
                            onClick={() => onSelectCustomer(cust)}
                            className="font-bold text-xs text-slate-900 dark:text-white hover:text-emerald-600 dark:hover:text-[#1DB954] transition-colors text-right cursor-pointer"
                          >
                            {displayName}
                            {managerSubtitle && (
                              <span className="font-normal text-slate-500 dark:text-[#888] mr-1">
                                ({managerSubtitle})
                              </span>
                            )}
                          </button>
                        ) : (
                          <span className="font-bold text-xs text-slate-900 dark:text-white">
                            {displayName}
                            {managerSubtitle && (
                              <span className="font-normal text-slate-500 dark:text-[#888] mr-1">
                                ({managerSubtitle})
                              </span>
                            )}
                          </span>
                        )}

                        <span
                          className={`text-[10px] px-2 py-0.5 rounded-full border ${stTheme.bg} ${stTheme.color} font-medium`}
                        >
                          {formatStatusLabel(rep.negotiation_status)}
                        </span>

                        {customerPhone ? (
                          <a
                            href={`tel:${customerPhone}`}
                            dir="ltr"
                            className="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg bg-white dark:bg-[#1b1b1b] border border-slate-200 dark:border-[#2e2e2e] text-[11px] font-mono font-bold text-slate-700 dark:text-slate-200 hover:border-emerald-500 dark:hover:border-[#1DB954] hover:text-emerald-600 dark:hover:text-[#1DB954] transition-colors"
                            title="شماره تماس مشتری"
                          >
                            <Phone className="w-3 h-3 text-emerald-600 dark:text-[#1DB954]" />
                            <span>{toPersianDigits(customerPhone)}</span>
                          </a>
                        ) : (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg bg-slate-100 dark:bg-[#1b1b1b] border border-slate-200 dark:border-[#2a2a2a] text-[10px] text-slate-400 dark:text-[#666]">
                            <Phone className="w-3 h-3" />
                            <span>بدون شماره</span>
                          </span>
                        )}
                      </div>

                      <div className="flex flex-wrap items-center gap-2.5 text-[11px] text-slate-500 dark:text-[#888]">
                        <span className="inline-flex items-center gap-1.5 text-slate-700 dark:text-[#ccc] font-medium">
                          <PersonnelAvatar
                            name={rep.negotiator_name}
                            userId={rep.created_by}
                            size="2xs"
                          />
                          <span>کارشناس: {rep.negotiator_name}</span>
                        </span>
                        <span>امتیاز: {toPersianDigits(rep.negotiation_score)}/۱۰</span>
                        <span className="font-mono">{formatPersianDateTime(rep.date_created)}</span>
                        {cust && onSelectCustomer && (
                          <button
                            type="button"
                            onClick={() => onSelectCustomer(cust)}
                            className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-emerald-600/10 hover:bg-emerald-600 text-emerald-700 hover:text-white dark:bg-[#1DB954]/15 dark:hover:bg-[#1DB954] dark:text-[#1DB954] dark:hover:text-black border border-emerald-600/30 dark:border-[#1DB954]/30 font-bold text-[11px] transition-all cursor-pointer"
                          >
                            <FolderOpen className="w-3.5 h-3.5" />
                            <span>مشاهده پرونده مشتری</span>
                          </button>
                        )}
                      </div>
                    </div>

                    <p className="text-xs text-slate-700 dark:text-[#bbb] leading-relaxed whitespace-pre-wrap">
                      {rep.report_text}
                    </p>

                    {(rep.contract_number || rep.contract_amount) && (
                      <div className="p-2.5 rounded-lg bg-emerald-500/10 border border-emerald-500/25 text-xs flex items-center justify-between text-emerald-700 dark:text-[#1DB954]">
                        <span className="font-bold">سند قرارداد / فاکتور: {rep.contract_number || 'ثبت شده'}</span>
                        <span className="font-mono font-bold">{formatToman(rep.contract_amount)}</span>
                      </div>
                    )}
                  </div>
                );
              })
            )}
          </div>
        )}
      </div>
    </div>
  );
};
