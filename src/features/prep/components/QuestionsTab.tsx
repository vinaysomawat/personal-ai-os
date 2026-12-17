'use client'

import { useCallback, useEffect, useMemo, useState, useTransition } from 'react'
import { ArrowLeft, BookOpen, Check, ExternalLink, Sparkles } from 'lucide-react'
import Card from '@/components/Card'
import AnswerReview, { CodeBlock, ReviewStream, Rich, type ReviewFinal } from './AnswerReview'
import MicButton, { appendText } from '@/components/MicButton'
import { modalSaveButtonClass, modalCancelButtonClass } from '@/components/Modal'
import AIStreamControls from '@/components/AIStreamControls'
import { useAIStream } from '@/lib/use-ai-stream'
import type { AIStreamRequest } from '@/features/ai/stream-request'
import { answerQuestion, setInterviewExperienceDone } from '../actions'
import { BANK_CATEGORIES, catOf, isRedoDue, redoSlots, type BankCategory } from '../hunt'
import experienceLinks from '../interview-experience-links.json'
import { toPrepDateStr } from '@/lib/date'
import { hm, minutesPerQuestion } from '../war'
import type { BankQuestion, PrepBlock, PrepSession } from '../types'
import type { Scorecard } from '../scorecard'
import { guard } from '@/lib/guard'
import { orderQuestionGroups } from '../question-queue-policy.mjs'

const DIFFICULTY_ORDER: Record<string, number> = { medium: 0, easy: 1, hard: 2 }

// A question's model answer as it's written. Its own component so the long
// question list doesn't re-render as text arrives. Leaving it (another
// question, Hide) doesn't waste the answer: the server finishes and caches it.
function ModelAnswerStream({ questionId, onDone }: { questionId: string; onDone: (id: string, text: string) => void }) {
  const { text, status, start, stop } = useAIStream()
  const run = useCallback(async () => {
    const result = await start({ feature: 'model_answer', questionId })
    if (result.outcome === 'done') onDone(questionId, result.text.trim())
  }, [start, questionId, onDone])
  useEffect(() => { run() }, [run])
  return (
    <>
      {text
        ? <div className="text-[12.5px] text-fg-primary leading-relaxed whitespace-pre-wrap mt-1"><Rich text={text} /></div>
        : status === 'waiting' && <div className="space-y-1.5 mt-2">{[92, 80, 86, 60].map((w, i) => <div key={i} className="h-2.5 rounded bg-surface-1 animate-pulse" style={{ width: `${w}%` }} />)}</div>}
      <AIStreamControls status={status} hasText={!!text} onStop={stop} onRetry={run} />
    </>
  )
}


// Weak answers due for a redo lead (lowest rating first), up to `redoFirst`
// of them — today's redo slots not yet used. Then unseen, in the question's
// sort_order when it has one, else medium → easy → hard; then practiced
// ones — any remaining due redos first, then longest ago.
function buildQueue(bank: BankQuestion[], category: string, today: string, redoFirst: number): BankQuestion[] {
  const qs = bank.filter(q => q.category === category)
  const due = qs.filter(q => isRedoDue(q, today)).sort((a, b) => a.last_rating! - b.last_rating! || a.last_rated_at!.localeCompare(b.last_rated_at!))
  const lead = due.slice(0, redoFirst)
  const unseen = qs.filter(q => !q.last_seen_at).sort((a, b) =>
    (a.sort_order ?? Infinity) - (b.sort_order ?? Infinity) ||
    (DIFFICULTY_ORDER[a.difficulty] ?? 1) - (DIFFICULTY_ORDER[b.difficulty] ?? 1) || a.title.localeCompare(b.title))
  const review = qs.filter(q => q.last_seen_at && !lead.includes(q)).sort((a, b) =>
    Number(isRedoDue(b, today)) - Number(isRedoDue(a, today)) || a.last_seen_at!.localeCompare(b.last_seen_at!))
  return orderQuestionGroups(due, unseen, review, redoFirst)
}

const rateCls = (r: number) => r >= 8 ? 'text-good bg-good-soft' : r >= 6 ? 'text-warn bg-warn-soft' : 'text-risk bg-risk-soft'
// Under this earned share, a category gets the "work through these in
// order" framing instead of just more volume — structure for where you're
// actually weak, not a judgement on the category.
// Answers shorter than this are "solved elsewhere" — no review needed.
const REVIEW_MIN = 40
// Coding problems keep their "Open the problem" link; no prose model answer.
const NO_MODEL_ANSWER = new Set(['algorithm', 'javascript-functions', 'ui-coding'])

