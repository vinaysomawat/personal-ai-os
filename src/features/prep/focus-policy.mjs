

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

/** @param {number} minutes @param {boolean} isSunday @returns {number} */
export function sundayMinutes(minutes, isSunday) {
  return isSunday ? Math.max(5, Math.round(minutes * 0.7 / 5) * 5) : minutes
}
