'use client'

import { useState, useTransition } from 'react'
import Card from '@/components/Card'
import { CATEGORIES } from '@/features/finance/types'
import { confirmStatement, previewStatement, reverseStatement } from '../actions'
import type { GrowthRecord } from '../model'

type Row = Awaited<ReturnType<typeof previewStatement>>[number]
type Choice = { classification: 'spend' | 'fee' | 'emi' | 'refund' | 'transfer' | 'card repayment' | 'credit' | 'unknown'; category: typeof CATEGORIES[number]; existingId?: string }
const classes: Choice['classification'][] = ['unknown','spend','fee','emi','refund','transfer','card repayment','credit']
export default function StatementImport({ records }: { records: GrowthRecord[] }) {
  const [source, setSource] = useState('')
  const [csv, setCsv] = useState('')
  const [rows, setRows] = useState<Row[]>([])
  const [choices, setChoices] = useState<Record<string, Choice>>({})
  const [error, setError] = useState('')
  const [pending, start] = useTransition()
  const update = (key: string, patch: Partial<Choice>) => setChoices(c => ({ ...c, [key]: { ...c[key], ...patch } }))
  const run = (fn: () => Promise<void>) => start(async () => {
    try { setError(''); await fn() } catch (e) { setError(e instanceof Error ? e.message : 'Operation failed') }
  })
  return <Card title="Statement import">
    <p className="text-xs text-fg-tertiary mb-2">CSV columns: date, amount, currency, description, optional external_id. Use INR and negative amounts for debits. Review each row before importing.</p>
    <div className="space-y-2">
      <input placeholder="Source label, e.g. bank statement" value={source} onChange={e => { setSource(e.target.value); setRows([]) }} className="bg-surface-2 border rounded-lg px-3 py-2 text-sm w-full" />
      <input type="file" accept=".csv,text/csv" onChange={e => {
        const file = e.target.files?.[0]
        if (!file) return
        if (file.size > 100000) { setError('CSV exceeds 100 KB'); return }
        file.text().then(t => { setCsv(t); setRows([]) }).catch(() => setError('Could not read file'))
      }} className="text-xs" />
      <textarea placeholder="date,amount,currency,description,external_id" value={csv} onChange={e => { setCsv(e.target.value); setRows([]) }} className="bg-surface-2 border rounded-lg px-3 py-2 text-sm w-full" />
      <button disabled={pending || !source || !csv} onClick={() => run(async () => {
        const preview = await previewStatement(csv, source)
        setRows(preview)
        setChoices(Object.fromEntries(preview.flatMap(r => 'key' in r ? [[r.key, { classification: 'unknown', category: 'Other' }]] : [])))
      })} className="text-accent text-sm font-semibold">Preview</button>
    </div>
    {error && <p role="alert" className="text-risk text-xs mt-2">{error}</p>}
    {rows.map(r => 'key' in r ? <div key={r.key} className="border-b py-2 text-xs space-y-1">
      <p>{r.date} · ₹{r.amount} · {r.description}</p>
      {r.imported ? <p className="text-good">Already imported</p> : <>
        {r.matches.length > 0 && <label className="block text-warn">Possible existing expense
          <select value={choices[r.key]?.existingId ?? ''} onChange={e => update(r.key, { existingId: e.target.value || undefined })} className="bg-surface-2 border ml-2 rounded">
            <option value="">Create separately if approved</option>
            {r.matches.map((id, i) => <option key={id} value={id}>Link match {i + 1}</option>)}
          </select>
        </label>}
        <select aria-label="Classification" value={choices[r.key]?.classification ?? 'unknown'} onChange={e => update(r.key, { classification: e.target.value as Choice['classification'] })} className="bg-surface-2 border rounded p-1">
          {classes.map(c => <option key={c}>{c}</option>)}
        </select>
        <select aria-label="Category" value={choices[r.key]?.category ?? 'Other'} onChange={e => update(r.key, { category: e.target.value as Choice['category'] })} className="bg-surface-2 border rounded p-1 ml-2">
          {CATEGORIES.map(c => <option key={c}>{c}</option>)}
        </select>
      </>}
    </div> : <p key={r.index} className="text-risk text-xs">Row {r.index + 1}: {r.error}</p>)}
    {rows.length > 0 && <button disabled={pending} className="bg-accent text-white rounded-lg px-3 py-2 text-sm mt-2" onClick={() => run(async () => {
      const selected = Object.entries(choices).filter(([, c]) => ['spend','fee','emi'].includes(c.classification)).map(([key, c]) => ({ key, ...c }))
      if (!selected.length) { setError('Select at least one debit to import.'); return }
      await confirmStatement(csv, source, selected)
      setRows([]); setCsv(''); setChoices({})
    })}>Confirm selected expenses</button>}
    {records.filter(r => r.kind === 'import').map(r => <div key={r.id} className="text-xs mt-2 flex justify-between">
      <span>Imported · {r.occurred_on}</span>
      <button disabled={pending} className="text-risk" onClick={() => { if (window.confirm('Reverse this import? Linked existing expenses will be kept.')) run(() => reverseStatement(r.id)) }}>Reverse</button>
    </div>)}
  </Card>
}
