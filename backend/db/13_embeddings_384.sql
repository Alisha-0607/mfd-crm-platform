-- Migration 13: Alter crm_interaction_vectors to 384 dimensions (SentenceTransformers multilingual-e5-small)

-- 1. Drop existing match_interactions function that depends on vector(1536)
drop function if exists public.match_interactions(vector(1536), int, uuid);

-- 2. Drop existing HNSW cosine index before altering column type
drop index if exists public.idx_crm_interactions_embedding;

-- 3. Set existing embeddings to NULL first
update public.crm_interaction_vectors
set embedding_vector = null;

-- 4. Alter crm_interaction_vectors.embedding_vector to vector(384)
alter table public.crm_interaction_vectors
    alter column embedding_vector type vector(384);

-- 5. Recreate the HNSW cosine index
create index idx_crm_interactions_embedding
    on public.crm_interaction_vectors using hnsw (embedding_vector vector_cosine_ops);

-- 6. Recreate match_interactions with the same signature but 384 dimensions
create or replace function public.match_interactions(
    query_embedding vector(384),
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

comment on function public.match_interactions is 'Finds semantically similar CRM interactions for an advisor (or branch head) using pgvector cosine distance with 384 dimensions.';
