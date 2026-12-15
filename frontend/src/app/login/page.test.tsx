import React from "react";
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";

const {
  mockPush,
  mockSignInWithPassword,
  mockSignUp,
  mockSignOut,
  mockApiGet,
  mockApiPost,
  mockClearTokenCache,
  mockToastError,
  mockToastSuccess,
} = vi.hoisted(() => ({
  mockPush: vi.fn(),
  mockSignInWithPassword: vi.fn(),
  mockSignUp: vi.fn(),
  mockSignOut: vi.fn(),
  mockApiGet: vi.fn(),
  mockApiPost: vi.fn(),
  mockClearTokenCache: vi.fn(),
  mockToastError: vi.fn(),
  mockToastSuccess: vi.fn(),
}));

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: mockPush }),
}));

vi.mock("next/link", () => ({
  default: ({ children, href }: { children: React.ReactNode; href: string }) => (
    <a href={href}>{children}</a>
  ),
}));

vi.mock("@/lib/supabase", () => ({
  supabase: {
    auth: {
      signInWithPassword: mockSignInWithPassword,
      signUp: mockSignUp,
      signOut: mockSignOut,
    },
  },
}));

vi.mock("@/lib/api", () => ({
  api: {
    get: mockApiGet,
    post: mockApiPost,
  },
  clearTokenCache: mockClearTokenCache,
}));

vi.mock("@/components/ui/Toast", () => ({
  useToast: () => ({
    error: mockToastError,
    success: mockToastSuccess,
  }),
}));

import LoginPage from "./page";

describe("LoginPage role dropdown", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockSignOut.mockResolvedValue({ error: null });
  });

  it("defaults to Advisor on sign in and signs out on role mismatch", async () => {
    mockSignInWithPassword.mockResolvedValue({
      data: { user: { id: "u1", user_metadata: {} } },
      error: null,
    });
    mockApiGet.mockResolvedValue({ id: "u1", role: "client" });

    render(<LoginPage />);

    const select = screen.getByLabelText("I am signing in as") as HTMLSelectElement;
    expect(select.value).toBe("Advisor");

    fireEvent.change(screen.getByLabelText("Email Address"), {
      target: { value: "client@example.com" },
    });
    fireEvent.change(screen.getByLabelText("Password"), {
      target: { value: "validpassword123" },
    });
    fireEvent.click(screen.getByRole("button", { name: /sign in to workspace/i }));

    await waitFor(() => {
      expect(mockSignOut).toHaveBeenCalledTimes(1);
    });

    expect(
      screen.getByText("This account is not a Advisor account. Pick the right role.")
    ).toBeInTheDocument();
    expect(mockPush).not.toHaveBeenCalled();
  });

  it("allows platform_admin to sign in through Firm and redirects to /platform/firms", async () => {
    mockSignInWithPassword.mockResolvedValue({
      data: { user: { id: "admin-1", user_metadata: {} } },
      error: null,
    });
    mockApiGet.mockResolvedValue({ id: "admin-1", role: "platform_admin" });

    render(<LoginPage />);

    fireEvent.change(screen.getByLabelText("I am signing in as"), {
      target: { value: "Firm" },
    });
    fireEvent.change(screen.getByLabelText("Email Address"), {
      target: { value: "admin@example.com" },
    });
    fireEvent.change(screen.getByLabelText("Password"), {
      target: { value: "validpassword123" },
    });
    fireEvent.click(screen.getByRole("button", { name: /sign in to workspace/i }));

    await waitFor(() => {
      expect(mockPush).toHaveBeenCalledWith("/platform/firms");
    });
    expect(mockSignOut).not.toHaveBeenCalled();
  });

  it("disables Create Account form when Client is selected", () => {
    render(<LoginPage />);

    fireEvent.click(screen.getByRole("button", { name: /create account/i }));
    fireEvent.change(screen.getByLabelText("Create account as"), {
      target: { value: "Client" },
    });

    expect(
      screen.getByText(
        "Client accounts are created by your advisor. Ask them for a temporary password, then use Sign in."
      )
    ).toBeInTheDocument();
    expect(screen.getByLabelText("Email Address")).toBeDisabled();
    expect(screen.getByLabelText("Password")).toBeDisabled();
    expect(screen.getByRole("button", { name: /register as advisor/i })).toBeDisabled();
  });

  it("validates password min 10 chars and registers firm on Firm signup", async () => {
    mockSignUp.mockResolvedValue({
      data: { session: { access_token: "new-token" } },
      error: null,
    });
    mockApiPost.mockResolvedValue({
      firm_id: "firm-1",
      firm_name: "Acme Wealth",
      role: "firm_admin",
    });

    render(<LoginPage />);

    fireEvent.click(screen.getByRole("button", { name: /create account/i }));
    fireEvent.change(screen.getByLabelText("Create account as"), {
      target: { value: "Firm" },
    });
    fireEvent.change(screen.getByLabelText("Firm Name"), {
      target: { value: "Acme Wealth" },
    });
    fireEvent.change(screen.getByLabelText("Full Name"), {
      target: { value: "Asha Mehta" },
    });
    fireEvent.change(screen.getByLabelText("Email Address"), {
      target: { value: "asha@acmewealth.com" },
    });
    fireEvent.change(screen.getByLabelText("Password"), {
      target: { value: "short" },
    });

    fireEvent.submit(
      screen.getByRole("button", { name: /register firm/i }).closest("form")!
    );

    expect(
      screen.getByText("Password must be at least 10 characters.")
    ).toBeInTheDocument();
    expect(mockSignUp).not.toHaveBeenCalled();

    fireEvent.change(screen.getByLabelText("Password"), {
      target: { value: "strongpassword10" },
    });
    fireEvent.submit(
      screen.getByRole("button", { name: /register firm/i }).closest("form")!
    );

    await waitFor(() => {
      expect(mockApiPost).toHaveBeenCalledWith("/v1/auth/register-firm", {
        firm_name: "Acme Wealth",
        full_name: "Asha Mehta",
      });
    });
    expect(mockPush).toHaveBeenCalledWith("/dashboard");
  });
});
