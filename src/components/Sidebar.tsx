import React, { useState, useEffect } from 'react';
import {
  LayoutDashboard,
  Users,
  Unlock,
  MessageSquareText,
  ClipboardCheck,
  CalendarDays,
  Building2,
  BarChart3,
  User,
  Wallet,
  LogOut,
  ChevronDown,
  KeyRound,
  X,
  Users2,
  UserPlus,
  ArrowLeftRight,
  Clock,
  CalendarCheck,
  ShieldAlert,
  Check,
  Layers,
  Plus,
  Database,
  WalletCards,
  Award,
  CreditCard,
  Crown,
} from 'lucide-react';
import { Personnel, AuthUser, TeamSubTab, Tenant } from '../types';
import { getAvatarUrl, getUserAllowedTenants, isTenantIdMatch, isSystemAdminUser, isSuperAdminUser } from '../utils';

export type NavTab =
  | 'dashboard'
  | 'customers'
  | 'free_customers'
  | 'reports'
  | 'analytics'
  | 'admin_reports'
  | 'team'
  | 'tenants'
  | 'subscription'
  | 'saas_admin'
  | 'personal_portal'
  | 'payroll'
  | 'customer_detail';


interface SidebarProps {
  activeTab: NavTab;
  portalSubTab?: 'profile' | 'leave' | 'advance' | 'bonuses' | 'logout';
  teamSubTab?: TeamSubTab;
  onSelectTab: (tab: NavTab, subTab?: string) => void;
  counts: {
    customers: number;
    expiredCustomers: number;
    freeCustomers?: number;
    reports: number;
    adminReports: number;
    pendingLeaves?: number;
    pendingAdvances?: number;
    totalPersonnel?: number;
    totalTenants?: number;
  };
  currentPersonnel: Personnel | null;
  currentUser?: AuthUser | null;
  isAdmin?: boolean;
  isOpenMobile?: boolean;
  onCloseMobile?: () => void;
  onLogout?: () => void;
  tenants?: Tenant[];
  activeTenantId?: string;
  onSelectTenant?: (tenantId: string) => void;
  onOpenTenantsManagement?: () => void;
}

