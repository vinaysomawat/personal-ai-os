import { BANK_CATEGORIES, bankBlock, baseKey, catOf, type BankCategory, type CategoryCoverage } from './hunt'
import { formatMinutes, formatOf, mockFormatForDay } from './mock'
import { buildBlock, learnBlock, type RoadmapStepDone } from './roadmap'
import type { TimelineRow } from './timeline'
import type { PrepBlock } from './types'
import { prioritizeCategories, sundayMinutes, weeklyFocus } from './focus-policy.mjs'

// The day (v4.5) — deterministic, client-safe. A day template (your
// sessions, the gaps between them, breaks, and minutes per slot a day) gives
// the recommended plan; layoutDay() puts it on the clock.
// Times are prep minutes (after IST midnight, past 1440 after midnight; the
// Prep day rolls over at 4am — see lib/date prepToday).

export interface DaySession { label: string; start: number; end: number }
export interface DayRoutine { label: string; start: number; end: number }
export interface DayTemplate {
  // The first session's start is the day's start (prep_settings.day_start_min
  // or today's own start) — only it moves; the rest are fixed.
  sessions: DaySession[]
  // Labels for the gaps between sessions, in order.
  gaps: string[]
  // Fixed daily routines sit on the timeline and reserve time, but never
  // count as completed interview preparation.
  routines?: DayRoutine[]
  // Plan key → minutes a day, the same every day (absent / 0 = off). For
  // 'mock' any value > 0 enables the scheduled full mock on Thu / Sat.
  minutes: Record<string, number>
}

// The focus keys define the default day's blocks. Existing category keys stay
// here so saved templates and Edit today remain compatible.
export const ORDER = [
  'focus:recall', 'focus:learning', 'focus:implementation', 'focus:questions', 'focus:hands-on', 'apply', 'focus:mock',
  // Existing slots stay editable and saved custom templates remain compatible.
  'bank:interview-experience', 'bank:algorithm', 'bank:javascript-functions', 'bank:quiz',
  'bank:system-design', 'bank:ui-coding', 'bank:code-review',
  'bank:architecture', 'mock', 'bank:ai-engineering',
  'bank:backend', 'apply', 'bank:ai-native', 'bank:angular', 'bank:behavioral', 'bank:resume',
] as const
export type PlanKey = typeof ORDER[number]
export const PLAN_LABEL: Record<PlanKey, string> = {
  ...Object.fromEntries(BANK_CATEGORIES.map(c => [`bank:${c.key}`, c.label])) as Record<string, string>,
  'focus:recall': 'Interview experience review · active recall',
  'focus:learning': 'Technical depth study',
  'focus:implementation': 'Practical implementation',
  'focus:questions': 'Interview experience deep dive',
  'focus:hands-on': 'Machine coding / JavaScript implementation',
  'focus:mock': 'Mock interview · explain aloud',
  mock: 'Mock round (scheduled)', apply: '💼 Job applications',
} as Record<PlanKey, string>

// The core daily plan stays compact; Thursday / Saturday mocks take their
// scheduled slot without occupying mock time on other days.
const DEFAULT_MINUTES: Partial<Record<PlanKey, number>> = {
  'bank:interview-experience': 120,
  apply: 30,
}
export const DEFAULT_TEMPLATE: DayTemplate = {
  sessions: [
    { label: 'Morning prep', start: 10 * 60, end: 13 * 60 + 15 },
    { label: 'Library · focused prep', start: 14 * 60 + 30, end: 22 * 60 },
    { label: 'Light revision', start: 23 * 60 + 30, end: 23 * 60 + 50 },
  ],
  gaps: ['🍽️ Lunch · commute to library', '🏠 Return home · dinner · wind down'],
  routines: [
    { label: 'Wake · freshen up · hydrate', start: 7 * 60 + 30, end: 7 * 60 + 45 },
    { label: 'Gym · workout', start: 7 * 60 + 45, end: 9 * 60 },
    { label: 'Cooldown · mobility', start: 9 * 60, end: 9 * 60 + 15 },
    { label: 'Bath · prayer · breakfast', start: 9 * 60 + 15, end: 10 * 60 },
    { label: 'Break', start: 12 * 60, end: 12 * 60 + 15 },
    { label: 'Lunch · commute to library', start: 13 * 60 + 15, end: 14 * 60 + 30 },
    { label: 'Break', start: 16 * 60 + 30, end: 16 * 60 + 45 },
    { label: 'Break', start: 18 * 60 + 15, end: 18 * 60 + 30 },
    { label: 'Commute home', start: 22 * 60, end: 22 * 60 + 30 },
    { label: 'Dinner', start: 22 * 60 + 30, end: 23 * 60 },
    { label: 'Family · relax', start: 23 * 60, end: 23 * 60 + 30 },
    { label: 'Wind down', start: 23 * 60 + 50, end: 24 * 60 },
    { label: 'Sleep', start: 24 * 60, end: 31 * 60 + 30 },
  ],
  minutes: DEFAULT_MINUTES as Record<string, number>,
}

