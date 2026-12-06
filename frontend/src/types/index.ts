export type RiskProfile = "Aggressive" | "Moderate" | "Conservative" | "Unassigned";
export type KYCStatus = "Verified" | "Pending" | "Rejected";
export type CommissionType = "upfront" | "trail" | "clawback";
export type OpportunityStatus = "new" | "dismissed" | "done";
export type ReviewQueueStatus = "pending" | "approved" | "rejected" | "resolved";

export interface UserProfile {
  id: string;
  full_name: string;
  email: string;
  role: string;
  created_at?: string;
  updated_at?: string;
}

export type PortalStatus = "not_invited" | "invited" | "active";

export interface ClientProfile {
  client_id: string;
  advisor_id: string;
  firm_id?: string | null;
  auth_user_id?: string | null;
  portal_status?: PortalStatus;
  full_name: string;
  email?: string;
  mobile_number?: string;
  risk_profile: RiskProfile;
  kyc_status: KYCStatus;
  created_at: string;
  updated_at?: string;
}

export interface ClientListResponse {
  items: ClientProfile[];
  total: number;
  page: number;
  limit: number;
}

export interface MutualFundHolding {
  holding_id: string;
  client_id: string;
  folio_number: string;
  isin: string;
  amc_code: string;
  scheme_name: string;
  total_units: number;
  current_nav: number;
  valuation_timestamp: string;
}

export interface Transaction {
  txn_id: string;
  client_id: string;
  folio_number: string;
  isin: string;
  txn_type: string;
  units: number;
  amount: number;
  nav: number;
  txn_date: string;
  source_file?: string;
  match_confidence?: number;
  created_at?: string;
}

export interface CommissionRecord {
  id: string;
  advisor_id: string;
  txn_id?: string;
  commission_type: CommissionType;
  amount: number;
  period: string;
  created_at: string;
  updated_at?: string;
}

export interface CommissionTotals {
  upfront: number;
  trail: number;
  clawback: number;
  net: number;
}

export interface CommissionListResponse {
  items: CommissionRecord[];
  totals: CommissionTotals;
  total: number;
  page: number;
  limit: number;
}

export interface CommissionRule {
  id: string;
  advisor_id?: string | null;
  amc_code: string;
  upfront_pct: number;
  trail_pct_annual: number;
  clawback_window_days: number;
  is_active: boolean;
  created_at?: string;
  updated_at?: string;
}

export interface ReviewQueueItem {
  id: string;
  source_table: string;
  source_id: string;
  reason: string;
  confidence: number;
  status: ReviewQueueStatus;
  advisor_id?: string;
  suggested_client_id?: string;
  payload?: any;
  created_at: string;
  updated_at?: string;
}

export interface InteractionVector {
  interaction_id: string;
  client_id: string;
  channel_source: "InAppChat" | "WhatsApp" | "VoiceCall" | "Email";
  raw_content_text: string;
  summary_json?: {
    topics?: string[];
    action_items?: string[];
    summary?: string;
  };
  interaction_sentiment?: "Positive" | "Neutral" | "Negative";
  logged_timestamp: string;
}

export interface Opportunity {
  id: string;
  advisor_id: string;
  client_id: string;
  opportunity_type: string;
  reason: string;
  suggested_message: string;
  status: OpportunityStatus;
  created_at: string;
  updated_at?: string;
}

export interface AgentRun {
  id: string;
  advisor_id: string;
  agent_name: string;
  status: "running" | "completed" | "failed" | "partial";
  input_summary?: any;
  result_summary?: any;
  started_at: string;
  finished_at?: string;
  step_trace?: any[];
  steps?: any[];
}

export interface ChatHistoryMessage {
  id: string;
  firm_id?: string;
  client_id?: string;
  advisor_id?: string;
  role: "user" | "assistant";
  text: string;
  created_at: string;
}

export interface ChatHandoffItem {
  id: string;
  client_id?: string;
  advisor_id?: string;
  client_name?: string;
  text: string;
  reason?: string;
  status: string;
  created_at: string;
}

export interface ApiKeyItem {
  id: string;
  name: string;
  is_active: boolean;
  created_at: string;
  last_used_at?: string | null;
  key?: string; // Plain key shown strictly once on creation
}

export interface DashboardSummary {
  total_assets_under_management: number;
  total_aum: number;
  client_count: number;
  pending_reviews: number;
  new_opportunities: number;
  commission_total_this_month: number;
  commission_this_month: number;
  assets_series_6m: { month: string; aum: number }[];
  commission_series_6m: { month: string; amount: number }[];
  last_10_agent_runs: AgentRun[];
  nav_as_of?: string | null;
}

export interface DeveloperProposal {
  id: string;
  request_text: string;
  status: "pending_review" | "approved" | "rejected" | "merged" | "failed" | string;
  attempts: number;
  branch_name?: string;
  pr_url?: string;
  diff_preview?: string;
  check_results?: {
    lint?: boolean;
    tests?: boolean;
    security?: boolean;
    report?: string;
    rejection_reason?: string;
    [key: string]: any;
  };
  rejection_reason?: string;
  created_at?: string;
}

export interface PendingAction {
  id: string;
  advisor_id: string;
  client_id?: string;
  actor: "client" | "advisor";
  action_type: string;
  payload: any;
  status: "awaiting_confirmation" | "confirmed" | "cancelled" | "expired";
  expires_at?: string;
  created_at: string;
  resolved_at?: string;
}

export interface FirmItem {
  id: string;
  name: string;
  plan?: string | null;
  is_active: boolean;
  created_at?: string | null;
}

export interface FirmListResponse {
  items: FirmItem[];
  total: number;
}

export interface FirmUsageItem {
  firm_id: string;
  firm_name: string;
  api_calls: number;
  ai_calls: number;
  imports: number;
  active_users: number;
}

export interface PlatformUsageResponse {
  items: FirmUsageItem[];
}

export interface AgentLastRun {
  agent_name: string;
  last_run_at: string | null;
  last_status: string | null;
}

export interface PlatformHealthResponse {
  database: string;
  cache: string;
  agent_last_runs: AgentLastRun[];
  errors_last_24h: number;
}

