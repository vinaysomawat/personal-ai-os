import { Bone, LoadingHeader, LoadingLines, LoadingScreen } from '@/components/Skeleton'

export default function Loading() {
  return <LoadingScreen><LoadingHeader title="Changelog" />
    <div className="bg-surface-1 border border-surface-3 rounded-[10px] p-[var(--card-pad-lg)] space-y-6">
      {Array.from({ length: 4 }, (_, i) => <div key={i} className="space-y-2"><Bone className="h-4 w-40" /><LoadingLines count={1} /></div>)}
    </div>
  </LoadingScreen>
}
