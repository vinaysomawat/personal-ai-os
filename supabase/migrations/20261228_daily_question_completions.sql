-- One completion per prep day, independent of later attempts on the question.
create table if not exists daily_question_completions (
  user_id uuid not null references auth.users(id) on delete cascade,
  prep_date date not null,
  question_id uuid not null references coding_questions(id) on delete cascade,
  completed_at timestamptz not null default now(),
  primary key (user_id, prep_date)
);
alter table daily_question_completions enable row level security;
create policy "select own daily question completions" on daily_question_completions
  for select using (auth.uid() = user_id);
create policy "insert own daily question completions" on daily_question_completions
  for insert with check (auth.uid() = user_id);
