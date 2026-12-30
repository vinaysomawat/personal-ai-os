import Card from '@/components/Card'
import { Bone, LoadingHeader, LoadingScreen, LoadingStats, LoadingTabs } from '@/components/Skeleton'

export default function Loading() {
  return <LoadingScreen>
    <LoadingHeader title="Finance" chips={1} />
    <LoadingStats />
    <LoadingTabs />
    <div className="grid grid-cols-1 lg:grid-cols-2 gap-[var(--grid-gap)]">
      <Card title="By Category">
        <div className="grid grid-cols-3 sm:grid-cols-5 gap-x-3 gap-y-2 mb-2">
          {Array.from({ length: 5 }, (_, i) => <div key={i} className="space-y-1"><Bone className="h-5 w-16" /><Bone className="h-3 w-12" /></div>)}
        </div>
        <Bone className="h-4 w-44 mb-2" />
        <div className="space-y-3">{Array.from({ length: 10 }, (_, i) => <div key={i} className="space-y-1">
          <div className="flex justify-between"><Bone className="h-4 w-20" /><Bone className="h-4 w-28" /></div>
          <Bone className="h-1.5 w-full rounded-full" />
        </div>)}</div>
      </Card>
      <Card title="Just Added" className="max-h-[calc(100dvh-80px)] overflow-hidden">
        <div className="space-y-0.5 overflow-hidden">{Array.from({ length: 14 }, (_, i) => <div key={i} className="flex items-center gap-2.5 p-1">
          <Bone className="h-5 w-16 rounded-full shrink-0" /><Bone className="h-3 w-20 shrink-0" /><Bone className="h-3 flex-1" /><Bone className="h-3 w-10" />
        </div>)}</div>
      </Card>
    </div>
  </LoadingScreen>
}