const PLACEHOLDER: Record<string, string> = {
  'interview-experience': 'Answer as if the interviewer from this company is in the room. Explain your reasoning, trade-offs, edge cases and follow-up depth. Your answer gets an AI review.',
  quiz: 'Answer out loud first, then type it to get feedback (optional — saved when you hit Next)',
  'ai-native': 'Answer from real experience: the tool, the task, what the AI got wrong or right, and how YOU verified it. Saved when you hit Next.',
  angular: 'Answer out loud as if in the interview: the concept, how it works under the hood, when you use it, a trade-off or example from your Angular apps. Saved when you hit Next.',
  behavioral: 'Say it out loud first (60–120 s), then type it. Lead with the direct answer; no blame. Saved when you hit Next.',
  'code-review': 'Review it like a senior on your team: list the issues by severity (security, correctness, a11y, perf, naming), why each matters, and the fix. Saved when you hit Next.',
  resume: 'Answer as you would to the interviewer, from your real work: what you decided, the alternatives, the trade-off, and a number. Saved when you hit Next.',
  architecture: 'Answer out loud as the architect or lead in the room: the options, the trade-offs, your recommendation and how you would roll it out — with an example from your work. Saved when you hit Next.',
  'ai-engineering': 'Answer out loud as an AI product engineer: the pipeline or pattern, how it works, the trade-off, how you would evaluate it in production — with an example from Job Copilot or your own work. Saved when you hit Next.',
  backend: 'Answer out loud as a full-stack engineer: the approach, how it works, a concrete example (schema, endpoint, header), the trade-off. Saved when you hit Next.',
}
// Linkless (Prep-added) questions are answered in the app: a typed answer,
// the key points on request, and AI interviewer feedback.
const VERBAL_PLACEHOLDER: Record<string, string> = {
  quiz: 'Answer out loud, then type it — the why, not just the what. Saved when you hit Next.',
  'ui-coding': 'Build it in your editor, then summarize: component API, state, keyboard + ARIA, edge cases, trade-offs.',
  'system-design': 'Outline it (Requirements → Architecture → Data model → Interface → Optimizations), then paste or summarize here.',
}

