import React, { useState, useEffect } from 'react';
import {
  WalletCards,
  Calendar,
  Calculator,
  RefreshCw,
  Plus,
  Edit2,
  FileText,
  DollarSign,
  TrendingUp,
  Percent,
  Wallet,
  CheckCircle2,
  Clock,
  Printer,
  ChevronDown,
  Search,
  Filter,
  Check,
  Building2,
  ShieldAlert,
  ArrowRight,
  Layers,
  Sparkles,
  AlertCircle,
  Eye,
  Trash2,
  Play,
  HelpCircle,
  AlertTriangle,
  Award,
  MoreVertical,
} from 'lucide-react';
import {
  Personnel,
  PersonnelSalaryConfig,
  PayrollSlip,
  PayrollCalculateItem,
  PayrollCalculateResponse,
  PayrollAdjustment,
} from '../types';
import {
  fetchSalaryConfigs,
  fetchSalaryConfig,
  saveSalaryConfig,
  calculatePayrollSimulation,
  fetchPayrollSlips,
  createPayrollSlip,
  updatePayrollSlip,
  deletePayrollSlip,
  fetchPayrollAdjustments,
} from '../api';
import { SalaryConfigModal } from './payroll/SalaryConfigModal';
import { ContractsBreakdownModal } from './payroll/ContractsBreakdownModal';
import { PayrollSlipModal } from './payroll/PayrollSlipModal';
import { PayrollAdjustmentsModal } from './payroll/PayrollAdjustmentsModal';
import { PayrollAdjustmentsTab } from './payroll/PayrollAdjustmentsTab';
import {
  toPersianDigits,
  formatPersianDate,
  getTodayJalali,
  jalaliToGregorian,
  gregorianToJalali,
  isPersonnelActive,
  getAvatarUrl,
} from '../utils';
import { PersonnelAvatar } from './PersonnelAvatar';

interface PayrollViewProps {
  personnelList: Personnel[];
  currentPersonnel: Personnel | null;
  isAdmin: boolean;
  showToast: (msg: string, type?: 'success' | 'error' | 'info') => void;
  onOpenCustomerReport?: (
    customerId: string,
    reportId?: string | null,
    fallbackInfo?: { company_name?: string; manager_name?: string }
  ) => void;
}

const JALALI_MONTH_NAMES = [
  'فروردین',
  'اردیبهشت',
  'خرداد',
  'تیر',
  'مرداد',
  'شهریور',
  'مهر',
  'آبان',
  'آذر',
  'دی',
  'بهمن',
  'اسفند',
];