const LEGACY_DEFAULT = {
  sessions: [
    { label: 'Morning', start: 11 * 60, end: 13 * 60 },
    { label: 'Library', start: 14 * 60 + 30, end: 21 * 60 + 30 },
    { label: 'Late', start: 22 * 60 + 30, end: 24 * 60 + 30 },
  ],
  gaps: ['🍽️ Lunch', '🍽️ Dinner + walk'],
  minutes: {
    'bank:system-design': 60, 'bank:ui-coding': 45, 'bank:code-review': 30,
    'bank:architecture': 30, mock: 1, 'bank:ai-engineering': 30,
    'bank:backend': 30, apply: 30, 'bank:resume': 30,
  },
}

export function matchesLegacyDefault(stored: Partial<DayTemplate> | null | undefined): boolean {
  if (!stored?.sessions || !stored.minutes) return false
  const sameSession = (a: DaySession, b: DaySession) => a.label === b.label && a.start === b.start && a.end === b.end
  const sameMap = (a: Record<string, number>, b: Record<string, number>) => {
    const ak = Object.keys(a).sort(), bk = Object.keys(b).sort()
    return ak.length === bk.length && ak.every((key, i) => key === bk[i] && a[key] === b[key])
  }
  const legacy = stored.sessions.length === LEGACY_DEFAULT.sessions.length
    && stored.sessions.every((session, i) => sameSession(session, LEGACY_DEFAULT.sessions[i]))
    && JSON.stringify(stored.gaps) === JSON.stringify(LEGACY_DEFAULT.gaps)
    && sameMap(stored.minutes, LEGACY_DEFAULT.minutes)
  const previousSessions = [
    { label: 'Deep learning', start: 9 * 60 + 30, end: 11 * 60 },
    { label: 'Implementation', start: 11 * 60 + 15, end: 12 * 60 + 15 },
    { label: 'Question Bank', start: 14 * 60 + 30, end: 16 * 60 },
    { label: 'Hands-on', start: 16 * 60 + 20, end: 17 * 60 + 20 },
    { label: 'Library · flexible', start: 17 * 60 + 35, end: 21 * 60 + 30 },
  ]
  const previousFocusGaps = ['☕ Break', '🍽️ Lunch · family · commute', '☕ Break', '☕ Break']
  const previousFocusMinutes = { 'focus:learning': 90, 'focus:implementation': 60, 'focus:questions': 90, 'focus:hands-on': 60, apply: 30, 'focus:mock': 60 }
  const previous = stored.sessions.length === previousSessions.length
    && stored.sessions.every((session, i) => sameSession(session, previousSessions[i]))
    && JSON.stringify(stored.gaps) === JSON.stringify(previousFocusGaps)
    && !stored.routines && sameMap(stored.minutes, previousFocusMinutes)
  const previousDefaultSessions = [
    { label: 'Active recall', start: 6 * 60 + 15, end: 7 * 60 + 15 },
    { label: 'Deep learning', start: 9 * 60 + 30, end: 11 * 60 },
    { label: 'Implementation', start: 11 * 60 + 15, end: 12 * 60 + 15 },
    { label: 'Question Bank', start: 14 * 60 + 30, end: 16 * 60 },
    { label: 'Hands-on', start: 16 * 60 + 20, end: 17 * 60 + 20 },
    { label: 'Library · flexible', start: 17 * 60 + 35, end: 21 * 60 + 30 },
  ]
  const previousDefaultMinutes = { 'focus:recall': 60, 'focus:learning': 90, 'focus:implementation': 60, 'focus:questions': 90, 'focus:hands-on': 60, apply: 30, mock: 1 }
  const previousDefaultRoutines: DayRoutine[] = [
    { label: 'Wake · breakfast', start: 6 * 60, end: 6 * 60 + 15 },
    { label: 'Gym', start: 7 * 60 + 15, end: 8 * 60 + 15 },
    { label: 'Get ready · commute', start: 8 * 60 + 15, end: 9 * 60 + 30 },
    { label: 'Dinner', start: 21 * 60 + 30, end: 22 * 60 + 15 },
    { label: 'Sleep', start: 22 * 60 + 30, end: 30 * 60 },
  ]
  const previousDefault = stored.sessions.length === previousDefaultSessions.length
    && stored.sessions.every((session, i) => sameSession(session, previousDefaultSessions[i]))
    && JSON.stringify(stored.gaps) === JSON.stringify(['🏋️ Gym · get ready · commute', '☕ Break', '🍽️ Lunch · family · commute', '☕ Break', '☕ Break'])
    && JSON.stringify(stored.routines) === JSON.stringify(previousDefaultRoutines)
    && sameMap(stored.minutes, previousDefaultMinutes)
  return legacy || previous || previousDefault
}

