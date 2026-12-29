export type NegotiationStatus =
  | 'تماس برقرار نشده'
  | 'پاسخ نمیدهد'
  | 'نمیخواد'
  | 'پیگیری قبل از انقضا'
  | 'پیگیری بلند مدت'
  | 'پیگیری قرارداد'
  | 'پیش نویس قرارداد'
  | 'قرارداد / فاکتور'
  | 'قرارداد'
  | 'لیست سیاه';

export type LeadStatus =
  | 'تماس نگرفته'
  | 'پاسخ نداد'
  | 'در حال بررسی'
  | 'تبدیل شده به مشتری'
  | 'شماره نامعتبر';

export type ChannelType =
  | 'mobile'
  | 'landline'
  | 'telegram'
  | 'instagram'
  | 'email'
  | 'website'
  | 'whatsapp'
  | 'other';

export interface CustomerContact {
  id: string;
  customer_id: string;
  tenant_id?: string;
  channel_type: ChannelType;
  value: string;
  normalized_value?: string;
  contact_name?: string;
  contact_role?: string;
  is_primary: boolean;
  notes?: string;
  date_created?: string;
  date_updated?: string;
}

export interface DuplicateCheckResult {
  isDuplicate: boolean;
  conflictType?: 'active_marketer' | 'expired' | 'contract';
  isFreePool?: boolean;
  matchedContact?: CustomerContact;
  matchedCustomer?: {
    id: string;
    company_name: string;
    manager_name?: string;
    business_type?: string;
    province?: string;
    city?: string;
    assigned_marketer_name: string;
    assigned_marketer_id: string;
    assignment_deadline: string;
    is_expired: boolean;
    status: string;
    reports_count?: number;
  };
  message?: string;
}

export interface Customer {
  id: string;
  tenant_id?: string;
  company_name: string;
  business_type: string;
  province: string;
  city: string;
  manager_name: string;
  manager_phones: string[];
  negotiator_name: string;
  negotiator_phones: string[];
  mobile_numbers: string[];
  landline_numbers: string[];
  telegram_phone: string;
  telegram_ids: string[];
  instagram_ids: string[];
  emails: string[];
  websites: string[];
  contacts?: CustomerContact[];
  is_ecommerce: boolean;
  interview_status: string;
  interview_report: string;
  interview_score: number;
  next_followup_date?: string | null;
  assigned_marketer_id?: string | null;
  assigned_marketer_name: string;
  assignment_date?: string;
  assignment_deadline?: string | null;
  assignment_duration_days?: number;
  status: NegotiationStatus;
  is_expired?: boolean;
  never_expires?: boolean;
  claimed_from_pool?: boolean;
  claimed_from_pool_at?: string;
  date_created: string;
  date_updated: string;
  reports?: CustomerReport[];
}

export interface CustomerPhoneOption {
  number: string;
  label: string;
  type: string;
}

export type ReportCommissionType = 'percentage' | 'unit';
export type ManualCommissionStatus = 'pending' | 'approved' | 'partially_approved' | 'rejected';
export type UnitItemReviewStatus = 'pending' | 'approved' | 'rejected';

export interface UnitCommissionItem {
  id: string;
  product_name: string;
  quantity: number;
  unit_commission: number;
  total_commission: number;
  status: UnitItemReviewStatus;
  approved_quantity?: number | null;
  approved_unit_commission?: number | null;
  approved_total_commission?: number | null;
  manager_note?: string | null;
}

export interface CustomerReport {
  id: string;
  customer_id: string;
  tenant_id?: string;
  negotiator_name: string;
  customer_negotiator_name?: string | null;
  negotiation_phone: string;
  report_text: string;
  negotiation_score: number;
  next_followup_date?: string | null;
  negotiation_status: NegotiationStatus;
  created_by?: string;
  date_created: string;
  customer_name?: string;
  customer?: Partial<Customer> | null;
  customer_phone?: string | null;
  contract_number?: string | null;
  contract_date?: string | null;
  contract_items?: string | null;
  contract_amount?: number | null;
  commission_type?: ReportCommissionType | string[] | null;
  unit_commission_items?: UnitCommissionItem[] | null;
  manual_commission_amount?: number | null;
  approved_commission_amount?: number | null;
  manual_commission_status?: ManualCommissionStatus | null;
  commission_review_note?: string | null;
  commission_reviewed_by?: string | null;
  commission_reviewed_at?: string | null;
  // Returned by server when registering/updating a contract extends the customer's deadline
  updated_customer_deadline?: string | null;
  updated_customer_is_expired?: boolean;
}

