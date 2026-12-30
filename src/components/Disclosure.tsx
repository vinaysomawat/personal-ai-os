import type { ReactNode } from 'react'
import { ChevronDown } from 'lucide-react'

/** Progressive disclosure for supporting information. Native details keeps it keyboard accessible. */
export default function Disclosure({ title, description, meta, children }: {
  title: string
  description?: string
  meta?: ReactNode
  children: ReactNode
}) {
  return (
    <details className="group min-w-0 rounded-xl border border-border bg-surface-1">
      <summary className="flex cursor-pointer list-none items-center gap-3 rounded-xl px-4 py-3 text-fg-primary hover:bg-surface-2 focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent [&::-webkit-details-marker]:hidden">
        <span className="min-w-0 flex-1">
          <span className="block text-sm font-semibold">{title}</span>
          {description && <span className="mt-0.5 block text-xs text-fg-secondary">{description}</span>}
        </span>
        {meta && <span className="text-xs text-fg-tertiary">{meta}</span>}
        <ChevronDown size={17} aria-hidden="true" className="shrink-0 text-fg-tertiary transition-transform group-open:rotate-180" />
      </summary>
      <div className="min-w-0 space-y-3 border-t border-border p-3 sm:p-4">{children}</div>
    </details>
  )
}
