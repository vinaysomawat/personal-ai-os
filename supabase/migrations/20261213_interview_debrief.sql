-- Prep interview loop debrief: user notes plus a structured AI review.
alter table interview_preps add column if not exists debrief jsonb;
