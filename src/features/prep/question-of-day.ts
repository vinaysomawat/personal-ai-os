
// A shared, deterministic pick for the prep day. Only use questions with an
// actual GreatFrontEnd problem URL, never an inferred source or a blog link.
export function greatFrontendQuestionOfDay<T extends { id: string; url: string | null }>(bank: T[], date: string): T | null {
  const eligible = bank.filter(question => {
    if (!question.url) return false
    try {
      const url = new URL(question.url)
      return url.protocol === 'https:' && ['greatfrontend.com', 'www.greatfrontend.com'].includes(url.hostname)
        && url.pathname.startsWith('/questions/')
    } catch { return false }
  }).sort((a, b) => a.id.localeCompare(b.id))
  if (!eligible.length) return null
  const day = Math.floor(Date.parse(date + 'T00:00:00Z') / 86_400_000)
  return Number.isFinite(day) ? eligible[((day % eligible.length) + eligible.length) % eligible.length] : null
}


export interface DailyQuestionStreak {
  current: number
  best: number
  completedToday: boolean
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
  return { current, best, completedToday }
}
