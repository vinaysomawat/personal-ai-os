'use server'

import { revalidatePath } from 'next/cache'
import { createClient } from '@/lib/supabase/server'
import { askAI } from '@/lib/ai-gateway'
import { formatOf, roundScore, type MockFormat, type MockItem, type MockReview, type MockRound } from './mock'
import { COMPETENCIES } from './types'
import type { PrepBlock, PrepSession, Story, StoryRehearsal } from './types'
import { bankCoverage, endFocus, getQuestionBank, interviewOf, loadPrepData, patchToday, prepCategories, startFocusOn, syncBankBlocks, toggleFocusPause } from './core'
import { companyKey, matchJD, type InterviewDebrief, type InterviewDebriefInput, type InterviewDebriefReview, type InterviewPrep } from './jd'
import type { FocusSession } from './war'
import { BANK_CATEGORIES, baseKey } from './hunt'
import { MAX_INTERVIEWS, ORDER, addInterview, frontLoad, interviewsOf, interviewsOverlap, planItems, templateOf, type DayTemplate, type TodayPatch } from './dayplan'
import { ROADMAP, buildBlock, learnBlock, type RoadmapProgress, type RoadmapStepDone } from './roadmap'
import { prepToday } from '@/lib/date'
import { critiqueQuestion, followUpReview, questionReview, storyReview, streamReview, SPOKEN_NOTE } from './critique'
import type { Rubric, Scorecard } from './scorecard'
import { speechStats } from '@/lib/speech-stats'

export async function getPrepData() {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return null
  return loadPrepData(supabase, user.id)
}

export async function setInterviewExperienceDone(url: string, done: boolean): Promise<void> {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) throw new Error('Not authenticated')
  if (!/^https:\/\/medium\.com\/frontend-army\/[a-z0-9-]+$/i.test(url)) throw new Error('Invalid interview experience link')
  const result = done
    ? await supabase.from('interview_experience_progress').upsert({ user_id: user.id, url, completed_at: new Date().toISOString() }, { onConflict: 'user_id,url' })
    : await supabase.from('interview_experience_progress').delete().eq('user_id', user.id).eq('url', url)
  if (result.error) throw new Error(result.error.message)
  revalidatePath('/prep')
}

// ---------------- Focus sessions (War Mode) ----------------

// The focus timer actions don't revalidate the page: the client already
// holds the new state (optimistic), and a page refresh re-runs every Prep
// query — that was what made Start / Pause / Stop feel slow.
export async function startFocusSession(block: { key: string; label: string; minutes: number }): Promise<FocusSession> {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) throw new Error('Not authenticated')
  return startFocusOn(supabase, user.id, block)
}

export async function toggleFocusSessionPause(id: string): Promise<FocusSession | null> {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) throw new Error('Not authenticated')
  return toggleFocusPause(supabase, user.id, id)
}

export async function endFocusSession(id: string, finished: boolean): Promise<{ focus: FocusSession | null; session: PrepSession | null }> {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) throw new Error('Not authenticated')
  return endFocus(supabase, user.id, id, finished, true)
}

// ---------------- Today + the day template (Edit → Save) ----------------

const isMinute = (m: unknown): m is number => Number.isInteger(m) && (m as number) >= 0 && (m as number) <= 1439

// Edit today, sent as a patch of only what changed (dayplan.ts TodayPatch);
// patchToday() applies it in one read + one write. The page has already
// applied it optimistically.
const isMinutes = (m: unknown) => Number.isInteger(m) && (m as number) >= 5 && (m as number) <= 300
export async function savePrepToday(patch: TodayPatch): Promise<PrepSession> {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) throw new Error('Not authenticated')
  if (patch.startMin !== undefined && !isMinute(patch.startMin)) throw new Error('Invalid start time')
  const interviews = patch.interview === undefined ? undefined : interviewsOf(patch.interview)
  if (interviews) {
    if (interviews.length > MAX_INTERVIEWS) throw new Error(`Up to ${MAX_INTERVIEWS} interviews a day`)
    if (interviews.some(iv => !Number.isInteger(iv.start) || iv.start < 0 || iv.start > 1800 || !Number.isInteger(iv.minutes) || iv.minutes < 15 || iv.minutes > 240)) throw new Error('Invalid interview time')
    if (interviewsOverlap(interviews)) throw new Error('Interviews can\'t overlap')
  }
  if (patch.breaks && (patch.breaks.length > 10 || patch.breaks.some(b => !Number.isInteger(b.start) || !Number.isInteger(b.end) || b.start < 0 || b.end > 1800 || b.end <= b.start || b.end - b.start > 240 || (b.meal !== undefined && (!Number.isInteger(b.meal) || b.meal < 0 || b.meal > 5))))) throw new Error('Each break or meal needs a start before its end (up to 4 hours)')
  if (patch.add && (patch.add.length > 30 || patch.add.some(a => !isMinutes(a.minutes) || !(a.key.startsWith('custom:') ? a.label?.trim() : (ORDER as readonly string[]).includes(a.key))))) throw new Error('Check the added slots')
  if (patch.minutes && Object.values(patch.minutes).some(m => !isMinutes(m))) throw new Error('Slots are 5–300 minutes')
  if (patch.order && new Set(patch.order).size !== patch.order.length) throw new Error('Each slot can appear once')
  return patchToday(supabase, user.id, {
    ...patch,
    ...(interviews ? { interview: interviews.map(iv => ({ start: iv.start, minutes: iv.minutes, ...(iv.label?.trim() ? { label: iv.label.trim().slice(0, 100) } : {}) })) } : {}),
    ...(patch.breaks ? { breaks: patch.breaks.map(b => ({ start: b.start, end: b.end, ...(b.label?.trim() ? { label: b.label.trim() } : {}), ...(b.meal !== undefined ? { meal: b.meal } : {}) })) } : {}),
  })
}

