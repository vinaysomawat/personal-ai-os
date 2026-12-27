# Growth implementation plan

Growth is an optional private extension. Existing module routes, calculations,
plans, bot commands and cron schedules remain authoritative.

| Phase | Extension point | Delivery |
| --- | --- | --- |
| P0 | Settings, profile menu, Supabase owner policies | Disabled preferences, private Growth route, goals and bounded read models |
| P1 | Prep evidence, AI Gateway | Learning evidence, manual engineering proof and private review drafts, weekly review |
| P2 | Existing date and Telegram dispatch helpers | Private notes, commitments and obligations, explicit capture |
| P3 | Finance calculations and expense contract | Reviewed CSV import and scenario comparison |
| P4 | Prep focus sessions and optional source adapters | Time summary, saved opportunities and public source integration |
| P5 | Growth actions and existing Gateway | Evidence based recommendations, decisions, optional delivery |
| P6 | Existing CI and Node test conventions | Privacy checks, fixtures and operations guide |

The current Prep Story Bank is retired despite references in the specification.
Growth does not recreate it. The existing risk queue stays authoritative.
Source adapters require explicit consent. No production migration or deployment
is part of this implementation.

## Validation status

P0–P5 have local implementations behind opt-in controls. P6 includes Node fixtures, lint and production build checks, CI wiring and the [operations guide](modules/growth.md). Live migration, RLS, authenticated browser and provider smoke checks require a disposable Supabase environment and configured test accounts; they have not been run here.
