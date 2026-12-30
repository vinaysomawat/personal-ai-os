import { LoadingCard, LoadingHeader, LoadingLines, LoadingPair, LoadingScreen, LoadingStats, LoadingTabs } from '@/components/Skeleton'

export default function Loading() {
  return <LoadingScreen><LoadingHeader title="Finance" /><LoadingStats /><LoadingTabs />
    <LoadingPair><LoadingCard><LoadingLines count={10} /></LoadingCard><LoadingCard><LoadingLines count={12} /></LoadingCard></LoadingPair>
  </LoadingScreen>
}
