import type { DayBreak, DayTemplate } from './dayplan'

export interface PrepBlock {
  // Interview War Mode: 'bank:<category>', 'mock', 'learn', 'build' (older days
  // also hold 'lead', 'outreach', 'company:<applicationId>', 'fight:<area>', 'mock:<format>').
  key: string
  label: string
  detail: string
  minutes: number
  href: string
  done: boolean
  // Extra deep links shown under the block (Company Prep Mode, v4.0).
  links?: { label: string; href: string }[]
}

export interface PrepSettings {
  // When the day starts by default, minutes after IST midnight (the first
  // session's start — dayplan.ts; a day can override it).
  day_start_min: number
  // The day template over the defaults (dayplan.ts DayTemplate), null = defaults.
  day_template: Partial<DayTemplate> | null
}

// A coding_questions row plus when it was last practiced (in the Question
// Bank / a Mock Round, or completed in the old Coding module — kept as history).
export interface BankQuestion {
  id: string
  title: string
  difficulty: string
  url: string | null
  category: string
  topics: string[]
  last_seen_at: string | null
  last_answer: string | null
  // Explicit practice order (AI-native section); null = difficulty order.
  sort_order: number | null
  // Expected areas an answer should cover (AI-native scenarios).
  answer_hints: string | null
  // Code shown above the answer box (code-review diffs).
  body: string | null
  // Latest AI rating (1–10) of your answer, from a Question Bank or Mock
  // Round review.
  last_rating: number | null
  last_rated_at: string | null
  // Times answered: 1 with last_seen_at today = new today, so coverage rose.
  attempts?: number
  // Set the first time the model answer or key points were ever revealed for
  // this question (never cleared) — a rating taken after this is excluded
  // from Coverage's "earned" count, the readiness matrix and the gates.
  revealed_at: string | null
  // A canonical question can appear in multiple company reports. The report
  // date is publication date; interview_date is only filled when stated.
  interview_sources?: InterviewQuestionSource[]
}

export interface InterviewQuestionSource {
  report_id: string
  company: string
  // Category before all source questions were grouped into the dedicated
  // `interview-experience` Question Bank category.
  question_type?: string
  report_date: string | null
  interview_date: string | null
  round: string | null
  order: number
}

export interface PrepSession {
  id: string
  date: string
  focus: string
  // The day's plan items in their order (dayplan.ts layoutDay puts them on the clock).
  blocks: PrepBlock[]
  completed_at: string | null
  // Today's own start (Edit today), null = prep_settings.day_start_min.
  start_min: number | null
  // Your breaks today, fixed start / end (dayplan.ts), null = none.
  breaks: DayBreak[] | null
}

// The Senior Frontend / AI Product Engineer interview surface, as the readiness matrix's
// rows. Each area is fed by quiz topics, coding
// question topics/categories, and/or story coverage.
export const READINESS_AREAS = [
  { key: 'js', label: 'JavaScript depth', quizTopics: ['JavaScript'], codingTopics: ['JavaScript Fundamentals', 'Async & Promises', 'Array & Object Methods'], href: '/prep?tab=questions&cat=quiz' },
  { key: 'ts', label: 'TypeScript', quizTopics: ['TypeScript'], codingTopics: ['TypeScript'], href: '/prep?tab=questions&cat=quiz' },
  { key: 'react', label: 'React / Next.js', quizTopics: ['React', 'Next.js', 'State Management'], codingTopics: ['React & State Management'], href: '/prep?tab=questions&cat=quiz' },
  { key: 'angular', label: 'Angular internals', quizTopics: [], codingTopics: [], href: '/prep?tab=questions&cat=angular' },
  { key: 'css', label: 'CSS & layout', quizTopics: ['HTML/CSS', 'CSS Architecture'], codingTopics: ['CSS & Layout'], href: '/prep?tab=questions&cat=quiz' },
  { key: 'a11y', label: 'Accessibility', quizTopics: ['Accessibility'], codingTopics: ['Accessibility'], href: '/prep?tab=questions&cat=quiz' },
  { key: 'perf', label: 'Performance', quizTopics: ['Performance'], codingTopics: ['Performance'], href: '/prep?tab=questions&cat=quiz' },
  { key: 'testing', label: 'Testing', quizTopics: ['Testing'], codingTopics: ['Testing'], href: '/prep?tab=questions&cat=quiz' },
  { key: 'browser', label: 'Browser, network & security', quizTopics: ['Browser Internals', 'Web Security', 'APIs'], codingTopics: ['DOM & Browser APIs', 'Networking & APIs'], href: '/prep?tab=questions&cat=quiz' },
  { key: 'sysdesign', label: 'Frontend system design', quizTopics: ['System Design', 'Micro-frontends', 'Design Systems'], codingTopics: ['System Design'], href: '/prep?tab=questions&cat=system-design' },
  { key: 'ainative', label: 'AI-native engineering', quizTopics: [], codingTopics: [], href: '/prep?tab=questions&cat=ai-native' },
  { key: 'uicoding', label: 'UI coding', quizTopics: [], codingTopics: ['UI Components'], href: '/prep?tab=questions&cat=ui-coding' },
  // Full-stack loops (2026): fed by the 'backend' category and the Networking & APIs topic.
  { key: 'backend', label: 'Backend & APIs', quizTopics: ['APIs', 'Node.js'], codingTopics: ['Networking & APIs'], href: '/prep?tab=questions&cat=backend' },
  // AI-assisted coding (Meta / Google 2026 rounds score verifying AI
  // output): fed by code-review ratings on AI-generated PRs.
  { key: 'aiassisted', label: 'AI-assisted coding', quizTopics: [], codingTopics: [], href: '/prep?tab=questions&cat=code-review' },
  // AI product engineer loops: fed by the 'ai-engineering' category (RAG, vector DBs, agents, HITL, evals).
  { key: 'aieng', label: 'AI engineering (RAG & agents)', quizTopics: [], codingTopics: [], href: '/prep?tab=questions&cat=ai-engineering' },
  { key: 'dsa', label: 'Algorithms (DSA)', quizTopics: [], codingTopics: ['Algorithms', 'Data Structures'], href: '/prep?tab=questions&cat=algorithm' },
  { key: 'behavioral', label: 'Behavioral', quizTopics: [], codingTopics: [], href: '/prep?tab=questions&cat=behavioral' },
  { key: 'leadership', label: 'Leadership', quizTopics: [], codingTopics: [], href: '/prep?tab=questions&cat=behavioral' },
] as const

export type ReadinessAreaKey = typeof READINESS_AREAS[number]['key']

export interface ReadinessCell {
  key: ReadinessAreaKey
  label: string
  score: number | null
  basis: string
  href: string
}
