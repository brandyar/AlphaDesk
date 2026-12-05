import dotenv from 'dotenv';
import {
  Personnel,
  Customer,
  CustomerReport,
  ColdLead,
  AdministrativeReport,
  LeaveRequest,
  SalaryAdvanceRequest,
  CustomerContact,
  ProjectSettingsState,
  Tenant,
  TenantSettingsState,
  PersonnelSalaryConfig,
  PayrollSlip,
  PayrollAdjustment,
  TenantMembership,
  SubscriptionPlan,
  SubscriptionRecord,
  DiscountCode,
  PaymentTransaction,
} from './types.ts';


dotenv.config();

export let directusUrl = (process.env.DIRECTUS_URL || 'https://api.alphadesk.ir').trim();
export let directusAdminToken = (process.env.DIRECTUS_ADMIN_TOKEN || '').trim();
export let latestAccessToken = '';

export function setLatestAccessToken(token?: string) {
  if (token && typeof token === 'string' && token.trim()) {
    latestAccessToken = token.trim();
  }
}

function resolvePort(): number {
  for (let i = 0; i < process.argv.length; i++) {
    const arg = process.argv[i];
    if (arg === '--port' && process.argv[i + 1]) {
      const val = parseInt(process.argv[i + 1], 10);
      if (!isNaN(val) && val > 0) return val;
    }
    if (arg.startsWith('--port=')) {
      const val = parseInt(arg.slice('--port='.length), 10);
      if (!isNaN(val) && val > 0) return val;
    }
  }

  if (process.env.NODE_ENV !== 'production') {
    const defaultAppPort = process.env.DEFAULT_APP_PORT
      ? parseInt(process.env.DEFAULT_APP_PORT.trim(), 10)
      : 3000;
    const envPort = process.env.PORT ? process.env.PORT.trim() : '';
    const nginxPort = process.env.NGINX_PORT ? process.env.NGINX_PORT.trim() : '';
    if (!envPort || (nginxPort && envPort === nginxPort)) {
      return !isNaN(defaultAppPort) && defaultAppPort > 0 ? defaultAppPort : 3000;
    }
  }

  const parsedPort = process.env.PORT ? parseInt(process.env.PORT.trim(), 10) : 3000;
  return !isNaN(parsedPort) && parsedPort > 0 ? parsedPort : 3000;
}
export const PORT = resolvePort();

export function updateDirectusConfig(url?: string, token?: string) {
  if (typeof url === 'string') directusUrl = url.trim();
  if (typeof token === 'string') directusAdminToken = token.trim();
}

export const DIRECTUS_ADMIN_ROLE_IDS = [
  '59e261e1-56f4-401e-9889-4971e2c3c4ce',
];
export const DIRECTUS_ADMIN_ROLE_ID = '59e261e1-56f4-401e-9889-4971e2c3c4ce';
export const DIRECTUS_STAFF_ROLE_ID = 'a45beaec-0272-4c29-89ee-122dce37f565';

export const initialPersonnel: Personnel[] = [
  {
    id: 'p-1',
    name: 'محمدرضا کیانی',
    username: 'kiani',
    role: 'admin',
    is_super_admin: true,
    is_tenant_owner: true,
    tenant_id: 'default',
    email: 'kiani@company.ir',
    phone: '09121112233',
    status: 'active',
    active: true,
    avatar: '',
  },
  {
    id: 'p-2',
    name: 'سارا احمدی',
    username: 'sara_ahmadi',
    role: 'marketer',
    email: 'sara.ahmadi@company.ir',
    phone: '09123456789',
    status: 'active',
    active: true,
    avatar: '',
  },
  {
    id: 'p-3',
    name: 'علیرضا حسینی',
    username: 'hosseini',
    role: 'marketer',
    email: 'hosseini@company.ir',
    phone: '09351234567',
    status: 'active',
    active: true,
    avatar: '',
  },
  {
    id: 'p-4',
    name: 'مهدی زمانی',
    username: 'zamani',
    role: 'sales_manager',
    email: 'zamani@company.ir',
    phone: '09197654321',
    status: 'active',
    active: true,
    avatar: '',
  },
];

const now = new Date();
export const addDays = (d: Date, days: number) => {
  const result = new Date(d);
  result.setDate(result.getDate() + days);
  return result.toISOString();
};

