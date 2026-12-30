import { Bone, LoadingLines } from '@/components/Skeleton'

// The docs layout already renders its header and navigation.
export default function Loading() {
  return <div className="grid lg:grid-cols-[1fr_190px] gap-4 items-start" aria-busy="true">
    <article className="bg-surface-1 border border-surface-3 rounded-[10px] px-4 py-3 md:px-5 space-y-4">
      <Bone className="h-8 w-48 max-w-full" /><LoadingLines /><Bone className="h-5 w-36" /><LoadingLines count={6} />
    </article>
    <div className="hidden lg:block"><LoadingLines /></div>
  </div>
}