export function QuestionsTab({ bank, setBank, blocks, category: categoryParam, onCategoryChange, today, completedExperiences, onExperienceDone, onExperienceUndone, onGraded }: {
  // Owned by PrepView so Mock Round answers show up here too.
  bank: BankQuestion[]
  setBank: (fn: (prev: BankQuestion[]) => BankQuestion[]) => void
  // Today's plan blocks, live (PrepView's session) — the same done state and
  // planned minutes the Today timeline shows.
  blocks: PrepBlock[]
  category: string | null
  onCategoryChange: (key: BankCategory) => void
  today: string
  completedExperiences: Set<string>
  onExperienceDone: (url: string) => void
  onExperienceUndone: (url: string) => void
  onGraded: (session: PrepSession | null) => void
}) {
  const doneToday = useMemo(() => {
    const counts: Record<string, number> = {}
    for (const q of bank) if (q.last_seen_at && toPrepDateStr(q.last_seen_at) === today) counts[q.category] = (counts[q.category] ?? 0) + 1
    return counts
  }, [bank, today])
  const category: BankCategory = BANK_CATEGORIES.some(c => c.key === categoryParam) ? categoryParam as BankCategory : 'quiz'
  const setCategory = onCategoryChange
  // Draft is per question so a review question starts from your last saved
  // answer (the AI-native answers are meant to be refined, not retyped).
  const [draft, setDraft] = useState<{ id: string; text: string } | null>(null)
  // The question picked from the list; falls back to the top of the list.
  const [selectedId, setSelectedId] = useState<string | null>(null)
  // Below xl the list and the answer panel take turns; this shows the panel.
  const [open, setOpen] = useState(false)
  // `answer` is the text that was reviewed, so an edit marks the review stale.
  const [feedback, setFeedback] = useState<{ id: string; answer: string; text: string; rating: number | null; card: Scorecard | null; failed?: boolean } | null>(null)
  // The review running now; a new object per run, so Retry starts again.
  const [reviewRequest, setReviewRequest] = useState<Extract<AIStreamRequest, { feature: 'review_answer' }> | null>(null)
  const reviewing = !!reviewRequest
  // Questions answered (partly) via Speak — graded as spoken answers.
  const [spokenIds, setSpokenIds] = useState<Set<string>>(() => new Set())
  // Model answers fetched this visit; `peeked` = revealed before any review,
  // so Next saves no rating (studied, not answered).
  const [modelAnswers, setModelAnswers] = useState<Record<string, string>>({})
  const [shownAnswer, setShownAnswer] = useState<string | null>(null)
  const [peeked, setPeeked] = useState<Set<string>>(() => new Set())
  const [showHints, setShowHints] = useState(false)
  const [, startTransition] = useTransition()
  // Today's block for a category: its planned minutes, done state (focus
  // time or answers — the timeline's), and the question guide that sizes the
  // redo slots.
  // A category split into several slots counts them together.
  const planFor = (key: string) => {
    const bs = blocks.filter(x => x.key.startsWith('bank:') && catOf(x.key) === key)
    const minutes = bs.reduce((s, b) => s + b.minutes, 0)
    return bs.length ? { minutes, done: bs.every(b => b.done), quota: Math.max(1, Math.floor(minutes / minutesPerQuestion(key))) } : null
  }
  // Redo slots left today: the first answers of the day in a category go to
  // due weak answers, up to REDO_SHARE of its quota.
  const planned = planFor(category)
  const redoFirst = planned ? Math.max(0, redoSlots(planned.quota) - (doneToday[category] ?? 0)) : 0
  const queue = useMemo(() => buildQueue(bank, category, today, redoFirst), [bank, category, today, redoFirst])
  const current = queue.find(q => q.id === selectedId) ?? queue[0] ?? null
  const orderedExperiences = useMemo(() => [...experienceLinks].sort((a, b) =>
    Number(completedExperiences.has(a.url)) - Number(completedExperiences.has(b.url))), [completedExperiences])
  const currentExperience = orderedExperiences.find(experience => experience.url === selectedId)
    ?? orderedExperiences.find(experience => !completedExperiences.has(experience.url))
    ?? orderedExperiences[0]
  const currentSources = current?.interview_sources ?? []
  // A repeat on a later day starts blank (answer from memory, not your old
  // text); one answered today keeps it, so going back shows what you wrote.
  const answeredToday = !!current?.last_seen_at && toPrepDateStr(current.last_seen_at) === today
  const answer = current && draft?.id === current.id ? draft.text : answeredToday ? (current?.last_answer ?? '') : ''
  const setAnswer = (text: string) => { if (current) setDraft({ id: current.id, text }) }
  const resetCard = () => { setDraft(null); setShowHints(false); setShownAnswer(null) }
  const currentFeedback = current && feedback?.id === current.id ? feedback : null
  const verbal = !!current && !current.url
  const reviewable = answer.trim().length >= REVIEW_MIN
  const stale = !!currentFeedback && currentFeedback.answer !== answer.trim()
  const peekedNow = !!current && peeked.has(current.id)
  const answerShown = !!current && shownAnswer === current.id
  // Every real answer gets reviewed before Next — unless the model answer was
  // read first, which makes this attempt study, not a rated answer.
  const needsReview = reviewable && !currentFeedback && !peekedNow
  // Both reveal buttons (the model answer and the key-points toggle) are
  // disabled until a real attempt is typed (reviewable), and either one
  // taints this question — unless it's opened to compare *after* a genuine
  // review, which doesn't mark it (peeked only when !currentFeedback).
  const markPeeked = () => { if (current && !currentFeedback) setPeeked(prev => new Set(prev).add(current.id)) }
  const revealAnswer = () => {
    if (!current) return
    const id = current.id
    if (answerShown) { setShownAnswer(null); return }
    markPeeked()
    setShownAnswer(id)
  }
  const toggleHints = () => { markPeeked(); setShowHints(v => !v) }
  const keepModelAnswer = useCallback((id: string, text: string) => setModelAnswers(prev => ({ ...prev, [id]: text })), [])

  const getFeedback = () => {
    if (!current || !reviewable) return
    const id = current.id
    const text = answer.trim()
    setReviewRequest({ feature: 'review_answer', questionId: id, answer: text, spoken: spokenIds.has(id) })
  }
  const reviewDone = (r: ReviewFinal | null) => {
    if (!reviewRequest) return
    const { questionId: id, answer: text } = reviewRequest
    // A failed review mustn't block Next.
    setFeedback(r
      ? { id, answer: text, text: r.feedback, rating: r.rating, card: r.card }
      : { id, answer: text, text: 'Review failed: the connection or server had a problem.', rating: null, card: null, failed: true })
    setReviewRequest(null)
  }
  const select = (id: string) => { resetCard(); setSelectedId(id); setOpen(true) }

  const stats = (key: string) => {
    const qs = bank.filter(q => q.category === key)
    const seen = qs.filter(q => q.last_seen_at).length
    // Seen *and* rated ≥7 on an attempt before ever revealing the answer or
    // key points — real mastery, not just exposure.
    const earned = qs.filter(q => q.last_seen_at && q.last_rating !== null && q.last_rating >= 7 && !q.revealed_at).length
    const minutesPerQ = BANK_CATEGORIES.find(c => c.key === key)?.minutesPerQ ?? 0
    // First answers today: only these raise coverage, a repeat doesn't.
    const newToday = qs.filter(q => q.attempts === 1 && !!q.last_seen_at && toPrepDateStr(q.last_seen_at) === today).length
    return { total: qs.length, seen, earned, newToday, leftMinutes: (qs.length - seen) * minutesPerQ }
  }
  const totals = BANK_CATEGORIES.reduce((acc, c) => { const s = stats(c.key); return { seen: acc.seen + s.seen, earned: acc.earned + s.earned, total: acc.total + s.total, newToday: acc.newToday + s.newToday, leftMinutes: acc.leftMinutes + s.leftMinutes } }, { seen: 0, earned: 0, total: 0, newToday: 0, leftMinutes: 0 })
  const totalPct = totals.total ? Math.round((totals.seen / totals.total) * 100) : 0
  // Today's coverage gain, one decimal: 1 of 1,071 questions is +0.1%.
  const gain = (newToday: number, total: number) => `+${Number(((newToday / total) * 100).toFixed(1))}%`
  // Time to answer every unseen question once, at the plan's minutes per question.
  const hrs = (min: number) => `${Math.ceil(min / 60)}h`

  // Move on to the question below this one in the list (as ordered now).
  const advance = (id: string) => {
    const idx = queue.findIndex(q => q.id === id)
    setSelectedId((queue[idx + 1] ?? queue.find(q => q.id !== id))?.id ?? null)
  }
  // Nothing typed = skip: no save, no quota credit, the question stays open.
  const skip = () => { if (!current) return; advance(current.id); resetCard() }
  const next = () => {
    if (!current) return
    const id = current.id
    const text = answer.trim() || null
    const rating = feedback?.id === id && !peeked.has(id) ? feedback.rating : null
    const revealed = peeked.has(id)
    const now = new Date().toISOString()
    advance(id)
    setBank(prev => prev.map(q => q.id === id ? { ...q, last_seen_at: now, attempts: (q.attempts ?? 0) + 1, last_answer: text ?? q.last_answer, revealed_at: q.revealed_at ?? (revealed ? now : null), ...(rating !== null ? { last_rating: rating, last_rated_at: now } : {}) } : q))
    resetCard()
    startTransition(guard(async () => onGraded(await answerQuestion(id, text, rating, revealed))))
  }

  const q = planned
  const cs = stats(category)

  return (
    <div className="grid grid-cols-1 lg:grid-cols-[1fr_340px] gap-[var(--grid-gap)] items-start">
      <Card title={category === 'interview-experience' ? 'Real interview experiences' : 'Sprint'} action={
        <span className="text-[11px] text-fg-tertiary tabular-nums">{category === 'interview-experience' ? `${completedExperiences.size}/${experienceLinks.length} done · open a title to read` : `${doneToday[category] ?? 0} answered today · ${q && q.minutes ? `${hm(q.minutes)} planned · ` : ''}${queue.length} questions${cs.leftMinutes ? ` · ≈ ${hrs(cs.leftMinutes)} to complete` : ''}`}</span>
      }>
        <div className="flex flex-wrap gap-1.5 mb-2.5">
          {BANK_CATEGORIES.map(c => {
            const cq = planFor(c.key)
            // Done the same way as on Today (focus time or answers).
            const met = !!cq?.done
            return (
              <button key={c.key} onClick={() => { setCategory(c.key); resetCard(); setSelectedId(null); setOpen(false) }} aria-pressed={category === c.key}
                className={`text-[11.5px] px-2.5 py-1 rounded-full border transition-colors ${category === c.key ? 'bg-accent-soft border-accent text-accent' : met ? 'bg-good-soft border-good/40 text-good' : 'border-border-strong text-fg-secondary hover:bg-surface-2'}`}>
                {c.key !== 'interview-experience' && met ? '✓ ' : ''}{c.label}{c.key !== 'interview-experience' && doneToday[c.key] ? ` · ${doneToday[c.key]}` : ''}{c.key !== 'interview-experience' && cq && cq.minutes ? ` · ${hm(cq.minutes)}` : ''}
              </button>
            )
          })}
        </div>
        {category === 'interview-experience' ? (
          <div className="grid grid-cols-1 xl:grid-cols-[272px_1fr] gap-3 items-start">
            <ul className={`${open ? 'hidden xl:flex' : 'flex'} flex-col max-h-[62vh] xl:max-h-[640px] overflow-y-auto rounded-[8px] border border-border divide-y divide-border`}>
              {orderedExperiences.map((experience) => {
                const selected = experience.url === currentExperience.url
                const done = completedExperiences.has(experience.url)
                return <li key={experience.url}>
                  <button type="button" onClick={() => { setSelectedId(experience.url); setOpen(true) }} aria-current={selected ? 'true' : undefined}
                    className={`w-full text-left px-2.5 py-[7px] flex items-center gap-2 transition-colors ${selected ? 'bg-accent-soft' : 'hover:bg-surface-2'}`}>
                    {done
                      ? <Check size={11} strokeWidth={3} className="text-good shrink-0" />
                      : <span className="w-[6px] h-[6px] rounded-full shrink-0 mx-[2.5px] bg-accent" title="Not completed" />}
                    <span className={`text-[12.5px] leading-snug min-w-0 flex-1 truncate ${selected ? 'text-accent font-medium' : 'text-fg-primary'}`}>{experience.title}</span>
                    {done && <span className="text-[10.5px] text-good font-medium shrink-0">Done</span>}
                  </button>
                </li>
              })}
            </ul>

            {currentExperience && <div className={`${open ? '' : 'hidden xl:block'} min-w-0`}>
              <div className="flex items-baseline justify-between gap-2 mb-1.5">
                <p className="text-[10.5px] font-bold uppercase tracking-[0.4px] text-fg-tertiary">Real interview experience · {completedExperiences.has(currentExperience.url) ? 'Done' : 'Not completed'}</p>
                <button onClick={() => setOpen(false)} className="xl:hidden text-[11.5px] text-accent inline-flex items-center gap-1 shrink-0"><ArrowLeft size={12} /> All experiences</button>
              </div>
              <p className="text-[15px] font-semibold text-fg-primary leading-snug">{currentExperience.title}</p>
              <p className="text-[12px] text-fg-secondary mt-2">Open the full report to review the interview rounds, questions and expected depth.</p>
              <div className="flex flex-wrap items-center gap-2 mt-3">
                <a href={currentExperience.url} target="_blank" rel="noopener noreferrer" className={`${modalSaveButtonClass} inline-flex items-center gap-1.5 !py-[7px]`}>
                  Read interview experience <ExternalLink size={12} />
                </a>
                {(() => {
                  const done = completedExperiences.has(currentExperience.url)
                  return <button type="button" aria-pressed={done} onClick={() => {
                    const update = done ? onExperienceUndone : onExperienceDone
                    update(currentExperience.url)
                    startTransition(guard(async () => {
                      try { await setInterviewExperienceDone(currentExperience.url, !done) }
                      catch (error) { (done ? onExperienceDone : onExperienceUndone)(currentExperience.url); throw error }
                    }))
                  }} className={`${done ? modalCancelButtonClass : modalSaveButtonClass} !py-[7px]`}>{done ? 'Mark undone' : 'Mark done'}</button>
                })()}
              </div>
            </div>}
          </div>
        ) : !current ? (
          <div className="text-center py-8">
            <p className="text-[22px] mb-1.5">✅</p>
            <p className="text-[13px] text-fg-secondary">No questions in this category.</p>
          </div>
        ) : (
          <div className="grid grid-cols-1 xl:grid-cols-[272px_1fr] gap-3 items-start">
            {/* Every question in this category — pick what to answer. */}
            <ul className={`${open ? 'hidden xl:flex' : 'flex'} flex-col max-h-[62vh] xl:max-h-[640px] overflow-y-auto rounded-[8px] border border-border divide-y divide-border`}>
              {queue.map(q => {
                const sel = q.id === current.id
                const attempted = !!q.last_seen_at
                const redoDue = isRedoDue(q, today)
                return (
                  <li key={q.id}>
                    <button onClick={() => select(q.id)} aria-current={sel ? 'true' : undefined}
                      className={`w-full text-left px-2.5 py-[7px] flex items-center gap-2 transition-colors ${sel ? 'bg-accent-soft' : 'hover:bg-surface-2'}`}>
                      {attempted && !redoDue
                        ? <Check size={11} strokeWidth={3} className="text-good shrink-0" />
                        : <span className={`w-[6px] h-[6px] rounded-full shrink-0 mx-[2.5px] ${redoDue ? 'bg-warn' : attempted ? 'bg-border-strong' : 'bg-accent'}`} title={redoDue ? 'Redo — weak answer due' : attempted ? 'Attempted' : 'New'} />}
                      <span className={`text-[12.5px] leading-snug min-w-0 flex-1 truncate ${sel ? 'text-accent font-medium' : 'text-fg-primary'}`}>
                        {q.title}{q.interview_sources?.length ? <span className="ml-1.5 text-[9.5px] font-semibold text-accent">{q.interview_sources.length > 1 ? `${q.interview_sources.length} reports` : q.interview_sources[0].company}</span> : null}
                      </span>
                      <span className="text-[10.5px] text-fg-tertiary tabular-nums shrink-0">{q.last_seen_at ? toPrepDateStr(q.last_seen_at).slice(5) : q.difficulty[0]?.toUpperCase()}</span>
                      {q.last_rating !== null && <span className={`text-[10.5px] font-bold tabular-nums rounded-[4px] px-1 shrink-0 ${rateCls(q.last_rating)}`}>{q.last_rating}</span>}
                    </button>
                  </li>
                )
              })}
            </ul>

            <div className={`${open ? '' : 'hidden xl:block'} min-w-0`}>
              <div className="flex items-baseline justify-between gap-2 mb-1.5">
                <p className="text-[10.5px] font-bold uppercase tracking-[0.4px] text-fg-tertiary min-w-0">
                  {isRedoDue(current, today) ? `Redo · was ${current.last_rating}/10 on ${toPrepDateStr(current.last_rated_at!).slice(5)}` : current.last_seen_at ? `Review · last ${toPrepDateStr(current.last_seen_at).slice(5)}` : 'New'} · {current.difficulty}{current.topics.length ? ` · ${current.topics.join(', ')}` : ''}
                </p>
                <button onClick={() => setOpen(false)} className="xl:hidden text-[11.5px] text-accent inline-flex items-center gap-1 shrink-0"><ArrowLeft size={12} /> All questions</button>
              </div>
              <p className="text-[15px] font-semibold text-fg-primary leading-snug">{current.title}</p>
              {!!currentSources.length && <div className="flex flex-wrap gap-x-2 gap-y-1 mt-1.5">
                {currentSources.slice(0, 4).map((source, i) => <span key={`${source.report_id}-${i}`} className="text-[10.5px] text-fg-tertiary">
                  <span className="font-semibold text-fg-secondary">{source.company}</span>{source.round ? ` · ${source.round.replace(/^Round\s*\d+\s*:\s*/i, '')}` : ''}
                  {` · interview date ${source.interview_date ?? 'not stated'}`}{source.report_date ? ` · report ${source.report_date}` : ''}
                </span>)}
                {currentSources.length > 4 && <span className="text-[10.5px] text-fg-tertiary">+{currentSources.length - 4} more reports</span>}
              </div>}
              {current.body && <CodeBlock code={current.body} />}
              <textarea value={answer} onChange={e => setAnswer(e.target.value)} rows={category === 'code-review' ? 9 : verbal ? 7 : category === 'quiz' ? 4 : 3}
                placeholder={PLACEHOLDER[category] ?? (verbal ? VERBAL_PLACEHOLDER[category] : null) ?? 'Approach / complexity / trade-offs (optional)'}
                className="mt-3 w-full bg-surface-2 border border-surface-3 rounded-[8px] px-3 py-2 text-[13px] text-fg-primary outline-none focus:border-accent resize-y" />
              <div className="flex items-center justify-between gap-2 mt-2">
                {current.url ? (
                  <a href={current.url} target="_blank" rel="noopener noreferrer"
                    className="text-[12px] text-accent hover:underline inline-flex items-center gap-1">
                    {category === 'quiz' ? 'Check the answer' : 'Open the problem'} <ExternalLink size={11} />
                  </a>
                ) : current.answer_hints ? (
                  <button onClick={toggleHints} disabled={!showHints && !reviewable} title={reviewable ? undefined : 'Type your attempt first'}
                    className="text-[11.5px] text-accent hover:underline disabled:opacity-40 disabled:no-underline disabled:cursor-not-allowed">
                    {showHints ? 'Hide' : 'Show'} {category === 'quiz' ? 'key points' : category === 'ui-coding' ? 'requirements' : 'expected areas'}
                  </button>
                ) : <span />}
                <span className="inline-flex items-center gap-2 min-w-0">
                  <MicButton key={current.id} onText={text => { setAnswer(appendText(answer, text)); setSpokenIds(prev => new Set(prev).add(current.id)) }} />
                  <span className="text-[11px] text-fg-tertiary tabular-nums shrink-0">{answer.trim().split(/\s+/).filter(Boolean).length} words{verbal ? ' · aim for ~200' : ''}</span>
                </span>
              </div>
              {showHints && current.answer_hints && <p className="text-[12px] text-fg-secondary mt-1.5">Cover: {current.answer_hints}</p>}
              {/* Stays mounted on another question, so the review still lands on its own. */}
              {reviewRequest && <div className={reviewRequest.questionId === current.id ? '' : 'hidden'}><ReviewStream request={reviewRequest} onDone={reviewDone} /></div>}
              {currentFeedback && !reviewing && <AnswerReview card={currentFeedback.card} text={currentFeedback.text} rating={currentFeedback.rating} stale={stale} question={current.title} />}
              {currentFeedback?.failed && !reviewing && reviewable && <button onClick={getFeedback} className="text-[11.5px] font-semibold text-accent hover:underline mt-1.5">Retry review</button>}
              {answerShown && (
                <div className="mt-3 rounded-[10px] border border-border bg-surface-2 px-3 py-2.5">
                  <p className="text-[10.5px] font-bold uppercase tracking-[0.4px] text-fg-tertiary inline-flex items-center gap-1">
                    <BookOpen size={11} /> Model answer{category === 'behavioral' || category === 'ai-native' ? ' · an example — adapt it to your own experience' : ''}
                    {peekedNow && !currentFeedback && <span className="normal-case tracking-normal font-normal text-warn"> · read before answering: this attempt won&apos;t be rated</span>}
                  </p>
                  {modelAnswers[current.id]
                    ? <div className="text-[12.5px] text-fg-primary leading-relaxed whitespace-pre-wrap mt-1"><Rich text={modelAnswers[current.id]} /></div>
                    : <ModelAnswerStream key={current.id} questionId={current.id} onDone={keepModelAnswer} />}
                </div>
              )}
              <div className="flex items-center gap-2 mt-3">
                {!NO_MODEL_ANSWER.has(category) && (
                  <button onClick={revealAnswer} disabled={!answerShown && !reviewable}
                    title={!reviewable ? 'Type your attempt first' : currentFeedback ? 'Compare with a model answer' : 'Reading it first means this attempt won\'t count toward readiness'}
                    className={`${modalCancelButtonClass} inline-flex items-center gap-1.5 !py-[7px] shrink-0 disabled:opacity-40 disabled:cursor-not-allowed`}>
                    <BookOpen size={13} /> {answerShown ? 'Hide answer' : 'Answer'}
                  </button>
                )}
                <span className="text-[11px] text-fg-tertiary min-w-0">
                  {stale && reviewable ? <button onClick={getFeedback} disabled={reviewing} className="text-accent hover:underline inline-flex items-center gap-1"><Sparkles size={11} /> Re-review edited answer</button>
                    : !answer.trim() ? 'Nothing typed — Skip won\'t count it'
                    : needsReview ? 'AI review runs before Next' : peekedNow && !currentFeedback ? 'Studied — not rated' : !reviewable && !currentFeedback ? 'Type a few sentences to get an AI review' : current.revealed_at && !peekedNow ? 'Revealed before — rated, but won\'t count toward readiness' : null}
                </span>
                {needsReview || reviewing ? (
                  <button onClick={getFeedback} disabled={reviewing} className={`${modalSaveButtonClass} inline-flex items-center gap-1.5 !py-[7px] ml-auto`}>
                    <Sparkles size={13} /> {reviewing ? 'Reviewing…' : 'Review'}
                  </button>
                ) : !answer.trim() ? (
                  <button onClick={skip} className={`${modalCancelButtonClass} !py-[7px] ml-auto`}>Skip →</button>
                ) : (
                  <button onClick={next} className={`${modalSaveButtonClass} !py-[7px] ml-auto`}>Next →</button>
                )}
              </div>
            </div>
          </div>
        )}
      </Card>

      <Card title="Coverage" action={category === 'interview-experience'
        ? <span className="text-[11px] text-fg-tertiary tabular-nums"><span className="text-[12.5px] font-semibold text-accent">{experienceLinks.length ? Math.round(completedExperiences.size / experienceLinks.length * 100) : 0}%</span> · {completedExperiences.size}/{experienceLinks.length} reports completed</span>
        : <span className="text-[11px] text-fg-tertiary tabular-nums"><span className="text-[12.5px] font-semibold text-accent">{totalPct}%</span>{totals.newToday > 0 && <span className="font-semibold text-good"> {gain(totals.newToday, totals.total)} today</span>} · {totals.seen}/{totals.total} seen · ≈ {hrs(totals.leftMinutes)}</span>}>
        {category === 'interview-experience' && <>
          <div className="h-[7px] rounded-[3px] bg-border mb-1 flex overflow-hidden">
            <div className="h-full bg-good transition-[width]" style={{ width: `${experienceLinks.length ? completedExperiences.size / experienceLinks.length * 100 : 0}%` }} />
          </div>
          <p className="text-[10.5px] text-fg-tertiary tabular-nums mb-3">{experienceLinks.length - completedExperiences.size} reports left · Select a report, read it, then mark it done.</p>
        </>}
        <div className="h-[7px] rounded-[3px] bg-border mb-1 flex overflow-hidden">
          <div className="h-full bg-accent" style={{ width: `${totalPct}%` }} />
        </div>
        <p className="text-[10.5px] text-fg-tertiary mb-3 tabular-nums" title="Seen and rated ≥7 on an attempt before ever revealing the answer or key points">
          <span className="font-semibold text-good">{totals.total ? Math.round((totals.earned / totals.total) * 100) : 0}%</span> actually earned (no reveal) · {totals.earned}/{totals.total}
        </p>
        <ul className="flex flex-col gap-2.5">
          {[...BANK_CATEGORIES].sort((a, b) => Number(b.key === category) - Number(a.key === category)).map(c => {
            const s = stats(c.key)
            const cq = planFor(c.key)
            const selected = c.key === category
            return (
              <li key={c.key}>
                <button onClick={() => { setCategory(c.key); setSelectedId(null); setOpen(false) }} aria-current={selected ? 'true' : undefined}
                  className={`w-full text-left rounded-[8px] ${selected ? 'bg-accent-soft ring-1 ring-accent/60 px-2 py-1.5' : ''}`}>
                  <div className="flex items-baseline justify-between text-[12.5px] gap-2">
                    <span className={selected ? 'font-semibold text-accent' : 'font-medium text-fg-primary'}>{c.label}</span>
                    <span className="text-[11px] text-fg-tertiary tabular-nums">{s.seen}/{s.total} · {s.total ? Math.round((s.seen / s.total) * 100) : 0}%{s.newToday > 0 && <span className="font-semibold text-good" title={`${s.newToday} new today`}> {gain(s.newToday, s.total)}</span>}{s.leftMinutes ? ` · ≈ ${hrs(s.leftMinutes)}` : ''}</span>
                  </div>
                  <div className="h-[5px] rounded-[3px] bg-border mt-1 flex overflow-hidden">
                    <div className="h-full bg-good" style={{ width: `${s.total ? (s.seen / s.total) * 100 : 0}%` }} />
                  </div>
                  <p className="text-[10px] text-fg-tertiary mt-0.5 tabular-nums" title="Seen and rated ≥7 before ever revealing the answer or key points">{s.earned}/{s.total} earned</p>
                  {cq && cq.minutes > 0 && <p className={`text-[10.5px] mt-0.5 tabular-nums ${cq.done ? 'text-good' : 'text-fg-tertiary'}`}>{cq.done ? '✓ ' : ''}{hm(cq.minutes)} planned today</p>}
                </button>
              </li>
            )
          })}
        </ul>
        <p className="text-[10.5px] text-fg-tertiary mt-3">Includes questions completed in Coding. Green = gained today from new questions; repeats add nothing. Today: {today}.</p>
      </Card>
    </div>
  )
}
