'use client'

import { useState, useTransition } from 'react'
import Link from 'next/link'
import Card from '@/components/Card'
import PageHeader from '@/components/PageHeader'
import { guard } from '@/lib/guard'
import { changeGrowthStatus, createWeeklyReview, deleteGrowthRecord, exportGrowth, growthFeedback, reviewGrowthPriority, searchGrowthNotes, snoozeGrowthRecord } from '../actions'
import { enabled, KIND_CAP, type Capability, type GrowthPreferences, type GrowthRecord } from '../model'
import type { GrowthSnapshot } from '../core'
import { learningMap, opportunityMatches, recommendations, recurringCandidates, timeSummary, weeklySnapshot } from '../insights'
import RecordEditor, { type Editable } from './RecordEditor'
import StatementImport from './StatementImport'
import SourceManager from './SourceManager'
import { compareScenario } from '../scenarios'
import TimeImport from './TimeImport'

const TABS = ['overview','learn','work','life','admin','money','time'] as const
type Tab = typeof TABS[number]
const CAPS: Record<Tab, Capability[]> = {
  overview: ['intelligence','board','health'], learn: ['learning'], work: ['portfolio','opportunities'],
  life: ['memory','family'], admin: ['admin'], money: ['finance'], time: ['time'],
}
const KINDS: Record<Tab, Editable[]> = {
  overview: ['goal','decision'], learn: ['topic','recall'], work: ['evidence','opportunity'],
  life: ['note','commitment'], admin: ['obligation'], money: [], time: ['time'],
}
const LABEL: Record<Editable, string> = { goal: 'Goal', decision: 'Decision', topic: 'Topic', recall: 'Recall', evidence: 'Proof', opportunity: 'Opportunity', note: 'Note', commitment: 'Commitment', obligation: 'Obligation', time: 'Time summary' }
function reviewPriorities(record: GrowthRecord): string[] {
  try {
    const parsed = JSON.parse(String(record.data.snapshot))
    return Array.isArray(parsed.priorities) ? parsed.priorities.filter((p: unknown): p is string => typeof p === 'string').slice(0, 3) : []
  } catch { return [] }
}
export default function GrowthView({ prefs, records, snapshot, initialTab }: {
  prefs: GrowthPreferences; records: GrowthRecord[]; snapshot: GrowthSnapshot | null; initialTab?: string
}) {
  const available = TABS.filter(t => CAPS[t].some(c => enabled(prefs, c)))
  const tab = available.find(t => t === initialTab) ?? available[0]
  const [edit, setEdit] = useState<{ kind: Editable; record?: GrowthRecord } | null>(null)
  const [pending, start] = useTransition()
  const [search, setSearch] = useState('')
  const [noteResults, setNoteResults] = useState<GrowthRecord[] | null>(null)
  const [showArchived, setShowArchived] = useState(false)
  const [lifePeriod, setLifePeriod] = useState('')
  const [scenario, setScenario] = useState({ cost: '', monthly: '', loanId: '', months: '12', annualReturn: '0', inflation: '0' })
  const [reviewPreview, setReviewPreview] = useState(false)
  const [portfolioDraft, setPortfolioDraft] = useState<string | null>(null)
  if (!snapshot) return null
  const recs = recommendations(snapshot, prefs, records)
  const kinds = tab ? KINDS[tab].filter(k => enabled(prefs, KIND_CAP[k])) : []
  const visible = (tab === 'life' && noteResults !== null ? [...noteResults, ...records.filter(r => r.kind === 'commitment')] : records)
    .filter(r => kinds.includes(r.kind as Editable) && (showArchived ? r.status === 'archived' : r.status !== 'archived') && (tab === 'life' && noteResults !== null || r.title.toLowerCase().concat(' ', r.body.toLowerCase()).includes(search.toLowerCase())))
  const run = (fn: () => Promise<void>) => start(guard(fn))
  const time = timeSummary(snapshot)
  const weekly = weeklySnapshot(snapshot, prefs, records)
  const comparison = compareScenario(snapshot.finance, { cost: Number(scenario.cost) || 0, monthly: Number(scenario.monthly) || 0, loanId: scenario.loanId, months: Number(scenario.months) || 0, annualReturn: Number(scenario.annualReturn) || 0, inflation: Number(scenario.inflation) || 0 })
  const inr = (n: number) => '₹' + Math.round(n).toLocaleString('en-IN')
  const exportData = (data: unknown, name: string) => {
    const url = URL.createObjectURL(new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' }))
    const a = document.createElement('a'); a.href = url; a.download = name; a.click(); URL.revokeObjectURL(url)
  }
  return <div className="app-screen">
    <PageHeader title="Growth" subtitle="Private workspace" action={<Link href="/settings" className="text-accent text-sm">Settings</Link>} />
    <nav className="os-tabs overflow-x-auto no-scrollbar">
      {available.map(t => <Link key={t} href={`/growth?tab=${t}`} className="os-tab whitespace-nowrap capitalize" aria-current={tab === t ? 'page' : undefined} onClick={() => { setSearch(''); setNoteResults(null); setShowArchived(false) }}>{t}</Link>)}
    </nav>
    {!tab && <Card><p className="text-fg-secondary">Enable a Growth capability in Settings to begin.</p></Card>}
    {tab === 'overview' && <>
      {enabled(prefs, 'health') && <Card title="Health evidence"><p className="text-sm">{snapshot.healthDays ? `Metrics recorded on ${snapshot.healthDays} days in the last 7 Prep days.` : 'Insufficient recorded data.'}</p></Card>}
      {enabled(prefs, 'intelligence') && <Card title="Next actions">
        {recs.length ? recs.map(r => <div key={r.fingerprint} className="py-3 border-b last:border-0 space-y-1">
          <Link href={r.href} className="font-semibold text-accent">{r.title}</Link>
          <p className="text-xs text-fg-tertiary">{r.domain} · {r.evidence}</p>
          <div className="flex flex-wrap gap-3 text-xs text-fg-secondary">
            {(['accepted','dismissed','snoozed','done'] as const).map(status => <button disabled={pending} key={status} onClick={() => run(() => growthFeedback(r, status))}>{status === 'accepted' ? 'Useful' : status === 'dismissed' ? 'Dismiss' : status === 'snoozed' ? 'Snooze today' : 'Done'}</button>)}
          </div>
        </div>) : <p className="text-sm text-fg-tertiary">No new actions from the enabled sources.</p>}
      </Card>}
      {enabled(prefs, 'board') && <Card title="Weekly review">
        <p className="text-xs text-fg-tertiary">{weekly.period}</p>
        <button className="text-accent text-sm mt-2" onClick={() => setReviewPreview(v => !v)}>{reviewPreview ? 'Hide preview' : 'Preview review'}</button>
        {reviewPreview && <div className="text-sm space-y-1 mt-2">
          {weekly.sections.map(s => <p key={s}>{s}</p>)}
          {weekly.priorities.map(s => <p key={s}>Consider: {s}</p>)}
          <p>{weekly.reflection}</p>
          <button disabled={pending} className="bg-accent text-white rounded-lg px-3 py-2 mt-2" onClick={() => run(createWeeklyReview)}>Save review</button>
        </div>}
        {records.filter(r => r.kind === 'review').slice(0, 8).map(r => <details key={r.id} className="mt-3 text-sm"><summary>{r.title} · {r.occurred_on}</summary><p className="whitespace-pre-wrap">{r.body}</p>
          {reviewPriorities(r).map((priority, index) => <div key={index} className="py-2">
            <p>{priority} · {String((r.data.responses as Record<string, string> | undefined)?.[index] ?? 'unreviewed')}</p>
            <div className="flex gap-3 text-xs text-accent">{(['accepted','dismissed','done'] as const).map(response =>
              <button key={response} disabled={pending} onClick={() => run(() => reviewGrowthPriority(r.id, index, response))}>{response}</button>)}</div>
          </div>)}
        </details>)}
      </Card>}
    </>}
    {tab === 'learn' && <Card title="Learning evidence">
      <p className="text-xs text-fg-tertiary mb-2">Recent Prep answers over 30 days. Demonstrated requires three recent ratings of at least 7.</p>
      <div className="mb-3 space-y-1 text-sm">
        {snapshot.learning.find(q => q.rating !== null && q.rating < 7) && <Link className="block text-accent" href={`/prep?tab=questions&cat=${encodeURIComponent(snapshot.learning.find(q => q.rating !== null && q.rating < 7)!.category)}`}>Revisit a weak Prep answer</Link>}
        {snapshot.learning[0] && <Link className="block text-accent" href={`/prep?tab=questions&cat=${encodeURIComponent(snapshot.learning[0].category)}`}>Recall a recently practiced concept</Link>}
        {records.filter(r => r.kind === 'recall' && typeof r.data.due === 'string' && r.data.due <= snapshot.date).slice(0, 3).map(r => <p key={r.id} className="text-fg-secondary">Recall due · {r.title} · {String(r.data.due)}</p>)}
        {records.find(r => r.kind === 'topic' && !records.some(c => c.kind === 'recall' && c.data.topicId === r.id)) && <p className="text-fg-secondary">Next topic · {records.find(r => r.kind === 'topic' && !records.some(c => c.kind === 'recall' && c.data.topicId === r.id))?.title}</p>}
      </div>
      {learningMap(snapshot, records).length ? learningMap(snapshot, records).map(t => <div key={t.topic} className="flex justify-between gap-2 py-2 border-b last:border-0 text-sm">
        {t.category ? <Link href={`/prep?tab=questions&cat=${encodeURIComponent(t.category)}`} className="text-accent">{t.topic}</Link> : <span>{t.topic}</span>}
        <span className="text-fg-tertiary text-right">{t.level} · {t.count} {t.lastSeen && `· ${t.lastSeen.slice(0, 10)}`}</span>
      </div>) : <p className="text-sm text-fg-tertiary">No assessed topics yet.</p>}
    </Card>}
    {tab === 'time' && <Card title="Last seven Prep days">
      <p className="text-sm">{time.measuredMinutes} measured minutes · {time.plannedMinutes} planned minutes · {time.sessions} completed sessions</p>
      <p className="text-xs text-fg-tertiary mt-1">Prep days start at 04:00 IST. Overlaps are conservatively deducted. Untracked time is unknown.</p>
    </Card>}
    {tab === 'time' && <TimeImport records={records} />}
    {tab === 'money' && <Card title="Scenario comparison">
      <p className="text-sm text-fg-secondary">Compare a purchase, monthly contribution or full loan repayment. Enter your assumptions.</p>
      <div className="flex flex-wrap gap-2 my-2">
        {(['cost','monthly'] as const).map(k => <label key={k} className="text-xs">{k === 'cost' ? 'One time ₹' : 'Monthly ₹'}<input type="number" min={0} value={scenario[k]} onChange={e => setScenario(s => ({ ...s, [k]: e.target.value }))} className="block bg-surface-2 border rounded-lg px-2 py-1" /></label>)}
      </div>
      <label className="text-xs">Loan to repay
        <select value={scenario.loanId} onChange={e => setScenario(s => ({ ...s, loanId: e.target.value }))} className="block bg-surface-2 border rounded-lg p-1">
          <option value="">None</option>{snapshot.finance.loans.map(l => <option key={l.id} value={l.id}>{l.name}</option>)}
        </select>
      </label>
      <div className="flex flex-wrap gap-2 my-2">
        {(['months','annualReturn','inflation'] as const).map(k => <label key={k} className="text-xs">{k === 'months' ? 'Months' : k === 'annualReturn' ? 'Annual return %' : 'Inflation %'}
          <input type="number" min={k === 'annualReturn' ? -100 : 0} max={k === 'months' ? 360 : 100} value={scenario[k]} onChange={e => setScenario(s => ({ ...s, [k]: e.target.value }))} className="block w-24 bg-surface-2 border rounded-lg px-2 py-1" />
        </label>)}
      </div>
      <div className="text-xs text-fg-secondary space-y-1">
        <p>Baseline runway: {snapshot.finance.runway === null ? 'Unknown' : snapshot.finance.runway + ' months'} · average spend {inr(snapshot.finance.averageSpend)}/month</p>
        <p>Scenario: {inr(comparison.cost)} upfront · liquid savings {comparison.liquid === null ? 'unknown' : inr(comparison.liquid)} · runway {comparison.runway === null ? 'unknown' : comparison.runway + ' months'}</p>
        <p>Monthly outflow {inr(comparison.monthlySpend)} · contributions {inr(comparison.contributions)} · assumed future value {inr(comparison.projected)} · inflation adjusted {inr(comparison.realProjected)}</p>
        <p>Loan payoff uses estimated outstanding and removes its EMI from average spend. Fees and returns are unknown. No ledger changes.</p>
      </div>
    </Card>}
    {tab === 'money' && <StatementImport records={records} />}
    {tab === 'money' && <Card title="Possible recurring payments">
      {recurringCandidates(snapshot).map(c => <p key={c.label} className="text-sm py-1">{c.label} · {inr(c.amount)} · estimated {c.estimated} · {c.months} months observed</p>)}
      <p className="text-xs text-fg-tertiary">Candidates use similar amounts in at least three recorded months. Confirm dates with the issuer.</p>
    </Card>}
    {tab === 'work' && enabled(prefs, 'opportunities') && <Card title="Recent opportunities">
      {opportunityMatches(records, prefs, snapshot.date).map(({ record: r, matches }) => <div key={r.id} className="py-2 text-sm">
        <a href={String(r.data.link)} target="_blank" rel="noopener noreferrer" className="text-accent">{r.title}</a>
        <p className="text-xs text-fg-tertiary">{matches.length ? 'Matches: ' + matches.join(', ') : 'No stated preference match'} · {r.occurred_on}</p>
      </div>)}
      <p className="text-xs text-fg-tertiary">Up to five open items from the last 30 days. Unlisted salary is unknown.</p>
    </Card>}
    {tab === 'work' && enabled(prefs, 'portfolio') && <Card title="Portfolio draft">
      <p className="text-sm mb-2">This week: {records.filter(r => r.kind === 'evidence' && r.status === 'approved' && r.occurred_on >= new Date(Date.parse(snapshot.date + 'T00:00:00Z') - 6 * 86400000).toISOString().slice(0, 10)).length} approved proof records.</p>
      <p className="text-xs text-fg-tertiary">Only approved proof is included. Review and redact the draft before downloading.</p>
      <button className="text-accent text-sm mt-2" onClick={() => setPortfolioDraft(records.filter(r => r.kind === 'evidence' && r.status === 'approved')
        .map(r => `## ${r.title}\n\n${r.body}\n\nTradeoff: ${String(r.data.tradeoff ?? '')}\nImpact: ${String(r.data.impact || 'Add verified impact')}\nProof: ${String(r.data.link ?? '')}\n`).join('\n'))}>Prepare draft</button>
      {portfolioDraft !== null && <>
        <textarea aria-label="Review and redact portfolio draft" value={portfolioDraft} onChange={e => setPortfolioDraft(e.target.value)} className="w-full bg-surface-2 border rounded-lg p-3 text-sm min-h-40 mt-2" />
        <button className="text-accent text-sm" onClick={() => {
          const url = URL.createObjectURL(new Blob([portfolioDraft], { type: 'text/markdown' }))
          const a = document.createElement('a'); a.href = url; a.download = 'portfolio-draft.md'; a.click(); URL.revokeObjectURL(url)
        }}>Download reviewed Markdown</button>
      </>}
    </Card>}
    {tab === 'work' && enabled(prefs, 'portfolio') && <SourceManager prefs={prefs} records={records} area="work" />}
    {tab === 'work' && enabled(prefs, 'opportunities') && <SourceManager prefs={prefs} records={records} area="opportunities" />}
    {tab === 'life' && enabled(prefs, 'memory') && <Card title="Life review">
      <label className="text-sm">Month or year (YYYY-MM or YYYY)
        <input value={lifePeriod} placeholder={snapshot.date.slice(0, 7)} onChange={e => setLifePeriod(e.target.value)} className="block bg-surface-2 border rounded-lg px-2 py-1" />
      </label>
      {/^\d{4}(-\d{2})?$/.test(lifePeriod) && <div className="text-sm mt-2">
        {(() => {
          const notes = records.filter(r => r.kind === 'note' && r.status !== 'archived' && r.occurred_on.startsWith(lifePeriod))
          const types = [...new Set(notes.map(r => String(r.data.type)))]
          return <><p>{notes.length} loaded notes · {types.map(t => t + ': ' + notes.filter(r => r.data.type === t).length).join(' · ') || 'No evidence'}</p>
            {notes.map(r => <p key={r.id}>{r.occurred_on} · {r.title}</p>)}
            <p>{records.filter(r => r.kind === 'commitment' && r.status === 'open').length} open commitments in loaded records.</p>
            <p className="text-fg-tertiary">Based on the latest 1,000 Growth records.</p></>
        })()}
      </div>}
    </Card>}
    {tab === 'life' && enabled(prefs, 'family') && <Card title="Weekly reflection">
      <p className="text-sm text-fg-secondary">Where did you listen, show gratitude, apologize or offer help this week? Save a private reflection only if useful.</p>
      {enabled(prefs, 'memory') && <button className="text-accent text-sm mt-2" onClick={() => setEdit({ kind: 'note' })}>Add a note</button>}
    </Card>}
    {tab && kinds.length > 0 && <Card title="Records" action={<div className="flex gap-2 flex-wrap">
      {kinds.map(k => <button key={k} className="text-accent text-xs" onClick={() => setEdit({ kind: k })}>+ {LABEL[k]}</button>)}
    </div>}>
      <input placeholder="Search records" value={search} onChange={e => { setSearch(e.target.value); setNoteResults(null) }} className="bg-surface-2 border rounded-lg px-3 py-2 text-sm mb-2" />
      <label className="text-xs ml-2"><input type="checkbox" checked={showArchived} onChange={e => { setShowArchived(e.target.checked); setNoteResults(null) }} /> Archived</label>
      {tab === 'life' && enabled(prefs, 'memory') && !showArchived && <button disabled={pending || !search.trim()} className="text-accent text-sm ml-2" onClick={() => run(async () => setNoteResults(await searchGrowthNotes(search)))}>Search all notes</button>}
      {!visible.length && <p className="text-sm text-fg-tertiary">No matching records.</p>}
      {visible.map(r => <article key={r.id} className="py-3 border-b last:border-0">
        <p className="font-semibold">{r.title}</p>
        <p className="text-xs text-fg-tertiary">{r.kind} · {r.occurred_on} · {r.status}</p>
        {r.body && <p className="text-sm whitespace-pre-wrap mt-1">{r.body}</p>}
        {typeof r.data.link === 'string' && /^https?:\/\//.test(r.data.link) && <a className="text-accent text-xs" href={r.data.link} target="_blank" rel="noopener noreferrer">Open source</a>}
        <div className="flex gap-3 flex-wrap text-xs text-fg-secondary mt-2">
          <button onClick={() => setEdit({ kind: r.kind as Editable, record: r })}>Edit</button>
          {r.kind === 'evidence' && r.status !== 'approved' && <button disabled={pending} className="text-good" onClick={() => run(() => changeGrowthStatus(r.id, 'approved'))}>Approve proof</button>}
          <button disabled={pending} onClick={() => run(() => changeGrowthStatus(r.id, ['done','archived','snoozed'].includes(r.status) ? 'open' : 'done'))}>{['done','archived','snoozed'].includes(r.status) ? 'Reopen' : 'Done'}</button>
          {['obligation','commitment'].includes(r.kind) && <button disabled={pending} onClick={() => {
            const until = window.prompt('Snooze until (YYYY-MM-DD)', snapshot.date)
            if (until) run(() => snoozeGrowthRecord(r.id, until))
          }}>Snooze</button>}
          <button disabled={pending} onClick={() => run(() => changeGrowthStatus(r.id, 'archived'))}>Archive</button>
          <button disabled={pending} className="text-risk" onClick={() => { if (window.confirm('Delete this record permanently?')) run(() => deleteGrowthRecord(r.id)) }}>Delete</button>
        </div>
      </article>)}
    </Card>}
    <button className="text-xs text-fg-tertiary self-start hover:text-accent" onClick={() => run(async () => exportData(await exportGrowth(), 'growth-export.json'))}>Export Growth records</button>
    {edit && <RecordEditor key={edit.record?.id ?? edit.kind} kind={edit.kind} record={edit.record} records={records} close={() => setEdit(null)} />}
  </div>
}
