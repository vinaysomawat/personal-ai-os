'use client'

import { useState, useOptimistic, useTransition } from 'react'
import Card from '@/components/Card'
import ConfirmDialog from '@/components/ConfirmDialog'
import Modal, { modalLabelClass, modalInputClass, modalSelectClass, modalCancelButtonClass, modalSaveButtonClass } from '@/components/Modal'
import FieldError from '@/components/FieldError'
import { signout } from '@/app/login/actions'
import { todayIST } from '@/lib/date'
import { addReminder, toggleReminder, deleteReminder, exportAllData } from '../actions'
import { REMINDER_MODULES } from '../types'
import type { Reminder, ReminderSlot } from '../types'
import type { CronJobHealth } from '@/lib/cron-log'
import { useEscapeKey } from '@/lib/use-escape-key'
import { TASK_LABEL } from '@/lib/ai-task-modules'
import PageHeader from '@/components/PageHeader'
import { GrowthSettings } from '@/features/growth/components/GrowthSettings'
import { guard } from '@/lib/guard'

const MODULE_LABEL: Record<string, string> = {
  planner: 'Daily', finance: 'Finance', health: 'Health',
  learning: 'Learning', coding: 'Coding',
}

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
  email: string | null
  initialReminders: Reminder[]
  aiBudget: { dailyBudget: number; monthlyBudget: number; spentToday: number; spentThisMonth: number; spendByTask: { task: string; cost: number }[]; spendByModule: { module: string; cost: number }[] }
  systemHealth: CronJobHealth[]
}

