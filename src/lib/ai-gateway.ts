'use server'

import { createHash } from 'node:crypto'
import { after } from 'next/server'
import { createServiceClient } from '@/lib/supabase/service'
import { callClaude, streamClaude, SONNET_MODEL, HAIKU_MODEL, HAIKU_5_5_MODEL, type ImageInput } from '@/lib/anthropic'
import { todayIST, istMidnightUtc, istDateStrToUtcMidnight } from '@/lib/date'

export type AITask =
  | 'telegram_intent'
  | 'telegram_vision'
  | 'finance_advisor'
  | 'health_advisor'
  | 'module_recommendations'
  | 'weekly_digest'
  | 'monthly_digest'
  | 'brain_qa'
  | 'estimate_food_nutrition'
  | 'astrology_reading'
  | 'astrology_characteristics'
  | 'story_critique'
  | 'ai_native_critique'
  | 'answer_critique'
  | 'mock_round_review'
  | 'model_answer'
  | 'quiz_generate'
  | 'interview_debrief'
  | 'mock_followup'

interface TaskConfig {
  model: string
  /** Output cap and effort for models that think by default (Haiku 5.5) */
  tuning?: { maxTokens?: number; effort?: 'low' | 'medium' | 'high' }
  /** null = never cache (chat-style / always-unique prompts) */
  cacheTTLSeconds: number | null
  /** Returned when the daily/monthly budget is exhausted or the call errors */
  fallback: string
}

// Haiku 5.5 thinks by default: low effort keeps the thinking short, and the
// cap leaves room for it on top of the reply.
const LOW = { maxTokens: 8000, effort: 'low' } as const
const SIX_HOURS = 6 * 60 * 60
const ONE_DAY = 24 * 60 * 60
const SEVEN_DAYS = 7 * 24 * 60 * 60
// "Effectively permanent" for content that should only regenerate when its
// own input data changes (astrology.md 3.8's characteristics profile, keyed
// off the natal chart, which only changes when birth details are re-saved)
// — the cache key already changes when the prompt does, so this TTL is a
// ceiling against indefinite staleness, not the thing doing the real work.
const ONE_YEAR = 365 * 24 * 60 * 60
const BUDGET_FALLBACK = "I'm over my AI budget for today — try again tomorrow."

