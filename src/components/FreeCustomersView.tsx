import React, { useState, useMemo, useEffect } from 'react';
import {
  Unlock,
  Search,
  Filter,
  Building,
  Phone,
  User,
  Calendar,
  Clock,
  CheckCircle2,
  AlertTriangle,
  ChevronDown,
  ChevronUp,
  MessageSquareText,
  Star,
  Sparkles,
  Layers,
  LayoutGrid,
  Table as TableIcon,
  Copy,
  ExternalLink,
  ShieldAlert,
  ArrowRight,
  TrendingUp,
  RefreshCw,
  Settings,
  HelpCircle,
  FileCheck,
  Send,
  X,
  Lock,
} from 'lucide-react';
import { Customer, CustomerReport, Personnel, AuthUser } from '../types';
import { fetchProjectSettings, updateProjectSettings, fetchFreeCustomers, fetchCustomersPaginated } from '../api';
import { toPersianDigits, formatPersianDate, formatPersianDateTime, formatStatusLabel, getStatusBadgeClass, matchPersonnelToCustomer, isCustomerNeverExpiring, sanitizeDigits, handleNumericFocus } from '../utils';
import { IRAN_PROVINCES } from '../data/iranProvincesCities';
import { PaginationControl } from './PaginationControl';
import { PersonnelAvatar } from './PersonnelAvatar';

interface FreeCustomersViewProps {
  customers: Customer[];
  reports: CustomerReport[];
  personnelList: Personnel[];
  currentPersonnel: Personnel | null;
  currentUser: AuthUser | null;
  isAdmin: boolean;
  onClaimCustomer: (customerId: string, durationDays: number) => Promise<boolean>;
  onSelectCustomer: (customer: Customer) => void;
  showToast: (msg: string, type?: 'success' | 'error' | 'info') => void;
  activeTenantId?: string;
}

