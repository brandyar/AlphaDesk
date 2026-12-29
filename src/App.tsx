import React, { useState, useEffect, useRef, useCallback } from 'react';
import {
  LayoutDashboard,
  Users,
  Unlock,
  MessageSquareText,
  ClipboardCheck,
  BarChart3,
  User,
  CheckCircle,
  AlertCircle,
  Info,
  X,
  Building2,
  Plus,
  Edit2,
  Maximize2,
  AlertTriangle,
  CreditCard,
  ShieldCheck,
  ArrowRightCircle,
  Loader2,
} from 'lucide-react';
import { Sidebar, NavTab } from './components/Sidebar';
import { Header } from './components/Header';
import { DashboardView, DashboardSkeleton } from './components/DashboardView';
import { CustomersView } from './components/CustomersView';
import { FreeCustomersView } from './components/FreeCustomersView';
import { ReportsView } from './components/ReportsView';
import { AnalyticsView } from './components/AnalyticsView';
import { AdminReportsView } from './components/AdminReportsView';
import { PersonalPortalView, PortalTab } from './components/PersonalPortalView';
import { TeamManagementView } from './components/TeamManagementView';
import { PayrollView } from './components/PayrollView';
import { CustomerModal } from './components/CustomerModal';

import { CustomerDetailModal } from './components/CustomerDetailModal';
import { AddReportModal } from './components/AddReportModal';
import { QuickAddCustomerModal, QuickAddCustomerPayload } from './components/QuickAddCustomerModal';
import { MergeCustomersModal } from './components/MergeCustomersModal';
import { AuthModal } from './components/AuthModal';
import { TenantsManagementModal } from './components/TenantsManagementModal';
import { TenantsManagementView } from './components/TenantsManagementView';
import { ServiceStoreModal, PaymentResultModal } from './components/ServiceStoreModal';
import { ConsultationRequestPage } from './components/ConsultationRequestPage';
import { SubscriptionBillingView } from './components/SubscriptionBillingView';
import { SaaSAdminView } from './components/SaaSAdminView';
import { ErrorBoundary } from './components/ErrorBoundary';
import { OfflineIndicator } from './components/OfflineIndicator';
import { syncPersonnelAvatarRegistry, PersonnelAvatar } from './components/PersonnelAvatar';

import {
  Customer,
  CustomerContact,
  CustomerReport,
  AdministrativeReport,
  Personnel,
  BffStatus,
  AuthUser,
  AuthResponse,
  ImpersonationInfo,
  LeaveRequest,
  SalaryAdvanceRequest,
  RequestStatus,
  UserProfileUpdatePayload,
  PasswordChangePayload,
  TeamSubTab,
  CreateColleaguePayload,
  Tenant,
} from './types';

import {
  fetchCustomers,
  fetchCustomerById,
  createCustomer,
  updateCustomer,
  deleteCustomer,
  reassignCustomer,
  claimFreeCustomer,
  mergeCustomers,
  createCustomerContact,
  fetchCustomerReports,
  createCustomerReport,
  fetchAdminReports,
  createAdminReport,
  updateAdminReport,
  fetchPersonnel,
  createPersonnel,
  updatePersonnel,
  deletePersonnel,
  bulkExtendOwnership,
  bulkSwitchOwnership,
  fetchBffStatus,
  setApiPersonnelContext,
  getStoredAuthSession,
  getAuthSessionEpoch,
  saveAuthSession,
  clearAuthSession,
  logoutUser,
  logoutAllUsers,
  fetchLeaveRequests,
  createLeaveRequest,
  updateLeaveRequestStatus,
  deleteLeaveRequest,
  fetchAdvanceRequests,
  createAdvanceRequest,
  updateAdvanceRequestStatus,
  deleteAdvanceRequest,
  updateUserProfile,
  uploadAvatar,
  changeUserPassword,
  fetchTenants,
  fetchTenantSettings,
  getActiveTenantId,
  setActiveTenantId,
  fetchDashboardSummary,
  DashboardSummary,
  getMe,
  getImpersonationState,
  impersonateColleague,
  stopImpersonation,
  triggerDailyCheckinIfNeeded,
  sendPresenceHeartbeat,
} from './api';
import { matchPersonnelToCustomer, matchPersonnelToReport, getUserAllowedTenants, isTenantIdMatch, isSystemAdminUser, isSuperAdminUser, getStatusTheme, formatStatusLabel, toPersianDigits, isPersonnelNeverExpiring, isCustomerNeverExpiring } from './utils';