// Edit default plan: update the saved template and keep today's scheduled
// blocks in sync, preserving completion marks and custom slots.
export async function savePrepTemplate(template: DayTemplate, dayStartMin: number): Promise<PrepSession | null> {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) throw new Error('Not authenticated')
  if (!isMinute(dayStartMin)) throw new Error('Invalid start time')
  const sessions = template.sessions
  if (!sessions.length || sessions.length > 6) throw new Error('1–6 sessions')
  for (let i = 0; i < sessions.length; i++) {
    const s = sessions[i]
    if (!s.label?.trim() || !Number.isInteger(s.start) || !Number.isInteger(s.end) || s.start < 0 || s.end > 1800 || s.end <= s.start) throw new Error(`Check the times of "${s.label || `session ${i + 1}`}"`)
    if (i > 0 && s.start < sessions[i - 1].end) throw new Error('Sessions must not overlap')
  }
  if (!template.minutes || Object.entries(template.minutes).some(([k, v]) => !(ORDER as readonly string[]).includes(k) || !Number.isInteger(v) || v < 0 || v > 300)) throw new Error('Check the minutes per day')
  const routines = template.routines ?? []
  if (routines.length > 20 || routines.some(r => !r.label.trim() || !Number.isInteger(r.start) || !Number.isInteger(r.end) || r.start < 0 || r.end > 2880 || r.end <= r.start || r.end - r.start > 720)) throw new Error('Check your routine times')
  if (routines.some((r, i) => routines.some((other, j) => j > i && r.start < other.end && r.end > other.start))) throw new Error('Routine blocks can’t overlap each other')
  const clean: DayTemplate = {
    sessions: sessions.map(s => ({ label: s.label.trim(), start: s.start, end: s.end })),
    gaps: template.gaps.slice(0, sessions.length - 1).map(g => g.trim() || 'Break'),
    routines: routines.map(r => ({ label: r.label.trim().slice(0, 80), start: r.start, end: r.end })),
    minutes: Object.fromEntries(Object.entries(template.minutes).filter(([, v]) => v > 0)),
  }
  const { data: priorSettings } = await supabase.from('prep_settings').select('day_template').eq('user_id', user.id).maybeSingle()
  const { error } = await supabase.from('prep_settings')
    .upsert({ user_id: user.id, day_template: clean, day_start_min: dayStartMin, updated_at: new Date().toISOString() }, { onConflict: 'user_id' })
  if (error) throw new Error(error.message)

  const today = prepToday()
  const { data: session } = await supabase.from('prep_sessions').select('id, blocks, completed_at, interview')
    .eq('user_id', user.id).eq('date', today).maybeSingle()
  let updatedSession: PrepSession | null = null
  if (session) {
    const [bank, todayPreps] = await Promise.all([
      getQuestionBank(supabase, user.id),
      supabase.from('interview_preps').select('matched').eq('user_id', user.id).eq('interview_date', today)
        .order('start_min', { ascending: true, nullsFirst: false }),
    ])
    const recommended = planItems(today, clean, { coverage: bankCoverage(bank, today) })
    const matchedCategories = prepCategories((todayPreps.data ?? []) as Pick<InterviewPrep, 'matched'>[])
    const refreshed = frontLoad(recommended, matchedCategories)
    const previous = session.blocks as PrepBlock[]
    const oldByKey = new Map(previous.map(block => [block.key, block]))
    const usesFocusPlan = ORDER.some(key => key.startsWith('focus:') && (clean.minutes[key] ?? 0) > 0)
    const oldDefaultKeys = new Set(planItems(today, templateOf(priorSettings?.day_template as Partial<DayTemplate> | null), { coverage: bankCoverage(bank, today) }).map(block => block.key))
    const refreshedKeys = new Set(refreshed.map(block => block.key))
    const extras = previous.filter(block => {
      if (block.key.startsWith('custom:')) return true
      if (usesFocusPlan && block.key === 'apply~2') return false
      if (oldDefaultKeys.has(block.key) || refreshedKeys.has(block.key)) return false
      // Remove stale, disabled category blocks left by older saved templates,
      // while keeping a category selected for one of the active focus blocks.
      if (block.key.startsWith('bank:') && !block.label.endsWith('· question practice') && !block.label.endsWith('· hands-on')) return (clean.minutes[block.key] ?? 0) > 0
      return true
    })
    const blocks = [
      ...refreshed.map(block => ({ ...block, done: oldByKey.get(block.key)?.done ?? false })),
      ...extras,
    ]
    const allDone = blocks.length > 0 && blocks.every(block => block.done)
    const { data: updated, error: sessionError } = await supabase.from('prep_sessions').update({
      blocks,
      start_min: dayStartMin,
      completed_at: allDone ? session.completed_at ?? new Date().toISOString() : null,
    }).eq('id', session.id).select('*').single()
    if (sessionError) throw new Error(sessionError.message)
    updatedSession = updated as PrepSession
  }
  revalidatePath('/prep')
  revalidatePath('/dashboard')
  return updatedSession
}