// A stored template over the defaults (missing pieces fall back). A template
// saved before minutes were one value per day (`weekly`, Sunday first) reads
// as each slot's highest weekday value.
export function templateOf(stored: (Partial<DayTemplate> & { weekly?: Record<string, number>[] }) | null | undefined): DayTemplate {
  if (matchesLegacyDefault(stored)) return DEFAULT_TEMPLATE
  const { weekly, sessions, gaps, minutes } = stored ?? {}
  const rest = { ...(sessions ? { sessions } : {}), ...(gaps ? { gaps } : {}), ...(minutes ? { minutes } : {}) }
  const t: DayTemplate = { ...DEFAULT_TEMPLATE, ...rest }
  if (!rest.minutes && weekly?.length) {
    const merged: Record<string, number> = {}
    for (const d of weekly) for (const [k, v] of Object.entries(d)) merged[k] = Math.max(merged[k] ?? 0, v)
    t.minutes = merged
  }
  // These old generic focus slots and scheduled mock toggle caused duplicated,
  // overlapping work. Real interview experience is now the single core block;
  // mocks are started as one of the three round types from Mock Round.
  const oldExtraPlan = Object.keys(t.minutes).some(key => key.startsWith('focus:') || key === 'mock'
    || (key.startsWith('bank:') && key !== 'bank:interview-experience'))
  t.minutes = Object.fromEntries(Object.entries(t.minutes).filter(([key]) => key === 'bank:interview-experience' || key === 'apply'))
  if (oldExtraPlan && !t.minutes['bank:interview-experience']) t.minutes['bank:interview-experience'] = 120
  return t
}

export interface PlanCtx {
  coverage: CategoryCoverage[]
  gaps?: Record<string, number>
  focusTopic?: string | null
  mockDoneToday?: boolean
  // Ticked roadmap steps — Learn / Build follow the week's next step.
  roadmapSteps?: RoadmapStepDone[]
}
const EMPTY_COVERAGE = (key: BankCategory): CategoryCoverage => ({ key, label: BANK_CATEGORIES.find(c => c.key === key)?.label ?? key, total: 0, seen: 0, earned: 0, doneToday: 0, redoDue: 0 })

