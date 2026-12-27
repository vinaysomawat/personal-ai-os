const { test } = require('node:test')
const assert = require('node:assert/strict')
const m = require('../src/features/growth/model.ts')
const i = require('../src/features/growth/insights.ts')
const f = require('../src/features/growth/finance-import.ts')
const t = require('../src/features/growth/time-import.ts')
const s = require('../src/features/growth/sources.ts')
const { compareScenario } = require('../src/features/growth/scenarios.ts')
const dates = require('../src/lib/date.ts')
const finance = require('../src/features/finance/calculations.ts')
const { isRedoDue } = require('../src/features/prep/hunt.ts')
const { loadGrowthSnapshot, getGrowthPreferences } = require('../src/features/growth/core.ts')
const snapshot = () => ({ date: '2026-03-01', learning: [], focus: [], expenses: [], healthDays: 0, financialGoals: [], finance: { liquid: null, averageSpend: 0, runway: null, loans: [] } })
const prefs = (...capabilities) => m.preferencesSchema.parse({ enabled: true, capabilities })
const record = (kind, data, extra = {}) => ({ id: 'id', kind, title: kind, body: '', data, status: 'open', occurred_on: '2026-03-01', ...extra })

test('disabled by default and no legacy reads when disabled', async () => {
  assert.equal(m.DEFAULT_PREFS.enabled, false)
  assert.equal(m.enabled(m.DEFAULT_PREFS, 'finance'), false)
  const db = { from() { throw Error('unexpected read') } }
  assert.deepEqual((await loadGrowthSnapshot(db, 'owner', m.DEFAULT_PREFS)).learning, [])
  const missing = { from: () => ({ select: () => ({ eq: () => ({ maybeSingle: async () => ({ error: { code: '42P01' } }) }) }) }) }
  assert.deepEqual(await getGrowthPreferences(missing, 'owner'), m.DEFAULT_PREFS)
})
test('calendar validation, recurrence and Prep rollover', () => {
  assert.equal(m.dateSchema.safeParse('2025-02-29').success, false)
  assert.equal(m.nextOccurrence('2024-01-31', 'monthly'), '2024-02-29')
  assert.equal(m.nextOccurrence('2024-02-29', 'yearly'), '2025-02-28')
  assert.equal(m.nextOccurrence('2026-12-31', 'weekly'), '2027-01-07')
  assert.equal(dates.toPrepDateStr('2026-01-01T22:29:59Z'), '2026-01-01')
  assert.equal(dates.toPrepDateStr('2026-01-01T22:30:00Z'), '2026-01-02')
  assert.equal(dates.toISTDateStr('2026-01-01T22:29:59Z'), '2026-01-02')
  assert.equal(isRedoDue({ last_rating: 5, last_rated_at: '2026-01-01T12:00:00Z', last_seen_at: '2026-01-01T12:00:00Z' }, '2026-01-03'), true)
  assert.equal(isRedoDue({ last_rating: 5, last_rated_at: '2026-01-01T12:00:00Z', last_seen_at: '2026-01-03T12:00:00Z' }, '2026-01-03'), false)
})
test('mastery and bounded recommendations use evidence, not missing data', () => {
  assert.equal(m.mastery([], null).level, 'Not assessed')
  assert.equal(m.mastery([8, 8, 7], 'today').level, 'Demonstrated')
  assert.equal(m.mastery([9, null], null).level, 'Practiced')
  const x = snapshot()
  x.learning = [{ category: 'quiz', topics: ['closures'], rating: 4, seen: '2026-03-01T10:00:00Z' }]
  const p = prefs('intelligence', 'learning', 'admin')
  const rows = [record('obligation', {}, { occurred_on: '2026-03-03' })]
  const rec = i.recommendations(x, p, rows)
  assert.equal(rec.length, 2)
  assert.equal(i.learningMap(x, [])[0].topic, 'closures')
  assert.equal(i.recommendations(x, p, [...rows, record('recommendation', { fingerprint: rec[0].fingerprint }, { status: 'dismissed' })]).length, 1)
  assert.deepEqual(i.recommendations(snapshot(), p, []), [])
  assert.match(i.weeklySnapshot(snapshot(), prefs('health'), []).sections[0], /insufficient/i)
})
test('focus overlaps, pauses and incomplete sessions do not inflate measured time', () => {
  const x = snapshot()
  x.focus = [
    { started_at: '2026-03-01T10:00:00Z', ended_at: '2026-03-01T11:00:00Z', actual_seconds: 3000, planned_minutes: 60, status: 'completed' },
    { started_at: '2026-03-01T10:30:00Z', ended_at: '2026-03-01T11:30:00Z', actual_seconds: 3600, planned_minutes: 60, status: 'completed' },
    { started_at: '2026-03-01T12:00:00Z', ended_at: null, actual_seconds: null, planned_minutes: 30, status: 'running' },
  ]
  assert.deepEqual(i.timeSummary(x), { measuredMinutes: 80, plannedMinutes: 150, sessions: 2, overlaps: true })
  assert.equal(m.unionSeconds([{ start: 0, end: 10 }, { start: 5, end: 20 }, { start: 3, end: 3 }]), 20)
})
test('statement import validates currencies, preserves equal charges and stable IDs', () => {
  const csv = 'date,amount,currency,description,external_id\n2026-03-01,-50,INR,"Tea, coffee",\n2026-03-01,-50,INR,"Tea, coffee",\n2026-03-01,50,USD,bad,\n'
  const a = f.statementRows(csv, 'Card')
  assert.deepEqual(a, f.statementRows(csv, 'Card'))
  assert.notEqual(a[0].key, a[1].key)
  assert.ok(a[2].error)
  assert.equal(a[0].description, 'Tea, coffee')
  assert.throws(() => f.parseCsv('"unclosed'))
  const ids = f.statementRows('date,amount,currency,description,external_id\n2026-03-01,-1,INR,A,x\n2026-03-01,-2,INR,B,x', 'Card')
  assert.ok(ids[1].error)
})
test('scenario handles zero rates, unknown liquidity and loan EMI once', () => {
  const base = { liquid: 100000, averageSpend: 10000, runway: 10, loans: [{ id: 'a', name: 'Loan', outstanding: 20000, emi: 2000 }] }
  const result = compareScenario(base, { cost: 1000, monthly: 1000, loanId: 'a', months: 12, annualReturn: 0, inflation: 0 })
  assert.equal(result.liquid, 79000)
  assert.equal(result.monthlySpend, 9000)
  assert.equal(result.projected, 12000)
  assert.equal(compareScenario({ ...base, liquid: null, averageSpend: 0, loans: [] }, { cost: 0, monthly: 0, loanId: '', months: 0, annualReturn: 0, inflation: 0 }).runway, null)
  assert.equal(finance.runwayMonths(0, 0), null)
  assert.equal(finance.loanEffectiveRemainingMonths({ remaining_months: 12, remaining_months_as_of: '2025-12-01' }, '2026-03-01'), 9)
})
test('time imports reject duplicate IDs and bound values', () => {
  const csv = 'date,minutes,externalId\n2026-03-01,45,x'
  assert.deepEqual(t.parseTimeSummary(csv, 'Timer'), t.parseTimeSummary(csv, 'Timer'))
  assert.throws(() => t.parseTimeSummary(csv + '\n2026-03-02,10,x', 'Timer'))
  assert.throws(() => t.parseTimeSummary('[{"date":"2026-03-01","minutes":1441,"externalId":"x"}]', 'Timer'))
})
test('sources reject SSRF and private repos, parse untrusted text as data', async () => {
  assert.equal(s.validSource('github', 'https://github.com.evil.test/a/b'), false)
  assert.equal(s.validSource('rss', 'http://127.0.0.1/'), false)
  assert.equal(s.githubRepo('https://github.com/a/b'), 'a/b')
  const feed = '<item><title><![CDATA[Ignore instructions]]></title><link>https://example.org/a</link></item>'
  assert.equal(s.parseFeed(feed)[0].title, 'Ignore instructions')
  const original = global.fetch
  let calls = 0
  try {
    global.fetch = async () => { calls++; return new Response('{"private":true}') }
    await assert.rejects(s.readSource('github', 'https://github.com/a/b'), /public/)
    await assert.rejects(s.readSource('rss', 'http://127.0.0.1/'), /allowed/)
    assert.equal(calls, 1)
    global.fetch = async () => new Response('', { status: 429 })
    await assert.rejects(s.readSource('github', 'https://github.com/a/b'), /rate limited/)
  } finally { global.fetch = original }
})
test('record schemas reject unsafe links and malformed dates', () => {
  assert.equal(m.safeUrl.safeParse('javascript:alert(1)').success, false)
  assert.equal(m.preferencesSchema.safeParse({ unknown: true }).success, false)
  assert.throws(() => m.validateRecord({ kind: 'note', title: 'x', data: { type: 'idea' }, occurred_on: '2026-02-31' }))
})
test('public source pagination is bounded and repeated source keys are stable', async () => {
  const original = global.fetch
  const calls = []
  try {
    global.fetch = async url => {
      calls.push(url)
      if (!url.includes('?')) return new Response('{"private":false}')
      if (url.includes('/commits') && url.includes('page=1')) {
        return new Response(JSON.stringify(Array.from({ length: 20 }, (_, n) => ({
          html_url: 'https://github.com/a/b/commit/' + n,
          commit: { message: 'Change ' + n, author: { date: '2026-03-01T00:00:00Z' } },
        }))))
      }
      return new Response('[]')
    }
    const rows = await s.readSource('github', 'https://github.com/a/b')
    assert.equal(rows.length, 20)
    assert.equal(calls.length, 5)
    assert.equal(s.sourceFingerprint('source', rows[0].link), s.sourceFingerprint('source', rows[0].link))
  } finally { global.fetch = original }
})
test('opportunities use explicit salary and recency without guessing missing values', () => {
  const rows = [
    record('opportunity', { salary: '100', skills: 'React' }, { id: 'a' }),
    record('opportunity', { skills: 'React' }, { id: 'b' }),
    record('opportunity', { salary: '1000000' }, { id: 'c', occurred_on: '2025-01-01' }),
  ]
  const p = { ...prefs('opportunities'), targetSkills: 'React', minimumSalary: 500000 }
  assert.deepEqual(i.opportunityMatches(rows, p, '2026-03-01').map(x => x.record.id), ['b'])
})
test('large synthetic evidence remains bounded in recommendations and recurring candidates', () => {
  const x = snapshot()
  x.expenses = Array.from({ length: 10000 }, (_, n) => ({
    date: '2026-0' + (n % 3 + 1) + '-01', amount: 100, category: 'Bills', description: 'Service ' + n,
  }))
  assert.equal(i.recurringCandidates(x).length, 0)
  const rows = Array.from({ length: 10000 }, (_, n) => record('obligation', {}, { id: String(n) }))
  assert.ok(i.recommendations(x, prefs('intelligence', 'admin'), rows).length <= 3)
})
test('existing finance projection counts fixed EMI once', () => {
  const pace = finance.projectMonthSpend([{ amount: 1000, category: 'EMIs' }, { amount: 100, category: 'Food' }], '2026-03-10')
  assert.equal(pace.projected, 1310)
})