// AI interviewer feedback on a typed Question Bank answer, streamed: a
// scorecard whose 1–10 rating is computed in code (critique.ts). The rubric
// depends on the category; `spoken` = dictated via Speak. Not stored; the
// answer and rating are saved when you hit Next.
export async function streamAnswerReview(questionId: string, answer: string, spoken = false): Promise<ReadableStream<Uint8Array>> {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) throw new Error('Not authenticated')
  const { seconds, fillers } = speechStats(answer)
  return streamReview(await questionReview(supabase, questionId, answer, spoken ? SPOKEN_NOTE(seconds, fillers) : ''), user.id)
}

// Grades the user's answer to a review's follow-up question. Practice only —
// nothing is stored and the original question's rating is untouched.
export async function streamFollowUpReview(rubric: Rubric, original: string, followUp: string, answer: string, spoken = false): Promise<ReadableStream<Uint8Array>> {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) throw new Error('Not authenticated')
  const { seconds, fillers } = speechStats(answer)
  return streamReview(followUpReview(rubric, original, followUp, answer, spoken ? SPOKEN_NOTE(seconds, fillers) : ''), user.id)
}

// Records a Question Bank answer (the question counts as practiced); the
// matching question block auto-completes once its planned minutes are reached.
export async function answerQuestion(questionId: string, answer: string | null, rating: number | null = null, revealed = false): Promise<PrepSession | null> {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) throw new Error('Not authenticated')

  const [{ data: q }, { data: prev }] = await Promise.all([
    supabase.from('coding_questions').select('id, category').eq('id', questionId).single(),
    supabase.from('question_progress').select('attempts, last_answer, revealed_at').eq('user_id', user.id).eq('question_id', questionId).maybeSingle(),
  ])
  if (!q) throw new Error('Question not found')
  const { error } = await supabase.from('question_progress').upsert({
    user_id: user.id, question_id: questionId,
    attempts: (prev?.attempts ?? 0) + 1, last_answer: answer || prev?.last_answer || null, last_seen_at: new Date().toISOString(),
    // The AI review's rating, when one was run before Next.
    ...(rating !== null ? { last_rating: rating, last_rated_at: new Date().toISOString() } : {}),
    // Set once, the first time the answer or key points were revealed
    // without a genuine review first; never cleared once set.
    ...(prev?.revealed_at ? {} : revealed ? { revealed_at: new Date().toISOString() } : {}),
  }, { onConflict: 'user_id,question_id' })
  if (error) throw new Error(error.message)

  const session = await syncBankBlocks(supabase, user.id, [q.category])
  revalidatePath('/prep')
  return session
}

