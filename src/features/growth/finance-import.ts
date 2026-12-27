import { createHash } from 'node:crypto'
import { z } from 'zod'
import { CATEGORIES } from '@/features/finance/types'
import { dateSchema } from './model'

// Quoted commas, escaped quotes and newlines are supported.
export function parseCsv(text: string): string[][] {
  if (text.length > 100000) throw new Error('CSV exceeds 100 KB')
  const rows: string[][] = [], row: string[] = []
  let field = '', quoted = false
  for (let i = 0; i < text.length; i++) {
    const c = text[i]
    if (c === '"') {
      if (quoted && text[i + 1] === '"') { field += '"'; i++ }
      else quoted = !quoted
    } else if (!quoted && (c === ',' || c === '\n' || c === '\r')) {
      row.push(field.trim()); field = ''
      if (c !== ',') {
        if (c === '\r' && text[i + 1] === '\n') i++
        if (row.some(Boolean)) rows.push([...row])
        row.length = 0
      }
    } else field += c
  }
  if (quoted) throw new Error('Unclosed CSV quote')
  row.push(field.trim()); if (row.some(Boolean)) rows.push(row)
  return rows
}
const inputRow = z.object({
  date: dateSchema, amount: z.number().finite().min(-100000000).max(100000000).refine(n => n !== 0),
  currency: z.literal('INR'), description: z.string().min(1).max(500), external_id: z.string().max(200),
})
export function statementRows(csv: string, source: string) {
  if (!/^[a-zA-Z0-9 _-]{1,60}$/.test(source)) throw new Error('Use a short source label')
  const [head, ...rows] = parseCsv(csv.replace(/^\uFEFF/, ''))
  if (!head || rows.length > 200) throw new Error('Provide a header and at most 200 rows')
  const cols = head.map(x => x.toLowerCase())
  if (['date','amount','currency','description'].some(k => !cols.includes(k))) throw new Error('Required columns: date, amount, currency, description')
  const seen = new Map<string, number>()
  return rows.map((row, index) => {
    const obj = Object.fromEntries(cols.map((c, i) => [c, row[i] ?? '']))
    const parsed = inputRow.safeParse({ ...obj, amount: obj.amount?.trim() ? Number(obj.amount) : NaN, currency: obj.currency?.toUpperCase(), external_id: obj.external_id ?? '' })
    if (!parsed.success) return { index, error: 'Invalid date, amount, currency or description' } as const
    const r = parsed.data
    const identity = r.external_id ? 'id:' + r.external_id : JSON.stringify([r.date, r.amount, r.currency, r.description])
    const occurrence = seen.get(identity) ?? 0
    seen.set(identity, occurrence + 1)
    if (r.external_id && occurrence) return { index, error: 'Duplicate external ID in this file' } as const
    const hash = createHash('sha256').update(JSON.stringify([source, identity, occurrence])).digest('hex')
    return { index, ...r, key: 'statement:' + hash } as const
  })
}
export const importChoice = z.object({
  key: z.string().regex(/^statement:[a-f0-9]{64}$/),
  classification: z.enum(['spend','fee','emi','refund','transfer','card repayment','credit','unknown']),
  category: z.enum(CATEGORIES), existingId: z.string().uuid().optional(),
})
