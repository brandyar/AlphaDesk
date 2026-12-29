import React, { useState } from 'react';
import {
  Wallet,
  Send,
  Coins,
  Trash2,
  CreditCard,
  Landmark,
  Check,
  Copy,
  Edit3,
  Star,
  AlertCircle,
} from 'lucide-react';
import {
  LeaveRequest,
  Personnel,
  PersonnelBankAccount,
  RequestStatus,
  SalaryAdvanceRequest,
} from '../../types';
import {
  formatToman,
  toPersianDigits,
  formatMoneyInput,
  parseMoneyInput,
  handleNumericFocus,
  sanitizeDigits,
  formatCardNumber,
  getPersonnelBankAccounts,
} from '../../utils';
import { PersianDatePicker } from '../PersianDatePicker';
import { PersonnelNameWithAvatar } from '../PersonnelAvatar';

export interface AdvanceRequestsTabProps {
  advanceAmount: string;
  setAdvanceAmount: (val: string) => void;
  advanceMonth: string;
  setAdvanceMonth: (val: string) => void;
  advanceNeededDate: string;
  setAdvanceNeededDate: (val: string) => void;
  savedBankAccounts: PersonnelBankAccount[];
  selectedAdvanceAccountId: string;
  setSelectedAdvanceAccountId: (val: string) => void;
  advanceCard: string;
  setAdvanceCard: (val: string) => void;
  advanceIban: string;
  setAdvanceIban: (val: string) => void;
  advanceReason: string;
  setAdvanceReason: (val: string) => void;
  isSubmittingAdvance: boolean;
  handleSubmitAdvance: (e: React.FormEvent) => Promise<void>;
  isAdmin: boolean;
  canApproveAdvances: boolean;
  personnelList: Personnel[];
  onGoToProfile: () => void;
  showToast: (msg: string, type?: 'success' | 'error' | 'info') => void;
  filteredAdvanceRequests: SalaryAdvanceRequest[];
  advanceStatusFilter: string;
  setAdvanceStatusFilter: (status: string) => void;
  advanceSearch: string;
  setAdvanceSearch: (search: string) => void;
  getRequestStatusBadge: (status: RequestStatus) => {
    label: string;
    bg: string;
    icon: React.ComponentType<{ className?: string }>;
  };
  setReviewModalItem: (
    item: { type: 'leave' | 'advance'; item: LeaveRequest | SalaryAdvanceRequest } | null
  ) => void;
  setReviewAction: (action: 'approved' | 'rejected') => void;
  setReviewApprovedAmount: (amount: string) => void;
  setReviewManagerNote: (note: string) => void;
  onDeleteAdvanceRequest: (id: string) => Promise<void>;
}

