import React, { useState } from 'react';
import {
  X,
  Phone,
  Send,
  Instagram,
  Globe,
  Mail,
  User,
  Clock,
  AlertTriangle,
  Sparkles,
  MessageSquare,
  Plus,
  Star,
  CheckCircle,
  ExternalLink,
  Edit2,
  Trash2,
  RefreshCw,
  Copy,
  Check,
  GitMerge,
  FileCheck2,
  Hash,
  DollarSign,
  PackageCheck,
  Building2,
  ArrowRight,
  Calendar,
  AlertCircle,
  Minus,
  Maximize2,
  Minimize2,
  Lock,
  Unlock,
} from 'lucide-react';
import { Customer, CustomerReport, Personnel, NegotiationStatus, ChannelType, CustomerContact, AuthUser, CustomerPhoneOption, DuplicateCheckResult, ReportCommissionType } from '../types';
import { checkDuplicateContact, deleteCustomerReport } from '../api';
import { EditCustomerReportModal } from './EditCustomerReportModal';
import { PersonnelAvatar } from './PersonnelAvatar';
import {
  formatTimeRemaining,
  formatPersianDate,
  formatPersianDateTime,
  getStatusTheme,
  formatToman,
  formatStatusLabel,
  formatFollowupRelativeBadge,
  formatDisplayDateOnly,
  getCustomerPhoneOptions,
  formatFollowupDateTime,
  toPersianDigits,
  isPersonnelActive,
  isPersonnelNeverExpiring,
  isCustomerNeverExpiring,
  formatMoneyInput,
  handleNumericFocus,
} from '../utils';
import { PersianDatePicker } from './PersianDatePicker';
import { FreePoolDuplicateAlert } from './FreePoolDuplicateAlert';
import {
  ContractCommissionSection,
  UnitItemDraft,
  createEmptyUnitItemDraft,
  parseUnitDraftsToPayload,
} from './ContractCommissionSection';

interface CustomerDetailModalProps {
  customer: Customer | null;
  isOpen: boolean;
  onClose: () => void;
  onAddReport: (report: Partial<CustomerReport>) => Promise<void>;
  onReassign: (customerId: string, marketerId: string, marketerName: string, days: number) => Promise<void>;
  onEdit: (customer: Customer) => void;
  onDelete: (customerId: string) => void;
  onOpenMerge?: (customerId: string) => void;
  onAddContact?: (contact: Partial<CustomerContact>) => Promise<void>;
  onClaimFreeCustomer?: (customerId: string, targetMarketerId?: string, targetMarketerName?: string) => Promise<void>;
  justClaimedFromDuplicate?: boolean;
  personnelList: Personnel[];
  currentPersonnel: Personnel | null;
  currentUser?: AuthUser | null;
  isAdmin?: boolean;
  isSuperAdmin?: boolean;
  isMinimized?: boolean;
  onToggleMinimize?: () => void;
  isPopup?: boolean;
  enableUnitSalesCommission?: boolean;
  tenantUnitSalesMap?: Record<string, boolean>;
  highlightReportTarget?: { reportId: string; nonce: number } | null;
  isLoadingDetails?: boolean;
  loadError?: string | null;
  onRetryLoadDetails?: () => void;
}

