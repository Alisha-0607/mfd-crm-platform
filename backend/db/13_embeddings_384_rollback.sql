-- Rollback Migration 13: Revert crm_interaction_vectors from 384 dimensions back to 1536 dimensions

-- 1. Drop 384d match_interactions function
drop function if exists public.match_interactions(vector(384), int, uuid);

-- 2. Drop HNSW index
drop index if exists public.idx_crm_interactions_embedding;

-- 3. Set existing embeddings to NULL before type change
update public.crm_interaction_vectors
set embedding_vector = null;

-- 4. Alter column type back to vector(1536)
alter table public.crm_interaction_vectors
    alter column embedding_vector type vector(1536);

-- 5. Recreate HNSW cosine index for 1536 dimensions
create index idx_crm_interactions_embedding
    on public.crm_interaction_vectors using hnsw (embedding_vector vector_cosine_ops);

-- 6. Recreate match_interactions with vector(1536)
create or replace function public.match_interactions(
    query_embedding vector(1536),
    match_count int,
    p_advisor_id uuid
)
returns table (
    interaction_id uuid,
    client_id uuid,
    channel_source text,
    raw_content_text text,
    summary_json jsonb,
    interaction_sentiment text,
    logged_timestamp timestamptz,
    similarity float8
)
language sql
stable
security invoker
as $$
    select
        civ.interaction_id,
        civ.client_id,
        civ.channel_source,
        civ.raw_content_text,
        civ.summary_json,
        civ.interaction_sentiment,
        civ.logged_timestamp,
        (1 - (civ.embedding_vector <=> query_embedding))::float8 as similarity
    from public.crm_interaction_vectors civ
    inner join public.client_profiles cp on cp.client_id = civ.client_id
    where (
        cp.advisor_id = p_advisor_id
        or cp.advisor_id in (
            select a.id from public.advisors a where a.parent_advisor_id = p_advisor_id
        )
    )
      and civ.embedding_vector is not null
    order by civ.embedding_vector <=> query_embedding
    limit match_count;
$$;

comment on function public.match_interactions is 'Finds semantically similar CRM interactions for an advisor (or branch head) using pgvector cosine distance with 1536 dimensions.';
