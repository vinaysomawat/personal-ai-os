'use server'

import { createClient } from '@/lib/supabase/server'
import { getAiBudgetLimits, type AITask } from '@/lib/ai-gateway'
import { TASK_MODULE, TASK_MODULE_LABEL } from '@/lib/ai-task-modules'
import { getCronJobHealth, type CronJobHealth } from '@/lib/cron-log'
import { todayIST, istMidnightUtc, istDateStrToUtcMidnight } from '@/lib/date'

export async function getAiBudgetStatus() {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  const { dailyBudget, monthlyBudget } = await getAiBudgetLimits()
  if (!user) return { dailyBudget, monthlyBudget, spentToday: 0, spentThisMonth: 0, spendByTask: [] as { task: string; cost: number }[], spendByModule: [] as { module: string; cost: number }[] }

  const todayStart = istMidnightUtc()
  const monthStart = istDateStrToUtcMidnight(todayIST().slice(0, 7) + '-01')

  const { data } = await supabase
    .from('ai_usage_logs')
    .select('task, estimated_cost_usd, created_at')
    .eq('user_id', user.id)
    .gte('created_at', monthStart)

  const rows = data ?? []
  const spentThisMonth = rows.reduce((s, r) => s + Number(r.estimated_cost_usd), 0)
  const spentToday = rows.filter(r => (r.created_at as string) >= todayStart).reduce((s, r) => s + Number(r.estimated_cost_usd), 0)

  // This month's spend grouped by task — turns "you spent $1.86" into "you
  // spent $1.86, mostly on X" (deterministic aggregation, no AI).
  const byTask = new Map<string, number>()
  for (const r of rows) {
    byTask.set(r.task, (byTask.get(r.task) ?? 0) + Number(r.estimated_cost_usd))
  }
  const spendByTask = [...byTask.entries()]
    .map(([task, cost]) => ({ task, cost }))
    .sort((a, b) => b.cost - a.cost)

  // Same spend, regrouped by module (TASK_MODULE) instead of raw task name —
  // "Prep cost $X this month" is more actionable than a flat task list.
  const byModule = new Map<string, number>()
  for (const r of rows) {
    const mod = TASK_MODULE[r.task as AITask] ?? 'shared'
    byModule.set(mod, (byModule.get(mod) ?? 0) + Number(r.estimated_cost_usd))
  }
  const spendByModule = [...byModule.entries()]
    .map(([mod, cost]) => ({ module: TASK_MODULE_LABEL[mod as keyof typeof TASK_MODULE_LABEL] ?? mod, cost }))
    .sort((a, b) => b.cost - a.cost)

  return { dailyBudget, monthlyBudget, spentToday, spentThisMonth, spendByTask, spendByModule }
}

export async function getSystemHealth(): Promise<CronJobHealth[]> {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return []
  return getCronJobHealth(supabase)
}
