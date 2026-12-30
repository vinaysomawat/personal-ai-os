import { Bone } from '@/components/Skeleton'

export default function Loading() {
  return <div className="min-h-screen bg-background flex items-center justify-center p-4" aria-busy="true">
    <div className="w-full max-w-sm">
      <div className="text-center mb-8"><Bone className="w-12 h-12 rounded-xl mx-auto mb-4" /><h1 className="text-xl font-semibold text-foreground">Personal OS</h1><p className="text-sm text-fg-tertiary mt-1">Your personal AI operating system</p></div>
      <div className="os-card p-6 space-y-4">
        {[0, 1].map(i => <div key={i} className="space-y-1.5"><Bone className="h-3 w-16" /><Bone className="h-10 w-full" /></div>)}
        <Bone className="h-10 w-full" />
      </div>
      <p className="text-center mt-8 text-xs text-fg-tertiary">Made by Vinay, using Claude</p>
    </div>
  </div>
}
