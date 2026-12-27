import { addDays, mastery, nextOccurrence, unionSeconds, type GrowthPreferences, type GrowthRecord, enabled } from './model'
import type { GrowthSnapshot } from './core'

export type Recommendation = { fingerprint: string; title: string; domain: string; evidence: string; href: string }
export function recommendations(s: GrowthSnapshot, p: GrowthPreferences, records: GrowthRecord[]): Recommendation[] {
  if (!enabled(p, 'intelligence')) return []
  const out: Recommendation[] = []
  const weak = s.learning.filter(q => q.rating !== null && q.rating < 7).slice(0, 1)[0]
  if (weak) out.push({ fingerprint: `learning:${weak.category}:${weak.seen.slice(0, 10)}`, title: 'Revisit a weak answer', domain: 'Learning', evidence: `${weak.category}: latest rating ${weak.rating}/10 on ${weak.seen.slice(0, 10)}`, href: '/prep?tab=questions&cat=' + encodeURIComponent(weak.category) })
  if (enabled(p, 'finance') && s.finance.runway !== null && s.finance.runway < 3) {
    out.push({ fingerprint: `runway:${Math.floor(s.finance.runway)}:${s.date.slice(0, 7)}`, title: 'Review your cash runway', domain: 'Finance', evidence: `Estimated ${s.finance.runway} months using recorded 90-day spending; check completeness.`, href: '/finance' })
  }
  for (const r of records.filter(r => r.kind === 'obligation' && (r.status === 'open' || (r.status === 'snoozed' && String(r.data.snoozedUntil) <= s.date)) && r.occurred_on <= addDays(s.date, 7)).slice(0, 2)) {
    if (enabled(p, 'admin')) out.push({ fingerprint: `obligation:${r.id}:${r.occurred_on}`, title: r.title, domain: 'Admin', evidence: `Due ${r.occurred_on}`, href: '/growth?tab=admin' })
  }
  const commitment = records.find(r => r.kind === 'commitment' && r.data.reminder === true &&
    (r.status === 'open' || (r.status === 'snoozed' && String(r.data.snoozedUntil) <= s.date)) &&
    r.occurred_on <= addDays(s.date, 7))
  if (commitment && enabled(p, 'family')) out.push({ fingerprint: `commitment:${commitment.id}:${commitment.occurred_on}`, title: 'Review a commitment', domain: 'Family', evidence: `Scheduled ${commitment.occurred_on}`, href: '/growth?tab=life' })
  const decision = records.find(r => r.kind === 'decision' && r.status === 'open' && String(r.data.reviewDate) <= s.date)
  if (decision) out.push({ fingerprint: `decision:${decision.id}`, title: 'Review a decision', domain: 'Decisions', evidence: `Review due ${decision.data.reviewDate}`, href: '/growth?tab=overview' })
  const goal = records.find(r => r.kind === 'goal' && r.status === 'open' && typeof r.data.horizon === 'string' && r.data.horizon <= s.date)
  if (goal) out.push({ fingerprint: `goal:${goal.id}:${goal.data.horizon}`, title: 'Review a goal', domain: 'Goals', evidence: `Target date ${goal.data.horizon}`, href: '/growth?tab=overview' })
  const feedback = new Set(records.filter(r => r.kind === 'recommendation' && ['accepted', 'dismissed', 'done', 'snoozed'].includes(r.status) && (!r.data.until || String(r.data.until) >= s.date)).map(r => r.data.fingerprint))
  return out.filter(r => !feedback.has(r.fingerprint)).slice(0, 3)
}

export function learningMap(s: GrowthSnapshot, records: GrowthRecord[]) {
  const groups = new Map<string, { ratings: (number | null)[]; seen: string[]; category: string }>()
  for (const q of s.learning) for (const topic of q.topics.length ? q.topics : [q.category]) {
    const g = groups.get(topic) ?? { ratings: [], seen: [], category: q.category }
    g.ratings.push(q.rating); g.seen.push(q.seen); groups.set(topic, g)
  }
  const assessed = [...groups].map(([topic, g]) => ({ topic, category: g.category, ...mastery(g.ratings, g.seen[0] ?? null) }))
  const custom = records.filter(r => r.kind === 'topic').map(r => ({ topic: r.title, category: '', ...mastery([], null) }))
  return [...assessed, ...custom].sort((a, b) => a.topic.localeCompare(b.topic))
}

