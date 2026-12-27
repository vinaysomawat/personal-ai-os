-- Atomic reviewed import. Runs with caller privileges and RLS.
create function growth_confirm_expenses(items jsonb) returns integer
language plpgsql security invoker set search_path = public as $$
declare
  uid uuid := auth.uid();
  item jsonb;
  eid uuid;
  n integer := 0;
begin
  if uid is null or not exists (
    select 1 from growth_preferences where user_id = uid
      and settings->>'enabled' = 'true' and settings->'capabilities' ? 'finance'
  ) then raise exception 'Growth finance is disabled'; end if;
  if items is null or jsonb_typeof(items) <> 'array' or jsonb_array_length(items) > 200 then raise exception 'Invalid batch'; end if;
  perform pg_advisory_xact_lock(hashtextextended(uid::text, 0));
  for item in select * from jsonb_array_elements(items) loop
    if coalesce(length(item->>'key'), 0) not between 1 and 300
      or coalesce((item->>'amount')::numeric, 0) <= 0 or (item->>'amount')::numeric > 100000000
      or coalesce(length(item->>'description'), 0) not between 1 and 500
      or item->>'date' is null
      or coalesce(item->>'category', '') not in ('Food','Transport','Housing','Health','Shopping','Entertainment','Learning','Utilities','EMIs','Bills','Family','Travel','Other')
      then raise exception 'Invalid expense'; end if;
    if exists (select 1 from growth_records where user_id = uid and kind = 'import' and source_key = item->>'key') then continue; end if;
    eid := null;
    if item->>'existingId' is not null then
      select id into eid from expenses where user_id = uid and id = (item->>'existingId')::uuid
        and date = (item->>'date')::date and amount = (item->>'amount')::numeric;
      if eid is null then raise exception 'Expense not found'; end if;
    else
      insert into expenses(user_id, amount, category, description, date)
        values(uid, (item->>'amount')::numeric, item->>'category', item->>'description', (item->>'date')::date)
        returning id into eid;
    end if;
    insert into growth_records(user_id, kind, title, body, data, status, occurred_on, source_key)
      values(uid, 'import', 'Statement expense', '',
        jsonb_build_object('expenseId', eid, 'created', item->>'existingId' is null,
          'amount', item->>'amount', 'date', item->>'date', 'category', item->>'category', 'description', item->>'description'),
        'approved', (item->>'date')::date, item->>'key');
    n := n + 1;
  end loop;
  return n;
end $$;
revoke all on function growth_confirm_expenses(jsonb) from public;
grant execute on function growth_confirm_expenses(jsonb) to authenticated;

create function growth_reverse_expense(record_id uuid) returns void
language plpgsql security invoker set search_path = public as $$
declare uid uuid := auth.uid(); r growth_records%rowtype;
begin
  if uid is null or not exists (
    select 1 from growth_preferences where user_id = uid
      and settings->>'enabled' = 'true' and settings->'capabilities' ? 'finance'
  ) then raise exception 'Growth finance is disabled'; end if;
  perform pg_advisory_xact_lock(hashtextextended(uid::text, 0));
  select * into r from growth_records where id = record_id and user_id = uid and kind = 'import' for update;
  if not found then raise exception 'Import not found'; end if;
  if r.data->>'created' = 'true' then
    delete from expenses where user_id = uid and id = (r.data->>'expenseId')::uuid
      and amount = (r.data->>'amount')::numeric and date = (r.data->>'date')::date
      and category = r.data->>'category' and description = r.data->>'description';
    if not found then raise exception 'Expense changed; review it in Finance'; end if;
  end if;
  delete from growth_records where id = r.id and user_id = uid;
end $$;
revoke all on function growth_reverse_expense(uuid) from public;
grant execute on function growth_reverse_expense(uuid) to authenticated;
