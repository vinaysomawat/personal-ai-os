'use client'

import { useEffect, useRef, useState, useTransition } from 'react'
import PageTabs from '@/components/PageTabs'
import type { MockRound } from '../mock'
import { savePrepToday, endFocusSession, startFocusSession, toggleFocusSessionPause } from '../actions'
import type { BankQuestion, PrepSession, PrepSettings, ReadinessCell } from '../types'
import { QuestionsTab } from './QuestionsTab'
import { MockTab } from './MockTab'
import { AiTab } from './AiTab'
import type { RoadmapProgress, RoadmapStepDone } from '../roadmap'
import { BANK_CATEGORIES, catOf } from '../hunt'
import { greatFrontendQuestionOfDay, type DailyQuestionStreak } from '../question-of-day'
import { ArrowRight, ExternalLink, Flame, Trophy, Check } from 'lucide-react'
import TimelineCard from './TimelineCard'
import { liveTimeline } from '../timeline'
import { applyTodayPatch, layoutDay, patchTouchesBlocks, type DayTemplate, type TodayPatch } from '../dayplan'
import { EditDefaultPlan, EditToday } from './DayEditor'
import { FocusBar, TodayHeader } from './WarRoom'
import { blockProgress, blockReached, canFinishBlock, dayPace, windowOf, focusSeconds, focusedMinutes, prepHourNow, practicedToday, type FocusSession, type WarReadiness } from '../war'
import PageHeader, { HeaderChip } from '@/components/PageHeader'
import { guard } from '@/lib/guard'

export type PrepTab = 'today' | 'ai' | 'questions' | 'mock'
const VALID_TABS = new Set<PrepTab>(['today', 'ai', 'questions', 'mock'])
const TABS: { key: PrepTab; label: string }[] = [
  { key: 'today', label: 'Today' },
  { key: 'questions', label: 'Questions' },
  { key: 'mock', label: 'Mock Round' },
]

interface Props {
  initialTab: PrepTab
  initialCategory: string | null
  initialFormat: string | null
  initialQuestion: string | null
  today: string
  dailyStreak: DailyQuestionStreak
  session: PrepSession | null
  streak: number
  sessionsLast7: number
  recentScores: { date: string; score: number | null; good: boolean }[]
  mockRounds: MockRound[]
  war: WarReadiness
  focusSessions: FocusSession[]
  template: DayTemplate
  readiness: ReadinessCell[]
  settings: PrepSettings
  bank: BankQuestion[]
  completedExperiences: string[]
  roadmap: RoadmapProgress[]
  roadmapSteps: RoadmapStepDone[]
}

