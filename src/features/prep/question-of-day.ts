
// A shared, deterministic pick for the prep day. Only use questions with an
// actual GreatFrontEnd problem URL, excluding Frontend Fundamentals.
// These are the Frontend Fundamentals keys in category-groups.ts.
export function isDailyQuestionCategory(category: string): boolean {
  return category !== 'quiz' && category !== 'angular'
}

export function greatFrontendQuestionOfDay<T extends { id: string; category: string; url: string | null; last_seen_at?: string | null }>(bank: T[], date: string): T | null {
  const eligible = bank.filter(question => {
    if (!isDailyQuestionCategory(question.category) || !question.url) return false
    try {
      const url = new URL(question.url)
      return url.protocol === 'https:' && ['greatfrontend.com', 'www.greatfrontend.com'].includes(url.hostname)
        && url.pathname.startsWith('/questions/')
    } catch { return false }
  }).sort((a, b) => a.id.localeCompare(b.id))
  if (!eligible.length) return null
  const day = Math.floor(Date.parse(date + 'T00:00:00Z') / 86_400_000)
  if (!Number.isFinite(day)) return null
  const start = ((day % eligible.length) + eligible.length) % eligible.length
  // Rotate over the full pool so completing an unrelated question does not
  // change the ordering. Previously practiced questions never enter the pick.
  for (let offset = 0; offset < eligible.length; offset++) {
    const question = eligible[(start + offset) % eligible.length]
    if (!question.last_seen_at) return question
  }
  return null
}


export interface DailyQuestionStreak {
  current: number
  best: number
  completedToday: boolean
  today: string
  recentDates: string[]
}

export function dailyQuestionStreak(dates: string[], today: string): DailyQuestionStreak {
  const days = [...new Set(dates)].filter(d => /^\d{4}-\d{2}-\d{2}$/.test(d) && d <= today).sort()
  const completedToday = days.includes(today)
  const dayNumber = (d: string) => Math.floor(Date.parse(d + 'T00:00:00Z') / 86_400_000)
  let best = 0, run = 0, previous = -Infinity
  for (const day of days) {
    const n = dayNumber(day)
    if (!Number.isFinite(n)) continue
    run = n === previous + 1 ? run + 1 : 1
    best = Math.max(best, run)
    previous = n
  }
  const set = new Set(days.map(dayNumber))
  let cursor = dayNumber(today) - (completedToday ? 0 : 1), current = 0
  while (set.has(cursor)) { current++; cursor-- }
  const recentDates = days.filter(d => dayNumber(d) >= dayNumber(today) - 34)
  return { current, best, completedToday, today, recentDates }
}

// A successful save broadcasts the authoritative server result to the shared nav.
export const DAILY_STREAK_UPDATED = 'personal-os:daily-streak-updated'
export function announceDailyStreak(streak: DailyQuestionStreak) {
  window.dispatchEvent(new CustomEvent(DAILY_STREAK_UPDATED, { detail: streak }))
}