export interface ColdLead {
  id: string;
  tenant_id?: string;
  phone_number: string;
  contact_name: string;
  source: string;
  status: LeadStatus;
  notes: string;
  assigned_to: any;
  assigned_to_id?: string | null;
  assigned_to_name?: string | null;
  assigned_to_detail?: Partial<Personnel> | null;
  converted_customer_id?: string | null;
  date_created: string;
}

export interface HourlyWorkLog {
  slot: string; // e.g. "۰۹:۰۰ الی ۱۰:۰۰"
  activity: string; // Description of calls/tasks performed
  calls_count?: number; // Optional number of calls
}

export interface AdministrativeReport {
  id: string;
  tenant_id?: string;
  personnel_id: string;
  personnel_name: string;
  report_date: string;
  calls_count: number | null;
  successful_contacts: number | null;
  leads_converted: number | null;
  tasks_summary: string;
  challenges: string;
  tomorrow_plan: string;
  hourly_logs?: HourlyWorkLog[] | string | null;
  status?: 'draft' | 'submitted';
  date_created: string;
}

export type PersonnelRole =
  | 'admin'
  | 'sales_manager'
  | 'marketer'
  | 'office_staff'
  | 'remote_task'
  | 'finance'
  | 'operator'
  | 'custom';

export interface PersonnelContactNumber {
  id?: string;
  label: string;
  number: string;
}

export interface PersonnelPermissions {
  allowed_menus: string[]; // 'dashboard', 'customers', 'free_customers', 'reports', 'analytics', 'admin_reports', 'team', 'tenants', 'personal_portal'
  allowed_tenant_ids?: string[];
  can_view_all_customers?: boolean;
  can_edit_customer?: boolean;
  can_delete_customer?: boolean;
  can_export_data?: boolean;
  can_switch_ownership?: boolean;
  can_extend_ownership?: boolean;
  can_manage_leads?: boolean;
  can_approve_leaves?: boolean;
  can_approve_advances?: boolean;
  can_request_bonus?: boolean;
  can_approve_bonuses?: boolean;
  can_manage_personnel?: boolean;
  can_manage_tenants?: boolean;
  never_expire_customers?: boolean;
  report_view_scope?: 'all' | 'own_only' | 'specific_personnel';
  visible_report_personnel_ids?: string[];
  bank_accounts?: PersonnelBankAccount[];
}

export interface FamilyContact {
  id?: string;
  name: string;
  relation: string;
  phone: string;
  phone2?: string;
  notes?: string;
}

export interface PersonnelBankAccount {
  id: string;
  bank_name?: string;
  card_number?: string;
  iban?: string;
  account_number?: string;
  is_default?: boolean;
}

export interface Personnel {
  id: string;
  personnel_id?: number | null;
  tenant_id?: string;
  tenant_name?: string;
  allowed_tenant_ids?: string[];
  name: string;
  username?: string;
  role: PersonnelRole;
  email: string;
  phone: string;
  phones?: Array<string | PersonnelContactNumber>;
  emergency_contact_name?: string;
  emergency_contact_phone?: string;
  emergency_contact_relation?: string;
  family_contacts?: FamilyContact[];
  permissions?: PersonnelPermissions;
  never_expire_customers?: boolean;
  profile_image?: string;
  avatar?: string;
  active: boolean;
  status?: string;
  user_id?: string | null;
  bank_card_number?: string;
  iban?: string;
  bank_accounts?: PersonnelBankAccount[];
  national_id?: string;
  is_super_admin?: boolean;
  is_tenant_owner?: boolean;
}

export type LeaveType = 'daily' | 'hourly';
export type RequestStatus = 'pending' | 'approved' | 'rejected';

export interface LeaveRequest {
  id: string;
  tenant_id?: string;
  personnel_id: string;
  personnel_name: string;
  leave_type: LeaveType;
  start_date: string;
  end_date?: string | null;
  start_time?: string | null;
  end_time?: string | null;
  hours_count?: number | null;
  days_count?: number | null;
  reason: string;
  status: RequestStatus;
  manager_note?: string | null;
  reviewed_by?: string | null;
  reviewed_at?: string | null;
  date_created: string;
}

