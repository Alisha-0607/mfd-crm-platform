-- ============================================================================
-- 06_whatsapp.sql: AgentWhatsApp Schema, Tables, and RLS Security Policies
-- Platform: Supabase PostgreSQL
-- ============================================================================

-- 1. TABLE: whatsapp_messages
-- Audit log and message store for inbound and outbound WhatsApp communications.
create table if not exists public.whatsapp_messages (
    id uuid primary key default gen_random_uuid(),
    wa_message_id text unique,
    advisor_id uuid references public.advisors(id) on delete set null,
    client_id uuid references public.client_profiles(client_id) on delete set null,
    direction text not null check (direction in ('in', 'out')),
    msg_type text not null,
    body_text text,
    media_id text,
    intent text,
    status text not null default 'received',
    error text,
    created_at timestamptz not null default now()
);

comment on table public.whatsapp_messages is 'Inbound and outbound WhatsApp communication logs per advisor/client.';
comment on column public.whatsapp_messages.wa_message_id is 'Unique Meta WhatsApp message ID for idempotent deduplication.';
comment on column public.whatsapp_messages.direction is 'Direction of message: in (from investor) or out (from bot/advisor).';
comment on column public.whatsapp_messages.status is 'Delivery or processing status (e.g., received, sent, needs_human, failed).';

-- Indexes for whatsapp_messages
create index if not exists idx_wa_messages_wa_msg_id on public.whatsapp_messages(wa_message_id);
create index if not exists idx_wa_messages_advisor_id on public.whatsapp_messages(advisor_id);
create index if not exists idx_wa_messages_client_id on public.whatsapp_messages(client_id);
create index if not exists idx_wa_messages_status on public.whatsapp_messages(status);
create index if not exists idx_wa_messages_created_at on public.whatsapp_messages(created_at desc);

-- 2. TABLE: pending_actions
-- Two-step confirmation and high-value authorization queue for client purchase instructions.
create table if not exists public.pending_actions (
    id uuid primary key default gen_random_uuid(),
    advisor_id uuid not null references public.advisors(id) on delete cascade,
    client_id uuid references public.client_profiles(client_id) on delete cascade,
    actor text not null check (actor in ('client', 'advisor')),
    action_type text not null,
    payload jsonb not null default '{}'::jsonb,
    status text not null default 'awaiting_confirmation',
    expires_at timestamptz,
    created_at timestamptz not null default now(),
    resolved_at timestamptz
);

comment on table public.pending_actions is 'Time-sensitive pending actions (e.g. mutual fund purchase confirmations).';
comment on column public.pending_actions.actor is 'Actor required to resolve the action: client or advisor.';
comment on column public.pending_actions.status is 'State: awaiting_confirmation, confirmed, cancelled, expired, pending_advisor_approval, approved, rejected.';

-- Indexes for pending_actions
create index if not exists idx_pending_actions_advisor_id on public.pending_actions(advisor_id);
create index if not exists idx_pending_actions_client_id on public.pending_actions(client_id);
create index if not exists idx_pending_actions_status on public.pending_actions(status);
create index if not exists idx_pending_actions_expires_at on public.pending_actions(expires_at);

-- 3. TABLE: orders
-- Executed or simulated mutual fund order placements.
create table if not exists public.orders (
    id uuid primary key default gen_random_uuid(),
    advisor_id uuid not null references public.advisors(id) on delete cascade,
    client_id uuid not null references public.client_profiles(client_id) on delete cascade,
    isin varchar(12) not null,
    scheme_name text not null,
    order_type text not null check (order_type in ('lumpsum', 'sip')),
    amount numeric(14,2) not null,
    status text not null default 'simulated_success',
    exchange_ref text,
    created_at timestamptz not null default now()
);

comment on table public.orders is 'Mutual fund orders recorded from client WhatsApp confirmations (simulated execution).';

-- Indexes for orders
create index if not exists idx_orders_advisor_id on public.orders(advisor_id);
create index if not exists idx_orders_client_id on public.orders(client_id);
create index if not exists idx_orders_created_at on public.orders(created_at desc);

-- 4. TABLE: external_holdings
-- External holdings parsed from client CAS statements or portfolio statement images.
create table if not exists public.external_holdings (
    id uuid primary key default gen_random_uuid(),
    client_id uuid not null references public.client_profiles(client_id) on delete cascade,
    source text not null,
    folio_number text,
    isin varchar(12),
    scheme_name text not null,
    units numeric(16,4) not null default 0,
    value numeric(14,2) not null default 0,
    as_of_date date default current_date,
    raw jsonb,
    created_at timestamptz not null default now()
);

comment on table public.external_holdings is 'Client external portfolio holdings imported via CAS PDF or statement OCR.';

-- Indexes for external_holdings
create index if not exists idx_external_holdings_client_id on public.external_holdings(client_id);
create index if not exists idx_external_holdings_isin on public.external_holdings(isin);

-- ============================================================================
-- 5. ROW LEVEL SECURITY (RLS) POLICIES
-- ============================================================================

-- RLS: whatsapp_messages
alter table public.whatsapp_messages enable row level security;

drop policy if exists "Advisors can view their own whatsapp messages" on public.whatsapp_messages;
create policy "Advisors can view their own whatsapp messages"
    on public.whatsapp_messages
    for select
    to authenticated
    using (
        advisor_id = auth.uid()
        or advisor_id in (select public.get_accessible_advisor_ids())
    );

