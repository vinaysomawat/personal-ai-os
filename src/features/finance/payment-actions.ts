'use server'

import { revalidatePath } from 'next/cache'
import { createClient } from '@/lib/supabase/server'
import { dueInMonth, PAYMENT_KINDS, type PaymentSchedule, type PaymentMark } from './payment-calendar'

type ScheduleInput = Omit<PaymentSchedule, 'id'>

async function authenticated() {
  const db = await createClient()
  const { data: { user } } = await db.auth.getUser()
  if (!user) throw new Error('Sign in to manage payment schedules.')
  return { db, user }
}

function validDate(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false
  const date = new Date(value + 'T00:00:00Z')
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value
}

export async function getPaymentCalendar(): Promise<{ schedules: PaymentSchedule[]; marks: PaymentMark[]; available: boolean }> {
  const db = await createClient()
  const { data: { user } } = await db.auth.getUser()
  if (!user) return { schedules: [], marks: [], available: false }
  const [schedules, marks] = await Promise.all([
    db.from('finance_payment_schedules').select('id, loan_id, name, kind, amount, first_due, recurrence, end_date').eq('user_id', user.id).order('first_due'),
    db.from('finance_payment_marks').select('schedule_id, due_date').eq('user_id', user.id),
  ])
  if (schedules.error || marks.error) return { schedules: [], marks: [], available: false }
  return { schedules: (schedules.data ?? []) as PaymentSchedule[], marks: (marks.data ?? []) as PaymentMark[], available: true }
}

export async function savePaymentSchedule(input: ScheduleInput, id?: string) {
  const { db, user } = await authenticated()
  const name = input.name.trim()
  if (!name || name.length > 120 || !Number.isFinite(input.amount) || input.amount <= 0 || input.amount >= 1e12 ||
      !PAYMENT_KINDS.includes(input.kind) || !['monthly', 'once'].includes(input.recurrence) ||
      !validDate(input.first_due) || (input.end_date !== null && (!validDate(input.end_date) || input.end_date < input.first_due))) {
    throw new Error('Enter a valid name, amount and date range.')
  }
  if (input.loan_id) {
    const { data, error } = await db.from('loans').select('id').eq('id', input.loan_id).eq('user_id', user.id).maybeSingle()
    if (error || !data) throw new Error('Loan not found.')
  }
  const row = { ...input, name, user_id: user.id, end_date: input.recurrence === 'once' ? null : input.end_date }
  const { error } = id
    ? await db.from('finance_payment_schedules').update(row).eq('id', id).eq('user_id', user.id)
    : await db.from('finance_payment_schedules').insert(row)
  if (error) throw new Error(error.code === '23505' ? 'This loan already has a payment schedule.' : error.message)
  revalidatePath('/finance')
}

export async function deletePaymentSchedule(id: string) {
  const { db, user } = await authenticated()
  const { error } = await db.from('finance_payment_schedules').delete().eq('id', id).eq('user_id', user.id)
  if (error) throw new Error(error.message)
  revalidatePath('/finance')
}

export async function setPaymentPaid(id: string, date: string, paid: boolean) {
  const { db, user } = await authenticated()
  if (!validDate(date)) throw new Error('Invalid due date.')
  const { data: schedule, error: lookupError } = await db.from('finance_payment_schedules')
    .select('*').eq('id', id).eq('user_id', user.id).single()
  if (lookupError || !schedule || dueInMonth(schedule as PaymentSchedule, date.slice(0, 7)) !== date) {
    throw new Error('Payment occurrence not found.')
  }
  const { error } = paid
    ? await db.from('finance_payment_marks').upsert({ schedule_id: id, user_id: user.id, due_date: date }, { onConflict: 'schedule_id,due_date' })
    : await db.from('finance_payment_marks').delete().eq('schedule_id', id).eq('user_id', user.id).eq('due_date', date)
  if (error) throw new Error(error.message)
  revalidatePath('/finance')
}
