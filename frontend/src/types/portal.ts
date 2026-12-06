export interface PortalSummary {
  net_worth: number;
  allocation: Array<{
    scheme_name: string;
    value: number;
    weight_pct: number;
  }>;
  next_sip_date: string | null;
  next_premium_date: string | null;
  nav_as_of?: string | null;
}

export interface PortalHoldingItem {
  holding_id: string;
  folio_number: string;
  isin: string;
  amc_code: string;
  scheme_name: string;
  total_units: number;
  current_nav: number;
  valuation_timestamp?: string;
  created_at?: string;
  updated_at?: string;
}

export interface PortalHoldingsResponse {
  items: PortalHoldingItem[];
  total: number;
}

export interface PortalSipItem {
  id?: string;
  sip_id?: string;
  client_id?: string;
  scheme_name: string;
  amount: number;
  frequency: string;
  sip_day?: number;
  next_execution_date?: string;
  status: string;
  start_date?: string;
  end_date?: string;
}

export interface PortalSipsResponse {
  items: PortalSipItem[];
  total: number;
}

export interface PortalDocumentItem {
  id: string;
  document_type: string;
  file_name: string;
  storage_url?: string;
  uploaded_at?: string;
  created_at?: string;
}

export interface PortalDocumentsResponse {
  items: PortalDocumentItem[];
  total: number;
  page: number;
  limit: number;
}

export interface PortalServiceRequestItem {
  id: string;
  client_id?: string;
  advisor_id?: string;
  request_type: string;
  description: string;
  priority: "low" | "medium" | "high";
  status: string;
  created_at: string;
  updated_at?: string;
}

export interface PortalRequestsResponse {
  items: PortalServiceRequestItem[];
  total: number;
  page: number;
  limit: number;
}

export interface PortalProfileData {
  client_id: string;
  advisor_id?: string;
  full_name: string;
  email?: string;
  mobile_number?: string;
  risk_profile?: string;
  kyc_status?: string;
  created_at?: string;
  updated_at?: string;
}

export interface PortalChatResponseData {
  reply: string;
  intent?: string;
  status: string;
}
