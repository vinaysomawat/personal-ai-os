import type { ReactNode } from 'react'

export function Bone({ className }: { className: string }) {
  return <div className={`rounded-md bg-surface-2 motion-safe:animate-pulse ${className}`} />
}

export function LoadingScreen({ children }: { children: ReactNode }) {
  return <div className="app-screen" aria-busy="true" aria-label="Loading" role="status"><div aria-hidden="true" className="contents">{children}</div></div>
}

export function LoadingHeader({ title, action, chips = 0 }: { title: string; action?: ReactNode; chips?: number }) {
  return <div className="flex items-center justify-between gap-x-3 gap-y-2 flex-wrap pb-1">
    <div className="flex items-center gap-2.5 flex-wrap min-w-0">
      <h1 className="os-page-title">{title}</h1>
      {Array.from({ length: chips }, (_, i) => <Bone key={i} className="h-6 w-24 rounded-full" />)}
    </div>
    {action && <div className="shrink-0">{action}</div>}
  </div>
}

export function LoadingCard({ children }: { children: ReactNode }) {
  return <div className="os-card flex flex-col min-w-0 p-[var(--card-pad-lg)] gap-2">
    <Bone className="h-3 w-28" />
    {children}
  </div>
}

export function LoadingStats() {
  return <div className="grid grid-cols-2 sm:grid-cols-4 gap-[var(--grid-gap-sm)]">
    {Array.from({ length: 4 }, (_, i) => <div key={i} className="os-card p-[var(--card-pad-sm)] space-y-2">
      <Bone className="h-3 w-16" /><Bone className="h-6 w-20" /><Bone className="h-3 w-24" />
    </div>)}
  </div>
}

export function LoadingTabs({ count = 3 }: { count?: number }) {
  return <div className="os-tabs">{Array.from({ length: count }, (_, i) => <div key={i} className="px-3 py-2"><Bone className="h-4 w-14" /></div>)}</div>
}

export function LoadingLines({ count = 4 }: { count?: number }) {
  return <div className="space-y-2">{Array.from({ length: count }, (_, i) => <Bone key={i} className={`h-3 ${['w-full', 'w-4/5', 'w-3/5'][i % 3]}`} />)}</div>
}

export function LoadingPair({ children }: { children: ReactNode }) {
  return <div className="grid grid-cols-1 lg:grid-cols-2 gap-[var(--grid-gap)] items-start">{children}</div>
}
