import blogLinks from './greatfrontend-blogs.json'
import experienceLinks from './interview-experience-links.json'
import type { SupabaseClient } from '@supabase/supabase-js'
import { unstable_cache } from 'next/cache'
import { createServiceClient } from '@/lib/supabase/service'
import { prepToday, prepDaysAgo, toPrepDateStr, prepDayStartUtc } from '@/lib/date'
import type { MockRound } from './mock'
import { BANK_CATEGORIES, baseKey, catOf, isRedoDue, type CategoryCoverage } from './hunt'
import { isRetired } from './retired-questions'
import { dailyQuestionStreak, greatFrontendQuestionOfDay, isDailyQuestionCategory, type DailyQuestionStreak } from './question-of-day'
import { DEFAULT_TEMPLATE, applyTodayPatch, layoutDay, matchesLegacyDefault, patchTouchesBlocks, planItems, templateOf, type TodayPatch } from './dayplan'
import type { RoadmapProgress, RoadmapStepDone } from './roadmap'
import { computeReadinessMatrix, type CodingHistoryRow } from './readiness'
import { blockProgress, windowOf, blockReached, canFinishBlock, categoryGap, dayPace, focusedMinutes, minutesPerQuestion, type ProgressCtx, isGoodDay, focusSeconds, nowBlock, revisionQueue, topicWeakness, warReadiness, type FocusSession } from './war'
import type { BankQuestion, PrepBlock, PrepSession, PrepSettings } from './types'

// Prep's data layer — plain server module (not 'use server', so none of
// this is a publicly callable action). actions.ts wraps it with the
// signed-in user; the War Mode crons and the Daily bot call it with the
// service client.

// Consecutive days with a completed session (today given grace).
export function prepStreak(sessions: { date: string; completed_at: string | null }[], today: string): number {
  const done = new Set(sessions.filter(s => s.completed_at).map(s => s.date))
  let streak = 0
  const cursor = new Date(`${today}T00:00:00Z`)
  for (let i = 0; i < 3650; i++) {
    const d = cursor.toISOString().slice(0, 10)
    if (done.has(d)) { streak++; cursor.setUTCDate(cursor.getUTCDate() - 1) }
    else if (i === 0) cursor.setUTCDate(cursor.getUTCDate() - 1)
    else break
  }
  return streak
}

