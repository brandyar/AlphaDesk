import React from 'react';
import {
  Users,
  AlertTriangle,
  Award,
  PhoneCall,
  Clock,
  TrendingUp,
  Calendar,
  CheckCircle2,
  ChevronLeft,
  RefreshCw,
  Plus,
  UserPlus,
  MessageSquarePlus,
  FolderOpen,
  DollarSign,
  Star,
  Activity,
  ArrowUpRight,
  ShieldAlert,
  CalendarDays,
  Wallet,
  Sparkles,
  X,
  Eye,
} from 'lucide-react';
import { Customer, CustomerReport, AdministrativeReport, Personnel, BffStatus } from '../types';
import { formatTimeRemaining, formatPersianDate, formatFollowupDateTime, formatToman, getStatusTheme, toPersianDigits, isPersonnelActive, isPersonnelNeverExpiring, isCustomerNeverExpiring } from '../utils';
import { DashboardSummary, fetchDashboardSummary, fetchOnlineUsers, OnlineUserEntry } from '../api';
import { PersonnelAvatar } from './PersonnelAvatar';

const ONLINE_ROLE_LABELS: Record<string, string> = {
  super_admin: 'سوپر ادمین',
  admin: 'مدیر',
  sales_manager: 'مدیر فروش',
  marketer: 'بازاریاب',
  operator: 'اپراتور',
  office_staff: 'اداری',
  remote_task: 'دورکار',
  accountant: 'حسابدار',
};

interface DashboardViewProps {
  customers: Customer[];
  reports: CustomerReport[];
  adminReports: AdministrativeReport[];
  personnelList: Personnel[];
  currentPersonnel?: Personnel | null;
  isAdmin?: boolean;
  bffStatus: BffStatus | null;
  dashboardSummary?: DashboardSummary | null;
  onSelectCustomer: (customer: Customer) => void;
  onOpenNewCustomer: () => void;
  onOpenQuickAddCustomer: () => void;
  onOpenAddReport?: () => void;
  onNavigateToTab: (tab: any, subTab?: any) => void;
  activeTenantId?: string;
}

