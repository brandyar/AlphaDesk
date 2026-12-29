import { NegotiationStatus, LeadStatus, Customer, CustomerPhoneOption, Personnel, PersonnelBankAccount } from './types';

export const JALALI_MONTH_NAMES = [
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

export const JALALI_WEEK_DAYS = ['ش', 'ی', 'د', 'س', 'چ', 'پ', 'ج'];
export const JALALI_WEEK_DAYS_FULL = [
  'شنبه',
  'یک‌شنبه',
  'دوشنبه',
  'سه‌شنبه',
  'چهارشنبه',
  'پنج‌شنبه',
  'جمعه',
];

export function toPersianDigits(n: number | string | undefined | null): string {
  if (n === undefined || n === null) return '';
  const str = String(n);
  const persianDigits = ['۰', '۱', '۲', '۳', '۴', '۵', '۶', '۷', '۸', '۹'];
  return str.replace(/[0-9]/g, (w) => persianDigits[+w]);
}

export function gregorianToJalali(
  gy: number,
  gm: number,
  gd: number
): { jy: number; jm: number; jd: number } {
  const g_d_m = [0, 31, 59, 90, 120, 151, 181, 212, 243, 273, 304, 334];
  let jy: number;
  let gy2 = gm > 2 ? gy + 1 : gy;
  let days =
    355666 +
    365 * gy +
    Math.floor((gy2 + 3) / 4) -
    Math.floor((gy2 + 99) / 100) +
    Math.floor((gy2 + 399) / 400) +
    gd +
    g_d_m[gm - 1];
  jy = -1595 + 33 * Math.floor(days / 12053);
  days %= 12053;
  jy += 4 * Math.floor(days / 1461);
  days %= 1461;
  if (days > 365) {
    jy += Math.floor((days - 1) / 365);
    days = (days - 1) % 365;
  }
  let jm: number;
  let jd: number;
  if (days < 186) {
    jm = 1 + Math.floor(days / 31);
    jd = 1 + (days % 31);
  } else {
    jm = 7 + Math.floor((days - 186) / 30);
    jd = 1 + ((days - 186) % 30);
  }
  return { jy, jm, jd };
}

export function jalaliToGregorian(
  jy: number,
  jm: number,
  jd: number
): { gy: number; gm: number; gd: number } {
  jy = jy - 979;
  jm = jm - 1;
  jd = jd - 1;

  let j_day_no =
    365 * jy + Math.floor(jy / 33) * 8 + Math.floor(((jy % 33) + 3) / 4);
  for (let i = 0; i < jm; ++i) {
    j_day_no += i < 6 ? 31 : 30;
  }
  j_day_no += jd;

  let g_day_no = j_day_no + 79;

  let gy = 1600 + 400 * Math.floor(g_day_no / 146097);
  g_day_no = g_day_no % 146097;

  let leap = true;
  if (g_day_no >= 36525) {
    g_day_no--;
    gy += 100 * Math.floor(g_day_no / 36524);
    g_day_no = g_day_no % 36524;

    if (g_day_no >= 365) {
      g_day_no++;
    } else {
      leap = false;
    }
  }

  gy += 4 * Math.floor(g_day_no / 1461);
  g_day_no %= 1461;

  if (g_day_no >= 366) {
    leap = false;
    g_day_no--;
    gy += Math.floor(g_day_no / 365);
    g_day_no = g_day_no % 365;
  }

  const g_days_in_month = [
    31,
    leap ? 29 : 28,
    31,
    30,
    31,
    30,
    31,
    31,
    30,
    31,
    30,
    31,
  ];
  let gm = 0;
  while (gm < 12 && g_day_no >= g_days_in_month[gm]) {
    g_day_no -= g_days_in_month[gm];
    gm++;
  }
  return { gy, gm: gm + 1, gd: g_day_no + 1 };
}

export function isJalaliLeapYear(jy: number): boolean {
  const breaks = [
    -61, 9, 38, 199, 426, 686, 756, 818, 1111, 1181, 1210, 1635, 2060, 2097,
    2192, 2262, 2324, 2394, 2456, 3178,
  ];
  const bl = breaks.length;
  let jp = breaks[0];
  let jm: number;
  let jump: number;
  let leap = -14;

  if (jy < jp || jy >= breaks[bl - 1]) return false;

  for (let i = 1; i < bl; i += 1) {
    jm = breaks[i];
    jump = jm - jp;
    if (jy < jm) {
      let N = jy - jp;
      leap = leap + Math.floor(N / 33) * 8 + Math.floor(((N % 33) + 3) / 4);
      if (jump % 33 === 4 && jump - N === 4) {
        leap += 1;
      }
      const isLeap =
        (((N + 1) % 33) - 1) % 4 === 0 &&
        ((N + 1) % 33 !== 1 || N === 0);
      return isLeap;
    }
    leap = leap + Math.floor(jump / 33) * 8 + Math.floor(((jump % 33) + 3) / 4);
    jp = jm;
  }
  return false;
}

export function getJalaliDaysInMonth(jy: number, jm: number): number {
  if (jm <= 6) return 31;
  if (jm <= 11) return 30;
  return isJalaliLeapYear(jy) ? 30 : 29;
}

export const TEHRAN_TIMEZONE = 'Asia/Tehran';

const NAIVE_ISO_DATETIME_RE = /^\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}(?::\d{2}(?:\.\d{1,6})?)?$/;
const DATE_ONLY_ISO_RE = /^\d{4}-\d{2}-\d{2}$/;

/**
 * Safely parses date strings coming from Directus / APIs.
 * - Naive ISO datetimes without timezone (e.g. "2026-11-22T05:40:00") are treated as UTC (`Z`)
 *   because PostgreSQL `timestamp without time zone` strips the trailing `Z` from UTC timestamps.
 * - Date-only strings ("YYYY-MM-DD") are anchored to midnight Asia/Tehran (`+03:30`) so calendar
 *   dates never shift by a day or show a spurious 03:30 time.
 */
export function parseServerDate(input?: string | Date | number | null): Date | null {
  if (input === undefined || input === null || input === '') return null;
  if (input instanceof Date) {
    return isNaN(input.getTime()) ? null : input;
  }
  if (typeof input === 'number') {
    const d = new Date(input);
    return isNaN(d.getTime()) ? null : d;
  }
  const raw = String(input).trim();
  if (!raw) return null;

  if (DATE_ONLY_ISO_RE.test(raw)) {
    const d = new Date(`${raw}T00:00:00+03:30`);
    return isNaN(d.getTime()) ? null : d;
  }

  if (NAIVE_ISO_DATETIME_RE.test(raw)) {
    const normalized = raw.replace(' ', 'T');
    const withSeconds = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(normalized)
      ? `${normalized}:00`
      : normalized;
    const d = new Date(`${withSeconds}Z`);
    return isNaN(d.getTime()) ? null : d;
  }

  let d = new Date(raw);
  if (isNaN(d.getTime()) && raw.includes(' ')) {
    d = new Date(raw.replace(' ', 'T'));
  }
  return isNaN(d.getTime()) ? null : d;
}

const cachedTehranPartsFormatter = new Intl.DateTimeFormat('en-US', {
  timeZone: TEHRAN_TIMEZONE,
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  second: '2-digit',
  hourCycle: 'h23',
});

export function getTehranDateParts(date: Date): {
  year: number;
  month: number;
  day: number;
  hour: number;
  minute: number;
  second: number;
} {
  const parts = cachedTehranPartsFormatter.formatToParts(date);
  const map: Record<string, string> = {};
  for (const p of parts) {
    if (p.type !== 'literal') {
      map[p.type] = p.value;
    }
  }
  const rawHour = parseInt(map.hour || '0', 10);
  return {
    year: parseInt(map.year || String(date.getUTCFullYear()), 10),
    month: parseInt(map.month || String(date.getUTCMonth() + 1), 10),
    day: parseInt(map.day || String(date.getUTCDate()), 10),
    hour: isNaN(rawHour) ? 0 : rawHour % 24,
    minute: parseInt(map.minute || '0', 10) || 0,
    second: parseInt(map.second || '0', 10) || 0,
  };
}