// Everything the Prep page (and the Telegram coach) needs, building and
// persisting today's plan on first load. Takes a client so the cookie-based
// page action and the service-role crons share one code path.
export async function loadPrepData(supabase: SupabaseClient, userId: string) {
  const user = { id: userId }
  const today = prepToday()

  // One round of parallel reads (settings and the bank included).
  const [mockRes, codingRes, sessionsRes, focusRes, roadmapRes, stepsRes, experienceProgressRes, settings, bank, dailyStreak] = await Promise.all([
    supabase.from('mock_rounds').select('id, format, items, duration_seconds, created_at, review').eq('user_id', user.id).order('created_at', { ascending: false }).limit(500),
    supabase.from('coding_daily_questions').select('completed, outcome, completed_at, question:coding_questions(category, topics)').eq('user_id', user.id).eq('completed', true).gte('completed_at', prepDayStartUtc(90)),
    supabase.from('prep_sessions').select('*').eq('user_id', user.id).gte('date', prepDaysAgo(60)).order('date', { ascending: false }),
    supabase.from('prep_focus_sessions').select('*').eq('user_id', user.id).gte('date', prepDaysAgo(6)).order('started_at', { ascending: true }),
    // AI Engineer tab: finished roadmap weeks with their proof.
    supabase.from('roadmap_progress').select('week, proof_url, metric, notes, completed_at').eq('user_id', user.id).order('week'),
    // Ticked steps of the AI engineering path (empty until the migration runs).
    supabase.from('roadmap_steps').select('week, step, done_at').eq('user_id', user.id),
    supabase.from('interview_experience_progress').select('url').eq('user_id', user.id),
    getPrepSettings(supabase, user.id),
    getQuestionBank(supabase, user.id),
    getDailyQuestionStreak(supabase, user.id, today),
  ])
  const completedLinks = new Set(((experienceProgressRes.data ?? []) as { url: string }[]).map(row => row.url))
  const coverage = bankCoverage(bank, today).map(c => {
    const links = c.key === 'blogs' ? blogLinks : c.key === 'interview-experience' ? experienceLinks : null
    if (!links) return c
    const seen = links.filter(link => completedLinks.has(link.url)).length
    return { ...c, total: links.length, seen, earned: seen }
  })

  const readiness = computeReadinessMatrix((codingRes.data ?? []) as unknown as CodingHistoryRow[],
    // A question whose answer or key points were ever revealed can't be used
    // as a trustworthy readiness signal, even if it was reviewed afterward.
    bank.filter(q => q.last_rating !== null && !q.revealed_at).map(q => ({ category: q.category, topics: q.topics, rating: q.last_rating! })))
  // Empty (not an error) until the mock_rounds migration has run.
  const template = templateOf(settings.day_template)
  const mockRounds = (mockRes.data ?? []) as MockRound[]
  const weakness = topicWeakness(bank, today)
  const roadmapSteps = (stepsRes.data ?? []) as RoadmapStepDone[]
  let sessions = (sessionsRes.data ?? []) as PrepSession[]
  let todaySession = sessions.find(s => s.date === today) ?? null
  if (!todaySession) {
    // The recommended plan: the day template's minutes for this weekday.
    const planned = planItems(today, template, {
      coverage,
      gaps: Object.fromEntries(BANK_CATEGORIES.map(c => [c.key, categoryGap(c.key, readiness)])),
      focusTopic: weakness.find(w => w.category === 'quiz')?.topic ?? null,
      mockDoneToday: mockRounds.some(r => toPrepDateStr(r.created_at) === today),
      mockDoneFormats: mockRounds.filter(r => toPrepDateStr(r.created_at) === today).map(r => r.format),
      roadmapSteps,
    })
    const blocks = planned
    const { data: inserted } = await supabase.from('prep_sessions')
      .upsert({ user_id: user.id, date: today, focus: 'Today', blocks }, { onConflict: 'user_id,date', ignoreDuplicates: true })
      .select('*')
    todaySession = ((inserted ?? [])[0] as PrepSession | undefined) ?? null
    if (!todaySession) {
      const { data } = await supabase.from('prep_sessions').select('*').eq('user_id', user.id).eq('date', today).maybeSingle()
      todaySession = (data as PrepSession | null) ?? null
    }
    if (todaySession) sessions = [todaySession, ...sessions]
  }

  // Existing day rows were materialized before the simplified planner. Replace
  // those old containers with the new category blocks so they cannot linger
  // on Today after the new template has loaded.
  if (todaySession) {
    const groups = new Map<string, PrepBlock[]>()
    for (const block of todaySession.blocks) {
      if (!block.key.startsWith('bank:')) continue
      const base = baseKey(block.key)
      groups.set(base, [...(groups.get(base) ?? []), block])
    }
    const oldThirtyMinuteWrap = [...groups.values()].some(group => group.length > 1 && group.every(block => block.minutes === 30))
    const hadRetiredSlots = !!(todaySession as PrepSession & { interview?: unknown }).interview || todaySession.blocks.some(block => block.key.startsWith('focus:') || baseKey(block.key) === 'mock'
      || (block.key.startsWith('bank:') && !['bank:interview-experience', 'bank:blogs', 'bank:apply'].includes(baseKey(block.key)))
      || (baseKey(block.key) === 'apply' && block.key !== 'apply')) || oldThirtyMinuteWrap
    if (hadRetiredSlots) {
      const recommended = planItems(today, template, {
        coverage,
        gaps: Object.fromEntries(BANK_CATEGORIES.map(c => [c.key, categoryGap(c.key, readiness)])),
        focusTopic: weakness.find(w => w.category === 'quiz')?.topic ?? null,
        mockDoneToday: mockRounds.some(round => toPrepDateStr(round.created_at) === today),
        mockDoneFormats: mockRounds.filter(round => toPrepDateStr(round.created_at) === today).map(round => round.format),
        roadmapSteps,
      })
      const oldByKey = new Map(todaySession.blocks.map(block => [block.key, block]))
      const retainedCustom = todaySession.blocks.filter(block => block.key.startsWith('custom:'))
      const blocks = [...recommended.map(block => {
        const previous = oldByKey.get(block.key)
        return { ...block, done: previous?.minutes === block.minutes ? previous.done : false }
      }), ...retainedCustom]
      const { data } = await supabase.from('prep_sessions').update({ blocks, interview: null }).eq('id', todaySession.id).select('*').single()
      if (data) {
        todaySession = data as PrepSession
        sessions = sessions.map(session => session.id === todaySession!.id ? todaySession! : session)
      }
    }
  }

  // Add the reading allocation once to existing plans. Preserve all other
  // settings and today's edits, and respect an explicitly disabled blog block.
  if (!Object.hasOwn(settings.day_template?.minutes ?? {}, 'bank:blogs')) {
    if (todaySession && !todaySession.blocks.some(b => baseKey(b.key) === 'bank:blogs')) {
      const blogBlock = planItems(today, template, { coverage }).find(b => baseKey(b.key) === 'bank:blogs')
      if (blogBlock) {
        const blocks = [...todaySession.blocks, blogBlock]
        const { data } = await supabase.from('prep_sessions').update({ blocks }).eq('id', todaySession.id).select('*').single()
        if (data) {
          todaySession = data as PrepSession
          sessions = sessions.map(session => session.id === todaySession!.id ? todaySession! : session)
        }
      }
    }
    // Save the new default so removing today's block remains effective.
    const { day_template } = settings
    if (todaySession) {
      await supabase.from('prep_settings').upsert({
        user_id: user.id, day_start_min: settings.day_start_min,
        day_template: { ...(day_template ?? template), minutes: { ...(day_template?.minutes ?? template.minutes), 'bank:blogs': 45 } },
      }, { onConflict: 'user_id' })
    }
  }

  const nextBlog = blogLinks.find(link => !completedLinks.has(link.url))
  if (todaySession) {
    todaySession = {
      ...todaySession,
      blocks: todaySession.blocks.map(block => baseKey(block.key) === 'bank:blogs'
        ? { ...block, detail: nextBlog ? `Read next · ${nextBlog.title}. Open Blogs and mark it done after reading.` : 'All blog articles are marked done.' }
        : block),
    }
  }

  // Today on the clock: the plan's items laid into the template's sessions
  // from today's start, around any interviews (dayplan.ts).
  const layout = layoutDay(todaySession?.blocks ?? [], template, todaySession?.start_min ?? settings.day_start_min, todaySession?.breaks ?? [])

  return {
    today,
    session: todaySession,
    template,
    planned: layout.rows,
    dropped: layout.dropped,
    window: windowOf(layout.rows),
    streak: prepStreak(sessions, today),
    sessionsLast7: sessions.filter(s => s.date >= prepDaysAgo(6) && s.completed_at).length,
    // The 13 days before today, oldest first: % of each day's plan done (whole
    // blocks only — per-question partial credit isn't kept for past days).
    recentScores: Array.from({ length: 13 }, (_, i) => prepDaysAgo(13 - i)).map(date => {
      const s = sessions.find(x => x.date === date)
      return { date, score: s?.blocks.length ? dayPace(s.blocks, 99).donePct : null, good: !!s && isGoodDay(s.blocks) }
    }),
    dailyStreak,
    dailyQuestion: await getDailyQuestionTarget(supabase, user.id, today, bank),
    completedExperiences: ((experienceProgressRes.data ?? []) as { url: string }[]).map(row => row.url),
    mockRounds,
    // War Mode (all deterministic, war.ts).
    war: warReadiness(readiness, mockRounds),
    weakness: weakness.slice(0, 8),
    revision: revisionQueue(bank, today),
    focusSessions: (focusRes.data ?? []) as FocusSession[],
    roadmap: (roadmapRes.data ?? []) as RoadmapProgress[],
    roadmapSteps,
    readiness,
    settings,
    // Coverage + today's planned minutes per category, read from the stored
    // plan; quota = the questions that fit them (sizes the redo slots).
    coverage: coverage.map(c => {
      const categoryBlocks = (todaySession?.blocks ?? []).filter(x => x.key.startsWith('bank:') && catOf(x.key) === c.key)
      const minutes = categoryBlocks.reduce((sum, block) => sum + block.minutes, 0)
      return { ...c, minutes, quota: minutes ? Math.max(1, Math.floor(minutes / minutesPerQuestion(c.key))) : 0 }
    }),
    bank,
  }
}

