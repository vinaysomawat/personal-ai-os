import test from 'node:test'
import assert from 'node:assert/strict'
import { greatFrontendQuestionOfDay } from './question-of-day.ts'

const bank = Array.from({ length: 5 }, (_, i) => ({
  id: String(i), category: 'algorithm', url: 'https://www.greatfrontend.com/questions/quiz/example', last_seen_at: null,
}))

test('skips practiced questions without changing the rotation for unrelated completions', () => {
  const date = '2026-12-31'
  const original = greatFrontendQuestionOfDay(bank, date)
  const practiced = bank.map(q => q.id === original.id ? { ...q, last_seen_at: '2026-12-30T12:00:00Z' } : q)
  const next = greatFrontendQuestionOfDay(practiced, date)
  assert.ok(next)
  assert.notEqual(next.id, original.id)
  const unrelated = bank.map(q => q.id !== original.id ? { ...q, last_seen_at: '2026-12-30T12:00:00Z' } : q)
  assert.equal(greatFrontendQuestionOfDay(unrelated, date).id, original.id)
})

test('returns no question when all are practiced or sources are ineligible', () => {
  assert.equal(greatFrontendQuestionOfDay(bank.map(q => ({ ...q, last_seen_at: '2026-12-30T12:00:00Z' })), '2026-12-31'), null)
  assert.equal(greatFrontendQuestionOfDay([{ id: 'x', category: 'algorithm', url: 'https://example.com/questions/x' }], '2026-12-31'), null)
})


test('excludes Frontend Fundamentals even when questions have valid source links', () => {
  const fundamentals = ['quiz', 'angular'].map((category, i) => ({ ...bank[i], category }))
  assert.equal(greatFrontendQuestionOfDay(fundamentals, '2026-12-31'), null)
  const pick = greatFrontendQuestionOfDay([...fundamentals, bank[2]], '2026-12-31')
  assert.equal(pick.id, bank[2].id)
})
