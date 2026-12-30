export const PAYMENT_KINDS = ['credit_card', 'home_loan', 'emi', 'bill', 'other'] as const
export type PaymentKind = typeof PAYMENT_KINDS[number]
export type PaymentRecurrence = 'monthly' | 'once'

export interface PaymentSchedule {
  id: string
  loan_id: string | null
  name: string
  kind: PaymentKind
  amount: number
  first_due: string
  recurrence: PaymentRecurrence
  end_date: string | null
}

export interface PaymentMark {
  schedule_id: string
  due_date: string
}

export interface PaymentOccurrence {
  schedule: PaymentSchedule
  date: string
  paid: boolean
}

export function monthOffset(month: string, offset: number): string {
  const [year, m] = month.split('-').map(Number)
  return new Date(Date.UTC(year, m - 1 + offset, 1)).toISOString().slice(0, 7)
}

export function dueInMonth(schedule: PaymentSchedule, month: string): string | null {
  if (month < schedule.first_due.slice(0, 7)) return null
  if (schedule.recurrence === 'once') return schedule.first_due.startsWith(month) ? schedule.first_due : null
  const [year, m] = month.split('-').map(Number)
  const lastDay = new Date(Date.UTC(year, m, 0)).getUTCDate()
  const day = Math.min(Number(schedule.first_due.slice(8, 10)), lastDay)
  const date = `${month}-${String(day).padStart(2, '0')}`
  return schedule.end_date && date > schedule.end_date ? null : date
}

export function occurrencesForMonth(schedules: PaymentSchedule[], marks: PaymentMark[], month: string): PaymentOccurrence[] {
  const paid = new Set(marks.map(m => `${m.schedule_id}:${m.due_date}`))
  return schedules.flatMap(schedule => {
    const date = dueInMonth(schedule, month)
    return date ? [{ schedule, date, paid: paid.has(`${schedule.id}:${date}`) }] : []
  }).sort((a, b) => a.date.localeCompare(b.date) || a.schedule.name.localeCompare(b.schedule.name))
}

export function calendarDays(month: string): string[] {
  const first = new Date(`${month}-01T00:00:00Z`)
  const offset = (first.getUTCDay() + 6) % 7
  return Array.from({ length: 42 }, (_, i) =>
    new Date(first.getTime() + (i - offset) * 86400000).toISOString().slice(0, 10))
}
