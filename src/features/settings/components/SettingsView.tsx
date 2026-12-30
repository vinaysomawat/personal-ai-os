'use client'

import Card from '@/components/Card'
import type { CronJobHealth } from '@/lib/cron-log'
import { TASK_LABEL } from '@/lib/ai-task-modules'
import PageHeader from '@/components/PageHeader'

const JOB_LABEL: Record<string, string> = {
  'monthly-digest': 'Monthly Digest', 'weekly-digest': 'Weekly Digest',
  'cron-health-check': 'Cron Health Check',
  'astrology-daily': 'Astrology Daily',
  'reminders-morning': 'Reminders (9am)',
  'reminders-evening': 'Reminders (9:30pm)',
}
// Title-cased fallback so a job added to EXPECTED_CRON_JOBS without a label
// here still reads like the others instead of a raw kebab-case id.
const jobLabel = (job: string): string => JOB_LABEL[job] ?? job.split('-').map(w => w[0].toUpperCase() + w.slice(1)).join(' ')

const STATUS_ORDER: Record<CronJobHealth['status'], number> = { stale: 0, 'never-seen': 1, healthy: 2 }

function fmtUsd(n: number): string {
  if (n === 0) return '0.00'
  if (n < 0.01) return n.toFixed(4)
  return n.toFixed(2)
}

function fmtRelativeTime(iso: string): string {
  const diffMs = Date.now() - new Date(iso).getTime()
  const hours = Math.floor(diffMs / (60 * 60 * 1000))
  if (hours < 1) return 'just now'
  if (hours < 24) return `${hours}h ago`
  const days = Math.floor(hours / 24)
  return `${days}d ago`
}

function barColor(pct: number): string {
  if (pct >= 90) return 'bg-risk'
  if (pct >= 70) return 'bg-warn'
  return 'bg-accent'
}

interface Props {
  aiBudget: { dailyBudget: number; monthlyBudget: number; spentToday: number; spentThisMonth: number; spendByTask: { task: string; cost: number }[]; spendByModule: { module: string; cost: number }[] }
  systemHealth: CronJobHealth[]
}

export default function SettingsView({ aiBudget, systemHealth }: Props) {
  const dailyPct = aiBudget.dailyBudget > 0 ? Math.min(100, (aiBudget.spentToday / aiBudget.dailyBudget) * 100) : 0
  const monthlyPct = aiBudget.monthlyBudget > 0 ? Math.min(100, (aiBudget.spentThisMonth / aiBudget.monthlyBudget) * 100) : 0

  const sortedHealth = [...systemHealth].sort((a, b) => STATUS_ORDER[a.status] - STATUS_ORDER[b.status])
  const staleCount = systemHealth.filter(h => h.status === 'stale').length

  return (
    <div className="app-screen">
      <PageHeader title="Settings" />
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-[var(--grid-gap)] items-start">
        <Card title="AI Budget">
          <div className="space-y-3">
            {/* Plan-style usage card (the life app's Configuration): spend this
                month on the right, a "% left" meter per ceiling. */}
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0">
                <p className="text-[13px] font-semibold text-fg-primary">Anthropic API · AI Gateway</p>
                <p className="text-[11.5px] text-fg-tertiary">${fmtUsd(aiBudget.dailyBudget)}/day · ${fmtUsd(aiBudget.monthlyBudget)}/month ceilings</p>
              </div>
              <div className="text-right shrink-0">
                <p className="text-[19px] font-bold tabular-nums leading-none text-fg-primary">${fmtUsd(aiBudget.spentThisMonth)}</p>
                <p className="text-[10.5px] text-fg-tertiary mt-0.5">this month</p>
              </div>
            </div>
            <div className="grid grid-cols-2 gap-3">
              {[{ label: 'Today', pct: dailyPct, spent: aiBudget.spentToday }, { label: 'This month', pct: monthlyPct, spent: aiBudget.spentThisMonth }].map(m => (
                <div key={m.label}>
                  <div className="flex items-baseline justify-between text-[11.5px] mb-1">
                    <span className="text-fg-secondary">{m.label} · ${fmtUsd(m.spent)}</span>
                    <span className={`font-semibold tabular-nums ${m.pct >= 80 ? 'text-warn' : 'text-fg-secondary'}`}>{Math.max(0, 100 - Math.round(m.pct))}% left</span>
                  </div>
                  <div className="h-1 bg-surface-2 rounded-full overflow-hidden">
                    <div className={`h-full rounded-full transition-all ${barColor(m.pct)}`} style={{ width: `${m.pct}%` }} />
                  </div>
                </div>
              ))}
            </div>
            <p className="text-[11px] text-fg-tertiary">Set by AI_DAILY_BUDGET_USD / AI_MONTHLY_BUDGET_USD; at the ceiling AI features answer with a friendly fallback instead of erroring.</p>
            {aiBudget.spendByModule.length > 0 && (
              <div className="pt-1 border-t border-surface-3">
                <p className="text-[11px] font-bold text-fg-tertiary uppercase tracking-[0.4px] mb-2 mt-3">Spend by module</p>
                <ul className="space-y-1.5">
                  {aiBudget.spendByModule.map(({ module, cost }) => (
                    <li key={module} className="flex items-center justify-between text-[12.5px]">
                      <span className="text-fg-secondary">{module}</span>
                      <span className="text-fg-tertiary tabular-nums">${fmtUsd(cost)}</span>
                    </li>
                  ))}
                </ul>
              </div>
            )}
            {aiBudget.spendByTask.length > 0 && (
              <div className="pt-1 border-t border-surface-3">
                <p className="text-[11px] font-bold text-fg-tertiary uppercase tracking-[0.4px] mb-2 mt-3">Top spend by feature</p>
                <ul className="space-y-1.5">
                  {aiBudget.spendByTask.slice(0, 5).map(({ task, cost }) => (
                    <li key={task} className="flex items-center justify-between text-[12.5px]">
                      <span className="text-fg-secondary">{TASK_LABEL[task as keyof typeof TASK_LABEL] ?? task}</span>
                      <span className="text-fg-tertiary tabular-nums">${fmtUsd(cost)}</span>
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </div>
        </Card>

        <Card title="System Health" action={
          <span className={`text-[11px] font-bold px-2.5 py-[3px] rounded-[6px] ${staleCount > 0 ? 'bg-risk-soft text-risk' : 'bg-good-soft text-good'}`}>
            {staleCount > 0 ? `${staleCount} stale` : 'All healthy'}
          </span>
        }>
          <p className="text-[11px] text-fg-tertiary mb-2">Scheduled jobs (Vercel Cron) — last confirmed run, and whether it&apos;s within its expected cadence.</p>
          {/* Tiles with a status-coloured left border (the life app's data-source tiles). */}
          <ul className="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
            {sortedHealth.map(h => (
              <li key={h.job} className={`rounded-[8px] border border-surface-3 border-l-[3px] px-2.5 py-1.5 ${h.status === 'healthy' ? 'border-l-good' : h.status === 'stale' ? 'border-l-risk' : 'border-l-border-strong'}`}>
                <p className="text-[12.5px] font-semibold text-fg-primary truncate">{jobLabel(h.job)}</p>
                <p className={`text-[11px] ${h.status === 'stale' ? 'text-risk font-semibold' : 'text-fg-tertiary'}`}>
                  {h.status === 'stale' ? 'stale · ' : ''}{h.lastRun ? fmtRelativeTime(h.lastRun) : 'never run yet'}
                </p>
              </li>
            ))}
          </ul>
        </Card>
      </div>

    </div>
  )
}
