import { Bone, LoadingCard, LoadingHeader, LoadingScreen } from '@/components/Skeleton'
import Card from '@/components/Card'

export default function Loading() {
  return <LoadingScreen>
    <LoadingHeader title="Dashboard" action={<Bone className="h-4 w-40" />} />
    <Card title="Today’s prep focus" action={<Bone className="h-4 w-24" />}>
      <Bone className="h-7 w-24" /><Bone className="h-5 w-48 max-w-full" />
    </Card>
    <div className="grid grid-cols-1 lg:grid-cols-2 gap-[var(--grid-gap)] items-stretch">
      <Card title="Your turn">
        <div className="space-y-1.5">{Array.from({ length: 2 }, (_, i) =>
          <div key={i} className="rounded-[8px] border border-surface-3 border-l-[3px] border-l-accent px-2.5 py-2 space-y-1">
            <Bone className="h-4 w-4/5" /><Bone className="h-3 w-12" />
          </div>)}</div>
      </Card>
      <Card title="Daily Mission" action={<Bone className="h-3 w-12" />}>
        <div className="flex items-center gap-3.5">
          <Bone className="h-[52px] w-[52px] rounded-full shrink-0" />
          <div className="flex-1 space-y-2">{Array.from({ length: 4 }, (_, i) => <Bone key={i} className="h-4 w-4/5" />)}</div>
        </div>
      </Card>
      <div className="min-w-0 lg:col-span-2">
        <Card title="Prep activity">
          <div className="flex flex-wrap justify-between items-start gap-3 mb-4">
            <div><Bone className="h-8 w-44" /><Bone className="mt-1 h-5 w-56 max-w-full" /></div>
            <Bone className="h-8 w-32" />
          </div>
          <div className="w-full min-w-0 pb-2">
            <div className="grid gap-[2px] sm:gap-[3px]" style={{ gridTemplateColumns: 'repeat(53, minmax(0, 1fr))', gridTemplateRows: 'repeat(7, auto)', gridAutoFlow: 'column' }}>
              {Array.from({ length: 371 }, (_, i) => <Bone key={i} className="aspect-square rounded-[3px]" />)}
            </div>
            <div className="h-5 mt-1.5" />
          </div>
          <div className="mt-2 flex items-center gap-1 h-3"><Bone className="h-3 w-32" /></div>
        </Card>
      </div>
    </div>
    <LoadingCard><Bone className="h-4 w-48" /></LoadingCard>
  </LoadingScreen>
}
