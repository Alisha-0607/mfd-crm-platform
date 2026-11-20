import React from 'react';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import WhatsAppPage from './page';
import { api, ApiError } from '@/lib/api';

vi.mock('@/components/auth/AuthGuard', () => ({
  AuthGuard: ({ children }: { children: React.ReactNode }) => <>{children}</>,
}));

vi.mock('@/components/layout/AppShell', () => ({
  AppShell: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
}));

vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn() }),
  usePathname: () => '/whatsapp',
}));

const mockToastError = vi.fn();
const mockToastSuccess = vi.fn();

vi.mock('@/components/ui/Toast', () => ({
  useToast: () => ({
    error: mockToastError,
    success: mockToastSuccess,
    info: vi.fn(),
    warning: vi.fn(),
  }),
}));

vi.mock('@/lib/api', () => {
  class MockApiError extends Error {
    status: number;
    data: any;
    constructor(status: number, message: string, data?: any) {
      super(message);
      this.name = 'ApiError';
      this.status = status;
      this.data = data;
    }
  }

  return {
    api: {
      get: vi.fn(),
      post: vi.fn(),
    },
    ApiError: MockApiError,
  };
});

describe('WhatsApp Simulator Page', () => {
  const mockClient = {
    client_id: 'client-uuid-1',
    advisor_id: 'adv-1',
    full_name: 'Aarav Patel',
    mobile_number: '919876543210',
    kyc_status: 'verified',
    risk_profile: 'Growth',
    total_aum: 250000,
    created_at: '2025-01-01T00:00:00Z',
  };

  const mockHolding = {
    holding_id: 'h-1',
    client_id: 'client-uuid-1',
    folio_number: '12345/67',
    isin: 'INF200K01123',
    amc_code: 'SBI_MF',
    scheme_name: 'SBI Bluechip Fund - Direct Growth',
    total_units: 50,
    current_nav: 100,
    created_at: '2025-01-01T00:00:00Z',
  };

  beforeEach(() => {
    vi.clearAllMocks();

    vi.mocked(api.get).mockImplementation(async (endpoint: string) => {
      if (endpoint.includes('/v1/clients?')) {
        return { items: [mockClient], total: 1, page: 1, limit: 50 };
      }
      if (endpoint.includes('/v1/whatsapp/handoffs')) {
        return [];
      }
      if (endpoint.includes('/messages')) {
        return [];
      }
      if (endpoint.includes('/portfolio-summary')) {
        return {
          client_id: 'client-uuid-1',
          total_portfolio_value: 5000,
          holdings_count: 1,
          holdings: [mockHolding],
        };
      }
      if (endpoint.includes('/holdings')) {
        return [mockHolding];
      }
      return [];
    });
  });

  it('renders with mocked simulate response and displays the reply text on screen', async () => {
    const expectedReplyText = 'Please confirm order of 50 units in SBI Bluechip Fund.';

    vi.mocked(api.post).mockResolvedValueOnce({
      client_id: 'client-uuid-1',
      advisor_id: 'adv-1',
      is_registered: true,
      intent: 'purchase',
      status: 'awaiting_confirmation',
      response_text: expectedReplyText,
      replies: [
        {
          type: 'text',
          text: expectedReplyText,
        },
      ],
    });

    render(<WhatsAppPage />);

    // Wait for client to be selected and loaded
    await waitFor(() => {
      expect(screen.getAllByText('Aarav Patel').length).toBeGreaterThan(0);
    });

    // Verify holdings panel rendered total value and holding
    await waitFor(() => {
      expect(screen.getByText('SBI Bluechip Fund - Direct Growth')).toBeInTheDocument();
      expect(screen.getAllByText(/₹5,000/).length).toBeGreaterThan(0);
    });

    // Enter a message and submit
    const input = screen.getByPlaceholderText(/Simulate client WhatsApp message/i);
    const sendButton = screen.getByRole('button', { name: /Send/i });

    fireEvent.change(input, { target: { value: 'Buy 50 units SBI Bluechip' } });
    fireEvent.click(sendButton);

    // Expect the simulate endpoint to be called with from_number and text
    await waitFor(() => {
      expect(api.post).toHaveBeenCalledWith(
        '/v1/agents/whatsapp/simulate',
        expect.objectContaining({
          from_number: '919876543210',
          text: 'Buy 50 units SBI Bluechip',
          msg_type: 'text',
        })
      );
    });

    // Expect the bot's reply text to appear on the screen
    await waitFor(() => {
      expect(screen.getByText(expectedReplyText)).toBeInTheDocument();
    });
  });

  it('displays chart image when returned in simulate reply', async () => {
    vi.mocked(api.post).mockResolvedValueOnce({
      client_id: 'client-uuid-1',
      advisor_id: 'adv-1',
      is_registered: true,
      intent: 'portfolio_query',
      status: 'portfolio_delivered',
      response_text: 'Here is your asset allocation chart',
      replies: [
        {
          type: 'text',
          text: 'Here is your asset allocation chart',
        },
        {
          type: 'image',
          caption: 'Portfolio Asset Allocation',
          image_base64: 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=',
        },
      ],
    });

    render(<WhatsAppPage />);

    await waitFor(() => {
      expect(screen.getAllByText('Aarav Patel').length).toBeGreaterThan(0);
    });

    const input = screen.getByPlaceholderText(/Simulate client WhatsApp message/i);
    fireEvent.change(input, { target: { value: 'Show my portfolio' } });
    fireEvent.click(screen.getByRole('button', { name: /Send/i }));

    await waitFor(() => {
      expect(screen.getAllByText('Here is your asset allocation chart').length).toBeGreaterThan(0);
      const img = screen.getByAltText('Portfolio Asset Allocation');
      expect(img).toBeInTheDocument();
      expect(img).toHaveAttribute('src', expect.stringContaining('data:image/png;base64,'));
    });
  });

  it('displays visible inline error message and toast with HTTP status when call fails', async () => {
    const errorObj = {
      status: 502,
      message: 'LLM Gateway Bad Gateway',
    };
    vi.mocked(api.post).mockRejectedValueOnce(errorObj);

    render(<WhatsAppPage />);

    await waitFor(() => {
      expect(screen.getAllByText('Aarav Patel').length).toBeGreaterThan(0);
    });

    const input = screen.getByPlaceholderText(/Simulate client WhatsApp message/i);
    fireEvent.change(input, { target: { value: 'Hello bot' } });
    fireEvent.click(screen.getByRole('button', { name: /Send/i }));

    await waitFor(() => {
      expect(mockToastError).toHaveBeenCalledWith('HTTP 502: LLM Gateway Bad Gateway');
      expect(screen.getByRole('alert')).toBeInTheDocument();
      expect(screen.getByText('HTTP 502: LLM Gateway Bad Gateway')).toBeInTheDocument();
    });
  });

  it('allows clicking interactive Confirm/Cancel button to send confirmation message', async () => {
    // Initial order message reply with buttons
    vi.mocked(api.post).mockResolvedValueOnce({
      client_id: 'client-uuid-1',
      advisor_id: 'adv-1',
      is_registered: true,
      intent: 'purchase',
      status: 'awaiting_confirmation',
      response_text: 'Please confirm purchase of ₹10,000 in SBI Bluechip.',
      replies: [
        {
          type: 'interactive',
          text: 'Please confirm purchase of ₹10,000 in SBI Bluechip.',
          buttons: [
            { id: 'confirm:action123', title: 'Confirm Order' },
            { id: 'cancel:action123', title: 'Cancel Order' },
          ],
        },
      ],
    });

    render(<WhatsAppPage />);

    await waitFor(() => {
      expect(screen.getAllByText('Aarav Patel').length).toBeGreaterThan(0);
    });

    const input = screen.getByPlaceholderText(/Simulate client WhatsApp message/i);
    fireEvent.change(input, { target: { value: 'Buy 10000 SBI Bluechip' } });
    fireEvent.click(screen.getByRole('button', { name: /Send/i }));

    // Buttons should appear
    await waitFor(() => {
      expect(screen.getByRole('button', { name: /Confirm Order/i })).toBeInTheDocument();
      expect(screen.getByRole('button', { name: /Cancel Order/i })).toBeInTheDocument();
    });

    // Mock response for the confirm button click
    vi.mocked(api.post).mockResolvedValueOnce({
      client_id: 'client-uuid-1',
      advisor_id: 'adv-1',
      is_registered: true,
      intent: 'confirm',
      status: 'order_placed',
      response_text: 'Order placed successfully! Reference: ORD-123',
      replies: [
        {
          type: 'text',
          text: 'Order placed successfully! Reference: ORD-123',
        },
      ],
    });

    // Click confirm button
    fireEvent.click(screen.getByRole('button', { name: /Confirm Order/i }));

    await waitFor(() => {
      expect(api.post).toHaveBeenCalledWith(
        '/v1/agents/whatsapp/simulate',
        expect.objectContaining({
          from_number: '919876543210',
          text: 'Confirm Order',
          msg_type: 'interactive',
          interactive_id: 'confirm:action123',
        })
      );
      expect(screen.getByText('Order placed successfully! Reference: ORD-123')).toBeInTheDocument();
    });
  });
});
