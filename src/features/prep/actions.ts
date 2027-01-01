'use server'

import { revalidatePath } from 'next/cache'
import { createClient } from '@/lib/supabase/server'
import { askAI } from '@/lib/ai-gateway'
import { formatOf, roundScore, type InterviewMockFormat, type MockFormat, type MockItem, type MockPrimaryCheck, type MockReview, type MockRound } from './mock'
import type { PrepBlock, PrepSession } from './types'
import { bankCoverage, endFocus, getDailyQuestionTarget, getQuestionBank, recordDailyQuestionCompletion, loadPrepData, patchToday, startFocusOn, syncBankBlocks, toggleFocusPause } from './core'
import type { FocusSession } from './war'
import { baseKey } from './hunt'
import experienceLinks from './interview-experience-links.json'
import blogLinks from './greatfrontend-blogs.json'
import { ORDER, planItems, templateOf, type DayTemplate, type TodayPatch } from './dayplan'
import { ROADMAP, buildBlock, learnBlock, type RoadmapProgress, type RoadmapStepDone } from './roadmap'
import { prepToday } from '@/lib/date'
import type { DailyQuestionStreak } from './question-of-day'
import { critiqueQuestion, followUpReview, questionReview, streamReview, SPOKEN_NOTE } from './critique'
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
  if (!experienceLinks.some(link => link.url === url) && !blogLinks.some(link => link.url === url)) throw new Error('Invalid reading link')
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
const isMinutes = (m: unknown) => Number.isInteger(m) && (m as number) >= 5 && (m as number) <= 1440
export async function savePrepToday(patch: TodayPatch): Promise<PrepSession> {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) throw new Error('Not authenticated')
  if (patch.startMin !== undefined && !isMinute(patch.startMin)) throw new Error('Invalid start time')
  if (patch.breaks && (patch.breaks.length > 10 || patch.breaks.some(b => !Number.isInteger(b.start) || !Number.isInteger(b.end) || b.start < 0 || b.end > 1800 || b.end <= b.start || b.end - b.start > 240 || (b.meal !== undefined && (!Number.isInteger(b.meal) || b.meal < 0 || b.meal > 5))))) throw new Error('Each break or meal needs a start before its end (up to 4 hours)')
  if (patch.add && (patch.add.length > 30 || patch.add.some(a => {
    const isCustom = a.key.startsWith('custom:') && !!a.label?.trim()
    const planBase = baseKey(a.key)
    const suffix = a.key.slice(planBase.length)
    const isPlanSlot = (ORDER as readonly string[]).includes(planBase) && (!suffix || /^~(?:[2-9]|[1-9]\d+)$/.test(suffix))
    return !isMinutes(a.minutes) || (!isCustom && !isPlanSlot)
  }))) throw new Error('Check the added slots')
  if (patch.minutes && Object.values(patch.minutes).some(m => !isMinutes(m))) throw new Error('Slots must be at least 5 minutes and no longer than a day')
  if (patch.order && new Set(patch.order).size !== patch.order.length) throw new Error('Each slot can appear once')
  return patchToday(supabase, user.id, {
    ...patch,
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
  if (!template.minutes || Object.entries(template.minutes).some(([k, v]) => !(ORDER as readonly string[]).includes(k) || !Number.isInteger(v) || v < 0 || v > 1440)) throw new Error('Check the minutes per day')
  const routines = template.routines ?? []
  if (routines.length > 20 || routines.some(r => !r.label.trim() || !Number.isInteger(r.start) || !Number.isInteger(r.end) || r.start < 0 || r.end > 2880 || r.end <= r.start || r.end - r.start > 720)) throw new Error('Check your routine times')
  if (routines.some((r, i) => routines.some((other, j) => j > i && r.start < other.end && r.end > other.start))) throw new Error('Routine blocks can’t overlap each other')
  const clean: DayTemplate = {
    sessions: sessions.map(s => ({ label: s.label.trim(), start: s.start, end: s.end })),
    gaps: template.gaps.slice(0, sessions.length - 1).map(g => g.trim() || 'Break'),
    routines: routines.map(r => ({ label: r.label.trim().slice(0, 80), start: r.start, end: r.end })),
    minutes: {
      ...Object.fromEntries(Object.entries(template.minutes).filter(([, v]) => v > 0)),
      'bank:blogs': template.minutes['bank:blogs'] ?? 0,
      'mock:technical-interview': template.minutes['mock:technical-interview'] ?? 0,
      'mock:machine-coding': template.minutes['mock:machine-coding'] ?? 0,
      'mock:hiring-manager': template.minutes['mock:hiring-manager'] ?? 0,
    },
  }
  const { data: priorSettings } = await supabase.from('prep_settings').select('day_template').eq('user_id', user.id).maybeSingle()
  const { error } = await supabase.from('prep_settings')
    .upsert({ user_id: user.id, day_template: clean, day_start_min: dayStartMin, updated_at: new Date().toISOString() }, { onConflict: 'user_id' })
  if (error) throw new Error(error.message)

  const today = prepToday()
  const { data: session } = await supabase.from('prep_sessions').select('id, blocks, completed_at')
    .eq('user_id', user.id).eq('date', today).maybeSingle()
  let updatedSession: PrepSession | null = null
  if (session) {
    const bank = await getQuestionBank(supabase, user.id)
    const recommended = planItems(today, clean, { coverage: bankCoverage(bank, today) })
    const refreshed = recommended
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
      ...refreshed.map(block => {
        const previous = oldByKey.get(block.key)
        return { ...block, done: previous?.minutes === block.minutes ? previous.done : false }
      }),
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
export async function answerQuestion(questionId: string, answer: string | null, rating: number | null = null, revealed = false): Promise<{ session: PrepSession | null; dailyStreak: DailyQuestionStreak | null }> {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) throw new Error('Not authenticated')

  const today = prepToday()
  const daily = answer?.trim() ? await getDailyQuestionTarget(supabase, user.id, today) : null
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

  const dailyStreak = answer?.trim() ? await recordDailyQuestionCompletion(supabase, user.id, [questionId], today, daily) : null
  const session = await syncBankBlocks(supabase, user.id, [q.category])
  revalidatePath('/prep')
  return { session, dailyStreak }
}

// Saves a finished Mock Round: each typed, non-skipped bank answer is also
// available from its Question Bank category, and the round goes into mock_rounds.
export async function saveMockRound(format: MockFormat, items: MockItem[], durationSeconds: number): Promise<{ round: MockRound; session: PrepSession | null; dailyStreak: DailyQuestionStreak | null }> {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) throw new Error('Not authenticated')
  if (items.length === 0) throw new Error('Empty round')
  const now = new Date().toISOString()

  const answered = items.filter(i => i.question_id && !i.skipped && i.answer.trim())
  const today = prepToday()
  const daily = answered.length ? await getDailyQuestionTarget(supabase, user.id, today) : null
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

  const session = await syncBankBlocks(supabase, user.id, [...new Set(answered.map(i => i.category))], b => baseKey(b.key) === `mock:${format}`)
  revalidatePath('/prep')
  revalidatePath('/dashboard')
  const dailyStreak = await recordDailyQuestionCompletion(supabase, user.id, answered.map(i => i.question_id!), today, daily)
  return { round: round as MockRound, session, dailyStreak }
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

export async function checkMockPrimaryAnswers(format: InterviewMockFormat, items: MockItem[]): Promise<MockPrimaryCheck[]> {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) throw new Error('Not authenticated')
  const answered = items.map((item, index) => ({
    index,
    question: item.prompt.slice(0, 3000),
    expectedAreas: item.hints?.slice(0, 2000) ?? '',
    answer: item.skipped ? '' : item.answer.trim().slice(0, 6000),
    skipped: item.skipped,
  }))
  const prompt = [
    `Mock round: ${formatOf(format).label}. Check each first-pass answer against its question and expected areas.`,
    'For technical and machine-coding answers, judge core correctness, implementation or design reasoning, edge cases, and trade-offs. For hiring-manager answers, judge whether the response directly answers the question and gives credible evidence, clear ownership, and an appropriate behavioral structure.',
    'Correct means the response is sound and substantially complete; partial means it has useful substance but a material gap; incorrect means it is wrong, off-topic, or substantially missing. For algorithm questions, judge logic, edge cases and complexity from the explanation. Do not invent expected facts when no expected areas are given.',
    'Give every answered response an integer rating from 1 to 10 as an interview score. 9-10 = correct and strong, 7-8 = correct with smaller gaps, 5-6 = partially correct with material gaps, 3-4 = mostly incorrect or shallow, 1-2 = no meaningful answer. Keep correctness and rating aligned. For skipped answers, return not_assessed with rating null and a one-line guide to what a correct answer should cover. Return one check for every input index in order.',
    JSON.stringify(answered),
    'Return JSON only: {"checks":[{"index":0,"correctness":"correct|partially_correct|incorrect|not_assessed","rating":8,"feedback":"brief reason","improve":"one specific correction or next improvement"}]}',
  ].join('\n\n')
  const response = await askAI('mock_primary_correctness', prompt,
    'You are a rigorous interviewer checking first-pass answers before adaptive follow-ups. Use the selected mock-round type to choose the right standard: technical correctness for technical and machine coding, and relevant evidence and communication for hiring-manager answers. Evaluate only the candidate’s submitted first answer. Ground your feedback in the expected areas where supplied. Never write a full model answer. Return valid JSON only.',
    { userId: user.id })
  try {
    const parsed = JSON.parse(response.slice(response.indexOf('{'), response.lastIndexOf('}') + 1)) as { checks?: unknown }
    const checks = Array.isArray(parsed.checks) ? parsed.checks as Record<string, unknown>[] : []
    if (checks.length !== items.length) throw new Error('Incomplete correctness review')
    return items.map((item, index) => {
      if (item.skipped || !item.answer.trim()) return {
        correctness: 'not_assessed', rating: null, feedback: 'No answer was submitted, so correctness could not be assessed.',
        improve: 'Give your first-pass explanation before the interviewer probes deeper.',
      }
      const check = checks.find(entry => entry.index === index) ?? checks[index]
      const valid = ['correct', 'partially_correct', 'incorrect', 'not_assessed'].includes(String(check?.correctness))
      const ratingValid = check?.correctness === 'not_assessed'
        ? check.rating === null
        : typeof check?.rating === 'number' && Number.isInteger(check.rating) && check.rating >= 1 && check.rating <= 10
      if (!valid || !ratingValid || typeof check?.feedback !== 'string' || typeof check.improve !== 'string') throw new Error('Incomplete correctness review')
      return {
        correctness: check.correctness as MockPrimaryCheck['correctness'],
        rating: check.rating as MockPrimaryCheck['rating'],
        feedback: check.feedback.slice(0, 500),
        improve: check.improve.slice(0, 400),
      }
    })
  } catch {
    throw new Error('Could not check answer correctness. Retry before continuing to follow-ups.')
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