export default function App() {
  const [activeTab, setActiveTab] = useState<NavTab>('dashboard');
  const [isMobileMenuOpen, setIsMobileMenuOpen] = useState(false);

  // Authentication State
  const initialSession = getStoredAuthSession();
  const [currentUser, setCurrentUser] = useState<AuthUser | null>(initialSession.user);
  const [impersonationInfo, setImpersonationInfo] = useState<ImpersonationInfo | null>(
    () => initialSession.impersonation || getImpersonationState()
  );
  const [isSwitchingImpersonation, setIsSwitchingImpersonation] = useState<boolean>(false);
  const [isAuthModalOpen, setIsAuthModalOpen] = useState(false);
  const [authFormResetKey, setAuthFormResetKey] = useState(0);
  const authEpochRef = useRef<number>(getAuthSessionEpoch());
  const isSavingCustomerRef = useRef(false);

  // Toast Notifications
  const [toast, setToast] = useState<{ id: number; message: string; type: 'success' | 'error' | 'info' } | null>(null);

  const showToast = (message: string, type: 'success' | 'error' | 'info' = 'success') => {
    const id = Date.now();
    setToast({ id, message, type });
    const duration = type === 'error' ? 8000 : 4500;
    setTimeout(() => {
      setToast((curr) => (curr?.id === id ? null : curr));
    }, duration);
  };

  // Core Data State
  const [customers, setCustomers] = useState<Customer[]>([]);
  const [reports, setReports] = useState<CustomerReport[]>([]);
  const [adminReports, setAdminReports] = useState<AdministrativeReport[]>([]);
  const [leaveRequests, setLeaveRequests] = useState<LeaveRequest[]>([]);
  const [advanceRequests, setAdvanceRequests] = useState<SalaryAdvanceRequest[]>([]);
  const [portalSubTab, setPortalSubTab] = useState<PortalTab>('profile');
  const [teamSubTab, setTeamSubTab] = useState<TeamSubTab>('colleagues_list');
  const [personnelList, setPersonnelList] = useState<Personnel[]>([]);
  const [currentPersonnel, setCurrentPersonnel] = useState<Personnel | null>(initialSession.personnel);
  const [bffStatus, setBffStatus] = useState<BffStatus | null>(null);
  const [dashboardSummary, setDashboardSummary] = useState<DashboardSummary | null>(null);

  // Multi-Tenancy State
  const [tenants, setTenants] = useState<Tenant[]>([]);
  const [activeTenantId, setActiveTenantIdState] = useState<string>(() => {
    const isInitSuper = isSuperAdminUser(initialSession.personnel, initialSession.user);
    const pTenant = initialSession.personnel?.tenant_id || initialSession.user?.tenant_id;
    const storedActive = getActiveTenantId();
    if (!isInitSuper) {
      if (storedActive && storedActive !== 'all') return storedActive;
      if (pTenant) return String(pTenant);
      return 'default';
    }
    return storedActive || 'all';
  });
  const [isTenantsModalOpen, setIsTenantsModalOpen] = useState(false);

  // Dedicated public pricing page route (/pricing, /plans, /subscribe, /store, /buy)
  const isPricingRoute = (): boolean => {
    if (typeof window === 'undefined') return false;
    const normalizedPath = window.location.pathname.replace(/\/+$/, '').toLowerCase();
    if (['/pricing', '/plans', '/subscribe', '/store', '/buy'].includes(normalizedPath)) {
      return true;
    }
    try {
      const params = new URLSearchParams(window.location.search);
      const page = (params.get('page') || '').toLowerCase();
      return page === 'pricing' || page === 'plans' || params.get('pricing') === '1';
    } catch {
      return false;
    }
  };
  const getCycleFromUrl = (): 'monthly' | 'quarterly' | 'yearly' => {
    if (typeof window === 'undefined') return 'monthly';
    try {
      const c = (new URLSearchParams(window.location.search).get('cycle') || '').toLowerCase();
      if (c === 'quarterly' || c === 'yearly') return c;
    } catch {}
    return 'monthly';
  };
  // Dedicated public consultation request page route (/consultation, /consult, /request-consultation, /demo)
  const isConsultationRoute = (): boolean => {
    if (typeof window === 'undefined') return false;
    const normalizedPath = window.location.pathname.replace(/\/+$/, '').toLowerCase();
    if (['/consultation', '/consult', '/request-consultation', '/demo'].includes(normalizedPath)) {
      return true;
    }
    try {
      const params = new URLSearchParams(window.location.search);
      const page = (params.get('page') || '').toLowerCase();
      return (
        page === 'consultation' ||
        page === 'consult' ||
        page === 'demo' ||
        params.get('consultation') === '1'
      );
    } catch {
      return false;
    }
  };
  const getPlanHintFromUrl = (): string => {
    if (typeof window === 'undefined') return '';
    try {
      return (new URLSearchParams(window.location.search).get('plan') || '').trim();
    } catch {
      return '';
    }
  };

  const [isPricingPage, setIsPricingPage] = useState<boolean>(() => isPricingRoute());
  const [pricingInitialCycle, setPricingInitialCycle] = useState<'monthly' | 'quarterly' | 'yearly'>(() =>
    getCycleFromUrl()
  );
  const [isConsultationPage, setIsConsultationPage] = useState<boolean>(() => isConsultationRoute());
  const [consultationPlanHint, setConsultationPlanHint] = useState<string>(() => getPlanHintFromUrl());

  const openPricingPage = useCallback(() => {
    setIsConsultationPage(false);
    setIsPricingPage(true);
    setPricingInitialCycle('monthly');
    try {
      if (!isPricingRoute()) {
        window.history.pushState({ page: 'pricing' }, '', '/pricing');
      }
    } catch {}
  }, []);

  const closePricingPage = useCallback(() => {
    setIsPricingPage(false);
    try {
      if (isPricingRoute()) {
        window.history.pushState({}, '', '/');
      }
    } catch {}
  }, []);

  const openConsultationPage = useCallback((planHint?: string) => {
    setIsPricingPage(false);
    setIsConsultationPage(true);
    setConsultationPlanHint(planHint || '');
    try {
      const targetUrl = planHint
        ? `/consultation?plan=${encodeURIComponent(planHint)}`
        : '/consultation';
      if (!isConsultationRoute() || planHint) {
        window.history.pushState({ page: 'consultation' }, '', targetUrl);
      }
    } catch {}
  }, []);

  const closeConsultationPage = useCallback(() => {
    setIsConsultationPage(false);
    try {
      if (isConsultationRoute()) {
        window.history.pushState({}, '', '/');
      }
    } catch {}
  }, []);

  useEffect(() => {
    const handlePopState = () => {
      setIsPricingPage(isPricingRoute());
      setPricingInitialCycle(getCycleFromUrl());
      setIsConsultationPage(isConsultationRoute());
      setConsultationPlanHint(getPlanHintFromUrl());
    };
    window.addEventListener('popstate', handlePopState);
    return () => window.removeEventListener('popstate', handlePopState);
  }, []);

  // SaaS Service Store & Payment Callback Receipt Modals
  const [serviceStoreModal, setServiceStoreModal] = useState<{
    isOpen: boolean;
    mode: 'new_tenant' | 'renewal' | 'upgrade';
    tenant: Tenant | null;
  }>({ isOpen: false, mode: 'new_tenant', tenant: null });
  const [paymentResult, setPaymentResult] = useState<{
    orderCode: string | null;
    statusHint: string | null;
  }>({ orderCode: null, statusHint: null });

  // Detect Zarinpal callback redirect params (?billing_result=1&order=...&status=...)
  useEffect(() => {
    try {
      const params = new URLSearchParams(window.location.search);
      if (params.get('billing_result') === '1' || params.get('order')) {
        const orderCode = params.get('order');
        const statusHint = params.get('status');
        if (orderCode || statusHint) {
          setPaymentResult({ orderCode, statusHint });
          params.delete('billing_result');
          params.delete('order');
          params.delete('status');
          const nextSearch = params.toString();
          const cleanUrl = `${window.location.pathname}${nextSearch ? `?${nextSearch}` : ''}`;
          window.history.replaceState({}, '', cleanUrl);
        }
      }
    } catch {
      // ignore URL parsing errors
    }
  }, []);

  // Filters & Search
  const [searchQuery, setSearchQuery] = useState('');
  const [globalSearchQuery, setGlobalSearchQuery] = useState('');
  const [externalCustomerSearch, setExternalCustomerSearch] = useState<string | undefined>(undefined);
  const [selectedMarketerId, setSelectedMarketerId] = useState<string>('همه');
  const [statusFilter, setStatusFilter] = useState<string>('همه');
  const [showExpiredOnly, setShowExpiredOnly] = useState(false);

  // Modals State
  const [activeCustomerModalId, setActiveCustomerModalId] = useState<string | null>(null);
  const [highlightedReportTarget, setHighlightedReportTarget] = useState<{
    reportId: string;
    nonce: number;
  } | null>(null);
  const [justClaimedCustomerId, setJustClaimedCustomerId] = useState<string | null>(null);
  const [minimizedCustomerIds, setMinimizedCustomerIds] = useState<string[]>([]);
  const [customerModalCache, setCustomerModalCache] = useState<Record<string, Customer>>({});
  const [loadingCustomerModalId, setLoadingCustomerModalId] = useState<string | null>(null);
  const [customerModalLoadError, setCustomerModalLoadError] = useState<string | null>(null);
  const customerModalFetchSeqRef = useRef(0);
  const [isCustomerModalOpen, setIsCustomerModalOpen] = useState(false);
  const [editingCustomer, setEditingCustomer] = useState<Customer | null>(null);
  const [isAddReportModalOpen, setIsAddReportModalOpen] = useState(false);
  const [isQuickAddModalOpen, setIsQuickAddModalOpen] = useState(false);
  const [quickAddInitialPhone, setQuickAddInitialPhone] = useState<string | undefined>(undefined);
  const [reportPreselectedCustomerId, setReportPreselectedCustomerId] = useState<string | undefined>(undefined);
  const [reportPreselectedCustomer, setReportPreselectedCustomer] = useState<Customer | null>(null);
  const [reportLockCustomer, setReportLockCustomer] = useState<boolean>(false);
  const [reportInitialPhone, setReportInitialPhone] = useState<string | undefined>(undefined);
  const [isMergeModalOpen, setIsMergeModalOpen] = useState(false);
  const [mergeInitialCustomerIds, setMergeInitialCustomerIds] = useState<string[]>([]);

  const [loading, setLoading] = useState<boolean>(() => !initialSession.user);
  const [tenantUnitSalesMap, setTenantUnitSalesMap] = useState<Record<string, boolean>>({});

  // Load and refresh per-tenant unit sales commission settings
  const loadTenantUnitSalesSettings = React.useCallback(async () => {
    try {
      const res = await fetchTenantSettings('all');
      const map: Record<string, boolean> = {};
      if (Array.isArray(res?.items)) {
        for (const item of res.items) {
          const tKey = String(item.tenant_id || 'default');
          const enabled = Boolean(item.enable_unit_sales_commission);
          map[tKey] = enabled;
          if (tKey === '1') map['default'] = enabled;
          if (tKey === 'default') map['1'] = enabled;
        }
      } else if (res?.tenant_id) {
        const tKey = String(res.tenant_id);
        const enabled = Boolean(res.enable_unit_sales_commission);
        map[tKey] = enabled;
        if (tKey === '1') map['default'] = enabled;
        if (tKey === 'default') map['1'] = enabled;
      }
      setTenantUnitSalesMap(map);
    } catch {
      // ignore non-fatal tenant setting fetch errors
    }
  }, []);

  useEffect(() => {
    loadTenantUnitSalesSettings();
    const onSettingsUpdated = () => {
      loadTenantUnitSalesSettings();
    };
    window.addEventListener('crm_tenant_settings_updated', onSettingsUpdated);
    return () => {
      window.removeEventListener('crm_tenant_settings_updated', onSettingsUpdated);
    };
  }, [loadTenantUnitSalesSettings, activeTenantId, currentUser?.id]);

  // Keep global colleague avatar registry synchronized for all views
  useEffect(() => {
    syncPersonnelAvatarRegistry(personnelList, [currentPersonnel, currentUser]);
  }, [personnelList, currentPersonnel, currentUser]);

  const activeTenantUnitSalesEnabled = React.useMemo(() => {
    if (activeTenantId === 'all') {
      return Object.values(tenantUnitSalesMap).some(Boolean);
    }
    return Boolean(tenantUnitSalesMap[String(activeTenantId)]);
  }, [activeTenantId, tenantUnitSalesMap]);

  // Load and refresh tenants
  const loadTenants = async () => {
    try {
      const data = await fetchTenants();
      setTenants(data);
    } catch (err) {
      console.warn('Failed to load tenants:', err);
    }
  };

  const canViewAllCustomers = Boolean(
    currentPersonnel
      ? (currentPersonnel.role === 'admin' ||
         currentPersonnel.role === 'sales_manager' ||
         currentPersonnel.permissions?.can_view_all_customers === true)
      : currentUser?.is_admin
  );

  const isCurrentUserAdmin = Boolean(
    currentPersonnel
      ? (currentPersonnel.role === 'admin' || currentPersonnel.permissions?.can_manage_personnel === true)
      : Boolean(currentUser?.is_admin && currentUser?.app_role === 'admin')
  );

  const isSuperAdmin = isSuperAdminUser(currentPersonnel, currentUser);
  const isStrictAdmin = isSystemAdminUser(currentPersonnel, currentUser);

  const canAccessTenantsTab = isSuperAdmin;
  const canAccessSaasAdminTab = isSuperAdmin;

  const [isTabPending, startTabTransition] = React.useTransition();

  // Keep global state synchronized when a Super Admin edits/deletes a negotiation or daily report
  useEffect(() => {
    const onReportSaved = (e: any) => {
      const saved: CustomerReport | undefined = e?.detail;
      if (!saved || !saved.id) return;
      const savedId = String(saved.id);
      const custId =
        typeof saved.customer_id === 'object' && saved.customer_id !== null
          ? String((saved.customer_id as any).id || '')
          : String(saved.customer_id || '');
      setReports((prev) =>
        prev.some((r) => String(r.id) === savedId)
          ? prev.map((r) => (String(r.id) === savedId ? { ...r, ...saved } : r))
          : prev
      );
      if (custId) {
        setCustomerModalCache((prev) => {
          const cached = prev[custId];
          if (!cached || !Array.isArray(cached.reports)) return prev;
          return {
            ...prev,
            [custId]: {
              ...cached,
              reports: cached.reports.map((r) =>
                String(r.id) === savedId ? { ...r, ...saved } : r
              ),
            },
          };
        });
      }
    };

    const onReportDeleted = (e: any) => {
      const deletedId = String(e?.detail?.id || '');
      if (!deletedId) return;
      setReports((prev) => prev.filter((r) => String(r.id) !== deletedId));
      setCustomerModalCache((prev) => {
        let changed = false;
        const next: Record<string, Customer> = {};
        for (const [cid, cust] of Object.entries(prev)) {
          if (Array.isArray(cust.reports) && cust.reports.some((r) => String(r.id) === deletedId)) {
            changed = true;
            next[cid] = {
              ...cust,
              reports: cust.reports.filter((r) => String(r.id) !== deletedId),
            };
          } else {
            next[cid] = cust;
          }
        }
        return changed ? next : prev;
      });
      fetchDashboardSummary().then(setDashboardSummary).catch(() => {});
    };

    const onAdminReportDeleted = (e: any) => {
      const deletedId = String(e?.detail?.id || '');
      if (!deletedId) return;
      setAdminReports((prev) => prev.filter((r) => String(r.id) !== deletedId));
    };

    window.addEventListener('crm_report_saved', onReportSaved);
    window.addEventListener('crm_report_deleted', onReportDeleted);
    window.addEventListener('crm_admin_report_deleted', onAdminReportDeleted);
    return () => {
      window.removeEventListener('crm_report_saved', onReportSaved);
      window.removeEventListener('crm_report_deleted', onReportDeleted);
      window.removeEventListener('crm_admin_report_deleted', onAdminReportDeleted);
    };
  }, []);

  // Broadcast live presence heartbeat (who is online & what they are doing)
  useEffect(() => {
    if (!currentUser) return;

    const TAB_ACTIVITY: Record<string, string> = {
      dashboard: 'در حال مشاهده داشبورد',
      customers: 'در حال مشاهده لیست مشتریان',
      customer_detail: 'در حال مشاهده پرونده مشتری',
      free_customers: 'در حال بررسی حوضچه مشتریان آزاد',
      reports: 'در حال بررسی گزارش‌های مذاکره',
      analytics: 'در حال مشاهده گزارشات نموداری',
      cold_leads: 'در حال بررسی بانک شماره‌های اولیه',
      admin_reports: 'در حال مشاهده گزارش عملکرد پرسنل',
      team: 'در حال مدیریت تیم و کاربران',
      personal_portal: 'در حال کار با پنل شخصی',
      payroll: 'در حال کار با بخش حقوق و پورسانت',
      tenants: 'در حال مدیریت سازمان‌ها',
      subscription: 'در حال مشاهده اشتراک و صورتحساب',
      saas_admin: 'در حال کار با پنل مدیریت پلتفرم',
    };

    const getActivityPayload = () => {
      let activity = TAB_ACTIVITY[activeTab] || 'فعال در سامانه';
      let detail = '';

      if (isQuickAddModalOpen) {
        activity = 'در حال افزودن سریع شماره جدید';
      } else if (isAddReportModalOpen) {
        activity = 'در حال ثبت گزارش مذاکره';
        const c =
          reportPreselectedCustomer ||
          (reportPreselectedCustomerId
            ? customerModalCache[reportPreselectedCustomerId] ||
              customers.find((x) => String(x.id) === String(reportPreselectedCustomerId))
            : undefined);
        if (c?.company_name || c?.manager_name) {
          detail = `مشتری: ${c.company_name || c.manager_name}`;
        }
      } else if (isCustomerModalOpen) {
        activity = editingCustomer ? 'در حال ویرایش پرونده مشتری' : 'در حال ثبت مشتری جدید';
        if (editingCustomer?.company_name || editingCustomer?.manager_name) {
          detail = `مشتری: ${editingCustomer.company_name || editingCustomer.manager_name}`;
        }
      } else if (isMergeModalOpen) {
        activity = 'در حال ادغام پرونده‌های مشتریان';
      } else if (activeCustomerModalId || activeTab === ('customer_detail' as NavTab)) {
        activity = 'در حال مشاهده پرونده مشتری';
        const c = activeCustomerModalId
          ? customerModalCache[activeCustomerModalId] ||
            customers.find((x) => String(x.id) === String(activeCustomerModalId))
          : undefined;
        if (c?.company_name || c?.manager_name) {
          detail = `مشتری: ${c.company_name || c.manager_name}`;
        }
      }

      return { tab: activeTab, activity, detail };
    };

    const sendNow = () => {
      if (document.visibilityState === 'visible') {
        sendPresenceHeartbeat(getActivityPayload());
      }
    };

    sendNow();
    const interval = setInterval(sendNow, 25000);
    const onVisibilityChange = () => {
      if (document.visibilityState === 'visible') sendNow();
    };
    document.addEventListener('visibilitychange', onVisibilityChange);

    return () => {
      clearInterval(interval);
      document.removeEventListener('visibilitychange', onVisibilityChange);
    };
  }, [
    currentUser,
    activeTab,
    activeTenantId,
    isQuickAddModalOpen,
    isAddReportModalOpen,
    isCustomerModalOpen,
    isMergeModalOpen,
    editingCustomer,
    activeCustomerModalId,
    reportPreselectedCustomerId,
    reportPreselectedCustomer,
    customerModalCache,
    customers,
  ]);

  // Keep global state synchronized when a Super Admin edits/deletes a negotiation or daily report
  useEffect(() => {
    const onReportSaved = (e: any) => {
      const saved: CustomerReport | undefined = e?.detail;
      if (!saved || !saved.id) return;
      const savedId = String(saved.id);
      const custId =
        typeof saved.customer_id === 'object' && saved.customer_id !== null
          ? String((saved.customer_id as any).id || '')
          : String(saved.customer_id || '');
      setReports((prev) =>
        prev.some((r) => String(r.id) === savedId)
          ? prev.map((r) => (String(r.id) === savedId ? { ...r, ...saved } : r))
          : prev
      );
      if (custId) {
        setCustomerModalCache((prev) => {
          const cached = prev[custId];
          if (!cached || !Array.isArray(cached.reports)) return prev;
          return {
            ...prev,
            [custId]: {
              ...cached,
              reports: cached.reports.map((r) =>
                String(r.id) === savedId ? { ...r, ...saved } : r
              ),
            },
          };
        });
      }
    };

    const onReportDeleted = (e: any) => {
      const deletedId = String(e?.detail?.id || '');
      if (!deletedId) return;
      setReports((prev) => prev.filter((r) => String(r.id) !== deletedId));
      setCustomerModalCache((prev) => {
        let changed = false;
        const next: Record<string, Customer> = {};
        for (const [cid, cust] of Object.entries(prev)) {
          if (Array.isArray(cust.reports) && cust.reports.some((r) => String(r.id) === deletedId)) {
            changed = true;
            next[cid] = {
              ...cust,
              reports: cust.reports.filter((r) => String(r.id) !== deletedId),
            };
          } else {
            next[cid] = cust;
          }
        }
        return changed ? next : prev;
      });
      fetchDashboardSummary().then(setDashboardSummary).catch(() => {});
    };

    const onAdminReportDeleted = (e: any) => {
      const deletedId = String(e?.detail?.id || '');
      if (!deletedId) return;
      setAdminReports((prev) => prev.filter((r) => String(r.id) !== deletedId));
    };

    window.addEventListener('crm_report_saved', onReportSaved);
    window.addEventListener('crm_report_deleted', onReportDeleted);
    window.addEventListener('crm_admin_report_deleted', onAdminReportDeleted);
    return () => {
      window.removeEventListener('crm_report_saved', onReportSaved);
      window.removeEventListener('crm_report_deleted', onReportDeleted);
      window.removeEventListener('crm_admin_report_deleted', onAdminReportDeleted);
    };
  }, []);

  // Broadcast live presence heartbeat (who is online & what they are doing)
  useEffect(() => {
    if (!currentUser) return;

    const TAB_ACTIVITY: Record<string, string> = {
      dashboard: 'در حال مشاهده داشبورد',
      customers: 'در حال مشاهده لیست مشتریان',
      customer_detail: 'در حال مشاهده پرونده مشتری',
      free_customers: 'در حال بررسی حوضچه مشتریان آزاد',
      reports: 'در حال بررسی گزارش‌های مذاکره',
      analytics: 'در حال مشاهده گزارشات نموداری',
      cold_leads: 'در حال بررسی بانک شماره‌های اولیه',
      admin_reports: 'در حال مشاهده گزارش عملکرد پرسنل',
      team: 'در حال مدیریت تیم و کاربران',
      personal_portal: 'در حال کار با پنل شخصی',
      payroll: 'در حال کار با بخش حقوق و پورسانت',
      tenants: 'در حال مدیریت سازمان‌ها',
      subscription: 'در حال مشاهده اشتراک و صورتحساب',
      saas_admin: 'در حال کار با پنل مدیریت پلتفرم',
    };

    const getActivityPayload = () => {
      let activity = TAB_ACTIVITY[activeTab] || 'فعال در سامانه';
      let detail = '';

      if (isQuickAddModalOpen) {
        activity = 'در حال افزودن سریع شماره جدید';
      } else if (isAddReportModalOpen) {
        activity = 'در حال ثبت گزارش مذاکره';
        const c =
          reportPreselectedCustomer ||
          (reportPreselectedCustomerId
            ? customerModalCache[reportPreselectedCustomerId] ||
              customers.find((x) => String(x.id) === String(reportPreselectedCustomerId))
            : undefined);
        if (c?.company_name || c?.manager_name) {
          detail = `مشتری: ${c.company_name || c.manager_name}`;
        }
      } else if (isCustomerModalOpen) {
        activity = editingCustomer ? 'در حال ویرایش پرونده مشتری' : 'در حال ثبت مشتری جدید';
        if (editingCustomer?.company_name || editingCustomer?.manager_name) {
          detail = `مشتری: ${editingCustomer.company_name || editingCustomer.manager_name}`;
        }
      } else if (isMergeModalOpen) {
        activity = 'در حال ادغام پرونده‌های مشتریان';
      } else if (activeCustomerModalId || activeTab === ('customer_detail' as NavTab)) {
        activity = 'در حال مشاهده پرونده مشتری';
        const c = activeCustomerModalId
          ? customerModalCache[activeCustomerModalId] ||
            customers.find((x) => String(x.id) === String(activeCustomerModalId))
          : undefined;
        if (c?.company_name || c?.manager_name) {
          detail = `مشتری: ${c.company_name || c.manager_name}`;
        }
      }

      return { tab: activeTab, activity, detail };
    };

    const sendNow = () => {
      if (document.visibilityState === 'visible') {
        sendPresenceHeartbeat(getActivityPayload());
      }
    };

    sendNow();
    const interval = setInterval(sendNow, 25000);
    const onVisibilityChange = () => {
      if (document.visibilityState === 'visible') sendNow();
    };
    document.addEventListener('visibilitychange', onVisibilityChange);

    return () => {
      clearInterval(interval);
      document.removeEventListener('visibilitychange', onVisibilityChange);
    };
  }, [
    currentUser,
    activeTab,
    activeTenantId,
    isQuickAddModalOpen,
    isAddReportModalOpen,
    isCustomerModalOpen,
    isMergeModalOpen,
    editingCustomer,
    activeCustomerModalId,
    reportPreselectedCustomerId,
    reportPreselectedCustomer,
    customerModalCache,
    customers,
  ]);

  const handleNavigateToTab = (tab: NavTab, sub?: string) => {
    if ((tab === 'tenants' || tab === 'saas_admin') && !isSuperAdmin) {
      showToast('فقط سوپر ادمین مجاز به مشاهده و مدیریت کل سازمان‌ها و فروش سرویس است.', 'error');
      return;
    }
    if (tab === 'subscription' && !isStrictAdmin) {
      showToast('فقط مدیر سازمان مجاز به مشاهده اشتراک و صورت‌حساب است.', 'error');
      return;
    }
    startTabTransition(() => {
      setActiveTab(tab);
      if (tab === 'personal_portal' && sub) setPortalSubTab(sub as PortalTab);
      if (tab === 'team' && sub) setTeamSubTab(sub as TeamSubTab);
    });
    setIsMobileMenuOpen(false);
  };

  const handleSelectTenant = (tenantId: string) => {
    const cleanTenantId = String(tenantId || '').trim();
    const allowed = getUserAllowedTenants(currentPersonnel, currentUser, tenants);

    if (cleanTenantId === 'all' && !isSuperAdmin) {
      showToast('فقط سوپر ادمین مجاز به مشاهده تجمیعی همه سازمان‌ها است.', 'error');
      return;
    }

    const matchedTenant = allowed.find((t) => isTenantIdMatch(t.id, cleanTenantId, t.slug));
    const isAllowed =
      (cleanTenantId === 'all' && isSuperAdmin) ||
      Boolean(matchedTenant) ||
      (isSuperAdmin && tenants.some((t) => isTenantIdMatch(t.id, cleanTenantId, t.slug)));

    if (!isAllowed) {
      showToast('شما به سازمان انتخاب‌شده دسترسی ندارید.', 'error');
      return;
    }

    const normalizedTenantId =
      cleanTenantId === 'all' ? 'all' : matchedTenant ? String(matchedTenant.id) : cleanTenantId;
    const target = tenants.find((t) => isTenantIdMatch(t.id, normalizedTenantId, t.slug));
    const name =
      normalizedTenantId === 'all'
        ? 'همه سازمان‌ها (تجمیعی)'
        : target?.name || 'سازمان منتخب';

    setActiveTenantId(normalizedTenantId, normalizedTenantId === 'all' ? undefined : name);
    setActiveTenantIdState(normalizedTenantId);

    // Immediately clear tenant-scoped state so stale records from the previous organization never linger
    setCustomers([]);
    setReports([]);
    setAdminReports([]);
    setLeaveRequests([]);
    setAdvanceRequests([]);
    setDashboardSummary(null);
    setSelectedMarketerId('همه');

    window.dispatchEvent(new CustomEvent('crm_tenant_changed', { detail: { tenantId: normalizedTenantId } }));
    showToast(`سازمان فعال: ${name}`, 'success');
    loadAllData(currentPersonnel, currentUser, { forceRefresh: true });
  };

  // Versioned fetch token to cancel stale concurrent requests cleanly
  const fetchVersionRef = useRef(0);
  const activeLoadPromiseRef = useRef<Promise<void> | null>(null);
  const hasCompletedInitialLoadRef = useRef(false);
  const lastBackgroundSyncAtRef = useRef<number>(Date.now());
  const isBackgroundSyncInFlightRef = useRef<boolean>(false);
  const syncContextRef = useRef<{
    currentPersonnel: Personnel | null;
    currentUser: AuthUser | null;
    activeTab: NavTab;
  }>({ currentPersonnel, currentUser, activeTab });
  syncContextRef.current = { currentPersonnel, currentUser, activeTab };

  // Initial & Reactive Data Load with intelligent user-scoped querying and caching
  const loadAllData = async (
    activeP?: Personnel | null,
    activeUser?: AuthUser | null,
    options?: { forceRefresh?: boolean; silent?: boolean }
  ): Promise<void> => {
    const forceRefresh = Boolean(options?.forceRefresh);
    const silent = Boolean(options?.silent);

    // Never run authenticated data fetches when explicitly logged out
    if (activeP === null && activeUser === null) {
      return;
    }

    const storedNow = getStoredAuthSession();
    const targetUser = activeUser !== undefined ? activeUser : currentUser;
    if (!targetUser && !storedNow.token && !storedNow.user) {
      return;
    }

    // Reuse in-flight promise to avoid duplicate concurrent loading cascades (unless force-refreshing e.g. tenant switch)
    if (!forceRefresh && activeLoadPromiseRef.current) {
      return activeLoadPromiseRef.current;
    }

    const currentVersion = ++fetchVersionRef.current;
    const startedAuthEpoch = authEpochRef.current;
    if (!silent && !hasCompletedInitialLoadRef.current && (!customers || customers.length === 0) && !currentUser) {
      setLoading(true);
    }

    const loadPromise = (async () => {
      try {
        const targetPContext = activeP !== undefined ? activeP : currentPersonnel;

        // 1. Fetch Core Metadata (personnel, tenants, status, summary, leave & advance requests, customers, reports)
        const [pData, tData, bStatus, dSummary, lData, aData, cData, rData] = await Promise.all([
          fetchPersonnel().catch(() => null),
          fetchTenants().catch(() => null),
          fetchBffStatus().catch(() => null),
          fetchDashboardSummary().catch(() => null),
          fetchLeaveRequests().catch(() => null),
          fetchAdvanceRequests().catch(() => null),
          fetchCustomers({ limit: 50 }).catch(() => null),
          fetchCustomerReports({ page: 1, limit: 10 }).catch(() => null),
        ]);

        // If a newer fetch was started or user logged out/switched account in the meantime, discard stale results
        if (currentVersion !== fetchVersionRef.current || startedAuthEpoch !== authEpochRef.current) return;
        const latestSession = getStoredAuthSession();
        if (!latestSession.token && !latestSession.user) return;

        const safePersonnel = Array.isArray(pData) ? pData : [];
        const safeTenants = Array.isArray(tData) ? tData : [];

        if (Array.isArray(pData) && (forceRefresh || silent || pData.length > 0)) setPersonnelList(pData);
        if (Array.isArray(tData) && tData.length > 0) setTenants(tData);
        if (bStatus) setBffStatus(bStatus);
        if (dSummary) setDashboardSummary(dSummary);
        if (Array.isArray(lData) && (forceRefresh || silent || lData.length > 0 || leaveRequests.length === 0)) setLeaveRequests(lData);
        if (Array.isArray(aData) && (forceRefresh || silent || aData.length > 0 || advanceRequests.length === 0)) setAdvanceRequests(aData);
        if (Array.isArray(cData) && (forceRefresh || silent || cData.length > 0 || customers.length === 0)) setCustomers(cData);
        if (Array.isArray(rData) && (forceRefresh || silent || rData.length > 0 || reports.length === 0)) setReports(rData);

        lastBackgroundSyncAtRef.current = Date.now();
        if (silent) {
          window.dispatchEvent(new CustomEvent('crm_background_refresh'));
        }

        // Accurately match logged-in user to their specific personnel record
        let targetPersonnel = activeP !== undefined ? activeP : null;
        if (!targetPersonnel && targetUser) {
          targetPersonnel = safePersonnel.find(
            (p) =>
              (targetUser.email && p.email?.toLowerCase() === targetUser.email?.toLowerCase()) ||
              (targetUser.id && (p.id === targetUser.id || p.user_id === targetUser.id))
          ) || null;
        }
        if (!targetPersonnel && targetPContext && targetUser) {
          targetPersonnel = safePersonnel.find((p) => p.id === targetPContext.id) || targetPContext;
        }

        if (targetPersonnel && startedAuthEpoch === authEpochRef.current) {
          if (targetPersonnel.status === 'inactive' || targetPersonnel.active === false) {
            showToast('حساب کاربری شما توسط مدیریت غیرفعال شده است.', 'error');
            handleLogout();
            return;
          }

          const effectiveAvatar =
            targetPersonnel?.profile_image ||
            targetPersonnel?.avatar ||
            targetUser?.avatar ||
            currentUser?.avatar ||
            '';
          if (effectiveAvatar) {
            targetPersonnel = { ...targetPersonnel, profile_image: effectiveAvatar, avatar: effectiveAvatar };
          }

          if (!currentPersonnel || currentPersonnel.id !== targetPersonnel.id || currentPersonnel.role !== targetPersonnel.role) {
            setCurrentPersonnel(targetPersonnel);
            setApiPersonnelContext(targetPersonnel);
          }

          if (effectiveAvatar && (!currentUser?.avatar || currentUser.avatar !== effectiveAvatar)) {
            setCurrentUser((prev) => (prev ? { ...prev, avatar: effectiveAvatar } : prev));
          }

          const isSuperAdminUserResolved = isSuperAdminUser(targetPersonnel, targetUser);
          const allowedTenants = getUserAllowedTenants(targetPersonnel, targetUser, safeTenants);
          const currentActive = getActiveTenantId();
          const isCurrentAllowed =
            (currentActive === 'all' && isSuperAdminUserResolved) ||
            allowedTenants.some((t) => isTenantIdMatch(t.id, currentActive, t.slug));

          if ((!isSuperAdminUserResolved || !isCurrentAllowed) && allowedTenants.length > 0 && !isCurrentAllowed) {
            const fallback = String(allowedTenants[0].id);
            if (!isTenantIdMatch(currentActive, fallback, allowedTenants[0].slug)) {
              setActiveTenantId(fallback, allowedTenants[0].name);
              setActiveTenantIdState((prev) => (prev === fallback ? prev : fallback));
            }
          }
        }
      } catch (e) {
        console.error('Error loading data:', e);
      } finally {
        hasCompletedInitialLoadRef.current = true;
        if (currentVersion === fetchVersionRef.current) {
          activeLoadPromiseRef.current = null;
          setLoading(false);
        }
      }
    })();

    activeLoadPromiseRef.current = loadPromise;
    return loadPromise;
  };

  const loadAllDataRef = useRef(loadAllData);
  loadAllDataRef.current = loadAllData;

  // Standard Stale-While-Revalidate background sync:
  // Only runs when authenticated, visible, online, and data is older than minAgeMs
  const triggerBackgroundSync = React.useCallback((minAgeMs: number = 45_000) => {
    if (typeof document !== 'undefined' && document.visibilityState !== 'visible') return;
    if (typeof navigator !== 'undefined' && navigator.onLine === false) return;
    const { currentUser: activeUsr, currentPersonnel: activePers } = syncContextRef.current;
    const storedSession = getStoredAuthSession();
    if (!activeUsr && !storedSession.token && !storedSession.user) return;
    if (isBackgroundSyncInFlightRef.current || activeLoadPromiseRef.current) return;

    const elapsed = Date.now() - lastBackgroundSyncAtRef.current;
    if (elapsed < minAgeMs) return;

    isBackgroundSyncInFlightRef.current = true;
    loadAllDataRef
      .current(activePers || storedSession.personnel, activeUsr || storedSession.user, { silent: true })
      .catch(() => {})
      .finally(() => {
        isBackgroundSyncInFlightRef.current = false;
      });
  }, []);

  // Revalidate silently when navigating between tabs after idle time
  useEffect(() => {
    if (!hasCompletedInitialLoadRef.current) return;
    triggerBackgroundSync(15_000);
  }, [activeTab, triggerBackgroundSync]);

  // Safety fallback: Never leave the UI stuck on loading/skeleton state for more than 2.5s
  useEffect(() => {
    if (loading) {
      const timer = setTimeout(() => {
        setLoading(false);
      }, 2500);
      return () => clearTimeout(timer);
    }
  }, [loading]);

  useEffect(() => {
    const checkDailyCheckin = () => {
      if (document.visibilityState === 'visible') {
        triggerDailyCheckinIfNeeded().catch(() => {});
      }
    };

    const stored = getStoredAuthSession();
    if (stored.token || stored.user) {
      const meStartEpoch = authEpochRef.current;
      const apiStartEpoch = getAuthSessionEpoch();

      // Immediately load with stored context so the view renders right away
      loadAllData(stored.personnel, stored.user);

      // Send daily check-in SMS if entering a new workday (after 04:00 AM Tehran)
      checkDailyCheckin();

      // Verify user context in background without resurrecting a logged-out session
      getMe()
        .then((data) => {
          // Abort if user logged out or switched accounts while getMe() was in flight
          if (authEpochRef.current !== meStartEpoch || getAuthSessionEpoch() !== apiStartEpoch) {
            return;
          }
          const latestStored = getStoredAuthSession();
          if (!latestStored.token && !latestStored.user) {
            return;
          }
          if (data && data.user) {
            setCurrentUser((prev) => (prev ? { ...prev, ...data.user } : null));
            if (data.personnel) {
              setCurrentPersonnel((prev) => (prev ? { ...prev, ...data.personnel } : data.personnel));
              setApiPersonnelContext(data.personnel);
            }
            setImpersonationInfo(data.impersonation?.active ? data.impersonation : null);
            saveAuthSession(
              {
                success: true,
                access_token: latestStored.token || stored.token || 'verified',
                user: data.user,
                personnel: data.personnel || latestStored.personnel || stored.personnel,
                impersonation: data.impersonation?.active ? data.impersonation : undefined,
              },
              {
                markCheckedInToday: false,
                requireActiveSession: true,
                expectedEpoch: apiStartEpoch,
              }
            );
          }
        })
        .catch(() => {});
    } else {
      setLoading(false);
    }

    // Standard SWR background refresh:
    // 1) Periodic check every 30s -> triggers silent data sync every 60s while tab is visible (pauses when hidden)
    const interval = setInterval(() => {
      if (document.visibilityState === 'visible') {
        checkDailyCheckin();
        triggerBackgroundSync(60_000);
      }
    }, 30_000);

    // 2) Visibility change -> revalidate if stale (> 15s) when returning to the tab
    const handleVisibilityChange = () => {
      if (document.visibilityState === 'visible') {
        checkDailyCheckin();
        triggerBackgroundSync(15_000);
      }
    };

    // 3) Window focus -> revalidate if stale (> 20s)
    const handleWindowFocus = () => {
      checkDailyCheckin();
      triggerBackgroundSync(20_000);
    };

    // 4) Network reconnect -> quick catch-up sync after laptop sleep / offline recovery
    const handleOnline = () => {
      triggerBackgroundSync(3_000);
    };

    document.addEventListener('visibilitychange', handleVisibilityChange);
    window.addEventListener('focus', handleWindowFocus);
    window.addEventListener('online', handleOnline);

    return () => {
      clearInterval(interval);
      document.removeEventListener('visibilitychange', handleVisibilityChange);
      window.removeEventListener('focus', handleWindowFocus);
      window.removeEventListener('online', handleOnline);
    };
  }, [triggerBackgroundSync]);

  const handleSelectPersonnel = (p: Personnel | null) => {
    setCurrentPersonnel(p);
    setApiPersonnelContext(p);
    setCustomers([]);
    setReports([]);
    setLoading(true);
    loadAllData(p, currentUser);
  };

  const handleAuthSuccess = (authData: AuthResponse) => {
    authEpochRef.current = getAuthSessionEpoch();

    // 1. Immediately reset data state & switch view to dashboard
    setCustomers([]);
    setReports([]);
    setAdminReports([]);
    setLeaveRequests([]);
    setAdvanceRequests([]);
    setTenants([]);
    setDashboardSummary(null);
    setCustomerModalCache({});
    setActiveCustomerModalId(null);
    setMinimizedCustomerIds([]);
    setActiveTab('dashboard');
    setIsAuthModalOpen(false);
    setLoading(true);

    // 2. Set user and personnel context
    setCurrentUser(authData.user);
    const isLoginSuperAdmin = isSuperAdminUser(authData.personnel, authData.user);
    const isLoginAdmin = isSystemAdminUser(authData.personnel, authData.user);
    if (authData.personnel) {
      setCurrentPersonnel(authData.personnel);
      setApiPersonnelContext(authData.personnel);

      // Pin active tenant for everyone except super_admin (even regular org admins cannot stay on 'all')
      if (!isLoginSuperAdmin) {
        const pTenant =
          authData.personnel.tenant_id ||
          (Array.isArray(authData.personnel.allowed_tenant_ids)
            ? authData.personnel.allowed_tenant_ids.find((id) => id && id !== 'all')
            : undefined) ||
          authData.user.tenant_id;
        if (pTenant) {
          const cleanT = String(pTenant);
          setActiveTenantId(cleanT, authData.personnel.tenant_name);
          setActiveTenantIdState(cleanT);
        }
      }
    }
    const roleToastLabel = isLoginSuperAdmin
      ? 'سوپر ادمین'
      : isLoginAdmin
      ? 'مدیر سازمان'
      : 'کارشناس فروش';
    showToast(`خوش آمدید ${authData.user.name} (${roleToastLabel})`, 'success');
    loadAllData(authData.personnel, authData.user, { forceRefresh: true });
  };

  const performLocalLogoutStateReset = React.useCallback(() => {
    // Invalidate any in-flight getMe / loadAllData / background sync promises immediately
    authEpochRef.current = getAuthSessionEpoch() + 1;
    fetchVersionRef.current += 1;
    activeLoadPromiseRef.current = null;
    isBackgroundSyncInFlightRef.current = false;
    syncContextRef.current = { currentPersonnel: null, currentUser: null, activeTab: 'dashboard' };

    setCurrentUser(null);
    setCurrentPersonnel(null);
    setImpersonationInfo(null);
    setApiPersonnelContext(null);
    setCustomers([]);
    setReports([]);
    setAdminReports([]);
    setLeaveRequests([]);
    setAdvanceRequests([]);
    setPersonnelList([]);
    setTenants([]);
    setDashboardSummary(null);
    setCustomerModalCache({});
    setActiveCustomerModalId(null);
    setMinimizedCustomerIds([]);
    setLoadingCustomerModalId(null);
    setCustomerModalLoadError(null);
    setActiveTenantIdState('all');
    setActiveTab('dashboard');
    setPortalSubTab('profile');
    setIsAuthModalOpen(false);
    setLoading(false);
    setAuthFormResetKey((k) => k + 1);
  }, []);

  useEffect(() => {
    const handleForceLogoutEvent = (e: any) => {
      const msg = e.detail?.message || 'نشست کاری شما لغو شده است.';
      performLocalLogoutStateReset();
      showToast(msg, 'error');
    };

    // Keep logout synchronized across all open browser tabs so another tab can never resurrect the session
    const handleStorageEvent = (e: StorageEvent) => {
      if (e.key === 'crm_auth_session' && !e.newValue) {
        if (syncContextRef.current.currentUser || syncContextRef.current.currentPersonnel) {
          clearAuthSession();
          performLocalLogoutStateReset();
          showToast('از حساب کاربری خود خارج شدید.', 'info');
        }
      }
    };

    window.addEventListener('crm_force_logout', handleForceLogoutEvent);
    window.addEventListener('storage', handleStorageEvent);
    return () => {
      window.removeEventListener('crm_force_logout', handleForceLogoutEvent);
      window.removeEventListener('storage', handleStorageEvent);
    };
  }, [performLocalLogoutStateReset]);

  const handleLogout = () => {
    void logoutUser();
    performLocalLogoutStateReset();
    showToast('از حساب کاربری خود خارج شدید.', 'info');
  };

  const handleLogoutAllUsers = async () => {
    try {
      const res = await logoutAllUsers();
      showToast(res.message || 'تمامی کاربران با موفقیت از سامانه خارج شدند.', 'success');
      handleLogout();
    } catch (err: any) {
      showToast(err.message || 'خطا در خروج همگانی کاربران', 'error');
    }
  };

  const applySwitchedSession = (
    authData: AuthResponse,
    options: { targetTab: NavTab; targetTeamSubTab?: TeamSubTab; restoreTenantId?: string }
  ) => {
    authEpochRef.current = getAuthSessionEpoch();
    fetchVersionRef.current += 1;
    activeLoadPromiseRef.current = null;

    setCustomers([]);
    setReports([]);
    setAdminReports([]);
    setLeaveRequests([]);
    setAdvanceRequests([]);
    setDashboardSummary(null);
    setCustomerModalCache({});
    setActiveCustomerModalId(null);
    setMinimizedCustomerIds([]);
    setLoading(true);

    setCurrentUser(authData.user);
    setCurrentPersonnel(authData.personnel || null);
    setImpersonationInfo(authData.impersonation?.active ? authData.impersonation : null);

    if (authData.personnel) {
      setApiPersonnelContext(authData.personnel);
    }

    const isSwitchedSuper = isSuperAdminUser(authData.personnel, authData.user);
    if (isSwitchedSuper && options.restoreTenantId) {
      setActiveTenantId(options.restoreTenantId);
      setActiveTenantIdState(options.restoreTenantId);
    } else if (!isSwitchedSuper) {
      const pTenant =
        authData.personnel?.tenant_id ||
        (Array.isArray(authData.personnel?.allowed_tenant_ids)
          ? authData.personnel.allowed_tenant_ids.find((id) => id && id !== 'all')
          : undefined) ||
        authData.user?.tenant_id;
      if (pTenant) {
        const cleanT = String(pTenant);
        setActiveTenantId(cleanT, authData.personnel?.tenant_name);
        setActiveTenantIdState(cleanT);
      }
    }

    setActiveTab(options.targetTab);
    if (options.targetTeamSubTab) {
      setTeamSubTab(options.targetTeamSubTab);
    }
    loadAllData(authData.personnel, authData.user, { forceRefresh: true });
  };

  const handleImpersonateColleague = async (target: Personnel) => {
    if (isSwitchingImpersonation) return;
    setIsSwitchingImpersonation(true);
    try {
      const res = await impersonateColleague(target.id);
      applySwitchedSession(res, { targetTab: 'dashboard' });
      showToast(res.message || `با موفقیت وارد پنل «${target.name}» شدید.`, 'info');
    } catch (err: any) {
      showToast(err?.message || 'خطا در ورود به پنل همکار', 'error');
    } finally {
      setIsSwitchingImpersonation(false);
    }
  };

  const handleStopImpersonation = async () => {
    if (isSwitchingImpersonation) return;
    setIsSwitchingImpersonation(true);
    try {
      const res = await stopImpersonation();
      applySwitchedSession(res, {
        targetTab: 'team',
        targetTeamSubTab: 'colleagues_list',
        restoreTenantId: res.admin_tenant_id,
      });
      showToast(res.message || 'با موفقیت به پنل مدیریت بازگشتید.', 'success');
    } catch (err: any) {
      showToast(err?.message || 'خطا در بازگشت به پنل مدیریت', 'error');
    } finally {
      setIsSwitchingImpersonation(false);
    }
  };

  // Strictly user-scoped customers: if cannot view all, strictly restrict to this marketer's portfolio
  const userScopedCustomers = React.useMemo(() => {
    if (!currentUser) return [];
    if (canViewAllCustomers) return customers;

    return customers.filter((c) => matchPersonnelToCustomer(c, currentPersonnel, currentUser));
  }, [customers, canViewAllCustomers, currentPersonnel, currentUser]);

  // Strictly user-scoped reports: if cannot view all, strictly restrict to this marketer's reports
  const userScopedReports = React.useMemo(() => {
    if (!currentUser) return [];
    if (canViewAllCustomers) return reports;

    return reports.filter((r) => matchPersonnelToReport(r, currentPersonnel, currentUser));
  }, [reports, canViewAllCustomers, currentPersonnel, currentUser]);

  const isCustomerEffectivelyExpired = React.useCallback(
    (c: Customer | null | undefined): boolean => {
      if (!c) return false;
      if (c.status === 'لیست سیاه') return false;
      if (isCustomerNeverExpiring(c, personnelList, currentPersonnel)) return false;
      if (c.assignment_deadline) {
        const deadlineMs = new Date(c.assignment_deadline).getTime();
        if (!isNaN(deadlineMs)) {
          return Date.now() > deadlineMs;
        }
      }
      return Boolean(c.is_expired);
    },
    [personnelList, currentPersonnel]
  );

  // Filter customers for current view
  const filteredCustomers = React.useMemo(() => {
    return userScopedCustomers.filter((c) => {
      if (!c) return false;
      if (showExpiredOnly && !isCustomerEffectivelyExpired(c)) return false;
      if (isCurrentUserAdmin && selectedMarketerId !== 'همه' && c.assigned_marketer_id !== selectedMarketerId) return false;
      if (statusFilter !== 'همه') {
        if (statusFilter === 'قرارداد' || statusFilter === 'قرارداد / فاکتور') {
          const stStr = String(c.status);
          const isContract = stStr === 'قرارداد' || stStr === 'قرارداد / فاکتور' || stStr === 'قرارداد/فاکتور';
          if (!isContract) return false;
        } else if (c.status !== statusFilter) {
          return false;
        }
      }
      if (searchQuery.trim()) {
        const q = searchQuery.toLowerCase();
        const matchCompany = c.company_name?.toLowerCase().includes(q);
        const matchManager = c.manager_name?.toLowerCase().includes(q);
        const matchCity = c.city?.toLowerCase().includes(q);
        const matchJob = c.business_type?.toLowerCase().includes(q);
        const matchPhone = Array.isArray(c.mobile_numbers) && c.mobile_numbers.some((m) => m && m.includes(q));
        const matchContact = Array.isArray(c.contacts) && c.contacts.some(
          (ct) =>
            (ct?.value && ct.value.toLowerCase().includes(q)) ||
            (ct?.contact_name && ct.contact_name.toLowerCase().includes(q)) ||
            (ct?.contact_role && ct.contact_role.toLowerCase().includes(q))
        );
        if (!matchCompany && !matchManager && !matchCity && !matchJob && !matchPhone && !matchContact) return false;
      }
      return true;
    });
  }, [userScopedCustomers, showExpiredOnly, isCurrentUserAdmin, selectedMarketerId, statusFilter, searchQuery, isCustomerEffectivelyExpired]);

  const hideExpiryForCurrentUser = !isCurrentUserAdmin && isPersonnelNeverExpiring(currentPersonnel);

  const expiredCount = hideExpiryForCurrentUser
    ? 0
    : userScopedCustomers.filter((c) => isCustomerEffectivelyExpired(c)).length;

  const freeCustomersCount = customers.filter((c) => {
    if (!c || c.status === 'لیست سیاه') return false;
    if (isCustomerNeverExpiring(c, personnelList, currentPersonnel)) return false;
    const isUnassigned = !c.assigned_marketer_id || c.assigned_marketer_name === 'تخصیص نیافته';
    return Boolean(isCustomerEffectivelyExpired(c) || isUnassigned);
  }).length;

  // Handlers for Customer Operations
  const handleSaveCustomer = async (
    customerData: Partial<Customer> & { assignment_duration_days?: number }
  ) => {
    if (isSavingCustomerRef.current) return;
    isSavingCustomerRef.current = true;
    try {
      let savedCustomer: Customer;
      if (editingCustomer) {
        const updated = await updateCustomer(editingCustomer.id, customerData);
        const existingCached = customerModalCache[String(updated.id)] || editingCustomer;
        const mergedUpdated: Customer = {
          ...existingCached,
          ...updated,
          contacts:
            Array.isArray(updated.contacts) && updated.contacts.length > 0
              ? updated.contacts
              : Array.isArray(customerData.contacts) && customerData.contacts.length > 0
              ? customerData.contacts
              : existingCached?.contacts || [],
          reports: Array.isArray(updated.reports)
            ? updated.reports
            : existingCached?.reports || [],
        };
        savedCustomer = mergedUpdated;
        setCustomers((prev) => prev.map((c) => (String(c.id) === String(mergedUpdated.id) ? mergedUpdated : c)));
        setCustomerModalCache((prev) =>
          prev[String(mergedUpdated.id)]
            ? { ...prev, [String(mergedUpdated.id)]: mergedUpdated }
            : prev
        );
        showToast('پرونده و شماره‌های مشتری با موفقیت ذخیره شدند.', 'success');

        // Background sync to fetch fresh DB contact IDs & latest reports
        fetchCustomerById(String(mergedUpdated.id))
          .then((freshCust) => {
            if (freshCust) {
              setCustomers((prev) => prev.map((c) => (String(c.id) === String(freshCust.id) ? freshCust : c)));
              setCustomerModalCache((prev) =>
                prev[String(freshCust.id)] ? { ...prev, [String(freshCust.id)]: freshCust } : prev
              );
            }
          })
          .catch(() => {});
      } else {
        const created = await createCustomer(customerData);
        savedCustomer = created;
        setCustomers((prev) => {
          const filtered = prev.filter((c) => c.id !== created.id);
          return [created, ...filtered];
        });
        showToast('پرونده مشتری جدید با موفقیت در سامانه ثبت شد.', 'success');
      }
      setIsCustomerModalOpen(false);
      setEditingCustomer(null);

      // Synchronize latest state
      window.dispatchEvent(new CustomEvent('crm_customer_saved', { detail: savedCustomer }));
      fetchDashboardSummary().then(setDashboardSummary).catch(() => {});
      fetchBffStatus().then(setBffStatus).catch(() => {});
    } catch (err: any) {
      showToast(err.message || 'خطا در ذخیره‌سازی اطلاعات مشتری', 'error');
      throw err;
    } finally {
      isSavingCustomerRef.current = false;
    }
  };

  const handleAddCustomerContact = async (contactData: Partial<CustomerContact>) => {
    try {
      const created = await createCustomerContact(contactData);
      if (contactData.customer_id) {
        const custId = contactData.customer_id;
        // Optimistic instant state update
        setCustomers((prev) =>
          prev.map((c) => {
            if (c.id !== custId) return c;
            const existingContacts = c.contacts || [];
            const newContacts = [created, ...existingContacts.filter((ct) => ct.id !== created.id)];
            const mobiles =
              created.channel_type === 'mobile' && !c.mobile_numbers?.includes(created.value)
                ? [...(c.mobile_numbers || []), created.value]
                : c.mobile_numbers;
            const landlines =
              created.channel_type === 'landline' && !c.landline_numbers?.includes(created.value)
                ? [...(c.landline_numbers || []), created.value]
                : c.landline_numbers;
            return {
              ...c,
              contacts: newContacts,
              mobile_numbers: mobiles,
              landline_numbers: landlines,
            };
          })
        );
        setCustomerModalCache((prev) => {
          const cached = prev[custId];
          if (!cached) return prev;
          const existingContacts = cached.contacts || [];
          const newContacts = [created, ...existingContacts.filter((ct) => ct.id !== created.id)];
          const mobiles =
            created.channel_type === 'mobile' && !cached.mobile_numbers?.includes(created.value)
              ? [...(cached.mobile_numbers || []), created.value]
              : cached.mobile_numbers;
          const landlines =
            created.channel_type === 'landline' && !cached.landline_numbers?.includes(created.value)
              ? [...(cached.landline_numbers || []), created.value]
              : cached.landline_numbers;
          return {
            ...prev,
            [custId]: {
              ...cached,
              contacts: newContacts,
              mobile_numbers: mobiles,
              landline_numbers: landlines,
            },
          };
        });
        window.dispatchEvent(new CustomEvent('crm_contact_saved', { detail: created }));

        // Background sync to ensure full consistency
        fetchCustomerById(custId).then((freshCust) => {
          if (freshCust) {
            setCustomers((prev) => prev.map((c) => (c.id === freshCust.id ? freshCust : c)));
            setCustomerModalCache((prev) => (prev[freshCust.id] ? { ...prev, [freshCust.id]: freshCust } : prev));
            window.dispatchEvent(new CustomEvent('crm_customer_saved', { detail: freshCust }));
          }
        }).catch(() => {});
      }
      showToast(`شماره تماس «${created.value}» با موفقیت افزوده شد.`, 'success');
    } catch (err: any) {
      showToast(err.message || 'خطا در ثبت شماره تماس', 'error');
      throw err;
    }
  };

  const handleDeleteCustomer = async (id: string) => {
    try {
      await deleteCustomer(id);
      setCustomers((prev) => prev.filter((c) => c.id !== id));
      setReports((prev) => prev.filter((r) => r.customer_id !== id));
      setActiveCustomerModalId((curr) => (curr === id ? null : curr));
      setMinimizedCustomerIds((curr) => curr.filter((cId) => cId !== id));
      window.dispatchEvent(new CustomEvent('crm_customer_deleted', { detail: { id } }));
      fetchDashboardSummary().then(setDashboardSummary).catch(() => {});
      fetchBffStatus().then(setBffStatus).catch(() => {});
      showToast('پرونده مشتری با موفقیت حذف شد.', 'info');
    } catch (err: any) {
      showToast('خطا در حذف پرونده مشتری: ' + (err.message || 'خطای نامشخص'), 'error');
    }
  };

  const handleReassignCustomer = async (
    customerId: string,
    marketerId: string,
    marketerName: string,
    days: number
  ) => {
    try {
      const updated = await reassignCustomer(customerId, marketerId, marketerName, days);
      const updatedId = String(updated.id || customerId);
      const existingCached =
        customerModalCache[updatedId] || customers.find((c) => String(c.id) === updatedId);
      const mergedUpdated: Customer = {
        ...(existingCached || {}),
        ...updated,
        id: updatedId,
        contacts: Array.isArray(updated.contacts)
          ? updated.contacts
          : existingCached?.contacts || [],
        reports: Array.isArray(updated.reports)
          ? updated.reports
          : existingCached?.reports || [],
      };
      setCustomers((prev) =>
        prev.map((c) => (String(c.id) === updatedId ? mergedUpdated : c))
      );
      setCustomerModalCache((prev) =>
        prev[updatedId] ? { ...prev, [updatedId]: mergedUpdated } : prev
      );
      window.dispatchEvent(new CustomEvent('crm_customer_saved', { detail: mergedUpdated }));
      fetchDashboardSummary().then(setDashboardSummary).catch(() => {});
      fetchBffStatus().then(setBffStatus).catch(() => {});
      showToast('پرونده مشتری با موفقیت به همکار جدید واگذار شد.', 'success');
    } catch (err: any) {
      showToast('خطا در تغییر همکار پرونده: ' + (err?.message || 'خطای نامشخص'), 'error');
      throw err;
    }
  };

  const handleClaimCustomer = async (customerId: string, durationDays: number): Promise<boolean> => {
    try {
      const res = await claimFreeCustomer(customerId, {
        personnel_id: currentPersonnel?.id || currentUser?.id,
        personnel_name: currentPersonnel?.name || currentUser?.name,
        duration_days: durationDays,
      });

      if (res && res.customer) {
        setCustomers((prev) => [res.customer, ...prev.filter((c) => c.id !== res.customer.id)]);
        window.dispatchEvent(new CustomEvent('crm_customer_saved', { detail: res.customer }));
        window.dispatchEvent(new CustomEvent('crm_customer_claimed', { detail: { id: customerId } }));
        fetchDashboardSummary().then(setDashboardSummary).catch(() => {});
        fetchBffStatus().then(setBffStatus).catch(() => {});
        showToast(res.message || 'پرونده با موفقیت به شما اختصاص یافت.', 'success');
        return true;
      }
      return false;
    } catch (err: any) {
      showToast(err.message || 'خطا در اختصاص پرونده آزاد', 'error');
      return false;
    }
  };

  const handleClaimAndOpenReports = async (
    customerId: string,
    targetMarketerId?: string,
    targetMarketerName?: string
  ): Promise<void> => {
    try {
      const res = await claimFreeCustomer(customerId, {
        personnel_id: targetMarketerId || currentPersonnel?.id || currentUser?.id,
        personnel_name: targetMarketerName || currentPersonnel?.name || currentUser?.name,
        duration_days: 10,
      });

      if (!res || !res.customer) {
        throw new Error('خطا در دریافت اطلاعات پرونده پس از انتقال مالکیت');
      }

      let fullCustomer: Customer = res.customer;
      if (!Array.isArray(fullCustomer.reports)) {
        const fetched = await fetchCustomerById(customerId).catch(() => null);
        if (fetched) {
          fullCustomer = fetched;
        }
      }

      const cid = String(fullCustomer.id);
      setCustomers((prev) => [fullCustomer, ...prev.filter((c) => String(c.id) !== cid)]);
      setCustomerModalCache((prev) => ({ ...prev, [cid]: fullCustomer }));

      const custReports = Array.isArray(fullCustomer.reports) ? fullCustomer.reports : [];
      if (custReports.length > 0) {
        setReports((prev) => {
          const newIds = new Set(custReports.map((r) => r.id));
          return [...custReports, ...prev.filter((r) => !newIds.has(r.id))];
        });
      }

      setIsQuickAddModalOpen(false);
      setIsCustomerModalOpen(false);
      setEditingCustomer(null);
      setMinimizedCustomerIds((prev) => prev.filter((id) => id !== cid));
      setJustClaimedCustomerId(cid);
      setActiveCustomerModalId(cid);

      window.dispatchEvent(new CustomEvent('crm_customer_saved', { detail: fullCustomer }));
      window.dispatchEvent(new CustomEvent('crm_customer_claimed', { detail: { id: cid } }));
      fetchDashboardSummary().then(setDashboardSummary).catch(() => {});
      fetchBffStatus().then(setBffStatus).catch(() => {});

      showToast('مالکیت پرونده به شما منتقل شد و گزارش‌های قبلی نمایش داده شد.', 'success');
    } catch (err: any) {
      const msg = err?.message || 'خطا در انتقال مالکیت پرونده آزاد';
      showToast(msg, 'error');
      throw err;
    }
  };

  const handleMergeCustomers = async (
    primaryCustomerId: string,
    mergedCustomerIds: string[],
    assignedMarketerId?: string,
    assignedMarketerName?: string,
    notes?: string
  ) => {
    try {
      const res = await mergeCustomers(
        primaryCustomerId,
        mergedCustomerIds,
        assignedMarketerId,
        assignedMarketerName,
        notes
      );
      showToast(res.message || 'پرونده‌های مشتری با موفقیت ادغام شدند.', 'success');
      for (const mId of mergedCustomerIds) {
        window.dispatchEvent(new CustomEvent('crm_customer_deleted', { detail: { id: mId } }));
      }
      await loadAllData();
      setIsMergeModalOpen(false);
      setMergeInitialCustomerIds([]);
      setActiveCustomerModalId((curr) => (curr && mergedCustomerIds.includes(curr) ? null : curr));
      setMinimizedCustomerIds((curr) => curr.filter((id) => !mergedCustomerIds.includes(id)));
    } catch (err: any) {
      showToast('خطا در ادغام پرونده‌های مشتریان: ' + (err.message || 'خطای نامشخص'), 'error');
      throw err;
    }
  };

  // Handlers for Customer Follow-up Reports
  const handleAddCustomerReport = async (reportData: Partial<CustomerReport>) => {
    try {
      const created = await createCustomerReport(reportData);
      const rawCreatedCustId =
        typeof created.customer_id === 'object' && created.customer_id !== null
          ? (created.customer_id as any).id
          : created.customer_id;
      const custId = String(reportData.customer_id || rawCreatedCustId || '');
      const nextDate =
        created.next_followup_date !== undefined
          ? created.next_followup_date
          : reportData.next_followup_date || null;
      const rawStatus: string =
        created.negotiation_status || reportData.negotiation_status || 'پیگیری قبل از انقضا';
      const statusToSet = (
        rawStatus === 'قرارداد / فاکتور' || rawStatus === 'قرارداد/فاکتور'
          ? 'قرارداد'
          : rawStatus
      ) as Customer['status'];

      const isContractReport = statusToSet === 'قرارداد';
      const computeOptimisticExtendedDeadline = (existingDeadline?: string | null): string => {
        if (created.updated_customer_deadline) return created.updated_customer_deadline;
        const nowMs = Date.now();
        const dayMs = 24 * 60 * 60 * 1000;
        const existingMs = existingDeadline ? new Date(existingDeadline).getTime() : NaN;
        const baseMs = !isNaN(existingMs) && existingMs > nowMs ? existingMs : nowMs;
        const cappedMs = Math.min(baseMs + 20 * dayMs, nowMs + 30 * dayMs);
        return new Date(cappedMs).toISOString();
      };

      const existingTargetCust = custId
        ? customerModalCache[custId] || customers.find((c) => String(c.id) === custId)
        : null;
      const extendedDeadlineIso = isContractReport
        ? computeOptimisticExtendedDeadline(existingTargetCust?.assignment_deadline)
        : created.updated_customer_deadline || null;

      const normalizedCreated: CustomerReport = {
        ...created,
        next_followup_date: nextDate,
        negotiation_status: statusToSet,
        date_created: created.date_created || new Date().toISOString(),
        ...(extendedDeadlineIso
          ? {
              updated_customer_deadline: extendedDeadlineIso,
              updated_customer_is_expired: false,
            }
          : {}),
      };

      setReports((prev) => [
        normalizedCreated,
        ...prev.filter((r) => String(r.id) !== String(normalizedCreated.id)),
      ]);

      // Optimistically update customer status, next followup date, and (+20d) contract deadline immediately in local state
      if (custId) {
        setCustomers((prev) =>
          prev.map((c) =>
            String(c.id) === custId
              ? {
                  ...c,
                  status: statusToSet,
                  next_followup_date: nextDate,
                  ...(extendedDeadlineIso
                    ? { assignment_deadline: extendedDeadlineIso, is_expired: false }
                    : {}),
                  reports: [
                    normalizedCreated,
                    ...(c.reports?.filter((r) => String(r.id) !== String(normalizedCreated.id)) || []),
                  ],
                }
              : c
          )
        );
        setCustomerModalCache((prev) => {
          const cached = prev[custId];
          if (!cached) return prev;
          return {
            ...prev,
            [custId]: {
              ...cached,
              status: statusToSet,
              next_followup_date: nextDate,
              ...(extendedDeadlineIso
                ? { assignment_deadline: extendedDeadlineIso, is_expired: false }
                : {}),
              reports: [
                normalizedCreated,
                ...(cached.reports?.filter((r) => String(r.id) !== String(normalizedCreated.id)) || []),
              ],
            },
          };
        });
      }

      window.dispatchEvent(new CustomEvent('crm_report_saved', { detail: normalizedCreated }));

      // Refresh customer in background for full consistency
      if (custId) {
        fetchCustomerById(custId)
          .then((updatedCustomer) => {
            if (updatedCustomer) {
              setCustomers((prev) =>
                prev.map((c) => (String(c.id) === String(updatedCustomer.id) ? updatedCustomer : c))
              );
              setCustomerModalCache((prev) =>
                prev[updatedCustomer.id]
                  ? { ...prev, [updatedCustomer.id]: updatedCustomer }
                  : prev
              );
              window.dispatchEvent(new CustomEvent('crm_customer_saved', { detail: updatedCustomer }));
            }
          })
          .catch(() => {});
      }

      fetchDashboardSummary().then(setDashboardSummary).catch(() => {});
      fetchBffStatus().then(setBffStatus).catch(() => {});
      showToast(
        isContractReport
          ? 'قرارداد / فاکتور ثبت شد و مهلت پیگیری مشتری ۲۰ روز (تا سقف ۳۰ روز) تمدید گردید.'
          : 'گزارش پیگیری با موفقیت در سامانه ثبت شد.',
        'success'
      );
    } catch (err: any) {
      showToast('خطا در ثبت گزارش مذاکره: ' + (err.message || 'خطای نامشخص'), 'error');
    }
  };

  // Handler for Quick Add Customer (Direct Customer + Initial Report + Follow-up)
  const handleQuickAddCustomer = async ({
    customerPayload,
    initialReportPayload,
  }: QuickAddCustomerPayload) => {
    if (isSavingCustomerRef.current) return;
    isSavingCustomerRef.current = true;
    try {
      const createdCustomer = await createCustomer(customerPayload);

      let createdReport: CustomerReport | null = null;
      try {
        createdReport = await createCustomerReport({
          ...initialReportPayload,
          customer_id: createdCustomer.id,
        });
      } catch (reportErr) {
        console.warn('Initial quick-add report creation failed:', reportErr);
      }

      const enrichedCustomer: Customer = createdReport
        ? {
            ...createdCustomer,
            next_followup_date:
              createdReport.next_followup_date ?? createdCustomer.next_followup_date,
            status: createdReport.negotiation_status || createdCustomer.status,
            reports: [createdReport, ...(createdCustomer.reports || [])],
          }
        : createdCustomer;

      setCustomers((prev) => [
        enrichedCustomer,
        ...prev.filter((c) => c.id !== enrichedCustomer.id),
      ]);

      if (createdReport) {
        setReports((prev) => [
          createdReport!,
          ...prev.filter((r) => r.id !== createdReport!.id),
        ]);
        window.dispatchEvent(new CustomEvent('crm_report_saved', { detail: createdReport }));
      }

      window.dispatchEvent(new CustomEvent('crm_customer_saved', { detail: enrichedCustomer }));
      fetchDashboardSummary().then(setDashboardSummary).catch(() => {});
      fetchBffStatus().then(setBffStatus).catch(() => {});
      showToast('مشتری با موفقیت از طریق افزودن سریع ثبت و گزارش اولیه درج شد.', 'success');
    } catch (err: any) {
      showToast(err.message || 'خطا در ثبت سریع مشتری', 'error');
      throw err;
    } finally {
      isSavingCustomerRef.current = false;
    }
  };

  // Handler for Daily Admin Reports (Create or Edit, with optional silent mode for auto-save drafts)
  const handleSubmitAdminReport = async (
    reportData: Partial<AdministrativeReport>,
    options?: { silent?: boolean }
  ): Promise<AdministrativeReport> => {
    const isSilent = Boolean(options?.silent);
    try {
      if (reportData.id) {
        const updated = await updateAdminReport(reportData.id, reportData);
        setAdminReports((prev) => {
          const exists = prev.some((r) => r.id === updated.id);
          return exists ? prev.map((r) => (r.id === updated.id ? updated : r)) : [updated, ...prev];
        });
        window.dispatchEvent(new CustomEvent('crm_admin_report_saved', { detail: updated }));
        if (!isSilent) {
          showToast(
            reportData.status === 'draft'
              ? 'پیش‌نویس گزارش عملکرد اداری با موفقیت ذخیره شد.'
              : 'گزارش عملکرد اداری با موفقیت بروزرسانی شد.',
            'success'
          );
        }
        if (!isSilent) {
          fetchBffStatus().then(setBffStatus).catch(() => {});
          fetchDashboardSummary().then(setDashboardSummary).catch(() => {});
        }
        return updated;
      } else {
        const created = await createAdminReport(reportData);
        setAdminReports((prev) => [created, ...prev.filter((r) => r.id !== created.id)]);
        window.dispatchEvent(new CustomEvent('crm_admin_report_saved', { detail: created }));
        if (!isSilent) {
          showToast(
            reportData.status === 'draft'
              ? 'پیش‌نویس گزارش عملکرد اداری با موفقیت ذخیره شد.'
              : 'گزارش عملکرد اداری با موفقیت ثبت شد.',
            'success'
          );
          fetchBffStatus().then(setBffStatus).catch(() => {});
          fetchDashboardSummary().then(setDashboardSummary).catch(() => {});
        }
        return created;
      }
    } catch (err: any) {
      if (!isSilent) {
        showToast('خطا در ثبت/ویرایش گزارش اداری: ' + (err.message || 'خطای نامشخص'), 'error');
      }
      throw err;
    }
  };

  // Handlers for Personal Portal (Leave, Advance, Profile)
  const handleCreateLeaveRequest = async (payload: Partial<LeaveRequest>) => {
    const created = await createLeaveRequest(payload);
    setLeaveRequests((prev) => [created, ...prev]);
  };

  const handleUpdateLeaveStatus = async (id: string, status: RequestStatus, managerNote?: string) => {
    const updated = await updateLeaveRequestStatus(id, status, managerNote);
    setLeaveRequests((prev) => prev.map((r) => (r.id === id ? updated : r)));
  };

  const handleDeleteLeaveRequest = async (id: string) => {
    await deleteLeaveRequest(id);
    setLeaveRequests((prev) => prev.filter((r) => r.id !== id));
    showToast('درخواست مرخصی با موفقیت حذف شد.', 'info');
  };

  const handleCreateAdvanceRequest = async (payload: Partial<SalaryAdvanceRequest>) => {
    const created = await createAdvanceRequest(payload);
    setAdvanceRequests((prev) => [created, ...prev]);
  };

  const handleUpdateAdvanceStatus = async (
    id: string,
    status: RequestStatus,
    approvedAmount?: number,
    managerNote?: string
  ) => {
    const updated = await updateAdvanceRequestStatus(id, status, approvedAmount, managerNote);
    setAdvanceRequests((prev) => prev.map((r) => (r.id === id ? updated : r)));
  };

  const handleDeleteAdvanceRequest = async (id: string) => {
    await deleteAdvanceRequest(id);
    setAdvanceRequests((prev) => prev.filter((r) => r.id !== id));
    showToast('درخواست مساعده با موفقیت حذف شد.', 'info');
  };

  const handleUpdateProfile = async (payload: UserProfileUpdatePayload) => {
    const res = await updateUserProfile(payload);
    if (res.personnel) {
      setCurrentPersonnel(res.personnel);
      setApiPersonnelContext(res.personnel);
      if (currentUser) {
        const avatarExplicitlyCleared =
          (payload.avatar === '' || payload.profile_image === '') &&
          !res.personnel.profile_image &&
          !res.personnel.avatar;
        const effectiveAvatar = avatarExplicitlyCleared
          ? ''
          : res.personnel.profile_image ||
            res.personnel.avatar ||
            (res.personnel as any).avater ||
            currentUser.avatar ||
            (currentUser as any)?.avater;
        const updatedUser = {
          ...currentUser,
          name: res.personnel.name || currentUser.name,
          profile_image: effectiveAvatar,
          avatar: effectiveAvatar,
          avater: effectiveAvatar,
        };
        setCurrentUser(updatedUser);
        saveAuthSession(
          {
            success: true,
            access_token: getStoredAuthSession().token,
            user: updatedUser,
            personnel: res.personnel,
          },
          { markCheckedInToday: false, requireActiveSession: true }
        );
      }
      setPersonnelList((prev) =>
        prev.map((p) => (p.id === res.personnel.id ? { ...p, ...res.personnel } : p))
      );
    }
  };

  const handleChangePassword = async (payload: PasswordChangePayload) => {
    await changeUserPassword(payload);
  };

  // Colleague & Ownership Handlers
  const handleCreatePersonnel = async (payload: CreateColleaguePayload) => {
    const created = await createPersonnel(payload);
    setPersonnelList((prev) => [...prev, created]);
  };

  const handleUpdatePersonnel = async (id: string, payload: Partial<Personnel>) => {
    const updated = await updatePersonnel(id, payload);
    setPersonnelList((prev) => prev.map((p) => (p.id === id ? updated : p)));
    if (currentPersonnel?.id === id) {
      setCurrentPersonnel(updated);
      setApiPersonnelContext(updated);
      if (currentUser && (payload.profile_image !== undefined || payload.avatar !== undefined)) {
        const effectiveAvatar = updated.profile_image || updated.avatar || '';
        const updatedUser = {
          ...currentUser,
          name: updated.name || currentUser.name,
          profile_image: effectiveAvatar,
          avatar: effectiveAvatar,
          avater: effectiveAvatar,
        };
        setCurrentUser(updatedUser);
        saveAuthSession(
          {
            success: true,
            access_token: getStoredAuthSession().token,
            user: updatedUser,
            personnel: updated,
          },
          { markCheckedInToday: false, requireActiveSession: true }
        );
      }
    }
    if (payload.never_expire_customers !== undefined || payload.permissions?.never_expire_customers !== undefined) {
      fetchCustomers().then(setCustomers).catch(() => {});
      fetchDashboardSummary().then(setDashboardSummary).catch(() => {});
    }
  };

  const handleDeletePersonnel = async (id: string) => {
    await deletePersonnel(id);
    setPersonnelList((prev) => prev.filter((p) => p.id !== id));
  };

  const handleBulkExtendOwnership = async (customerIds: string[], days: number) => {
    await bulkExtendOwnership(customerIds, days);
    const refreshed = await fetchCustomers();
    setCustomers(refreshed);
  };

  const handleBulkSwitchOwnership = async (
    customerIds: string[],
    targetPersonnelId: string,
    targetPersonnelName: string,
    days: number
  ) => {
    await bulkSwitchOwnership(customerIds, targetPersonnelId, targetPersonnelName, days);
    const refreshed = await fetchCustomers();
    setCustomers(refreshed);
  };

  const hydrateCustomerModal = React.useCallback(async (cid: string) => {
    if (!cid) return;
    const seq = ++customerModalFetchSeqRef.current;
    setLoadingCustomerModalId(cid);
    setCustomerModalLoadError(null);

    const fetchWithRetry = async (): Promise<Customer | null> => {
      try {
        const res = await fetchCustomerById(encodeURIComponent(cid));
        if (res && res.id) return res;
      } catch (firstErr) {
        await new Promise((resolve) => setTimeout(resolve, 450));
        if (seq !== customerModalFetchSeqRef.current) return null;
        const retryRes = await fetchCustomerById(encodeURIComponent(cid));
        if (retryRes && retryRes.id) return retryRes;
        throw firstErr;
      }
      return null;
    };

    try {
      const fresh = await fetchWithRetry();
      if (seq !== customerModalFetchSeqRef.current) return;
      if (fresh) {
        setCustomerModalCache((prev) => ({ ...prev, [cid]: fresh }));
        setCustomers((prev) => prev.map((c) => (String(c.id) === String(fresh.id) ? fresh : c)));
        setCustomerModalLoadError(null);
      } else {
        setCustomerModalLoadError('اطلاعات پرونده دریافت نشد. لطفاً مجدداً تلاش کنید.');
      }
    } catch (err) {
      if (seq !== customerModalFetchSeqRef.current) return;
      console.warn('Failed to hydrate customer detail modal:', err);
      setCustomerModalLoadError('خطا در دریافت اطلاعات و گزارش‌های پرونده. لطفاً مجدداً تلاش کنید.');
    } finally {
      if (seq === customerModalFetchSeqRef.current) {
        setLoadingCustomerModalId((prev) => (prev === cid ? null : prev));
      }
    }
  }, []);

  const openCustomerDetail = (customer: Customer) => {
    const rawId =
      typeof (customer as any)?.id === 'object' && (customer as any)?.id !== null
        ? (customer as any).id.id
        : customer?.id;
    if (!customer || !rawId) return;
    const cid = String(rawId);
    if (justClaimedCustomerId && justClaimedCustomerId !== cid) {
      setJustClaimedCustomerId(null);
    }

    const existingFull =
      customerModalCache[cid] || customers.find((c) => String(c.id) === cid);

    const pickStr = (primary?: string | null, fallback?: string | null): string => {
      const p = typeof primary === 'string' ? primary.trim() : '';
      if (p) return primary as string;
      return typeof fallback === 'string' ? fallback : '';
    };
    const pickArr = <T,>(primary?: T[] | null, fallback?: T[] | null): T[] => {
      if (Array.isArray(primary) && primary.length > 0) return primary;
      if (Array.isArray(fallback) && fallback.length > 0) return fallback;
      return Array.isArray(primary) ? primary : Array.isArray(fallback) ? fallback : [];
    };

    const normalizedCustomer: Customer = {
      ...(existingFull || {}),
      ...customer,
      id: cid,
      company_name: pickStr(customer.company_name, existingFull?.company_name) || 'پرونده مشتری',
      business_type: pickStr(customer.business_type, existingFull?.business_type),
      province: pickStr(customer.province, existingFull?.province),
      city: pickStr(customer.city, existingFull?.city),
      manager_name: pickStr(customer.manager_name, existingFull?.manager_name),
      manager_phones: pickArr(customer.manager_phones, existingFull?.manager_phones),
      negotiator_name: pickStr(customer.negotiator_name, existingFull?.negotiator_name),
      negotiator_phones: pickArr(customer.negotiator_phones, existingFull?.negotiator_phones),
      mobile_numbers: pickArr(customer.mobile_numbers, existingFull?.mobile_numbers),
      landline_numbers: pickArr(customer.landline_numbers, existingFull?.landline_numbers),
      telegram_phone: pickStr(customer.telegram_phone, existingFull?.telegram_phone),
      telegram_ids: pickArr(customer.telegram_ids, existingFull?.telegram_ids),
      instagram_ids: pickArr(customer.instagram_ids, existingFull?.instagram_ids),
      emails: pickArr(customer.emails, existingFull?.emails),
      websites: pickArr(customer.websites, existingFull?.websites),
      is_ecommerce: Boolean(customer.is_ecommerce ?? existingFull?.is_ecommerce),
      interview_status: pickStr(customer.interview_status, existingFull?.interview_status),
      interview_report: pickStr(customer.interview_report, existingFull?.interview_report),
      interview_score: Number(customer.interview_score || existingFull?.interview_score || 0) || 0,
      assigned_marketer_id: pickStr(
        customer.assigned_marketer_id ? String(customer.assigned_marketer_id) : '',
        existingFull?.assigned_marketer_id ? String(existingFull.assigned_marketer_id) : ''
      ) || undefined,
      assigned_marketer_name: pickStr(customer.assigned_marketer_name, existingFull?.assigned_marketer_name),
      assignment_deadline: pickStr(customer.assignment_deadline, existingFull?.assignment_deadline) || undefined,
      next_followup_date: pickStr(customer.next_followup_date, existingFull?.next_followup_date) || undefined,
      status: (pickStr(customer.status, existingFull?.status) || 'تماس برقرار نشده') as Customer['status'],
      contacts: pickArr(customer.contacts, existingFull?.contacts),
      reports: pickArr(customer.reports, existingFull?.reports),
      date_created: pickStr(customer.date_created, existingFull?.date_created),
      date_updated: pickStr(customer.date_updated, existingFull?.date_updated),
    };

    setCustomerModalCache((prev) => ({ ...prev, [cid]: normalizedCustomer }));
    // If it was minimized, remove from minimized list so it expands
    setMinimizedCustomerIds((prev) => prev.filter((id) => id !== cid));
    setActiveCustomerModalId(cid);

    // Fetch the freshest full customer details (with automatic retry & loading/error feedback)
    void hydrateCustomerModal(cid);
  };

  const openCustomerWithReport = (
    customerId: string,
    reportId?: string | null,
    fallbackInfo?: { company_name?: string; manager_name?: string }
  ) => {
    if (!customerId) return;
    const cid = String(customerId);
    const existing =
      customerModalCache[cid] || customers.find((c) => String(c.id) === cid);

    if (reportId) {
      setHighlightedReportTarget({ reportId: String(reportId), nonce: Date.now() });
    } else {
      setHighlightedReportTarget(null);
    }

    if (existing) {
      openCustomerDetail(existing);
    } else {
      openCustomerDetail({
        id: cid,
        company_name: fallbackInfo?.company_name || 'پرونده مشتری',
        manager_name: fallbackInfo?.manager_name || '',
      } as Customer);
    }
  };

  const handleMinimizeCustomer = (customerId: string) => {
    setMinimizedCustomerIds((prev) => (prev.includes(customerId) ? prev : [...prev, customerId]));
    setActiveCustomerModalId((curr) => (curr === customerId ? null : curr));
    setHighlightedReportTarget(null);
  };

  const handleRestoreCustomer = (customerId: string) => {
    setMinimizedCustomerIds((prev) => prev.filter((id) => id !== customerId));
    setActiveCustomerModalId(customerId);
  };

  const handleCloseCustomerModal = (customerId: string) => {
    setActiveCustomerModalId((curr) => (curr === customerId ? null : curr));
    setJustClaimedCustomerId((curr) => (curr === customerId ? null : curr));
    setHighlightedReportTarget(null);
    setMinimizedCustomerIds((prev) => prev.filter((id) => id !== customerId));
  };

  // URL query parameter listener for opening customer when link contains customer_id
  useEffect(() => {
    const urlParams = new URLSearchParams(window.location.search);
    const targetCustId = urlParams.get('customer_id') || urlParams.get('id');
    if (targetCustId) {
      fetchCustomerById(targetCustId)
        .then((full) => {
          if (full) {
            setCustomerModalCache((prev) => ({ ...prev, [String(full.id)]: full }));
            setActiveCustomerModalId(String(full.id));
            setMinimizedCustomerIds((prev) => prev.filter((id) => id !== String(full.id)));
          }
        })
        .catch(() => {
          const match = customers.find((c) => String(c.id) === String(targetCustId));
          if (match) {
            setCustomerModalCache((prev) => ({ ...prev, [String(match.id)]: match }));
            setActiveCustomerModalId(String(match.id));
            setMinimizedCustomerIds((prev) => prev.filter((id) => id !== String(match.id)));
          }
        });
    }
  }, [customers]);

  // Dedicated full-page public purchase consultation request route (/consultation)
  if (isConsultationPage) {
    return (
      <ConsultationRequestPage
        onBackToApp={closeConsultationPage}
        onOpenPricing={openPricingPage}
        isLoggedIn={Boolean(currentUser)}
        initialPlanHint={consultationPlanHint}
      />
    );
  }

  // Dedicated full-page pricing & new-tenant checkout route (/pricing)
  if (isPricingPage) {
    return (
      <>
        <ServiceStoreModal
          isOpen={true}
          variant="page"
          initialCycle={pricingInitialCycle}
          onClose={closePricingPage}
          mode="new_tenant"
          targetTenant={null}
          currentUser={currentUser}
          currentPersonnel={currentPersonnel}
          onOpenConsultation={openConsultationPage}
          onProvisionSuccess={({ orderCode }) => {
            closePricingPage();
            setPaymentResult({ orderCode, statusHint: 'success' });
            if (currentUser) {
              loadTenants();
              loadAllData(currentPersonnel, currentUser, { forceRefresh: true });
            }
          }}
        />
        <PaymentResultModal
          orderCode={paymentResult.orderCode}
          statusHint={paymentResult.statusHint}
          onClose={() => {
            setPaymentResult({ orderCode: null, statusHint: null });
            if (currentUser) {
              loadTenants();
              loadAllData(currentPersonnel, currentUser, { forceRefresh: true });
            }
          }}
        />
        {toast && (
          <div className="fixed top-[calc(var(--safe-area-top)+1rem)] left-1/2 -translate-x-1/2 z-[100] max-w-lg w-full px-4 animate-in slide-in-from-top-4 duration-200">
            <div
              className={`p-3.5 rounded-2xl shadow-2xl flex items-start justify-between gap-3 border ${
                toast.type === 'success'
                  ? 'bg-emerald-50 border-emerald-500/40 text-emerald-950 dark:bg-[#141414]/95 dark:border-[#1DB954]/50 dark:text-white shadow-emerald-500/10 dark:shadow-[#1DB954]/10'
                  : toast.type === 'error'
                  ? 'bg-rose-50 border-rose-500/40 text-rose-950 dark:bg-red-950/95 dark:border-red-500/50 dark:text-white shadow-rose-500/20 dark:shadow-red-500/20'
                  : 'bg-white border-slate-200 text-slate-900 dark:bg-[#222222]/95 dark:border-[#444] dark:text-white shadow-slate-900/10 dark:shadow-black/40'
              } backdrop-blur-md`}
            >
              <div className="flex items-start gap-2.5 min-w-0 flex-1">
                {toast.type === 'success' && <CheckCircle className="w-5 h-5 text-emerald-600 dark:text-[#1DB954] flex-shrink-0 mt-0.5" />}
                {toast.type === 'error' && <AlertCircle className="w-5 h-5 text-rose-600 dark:text-red-400 flex-shrink-0 mt-0.5" />}
                {toast.type === 'info' && <Info className="w-5 h-5 text-blue-600 dark:text-blue-400 flex-shrink-0 mt-0.5" />}
                <span className="text-xs font-semibold leading-relaxed break-words whitespace-pre-wrap">{toast.message}</span>
              </div>
              <button
                onClick={() => setToast(null)}
                className="text-slate-400 hover:text-slate-700 dark:text-[#888] dark:hover:text-white p-1 rounded-full hover:bg-black/5 dark:hover:bg-white/10 transition-colors flex-shrink-0 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          </div>
        )}
      </>
    );
  }

  // If not authenticated, block dashboard and show full-screen login/register
  if (!currentUser) {
    return (
      <>
        <AuthModal
          key={authFormResetKey}
          isOpen={true}
          isFullScreen={true}
          canClose={false}
          onAuthSuccess={handleAuthSuccess}
          onOpenServiceStore={openPricingPage}
          onOpenConsultation={() => openConsultationPage()}
        />
        <PaymentResultModal
          orderCode={paymentResult.orderCode}
          statusHint={paymentResult.statusHint}
          onClose={() => setPaymentResult({ orderCode: null, statusHint: null })}
        />
        {toast && (
          <div className="fixed top-[calc(var(--safe-area-top)+1rem)] left-1/2 -translate-x-1/2 z-[100] max-w-lg w-full px-4 animate-in slide-in-from-top-4 duration-200">
            <div
              className={`p-3.5 rounded-2xl shadow-2xl flex items-start justify-between gap-3 border ${
                toast.type === 'success'
                  ? 'bg-emerald-50 border-emerald-500/40 text-emerald-950 dark:bg-[#141414]/95 dark:border-[#1DB954]/50 dark:text-white shadow-emerald-500/10 dark:shadow-[#1DB954]/10'
                  : toast.type === 'error'
                  ? 'bg-rose-50 border-rose-500/40 text-rose-950 dark:bg-red-950/95 dark:border-red-500/50 dark:text-white shadow-rose-500/20 dark:shadow-red-500/20'
                  : 'bg-white border-slate-200 text-slate-900 dark:bg-[#222222]/95 dark:border-[#444] dark:text-white shadow-slate-900/10 dark:shadow-black/40'
              } backdrop-blur-md`}
            >
              <div className="flex items-start gap-2.5 min-w-0 flex-1">
                {toast.type === 'success' && <CheckCircle className="w-5 h-5 text-emerald-600 dark:text-[#1DB954] flex-shrink-0 mt-0.5" />}
                {toast.type === 'error' && <AlertCircle className="w-5 h-5 text-rose-600 dark:text-red-400 flex-shrink-0 mt-0.5" />}
                {toast.type === 'info' && <Info className="w-5 h-5 text-blue-600 dark:text-blue-400 flex-shrink-0 mt-0.5" />}
                <span className="text-xs font-semibold leading-relaxed break-words whitespace-pre-wrap">{toast.message}</span>
              </div>
              <button
                onClick={() => setToast(null)}
                className="text-slate-400 hover:text-slate-700 dark:text-[#888] dark:hover:text-white p-1 rounded-full hover:bg-black/5 dark:hover:bg-white/10 transition-colors flex-shrink-0 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          </div>
        )}
      </>
    );
  }

  return (
    <div className="relative h-full w-full flex bg-slate-50 dark:bg-[#121212] text-slate-900 dark:text-white overflow-hidden font-sans">
      {/* Top glowing progress bar during tab switching */}
      {isTabPending && (
        <div className="fixed top-[var(--safe-area-top)] left-0 right-0 h-1 z-50 overflow-hidden bg-black/40 pointer-events-none">
          <div className="h-full bg-gradient-to-r from-[#1DB954] via-[#1ED760] to-[#1DB954] w-full animate-pulse shadow-[0_0_12px_#1DB954]" />
        </div>
      )}

      {/* Spotify-style AlphaDesk Sidebar */}
      <Sidebar
        activeTab={activeTab}
        portalSubTab={portalSubTab}
        teamSubTab={teamSubTab}
        onSelectTab={handleNavigateToTab}
        counts={{
          customers: dashboardSummary?.total_customers ?? userScopedCustomers.length,
          expiredCustomers: hideExpiryForCurrentUser ? 0 : (dashboardSummary?.expired_customers_count ?? expiredCount),
          freeCustomers: dashboardSummary?.free_customers_count ?? freeCustomersCount,
          reports: dashboardSummary?.total_reports_count ?? userScopedReports.length,
          adminReports: dashboardSummary?.admin_reports_count ?? adminReports.length,
          pendingLeaves: leaveRequests.filter((r) => r.status === 'pending').length,
          pendingAdvances: advanceRequests.filter((r) => r.status === 'pending').length,
          totalPersonnel: personnelList.length,
          totalTenants: tenants.length,
        }}
        currentPersonnel={currentPersonnel}
        currentUser={currentUser}
        isAdmin={isStrictAdmin}
        isOpenMobile={isMobileMenuOpen}
        onCloseMobile={() => setIsMobileMenuOpen(false)}
        onLogout={handleLogout}
        tenants={tenants}
        activeTenantId={activeTenantId}
        onSelectTenant={handleSelectTenant}
        onOpenTenantsManagement={isSuperAdmin ? () => setIsTenantsModalOpen(true) : undefined}
      />

      {/* Main Container */}
      <div className="flex-1 flex flex-col min-w-0 h-full overflow-hidden">
        {/* Persistent Admin Impersonation Banner */}
        {impersonationInfo?.active && (
          <div className="bg-amber-500 text-black px-3 sm:px-5 py-2 flex flex-wrap items-center justify-between gap-2 text-xs font-bold shadow-md z-40 flex-shrink-0">
            <div className="flex items-center gap-2 min-w-0">
              <ShieldCheck className="w-4 h-4 flex-shrink-0" />
              <PersonnelAvatar
                name={currentPersonnel?.name || currentUser?.name}
                personnelId={currentPersonnel?.id}
                avatar={currentPersonnel?.profile_image || currentPersonnel?.avatar || currentUser?.avatar}
                personnelList={personnelList}
                size="xs"
                className="border-black/30 bg-black/15 text-black"
              />
              <span className="truncate">
                در حال مشاهده پنل همکار «{currentPersonnel?.name || currentUser?.name}»
                <span className="hidden sm:inline font-medium opacity-85 mr-1.5">
                  (ورود مدیریتی توسط {impersonationInfo.admin_name})
                </span>
              </span>
            </div>
            <button
              type="button"
              onClick={handleStopImpersonation}
              disabled={isSwitchingImpersonation}
              className="px-3 py-1 rounded-lg bg-black hover:bg-zinc-900 text-amber-300 font-extrabold text-[11px] flex items-center gap-1.5 transition-colors cursor-pointer disabled:opacity-60 flex-shrink-0"
            >
              {isSwitchingImpersonation ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <ArrowRightCircle className="w-3.5 h-3.5" />
              )}
              <span>بازگشت به پنل مدیریت</span>
            </button>
          </div>
        )}

        {/* Top Header */}
        <Header
          searchQuery={globalSearchQuery}
          onSearchChange={setGlobalSearchQuery}
          personnelList={personnelList}
          currentPersonnel={currentPersonnel}
          currentUser={currentUser}
          onOpenAuthModal={() => setIsAuthModalOpen(true)}
          onLogout={handleLogout}
          expiredCount={expiredCount}
          onViewExpired={() => {
            handleNavigateToTab('customers');
            setShowExpiredOnly(true);
          }}
          onOpenNewCustomer={() => {
            setEditingCustomer(null);
            setIsCustomerModalOpen(true);
          }}
          onOpenQuickAddCustomer={() => {
            setQuickAddInitialPhone(undefined);
            setIsQuickAddModalOpen(true);
          }}
          isMobileMenuOpen={isMobileMenuOpen}
          onToggleMobileMenu={() => setIsMobileMenuOpen((prev) => !prev)}
          onNavigateToPortal={(sub) => {
            handleNavigateToTab('personal_portal', sub);
          }}
          tenants={tenants}
          activeTenantId={activeTenantId}
          onSelectTenant={handleSelectTenant}
          onOpenTenantsManagement={isSuperAdmin ? () => setIsTenantsModalOpen(true) : undefined}
          customers={userScopedCustomers}
          allCustomers={customers}
          reports={userScopedReports}
          canViewAllCustomers={canViewAllCustomers}
          onSelectCustomer={openCustomerDetail}
          onOpenAddReport={(customerId, options) => {
            setReportPreselectedCustomerId(customerId);
            setReportPreselectedCustomer(options?.customer || null);
            setReportLockCustomer(Boolean(options?.lockCustomer));
            setReportInitialPhone(options?.initialPhone);
            setIsAddReportModalOpen(true);
          }}
          onOpenQuickAddWithPhone={(initialPhone) => {
            setQuickAddInitialPhone(initialPhone);
            setIsQuickAddModalOpen(true);
          }}
          onNavigateToTab={handleNavigateToTab}
          onApplyToCustomersList={(q, status) => {
            setExternalCustomerSearch(q);
            setSearchQuery(q);
            if (status === 'expired') {
              setShowExpiredOnly(true);
              setStatusFilter('همه');
            } else if (status) {
              setShowExpiredOnly(false);
              setStatusFilter(status);
            } else {
              setShowExpiredOnly(false);
              setStatusFilter('همه');
            }
            handleNavigateToTab('customers');
          }}
        />

        {/* Dynamic Main View */}
        <main className="flex-1 overflow-y-auto px-3 py-3 sm:p-5 lg:p-6 pb-3 lg:pb-6 relative bg-slate-50 dark:bg-[#121212]">
          {/* Subscription Status Alert Banner for Non-Super-Admin Organizations */}
          {!isSuperAdmin &&
            (() => {
              const currTenant = tenants.find((t) => isTenantIdMatch(t.id, activeTenantId, t.slug));
              const subStatus = currTenant?.subscription_status;
              if (!currTenant || !subStatus || subStatus === 'active' || subStatus === 'trialing') {
                return null;
              }
              const isSuspended = subStatus === 'suspended';
              const isExpired = subStatus === 'expired';
              return (
                <div
                  className={`mb-4 rounded-2xl border px-4 py-3 flex flex-wrap items-center justify-between gap-3 text-xs ${
                    isSuspended || isExpired
                      ? 'bg-rose-50 dark:bg-rose-950/35 border-rose-300 dark:border-rose-700/60 text-rose-900 dark:text-rose-200'
                      : 'bg-amber-50 dark:bg-amber-950/35 border-amber-300 dark:border-amber-700/60 text-amber-900 dark:text-amber-200'
                  }`}
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    <AlertTriangle className="w-4 h-4 shrink-0" />
                    <span className="font-semibold leading-relaxed">
                      {isSuspended
                        ? `اشتراک سازمان «${currTenant.name}» معلق شده است.${currTenant.suspended_reason ? ` علت: ${currTenant.suspended_reason}` : ''}`
                        : isExpired
                        ? `اشتراک سازمان «${currTenant.name}» منقضی شده و حساب در حالت فقط‌خواندنی قرار دارد.`
                        : `اشتراک سازمان «${currTenant.name}» وارد دوره تنفس شده است؛ لطفاً پیش از محدود شدن ثبت اطلاعات، اشتراک را تمدید کنید.`}
                    </span>
                  </div>
                  {isStrictAdmin && (
                    <button
                      type="button"
                      onClick={() =>
                        setServiceStoreModal({
                          isOpen: true,
                          mode: 'renewal',
                          tenant: currTenant,
                        })
                      }
                      className="px-3.5 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 dark:bg-[#1DB954] dark:hover:bg-[#1ed760] text-white dark:text-black font-extrabold flex items-center gap-1.5 shrink-0 cursor-pointer transition-colors"
                    >
                      <CreditCard className="w-3.5 h-3.5" />
                      <span>تمدید آنلاین اشتراک</span>
                    </button>
                  )}
                </div>
              );
            })()}
          {loading ? (
            activeTab === 'dashboard' ? (
              <DashboardSkeleton />
            ) : (
              <div className="flex flex-col items-center justify-center h-64 space-y-3">
                <div className="w-8 h-8 rounded-full border-2 border-emerald-500 dark:border-[#1DB954] border-t-transparent animate-spin" />
                <div className="text-xs text-slate-500 dark:text-[#A7A7A7]">در حال بارگذاری اطلاعات سامانه...</div>
              </div>
            )
          ) : (
            <div className="w-full">
              <ErrorBoundary key={activeTab} fallbackTitle="خطا در بارگذاری این صفحه" onReset={loadAllData}>
                {activeTab === 'dashboard' && (
                  <DashboardView
                    customers={userScopedCustomers}
                    reports={userScopedReports}
                    adminReports={adminReports}
                    personnelList={personnelList}
                    currentPersonnel={currentPersonnel}
                    isAdmin={isCurrentUserAdmin}
                    bffStatus={bffStatus}
                    dashboardSummary={dashboardSummary}
                    activeTenantId={activeTenantId}
                    onSelectCustomer={openCustomerDetail}
                    onOpenNewCustomer={() => {
                      setEditingCustomer(null);
                      setIsCustomerModalOpen(true);
                    }}
                    onOpenQuickAddCustomer={() => setIsQuickAddModalOpen(true)}
                    onOpenAddReport={() => {
                      setReportPreselectedCustomerId(undefined);
                      setReportPreselectedCustomer(null);
                      setReportLockCustomer(false);
                      setReportInitialPhone(undefined);
                      setIsAddReportModalOpen(true);
                    }}
                    onNavigateToTab={(tab, sub) => {
                      handleNavigateToTab(tab, sub);
                    }}
                  />
                )}

                {activeTab === 'customers' && (
                  <CustomersView
                    customers={filteredCustomers}
                    personnelList={personnelList}
                    currentPersonnel={currentPersonnel}
                    currentUser={currentUser}
                    isAdmin={isCurrentUserAdmin}
                    activeTenantId={activeTenantId}
                    onSelectCustomer={openCustomerDetail}
                    onOpenNewCustomerModal={() => {
                      setEditingCustomer(null);
                      setIsCustomerModalOpen(true);
                    }}
                    onOpenQuickAddCustomer={() => setIsQuickAddModalOpen(true)}
                    onOpenMergeModal={() => {
                      setMergeInitialCustomerIds([]);
                      setIsMergeModalOpen(true);
                    }}
                    selectedMarketerId={selectedMarketerId}
                    onSelectMarketerId={setSelectedMarketerId}
                    statusFilter={statusFilter}
                    onSelectStatusFilter={setStatusFilter}
                    showExpiredOnly={showExpiredOnly}
                    onToggleExpiredOnly={setShowExpiredOnly}
                    externalSearchQuery={externalCustomerSearch}
                  />
                )}

                {activeTab === 'free_customers' && (
                  <FreeCustomersView
                    customers={customers}
                    reports={reports}
                    personnelList={personnelList}
                    currentPersonnel={currentPersonnel}
                    currentUser={currentUser}
                    isAdmin={isCurrentUserAdmin}
                    activeTenantId={activeTenantId}
                    onClaimCustomer={handleClaimCustomer}
                    onSelectCustomer={openCustomerDetail}
                    showToast={showToast}
                  />
                )}

                {activeTab === 'reports' && (
                  <ReportsView
                    reports={userScopedReports}
                    customers={userScopedCustomers}
                    personnelList={personnelList}
                    currentPersonnel={currentPersonnel}
                    currentUser={currentUser}
                    isAdmin={isCurrentUserAdmin}
                    isSuperAdmin={isSuperAdmin}
                    activeTenantId={activeTenantId}
                    onOpenAddReportModal={(customerId?: string) => {
                      setReportPreselectedCustomerId(customerId);
                      setReportPreselectedCustomer(null);
                      setReportLockCustomer(false);
                      setReportInitialPhone(undefined);
                      setIsAddReportModalOpen(true);
                    }}
                    onSelectCustomer={openCustomerDetail}
                  />
                )}

                {activeTab === 'analytics' && (
                  <AnalyticsView
                    reports={userScopedReports}
                    customers={userScopedCustomers}
                    personnelList={personnelList}
                    currentPersonnel={currentPersonnel}
                    currentUser={currentUser}
                    isAdmin={isCurrentUserAdmin}
                    activeTenantId={activeTenantId}
                    onSelectCustomer={openCustomerDetail}
                  />
                )}

                {activeTab === 'admin_reports' && (
                  <AdminReportsView
                    key={`admin_reports_${activeTenantId}`}
                    adminReports={adminReports}
                    personnelList={personnelList}
                    currentPersonnel={currentPersonnel}
                    currentUser={currentUser}
                    isAdmin={isCurrentUserAdmin}
                    isSuperAdmin={isSuperAdmin}
                    onSubmitReport={handleSubmitAdminReport}
                  />
                )}

                {activeTab === 'team' && (
                  <TeamManagementView
                    initialSubTab={teamSubTab}
                    personnelList={personnelList}
                    customers={customers}
                    dashboardSummary={dashboardSummary}
                    leaveRequests={leaveRequests}
                    currentPersonnel={currentPersonnel}
                    isAdmin={isCurrentUserAdmin}
                    isSuperAdmin={isSuperAdmin}
                    tenants={tenants}
                    activeTenantId={activeTenantId}
                    onCreatePersonnel={handleCreatePersonnel}
                    onUpdatePersonnel={handleUpdatePersonnel}
                    onDeletePersonnel={handleDeletePersonnel}
                    onBulkExtendOwnership={handleBulkExtendOwnership}
                    onBulkSwitchOwnership={handleBulkSwitchOwnership}
                    onUpdateLeaveStatus={handleUpdateLeaveStatus}
                    onSelectCustomer={openCustomerDetail}
                    onLogoutAllUsers={isSuperAdmin ? handleLogoutAllUsers : undefined}
                    onImpersonateColleague={
                      isStrictAdmin && !impersonationInfo?.active
                        ? handleImpersonateColleague
                        : undefined
                    }
                    onRefreshData={loadAllData}
                    showToast={showToast}
                  />
                )}

                {activeTab === 'personal_portal' && (
                  <PersonalPortalView
                    currentPersonnel={currentPersonnel}
                    currentUser={currentUser}
                    isAdmin={isCurrentUserAdmin}
                    leaveRequests={leaveRequests}
                    advanceRequests={advanceRequests}
                    personnelList={personnelList}
                    initialTab={portalSubTab}
                    onUpdateProfile={handleUpdateProfile}
                    onChangePassword={handleChangePassword}
                    onCreateLeaveRequest={handleCreateLeaveRequest}
                    onUpdateLeaveStatus={handleUpdateLeaveStatus}
                    onDeleteLeaveRequest={handleDeleteLeaveRequest}
                    onCreateAdvanceRequest={handleCreateAdvanceRequest}
                    onUpdateAdvanceStatus={handleUpdateAdvanceStatus}
                    onDeleteAdvanceRequest={handleDeleteAdvanceRequest}
                    onLogout={handleLogout}
                    showToast={showToast}
                  />
                )}

                {activeTab === 'tenants' && canAccessTenantsTab && (
                  <TenantsManagementView
                    tenants={tenants}
                    activeTenantId={activeTenantId}
                    onSelectTenant={handleSelectTenant}
                    onRefreshTenants={loadTenants}
                    showToast={showToast}
                    isAdmin={isSuperAdmin}
                    customers={customers}
                    personnelList={personnelList}
                  />
                )}

                {activeTab === 'subscription' && isStrictAdmin && (
                  <SubscriptionBillingView
                    activeTenantId={activeTenantId}
                    onOpenStoreModal={(mode, tenant) =>
                      setServiceStoreModal({
                        isOpen: true,
                        mode,
                        tenant:
                          tenant ||
                          tenants.find((t) => isTenantIdMatch(t.id, activeTenantId, t.slug)) ||
                          null,
                      })
                    }
                  />
                )}

                {activeTab === 'saas_admin' && canAccessSaasAdminTab && (
                  <SaaSAdminView />
                )}

                {activeTab === 'payroll' && (
                  <PayrollView
                    key={`payroll_${activeTenantId}`}
                    personnelList={personnelList}
                    currentPersonnel={currentPersonnel}
                    isAdmin={isCurrentUserAdmin}
                    showToast={showToast}
                    onOpenCustomerReport={openCustomerWithReport}
                  />
                )}

                {activeTab === ('customer_detail' as NavTab) && (

                  (() => {
                    const activeCust = (activeCustomerModalId && customerModalCache[activeCustomerModalId]) ||
                      customers.find((c) => c.id === activeCustomerModalId) ||
                      customers[0] ||
                      null;

                    return activeCust ? (
                      <CustomerDetailModal
                        customer={activeCust}
                        isOpen={true}
                        isPopup={false}
                        onClose={() => {
                          setJustClaimedCustomerId(null);
                          handleNavigateToTab('customers');
                        }}
                        onAddReport={handleAddCustomerReport}
                        onReassign={handleReassignCustomer}
                        onAddContact={handleAddCustomerContact}
                        onClaimFreeCustomer={handleClaimAndOpenReports}
                        justClaimedFromDuplicate={justClaimedCustomerId === String(activeCust.id)}
                        onEdit={(cust) => {
                          setEditingCustomer(cust);
                          setIsCustomerModalOpen(true);
                        }}
                        onDelete={(custId) => {
                          handleDeleteCustomer(custId);
                          handleNavigateToTab('customers');
                        }}
                        onOpenMerge={(customerId) => {
                          setMergeInitialCustomerIds([customerId]);
                          setIsMergeModalOpen(true);
                        }}
                        personnelList={personnelList}
                        currentPersonnel={currentPersonnel}
                        currentUser={currentUser}
                        isAdmin={isCurrentUserAdmin}
                        isSuperAdmin={isSuperAdmin}
                        enableUnitSalesCommission={activeTenantUnitSalesEnabled}
                        tenantUnitSalesMap={tenantUnitSalesMap}
                        highlightReportTarget={highlightedReportTarget}
                        isLoadingDetails={loadingCustomerModalId === String(activeCust.id)}
                        loadError={loadingCustomerModalId === String(activeCust.id) ? null : customerModalLoadError}
                        onRetryLoadDetails={() => void hydrateCustomerModal(String(activeCust.id))}
                      />
                    ) : (
                      <div className="flex flex-col items-center justify-center h-64 space-y-3">
                        <div className="w-8 h-8 rounded-full border-2 border-emerald-500 dark:border-[#1DB954] border-t-transparent animate-spin" />
                        <div className="text-xs text-slate-500 dark:text-[#A7A7A7]">در حال دریافت اطلاعات کامل پرونده مشتری...</div>
                      </div>
                    );
                  })()
                )}
              </ErrorBoundary>
            </div>
          )}
        </main>

        {/* Mobile Bottom Navigation Bar (Pinned flush at bottom of viewport flex shell) */}
        <nav className="lg:hidden shrink-0 z-30 w-full pb-safe-nav bg-white dark:bg-[#0c0c0c] border-t border-slate-200 dark:border-[#282828] select-none shadow-[0_-4px_16px_rgba(0,0,0,0.06)] dark:shadow-[0_-4px_16px_rgba(0,0,0,0.4)]">
          <div className="h-[52px] flex items-center justify-around px-1">
          <button
            onClick={() => handleNavigateToTab('dashboard')}
            className={`flex flex-col items-center justify-center flex-1 h-full py-1 text-[10px] transition-colors cursor-pointer ${
              activeTab === 'dashboard' ? 'text-emerald-600 dark:text-[#1DB954] font-bold' : 'text-slate-500 dark:text-[#888888] hover:text-slate-800 dark:hover:text-white'
            }`}
          >
            <LayoutDashboard className="w-4 h-4 mb-0.5" />
            <span>داشبورد</span>
          </button>

          <button
            onClick={() => handleNavigateToTab('customers')}
            className={`flex flex-col items-center justify-center flex-1 h-full py-1 text-[10px] transition-colors relative cursor-pointer ${
              activeTab === 'customers' ? 'text-emerald-600 dark:text-[#1DB954] font-bold' : 'text-slate-500 dark:text-[#888888] hover:text-slate-800 dark:hover:text-white'
            }`}
          >
            <div className="relative">
              <Users className="w-4 h-4 mb-0.5" />
              {expiredCount > 0 && (
                <span className="absolute -top-1 -right-2 w-2 h-2 rounded-full bg-[#E22134] animate-pulse" />
              )}
            </div>
            <span>مشتریان</span>
          </button>

          <button
            onClick={() => handleNavigateToTab('free_customers')}
            className={`flex flex-col items-center justify-center flex-1 h-full py-1 text-[10px] transition-colors relative cursor-pointer ${
              activeTab === 'free_customers' ? 'text-emerald-600 dark:text-[#1DB954] font-bold' : 'text-slate-500 dark:text-[#888888] hover:text-slate-800 dark:hover:text-white'
            }`}
          >
            <div className="relative">
              <Unlock className="w-4 h-4 mb-0.5" />
              {freeCustomersCount > 0 && (
                <span className="absolute -top-1 -right-2 px-1 py-0.2 rounded-full bg-emerald-500 dark:bg-[#1DB954] text-white dark:text-black font-mono font-bold text-[8px]">
                  {freeCustomersCount}
                </span>
              )}
            </div>
            <span>آزاد</span>
          </button>

          <button
            onClick={() => handleNavigateToTab('reports')}
            className={`flex flex-col items-center justify-center flex-1 h-full py-1 text-[10px] transition-colors cursor-pointer ${
              activeTab === 'reports' ? 'text-emerald-600 dark:text-[#1DB954] font-bold' : 'text-slate-500 dark:text-[#888888] hover:text-slate-800 dark:hover:text-white'
            }`}
          >
            <MessageSquareText className="w-4 h-4 mb-0.5" />
            <span>مذاکرات</span>
          </button>

          <button
            onClick={() => handleNavigateToTab('analytics')}
            className={`flex flex-col items-center justify-center flex-1 h-full py-1 text-[10px] transition-colors cursor-pointer ${
              activeTab === 'analytics' ? 'text-emerald-600 dark:text-[#1DB954] font-bold' : 'text-slate-500 dark:text-[#888888] hover:text-slate-800 dark:hover:text-white'
            }`}
          >
            <BarChart3 className="w-4 h-4 mb-0.5" />
            <span>نمودارها</span>
          </button>

          <button
            onClick={() => handleNavigateToTab('admin_reports')}
            className={`flex flex-col items-center justify-center flex-1 h-full py-1 text-[10px] transition-colors cursor-pointer ${
              activeTab === 'admin_reports' ? 'text-emerald-600 dark:text-[#1DB954] font-bold' : 'text-slate-500 dark:text-[#888888] hover:text-slate-800 dark:hover:text-white'
            }`}
          >
            <ClipboardCheck className="w-4 h-4 mb-0.5" />
            <span>عملکرد</span>
          </button>
          <button
            onClick={() => handleNavigateToTab('personal_portal', 'profile')}
            className={`flex flex-col items-center justify-center flex-1 h-full py-1 text-[10px] transition-colors cursor-pointer ${
              activeTab === 'personal_portal' ? 'text-emerald-600 dark:text-[#1DB954] font-bold' : 'text-slate-500 dark:text-[#888888] hover:text-slate-800 dark:hover:text-white'
            }`}
          >
            <User className="w-4 h-4 mb-0.5" />
            <span>پنل من</span>
          </button>
          </div>
        </nav>
      </div>

      {/* Offline PWA Banner */}
      <OfflineIndicator />

      {/* Active Customer Detail Modal (Full Popup) - smoothly swaps out while editing the same customer */}
      {(() => {
        if (!activeCustomerModalId) return null;
        const isEditingThisPopupCustomer = Boolean(
          isCustomerModalOpen &&
            editingCustomer &&
            String(editingCustomer.id) === String(activeCustomerModalId)
        );
        if (isEditingThisPopupCustomer) return null;

        const activeCust = customerModalCache[activeCustomerModalId] ||
          customers.find((c) => String(c.id) === String(activeCustomerModalId));
        if (!activeCust) return null;

        return (
          <ErrorBoundary onReset={() => handleCloseCustomerModal(String(activeCust.id))}>
            <CustomerDetailModal
              customer={activeCust}
              isOpen={true}
              isMinimized={false}
              isPopup={true}
              onToggleMinimize={() => handleMinimizeCustomer(String(activeCust.id))}
              onClose={() => handleCloseCustomerModal(String(activeCust.id))}
              onAddReport={handleAddCustomerReport}
              onReassign={handleReassignCustomer}
              onAddContact={handleAddCustomerContact}
              onClaimFreeCustomer={handleClaimAndOpenReports}
              justClaimedFromDuplicate={justClaimedCustomerId === String(activeCust.id)}
              onEdit={(cust) => {
                setEditingCustomer(cust);
                setIsCustomerModalOpen(true);
              }}
              onDelete={(custId) => {
                handleDeleteCustomer(custId);
                handleCloseCustomerModal(custId);
              }}
              onOpenMerge={(customerId) => {
                setMergeInitialCustomerIds([customerId]);
                setIsMergeModalOpen(true);
              }}
              personnelList={personnelList}
              currentPersonnel={currentPersonnel}
              currentUser={currentUser}
              isAdmin={isCurrentUserAdmin}
              isSuperAdmin={isSuperAdmin}
              enableUnitSalesCommission={activeTenantUnitSalesEnabled}
              tenantUnitSalesMap={tenantUnitSalesMap}
              highlightReportTarget={highlightedReportTarget}
              isLoadingDetails={loadingCustomerModalId === String(activeCust.id)}
              loadError={loadingCustomerModalId === String(activeCust.id) ? null : customerModalLoadError}
              onRetryLoadDetails={() => void hydrateCustomerModal(String(activeCust.id))}
            />
          </ErrorBoundary>
        );
      })()}

      {/* Customer Registration & Edit Modal (Rendered after DetailModal with higher z-index) */}
      <CustomerModal
        isOpen={isCustomerModalOpen}
        onClose={() => {
          setIsCustomerModalOpen(false);
          setEditingCustomer(null);
        }}
        onSave={handleSaveCustomer}
        onClaimFreeCustomer={handleClaimAndOpenReports}
        editingCustomer={editingCustomer}
        personnelList={personnelList}
        currentPersonnel={currentPersonnel}
        currentUser={currentUser}
        isAdmin={isCurrentUserAdmin}
        openedFromProfile={Boolean(
          editingCustomer &&
            ((activeCustomerModalId && String(editingCustomer.id) === String(activeCustomerModalId)) ||
              activeTab === 'customer_detail')
        )}
      />

      {/* Responsive Multi-Customer Minimized Dock Bar (Bottom Dock Tray - Placed above mobile bottom nav bar on mobile) */}
      {minimizedCustomerIds.length > 0 && (
        <div className="fixed bottom-[calc(3.75rem+min(var(--safe-area-bottom),18px))] lg:bottom-4 left-3 sm:left-4 z-40 flex items-center gap-2 max-w-[calc(100vw-24px)] overflow-x-auto py-1 px-1 scrollbar-none animate-in slide-in-from-bottom-3 pointer-events-auto">
          {minimizedCustomerIds.map((cid) => {
            const cust = customerModalCache[cid] || customers.find((c) => String(c.id) === String(cid));
            if (!cust) return null;
            const statusTheme = getStatusTheme(cust.status);

            return (
              <div
                key={cid}
                className="flex items-center gap-2 sm:gap-2.5 bg-white/95 dark:bg-[#181818]/95 backdrop-blur-md border border-slate-300 dark:border-[#333] shadow-xl rounded-2xl p-2 sm:px-3 sm:py-2.5 transition-all hover:border-emerald-500 dark:hover:border-[#1DB954] hover:shadow-2xl flex-shrink-0 group"
              >
                <div
                  onClick={() => handleRestoreCustomer(cid)}
                  className="flex items-center gap-2 sm:gap-2.5 cursor-pointer select-none"
                  title="بازگشت و باز کردن پرونده"
                >
                  <div className="w-8 h-8 rounded-xl bg-emerald-50 dark:bg-[#1DB954]/15 border border-emerald-300 dark:border-[#1DB954]/30 flex items-center justify-center text-emerald-600 dark:text-[#1DB954] font-black text-xs flex-shrink-0 group-hover:scale-105 transition-transform">
                    {(cust.manager_name?.trim() || cust.negotiator_name?.trim() || cust.company_name).charAt(0)}
                  </div>
                  <div className="text-right max-w-[110px] sm:max-w-[150px]">
                    <div className="text-xs font-bold text-slate-900 dark:text-white truncate group-hover:text-emerald-600 dark:group-hover:text-[#1DB954] transition-colors">
                      {cust.manager_name?.trim() || cust.negotiator_name?.trim() || cust.company_name}
                    </div>
                    <div className="text-[10px] text-slate-500 dark:text-[#888] truncate">
                      {cust.company_name}
                    </div>
                  </div>
                </div>

                <div className="flex items-center gap-1 border-r border-slate-200 dark:border-[#2c2c2c] pr-1.5 mr-0.5">
                  <button
                    type="button"
                    onClick={() => handleRestoreCustomer(cid)}
                    className="p-1 rounded-lg hover:bg-slate-100 dark:hover:bg-[#282828] text-emerald-600 dark:text-[#1DB954] transition-colors cursor-pointer"
                    title="بزرگ‌نمایی و باز کردن پرونده"
                  >
                    <Maximize2 className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => handleCloseCustomerModal(cid)}
                    className="p-1 rounded-lg hover:bg-red-100 dark:hover:bg-red-950/60 text-slate-400 hover:text-red-600 dark:hover:text-red-400 transition-colors cursor-pointer"
                    title="بستن این پرونده"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}



      {/* Standalone Add Report Modal */}
      <AddReportModal
        isOpen={isAddReportModalOpen}
        onClose={() => {
          setIsAddReportModalOpen(false);
          setReportPreselectedCustomerId(undefined);
          setReportPreselectedCustomer(null);
          setReportLockCustomer(false);
          setReportInitialPhone(undefined);
        }}
        customers={customers}
        personnelList={personnelList}
        currentPersonnel={currentPersonnel}
        currentUser={currentUser}
        isAdmin={Boolean(
          currentUser?.is_admin ||
          currentUser?.app_role === 'admin' ||
          currentPersonnel?.role === 'admin'
        )}
        onSaveReport={handleAddCustomerReport}
        preselectedCustomerId={reportPreselectedCustomerId}
        preselectedCustomer={reportPreselectedCustomer}
        lockCustomer={reportLockCustomer}
        initialPhone={reportInitialPhone}
        enableUnitSalesCommission={activeTenantUnitSalesEnabled}
        tenantUnitSalesMap={tenantUnitSalesMap}
      />

      {/* Admin Customer Merge Modal */}
      <MergeCustomersModal
        isOpen={isMergeModalOpen}
        onClose={() => {
          setIsMergeModalOpen(false);
          setMergeInitialCustomerIds([]);
        }}
        customers={customers}
        reports={reports}
        personnelList={personnelList}
        initialSelectedCustomerIds={mergeInitialCustomerIds}
        onMerge={handleMergeCustomers}
      />

      {/* Quick Add Customer by Phone Modal */}
      <QuickAddCustomerModal
        isOpen={isQuickAddModalOpen}
        onClose={() => {
          setIsQuickAddModalOpen(false);
          setQuickAddInitialPhone(undefined);
        }}
        onQuickAdd={handleQuickAddCustomer}
        onClaimFreeCustomer={handleClaimAndOpenReports}
        personnelList={personnelList}
        currentPersonnel={currentPersonnel}
        currentUser={currentUser}
        isAdmin={Boolean(
          currentUser?.is_admin ||
          currentUser?.app_role === 'admin' ||
          currentPersonnel?.role === 'admin'
        )}
        initialPhone={quickAddInitialPhone}
        showToast={showToast}
      />

      {/* User Login & Registration Modal */}
      <AuthModal
        isOpen={isAuthModalOpen}
        onClose={() => setIsAuthModalOpen(false)}
        onAuthSuccess={handleAuthSuccess}
        onOpenServiceStore={() => {
          setIsAuthModalOpen(false);
          openPricingPage();
        }}
      />

      {/* SaaS Service Purchase / Renewal / Upgrade Store Modal */}
      <ServiceStoreModal
        isOpen={serviceStoreModal.isOpen}
        onClose={() => setServiceStoreModal((prev) => ({ ...prev, isOpen: false }))}
        mode={serviceStoreModal.mode}
        targetTenant={serviceStoreModal.tenant}
        currentUser={currentUser}
        currentPersonnel={currentPersonnel}
        onProvisionSuccess={({ orderCode }) => {
          setServiceStoreModal((prev) => ({ ...prev, isOpen: false }));
          setPaymentResult({ orderCode, statusHint: 'success' });
          loadTenants();
          loadAllData(currentPersonnel, currentUser, { forceRefresh: true });
        }}
      />

      {/* Zarinpal Payment Callback Receipt Modal */}
      <PaymentResultModal
        orderCode={paymentResult.orderCode}
        statusHint={paymentResult.statusHint}
        onClose={() => {
          setPaymentResult({ orderCode: null, statusHint: null });
          loadTenants();
          loadAllData(currentPersonnel, currentUser, { forceRefresh: true });
        }}
      />

      {/* Multi-Tenant Organization Management Modal (Super-Admin-only) */}
      {isSuperAdmin && (
        <TenantsManagementModal
          isOpen={isTenantsModalOpen}
          onClose={() => setIsTenantsModalOpen(false)}
          tenants={tenants}
          activeTenantId={activeTenantId}
          onSelectTenant={handleSelectTenant}
          onRefreshTenants={loadTenants}
          showToast={showToast}
          isAdmin={isSuperAdmin}
        />
      )}

      {/* Floating System Toast Notifications */}
      {toast && (
        <div className="fixed top-[calc(var(--safe-area-top)+1rem)] left-1/2 -translate-x-1/2 z-[100] max-w-lg w-full px-4 animate-in slide-in-from-top-4 duration-200">
          <div
            className={`p-3.5 rounded-2xl shadow-2xl flex items-start justify-between gap-3 border ${
              toast.type === 'success'
                ? 'bg-emerald-50 border-emerald-500/40 text-emerald-950 dark:bg-[#141414]/95 dark:border-[#1DB954]/50 dark:text-white shadow-emerald-500/10 dark:shadow-[#1DB954]/10'
                : toast.type === 'error'
                ? 'bg-rose-50 border-rose-500/40 text-rose-950 dark:bg-red-950/95 dark:border-red-500/50 dark:text-white shadow-rose-500/20 dark:shadow-red-500/20'
                : 'bg-white border-slate-200 text-slate-900 dark:bg-[#222222]/95 dark:border-[#444] dark:text-white shadow-slate-900/10 dark:shadow-black/40'
            } backdrop-blur-md`}
          >
            <div className="flex items-start gap-2.5 min-w-0 flex-1">
              {toast.type === 'success' && <CheckCircle className="w-5 h-5 text-emerald-600 dark:text-[#1DB954] flex-shrink-0 mt-0.5" />}
              {toast.type === 'error' && <AlertCircle className="w-5 h-5 text-rose-600 dark:text-red-400 flex-shrink-0 mt-0.5" />}
              {toast.type === 'info' && <Info className="w-5 h-5 text-blue-600 dark:text-blue-400 flex-shrink-0 mt-0.5" />}
              <span className="text-xs font-semibold leading-relaxed break-words whitespace-pre-wrap">{toast.message}</span>
            </div>
            <button
              onClick={() => setToast(null)}
              className="text-slate-400 hover:text-slate-700 dark:text-[#888] dark:hover:text-white p-1 rounded-full hover:bg-black/5 dark:hover:bg-white/10 transition-colors flex-shrink-0 cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