const TASK_CONFIG: Record<AITask, TaskConfig> = {
  telegram_intent:        { model: HAIKU_MODEL,  cacheTTLSeconds: null,       fallback: '{"action":"help"}' },
  telegram_vision:        { model: SONNET_MODEL, cacheTTLSeconds: null,       fallback: '{"action":"help"}' },
  finance_advisor:        { model: SONNET_MODEL, cacheTTLSeconds: null,       fallback: BUDGET_FALLBACK },
  health_advisor:         { model: SONNET_MODEL, cacheTTLSeconds: null,       fallback: BUDGET_FALLBACK },
  // Narrative / structured tasks below run on Haiku 5.5 at low effort
  // (2026-10-31): a thirtieth of Sonnet's price for short summaries and JSON.
  module_recommendations: { model: HAIKU_5_5_MODEL, cacheTTLSeconds: SIX_HOURS,  fallback: '[]', tuning: LOW },
  weekly_digest:          { model: HAIKU_5_5_MODEL, cacheTTLSeconds: SIX_HOURS,  fallback: 'AI summary unavailable this week — the numbers above are still accurate.', tuning: LOW },
  monthly_digest:         { model: HAIKU_5_5_MODEL, cacheTTLSeconds: SIX_HOURS,  fallback: 'AI summary unavailable this month — the numbers above are still accurate.', tuning: LOW },
  brain_qa:               { model: SONNET_MODEL, cacheTTLSeconds: null,       fallback: BUDGET_FALLBACK },
  estimate_food_nutrition:{ model: HAIKU_5_5_MODEL, cacheTTLSeconds: SEVEN_DAYS, fallback: 'null', tuning: LOW },
  // astrology_reading's real TTL is computed dynamically per call (seconds
  // to the next calendar boundary of the period being requested — see
  // astrology/actions.ts) and passed via AskAIOptions.cacheTTLSeconds,
  // which overrides this default; SIX_HOURS here only matters as a fallback
  // for the rare code path that calls askAI('astrology_reading', ...)
  // without that override.
  astrology_reading:      { model: HAIKU_5_5_MODEL, cacheTTLSeconds: SIX_HOURS, fallback: 'Reading unavailable right now — AI budget reached for today.', tuning: LOW },
  astrology_characteristics: { model: SONNET_MODEL, cacheTTLSeconds: ONE_YEAR, fallback: 'Characteristics unavailable right now — AI budget reached for today.' },
  // Prep feedback tasks below run on Haiku 5.5 at low effort (2026-10-31):
  // the user keeps the daily AI budget at ~$0.17, and answer reviews were
  // ~80% of all spend on Haiku 4.5.
  // Prep's Story Bank rehearsal critique — reviewing a typed answer. Cached a
  // day so resubmitting the same answer doesn't pay again.
  story_critique:         { model: HAIKU_5_5_MODEL, cacheTTLSeconds: ONE_DAY, fallback: BUDGET_FALLBACK, tuning: LOW },
  // Prep Question Bank's AI-native section — interviewer feedback on a typed
  // answer; cached a day, like story_critique.
  ai_native_critique:     { model: HAIKU_5_5_MODEL, cacheTTLSeconds: ONE_DAY, fallback: BUDGET_FALLBACK, tuning: LOW },
  // Same, for the other linkless Question Bank questions (behavioral/fit,
  // and Prep-added theory, UI coding and system design) — cached a day.
  answer_critique:        { model: HAIKU_5_5_MODEL, cacheTTLSeconds: ONE_DAY, fallback: BUDGET_FALLBACK, tuning: LOW },
  // Prep Mock Round — one review of every answer in a finished round (JSON),
  // stored on the round so it's never re-run; uncached.
  mock_round_review:      { model: HAIKU_5_5_MODEL, cacheTTLSeconds: null, fallback: BUDGET_FALLBACK, tuning: LOW },
  // Prep Question Bank "Answer" button — a model answer per question. The
  // prompt is fixed per question, so it's generated once and cached a year;
  // Sonnet because this is what gets studied (Haiku drifted to dated idioms).
  model_answer:           { model: SONNET_MODEL,  cacheTTLSeconds: ONE_YEAR,   fallback: BUDGET_FALLBACK },
  // Telegram /quiz — turns bank questions into MCQ / descriptive quiz items
  // (JSON). Each result is stored in quiz_items and reused forever, so the
  // table is the cache: the prompt differs per quiz and is never re-sent.
  quiz_generate:          { model: HAIKU_5_5_MODEL, cacheTTLSeconds: null, fallback: '[]', tuning: LOW },
  interview_debrief:      { model: HAIKU_5_5_MODEL, cacheTTLSeconds: null, fallback: '{"rating":null,"summary":"AI review unavailable right now. Your notes are saved; save again to retry.","strengths":[],"gaps":[],"evidence":[],"interpretation":[],"recurringPatterns":[],"nextPractice":[]}', tuning: LOW },
  mock_followup:          { model: HAIKU_5_5_MODEL, cacheTTLSeconds: null, fallback: '{"question":"What trade-off or edge case would you consider next?"}', tuning: LOW },
}

// Static per-model pricing, USD per 1M tokens (Sonnet 4.6 / Haiku 4.5 /
// Haiku 5.5 up to 100K-token prompts).
const PRICING: Record<string, { input: number; output: number }> = {
  [SONNET_MODEL]: { input: 3.00, output: 15.00 },
  [HAIKU_MODEL]:  { input: 1.00, output: 5.00 },
  [HAIKU_5_5_MODEL]: { input: 0.10, output: 0.50 },
}

function estimateCost(model: string, inputTokens: number, outputTokens: number): number {
  const price = PRICING[model]
  if (!price) return 0
  return (inputTokens / 1_000_000) * price.input + (outputTokens / 1_000_000) * price.output
}

function cacheKeyFor(model: string, system: string | undefined, prompt: string): string {
  return createHash('sha256').update(`${model}::${system ?? ''}::${prompt}`).digest('hex')
}

