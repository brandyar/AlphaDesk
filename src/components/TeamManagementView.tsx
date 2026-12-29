import React, { useState, useMemo, useEffect, useCallback, useRef } from 'react';
import {
  Users,
  Users2,
  Unlock,
  User,
  UserPlus,
  ArrowLeftRight,
  Clock,
  CalendarCheck,
  CheckCircle2,
  XCircle,
  AlertCircle,
  Search,
  Filter,
  Shield,
  ShieldCheck,
  Phone,
  Mail,
  UserCheck,
  Plus,
  Trash2,
  Edit2,
  Calendar,
  CalendarDays,
  Send,
  Sparkles,
  Check,
  X,
  RefreshCw,
  FolderOpen,
  Award,
  LayoutDashboard,
  MessageSquareText,
  BarChart3,
  PhoneCall,
  ClipboardCheck,
  Eye,
  Copy,
  Briefcase,
  Laptop,
  Headphones,
  DollarSign,
  ChevronDown,
  Layers,
  KeyRound,
  FileCheck,
  Building2,
  HeartHandshake,
  UserCog,
  Database,
  List,
  LayoutGrid,
  LogIn,
  LogOut,
  ShieldAlert,
  EyeOff,
  Save,
  AlertTriangle,
  Loader2,
  WalletCards,
  Camera,
  Upload,
} from 'lucide-react';

import { DataMigrationView } from './DataMigrationView';
import { SmsSettingsTab } from './team/SmsSettingsTab';
import { LeaveApprovalsTab } from './team/LeaveApprovalsTab';
import { ReviewRequestModal } from './team/ReviewRequestModal';
import { PermissionsMatrix } from './team/PermissionsMatrix';
import { PaginationControl } from './PaginationControl';
import { BankAccountsEditor } from './BankAccountsEditor';
import {
  Personnel,
  Customer,
  LeaveRequest,
  TeamSubTab,
  CreateColleaguePayload,
  RequestStatus,
  PersonnelRole,
  PersonnelPermissions,
  PersonnelContactNumber,
  PersonnelBankAccount,
  FamilyContact,
  Tenant,
  ProjectSettings,
} from '../types';
import {
  formatPersianDate,
  formatPersianDateTime,
  formatTimeRemaining,
  getStatusTheme,
  toPersianDigits,
  getAvatarUrl,
  getPersonnelBankAccounts,
  matchPersonnelToCustomer,
  isPersonnelActive,
  isPersonnelNeverExpiring,
  isCustomerNeverExpiring,
  sanitizeDigits,
  handleNumericFocus,
  isSuperAdminUser,
  compressImage,
} from '../utils';
import {
  fetchLeaveRequests,
  bulkSetOwnershipDeadline,
  fetchCustomersPaginated,
  DashboardSummary,
  fetchProjectSettings as apiFetchProjectSettings,
  updateProjectSettings as apiUpdateProjectSettings,
  fetchTenantSettings as apiFetchTenantSettings,
  updateTenantSettings as apiUpdateTenantSettings,
  sendTestSms as apiSendTestSms,
  uploadAvatar as apiUploadAvatar,
} from '../api';

export const FAMILY_RELATION_OPTIONS = [
  'پدر',
  'مادر',
  'همسر',
  'برادر',
  'خواهر',
  'فرزند',
  'سرپرست قانونی',
  'سایر بستگان',
];

export const COMMON_PHONE_LABELS = [
  'موبایل اصلی',
  'شماره دوم',
  'تلفن ثابت / داخلی',
  'تلگرام',
  'واتساپ',
  'شماره اضطراری',
];

export const PERSONNEL_ROLE_CONFIG: Record<
  PersonnelRole,
  {
    label: string;
    description: string;
    badgeClass: string;
    icon: React.ComponentType<{ className?: string }>;
    defaultMenus: string[];
    defaultReportScope: 'all' | 'own_only' | 'specific_personnel';
  }
> = {
  admin: {
    label: 'مدیر ارشد / سیستم',
    description: 'دسترسی کامل مدیریتی به تمامی منوها، پرونده‌ها و تنظیمات سامانه',
    badgeClass: 'bg-emerald-500/15 dark:bg-[#1DB954]/15 text-emerald-700 dark:text-[#1DB954] border-emerald-500/30 dark:border-[#1DB954]/30',
    icon: ShieldCheck,
    defaultMenus: [
      'dashboard',
      'customers',
      'free_customers',
      'reports',
      'analytics',
      'admin_reports',
      'team',
      'tenants',
      'personal_portal',
    ],
    defaultReportScope: 'all',
  },
  sales_manager: {
    label: 'مدیر فروش و بازاریابی',
    description: 'مدیریت تیم، تمدید و سوئیچ مالکیت‌ها، نظارت بر پایپ‌لاین و گزارش‌ها',
    badgeClass: 'bg-blue-500/15 text-blue-700 dark:text-blue-400 border-blue-500/30',
    icon: Briefcase,
    defaultMenus: [
      'dashboard',
      'customers',
      'free_customers',
      'reports',
      'analytics',
      'admin_reports',
      'team',
      'personal_portal',
    ],
    defaultReportScope: 'all',
  },
  marketer: {
    label: 'کارشناس فروش و مذاکره',
    description: 'پیگیری پرونده‌ها، ثبت مذاکرات، فاکتورها و گزارش کار روزانه',
    badgeClass: 'bg-purple-500/15 text-purple-700 dark:text-purple-400 border-purple-500/30',
    icon: PhoneCall,
    defaultMenus: [
      'dashboard',
      'customers',
      'free_customers',
      'reports',
      'admin_reports',
      'personal_portal',
    ],
    defaultReportScope: 'own_only',
  },
  office_staff: {
    label: 'همکار اداری و دفتری',
    description: 'انجام وظایف اداری و سازمانی، ثبت گزارش عملکرد روزانه و امور پرسنلی',
    badgeClass: 'bg-amber-500/15 text-amber-700 dark:text-amber-400 border-amber-500/30',
    icon: ClipboardCheck,
    defaultMenus: ['dashboard', 'admin_reports', 'personal_portal'],
    defaultReportScope: 'own_only',
  },
  remote_task: {
    label: 'همکار دورکاری و تسک‌محور',
    description: 'فعالیت پروژه‌ای و تسک‌محور دورکاری با دسترسی به ثبت کار روزانه و امور پرسنلی',
    badgeClass: 'bg-cyan-500/15 text-cyan-700 dark:text-cyan-400 border-cyan-500/30',
    icon: Laptop,
    defaultMenus: ['admin_reports', 'personal_portal'],
    defaultReportScope: 'own_only',
  },
  operator: {
    label: 'اپراتور پشتیبانی و ورود اطلاعات',
    description: 'پاسخگویی اولیه، ثبت سریع مشتری و ثبت گزارش عملکرد',
    badgeClass: 'bg-teal-500/15 text-teal-700 dark:text-teal-400 border-teal-500/30',
    icon: Headphones,
    defaultMenus: ['dashboard', 'customers', 'admin_reports', 'personal_portal'],
    defaultReportScope: 'own_only',
  },
  finance: {
    label: 'امور مالی و حسابداری',
    description: 'بررسی مبالغ قراردادها، فاکتورها و کارتابل درخواست‌های مساعده',
    badgeClass: 'bg-rose-500/15 text-rose-700 dark:text-rose-400 border-rose-500/30',
    icon: DollarSign,
    defaultMenus: ['dashboard', 'reports', 'analytics', 'personal_portal'],
    defaultReportScope: 'own_only',
  },
  custom: {
    label: 'نقش سفارشی (تخصیص دستی دسترسی‌ها)',
    description: 'تعیین دلخواه و تیک زدن موردی منوها، اختیارات کاری و گزارش‌ها',
    badgeClass: 'bg-zinc-500/15 text-zinc-700 dark:text-zinc-300 border-zinc-500/30',
    icon: Layers,
    defaultMenus: ['dashboard', 'admin_reports', 'personal_portal'],
    defaultReportScope: 'own_only',
  },
};

export const SYSTEM_MENUS = [
  { id: 'dashboard', label: 'داشبورد و آمار', icon: LayoutDashboard, desc: 'آمار کلان و دسترسی‌های سریع' },
  { id: 'customers', label: 'مدیریت مشتریان', icon: Users, desc: 'مشاهده پرونده‌ها و تایمرهای انقضا' },
  { id: 'free_customers', label: 'مشتریان آزاد', icon: Unlock, desc: 'حوضچه مشتریان منقضی‌شده و بدون مالک با امکان اختصاص' },
  { id: 'reports', label: 'گزارش‌های مذاکره', icon: MessageSquareText, desc: 'تاریخچه تماس‌ها و فاکتورها' },
  { id: 'analytics', label: 'گزارشات نموداری', icon: BarChart3, desc: 'نمودارهای روزانه و قیف فروش' },
  { id: 'admin_reports', label: 'گزارش عملکرد پرسنل', icon: ClipboardCheck, desc: 'فرم ثبت کار روزانه و ساعت کاری' },
  { id: 'team', label: 'مدیریت همکاران و تیم', icon: Users2, desc: 'ثبت همکار، تمدید و سوئیچ مالکیت' },
  { id: 'tenants', label: 'سازمان‌ها و شعب (چندسازمانی)', icon: Building2, desc: 'مشاهده لیست سازمان‌ها و تعریف شرکت یا شعبه جدید' },
  { id: 'payroll', label: 'حقوق و دستمزد', icon: WalletCards, desc: 'تنظیم احکام، پورسانت و صدور فیش ماهانه' },
  { id: 'personal_portal', label: 'پنل شخصی و پرسنلی', icon: User, desc: 'پروفایل، مرخصی و مساعده' },
];


export const SYSTEM_ACTIONS = [
  { key: 'can_view_all_customers', label: 'مشاهده مشتریان همه همکاران (نه فقط مال خودش)' },
  { key: 'can_edit_customer', label: 'ویرایش مشخصات پرونده‌های مشتریان' },
  { key: 'can_delete_customer', label: 'حذف پرونده‌های مشتریان' },
  { key: 'can_export_data', label: 'کپی اطلاعات و خروجی داده‌ها' },
  { key: 'can_extend_ownership', label: 'تمدید مهلت مالکیت پرونده‌ها (Deadline)' },
  { key: 'can_switch_ownership', label: 'سوئیچ و واگذاری پرونده به بازاریاب دیگر' },
  { key: 'can_approve_leaves', label: 'تایید یا رد درخواست‌های مرخصی همکاران' },
  { key: 'can_approve_advances', label: 'بررسی و تایید درخواست‌های مساعده مالی' },
  { key: 'can_request_bonus', label: 'امکان ثبت درخواست پاداش توسط خود همکار در پنل شخصی' },
  { key: 'can_approve_bonuses', label: 'تایید/رد درخواست‌های پاداش و ثبت مستقیم پاداش و کسری' },
  { key: 'can_manage_tenants', label: 'مدیریت سازمان‌ها، شعب و ایجاد سازمان جدید' },
];

interface TeamManagementViewProps {
  initialSubTab?: TeamSubTab;
  personnelList: Personnel[];
  customers: Customer[];
  dashboardSummary?: DashboardSummary | null;
  leaveRequests: LeaveRequest[];
  currentPersonnel: Personnel | null;
  isAdmin: boolean;
  isSuperAdmin?: boolean;
  tenants?: Tenant[];
  activeTenantId?: string;
  onOpenTenantsModal?: () => void;
  onCreatePersonnel: (payload: CreateColleaguePayload) => Promise<void>;
  onUpdatePersonnel: (id: string, payload: Partial<Personnel>) => Promise<void>;
  onDeletePersonnel: (id: string) => Promise<void>;
  onBulkExtendOwnership: (customerIds: string[], days: number) => Promise<void>;
  onBulkSwitchOwnership: (customerIds: string[], targetPersonnelId: string, targetPersonnelName: string, days: number) => Promise<void>;
  onUpdateLeaveStatus: (id: string, status: RequestStatus, managerNote?: string) => Promise<void>;
  onSelectCustomer: (customer: Customer) => void;
  onLogoutAllUsers?: () => Promise<void>;
  onImpersonateColleague?: (personnel: Personnel) => Promise<void>;
  onRefreshData?: () => Promise<void>;
  showToast: (msg: string, type?: 'success' | 'error' | 'info') => void;
}

