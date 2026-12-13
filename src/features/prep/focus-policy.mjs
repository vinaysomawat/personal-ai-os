/** Weekly interview focus. Sunday is a recovery day with light revision. */
export const DAILY_ACTIVITY_MINUTES = Object.freeze({
  recall: 60,
  learning: 90,
  implementation: 60,
  questions: 90,
  handsOn: 60,
  applications: 30,
  mock: 0,
})

export const WEEKLY_FOCUS = [
  ['JavaScript, TypeScript and web fundamentals', ['javascript-functions', 'quiz', 'architecture']],
  ['React and Next.js internals', ['quiz', 'javascript-functions', 'ui-coding']],
  ['Angular and RxJS internals', ['angular', 'quiz', 'javascript-functions']],
  ['Frontend system design and browser performance', ['system-design', 'architecture', 'code-review']],
  ['Algorithms and backend fundamentals', ['algorithm', 'backend', 'javascript-functions']],
  ['Machine coding and implementation', ['ui-coding', 'code-review', 'javascript-functions']],
  ['Recovery, behavioral stories and light revision', ['behavioral', 'quiz', 'javascript-functions']],
]

/** @param {string} date @returns {{weekday: number, label: string, categories: string[]}} */
export function weeklyFocus(date) {
  const weekday = new Date(`${date}T00:00:00Z`).getUTCDay()
  const [label, categories] = WEEKLY_FOCUS[(weekday + 6) % 7]
  return { weekday, label, categories }
}

/** Prioritize revision backlog, then readiness gaps, then this week's theme. */
/** @param {string[]} categories @param {Array<{key: string, redoDue?: number, gap?: number}>} coverage @param {string[]} [theme] @returns {string[]} */
export function prioritizeCategories(categories, coverage, theme = []) {
  const themeRank = new Map(theme.map((key, index) => [key, index]))
  const stats = new Map(coverage.map(item => [item.key, item]))
  return [...categories].sort((a, b) => {
    const left = stats.get(a) ?? {}
    const right = stats.get(b) ?? {}
    return (right.redoDue ?? 0) - (left.redoDue ?? 0)
      || (right.gap ?? 0) - (left.gap ?? 0)
      || (themeRank.get(a) ?? Infinity) - (themeRank.get(b) ?? Infinity)
      || a.localeCompare(b)
  })
}

/** @param {number} minutes @param {boolean} isSunday @returns {number} */
export function sundayMinutes(minutes, isSunday) {
  return isSunday ? Math.max(5, Math.round(minutes * 0.7 / 5) * 5) : minutes
}