// Safety ceilings, not tight budgets — tune via env once you know your real usage pattern.
const DAILY_BUDGET_USD = Number(process.env.AI_DAILY_BUDGET_USD ?? 3)
const MONTHLY_BUDGET_USD = Number(process.env.AI_MONTHLY_BUDGET_USD ?? 50)

// Telegram intent/vision parsing is what "the app" means for someone
// actively texting a bot — a background cron task (a digest, a daily-read
// pick) spending unevenly earlier in the month/day must never be able to
// fully starve that. These tasks alone may spend up to the full daily *and*
// monthly budget; every other task is checked against a lower ceiling on
// both axes that reserves this fraction exclusively for interactive
// traffic. Without this, one oversized non-interactive call earlier in the
// day (or a heavy month of digests) silently kills every Telegram bot until
// the ceiling resets, indistinguishable from a bug in the bot itself (see
// the recommend_daily_read web-search incident this guarded against — a
// single call over 80k input tokens).
// v4.0: the Prep answer reviews (Question Bank, voice drill, story
// rehearsal, Mock Round) are the job-hunt feedback loop, so they share the
// reserve too — a digest or forecast can't starve them.
const INTERACTIVE_TASKS: ReadonlySet<AITask> = new Set([
  'telegram_intent', 'telegram_vision',
  'answer_critique', 'ai_native_critique', 'story_critique', 'mock_round_review', 'model_answer',
  'quiz_generate', 'interview_debrief', 'mock_followup',
])
const INTERACTIVE_RESERVE_FRACTION = 0.3

// A "use server" file can only export async functions — Settings reads the
// ceilings through this rather than importing the constants directly.
export async function getAiBudgetLimits() {
  return { dailyBudget: DAILY_BUDGET_USD, monthlyBudget: MONTHLY_BUDGET_USD }
}

type ServiceClient = ReturnType<typeof createServiceClient>

async function spendSince(db: ServiceClient, userId: string, sinceISO: string): Promise<number> {
  const { data } = await db
    .from('ai_usage_logs')
    .select('estimated_cost_usd')
    .eq('user_id', userId)
    .gte('created_at', sinceISO)
  return (data ?? []).reduce((sum, row) => sum + Number(row.estimated_cost_usd), 0)
}

async function logUsage(
  db: ServiceClient, userId: string, task: AITask, model: string,
  inputTokens: number, outputTokens: number, cost: number, cacheHit: boolean
): Promise<void> {
  try {
    await db.from('ai_usage_logs').insert({
      user_id: userId, task, model,
      input_tokens: inputTokens, output_tokens: outputTokens,
      estimated_cost_usd: cost, cache_hit: cacheHit,
    })
  } catch {
    // Non-fatal: a logging failure shouldn't break the AI feature
  }
}

interface AskAIOptions {
  /** Skip the cache lookup (still writes the fresh result to cache) — for explicit "Regenerate" actions */
  bypassCache?: boolean
  userId?: string
  /** Image content is always unique — never cached, regardless of the task's configured TTL */
  image?: ImageInput
  /**
   * Per-call override of the task's configured cacheTTLSeconds — for the one
   * case in the app (astrology_reading) where the correct TTL genuinely
   * varies per call rather than being fixed per task (daily/monthly/yearly
   * periods each cache until their own calendar boundary, not a flat
   * duration). null disables caching for this call specifically.
   */
  cacheTTLSeconds?: number | null
}

export interface AskAIResult {
  text: string
  /** When this exact response was generated — the cache row's created_at on
   * a cache hit, or "now" on a fresh call. Lets a UI show "Updated 3 days
   * ago" on AI-derived content instead of leaving staleness invisible. */
  generatedAt: string
  /** True when `text` is the task's fallback specifically because the
   * daily/monthly spend ceiling was hit — as opposed to a missing userId or
   * a live API error. Callers that need to tell a user "I didn't understand
   * that" apart from "AI budget is exhausted right now" (e.g. the Telegram
   * handler) should check this rather than pattern-matching on `text`. */
  budgetExhausted?: boolean
  /** Which ceiling actually triggered `budgetExhausted` — absent when
   * `budgetExhausted` is false/undefined. A caller showing a "resets at
   * midnight" message needs to know this was the daily reserve and not the
   * monthly ceiling (which resets on the 1st, not tonight). */
  budgetScope?: 'daily' | 'monthly'
}

