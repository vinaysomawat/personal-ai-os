'use server'

import { revalidatePath } from 'next/cache'
import { z } from 'zod'
import { createClient } from '@/lib/supabase/server'
import { todayIST } from '@/lib/date'
import { askAIWithMeta } from '@/lib/ai-gateway'
import { getGrowthPreferences, getGrowthRecords, loadGrowthSnapshot } from './core'
import { editableKinds, enabled, KIND_CAP, nextOccurrence, preferencesSchema, validateRecord, type GrowthRecord } from './model'
import { weeklySnapshot } from './insights'
import { importChoice, statementRows } from './finance-import'
import { sourceFingerprint, syncSource, validSource } from './sources'
import { parseTimeSummary } from './time-import'

async function owner() {
  const db = await createClient()
  const { data: { user } } = await db.auth.getUser()
  if (!user) throw new Error('Not authenticated')
  return { db, id: user.id }
}
function refresh() { revalidatePath('/growth'); revalidatePath('/settings') }

export async function growthSettings() {
  const { db, id } = await owner()
  return getGrowthPreferences(db, id)
}
export async function saveGrowthSettings(input: unknown) {
  const p = preferencesSchema.parse(input)
  const { db, id } = await owner()
  const { error } = await db.from('growth_preferences').upsert({ user_id: id, settings: p, updated_at: new Date().toISOString() })
  if (error) throw new Error('Could not save Growth settings. Apply the Growth migration first.')
  refresh()
}
export async function growthPage() {
  const { db, id } = await owner()
  const prefs = await getGrowthPreferences(db, id)
  if (!prefs.enabled) return { prefs, records: [], snapshot: null }
  const [records, snapshot] = await Promise.all([getGrowthRecords(db, id), loadGrowthSnapshot(db, id, prefs)])
  return { prefs, records: records.filter(r => enabled(prefs, r.kind === 'source' && r.data.type === 'github' ? 'portfolio' : KIND_CAP[r.kind])), snapshot }
}
export async function saveGrowthRecord(input: unknown) {
  const r = validateRecord(input)
  const { db, id } = await owner()
  const prefs = await getGrowthPreferences(db, id)
  if (!enabled(prefs, KIND_CAP[r.kind])) throw new Error('This Growth feature is disabled')
  if (r.kind === 'decision' && r.id) {
    const { data: original } = await db.from('growth_records').select('data').eq('id', r.id).eq('user_id', id).eq('kind', 'decision').single()
    if (!original) throw new Error('Decision not found')
    // Reviews may add an outcome; retain the original decision evidence.
    const previous = original.data as Record<string, unknown>
    const outcome = (r.data as { outcome?: string }).outcome
    r.data = { ...previous, ...(outcome === undefined ? {} : { outcome }) } as typeof r.data
  }
  if (r.kind === 'recall') {
    const topicId = String((r.data as { topicId: string }).topicId)
    const { data: topic } = await db.from('growth_records').select('id').eq('id', topicId).eq('user_id', id).eq('kind', 'topic').maybeSingle()
    if (!topic) throw new Error('Topic not found')
    const rating = (r.data as { rating?: number }).rating
    if (rating) (r.data as { due?: string }).due = nextOccurrence(r.occurred_on, rating >= 4 ? 'monthly' : 'weekly') ?? undefined
  }
  if (r.kind === 'note' && (r.data as { goalId?: string }).goalId) {
    const { data } = await db.from('growth_records').select('id').eq('id', (r.data as { goalId: string }).goalId).eq('user_id', id).eq('kind', 'goal').maybeSingle()
    if (!data) throw new Error('Goal not found')
  }
  const row = { user_id: id, kind: r.kind, title: r.title, body: r.body, data: r.data, status: r.kind === 'evidence' ? 'pending' : r.status, occurred_on: r.occurred_on, updated_at: new Date().toISOString() }
  const result = r.id
    ? await db.from('growth_records').update(row).eq('id', r.id).eq('user_id', id).eq('kind', r.kind).select('id').single()
    : await db.from('growth_records').insert(row).select('id').single()
  if (result.error) throw new Error('Could not save Growth record')
  refresh()
}
export async function changeGrowthStatus(recordId: string, status: 'open' | 'done' | 'archived' | 'dismissed' | 'approved' | 'snoozed') {
  z.string().uuid().parse(recordId)
  z.enum(['open', 'done', 'archived', 'dismissed', 'approved', 'snoozed']).parse(status)
  const { db, id } = await owner()
  const prefs = await getGrowthPreferences(db, id)
  const { data, error } = await db.from('growth_records').select('*').eq('id', recordId).eq('user_id', id).single()
  if (error || !data) throw new Error('Record not found')
  const r = data as GrowthRecord
  if (!(editableKinds as readonly string[]).includes(r.kind)) throw new Error('Use the dedicated action for this record')
  if (status === 'approved' && (r.kind !== 'evidence' || !String(r.data.tradeoff ?? '').trim())) throw new Error('Add the proof tradeoff before approval')
  if (status === 'snoozed') throw new Error('Use the snooze action')
  if (!enabled(prefs, KIND_CAP[r.kind])) throw new Error('This Growth feature is disabled')
  if (status === 'done' && ['commitment', 'obligation'].includes(r.kind) && r.status !== 'done') {
    const next = nextOccurrence(r.occurred_on, String(r.data.recurrence))
    if (next) {
      const { error: insertError } = await db.from('growth_records').upsert({
        user_id: id, kind: r.kind, title: r.title, body: r.body, data: r.data,
        occurred_on: next, status: 'open', source_key: `recurrence:${r.id}:${next}`,
      }, { onConflict: 'user_id,kind,source_key', ignoreDuplicates: true })
      if (insertError) throw new Error('Could not create the next occurrence')
    }
  }
  const { error: updateError } = await db.from('growth_records').update({ status, updated_at: new Date().toISOString() }).eq('id', recordId).eq('user_id', id)
  if (updateError) throw new Error('Could not update record')
  refresh()
}
export async function deleteGrowthRecord(recordId: string) {
  z.string().uuid().parse(recordId)
  const { db, id } = await owner()
  const prefs = await getGrowthPreferences(db, id)
  const { data } = await db.from('growth_records').select('kind').eq('id', recordId).eq('user_id', id).single()
  if (!data || !(editableKinds as readonly string[]).includes(data.kind) || !enabled(prefs, KIND_CAP[data.kind as GrowthRecord['kind']])) throw new Error('Record unavailable')
  const { error } = await db.from('growth_records').delete().eq('id', recordId).eq('user_id', id)
  if (error) throw new Error('Could not delete record')
  refresh()
}
export async function snoozeGrowthRecord(recordId: string, until: string) {
  z.string().uuid().parse(recordId)
  const { dateSchema } = await import('./model')
  dateSchema.parse(until)
  if (until < todayIST()) throw new Error('Choose today or a later date')
  const { db, id } = await owner()
  const prefs = await getGrowthPreferences(db, id)
  const { data } = await db.from('growth_records').select('kind,data').eq('id', recordId).eq('user_id', id).single()
  if (!data || !['obligation','commitment'].includes(data.kind) || !enabled(prefs, KIND_CAP[data.kind as GrowthRecord['kind']])) throw new Error('Record unavailable')
  const { error } = await db.from('growth_records').update({ status: 'snoozed', data: { ...data.data, snoozedUntil: until }, updated_at: new Date().toISOString() }).eq('id', recordId).eq('user_id', id)
  if (error) throw new Error('Could not snooze record')
  refresh()
}
export async function createWeeklyReview() {
  const { db, id } = await owner()
  const p = await getGrowthPreferences(db, id)
  if (!enabled(p, 'board')) throw new Error('Weekly review is disabled')
  const [s, records] = await Promise.all([loadGrowthSnapshot(db, id, p), getGrowthRecords(db, id)])
  const review = weeklySnapshot(s, p, records)
  let body = [...review.sections, ...review.priorities.map(x => 'Consider: ' + x), review.reflection].join('\n')
  let generated = false
  if (p.aiReview) {
    const result = await askAIWithMeta('growth_review', JSON.stringify({ period: review.period, sections: review.sections, priorityCount: review.priorities.length }), 'Summarize only these aggregate observations. Return JSON with a single summary string. Do not invent facts or make medical or investment recommendations.', { userId: id })
    const parsed = z.object({ summary: z.string().min(1).max(3000) }).safeParse((() => { try { return JSON.parse(result.text) } catch { return null } })())
    if (!result.budgetExhausted && parsed.success) { body += '\n\n' + parsed.data.summary; generated = true }
  }
  const { error } = await db.from('growth_records').insert({ user_id: id, kind: 'review', title: 'Weekly review', body,
    data: { period: review.period, snapshot: JSON.stringify(review), generated }, occurred_on: todayIST(), status: 'open' })
  if (error) throw new Error('Could not save review')
  refresh()
}
export async function reviewGrowthPriority(recordId: string, index: number, response: 'accepted' | 'dismissed' | 'done') {
  z.string().uuid().parse(recordId)
  z.number().int().min(0).max(2).parse(index)
  z.enum(['accepted','dismissed','done']).parse(response)
  const { db, id } = await owner()
  if (!enabled(await getGrowthPreferences(db, id), 'board')) throw new Error('Weekly review is disabled')
  const { data: row } = await db.from('growth_records').select('data').eq('user_id', id).eq('id', recordId).eq('kind', 'review').single()
  if (!row) throw new Error('Review not found')
  let snapshot: unknown
  try { snapshot = JSON.parse(String(row.data.snapshot)) } catch { throw new Error('Invalid review') }
  const parsed = z.object({ priorities: z.array(z.string()).max(3) }).safeParse(snapshot)
  if (!parsed.success || index >= parsed.data.priorities.length) throw new Error('Priority not found')
  const { error } = await db.from('growth_records').update({
    data: { ...row.data, responses: { ...(row.data.responses ?? {}), [index]: response } }, updated_at: new Date().toISOString(),
  }).eq('user_id', id).eq('id', recordId).eq('kind', 'review')
  if (error) throw new Error('Could not save review response')
  refresh()
}
export async function growthFeedback(input: { fingerprint: string; title: string; domain: string; evidence: string; href: string }, status: 'dismissed' | 'done' | 'snoozed' | 'accepted') {
  const { db, id } = await owner()
  const p = await getGrowthPreferences(db, id)
  if (!enabled(p, 'intelligence')) throw new Error('Growth intelligence is disabled')
  const [s, records] = await Promise.all([loadGrowthSnapshot(db, id, p), getGrowthRecords(db, id)])
  const { recommendations } = await import('./insights')
  const rec = recommendations(s, p, records).find(r => r.fingerprint === input.fingerprint)
  if (!rec) throw new Error('Recommendation has changed')
  z.enum(['dismissed', 'done', 'snoozed', 'accepted']).parse(status)
  const { error } = await db.from('growth_records').upsert({ user_id: id, kind: 'recommendation', title: rec.title,
    body: '', data: { ...rec, ...(status === 'snoozed' ? { until: todayIST() } : {}) }, status,
    occurred_on: todayIST(), source_key: rec.fingerprint }, { onConflict: 'user_id,kind,source_key' })
  if (error) throw new Error('Could not save feedback')
  refresh()
}
export async function exportGrowth() {
  const { db, id } = await owner()
  const preferences = await getGrowthPreferences(db, id)
  const records: GrowthRecord[] = []
  for (let offset = 0; ; offset += 500) {
    const { data, error } = await db.from('growth_records').select('id,kind,title,body,data,status,occurred_on,source_key,created_at,updated_at')
      .eq('user_id', id).order('id').range(offset, offset + 499)
    if (error?.code === '42P01' || error?.code === 'PGRST205') return { preferences, records }
    if (error) throw new Error('Could not export Growth records')
    records.push(...(data ?? []) as GrowthRecord[])
    if (!data || data.length < 500) break
  }
  return { preferences, records }
}
export async function searchGrowthNotes(query: string) {
  const q = z.string().trim().min(1).max(200).parse(query)
  const { db, id } = await owner()
  if (!enabled(await getGrowthPreferences(db, id), 'memory')) throw new Error('Growth memory is disabled')
  const { data, error } = await db.rpc('growth_search_notes', { query: q })
  if (error) throw new Error('Could not search notes')
  return (data ?? []) as GrowthRecord[]
}
export async function previewStatement(csv: string, source: string) {
  const { db, id } = await owner()
  if (!enabled(await getGrowthPreferences(db, id), 'finance')) throw new Error('Growth finance is disabled')
  const rows = statementRows(csv, source)
  const valid = rows.flatMap(r => 'key' in r ? [r] : [])
  if (!valid.length) return rows.map(r => ({ ...r, imported: false, matches: [] as string[] }))
  const dates = valid.map(r => r.date).sort()
  const [expenses, imports] = await Promise.all([
    db.from('expenses').select('id,date,amount').eq('user_id', id).gte('date', dates[0]).lte('date', dates[dates.length - 1]).limit(5000),
    db.from('growth_records').select('source_key').eq('user_id', id).eq('kind', 'import').in('source_key', valid.map(r => r.key)),
  ])
  if (expenses.error || imports.error) throw new Error('Could not check existing expenses')
  const keys = new Set((imports.data ?? []).map(r => r.source_key))
  return rows.map(r => 'key' in r ? { ...r, imported: keys.has(r.key), matches: (expenses.data ?? []).filter(e => e.date === r.date && Number(e.amount) === Math.abs(r.amount)).map(e => String(e.id)) }
    : { ...r, imported: false, matches: [] as string[] })
}
export async function confirmStatement(csv: string, source: string, choices: unknown) {
  const selected = z.array(importChoice).max(200).parse(choices)
  const { db, id } = await owner()
  if (!enabled(await getGrowthPreferences(db, id), 'finance')) throw new Error('Growth finance is disabled')
  const rows = statementRows(csv, source)
  const byKey = new Map(rows.flatMap(r => 'key' in r ? [[r.key, r] as const] : []))
  if (new Set(selected.map(c => c.key)).size !== selected.length) throw new Error('Duplicate selection')
  const items = selected.map(c => {
    const r = byKey.get(c.key)
    if (!r || !['spend','fee','emi'].includes(c.classification) || r.amount >= 0) throw new Error('Only reviewed debits can be imported as expenses')
    if (c.classification === 'emi' && c.category !== 'EMIs') throw new Error('Classify EMI as EMIs')
    return { key: r.key, date: r.date, amount: Math.abs(r.amount), description: r.description, category: c.category, existingId: c.existingId ?? null }
  })
  const { data, error } = await db.rpc('growth_confirm_expenses', { items })
  if (error) throw new Error('Import failed. No changes were applied.')
  revalidatePath('/finance'); refresh()
  return Number(data)
}
export async function reverseStatement(recordId: string) {
  z.string().uuid().parse(recordId)
  const { db } = await owner()
  const { error } = await db.rpc('growth_reverse_expense', { record_id: recordId })
  if (error) throw new Error('Could not reverse import. Check whether the expense changed.')
  revalidatePath('/finance'); refresh()
}
export async function connectGrowthSource(type: 'github' | 'rss', url: string) {
  z.enum(['github','rss']).parse(type)
  const { db, id } = await owner()
  const p = await getGrowthPreferences(db, id)
  if (!enabled(p, type === 'github' ? 'portfolio' : 'opportunities') || !(type === 'github' ? p.github : p.feeds)) throw new Error('Source permission is disabled')
  if (!validSource(type, url)) throw new Error('Source URL is not allowed')
  const { error } = await db.from('growth_records').upsert({ user_id: id, kind: 'source', title: url.slice(0, 200),
    body: '', data: { type, url }, status: 'open', occurred_on: todayIST(), source_key: sourceFingerprint(type, url) },
  { onConflict: 'user_id,kind,source_key', ignoreDuplicates: true })
  if (error) throw new Error('Could not connect source')
  refresh()
}
export async function syncGrowthSource(recordId: string) {
  z.string().uuid().parse(recordId)
  const { db, id } = await owner()
  const p = await getGrowthPreferences(db, id)
  const { data } = await db.from('growth_records').select('data').eq('user_id', id).eq('kind', 'source').eq('id', recordId).single()
  if (!data) throw new Error('Source not found')
  const source = z.object({ type: z.enum(['github','rss']), url: z.string() }).parse(data.data)
  if (!enabled(p, source.type === 'github' ? 'portfolio' : 'opportunities') || !(source.type === 'github' ? p.github : p.feeds)) throw new Error('Source permission is disabled')
  try {
    const count = await syncSource(db, id, recordId, source.type, source.url)
    const { error } = await db.from('growth_records').update({ data: { ...source, lastSuccess: new Date().toISOString() }, updated_at: new Date().toISOString() }).eq('id', recordId).eq('user_id', id)
    if (error) throw new Error('Could not update source status')
    refresh()
    return count
  } catch {
    await db.from('growth_records').update({ data: { ...source, error: 'Source sync failed or was rate limited' } }).eq('id', recordId).eq('user_id', id)
    refresh()
    throw new Error('Source sync failed or was rate limited')
  }
}
export async function disconnectGrowthSource(recordId: string, purge: boolean) {
  z.string().uuid().parse(recordId)
  const { db, id } = await owner()
  const p = await getGrowthPreferences(db, id)
  if (!p.enabled) throw new Error('Growth is disabled')
  const { data } = await db.from('growth_records').select('id').eq('id', recordId).eq('user_id', id).eq('kind', 'source').single()
  if (!data) throw new Error('Source not found')
  if (purge) {
    const { error } = await db.from('growth_records').delete().eq('user_id', id).like('source_key', `source:${recordId}:%`)
    if (error) throw new Error('Could not purge source records')
  }
  const { error } = await db.from('growth_records').delete().eq('id', recordId).eq('user_id', id).eq('kind', 'source')
  if (error) throw new Error('Could not disconnect source')
  refresh()
}
export async function importTimeSummary(input: string, source: string, confirm: boolean) {
  const { db, id } = await owner()
  if (!enabled(await getGrowthPreferences(db, id), 'time')) throw new Error('Growth time is disabled')
  const rows = parseTimeSummary(input, source)
  if (!confirm) return rows.map(r => ({ date: r.date, minutes: r.minutes, externalId: r.externalId }))
  const { error } = await db.from('growth_records').upsert(rows.map(r => ({
    user_id: id, kind: 'time', title: source + ' · ' + r.date, body: '', status: 'open',
    occurred_on: r.date, source_key: r.key, data: { source, minutes: r.minutes, externalId: r.externalId },
  })), { onConflict: 'user_id,kind,source_key', ignoreDuplicates: true })
  if (error) throw new Error('Could not import time summaries')
  refresh()
  return rows.map(r => ({ date: r.date, minutes: r.minutes, externalId: r.externalId }))
}