export async function getPrepSettings(supabase: SupabaseClient, userId: string): Promise<PrepSettings> {
  const { data } = await supabase.from('prep_settings').select('day_start_min, day_template').eq('user_id', userId).maybeSingle()
  const storedTemplate = data?.day_template as PrepSettings['day_template']
  const legacyDefault = matchesLegacyDefault(storedTemplate)
    || (!data?.day_template && [9 * 60 + 30, 11 * 60].includes(data?.day_start_min ?? -1))
  const templateStart = templateOf(storedTemplate).sessions[0]?.start
  return {
    // A saved template's first session time is canonical. Older settings can
    // retain a different day_start_min, which otherwise makes Today drift
    // from the Default plan editor.
    day_start_min: legacyDefault ? DEFAULT_TEMPLATE.sessions[0].start : storedTemplate ? templateStart ?? data?.day_start_min ?? DEFAULT_TEMPLATE.sessions[0].start : data?.day_start_min ?? DEFAULT_TEMPLATE.sessions[0].start,
    day_template: storedTemplate ?? null,
  }
}

// PostgREST caps a response at 1,000 rows, and the bank is past that —
// page through it so no category gets silently truncated. Pages are read
// two at a time (the pool is ~1,200 rows, so usually one round trip).
type PoolRow = { id: string; title: string; difficulty: string; url: string | null; category: string; topics: string[] | null; sort_order: number | null; answer_hints: string | null; body: string | null; interview_sources: BankQuestion['interview_sources'] }
async function fetchAllQuestions(supabase: SupabaseClient): Promise<PoolRow[]> {
  const PAGE = 1000
  const page = async (n: number) => {
    const { data, error } = await supabase.from('coding_questions')
      .select('id, title, difficulty, url, category, topics, sort_order, answer_hints, body, interview_sources').order('id').range(n * PAGE, n * PAGE + PAGE - 1)
    if (error) throw new Error(error.message)
    return (data ?? []) as PoolRow[]
  }
  const rows: PoolRow[] = []
  for (let n = 0; ; n += 2) {
    const [a, b] = await Promise.all([page(n), page(n + 1)])
    rows.push(...a, ...b)
    if (b.length < PAGE) return rows
  }
}

