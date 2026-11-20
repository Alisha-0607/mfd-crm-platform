import { describe, it, expect, vi, beforeEach } from "vitest";

// Mock supabase before importing api
vi.mock("./supabase", () => ({
  supabase: {
    auth: {
      getSession: vi.fn().mockResolvedValue({ data: { session: { access_token: "test-token" } } }),
      signOut: vi.fn().mockResolvedValue({}),
    },
  },
}));

// Mock global fetch
const mockFetch = vi.fn();
global.fetch = mockFetch;

beforeEach(() => {
  vi.clearAllMocks();
  mockFetch.mockResolvedValue({
    ok: true,
    status: 200,
    json: async () => ({ items: [], total: 0 }),
  });
});

describe("api cache", () => {
  it("deduplicates concurrent requests to the same endpoint", async () => {
    // Import fresh module
    const { api, clearAllCache } = await import("./api");
    clearAllCache();

    // Start two concurrent requests to the same endpoint
    const [r1, r2] = await Promise.all([
      api.get("/v1/clients"),
      api.get("/v1/clients"),
    ]);

    // Should have only made one real fetch call (deduplicated)
    expect(mockFetch).toHaveBeenCalledTimes(1);
    expect(r1).toEqual(r2);
  });

  it("returns cached data for requests within TTL", async () => {
    const { api, clearAllCache } = await import("./api");
    clearAllCache();

    await api.get("/v1/dashboard/summary");
    // Second call within 30s should use cache
    await api.get("/v1/dashboard/summary");

    expect(mockFetch).toHaveBeenCalledTimes(1);
  });

  it("invalidates cache on mutation", async () => {
    const { api, clearAllCache } = await import("./api");
    clearAllCache();

    mockFetch.mockResolvedValue({ ok: true, status: 200, json: async () => ({ id: "1" }) });

    // Warm cache
    await api.get("/v1/clients");
    expect(mockFetch).toHaveBeenCalledTimes(1);

    // POST should invalidate
    mockFetch.mockResolvedValue({ ok: true, status: 201, json: async () => ({ id: "2" }) });
    await api.post("/v1/clients", { name: "Test" });

    // GET again should refetch
    mockFetch.mockResolvedValue({ ok: true, status: 200, json: async () => ({ items: [], total: 0 }) });
    await api.get("/v1/clients");

    expect(mockFetch).toHaveBeenCalledTimes(3); // initial get + post + get after invalidation
  });

  it("token cache avoids calling getSession on every request", async () => {
    const { supabase } = await import("./supabase");
    const { api, clearAllCache, clearTokenCache } = await import("./api");
    clearAllCache();
    clearTokenCache();

    mockFetch.mockResolvedValue({ ok: true, status: 200, json: async () => ({}) });

    await api.get("/v1/me");
    await api.get("/v1/me");

    // getSession should only be called once due to token caching
    expect(supabase.auth.getSession).toHaveBeenCalledTimes(1);
  });
});