export const FreeCustomersView: React.FC<FreeCustomersViewProps> = ({
  customers,
  reports,
  personnelList,
  currentPersonnel,
  currentUser,
  isAdmin,
  onClaimCustomer,
  onSelectCustomer,
  showToast,
  activeTenantId,
}) => {
  // Configurable claim limit (default 20, synced with Directus project_settings)
  const [claimLimit, setClaimLimit] = useState<number>(() => {
    const saved = localStorage.getItem('alphadesk_free_pool_limit');
    return saved ? parseInt(saved, 10) : 20;
  });
  const [isEditingLimit, setIsEditingLimit] = useState(false);
  const [tempLimit, setTempLimit] = useState(claimLimit);

  // Dedicated Free Customers Pool state (fetched directly for maximum speed and full organization scope)
  const [dedicatedFreeCustomers, setDedicatedFreeCustomers] = useState<Customer[]>([]);
  const [isLoadingPool, setIsLoadingPool] = useState(false);

  // Search & Filter States
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedProvince, setSelectedProvince] = useState('');
  const [selectedPrevMarketer, setSelectedPrevMarketer] = useState('');
  const [selectedStatus, setSelectedStatus] = useState('');
  const [sortBy, setSortBy] = useState<'recent_expired' | 'score' | 'reports_count'>('recent_expired');
  const [viewMode, setViewMode] = useState<'grid' | 'table'>('grid');

  // Server-side pagination state
  const [currentPage, setCurrentPage] = useState<number>(1);
  const [pageSize, setPageSize] = useState<number>(25);
  const [totalCount, setTotalCount] = useState<number>(0);
  const [totalPages, setTotalPages] = useState<number>(1);

  const loadPool = async (silent = false) => {
    if (!silent) setIsLoadingPool(true);
    try {
      const res = await fetchCustomersPaginated({
        free_only: true,
        page: currentPage,
        limit: pageSize,
        search: searchQuery.trim(),
      });
      setDedicatedFreeCustomers(res.data);
      setTotalCount(res.meta.filter_count);
      setTotalPages(res.meta.total_pages);
    } catch (err) {
      console.warn('Failed to load free customers pool:', err);
    } finally {
      if (!silent) setIsLoadingPool(false);
    }
  };

  const loadPoolRef = React.useRef(loadPool);
  loadPoolRef.current = loadPool;

  useEffect(() => {
    setCurrentPage(1);
  }, [activeTenantId]);

  useEffect(() => {
    loadPool(false);
  }, [currentPage, searchQuery, activeTenantId]);

  useEffect(() => {
    fetchProjectSettings()
      .then((settings) => {
        if (settings && settings.free_customers_claim_limit) {
          setClaimLimit(settings.free_customers_claim_limit);
        }
      })
      .catch(() => {});
  }, []);

  // Listen to customer claimed or deleted events to immediately remove them from the pool
  useEffect(() => {
    const handleClaimed = (e: any) => {
      const id = e.detail?.id;
      if (!id) return;
      setDedicatedFreeCustomers((prev) => prev.filter((c) => c.id !== id));
      setTotalCount((prev) => Math.max(0, prev - 1));
    };
    const handleDeleted = (e: any) => {
      const id = e.detail?.id;
      if (!id) return;
      setDedicatedFreeCustomers((prev) => prev.filter((c) => c.id !== id));
      setTotalCount((prev) => Math.max(0, prev - 1));
    };
    const handleCustomerOrReportSaved = (e: any) => {
      const detail = e?.detail;
      if (!detail) return;
      const cid = String(detail.customer_id?.id || detail.customer_id || detail.id || '');
      const nextDeadline = detail.updated_customer_deadline || detail.assignment_deadline;
      if (cid && nextDeadline && new Date(nextDeadline).getTime() > Date.now()) {
        setDedicatedFreeCustomers((prev) => prev.filter((c) => String(c.id) !== cid));
        setTotalCount((prev) => Math.max(0, prev - 1));
      }
    };
    const handleBackgroundRefresh = () => {
      loadPoolRef.current(true);
    };
    window.addEventListener('crm_customer_claimed', handleClaimed);
    window.addEventListener('crm_customer_deleted', handleDeleted);
    window.addEventListener('crm_customer_saved', handleCustomerOrReportSaved);
    window.addEventListener('crm_report_saved', handleCustomerOrReportSaved);
    window.addEventListener('crm_background_refresh', handleBackgroundRefresh);
    return () => {
      window.removeEventListener('crm_customer_claimed', handleClaimed);
      window.removeEventListener('crm_customer_deleted', handleDeleted);
      window.removeEventListener('crm_customer_saved', handleCustomerOrReportSaved);
      window.removeEventListener('crm_report_saved', handleCustomerOrReportSaved);
      window.removeEventListener('crm_background_refresh', handleBackgroundRefresh);
    };
  }, []);

  // Accordion for viewing previous reports
  const [expandedReportCustId, setExpandedReportCustId] = useState<string | null>(null);

  // Claim Modal State
  const [claimingCustomer, setClaimingCustomer] = useState<Customer | null>(null);
  const [claimDurationDays, setClaimDurationDays] = useState<number>(10);
  const [isProcessingClaim, setIsProcessingClaim] = useState(false);

  // -------------------------------------------------------------
  // 1. Compute Free Customers (Union of Dedicated Pool & Props)
  // -------------------------------------------------------------
  const now = new Date().getTime();

  const freeCustomers = useMemo(() => {
    const poolMap = new Map<string, Customer>();

    // 1. Add customers from dedicated free pool endpoint
    for (const c of dedicatedFreeCustomers) {
      if (c && c.id) poolMap.set(c.id, c);
    }

    const isCustomerFreeEligible = (c: Customer): boolean => {
      if (!c || !c.id) return false;
      if (c.status === 'لیست سیاه') return false;
      if (isCustomerNeverExpiring(c, personnelList, currentPersonnel)) return false;
      const isUnassigned = !c.assigned_marketer_id || c.assigned_marketer_name === 'تخصیص نیافته';
      if (isUnassigned) return true;
      if (c.assignment_deadline) {
        const deadlineMs = new Date(c.assignment_deadline).getTime();
        if (!isNaN(deadlineMs)) {
          return now > deadlineMs;
        }
      }
      return Boolean(c.is_expired);
    };

    // 2. Add any free customer from props
    for (const c of customers) {
      if (isCustomerFreeEligible(c)) {
        poolMap.set(c.id, c);
      }
    }

    return Array.from(poolMap.values()).filter((c) => isCustomerFreeEligible(c));
  }, [dedicatedFreeCustomers, customers, personnelList, currentPersonnel, now]);

  // Map of reports grouped by customer_id
  const customerReportsMap = useMemo(() => {
    const map = new Map<string, CustomerReport[]>();
    for (const r of reports) {
      const list = map.get(r.customer_id) || [];
      list.push(r);
      map.set(r.customer_id, list);
    }
    // Sort reports in descending order (newest first)
    for (const [id, list] of map.entries()) {
      list.sort((a, b) => new Date(b.date_created).getTime() - new Date(a.date_created).getTime());
    }
    return map;
  }, [reports]);

  // -------------------------------------------------------------
  // 2. Compute Current Marketer's Quota (ONLY claimed_from_pool!)
  // -------------------------------------------------------------
  const myId = currentPersonnel?.id || currentUser?.id || '';
  const myName = currentPersonnel?.name || currentUser?.name || '';
  const myUserId = currentUser?.id || currentPersonnel?.user_id || '';

  // STRICT ISOLATION: Quota applies ONLY to customers claimed from the free pool.
  // The marketer's regular/existing customers in Customers Management do NOT count against this quota.
  const myClaimedPoolCustomers = useMemo(() => {
    return customers.filter((c) => {
      const isMine = matchPersonnelToCustomer(c, currentPersonnel, currentUser);
      const wasClaimedFromPool = Boolean(c.claimed_from_pool === true || (c as any).claimed_from_pool === 'true');
      return isMine && wasClaimedFromPool;
    });
  }, [customers, currentPersonnel, currentUser]);

  const mySuccessfulContractsCount = useMemo(() => {
    return myClaimedPoolCustomers.filter((c) => c.status === 'قرارداد').length;
  }, [myClaimedPoolCustomers]);

  const myActiveUnclosedCount = useMemo(() => {
    const nowTs = new Date().getTime();
    return myClaimedPoolCustomers.filter((c) => {
      if (c.status === 'قرارداد' || c.status === 'لیست سیاه') return false;
      if (!isCustomerNeverExpiring(c, personnelList, currentPersonnel)) {
        if (c.is_expired) return false;
        if (c.assignment_deadline && nowTs > new Date(c.assignment_deadline).getTime()) return false;
      }
      return true;
    }).length;
  }, [myClaimedPoolCustomers, personnelList, currentPersonnel]);

  // Quota rule: Can claim if active unclosed claimed from pool < claimLimit OR has >= 1 successful contract
  const canClaim = mySuccessfulContractsCount > 0 || myActiveUnclosedCount < claimLimit;
  const quotaPercentage = Math.min(100, Math.round((myActiveUnclosedCount / claimLimit) * 100));

  // -------------------------------------------------------------
  // 3. Filtered & Sorted Free Customers
  // -------------------------------------------------------------
  const filteredFreeCustomers = useMemo(() => {
    return freeCustomers
      .filter((c) => {
        // Search query
        if (searchQuery.trim()) {
          const q = searchQuery.trim().toLowerCase();
          const matchCompany = c.company_name?.toLowerCase().includes(q);
          const matchManager = c.manager_name?.toLowerCase().includes(q);
          const matchBusiness = c.business_type?.toLowerCase().includes(q);
          const matchCity = c.city?.toLowerCase().includes(q);
          const matchProvince = c.province?.toLowerCase().includes(q);
          const matchPhones = isAdmin
            ? [
                ...(c.mobile_numbers || []),
                ...(c.manager_phones || []),
                ...(c.landline_numbers || []),
              ].some((ph) => ph.includes(q))
            : false;

          if (!matchCompany && !matchManager && !matchBusiness && !matchCity && !matchProvince && !matchPhones) {
            return false;
          }
        }

        // Province
        if (selectedProvince && c.province !== selectedProvince) {
          return false;
        }

        // Previous Marketer
        if (selectedPrevMarketer) {
          if (c.assigned_marketer_name !== selectedPrevMarketer && c.assigned_marketer_id !== selectedPrevMarketer) {
            return false;
          }
        }

        // Status
        if (selectedStatus && c.status !== selectedStatus) {
          return false;
        }

        return true;
      })
      .sort((a, b) => {
        if (sortBy === 'score') {
          return (b.interview_score || 0) - (a.interview_score || 0);
        }
        if (sortBy === 'reports_count') {
          const countA = customerReportsMap.get(a.id)?.length || 0;
          const countB = customerReportsMap.get(b.id)?.length || 0;
          return countB - countA;
        }
        // recent_expired: order by deadline desc or date_updated desc
        const dateA = a.assignment_deadline ? new Date(a.assignment_deadline).getTime() : 0;
        const dateB = b.assignment_deadline ? new Date(b.assignment_deadline).getTime() : 0;
        return dateB - dateA;
      });
  }, [freeCustomers, searchQuery, selectedProvince, selectedPrevMarketer, selectedStatus, sortBy, customerReportsMap]);

  // Distinct previous marketers among free customers
  const prevMarketersList = useMemo(() => {
    const set = new Set<string>();
    freeCustomers.forEach((c) => {
      if (c.assigned_marketer_name && c.assigned_marketer_name !== 'تخصیص نیافته') {
        set.add(c.assigned_marketer_name);
      }
    });
    return Array.from(set);
  }, [freeCustomers]);

  // -------------------------------------------------------------
  // 4. Handlers
  // -------------------------------------------------------------
  const handleSaveClaimLimit = async () => {
    if (tempLimit >= 1 && tempLimit <= 500) {
      setClaimLimit(tempLimit);
      localStorage.setItem('alphadesk_free_pool_limit', String(tempLimit));
      await updateProjectSettings({ free_customers_claim_limit: tempLimit }).catch(() => {});
      setIsEditingLimit(false);
      showToast(`سقف برداشت آزاد با موفقیت به ${toPersianDigits(tempLimit)} پرونده تغییر یافت و در سامانه ذخیره شد.`, 'success');
    }
  };

  const handleConfirmClaim = async () => {
    if (!claimingCustomer) return;
    if (!canClaim) {
      showToast(
        `سقف مجاز (${toPersianDigits(claimLimit)} پرونده از حوضچه آزاد) تکمیل است. برای ادامه برداشت، حداقل یک قرارداد موفق به ثبت برسانید.`,
        'error'
      );
      return;
    }

    try {
      setIsProcessingClaim(true);
      const success = await onClaimCustomer(claimingCustomer.id, claimDurationDays);
      if (success) {
        setClaimingCustomer(null);
        await loadPool();
      }
    } finally {
      setIsProcessingClaim(false);
    }
  };

  const copyToClipboard = (text: string, label: string) => {
    navigator.clipboard?.writeText(text);
    showToast(`${label} کپی شد: ${toPersianDigits(text)}`, 'info');
  };

  const isRawPhoneText = (val?: string | null): boolean => {
    if (!val) return false;
    const digits = sanitizeDigits(val).replace(/[\s\-+()]/g, '');
    return /^((0098|98)?0?9\d{9}|0\d{2,3}\d{7,8})$/.test(digits);
  };

  const getSafeCustomerLabel = (val?: string | null, fallback = 'مشتری آزاد'): string => {
    const text = (val || '').trim();
    if (!text) return fallback;
    if (!isAdmin && isRawPhoneText(text)) return fallback;
    return text;
  };

  return (
    <div className="space-y-6 pb-2">
      {/* ------------------------------------------------------------- */}
      {/* 1. Header Banner & Quota Metric Card                           */}
      {/* ------------------------------------------------------------- */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
        {/* Banner Title Box */}
        <div className="lg:col-span-2 bg-white dark:bg-[#181818] border border-slate-200 dark:border-[#282828] rounded-2xl p-5 sm:p-6 shadow-xl relative overflow-hidden flex flex-col justify-between">
          <div className="absolute top-0 right-0 w-64 h-64 bg-emerald-500/5 dark:bg-[#1DB954]/5 rounded-full blur-3xl pointer-events-none" />

          <div>
            <div className="flex items-center justify-between mb-3">
              <div className="flex items-center gap-3">
                <div className="w-12 h-12 rounded-2xl bg-emerald-500/15 border border-emerald-500/30 flex items-center justify-center text-emerald-600 dark:text-[#1DB954] shadow-lg shadow-emerald-500/10">
                  <Unlock className="w-6 h-6" />
                </div>
                <div>
                  <div className="flex items-center gap-2">
                    <h2 className="text-xl font-black text-slate-900 dark:text-white tracking-tight">حوضچه مشتریان آزاد</h2>
                    <span className="px-2.5 py-0.5 rounded-full bg-emerald-500/20 border border-emerald-500/40 text-emerald-700 dark:text-[#1DB954] text-xs font-mono font-bold">
                      {toPersianDigits(freeCustomers.length)} پرونده آزاد
                    </span>
                  </div>
                  <p className="text-xs text-slate-500 dark:text-[#888] mt-0.5">
                    پرونده‌هایی که مهلت بازاریاب قبلی آن‌ها منقضی شده یا از ابتدا بدون بازاریاب مانده‌اند
                  </p>
                </div>
              </div>

              {isAdmin && (
                <button
                  onClick={() => {
                    setTempLimit(claimLimit);
                    setIsEditingLimit(true);
                  }}
                  className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-slate-100 dark:bg-[#222] hover:bg-slate-200 dark:hover:bg-[#282828] border border-slate-200 dark:border-[#333] text-xs text-slate-700 dark:text-[#B3B3B3] hover:text-slate-900 dark:hover:text-white transition-colors"
                  title="تنظیم سقف سهمیه برداشت"
                >
                  <Settings className="w-3.5 h-3.5 text-emerald-600 dark:text-[#1DB954]" />
                  <span className="hidden sm:inline">تنظیم سقف (مدیر)</span>
                </button>
              )}
            </div>

            <div className="bg-slate-50 dark:bg-[#141414] border border-slate-200 dark:border-[#262626] rounded-xl p-3 sm:p-4 text-xs text-slate-600 dark:text-[#A7A7A7] leading-relaxed flex items-start gap-2.5 mt-3">
              <HelpCircle className="w-4 h-4 text-emerald-600 dark:text-[#1DB954] flex-shrink-0 mt-0.5" />
              <div>
                <span className="font-bold text-slate-900 dark:text-white ml-1">قانون تفکیک سهمیه حوضچه آزاد:</span>
                شما پرونده‌های اختصاصی خود در بخش مدیریت مشتریان را بدون هیچ محدودیتی دارید. سهمیه زیر <strong className="text-slate-900 dark:text-white">منحصراً</strong> مربوط به تعداد پرونده‌هایی است که همزمان می‌توانید <strong className="text-emerald-600 dark:text-[#1DB954]">از حوضچه آزاد</strong> بردارید (سقف: <strong className="text-emerald-600 dark:text-[#1DB954] font-mono">{toPersianDigits(claimLimit)}</strong> پرونده فعال). با بستن هر قرارداد موفق یا انقضای مهلت پرونده، ظرفیت سهمیه حوضچه شما آزاد می‌گردد.
              </div>
            </div>
          </div>

          <div className="flex items-center gap-4 text-xs text-slate-500 dark:text-[#777] mt-4 pt-3 border-t border-slate-200 dark:border-[#252525]">
            <div className="flex items-center gap-1.5">
              <Sparkles className="w-3.5 h-3.5 text-emerald-600 dark:text-[#1DB954]" />
              <span>مهلت پیگیری جدید: ۱۰ روز از لحظه برداشت</span>
            </div>
            <div className="flex items-center gap-1.5">
              <FileCheck className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400" />
              <span>ثبت لاگ اتوماتیک در تاریخچه مذاکرات</span>
            </div>
          </div>
        </div>

        {/* Quota & Access Status Card */}
        <div className="bg-white dark:bg-[#181818] border border-slate-200 dark:border-[#282828] rounded-2xl p-5 sm:p-6 shadow-xl flex flex-col justify-between">
          <div>
            <div className="flex items-center justify-between pb-3 border-b border-slate-200 dark:border-[#282828]">
              <span className="text-xs font-bold text-slate-900 dark:text-white flex items-center gap-1.5">
                <TrendingUp className="w-4 h-4 text-emerald-600 dark:text-[#1DB954]" />
                <span>سهمیه برداشت از حوضچه آزاد</span>
              </span>
              <span
                className={`text-[11px] font-bold px-2.5 py-0.5 rounded-full flex items-center gap-1 ${
                  canClaim
                    ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-400 border border-emerald-500/30'
                    : 'bg-amber-500/15 text-amber-700 dark:text-amber-400 border border-amber-500/30'
                }`}
              >
                {canClaim ? (
                  <>
                    <CheckCircle2 className="w-3 h-3" />
                    <span>مجاز به برداشت</span>
                  </>
                ) : (
                  <>
                    <AlertTriangle className="w-3 h-3" />
                    <span>سقف تکمیل</span>
                  </>
                )}
              </span>
            </div>

            <div className="mt-4 space-y-3.5">
              {/* Active Unclosed Count */}
              <div>
                <div className="flex items-center justify-between text-xs mb-1.5">
                  <div>
                    <span className="text-slate-500 dark:text-[#888]">پرونده‌های فعال از حوضچه:</span>
                    <span className="block text-[10px] text-emerald-600 dark:text-emerald-400/90 font-medium">
                      مجزا از پرونده‌های عادی کارشناس
                    </span>
                  </div>
                  <span className="font-mono font-bold text-slate-900 dark:text-white text-left">
                    {toPersianDigits(myActiveUnclosedCount)} از {toPersianDigits(claimLimit)} پرونده
                  </span>
                </div>
                {/* Progress bar */}
                <div className="w-full h-2 rounded-full bg-slate-100 dark:bg-[#121212] overflow-hidden border border-slate-200 dark:border-[#282828] mt-1.5">
                  <div
                    className={`h-full transition-all duration-300 rounded-full ${
                      quotaPercentage >= 100
                        ? mySuccessfulContractsCount > 0
                          ? 'bg-blue-500'
                          : 'bg-rose-500'
                        : quotaPercentage >= 80
                        ? 'bg-amber-500'
                        : 'bg-emerald-500 dark:bg-[#1DB954]'
                    }`}
                    style={{ width: `${Math.min(100, quotaPercentage)}%` }}
                  />
                </div>
              </div>

              {/* Successful Contracts Count */}
              <div className="flex items-center justify-between p-2.5 rounded-xl bg-slate-50 dark:bg-[#141414] border border-slate-200 dark:border-[#242424]">
                <div className="flex items-center gap-2">
                  <div className="w-7 h-7 rounded-lg bg-emerald-500/15 text-emerald-600 dark:text-[#1DB954] flex items-center justify-center">
                    <CheckCircle2 className="w-4 h-4" />
                  </div>
                  <div>
                    <div className="text-xs font-bold text-slate-900 dark:text-white">قراردادهای حاصل از حوضچه آزاد</div>
                    <div className="text-[10px] text-slate-500 dark:text-[#888]">شرط باز ماندن نامحدود سهمیه</div>
                  </div>
                </div>
                <span className="text-base font-black text-emerald-600 dark:text-[#1DB954] font-mono">
                  {toPersianDigits(mySuccessfulContractsCount)}
                </span>
              </div>
            </div>
          </div>

          <div className="mt-4 pt-3 border-t border-slate-200 dark:border-[#252525] text-[11px]">
            {canClaim ? (
              <p className="text-emerald-700 dark:text-emerald-400/90 leading-tight">
                {mySuccessfulContractsCount > 0
                  ? 'شما دارای قرارداد موفق هستید و سهمیه برداشت شما فعال و باز است.'
                  : `شما می‌توانید ${toPersianDigits(Math.max(0, claimLimit - myActiveUnclosedCount))} پرونده دیگر از حوضچه آزاد بردارید.`}
              </p>
            ) : (
              <p className="text-amber-700 dark:text-amber-400/90 leading-tight">
                شما به سقف {toPersianDigits(claimLimit)} پرونده رسیده‌اید. برای برداشت مجدد، یکی از پرونده‌های فعلی را به قرارداد موفق تبدیل نمایید.
              </p>
            )}
          </div>
        </div>
      </div>

      {/* ------------------------------------------------------------- */}
      {/* 2. Search & Filters Bar                                       */}
      {/* ------------------------------------------------------------- */}
      <div className="bg-white dark:bg-[#181818] border border-slate-200 dark:border-[#282828] rounded-2xl p-4 space-y-3 shadow-lg">
        <div className="flex flex-col sm:flex-row items-center gap-3">
          {/* Search Input */}
          <div className="relative flex-1 w-full">
            <Search className="w-4 h-4 text-slate-400 dark:text-[#888] absolute right-3.5 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder={
                isAdmin
                  ? 'جستجو در نام شرکت، نام مدیر، شماره تماس، صنف، شهر...'
                  : 'جستجو در نام شرکت، نام مدیر، صنف، شهر...'
              }
              className="w-full h-10 pr-10 pl-4 bg-slate-50 dark:bg-[#141414] border border-slate-300 dark:border-[#282828] rounded-xl text-xs text-slate-900 dark:text-white placeholder-slate-400 dark:placeholder-[#666] focus:border-emerald-600 dark:focus:border-[#1DB954] focus:outline-none transition-colors"
            />
            {searchQuery && (
              <button
                onClick={() => setSearchQuery('')}
                className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700 dark:text-[#888] dark:hover:text-white"
              >
                <X className="w-4 h-4" />
              </button>
            )}
          </div>

          {/* View Mode Toggle */}
          <div className="flex items-center gap-1 bg-slate-100 dark:bg-[#141414] border border-slate-200 dark:border-[#282828] p-1 rounded-xl self-end sm:self-auto">
            <button
              onClick={() => setViewMode('grid')}
              className={`p-2 rounded-lg transition-colors ${
                viewMode === 'grid' ? 'bg-white dark:bg-[#282828] text-emerald-600 dark:text-[#1DB954] shadow-sm' : 'text-slate-500 dark:text-[#888] hover:text-slate-900 dark:hover:text-white'
              }`}
              title="نمایش کارتی"
            >
              <LayoutGrid className="w-4 h-4" />
            </button>
            <button
              onClick={() => setViewMode('table')}
              className={`p-2 rounded-lg transition-colors ${
                viewMode === 'table' ? 'bg-white dark:bg-[#282828] text-emerald-600 dark:text-[#1DB954] shadow-sm' : 'text-slate-500 dark:text-[#888] hover:text-slate-900 dark:hover:text-white'
              }`}
              title="نمایش جدولی"
            >
              <TableIcon className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Filter Dropdowns Row */}
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 pt-2 border-t border-slate-200 dark:border-[#242424]">
          {/* Province Filter */}
          <div>
            <select
              value={selectedProvince}
              onChange={(e) => setSelectedProvince(e.target.value)}
              className="w-full h-9 px-3 bg-slate-50 dark:bg-[#141414] border border-slate-300 dark:border-[#282828] rounded-xl text-xs text-slate-700 dark:text-[#B3B3B3] focus:border-emerald-600 dark:focus:border-[#1DB954] focus:outline-none cursor-pointer"
            >
              <option value="">همه استان‌ها ({toPersianDigits(IRAN_PROVINCES.length)})</option>
              {IRAN_PROVINCES.map((p) => (
                <option key={p.name} value={p.name}>
                  {p.name}
                </option>
              ))}
            </select>
          </div>

          {/* Previous Marketer Filter */}
          <div>
            <select
              value={selectedPrevMarketer}
              onChange={(e) => setSelectedPrevMarketer(e.target.value)}
              className="w-full h-9 px-3 bg-slate-50 dark:bg-[#141414] border border-slate-300 dark:border-[#282828] rounded-xl text-xs text-slate-700 dark:text-[#B3B3B3] focus:border-emerald-600 dark:focus:border-[#1DB954] focus:outline-none cursor-pointer"
            >
              <option value="">همه بازاریاب‌های قبلی</option>
              {prevMarketersList.map((m) => (
                <option key={m} value={m}>
                  بازاریاب: {m}
                </option>
              ))}
            </select>
          </div>

          {/* Sort By */}
          <div>
            <select
              value={sortBy}
              onChange={(e) => setSortBy(e.target.value as any)}
              className="w-full h-9 px-3 bg-slate-50 dark:bg-[#141414] border border-slate-300 dark:border-[#282828] rounded-xl text-xs text-slate-700 dark:text-[#B3B3B3] focus:border-emerald-600 dark:focus:border-[#1DB954] focus:outline-none cursor-pointer"
            >
              <option value="recent_expired">جدیدترین منقضی‌شده</option>
              <option value="score">بالاترین امتیاز مصاحبه</option>
              <option value="reports_count">بیشترین تاریخچه مذاکره</option>
            </select>
          </div>

          {/* Reset Filters Button */}
          <div className="flex items-center justify-between">
            <button
              onClick={() => {
                setSearchQuery('');
                setSelectedProvince('');
                setSelectedPrevMarketer('');
                setSelectedStatus('');
                setSortBy('recent_expired');
              }}
              className="w-full h-9 px-3 rounded-xl bg-slate-100 dark:bg-[#222] hover:bg-slate-200 dark:hover:bg-[#282828] text-xs font-semibold text-slate-600 dark:text-[#888] hover:text-slate-900 dark:hover:text-white transition-colors flex items-center justify-center gap-1.5 border border-slate-200 dark:border-transparent"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              <span>پاکسازی فیلترها</span>
            </button>
          </div>
        </div>
      </div>

      {/* ------------------------------------------------------------- */}
      {/* 3. Customers Listing                                          */}
      {/* ------------------------------------------------------------- */}
      {filteredFreeCustomers.length === 0 ? (
        <div className="bg-white dark:bg-[#181818] border border-slate-200 dark:border-[#282828] rounded-2xl p-12 text-center space-y-3">
          <div className="w-16 h-16 rounded-2xl bg-slate-100 dark:bg-[#222] flex items-center justify-center text-slate-400 dark:text-[#888] mx-auto border border-slate-200 dark:border-[#333]">
            <Unlock className="w-8 h-8 text-emerald-600/50 dark:text-[#1DB954]/50" />
          </div>
          <h3 className="text-base font-bold text-slate-900 dark:text-white">پرونده‌ای در حوضچه مشتریان آزاد یافت نشد</h3>
          <p className="text-xs text-slate-500 dark:text-[#888] max-w-md mx-auto">
            {freeCustomers.length === 0
              ? 'تمامی پرونده‌ها در حال حاضر دارای بازاریاب فعال و تحت مهلت پیگیری هستند. به محض پایان مهلت هر بازاریاب، پرونده در این بخش نمایش داده خواهد شد.'
              : 'با فیلترهای انتخابی شما مشتری آزادی پیدا نشد. فیلترها را تغییر دهید.'}
          </p>
        </div>
      ) : viewMode === 'grid' ? (
        /* GRID VIEW */
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
          {filteredFreeCustomers.map((cust) => {
            const custReports = customerReportsMap.get(cust.id) || [];
            const isReportsExpanded = expandedReportCustId === cust.id;
            const primaryPhone = cust.manager_phones?.[0] || cust.mobile_numbers?.[0] || '';

            return (
              <div
                key={cust.id}
                className="bg-white dark:bg-[#181818] border border-slate-200 dark:border-[#282828] hover:border-slate-300 dark:hover:border-[#383838] rounded-2xl p-5 shadow-lg transition-all flex flex-col justify-between group hover:shadow-2xl hover:shadow-black/10 dark:hover:shadow-black/50"
              >
                <div>
                  {/* Card Top: Badges & Company */}
                  <div className="flex items-start justify-between gap-3 mb-3">
                    <div className="flex-1 min-w-0">
                      <div className="flex items-center gap-2 mb-1">
                        <span className="text-[10px] px-2 py-0.5 rounded-md bg-amber-500/15 text-amber-700 dark:text-amber-400 border border-amber-500/30 font-bold flex items-center gap-1">
                          <Clock className="w-3 h-3" />
                          <span>مهلت منقضی / آزاد</span>
                        </span>
                        {cust.province && (
                          <span className="text-[10px] px-2 py-0.5 rounded-md bg-slate-100 dark:bg-[#242424] text-slate-600 dark:text-[#A7A7A7] border border-slate-200 dark:border-[#333]">
                            {cust.province} {cust.city ? `• ${cust.city}` : ''}
                          </span>
                        )}
                      </div>
                      <h4
                        onClick={() => onSelectCustomer(cust)}
                        className="text-base font-black text-slate-900 dark:text-white hover:text-emerald-600 dark:hover:text-[#1DB954] cursor-pointer truncate transition-colors flex items-center gap-1.5"
                        title={getSafeCustomerLabel(cust.manager_name || cust.company_name)}
                      >
                        <User className="w-4 h-4 text-emerald-600 dark:text-[#1DB954] shrink-0" />
                        <span>{getSafeCustomerLabel(cust.manager_name || cust.negotiator_name || cust.company_name)}</span>
                      </h4>
                      <p className="text-xs text-slate-500 dark:text-[#888] truncate mt-0.5">
                        {getSafeCustomerLabel(cust.company_name, 'کسب‌وکار آزاد')} {cust.business_type ? `• ${cust.business_type}` : ''}
                      </p>
                    </div>

                    {/* Interview Score badge */}
                    {cust.interview_score ? (
                      <div className="flex items-center gap-1 px-2 py-1 rounded-xl bg-amber-500/10 border border-amber-500/20 text-amber-600 dark:text-amber-400 text-xs font-mono font-bold flex-shrink-0">
                        <Star className="w-3.5 h-3.5 fill-amber-500 text-amber-500" />
                        <span>{toPersianDigits(cust.interview_score)}</span>
                      </div>
                    ) : null}
                  </div>

                  {/* Manager and Direct Contacts */}
                  <div className="bg-slate-50 dark:bg-[#141414] border border-slate-200 dark:border-[#262626] rounded-xl p-3 space-y-2 mb-3 text-xs">
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-1.5 text-slate-700 dark:text-[#B3B3B3] truncate">
                        <Building className="w-3.5 h-3.5 text-slate-400 dark:text-[#888] shrink-0" />
                        <span className="truncate">{getSafeCustomerLabel(cust.company_name, 'کسب‌وکار آزاد')} ({cust.business_type || 'صنف نامشخص'})</span>
                      </div>
                      {cust.status && (
                        <span className={`text-[10px] px-2 py-0.5 rounded font-bold shrink-0 ${getStatusBadgeClass(cust.status)}`}>
                          {formatStatusLabel(cust.status)}
                        </span>
                      )}
                    </div>

                    {isAdmin ? (
                      primaryPhone && (
                        <div className="flex items-center justify-between pt-1.5 border-t border-slate-200 dark:border-[#222]">
                          <div className="flex items-center gap-1.5 font-mono text-slate-900 dark:text-white text-xs">
                            <Phone className="w-3.5 h-3.5 text-emerald-600 dark:text-[#1DB954]" />
                            <span>{toPersianDigits(primaryPhone)}</span>
                          </div>
                          <div className="flex items-center gap-1">
                            <button
                              onClick={() => copyToClipboard(primaryPhone, 'شماره تماس')}
                              className="p-1 text-slate-400 dark:text-[#888] hover:text-slate-900 dark:hover:text-white hover:bg-slate-200 dark:hover:bg-[#222] rounded transition-colors"
                              title="کپی شماره"
                            >
                              <Copy className="w-3.5 h-3.5" />
                            </button>
                            <a
                              href={`tel:${primaryPhone}`}
                              className="p-1 text-emerald-600 dark:text-[#1DB954] hover:bg-emerald-500/15 rounded transition-colors"
                              title="تماس مستقیم"
                            >
                              <Phone className="w-3.5 h-3.5" />
                            </a>
                          </div>
                        </div>
                      )
                    ) : (
                      <div className="flex items-center justify-between gap-2 pt-1.5 border-t border-slate-200 dark:border-[#222]">
                        <div className="flex items-center gap-1.5 min-w-0">
                          <Lock className="w-3.5 h-3.5 text-amber-500 shrink-0" />
                          <span
                            dir="ltr"
                            aria-hidden="true"
                            className="font-mono text-xs text-slate-400 dark:text-[#777] blur-[4px] opacity-50 select-none pointer-events-none"
                          >
                            ۰۹۱۲ ••• ••••
                          </span>
                        </div>
                        <span className="text-[10px] px-2 py-0.5 rounded-md bg-amber-500/10 text-amber-700 dark:text-amber-400 border border-amber-500/20 font-semibold whitespace-nowrap">
                          نمایش پس از اختصاص پرونده
                        </span>
                      </div>
                    )}
                  </div>

                  {/* Previous Marketer & Expiration Info */}
                  <div className="text-[11px] text-slate-500 dark:text-[#888] space-y-1 mb-3 bg-slate-50/80 dark:bg-[#161616] p-2.5 rounded-lg border border-slate-200 dark:border-[#222]">
                    <div className="flex items-center justify-between">
                      <span>بازاریاب قبلی:</span>
                      <span className="font-semibold text-slate-900 dark:text-white inline-flex items-center gap-1.5">
                        {cust.assigned_marketer_name && cust.assigned_marketer_name !== 'تخصیص نیافته' && (
                          <PersonnelAvatar
                            name={cust.assigned_marketer_name}
                            personnelId={cust.assigned_marketer_id}
                            personnelList={personnelList}
                            size="2xs"
                          />
                        )}
                        <span>{cust.assigned_marketer_name || 'تخصیص نیافته'}</span>
                      </span>
                    </div>
                    {cust.assignment_deadline && (
                      <div className="flex items-center justify-between">
                        <span>تاریخ پایان مهلت:</span>
                        <span className="font-mono text-amber-600 dark:text-amber-400">
                          {formatPersianDate(cust.assignment_deadline)}
                        </span>
                      </div>
                    )}
                  </div>

                  {/* Expandable Previous Reports Preview */}
                  <div className="border-t border-slate-200 dark:border-[#262626] pt-2 mb-3">
                    <button
                      type="button"
                      onClick={() =>
                        setExpandedReportCustId((prev) => (prev === cust.id ? null : cust.id))
                      }
                      className="w-full flex items-center justify-between text-xs font-semibold text-slate-600 dark:text-[#B3B3B3] hover:text-slate-900 dark:hover:text-white py-1 transition-colors"
                    >
                      <div className="flex items-center gap-1.5">
                        <MessageSquareText className="w-3.5 h-3.5 text-emerald-600 dark:text-[#1DB954]" />
                        <span>تاریخچه مذاکرات قبلی ({toPersianDigits(custReports.length)} گزارش)</span>
                      </div>
                      {isReportsExpanded ? (
                        <ChevronUp className="w-4 h-4 text-slate-400 dark:text-[#888]" />
                      ) : (
                        <ChevronDown className="w-4 h-4 text-slate-400 dark:text-[#888]" />
                      )}
                    </button>

                    {isReportsExpanded && (
                      <div className="mt-2 space-y-2 max-h-56 overflow-y-auto pr-1">
                        {custReports.length === 0 ? (
                          <p className="text-[11px] text-slate-400 dark:text-[#666] py-2 text-center">
                            هیچ گزارش مذاکره‌ای برای این مشتری ثبت نشده است.
                          </p>
                        ) : (
                          custReports.map((r) => (
                            <div
                              key={r.id}
                              className="bg-slate-50 dark:bg-[#121212] border border-slate-200 dark:border-[#252525] rounded-xl p-2.5 text-[11px] space-y-1.5"
                            >
                              <div className="flex items-center justify-between text-[10px] text-slate-500 dark:text-[#888]">
                                <span className="text-emerald-600 dark:text-[#1DB954] font-bold inline-flex items-center gap-1.5">
                                  <PersonnelAvatar
                                    name={r.negotiator_name}
                                    userId={r.created_by}
                                    personnelList={personnelList}
                                    size="2xs"
                                  />
                                  <span>{r.negotiator_name}</span>
                                </span>
                                <span className="font-mono">{formatPersianDateTime(r.date_created)}</span>
                              </div>
                              <p className="text-slate-800 dark:text-white line-clamp-3 leading-relaxed">
                                {r.report_text}
                              </p>
                              <div className="flex items-center justify-between text-[10px] pt-1 border-t border-slate-200 dark:border-[#1e1e1e]">
                                <span className="text-slate-500 dark:text-[#888]">
                                  وضعیت: {formatStatusLabel(r.negotiation_status)}
                                </span>
                                {r.negotiation_score && (
                                  <span className="font-mono text-amber-600 dark:text-amber-400">
                                    امتیاز: {toPersianDigits(r.negotiation_score)} از ۱۰
                                  </span>
                                )}
                              </div>
                            </div>
                          ))
                        )}
                      </div>
                    )}
                  </div>
                </div>

                {/* Card Action: Claim Customer */}
                <div className="pt-2 border-t border-slate-200 dark:border-[#262626]">
                  <button
                    onClick={() => setClaimingCustomer(cust)}
                    disabled={!canClaim}
                    className={`w-full py-2.5 px-4 rounded-xl text-xs font-bold transition-all flex items-center justify-center gap-2 shadow-lg ${
                      canClaim
                        ? 'bg-emerald-600 hover:bg-emerald-700 dark:bg-[#1DB954] dark:hover:bg-[#1ed760] text-white dark:text-black shadow-emerald-500/20 dark:shadow-[#1DB954]/20 hover:scale-[1.01] active:scale-[0.99]'
                        : 'bg-slate-100 dark:bg-[#282828] text-slate-400 dark:text-[#777] cursor-not-allowed border border-slate-200 dark:border-[#333]'
                    }`}
                  >
                    <Unlock className="w-4 h-4" />
                    <span>اختصاص پرونده به من (۱۰ روز مهلت)</span>
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      ) : (
        /* TABLE VIEW */
        <div className="bg-white dark:bg-[#181818] border border-slate-200 dark:border-[#282828] rounded-2xl overflow-hidden shadow-xl">
          <div className="overflow-x-auto">
            <table className="w-full text-right text-xs">
              <thead className="bg-slate-50 dark:bg-[#141414] text-slate-500 dark:text-[#888] border-b border-slate-200 dark:border-[#282828]">
                <tr>
                  <th className="py-3 px-4 font-bold">مدیر کسب و کار / شماره</th>
                  <th className="py-3 px-4 font-bold">نام کسب و کار و صنف</th>
                  <th className="py-3 px-4 font-bold">استان / شهر</th>
                  <th className="py-3 px-4 font-bold">بازاریاب قبلی</th>
                  <th className="py-3 px-4 font-bold">وضعیت</th>
                  <th className="py-3 px-4 font-bold">گزارشات قبلی</th>
                  <th className="py-3 px-4 font-bold text-center">عملیات</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 dark:divide-[#242424]">
                {filteredFreeCustomers.map((cust) => {
                  const custReports = customerReportsMap.get(cust.id) || [];
                  const primaryPhone = cust.manager_phones?.[0] || cust.mobile_numbers?.[0] || '';

                  return (
                    <tr key={cust.id} className="hover:bg-slate-50 dark:hover:bg-[#1e1e1e] transition-colors">
                      <td className="py-3.5 px-4">
                        <div
                          onClick={() => onSelectCustomer(cust)}
                          className="font-bold text-slate-900 dark:text-white hover:text-emerald-600 dark:hover:text-[#1DB954] cursor-pointer flex items-center gap-1.5"
                        >
                          <User className="w-3.5 h-3.5 text-emerald-600 dark:text-[#1DB954] shrink-0" />
                          <span>{getSafeCustomerLabel(cust.manager_name || cust.negotiator_name || cust.company_name)}</span>
                        </div>
                        {isAdmin ? (
                          primaryPhone && (
                            <div className="text-[11px] font-mono text-emerald-600 dark:text-[#1DB954] mt-0.5" dir="ltr">
                              {toPersianDigits(primaryPhone)}
                            </div>
                          )
                        ) : (
                          <div className="flex items-center gap-1.5 mt-1">
                            <Lock className="w-3 h-3 text-amber-500 shrink-0" />
                            <span
                              dir="ltr"
                              aria-hidden="true"
                              className="text-[11px] font-mono text-slate-400 dark:text-[#777] blur-[3.5px] opacity-50 select-none pointer-events-none"
                            >
                              ۰۹۱۲ ••• ••••
                            </span>
                            <span className="text-[10px] text-amber-600 dark:text-amber-400/90 font-medium">
                              (مخفی تا اختصاص)
                            </span>
                          </div>
                        )}
                      </td>
                      <td className="py-3.5 px-4">
                        <div className="text-slate-900 dark:text-white font-semibold">{getSafeCustomerLabel(cust.company_name, 'کسب‌وکار آزاد')}</div>
                        <div className="text-[11px] text-slate-500 dark:text-[#777] mt-0.5">
                          {cust.business_type || 'صنف نامشخص'}
                        </div>
                      </td>
                      <td className="py-3.5 px-4 text-slate-600 dark:text-[#B3B3B3]">
                        {cust.province || '-'}
                        {cust.city ? ` / ${cust.city}` : ''}
                      </td>
                      <td className="py-3.5 px-4">
                        <span className="text-slate-900 dark:text-white font-semibold inline-flex items-center gap-1.5">
                          {cust.assigned_marketer_name && cust.assigned_marketer_name !== 'تخصیص نیافته' && (
                            <PersonnelAvatar
                              name={cust.assigned_marketer_name}
                              personnelId={cust.assigned_marketer_id}
                              personnelList={personnelList}
                              size="xs"
                            />
                          )}
                          <span>{cust.assigned_marketer_name || 'تخصیص نیافته'}</span>
                        </span>
                        {cust.assignment_deadline && (
                          <div className="text-[10px] font-mono text-amber-600 dark:text-amber-400/90 mt-0.5">
                            انقضا: {formatPersianDate(cust.assignment_deadline)}
                          </div>
                        )}
                      </td>
                      <td className="py-3.5 px-4">
                        <span className={`text-[10px] px-2 py-0.5 rounded font-bold ${getStatusBadgeClass(cust.status)}`}>
                          {formatStatusLabel(cust.status)}
                        </span>
                      </td>
                      <td className="py-3.5 px-4">
                        <button
                          onClick={() => {
                            onSelectCustomer(cust);
                          }}
                          className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-slate-100 dark:bg-[#222] hover:bg-slate-200 dark:hover:bg-[#282828] text-xs text-slate-700 dark:text-[#B3B3B3] hover:text-slate-900 dark:hover:text-white transition-colors"
                        >
                          <MessageSquareText className="w-3.5 h-3.5 text-emerald-600 dark:text-[#1DB954]" />
                          <span>{toPersianDigits(custReports.length)} گزارش</span>
                        </button>
                      </td>
                      <td className="py-3.5 px-4 text-center">
                        <button
                          onClick={() => setClaimingCustomer(cust)}
                          disabled={!canClaim}
                          className={`px-3 py-1.5 rounded-xl font-bold text-xs transition-all ${
                            canClaim
                              ? 'bg-emerald-600 hover:bg-emerald-700 dark:bg-[#1DB954] dark:hover:bg-[#1ed760] text-white dark:text-black shadow-md shadow-emerald-500/20 dark:shadow-[#1DB954]/20'
                              : 'bg-slate-100 dark:bg-[#282828] text-slate-400 dark:text-[#666] cursor-not-allowed'
                          }`}
                        >
                          اختصاص به من
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Pagination Controls */}
      <PaginationControl
        currentPage={currentPage}
        totalPages={totalPages}
        totalCount={totalCount}
        pageSize={pageSize}
        displayedCount={dedicatedFreeCustomers.length}
        isLoading={isLoadingPool}
        onPageChange={(p) => setCurrentPage(p)}
        label="مشتری آزاد"
      />

      {/* ------------------------------------------------------------- */}
      {/* 4. MODAL: Claim Customer Confirmation                          */}
      {/* ------------------------------------------------------------- */}
      {claimingCustomer && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 dark:bg-black/80 backdrop-blur-sm p-4 animate-in fade-in duration-200">
          <div className="bg-white dark:bg-[#181818] border border-slate-200 dark:border-[#282828] rounded-2xl max-w-md w-full p-5 sm:p-6 space-y-5 shadow-2xl relative">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 dark:border-[#282828] pb-3">
              <div className="flex items-center gap-2.5">
                <div className="w-9 h-9 rounded-xl bg-emerald-500/15 border border-emerald-500/30 flex items-center justify-center text-emerald-600 dark:text-[#1DB954]">
                  <Unlock className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="text-sm font-bold text-slate-900 dark:text-white">اختصاص پرونده از حوضچه آزاد</h3>
                  <p className="text-[11px] text-slate-500 dark:text-[#888]">تخصیص مشتری به شما با مهلت پیگیری جدید</p>
                </div>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={handleConfirmClaim}
                  disabled={isProcessingClaim}
                  className="px-3.5 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 dark:bg-[#1DB954] dark:hover:bg-[#1ed760] text-white dark:text-black font-bold text-xs transition-all shadow-sm flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                >
                  {isProcessingClaim ? (
                    <>
                      <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                      <span>در حال اختصاص...</span>
                    </>
                  ) : (
                    <>
                      <CheckCircle2 className="w-3.5 h-3.5" />
                      <span>تایید و برداشت پرونده</span>
                    </>
                  )}
                </button>
                <button
                  onClick={() => setClaimingCustomer(null)}
                  className="text-slate-400 hover:text-slate-700 dark:text-[#888] dark:hover:text-white transition-colors"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>
            </div>

            {/* Customer Details Box */}
            <div className="bg-slate-50 dark:bg-[#141414] border border-slate-200 dark:border-[#262626] rounded-xl p-3.5 space-y-2 text-xs">
              <div className="flex items-center justify-between">
                <span className="text-slate-500 dark:text-[#888]">نام شرکت / کسب‌وکار:</span>
                <span className="font-bold text-slate-900 dark:text-white text-sm">{getSafeCustomerLabel(claimingCustomer.company_name, 'کسب‌وکار آزاد')}</span>
              </div>
              <div className="flex items-center justify-between">
                <span className="text-slate-500 dark:text-[#888]">مدیریت:</span>
                <span className="text-slate-900 dark:text-white">{getSafeCustomerLabel(claimingCustomer.manager_name, 'نامشخص')}</span>
              </div>
              <div className="flex items-center justify-between">
                <span className="text-slate-500 dark:text-[#888]">بازاریاب قبلی:</span>
                <span className="text-amber-600 dark:text-amber-400 font-semibold inline-flex items-center gap-1.5">
                  {claimingCustomer.assigned_marketer_name && claimingCustomer.assigned_marketer_name !== 'تخصیص نیافته' && (
                    <PersonnelAvatar
                      name={claimingCustomer.assigned_marketer_name}
                      personnelId={claimingCustomer.assigned_marketer_id}
                      personnelList={personnelList}
                      size="xs"
                    />
                  )}
                  <span>{claimingCustomer.assigned_marketer_name || 'تخصیص نیافته'}</span>
                </span>
              </div>
              {!isAdmin && (
                <div className="pt-2 border-t border-slate-200 dark:border-[#242424] flex items-center gap-1.5 text-[11px] text-emerald-700 dark:text-[#1DB954]">
                  <Unlock className="w-3.5 h-3.5 shrink-0" />
                  <span>بلافاصله پس از اختصاص پرونده، شماره‌ها و اطلاعات تماس مشتری برای شما نمایش داده می‌شود.</span>
                </div>
              )}
            </div>

            {/* Select Deadline Days */}
            <div>
              <label className="block text-xs font-semibold text-slate-600 dark:text-[#B3B3B3] mb-2">
                مهلت پیگیری اختصاص‌یافته:
              </label>
              <div className="grid grid-cols-3 gap-2">
                {[7, 10, 14].map((d) => (
                  <button
                    key={d}
                    type="button"
                    onClick={() => setClaimDurationDays(d)}
                    className={`py-2 rounded-xl text-xs font-bold border transition-all ${
                      claimDurationDays === d
                        ? 'bg-emerald-600 dark:bg-[#1DB954] text-white dark:text-black border-emerald-600 dark:border-[#1DB954] shadow-md shadow-emerald-500/20 dark:shadow-[#1DB954]/20'
                        : 'bg-slate-50 dark:bg-[#141414] text-slate-700 dark:text-[#B3B3B3] border-slate-200 dark:border-[#282828] hover:border-slate-300 dark:hover:border-[#383838]'
                    }`}
                  >
                    {toPersianDigits(d)} روزه
                  </button>
                ))}
              </div>
              <p className="text-[11px] text-slate-500 dark:text-[#777] mt-1.5">
                پس از گذشت این مدت، در صورت عدم ثبت قرارداد مجدداً به حوضچه مشتریان آزاد بازمی‌گردد.
              </p>
            </div>

            {/* Confirm Actions */}
            <div className="flex justify-end gap-2 pt-3 border-t border-slate-200 dark:border-[#282828]">
              <button
                type="button"
                onClick={() => setClaimingCustomer(null)}
                disabled={isProcessingClaim}
                className="px-4 py-2 rounded-xl bg-slate-100 dark:bg-[#242424] hover:bg-slate-200 dark:hover:bg-[#2c2c2c] text-slate-700 dark:text-white text-xs font-bold transition-colors"
              >
                انصراف
              </button>
              <button
                type="button"
                onClick={handleConfirmClaim}
                disabled={isProcessingClaim}
                className="px-5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 dark:bg-[#1DB954] dark:hover:bg-[#1ed760] text-white dark:text-black font-bold text-xs transition-all shadow-lg shadow-emerald-500/20 dark:shadow-[#1DB954]/20 flex items-center gap-1.5"
              >
                {isProcessingClaim ? (
                  <>
                    <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                    <span>در حال اختصاص...</span>
                  </>
                ) : (
                  <>
                    <CheckCircle2 className="w-3.5 h-3.5" />
                    <span>تایید و برداشت پرونده</span>
                  </>
                )}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ------------------------------------------------------------- */}
      {/* 5. MODAL: Admin Limit Setting                                  */}
      {/* ------------------------------------------------------------- */}
      {isEditingLimit && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 dark:bg-black/80 backdrop-blur-sm p-4 animate-in fade-in duration-200">
          <div className="bg-white dark:bg-[#181818] border border-slate-200 dark:border-[#282828] rounded-2xl max-w-sm w-full p-5 space-y-4 shadow-2xl">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 dark:border-[#282828] pb-3">
              <h3 className="text-sm font-bold text-slate-900 dark:text-white flex items-center gap-2">
                <Settings className="w-4 h-4 text-emerald-600 dark:text-[#1DB954]" />
                <span>تنظیم سقف سهمیه برداشت آزاد</span>
              </h3>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={handleSaveClaimLimit}
                  className="px-3.5 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 dark:bg-[#1DB954] dark:hover:bg-[#1ed760] text-white dark:text-black text-xs font-bold cursor-pointer"
                >
                  ذخیره تغییرات
                </button>
                <button onClick={() => setIsEditingLimit(false)} className="text-slate-400 hover:text-slate-700 dark:text-[#888] dark:hover:text-white">
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-600 dark:text-[#B3B3B3] mb-1.5">
                حداکثر پرونده فعال بدون موفقیت (سقف سهمیه):
              </label>
              <input
                type="text"
                inputMode="numeric"
                pattern="[0-9]*"
                dir="ltr"
                value={tempLimit === 0 ? '' : String(tempLimit)}
                placeholder="20"
                onChange={(e) => {
                  const d = sanitizeDigits(e.target.value);
                  setTempLimit(d ? Math.min(200, parseInt(d, 10)) : 0);
                }}
                onFocus={(e) => handleNumericFocus(e, () => setTempLimit(0))}
                className="w-full h-10 px-3 bg-slate-50 dark:bg-[#141414] border border-slate-300 dark:border-[#282828] rounded-xl text-slate-900 dark:text-white font-mono tabular-nums text-sm focus:border-emerald-600 dark:focus:border-[#1DB954] focus:outline-none"
              />
              <p className="text-[11px] text-slate-500 dark:text-[#777] mt-1.5">
                تعداد پرونده‌های آزادی که هر بازاریاب قبل از ثبت حداقل ۱ قرارداد موفق می‌تواند همزمان به خود اختصاص دهد (پیش‌فرض: ۲۰).
              </p>
            </div>

            <div className="flex justify-end gap-2 pt-2 border-t border-slate-200 dark:border-[#282828]">
              <button
                type="button"
                onClick={() => setIsEditingLimit(false)}
                className="px-4 py-2 rounded-xl bg-slate-100 dark:bg-[#242424] hover:bg-slate-200 dark:hover:bg-[#2c2c2c] text-slate-700 dark:text-white text-xs font-bold"
              >
                انصراف
              </button>
              <button
                type="button"
                onClick={handleSaveClaimLimit}
                className="px-5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 dark:bg-[#1DB954] dark:hover:bg-[#1ed760] text-white dark:text-black text-xs font-bold"
              >
                ذخیره تغییرات
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
