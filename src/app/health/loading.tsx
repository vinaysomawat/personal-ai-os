import { Bone, LoadingCard, LoadingHeader, LoadingLines, LoadingPair, LoadingScreen, LoadingStats } from '@/components/Skeleton'

export default function Loading() {
  return <LoadingScreen><LoadingHeader title="Health" chips={2} /><LoadingStats />
    <LoadingPair><LoadingCard><Bone className="h-6 w-40" /><LoadingLines count={3} /></LoadingCard><LoadingCard><div className="flex items-center gap-3"><Bone className="h-20 w-20 rounded-full shrink-0" /><Bone className="h-5 w-32" /></div></LoadingCard></LoadingPair>
    <LoadingStats />
    <LoadingPair><LoadingCard><Bone className="h-28 w-full" /></LoadingCard><LoadingCard><LoadingLines /></LoadingCard></LoadingPair>
    <LoadingCard><Bone className="h-28 w-full" /></LoadingCard>
  </LoadingScreen>
}
