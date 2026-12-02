/**
 * Utility helpers for the client portal.
 * Ensures consistent Indian Rupee formatting, human-friendly dates,
 * and eliminates technical IDs/raw JSON leaks from UI displays.
 */

export function formatRupees(amount?: number | null): string {
  if (amount === undefined || amount === null || isNaN(amount)) {
    return "₹0";
  }
  return new Intl.NumberFormat("en-IN", {
    style: "currency",
    currency: "INR",
    maximumFractionDigits: 0,
  }).format(amount);
}

export function formatPortalDate(dateStr?: string | null): string {
  if (!dateStr) return "Not scheduled";
  try {
    const d = new Date(dateStr);
    if (isNaN(d.getTime())) return dateStr;
    return new Intl.DateTimeFormat("en-IN", {
      day: "numeric",
      month: "short",
      year: "numeric",
    }).format(d);
  } catch {
    return dateStr;
  }
}

export function formatPortalDateTime(dateStr?: string | null): string {
  if (!dateStr) return "Recent";
  try {
    const d = new Date(dateStr);
    if (isNaN(d.getTime())) return dateStr;
    return new Intl.DateTimeFormat("en-IN", {
      day: "numeric",
      month: "short",
      year: "numeric",
      hour: "numeric",
      minute: "2-digit",
      hour12: true,
    }).format(d);
  } catch {
    return dateStr;
  }
}

export function humanizeRequestType(type?: string): string {
  if (!type) return "General Request";
  const map: Record<string, string> = {
    statement: "Account Statement",
    kyc_update: "KYC & Profile Update",
    redemption_query: "Redemption Inquiry",
    bank_change: "Bank Account Change",
    nominee_update: "Nominee Update",
    portfolio_review: "Portfolio Review",
    sip_modification: "SIP Change Request",
    general: "General Inquiry",
  };
  return map[type.toLowerCase()] || type.replace(/[_-]/g, " ").replace(/\b\w/g, (c) => c.toUpperCase());
}

export function humanizeStatus(status?: string): {
  label: string;
  variant: "success" | "pending" | "info" | "danger" | "default";
} {
  const norm = (status || "").toLowerCase();
  if (norm === "open" || norm === "pending" || norm === "awaiting") {
    return { label: "In Review", variant: "pending" };
  }
  if (norm === "resolved" || norm === "completed" || norm === "active" || norm === "verified") {
    return { label: "Completed", variant: "success" };
  }
  if (norm === "in_progress" || norm === "processing") {
    return { label: "In Progress", variant: "info" };
  }
  if (norm === "rejected" || norm === "cancelled" || norm === "closed") {
    return { label: "Closed", variant: "default" };
  }
  return {
    label: (status || "Submitted").replace(/[_-]/g, " ").replace(/\b\w/g, (c) => c.toUpperCase()),
    variant: "info",
  };
}

export function humanizePriority(priority?: string): {
  label: string;
  variant: "info" | "pending" | "danger" | "default";
} {
  const norm = (priority || "").toLowerCase();
  if (norm === "high") return { label: "High Priority", variant: "danger" };
  if (norm === "medium") return { label: "Standard", variant: "pending" };
  return { label: "Normal", variant: "default" };
}
