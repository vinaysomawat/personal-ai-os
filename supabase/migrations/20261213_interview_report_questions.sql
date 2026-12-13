-- Real interview question provenance. The report date is the publication
-- date; interview_date stays null unless the report explicitly gives it.
alter table coding_questions
  add column if not exists interview_sources jsonb not null default '[]'::jsonb;

alter table mock_rounds drop constraint if exists mock_rounds_format_check;
alter table mock_rounds add constraint mock_rounds_format_check
  check (format in ('focused', 'screen', 'behavioral', 'system-design', 'machine-coding', 'code-review', 'ai-assisted', 'ai-system-design', 'interview-report'));
