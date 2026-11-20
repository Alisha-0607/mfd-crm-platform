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
  usePathname: () => '/command-center',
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
import CommandCenterPage from './page';

describe('Command Center Page', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('renders quick prompt chips matching supported tools', () => {
    render(<CommandCenterPage />);
    expect(screen.getByText('List my clients')).toBeInTheDocument();
    expect(screen.getByText('Show pending review items')).toBeInTheDocument();
    expect(screen.getByText('Find clients worried about taxes')).toBeInTheDocument();
    expect(screen.getByText('Scan for opportunities')).toBeInTheDocument();
    expect(screen.getByText('Show the portfolio of Aarav Demo Sharma')).toBeInTheDocument();
  });

  it('renders final_output as the answer and tool results as readable table', async () => {
    vi.mocked(api.post).mockResolvedValueOnce({
      run_id: 'run-123',
      status: 'completed',
      final_output: 'Here are the managed clients for your account:',
      step_count: 1,
      step_traces: [
        {
          step: 1,
          tool: 'list_clients',
          input_summary: 'search=none, limit=20',
          outcome: 'success: retrieved 2 clients',
          duration_ms: 45.2,
        },
      ],
      tool_results: [
        {
          tool: 'list_clients',
          status: 'success',
          result: {
            count: 2,
            clients: [
              {
                client_id: 'c1',
                full_name: 'Aarav Demo Sharma',
                email: 'aarav@example.com',
                mobile_number: '9876543210',
                risk_profile: 'Moderate',
                kyc_status: 'Verified',
              },
              {
                client_id: 'c2',
                full_name: 'Pooja Verma',
                email: 'pooja@example.com',
                risk_profile: 'Aggressive',
                kyc_status: 'Pending',
              },
            ],
          },
        },
      ],
    });

    render(<CommandCenterPage />);

    // Click quick prompt "List my clients"
    fireEvent.click(screen.getByText('List my clients'));

    await waitFor(() => {
      expect(screen.getByText('Here are the managed clients for your account:')).toBeInTheDocument();
    });

    // Check that clients table rendered
    expect(screen.getByTestId('clients-table')).toBeInTheDocument();
    expect(screen.getByText('Aarav Demo Sharma')).toBeInTheDocument();
    expect(screen.getByText('Pooja Verma')).toBeInTheDocument();
    expect(screen.getByText('Moderate')).toBeInTheDocument();

    // Check step trace is expandable
    expect(screen.getByText(/1 Execution Steps/i)).toBeInTheDocument();
    fireEvent.click(screen.getByTestId('toggle-traces-button'));
    expect(screen.getByText(/success: retrieved 2 clients/i)).toBeInTheDocument();
  });

  it('renders confirmation card and handles confirmation execution', async () => {
    vi.mocked(api.post).mockResolvedValueOnce({
      run_id: 'run-conf-1',
      status: 'completed',
      final_output: 'Confirmation required: staged resolution on item.',
      step_count: 1,
      step_traces: [],
      tool_results: [],
      pending_confirmation: {
        action_id: 'act-999',
        action_type: 'resolve_review_item',
        status: 'awaiting_confirmation',
        message: 'Please confirm review queue approval',
        payload: { item_id: 'item-1', action: 'approve' },
      },
    });

    render(<CommandCenterPage />);

    const input = screen.getByPlaceholderText(/Give AgentOrchestrator an instruction/i);
    fireEvent.change(input, { target: { value: 'Approve review item 1' } });
    fireEvent.click(screen.getByRole('button', { name: /Run/i }));

    await waitFor(() => {
      expect(screen.getByTestId('confirmation-card')).toBeInTheDocument();
    });

    expect(screen.getByText('Confirmation Required')).toBeInTheDocument();
    expect(screen.getByText('resolve_review_item')).toBeInTheDocument();

    // Confirm action
    vi.mocked(api.post).mockResolvedValueOnce({ status: 'confirmed' });
    fireEvent.click(screen.getByRole('button', { name: /Confirm Action/i }));

    await waitFor(() => {
      expect(api.post).toHaveBeenCalledWith('/v1/agents/orchestrator/confirm/act-999', {
        confirmed: true,
      });
    });
  });

  it('renders helpful message when request cannot be routed', async () => {
    vi.mocked(api.post).mockResolvedValueOnce({
      run_id: 'run-unsupported',
      status: 'completed',
      final_output: "I couldn't understand that request. Here is what I can do:\n• List or search your clients\n• View portfolio holdings and valuation for a client",
      step_count: 1,
      step_traces: [],
      tool_results: [],
    });

    render(<CommandCenterPage />);

    const input = screen.getByPlaceholderText(/Give AgentOrchestrator an instruction/i);
    fireEvent.change(input, { target: { value: 'Book a flight to Mumbai' } });
    fireEvent.click(screen.getByRole('button', { name: /Run/i }));

    await waitFor(() => {
      expect(screen.getByText(/Here is what I can do:/i)).toBeInTheDocument();
    });
    expect(screen.getByText(/List or search your clients/i)).toBeInTheDocument();
  });
});