export default function SettingsView({ email, initialReminders, aiBudget, systemHealth }: Props) {
  const [showForm, setShowForm] = useState(false)
  useEscapeKey(() => setShowForm(false))
  const [label, setLabel] = useState('')
  const [slot, setSlot] = useState<ReminderSlot>('morning')
  const [module, setModule] = useState('planner')
  const [, startTransition] = useTransition()

  const [reminders, updateReminders] = useOptimistic(
    initialReminders,
    (state: Reminder[], action: { type: 'add' | 'delete' | 'toggle'; payload: Reminder | { id: string } | { id: string; active: boolean } }) => {
      if (action.type === 'add') return [action.payload as Reminder, ...state]
      if (action.type === 'delete') return state.filter(r => r.id !== (action.payload as { id: string }).id)
      if (action.type === 'toggle') {
        const p = action.payload as { id: string; active: boolean }
        return state.map(r => r.id === p.id ? { ...r, active: p.active } : r)
      }
      return state
    }
  )

  const [labelInvalid, setLabelInvalid] = useState(false)

  const handleAdd = () => {
    if (!label.trim()) { setLabelInvalid(true); return }
    const text = label.trim()
    const optimistic: Reminder = {
      id: `temp-${Date.now()}`, user_id: '', module, label: text, slot, active: true, created_at: new Date().toISOString(),
    }
    setLabel('')
    setShowForm(false)
    startTransition(guard(async () => {
      updateReminders({ type: 'add', payload: optimistic })
      await addReminder(text, slot, module)
    }))
  }

  const handleDelete = (id: string) => {
    startTransition(guard(async () => {
      updateReminders({ type: 'delete', payload: { id } })
      await deleteReminder(id)
    }))
  }

  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null)
  const confirmDelete = () => {
    if (!confirmDeleteId) return
    handleDelete(confirmDeleteId)
    setConfirmDeleteId(null)
  }

  const handleToggle = (id: string, active: boolean) => {
    startTransition(guard(async () => {
      updateReminders({ type: 'toggle', payload: { id, active } })
      await toggleReminder(id, active)
    }))
  }

  const [exporting, setExporting] = useState(false)

  const handleExport = async () => {
    if (exporting) return
    setExporting(true)
    try {
      const data = await exportAllData()
      const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' })
      const url = URL.createObjectURL(blob)
      const a = document.createElement('a')
      a.href = url
      a.download = `personal-os-export-${todayIST()}.json`
      document.body.appendChild(a)
      a.click()
      a.remove()
      URL.revokeObjectURL(url)
    } finally {
      setExporting(false)
    }
  }

  const dailyPct = aiBudget.dailyBudget > 0 ? Math.min(100, (aiBudget.spentToday / aiBudget.dailyBudget) * 100) : 0
  const monthlyPct = aiBudget.monthlyBudget > 0 ? Math.min(100, (aiBudget.spentThisMonth / aiBudget.monthlyBudget) * 100) : 0

  const sortedHealth = [...systemHealth].sort((a, b) => STATUS_ORDER[a.status] - STATUS_ORDER[b.status])
  const staleCount = systemHealth.filter(h => h.status === 'stale').length

  return (
    <div className="app-screen">
      <PageHeader title="Settings" />
      <GrowthSettings />
      <Card title="Account">
        <div className="flex items-center justify-between gap-3">
          <p className="text-[13px] text-fg-secondary">{email ?? 'Not signed in'}</p>
          <div className="flex items-center gap-2 shrink-0">
            <button onClick={handleExport} disabled={exporting} className="px-3.5 py-[7px] rounded-[7px] border border-border-strong text-[12.5px] text-fg-primary hover:bg-surface-2 disabled:opacity-50 transition-colors">
              {exporting ? 'Exporting...' : 'Export as JSON'}
            </button>
            <form action={signout}>
              <button type="submit" className="px-3.5 py-[7px] rounded-[7px] border border-border-strong text-[12.5px] text-fg-secondary hover:bg-surface-2 transition-colors">
                Sign out
              </button>
            </form>
          </div>
        </div>
        <p className="text-xs text-fg-tertiary mt-2.5">Signed in via Supabase. Export downloads a single JSON file — career profile, expenses, loans, investments, health metrics, workouts, reminders and more.</p>
      </Card>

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

      <Card title="Reminders" action={
        <button onClick={() => setShowForm(true)} className="px-3 py-[7px] rounded-[7px] bg-accent text-white text-xs font-semibold hover:bg-accent/80 transition-colors">
          + New Reminder
        </button>
      }>
        <p className="text-xs text-fg-tertiary mb-3">Delivered via Telegram at the morning briefing (~8:30am IST) or evening check-in (~8pm IST).</p>
        {reminders.length === 0 ? (
          <div className="text-center py-5">
            <div className="text-xl mb-1.5">🔔</div>
            <p className="text-[13px] text-fg-tertiary">No reminders set yet.</p>
          </div>
        ) : (
          <ul className="space-y-2">
            {reminders.map(r => (
              <li key={r.id} className="flex items-center gap-2.5 bg-surface-2 rounded-[10px] px-3.5 py-2.5 text-[13px]">
                <button onClick={() => handleToggle(r.id, !r.active)} aria-label={r.active ? 'Deactivate' : 'Activate'} title={r.active ? 'Deactivate' : 'Activate'} className="shrink-0 text-[15px] leading-none">
                  {r.active ? '🔔' : '🔕'}
                </button>
                <span className={`flex-1 ${r.active ? 'text-fg-primary' : 'text-fg-tertiary'}`}>{r.label}</span>
                <span className="text-fg-tertiary text-xs whitespace-nowrap">{MODULE_LABEL[r.module] ?? r.module} · {r.slot === 'morning' ? 'Morning' : 'Evening'}</span>
                <button onClick={() => setConfirmDeleteId(r.id)} aria-label="Delete reminder" className="shrink-0 text-fg-quaternary hover:text-risk transition-colors text-xs leading-none p-0.5">
                  ✕
                </button>
              </li>
            ))}
          </ul>
        )}
      </Card>

      {showForm && (
        <Modal title="New Reminder" onClose={() => setShowForm(false)}>
          <form className="flex flex-col gap-3.5" onSubmit={e => { e.preventDefault(); handleAdd() }}>
            <div>
              <label className={modalLabelClass}>Label</label>
              <input value={label} onChange={e => { setLabel(e.target.value); setLabelInvalid(false) }} placeholder="e.g. Log weight" autoFocus
                className={modalInputClass(labelInvalid)} />
              <FieldError show={labelInvalid} />
            </div>
            <div>
              <label className={modalLabelClass}>Module</label>
              <select value={module} onChange={e => setModule(e.target.value)} className={modalSelectClass}>
                {REMINDER_MODULES.map(m => <option key={m} value={m}>{MODULE_LABEL[m]}</option>)}
              </select>
            </div>
            <div className="flex gap-2.5">
              <button type="button" onClick={() => setSlot('morning')}
                className={`flex-1 rounded-[8px] px-3 py-[9px] text-[13px] text-fg-primary transition-colors ${slot === 'morning' ? 'bg-accent-soft border border-accent-border' : 'bg-surface-2 border border-surface-3'}`}>
                🔔 Morning
              </button>
              <button type="button" onClick={() => setSlot('evening')}
                className={`flex-1 rounded-[8px] px-3 py-[9px] text-[13px] text-fg-primary transition-colors ${slot === 'evening' ? 'bg-accent-soft border border-accent-border' : 'bg-surface-2 border border-surface-3'}`}>
                🔕 Evening
              </button>
            </div>
            <div className="flex justify-end gap-2.5 mt-1.5">
              <button type="button" onClick={() => setShowForm(false)} className={modalCancelButtonClass}>Cancel</button>
              <button type="submit" disabled={!label.trim()} className={modalSaveButtonClass}>Save</button>
            </div>
          </form>
        </Modal>
      )}

      {confirmDeleteId && (() => {
        const r = reminders.find(r => r.id === confirmDeleteId)
        return (
          <ConfirmDialog
            title="Delete reminder?"
            description={r ? `"${r.label}" will be permanently removed.` : 'This reminder will be permanently removed.'}
            onConfirm={confirmDelete}
            onCancel={() => setConfirmDeleteId(null)}
          />
        )
      })()}
    </div>
  )
}