export interface SalaryAdvanceRequest {
  id: string;
  tenant_id?: string;
  personnel_id: string;
  personnel_name: string;
  amount: number;
  target_month?: string;
  needed_date?: string | null;
  reason: string;
  bank_card_number?: string | null;
  iban?: string | null;
  status: RequestStatus;
  approved_amount?: number | null;
  manager_note?: string | null;
  reviewed_by?: string | null;
  reviewed_at?: string | null;
  date_created: string;
}

export interface UserProfileUpdatePayload {
  name?: string;
  username?: string;
  phone?: string;
  profile_image?: string;
  avatar?: string;
  emergency_contact_name?: string;
  emergency_contact_phone?: string;
  emergency_contact_relation?: string;
  family_contacts?: FamilyContact[];
  bank_card_number?: string;
  iban?: string;
  bank_accounts?: PersonnelBankAccount[];
  national_id?: string;
}

export interface PasswordChangePayload {
  current_password?: string;
  new_password: string;
}

export const DIRECTUS_ADMIN_ROLE_ID = '59e261e1-56f4-401e-9889-4971e2c3c4ce';
export const ADMIN_ROLE_ID = '59e261e1-56f4-401e-9889-4971e2c3c4ce';

export type TenantSubscriptionStatus =
  | 'active'
  | 'trialing'
  | 'grace_period'
  | 'expired'
  | 'suspended';

export type BillingCycle = 'monthly' | 'quarterly' | 'yearly' | 'trial' | 'custom';
export type DiscountAppliesTo = 'all' | 'subscription_only' | 'setup_fee_only';

export interface Tenant {
  id: string;
  name: string;
  slug?: string;
  logo?: string;
  description?: string;
  phone?: string;
  address?: string;
  status: 'active' | 'inactive';
  owner_user_id?: string | null;
  plan_id?: string | number | null;
  current_subscription_id?: string | number | null;
  subscription_status?: TenantSubscriptionStatus;
  subscription_expires_at?: string | null;
  max_personnel?: number | null;
  max_customers?: number | null;
  enabled_modules?: string[] | null;
  trial_used?: boolean;
  setup_fee_paid?: boolean;
  setup_fee_paid_at?: string | null;
  suspended_reason?: string | null;
  date_created: string;
}

export interface TenantMembership {
  id: string;
  user_id: string;
  tenant_id: string;
  personnel_id?: string | null;
  role: string;
  is_owner?: boolean;
  status: 'active' | 'inactive';
  date_created?: string;
}

export interface SubscriptionPlan {
  id: string;
  code: string;
  name: string;
  description?: string | null;
  price_monthly: number;
  price_quarterly: number;
  price_yearly: number;
  setup_fee: number;
  waive_setup_fee_on_yearly?: boolean;
  setup_fee_description?: string | null;
  is_custom_pricing?: boolean;
  custom_price_label?: string | null;
  cta_label?: string | null;
  cta_link?: string | null;
  trial_days: number;
  max_personnel: number | null;
  max_customers: number | null;
  max_storage_mb?: number | null;
  enabled_modules: string[];
  features_list: string[];
  is_public: boolean;
  is_popular?: boolean;
  is_active: boolean;
  sort_order: number;
  date_created?: string;
}

export interface SubscriptionRecord {
  id: string;
  tenant_id: string | number;
  plan_id: string | number;
  billing_cycle: BillingCycle;
  status: 'active' | 'trialing' | 'grace_period' | 'expired' | 'cancelled' | 'upgraded' | 'suspended';
  starts_at: string;
  expires_at: string;
  grace_ends_at?: string | null;
  snapshot_limits?: {
    plan_code?: string;
    plan_name?: string;
    max_personnel?: number | null;
    max_customers?: number | null;
    max_storage_mb?: number | null;
    enabled_modules?: string[];
  } | null;
  price_paid: number;
  created_by?: string | null;
  date_created?: string;
}

export interface DiscountCode {
  id: string;
  code: string;
  discount_type: 'percent' | 'fixed';
  value: number;
  applies_to?: DiscountAppliesTo;
  max_discount_amount?: number | null;
  min_order_amount?: number | null;
  usage_limit?: number | null;
  used_count: number;
  valid_from?: string | null;
  valid_until?: string | null;
  applicable_plan_ids?: Array<string | number> | null;
  is_active: boolean;
  date_created?: string;
}

