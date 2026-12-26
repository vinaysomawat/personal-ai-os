'use client'

import { useEffect, useState } from 'react'
import { createPortal } from 'react-dom'
import { ArrowRight, Check, Pause, Pencil, Play, Target, Timer, X } from 'lucide-react'
import { FINISH_SHARE, coachLine, focusSeconds, focusedLabel, hm, minutesLeftLabel, msToNextMinute, nowBlock, type DayPace, type FocusSession } from '../war'
import type { PrepBlock } from '../types'

// The clock for a running session: re-renders only when the minutes shown
// change, and not at all while the tab is hidden (it catches up on return).
function useFocusClock(focus: FocusSession | null) {
  const [now, setNow] = useState(() => Date.now())
  const running = !!focus && !focus.paused_at
  const plannedSeconds = (focus?.planned_minutes ?? 0) * 60
  const startedAt = focus?.started_at
  const pausedSeconds = focus?.paused_seconds
  useEffect(() => {
    if (!running || !startedAt) return
    let timer: ReturnType<typeof setTimeout> | undefined
    const tick = () => {
      clearTimeout(timer)
      if (document.hidden) return
      const at = Date.now()
      setNow(at)
      const elapsed = Math.round((at - new Date(startedAt).getTime()) / 1000) - (pausedSeconds ?? 0)
      timer = setTimeout(tick, msToNextMinute(plannedSeconds - elapsed))
    }
    timer = setTimeout(tick, 0)
    document.addEventListener('visibilitychange', tick)
    return () => { clearTimeout(timer); document.removeEventListener('visibilitychange', tick) }
  }, [running, startedAt, pausedSeconds, plannedSeconds])
  return now
}

// The navbar slot the timer renders into (TopNav), once the page is mounted.
function useNavSlot() {
  const [slot, setSlot] = useState<HTMLElement | null>(null)
  useEffect(() => {
    const t = setTimeout(() => setSlot(document.getElementById(FOCUS_NAV_SLOT)), 0)
    return () => clearTimeout(t)
  }, [])
  return slot
}

// ---------------- Header ----------------

const HEADER_BTN = 'inline-flex items-center gap-1.5 text-[12px] font-medium rounded-lg border border-white/25 px-3 py-1.5 text-white/80 hover:bg-white/10 transition-colors'

// Today: the window, the coach line and pace, and the three ways to change
// the day — nothing here saves on its own; each opens an editor with Save.
export function TodayHeader({ windowLabel, pace, blocks, nextBlock, onNext, onEditToday, onEditDefault }: {
  windowLabel: string
  pace: DayPace
  // Today's plan — the coach line names the next block.
  blocks: PrepBlock[]
  nextBlock: PrepBlock | null
  onNext: () => void
  onEditToday: () => void
  onEditDefault: () => void
}) {
  return (
    <section className="focus-hero p-5 sm:p-7" aria-label="Today's focus">
      <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-5">
        <div className="min-w-0 flex-1">
          <p className="inline-flex items-center gap-2 text-[11px] font-semibold uppercase tracking-[0.14em] text-[#a5e8c5]"><Target size={15} /> Today’s focus</p>
          <h2 className="mt-2 text-2xl sm:text-3xl font-bold tracking-tight leading-tight">{nextBlock?.label ?? 'Your daily plan'}</h2>
          <p className="mt-1.5 text-[13px] text-white/75">{nextBlock ? `${hm(nextBlock.minutes)} planned · ${windowLabel}` : coachLine(pace, nowBlock(blocks))}</p>
          <div className="mt-5 max-w-xl">
            <div className="flex flex-wrap justify-between gap-1 text-[11.5px] text-white/80 tabular-nums mb-1.5">
              <span>Daily progress · {pace.blocksDone}/{pace.blocksTotal} blocks</span>
              <span className="font-semibold text-white">{pace.donePct}%</span>
            </div>
            <div className="h-2 rounded-full bg-white/20 overflow-hidden" role="progressbar" aria-label="Daily plan progress" aria-valuenow={pace.donePct} aria-valuemin={0} aria-valuemax={100}>
              <div className="h-full rounded-full bg-[#a5e8c5] transition-[width]" style={{ width: `${Math.min(100, Math.max(0, pace.donePct))}%` }} />
            </div>
          </div>
        </div>
        <div className="flex flex-wrap gap-2 lg:justify-end">
          {nextBlock && <button onClick={onNext} className="inline-flex items-center gap-2 rounded-lg bg-[#c5f3d7] px-4 py-2 text-[13px] font-bold text-[#123b35] hover:bg-white transition-colors">Start focus <ArrowRight size={15} /></button>}
          <button onClick={onEditToday} className={HEADER_BTN}><Pencil size={12} /> Edit today</button>
          <button onClick={onEditDefault} className={HEADER_BTN}><Pencil size={12} /> Default plan</button>
        </div>
      </div>
    </section>
  )
}

