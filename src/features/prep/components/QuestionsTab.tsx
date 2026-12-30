'use client'

import { useEffect, useMemo, useRef, useState, useTransition } from 'react'
import { Check, ExternalLink, Sparkles, ChevronRight } from 'lucide-react'
import DifficultyChip from '@/components/DifficultyChip'
import { CATEGORY_GROUPS, categoryGroup } from '../category-groups'
import AnswerReview, { CodeBlock, ReviewStream, type ReviewFinal } from './AnswerReview'
import MicButton, { appendText } from '@/components/MicButton'
import { modalSaveButtonClass, modalCancelButtonClass } from '@/components/Modal'
import type { AIStreamRequest } from '@/features/ai/stream-request'
import { answerQuestion, setInterviewExperienceDone } from '../actions'
import { BANK_CATEGORIES, catOf, isRedoDue, redoSlots, type BankCategory } from '../hunt'
import experienceLinks from '../interview-experience-links.json'
import blogLinks from '../greatfrontend-blogs.json'
import { toPrepDateStr } from '@/lib/date'
import { minutesPerQuestion } from '../war'
import type { BankQuestion, PrepBlock, PrepSession } from '../types'
import type { Scorecard } from '../scorecard'
import type { DailyQuestionStreak } from '../question-of-day'
import { guard } from '@/lib/guard'
import { orderQuestionGroups } from '../question-queue-policy.mjs'

const DIFFICULTY_ORDER: Record<string, number> = { medium: 0, easy: 1, hard: 2 }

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

// Answers shorter than this are "solved elsewhere" — no review needed.
const REVIEW_MIN = 40
// Coding problems keep their "Open the problem" link; no prose model answer.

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

