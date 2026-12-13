import type { SupabaseClient } from '@supabase/supabase-js'
import { loadPrepData } from '@/features/prep/core'
import { readinessTier } from '@/features/prep/war'
import { formatOf } from '@/features/prep/mock'

// Dashboard Hunt Hero (v4.0 §3): replaces Life Score + Quick Stats (Interview
// War Mode is always on). All deterministic — reuses Prep's own readiness/plan data.
export interface HuntHero {
  overall: number
  tier: { label: string; tone: 'good' | 'warn' | 'risk' }
  topBlocker: { label: string; score: number | null; gate: number } | null
  focusAreas: { key: string; label: string; score: number | null; href: string }[]
  laterAreas: { key: string; label: string; score: number | null; href: string }[]
  // Average of the last 5 reviewed mock rounds (/10), null before any.
  mockAvg: number | null
  interviewAvg: number | null
  interviewCount: number
  interviewOutcomes: { passed: number; rejected: number; recorded: number }
  mockByFormat: { key: string; label: string; average: number; count: number }[]
  // Revision queue topics due today or overdue.
  revisionDue: number
  blocks: { done: number; total: number }
}

export async function loadHuntHero(db: SupabaseClient, userId: string): Promise<HuntHero | null> {
  const prep = await loadPrepData(db, userId)
  const blocks = prep.session?.blocks ?? []
  const coreKeys = new Set(['js', 'ts', 'react', 'angular', 'css', 'a11y', 'perf', 'testing', 'browser', 'sysdesign', 'uicoding', 'dsa', 'behavioral', 'leadership'])
  const focusAreas = prep.readiness.filter(c => coreKeys.has(c.key)).sort((a, b) => (a.score ?? -1) - (b.score ?? -1)).slice(0, 3)
  const laterAreas = prep.readiness.filter(c => !coreKeys.has(c.key)).sort((a, b) => (a.score ?? -1) - (b.score ?? -1))
  const interviewRatings = prep.interviewPreps.map(p => p.debrief?.review?.rating).filter((n): n is number => typeof n === 'number').slice(0, 5)
  const debriefs = prep.interviewPreps.flatMap(p => p.debrief ? [p.debrief] : [])
  const mockGroups = new Map<string, number[]>()
  for (const round of prep.mockRounds) if (typeof round.review?.score === 'number') mockGroups.set(round.format, [...(mockGroups.get(round.format) ?? []), round.review.score])
  const mockByFormat = [...mockGroups].map(([key, scores]) => {
    const recent = scores.slice(0, 5)
    return { key, label: formatOf(key).label, average: Math.round(recent.reduce((s, n) => s + n, 0) / recent.length * 10) / 10, count: recent.length }
  }).sort((a, b) => b.count - a.count || a.label.localeCompare(b.label))
  return {
    overall: prep.war.coreOverall,
    tier: readinessTier(prep.war),
    topBlocker: prep.war.coreBlockers[0] ?? null,
    focusAreas,
    laterAreas,
    mockAvg: prep.war.mockAvg,
    interviewAvg: interviewRatings.length ? Math.round(interviewRatings.reduce((s, n) => s + n, 0) / interviewRatings.length * 10) / 10 : null,
    interviewCount: interviewRatings.length,
    interviewOutcomes: { passed: debriefs.filter(d => d.outcome === 'passed').length, rejected: debriefs.filter(d => d.outcome === 'rejected').length, recorded: debriefs.length },
    mockByFormat,
    revisionDue: prep.revision.filter(r => r.status === 'overdue' || r.status === 'today').length,
    blocks: { done: blocks.filter(b => b.done).length, total: blocks.length },
  }
}
