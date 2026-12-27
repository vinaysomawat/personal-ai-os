-- Additive Growth storage. Existing module tables and policies are untouched.
create table growth_preferences (
  user_id uuid primary key references auth.users(id) on delete cascade,
  settings jsonb not null default '{}'::jsonb check (jsonb_typeof(settings) = 'object'),
  updated_at timestamptz not null default now()
);
create table growth_records (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  kind text not null check (kind in ('goal','note','commitment','obligation','decision','evidence','topic','recall','opportunity','time','review','recommendation','import','delivery','source')),
  title text not null check (char_length(title) between 1 and 200),
  body text not null default '' check (char_length(body) <= 10000),
  data jsonb not null default '{}'::jsonb check (jsonb_typeof(data) = 'object' and octet_length(data::text) <= 24000),
  status text not null default 'open' check (status in ('open','done','snoozed','archived','approved','dismissed','accepted','pending','failed')),
  occurred_on date not null,
  source_key text check (char_length(source_key) <= 300),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (user_id, kind, source_key)
);
create index growth_records_owner_kind_date_idx on growth_records(user_id, kind, occurred_on desc);
create index growth_notes_search_idx on growth_records using gin
  (to_tsvector('simple', title || ' ' || body || ' ' || coalesce(data->>'tags', ''))) where kind = 'note';
alter table growth_preferences enable row level security;
alter table growth_records enable row level security;
create policy growth_preferences_owner on growth_preferences for all
  using (auth.uid() = user_id) with check (auth.uid() = user_id);
create policy growth_records_owner on growth_records for all
  using (auth.uid() = user_id) with check (auth.uid() = user_id);
create function growth_search_notes(query text) returns setof growth_records
language sql stable security invoker set search_path = public as $$
  select * from growth_records
  where user_id = auth.uid() and kind = 'note' and status <> 'archived'
    and length(query) between 1 and 200
    and to_tsvector('simple', title || ' ' || body || ' ' || coalesce(data->>'tags', ''))
      @@ websearch_to_tsquery('simple', query)
  order by occurred_on desc limit 100
$$;
revoke all on function growth_search_notes(text) from public;
grant execute on function growth_search_notes(text) to authenticated;
