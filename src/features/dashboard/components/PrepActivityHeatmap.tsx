'use client'

import { useMemo, useState } from 'react'
import Card from '@/components/Card'
import type { PrepActivity } from '../prep-activity'

const MONTH_COUNT = 12
const DAY = 86_400_000
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']
const COLORS = ['bg-surface-2', 'bg-emerald-500/30', 'bg-emerald-500/50', 'bg-emerald-500/75', 'bg-emerald-500']
const shade = (n: number) => n === 0 ? 0 : n === 1 ? 1 : n <= 3 ? 2 : n <= 7 ? 3 : 4
const dateKey = (ms: number) => new Date(ms).toISOString().slice(0, 10)

function longestStreak(dates: string[]) {
  let best = 0, run = 0, previous = -Infinity
  for (const date of [...new Set(dates)].sort()) {
    const day = Date.parse(date + 'T00:00:00Z') / DAY
    run = day === previous + 1 ? run + 1 : 1
    best = Math.max(best, run)
    previous = day
  }
  return best
}

export default function PrepActivityHeatmap({ activity }: { activity: PrepActivity }) {
  const currentYear = Number(activity.today.slice(0, 4))
  const [year, setYear] = useState(currentYear)
  const years = useMemo(() => [...new Set([currentYear, ...activity.days.map(d => Number(d.date.slice(0, 4)))])].sort((a, b) => b - a), [activity.days, currentYear])
  const counts = useMemo(() => new Map(activity.days.map(d => [d.date, d.attempts])), [activity.days])
  const endMonth = year === currentYear ? Number(activity.today.slice(5, 7)) : 12
  const first = Date.UTC(year, endMonth - MONTH_COUNT, 1)
  const end = Date.UTC(year, endMonth, 1)
  const periodDays = activity.days.filter(d => d.date >= dateKey(first) && d.date < dateKey(end) && d.attempts > 0)
  const total = periodDays.reduce((sum, d) => sum + d.attempts, 0)
  const best = longestStreak(activity.days.filter(d => d.attempts > 0).map(d => d.date))
  const gridStart = first - new Date(first).getUTCDay() * DAY
  const weeks = Math.ceil((end - gridStart) / (7 * DAY))
  const cells = Array.from({ length: weeks * 7 }, (_, i) => gridStart + i * DAY)
  const monthColumns = Array.from({ length: MONTH_COUNT }, (_, i) => {
    const ms = Date.UTC(year, endMonth - MONTH_COUNT + i, 1)
    return { label: MONTHS[new Date(ms).getUTCMonth()], column: Math.floor((ms - gridStart) / (7 * DAY)) + 1 }
  })

  return (
    <Card title="Prep activity">
      <div className="flex flex-wrap items-start justify-between gap-3 mb-4">
        <div>
          <p className="text-xl sm:text-2xl font-bold text-fg-primary tabular-nums">{total} <span className="text-base font-semibold text-fg-secondary">submissions in 12 months</span></p>
          <p className="mt-1 text-sm text-fg-secondary">Active days <strong className="text-fg-primary">{periodDays.length}</strong><span className="mx-2 text-fg-tertiary">·</span>All-time max streak <strong className="text-fg-primary">{best}</strong></p>
        </div>
        <select value={year} onChange={e => setYear(Number(e.target.value))} aria-label="Activity year"
          className="rounded-lg border border-border bg-surface-2 px-3 py-1.5 text-sm font-medium text-fg-primary">
          {years.map(y => <option key={y} value={y}>{y === currentYear ? `Current · ${y}` : y}</option>)}
        </select>
      </div>
      <div className="w-full min-w-0 pb-2">
          <div className="grid gap-[2px] sm:gap-[3px]" style={{ gridTemplateColumns: `repeat(${weeks}, minmax(0, 1fr))`, gridTemplateRows: 'repeat(7, auto)', gridAutoFlow: 'column' }}>
            {cells.map(ms => {
              if (ms < first || ms >= end) return <span key={ms} />
              const date = dateKey(ms)
              const n = counts.get(date) ?? 0
              const future = date > activity.today
              const description = `${date}: ${future ? 'future day' : `${n} submission${n === 1 ? '' : 's'}`}`
              return <span key={ms} title={description} aria-label={description}
                className={`aspect-square rounded-[3px] ${future ? 'bg-surface-2 opacity-45' : COLORS[shade(n)]} ${date === activity.today ? 'ring-1 ring-accent' : ''}`} />
            })}
          </div>
          <div className="grid mt-1.5" style={{ gridTemplateColumns: `repeat(${weeks}, minmax(0, 1fr))` }}>
            {monthColumns.map(({ label, column }) => <span key={label} className="text-[11px] text-fg-secondary" style={{ gridColumn: column, gridRow: 1 }}>{label}</span>)}
          </div>
      </div>
      <div className="mt-2 flex items-center gap-1 text-[11px] text-fg-tertiary">
        <span>Less</span>{COLORS.map((color, i) => <span key={i} className={`w-3 h-3 rounded-[3px] ${color}`} />)}<span>More</span>
      </div>
    </Card>
  )
}
