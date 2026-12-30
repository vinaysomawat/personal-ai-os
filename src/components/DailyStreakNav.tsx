'use client'

import { useEffect, useRef, useState } from 'react'
import { Flame } from 'lucide-react'
import { loadDailyStreak } from '@/features/prep/daily-streak-actions'
import { DAILY_STREAK_UPDATED, type DailyQuestionStreak } from '@/features/prep/question-of-day'

export default function DailyStreakNav() {
  const [streak, setStreak] = useState<DailyQuestionStreak | null>(null)
  const [question, setQuestion] = useState<{ id: string; category: string } | null>(null)
  const [celebrate, setCelebrate] = useState(false)
  const current = useRef<DailyQuestionStreak | null>(null)
  const revision = useRef(0)

  useEffect(() => {
    let active = true
    let timer: number
    const refresh = () => {
      const initialRevision = revision.current
      loadDailyStreak().then(value => {
        if (active && revision.current === initialRevision) {
          current.current = value?.streak ?? null
          setStreak(value?.streak ?? null)
          setQuestion(value?.question ?? null)
        }
      }).catch(() => {})
    }
    // Prep days roll over at 04:00 IST (22:30 UTC).
    const scheduleRollover = () => {
      const now = new Date()
      const next = new Date(now)
      next.setUTCHours(22, 30, 0, 0)
      if (next.getTime() <= now.getTime()) next.setUTCDate(next.getUTCDate() + 1)
      timer = window.setTimeout(() => { refresh(); scheduleRollover() }, next.getTime() - now.getTime() + 1000)
    }
    const visible = () => { if (!document.hidden) refresh() }
    const update = (event: Event) => {
      const value = (event as CustomEvent<DailyQuestionStreak>).detail
      revision.current++
      if (value.completedToday && !current.current?.completedToday) setCelebrate(true)
      current.current = value
      setStreak(value)
    }
    refresh()
    scheduleRollover()
    document.addEventListener('visibilitychange', visible)
    window.addEventListener(DAILY_STREAK_UPDATED, update)
    return () => {
      active = false
      window.clearTimeout(timer)
      document.removeEventListener('visibilitychange', visible)
      window.removeEventListener(DAILY_STREAK_UPDATED, update)
    }
  }, [])

  useEffect(() => {
    if (!celebrate) return
    const timer = window.setTimeout(() => setCelebrate(false), 4500)
    return () => window.clearTimeout(timer)
  }, [celebrate])

  if (!streak || !question) return null
  const params = new URLSearchParams({ tab: 'questions', cat: question.category, question: question.id })
  return (
    <div className="shrink-0">
      <a href={`/prep?${params}`} title="Open today’s question"
        aria-label={`Daily question streak: ${streak.current} days. Open today’s question.`}
        className={`inline-flex items-center gap-1 rounded-lg px-2 py-1.5 font-bold text-sm tabular-nums transition-colors ${streak.completedToday ? 'bg-orange-500/15 text-orange-500' : 'text-fg-secondary hover:bg-surface-2'}`}>
        <Flame size={19} fill={streak.completedToday ? 'currentColor' : 'none'} /> {streak.current}
      </a>
      {celebrate && <div role="status" className="fixed right-4 top-[68px] z-[70] rounded-lg border border-orange-500/30 bg-surface-1 px-4 py-2 shadow-popover text-sm font-semibold text-orange-500">
        <span className="inline-flex items-center gap-1.5"><Flame size={16} /> Daily streak · {streak.current} days</span>
      </div>}
    </div>
  )
}
