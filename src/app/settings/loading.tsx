import { Bone, LoadingCard, LoadingHeader, LoadingLines, LoadingPair, LoadingScreen } from '@/components/Skeleton'

export default function Loading() {
  return <LoadingScreen><LoadingHeader title="Settings" />
    <LoadingPair>
      <LoadingCard><Bone className="h-5 w-40" /><div className="grid grid-cols-2 gap-3"><Bone className="h-8" /><Bone className="h-8" /></div><LoadingLines count={6} /></LoadingCard>
      <LoadingCard><LoadingLines count={2} /><div className="grid grid-cols-2 gap-2">{Array.from({ length: 6 }, (_, i) => <Bone key={i} className="h-12" />)}</div></LoadingCard>
    </LoadingPair>
  </LoadingScreen>
}
