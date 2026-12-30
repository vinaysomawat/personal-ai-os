'use client'

import { useState } from 'react'
import { ChevronLeft, ChevronRight, Plus, Pencil, Check } from 'lucide-react'
import Card from '@/components/Card'
import Modal, { modalLabelClass, modalInputClass, modalSelectClass, modalSaveButtonClass, modalCancelButtonClass } from '@/components/Modal'
import ConfirmDialog from '@/components/ConfirmDialog'
import { useEscapeKey } from '@/lib/use-escape-key'
import { calendarDays, monthOffset, occurrencesForMonth, type PaymentSchedule, type PaymentKind, type PaymentRecurrence, type PaymentMark } from '../payment-calendar'
import { savePaymentSchedule, deletePaymentSchedule, setPaymentPaid } from '../payment-actions'
import type { Loan } from '../types'

export interface PaymentCalendarData {
  schedules: PaymentSchedule[]
  marks: PaymentMark[]
  available: boolean
  today: string
}

const money = (n: number) => new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', maximumFractionDigits: 2 }).format(n)
const monthLabel = (month: string) => new Date(month + '-01T00:00:00Z').toLocaleDateString('en-IN', { month: 'long', year: 'numeric', timeZone: 'UTC' })
const kindLabel: Record<PaymentKind, string> = { credit_card: 'Credit card bill', home_loan: 'Home loan', emi: 'EMI', bill: 'Bill', other: 'Other payment' }
const kindColor: Record<PaymentKind, string> = { credit_card: 'bg-accent-soft text-accent', home_loan: 'bg-warn-soft text-warn', emi: 'bg-warn-soft text-warn', bill: 'bg-accent-soft text-accent', other: 'bg-surface-2 text-fg-secondary' }