// The question pool is global (no user_id) and only changes when the seed
// scripts run, so it is cached for an hour across requests — the Prep page,
// the Daily bot and the crons all read it. Your own progress is never cached.
const questionPool = unstable_cache(() => fetchAllQuestions(createServiceClient()), ['prep-question-pool-v2-interview-sources'], { revalidate: 3600, tags: ['question-pool'] })

export async function getDailyQuestionTarget(db: SupabaseClient, userId: string, today: string, bank?: BankQuestion[]): Promise<{ id: string; category: string } | null> {
  const [{ data: completed }, questions] = await Promise.all([
    db.from('daily_question_completions').select('question_id').eq('user_id', userId).eq('prep_date', today).maybeSingle(),
    bank ? Promise.resolve(bank) : getQuestionBank(db, userId),
  ])
  // Keep today's completed pick available for the streak and navigation.
  const saved = completed?.question_id
    ? questions.find(q => q.id === completed.question_id && isDailyQuestionCategory(q.category))
    : null
  const daily = saved ?? greatFrontendQuestionOfDay(questions, today)
  return daily ? { id: daily.id, category: daily.category } : null
}

export async function getDailyQuestionStreak(db: SupabaseClient, userId: string, today: string): Promise<DailyQuestionStreak> {
  const dates: string[] = []
  for (let offset = 0; ; offset += 1000) {
    const { data, error } = await db.from('daily_question_completions').select('prep_date')
      .eq('user_id', userId).order('prep_date').range(offset, offset + 999)
    if (error) {
      console.error('Could not load daily question streak:', error.message)
      break
    }
    dates.push(...(data ?? []).map(row => row.prep_date as string))
    if ((data?.length ?? 0) < 1000) break
  }
  return dailyQuestionStreak(dates, today)
}