drop policy if exists "Advisors can insert whatsapp messages" on public.whatsapp_messages;
create policy "Advisors can insert whatsapp messages"
    on public.whatsapp_messages
    for insert
    to authenticated
    with check (
        advisor_id is null
        or advisor_id = auth.uid()
        or advisor_id in (select public.get_accessible_advisor_ids())
    );

drop policy if exists "Advisors can update their own whatsapp messages" on public.whatsapp_messages;
create policy "Advisors can update their own whatsapp messages"
    on public.whatsapp_messages
    for update
    to authenticated
    using (
        advisor_id = auth.uid()
        or advisor_id in (select public.get_accessible_advisor_ids())
    );

-- RLS: pending_actions
alter table public.pending_actions enable row level security;

drop policy if exists "Advisors can view their own pending actions" on public.pending_actions;
create policy "Advisors can view their own pending actions"
    on public.pending_actions
    for select
    to authenticated
    using (
        advisor_id = auth.uid()
        or advisor_id in (select public.get_accessible_advisor_ids())
    );

drop policy if exists "Advisors can insert pending actions" on public.pending_actions;
create policy "Advisors can insert pending actions"
    on public.pending_actions
    for insert
    to authenticated
    with check (
        advisor_id = auth.uid()
        or advisor_id in (select public.get_accessible_advisor_ids())
    );

drop policy if exists "Advisors can update their own pending actions" on public.pending_actions;
create policy "Advisors can update their own pending actions"
    on public.pending_actions
    for update
    to authenticated
    using (
        advisor_id = auth.uid()
        or advisor_id in (select public.get_accessible_advisor_ids())
    );

-- RLS: orders
alter table public.orders enable row level security;

drop policy if exists "Advisors can view their own orders" on public.orders;
create policy "Advisors can view their own orders"
    on public.orders
    for select
    to authenticated
    using (
        advisor_id = auth.uid()
        or advisor_id in (select public.get_accessible_advisor_ids())
    );

drop policy if exists "Advisors can insert their own orders" on public.orders;
create policy "Advisors can insert their own orders"
    on public.orders
    for insert
    to authenticated
    with check (
        advisor_id = auth.uid()
        or advisor_id in (select public.get_accessible_advisor_ids())
    );

drop policy if exists "Advisors can update their own orders" on public.orders;
create policy "Advisors can update their own orders"
    on public.orders
    for update
    to authenticated
    using (
        advisor_id = auth.uid()
        or advisor_id in (select public.get_accessible_advisor_ids())
    );

-- RLS: external_holdings
alter table public.external_holdings enable row level security;

drop policy if exists "Advisors can view external holdings for accessible clients" on public.external_holdings;
create policy "Advisors can view external holdings for accessible clients"
    on public.external_holdings
    for select
    to authenticated
    using (
        exists (
            select 1 from public.client_profiles cp
            where cp.client_id = external_holdings.client_id
              and cp.advisor_id in (select public.get_accessible_advisor_ids())
        )
    );

drop policy if exists "Advisors can insert external holdings for their clients" on public.external_holdings;
create policy "Advisors can insert external holdings for their clients"
    on public.external_holdings
    for insert
    to authenticated
    with check (
        exists (
            select 1 from public.client_profiles cp
            where cp.client_id = external_holdings.client_id
              and (cp.advisor_id = auth.uid() or cp.advisor_id in (select public.get_accessible_advisor_ids()))
        )
    );

drop policy if exists "Advisors can update external holdings for their clients" on public.external_holdings;
create policy "Advisors can update external holdings for their clients"
    on public.external_holdings
    for update
    to authenticated
    using (
        exists (
            select 1 from public.client_profiles cp
            where cp.client_id = external_holdings.client_id
              and cp.advisor_id in (select public.get_accessible_advisor_ids())
        )
    );

drop policy if exists "Advisors can delete external holdings for their clients" on public.external_holdings;
create policy "Advisors can delete external holdings for their clients"
    on public.external_holdings
    for delete
    to authenticated
    using (
        exists (
            select 1 from public.client_profiles cp
            where cp.client_id = external_holdings.client_id
              and cp.advisor_id = auth.uid()
        )
    );

-- ============================================================================
-- 6. PERMISSIONS & ROLE GRANTS
-- ============================================================================

-- Trusted backend service role has unrestricted access
grant usage on schema public to service_role;
grant all privileges on public.whatsapp_messages to service_role;
grant all privileges on public.pending_actions to service_role;
grant all privileges on public.orders to service_role;
grant all privileges on public.external_holdings to service_role;

-- Authenticated advisors have scoped DML permissions enforced by RLS
grant usage on schema public to authenticated;
grant select, insert, update, delete on public.whatsapp_messages to authenticated;
grant select, insert, update, delete on public.pending_actions to authenticated;
grant select, insert, update, delete on public.orders to authenticated;
grant select, insert, update, delete on public.external_holdings to authenticated;

-- Strictly revoke all permissions from anonymous access
revoke all on public.whatsapp_messages from anon;
revoke all on public.pending_actions from anon;
revoke all on public.orders from anon;
revoke all on public.external_holdings from anon;