// Saves a finished Mock Round: each typed, non-skipped bank answer is also
// available from its Question Bank category, and the round goes into mock_rounds.
export async function saveMockRound(format: MockFormat, items: MockItem[], durationSeconds: number): Promise<{ round: MockRound; session: PrepSession | null }> {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) throw new Error('Not authenticated')
  if (items.length === 0) throw new Error('Empty round')
  const now = new Date().toISOString()

  const answered = items.filter(i => i.question_id && !i.skipped && i.answer.trim())
  if (answered.length > 0) {
    const ids = answered.map(i => i.question_id!)
    const { data: prev } = await supabase.from('question_progress').select('question_id, attempts').eq('user_id', user.id).in('question_id', ids)
    const prevById = new Map((prev ?? []).map(p => [p.question_id, p]))
    const { error } = await supabase.from('question_progress').upsert(answered.map(i => ({
      user_id: user.id, question_id: i.question_id!,
      attempts: (prevById.get(i.question_id!)?.attempts ?? 0) + 1,
      last_seen_at: now,
      last_answer: i.answer.trim(),
    })), { onConflict: 'user_id,question_id' })
    if (error) throw new Error(error.message)
  }

  const { data: round, error } = await supabase.from('mock_rounds')
    .insert({ user_id: user.id, format, items: items.map(i => ({ ...i, answer: '' })), duration_seconds: Math.max(0, Math.round(durationSeconds)) })
    .select('id, format, items, duration_seconds, created_at, review').single()
  if (error) throw new Error(error.message)

  const session = await syncBankBlocks(supabase, user.id, [...new Set(answered.map(i => i.category))], b => b.key === 'mock')
  revalidatePath('/prep')
  revalidatePath('/dashboard')
  return { round: round as MockRound, session }
}

export async function createMockFollowUp(topic: string, question: string, answer: string, company = '', round = ''): Promise<string> {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) throw new Error('Not authenticated')
  const response = await askAI('mock_followup', `Interview context: ${company || 'frontend engineering'}${round ? ` · ${round}` : ''}\nPractice area: ${topic.slice(0, 120)}\nOriginal interview question: ${question.slice(0, 4000)}\nCandidate answer: ${answer.slice(0, 10000)}\n\nGenerate one concise interviewer follow-up grounded in this reported interview context and the candidate's answer. Probe a mechanism, trade-off, practical application, edge case, or ownership decision that would naturally deepen this round. Do not provide a hint, correction or model answer. Return only JSON: {"question":"..."}.`,
    'You are conducting the selected round of a senior frontend engineer interview. Ask one natural, specific follow-up grounded in both the real interview context and candidate answer. Never turn it into an unrelated category question or reveal the answer.', { userId: user.id })
  try {
    const parsed = JSON.parse(response.slice(response.indexOf('{'), response.lastIndexOf('}') + 1)) as { question?: unknown }
    const followUp = typeof parsed.question === 'string' ? parsed.question.trim().slice(0, 800) : ''
    return followUp || 'What trade-off or edge case would you consider next?'
  } catch {
    return 'What trade-off or edge case would you consider next?'
  }
}

const MOCK_REVIEW_SYSTEM = `You are a senior interviewer (Senior Frontend Engineer / AI Product Engineer loop, at a company that expects AI-native engineers) reviewing a candidate's whole mock interview round at once.
For each question judge the typed answer by its kind: theory / UI coding / system design / AI system design and AI engineering (RAG, agents, MCP, evals) — technical correctness first (call out anything wrong), then depth, trade-offs and missing key points; behavioral / STAR — directness, structure (situation, what THEY did, measurable result), evidence and tone; AI-native — their own judgment and verification of AI output, a concrete example, honest limits; adaptive follow-up — whether the candidate answered the exact probe, added relevant depth and avoided repeating the first answer. Use the listed key points as the rubric. Note answers that ran far over their time budget.
Rate every judged answer 1-10 as a hiring bar for this level: 9-10 = strong hire answer, 7-8 = solid, 5-6 = borderline (gaps or shallow), 3-4 = weak (wrong or missing key points), 1-2 = no real answer. Use null for answers you can't judge (skipped, or given out loud and not typed).
If an answer is marked as given out loud (not typed), say you can't judge it and suggest typing the gist next time. If it is marked skipped, say what a strong answer would have covered in one line.
Respond with ONLY a JSON object, no prose before or after:
{"verdict":"Strong" | "Good" | "Needs work","outcome":"Likely pass" | "Borderline" | "Likely no","summary":"2 sentences on the round overall","strengths":["up to 2 short points"],"fixes":["up to 3 specific, actionable fixes, most important first"],"ratings":[one integer 1-10 or null per question, in order],"notes":["one note per question, in order, each 1-3 sentences"]}`

const parseList = (v: unknown) => Array.isArray(v) ? v.map(String).filter(Boolean) : []

