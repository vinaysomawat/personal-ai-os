import type { SupabaseClient } from '@supabase/supabase-js'
import { todayIST, prepDaysAgo, prepDayStartUtc, daysAgoIST } from '@/lib/date'
import { DEFAULT_PREFS, enabled, preferencesSchema, type GrowthPreferences, type GrowthRecord } from './model'
import { loanEffectiveRemainingMonths, loanOutstanding, runwayMonths } from '@/features/finance/calculations'

export async function getGrowthPreferences(db: SupabaseClient, userId: string): Promise<GrowthPreferences> {
  const { data, error } = await db.from('growth_preferences').select('settings').eq('user_id', userId).maybeSingle()
  // An installation awaiting the additive migration remains disabled.
  if (error?.code === '42P01' || error?.code === 'PGRST205') return DEFAULT_PREFS
  if (error) throw new Error('Could not load Growth settings')
  return preferencesSchema.parse(data?.settings ?? {})
}

export async function getGrowthRecords(db: SupabaseClient, userId: string): Promise<GrowthRecord[]> {
  const { data, error } = await db.from('growth_records').select('id,kind,title,body,data,status,occurred_on,source_key,created_at,updated_at')
    .eq('user_id', userId).order('occurred_on', { ascending: false }).order('created_at', { ascending: false }).limit(1000)
  if (error) throw new Error('Could not load Growth records')
  return (data ?? []) as GrowthRecord[]
}

export type LearningEvidence = { category: string; topics: string[]; rating: number | null; seen: string }
export type GrowthSnapshot = {
  date: string
  learning: LearningEvidence[]
  focus: { date: string; planned_minutes: number; actual_seconds: number | null; status: string; started_at: string; ended_at: string | null; paused_seconds: number }[]
  expenses: { date: string; amount: number; category: string; description: string | null }[]
  healthDays: number
  financialGoals: { name: string; target_amount: number; current_amount: number }[]
  finance: { liquid: number | null; averageSpend: number; runway: number | null; loans: { id: string; name: string; outstanding: number; emi: number }[] }
}

export async function loadGrowthSnapshot(db: SupabaseClient, userId: string, prefs: GrowthPreferences): Promise<GrowthSnapshot> {
  const snapshot: GrowthSnapshot = { date: todayIST(), learning: [], focus: [], expenses: [], healthDays: 0, financialGoals: [], finance: { liquid: null, averageSpend: 0, runway: null, loans: [] } }
  if (!prefs.enabled) return snapshot
  const learn = enabled(prefs, 'learning')
  const time = enabled(prefs, 'time')
  const money = enabled(prefs, 'finance')
  const health = enabled(prefs, 'health')
  const [questions, focus, expenses, goals, metrics, profile, loans] = await Promise.all([
    learn ? db.from('question_progress').select('last_seen_at,last_rating,question:coding_questions(category,topics)').eq('user_id', userId).gte('last_seen_at', prepDayStartUtc(29)).order('last_seen_at', { ascending: false }).limit(1000) : null,
    time ? db.from('prep_focus_sessions').select('date,planned_minutes,actual_seconds,status,started_at,ended_at,paused_seconds').eq('user_id', userId).gte('date', prepDaysAgo(6)).limit(1000) : null,
    money ? db.from('expenses').select('date,amount,category,description').eq('user_id', userId).gte('date', daysAgoIST(90)).limit(1000) : null,
    money ? db.from('financial_goals').select('name,target_amount,current_amount').eq('user_id', userId).limit(100) : null,
    health ? db.from('health_metrics').select('date').eq('user_id', userId).gte('date', prepDaysAgo(6)).limit(100) : null,
    money ? db.from('finance_profile').select('liquid_savings').eq('user_id', userId).maybeSingle() : null,
    money ? db.from('loans').select('id,name,emi,interest_rate,remaining_months,remaining_months_as_of').eq('user_id', userId).limit(100) : null,
  ])
  if ([questions, focus, expenses, goals, metrics, profile, loans].some(r => r?.error)) throw new Error('Growth evidence could not be loaded')
  snapshot.learning = (questions?.data ?? []).flatMap(row => {
    const q = row.question as unknown as { category: string; topics: string[] | null } | null
    return q && row.last_seen_at ? [{ category: q.category, topics: q.topics ?? [], rating: row.last_rating, seen: row.last_seen_at }] : []
  })
  snapshot.focus = (focus?.data ?? []) as GrowthSnapshot['focus']
  snapshot.expenses = (expenses?.data ?? []) as GrowthSnapshot['expenses']
  snapshot.financialGoals = (goals?.data ?? []) as GrowthSnapshot['financialGoals']
  const averageSpend = Math.round(snapshot.expenses.reduce((sum, e) => sum + Number(e.amount), 0) / 3)
  const liquid = profile?.data?.liquid_savings == null ? null : Number(profile.data.liquid_savings)
  snapshot.finance = { liquid, averageSpend, runway: runwayMonths(liquid, averageSpend), loans: (loans?.data ?? []).map(l => ({
    id: l.id, name: l.name, emi: Number(l.emi),
    outstanding: loanOutstanding({ ...l, remaining_months: loanEffectiveRemainingMonths(l, snapshot.date) }),
  })) }
  snapshot.healthDays = new Set((metrics?.data ?? []).map(r => r.date)).size
  return snapshot
}