// One plan item: a question block (redo guide and gap from coverage), Learn /
// Build (the roadmap week; no longer planned, kept for slots on older days), the day's scheduled mock, or your own slot (`custom:<id>`, its label
// given). null when it has nothing that day (no roadmap week, no mock).
export function blockFor(key: string, minutes: number, date: string, ctx: PlanCtx, customLabel?: string): PrepBlock | null {
  // An extra slot (`<key>~<n>`) is built like its plan item and keeps its own key.
  if (key !== baseKey(key)) { const b = blockFor(baseKey(key), minutes, date, ctx, customLabel); return b && { ...b, key, done: false } }
  const gap = (k: string) => ctx.gaps?.[k] ?? 0
  const cov = (k: BankCategory) => ctx.coverage.find(c => c.key === k) ?? EMPTY_COVERAGE(k)
  if (key.startsWith('custom:')) return { key, label: customLabel?.trim() || 'My slot', minutes, detail: 'Your own slot — Finish it from the timer.', href: '/prep?tab=today', done: false }
  if (key.startsWith('focus:')) {
    const activity = key.slice(6)
    const labels: Record<string, string> = {
      learning: 'Technical depth study', implementation: 'Hands-on coding and implementation',
      'hands-on': 'Machine coding / JavaScript implementation', mock: 'Mock interview · explain aloud',
      recall: 'Interview experience review · active recall',
    }
    if (activity === 'recall') return { key, label: labels[activity], minutes,
      detail: 'Work through real interview experiences and their question-bank entries. Recall the concepts and round context before checking notes, then capture gaps to revisit.',
      href: '/prep?tab=questions', done: false }
    if (activity === 'questions') return { key, label: labels[activity] ?? 'Question Bank practice', minutes,
      detail: 'Practise from the existing Question Bank: explain concepts before checking the review, and work overdue weak answers first.',
      href: '/prep?tab=questions', done: false }
    if (activity === 'mock' && mockFormatForDay(date)) return blockFor('mock', minutes, date, ctx)
    return { key, label: labels[activity] ?? 'Focused preparation', minutes,
      detail: activity === 'learning' ? `This week: ${weeklyFocus(date).label}. Study one concept deeply: explain the mechanism, trade-offs and likely follow-ups without reading a solution.`
        : activity === 'implementation' ? 'Implement the concept from memory, test edge cases and write down what you would improve.'
          : activity === 'hands-on' ? 'Build a UI feature or review a real code change; finish with accessibility, testing and trade-offs.'
            : 'Practise a timed system design or interview aloud, then capture gaps for revision.',
      href: activity === 'mock' ? '/prep?tab=mock' : '/prep?tab=today', done: false }
  }
  // Job applications: no questions to count, so it's done by Finish on the timer.
  if (key === 'apply') return { key, label: PLAN_LABEL.apply, minutes, detail: 'Apply to roles posted in the last 48h and send referral messages — Finish it from the timer.', href: '/prep?tab=today', done: false }
  if (key === 'learn') return learnBlock(date, minutes, ctx.roadmapSteps ?? [])
  if (key === 'build') return buildBlock(date, minutes, ctx.roadmapSteps ?? [])
  if (key === 'mock') {
    const format = mockFormatForDay(date)
    return format ? {
      key: 'mock', label: `Mock round · ${formatOf(format).label}`, minutes: formatMinutes(format),
      detail: 'Timed, no notes. Run the one-click AI review after.',
      href: `/prep?tab=mock&format=${format}`, done: !!ctx.mockDoneToday,
    } : null
  }
  if (!key.startsWith('bank:')) return null
  const cat = key.slice(5) as BankCategory
  return bankBlock(cov(cat), minutes, {
    prefix: '',
    focusTopic: cat === 'quiz' ? ctx.focusTopic : null, gap: gap(cat),
  })
}

// Legacy/custom templates can split job applications into two slots: half in the normal flow, the rest
// in the day's last session (layoutDay holds NIGHT_SLOT back for it). Under
// APPLY_SPLIT_MIN it stays one slot.
const NIGHT_SLOT = 'apply~2'
const APPLY_SPLIT_MIN = 20

// A deliberate lighter day — Sunday eases practice minutes instead of the
// usual ~5h, so the routine includes recovery time.
export const isLighterDay = (date: string) => new Date(`${date}T00:00:00Z`).getUTCDay() === 0

