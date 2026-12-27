'use client'

import { useState, useTransition } from 'react'
import Card from '@/components/Card'
import { importTimeSummary } from '../actions'
import type { GrowthRecord } from '../model'

export default function TimeImport({ records }: { records: GrowthRecord[] }) {
  const [source, setSource] = useState('')
  const [input, setInput] = useState('')
  const [preview, setPreview] = useState<Awaited<ReturnType<typeof importTimeSummary>> | null>(null)
  const [error, setError] = useState('')
  const [pending, start] = useTransition()
  const run = (confirm: boolean) => start(async () => {
    try { const rows = await importTimeSummary(input, source, confirm); setError(''); setPreview(confirm ? null : rows); if (confirm) setInput('') }
    catch { setError('Check the source, dates, minutes and IDs before importing.') }
  })
  return <Card title="Time summaries">
    <p className="text-xs text-fg-tertiary">Paste daily aggregates as CSV or JSON. CSV columns are date,minutes,externalId. Source totals are shown separately from Prep focus.</p>
    <input placeholder="Source label" value={source} onChange={e => { setSource(e.target.value); setPreview(null) }} className="bg-surface-2 border rounded-lg px-2 py-1 text-sm mt-2" />
    <textarea value={input} onChange={e => { setInput(e.target.value); setPreview(null) }} className="w-full bg-surface-2 border rounded-lg px-2 py-1 text-sm mt-2" />
    <button disabled={pending || !source || !input} onClick={() => run(false)} className="text-accent text-sm">Preview</button>
    {error && <p role="alert" className="text-risk text-xs">{error}</p>}
    {preview && <div className="text-xs mt-2">{preview.map(r => <p key={r.externalId}>{r.date} · {r.minutes} min · {r.externalId}</p>)}
      <button disabled={pending} onClick={() => run(true)} className="text-accent font-semibold mt-2">Confirm import</button>
    </div>}
    {records.filter(r => r.kind === 'time' && r.source_key).map(r => <p key={r.id} className="text-xs text-fg-secondary mt-2">{r.title} · {String(r.data.minutes)} min</p>)}
  </Card>
}
