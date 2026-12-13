import { toPrepDateStr } from '@/lib/date'
import type { BankQuestion, CompetencyKey } from './types'
import type { Scorecard } from './scorecard'

// Mock rounds are interview simulations drawn from the real interview
// experience category. The old values remain readable for saved history.
export type InterviewMockFormat = 'machine-coding' | 'js-dsa' | 'hiring-manager' | 'experience-mix'
export type MockFormat = InterviewMockFormat | 'focused' | 'screen' | 'behavioral' | 'system-design' | 'code-review' | 'ai-system-design' | 'interview-report'

export const MOCK_FORMATS: { key: InterviewMockFormat; label: string; detail: string; minutes: number }[] = [
  { key: 'machine-coding', label: 'Machine coding', detail: 'Build and explain a real interview task, with interviewer follow-ups.', minutes: 60 },
  { key: 'js-dsa', label: 'JavaScript & DSA', detail: 'Work through JavaScript, browser and problem-solving questions from real rounds.', minutes: 45 },
  { key: 'hiring-manager', label: 'Hiring manager', detail: 'Project depth, ownership, decisions and behavioral follow-ups.', minutes: 45 },
  { key: 'experience-mix', label: 'Full interview experience', detail: 'Replay the selected company experience in its reported round and question order.', minutes: 60 },
]

const LEGACY_LABELS: Record<string, string> = {
  focused: 'Focused practice', screen: 'Frontend screen', behavioral: 'Behavioral round',
  'system-design': 'System design', 'machine-coding': 'Machine coding', 'code-review': 'Code review',
  'ai-system-design': 'AI system design', 'interview-report': 'Real interview simulation',
}
export const formatOf = (key: string) => MOCK_FORMATS.find(f => f.key === key)
  ?? { key: key as InterviewMockFormat, label: LEGACY_LABELS[key] ?? 'Interview simulation', detail: '', minutes: 0 }
export const formatMinutes = (key: string) => formatOf(key).minutes

// Keep the two existing weekly practice slots, now tied to source-based
// interview simulations instead of unrelated generic question categories.
export function mockFormatForDay(date: string): InterviewMockFormat | null {
  const day = new Date(`${date}T00:00:00Z`).getUTCDay()
  if (day === 4) return 'js-dsa'
  if (day === 6) return 'machine-coding'
  return null
}

export interface MockItem {
  question_id: string | null
  category: string
  competency: string | null
  focus_topic?: string
  follow_up?: boolean
  prompt: string
  url: string | null
  hints: string | null
  body?: string | null
  source_company?: string | null
  source_report_date?: string | null
  source_interview_date?: string | null
  source_round?: string | null
  source_report_id?: string | null
  budget_seconds: number
  seconds: number
  answer: string
  skipped: boolean
}

export interface MockReview {
  verdict: string
  outcome: string
  summary: string
  strengths: string[]
  fixes: string[]
  notes: string[]
  ratings: (number | null)[]
  score: number | null
  cards?: (Scorecard | null)[]
}

export const roundScore = (ratings: (number | null)[]): number | null => {
  const rated = ratings.filter((r): r is number => typeof r === 'number')
  return rated.length ? Math.round((rated.reduce((s, r) => s + r, 0) / rated.length) * 10) / 10 : null
}

export interface MockRound {
  id: string
  format: MockFormat
  items: MockItem[]
  duration_seconds: number
  created_at: string
  review: MockReview | null
}

export interface InterviewReportOption {
  id: string
  company: string
  reportDate: string | null
  interviewDate: string | null
  questions: number
}

export function interviewReportOptions(bank: BankQuestion[]): InterviewReportOption[] {
  const reports = new Map<string, InterviewReportOption>()
  for (const q of bank) {
    if (q.category !== 'interview-experience') continue
    for (const source of q.interview_sources ?? []) {
      const current = reports.get(source.report_id)
      if (current) current.questions++
      else reports.set(source.report_id, { id: source.report_id, company: source.company, reportDate: source.report_date, interviewDate: source.interview_date, questions: 1 })
    }
  }
  return [...reports.values()].sort((a, b) => a.company.localeCompare(b.company) || (b.reportDate ?? '').localeCompare(a.reportDate ?? ''))
}

function isForRound(format: InterviewMockFormat, q: BankQuestion, source: NonNullable<BankQuestion['interview_sources']>[number]): boolean {
  if (format === 'experience-mix') return true
  const type = source.question_type ?? ''
  const round = source.round ?? ''
  if (format === 'machine-coding') return type === 'ui-coding' || /machine\s*cod|ui\s*cod/i.test(round)
  if (format === 'js-dsa') return ['algorithm', 'javascript-functions', 'quiz'].includes(type) || /javascript|\bjs\b|\bdsa\b|problem.?solv|coding assessment/i.test(round)
  if (format === 'hiring-manager') return ['behavioral', 'resume'].includes(type) || /hiring manager|managerial|\bhm\b|behavioral|hr fit/i.test(round)
  return false
}

function budgetFor(format: InterviewMockFormat, q: BankQuestion, source: NonNullable<BankQuestion['interview_sources']>[number]): number {
  if (format === 'machine-coding') return 60 * 60
  if (format === 'js-dsa') return 10 * 60
  if (format === 'hiring-manager') return 7 * 60
  const type = source.question_type ?? ''
  if (type === 'ui-coding') return 30 * 60
  if (type === 'system-design') return 20 * 60
  if (type === 'algorithm' || type === 'javascript-functions') return 10 * 60
  return q.topics.some(t => /behavioral|leadership/i.test(t)) ? 5 * 60 : 7 * 60
}

export function buildMockRound(format: MockFormat, bank: BankQuestion[], ctx: {
  today: string
  weakTopics: string[]
  focusTopic?: string
  competencyOrder: CompetencyKey[]
  roundsSoFar: number
  reportId?: string
}): MockItem[] {
  if (!MOCK_FORMATS.some(f => f.key === format)) return []
  const candidates = bank.flatMap(q => q.category === 'interview-experience'
    ? (q.interview_sources ?? []).filter(source => isForRound(format as InterviewMockFormat, q, source)).map(source => ({ q, source }))
    : [])
  const reportIds = ctx.reportId
    ? [ctx.reportId]
    : [...new Set(candidates.map(item => item.source.report_id))]
  const reportChoices = reportIds.map(id => {
    const items = candidates.filter(item => item.source.report_id === id)
    const unseen = items.filter(({ q }) => !q.last_seen_at).length
    const report = interviewReportOptions(bank).find(x => x.id === id)
    return { id, items, unseen, company: report?.company ?? '', date: report?.reportDate ?? '' }
  }).filter(r => r.items.length)
    .sort((a, b) => b.unseen - a.unseen || b.date.localeCompare(a.date) || a.company.localeCompare(b.company))
  if (!reportChoices.length) return []
  const choice = reportChoices[ctx.roundsSoFar % reportChoices.length]
  const ordered = choice.items.sort((a, b) => a.source.order - b.source.order)
  const selected = format === 'machine-coding' ? ordered.slice(0, 1) : ordered
  return selected.map(({ q, source }) => ({
    question_id: q.id, category: 'interview-experience', competency: null,
    focus_topic: q.topics[0] ?? 'Frontend engineering',
    prompt: q.title, url: null, hints: q.answer_hints, body: q.body,
    source_company: source.company, source_report_date: source.report_date,
    source_interview_date: source.interview_date, source_round: source.round,
    source_report_id: source.report_id,
    budget_seconds: budgetFor(format as InterviewMockFormat, q, source),
    seconds: 0, answer: '', skipped: false,
  }))
}