export function QuestionsTab({ dailyQuestionId, requestedQuestion, onQuestionSelected, bank, setBank, blocks, category: categoryParam, onCategoryChange, today, completedExperiences, onExperienceDone, onExperienceUndone, onGraded }: {
  dailyQuestionId: string | null
  requestedQuestion: string | null
  onQuestionSelected: () => void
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
  onGraded: (session: PrepSession | null, streak: DailyQuestionStreak | null) => void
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
  const savedDailyAnswer = useRef<{ id: string; text: string } | null>(null)
  const [savingDaily, setSavingDaily] = useState(false)
  const [drafts, setDrafts] = useState<Record<string, string>>({})
  // The question picked from the list; falls back to the top of the list.
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const requestedInCategory = !!requestedQuestion && bank.some(q => q.id === requestedQuestion && q.category === category)
  useEffect(() => {
    if (!requestedQuestion || !requestedInCategory) return
    setSelectedId(requestedQuestion)
    setShowHints(false)
  }, [requestedQuestion, requestedInCategory])
  // `answer` is the text that was reviewed, so an edit marks the review stale.
  const [feedback, setFeedback] = useState<{ id: string; answer: string; text: string; rating: number | null; card: Scorecard | null; failed?: boolean } | null>(null)
  // The review running now; a new object per run, so Retry starts again.
  const [reviewRequest, setReviewRequest] = useState<Extract<AIStreamRequest, { feature: 'review_answer' }> | null>(null)
  const reviewing = !!reviewRequest
  // Questions answered (partly) via Speak — graded as spoken answers.
  const [spokenIds, setSpokenIds] = useState<Set<string>>(() => new Set())
  // Model answers fetched this visit; `peeked` = revealed before any review,
  // so Next saves no rating (studied, not answered).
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
  const group = categoryGroup(category)
  const queue = useMemo(() => group.keys.flatMap(key => buildQueue(bank, key, today, key === category ? redoFirst : 0)), [bank, group, category, today, redoFirst])
  const current = queue.find(q => q.id === selectedId) ?? queue[0] ?? null
  const readingLinks = category === 'blogs' ? blogLinks : experienceLinks
  const orderedExperiences = useMemo(() => [...readingLinks].sort((a, b) =>
    Number(completedExperiences.has(a.url)) - Number(completedExperiences.has(b.url))), [readingLinks, completedExperiences])
  const currentExperience = orderedExperiences.find(experience => experience.url === selectedId)
    ?? orderedExperiences.find(experience => !completedExperiences.has(experience.url))
    ?? orderedExperiences[0]
  const currentSources = current?.interview_sources ?? []
  // A repeat on a later day starts blank (answer from memory, not your old
  // text); one answered today keeps it, so going back shows what you wrote.
  const answeredToday = !!current?.last_seen_at && toPrepDateStr(current.last_seen_at) === today
  const answer = current ? drafts[current.id] ?? (answeredToday ? current.last_answer ?? '' : '') : ''
  const setAnswer = (text: string) => { if (current) setDrafts(prev => ({ ...prev, [current.id]: text })) }
  const clearDraft = (id: string) => setDrafts(prev => {
    const next = { ...prev }
    delete next[id]
    return next
  })
  const resetCard = () => { setShowHints(false) }
  const currentFeedback = current && feedback?.id === current.id ? feedback : null
  const verbal = !!current && !current.url
  const reviewable = answer.trim().length >= REVIEW_MIN || (['algorithm', 'javascript-functions', 'ui-coding'].includes(current?.category ?? category) && !!answer.trim())
  const stale = !!currentFeedback && currentFeedback.answer !== answer.trim()
  const peekedNow = !!current && peeked.has(current.id)
  // Every real answer gets reviewed before Next — unless the model answer was
  // read first, which makes this attempt study, not a rated answer.
  const needsReview = reviewable && !currentFeedback && !peekedNow
  // Both reveal buttons (the model answer and the key-points toggle) are
  // disabled until a real attempt is typed (reviewable), and either one
  // taints this question — unless it's opened to compare *after* a genuine
  // review, which doesn't mark it (peeked only when !currentFeedback).
  const markPeeked = () => { if (current && !currentFeedback) setPeeked(prev => new Set(prev).add(current.id)) }
  const toggleHints = () => { markPeeked(); setShowHints(v => !v) }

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
    // Reviewing the daily answer is a submission. Persist it immediately so
    // the navbar streak updates without requiring a separate Next click.
    if (r && id === dailyQuestionId) {
      setSavingDaily(true)
      startTransition(guard(async () => {
        try {
          const result = await answerQuestion(id, text, r.rating, false)
          savedDailyAnswer.current = { id, text }
          setBank(prev => prev.map(q => q.id === id ? {
            ...q, last_seen_at: new Date().toISOString(), last_answer: text,
            attempts: (q.attempts ?? 0) + 1,
            ...(r.rating !== null ? { last_rating: r.rating, last_rated_at: new Date().toISOString() } : {}),
          } : q))
          onGraded(result.session, result.dailyStreak)
        } finally { setSavingDaily(false) }
      }))
    }
  }
  const select = (id: string) => { onQuestionSelected(); resetCard(); setSelectedId(id) }

  const stats = (key: string) => {
    if (key === 'interview-experience' || key === 'blogs') {
      const links = key === 'blogs' ? blogLinks : experienceLinks
      const seen = links.filter(link => completedExperiences.has(link.url)).length
      return { total: links.length, seen, newToday: 0, leftMinutes: (links.length - seen) * (key === 'blogs' ? 45 : 8) }
    }
    const qs = bank.filter(q => q.category === key)
    const seen = qs.filter(q => q.last_seen_at).length
    const minutesPerQ = BANK_CATEGORIES.find(c => c.key === key)?.minutesPerQ ?? 0
    // First answers today: only these raise coverage, a repeat doesn't.
    const newToday = qs.filter(q => q.attempts === 1 && !!q.last_seen_at && toPrepDateStr(q.last_seen_at) === today).length
    return { total: qs.length, seen, newToday, leftMinutes: (qs.length - seen) * minutesPerQ }
  }
  const categoryStats = group.keys.reduce((sum, key) => { const s = stats(key); return { seen: sum.seen + s.seen, total: sum.total + s.total } }, { seen: 0, total: 0 })
  const categoryPct = categoryStats.total ? Math.round(categoryStats.seen / categoryStats.total * 100) : 0
  // Today's coverage gain, one decimal: 1 of 1,071 questions is +0.1%.
  // Time to answer every unseen question once, at the plan's minutes per question.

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
    if (savedDailyAnswer.current?.id === id && savedDailyAnswer.current.text === text) {
      savedDailyAnswer.current = null
      clearDraft(id)
      advance(id)
      resetCard()
      return
    }
    const now = new Date().toISOString()
    clearDraft(id)
    advance(id)
    setBank(prev => prev.map(q => q.id === id ? { ...q, last_seen_at: now, attempts: (q.attempts ?? 0) + 1, last_answer: text ?? q.last_answer, revealed_at: q.revealed_at ?? (revealed ? now : null), ...(rating !== null ? { last_rating: rating, last_rated_at: now } : {}) } : q))
    resetCard()
    startTransition(guard(async () => {
      const result = await answerQuestion(id, text, rating, revealed)
      onGraded(result.session, result.dailyStreak)
    }))
  }


  const reading = category === 'interview-experience' || category === 'blogs'
  const questionCategory = current?.category ?? category
  const codeAnswer = ['algorithm', 'javascript-functions', 'ui-coding'].includes(questionCategory)
  const editorLabel = codeAnswer ? 'Code / solution'
    : questionCategory === 'code-review' ? 'Review findings'
    : questionCategory === 'system-design' || questionCategory === 'architecture' ? 'Design proposal'
    : questionCategory === 'behavioral' || questionCategory === 'resume' ? 'Interview answer' : 'Your answer'
  const chooseCategory = (key: BankCategory) => {
    setCategory(key); resetCard(); setSelectedId(null)
  }

  const coverageBar = <div className="w-28 sm:w-36" aria-label="Category coverage">
    <div className="mb-1 flex justify-between gap-1 text-[10px] text-fg-secondary"><span>{categoryStats.seen}/{categoryStats.total}</span><span>{categoryPct}%</span></div>
    <div className="h-1.5 overflow-hidden rounded-full bg-border" role="progressbar" aria-label="Category coverage" aria-valuemin={0} aria-valuemax={100} aria-valuenow={categoryPct}>
      <div className="h-full rounded-full bg-accent" style={{ width: `${categoryStats.total ? categoryStats.seen / categoryStats.total * 100 : 0}%` }} />
    </div>
  </div>

  return (
    <div className="space-y-4">
      <section className="rounded-xl border border-border bg-surface-1 overflow-hidden" aria-label="Question workspace">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border px-3 py-2">
          <nav id="question-categories" aria-label="Question categories" className="flex min-w-0 flex-1 flex-wrap items-center gap-2">
            {CATEGORY_GROUPS.map(c => <button key={c.label} type="button" onClick={() => chooseCategory(c.keys[0])} aria-pressed={group === c}
              className={`rounded-full border px-3 py-1.5 text-xs font-semibold transition-colors ${group === c ? 'border-accent bg-accent-soft text-accent' : 'border-border bg-surface-2 text-fg-secondary hover:border-accent hover:text-accent'}`}>
              {c.label}
            </button>)}
          </nav>

        </div>


        {reading ? (
          <div className="grid grid-cols-1 lg:grid-cols-2 items-stretch">
            <aside className="min-w-0 border-b lg:border-b-0 lg:border-r border-border p-3">
              <div className="mb-2 flex items-center justify-between gap-3">
                <p className="text-sm font-semibold text-fg-primary">{category === 'blogs' ? 'Blogs' : 'Interview experiences'}</p>
                {coverageBar}
              </div>
              <ul className="max-h-[420px] overflow-y-auto space-y-0.5">
                {orderedExperiences.map(item => <li key={item.url}>
                  <button type="button" onClick={() => setSelectedId(item.url)} aria-current={currentExperience?.url === item.url ? 'true' : undefined}
                    className={`w-full flex items-center gap-2 rounded-md px-2 py-1.5 text-left text-xs leading-relaxed ${currentExperience?.url === item.url ? 'bg-accent-soft text-accent' : 'text-fg-primary hover:bg-surface-2'}`}>
                    {completedExperiences.has(item.url) && <Check size={13} className="text-good shrink-0" />}
                    <span className="flex-1">{item.title}</span>
                  </button>
                </li>)}
              </ul>
            </aside>
            <section className="min-w-0 bg-surface-2/30 p-2 sm:p-3 space-y-3">
              {currentExperience && <>
                <h2 className="text-base font-semibold text-fg-primary leading-snug">
                  <a href={currentExperience.url} target="_blank" rel="noopener noreferrer" className="hover:text-accent hover:underline">
                    {currentExperience.title} <ExternalLink size={14} className="inline text-fg-tertiary" aria-label="Opens in a new tab" />
                  </a>
                </h2>
                <div className="flex flex-wrap gap-2">
                  <a href={currentExperience.url} target="_blank" rel="noopener noreferrer" className={`${modalSaveButtonClass} inline-flex items-center gap-1.5`}>
                    {category === 'blogs' ? 'Read blog' : 'Read interview experience'} <ExternalLink size={13} />
                  </a>
                  <button type="button" onClick={() => {
                    const done = completedExperiences.has(currentExperience.url)
                    const update = done ? onExperienceUndone : onExperienceDone
                    update(currentExperience.url)
                    startTransition(guard(async () => {
                      try { await setInterviewExperienceDone(currentExperience.url, !done) }
                      catch (error) { (done ? onExperienceDone : onExperienceUndone)(currentExperience.url); throw error }
                    }))
                  }} className={modalCancelButtonClass}>{completedExperiences.has(currentExperience.url) ? 'Mark undone' : 'Mark done'}</button>
                </div>
              </>}
            </section>
          </div>
        ) : !current ? <p className="p-5 text-sm text-fg-secondary">No questions in this category.</p> : (
          <div className="grid grid-cols-1 lg:grid-cols-2 items-stretch">
            <aside className="min-w-0 border-b lg:border-b-0 lg:border-r border-border p-2 sm:p-3">
              <div className="mb-2 flex items-center justify-between gap-3">
                <p className="text-sm font-semibold text-fg-primary">Questions</p>
                {coverageBar}
              </div>
              <ul className="mt-2 max-h-[420px] overflow-y-auto space-y-0.5">
                {queue.map(item =>
                  <li key={item.id}><button type="button" onClick={() => select(item.id)} aria-current={current.id === item.id ? 'true' : undefined}
                    className={`w-full flex items-center gap-2 rounded-md px-2 py-1.5 text-left text-xs leading-relaxed ${current.id === item.id ? 'bg-accent-soft text-accent' : 'text-fg-primary hover:bg-surface-2'}`}>
                    {item.last_seen_at && <Check size={13} className="text-good shrink-0" />}
                    <span className="flex-1">{item.title}</span><DifficultyChip difficulty={item.difficulty} />
                  </button></li>)}
              </ul>
            </aside>
            <section className="min-w-0 border-t lg:border-t-0 border-border bg-surface-2/30 p-2 sm:p-3 space-y-2" aria-label="Answer editor">
            <article className="min-w-0 space-y-2">
              <div className="flex flex-wrap items-center gap-2 text-xs">
                <DifficultyChip difficulty={current.difficulty} />
                {group.keys.length > 1 && <span className="rounded-full bg-surface-2 px-2 py-1 text-[11px] text-fg-secondary">{BANK_CATEGORIES.find(c => c.key === questionCategory)?.label ?? questionCategory}</span>}
                {current.last_seen_at && <span className="text-fg-secondary">Attempted{current.last_rating !== null ? ` · ${current.last_rating}/10` : ''}</span>}
                {current.topics.map(topic => <span key={topic} className="rounded-full bg-surface-2 px-2 py-1 text-[11px] text-fg-secondary">{topic}</span>)}
              </div>
              <h2 className="text-base font-semibold tracking-tight text-fg-primary leading-snug">
                {current.url ? <a href={current.url} target="_blank" rel="noopener noreferrer" className="inline-flex items-baseline gap-1.5 hover:text-accent hover:underline">
                  {current.title}<ExternalLink size={14} className="shrink-0 text-fg-tertiary" aria-label="Opens in a new tab" />
                </a> : current.title}
              </h2>
              {!!currentSources.length && <p className="text-xs text-fg-secondary">{currentSources.slice(0, 3).map(source => source.company).join(' · ')}</p>}
              {current.body && <CodeBlock code={current.body} />}
              {!current.url && current.answer_hints && <div>
                <button type="button" onClick={toggleHints} disabled={!showHints && !reviewable} className="text-xs font-medium text-accent disabled:opacity-40">
                  {showHints ? 'Hide' : 'Show'} expected areas
                </button>
                {showHints && <p className="mt-1 text-sm text-fg-secondary">{current.answer_hints}</p>}
              </div>}
            </article>
              <textarea aria-label={editorLabel} value={answer} onChange={e => setAnswer(e.target.value)} spellCheck={!codeAnswer}
                onKeyDown={e => {
                  if (!codeAnswer || e.key !== 'Tab' || e.shiftKey) return
                  e.preventDefault()
                  const el = e.currentTarget, start = el.selectionStart, end = el.selectionEnd
                  setAnswer(answer.slice(0, start) + '  ' + answer.slice(end))
                  requestAnimationFrame(() => { el.selectionStart = el.selectionEnd = start + 2 })
                }}
                placeholder={codeAnswer ? '// Paste your solution or write your approach here…' : PLACEHOLDER[questionCategory] ?? (verbal ? VERBAL_PLACEHOLDER[questionCategory] : null) ?? 'Explain your approach, trade-offs and edge cases…'}
                className={`w-full min-h-[260px] resize-y rounded-lg border border-border bg-surface-1 px-3 py-3 text-[13px] leading-relaxed text-fg-primary outline-none focus:border-accent ${codeAnswer ? 'font-mono' : ''}`} />
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="inline-flex items-center gap-2">
                  <MicButton key={current.id} onText={text => { setAnswer(appendText(answer, text)); setSpokenIds(prev => new Set(prev).add(current.id)) }} />
                  <span className="text-xs text-fg-tertiary">{answer.trim().split(/\s+/).filter(Boolean).length} words</span>
                </span>
                <span className="flex items-center gap-2">
                  {needsReview || reviewing ? <button type="button" onClick={getFeedback} disabled={reviewing} className={`${modalSaveButtonClass} inline-flex items-center gap-1.5`}><Sparkles size={14} /> {reviewing ? 'Reviewing…' : 'Review answer'}</button>
                    : answer.trim() ? <button type="button" onClick={next} disabled={savingDaily} className={modalSaveButtonClass}>Save &amp; next <ChevronRight size={14} className="inline" /></button>
                    : <button type="button" onClick={skip} className={modalCancelButtonClass}>Skip <ChevronRight size={14} className="inline" /></button>}
                </span>
              </div>
              {reviewRequest && <div className={reviewRequest.questionId === current.id ? '' : 'hidden'}><ReviewStream request={reviewRequest} onDone={reviewDone} /></div>}
              {currentFeedback && !reviewing && <AnswerReview card={currentFeedback.card} text={currentFeedback.text} rating={currentFeedback.rating} stale={stale} question={current.title} />}
              {currentFeedback?.failed && reviewable && <button onClick={getFeedback} className="text-xs text-accent">Retry review</button>}
              {stale && reviewable && <button onClick={getFeedback} disabled={reviewing} className="text-xs text-accent">Re-review edited answer</button>}

            </section>
          </div>
        )}
      </section>
    </div>
  )
}