// The target is resolved on the server before saving the answer.
export async function recordDailyQuestionCompletion(db: SupabaseClient, userId: string, ids: string[], today: string, daily: { id: string; category: string } | null): Promise<DailyQuestionStreak | null> {
  if (!daily || !ids.includes(daily.id)) return null
  const { error } = await db.from('daily_question_completions').upsert({
    user_id: userId, prep_date: today, question_id: daily.id,
  }, { onConflict: 'user_id,prep_date', ignoreDuplicates: true })
  if (error) {
    console.error('Could not record daily question completion:', error.message)
    return null
  }
  return getDailyQuestionStreak(db, userId, today)
}

// Supabase caps each response at 1,000 rows. Read every progress row so
// completed questions cannot reappear in the daily selection.
async function allRows<T>(page: (from: number, to: number) => PromiseLike<{ data: T[] | null; error: { message: string } | null }>): Promise<T[]> {
  const rows: T[] = []
  for (let offset = 0; ; offset += 1000) {
    const { data, error } = await page(offset, offset + 999)
    if (error) throw new Error(error.message)
    rows.push(...(data ?? []))
    if ((data?.length ?? 0) < 1000) return rows
  }
}

export async function getQuestionBank(supabase: SupabaseClient, userId: string): Promise<BankQuestion[]> {
  const [questions, progress, coding] = await Promise.all([
    questionPool(),
    allRows((from, to) => supabase.from('question_progress').select('question_id, last_seen_at, last_answer, last_rating, last_rated_at, attempts, revealed_at').eq('user_id', userId).order('question_id').range(from, to)),
    allRows((from, to) => supabase.from('coding_daily_questions').select('question_id, completed_at').eq('user_id', userId).eq('completed', true).order('question_id').range(from, to)),
  ])
  // Last practiced = the newer of a Question Bank / Mock Round answer and a
  // completed pick from the old Coding module (history), so that work counts as covered.
  const lastSeen = new Map<string, string>()
  const answers = new Map<string, string | null>()
  const ratings = new Map<string, { last_rating: number | null; last_rated_at: string | null }>()
  const attempts = new Map<string, number>()
  const revealed = new Map<string, string | null>()
  const touch =(id: string, at: string) => { if ((lastSeen.get(id) ?? '') < at) lastSeen.set(id, at) }
  for (const c of coding ?? []) if (c.completed_at) touch(c.question_id, c.completed_at)
  for (const p of progress ?? []) { touch(p.question_id, p.last_seen_at); answers.set(p.question_id, p.last_answer); ratings.set(p.question_id, { last_rating: p.last_rating ?? null, last_rated_at: p.last_rated_at ?? null }); attempts.set(p.question_id, p.attempts); revealed.set(p.question_id, p.revealed_at ?? null) }
  return questions.filter(q => !isRetired(q)).map(q => ({
    ...q, topics: q.topics ?? [],
    last_seen_at: lastSeen.get(q.id) ?? null,
    last_answer: answers.get(q.id) ?? null,
    last_rating: ratings.get(q.id)?.last_rating ?? null,
    last_rated_at: ratings.get(q.id)?.last_rated_at ?? null,
    attempts: attempts.get(q.id) ?? 0,
    revealed_at: revealed.get(q.id) ?? null,
  }))
}