/**
 * Single entry point for every AI call in the app. Routes to the right model
 * per task, checks a response cache, enforces a daily/monthly spend ceiling,
 * and logs usage — so no feature module needs to touch the Anthropic client,
 * a model string, or cost tracking directly. `askAI()` below is the plain
 * string-returning wrapper every existing call site uses; this version
 * additionally reports when the returned text was actually generated, for
 * the handful of call sites that want to show that to the user.
 */
export async function askAIWithMeta(task: AITask, prompt: string, system?: string, opts: AskAIOptions = {}): Promise<AskAIResult> {
  const config = TASK_CONFIG[task]
  const userId = opts.userId ?? process.env.SUPABASE_USER_ID
  const now = () => new Date().toISOString()
  if (!userId) return { text: config.fallback, generatedAt: now() }

  const db = createServiceClient()
  const ttlSeconds = opts.cacheTTLSeconds !== undefined ? opts.cacheTTLSeconds : config.cacheTTLSeconds
  const cacheable = ttlSeconds !== null && !opts.image
  const key = cacheable ? cacheKeyFor(config.model, system, prompt) : null

  if (key && !opts.bypassCache) {
    const hit = await readCache(db, key, userId, task, config.model)
    if (hit) return { text: hit.response, generatedAt: hit.created_at }
  }

  const budgetScope = await budgetBlock(db, userId, task)
  if (budgetScope) return { text: config.fallback, generatedAt: now(), budgetExhausted: true, budgetScope }

  try {
    const { text, inputTokens, outputTokens } = await callClaude(prompt, system, config.model, opts.image, config.tuning)
    const cost = estimateCost(config.model, inputTokens, outputTokens)
    await logUsage(db, userId, task, config.model, inputTokens, outputTokens, cost, false)
    const generatedAt = now()

    if (key && text) await writeCache(db, key, text, config.model, ttlSeconds!)

    return { text, generatedAt }
  } catch {
    return { text: config.fallback, generatedAt: now() }
  }
}

export async function askAI(task: AITask, prompt: string, system?: string, opts: AskAIOptions = {}): Promise<string> {
  return (await askAIWithMeta(task, prompt, system, opts)).text
}

async function readCache(db: ServiceClient, key: string, userId: string, task: AITask, model: string): Promise<{ response: string; created_at: string } | null> {
  try {
    const { data: hit } = await db
      .from('ai_cache')
      .select('response, created_at')
      .eq('cache_key', key)
      .gt('expires_at', new Date().toISOString())
      .maybeSingle()
    if (hit) await logUsage(db, userId, task, model, 0, 0, 0, true)
    return hit
  } catch {
    // Cache read failure — fall through to a live call
    return null
  }
}

async function writeCache(db: ServiceClient, key: string, text: string, model: string, ttlSeconds: number): Promise<void> {
  try {
    await db.from('ai_cache').upsert(
      { cache_key: key, response: text, model, expires_at: new Date(Date.now() + ttlSeconds * 1000).toISOString() },
      { onConflict: 'cache_key' }
    )
  } catch {
    // Non-fatal: cache write failure just means the next identical call misses too
  }
}

