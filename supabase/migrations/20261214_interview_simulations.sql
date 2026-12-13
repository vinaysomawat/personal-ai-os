-- Keep real interview prompts in their own Question Bank category and retain
-- the original kind of question on each provenance entry for round filtering.
update coding_questions q
set interview_sources = (
      select jsonb_agg(
        source || jsonb_build_object('question_type', coalesce(source->>'question_type', q.category))
        order by coalesce((source->>'order')::int, 0)
      )
      from jsonb_array_elements(q.interview_sources) as entry(source)
    ),
    category = 'interview-experience',
    source = 'Interview experience',
    url = null
where jsonb_typeof(q.interview_sources) = 'array'
  and jsonb_array_length(q.interview_sources) > 0;

-- New simulations are organized by interview round type. Preserve all historic
-- values so past Mock Round records remain valid and readable.
alter table mock_rounds drop constraint if exists mock_rounds_format_check;
alter table mock_rounds add constraint mock_rounds_format_check
  check (format in (
    'focused', 'screen', 'behavioral', 'system-design', 'machine-coding',
    'code-review', 'ai-assisted', 'ai-system-design', 'interview-report',
    'js-dsa', 'hiring-manager', 'experience-mix'
  ));