export function bankCoverage(bank: BankQuestion[], today: string): CategoryCoverage[] {
  return BANK_CATEGORIES.map(cat => {
    const qs = bank.filter(q => q.category === cat.key)
    return {
      key: cat.key, label: cat.label, total: qs.length,
      seen: qs.filter(q => q.last_seen_at).length,
      // Seen *and* rated ≥7 on an attempt before the answer/key points were
      // ever revealed — the real mastery number, not just exposure.
      earned: qs.filter(q => q.last_seen_at && q.last_rating !== null && q.last_rating >= 7 && !q.revealed_at).length,
      doneToday: qs.filter(q => q.last_seen_at && toPrepDateStr(q.last_seen_at) === today).length,
      redoDue: qs.filter(q => isRedoDue(q, today)).length,
    }
  })
}

export async function updateBlocks(supabase: SupabaseClient, userId: string, date: string, fn: (blocks: PrepBlock[]) => PrepBlock[], closeActive = true): Promise<PrepSession | null> {
  let { data } = await supabase.from('prep_sessions').select('*').eq('user_id', userId).eq('date', date).maybeSingle()
  if (!data && date === prepToday()) {
    // Same stale-tab-across-rollover case as patchToday(): answering a
    // question, a drill or a mock round shouldn't silently fail to tick a
    // block just because no row exists yet for the server's new "today".
    await loadPrepData(supabase, userId)
    data = (await supabase.from('prep_sessions').select('*').eq('user_id', userId).eq('date', date).maybeSingle()).data
  }
  if (!data) return null
  const prev = data.blocks as PrepBlock[]
  const blocks = fn(prev)
  // A block turning done (quota met, ticked, Finish) completes the focus
  // session running on it, from any path — web, Telegram drill, mock round.
  const newlyDone = blocks.filter(b => b.done && !prev.find(p => p.key === b.key)?.done).map(b => b.key)
  if (closeActive && newlyDone.length > 0) {
    const active = await getActiveFocus(supabase, userId)
    if (active && active.date === date && newlyDone.includes(active.block_key)) await closeFocus(supabase, active, 'completed')
  }
  const allDone = blocks.length > 0 && blocks.every(b => b.done)
  const { data: updated } = await supabase.from('prep_sessions')
    .update({ blocks, completed_at: allDone ? (data.completed_at ?? new Date().toISOString()) : null })
    .eq('id', data.id).select('*').single()
  return (updated as PrepSession | null) ?? null
}

// Today's progress inputs for question blocks: answers per category and
// focused minutes per block (war.ts blockProgress).
async function progressToday(supabase: SupabaseClient, userId: string, categories: string[]): Promise<ProgressCtx> {
  const answered: Record<string, number> = {}
  const [{ data: answers }, { data: focus }] = await Promise.all([
    categories.length
      ? supabase.from('question_progress').select('question_id, coding_questions!inner(category)').eq('user_id', userId)
        .in('coding_questions.category', categories).gte('last_seen_at', prepDayStartUtc())
      : Promise.resolve({ data: [] }),
    supabase.from('prep_focus_sessions').select('*').eq('user_id', userId).eq('date', prepToday()),
  ])
  for (const row of (answers ?? []) as unknown as { coding_questions: { category: string } }[]) {
    answered[row.coding_questions.category] = (answered[row.coding_questions.category] ?? 0) + 1
  }
  return { answered, focused: focusedMinutes((focus ?? []) as FocusSession[], prepToday()) }
}

// Ticks question blocks that reached their planned minutes (answers ×
// minutes per question, or focused time). `extra` lets a caller tick more
// blocks in the same write. `categories` is kept for callers; every question
// block in today's plan is re-checked.
export async function syncBankBlocks(supabase: SupabaseClient, userId: string, categories: string[] = [], extra: (b: PrepBlock) => boolean = () => false): Promise<PrepSession | null> {
  const { data: session } = await supabase.from('prep_sessions').select('blocks').eq('user_id', userId).eq('date', prepToday()).maybeSingle()
  const planned = ((session?.blocks ?? []) as PrepBlock[]).filter(b => b.key.startsWith('bank:')).map(b => catOf(b.key))
  const ctx = await progressToday(supabase, userId, [...new Set([...planned, ...categories])])
  return updateBlocks(supabase, userId, prepToday(), blocks => blocks.map(b => extra(b) || blockReached(b, { ...ctx, order: blocks }) ? { ...b, done: true } : b))
}


