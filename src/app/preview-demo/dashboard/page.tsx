import DashboardView from '@/features/dashboard/components/DashboardView'
import { daysAgoIST } from '@/lib/date'

const dummyData = {
  todayHealth: { weight_kg: 78, calories: 1850, protein_g: 120, steps: 6000 },
  scoreHistory: Array.from({ length: 14 }, (_, i) => ({
    date: daysAgoIST(13 - i),
    life: 55 + Math.round(Math.sin(i / 2) * 15 + i),
    health: 60 + i, finance: 70 - i, projects: 40 + i * 2,
  })),
  scores: { health: 72, finance: 68, projects: 76, life: 72 },
  scoreBreakdown: {
    health: { today: 75, weeklyAvg: 68, blended: 72, delta: 2 },
    finance: { today: 70, weeklyAvg: 65, blended: 68, delta: -1 },
    projects: { today: 80, weeklyAvg: 70, blended: 76, delta: 5 },
  },
  lifeDelta: 2,
  scoreTips: {
    health: 'Log today\'s steps for a full score',
    finance: 'Under budget — nothing to do here',
    projects: 'Maxed out — consistent practice',
  },
  stats: {
    workoutsToday: 1,
    monthSpend: 32000, monthBudget: 45000, practiced30d: 19,
    workoutStreak: 4, prepStreak: 3,
  },
  prepToday: { done: 2, total: 6 },
  workoutCategory: 'Push Day',
  aiBudget: { callsToday: 6, costTodayUsd: 0.042, callsMonth: 118, costMonthUsd: 1.86, cacheHitRateMonth: 41 },
  topActions: [
    { emoji: '🔁', text: '2 revision topics due: Async & Promises (5/10)', href: '/prep?tab=questions' },
  ],
  todayProgress: {
    items: [
      { key: 'health-metrics', label: "Log today's health metrics", done: true, href: '/health' },
      { key: 'prep', label: 'Prep session: 2/6 blocks done', done: false, href: '/prep' },
      { key: 'expense', label: "Log today's expenses", done: false, href: '/finance' },
    ],
    completed: 1, total: 3, score: 33,
  },
  careerMemory: { currentRole: null, currentCompany: null, targetRole: null, currentSalary: null, bio: null },
  financialGoals: [],
  astrology: null,
  huntMode: true,
}

const dummyExecutive = { risks: [] }

const dummyHunt = {
  overall: 64,
  tier: { label: 'Building core skills · 4 gaps to close', tone: 'warn' as const },
  topBlocker: { label: 'System design', score: 58, gate: 80 },
  focusAreas: [
    { key: 'sysdesign', label: 'Frontend system design', score: 58, href: '/prep?tab=questions&cat=system-design' },
    { key: 'browser', label: 'Browser, network & security', score: null, href: '/prep?tab=questions&cat=quiz' },
    { key: 'angular', label: 'Angular internals', score: 67, href: '/prep?tab=questions&cat=angular' },
  ],
  laterAreas: [{ key: 'backend', label: 'Backend & APIs', score: 62, href: '/prep?tab=questions&cat=backend' }],
  mockAvg: 6.4,
  interviewAvg: 5.8,
  interviewCount: 3,
  interviewOutcomes: { passed: 1, rejected: 2, recorded: 3 },
  mockByFormat: [
    { key: 'focused', label: 'Focused practice', average: 7.4, count: 5 },
    { key: 'system-design', label: 'System design', average: 6.8, count: 2 },
  ],
  revisionDue: 3,
  blocks: { done: 3, total: 7 },
}

export default function DashboardPreview() {
  return <DashboardView data={dummyData} executive={dummyExecutive} hunt={dummyHunt} />
}
