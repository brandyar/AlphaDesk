import React, { useState, useEffect, useMemo, useRef } from 'react';
import {
  Search,
  Check,
  Plus,
  X,
  Briefcase,
  Loader2,
  Sparkles,
  AlertCircle,
} from 'lucide-react';
import {
  DEFAULT_BUSINESS_TYPES,
  POPULAR_BUSINESS_TYPE_NAMES,
  BusinessTypeOption,
} from '../data/businessTypes';
import { fetchBusinessTypes, createBusinessType } from '../api';
import { toPersianDigits } from '../utils';

interface BusinessTypeSelectorProps {
  value: string;
  onChange: (value: string) => void;
  placeholder?: string;
  disabled?: boolean;
}

const MAX_SEARCH_RESULTS = 8;

function normalizeFa(str?: string | null): string {
  if (!str) return '';
  return String(str)
    .replace(/ي/g, 'ی')
    .replace(/ك/g, 'ک')
    .replace(/[\u200c\u200f\u200e]/g, ' ')
    .replace(/[أإآ]/g, 'ا')
    .replace(/ة/g, 'ه')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();
}

export const BusinessTypeSelector: React.FC<BusinessTypeSelectorProps> = ({
  value,
  onChange,
  placeholder = 'جستجو و انتخاب شغل / زمینه فعالیت...',
  disabled = false,
}) => {
  const [options, setOptions] = useState<BusinessTypeOption[]>(DEFAULT_BUSINESS_TYPES);
  const [query, setQuery] = useState('');
  const [isOpen, setIsOpen] = useState(false);
  const [isLoading, setIsLoading] = useState(false);
  const [isAdding, setIsAdding] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [highlightIndex, setHighlightIndex] = useState(-1);

  const containerRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const hasFetchedRef = useRef(false);

  // Fetch merged default + Directus custom business types once on mount
  useEffect(() => {
    if (hasFetchedRef.current) return;
    hasFetchedRef.current = true;
    setIsLoading(true);
    fetchBusinessTypes()
      .then((serverList) => {
        if (Array.isArray(serverList) && serverList.length > 0) {
          setOptions(serverList);
        }
      })
      .catch(() => {
        // Fallback gracefully to bundled default catalog
      })
      .finally(() => {
        setIsLoading(false);
      });
  }, []);

  // Close dropdown when clicking outside
  useEffect(() => {
    const handleClickOutside = (event: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(event.target as Node)) {
        setIsOpen(false);
        setQuery('');
        setHighlightIndex(-1);
        setErrorMsg(null);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  const normalizedQuery = useMemo(() => normalizeFa(query), [query]);

  // Compact popular quick-picks shown when search box is empty (never dumps all 125+ items)
  const popularOptions = useMemo(() => {
    const picks: BusinessTypeOption[] = [];
    for (const popName of POPULAR_BUSINESS_TYPE_NAMES) {
      const targetKey = normalizeFa(popName);
      const found = options.find((o) => normalizeFa(o.name) === targetKey);
      if (found) picks.push(found);
    }
    return picks.length > 0 ? picks : options.slice(0, 6);
  }, [options]);

  // Ranked filtered matches capped to MAX_SEARCH_RESULTS
  const searchResults = useMemo(() => {
    if (!normalizedQuery) return [];
    const tokens = normalizedQuery.split(' ').filter(Boolean);

    const scored: { item: BusinessTypeOption; score: number }[] = [];
    for (const item of options) {
      const nameNorm = normalizeFa(item.name);
      const catNorm = normalizeFa(item.category);
      const kwNorms = Array.isArray(item.keywords) ? item.keywords.map((k) => normalizeFa(k)) : [];
      const haystack = `${nameNorm} ${catNorm} ${kwNorms.join(' ')}`;

      const matchesAllTokens = tokens.every((t) => haystack.includes(t));
      if (!matchesAllTokens) continue;

      let score = 0;
      if (nameNorm === normalizedQuery) score += 100;
      else if (nameNorm.startsWith(normalizedQuery)) score += 60;
      else if (nameNorm.includes(normalizedQuery)) score += 40;
      else if (kwNorms.some((k) => k.startsWith(normalizedQuery))) score += 30;
      else if (kwNorms.some((k) => k.includes(normalizedQuery))) score += 20;
      else if (catNorm.includes(normalizedQuery)) score += 10;

      if (item.is_custom) score += 5;

      scored.push({ item, score });
    }

    scored.sort((a, b) => b.score - a.score || a.item.name.localeCompare(b.item.name, 'fa'));
    return scored.slice(0, MAX_SEARCH_RESULTS).map((s) => s.item);
  }, [options, normalizedQuery]);

  // Exact match check (determines whether to show "+ Add new")
  const hasExactMatch = useMemo(() => {
    if (!normalizedQuery) return true;
    return options.some((item) => normalizeFa(item.name) === normalizedQuery);
  }, [options, normalizedQuery]);

  const trimmedQuery = query.trim();
  const canAddCustom = trimmedQuery.length >= 2 && trimmedQuery.length <= 80 && !hasExactMatch;

  // Reset highlight index when results change
  useEffect(() => {
    setHighlightIndex(-1);
  }, [normalizedQuery, isOpen]);

  const handleSelectOption = (optionName: string) => {
    onChange(optionName);
    setQuery('');
    setIsOpen(false);
    setHighlightIndex(-1);
    setErrorMsg(null);
  };

  const handleClear = (e: React.MouseEvent) => {
    e.stopPropagation();
    onChange('');
    setQuery('');
    setErrorMsg(null);
    setIsOpen(true);
    setTimeout(() => inputRef.current?.focus(), 0);
  };

  const handleAddNew = async () => {
    if (!canAddCustom || isAdding) return;
    setIsAdding(true);
    setErrorMsg(null);
    try {
      const created = await createBusinessType(trimmedQuery, 'سفارشی');
      const newOpt: BusinessTypeOption = {
        id: created.id,
        name: created.name,
        category: created.category || 'سفارشی',
        is_custom: true,
      };
      setOptions((prev) => {
        const exists = prev.some((o) => normalizeFa(o.name) === normalizeFa(newOpt.name));
        return exists ? prev : [newOpt, ...prev];
      });
      onChange(newOpt.name);
      setQuery('');
      setIsOpen(false);
      setHighlightIndex(-1);
    } catch (err: any) {
      setErrorMsg(err?.message || 'خطا در افزودن گزینه جدید');
    } finally {
      setIsAdding(false);
    }
  };

  const activeList = normalizedQuery ? searchResults : popularOptions;

  const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Escape') {
      setIsOpen(false);
      setQuery('');
      return;
    }
    if (!isOpen && (e.key === 'ArrowDown' || e.key === 'Enter')) {
      setIsOpen(true);
      return;
    }
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      const maxIdx = activeList.length + (canAddCustom ? 1 : 0) - 1;
      if (maxIdx >= 0) {
        setHighlightIndex((prev) => (prev < maxIdx ? prev + 1 : 0));
      }
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      const maxIdx = activeList.length + (canAddCustom ? 1 : 0) - 1;
      if (maxIdx >= 0) {
        setHighlightIndex((prev) => (prev > 0 ? prev - 1 : maxIdx));
      }
    } else if (e.key === 'Enter') {
      e.preventDefault();
      if (highlightIndex >= 0 && highlightIndex < activeList.length) {
        handleSelectOption(activeList[highlightIndex].name);
      } else if (canAddCustom && highlightIndex === activeList.length) {
        handleAddNew();
      } else if (searchResults.length === 1) {
        handleSelectOption(searchResults[0].name);
      } else if (canAddCustom && searchResults.length === 0) {
        handleAddNew();
      }
    }
  };

  const openSelector = () => {
    if (disabled) return;
    setIsOpen(true);
    setTimeout(() => inputRef.current?.focus(), 0);
  };

  const selectedMeta = useMemo(() => {
    if (!value) return null;
    const normVal = normalizeFa(value);
    return options.find((o) => normalizeFa(o.name) === normVal) || null;
  }, [value, options]);

  return (
    <div ref={containerRef} className="relative w-full">
      {/* Closed / Selected trigger */}
      {!isOpen ? (
        <button
          type="button"
          disabled={disabled}
          onClick={openSelector}
          className={`w-full h-10 px-3 bg-white dark:bg-[#282828] rounded-md text-xs border transition-colors flex items-center justify-between gap-2 text-right cursor-pointer ${
            disabled
              ? 'opacity-60 cursor-not-allowed border-slate-200 dark:border-[#333]'
              : 'border-slate-300 dark:border-transparent hover:border-emerald-500/70 dark:hover:border-[#1DB954]/60 focus:border-emerald-500 dark:focus:border-[#1DB954] focus:outline-none'
          }`}
        >
          <div className="flex items-center gap-2 min-w-0 flex-1">
            {value ? (
              <>
                <Briefcase className="w-3.5 h-3.5 text-emerald-600 dark:text-[#1DB954] shrink-0" />
                <span className="text-slate-900 dark:text-white font-semibold truncate">{value}</span>
                {selectedMeta?.category && (
                  <span className="hidden sm:inline-block text-[10px] px-1.5 py-0.5 rounded bg-slate-100 dark:bg-[#333] text-slate-500 dark:text-[#A7A7A7] shrink-0">
                    {selectedMeta.category}
                  </span>
                )}
              </>
            ) : (
              <>
                <Search className="w-3.5 h-3.5 text-slate-400 dark:text-[#777] shrink-0" />
                <span className="text-slate-400 dark:text-[#777] truncate">{placeholder}</span>
              </>
            )}
          </div>
          <div className="flex items-center gap-1 shrink-0">
            {value && !disabled && (
              <span
                role="button"
                tabIndex={-1}
                onClick={handleClear}
                title="پاک کردن انتخاب"
                className="w-5 h-5 rounded-full flex items-center justify-center text-slate-400 hover:text-rose-500 hover:bg-rose-500/10 transition-colors"
              >
                <X className="w-3 h-3" />
              </span>
            )}
            <Search className="w-3.5 h-3.5 text-slate-400 dark:text-[#666]" />
          </div>
        </button>
      ) : (
        /* Open search input (strictly searches; arbitrary typing never sets value unless selected or explicitly added) */
        <div className="relative flex items-center">
          <Search className="w-3.5 h-3.5 text-emerald-600 dark:text-[#1DB954] absolute right-3 pointer-events-none" />
          <input
            ref={inputRef}
            type="text"
            autoFocus
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              setErrorMsg(null);
            }}
            onKeyDown={handleKeyDown}
            placeholder="نام شغل را تایپ کنید (مثلاً: پوشاک، کافه، دندانپزشکی...)"
            className="w-full h-10 pr-9 pl-9 bg-white dark:bg-[#282828] rounded-md text-xs text-slate-900 dark:text-white placeholder:text-slate-400 dark:placeholder:text-[#777] border border-emerald-500 dark:border-[#1DB954] focus:outline-none ring-2 ring-emerald-500/15 dark:ring-[#1DB954]/20"
          />
          <button
            type="button"
            onClick={() => {
              if (query) {
                setQuery('');
                inputRef.current?.focus();
              } else {
                setIsOpen(false);
              }
            }}
            className="w-6 h-6 rounded-full flex items-center justify-center text-slate-400 hover:text-slate-700 dark:hover:text-white absolute left-2 cursor-pointer"
            title={query ? 'پاک کردن جستجو' : 'بستن'}
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* Search Results Dropdown */}
      {isOpen && (
        <div className="absolute z-50 left-0 right-0 mt-1.5 bg-white dark:bg-[#1f1f1f] border border-slate-200 dark:border-[#333] rounded-xl shadow-2xl overflow-hidden animate-in fade-in duration-150">
          {errorMsg && (
            <div className="px-3 py-2 bg-rose-50 dark:bg-rose-950/60 border-b border-rose-200 dark:border-rose-900 text-[11px] text-rose-700 dark:text-rose-300 flex items-center gap-1.5">
              <AlertCircle className="w-3.5 h-3.5 shrink-0" />
              <span>{errorMsg}</span>
            </div>
          )}

          {!normalizedQuery ? (
            /* Empty query: compact popular suggestions + prompt to search */
            <div className="p-3 space-y-2.5">
              <div className="flex items-center justify-between text-[11px] text-slate-500 dark:text-[#A7A7A7]">
                <span className="flex items-center gap-1 font-semibold">
                  <Sparkles className="w-3 h-3 text-emerald-600 dark:text-[#1DB954]" />
                  <span>پیشنهادهای پرکاربرد</span>
                </span>
                <span className="text-[10px] font-mono">
                  {isLoading ? 'در حال همگام‌سازی...' : `${toPersianDigits(options.length)} شغل در بانک`}
                </span>
              </div>

              <div className="flex flex-wrap gap-1.5">
                {popularOptions.map((item, idx) => {
                  const isSelected = normalizeFa(value) === normalizeFa(item.name);
                  const isHighlighted = highlightIndex === idx;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => handleSelectOption(item.name)}
                      className={`px-2.5 py-1.5 rounded-lg text-[11px] font-medium border transition-colors flex items-center gap-1 cursor-pointer ${
                        isSelected
                          ? 'bg-emerald-600 text-white border-emerald-600 dark:bg-[#1DB954] dark:text-black dark:border-[#1DB954]'
                          : isHighlighted
                          ? 'bg-emerald-50 dark:bg-[#1DB954]/15 border-emerald-400 text-emerald-700 dark:text-[#1DB954]'
                          : 'bg-slate-50 dark:bg-[#282828] border-slate-200 dark:border-[#383838] text-slate-700 dark:text-[#d8d8d8] hover:border-emerald-500 dark:hover:border-[#1DB954]'
                      }`}
                    >
                      {isSelected && <Check className="w-3 h-3" />}
                      <span>{item.name}</span>
                    </button>
                  );
                })}
              </div>

              <div className="text-[10px] text-slate-400 dark:text-[#777] pt-1 border-t border-slate-100 dark:border-[#2a2a2a]">
                برای یافتن سایر اصناف یا افزودن شغل جدید، عبارت مورد نظر را تایپ کنید.
              </div>
            </div>
          ) : (
            /* Active search query: show max 8 ranked matches + "+ Add" option if exact match missing */
            <div className="divide-y divide-slate-100 dark:divide-[#2a2a2a]">
              {searchResults.length > 0 ? (
                <ul className="py-1 max-h-60 overflow-y-auto">
                  {searchResults.map((item, idx) => {
                    const isSelected = normalizeFa(value) === normalizeFa(item.name);
                    const isHighlighted = highlightIndex === idx;
                    return (
                      <li key={item.id}>
                        <button
                          type="button"
                          onClick={() => handleSelectOption(item.name)}
                          className={`w-full px-3 py-2 text-xs flex items-center justify-between gap-2 text-right transition-colors cursor-pointer ${
                            isHighlighted
                              ? 'bg-emerald-50 dark:bg-[#1DB954]/15 text-emerald-800 dark:text-white'
                              : isSelected
                              ? 'bg-emerald-500/10 text-emerald-700 dark:text-[#1DB954]'
                              : 'text-slate-800 dark:text-[#e5e5e5] hover:bg-slate-50 dark:hover:bg-[#2a2a2a]'
                          }`}
                        >
                          <div className="flex items-center gap-2 min-w-0">
                            <Briefcase
                              className={`w-3.5 h-3.5 shrink-0 ${
                                isSelected ? 'text-emerald-600 dark:text-[#1DB954]' : 'text-slate-400 dark:text-[#666]'
                              }`}
                            />
                            <span className="truncate font-medium">{item.name}</span>
                            {item.is_custom && (
                              <span className="text-[9px] px-1.5 py-0.5 rounded bg-amber-500/15 text-amber-700 dark:text-amber-400 shrink-0">
                                سفارشی
                              </span>
                            )}
                          </div>
                          <div className="flex items-center gap-1.5 shrink-0">
                            <span className="text-[10px] text-slate-400 dark:text-[#888]">
                              {item.category}
                            </span>
                            {isSelected && <Check className="w-3.5 h-3.5 text-emerald-600 dark:text-[#1DB954]" />}
                          </div>
                        </button>
                      </li>
                    );
                  })}
                </ul>
              ) : (
                <div className="px-3 py-3 text-center text-[11px] text-slate-500 dark:text-[#999]">
                  موردی با عبارت «<strong className="text-slate-800 dark:text-white">{trimmedQuery}</strong>» در لیست مشاغل پیدا نشد.
                </div>
              )}

              {canAddCustom && (
                <div className="p-2 bg-slate-50/70 dark:bg-[#181818]">
                  <button
                    type="button"
                    disabled={isAdding}
                    onClick={handleAddNew}
                    className={`w-full px-3 py-2 rounded-lg text-xs font-bold flex items-center justify-center gap-1.5 transition-colors cursor-pointer ${
                      highlightIndex === activeList.length
                        ? 'bg-emerald-600 text-white dark:bg-[#1DB954] dark:text-black'
                        : 'bg-emerald-500/15 hover:bg-emerald-500/25 text-emerald-700 dark:text-[#1DB954] border border-emerald-500/30'
                    }`}
                  >
                    {isAdding ? (
                      <>
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                        <span>در حال افزودن به لیست...</span>
                      </>
                    ) : (
                      <>
                        <Plus className="w-3.5 h-3.5 stroke-[2.5]" />
                        <span className="truncate">افزودن «{trimmedQuery}» به لیست مشاغل</span>
                      </>
                    )}
                  </button>
                </div>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
};