export const CustomerDetailModal: React.FC<CustomerDetailModalProps> = ({
  customer,
  isOpen,
  onClose,
  onAddReport,
  onReassign,
  onEdit,
  onDelete,
  onOpenMerge,
  onAddContact,
  onClaimFreeCustomer,
  justClaimedFromDuplicate = false,
  personnelList,
  currentPersonnel,
  currentUser,
  isAdmin,
  isSuperAdmin = false,
  isMinimized = false,
  onToggleMinimize,
  isPopup = true,
  enableUnitSalesCommission = false,
  tenantUnitSalesMap,
  highlightReportTarget = null,
  isLoadingDetails = false,
  loadError = null,
  onRetryLoadDetails,
}) => {
  const userIsAdmin = Boolean(
    isAdmin ||
    currentUser?.is_admin ||
    currentUser?.app_role === 'admin' ||
    currentPersonnel?.role === 'admin'
  );

  // Compute latest report and effective next follow-up date (Single Source of Truth)
  const latestReport = React.useMemo(() => {
    if (!Array.isArray(customer?.reports) || customer.reports.length === 0) return null;
    return [...customer.reports].sort(
      (a, b) => new Date(b.date_created || 0).getTime() - new Date(a.date_created || 0).getTime()
    )[0];
  }, [customer?.reports]);

  const effectiveNextFollowup = latestReport
    ? latestReport.next_followup_date || null
    : customer?.next_followup_date || null;

  const followupBadge = React.useMemo(() => {
    return formatFollowupRelativeBadge(effectiveNextFollowup);
  }, [effectiveNextFollowup]);

  // New report form state
  const [showAddReport, setShowAddReport] = useState(false);
  const [editingReportItem, setEditingReportItem] = useState<CustomerReport | null>(null);
  const [deletingReportItem, setDeletingReportItem] = useState<CustomerReport | null>(null);
  const [isDeletingReport, setIsDeletingReport] = useState(false);
  const [deleteReportError, setDeleteReportError] = useState<string | null>(null);
  const customerPhoneOptions = React.useMemo(() => getCustomerPhoneOptions(customer), [customer]);
  const [customerNegotiatorName, setCustomerNegotiatorName] = useState(''); // EMPTY by default as requested
  const [staffNegotiatorName, setStaffNegotiatorName] = useState(
    currentPersonnel?.name || currentUser?.name || customer?.assigned_marketer_name || 'کارشناس'
  );
  const [negotiationPhone, setNegotiationPhone] = useState(customerPhoneOptions[0]?.number || '');
  const [isCustomPhone, setIsCustomPhone] = useState(customerPhoneOptions.length === 0);
  const [reportText, setReportText] = useState('');
  const [negotiationScore, setNegotiationScore] = useState<number>(7);
  const [negotiationStatus, setNegotiationStatus] = useState<NegotiationStatus>(
    (customer?.status || 'تماس برقرار نشده') as NegotiationStatus
  );
  const [nextFollowupDate, setNextFollowupDate] = useState(() => {
    // Default to 2 hours from now
    return new Date(Date.now() + 2 * 60 * 60 * 1000).toISOString();
  });
  const [reportError, setReportError] = useState<string | null>(null);

  React.useEffect(() => {
    if (customer?.status) {
      setNegotiationStatus(customer.status);
    }
  }, [customer?.id, customer?.status]);

  // Sync phone when customer or phoneOptions change
  React.useEffect(() => {
    if (customerPhoneOptions.length > 0) {
      setNegotiationPhone(customerPhoneOptions[0].number);
      setIsCustomPhone(false);
    } else {
      setNegotiationPhone('');
      setIsCustomPhone(true);
    }
  }, [customerPhoneOptions]);

  // Contract / Invoice fields
  const [contractNumber, setContractNumber] = useState('');
  const [contractDate, setContractDate] = useState(new Date().toISOString().split('T')[0]);
  const [contractItems, setContractItems] = useState('');
  const [contractAmount, setContractAmount] = useState<string>('');
  const [commissionType, setCommissionType] = useState<ReportCommissionType>('percentage');
  const [unitItems, setUnitItems] = useState<UnitItemDraft[]>([createEmptyUnitItemDraft()]);
  const [submittingReport, setSubmittingReport] = useState(false);

  const unitSalesEnabledForCustomer = React.useMemo(() => {
    const custTenant = customer?.tenant_id ? String(customer.tenant_id) : '';
    if (custTenant && tenantUnitSalesMap && tenantUnitSalesMap[custTenant] !== undefined) {
      return Boolean(tenantUnitSalesMap[custTenant]);
    }
    return Boolean(enableUnitSalesCommission);
  }, [customer?.tenant_id, tenantUnitSalesMap, enableUnitSalesCommission]);

  React.useEffect(() => {
    if (!unitSalesEnabledForCustomer && commissionType === 'unit') {
      setCommissionType('percentage');
    }
  }, [unitSalesEnabledForCustomer, commissionType]);

  // Quick Add Contact form state
  const [showAddContact, setShowAddContact] = useState(false);
  const [newContactType, setNewContactType] = useState<ChannelType>('mobile');
  const [newContactValue, setNewContactValue] = useState('');
  const [newContactName, setNewContactName] = useState('');
  const [newContactRole, setNewContactRole] = useState('');
  const [addingContact, setAddingContact] = useState(false);
  const [addContactError, setAddContactError] = useState<string | null>(null);
  const [addContactSuccess, setAddContactSuccess] = useState<string | null>(null);
  const [newContactDuplicate, setNewContactDuplicate] = useState<DuplicateCheckResult | null>(null);
  const [checkingNewContact, setCheckingNewContact] = useState(false);
  const [transferringCustomerId, setTransferringCustomerId] = useState<string | null>(null);
  const quickContactDebounceRef = React.useRef<ReturnType<typeof setTimeout> | null>(null);
  const reportsSectionRef = React.useRef<HTMLDivElement | null>(null);
  const reportElementRefs = React.useRef<Record<string, HTMLDivElement | null>>({});
  const lastHighlightedNonceRef = React.useRef<number | null>(null);
  const highlightTimersRef = React.useRef<Array<ReturnType<typeof setTimeout>>>([]);
  const [flashingReportId, setFlashingReportId] = useState<string | null>(null);

  // Clean up highlight timers on unmount
  React.useEffect(() => {
    return () => {
      highlightTimersRef.current.forEach((t) => clearTimeout(t));
      highlightTimersRef.current = [];
    };
  }, []);

  // Scroll to target report & trigger Telegram-style background highlight flash
  React.useEffect(() => {
    if (!isOpen || isMinimized || !highlightReportTarget?.reportId) return;
    if (lastHighlightedNonceRef.current === highlightReportTarget.nonce) return;

    const targetId = String(highlightReportTarget.reportId);
    const reportsArr = Array.isArray(customer?.reports) ? customer.reports : [];
    const hasTarget = reportsArr.some((r) => String(r.id) === targetId);
    if (!hasTarget) return;

    lastHighlightedNonceRef.current = highlightReportTarget.nonce;

    // Clear any previous flash timers
    highlightTimersRef.current.forEach((t) => clearTimeout(t));
    highlightTimersRef.current = [];
    setFlashingReportId(null);

    const scrollTimer = setTimeout(() => {
      const el = reportElementRefs.current[targetId];
      if (el) {
        el.scrollIntoView({ behavior: 'smooth', block: 'center' });
      }
      const flashStartTimer = setTimeout(() => {
        setFlashingReportId(targetId);
        const flashEndTimer = setTimeout(() => {
          setFlashingReportId((curr) => (curr === targetId ? null : curr));
        }, 2500);
        highlightTimersRef.current.push(flashEndTimer);
      }, 220);
      highlightTimersRef.current.push(flashStartTimer);
    }, 120);

    highlightTimersRef.current.push(scrollTimer);
  }, [highlightReportTarget, isOpen, isMinimized, customer?.id, customer?.reports]);

  React.useEffect(() => {
    if (justClaimedFromDuplicate && isOpen && !isMinimized) {
      const t = setTimeout(() => {
        reportsSectionRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
      }, 150);
      return () => clearTimeout(t);
    }
  }, [justClaimedFromDuplicate, isOpen, isMinimized, customer?.id]);

  React.useEffect(() => {
    if (!showAddContact) {
      setNewContactDuplicate(null);
      setCheckingNewContact(false);
      return;
    }
    if (quickContactDebounceRef.current) {
      clearTimeout(quickContactDebounceRef.current);
    }
    const trimmed = newContactValue.trim();
    if (trimmed.length < 4) {
      setNewContactDuplicate(null);
      setCheckingNewContact(false);
      return;
    }
    setCheckingNewContact(true);
    quickContactDebounceRef.current = setTimeout(async () => {
      try {
        const res = await checkDuplicateContact(trimmed, newContactType, customer?.id);
        setNewContactDuplicate(res.isDuplicate ? res : null);
      } catch {
        setNewContactDuplicate(null);
      } finally {
        setCheckingNewContact(false);
      }
    }, 400);
    return () => {
      if (quickContactDebounceRef.current) {
        clearTimeout(quickContactDebounceRef.current);
      }
    };
  }, [showAddContact, newContactValue, newContactType, customer?.id]);

  const isFreePoolDup = (dup?: DuplicateCheckResult | null) =>
    Boolean(dup && (dup.isFreePool || dup.conflictType === 'expired'));

  const handleConfirmQuickContactTransfer = async (targetCustomerId: string) => {
    if (!onClaimFreeCustomer || transferringCustomerId) return;
    setAddContactError(null);
    setTransferringCustomerId(targetCustomerId);
    try {
      await onClaimFreeCustomer(
        targetCustomerId,
        currentPersonnel?.id || currentUser?.id,
        currentPersonnel?.name || currentUser?.name
      );
      setShowAddContact(false);
      setNewContactValue('');
      setNewContactName('');
      setNewContactRole('');
      setNewContactDuplicate(null);
    } catch (err: any) {
      setAddContactError(err?.message || 'خطا در انتقال مالکیت پرونده');
    } finally {
      setTransferringCustomerId(null);
    }
  };

  // Reassignment state
  const activePersonnelList = React.useMemo(
    () => (Array.isArray(personnelList) ? personnelList : []).filter((p) => isPersonnelActive(p)),
    [personnelList]
  );
  const [showReassignBox, setShowReassignBox] = useState(false);
  const [selectedMarketerId, setSelectedMarketerId] = useState(activePersonnelList[0]?.id || '');
  const [reassignDays, setReassignDays] = useState(7);
  const [reassigning, setReassigning] = useState(false);
  const [reassignError, setReassignError] = useState<string | null>(null);
  const [copiedVal, setCopiedVal] = useState<string | null>(null);

  React.useEffect(() => {
    if (!activePersonnelList.length) return;
    const isValid = activePersonnelList.some((p) => String(p.id) === String(selectedMarketerId));
    if (!isValid) {
      const differentColleague = activePersonnelList.find(
        (p) => String(p.id) !== String(customer?.assigned_marketer_id || '')
      );
      setSelectedMarketerId((differentColleague || activePersonnelList[0]).id);
    }
  }, [activePersonnelList, selectedMarketerId, customer?.assigned_marketer_id, showReassignBox]);

  if (!isOpen || !customer) return null;

  const handleCopy = (text: string) => {
    navigator.clipboard.writeText(text);
    setCopiedVal(text);
    setTimeout(() => setCopiedVal(null), 1500);
  };

  const timer = formatTimeRemaining(customer.assignment_deadline);
  const hideExpiryForViewer = !userIsAdmin && isPersonnelNeverExpiring(currentPersonnel);
  const customerNeverExpires = isCustomerNeverExpiring(customer, personnelList, currentPersonnel);
  const showExpiredStyle = customer.status !== 'لیست سیاه' && !customerNeverExpires && !hideExpiryForViewer && timer.isExpired;
  const statusTheme = getStatusTheme(customer.status);

  const isUnclaimedFreeCustomer =
    customer.status !== 'لیست سیاه' &&
    !customerNeverExpires &&
    (!customer.assigned_marketer_id ||
      customer.assigned_marketer_name === 'تخصیص نیافته' ||
      Boolean(customer.is_expired) ||
      timer.isExpired);

  const isFreeContactsLocked =
    !userIsAdmin &&
    !justClaimedFromDuplicate &&
    (isUnclaimedFreeCustomer || Boolean((customer as any).contacts_masked));

  const safeLandlineNumbers = Array.isArray(customer.landline_numbers) ? customer.landline_numbers : [];
  const safeManagerPhones = Array.isArray(customer.manager_phones) ? customer.manager_phones : [];
  const safeNegotiatorPhones = Array.isArray(customer.negotiator_phones) ? customer.negotiator_phones : [];
  const safeTelegramIds = Array.isArray(customer.telegram_ids) ? customer.telegram_ids : [];
  const safeInstagramIds = Array.isArray(customer.instagram_ids) ? customer.instagram_ids : [];
  const safeWebsites = Array.isArray(customer.websites) ? customer.websites : [];
  const safeContacts = Array.isArray(customer.contacts) ? customer.contacts : [];
  const safeReports = Array.isArray(customer.reports) ? customer.reports : [];

  const handleReportSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setReportError(null);

    if (!reportText.trim()) {
      setReportError('لطفاً شرح گزارش مذاکره را وارد کنید.');
      return;
    }

    if (!negotiationPhone.trim()) {
      setReportError('لطفاً شماره تماس مذاکره را انتخاب یا وارد کنید.');
      return;
    }

    // Validation: Next followup date/time cannot be in the past!
    if (nextFollowupDate) {
      const followupTime = new Date(nextFollowupDate).getTime();
      if (isNaN(followupTime)) {
        setReportError('فرمت تاریخ و ساعت پیگیری بعدی نامعتبر است.');
        return;
      }
      if (followupTime <= Date.now()) {
        setReportError('تاریخ و ساعت پیگیری بعدی نمی‌تواند در گذشته باشد. لطفاً ساعت و زمان پیگیری را برای ساعتی در آینده تنظیم کنید.');
        return;
      }
    }

    const isContract = negotiationStatus === 'قرارداد / فاکتور' || negotiationStatus === 'قرارداد';
    const effectiveCommType: ReportCommissionType =
      isContract && unitSalesEnabledForCustomer ? commissionType : 'percentage';
    const parsedUnitItems =
      isContract && effectiveCommType === 'unit'
        ? parseUnitDraftsToPayload(unitItems)
        : [];

    if (isContract && effectiveCommType === 'unit' && parsedUnitItems.length === 0) {
      setReportError('برای فروش تعدادی، وارد کردن حداقل یک ردیف محصول با نام، تعداد (بیشتر از ۰) و مبلغ پورسانت الزامی است.');
      return;
    }

    setSubmittingReport(true);
    try {
      const finalNegotiator = userIsAdmin
        ? (staffNegotiatorName || currentPersonnel?.name || currentUser?.name || 'مدیر')
        : (currentPersonnel?.name || currentUser?.name || customer.assigned_marketer_name || 'کارشناس پیگیری');

      const numericAmount = contractAmount ? parseFloat(contractAmount.replace(/,/g, '')) : undefined;

      await onAddReport({
        customer_id: customer.id,
        negotiator_name: finalNegotiator,
        customer_negotiator_name: customerNegotiatorName.trim() || undefined,
        negotiation_phone: negotiationPhone.trim(),
        report_text: reportText.trim(),
        negotiation_score: negotiationScore,
        next_followup_date: nextFollowupDate ? new Date(nextFollowupDate).toISOString() : '',
        negotiation_status: negotiationStatus,
        contract_number: isContract && contractNumber ? contractNumber.trim() : undefined,
        contract_date: isContract && contractDate ? contractDate : undefined,
        contract_items: isContract && contractItems ? contractItems.trim() : undefined,
        contract_amount: isContract && !isNaN(numericAmount as number) ? numericAmount : undefined,
        commission_type: isContract ? effectiveCommType : undefined,
        unit_commission_items: isContract && effectiveCommType === 'unit' ? parsedUnitItems : undefined,
      });

      setCustomerNegotiatorName('');
      setReportText('');
      setContractNumber('');
      setContractItems('');
      setContractAmount('');
      setCommissionType('percentage');
      setUnitItems([createEmptyUnitItemDraft()]);
      setReportError(null);
      setShowAddReport(false);
    } catch (err: any) {
      setReportError('خطا در ثبت گزارش: ' + err.message);
    } finally {
      setSubmittingReport(false);
    }
  };

  const handleReassignSubmit = async () => {
    setReassignError(null);
    const effectiveId = selectedMarketerId || activePersonnelList[0]?.id || '';
    const marketer =
      activePersonnelList.find((p) => String(p.id) === String(effectiveId)) ||
      personnelList.find((p) => String(p.id) === String(effectiveId));

    if (!marketer) {
      setReassignError('لطفاً یک همکار معتبر از لیست انتخاب کنید.');
      return;
    }

    setReassigning(true);
    try {
      await onReassign(customer.id, marketer.id, marketer.name, reassignDays);
      setReassignError(null);
      setShowReassignBox(false);
    } catch (err: any) {
      setReassignError('خطا در تغییر همکار: ' + (err?.message || 'خطای نامشخص در ارتباط با سرور'));
    } finally {
      setReassigning(false);
    }
  };

  const handleQuickAddContact = async (e: React.FormEvent) => {
    e.preventDefault();
    setAddContactError(null);
    setAddContactSuccess(null);
    if (!newContactValue.trim()) {
      setAddContactError('لطفاً مقدار یا شماره تماس را وارد کنید.');
      return;
    }
    if (isFreePoolDup(newContactDuplicate)) {
      setAddContactError('این شماره در مشتریان آزاد وجود دارد. برای مشاهده گزارش‌های قبلی، انتقال مالکیت را در باکس زیر تأیید کنید.');
      return;
    }
    if (newContactDuplicate?.conflictType === 'active_marketer') {
      setAddContactError(newContactDuplicate.message || 'این شماره در اختیار بازاریاب دیگری است.');
      return;
    }
    setAddingContact(true);
    try {
      if (onAddContact) {
        await onAddContact({
          customer_id: customer.id,
          channel_type: newContactType,
          value: newContactValue.trim(),
          contact_name: newContactName.trim(),
          contact_role: newContactRole.trim(),
        });
      }
      setNewContactValue('');
      setNewContactName('');
      setNewContactRole('');
      setAddContactSuccess('شماره جدید با موفقیت به پرونده مشتری افزوده شد.');
      setTimeout(() => {
        setAddContactSuccess(null);
        setShowAddContact(false);
      }, 1500);
    } catch (err: any) {
      setAddContactError(err.message || 'خطا در ثبت شماره جدید');
    } finally {
      setAddingContact(false);
    }
  };

  const content = (
    <div className="w-full max-w-6xl mx-auto space-y-6 text-slate-900 dark:text-white font-sans">
      {/* Customer Header Card */}
      <div className="p-4 sm:p-5 bg-white dark:bg-[#181818] border border-slate-200 dark:border-[#282828] rounded-2xl shadow-sm flex flex-wrap items-center justify-between gap-3 sm:gap-4 sticky top-0 z-20 backdrop-blur-md">
          <div className="flex items-center gap-3 sm:gap-4 min-w-0">
            <div className="w-11 h-11 sm:w-12 sm:h-12 rounded-xl bg-slate-100 dark:bg-[#282828] border border-slate-300 dark:border-[#3e3e3e] flex items-center justify-center text-emerald-600 dark:text-[#1DB954] font-black text-xl flex-shrink-0">
              {(customer.manager_name?.trim() || customer.negotiator_name?.trim() || customer.company_name?.trim() || 'م').charAt(0)}
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-2 sm:gap-3 flex-wrap">
                {/* Main Heading: Business Owner's Name */}
                <h2 className="text-base sm:text-xl font-extrabold text-slate-900 dark:text-white truncate">
                  {customer.manager_name?.trim() || customer.negotiator_name?.trim() || 'صاحب کسب و کار (نامشخص)'}
                </h2>
                {/* Status indicator */}
                <div
                  className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-xs font-bold border ${statusTheme.bg} ${statusTheme.color}`}
                >
                  <span className={`w-2 h-2 rounded-full ${statusTheme.dot}`} />
                  <span>{formatStatusLabel(customer.status)}</span>
                </div>
                {customer.is_ecommerce && (
                  <span className="text-[11px] px-2 py-0.5 rounded bg-emerald-100 text-emerald-800 dark:bg-[#1DB954]/15 dark:text-[#1DB954] font-medium border border-emerald-300 dark:border-[#1DB954]/30">
                    فروشگاه آنلاین
                  </span>
                )}
              </div>

              {/* Sub-Heading: Business / Company Name and Details */}
              <div className="flex items-center gap-1.5 text-xs text-emerald-600 dark:text-[#1DB954] font-medium mt-1 flex-wrap">
                <Building2 className="w-3.5 h-3.5 text-emerald-600 dark:text-[#1DB954] flex-shrink-0" />
                <span className="text-slate-900 dark:text-white font-bold">{customer.company_name}</span>
                <span className="text-slate-400 dark:text-[#555]">·</span>
                <span className="text-slate-600 dark:text-[#A7A7A7]">{customer.business_type || 'حوزه فعالیت نامشخص'}</span>
                {(customer.province || customer.city) && (
                  <>
                    <span className="text-slate-400 dark:text-[#555]">·</span>
                    <span className="text-slate-600 dark:text-[#A7A7A7]">{customer.province}{customer.city ? `، ${customer.city}` : ''}</span>
                  </>
                )}
              </div>
            </div>
          </div>

          <div className="flex items-center gap-1.5 sm:gap-2">
            {userIsAdmin && onOpenMerge && (
              <button
                type="button"
                onClick={() => onOpenMerge(customer.id)}
                className="p-2 rounded-full bg-slate-100 hover:bg-emerald-500 text-slate-600 hover:text-white dark:bg-[#282828] dark:hover:bg-[#1DB954] dark:text-[#B3B3B3] dark:hover:text-black transition-colors cursor-pointer"
                title="ادغام این مشتری با پرونده دیگر"
              >
                <GitMerge className="w-4 h-4" />
              </button>
            )}
            {!isFreeContactsLocked && (
              <>
                <button
                  type="button"
                  onClick={() => onEdit(customer)}
                  className="p-2 rounded-full bg-slate-100 hover:bg-slate-200 text-slate-600 hover:text-slate-900 dark:bg-[#282828] dark:hover:bg-[#333333] dark:text-[#B3B3B3] dark:hover:text-white transition-colors cursor-pointer"
                  title="ویرایش پرونده"
                >
                  <Edit2 className="w-4 h-4" />
                </button>
                <button
                  type="button"
                  onClick={() => {
                    if (confirm('آیا از حذف پرونده این مشتری اطمینان دارید؟ تمامی گزارش‌های پیگیری نیز حذف خواهند شد.')) {
                      onDelete(customer.id);
                      onClose();
                    }
                  }}
                  className="p-2 rounded-full bg-slate-100 hover:bg-red-100 text-slate-500 hover:text-red-600 dark:bg-[#282828] dark:hover:bg-red-950/60 dark:text-[#A7A7A7] dark:hover:text-red-400 transition-colors cursor-pointer"
                  title="حذف مشتری"
                >
                  <Trash2 className="w-4 h-4" />
                </button>
              </>
            )}

            {/* Minimize Button */}
            {onToggleMinimize && (
              <button
                type="button"
                onClick={onToggleMinimize}
                className="p-2 rounded-full bg-slate-100 hover:bg-slate-200 text-slate-600 hover:text-slate-900 dark:bg-[#282828] dark:hover:bg-[#333333] dark:text-[#B3B3B3] dark:hover:text-white transition-colors cursor-pointer"
                title="کمینه‌سازی (Minimize) پرونده"
              >
                <Minus className="w-4 h-4" />
              </button>
            )}

            {/* Close Button */}
            <button
              type="button"
              onClick={onClose}
              className="h-8 px-2.5 sm:px-3 rounded-full bg-slate-100 hover:bg-slate-200 text-slate-600 dark:bg-[#282828] dark:hover:bg-[#333333] dark:text-[#B3B3B3] dark:hover:text-white text-xs font-bold transition-colors cursor-pointer flex items-center gap-1"
              title="بستن پرونده"
            >
              <span className="hidden sm:inline">بستن</span>
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>

        {/* Scrollable Content Body */}
        <div className="space-y-6">
          {/* Top Info Grid: Marketer Assignment & Next Follow-up Date (Based on Latest Report) */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {/* Marketer Assignment Bar & Expiration Timer */}
            <div
              className={`p-4 rounded-xl border flex flex-wrap items-center justify-between gap-4 ${
                showExpiredStyle
                  ? 'bg-red-50 dark:bg-[#E22134]/10 border-red-200 dark:border-[#E22134]/30'
                  : 'bg-slate-50 dark:bg-[#141414] border-slate-200 dark:border-[#282828]'
              }`}
            >
              <div className="flex items-center gap-3">
                <div
                  className={`w-9 h-9 rounded-full flex items-center justify-center ${
                    showExpiredStyle ? 'bg-red-100 text-red-600 dark:bg-[#E22134]/20 dark:text-[#E22134]' : 'bg-slate-200 text-emerald-600 dark:bg-[#282828] dark:text-[#1DB954]'
                  }`}
                >
                  <Clock className="w-5 h-5" />
                </div>
                <div>
                  <div className="text-xs text-slate-500 dark:text-[#A7A7A7]">بازاریاب متصل به مشتری</div>
                  <div className="text-sm font-bold text-slate-900 dark:text-white flex items-center gap-2 flex-wrap">
                    <span className="inline-flex items-center gap-1.5">
                      {customer.assigned_marketer_name && customer.assigned_marketer_name !== 'تخصیص نیافته' && (
                        <PersonnelAvatar
                          name={customer.assigned_marketer_name}
                          personnelId={customer.assigned_marketer_id}
                          personnelList={personnelList}
                          size="sm"
                        />
                      )}
                      <span>{customer.assigned_marketer_name || 'تخصیص نیافته'}</span>
                    </span>
                    {!hideExpiryForViewer && (
                      customerNeverExpires ? (
                        <span className="text-xs px-2.5 py-0.5 rounded-full font-bold bg-teal-500/15 text-teal-700 dark:text-teal-300 border border-teal-500/30">
                          بدون انقضا
                        </span>
                      ) : (
                        <span className={`text-xs px-2.5 py-0.5 rounded-full font-mono ${timer.badgeClass}`}>
                          {timer.text}
                        </span>
                      )
                    )}
                  </div>
                </div>
              </div>

              {/* Reassign action (Admin only) */}
              {userIsAdmin && (
                <button
                  onClick={() => {
                    setReassignError(null);
                    setShowReassignBox(!showReassignBox);
                  }}
                  className="flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-white hover:bg-slate-100 text-slate-800 dark:bg-[#282828] dark:hover:bg-[#333333] text-xs font-semibold dark:text-white transition-all hover:scale-105 border border-slate-300 dark:border-[#3e3e3e] shadow-xs cursor-pointer"
                >
                  <RefreshCw className="w-3.5 h-3.5 text-emerald-600 dark:text-[#1DB954]" />
                  <span>تغییر همکار</span>
                </button>
              )}
            </div>

            {/* Next Follow-up Date (Single Source of Truth: Latest Report) */}
            <div className="p-4 rounded-xl border bg-slate-50 dark:bg-[#141414] border-slate-200 dark:border-[#282828] flex items-center justify-between gap-3">
              <div className="flex items-center gap-3 min-w-0">
                <div className={`w-9 h-9 rounded-full flex items-center justify-center flex-shrink-0 ${
                  followupBadge.isToday
                    ? 'bg-emerald-100 text-emerald-700 dark:bg-[#1DB954]/20 dark:text-[#1DB954]'
                    : followupBadge.isOverdue
                    ? 'bg-rose-100 text-rose-700 dark:bg-[#E22134]/20 dark:text-[#E22134]'
                    : 'bg-emerald-50 text-emerald-600 dark:bg-[#282828] dark:text-[#1DB954]'
                }`}>
                  <Calendar className="w-5 h-5" />
                </div>
                <div className="min-w-0">
                  <div className="text-xs text-slate-500 dark:text-[#A7A7A7] flex items-center gap-1.5">
                    <span className="font-medium">موعد پیگیری بعدی</span>
                    <span className="text-[10px] px-1.5 py-0.5 rounded bg-slate-200 dark:bg-[#242424] text-slate-700 dark:text-[#999] font-medium">
                      {latestReport ? 'بر اساس آخرین گزارش' : 'ثبت اولیه پرونده'}
                    </span>
                  </div>
                  <div className="text-sm font-bold text-slate-900 dark:text-white flex items-center gap-2 mt-0.5">
                    <span className="font-mono">
                      {effectiveNextFollowup ? formatPersianDate(effectiveNextFollowup) : 'بدون موعد پیگیری'}
                    </span>
                    <span className={`text-[11px] px-2 py-0.5 rounded-full ${followupBadge.badgeClass}`}>
                      {followupBadge.text}
                    </span>
                  </div>
                  {latestReport ? (
                    <div className="text-[11px] text-slate-500 dark:text-[#777] flex items-center gap-1.5 truncate mt-0.5">
                      <span>ثبت‌شده توسط</span>
                      <PersonnelAvatar
                        name={latestReport.negotiator_name}
                        userId={latestReport.created_by}
                        personnelList={personnelList}
                        size="2xs"
                      />
                      <span className="font-semibold text-slate-700 dark:text-[#ccc] truncate">
                        {latestReport.negotiator_name || 'کارشناس'}
                      </span>
                      <span className="shrink-0">({formatDisplayDateOnly(latestReport.date_created)})</span>
                    </div>
                  ) : (
                    <div className="text-[11px] text-slate-400 dark:text-[#666] truncate mt-0.5">
                      هنوز گزارش جدیدی ثبت نشده است
                    </div>
                  )}
                </div>
              </div>
            </div>
          </div>

          {/* Reassign Box Drawer */}
          {showReassignBox && (
            <div className="p-4 rounded-xl bg-slate-100 dark:bg-[#202020] border border-slate-300 dark:border-[#333333] space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="text-xs font-bold text-slate-900 dark:text-white flex items-center gap-2">
                  <RefreshCw className="w-4 h-4 text-emerald-600 dark:text-[#1DB954]" />
                  <span>تخصیص مشتری به همکار دیگر با مهلت زمانی جدید</span>
                </div>
                <button
                  type="button"
                  disabled={reassigning}
                  onClick={handleReassignSubmit}
                  className="px-3.5 py-1.5 rounded-lg bg-[#1DB954] hover:bg-[#1ED760] text-black font-bold text-xs transition-colors shadow-sm cursor-pointer disabled:opacity-50"
                >
                  {reassigning ? 'در حال ثبت...' : 'تأیید تخصیص و ریست مهلت'}
                </button>
              </div>
              {reassignError && (
                <div className="p-3 rounded-lg bg-rose-50 dark:bg-red-950/60 border border-rose-300 dark:border-red-500/40 text-rose-800 dark:text-red-200 text-xs font-medium leading-relaxed flex items-start gap-2">
                  <AlertCircle className="w-4 h-4 text-rose-600 dark:text-red-400 flex-shrink-0 mt-0.5" />
                  <span className="break-words whitespace-pre-wrap">{reassignError}</span>
                </div>
              )}
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block text-[11px] text-slate-600 dark:text-[#A7A7A7] mb-1">انتخاب همکار جدید</label>
                  <select
                    value={selectedMarketerId}
                    onChange={(e) => {
                      setSelectedMarketerId(e.target.value);
                      setReassignError(null);
                    }}
                    className="w-full h-9 px-2.5 bg-white dark:bg-[#282828] border border-slate-300 dark:border-transparent rounded text-xs text-slate-900 dark:text-white focus:outline-none focus:ring-1 focus:ring-emerald-500"
                  >
                    {activePersonnelList.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.name} ({p.role === 'marketer' ? 'بازاریاب' : 'پرسنل'})
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-[11px] text-slate-600 dark:text-[#A7A7A7] mb-1">مدت مهلت زمانی جدید</label>
                  <select
                    value={reassignDays}
                    onChange={(e) => setReassignDays(Number(e.target.value))}
                    className="w-full h-9 px-2.5 bg-white dark:bg-[#282828] border border-slate-300 dark:border-transparent rounded text-xs text-slate-900 dark:text-white focus:outline-none focus:ring-1 focus:ring-emerald-500"
                  >
                    <option value={3}>۳ روز</option>
                    <option value={7}>۷ روز (استاندارد)</option>
                    <option value={14}>۱۴ روز</option>
                    <option value={30}>۳۰ روز</option>
                  </select>
                </div>
                <div className="flex items-end">
                  <button
                    type="button"
                    disabled={reassigning}
                    onClick={handleReassignSubmit}
                    className="w-full h-9 rounded bg-[#1DB954] hover:bg-[#1ED760] text-black font-bold text-xs transition-colors shadow-sm cursor-pointer disabled:opacity-50"
                  >
                    {reassigning ? 'در حال ثبت...' : 'تأیید تخصیص و ریست مهلت'}
                  </button>
                </div>
              </div>
            </div>
          )}

          {/* Modular Contacts Directory & Quick Contacts */}
          {isFreeContactsLocked ? (
            <div className="relative overflow-hidden p-5 rounded-2xl bg-slate-50 dark:bg-[#121212] border border-amber-500/30 dark:border-amber-500/25">
              {/* Blurred dummy contact rows behind lock banner */}
              <div
                aria-hidden="true"
                className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 blur-[5px] opacity-35 select-none pointer-events-none"
              >
                <div className="p-3 rounded-xl bg-white dark:bg-[#1a1a1a] border border-slate-200 dark:border-[#2b2b2b] space-y-1.5">
                  <div className="text-[11px] text-slate-500">تلفن همراه</div>
                  <div dir="ltr" className="font-mono text-xs text-slate-900 dark:text-white">0912 ••• ••••</div>
                </div>
                <div className="p-3 rounded-xl bg-white dark:bg-[#1a1a1a] border border-slate-200 dark:border-[#2b2b2b] space-y-1.5">
                  <div className="text-[11px] text-slate-500">تلفن ثابت / مدیریت</div>
                  <div dir="ltr" className="font-mono text-xs text-slate-900 dark:text-white">021 •••• ••••</div>
                </div>
                <div className="p-3 rounded-xl bg-white dark:bg-[#1a1a1a] border border-slate-200 dark:border-[#2b2b2b] space-y-1.5">
                  <div className="text-[11px] text-slate-500">تلگرام و اینستاگرام</div>
                  <div dir="ltr" className="font-mono text-xs text-slate-900 dark:text-white">@••••••••••</div>
                </div>
              </div>

              {/* Frosted Lock Overlay */}
              <div className="absolute inset-0 bg-white/75 dark:bg-[#121212]/75 backdrop-blur-[2px] flex flex-col items-center justify-center text-center p-4 gap-2">
                <div className="w-10 h-10 rounded-2xl bg-amber-500/15 border border-amber-500/30 text-amber-600 dark:text-amber-400 flex items-center justify-center">
                  <Lock className="w-5 h-5" />
                </div>
                <div className="text-xs sm:text-sm font-bold text-slate-900 dark:text-white">
                  شماره و اطلاعات تماس این مشتری آزاد مخفی است
                </div>
                <p className="text-[11px] text-slate-600 dark:text-[#A7A7A7] max-w-md leading-relaxed">
                  تا زمانی که این پرونده را از حوضچه مشتریان آزاد به خود اختصاص ندهید، اطلاعات تماس (موبایل، تلفن ثابت، تلگرام، اینستاگرام و ایمیل) قابل مشاهده نخواهد بود.
                </p>
                {onClaimFreeCustomer && (
                  <button
                    type="button"
                    disabled={transferringCustomerId === customer.id}
                    onClick={async () => {
                      setTransferringCustomerId(customer.id);
                      try {
                        await onClaimFreeCustomer(customer.id);
                      } finally {
                        setTransferringCustomerId(null);
                      }
                    }}
                    className="mt-1 px-4 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 dark:bg-[#1DB954] dark:hover:bg-[#1ed760] text-white dark:text-black text-xs font-bold flex items-center gap-1.5 shadow-sm transition-all cursor-pointer disabled:opacity-50"
                  >
                    <Unlock className="w-3.5 h-3.5" />
                    <span>{transferringCustomerId === customer.id ? 'در حال اختصاص...' : 'اختصاص پرونده به من و نمایش اطلاعات تماس'}</span>
                  </button>
                )}
              </div>
            </div>
          ) : (
          <>
          <div className="p-4 rounded-xl bg-slate-50 dark:bg-[#121212] border border-slate-200 dark:border-[#282828] space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="text-xs font-bold text-slate-900 dark:text-white flex items-center gap-2">
                <Phone className="w-4 h-4 text-emerald-600 dark:text-[#1DB954]" />
                <span>کانال‌های ارتباطی تفکیک‌شده مشتری ({customer.contacts?.length || 0} مورد)</span>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setShowAddContact(!showAddContact)}
                  className="px-3 py-1 rounded-full bg-[#1DB954] hover:bg-[#1ED760] text-black font-bold text-xs flex items-center gap-1 transition-all shadow-sm"
                >
                  <Plus className="w-3.5 h-3.5 stroke-[3]" />
                  <span>+ افزودن شماره جدید</span>
                </button>
                <button
                  type="button"
                  onClick={() => onEdit(customer)}
                  className="px-3 py-1 rounded-full bg-white hover:bg-slate-100 text-slate-800 dark:bg-[#282828] dark:hover:bg-[#333] dark:text-white text-xs font-medium flex items-center gap-1 border border-slate-300 dark:border-[#3e3e3e] transition-colors shadow-sm"
                >
                  <Edit2 className="w-3 h-3 text-emerald-600 dark:text-[#1DB954]" />
                  <span>فرم کامل ویرایش</span>
                </button>
              </div>
            </div>

            {/* Quick Add Contact Form Drawer */}
            {showAddContact && (
              <form id="detail-quick-add-contact-form" onSubmit={handleQuickAddContact} className="p-3.5 rounded-xl bg-slate-100 dark:bg-[#1e1e1e] border border-slate-300 dark:border-[#333] space-y-3 animate-in fade-in">
                <div className="text-xs font-bold text-slate-900 dark:text-white flex flex-wrap items-center justify-between gap-2">
                  <span className="flex items-center gap-1.5 text-emerald-600 dark:text-[#1DB954]">
                    <Plus className="w-4 h-4 stroke-[3]" />
                    <span>افزودن سریع شماره تماس یا اکانت ارتباطی</span>
                  </span>
                  <div className="flex items-center gap-2">
                    <button
                      type="submit"
                      form="detail-quick-add-contact-form"
                      disabled={addingContact}
                      className="px-3 py-1 rounded-lg bg-[#1DB954] hover:bg-[#1ED760] text-black font-bold text-xs flex items-center gap-1 transition-all shadow-sm disabled:opacity-50 cursor-pointer"
                    >
                      {addingContact ? (
                        <span>در حال ثبت...</span>
                      ) : (
                        <>
                          <Check className="w-3.5 h-3.5 stroke-[3]" />
                          <span>ثبت شماره</span>
                        </>
                      )}
                    </button>
                    <button
                      type="button"
                      onClick={() => setShowAddContact(false)}
                      className="text-slate-400 hover:text-slate-700 dark:text-[#888] dark:hover:text-white p-1"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>

                {addContactError && (
                  <div className="p-2.5 rounded-lg bg-red-50 dark:bg-red-950/80 border border-red-200 dark:border-red-500/80 text-xs text-red-700 dark:text-red-200 flex items-center gap-2">
                    <AlertTriangle className="w-4 h-4 text-red-500 dark:text-red-400 flex-shrink-0" />
                    <span>{addContactError}</span>
                  </div>
                )}

                {addContactSuccess && (
                  <div className="p-2.5 rounded-lg bg-emerald-50 dark:bg-[#1DB954]/20 border border-emerald-300 dark:border-[#1DB954]/60 text-xs text-emerald-700 dark:text-[#1DB954] flex items-center gap-2">
                    <CheckCircle className="w-4 h-4 flex-shrink-0" />
                    <span>{addContactSuccess}</span>
                  </div>
                )}

                <div className="grid grid-cols-1 sm:grid-cols-12 gap-2">
                  <div className="sm:col-span-3">
                    <label className="block text-[11px] text-slate-600 dark:text-[#A7A7A7] mb-1">نوع کانال</label>
                    <select
                      value={newContactType}
                      onChange={(e) => setNewContactType(e.target.value as ChannelType)}
                      className="w-full h-9 px-2 bg-white dark:bg-[#282828] border border-slate-300 dark:border-transparent rounded text-xs text-slate-900 dark:text-white focus:outline-none focus:ring-1 focus:ring-emerald-500"
                    >
                      <option value="mobile">تلفن همراه (موبایل)</option>
                      <option value="landline">تلفن ثابت (دفتر)</option>
                      <option value="telegram">تلگرام</option>
                      <option value="instagram">اینستاگرام</option>
                      <option value="whatsapp">واتساپ</option>
                      <option value="email">ایمیل</option>
                      <option value="website">وب‌سایت</option>
                    </select>
                  </div>
                  <div className="sm:col-span-4">
                    <label className="block text-[11px] text-slate-600 dark:text-[#A7A7A7] mb-1 flex items-center justify-between">
                      <span>شماره یا شناسه</span>
                      {checkingNewContact && <span className="text-[10px] text-emerald-600 dark:text-[#1DB954]">در حال بررسی...</span>}
                    </label>
                    <input
                      type="text"
                      dir="ltr"
                      required
                      value={newContactValue}
                      onChange={(e) => {
                        setNewContactValue(e.target.value);
                        setAddContactError(null);
                      }}
                      placeholder={newContactType === 'mobile' ? '09121234567' : newContactType === 'landline' ? '02188776655' : 'مقدار'}
                      className="w-full h-9 px-2.5 bg-white dark:bg-[#282828] border border-slate-300 dark:border-transparent rounded text-xs text-slate-900 dark:text-white font-mono focus:outline-none focus:ring-1 focus:ring-emerald-500 placeholder:text-right"
                    />
                  </div>
                  <div className="sm:col-span-3">
                    <label className="block text-[11px] text-slate-600 dark:text-[#A7A7A7] mb-1">نام یا عنوان رابط (اختیاری)</label>
                    <input
                      type="text"
                      value={newContactName}
                      onChange={(e) => setNewContactName(e.target.value)}
                      placeholder="مثال: مسئول خرید، مدیر فنی"
                      className="w-full h-9 px-2.5 bg-white dark:bg-[#282828] border border-slate-300 dark:border-transparent rounded text-xs text-slate-900 dark:text-white focus:outline-none focus:ring-1 focus:ring-emerald-500"
                    />
                  </div>
                  <div className="sm:col-span-2 flex items-end">
                    <button
                      type="submit"
                      disabled={addingContact || isFreePoolDup(newContactDuplicate) || newContactDuplicate?.conflictType === 'active_marketer'}
                      className="w-full h-9 rounded bg-[#1DB954] hover:bg-[#1ED760] disabled:bg-slate-300 dark:disabled:bg-[#333] disabled:text-slate-500 text-black font-bold text-xs transition-colors flex items-center justify-center gap-1 shadow-md"
                    >
                      {addingContact ? (
                        <span>در حال ثبت...</span>
                      ) : (
                        <>
                          <Check className="w-3.5 h-3.5 stroke-[3]" />
                          <span>ثبت شماره</span>
                        </>
                      )}
                    </button>
                  </div>
                </div>

                {newContactDuplicate && (
                  isFreePoolDup(newContactDuplicate) && onClaimFreeCustomer ? (
                    <FreePoolDuplicateAlert
                      duplicate={newContactDuplicate}
                      onConfirmTransfer={handleConfirmQuickContactTransfer}
                      isTransferring={transferringCustomerId === newContactDuplicate.matchedCustomer?.id}
                      targetMarketerName={currentPersonnel?.name || currentUser?.name}
                    />
                  ) : (
                    <div className="p-2.5 rounded-lg bg-red-50 dark:bg-red-950/50 border border-red-200 dark:border-red-500/40 text-xs text-red-700 dark:text-red-200 flex items-start gap-2">
                      <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                      <div>
                        <span className="font-bold">هشدار شماره تکراری: </span>
                        <span>{newContactDuplicate.message}</span>
                      </div>
                    </div>
                  )
                )}
              </form>
            )}

            {safeContacts.length > 0 ? (
              <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-2.5">
                {safeContacts.map((ct, idx) => {
                  const ctVal = String(ct?.value || '');
                  let linkHref = '';
                  let channelIcon = <Phone className="w-3.5 h-3.5 text-emerald-600 dark:text-[#1DB954]" />;
                  let typeLabel = 'موبایل';

                  if (ct.channel_type === 'mobile' || ct.channel_type === 'landline') {
                    linkHref = `tel:${ctVal}`;
                    channelIcon =
                      ct.channel_type === 'mobile' ? (
                        <Phone className="w-3.5 h-3.5 text-emerald-600 dark:text-[#1DB954]" />
                      ) : (
                        <Phone className="w-3.5 h-3.5 text-blue-500 dark:text-blue-400" />
                      );
                    typeLabel = ct.channel_type === 'mobile' ? 'تلفن همراه' : 'تلفن ثابت';
                  } else if (ct.channel_type === 'telegram') {
                    const cleanTid = ctVal.replace(/^@/, '');
                    linkHref = /^09\d{9}$/.test(ctVal)
                      ? `https://t.me/+98${ctVal.substring(1)}`
                      : `https://t.me/${cleanTid}`;
                    channelIcon = <Send className="w-3.5 h-3.5 text-sky-500 dark:text-[#229ED9]" />;
                    typeLabel = 'تلگرام';
                  } else if (ct.channel_type === 'instagram') {
                    const cleanInsta = ctVal.replace(/^@/, '');
                    linkHref = `https://instagram.com/${cleanInsta}`;
                    channelIcon = <Instagram className="w-3.5 h-3.5 text-pink-500" />;
                    typeLabel = 'اینستاگرام';
                  } else if (ct.channel_type === 'whatsapp') {
                    linkHref = `https://wa.me/98${ctVal.replace(/^0/, '')}`;
                    channelIcon = <MessageSquare className="w-3.5 h-3.5 text-emerald-500 dark:text-emerald-400" />;
                    typeLabel = 'واتساپ';
                  } else if (ct.channel_type === 'email') {
                    linkHref = `mailto:${ctVal}`;
                    channelIcon = <Mail className="w-3.5 h-3.5 text-amber-500 dark:text-amber-400" />;
                    typeLabel = 'ایمیل';
                  } else if (ct.channel_type === 'website') {
                    linkHref = ctVal.startsWith('http') ? ctVal : `https://${ctVal}`;
                    channelIcon = <Globe className="w-3.5 h-3.5 text-purple-500 dark:text-purple-400" />;
                    typeLabel = 'وب‌سایت';
                  }

                  const isCopied = copiedVal === ctVal;

                  return (
                    <div
                      key={idx}
                      className="p-2.5 rounded-lg bg-white dark:bg-[#1a1a1a] border border-slate-200 dark:border-[#2b2b2b] hover:border-slate-300 dark:hover:border-[#383838] transition-all space-y-1.5 shadow-sm"
                    >
                      <div className="flex items-center justify-between text-[11px]">
                        <span className="flex items-center gap-1.5 text-slate-600 dark:text-[#B3B3B3]">
                          {channelIcon}
                          <span className="font-semibold">{typeLabel}</span>
                        </span>
                        {ct.is_primary && (
                          <span className="text-[10px] px-1.5 py-0.2 rounded bg-emerald-100 text-emerald-800 dark:bg-[#1DB954]/20 dark:text-[#1DB954] border border-emerald-300 dark:border-[#1DB954]/30 font-bold flex items-center gap-0.5">
                            <Star className="w-2.5 h-2.5 fill-current" />
                            اصلی
                          </span>
                        )}
                      </div>

                      <div className="flex items-center justify-between gap-1">
                        <a
                          href={linkHref || undefined}
                          target={linkHref.startsWith('http') ? '_blank' : undefined}
                          rel="noreferrer"
                          dir="ltr"
                          className="font-mono text-xs text-slate-900 dark:text-white hover:text-emerald-600 dark:hover:text-[#1DB954] truncate transition-colors font-medium"
                        >
                          {ct.value}
                        </a>
                        <button
                          type="button"
                          onClick={() => handleCopy(ct.value)}
                          className="p-1 rounded hover:bg-slate-100 dark:hover:bg-[#282828] text-slate-400 hover:text-slate-700 dark:text-[#888] dark:hover:text-white transition-colors"
                          title="کپی شماره/اکانت"
                        >
                          {isCopied ? <Check className="w-3 h-3 text-emerald-600 dark:text-[#1DB954]" /> : <Copy className="w-3 h-3" />}
                        </button>
                      </div>

                      {(ct.contact_name || ct.contact_role) && (
                        <div className="text-[10px] text-slate-500 dark:text-[#A7A7A7] truncate">
                          {ct.contact_name && <span className="text-slate-900 dark:text-white font-medium">{ct.contact_name}</span>}
                          {ct.contact_name && ct.contact_role && <span> · </span>}
                          {ct.contact_role && <span>{ct.contact_role}</span>}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            ) : (
              <div className="p-3 text-xs text-slate-500 dark:text-[#888] bg-white dark:bg-[#181818] rounded-lg border border-slate-200 dark:border-[#262626]">
                هیچ شماره‌ای در فهرست تفکیک‌شده ثبت نشده است. از دکمه «+ افزودن شماره جدید» در بالا برای ثبت شماره استفاده کنید.
              </div>
            )}
          </div>
            {/* Quick Contact & Social Bars Fallback */}
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {/* Direct Numbers */}
              <div className="p-4 rounded-xl bg-slate-50 dark:bg-[#121212] border border-slate-200 dark:border-[#282828] space-y-3">
                <div className="text-xs font-bold text-slate-700 dark:text-[#B3B3B3] flex items-center gap-2">
                  <Phone className="w-4 h-4 text-emerald-600 dark:text-[#1DB954]" />
                  <span>شماره‌های تماس مستقیم</span>
                </div>

                {/* Mobiles */}
                <div>
                  <span className="text-[11px] text-slate-500 dark:text-[#A7A7A7]">موبایل‌ها:</span>
                  <div className="flex flex-wrap gap-2 mt-1">
                    {Array.isArray(customer.mobile_numbers) && customer.mobile_numbers.length > 0 ? (
                      customer.mobile_numbers.map((num, i) => (
                        <a
                          key={i}
                          href={`tel:${num}`}
                          dir="ltr"
                          className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-white dark:bg-[#282828] hover:bg-slate-100 dark:hover:bg-[#333333] border border-slate-200 dark:border-transparent text-xs font-mono text-slate-900 dark:text-white transition-colors shadow-sm"
                        >
                          <Phone className="w-3 h-3 text-emerald-600 dark:text-[#1DB954]" />
                          <span>{num}</span>
                        </a>
                      ))
                    ) : (
                      <span className="text-xs text-slate-400 dark:text-[#535353]">-</span>
                    )}
                  </div>
                </div>

                {/* Landlines */}
                {safeLandlineNumbers.length > 0 && (
                  <div>
                    <span className="text-[11px] text-slate-500 dark:text-[#A7A7A7]">تلفن‌های ثابت:</span>
                    <div className="flex flex-wrap gap-2 mt-1">
                      {safeLandlineNumbers.map((num, i) => (
                        <a
                          key={i}
                          href={`tel:${num}`}
                          dir="ltr"
                          className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-white dark:bg-[#282828] hover:bg-slate-100 dark:hover:bg-[#333333] border border-slate-200 dark:border-transparent text-xs font-mono text-slate-900 dark:text-white transition-colors shadow-sm"
                        >
                          <span>{num}</span>
                        </a>
                      ))}
                    </div>
                  </div>
                )}

                {/* Manager & Negotiator Contacts */}
                <div className="pt-2 border-t border-slate-200 dark:border-[#282828] grid grid-cols-2 gap-2 text-xs">
                  <div>
                    <span className="text-slate-500 dark:text-[#A7A7A7] block text-[11px]">مدیر:</span>
                    <span className="font-semibold text-slate-900 dark:text-white">{customer.manager_name || 'ثبت نشده'}</span>
                    {safeManagerPhones.length > 0 && (
                      <div className="text-[11px] font-mono text-emerald-600 dark:text-[#1DB954] mt-0.5" dir="ltr">
                        {safeManagerPhones.join(' , ')}
                      </div>
                    )}
                  </div>
                  <div>
                    <span className="text-slate-500 dark:text-[#A7A7A7] block text-[11px]">مذاکره‌کننده سمت مشتری:</span>
                    <span className="font-semibold text-slate-900 dark:text-white">{customer.negotiator_name || 'ثبت نشده'}</span>
                    {safeNegotiatorPhones.length > 0 && (
                      <div className="text-[11px] font-mono text-emerald-600 dark:text-[#1DB954] mt-0.5" dir="ltr">
                        {safeNegotiatorPhones.join(' , ')}
                      </div>
                    )}
                  </div>
                </div>
              </div>

              {/* Socials & Web */}
              <div className="p-4 rounded-xl bg-slate-50 dark:bg-[#121212] border border-slate-200 dark:border-[#282828] space-y-3">
                <div className="text-xs font-bold text-slate-700 dark:text-[#B3B3B3] flex items-center gap-2">
                  <Globe className="w-4 h-4 text-emerald-600 dark:text-[#1DB954]" />
                  <span>شبکه‌های اجتماعی و وب‌سایت</span>
                </div>

                {/* Telegram */}
                <div>
                  <span className="text-[11px] text-slate-500 dark:text-[#A7A7A7]">تلگرام:</span>
                  <div className="flex flex-wrap gap-2 mt-1">
                    {customer.telegram_phone && (
                      <a
                        href={`https://t.me/+${String(customer.telegram_phone).replace(/^0/, '98')}`}
                        target="_blank"
                        rel="noreferrer"
                        className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-sky-50 dark:bg-[#229ED9]/15 border border-sky-200 dark:border-[#229ED9]/30 text-sky-600 dark:text-[#229ED9] text-xs font-mono hover:bg-sky-100 dark:hover:bg-[#229ED9]/25 transition-colors"
                      >
                        <Send className="w-3 h-3" />
                        <span>شماره تلگرام: {customer.telegram_phone}</span>
                      </a>
                    )}

                    {safeTelegramIds.map((tid, i) => {
                      const cleanTid = String(tid || '').replace(/^@/, '');
                      return (
                        <a
                          key={i}
                          href={`https://t.me/${cleanTid}`}
                          target="_blank"
                          rel="noreferrer"
                          className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-white dark:bg-[#282828] hover:bg-slate-100 dark:hover:bg-[#333333] border border-slate-200 dark:border-transparent text-xs font-mono text-slate-900 dark:text-white transition-colors shadow-sm"
                        >
                          <Send className="w-3 h-3 text-sky-500 dark:text-[#229ED9]" />
                          <span>@{cleanTid}</span>
                        </a>
                      );
                    })}
                    {!customer.telegram_phone && safeTelegramIds.length === 0 && (
                      <span className="text-xs text-slate-400 dark:text-[#535353]">-</span>
                    )}
                  </div>
                </div>

                {/* Instagram */}
                <div>
                  <span className="text-[11px] text-slate-500 dark:text-[#A7A7A7]">اینستاگرام:</span>
                  <div className="flex flex-wrap gap-2 mt-1">
                    {safeInstagramIds.length > 0 ? (
                      safeInstagramIds.map((insta, i) => {
                        const cleanInsta = String(insta || '').replace(/^@/, '');
                        return (
                          <a
                            key={i}
                            href={`https://instagram.com/${cleanInsta}`}
                            target="_blank"
                            rel="noreferrer"
                            className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-pink-50 dark:bg-[#E1306C]/15 border border-pink-200 dark:border-[#E1306C]/30 text-pink-600 dark:text-[#E1306C] text-xs font-mono hover:bg-pink-100 dark:hover:bg-[#E1306C]/25 transition-colors"
                          >
                            <Instagram className="w-3 h-3" />
                            <span>@{cleanInsta}</span>
                          </a>
                        );
                      })
                    ) : (
                      <span className="text-xs text-slate-400 dark:text-[#535353]">-</span>
                    )}
                  </div>
                </div>

                {/* Websites */}
                {safeWebsites.length > 0 && (
                  <div>
                    <span className="text-[11px] text-slate-500 dark:text-[#A7A7A7]">وب‌سایت‌ها:</span>
                    <div className="flex flex-wrap gap-2 mt-1">
                      {safeWebsites.map((web, i) => {
                        const webStr = String(web || '');
                        return (
                          <a
                            key={i}
                            href={webStr.startsWith('http') ? webStr : `https://${webStr}`}
                            target="_blank"
                            rel="noreferrer"
                            className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-white dark:bg-[#282828] hover:bg-slate-100 dark:hover:bg-[#333333] border border-slate-200 dark:border-transparent text-xs text-emerald-600 dark:text-[#1DB954] hover:underline shadow-sm"
                            dir="ltr"
                          >
                            <Globe className="w-3 h-3" />
                            <span>{webStr.replace(/^https?:\/\//, '')}</span>
                            <ExternalLink className="w-2.5 h-2.5" />
                          </a>
                        );
                      })}
                    </div>
                  </div>
                )}
              </div>
            </div>
          </>
          )}

          {/* First Interview Report Box */}
          <div className="p-5 rounded-xl bg-slate-50 dark:bg-[#121212] border border-slate-200 dark:border-[#282828] space-y-3">
            <div className="flex items-center justify-between border-b border-slate-200 dark:border-[#282828] pb-3">
              <div className="flex items-center gap-2 font-bold text-sm text-slate-900 dark:text-white">
                <Sparkles className="w-4 h-4 text-emerald-600 dark:text-[#1DB954]" />
                <span>گزارش مصاحبه اولیه (اولین مکالمه با مشتری)</span>
              </div>
              <div className="flex items-center gap-3 text-xs">
                <span className="text-slate-500 dark:text-[#A7A7A7]">وضعیت مصاحبه:</span>
                <span className="font-semibold text-slate-800 dark:text-white px-2.5 py-0.5 rounded bg-slate-200 dark:bg-[#282828]">
                  {customer.interview_status || 'ثبت نشده'}
                </span>
                <span className="text-slate-500 dark:text-[#A7A7A7] mr-2">امتیاز:</span>
                <span className="font-mono font-bold text-emerald-700 dark:text-[#1DB954] px-2 py-0.5 rounded bg-emerald-100 dark:bg-[#1DB954]/15">
                  {customer.interview_score ?? 0} / 10
                </span>
              </div>
            </div>

            {/* Interview report text with distinct background */}
            <div className="p-3.5 rounded-xl bg-white dark:bg-[#1c1c1c] border border-slate-200 dark:border-[#2d2d2d] shadow-sm space-y-1.5">
              <div className="text-[11px] font-semibold text-emerald-700 dark:text-[#1DB954] flex items-center gap-1.5">
                <Sparkles className="w-3.5 h-3.5" />
                <span>شرح و متن مصاحبه اولیه:</span>
              </div>
              <p className="text-xs sm:text-[13px] text-slate-800 dark:text-zinc-100 leading-relaxed whitespace-pre-wrap font-normal">
                {customer.interview_report || 'هیچ یادداشتی برای مصاحبه اولیه ثبت نشده است.'}
              </p>
            </div>

            {/* Next Followup details in information section */}
            <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-[#181818] border border-slate-200 dark:border-[#282828] space-y-2">
              <div className="text-xs font-bold text-slate-900 dark:text-white flex items-center justify-between">
                <span className="flex items-center gap-1.5 text-emerald-600 dark:text-[#1DB954]">
                  <Calendar className="w-4 h-4" />
                  <span>موعد پیگیری بعدی (بر اساس آخرین گزارش مذاکره):</span>
                </span>
                <span className={`text-[11px] px-2.5 py-0.5 rounded-full ${followupBadge.badgeClass}`}>
                  {followupBadge.text}
                </span>
              </div>
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs pt-1 border-t border-slate-200 dark:border-[#242424]">
                <span className="text-slate-600 dark:text-[#A7A7A7]">تاریخ و موعد تعیین شده:</span>
                <span className="font-bold text-slate-900 dark:text-white font-mono text-sm">
                  {effectiveNextFollowup ? formatPersianDateTime(effectiveNextFollowup) : 'بدون موعد پیگیری'}
                </span>
              </div>
              {latestReport ? (
                <div className="text-[11px] text-slate-500 dark:text-[#888] pt-1 leading-relaxed flex items-center gap-1 flex-wrap">
                  <span>این موعد بر اساس آخرین گزارش پیگیری ثبت‌شده توسط</span>
                  <span className="inline-flex items-center gap-1 font-semibold text-slate-800 dark:text-white">
                    <PersonnelAvatar
                      name={latestReport.negotiator_name}
                      userId={latestReport.created_by}
                      personnelList={personnelList}
                      size="2xs"
                    />
                    <span>{latestReport.negotiator_name || 'کارشناس'}</span>
                  </span>
                  <span>در تاریخ {formatPersianDate(latestReport.date_created)} تنظیم گردیده است.</span>
                </div>
              ) : (
                <div className="text-[11px] text-slate-500 dark:text-[#888] pt-1">
                  هنوز گزارش پیگیری برای این پرونده ثبت نشده است؛ این موعد در مصاحبه اولیه ثبت گردیده است.
                </div>
              )}
            </div>
          </div>

          {/* Follow-up Reports History Section */}
          <div ref={reportsSectionRef} className="space-y-4">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2 font-bold text-sm text-slate-900 dark:text-white">
                <MessageSquare className="w-4 h-4 text-emerald-600 dark:text-[#1DB954]" />
                <span>تاریخچه گزارش‌های پیگیری و مذاکره ({customer.reports?.length || 0})</span>
              </div>

              <button
                onClick={() => setShowAddReport(!showAddReport)}
                className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full bg-[#1DB954] hover:bg-[#1ED760] text-xs font-bold text-black transition-all hover:scale-105 shadow-md shadow-[#1DB954]/20"
              >
                <Plus className="w-3.5 h-3.5 stroke-[3]" />
                <span>ثبت گزارش پیگیری جدید</span>
              </button>
            </div>

            {justClaimedFromDuplicate && (
              <div className="p-3 rounded-xl bg-emerald-50 dark:bg-[#1DB954]/15 border border-emerald-300 dark:border-[#1DB954]/40 text-xs text-emerald-900 dark:text-emerald-100 flex items-center gap-2 animate-in fade-in">
                <CheckCircle className="w-4 h-4 text-emerald-600 dark:text-[#1DB954] shrink-0" />
                <span className="font-bold">
                  انتقال مالکیت با موفقیت تأیید شد — گزارش‌های قبلی این پرونده در زیر نمایش داده می‌شود.
                </span>
              </div>
            )}

            {/* Inline Add Report Form */}
            {showAddReport && (
              <form
                id="detail-add-report-form"
                onSubmit={handleReportSubmit}
                className="p-3.5 sm:p-5 rounded-2xl bg-slate-50 dark:bg-[#181818] border border-slate-300 dark:border-[#2e2e2e] space-y-4 shadow-lg animate-in fade-in transition-all"
              >
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 border-b border-slate-200 dark:border-[#282828] pb-3">
                  <div className="flex flex-col gap-0.5">
                    <div className="font-bold text-xs sm:text-sm text-slate-900 dark:text-white flex items-center gap-2">
                      <MessageSquare className="w-4 h-4 text-emerald-600 dark:text-[#1DB954]" />
                      <span>ثبت گزارش مذاکره جدید برای این پرونده</span>
                    </div>
                    <span className="text-[11px] text-slate-500 dark:text-[#888]">
                      ثبت‌کننده: <strong className="text-slate-800 dark:text-white">{staffNegotiatorName}</strong>
                    </span>
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        setShowAddReport(false);
                        setReportError(null);
                      }}
                      className="px-3.5 h-8 rounded-full border border-slate-300 hover:border-slate-400 dark:border-[#535353] text-slate-600 hover:text-slate-900 dark:text-[#B3B3B3] dark:hover:text-white text-xs transition-colors cursor-pointer"
                    >
                      انصراف
                    </button>
                    <button
                      type="submit"
                      form="detail-add-report-form"
                      disabled={submittingReport}
                      className="px-4 h-8 rounded-full bg-[#1DB954] hover:bg-[#1ED760] text-black font-bold text-xs transition-all shadow-sm cursor-pointer disabled:opacity-50 flex items-center justify-center gap-1"
                    >
                      {submittingReport ? 'در حال ثبت...' : 'ذخیره و ثبت گزارش'}
                    </button>
                  </div>
                </div>

                {/* Form Error Banner */}
                {reportError && (
                  <div className="p-3 rounded-xl bg-rose-50 border border-rose-300 dark:bg-rose-950/40 dark:border-rose-800 text-xs text-rose-700 dark:text-rose-400 font-bold flex items-center gap-2 animate-in fade-in">
                    <AlertCircle className="w-4 h-4 shrink-0 text-rose-600 dark:text-[#E22134]" />
                    <span>{reportError}</span>
                  </div>
                )}

                <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-3 sm:gap-3.5">
                  {/* Customer Negotiator Name (Empty by default) */}
                  <div>
                    <label className="block text-[11px] font-semibold text-slate-700 dark:text-[#B3B3B3] mb-1">
                      طرف مذاکره (سمت مشتری)
                    </label>
                    <input
                      type="text"
                      value={customerNegotiatorName}
                      onChange={(e) => {
                        setCustomerNegotiatorName(e.target.value);
                        setReportError(null);
                      }}
                      placeholder="نام طرف مذاکره سمت مشتری..."
                      className="w-full h-9 px-2.5 bg-white dark:bg-[#242424] border border-slate-300 dark:border-[#383838] rounded-lg text-xs text-slate-900 dark:text-white focus:outline-none focus:ring-1 focus:ring-emerald-500"
                    />
                    {(customer.manager_name || customer.negotiator_name) && (
                      <div className="flex flex-wrap items-center gap-1.5 mt-1.5 text-[10px]">
                        <span className="text-slate-400 dark:text-[#777]">پیشنهاد:</span>
                        {customer.manager_name && (
                          <button
                            type="button"
                            onClick={() => setCustomerNegotiatorName(customer.manager_name)}
                            className="px-2 py-0.5 rounded bg-slate-200 hover:bg-emerald-100 dark:bg-[#2c2c2c] dark:hover:bg-[#1DB954]/20 text-slate-700 hover:text-emerald-700 dark:text-[#bbb] dark:hover:text-[#1DB954] transition-colors cursor-pointer"
                          >
                            {customer.manager_name} (مدیر)
                          </button>
                        )}
                        {customer.negotiator_name && customer.negotiator_name !== customer.manager_name && (
                          <button
                            type="button"
                            onClick={() => setCustomerNegotiatorName(customer.negotiator_name)}
                            className="px-2 py-0.5 rounded bg-slate-200 hover:bg-emerald-100 dark:bg-[#2c2c2c] dark:hover:bg-[#1DB954]/20 text-slate-700 hover:text-emerald-700 dark:text-[#bbb] dark:hover:text-[#1DB954] transition-colors cursor-pointer"
                          >
                            {customer.negotiator_name}
                          </button>
                        )}
                      </div>
                    )}
                  </div>

                  {/* Customer Negotiation Phone Selection */}
                  <div>
                    <label className="block text-[11px] font-semibold text-slate-700 dark:text-[#B3B3B3] mb-1">
                      شماره تماس مذاکره
                    </label>
                    {customerPhoneOptions.length > 0 ? (
                      <div className="space-y-1.5">
                        <select
                          value={isCustomPhone ? '__custom__' : negotiationPhone}
                          onChange={(e) => {
                            setReportError(null);
                            if (e.target.value === '__custom__') {
                              setIsCustomPhone(true);
                              setNegotiationPhone('');
                            } else {
                              setIsCustomPhone(false);
                              setNegotiationPhone(e.target.value);
                            }
                          }}
                          className="w-full h-9 px-2 bg-white dark:bg-[#242424] border border-slate-300 dark:border-[#383838] rounded-lg text-xs text-slate-900 dark:text-white focus:outline-none focus:ring-1 focus:ring-emerald-500 font-mono"
                        >
                          {customerPhoneOptions.map((opt) => (
                            <option key={opt.number} value={opt.number}>
                              {opt.number} ({opt.label})
                            </option>
                          ))}
                          <option value="__custom__">➕ شماره دیگر / شماره جدید...</option>
                        </select>

                        {/* Quick phone tags for 1-click select */}
                        <div className="flex flex-wrap gap-1 pt-0.5">
                          {customerPhoneOptions.map((opt) => (
                            <button
                              key={opt.number}
                              type="button"
                              onClick={() => {
                                setNegotiationPhone(opt.number);
                                setIsCustomPhone(false);
                                setReportError(null);
                              }}
                              className={`text-[10px] px-2 py-0.5 rounded border font-mono transition-colors cursor-pointer ${
                                !isCustomPhone && negotiationPhone === opt.number
                                  ? 'bg-emerald-500 text-white border-emerald-500 font-bold dark:bg-[#1DB954] dark:text-black'
                                  : 'bg-white hover:bg-slate-200 text-slate-700 border-slate-300 dark:bg-[#262626] dark:hover:bg-[#333] dark:text-[#ccc] dark:border-[#383838]'
                              }`}
                              title={opt.label}
                            >
                              {opt.number}
                            </button>
                          ))}
                        </div>

                        {/* Custom phone input field when requested */}
                        {isCustomPhone && (
                          <input
                            type="text"
                            dir="ltr"
                            value={negotiationPhone}
                            onChange={(e) => {
                              setNegotiationPhone(e.target.value);
                              setReportError(null);
                            }}
                            placeholder="0912..."
                            className="w-full h-8 px-2.5 bg-white dark:bg-[#242424] border border-emerald-500 rounded-lg text-xs text-slate-900 dark:text-white font-mono focus:outline-none mt-1 animate-in fade-in"
                          />
                        )}
                      </div>
                    ) : (
                      <input
                        type="text"
                        dir="ltr"
                        value={negotiationPhone}
                        onChange={(e) => {
                          setNegotiationPhone(e.target.value);
                          setReportError(null);
                        }}
                        placeholder="0912..."
                        className="w-full h-9 px-2.5 bg-white dark:bg-[#242424] border border-slate-300 dark:border-[#383838] rounded-lg text-xs text-slate-900 dark:text-white font-mono focus:outline-none focus:ring-1 focus:ring-emerald-500"
                      />
                    )}
                  </div>

                  {/* Negotiation Status */}
                  <div>
                    <label className="block text-[11px] font-semibold text-slate-700 dark:text-[#B3B3B3] mb-1">وضعیت مذاکره</label>
                    <select
                      value={negotiationStatus}
                      onChange={(e) => setNegotiationStatus(e.target.value as NegotiationStatus)}
                      className="w-full h-9 px-2.5 bg-white dark:bg-[#242424] border border-slate-300 dark:border-[#383838] rounded-lg text-xs text-slate-900 dark:text-white focus:outline-none focus:ring-1 focus:ring-emerald-500"
                    >
                      <option value="تماس برقرار نشده">تماس برقرار نشده</option>
                      <option value="پاسخ نمیدهد">پاسخ نمیدهد</option>
                      <option value="نمیخواد">نمیخواد</option>
                      <option value="پیگیری قبل از انقضا">پیگیری قبل از انقضا</option>
                      <option value="پیگیری بلند مدت">پیگیری بلند مدت</option>
                      <option value="پیگیری قرارداد">پیگیری قرارداد</option>
                      <option value="پیش نویس قرارداد">پیش نویس قرارداد</option>
                      <option value="قرارداد">قرارداد / فاکتور (موفقیت‌آمیز)</option>
                      <option value="لیست سیاه">لیست سیاه</option>
                    </select>
                  </div>

                  {/* Negotiation Score */}
                  <div>
                    <label className="block text-[11px] font-semibold text-slate-700 dark:text-[#B3B3B3] mb-1">
                      امتیاز مذاکره: <span className="text-emerald-700 dark:text-[#1DB954] font-bold font-mono">{negotiationScore}</span>/10
                    </label>
                    <div className="flex items-center gap-2 h-9 px-2 bg-white dark:bg-[#242424] rounded-lg border border-slate-300 dark:border-[#383838]">
                      <input
                        type="range"
                        min={1}
                        max={10}
                        value={negotiationScore}
                        onChange={(e) => setNegotiationScore(Number(e.target.value))}
                        className="w-full accent-emerald-600 dark:accent-[#1DB954] cursor-pointer"
                      />
                    </div>
                  </div>
                </div>

                {/* Admin Staff Selector */}
                {userIsAdmin && (
                  <div className="p-2.5 rounded-xl bg-slate-100 dark:bg-[#222] border border-slate-200 dark:border-[#333] flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 text-xs">
                    <span className="text-slate-600 dark:text-[#A7A7A7] font-medium shrink-0">
                      کارشناس ثبت‌کننده (سازمان - ویژه مدیریت):
                    </span>
                    <select
                      value={staffNegotiatorName}
                      onChange={(e) => setStaffNegotiatorName(e.target.value)}
                      className="w-full sm:w-auto h-8 px-2.5 bg-white dark:bg-[#2a2a2a] border border-slate-300 dark:border-[#444] rounded-lg text-xs text-slate-900 dark:text-white focus:outline-none focus:ring-1 focus:ring-emerald-500 font-medium"
                    >
                      {activePersonnelList.map((p) => (
                        <option key={p.id} value={p.name}>
                          {p.name} ({p.role === 'admin' ? 'مدیر' : 'کارشناس'})
                        </option>
                      ))}
                    </select>
                  </div>
                )}

                {/* Contract / Invoice Details Box */}
                {(negotiationStatus === 'قرارداد / فاکتور' || negotiationStatus === 'قرارداد') && (
                  <div className="p-3.5 rounded-xl bg-emerald-50 dark:bg-[#1DB954]/10 border border-emerald-300 dark:border-[#1DB954]/30 space-y-3 animate-in fade-in">
                    <div className="flex items-center gap-1.5 text-xs font-bold text-emerald-800 dark:text-[#1DB954] border-b border-emerald-200 dark:border-[#1DB954]/20 pb-1.5">
                      <FileCheck2 className="w-4 h-4" />
                      <span>اطلاعات تکمیلی قرارداد / فاکتور</span>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
                      <div>
                        <label className="block text-[10px] text-slate-600 dark:text-[#A7A7A7] mb-1">شماره قرارداد / فاکتور</label>
                        <input
                          type="text"
                          dir="ltr"
                          value={contractNumber}
                          onChange={(e) => setContractNumber(e.target.value)}
                          placeholder="مثلاً: CNT-1403/102"
                          className="w-full h-8 px-2.5 bg-white dark:bg-[#181818] rounded text-xs text-slate-900 dark:text-white border border-slate-300 dark:border-[#2a2a2a] focus:border-emerald-500 dark:focus:border-[#1DB954] focus:outline-none font-mono"
                        />
                      </div>
                      <div>
                        <PersianDatePicker
                          label="تاریخ قرارداد / فاکتور"
                          value={contractDate}
                          onChange={(iso) => setContractDate(iso || new Date().toISOString().split('T')[0])}
                        />
                      </div>
                      <div className="sm:col-span-2 lg:col-span-1">
                        <label className="block text-[10px] text-slate-600 dark:text-[#A7A7A7] mb-1">
                          مبلغ نهایی: <span className="text-emerald-700 dark:text-[#1DB954] font-mono">{formatToman(contractAmount)}</span>
                        </label>
                        <input
                          type="text"
                          inputMode="numeric"
                          pattern="[0-9,]*"
                          dir="ltr"
                          value={contractAmount}
                          onChange={(e) => setContractAmount(formatMoneyInput(e.target.value))}
                          onFocus={(e) => handleNumericFocus(e, () => setContractAmount(''))}
                          placeholder="مثلاً: 25,000,000"
                          className="w-full h-8 px-2.5 bg-white dark:bg-[#181818] rounded text-xs text-slate-900 dark:text-white border border-slate-300 dark:border-[#2a2a2a] focus:border-emerald-500 dark:focus:border-[#1DB954] focus:outline-none font-mono tabular-nums text-left font-bold"
                        />
                      </div>
                      <div className="col-span-1 sm:col-span-2 lg:col-span-3">
                        <label className="block text-[10px] text-slate-600 dark:text-[#A7A7A7] mb-1">اقلام، خدمات یا بندهای فاکتور</label>
                        <input
                          type="text"
                          value={contractItems}
                          onChange={(e) => setContractItems(e.target.value)}
                          placeholder="شرح اقلام (مثلاً: طراحی سایت فروشگاهی + درگاه پرداخت + پشتیبانی ۱ ساله)..."
                          className="w-full h-8 px-2.5 bg-white dark:bg-[#181818] rounded text-xs text-slate-900 dark:text-white border border-slate-300 dark:border-[#2a2a2a] focus:border-emerald-500 dark:focus:border-[#1DB954] focus:outline-none"
                        />
                      </div>
                    </div>

                    {unitSalesEnabledForCustomer && (
                      <ContractCommissionSection
                        commissionType={commissionType}
                        onCommissionTypeChange={(t) => {
                          setCommissionType(t);
                          setReportError(null);
                        }}
                        unitItems={unitItems}
                        onUnitItemsChange={(next) => {
                          setUnitItems(next);
                          setReportError(null);
                        }}
                        compact
                      />
                    )}
                  </div>
                )}

                {/* Report Text & Follow-up Date/Time */}
                <div className="grid grid-cols-1 lg:grid-cols-12 gap-3 sm:gap-4">
                  <div className="lg:col-span-7">
                    <label className="block text-[11px] font-semibold text-slate-700 dark:text-[#B3B3B3] mb-1">
                      متن گزارش مذاکره <span className="text-red-500">*</span>
                    </label>
                    <textarea
                      rows={4}
                      required
                      value={reportText}
                      onChange={(e) => {
                        setReportText(e.target.value);
                        setReportError(null);
                      }}
                      placeholder="شرح جزئیات صحبت، نیاز مشتری، توافقات، ابهامات یا موانع مطرح شده..."
                      className="w-full p-2.5 bg-white dark:bg-[#242424] border border-slate-300 dark:border-[#383838] rounded-lg text-xs text-slate-900 dark:text-white resize-none focus:outline-none focus:ring-1 focus:ring-emerald-500 leading-relaxed"
                    />
                  </div>

                  <div className="lg:col-span-5 flex flex-col justify-between gap-3">
                    <div>
                      <PersianDatePicker
                        label="موعد پیگیری بعدی"
                        value={nextFollowupDate}
                        onChange={(iso) => {
                          setNextFollowupDate(iso);
                          setReportError(null);
                        }}
                        showTime={true}
                        disablePast={true}
                        showQuickPresets={false}
                      />
                    </div>

                    <div className="flex flex-col-reverse sm:flex-row gap-2 pt-1 sm:pt-0">
                      <button
                        type="button"
                        onClick={() => {
                          setShowAddReport(false);
                          setReportError(null);
                        }}
                        className="w-full sm:w-auto px-4 h-10 sm:h-9 rounded-full border border-slate-300 hover:border-slate-400 dark:border-[#535353] text-slate-600 hover:text-slate-900 dark:text-[#B3B3B3] dark:hover:text-white text-xs transition-colors cursor-pointer text-center"
                      >
                        انصراف
                      </button>
                      <button
                        type="submit"
                        disabled={submittingReport}
                        className="w-full sm:flex-1 h-10 sm:h-9 rounded-full bg-[#1DB954] hover:bg-[#1ED760] text-black font-bold text-xs transition-all shadow-sm cursor-pointer hover:scale-105 text-center flex items-center justify-center gap-1"
                      >
                        {submittingReport ? 'در حال ثبت...' : 'ذخیره و ثبت گزارش'}
                      </button>
                    </div>
                  </div>
                </div>
              </form>
            )}

            {/* Reports List */}
            <div className="space-y-3">
              {safeReports.length > 0 ? (
                safeReports.map((rep) => {
                  const repTheme = getStatusTheme(rep.negotiation_status);
                  const isFlashingTarget = flashingReportId === String(rep.id);
                  return (
                    <div
                      key={rep.id}
                      ref={(el) => {
                        reportElementRefs.current[String(rep.id)] = el;
                      }}
                      className={`p-4 rounded-xl bg-slate-50 dark:bg-[#121212] border border-slate-200 dark:border-[#282828] space-y-2 hover:border-slate-300 dark:hover:border-[#3e3e3e] transition-colors shadow-sm scroll-mt-28 ${
                        isFlashingTarget ? 'report-jump-highlight' : ''
                      }`}
                    >
                      <div className="flex items-center justify-between flex-wrap gap-2">
                        <div className="flex items-center gap-2.5 flex-wrap">
                          <span className="text-xs font-bold text-slate-900 dark:text-white flex items-center gap-1.5">
                            <PersonnelAvatar
                              name={rep.negotiator_name}
                              userId={rep.created_by}
                              personnelList={personnelList}
                              size="sm"
                            />
                            <span>ثبت‌کننده: {rep.negotiator_name}</span>
                          </span>
                          {(rep.customer_negotiator_name || customer.negotiator_name) && (
                            <span className="text-[11px] px-2 py-0.5 rounded bg-emerald-50 text-emerald-800 dark:bg-[#1DB954]/15 dark:text-[#1DB954] font-semibold border border-emerald-200 dark:border-[#1DB954]/30">
                              طرف مذاکره: {rep.customer_negotiator_name || customer.negotiator_name}
                            </span>
                          )}
                          {rep.negotiation_phone && (
                            isFreeContactsLocked ? (
                              <span
                                className="text-[11px] font-mono text-slate-400 dark:text-[#777] blur-[3.5px] opacity-50 select-none pointer-events-none"
                                dir="ltr"
                                aria-hidden="true"
                              >
                                (09•••••••••)
                              </span>
                            ) : (
                              <span className="text-[11px] font-mono text-slate-500 dark:text-[#A7A7A7]" dir="ltr">
                                ({rep.negotiation_phone})
                              </span>
                            )
                          )}
                          <span
                            className={`text-[11px] px-2.5 py-0.5 rounded-full border ${repTheme.bg} ${repTheme.color} font-medium`}
                          >
                            {formatStatusLabel(rep.negotiation_status)}
                          </span>
                        </div>
                        <div className="flex items-center gap-2 text-[11px] text-slate-500 dark:text-[#A7A7A7] flex-wrap">
                          <span className="font-mono">امتیاز: {rep.negotiation_score}/10</span>
                          <span>·</span>
                          <span>{formatPersianDateTime(rep.date_created)}</span>
                          {isSuperAdmin && (
                            <>
                              <button
                                type="button"
                                onClick={() => setEditingReportItem(rep)}
                                className="h-6 px-2 rounded-full bg-amber-500/15 hover:bg-amber-500/25 border border-amber-500/30 text-amber-700 dark:text-amber-400 text-[10px] font-bold flex items-center gap-1 cursor-pointer transition-colors"
                                title="ویرایش گزارش (ویژه سوپر ادمین)"
                              >
                                <Edit2 className="w-2.5 h-2.5" />
                                <span>ویرایش</span>
                              </button>
                              <button
                                type="button"
                                onClick={() => {
                                  setDeleteReportError(null);
                                  setDeletingReportItem(rep);
                                }}
                                className="h-6 px-2 rounded-full bg-rose-500/10 hover:bg-rose-500/20 border border-rose-500/30 text-rose-600 dark:text-rose-400 text-[10px] font-bold flex items-center gap-1 cursor-pointer transition-colors"
                                title="حذف گزارش (ویژه سوپر ادمین)"
                              >
                                <Trash2 className="w-2.5 h-2.5" />
                                <span>حذف</span>
                              </button>
                            </>
                          )}
                        </div>
                      </div>

                      {/* Report text with distinct, clear background container */}
                      <div className="p-3.5 rounded-xl bg-white dark:bg-[#1c1c1c] border border-slate-200 dark:border-[#2d2d2d] shadow-sm space-y-1.5">
                        <div className="text-[11px] font-semibold text-emerald-700 dark:text-[#1DB954] flex items-center gap-1.5">
                          <MessageSquare className="w-3.5 h-3.5" />
                          <span>متن گزارش مذاکره:</span>
                        </div>
                        <p className="text-xs sm:text-[13px] text-slate-800 dark:text-zinc-100 leading-relaxed whitespace-pre-wrap font-normal">
                          {rep.report_text}
                        </p>
                      </div>

                      {/* Contract / Invoice Details Card */}
                      {(() => {
                        const isUnitSale =
                          rep.commission_type === 'unit' ||
                          (Array.isArray(rep.commission_type) && rep.commission_type.includes('unit'));
                        const unitList = Array.isArray(rep.unit_commission_items) ? rep.unit_commission_items : [];
                        const hasContractBox = Boolean(
                          rep.contract_number || rep.contract_amount || rep.contract_items || rep.contract_date || isUnitSale
                        );
                        if (!hasContractBox) return null;

                        const reviewStatusMeta =
                          rep.manual_commission_status === 'approved'
                            ? { label: 'تایید شده', cls: 'bg-emerald-500/15 text-emerald-700 dark:text-[#1DB954] border-emerald-500/30' }
                            : rep.manual_commission_status === 'partially_approved'
                            ? { label: 'تایید جزئی', cls: 'bg-blue-500/15 text-blue-700 dark:text-blue-400 border-blue-500/30' }
                            : rep.manual_commission_status === 'rejected'
                            ? { label: 'رد شده', cls: 'bg-rose-500/15 text-rose-700 dark:text-rose-400 border-rose-500/30' }
                            : { label: 'در انتظار تایید مدیریت', cls: 'bg-amber-500/15 text-amber-800 dark:text-amber-300 border-amber-500/30' };

                        return (
                          <div className="p-3 rounded-xl bg-emerald-50 dark:bg-[#1DB954]/10 border border-emerald-200 dark:border-[#1DB954]/25 space-y-2 text-xs">
                            <div className="flex items-center justify-between flex-wrap gap-2 font-bold text-emerald-800 dark:text-[#1DB954] border-b border-emerald-200 dark:border-[#1DB954]/20 pb-1.5">
                              <span className="flex items-center gap-1.5 flex-wrap">
                                <FileCheck2 className="w-4 h-4" />
                                <span>اطلاعات سند قرارداد / فاکتور</span>
                                {isUnitSale ? (
                                  <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-amber-500/15 text-amber-800 dark:text-amber-300 border border-amber-500/30">
                                    فروش تعدادی
                                  </span>
                                ) : (
                                  <span className="px-2 py-0.5 rounded-full text-[10px] font-semibold bg-emerald-500/15 text-emerald-700 dark:text-[#1DB954] border border-emerald-500/25">
                                    فروش درصدی
                                  </span>
                                )}
                                {isUnitSale && (
                                  <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold border ${reviewStatusMeta.cls}`}>
                                    {reviewStatusMeta.label}
                                  </span>
                                )}
                              </span>
                              {rep.contract_number && (
                                <span className="font-mono bg-white dark:bg-[#181818] px-2 py-0.5 rounded border border-emerald-300 dark:border-[#1DB954]/30 text-slate-900 dark:text-white">
                                  شماره: {rep.contract_number}
                                </span>
                              )}
                            </div>
                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-[11px]">
                              {rep.contract_date && (
                                <div>
                                  <span className="text-slate-500 dark:text-[#888]">تاریخ قرارداد: </span>
                                  <span className="font-mono text-slate-900 dark:text-white font-semibold">{formatPersianDate(rep.contract_date)}</span>
                                </div>
                              )}
                              {rep.contract_amount ? (
                                <div>
                                  <span className="text-slate-500 dark:text-[#888]">مبلغ نهایی: </span>
                                  <span className="font-bold text-emerald-700 dark:text-[#1DB954] font-mono">{formatToman(rep.contract_amount)}</span>
                                </div>
                              ) : null}
                            </div>
                            {rep.contract_items && (
                              <div className="text-[11px] bg-white dark:bg-[#121212] p-2 rounded-lg border border-slate-200 dark:border-[#222]">
                                <span className="text-slate-500 dark:text-[#888]">اقلام و خدمات: </span>
                                <span className="text-slate-800 dark:text-white">{rep.contract_items}</span>
                              </div>
                            )}
                            {isUnitSale && unitList.length > 0 && (
                              <div className="bg-white dark:bg-[#121212] p-2.5 rounded-lg border border-amber-500/25 space-y-1.5 text-[11px]">
                                <div className="flex items-center justify-between text-[10px] font-bold text-amber-800 dark:text-amber-300">
                                  <span>ریز اقلام فروش تعدادی</span>
                                  <span className="font-mono">
                                    پیشنهادی: {formatToman(rep.manual_commission_amount || 0)}
                                    {rep.approved_commission_amount !== null && rep.approved_commission_amount !== undefined && (
                                      <> • تاییدشده: {formatToman(rep.approved_commission_amount)}</>
                                    )}
                                  </span>
                                </div>
                                <div className="space-y-1">
                                  {unitList.map((u, idx) => (
                                    <div key={u.id || idx} className="flex items-center justify-between gap-2 text-[10px] py-1 border-t border-slate-100 dark:border-[#222]">
                                      <span className="text-slate-800 dark:text-zinc-200 font-semibold truncate">
                                        {u.product_name} ({toPersianDigits(u.quantity)} عدد × {formatToman(u.unit_commission)})
                                      </span>
                                      <span className="font-mono font-bold text-emerald-700 dark:text-[#1DB954] shrink-0">
                                        {formatToman(u.status === 'approved' && u.approved_total_commission != null ? u.approved_total_commission : u.total_commission)}
                                      </span>
                                    </div>
                                  ))}
                                </div>
                              </div>
                            )}
                          </div>
                        );
                      })()}

                      {rep.next_followup_date && (
                        <div className="text-[11px] text-slate-500 dark:text-[#A7A7A7] pt-1">
                          پیگیری بعدی: <span className="text-slate-900 dark:text-white font-mono">{formatFollowupDateTime(rep.next_followup_date)}</span>
                        </div>
                      )}
                    </div>
                  );
                })
              ) : isLoadingDetails ? (
                <div className="p-8 text-center bg-slate-50 dark:bg-[#121212] rounded-xl border border-slate-200 dark:border-[#282828] text-xs text-slate-600 dark:text-[#B3B3B3] flex flex-col items-center justify-center gap-3">
                  <div className="w-6 h-6 border-2 border-emerald-500 dark:border-[#1DB954] border-t-transparent rounded-full animate-spin" />
                  <span>در حال بارگذاری اطلاعات پرونده و تاریخچه گزارش‌ها...</span>
                </div>
              ) : loadError ? (
                <div className="p-6 text-center bg-amber-50 dark:bg-amber-950/20 rounded-xl border border-amber-300 dark:border-amber-700/50 text-xs text-amber-900 dark:text-amber-200 space-y-3">
                  <div className="font-bold">{loadError}</div>
                  {onRetryLoadDetails && (
                    <button
                      type="button"
                      onClick={onRetryLoadDetails}
                      className="px-4 py-2 rounded-full bg-emerald-600 hover:bg-emerald-700 dark:bg-[#1DB954] dark:hover:bg-[#1ED760] text-white dark:text-black font-bold text-xs cursor-pointer transition-colors"
                    >
                      تلاش مجدد برای دریافت اطلاعات
                    </button>
                  )}
                </div>
              ) : (
                <div className="p-8 text-center bg-slate-50 dark:bg-[#121212] rounded-xl border border-slate-200 dark:border-[#282828] text-xs text-slate-500 dark:text-[#A7A7A7]">
                  هنوز هیچ گزارش پیگیری برای این مشتری ثبت نشده است. با کلیک بر روی دکمه بالا اولین گزارش را ثبت کنید.
                </div>
              )}
            </div>
          </div>
        </div>

      {/* Super Admin Edit Report Modal */}
      {isSuperAdmin && (
        <EditCustomerReportModal
          report={editingReportItem}
          isOpen={Boolean(editingReportItem)}
          onClose={() => setEditingReportItem(null)}
          onUpdated={(updated) => {
            window.dispatchEvent(new CustomEvent('crm_report_saved', { detail: updated }));
          }}
        />
      )}

      {/* Super Admin Delete Report Confirm Modal */}
      {isSuperAdmin && deletingReportItem && (
        <div
          className="fixed inset-0 z-[95] flex items-center justify-center px-3 bg-black/75 backdrop-blur-sm"
          onClick={() => !isDeletingReport && setDeletingReportItem(null)}
        >
          <div
            className="bg-white dark:bg-[#181818] border border-slate-200 dark:border-[#282828] rounded-2xl w-full max-w-md p-5 space-y-4 shadow-2xl text-slate-900 dark:text-white"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start gap-3">
              <div className="w-10 h-10 rounded-full bg-rose-500/15 flex items-center justify-center text-rose-600 dark:text-rose-400 shrink-0">
                <Trash2 className="w-5 h-5" />
              </div>
              <div className="space-y-1">
                <h3 className="text-sm font-bold">حذف گزارش مذاکره</h3>
                <p className="text-xs text-slate-600 dark:text-[#A7A7A7] leading-relaxed">
                  آیا از حذف این گزارش مذاکره مطمئن هستید؟ این عملیات غیرقابل بازگشت است.
                </p>
              </div>
            </div>
            {deleteReportError && (
              <div className="p-2.5 rounded-lg bg-rose-50 dark:bg-rose-950/50 border border-rose-300 dark:border-rose-700 text-xs text-rose-700 dark:text-rose-300">
                {deleteReportError}
              </div>
            )}
            <div className="flex items-center justify-end gap-2 pt-2">
              <button
                type="button"
                disabled={isDeletingReport}
                onClick={() => setDeletingReportItem(null)}
                className="px-4 py-2 rounded-full bg-slate-100 hover:bg-slate-200 dark:bg-[#282828] dark:hover:bg-[#333] text-xs font-semibold cursor-pointer"
              >
                انصراف
              </button>
              <button
                type="button"
                disabled={isDeletingReport}
                onClick={async () => {
                  setIsDeletingReport(true);
                  setDeleteReportError(null);
                  try {
                    const deletedId = deletingReportItem.id;
                    await deleteCustomerReport(deletedId);
                    setDeletingReportItem(null);
                    window.dispatchEvent(new CustomEvent('crm_report_deleted', { detail: { id: deletedId } }));
                  } catch (err: any) {
                    setDeleteReportError(err?.message || 'خطا در حذف گزارش');
                  } finally {
                    setIsDeletingReport(false);
                  }
                }}
                className="px-5 py-2 rounded-full bg-rose-600 hover:bg-rose-700 disabled:opacity-60 text-white text-xs font-bold cursor-pointer"
              >
                {isDeletingReport ? 'در حال حذف...' : 'تایید و حذف'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );

  if (!isPopup) {
    return content;
  }

  return (
    <div className="fixed inset-0 z-[75] overflow-y-auto bg-black/60 backdrop-blur-xs flex items-center justify-center px-2 sm:px-4 md:px-6 pt-[calc(var(--safe-area-top)+0.5rem)] pb-[calc(var(--safe-area-bottom)+0.5rem)] animate-in fade-in duration-200">
      <div
        className="w-full max-w-6xl max-h-[calc(100dvh-var(--safe-area-top)-var(--safe-area-bottom)-1.5rem)] overflow-y-auto bg-white dark:bg-[#151515] rounded-3xl shadow-2xl border border-slate-200 dark:border-[#282828] p-3 sm:p-6 transition-all"
        onClick={(e) => e.stopPropagation()}
      >
        {content}
      </div>
    </div>
  );
};