export interface PaymentTransaction {
  id: string;
  order_code: string;
  transaction_type: 'new_tenant' | 'renewal' | 'upgrade';
  tenant_id?: string | number | null;
  subscription_id?: string | null;
  plan_id: string | number;
  billing_cycle: BillingCycle;
  buyer_user_id?: string | null;
  buyer_email?: string | null;
  buyer_phone?: string | null;
  buyer_name?: string | null;
  subscription_amount?: number;
  setup_fee_amount?: number;
  base_amount: number;
  discount_code?: string | null;
  discount_code_id?: string | number | null;
  discount_amount: number;
  tax_amount?: number;
  final_amount: number;
  currency?: string;
  gateway?: string;
  authority?: string | null;
  ref_id?: string | null;
  card_pan?: string | null;
  status: 'pending' | 'paid' | 'failed' | 'cancelled' | 'refunded';
  provisioning_status: 'not_started' | 'in_progress' | 'completed' | 'failed';
  provisioning_error?: string | null;
  checkout_payload?: Record<string, any> | null;
  paid_at?: string | null;
  verified_at?: string | null;
  date_created?: string;
}

export interface TenantSubscriptionSummary {
  tenant: Tenant;
  plan: SubscriptionPlan | null;
  effective_status: TenantSubscriptionStatus;
  days_remaining: number | null;
  grace_days_remaining?: number | null;
  is_write_allowed: boolean;
  is_suspended: boolean;
  reason?: string | null;
  active_subscription?: SubscriptionRecord | null;
  subscriptions?: SubscriptionRecord[];
  usage: {
    personnel_current: number;
    personnel_max: number | null;
    customers_current: number;
    customers_max: number | null;
  };
  enabled_modules: string[];
  transactions: PaymentTransaction[];
}

export interface AuthUser {
  id: string;
  tenant_id?: string;
  tenant_name?: string;
  is_super_admin?: boolean;
  is_tenant_owner?: boolean;
  allowed_tenant_ids?: string[];
  email: string;
  username?: string;
  name: string;
  first_name?: string;
  last_name?: string;
  role_id?: string;
  avatar?: string;
  is_admin: boolean;
  app_role: 'admin' | 'marketer' | 'sales_manager' | string;
}

export interface ImpersonationInfo {
  active: boolean;
  admin_name: string;
  admin_id?: string;
}

export interface AuthResponse {
  success: boolean;
  access_token: string;
  user: AuthUser;
  personnel: Personnel;
  message?: string;
  workday_key?: string;
  impersonation?: ImpersonationInfo;
  admin_tenant_id?: string;
}

export interface RegisterPayload {
  tenant_id?: string;
  email: string;
  username?: string;
  password: string;
  name: string;
  phone?: string;
  first_name?: string;
  last_name?: string;
}

export type TeamSubTab =
  | 'new_colleague'
  | 'colleagues_list'
  | 'extend_ownership'
  | 'switch_ownership'
  | 'leave_approvals'
  | 'import_data'
  | 'sms_settings';

export interface DataMigrationPreviewItem {
  id?: string;
  sourceType: 'personnel' | 'customer' | 'report';
  nameOrTitle: string;
  phone?: string;
  details: string;
  status: 'valid' | 'warning' | 'error';
  statusMessage?: string;
}

export interface DataMigrationResult {
  success: boolean;
  importedPersonnelCount: number;
  importedCustomersCount: number;
  importedReportsCount: number;
  skippedCount: number;
  errors: string[];
  message: string;
}

export interface CreateColleaguePayload {
  tenant_id?: string;
  allowed_tenant_ids?: string[];
  name: string;
  username?: string;
  email: string;
  phone?: string;
  phones?: Array<string | PersonnelContactNumber>;
  emergency_contact_name?: string;
  emergency_contact_phone?: string;
  emergency_contact_relation?: string;
  family_contacts?: FamilyContact[];
  role: PersonnelRole;
  permissions?: PersonnelPermissions;
  never_expire_customers?: boolean;
  password?: string;
  status?: string;
  bank_card_number?: string;
  iban?: string;
  bank_accounts?: PersonnelBankAccount[];
}

