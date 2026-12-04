-- From the repo root, against a migrated local UTF-8 Supabase database:
--   psql -X "$LOCAL_DB_URL" -f supabase/tests/documents.sql
-- Against an empty, disposable UTF-8 PostgreSQL 13+ database as a superuser:
--   psql -X "$LOCAL_DB_URL" -v bootstrap=1 -f supabase/tests/documents.sql
-- Bootstrap fixtures, locks and test data are released on rollback.
\set ON_ERROR_STOP on
begin;
select '1..1';

\if :{?bootstrap}
create role anon nologin;
create role authenticated nologin;
create role service_role nologin bypassrls;
create schema auth;
create function auth.uid() returns uuid language sql stable as $$
    select (nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'sub')::uuid;
$$;
grant usage on schema auth to authenticated;
-- Exercise the migration with broad default API grants, as on Supabase.
alter default privileges in schema public grant all on tables to anon, authenticated, service_role;
\ir ../migrations/20261204000000_create_documents.sql
\endif

do $$
begin
    if (select array_agg(column_name::text order by ordinal_position)
        from information_schema.columns
        where table_schema = 'public' and table_name = 'documents') is distinct from
        array['id', 'author_id', 'title', 'markdown', 'category', 'created_at'] then
        raise exception 'Unexpected documents projection (no email column is allowed)';
    end if;
    if has_table_privilege('anon', 'public.documents', 'INSERT, UPDATE, DELETE, TRUNCATE')
        or has_table_privilege('authenticated', 'public.documents', 'UPDATE, TRUNCATE')
        or has_table_privilege('service_role', 'public.documents', 'SELECT, INSERT, UPDATE, DELETE, TRUNCATE') then
        raise exception 'Unexpected API table grants';
    end if;
end;
$$;

set local role authenticated;
set local request.jwt.claim.sub = '';
set local request.jwt.claims = '{"role":"authenticated","sub":"11111111-1111-4111-8111-111111111111"}';

do $$
declare
    row_id uuid;
    row_author uuid;
    row_created_at timestamptz;
    allowed_category text;
    invalid_row record;
    failed_constraint text;
begin
    foreach allowed_category in array array['automation', 'ai', 'privacy', 'notes', 'other'] loop
        -- 120 multibyte characters in the title and 30,000 four-byte characters in Markdown.
        insert into public.documents (title, markdown, category)
        values (repeat(U&'\4E2D', 120), repeat(U&'\+01F4DA', 30000), allowed_category)
        returning id, author_id, created_at into row_id, row_author, row_created_at;

        if row_id is null or row_created_at is null
            or row_author is distinct from '11111111-1111-4111-8111-111111111111'::uuid then
            raise exception 'Expected UUID, JWT author and timestamp defaults';
        end if;
        delete from public.documents where id = row_id;
        if not found then
            raise exception 'Owner could not delete their own document';
        end if;
    end loop;

    insert into public.documents (id, author_id, title, markdown, category)
    values ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', '11111111-1111-4111-8111-111111111111',
            'First document', '# Public', 'notes');

    begin
        insert into public.documents (author_id, title, markdown, category)
        values ('22222222-2222-4222-8222-222222222222', 'Forged author', '# Rejected', 'notes');
        raise exception 'Authenticated user created a document as another author';
    exception when insufficient_privilege then null;
    end;

    begin
        update public.documents set title = 'Edited' where id = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
        raise exception 'Owner was not denied UPDATE';
    exception when insufficient_privilege then null;
    end;

    for invalid_row in
        select * from (values
            (repeat('x', 121), 'ok', 'notes', 'documents_title_length'),
            ('ok', repeat('x', 30001), 'notes', 'documents_markdown_length'),
            -- In UTF-8 this exceeds both limits. PostgreSQL checks the byte constraint first by name.
            ('ok', repeat(U&'\+01F4DA', 30001), 'notes', 'documents_markdown_bytes'),
            ('ok', 'ok', 'unknown', 'documents_category')
        ) as cases(title, markdown, category, expected_constraint)
    loop
        begin
            insert into public.documents (title, markdown, category)
            values (invalid_row.title, invalid_row.markdown, invalid_row.category);
            raise exception 'Expected constraint % to reject the row', invalid_row.expected_constraint;
        exception when check_violation then
            get stacked diagnostics failed_constraint = constraint_name;
            if failed_constraint is distinct from invalid_row.expected_constraint then
                raise exception 'Expected constraint %, got %', invalid_row.expected_constraint, failed_constraint;
            end if;
        end;
    end loop;
end;
$$;

set local request.jwt.claims = '{"role":"authenticated","sub":"22222222-2222-4222-8222-222222222222"}';

do $$
begin
    insert into public.documents (id, title, markdown, category)
    values ('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb', 'Second document', '# Also public', 'ai');

    delete from public.documents where id = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
    if found then
        raise exception 'Another user deleted the first author''s document';
    end if;
    if not exists (select from public.documents where id = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa') then
        raise exception 'Authenticated users must be able to read other authors'' documents';
    end if;
end;
$$;

set local request.jwt.claims = '{"role":"authenticated"}';

do $$
begin
    begin
        insert into public.documents (author_id, title, markdown, category)
        values ('11111111-1111-4111-8111-111111111111', 'No subject', '# Rejected', 'notes');
        raise exception 'INSERT worked without a JWT subject';
    exception when insufficient_privilege then null;
    end;

    delete from public.documents where id = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
    if found then
        raise exception 'DELETE worked without a JWT subject';
    end if;
end;
$$;

reset role;
set local role anon;
set local request.jwt.claims = '{"role":"anon"}';

do $$
begin
    if (select count(*) from public.documents
        where id in ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb')) <> 2 then
        raise exception 'Anonymous readers must see documents from both authors';
    end if;

    begin
        insert into public.documents (author_id, title, markdown, category)
        values ('11111111-1111-4111-8111-111111111111', 'Anonymous write', '# Rejected', 'notes');
        raise exception 'Anonymous INSERT was not denied';
    exception when insufficient_privilege then null;
    end;

    begin
        delete from public.documents where id = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
        raise exception 'Anonymous DELETE was not denied';
    exception when insufficient_privilege then null;
    end;
end;
$$;

reset role;
select 'ok 1 - documents schema, limits, grants and RLS';
rollback;
