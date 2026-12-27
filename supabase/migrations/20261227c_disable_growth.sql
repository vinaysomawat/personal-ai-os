-- Retire Growth access while preserving any owner data and migration history.
revoke all on table public.growth_preferences, public.growth_records from anon, authenticated;
revoke all on function public.growth_search_notes(text) from public, anon, authenticated;
revoke all on function public.growth_confirm_expenses(jsonb) from public, anon, authenticated;
revoke all on function public.growth_reverse_expense(uuid) from public, anon, authenticated;
