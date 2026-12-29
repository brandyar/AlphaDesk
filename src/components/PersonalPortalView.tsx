import React, { useState, useMemo, useEffect, useRef } from 'react';
import {
  User,
  Shield,
  KeyRound,
  CreditCard,
  Calendar,
  Clock,
  CheckCircle2,
  XCircle,
  AlertCircle,
  FileText,
  DollarSign,
  Plus,
  Trash2,
  Check,
  X,
  LogOut,
  Sparkles,
  Phone,
  Mail,
  Building,
  UserCheck,
  Send,
  Eye,
  EyeOff,
  Filter,
  Search,
  ChevronDown,
  Info,
  CalendarDays,
  Timer,
  Wallet,
  Coins,
  Upload,
  Camera,
  ImageIcon,
  Award,
  Copy,
  Landmark,
} from 'lucide-react';
import {
  LeaveRequest,
  SalaryAdvanceRequest,
  PayrollAdjustment,
  Personnel,
  PersonnelBankAccount,
  AuthUser,
  LeaveType,
  RequestStatus,
  UserProfileUpdatePayload,
  PasswordChangePayload,
} from '../types';
import {
  formatPersianDate,
  formatPersianDateTime,
  formatToman,
  toPersianDigits,
  formatMoneyInput,
  parseMoneyInput,
  handleNumericFocus,
  gregorianIsoToJalali,
  getTodayJalali,
  JALALI_MONTH_NAMES,
  getAvatarUrl,
  computeInclusiveLeaveDays,
  compressImage,
  getPersonnelBankAccounts,
  formatCardNumber,
} from '../utils';
import { PersianDatePicker } from './PersianDatePicker';
import { uploadAvatar, fetchLeaveRequests, fetchAdvanceRequests, fetchPayrollAdjustments } from '../api';
import { ProfileTab } from './personal-portal/ProfileTab';
import { PasswordTab } from './personal-portal/PasswordTab';
import { LeaveRequestsTab } from './personal-portal/LeaveRequestsTab';
import { AdvanceRequestsTab } from './personal-portal/AdvanceRequestsTab';
import { BonusRequestsTab } from './personal-portal/BonusRequestsTab';
import { PersonnelNameWithAvatar } from './PersonnelAvatar';

export type PortalTab = 'profile' | 'advance' | 'leave' | 'bonuses' | 'logout';

interface PersonalPortalViewProps {
  currentPersonnel: Personnel | null;
  currentUser: AuthUser | null;
  isAdmin: boolean;
  leaveRequests: LeaveRequest[];
  advanceRequests: SalaryAdvanceRequest[];
  personnelList: Personnel[];
  initialTab?: PortalTab;
  onUpdateProfile: (payload: UserProfileUpdatePayload) => Promise<void>;
  onChangePassword: (payload: PasswordChangePayload) => Promise<void>;
  onCreateLeaveRequest: (payload: Partial<LeaveRequest>) => Promise<void>;
  onUpdateLeaveStatus: (id: string, status: RequestStatus, managerNote?: string) => Promise<void>;
  onDeleteLeaveRequest: (id: string) => Promise<void>;
  onCreateAdvanceRequest: (payload: Partial<SalaryAdvanceRequest>) => Promise<void>;
  onUpdateAdvanceStatus: (id: string, status: RequestStatus, approvedAmount?: number, managerNote?: string) => Promise<void>;
  onDeleteAdvanceRequest: (id: string) => Promise<void>;
  onLogout: () => void;
  showToast: (msg: string, type?: 'success' | 'error' | 'info') => void;
}

