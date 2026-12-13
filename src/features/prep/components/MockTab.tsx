'use client'

import { useEffect, useMemo, useState, useTransition } from 'react'
import { ArrowRight, BrainCircuit, Clock3, Sparkles, Timer } from 'lucide-react'
import Card from '@/components/Card'
import MicButton, { appendText } from '@/components/MicButton'
import ConfirmDialog from '@/components/ConfirmDialog'
import { modalCancelButtonClass, modalSaveButtonClass } from '@/components/Modal'
import { toPrepDateStr } from '@/lib/date'
import { createMockFollowUp, saveMockRound } from '../actions'
import { weakestAreas } from '../readiness'
import { MOCK_FORMATS, buildMockRound, formatMinutes, formatOf, type MockFormat, type MockItem, type MockRound } from '../mock'
import { MockCalendar, RoundDetail, categoryLabel, mmss } from './MockHistory'
import { CodeBlock } from './AnswerReview'
import { COMPETENCIES, READINESS_AREAS, type BankQuestion, type CompetencyKey, type PrepSession, type ReadinessCell } from '../types'
import { guard } from '@/lib/guard'

// Topics the fixed Frontend-screen slots already cover — the "weakest area"
// slot draws from the rest.
const FIXED_TOPICS = new Set(['JavaScript Fundamentals', 'Async & Promises', 'Array & Object Methods', 'React & State Management', 'Next.js', 'TypeScript'])


interface Running {
  // review = finished (saved, or saving); showing answers, key points and
  // the one-click AI review.
  phase: 'running' | 'review'
  format: MockFormat
  items: MockItem[]
  idx: number
  // When the current question was shown (ms) — survives a reload.
  qStartedAt: number
  savedId?: string
}

// An in-progress round is kept in localStorage so a reload mid-round
// doesn't lose it; it's a convenience only, the saved round is the record.
const STORAGE_KEY = 'prep-mock-round-v1'
const load = (): Running | null => { try { const v = localStorage.getItem(STORAGE_KEY); return v ? JSON.parse(v) as Running : null } catch { return null } }
const store = (r: Running | null) => { try { if (r) localStorage.setItem(STORAGE_KEY, JSON.stringify(r)); else localStorage.removeItem(STORAGE_KEY) } catch { /* private mode */ } }