export const PayrollView: React.FC<PayrollViewProps> = ({
  personnelList,
  currentPersonnel,
  isAdmin,
  showToast,
  onOpenCustomerReport,
}) => {
  // SubTabs: 'calculations' (محاسبه ماهانه), 'adjustments' (پاداش و کسری), 'configs' (قرارداد پرسنل), 'slips' (آرشیو فیش‌ها)
  const [activeSubTab, setActiveSubTab] = useState<'calculations' | 'adjustments' | 'configs' | 'slips'>('calculations');

  // Month & Year Filter
  const todayJalali = getTodayJalali();
  const [selectedYear, setSelectedYear] = useState<number>(todayJalali.jy);
  const [selectedMonth, setSelectedMonth] = useState<number>(todayJalali.jm);

  // Data states
  const [isBulkCalculating, setIsBulkCalculating] = useState(false);
  const [calculatingPersonnelIds, setCalculatingPersonnelIds] = useState<Set<string>>(new Set());
  const [calculatedMap, setCalculatedMap] = useState<Record<string, PayrollCalculateItem>>({});
  const [salaryConfigs, setSalaryConfigs] = useState<PersonnelSalaryConfig[]>([]);
  const [payrollSlips, setPayrollSlips] = useState<PayrollSlip[]>([]);
  const [adjustmentsList, setAdjustmentsList] = useState<PayrollAdjustment[]>([]);
  const [isLoadingAdjustments, setIsLoadingAdjustments] = useState(false);

  // Search & Filters
  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | 'draft' | 'approved' | 'paid'>('all');
  const [archiveYearFilter, setArchiveYearFilter] = useState<number | 'all'>('all');
  const [archiveMonthFilter, setArchiveMonthFilter] = useState<number | 'all'>('all');

  // Modals state
  const [editingPersonnel, setEditingPersonnel] = useState<Personnel | null>(null);
  const [isConfigModalOpen, setIsConfigModalOpen] = useState(false);
  const [selectedBreakdownItem, setSelectedBreakdownItem] = useState<PayrollCalculateItem | null>(null);
  const [isBreakdownModalOpen, setIsBreakdownModalOpen] = useState(false);
  const [viewingSlip, setViewingSlip] = useState<PayrollSlip | null>(null);
  const [isSlipModalOpen, setIsSlipModalOpen] = useState(false);
  const [adjustingPersonnel, setAdjustingPersonnel] = useState<Personnel | null>(null);
  const [pendingIssueWarning, setPendingIssueWarning] = useState<{
    mode: 'single' | 'bulk';
    item?: PayrollCalculateItem;
    items?: PayrollCalculateItem[];
    pendingAdjustmentsCount: number;
    pendingUnitCount: number;
  } | null>(null);

  // Mark Paid Dialog State
  const [payingSlip, setPayingSlip] = useState<PayrollSlip | null>(null);
  const [paymentRefInput, setPaymentRefInput] = useState('');
  const [isMarkingPaid, setIsMarkingPaid] = useState(false);

  // Slips Archive 3-Dot Action Menu & Delete Confirmation Dialog State
  const [openSlipMenu, setOpenSlipMenu] = useState<{
    slip: PayrollSlip;
    displayName: string;
    top: number;
    left: number;
  } | null>(null);
  const [deletingSlip, setDeletingSlip] = useState<{
    slip: PayrollSlip;
    displayName: string;
  } | null>(null);
  const [isDeletingSlip, setIsDeletingSlip] = useState(false);

  // Duplicate Slip Alert Modal State
  const [duplicateSlipAlert, setDuplicateSlipAlert] = useState<{
    mode: 'single' | 'bulk';
    monthName: string;
    year: number;
    duplicates: Array<{
      personnelId: string;
      personnelName: string;
      existingSlip: PayrollSlip;
    }>;
    freshItems?: PayrollCalculateItem[];
  } | null>(null);

  useEffect(() => {
    if (!openSlipMenu) return;
    const handleClose = () => setOpenSlipMenu(null);
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpenSlipMenu(null);
    };
    window.addEventListener('scroll', handleClose, true);
    window.addEventListener('resize', handleClose);
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      window.removeEventListener('scroll', handleClose, true);
      window.removeEventListener('resize', handleClose);
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [openSlipMenu]);

  // Compute Gregorian Date Range from Jalali Month
  const getMonthDateRange = (jy: number, jm: number) => {
    const daysInMonth = jm <= 6 ? 31 : jm <= 11 ? 30 : 29;
    const gStart = jalaliToGregorian(jy, jm, 1);
    const gEnd = jalaliToGregorian(jy, jm, daysInMonth);

    const fromDate = `${gStart.gy}-${String(gStart.gm).padStart(2, '0')}-${String(gStart.gd).padStart(2, '0')}T00:00:00.000Z`;
    const toDate = `${gEnd.gy}-${String(gEnd.gm).padStart(2, '0')}-${String(gEnd.gd).padStart(2, '0')}T23:59:59.999Z`;

    return { fromDate, toDate };
  };

  // Determine the Jalali (year, month) of a payroll slip reliably across any timezone using midpoint timestamp
  const getSlipJalaliPeriod = (slip: PayrollSlip): { jy: number; jm: number } | null => {
    const parseMs = (val?: string | null): number | null => {
      if (!val) return null;
      const ms = Date.parse(String(val));
      return Number.isFinite(ms) ? ms : null;
    };
    const startMs = parseMs(slip.from_date);
    const endMs = parseMs(slip.to_date);
    let targetMs: number | null = null;
    if (startMs !== null && endMs !== null) {
      targetMs = Math.round((startMs + endMs) / 2);
    } else if (startMs !== null) {
      targetMs = startMs + 12 * 3600 * 1000;
    } else {
      targetMs = parseMs(slip.date_created);
    }
    if (targetMs === null) return null;
    const d = new Date(targetMs);
    const j = gregorianToJalali(d.getUTCFullYear(), d.getUTCMonth() + 1, d.getUTCDate());
    return { jy: j.jy, jm: j.jm };
  };

  // Find an existing issued slip for a personnel in a specific Jalali year/month
  const findExistingSlipForPeriod = (
    personnelId: string | number,
    jy: number,
    jm: number
  ): PayrollSlip | undefined => {
    const rawTarget = String(personnelId || '');
    const cleanTarget = rawTarget.replace(/^p-/, '');
    return payrollSlips.find((s) => {
      const sPId = String(s.personnel_id || '');
      const samePerson = sPId === rawTarget || sPId.replace(/^p-/, '') === cleanTarget;
      if (!samePerson) return false;
      const period = getSlipJalaliPeriod(s);
      return period !== null && period.jy === jy && period.jm === jm;
    });
  };

  // Load salary configs
  const loadConfigs = async () => {
    try {
      const configs = await fetchSalaryConfigs();
      setSalaryConfigs(configs);
    } catch (err: any) {
      console.warn('Configs load error:', err.message);
    }
  };

  // Load issued slips
  const loadSlips = async () => {
    try {
      const slips = await fetchPayrollSlips();
      setPayrollSlips(slips);
    } catch (err: any) {
      console.warn('Slips load error:', err.message);
    }
  };

  // Load bonuses & deductions
  const loadAdjustments = async () => {
    setIsLoadingAdjustments(true);
    try {
      const list = await fetchPayrollAdjustments();
      setAdjustmentsList(list);
    } catch (err: any) {
      console.warn('Adjustments load error:', err.message);
    } finally {
      setIsLoadingAdjustments(false);
    }
  };

  // Calculate for a single personnel (lightweight, on-demand)
  const handleCalculateSingle = async (personnelId: string, silent = false) => {
    const cfg = salaryConfigs.find((c) => String(c.personnel_id) === String(personnelId) && c.is_active !== false);
    if (!cfg) {
      if (!silent) {
        showToast('برای این همکار هنوز قرارداد حقوقی تعریف نشده است. ابتدا قرارداد را تعریف کنید.', 'info');
        const p = personnelList.find((x) => x.id === personnelId);
        if (p) {
          setEditingPersonnel(p);
          setIsConfigModalOpen(true);
        }
      }
      return;
    }

    setCalculatingPersonnelIds((prev) => new Set(prev).add(personnelId));
    try {
      const { fromDate, toDate } = getMonthDateRange(selectedYear, selectedMonth);
      const res = await calculatePayrollSimulation({
        from_date: fromDate,
        to_date: toDate,
        personnel_id: personnelId,
        target_year: selectedYear,
        target_month: selectedMonth,
      });

      if (res.items && res.items.length > 0) {
        const item = res.items[0];
        setCalculatedMap((prev) => ({
          ...prev,
          [personnelId]: item,
        }));
        setSelectedBreakdownItem((prev) =>
          prev && String(prev.personnel_id) === String(personnelId) ? item : prev
        );
        if (!silent) {
          showToast(`محاسبه حقوق ${item.personnel_name} با موفقیت انجام شد`, 'success');
        }
      }
    } catch (err: any) {
      if (!silent) {
        showToast(err.message || 'خطا در محاسبه حقوق همکار', 'error');
      }
    } finally {
      setCalculatingPersonnelIds((prev) => {
        const next = new Set(prev);
        next.delete(personnelId);
        return next;
      });
    }
  };

  // Bulk calculate for all personnel who have an active config
  const handleCalculateAll = async () => {
    setIsBulkCalculating(true);
    try {
      const { fromDate, toDate } = getMonthDateRange(selectedYear, selectedMonth);
      const res = await calculatePayrollSimulation({
        from_date: fromDate,
        to_date: toDate,
        target_year: selectedYear,
        target_month: selectedMonth,
      });

      const nextMap: Record<string, PayrollCalculateItem> = {};
      res.items.forEach((item) => {
        nextMap[item.personnel_id] = item;
      });
      setCalculatedMap(nextMap);
      showToast(`محاسبه حقوق تمام پرسنل انجام شد (${toPersianDigits(res.items.length)} نفر)`, 'success');
    } catch (err: any) {
      showToast(err.message || 'خطا در محاسبه گروهی حقوق', 'error');
    } finally {
      setIsBulkCalculating(false);
    }
  };

  // Reload data when month changes
  useEffect(() => {
    setCalculatedMap({});
    loadConfigs();
    loadSlips();
    loadAdjustments();
  }, [selectedYear, selectedMonth]);

  // Helpers
  const formatToman = (val: number | null | undefined) => {
    return toPersianDigits((val || 0).toLocaleString('en-US'));
  };

  // Save Config handler
  const handleSaveConfig = async (config: PersonnelSalaryConfig) => {
    await saveSalaryConfig(config);
    await loadConfigs();
    // Auto recalculate that personnel if already in current view
    if (config.personnel_id) {
      handleCalculateSingle(config.personnel_id);
    }
  };

  // Build slip payload with adjustments + adjustment_ids + split commission & threshold breakdown
  const buildSlipPayload = (item: PayrollCalculateItem, fromDate: string, toDate: string) => ({
    personnel_id: item.personnel_id,
    personnel_name: item.personnel_name,
    from_date: fromDate,
    to_date: toDate,
    base_salary_amount: item.base_salary_amount,
    total_contracts_amount: item.total_contracts_amount,
    contracts_count: item.contracts_count,
    commission_amount: item.commission_amount,
    percentage_commission_amount: item.percentage_commission_amount ?? item.commission_amount,
    unit_commission_amount: item.unit_commission_amount ?? 0,
    advances_deducted: item.advances_deducted,
    bonuses_amount: item.bonuses_amount,
    deductions_amount: item.deductions_amount,
    net_payable: item.net_payable,
    calculation_breakdown: {
      salary_config: item.salary_config,
      commission_breakdown: item.commission_breakdown,
      base_salary_threshold_breakdown: item.base_salary_threshold_breakdown || null,
      percentage_sales_amount: item.percentage_sales_amount ?? item.total_contracts_amount,
      unit_sales_amount: item.unit_sales_amount ?? 0,
      approved_unit_items_count: item.approved_unit_items_count ?? 0,
      contracts: item.contracts_list,
      advances: item.advances_list,
      adjustments: item.adjustments_list || [],
    },
    adjustment_ids: (item.adjustments_list || []).map((a) => a.id),
    status: 'approved' as const,
  });

  // Execute single slip creation
  const executeIssueSlip = async (item: PayrollCalculateItem) => {
    try {
      const { fromDate, toDate } = getMonthDateRange(selectedYear, selectedMonth);
      const payload = buildSlipPayload(item, fromDate, toDate);

      const created = await createPayrollSlip(payload);
      showToast(`فیش حقوقی برای ${item.personnel_name} با موفقیت صادر شد`, 'success');
      await Promise.all([loadSlips(), loadAdjustments()]);
      setCalculatedMap((prev) => {
        const next = { ...prev };
        delete next[item.personnel_id];
        return next;
      });
      setViewingSlip(Array.isArray(created) ? created[0] : (created as PayrollSlip));
      setIsSlipModalOpen(true);
    } catch (err: any) {
      await loadSlips();
      showToast(err.message || 'خطا در صدور فیش حقوقی', 'error');
    }
  };

  // Finalize / Issue single slip (blocks duplicates in the same Jalali month)
  const handleIssueSlip = async (item: PayrollCalculateItem) => {
    if (!item.has_config) {
      showToast('حکم حقوقی این همکار تعریف نشده است و امکان صدور فیش وجود ندارد.', 'error');
      return;
    }

    const existingSlip = findExistingSlipForPeriod(item.personnel_id, selectedYear, selectedMonth);
    if (existingSlip) {
      setDuplicateSlipAlert({
        mode: 'single',
        monthName: JALALI_MONTH_NAMES[selectedMonth - 1],
        year: selectedYear,
        duplicates: [
          {
            personnelId: item.personnel_id,
            personnelName: item.personnel_name,
            existingSlip,
          },
        ],
      });
      return;
    }

    const pendingAdjustmentsCount = Number(item.pending_adjustments_count || 0);
    const pendingUnitCount = Number(item.pending_unit_commissions_count || 0);
    if (pendingAdjustmentsCount > 0 || pendingUnitCount > 0) {
      setPendingIssueWarning({
        mode: 'single',
        item,
        pendingAdjustmentsCount,
        pendingUnitCount,
      });
      return;
    }

    await executeIssueSlip(item);
  };

  // Execute bulk slips creation
  const executeIssueCalculatedSlips = async (calculatedItems: PayrollCalculateItem[]) => {
    try {
      const { fromDate, toDate } = getMonthDateRange(selectedYear, selectedMonth);
      const batchPayload = calculatedItems.map((item) => buildSlipPayload(item, fromDate, toDate));

      await createPayrollSlip(batchPayload);
      showToast(`فیش‌های حقوقی برای ${toPersianDigits(calculatedItems.length)} نفر صادر گردید`, 'success');
      await Promise.all([loadSlips(), loadAdjustments()]);
      setCalculatedMap({});
      setActiveSubTab('slips');
    } catch (err: any) {
      await loadSlips();
      showToast(err.message || 'خطا در صدور فیش‌ها', 'error');
    }
  };

  // Proceed with issuing a verified non-duplicate list of bulk items
  const proceedWithBulkItems = async (targetItems: PayrollCalculateItem[]) => {
    if (targetItems.length === 0) return;

    const totalPendingAdj = targetItems.reduce(
      (sum, it) => sum + Number(it.pending_adjustments_count || 0),
      0
    );
    const totalPendingUnit = targetItems.reduce(
      (sum, it) => sum + Number(it.pending_unit_commissions_count || 0),
      0
    );
    if (totalPendingAdj > 0 || totalPendingUnit > 0) {
      setPendingIssueWarning({
        mode: 'bulk',
        items: targetItems,
        pendingAdjustmentsCount: totalPendingAdj,
        pendingUnitCount: totalPendingUnit,
      });
      return;
    }

    await executeIssueCalculatedSlips(targetItems);
  };

  // Issue all calculated slips (checks duplicates in selected Jalali month first)
  const handleIssueCalculatedSlips = async () => {
    const calculatedItems = Object.values(calculatedMap).filter((item) => item.has_config);
    if (calculatedItems.length === 0) {
      showToast('هنوز هیچ همکاری محاسبه نشده است. ابتدا روی دکمه محاسبه کلیک کنید.', 'info');
      return;
    }

    const duplicateEntries: Array<{
      personnelId: string;
      personnelName: string;
      existingSlip: PayrollSlip;
    }> = [];
    const freshItems: PayrollCalculateItem[] = [];

    for (const item of calculatedItems) {
      const existingSlip = findExistingSlipForPeriod(item.personnel_id, selectedYear, selectedMonth);
      if (existingSlip) {
        duplicateEntries.push({
          personnelId: item.personnel_id,
          personnelName: item.personnel_name,
          existingSlip,
        });
      } else {
        freshItems.push(item);
      }
    }

    if (duplicateEntries.length > 0) {
      setDuplicateSlipAlert({
        mode: 'bulk',
        monthName: JALALI_MONTH_NAMES[selectedMonth - 1],
        year: selectedYear,
        duplicates: duplicateEntries,
        freshItems,
      });
      return;
    }

    await proceedWithBulkItems(freshItems);
  };

  // Submit Mark Paid
  const handleConfirmPaid = async () => {
    if (!payingSlip) return;
    setIsMarkingPaid(true);
    try {
      await updatePayrollSlip(payingSlip.id, {
        status: 'paid',
        payment_date: new Date().toISOString(),
        payment_ref: paymentRefInput.trim() || undefined,
      });
      showToast('وضعیت فیش به «پرداخت شده» تغییر یافت', 'success');
      setPayingSlip(null);
      setPaymentRefInput('');
      await loadSlips();
    } catch (err: any) {
      showToast(err.message || 'خطا در ثبت واریز', 'error');
    } finally {
      setIsMarkingPaid(false);
    }
  };

  // Request delete slip (opens confirmation modal)
  const requestDeleteSlip = (slip: PayrollSlip, displayName?: string) => {
    const person = personnelList.find((p) => String(p.id) === String(slip.personnel_id));
    const resolvedName =
      displayName ||
      person?.name ||
      (slip.personnel_name && slip.personnel_name !== String(slip.personnel_id) ? slip.personnel_name : '') ||
      'همکار گرامی';
    setOpenSlipMenu(null);
    setDeletingSlip({ slip, displayName: resolvedName });
  };

  // Confirm delete slip
  const handleConfirmDeleteSlip = async () => {
    if (!deletingSlip) return;
    setIsDeletingSlip(true);
    try {
      await deletePayrollSlip(deletingSlip.slip.id);
      if (viewingSlip && String(viewingSlip.id) === String(deletingSlip.slip.id)) {
        setIsSlipModalOpen(false);
        setViewingSlip(null);
      }
      setCalculatedMap((prev) => {
        const next = { ...prev };
        delete next[String(deletingSlip.slip.personnel_id)];
        return next;
      });
      setDeletingSlip(null);
      showToast('فیش حقوقی با موفقیت حذف گردید', 'success');
      await Promise.all([loadSlips(), loadAdjustments()]);
    } catch (err: any) {
      showToast(err.message || 'خطا در حذف فیش حقوقی', 'error');
    } finally {
      setIsDeletingSlip(false);
    }
  };

  // Filtered personnel list for calculations & contracts (active personnel only)
  const activePersonnelList = personnelList.filter((p) => isPersonnelActive(p));
  const filteredPersonnel = activePersonnelList.filter((p) => {
    if (!searchQuery.trim()) return true;
    const q = searchQuery.toLowerCase().trim();
    return p.name.toLowerCase().includes(q) || (p.role && p.role.toLowerCase().includes(q));
  });

  // Dynamic KPI sums from calculated items
  const calculatedItemsList = Object.values(calculatedMap).filter((item) => item.has_config);
  const totalCalculatedPayable = calculatedItemsList.reduce((sum, item) => sum + item.net_payable, 0);
  const totalCalculatedSales = calculatedItemsList.reduce((sum, item) => sum + item.total_contracts_amount, 0);
  const totalCalculatedContracts = calculatedItemsList.reduce((sum, item) => sum + item.contracts_count, 0);
  const totalCalculatedAdvances = calculatedItemsList.reduce((sum, item) => sum + item.advances_deducted, 0);

  // Pending bonus requests count across all adjustments (for manager alert badge)
  const totalPendingAdjustmentsCount = adjustmentsList.filter((a) => a.status === 'pending').length;

  // Helper to get unlinked adjustments summary for an employee in selected Jalali period
  const getUnlinkedAdjustmentsForMonth = (personnelId: string) => {
    const relevant = adjustmentsList.filter(
      (a) =>
        String(a.personnel_id) === String(personnelId) &&
        !a.payroll_slip_id &&
        Number(a.target_year) === Number(selectedYear) &&
        Number(a.target_month) === Number(selectedMonth)
    );
    const approvedBonus = relevant
      .filter((a) => a.status === 'approved' && a.type === 'bonus')
      .reduce((s, a) => s + (Number(a.approved_amount ?? a.amount) || 0), 0);
    const approvedDeduction = relevant
      .filter((a) => a.status === 'approved' && a.type === 'deduction')
      .reduce((s, a) => s + (Number(a.approved_amount ?? a.amount) || 0), 0);
    const pendingCount = relevant.filter((a) => a.status === 'pending').length;
    return { approvedBonus, approvedDeduction, pendingCount };
  };

  return (
    <div className="space-y-6 animate-in fade-in duration-200 text-right">
      {/* 1. Header Banner - Fixed Light & Dark Contrast */}
      <div className="relative overflow-hidden rounded-2xl bg-white dark:bg-[#121212] border border-slate-200 dark:border-[#282828] p-4 sm:p-6 shadow-sm dark:shadow-xl transition-colors">
        <div className="relative z-10 flex flex-col lg:flex-row items-stretch lg:items-center justify-between gap-4">
          <div className="flex items-center gap-3 sm:gap-3.5 min-w-0">
            <div className="w-11 h-11 sm:w-12 sm:h-12 rounded-2xl bg-emerald-50 text-emerald-700 border border-emerald-200 dark:bg-[#1DB954]/20 dark:border-[#1DB954]/40 dark:text-[#1DB954] flex items-center justify-center shadow-xs shrink-0">
              <WalletCards className="w-5 h-5 sm:w-6 sm:h-6 stroke-[2.2]" />
            </div>
            <div className="min-w-0">
              <div className="flex items-center flex-wrap gap-2">
                <h1 className="text-base sm:text-xl font-black text-slate-900 dark:text-white tracking-tight whitespace-nowrap">
                  مدیریت حقوق و دستمزد
                </h1>
                <span className="text-[10px] px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-800 dark:bg-[#1DB954]/20 dark:text-[#1DB954] font-bold whitespace-nowrap shrink-0">
                  ویژه مدیریت
                </span>
              </div>
              <p className="text-[11px] sm:text-xs text-slate-600 dark:text-[#888] mt-1 leading-relaxed">
                محاسبه پورسانت قراردادها، کسر مساعده‌ها و صدور فیش‌های مالی
              </p>
            </div>
          </div>

          {/* SubTab Navigation Buttons - 2x2 Grid on Mobile, Single Row on Desktop */}
          <div className="grid grid-cols-2 sm:flex sm:items-center gap-1.5 p-1 rounded-xl bg-slate-100 dark:bg-[#1a1a1a] border border-slate-200 dark:border-[#2a2a2a] w-full lg:w-auto">
            <button
              onClick={() => setActiveSubTab('calculations')}
              className={`flex items-center justify-center gap-1.5 sm:gap-2 px-2.5 sm:px-3.5 py-2 rounded-lg text-xs font-bold transition-all cursor-pointer whitespace-nowrap ${
                activeSubTab === 'calculations'
                  ? 'bg-emerald-600 text-white dark:bg-[#1DB954] dark:text-black shadow-md'
                  : 'text-slate-600 dark:text-[#A7A7A7] hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              <Calculator className="w-3.5 h-3.5 shrink-0" />
              <span>محاسبه ماهانه</span>
            </button>

            <button
              onClick={() => setActiveSubTab('adjustments')}
              className={`flex items-center justify-center gap-1.5 sm:gap-2 px-2.5 sm:px-3.5 py-2 rounded-lg text-xs font-bold transition-all cursor-pointer whitespace-nowrap ${
                activeSubTab === 'adjustments'
                  ? 'bg-emerald-600 text-white dark:bg-[#1DB954] dark:text-black shadow-md'
                  : 'text-slate-600 dark:text-[#A7A7A7] hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              <Award className="w-3.5 h-3.5 shrink-0" />
              <span>پاداش و کسری</span>
              {totalPendingAdjustmentsCount > 0 && (
                <span
                  className={`text-[10px] px-1.5 py-0.2 rounded-full font-mono font-bold shrink-0 ${
                    activeSubTab === 'adjustments'
                      ? 'bg-black text-[#1DB954]'
                      : 'bg-amber-500 text-black'
                  }`}
                >
                  {toPersianDigits(totalPendingAdjustmentsCount)}
                </span>
              )}
            </button>

            <button
              onClick={() => setActiveSubTab('configs')}
              className={`flex items-center justify-center gap-1.5 sm:gap-2 px-2.5 sm:px-3.5 py-2 rounded-lg text-xs font-bold transition-all cursor-pointer whitespace-nowrap ${
                activeSubTab === 'configs'
                  ? 'bg-emerald-600 text-white dark:bg-[#1DB954] dark:text-black shadow-md'
                  : 'text-slate-600 dark:text-[#A7A7A7] hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              <Edit2 className="w-3.5 h-3.5 shrink-0" />
              <span>قرارداد پرسنل</span>
            </button>

            <button
              onClick={() => setActiveSubTab('slips')}
              className={`flex items-center justify-center gap-1.5 sm:gap-2 px-2.5 sm:px-3.5 py-2 rounded-lg text-xs font-bold transition-all cursor-pointer whitespace-nowrap ${
                activeSubTab === 'slips'
                  ? 'bg-emerald-600 text-white dark:bg-[#1DB954] dark:text-black shadow-md'
                  : 'text-slate-600 dark:text-[#A7A7A7] hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              <FileText className="w-3.5 h-3.5 shrink-0" />
              <span>آرشیو فیش‌ها</span>
              {payrollSlips.length > 0 && (
                <span className="text-[10px] px-1.5 py-0.2 rounded-full bg-slate-200 dark:bg-white/20 text-slate-800 dark:text-white font-mono font-bold shrink-0">
                  {toPersianDigits(payrollSlips.length)}
                </span>
              )}
            </button>
          </div>
        </div>
      </div>

      {/* ------------------------------------------------------------- */}
      {/* TAB 1: Calculations (محاسبه ماهانه)                           */}
      {/* ------------------------------------------------------------- */}
      {activeSubTab === 'calculations' && (
        <div className="space-y-5">
          {/* Month Selector Bar & Action Controls */}
          <div className="flex flex-col lg:flex-row items-stretch lg:items-center justify-between gap-3.5 p-3.5 sm:p-4 rounded-2xl bg-white dark:bg-[#161616] border border-slate-200 dark:border-[#262626] shadow-xs">
            {/* Jalali Month Selector */}
            <div className="flex flex-wrap items-center gap-2 sm:gap-3">
              <div className="flex items-center gap-1.5 text-xs font-bold text-slate-700 dark:text-[#CCC] whitespace-nowrap">
                <Calendar className="w-4 h-4 text-emerald-600 dark:text-[#1DB954] shrink-0" />
                <span>دوره محاسباتی:</span>
              </div>

              <div className="flex items-center gap-2 flex-1 sm:flex-initial">
                {/* Month Dropdown */}
                <select
                  value={selectedMonth}
                  onChange={(e) => setSelectedMonth(Number(e.target.value))}
                  className="flex-1 sm:flex-initial min-w-[100px] px-3 py-2 rounded-xl bg-slate-50 dark:bg-[#202020] border border-slate-300 dark:border-[#333] text-xs font-bold text-slate-900 dark:text-white focus:outline-hidden focus:border-emerald-500 cursor-pointer"
                >
                  {JALALI_MONTH_NAMES.map((name, idx) => (
                    <option key={idx + 1} value={idx + 1}>
                      {name}
                    </option>
                  ))}
                </select>

                {/* Year Dropdown */}
                <select
                  value={selectedYear}
                  onChange={(e) => setSelectedYear(Number(e.target.value))}
                  className="px-3 py-2 rounded-xl bg-slate-50 dark:bg-[#202020] border border-slate-300 dark:border-[#333] text-xs font-mono font-bold text-slate-900 dark:text-white focus:outline-hidden focus:border-emerald-500 cursor-pointer"
                >
                  {[todayJalali.jy - 1, todayJalali.jy, todayJalali.jy + 1].map((yr) => (
                    <option key={yr} value={yr}>
                      {toPersianDigits(yr)}
                    </option>
                  ))}
                </select>

                {/* Quick Today Pill */}
                <button
                  onClick={() => {
                    setSelectedYear(todayJalali.jy);
                    setSelectedMonth(todayJalali.jm);
                  }}
                  className="text-[11px] px-2.5 py-2 rounded-xl bg-emerald-50 text-emerald-700 hover:bg-emerald-100 dark:bg-[#1DB954]/10 dark:text-[#1DB954] dark:hover:bg-[#1DB954]/20 font-bold border border-emerald-500/30 transition-colors cursor-pointer whitespace-nowrap shrink-0"
                >
                  ماه جاری
                </button>
              </div>
            </div>

            {/* Actions: On-demand Bulk or Partial */}
            <div className="grid grid-cols-1 sm:flex sm:flex-wrap items-center gap-2">
              <button
                onClick={handleCalculateAll}
                disabled={isBulkCalculating}
                className="w-full sm:w-auto flex items-center justify-center gap-2 px-3.5 py-2.5 sm:py-2 rounded-xl bg-slate-100 hover:bg-slate-200 dark:bg-[#222] dark:hover:bg-[#2a2a2a] text-slate-700 dark:text-[#CCC] text-xs font-bold transition-colors cursor-pointer disabled:opacity-50 whitespace-nowrap"
                title="محاسبه تمام پرسنلی که دارای حکم تعریف‌شده هستند"
              >
                <RefreshCw className={`w-3.5 h-3.5 shrink-0 ${isBulkCalculating ? 'animate-spin text-emerald-600' : ''}`} />
                <span>محاسبه همه پرسنل</span>
              </button>

              <button
                onClick={handleIssueCalculatedSlips}
                disabled={calculatedItemsList.length === 0}
                className="w-full sm:w-auto flex items-center justify-center gap-2 px-4 py-2.5 sm:py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 dark:bg-[#1DB954] dark:hover:bg-[#1ed760] text-white dark:text-black text-xs font-bold shadow-md shadow-emerald-600/20 dark:shadow-[#1DB954]/25 transition-all cursor-pointer disabled:opacity-40 whitespace-nowrap"
              >
                <CheckCircle2 className="w-4 h-4 shrink-0" />
                <span>صدور فیش‌های محاسبه‌شده ({toPersianDigits(calculatedItemsList.length)} نفر)</span>
              </button>
            </div>
          </div>

          {/* KPI Dashboard Cards (Only reflecting computed data) */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-3.5">
            <div className="p-3.5 sm:p-4 rounded-2xl bg-white dark:bg-[#161616] border border-slate-200 dark:border-[#262626] shadow-xs flex items-center justify-between gap-3">
              <div className="min-w-0 flex-1">
                <span className="text-xs text-slate-500 dark:text-[#888] block mb-1">خالص پرداختی افراد محاسبه‌شده:</span>
                <span className="text-base sm:text-xl font-black text-emerald-600 dark:text-[#1DB954] font-mono whitespace-nowrap block">
                  {formatToman(totalCalculatedPayable)} <span className="text-xs font-normal">تومان</span>
                </span>
                <span className="text-[10px] text-slate-400 block mt-0.5 whitespace-nowrap">
                  ({toPersianDigits(calculatedItemsList.length)} از {toPersianDigits(activePersonnelList.length)} همکار)
                </span>
              </div>
              <div className="w-10 h-10 rounded-xl bg-emerald-500/10 dark:bg-[#1DB954]/15 border border-emerald-500/20 text-emerald-600 dark:text-[#1DB954] flex items-center justify-center shrink-0">
                <DollarSign className="w-5 h-5" />
              </div>
            </div>

            <div className="p-3.5 sm:p-4 rounded-2xl bg-white dark:bg-[#161616] border border-slate-200 dark:border-[#262626] shadow-xs flex items-center justify-between gap-3">
              <div className="min-w-0 flex-1">
                <span className="text-xs text-slate-500 dark:text-[#888] block mb-1">ارزش قراردادهای محاسبه‌شده:</span>
                <span className="text-base sm:text-xl font-black text-slate-900 dark:text-white font-mono whitespace-nowrap block">
                  {formatToman(totalCalculatedSales)} <span className="text-xs font-normal">تومان</span>
                </span>
              </div>
              <div className="w-10 h-10 rounded-xl bg-blue-500/10 border border-blue-500/20 text-blue-500 flex items-center justify-center shrink-0">
                <TrendingUp className="w-5 h-5" />
              </div>
            </div>

            <div className="p-3.5 sm:p-4 rounded-2xl bg-white dark:bg-[#161616] border border-slate-200 dark:border-[#262626] shadow-xs flex items-center justify-between gap-3">
              <div className="min-w-0 flex-1">
                <span className="text-xs text-slate-500 dark:text-[#888] block mb-1">تعداد قراردادهای موفق:</span>
                <span className="text-base sm:text-xl font-black text-slate-900 dark:text-white font-mono whitespace-nowrap block">
                  {toPersianDigits(totalCalculatedContracts)} <span className="text-xs font-normal">قرارداد</span>
                </span>
              </div>
              <div className="w-10 h-10 rounded-xl bg-amber-500/10 border border-amber-500/20 text-amber-500 flex items-center justify-center shrink-0">
                <FileText className="w-5 h-5" />
              </div>
            </div>

            <div className="p-3.5 sm:p-4 rounded-2xl bg-white dark:bg-[#161616] border border-slate-200 dark:border-[#262626] shadow-xs flex items-center justify-between gap-3">
              <div className="min-w-0 flex-1">
                <span className="text-xs text-slate-500 dark:text-[#888] block mb-1">مساعده‌های کسر شده:</span>
                <span className="text-base sm:text-xl font-black text-rose-500 font-mono whitespace-nowrap block">
                  {formatToman(totalCalculatedAdvances)} <span className="text-xs font-normal">تومان</span>
                </span>
              </div>
              <div className="w-10 h-10 rounded-xl bg-rose-500/10 border border-rose-500/20 text-rose-500 flex items-center justify-center shrink-0">
                <Wallet className="w-5 h-5" />
              </div>
            </div>
          </div>

          {/* Search Box */}
          <div className="relative">
            <Search className="w-4 h-4 text-slate-400 absolute right-3.5 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="جستجو بر اساس نام همکار یا سمت..."
              className="w-full pr-10 pl-4 py-2.5 rounded-xl bg-white dark:bg-[#161616] border border-slate-200 dark:border-[#282828] text-xs text-slate-900 dark:text-white focus:outline-hidden focus:border-emerald-500"
            />
          </div>

          {/* Personnel Calculations - Mobile Cards */}
          <div className="md:hidden space-y-3">
            {filteredPersonnel.length === 0 ? (
              <div className="p-8 text-center text-xs text-slate-500 bg-white dark:bg-[#161616] rounded-2xl border border-slate-200 dark:border-[#262626]">
                همکاری یافت نشد.
              </div>
            ) : (
              filteredPersonnel.map((p) => {
                const cfg = salaryConfigs.find((c) => String(c.personnel_id) === String(p.id) && c.is_active !== false);
                const hasConfig = Boolean(cfg);
                const calculatedItem = calculatedMap[p.id];
                const isCalculatingThis = calculatingPersonnelIds.has(p.id);
                const existingMonthSlip = findExistingSlipForPeriod(p.id, selectedYear, selectedMonth);
                const liveSummary = getUnlinkedAdjustmentsForMonth(p.id);
                const bonusVal = calculatedItem ? Number(calculatedItem.bonuses_amount || 0) : liveSummary.approvedBonus;
                const dedVal = calculatedItem ? Number(calculatedItem.deductions_amount || 0) : liveSummary.approvedDeduction;
                const pendCount = calculatedItem ? Number(calculatedItem.pending_adjustments_count || 0) : liveSummary.pendingCount;

                return (
                  <div
                    key={p.id}
                    className="p-3.5 rounded-2xl bg-white dark:bg-[#161616] border border-slate-200 dark:border-[#262626] shadow-xs space-y-3"
                  >
                    {/* Header: Personnel + Salary Model */}
                    <div className="flex items-start justify-between gap-2">
                      <div className="flex items-center gap-2.5 min-w-0">
                        <div className="w-9 h-9 rounded-full bg-slate-200 dark:bg-[#282828] flex items-center justify-center font-bold text-xs text-slate-700 dark:text-[#1DB954] shrink-0 overflow-hidden relative">
                          <span>{p.name.charAt(0)}</span>
                          {getAvatarUrl(p.profile_image || p.avatar, p.name) ? (
                            <img
                              src={getAvatarUrl(p.profile_image || p.avatar, p.name)}
                              alt={p.name}
                              loading="eager"
                              decoding="async"
                              className="absolute inset-0 w-full h-full object-cover"
                              onError={(e) => {
                                e.currentTarget.style.display = 'none';
                              }}
                            />
                          ) : null}
                        </div>
                        <div className="min-w-0">
                          <div className="font-bold text-xs text-slate-900 dark:text-white truncate">{p.name}</div>
                          <div className="flex items-center flex-wrap gap-1.5 mt-0.5">
                            <span className="text-[10px] text-slate-400 whitespace-nowrap">
                              {p.role === 'admin' ? 'مدیر سیستم' : p.role === 'sales_manager' ? 'مدیر فروش' : 'کارشناس فروش'}
                            </span>
                            {existingMonthSlip && (
                              <button
                                type="button"
                                onClick={() => {
                                  setViewingSlip(existingMonthSlip);
                                  setIsSlipModalOpen(true);
                                }}
                                className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md bg-blue-50 text-blue-700 dark:bg-blue-500/15 dark:text-blue-400 border border-blue-200 dark:border-blue-500/30 text-[10px] font-bold cursor-pointer whitespace-nowrap"
                              >
                                <CheckCircle2 className="w-2.5 h-2.5 shrink-0" />
                                <span>فیش صادر شده</span>
                              </button>
                            )}
                          </div>
                        </div>
                      </div>

                      {!cfg ? (
                        <button
                          onClick={() => {
                            setEditingPersonnel(p);
                            setIsConfigModalOpen(true);
                          }}
                          className="inline-flex items-center gap-1 px-2 py-1 rounded-lg text-[10px] font-bold bg-amber-50 text-amber-700 dark:bg-amber-500/15 dark:text-amber-400 border border-amber-500/30 cursor-pointer whitespace-nowrap shrink-0"
                        >
                          <AlertTriangle className="w-3 h-3 shrink-0" />
                          <span>تعریف نشده</span>
                        </button>
                      ) : (
                        <span
                          className={`inline-flex items-center px-2 py-1 rounded-lg text-[10px] font-bold whitespace-nowrap shrink-0 ${
                            cfg.salary_type === 'fixed'
                              ? 'bg-blue-50 text-blue-700 dark:bg-blue-500/15 dark:text-blue-400'
                              : cfg.salary_type === 'commission'
                              ? 'bg-amber-50 text-amber-700 dark:bg-amber-500/15 dark:text-amber-400'
                              : 'bg-emerald-50 text-emerald-700 dark:bg-[#1DB954]/15 dark:text-[#1DB954]'
                          }`}
                        >
                          {cfg.salary_type === 'fixed'
                            ? 'حقوق ثابت'
                            : cfg.salary_type === 'commission'
                            ? `پورسانت (${cfg.commission_model === 'flat' ? 'ثابت' : 'پله‌ای'})`
                            : `ثابت + پورسانت`}
                        </span>
                      )}
                    </div>

                    {/* Calculated Stats Grid */}
                    {calculatedItem ? (
                      <div className="p-2.5 rounded-xl bg-slate-50 dark:bg-[#121212] border border-slate-200/80 dark:border-[#242424] space-y-2 text-xs">
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-slate-500 dark:text-[#888] whitespace-nowrap">قراردادهای ماه:</span>
                          <button
                            type="button"
                            onClick={() => {
                              setSelectedBreakdownItem(calculatedItem);
                              setIsBreakdownModalOpen(true);
                            }}
                            className="font-mono font-bold text-slate-900 dark:text-white flex items-center gap-1 whitespace-nowrap cursor-pointer"
                          >
                            <span>{formatToman(calculatedItem.total_contracts_amount)} ت</span>
                            <span className="text-[10px] text-slate-400 font-sans">({toPersianDigits(calculatedItem.contracts_count)})</span>
                            <Eye className="w-3 h-3 text-emerald-600 dark:text-[#1DB954]" />
                          </button>
                        </div>

                        <div className="flex items-center justify-between gap-2">
                          <span className="text-slate-500 dark:text-[#888] whitespace-nowrap">پورسانت:</span>
                          <span className="font-mono font-bold text-emerald-600 dark:text-[#1DB954] whitespace-nowrap">
                            {formatToman(calculatedItem.commission_amount)} ت
                          </span>
                        </div>

                        <div className="flex items-center justify-between gap-2">
                          <span className="text-slate-500 dark:text-[#888] whitespace-nowrap">حقوق پایه:</span>
                          <span className="font-mono font-bold text-slate-700 dark:text-[#CCC] whitespace-nowrap">
                            {formatToman(calculatedItem.base_salary_amount)} ت
                          </span>
                        </div>

                        {calculatedItem.advances_deducted > 0 && (
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-slate-500 dark:text-[#888] whitespace-nowrap">مساعده:</span>
                            <span className="font-mono font-bold text-rose-500 whitespace-nowrap">
                              - {formatToman(calculatedItem.advances_deducted)} ت
                            </span>
                          </div>
                        )}

                        {(bonusVal > 0 || dedVal > 0 || pendCount > 0) && (
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-slate-500 dark:text-[#888] whitespace-nowrap">پاداش / کسری:</span>
                            <div className="flex items-center gap-1.5 font-mono text-[11px] font-bold whitespace-nowrap">
                              {bonusVal > 0 && <span className="text-emerald-600 dark:text-[#1DB954]">+{formatToman(bonusVal)} ت</span>}
                              {dedVal > 0 && <span className="text-rose-500">-{formatToman(dedVal)} ت</span>}
                              {pendCount > 0 && (
                                <span className="px-1.5 py-0.5 rounded bg-amber-500/15 text-amber-600 dark:text-amber-400 text-[10px] font-sans">
                                  {toPersianDigits(pendCount)} در انتظار
                                </span>
                              )}
                            </div>
                          </div>
                        )}

                        <div className="pt-2 border-t border-slate-200 dark:border-[#242424] flex items-center justify-between gap-2">
                          <span className="font-bold text-slate-800 dark:text-white whitespace-nowrap">خالص پرداختی:</span>
                          <span className="font-mono font-black text-sm text-emerald-700 dark:text-[#1DB954] whitespace-nowrap">
                            {formatToman(calculatedItem.net_payable)} تومان
                          </span>
                        </div>
                      </div>
                    ) : (
                      <div className="flex items-center justify-between gap-2 px-3 py-2 rounded-xl bg-slate-50 dark:bg-[#121212] border border-slate-200/70 dark:border-[#242424] text-[11px]">
                        <span className="text-slate-500 dark:text-[#888] whitespace-nowrap">وضعیت پردازش:</span>
                        <span className={hasConfig ? 'text-slate-400 italic whitespace-nowrap' : 'text-amber-600 dark:text-amber-400 font-bold whitespace-nowrap'}>
                          {hasConfig ? 'نیازمند پردازش' : 'حکم تعریف نشده'}
                        </span>
                      </div>
                    )}

                    {/* Action Buttons */}
                    <div className="flex flex-wrap items-center gap-2 pt-1">
                      {!hasConfig ? (
                        <button
                          onClick={() => {
                            setEditingPersonnel(p);
                            setIsConfigModalOpen(true);
                          }}
                          className="flex-1 flex items-center justify-center gap-1.5 px-3 py-2 rounded-xl bg-amber-500/10 hover:bg-amber-500/20 text-amber-700 dark:text-amber-400 border border-amber-500/30 text-xs font-bold transition-colors cursor-pointer whitespace-nowrap"
                        >
                          <Plus className="w-3.5 h-3.5 shrink-0" />
                          <span>تعریف حکم</span>
                        </button>
                      ) : (
                        <>
                          <button
                            onClick={() => handleCalculateSingle(p.id)}
                            disabled={isCalculatingThis}
                            className={`flex-1 flex items-center justify-center gap-1.5 px-3 py-2 rounded-xl text-xs font-bold transition-all cursor-pointer whitespace-nowrap ${
                              calculatedItem
                                ? 'bg-slate-100 hover:bg-slate-200 dark:bg-[#202020] dark:hover:bg-[#282828] text-slate-700 dark:text-[#CCC]'
                                : 'bg-emerald-50 text-emerald-700 hover:bg-emerald-100 dark:bg-[#1DB954]/15 dark:text-[#1DB954] border border-emerald-500/30'
                            }`}
                          >
                            <Play className={`w-3 h-3 shrink-0 ${isCalculatingThis ? 'animate-spin' : ''}`} />
                            <span>{isCalculatingThis ? 'در حال محاسبه...' : calculatedItem ? 'محاسبه مجدد' : 'محاسبه حقوق'}</span>
                          </button>

                          <button
                            type="button"
                            onClick={() => setAdjustingPersonnel(p)}
                            className="flex items-center justify-center gap-1 px-3 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 dark:bg-[#202020] text-slate-700 dark:text-[#CCC] text-xs font-bold cursor-pointer whitespace-nowrap"
                          >
                            <Award className="w-3.5 h-3.5 shrink-0" />
                            <span>پاداش / کسری</span>
                          </button>

                          {calculatedItem && (
                            <button
                              onClick={() => handleIssueSlip(calculatedItem)}
                              className="w-full flex items-center justify-center gap-1.5 px-3 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 dark:bg-[#1DB954] dark:hover:bg-[#1ed760] text-white dark:text-black font-bold text-xs shadow-xs transition-colors cursor-pointer whitespace-nowrap"
                            >
                              <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                              <span>صدور فیش رسمی</span>
                            </button>
                          )}
                        </>
                      )}
                    </div>
                  </div>
                );
              })
            )}
          </div>

          {/* Personnel Calculations Table - Desktop & Tablet Single-line */}
          <div className="hidden md:block bg-white dark:bg-[#161616] rounded-2xl border border-slate-200 dark:border-[#262626] overflow-hidden shadow-xs">
            <div className="overflow-x-auto">
              <table className="w-full min-w-max text-xs text-right">
                <thead className="bg-slate-50 dark:bg-[#1a1a1a] text-slate-500 dark:text-[#888] font-bold border-b border-slate-200 dark:border-[#282828]">
                  <tr>
                    <th className="p-3.5 whitespace-nowrap">همکار</th>
                    <th className="p-3.5 whitespace-nowrap">ساختار حکم حقوقی</th>
                    <th className="p-3.5 whitespace-nowrap">قراردادهای ماه</th>
                    <th className="p-3.5 whitespace-nowrap">پورسانت</th>
                    <th className="p-3.5 whitespace-nowrap">حقوق پایه</th>
                    <th className="p-3.5 whitespace-nowrap">مساعده</th>
                    <th className="p-3.5 whitespace-nowrap">پاداش / کسری</th>
                    <th className="p-3.5 whitespace-nowrap">خالص پرداختی</th>
                    <th className="p-3.5 text-center whitespace-nowrap">پردازش و صدور</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-[#222]">
                  {filteredPersonnel.length === 0 ? (
                    <tr>
                      <td colSpan={9} className="p-8 text-center text-slate-500 whitespace-nowrap">
                        همکاری یافت نشد.
                      </td>
                    </tr>
                  ) : (
                    filteredPersonnel.map((p) => {
                      const cfg = salaryConfigs.find((c) => String(c.personnel_id) === String(p.id) && c.is_active !== false);
                      const hasConfig = Boolean(cfg);
                      const calculatedItem = calculatedMap[p.id];
                      const isCalculatingThis = calculatingPersonnelIds.has(p.id);
                      const existingMonthSlip = findExistingSlipForPeriod(p.id, selectedYear, selectedMonth);

                      return (
                        <tr
                          key={p.id}
                          className="hover:bg-slate-50/70 dark:hover:bg-[#1c1c1c] transition-colors"
                        >
                          {/* Personnel Info */}
                          <td className="p-3.5 whitespace-nowrap">
                            <div className="flex items-center gap-2.5">
                              <div className="w-8 h-8 rounded-full bg-slate-200 dark:bg-[#282828] flex items-center justify-center font-bold text-xs text-slate-700 dark:text-[#1DB954] shrink-0 overflow-hidden relative">
                                <span>{p.name.charAt(0)}</span>
                                {getAvatarUrl(p.profile_image || p.avatar, p.name) ? (
                                  <img
                                    src={getAvatarUrl(p.profile_image || p.avatar, p.name)}
                                    alt={p.name}
                                    loading="eager"
                                    decoding="async"
                                    className="absolute inset-0 w-full h-full object-cover"
                                    onError={(e) => {
                                      e.currentTarget.style.display = 'none';
                                    }}
                                  />
                                ) : null}
                              </div>
                              <div>
                                <div className="flex items-center gap-1.5">
                                  <span className="font-bold text-slate-900 dark:text-white whitespace-nowrap">{p.name}</span>
                                  {existingMonthSlip && (
                                    <button
                                      type="button"
                                      onClick={() => {
                                        setViewingSlip(existingMonthSlip);
                                        setIsSlipModalOpen(true);
                                      }}
                                      className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md bg-blue-50 text-blue-700 hover:bg-blue-100 dark:bg-blue-500/15 dark:text-blue-400 dark:hover:bg-blue-500/25 border border-blue-200 dark:border-blue-500/30 text-[10px] font-bold transition-colors cursor-pointer whitespace-nowrap"
                                      title={`فیش حقوقی این ماه قبلاً صادر شده است (SLIP-${toPersianDigits(existingMonthSlip.id)}) — کلیک برای مشاهده`}
                                    >
                                      <CheckCircle2 className="w-2.5 h-2.5" />
                                      <span>فیش صادر شده</span>
                                    </button>
                                  )}
                                </div>
                                <span className="text-[10px] text-slate-400 block whitespace-nowrap">
                                  {p.role === 'admin'
                                    ? 'مدیر سیستم'
                                    : p.role === 'sales_manager'
                                    ? 'مدیر فروش'
                                    : 'کارشناس فروش'}
                                </span>
                              </div>
                            </div>
                          </td>

                          {/* Salary Model Badge - If undefined, explicit "تعریف نشده" */}
                          <td className="p-3.5 whitespace-nowrap">
                            {!cfg ? (
                              <button
                                onClick={() => {
                                  setEditingPersonnel(p);
                                  setIsConfigModalOpen(true);
                                }}
                                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-[11px] font-bold bg-amber-50 text-amber-700 dark:bg-amber-500/15 dark:text-amber-400 border border-amber-500/30 hover:bg-amber-100 transition-colors cursor-pointer whitespace-nowrap"
                                title="کلیک برای تعریف حکم حقوقی"
                              >
                                <AlertTriangle className="w-3 h-3 shrink-0" />
                                <span>تعریف نشده</span>
                              </button>
                            ) : (
                              <span
                                className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[11px] font-bold whitespace-nowrap ${
                                  cfg.salary_type === 'fixed'
                                    ? 'bg-blue-50 text-blue-700 dark:bg-blue-500/15 dark:text-blue-400'
                                    : cfg.salary_type === 'commission'
                                    ? 'bg-amber-50 text-amber-700 dark:bg-amber-500/15 dark:text-amber-400'
                                    : 'bg-emerald-50 text-emerald-700 dark:bg-[#1DB954]/15 dark:text-[#1DB954]'
                                }`}
                              >
                                {cfg.salary_type === 'fixed'
                                  ? 'حقوق ثابت'
                                  : cfg.salary_type === 'commission'
                                  ? `پورسانت (${cfg.commission_model === 'flat' ? 'ثابت' : 'پله‌ای'})`
                                  : `ثابت + پورسانت (${cfg.commission_model === 'flat' ? 'ثابت' : 'پله‌ای'})`}
                              </span>
                            )}
                          </td>

                          {/* Contract Volume & Count */}
                          <td className="p-3.5 whitespace-nowrap">
                            {!hasConfig ? (
                              <span className="text-slate-400 text-xs">-</span>
                            ) : !calculatedItem ? (
                              <span className="text-slate-400 text-xs italic whitespace-nowrap">هنوز پردازش نشده</span>
                            ) : (
                              <button
                                onClick={() => {
                                  setSelectedBreakdownItem(calculatedItem);
                                  setIsBreakdownModalOpen(true);
                                }}
                                className="inline-flex flex-col text-right group cursor-pointer transition-transform hover:scale-105"
                                title="مشاهده ریز قراردادها و بررسی فروش‌های تعدادی"
                              >
                                <span className="font-mono font-bold text-slate-900 dark:text-white group-hover:text-emerald-600 dark:group-hover:text-[#1DB954] flex items-center gap-1 whitespace-nowrap">
                                  <span>{formatToman(calculatedItem.total_contracts_amount)} ت</span>
                                  <Eye className="w-3 h-3 opacity-0 group-hover:opacity-100 transition-opacity" />
                                </span>
                                <span className="text-[10px] text-slate-400 whitespace-nowrap">
                                  {toPersianDigits(calculatedItem.contracts_count)} قرارداد
                                </span>
                                {Number(calculatedItem.pending_unit_commissions_count || 0) > 0 && (
                                  <span className="inline-flex items-center gap-1 mt-0.5 px-1.5 py-0.5 rounded bg-amber-500/15 text-amber-700 dark:text-amber-400 text-[10px] font-bold whitespace-nowrap">
                                    <Clock className="w-2.5 h-2.5" />
                                    <span>{toPersianDigits(calculatedItem.pending_unit_commissions_count || 0)} تعدادی در انتظار تایید</span>
                                  </span>
                                )}
                              </button>
                            )}
                          </td>

                          {/* Commission */}
                          <td className="p-3.5 whitespace-nowrap">
                            {!hasConfig || !calculatedItem ? (
                              <span className="text-slate-400 text-xs">-</span>
                            ) : (
                              <div className="flex flex-col">
                                <span className="font-mono font-bold text-emerald-600 dark:text-[#1DB954] whitespace-nowrap">
                                  {formatToman(calculatedItem.commission_amount)} ت
                                </span>
                                {(Number(calculatedItem.unit_commission_amount || 0) > 0 ||
                                  Number(calculatedItem.unit_contracts_count || 0) > 0) && (
                                  <span className="text-[10px] font-mono text-slate-500 dark:text-[#888] mt-0.5 whitespace-nowrap">
                                    درصدی: {formatToman(calculatedItem.percentage_commission_amount ?? 0)} | تعدادی:{' '}
                                    {formatToman(calculatedItem.unit_commission_amount ?? 0)}
                                  </span>
                                )}
                              </div>
                            )}
                          </td>

                          {/* Base Salary */}
                          <td className="p-3.5 whitespace-nowrap">
                            {!hasConfig || !calculatedItem ? (
                              <span className="text-slate-400 text-xs">-</span>
                            ) : (
                              <div className="flex flex-col">
                                <span className="font-mono text-slate-700 dark:text-[#CCC] font-bold whitespace-nowrap">
                                  {formatToman(calculatedItem.base_salary_amount)} ت
                                </span>
                                {calculatedItem.base_salary_threshold_breakdown?.threshold_active &&
                                  !calculatedItem.base_salary_threshold_breakdown.target_met && (
                                    <div className="flex flex-col gap-0.5 mt-0.5">
                                      <span className="text-[10px] font-mono line-through text-slate-400 whitespace-nowrap">
                                        {formatToman(calculatedItem.base_salary_threshold_breakdown.configured_base_salary)} ت
                                      </span>
                                      <span
                                        className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-amber-500/15 text-amber-700 dark:text-amber-400 text-[10px] font-bold w-fit whitespace-nowrap"
                                        title={calculatedItem.base_salary_threshold_breakdown.note}
                                      >
                                        {calculatedItem.base_salary_threshold_breakdown.below_target_mode === 'prorata'
                                          ? `${toPersianDigits(
                                              Math.round(
                                                (calculatedItem.base_salary_threshold_breakdown.fulfillment_ratio || 0) * 100
                                              )
                                            )}٪ نسبی`
                                          : 'کف فروش محقق نشد'}
                                      </span>
                                    </div>
                                  )}
                              </div>
                            )}
                          </td>

                          {/* Advances */}
                          <td className="p-3.5 whitespace-nowrap">
                            {!hasConfig || !calculatedItem ? (
                              <span className="text-slate-400 text-xs">-</span>
                            ) : calculatedItem.advances_deducted > 0 ? (
                              <span className="font-mono text-rose-500 font-bold whitespace-nowrap">
                                - {formatToman(calculatedItem.advances_deducted)} ت
                              </span>
                            ) : (
                              <span className="text-slate-400">-</span>
                            )}
                          </td>

                          {/* Bonuses & Deductions */}
                          <td className="p-3.5 whitespace-nowrap">
                            {(() => {
                              const liveSummary = getUnlinkedAdjustmentsForMonth(p.id);
                              const bonusVal = calculatedItem
                                ? Number(calculatedItem.bonuses_amount || 0)
                                : liveSummary.approvedBonus;
                              const dedVal = calculatedItem
                                ? Number(calculatedItem.deductions_amount || 0)
                                : liveSummary.approvedDeduction;
                              const pendCount = calculatedItem
                                ? Number(calculatedItem.pending_adjustments_count || 0)
                                : liveSummary.pendingCount;

                              return (
                                <button
                                  type="button"
                                  onClick={() => setAdjustingPersonnel(p)}
                                  className="inline-flex flex-col items-start gap-0.5 text-right group cursor-pointer px-2 py-1 rounded-lg hover:bg-slate-100 dark:hover:bg-[#242424] transition-colors whitespace-nowrap"
                                  title="مدیریت و ثبت پاداش یا کسری این همکار"
                                >
                                  {bonusVal > 0 && (
                                    <span className="font-mono font-bold text-emerald-600 dark:text-[#1DB954] text-[11px] whitespace-nowrap">
                                      + {formatToman(bonusVal)} ت
                                    </span>
                                  )}
                                  {dedVal > 0 && (
                                    <span className="font-mono font-bold text-rose-600 dark:text-rose-400 text-[11px] whitespace-nowrap">
                                      - {formatToman(dedVal)} ت
                                    </span>
                                  )}
                                  {pendCount > 0 && (
                                    <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-amber-500/15 text-amber-700 dark:text-amber-400 text-[10px] font-bold whitespace-nowrap">
                                      <Clock className="w-2.5 h-2.5" />
                                      <span>{toPersianDigits(pendCount)} در انتظار</span>
                                    </span>
                                  )}
                                  {bonusVal === 0 && dedVal === 0 && pendCount === 0 && (
                                    <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-slate-400 group-hover:text-emerald-600 dark:group-hover:text-[#1DB954] whitespace-nowrap">
                                      <Plus className="w-3 h-3" />
                                      <span>ثبت پاداش / کسری</span>
                                    </span>
                                  )}
                                </button>
                              );
                            })()}
                          </td>

                          {/* Net Payable */}
                          <td className="p-3.5 whitespace-nowrap">
                            {!hasConfig ? (
                              <span className="text-amber-600 dark:text-amber-400 text-xs font-semibold whitespace-nowrap">حکم تعریف نشده</span>
                            ) : !calculatedItem ? (
                              <span className="text-slate-400 text-xs italic whitespace-nowrap">نیازمند پردازش</span>
                            ) : (
                              <div className="flex flex-col">
                                <span className="font-mono font-black text-sm text-slate-900 dark:text-white whitespace-nowrap">
                                  {formatToman(calculatedItem.net_payable)} تومان
                                </span>
                                {calculatedItem.raw_net_payable !== undefined &&
                                  calculatedItem.raw_net_payable < 0 && (
                                    <span
                                      className="inline-flex items-center gap-1 text-[10px] text-amber-600 dark:text-amber-400 font-semibold mt-0.5 whitespace-nowrap"
                                      title={`جمع کسورات بیشتر از دریافتی است (خالص واقعی: ${formatToman(calculatedItem.raw_net_payable)} تومان)`}
                                    >
                                      <AlertTriangle className="w-3 h-3 shrink-0" />
                                      <span>کسورات بیشتر از دریافتی</span>
                                    </span>
                                  )}
                              </div>
                            )}
                          </td>

                          {/* Actions - Individual Calculation & Issuing */}
                          <td className="p-3.5 text-center whitespace-nowrap">
                            <div className="flex items-center justify-center gap-1.5">
                              {!hasConfig ? (
                                <button
                                  onClick={() => {
                                    setEditingPersonnel(p);
                                    setIsConfigModalOpen(true);
                                  }}
                                  className="flex items-center gap-1 px-3 py-1.5 rounded-lg bg-amber-500/10 hover:bg-amber-500/20 text-amber-700 dark:text-amber-400 border border-amber-500/30 text-xs font-bold transition-colors cursor-pointer whitespace-nowrap"
                                >
                                  <Plus className="w-3.5 h-3.5 shrink-0" />
                                  <span>تعریف حکم</span>
                                </button>
                              ) : (
                                <>
                                  {/* Individual Calculate Button */}
                                  <button
                                    onClick={() => handleCalculateSingle(p.id)}
                                    disabled={isCalculatingThis}
                                    className={`flex items-center gap-1 px-2.5 py-1 rounded-lg text-xs font-bold transition-all cursor-pointer whitespace-nowrap ${
                                      calculatedItem
                                        ? 'bg-slate-100 hover:bg-slate-200 dark:bg-[#202020] dark:hover:bg-[#282828] text-slate-700 dark:text-[#CCC]'
                                        : 'bg-emerald-50 text-emerald-700 hover:bg-emerald-100 dark:bg-[#1DB954]/15 dark:text-[#1DB954] border border-emerald-500/30'
                                    }`}
                                    title="محاسبه انفرادی حقوق این همکار"
                                  >
                                    <Play className={`w-3 h-3 shrink-0 ${isCalculatingThis ? 'animate-spin' : ''}`} />
                                    <span>{isCalculatingThis ? 'در حال محاسبه...' : calculatedItem ? 'محاسبه مجدد' : 'محاسبه حقوق'}</span>
                                  </button>

                                  {/* View Breakdown & Issue Slip if calculated */}
                                  {calculatedItem && (
                                    <>
                                      <button
                                        onClick={() => {
                                          setSelectedBreakdownItem(calculatedItem);
                                          setIsBreakdownModalOpen(true);
                                        }}
                                        className="p-1.5 rounded-lg text-slate-500 hover:text-slate-900 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-[#252525] transition-colors cursor-pointer shrink-0"
                                        title="ریز محاسبات و قراردادها"
                                      >
                                        <Eye className="w-4 h-4" />
                                      </button>

                                      <button
                                        onClick={() => handleIssueSlip(calculatedItem)}
                                        className="px-2.5 py-1 rounded-lg bg-emerald-600 hover:bg-emerald-700 dark:bg-[#1DB954] dark:hover:bg-[#1ed760] text-white dark:text-black font-bold text-xs shadow-xs transition-colors cursor-pointer whitespace-nowrap"
                                        title="صدور فیش رسمی برای این همکار"
                                      >
                                        صدور فیش
                                      </button>
                                    </>
                                  )}
                                </>
                              )}
                            </div>
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* ------------------------------------------------------------- */}
      {/* TAB 1.5: Bonuses & Deductions Management (پاداش و کسری)       */}
      {/* ------------------------------------------------------------- */}
      {activeSubTab === 'adjustments' && (
        <PayrollAdjustmentsTab
          adjustments={adjustmentsList}
          personnelList={activePersonnelList}
          selectedYear={selectedYear}
          selectedMonth={selectedMonth}
          isLoading={isLoadingAdjustments}
          onRefresh={async () => {
            await loadAdjustments();
            setCalculatedMap({});
          }}
          showToast={showToast}
        />
      )}

      {/* ------------------------------------------------------------- */}
      {/* TAB 2: Personnel Salary Configurations (قرارداد پرسنل)           */}
      {/* ------------------------------------------------------------- */}
      {activeSubTab === 'configs' && (
        <div className="space-y-4">
          <div className="flex items-center justify-between p-4 rounded-2xl bg-white dark:bg-[#161616] border border-slate-200 dark:border-[#262626]">
            <div>
              <h2 className="text-sm font-bold text-slate-900 dark:text-white">
                قراردادها و فرمول‌های مالی پرسنل
              </h2>
              <p className="text-xs text-slate-500 dark:text-[#888] mt-0.5">
                تعیین فرمول پورسانت (ثابت یا پله‌ای)، عطف‌به‌ماسبق یا مازاد، و حقوق ثابت برای هر فرد
              </p>
            </div>
          </div>

          {/* Personnel Configs - Mobile Cards */}
          <div className="md:hidden space-y-3">
            {activePersonnelList.map((p) => {
              const cfg = salaryConfigs.find((c) => String(c.personnel_id) === String(p.id));
              const hasConfig = Boolean(cfg);

              return (
                <div
                  key={p.id}
                  className="p-3.5 rounded-2xl bg-white dark:bg-[#161616] border border-slate-200 dark:border-[#262626] shadow-xs space-y-3"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex items-center gap-2.5 min-w-0">
                      <PersonnelAvatar
                        name={p.name}
                        personnelId={p.id}
                        avatar={p.profile_image || p.avatar}
                        personnelList={personnelList}
                        size="md"
                      />
                      <div className="min-w-0">
                        <span className="font-bold text-xs text-slate-900 dark:text-white block truncate">{p.name}</span>
                        <span className="text-[10px] text-slate-400 block truncate">{p.email}</span>
                      </div>
                    </div>

                    {!cfg ? (
                      <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-amber-50 text-amber-800 dark:bg-amber-500/15 dark:text-amber-400 border border-amber-500/30 whitespace-nowrap shrink-0">
                        تعریف نشده
                      </span>
                    ) : (
                      <span
                        className={`px-2 py-0.5 rounded-full text-[10px] font-bold whitespace-nowrap shrink-0 ${
                          cfg.is_active !== false
                            ? 'bg-emerald-100 text-emerald-800 dark:bg-[#1DB954]/20 dark:text-[#1DB954]'
                            : 'bg-slate-100 text-slate-600 dark:bg-[#282828] dark:text-[#888]'
                        }`}
                      >
                        {cfg.is_active !== false ? 'فعال' : 'غیرفعال'}
                      </span>
                    )}
                  </div>

                  {cfg && (
                    <div className="p-2.5 rounded-xl bg-slate-50 dark:bg-[#121212] border border-slate-200/80 dark:border-[#242424] space-y-1.5 text-xs">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-slate-500 dark:text-[#888] whitespace-nowrap">نوع حقوق:</span>
                        <span className="font-bold text-slate-800 dark:text-white whitespace-nowrap">
                          {cfg.salary_type === 'fixed'
                            ? 'فقط حقوق ثابت'
                            : cfg.salary_type === 'commission'
                            ? 'فقط پورسانت'
                            : 'ثابت + پورسانت'}
                        </span>
                      </div>

                      {cfg.salary_type !== 'commission' && (
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-slate-500 dark:text-[#888] whitespace-nowrap">حقوق پایه ثابت:</span>
                          <span className="font-mono font-bold text-slate-900 dark:text-white whitespace-nowrap">
                            {formatToman(cfg.base_salary)} تومان
                          </span>
                        </div>
                      )}

                      {cfg.salary_type !== 'fixed' && (
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-slate-500 dark:text-[#888] whitespace-nowrap">مدل پورسانت:</span>
                          <span className="font-mono font-bold text-emerald-600 dark:text-[#1DB954] whitespace-nowrap">
                            {cfg.commission_model === 'flat'
                              ? `درصد ثابت (${toPersianDigits(cfg.flat_rate_percent)}٪)`
                              : `پله‌ای (${toPersianDigits(cfg.commission_tiers?.length || 0)} پله)`}
                          </span>
                        </div>
                      )}

                      {cfg.salary_type !== 'fixed' && cfg.commission_model !== 'flat' && (
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-slate-500 dark:text-[#888] whitespace-nowrap">رفتار پله‌ای:</span>
                          <span
                            className={`font-bold whitespace-nowrap ${
                              cfg.tiered_calculation_mode === 'retroactive'
                                ? 'text-blue-600 dark:text-blue-400'
                                : 'text-emerald-600 dark:text-[#1DB954]'
                            }`}
                          >
                            {cfg.tiered_calculation_mode === 'retroactive' ? 'عطف‌به‌ماسبق' : 'پله‌ای مازاد'}
                          </span>
                        </div>
                      )}

                      <div className="flex items-center justify-between gap-2">
                        <span className="text-slate-500 dark:text-[#888] whitespace-nowrap">کف فروش:</span>
                        <span className="font-mono text-slate-700 dark:text-[#CCC] whitespace-nowrap">
                          {cfg.min_sales_target && cfg.min_sales_target > 0 ? `${formatToman(cfg.min_sales_target)} ت` : 'از ریال اول'}
                        </span>
                      </div>

                      {cfg.require_min_sales_for_base_salary && cfg.salary_type !== 'commission' && (
                        <div className="pt-1">
                          <span className="inline-flex items-center px-2 py-0.5 rounded bg-amber-500/15 text-amber-700 dark:text-amber-400 text-[10px] font-bold whitespace-nowrap">
                            کف حقوق ثابت فعال
                          </span>
                        </div>
                      )}
                    </div>
                  )}

                  <button
                    onClick={() => {
                      setEditingPersonnel(p);
                      setIsConfigModalOpen(true);
                    }}
                    className={`w-full flex items-center justify-center gap-1.5 px-3 py-2 rounded-xl text-xs font-bold transition-colors cursor-pointer whitespace-nowrap ${
                      !hasConfig
                        ? 'bg-emerald-600 hover:bg-emerald-700 dark:bg-[#1DB954] dark:hover:bg-[#1ed760] text-white dark:text-black shadow-xs'
                        : 'bg-slate-100 hover:bg-slate-200 dark:bg-[#202020] dark:hover:bg-[#282828] text-slate-700 dark:text-white'
                    }`}
                  >
                    {!hasConfig ? (
                      <Plus className="w-3.5 h-3.5 shrink-0" />
                    ) : (
                      <Edit2 className="w-3.5 h-3.5 text-emerald-600 dark:text-[#1DB954] shrink-0" />
                    )}
                    <span>{!hasConfig ? 'تعریف قرارداد حقوقی' : 'ویرایش قرارداد'}</span>
                  </button>
                </div>
              );
            })}
          </div>

          {/* Personnel Configs Table - Desktop & Tablet Single-line */}
          <div className="hidden md:block bg-white dark:bg-[#161616] rounded-2xl border border-slate-200 dark:border-[#262626] overflow-hidden shadow-xs">
            <div className="overflow-x-auto">
              <table className="w-full min-w-max text-xs text-right">
                <thead className="bg-slate-50 dark:bg-[#1a1a1a] text-slate-500 dark:text-[#888] font-bold border-b border-slate-200 dark:border-[#282828]">
                  <tr>
                    <th className="p-3.5 whitespace-nowrap">همکار</th>
                    <th className="p-3.5 whitespace-nowrap">نوع حقوق</th>
                    <th className="p-3.5 whitespace-nowrap">حقوق پایه ثابت</th>
                    <th className="p-3.5 whitespace-nowrap">مدل پورسانت</th>
                    <th className="p-3.5 whitespace-nowrap">رفتار پله‌ای</th>
                    <th className="p-3.5 whitespace-nowrap">کف فروش</th>
                    <th className="p-3.5 whitespace-nowrap">وضعیت</th>
                    <th className="p-3.5 text-center whitespace-nowrap">عملیات</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-[#222]">
                  {activePersonnelList.map((p) => {
                    const cfg = salaryConfigs.find((c) => String(c.personnel_id) === String(p.id));
                    const hasConfig = Boolean(cfg);

                    return (
                      <tr key={p.id} className="hover:bg-slate-50/70 dark:hover:bg-[#1c1c1c] transition-colors">
                        <td className="p-3.5 whitespace-nowrap">
                          <div className="flex items-center gap-2.5">
                            <PersonnelAvatar
                              name={p.name}
                              personnelId={p.id}
                              avatar={p.profile_image || p.avatar}
                              personnelList={personnelList}
                              size="md"
                            />
                            <div>
                              <span className="font-bold text-slate-900 dark:text-white block whitespace-nowrap">{p.name}</span>
                              <span className="text-[10px] text-slate-400 whitespace-nowrap">{p.email}</span>
                            </div>
                          </div>
                        </td>

                        <td className="p-3.5 whitespace-nowrap">
                          {!cfg ? (
                            <span className="px-2.5 py-1 rounded-full text-xs font-bold bg-amber-50 text-amber-800 dark:bg-amber-500/15 dark:text-amber-400 border border-amber-500/30 whitespace-nowrap">
                              تعریف نشده
                            </span>
                          ) : (
                            <span className="font-bold text-slate-700 dark:text-[#CCC] whitespace-nowrap">
                              {cfg.salary_type === 'fixed'
                                ? 'فقط حقوق ثابت'
                                : cfg.salary_type === 'commission'
                                ? 'فقط پورسانت'
                                : 'ثابت + پورسانت'}
                            </span>
                          )}
                        </td>

                        <td className="p-3.5 font-mono font-bold text-slate-900 dark:text-white whitespace-nowrap">
                          {!cfg || cfg.salary_type === 'commission' ? '-' : `${formatToman(cfg.base_salary)} تومان`}
                        </td>

                        <td className="p-3.5 whitespace-nowrap">
                          {!cfg ? (
                            <span className="text-slate-400">-</span>
                          ) : cfg.salary_type === 'fixed' ? (
                            <span className="text-slate-400 whitespace-nowrap">فاقد پورسانت</span>
                          ) : cfg.commission_model === 'flat' ? (
                            <span className="font-mono text-emerald-600 dark:text-[#1DB954] font-bold whitespace-nowrap">
                              درصد ثابت ({toPersianDigits(cfg.flat_rate_percent)}٪)
                            </span>
                          ) : (
                            <span className="font-mono text-emerald-600 dark:text-[#1DB954] font-bold whitespace-nowrap">
                              پله‌ای ({toPersianDigits(cfg.commission_tiers?.length || 0)} پله)
                            </span>
                          )}
                        </td>

                        <td className="p-3.5 whitespace-nowrap">
                          {!cfg || cfg.salary_type === 'fixed' || cfg.commission_model === 'flat' ? (
                            <span className="text-slate-400">-</span>
                          ) : cfg.tiered_calculation_mode === 'retroactive' ? (
                            <span className="text-blue-600 dark:text-blue-400 font-bold whitespace-nowrap">عطف‌به‌ماسبق (کل فروش)</span>
                          ) : (
                            <span className="text-emerald-600 dark:text-[#1DB954] font-bold whitespace-nowrap">پله‌ای مازاد (براکت)</span>
                          )}
                        </td>

                        <td className="p-3.5 font-mono text-slate-600 dark:text-[#AAA] whitespace-nowrap">
                          {!cfg ? (
                            <span className="text-slate-400">-</span>
                          ) : (
                            <div className="flex flex-col gap-1">
                              <span className="whitespace-nowrap">
                                {cfg.min_sales_target && cfg.min_sales_target > 0
                                  ? `${formatToman(cfg.min_sales_target)} ت`
                                  : 'از ریال اول'}
                              </span>
                              {cfg.require_min_sales_for_base_salary && cfg.salary_type !== 'commission' && (
                                <span className="inline-flex items-center px-1.5 py-0.5 rounded bg-amber-500/15 text-amber-700 dark:text-amber-400 text-[10px] font-sans font-bold w-fit whitespace-nowrap">
                                  کف حقوق ثابت فعال
                                </span>
                              )}
                            </div>
                          )}
                        </td>

                        <td className="p-3.5 whitespace-nowrap">
                          {!cfg ? (
                            <span className="text-slate-400 text-xs whitespace-nowrap">فاقد قرارداد</span>
                          ) : (
                            <span
                              className={`px-2 py-0.5 rounded-full text-[10px] font-bold whitespace-nowrap ${
                                cfg.is_active !== false
                                  ? 'bg-emerald-100 text-emerald-800 dark:bg-[#1DB954]/20 dark:text-[#1DB954]'
                                  : 'bg-slate-100 text-slate-600 dark:bg-[#282828] dark:text-[#888]'
                              }`}
                            >
                              {cfg.is_active !== false ? 'فعال' : 'غیرفعال'}
                            </span>
                          )}
                        </td>

                        <td className="p-3.5 text-center whitespace-nowrap">
                          <button
                            onClick={() => {
                              setEditingPersonnel(p);
                              setIsConfigModalOpen(true);
                            }}
                            className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-bold transition-colors mx-auto cursor-pointer whitespace-nowrap ${
                              !hasConfig
                                ? 'bg-emerald-600 hover:bg-emerald-700 dark:bg-[#1DB954] dark:hover:bg-[#1ed760] text-white dark:text-black shadow-xs'
                                : 'bg-slate-100 hover:bg-slate-200 dark:bg-[#202020] dark:hover:bg-[#282828] text-slate-700 dark:text-white'
                            }`}
                          >
                            {!hasConfig ? <Plus className="w-3.5 h-3.5 shrink-0" /> : <Edit2 className="w-3.5 h-3.5 text-emerald-600 dark:text-[#1DB954] shrink-0" />}
                            <span>{!hasConfig ? 'تعریف قرارداد حقوقی' : 'ویرایش قرارداد'}</span>
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* ------------------------------------------------------------- */}
      {/* TAB 3: Issued Slips Archive (آرشیو فیش‌ها)                     */}
      {/* ------------------------------------------------------------- */}
      {activeSubTab === 'slips' && (() => {
        const archiveYearsSet = new Set<number>([
          todayJalali.jy - 1,
          todayJalali.jy,
          todayJalali.jy + 1,
        ]);
        payrollSlips.forEach((s) => {
          const period = getSlipJalaliPeriod(s);
          if (period?.jy) archiveYearsSet.add(period.jy);
        });
        const availableArchiveYears = Array.from(archiveYearsSet).sort((a, b) => b - a);

        const filteredSlips = payrollSlips.filter((s) => {
          if (statusFilter !== 'all' && s.status !== statusFilter) return false;
          if (archiveYearFilter !== 'all' || archiveMonthFilter !== 'all') {
            const period = getSlipJalaliPeriod(s);
            if (!period) return false;
            if (archiveYearFilter !== 'all' && period.jy !== archiveYearFilter) return false;
            if (archiveMonthFilter !== 'all' && period.jm !== archiveMonthFilter) return false;
          }
          return true;
        });

        const filteredTotalNet = filteredSlips.reduce((sum, s) => sum + (Number(s.net_payable) || 0), 0);
        const hasDateFilter = archiveYearFilter !== 'all' || archiveMonthFilter !== 'all';

        return (
        <div className="space-y-4">
          {/* Filter Bar: Status + Jalali Month/Year Date Filter */}
          <div className="flex flex-col gap-3 p-3.5 sm:p-4 rounded-2xl bg-white dark:bg-[#161616] border border-slate-200 dark:border-[#262626]">
            <div className="flex flex-wrap items-center justify-between gap-2.5 sm:gap-3">
              {/* Status Filter */}
              <div className="flex flex-wrap items-center gap-1.5 sm:gap-2">
                <span className="text-xs font-bold text-slate-600 dark:text-[#AAA] whitespace-nowrap">وضعیت:</span>
                {(['all', 'draft', 'approved', 'paid'] as const).map((st) => (
                  <button
                    key={st}
                    onClick={() => setStatusFilter(st)}
                    className={`px-2.5 sm:px-3 py-1.5 rounded-xl text-xs font-bold transition-all cursor-pointer whitespace-nowrap ${
                      statusFilter === st
                        ? 'bg-emerald-600 text-white dark:bg-[#1DB954] dark:text-black'
                        : 'bg-slate-100 dark:bg-[#202020] text-slate-600 dark:text-[#888] hover:text-slate-900 dark:hover:text-white'
                    }`}
                  >
                    {st === 'all'
                      ? 'همه'
                      : st === 'draft'
                      ? 'پیش‌نویس'
                      : st === 'approved'
                      ? 'تایید شده'
                      : 'واریز شده'}
                  </button>
                ))}
              </div>

              <button
                onClick={loadSlips}
                className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-slate-100 hover:bg-slate-200 dark:bg-[#222] dark:hover:bg-[#2a2a2a] text-xs font-bold text-slate-700 dark:text-[#CCC] cursor-pointer whitespace-nowrap shrink-0"
              >
                <RefreshCw className="w-3.5 h-3.5 shrink-0" />
                <span>بروزرسانی آرشیو</span>
              </button>
            </div>

            {/* Jalali Month & Year Filter Row */}
            <div className="flex flex-wrap items-center justify-between gap-3 pt-3 border-t border-slate-100 dark:border-[#242424]">
              <div className="flex flex-wrap items-center gap-2">
                <div className="flex items-center gap-1.5 text-xs font-bold text-slate-600 dark:text-[#AAA] whitespace-nowrap">
                  <Calendar className="w-3.5 h-3.5 text-emerald-600 dark:text-[#1DB954] shrink-0" />
                  <span>فیلتر ماه:</span>
                </div>

                {/* Month Select */}
                <select
                  value={archiveMonthFilter}
                  onChange={(e) => {
                    const val = e.target.value;
                    setArchiveMonthFilter(val === 'all' ? 'all' : Number(val));
                  }}
                  className="px-3 py-1.5 rounded-xl bg-slate-50 dark:bg-[#202020] border border-slate-300 dark:border-[#333] text-xs font-bold text-slate-900 dark:text-white focus:outline-hidden focus:border-emerald-500 cursor-pointer"
                  aria-label="فیلتر بر اساس ماه شمسی"
                >
                  <option value="all">همه ماه‌ها</option>
                  {JALALI_MONTH_NAMES.map((name, idx) => (
                    <option key={idx + 1} value={idx + 1}>
                      {name}
                    </option>
                  ))}
                </select>

                {/* Year Select */}
                <select
                  value={archiveYearFilter}
                  onChange={(e) => {
                    const val = e.target.value;
                    setArchiveYearFilter(val === 'all' ? 'all' : Number(val));
                  }}
                  className="px-3 py-1.5 rounded-xl bg-slate-50 dark:bg-[#202020] border border-slate-300 dark:border-[#333] text-xs font-mono font-bold text-slate-900 dark:text-white focus:outline-hidden focus:border-emerald-500 cursor-pointer"
                  aria-label="فیلتر بر اساس سال شمسی"
                >
                  <option value="all">همه سال‌ها</option>
                  {availableArchiveYears.map((yr) => (
                    <option key={yr} value={yr}>
                      {toPersianDigits(yr)}
                    </option>
                  ))}
                </select>

                {/* Quick Current Month Button */}
                <button
                  type="button"
                  onClick={() => {
                    setArchiveYearFilter(todayJalali.jy);
                    setArchiveMonthFilter(todayJalali.jm);
                  }}
                  className={`text-[11px] px-2.5 py-1.5 rounded-xl font-bold border transition-colors cursor-pointer whitespace-nowrap ${
                    archiveYearFilter === todayJalali.jy && archiveMonthFilter === todayJalali.jm
                      ? 'bg-emerald-600 text-white border-emerald-600 dark:bg-[#1DB954] dark:text-black dark:border-[#1DB954]'
                      : 'bg-emerald-50 text-emerald-700 hover:bg-emerald-100 border-emerald-500/30 dark:bg-[#1DB954]/10 dark:text-[#1DB954] dark:hover:bg-[#1DB954]/20'
                  }`}
                >
                  ماه جاری ({JALALI_MONTH_NAMES[todayJalali.jm - 1]})
                </button>

                {hasDateFilter && (
                  <button
                    type="button"
                    onClick={() => {
                      setArchiveYearFilter('all');
                      setArchiveMonthFilter('all');
                    }}
                    className="text-[11px] px-2.5 py-1.5 rounded-xl bg-slate-100 hover:bg-slate-200 dark:bg-[#242424] dark:hover:bg-[#2e2e2e] text-slate-600 dark:text-[#BBB] font-bold transition-colors cursor-pointer whitespace-nowrap"
                  >
                    نمایش همه دوره‌ها
                  </button>
                )}
              </div>

              {/* Filtered Summary */}
              <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-slate-500 dark:text-[#999]">
                <span className="whitespace-nowrap">
                  تعداد: <strong className="font-mono text-slate-900 dark:text-white">{toPersianDigits(filteredSlips.length)} فیش</strong>
                </span>
                <span className="text-slate-300 dark:text-[#333] hidden sm:inline">|</span>
                <span className="whitespace-nowrap">
                  جمع خالص:{' '}
                  <strong className="font-mono text-emerald-600 dark:text-[#1DB954]">
                    {formatToman(filteredTotalNet)} تومان
                  </strong>
                </span>
              </div>
            </div>
          </div>

          {/* Slips Table - Single-line cells with horizontal scroll on smaller screens */}
          <div className="bg-white dark:bg-[#161616] rounded-2xl border border-slate-200 dark:border-[#262626] overflow-hidden shadow-xs">
            <div className="overflow-x-auto">
              <table className="w-full min-w-max text-xs text-right border-collapse">
                <thead className="bg-slate-50 dark:bg-[#1a1a1a] text-slate-500 dark:text-[#888] font-bold border-b border-slate-200 dark:border-[#282828]">
                  <tr>
                    <th className="px-3.5 py-3 whitespace-nowrap">شماره فیش</th>
                    <th className="px-3.5 py-3 whitespace-nowrap">همکار</th>
                    <th className="px-3.5 py-3 whitespace-nowrap">بازه تسویه</th>
                    <th className="px-3.5 py-3 whitespace-nowrap">ارزش قراردادها</th>
                    <th className="px-3.5 py-3 whitespace-nowrap">حقوق پایه</th>
                    <th className="px-3.5 py-3 whitespace-nowrap">پورسانت</th>
                    <th className="px-3.5 py-3 whitespace-nowrap">مساعده</th>
                    <th className="px-3.5 py-3 whitespace-nowrap">پاداش / کسری</th>
                    <th className="px-3.5 py-3 whitespace-nowrap">خالص پرداختی</th>
                    <th className="px-3.5 py-3 whitespace-nowrap">وضعیت</th>
                    <th className="px-3 py-3 text-center whitespace-nowrap">عملیات</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-[#222]">
                  {(() => {
                    if (filteredSlips.length === 0) {
                      return (
                        <tr>
                          <td colSpan={11} className="p-8 text-center text-slate-500 dark:text-[#888] whitespace-nowrap">
                            فیش حقوقی در این دسته‌بندی یافت نشد.
                          </td>
                        </tr>
                      );
                    }
                    return filteredSlips.map((slip) => {
                      const person = personnelList.find(
                        (p) => String(p.id) === String(slip.personnel_id)
                      );
                      const displayName =
                        person?.name ||
                        (slip.personnel_name && slip.personnel_name !== String(slip.personnel_id)
                          ? slip.personnel_name
                          : '') ||
                        person?.username ||
                        'همکار گرامی';
                      const personRoleLabel = person?.role
                        ? person.role === 'admin'
                          ? 'مدیر سیستم'
                          : person.role === 'sales_manager'
                          ? 'مدیر فروش'
                          : person.role === 'marketer'
                          ? 'کارشناس فروش'
                          : person.role
                        : '';
                      const personAvatar = getAvatarUrl(person?.profile_image || person?.avatar, displayName);
                      const pctCommVal =
                        slip.percentage_commission_amount ??
                        Math.max(0, Number(slip.commission_amount || 0) - Number(slip.unit_commission_amount || 0));
                      const unitCommVal = Number(slip.unit_commission_amount || 0);
                      const isMenuOpen = openSlipMenu && String(openSlipMenu.slip.id) === String(slip.id);

                      return (
                        <tr key={slip.id} className="hover:bg-slate-50/70 dark:hover:bg-[#1c1c1c] transition-colors">
                          <td className="px-3.5 py-3 font-mono font-bold text-slate-900 dark:text-white whitespace-nowrap">
                            SLIP-{toPersianDigits(slip.id)}
                          </td>

                          <td className="px-3.5 py-3 whitespace-nowrap">
                            <div className="inline-flex items-center gap-2 whitespace-nowrap">
                              <div className="relative w-7 h-7 rounded-full bg-emerald-100 text-emerald-800 dark:bg-[#1DB954]/20 dark:text-[#1DB954] flex items-center justify-center font-bold text-xs shrink-0 overflow-hidden">
                                <span>{displayName.charAt(0)}</span>
                                {personAvatar ? (
                                  <img
                                    src={personAvatar}
                                    alt={displayName}
                                    loading="eager"
                                    decoding="async"
                                    className="absolute inset-0 w-full h-full object-cover"
                                    onError={(e) => {
                                      e.currentTarget.style.display = 'none';
                                    }}
                                  />
                                ) : null}
                              </div>
                              <span className="font-bold text-slate-800 dark:text-white whitespace-nowrap">
                                {displayName}
                              </span>
                              {personRoleLabel && (
                                <span className="text-[10px] px-1.5 py-0.5 rounded-md bg-slate-100 dark:bg-[#242424] text-slate-500 dark:text-[#999] font-normal whitespace-nowrap">
                                  {personRoleLabel}
                                </span>
                              )}
                            </div>
                          </td>

                          <td className="px-3.5 py-3 text-slate-500 dark:text-[#AAA] font-mono whitespace-nowrap">
                            {slip.from_date ? formatPersianDate(slip.from_date) : '-'} تا{' '}
                            {slip.to_date ? formatPersianDate(slip.to_date) : '-'}
                          </td>

                          <td className="px-3.5 py-3 font-mono text-slate-700 dark:text-[#CCC] whitespace-nowrap">
                            {formatToman(slip.total_contracts_amount)} ت
                          </td>

                          <td className="px-3.5 py-3 font-mono text-slate-700 dark:text-[#CCC] whitespace-nowrap">
                            {formatToman(slip.base_salary_amount)} ت
                          </td>

                          <td
                            className="px-3.5 py-3 font-mono text-emerald-600 dark:text-[#1DB954] font-bold whitespace-nowrap"
                            title={
                              unitCommVal > 0
                                ? `پورسانت درصدی: ${formatToman(pctCommVal)} ت | پورسانت تعدادی: ${formatToman(unitCommVal)} ت`
                                : undefined
                            }
                          >
                            <span className="whitespace-nowrap">{formatToman(slip.commission_amount)} ت</span>
                            {unitCommVal > 0 && (
                              <span className="mr-1.5 text-[10px] font-sans font-semibold px-1.5 py-0.5 rounded bg-emerald-50 dark:bg-[#1DB954]/15 text-emerald-700 dark:text-[#1DB954] whitespace-nowrap">
                                + تعدادی
                              </span>
                            )}
                          </td>

                          <td className="px-3.5 py-3 font-mono text-rose-500 whitespace-nowrap">
                            {Number(slip.advances_deducted) > 0 ? `- ${formatToman(slip.advances_deducted)} ت` : '-'}
                          </td>

                          <td className="px-3.5 py-3 font-mono whitespace-nowrap">
                            <div className="inline-flex items-center gap-2 text-[11px] whitespace-nowrap">
                              {Number(slip.bonuses_amount) > 0 && (
                                <span className="text-emerald-600 dark:text-[#1DB954] font-bold whitespace-nowrap">
                                  + {formatToman(slip.bonuses_amount)} ت
                                </span>
                              )}
                              {Number(slip.deductions_amount) > 0 && (
                                <span className="text-rose-500 font-bold whitespace-nowrap">
                                  - {formatToman(slip.deductions_amount)} ت
                                </span>
                              )}
                              {Number(slip.bonuses_amount || 0) === 0 &&
                                Number(slip.deductions_amount || 0) === 0 && (
                                  <span className="text-slate-400">-</span>
                                )}
                            </div>
                          </td>

                          <td className="px-3.5 py-3 font-mono font-black text-sm text-slate-900 dark:text-white whitespace-nowrap">
                            {formatToman(slip.net_payable)} تومان
                          </td>

                          <td className="px-3.5 py-3 whitespace-nowrap">
                            <span
                              className={`inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-bold whitespace-nowrap ${
                                slip.status === 'paid'
                                  ? 'bg-emerald-100 text-emerald-800 dark:bg-[#1DB954]/20 dark:text-[#1DB954]'
                                  : slip.status === 'approved'
                                  ? 'bg-blue-100 text-blue-800 dark:bg-blue-500/20 dark:text-blue-400'
                                  : 'bg-amber-100 text-amber-800 dark:bg-amber-500/20 dark:text-amber-400'
                              }`}
                            >
                              {slip.status === 'paid' ? 'پرداخت شده' : slip.status === 'approved' ? 'تایید شده' : 'پیش‌نویس'}
                            </span>
                          </td>

                          <td className="px-3 py-3 text-center whitespace-nowrap">
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                if (isMenuOpen) {
                                  setOpenSlipMenu(null);
                                  return;
                                }
                                const rect = e.currentTarget.getBoundingClientRect();
                                const menuWidth = 184;
                                const menuHeight = slip.status !== 'paid' ? 148 : 108;
                                const openUpward = rect.bottom + menuHeight + 12 > window.innerHeight;
                                const computedTop = openUpward
                                  ? Math.max(12, rect.top - menuHeight - 6)
                                  : rect.bottom + 6;
                                const computedLeft = Math.min(
                                  Math.max(12, rect.left),
                                  window.innerWidth - menuWidth - 12
                                );
                                setOpenSlipMenu({
                                  slip,
                                  displayName,
                                  top: computedTop,
                                  left: computedLeft,
                                });
                              }}
                              className={`inline-flex items-center justify-center w-8 h-8 rounded-xl border transition-colors cursor-pointer ${
                                isMenuOpen
                                  ? 'bg-emerald-50 border-emerald-400 text-emerald-700 dark:bg-[#1DB954]/20 dark:border-[#1DB954]/50 dark:text-[#1DB954]'
                                  : 'bg-slate-100 hover:bg-slate-200 border-slate-200 text-slate-600 hover:text-slate-900 dark:bg-[#202020] dark:hover:bg-[#2a2a2a] dark:border-[#303030] dark:text-[#B3B3B3] dark:hover:text-white'
                              }`}
                              title="عملیات فیش"
                              aria-label="عملیات فیش"
                              aria-expanded={Boolean(isMenuOpen)}
                            >
                              <MoreVertical className="w-4 h-4" />
                            </button>
                          </td>
                        </tr>
                      );
                    });
                  })()}
                </tbody>
              </table>
            </div>
          </div>

          {/* Floating 3-Dot Action Menu Popover */}
          {openSlipMenu && (
            <>
              <div
                className="fixed inset-0 z-40"
                onClick={() => setOpenSlipMenu(null)}
              />
              <div
                style={{ top: openSlipMenu.top, left: openSlipMenu.left }}
                className="fixed z-50 w-46 bg-white dark:bg-[#1a1a1a] border border-slate-200 dark:border-[#303030] rounded-2xl shadow-2xl shadow-slate-900/15 dark:shadow-black/80 p-1.5 text-right animate-in fade-in zoom-in-95 duration-100"
              >
                <button
                  type="button"
                  onClick={() => {
                    const target = openSlipMenu.slip;
                    setOpenSlipMenu(null);
                    setViewingSlip(target);
                    setIsSlipModalOpen(true);
                  }}
                  className="w-full flex items-center gap-2.5 px-3 py-2 rounded-xl text-xs font-bold text-slate-700 hover:text-slate-900 hover:bg-slate-100 dark:text-[#DDD] dark:hover:text-white dark:hover:bg-[#262626] transition-colors cursor-pointer whitespace-nowrap"
                >
                  <Printer className="w-4 h-4 text-emerald-600 dark:text-[#1DB954] shrink-0" />
                  <span>مشاهده و چاپ فیش</span>
                </button>

                {openSlipMenu.slip.status !== 'paid' && (
                  <button
                    type="button"
                    onClick={() => {
                      const target = openSlipMenu.slip;
                      setOpenSlipMenu(null);
                      setPayingSlip(target);
                      setPaymentRefInput('');
                    }}
                    className="w-full flex items-center gap-2.5 px-3 py-2 rounded-xl text-xs font-bold text-emerald-700 hover:bg-emerald-50 dark:text-[#1DB954] dark:hover:bg-[#1DB954]/15 transition-colors cursor-pointer whitespace-nowrap"
                  >
                    <CheckCircle2 className="w-4 h-4 shrink-0" />
                    <span>ثبت واریز به حساب</span>
                  </button>
                )}

                <div className="my-1 border-t border-slate-200 dark:border-[#2a2a2a]" />

                <button
                  type="button"
                  onClick={() => requestDeleteSlip(openSlipMenu.slip, openSlipMenu.displayName)}
                  className="w-full flex items-center gap-2.5 px-3 py-2 rounded-xl text-xs font-bold text-rose-600 hover:bg-rose-50 dark:text-rose-400 dark:hover:bg-rose-500/15 transition-colors cursor-pointer whitespace-nowrap"
                >
                  <Trash2 className="w-4 h-4 shrink-0" />
                  <span>حذف فیش حقوقی</span>
                </button>
              </div>
            </>
          )}
        </div>
        );
      })()}

      {/* ------------------------------------------------------------- */}
      {/* MODALS                                                        */}
      {/* ------------------------------------------------------------- */}

      {/* Salary Config Modal */}
      {isConfigModalOpen && (
        <SalaryConfigModal
          isOpen={isConfigModalOpen}
          onClose={() => {
            setIsConfigModalOpen(false);
            setEditingPersonnel(null);
          }}
          personnel={editingPersonnel}
          currentConfig={
            editingPersonnel ? salaryConfigs.find((c) => String(c.personnel_id) === String(editingPersonnel.id)) : null
          }
          onSave={handleSaveConfig}
          showToast={showToast}
        />
      )}

      {/* Contracts & Math Breakdown Modal */}
      {isBreakdownModalOpen && selectedBreakdownItem && (
        <ContractsBreakdownModal
          isOpen={isBreakdownModalOpen}
          onClose={() => {
            setIsBreakdownModalOpen(false);
            setSelectedBreakdownItem(null);
          }}
          item={selectedBreakdownItem}
          onReviewed={async () => {
            await handleCalculateSingle(selectedBreakdownItem.personnel_id, true);
          }}
          showToast={showToast}
          onOpenCustomerReport={onOpenCustomerReport}
        />
      )}

      {/* Official Printable Payroll Slip Modal */}
      {isSlipModalOpen && viewingSlip && (
        <PayrollSlipModal
          isOpen={isSlipModalOpen}
          onClose={() => {
            setIsSlipModalOpen(false);
            setViewingSlip(null);
          }}
          slip={viewingSlip}
          personnel={personnelList.find((p) => String(p.id) === String(viewingSlip.personnel_id))}
          onDelete={(slip) => requestDeleteSlip(slip)}
        />
      )}

      {/* Per-Employee Bonuses & Deductions Modal */}
      {adjustingPersonnel && (
        <PayrollAdjustmentsModal
          isOpen={Boolean(adjustingPersonnel)}
          onClose={() => setAdjustingPersonnel(null)}
          personnel={adjustingPersonnel}
          targetYear={selectedYear}
          targetMonth={selectedMonth}
          baseSalary={calculatedMap[adjustingPersonnel.id]?.base_salary_amount}
          commissionAmount={calculatedMap[adjustingPersonnel.id]?.commission_amount}
          advancesDeducted={calculatedMap[adjustingPersonnel.id]?.advances_deducted}
          onChanged={async () => {
            await loadAdjustments();
            const hasCfg = salaryConfigs.some(
              (c) => String(c.personnel_id) === String(adjustingPersonnel.id) && c.is_active !== false
            );
            if (hasCfg) {
              await handleCalculateSingle(adjustingPersonnel.id, true);
            }
          }}
          showToast={showToast}
        />
      )}

      {/* Pending Adjustments / Unit Commissions Warning Dialog before Issuing Slip(s) */}
      {pendingIssueWarning && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/80 backdrop-blur-xs">
          <div className="w-full max-w-md bg-white dark:bg-[#181818] border border-amber-400/50 dark:border-amber-500/40 rounded-2xl p-6 space-y-4 text-right shadow-2xl">
            <div className="flex items-center gap-2.5 text-amber-600 dark:text-amber-400">
              <AlertTriangle className="w-5 h-5 shrink-0" />
              <h3 className="text-sm font-black text-slate-900 dark:text-white">
                وجود موارد در انتظار بررسی و تایید
              </h3>
            </div>
            <div className="text-xs text-slate-600 dark:text-[#AAA] leading-relaxed space-y-2">
              <p>
                برای {pendingIssueWarning.mode === 'single' ? pendingIssueWarning.item?.personnel_name : 'پرسنل محاسبه‌شده'} در ماه{' '}
                <strong>{JALALI_MONTH_NAMES[selectedMonth - 1]}</strong> موارد زیر هنوز تایید یا رد نشده‌اند و در مبلغ فعلی فیش لحاظ نشده‌اند:
              </p>
              <ul className="list-disc pr-4 space-y-1">
                {pendingIssueWarning.pendingUnitCount > 0 && (
                  <li className="text-amber-700 dark:text-amber-300 font-bold">
                    {toPersianDigits(pendingIssueWarning.pendingUnitCount)} قرارداد فروش تعدادی در انتظار تایید پورسانت
                  </li>
                )}
                {pendingIssueWarning.pendingAdjustmentsCount > 0 && (
                  <li className="text-amber-700 dark:text-amber-300 font-bold">
                    {toPersianDigits(pendingIssueWarning.pendingAdjustmentsCount)} درخواست پاداش در انتظار بررسی
                  </li>
                )}
              </ul>
              <p>مایلید ابتدا آن‌ها را بررسی کنید یا فیش را بدون این موارد صادر نمایید؟</p>
            </div>
            <div className="flex flex-wrap items-center justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setPendingIssueWarning(null)}
                className="px-3.5 py-2 rounded-xl border border-slate-300 dark:border-[#333] text-xs font-bold text-slate-600 dark:text-[#AAA] cursor-pointer"
              >
                انصراف
              </button>
              {pendingIssueWarning.pendingUnitCount > 0 && (
                <button
                  type="button"
                  onClick={() => {
                    const targetItem =
                      pendingIssueWarning.mode === 'single'
                        ? pendingIssueWarning.item
                        : pendingIssueWarning.items?.find((it) => Number(it.pending_unit_commissions_count || 0) > 0);
                    setPendingIssueWarning(null);
                    if (targetItem) {
                      setSelectedBreakdownItem(targetItem);
                      setIsBreakdownModalOpen(true);
                    }
                  }}
                  className="px-3.5 py-2 rounded-xl bg-blue-500/15 hover:bg-blue-500/25 text-blue-700 dark:text-blue-300 border border-blue-500/30 text-xs font-bold cursor-pointer"
                >
                  بررسی فروش‌های تعدادی
                </button>
              )}
              {pendingIssueWarning.pendingAdjustmentsCount > 0 && (
                <button
                  type="button"
                  onClick={() => {
                    const targetItem = pendingIssueWarning.item;
                    const mode = pendingIssueWarning.mode;
                    setPendingIssueWarning(null);
                    if (mode === 'single' && targetItem) {
                      const p = personnelList.find((x) => String(x.id) === String(targetItem.personnel_id));
                      if (p) setAdjustingPersonnel(p);
                    } else {
                      setActiveSubTab('adjustments');
                    }
                  }}
                  className="px-3.5 py-2 rounded-xl bg-amber-500/15 hover:bg-amber-500/25 text-amber-700 dark:text-amber-300 border border-amber-500/30 text-xs font-bold cursor-pointer"
                >
                  بررسی پاداش‌ها
                </button>
              )}
              <button
                type="button"
                onClick={async () => {
                  const warn = pendingIssueWarning;
                  setPendingIssueWarning(null);
                  if (warn.mode === 'single' && warn.item) {
                    await executeIssueSlip(warn.item);
                  } else if (warn.mode === 'bulk' && warn.items) {
                    await executeIssueCalculatedSlips(warn.items);
                  }
                }}
                className="px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 dark:bg-[#1DB954] dark:hover:bg-[#1ed760] text-white dark:text-black text-xs font-bold cursor-pointer"
              >
                صدور فیش بدون موارد در انتظار
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Mark Paid Prompt Dialog */}
      {payingSlip && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/80 backdrop-blur-xs">
          <div className="w-full max-w-md bg-white dark:bg-[#181818] border border-slate-200 dark:border-[#303030] rounded-2xl p-6 space-y-4 text-right shadow-2xl">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 dark:border-[#282828] pb-3">
              <h3 className="text-base font-bold text-slate-900 dark:text-white flex items-center gap-2">
                <CheckCircle2 className="w-5 h-5 text-emerald-600 dark:text-[#1DB954]" />
                <span>ثبت پرداخت و تسویه حساب</span>
              </h3>
              <button
                type="button"
                onClick={handleConfirmPaid}
                disabled={isMarkingPaid}
                className="px-3.5 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 dark:bg-[#1DB954] dark:hover:bg-[#1ed760] text-white dark:text-black font-bold text-xs cursor-pointer disabled:opacity-50"
              >
                {isMarkingPaid ? 'در حال ثبت...' : 'تایید پرداخت فیش'}
              </button>
            </div>

            <p className="text-xs text-slate-600 dark:text-[#A7A7A7] leading-relaxed">
              مبلغ <strong className="font-mono text-emerald-600 dark:text-[#1DB954]">{formatToman(payingSlip.net_payable)} تومان</strong> برای{' '}
              <strong>{payingSlip.personnel_name}</strong> واریز گردید. شماره پیگیری واریز را وارد نمایید:
            </p>

            <div>
              <label className="text-xs font-semibold text-slate-700 dark:text-[#CCC] block mb-1">
                شماره پیگیری یا مرجع بانکی (اختیاری):
              </label>
              <input
                type="text"
                value={paymentRefInput}
                onChange={(e) => setPaymentRefInput(e.target.value)}
                placeholder="مثلاً: 9876543210"
                className="w-full px-3 py-2 rounded-xl bg-slate-50 dark:bg-[#121212] border border-slate-300 dark:border-[#333] text-xs font-mono text-left ltr text-slate-900 dark:text-white"
              />
            </div>

            <div className="flex items-center justify-end gap-2 pt-2">
              <button
                onClick={() => setPayingSlip(null)}
                disabled={isMarkingPaid}
                className="px-4 py-2 rounded-xl border border-slate-300 dark:border-[#333] text-xs font-bold text-slate-600 dark:text-[#AAA] cursor-pointer"
              >
                انصراف
              </button>
              <button
                onClick={handleConfirmPaid}
                disabled={isMarkingPaid}
                className="px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 dark:bg-[#1DB954] dark:hover:bg-[#1ed760] text-white dark:text-black font-bold text-xs cursor-pointer"
              >
                {isMarkingPaid ? 'در حال ثبت...' : 'تایید پرداخت فیش'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Delete Issued Slip Confirmation Modal */}
      {deletingSlip && (
        <div className="fixed inset-0 z-[60] flex items-center justify-center p-4 bg-black/80 backdrop-blur-xs">
          <div className="w-full max-w-md bg-white dark:bg-[#181818] border border-rose-300/60 dark:border-rose-500/40 rounded-2xl p-6 space-y-4 text-right shadow-2xl animate-in zoom-in-95 duration-150">
            <div className="flex items-center gap-2.5 text-rose-600 dark:text-rose-400">
              <div className="w-9 h-9 rounded-xl bg-rose-500/15 border border-rose-500/30 flex items-center justify-center shrink-0">
                <Trash2 className="w-4 h-4" />
              </div>
              <div>
                <h3 className="text-sm font-black text-slate-900 dark:text-white">
                  حذف فیش حقوقی
                </h3>
                <p className="text-[11px] font-mono text-slate-500 dark:text-[#888]">
                  SLIP-{toPersianDigits(deletingSlip.slip.id)}
                </p>
              </div>
            </div>

            <div className="text-xs text-slate-600 dark:text-[#B3B3B3] leading-relaxed space-y-2">
              <p>
                آیا از حذف فیش حقوقی <strong>{deletingSlip.displayName}</strong> به مبلغ خالص{' '}
                <strong className="font-mono text-slate-900 dark:text-white">
                  {formatToman(deletingSlip.slip.net_payable)} تومان
                </strong>{' '}
                اطمینان دارید؟
              </p>
              {deletingSlip.slip.status === 'paid' && (
                <div className="p-2.5 rounded-xl bg-amber-50 dark:bg-amber-500/10 border border-amber-300/60 dark:border-amber-500/30 text-amber-800 dark:text-amber-300 text-[11px] font-semibold flex items-start gap-2">
                  <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                  <span>
                    توجه: این فیش قبلاً با وضعیت «پرداخت شده» ثبت شده است. در صورت اشتباه در صدور، می‌توانید آن را حذف و مجدداً صادر کنید.
                  </span>
                </div>
              )}
              <p className="text-[11px] text-slate-500 dark:text-[#888]">
                پس از حذف، پاداش‌ها و کسورات متصل به این فیش آزاد می‌شوند تا در صورت نیاز مجدداً در فیش اصلاح‌شده لحاظ شوند.
              </p>
            </div>

            <div className="flex items-center justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setDeletingSlip(null)}
                disabled={isDeletingSlip}
                className="px-4 py-2 rounded-xl border border-slate-300 dark:border-[#333] text-xs font-bold text-slate-600 dark:text-[#AAA] hover:bg-slate-50 dark:hover:bg-[#222] transition-colors cursor-pointer disabled:opacity-50"
              >
                انصراف
              </button>
              <button
                type="button"
                onClick={handleConfirmDeleteSlip}
                disabled={isDeletingSlip}
                className="flex items-center gap-1.5 px-4 py-2 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-bold shadow-md shadow-rose-600/20 transition-colors cursor-pointer disabled:opacity-50"
              >
                <Trash2 className="w-3.5 h-3.5" />
                <span>{isDeletingSlip ? 'در حال حذف...' : 'بله، فیش حذف شود'}</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Duplicate Payroll Slip Warning Modal */}
      {duplicateSlipAlert && (
        <div className="fixed inset-0 z-[60] flex items-center justify-center p-4 bg-black/80 backdrop-blur-xs">
          <div className="w-full max-w-md bg-white dark:bg-[#181818] border border-amber-400/60 dark:border-amber-500/40 rounded-2xl p-6 space-y-4 text-right shadow-2xl animate-in zoom-in-95 duration-150">
            <div className="flex items-center gap-2.5 text-amber-600 dark:text-amber-400">
              <div className="w-9 h-9 rounded-xl bg-amber-500/15 border border-amber-500/30 flex items-center justify-center shrink-0">
                <AlertTriangle className="w-5 h-5" />
              </div>
              <div>
                <h3 className="text-sm font-black text-slate-900 dark:text-white">
                  فیش حقوقی قبلاً صادر شده است
                </h3>
                <p className="text-[11px] text-slate-500 dark:text-[#888]">
                  دوره {duplicateSlipAlert.monthName} {toPersianDigits(duplicateSlipAlert.year)}
                </p>
              </div>
            </div>

            {duplicateSlipAlert.mode === 'single' && duplicateSlipAlert.duplicates[0] ? (
              <div className="space-y-3 text-xs text-slate-600 dark:text-[#B3B3B3] leading-relaxed">
                <p>
                  برای <strong>{duplicateSlipAlert.duplicates[0].personnelName}</strong> در ماه{' '}
                  <strong>
                    {duplicateSlipAlert.monthName} {toPersianDigits(duplicateSlipAlert.year)}
                  </strong>{' '}
                  قبلاً فیش حقوقی صادر شده است و امکان صدور فیش تکراری وجود ندارد.
                </p>

                <div className="p-3 rounded-xl bg-slate-50 dark:bg-[#121212] border border-slate-200 dark:border-[#2a2a2a] space-y-1.5 text-[11px]">
                  <div className="flex items-center justify-between">
                    <span className="text-slate-500 dark:text-[#888]">شماره فیش ثبت‌شده:</span>
                    <span className="font-mono font-bold text-slate-900 dark:text-white">
                      SLIP-{toPersianDigits(duplicateSlipAlert.duplicates[0].existingSlip.id)}
                    </span>
                  </div>
                  <div className="flex items-center justify-between">
                    <span className="text-slate-500 dark:text-[#888]">خالص پرداختی:</span>
                    <span className="font-mono font-bold text-emerald-600 dark:text-[#1DB954]">
                      {formatToman(duplicateSlipAlert.duplicates[0].existingSlip.net_payable)} تومان
                    </span>
                  </div>
                  <div className="flex items-center justify-between">
                    <span className="text-slate-500 dark:text-[#888]">وضعیت:</span>
                    <span className="font-bold text-slate-800 dark:text-white">
                      {duplicateSlipAlert.duplicates[0].existingSlip.status === 'paid'
                        ? 'پرداخت شده'
                        : duplicateSlipAlert.duplicates[0].existingSlip.status === 'approved'
                        ? 'تایید شده'
                        : 'پیش‌نویس'}
                    </span>
                  </div>
                </div>

                <p className="text-[11px] text-slate-500 dark:text-[#888]">
                  در صورت نیاز به صدور مجدد، ابتدا فیش قبلی را حذف نمایید.
                </p>

                <div className="flex flex-wrap items-center justify-end gap-2 pt-2">
                  <button
                    type="button"
                    onClick={() => setDuplicateSlipAlert(null)}
                    className="px-3.5 py-2 rounded-xl border border-slate-300 dark:border-[#333] text-xs font-bold text-slate-600 dark:text-[#AAA] hover:bg-slate-50 dark:hover:bg-[#222] cursor-pointer"
                  >
                    بستن
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      const dup = duplicateSlipAlert.duplicates[0];
                      setDuplicateSlipAlert(null);
                      requestDeleteSlip(dup.existingSlip, dup.personnelName);
                    }}
                    className="flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-rose-50 hover:bg-rose-100 dark:bg-rose-500/15 dark:hover:bg-rose-500/25 text-rose-600 dark:text-rose-400 border border-rose-200 dark:border-rose-500/30 text-xs font-bold cursor-pointer"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    <span>حذف فیش قبلی</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      const dup = duplicateSlipAlert.duplicates[0];
                      setDuplicateSlipAlert(null);
                      setViewingSlip(dup.existingSlip);
                      setIsSlipModalOpen(true);
                    }}
                    className="flex items-center gap-1.5 px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 dark:bg-[#1DB954] dark:hover:bg-[#1ed760] text-white dark:text-black text-xs font-bold cursor-pointer"
                  >
                    <Eye className="w-3.5 h-3.5" />
                    <span>مشاهده فیش قبلی</span>
                  </button>
                </div>
              </div>
            ) : (
              <div className="space-y-3 text-xs text-slate-600 dark:text-[#B3B3B3] leading-relaxed">
                <p>
                  برای {toPersianDigits(duplicateSlipAlert.duplicates.length)} نفر از پرسنل زیر در ماه{' '}
                  <strong>
                    {duplicateSlipAlert.monthName} {toPersianDigits(duplicateSlipAlert.year)}
                  </strong>{' '}
                  قبلاً فیش حقوقی صادر شده است:
                </p>

                <div className="max-h-40 overflow-y-auto p-2.5 rounded-xl bg-slate-50 dark:bg-[#121212] border border-slate-200 dark:border-[#2a2a2a] space-y-1.5">
                  {duplicateSlipAlert.duplicates.map((d) => (
                    <div
                      key={d.personnelId}
                      className="flex items-center justify-between text-[11px] px-2 py-1 rounded-lg bg-white dark:bg-[#1a1a1a] border border-slate-100 dark:border-[#262626]"
                    >
                      <span className="font-bold text-slate-800 dark:text-white">{d.personnelName}</span>
                      <span className="font-mono text-slate-500 dark:text-[#999]">
                        SLIP-{toPersianDigits(d.existingSlip.id)}
                      </span>
                    </div>
                  ))}
                </div>

                {duplicateSlipAlert.freshItems && duplicateSlipAlert.freshItems.length > 0 ? (
                  <p className="text-[11px] text-slate-500 dark:text-[#888]">
                    مایلید فیش تکراری برای افراد بالا رد شود و فقط برای{' '}
                    <strong>{toPersianDigits(duplicateSlipAlert.freshItems.length)} همکار جدید</strong> فیش صادر گردد؟
                  </p>
                ) : (
                  <p className="text-[11px] text-slate-500 dark:text-[#888]">
                    برای تمام پرسنل محاسبه‌شده در این ماه قبلاً فیش صادر شده است. در صورت نیاز، ابتدا فیش‌های قبلی را از آرشیو حذف کنید.
                  </p>
                )}

                <div className="flex flex-wrap items-center justify-end gap-2 pt-2">
                  <button
                    type="button"
                    onClick={() => setDuplicateSlipAlert(null)}
                    className="px-3.5 py-2 rounded-xl border border-slate-300 dark:border-[#333] text-xs font-bold text-slate-600 dark:text-[#AAA] hover:bg-slate-50 dark:hover:bg-[#222] cursor-pointer"
                  >
                    بستن
                  </button>
                  {duplicateSlipAlert.freshItems && duplicateSlipAlert.freshItems.length > 0 && (
                    <button
                      type="button"
                      onClick={async () => {
                        const targets = duplicateSlipAlert.freshItems || [];
                        setDuplicateSlipAlert(null);
                        await proceedWithBulkItems(targets);
                      }}
                      className="flex items-center gap-1.5 px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 dark:bg-[#1DB954] dark:hover:bg-[#1ed760] text-white dark:text-black text-xs font-bold cursor-pointer"
                    >
                      <CheckCircle2 className="w-3.5 h-3.5" />
                      <span>صدور فقط برای افراد جدید ({toPersianDigits(duplicateSlipAlert.freshItems.length)} نفر)</span>
                    </button>
                  )}
                </div>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