// Which spend ceiling blocks this task right now, if any.
async function budgetBlock(db: ServiceClient, userId: string, task: AITask): Promise<'daily' | 'monthly' | null> {
  const todayStart = istMidnightUtc()
  const monthStart = istDateStrToUtcMidnight(todayIST().slice(0, 7) + '-01')
  // Fail-open on a spend-lookup error (matches the gateway's contract that no
  // page or cron job should ever break because an AI-adjacent call failed) —
  // a transient DB blip here shouldn't itself block every AI call in the app
  // for the rest of the day.
  let dailySpend = 0
  let monthlySpend = 0
  try {
    ;[dailySpend, monthlySpend] = await Promise.all([
      spendSince(db, userId, todayStart),
      spendSince(db, userId, monthStart),
    ])
  } catch {
    // Spend unknown — proceed as if nothing's been spent yet rather than
    // throwing out of the gateway.
  }
  const isInteractive = INTERACTIVE_TASKS.has(task)
  const dailyLimit = isInteractive ? DAILY_BUDGET_USD : DAILY_BUDGET_USD * (1 - INTERACTIVE_RESERVE_FRACTION)
  const monthlyLimit = isInteractive ? MONTHLY_BUDGET_USD : MONTHLY_BUDGET_USD * (1 - INTERACTIVE_RESERVE_FRACTION)
  if (dailySpend >= dailyLimit) return 'daily'
  if (monthlySpend >= monthlyLimit) return 'monthly'
  return null
}

function textStream(text: string): ReadableStream<Uint8Array> {
  return new ReadableStream({
    start(controller) {
      controller.enqueue(new TextEncoder().encode(text))
      controller.close()
    },
  })
}

/**
 * askAI's streaming twin for text shown as it's written, with the same model
 * routing, cache, budget and usage log. A cache hit or the budget fallback
 * arrives as one chunk. A failed call errors the stream instead of sending
 * the fallback, so the reader keeps any partial text and can retry. Only a
 * complete reply is cached.
 *
 * If the reader leaves, a cacheable reply still runs to the end, because the
 * next request then gets it free; anything else is aborted to stop the spend,
 * and its output tokens are estimated, since the final count never arrives.
 *
 * Call it from a route handler: it uses after() to finish logging once the
 * response has ended.
 */
export async function streamAI(task: AITask, prompt: string, system?: string, opts: Pick<AskAIOptions, 'userId' | 'cacheTTLSeconds'> = {}): Promise<ReadableStream<Uint8Array>> {
  const config = TASK_CONFIG[task]
  const userId = opts.userId ?? process.env.SUPABASE_USER_ID
  if (!userId) return textStream(config.fallback)

  const db = createServiceClient()
  const ttlSeconds = opts.cacheTTLSeconds !== undefined ? opts.cacheTTLSeconds : config.cacheTTLSeconds
  const key = ttlSeconds !== null ? cacheKeyFor(config.model, system, prompt) : null

  if (key) {
    const hit = await readCache(db, key, userId, task, config.model)
    if (hit) return textStream(hit.response)
  }
  if (await budgetBlock(db, userId, task)) return textStream(config.fallback)

  const upstream = streamClaude(prompt, system, config.model, config.tuning)
  const encoder = new TextEncoder()
  let readerGone = false
  let settle = () => {}
  const settled = new Promise<void>(resolve => { settle = resolve })
  after(() => settled)

  return new ReadableStream<Uint8Array>({
    async start(controller) {
      let text = ''
      let inputTokens = 0
      let outputTokens = 0
      let chars = 0
      let complete = false
      let failure: unknown = null
      try {
        for await (const event of upstream) {
          if (event.type === 'message_start') inputTokens = event.message.usage.input_tokens
          else if (event.type === 'message_delta') outputTokens = event.usage.output_tokens
          else if (event.type === 'content_block_delta') {
            if (event.delta.type === 'text_delta') {
              text += event.delta.text
              chars += event.delta.text.length
              if (!readerGone) controller.enqueue(encoder.encode(event.delta.text))
            } else if (event.delta.type === 'thinking_delta') {
              chars += event.delta.thinking.length
            }
          }
        }
        complete = !upstream.aborted
      } catch (e) {
        failure = e
      }
      // Stopped early: about 4 characters a token.
      const tokensOut = complete ? outputTokens : Math.max(outputTokens, Math.ceil(chars / 4))
      await logUsage(db, userId, task, config.model, inputTokens, tokensOut, estimateCost(config.model, inputTokens, tokensOut), false)
      if (complete && key && text) await writeCache(db, key, text, config.model, ttlSeconds!)
      if (!readerGone) {
        if (failure) controller.error(failure)
        else controller.close()
      }
      settle()
    },
    cancel() {
      readerGone = true
      if (!key) upstream.abort()
    },
  })
}