export function getTodayJalali(): { jy: number; jm: number; jd: number; str: string } {
  const parts = getTehranDateParts(new Date());
  const j = gregorianToJalali(parts.year, parts.month, parts.day);
  const mm = String(j.jm).padStart(2, '0');
  const dd = String(j.jd).padStart(2, '0');
  return {
    jy: j.jy,
    jm: j.jm,
    jd: j.jd,
    str: `${j.jy}/${mm}/${dd}`,
  };
}

export interface JalaliMonthOption {
  key: string;
  jy: number;
  jm: number;
  monthName: string;
  label: string;
  shortLabel: string;
  startDateIso: string;
  endDateIso: string;
  fullMonthEndIso: string;
  daysInMonth: number;
  isCurrentMonth: boolean;
}

export function getRecentJalaliMonths(count = 12): JalaliMonthOption[] {
  const nowParts = getTehranDateParts(new Date());
  const todayIso = `${nowParts.year}-${String(nowParts.month).padStart(2, '0')}-${String(nowParts.day).padStart(2, '0')}`;
  const todayJ = gregorianToJalali(nowParts.year, nowParts.month, nowParts.day);

  const result: JalaliMonthOption[] = [];
  let jy = todayJ.jy;
  let jm = todayJ.jm;

  for (let i = 0; i < count; i++) {
    const daysInMonth = getJalaliDaysInMonth(jy, jm);
    const startG = jalaliToGregorian(jy, jm, 1);
    const endG = jalaliToGregorian(jy, jm, daysInMonth);
    const startDateIso = `${startG.gy}-${String(startG.gm).padStart(2, '0')}-${String(startG.gd).padStart(2, '0')}`;
    const fullMonthEndIso = `${endG.gy}-${String(endG.gm).padStart(2, '0')}-${String(endG.gd).padStart(2, '0')}`;
    const isCurrentMonth = i === 0;
    const endDateIso =
      isCurrentMonth && todayIso >= startDateIso && todayIso <= fullMonthEndIso
        ? todayIso
        : fullMonthEndIso;
    const monthName = JALALI_MONTH_NAMES[jm - 1] || '';

    result.push({
      key: `${jy}-${String(jm).padStart(2, '0')}`,
      jy,
      jm,
      monthName,
      label: isCurrentMonth
        ? `ماه جاری (${monthName} ${toPersianDigits(jy)})`
        : `${monthName} ${toPersianDigits(jy)}`,
      shortLabel: isCurrentMonth ? 'ماه جاری' : `${monthName} ماه`,
      startDateIso,
      endDateIso,
      fullMonthEndIso,
      daysInMonth,
      isCurrentMonth,
    });

    jm -= 1;
    if (jm < 1) {
      jm = 12;
      jy -= 1;
    }
  }

  return result;
}

export function gregorianIsoToJalali(isoString?: string | null): string {
  if (!isoString) return '';
  try {
    const d = parseServerDate(isoString);
    if (!d) return '';
    const parts = getTehranDateParts(d);
    const j = gregorianToJalali(parts.year, parts.month, parts.day);
    const mm = String(j.jm).padStart(2, '0');
    const dd = String(j.jd).padStart(2, '0');
    return `${j.jy}/${mm}/${dd}`;
  } catch {
    return '';
  }
}

export function jalaliToGregorianIso(jalaliStr?: string | null): string {
  if (!jalaliStr) return '';
  const parts = jalaliStr.split(/[\/\-]/).map((p) => parseInt(p, 10));
  if (parts.length < 3 || isNaN(parts[0]) || isNaN(parts[1]) || isNaN(parts[2])) {
    return '';
  }
  try {
    const g = jalaliToGregorian(parts[0], parts[1], parts[2]);
    const mm = String(g.gm).padStart(2, '0');
    const dd = String(g.gd).padStart(2, '0');
    return `${g.gy}-${mm}-${dd}`;
  } catch {
    return '';
  }
}

/**
 * Converts Jalali date string (YYYY/MM/DD) and hour/minute in Asia/Tehran (+03:30)
 * into a standard UTC ISO 8601 string.
 */
export function jalaliAndTimeToIso(jalaliStr: string, hour = 10, minute = 0): string {
  if (!jalaliStr) return '';
  const parts = jalaliStr.split(/[\/\-]/).map((p) => parseInt(p, 10));
  if (parts.length < 3 || isNaN(parts[0]) || isNaN(parts[1]) || isNaN(parts[2])) {
    return '';
  }
  try {
    const g = jalaliToGregorian(parts[0], parts[1], parts[2]);
    const clampedHour = Math.min(23, Math.max(0, hour));
    const clampedMinute = Math.min(59, Math.max(0, minute));
    const mm = String(g.gm).padStart(2, '0');
    const dd = String(g.gd).padStart(2, '0');
    const hh = String(clampedHour).padStart(2, '0');
    const mi = String(clampedMinute).padStart(2, '0');
    const d = new Date(`${g.gy}-${mm}-${dd}T${hh}:${mi}:00+03:30`);
    if (isNaN(d.getTime())) return '';
    return d.toISOString();
  } catch {
    return '';
  }
}

/**
 * Parses an ISO string or date into Jalali date string and separate hour/minute in Asia/Tehran.
 */
