-- ============================================================================
-- 18_chat_messages.sql: Unified In-App Chat History Table, RLS & Backfill
-- Platform: Supabase PostgreSQL
-- ============================================================================
-- DO NOT DROP EXISTING TABLES (whatsapp_messages is preserved).
-- DO NOT RUN automatically; apply manually in Supabase SQL Editor.
-- ============================================================================

-- 1. TABLE: chat_messages
create table if not exists public.chat_messages (
    id          uuid primary key default gen_random_uuid(),
    firm_id     uuid references public.firms(id) on delete set null,
    client_id   uuid references public.client_profiles(client_id) on delete cascade,
    advisor_id  uuid references public.advisors(id) on delete set null,
    role        text not null check (role in ('user', 'assistant')),
    text        text not null default '',
    created_at  timestamptz not null default now()
);

comment on table public.chat_messages is
    'In-app Qwen-backed chat conversation history for clients and advisor staff.';
comment on column public.chat_messages.role is
    'Message author role: user or assistant.';

-- 2. INDEXES
create index if not exists idx_chat_messages_client_created
    on public.chat_messages(client_id, created_at);

create index if not exists idx_chat_messages_advisor_created
    on public.chat_messages(advisor_id, created_at desc);

create index if not exists idx_chat_messages_firm_id
    on public.chat_messages(firm_id);

-- 3. ROW LEVEL SECURITY (RLS)
alter table public.chat_messages enable row level security;

drop policy if exists chat_messages_staff_select on public.chat_messages;
create policy chat_messages_staff_select
    on public.chat_messages
    for select
    to authenticated
    using (
        advisor_id = auth.uid()
        or advisor_id in (select public.get_accessible_advisor_ids())
        or exists (
            select 1
            from public.client_profiles cp
            where cp.client_id = chat_messages.client_id
              and cp.advisor_id in (select public.get_accessible_advisor_ids())
        )
    );

drop policy if exists chat_messages_staff_insert on public.chat_messages;
create policy chat_messages_staff_insert
    on public.chat_messages
    for insert
    to authenticated
    with check (
        advisor_id is null
        or advisor_id = auth.uid()
        or advisor_id in (select public.get_accessible_advisor_ids())
    );

drop policy if exists chat_messages_client_select on public.chat_messages;
create policy chat_messages_client_select
    on public.chat_messages
    for select
    to authenticated
    using (
        exists (
            select 1
            from public.client_profiles cp
            where cp.client_id = chat_messages.client_id
              and cp.auth_user_id = auth.uid()
        )
    );

drop policy if exists chat_messages_client_insert on public.chat_messages;
create policy chat_messages_client_insert
    on public.chat_messages
    for insert
    to authenticated
    with check (
        exists (
            select 1
            from public.client_profiles cp
            where cp.client_id = chat_messages.client_id
              and cp.auth_user_id = auth.uid()
        )
    );

-- 4. GRANTS
grant usage on schema public to service_role;
grant all privileges on public.chat_messages to service_role;

grant usage on schema public to authenticated;
grant select, insert, update, delete on public.chat_messages to authenticated;

revoke all on public.chat_messages from anon;

-- 5. COPY HISTORICAL ROWS FROM whatsapp_messages (idempotent, preserves old table)
do $$
begin
    if to_regclass('public.whatsapp_messages') is not null then
        insert into public.chat_messages (
            id,
            firm_id,
            client_id,
            advisor_id,
            role,
            text,
            created_at
        )
        select
            wm.id,
            a.firm_id,
            wm.client_id,
            wm.advisor_id,
            case when wm.direction = 'in' then 'user' else 'assistant' end as role,
            coalesce(wm.body_text, '') as text,
            wm.created_at
        from public.whatsapp_messages wm
        left join public.advisors a on a.id = wm.advisor_id
        on conflict (id) do nothing;
    end if;
end
$$;