export const DashboardView: React.FC<DashboardViewProps> = ({
  customers,
  reports,
  adminReports,
  personnelList,
  currentPersonnel,
  isAdmin,
  bffStatus,
  dashboardSummary,
  onSelectCustomer,
  onOpenNewCustomer,
  onOpenQuickAddCustomer,
  onOpenAddReport,
  onNavigateToTab,
  activeTenantId,
}) => {
  const [summary, setSummary] = React.useState<DashboardSummary | null>(dashboardSummary || null);
  const [onlineUsers, setOnlineUsers] = React.useState<OnlineUserEntry[]>([]);
  const [isOnlineModalOpen, setIsOnlineModalOpen] = React.useState(false);
  const [isLoadingOnline, setIsLoadingOnline] = React.useState(false);

  const refreshOnlineUsers = React.useCallback(async (showSpinner = false) => {
    if (showSpinner) setIsLoadingOnline(true);
    try {
      const res = await fetchOnlineUsers();
      setOnlineUsers(Array.isArray(res?.users) ? res.users : []);
    } catch {
      // Keep previous list on transient failures
    } finally {
      if (showSpinner) setIsLoadingOnline(false);
    }
  }, []);

  React.useEffect(() => {
    refreshOnlineUsers(false);
    const interval = setInterval(() => {
      if (document.visibilityState === 'visible') {
        refreshOnlineUsers(false);
      }
    }, 20000);
    return () => clearInterval(interval);
  }, [activeTenantId, refreshOnlineUsers]);

  React.useEffect(() => {
    if (isOnlineModalOpen) {
      refreshOnlineUsers(true);
    }
  }, [isOnlineModalOpen, refreshOnlineUsers]);

  React.useEffect(() => {
    if (dashboardSummary) {
      setSummary(dashboardSummary);
    } else if (!summary) {
      fetchDashboardSummary()
        .then((s) => setSummary(s))
        .catch((err) => console.warn('Failed to load dashboard summary:', err));
    }
  }, [dashboardSummary, activeTenantId]);

  const activeSummary = dashboardSummary || summary;

  const hideExpiryForViewer = !isAdmin && isPersonnelNeverExpiring(currentPersonnel);

  const expiredCustomers = hideExpiryForViewer
    ? []
    : customers.filter((c) => c.is_expired && !isCustomerNeverExpiring(c, personnelList, currentPersonnel));
  const contractsWon = customers.filter((c) => c.status === 'قرارداد');
  const inNegotiation = customers.filter(
    (c) => c.status === 'پیش نویس قرارداد' || c.status === 'پیگیری قرارداد'
  );

  const contractsReportsFallbackCount = reports.filter((r) => {
    const st = String(r.negotiation_status || '').trim();
    return (
      st === 'قرارداد' ||
      st === 'قرارداد / فاکتور' ||
      st === 'قرارداد/فاکتور' ||
      Boolean(r.contract_number && String(r.contract_number).trim()) ||
      Boolean(r.contract_amount && Number(r.contract_amount) > 0)
    );
  }).length;

  // Accurate Summary Totals
  const totalCustomersCount = activeSummary?.total_customers ?? (customers.length > 0 ? customers.length : 0);
  const contractsWonCount = activeSummary?.contracts_won_count ?? contractsWon.length;
  const contractsReportsCount =
    activeSummary?.contracts_reports_count ??
    (contractsReportsFallbackCount > 0 ? contractsReportsFallbackCount : contractsWonCount);
  const inNegotiationCount = activeSummary?.in_negotiation_count ?? inNegotiation.length;
  const expiredCustomersCount = hideExpiryForViewer
    ? 0
    : (activeSummary?.expired_customers_count ?? expiredCustomers.length);
  const activePersonnelCount = personnelList.filter((p) => isPersonnelActive(p)).length;
  const totalReportsCount = activeSummary?.total_reports_count ?? reports.length;

  // Financial contract totals
  const totalContractRevenue = activeSummary?.total_contract_revenue ?? reports.reduce(
    (acc, r) => acc + (Number(r.contract_amount) || 0),
    0
  );

  // Average negotiation score
  const scoredReports = reports.filter((r) => r.negotiation_score && r.negotiation_score > 0);
  const avgScore = activeSummary?.avg_negotiation_score
    ? toPersianDigits(activeSummary.avg_negotiation_score)
    : (scoredReports.length > 0
        ? (scoredReports.reduce((acc, r) => acc + (r.negotiation_score || 0), 0) / scoredReports.length).toFixed(1)
        : '۰');

  // Urgent upcoming followups (< 3 days or scheduled) - prefer live customers state for instant updates
  const startOfTodayMs = new Date().setHours(0, 0, 0, 0);
  const liveUpcomingFollowups = customers
    .filter((c): c is Customer & { next_followup_date: string } => {
      if (!c.next_followup_date) return false;
      return !isNaN(new Date(c.next_followup_date).getTime());
    })
    .sort((a, b) => {
      const aTime = new Date(a.next_followup_date).getTime();
      const bTime = new Date(b.next_followup_date).getTime();
      const aUp = aTime >= startOfTodayMs;
      const bUp = bTime >= startOfTodayMs;
      if (aUp && !bUp) return -1;
      if (!aUp && bUp) return 1;
      if (aUp && bUp) return aTime - bTime;
      return bTime - aTime;
    })
    .slice(0, 5);

  const upcomingFollowups =
    customers.length > 0
      ? liveUpcomingFollowups
      : activeSummary?.upcoming_followups || [];

  // Customers in danger of expiring (< 3 days deadline)
  const urgentExpiringCustomers = hideExpiryForViewer
    ? []
    : (activeSummary?.urgent_expiring_customers && activeSummary.urgent_expiring_customers.length > 0)
      ? activeSummary.urgent_expiring_customers.filter((c) => !isCustomerNeverExpiring(c, personnelList, currentPersonnel))
      : customers
          .filter((c) => {
            if (!c.assignment_deadline || c.status === 'لیست سیاه') return false;
            if (isCustomerNeverExpiring(c, personnelList, currentPersonnel)) return false;
            const diffMs = new Date(c.assignment_deadline).getTime() - Date.now();
            if (diffMs <= 0) return false;
            const days = Math.ceil(diffMs / (1000 * 60 * 60 * 24));
            return days >= 0 && days <= 3;
          })
          .slice(0, 5);

  // Status breakdown for progress bars (customer pipeline)
  const statusStats = [
    {
      label: 'مشتریان دارای قرارداد',
      count: contractsWonCount,
      subBadge: contractsReportsCount > 0 ? `${toPersianDigits(contractsReportsCount)} فاکتور` : undefined,
      color: 'bg-[#1DB954]',
      text: 'text-emerald-600 dark:text-[#1DB954]',
    },
    { label: 'در حال پیگیری و مذاکره', count: inNegotiationCount, color: 'bg-blue-500', text: 'text-blue-600 dark:text-blue-400' },
    ...(!hideExpiryForViewer
      ? [{ label: 'مهلت‌های منقضی‌شده', count: expiredCustomersCount, color: 'bg-rose-500', text: 'text-rose-600 dark:text-rose-400' }]
      : []),
    {
      label: 'سایر وضعیت‌ها',
      count: Math.max(0, totalCustomersCount - contractsWonCount - inNegotiationCount - (hideExpiryForViewer ? 0 : expiredCustomersCount)),
      color: 'bg-amber-500',
      text: 'text-amber-600 dark:text-amber-400',
    },
  ];

  const conversionRate =
    totalCustomersCount > 0 ? Math.round((contractsWonCount / totalCustomersCount) * 100) : 0;

  return (
    <div className="space-y-5">
      {/* ------------------------------------------------------------- */}
      {/* 1. COMPACT 4-COLUMN QUICK ACCESS ACTIONS                      */}
      {/* ------------------------------------------------------------- */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
        {/* Action 1: Add New Customer */}
        <button
          type="button"
          onClick={onOpenNewCustomer}
          className="group text-right p-4 rounded-2xl bg-white dark:bg-[#181818] hover:bg-slate-50 dark:hover:bg-[#1F1F1F] border border-slate-200 dark:border-[#282828] hover:border-emerald-500/50 dark:hover:border-[#1DB954]/50 shadow-xs transition-all flex items-center justify-between gap-3 cursor-pointer"
        >
          <div className="space-y-0.5 min-w-0">
            <div className="font-extrabold text-sm text-slate-900 dark:text-white group-hover:text-emerald-600 dark:group-hover:text-[#1DB954] transition-colors flex items-center gap-1">
              <span className="truncate">افزودن مشتری جدید</span>
              <ArrowUpRight className="w-3.5 h-3.5 opacity-0 group-hover:opacity-100 transition-opacity text-emerald-600 dark:text-[#1DB954] flex-shrink-0" />
            </div>
            <p className="text-[11px] text-slate-500 dark:text-[#888] truncate">
              ثبت پرونده و شماره‌های مدیریت
            </p>
          </div>
          <div className="w-10 h-10 rounded-xl bg-emerald-50 dark:bg-[#1DB954]/15 border border-emerald-200/80 dark:border-[#1DB954]/30 flex items-center justify-center text-emerald-600 dark:text-[#1DB954] group-hover:bg-emerald-600 dark:group-hover:bg-[#1DB954] group-hover:text-white dark:group-hover:text-black transition-colors flex-shrink-0">
            <UserPlus className="w-4.5 h-4.5 stroke-[2.3]" />
          </div>
        </button>

        {/* Action 2: Quick Add Customer by Phone */}
        <button
          type="button"
          onClick={onOpenQuickAddCustomer}
          className="group text-right p-4 rounded-2xl bg-white dark:bg-[#181818] hover:bg-slate-50 dark:hover:bg-[#1F1F1F] border border-slate-200 dark:border-[#282828] hover:border-blue-500/50 shadow-xs transition-all flex items-center justify-between gap-3 cursor-pointer"
        >
          <div className="space-y-0.5 min-w-0">
            <div className="font-extrabold text-sm text-slate-900 dark:text-white group-hover:text-blue-600 dark:group-hover:text-blue-400 transition-colors flex items-center gap-1">
              <span className="truncate">افزودن سریع شماره</span>
              <ArrowUpRight className="w-3.5 h-3.5 opacity-0 group-hover:opacity-100 transition-opacity text-blue-600 dark:text-blue-400 flex-shrink-0" />
            </div>
            <p className="text-[11px] text-slate-500 dark:text-[#888] truncate">
              ثبت مستقیم مشتری با شماره و پیگیری
            </p>
          </div>
          <div className="w-10 h-10 rounded-xl bg-blue-50 dark:bg-blue-500/15 border border-blue-200/80 dark:border-blue-500/30 flex items-center justify-center text-blue-600 dark:text-blue-400 group-hover:bg-blue-600 dark:group-hover:bg-blue-500 group-hover:text-white dark:group-hover:text-black transition-colors flex-shrink-0">
            <PhoneCall className="w-4.5 h-4.5 stroke-[2.3]" />
          </div>
        </button>

        {/* Action 3: Add Report */}
        <button
          type="button"
          onClick={() => {
            if (onOpenAddReport) onOpenAddReport();
            else onNavigateToTab('reports');
          }}
          className="group text-right p-4 rounded-2xl bg-white dark:bg-[#181818] hover:bg-slate-50 dark:hover:bg-[#1F1F1F] border border-slate-200 dark:border-[#282828] hover:border-amber-500/50 shadow-xs transition-all flex items-center justify-between gap-3 cursor-pointer"
        >
          <div className="space-y-0.5 min-w-0">
            <div className="font-extrabold text-sm text-slate-900 dark:text-white group-hover:text-amber-600 dark:group-hover:text-amber-400 transition-colors flex items-center gap-1">
              <span className="truncate">ثبت گزارش مذاکره</span>
              <ArrowUpRight className="w-3.5 h-3.5 opacity-0 group-hover:opacity-100 transition-opacity text-amber-600 dark:text-amber-400 flex-shrink-0" />
            </div>
            <p className="text-[11px] text-slate-500 dark:text-[#888] truncate">
              ثبت مکالمه، قرارداد یا فاکتور
            </p>
          </div>
          <div className="w-10 h-10 rounded-xl bg-amber-50 dark:bg-amber-500/15 border border-amber-200/80 dark:border-amber-500/30 flex items-center justify-center text-amber-600 dark:text-amber-400 group-hover:bg-amber-600 dark:group-hover:bg-amber-500 group-hover:text-white dark:group-hover:text-black transition-colors flex-shrink-0">
            <MessageSquarePlus className="w-4.5 h-4.5 stroke-[2.3]" />
          </div>
        </button>

        {/* Action 4: Customers Directory */}
        <button
          type="button"
          onClick={() => onNavigateToTab('customers')}
          className="group text-right p-4 rounded-2xl bg-white dark:bg-[#181818] hover:bg-slate-50 dark:hover:bg-[#1F1F1F] border border-slate-200 dark:border-[#282828] hover:border-purple-500/50 shadow-xs transition-all flex items-center justify-between gap-3 cursor-pointer"
        >
          <div className="space-y-0.5 min-w-0">
            <div className="font-extrabold text-sm text-slate-900 dark:text-white group-hover:text-purple-600 dark:group-hover:text-purple-400 transition-colors flex items-center gap-1">
              <span className="truncate">لیست مشتریان</span>
              <ArrowUpRight className="w-3.5 h-3.5 opacity-0 group-hover:opacity-100 transition-opacity text-purple-600 dark:text-purple-400 flex-shrink-0" />
            </div>
            <p className="text-[11px] text-slate-500 dark:text-[#888] truncate">
              مدیریت پرونده‌ها و مهلت‌ها
            </p>
          </div>
          <div className="w-10 h-10 rounded-xl bg-purple-50 dark:bg-purple-500/15 border border-purple-200/80 dark:border-purple-500/30 flex items-center justify-center text-purple-600 dark:text-purple-400 group-hover:bg-purple-600 dark:group-hover:bg-purple-500 group-hover:text-white dark:group-hover:text-black transition-colors flex-shrink-0">
            <FolderOpen className="w-4.5 h-4.5 stroke-[2.3]" />
          </div>
        </button>
      </div>

      {/* ------------------------------------------------------------- */}
      {/* 2. PRIMARY ANALYTICAL KPI CARDS (EQUAL HEIGHT)                */}
      {/* ------------------------------------------------------------- */}
      <div className={`grid grid-cols-1 sm:grid-cols-2 ${hideExpiryForViewer ? 'lg:grid-cols-3' : 'lg:grid-cols-4'} gap-4 items-stretch`}>
        {/* Card 1: Total Contract Volume */}
        <div
          onClick={() => onNavigateToTab('analytics')}
          className="h-full flex flex-col justify-between p-5 rounded-2xl bg-white dark:bg-[#181818] hover:bg-slate-50 dark:hover:bg-[#1F1F1F] border border-slate-200 dark:border-[#282828] transition-colors cursor-pointer shadow-xs"
        >
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs text-slate-500 dark:text-[#A7A7A7] font-semibold">ارزش کل قراردادها</span>
            <div className="w-8 h-8 rounded-lg bg-emerald-50 dark:bg-[#1DB954]/15 border border-emerald-200/80 dark:border-[#1DB954]/30 flex items-center justify-center text-emerald-600 dark:text-[#1DB954] flex-shrink-0">
              <DollarSign className="w-4 h-4" />
            </div>
          </div>
          <div className="text-xl sm:text-2xl font-black text-emerald-600 dark:text-[#1DB954] font-mono tabular-nums mt-3 truncate">
            {formatToman(totalContractRevenue)}
          </div>
          <div className="text-[11px] text-slate-500 dark:text-[#A7A7A7] mt-2.5 pt-2.5 border-t border-slate-100 dark:border-[#242424] flex items-center justify-between">
            <span>مجموع فاکتورهای موفق</span>
            <span className="text-slate-900 dark:text-white font-bold tabular-nums">{toPersianDigits(contractsReportsCount)} فقره</span>
          </div>
        </div>

        {/* Card 2: Total Customers & Pipeline */}
        <div
          onClick={() => onNavigateToTab('customers')}
          className="h-full flex flex-col justify-between p-5 rounded-2xl bg-white dark:bg-[#181818] hover:bg-slate-50 dark:hover:bg-[#1F1F1F] border border-slate-200 dark:border-[#282828] transition-colors cursor-pointer shadow-xs"
        >
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs text-slate-500 dark:text-[#A7A7A7] font-semibold">کل پرونده‌های مشتریان</span>
            <div className="w-8 h-8 rounded-lg bg-slate-100 dark:bg-[#242424] border border-slate-200/80 dark:border-[#323232] flex items-center justify-center text-emerald-600 dark:text-[#1DB954] flex-shrink-0">
              <Users className="w-4 h-4" />
            </div>
          </div>
          <div className="text-2xl sm:text-3xl font-black text-slate-900 dark:text-white font-mono tabular-nums mt-3">
            {toPersianDigits(totalCustomersCount)}
          </div>
          <div className="text-[11px] text-slate-500 dark:text-[#A7A7A7] mt-2.5 pt-2.5 border-t border-slate-100 dark:border-[#242424] flex items-center justify-between">
            <span>در مرحله پیش‌نویس و پیگیری</span>
            <span className="text-emerald-600 dark:text-[#1DB954] font-bold tabular-nums">{toPersianDigits(inNegotiationCount)} پرونده</span>
          </div>
        </div>

        {/* Card 3: Expired Marketer Allocations */}
        {!hideExpiryForViewer && (
          <div
            onClick={() => onNavigateToTab('customers')}
            className={`h-full flex flex-col justify-between p-5 rounded-2xl border transition-colors cursor-pointer shadow-xs ${
              expiredCustomersCount > 0
                ? 'bg-rose-50/70 dark:bg-[#E22134]/10 border-rose-200 dark:border-[#E22134]/40 hover:bg-rose-100/60 dark:hover:bg-[#E22134]/15'
                : 'bg-white dark:bg-[#181818] border-slate-200 dark:border-[#282828] hover:bg-slate-50 dark:hover:bg-[#1F1F1F]'
            }`}
          >
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs text-slate-500 dark:text-[#A7A7A7] font-semibold">مهلت‌های منقضی شده</span>
              <div className="w-8 h-8 rounded-lg bg-rose-100 dark:bg-[#E22134]/20 flex items-center justify-center text-rose-600 dark:text-[#E22134] flex-shrink-0">
                <AlertTriangle className="w-4 h-4" />
              </div>
            </div>
            <div className="text-2xl sm:text-3xl font-black text-rose-600 dark:text-[#E22134] font-mono tabular-nums mt-3">
              {toPersianDigits(expiredCustomersCount)}
            </div>
            <div className="text-[11px] text-slate-500 dark:text-[#A7A7A7] mt-2.5 pt-2.5 border-t border-rose-200/50 dark:border-[#2A2022] truncate">
              {expiredCustomersCount > 0
                ? 'نیازمند تخصیص مجدد یا تمدید'
                : 'همه پرونده‌ها در مهلت مجاز هستند'}
            </div>
          </div>
        )}

        {/* Card 4: Average Score & Negotiation Quality */}
        <div
          onClick={() => onNavigateToTab('reports')}
          className="h-full flex flex-col justify-between p-5 rounded-2xl bg-white dark:bg-[#181818] hover:bg-slate-50 dark:hover:bg-[#1F1F1F] border border-slate-200 dark:border-[#282828] transition-colors cursor-pointer shadow-xs"
        >
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs text-slate-500 dark:text-[#A7A7A7] font-semibold">کیفیت مذاکرات ثبت‌شده</span>
            <div className="w-8 h-8 rounded-lg bg-amber-50 dark:bg-amber-500/15 border border-amber-200/80 dark:border-amber-500/30 flex items-center justify-center text-amber-600 dark:text-amber-400 flex-shrink-0">
              <Star className="w-4 h-4" />
            </div>
          </div>
          <div className="text-2xl sm:text-3xl font-black text-amber-600 dark:text-amber-400 font-mono tabular-nums mt-3 flex items-baseline gap-1.5">
            <span>{toPersianDigits(avgScore)}</span>
            <span className="text-xs text-slate-400 dark:text-[#888] font-normal">از ۱۰</span>
          </div>
          <div className="text-[11px] text-slate-500 dark:text-[#A7A7A7] mt-2.5 pt-2.5 border-t border-slate-100 dark:border-[#242424] flex items-center justify-between">
            <span>مجموع گزارشات ثبت‌شده</span>
            <span className="text-slate-900 dark:text-white font-bold tabular-nums">{toPersianDigits(totalReportsCount)} گزارش</span>
          </div>
        </div>
      </div>

      {/* ------------------------------------------------------------- */}
      {/* 3. FULL-WIDTH URGENT EXPIRING BANNER (ONLY WHEN APPLICABLE)   */}
      {/* ------------------------------------------------------------- */}
      {!hideExpiryForViewer && urgentExpiringCustomers.length > 0 && (
        <div className="p-4 sm:p-5 rounded-2xl bg-gradient-to-l from-rose-50/90 to-white dark:from-[#E22134]/12 dark:to-[#181818] border border-rose-200 dark:border-[#E22134]/35 shadow-xs space-y-3">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 font-bold text-xs text-rose-600 dark:text-[#FF5A6B]">
              <ShieldAlert className="w-4 h-4 flex-shrink-0" />
              <span>هشدار انقضای مهلت پیگیری (&lt; ۳ روز) — {toPersianDigits(urgentExpiringCustomers.length)} پرونده نیازمند اقدام فوری</span>
            </div>
            <button
              type="button"
              onClick={() => onNavigateToTab('customers')}
              className="text-[11px] font-semibold text-rose-600 dark:text-rose-400 hover:underline flex items-center gap-0.5 cursor-pointer"
            >
              <span>مشاهده لیست</span>
              <ChevronLeft className="w-3.5 h-3.5" />
            </button>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5">
            {urgentExpiringCustomers.map((c) => (
              <div
                key={c.id}
                onClick={() => onSelectCustomer(c)}
                className="p-2.5 bg-white/95 dark:bg-[#121212]/90 hover:bg-slate-50 dark:hover:bg-[#1B1B1B] rounded-xl border border-rose-200/80 dark:border-[#E22134]/30 flex items-center justify-between gap-2 text-xs transition-colors cursor-pointer"
              >
                <div className="min-w-0">
                  <div className="font-bold text-slate-900 dark:text-white truncate">
                    {c.manager_name || c.negotiator_name || c.company_name || 'بدون نام'}
                  </div>
                  <div className="text-[10px] text-slate-500 dark:text-[#A7A7A7] flex items-center gap-1 truncate mt-0.5">
                    {c.company_name && <span className="truncate">{c.company_name} ·</span>}
                    {c.assigned_marketer_name && c.assigned_marketer_name !== 'تخصیص نیافته' && (
                      <PersonnelAvatar
                        name={c.assigned_marketer_name}
                        personnelId={c.assigned_marketer_id}
                        personnelList={personnelList}
                        size="2xs"
                      />
                    )}
                    <span className="truncate">{c.assigned_marketer_name || 'نامشخص'}</span>
                  </div>
                </div>
                <span className="text-[10px] text-rose-600 dark:text-rose-400 font-mono font-bold tabular-nums whitespace-nowrap bg-rose-50 dark:bg-rose-500/15 px-2 py-0.5 rounded-md flex-shrink-0">
                  {formatTimeRemaining(c.assignment_deadline).text}
                </span>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* ------------------------------------------------------------- */}
      {/* 4. BALANCED ROW: PIPELINE (7/12) + TEAM & PERSONNEL (5/12)    */}
      {/* ------------------------------------------------------------- */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-stretch">
        {/* Sales Pipeline & Conversion Progress Card */}
        <div className="lg:col-span-7 h-full flex flex-col justify-between p-5 rounded-2xl bg-white dark:bg-[#181818] border border-slate-200 dark:border-[#282828] shadow-xs space-y-5">
          <div className="flex items-center justify-between border-b border-slate-200 dark:border-[#262626] pb-3.5 gap-2">
            <div className="flex items-center gap-2 font-bold text-sm text-slate-900 dark:text-white min-w-0">
              <Activity className="w-4 h-4 text-emerald-600 dark:text-[#1DB954] flex-shrink-0" />
              <span className="truncate">توزیع فرآیند فروش و پایپ‌لاین مشتریان</span>
            </div>
            <div className="flex items-center gap-3 flex-shrink-0">
              <span className="text-[11px] font-mono tabular-nums text-emerald-700 dark:text-[#1DB954] bg-emerald-50 dark:bg-[#1DB954]/10 border border-emerald-200/80 dark:border-[#1DB954]/25 px-2 py-0.5 rounded-lg font-bold">
                نرخ تبدیل: {toPersianDigits(conversionRate)}٪
              </span>
              <button
                type="button"
                onClick={() => onNavigateToTab('analytics')}
                className="text-xs text-emerald-600 dark:text-[#1DB954] hover:underline flex items-center gap-0.5 font-semibold cursor-pointer"
              >
                <span>تحلیل‌ها</span>
                <ChevronLeft className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>

          <div className="space-y-4">
            {/* Combined Segment Bar */}
            <div className="h-3.5 rounded-full bg-slate-100 dark:bg-[#121212] overflow-hidden flex border border-slate-200 dark:border-[#2A2A2A] p-0.5 gap-0.5">
              {statusStats.map((st, i) => {
                const pct = totalCustomersCount > 0 ? Math.round((st.count / totalCustomersCount) * 100) : 0;
                if (pct === 0) return null;
                return (
                  <div
                    key={i}
                    style={{ width: `${pct}%` }}
                    className={`${st.color} h-full rounded-sm transition-all`}
                    title={`${st.label}: ${st.count} (${pct}%)`}
                  />
                );
              })}
            </div>

            {/* Legend & Breakdown Tiles */}
            <div className={`grid grid-cols-2 ${hideExpiryForViewer ? 'sm:grid-cols-3' : 'sm:grid-cols-4'} gap-3`}>
              {statusStats.map((st, i) => {
                const pct = totalCustomersCount > 0 ? Math.round((st.count / totalCustomersCount) * 100) : 0;
                return (
                  <div key={i} className="p-3 rounded-xl bg-slate-50 dark:bg-[#121212] border border-slate-200/80 dark:border-[#242424] flex flex-col justify-between">
                    <div className="flex items-center gap-1.5 text-[11px] text-slate-500 dark:text-[#A7A7A7]">
                      <span className={`w-2 h-2 rounded-full flex-shrink-0 ${st.color}`} />
                      <span className="truncate">{st.label}</span>
                    </div>
                    <div className="mt-2 flex items-baseline justify-between font-mono tabular-nums gap-1">
                      <span className={`text-base font-extrabold ${st.text}`}>
                        {toPersianDigits(st.count)}
                      </span>
                      <span className="text-[10px] text-slate-400 dark:text-[#777]">{toPersianDigits(pct)}٪</span>
                    </div>
                    {'subBadge' in st && st.subBadge ? (
                      <div className="text-[10px] text-slate-500 dark:text-[#888] mt-1 truncate">
                        {st.subBadge}
                      </div>
                    ) : null}
                  </div>
                );
              })}
            </div>
          </div>
        </div>

        {/* Unified Team Presence & Quick Personnel Services Card */}
        <div className="lg:col-span-5 h-full flex flex-col justify-between p-5 rounded-2xl bg-white dark:bg-[#181818] border border-slate-200 dark:border-[#282828] shadow-xs space-y-4">
          <div className="flex items-center justify-between border-b border-slate-200 dark:border-[#262626] pb-3.5 gap-2">
            <div className="flex items-center gap-2 font-bold text-sm text-slate-900 dark:text-white">
              <CalendarDays className="w-4 h-4 text-emerald-600 dark:text-[#1DB954]" />
              <span>تیم فعال و امور پرسنلی</span>
            </div>
            <button
              type="button"
              onClick={() => onNavigateToTab('personal_portal', 'leave')}
              className="text-xs text-emerald-600 dark:text-[#1DB954] hover:underline font-semibold cursor-pointer"
            >
              پنل پرسنلی
            </button>
          </div>

          {/* Live Online & Active Team Strip */}
          <div className="grid grid-cols-2 gap-2.5">
            <button
              type="button"
              onClick={() => setIsOnlineModalOpen(true)}
              className="p-3 rounded-xl bg-emerald-50/70 hover:bg-emerald-50 dark:bg-[#1DB954]/10 dark:hover:bg-[#1DB954]/15 border border-emerald-200/80 dark:border-[#1DB954]/30 text-right transition-colors cursor-pointer group"
              title="مشاهده همکاران آنلاین و فعالیت فعلی آن‌ها"
            >
              <div className="flex items-center justify-between text-[11px] text-emerald-700 dark:text-[#1DB954] font-semibold">
                <span>همکاران آنلاین</span>
                <Eye className="w-3.5 h-3.5 opacity-80 group-hover:opacity-100" />
              </div>
              <div className="mt-1.5 text-lg font-black text-emerald-700 dark:text-[#1DB954] font-mono tabular-nums">
                {toPersianDigits(onlineUsers.length)} <span className="text-[11px] font-sans font-semibold">نفر</span>
              </div>
            </button>

            <div className="p-3 rounded-xl bg-slate-50 dark:bg-[#121212] border border-slate-200/80 dark:border-[#242424] text-right">
              <div className="text-[11px] text-slate-500 dark:text-[#A7A7A7] font-semibold">
                کارشناسان فعال
              </div>
              <div className="mt-1.5 text-lg font-black text-slate-900 dark:text-white font-mono tabular-nums">
                {toPersianDigits(activePersonnelCount)} <span className="text-[11px] font-sans font-semibold text-slate-500 dark:text-[#888]">نفر</span>
              </div>
            </div>
          </div>

          {/* Quick Leave & Advance Shortcuts */}
          <div className="grid grid-cols-2 gap-2.5 text-xs">
            <button
              type="button"
              onClick={() => onNavigateToTab('personal_portal', 'leave')}
              className="p-3 bg-slate-50 dark:bg-[#121212] hover:bg-slate-100 dark:hover:bg-[#1E1E1E] rounded-xl border border-slate-200 dark:border-[#282828] hover:border-blue-400/50 text-right space-y-1 transition-colors cursor-pointer"
            >
              <div className="flex items-center gap-1.5 text-blue-600 dark:text-blue-400 font-bold">
                <CalendarDays className="w-3.5 h-3.5" />
                <span>ثبت مرخصی</span>
              </div>
              <div className="text-[10px] text-slate-500 dark:text-[#888]">درخواست روزانه یا ساعتی</div>
            </button>

            <button
              type="button"
              onClick={() => onNavigateToTab('personal_portal', 'advance')}
              className="p-3 bg-slate-50 dark:bg-[#121212] hover:bg-slate-100 dark:hover:bg-[#1E1E1E] rounded-xl border border-slate-200 dark:border-[#282828] hover:border-amber-400/50 text-right space-y-1 transition-colors cursor-pointer"
            >
              <div className="flex items-center gap-1.5 text-amber-600 dark:text-amber-400 font-bold">
                <Wallet className="w-3.5 h-3.5" />
                <span>ثبت مساعده</span>
              </div>
              <div className="text-[10px] text-slate-500 dark:text-[#888]">درخواست مالی و واریزی</div>
            </button>
          </div>
        </div>
      </div>

      {/* ------------------------------------------------------------- */}
      {/* 5. BALANCED 2-COLUMN ACTIVITY ROW (EQUAL HEIGHT, ZERO GAPS)   */}
      {/* ------------------------------------------------------------- */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5 items-stretch">
        {/* Scheduled Followups */}
        <div className="h-full flex flex-col p-5 rounded-2xl bg-white dark:bg-[#181818] border border-slate-200 dark:border-[#282828] shadow-xs">
          <div className="flex items-center justify-between border-b border-slate-200 dark:border-[#262626] pb-3.5 mb-3.5 gap-2">
            <div className="flex items-center gap-2 font-bold text-sm text-slate-900 dark:text-white">
              <Calendar className="w-4 h-4 text-emerald-600 dark:text-[#1DB954]" />
              <span>موعدهای پیگیری نزدیک</span>
            </div>
            <button
              type="button"
              onClick={() => onNavigateToTab('reports')}
              className="text-xs text-emerald-600 dark:text-[#1DB954] hover:underline font-semibold cursor-pointer"
            >
              مشاهده همه
            </button>
          </div>

          {upcomingFollowups.length === 0 ? (
            <div className="flex-1 flex flex-col items-center justify-center py-8 text-center text-xs text-slate-500 dark:text-[#A7A7A7]">
              <Calendar className="w-7 h-7 text-slate-300 dark:text-[#333] mb-2" />
              <span>هیچ موعد پیگیری برنامه‌ریزی شده‌ای وجود ندارد.</span>
            </div>
          ) : (
            <div className="space-y-2.5 flex-1">
              {upcomingFollowups.map((c) => {
                const statusTheme = getStatusTheme(c.status);
                return (
                  <div
                    key={c.id}
                    onClick={() => onSelectCustomer(c)}
                    className="p-3 bg-slate-50 dark:bg-[#121212] hover:bg-slate-100 dark:hover:bg-[#1C1C1C] rounded-xl border border-slate-200/80 dark:border-[#262626] hover:border-slate-300 dark:hover:border-[#383838] flex items-center justify-between gap-3 transition-colors cursor-pointer"
                  >
                    <div className="min-w-0">
                      <div className="font-bold text-xs text-slate-900 dark:text-white truncate">
                        {c.manager_name || c.negotiator_name || c.company_name || 'بدون نام'}
                      </div>
                      <div className="text-[11px] text-slate-500 dark:text-[#A7A7A7] mt-0.5 flex items-center gap-1.5 truncate">
                        <span className="truncate">{c.company_name || '-'}</span>
                        <span>·</span>
                        {c.assigned_marketer_name && c.assigned_marketer_name !== 'تخصیص نیافته' && (
                          <PersonnelAvatar
                            name={c.assigned_marketer_name}
                            personnelId={c.assigned_marketer_id}
                            personnelList={personnelList}
                            size="2xs"
                          />
                        )}
                        <span className="truncate">{c.assigned_marketer_name || 'نامشخص'}</span>
                      </div>
                    </div>

                    <div className="flex items-center gap-2 flex-shrink-0">
                      <span
                        className={`hidden sm:inline-block text-[10px] px-2 py-0.5 rounded-md border ${statusTheme.bg} ${statusTheme.color}`}
                      >
                        {c.status}
                      </span>
                      <span className="text-[11px] text-slate-800 dark:text-white font-mono tabular-nums bg-white dark:bg-[#202020] px-2 py-1 rounded-lg border border-slate-200 dark:border-[#303030]">
                        {formatFollowupDateTime(c.next_followup_date)}
                      </span>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {/* Recent Negotiation Reports Feed */}
        <div className="h-full flex flex-col p-5 rounded-2xl bg-white dark:bg-[#181818] border border-slate-200 dark:border-[#282828] shadow-xs">
          <div className="flex items-center justify-between border-b border-slate-200 dark:border-[#262626] pb-3.5 mb-3.5 gap-2">
            <div className="flex items-center gap-2 font-bold text-sm text-slate-900 dark:text-white">
              <Clock className="w-4 h-4 text-emerald-600 dark:text-[#1DB954]" />
              <span>آخرین گزارش‌های مذاکره</span>
            </div>
            <button
              type="button"
              onClick={() => onNavigateToTab('reports')}
              className="text-xs text-emerald-600 dark:text-[#1DB954] hover:underline font-semibold cursor-pointer tabular-nums"
            >
              مشاهده همه ({toPersianDigits(totalReportsCount)})
            </button>
          </div>

          {reports.length === 0 ? (
            <div className="flex-1 flex flex-col items-center justify-center py-8 text-center text-xs text-slate-500 dark:text-[#A7A7A7]">
              <Clock className="w-7 h-7 text-slate-300 dark:text-[#333] mb-2" />
              <span>هنوز گزارش مذاکره‌ای ثبت نشده است.</span>
            </div>
          ) : (
            <div className="space-y-2.5 flex-1">
              {reports.slice(0, 5).map((r) => {
                const customer = customers.find((c) => c.id === r.customer_id);
                return (
                  <div
                    key={r.id}
                    onClick={() => {
                      if (customer) onSelectCustomer(customer);
                      else onNavigateToTab('reports');
                    }}
                    className="p-3 bg-slate-50 dark:bg-[#121212] hover:bg-slate-100 dark:hover:bg-[#1C1C1C] rounded-xl border border-slate-200/80 dark:border-[#262626] hover:border-slate-300 dark:hover:border-[#383838] text-xs space-y-1 transition-colors cursor-pointer"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-1.5 min-w-0">
                        <span className="font-bold text-slate-900 dark:text-white truncate">
                          {customer?.company_name || 'مشتری'}
                        </span>
                        <span className="inline-flex items-center gap-1 font-normal text-slate-500 dark:text-[#A7A7A7] shrink-0">
                          <PersonnelAvatar
                            name={r.negotiator_name}
                            userId={r.created_by}
                            personnelList={personnelList}
                            size="2xs"
                          />
                          <span>{r.negotiator_name}</span>
                        </span>
                      </div>
                      <span className="font-mono tabular-nums text-[11px] font-bold text-emerald-700 dark:text-[#1DB954] bg-emerald-50 dark:bg-[#1DB954]/10 px-2 py-0.5 rounded-md flex-shrink-0">
                        {toPersianDigits(r.negotiation_score || 0)}/۱۰
                      </span>
                    </div>
                    <p className="text-[11px] text-slate-600 dark:text-[#B3B3B3] line-clamp-1">
                      {r.report_text || 'بدون شرح متنی'}
                    </p>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>

      {/* Online Users Activity Modal */}
      {isOnlineModalOpen && (
        <div
          className="fixed inset-0 z-[85] flex items-center justify-center px-3 sm:px-4 pt-[calc(var(--safe-area-top)+0.5rem)] pb-[calc(var(--safe-area-bottom)+0.5rem)] bg-black/70 backdrop-blur-sm"
          onClick={() => setIsOnlineModalOpen(false)}
        >
          <div
            className="bg-white dark:bg-[#181818] border border-slate-200 dark:border-[#282828] w-full max-w-lg rounded-2xl shadow-2xl overflow-hidden max-h-[80dvh] flex flex-col text-slate-900 dark:text-white animate-in zoom-in-95 duration-150"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="p-4 bg-slate-50 dark:bg-[#121212] border-b border-slate-200 dark:border-[#282828] flex items-center justify-between gap-3">
              <div className="flex items-center gap-2.5 min-w-0">
                <div className="w-9 h-9 rounded-full bg-emerald-500/15 border border-emerald-500/30 flex items-center justify-center shrink-0">
                  <span className="w-2.5 h-2.5 rounded-full bg-emerald-500 dark:bg-[#1DB954] animate-pulse" />
                </div>
                <div className="min-w-0">
                  <h3 className="text-sm font-bold truncate">
                    افراد آنلاین و فعالیت فعلی ({toPersianDigits(onlineUsers.length)} نفر)
                  </h3>
                  <p className="text-[11px] text-slate-500 dark:text-[#A7A7A7]">
                    وضعیت زنده همکارانی که هم‌اکنون در سامانه فعال هستند
                  </p>
                </div>
              </div>
              <div className="flex items-center gap-1.5 shrink-0">
                <button
                  type="button"
                  onClick={() => refreshOnlineUsers(true)}
                  disabled={isLoadingOnline}
                  className="w-8 h-8 rounded-full bg-slate-100 hover:bg-slate-200 dark:bg-[#282828] dark:hover:bg-[#333] flex items-center justify-center text-slate-600 dark:text-[#B3B3B3] cursor-pointer"
                  title="بروزرسانی لیست"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${isLoadingOnline ? 'animate-spin' : ''}`} />
                </button>
                <button
                  type="button"
                  onClick={() => setIsOnlineModalOpen(false)}
                  className="w-8 h-8 rounded-full bg-slate-100 hover:bg-slate-200 dark:bg-[#282828] dark:hover:bg-[#333] flex items-center justify-center text-slate-600 dark:text-[#B3B3B3] cursor-pointer"
                  aria-label="بستن"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>

            <div className="p-4 overflow-y-auto space-y-2.5 flex-1">
              {isLoadingOnline && onlineUsers.length === 0 ? (
                <div className="py-10 text-center text-xs text-slate-500 dark:text-[#A7A7A7]">
                  در حال دریافت وضعیت کاربران آنلاین...
                </div>
              ) : onlineUsers.length === 0 ? (
                <div className="py-10 text-center text-xs text-slate-500 dark:text-[#A7A7A7]">
                  هم‌اکنون کاربر آنلاینی ثبت نشده است.
                </div>
              ) : (
                onlineUsers.map((u) => {
                  const roleLabel = ONLINE_ROLE_LABELS[u.role] || u.role || 'کاربر';
                  const lastSeenText =
                    u.seconds_ago <= 10
                      ? 'همین الان'
                      : `${toPersianDigits(u.seconds_ago)} ثانیه پیش`;
                  return (
                    <div
                      key={`${u.tenant_id}_${u.personnel_id || u.user_id || u.name}`}
                      className="p-3 rounded-xl bg-slate-50 dark:bg-[#121212] border border-slate-200 dark:border-[#282828] flex items-start gap-3"
                    >
                      <div className="relative shrink-0">
                        <PersonnelAvatar
                          name={u.name}
                          personnelId={u.personnel_id}
                          userId={u.user_id}
                          avatar={u.avatar}
                          personnelList={personnelList}
                          size="lg"
                        />
                        <span className="absolute -bottom-0.5 -left-0.5 w-3 h-3 rounded-full bg-emerald-500 dark:bg-[#1DB954] border-2 border-white dark:border-[#121212]" />
                      </div>
                      <div className="flex-1 min-w-0">
                        <div className="flex items-center justify-between gap-2">
                          <div className="flex items-center gap-1.5 min-w-0">
                            <span className="text-xs font-bold text-slate-900 dark:text-white truncate">
                              {u.name}
                            </span>
                            <span className="text-[10px] px-1.5 py-0.5 rounded bg-slate-200/80 dark:bg-[#242424] text-slate-600 dark:text-[#A7A7A7] shrink-0">
                              {roleLabel}
                            </span>
                          </div>
                          <span className="text-[10px] text-emerald-600 dark:text-[#1DB954] font-mono shrink-0">
                            {lastSeenText}
                          </span>
                        </div>
                        <div className="text-[11px] text-slate-600 dark:text-slate-300 mt-1">
                          {u.activity}
                        </div>
                        {u.detail && (
                          <div className="text-[10px] text-slate-500 dark:text-[#888] mt-0.5 truncate">
                            {u.detail}
                          </div>
                        )}
                      </div>
                    </div>
                  );
                })
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

export const DashboardSkeleton: React.FC = () => {
  return (
    <div className="space-y-6 animate-pulse select-none">
      {/* 1. Quick Access Skeletons */}
      <div>
        <div className="h-4 w-44 bg-slate-200 dark:bg-[#282828] rounded mb-3" />
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5">
          {[1, 2, 3, 4].map((i) => (
            <div
              key={i}
              className="p-4.5 rounded-2xl bg-white dark:bg-[#181818] border border-slate-200 dark:border-[#282828] flex items-center justify-between shadow-sm"
            >
              <div className="space-y-2">
                <div className="h-4 w-28 bg-slate-200 dark:bg-[#282828] rounded" />
                <div className="h-3 w-36 bg-slate-100 dark:bg-[#222222] rounded" />
              </div>
              <div className="w-11 h-11 rounded-xl bg-slate-200 dark:bg-[#282828]" />
            </div>
          ))}
        </div>
      </div>

      {/* 2. Analytical KPI Skeletons */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        {[1, 2, 3, 4].map((i) => (
          <div key={i} className="p-5 rounded-2xl bg-white dark:bg-[#181818] border border-slate-200 dark:border-[#282828] space-y-3 shadow-sm">
            <div className="flex items-center justify-between">
              <div className="h-3 w-24 bg-slate-200 dark:bg-[#282828] rounded" />
              <div className="w-8 h-8 rounded-lg bg-slate-200 dark:bg-[#282828]" />
            </div>
            <div className="h-7 w-32 bg-slate-200 dark:bg-[#282828] rounded" />
            <div className="h-3 w-40 bg-slate-100 dark:bg-[#222222] rounded" />
          </div>
        ))}
      </div>

      {/* 3. Pipeline Progress Bar Skeleton */}
      <div className="p-5 rounded-2xl bg-white dark:bg-[#181818] border border-slate-200 dark:border-[#282828] space-y-3 shadow-sm">
        <div className="flex items-center justify-between">
          <div className="h-4 w-48 bg-slate-200 dark:bg-[#282828] rounded" />
          <div className="h-3 w-20 bg-slate-200 dark:bg-[#282828] rounded" />
        </div>
        <div className="h-3.5 w-full bg-slate-200 dark:bg-[#282828] rounded-full" />
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 pt-2">
          {[1, 2, 3, 4].map((i) => (
            <div key={i} className="h-4 bg-slate-100 dark:bg-[#222222] rounded" />
          ))}
        </div>
      </div>

      {/* 4. Feeds and Urgent Followups Skeletons */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        {[1, 2].map((i) => (
          <div key={i} className="p-5 rounded-2xl bg-white dark:bg-[#181818] border border-slate-200 dark:border-[#282828] space-y-3 shadow-sm">
            <div className="h-4 w-36 bg-slate-200 dark:bg-[#282828] rounded" />
            <div className="space-y-2.5">
              {[1, 2, 3].map((j) => (
                <div key={j} className="h-16 bg-slate-100 dark:bg-[#202020] rounded-xl" />
              ))}
            </div>
          </div>
        ))}
      </div>
    </div>
  );
};