export function MockTab({ bank, readiness, covered, rounds, today, format: formatParam, onFormatChange, onSaved, onRoundUpdated }: {
  bank: BankQuestion[]
  readiness: ReadinessCell[]
  covered: Set<string>
  rounds: MockRound[]
  today: string
  format: string | null
  onFormatChange: (f: MockFormat) => void
  onSaved: (round: MockRound, session: PrepSession | null) => void
  // A round gained its AI review.
  onRoundUpdated: (round: MockRound) => void
}) {
  const format: MockFormat = MOCK_FORMATS.some(f => f.key === formatParam) ? formatParam as MockFormat : 'focused'
  const [run, setRunState] = useState<Running | null>(null)
  const [now, setNow] = useState(() => Date.now())
  const [empty, setEmpty] = useState(false)
  const [confirmQuit, setConfirmQuit] = useState(false)
  const [saveError, setSaveError] = useState<string | null>(null)
  // The round open below the calendar.
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const [focusTopic, setFocusTopic] = useState('')
  const [showFullSimulations, setShowFullSimulations] = useState(false)
  const [generatingFollowUp, setGeneratingFollowUp] = useState(false)
  const [followUpError, setFollowUpError] = useState<string | null>(null)
  const [saving, startSave] = useTransition()

  const setRun = (r: Running | null) => { setRunState(r); store(r) }
  useEffect(() => { const saved = load(); if (saved) setRunState(saved) }, [])
  useEffect(() => {
    if (run?.phase !== 'running') return
    const t = setInterval(() => setNow(Date.now()), 1000)
    return () => clearInterval(t)
  }, [run?.phase])

  const weakTopics = useMemo(() => weakestAreas(readiness, READINESS_AREAS.length)
    .flatMap(c => READINESS_AREAS.find(a => a.key === c.key)?.codingTopics ?? [])
    .filter(t => !FIXED_TOPICS.has(t)).slice(0, 4), [readiness])

  const focusTracks = useMemo(() => {
    const counts = new Map<string, number>()
    for (const q of bank) {
      if (q.category === 'ai-engineering' || q.category === 'ai-native') continue
      for (const topic of q.topics) counts.set(topic, (counts.get(topic) ?? 0) + 1)
    }
    return [...counts].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).slice(0, 10).map(([topic]) => topic)
  }, [bank])

  const start = (requestedFormat?: MockFormat) => {
    const competencyOrder = [...COMPETENCIES.filter(c => !covered.has(c.key)), ...COMPETENCIES.filter(c => covered.has(c.key))].map(c => c.key as CompetencyKey)
    const chosenTopic = focusTopic || weakTopics[0] || focusTracks[0] || ''
    const activeFormat = requestedFormat ?? format
    const items = buildMockRound(activeFormat, bank, { today, weakTopics, focusTopic: chosenTopic, competencyOrder, roundsSoFar: rounds.length })
    if (items.length === 0) { setEmpty(true); return }
    setEmpty(false)
    setSaveError(null)
    setFollowUpError(null)
    setNow(Date.now())
    setRun({ phase: 'running', format: activeFormat, items, idx: 0, qStartedAt: Date.now() })
  }

  // Saved as soon as the last question is done — the review screen is for
  // reading the key points and the one-click AI review.
  const save = (r: Running) => {
    setSaveError(null)
    startSave(guard(async () => {
      try {
        const { round, session } = await saveMockRound(r.format, r.items, r.items.reduce((s, i) => s + i.seconds, 0))
        setSelectedId(round.id)
        onSaved(round, session)
        setRun({ ...r, savedId: round.id })
      } catch (e) {
        setSaveError(e instanceof Error ? e.message : 'Could not save the round')
      }
    }))
  }

  // ---------------- Running ----------------
  if (run?.phase === 'running') {
    const item = run.items[run.idx]
    const spent = item.seconds + Math.max(0, Math.round((now - run.qStartedAt) / 1000))
    const left = item.budget_seconds - spent
    const last = run.idx === run.items.length - 1
    const setAnswer = (answer: string) => setRun({ ...run, items: run.items.map((x, i) => i === run.idx ? { ...x, answer } : x) })
    const next = async (skipped: boolean) => {
      const askFollowUp = run.format === 'focused' && !item.follow_up && !skipped && !!item.answer.trim()
      setGeneratingFollowUp(askFollowUp)
      let followUpItem: MockItem | null = null
      if (askFollowUp) {
        try {
          const prompt = await createMockFollowUp(item.focus_topic ?? item.category, item.prompt, item.answer)
          followUpItem = { question_id: null, category: item.category, competency: null, focus_topic: item.focus_topic,
            follow_up: true, prompt, url: null, hints: null, budget_seconds: 3 * 60, seconds: 0, answer: '', skipped: false }
        } catch {
          setFollowUpError('Could not generate a follow-up this time; continuing with your next prompt.')
        }
      }
      setGeneratingFollowUp(false)
      const items = run.items.map((x, i) => i === run.idx ? { ...x, seconds: spent, skipped } : x)
      if (followUpItem) items.splice(run.idx + 1, 0, followUpItem)
      const nextIdx = run.idx + 1
      if (nextIdx < items.length) { setRun({ ...run, items, idx: nextIdx, qStartedAt: Date.now() }); return }
      const done: Running = { ...run, items, phase: 'review' }
      setRun(done)
      save(done)
    }
    const words = item.answer.trim().split(/\s+/).filter(Boolean).length
    return (
      <Card>
        <div className="rounded-[14px] bg-gradient-to-br from-accent-soft via-surface-2 to-surface-2 border border-accent/20 p-4 sm:p-6">
          <div className="flex items-start justify-between gap-3">
            <div>
              <p className="inline-flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-[1px] text-accent"><BrainCircuit size={13} /> {run.format === 'focused' ? (item.focus_topic ?? 'Focused practice') : formatOf(run.format).label}</p>
              <h2 className="mt-1 text-[19px] sm:text-[22px] font-bold text-fg-primary">Stay with this question</h2>
              <p className="mt-1 text-[12px] text-fg-secondary">Prompt {run.idx + 1} of {run.items.length} · {item.follow_up ? 'interviewer follow-up' : 'answer first, then go deeper'}</p>
            </div>
            <button onClick={() => setConfirmQuit(true)} disabled={generatingFollowUp} className="text-[11.5px] text-fg-tertiary hover:text-risk disabled:opacity-40">Quit</button>
          </div>
          <div className="flex gap-1.5 mt-4">
            {run.items.map((_, i) => <div key={i} className={`h-[5px] flex-1 rounded-full ${i < run.idx ? 'bg-good' : i === run.idx ? 'bg-accent' : 'bg-border'}`} />)}
          </div>
        </div>
        <div className="flex items-start justify-between gap-3 mt-5">
          <div className="min-w-0">
            <p className="text-[10.5px] font-bold uppercase tracking-[0.4px] text-fg-tertiary mb-1">{categoryLabel(item.category)}</p>
            <p className="text-[15px] font-semibold text-fg-primary leading-snug">{item.prompt}</p>
          </div>
          <div className={`shrink-0 text-right tabular-nums ${left < 0 ? 'text-risk' : left < 60 ? 'text-warn' : 'text-fg-primary'}`}>
            <p className="text-[20px] font-bold leading-none inline-flex items-center gap-1"><Timer size={15} />{mmss(left)}</p>
            <p className="text-[10.5px] text-fg-tertiary mt-1">{left < 0 ? 'over time' : `of ${mmss(item.budget_seconds)}`}</p>
          </div>
        </div>
        {followUpError && <p className="text-[11px] text-warn mt-2">{followUpError}</p>}
        {run.format === 'machine-coding' && (
          <div className="mt-2 text-[12.5px] text-fg-secondary">
            {item.url
              ? <a href={item.url} target="_blank" rel="noopener noreferrer" className="text-accent hover:underline">Open the problem spec ↗</a>
              : item.hints && <p><span className="font-semibold text-fg-primary">Requirements:</span> {item.hints}</p>}
            <p className="text-[11.5px] text-fg-tertiary mt-0.5">Build it in your editor (vanilla JS or React), then summarize below: component API, state, keyboard + ARIA, edge cases, trade-offs.</p>
          </div>
        )}
        {item.body && <CodeBlock code={item.body} />}
        <textarea value={item.answer} onChange={e => setAnswer(e.target.value)} rows={run.format === 'system-design' || run.format === 'ai-system-design' || run.format === 'machine-coding' || run.format === 'code-review' ? 12 : 7} autoFocus
          placeholder={run.format === 'system-design'
            ? 'Requirements → Architecture → Data model → Interface (API) → Optimizations (perf, a11y, i18n, offline). Talk it through as you write.'
            : run.format === 'ai-system-design' && item.category === 'system-design'
            ? 'Requirements → model & retrieval → tools/agents → API & streaming → UX (citations, approvals) → evals, cost, safety. Talk it through as you write.'
            : run.format === 'code-review'
            ? 'Issues by severity: what, where, why it matters, the fix. Type the review — it is graded on what you found.'
            : run.format === 'machine-coding'
            ? 'Paste your key code or summarize your solution: structure, state, events, a11y, what you would do with more time.'
            : 'Say it out loud as if they\'re listening, then type the gist — or leave blank if you answered out loud.'}
          className="mt-3 w-full bg-surface-2 border border-surface-3 rounded-[8px] px-3 py-2 text-[13px] text-fg-primary outline-none focus:border-accent resize-y" />
        <div className="flex items-center justify-between gap-2 mt-3 pt-3 border-t border-surface-3">
          <span className="inline-flex items-center gap-2 min-w-0">
            <MicButton key={run.idx} onText={text => setAnswer(appendText(item.answer, text))} />
            <span className="text-[11px] text-fg-tertiary tabular-nums truncate">{words} words · AI needs your typed or dictated answer</span>
          </span>
          <div className="flex gap-2">
            <button onClick={() => next(true)} disabled={generatingFollowUp} className={`${modalCancelButtonClass} !py-[7px]`}>Skip</button>
            <button onClick={() => next(false)} disabled={!item.answer.trim() || generatingFollowUp} className={`${modalSaveButtonClass} !py-[7px]`}>{generatingFollowUp ? 'Preparing follow-up…' : run.format === 'focused' && !item.follow_up ? 'Ask follow-up →' : last ? 'Finish' : 'Next →'}</button>
          </div>
        </div>
        {confirmQuit && (
          <ConfirmDialog title="Quit this round?" description="Your answers so far won't be saved." confirmLabel="Quit"
            onCancel={() => setConfirmQuit(false)} onConfirm={() => { setConfirmQuit(false); setRun(null) }} />
        )}
      </Card>
    )
  }

  // ---------------- Review ----------------
  if (run?.phase === 'review') {
    const saved = rounds.find(r => r.id === run.savedId)
    const round: MockRound = saved ?? { id: '', format: run.format, items: run.items, duration_seconds: run.items.reduce((s, i) => s + i.seconds, 0), created_at: new Date().toISOString(), review: null }
    return (
      <div className="space-y-2">
        {saveError && (
          <p className="text-[12px] text-risk">{saveError} — <button onClick={() => save(run)} className="underline">retry</button></p>
        )}
        <RoundDetail round={round} answers={run.items.map(i => i.answer)} saving={saving} onReviewed={onRoundUpdated}
          action={<button onClick={() => setRun(null)} disabled={saving || (!run.savedId && !saveError)} className={modalSaveButtonClass}>Done</button>} />
      </div>
    )
  }

  // ---------------- Setup + history ----------------
  const lastByFormat = (f: string) => rounds.find(r => r.format === f)
  const selected = rounds.find(r => r.id === selectedId) ?? null
  const latestFocused = rounds.find(r => r.format === 'focused')
  return (
    <div className="space-y-[var(--grid-gap)]">
    <div className="grid grid-cols-1 lg:grid-cols-[1fr_340px] gap-[var(--grid-gap)] items-start">
      <Card>
        <div className="rounded-[14px] bg-gradient-to-br from-accent-soft via-surface-2 to-surface-2 border border-accent/20 p-4 sm:p-5">
          <div className="flex items-center gap-2 text-accent"><Sparkles size={16} /><span className="text-[10px] font-bold uppercase tracking-[1px]">Your next focused round</span></div>
          <h2 className="mt-2 text-[20px] font-bold text-fg-primary">Build depth, one topic at a time.</h2>
          <p className="text-[12.5px] text-fg-secondary mt-1 max-w-xl">Three related prompts, each with an adaptive follow-up. Finish with an AI rating, what you missed, and a specific improvement plan.</p>
          {latestFocused?.review?.score != null && <p className="mt-2 text-[11.5px] text-fg-secondary">Last focused round: <strong className="text-fg-primary">{latestFocused.review.score}/10</strong> · {toPrepDateStr(latestFocused.created_at)}</p>}
        </div>
        <div className="mt-4">
          <div className="flex items-center justify-between gap-2 mb-2">
            <div><p className="text-[13px] font-semibold text-fg-primary">Choose a topic</p><p className="text-[11px] text-fg-tertiary">We’ll choose unseen questions first.</p></div>
            <span className="inline-flex items-center gap-1 text-[10.5px] text-fg-tertiary"><Clock3 size={12} /> about 25 min</span>
          </div>
          <div className="flex flex-wrap gap-2">
            {focusTracks.map(topic => <button key={topic} onClick={() => { setFocusTopic(topic); onFormatChange('focused'); setEmpty(false) }} aria-pressed={focusTopic === topic}
              className={`rounded-full border px-3 py-1.5 text-[11.5px] transition-colors ${focusTopic === topic ? 'bg-accent text-white border-accent' : 'bg-surface-2 border-border-strong text-fg-secondary hover:border-accent hover:text-accent'}`}>{topic}</button>)}
          </div>
        </div>
        {empty && <p className="text-[12px] text-warn mt-3">No unseen prompts in that topic today. Pick another topic or return tomorrow.</p>}
        <button onClick={() => { onFormatChange('focused'); start('focused') }} disabled={!focusTracks.length} className={`${modalSaveButtonClass} w-full mt-4 inline-flex items-center justify-center gap-2`}>
          Start {focusTopic || weakTopics[0] || focusTracks[0] || 'focused'} round <ArrowRight size={15} />
        </button>
        {format !== 'focused' && <button onClick={() => start(format)} className="w-full mt-2 rounded-[8px] border border-accent/40 px-3 py-2 text-[11.5px] font-semibold text-accent hover:bg-accent-soft">
          Start selected {formatOf(format).label.toLowerCase()} simulation · {formatMinutes(format)} min
        </button>}
        <button onClick={() => setShowFullSimulations(v => !v)} aria-expanded={showFullSimulations} className="mt-4 text-[11.5px] font-medium text-fg-tertiary hover:text-fg-primary">
          {showFullSimulations ? 'Hide' : 'Need a full interview simulation?'}
        </button>
        {showFullSimulations && <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 mt-2">
          {MOCK_FORMATS.filter(f => f.key !== 'focused' && f.key !== 'ai-system-design').map(f => {
            const last = lastByFormat(f.key)
            return <button key={f.key} onClick={() => { onFormatChange(f.key); setEmpty(false) }} aria-pressed={format === f.key}
              className={`text-left rounded-[10px] border px-3 py-2.5 transition-colors ${format === f.key ? 'bg-accent-soft border-accent' : 'border-border-strong hover:bg-surface-2'}`}>
              <p className="text-[12.5px] font-semibold text-fg-primary">{f.label}</p><p className="text-[11px] text-fg-secondary mt-0.5">{f.detail}</p>
              <p className="text-[10.5px] text-fg-tertiary mt-1">{f.slots.length} prompts · {formatMinutes(f.key)} min{last ? ` · last ${toPrepDateStr(last.created_at).slice(5)}` : ''}</p>
            </button>
          })}
          {format !== 'focused' && <button onClick={() => start(format)} className={`${modalSaveButtonClass} sm:col-span-2 w-full`}>Start {formatOf(format).label.toLowerCase()} · {formatMinutes(format)} min</button>}
        </div>}
      </Card>

      <MockCalendar rounds={rounds} selectedId={selectedId} onSelect={id => setSelectedId(selectedId === id ? null : id)} />
    </div>
    {selected && (
      <RoundDetail round={selected} onReviewed={onRoundUpdated}
        action={<button onClick={() => setSelectedId(null)} className={modalCancelButtonClass}>Close</button>} />
    )}
    </div>
  )
}