// The AI review of a saved round, stored on the row so the calendar can show
// it again for free: one Haiku call for the whole round, or (code-review and
// code-review) one scorecard per answer.
// The answers come from the page (they're never stored), so a round can be
// reviewed only right after it, while the page still holds them.
export async function reviewMockRound(roundId: string, answers: string[]): Promise<{ review: MockReview | null; error: string | null }> {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) throw new Error('Not authenticated')
  const { data: round } = await supabase.from('mock_rounds').select('format, items, review').eq('id', roundId).eq('user_id', user.id).single()
  if (!round) throw new Error('Round not found')
  if (round.review) return { review: round.review as MockReview, error: null }

  const stored = round.items as MockItem[]
  if (answers.length !== stored.length) throw new Error('Answers don\'t match the round')
  const items = stored.map((it, i) => ({ ...it, answer: String(answers[i] ?? '').slice(0, 20000) }))
  const review = SCORECARD_FORMATS.has(round.format)
    ? await scorecardRoundReview(supabase, user.id, items)
    : await wholeRoundReview(user.id, round.format, items)
  if (typeof review === 'string') return { review: null, error: review }
  const { ratings } = review
  const { error } = await supabase.from('mock_rounds').update({ review }).eq('id', roundId)
  if (error) throw new Error(error.message)
  // Each rated bank answer's rating also lands on its question, so topic
  // weakness and readiness see mock performance.
  const ratedAt = new Date().toISOString()
  await Promise.all(items.map((it, i) => it.question_id && ratings[i] !== null
    ? supabase.from('question_progress').update({ last_rating: ratings[i], last_rated_at: ratedAt }).eq('user_id', user.id).eq('question_id', it.question_id)
    : null))
  revalidatePath('/prep')
  return { review, error: null }
}

// Code-review rounds are graded answer by answer with the shared scorecard
// (their key points are the planted issues), and
// the round's verdict is derived from the computed ratings.
const SCORECARD_FORMATS = new Set(['code-review'])

async function scorecardRoundReview(supabase: Awaited<ReturnType<typeof createClient>>, userId: string, items: MockItem[]): Promise<MockReview | string> {
  const graded = await Promise.all(items.map(it => it.question_id && !it.skipped && it.answer.trim() ? critiqueQuestion(supabase, userId, it.question_id, it.answer.trim()) : null))
  if (graded.every(g => g === null)) return 'Nothing typed to review — type your answers next time.'
  const cards = graded.map(g => g?.card ?? null)
  const ratings = graded.map(g => g?.rating ?? null)
  const score = roundScore(ratings)
  const got = cards.filter((c): c is Scorecard => c !== null)
  return {
    verdict: score === null ? 'Needs work' : score >= 8 ? 'Strong' : score >= 6 ? 'Good' : 'Needs work',
    outcome: score === null ? 'Borderline' : score >= 7 ? 'Likely pass' : score >= 5 ? 'Borderline' : 'Likely no',
    summary: got.map(c => c.summary).join(' '),
    strengths: got.flatMap(c => c.points.filter(p => p.status === 'covered').map(p => p.point)).slice(0, 2),
    fixes: got.flatMap(c => c.fixes).slice(0, 3),
    notes: graded.map((g, i) => g ? (g.card ? `${g.card.verdict} — ${g.card.summary}` : g.feedback) : items[i].skipped ? 'Skipped.' : 'Not typed — can\'t be graded.'),
    ratings, score, cards,
  }
}