// ---------------- Focus bar ----------------

export const FOCUS_NAV_SLOT = 'focus-timer-slot'

// The whole focus timer, in the navbar (no separate screen), in minutes.
// Label = jump to the work; question blocks show today's progress. After a
// session ends on its own (quota met), `ended` shows the result briefly.
// Pure UI: the page applies each action optimistically (PrepView), so the
// buttons respond at once; they wait only while a just-started session is
// still being saved (its id is local).
export function FocusBar({ focus, progress, canFinish, ended, onPause, onFinish, onStop, onGo }: {
  focus: FocusSession | null
  progress: string | null
  // A question block can be finished from FINISH_SHARE of its minutes.
  canFinish: boolean
  // `win`: what a question block's session added (FocusWin in PrepView).
  ended: { label: string; seconds: number; win?: string } | null
  onPause: (f: FocusSession) => void
  onFinish: (f: FocusSession) => void
  onStop: (f: FocusSession) => void
  onGo: () => void
}) {
  const now = useFocusClock(focus)
  const slot = useNavSlot()
  const busy = !!focus?.id.startsWith('tmp-')
  const shell = 'h-[30px] max-w-full rounded-full text-[12px] font-semibold tabular-nums whitespace-nowrap'
  if (!slot) return null
  if (!focus) {
    if (!ended) return null
    return createPortal(
      <div role="status" title={ended.win} className={`${shell} bg-good text-on-good px-3 flex items-center gap-1.5 min-w-0`}>
        <Check size={13} strokeWidth={3} className="shrink-0" />
        <span className="hidden sm:inline truncate">{ended.label} done · </span>
        <span className="shrink-0">{focusedLabel(ended.seconds)}</span>
        {ended.win && <span className="hidden xl:inline font-medium opacity-90 truncate">· {ended.win}</span>}
      </div>,
      slot,
    )
  }
  const left = focus.planned_minutes * 60 - focusSeconds(focus, now)
  const paused = !!focus.paused_at
  // On a phone only the minutes show ("18m"), so the buttons keep their room.
  const [minutes, state] = minutesLeftLabel(left).split(' ')
  const icon = 'w-[22px] h-[22px] sm:w-[24px] sm:h-[24px] rounded-full inline-flex items-center justify-center hover:bg-white/20 disabled:opacity-50 shrink-0'
  return createPortal(
    <div role="timer" aria-label="Focus session" className={`${shell} ${left < 0 ? 'bg-risk' : 'bg-accent'} ${paused ? 'opacity-75' : ''} text-white pl-2.5 pr-1 flex items-center gap-0.5 min-w-0`}>
      <button onClick={onGo} title={`Go to the work: ${focus.label}${paused ? ' (paused)' : ''}`} aria-label={`${focus.label}, ${paused ? 'paused, ' : ''}${minutes} ${state}`} className="inline-flex items-center gap-1.5 min-w-0">
        <Timer size={13} className="shrink-0 hidden sm:inline" />
        <span className="hidden lg:inline truncate max-w-[200px]">{focus.label}</span>
        {progress && <span className="hidden xl:inline font-normal opacity-85 shrink-0">· {progress}</span>}
        <span className="shrink-0"><span className="hidden lg:inline">· </span>{paused && <span className="hidden sm:inline">paused · </span>}{minutes}<span className="hidden sm:inline"> {state}</span></span>
      </button>
      <span className="hidden sm:block w-px h-4 bg-white/30 mx-1 shrink-0" aria-hidden />
      <button disabled={busy} onClick={() => onPause(focus)} title={paused ? 'Resume' : 'Pause'} aria-label={paused ? 'Resume' : 'Pause'} className={icon}>
        {paused ? <Play size={13} /> : <Pause size={13} />}
      </button>
      {/* Question blocks also finish themselves at their minutes; Finish opens at FINISH_SHARE. */}
      <button disabled={busy || !canFinish} onClick={() => onFinish(focus)}
        title={canFinish ? 'Finish block' : `Finish opens at ${Math.round(FINISH_SHARE * 100)}% of the block's minutes`} aria-label="Finish block" className={icon}>
        <Check size={14} strokeWidth={3} />
      </button>
      <button disabled={busy} onClick={() => onStop(focus)} title="Stop without finishing" aria-label="Stop without finishing" className={icon}>
        <X size={14} />
      </button>
    </div>,
    slot,
  )
}