export const PersonalPortalView: React.FC<PersonalPortalViewProps> = ({
  currentPersonnel,
  currentUser,
  isAdmin,
  leaveRequests,
  advanceRequests,
  personnelList,
  initialTab = 'profile',
  onUpdateProfile,
  onChangePassword,
  onCreateLeaveRequest,
  onUpdateLeaveStatus,
  onDeleteLeaveRequest,
  onCreateAdvanceRequest,
  onUpdateAdvanceStatus,
  onDeleteAdvanceRequest,
  onLogout,
  showToast,
}) => {
  const [activeTab, setActiveTab] = useState<PortalTab>(initialTab);

  // Dedicated on-demand state for leave, advance & payroll adjustments
  const [localLeaveRequests, setLocalLeaveRequests] = useState<LeaveRequest[]>(leaveRequests);
  const [localAdvanceRequests, setLocalAdvanceRequests] = useState<SalaryAdvanceRequest[]>(advanceRequests);
  const [localAdjustments, setLocalAdjustments] = useState<PayrollAdjustment[]>([]);
  const [isLoadingRequests, setIsLoadingRequests] = useState<boolean>(false);

  const reloadRequests = async (silent = false) => {
    if (!silent) setIsLoadingRequests(true);
    try {
      const [lData, aData, adjData] = await Promise.all([
        fetchLeaveRequests().catch(() => null),
        fetchAdvanceRequests().catch(() => null),
        fetchPayrollAdjustments({ scope: 'mine' }).catch(() => null),
      ]);
      if (Array.isArray(lData)) setLocalLeaveRequests(lData);
      if (Array.isArray(aData)) setLocalAdvanceRequests(aData);
      if (Array.isArray(adjData)) setLocalAdjustments(adjData);
    } catch (err) {
      console.warn('Failed to load portal requests:', err);
    } finally {
      if (!silent) setIsLoadingRequests(false);
    }
  };

  useEffect(() => {
    reloadRequests(false);
    const handleBgRefresh = () => {
      reloadRequests(true);
    };
    window.addEventListener('crm_background_refresh', handleBgRefresh);
    return () => {
      window.removeEventListener('crm_background_refresh', handleBgRefresh);
    };
  }, []);

  useEffect(() => {
    if (Array.isArray(leaveRequests)) {
      setLocalLeaveRequests(leaveRequests);
    }
  }, [leaveRequests]);

  useEffect(() => {
    if (Array.isArray(advanceRequests)) {
      setLocalAdvanceRequests(advanceRequests);
    }
  }, [advanceRequests]);

  useEffect(() => {
    if (initialTab === 'logout') {
      setShowLogoutConfirm(true);
    } else if (initialTab) {
      setActiveTab(initialTab);
    }
  }, [initialTab]);

  // Profile Form State
  const [profileName, setProfileName] = useState(currentPersonnel?.name || currentUser?.name || '');
  const [profileUsername, setProfileUsername] = useState(currentPersonnel?.username || currentUser?.username || '');
  const [profilePhone, setProfilePhone] = useState(currentPersonnel?.phone || '');
  const [profileAvatar, setProfileAvatar] = useState(
    currentPersonnel?.profile_image || currentPersonnel?.avatar || (currentPersonnel as any)?.avater || currentUser?.avatar || (currentUser as any)?.avater || ''
  );
  const [profileBankAccounts, setProfileBankAccounts] = useState<PersonnelBankAccount[]>(() =>
    getPersonnelBankAccounts(currentPersonnel)
  );
  const [profileNationalId, setProfileNationalId] = useState(currentPersonnel?.national_id || '');
  const [isSavingProfile, setIsSavingProfile] = useState(false);
  const [isUploadingAvatar, setIsUploadingAvatar] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const savedBankAccounts = useMemo(
    () => getPersonnelBankAccounts(currentPersonnel),
    [currentPersonnel]
  );

  const canApproveAdvances = Boolean(
    isAdmin || currentPersonnel?.permissions?.can_approve_advances
  );

  useEffect(() => {
    const avatarToUse =
      currentPersonnel?.profile_image ||
      currentPersonnel?.avatar ||
      currentUser?.avatar ||
      '';
    setProfileAvatar(avatarToUse);
    if (currentPersonnel?.name || currentUser?.name) setProfileName(currentPersonnel?.name || currentUser?.name || '');
    if (currentPersonnel?.username || currentUser?.username) setProfileUsername(currentPersonnel?.username || currentUser?.username || '');
    if (currentPersonnel?.phone) setProfilePhone(currentPersonnel.phone);
    setProfileBankAccounts(getPersonnelBankAccounts(currentPersonnel));
    if (currentPersonnel?.national_id) setProfileNationalId(currentPersonnel.national_id);
  }, [currentPersonnel, currentUser]);

  const canEditIdentity = Boolean(
    currentPersonnel
      ? currentPersonnel.role === 'admin'
      : Boolean(isAdmin && currentUser?.is_admin && currentUser?.app_role === 'admin')
  );

  const buildProfileBankPayload = () => {
    const cleanAccounts = profileBankAccounts
      .filter(
        (acc) =>
          (acc.card_number || '').trim() ||
          (acc.iban || '').trim() ||
          (acc.account_number || '').trim()
      )
      .map((acc, idx, arr) => ({
        ...acc,
        is_default: arr.some((x) => x.is_default) ? Boolean(acc.is_default) : idx === 0,
      }));
    const primary = cleanAccounts.find((a) => a.is_default) || cleanAccounts[0];
    return {
      bank_accounts: cleanAccounts,
      bank_card_number: primary?.card_number || '',
      iban: primary?.iban || primary?.account_number || '',
    };
  };

  const handleAvatarFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    if (!file.type.startsWith('image/')) {
      showToast('لطفاً یک فایل تصویری معتبر (JPG, PNG, WEBP) انتخاب نمایید.', 'error');
      return;
    }

    setIsUploadingAvatar(true);
    try {
      // Client-side automatic compression (resizes large camera/phone photos to max 600px, < 80KB)
      showToast('در حال فشرده‌سازی و پردازش تصویر...', 'info');
      const compressedDataUrl = await compressImage(file, 600, 0.82);
      setProfileAvatar(compressedDataUrl);
      const fileName = file.name.replace(/\.[^/.]+$/, '') + '.webp';
      const res = await uploadAvatar(compressedDataUrl, fileName);
      if (res.avatarUrl) {
        setProfileAvatar(res.avatarUrl);
        // Immediately persist to profile so header, sidebar, and colleague list update instantly
        try {
          const bankPayload = buildProfileBankPayload();
          const updatePayload: UserProfileUpdatePayload = canEditIdentity
            ? {
                name: profileName,
                username: profileUsername.trim() || undefined,
                phone: profilePhone,
                profile_image: res.avatarUrl,
                avatar: res.avatarUrl,
                ...bankPayload,
                national_id: profileNationalId,
              }
            : {
                profile_image: res.avatarUrl,
                avatar: res.avatarUrl,
                ...bankPayload,
              };
          await onUpdateProfile(updatePayload);
        } catch {}
        showToast('تصویر پروفایل شما با موفقیت فشرده‌سازی و بارگذاری شد.', 'success');
      }
    } catch (err: any) {
      console.error('Avatar upload/compression error:', err);
      showToast('خطا در بارگذاری تصویر: ' + (err.message || 'خطای نامشخص'), 'error');
    } finally {
      setIsUploadingAvatar(false);
      // Reset input value so same file can be selected again if needed
      if (fileInputRef.current) {
        fileInputRef.current.value = '';
      }
    }
  };

  // Password Change State
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [isChangingPassword, setIsChangingPassword] = useState(false);

  // Leave Request Form State
  const [leaveType, setLeaveType] = useState<LeaveType>('daily');
  const [leaveStartDate, setLeaveStartDate] = useState(new Date().toISOString().split('T')[0]);
  const [leaveEndDate, setLeaveEndDate] = useState(new Date().toISOString().split('T')[0]);
  const [leaveStartTime, setLeaveStartTime] = useState('09:00');
  const [leaveEndTime, setLeaveEndTime] = useState('13:00');
  const [leaveReason, setLeaveReason] = useState('');
  const [isSubmittingLeave, setIsSubmittingLeave] = useState(false);

  // Salary Advance Form State
  const [advanceAmount, setAdvanceAmount] = useState<string>('');
  const [advanceMonth, setAdvanceMonth] = useState('مهر ۱۴۰۵');
  const [advanceNeededDate, setAdvanceNeededDate] = useState(
    new Date(Date.now() + 3 * 24 * 60 * 60 * 1000).toISOString().split('T')[0]
  );
  const [advanceReason, setAdvanceReason] = useState('');
  const [selectedAdvanceAccountId, setSelectedAdvanceAccountId] = useState<string>(() => {
    const accs = getPersonnelBankAccounts(currentPersonnel);
    if (accs.length > 0) {
      const def = accs.find((a) => a.is_default) || accs[0];
      return def.id;
    }
    return 'manual';
  });
  const [advanceCard, setAdvanceCard] = useState('');
  const [advanceIban, setAdvanceIban] = useState('');
  const [isSubmittingAdvance, setIsSubmittingAdvance] = useState(false);

  const prevSavedAccountsCountRef = useRef<number>(savedBankAccounts.length);
  useEffect(() => {
    if (savedBankAccounts.length >= 2) {
      const exists = savedBankAccounts.some((a) => a.id === selectedAdvanceAccountId);
      if (!exists) {
        const def = savedBankAccounts.find((a) => a.is_default) || savedBankAccounts[0];
        setSelectedAdvanceAccountId(def.id);
      }
    } else if (savedBankAccounts.length === 1) {
      const exists = savedBankAccounts.some((a) => a.id === selectedAdvanceAccountId);
      if (prevSavedAccountsCountRef.current === 0 || (!exists && selectedAdvanceAccountId !== 'manual')) {
        setSelectedAdvanceAccountId(savedBankAccounts[0].id);
      }
    } else {
      setSelectedAdvanceAccountId('manual');
    }
    prevSavedAccountsCountRef.current = savedBankAccounts.length;
  }, [savedBankAccounts, selectedAdvanceAccountId]);

  const [copiedBankKey, setCopiedBankKey] = useState<string | null>(null);
  const handleCopyBankField = async (value: string, key: string, label: string) => {
    if (!value) return;
    try {
      await navigator.clipboard.writeText(value);
      setCopiedBankKey(key);
      showToast(`${label} با موفقیت کپی شد.`, 'success');
      setTimeout(() => setCopiedBankKey((prev) => (prev === key ? null : prev)), 2000);
    } catch {
      showToast('امکان کپی خودکار وجود نداشت.', 'error');
    }
  };

  // Admin Review State
  const [reviewModalItem, setReviewModalItem] = useState<{
    type: 'leave' | 'advance';
    item: LeaveRequest | SalaryAdvanceRequest;
  } | null>(null);
  const [reviewAction, setReviewAction] = useState<'approved' | 'rejected'>('approved');
  const [reviewApprovedAmount, setReviewApprovedAmount] = useState<string>('');
  const [reviewManagerNote, setReviewManagerNote] = useState('');
  const [isProcessingReview, setIsProcessingReview] = useState(false);

  // Filters for lists
  const [leaveStatusFilter, setLeaveStatusFilter] = useState<string>('all');
  const [advanceStatusFilter, setAdvanceStatusFilter] = useState<string>('all');
  const [leaveSearch, setLeaveSearch] = useState('');
  const [advanceSearch, setAdvanceSearch] = useState('');

  // Logout confirmation modal
  const [showLogoutConfirm, setShowLogoutConfirm] = useState(false);

  // Auto calculate hourly duration
  const calculatedHourlyDuration = useMemo(() => {
    if (leaveType !== 'hourly' || !leaveStartTime || !leaveEndTime) return 0;
    try {
      const [sh, sm] = leaveStartTime.split(':').map(Number);
      const [eh, em] = leaveEndTime.split(':').map(Number);
      const startMin = sh * 60 + sm;
      const endMin = eh * 60 + em;
      const diffMin = Math.max(0, endMin - startMin);
      return Number((diffMin / 60).toFixed(1));
    } catch {
      return 0;
    }
  }, [leaveType, leaveStartTime, leaveEndTime]);

  // Auto calculate daily duration (inclusive days)
  const calculatedDailyDuration = useMemo(() => {
    if (leaveType !== 'daily' || !leaveStartDate) return 0;
    return computeInclusiveLeaveDays(leaveStartDate, leaveEndDate || leaveStartDate);
  }, [leaveType, leaveStartDate, leaveEndDate]);

  // Handle Profile Update
  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    if (canEditIdentity && !profileName.trim()) {
      showToast('لطفاً نام و نام خانوادگی را وارد کنید.', 'error');
      return;
    }
    setIsSavingProfile(true);
    try {
      const bankPayload = buildProfileBankPayload();
      const payload: UserProfileUpdatePayload = canEditIdentity
        ? {
            name: profileName,
            username: profileUsername.trim() || undefined,
            phone: profilePhone,
            profile_image: profileAvatar,
            avatar: profileAvatar,
            ...bankPayload,
            national_id: profileNationalId,
          }
        : {
            profile_image: profileAvatar,
            avatar: profileAvatar,
            ...bankPayload,
          };

      await onUpdateProfile(payload);
      showToast(
        canEditIdentity
          ? 'مشخصات پروفایل با موفقیت ذخیره شد.'
          : 'تصویر پروفایل و حساب‌های بانکی با موفقیت ذخیره شد.',
        'success'
      );
    } catch (err: any) {
      showToast(err.message || 'خطا در ذخیره پروفایل', 'error');
    } finally {
      setIsSavingProfile(false);
    }
  };

  // Handle Password Change
  const handleChangePassword = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newPassword || newPassword.length < 6) {
      showToast('رمز عبور جدید باید حداقل ۶ کاراکتر باشد.', 'error');
      return;
    }
    if (newPassword !== confirmPassword) {
      showToast('تکرار رمز عبور با رمز جدید همخوانی ندارد.', 'error');
      return;
    }
    setIsChangingPassword(true);
    try {
      await onChangePassword({
        current_password: currentPassword,
        new_password: newPassword,
      });
      showToast('رمز عبور شما با موفقیت تغییر کرد.', 'success');
      setCurrentPassword('');
      setNewPassword('');
      setConfirmPassword('');
    } catch (err: any) {
      showToast(err.message || 'خطا در تغییر رمز عبور', 'error');
    } finally {
      setIsChangingPassword(false);
    }
  };

  // Handle Submit Leave Request
  const handleSubmitLeave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (leaveType === 'daily' && calculatedDailyDuration <= 0) {
      showToast('تاریخ پایان مرخصی نمی‌تواند قبل از تاریخ شروع باشد.', 'error');
      return;
    }
    if (!leaveReason.trim()) {
      showToast('لطفاً علت مرخصی را شرح دهید.', 'error');
      return;
    }
    setIsSubmittingLeave(true);
    try {
      await onCreateLeaveRequest({
        leave_type: leaveType,
        start_date: leaveStartDate,
        end_date: leaveType === 'daily' ? leaveEndDate : null,
        start_time: leaveType === 'hourly' ? leaveStartTime : null,
        end_time: leaveType === 'hourly' ? leaveEndTime : null,
        hours_count: leaveType === 'hourly' ? calculatedHourlyDuration : null,
        days_count: leaveType === 'daily' ? calculatedDailyDuration : null,
        reason: leaveReason,
        personnel_id: currentPersonnel?.id || currentUser?.id || 'p-1',
        personnel_name: currentPersonnel?.name || currentUser?.name || 'کارشناس شرکت',
      });
      showToast('درخواست مرخصی شما با موفقیت ثبت شد و برای مدیریت ارسال گردید.', 'success');
      setLeaveReason('');
      reloadRequests();
    } catch (err: any) {
      showToast(err.message || 'خطا در ثبت درخواست مرخصی', 'error');
    } finally {
      setIsSubmittingLeave(false);
    }
  };

  // Handle Submit Advance Request
  const handleSubmitAdvance = async (e: React.FormEvent) => {
    e.preventDefault();
    const numAmount = parseMoneyInput(advanceAmount);
    if (!numAmount || numAmount <= 0) {
      showToast('لطفاً مبلغ معتبری برای مساعده وارد کنید.', 'error');
      return;
    }
    if (!advanceReason.trim()) {
      showToast('لطفاً علت درخواست مساعده را ذکر کنید.', 'error');
      return;
    }

    let bankCardToSend = '';
    let ibanToSend = '';

    if (savedBankAccounts.length >= 2) {
      const chosen = savedBankAccounts.find((a) => a.id === selectedAdvanceAccountId);
      if (!chosen) {
        showToast('لطفاً یکی از شماره حساب‌های ثبت‌شده خود را برای واریز انتخاب کنید.', 'error');
        return;
      }
      bankCardToSend = chosen.card_number || '';
      ibanToSend = chosen.iban || chosen.account_number || '';
    } else if (savedBankAccounts.length === 1 && selectedAdvanceAccountId !== 'manual') {
      const chosen = savedBankAccounts[0];
      bankCardToSend = chosen.card_number || '';
      ibanToSend = chosen.iban || chosen.account_number || '';
    } else {
      bankCardToSend = advanceCard.trim();
      ibanToSend = advanceIban.trim().toUpperCase();
      if (!bankCardToSend && !ibanToSend) {
        showToast('لطفاً شماره کارت یا شماره شبا جهت واریز را وارد کنید.', 'error');
        return;
      }
    }

    setIsSubmittingAdvance(true);
    try {
      await onCreateAdvanceRequest({
        amount: numAmount,
        target_month: advanceMonth,
        needed_date: advanceNeededDate,
        reason: advanceReason,
        bank_card_number: bankCardToSend,
        iban: ibanToSend,
        personnel_id: currentPersonnel?.id || currentUser?.id || 'p-1',
        personnel_name: currentPersonnel?.name || currentUser?.name || 'کارشناس شرکت',
      });
      showToast('درخواست مساعده با موفقیت ثبت شد و در صف بررسی مدیریت قرار گرفت.', 'success');
      setAdvanceAmount('');
      setAdvanceReason('');
      if (selectedAdvanceAccountId === 'manual') {
        setAdvanceCard('');
        setAdvanceIban('');
      }
      reloadRequests();
    } catch (err: any) {
      showToast(err.message || 'خطا در ثبت درخواست مساعده', 'error');
    } finally {
      setIsSubmittingAdvance(false);
    }
  };

  // Handle Admin Review Modal Submit
  const handleConfirmReview = async () => {
    if (!reviewModalItem) return;
    setIsProcessingReview(true);
    try {
      if (reviewModalItem.type === 'leave') {
        await onUpdateLeaveStatus(
          reviewModalItem.item.id,
          reviewAction,
          reviewManagerNote
        );
        showToast(
          `درخواست مرخصی با موفقیت ${reviewAction === 'approved' ? 'تایید' : 'رد'} شد.`,
          'success'
        );
      } else {
        const approvedNum =
          reviewAction === 'approved' && reviewApprovedAmount
            ? parseMoneyInput(reviewApprovedAmount)
            : (reviewModalItem.item as SalaryAdvanceRequest).amount;

        await onUpdateAdvanceStatus(
          reviewModalItem.item.id,
          reviewAction,
          approvedNum,
          reviewManagerNote
        );
        showToast(
          `درخواست مساعده با موفقیت ${reviewAction === 'approved' ? 'تایید' : 'رد'} شد.`,
          'success'
        );
      }
      setReviewModalItem(null);
      setReviewManagerNote('');
      setReviewApprovedAmount('');
      reloadRequests();
    } catch (err: any) {
      showToast(err.message || 'خطا در اعمال وضعیت درخواست', 'error');
    } finally {
      setIsProcessingReview(false);
    }
  };

  // Filtered Leave Requests
  const filteredLeaveRequests = useMemo(() => {
    return localLeaveRequests.filter((r) => {
      if (leaveStatusFilter !== 'all' && r.status !== leaveStatusFilter) return false;
      if (leaveSearch.trim()) {
        const q = leaveSearch.toLowerCase();
        const matchName = r.personnel_name?.toLowerCase().includes(q);
        const matchReason = r.reason?.toLowerCase().includes(q);
        if (!matchName && !matchReason) return false;
      }
      return true;
    });
  }, [localLeaveRequests, leaveStatusFilter, leaveSearch]);

  // Filtered Advance Requests
  const filteredAdvanceRequests = useMemo(() => {
    return localAdvanceRequests.filter((r) => {
      if (advanceStatusFilter !== 'all' && r.status !== advanceStatusFilter) return false;
      if (advanceSearch.trim()) {
        const q = advanceSearch.toLowerCase();
        const matchName = r.personnel_name?.toLowerCase().includes(q);
        const matchReason = r.reason?.toLowerCase().includes(q);
        if (!matchName && !matchReason) return false;
      }
      return true;
    });
  }, [localAdvanceRequests, advanceStatusFilter, advanceSearch]);

  // Status Theme Helper
  const getRequestStatusBadge = (status: RequestStatus) => {
    switch (status) {
      case 'approved':
        return {
          label: 'تایید شده',
          bg: 'bg-emerald-500/15 text-emerald-400 border-emerald-500/30',
          icon: CheckCircle2,
        };
      case 'rejected':
        return {
          label: 'رد شده',
          bg: 'bg-rose-500/15 text-rose-400 border-rose-500/30',
          icon: XCircle,
        };
      default:
        return {
          label: 'در انتظار بررسی',
          bg: 'bg-amber-500/15 text-amber-400 border-amber-500/30',
          icon: Clock,
        };
    }
  };

  const pendingLeavesCount = localLeaveRequests.filter((r) => r.status === 'pending').length;
  const pendingAdvancesCount = localAdvanceRequests.filter((r) => r.status === 'pending').length;
  const pendingAdjustmentsCount = localAdjustments.filter((r) => r.status === 'pending').length;

  return (
    <div className="space-y-6 pb-2 animate-in fade-in duration-200">
      {/* ------------------------------------------------------------- */}
      {/* 1. TOP HEADER & SUB-MENUS */}
      {/* ------------------------------------------------------------- */}
      <div className="bg-white dark:bg-[#121212] border border-slate-200 dark:border-[#282828] rounded-2xl p-4 sm:p-6 shadow-sm dark:shadow-xl space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <div className="relative">
              <div className="w-14 h-14 rounded-2xl bg-gradient-to-br from-emerald-500 to-emerald-700 dark:from-[#1DB954] dark:to-[#14833b] text-white dark:text-black font-black text-xl flex items-center justify-center shadow-lg shadow-emerald-500/20 dark:shadow-[#1DB954]/20 overflow-hidden border-2 border-emerald-500 dark:border-[#1DB954] relative">
                <span>{(profileName || currentPersonnel?.name || currentUser?.name || 'U').trim().charAt(0).toUpperCase()}</span>
                {getAvatarUrl(profileAvatar || currentPersonnel?.profile_image || currentPersonnel?.avatar || currentUser?.avatar, profileName) ? (
                  <img
                    key={getAvatarUrl(profileAvatar || currentPersonnel?.profile_image || currentPersonnel?.avatar || currentUser?.avatar, profileName)}
                    src={getAvatarUrl(profileAvatar || currentPersonnel?.profile_image || currentPersonnel?.avatar || currentUser?.avatar, profileName)}
                    alt={profileName}
                    className="absolute inset-0 w-full h-full object-cover z-10 block"
                    onError={(e) => {
                      e.currentTarget.style.display = 'none';
                    }}
                  />
                ) : null}
              </div>
              <span className="absolute -bottom-1 -right-1 w-4 h-4 bg-emerald-500 dark:bg-[#1DB954] rounded-full border-2 border-white dark:border-[#121212]" />
            </div>

            <div>
              <div className="flex items-center gap-2">
                <h1 className="text-xl sm:text-2xl font-black text-slate-900 dark:text-white tracking-tight">
                  پنل شخصی و امور پرسنلی
                </h1>
                <span className="text-[11px] px-2.5 py-0.5 rounded-full bg-emerald-500/15 dark:bg-[#1DB954]/15 text-emerald-700 dark:text-[#1DB954] font-bold border border-emerald-500/30 dark:border-[#1DB954]/30">
                  {isAdmin ? 'مدیر سیستم' : 'کارشناس فروش و مذاکره'}
                </span>
              </div>
              <p className="text-xs text-slate-500 dark:text-[#A7A7A7] mt-0.5">
                {profileName} ({currentPersonnel?.email || currentUser?.email || 'کاربر سیستم'})
              </p>
            </div>
          </div>

          <button
            onClick={() => setShowLogoutConfirm(true)}
            className="flex items-center gap-2 px-4 py-2 rounded-xl bg-rose-500/10 hover:bg-rose-500/20 text-rose-600 dark:text-rose-400 border border-rose-500/30 text-xs font-bold transition-all"
          >
            <LogOut className="w-4 h-4" />
            <span>خروج از حساب</span>
          </button>
        </div>

        {/* Navigation Tabs (Sub-menus) */}
        <div className="flex items-center gap-2 border-t border-slate-200 dark:border-[#222] pt-4 overflow-x-auto no-scrollbar">
          <button
            onClick={() => setActiveTab('profile')}
            className={`flex items-center gap-2 px-4 py-2.5 rounded-xl text-xs font-bold transition-all whitespace-nowrap ${
              activeTab === 'profile'
                ? 'bg-emerald-600 dark:bg-[#1DB954] text-white dark:text-black shadow-lg shadow-emerald-600/20 dark:shadow-[#1DB954]/25 scale-[1.02]'
                : 'bg-slate-100 dark:bg-[#181818] hover:bg-slate-200 dark:hover:bg-[#222] text-slate-700 dark:text-[#B3B3B3] hover:text-slate-900 dark:hover:text-white border border-slate-200 dark:border-[#282828]'
            }`}
          >
            <User className="w-4 h-4" />
            <span>پروفایل و امنیت</span>
          </button>

          <button
            onClick={() => setActiveTab('leave')}
            className={`flex items-center gap-2 px-4 py-2.5 rounded-xl text-xs font-bold transition-all whitespace-nowrap relative ${
              activeTab === 'leave'
                ? 'bg-emerald-600 dark:bg-[#1DB954] text-white dark:text-black shadow-lg shadow-emerald-600/20 dark:shadow-[#1DB954]/25 scale-[1.02]'
                : 'bg-slate-100 dark:bg-[#181818] hover:bg-slate-200 dark:hover:bg-[#222] text-slate-700 dark:text-[#B3B3B3] hover:text-slate-900 dark:hover:text-white border border-slate-200 dark:border-[#282828]'
            }`}
          >
            <CalendarDays className="w-4 h-4" />
            <span>درخواست مرخصی</span>
            {pendingLeavesCount > 0 && (
              <span
                className={`text-[10px] px-1.5 py-0.2 rounded-full font-mono font-bold ${
                  activeTab === 'leave'
                    ? 'bg-black text-[#1DB954]'
                    : 'bg-amber-500 text-black'
                }`}
              >
                {toPersianDigits(pendingLeavesCount)}
              </span>
            )}
          </button>

          <button
            onClick={() => setActiveTab('advance')}
            className={`flex items-center gap-2 px-4 py-2.5 rounded-xl text-xs font-bold transition-all whitespace-nowrap relative ${
              activeTab === 'advance'
                ? 'bg-emerald-600 dark:bg-[#1DB954] text-white dark:text-black shadow-lg shadow-emerald-600/20 dark:shadow-[#1DB954]/25 scale-[1.02]'
                : 'bg-slate-100 dark:bg-[#181818] hover:bg-slate-200 dark:hover:bg-[#222] text-slate-700 dark:text-[#B3B3B3] hover:text-slate-900 dark:hover:text-white border border-slate-200 dark:border-[#282828]'
            }`}
          >
            <Wallet className="w-4 h-4" />
            <span>درخواست مساعده</span>
            {pendingAdvancesCount > 0 && (
              <span
                className={`text-[10px] px-1.5 py-0.2 rounded-full font-mono font-bold ${
                  activeTab === 'advance'
                    ? 'bg-black text-[#1DB954]'
                    : 'bg-amber-500 text-black'
                }`}
              >
                {toPersianDigits(pendingAdvancesCount)}
              </span>
            )}
          </button>

          <button
            onClick={() => setActiveTab('bonuses')}
            className={`flex items-center gap-2 px-4 py-2.5 rounded-xl text-xs font-bold transition-all whitespace-nowrap relative ${
              activeTab === 'bonuses'
                ? 'bg-emerald-600 dark:bg-[#1DB954] text-white dark:text-black shadow-lg shadow-emerald-600/20 dark:shadow-[#1DB954]/25 scale-[1.02]'
                : 'bg-slate-100 dark:bg-[#181818] hover:bg-slate-200 dark:hover:bg-[#222] text-slate-700 dark:text-[#B3B3B3] hover:text-slate-900 dark:hover:text-white border border-slate-200 dark:border-[#282828]'
            }`}
          >
            <Award className="w-4 h-4" />
            <span>پاداش و کسورات</span>
            {pendingAdjustmentsCount > 0 && (
              <span
                className={`text-[10px] px-1.5 py-0.2 rounded-full font-mono font-bold ${
                  activeTab === 'bonuses'
                    ? 'bg-black text-[#1DB954]'
                    : 'bg-amber-500 text-black'
                }`}
              >
                {toPersianDigits(pendingAdjustmentsCount)}
              </span>
            )}
          </button>
        </div>
      </div>

      {/* ------------------------------------------------------------- */}
      {/* 2. TAB 1: PROFILE & SECURITY */}
      {/* ------------------------------------------------------------- */}
      {activeTab === 'profile' && (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
          <div className="lg:col-span-2">
            <ProfileTab
              isAdmin={canEditIdentity}
              profileName={profileName}
              setProfileName={setProfileName}
              profileUsername={profileUsername}
              setProfileUsername={setProfileUsername}
              profilePhone={profilePhone}
              setProfilePhone={setProfilePhone}
              profileNationalId={profileNationalId}
              setProfileNationalId={setProfileNationalId}
              currentPersonnel={currentPersonnel}
              currentUser={currentUser}
              profileBankAccounts={profileBankAccounts}
              setProfileBankAccounts={setProfileBankAccounts}
              profileAvatar={profileAvatar}
              setProfileAvatar={setProfileAvatar}
              isSavingProfile={isSavingProfile}
              isUploadingAvatar={isUploadingAvatar}
              fileInputRef={fileInputRef}
              handleAvatarFileChange={handleAvatarFileChange}
              handleSaveProfile={handleSaveProfile}
            />
          </div>

          <div>
            <PasswordTab
              currentPassword={currentPassword}
              setCurrentPassword={setCurrentPassword}
              newPassword={newPassword}
              setNewPassword={setNewPassword}
              confirmPassword={confirmPassword}
              setConfirmPassword={setConfirmPassword}
              showPassword={showPassword}
              setShowPassword={setShowPassword}
              isChangingPassword={isChangingPassword}
              handleChangePassword={handleChangePassword}
            />
          </div>
        </div>
      )}

      {/* ------------------------------------------------------------- */}
      {/* 3. TAB 2: LEAVE REQUESTS */}
      {/* ------------------------------------------------------------- */}
      {activeTab === 'leave' && (
        <LeaveRequestsTab
          leaveType={leaveType}
          setLeaveType={setLeaveType}
          leaveStartDate={leaveStartDate}
          setLeaveStartDate={setLeaveStartDate}
          leaveEndDate={leaveEndDate}
          setLeaveEndDate={setLeaveEndDate}
          leaveStartTime={leaveStartTime}
          setLeaveStartTime={setLeaveStartTime}
          leaveEndTime={leaveEndTime}
          setLeaveEndTime={setLeaveEndTime}
          calculatedHourlyDuration={calculatedHourlyDuration}
          calculatedDailyDuration={calculatedDailyDuration}
          leaveReason={leaveReason}
          setLeaveReason={setLeaveReason}
          isSubmittingLeave={isSubmittingLeave}
          handleSubmitLeave={handleSubmitLeave}
          isAdmin={isAdmin}
          filteredLeaveRequests={filteredLeaveRequests}
          leaveStatusFilter={leaveStatusFilter}
          setLeaveStatusFilter={setLeaveStatusFilter}
          leaveSearch={leaveSearch}
          setLeaveSearch={setLeaveSearch}
          getRequestStatusBadge={getRequestStatusBadge}
          setReviewModalItem={setReviewModalItem}
          setReviewAction={setReviewAction}
          setReviewManagerNote={setReviewManagerNote}
          onDeleteLeaveRequest={onDeleteLeaveRequest}
        />
      )}

      {/* ------------------------------------------------------------- */}
      {/* 4. TAB 3: SALARY ADVANCE REQUESTS */}
      {/* ------------------------------------------------------------- */}
      {activeTab === 'advance' && (
        <AdvanceRequestsTab
          advanceAmount={advanceAmount}
          setAdvanceAmount={setAdvanceAmount}
          advanceMonth={advanceMonth}
          setAdvanceMonth={setAdvanceMonth}
          advanceNeededDate={advanceNeededDate}
          setAdvanceNeededDate={setAdvanceNeededDate}
          savedBankAccounts={savedBankAccounts}
          selectedAdvanceAccountId={selectedAdvanceAccountId}
          setSelectedAdvanceAccountId={setSelectedAdvanceAccountId}
          advanceCard={advanceCard}
          setAdvanceCard={setAdvanceCard}
          advanceIban={advanceIban}
          setAdvanceIban={setAdvanceIban}
          advanceReason={advanceReason}
          setAdvanceReason={setAdvanceReason}
          isSubmittingAdvance={isSubmittingAdvance}
          handleSubmitAdvance={handleSubmitAdvance}
          isAdmin={isAdmin}
          canApproveAdvances={canApproveAdvances}
          personnelList={personnelList}
          onGoToProfile={() => setActiveTab('profile')}
          showToast={showToast}
          filteredAdvanceRequests={filteredAdvanceRequests}
          advanceStatusFilter={advanceStatusFilter}
          setAdvanceStatusFilter={setAdvanceStatusFilter}
          advanceSearch={advanceSearch}
          setAdvanceSearch={setAdvanceSearch}
          getRequestStatusBadge={getRequestStatusBadge}
          setReviewModalItem={setReviewModalItem}
          setReviewAction={setReviewAction}
          setReviewApprovedAmount={setReviewApprovedAmount}
          setReviewManagerNote={setReviewManagerNote}
          onDeleteAdvanceRequest={onDeleteAdvanceRequest}
        />
      )}

      {/* ------------------------------------------------------------- */}
      {/* 4.5. TAB 4: BONUSES & DEDUCTIONS (پاداش و کسورات)              */}
      {/* ------------------------------------------------------------- */}
      {activeTab === 'bonuses' && (
        <BonusRequestsTab
          currentPersonnel={currentPersonnel}
          isAdmin={isAdmin}
          adjustments={localAdjustments}
          isLoading={isLoadingRequests}
          onRefresh={reloadRequests}
          showToast={showToast}
        />
      )}

      {/* ------------------------------------------------------------- */}
      {/* 5. ADMIN REVIEW MODAL */}
      {/* ------------------------------------------------------------- */}
      {reviewModalItem && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/50 dark:bg-black/80 backdrop-blur-sm">
          <div className="bg-white dark:bg-[#181818] border border-slate-200 dark:border-[#282828] w-full max-w-lg rounded-2xl shadow-2xl p-6 space-y-5 animate-in zoom-in-95 duration-150">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 dark:border-[#282828] pb-3">
              <div className="flex items-center gap-2">
                <Shield className="w-5 h-5 text-emerald-600 dark:text-[#1DB954]" />
                <h3 className="font-bold text-sm text-slate-900 dark:text-white">
                  تعیین وضعیت درخواست {reviewModalItem.type === 'leave' ? 'مرخصی' : 'مساعده'}
                </h3>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={handleConfirmReview}
                  disabled={isProcessingReview}
                  className="px-3.5 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 dark:bg-[#1DB954] dark:hover:bg-[#1ed760] text-white dark:text-black text-xs font-bold shadow-sm disabled:opacity-50 cursor-pointer"
                >
                  {isProcessingReview ? 'در حال ثبت...' : 'ثبت تصمیم نهایی'}
                </button>
                <button
                  type="button"
                  onClick={() => setReviewModalItem(null)}
                  className="text-slate-400 dark:text-[#888] hover:text-slate-700 dark:hover:text-white"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>
            </div>

            <div className="space-y-3 bg-slate-50 dark:bg-[#121212] p-3.5 rounded-xl border border-slate-200 dark:border-[#222] text-xs">
              <div className="flex justify-between items-center">
                <span className="text-slate-500 dark:text-[#888]">کارشناس متقاضی:</span>
                <PersonnelNameWithAvatar
                  name={reviewModalItem.item.personnel_name}
                  personnelId={reviewModalItem.item.personnel_id}
                  size="sm"
                  textClassName="font-bold text-slate-900 dark:text-white"
                />
              </div>
              {reviewModalItem.type === 'advance' && (() => {
                const advReq = reviewModalItem.item as SalaryAdvanceRequest;
                const applicantP = personnelList.find(
                  (p) =>
                    (advReq.personnel_id && (String(p.id) === String(advReq.personnel_id) || String(p.user_id || '') === String(advReq.personnel_id))) ||
                    (advReq.personnel_name && p.name === advReq.personnel_name)
                );
                const applicantAccounts = getPersonnelBankAccounts(applicantP);
                const matchedAcc = applicantAccounts.find(
                  (a) =>
                    (advReq.bank_card_number && a.card_number && a.card_number === advReq.bank_card_number) ||
                    (advReq.iban && (a.iban === advReq.iban || a.account_number === advReq.iban))
                );
                const fallbackAcc = applicantAccounts.find((a) => a.is_default) || applicantAccounts[0];
                const payoutCard = advReq.bank_card_number || fallbackAcc?.card_number || '';
                const payoutIban = advReq.iban || fallbackAcc?.iban || fallbackAcc?.account_number || '';
                const payoutAccountNo = matchedAcc?.account_number && matchedAcc.account_number !== payoutIban ? matchedAcc.account_number : '';
                const payoutBankName = matchedAcc?.bank_name || (!advReq.bank_card_number && !advReq.iban ? fallbackAcc?.bank_name : '') || '';

                return (
                  <>
                    <div className="flex justify-between">
                      <span className="text-slate-500 dark:text-[#888]">مبلغ درخواستی:</span>
                      <span className="font-mono font-bold text-emerald-600 dark:text-[#1DB954]">
                        {formatToman(advReq.amount)}
                      </span>
                    </div>

                    {/* Payout Bank Details Box for Manager */}
                    <div className="p-3 rounded-xl bg-emerald-500/8 dark:bg-[#1DB954]/10 border border-emerald-500/30 dark:border-[#1DB954]/30 space-y-2">
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-1.5 text-emerald-700 dark:text-[#1DB954] font-bold text-[11px]">
                          <Landmark className="w-3.5 h-3.5" />
                          <span>اطلاعات حساب بانکی همکار جهت واریز</span>
                        </div>
                        {payoutBankName && (
                          <span className="text-[10px] px-2 py-0.5 rounded-md bg-emerald-500/15 text-emerald-700 dark:text-[#1DB954] font-bold">
                            {payoutBankName}
                          </span>
                        )}
                      </div>

                      {payoutCard || payoutIban ? (
                        <div className="space-y-1.5">
                          {payoutCard && (
                            <div className="flex items-center justify-between gap-2 bg-white dark:bg-[#181818] px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-[#2c2c2c]">
                              <span className="text-[11px] text-slate-500 dark:text-[#999]">شماره کارت:</span>
                              <div className="flex items-center gap-2">
                                <span dir="ltr" className="font-mono font-bold text-xs text-slate-900 dark:text-white tracking-wider">
                                  {formatCardNumber(payoutCard)}
                                </span>
                                <button
                                  type="button"
                                  onClick={() => handleCopyBankField(payoutCard, 'modal-card', 'شماره کارت')}
                                  className="p-1 rounded-md bg-slate-100 hover:bg-emerald-500/15 dark:bg-[#242424] dark:hover:bg-[#1DB954]/20 text-slate-600 dark:text-[#bbb] hover:text-emerald-600 dark:hover:text-[#1DB954] transition-colors cursor-pointer"
                                  title="کپی شماره کارت"
                                >
                                  {copiedBankKey === 'modal-card' ? (
                                    <Check className="w-3.5 h-3.5 text-emerald-500" />
                                  ) : (
                                    <Copy className="w-3.5 h-3.5" />
                                  )}
                                </button>
                              </div>
                            </div>
                          )}

                          {payoutIban && (
                            <div className="flex items-center justify-between gap-2 bg-white dark:bg-[#181818] px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-[#2c2c2c]">
                              <span className="text-[11px] text-slate-500 dark:text-[#999]">شماره شبا / حساب:</span>
                              <div className="flex items-center gap-2 min-w-0">
                                <span dir="ltr" className="font-mono font-bold text-[11px] text-slate-900 dark:text-white truncate">
                                  {payoutIban}
                                </span>
                                <button
                                  type="button"
                                  onClick={() => handleCopyBankField(payoutIban, 'modal-iban', 'شماره شبا / حساب')}
                                  className="p-1 rounded-md bg-slate-100 hover:bg-emerald-500/15 dark:bg-[#242424] dark:hover:bg-[#1DB954]/20 text-slate-600 dark:text-[#bbb] hover:text-emerald-600 dark:hover:text-[#1DB954] transition-colors shrink-0 cursor-pointer"
                                  title="کپی شماره شبا / حساب"
                                >
                                  {copiedBankKey === 'modal-iban' ? (
                                    <Check className="w-3.5 h-3.5 text-emerald-500" />
                                  ) : (
                                    <Copy className="w-3.5 h-3.5" />
                                  )}
                                </button>
                              </div>
                            </div>
                          )}

                          {payoutAccountNo && (
                            <div className="flex items-center justify-between gap-2 bg-white dark:bg-[#181818] px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-[#2c2c2c]">
                              <span className="text-[11px] text-slate-500 dark:text-[#999]">شماره حساب:</span>
                              <div className="flex items-center gap-2">
                                <span dir="ltr" className="font-mono font-bold text-[11px] text-slate-900 dark:text-white">
                                  {payoutAccountNo}
                                </span>
                                <button
                                  type="button"
                                  onClick={() => handleCopyBankField(payoutAccountNo, 'modal-acc', 'شماره حساب')}
                                  className="p-1 rounded-md bg-slate-100 hover:bg-emerald-500/15 dark:bg-[#242424] dark:hover:bg-[#1DB954]/20 text-slate-600 dark:text-[#bbb] hover:text-emerald-600 dark:hover:text-[#1DB954] transition-colors cursor-pointer"
                                  title="کپی شماره حساب"
                                >
                                  {copiedBankKey === 'modal-acc' ? (
                                    <Check className="w-3.5 h-3.5 text-emerald-500" />
                                  ) : (
                                    <Copy className="w-3.5 h-3.5" />
                                  )}
                                </button>
                              </div>
                            </div>
                          )}
                        </div>
                      ) : (
                        <div className="text-[11px] text-amber-600 dark:text-amber-400">
                          شماره کارت یا شماره حسابی برای این درخواست ثبت نشده است.
                        </div>
                      )}
                    </div>
                  </>
                );
              })()}
              <div>
                <span className="text-slate-500 dark:text-[#888] block mb-1">شرح علت:</span>
                <p className="text-slate-800 dark:text-white leading-relaxed bg-white dark:bg-[#181818] p-2 rounded-lg border border-slate-200 dark:border-[#282828]">
                  {reviewModalItem.item.reason}
                </p>
              </div>
            </div>

            {/* Decision Action Buttons */}
            <div className="space-y-3">
              <label className="text-xs font-semibold text-slate-700 dark:text-[#B3B3B3]">
                تصمیم مدیریت:
              </label>
              <div className="grid grid-cols-2 gap-3">
                <button
                  type="button"
                  onClick={() => setReviewAction('approved')}
                  className={`py-2 rounded-xl text-xs font-bold transition-all flex items-center justify-center gap-2 border ${
                    reviewAction === 'approved'
                      ? 'bg-emerald-500/20 text-emerald-600 dark:text-emerald-400 border-emerald-500 shadow-md'
                      : 'bg-slate-50 dark:bg-[#121212] text-slate-500 dark:text-[#888] border-slate-200 dark:border-[#2c2c2c] hover:text-slate-900 dark:hover:text-white'
                  }`}
                >
                  <Check className="w-4 h-4" />
                  <span>تایید درخواست</span>
                </button>

                <button
                  type="button"
                  onClick={() => setReviewAction('rejected')}
                  className={`py-2 rounded-xl text-xs font-bold transition-all flex items-center justify-center gap-2 border ${
                    reviewAction === 'rejected'
                      ? 'bg-rose-500/20 text-rose-600 dark:text-rose-400 border-rose-500 shadow-md'
                      : 'bg-slate-50 dark:bg-[#121212] text-slate-500 dark:text-[#888] border-slate-200 dark:border-[#2c2c2c] hover:text-slate-900 dark:hover:text-white'
                  }`}
                >
                  <X className="w-4 h-4" />
                  <span>رد درخواست</span>
                </button>
              </div>

              {/* If Advance is approved, allow modifying the approved amount */}
              {reviewModalItem.type === 'advance' && reviewAction === 'approved' && (
                <div>
                  <label className="block text-xs font-semibold text-slate-700 dark:text-[#B3B3B3] mb-1">
                    مبلغ تایید شده (تومان)
                  </label>
                  <input
                    type="text"
                    inputMode="numeric"
                    pattern="[0-9,]*"
                    dir="ltr"
                    value={formatMoneyInput(reviewApprovedAmount)}
                    onChange={(e) => setReviewApprovedAmount(formatMoneyInput(e.target.value))}
                    onFocus={(e) => handleNumericFocus(e, () => setReviewApprovedAmount(''))}
                    className="w-full h-10 px-3 bg-slate-50 dark:bg-[#121212] rounded-xl text-xs text-slate-900 dark:text-white border border-slate-200 dark:border-[#2c2c2c] focus:border-emerald-500 dark:focus:border-[#1DB954] focus:outline-none font-mono font-bold tabular-nums"
                  />
                </div>
              )}

              {/* Manager Note */}
              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-[#B3B3B3] mb-1">
                  توضیحات و پیام به پرسنل (اختیاری)
                </label>
                <textarea
                  value={reviewManagerNote}
                  onChange={(e) => setReviewManagerNote(e.target.value)}
                  placeholder="پیام یا توضیحات مرتبط با تایید یا رد درخواست..."
                  rows={2}
                  className="w-full p-2.5 bg-slate-50 dark:bg-[#121212] rounded-xl text-xs text-slate-900 dark:text-white border border-slate-200 dark:border-[#2c2c2c] focus:border-emerald-500 dark:focus:border-[#1DB954] focus:outline-none"
                />
              </div>
            </div>

            <div className="flex justify-end gap-3 pt-2">
              <button
                onClick={() => setReviewModalItem(null)}
                className="px-4 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 dark:bg-[#242424] dark:hover:bg-[#333] text-slate-700 dark:text-white text-xs font-bold"
              >
                انصراف
              </button>
              <button
                onClick={handleConfirmReview}
                disabled={isProcessingReview}
                className="px-6 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 dark:bg-[#1DB954] dark:hover:bg-[#1ed760] text-white dark:text-black text-xs font-bold shadow-lg shadow-emerald-600/20 dark:shadow-[#1DB954]/25 disabled:opacity-50"
              >
                {isProcessingReview ? 'در حال ثبت...' : 'ثبت تصمیم نهایی'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ------------------------------------------------------------- */}
      {/* 6. LOGOUT CONFIRMATION MODAL */}
      {/* ------------------------------------------------------------- */}
      {showLogoutConfirm && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/50 dark:bg-black/80 backdrop-blur-sm">
          <div className="bg-white dark:bg-[#181818] border border-slate-200 dark:border-[#282828] w-full max-w-sm rounded-2xl p-6 text-center space-y-4 shadow-2xl">
            <div className="w-12 h-12 rounded-full bg-rose-500/15 text-rose-600 dark:text-rose-400 flex items-center justify-center mx-auto">
              <LogOut className="w-6 h-6" />
            </div>
            <div>
              <h3 className="text-base font-bold text-slate-900 dark:text-white">خروج از حساب کاربری</h3>
              <p className="text-xs text-slate-500 dark:text-[#888] mt-1">
                آیا از خروج از نشست کاربری فعلی خود در سامانه اطمینان دارید؟
              </p>
            </div>
            <div className="flex items-center justify-center gap-3 pt-2">
              <button
                onClick={() => setShowLogoutConfirm(false)}
                className="px-4 py-2 rounded-xl bg-slate-100 dark:bg-[#282828] hover:bg-slate-200 dark:hover:bg-[#333] text-slate-700 dark:text-white text-xs font-bold"
              >
                انصراف
              </button>
              <button
                onClick={() => {
                  setShowLogoutConfirm(false);
                  onLogout();
                }}
                className="px-5 py-2 rounded-xl bg-rose-600 hover:bg-rose-500 text-white text-xs font-bold shadow-lg shadow-rose-600/30"
              >
                بله، خروج
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
