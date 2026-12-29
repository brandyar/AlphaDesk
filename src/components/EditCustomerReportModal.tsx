import React, { useState, useEffect } from 'react';
import {
  X,
  Edit2,
  Loader2,
  AlertCircle,
  MessageSquare,
  FileCheck2,
  User,
  Phone,
  Star,
} from 'lucide-react';
import { CustomerReport, NegotiationStatus } from '../types';
import { updateCustomerReport } from '../api';
import { NEGOTIATION_STATUS_OPTIONS, toPersianDigits, formatMoneyInput, parseMoneyInput, handleNumericFocus, sanitizeDigits } from '../utils';
import { PersianDatePicker } from './PersianDatePicker';

interface EditCustomerReportModalProps {
  report: CustomerReport | null;
  isOpen: boolean;
  onClose: () => void;
  onUpdated: (updated: CustomerReport) => void;
}

export const EditCustomerReportModal: React.FC<EditCustomerReportModalProps> = ({
  report,
  isOpen,
  onClose,
  onUpdated,
}) => {
  const [customerNegotiatorName, setCustomerNegotiatorName] = useState('');
  const [negotiationPhone, setNegotiationPhone] = useState('');
  const [negotiationStatus, setNegotiationStatus] = useState<NegotiationStatus>('تماس برقرار نشده');
  const [negotiationScore, setNegotiationScore] = useState<number>(7);
  const [reportText, setReportText] = useState('');
  const [nextFollowupDate, setNextFollowupDate] = useState<string>('');
  const [contractNumber, setContractNumber] = useState('');
  const [contractDate, setContractDate] = useState('');
  const [contractAmount, setContractAmount] = useState('');
  const [contractItems, setContractItems] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (isOpen && report) {
      setCustomerNegotiatorName(report.customer_negotiator_name || '');
      setNegotiationPhone(report.negotiation_phone || '');
      const rawStatus = String(report.negotiation_status || 'تماس برقرار نشده');
      setNegotiationStatus(
        (rawStatus === 'قرارداد / فاکتور' || rawStatus === 'قرارداد/فاکتور'
          ? 'قرارداد'
          : rawStatus) as NegotiationStatus
      );
      setNegotiationScore(Math.min(10, Math.max(1, Number(report.negotiation_score) || 7)));
      setReportText(report.report_text || '');
      setNextFollowupDate(report.next_followup_date || '');
      setContractNumber(report.contract_number || '');
      setContractDate(report.contract_date || '');
      setContractAmount(
        report.contract_amount !== null && report.contract_amount !== undefined && report.contract_amount !== 0
          ? formatMoneyInput(report.contract_amount)
          : ''
      );
      setContractItems(report.contract_items || '');
      setError(null);
    }
  }, [isOpen, report]);

  if (!isOpen || !report) return null;

  const showContractFields =
    negotiationStatus === 'قرارداد' ||
    Boolean(report.contract_number || report.contract_amount || report.contract_items || report.contract_date);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (saving) return;

    const cleanText = reportText.trim();
    if (!cleanText) {
      setError('متن گزارش مذاکره نمی‌تواند خالی باشد.');
      return;
    }

    setSaving(true);
    setError(null);
    try {
      const payload: Partial<CustomerReport> = {
        customer_negotiator_name: customerNegotiatorName.trim(),
        negotiation_phone: negotiationPhone.trim(),
        negotiation_status: negotiationStatus,
        negotiation_score: negotiationScore,
        report_text: cleanText,
        next_followup_date: nextFollowupDate ? nextFollowupDate : null,
      };

      if (showContractFields) {
        payload.contract_number = contractNumber.trim() || undefined;
        payload.contract_date = contractDate || undefined;
        payload.contract_items = contractItems.trim() || undefined;
        const parsedAmt = parseMoneyInput(contractAmount);
        payload.contract_amount = parsedAmt > 0 ? parsedAmt : undefined;
      }

      const updated = await updateCustomerReport(report.id, payload);
      const merged: CustomerReport = {
        ...report,
        ...updated,
        customer_id: report.customer_id,
      };
      onUpdated(merged);
      onClose();
    } catch (err: any) {
      setError(err?.message || 'خطا در ویرایش گزارش مذاکره');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-[90] flex items-center justify-center px-3 sm:px-4 pt-[calc(var(--safe-area-top)+0.5rem)] pb-[calc(var(--safe-area-bottom)+0.5rem)] bg-black/75 backdrop-blur-sm overflow-y-auto"
      onClick={onClose}
    >
      <div
        className="bg-white dark:bg-[#181818] border border-slate-200 dark:border-[#282828] w-full max-w-2xl rounded-2xl shadow-2xl overflow-hidden my-auto max-h-[calc(100dvh-var(--safe-area-top)-var(--safe-area-bottom)-1.5rem)] flex flex-col text-slate-900 dark:text-white animate-in zoom-in-95 duration-150"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="p-4 sm:p-5 bg-slate-50 dark:bg-[#121212] border-b border-slate-200 dark:border-[#282828] flex items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-9 h-9 rounded-full bg-amber-500/15 border border-amber-500/30 flex items-center justify-center text-amber-600 dark:text-amber-400 shrink-0">
              <Edit2 className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <h3 className="text-sm sm:text-base font-bold truncate">
                ویرایش گزارش مذاکره (ویژه سوپر ادمین)
              </h3>
              <p className="text-[11px] text-slate-500 dark:text-[#A7A7A7] truncate">
                ثبت‌کننده: {report.negotiator_name || '—'}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="w-8 h-8 rounded-full bg-slate-100 hover:bg-slate-200 dark:bg-[#282828] dark:hover:bg-[#333] flex items-center justify-center text-slate-500 dark:text-[#B3B3B3] hover:text-slate-900 dark:hover:text-white transition-colors cursor-pointer shrink-0"
            aria-label="بستن"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Form Body */}
        <form onSubmit={handleSubmit} className="p-4 sm:p-5 space-y-4 overflow-y-auto flex-1">
          {error && (
            <div className="p-3 rounded-xl bg-rose-50 dark:bg-rose-950/50 border border-rose-300 dark:border-rose-700 text-xs text-rose-700 dark:text-rose-300 font-semibold flex items-center gap-2">
              <AlertCircle className="w-4 h-4 shrink-0" />
              <span>{error}</span>
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-[11px] font-semibold text-slate-600 dark:text-[#B3B3B3] mb-1 flex items-center gap-1">
                <User className="w-3.5 h-3.5 text-emerald-600 dark:text-[#1DB954]" />
                <span>نام طرف مذاکره (سمت مشتری)</span>
              </label>
              <input
                type="text"
                value={customerNegotiatorName}
                onChange={(e) => setCustomerNegotiatorName(e.target.value)}
                className="w-full h-9 px-3 bg-slate-50 dark:bg-[#242424] border border-slate-300 dark:border-[#333] rounded-lg text-xs focus:outline-none focus:ring-1 focus:ring-emerald-500 dark:focus:ring-[#1DB954]"
              />
            </div>

            <div>
              <label className="block text-[11px] font-semibold text-slate-600 dark:text-[#B3B3B3] mb-1 flex items-center gap-1">
                <Phone className="w-3.5 h-3.5 text-emerald-600 dark:text-[#1DB954]" />
                <span>شماره تماس مذاکره</span>
              </label>
              <input
                type="tel"
                inputMode="tel"
                dir="ltr"
                value={negotiationPhone}
                onChange={(e) => setNegotiationPhone(sanitizeDigits(e.target.value))}
                className="w-full h-9 px-3 bg-slate-50 dark:bg-[#242424] border border-slate-300 dark:border-[#333] rounded-lg text-xs font-mono focus:outline-none focus:ring-1 focus:ring-emerald-500 dark:focus:ring-[#1DB954]"
              />
            </div>

            <div>
              <label className="block text-[11px] font-semibold text-slate-600 dark:text-[#B3B3B3] mb-1">
                وضعیت مذاکره
              </label>
              <select
                value={negotiationStatus}
                onChange={(e) => setNegotiationStatus(e.target.value as NegotiationStatus)}
                className="w-full h-9 px-3 bg-slate-50 dark:bg-[#242424] border border-slate-300 dark:border-[#333] rounded-lg text-xs focus:outline-none focus:ring-1 focus:ring-emerald-500 dark:focus:ring-[#1DB954]"
              >
                {NEGOTIATION_STATUS_OPTIONS.map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    {opt.label}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-[11px] font-semibold text-slate-600 dark:text-[#B3B3B3] mb-1 flex items-center justify-between">
                <span className="flex items-center gap-1">
                  <Star className="w-3.5 h-3.5 text-amber-500" />
                  <span>امتیاز کیفیت مذاکره</span>
                </span>
                <span className="font-mono font-bold text-emerald-600 dark:text-[#1DB954]">
                  {toPersianDigits(negotiationScore)} از ۱۰
                </span>
              </label>
              <input
                type="range"
                min={1}
                max={10}
                value={negotiationScore}
                onChange={(e) => setNegotiationScore(Number(e.target.value))}
                className="w-full accent-[#1DB954] mt-2"
              />
            </div>
          </div>

          <div>
            <label className="block text-[11px] font-semibold text-slate-600 dark:text-[#B3B3B3] mb-1 flex items-center gap-1">
              <MessageSquare className="w-3.5 h-3.5 text-emerald-600 dark:text-[#1DB954]" />
              <span>متن گزارش مذاکره</span>
              <span className="text-rose-500">*</span>
            </label>
            <textarea
              rows={4}
              required
              value={reportText}
              onChange={(e) => setReportText(e.target.value)}
              className="w-full p-3 bg-slate-50 dark:bg-[#242424] border border-slate-300 dark:border-[#333] rounded-xl text-xs leading-relaxed resize-none focus:outline-none focus:ring-1 focus:ring-emerald-500 dark:focus:ring-[#1DB954]"
            />
          </div>

          <div className="p-3 rounded-xl bg-slate-50 dark:bg-[#121212] border border-slate-200 dark:border-[#282828] space-y-2">
            <PersianDatePicker
              label="موعد پیگیری بعدی (اختیاری)"
              value={nextFollowupDate}
              onChange={(iso) => setNextFollowupDate(iso)}
              showTime={true}
              disablePast={false}
              showQuickPresets={false}
            />
            {nextFollowupDate && (
              <button
                type="button"
                onClick={() => setNextFollowupDate('')}
                className="text-[11px] text-rose-600 dark:text-rose-400 hover:underline cursor-pointer"
              >
                پاک کردن تاریخ پیگیری بعدی
              </button>
            )}
          </div>

          {showContractFields && (
            <div className="p-3.5 rounded-xl bg-emerald-50/70 dark:bg-[#1DB954]/10 border border-emerald-200 dark:border-[#1DB954]/25 space-y-3">
              <div className="text-xs font-bold text-emerald-800 dark:text-[#1DB954] flex items-center gap-1.5">
                <FileCheck2 className="w-4 h-4" />
                <span>مشخصات قرارداد / فاکتور</span>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-[11px] text-slate-600 dark:text-[#B3B3B3] mb-1">
                    شماره قرارداد / فاکتور
                  </label>
                  <input
                    type="text"
                    value={contractNumber}
                    onChange={(e) => setContractNumber(e.target.value)}
                    className="w-full h-9 px-3 bg-white dark:bg-[#1a1a1a] border border-slate-300 dark:border-[#333] rounded-lg text-xs font-mono"
                  />
                </div>
                <div>
                  <label className="block text-[11px] text-slate-600 dark:text-[#B3B3B3] mb-1">
                    مبلغ قرارداد (تومان)
                  </label>
                  <input
                    type="text"
                    inputMode="numeric"
                    pattern="[0-9,]*"
                    dir="ltr"
                    value={formatMoneyInput(contractAmount)}
                    onChange={(e) => setContractAmount(formatMoneyInput(e.target.value))}
                    onFocus={(e) => handleNumericFocus(e, () => setContractAmount(''))}
                    placeholder="مثلاً: 15,000,000"
                    className="w-full h-9 px-3 bg-white dark:bg-[#1a1a1a] border border-slate-300 dark:border-[#333] rounded-lg text-xs font-mono tabular-nums"
                  />
                </div>
              </div>
              <PersianDatePicker
                label="تاریخ قرارداد"
                value={contractDate}
                onChange={(iso) => setContractDate(iso)}
                disablePast={false}
              />
              <div>
                <label className="block text-[11px] text-slate-600 dark:text-[#B3B3B3] mb-1">
                  اقلام و خدمات
                </label>
                <textarea
                  rows={2}
                  value={contractItems}
                  onChange={(e) => setContractItems(e.target.value)}
                  className="w-full p-2.5 bg-white dark:bg-[#1a1a1a] border border-slate-300 dark:border-[#333] rounded-lg text-xs resize-none"
                />
              </div>
            </div>
          )}

          <div className="pt-3 border-t border-slate-200 dark:border-[#282828] flex items-center justify-end gap-2">
            <button
              type="button"
              onClick={onClose}
              disabled={saving}
              className="px-4 py-2 rounded-full bg-slate-100 hover:bg-slate-200 dark:bg-[#282828] dark:hover:bg-[#333] text-slate-700 dark:text-[#B3B3B3] text-xs font-semibold cursor-pointer"
            >
              انصراف
            </button>
            <button
              type="submit"
              disabled={saving}
              className="px-5 py-2 rounded-full bg-[#1DB954] hover:bg-[#1ED760] disabled:opacity-60 text-black text-xs font-bold flex items-center gap-1.5 cursor-pointer"
            >
              {saving ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Edit2 className="w-3.5 h-3.5" />}
              <span>{saving ? 'در حال ذخیره...' : 'ذخیره تغییرات'}</span>
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