export const initialCustomers: Customer[] = [
  {
    id: 'c-101',
    company_name: 'شرکت تجارت الکترونیک سپهر',
    business_type: 'فروش تجهیزات صنعتی و شبکه',
    province: 'تهران',
    city: 'تهران',
    manager_name: 'مهندس کامران رستمی',
    manager_phones: ['09121234567', '02188776655'],
    negotiator_name: 'سارا احمدی',
    negotiator_phones: ['09123456789'],
    mobile_numbers: ['09121234567', '09359876543'],
    landline_numbers: ['02188776655', '02188776656'],
    telegram_phone: '09121234567',
    telegram_ids: ['sepehr_trade', 'kamran_rostami'],
    instagram_ids: ['sepehr.industrial'],
    emails: ['info@sepehr-trade.ir', 'k.rostami@sepehr-trade.ir'],
    websites: ['https://sepehr-trade.ir', 'https://shop.sepehr-trade.ir'],
    is_ecommerce: true,
    interview_status: 'مشتاق و مستعد',
    interview_report:
      'جلسه اول تلفنی بسیار مثبت بود. نیاز مبرم به سیستم فروش یکپارچه دارند و بودجه برای قرارداد سالانه را تأیید کردند.',
    interview_score: 9,
    next_followup_date: addDays(now, 2),
    assigned_marketer_id: 'p-2',
    assigned_marketer_name: 'سارا احمدی',
    assignment_deadline: addDays(now, 4),
    assignment_duration_days: 7,
    status: 'پیش نویس قرارداد',
    date_created: addDays(now, -3),
    date_updated: addDays(now, -1),
  },
  {
    id: 'c-102',
    company_name: 'فروشگاه آنلاین آوینامد',
    business_type: 'پوشاک و اکسسوری زنانه',
    province: 'اصفهان',
    city: 'اصفهان',
    manager_name: 'خانم بهاره سهرابی',
    manager_phones: ['09132223344'],
    negotiator_name: 'علیرضا حسینی',
    negotiator_phones: ['09351234567'],
    mobile_numbers: ['09132223344'],
    landline_numbers: ['03136654321'],
    telegram_phone: '09132223344',
    telegram_ids: ['avina_mode_admin'],
    instagram_ids: ['avinamode_official'],
    emails: ['support@avinamode.com'],
    websites: ['https://avinamode.com'],
    is_ecommerce: true,
    interview_status: 'نیاز به مشاوره تکمیلی',
    interview_report:
      'سایت با ترافیک بالا دارند اما در اتصال به انبارداری مشکل دارند. قرار شد پیش‌نویس طرح بازاریابی براشون ارسال بشه.',
    interview_score: 7,
    next_followup_date: addDays(now, 1),
    assigned_marketer_id: 'p-3',
    assigned_marketer_name: 'علیرضا حسینی',
    assignment_deadline: addDays(now, -1),
    assignment_duration_days: 7,
    status: 'پیگیری قبل از انقضا',
    date_created: addDays(now, -8),
    date_updated: addDays(now, -2),
  },
];

export const initialReports: CustomerReport[] = [
  {
    id: 'rep-1',
    customer_id: 'c-101',
    negotiator_name: 'سارا احمدی',
    negotiation_phone: '09121234567',
    report_text:
      'با آقای رستمی صحبت شد. پیش‌فاکتور ارسال شده بررسی شد و موافقت اولیه صورت گرفت. جلسه حضوری برای نهایی کردن قرارداد تنظیم شد.',
    negotiation_score: 9,
    next_followup_date: addDays(now, 2),
    negotiation_status: 'پیش نویس قرارداد',
    created_by: 'p-2',
    date_created: addDays(now, -1),
    contract_amount: 45000000,
  },
];

export const initialColdLeads: ColdLead[] = [
  {
    id: 'lead-1',
    phone_number: '09129998877',
    contact_name: 'آقای شریفی (تولیدی پوشاک)',
    source: 'نمایشگاه بین‌المللی',
    status: 'در حال بررسی',
    notes: 'مایل به دریافت پروپوزال دیجیتال مارکتینگ هستند.',
    assigned_to: 'سارا احمدی',
    assigned_to_id: 'p-2',
    assigned_to_name: 'سارا احمدی',
    date_created: addDays(now, -2),
  },
];

export const initialContacts: CustomerContact[] = [
  {
    id: 'cnt-101-1',
    customer_id: 'c-101',
    channel_type: 'mobile',
    value: '09121234567',
    normalized_value: '09121234567',
    contact_name: 'کامران رستمی',
    contact_role: 'مدیرعامل',
    is_primary: true,
    date_created: addDays(now, -3),
    date_updated: addDays(now, -3),
  },
];

