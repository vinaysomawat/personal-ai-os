import Card from '@/components/Card'
import { Bone, LoadingHeader, LoadingScreen, LoadingTabs } from '@/components/Skeleton'

export default function Loading() {
  return <LoadingScreen>
    <LoadingHeader title="Prep" action={<div className="w-40 sm:w-48 space-y-1">
      <Bone className="h-4 w-full" /><div className="h-1.5 rounded-full bg-border" /><Bone className="h-3 w-20 ml-auto" />
    </div>} />
    <LoadingTabs />
    <Card title="Timeline" action={<div className="flex gap-2"><Bone className="h-7 w-20" /><Bone className="h-7 w-24" /></div>}>
      {Array.from({ length: 16 }, (_, i) => <div key={i} className="grid grid-cols-[50px_1fr_auto] sm:grid-cols-[124px_1fr_auto] items-center gap-2 px-2 py-[5px] border-l-[3px] border-transparent">
        <Bone className="h-3 w-full" /><Bone className="h-3 w-32 max-w-full" /><Bone className="h-3 w-8" />
      </div>)}
    </Card>
  </LoadingScreen>
}