export function parseIsoToJalaliAndTime(isoString?: string | null): {
  jalaliDate: string;
  hour: number;
  minute: number;
  timeStr: string;
  displayStr: string;
} {
  const today = getTodayJalali();
  if (!isoString) {
    const nowParts = getTehranDateParts(new Date());
    const h = (nowParts.hour + 2) % 24;
    const m = 0;
    const timeStr = `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
    return {
      jalaliDate: today.str,
      hour: h,
      minute: m,
      timeStr,
      displayStr: `${toPersianDigits(today.str)} - ساعت ${toPersianDigits(timeStr)}`,
    };
  }

  try {
    const d = parseServerDate(isoString);
    if (!d) {
      return {
        jalaliDate: today.str,
        hour: 10,
        minute: 0,
        timeStr: '10:00',
        displayStr: toPersianDigits(today.str),
      };
    }
    const parts = getTehranDateParts(d);
    const j = gregorianToJalali(parts.year, parts.month, parts.day);
    const mm = String(j.jm).padStart(2, '0');
    const dd = String(j.jd).padStart(2, '0');
    const jalaliDate = `${j.jy}/${mm}/${dd}`;
    const hour = parts.hour;
    const minute = parts.minute;
    const timeStr = `${String(hour).padStart(2, '0')}:${String(minute).padStart(2, '0')}`;
    const displayStr = `${toPersianDigits(jalaliDate)} - ساعت ${toPersianDigits(timeStr)}`;
    return { jalaliDate, hour, minute, timeStr, displayStr };
  } catch {
    return {
      jalaliDate: today.str,
      hour: 10,
      minute: 0,
      timeStr: '10:00',
      displayStr: toPersianDigits(today.str),
    };
  }
}

// Module-level cached formatters to avoid repeated synchronous ICU table initialization in loops / mobile devices
const cachedPersianFollowupDateFormatter = new Intl.DateTimeFormat('fa-IR', {
  timeZone: TEHRAN_TIMEZONE,
  year: 'numeric',
  month: 'short',
  day: 'numeric',
});

const cachedPersianDateFormatter = new Intl.DateTimeFormat('fa-IR', {
  timeZone: TEHRAN_TIMEZONE,
  year: 'numeric',
  month: 'long',
  day: 'numeric',
});

const cachedPersianDateTimeFormatter = new Intl.DateTimeFormat('fa-IR', {
  timeZone: TEHRAN_TIMEZONE,
  year: 'numeric',
  month: 'short',
  day: 'numeric',
  hour: '2-digit',
  minute: '2-digit',
  hour12: false,
});

/**
 * Returns a human-friendly Persian string for follow-up date and time in Asia/Tehran.
 */
export function formatFollowupDateTime(isoString?: string | null): string {
  if (!isoString) return 'تنظیم نشده';
  try {
    const d = parseServerDate(isoString);
    if (!d) return String(isoString);
    const parts = getTehranDateParts(d);
    const hasTime = parts.hour !== 0 || parts.minute !== 0;
    if (hasTime) {
      const datePart = cachedPersianFollowupDateFormatter.format(d);
      const hour = String(parts.hour).padStart(2, '0');
      const minute = String(parts.minute).padStart(2, '0');
      return `${datePart} - ساعت ${toPersianDigits(`${hour}:${minute}`)}`;
    }
    return formatPersianDate(isoString);
  } catch {
    return String(isoString || '-');
  }
}

/**
 * Collects all unique phone numbers associated with a customer with readable labels.
 */
export function getCustomerPhoneOptions(customer?: Partial<Customer> | null): CustomerPhoneOption[] {
  if (!customer) return [];
  const options: CustomerPhoneOption[] = [];
  const seenNumbers = new Set<string>();

  const addOption = (numRaw: any, label: string, type: string) => {
    if (!numRaw) return;
    const num = String(numRaw).trim();
    if (!num) return;
    const cleanKey = num.replace(/[^\d]/g, '');
    if (!cleanKey || seenNumbers.has(cleanKey)) return;
    seenNumbers.add(cleanKey);
    options.push({ number: num, label, type });
  };

  // Manager phones
  if (Array.isArray(customer.manager_phones)) {
    customer.manager_phones.forEach((p, idx) => {
      const mgrLabel = customer.manager_name
        ? `موبایل مدیریت (${customer.manager_name})`
        : `موبایل مدیریت ${customer.manager_phones && customer.manager_phones.length > 1 ? idx + 1 : ''}`;
      addOption(p, mgrLabel.trim(), 'manager');
    });
  }

  // Negotiator phones
  if (Array.isArray(customer.negotiator_phones)) {
    customer.negotiator_phones.forEach((p, idx) => {
      const negLabel = customer.negotiator_name
        ? `طرف مذاکره (${customer.negotiator_name})`
        : `طرف مذاکره ${customer.negotiator_phones && customer.negotiator_phones.length > 1 ? idx + 1 : ''}`;
      addOption(p, negLabel.trim(), 'negotiator');
    });
  }

  // Mobile numbers
  if (Array.isArray(customer.mobile_numbers)) {
    customer.mobile_numbers.forEach((p, idx) => {
      addOption(p, `موبایل ${customer.mobile_numbers && customer.mobile_numbers.length > 1 ? idx + 1 : ''}`.trim(), 'mobile');
    });
  }

  // Landline numbers
  if (Array.isArray(customer.landline_numbers)) {
    customer.landline_numbers.forEach((p, idx) => {
      addOption(p, `تلفن ثابت ${customer.landline_numbers && customer.landline_numbers.length > 1 ? idx + 1 : ''}`.trim(), 'landline');
    });
  }

  // Telegram phone
  if (customer.telegram_phone) {
    addOption(customer.telegram_phone, 'شماره تلگرام', 'telegram');
  }

  // Contacts sub-items if present
  if (Array.isArray(customer.contacts)) {
    customer.contacts.forEach((contact) => {
      if (['mobile', 'landline', 'whatsapp', 'telegram'].includes(contact.channel_type) && contact.value) {
        const contactLabel = contact.contact_name
          ? `${contact.contact_name} (${contact.contact_role || (contact.channel_type === 'landline' ? 'ثابت' : 'موبایل')})`
          : (contact.contact_role || (contact.channel_type === 'landline' ? 'تلفن ثابت' : 'موبایل'));
        addOption(contact.value, contactLabel, contact.channel_type);
      }
    });
  }

  return options;
}

export function formatTimeRemaining(deadlineIso?: string | null): {
  text: string;
  isExpired: boolean;
  hoursLeft: number;
  badgeClass: string;
} {
  if (!deadlineIso) {
    return { text: 'بدون مهلت', isExpired: false, hoursLeft: 9999, badgeClass: 'text-slate-500 bg-slate-100 border border-slate-200 dark:text-[#A7A7A7] dark:bg-[#282828] dark:border-transparent' };
  }

  const now = Date.now();
  const parsedDeadline = parseServerDate(deadlineIso);
  if (!parsedDeadline) {
    return { text: 'بدون مهلت', isExpired: false, hoursLeft: 9999, badgeClass: 'text-slate-500 bg-slate-100 border border-slate-200 dark:text-[#A7A7A7] dark:bg-[#282828] dark:border-transparent' };
  }
  const deadline = parsedDeadline.getTime();
  const diff = deadline - now;

  if (diff <= 0) {
    return {
      text: 'مهلت منقضی شده!',
      isExpired: true,
      hoursLeft: 0,
      badgeClass: 'text-rose-700 bg-rose-50 border border-rose-200 dark:text-[#E22134] dark:bg-[#E22134]/15 dark:border-[#E22134]/30 animate-pulse font-bold',
    };
  }

  const days = Math.floor(diff / (1000 * 60 * 60 * 24));
  const hours = Math.floor((diff % (1000 * 60 * 60 * 24)) / (1000 * 60 * 60));

  if (days > 2) {
    return {
      text: `${toPersianDigits(days)} روز باقی‌مانده`,
      isExpired: false,
      hoursLeft: days * 24 + hours,
      badgeClass: 'text-emerald-700 bg-emerald-50 border border-emerald-200 dark:text-[#1DB954] dark:bg-[#1DB954]/10 dark:border-[#1DB954]/20',
    };
  } else if (days >= 1) {
    return {
      text: `${toPersianDigits(days)} روز و ${toPersianDigits(hours)} ساعت`,
      isExpired: false,
      hoursLeft: days * 24 + hours,
      badgeClass: 'text-amber-700 bg-amber-50 border border-amber-200 dark:text-[#F59B23] dark:bg-[#F59B23]/10 dark:border-[#F59B23]/20',
    };
  } else {
    return {
      text: `${toPersianDigits(hours)} ساعت باقی‌مانده`,
      isExpired: false,
      hoursLeft: hours,
      badgeClass: 'text-amber-800 bg-amber-100 border border-amber-300 dark:text-[#F59B23] dark:bg-[#F59B23]/20 dark:border-[#F59B23]/40 font-bold',
    };
  }
}

export function formatFollowupRelativeBadge(followupIso?: string | null): {
  text: string;
  badgeClass: string;
  isToday: boolean;
  isOverdue: boolean;
  isTomorrow: boolean;
  daysDiff: number | null;
} {
  if (!followupIso) {
    return {
      text: 'بدون موعد پیگیری',
      badgeClass: 'text-slate-500 bg-slate-100 border border-slate-200 dark:text-[#A7A7A7] dark:bg-[#282828] dark:border-[#383838]',
      isToday: false,
      isOverdue: false,
      isTomorrow: false,
      daysDiff: null,
    };
  }

  const d = parseServerDate(followupIso);
  if (!d) {
    return {
      text: 'نامعتبر',
      badgeClass: 'text-slate-500 bg-slate-100 border border-slate-200 dark:text-[#A7A7A7] dark:bg-[#282828] dark:border-[#383838]',
      isToday: false,
      isOverdue: false,
      isTomorrow: false,
      daysDiff: null,
    };
  }

  const now = new Date();
  const nowParts = getTehranDateParts(now);
  const startToday = new Date(
    `${nowParts.year}-${String(nowParts.month).padStart(2, '0')}-${String(nowParts.day).padStart(2, '0')}T00:00:00+03:30`
  ).getTime();
  const endToday = startToday + 86400000 - 1;
  const targetTime = d.getTime();

  if (targetTime >= startToday && targetTime <= endToday) {
    const isPastToday = targetTime < now.getTime();
    if (isPastToday) {
      return {
        text: 'گذشته (امروز)',
        badgeClass: 'text-rose-700 bg-rose-50 border border-rose-300 dark:text-[#E22134] dark:bg-[#E22134]/15 dark:border-[#E22134]/40 font-bold',
        isToday: true,
        isOverdue: true,
        isTomorrow: false,
        daysDiff: 0,
      };
    }

    const diffMs = targetTime - now.getTime();
    const diffHours = Math.floor(diffMs / 3600000);
    const diffMins = Math.floor((diffMs % 3600000) / 60000);
    let timeLabel = '';
    if (diffHours > 0) {
      timeLabel = `${toPersianDigits(diffHours)} ساعت دیگر`;
    } else if (diffMins > 0) {
      timeLabel = `${toPersianDigits(diffMins)} دقیقه دیگر`;
    } else {
      timeLabel = 'هم‌اکنون';
    }

    return {
      text: `امروز (${timeLabel})`,
      badgeClass: 'text-emerald-700 bg-emerald-50 border border-emerald-300 dark:text-[#1DB954] dark:bg-[#1DB954]/20 dark:border-[#1DB954]/50 font-bold animate-pulse',
      isToday: true,
      isOverdue: false,
      isTomorrow: false,
      daysDiff: 0,
    };
  }

  const startTomorrow = startToday + 86400000;
  const endTomorrow = startTomorrow + 86400000 - 1;
  if (targetTime >= startTomorrow && targetTime <= endTomorrow) {
    return {
      text: 'فردا',
      badgeClass: 'text-amber-700 bg-amber-50 border border-amber-300 dark:text-[#F59B23] dark:bg-[#F59B23]/20 dark:border-[#F59B23]/50 font-bold',
      isToday: false,
      isOverdue: false,
      isTomorrow: true,
      daysDiff: 1,
    };
  }

  if (targetTime < startToday) {
    const daysPast = Math.max(1, Math.floor((startToday - targetTime) / 86400000));
    return {
      text: daysPast === 1 ? 'دیروز (گذشته)' : `${toPersianDigits(daysPast)} روز گذشته`,
      badgeClass: 'text-rose-700 bg-rose-50 border border-rose-200 dark:text-[#E22134] dark:bg-[#E22134]/15 dark:border-[#E22134]/30 font-semibold',
      isToday: false,
      isOverdue: true,
      isTomorrow: false,
      daysDiff: -daysPast,
    };
  }

  const daysAhead = Math.floor((targetTime - startToday) / 86400000);
  return {
    text: `${toPersianDigits(daysAhead)} روز دیگر`,
    badgeClass: 'text-blue-700 bg-blue-50 border border-blue-200 dark:text-sky-400 dark:bg-sky-950/40 dark:border-sky-800/60 font-medium',
    isToday: false,
    isOverdue: false,
    isTomorrow: false,
    daysDiff: daysAhead,
  };
}

export function formatPersianDate(isoString?: string | null): string {
  if (!isoString) return '-';
  try {
    const d = parseServerDate(isoString);
    if (!d) return isoString;
    return cachedPersianDateFormatter.format(d);
  } catch (e) {
    return isoString;
  }
}

export function formatPersianDateTime(isoString: string): string {
  if (!isoString) return '-';
  try {
    const d = parseServerDate(isoString);
    if (!d) return isoString;
    return cachedPersianDateTimeFormatter.format(d);
  } catch (e) {
    return isoString;
  }
}

export function getStatusTheme(status: NegotiationStatus | string): {
  color: string;
  bg: string;
  dot: string;
} {
  switch (status) {
    case 'قرارداد / فاکتور':
    case 'قرارداد':
      return { color: 'text-emerald-700 dark:text-[#1DB954]', bg: 'bg-emerald-50 border-emerald-200 dark:bg-[#1DB954]/10 dark:border-[#1DB954]/30', dot: 'bg-emerald-500 dark:bg-[#1DB954]' };
    case 'پیش نویس قرارداد':
    case 'پیگیری قرارداد':
      return { color: 'text-emerald-700 dark:text-[#1ED760]', bg: 'bg-emerald-50 border-emerald-200 dark:bg-[#1ED760]/10 dark:border-[#1ED760]/30', dot: 'bg-emerald-500 dark:bg-[#1ED760]' };
    case 'پیگیری قبل از انقضا':
      return { color: 'text-amber-700 dark:text-[#F59B23]', bg: 'bg-amber-50 border-amber-200 dark:bg-[#F59B23]/10 dark:border-[#F59B23]/30', dot: 'bg-amber-500 dark:bg-[#F59B23]' };
    case 'پیگیری بلند مدت':
      return { color: 'text-slate-600 dark:text-[#B3B3B3]', bg: 'bg-slate-100 border-slate-200 dark:bg-[#282828] dark:border-[#333333]', dot: 'bg-slate-400 dark:bg-[#B3B3B3]' };
    case 'نمیخواد':
    case 'پاسخ نمیدهد':
      return { color: 'text-rose-700 dark:text-[#E22134]', bg: 'bg-rose-50 border-rose-200 dark:bg-[#E22134]/10 dark:border-[#E22134]/30', dot: 'bg-rose-500 dark:bg-[#E22134]' };
    case 'لیست سیاه':
      return { color: 'text-rose-800 dark:text-red-400', bg: 'bg-rose-100 border-rose-300 dark:bg-red-950/40 dark:border-red-800', dot: 'bg-rose-600 dark:bg-red-500' };
    case 'تماس برقرار نشده':
    default:
      return { color: 'text-slate-600 dark:text-[#A7A7A7]', bg: 'bg-slate-100 border-slate-200 dark:bg-[#282828] dark:border-[#333333]', dot: 'bg-slate-400 dark:bg-[#535353]' };
  }
}

export function getStatusBadgeClass(status?: string | null): string {
  const theme = getStatusTheme(status || '');
  return `${theme.color} ${theme.bg} border`;
}

export function formatToman(amount?: number | string | null): string {
  if (amount === undefined || amount === null || amount === '') return '';
  const num = typeof amount === 'string' ? parseFloat(amount.replace(/,/g, '')) : amount;
  if (isNaN(num)) return '';
  const formatted = num.toLocaleString('fa-IR');
  return `${formatted} تومان`;
}

export function formatStatusLabel(status?: string | null): string {
  if (!status) return '';
  if (status === 'قرارداد' || status === 'قرارداد / فاکتور' || status === 'قرارداد/فاکتور') {
    return 'قرارداد / فاکتور';
  }
  return status;
}

export function normalizeLegacyStatus(rawStatus?: string | null): string {
  if (!rawStatus) return 'تماس برقرار نشده';
  const s = String(rawStatus).trim();
  if (
    s === 'اصلا تماس برقرار نشده' ||
    s === 'تماس نگرفته' ||
    s === 'تماس برقرار نشده' ||
    s === 'بدون تماس' ||
    s === 'اصلاً تماس برقرار نشده'
  ) {
    return 'تماس برقرار نشده';
  }
  if (s === 'پاسخ نمیدهد' || s === 'پاسخ نمی‌دهد' || s === 'پاسخ نداد' || s === 'جواب نمیدهد') {
    return 'پاسخ نمیدهد';
  }
  if (s === 'نمیخواد' || s === 'نمی‌خواهد' || s === 'عدم تمایل' || s === 'نمی خواهد') {
    return 'نمیخواد';
  }
  if (s === 'پیگیری قبل از انقضا' || s === 'پیگیری قبل از انقضاء') {
    return 'پیگیری قبل از انقضا';
  }
  if (s === 'پیگیری بلند مدت' || s === 'پیگیری بلندمدت') {
    return 'پیگیری بلند مدت';
  }
  if (s === 'پیگیری قرارداد') {
    return 'پیگیری قرارداد';
  }
  if (s === 'پیش نویس قرارداد' || s === 'پیش‌نویس قرارداد') {
    return 'پیش نویس قرارداد';
  }
  if (s === 'قرارداد' || s === 'قرارداد / فاکتور' || s === 'قرارداد/فاکتور' || s === 'فاکتور') {
    return 'قرارداد';
  }
  if (s === 'لیست سیاه') {
    return 'لیست سیاه';
  }
  if (s === 'ثبت شماره') {
    return 'ثبت شماره';
  }
  return s;
}

export const NEGOTIATION_STATUS_OPTIONS: { value: string; label: string }[] = [
  { value: 'تماس برقرار نشده', label: 'تماس برقرار نشده' },
  { value: 'پیگیری قبل از انقضا', label: 'پیگیری قبل از انقضا' },
  { value: 'پیش نویس قرارداد', label: 'پیش نویس قرارداد' },
  { value: 'پیگیری قرارداد', label: 'پیگیری قرارداد' },
  { value: 'قرارداد', label: 'قرارداد / فاکتور' },
  { value: 'پاسخ نمیدهد', label: 'پاسخ نمیدهد' },
  { value: 'نمیخواد', label: 'نمیخواد' },
  { value: 'پیگیری بلند مدت', label: 'پیگیری بلند مدت' },
  { value: 'لیست سیاه', label: 'لیست سیاه' },
];

export function getLeadStatusTheme(status: LeadStatus): { color: string; bg: string } {
  switch (status) {
    case 'تبدیل شده به مشتری':
      return { color: 'text-emerald-700 dark:text-[#1DB954]', bg: 'bg-emerald-50 border border-emerald-200 dark:bg-[#1DB954]/10 dark:border-[#1DB954]/30' };
    case 'در حال بررسی':
      return { color: 'text-amber-700 dark:text-[#F59B23]', bg: 'bg-amber-50 border border-amber-200 dark:bg-[#F59B23]/10 dark:border-[#F59B23]/30' };
    case 'تماس نگرفته':
      return { color: 'text-slate-600 dark:text-[#B3B3B3]', bg: 'bg-slate-100 border border-slate-200 dark:bg-[#282828] dark:border-[#333333]' };
    case 'پاسخ نداد':
    case 'شماره نامعتبر':
    default:
      return { color: 'text-rose-700 dark:text-[#E22134]', bg: 'bg-rose-50 border border-rose-200 dark:bg-[#E22134]/10 dark:border-[#E22134]/30' };
  }
}

export function normalizePersianText(str?: string | null): string {
  if (!str) return '';
  return String(str)
    .replace(/[\u200B-\u200D\uFEFF]/g, '')
    .replace(/ي/g, 'ی')
    .replace(/ك/g, 'ک')
    .replace(/ة/g, 'ه')
    .replace(/ؤ/g, 'و')
    .replace(/إ|أ|آ/g, 'ا')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();
}

export function matchesCustomerSearch(c: any, searchStr?: string | null): boolean {
  if (!c) return false;
  if (!searchStr || !searchStr.trim()) return true;
  const raw = searchStr.trim().toLowerCase();
  const normRaw = normalizePersianText(raw);
  const normRawNoSpace = normRaw.replace(/\s+/g, '');

  const persianDigits = '۰۱۲۳۴۵۶۷۸۹';
  const arabicDigits = '٠١٢٣٤٥٦٧٨٩';
  const digitsOnly = raw
    .replace(/[۰-۹]/g, (w) => persianDigits.indexOf(w).toString())
    .replace(/[٠-٩]/g, (w) => arabicDigits.indexOf(w).toString())
    .replace(/[^\d]/g, '');

  const matchesTextField = (val?: string | null): boolean => {
    if (!val) return false;
    const str = String(val);
    if (str.toLowerCase().includes(raw)) return true;
    const normVal = normalizePersianText(str);
    if (normRaw && normVal.includes(normRaw)) return true;
    if (normRawNoSpace.length >= 3 && normVal.replace(/\s+/g, '').includes(normRawNoSpace)) return true;
    return false;
  };

  // 1. Text match in primary fields
  if (
    matchesTextField(c.company_name) ||
    matchesTextField(c.manager_name) ||
    matchesTextField(c.negotiator_name) ||
    matchesTextField(c.city) ||
    matchesTextField(c.province) ||
    matchesTextField(c.business_type) ||
    matchesTextField(c.assigned_marketer_name)
  ) {
    return true;
  }

  // 2. Phone / Contact number helper
  const isMatchVal = (val: any): boolean => {
    if (!val) return false;
    const sVal = String(val).trim().toLowerCase();
    if (!sVal) return false;

    if (sVal.includes(raw)) return true;

    if (digitsOnly.length >= 3) {
      const cleanPhoneDigits = sVal.replace(/[^\d]/g, '');
      if (cleanPhoneDigits.includes(digitsOnly)) return true;

      const pNoZero = cleanPhoneDigits.replace(/^(0|98|\+98)/, '');
      const sNoZero = digitsOnly.replace(/^(0|98|\+98)/, '');
      if (pNoZero && sNoZero && pNoZero.includes(sNoZero)) return true;
    }

    return false;
  };

  const phoneLists = [
    ...(Array.isArray(c.mobile_numbers) ? c.mobile_numbers : [c.mobile_numbers]),
    ...(Array.isArray(c.landline_numbers) ? c.landline_numbers : [c.landline_numbers]),
    ...(Array.isArray(c.manager_phones) ? c.manager_phones : [c.manager_phones]),
    ...(Array.isArray(c.negotiator_phones) ? c.negotiator_phones : [c.negotiator_phones]),
    c.telegram_phone,
    ...(Array.isArray(c.telegram_ids) ? c.telegram_ids : [c.telegram_ids]),
    ...(Array.isArray(c.instagram_ids) ? c.instagram_ids : [c.instagram_ids]),
    ...(Array.isArray(c.emails) ? c.emails : [c.emails]),
  ];

  if (phoneLists.some(isMatchVal)) return true;

  if (Array.isArray(c.contacts)) {
    for (const ct of c.contacts) {
      if (ct && (isMatchVal(ct.value) || isMatchVal(ct.normalized_value) || isMatchVal(ct.contact_name))) {
        return true;
      }
    }
  }

  return false;
}

export function matchPersonnelToCustomer(
  customer: { assigned_marketer_id?: string | null; assigned_marketer_name?: string | null },
  personnel?: { id?: string | null; user_id?: string | null; username?: string | null; name?: string | null } | null,
  user?: { id?: string | null; username?: string | null; name?: string | null } | null
): boolean {
  if (!customer) return false;
  const custId = String(customer.assigned_marketer_id || '').trim().toLowerCase();
  const custNameNorm = normalizePersianText(customer.assigned_marketer_name);

  // Candidate IDs for this marketer
  const candidateIds = new Set<string>();
  if (personnel?.id) {
    const pId = String(personnel.id).trim().toLowerCase();
    candidateIds.add(pId);
    candidateIds.add(pId.replace(/^p-/, ''));
    if (!pId.startsWith('p-')) candidateIds.add(`p-${pId}`);
  }
  if (personnel?.user_id) candidateIds.add(String(personnel.user_id).trim().toLowerCase());
  if (personnel?.username) candidateIds.add(String(personnel.username).trim().toLowerCase());
  if (user?.id) candidateIds.add(String(user.id).trim().toLowerCase());
  if (user?.username) candidateIds.add(String(user.username).trim().toLowerCase());

  if (custId && candidateIds.has(custId)) return true;
  if (custId && candidateIds.has(custId.replace(/^p-/, ''))) return true;

  // Candidate Names
  const pNameNorm = normalizePersianText(personnel?.name);
  const uNameNorm = normalizePersianText(user?.name);

  if (custNameNorm && pNameNorm && (custNameNorm === pNameNorm || custNameNorm.includes(pNameNorm) || pNameNorm.includes(custNameNorm))) {
    return true;
  }
  if (custNameNorm && uNameNorm && (custNameNorm === uNameNorm || custNameNorm.includes(uNameNorm) || uNameNorm.includes(custNameNorm))) {
    return true;
  }

  return false;
}

export function isPersonnelNeverExpiring(
  personnel?: { never_expire_customers?: any; permissions?: { never_expire_customers?: any } | null } | null
): boolean {
  if (!personnel) return false;
  const topVal = personnel.never_expire_customers;
  if (topVal === true || topVal === 1 || topVal === 'true') return true;
  if (topVal === false || topVal === 0 || topVal === 'false') return false;
  const permVal = personnel.permissions?.never_expire_customers;
  return permVal === true || permVal === 1 || permVal === 'true';
}

export function isCustomerNeverExpiring(
  customer?: {
    never_expires?: boolean;
    assigned_marketer_id?: string | null;
    assigned_marketer_name?: string | null;
  } | null,
  personnelList?: Array<{
    id?: string | null;
    user_id?: string | null;
    username?: string | null;
    name?: string | null;
    never_expire_customers?: any;
    permissions?: { never_expire_customers?: any } | null;
  }>,
  currentPersonnel?: {
    id?: string | null;
    user_id?: string | null;
    username?: string | null;
    name?: string | null;
    never_expire_customers?: any;
    permissions?: { never_expire_customers?: any } | null;
  } | null
): boolean {
  if (!customer) return false;
  if (customer.never_expires === true) return true;
  if (
    currentPersonnel &&
    isPersonnelNeverExpiring(currentPersonnel) &&
    matchPersonnelToCustomer(customer, currentPersonnel)
  ) {
    return true;
  }
  if (Array.isArray(personnelList) && personnelList.length > 0) {
    const matched = personnelList.find(
      (p) => isPersonnelNeverExpiring(p) && matchPersonnelToCustomer(customer, p)
    );
    if (matched) return true;
  }
  return false;
}

export function matchPersonnelToReport(
  report: { negotiator_name?: string | null; created_by?: string | null },
  personnel?: { id?: string | null; user_id?: string | null; username?: string | null; name?: string | null } | null,
  user?: { id?: string | null; username?: string | null; name?: string | null } | null
): boolean {
  if (!report) return false;
  const createdBy = String(report.created_by || '').trim().toLowerCase();
  const negNameNorm = normalizePersianText(report.negotiator_name);
  const createdByNorm = normalizePersianText(report.created_by);

  const candidateIds = new Set<string>();
  if (personnel?.id) {
    const pId = String(personnel.id).trim().toLowerCase();
    candidateIds.add(pId);
    candidateIds.add(pId.replace(/^p-/, ''));
    if (!pId.startsWith('p-')) candidateIds.add(`p-${pId}`);
  }
  if (personnel?.user_id) candidateIds.add(String(personnel.user_id).trim().toLowerCase());
  if (personnel?.username) candidateIds.add(String(personnel.username).trim().toLowerCase());
  if (user?.id) candidateIds.add(String(user.id).trim().toLowerCase());
  if (user?.username) candidateIds.add(String(user.username).trim().toLowerCase());

  if (createdBy && candidateIds.has(createdBy)) return true;
  if (createdBy && candidateIds.has(createdBy.replace(/^p-/, ''))) return true;

  const pNameNorm = normalizePersianText(personnel?.name);
  const uNameNorm = normalizePersianText(user?.name);

  if (pNameNorm && (negNameNorm === pNameNorm || negNameNorm.includes(pNameNorm) || pNameNorm.includes(negNameNorm))) {
    return true;
  }
  if (uNameNorm && (negNameNorm === uNameNorm || negNameNorm.includes(uNameNorm) || uNameNorm.includes(negNameNorm))) {
    return true;
  }
  if (pNameNorm && (createdByNorm === pNameNorm || createdByNorm.includes(pNameNorm) || pNameNorm.includes(createdByNorm))) {
    return true;
  }
  if (uNameNorm && (createdByNorm === uNameNorm || createdByNorm.includes(uNameNorm) || uNameNorm.includes(createdByNorm))) {
    return true;
  }

  return false;
}

function getStoredToken(): string {
  try {
    const saved = localStorage.getItem('crm_auth_session');
    if (saved) {
      const parsed = JSON.parse(saved);
      return parsed.access_token || '';
    }
  } catch {}
  return '';
}

export function getAvatarUrl(avatar?: any, fallbackName: string = ''): string {
  if (!avatar) return '';

  let raw: string = '';
  if (typeof avatar === 'object' && avatar !== null) {
    raw = avatar.id || avatar.filename_disk || avatar.filename_download || avatar.url || avatar.profile_image || (typeof avatar.avatar === 'string' ? avatar.avatar : '');
  } else if (typeof avatar === 'string') {
    raw = avatar.trim();
  }

  if (!raw) return '';

  // Trim wrapping quotes
  raw = raw.replace(/^["']+|["']+$/g, '').trim();
  if (!raw) return '';

  // Base64 data URLs
  if (raw.startsWith('data:')) return raw;

  // Remove any access_token query param if present
  raw = raw.replace(/([?&])access_token=[^&]+(&|$)/, '$1').replace(/[?&]$/, '');

  let cleanId = raw;
  const match = raw.match(/\/assets\/([a-zA-Z0-9\-_.]+)/);
  if (match && match[1]) {
    cleanId = match[1];
  } else if (cleanId.startsWith('https://api.alphadesk.ir/assets/')) {
    cleanId = cleanId.replace('https://api.alphadesk.ir/assets/', '');
  } else if (cleanId.startsWith('http://api.alphadesk.ir/assets/')) {
    cleanId = cleanId.replace('http://api.alphadesk.ir/assets/', '');
  } else if (cleanId.startsWith('/assets/')) {
    cleanId = cleanId.replace('/assets/', '');
  } else if (cleanId.startsWith('/api/assets/')) {
    cleanId = cleanId.replace('/api/assets/', '');
  }

  cleanId = cleanId.split('?')[0].split('#')[0];

  // External non-Directus URLs
  if ((cleanId.startsWith('http://') || cleanId.startsWith('https://')) && !cleanId.includes('alphadesk.ir')) {
    return cleanId;
  }

  // Relative paths starting with slash
  if (cleanId.startsWith('/') && !cleanId.startsWith('/api/assets/')) {
    return cleanId;
  }

  // Route through BFF proxy /api/assets/:id
  if (cleanId) {
    return `/api/assets/${cleanId}`;
  }

  return '';
}

/**
 * Resolves avatar URL from any user or personnel object.
 */
export function resolveUserAvatar(user?: any, personnel?: any): string {
  if (!user && !personnel) return '';
  const candidate =
    personnel?.profile_image ||
    user?.profile_image ||
    currentUserAvatarCandidate(user) ||
    personnel?.avatar ||
    user?.avatar ||
    (typeof user === 'string' ? user : '') ||
    '';
  return getAvatarUrl(candidate, user?.name || personnel?.name || '') || '';
}

function currentUserAvatarCandidate(user?: any): string {
  if (!user) return '';
  if (typeof user === 'string') return user;
  return user.profile_image || user.avatar || '';
}

/**
 * Compresses an image File using HTML Canvas and returns a lightweight Base64 Data URL.
 * Automatically resizes image to maximum dimension (default 600px) and compresses to WebP/JPEG.
 */
export async function compressImage(
  file: File,
  maxDimension: number = 600,
  quality: number = 0.82
): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('خطا در خواندن فایل تصویر'));
    reader.onload = (readerEvent) => {
      const img = new Image();
      img.onerror = () => reject(new Error('فایل انتخاب‌شده یک تصویر معتبر نمی‌باشد.'));
      img.onload = () => {
        let width = img.width;
        let height = img.height;

        if (width > maxDimension || height > maxDimension) {
          if (width > height) {
            height = Math.round((height * maxDimension) / width);
            width = maxDimension;
          } else {
            width = Math.round((width * maxDimension) / height);
            height = maxDimension;
          }
        }

        const canvas = document.createElement('canvas');
        canvas.width = width;
        canvas.height = height;

        const ctx = canvas.getContext('2d');
        if (!ctx) {
          resolve(readerEvent.target?.result as string);
          return;
        }

        // Draw image with smooth bicubic scaling
        ctx.imageSmoothingEnabled = true;
        ctx.imageSmoothingQuality = 'high';
        ctx.drawImage(img, 0, 0, width, height);

        // Try webp first, fall back to jpeg
        let mimeType = 'image/webp';
        if (file.type === 'image/png' || file.type === 'image/jpeg') {
          mimeType = 'image/jpeg';
        }

        try {
          const dataUrl = canvas.toDataURL(mimeType, quality);
          resolve(dataUrl);
        } catch {
          const fallbackDataUrl = canvas.toDataURL('image/jpeg', quality);
          resolve(fallbackDataUrl);
        }
      };
      img.src = readerEvent.target?.result as string;
    };
    reader.readAsDataURL(file);
  });
}

export function isTenantIdMatch(
  a?: string | number | null,
  b?: string | number | null,
  slug?: string | null
): boolean {
  if (a === undefined || a === null || b === undefined || b === null) return false;
  const sA = String(a).trim();
  const sB = String(b).trim();
  if (!sA || !sB) return false;
  if (sA === sB) return true;
  if (slug && (sA === String(slug).trim() || sB === String(slug).trim())) return true;
  if ((sA === 'default' || sA === '1') && (sB === 'default' || sB === '1')) return true;
  return false;
}

export function isSuperAdminUser(
  currentPersonnel?: {
    id?: string | null;
    role?: string | null;
    email?: string | null;
    username?: string | null;
    is_super_admin?: boolean;
  } | null,
  currentUser?: {
    id?: string | null;
    email?: string | null;
    username?: string | null;
    app_role?: string | null;
    is_super_admin?: boolean;
  } | null
): boolean {
  if (currentPersonnel?.is_super_admin === true || currentUser?.is_super_admin === true) {
    return true;
  }
  if (
    String(currentPersonnel?.role || '').toLowerCase() === 'super_admin' ||
    String(currentUser?.app_role || '').toLowerCase() === 'super_admin'
  ) {
    return true;
  }
  const email = String(currentPersonnel?.email || currentUser?.email || '').toLowerCase().trim();
  const username = String(currentPersonnel?.username || currentUser?.username || '').toLowerCase().trim();
  const pid = String(currentPersonnel?.id || currentUser?.id || '').trim();
  if (email.includes('kiani') || username === 'kiani' || pid === 'p-1') {
    return true;
  }
  return false;
}

export function isSystemAdminUser(
  currentPersonnel?: {
    id?: string | null;
    role?: string | null;
    email?: string | null;
    username?: string | null;
    is_super_admin?: boolean;
    is_tenant_owner?: boolean;
  } | null,
  currentUser?: {
    id?: string | null;
    email?: string | null;
    username?: string | null;
    is_admin?: boolean;
    is_super_admin?: boolean;
    is_tenant_owner?: boolean;
    app_role?: string | null;
  } | null
): boolean {
  if (isSuperAdminUser(currentPersonnel, currentUser)) {
    return true;
  }
  if (currentPersonnel) {
    return currentPersonnel.role === 'admin' || currentPersonnel.is_tenant_owner === true;
  }
  if (currentUser?.app_role) {
    return currentUser.app_role === 'admin' || currentUser.is_tenant_owner === true;
  }
  return Boolean(currentUser?.is_admin);
}

export function getUserAllowedTenants(
  currentPersonnel: any | null,
  currentUser: any | null,
  tenants: any[] = []
): any[] {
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

  // ONLY platform-wide super admins can view and switch across all organizations
  if (isSuperAdminUser(currentPersonnel, currentUser)) {
    return effectiveTenants;
  }

  // Regular organization admins & staff can ONLY see organizations they are a member of
  const rawAllowedIds: string[] = [];
  const pushId = (v: any) => {
    if (v === undefined || v === null) return;
    const s = String(v).trim();
    if (!s || s === 'all') return;
    if (!rawAllowedIds.includes(s)) rawAllowedIds.push(s);
  };

  if (Array.isArray(currentUser?.allowed_tenant_ids)) {
    currentUser.allowed_tenant_ids.forEach(pushId);
  }
  if (Array.isArray(currentPersonnel?.allowed_tenant_ids)) {
    currentPersonnel.allowed_tenant_ids.forEach(pushId);
  }
  if (Array.isArray(currentPersonnel?.permissions?.allowed_tenant_ids)) {
    currentPersonnel.permissions.allowed_tenant_ids.forEach(pushId);
  }
  if (currentPersonnel?.tenant_id) {
    pushId(currentPersonnel.tenant_id);
  }
  if (currentUser?.tenant_id) {
    pushId(currentUser.tenant_id);
  }

  if (rawAllowedIds.length > 0) {
    const matchedList = effectiveTenants.filter((t) =>
      rawAllowedIds.some((aid) => isTenantIdMatch(t.id, aid, t.slug))
    );
    if (matchedList.length > 0) {
      return matchedList;
    }
    return [
      {
        id: rawAllowedIds[0],
        name: currentPersonnel?.tenant_name || 'سازمان شما',
        slug: '',
        status: 'active',
        date_created: '',
      },
    ];
  }

  return [effectiveTenants[0]];
}

const CP1252_REVERSE_MAP: Record<number, number> = {
  0x20AC: 0x80, 0x201A: 0x82, 0x0192: 0x83, 0x201E: 0x84, 0x2026: 0x85, 0x2020: 0x86,
  0x2021: 0x87, 0x02C6: 0x88, 0x2030: 0x89, 0x0160: 0x8A, 0x2039: 0x8B, 0x0152: 0x8C,
  0x017D: 0x8E, 0x2018: 0x91, 0x2019: 0x92, 0x201C: 0x93, 0x201D: 0x94, 0x2022: 0x95,
  0x2013: 0x96, 0x2014: 0x97, 0x02DC: 0x98, 0x2122: 0x99, 0x0161: 0x9A, 0x203A: 0x9B,
  0x0153: 0x9C, 0x017E: 0x9E, 0x0178: 0x9F,
};

/**
 * Automatically detects and repairs UTF-8 text mistakenly decoded as Windows-1252/ISO-8859-1 (Mojibake)
 * e.g., "Ù¾ÙˆØ± Ø§Ø³Ù…Ø§Ø¹ÛŒÙ„" -> "پور اسماعیل"
 */
export function fixMojibake(str?: string | null): string {
  if (!str || typeof str !== 'string') return '';
  // Check if string contains byte artifacts from UTF-8 Persian/Arabic characters (0xD8..0xDF -> Ø, Ù, Û, Ú, etc.)
  if (/[ØÙÛÚ]/.test(str)) {
    try {
      const bytes = new Uint8Array(
        [...str].map((ch) => {
          const code = ch.charCodeAt(0);
          return CP1252_REVERSE_MAP[code] || (code <= 0xFF ? code : 0x3F);
        })
      );
      const decoded = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
      if (decoded && !/[\uFFFD]/.test(decoded)) {
        return decoded;
      }
    } catch {
      // Return original if decoding fails
    }
  }
  return str;
}

/**
 * Formats any date value (Excel serial number like 45882.719, ISO date string, Jalali date string)
 * into a clean Persian date-time string (e.g. "۲۲ مرداد ۱۴۰۴، ۱۷:۱۶").
 */
export function formatDisplayDate(dateVal?: any): string {
  if (dateVal === undefined || dateVal === null || dateVal === '') return '-';

  // 1. If numeric or string Excel serial date number (e.g. 45882.71944444445)
  const num = typeof dateVal === 'number' ? dateVal : Number(String(dateVal).trim());
  if (!isNaN(num) && num > 20000 && num < 60000) {
    try {
      const ms = Math.round((num - 25569) * 86400 * 1000);
      const d = new Date(ms);
      if (!isNaN(d.getTime())) {
        return formatPersianDateTime(d.toISOString());
      }
    } catch {}
  }

  const str = String(dateVal).trim();

  // 2. Already Jalali date string like 1403/05/22 17:16 or 1404-05-22
  if (/^1[34]\d\d[\/\-]\d{1,2}[\/\-]\d{1,2}/.test(str)) {
    return toPersianDigits(str);
  }

  // 3. ISO or standard JS Date string
  const d = parseServerDate(str);
  if (d) {
    return formatPersianDateTime(d.toISOString());
  }

  return toPersianDigits(str);
}

/**
 * Formats any date value into a clean Persian date string without time (e.g. "۱۴۰۴/۰۵/۲۲").
 */
export function formatDisplayDateOnly(dateVal?: any): string {
  if (dateVal === undefined || dateVal === null || dateVal === '') return 'ثبت نشده';

  const str = String(dateVal).trim();
  if (!str) return 'ثبت نشده';

  const num = typeof dateVal === 'number' ? dateVal : Number(str);
  if (!isNaN(num) && num > 20000 && num < 60000) {
    try {
      const ms = Math.round((num - 25569) * 86400 * 1000);
      const d = new Date(ms);
      if (!isNaN(d.getTime())) {
        const j = gregorianIsoToJalali(d.toISOString());
        return j ? toPersianDigits(j) : '-';
      }
    } catch {}
  }

  if (/^1[34]\d\d[\/\-]\d{1,2}[\/\-]\d{1,2}/.test(str)) {
    const dateOnlyPart = str.split(/\s+/)[0];
    return toPersianDigits(dateOnlyPart);
  }

  const d = parseServerDate(str);
  if (d) {
    const j = gregorianIsoToJalali(d.toISOString());
    return j ? toPersianDigits(j) : formatPersianDate(d.toISOString());
  }

  return toPersianDigits(str.split(/\s+/)[0]);
}

/**
 * Normalizes any date value (Excel serial date number e.g. 45882.719, Jalali date, or date string)
 * into a standard ISO 8601 UTC dateTime string (e.g. "2025-08-13T17:16:00.000Z") for Directus.
 */
export function normalizeToIsoDateTime(dateVal?: any): string | null {
  if (dateVal === undefined || dateVal === null || dateVal === '') return null;

  const num = typeof dateVal === 'number' ? dateVal : Number(String(dateVal).trim());
  if (!isNaN(num) && num > 20000 && num < 60000) {
    try {
      const ms = Math.round((num - 25569) * 86400 * 1000);
      const d = new Date(ms);
      if (!isNaN(d.getTime())) {
        return d.toISOString();
      }
    } catch {}
  }

  const str = String(dateVal).trim();

  if (/^1[34]\d\d[\/\-]/.test(str)) {
    try {
      const parts = str.split(/\s+/);
      const datePart = parts[0];
      const rawTimePart = parts[1] || '00:00:00';
      const timePart = /^\d{1,2}:\d{2}$/.test(rawTimePart) ? `${rawTimePart}:00` : rawTimePart;
      const [jy, jm, jd] = datePart.split(/[\/\-]/).map((p) => parseInt(p, 10));
      if (!isNaN(jy) && !isNaN(jm) && !isNaN(jd)) {
        const g = jalaliToGregorian(jy, jm, jd);
        const isoStr = `${g.gy}-${String(g.gm).padStart(2, '0')}-${String(g.gd).padStart(2, '0')}T${timePart}+03:30`;
        const d = new Date(isoStr);
        if (!isNaN(d.getTime())) return d.toISOString();
      }
    } catch {}
  }

  const d = parseServerDate(str);
  if (d) {
    return d.toISOString();
  }

  return null;
}

export function isPersonnelActive(
  p?: { status?: string | null; active?: boolean | number | string | null } | null
): boolean {
  if (!p) return false;
  if (p.active === false || p.active === 0 || p.active === 'false' || p.active === '0') {
    return false;
  }
  const st = String(p.status || '').trim().toLowerCase();
  if (
    st === 'inactive' ||
    st === 'suspended' ||
    st === 'disabled' ||
    st === 'archived' ||
    st === 'غیرفعال'
  ) {
    return false;
  }
  return true;
}

/**
 * Converts Persian (۰-۹) and Arabic (٠-٩) digits to ASCII English digits (0-9).
 */
export function toEnglishDigits(val?: string | number | null): string {
  if (val === undefined || val === null) return '';
  return String(val)
    .replace(/[۰-۹]/g, (d) => String('۰۱۲۳۴۵۶۷۸۹'.indexOf(d)))
    .replace(/[٠-٩]/g, (d) => String('٠١٢٣٤٥٦٧٨٩'.indexOf(d)));
}

/**
 * Strips all non-digit characters after normalizing Persian/Arabic digits.
 */
export function sanitizeDigits(val?: string | number | null): string {
  return toEnglishDigits(val).replace(/[^0-9]/g, '');
}

/**
 * Sanitizes decimal numeric strings (e.g. commission percentages like 7.5).
 */
export function sanitizeDecimal(val?: string | number | null): string {
  const normalized = toEnglishDigits(val).replace(/٫/g, '.').replace(/[^0-9.]/g, '');
  const parts = normalized.split('.');
  if (parts.length <= 1) return normalized;
  return `${parts[0]}.${parts.slice(1).join('')}`;
}

/**
 * Formats a numeric currency value with 3-digit comma separators (e.g. 1500000 -> "1,500,000").
 * Returns empty string when no digits exist.
 */
export function formatMoneyInput(val?: string | number | null): string {
  const rawDigits = sanitizeDigits(val);
  if (!rawDigits) return '';
  const stripped = rawDigits.replace(/^0+(?=\d)/, '');
  return stripped.replace(/\B(?=(\d{3})+(?!\d))/g, ',');
}

/**
 * Parses a formatted or raw numeric currency value into a safe non-negative integer.
 */
export function parseMoneyInput(val?: string | number | null): number {
  const rawDigits = sanitizeDigits(val);
  if (!rawDigits) return 0;
  const num = Number(rawDigits);
  return Number.isFinite(num) ? num : 0;
}

/**
 * Focus handler for numeric/money inputs:
 * - If current value is a zero default ("0" or "0.0") and onClear is provided, clears it immediately.
 * - Otherwise selects the full text so typing immediately replaces any prefilled default without manual Backspace.
 */
export function handleNumericFocus(
  e: React.FocusEvent<HTMLInputElement>,
  onClear?: () => void
): void {
  const target = e.currentTarget;
  const clean = toEnglishDigits(target.value).replace(/,/g, '').trim();
  if ((clean === '0' || clean === '0.0' || clean === '0.00') && onClear) {
    onClear();
    return;
  }
  if (target.value) {
    try {
      target.select();
    } catch {}
  }
}

/**
 * Computes inclusive calendar days between two ISO/date strings (YYYY-MM-DD or full ISO).
 * Returns 0 if end date is earlier than start date or dates are invalid.
 */
export function computeInclusiveLeaveDays(
  startDate?: string | null,
  endDate?: string | null,
  storedDays?: number | null
): number {
  const parseDateOnlyUtc = (val?: string | null): number | null => {
    if (!val) return null;
    const raw = String(val).trim();
    const datePart = raw.split('T')[0].split(' ')[0];
    const match = datePart.match(/^(\d{4})-(\d{1,2})-(\d{1,2})$/);
    if (match) {
      const y = Number(match[1]);
      const m = Number(match[2]);
      const d = Number(match[3]);
      if (y && m >= 1 && m <= 12 && d >= 1 && d <= 31) {
        return Date.UTC(y, m - 1, d);
      }
    }
    const parsed = new Date(raw);
    if (!isNaN(parsed.getTime())) {
      return Date.UTC(parsed.getUTCFullYear(), parsed.getUTCMonth(), parsed.getUTCDate());
    }
    return null;
  };

  const startUtc = parseDateOnlyUtc(startDate);
  const effectiveEnd = endDate || startDate;
  const endUtc = parseDateOnlyUtc(effectiveEnd);

  if (startUtc !== null && endUtc !== null) {
    if (endUtc < startUtc) return 0;
    return Math.round((endUtc - startUtc) / 86400000) + 1;
  }

  if (typeof storedDays === 'number' && storedDays > 0) {
    return storedDays;
  }
  return startDate ? 1 : 0;
}

/**
 * Formats a 16-digit bank card number in 4-digit groups for clear display.
 */
export function formatCardNumber(card?: string | null): string {
  const digits = sanitizeDigits(card);
  if (!digits) return String(card || '').trim();
  return digits.replace(/(\d{4})(?=\d)/g, '$1-');
}

/**
 * Extracts and deduplicates a colleague's saved bank accounts from `bank_accounts`,
 * `permissions.bank_accounts`, and legacy `bank_card_number` / `iban` fields.
 */
export function getPersonnelBankAccounts(personnel?: Partial<Personnel> | null): PersonnelBankAccount[] {
  if (!personnel) return [];
  const rawList: any[] = Array.isArray(personnel.bank_accounts) && personnel.bank_accounts.length > 0
    ? personnel.bank_accounts
    : Array.isArray(personnel.permissions?.bank_accounts) && personnel.permissions.bank_accounts.length > 0
    ? personnel.permissions.bank_accounts
    : [];

  const result: PersonnelBankAccount[] = [];
  const seenKeys = new Set<string>();

  for (let i = 0; i < rawList.length; i++) {
    const item = rawList[i];
    if (!item || typeof item !== 'object') continue;
    const card = sanitizeDigits(item.card_number || item.bank_card_number || '').slice(0, 16);
    const iban = String(item.iban || '').trim().toUpperCase();
    const accountNum = sanitizeDigits(item.account_number || '');
    const bankName = String(item.bank_name || '').trim();
    if (!card && !iban && !accountNum) continue;

    const dedupeKey = `${card}|${iban}|${accountNum}`;
    if (seenKeys.has(dedupeKey)) continue;
    seenKeys.add(dedupeKey);

    result.push({
      id: String(item.id || `ba-${i + 1}`),
      bank_name: bankName || (result.length === 0 ? 'حساب اصلی' : `حساب ${toPersianDigits(result.length + 1)}`),
      card_number: card,
      iban,
      account_number: accountNum,
      is_default: Boolean(item.is_default) || result.length === 0,
    });
  }

  // Fallback to legacy single fields if not already included
  const legacyCard = sanitizeDigits(personnel.bank_card_number || '').slice(0, 16);
  const legacyIban = String(personnel.iban || '').trim().toUpperCase();
  if (result.length === 0 && (legacyCard || legacyIban)) {
    result.push({
      id: 'primary',
      bank_name: 'حساب اصلی',
      card_number: legacyCard,
      iban: legacyIban,
      account_number: '',
      is_default: true,
    });
  }

  return result;
}



