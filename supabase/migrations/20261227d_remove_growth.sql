-- Growth has been removed from the application. Drop only its own objects.
-- This permanently deletes any data stored in the two Growth tables.
drop function if exists public.growth_search_notes(text);
drop function if exists public.growth_confirm_expenses(jsonb);
drop function if exists public.growth_reverse_expense(uuid);
drop table if exists public.growth_records;
drop table if exists public.growth_preferences;