// Edit today, saved as a patch: one read, one write of only the changed
// columns, and a progress re-check only for question blocks whose minutes
// changed or that were added (2 queries, in parallel) — not every block.
export async function patchToday(supabase: SupabaseClient, userId: string, patch: TodayPatch): Promise<PrepSession> {
  let { data: row } = await supabase.from('prep_sessions').select('*').eq('user_id', userId).eq('date', prepToday()).maybeSingle()
  if (!row) {
    // A tab left open across the day's 4am rollover: its client state is
    // still yesterday's session, so the server's "today" has no row yet.
    // Build it the same way the page does on load, then apply the patch.
    await loadPrepData(supabase, userId)
    const { data: created } = await supabase.from('prep_sessions').select('*').eq('user_id', userId).eq('date', prepToday()).maybeSingle()
    if (!created) throw new Error('Could not start today\'s plan — reload Prep and try again')
    row = created
  }
  const cols: Record<string, unknown> = {}
  if (patch.startMin !== undefined) cols.start_min = patch.startMin
  if (patch.breaks !== undefined) cols.breaks = patch.breaks.length ? patch.breaks : null
  if (patchTouchesBlocks(patch)) {
    let blocks = applyTodayPatch(row.blocks as PrepBlock[], patch, row.date)
    const changed = new Set([...Object.keys(patch.minutes ?? {}), ...(patch.add ?? []).map(a => a.key)].filter(k => k.startsWith('bank:')))
    if (changed.size) {
      const ctx = { ...await progressToday(supabase, userId, [...new Set([...changed].map(catOf))]), order: blocks }
      blocks = blocks.map(b => changed.has(b.key) ? { ...b, done: blockReached({ ...b, done: false }, ctx) } : b)
    }
    cols.blocks = blocks
    cols.completed_at = blocks.length > 0 && blocks.every(b => b.done) ? (row.completed_at ?? new Date().toISOString()) : null
  }
  if (!Object.keys(cols).length) return row as PrepSession
  const { data, error } = await supabase.from('prep_sessions').update(cols).eq('id', row.id).select('*').single()
  if (error) throw new Error(error.message)
  return data as PrepSession
}


// ---------------- Focus sessions (War Mode) ----------------

export async function getActiveFocus(supabase: SupabaseClient, userId: string): Promise<FocusSession | null> {
  const { data } = await supabase.from('prep_focus_sessions').select('*').eq('user_id', userId).eq('status', 'active').order('started_at', { ascending: false }).limit(1).maybeSingle()
  return (data as FocusSession | null) ?? null
}

// Starts a focus session on a block of today's plan (the NOW block when no
// key is given — Telegram "start"). One active session at a time — an
// existing one is returned.
export async function startFocus(supabase: SupabaseClient, userId: string, blockKey?: string): Promise<FocusSession | null> {
  const today = prepToday()
  let { data: session } = await supabase.from('prep_sessions').select('blocks').eq('user_id', userId).eq('date', today).maybeSingle()
  if (!session) { await loadPrepData(supabase, userId); ({ data: session } = await supabase.from('prep_sessions').select('blocks').eq('user_id', userId).eq('date', today).maybeSingle()) }
  const blocks = (session?.blocks ?? []) as PrepBlock[]
  const block = blockKey ? blocks.find(b => b.key === blockKey) : nowBlock(blocks)
  if (!block) return getActiveFocus(supabase, userId)
  return startFocusOn(supabase, userId, block)
}