export default function PaymentCalendar({ data, loans }: { data: PaymentCalendarData; loans: Loan[] }) {
  const [month, setMonth] = useState(data.today.slice(0, 7))
  const [selected, setSelected] = useState(data.today)
  const [editor, setEditor] = useState<PaymentSchedule | 'new' | null>(null)
  const [draft, setDraft] = useState<Omit<PaymentSchedule, 'id'>>({ name: '', kind: 'bill', amount: 0, first_due: data.today, recurrence: 'monthly', end_date: null, loan_id: null })
  const [deleting, setDeleting] = useState<PaymentSchedule | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  useEscapeKey(() => { if (!busy) { setEditor(null); setDeleting(null); setError(null) } })

  const occurrences = occurrencesForMonth(data.schedules, data.marks, month)
  const byDate = new Map<string, typeof occurrences>()
  for (const item of occurrences) byDate.set(item.date, [...(byDate.get(item.date) ?? []), item])
  const total = occurrences.reduce((sum, p) => sum + Number(p.schedule.amount), 0)
  const outstanding = occurrences.filter(p => !p.paid).reduce((sum, p) => sum + Number(p.schedule.amount), 0)

  function changeMonth(next: string) {
    setMonth(next)
    setSelected(next === data.today.slice(0, 7) ? data.today : next + '-01')
  }
  function openEditor(schedule?: PaymentSchedule) {
    setError(null)
    setDraft(schedule ? { name: schedule.name, kind: schedule.kind, amount: Number(schedule.amount), first_due: schedule.first_due, recurrence: schedule.recurrence, end_date: schedule.end_date, loan_id: schedule.loan_id }
      : { name: '', kind: 'bill', amount: 0, first_due: data.today, recurrence: 'monthly', end_date: null, loan_id: null })
    setEditor(schedule ?? 'new')
  }
  function linkLoan(id: string) {
    const loan = loans.find(l => l.id === id)
    setDraft(d => loan ? { ...d, loan_id: loan.id, name: loan.name, amount: Number(loan.emi), kind: d.kind === 'home_loan' ? 'home_loan' : 'emi', recurrence: 'monthly' } : { ...d, loan_id: null })
  }
  async function run(action: () => Promise<void>, after?: () => void) {
    setBusy(true)
    setError(null)
    try { await action(); after?.() }
    catch (e) { setError(e instanceof Error ? e.message : 'Could not save payment.') }
    finally { setBusy(false) }
  }

  return <div className="space-y-[var(--grid-gap)]">
    <Card title="Payment calendar" action={<button className={modalSaveButtonClass} disabled={!data.available} onClick={() => openEditor()}><Plus size={14} /> Add payment</button>}>
      {!data.available && <p role="alert" className="text-sm text-warn">Apply the finance payment calendar database migration to enable schedules.</p>}
      <div className="flex flex-wrap items-center justify-between gap-3 mb-3">
        <div className="flex items-center gap-2">
          <button className={modalCancelButtonClass} aria-label="Previous month" onClick={() => changeMonth(monthOffset(month, -1))}><ChevronLeft size={16} /></button>
          <h2 className="min-w-32 text-center font-semibold text-fg-primary">{monthLabel(month)}</h2>
          <button className={modalCancelButtonClass} aria-label="Next month" onClick={() => changeMonth(monthOffset(month, 1))}><ChevronRight size={16} /></button>
        </div>
        <button className={modalCancelButtonClass} onClick={() => changeMonth(data.today.slice(0, 7))}>Today</button>
      </div>
      <div className="grid grid-cols-7 gap-1 sm:gap-2">
        {['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].map(day => <div key={day} className="text-center text-xs text-fg-tertiary">{day}</div>)}
        {calendarDays(month).map(date => {
          const payments = byDate.get(date) ?? []
          const outside = !date.startsWith(month)
          return <button key={date} type="button" disabled={outside} aria-pressed={selected === date}
            aria-label={`${date}, ${payments.length} payments`}
            onClick={() => setSelected(date)}
            className={`min-h-12 sm:min-h-16 rounded-lg border p-1.5 text-left flex flex-col justify-between gap-1 text-xs ${outside ? 'opacity-30 border-transparent' : selected === date ? 'border-accent bg-accent-soft' : 'border-border bg-surface-1 hover:bg-surface-2'} ${date === data.today ? 'font-bold text-accent' : 'text-fg-secondary'}`}>
            <span>{Number(date.slice(8))}</span>
            <span className="flex flex-wrap gap-1">{payments.map(p => <span key={p.schedule.id} className={`h-2 w-2 rounded-full ${p.paid ? 'bg-good' : p.date < data.today ? 'bg-risk' : 'bg-accent'}`} />)}</span>
          </button>
        })}
      </div>
      <div className="mt-3 rounded-lg bg-surface-2 px-3 py-2">
        <p className="text-xs font-semibold text-fg-secondary">{selected}</p>
        {(byDate.get(selected) ?? []).length ? <ul className="mt-1 space-y-1">
          {(byDate.get(selected) ?? []).map(p => <li key={p.schedule.id} className="flex flex-wrap items-center gap-2 text-sm text-fg-primary">
            <span>{p.schedule.name}</span><span className="text-fg-secondary">{money(Number(p.schedule.amount))}</span>
            {p.paid && <span className="text-xs text-good">Paid</span>}
          </li>)}
        </ul> : <p className="text-xs text-fg-tertiary mt-1">No payments due.</p>}
      </div>
      <div className="flex flex-wrap gap-4 mt-3 text-xs text-fg-tertiary">
        <span className="flex items-center gap-1"><i className="h-2 w-2 rounded-full bg-accent" /> Due</span>
        <span className="flex items-center gap-1"><i className="h-2 w-2 rounded-full bg-risk" /> Overdue</span>
        <span className="flex items-center gap-1"><i className="h-2 w-2 rounded-full bg-good" /> Paid</span>
      </div>
    </Card>

    <Card title="Payments this month" action={<span className="text-xs text-fg-secondary">{money(outstanding)} unpaid of {money(total)}</span>}>
      {occurrences.length === 0 ? <p className="text-sm text-fg-tertiary py-2">No payments scheduled for this month. Add an EMI or bill to get started.</p> :
        <ul className="divide-y divide-border">
          {occurrences.map(p => <li key={p.schedule.id} className={`flex flex-wrap items-center gap-2 py-2 ${selected === p.date ? 'bg-accent-soft rounded-lg px-2' : ''}`}>
            <span className="text-xs text-fg-tertiary tabular-nums w-20">{p.date}</span>
            <span className={`ui-chip ${kindColor[p.schedule.kind]}`}>{kindLabel[p.schedule.kind]}</span>
            <span className="font-semibold text-sm text-fg-primary flex-1 min-w-20">{p.schedule.name}</span>
            <span className="text-sm tabular-nums text-fg-secondary">{money(Number(p.schedule.amount))}</span>
            <span className={`text-xs ${p.paid ? 'text-good' : p.date < data.today ? 'text-risk' : 'text-fg-tertiary'}`}>{p.paid ? 'Paid' : p.date < data.today ? 'Overdue' : p.date === data.today ? 'Due today' : 'Upcoming'}</span>
            <button className={modalCancelButtonClass} disabled={busy} onClick={() => run(() => setPaymentPaid(p.schedule.id, p.date, !p.paid))}>{p.paid ? 'Undo' : <><Check size={14} /> Mark paid</>}</button>
            <button className="p-2 text-fg-tertiary hover:text-accent" aria-label={`Edit ${p.schedule.name}`} onClick={() => openEditor(p.schedule)}><Pencil size={14} /></button>
          </li>)}
        </ul>}
    </Card>
    {data.schedules.length > 0 && <Card title="Payment schedules">
      <ul className="divide-y divide-border">{data.schedules.map(s => <li key={s.id} className="flex items-center gap-2 py-2">
        <span className={`ui-chip ${kindColor[s.kind]}`}>{kindLabel[s.kind]}</span>
        <span className="flex-1 text-sm text-fg-primary">{s.name} <span className="text-xs text-fg-tertiary">· {s.recurrence === 'monthly' ? 'Monthly' : 'One-time'}</span></span>
        <button className={modalCancelButtonClass} onClick={() => openEditor(s)}>Edit</button>
      </li>)}</ul>
    </Card>}
    {error && !editor && !deleting && <p role="alert" className="text-sm text-risk">{error}</p>}
    {editor && <Modal title={editor === 'new' ? 'Add payment' : 'Edit payment'} onClose={() => { if (!busy) setEditor(null) }}>
      <form className="space-y-3" onSubmit={e => {
        e.preventDefault()
        void run(() => savePaymentSchedule(draft, editor === 'new' ? undefined : editor.id), () => setEditor(null))
      }}>
        <div><label className={modalLabelClass} htmlFor="payment-loan">Link existing loan (optional)</label>
          <select id="payment-loan" className={modalSelectClass} value={draft.loan_id ?? ''} onChange={e => linkLoan(e.target.value)}>
            <option value="">No linked loan</option>
            {loans.map(l => <option key={l.id} value={l.id}>{l.name}</option>)}
          </select></div>
        <div><label className={modalLabelClass} htmlFor="payment-name">Payment name</label>
          <input id="payment-name" required maxLength={120} className={modalInputClass()} value={draft.name} onChange={e => setDraft({ ...draft, name: e.target.value })} /></div>
        <div className="grid grid-cols-2 gap-3">
          <div><label className={modalLabelClass} htmlFor="payment-kind">Type</label>
            <select id="payment-kind" className={modalSelectClass} value={draft.kind} onChange={e => setDraft({ ...draft, kind: e.target.value as PaymentKind })}>
              {Object.entries(kindLabel).map(([k, label]) => <option key={k} value={k}>{label}</option>)}
            </select></div>
          <div><label className={modalLabelClass} htmlFor="payment-amount">Amount (₹)</label>
            <input id="payment-amount" type="number" min="0.01" step="0.01" required className={modalInputClass()} value={draft.amount || ''} onChange={e => setDraft({ ...draft, amount: Number(e.target.value) })} /></div>
          <div><label className={modalLabelClass} htmlFor="payment-first">First due date</label>
            <input id="payment-first" type="date" required className={modalInputClass()} value={draft.first_due} onChange={e => setDraft({ ...draft, first_due: e.target.value })} /></div>
          <div><label className={modalLabelClass} htmlFor="payment-repeat">Repeats</label>
            <select id="payment-repeat" className={modalSelectClass} value={draft.recurrence} onChange={e => setDraft({ ...draft, recurrence: e.target.value as PaymentRecurrence })}>
              <option value="monthly">Monthly</option><option value="once">Once</option>
            </select></div>
        </div>
        {draft.recurrence === 'monthly' && <div><label className={modalLabelClass} htmlFor="payment-end">End date (optional)</label>
          <input id="payment-end" type="date" min={draft.first_due} className={modalInputClass()} value={draft.end_date ?? ''} onChange={e => setDraft({ ...draft, end_date: e.target.value || null })} /></div>}
        {error && <p role="alert" className="text-sm text-risk">{error}</p>}
        <div className="flex justify-end gap-2">
          {editor !== 'new' && <button type="button" disabled={busy} className="ui-button ui-button-danger mr-auto" onClick={() => { setDeleting(editor); setEditor(null) }}>Delete</button>}
          <button type="button" className={modalCancelButtonClass} disabled={busy} onClick={() => setEditor(null)}>Cancel</button>
          <button className={modalSaveButtonClass} disabled={busy}>{busy ? 'Saving…' : 'Save'}</button>
        </div>
      </form>
    </Modal>}
    {deleting && <ConfirmDialog title="Delete payment schedule?" description={`Remove ${deleting.name} and its paid history?`}
      onCancel={() => setDeleting(null)} onConfirm={async () => { await run(() => deletePaymentSchedule(deleting.id)); setDeleting(null) }} />}
  </div>
}
