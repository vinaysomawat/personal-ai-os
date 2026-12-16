'use client'

import { useEffect, useState, useTransition } from 'react'
import { ArrowRight, BrainCircuit, Clock3, Sparkles, Timer } from 'lucide-react'
import Card from '@/components/Card'
import MicButton, { appendText } from '@/components/MicButton'
import ConfirmDialog from '@/components/ConfirmDialog'
import { modalCancelButtonClass, modalSaveButtonClass } from '@/components/Modal'
import { toPrepDateStr } from '@/lib/date'
import { checkMockPrimaryAnswers, createMockFollowUp, saveMockRound } from '../actions'
import { MOCK_FORMATS, buildMockRound, formatOf, type InterviewMockFormat, type MockFormat, type MockItem, type MockPrimaryCheck, type MockRound } from '../mock'
import { MockCalendar, RoundDetail, mmss } from './MockHistory'
import { CodeBlock } from './AnswerReview'
import type { BankQuestion, PrepSession } from '../types'
import { guard } from '@/lib/guard'

interface Running {
  phase: 'running' | 'primary-review' | 'follow-up-list' | 'follow-ups' | 'review'
  format: MockFormat
  items: MockItem[]
  idx: number
  primaryCount: number
  primaryChecks?: MockPrimaryCheck[]
  followUpSources?: number[]
  followUpStatus?: ('pending' | 'done' | 'skipped')[]
  qStartedAt: number
  savedId?: string
}

const STORAGE_KEY = 'prep-mock-round-v1'
const load = (): Running | null => {
  try {
    const value = localStorage.getItem(STORAGE_KEY)
    if (!value) return null
    const saved = JSON.parse(value) as Running
    if (saved.primaryCount === undefined) saved.primaryCount = saved.items.findIndex(item => item.follow_up) < 0 ? saved.items.length : saved.items.findIndex(item => item.follow_up)
    return saved
  } catch { return null }
}
const store = (round: Running | null) => { try { if (round) localStorage.setItem(STORAGE_KEY, JSON.stringify(round)); else localStorage.removeItem(STORAGE_KEY) } catch { /* private mode */ } }

