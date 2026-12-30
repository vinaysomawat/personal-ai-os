import { BANK_CATEGORIES } from './hunt'
import type { BankQuestion } from './types'
import experiences from './interview-experience-links.json'
import blogs from './greatfrontend-blogs.json'

export function questionCoverage(bank: BankQuestion[], completed: Set<string>) {
  let seen = 0, total = 0
  for (const category of BANK_CATEGORIES) {
    if (category.key === 'interview-experience' || category.key === 'blogs') {
      const links = category.key === 'blogs' ? blogs : experiences
      total += links.length
      seen += links.filter(link => completed.has(link.url)).length
    } else {
      const questions = bank.filter(q => q.category === category.key)
      total += questions.length
      seen += questions.filter(q => q.last_seen_at).length
    }
  }
  return { seen, total, percent: total ? Math.round(seen / total * 100) : 0 }
}
