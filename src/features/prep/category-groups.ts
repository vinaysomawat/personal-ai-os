import type { BankCategory } from './hunt'

// Presentation groups only. Questions, attempts, plans and mock rounds retain their original keys.
export const CATEGORY_GROUPS: { label: string; keys: BankCategory[] }[] = [
  { label: 'Interview experience', keys: ['interview-experience'] },
  { label: 'Blogs', keys: ['blogs'] },
  { label: 'Frontend Fundamentals', keys: ['quiz', 'angular'] },
  { label: 'Coding & Problem Solving', keys: ['javascript-functions', 'algorithm'] },
  { label: 'Practical Frontend', keys: ['ui-coding', 'code-review'] },
  { label: 'Frontend System Design', keys: ['system-design', 'architecture'] },
  { label: 'Hiring Manager', keys: ['behavioral', 'resume'] },
  { label: 'AI Engineering', keys: ['ai-engineering', 'ai-native'] },
  { label: 'Backend & APIs', keys: ['backend'] },
]

export function categoryGroup(key: BankCategory) {
  return CATEGORY_GROUPS.find(group => group.keys.includes(key)) ?? CATEGORY_GROUPS[2]
}
