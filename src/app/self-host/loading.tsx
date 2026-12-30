import { Bone, LoadingLines } from '@/components/Skeleton'

export default function Loading() {
  return <div className="min-h-screen bg-background flex items-center justify-center p-4" aria-busy="true">
    <div className="w-full max-w-lg">
      <div className="text-center mb-8"><Bone className="w-12 h-12 rounded-xl mx-auto mb-4" /><h1 className="text-xl font-semibold text-foreground">Run your own Personal OS</h1></div>
      <div className="bg-surface-1 border border-surface-3 rounded-xl p-6"><LoadingLines /></div>
    </div>
  </div>
}
