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

  return (
    <div className="space-y-6">
      {/* ------------------------------------------------------------- */}
      {/* 1. TOP 4 QUICK ACCESS ACTION BLOCKS                           */}
      {/* ------------------------------------------------------------- */}
      <div>
        <div className="text-xs font-bold text-slate-500 dark:text-[#A7A7A7] mb-3 flex items-center gap-1.5">
          <Sparkles className="w-3.5 h-3.5 text-emerald-600 dark:text-[#1DB954]" />
          <span>دسترسی سریع و اقدامات فوری</span>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5">
          {/* Action 1: Add New Customer */}
          <button
            onClick={onOpenNewCustomer}
            className="group text-right p-4.5 rounded-2xl bg-white dark:bg-gradient-to-br dark:from-[#181818] dark:to-[#141414] hover:bg-slate-50 dark:hover:from-[#222222] dark:hover:to-[#1a1a1a] border border-slate-200 dark:border-[#282828] hover:border-emerald-500/50 dark:hover:border-[#1DB954]/50 shadow-sm dark:shadow-lg hover:shadow-emerald-500/10 dark:hover:shadow-[#1DB954]/10 transition-all hover:scale-[1.02] flex items-center justify-between"
          >
            <div className="space-y-1">
              <div className="font-extrabold text-sm text-slate-900 dark:text-white group-hover:text-emerald-600 dark:group-hover:text-[#1DB954] transition-colors flex items-center gap-1.5">
                <span>افزودن مشتری جدید</span>
                <ArrowUpRight className="w-3.5 h-3.5 opacity-0 group-hover:opacity-100 transition-opacity text-emerald-600 dark:text-[#1DB954]" />
              </div>
              <p className="text-[11px] text-slate-500 dark:text-[#888] group-hover:text-slate-700 dark:group-hover:text-[#B3B3B3] transition-colors">
                ثبت پرونده و شماره‌های مدیریت
              </p>
            </div>
            <div className="w-11 h-11 rounded-xl bg-emerald-50 dark:bg-[#1DB954]/15 border border-emerald-200 dark:border-[#1DB954]/30 flex items-center justify-center text-emerald-600 dark:text-[#1DB954] group-hover:bg-emerald-600 dark:group-hover:bg-[#1DB954] group-hover:text-white dark:group-hover:text-black transition-all flex-shrink-0">
              <UserPlus className="w-5 h-5 stroke-[2.5]" />
            </div>
          </button>

          {/* Action 2: Quick Add Customer by Phone */}
          <button
            onClick={onOpenQuickAddCustomer}
            className="group text-right p-4.5 rounded-2xl bg-white dark:bg-gradient-to-br dark:from-[#181818] dark:to-[#141414] hover:bg-slate-50 dark:hover:from-[#222222] dark:hover:to-[#1a1a1a] border border-slate-200 dark:border-[#282828] hover:border-blue-500/50 shadow-sm dark:shadow-lg hover:shadow-blue-500/10 transition-all hover:scale-[1.02] flex items-center justify-between cursor-pointer"
          >
            <div className="space-y-1">
              <div className="font-extrabold text-sm text-slate-900 dark:text-white group-hover:text-blue-600 dark:group-hover:text-blue-400 transition-colors flex items-center gap-1.5">
                <span>افزودن سریع شماره</span>
                <ArrowUpRight className="w-3.5 h-3.5 opacity-0 group-hover:opacity-100 transition-opacity text-blue-600 dark:text-blue-400" />
              </div>
              <p className="text-[11px] text-slate-500 dark:text-[#888] group-hover:text-slate-700 dark:group-hover:text-[#B3B3B3] transition-colors">
                ثبت مستقیم مشتری با شماره و موعد پیگیری
              </p>
            </div>
            <div className="w-11 h-11 rounded-xl bg-blue-50 dark:bg-blue-500/15 border border-blue-200 dark:border-blue-500/30 flex items-center justify-center text-blue-600 dark:text-blue-400 group-hover:bg-blue-600 dark:group-hover:bg-blue-500 group-hover:text-white dark:group-hover:text-black transition-all flex-shrink-0">
              <PhoneCall className="w-5 h-5 stroke-[2.5]" />
            </div>
          </button>

          {/* Action 3: Add Report */}
          <button
            onClick={() => {
              if (onOpenAddReport) onOpenAddReport();
              else onNavigateToTab('reports');
            }}
            className="group text-right p-4.5 rounded-2xl bg-white dark:bg-gradient-to-br dark:from-[#181818] dark:to-[#141414] hover:bg-slate-50 dark:hover:from-[#222222] dark:hover:to-[#1a1a1a] border border-slate-200 dark:border-[#282828] hover:border-amber-500/50 shadow-sm dark:shadow-lg hover:shadow-amber-500/10 transition-all hover:scale-[1.02] flex items-center justify-between"
          >
            <div className="space-y-1">
              <div className="font-extrabold text-sm text-slate-900 dark:text-white group-hover:text-amber-600 dark:group-hover:text-amber-400 transition-colors flex items-center gap-1.5">
                <span>ثبت گزارش مذاکره</span>
                <ArrowUpRight className="w-3.5 h-3.5 opacity-0 group-hover:opacity-100 transition-opacity text-amber-600 dark:text-amber-400" />
              </div>
              <p className="text-[11px] text-slate-500 dark:text-[#888] group-hover:text-slate-700 dark:group-hover:text-[#B3B3B3] transition-colors">
                ثبت مکالمه، قرارداد یا فاکتور
              </p>
            </div>
            <div className="w-11 h-11 rounded-xl bg-amber-50 dark:bg-amber-500/15 border border-amber-200 dark:border-amber-500/30 flex items-center justify-center text-amber-600 dark:text-amber-400 group-hover:bg-amber-600 dark:group-hover:bg-amber-500 group-hover:text-white dark:group-hover:text-black transition-all flex-shrink-0">
              <MessageSquarePlus className="w-5 h-5 stroke-[2.5]" />
            </div>
          </button>

          {/* Action 4: Customers Directory */}
          <button
            onClick={() => onNavigateToTab('customers')}
            className="group text-right p-4.5 rounded-2xl bg-white dark:bg-gradient-to-br dark:from-[#181818] dark:to-[#141414] hover:bg-slate-50 dark:hover:from-[#222222] dark:hover:to-[#1a1a1a] border border-slate-200 dark:border-[#282828] hover:border-purple-500/50 shadow-sm dark:shadow-lg hover:shadow-purple-500/10 transition-all hover:scale-[1.02] flex items-center justify-between"
          >
            <div className="space-y-1">
              <div className="font-extrabold text-sm text-slate-900 dark:text-white group-hover:text-purple-600 dark:group-hover:text-purple-400 transition-colors flex items-center gap-1.5">
                <span>لیست مشتریان</span>
                <ArrowUpRight className="w-3.5 h-3.5 opacity-0 group-hover:opacity-100 transition-opacity text-purple-600 dark:text-purple-400" />
              </div>
              <p className="text-[11px] text-slate-500 dark:text-[#888] group-hover:text-slate-700 dark:group-hover:text-[#B3B3B3] transition-colors">
                مدیریت پرونده‌ها و مهلت‌ها
              </p>
            </div>
            <div className="w-11 h-11 rounded-xl bg-purple-50 dark:bg-purple-500/15 border border-purple-200 dark:border-purple-500/30 flex items-center justify-center text-purple-600 dark:text-purple-400 group-hover:bg-purple-600 dark:group-hover:bg-purple-500 group-hover:text-white dark:group-hover:text-black transition-all flex-shrink-0">
              <FolderOpen className="w-5 h-5 stroke-[2.5]" />
            </div>
          </button>
        </div>
      </div>

      {/* ------------------------------------------------------------- */}
      {/* 2. PRIMARY ANALYTICAL KPI CARDS                              */}
      {/* ------------------------------------------------------------- */}
      <div className={`grid grid-cols-1 sm:grid-cols-2 ${hideExpiryForViewer ? 'lg:grid-cols-3' : 'lg:grid-cols-4'} gap-4`}>
        {/* Card 1: Total Contract Volume */}
        <div
          onClick={() => onNavigateToTab('analytics')}
          className="p-5 rounded-2xl bg-white dark:bg-[#181818] hover:bg-slate-50 dark:hover:bg-[#202020] border border-slate-200 dark:border-[#282828] transition-all group cursor-pointer shadow-sm"
        >
          <div className="flex items-center justify-between">
            <span className="text-xs text-slate-500 dark:text-[#A7A7A7] font-semibold">ارزش کل قراردادها</span>
            <div className="w-8 h-8 rounded-lg bg-emerald-50 dark:bg-[#1DB954]/15 border border-emerald-200 dark:border-[#1DB954]/30 flex items-center justify-center text-emerald-600 dark:text-[#1DB954]">
              <DollarSign className="w-4 h-4" />
            </div>
          </div>
          <div className="text-2xl font-black text-emerald-600 dark:text-[#1DB954] font-mono mt-3">
            {formatToman(totalContractRevenue)}
          </div>
          <div className="text-[11px] text-slate-500 dark:text-[#A7A7A7] mt-2 flex items-center justify-between">
            <span>مجموع فاکتورهای موفق</span>
            <span className="text-slate-900 dark:text-white font-bold">{toPersianDigits(contractsReportsCount)} فقره</span>
          </div>
        </div>

        {/* Card 2: Total Customers & Pipeline */}
        <div
          onClick={() => onNavigateToTab('customers')}
          className="p-5 rounded-2xl bg-white dark:bg-[#181818] hover:bg-slate-50 dark:hover:bg-[#202020] border border-slate-200 dark:border-[#282828] transition-all group cursor-pointer shadow-sm"
        >
          <div className="flex items-center justify-between">
            <span className="text-xs text-slate-500 dark:text-[#A7A7A7] font-semibold">کل پرونده‌های مشتریان</span>
            <div className="w-8 h-8 rounded-lg bg-slate-100 dark:bg-[#282828] flex items-center justify-center text-slate-800 dark:text-white">
              <Users className="w-4 h-4 text-emerald-600 dark:text-[#1DB954]" />
            </div>
          </div>
          <div className="text-3xl font-black text-slate-900 dark:text-white font-mono mt-3">
            {toPersianDigits(totalCustomersCount)}
          </div>
          <div className="text-[11px] text-slate-500 dark:text-[#A7A7A7] mt-2 flex items-center gap-1">
            <span className="text-emerald-600 dark:text-[#1DB954] font-bold">{toPersianDigits(inNegotiationCount)}</span>
            <span>مشتری در مرحله پیش‌نویس/پیگیری</span>
          </div>
        </div>

        {/* Card 3: Expired Marketer Allocations */}
        {!hideExpiryForViewer && (
          <div
            onClick={() => onNavigateToTab('customers')}
            className={`p-5 rounded-2xl border transition-all group cursor-pointer shadow-sm ${
              expiredCustomersCount > 0
                ? 'bg-rose-50 dark:bg-[#E22134]/10 border-rose-200 dark:border-[#E22134]/40 hover:bg-rose-100/60 dark:hover:bg-[#E22134]/15'
                : 'bg-white dark:bg-[#181818] border-slate-200 dark:border-[#282828] hover:bg-slate-50 dark:hover:bg-[#202020]'
            }`}
          >
            <div className="flex items-center justify-between">
              <span className="text-xs text-slate-500 dark:text-[#A7A7A7] font-semibold">مهلت‌های منقضی شده</span>
              <div className="w-8 h-8 rounded-lg bg-rose-100 dark:bg-[#E22134]/20 flex items-center justify-center text-rose-600 dark:text-[#E22134]">
                <AlertTriangle className="w-4 h-4" />
              </div>
            </div>
            <div className="text-3xl font-black text-rose-600 dark:text-[#E22134] font-mono mt-3">
              {toPersianDigits(expiredCustomersCount)}
            </div>
            <div className="text-[11px] text-slate-500 dark:text-[#A7A7A7] mt-2">
              {expiredCustomers.length > 0
                ? 'نیازمند تخصیص مجدد به بازاریاب دیگر'
                : 'همه پرونده‌ها در مهلت قانونی هستند'}
            </div>
          </div>
        )}

        {/* Card 4: Average Score & Negotiation Quality */}
        <div
          onClick={() => onNavigateToTab('reports')}
          className="p-5 rounded-2xl bg-white dark:bg-[#181818] hover:bg-slate-50 dark:hover:bg-[#202020] border border-slate-200 dark:border-[#282828] transition-all group cursor-pointer shadow-sm"
        >
          <div className="flex items-center justify-between">
            <span className="text-xs text-slate-500 dark:text-[#A7A7A7] font-semibold">کیفیت مذاکرات ثبت‌شده</span>
            <div className="w-8 h-8 rounded-lg bg-amber-50 dark:bg-amber-500/15 border border-amber-200 dark:border-amber-500/30 flex items-center justify-center text-amber-600 dark:text-amber-400">
              <Star className="w-4 h-4" />
            </div>
          </div>
          <div className="text-3xl font-black text-amber-600 dark:text-amber-400 font-mono mt-3 flex items-baseline gap-1">
            <span>{toPersianDigits(avgScore)}</span>
            <span className="text-xs text-slate-400 dark:text-[#888] font-normal">از ۱۰</span>
          </div>
          <div className="text-[11px] text-slate-500 dark:text-[#A7A7A7] mt-2">
            بر اساس {toPersianDigits(totalReportsCount)} گزارش مذاکره و تماس
          </div>
        </div>
      </div>

      {/* ------------------------------------------------------------- */}
      {/* 3. MAIN DASHBOARD CONTENT GRID (2 COLUMNS)                    */}
      {/* ------------------------------------------------------------- */}
      {/* 3. MAIN DASHBOARD CONTENT GRID (2 COLUMNS)                    */}
      {/* ------------------------------------------------------------- */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        {/* Left Column (2/3 width): Pipeline Breakdown & Urgent Followups */}
        <div className="lg:col-span-2 space-y-6">
          {/* Sales Pipeline & Conversion Progress Card */}
          <div className="p-5 sm:p-6 rounded-2xl bg-white dark:bg-[#181818] border border-slate-200 dark:border-[#282828] space-y-4 shadow-sm">
            <div className="flex items-center justify-between border-b border-slate-200 dark:border-[#282828] pb-3">
              <div className="flex items-center gap-2 font-bold text-sm text-slate-900 dark:text-white">
                <Activity className="w-4 h-4 text-emerald-600 dark:text-[#1DB954]" />
                <span>وضعیت توزیع فرآیند فروش و پایپ‌لاین مشتریان</span>
              </div>
              <button
                onClick={() => onNavigateToTab('analytics')}
                className="text-xs text-emerald-600 dark:text-[#1DB954] hover:underline flex items-center gap-1 font-semibold"
              >
                <span>مشاهده تحلیل‌ها</span>
                <ChevronLeft className="w-3.5 h-3.5" />
              </button>
            </div>

            {/* Combined Segment Bar */}
            <div className="space-y-2">
              <div className="h-3.5 rounded-full bg-slate-100 dark:bg-[#121212] overflow-hidden flex border border-slate-200 dark:border-[#2c2c2c] p-0.5 gap-0.5">
                {statusStats.map((st, i) => {
                  const pct = Math.round((st.count / totalCustomersCount) * 100);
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

              {/* Legend & Breakdown Items */}
              <div className={`grid grid-cols-2 ${hideExpiryForViewer ? 'sm:grid-cols-3' : 'sm:grid-cols-4'} gap-3 pt-2`}>
                {statusStats.map((st, i) => {
                  const pct = Math.round((st.count / totalCustomersCount) * 100);
                  return (
                    <div key={i} className="p-2.5 rounded-xl bg-slate-50 dark:bg-[#121212] border border-slate-200 dark:border-[#222]">
                      <div className="flex items-center gap-1.5 text-[11px] text-slate-500 dark:text-[#A7A7A7]">
                        <span className={`w-2 h-2 rounded-full ${st.color}`} />
                        <span className="truncate">{st.label}</span>
                      </div>
                      <div className="mt-1 flex items-baseline justify-between font-mono gap-1">
                        <span className={`text-sm font-bold ${st.text}`}>
                          {toPersianDigits(st.count)}
                          {'subBadge' in st && st.subBadge ? (
                            <span className="text-[10px] font-normal text-slate-500 dark:text-[#A7A7A7] mr-1">
                              ({st.subBadge})
                            </span>
                          ) : null}
                        </span>
                        <span className="text-[10px] text-slate-400 dark:text-[#777]">({toPersianDigits(pct)}٪)</span>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          </div>

          {/* Urgent Scheduled Followups Section */}
          <div className="p-5 sm:p-6 rounded-2xl bg-white dark:bg-[#181818] border border-slate-200 dark:border-[#282828] space-y-4 shadow-sm">
            <div className="flex items-center justify-between border-b border-slate-200 dark:border-[#282828] pb-3">
              <div className="flex items-center gap-2 font-bold text-sm text-slate-900 dark:text-white">
                <Calendar className="w-4 h-4 text-emerald-600 dark:text-[#1DB954]" />
                <span>موعدهای پیگیری نزدیک و برنامه‌ریزی شده</span>
              </div>
              <button
                onClick={() => onNavigateToTab('reports')}
                className="text-xs text-emerald-600 dark:text-[#1DB954] hover:underline"
              >
                مشاهده همه
              </button>
            </div>

            {upcomingFollowups.length === 0 ? (
              <div className="p-6 text-center text-xs text-slate-500 dark:text-[#A7A7A7]">
                هیچ موعد پیگیری برنامه‌ریزی شده‌ای وجود ندارد.
              </div>
            ) : (
              <div className="space-y-2.5">
                {upcomingFollowups.map((c) => {
                  const statusTheme = getStatusTheme(c.status);
                  return (
                    <div
                      key={c.id}
                      onClick={() => onSelectCustomer(c)}
                      className="p-3 bg-slate-50 dark:bg-[#121212] hover:bg-slate-100 dark:hover:bg-[#1a1a1a] rounded-xl border border-slate-200 dark:border-[#282828] hover:border-slate-300 dark:hover:border-[#383838] flex items-center justify-between gap-3 transition-colors cursor-pointer"
                    >
                      <div className="min-w-0">
                        <div className="font-bold text-xs text-slate-900 dark:text-white truncate">
                          {c.manager_name || c.negotiator_name || c.company_name || 'بدون نام'}
                        </div>
                        <div className="text-[11px] text-slate-500 dark:text-[#A7A7A7] mt-0.5">
                          کسب‌وکار: {c.company_name || '-'} · کارشناس: {c.assigned_marketer_name || 'نامشخص'} · {c.city || c.province || 'تهران'}
                        </div>
                      </div>

                      <div className="flex items-center gap-2.5 flex-shrink-0">
                        <span
                          className={`text-[10px] px-2 py-0.5 rounded-full border ${statusTheme.bg} ${statusTheme.color}`}
                        >
                          {c.status}
                        </span>
                        <span className="text-xs text-slate-800 dark:text-white font-mono bg-slate-200/80 dark:bg-[#222] px-2.5 py-1 rounded-lg border border-slate-300 dark:border-[#333]">
                          {formatFollowupDateTime(c.next_followup_date)}
                        </span>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          {/* Recent Activity Feed */}
          <div className="p-5 sm:p-6 rounded-2xl bg-white dark:bg-[#181818] border border-slate-200 dark:border-[#282828] space-y-4 shadow-sm">
            <div className="flex items-center justify-between border-b border-slate-200 dark:border-[#282828] pb-3">
              <div className="flex items-center gap-2 font-bold text-sm text-slate-900 dark:text-white">
                <Clock className="w-4 h-4 text-emerald-600 dark:text-[#1DB954]" />
                <span>آخرین گزارش‌های مذاکره ثبت شده</span>
              </div>
              <button
                onClick={() => onNavigateToTab('reports')}
                className="text-xs text-emerald-600 dark:text-[#1DB954] hover:underline"
              >
                مشاهده همه ({toPersianDigits(totalReportsCount)})
              </button>
            </div>

            <div className="space-y-2">
              {reports.slice(0, 4).map((r) => {
                const customer = customers.find((c) => c.id === r.customer_id);
                return (
                  <div
                    key={r.id}
                    className="p-3 bg-slate-50 dark:bg-[#121212] rounded-xl border border-slate-200 dark:border-[#222] text-xs space-y-1.5"
                  >
                    <div className="flex items-center justify-between text-slate-500 dark:text-[#A7A7A7]">
                      <span className="font-bold text-slate-900 dark:text-white">
                        {customer?.company_name || 'مشتری'} (توسط {r.negotiator_name})
                      </span>
                      <span className="font-mono text-[11px] text-emerald-600 dark:text-[#1DB954]">
                        امتیاز: {toPersianDigits(r.negotiation_score || 0)}/۱۰
                      </span>
                    </div>
                    <p className="text-slate-600 dark:text-[#B3B3B3] line-clamp-1">{r.report_text}</p>
                  </div>
                );
              })}
            </div>
          </div>
        </div>

        {/* Right Column (1/3 width): Urgent Alerts & Personnel Actions */}
        <div className="space-y-6">
          {/* Urgent Expiring Warning Block */}
          {!hideExpiryForViewer && urgentExpiringCustomers.length > 0 && (
            <div className="p-5 rounded-2xl bg-gradient-to-br from-rose-50 to-white dark:from-[#E22134]/15 dark:to-[#181818] border border-rose-200 dark:border-[#E22134]/40 space-y-3 shadow-sm">
              <div className="flex items-center gap-2 font-bold text-xs text-rose-600 dark:text-[#E22134]">
                <ShieldAlert className="w-4 h-4" />
                <span>هشدار انقضای مهلت پیگیری (&lt; ۳ روز)</span>
              </div>

              <div className="space-y-2">
                {urgentExpiringCustomers.map((c) => (
                  <div
                    key={c.id}
                    onClick={() => onSelectCustomer(c)}
                    className="p-2.5 bg-white/90 dark:bg-[#121212]/90 hover:bg-slate-50 dark:hover:bg-[#181818] rounded-xl border border-rose-200 dark:border-[#E22134]/30 flex items-center justify-between text-xs transition-colors cursor-pointer"
                  >
                    <div className="truncate">
                      <div className="font-bold text-slate-900 dark:text-white truncate">
                        {c.manager_name || c.negotiator_name || c.company_name || 'بدون نام'}
                      </div>
                      <div className="text-[10px] text-slate-500 dark:text-[#A7A7A7]">
                        {c.company_name ? `${c.company_name} · ` : ''}{c.assigned_marketer_name || 'نامشخص'}
                      </div>
                    </div>
                    <span className="text-[10px] text-rose-600 dark:text-rose-400 font-mono font-bold whitespace-nowrap mr-2">
                      {formatTimeRemaining(c.assignment_deadline).text}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Quick Personnel Services Card */}
          <div className="p-5 rounded-2xl bg-white dark:bg-[#181818] border border-slate-200 dark:border-[#282828] space-y-4 shadow-sm">
            <div className="flex items-center justify-between border-b border-slate-200 dark:border-[#282828] pb-3">
              <div className="flex items-center gap-2 font-bold text-xs text-slate-900 dark:text-white">
                <CalendarDays className="w-4 h-4 text-emerald-600 dark:text-[#1DB954]" />
                <span>امور پرسنلی و درخواست‌ها</span>
              </div>
              <button
                onClick={() => onNavigateToTab('personal_portal', 'leave')}
                className="text-[11px] text-emerald-600 dark:text-[#1DB954] hover:underline"
              >
                پنل پرسنلی
              </button>
            </div>

            <p className="text-[11px] text-slate-500 dark:text-[#A7A7A7] leading-relaxed">
              ثبت مستقیم مرخصی ساعتی و روزانه یا درخواست مساعده مالی با محاسبه خودکار و تاییدیه سریع مدیریت.
            </p>

            <div className="grid grid-cols-2 gap-2 text-xs">
              <button
                onClick={() => onNavigateToTab('personal_portal', 'leave')}
                className="p-3 bg-slate-50 dark:bg-[#121212] hover:bg-slate-100 dark:hover:bg-[#1c1c1c] rounded-xl border border-slate-200 dark:border-[#282828] text-right space-y-1 transition-colors"
              >
                <div className="flex items-center gap-1.5 text-blue-600 dark:text-blue-400 font-bold">
                  <CalendarDays className="w-3.5 h-3.5" />
                  <span>ثبت مرخصی</span>
                </div>
                <div className="text-[10px] text-slate-400 dark:text-[#777]">روزانه و ساعتی</div>
              </button>

              <button
                onClick={() => onNavigateToTab('personal_portal', 'advance')}
                className="p-3 bg-slate-50 dark:bg-[#121212] hover:bg-slate-100 dark:hover:bg-[#1c1c1c] rounded-xl border border-slate-200 dark:border-[#282828] text-right space-y-1 transition-colors"
              >
                <div className="flex items-center gap-1.5 text-amber-600 dark:text-amber-400 font-bold">
                  <Wallet className="w-3.5 h-3.5" />
                  <span>ثبت مساعده</span>
                </div>
                <div className="text-[10px] text-slate-400 dark:text-[#777]">حقوق و واریزی</div>
              </button>
            </div>
          </div>

          {/* System & Cloud Status */}
          <div className="p-5 rounded-2xl bg-white dark:bg-[#181818] border border-slate-200 dark:border-[#282828] space-y-3 text-xs shadow-sm">
            <div className="flex items-center justify-between">
              <span className="font-bold text-slate-900 dark:text-white">وضعیت ارتباط و همگام‌سازی</span>
              <span className="inline-flex items-center gap-1 text-[11px] text-emerald-600 dark:text-[#1DB954] font-bold">
                <span className="w-2 h-2 rounded-full bg-emerald-500 dark:bg-[#1DB954] animate-pulse" />
                <span>برخط و پایدار</span>
              </span>
            </div>

            <div className="p-3 rounded-xl bg-slate-50 dark:bg-[#121212] border border-slate-200 dark:border-[#222] text-[11px] text-slate-500 dark:text-[#888] space-y-1.5">
              <button
                type="button"
                onClick={() => setIsOnlineModalOpen(true)}
                className="w-full flex items-center justify-between py-1.5 px-2 -mx-2 rounded-lg hover:bg-emerald-500/10 transition-colors cursor-pointer group"
                title="برای مشاهده کاربران آنلاین و فعالیت فعلی آن‌ها کلیک کنید"
              >
                <span className="flex items-center gap-1.5 text-slate-700 dark:text-slate-200 font-semibold group-hover:text-emerald-600 dark:group-hover:text-[#1DB954]">
                  <span className="w-2 h-2 rounded-full bg-emerald-500 dark:bg-[#1DB954] animate-pulse" />
                  <span>افراد آنلاین الان:</span>
                </span>
                <span className="inline-flex items-center gap-1 text-emerald-600 dark:text-[#1DB954] font-bold">
                  <span>{toPersianDigits(onlineUsers.length)} نفر</span>
                  <Eye className="w-3.5 h-3.5 opacity-80" />
                </span>
              </button>
              <div className="flex justify-between pt-1 border-t border-slate-200/70 dark:border-[#222]">
                <span>تعداد کارشناسان فعال:</span>
                <span className="text-slate-900 dark:text-white font-bold">{toPersianDigits(activePersonnelCount)} نفر</span>
              </div>
              <div className="flex justify-between">
                <span>کل پرونده‌های مشتریان:</span>
                <span className="text-slate-900 dark:text-white font-bold">{toPersianDigits(totalCustomersCount)} پرونده</span>
              </div>
              <div className="flex justify-between">
                <span>کل گزارشات ثبت‌شده:</span>
                <span className="text-emerald-600 dark:text-[#1DB954] font-bold">{toPersianDigits(totalReportsCount)} گزارش</span>
              </div>
            </div>
          </div>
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
                        {u.avatar ? (
                          <img
                            src={u.avatar}
                            alt={u.name}
                            className="w-10 h-10 rounded-full object-cover border border-slate-200 dark:border-[#333]"
                          />
                        ) : (
                          <div className="w-10 h-10 rounded-full bg-emerald-500/15 border border-emerald-500/30 flex items-center justify-center text-emerald-700 dark:text-[#1DB954] font-bold text-sm">
                            {(u.name || 'ک').charAt(0)}
                          </div>
                        )}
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
