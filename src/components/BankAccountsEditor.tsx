import React from 'react';
import { CreditCard, Plus, Trash2, Star } from 'lucide-react';
import { PersonnelBankAccount } from '../types';
import { sanitizeDigits, formatCardNumber, toPersianDigits } from '../utils';

interface BankAccountsEditorProps {
  accounts: PersonnelBankAccount[];
  onChange: (next: PersonnelBankAccount[]) => void;
  title?: string;
  subtitle?: string;
}

export const BankAccountsEditor: React.FC<BankAccountsEditorProps> = ({
  accounts,
  onChange,
  title = 'حساب‌ها و شماره کارت‌های بانکی (جهت واریز مساعده و حقوق)',
  subtitle = 'شماره کارت و شماره شبا / حساب‌های تاییدشده برای انتخاب در درخواست مساعده و واریزی‌ها',
}) => {
  const handleAddAccount = () => {
    const newAcc: PersonnelBankAccount = {
      id: `ba-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      bank_name: accounts.length === 0 ? 'حساب اصلی' : '',
      card_number: '',
      iban: '',
      account_number: '',
      is_default: accounts.length === 0,
    };
    onChange([...accounts, newAcc]);
  };

  const handleUpdate = (
    id: string,
    field: keyof PersonnelBankAccount,
    value: string | boolean
  ) => {
    onChange(
      accounts.map((acc) => {
        if (acc.id !== id) {
          return field === 'is_default' && value === true ? { ...acc, is_default: false } : acc;
        }
        return { ...acc, [field]: value };
      })
    );
  };

  const handleRemove = (id: string) => {
    const remaining = accounts.filter((acc) => acc.id !== id);
    if (remaining.length > 0 && !remaining.some((a) => a.is_default)) {
      remaining[0] = { ...remaining[0], is_default: true };
    }
    onChange(remaining);
  };

  return (
    <div className="space-y-2.5 sm:space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <div className="text-xs font-bold text-slate-900 dark:text-white flex items-center gap-2">
            <CreditCard className="w-4 h-4 text-emerald-600 dark:text-[#1DB954]" />
            <span>{title}</span>
            {accounts.length > 0 && (
              <span className="text-[10px] font-mono px-2 py-0.5 rounded-full bg-emerald-500/15 text-emerald-700 dark:text-[#1DB954] border border-emerald-500/30">
                {toPersianDigits(accounts.length)} حساب
              </span>
            )}
          </div>
          {subtitle && (
            <p className="text-[11px] text-slate-500 dark:text-[#888] mt-0.5">{subtitle}</p>
          )}
        </div>
        <button
          type="button"
          onClick={handleAddAccount}
          className="px-2.5 py-1.5 rounded-lg bg-slate-100 hover:bg-slate-200 dark:bg-[#242424] dark:hover:bg-[#303030] text-slate-800 dark:text-white text-xs font-semibold flex items-center gap-1 border border-slate-200 dark:border-[#333] transition-colors cursor-pointer"
        >
          <Plus className="w-3.5 h-3.5 text-emerald-600 dark:text-[#1DB954]" />
          <span>افزودن حساب بانکی</span>
        </button>
      </div>

      {accounts.length === 0 ? (
        <div className="p-4 rounded-xl bg-slate-50 dark:bg-[#141414] border border-dashed border-slate-300 dark:border-[#303030] text-center space-y-2">
          <p className="text-xs text-slate-500 dark:text-[#888]">
            هنوز شماره کارت یا حساب بانکی ثبت نشده است.
          </p>
          <button
            type="button"
            onClick={handleAddAccount}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 dark:bg-[#1DB954] dark:hover:bg-[#1ed760] text-white dark:text-black text-xs font-bold transition-colors cursor-pointer"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>ثبت اولین حساب بانکی</span>
          </button>
        </div>
      ) : (
        <div className="space-y-2.5 bg-slate-50 dark:bg-[#141414] p-3 sm:p-4 rounded-xl border border-slate-200 dark:border-[#262626]">
          {accounts.map((acc, idx) => (
            <div
              key={acc.id}
              className={`p-3 rounded-xl border space-y-2.5 transition-colors ${
                acc.is_default
                  ? 'bg-white dark:bg-[#1a1a1a] border-emerald-500/40 dark:border-[#1DB954]/40'
                  : 'bg-white dark:bg-[#181818] border-slate-200 dark:border-[#2c2c2c]'
              }`}
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <span className="text-[11px] font-bold text-slate-700 dark:text-[#ccc]">
                    حساب {toPersianDigits(idx + 1)}
                  </span>
                  <button
                    type="button"
                    onClick={() => handleUpdate(acc.id, 'is_default', true)}
                    className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold border transition-colors cursor-pointer ${
                      acc.is_default
                        ? 'bg-emerald-500/15 text-emerald-700 dark:text-[#1DB954] border-emerald-500/40'
                        : 'bg-slate-100 dark:bg-[#242424] text-slate-500 dark:text-[#888] border-slate-200 dark:border-[#333] hover:text-slate-900 dark:hover:text-white'
                    }`}
                  >
                    <Star className={`w-2.5 h-2.5 ${acc.is_default ? 'fill-current' : ''}`} />
                    <span>{acc.is_default ? 'حساب پیش‌فرض' : 'انتخاب به عنوان پیش‌فرض'}</span>
                  </button>
                </div>

                <button
                  type="button"
                  onClick={() => handleRemove(acc.id)}
                  className="p-1.5 rounded-lg bg-rose-500/10 hover:bg-rose-500/20 text-rose-600 dark:text-rose-400 border border-rose-500/20 transition-colors cursor-pointer"
                  title="حذف این حساب"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5">
                <div>
                  <label className="block text-[10px] font-semibold text-slate-500 dark:text-[#888] mb-1">
                    نام بانک / عنوان
                  </label>
                  <input
                    type="text"
                    value={acc.bank_name || ''}
                    onChange={(e) => handleUpdate(acc.id, 'bank_name', e.target.value)}
                    placeholder="مثلاً بانک ملت / بلوبانک"
                    className="w-full h-9 px-2.5 bg-slate-50 dark:bg-[#121212] rounded-lg text-xs text-slate-900 dark:text-white border border-slate-200 dark:border-[#333] focus:border-emerald-500 dark:focus:border-[#1DB954] focus:outline-none"
                  />
                </div>

                <div>
                  <label className="block text-[10px] font-semibold text-slate-500 dark:text-[#888] mb-1">
                    شماره کارت (۱۶ رقم)
                  </label>
                  <input
                    type="text"
                    inputMode="numeric"
                    dir="ltr"
                    value={acc.card_number || ''}
                    onChange={(e) =>
                      handleUpdate(acc.id, 'card_number', sanitizeDigits(e.target.value).slice(0, 16))
                    }
                    placeholder="60379975..."
                    className="w-full h-9 px-2.5 bg-slate-50 dark:bg-[#121212] rounded-lg text-xs text-slate-900 dark:text-white border border-slate-200 dark:border-[#333] focus:border-emerald-500 dark:focus:border-[#1DB954] focus:outline-none font-mono tracking-wider"
                  />
                  {acc.card_number && acc.card_number.length >= 4 && (
                    <div className="text-[10px] font-mono text-emerald-600 dark:text-[#1DB954] mt-0.5 text-left" dir="ltr">
                      {formatCardNumber(acc.card_number)}
                    </div>
                  )}
                </div>

                <div>
                  <label className="block text-[10px] font-semibold text-slate-500 dark:text-[#888] mb-1">
                    شماره شبا (IBAN)
                  </label>
                  <input
                    type="text"
                    dir="ltr"
                    value={acc.iban || ''}
                    onChange={(e) =>
                      handleUpdate(acc.id, 'iban', e.target.value.toUpperCase().replace(/\s+/g, '').slice(0, 34))
                    }
                    placeholder="IR1201700000..."
                    className="w-full h-9 px-2.5 bg-slate-50 dark:bg-[#121212] rounded-lg text-xs text-slate-900 dark:text-white border border-slate-200 dark:border-[#333] focus:border-emerald-500 dark:focus:border-[#1DB954] focus:outline-none font-mono"
                  />
                </div>

                <div>
                  <label className="block text-[10px] font-semibold text-slate-500 dark:text-[#888] mb-1">
                    شماره حساب (اختیاری)
                  </label>
                  <input
                    type="text"
                    inputMode="numeric"
                    dir="ltr"
                    value={acc.account_number || ''}
                    onChange={(e) =>
                      handleUpdate(acc.id, 'account_number', sanitizeDigits(e.target.value).slice(0, 30))
                    }
                    placeholder="شماره حساب بانکی"
                    className="w-full h-9 px-2.5 bg-slate-50 dark:bg-[#121212] rounded-lg text-xs text-slate-900 dark:text-white border border-slate-200 dark:border-[#333] focus:border-emerald-500 dark:focus:border-[#1DB954] focus:outline-none font-mono"
                  />
                </div>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
};
