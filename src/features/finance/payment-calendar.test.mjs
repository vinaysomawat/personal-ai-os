import test from 'node:test'
import assert from 'node:assert/strict'
import { calendarDays, dueInMonth, monthOffset, occurrencesForMonth } from './payment-calendar.ts'

const monthly = { id: 'emi', loan_id: 'loan', name: 'Home loan', kind: 'emi', amount: 1000, first_due: '2024-01-31', recurrence: 'monthly', end_date: null }

test('monthly dates clamp to the last day of shorter months', () => {
  assert.equal(dueInMonth(monthly, '2024-02'), '2024-02-29')
  assert.equal(dueInMonth(monthly, '2025-02'), '2025-02-28')
  assert.equal(dueInMonth(monthly, '2024-04'), '2024-04-30')
  assert.equal(dueInMonth(monthly, '2023-12'), null)
})

test('end dates and one-time schedules bound occurrences', () => {
  assert.equal(dueInMonth({ ...monthly, end_date: '2024-03-15' }, '2024-03'), null)
  const once = { ...monthly, recurrence: 'once' }
  assert.equal(dueInMonth(once, '2024-01'), '2024-01-31')
  assert.equal(dueInMonth(once, '2024-02'), null)
})

test('paid marks apply only to their scheduled occurrence', () => {
  const marks = [{ schedule_id: 'emi', due_date: '2024-01-31' }]
  assert.equal(occurrencesForMonth([monthly], marks, '2024-01')[0].paid, true)
  assert.equal(occurrencesForMonth([monthly], marks, '2024-02')[0].paid, false)
})

test('calendar starts on Monday and handles year boundaries', () => {
  assert.equal(monthOffset('2024-12', 1), '2025-01')
  const days = calendarDays('2024-09')
  assert.equal(days.length, 42)
  assert.equal(days[0], '2024-08-26')
  assert.equal(days[41], '2024-10-06')
})
