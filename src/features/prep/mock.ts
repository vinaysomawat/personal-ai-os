import type { BankQuestion } from './types'
import type { Scorecard } from './scorecard'

// The selectable mock formats follow the three real interview round types.
// Older values remain readable for saved history.
export type InterviewMockFormat = 'technical-interview' | 'machine-coding' | 'hiring-manager'
export type MockFormat = InterviewMockFormat | 'js-dsa' | 'experience-mix' | 'focused' | 'screen' | 'behavioral' | 'system-design' | 'code-review' | 'ai-system-design' | 'interview-report'

export const MOCK_FORMATS: { key: InterviewMockFormat; label: string; detail: string; minutes: number }[] = [
  { key: 'technical-interview', label: 'Technical interview', detail: 'Theory, JavaScript, algorithms, Angular, code review, frontend architecture and occasional AI topics.', minutes: 50 },
  { key: 'machine-coding', label: 'Machine coding', detail: 'Build a UI, then discuss its frontend system design and handle interviewer follow-ups.', minutes: 60 },
  { key: 'hiring-manager', label: 'Hiring manager', detail: 'Behavioral questions and a deep dive into your resume.', minutes: 45 },
]

const LEGACY_LABELS: Record<string, string> = {
  focused: 'Focused practice', screen: 'Frontend screen', behavioral: 'Behavioral round',
  'system-design': 'System design', 'machine-coding': 'Machine coding', 'code-review': 'Code review',
  'js-dsa': 'JavaScript & DSA', 'experience-mix': 'Full interview experience',
  'ai-system-design': 'AI system design', 'interview-report': 'Real interview simulation',
}
export const formatOf = (key: string) => MOCK_FORMATS.find(f => f.key === key)
  ?? { key: key as InterviewMockFormat, label: LEGACY_LABELS[key] ?? 'Interview simulation', detail: '', minutes: 0 }
// Keep the two existing weekly practice slots, now tied to source-based
// interview simulations instead of unrelated generic question categories.
export function mockFormatForDay(date: string): InterviewMockFormat | null {
  const day = new Date(`${date}T00:00:00Z`).getUTCDay()
  if (day === 4) return 'technical-interview'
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

export interface MockPrimaryCheck {
  correctness: 'correct' | 'partially_correct' | 'incorrect' | 'not_assessed'
  rating: number | null
  feedback: string
  improve: string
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

function budgetFor(format: InterviewMockFormat, q: BankQuestion): number {
  if (format === 'machine-coding') return q.category === 'system-design' ? 15 * 60 : 45 * 60
  if (format === 'technical-interview') return q.category === 'algorithm' ? 12 * 60 : 8 * 60
  if (format === 'hiring-manager') return 7 * 60
  return 8 * 60
}

export function buildMockRound(format: MockFormat, bank: BankQuestion[], ctx: {
  today: string
  weakTopics: string[]
  focusTopic?: string
  roundsSoFar: number
  reportId?: string
}): MockItem[] {
  if (!MOCK_FORMATS.some(f => f.key === format)) return []
  const categories: Record<InterviewMockFormat, string[]> = {
    'technical-interview': ['quiz', 'javascript-functions', 'algorithm', 'angular', 'code-review', 'architecture', 'ai-engineering'],
    'machine-coding': ['ui-coding', 'system-design'],
    'hiring-manager': ['behavioral', 'resume'],
  }
  const eligible = categories[format as InterviewMockFormat]
  // AI-native is an occasional technical topic, never a permanent part of every round.
  if (format === 'technical-interview' && ctx.roundsSoFar % 4 === 3) eligible.push('ai-native')
  if (format === 'machine-coding' && eligible.some(category => !bank.some(question => question.category === category))) return []
  const maxItems = format === 'technical-interview' ? 6 : format === 'hiring-manager' ? 5 : 2
  const candidates = bank.filter(q => eligible.includes(q.category))
  const byCategory = new Map<string, BankQuestion[]>()
  for (const q of candidates) byCategory.set(q.category, [...(byCategory.get(q.category) ?? []), q])
  const selected: BankQuestion[] = []
  // Machine-coding simulations follow a consistent interview sequence: build
  // the UI first, then discuss the system design around it. Other rounds rotate.
  const orderedCategories = format === 'machine-coding'
    ? eligible
    : [...eligible.slice(ctx.roundsSoFar % eligible.length), ...eligible.slice(0, ctx.roundsSoFar % eligible.length)]
  for (const category of orderedCategories) {
    const pool = byCategory.get(category) ?? []
    if (!pool.length) continue
    pool.sort((a, b) => Number(!!a.last_seen_at) - Number(!!b.last_seen_at) || (a.last_seen_at ?? '').localeCompare(b.last_seen_at ?? '') || a.id.localeCompare(b.id))
    selected.push(pool[ctx.roundsSoFar % Math.min(pool.length, 7)])
    if (selected.length >= maxItems) break
  }
  return selected.map(q => ({
    question_id: q.id, category: q.category, competency: null,
    focus_topic: q.topics[0] ?? q.category,
    prompt: q.title, url: q.url, hints: q.answer_hints, body: q.body,
    budget_seconds: budgetFor(format as InterviewMockFormat, q),
    seconds: 0, answer: '', skipped: false,
  }))
}