export function MockTab({ bank, rounds, today, format: formatParam, onFormatChange, onSaved, onRoundUpdated }: {
  bank: BankQuestion[]
  readiness: unknown[]
  rounds: MockRound[]
  today: string
  format: string | null
  onFormatChange: (format: MockFormat) => void
  onSaved: (round: MockRound, session: PrepSession | null, answers: MockItem[]) => void
  onRoundUpdated: (round: MockRound) => void
}) {
  const format: InterviewMockFormat = MOCK_FORMATS.some(option => option.key === formatParam)
    ? formatParam as InterviewMockFormat : 'technical-interview'
  const [run, setRunState] = useState<Running | null>(null)
  const [now, setNow] = useState(() => Date.now())
  const [empty, setEmpty] = useState(false)
  const [confirmQuit, setConfirmQuit] = useState(false)
  const [saveError, setSaveError] = useState<string | null>(null)
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const [generatingFollowUp, setGeneratingFollowUp] = useState(false)
  const [followUpError, setFollowUpError] = useState<string | null>(null)
  const [checkingPrimary, setCheckingPrimary] = useState(false)
  const [primaryCheckError, setPrimaryCheckError] = useState<string | null>(null)
  const [saving, startSave] = useTransition()
  const setRun = (value: Running | null) => { setRunState(value); store(value) }

  useEffect(() => { const saved = load(); if (saved) setRunState(saved) }, [])
  useEffect(() => {
    if (run?.phase !== 'running' && run?.phase !== 'follow-ups') return
    const timer = setInterval(() => setNow(Date.now()), 1000)
    return () => clearInterval(timer)
  }, [run?.phase])

  const selectedFormat = MOCK_FORMATS.find(option => option.key === format)!
  const roundCategories = format === 'machine-coding' ? ['ui-coding', 'system-design']
    : format === 'hiring-manager' ? ['behavioral', 'resume']
      : ['quiz', 'javascript-functions', 'algorithm', 'angular', 'code-review', 'architecture', 'ai-engineering', 'ai-native']
  const canStart = format === 'machine-coding'
    ? roundCategories.every(category => bank.some(question => question.category === category))
    : bank.some(question => roundCategories.includes(question.category))

  const start = (requestedFormat: InterviewMockFormat = format) => {
    const items = buildMockRound(requestedFormat, bank, {
      today, weakTopics: [], roundsSoFar: rounds.length,
    })
    if (!items.length) { setEmpty(true); return }
    setEmpty(false)
    setSaveError(null)
    setFollowUpError(null)
    setPrimaryCheckError(null)
    setNow(Date.now())
    setRun({ phase: 'running', format: requestedFormat, items, idx: 0, primaryCount: items.length, qStartedAt: Date.now() })
  }

  const checkPrimary = async (roundState: Running) => {
    setCheckingPrimary(true)
    setPrimaryCheckError(null)
    try {
      const primaryChecks = await checkMockPrimaryAnswers(roundState.format as InterviewMockFormat, roundState.items.slice(0, roundState.primaryCount))
      setRun({ ...roundState, phase: 'primary-review', primaryChecks })
    } catch (error) {
      setRun({ ...roundState, phase: 'primary-review' })
      setPrimaryCheckError(error instanceof Error ? error.message : 'Could not check answer correctness.')
    } finally {
      setCheckingPrimary(false)
    }
  }

  const beginFollowUps = async (roundState: Running) => {
    setGeneratingFollowUp(true)
    setFollowUpError(null)
    const followUps: MockItem[] = []
    const followUpSources: number[] = []
    for (const [primaryIndex, item] of roundState.items.slice(0, roundState.primaryCount).entries()) {
      if (item.skipped || !item.answer.trim()) continue
      try {
        const prompt = await createMockFollowUp(item.focus_topic ?? 'Frontend engineering', item.prompt, item.answer, item.source_company ?? '', item.source_round ?? '')
        followUps.push({
          question_id: null, category: item.category, competency: null, focus_topic: item.focus_topic,
          follow_up: true, prompt, url: null, hints: null, budget_seconds: 3 * 60, seconds: 0, answer: '', skipped: false,
          source_company: item.source_company, source_report_date: item.source_report_date,
          source_interview_date: item.source_interview_date, source_round: item.source_round,
          source_report_id: item.source_report_id,
        })
        followUpSources.push(primaryIndex)
      } catch {
        setFollowUpError('Some follow-ups could not be prepared. You can continue with the ones that are ready.')
      }
    }
    setGeneratingFollowUp(false)
    const nextRun: Running = {
      ...roundState,
      items: [...roundState.items.slice(0, roundState.primaryCount), ...followUps],
      idx: roundState.primaryCount,
      phase: followUps.length ? 'follow-up-list' : 'review',
      followUpSources,
      followUpStatus: followUps.map(() => 'pending'),
      qStartedAt: Date.now(),
    }
    setRun(nextRun)
    if (!followUps.length) save(nextRun)
  }

  const save = (roundState: Running) => {
    setSaveError(null)
    startSave(guard(async () => {
      try {
        const { round, session } = await saveMockRound(roundState.format, roundState.items, roundState.items.reduce((sum, item) => sum + item.seconds, 0))
        setSelectedId(round.id)
        onSaved(round, session, roundState.items)
        setRun({ ...roundState, savedId: round.id })
      } catch (error) {
        setSaveError(error instanceof Error ? error.message : 'Could not save the round')
      }
    }))
  }

  const finishRound = (roundState: Running) => {
    const status = roundState.followUpStatus ?? []
    const items = roundState.items.map((item, index) => {
      if (!item.follow_up) return item
      const followUpIndex = index - roundState.primaryCount
      return status[followUpIndex] === 'pending' ? { ...item, skipped: true } : item
    })
    const finished: Running = { ...roundState, items, phase: 'review' }
    setRun(finished)
    save(finished)
  }

  if (run?.phase === 'running' || run?.phase === 'follow-ups') {
    const item = run.items[run.idx]
    const spent = item.seconds + Math.max(0, Math.round((now - run.qStartedAt) / 1000))
    const left = item.budget_seconds - spent
    const isLast = run.idx === run.items.length - 1
    const isFirstPass = run.phase === 'running' && run.idx < run.primaryCount
    const setAnswer = (answer: string) => setRun({ ...run, items: run.items.map((current, index) => index === run.idx ? { ...current, answer } : current) })
    const next = async (skipped: boolean) => {
      if (isFirstPass) {
        const items = run.items.map((current, index) => index === run.idx ? { ...current, seconds: spent, skipped } : current)
        const nextIndex = run.idx + 1
        if (nextIndex < run.primaryCount) {
          setRun({ ...run, items, idx: nextIndex, qStartedAt: Date.now() })
        } else {
          const primaryRound: Running = { ...run, items, phase: 'primary-review' }
          setRun(primaryRound)
          await checkPrimary(primaryRound)
        }
        return
      }
      if (run.phase === 'follow-ups') {
        const followUpIndex = run.idx - run.primaryCount
        const items = run.items.map((current, index) => index === run.idx ? { ...current, seconds: spent, skipped } : current)
        const followUpStatus = [...(run.followUpStatus ?? [])]
        followUpStatus[followUpIndex] = skipped ? 'skipped' : 'done'
        setRun({ ...run, items, followUpStatus, phase: 'follow-up-list', qStartedAt: Date.now() })
        return
      }
      const askFollowUp = !item.follow_up && !skipped && !!item.answer.trim()
      setGeneratingFollowUp(askFollowUp)
      let followUp: MockItem | null = null
      if (askFollowUp) {
        try {
          const prompt = await createMockFollowUp(item.focus_topic ?? 'Frontend engineering', item.prompt, item.answer, item.source_company ?? '', item.source_round ?? '')
          followUp = {
            question_id: null, category: item.category, competency: null, focus_topic: item.focus_topic,
            follow_up: true, prompt, url: null, hints: null, budget_seconds: 3 * 60, seconds: 0, answer: '', skipped: false,
            source_company: item.source_company, source_report_date: item.source_report_date,
            source_interview_date: item.source_interview_date, source_round: item.source_round,
            source_report_id: item.source_report_id,
          }
        } catch {
          setFollowUpError('Could not prepare a follow-up this time; continuing with the simulation.')
        }
      }
      setGeneratingFollowUp(false)
      const items = run.items.map((current, index) => index === run.idx ? { ...current, seconds: spent, skipped } : current)
      if (followUp) items.splice(run.idx + 1, 0, followUp)
      const nextIndex = run.idx + 1
      if (nextIndex < items.length) { setRun({ ...run, items, idx: nextIndex, phase: run.phase, qStartedAt: Date.now() }); return }
      const finished: Running = { ...run, items, phase: 'review' }
      setRun(finished)
      save(finished)
    }
    const words = item.answer.trim().split(/\s+/).filter(Boolean).length
    const progressText = isFirstPass
      ? `First pass · question ${run.idx + 1} of ${run.primaryCount}`
      : run.phase === 'follow-ups'
        ? `Follow-up for question ${(run.followUpSources?.[run.idx - run.primaryCount] ?? run.idx - run.primaryCount) + 1}`
        : `Prompt ${run.idx + 1} of ${run.items.length} · answer, then handle the interviewer follow-up`

    return (
      <Card>
        <div className="rounded-[14px] bg-gradient-to-br from-accent-soft via-surface-2 to-surface-2 border border-accent/20 p-4 sm:p-6">
          <div className="flex items-start justify-between gap-3">
            <div>
              <p className="inline-flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-[1px] text-accent"><BrainCircuit size={13} /> {formatOf(run.format).label}</p>
              <h2 className="mt-1 text-[19px] sm:text-[22px] font-bold text-fg-primary">Interview simulation</h2>
              <p className="mt-1 text-[12px] text-fg-secondary">{progressText}</p>
            </div>
            <button onClick={() => setConfirmQuit(true)} disabled={generatingFollowUp || checkingPrimary} className="text-[11.5px] text-fg-tertiary hover:text-risk disabled:opacity-40">Quit</button>
          </div>
          <div className="flex gap-1.5 mt-4">{run.items.map((_, index) => <div key={index} className={`h-[5px] flex-1 rounded-full ${index < run.idx ? 'bg-good' : index === run.idx ? 'bg-accent' : 'bg-border'}`} />)}</div>
        </div>

        <div className="flex items-start justify-between gap-3 mt-5">
          <div className="min-w-0">
            {item.source_company && <p className="text-[10.5px] font-bold uppercase tracking-[0.4px] text-fg-tertiary mb-1">{item.source_company}{item.source_round ? ` · ${item.source_round.replace(/^Round\s*\d+\s*:\s*/i, '')}` : ''} · interview date {item.source_interview_date ?? 'not stated'}</p>}
            <p className="text-[15px] font-semibold text-fg-primary leading-snug">{item.prompt}</p>
          </div>
          <div className={`shrink-0 text-right tabular-nums ${left < 0 ? 'text-risk' : left < 60 ? 'text-warn' : 'text-fg-primary'}`}>
            <p className="text-[20px] font-bold leading-none inline-flex items-center gap-1"><Timer size={15} />{mmss(left)}</p>
            <p className="text-[10.5px] text-fg-tertiary mt-1">{left < 0 ? 'over time' : `of ${mmss(item.budget_seconds)}`}</p>
          </div>
        </div>
        {followUpError && <p className="text-[11px] text-warn mt-2">{followUpError}</p>}
        {run.format === 'machine-coding' && item.hints && <p className="mt-2 text-[12px] text-fg-secondary"><span className="font-semibold text-fg-primary">Expected areas: </span>{item.hints}</p>}
        {item.body && <CodeBlock code={item.body} />}
        <textarea value={item.answer} onChange={event => setAnswer(event.target.value)} rows={run.format === 'machine-coding' ? 12 : 7} autoFocus
          placeholder={run.format === 'machine-coding'
            ? 'Build it in your editor, then explain structure, state, accessibility, edge cases and trade-offs.'
            : run.format === 'technical-interview'
              ? 'Think aloud: clarify inputs, explain the approach, prove correctness, then cover edge cases and complexity.'
              : 'Answer as you would in the interview. Use a specific example, explain your decisions, then discuss trade-offs and what you would improve.'}
          className="mt-3 w-full bg-surface-2 border border-surface-3 rounded-[8px] px-3 py-2 text-[13px] text-fg-primary outline-none focus:border-accent resize-y" />
        <div className="flex items-center justify-between gap-2 mt-3 pt-3 border-t border-surface-3">
          <span className="inline-flex items-center gap-2 min-w-0">
            <MicButton key={run.idx} onText={text => setAnswer(appendText(item.answer, text))} />
            <span className="text-[11px] text-fg-tertiary tabular-nums truncate">{words} words · AI reviews every typed or dictated answer at the end</span>
          </span>
          <div className="flex gap-2">
            {!isFirstPass && <button onClick={() => next(true)} disabled={generatingFollowUp} className={`${modalCancelButtonClass} !py-[7px]`}>Skip</button>}
            <button onClick={() => next(false)} disabled={!item.answer.trim() || generatingFollowUp || checkingPrimary} className={`${modalSaveButtonClass} !py-[7px]`}>
              {checkingPrimary ? 'Checking answers…' : generatingFollowUp ? 'Preparing follow-up…' : isFirstPass ? (run.idx + 1 === run.primaryCount ? 'Check answers →' : 'Next question →') : run.phase === 'follow-ups' ? 'Done' : item.follow_up ? (isLast ? 'Finish' : 'Next follow-up →') : 'Ask follow-up →'}
            </button>
          </div>
        </div>
        {confirmQuit && <ConfirmDialog title="Quit this simulation?" description="Your answers so far won't be saved." confirmLabel="Quit" onCancel={() => setConfirmQuit(false)} onConfirm={() => { setConfirmQuit(false); setRun(null) }} />}
      </Card>
    )
  }

  if (run?.phase === 'follow-up-list') {
    const followUps = run.items.slice(run.primaryCount)
    const statuses = run.followUpStatus ?? []
    return (
      <Card title="Choose a follow-up" action={<span className="text-[11px] text-fg-tertiary">{statuses.filter(status => status === 'done').length}/{followUps.length} answered</span>}>
        <p className="text-[12px] text-fg-secondary mb-3">Each follow-up is tied to its original question. Answer them in any order, or finish now to bypass the remaining ones.</p>
        <ol className="space-y-2">
          {followUps.map((followUp, index) => {
            const sourceIndex = run.followUpSources?.[index] ?? index
            const sourceQuestion = run.items[sourceIndex]
            const status = statuses[index] ?? 'pending'
            return <li key={`${sourceQuestion?.question_id ?? sourceQuestion?.prompt ?? index}-${index}`} className="rounded-[9px] border border-border p-3">
              <p className="text-[10.5px] font-semibold uppercase tracking-wide text-fg-tertiary">Question {sourceIndex + 1}</p>
              <p className="text-[12px] font-medium text-fg-primary mt-1">{sourceQuestion?.prompt}</p>
              <p className="text-[11.5px] text-fg-secondary mt-2">Follow-up: {followUp.prompt}</p>
              <div className="flex items-center justify-between gap-2 mt-2">
                <span className={`text-[10.5px] font-semibold ${status === 'done' ? 'text-good' : status === 'skipped' ? 'text-fg-tertiary' : 'text-accent'}`}>
                  {status === 'done' ? 'Answered' : status === 'skipped' ? 'Skipped' : 'Ready'}
                </span>
                <button onClick={() => setRun({ ...run, idx: run.primaryCount + index, phase: 'follow-ups', qStartedAt: Date.now() })} className={`${status === 'pending' ? modalSaveButtonClass : modalCancelButtonClass} !py-[6px]`}>
                  {status === 'done' ? 'Review answer' : status === 'skipped' ? 'Try follow-up' : 'Answer follow-up'}
                </button>
              </div>
            </li>
          })}
        </ol>
        <div className="flex justify-end mt-3">
          <button onClick={() => finishRound(run)} disabled={saving} className={modalSaveButtonClass}>Done · finish round</button>
        </div>
      </Card>
    )
  }

  if (run?.phase === 'primary-review') {
    const statusLabel = (status: MockPrimaryCheck['correctness']) => status === 'partially_correct' ? 'Partially correct' : status === 'not_assessed' ? 'Not assessed' : status === 'correct' ? 'Correct' : 'Incorrect'
    const statusClass = (status: MockPrimaryCheck['correctness']) => status === 'correct' ? 'text-good bg-good-soft' : status === 'partially_correct' ? 'text-warn bg-warn-soft' : status === 'incorrect' ? 'text-risk bg-risk-soft' : 'text-fg-tertiary bg-surface-2'
    return (
      <Card title="First-pass answer check" action={<span className="text-[11px] text-fg-tertiary">{run.primaryCount} primary questions checked</span>}>
        <p className="text-[12px] text-fg-secondary mb-3">Review answer correctness and improvement points before the interviewer asks follow-ups.</p>
        {checkingPrimary && <p className="text-[12px] text-fg-secondary">Checking your answers…</p>}
        {primaryCheckError && <p className="text-[12px] text-risk mb-2">{primaryCheckError}</p>}
        {run.primaryChecks && <ol className="space-y-2">
          {run.items.slice(0, run.primaryCount).map((item, index) => {
            const check = run.primaryChecks?.[index]
            if (!check) return null
            return <li key={`${item.question_id ?? item.prompt}-${index}`} className="rounded-[9px] border border-border p-3">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <p className="text-[12.5px] font-semibold text-fg-primary flex-1">{index + 1}. {item.prompt}</p>
                <span className={`rounded-full px-2 py-0.5 text-[10.5px] font-semibold ${statusClass(check.correctness)}`}>{statusLabel(check.correctness)}</span>
              </div>
              <details className="mt-1 text-[11.5px] text-fg-secondary">
                <summary className="cursor-pointer text-fg-tertiary">Your answer</summary>
                <p className="whitespace-pre-wrap mt-1">{item.answer}</p>
              </details>
              <p className="text-[11.5px] text-fg-secondary mt-1">{check.feedback}</p>
              <p className="text-[11.5px] text-fg-secondary mt-1"><strong className="text-fg-primary">Improve: </strong>{check.improve}</p>
            </li>
          })}
        </ol>}
        <div className="flex justify-end gap-2 mt-3">
          {!run.primaryChecks && <button onClick={() => checkPrimary(run)} disabled={checkingPrimary} className={primaryCheckError ? modalCancelButtonClass : modalSaveButtonClass}>{checkingPrimary ? 'Checking…' : primaryCheckError ? 'Retry check' : 'Check answer correctness'}</button>}
          {run.primaryChecks && <>
            <button onClick={() => finishRound(run)} disabled={saving || generatingFollowUp || checkingPrimary} className={modalCancelButtonClass}>Done · skip follow-ups</button>
            <button onClick={() => beginFollowUps(run)} disabled={generatingFollowUp || checkingPrimary || saving} className={modalSaveButtonClass}>{generatingFollowUp ? 'Preparing follow-ups…' : 'Continue to follow-ups'}</button>
          </>}
        </div>
        {followUpError && <p className="text-[11px] text-warn mt-2">{followUpError}</p>}
      </Card>
    )
  }

  if (run?.phase === 'review') {
    const saved = rounds.find(round => round.id === run.savedId)
    const reviewRound: MockRound = saved ?? { id: '', format: run.format, items: run.items, duration_seconds: run.items.reduce((sum, item) => sum + item.seconds, 0), created_at: new Date().toISOString(), review: null }
    return (
      <div className="space-y-2">
        {saveError && <p className="text-[12px] text-risk">{saveError} — <button onClick={() => save(run)} className="underline">retry</button></p>}
        <RoundDetail round={reviewRound} answers={run.items.map(item => item.answer)} saving={saving} onReviewed={onRoundUpdated}
          action={<button onClick={() => setRun(null)} disabled={saving || (!run.savedId && !saveError)} className={modalSaveButtonClass}>Done</button>} />
      </div>
    )
  }

  const selectedRound = rounds.find(round => round.id === selectedId) ?? null
  const lastByType = rounds.find(round => round.format === format)
  return (
    <div className="space-y-[var(--grid-gap)]">
      <div className="grid grid-cols-1 lg:grid-cols-[1fr_340px] gap-[var(--grid-gap)] items-start">
        <Card>
          <div className="rounded-[14px] bg-gradient-to-br from-accent-soft via-surface-2 to-surface-2 border border-accent/20 p-4 sm:p-5">
            <div className="flex items-center gap-2 text-accent"><Sparkles size={16} /><span className="text-[10px] font-bold uppercase tracking-[1px]">Interview simulation</span></div>
            <h2 className="mt-2 text-[20px] font-bold text-fg-primary">Practise the round, not a category list.</h2>
            <p className="text-[12.5px] text-fg-secondary mt-1 max-w-xl">Answer every question in the round first. AI checks each answer before interviewer follow-ups, then reviews the full round.</p>
            {lastByType?.review?.score != null && <p className="mt-2 text-[11.5px] text-fg-secondary">Last {selectedFormat.label.toLowerCase()}: <strong className="text-fg-primary">{lastByType.review.score}/10</strong> · {toPrepDateStr(lastByType.created_at)}</p>}
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 mt-4">
            {MOCK_FORMATS.map(option => {
              const last = rounds.find(round => round.format === option.key)
              return <button key={option.key} onClick={() => { onFormatChange(option.key); setEmpty(false) }} aria-pressed={format === option.key}
                className={`text-left rounded-[10px] border px-3 py-2.5 transition-colors ${format === option.key ? 'bg-accent-soft border-accent' : 'border-border-strong hover:bg-surface-2'}`}>
                <p className="text-[12.5px] font-semibold text-fg-primary">{option.label}</p>
                <p className="text-[11px] text-fg-secondary mt-0.5">{option.detail}</p>
                <p className="inline-flex items-center gap-1 text-[10.5px] text-fg-tertiary mt-1"><Clock3 size={11} /> about {option.minutes} min{last?.review?.score != null ? ` · last ${last.review.score}/10` : ''}</p>
              </button>
            })}
          </div>

          <div className="flex flex-col sm:flex-row gap-2 mt-3">
            <button onClick={() => start()} className={`${modalSaveButtonClass} shrink-0`} disabled={!canStart}>
              Start {selectedFormat.label.toLowerCase()} <ArrowRight size={14} className="inline ml-1" />
            </button>
          </div>
          {empty && <p className="text-[12px] text-warn mt-2">{format === 'machine-coding' ? 'Add at least one UI Coding and one System Design question to the Question Bank before starting this round.' : 'No questions are available for this round yet.'}</p>}
          <p className="text-[10.5px] text-fg-tertiary mt-2">Questions are grouped by round type; each answer gets an AI rating and improvement notes.</p>
        </Card>
        <MockCalendar rounds={rounds} selectedId={selectedId} onSelect={id => setSelectedId(selectedId === id ? null : id)} />
      </div>
      {selectedRound && <RoundDetail round={selectedRound} onReviewed={onRoundUpdated}
        action={<button onClick={() => setSelectedId(null)} className={modalCancelButtonClass}>Close</button>} />}
    </div>
  )
}
