import React from 'react';
import { render, screen, waitFor } from '@testing-library/react';
import { describe, it, expect, vi, beforeEach } from 'vitest';

// We test the result display only. We mock the page and render result state directly.
// Since the page is a single component with internal state, we test via the full render
// + direct state manipulation through a wrapper.

vi.mock('@/components/auth/AuthGuard', () => ({
  AuthGuard: ({ children }: { children: React.ReactNode }) => <>{children}</>,
}));

vi.mock('@/components/layout/AppShell', () => ({
  AppShell: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
}));

vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn() }),
  usePathname: () => '/import',
}));

vi.mock('@/components/ui/Toast', () => ({
  useToast: () => ({
    error: vi.fn(),
    success: vi.fn(),
    info: vi.fn(),
    warning: vi.fn(),
  }),
}));

vi.mock('@/lib/api', () => ({
  api: {
    get: vi.fn(),
    post: vi.fn(),
  },
  ApiError: class extends Error {
    status: number;
    data: any;
    constructor(status: number, message: string) {
      super(message);
      this.status = status;
    }
  },
}));

import { api } from '@/lib/api';
import ImportPage from './page';

describe('Import Page Result Cards', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('renders zero values as "0", not blank, and shows Completed status pill', async () => {
    // Mock the auditor run to return zero values
    vi.mocked(api.post).mockResolvedValueOnce({
      run_id: 'run-zero-1',
      status: 'completed',
      rows_read: 10,
      auto_applied: 10,
      queued: 0,
      duplicates_skipped: 0,
      duplicates_in_file: 0,
      duplicates_existing: 0,
      rows_failed: 0,
      ai_calls: 0,
      ai_unavailable_rows: 0,
      duration_seconds: 1.5,
      time_budget_hit: false,
      commission_totals: { upfront: 0, trail: 0, clawback: 0, net: 0 },
    });

    render(<ImportPage />);

    // Simulate file selection by finding the file input
    const fileInput = document.querySelector('input[type="file"]') as HTMLInputElement;
    const mockFile = new File(['test content'], 'test.csv', { type: 'text/csv' });
    Object.defineProperty(fileInput, 'files', { value: [mockFile] });
    fileInput.dispatchEvent(new Event('change', { bubbles: true }));

    // Click the Execute button
    await waitFor(() => {
      const executeBtn = screen.getByRole('button', { name: /Execute AgentAuditor/i });
      expect(executeBtn).toBeInTheDocument();
      executeBtn.click();
    });

    // Wait for results
    await waitFor(() => {
      expect(screen.getByText('Completed')).toBeInTheDocument();
    });

    // Check that zero values render as "0"
    expect(screen.getByTestId('queued').textContent).toBe('0');
    expect(screen.getByTestId('duplicates-skipped').textContent).toBe('0');
    expect(screen.getByTestId('auto-applied').textContent).toBe('10');
    expect(screen.getByTestId('rows-read').textContent).toBe('10');

    // Should NOT show "Review Ambiguities" link since queued = 0
    expect(screen.queryByText(/Review Ambiguities/i)).not.toBeInTheDocument();
  });

  it('renders typical values with Partial status, review queue link, duplicate breakdown', async () => {
    vi.mocked(api.post).mockResolvedValueOnce({
      run_id: 'run-typical-1',
      status: 'partial',
      rows_read: 100,
      auto_applied: 60,
      queued: 15,
      duplicates_skipped: 20,
      duplicates_in_file: 8,
      duplicates_existing: 12,
      rows_failed: 5,
      ai_calls: 25,
      ai_unavailable_rows: 3,
      duration_seconds: 12.34,
      time_budget_hit: true,
      commission_totals: { upfront: 15000, trail: 5000, clawback: 1200, net: 18800 },
    });

    render(<ImportPage />);

    const fileInput = document.querySelector('input[type="file"]') as HTMLInputElement;
    const mockFile = new File(['data'], 'rta_feed.csv', { type: 'text/csv' });
    Object.defineProperty(fileInput, 'files', { value: [mockFile] });
    fileInput.dispatchEvent(new Event('change', { bubbles: true }));

    await waitFor(() => {
      screen.getByRole('button', { name: /Execute AgentAuditor/i }).click();
    });

    await waitFor(() => {
      expect(screen.getByText('Partial')).toBeInTheDocument();
    });

    // Metrics
    expect(screen.getByTestId('rows-read').textContent).toBe('100');
    expect(screen.getByTestId('auto-applied').textContent).toBe('60');
    expect(screen.getByTestId('queued').textContent).toBe('15');
    expect(screen.getByTestId('duplicates-skipped').textContent).toBe('20');

    // Duplicate breakdown
    expect(screen.getByTestId('duplicates-in-file').textContent).toBe('8');
    expect(screen.getByTestId('duplicates-existing').textContent).toBe('12');
    expect(screen.getByTestId('rows-failed').textContent).toBe('5');
    expect(screen.getByTestId('ai-unavailable').textContent).toBe('3');

    // Review queue link present for queued > 0
    expect(screen.getByText(/Review Ambiguities \(15\)/i)).toBeInTheDocument();

    // Time budget notice
    expect(screen.getByText(/Time budget exceeded/i)).toBeInTheDocument();
  });

  it('shows "All rows were already imported" note when every row is a duplicate', async () => {
    vi.mocked(api.post).mockResolvedValueOnce({
      run_id: 'run-alldup-1',
      status: 'completed',
      rows_read: 50,
      auto_applied: 0,
      queued: 0,
      duplicates_skipped: 50,
      duplicates_in_file: 10,
      duplicates_existing: 40,
      rows_failed: 0,
      ai_calls: 2,
      ai_unavailable_rows: 0,
      duration_seconds: 3.0,
      time_budget_hit: false,
      commission_totals: { upfront: 0, trail: 0, clawback: 0, net: 0 },
    });

    render(<ImportPage />);

    const fileInput = document.querySelector('input[type="file"]') as HTMLInputElement;
    const mockFile = new File(['data'], 'dup.csv', { type: 'text/csv' });
    Object.defineProperty(fileInput, 'files', { value: [mockFile] });
    fileInput.dispatchEvent(new Event('change', { bubbles: true }));

    await waitFor(() => {
      screen.getByRole('button', { name: /Execute AgentAuditor/i }).click();
    });

    await waitFor(() => {
      expect(screen.getByText(/All rows were already imported/i)).toBeInTheDocument();
    });

    expect(screen.getByTestId('duplicates-skipped').textContent).toBe('50');
    expect(screen.getByTestId('auto-applied').textContent).toBe('0');
  });
});
