# Growth

Growth is a private, optional workspace. Enable individual capabilities in Settings → Growth. Nothing is collected from optional sources and no Growth messages are sent by default. Existing Prep, Finance, Health, reminders and War Mode remain authoritative.

## Workflows

| Area | Behavior |
| --- | --- |
| Overview | Owner goals and decision reviews, up to three evidence based actions with feedback, and an on-demand weekly review. |
| Learn | Recent existing Prep ratings and topic evidence; separate recall cards for topics outside the bank. Three most recent scored answers of at least 7 demonstrate a topic; unscored evidence is not mastery. |
| Work | Manual proof and opportunities, optional public GitHub metadata and an allowlisted public feed. Approve proof after adding a tradeoff; review and redact drafts before downloading. |
| Life | Private notes and commitments, full text note search, recurrence and a review of loaded notes by month or year. |
| Admin | Due dates, recurring obligations, snooze and completion. Existing reminders are not changed. |
| Money | Reviewed INR statement imports, reversible imported expenses and scenario comparisons using the existing loan/runway helpers. |
| Time | Seven Prep days of focus sessions, with planned and measured time separated. Optional daily summary imports remain separate to avoid double counting. |

The main view loads the latest 1,000 Growth records and up to 1,000 rows per legacy evidence query. Note search queries the owner's entire active note set, returning at most 100 results. Export paginates all Growth records. Life review and suggestions use the loaded window, not an exhaustive historical analysis. Missing data is unknown, not a negative score.

## Setup and operation

1. Back up your database. Apply the new migrations in filename order: `20261227_growth.sql`, then `20261227b_growth_import.sql`. Do not rerun migrations already applied.
2. Open Settings → Growth, enable Growth and select the capabilities you want. Save, then open Growth from the profile menu. Disable a capability at any time to stop its processing; records are retained for export or when re-enabled.
3. For public GitHub metadata, enable portfolio and GitHub permission, connect a public repository and press Sync. Only recent metadata is read (up to 40 each of closed PRs, releases and commits); private repos and redirects are rejected. Rate limits or unavailable sources are shown as errors. For the optional feed, enable opportunities and feed permission; the allowlist currently contains `https://hnrss.org/frontpage`. Feed titles and links are untrusted display data.
4. For statements, supply CSV columns `date,amount,currency,description,external_id`. Dates use YYYY-MM-DD, currency must be INR and debits are negative. Review classifications and possible manual matches before confirming. Credits, transfers, refunds and card repayments do not create expenses. EMI is an expense only when explicitly confirmed. Stable source labels and IDs deduplicate retries; without an ID, identical rows are distinguished by occurrence in that file. Reverse an import to remove only an unchanged expense created by that import; linked existing expenses are preserved.
5. Time imports accept CSV `date,minutes,externalId` or JSON objects with the same fields. Use stable IDs per source. Preview before confirming. Imports do not modify Prep sessions.
6. AI weekly synthesis is a separate opt-in. It sends aggregate sections only to the existing gateway; invalid responses or budget fallback leave the deterministic review intact. No private journal text is sent. Review gateway spending in Settings.
7. Optional Daily bot briefs require the existing planner bot token, allowed chat ID, `SUPABASE_USER_ID` and `CRON_SECRET`. The daily job runs at 03:00 UTC (08:30 IST), with weekly review on Sunday. War Mode suppresses delivery unless explicitly allowed. A delivery is claimed before sending; uncertain acknowledgements are not automatically retried. No new credentials are required for local workflows.
8. `/grownote text` on the Daily bot explicitly captures a private note when memory is enabled. Ordinary messages and voice continue through the existing pipeline. The command is intentionally not a voice capture mode. Run the existing webhook setup script if updating registered commands.
9. Export from Growth or Settings. Archive/delete records individually. Optional retention permanently deletes archived notes and time records older than the configured number of days on the daily job; zero disables retention. Disconnect a source with the purge option to remove its imported records.

## Safety and limitations

Owner RLS and authenticated server actions scope records. The expense import RPC runs as the caller, locks per user and writes atomically; changed imported expenses cannot be reversed automatically. Disable Growth in Settings to stop new processing and delivery. To remove Growth completely, export first, disable it, and separately review a database migration to remove only its objects. Do not drop legacy tables.

Scenario figures are assumptions, not financial advice. No transfers, applications, publishing or external messages to third parties are performed. Source sync is manual. There is no bank OAuth, private repository access, calendar integration, automatic voice capture, public portfolio, or vector search.

## Verification

Run `npm run test:growth`, `npm run lint` and `npm run build`. The Node fixture suite uses synthetic data and mocked source responses. For database verification, use a disposable Supabase project with two test users: apply migrations in order, check owner isolation and anonymous denial for both tables and RPCs, import the same CSV twice, test reversal of linked/changed expenses, and verify existing ledger totals. Check disabled and enabled Settings, keyboard/mobile views, Daily bot command routing, and cron authorization in that environment. No live personal data is required.