// The recommended plan for a date: the template's keys in ORDER with their
// minutes (eased on a lighter day), the mock only on its scheduled days,
// then put in day order by rotate().
export function planItems(date: string, template: DayTemplate, ctx: PlanCtx): PrepBlock[] {
  const minutes = template.minutes
  const out: PrepBlock[] = []
  const applyMinutes = minutes.apply ?? 0
  const newPlan = false
  const splitApply = !newPlan && applyMinutes >= APPLY_SPLIT_MIN
  const firstApply = Math.ceil(applyMinutes / 10) * 5
  const lighter = isLighterDay(date)
  const focus = weeklyFocus(date)
  const focusCoverage = ctx.coverage.map(c => ({ ...c, gap: ctx.gaps?.[c.key] ?? 0 }))
  const rankedCategories = prioritizeCategories(BANK_CATEGORIES.map(c => c.key), focusCoverage, focus.categories)
  const dueCategories = rankedCategories.filter(key => (focusCoverage.find(c => c.key === key)?.redoDue ?? 0) > 0)
  const thematicCategories = prioritizeCategories(focus.categories, focusCoverage)
  // The focus blocks are generic containers. Do not assign them a category
  // that already has its own explicit block in this day's template.
  const explicitlyPlanned = new Set<string>(ORDER
    .filter(key => key.startsWith('bank:') && (minutes[key] ?? 0) > 0)
    .map(key => key.slice(5) as BankCategory))
  const questionCategory = [...new Set([...dueCategories, ...thematicCategories, ...rankedCategories])]
    .find(key => !explicitlyPlanned.has(key))
  const selectedHandsOn = prioritizeCategories(
    [focus.weekday === 3 ? 'code-review' : focus.weekday === 6 ? 'ui-coding' : 'javascript-functions', 'code-review', 'ui-coding', 'javascript-functions'],
    focusCoverage,
    focus.categories,
  ).find((key, index, all) => all.indexOf(key) === index && !explicitlyPlanned.has(key) && key !== questionCategory)
  const visited = new Set<string>()
  for (const key of ORDER) {
    // `apply` appears twice in ORDER for legacy templates; splitApply adds
    // the second half explicitly as NIGHT_SLOT, so emitting it twice here
    // creates duplicate application blocks.
    if (visited.has(key)) continue
    visited.add(key)
    let m = minutes[key] ?? 0
    if (m <= 0) continue
    if (key === 'apply' && splitApply) m = firstApply
    else if (lighter && key !== 'apply') m = sundayMinutes(m, true)
    if (newPlan && key === 'focus:questions') {
      const block = questionCategory
        ? blockFor(`bank:${questionCategory}`, m, date, ctx)
        : blockFor(key, m, date, ctx)
      if (block) out.push(questionCategory ? { ...block, label: `${block.label} · question practice` } : block)
      continue
    }
    if (newPlan && key === 'focus:hands-on') {
      const block = selectedHandsOn
        ? blockFor(`bank:${selectedHandsOn}`, m, date, ctx)
        : blockFor(key, m, date, ctx)
      if (block) out.push(selectedHandsOn ? { ...block, label: `${block.label} · hands-on` } : block)
      continue
    }
    if (newPlan && key.startsWith('focus:')) {
      const block = blockFor(key, m, date, ctx)
      if (block) out.push(block)
      continue
    }
    const b = blockFor(key, m, date, ctx)
    if (b) out.push(b)
  }
  const ordered = newPlan ? out : rotate(out, ctx.coverage, date)
  const plan = speakLate(splitLong(ordered, date, ctx))
  const night = splitApply ? blockFor(NIGHT_SLOT, applyMinutes - firstApply, date, ctx) : null
  return night ? [...plan, night] : plan
}

// An item of LONG_ITEM minutes or more is planned as SLOT_MINUTES slots: its first
// slot stays in the day's order, and the repeats come round by round after
// every item has had its first turn. The mock is one timed round, and
// applications already have their own two slots. A remainder under
// MIN_SLOT_MINUTES joins the last slot.
const LONG_ITEM = 60
const SLOT_MINUTES = 30
const MIN_SLOT_MINUTES = 15
function slotMinutes(minutes: number): number[] {
  const slots = Array<number>(Math.floor(minutes / SLOT_MINUTES)).fill(SLOT_MINUTES)
  const rest = minutes % SLOT_MINUTES
  if (rest >= MIN_SLOT_MINUTES) slots.push(rest)
  else slots[slots.length - 1] += rest
  return slots
}
function splitLong(blocks: PrepBlock[], date: string, ctx: PlanCtx): PrepBlock[] {
  const first: PrepBlock[] = []
  const repeats: PrepBlock[][] = []
  for (const b of blocks) {
    if (b.minutes < LONG_ITEM || b.key === 'mock' || b.key === 'apply' || b.key.startsWith('focus:') || b.label.endsWith('· question practice') || b.label.endsWith('· hands-on')) { first.push(b); continue }
    slotMinutes(b.minutes).forEach((minutes, i) => {
      const slot = blockFor(i ? `${b.key}~${i + 1}` : b.key, minutes, date, ctx)
      if (!slot) return
      // The minutes planned here: a slot can be shorter than one question.
      const planned = { ...slot, minutes }
      if (i) (repeats[i - 1] ??= []).push(planned)
      else first.push(planned)
    })
  }
  return [...first, ...repeats.flat()]
}

