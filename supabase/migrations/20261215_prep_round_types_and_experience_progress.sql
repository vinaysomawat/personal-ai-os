-- Persist completion marks for the linked real interview reports.
create table if not exists interview_experience_progress (
  user_id uuid not null references auth.users(id) on delete cascade,
  url text not null,
  completed_at timestamptz not null default now(),
  primary key (user_id, url)
);

alter table interview_experience_progress enable row level security;
create policy "select own interview experience progress" on interview_experience_progress
  for select using (auth.uid() = user_id);
create policy "insert own interview experience progress" on interview_experience_progress
  for insert with check (auth.uid() = user_id);
create policy "update own interview experience progress" on interview_experience_progress
  for update using (auth.uid() = user_id) with check (auth.uid() = user_id);
create policy "delete own interview experience progress" on interview_experience_progress
  for delete using (auth.uid() = user_id);

-- Keep historical formats valid while adding the new round-based technical format.
alter table mock_rounds drop constraint if exists mock_rounds_format_check;
alter table mock_rounds add constraint mock_rounds_format_check
  check (format in (
    'focused', 'screen', 'behavioral', 'system-design', 'machine-coding',
    'code-review', 'ai-assisted', 'ai-system-design', 'interview-report',
    'js-dsa', 'hiring-manager', 'experience-mix', 'technical-interview'
  ));