export const Sidebar: React.FC<SidebarProps> = ({
  activeTab,
  portalSubTab = 'profile',
  teamSubTab = 'colleagues_list',
  onSelectTab,
  counts,
  currentPersonnel,
  currentUser,
  isAdmin = false,
  isOpenMobile,
  onCloseMobile,
  onLogout,
  tenants = [],
  activeTenantId = 'all',
  onSelectTenant,
  onOpenTenantsManagement,
}) => {
  // Collapsible states (auto-expand when active)
  const [isTeamExpanded, setIsTeamExpanded] = useState(activeTab === 'team');
  const [isPortalExpanded, setIsPortalExpanded] = useState(activeTab === 'personal_portal');
  const [isTenantsExpanded, setIsTenantsExpanded] = useState(activeTab === 'tenants');
  const [isOrgMenuOpen, setIsOrgMenuOpen] = useState(false);

  useEffect(() => {
    if (activeTab === 'team') {
      setIsTeamExpanded(true);
    }
    if (activeTab === 'personal_portal') {
      setIsPortalExpanded(true);
    }
    if (activeTab === 'tenants') {
      setIsTenantsExpanded(true);
    }
  }, [activeTab]);

  const effectiveTenants =
    tenants && tenants.length > 0
      ? tenants
      : [
          {
            id: 'default',
            name: 'سازمان مرکزی آلفادسک',
            slug: 'alphadesk-hq',
            status: 'active',
            date_created: '',
          },
        ];

  // Super Admin sees all organizations; regular org admins & staff ONLY see organizations they belong to
  const isSuperAdmin = isSuperAdminUser(currentPersonnel, currentUser);
  const isStrictAdmin = isSystemAdminUser(
    currentPersonnel,
    currentUser || (isAdmin ? { is_admin: true, app_role: 'admin' } : null)
  );
  const userAllowedTenants = getUserAllowedTenants(
    currentPersonnel,
    currentUser || (isAdmin ? { is_admin: true, app_role: 'admin' } : null),
    effectiveTenants
  );
  const canSwitchTenants = isSuperAdmin || userAllowedTenants.length > 1;

  const activeTenant = userAllowedTenants.find((t) =>
    isTenantIdMatch(t.id, activeTenantId, t.slug)
  );
  const activeTenantName =
    activeTenantId === 'all' && isSuperAdmin
      ? 'همه سازمان‌ها (تجمیعی)'
      : activeTenant?.name ||
        (String(currentPersonnel?.tenant_id) === String(activeTenantId) ? currentPersonnel?.tenant_name : null) ||
        userAllowedTenants[0]?.name ||
        currentPersonnel?.tenant_name ||
        (activeTenantId === 'default' || activeTenantId === '1' ? 'سازمان مرکزی آلفادسک' : 'سازمان مرکزی');


  const navItems: {
    id: NavTab;
    label: string;
    icon: React.ComponentType<{ className?: string }>;
    count?: number;
    highlight?: boolean;
    badgeText?: string;
  }[] = [
    {
      id: 'dashboard',
      label: 'داشبورد و آمار',
      icon: LayoutDashboard,
    },
    {
      id: 'customers',
      label: 'مدیریت مشتریان',
      icon: Users,
      count: counts.customers,
      highlight: counts.expiredCustomers > 0,
    },
    {
      id: 'free_customers',
      label: 'مشتریان آزاد',
      icon: Unlock,
      count: counts.freeCustomers,
      highlight: Boolean(counts.freeCustomers && counts.freeCustomers > 0),
    },
    {
      id: 'reports',
      label: 'گزارش‌های مذاکره',
      icon: MessageSquareText,
      count: counts.reports,
    },
    {
      id: 'analytics',
      label: 'گزارشات نموداری',
      icon: BarChart3,
    },
    {
      id: 'admin_reports',
      label: 'گزارش عملکرد پرسنل',
      icon: ClipboardCheck,
      count: counts.adminReports,
    },
    {
      id: 'payroll',
      label: 'حقوق و پورسانت',
      icon: WalletCards,
    },
    {
      id: 'subscription',
      label: 'اشتراک و صورت‌حساب',
      icon: CreditCard,
    },
    {
      id: 'saas_admin',
      label: 'فروش و مدیریت اشتراک‌ها',
      icon: Crown,
    },
  ];

  const totalPortalPending = (counts.pendingLeaves || 0) + (counts.pendingAdvances || 0);
  const isTeamActive = activeTab === 'team';
  const isPortalActive = activeTab === 'personal_portal';
  const isTenantsActive = activeTab === 'tenants';

  // Granular menu permission helper
  const isMenuAllowed = (menuId: string): boolean => {
    if (menuId === 'tenants' || menuId === 'saas_admin') {
      return isSuperAdmin;
    }
    if (menuId === 'subscription') {
      return isStrictAdmin && (!isSuperAdmin || (Boolean(activeTenantId) && activeTenantId !== 'all'));
    }
    if (isAdmin && !currentPersonnel) return true; // Global system admin
    if (menuId === 'payroll' && currentPersonnel?.permissions?.can_approve_bonuses) {
      return true;
    }
    if (currentPersonnel?.permissions?.allowed_menus && Array.isArray(currentPersonnel.permissions.allowed_menus)) {
      return currentPersonnel.permissions.allowed_menus.includes(menuId);
    }
    if (menuId === 'team') {
      return Boolean(isAdmin || currentPersonnel?.role === 'admin' || currentPersonnel?.role === 'sales_manager');
    }
    if (menuId === 'payroll') {
      return Boolean(isAdmin || currentPersonnel?.role === 'admin');
    }
    return true;
  };


  const visibleNavItems = navItems.filter((item) => isMenuAllowed(item.id));
  const canAccessTeam = isMenuAllowed('team');
  const canAccessPortal = isMenuAllowed('personal_portal');
  const canAccessTenants = isSuperAdmin;

  return (
    <>
      {/* Mobile Backdrop Overlay */}
      {isOpenMobile && (
        <div
          onClick={onCloseMobile}
          className="fixed inset-0 bg-black/75 backdrop-blur-xs z-[60] lg:hidden transition-opacity"
          aria-hidden="true"
        />
      )}

      {/* Main Sidebar Element */}
      <aside
        className={`fixed inset-y-0 right-0 z-[70] w-72 max-w-[85vw] bg-white dark:bg-[#000000] h-full pt-safe pb-safe flex flex-col border-l border-slate-200 dark:border-[#282828] select-none transition-all duration-300 ease-in-out lg:static lg:z-auto lg:w-64 lg:h-full lg:pt-0 lg:pb-0 lg:flex-shrink-0 lg:translate-x-0 lg:opacity-100 lg:visible lg:pointer-events-auto ${
          isOpenMobile
            ? 'translate-x-0 opacity-100 visible pointer-events-auto shadow-2xl'
            : 'translate-x-full opacity-0 invisible pointer-events-none'
        }`}
      >
        {/* Brand Header */}
        <div className="p-4 sm:p-6 pb-4 flex items-center justify-between border-b border-slate-200 dark:border-[#181818] lg:border-none">
          <div className="flex items-center gap-3">
            <div className="w-9 h-9 rounded-xl bg-[#1DB954] flex items-center justify-center text-black font-black text-lg shadow-lg shadow-[#1DB954]/20 flex-shrink-0">
              <Building2 className="w-5 h-5 text-black stroke-[2.5]" />
            </div>
            <div>
              <h1 className="font-extrabold text-slate-900 dark:text-white text-base tracking-tight flex items-center gap-1.5">
                <span>AlphaDesk</span>
                <span className="text-emerald-700 bg-emerald-100 dark:text-[#1DB954] dark:bg-[#1DB954]/15 text-xs font-mono font-bold px-1.5 py-0.5 rounded">
                  CRM
                </span>
              </h1>
              <p className="text-slate-500 dark:text-[#A7A7A7] text-[11px]">آلفادسک • مدیریت ارتباط و پرسنل</p>
            </div>
          </div>

          {/* Close button on mobile */}
          <button
            type="button"
            onClick={onCloseMobile}
            className="lg:hidden w-9 h-9 flex items-center justify-center rounded-lg bg-slate-100 hover:bg-slate-200 dark:bg-[#181818] text-slate-600 hover:text-slate-900 dark:text-[#A7A7A7] dark:hover:text-white border border-slate-200 dark:border-transparent transition-colors cursor-pointer"
            aria-label="بستن منو"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Active Organization Switcher in Sidebar */}
        <div className="px-3 pt-2 pb-1 relative z-20">
          <div className="relative">
            {canSwitchTenants ? (
              <button
                onClick={() => setIsOrgMenuOpen(!isOrgMenuOpen)}
                className="w-full flex items-center justify-between p-2.5 rounded-xl bg-slate-100 hover:bg-slate-200/80 dark:bg-[#141414] dark:hover:bg-[#1a1a1a] border border-slate-200 dark:border-[#262626] hover:border-emerald-500/50 dark:hover:border-[#1DB954]/50 transition-all text-right group shadow-xs cursor-pointer"
                title="تغییر یا مدیریت سازمان فعال"
              >
                <div className="flex items-center gap-2.5 min-w-0">
                  <div className="w-7 h-7 rounded-lg bg-white dark:bg-[#202020] border border-slate-200 dark:border-[#303030] flex items-center justify-center text-emerald-600 dark:text-[#1DB954] flex-shrink-0 group-hover:scale-105 transition-transform shadow-xs">
                    <Building2 className="w-4 h-4" />
                  </div>
                  <div className="min-w-0 text-right">
                    <div className="flex items-center gap-1.5">
                      <span className="text-[10px] text-slate-500 dark:text-[#888888] font-medium">سازمان فعال:</span>
                      <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 dark:bg-[#1DB954] animate-pulse"></span>
                    </div>
                    <div className="text-xs font-bold text-slate-900 dark:text-white truncate max-w-[130px]">
                      {activeTenantName}
                    </div>
                  </div>
                </div>
                <ChevronDown
                  className={`w-4 h-4 text-slate-400 group-hover:text-slate-700 dark:text-[#888888] dark:group-hover:text-white transition-transform ${
                    isOrgMenuOpen ? 'rotate-180' : ''
                  }`}
                />
              </button>
            ) : (
              <div className="w-full flex items-center justify-between p-2.5 rounded-xl bg-slate-100 dark:bg-[#141414] border border-slate-200 dark:border-[#262626] text-right">
                <div className="flex items-center gap-2.5 min-w-0">
                  <div className="w-7 h-7 rounded-lg bg-white dark:bg-[#202020] border border-slate-200 dark:border-[#303030] flex items-center justify-center text-emerald-600 dark:text-[#1DB954] flex-shrink-0 shadow-xs">
                    <Building2 className="w-4 h-4" />
                  </div>
                  <div className="min-w-0 text-right">
                    <div className="text-[10px] text-slate-500 dark:text-[#888888] font-medium">سازمان شما:</div>
                    <div className="text-xs font-bold text-slate-900 dark:text-white truncate max-w-[150px]">
                      {activeTenantName}
                    </div>
                  </div>
                </div>
              </div>
            )}

            {/* Dropdown Menu (only if user can switch) */}
            {canSwitchTenants && isOrgMenuOpen && (
              <div className="absolute top-full right-0 left-0 mt-1.5 bg-white dark:bg-[#181818] border border-slate-200 dark:border-[#333333] rounded-xl shadow-xl shadow-slate-900/10 dark:shadow-2xl p-1.5 z-50 text-right backdrop-blur-md animate-in fade-in zoom-in-95 duration-100">
                <div className="px-2 py-1.5 text-[10px] text-slate-500 dark:text-[#888] font-semibold border-b border-slate-100 dark:border-[#252525] flex items-center justify-between">
                  <span>انتخاب سازمان فعال</span>
                  <span className="text-[9px] font-mono text-emerald-600 dark:text-[#1DB954]">
                    {userAllowedTenants.length} سازمان
                  </span>
                </div>

                <div className="max-h-48 overflow-y-auto space-y-0.5 py-1">
                  {isSuperAdmin && (
                    <button
                      onClick={() => {
                        onSelectTenant?.('all');
                        setIsOrgMenuOpen(false);
                      }}
                      className={`w-full flex items-center justify-between px-2.5 py-2 rounded-lg text-xs transition-colors cursor-pointer ${
                        activeTenantId === 'all'
                          ? 'bg-emerald-50 text-emerald-700 dark:bg-[#1DB954]/15 dark:text-[#1DB954] font-bold'
                          : 'text-slate-600 hover:text-slate-900 hover:bg-slate-100 dark:text-[#B3B3B3] dark:hover:text-white dark:hover:bg-[#222222]'
                      }`}
                    >
                      <span className="flex items-center gap-2">
                        <Layers className="w-3.5 h-3.5 text-emerald-600 dark:text-[#1DB954]" />
                        <span>همه سازمان‌ها (تجمیعی)</span>
                      </span>
                      {activeTenantId === 'all' && <Check className="w-3.5 h-3.5 text-emerald-600 dark:text-[#1DB954]" />}
                    </button>
                  )}

                  {userAllowedTenants.map((t) => {
                    const isSelected = isTenantIdMatch(activeTenantId, t.id, t.slug);
                    return (
                      <button
                        key={t.id}
                        onClick={() => {
                          onSelectTenant?.(String(t.id));
                          setIsOrgMenuOpen(false);
                        }}
                        className={`w-full flex items-center justify-between px-2.5 py-2 rounded-lg text-xs transition-colors cursor-pointer ${
                          isSelected
                            ? 'bg-emerald-50 text-emerald-700 dark:bg-[#1DB954]/15 dark:text-[#1DB954] font-bold'
                            : 'text-slate-600 hover:text-slate-900 hover:bg-slate-100 dark:text-[#B3B3B3] dark:hover:text-white dark:hover:bg-[#222222]'
                        }`}
                      >
                        <span className="truncate max-w-[140px]">{t.name}</span>
                        {isSelected && (
                          <Check className="w-3.5 h-3.5 text-emerald-600 dark:text-[#1DB954] flex-shrink-0" />
                        )}
                      </button>
                    );
                  })}
                </div>

                {canAccessTenants && (
                  <div className="pt-1.5 mt-1 border-t border-slate-100 dark:border-[#252525]">
                    <button
                      onClick={() => {
                        setIsOrgMenuOpen(false);
                        onOpenTenantsManagement?.();
                      }}
                      className="w-full flex items-center justify-center gap-1.5 px-2.5 py-2 rounded-lg bg-slate-100 hover:bg-slate-200 dark:bg-[#202020] dark:hover:bg-[#282828] text-slate-700 hover:text-slate-900 dark:text-[#CCC] dark:hover:text-white text-xs font-semibold transition-colors border border-slate-200 dark:border-[#333333] cursor-pointer"
                    >
                      <Plus className="w-3.5 h-3.5 text-slate-500 dark:text-[#888]" />
                      <span>مدیریت و ایجاد سازمان جدید</span>
                    </button>
                  </div>
                )}
              </div>
            )}
          </div>
        </div>

        {/* Navigation Links */}
        <nav className="flex-1 px-3 py-3 space-y-1.5 overflow-y-auto">
          <div className="px-3 pb-1.5 text-[10px] font-bold tracking-wider text-slate-400 dark:text-[#777] uppercase">
            بخش‌های اصلی سامانه
          </div>

          {visibleNavItems.map((item) => {
            const Icon = item.icon;
            const isActive = activeTab === item.id;

            return (
              <button
                key={item.id}
                onClick={() => {
                  onSelectTab(item.id);
                  onCloseMobile?.();
                }}
                className={`w-full flex items-center justify-between px-3 py-2.5 rounded-lg text-xs font-semibold transition-all group cursor-pointer ${
                  isActive
                    ? 'bg-emerald-50 text-emerald-900 dark:bg-[#282828] dark:text-white shadow-xs border border-emerald-200 dark:border-transparent font-bold'
                    : 'text-slate-600 hover:text-slate-900 hover:bg-slate-100 dark:text-[#B3B3B3] dark:hover:text-white dark:hover:bg-[#181818]'
                }`}
              >
                <div className="flex items-center gap-3">
                  <Icon
                    className={`w-4 h-4 transition-colors ${
                      isActive ? 'text-emerald-600 dark:text-[#1DB954]' : 'text-slate-400 group-hover:text-slate-700 dark:text-[#A7A7A7] dark:group-hover:text-white'
                    }`}
                  />
                  <span>{item.label}</span>
                </div>

                {item.badgeText && (
                  <div className="flex items-center gap-1.5">
                    <span className="text-[10px] px-1.5 py-0.5 rounded bg-slate-100 text-slate-600 dark:bg-[#282828] dark:text-[#A7A7A7] font-normal border border-slate-200 dark:border-[#3e3e3e]">
                      {item.badgeText}
                    </span>
                  </div>
                )}
              </button>
            );
          })}

          {/* -------------------------------------------------------- */}
          {/* Admin Accordion: همکاران (Colleagues & Ownership)       */}
          {/* -------------------------------------------------------- */}
          {canAccessTeam && (
            <div>
              <button
                type="button"
                onClick={(e) => {
                  e.preventDefault();
                  e.stopPropagation();
                  setIsTeamExpanded((prev) => !prev);
                }}
                className={`w-full flex items-center justify-between px-3 py-2.5 rounded-lg text-xs font-semibold transition-all group cursor-pointer ${
                  isTeamActive
                    ? 'bg-emerald-50 text-emerald-900 dark:bg-[#282828] dark:text-white shadow-xs border border-emerald-200 dark:border-transparent font-bold'
                    : 'text-slate-600 hover:text-slate-900 hover:bg-slate-100 dark:text-[#B3B3B3] dark:hover:text-white dark:hover:bg-[#181818]'
                }`}
              >
                <div className="flex items-center gap-3">
                  <Users2
                    className={`w-4 h-4 transition-colors ${
                      isTeamActive ? 'text-emerald-600 dark:text-[#1DB954]' : 'text-slate-400 group-hover:text-slate-700 dark:text-[#A7A7A7] dark:group-hover:text-white'
                    }`}
                  />
                  <span>همکاران</span>
                </div>

                <ChevronDown
                  className={`w-3.5 h-3.5 text-slate-400 dark:text-[#888] transition-transform duration-200 ${
                    isTeamExpanded ? 'rotate-180 text-slate-900 dark:text-white' : ''
                  }`}
                />
              </button>

              {/* Team Sub-menu Items */}
              {isTeamExpanded && (
                <div className="mt-1 mr-3 pr-2.5 border-r-2 border-slate-200 dark:border-[#282828] space-y-1 animate-in fade-in slide-in-from-top-1 duration-150">
                  {/* 1. Register New Colleague */}
                  <button
                    onClick={() => {
                      onSelectTab('team', 'new_colleague');
                      onCloseMobile?.();
                    }}
                    className={`w-full flex items-center justify-between px-2.5 py-2 rounded-lg text-xs font-semibold transition-all cursor-pointer ${
                      isTeamActive && teamSubTab === 'new_colleague'
                        ? 'bg-emerald-50 text-emerald-700 dark:bg-[#1DB954]/15 dark:text-[#1DB954] font-bold'
                        : 'text-slate-600 hover:text-slate-900 hover:bg-slate-100 dark:text-[#B3B3B3] dark:hover:text-white dark:hover:bg-[#181818]'
                    }`}
                  >
                    <div className="flex items-center gap-2.5">
                      <UserPlus className={`w-3.5 h-3.5 ${isTeamActive && teamSubTab === 'new_colleague' ? 'text-emerald-600 dark:text-[#1DB954]' : 'text-slate-400 dark:text-[#888]'}`} />
                      <span>ثبت همکار جدید</span>
                    </div>
                  </button>

                  {/* 2. Colleagues List */}
                  <button
                    onClick={() => {
                      onSelectTab('team', 'colleagues_list');
                      onCloseMobile?.();
                    }}
                    className={`w-full flex items-center justify-between px-2.5 py-2 rounded-lg text-xs font-semibold transition-all cursor-pointer ${
                      isTeamActive && teamSubTab === 'colleagues_list'
                        ? 'bg-emerald-50 text-emerald-700 dark:bg-[#1DB954]/15 dark:text-[#1DB954] font-bold'
                        : 'text-slate-600 hover:text-slate-900 hover:bg-slate-100 dark:text-[#B3B3B3] dark:hover:text-white dark:hover:bg-[#181818]'
                    }`}
                  >
                    <div className="flex items-center gap-2.5">
                      <Users2 className={`w-3.5 h-3.5 ${isTeamActive && teamSubTab === 'colleagues_list' ? 'text-emerald-600 dark:text-[#1DB954]' : 'text-slate-400 dark:text-[#888]'}`} />
                      <span>لیست همکاران</span>
                    </div>
                  </button>

                  {/* 3. Extend Ownership */}
                  <button
                    onClick={() => {
                      onSelectTab('team', 'extend_ownership');
                      onCloseMobile?.();
                    }}
                    className={`w-full flex items-center justify-between px-2.5 py-2 rounded-lg text-xs font-semibold transition-all cursor-pointer ${
                      isTeamActive && teamSubTab === 'extend_ownership'
                        ? 'bg-emerald-50 text-emerald-700 dark:bg-[#1DB954]/15 dark:text-[#1DB954] font-bold'
                        : 'text-slate-600 hover:text-slate-900 hover:bg-slate-100 dark:text-[#B3B3B3] dark:hover:text-white dark:hover:bg-[#181818]'
                    }`}
                  >
                    <div className="flex items-center gap-2.5">
                      <Clock className={`w-3.5 h-3.5 ${isTeamActive && teamSubTab === 'extend_ownership' ? 'text-emerald-600 dark:text-[#1DB954]' : 'text-slate-400 dark:text-[#888]'}`} />
                      <span>تمدید مالکیت</span>
                    </div>
                  </button>

                  {/* 4. Switch Ownership */}
                  <button
                    onClick={() => {
                      onSelectTab('team', 'switch_ownership');
                      onCloseMobile?.();
                    }}
                    className={`w-full flex items-center justify-between px-2.5 py-2 rounded-lg text-xs font-semibold transition-all cursor-pointer ${
                      isTeamActive && teamSubTab === 'switch_ownership'
                        ? 'bg-emerald-50 text-emerald-700 dark:bg-[#1DB954]/15 dark:text-[#1DB954] font-bold'
                        : 'text-slate-600 hover:text-slate-900 hover:bg-slate-100 dark:text-[#B3B3B3] dark:hover:text-white dark:hover:bg-[#181818]'
                    }`}
                  >
                    <div className="flex items-center gap-2.5">
                      <ArrowLeftRight className={`w-3.5 h-3.5 ${isTeamActive && teamSubTab === 'switch_ownership' ? 'text-emerald-600 dark:text-[#1DB954]' : 'text-slate-400 dark:text-[#888]'}`} />
                      <span>سوئیچ مالکیت</span>
                    </div>
                  </button>

                  {/* 5. Leave Approvals */}
                  <button
                    onClick={() => {
                      onSelectTab('team', 'leave_approvals');
                      onCloseMobile?.();
                    }}
                    className={`w-full flex items-center justify-between px-2.5 py-2 rounded-lg text-xs font-semibold transition-all cursor-pointer ${
                      isTeamActive && teamSubTab === 'leave_approvals'
                        ? 'bg-emerald-50 text-emerald-700 dark:bg-[#1DB954]/15 dark:text-[#1DB954] font-bold'
                        : 'text-slate-600 hover:text-slate-900 hover:bg-slate-100 dark:text-[#B3B3B3] dark:hover:text-white dark:hover:bg-[#181818]'
                    }`}
                  >
                    <div className="flex items-center gap-2.5">
                      <CalendarCheck className={`w-3.5 h-3.5 ${isTeamActive && teamSubTab === 'leave_approvals' ? 'text-emerald-600 dark:text-[#1DB954]' : 'text-slate-400 dark:text-[#888]'}`} />
                      <span>درخواست‌های مرخصی</span>
                    </div>
                  </button>

                  {/* 6. Data Migration Hub */}
                  {(isAdmin || currentPersonnel?.role === 'admin') && (
                    <button
                      onClick={() => {
                        onSelectTab('team', 'import_data');
                        onCloseMobile?.();
                      }}
                      className={`w-full flex items-center justify-between px-2.5 py-2 rounded-lg text-xs font-semibold transition-all cursor-pointer ${
                        isTeamActive && teamSubTab === 'import_data'
                          ? 'bg-emerald-50 text-emerald-700 dark:bg-[#1DB954]/15 dark:text-[#1DB954] font-bold'
                          : 'text-slate-600 hover:text-slate-900 hover:bg-slate-100 dark:text-[#B3B3B3] dark:hover:text-white dark:hover:bg-[#181818]'
                      }`}
                    >
                      <div className="flex items-center gap-2.5">
                        <Database className={`w-3.5 h-3.5 ${isTeamActive && teamSubTab === 'import_data' ? 'text-emerald-600 dark:text-[#1DB954]' : 'text-slate-400 dark:text-[#888]'}`} />
                        <span>درون‌ریزی و مهاجرت داده‌ها</span>
                      </div>
                      <span className="text-[9px] px-1 py-0.2 rounded bg-emerald-50 text-emerald-700 dark:bg-[#1DB954]/10 dark:text-[#1DB954] font-bold border border-emerald-200 dark:border-[#1DB954]/20">
                        جدید
                      </span>
                    </button>
                  )}

                  {/* 7. IPPanel SMS Settings */}
                  {(isAdmin || currentPersonnel?.role === 'admin') && (
                    <button
                      onClick={() => {
                        onSelectTab('team', 'sms_settings');
                        onCloseMobile?.();
                      }}
                      className={`w-full flex items-center justify-between px-2.5 py-2 rounded-lg text-xs font-semibold transition-all cursor-pointer ${
                        isTeamActive && teamSubTab === 'sms_settings'
                          ? 'bg-emerald-50 text-emerald-700 dark:bg-[#1DB954]/15 dark:text-[#1DB954] font-bold'
                          : 'text-slate-600 hover:text-slate-900 hover:bg-slate-100 dark:text-[#B3B3B3] dark:hover:text-white dark:hover:bg-[#181818]'
                      }`}
                    >
                      <div className="flex items-center gap-2.5">
                        <MessageSquareText className={`w-3.5 h-3.5 ${isTeamActive && teamSubTab === 'sms_settings' ? 'text-emerald-600 dark:text-[#1DB954]' : 'text-emerald-600 dark:text-emerald-400'}`} />
                        <span>تنظیمات پیامک</span>
                      </div>
                    </button>
                  )}
                </div>
              )}
            </div>
          )}

          {/* -------------------------------------------------------- */}
          {/* Collapsible Accordion: سازمان‌ها و شعب (Multi-Tenant)      */}
          {/* -------------------------------------------------------- */}
          {canAccessTenants && (
            <div>
              <button
                type="button"
                onClick={(e) => {
                  e.preventDefault();
                  e.stopPropagation();
                  setIsTenantsExpanded((prev) => !prev);
                }}
                className={`w-full flex items-center justify-between px-3 py-2.5 rounded-lg text-xs font-semibold transition-all group cursor-pointer ${
                  isTenantsActive
                    ? 'bg-emerald-50 text-emerald-900 dark:bg-[#282828] dark:text-white shadow-xs border border-emerald-200 dark:border-transparent font-bold'
                    : 'text-slate-600 hover:text-slate-900 hover:bg-slate-100 dark:text-[#B3B3B3] dark:hover:text-white dark:hover:bg-[#181818]'
                }`}
              >
                <div className="flex items-center gap-3">
                  <Building2
                    className={`w-4 h-4 transition-colors ${
                      isTenantsActive ? 'text-emerald-600 dark:text-[#1DB954]' : 'text-slate-400 group-hover:text-slate-700 dark:text-[#A7A7A7] dark:group-hover:text-white'
                    }`}
                  />
                  <span>سازمان‌ها و شعب</span>
                </div>

                <ChevronDown
                  className={`w-3.5 h-3.5 text-slate-400 dark:text-[#888] transition-transform duration-200 ${
                    isTenantsExpanded ? 'rotate-180 text-slate-900 dark:text-white' : ''
                  }`}
                />
              </button>

              {/* Tenants Sub-menu Items */}
              {isTenantsExpanded && (
                <div className="mt-1 mr-3 pr-2.5 border-r-2 border-slate-200 dark:border-[#282828] space-y-1 animate-in fade-in slide-in-from-top-1 duration-150">
                  {/* 1. View & Switch Organizations */}
                  <button
                    onClick={() => {
                      onSelectTab('tenants');
                      onCloseMobile?.();
                    }}
                    className={`w-full flex items-center justify-between px-2.5 py-2 rounded-lg text-xs font-semibold transition-all cursor-pointer ${
                      isTenantsActive
                        ? 'bg-emerald-50 text-emerald-700 dark:bg-[#1DB954]/15 dark:text-[#1DB954] font-bold'
                        : 'text-slate-600 hover:text-slate-900 hover:bg-slate-100 dark:text-[#B3B3B3] dark:hover:text-white dark:hover:bg-[#181818]'
                    }`}
                  >
                    <div className="flex items-center gap-2.5">
                      <Building2 className={`w-3.5 h-3.5 ${isTenantsActive ? 'text-emerald-600 dark:text-[#1DB954]' : 'text-slate-400 dark:text-[#888]'}`} />
                      <span>مشاهده لیست سازمان‌ها</span>
                    </div>
                  </button>

                  {/* 2. Create New Organization */}
                  <button
                    onClick={() => {
                      onSelectTab('tenants');
                      onOpenTenantsManagement?.();
                      onCloseMobile?.();
                    }}
                    className="w-full flex items-center justify-between px-2.5 py-2 rounded-lg text-xs font-semibold text-slate-600 hover:text-slate-900 hover:bg-slate-100 dark:text-[#B3B3B3] dark:hover:text-white dark:hover:bg-[#181818] transition-all cursor-pointer"
                  >
                    <div className="flex items-center gap-2.5">
                      <Plus className="w-3.5 h-3.5 text-slate-400 dark:text-[#888]" />
                      <span>ساخت سازمان جدید</span>
                    </div>
                  </button>
                </div>
              )}
            </div>
          )}

          {/* -------------------------------------------------------- */}
          {/* Collapsible Accordion: پنل شخصی (Personal Portal)        */}
          {/* -------------------------------------------------------- */}
          {canAccessPortal && (
            <div>
              {/* Main Collapsible Trigger Button */}
              <button
                type="button"
                onClick={(e) => {
                  e.preventDefault();
                  e.stopPropagation();
                  setIsPortalExpanded((prev) => !prev);
                }}
                className={`w-full flex items-center justify-between px-3 py-2.5 rounded-lg text-xs font-semibold transition-all group cursor-pointer ${
                  isPortalActive
                    ? 'bg-emerald-50 text-emerald-900 dark:bg-[#282828] dark:text-white shadow-xs border border-emerald-200 dark:border-transparent font-bold'
                    : 'text-slate-600 hover:text-slate-900 hover:bg-slate-100 dark:text-[#B3B3B3] dark:hover:text-white dark:hover:bg-[#181818]'
                }`}
              >
                <div className="flex items-center gap-3">
                  <User
                    className={`w-4 h-4 transition-colors ${
                      isPortalActive ? 'text-emerald-600 dark:text-[#1DB954]' : 'text-slate-400 group-hover:text-slate-700 dark:text-[#A7A7A7] dark:group-hover:text-white'
                    }`}
                  />
                  <span>پنل شخصی</span>
                </div>

                <ChevronDown
                  className={`w-3.5 h-3.5 text-slate-400 dark:text-[#888] transition-transform duration-200 ${
                    isPortalExpanded ? 'rotate-180 text-slate-900 dark:text-white' : ''
                  }`}
                />
              </button>

            {/* Sub-menu Items (Dropdown) */}
            {isPortalExpanded && (
              <div className="mt-1 mr-3 pr-2.5 border-r-2 border-slate-200 dark:border-[#282828] space-y-1 animate-in fade-in slide-in-from-top-1 duration-150">
                {/* 1. Profile Sub-item */}
                <button
                  onClick={() => {
                    onSelectTab('personal_portal', 'profile');
                    onCloseMobile?.();
                  }}
                  className={`w-full flex items-center justify-between px-2.5 py-2 rounded-lg text-xs font-semibold transition-all cursor-pointer ${
                    isPortalActive && portalSubTab === 'profile'
                      ? 'bg-emerald-50 text-emerald-700 dark:bg-[#1DB954]/15 dark:text-[#1DB954] font-bold'
                      : 'text-slate-600 hover:text-slate-900 hover:bg-slate-100 dark:text-[#B3B3B3] dark:hover:text-white dark:hover:bg-[#181818]'
                  }`}
                >
                  <div className="flex items-center gap-2.5">
                    <KeyRound className={`w-3.5 h-3.5 ${isPortalActive && portalSubTab === 'profile' ? 'text-emerald-600 dark:text-[#1DB954]' : 'text-slate-400 dark:text-[#888]'}`} />
                    <span>پروفایل و تغییر رمز</span>
                  </div>
                </button>

                {/* 2. Leave Requests Sub-item */}
                <button
                  onClick={() => {
                    onSelectTab('personal_portal', 'leave');
                    onCloseMobile?.();
                  }}
                  className={`w-full flex items-center justify-between px-2.5 py-2 rounded-lg text-xs font-semibold transition-all cursor-pointer ${
                    isPortalActive && portalSubTab === 'leave'
                      ? 'bg-emerald-50 text-emerald-700 dark:bg-[#1DB954]/15 dark:text-[#1DB954] font-bold'
                      : 'text-slate-600 hover:text-slate-900 hover:bg-slate-100 dark:text-[#B3B3B3] dark:hover:text-white dark:hover:bg-[#181818]'
                  }`}
                >
                  <div className="flex items-center gap-2.5">
                    <CalendarDays className={`w-3.5 h-3.5 ${isPortalActive && portalSubTab === 'leave' ? 'text-emerald-600 dark:text-[#1DB954]' : 'text-slate-400 dark:text-[#888]'}`} />
                    <span>درخواست مرخصی</span>
                  </div>
                </button>

                {/* 3. Salary Advance Sub-item */}
                <button
                  onClick={() => {
                    onSelectTab('personal_portal', 'advance');
                    onCloseMobile?.();
                  }}
                  className={`w-full flex items-center justify-between px-2.5 py-2 rounded-lg text-xs font-semibold transition-all cursor-pointer ${
                    isPortalActive && portalSubTab === 'advance'
                      ? 'bg-emerald-50 text-emerald-700 dark:bg-[#1DB954]/15 dark:text-[#1DB954] font-bold'
                      : 'text-slate-600 hover:text-slate-900 hover:bg-slate-100 dark:text-[#B3B3B3] dark:hover:text-white dark:hover:bg-[#181818]'
                  }`}
                >
                  <div className="flex items-center gap-2.5">
                    <Wallet className={`w-3.5 h-3.5 ${isPortalActive && portalSubTab === 'advance' ? 'text-emerald-600 dark:text-[#1DB954]' : 'text-slate-400 dark:text-[#888]'}`} />
                    <span>درخواست مساعده</span>
                  </div>
                </button>

                {/* 3.5. Bonuses & Deductions Sub-item */}
                <button
                  onClick={() => {
                    onSelectTab('personal_portal', 'bonuses');
                    onCloseMobile?.();
                  }}
                  className={`w-full flex items-center justify-between px-2.5 py-2 rounded-lg text-xs font-semibold transition-all cursor-pointer ${
                    isPortalActive && portalSubTab === 'bonuses'
                      ? 'bg-emerald-50 text-emerald-700 dark:bg-[#1DB954]/15 dark:text-[#1DB954] font-bold'
                      : 'text-slate-600 hover:text-slate-900 hover:bg-slate-100 dark:text-[#B3B3B3] dark:hover:text-white dark:hover:bg-[#181818]'
                  }`}
                >
                  <div className="flex items-center gap-2.5">
                    <Award className={`w-3.5 h-3.5 ${isPortalActive && portalSubTab === 'bonuses' ? 'text-emerald-600 dark:text-[#1DB954]' : 'text-slate-400 dark:text-[#888]'}`} />
                    <span>پاداش و کسورات</span>
                  </div>
                </button>

                {/* 4. Logout Sub-item */}
                <button
                  onClick={() => {
                    if (onLogout) onLogout();
                    else onSelectTab('personal_portal', 'logout');
                    onCloseMobile?.();
                  }}
                  className="w-full flex items-center gap-2.5 px-2.5 py-2 rounded-lg text-xs font-semibold text-rose-600 hover:text-rose-700 hover:bg-rose-50 dark:text-rose-400/90 dark:hover:text-rose-300 dark:hover:bg-rose-500/10 transition-all cursor-pointer"
                >
                  <LogOut className="w-3.5 h-3.5" />
                  <span>خروج از حساب</span>
                </button>
              </div>
            )}
          </div>
          )}
        </nav>

        {/* User Info Bar at bottom of sidebar */}
        <div
          onClick={() => {
            onSelectTab('personal_portal', 'profile');
            onCloseMobile?.();
          }}
          className="p-3 border-t border-slate-200 dark:border-[#282828] bg-slate-50 dark:bg-[#0c0c0c] flex items-center justify-between cursor-pointer hover:bg-slate-100 dark:hover:bg-[#151515] transition-colors"
        >
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="relative w-8 h-8 rounded-full overflow-hidden bg-slate-200 dark:bg-zinc-800 shrink-0 flex items-center justify-center font-bold text-xs text-slate-700 dark:text-[#1DB954] border border-slate-300 dark:border-[#333]">
              <span>{(currentPersonnel?.name || currentUser?.name || 'U').trim().charAt(0).toUpperCase()}</span>
              {getAvatarUrl(currentPersonnel?.profile_image || currentPersonnel?.avatar || currentUser?.avatar, currentPersonnel?.name || currentUser?.name || 'U') ? (
                <img
                  key={getAvatarUrl(currentPersonnel?.profile_image || currentPersonnel?.avatar || currentUser?.avatar, currentPersonnel?.name || currentUser?.name || 'U')}
                  src={getAvatarUrl(currentPersonnel?.profile_image || currentPersonnel?.avatar || currentUser?.avatar, currentPersonnel?.name || currentUser?.name || 'U')}
                  alt="avatar"
                  loading="eager"
                  decoding="async"
                  fetchPriority="high"
                  className="absolute inset-0 w-full h-full object-cover z-10 block"
                  onError={(e) => {
                    e.currentTarget.style.display = 'none';
                  }}
                />
              ) : null}
            </div>
            <div className="truncate">
              <div className="text-xs font-bold text-slate-900 dark:text-white truncate flex items-center gap-1">
                <span>{currentPersonnel?.name || 'کاربر سیستم'}</span>
              </div>
              <div className="text-[10px] text-slate-500 dark:text-[#888] truncate">
                {isSuperAdmin
                  ? 'سوپر ادمین'
                  : currentPersonnel?.role === 'admin'
                  ? 'مدیر سازمان'
                  : currentPersonnel?.role === 'sales_manager'
                  ? 'مدیر فروش'
                  : 'کارشناس فروش'}
              </div>
            </div>
          </div>
        </div>
      </aside>
    </>
  );
};