// A focus session shown before the server has saved it (optimistic start).
const TEMP_FOCUS = 'tmp-'
export default function PrepView(props: Props) {
  const [tab, setTab] = useState<PrepTab>(props.initialTab)
  const [bankCategory, setBankCategory] = useState(props.initialCategory)
  const [session, setSession] = useState(props.session)
  const [mockFormat, setMockFormat] = useState(props.initialFormat)
  const [bank, setBank] = useState(props.bank)
  const [dailyStreak, setDailyStreak] = useState(props.dailyStreak)
  const [requestedQuestion, setRequestedQuestion] = useState(props.initialQuestion)
  const dailyQuestion = greatFrontendQuestionOfDay(bank, props.today)
  const [completedExperiences, setCompletedExperiences] = useState(() => new Set(props.completedExperiences))
  const [rounds, setRounds] = useState(props.mockRounds)
  const [roadmap, setRoadmap] = useState(props.roadmap)
  const [, startTransition] = useTransition()

  const readViewFromUrl = () => {
    const params = new URLSearchParams(window.location.search)
    const nextTab = params.get('tab')
    setTab(VALID_TABS.has(nextTab as PrepTab) ? nextTab as PrepTab : 'today')
    setBankCategory(params.get('cat'))
    setMockFormat(params.get('format'))
    setRequestedQuestion(params.get('question'))
  }
  const writeViewToUrl = (updates: Record<string, string | null>, history: 'push' | 'replace' = 'replace') => {
    const url = new URL(window.location.href)
    for (const [key, value] of Object.entries(updates)) {
      if (value) url.searchParams.set(key, value)
      else url.searchParams.delete(key)
    }
    const href = `${url.pathname}${url.search}${url.hash}`
    window.history[history === 'push' ? 'pushState' : 'replaceState'](window.history.state, '', href)
  }
  const selectTab = (next: PrepTab) => {
    setTab(next)
    writeViewToUrl({ tab: next }, 'push')
  }
  const selectCategory = (category: string) => {
    setBankCategory(category)
    setRequestedQuestion(null)
    writeViewToUrl({ tab: 'questions', cat: category, question: null }, 'replace')
  }
  const openDailyQuestion = () => {
    if (!dailyQuestion) return
    setTab('questions')
    setBankCategory(dailyQuestion.category)
    setRequestedQuestion(dailyQuestion.id)
    writeViewToUrl({ tab: 'questions', cat: dailyQuestion.category, question: dailyQuestion.id }, 'push')
  }
  const selectFormat = (format: string) => {
    setMockFormat(format)
    writeViewToUrl({ tab: 'mock', format }, 'replace')
  }
  useEffect(() => {
    window.addEventListener('popstate', readViewFromUrl)
    return () => window.removeEventListener('popstate', readViewFromUrl)
  }, [])

  const [focusSessions, setFocusSessions] = useState(props.focusSessions)
  // Shown briefly after a session ends itself (its block got done).
  const [focusEnded, setFocusEnded] = useState<{ label: string; seconds: number; win?: string } | null>(null)
  // Each question block's category coverage when its session started, for
  // the "Backend 7% → 10%" line when it ends (unknown after a reload — then
  // only the current coverage shows).
  const startSeen = useRef(new Map<string, number>())
  // Pace vs today's timeline (first to last slot), re-read every minute.
  const [tick, setTick] = useState(0)
  useEffect(() => { const t = setInterval(() => setTick(x => x + 1), 60_000); return () => clearInterval(t) }, [])
  // Today's answers per category (block progress).
  const doneToday: Record<string, number> = practicedToday(bank, props.today)
  // Question blocks are time boxes: focused minutes or answers × minutes per question.
  const progressCtx = { answered: doneToday, focused: focusedMinutes(focusSessions, props.today), order: session?.blocks }
  // Today on the clock (dayplan.ts layoutDay) from the session's own start /
  // interviews, re-flowed on the minute tick.
  const planned = layoutDay(session?.blocks ?? [], props.template, session?.start_min ?? props.settings.day_start_min, session?.breaks ?? [])
  const dayWin = windowOf(planned.rows.filter(row => row.kind !== 'routine'))
  const pace = dayPace(session?.blocks ?? [], prepHourNow(), progressCtx, dayWin)
  // The plan on the clock, re-flowed with the same minute tick.
  const timeline = liveTimeline(planned.rows, Math.round(prepHourNow() * 60))
  const nextTimelineBlock = timeline.rows.find(row => row.kind === 'block' && !row.done && row.blockKey && row.end > prepHourNow() * 60)
  const nextBlock = session?.blocks.find(block => block.key === nextTimelineBlock?.blockKey) ?? null
  // Which editor is open on the Today tab (nothing saves until its Save).
  const [editing, setEditing] = useState<null | 'items' | 'default'>(null)
  const [editError, setEditError] = useState<string | null>(null)
  // Edit today saves a patch of only what changed: applied here at once (the
  // editor closes), saved behind; a failed save restores the day and
  // reopens the editor with the error.
  const saveToday = (patch: TodayPatch) => {
    setEditing(null)
    setEditError(null)
    if (!session || !Object.keys(patch).length) return
    const before = session
    setSession({
      ...session,
      ...(patch.startMin !== undefined ? { start_min: patch.startMin } : {}),
      ...(patch.breaks !== undefined ? { breaks: patch.breaks.length ? patch.breaks : null } : {}),
      ...(patchTouchesBlocks(patch) ? { blocks: applyTodayPatch(session.blocks, patch, props.today) } : {}),
    })
    startTransition(async () => {
      try { setSession(await savePrepToday(patch)) }
      catch (e) { setSession(before); setEditError(e instanceof Error ? e.message : 'Could not save'); setEditing('items') }
    })
  }
  const activeFocus = focusSessions.find(f => f.status === 'active') ?? null
  const upsertFocus = (f: FocusSession) => setFocusSessions(prev => [...prev.filter(x => x.id !== f.id), f])

  // In-page links switch tabs (and the Questions category/topic or Mock
  // format) instead of navigating.
  const openHref = (href: string) => {
    if (!href.startsWith('/prep?')) { window.location.href = href; return }
    const url = new URL(href, window.location.origin)
    const params = url.searchParams
    const nextTab = params.get('tab')
    setTab(VALID_TABS.has(nextTab as PrepTab) ? nextTab as PrepTab : 'today')
    setBankCategory(params.get('cat'))
    setMockFormat(params.get('format'))
    writeViewToUrl({ tab: params.get('tab'), cat: params.get('cat'), format: params.get('format') }, 'push')
  }
  const openTopic = (category: string) => { setBankCategory(category); setTab('questions'); writeViewToUrl({ tab: 'questions', cat: category }, 'push') }
  // Start (or return to) a block's focus session and go straight to its work;
  // the timer is the FocusBar in the navbar, not a separate screen.
  const goToWork = (key: string) => {
    const href = session?.blocks.find(b => b.key === key)?.href
    if (href?.startsWith('/prep')) openHref(href)
  }
  // The timer is optimistic: the bar appears, pauses and stops at once, and
  // the server call runs behind it (its row replaces the local one; a
  // failed start removes the local bar again).
  const startFocus = (key: string) => {
    goToWork(key)
    const block = session?.blocks.find(b => b.key === key)
    if (activeFocus || !block) return
    setFocusEnded(null)
    const temp: FocusSession = {
      id: `${TEMP_FOCUS}${Date.now()}`, date: props.today, block_key: key, label: block.label, planned_minutes: block.minutes,
      started_at: new Date().toISOString(), paused_at: null, paused_seconds: 0, interruptions: 0, ended_at: null, actual_seconds: null, status: 'active',
    }
    upsertFocus(temp)
    if (key.startsWith('bank:')) startSeen.current.set(catOf(key), bank.filter(q => q.category === catOf(key) && q.last_seen_at).length)
    startTransition(guard(async () => {
      try {
        const f = await startFocusSession({ key, label: block.label, minutes: block.minutes })
        setFocusSessions(prev => [...prev.filter(x => x.id !== temp.id && x.id !== f.id), f])
      } catch (e) {
        setFocusSessions(prev => prev.filter(x => x.id !== temp.id))
        throw e
      }
    }))
  }
  const pauseFocus = (f: FocusSession) => {
    const now = new Date()
    upsertFocus(f.paused_at
      ? { ...f, paused_at: null, paused_seconds: f.paused_seconds + Math.round((now.getTime() - new Date(f.paused_at).getTime()) / 1000) }
      : { ...f, paused_at: now.toISOString(), interruptions: f.interruptions + 1 })
    startTransition(guard(async () => { const r = await toggleFocusSessionPause(f.id); if (r) upsertFocus(r) }))
  }
  // What a finished question block added: "+4 answered · avg 7.3 · Backend
  // 7% → 10%" from the bank as the page has it (answers during the session,
  // their ratings, coverage before and after). Deterministic, no AI.
  const focusWin = (f: FocusSession): string | undefined => {
    if (!f.block_key.startsWith('bank:')) return undefined
    const cat = catOf(f.block_key)
    const qs = bank.filter(q => q.category === cat)
    const answered = qs.filter(q => q.last_seen_at && q.last_seen_at >= f.started_at)
    if (!qs.length || !answered.length) return undefined
    const rated = answered.filter(q => q.last_rating !== null && q.last_rated_at && q.last_rated_at >= f.started_at)
    const avg = rated.length ? ` · avg ${(rated.reduce((s, q) => s + q.last_rating!, 0) / rated.length).toFixed(1)}` : ''
    const pct = (n: number) => `${Math.round(n / qs.length * 100)}%`
    const seen = qs.filter(q => q.last_seen_at).length
    const before = startSeen.current.get(cat)
    const label = BANK_CATEGORIES.find(c => c.key === cat)?.label ?? cat
    return `+${answered.length} answered${avg} · ${label} ${before !== undefined && before < seen ? `${pct(before)} → ` : ''}${pct(seen)}`
  }
  // Finish ticks the block locally at once; Stop keeps the time (the server
  // may still tick a question block whose minutes that time reached).
  const endFocus = (f: FocusSession, finished: boolean) => {
    const seconds = focusSeconds(f)
    upsertFocus({ ...f, status: finished ? 'completed' : 'abandoned', ended_at: new Date().toISOString(), actual_seconds: seconds, paused_at: null })
    if (finished) {
      setSession(prev => prev && { ...prev, blocks: prev.blocks.map(b => b.key === f.block_key ? { ...b, done: true } : b) })
      setFocusEnded({ label: f.label, seconds, win: focusWin(f) })
    }
    startTransition(guard(async () => {
      const r = await endFocusSession(f.id, finished)
      if (r.focus) upsertFocus(r.focus)
      if (r.session) setSession(r.session)
    }))
  }
  // The server completes the session when its block turns done (minutes
  // reached, ticked); mirror that locally the moment the plan comes back done.
  const activeBlock = activeFocus ? session?.blocks.find(b => b.key === activeFocus.block_key) ?? null : null
  useEffect(() => {
    if (!activeFocus || !activeBlock?.done) return
    const seconds = focusSeconds(activeFocus)
    upsertFocus({ ...activeFocus, status: 'completed', ended_at: new Date().toISOString(), actual_seconds: seconds, paused_at: null })
    setFocusEnded({ label: activeFocus.label, seconds, win: focusWin(activeFocus) })
    // eslint-disable-next-line react-hooks/exhaustive-deps -- fires on the block turning done
  }, [activeFocus?.id, activeBlock?.done])
  useEffect(() => {
    if (!focusEnded) return
    const t = setTimeout(() => setFocusEnded(null), focusEnded.win ? 8000 : 5000)
    return () => clearTimeout(t)
  }, [focusEnded])
  // A question block whose timer reaches its minutes finishes itself
  // (checked on the minute tick, so at most a minute late; a failed request
  // is tried again on the next tick).
  const reachedByTime = !!activeFocus && !!activeBlock && !activeBlock.done && activeBlock.key.startsWith('bank:') && blockReached(activeBlock, progressCtx)
  const finishing = useRef(false)
  useEffect(() => {
    if (!reachedByTime || !activeFocus || finishing.current) return
    finishing.current = true
    startTransition(guard(async () => {
      try {
        const r = await endFocusSession(activeFocus.id, true)
        if (r.focus) upsertFocus(r.focus)
        if (r.session) setSession(r.session)
      } finally {
        finishing.current = false
      }
    }))
    // eslint-disable-next-line react-hooks/exhaustive-deps -- fires when the block's minutes are reached, and again each tick until it succeeds
  }, [reachedByTime, tick])
  // "45m/1h 40m · 3 answered" for a question block.
  const focusProgress = activeFocus && activeBlock?.key.startsWith('bank:')
    ? `${Math.floor(blockProgress(activeBlock, progressCtx))}/${activeBlock.minutes}m · ${doneToday[catOf(activeBlock.key)] ?? 0} answered`
    : null
  const canFinish = !activeBlock || canFinishBlock(activeBlock, progressCtx)

  return (
    <div className="app-screen">
      <PageHeader title="Prep" chips={<>
        {session && <HeaderChip tone="accent">🎯 {session.focus}</HeaderChip>}
        <HeaderChip tone={props.war.coreReady ? 'good' : 'warn'}>Core readiness · {props.war.coreOverall}%</HeaderChip>
      </>} />

      <PageTabs tabs={TABS} active={tab} onChange={selectTab} />


      {tab === 'today' && (
        <>
          <TodayHeader windowLabel={dayWin.label} pace={pace} blocks={session?.blocks ?? []} nextBlock={nextBlock} onNext={() => nextBlock && startFocus(nextBlock.key)}
            onEditToday={() => setEditing('items')} onEditDefault={() => setEditing('default')} />
          {dailyQuestion && (
            <section className="rounded-xl border border-border bg-surface-1 p-4 sm:p-5 space-y-3" aria-label="Question of the day">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="text-xs font-semibold uppercase tracking-wider text-accent">Question of the day · GreatFrontEnd</p>
                <span className="text-xs text-fg-secondary">{BANK_CATEGORIES.find(c => c.key === dailyQuestion.category)?.label ?? dailyQuestion.category} · {dailyQuestion.difficulty}</span>
              </div>
              <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-sm">
                <span className="inline-flex items-center gap-1 font-semibold text-warn"><Flame size={16} /> {dailyStreak.current} day{dailyStreak.current === 1 ? '' : 's'} streak</span>
                <span className="inline-flex items-center gap-1 text-fg-secondary"><Trophy size={15} /> Best {dailyStreak.best}</span>
                {dailyStreak.completedToday && <span className="inline-flex items-center gap-1 font-medium text-good"><Check size={15} /> Completed today</span>}
              </div>
              <h3 className="text-lg font-semibold text-fg-primary">{dailyQuestion.title}</h3>
              <div className="flex flex-wrap items-center gap-4">
                <button type="button" onClick={openDailyQuestion} className="inline-flex items-center gap-2 rounded-lg bg-accent px-3 py-2 text-sm font-semibold text-white">
                  {dailyStreak.completedToday ? 'Review question' : 'Practice question'} <ArrowRight size={15} />
                </button>
                <a href={dailyQuestion.url!} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 text-sm text-accent hover:underline">Open on GreatFrontEnd <ExternalLink size={14} /></a>
              </div>
            </section>
          )}
          {editing === 'default' && <EditDefaultPlan template={props.template} dayStartMin={props.settings.day_start_min} onSessionUpdated={updated => { if (updated) setSession(updated) }} onCancel={() => setEditing(null)} />}
          {session && editing === 'items' && (
            <EditToday key={editing} template={props.template} startMin={session.start_min ?? props.settings.day_start_min}
              breaks={session.breaks ?? []} blocks={session.blocks} error={editError} onSave={saveToday} onCancel={() => { setEditing(null); setEditError(null) }} />
          )}
          {(session?.blocks.length ?? 0) > 0 && editing !== 'items' && (
            <TimelineCard timeline={timeline} windowLabel={dayWin.label} nowMin={Math.round(prepHourNow() * 60)} dropped={planned.dropped.map(b => b.label)}
              activeKey={activeFocus?.block_key ?? null} onStart={startFocus} />
          )}
        </>
      )}

      {tab === 'ai' && <AiTab today={props.today} progress={roadmap} setProgress={setRoadmap} steps={props.roadmapSteps} bank={bank} onOpenTopic={openTopic} />}

      {/* Kept mounted so answers made here survive switching tabs. */}
      <div hidden={tab !== 'questions'}>
        <QuestionsTab requestedQuestion={requestedQuestion} onQuestionSelected={() => { if (requestedQuestion) { setRequestedQuestion(null); writeViewToUrl({ question: null }) } }} bank={bank} setBank={setBank} blocks={session?.blocks ?? []} category={bankCategory} onCategoryChange={selectCategory} today={props.today} completedExperiences={completedExperiences} onExperienceDone={url => setCompletedExperiences(prev => { const next = new Set(prev); next.add(url); return next })} onExperienceUndone={url => setCompletedExperiences(prev => { const next = new Set(prev); next.delete(url); return next })} onGraded={(s, streak) => { if (s) setSession(s); if (streak) setDailyStreak(streak) }} />
      </div>

      {tab === 'mock' && (
        <MockTab
          bank={bank} readiness={props.readiness} rounds={rounds} today={props.today}
          format={mockFormat} onFormatChange={selectFormat}
          onSaved={(round, s, answers, streak) => {
            if (streak) setDailyStreak(streak)
            setRounds(prev => [round, ...prev])
            const now = round.created_at
            setBank(prev => prev.map(q => {
              const response = answers.find(item => item.question_id === q.id && !item.skipped && item.answer.trim())
              return response ? { ...q, last_seen_at: now, last_answer: response.answer.trim(), attempts: (q.attempts ?? 0) + 1 } : q
            }))
            if (s) setSession(s)
          }}
          onRoundUpdated={round => setRounds(prev => prev.map(r => r.id === round.id ? round : r))}
        />
      )}

      <FocusBar focus={activeFocus} progress={focusProgress} canFinish={canFinish} ended={focusEnded}
        onPause={pauseFocus} onFinish={f => endFocus(f, true)} onStop={f => endFocus(f, false)}
        onGo={() => activeFocus && goToWork(activeFocus.block_key)} />
    </div>
  )
}

