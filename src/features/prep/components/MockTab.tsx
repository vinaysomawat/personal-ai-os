'use client'

import { useEffect, useMemo, useState, useTransition } from 'react'
import { ArrowRight, BrainCircuit, Clock3, Sparkles, Timer } from 'lucide-react'
import Card from '@/components/Card'
import MicButton, { appendText } from '@/components/MicButton'
import ConfirmDialog from '@/components/ConfirmDialog'
import { modalCancelButtonClass, modalSaveButtonClass } from '@/components/Modal'
import { toPrepDateStr } from '@/lib/date'
import { createMockFollowUp, saveMockRound } from '../actions'
import { MOCK_FORMATS, buildMockRound, formatOf, interviewReportOptions, type InterviewMockFormat, type MockFormat, type MockItem, type MockRound } from '../mock'
import { MockCalendar, RoundDetail, mmss } from './MockHistory'
import { CodeBlock } from './AnswerReview'
import type { BankQuestion, PrepSession } from '../types'
import { guard } from '@/lib/guard'

interface Running {
  phase: 'running' | 'review'
  format: MockFormat
  items: MockItem[]
  idx: number
  qStartedAt: number
  savedId?: string
}

const STORAGE_KEY = 'prep-mock-round-v1'
const load = (): Running | null => { try { const value = localStorage.getItem(STORAGE_KEY); return value ? JSON.parse(value) as Running : null } catch { return null } }
const store = (round: Running | null) => { try { if (round) localStorage.setItem(STORAGE_KEY, JSON.stringify(round)); else localStorage.removeItem(STORAGE_KEY) } catch { /* private mode */ } }