export function timeSummary(s: GrowthSnapshot) {
  const completed = s.focus.filter(f => f.status === 'completed' && f.ended_at && f.actual_seconds !== null)
  const intervals = completed.map(f => ({ start: Date.parse(f.started_at) / 1000, end: Date.parse(f.ended_at!) / 1000 }))
  const wall = unionSeconds(intervals)
  const spans = intervals.reduce((n, x) => n + Math.max(0, x.end - x.start), 0)
  const actual = completed.reduce((n, x) => n + Math.max(0, x.actual_seconds ?? 0), 0)
  return { measuredMinutes: Math.round(Math.max(0, Math.min(wall, actual - Math.max(0, spans - wall))) / 60), plannedMinutes: s.focus.reduce((n, x) => n + x.planned_minutes, 0), sessions: completed.length, overlaps: spans > wall }
}

export function recurringCandidates(s: GrowthSnapshot) {
  const groups = new Map<string, typeof s.expenses>()
  for (const e of s.expenses) {
    if (!e.description?.trim() || Number(e.amount) <= 0 || e.category === 'EMIs') continue
    const key = e.category + ':' + e.description.trim().toLowerCase()
    const group = groups.get(key)
    if (group) group.push(e)
    else groups.set(key, [e])
  }
  return [...groups.values()].flatMap(rows => {
    const months = new Set(rows.map(r => r.date.slice(0, 7)))
    const sorted = [...rows].sort((a, b) => b.date.localeCompare(a.date))
    const latest = sorted[0]
    if (months.size < 3 || sorted.some(r => Math.abs(Number(r.amount) - Number(latest.amount)) > Number(latest.amount) * 0.1)) return []
    return [{ label: latest.description!, amount: Number(latest.amount), estimated: nextOccurrence(latest.date, 'monthly'), months: months.size }]
  }).slice(0, 5)
}

export function opportunityMatches(records: GrowthRecord[], p: GrowthPreferences, today: string) {
  const terms = [p.targetRoles, p.targetSkills, p.location].flatMap(s => s.toLowerCase().split(',').map(t => t.trim()).filter(Boolean))
  return records.filter(r => r.kind === 'opportunity' && r.status === 'open' && (!r.data.expires || String(r.data.expires) >= today))
    .map(r => {
      const text = [r.title, r.data.skills, r.data.location, r.data.organization].join(' ').toLowerCase()
      const matches = terms.filter(t => text.includes(t))
      // Only a plain numeric annual INR amount is comparable. Other formats
      // remain unknown rather than being guessed.
      const salary = /^\d+(?:\.\d+)?$/.test(String(r.data.salary ?? '')) ? Number(r.data.salary) : null
      return { record: r, matches, salary, stale: r.occurred_on < addDays(today, -30) }
    }).filter(r => !r.stale && (r.salary === null || r.salary >= p.minimumSalary))
    .sort((a, b) => b.matches.length - a.matches.length || b.record.occurred_on.localeCompare(a.record.occurred_on)).slice(0, 5)
}

export function weeklySnapshot(s: GrowthSnapshot, p: GrowthPreferences, records: GrowthRecord[]) {
  const start = addDays(s.date, -6)
  const sections: string[] = []
  if (enabled(p, 'learning')) sections.push(`Learning: ${s.learning.filter(q => q.seen.slice(0, 10) >= start).length} recorded answers in the last 7 days.`)
  if (enabled(p, 'time')) { const t = timeSummary(s); sections.push(`Focus: ${t.measuredMinutes} measured minutes across ${t.sessions} completed sessions; ${t.plannedMinutes} planned minutes.`) }
  if (enabled(p, 'finance')) sections.push(`Finance: ${s.financialGoals.length} recorded financial goals. Expenses available for ${s.date.slice(0, 7)}.`)
  if (enabled(p, 'health')) sections.push(s.healthDays ? `Health: metrics recorded on ${s.healthDays} days.` : 'Health: insufficient recorded data.')
  if (enabled(p, 'family')) sections.push(`Family: ${records.filter(r => r.kind === 'commitment' && r.status === 'open').length} open commitments.`)
  if (enabled(p, 'admin')) sections.push(`Admin: ${records.filter(r => r.kind === 'obligation' && r.status === 'open' && r.occurred_on <= s.date).length} obligations due or overdue.`)
  return { period: `${start} to ${s.date}`, sections, priorities: recommendations(s, p, records).map(r => r.title), reflection: 'What would you continue, change, or defer next week?' }
}