export const AdvanceRequestsTab: React.FC<AdvanceRequestsTabProps> = ({
  advanceAmount,
  setAdvanceAmount,
  advanceMonth,
  setAdvanceMonth,
  advanceNeededDate,
  setAdvanceNeededDate,
  savedBankAccounts,
  selectedAdvanceAccountId,
  setSelectedAdvanceAccountId,
  advanceCard,
  setAdvanceCard,
  advanceIban,
  setAdvanceIban,
  advanceReason,
  setAdvanceReason,
  isSubmittingAdvance,
  handleSubmitAdvance,
  isAdmin,
  canApproveAdvances,
  personnelList,
  onGoToProfile,
  showToast,
  filteredAdvanceRequests,
  advanceStatusFilter,
  setAdvanceStatusFilter,
  advanceSearch,
  setAdvanceSearch,
  getRequestStatusBadge,
  setReviewModalItem,
  setReviewAction,
  setReviewApprovedAmount,
  setReviewManagerNote,
  onDeleteAdvanceRequest,
}) => {
  const canManage = isAdmin || canApproveAdvances;
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  const handleCopy = async (value: string, key: string, label: string) => {
    if (!value) return;
    try {
      await navigator.clipboard.writeText(value);
      setCopiedKey(key);
      showToast(`${label} با موفقیت کپی شد.`, 'success');
      setTimeout(() => setCopiedKey((prev) => (prev === key ? null : prev)), 1800);
    } catch {
      showToast('امکان کپی خودکار وجود نداشت.', 'error');
    }
  };

  const resolveRequestBankInfo = (req: SalaryAdvanceRequest) => {
    const matchedPersonnel = personnelList.find(
      (p) =>
        (req.personnel_id &&
          (String(p.id) === String(req.personnel_id) ||
            String(p.user_id || '') === String(req.personnel_id))) ||
        (req.personnel_name && p.name === req.personnel_name)
    );
    const accounts = getPersonnelBankAccounts(matchedPersonnel);
    const matchedAcc = accounts.find(
      (a) =>
        (req.bank_card_number && a.card_number && a.card_number === req.bank_card_number) ||
        (req.iban && (a.iban === req.iban || a.account_number === req.iban))
    );
    const fallbackAcc = accounts.find((a) => a.is_default) || accounts[0];

    const card = req.bank_card_number || fallbackAcc?.card_number || '';
    const iban = req.iban || fallbackAcc?.iban || fallbackAcc?.account_number || '';
    const bankName =
      matchedAcc?.bank_name ||
      (!req.bank_card_number && !req.iban ? fallbackAcc?.bank_name : '') ||
      '';

    return { card, iban, bankName };
  };

  const showManualInputs =
    savedBankAccounts.length === 0 ||
    (savedBankAccounts.length === 1 && selectedAdvanceAccountId === 'manual');

  return (
    <div className="space-y-6">
      {/* New Advance Request Form */}
      <div className="bg-white dark:bg-[#181818] border border-slate-200 dark:border-[#282828] rounded-2xl p-5 sm:p-6 space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 dark:border-[#282828] pb-3">
          <div className="flex items-center gap-2">
            <Wallet className="w-5 h-5 text-emerald-600 dark:text-[#1DB954]" />
            <div>
              <h3 className="text-base font-bold text-slate-900 dark:text-white">ثبت درخواست مساعده مالی</h3>
              <p className="text-xs text-slate-500 dark:text-[#888]">
                درخواست مساعده حقوق خود را ثبت کنید تا پس از بررسی مدیریت به حساب انتخابی شما واریز گردد.
              </p>
            </div>
          </div>
          <button
            type="submit"
            form="advance-request-form"
            disabled={isSubmittingAdvance}
            className="px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 dark:bg-[#1DB954] dark:hover:bg-[#1ed760] text-white dark:text-black font-bold text-xs shadow-sm transition-all disabled:opacity-50 flex items-center gap-1.5 cursor-pointer"
          >
            <Send className="w-3.5 h-3.5" />
            <span>{isSubmittingAdvance ? 'در حال ثبت...' : 'ارسال درخواست مساعده'}</span>
          </button>
        </div>

        <form id="advance-request-form" onSubmit={handleSubmitAdvance} className="space-y-5">
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div>
              <label className="block text-xs font-semibold text-slate-700 dark:text-[#B3B3B3] mb-1.5">
                مبلغ درخواستی (تومان) *
              </label>
              <input
                type="text"
                inputMode="numeric"
                pattern="[0-9,]*"
                dir="ltr"
                value={formatMoneyInput(advanceAmount)}
                onChange={(e) => setAdvanceAmount(formatMoneyInput(e.target.value))}
                onFocus={(e) => handleNumericFocus(e, () => setAdvanceAmount(''))}
                placeholder="5,000,000"
                required
                className="w-full h-10 px-3 bg-slate-50 dark:bg-[#121212] rounded-xl text-xs text-slate-900 dark:text-white border border-slate-200 dark:border-[#2c2c2c] focus:border-emerald-500 dark:focus:border-[#1DB954] focus:outline-none font-mono font-bold text-sm tabular-nums"
              />
              <div className="text-[11px] text-emerald-600 dark:text-[#1DB954] mt-1 font-mono">
                معادل: {formatToman(parseMoneyInput(advanceAmount))}
              </div>
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 dark:text-[#B3B3B3] mb-1.5">
                مربوط به حقوق ماه
              </label>
              <input
                type="text"
                value={advanceMonth}
                onChange={(e) => setAdvanceMonth(e.target.value)}
                placeholder="مهر ۱۴۰۵"
                className="w-full h-10 px-3 bg-slate-50 dark:bg-[#121212] rounded-xl text-xs text-slate-900 dark:text-white border border-slate-200 dark:border-[#2c2c2c] focus:border-emerald-500 dark:focus:border-[#1DB954] focus:outline-none"
              />
            </div>

            <div>
              <PersianDatePicker
                label="تاریخ مورد نیاز دریافت"
                value={advanceNeededDate}
                onChange={(iso) => setAdvanceNeededDate(iso)}
              />
            </div>
          </div>

          {/* Bank Account Selection Section */}
          <div className="space-y-3 p-4 rounded-2xl bg-slate-50/80 dark:bg-[#121212] border border-slate-200 dark:border-[#262626]">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Landmark className="w-4 h-4 text-emerald-600 dark:text-[#1DB954]" />
                <div>
                  <h4 className="text-xs font-bold text-slate-900 dark:text-white">
                    انتخاب حساب بانکی جهت واریز مساعده *
                  </h4>
                  <p className="text-[11px] text-slate-500 dark:text-[#888]">
                    {savedBankAccounts.length >= 2
                      ? 'لطفاً یکی از حساب‌های بانکی ثبت‌شده خود را جهت واریز انتخاب نمایید.'
                      : savedBankAccounts.length === 1
                      ? 'می‌توانید حساب ثبت‌شده خود را انتخاب کنید یا در صورت نیاز شماره کارت / شبای دیگری وارد نمایید.'
                      : 'هنوز حساب بانکی در پروفایل شما ثبت نشده است؛ می‌توانید شماره کارت/شبا را دستی وارد کنید یا از بخش پروفایل ثبت نمایید.'}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={onGoToProfile}
                className="text-[11px] font-bold text-emerald-600 dark:text-[#1DB954] hover:underline cursor-pointer"
              >
                مدیریت حساب‌ها در پروفایل
              </button>
            </div>

            {savedBankAccounts.length > 0 && (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                {savedBankAccounts.map((acc, idx) => {
                  const isSelected = selectedAdvanceAccountId === acc.id;
                  return (
                    <button
                      key={acc.id}
                      type="button"
                      onClick={() => setSelectedAdvanceAccountId(acc.id)}
                      className={`text-right p-3.5 rounded-xl border transition-all cursor-pointer flex items-start gap-3 ${
                        isSelected
                          ? 'bg-emerald-500/10 dark:bg-[#1DB954]/12 border-emerald-500 dark:border-[#1DB954] shadow-sm'
                          : 'bg-white dark:bg-[#181818] border-slate-200 dark:border-[#2c2c2c] hover:border-slate-300 dark:hover:border-[#444]'
                      }`}
                    >
                      <div
                        className={`w-5 h-5 rounded-full flex items-center justify-center shrink-0 mt-0.5 border transition-colors ${
                          isSelected
                            ? 'bg-emerald-600 dark:bg-[#1DB954] border-emerald-600 dark:border-[#1DB954] text-white dark:text-black'
                            : 'border-slate-300 dark:border-[#555]'
                        }`}
                      >
                        {isSelected && <Check className="w-3 h-3 stroke-[3]" />}
                      </div>

                      <div className="flex-1 min-w-0 space-y-1">
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-xs font-bold text-slate-900 dark:text-white flex items-center gap-1.5 truncate">
                            <CreditCard className="w-3.5 h-3.5 text-emerald-600 dark:text-[#1DB954] shrink-0" />
                            <span>{acc.bank_name || `حساب بانکی ${toPersianDigits(idx + 1)}`}</span>
                          </span>
                          {acc.is_default && (
                            <span className="text-[10px] px-1.5 py-0.5 rounded-md bg-emerald-500/15 text-emerald-700 dark:text-[#1DB954] font-bold flex items-center gap-0.5 shrink-0">
                              <Star className="w-2.5 h-2.5 fill-current" />
                              پیش‌فرض
                            </span>
                          )}
                        </div>

                        {acc.card_number && (
                          <div dir="ltr" className="text-xs font-mono font-bold text-slate-700 dark:text-slate-200 tracking-wider text-right">
                            {formatCardNumber(acc.card_number)}
                          </div>
                        )}

                        {acc.iban && (
                          <div dir="ltr" className="text-[11px] font-mono text-slate-500 dark:text-[#999] truncate text-right">
                            {acc.iban}
                          </div>
                        )}

                        {acc.account_number && (
                          <div className="text-[10px] text-slate-500 dark:text-[#888]">
                            شماره حساب:{' '}
                            <span dir="ltr" className="font-mono font-semibold text-slate-700 dark:text-[#ccc]">
                              {acc.account_number}
                            </span>
                          </div>
                        )}
                      </div>
                    </button>
                  );
                })}

                {/* Allow manual override ONLY if colleague has exactly 1 saved account */}
                {savedBankAccounts.length === 1 && (
                  <button
                    type="button"
                    onClick={() => setSelectedAdvanceAccountId('manual')}
                    className={`text-right p-3.5 rounded-xl border border-dashed transition-all cursor-pointer flex items-start gap-3 ${
                      selectedAdvanceAccountId === 'manual'
                        ? 'bg-amber-500/10 border-amber-500 shadow-sm'
                        : 'bg-white dark:bg-[#181818] border-slate-300 dark:border-[#333] hover:border-amber-500/60'
                    }`}
                  >
                    <div
                      className={`w-5 h-5 rounded-full flex items-center justify-center shrink-0 mt-0.5 border transition-colors ${
                        selectedAdvanceAccountId === 'manual'
                          ? 'bg-amber-500 border-amber-500 text-black'
                          : 'border-slate-300 dark:border-[#555]'
                      }`}
                    >
                      {selectedAdvanceAccountId === 'manual' && <Check className="w-3 h-3 stroke-[3]" />}
                    </div>

                    <div className="flex-1 space-y-1">
                      <div className="text-xs font-bold text-slate-900 dark:text-white flex items-center gap-1.5">
                        <Edit3 className="w-3.5 h-3.5 text-amber-500" />
                        <span>وارد کردن دستی شماره کارت / شبا دیگر</span>
                      </div>
                      <p className="text-[11px] text-slate-500 dark:text-[#888] leading-relaxed">
                        در صورتی که مایل به واریز به حساب دیگری هستید این گزینه را انتخاب کنید.
                      </p>
                    </div>
                  </button>
                )}
              </div>
            )}

            {savedBankAccounts.length === 0 && (
              <div className="flex items-center gap-2 p-2.5 rounded-xl bg-amber-500/10 border border-amber-500/30 text-amber-700 dark:text-amber-300 text-[11px]">
                <AlertCircle className="w-4 h-4 shrink-0" />
                <span>
                  برای راحتی بیشتر در درخواست‌های بعدی، شماره کارت و شبای خود را در بخش پروفایل ذخیره نمایید.
                </span>
              </div>
            )}

            {showManualInputs && (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-1">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 dark:text-[#B3B3B3] mb-1.5">
                    شماره کارت جهت واریز
                  </label>
                  <input
                    type="text"
                    inputMode="numeric"
                    dir="ltr"
                    value={advanceCard}
                    onChange={(e) => setAdvanceCard(sanitizeDigits(e.target.value).slice(0, 16))}
                    placeholder="6037997500000000"
                    className="w-full h-10 px-3 bg-white dark:bg-[#181818] rounded-xl text-xs text-slate-900 dark:text-white border border-slate-200 dark:border-[#2c2c2c] focus:border-emerald-500 dark:focus:border-[#1DB954] focus:outline-none font-mono tracking-wider"
                  />
                  {advanceCard.length >= 4 && (
                    <div dir="ltr" className="text-[10px] font-mono text-emerald-600 dark:text-[#1DB954] mt-1 text-right">
                      {formatCardNumber(advanceCard)}
                    </div>
                  )}
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 dark:text-[#B3B3B3] mb-1.5">
                    شماره شبا (IBAN) یا شماره حساب
                  </label>
                  <input
                    type="text"
                    dir="ltr"
                    value={advanceIban}
                    onChange={(e) => setAdvanceIban(e.target.value.toUpperCase())}
                    placeholder="IR12017..."
                    className="w-full h-10 px-3 bg-white dark:bg-[#181818] rounded-xl text-xs text-slate-900 dark:text-white border border-slate-200 dark:border-[#2c2c2c] focus:border-emerald-500 dark:focus:border-[#1DB954] focus:outline-none font-mono"
                  />
                </div>
              </div>
            )}
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-700 dark:text-[#B3B3B3] mb-1.5">
              علت و ضرورت درخواست مساعده *
            </label>
            <textarea
              value={advanceReason}
              onChange={(e) => setAdvanceReason(e.target.value)}
              placeholder="شرح دلیل درخواست مساعده مالی..."
              rows={3}
              required
              className="w-full p-3 bg-slate-50 dark:bg-[#121212] rounded-xl text-xs text-slate-900 dark:text-white border border-slate-200 dark:border-[#2c2c2c] focus:border-emerald-500 dark:focus:border-[#1DB954] focus:outline-none leading-relaxed"
            />
          </div>

          <div className="flex justify-end pt-2">
            <button
              type="submit"
              disabled={isSubmittingAdvance}
              className="px-6 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 dark:bg-[#1DB954] dark:hover:bg-[#1ed760] text-white dark:text-black font-bold text-xs shadow-lg shadow-emerald-600/20 dark:shadow-[#1DB954]/25 transition-all disabled:opacity-50 flex items-center gap-2 cursor-pointer"
            >
              <Send className="w-4 h-4" />
              <span>{isSubmittingAdvance ? 'در حال ثبت...' : 'ارسال درخواست مساعده'}</span>
            </button>
          </div>
        </form>
      </div>

      {/* List of Advance Requests */}
      <div className="bg-white dark:bg-[#181818] border border-slate-200 dark:border-[#282828] rounded-2xl p-5 sm:p-6 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 dark:border-[#282828] pb-3">
          <div className="flex items-center gap-2">
            <Coins className="w-4 h-4 text-emerald-600 dark:text-[#1DB954]" />
            <h3 className="text-sm font-bold text-slate-900 dark:text-white">
              {canManage ? 'همه درخواست‌های مساعده پرسنل' : 'درخواست‌های مساعده من'}
            </h3>
            <span className="text-xs font-mono px-2.5 py-0.5 rounded-full bg-slate-100 dark:bg-[#242424] text-slate-600 dark:text-[#A7A7A7]">
              {toPersianDigits(filteredAdvanceRequests.length)} مورد
            </span>
          </div>

          {/* Filters */}
          <div className="flex items-center gap-2">
            <select
              value={advanceStatusFilter}
              onChange={(e) => setAdvanceStatusFilter(e.target.value)}
              className="h-8 px-3 rounded-xl bg-slate-50 dark:bg-[#121212] text-xs text-slate-900 dark:text-white border border-slate-200 dark:border-[#2c2c2c] focus:outline-none"
            >
              <option value="all">همه وضعیت‌ها</option>
              <option value="pending">در انتظار بررسی</option>
              <option value="approved">تایید شده</option>
              <option value="rejected">رد شده</option>
            </select>

            {canManage && (
              <input
                type="text"
                value={advanceSearch}
                onChange={(e) => setAdvanceSearch(e.target.value)}
                placeholder="جستجو در نام یا شرح..."
                className="h-8 px-3 rounded-xl bg-slate-50 dark:bg-[#121212] text-xs text-slate-900 dark:text-white border border-slate-200 dark:border-[#2c2c2c] focus:outline-none w-36 sm:w-44"
              />
            )}
          </div>
        </div>

        {/* Advance Table */}
        <div className="overflow-x-auto">
          <table className="w-full text-right text-xs">
            <thead>
              <tr className="border-b border-slate-200 dark:border-[#282828] text-slate-500 dark:text-[#888]">
                <th className="py-2.5 px-3 font-semibold">متقاضی</th>
                <th className="py-2.5 px-3 font-semibold">مبلغ درخواستی</th>
                <th className="py-2.5 px-3 font-semibold">مبلغ تاییدشده</th>
                <th className="py-2.5 px-3 font-semibold">حساب واریز (کارت / شبا)</th>
                <th className="py-2.5 px-3 font-semibold">ماه هدف</th>
                <th className="py-2.5 px-3 font-semibold">علت</th>
                <th className="py-2.5 px-3 font-semibold">وضعیت</th>
                <th className="py-2.5 px-3 font-semibold">نظر مدیریت</th>
                <th className="py-2.5 px-3 font-semibold">عملیات</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-[#222]">
              {filteredAdvanceRequests.map((req) => {
                const badge = getRequestStatusBadge(req.status);
                const bankInfo = resolveRequestBankInfo(req);

                return (
                  <tr key={req.id} className="hover:bg-slate-50 dark:hover:bg-[#202020] transition-colors">
                    <td className="py-3 px-3 font-bold text-slate-900 dark:text-white">
                      <PersonnelNameWithAvatar
                        name={req.personnel_name}
                        personnelId={req.personnel_id}
                        size="sm"
                      />
                    </td>
                    <td className="py-3 px-3 font-mono font-bold text-slate-900 dark:text-white whitespace-nowrap">
                      {formatToman(req.amount)}
                    </td>
                    <td className="py-3 px-3 font-mono font-bold text-emerald-600 dark:text-[#1DB954] whitespace-nowrap">
                      {req.approved_amount ? formatToman(req.approved_amount) : '-'}
                    </td>
                    <td className="py-3 px-3 min-w-[200px]">
                      {bankInfo.card || bankInfo.iban ? (
                        <div className="space-y-1">
                          {bankInfo.bankName && (
                            <span className="inline-block text-[10px] px-1.5 py-0.5 rounded bg-emerald-500/10 text-emerald-700 dark:text-[#1DB954] font-bold">
                              {bankInfo.bankName}
                            </span>
                          )}
                          {bankInfo.card && (
                            <div className="flex items-center gap-1.5">
                              <span dir="ltr" className="font-mono text-[11px] font-bold text-slate-800 dark:text-slate-200 tracking-wide whitespace-nowrap">
                                {formatCardNumber(bankInfo.card)}
                              </span>
                              <button
                                type="button"
                                onClick={() => handleCopy(bankInfo.card, `card-${req.id}`, 'شماره کارت')}
                                className="p-1 rounded hover:bg-slate-200 dark:hover:bg-[#2c2c2c] text-slate-400 hover:text-emerald-600 dark:hover:text-[#1DB954] transition-colors cursor-pointer"
                                title="کپی شماره کارت"
                              >
                                {copiedKey === `card-${req.id}` ? (
                                  <Check className="w-3 h-3 text-emerald-500" />
                                ) : (
                                  <Copy className="w-3 h-3" />
                                )}
                              </button>
                            </div>
                          )}
                          {bankInfo.iban && (
                            <div className="flex items-center gap-1.5">
                              <span dir="ltr" className="font-mono text-[10px] text-slate-500 dark:text-[#999] max-w-[175px] truncate" title={bankInfo.iban}>
                                {bankInfo.iban}
                              </span>
                              <button
                                type="button"
                                onClick={() => handleCopy(bankInfo.iban, `iban-${req.id}`, 'شماره شبا / حساب')}
                                className="p-1 rounded hover:bg-slate-200 dark:hover:bg-[#2c2c2c] text-slate-400 hover:text-emerald-600 dark:hover:text-[#1DB954] transition-colors shrink-0 cursor-pointer"
                                title="کپی شماره شبا / حساب"
                              >
                                {copiedKey === `iban-${req.id}` ? (
                                  <Check className="w-3 h-3 text-emerald-500" />
                                ) : (
                                  <Copy className="w-3 h-3" />
                                )}
                              </button>
                            </div>
                          )}
                        </div>
                      ) : (
                        <span className="text-[11px] text-slate-400 dark:text-[#666]">ثبت نشده</span>
                      )}
                    </td>
                    <td className="py-3 px-3 text-slate-500 dark:text-[#A7A7A7] whitespace-nowrap">
                      {req.target_month || '-'}
                    </td>
                    <td className="py-3 px-3 text-slate-700 dark:text-[#bbb] max-w-xs truncate">
                      {req.reason}
                    </td>
                    <td className="py-3 px-3">
                      <span
                        className={`text-[10px] px-2.5 py-0.5 rounded-full border font-bold flex items-center gap-1 w-fit whitespace-nowrap ${badge.bg}`}
                      >
                        <badge.icon className="w-3 h-3" />
                        <span>{badge.label}</span>
                      </span>
                    </td>
                    <td className="py-3 px-3 text-slate-500 dark:text-[#888] max-w-xs truncate">
                      {req.manager_note || '-'}
                    </td>
                    <td className="py-3 px-3">
                      <div className="flex items-center gap-2">
                        {canManage && req.status === 'pending' ? (
                          <button
                            onClick={() => {
                              setReviewModalItem({ type: 'advance', item: req });
                              setReviewAction('approved');
                              setReviewApprovedAmount(String(req.amount));
                              setReviewManagerNote('');
                            }}
                            className="px-2.5 py-1 rounded-lg bg-emerald-600 hover:bg-emerald-700 dark:bg-[#1DB954] dark:hover:bg-[#1ed760] text-white dark:text-black font-bold text-[11px] transition-all whitespace-nowrap cursor-pointer"
                          >
                            بررسی و واریز
                          </button>
                        ) : req.status === 'pending' ? (
                          <button
                            onClick={() => onDeleteAdvanceRequest(req.id)}
                            className="p-1 rounded-lg bg-rose-500/10 hover:bg-rose-500/20 text-rose-600 dark:text-rose-400 transition-colors cursor-pointer"
                            title="حذف درخواست"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        ) : (
                          <span className="text-[11px] text-slate-400 dark:text-[#555] whitespace-nowrap">ثبت نهایی</span>
                        )}
                      </div>
                    </td>
                  </tr>
                );
              })}
              {filteredAdvanceRequests.length === 0 && (
                <tr>
                  <td colSpan={9} className="py-8 text-center text-xs text-slate-400 dark:text-[#777]">
                    هیچ درخواست مساعده‌ای یافت نشد.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
};
