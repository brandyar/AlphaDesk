export interface CustomerContact {
  id: string;
  customer_id: string;
  channel_type: 'mobile' | 'landline' | 'telegram' | 'instagram' | 'email' | 'website' | 'whatsapp' | 'other';
  value: string;
  normalized_value: string;
  contact_name?: string;
  contact_role?: string;
  is_primary: boolean;
  notes?: string;
  date_created: string;
  date_updated: string;
}

export interface Customer {
  id: string;
  tenant_id?: string;
  tenant_name?: string;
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
  next_followup_date: string | null;
  assigned_marketer_id: string | null;
  assigned_marketer_name: string;
  assignment_deadline: string | null;
  assignment_duration_days?: number;
  status: string;
  is_expired?: boolean;
  never_expires?: boolean;
  claimed_from_pool?: boolean;
  claimed_from_pool_at?: string;
  date_created: string;
  date_updated: string;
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
  negotiator_name: string;
  customer_negotiator_name?: string | null;
  negotiation_phone: string;
  report_text: string;
  negotiation_score: number;
  next_followup_date: string | null;
  negotiation_status: string;
  created_by?: string;
  tenant_id?: string;
  date_created: string;
  contract_number?: string | null;
  contract_date?: string | null;
  contract_items?: string | null;
  contract_amount?: number | null;
  commission_type?: ReportCommissionType | string[] | null;
  unit_commission_items?: UnitCommissionItem[] | string | null;
  manual_commission_amount?: number | null;
  approved_commission_amount?: number | null;
  manual_commission_status?: ManualCommissionStatus | null;
  commission_review_note?: string | null;
  commission_reviewed_by?: string | null;
  commission_reviewed_at?: string | null;
}

export interface ColdLead {
  id: string;
  tenant_id?: string;
  phone_number: string;
  contact_name: string;
  source: string;
  status: 'تماس نگرفته' | 'پاسخ نداد' | 'در حال بررسی' | 'تبدیل شده به مشتری' | 'شماره نامعتبر' | string;
  notes: string;
  assigned_to: string;
  assigned_to_id?: string | null;
  assigned_to_name?: string;
  converted_customer_id?: string | null;
  date_created: string;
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
  hourly_logs?: any;
  status?: 'draft' | 'submitted';
  date_created: string;
}

export interface LeaveRequest {
  id: string;
  tenant_id?: string;
  personnel_id: string;
  personnel_name: string;
  leave_type: 'daily' | 'hourly';
  start_date: string;
  end_date?: string | null;
  start_time?: string | null;
  end_time?: string | null;
  hours_count?: number | null;
  days_count?: number | null;
  reason: string;
  status: 'pending' | 'approved' | 'rejected';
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
  status: 'pending' | 'approved' | 'rejected';
  approved_amount?: number | null;
  manager_note?: string | null;
  reviewed_by?: string | null;
  reviewed_at?: string | null;
  date_created: string;
}

export interface PersonnelContactNumber {
  id?: string;
  label: string;
  number: string;
}

export interface PersonnelBankAccount {
  id: string;
  bank_name?: string;
  card_number?: string;
  iban?: string;
  account_number?: string;
  is_default?: boolean;
}