export const initialLeaveRequests: LeaveRequest[] = [];

export const initialAdvanceRequests: SalaryAdvanceRequest[] = [];

// Do not fabricate fake salary configs - must be defined by admin
export const initialSalaryConfigs: PersonnelSalaryConfig[] = [];

export const initialPayrollSlips: PayrollSlip[] = [];
export const initialPayrollAdjustments: PayrollAdjustment[] = [];


// Mutable state arrays
export let personnelData = [...initialPersonnel];
export let customersData: Customer[] = [...initialCustomers];
export let reportsData: CustomerReport[] = [...initialReports];
export let coldLeadsData: ColdLead[] = [...initialColdLeads];
export let adminReportsData: AdministrativeReport[] = [];
export let contactsData: CustomerContact[] = [...initialContacts];
export let leaveRequestsData: LeaveRequest[] = [];
export let advanceRequestsData: SalaryAdvanceRequest[] = [];
export let salaryConfigsData: PersonnelSalaryConfig[] = [...initialSalaryConfigs];
export let payrollSlipsData: PayrollSlip[] = [...initialPayrollSlips];
export let payrollAdjustmentsData: PayrollAdjustment[] = [...initialPayrollAdjustments];

export function setPersonnelData(data: Personnel[]) {
  personnelData = data;
}

export function setCustomersData(data: Customer[]) {
  customersData = data;
}

export function setReportsData(data: CustomerReport[]) {
  reportsData = data;
}

export function setColdLeadsData(data: ColdLead[]) {
  coldLeadsData = data;
}

export function setAdminReportsData(data: AdministrativeReport[]) {
  adminReportsData = data;
}

export function setContactsData(data: CustomerContact[]) {
  contactsData = data;
}

export function setLeaveRequestsData(data: LeaveRequest[]) {
  leaveRequestsData = data;
}

export function setAdvanceRequestsData(data: SalaryAdvanceRequest[]) {
  advanceRequestsData = data;
}

export function setSalaryConfigsData(data: PersonnelSalaryConfig[]) {
  salaryConfigsData = data;
}

export function setPayrollSlipsData(data: PayrollSlip[]) {
  payrollSlipsData = data;
}

export function setPayrollAdjustmentsData(data: PayrollAdjustment[]) {
  payrollAdjustmentsData = data;
}


export let tenantsData: Tenant[] = [
  {
    id: 'default',
    name: 'سازمان مرکزی آلفادسک',
    slug: 'alphadesk-hq',
    phone: '021-88888888',
    address: 'تهران، میدان ونک، برج نگار، طبقه ۱۰',
    description: 'سازمان مرکزی و پیش‌فرض سامانه',
    status: 'active',
    subscription_status: 'active',
    subscription_expires_at: null,
    max_personnel: null,
    max_customers: null,
    enabled_modules: ['crm', 'cold_leads', 'analytics', 'payroll', 'sms', 'admin_reports'],
    setup_fee_paid: true,
    setup_fee_paid_at: '2026-01-01T00:00:00.000Z',
    date_created: '2026-01-01T00:00:00.000Z',
  },
  {
    id: 'tenant-2',
    name: 'شعبه بازرگانی و فروش آریا',
    slug: 'arya-trading',
    phone: '021-77777777',
    address: 'اصفهان، خیابان چهارباغ بالا',
    description: 'شعبه بازرگانی و فروش',
    status: 'active',
    subscription_status: 'active',
    subscription_expires_at: null,
    max_personnel: 15,
    max_customers: 5000,
    enabled_modules: ['crm', 'cold_leads', 'analytics', 'payroll', 'sms', 'admin_reports'],
    setup_fee_paid: true,
    setup_fee_paid_at: '2026-02-01T00:00:00.000Z',
    date_created: '2026-02-01T00:00:00.000Z',
  },
];

export function setTenantsData(data: Tenant[]) {
  tenantsData = data;
}

export let tenantMembershipsData: TenantMembership[] = [];
export function setTenantMembershipsData(data: TenantMembership[]) {
  tenantMembershipsData = data;
}

