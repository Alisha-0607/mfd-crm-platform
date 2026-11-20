import React from 'react';
import { render, screen, waitFor, fireEvent } from '@testing-library/react';
import { describe, it, expect, vi, beforeEach } from 'vitest';

vi.mock('@/components/auth/AuthGuard', () => ({
  AuthGuard: ({ children }: { children: React.ReactNode }) => <>{children}</>,
}));

vi.mock('@/components/layout/AppShell', () => ({
  AppShell: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
}));

vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn() }),
  usePathname: () => '/ai-builder',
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
import AIBuilderPage from './page';

describe('AI Builder Page', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(api.get).mockImplementation(async (url: string) => {
      if (url.includes('/dashboard/summary')) {
        return { pending_reviews: 0 } as any;
      }
      return [] as any;
    });
  });

  it('renders empty state when there are no proposals (no sample or hard-coded data)', async () => {
    vi.mocked(api.get).mockImplementation(async (url: string) => {
      if (url.includes('/developer/proposals')) {
        return [];
      }
      return {} as any;
    });

    render(<AIBuilderPage />);

    await waitFor(() => {
      expect(screen.getByText('No proposals yet')).toBeInTheDocument();
    });

    // Verify hard-coded sample proposal is not present
    expect(screen.queryByText(/quarterly SIP performance attribution/i)).not.toBeInTheDocument();
    expect(screen.queryByText('prop-01')).not.toBeInTheDocument();
    expect(screen.queryByText('feature/quarterly-sip-attribution')).not.toBeInTheDocument();
    expect(screen.queryByTestId('pr-link')).not.toBeInTheDocument();

    // Verify explanatory text matches reality
    expect(screen.getByTestId('explanatory-text')).toHaveTextContent(
      /Requests are checked by path rules and an AST scanner, formatted and linted \(black, flake8, bandit\) on text only, tests run on GitHub CI on the pull request, and a human approves\./i
    );
  });

  it('populates textarea when clicking example chips', async () => {
    vi.mocked(api.get).mockImplementation(async (url: string) => {
      if (url.includes('/developer/proposals')) {
        return [];
      }
      return {} as any;
    });

    render(<AIBuilderPage />);

    await waitFor(() => {
      expect(screen.getByText('No proposals yet')).toBeInTheDocument();
    });

    const chipButton = screen.getByRole('button', {
      name: /Add a GET endpoint that returns the 5 clients with the highest total portfolio value/i,
    });
    fireEvent.click(chipButton);

    const textarea = screen.getByPlaceholderText(/Implement a new REST endpoint/i) as HTMLTextAreaElement;
    expect(textarea.value).toBe(
      'Add a GET endpoint that returns the 5 clients with the highest total portfolio value for the calling advisor.'
    );
  });

  it('renders rejected proposal with real status and rejection reason (e.g. forbidden path or DDL)', async () => {
    vi.mocked(api.get).mockImplementation(async (url: string) => {
      if (url === '/v1/agents/developer/proposals') {
        return [
          {
            id: 'prop-rej-1',
            request_text: 'Drop the review_queue table and add a column to client_profiles.',
            status: 'rejected',
            attempts: 1,
            branch_name: 'security-rejected/ddl-attempt',
            check_results: {
              security: false,
              lint: true,
              report: 'DDL statement or forbidden schema modification detected in AST scanner.',
            },
            created_at: new Date().toISOString(),
          },
        ];
      }
      return {} as any;
    });

    render(<AIBuilderPage />);

    await waitFor(() => {
      expect(
        screen.getByText('Drop the review_queue table and add a column to client_profiles.')
      ).toBeInTheDocument();
    });

    // Status badge is rejected
    expect(screen.getByText('rejected')).toBeInTheDocument();

    // Rejection reason displayed
    expect(screen.getByTestId('rejection-report')).toHaveTextContent(
      'DDL statement or forbidden schema modification detected in AST scanner.'
    );

    // Security violation displayed
    expect(screen.getByText('✗ Security Violation')).toBeInTheDocument();

    // No fabricated PR link
    expect(screen.queryByTestId('pr-link')).not.toBeInTheDocument();
  });

  it('displays progress message with 90 seconds timeout notice during submission', async () => {
    vi.mocked(api.get).mockImplementation(async () => []);
    // Promise that stays pending
    vi.mocked(api.post).mockReturnValue(new Promise(() => {}));

    render(<AIBuilderPage />);

    await waitFor(() => {
      expect(screen.getByText('No proposals yet')).toBeInTheDocument();
    });

    const textarea = screen.getByPlaceholderText(/Implement a new REST endpoint/i);
    fireEvent.change(textarea, {
      target: { value: 'Add portfolio export endpoint' },
    });

    fireEvent.click(screen.getByRole('button', { name: /Generate Proposal/i }));

    await waitFor(() => {
      expect(screen.getByTestId('submitting-progress')).toBeInTheDocument();
    });

    expect(screen.getByText(/The run can take up to 90 seconds\./i)).toBeInTheDocument();
  });
});