export interface PersonnelPermissions {
  allowed_menus: string[];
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

export interface Personnel {
  id: string;
  personnel_id?: number | null;
  tenant_id?: string;
  tenant_name?: string;
  allowed_tenant_ids?: string[];
  is_super_admin?: boolean;
  is_tenant_owner?: boolean;
  name: string;
  username?: string;
  role: 'super_admin' | 'admin' | 'sales_manager' | 'marketer' | 'office_staff' | 'remote_task' | 'operator' | 'finance' | 'custom' | string;
  email: string;
  phone: string;
  phones?: Array<string | PersonnelContactNumber>;
  emergency_contact_name?: string;
  emergency_contact_phone?: string;
  emergency_contact_relation?: string;
  family_contacts?: any;
  permissions?: PersonnelPermissions;
  never_expire_customers?: boolean;
  profile_image?: string;
  avatar?: string;
  status?: string;
  active?: boolean;
  user_id?: string | null;
  bank_card_number?: string;
  iban?: string;
  bank_accounts?: PersonnelBankAccount[];
  national_id?: string;
}

export interface ProjectSettingsState {
  id?: number;
  ippanel_api?: string;
  ippanel_sender?: string;
  ippanel_line_number?: string;
  free_customers_claim_limit?: number;
  zarinpal_merchant?: string;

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

export type TenantSubscriptionStatus =
  | 'trialing'
  | 'active'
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
  phone?: string;
  address?: string;
  description?: string;
  status: 'active' | 'inactive';
  owner_user_id?: string | null;
  plan_id?: string | number | null;
  current_subscription_id?: string | null;
  subscription_status?: TenantSubscriptionStatus | null;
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
  id: string | number;
  user_id: string;
  tenant_id: string;
  personnel_id?: string | null;
  role: string;
  is_owner?: boolean;
  status: 'active' | 'invited' | 'suspended';
  date_created?: string;
}

export interface SubscriptionPlan {
  id: string | number;
  code: string;
  name: string;
  description?: string;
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
  max_personnel: number;
  max_customers: number | null;
  max_storage_mb?: number | null;
  enabled_modules: string[];
  features_list: string[];
  is_public: boolean;
  is_active: boolean;
  sort_order: number;
}

export interface SubscriptionRecord {
  id: string;
  tenant_id: string | number;
  plan_id: string | number;
  billing_cycle: BillingCycle;
  status: 'trialing' | 'active' | 'grace_period' | 'expired' | 'cancelled' | 'upgraded';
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
  id: string | number;
  code: string;
  discount_type: 'percent' | 'fixed';
  value: number;
  applies_to?: DiscountAppliesTo;
  max_discount_amount?: number | null;
  usage_limit?: number | null;
  used_count: number;
  valid_from?: string | null;
  valid_until?: string | null;
  applicable_plan_ids?: Array<string | number> | null;
  is_active: boolean;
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
  buyer_name: string;
  buyer_email: string;
  buyer_phone: string;
  gateway: 'zarinpal' | 'zibal' | 'payping' | 'manual_transfer';
  authority?: string | null;
  ref_id?: string | null;
  card_pan?: string | null;
  subscription_amount?: number;
  setup_fee_amount?: number;
  base_amount: number;
  discount_code_id?: string | number | null;
  discount_amount: number;
  tax_amount: number;
  final_amount: number;
  status: 'pending' | 'paid' | 'failed' | 'cancelled' | 'refunded';
  provisioning_status: 'not_started' | 'in_progress' | 'completed' | 'failed';
  provisioning_error?: string | null;
  checkout_payload?: Record<string, any> | null;
  gateway_response?: Record<string, any> | null;
  paid_at?: string | null;
  verified_at?: string | null;
  date_created?: string;
}

export interface TenantSettingsState {
  id?: string | number;
  tenant_id: string;
  sms_phones?: string[];
  enable_unit_sales_commission?: boolean;
  unit_commission_catalog?: any[];
  date_created?: string;
  date_updated?: string;
}

export interface RequestUserContext {
  userId: string;
  personnelId: string;
  userRole: string;
  roleId: string;
  isSuperAdmin: boolean;
  isAdmin: boolean;
  isTenantOwner?: boolean;
  isPersonnelAdmin?: boolean;
  canViewAllCustomers?: boolean;
  reportViewScope?: 'all' | 'own_only' | 'specific_personnel';
  visibleReportPersonnelIds?: string[];
  allowedTenantIds: string[];
  userName: string;
  userEmail: string;
  tenantId: string;
  isAuthenticated: boolean;
  isSessionRevoked: boolean;
  isDayExpired?: boolean;
  isInactive?: boolean;
}

export interface CommissionTier {
  from_amount: number;
  to_amount: number | null;
  rate_percent: number;
}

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
  salary_type: 'fixed' | 'commission' | 'fixed_plus_commission';
  base_salary: number;
  commission_model?: 'flat' | 'tiered';
  flat_rate_percent?: number;
  tiered_calculation_mode?: 'marginal' | 'retroactive';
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