export function MockTab({ bank, rounds, today, format: formatParam, onFormatChange, onSaved, onRoundUpdated }: {
  bank: BankQuestion[]
  readiness: unknown[]
  covered: Set<string>
  rounds: MockRound[]
  today: string
  format: string | null
  onFormatChange: (format: MockFormat) => void
  onSaved: (round: MockRound, session: PrepSession | null) => void
  onRoundUpdated: (round: MockRound) => void
}) {
  const format: InterviewMockFormat = MOCK_FORMATS.some(option => option.key === formatParam)
    ? formatParam as InterviewMockFormat : 'experience-mix'
  const [run, setRunState] = useState<Running | null>(null)
  const [now, setNow] = useState(() => Date.now())
  const [empty, setEmpty] = useState(false)
  const [confirmQuit, setConfirmQuit] = useState(false)
  const [saveError, setSaveError] = useState<string | null>(null)
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const [selectedReportId, setSelectedReportId] = useState('')
  const [generatingFollowUp, setGeneratingFollowUp] = useState(false)
  const [followUpError, setFollowUpError] = useState<string | null>(null)
  const [saving, startSave] = useTransition()
  const setRun = (value: Running | null) => { setRunState(value); store(value) }

  useEffect(() => { const saved = load(); if (saved) setRunState(saved) }, [])
  useEffect(() => {
    if (run?.phase !== 'running') return
    const timer = setInterval(() => setNow(Date.now()), 1000)
    return () => clearInterval(timer)
  }, [run?.phase])

  const reports = useMemo(() => interviewReportOptions(bank), [bank])
  const selectedReport = reports.find(report => report.id === selectedReportId) ?? null
  const selectedFormat = MOCK_FORMATS.find(option => option.key === format)!

  const start = (requestedFormat: InterviewMockFormat = format) => {
    const items = buildMockRound(requestedFormat, bank, {
      today, weakTopics: [], competencyOrder: [], roundsSoFar: rounds.length,
      ...(selectedReport ? { reportId: selectedReport.id } : {}),
    })
    if (!items.length) { setEmpty(true); return }
    setEmpty(false)
    setSaveError(null)
    setFollowUpError(null)
    setNow(Date.now())
    setRun({ phase: 'running', format: requestedFormat, items, idx: 0, qStartedAt: Date.now() })
  }

  const save = (roundState: Running) => {
    setSaveError(null)
    startSave(guard(async () => {
      try {
        const { round, session } = await saveMockRound(roundState.format, roundState.items, roundState.items.reduce((sum, item) => sum + item.seconds, 0))
        setSelectedId(round.id)
        onSaved(round, session)
        setRun({ ...roundState, savedId: round.id })
      } catch (error) {
        setSaveError(error instanceof Error ? error.message : 'Could not save the round')
      }
    }))
  }

  if (run?.phase === 'running') {
    const item = run.items[run.idx]
    const spent = item.seconds + Math.max(0, Math.round((now - run.qStartedAt) / 1000))
    const left = item.budget_seconds - spent
    const isLast = run.idx === run.items.length - 1
    const setAnswer = (answer: string) => setRun({ ...run, items: run.items.map((current, index) => index === run.idx ? { ...current, answer } : current) })
    const next = async (skipped: boolean) => {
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
      if (nextIndex < items.length) { setRun({ ...run, items, idx: nextIndex, qStartedAt: Date.now() }); return }
      const finished: Running = { ...run, items, phase: 'review' }
      setRun(finished)
      save(finished)
    }
    const words = item.answer.trim().split(/\s+/).filter(Boolean).length

    return (
      <Card>
        <div className="rounded-[14px] bg-gradient-to-br from-accent-soft via-surface-2 to-surface-2 border border-accent/20 p-4 sm:p-6">
          <div className="flex items-start justify-between gap-3">
            <div>
              <p className="inline-flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-[1px] text-accent"><BrainCircuit size={13} /> {formatOf(run.format).label}</p>
              <h2 className="mt-1 text-[19px] sm:text-[22px] font-bold text-fg-primary">Interview simulation</h2>
              <p className="mt-1 text-[12px] text-fg-secondary">Prompt {run.idx + 1} of {run.items.length} · answer, then handle the interviewer follow-up</p>
            </div>
            <button onClick={() => setConfirmQuit(true)} disabled={generatingFollowUp} className="text-[11.5px] text-fg-tertiary hover:text-risk disabled:opacity-40">Quit</button>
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
            : run.format === 'js-dsa'
              ? 'Think aloud: clarify inputs, explain the approach, prove correctness, then cover edge cases and complexity.'
              : 'Answer as you would in the interview. Use a specific example, explain your decisions, then discuss trade-offs and what you would improve.'}
          className="mt-3 w-full bg-surface-2 border border-surface-3 rounded-[8px] px-3 py-2 text-[13px] text-fg-primary outline-none focus:border-accent resize-y" />
        <div className="flex items-center justify-between gap-2 mt-3 pt-3 border-t border-surface-3">
          <span className="inline-flex items-center gap-2 min-w-0">
            <MicButton key={run.idx} onText={text => setAnswer(appendText(item.answer, text))} />
            <span className="text-[11px] text-fg-tertiary tabular-nums truncate">{words} words · AI reviews every typed or dictated answer at the end</span>
          </span>
          <div className="flex gap-2">
            <button onClick={() => next(true)} disabled={generatingFollowUp} className={`${modalCancelButtonClass} !py-[7px]`}>Skip</button>
            <button onClick={() => next(false)} disabled={!item.answer.trim() || generatingFollowUp} className={`${modalSaveButtonClass} !py-[7px]`}>
              {generatingFollowUp ? 'Preparing follow-up…' : item.follow_up ? (isLast ? 'Finish' : 'Next →') : 'Ask follow-up →'}
            </button>
          </div>
        </div>
        {confirmQuit && <ConfirmDialog title="Quit this simulation?" description="Your answers so far won't be saved." confirmLabel="Quit" onCancel={() => setConfirmQuit(false)} onConfirm={() => { setConfirmQuit(false); setRun(null) }} />}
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
            <p className="text-[12.5px] text-fg-secondary mt-1 max-w-xl">Questions come from your real interview experiences, stay in reported order, and get a specific AI follow-up before the answer review.</p>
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
            <select value={selectedReportId} onChange={event => setSelectedReportId(event.target.value)} aria-label="Choose company interview experience"
              className="min-w-0 flex-1 bg-surface-2 border border-surface-3 rounded-[8px] px-2.5 py-2 text-[12px] text-fg-primary outline-none">
              <option value="">Any company with this round type</option>
              {reports.map(report => <option key={report.id} value={report.id}>{report.company}{report.interviewDate ? ` · interviewed ${report.interviewDate}` : ''} · ${report.questions} questions</option>)}
            </select>
            <button onClick={() => start()} className={`${modalSaveButtonClass} shrink-0`} disabled={!reports.length}>
              Start {selectedFormat.label.toLowerCase()} <ArrowRight size={14} className="inline ml-1" />
            </button>
          </div>
          {empty && <p className="text-[12px] text-warn mt-2">No matching real interview questions yet. Choose another round type or company.</p>}
          <p className="text-[10.5px] text-fg-tertiary mt-2">{reports.length} company experiences · {reports.reduce((sum, report) => sum + report.questions, 0)} sourced questions · answers receive individual AI ratings and improvement notes</p>
        </Card>
        <MockCalendar rounds={rounds} selectedId={selectedId} onSelect={id => setSelectedId(selectedId === id ? null : id)} />
      </div>
      {selectedRound && <RoundDetail round={selectedRound} onReviewed={onRoundUpdated}
        action={<button onClick={() => setSelectedId(null)} className={modalCancelButtonClass}>Close</button>} />}
    </div>
  )
}