export interface BffStatus {
  mode: 'DATABASE_CONNECTED' | 'DIRECTUS_CONNECTED' | 'LOCAL_BFF_FALLBACK';
  has_token: boolean;
  database_reachable?: boolean;
  directus_reachable?: boolean;
  error: string | null;
  counts: {
    customers: number;
    reports: number;
    cold_leads: number;
    admin_reports: number;
    personnel: number;
  };
}

export interface ProjectSettings {
  id?: number;
  ippanel_api?: string;
  ippanel_sender?: string;
  ippanel_line_number?: string;
  free_customers_claim_limit?: number;
  zarinpal_merchant?: string;
  zarinpal_configured?: boolean;

  // Patterns & pattern texts for IPPanel SMS Gateway
  login_pattern?: string;
  login_pattern_text?: string;
  dayli_leave_request_pattern?: string;
  dayli_leave_request_text?: string;
  hourly_leave_request_pattern?: string;
  hourly_leave_request_text?: string;
  dayli_leave_reject_pattern?: string;
  dayli_leave_reject_text?: string;
  dayli_leave_accept_pattern?: string;
  dayli_leave_accept_text?: string;
  hourly_leave_reject_pattern?: string;
  hourly_leave_reject_text?: string;
  hourly_leave_accept_pattern?: string;
  hourly_leave_accept_text?: string;
  addvance_request_pattern?: string;
  addvance_request_text?: string;
  addvance_reject_pattern?: string;
  addvance_reject_text?: string;
  addvance_accept_pattern?: string;
  addvance_accept_text?: string;
  lower_addvance_accept_pattern?: string;
  lower_addvance_accept_text?: string;
}

export interface TenantSettings {
  id?: string | number;
  tenant_id: string;
  sms_phones?: string | string[];
  enable_unit_sales_commission?: boolean;
  unit_commission_catalog?: any[];
  date_created?: string;
  date_updated?: string;
}

export interface CommissionTier {
  from_amount: number;
  to_amount: number | null;
  rate_percent: number;
}

export type SalaryType = 'fixed' | 'commission' | 'fixed_plus_commission';
export type CommissionModel = 'flat' | 'tiered';
export type TieredCalculationMode = 'marginal' | 'retroactive';
export type BaseSalaryMinSalesBasis =
  | 'percentage_sales_amount'
  | 'total_sales_amount'
  | 'unit_sales_count'
  | 'contracts_count'
  | 'either_amount_or_units'
  | 'both_amount_and_units';
export type BaseSalaryBelowTargetMode = 'zero' | 'prorata';

export interface PersonnelSalaryConfig {
  id?: number | string;
  personnel_id: string;
  salary_type: SalaryType;
  base_salary: number;
  commission_model?: CommissionModel;
  flat_rate_percent?: number;
  tiered_calculation_mode?: TieredCalculationMode;
  commission_tiers?: CommissionTier[];
  min_sales_target?: number;
  require_min_sales_for_base_salary?: boolean;
  base_salary_min_sales_basis?: BaseSalaryMinSalesBasis;
  base_salary_min_sales_amount?: number;
  base_salary_min_units_count?: number;
  base_salary_below_target_mode?: BaseSalaryBelowTargetMode;
  is_active: boolean;
  effective_from?: string | null;
  tenant_id?: string;
  date_created?: string;
  date_updated?: string;
}

export interface PayrollSlip {
  id: number | string;
  personnel_id: string;
  personnel_name?: string;
  from_date?: string | null;
  to_date?: string | null;
  base_salary_amount: number;
  total_contracts_amount: number;
  contracts_count: number;
  commission_amount: number;
  percentage_commission_amount?: number;
  unit_commission_amount?: number;
  advances_deducted: number;
  bonuses_amount: number;
  deductions_amount: number;
  net_payable: number;
  calculation_breakdown?: any;
  status: 'draft' | 'approved' | 'paid';
  payment_date?: string | null;
  payment_ref?: string | null;
  created_by?: string | null;
  tenant_id?: string;
  date_created?: string;
}

export interface PayrollContractItem {
  id: string;
  contract_number?: string | null;
  contract_date?: string | null;
  contract_amount?: number | null;
  contract_items?: string | null;
  customer_id?: string;
  customer_name?: string | null;
  customer_company_name?: string | null;
  customer_manager_name?: string | null;
  commission_type?: ReportCommissionType;
  unit_commission_items?: UnitCommissionItem[];
  manual_commission_amount?: number;
  approved_commission_amount?: number | null;
  manual_commission_status?: ManualCommissionStatus | null;
  commission_review_note?: string | null;
  commission_reviewed_by?: string | null;
  commission_reviewed_at?: string | null;
  approved_units_count?: number;
  effective_unit_commission?: number;
}

