import { supabase } from "./supabase";

export const API_BASE_URL = process.env.NEXT_PUBLIC_API_BASE_URL || "http://localhost:8000";

export class ApiError extends Error {
  status: number;
  data: any;
  constructor(status: number, message: string, data?: any) {
    super(message);
    this.name = "ApiError";
    this.status = status;
    this.data = data;
  }
}

export function formatErrorDetail(
  detail: unknown,
  fallback = "An unexpected error occurred"
): string {
  if (typeof detail === "string") {
    return detail.trim() || fallback;
  }
  if (Array.isArray(detail)) {
    const parts = detail
      .map((item) => {
        if (typeof item === "string") return item;
        if (item && typeof item === "object") {
          const obj = item as Record<string, any>;
          if (typeof obj.msg === "string") {
            const loc = Array.isArray(obj.loc)
              ? obj.loc.filter((part) => !["body", "query", "path"].includes(String(part)))
              : [];
            const field = loc.length > 0 ? String(loc[loc.length - 1]) : "";
            return field ? `${field}: ${obj.msg}` : obj.msg;
          }
          try {
            return JSON.stringify(obj);
          } catch {
            return fallback;
          }
        }
        return String(item);
      })
      .filter(Boolean);
    return parts.length > 0 ? parts.join("; ") : fallback;
  }
  if (detail && typeof detail === "object") {
    if (detail instanceof Error) {
      return formatErrorDetail(detail.message, fallback);
    }
    const obj = detail as Record<string, any>;
    if ("detail" in obj && obj.detail !== undefined) {
      return formatErrorDetail(obj.detail, fallback);
    }
    if ("message" in obj && obj.message !== undefined) {
      return formatErrorDetail(obj.message, fallback);
    }
    try {
      return JSON.stringify(obj);
    } catch {
      return fallback;
    }
  }
  if (detail === null || detail === undefined) {
    return fallback;
  }
  return String(detail);
}

// ── Token cache ────────────────────────────────────────────────────────────
let _cachedToken: string | null = null;
let _tokenExpiry = 0;
let _tokenPromise: Promise<string | null> | null = null;

async function getToken(): Promise<string | null> {
  const now = Date.now();
  if (_cachedToken && now < _tokenExpiry) return _cachedToken;
  if (_tokenPromise) return _tokenPromise;

  _tokenPromise = supabase.auth
    .getSession()
    .then(({ data: { session } }) => {
      _cachedToken = session?.access_token ?? null;
      // Supabase tokens are valid for 1 hour; cache for 55 minutes to be safe
      _tokenExpiry = _cachedToken ? Date.now() + 55 * 60 * 1000 : 0;
      return _cachedToken;
    })
    .finally(() => {
      _tokenPromise = null;
    });

  return _tokenPromise;
}

export function clearTokenCache() {
  _cachedToken = null;
  _tokenExpiry = 0;
  _tokenPromise = null;
}

// ── SWR-style GET cache ────────────────────────────────────────────────────
interface CacheEntry<T> {
  data: T;
  fetchedAt: number;
  promise?: Promise<T>;
}

const _cache = new Map<string, CacheEntry<any>>();
const GET_CACHE_TTL_MS = 30_000; // 30 s

/** Returns stale data immediately (if available) while a background refresh runs. */
function getCached<T>(key: string): T | undefined {
  const entry = _cache.get(key);
  if (entry && Date.now() - entry.fetchedAt < GET_CACHE_TTL_MS) return entry.data;
  return undefined;
}

function setCache<T>(key: string, data: T) {
  _cache.set(key, { data, fetchedAt: Date.now() });
}

/** Invalidate cache entries whose key starts with the given prefix. */
export function invalidateCache(prefix: string) {
  for (const key of Array.from(_cache.keys())) {
    if (key.startsWith(prefix)) _cache.delete(key);
  }
}

export function clearAllCache() {
  _cache.clear();
}

