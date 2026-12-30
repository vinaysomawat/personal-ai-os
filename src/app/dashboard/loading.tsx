import { Bone, LoadingCard, LoadingHeader, LoadingLines, LoadingPair, LoadingScreen } from '@/components/Skeleton'

export default function Loading() {
  return <LoadingScreen>
    <LoadingHeader title="Dashboard" action />
    <LoadingCard><Bone className="h-5 w-32" /><Bone className="h-3 w-48" /></LoadingCard>
    <LoadingPair>
      <LoadingCard><LoadingLines count={3} /></LoadingCard>
      <LoadingCard><div className="flex items-center gap-3"><Bone className="h-12 w-12 rounded-full shrink-0" /><div className="flex-1"><LoadingLines /></div></div></LoadingCard>
      <LoadingCard><div className="flex justify-center items-center gap-6 py-3"><Bone className="h-36 w-36 rounded-full" /><div className="space-y-2"><Bone className="h-10 w-20" /><Bone className="h-10 w-20" /><Bone className="h-10 w-20" /></div></div></LoadingCard>
      <LoadingCard><Bone className="h-6 w-40" /><Bone className="h-3 w-48" /><div className="grid grid-cols-[repeat(26,minmax(0,1fr))] gap-1">{Array.from({ length: 182 }, (_, i) => <Bone key={i} className="aspect-square rounded-sm" />)}</div></LoadingCard>
    </LoadingPair>
  </LoadingScreen>
}
