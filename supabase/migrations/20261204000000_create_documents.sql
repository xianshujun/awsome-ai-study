create table public.documents (
    id uuid primary key default gen_random_uuid(),
    author_id uuid not null default auth.uid(),
    title text not null,
    markdown text not null,
    category text not null,
    created_at timestamptz not null default now(),
    constraint documents_title_length check (char_length(title) <= 120),
    constraint documents_markdown_length check (char_length(markdown) <= 30000),
    constraint documents_markdown_bytes check (octet_length(markdown) <= 120000),
    constraint documents_category check (category in ('automation', 'ai', 'privacy', 'notes', 'other'))
);

alter table public.documents enable row level security;

-- Replace any API privileges inherited from Supabase's default table grants.
revoke all privileges on table public.documents from public, anon, authenticated, service_role;
grant select on table public.documents to anon, authenticated;
grant insert, delete on table public.documents to authenticated;

create policy documents_read_public on public.documents
    for select to anon, authenticated
    using (true);

create policy documents_insert_own on public.documents
    for insert to authenticated
    with check (author_id = (select auth.uid()));

create policy documents_delete_own on public.documents
    for delete to authenticated
    using (author_id = (select auth.uid()));
