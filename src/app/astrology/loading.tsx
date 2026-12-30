import { Bone, LoadingCard, LoadingHeader, LoadingLines, LoadingScreen, LoadingTabs } from '@/components/Skeleton'

export default function Loading() {
  return <LoadingScreen>
    <LoadingHeader title="Astrology" action={<Bone className="h-7 w-10 rounded-full" />} />
    <div className="os-card p-3.5 space-y-3">
      <h2 className="os-section-label">Birth Details</h2>
      <div className="grid grid-cols-2 sm:grid-cols-3 gap-x-6 gap-y-3.5">
        {Array.from({ length: 3 }, (_, i) => <div key={i} className="space-y-1"><Bone className="h-3 w-16" /><Bone className="h-5 w-24" /></div>)}
      </div>
    </div>
    <Bone className="h-10 w-full" />
    <div className="grid grid-cols-1 lg:grid-cols-[minmax(280px,380px)_1fr] gap-[var(--grid-gap)] items-start">
      <LoadingCard><Bone className="aspect-square w-full" /></LoadingCard>
      <LoadingCard><LoadingTabs /><LoadingLines /></LoadingCard>
    </div>
  </LoadingScreen>
}
