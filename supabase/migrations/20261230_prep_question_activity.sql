-- Daily attempt totals for the dashboard. Historical question_progress only
-- retains the last attempt date, so backfill one attempt per existing question.
create table if not exists prep_question_activity (
  user_id uuid not null references auth.users(id) on delete cascade,
  prep_date date not null,
  attempts integer not null default 0 check (attempts >= 0),
  primary key (user_id, prep_date)
);
alter table prep_question_activity enable row level security;
create policy "select own prep question activity" on prep_question_activity
  for select using (auth.uid() = user_id);

insert into prep_question_activity (user_id, prep_date, attempts)
select user_id, ((last_seen_at at time zone 'Asia/Kolkata') - interval '4 hours')::date, count(*)::integer
from question_progress
where last_seen_at is not null
group by user_id, ((last_seen_at at time zone 'Asia/Kolkata') - interval '4 hours')::date
on conflict (user_id, prep_date) do nothing;

create or replace function public.track_prep_question_activity()
returns trigger language plpgsql security definer set search_path = public, pg_temp as $$
declare
  delta integer;
  activity_date date;
begin
  if tg_op = 'INSERT' then
    delta := greatest(coalesce(new.attempts, 1), 1);
  else
    delta := greatest(coalesce(new.attempts, 0) - coalesce(old.attempts, 0), 0);
  end if;
  if delta = 0 or new.last_seen_at is null then return new; end if;
  activity_date := ((new.last_seen_at at time zone 'Asia/Kolkata') - interval '4 hours')::date;
  insert into public.prep_question_activity (user_id, prep_date, attempts)
  values (new.user_id, activity_date, delta)
  on conflict (user_id, prep_date) do update
    set attempts = prep_question_activity.attempts + excluded.attempts;
  return new;
end;
$$;
revoke all on function public.track_prep_question_activity() from public;
drop trigger if exists track_prep_question_activity on public.question_progress;
create trigger track_prep_question_activity
  after insert or update on public.question_progress
  for each row execute function public.track_prep_question_activity();
