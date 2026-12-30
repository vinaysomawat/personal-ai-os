# Personal OS dead-code audit

Scope: repository source, scripts, Next.js entry points, and read-only production Supabase public schema. No application data was changed. Database counts are a snapshot and do not establish whether external consumers exist.

## Cleanup status

The unreferenced files and exports listed below have been removed. Production build and TypeScript checks passed. Database retirement remains a separate decision because some tables contain user data.

## Confirmed unreferenced application files

- `src/features/prep/components/TopicLinks.tsx` and `src/features/prep/topic-links.ts` form an isolated component and link catalog. No route or other component imports the component. They correspond to the removed per-question resource container.

## Unused exports

At audit time these had no call sites beyond their declarations. The cleanup removed them and their exclusively used helpers.

- `src/features/prep/war.ts` — `paceLabel`
- `src/features/prep/dayplan.ts` — `mealsOf`
- `src/features/prep/mock.ts` — `interviewReportOptions` and its `InterviewReportOption` type
- `src/features/prep/readiness.ts` — `weakestAreas`
- `src/features/prep/components/MockHistory.tsx` — `categoryLabel` and its sole `BANK_CATEGORIES` import
- `src/features/prep/focus-policy.mjs` — `DAILY_ACTIVITY_MINUTES` and `prioritizeCategories`; keep `weeklyFocus` and `sundayMinutes`
- `src/features/astrology/i18n/hi.ts` — `RASHI_HI`

## Production tables without repository references

| Table | Rows at audit | Notes |
| --- | ---: | --- |
| company_guides | 1 | No app or script references found |
| interview_preps | 2 | No app or script references found |
| stories | 15 | No app or script references found; preserve or migrate user content first |
| story_rehearsals | 0 | No app or script references found; foreign key to stories |

These are candidates for retirement, not authorization to drop data. Verify external clients, take a backup, and use a new migration if retiring them. The four tables have no incoming foreign keys from outside this group. No public database functions were found in the schema inventory. Views, policies, triggers and external consumers need review before removal.

## Legacy paths still referenced

- `quiz_items` (30 rows), `quiz_sessions` (0), `quiz_answers` (0) support Telegram quiz callbacks. `/quiz` now redirects to the web app, but old inline buttons and poll answers can still reach the handlers. Retire only after deciding to discontinue old callbacks.
- `coding_daily_questions` is read in prep history and data export and written by a maintenance script. Check historical progress before retiring.
- `skills` (4 rows) is included in settings export. Preserve until the export contract and any external consumers are reviewed.
- `telegram_drills` (0 rows) remains reachable through Daily bot drill commands. Empty does not mean unused.
- `roadmap_progress` and `roadmap_steps` still serve the AI Engineer tab. Keep them.

## Other findings

- Growth tables were absent from the production public schema at audit. Historical Growth migrations and the cleanup migration remain in version control for migration history.
- Dynamic imports and Telegram module dispatch are in use. Do not delete modules merely because a static named-import scan reports their exports unused.
- TypeScript unused-local and unused-parameter checks passed. Static module reachability found two isolated source files listed above. Framework entry points and dynamically loaded components were included.
- The audit cannot prove the absence of external consumers or runtime-only paths. No database objects were dropped or deployed as part of this cleanup.