export let subscriptionPlansData: SubscriptionPlan[] = [
  {
    id: 1,
    code: 'starter',
    name: 'پکیج استارتر',
    description: 'مناسب تیم‌های فروش کوچک و استارتاپ‌ها',
    price_monthly: 990000,
    price_quarterly: 2690000,
    price_yearly: 9500000,
    setup_fee: 1500000,
    waive_setup_fee_on_yearly: true,
    setup_fee_description: 'راه‌اندازی اولیه، پیکربندی سازمان و آموزش کاربری',
    trial_days: 7,
    max_personnel: 5,
    max_customers: 1000,
    max_storage_mb: 1024,
    enabled_modules: ['crm', 'cold_leads', 'analytics', 'admin_reports'],
    features_list: [
      'تا ۵ کاربر هم‌زمان',
      'تا ۱,۰۰۰ پرونده مشتری',
      'حوضچه مشتریان آزاد و پیگیری‌ها',
      'گزارش‌های تحلیلی و نموداری',
    ],
    is_public: true,
    is_active: true,
    sort_order: 1,
  },
  {
    id: 2,
    code: 'pro',
    name: 'پکیج حرفه‌ای',
    description: 'انتخاب برتر شرکت‌های فروش در حال رشد',
    price_monthly: 2490000,
    price_quarterly: 6790000,
    price_yearly: 23900000,
    setup_fee: 3500000,
    waive_setup_fee_on_yearly: true,
    setup_fee_description: 'راه‌اندازی اختصاصی، تنظیمات پیامک و آموزش تیم فروش',
    trial_days: 0,
    max_personnel: 20,
    max_customers: 10000,
    max_storage_mb: 5120,
    enabled_modules: ['crm', 'cold_leads', 'analytics', 'payroll', 'sms', 'admin_reports'],
    features_list: [
      'تا ۲۰ کاربر هم‌زمان',
      'تا ۱۰,۰۰۰ پرونده مشتری',
      'ماژول کامل حقوق، پورسانت و فیش حقوقی',
      'اتصال پیامک اطلاع‌رسانی و مدیریت مرخصی/مساعده',
    ],
    is_public: true,
    is_active: true,
    sort_order: 2,
  },
  {
    id: 3,
    code: 'enterprise',
    name: 'پکیج سازمانی',
    description: 'ویژه سازمان‌های بزرگ با تیم فروش گسترده',
    price_monthly: 0,
    price_quarterly: 0,
    price_yearly: 0,
    setup_fee: 0,
    waive_setup_fee_on_yearly: false,
    setup_fee_description: 'پیاده‌سازی کامل، انتقال داده‌های قدیمی و جلسه آموزش اختصاصی',
    is_custom_pricing: true,
    custom_price_label: 'تماس بگیرید',
    cta_label: 'تماس با فروش سازمانی',
    cta_link: 'tel:02188888888',
    trial_days: 0,
    max_personnel: 100,
    max_customers: null,
    max_storage_mb: 20480,
    enabled_modules: ['crm', 'cold_leads', 'analytics', 'payroll', 'sms', 'admin_reports'],
    features_list: [
      'تا ۱۰۰ کاربر فعال',
      'پرونده مشتری نامحدود',
      'تمام ماژول‌ها + فروش تعدادی و پورسانت پله‌ای',
      'پشتیبانی اختصاصی و انتقال داده‌های قدیمی',
    ],
    is_public: true,
    is_active: true,
    sort_order: 3,
  },
];

export function setSubscriptionPlansData(data: SubscriptionPlan[]) {
  subscriptionPlansData = data;
}

export let subscriptionsData: SubscriptionRecord[] = [];
export function setSubscriptionsData(data: SubscriptionRecord[]) {
  subscriptionsData = data;
}

export let discountCodesData: DiscountCode[] = [];
export function setDiscountCodesData(data: DiscountCode[]) {
  discountCodesData = data;
}

export let paymentTransactionsData: PaymentTransaction[] = [];
export function setPaymentTransactionsData(data: PaymentTransaction[]) {
  paymentTransactionsData = data;
}

export let projectSettingsData: ProjectSettingsState = {
  id: 1,
  ippanel_api: '',
  ippanel_sender: '+983000505',
  ippanel_line_number: '+983000505',
  free_customers_claim_limit: 20,
  zarinpal_merchant: '',
};

export function updateProjectSettingsData(patch: Partial<ProjectSettingsState>) {
  projectSettingsData = { ...projectSettingsData, ...patch };
}

export let tenantSettingsMap: Map<string, TenantSettingsState> = new Map([
  ['default', { id: 'ts-default', tenant_id: 'default', sms_phones: ['09121112233'] }],
]);

export let globalSessionRevocationTimestamp = 0;

export function setGlobalSessionRevocationTimestamp(ts: number) {
  globalSessionRevocationTimestamp = ts;
}