export interface BaseSalaryThresholdBreakdown {
  threshold_active: boolean;
  configured_base_salary: number;
  applied_base_salary: number;
  target_met: boolean;
  basis?: BaseSalaryMinSalesBasis;
  below_target_mode?: BaseSalaryBelowTargetMode;
  min_sales_amount?: number;
  min_units_count?: number;
  actual_sales_amount?: number;
  actual_units_count?: number;
  fulfillment_ratio: number;
  note: string;
}

export type PayrollAdjustmentType = 'bonus' | 'deduction';
export type PayrollAdjustmentCategory =
  | 'sales_bonus'
  | 'overtime'
  | 'delay'
  | 'insurance'
  | 'penalty'
  | 'other';
export type PayrollAdjustmentStatus = 'pending' | 'approved' | 'rejected';
export type PayrollAdjustmentSource = 'self_request' | 'manager_direct';

export interface PayrollAdjustment {
  id: number | string;
  tenant_id?: string | number | null;
  personnel_id: string;
  personnel_name?: string;
  type: PayrollAdjustmentType;
  category?: PayrollAdjustmentCategory | string | null;
  title: string;
  amount: number;
  approved_amount?: number | null;
  target_year?: number | null;
  target_month?: number | null;
  effective_date?: string | null;
  reason?: string | null;
  status: PayrollAdjustmentStatus;
  source?: PayrollAdjustmentSource | null;
  created_by?: string | null;
  manager_note?: string | null;
  reviewed_by?: string | null;
  reviewed_at?: string | null;
  payroll_slip_id?: number | string | null;
  date_created?: string;
  date_updated?: string;
}

export interface PayrollCalculateItem {
  personnel_id: string;
  personnel_name: string;
  personnel_role: string;
  avatar?: string;
  has_config: boolean;
  salary_config: PersonnelSalaryConfig | null;
  contracts_count: number;
  percentage_contracts_count?: number;
  unit_contracts_count?: number;
  total_contracts_amount: number;
  percentage_sales_amount?: number;
  unit_sales_amount?: number;
  approved_unit_items_count?: number;
  contracts_list: PayrollContractItem[];
  configured_base_salary?: number;
  base_salary_amount: number;
  base_salary_threshold_breakdown?: BaseSalaryThresholdBreakdown | null;
  commission_amount: number;
  percentage_commission_amount?: number;
  unit_commission_amount?: number;
  pending_unit_commissions_count?: number;
  commission_breakdown?: any;
  advances_deducted: number;
  advances_list: any[];
  bonuses_amount: number;
  deductions_amount: number;
  adjustments_list?: PayrollAdjustment[];
  pending_adjustments_count?: number;
  pending_adjustments_list?: PayrollAdjustment[];
  raw_net_payable?: number;
  net_payable: number;
}


export interface PayrollCalculateResponse {
  from_date: string | null;
  to_date: string | null;
  target_year?: number | null;
  target_month?: number | null;
  total_payable: number;
  total_sales: number;
  total_contracts: number;
  total_advances: number;
  total_bonuses?: number;
  total_deductions?: number;
  total_percentage_commission?: number;
  total_unit_commission?: number;
  total_pending_unit_commissions?: number;
  items: PayrollCalculateItem[];
}

export interface DeepSearchCustomerItem extends Customer {
  match_reason?: string;
}

export interface DeepSearchReportItem extends CustomerReport {
  match_reason?: string;
}

export interface DeepSearchLeadItem extends ColdLead {
  match_reason?: string;
}

export interface DeepSearchPersonnelItem {
  id: string;
  name: string;
  username?: string;
  role: string;
  phone?: string;
  avatar?: string;
}

export interface DeepSearchResponse {
  customers: DeepSearchCustomerItem[];
  free_pool: DeepSearchCustomerItem[];
  reports: DeepSearchReportItem[];
  cold_leads: DeepSearchLeadItem[];
  personnel: DeepSearchPersonnelItem[];
  phoneConflict: DuplicateCheckResult | null;
  meta: {
    query: string;
    normalized_phone?: string | null;
    elapsed_ms: number;
    source: 'directus' | 'memory';
  };
}