// The fast path (the web timer, which already has the block): two queries —
// the running session if any, else one insert.
export async function startFocusOn(supabase: SupabaseClient, userId: string, block: Pick<PrepBlock, 'key' | 'label' | 'minutes'>): Promise<FocusSession> {
  const active = await getActiveFocus(supabase, userId)
  if (active) return active
  const { data, error } = await supabase.from('prep_focus_sessions')
    .insert({ user_id: userId, date: prepToday(), block_key: block.key, label: block.label, planned_minutes: block.minutes })
    .select('*').single()
  if (error) throw new Error(error.message)
  return data as FocusSession
}

// Pause/resume: a pause counts as one interruption; resuming adds the paused
// span to paused_seconds.
export async function toggleFocusPause(supabase: SupabaseClient, userId: string, id: string): Promise<FocusSession | null> {
  const { data: f } = await supabase.from('prep_focus_sessions').select('*').eq('id', id).eq('user_id', userId).single()
  if (!f || f.status !== 'active') return (f as FocusSession | null) ?? null
  const patch = f.paused_at
    ? { paused_at: null, paused_seconds: f.paused_seconds + Math.round((Date.now() - new Date(f.paused_at).getTime()) / 1000) }
    : { paused_at: new Date().toISOString(), interruptions: f.interruptions + 1 }
  const { data } = await supabase.from('prep_focus_sessions').update(patch).eq('id', id).select('*').single()
  return (data as FocusSession | null) ?? null
}

// FocusBar Finish on a question block needs FINISH_SHARE of its minutes
// (time focused or answers × minutes per question). null = allowed.
export async function bankShortfall(supabase: SupabaseClient, userId: string, block: Pick<PrepBlock, 'key' | 'minutes' | 'done'>, order?: PrepBlock[]): Promise<{ minutes: number; planned: number } | null> {
  if (!block.key.startsWith('bank:')) return null
  const ctx = { ...await progressToday(supabase, userId, [catOf(block.key)]), order }
  return canFinishBlock(block, ctx) ? null : { minutes: Math.floor(blockProgress(block, ctx)), planned: block.minutes }
}

// Finish = the block is done (ticked in today's plan); abandon = time is
// kept but the block stays open (unless that time took it to its minutes).
// Finishing a question block under FINISH_SHARE of its minutes is refused:
// the session keeps running and `short` says how far off it is.
// `verified`: the web timer already checked FINISH_SHARE on the client
// (canFinishBlock), so the server skips re-reading today's progress.
export async function endFocus(supabase: SupabaseClient, userId: string, id: string, finished: boolean, verified = false): Promise<{ focus: FocusSession | null; session: PrepSession | null; short?: { minutes: number; planned: number } }> {
  const { data: f } = await supabase.from('prep_focus_sessions').select('*').eq('id', id).eq('user_id', userId).single()
  if (!f || f.status !== 'active') return { focus: (f as FocusSession | null) ?? null, session: null }
  if (finished && !verified) {
    const { data: s } = await supabase.from('prep_sessions').select('blocks').eq('user_id', userId).eq('date', f.date).maybeSingle()
    const blocks = s?.blocks as PrepBlock[] | undefined
    const short = await bankShortfall(supabase, userId, blocks?.find(b => b.key === f.block_key) ?? { key: f.block_key, minutes: f.planned_minutes, done: false }, blocks)
    if (short) return { focus: f as FocusSession, session: null, short }
  }
  const focus = await closeFocus(supabase, f as FocusSession, finished ? 'completed' : 'abandoned')
  const session = finished
    ? await updateBlocks(supabase, userId, f.date, blocks => blocks.map(b => b.key === f.block_key ? { ...b, done: true } : b), false)
    : f.block_key.startsWith('bank:') ? await syncBankBlocks(supabase, userId) : null
  return { focus, session }
}

async function closeFocus(supabase: SupabaseClient, f: FocusSession, status: 'completed' | 'abandoned'): Promise<FocusSession | null> {
  const { data } = await supabase.from('prep_focus_sessions')
    .update({ status, ended_at: new Date().toISOString(), actual_seconds: focusSeconds(f), paused_at: null })
    .eq('id', f.id).eq('status', 'active').select('*').maybeSingle()
  return (data as FocusSession | null) ?? null
}