// ── In-flight deduplication for GET requests ────────────────────────────────
const _inflight = new Map<string, Promise<any>>();

// ── Core fetch ─────────────────────────────────────────────────────────────
async function request<T>(endpoint: string, options: RequestInit = {}): Promise<T> {
  const token = await getToken();
  const url = `${API_BASE_URL}${endpoint.startsWith("/") ? endpoint : `/${endpoint}`}`;

  const headers = new Headers(options.headers || {});
  if (!headers.has("Content-Type") && !(options.body instanceof FormData)) {
    headers.set("Content-Type", "application/json");
  }
  if (token) headers.set("Authorization", `Bearer ${token}`);

  const response = await fetch(url, { ...options, headers });

  if (response.status === 401) {
    clearTokenCache();
    try { await supabase.auth.signOut(); } catch {}
    if (typeof window !== "undefined" && !window.location.pathname.startsWith("/login")) {
      window.location.href = "/login";
    }
    throw new ApiError(401, "Session expired. Please sign in again.");
  }

  if (!response.ok) {
    let errMessage = `HTTP ${response.status} error`;
    let errData: any = null;
    try {
      errData = await response.json();
      const rawDetail =
        errData && typeof errData === "object"
          ? errData.detail ?? errData.message ?? errData
          : errData;
      errMessage = formatErrorDetail(rawDetail, errMessage);
    } catch {}
    throw new ApiError(response.status, errMessage, errData);
  }

  if (response.status === 204) return {} as T;
  return response.json();
}

// ── Cached GET with SWR semantics ───────────────────────────────────────────
async function cachedGet<T>(endpoint: string, options?: RequestInit): Promise<T> {
  const key = endpoint;
  const now = Date.now();
  const entry = _cache.get(key);

  // If entry exists and is within TTL (30s), return cached immediately without refetching
  if (entry && now - entry.fetchedAt < GET_CACHE_TTL_MS) {
    return entry.data;
  }

  // Deduplicate in-flight requests
  if (_inflight.has(key)) {
    return _inflight.get(key)!;
  }

  const p = request<T>(endpoint, { ...options, method: "GET" })
    .then((data) => {
      setCache(key, data);
      _inflight.delete(key);
      return data;
    })
    .catch((err) => {
      _inflight.delete(key);
      throw err;
    });

  _inflight.set(key, p);

  // If we have stale data (older than 30s), return stale immediately while background revalidation runs
  if (entry) {
    return entry.data;
  }

  return p;
}

export const api = {
  get: <T>(endpoint: string, options?: RequestInit) => cachedGet<T>(endpoint, options),

  post: <T>(endpoint: string, body?: any, options?: RequestInit) => {
    invalidateCache(endpoint.split("?")[0].replace(/\/[0-9a-f-]{36}.*$/, "")); // invalidate related list
    return request<T>(endpoint, {
      ...options,
      method: "POST",
      body: body instanceof FormData ? body : JSON.stringify(body),
    });
  },

  put: <T>(endpoint: string, body?: any, options?: RequestInit) => {
    invalidateCache(endpoint.split("?")[0].replace(/\/[0-9a-f-]{36}.*$/, ""));
    return request<T>(endpoint, {
      ...options,
      method: "PUT",
      body: body instanceof FormData ? body : JSON.stringify(body),
    });
  },

  patch: <T>(endpoint: string, body?: any, options?: RequestInit) => {
    invalidateCache(endpoint.split("?")[0].replace(/\/[0-9a-f-]{36}.*$/, ""));
    return request<T>(endpoint, {
      ...options,
      method: "PATCH",
      body: body instanceof FormData ? body : JSON.stringify(body),
    });
  },

  delete: <T>(endpoint: string, options?: RequestInit) => {
    invalidateCache(endpoint.split("?")[0].replace(/\/[0-9a-f-]{36}.*$/, ""));
    return request<T>(endpoint, { ...options, method: "DELETE" });
  },
};