// Typing gets tiring and speaking is closer to the real interview, so the
// talk-through blocks from SPEAK_AFTER planned minutes into the day say to
// answer out loud (🎙 Speak counts the same) or as a Telegram voice drill.
const SPEAK_AFTER = 180
const DRILL_WORD: Record<string, string> = {
  'system-design': 'system design', architecture: 'architecture', 'ai-engineering': 'ai engineering', backend: 'backend',
  resume: 'resume', 'ai-native': 'ai', quiz: 'theory', angular: 'angular', behavioral: 'behavioral',
}
function speakLate(blocks: PrepBlock[]): PrepBlock[] {
  let t = 0
  return blocks.map(b => {
    const at = t
    t += b.minutes
    return at >= SPEAK_AFTER && isTalk(b)
      ? { ...b, detail: `🎙 Speak these — or text the Daily bot "drill ${DRILL_WORD[catOf(b.key)]}" and answer on a walk. ${b.detail}` }
      : b
  })
}

// Talk-through categories: read a question, answer it out loud or typed, get a
// review. Everything else (hands-on coding, code review, Learn + Build,
// applications, the mock) is a change of mode.
const TALK = new Set(['system-design', 'architecture', 'ai-engineering', 'backend', 'resume', 'ai-native', 'quiz', 'angular', 'behavioral'])
const isTalk = (b: PrepBlock) => b.key.startsWith('bank:') && TALK.has(catOf(b.key))

// A small, date-seeded tiebreaker (±2 points) so categories within a couple
// points of each other on coverage swap order from one day to the next,
// instead of a stable sort always resolving the same way — without
// overriding a real, bigger coverage gap. Same date + key always gives the
// same jitter, so a reload doesn't reshuffle mid-day.
const dayJitter = (date: string, key: string): number => {
  let h = 0
  for (const c of `${date}:${key}`) h = (h * 31 + c.charCodeAt(0)) >>> 0
  return (h % 1000) / 1000 * 0.04 - 0.02
}

// Least-covered first, without two talk-through blocks in a row: the talk
// blocks sorted by coverage (practised / total, ascending, jittered by the
// day so near-ties don't always resolve the same way) alternate with the
// other items, the hands-on question blocks among those also by coverage.
// Learn and Build stay together as one change of mode. Talk blocks left
// over once the others run out go at the end.
function rotate(blocks: PrepBlock[], coverage: CategoryCoverage[], date: string): PrepBlock[] {
  const pct = (b: PrepBlock) => { const c = coverage.find(x => `bank:${x.key}` === b.key); return (c?.total ? c.seen / c.total : 1) + dayJitter(date, b.key) }
  const talk = blocks.filter(isTalk).sort((a, b) => pct(a) - pct(b))
  const rest = blocks.filter(b => !isTalk(b))
  const slots = rest.flatMap((b, i) => b.key.startsWith('bank:') ? [i] : [])
  const sorted = slots.map(i => rest[i]).sort((a, b) => pct(a) - pct(b))
  slots.forEach((i, k) => { rest[i] = sorted[k] })
  const others: PrepBlock[][] = []
  rest.forEach((b, i) => { if (b.key === 'build' && rest[i - 1]?.key === 'learn') others[others.length - 1].push(b); else others.push([b]) })
  const out: PrepBlock[] = []
  for (let i = 0; i < Math.max(talk.length, others.length); i++) {
    if (talk[i]) out.push(talk[i])
    if (others[i]) out.push(...others[i])
  }
  return out
}

// An interview prep's matched categories (jd.ts matchJD, strongest first)
// take the first question-block slots of their kind (talk-through or
// hands-on, so the rotation holds); open blocks only, everything else keeps
// its place.
export function frontLoad(blocks: PrepBlock[], categories: string[]): PrepBlock[] {
  const rank = (b: PrepBlock) => { const i = categories.indexOf(catOf(b.key)); return i < 0 ? Infinity : i }
  const out = [...blocks]
  for (const talk of [true, false]) {
    const slots = out.flatMap((b, i) => b.key.startsWith('bank:') && !b.done && isTalk(b) === talk ? [i] : [])
    const sorted = slots.map(i => out[i]).sort((a, b) => { const d = rank(a) - rank(b); return Number.isNaN(d) ? 0 : d })
    slots.forEach((i, k) => { out[i] = sorted[k] })
  }
  return out
}

// Interviews today (prep_sessions.interview): a warm-up before, a debrief
// after. Before the day's start the first warm-up moves the start earlier (gym
// skipped). Stored as a list; days saved before that hold one object.
export interface Interview { start: number; minutes: number; label?: string }
export const MAX_INTERVIEWS = 5
// A stored value as a list, earliest first.
export const interviewsOf = (v: Interview | Interview[] | null | undefined): Interview[] =>
  [...(Array.isArray(v) ? v : v ? [v] : [])].sort((a, b) => a.start - b.start)
