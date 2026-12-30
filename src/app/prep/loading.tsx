import { Bone, LoadingCard, LoadingHeader, LoadingScreen, LoadingTabs } from '@/components/Skeleton'

export default function Loading() {
  return <LoadingScreen><LoadingHeader title="Prep" /><LoadingTabs />
    <LoadingCard>{Array.from({ length: 12 }, (_, i) => <div key={i} className="flex items-center gap-3 py-1"><Bone className="h-3 w-24 shrink-0" /><Bone className="h-3 w-40" /><Bone className="h-3 w-8 ml-auto" /></div>)}</LoadingCard>
  </LoadingScreen>
}