// Every other format: one Haiku call reviews the whole round.
async function wholeRoundReview(userId: string, format: string, items: MockItem[]): Promise<MockReview | string> {
  const mm = (s: number) => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`
  const company = items.find(it => it.source_company)?.source_company
  const prompt = `Round: ${formatOf(format).label}${company ? ` at ${company}` : ''}, ${items.length} questions.\n\n` + items.map((it, i) => [
    `Q${i + 1} [${it.category === 'star' ? 'STAR story' : it.category}${it.follow_up ? ' · adaptive follow-up' : ''}]${it.source_company ? ` [${it.source_company}${it.source_round ? ` · ${it.source_round}` : ''}]` : ''} ${it.prompt}`,
    it.hints ? `Key points: ${it.hints}` : null,
    `Time: ${mm(it.seconds)} of ${mm(it.budget_seconds)}`,
    `Answer: ${it.skipped ? '[skipped]' : it.answer.trim() || '[answered out loud — not typed]'}`,
  ].filter(Boolean).join('\n')).join('\n\n')

  const raw = await askAI('mock_round_review', prompt, MOCK_REVIEW_SYSTEM, { userId })
  const json = raw.slice(raw.indexOf('{'), raw.lastIndexOf('}') + 1)
  let parsed: Record<string, unknown>
  try { parsed = JSON.parse(json) } catch { return raw.startsWith('{') ? 'The review came back malformed — try again.' : raw }
  const rawRatings = Array.isArray(parsed.ratings) ? parsed.ratings : []
  // Clamp to 1–10; skipped / untyped answers are never rated, whatever the AI says.
  const ratings = items.map((it, i) => {
    const n = Number(rawRatings[i])
    return it.skipped || !it.answer.trim() || !Number.isFinite(n) || rawRatings[i] === null ? null : Math.min(10, Math.max(1, Math.round(n)))
  })
  return {
    verdict: String(parsed.verdict ?? ''), outcome: String(parsed.outcome ?? ''), summary: String(parsed.summary ?? ''),
    strengths: parseList(parsed.strengths), fixes: parseList(parsed.fixes),
    notes: items.map((_, i) => parseList(parsed.notes)[i] ?? ''),
    ratings, score: roundScore(ratings),
  }
}

export type StoryInput = Pick<Story, 'title' | 'competencies' | 'situation' | 'task' | 'action' | 'result' | 'metrics' | 'strength'>

export async function saveStory(id: string | null, input: StoryInput): Promise<Story> {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) throw new Error('Not authenticated')
  const row = { ...input, updated_at: new Date().toISOString() }
  const { data, error } = id
    ? await supabase.from('stories').update(row).eq('id', id).select('*').single()
    : await supabase.from('stories').insert({ ...row, user_id: user.id }).select('*').single()
  if (error) throw new Error(error.message)
  revalidatePath('/prep')
  return data as Story
}

export async function deleteStory(id: string) {
  const supabase = await createClient()
  const { error } = await supabase.from('stories').delete().eq('id', id)
  if (error) throw new Error(error.message)
  revalidatePath('/prep')
}

// Story Bank rehearsal: graded with the shared scorecard (critique.ts,
// `story` rubric) and stored with its computed rating. The page adds the saved
// row to its own list, so nothing is revalidated.
export async function streamStoryRehearsal(competency: string, prompt: string, answer: string, storyId: string | null, spoken = false): Promise<ReadableStream<Uint8Array>> {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) throw new Error('Not authenticated')
  const label = COMPETENCIES.find(c => c.key === competency)?.label ?? competency
  const { seconds, fillers } = speechStats(answer)
  return streamReview(storyReview(label, prompt, answer, spoken ? SPOKEN_NOTE(seconds, fillers) : ''), user.id, async ({ rating, feedback, card }) => {
    const { data, error } = await supabase.from('story_rehearsals')
      .insert({ user_id: user.id, story_id: storyId, competency, prompt, answer, critique: feedback, rating, scorecard: card })
      .select('id, story_id, competency, prompt, answer, critique, rating, scorecard, created_at').single()
    if (error) throw new Error(error.message)
    if (storyId) await supabase.from('stories').update({ last_rehearsed_at: new Date().toISOString() }).eq('id', storyId)
    return { rehearsal: data as StoryRehearsal }
  })
}

// ---------------- AI Engineer tab: roadmap progress ----------------

// Marks a roadmap week shipped with its proof (or updates it). Only http(s)
// proof links are kept, since they render as links.
export async function saveRoadmapWeek(week: number, input: { proof_url: string; metric: string; notes: string }): Promise<RoadmapProgress> {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) throw new Error('Not authenticated')
  if (!Number.isInteger(week) || week < 1 || week > ROADMAP.length) throw new Error('Unknown week')
  const url = input.proof_url.trim()
  if (url && !/^https?:\/\//i.test(url)) throw new Error('Proof link must start with http:// or https://')
  const { data, error } = await supabase.from('roadmap_progress')
    .upsert({ user_id: user.id, week, proof_url: url || null, metric: input.metric.trim() || null, notes: input.notes.trim() || null, updated_at: new Date().toISOString() }, { onConflict: 'user_id,week' })
    .select('week, proof_url, metric, notes, completed_at').single()
  if (error) throw new Error(error.message)
  revalidatePath('/prep')
  return data as RoadmapProgress
}

export async function undoRoadmapWeek(week: number): Promise<void> {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) throw new Error('Not authenticated')
  const { error } = await supabase.from('roadmap_progress').delete().eq('user_id', user.id).eq('week', week)
  if (error) throw new Error(error.message)
  revalidatePath('/prep')
}

// Ticks (or unticks) one step of a roadmap week, then points today's Learn /
// Build blocks at the week's next step (their minutes and done stay).
export async function setRoadmapStep(week: number, step: number, done: boolean): Promise<RoadmapStepDone[]> {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) throw new Error('Not authenticated')
  const w = ROADMAP.find(x => x.week === week)
  if (!w || !Number.isInteger(step) || step < 0 || step >= w.steps.length) throw new Error('Unknown step')
  const res = done
    ? await supabase.from('roadmap_steps').upsert({ user_id: user.id, week, step, done_at: new Date().toISOString() }, { onConflict: 'user_id,week,step' })
    : await supabase.from('roadmap_steps').delete().eq('user_id', user.id).eq('week', week).eq('step', step)
  if (res.error) throw new Error(res.error.message)
  const { data: rows } = await supabase.from('roadmap_steps').select('week, step, done_at').eq('user_id', user.id)
  const steps = (rows ?? []) as RoadmapStepDone[]
  const today = prepToday()
  const { data: session } = await supabase.from('prep_sessions').select('id, blocks').eq('user_id', user.id).eq('date', today).maybeSingle()
  if (session) {
    const blocks = (session.blocks as PrepBlock[]).map(b => {
      const k = baseKey(b.key)
      const fresh = k === 'learn' ? learnBlock(today, b.minutes, steps) : k === 'build' ? buildBlock(today, b.minutes, steps) : null
      return fresh ? { ...fresh, key: b.key, minutes: b.minutes, done: b.done } : b
    })
    await supabase.from('prep_sessions').update({ blocks }).eq('id', session.id)
  }
  revalidatePath('/prep')
  return steps
}

// ---------------- Interview prep: company guides + scheduled interviews ----------------

export interface InterviewPrepInput { company: string; role: string; round: string; jd: string; date: string; startMin: number | null; minutes: number }

// Schedules an interview at a company. The JD is optional: pasted, it adds
// the deterministic match (jd.ts, no AI) against your own bank/stories; the
// researched process/questions live on the company's guide (below), shared
// across every interview you have there. An interview today also re-shapes
// today's plan (adds its slot, all of today's categories first); later days
// pick it up when their plan is built (core.ts).
export async function createInterviewPrep(input: InterviewPrepInput): Promise<{ prep: InterviewPrep; session: PrepSession | null }> {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) throw new Error('Not authenticated')
  const company = input.company.trim().slice(0, 100)
  const jd = input.jd.trim().slice(0, 30000)
  if (!company) throw new Error('Add the company')
  if (jd && jd.length < 80) throw new Error('Paste the full job description, or leave it blank')
  if (!/^\d{4}-\d{2}-\d{2}$/.test(input.date)) throw new Error('Pick the interview date')
  if (input.startMin !== null && (!Number.isInteger(input.startMin) || input.startMin < 0 || input.startMin > 1439)) throw new Error('Invalid interview time')
  if (!Number.isInteger(input.minutes) || input.minutes < 15 || input.minutes > 240) throw new Error('Interview length is 15–240 minutes')

  const matched = jd ? matchJD(jd, await getQuestionBank(supabase, user.id), ((await supabase.from('stories').select('*').eq('user_id', user.id).then(r => r.data)) ?? []) as Story[]) : null
  const row = { company, role: input.role.trim() || null, round: input.round.trim() || null, jd: jd || null, interview_date: input.date, start_min: input.startMin, minutes: input.minutes }
  const { data, error: dbError } = await supabase.from('interview_preps').insert({ user_id: user.id, ...row, matched }).select('*').single()
  if (dbError) throw new Error(dbError.message)

  let session: PrepSession | null = null
  if (input.date === prepToday()) {
    const { data: today } = await supabase.from('prep_sessions').select('*').eq('user_id', user.id).eq('date', input.date).maybeSingle()
    if (today) {
      const { data: todayPreps } = await supabase.from('interview_preps').select('matched')
        .eq('user_id', user.id).eq('interview_date', input.date).order('start_min', { ascending: true, nullsFirst: false })
      const categories = prepCategories((todayPreps ?? []) as Pick<InterviewPrep, 'matched'>[])
      const { data: updated } = await supabase.from('prep_sessions')
        .update({ blocks: frontLoad(today.blocks as PrepBlock[], categories), ...(input.startMin !== null ? { interview: addInterview(interviewsOf(today.interview), interviewOf(row)) } : {}) })
        .eq('id', today.id).select('*').single()
      session = (updated as PrepSession | null) ?? null
    }
  }
  revalidatePath('/prep')
  return { prep: data as InterviewPrep, session }
}

export async function deleteInterviewPrep(id: string) {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) throw new Error('Not authenticated')
  const { error } = await supabase.from('interview_preps').delete().eq('id', id).eq('user_id', user.id)
  if (error) throw new Error(error.message)
  revalidatePath('/prep')
}

export async function saveInterviewDebrief(id: string, input: InterviewDebriefInput): Promise<InterviewDebrief> {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) throw new Error('Not authenticated')
  const { data: prep, error: prepError } = await supabase.from('interview_preps')
    .select('id, company, role, round, debrief').eq('id', id).eq('user_id', user.id).single()
  if (prepError || !prep) throw new Error(prepError?.message ?? 'Interview not found')
  const outcomes = ['passed', 'rejected', 'pending', 'withdrew', 'other']
  if (!outcomes.includes(input.outcome)) throw new Error('Choose a valid interview outcome')
  const clipNote = (value: unknown, max: number) => typeof value === 'string' ? value.trim().slice(0, max) : ''
  const notes = {
    questions: clipNote(input.questions, 10000),
    hesitation: clipNote(input.hesitation, 5000),
    followups: clipNote(input.followups, 5000),
    feedback: clipNote(input.feedback, 5000),
    outcome: input.outcome,
  }
  if (!notes.questions && !notes.hesitation && !notes.followups && !notes.feedback) throw new Error('Add at least one interview note')
  const { data: previous } = await supabase.from('interview_preps').select('company, round, debrief')
    .eq('user_id', user.id).not('debrief', 'is', null).neq('id', id).order('interview_date', { ascending: false }).limit(12)
  const priorNotes = (previous ?? []).map(row => ({ company: row.company, round: row.round, debrief: row.debrief })).slice(0, 10)
  const categories: string[] = BANK_CATEGORIES.map(c => c.key)
  const prompt = `Interview: ${prep.company}${prep.role ? ` · ${prep.role}` : ''}${prep.round ? ` · ${prep.round}` : ''}\nOutcome: ${notes.outcome}\nQuestions asked: ${notes.questions || '(not captured)'}\nWhere candidate hesitated: ${notes.hesitation || '(not captured)'}\nFollow-ups: ${notes.followups || '(not captured)'}\nInterviewer feedback: ${notes.feedback || '(none recorded)'}\n\nEarlier debriefs for pattern comparison (user observations, not verified facts):\n${JSON.stringify(priorNotes)}\n\nReturn only JSON: {"rating":1-10 or null,"summary":"brief, candid assessment","strengths":["..."],"gaps":["..."],"evidence":["directly supported by the notes"],"interpretation":["clearly labeled hypotheses, not facts"],"recurringPatterns":["only patterns supported by multiple debriefs; otherwise empty"],"nextPractice":[{"category":"one of ${categories.join(', ')}","focus":"one specific practice target"}]}. Never infer a rejection reason as fact. Rate the interview performance evidence, not the outcome; if notes are too thin, return null rating and say what evidence is missing.`
  const system = `You are a pragmatic senior-engineer interview coach. Extract evidence faithfully, separate it from hypotheses, and turn the strongest supported gap into a concrete practice task. Be precise, do not overstate patterns, and don't treat an interview outcome as proof of skill.`
  const raw = await askAI('interview_debrief', prompt, system, { userId: user.id })
  let result: Record<string, unknown>
  try { result = JSON.parse(raw.slice(raw.indexOf('{'), raw.lastIndexOf('}') + 1)) }
  catch { throw new Error('AI review could not be parsed — save the debrief and retry') }
  const list = (v: unknown) => Array.isArray(v) ? v.map(String).map(s => s.trim()).filter(Boolean).slice(0, 5) : []
  const nextPractice = Array.isArray(result.nextPractice) ? result.nextPractice.flatMap(item => {
    const row = item as Record<string, unknown>
    return typeof row.category === 'string' && categories.includes(row.category) && typeof row.focus === 'string'
      ? [{ category: row.category, focus: row.focus.slice(0, 240) }] : []
  }).slice(0, 3) : []
  const rawRating = Number(result.rating)
  const review: InterviewDebriefReview = {
    rating: Number.isFinite(rawRating) && result.rating !== null ? Math.max(1, Math.min(10, Math.round(rawRating))) : null,
    summary: String(result.summary ?? '').slice(0, 1000),
    strengths: list(result.strengths), gaps: list(result.gaps), evidence: list(result.evidence),
    interpretation: list(result.interpretation), recurringPatterns: list(result.recurringPatterns), nextPractice,
  }
  const debrief: InterviewDebrief = { ...notes, reviewedAt: new Date().toISOString(), review }
  const { error } = await supabase.from('interview_preps').update({ debrief, updated_at: new Date().toISOString() }).eq('id', id).eq('user_id', user.id)
  if (error) throw new Error(error.message)
  revalidatePath('/prep')
  revalidatePath('/dashboard')
  return debrief
}

// Removes a company's guide (e.g. it was created under a misspelled name).
// The /interview-prep skill re-creates one on its next research run.
export async function deleteCompanyGuide(id: string) {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) throw new Error('Not authenticated')
  const { error } = await supabase.from('company_guides').delete().eq('id', id).eq('user_id', user.id)
  if (error) throw new Error(error.message)
  revalidatePath('/prep')
}

// A stub row for a company you don't have research for yet, so it shows up
// in the picker before the /interview-prep skill ever runs on it. Upserts
// by company_key, so creating one you already have (via scheduling an
// interview there) is a no-op.
export async function ensureCompanyGuide(company: string) {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) throw new Error('Not authenticated')
  const name = company.trim().slice(0, 100)
  if (!name) throw new Error('Add the company')
  const { error } = await supabase.from('company_guides')
    .upsert({ user_id: user.id, company: name, company_key: companyKey(name) }, { onConflict: 'user_id,company_key', ignoreDuplicates: true })
  if (error) throw new Error(error.message)
  revalidatePath('/prep')
}
