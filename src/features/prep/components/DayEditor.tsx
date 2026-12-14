'use client'

import { useMemo, useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import { GripVertical, Plus, Scissors, X } from 'lucide-react'
import Card from '@/components/Card'
import { modalCancelButtonClass, modalSaveButtonClass } from '@/components/Modal'
import { savePrepTemplate } from '../actions'
import { DEFAULT_TEMPLATE, PLAN_LABEL, layoutDay, type DayBreak, type DayRoutine, type DayTemplate, type PlanKey, type TodayPatch } from '../dayplan'
import { hm } from '../war'
import { span } from '../timeline'
import type { PrepBlock, PrepSession } from '../types'
import { baseKey } from '../hunt'

// Edit today / Edit default plan — both keep a draft with a live preview and
// save only on Save (nothing is written while you change fields).

const INPUT = 'bg-surface-2 border border-border-strong rounded-[6px] px-1.5 py-[3px] text-[12px] text-fg-primary outline-none focus:border-accent'
const toHHMM = (min: number) => { const m = ((min % 1440) + 1440) % 1440; return `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}` }
const fromHHMM = (v: string) => { const [h, m] = v.split(':').map(Number); return h * 60 + m }
// Times before the 4am rollover belong to the end of the day (prep minutes).
const prepMin = (v: string) => { const m = fromHHMM(v); return m < 4 * 60 ? m + 1440 : m }
// The key for one more slot of a plan item: the plain key if free, else `<key>~<n>`.
const nextKey = (base: string, used: Set<string>) => { if (!used.has(base)) return base; let n = 2; while (used.has(`${base}~${n}`)) n++; return `${base}~${n}` }
const num = (v: string, fallback: number) => { const n = Math.round(Number(v)); return Number.isFinite(n) ? n : fallback }
const CORE_PLAN_KEYS: PlanKey[] = ['bank:interview-experience', 'apply']

function ErrorLine({ error }: { error: string | null }) {
  return error ? <p className="text-[12px] text-risk">{error}</p> : null
}

// ---------------- Edit today ----------------

type Item = { key: string; minutes: number; label: string; done: boolean }

// Only what changed between the saved day and the draft (dayplan.ts
// TodayPatch): the order is sent only when slots were moved.
function diffToday(saved: { blocks: PrepBlock[] }, draft: { items: Item[] }): TodayPatch {
  const p: TodayPatch = {}
  const before = new Map(saved.blocks.map(b => [b.key, b]))
  const after = new Set(draft.items.map(i => i.key))
  const remove = saved.blocks.filter(b => !after.has(b.key)).map(b => b.key)
  const add = draft.items.filter(i => !before.has(i.key)).map(i => ({ key: i.key, minutes: i.minutes, ...(i.key.startsWith('custom:') ? { label: i.label } : {}) }))
  const minutes: Record<string, number> = {}, labels: Record<string, string> = {}
  for (const i of draft.items) {
    const b = before.get(i.key)
    if (!b) continue
    if (b.minutes !== i.minutes) minutes[i.key] = i.minutes
    if (i.key.startsWith('custom:') && b.label !== i.label) labels[i.key] = i.label
  }
  if (remove.length) p.remove = remove
  if (add.length) p.add = add
  if (Object.keys(minutes).length) p.minutes = minutes
  if (Object.keys(labels).length) p.labels = labels
  // Removing and appending keep the rest in place; anything else is a move.
  const expected = [...saved.blocks.map(b => b.key).filter(k => after.has(k)), ...add.map(a => a.key)]
  const order = draft.items.map(i => i.key)
  if (expected.join() !== order.join()) p.order = order
  return p
}

export function EditToday({ template, startMin, breaks: savedBreaks, blocks, error: saveError, onSave, onCancel }: {
  template: DayTemplate
  startMin: number
  breaks: DayBreak[]
  blocks: PrepBlock[]
  // A failed save, shown when the editor reopens.
  error: string | null
  // Applies the patch at once and saves it behind (PrepView).
  onSave: (patch: TodayPatch) => void
  onCancel: () => void
}) {
  const start = startMin
  const [items, setItems] = useState<Item[]>(() => blocks.map(b => ({ key: b.key, minutes: b.minutes, label: b.label, done: b.done })))
  const [adding, setAdding] = useState('')
  const [error, setError] = useState<string | null>(saveError)
  const preview = useMemo(() => layoutDay(items.map(i => ({ key: i.key, label: i.label, minutes: i.minutes, done: i.done, detail: '', href: '' })), template, start, savedBreaks), [items, template, start, savedBreaks])
  const used = new Set(items.map(i => i.key))
  // Every plan item can be added again as another slot (the mock is one a day).
  const addable = CORE_PLAN_KEYS
  const split = (i: number) => setItems(prev => {
    const it = prev[i]
    const first = Math.max(5, Math.round(it.minutes / 10) * 5)
    const keys = new Set(prev.map(x => x.key))
    return [...prev.slice(0, i), { ...it, minutes: first }, { key: nextKey(baseKey(it.key), keys), minutes: it.minutes - first, label: it.label, done: false }, ...prev.slice(i + 1)]
  })
  const move = (i: number, d: -1 | 1) => setItems(prev => { const n = [...prev]; const j = i + d; if (j < 0 || j >= n.length) return prev; [n[i], n[j]] = [n[j], n[i]]; return n })
  // Drag a slot by its handle (pointer events, so touch works too): the row
  // under the pointer makes room as you drag. ↑ / ↓ on the handle move it too.
  const [dragKey, setDragKey] = useState<string | null>(null)
  const dragTo = (x: number, y: number) => {
    if (!dragKey) return
    const row = document.elementFromPoint(x, y)?.closest<HTMLElement>('[data-slot]')
    const over = row?.dataset.slot
    if (!row || !over || over === dragKey) return
    // Swap once past the row's middle, so rows of different heights don't flicker.
    const r = row.getBoundingClientRect(), mid = r.top + r.height / 2
    setItems(prev => {
      const from = prev.findIndex(p => p.key === dragKey), to = prev.findIndex(p => p.key === over)
      if (from < 0 || to < 0 || (to > from ? y < mid : y > mid)) return prev
      const n = [...prev]; n.splice(to, 0, n.splice(from, 1)[0]); return n
    })
  }
  const patch = (i: number, p: Partial<Item>) => setItems(prev => prev.map((x, k) => k === i ? { ...x, ...p } : x))
  const add = () => {
    if (!adding) return
    const key = adding === 'custom' ? `custom:${Date.now()}` : nextKey(adding, used)
    const minutes = adding === 'custom' ? 30 : template.minutes[adding] || 30
    setItems(prev => [...prev, { key, minutes, label: adding === 'custom' ? '' : PLAN_LABEL[adding as PlanKey], done: false }])
    setAdding('')
  }
  const save = () => {
    setError(null)
    if (items.some(i => i.key.startsWith('custom:') && !i.label.trim())) { setError('Name your own slots'); return }
    onSave(diffToday({ blocks }, { items }))
  }
  const total = items.reduce((s, i) => s + i.minutes, 0)
  return (
    <Card title="Edit today" action={<span className="text-[11px] text-fg-tertiary tabular-nums">{items.length} slots · {hm(total)}</span>}>
      <div className="grid grid-cols-1 lg:grid-cols-[1fr_320px] gap-3 items-start">
        <div className="space-y-3 min-w-0">
          <ol className="flex flex-col gap-1">
            {items.map((it, i) => (
              <li key={it.key} data-slot={it.key} className={`grid grid-cols-[auto_1fr_auto_auto_auto] items-center gap-1.5 rounded-[8px] px-1.5 py-1 ${dragKey === it.key ? 'ring-1 ring-accent shadow-sm' : ''} ${it.done ? 'bg-good-soft' : 'bg-surface-2'}`}>
                <button aria-label="Drag to reorder (or ↑ / ↓)" title="Drag to reorder"
                  onPointerDown={e => { e.preventDefault(); e.currentTarget.setPointerCapture(e.pointerId); setDragKey(it.key) }}
                  onPointerMove={e => dragKey === it.key && dragTo(e.clientX, e.clientY)}
                  onPointerUp={() => setDragKey(null)} onPointerCancel={() => setDragKey(null)}
                  onKeyDown={e => { if (e.key === 'ArrowUp' || e.key === 'ArrowDown') { e.preventDefault(); move(i, e.key === 'ArrowUp' ? -1 : 1) } }}
                  className={`touch-none -my-1 py-1 ${dragKey === it.key ? 'cursor-grabbing text-accent' : 'cursor-grab text-fg-tertiary hover:text-accent'}`}><GripVertical size={14} /></button>
                {it.key.startsWith('custom:')
                  ? <input value={it.label} onChange={e => patch(i, { label: e.target.value })} placeholder="Your slot, e.g. Call with recruiter" className={`${INPUT} min-w-0`} />
                  : <span className="text-[12.5px] text-fg-primary truncate">{it.done && '✓ '}{it.label}{it.key.includes('~') && <span className="text-fg-tertiary"> · slot {it.key.split('~')[1]}</span>}</span>}
                <span className="inline-flex items-center gap-1 text-[11px] text-fg-tertiary">
                  <input type="number" min={5} max={1440} step={5} value={it.minutes} onChange={e => patch(i, { minutes: num(e.target.value, it.minutes) })} className={`${INPUT} w-[58px] tabular-nums`} aria-label="Minutes" />
                  min
                </span>
                {it.minutes >= 10 && !it.done
                  ? <button onClick={() => split(i)} aria-label="Split into two slots" title="Split into two slots" className="text-fg-tertiary hover:text-accent"><Scissors size={13} /></button>
                  : <span className="w-[13px]" />}
                <button onClick={() => setItems(prev => prev.filter((_, k) => k !== i))} aria-label="Remove" className="text-fg-tertiary hover:text-risk"><X size={14} /></button>
              </li>
            ))}
          </ol>
          <div className="flex flex-wrap items-center gap-1.5">
            <select value={adding} onChange={e => setAdding(e.target.value)} className={INPUT} aria-label="Add a slot">
              <option value="">Add a slot…</option>
              {addable.map(k => <option key={k} value={k}>{PLAN_LABEL[k]}{used.has(k) ? ' — another slot' : ''}</option>)}
              <option value="custom">Your own slot…</option>
            </select>
            <button onClick={add} disabled={!adding} className={`${modalCancelButtonClass} !py-[4px] inline-flex items-center gap-1 disabled:opacity-40`}><Plus size={12} /> Add</button>
          </div>
          <ErrorLine error={error} />
          <div className="flex gap-2">
            <button onClick={save} className={`${modalSaveButtonClass} !py-[6px]`}>Save</button>
            <button onClick={onCancel} className={`${modalCancelButtonClass} !py-[6px]`}>Cancel</button>
          </div>
        </div>
        <div className="rounded-[9px] border border-border p-2 min-w-0">
          <p className="text-[11px] font-semibold text-fg-tertiary uppercase tracking-[0.4px] mb-1">Preview</p>
          <ol className="flex flex-col">
            {preview.rows.map((r, i) => (
              <li key={i} className="grid grid-cols-[96px_1fr] gap-2 text-[11.5px] py-[2px]">
                <span className="tabular-nums text-fg-tertiary">{span(r)}</span>
                <span className={`truncate ${r.kind === 'block' ? 'text-fg-primary font-medium' : 'text-fg-tertiary'}`}>{r.label}</span>
              </li>
            ))}
          </ol>
          {preview.dropped.length > 0 && <p className="text-[11.5px] text-warn mt-1.5">Doesn&apos;t fit: {preview.dropped.map(b => b.label).join(', ')} — shorten or remove slots.</p>}
        </div>
      </div>
    </Card>
  )
}

// ---------------- Edit default plan ----------------

export function EditDefaultPlan({ template, dayStartMin, onCancel, onSessionUpdated }: {
  template: DayTemplate
  dayStartMin: number
  onCancel: () => void
  onSessionUpdated: (session: PrepSession | null) => void
}) {
  const router = useRouter()
  const [t, setT] = useState<DayTemplate>(() => structuredClone(template))
  // Session boundaries are fixed internally; this editor only adjusts routine
  // blocks and preparation minutes.
  const start = t.sessions[0]?.start ?? dayStartMin
  const [error, setError] = useState<string | null>(null)
  const [saving, startSave] = useTransition()
  // Times after midnight belong to the end of the day.
  const sessionMin = (v: string) => { const m = fromHHMM(v); return m < start - 60 ? m + 1440 : m }
  const setMinutes = (key: string, v: number) => setT(prev => ({ ...prev, minutes: { ...prev.minutes, [key]: Math.max(0, v) } }))
  const setRoutine = (i: number, patch: Partial<DayRoutine>) => setT(prev => ({ ...prev, routines: (prev.routines ?? []).map((r, k) => k === i ? { ...r, ...patch } : r) }))
  const total = Object.entries(t.minutes).reduce((s, [k, v]) => s + (k === 'mock' ? 0 : v), 0)
  const save = () => {
    setError(null)
    startSave(async () => {
      try {
        const updatedSession = await savePrepTemplate(t, dayStartMin)
        onSessionUpdated(updatedSession)
        router.refresh()
        onCancel()
      }
      catch (e) { setError(e instanceof Error ? e.message : 'Could not save') }
    })
  }
  return (
    <Card title="Default plan" action={<span className="text-[11px] text-fg-tertiary">daily routine and prep minutes · updates today and future days</span>}>
      <div className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-[8px] border border-border bg-surface-2 px-2.5 py-2">
          <p className="text-[11.5px] text-fg-secondary">A focused day with gym, library, breaks, meals, revision and sleep built in.</p>
          <button onClick={() => { setT(structuredClone(DEFAULT_TEMPLATE)); setError(null) }} className="text-[11px] font-semibold text-accent hover:underline">Load productive day</button>
        </div>
        <div>
          <details className="rounded-[9px] border border-border px-2.5 py-2">
            <summary className="text-[12px] font-semibold text-fg-primary cursor-pointer">Daily routine · wake, gym, meals and sleep</summary>
            <ol className="flex flex-col gap-1 mt-2">
              {(t.routines ?? []).map((r, i) => (
                <li key={`${r.label}-${i}`} className="flex flex-wrap items-center gap-1.5 text-[12px] text-fg-secondary">
                  <input value={r.label} onChange={e => setRoutine(i, { label: e.target.value })} className={`${INPUT} flex-1 min-w-[120px]`} aria-label="Routine activity" />
                  <input type="time" step={900} value={toHHMM(r.start)} onChange={e => e.target.value && setRoutine(i, { start: sessionMin(e.target.value) })} className={INPUT} aria-label="Routine starts" />
                  –
                  <input type="time" step={900} value={toHHMM(r.end)} onChange={e => e.target.value && setRoutine(i, { end: sessionMin(e.target.value) })} className={INPUT} aria-label="Routine ends" />
                  <button onClick={() => setT(prev => ({ ...prev, routines: (prev.routines ?? []).filter((_, k) => k !== i) }))} aria-label="Remove routine" className="text-fg-tertiary hover:text-risk"><X size={13} /></button>
                </li>
              ))}
            </ol>
            <button onClick={() => setT(prev => ({ ...prev, routines: [...(prev.routines ?? []), { label: 'Routine', start: start, end: start + 30 }] }))} className="mt-1 text-[11px] text-accent hover:underline">+ Add routine</button>
            <p className="text-[10.5px] text-fg-tertiary mt-1">Routine events reserve time on the timeline; only prep blocks count toward practice.</p>
          </details>
        </div>
        <div>
          <p className="text-[11px] font-semibold text-fg-tertiary uppercase tracking-[0.4px] mb-1">Minutes per day <span className="normal-case font-normal">· the same every day</span></p>
          <ol className="grid grid-cols-1 sm:grid-cols-2 gap-x-4 gap-y-1">
            {CORE_PLAN_KEYS.map(key => (
              <li key={key} className="flex items-center justify-between gap-2 text-[12px]">
                <span className="text-fg-primary truncate">{PLAN_LABEL[key]}</span>
                <span className="inline-flex items-center gap-1 text-[11px] text-fg-tertiary shrink-0"><input type="number" min={0} max={1440} step={5} value={t.minutes[key] ?? 0} onChange={e => setMinutes(key, num(e.target.value, 0))} className={`${INPUT} w-[56px] text-center tabular-nums`} aria-label={`${PLAN_LABEL[key]} minutes a day`} /> min</span>
              </li>
            ))}
          </ol>
          <p className="text-[11.5px] mt-1.5 text-fg-tertiary tabular-nums">Prep blocks {hm(total)} · Routine blocks don&apos;t count as prep.</p>
        </div>
        <ErrorLine error={error} />
        <div className="flex gap-2">
          <button onClick={save} disabled={saving} className={`${modalSaveButtonClass} !py-[6px]`}>{saving ? 'Saving…' : 'Save'}</button>
          <button onClick={onCancel} disabled={saving} className={`${modalCancelButtonClass} !py-[6px]`}>Cancel</button>
        </div>
      </div>
    </Card>
  )
}
