'use client'

import { useState, useTransition } from 'react'
import Modal, { modalCancelButtonClass, modalInputClass, modalLabelClass, modalSaveButtonClass } from '@/components/Modal'
import { guard } from '@/lib/guard'
import { todayIST } from '@/lib/date'
import { saveGrowthRecord } from '../actions'
import type { GrowthRecord } from '../model'

type Editable = 'goal' | 'note' | 'commitment' | 'obligation' | 'decision' | 'evidence' | 'topic' | 'recall' | 'opportunity' | 'time'
type Field = { key: string; label: string; type?: 'date' | 'number' | 'url' | 'checkbox' | 'topic'; options?: string[]; optional?: boolean }
const FIELDS: Record<Editable, Field[]> = {
  goal: [{ key: 'domain', label: 'Domain', options: ['learning','career','family','finance','health','admin','other'] }, { key: 'why', label: 'Why' }, { key: 'target', label: 'Target', optional: true }, { key: 'horizon', label: 'Horizon', type: 'date', optional: true }],
  note: [{ key: 'type', label: 'Type', options: ['idea','lesson','observation','milestone','reflection'] }, { key: 'tags', label: 'Tags', optional: true }],
  commitment: [{ key: 'type', label: 'Kind', options: ['promise','birthday','anniversary','family plan','check-in','reflection'] }, { key: 'person', label: 'Person or label', optional: true }, { key: 'recurrence', label: 'Repeat', options: ['none','weekly','monthly','yearly'] }, { key: 'reminder', label: 'Include in Growth brief', type: 'checkbox' }],
  obligation: [{ key: 'type', label: 'Kind', options: ['bill','insurance','warranty','service','appointment','document','request'] }, { key: 'issuer', label: 'Issuer', optional: true }, { key: 'link', label: 'Record link', type: 'url', optional: true }, { key: 'recurrence', label: 'Repeat', options: ['none','weekly','monthly','yearly'] }],
  decision: [{ key: 'options', label: 'Options considered' }, { key: 'choice', label: 'Choice' }, { key: 'rationale', label: 'Rationale' }, { key: 'assumptions', label: 'Original assumptions' }, { key: 'expected', label: 'Expected outcome' }, { key: 'reviewDate', label: 'Review date', type: 'date' }, { key: 'outcome', label: 'Observed outcome', optional: true }],
  evidence: [{ key: 'link', label: 'Proof link', type: 'url' }, { key: 'type', label: 'Type', options: ['feature','fix','test','ADR','release'] }, { key: 'tradeoff', label: 'Tradeoff' }, { key: 'impact', label: 'Verified impact', optional: true }],
  topic: [{ key: 'domain', label: 'Domain' }, { key: 'link', label: 'Resource link', type: 'url', optional: true }],
  recall: [{ key: 'topicId', label: 'Topic', type: 'topic' }, { key: 'answer', label: 'Recall answer' }, { key: 'rating', label: 'Self rating (1 to 5)', type: 'number', optional: true }],
  opportunity: [{ key: 'type', label: 'Type', options: ['job','conference','open source','learning'] }, { key: 'link', label: 'Link', type: 'url' }, { key: 'organization', label: 'Organization', optional: true }, { key: 'skills', label: 'Skills', optional: true }, { key: 'location', label: 'Location', optional: true }, { key: 'salary', label: 'Listed compensation', optional: true }, { key: 'expires', label: 'Expires', type: 'date', optional: true }],
  time: [{ key: 'minutes', label: 'Minutes', type: 'number' }, { key: 'source', label: 'Source' }, { key: 'externalId', label: 'Source record ID' }],
}

export type { Editable }
export default function RecordEditor({ kind, record, records, close }: { kind: Editable; record?: GrowthRecord; records: GrowthRecord[]; close: () => void }) {
  const [title, setTitle] = useState(record?.title ?? '')
  const [body, setBody] = useState(record?.body ?? '')
  const [date, setDate] = useState(record?.occurred_on ?? todayIST())
  const [values, setValues] = useState<Record<string, unknown>>(record?.data ?? {})
  const [pending, start] = useTransition()
  const set = (key: string, value: unknown) => setValues(v => ({ ...v, [key]: value }))
  const submit = (e: React.FormEvent) => {
    e.preventDefault()
    const data: Record<string, unknown> = {}
    for (const f of FIELDS[kind]) {
      const v = values[f.key] ?? (f.options ? f.options[0] : f.type === 'checkbox' ? false : '')
      if (v === '' && f.optional) continue
      data[f.key] = f.type === 'number' ? Number(v) : v
    }
    const finalTitle = title.trim() || body.trim().split('\n')[0].slice(0, 200)
    start(guard(async () => { await saveGrowthRecord({ id: record?.id, kind, title: finalTitle, body, data, status: record?.status ?? 'open', occurred_on: date }); close() }))
  }
  return <Modal title={`${record ? 'Edit' : 'Add'} ${kind}`} onClose={close}>
    <form onSubmit={submit} className="space-y-3">
      <label className={modalLabelClass}>Title{kind === 'note' && ' (optional)'}<input required={kind !== 'note' || !body.trim()} maxLength={200} className={modalInputClass()} value={title} onChange={e => setTitle(e.target.value)} /></label>
      <label className={modalLabelClass}>Date<input required type="date" className={modalInputClass()} value={date} onChange={e => setDate(e.target.value)} /></label>
      <label className={modalLabelClass}>Notes<textarea maxLength={10000} className={modalInputClass()} value={body} onChange={e => setBody(e.target.value)} /></label>
      {FIELDS[kind].map(f => <label key={f.key} className={modalLabelClass}>{f.label}
        {f.options || f.type === 'topic' ? <select className={modalInputClass()} required value={String(values[f.key] ?? (f.options?.[0] ?? ''))} onChange={e => set(f.key, e.target.value)}>
          {f.type === 'topic' ? <><option value="">Select topic</option>{records.filter(r => r.kind === 'topic').map(r => <option key={r.id} value={r.id}>{r.title}</option>)}</>
            : f.options?.map(o => <option key={o}>{o}</option>)}
        </select> : f.type === 'checkbox' ? <input type="checkbox" checked={!!values[f.key]} onChange={e => set(f.key, e.target.checked)} />
          : <input className={modalInputClass()} type={f.type ?? 'text'} disabled={kind === 'decision' && !!record && f.key !== 'outcome'} required={!f.optional} maxLength={500} value={String(values[f.key] ?? '')} onChange={e => set(f.key, e.target.value)} />}
      </label>)}
      <div className="flex justify-end gap-2">
        <button type="button" onClick={close} className={modalCancelButtonClass}>Cancel</button>
        <button disabled={pending} className={modalSaveButtonClass}>Save</button>
      </div>
    </form>
  </Modal>
}