export const interviewsOverlap = (list: Interview[]) =>
  interviewsOf(list).some((iv, i, all) => i > 0 && all[i - 1].start + all[i - 1].minutes > iv.start)
// One more interview: replaces one at the same start; a full day stays as it is.
export function addInterview(list: Interview[], iv: Interview): Interview[] {
  const rest = list.filter(x => x.start !== iv.start)
  return interviewsOf(rest.length === list.length && list.length >= MAX_INTERVIEWS ? list : [...rest, iv])
}
// Your own breaks today (prep_sessions.breaks), fixed times — there are no
// automatic breaks.
// `meal` = the index of the template gap (lunch, dinner) this moves today.
export interface DayBreak { start: number; end: number; label?: string; meal?: number }
// Today's meal times: the template gaps, with today's overrides.
export const mealsOf = (template: DayTemplate, breaks: DayBreak[]): DayBreak[] => template.sessions.slice(1).map((s, i) => {
  const o = breaks.find(b => b.meal === i)
  return { start: o?.start ?? template.sessions[i].end, end: o?.end ?? s.start, label: o?.label ?? template.gaps[i] ?? 'Break', meal: i }
})
export const WARMUP_MINUTES = 30
export const DEBRIEF_MINUTES = 15
// Under this many minutes between two interviews, no debrief or warm-up fits.
const MIN_INTERVIEW_GAP = 10
// Each interview's rows, for a list sorted by start: a warm-up before the first,
// and in a gap to the next, the debrief first and the warm-up with what's left.
function interviewRows(list: Interview[]): TimelineRow[] {
  const warmup = (iv: Interview, start: number): TimelineRow => ({
    kind: 'warmup', start, end: iv.start,
    label: list.length > 1 && iv.label?.trim() ? `Warm-up — ${iv.label.trim()}` : 'Warm-up — stories, notes, the company',
  })
  return list.flatMap((iv, i) => {
    const end = iv.start + iv.minutes
    const next = list[i + 1]
    const gap = next ? next.start - end : Infinity
    const rows: TimelineRow[] = [
      ...(i === 0 ? [warmup(iv, iv.start - WARMUP_MINUTES)] : []),
      { kind: 'interview', label: iv.label?.trim() || 'Interview', start: iv.start, end },
    ]
    if (gap < MIN_INTERVIEW_GAP) return rows
    const debrief = Math.min(DEBRIEF_MINUTES, gap)
    rows.push({ kind: 'debrief', label: 'Debrief — write down every question', start: end, end: end + debrief })
    if (next && gap > debrief) rows.push(warmup(next, next.start - Math.min(WARMUP_MINUTES, gap - debrief)))
    return rows
  })
}

const FLEX_LABEL = 'Flex — interviews, revision, or finish an open block'
const MIN_FLEX = 10

