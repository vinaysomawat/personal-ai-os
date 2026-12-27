import { z } from 'zod'

export const CAPABILITIES = ['learning', 'portfolio', 'memory', 'family', 'admin', 'finance', 'time', 'health', 'opportunities', 'intelligence', 'board'] as const
export type Capability = typeof CAPABILITIES[number]
export const preferencesSchema = z.object({
  enabled: z.boolean().default(false),
  capabilities: z.array(z.enum(CAPABILITIES)).max(CAPABILITIES.length).default([]),
  weeklyDelivery: z.boolean().default(false),
  dailyDelivery: z.boolean().default(false),
  duringWar: z.boolean().default(false),
  aiReview: z.boolean().default(false),
  github: z.boolean().default(false),
  feeds: z.boolean().default(false),
  targetRoles: z.string().max(500).default(''),
  targetSkills: z.string().max(500).default(''),
  location: z.string().max(200).default(''),
  minimumSalary: z.number().min(0).max(1000000000).default(0),
  retentionDays: z.number().int().min(0).max(3650).default(0),
}).strict()
export type GrowthPreferences = z.infer<typeof preferencesSchema>
export const DEFAULT_PREFS = preferencesSchema.parse({})
export const enabled = (p: GrowthPreferences, cap: Capability) => p.enabled && p.capabilities.includes(cap)
export const dateSchema = z.string().regex(/^\d{4}-\d{2}-\d{2}$/).refine(v => {
  const d = new Date(v + 'T00:00:00Z')
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === v
}, 'Invalid calendar date')
export const safeUrl = z.string().max(500).refine(v => {
  try { const u = new URL(v); return ['https:', 'http:'].includes(u.protocol) && !u.username && !u.password } catch { return false }
}, 'Use an HTTP or HTTPS link')
const short = z.string().max(500)
const link = safeUrl.optional()
const optionalDate = dateSchema.optional()
const recurrence = z.enum(['none', 'monthly', 'yearly', 'weekly']).default('none')
export const recordSchemas = {
  goal: z.object({ domain: z.enum(['learning', 'career', 'family', 'finance', 'health', 'admin', 'other']), why: short, target: short.optional(), horizon: optionalDate }),
  note: z.object({ type: z.enum(['idea', 'lesson', 'observation', 'milestone', 'reflection']), tags: short.optional(), goalId: z.string().uuid().optional() }),
  commitment: z.object({ person: short.optional(), type: z.enum(['promise', 'birthday', 'anniversary', 'family plan', 'check-in', 'reflection']), recurrence, reminder: z.boolean().default(false) }),
  obligation: z.object({ type: z.enum(['bill', 'insurance', 'warranty', 'service', 'appointment', 'document', 'request']), issuer: short.optional(), recurrence, link, reminderId: z.string().uuid().optional() }),
  decision: z.object({ options: short, choice: short, rationale: short, assumptions: short, expected: short, reviewDate: dateSchema, outcome: short.optional() }),
  evidence: z.object({ link: safeUrl, type: z.enum(['feature', 'fix', 'test', 'ADR', 'release']), tradeoff: short, impact: short.optional() }),
  topic: z.object({ domain: short, link }),
  recall: z.object({ topicId: z.string().uuid(), answer: z.string().max(2000), rating: z.number().int().min(1).max(5).optional(), due: optionalDate }),
  opportunity: z.object({ type: z.enum(['job', 'conference', 'open source', 'learning']), link: safeUrl, organization: short.optional(), skills: short.optional(), location: short.optional(), salary: short.optional(), expires: optionalDate }),
  time: z.object({ minutes: z.number().int().min(0).max(1440), source: short, externalId: short }),
  review: z.object({ period: short, snapshot: z.string().max(8000), generated: z.boolean().default(false) }),
  recommendation: z.object({ fingerprint: short, domain: short, evidence: short, href: short, until: optionalDate, feedback: short.optional() }),
  import: z.object({ source: short, rows: z.number().int().min(0), expenseId: z.string().uuid().optional() }),
  delivery: z.object({ channel: short, period: short }),
  source: z.object({ type: z.enum(['github', 'rss']), url: safeUrl, checkpoint: short.optional(), lastSuccess: short.optional(), error: short.optional() }),
} as const
export type RecordKind = keyof typeof recordSchemas
export type GrowthRecord = { id: string; kind: RecordKind; title: string; body: string; data: Record<string, unknown>; status: string; occurred_on: string; source_key: string | null; created_at: string; updated_at: string }
export const KIND_CAP: Record<RecordKind, Capability> = {
  goal: 'intelligence', note: 'memory', commitment: 'family', obligation: 'admin',
  decision: 'intelligence', evidence: 'portfolio', topic: 'learning', recall: 'learning',
  opportunity: 'opportunities', time: 'time', review: 'board', recommendation: 'intelligence',
  import: 'finance', delivery: 'board', source: 'opportunities',
}
export const editableKinds = ['goal', 'note', 'commitment', 'obligation', 'decision', 'evidence', 'topic', 'recall', 'opportunity', 'time'] as const
export const recordInput = z.object({
  id: z.string().uuid().optional(), kind: z.enum(editableKinds), title: z.string().trim().min(1).max(200),
  body: z.string().max(10000).default(''), data: z.record(z.string(), z.unknown()),
  status: z.enum(['open', 'done', 'snoozed', 'archived', 'approved', 'dismissed', 'accepted', 'pending']).default('open'),
  occurred_on: dateSchema,
})
export function validateRecord(input: unknown) {
  const r = recordInput.parse(input)
  return { ...r, data: recordSchemas[r.kind].parse(r.data) }
}
export function addDays(date: string, days: number): string {
  const d = new Date(dateSchema.parse(date) + 'T00:00:00Z')
  d.setUTCDate(d.getUTCDate() + days)
  return d.toISOString().slice(0, 10)
}
export function nextOccurrence(date: string, recurrence: string): string | null {
  if (recurrence === 'weekly') return addDays(date, 7)
  if (recurrence !== 'monthly' && recurrence !== 'yearly') return null
  const [y, m, day] = dateSchema.parse(date).split('-').map(Number)
  const first = new Date(Date.UTC(y + (recurrence === 'yearly' ? 1 : 0), m - 1 + (recurrence === 'monthly' ? 1 : 0), 1))
  const last = new Date(Date.UTC(first.getUTCFullYear(), first.getUTCMonth() + 1, 0)).getUTCDate()
  first.setUTCDate(Math.min(day, last))
  return first.toISOString().slice(0, 10)
}
export function mastery(ratings: (number | null)[], lastSeen: string | null) {
  const scored = ratings.filter((r): r is number => r !== null && Number.isFinite(r))
  const level = !ratings.length ? 'Not assessed' : !scored.length ? 'Learning'
    : scored.length >= 3 && scored.slice(0, 3).every(r => r >= 7) ? 'Demonstrated' : 'Practiced'
  return { level, count: ratings.length, lastSeen }
}
// Union of measured intervals. Missing time is never assigned an activity.
export function unionSeconds(intervals: { start: number; end: number }[]): number {
  const sorted = intervals.filter(x => Number.isFinite(x.start) && Number.isFinite(x.end) && x.end > x.start).sort((a, b) => a.start - b.start)
  let total = 0, end = -Infinity
  for (const x of sorted) { total += Math.max(0, x.end - Math.max(x.start, end)); end = Math.max(end, x.end) }
  return total
}