export const TeamManagementView: React.FC<TeamManagementViewProps> = ({
  initialSubTab = 'colleagues_list',
  personnelList,
  customers,
  dashboardSummary,
  leaveRequests,
  currentPersonnel,
  isAdmin,
  isSuperAdmin: isSuperAdminProp,
  tenants = [],
  activeTenantId = 'default',
  onOpenTenantsModal,
  onCreatePersonnel,
  onUpdatePersonnel,
  onDeletePersonnel,
  onBulkExtendOwnership,
  onBulkSwitchOwnership,
  onUpdateLeaveStatus,
  onSelectCustomer,
  onLogoutAllUsers,
  onImpersonateColleague,
  onRefreshData,
  showToast,
}) => {
  const [activeSubTab, setActiveSubTab] = useState<TeamSubTab>(initialSubTab);
  const [impersonatingColleagueId, setImpersonatingColleagueId] = useState<string | null>(null);

  // Sync with prop when sidebar changes
  React.useEffect(() => {
    if (initialSubTab) {
      setActiveSubTab(initialSubTab);
    }
  }, [initialSubTab]);

  // -------------------------------------------------------------
  // TAB 1: New Colleague Form State
  // -------------------------------------------------------------
  const [colleagueName, setColleagueName] = useState('');
  const [colleagueUsername, setColleagueUsername] = useState('');
  const [colleagueEmail, setColleagueEmail] = useState('');
  const [colleagueRole, setColleagueRole] = useState<PersonnelRole>('marketer');
  const [colleaguePassword, setColleaguePassword] = useState('');
  const [colleagueTenantId, setColleagueTenantId] = useState(
    activeTenantId && activeTenantId !== 'all' ? activeTenantId : 'default'
  );
  const [colleagueAllowedTenantIds, setColleagueAllowedTenantIds] = useState<string[]>([]);
  const [isSubmittingPersonnel, setIsSubmittingPersonnel] = useState(false);

  // Multiple contact numbers state
  const [colleaguePhones, setColleaguePhones] = useState<Array<{ id: string; label: string; number: string }>>([
    { id: 'phone-1', label: 'موبایل اصلی', number: '' },
  ]);
  const [colleagueBankAccounts, setColleagueBankAccounts] = useState<PersonnelBankAccount[]>([]);

  // Family Contacts State (اطلاعات تماس بستگان و خانواده همکار)
  const [colleagueFamilyContacts, setColleagueFamilyContacts] = useState<Array<{
    id: string;
    name: string;
    relation: string;
    phone: string;
    phone2?: string;
    notes?: string;
  }>>([
    { id: 'fc-1', name: '', relation: 'پدر', phone: '', phone2: '', notes: '' },
  ]);

  const handleAddColleagueFamilyContact = () => {
    setColleagueFamilyContacts((prev) => [
      ...prev,
      { id: 'fc-' + Date.now(), name: '', relation: 'پدر', phone: '', phone2: '', notes: '' },
    ]);
  };

  const handleRemoveColleagueFamilyContact = (id: string) => {
    if (colleagueFamilyContacts.length <= 1) return;
    setColleagueFamilyContacts((prev) => prev.filter((f) => f.id !== id));
  };

  const handleChangeColleagueFamilyContact = (
    id: string,
    field: 'name' | 'relation' | 'phone' | 'phone2' | 'notes',
    val: string
  ) => {
    setColleagueFamilyContacts((prev) =>
      prev.map((item) => (item.id === id ? { ...item, [field]: val } : item))
    );
  };

  // Granular permissions state
  const [allowedMenus, setAllowedMenus] = useState<string[]>(
    PERSONNEL_ROLE_CONFIG['marketer'].defaultMenus
  );
  const [actionPermissions, setActionPermissions] = useState<Record<string, boolean>>({
    can_view_all_customers: false,
    can_edit_customer: true,
    can_delete_customer: false,
    can_export_data: false,
    can_extend_ownership: false,
    can_switch_ownership: false,
    can_approve_leaves: false,
    can_approve_advances: false,
    can_request_bonus: false,
    can_approve_bonuses: false,
    can_manage_tenants: false,
  });
  const [reportScope, setReportScope] = useState<'all' | 'own_only' | 'specific_personnel'>('own_only');
  const [visibleReportPersonnelIds, setVisibleReportPersonnelIds] = useState<string[]>([]);
  const [colleagueNeverExpire, setColleagueNeverExpire] = useState<boolean>(false);

  const handleRoleChange = (newRole: PersonnelRole) => {
    setColleagueRole(newRole);
    const config = PERSONNEL_ROLE_CONFIG[newRole];
    if (config) {
      setAllowedMenus([...config.defaultMenus]);
      setReportScope(config.defaultReportScope);
      if (newRole === 'admin') {
        setActionPermissions({
          can_view_all_customers: true,
          can_edit_customer: true,
          can_delete_customer: true,
          can_export_data: true,
          can_extend_ownership: true,
          can_switch_ownership: true,
          can_approve_leaves: true,
          can_approve_advances: true,
          can_request_bonus: true,
          can_approve_bonuses: true,
          can_manage_tenants: true,
        });
      } else if (newRole === 'sales_manager') {
        setActionPermissions({
          can_view_all_customers: true,
          can_edit_customer: true,
          can_delete_customer: false,
          can_export_data: true,
          can_extend_ownership: true,
          can_switch_ownership: true,
          can_approve_leaves: true,
          can_approve_advances: false,
          can_request_bonus: false,
          can_approve_bonuses: true,
          can_manage_tenants: false,
        });
      } else {
        setActionPermissions({
          can_view_all_customers: false,
          can_edit_customer: true,
          can_delete_customer: false,
          can_export_data: false,
          can_extend_ownership: false,
          can_switch_ownership: false,
          can_approve_leaves: false,
          can_approve_advances: false,
          can_request_bonus: false,
          can_approve_bonuses: false,
          can_manage_tenants: false,
        });
      }
    }
  };

  const handleAddColleaguePhone = () => {
    setColleaguePhones((prev) => [
      ...prev,
      { id: 'phone-' + Date.now(), label: 'شماره دوم', number: '' },
    ]);
  };

  const handleRemoveColleaguePhone = (id: string) => {
    if (colleaguePhones.length <= 1) return;
    setColleaguePhones((prev) => prev.filter((p) => p.id !== id));
  };

  const handleChangeColleaguePhone = (id: string, field: 'label' | 'number', val: string) => {
    setColleaguePhones((prev) =>
      prev.map((item) => (item.id === id ? { ...item, [field]: val } : item))
    );
  };

  const handleRegisterColleague = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!colleagueName.trim() || !colleagueEmail.trim()) {
      showToast('نام و ایمیل همکار الزامی است.', 'error');
      return;
    }
    setIsSubmittingPersonnel(true);
    try {
      const primaryPhone = colleaguePhones[0]?.number?.trim() || '';
      const cleanPhones = colleaguePhones
        .filter((p) => p.number.trim().length > 0)
        .map((p) => ({
          id: p.id,
          label: p.label.trim() || 'شماره تماس',
          number: p.number.trim(),
        }));

      const cleanFamilyContacts: FamilyContact[] = colleagueFamilyContacts
        .filter((f) => f.name.trim() || f.phone.trim())
        .map((f) => ({
          id: f.id,
          name: f.name.trim(),
          relation: f.relation.trim() || 'بستگان',
          phone: f.phone.trim(),
          phone2: f.phone2?.trim() || undefined,
          notes: f.notes?.trim() || undefined,
        }));

      const primaryFamily = cleanFamilyContacts[0];

      const effectiveAllowed = colleagueAllowedTenantIds.length > 0
        ? Array.from(new Set([colleagueTenantId, ...colleagueAllowedTenantIds]))
        : [colleagueTenantId || 'default'];

      const cleanBankAccounts = colleagueBankAccounts
        .map((a, idx) => ({
          id: a.id || `ba-${idx + 1}`,
          bank_name: (a.bank_name || '').trim() || (idx === 0 ? 'حساب اصلی' : `حساب ${idx + 1}`),
          card_number: sanitizeDigits(a.card_number || '').slice(0, 16),
          iban: (a.iban || '').trim().toUpperCase(),
          account_number: sanitizeDigits(a.account_number || '').slice(0, 30),
          is_default: Boolean(a.is_default),
        }))
        .filter((a) => a.card_number || a.iban || a.account_number);
      const primaryNewBank = cleanBankAccounts.find((a) => a.is_default) || cleanBankAccounts[0];

      const permissions: PersonnelPermissions = {
        allowed_menus: allowedMenus,
        ...actionPermissions,
        can_request_bonus: Boolean(actionPermissions.can_request_bonus),
        can_approve_bonuses: Boolean(actionPermissions.can_approve_bonuses),
        can_manage_tenants: Boolean(actionPermissions.can_manage_tenants),
        never_expire_customers: Boolean(colleagueNeverExpire),
        allowed_tenant_ids: effectiveAllowed,
        report_view_scope: reportScope,
        visible_report_personnel_ids: reportScope === 'specific_personnel' ? visibleReportPersonnelIds : [],
        bank_accounts: cleanBankAccounts,
      };

      await onCreatePersonnel({
        name: colleagueName.trim(),
        username: colleagueUsername.trim() || undefined,
        email: colleagueEmail.trim(),
        phone: primaryPhone,
        phones: cleanPhones,
        bank_accounts: cleanBankAccounts,
        bank_card_number: primaryNewBank?.card_number || '',
        iban: primaryNewBank?.iban || '',
        tenant_id: colleagueTenantId || 'default',
        allowed_tenant_ids: effectiveAllowed,
        emergency_contact_name: primaryFamily?.name || undefined,
        emergency_contact_phone: primaryFamily?.phone || undefined,
        emergency_contact_relation: primaryFamily?.relation || undefined,
        family_contacts: cleanFamilyContacts.length > 0 ? cleanFamilyContacts : undefined,
        role: colleagueRole,
        permissions,
        never_expire_customers: Boolean(colleagueNeverExpire),
        password: colleaguePassword.trim() || undefined,
        status: 'active',
      });
      showToast(`همکار جدید «${colleagueName}» با موفقیت افزوده شد.`, 'success');
      setColleagueName('');
      setColleagueUsername('');
      setColleagueEmail('');
      setColleaguePhones([{ id: 'phone-1', label: 'موبایل اصلی', number: '' }]);
      setColleagueBankAccounts([]);
      setColleagueFamilyContacts([{ id: 'fc-1', name: '', relation: 'پدر', phone: '', phone2: '', notes: '' }]);
      setColleagueAllowedTenantIds([]);
      setColleagueNeverExpire(false);
      setColleaguePassword('');
      setActiveSubTab('colleagues_list');
    } catch (err: any) {
      showToast(err.message || 'خطا در ثبت همکار جدید', 'error');
    } finally {
      setIsSubmittingPersonnel(false);
    }
  };

  // -------------------------------------------------------------
  // TAB 2: Colleagues List Search & Edit Modal State
  // -------------------------------------------------------------
  const [personnelSearch, setPersonnelSearch] = useState('');
  const [selectedTenantFilter, setSelectedTenantFilter] = useState<string>('all');
  const [colleagueViewMode, setColleagueViewMode] = useState<'list' | 'grid'>('list');
  const [viewingFamilyModalPersonnel, setViewingFamilyModalPersonnel] = useState<Personnel | null>(null);
  const [editingColleague, setEditingColleague] = useState<Personnel | null>(null);
  const [isUpdatingColleague, setIsUpdatingColleague] = useState(false);
  const [editingAvatar, setEditingAvatar] = useState<string>('');
  const [isUploadingColleagueAvatar, setIsUploadingColleagueAvatar] = useState(false);
  const colleagueAvatarInputRef = useRef<HTMLInputElement>(null);

  // Edit Colleague multi-phones, bank accounts, family contacts, and permissions state
  const [editingPhones, setEditingPhones] = useState<Array<{ id: string; label: string; number: string }>>([]);
  const [editingBankAccounts, setEditingBankAccounts] = useState<PersonnelBankAccount[]>([]);
  const [editingFamilyContacts, setEditingFamilyContacts] = useState<FamilyContact[]>([]);
  const [editingTenantId, setEditingTenantId] = useState<string>('default');
  const [editingAllowedTenantIds, setEditingAllowedTenantIds] = useState<string[]>([]);
  const [editingRole, setEditingRole] = useState<PersonnelRole>('marketer');
  const [editingAllowedMenus, setEditingAllowedMenus] = useState<string[]>([]);
  const [editingActionPermissions, setEditingActionPermissions] = useState<Record<string, boolean>>({});
  const [editingReportScope, setEditingReportScope] = useState<'all' | 'own_only' | 'specific_personnel'>('own_only');
  const [editingVisibleReportPersonnelIds, setEditingVisibleReportPersonnelIds] = useState<string[]>([]);
  const [editingStatus, setEditingStatus] = useState<'active' | 'inactive'>('active');
  const [editingNeverExpire, setEditingNeverExpire] = useState<boolean>(false);

  const handleColleagueAvatarFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    if (!editingColleague) return;
    const file = e.target.files?.[0];
    if (!file) return;

    if (!file.type.startsWith('image/')) {
      showToast('لطفاً یک فایل تصویری معتبر (JPG, PNG, WEBP, GIF) انتخاب کنید.', 'error');
      return;
    }

    setIsUploadingColleagueAvatar(true);
    try {
      showToast('در حال فشرده‌سازی و بارگذاری تصویر همکار...', 'info');
      const compressedDataUrl = await compressImage(file, 600, 0.82);
      setEditingAvatar(compressedDataUrl);
      const fileName = file.name.replace(/\.[^/.]+$/, '') + '.webp';
      const res = await apiUploadAvatar(compressedDataUrl, fileName, editingColleague.id);
      if (res.avatarUrl) {
        setEditingAvatar(res.avatarUrl);
        setEditingColleague((prev) =>
          prev ? { ...prev, profile_image: res.avatarUrl, avatar: res.avatarUrl } : prev
        );
        await onUpdatePersonnel(editingColleague.id, {
          profile_image: res.avatarUrl,
          avatar: res.avatarUrl,
        });
        showToast('تصویر پروفایل همکار با موفقیت تغییر یافت و ذخیره شد.', 'success');
      }
    } catch (err: any) {
      showToast(err?.message || 'خطا در بارگذاری تصویر پروفایل همکار', 'error');
    } finally {
      setIsUploadingColleagueAvatar(false);
      if (colleagueAvatarInputRef.current) {
        colleagueAvatarInputRef.current.value = '';
      }
    }
  };

  const handleRemoveColleagueAvatar = async () => {
    if (!editingColleague || isUploadingColleagueAvatar) return;
    setIsUploadingColleagueAvatar(true);
    try {
      setEditingAvatar('');
      setEditingColleague((prev) =>
        prev ? { ...prev, profile_image: '', avatar: '' } : prev
      );
      await onUpdatePersonnel(editingColleague.id, {
        profile_image: '',
        avatar: '',
      });
      showToast('تصویر پروفایل همکار حذف شد.', 'info');
    } catch (err: any) {
      showToast(err?.message || 'خطا در حذف تصویر پروفایل همکار', 'error');
    } finally {
      setIsUploadingColleagueAvatar(false);
    }
  };

  const handleAddEditingFamilyContact = () => {
    setEditingFamilyContacts((prev) => [
      ...prev,
      { id: 'efc-' + Date.now(), name: '', relation: 'پدر', phone: '', phone2: '', notes: '' },
    ]);
  };

  const handleRemoveEditingFamilyContact = (id: string) => {
    if (editingFamilyContacts.length <= 1) return;
    setEditingFamilyContacts((prev) => prev.filter((f) => f.id !== id));
  };

  const handleChangeEditingFamilyContact = (
    id: string,
    field: 'name' | 'relation' | 'phone' | 'phone2' | 'notes',
    val: string
  ) => {
    setEditingFamilyContacts((prev) =>
      prev.map((item) => (item.id === id ? { ...item, [field]: val } : item))
    );
  };

  const openEditColleague = (p: Personnel) => {
    setEditingColleague(p);
    setEditingAvatar(p.profile_image || p.avatar || '');
    setEditingRole((p.role as PersonnelRole) || 'marketer');
    setEditingStatus(p.status === 'inactive' || p.active === false ? 'inactive' : 'active');
    setEditingNeverExpire(isPersonnelNeverExpiring(p));
    const primaryTenant = p.tenant_id || 'default';
    setEditingTenantId(primaryTenant);
    
    const initialAllowed = p.allowed_tenant_ids || p.permissions?.allowed_tenant_ids || [primaryTenant];
    setEditingAllowedTenantIds(initialAllowed);

    // Parse phones
    if (p.phones && Array.isArray(p.phones) && p.phones.length > 0) {
      setEditingPhones(
        p.phones.map((item, idx) => {
          if (typeof item === 'string') {
            return { id: `ep-${idx}`, label: idx === 0 ? 'موبایل اصلی' : 'شماره دیگر', number: item };
          }
          return { id: item.id || `ep-${idx}`, label: item.label || 'شماره تماس', number: item.number || '' };
        })
      );
    } else if (p.phone) {
      setEditingPhones([{ id: 'ep-1', label: 'موبایل اصلی', number: p.phone }]);
    } else {
      setEditingPhones([{ id: 'ep-1', label: 'موبایل اصلی', number: '' }]);
    }

    // Parse bank accounts
    setEditingBankAccounts(getPersonnelBankAccounts(p));

    // Parse family contacts
    if (p.family_contacts && Array.isArray(p.family_contacts) && p.family_contacts.length > 0) {
      setEditingFamilyContacts(
        p.family_contacts.map((f, i) => ({
          id: f.id || `efc-${i}`,
          name: f.name || '',
          relation: f.relation || 'پدر',
          phone: f.phone || '',
          phone2: f.phone2 || '',
          notes: f.notes || '',
        }))
      );
    } else if (p.emergency_contact_phone || p.emergency_contact_name) {
      setEditingFamilyContacts([
        {
          id: 'efc-1',
          name: p.emergency_contact_name || '',
          relation: p.emergency_contact_relation || 'پدر',
          phone: p.emergency_contact_phone || '',
          phone2: '',
          notes: '',
        },
      ]);
    } else {
      setEditingFamilyContacts([
        { id: 'efc-1', name: '', relation: 'پدر', phone: '', phone2: '', notes: '' },
      ]);
    }

    // Parse permissions
    const perms = p.permissions;
    const defaultMenus = PERSONNEL_ROLE_CONFIG[(p.role as PersonnelRole) || 'marketer']?.defaultMenus || [
      'dashboard',
      'customers',
      'reports',
      'admin_reports',
      'personal_portal',
    ];
    setEditingAllowedMenus(perms?.allowed_menus || defaultMenus);

    const isRoleAdminOrManager = p.role === 'admin' || p.role === 'sales_manager';
    const isRoleAdmin = p.role === 'admin';

    const getActionPerm = (key: string, roleDefault: boolean): boolean => {
      if (perms && typeof (perms as any)[key] === 'boolean') {
        return Boolean((perms as any)[key]);
      }
      return roleDefault;
    };

    setEditingActionPermissions({
      can_view_all_customers: getActionPerm('can_view_all_customers', isRoleAdminOrManager),
      can_edit_customer: getActionPerm('can_edit_customer', true),
      can_delete_customer: getActionPerm('can_delete_customer', isRoleAdmin),
      can_export_data: getActionPerm('can_export_data', isRoleAdminOrManager),
      can_extend_ownership: getActionPerm('can_extend_ownership', isRoleAdminOrManager),
      can_switch_ownership: getActionPerm('can_switch_ownership', isRoleAdminOrManager),
      can_approve_leaves: getActionPerm('can_approve_leaves', isRoleAdmin),
      can_approve_advances: getActionPerm('can_approve_advances', isRoleAdmin),
      can_request_bonus: getActionPerm('can_request_bonus', isRoleAdmin),
      can_approve_bonuses: getActionPerm('can_approve_bonuses', isRoleAdminOrManager),
      can_manage_tenants: getActionPerm('can_manage_tenants', isRoleAdmin),
    });

    setEditingReportScope(perms?.report_view_scope || (p.role === 'admin' || p.role === 'sales_manager' ? 'all' : 'own_only'));
    setEditingVisibleReportPersonnelIds(perms?.visible_report_personnel_ids || []);
  };

  const filteredPersonnel = useMemo(() => {
    return personnelList
      .filter((p) => {
        if (selectedTenantFilter !== 'all') {
          const pTenant = p.tenant_id || 'default';
          if (pTenant !== selectedTenantFilter) return false;
        }
        if (!personnelSearch.trim()) return true;
        const q = personnelSearch.toLowerCase();
        const hasPhone = p.phone?.includes(q) || (Array.isArray(p.phones) && p.phones.some((ph) => (typeof ph === 'string' ? ph : ph.number)?.includes(q)));
        return (
          p.name?.toLowerCase().includes(q) ||
          p.username?.toLowerCase().includes(q) ||
          p.email?.toLowerCase().includes(q) ||
          hasPhone
        );
      })
      .sort((a, b) => {
        const aActive = isPersonnelActive(a) ? 0 : 1;
        const bActive = isPersonnelActive(b) ? 0 : 1;
        return aActive - bActive;
      });
  }, [personnelList, personnelSearch, selectedTenantFilter]);

  const handleSaveColleagueEdit = async () => {
    if (!editingColleague) return;
    setIsUpdatingColleague(true);
    try {
      const primaryPhone = editingPhones[0]?.number?.trim() || editingColleague.phone || '';
      const cleanPhones = editingPhones
        .filter((p) => p.number.trim().length > 0)
        .map((p) => ({
          id: p.id,
          label: p.label.trim() || 'شماره تماس',
          number: p.number.trim(),
        }));

      const cleanFamilyContacts: FamilyContact[] = editingFamilyContacts
        .filter((f) => f.name.trim() || f.phone.trim())
        .map((f) => ({
          id: f.id,
          name: f.name.trim(),
          relation: f.relation.trim() || 'بستگان',
          phone: f.phone.trim(),
          phone2: f.phone2?.trim() || undefined,
          notes: f.notes?.trim() || undefined,
        }));

      const primaryFamily = cleanFamilyContacts[0];

      const effectiveAllowed = editingAllowedTenantIds.length > 0
        ? Array.from(new Set([editingTenantId, ...editingAllowedTenantIds]))
        : [editingTenantId || 'default'];

      const cleanEditBankAccounts = editingBankAccounts
        .map((a, idx) => ({
          id: a.id || `ba-${idx + 1}`,
          bank_name: (a.bank_name || '').trim() || (idx === 0 ? 'حساب اصلی' : `حساب ${idx + 1}`),
          card_number: sanitizeDigits(a.card_number || '').slice(0, 16),
          iban: (a.iban || '').trim().toUpperCase(),
          account_number: sanitizeDigits(a.account_number || '').slice(0, 30),
          is_default: Boolean(a.is_default),
        }))
        .filter((a) => a.card_number || a.iban || a.account_number);
      const primaryEditBank = cleanEditBankAccounts.find((a) => a.is_default) || cleanEditBankAccounts[0];

      const permissions: PersonnelPermissions = {
        allowed_menus: editingAllowedMenus,
        ...editingActionPermissions,
        can_request_bonus: Boolean(editingActionPermissions.can_request_bonus),
        can_approve_bonuses: Boolean(editingActionPermissions.can_approve_bonuses),
        can_manage_tenants: Boolean(editingActionPermissions.can_manage_tenants),
        never_expire_customers: Boolean(editingNeverExpire),
        allowed_tenant_ids: effectiveAllowed,
        report_view_scope: editingReportScope,
        visible_report_personnel_ids:
          editingReportScope === 'specific_personnel' ? editingVisibleReportPersonnelIds : [],
        bank_accounts: cleanEditBankAccounts,
      };

      await onUpdatePersonnel(editingColleague.id, {
        name: editingColleague.name,
        username: editingColleague.username,
        email: editingColleague.email,
        phone: primaryPhone,
        phones: cleanPhones,
        bank_accounts: cleanEditBankAccounts,
        bank_card_number: primaryEditBank?.card_number || '',
        iban: primaryEditBank?.iban || '',
        profile_image: editingAvatar,
        avatar: editingAvatar,
        tenant_id: editingTenantId || 'default',
        allowed_tenant_ids: effectiveAllowed,
        emergency_contact_name: primaryFamily?.name || undefined,
        emergency_contact_phone: primaryFamily?.phone || undefined,
        emergency_contact_relation: primaryFamily?.relation || undefined,
        family_contacts: cleanFamilyContacts.length > 0 ? cleanFamilyContacts : undefined,
        role: editingRole,
        permissions,
        never_expire_customers: Boolean(editingNeverExpire),
        status: editingStatus,
        active: editingStatus === 'active',
      });
      showToast('مشخصات و دسترسی‌های همکار با موفقیت به‌روزرسانی شد.', 'success');
      setEditingColleague(null);
    } catch (err: any) {
      showToast(err.message || 'خطا در ویرایش همکار', 'error');
    } finally {
      setIsUpdatingColleague(false);
    }
  };

  // -------------------------------------------------------------
  // TAB 3: Extend Ownership State (تمدید مالکیت با لود مستقیم از سرور)
  // -------------------------------------------------------------
  const [extendMarketerFilter, setExtendMarketerFilter] = useState<string>('all');
  const [extendSearch, setExtendSearch] = useState('');
  const [selectedExtendCustomerIds, setSelectedExtendCustomerIds] = useState<string[]>([]);
  const [extendDaysCount, setExtendDaysCount] = useState<number>(7);
  const [isSubmittingExtend, setIsSubmittingExtend] = useState(false);

  // Live Server Paginated state for Extend Tab
  const [extendCustomers, setExtendCustomers] = useState<Customer[]>([]);
  const [extendCurrentPage, setExtendCurrentPage] = useState<number>(1);
  const [extendPageSize, setExtendPageSize] = useState<number>(25);
  const [extendTotalCount, setExtendTotalCount] = useState<number>(0);
  const [extendTotalPages, setExtendTotalPages] = useState<number>(1);
  const [isLoadingExtend, setIsLoadingExtend] = useState<boolean>(false);

  const loadExtendCustomers = useCallback(async () => {
    setIsLoadingExtend(true);
    try {
      const res = await fetchCustomersPaginated({
        page: extendCurrentPage,
        limit: extendPageSize,
        search: extendSearch.trim() || undefined,
        marketer_id: extendMarketerFilter !== 'all' ? extendMarketerFilter : undefined,
      });
      setExtendCustomers(res.data);
      setExtendTotalCount(res.meta.filter_count);
      setExtendTotalPages(res.meta.total_pages);
    } catch (err: any) {
      console.warn('Failed to load extend customers:', err);
    } finally {
      setIsLoadingExtend(false);
    }
  }, [extendCurrentPage, extendPageSize, extendSearch, extendMarketerFilter]);

  // Reset to page 1 on search or filter change
  useEffect(() => {
    setExtendCurrentPage(1);
  }, [extendSearch, extendMarketerFilter]);

  // Load when tab active or params change
  useEffect(() => {
    if (activeSubTab === 'extend_ownership') {
      loadExtendCustomers();
    }
  }, [activeSubTab, loadExtendCustomers]);

  const handleToggleSelectExtend = (id: string) => {
    setSelectedExtendCustomerIds((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]
    );
  };

  const handleSelectAllExtend = () => {
    if (selectedExtendCustomerIds.length === extendCustomers.length && extendCustomers.length > 0) {
      setSelectedExtendCustomerIds([]);
    } else {
      setSelectedExtendCustomerIds(extendCustomers.map((c) => c.id));
    }
  };

  const handleConfirmExtendOwnership = async () => {
    if (selectedExtendCustomerIds.length === 0) {
      showToast('لطفاً حداقل یک مشتری را انتخاب کنید.', 'error');
      return;
    }
    setIsSubmittingExtend(true);
    try {
      await onBulkExtendOwnership(selectedExtendCustomerIds, extendDaysCount);
      showToast(
        `مهلت مالکیت ${toPersianDigits(selectedExtendCustomerIds.length)} پرونده با موفقیت ${toPersianDigits(extendDaysCount)} روز تمدید شد.`,
        'success'
      );
      setSelectedExtendCustomerIds([]);
      await loadExtendCustomers();
      if (onRefreshData) {
        await onRefreshData();
      }
    } catch (err: any) {
      showToast(err.message || 'خطا در تمدید مهلت پرونده‌ها', 'error');
    } finally {
      setIsSubmittingExtend(false);
    }
  };

  // Global Ownership Reset state (تنظیم سراسری روزهای باقیمانده به عدد دلخواه)
  const [globalExtendScope, setGlobalExtendScope] = useState<'all' | 'marketer' | 'selected'>('all');
  const [globalExtendMarketerId, setGlobalExtendMarketerId] = useState<string>('');
  const [customExtendDays, setCustomExtendDays] = useState<number>(30);
  const [isSubmittingGlobalExtend, setIsSubmittingGlobalExtend] = useState(false);

  const handleApplyGlobalExtend = async () => {
    if (customExtendDays <= 0) {
      showToast('لطفاً تعداد روز معتبری وارد کنید.', 'error');
      return;
    }
    if (globalExtendScope === 'marketer' && !globalExtendMarketerId) {
      showToast('لطفاً بازاریاب مورد نظر را انتخاب کنید.', 'error');
      return;
    }
    if (globalExtendScope === 'selected' && selectedExtendCustomerIds.length === 0) {
      showToast('هیچ پرونده‌ای از لیست پایین انتخاب نشده است.', 'error');
      return;
    }

    setIsSubmittingGlobalExtend(true);
    try {
      const res = await bulkSetOwnershipDeadline({
        target: globalExtendScope,
        marketer_id: globalExtendScope === 'marketer' ? globalExtendMarketerId : undefined,
        customer_ids: globalExtendScope === 'selected' ? selectedExtendCustomerIds : undefined,
        days: customExtendDays,
      });
      showToast(res.message, 'success');
      setSelectedExtendCustomerIds([]);
      await loadExtendCustomers();
      if (onRefreshData) {
        await onRefreshData();
      }
    } catch (err: any) {
      showToast(err.message || 'خطا در تنظیم سراسری مهلت مالکیت', 'error');
    } finally {
      setIsSubmittingGlobalExtend(false);
    }
  };

  // -------------------------------------------------------------
  // TAB 4: Switch Ownership State (سوئیچ مالکیت با لود مستقیم از سرور)
  // -------------------------------------------------------------
  const [sourceMarketerId, setSourceMarketerId] = useState<string>('all');
  const [targetMarketerId, setTargetMarketerId] = useState<string>('');
  const [switchSearch, setSwitchSearch] = useState('');
  const [selectedSwitchCustomerIds, setSelectedSwitchCustomerIds] = useState<string[]>([]);
  const [switchDurationDays, setSwitchDurationDays] = useState<number>(7);
  const [isSubmittingSwitch, setIsSubmittingSwitch] = useState(false);

  // Live Server Paginated state for Switch Tab
  const [switchCustomers, setSwitchCustomers] = useState<Customer[]>([]);
  const [switchCurrentPage, setSwitchCurrentPage] = useState<number>(1);
  const [switchPageSize, setSwitchPageSize] = useState<number>(25);
  const [switchTotalCount, setSwitchTotalCount] = useState<number>(0);
  const [switchTotalPages, setSwitchTotalPages] = useState<number>(1);
  const [isLoadingSwitch, setIsLoadingSwitch] = useState<boolean>(false);

  const loadSwitchCustomers = useCallback(async () => {
    setIsLoadingSwitch(true);
    try {
      const res = await fetchCustomersPaginated({
        page: switchCurrentPage,
        limit: switchPageSize,
        search: switchSearch.trim() || undefined,
        marketer_id: sourceMarketerId !== 'all' ? sourceMarketerId : undefined,
      });
      setSwitchCustomers(res.data);
      setSwitchTotalCount(res.meta.filter_count);
      setSwitchTotalPages(res.meta.total_pages);
    } catch (err: any) {
      console.warn('Failed to load switch customers:', err);
    } finally {
      setIsLoadingSwitch(false);
    }
  }, [switchCurrentPage, switchPageSize, switchSearch, sourceMarketerId]);

  useEffect(() => {
    setSwitchCurrentPage(1);
  }, [switchSearch, sourceMarketerId]);

  useEffect(() => {
    if (activeSubTab === 'switch_ownership') {
      loadSwitchCustomers();
    }
  }, [activeSubTab, loadSwitchCustomers]);

  const handleToggleSelectSwitch = (id: string) => {
    setSelectedSwitchCustomerIds((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]
    );
  };

  const handleSelectAllSwitch = () => {
    if (selectedSwitchCustomerIds.length === switchCustomers.length && switchCustomers.length > 0) {
      setSelectedSwitchCustomerIds([]);
    } else {
      setSelectedSwitchCustomerIds(switchCustomers.map((c) => c.id));
    }
  };

  const handleConfirmSwitchOwnership = async () => {
    if (selectedSwitchCustomerIds.length === 0) {
      showToast('لطفاً حداقل یک پرونده را برای انتقال انتخاب کنید.', 'error');
      return;
    }
    if (!targetMarketerId) {
      showToast('لطفاً همکار مقصد را برای تحویل پرونده‌ها مشخص کنید.', 'error');
      return;
    }
    const targetObj = personnelList.find((p) => p.id === targetMarketerId);
    const targetName = targetObj?.name || 'همکار منتخب';

    setIsSubmittingSwitch(true);
    try {
      await onBulkSwitchOwnership(
        selectedSwitchCustomerIds,
        targetMarketerId,
        targetName,
        switchDurationDays
      );
      showToast(
        `مالکیت ${toPersianDigits(selectedSwitchCustomerIds.length)} پرونده با موفقیت به «${targetName}» واگذار شد.`,
        'success'
      );
      setSelectedSwitchCustomerIds([]);
      await loadSwitchCustomers();
      if (onRefreshData) {
        await onRefreshData();
      }
    } catch (err: any) {
      showToast(err.message || 'خطا در واگذاری پرونده‌ها', 'error');
    } finally {
      setIsSubmittingSwitch(false);
    }
  };

  // -------------------------------------------------------------
  // TAB 5: Leave Approvals State (تایید مرخصی‌ها)
  // -------------------------------------------------------------
  const [localLeaveRequests, setLocalLeaveRequests] = useState<LeaveRequest[]>(leaveRequests);
  const [leaveStatusFilter, setLeaveStatusFilter] = useState<'all' | 'pending' | 'approved' | 'rejected'>('all');
  const [leaveSearch, setLeaveSearch] = useState('');
  const [reviewingLeave, setReviewingLeave] = useState<LeaveRequest | null>(null);
  const [reviewAction, setReviewAction] = useState<RequestStatus>('approved');
  const [reviewManagerNote, setReviewManagerNote] = useState('');
  const [isProcessingLeaveReview, setIsProcessingLeaveReview] = useState(false);

  const reloadLeaveRequests = async () => {
    try {
      const data = await fetchLeaveRequests();
      if (Array.isArray(data)) {
        setLocalLeaveRequests(data);
      }
    } catch (err) {
      console.warn('Failed to load leave requests in team view:', err);
    }
  };

  useEffect(() => {
    reloadLeaveRequests();
    const handleBgRefresh = () => {
      reloadLeaveRequests();
    };
    window.addEventListener('crm_background_refresh', handleBgRefresh);
    return () => {
      window.removeEventListener('crm_background_refresh', handleBgRefresh);
    };
  }, [activeTenantId, activeSubTab]);

  useEffect(() => {
    if (Array.isArray(leaveRequests)) {
      setLocalLeaveRequests(leaveRequests);
    }
  }, [leaveRequests]);

  const filteredLeaves = useMemo(() => {
    return localLeaveRequests.filter((l) => {
      if (leaveStatusFilter !== 'all' && l.status !== leaveStatusFilter) return false;
      if (leaveSearch.trim()) {
        const q = leaveSearch.toLowerCase();
        const matchName = l.personnel_name?.toLowerCase().includes(q);
        const matchReason = l.reason?.toLowerCase().includes(q);
        if (!matchName && !matchReason) return false;
      }
      return true;
    });
  }, [localLeaveRequests, leaveStatusFilter, leaveSearch]);

  const handleConfirmLeaveReview = async () => {
    if (!reviewingLeave) return;
    setIsProcessingLeaveReview(true);
    try {
      await onUpdateLeaveStatus(reviewingLeave.id, reviewAction, reviewManagerNote);
      setLocalLeaveRequests((prev) =>
        prev.map((r) =>
          r.id === reviewingLeave.id
            ? { ...r, status: reviewAction, manager_note: reviewManagerNote }
            : r
        )
      );
      showToast(
        `درخواست مرخصی با موفقیت ${reviewAction === 'approved' ? 'تایید' : 'رد'} شد.`,
        'success'
      );
      setReviewingLeave(null);
      setReviewManagerNote('');
    } catch (err: any) {
      showToast(err.message || 'خطا در ثبت وضعیت مرخصی', 'error');
    } finally {
      setIsProcessingLeaveReview(false);
    }
  };

  const [isLogoutAllModalOpen, setIsLogoutAllModalOpen] = useState(false);
  const [isSubmittingLogoutAll, setIsSubmittingLogoutAll] = useState(false);

  const handleConfirmLogoutAll = async () => {
    if (!onLogoutAllUsers) return;
    setIsSubmittingLogoutAll(true);
    try {
      await onLogoutAllUsers();
      setIsLogoutAllModalOpen(false);
    } catch (err: any) {
      showToast(err.message || 'خطا در خروج همگانی کاربران', 'error');
    } finally {
      setIsSubmittingLogoutAll(false);
    }
  };

  // Determine if current user is Platform Super Admin (only super admin edits global project_settings, SMS patterns, and data migration)
  const isCentralOrgAdmin = useMemo(() => {
    return Boolean(isSuperAdminProp) || isSuperAdminUser(currentPersonnel, null);
  }, [isSuperAdminProp, currentPersonnel]);

  // SMS Settings State & Handlers
  const [projectSettings, setProjectSettings] = useState<ProjectSettings>({});
  const [isLoadingProjectSettings, setIsLoadingProjectSettings] = useState(false);
  const [isSavingProjectSettings, setIsSavingProjectSettings] = useState(false);
  const [showApiKey, setShowApiKey] = useState(false);

  // Tenant Settings (sms_phones) State & Handlers
  const [selectedSmsTenantId, setSelectedSmsTenantId] = useState<string>(() => {
    if (activeTenantId && activeTenantId !== 'all') return String(activeTenantId);
    return tenants[0]?.id ? String(tenants[0].id) : 'default';
  });
  const [tenantSmsPhones, setTenantSmsPhones] = useState('');
  const [isLoadingTenantSettings, setIsLoadingTenantSettings] = useState(false);
  const [isSavingTenantSettings, setIsSavingTenantSettings] = useState(false);

  // Sync selectedSmsTenantId when activeTenantId or tenants list updates
  useEffect(() => {
    if (activeTenantId && activeTenantId !== 'all') {
      setSelectedSmsTenantId(String(activeTenantId));
    } else if (tenants.length > 0) {
      setSelectedSmsTenantId((prev) => {
        if (prev && prev !== 'all' && tenants.some((t) => String(t.id) === String(prev))) {
          return prev;
        }
        return String(tenants[0].id);
      });
    }
  }, [activeTenantId, tenants]);

  // Test SMS modal
  const [testSmsModalOpen, setTestSmsModalOpen] = useState(false);
  const [testSmsPhone, setTestSmsPhone] = useState('');
  const [testSmsPattern, setTestSmsPattern] = useState('');
  const [testSmsVarKey, setTestSmsVarKey] = useState('name');
  const [testSmsVarVal, setTestSmsVarVal] = useState('سارا احمدی');
  const [testSmsVarKey2, setTestSmsVarKey2] = useState('');
  const [testSmsVarVal2, setTestSmsVarVal2] = useState('');
  const [testSmsError, setTestSmsError] = useState<string | null>(null);
  const [isSendingTestSms, setIsSendingTestSms] = useState(false);

  useEffect(() => {
    if (activeSubTab === 'sms_settings' && isCentralOrgAdmin) {
      loadProjectSettings();
    }
  }, [activeSubTab, isCentralOrgAdmin]);

  useEffect(() => {
    if (activeSubTab === 'sms_settings' && selectedSmsTenantId && selectedSmsTenantId !== 'all') {
      loadTenantSettings(selectedSmsTenantId);
    }
  }, [activeSubTab, selectedSmsTenantId]);

  const loadProjectSettings = async () => {
    setIsLoadingProjectSettings(true);
    try {
      const data = await apiFetchProjectSettings();
      setProjectSettings(data || {});
    } catch {
      showToast('خطا در دریافت تنظیمات سامانه', 'error');
    } finally {
      setIsLoadingProjectSettings(false);
    }
  };

  const loadTenantSettings = async (targetTenantId: string) => {
    setIsLoadingTenantSettings(true);
    try {
      const data = await apiFetchTenantSettings(targetTenantId);
      const raw = data?.sms_phones;
      const str = Array.isArray(raw) ? raw.join(', ') : (typeof raw === 'string' ? raw : '');
      setTenantSmsPhones(str);
    } catch (err: any) {
      showToast(err?.message || 'خطا در دریافت شماره‌های مدیریت سازمان', 'error');
    } finally {
      setIsLoadingTenantSettings(false);
    }
  };

  const handleSaveProjectSettings = async () => {
    if (!isCentralOrgAdmin) {
      showToast('ویرایش تنظیمات پیامک اصلی و پترن‌ها فقط توسط مدیر ارشد سازمان مرکزی مجاز است.', 'error');
      return;
    }

    setIsSavingProjectSettings(true);
    try {
      // Keep ippanel_sender & ippanel_line_number synced
      const payload = {
        ...projectSettings,
        ippanel_sender: projectSettings.ippanel_sender || projectSettings.ippanel_line_number || '+983000505',
        ippanel_line_number: projectSettings.ippanel_sender || projectSettings.ippanel_line_number || '+983000505',
      };

      const updated = await apiUpdateProjectSettings(payload);
      setProjectSettings(updated || payload);
      showToast('تنظیمات درگاه پیامک با موفقیت ذخیره شد.', 'success');
    } catch (e: any) {
      showToast(e.message || 'خطا در ذخیره تنظیمات', 'error');
    } finally {
      setIsSavingProjectSettings(false);
    }
  };

  const handleSaveTenantSettings = async () => {
    const targetTenantId = selectedSmsTenantId && selectedSmsTenantId !== 'all'
      ? selectedSmsTenantId
      : (tenants[0]?.id ? String(tenants[0].id) : 'default');

    setIsSavingTenantSettings(true);
    try {
      const phonesArr = tenantSmsPhones.split(/[,،\n;]+/).map(s => s.trim()).filter(Boolean);
      const res = await apiUpdateTenantSettings(targetTenantId, phonesArr);
      const savedPhones = Array.isArray(res?.sms_phones) ? res.sms_phones : phonesArr;
      setTenantSmsPhones(savedPhones.join(', '));
      showToast('شماره‌های پیامک اطلاع‌رسانی مدیریت سازمان با موفقیت ذخیره شد.', 'success');
    } catch (e: any) {
      showToast(e.message || 'خطا در ذخیره شماره‌ها', 'error');
    } finally {
      setIsSavingTenantSettings(false);
    }
  };

  const handleSendTestSms = async () => {
    if (!testSmsPhone || !testSmsPattern) {
      showToast('شماره همراه گیرنده و کد پترن الزامی است.', 'error');
      return;
    }
    setIsSendingTestSms(true);
    setTestSmsError(null);
    try {
      const vars: Record<string, string> = {};
      if (testSmsVarKey.trim()) vars[testSmsVarKey.trim()] = testSmsVarVal;
      if (testSmsVarKey2.trim()) vars[testSmsVarKey2.trim()] = testSmsVarVal2;

      const data = await apiSendTestSms({
        phone: testSmsPhone,
        pattern_code: testSmsPattern,
        variables: vars,
        api_key: projectSettings.ippanel_api,
        sender: projectSettings.ippanel_sender || projectSettings.ippanel_line_number,
      });
      if (data.success) {
        const timingDetail =
          data.endpoint || data.durationMs !== undefined
            ? ` (${[data.endpoint, data.durationMs !== undefined ? `${toPersianDigits(data.durationMs)} میلی‌ثانیه` : ''].filter(Boolean).join(' • ')})`
            : '';
        showToast(`پیامک تست با موفقیت ارسال گردید.${timingDetail}`, 'success');
        setTestSmsModalOpen(false);
      } else {
        const errMsg = data.error || 'خطا در ارسال پیامک تست';
        setTestSmsError(errMsg);
        showToast(errMsg, 'error');
      }
    } catch (e: any) {
      setTestSmsError(e.message);
      showToast('خطا در ارسال پیامک: ' + e.message, 'error');
    } finally {
      setIsSendingTestSms(false);
    }
  };

  const pendingLeavesCount = localLeaveRequests.filter((r) => r.status === 'pending').length;

  return (
    <div className="space-y-6 pb-2 animate-in fade-in duration-200">
      {/* ------------------------------------------------------------- */}
      {/* 1. TOP HEADER & SUB-MENUS                                     */}
      {/* ------------------------------------------------------------- */}
      <div className="bg-white dark:bg-[#121212] border border-slate-200 dark:border-[#282828] rounded-2xl p-3.5 sm:p-6 shadow-sm dark:shadow-xl space-y-3.5 sm:space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 sm:gap-3">
            <div className="w-10 sm:w-12 h-10 sm:h-12 rounded-2xl bg-gradient-to-br from-emerald-500 to-emerald-700 dark:from-[#1DB954] dark:to-[#14833b] text-white dark:text-black font-black text-lg sm:text-xl flex items-center justify-center shadow-lg shadow-emerald-500/20 dark:shadow-[#1DB954]/20 overflow-hidden border-2 border-emerald-500 dark:border-[#1DB954] flex-shrink-0">
              <Users2 className="w-5 sm:w-6 h-5 sm:h-6 text-white dark:text-black stroke-[2.5]" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h1 className="text-base sm:text-2xl font-black text-slate-900 dark:text-white tracking-tight">
                  مدیریت همکاران و دسترسی‌ها
                </h1>
                <span className="text-[10px] sm:text-[11px] px-2 sm:px-2.5 py-0.5 rounded-full bg-emerald-500/15 dark:bg-[#1DB954]/15 text-emerald-700 dark:text-[#1DB954] font-bold border border-emerald-500/30 dark:border-[#1DB954]/30">
                  پنل مدیریت
                </span>
              </div>
              <p className="text-[11px] sm:text-xs text-slate-500 dark:text-[#A7A7A7] mt-0.5">
                تعریف پرسنل، چند راه تماس، تمدید مهلت و تنظیم ریز دسترسی‌ها
              </p>
            </div>
          </div>

          {(isAdmin || currentPersonnel?.role === 'admin') && (
            <button
              onClick={() => setIsLogoutAllModalOpen(true)}
              className="flex items-center gap-1.5 sm:gap-2 px-3.5 py-2 rounded-xl text-xs font-bold transition-all bg-red-500/10 hover:bg-red-500/20 text-red-600 dark:text-red-400 hover:text-red-700 dark:hover:text-red-300 border border-red-500/30 shadow-md shadow-red-950/10 dark:shadow-red-950/30"
              title="خروج و لغو نشست کاری تمامی کاربران لاگین‌شده در سامانه"
            >
              <LogOut className="w-4 h-4 text-red-600 dark:text-red-400" />
              <span>خروج همگانی کاربران</span>
            </button>
          )}
        </div>

        {/* Sub-menu Tabs */}
        <div className="flex items-center gap-1.5 sm:gap-2 border-t border-slate-200 dark:border-[#222] pt-3 overflow-x-auto scrollbar-none whitespace-nowrap pb-1">
          <button
            onClick={() => setActiveSubTab('new_colleague')}
            className={`flex items-center gap-1.5 sm:gap-2 px-3 sm:px-4 py-2 sm:py-2.5 rounded-xl text-xs font-bold transition-all flex-shrink-0 ${
              activeSubTab === 'new_colleague'
                ? 'bg-emerald-600 dark:bg-[#1DB954] text-white dark:text-black shadow-lg shadow-emerald-600/20 dark:shadow-[#1DB954]/25 scale-[1.02]'
                : 'bg-slate-100 dark:bg-[#181818] hover:bg-slate-200 dark:hover:bg-[#222] text-slate-700 dark:text-[#B3B3B3] hover:text-slate-900 dark:hover:text-white border border-slate-200 dark:border-[#282828]'
            }`}
          >
            <UserPlus className="w-3.5 sm:w-4 h-3.5 sm:h-4" />
            <span>ثبت همکار جدید</span>
          </button>

          <button
            onClick={() => setActiveSubTab('colleagues_list')}
            className={`flex items-center gap-1.5 sm:gap-2 px-3 sm:px-4 py-2 sm:py-2.5 rounded-xl text-xs font-bold transition-all flex-shrink-0 ${
              activeSubTab === 'colleagues_list'
                ? 'bg-emerald-600 dark:bg-[#1DB954] text-white dark:text-black shadow-lg shadow-emerald-600/20 dark:shadow-[#1DB954]/25 scale-[1.02]'
                : 'bg-slate-100 dark:bg-[#181818] hover:bg-slate-200 dark:hover:bg-[#222] text-slate-700 dark:text-[#B3B3B3] hover:text-slate-900 dark:hover:text-white border border-slate-200 dark:border-[#282828]'
            }`}
          >
            <Users2 className="w-3.5 sm:w-4 h-3.5 sm:h-4" />
            <span>لیست همکاران ({toPersianDigits(personnelList.length)})</span>
          </button>

          <button
            onClick={() => setActiveSubTab('extend_ownership')}
            className={`flex items-center gap-1.5 sm:gap-2 px-3 sm:px-4 py-2 sm:py-2.5 rounded-xl text-xs font-bold transition-all flex-shrink-0 ${
              activeSubTab === 'extend_ownership'
                ? 'bg-emerald-600 dark:bg-[#1DB954] text-white dark:text-black shadow-lg shadow-emerald-600/20 dark:shadow-[#1DB954]/25 scale-[1.02]'
                : 'bg-slate-100 dark:bg-[#181818] hover:bg-slate-200 dark:hover:bg-[#222] text-slate-700 dark:text-[#B3B3B3] hover:text-slate-900 dark:hover:text-white border border-slate-200 dark:border-[#282828]'
            }`}
          >
            <Clock className="w-3.5 sm:w-4 h-3.5 sm:h-4" />
            <span>تمدید مالکیت پرونده‌ها</span>
          </button>

          <button
            onClick={() => setActiveSubTab('switch_ownership')}
            className={`flex items-center gap-1.5 sm:gap-2 px-3 sm:px-4 py-2 sm:py-2.5 rounded-xl text-xs font-bold transition-all flex-shrink-0 ${
              activeSubTab === 'switch_ownership'
                ? 'bg-emerald-600 dark:bg-[#1DB954] text-white dark:text-black shadow-lg shadow-emerald-600/20 dark:shadow-[#1DB954]/25 scale-[1.02]'
                : 'bg-slate-100 dark:bg-[#181818] hover:bg-slate-200 dark:hover:bg-[#222] text-slate-700 dark:text-[#B3B3B3] hover:text-slate-900 dark:hover:text-white border border-slate-200 dark:border-[#282828]'
            }`}
          >
            <ArrowLeftRight className="w-3.5 sm:w-4 h-3.5 sm:h-4" />
            <span>انتقال مالکیت</span>
          </button>

          <button
            onClick={() => setActiveSubTab('leave_approvals')}
            className={`flex items-center gap-1.5 sm:gap-2 px-3 sm:px-4 py-2 sm:py-2.5 rounded-xl text-xs font-bold transition-all flex-shrink-0 relative ${
              activeSubTab === 'leave_approvals'
                ? 'bg-emerald-600 dark:bg-[#1DB954] text-white dark:text-black shadow-lg shadow-emerald-600/20 dark:shadow-[#1DB954]/25 scale-[1.02]'
                : 'bg-slate-100 dark:bg-[#181818] hover:bg-slate-200 dark:hover:bg-[#222] text-slate-700 dark:text-[#B3B3B3] hover:text-slate-900 dark:hover:text-white border border-slate-200 dark:border-[#282828]'
            }`}
          >
            <CalendarCheck className="w-3.5 sm:w-4 h-3.5 sm:h-4" />
            <span>درخواست‌های مرخصی</span>
            {pendingLeavesCount > 0 && (
              <span
                className={`text-[10px] px-1.5 py-0.2 rounded-full font-mono font-bold ${
                  activeSubTab === 'leave_approvals'
                    ? 'bg-white text-emerald-700 dark:bg-black dark:text-[#1DB954]'
                    : 'bg-amber-500 text-black'
                }`}
              >
                {toPersianDigits(pendingLeavesCount)}
              </span>
            )}
          </button>

          {isCentralOrgAdmin && (
            <button
              onClick={() => setActiveSubTab('import_data')}
              className={`flex items-center gap-1.5 sm:gap-2 px-3 sm:px-4 py-2 sm:py-2.5 rounded-xl text-xs font-bold transition-all flex-shrink-0 relative ${
                activeSubTab === 'import_data'
                  ? 'bg-emerald-600 dark:bg-[#1DB954] text-white dark:text-black shadow-lg shadow-emerald-600/20 dark:shadow-[#1DB954]/25 scale-[1.02]'
                  : 'bg-slate-100 dark:bg-[#181818] hover:bg-slate-200 dark:hover:bg-[#222] text-slate-700 dark:text-[#B3B3B3] hover:text-slate-900 dark:hover:text-white border border-slate-200 dark:border-[#282828]'
              }`}
            >
              <Database className="w-3.5 sm:w-4 h-3.5 sm:h-4" />
              <span>درون‌ریزی و مهاجرت داده‌ها</span>
            </button>
          )}

          {(isAdmin || currentPersonnel?.role === 'admin' || isCentralOrgAdmin) && (
            <button
              onClick={() => setActiveSubTab('sms_settings')}
              className={`flex items-center gap-1.5 sm:gap-2 px-3 sm:px-4 py-2 sm:py-2.5 rounded-xl text-xs font-bold transition-all flex-shrink-0 relative ${
                activeSubTab === 'sms_settings'
                  ? 'bg-emerald-600 dark:bg-[#1DB954] text-white dark:text-black shadow-lg shadow-emerald-600/20 dark:shadow-[#1DB954]/25 scale-[1.02]'
                  : 'bg-slate-100 dark:bg-[#181818] hover:bg-slate-200 dark:hover:bg-[#222] text-slate-700 dark:text-[#B3B3B3] hover:text-slate-900 dark:hover:text-white border border-slate-200 dark:border-[#282828]'
              }`}
            >
              <MessageSquareText className="w-3.5 sm:w-4 h-3.5 sm:h-4 text-emerald-600 dark:text-emerald-400" />
              <span>{isCentralOrgAdmin ? 'درگاه و پترن‌های پیامک' : 'شماره‌های پیامک مدیریت'}</span>
            </button>
          )}
        </div>
      </div>

      {/* ------------------------------------------------------------- */}
      {/* 2. TAB CONTENT 1: Register New Colleague                      */}
      {/* ------------------------------------------------------------- */}
      {activeSubTab === 'new_colleague' && (
        <div className="max-w-4xl bg-white dark:bg-[#181818] border border-slate-200 dark:border-[#282828] rounded-2xl p-5 sm:p-7 space-y-7 shadow-sm dark:shadow-2xl">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 dark:border-[#282828] pb-4">
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 rounded-xl bg-emerald-500/15 dark:bg-[#1DB954]/15 border border-emerald-500/30 dark:border-[#1DB954]/30 flex items-center justify-center text-emerald-600 dark:text-[#1DB954]">
                <UserPlus className="w-5 h-5" />
              </div>
              <div>
                <h3 className="text-base font-bold text-slate-900 dark:text-white">ثبت و ایجاد همکار جدید</h3>
                <p className="text-xs text-slate-500 dark:text-[#888]">
                  تعریف عضو جدید، چند راه تماس، نقش سازمانی و تنظیم تیک‌به‌تیک سطوح دسترسی و گزارش‌ها
                </p>
              </div>
            </div>
            <div className="flex items-center gap-2.5">
              <span className="hidden md:inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-slate-100 dark:bg-[#222] border border-slate-200 dark:border-[#333] text-[11px] text-slate-600 dark:text-[#A7A7A7]">
                <Sparkles className="w-3.5 h-3.5 text-emerald-600 dark:text-[#1DB954]" />
                <span>پیکربندی هوشمند دسترسی‌ها</span>
              </span>
              <button
                type="submit"
                form="register-colleague-form"
                disabled={isSubmittingPersonnel}
                className="px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 dark:bg-[#1DB954] dark:hover:bg-[#1ed760] text-white dark:text-black font-extrabold text-xs shadow-lg shadow-emerald-600/20 dark:shadow-[#1DB954]/20 transition-all flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
              >
                {isSubmittingPersonnel ? (
                  <div className="w-3.5 h-3.5 border-2 border-white dark:border-black border-t-transparent rounded-full animate-spin" />
                ) : (
                  <Check className="w-3.5 h-3.5 stroke-[3]" />
                )}
                <span>ثبت و ذخیره مشخصات همکار</span>
              </button>
            </div>
          </div>

          <form id="register-colleague-form" onSubmit={handleRegisterColleague} className="space-y-6">
            {/* Section A: Identity & Credentials */}
            <div className="space-y-3">
              <div className="text-xs font-bold text-slate-900 dark:text-white flex items-center gap-2">
                <UserCheck className="w-4 h-4 text-emerald-600 dark:text-[#1DB954]" />
                <span>۱. مشخصات هویتی و حساب کاربری</span>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3.5 bg-slate-50 dark:bg-[#141414] p-4 rounded-xl border border-slate-200 dark:border-[#262626]">
                <div>
                  <label className="block text-xs font-semibold text-slate-600 dark:text-[#B3B3B3] mb-1.5">
                    نام و نام خانوادگی <span className="text-rose-600 dark:text-[#E22134]">*</span>
                  </label>
                  <input
                    type="text"
                    value={colleagueName}
                    onChange={(e) => setColleagueName(e.target.value)}
                    placeholder="مثلاً: سارا احمدی"
                    required
                    className="w-full h-10 px-3 bg-white dark:bg-[#1e1e1e] rounded-xl text-xs text-slate-900 dark:text-white border border-slate-200 dark:border-[#333] focus:border-emerald-500 dark:focus:border-[#1DB954] focus:outline-none"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-600 dark:text-[#B3B3B3] mb-1.5 flex items-center justify-between">
                    <span>نام کاربری یکتا</span>
                    <span className="text-[10px] text-slate-400 dark:text-[#777]">جهت ورود به سیستم</span>
                  </label>
                  <input
                    type="text"
                    dir="ltr"
                    value={colleagueUsername}
                    onChange={(e) => setColleagueUsername(e.target.value)}
                    placeholder="sara_ahmadi"
                    className="w-full h-10 px-3 bg-white dark:bg-[#1e1e1e] rounded-xl text-xs text-slate-900 dark:text-white border border-slate-200 dark:border-[#333] focus:border-emerald-500 dark:focus:border-[#1DB954] focus:outline-none font-mono"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-600 dark:text-[#B3B3B3] mb-1.5">
                    ایمیل سازمانی <span className="text-rose-600 dark:text-[#E22134]">*</span>
                  </label>
                  <input
                    type="email"
                    dir="ltr"
                    value={colleagueEmail}
                    onChange={(e) => setColleagueEmail(e.target.value)}
                    placeholder="sara.ahmadi@company.ir"
                    required
                    className="w-full h-10 px-3 bg-white dark:bg-[#1e1e1e] rounded-xl text-xs text-slate-900 dark:text-white border border-slate-200 dark:border-[#333] focus:border-emerald-500 dark:focus:border-[#1DB954] focus:outline-none font-mono"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-600 dark:text-[#B3B3B3] mb-1.5 flex items-center justify-between">
                    <span className="flex items-center gap-1.5">
                      <Building2 className="w-3.5 h-3.5 text-emerald-600 dark:text-[#1DB954]" />
                      <span>سازمان / شعبه اصلی همکار</span>
                    </span>
                    {onOpenTenantsModal && (
                      <button
                        type="button"
                        onClick={onOpenTenantsModal}
                        className="text-[10px] text-emerald-600 dark:text-[#1DB954] hover:underline"
                      >
                        + مدیریت شعب
                      </button>
                    )}
                  </label>
                  <select
                    value={colleagueTenantId}
                    onChange={(e) => {
                      const val = e.target.value;
                      setColleagueTenantId(val);
                      if (!colleagueAllowedTenantIds.includes(val)) {
                        setColleagueAllowedTenantIds([...colleagueAllowedTenantIds, val]);
                      }
                    }}
                    className="w-full h-10 px-3 bg-white dark:bg-[#1e1e1e] rounded-xl text-xs text-slate-900 dark:text-white border border-slate-200 dark:border-[#333] focus:border-emerald-500 dark:focus:border-[#1DB954] focus:outline-none cursor-pointer"
                  >
                    {tenants.map((t) => (
                      <option key={t.id} value={t.id}>
                        {t.name}
                      </option>
                    ))}
                    {tenants.length === 0 && (
                      <option value="default">سازمان مرکزی آلفادسک</option>
                    )}
                  </select>
                </div>

                {tenants.length > 1 && (
                  <div className="sm:col-span-2 p-3.5 bg-white dark:bg-[#161616] rounded-xl border border-slate-200 dark:border-[#2a2a2a] space-y-2">
                    <label className="block text-xs font-semibold text-slate-700 dark:text-[#CCC] flex items-center justify-between">
                      <span className="flex items-center gap-1.5">
                        <Layers className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400" />
                        <span>سازمان‌ها و شعب مجاز جهت سوییچ (عضویت در چند شعبه):</span>
                      </span>
                      <span className="text-[10px] text-slate-500 dark:text-[#888]">
                        کاربر غیرادمین فقط بین شعب تیک‌خورده مجاز به سوییچ خواهد بود
                      </span>
                    </label>
                    <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-2 pt-1">
                      {tenants.map((t) => {
                        const isChecked =
                          colleagueAllowedTenantIds.includes(String(t.id)) ||
                          colleagueTenantId === String(t.id);
                        return (
                          <label
                            key={t.id}
                            className={`p-2 rounded-lg border text-xs cursor-pointer flex items-center gap-2 select-none transition-colors ${
                              isChecked
                                ? 'bg-emerald-50 dark:bg-[#1a2e20]/60 border-emerald-500/50 dark:border-[#1DB954]/50 text-slate-900 dark:text-white'
                                : 'bg-slate-50 dark:bg-[#1c1c1c] border-slate-200 dark:border-[#2c2c2c] text-slate-500 dark:text-[#777] hover:text-slate-800 dark:hover:text-[#bbb]'
                            }`}
                          >
                            <input
                              type="checkbox"
                              checked={isChecked}
                              disabled={colleagueTenantId === String(t.id)}
                              onChange={(e) => {
                                const tId = String(t.id);
                                if (e.target.checked) {
                                  setColleagueAllowedTenantIds([
                                    ...colleagueAllowedTenantIds,
                                    tId,
                                  ]);
                                } else {
                                  setColleagueAllowedTenantIds(
                                    colleagueAllowedTenantIds.filter((id) => id !== tId)
                                  );
                                }
                              }}
                              className="accent-emerald-600 dark:accent-[#1DB954]"
                            />
                            <span className="truncate">{t.name}</span>
                            {colleagueTenantId === String(t.id) && (
                              <span className="text-[9px] text-emerald-700 dark:text-[#1DB954] bg-emerald-500/10 dark:bg-[#1DB954]/10 px-1 py-0.2 rounded font-mono mr-auto">
                                شعبه اصلی
                              </span>
                            )}
                          </label>
                        );
                      })}
                    </div>
                  </div>
                )}

                <div className="sm:col-span-2">
                  <label className="block text-xs font-semibold text-slate-600 dark:text-[#B3B3B3] mb-1.5">
                    کلمه عبور اولیه (اختیاری)
                  </label>
                  <input
                    type="password"
                    dir="ltr"
                    value={colleaguePassword}
                    onChange={(e) => setColleaguePassword(e.target.value)}
                    placeholder="حداقل ۶ کاراکتر (در صورت خالی بودن، بعداً توسط همکار یا مدیر قابل تنظیم است)"
                    className="w-full h-10 px-3 bg-white dark:bg-[#1e1e1e] rounded-xl text-xs text-slate-900 dark:text-white border border-slate-200 dark:border-[#333] focus:border-emerald-500 dark:focus:border-[#1DB954] focus:outline-none font-mono"
                  />
                </div>
              </div>
            </div>

            {/* Section B: Multiple Contact Numbers */}
            <div className="space-y-3">
              <div className="flex items-center justify-between">
                <div className="text-xs font-bold text-slate-900 dark:text-white flex items-center gap-2">
                  <Phone className="w-4 h-4 text-blue-600 dark:text-blue-400" />
                  <span>۲. شماره‌ها و راه‌های ارتباطی همکار (ثبت چند شماره)</span>
                </div>
                <button
                  type="button"
                  onClick={handleAddColleaguePhone}
                  className="px-3 py-1.5 rounded-lg bg-slate-100 hover:bg-slate-200 dark:bg-[#242424] dark:hover:bg-[#303030] text-slate-800 dark:text-white text-xs font-semibold flex items-center gap-1.5 transition-colors border border-slate-200 dark:border-[#3a3a3a]"
                >
                  <Plus className="w-3.5 h-3.5 text-emerald-600 dark:text-[#1DB954]" />
                  <span>افزودن شماره تماس دیگر</span>
                </button>
              </div>

              <div className="space-y-2 bg-slate-50 dark:bg-[#141414] p-4 rounded-xl border border-slate-200 dark:border-[#262626]">
                {colleaguePhones.map((ph, idx) => (
                  <div key={ph.id} className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2">
                    <div className="w-full sm:w-48 flex-shrink-0">
                      <select
                        value={ph.label}
                        onChange={(e) => handleChangeColleaguePhone(ph.id, 'label', e.target.value)}
                        className="w-full h-10 px-3 bg-white dark:bg-[#1e1e1e] rounded-xl text-xs text-slate-900 dark:text-white border border-slate-200 dark:border-[#333] focus:border-emerald-500 dark:focus:border-[#1DB954] focus:outline-none cursor-pointer"
                      >
                        {COMMON_PHONE_LABELS.map((lbl) => (
                          <option key={lbl} value={lbl}>
                            {lbl}
                          </option>
                        ))}
                      </select>
                    </div>

                    <div className="flex-1 relative">
                      <input
                        type="text"
                        dir="ltr"
                        value={ph.number}
                        onChange={(e) => handleChangeColleaguePhone(ph.id, 'number', e.target.value)}
                        placeholder={idx === 0 ? '0912xxxxxxx (شماره اصلی)' : 'شماره تماس یا آیدی'}
                        className="w-full h-10 px-3 bg-white dark:bg-[#1e1e1e] rounded-xl text-xs text-slate-900 dark:text-white border border-slate-200 dark:border-[#333] focus:border-emerald-500 dark:focus:border-[#1DB954] focus:outline-none font-mono"
                      />
                    </div>

                    {colleaguePhones.length > 1 && (
                      <button
                        type="button"
                        onClick={() => handleRemoveColleaguePhone(ph.id)}
                        className="h-10 px-3 rounded-xl bg-rose-500/10 hover:bg-rose-500/20 text-rose-600 dark:text-rose-400 border border-rose-500/20 flex items-center justify-center transition-colors flex-shrink-0"
                        title="حذف این شماره"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    )}
                  </div>
                ))}
                <p className="text-[11px] text-slate-500 dark:text-[#777] pt-1">
                  * شماره اول به عنوان شماره تماس اصلی در سامانه‌های تماس سریع و پیام‌رسان استفاده خواهد شد.
                </p>
              </div>
            </div>

            {/* Section B2: Bank Accounts */}
            <BankAccountsEditor
              accounts={colleagueBankAccounts}
              onChange={setColleagueBankAccounts}
              title="۲-ب. شماره کارت‌ها و حساب‌های بانکی همکار (واریز مساعده و حقوق)"
              subtitle="حساب‌هایی که اینجا ثبت می‌شوند هنگام ثبت درخواست مساعده برای انتخاب همکار و نمایش به مدیر استفاده خواهند شد."
            />

            {/* Section C: Family & Emergency Contacts */}
            <div className="space-y-3">
              <div className="flex items-center justify-between">
                <div className="text-xs font-bold text-slate-900 dark:text-white flex items-center gap-2">
                  <HeartHandshake className="w-4 h-4 text-rose-600 dark:text-rose-400" />
                  <span>۳. اطلاعات تماس بستگان و خانواده همکار (تماس اضطراری)</span>
                </div>
                <button
                  type="button"
                  onClick={handleAddColleagueFamilyContact}
                  className="px-3 py-1.5 rounded-lg bg-slate-100 hover:bg-slate-200 dark:bg-[#242424] dark:hover:bg-[#303030] text-slate-800 dark:text-white text-xs font-semibold flex items-center gap-1.5 transition-colors border border-slate-200 dark:border-[#3a3a3a]"
                >
                  <Plus className="w-3.5 h-3.5 text-emerald-600 dark:text-[#1DB954]" />
                  <span>افزودن عضو دیگر خانواده</span>
                </button>
              </div>

              <div className="space-y-3 bg-slate-50 dark:bg-[#141414] p-4 rounded-xl border border-slate-200 dark:border-[#262626]">
                <p className="text-[11px] text-slate-500 dark:text-[#888] leading-relaxed">
                  * ثبت شماره تماس خانواده و بستگان درجه یک جهت پیگیری‌های ضروری، حوادث غیرمترقبه و ارتباط سازمانی با خانواده همکار الزامی است.
                </p>

                {colleagueFamilyContacts.map((fc, idx) => (
                  <div
                    key={fc.id}
                    className="p-3 bg-white dark:bg-[#1a1a1a] rounded-xl border border-slate-200 dark:border-[#2c2c2c] space-y-2.5"
                  >
                    <div className="flex items-center justify-between border-b border-slate-100 dark:border-[#262626] pb-2">
                      <span className="text-[11px] font-bold text-emerald-700 dark:text-[#1DB954] flex items-center gap-1.5">
                        <HeartHandshake className="w-3.5 h-3.5" />
                        <span>عضو شماره {toPersianDigits(idx + 1)} خانواده</span>
                      </span>
                      {colleagueFamilyContacts.length > 1 && (
                        <button
                          type="button"
                          onClick={() => handleRemoveColleagueFamilyContact(fc.id)}
                          className="text-rose-600 dark:text-rose-400 hover:text-rose-700 dark:hover:text-rose-300 text-[11px] flex items-center gap-1"
                        >
                          <Trash2 className="w-3 h-3" />
                          <span>حذف این عضو</span>
                        </button>
                      )}
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5">
                      <div>
                        <label className="block text-[11px] text-slate-500 dark:text-[#A7A7A7] mb-1">
                          نام و نام خانوادگی عضو خانواده
                        </label>
                        <input
                          type="text"
                          value={fc.name}
                          onChange={(e) => handleChangeColleagueFamilyContact(fc.id, 'name', e.target.value)}
                          placeholder="مثلاً: احمد احمدی"
                          className="w-full h-9 px-2.5 bg-slate-50 dark:bg-[#121212] rounded-lg text-xs text-slate-900 dark:text-white border border-slate-200 dark:border-[#333] focus:border-emerald-500 dark:focus:border-[#1DB954] focus:outline-none"
                        />
                      </div>

                      <div>
                        <label className="block text-[11px] text-slate-500 dark:text-[#A7A7A7] mb-1">
                          نسبت خانوادگی
                        </label>
                        <select
                          value={fc.relation}
                          onChange={(e) => handleChangeColleagueFamilyContact(fc.id, 'relation', e.target.value)}
                          className="w-full h-9 px-2.5 bg-slate-50 dark:bg-[#121212] rounded-lg text-xs text-slate-900 dark:text-white border border-slate-200 dark:border-[#333] focus:border-emerald-500 dark:focus:border-[#1DB954] focus:outline-none cursor-pointer"
                        >
                          {FAMILY_RELATION_OPTIONS.map((rel) => (
                            <option key={rel} value={rel}>
                              {rel}
                            </option>
                          ))}
                        </select>
                      </div>

                      <div>
                        <label className="block text-[11px] text-slate-500 dark:text-[#A7A7A7] mb-1">
                          شماره تماس همراه (موبایل)
                        </label>
                        <input
                          type="text"
                          dir="ltr"
                          value={fc.phone}
                          onChange={(e) => handleChangeColleagueFamilyContact(fc.id, 'phone', e.target.value)}
                          placeholder="0912xxxxxxx"
                          className="w-full h-9 px-2.5 bg-slate-50 dark:bg-[#121212] rounded-lg text-xs text-slate-900 dark:text-white border border-slate-200 dark:border-[#333] focus:border-emerald-500 dark:focus:border-[#1DB954] focus:outline-none font-mono"
                        />
                      </div>

                      <div>
                        <label className="block text-[11px] text-slate-500 dark:text-[#A7A7A7] mb-1">
                          تلفن منزل / شماره دوم (اختیاری)
                        </label>
                        <input
                          type="text"
                          dir="ltr"
                          value={fc.phone2 || ''}
                          onChange={(e) => handleChangeColleagueFamilyContact(fc.id, 'phone2', e.target.value)}
                          placeholder="021-xxxxxxxx"
                          className="w-full h-9 px-2.5 bg-slate-50 dark:bg-[#121212] rounded-lg text-xs text-slate-900 dark:text-white border border-slate-200 dark:border-[#333] focus:border-emerald-500 dark:focus:border-[#1DB954] focus:outline-none font-mono"
                        />
                      </div>
                    </div>

                    <div>
                      <input
                        type="text"
                        value={fc.notes || ''}
                        onChange={(e) => handleChangeColleagueFamilyContact(fc.id, 'notes', e.target.value)}
                        placeholder="نشانی محل سکونت یا توضیحات بیشتر (اختیاری)"
                        className="w-full h-8 px-2.5 bg-slate-50 dark:bg-[#121212] rounded-lg text-[11px] text-slate-900 dark:text-white border border-slate-200 dark:border-[#282828] focus:border-emerald-500 dark:focus:border-[#1DB954] focus:outline-none"
                      />
                    </div>
                  </div>
                ))}
              </div>
            </div>

            {/* Section D: Role Archetype Picker */}
            <div className="space-y-3">
              <div className="text-xs font-bold text-slate-900 dark:text-white flex items-center gap-2">
                <Briefcase className="w-4 h-4 text-purple-600 dark:text-purple-400" />
                <span>۴. انتخاب نقش سازمانی و الگوی دسترسی</span>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5">
                {(Object.keys(PERSONNEL_ROLE_CONFIG) as PersonnelRole[]).map((rKey) => {
                  const cfg = PERSONNEL_ROLE_CONFIG[rKey];
                  const Icon = cfg.icon;
                  const isSelected = colleagueRole === rKey;

                  return (
                    <button
                      type="button"
                      key={rKey}
                      onClick={() => handleRoleChange(rKey)}
                      className={`text-right p-3 rounded-xl border transition-all flex flex-col justify-between gap-2 ${
                        isSelected
                          ? 'bg-emerald-50/70 dark:bg-[#1e1e1e] border-emerald-500 dark:border-[#1DB954] shadow-md shadow-emerald-500/10 dark:shadow-[#1DB954]/10 ring-1 ring-emerald-500 dark:ring-[#1DB954]'
                          : 'bg-slate-50 dark:bg-[#141414] border-slate-200 dark:border-[#282828] hover:border-slate-300 dark:hover:border-[#383838] opacity-90 hover:opacity-100'
                      }`}
                    >
                      <div className="flex items-center justify-between w-full">
                        <span className="font-bold text-xs text-slate-900 dark:text-white flex items-center gap-1.5">
                          <Icon className={`w-3.5 h-3.5 ${isSelected ? 'text-emerald-600 dark:text-[#1DB954]' : 'text-slate-400 dark:text-[#888]'}`} />
                          <span>{cfg.label}</span>
                        </span>
                        {isSelected && <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 dark:text-[#1DB954]" />}
                      </div>
                      <p className="text-[10px] text-slate-500 dark:text-[#888] leading-relaxed line-clamp-2">
                        {cfg.description}
                      </p>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Section D: Granular Permissions Matrix */}
            <div className="space-y-4 bg-slate-50 dark:bg-[#141414] p-5 rounded-2xl border border-slate-200 dark:border-[#262626]">
              <div className="flex items-center justify-between border-b border-slate-200 dark:border-[#242424] pb-3">
                <div className="text-xs font-bold text-slate-900 dark:text-white flex items-center gap-2">
                  <Shield className="w-4 h-4 text-amber-500 dark:text-amber-400" />
                  <span>۴. تنظیمات دسترسی ریزدانه (تیک زدن منوها و اختیارات)</span>
                </div>
                <span className="text-[11px] text-slate-500 dark:text-[#A7A7A7]">
                  نقش انتخاب‌شده: <span className="text-emerald-700 dark:text-[#1DB954] font-bold">{PERSONNEL_ROLE_CONFIG[colleagueRole]?.label}</span>
                </span>
              </div>

              {/* Never-Expire Customers Option */}
              <label
                className={`flex items-start gap-3 p-3.5 rounded-xl border cursor-pointer transition-all ${
                  colleagueNeverExpire
                    ? 'bg-emerald-50/80 dark:bg-[#1DB954]/10 border-emerald-500/60 dark:border-[#1DB954]/50'
                    : 'bg-white dark:bg-[#1a1a1a] border-slate-200 dark:border-[#2c2c2c] hover:border-slate-300 dark:hover:border-[#3a3a3a]'
                }`}
              >
                <input
                  type="checkbox"
                  checked={colleagueNeverExpire}
                  onChange={(e) => setColleagueNeverExpire(e.target.checked)}
                  className="mt-0.5 w-4 h-4 rounded accent-emerald-600 dark:accent-[#1DB954] cursor-pointer flex-shrink-0"
                />
                <div className="space-y-0.5">
                  <div className="text-xs font-bold text-slate-900 dark:text-white flex items-center gap-1.5">
                    <ShieldCheck className="w-4 h-4 text-emerald-600 dark:text-[#1DB954]" />
                    <span>عدم انقضای پرونده‌های مشتریان (بدون محدودیت زمانی)</span>
                  </div>
                  <p className="text-[11px] text-slate-500 dark:text-[#A7A7A7] leading-relaxed">
                    پرونده‌های مشتریان این همکار هیچ‌وقت منقضی و وارد مشتریان آزاد نمی‌شوند و تاریخ انقضایی نیز به وی نمایش داده نمی‌شود.
                  </p>
                </div>
              </label>

              <PermissionsMatrix
                allowedMenus={allowedMenus}
                setAllowedMenus={setAllowedMenus}
                actionPermissions={actionPermissions}
                setActionPermissions={setActionPermissions}
                reportScope={reportScope}
                setReportScope={setReportScope}
                visibleReportPersonnelIds={visibleReportPersonnelIds}
                setVisibleReportPersonnelIds={setVisibleReportPersonnelIds}
                personnelList={personnelList}
              />
            </div>

            {/* Submit Action */}
            <div className="pt-2 flex items-center justify-between border-t border-slate-200 dark:border-[#282828]">
              <div className="text-[11px] text-slate-500 dark:text-[#777]">
                با ثبت همکار، دسترسی‌ها فوراً اعمال شده و در حساب وی فعال می‌شود.
              </div>
              <button
                type="submit"
                disabled={isSubmittingPersonnel}
                className="px-6 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 dark:bg-[#1DB954] dark:hover:bg-[#1ed760] text-white dark:text-black font-extrabold text-xs shadow-lg shadow-emerald-600/25 dark:shadow-[#1DB954]/25 transition-all flex items-center gap-2 hover:scale-[1.02]"
              >
                {isSubmittingPersonnel ? (
                  <div className="w-4 h-4 border-2 border-white dark:border-black border-t-transparent rounded-full animate-spin" />
                ) : (
                  <Check className="w-4 h-4 stroke-[3]" />
                )}
                <span>ثبت و ذخیره مشخصات همکار</span>
              </button>
            </div>
          </form>
        </div>
      )}

      {/* ------------------------------------------------------------- */}
      {/* 3. TAB CONTENT 2: Colleagues List                             */}
      {/* ------------------------------------------------------------- */}
      {activeSubTab === 'colleagues_list' && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3 bg-white dark:bg-[#181818] p-3 sm:p-4 rounded-2xl border border-slate-200 dark:border-[#282828] shadow-sm dark:shadow-none">
            <div className="relative flex-1 min-w-[220px]">
              <Search className="w-4 h-4 text-slate-400 dark:text-[#888] absolute right-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={personnelSearch}
                onChange={(e) => setPersonnelSearch(e.target.value)}
                placeholder="جستجو بر اساس نام، ایمیل، شماره تماس..."
                className="w-full h-9 pr-9 pl-3 bg-slate-50 dark:bg-[#121212] rounded-xl text-xs text-slate-900 dark:text-white border border-slate-200 dark:border-[#2c2c2c] focus:border-emerald-500 dark:focus:border-[#1DB954] focus:outline-none"
              />
            </div>

            {/* Organization / Tenant Filter */}
            <div className="flex items-center gap-2">
              <div className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-slate-50 dark:bg-[#121212] border border-slate-200 dark:border-[#2c2c2c] text-xs text-slate-600 dark:text-[#B3B3B3]">
                <Building2 className="w-3.5 h-3.5 text-emerald-600 dark:text-[#1DB954]" />
                <select
                  value={selectedTenantFilter}
                  onChange={(e) => setSelectedTenantFilter(e.target.value)}
                  className="bg-transparent text-xs text-slate-900 dark:text-white focus:outline-none cursor-pointer"
                >
                  <option value="all" className="bg-white dark:bg-[#181818] text-slate-900 dark:text-white">
                    همه سازمان‌ها ({toPersianDigits(personnelList.length)})
                  </option>
                  {tenants.map((t) => (
                    <option key={t.id} value={t.id} className="bg-white dark:bg-[#181818] text-slate-900 dark:text-white">
                      {t.name}
                    </option>
                  ))}
                </select>
              </div>

              {onOpenTenantsModal && (
                <button
                  type="button"
                  onClick={onOpenTenantsModal}
                  className="p-2 rounded-xl bg-slate-100 hover:bg-slate-200 dark:bg-[#222] dark:hover:bg-[#282828] text-slate-500 hover:text-slate-900 dark:text-[#888] dark:hover:text-white border border-slate-200 dark:border-transparent transition-colors"
                  title="مدیریت سازمان‌ها و شعب"
                >
                  <Building2 className="w-4 h-4 text-emerald-600 dark:text-[#1DB954]" />
                </button>
              )}
            </div>

            {/* View Mode Toggle Switcher: List vs Card Grid */}
            <div className="flex items-center gap-1 bg-slate-100 dark:bg-[#121212] p-1 rounded-xl border border-slate-200 dark:border-[#2c2c2c]">
              <button
                type="button"
                onClick={() => setColleagueViewMode('list')}
                className={`px-2.5 py-1 rounded-lg text-xs font-semibold flex items-center gap-1.5 transition-all ${
                  colleagueViewMode === 'list'
                    ? 'bg-emerald-600 dark:bg-[#1DB954] text-white dark:text-black font-bold shadow-md'
                    : 'text-slate-500 hover:text-slate-900 dark:text-[#888] dark:hover:text-white'
                }`}
                title="نمایش لیستی (جدولی - دسکتاپ)"
              >
                <List className="w-3.5 h-3.5 stroke-[2.5]" />
                <span className="hidden sm:inline">لیست</span>
              </button>
              <button
                type="button"
                onClick={() => setColleagueViewMode('grid')}
                className={`px-2.5 py-1 rounded-lg text-xs font-semibold flex items-center gap-1.5 transition-all ${
                  colleagueViewMode === 'grid'
                    ? 'bg-emerald-600 dark:bg-[#1DB954] text-white dark:text-black font-bold shadow-md'
                    : 'text-slate-500 hover:text-slate-900 dark:text-[#888] dark:hover:text-white'
                }`}
                title="نمایش کارتی (موبایل)"
              >
                <LayoutGrid className="w-3.5 h-3.5 stroke-[2.5]" />
                <span className="hidden sm:inline">کارت</span>
              </button>
            </div>

            <button
              onClick={() => setActiveSubTab('new_colleague')}
              className="px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 dark:bg-[#1DB954] dark:hover:bg-[#1ed760] text-white dark:text-black font-bold text-xs flex items-center gap-1.5 shadow-md transition-colors"
            >
              <Plus className="w-4 h-4 stroke-[3]" />
              <span>افزودن همکار</span>
            </button>
          </div>

          {/* DESKTOP TABLE LIST VIEW (Visible on md screens and above when list mode active) */}
          <div className={`${colleagueViewMode === 'list' ? 'hidden md:block' : 'hidden'} bg-white dark:bg-[#181818] border border-slate-200 dark:border-[#282828] rounded-2xl overflow-hidden shadow-sm dark:shadow-xl`}>
            <div className="overflow-x-auto">
              <table className="w-full text-right border-collapse">
                <thead>
                  <tr className="bg-slate-50 dark:bg-[#141414] border-b border-slate-200 dark:border-[#282828] text-slate-500 dark:text-[#888888] text-xs font-semibold">
                    <th className="py-3.5 px-4">مشخصات همکار</th>
                    <th className="py-3.5 px-4">نقش سازمانی و شعب</th>
                    <th className="py-3.5 px-4">اطلاعات تماس</th>
                    <th className="py-3.5 px-4">آمار پرونده‌ها</th>
                    <th className="py-3.5 px-4">دسترسی و خانواده</th>
                    <th className="py-3.5 px-4 text-left">عملیات</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-[#222222] text-xs text-slate-700 dark:text-[#CCCCCC]">
                  {filteredPersonnel.map((p) => {
                    const assignedCusts = customers.filter((c) => matchPersonnelToCustomer(c, p));
                    const wonCusts = assignedCusts.filter((c) => {
                      const st = String(c.status || '');
                      return st === 'قرارداد' || st === 'قرارداد / فاکتور' || st === 'قرارداد/فاکتور' || st === 'فاکتور';
                    });
                    const roleCfg = PERSONNEL_ROLE_CONFIG[p.role as PersonnelRole] || {
                      label: p.role,
                      badgeClass: 'bg-zinc-500/15 text-zinc-700 dark:text-zinc-300 border-zinc-500/30',
                      icon: UserCheck,
                    };
                    const RoleIcon = roleCfg.icon;

                    const cardPhones: Array<{ label: string; number: string }> = [];
                    if (p.phones && Array.isArray(p.phones) && p.phones.length > 0) {
                      p.phones.forEach((item, idx) => {
                        if (typeof item === 'string') {
                          if (item.trim()) cardPhones.push({ label: idx === 0 ? 'موبایل' : 'شماره ۲', number: item });
                        } else if (item && item.number) {
                          cardPhones.push({ label: item.label || 'تماس', number: item.number });
                        }
                      });
                    } else if (p.phone) {
                      cardPhones.push({ label: 'موبایل', number: p.phone });
                    }

                    return (
                      <tr key={p.id} className="hover:bg-slate-50 dark:hover:bg-[#202020] transition-colors">
                        {/* Colleague Name & Avatar */}
                        <td className="py-3.5 px-4">
                          <div className="flex items-center gap-3">
                            <div className="w-10 h-10 rounded-xl bg-slate-100 dark:bg-[#222] border border-emerald-500 dark:border-[#1DB954] overflow-hidden flex items-center justify-center flex-shrink-0 text-slate-800 dark:text-white font-bold text-sm relative">
                              <span>{(p.name || 'U').trim().charAt(0).toUpperCase()}</span>
                              {getAvatarUrl(p.profile_image || p.avatar, p.name) ? (
                                <img
                                  key={getAvatarUrl(p.profile_image || p.avatar, p.name)}
                                  src={getAvatarUrl(p.profile_image || p.avatar, p.name)}
                                  alt={p.name}
                                  className="absolute inset-0 w-full h-full object-cover z-10 block"
                                  onError={(e) => {
                                    e.currentTarget.style.display = 'none';
                                  }}
                                />
                              ) : null}
                            </div>
                            <div className="truncate">
                              <div className="font-bold text-sm text-slate-900 dark:text-white flex items-center gap-1.5">
                                <span>{p.name}</span>
                                {p.role === 'admin' && (
                                  <Shield className="w-3.5 h-3.5 text-amber-500 dark:text-amber-400 flex-shrink-0" />
                                )}
                              </div>
                              {p.username && (
                                <div className="text-[11px] font-mono text-emerald-700 dark:text-[#1DB954]" dir="ltr">
                                  @{p.username}
                                </div>
                              )}
                            </div>
                          </div>
                        </td>

                        {/* Role & Tenant */}
                        <td className="py-3.5 px-4 whitespace-nowrap">
                          <div className="flex flex-col gap-1 items-start">
                            <div className="flex items-center gap-1.5 flex-wrap">
                              <span
                                className={`inline-flex items-center gap-1 px-2.5 py-0.5 rounded-md text-[10px] font-bold border ${roleCfg.badgeClass}`}
                              >
                                <RoleIcon className="w-3 h-3" />
                                <span>{roleCfg.label}</span>
                              </span>
                              {p.status === 'inactive' || p.active === false ? (
                                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[10px] font-bold bg-rose-500/15 text-rose-700 dark:text-rose-400 border border-rose-500/30">
                                  <EyeOff className="w-3 h-3" />
                                  <span>غیرفعال</span>
                                </span>
                              ) : (
                                <span className="inline-flex items-center gap-1 px-1.5 py-0.2 rounded-md text-[9px] font-medium bg-emerald-50 dark:bg-[#1a2e20]/60 text-emerald-700 dark:text-[#1DB954] border border-emerald-500/30 dark:border-[#1DB954]/30">
                                  <span>فعال</span>
                                </span>
                              )}
                              {isPersonnelNeverExpiring(p) && (
                                <span
                                  className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[10px] font-bold bg-teal-500/15 text-teal-700 dark:text-teal-300 border border-teal-500/30"
                                  title="پرونده‌های این همکار هیچ‌وقت منقضی نمی‌شوند"
                                >
                                  <ShieldCheck className="w-3 h-3" />
                                  <span>بدون انقضا</span>
                                </span>
                              )}
                            </div>
                            <span className="text-[11px] text-slate-500 dark:text-[#A7A7A7] flex items-center gap-1">
                              <Building2 className="w-3 h-3 text-emerald-600 dark:text-[#1DB954]" />
                              <span>{p.tenant_name || 'سازمان مرکزی'}</span>
                            </span>
                          </div>
                        </td>

                        {/* Contact Info */}
                        <td className="py-3.5 px-4">
                          <div className="space-y-1">
                            <div className="text-[11px] text-slate-600 dark:text-[#BBB] font-mono" dir="ltr">
                              {p.email}
                            </div>
                            {cardPhones.length > 0 && (
                              <div className="flex items-center gap-2 flex-wrap">
                                {cardPhones.slice(0, 2).map((ph, idx) => (
                                  <a
                                    key={idx}
                                    href={`tel:${ph.number}`}
                                    dir="ltr"
                                    className="font-mono text-[11px] text-slate-800 dark:text-white hover:text-emerald-600 dark:hover:text-[#1DB954] bg-slate-100 dark:bg-[#121212] px-2 py-0.5 rounded border border-slate-200 dark:border-[#2c2c2c] transition-colors"
                                  >
                                    {ph.number}
                                  </a>
                                ))}
                              </div>
                            )}
                          </div>
                        </td>

                        {/* Customer Stats */}
                        <td className="py-3.5 px-4 whitespace-nowrap">
                          <div className="flex items-center gap-3 text-xs font-mono">
                            <div className="bg-slate-50 dark:bg-[#121212] px-2.5 py-1 rounded-lg border border-slate-200 dark:border-[#2a2a2a]">
                              <span className="text-[10px] text-slate-500 dark:text-[#888]">فعال: </span>
                              <span className="text-slate-900 dark:text-white font-bold">{toPersianDigits(assignedCusts.length)}</span>
                            </div>
                            <div className="bg-slate-50 dark:bg-[#121212] px-2.5 py-1 rounded-lg border border-slate-200 dark:border-[#2a2a2a]">
                              <span className="text-[10px] text-slate-500 dark:text-[#888]">قرارداد: </span>
                              <span className="text-emerald-700 dark:text-[#1DB954] font-bold">{toPersianDigits(wonCusts.length)}</span>
                            </div>
                          </div>
                        </td>

                        {/* Family / Permissions */}
                        <td className="py-3.5 px-4 whitespace-nowrap">
                          {(p.family_contacts && p.family_contacts.length > 0) || p.emergency_contact_phone ? (
                            <button
                              type="button"
                              onClick={() => setViewingFamilyModalPersonnel(p)}
                              className="px-2.5 py-1 rounded-lg bg-rose-500/10 hover:bg-rose-500/20 text-rose-700 dark:text-rose-300 border border-rose-500/25 text-xs font-semibold flex items-center gap-1.5 transition-colors"
                            >
                              <HeartHandshake className="w-3.5 h-3.5 text-rose-600 dark:text-rose-400" />
                              <span>تماس خانواده ({toPersianDigits(p.family_contacts?.length || 1)})</span>
                            </button>
                          ) : (
                            <button
                              type="button"
                              onClick={() => openEditColleague(p)}
                              className="px-2.5 py-1 rounded-lg bg-slate-50 dark:bg-[#141414] hover:bg-slate-100 dark:hover:bg-[#202020] text-slate-500 dark:text-[#777] border border-dashed border-slate-300 dark:border-[#2c2c2c] text-xs transition-colors"
                            >
                              + شماره خانواده
                            </button>
                          )}
                        </td>

                        {/* Actions */}
                        <td className="py-3.5 px-4 text-left whitespace-nowrap">
                          <div className="flex items-center gap-1.5 justify-end">
                            {onImpersonateColleague &&
                              String(p.id) !== String(currentPersonnel?.id || '') &&
                              p.status !== 'inactive' &&
                              p.active !== false &&
                              (isSuperAdminProp || !isSuperAdminUser(p)) && (
                                <button
                                  type="button"
                                  disabled={impersonatingColleagueId !== null}
                                  onClick={async () => {
                                    setImpersonatingColleagueId(String(p.id));
                                    try {
                                      await onImpersonateColleague(p);
                                    } finally {
                                      setImpersonatingColleagueId(null);
                                    }
                                  }}
                                  className="px-2.5 py-1.5 rounded-lg bg-amber-500/15 hover:bg-amber-500/25 text-amber-700 dark:text-amber-300 border border-amber-500/30 text-[11px] font-bold flex items-center gap-1 transition-colors cursor-pointer disabled:opacity-50"
                                  title={`ورود به پنل همکار «${p.name}»`}
                                >
                                  {impersonatingColleagueId === String(p.id) ? (
                                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                                  ) : (
                                    <LogIn className="w-3.5 h-3.5" />
                                  )}
                                  <span>ورود به پنل</span>
                                </button>
                              )}
                            <button
                              onClick={() => openEditColleague(p)}
                              className="p-1.5 rounded-lg bg-slate-100 hover:bg-slate-200 dark:bg-[#222] dark:hover:bg-[#333] text-slate-600 dark:text-[#A7A7A7] hover:text-slate-900 dark:hover:text-white transition-colors"
                              title="ویرایش مشخصات و دسترسی‌ها"
                            >
                              <Edit2 className="w-3.5 h-3.5 text-emerald-600 dark:text-[#1DB954]" />
                            </button>
                            <button
                              onClick={async () => {
                                if (confirm(`آیا از حذف همکار «${p.name}» اطمینان دارید؟`)) {
                                  try {
                                    await onDeletePersonnel(p.id);
                                    showToast(`همکار «${p.name}» با موفقیت حذف شد.`);
                                  } catch (err: any) {
                                    showToast(err?.message || 'خطا در حذف همکار از پایگاه داده', 'error');
                                  }
                                }
                              }}
                              className="p-1.5 rounded-lg bg-rose-500/10 text-rose-600 dark:text-rose-400 hover:bg-rose-500/20 transition-colors"
                              title="حذف همکار"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>

          {/* CARD GRID VIEW (Visible on mobile, or when colleagueViewMode === 'grid' on desktop) */}
          <div className={`${colleagueViewMode === 'list' ? 'block md:hidden' : 'block'} grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4`}>
              {filteredPersonnel.map((p) => {
                const assignedCusts = customers.filter((c) => matchPersonnelToCustomer(c, p));
                const wonCusts = assignedCusts.filter((c) => {
                  const st = String(c.status || '');
                  return st === 'قرارداد' || st === 'قرارداد / فاکتور' || st === 'قرارداد/فاکتور' || st === 'فاکتور';
                });
                const roleCfg = PERSONNEL_ROLE_CONFIG[p.role as PersonnelRole] || {
                  label: p.role,
                  badgeClass: 'bg-zinc-500/15 text-zinc-700 dark:text-zinc-300 border-zinc-500/30',
                  icon: UserCheck,
                };
                const RoleIcon = roleCfg.icon;

                // Build phone list for display
                const cardPhones: Array<{ label: string; number: string }> = [];
                if (p.phones && Array.isArray(p.phones) && p.phones.length > 0) {
                  p.phones.forEach((item, idx) => {
                    if (typeof item === 'string') {
                      if (item.trim()) cardPhones.push({ label: idx === 0 ? 'موبایل اصلی' : 'شماره دیگر', number: item });
                    } else if (item && item.number) {
                      cardPhones.push({ label: item.label || 'شماره تماس', number: item.number });
                    }
                  });
                } else if (p.phone) {
                  cardPhones.push({ label: 'موبایل اصلی', number: p.phone });
                }

                const allowedCount = p.permissions?.allowed_menus?.length ?? (p.role === 'admin' ? 8 : 6);
                const scopeLabel =
                  p.permissions?.report_view_scope === 'all' || p.role === 'admin'
                    ? 'همه همکاران'
                    : p.permissions?.report_view_scope === 'specific_personnel'
                    ? `${toPersianDigits(p.permissions?.visible_report_personnel_ids?.length || 0)} همکار منتخب`
                    : 'فقط گزارش خود';

                return (
                  <div
                    key={p.id}
                    className="bg-white dark:bg-[#181818] border border-slate-200 dark:border-[#282828] hover:border-slate-300 dark:hover:border-[#383838] rounded-2xl p-4 sm:p-5 space-y-4 transition-all shadow-sm hover:shadow-md dark:shadow-md dark:hover:shadow-xl"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="flex items-center gap-3 min-w-0">
                        <div className="w-12 h-12 rounded-2xl bg-slate-100 dark:bg-[#222] border-2 border-emerald-500 dark:border-[#1DB954] overflow-hidden flex items-center justify-center flex-shrink-0 shadow-md text-slate-800 dark:text-white font-bold text-base relative">
                          <span>{(p.name || 'U').trim().charAt(0).toUpperCase()}</span>
                          {getAvatarUrl(p.profile_image || p.avatar, p.name) ? (
                            <img
                              key={getAvatarUrl(p.profile_image || p.avatar, p.name)}
                              src={getAvatarUrl(p.profile_image || p.avatar, p.name)}
                              alt={p.name}
                              className="absolute inset-0 w-full h-full object-cover z-10 block"
                              onError={(e) => {
                                e.currentTarget.style.display = 'none';
                              }}
                            />
                          ) : null}
                        </div>
                        <div className="truncate">
                          <div className="font-bold text-sm text-slate-900 dark:text-white truncate flex items-center gap-1.5">
                            <span>{p.name}</span>
                            {p.role === 'admin' && (
                              <Shield className="w-3.5 h-3.5 text-amber-500 dark:text-amber-400 flex-shrink-0" />
                            )}
                          </div>
                          <div className="mt-1 flex items-center gap-1.5 flex-wrap">
                            <span
                              className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[10px] font-bold border ${roleCfg.badgeClass}`}
                            >
                              <RoleIcon className="w-3 h-3" />
                              <span>{roleCfg.label}</span>
                            </span>
                            {p.status === 'inactive' || p.active === false ? (
                              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[10px] font-bold bg-rose-500/15 text-rose-700 dark:text-rose-400 border border-rose-500/30">
                                <EyeOff className="w-3 h-3" />
                                <span>غیرفعال</span>
                              </span>
                            ) : (
                              <span className="inline-flex items-center gap-1 px-1.5 py-0.2 rounded-md text-[9px] font-medium bg-emerald-50 dark:bg-[#1a2e20]/60 text-emerald-700 dark:text-[#1DB954] border border-emerald-500/30 dark:border-[#1DB954]/30">
                                <span>فعال</span>
                              </span>
                            )}
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[10px] font-medium bg-slate-100 dark:bg-[#121212] border border-slate-200 dark:border-[#2c2c2c] text-slate-600 dark:text-[#A7A7A7]">
                              <Building2 className="w-3 h-3 text-emerald-600 dark:text-[#1DB954]" />
                              <span>{p.tenant_name || 'سازمان مرکزی'}</span>
                            </span>
                          </div>
                        </div>
                      </div>

                      <div className="flex items-center gap-1">
                        {onImpersonateColleague &&
                          String(p.id) !== String(currentPersonnel?.id || '') &&
                          p.status !== 'inactive' &&
                          p.active !== false &&
                          (isSuperAdminProp || !isSuperAdminUser(p)) && (
                            <button
                              type="button"
                              disabled={impersonatingColleagueId !== null}
                              onClick={async () => {
                                setImpersonatingColleagueId(String(p.id));
                                try {
                                  await onImpersonateColleague(p);
                                } finally {
                                  setImpersonatingColleagueId(null);
                                }
                              }}
                              className="p-1.5 rounded-lg bg-amber-500/15 hover:bg-amber-500/25 text-amber-700 dark:text-amber-300 border border-amber-500/30 transition-colors cursor-pointer disabled:opacity-50"
                              title={`ورود به پنل همکار «${p.name}»`}
                            >
                              {impersonatingColleagueId === String(p.id) ? (
                                <Loader2 className="w-3.5 h-3.5 animate-spin" />
                              ) : (
                                <LogIn className="w-3.5 h-3.5" />
                              )}
                            </button>
                          )}
                        <button
                          onClick={() => openEditColleague(p)}
                          className="p-1.5 rounded-lg bg-slate-100 hover:bg-slate-200 dark:bg-[#222] dark:hover:bg-[#333] text-slate-600 dark:text-[#A7A7A7] hover:text-slate-900 dark:hover:text-white transition-colors"
                          title="ویرایش مشخصات و دسترسی‌ها"
                        >
                          <Edit2 className="w-3.5 h-3.5 text-emerald-600 dark:text-[#1DB954]" />
                        </button>
                        <button
                          onClick={async () => {
                            if (confirm(`آیا از حذف همکار «${p.name}» اطمینان دارید؟`)) {
                              await onDeletePersonnel(p.id);
                              showToast(`همکار «${p.name}» با موفقیت حذف شد.`);
                            }
                          }}
                          className="p-1.5 rounded-lg bg-rose-500/10 text-rose-600 dark:text-rose-400 hover:bg-rose-500/20 transition-colors"
                          title="حذف همکار"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>

                    {/* Contact info & multiple phone numbers */}
                    <div className="space-y-2 text-xs border-t border-slate-100 dark:border-[#242424] pt-3">
                      <div className="flex items-center justify-between text-xs text-slate-500 dark:text-[#999]">
                        <div className="flex items-center gap-2 truncate">
                          <Mail className="w-3.5 h-3.5 text-slate-400 dark:text-[#666] flex-shrink-0" />
                          <span className="font-mono text-[11px] truncate" dir="ltr">
                            {p.email}
                          </span>
                        </div>
                        {p.username && (
                          <span className="font-mono text-[10px] text-emerald-700 dark:text-[#1DB954] bg-emerald-500/10 dark:bg-[#1DB954]/10 px-1.5 py-0.5 rounded" dir="ltr">
                            @{p.username}
                          </span>
                        )}
                      </div>

                      {/* Phones list */}
                      {cardPhones.length > 0 && (
                        <div className="space-y-1 pt-1">
                          {cardPhones.map((ph, phIdx) => (
                            <div
                              key={phIdx}
                              className="flex items-center justify-between text-xs bg-slate-50 dark:bg-[#121212] px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-[#222]"
                            >
                              <div className="flex items-center gap-2 min-w-0">
                                <Phone className="w-3 h-3 text-emerald-600 dark:text-[#1DB954] flex-shrink-0" />
                                <span className="text-[10px] text-slate-500 dark:text-[#888] truncate">{ph.label}:</span>
                                <a
                                  href={`tel:${ph.number}`}
                                  dir="ltr"
                                  className="font-mono text-[11px] text-slate-800 dark:text-white hover:text-emerald-600 dark:hover:text-[#1DB954] transition-colors"
                                >
                                  {ph.number}
                                </a>
                              </div>
                              <button
                                type="button"
                                onClick={() => {
                                  navigator.clipboard.writeText(ph.number);
                                  showToast(`شماره ${ph.number} در حافظه کپی شد.`, 'info');
                                }}
                                className="text-slate-400 hover:text-slate-800 dark:text-[#666] dark:hover:text-white p-1 rounded"
                                title="کپی شماره"
                              >
                                <Copy className="w-3 h-3" />
                              </button>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>

                    {/* Granular permissions overview badges */}
                    <div className="flex items-center flex-wrap gap-1.5 pt-2 border-t border-slate-100 dark:border-[#222] text-[10px]">
                      <span className="px-2 py-0.5 rounded-md bg-slate-50 dark:bg-[#121212] border border-slate-200 dark:border-[#262626] text-slate-700 dark:text-[#BBB] flex items-center gap-1">
                        <Layers className="w-3 h-3 text-emerald-600 dark:text-[#1DB954]" />
                        <span>{toPersianDigits(allowedCount)} منوی مجاز</span>
                      </span>
                      <span className="px-2 py-0.5 rounded-md bg-slate-50 dark:bg-[#121212] border border-slate-200 dark:border-[#262626] text-slate-700 dark:text-[#BBB] flex items-center gap-1">
                        <Eye className="w-3 h-3 text-blue-600 dark:text-blue-400" />
                        <span>دید گزارش: {scopeLabel}</span>
                      </span>
                      {isPersonnelNeverExpiring(p) && (
                        <span
                          className="px-2 py-0.5 rounded-md bg-teal-500/15 border border-teal-500/30 text-teal-700 dark:text-teal-300 font-bold flex items-center gap-1"
                          title="پرونده‌های این همکار هیچ‌وقت منقضی نمی‌شوند"
                        >
                          <ShieldCheck className="w-3 h-3" />
                          <span>بدون انقضا</span>
                        </span>
                      )}
                    </div>

                    {/* Family Contacts Quick Action */}
                    <div className="pt-2 border-t border-slate-100 dark:border-[#222]">
                      {(p.family_contacts && p.family_contacts.length > 0) || p.emergency_contact_phone ? (
                        <button
                          type="button"
                          onClick={() => setViewingFamilyModalPersonnel(p)}
                          className="w-full py-1.5 px-2.5 rounded-xl bg-rose-500/10 hover:bg-rose-500/20 text-rose-700 dark:text-rose-300 border border-rose-500/25 text-[11px] font-semibold flex items-center justify-between transition-colors shadow-sm"
                        >
                          <span className="flex items-center gap-1.5">
                            <HeartHandshake className="w-3.5 h-3.5 text-rose-600 dark:text-rose-400" />
                            <span>اطلاعات تماس خانواده</span>
                          </span>
                          <span className="px-2 py-0.5 bg-rose-500/20 rounded-md text-[10px] font-bold text-rose-800 dark:text-rose-200">
                            {toPersianDigits(
                              p.family_contacts && p.family_contacts.length > 0
                                ? p.family_contacts.length
                                : 1
                            )}{' '}
                            عضو
                          </span>
                        </button>
                      ) : (
                        <button
                          type="button"
                          onClick={() => openEditColleague(p)}
                          className="w-full py-1.5 px-2.5 rounded-xl bg-slate-50 dark:bg-[#141414] hover:bg-slate-100 dark:hover:bg-[#202020] text-slate-500 dark:text-[#777] hover:text-slate-700 dark:hover:text-[#B3B3B3] border border-dashed border-slate-300 dark:border-[#2c2c2c] text-[11px] flex items-center justify-center gap-1.5 transition-colors"
                        >
                          <HeartHandshake className="w-3.5 h-3.5 text-slate-400 dark:text-[#666]" />
                          <span>ثبت شماره تماس خانواده همکار</span>
                        </button>
                      )}
                    </div>

                    {/* Stats snippet */}
                    <div className="grid grid-cols-2 gap-2 text-xs font-mono bg-slate-50 dark:bg-[#121212] p-2.5 rounded-xl border border-slate-200 dark:border-[#222]">
                      <div>
                        <div className="text-[10px] text-slate-500 dark:text-[#777] font-sans">پرونده‌های فعال</div>
                        <div className="text-slate-900 dark:text-white font-bold mt-0.5">
                          {toPersianDigits(assignedCusts.length)} مشتری
                        </div>
                      </div>
                      <div>
                        <div className="text-[10px] text-slate-500 dark:text-[#777] font-sans">قرارداد نهایی</div>
                        <div className="text-emerald-700 dark:text-[#1DB954] font-bold mt-0.5">
                          {toPersianDigits(wonCusts.length)} فقره
                        </div>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
        </div>
      )}

      {/* ------------------------------------------------------------- */}
      {/* 4. TAB CONTENT 3: Extend Ownership (تمدید مالکیت مشتریان)     */}
      {/* ------------------------------------------------------------- */}
      {activeSubTab === 'extend_ownership' && (
        <div className="bg-white dark:bg-[#181818] border border-slate-200 dark:border-[#282828] rounded-2xl p-5 sm:p-6 space-y-6 shadow-sm dark:shadow-none">
          {/* Quick Global Reset Banner / Tool */}
          <div className="bg-gradient-to-r from-emerald-50 via-white to-slate-50 dark:from-[#1c2e22] dark:via-[#16221a] dark:to-[#181818] border border-emerald-500/30 dark:border-[#1DB954]/40 rounded-2xl p-4 sm:p-5 shadow-sm dark:shadow-lg space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-xl bg-emerald-500/15 dark:bg-[#1DB954]/20 border border-emerald-500/30 dark:border-[#1DB954]/30 flex items-center justify-center shrink-0">
                  <CalendarDays className="w-5 h-5 text-emerald-600 dark:text-[#1DB954]" />
                </div>
                <div>
                  <h4 className="text-sm font-bold text-slate-900 dark:text-white flex items-center gap-2 flex-wrap">
                    <span>تنظیم سراسری مهلت مالکیت (ریست روزهای باقیمانده به عدد دلخواه)</span>
                    <span className="text-[10px] bg-emerald-500/15 dark:bg-[#1DB954]/20 text-emerald-700 dark:text-[#1DB954] px-2 py-0.5 rounded-full font-mono border border-emerald-500/30 dark:border-[#1DB954]/30">
                      اقدام دسته‌جمعی
                    </span>
                  </h4>
                  <p className="text-xs text-slate-600 dark:text-[#a0a0a0] mt-0.5">
                    تغییر یکپارچه روزهای باقیمانده مالکیت به عدد دلخواه شما (مثلاً ۳۰ روز یا هر مقدار دیگر) از تاریخ امروز
                  </p>
                </div>
              </div>

              {/* Action Button */}
              <button
                type="button"
                onClick={handleApplyGlobalExtend}
                disabled={isSubmittingGlobalExtend}
                className="self-stretch sm:self-auto px-5 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 dark:bg-[#1DB954] dark:hover:bg-[#1ed760] disabled:opacity-50 text-white dark:text-black font-extrabold text-xs shadow-md transition-all flex items-center justify-center gap-2 shrink-0 cursor-pointer"
              >
                {isSubmittingGlobalExtend ? (
                  <div className="w-4 h-4 border-2 border-white dark:border-black border-t-transparent rounded-full animate-spin" />
                ) : (
                  <Sparkles className="w-4 h-4 fill-white stroke-white dark:fill-black dark:stroke-black" />
                )}
                <span>
                  {isSubmittingGlobalExtend
                    ? 'در حال اعمال...'
                    : `اعمال ${toPersianDigits(customExtendDays)} روز مهلت به ${
                        globalExtendScope === 'all'
                          ? `همه مشتریان (${toPersianDigits(dashboardSummary?.total_customers ?? (extendTotalCount || (customers?.length || 0)))})`
                          : globalExtendScope === 'marketer'
                          ? 'مشتریان بازاریاب انتخابی'
                          : `${toPersianDigits(selectedExtendCustomerIds.length)} پرونده انتخابی`
                      }`}
                </span>
              </button>
            </div>

            {/* Scope Selection & Days Input Grid */}
            <div className="grid grid-cols-1 md:grid-cols-12 gap-3 pt-2 border-t border-emerald-500/20 dark:border-[#1DB954]/20">
              {/* Scope Selector (7 cols) */}
              <div className="md:col-span-7 space-y-2">
                <span className="text-[11px] font-semibold text-slate-600 dark:text-[#B3B3B3] block">
                  دامنه اعمال تغییرات:
                </span>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                  <button
                    type="button"
                    onClick={() => setGlobalExtendScope('all')}
                    className={`px-3 py-2 rounded-xl text-xs font-medium border text-center transition-all ${
                      globalExtendScope === 'all'
                        ? 'bg-emerald-500/15 dark:bg-[#1DB954]/20 border-emerald-500 dark:border-[#1DB954] text-slate-900 dark:text-white shadow-sm'
                        : 'bg-white dark:bg-[#121212] border-slate-200 dark:border-[#2c2c2c] text-slate-600 dark:text-[#888] hover:text-slate-900 dark:hover:text-white'
                    }`}
                  >
                    <div>همه مشتریان</div>
                    <div className="text-[10px] text-slate-500 dark:text-[#777] mt-0.5 font-mono">
                      {toPersianDigits(dashboardSummary?.total_customers ?? (extendTotalCount || (customers?.length || 0)))} پرونده
                    </div>
                  </button>

                  <button
                    type="button"
                    onClick={() => setGlobalExtendScope('marketer')}
                    className={`px-3 py-2 rounded-xl text-xs font-medium border text-center transition-all ${
                      globalExtendScope === 'marketer'
                        ? 'bg-emerald-500/15 dark:bg-[#1DB954]/20 border-emerald-500 dark:border-[#1DB954] text-slate-900 dark:text-white shadow-sm'
                        : 'bg-white dark:bg-[#121212] border-slate-200 dark:border-[#2c2c2c] text-slate-600 dark:text-[#888] hover:text-slate-900 dark:hover:text-white'
                    }`}
                  >
                    <div>مشتریان یک بازاریاب</div>
                    <div className="text-[10px] text-slate-500 dark:text-[#777] mt-0.5">تفکیک بازاریاب</div>
                  </button>

                  <button
                    type="button"
                    onClick={() => setGlobalExtendScope('selected')}
                    className={`px-3 py-2 rounded-xl text-xs font-medium border text-center transition-all ${
                      globalExtendScope === 'selected'
                        ? 'bg-emerald-500/15 dark:bg-[#1DB954]/20 border-emerald-500 dark:border-[#1DB954] text-slate-900 dark:text-white shadow-sm'
                        : 'bg-white dark:bg-[#121212] border-slate-200 dark:border-[#2c2c2c] text-slate-600 dark:text-[#888] hover:text-slate-900 dark:hover:text-white'
                    }`}
                  >
                    <div>انتخاب‌شده‌های لیست</div>
                    <div className="text-[10px] text-slate-500 dark:text-[#777] mt-0.5 font-mono">
                      {toPersianDigits(selectedExtendCustomerIds.length)} پرونده
                    </div>
                  </button>
                </div>

                {/* Sub-selector if marketer is chosen */}
                {globalExtendScope === 'marketer' && (
                  <div className="pt-1">
                    <select
                      value={globalExtendMarketerId}
                      onChange={(e) => setGlobalExtendMarketerId(e.target.value)}
                      className="w-full h-9 px-3 bg-white dark:bg-[#121212] rounded-xl text-xs text-slate-900 dark:text-white border border-emerald-500/50 dark:border-[#1DB954]/50 focus:outline-none"
                    >
                      <option value="">-- انتخاب بازاریاب مسئول --</option>
                      {personnelList.filter((p) => isPersonnelActive(p)).map((p) => (
                        <option key={p.id} value={p.id}>
                          {p.name}
                        </option>
                      ))}
                    </select>
                  </div>
                )}
              </div>

              {/* Number of Days Input (5 cols) */}
              <div className="md:col-span-5 space-y-2">
                <span className="text-[11px] font-semibold text-slate-600 dark:text-[#B3B3B3] block">
                  تعداد روزهای مهلت از امروز (عدد دلخواه):
                </span>
                <div className="flex items-center gap-2">
                  <div className="relative flex-1">
                    <input
                      type="text"
                      inputMode="numeric"
                      pattern="[0-9]*"
                      dir="ltr"
                      value={customExtendDays === 0 ? '' : String(customExtendDays)}
                      placeholder="30"
                      onChange={(e) => {
                        const d = sanitizeDigits(e.target.value);
                        setCustomExtendDays(d ? Math.min(3650, parseInt(d, 10)) : 0);
                      }}
                      onFocus={(e) => handleNumericFocus(e, () => setCustomExtendDays(0))}
                      className="w-full h-10 px-3 pr-4 pl-12 bg-white dark:bg-[#121212] rounded-xl text-sm font-mono tabular-nums font-bold text-slate-900 dark:text-white border border-slate-200 dark:border-[#333] focus:border-emerald-500 dark:focus:border-[#1DB954] focus:outline-none"
                    />
                    <span className="absolute left-3 top-1/2 -translate-y-1/2 text-xs text-slate-500 dark:text-[#888]">
                      روز
                    </span>
                  </div>
                </div>

                {/* Quick select presets */}
                <div className="flex items-center gap-1.5 flex-wrap">
                  <span className="text-[10px] text-slate-500 dark:text-[#666]">پیش‌فرض‌ها:</span>
                  {[
                    { days: 15, label: '۱۵ روز' },
                    { days: 30, label: '۳۰ روز (۱ ماه)' },
                    { days: 45, label: '۴۵ روز' },
                    { days: 60, label: '۶۰ روز (۲ ماه)' },
                    { days: 90, label: '۹۰ روز (۳ ماه)' },
                  ].map((preset) => (
                    <button
                      key={preset.days}
                      type="button"
                      onClick={() => setCustomExtendDays(preset.days)}
                      className={`text-[11px] px-2 py-0.5 rounded-lg border transition-all ${
                        customExtendDays === preset.days
                          ? 'bg-emerald-600 dark:bg-[#1DB954] text-white dark:text-black font-bold border-emerald-600 dark:border-[#1DB954]'
                          : 'bg-white dark:bg-[#121212] text-slate-600 dark:text-[#888] hover:text-slate-900 dark:hover:text-white border-slate-200 dark:border-[#2b2b2b]'
                      }`}
                    >
                      {preset.label}
                    </button>
                  ))}
                </div>
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-200 dark:border-[#282828] pb-4">
            <div className="flex items-center gap-2">
              <Clock className="w-5 h-5 text-emerald-600 dark:text-[#1DB954]" />
              <div>
                <h3 className="text-base font-bold text-slate-900 dark:text-white">تمدید مهلت مالکیت پرونده‌های مشتریان</h3>
                <p className="text-xs text-slate-500 dark:text-[#888]">
                  انتخاب پرونده‌های در آستانه انقضا و تمدید مهلت پیگیری بازاریاب مسئول
                </p>
              </div>
            </div>

            {/* Bulk Action Controls */}
            <div className="flex items-center gap-2 flex-wrap">
              <span className="text-xs text-slate-600 dark:text-[#A7A7A7]">مدت تمدید:</span>
              <select
                value={extendDaysCount}
                onChange={(e) => setExtendDaysCount(Number(e.target.value))}
                className="h-9 px-3 bg-slate-50 dark:bg-[#121212] rounded-xl text-xs text-slate-900 dark:text-white border border-slate-200 dark:border-[#333] focus:border-emerald-500 dark:focus:border-[#1DB954]"
              >
                <option value={3}>۳ روز</option>
                <option value={7}>۷ روز (یک هفته)</option>
                <option value={14}>۱۴ روز (دو هفته)</option>
                <option value={30}>۳۰ روز (یک ماه)</option>
              </select>

              <button
                onClick={handleConfirmExtendOwnership}
                disabled={isSubmittingExtend || selectedExtendCustomerIds.length === 0}
                className="px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 dark:bg-[#1DB954] dark:hover:bg-[#1ed760] disabled:opacity-40 disabled:hover:bg-emerald-600 dark:disabled:hover:bg-[#1DB954] text-white dark:text-black font-extrabold text-xs shadow-md transition-all flex items-center gap-1.5"
              >
                {isSubmittingExtend ? (
                  <div className="w-4 h-4 border-2 border-white dark:border-black border-t-transparent rounded-full animate-spin" />
                ) : (
                  <Clock className="w-4 h-4 stroke-[2.5]" />
                )}
                <span>تمدید {toPersianDigits(selectedExtendCustomerIds.length)} پرونده</span>
              </button>
            </div>
          </div>

          {/* Filters Bar */}
          <div className="flex flex-wrap items-center justify-between gap-3 bg-slate-50 dark:bg-[#121212] p-3 rounded-xl border border-slate-200 dark:border-[#242424]">
            <div className="flex items-center gap-3 flex-1 min-w-[200px]">
              <div className="relative flex-1">
                <Search className="w-4 h-4 text-slate-400 dark:text-[#888] absolute right-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={extendSearch}
                  onChange={(e) => setExtendSearch(e.target.value)}
                  placeholder="جستجو در نام شرکت یا مدیریت..."
                  className="w-full h-8 pr-9 pl-3 bg-white dark:bg-[#181818] rounded-lg text-xs text-slate-900 dark:text-white border border-slate-200 dark:border-[#2c2c2c] focus:border-emerald-500 dark:focus:border-[#1DB954] focus:outline-none"
                />
              </div>

              <select
                value={extendMarketerFilter}
                onChange={(e) => setExtendMarketerFilter(e.target.value)}
                className="h-8 px-2.5 bg-white dark:bg-[#181818] rounded-lg text-xs text-slate-900 dark:text-white border border-slate-200 dark:border-[#2c2c2c]"
              >
                <option value="all">همه بازاریابان</option>
                {personnelList.filter((p) => isPersonnelActive(p)).map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
              </select>
            </div>

            <button
              onClick={handleSelectAllExtend}
              className="text-xs text-emerald-700 dark:text-[#1DB954] hover:underline font-semibold"
            >
              {selectedExtendCustomerIds.length === extendCustomers.length && extendCustomers.length > 0
                ? 'لغو انتخاب همه'
                : 'انتخاب همه پرونده‌های این صفحه'}
            </button>
          </div>

          {/* Customers Table */}
          <div className="space-y-2">
            {isLoadingExtend ? (
              <div className="p-12 text-center text-xs text-slate-500 dark:text-[#888] flex flex-col items-center justify-center gap-3">
                <Loader2 className="w-6 h-6 animate-spin text-emerald-600 dark:text-[#1DB954]" />
                <span>در حال دریافت لیست پرونده‌ها از پایگاه داده...</span>
              </div>
            ) : extendCustomers.length === 0 ? (
              <div className="p-8 text-center text-xs text-slate-500 dark:text-[#888]">
                هیچ پرونده‌ای منطبق با فیلتر یافت نشد.
              </div>
            ) : (
              extendCustomers.map((c) => {
                const isSelected = selectedExtendCustomerIds.includes(c.id);
                const statusTheme = getStatusTheme(c.status);
                const timeRem = formatTimeRemaining(c.assignment_deadline);

                return (
                  <div
                    key={c.id}
                    onClick={() => handleToggleSelectExtend(c.id)}
                    className={`p-3.5 rounded-xl border flex items-center justify-between gap-3 transition-all cursor-pointer ${
                      isSelected
                        ? 'bg-emerald-50 dark:bg-[#1DB954]/10 border-emerald-500/60 dark:border-[#1DB954]/60'
                        : 'bg-slate-50 dark:bg-[#121212] border-slate-200 dark:border-[#242424] hover:border-slate-300 dark:hover:border-[#383838]'
                    }`}
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <input
                        type="checkbox"
                        checked={isSelected}
                        onChange={() => {}}
                        className="w-4 h-4 rounded text-emerald-600 dark:text-[#1DB954] accent-emerald-600 dark:accent-[#1DB954] cursor-pointer"
                      />
                      <div className="min-w-0">
                        <div className="font-bold text-xs text-slate-900 dark:text-white truncate flex items-center gap-2">
                          <span>{c.company_name}</span>
                          <span
                            className={`text-[10px] px-2 py-0.2 rounded-full border ${statusTheme.bg} ${statusTheme.color}`}
                          >
                            {c.status}
                          </span>
                        </div>
                        <div className="text-[11px] text-slate-500 dark:text-[#888] truncate mt-0.5">
                          مدیریت: {c.manager_name || 'نامشخص'} • بازاریاب مسئول: {c.assigned_marketer_name}
                        </div>
                      </div>
                    </div>

                    <div className="flex items-center gap-3 flex-shrink-0 font-mono text-xs">
                      {isCustomerNeverExpiring(c, personnelList, currentPersonnel) ? (
                        <span className="text-[11px] px-2 py-0.5 rounded-md bg-teal-500/15 text-teal-700 dark:text-teal-300 border border-teal-500/30 font-sans font-bold">
                          بدون انقضا
                        </span>
                      ) : (
                        <span className={`text-[11px] px-2 py-0.5 rounded-md ${timeRem.badgeClass}`}>
                          {timeRem.text}
                        </span>
                      )}
                    </div>
                  </div>
                );
              })
            )}
          </div>

          {/* Pagination Controls */}
          <PaginationControl
            currentPage={extendCurrentPage}
            totalPages={extendTotalPages}
            totalCount={extendTotalCount}
            pageSize={extendPageSize}
            displayedCount={extendCustomers.length}
            isLoading={isLoadingExtend}
            onPageChange={(p) => setExtendCurrentPage(p)}
            label="پرونده مشتری"
          />
        </div>
      )}

      {/* ------------------------------------------------------------- */}
      {/* 5. TAB CONTENT 4: Switch Ownership (سوئیچ و واگذاری پرونده‌ها) */}
      {/* ------------------------------------------------------------- */}
      {activeSubTab === 'switch_ownership' && (
        <div className="bg-white dark:bg-[#181818] border border-slate-200 dark:border-[#282828] rounded-2xl p-5 sm:p-6 space-y-6 shadow-sm dark:shadow-none">
          <div className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-200 dark:border-[#282828] pb-4">
            <div className="flex items-center gap-2">
              <ArrowLeftRight className="w-5 h-5 text-blue-600 dark:text-blue-400" />
              <div>
                <h3 className="text-base font-bold text-slate-900 dark:text-white">سوئیچ و واگذاری مالکیت پرونده‌ها</h3>
                <p className="text-xs text-slate-500 dark:text-[#888]">
                  انتقال تکی یا گروهی پرونده‌ها از یک همکار به همکار دیگر همراه با تعیین مهلت جدید
                </p>
              </div>
            </div>

            {/* Target Colleague Selector & Submit Button */}
            <div className="flex items-center gap-2 flex-wrap">
              <span className="text-xs text-slate-600 dark:text-[#A7A7A7]">انتقال به همکار:</span>
              <select
                value={targetMarketerId}
                onChange={(e) => setTargetMarketerId(e.target.value)}
                className="h-9 px-3 bg-slate-50 dark:bg-[#121212] rounded-xl text-xs text-slate-900 dark:text-white border border-slate-200 dark:border-[#333] focus:border-blue-500"
              >
                <option value="">-- انتخاب همکار مقصد --</option>
                {personnelList.filter((p) => isPersonnelActive(p)).map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name} ({p.role === 'admin' ? 'مدیر' : 'بازاریاب'})
                  </option>
                ))}
              </select>

              <select
                value={switchDurationDays}
                onChange={(e) => setSwitchDurationDays(Number(e.target.value))}
                className="h-9 px-3 bg-slate-50 dark:bg-[#121212] rounded-xl text-xs text-slate-900 dark:text-white border border-slate-200 dark:border-[#333] focus:border-blue-500"
              >
                <option value={3}>مهلت ۳ روز</option>
                <option value={7}>مهلت ۷ روز</option>
                <option value={14}>مهلت ۱۴ روز</option>
                <option value={30}>مهلت ۳۰ روز</option>
              </select>

              <button
                onClick={handleConfirmSwitchOwnership}
                disabled={isSubmittingSwitch || selectedSwitchCustomerIds.length === 0 || !targetMarketerId}
                className="px-4 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 dark:bg-blue-500 dark:hover:bg-blue-400 disabled:opacity-40 disabled:hover:bg-blue-600 dark:disabled:hover:bg-blue-500 text-white dark:text-black font-extrabold text-xs shadow-md transition-all flex items-center gap-1.5"
              >
                {isSubmittingSwitch ? (
                  <div className="w-4 h-4 border-2 border-white dark:border-black border-t-transparent rounded-full animate-spin" />
                ) : (
                  <ArrowLeftRight className="w-4 h-4 stroke-[2.5]" />
                )}
                <span>واگذاری {toPersianDigits(selectedSwitchCustomerIds.length)} پرونده</span>
              </button>
            </div>
          </div>

          {/* Filters Bar */}
          <div className="flex flex-wrap items-center justify-between gap-3 bg-slate-50 dark:bg-[#121212] p-3 rounded-xl border border-slate-200 dark:border-[#242424]">
            <div className="flex items-center gap-3 flex-1 min-w-[200px]">
              <div className="relative flex-1">
                <Search className="w-4 h-4 text-slate-400 dark:text-[#888] absolute right-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={switchSearch}
                  onChange={(e) => setSwitchSearch(e.target.value)}
                  placeholder="جستجو در نام شرکت یا مدیریت..."
                  className="w-full h-8 pr-9 pl-3 bg-white dark:bg-[#181818] rounded-lg text-xs text-slate-900 dark:text-white border border-slate-200 dark:border-[#2c2c2c] focus:border-blue-500 focus:outline-none"
                />
              </div>

              <select
                value={sourceMarketerId}
                onChange={(e) => setSourceMarketerId(e.target.value)}
                className="h-8 px-2.5 bg-white dark:bg-[#181818] rounded-lg text-xs text-slate-900 dark:text-white border border-slate-200 dark:border-[#2c2c2c]"
              >
                <option value="all">همه بازاریابان مبدا</option>
                {personnelList.filter((p) => isPersonnelActive(p)).map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
              </select>
            </div>

            <button
              onClick={handleSelectAllSwitch}
              className="text-xs text-blue-600 dark:text-blue-400 hover:underline font-semibold"
            >
              {selectedSwitchCustomerIds.length === switchCustomers.length && switchCustomers.length > 0
                ? 'لغو انتخاب همه'
                : 'انتخاب همه پرونده‌های این صفحه'}
            </button>
          </div>

          {/* Customers List */}
          <div className="space-y-2">
            {isLoadingSwitch ? (
              <div className="p-12 text-center text-xs text-slate-500 dark:text-[#888] flex flex-col items-center justify-center gap-3">
                <Loader2 className="w-6 h-6 animate-spin text-blue-600 dark:text-blue-400" />
                <span>در حال دریافت لیست پرونده‌ها از پایگاه داده...</span>
              </div>
            ) : switchCustomers.length === 0 ? (
              <div className="p-8 text-center text-xs text-slate-500 dark:text-[#888]">
                هیچ پرونده‌ای برای واگذاری یافت نشد.
              </div>
            ) : (
              switchCustomers.map((c) => {
                const isSelected = selectedSwitchCustomerIds.includes(c.id);
                const statusTheme = getStatusTheme(c.status);
                const timeRem = formatTimeRemaining(c.assignment_deadline);

                return (
                  <div
                    key={c.id}
                    onClick={() => handleToggleSelectSwitch(c.id)}
                    className={`p-3.5 rounded-xl border flex items-center justify-between gap-3 transition-all cursor-pointer ${
                      isSelected
                        ? 'bg-blue-50 dark:bg-blue-500/10 border-blue-500/60'
                        : 'bg-slate-50 dark:bg-[#121212] border-slate-200 dark:border-[#242424] hover:border-slate-300 dark:hover:border-[#383838]'
                    }`}
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <input
                        type="checkbox"
                        checked={isSelected}
                        onChange={() => {}}
                        className="w-4 h-4 rounded text-blue-600 dark:text-blue-500 accent-blue-600 dark:accent-blue-500 cursor-pointer"
                      />
                      <div className="min-w-0">
                        <div className="font-bold text-xs text-slate-900 dark:text-white truncate flex items-center gap-2">
                          <span>{c.company_name}</span>
                          <span
                            className={`text-[10px] px-2 py-0.2 rounded-full border ${statusTheme.bg} ${statusTheme.color}`}
                          >
                            {c.status}
                          </span>
                        </div>
                        <div className="text-[11px] text-slate-500 dark:text-[#888] truncate mt-0.5">
                          بازاریاب فعلی: <span className="text-slate-900 dark:text-white font-semibold">{c.assigned_marketer_name}</span> • شهر: {c.city || 'نامشخص'}
                        </div>
                      </div>
                    </div>

                    <div className="flex items-center gap-2.5 flex-shrink-0 font-mono text-xs">
                      {isCustomerNeverExpiring(c, personnelList, currentPersonnel) ? (
                        <span className="text-[11px] px-2 py-0.5 rounded-md bg-teal-500/15 text-teal-700 dark:text-teal-300 border border-teal-500/30 font-sans font-bold">
                          بدون انقضا
                        </span>
                      ) : (
                        <span className={`text-[11px] px-2 py-0.5 rounded-md ${timeRem.badgeClass}`}>
                          {timeRem.text}
                        </span>
                      )}
                    </div>
                  </div>
                );
              })
            )}
          </div>

          {/* Pagination Controls */}
          <PaginationControl
            currentPage={switchCurrentPage}
            totalPages={switchTotalPages}
            totalCount={switchTotalCount}
            pageSize={switchPageSize}
            displayedCount={switchCustomers.length}
            isLoading={isLoadingSwitch}
            onPageChange={(p) => setSwitchCurrentPage(p)}
            label="پرونده مشتری"
          />
        </div>
      )}

      {/* ------------------------------------------------------------- */}
      {/* 6. TAB CONTENT 5: Leave Approvals (کارتابل تایید مرخصی‌ها)   */}
      {/* ------------------------------------------------------------- */}
      {activeSubTab === 'leave_approvals' && (
        <LeaveApprovalsTab
          leaveRequests={leaveRequests}
          pendingLeavesCount={pendingLeavesCount}
          leaveStatusFilter={leaveStatusFilter}
          setLeaveStatusFilter={setLeaveStatusFilter}
          leaveSearch={leaveSearch}
          setLeaveSearch={setLeaveSearch}
          filteredLeaves={filteredLeaves}
          setReviewingLeave={setReviewingLeave}
          setReviewAction={setReviewAction}
          setReviewManagerNote={setReviewManagerNote}
        />
      )}

      {/* ------------------------------------------------------------- */}
      {/* 6. TAB CONTENT 6: Data Migration Hub (درون‌ریزی داده‌ها)       */}
      {/* ------------------------------------------------------------- */}
      {activeSubTab === 'import_data' && isCentralOrgAdmin && (
        <DataMigrationView
          tenants={tenants}
          activeTenantId={activeTenantId}
          personnelList={personnelList}
          currentPersonnel={currentPersonnel}
          isAdmin={isAdmin}
          onRefreshData={onRefreshData || (async () => {})}
          showToast={showToast}
        />
      )}

      {/* ------------------------------------------------------------- */}
      {/* 7. TAB CONTENT: SMS Settings & IPPanel Gateway                */}
      {/* ------------------------------------------------------------- */}
      {activeSubTab === 'sms_settings' && (
        <SmsSettingsTab
          projectSettings={projectSettings}
          setProjectSettings={setProjectSettings}
          tenantSmsPhones={tenantSmsPhones}
          setTenantSmsPhones={setTenantSmsPhones}
          isLoadingTenantSettings={isLoadingTenantSettings}
          isSavingProjectSettings={isSavingProjectSettings}
          isSavingTenantSettings={isSavingTenantSettings}
          handleSaveProjectSettings={handleSaveProjectSettings}
          handleSaveTenantSettings={handleSaveTenantSettings}
          isCentralOrgAdmin={isCentralOrgAdmin}
          tenants={tenants}
          activeTenantId={activeTenantId}
          selectedSmsTenantId={selectedSmsTenantId}
          setSelectedSmsTenantId={setSelectedSmsTenantId}
          showApiKey={showApiKey}
          setShowApiKey={setShowApiKey}
          testSmsModalOpen={testSmsModalOpen}
          setTestSmsModalOpen={setTestSmsModalOpen}
          testSmsPhone={testSmsPhone}
          setTestSmsPhone={setTestSmsPhone}
          testSmsPattern={testSmsPattern}
          setTestSmsPattern={setTestSmsPattern}
          testSmsVarKey={testSmsVarKey}
          setTestSmsVarKey={setTestSmsVarKey}
          testSmsVarVal={testSmsVarVal}
          setTestSmsVarVal={setTestSmsVarVal}
          testSmsVarKey2={testSmsVarKey2}
          setTestSmsVarKey2={setTestSmsVarKey2}
          testSmsVarVal2={testSmsVarVal2}
          setTestSmsVarVal2={setTestSmsVarVal2}
          testSmsError={testSmsError}
          isSendingTestSms={isSendingTestSms}
          handleSendTestSms={handleSendTestSms}
        />
      )}

      {/* ------------------------------------------------------------- */}
      {/* 7. MODALS: Edit Colleague Modal                               */}
      {/* ------------------------------------------------------------- */}
      {editingColleague && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-2 sm:p-4 bg-slate-900/50 dark:bg-black/85 backdrop-blur-sm overflow-y-auto animate-in fade-in">
          <div className="bg-white dark:bg-[#181818] border border-slate-200 dark:border-[#282828] rounded-2xl w-full max-w-2xl max-h-[92vh] flex flex-col shadow-2xl overflow-hidden my-auto">
            {/* Modal Header */}
            <div className="p-3.5 sm:p-5 bg-slate-50 dark:bg-[#121212] border-b border-slate-200 dark:border-[#282828] flex items-center justify-between flex-shrink-0 gap-3">
              <div className="flex items-center gap-2.5 sm:gap-3 min-w-0">
                <div className="w-9 h-9 sm:w-10 sm:h-10 rounded-xl bg-emerald-500/15 dark:bg-[#1DB954]/15 border border-emerald-500/30 dark:border-[#1DB954]/30 flex items-center justify-center text-emerald-600 dark:text-[#1DB954] flex-shrink-0">
                  <Edit2 className="w-4 h-4 sm:w-5 sm:h-5" />
                </div>
                <div className="min-w-0">
                  <h3 className="font-bold text-sm sm:text-base text-slate-900 dark:text-white truncate">
                    ویرایش همکار: {editingColleague.name}
                  </h3>
                  <p className="text-[10px] sm:text-[11px] text-slate-500 dark:text-[#888] truncate">
                    اصلاح اطلاعات فردی، راه‌های تماس چندگانه و وضعیت فعالیت
                  </p>
                </div>
              </div>
              <div className="flex items-center gap-2 flex-shrink-0">
                <button
                  type="button"
                  onClick={handleSaveColleagueEdit}
                  disabled={isUpdatingColleague}
                  className="px-3.5 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 dark:bg-[#1DB954] dark:hover:bg-[#1ed760] text-white dark:text-black text-xs font-extrabold shadow-md shadow-emerald-600/20 dark:shadow-[#1DB954]/20 transition-all flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                >
                  {isUpdatingColleague ? (
                    <div className="w-3.5 h-3.5 border-2 border-white dark:border-black border-t-transparent rounded-full animate-spin" />
                  ) : (
                    <Check className="w-3.5 h-3.5 stroke-[3]" />
                  )}
                  <span>ذخیره تغییرات</span>
                </button>
                <button
                  onClick={() => setEditingColleague(null)}
                  className="w-8 h-8 rounded-full bg-slate-200/80 hover:bg-slate-300 dark:bg-[#242424] dark:hover:bg-[#303030] flex items-center justify-center text-slate-500 dark:text-[#888] hover:text-slate-900 dark:hover:text-white transition-colors flex-shrink-0"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>

            {/* Modal Body */}
            <div className="p-3.5 sm:p-6 space-y-4 sm:space-y-6 overflow-y-auto flex-1 text-xs overscroll-contain">
              {/* 0. Colleague Profile Photo Upload */}
              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <div className="text-xs font-bold text-slate-900 dark:text-white flex items-center gap-2">
                    <Camera className="w-4 h-4 text-emerald-600 dark:text-[#1DB954]" />
                    <span>تصویر پروفایل همکار</span>
                  </div>
                  {editingAvatar && (
                    <button
                      type="button"
                      disabled={isUploadingColleagueAvatar}
                      onClick={handleRemoveColleagueAvatar}
                      className="text-[11px] font-bold text-rose-600 dark:text-rose-400 hover:underline cursor-pointer disabled:opacity-50"
                    >
                      حذف تصویر
                    </button>
                  )}
                </div>

                <input
                  ref={colleagueAvatarInputRef}
                  type="file"
                  accept="image/png, image/jpeg, image/webp, image/gif"
                  onChange={handleColleagueAvatarFileChange}
                  className="hidden"
                />

                <div
                  onClick={() => {
                    if (!isUploadingColleagueAvatar) colleagueAvatarInputRef.current?.click();
                  }}
                  className="p-3.5 sm:p-4 rounded-xl border-2 border-dashed border-slate-300 dark:border-[#333] hover:border-emerald-500 dark:hover:border-[#1DB954] bg-slate-50 dark:bg-[#141414] flex flex-col sm:flex-row items-center gap-3.5 cursor-pointer group transition-all"
                >
                  <div className="relative shrink-0">
                    <div className="w-14 h-14 rounded-2xl bg-slate-200 dark:bg-[#222] border-2 border-emerald-500 dark:border-[#1DB954] overflow-hidden flex items-center justify-center text-slate-900 dark:text-[#1DB954] font-black text-lg relative">
                      <span>{(editingColleague.name || 'U').trim().charAt(0).toUpperCase()}</span>
                      {getAvatarUrl(editingAvatar, editingColleague.name) ? (
                        <img
                          key={getAvatarUrl(editingAvatar, editingColleague.name)}
                          src={getAvatarUrl(editingAvatar, editingColleague.name)}
                          alt={editingColleague.name}
                          className="absolute inset-0 w-full h-full object-cover z-10 block"
                          onError={(e) => {
                            e.currentTarget.style.display = 'none';
                          }}
                        />
                      ) : null}
                    </div>
                    {isUploadingColleagueAvatar && (
                      <div className="absolute inset-0 bg-slate-900/70 dark:bg-black/70 rounded-2xl flex items-center justify-center z-20">
                        <div className="w-4 h-4 border-2 border-emerald-500 dark:border-[#1DB954] border-t-transparent rounded-full animate-spin" />
                      </div>
                    )}
                  </div>

                  <div className="flex-1 text-center sm:text-right space-y-0.5">
                    <div className="flex items-center justify-center sm:justify-start gap-1.5 font-bold text-slate-900 dark:text-white group-hover:text-emerald-600 dark:group-hover:text-[#1DB954] transition-colors">
                      <Upload className="w-3.5 h-3.5 text-emerald-600 dark:text-[#1DB954]" />
                      <span>
                        {isUploadingColleagueAvatar
                          ? 'در حال فشرده‌سازی و ذخیره تصویر...'
                          : editingAvatar
                          ? 'کلیک کنید برای تغییر تصویر همکار'
                          : 'انتخاب و بارگذاری تصویر برای این همکار'}
                      </span>
                    </div>
                    <p className="text-[10px] text-slate-500 dark:text-[#888]">
                      فرمت‌های مجاز: JPG, PNG, WEBP, GIF • ذخیره آنی در حساب کاربری و پروفایل همکار
                    </p>
                  </div>

                  <button
                    type="button"
                    disabled={isUploadingColleagueAvatar}
                    onClick={(e) => {
                      e.stopPropagation();
                      colleagueAvatarInputRef.current?.click();
                    }}
                    className="px-3 py-1.5 rounded-xl bg-slate-200 dark:bg-[#242424] group-hover:bg-emerald-600 dark:group-hover:bg-[#1DB954] text-slate-800 dark:text-white group-hover:text-white dark:group-hover:text-black font-bold text-[11px] border border-slate-300 dark:border-[#343434] transition-all flex items-center gap-1.5 shrink-0 cursor-pointer disabled:opacity-50"
                  >
                    <Camera className="w-3.5 h-3.5" />
                    <span>انتخاب تصویر</span>
                  </button>
                </div>
              </div>

              {/* 1. Identity & Role */}
              <div className="space-y-2.5 sm:space-y-3">
                <div className="text-xs font-bold text-slate-900 dark:text-white flex items-center gap-2">
                  <UserCheck className="w-4 h-4 text-emerald-600 dark:text-[#1DB954]" />
                  <span>مشخصات فردی، وضعیت و نقش سازمانی</span>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 sm:gap-3 bg-slate-50 dark:bg-[#141414] p-3 sm:p-4 rounded-xl border border-slate-200 dark:border-[#262626]">
                  <div>
                    <label className="block text-slate-600 dark:text-[#B3B3B3] mb-1 font-semibold">نام و نام خانوادگی</label>
                    <input
                      type="text"
                      value={editingColleague.name}
                      onChange={(e) =>
                        setEditingColleague({ ...editingColleague, name: e.target.value })
                      }
                      className="w-full h-9 px-3 bg-white dark:bg-[#1e1e1e] rounded-xl text-slate-900 dark:text-white border border-slate-200 dark:border-[#333] focus:border-emerald-500 dark:focus:border-[#1DB954] text-xs"
                    />
                  </div>

                  <div>
                    <label className="block text-slate-600 dark:text-[#B3B3B3] mb-1 font-semibold flex items-center justify-between">
                      <span>نام کاربری ورود</span>
                      <span className="text-[10px] text-slate-400 dark:text-[#777]">یکتا</span>
                    </label>
                    <input
                      type="text"
                      dir="ltr"
                      value={editingColleague.username || ''}
                      onChange={(e) =>
                        setEditingColleague({ ...editingColleague, username: e.target.value })
                      }
                      placeholder="sara_ahmadi"
                      className="w-full h-9 px-3 bg-white dark:bg-[#1e1e1e] rounded-xl text-slate-900 dark:text-white border border-slate-200 dark:border-[#333] focus:border-emerald-500 dark:focus:border-[#1DB954] font-mono text-xs"
                    />
                  </div>

                  <div>
                    <label className="block text-slate-600 dark:text-[#B3B3B3] mb-1 font-semibold">ایمیل سازمانی</label>
                    <input
                      type="email"
                      dir="ltr"
                      value={editingColleague.email}
                      onChange={(e) =>
                        setEditingColleague({ ...editingColleague, email: e.target.value })
                      }
                      className="w-full h-9 px-3 bg-white dark:bg-[#1e1e1e] rounded-xl text-slate-900 dark:text-white border border-slate-200 dark:border-[#333] focus:border-emerald-500 dark:focus:border-[#1DB954] font-mono text-xs"
                    />
                  </div>

                  {/* Status Selection (Active / Inactive) */}
                  <div>
                    <label className="block text-slate-600 dark:text-[#B3B3B3] mb-1 font-semibold flex items-center justify-between">
                      <span>وضعیت حساب کاربری</span>
                      <span className={`text-[10px] font-bold px-1.5 py-0.2 rounded ${
                        editingStatus === 'active' ? 'bg-emerald-500/15 dark:bg-[#1DB954]/20 text-emerald-700 dark:text-[#1DB954]' : 'bg-rose-500/20 text-rose-700 dark:text-rose-400'
                      }`}>
                        {editingStatus === 'active' ? 'فعال' : 'غیرفعال (مسدود)'}
                      </span>
                    </label>
                    <select
                      value={editingStatus}
                      onChange={(e) => setEditingStatus(e.target.value as 'active' | 'inactive')}
                      className={`w-full h-9 px-3 rounded-xl text-xs font-bold border transition-colors cursor-pointer ${
                        editingStatus === 'active'
                          ? 'bg-white dark:bg-[#1e1e1e] text-emerald-700 dark:text-[#1DB954] border-emerald-500/50 dark:border-[#1DB954]/50 focus:border-emerald-600 dark:focus:border-[#1DB954]'
                          : 'bg-rose-50 dark:bg-rose-950/30 text-rose-700 dark:text-rose-400 border-rose-500/50 focus:border-rose-500'
                      }`}
                    >
                      <option value="active" className="bg-white dark:bg-[#181818] text-emerald-700 dark:text-[#1DB954]">
                        ✓ فعال (مجاز به ورود و فعالیت در سامانه)
                      </option>
                      <option value="inactive" className="bg-white dark:bg-[#181818] text-rose-700 dark:text-rose-400">
                        ✕ غیرفعال (مسدود شده - عدم امکان ورود و فعالیت)
                      </option>
                    </select>
                  </div>

                  <div>
                    <label className="block text-slate-600 dark:text-[#B3B3B3] mb-1 font-semibold flex items-center justify-between">
                      <span className="flex items-center gap-1.5">
                        <Building2 className="w-3.5 h-3.5 text-emerald-600 dark:text-[#1DB954]" />
                        <span>سازمان / شعبه اصلی</span>
                      </span>
                    </label>
                    <select
                      value={editingTenantId}
                      onChange={(e) => {
                        const val = e.target.value;
                        setEditingTenantId(val);
                        if (!editingAllowedTenantIds.includes(val)) {
                          setEditingAllowedTenantIds([...editingAllowedTenantIds, val]);
                        }
                      }}
                      className="w-full h-9 px-3 bg-white dark:bg-[#1e1e1e] rounded-xl text-slate-900 dark:text-white border border-slate-200 dark:border-[#333] focus:border-emerald-500 dark:focus:border-[#1DB954] cursor-pointer text-xs"
                    >
                      {tenants.map((t) => (
                        <option key={t.id} value={t.id}>
                          {t.name}
                        </option>
                      ))}
                      {tenants.length === 0 && (
                        <option value="default">سازمان مرکزی آلفادسک</option>
                      )}
                    </select>
                  </div>

                  <div>
                    <label className="block text-slate-600 dark:text-[#B3B3B3] mb-1 font-semibold">نقش سازمانی</label>
                    <select
                      value={editingRole}
                      onChange={(e) => {
                        const newR = e.target.value as PersonnelRole;
                        setEditingRole(newR);
                        const cfg = PERSONNEL_ROLE_CONFIG[newR];
                        if (cfg) {
                          setEditingAllowedMenus([...cfg.defaultMenus]);
                          setEditingReportScope(cfg.defaultReportScope);
                        }
                      }}
                      className="w-full h-9 px-3 bg-white dark:bg-[#1e1e1e] rounded-xl text-slate-900 dark:text-white border border-slate-200 dark:border-[#333] focus:border-emerald-500 dark:focus:border-[#1DB954] cursor-pointer text-xs"
                    >
                      {(Object.keys(PERSONNEL_ROLE_CONFIG) as PersonnelRole[]).map((rKey) => (
                        <option key={rKey} value={rKey}>
                          {PERSONNEL_ROLE_CONFIG[rKey].label}
                        </option>
                      ))}
                    </select>
                  </div>

                  {tenants.length > 1 && (
                    <div className="sm:col-span-2 p-3 bg-white dark:bg-[#181818] rounded-xl border border-slate-200 dark:border-[#2e2e2e] space-y-2 mt-1">
                      <label className="block text-xs font-semibold text-slate-700 dark:text-[#CCC] flex items-center justify-between">
                        <span className="flex items-center gap-1.5">
                          <Layers className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400" />
                          <span>سازمان‌ها و شعب مجاز جهت سوییچ (عضویت در چند شعبه):</span>
                        </span>
                        <span className="text-[10px] text-slate-500 dark:text-[#888]">
                          فقط در شعب تیک‌خورده مجاز به فعالیت خواهد بود
                        </span>
                      </label>
                      <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-2 pt-1">
                        {tenants.map((t) => {
                          const isChecked =
                            editingAllowedTenantIds.includes(String(t.id)) ||
                            editingTenantId === String(t.id);
                          return (
                            <label
                              key={t.id}
                              className={`p-2 rounded-lg border text-xs cursor-pointer flex items-center gap-2 select-none transition-colors ${
                                isChecked
                                  ? 'bg-emerald-50 dark:bg-[#1a2e20]/60 border-emerald-500/50 dark:border-[#1DB954]/50 text-slate-900 dark:text-white'
                                  : 'bg-slate-50 dark:bg-[#121212] border-slate-200 dark:border-[#2c2c2c] text-slate-500 dark:text-[#777] hover:text-slate-800 dark:hover:text-[#bbb]'
                              }`}
                            >
                              <input
                                type="checkbox"
                                checked={isChecked}
                                disabled={editingTenantId === String(t.id)}
                                onChange={(e) => {
                                  const tId = String(t.id);
                                  if (e.target.checked) {
                                    setEditingAllowedTenantIds([
                                      ...editingAllowedTenantIds,
                                      tId,
                                    ]);
                                  } else {
                                    setEditingAllowedTenantIds(
                                      editingAllowedTenantIds.filter((id) => id !== tId)
                                    );
                                  }
                                }}
                                className="accent-emerald-600 dark:accent-[#1DB954]"
                              />
                              <span className="truncate">{t.name}</span>
                              {editingTenantId === String(t.id) && (
                                <span className="text-[9px] text-emerald-700 dark:text-[#1DB954] bg-emerald-500/10 dark:bg-[#1DB954]/10 px-1 py-0.2 rounded font-mono mr-auto">
                                  شعبه اصلی
                                </span>
                              )}
                            </label>
                          );
                        })}
                      </div>
                    </div>
                  )}
                </div>
              </div>

              {/* 2. Multiple Phones & Contact Methods */}
              <div className="space-y-2.5 sm:space-y-3">
                <div className="flex items-center justify-between">
                  <div className="text-xs font-bold text-slate-900 dark:text-white flex items-center gap-2">
                    <Phone className="w-4 h-4 text-blue-600 dark:text-blue-400" />
                    <span>شماره‌ها و راه‌های ارتباطی همکار</span>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      setEditingPhones([
                        ...editingPhones,
                        { id: 'ep-' + Date.now(), label: 'شماره دوم', number: '' },
                      ]);
                    }}
                    className="px-2.5 py-1 rounded-lg bg-slate-100 hover:bg-slate-200 dark:bg-[#242424] dark:hover:bg-[#303030] text-slate-800 dark:text-white text-xs flex items-center gap-1 border border-slate-200 dark:border-[#333]"
                  >
                    <Plus className="w-3 h-3 text-emerald-600 dark:text-[#1DB954]" />
                    <span>افزودن شماره</span>
                  </button>
                </div>

                <div className="space-y-2.5 bg-slate-50 dark:bg-[#141414] p-3 sm:p-4 rounded-xl border border-slate-200 dark:border-[#262626]">
                  {editingPhones.map((ph, idx) => (
                    <div key={ph.id} className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2">
                      <div className="w-full sm:w-36 flex-shrink-0">
                        <select
                          value={ph.label}
                          onChange={(e) => {
                            const val = e.target.value;
                            setEditingPhones((prev) =>
                              prev.map((item) => (item.id === ph.id ? { ...item, label: val } : item))
                            );
                          }}
                          className="w-full h-9 px-2 bg-white dark:bg-[#1e1e1e] rounded-xl text-xs text-slate-900 dark:text-white border border-slate-200 dark:border-[#333] focus:border-emerald-500 dark:focus:border-[#1DB954] cursor-pointer"
                        >
                          {COMMON_PHONE_LABELS.map((lbl) => (
                            <option key={lbl} value={lbl}>
                              {lbl}
                            </option>
                          ))}
                        </select>
                      </div>

                      <div className="flex items-center gap-2 flex-1">
                        <input
                          type="text"
                          dir="ltr"
                          value={ph.number}
                          onChange={(e) => {
                            const val = e.target.value;
                            setEditingPhones((prev) =>
                              prev.map((item) => (item.id === ph.id ? { ...item, number: val } : item))
                            );
                          }}
                          placeholder={idx === 0 ? 'شماره اصلی' : 'شماره تماس'}
                          className="flex-1 h-9 px-3 bg-white dark:bg-[#1e1e1e] rounded-xl text-slate-900 dark:text-white border border-slate-200 dark:border-[#333] focus:border-emerald-500 dark:focus:border-[#1DB954] font-mono text-xs"
                        />

                        {editingPhones.length > 1 && (
                          <button
                            type="button"
                            onClick={() => {
                              setEditingPhones(editingPhones.filter((item) => item.id !== ph.id));
                            }}
                            className="w-9 h-9 rounded-xl bg-rose-500/10 hover:bg-rose-500/20 text-rose-600 dark:text-rose-400 border border-rose-500/20 flex items-center justify-center flex-shrink-0"
                            title="حذف"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              </div>

              {/* 2-B. Bank Accounts for Salary & Advance Payouts */}
              <BankAccountsEditor
                accounts={editingBankAccounts}
                onChange={setEditingBankAccounts}
                title="شماره کارت‌ها و حساب‌های بانکی همکار (جهت واریز مساعده و حقوق)"
                subtitle="این حساب‌ها هنگام ثبت درخواست مساعده توسط همکار قابل انتخاب بوده و هنگام واریز به مدیر نمایش داده می‌شوند."
              />

              {/* 3. Granular Permissions (Menus, Capabilities, Reports Scope) */}
              <div className="space-y-4 bg-slate-50 dark:bg-[#141414] p-3 sm:p-4 rounded-xl border border-slate-200 dark:border-[#262626]">
                <div className="text-xs font-bold text-slate-900 dark:text-white flex items-center gap-2 border-b border-slate-200 dark:border-[#242424] pb-2.5">
                  <Shield className="w-4 h-4 text-amber-500 dark:text-amber-400" />
                  <span>سطوح دسترسی ریزدانه و اختیارات</span>
                </div>

                {/* Never-Expire Customers Option */}
                <label
                  className={`flex items-start gap-3 p-3.5 rounded-xl border cursor-pointer transition-all ${
                    editingNeverExpire
                      ? 'bg-emerald-50/80 dark:bg-[#1DB954]/10 border-emerald-500/60 dark:border-[#1DB954]/50'
                      : 'bg-white dark:bg-[#1a1a1a] border-slate-200 dark:border-[#2c2c2c] hover:border-slate-300 dark:hover:border-[#3a3a3a]'
                  }`}
                >
                  <input
                    type="checkbox"
                    checked={editingNeverExpire}
                    onChange={(e) => setEditingNeverExpire(e.target.checked)}
                    className="mt-0.5 w-4 h-4 rounded accent-emerald-600 dark:accent-[#1DB954] cursor-pointer flex-shrink-0"
                  />
                  <div className="space-y-0.5">
                    <div className="text-xs font-bold text-slate-900 dark:text-white flex items-center gap-1.5">
                      <ShieldCheck className="w-4 h-4 text-emerald-600 dark:text-[#1DB954]" />
                      <span>عدم انقضای پرونده‌های مشتریان (بدون محدودیت زمانی)</span>
                    </div>
                    <p className="text-[11px] text-slate-500 dark:text-[#A7A7A7] leading-relaxed">
                      پرونده‌های مشتریان این همکار هیچ‌وقت منقضی و وارد مشتریان آزاد نمی‌شوند و تاریخ انقضایی نیز به وی نمایش داده نمی‌شود.
                    </p>
                  </div>
                </label>

                <PermissionsMatrix
                  allowedMenus={editingAllowedMenus}
                  setAllowedMenus={setEditingAllowedMenus}
                  actionPermissions={editingActionPermissions}
                  setActionPermissions={setEditingActionPermissions}
                  reportScope={editingReportScope}
                  setReportScope={setEditingReportScope}
                  visibleReportPersonnelIds={editingVisibleReportPersonnelIds}
                  setVisibleReportPersonnelIds={setEditingVisibleReportPersonnelIds}
                  personnelList={personnelList}
                />
              </div>
            </div>

            {/* Modal Footer */}
            <div className="p-3.5 sm:p-4 bg-slate-50 dark:bg-[#121212] border-t border-slate-200 dark:border-[#282828] flex flex-col-reverse sm:flex-row items-stretch sm:items-center justify-end gap-2 sm:gap-2.5 flex-shrink-0">
              <button
                type="button"
                onClick={() => setEditingColleague(null)}
                className="w-full sm:w-auto px-4 py-2 rounded-xl bg-slate-200 hover:bg-slate-300 dark:bg-[#282828] dark:hover:bg-[#333] text-slate-800 dark:text-white text-xs font-bold transition-colors text-center"
              >
                انصراف
              </button>
              <button
                type="button"
                onClick={handleSaveColleagueEdit}
                disabled={isUpdatingColleague}
                className="w-full sm:w-auto px-6 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 dark:bg-[#1DB954] dark:hover:bg-[#1ed760] text-white dark:text-black text-xs font-extrabold shadow-md shadow-emerald-600/20 dark:shadow-[#1DB954]/20 transition-all flex items-center justify-center gap-1.5"
              >
                {isUpdatingColleague ? (
                  <div className="w-4 h-4 border-2 border-white dark:border-black border-t-transparent rounded-full animate-spin" />
                ) : (
                  <Check className="w-4 h-4 stroke-[3]" />
                )}
                <span>ذخیره تغییرات</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ------------------------------------------------------------- */}
      {/* 8. MODALS: Leave Review Dialog                                */}
      {/* ------------------------------------------------------------- */}
      <ReviewRequestModal
        reviewingLeave={reviewingLeave}
        reviewAction={reviewAction}
        reviewManagerNote={reviewManagerNote}
        setReviewManagerNote={setReviewManagerNote}
        onClose={() => setReviewingLeave(null)}
        onConfirm={handleConfirmLeaveReview}
        isProcessing={isProcessingLeaveReview}
      />
      {/* Modal: Confirmation for Logout All Active Users */}
      {isLogoutAllModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 dark:bg-black/80 backdrop-blur-sm p-4 animate-in fade-in duration-200">
          <div className="bg-white dark:bg-[#181818] border border-red-500/30 rounded-2xl p-6 max-w-md w-full space-y-4 shadow-2xl relative">
            <div className="flex items-center justify-between pb-3 border-b border-slate-200 dark:border-[#282828]">
              <div className="flex items-center gap-2.5 text-red-600 dark:text-red-400 font-bold text-base">
                <ShieldAlert className="w-5 h-5 text-red-600 dark:text-red-400" />
                <span>تایید خروج همگانی کاربران</span>
              </div>
              <button
                onClick={() => setIsLogoutAllModalOpen(false)}
                className="text-slate-400 hover:text-slate-800 dark:text-zinc-400 dark:hover:text-white p-1 rounded-lg hover:bg-slate-100 dark:hover:bg-zinc-800"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <p className="text-sm text-slate-600 dark:text-zinc-300 leading-relaxed">
              آیا از خروج همگانی تمامی کاربران آنلاین و فعال مطمئن هستید؟
              با تایید این گزینه، نشست کاری تمامی کاربران غیرفعال شده و از سامانه خارج خواهند شد.
            </p>

            <div className="flex items-center justify-end gap-3 pt-3 border-t border-slate-200 dark:border-[#282828]">
              <button
                type="button"
                onClick={() => setIsLogoutAllModalOpen(false)}
                className="px-4 py-2 rounded-xl text-xs font-bold text-slate-600 dark:text-zinc-300 hover:bg-slate-100 dark:hover:bg-zinc-800 transition-colors"
                disabled={isSubmittingLogoutAll}
              >
                انصراف
              </button>
              <button
                type="button"
                onClick={handleConfirmLogoutAll}
                disabled={isSubmittingLogoutAll}
                className="px-5 py-2 rounded-xl text-xs font-bold bg-red-600 hover:bg-red-500 text-white shadow-lg shadow-red-600/30 transition-all flex items-center gap-2"
              >
                {isSubmittingLogoutAll ? (
                  <>
                    <RefreshCw className="w-4 h-4 animate-spin" />
                    <span>در حال لغو نشست‌ها...</span>
                  </>
                ) : (
                  <>
                    <LogOut className="w-4 h-4" />
                    <span>تایید و خروج همه کاربران</span>
                  </>
                )}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