// Lays the day's items (in their order) into the sessions, around any
// interviews and your breaks: each free stretch takes the first items in order
// that fit (a shorter later item fills a gap a longer one can't); leftover
// time in a stretch is Flex. Items that fit nowhere come back as `dropped`.
export function layoutDay(items: PrepBlock[], template: DayTemplate, dayStart: number, interview: Interview | Interview[] | null, breaks: DayBreak[] = []): { rows: TimelineRow[]; dropped: PrepBlock[] } {
  const sessions = template.sessions.map(s => ({ ...s }))
  if (sessions.length) sessions[0].start = Math.min(dayStart, sessions[0].end)
  const interviewEvents = interviewRows(interviewsOf(interview))
  const events: TimelineRow[] = [
    ...interviewEvents,
    ...(template.routines ?? []).filter(r => r.end > r.start).map(r => ({ kind: 'routine' as const, label: r.label, start: r.start, end: r.end })),
  ]
  if (interviewEvents.length && sessions.length && interviewEvents[0].start < sessions[0].start) sessions[0].start = interviewEvents[0].start
  // A meal moved today ends the session before it and starts the next.
  for (const b of breaks) if (b.meal !== undefined && sessions[b.meal + 1]) {
    sessions[b.meal].end = Math.max(sessions[b.meal].start, b.start)
    sessions[b.meal + 1].start = Math.min(sessions[b.meal + 1].end, Math.max(b.end, sessions[b.meal].end))
  }
  const gapLabel = (i: number) => breaks.find(b => b.meal === i)?.label?.trim() || template.gaps[i] || 'Break'
  for (const b of breaks) if (b.meal === undefined && b.end > b.start) events.push({ kind: 'break', label: b.label?.trim() || '☕ Break', start: b.start, end: b.end })
  // Free stretches = sessions minus the interview events and your breaks.
  const stretches: { start: number; end: number; session: number }[] = []
  sessions.forEach((s, i) => {
    let t = s.start
    for (const e of events.filter(e => e.end > s.start && e.start < s.end).sort((a, b) => a.start - b.start)) {
      if (e.start > t) stretches.push({ start: t, end: e.start, session: i })
      t = Math.max(t, e.end)
    }
    if (t < s.end) stretches.push({ start: t, end: s.end, session: i })
  })
  const rows: TimelineRow[] = [...events]
  // The gaps between sessions (lunch, dinner) — unless an event covers them.
  sessions.slice(1).forEach((s, i) => {
    const gap = { start: sessions[i].end, end: s.start }
    if (gap.end > gap.start && !events.some(e => e.start < gap.end && e.end > gap.start)) rows.push({ kind: 'meal', label: gapLabel(i), start: gap.start, end: gap.end })
  })
  // The night slot opens the last session, if that session has room for it;
  // otherwise (say an interview takes the session) it flows like any item.
  const lastSession = sessions.length - 1
  const nightItem = items.find(b => b.key === NIGHT_SLOT)
  let held = nightItem && stretches.some(st => st.session === lastSession && st.end - st.start >= nightItem.minutes) ? nightItem : null
  const queue = items.filter(b => b !== held)
  for (const st of stretches) {
    let t = st.start
    const place = (b: PrepBlock) => {
      rows.push({ kind: 'block', label: b.label, start: t, end: t + b.minutes, blockKey: b.key, done: b.done })
      t += b.minutes
    }
    if (held && st.session === lastSession && t + held.minutes <= st.end) { place(held); held = null }
    // The first item in order that still fits, so a short item fills a gap
    // a longer one can't (the order moves only as much as needed).
    for (let i = queue.findIndex(b => t + b.minutes <= st.end); i >= 0; i = queue.findIndex(b => t + b.minutes <= st.end)) {
      place(queue.splice(i, 1)[0])
    }
    if (st.end - t >= MIN_FLEX) rows.push({ kind: 'flex', label: FLEX_LABEL, start: t, end: st.end })
  }
  rows.sort((a, b) => a.start - b.start)
  return { rows, dropped: queue }
}

// ---------------- Edit today: a patch, not the whole day ----------------

// Only what changed in Edit today. Absent fields are untouched; `order` is
// sent only when slots were moved (the full key order after the edit).
export interface TodayPatch {
  startMin?: number
  interview?: Interview[]
  breaks?: DayBreak[]
  remove?: string[]
  add?: { key: string; minutes: number; label?: string }[]
  minutes?: Record<string, number>
  labels?: Record<string, string>
  order?: string[]
}
export const patchTouchesBlocks = (p: TodayPatch) => !!(p.remove?.length || p.add?.length || (p.minutes && Object.keys(p.minutes).length) || (p.labels && Object.keys(p.labels).length) || p.order)

// Applies a patch to today's items — the same on the page (optimistic) and
// on the server. Removed go, minutes / names change in place (the mock keeps
// its format's minutes), added are built like the recommended plan's and
// appended, then `order` (if any) sets the order.
export function applyTodayPatch(blocks: PrepBlock[], patch: TodayPatch, date: string): PrepBlock[] {
  let out = blocks.filter(b => !patch.remove?.includes(b.key))
  out = out.map(b => ({
    ...b,
    ...(patch.minutes?.[b.key] !== undefined && b.key !== 'mock' ? { minutes: patch.minutes[b.key] } : {}),
    ...(patch.labels?.[b.key]?.trim() && b.key.startsWith('custom:') ? { label: patch.labels[b.key].trim() } : {}),
  }))
  for (const a of patch.add ?? []) {
    if (out.some(b => b.key === a.key)) continue
    const b = blockFor(a.key, a.minutes, date, { coverage: [] }, a.label)
    // The minutes you set (a split half can be under a question's minutes).
    if (b) out.push(b.key === 'mock' ? b : { ...b, minutes: a.minutes })
  }
  if (patch.order) {
    const at = (k: string) => { const i = patch.order!.indexOf(k); return i < 0 ? Infinity : i }
    out = [...out].sort((a, b) => at(a.key) - at(b.key))
  }
  return out
}
