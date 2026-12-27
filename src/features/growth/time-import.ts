import { createHash } from 'node:crypto'
import { z } from 'zod'
import { dateSchema } from './model'
import { parseCsv } from './finance-import'

const rowSchema = z.object({ date: dateSchema, minutes: z.number().int().min(0).max(1440), externalId: z.string().min(1).max(200) })
export function parseTimeSummary(input: string, source: string) {
  if (!/^[a-zA-Z0-9 _-]{1,60}$/.test(source) || input.length > 100000) throw new Error('Invalid source or input size')
  let raw: unknown
  if (input.trimStart().startsWith('[')) raw = JSON.parse(input)
  else {
    const [head, ...rows] = parseCsv(input)
    if (!head || ['date','minutes','externalId'].some(k => !head.includes(k))) throw new Error('Use date,minutes,externalId columns')
    raw = rows.map(row => { const obj = Object.fromEntries(head.map((k, i) => [k, row[i] ?? ''])); return { ...obj, minutes: obj.minutes ? Number(obj.minutes) : NaN } })
  }
  const rows = z.array(rowSchema).max(200).parse(raw)
  if (new Set(rows.map(r => r.externalId)).size !== rows.length) throw new Error('Duplicate source IDs')
  return rows.map(r => ({ ...r, source, key: 'time:' + createHash('sha256').update(JSON.stringify([source, r.externalId])).digest('hex') }))
}
