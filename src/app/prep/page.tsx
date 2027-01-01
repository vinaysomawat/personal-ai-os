import PrepView, { type PrepTab } from '@/features/prep/components/PrepView'
import { getPrepData } from '@/features/prep/actions'

const TABS: PrepTab[] = ['today', 'ai', 'questions', 'mock']

export default async function PrepPage({ searchParams }: { searchParams: Promise<{ tab?: string; cat?: string; topic?: string; format?: string; question?: string }> }) {
  const [{ tab, cat, format, question }, data] = await Promise.all([searchParams, getPrepData()])
  if (!data) return null
  const initialTab = TABS.includes(tab as PrepTab) ? (tab as PrepTab) : 'today'
  return (
    <PrepView
      initialTab={initialTab}
      initialCategory={cat ?? null}
      initialFormat={format ?? null}
      initialQuestion={question ?? null}
      today={data.today}
      dailyStreak={data.dailyStreak}
      dailyQuestion={data.dailyQuestion}
      session={data.session}
      streak={data.streak}
      sessionsLast7={data.sessionsLast7}
      recentScores={data.recentScores}
      mockRounds={data.mockRounds}
      war={data.war}
      focusSessions={data.focusSessions}
      template={data.template}
      readiness={data.readiness}
      settings={data.settings}
      bank={data.bank}
      completedExperiences={data.completedExperiences}
      roadmap={data.roadmap}
      roadmapSteps={data.roadmapSteps}
    />
  )
}
