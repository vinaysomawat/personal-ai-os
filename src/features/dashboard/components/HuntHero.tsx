import Link from 'next/link'
import { ArrowRight } from 'lucide-react'
import type { HuntHero as HuntHeroData } from '../hunt-hero'

export default function HuntHero({ hero }: { hero: HuntHeroData }) {
  const focus = hero.focusAreas[0]
  return (
    <section className="space-y-3" aria-label="Interview preparation overview">
      <div className="os-card p-5 sm:p-7">
        <div className="flex flex-col gap-5 md:flex-row md:items-end md:justify-between">
          <div className="min-w-0 flex-1">
            <p className="os-section-label">Interview readiness</p>
            <h2 className="mt-2 text-2xl sm:text-3xl font-bold tracking-tight text-fg-primary">{focus ? `Next focus · ${focus.label}` : 'Continue your preparation'}</h2>
            <p className="mt-1.5 text-[13px] text-fg-secondary">{focus ? (focus.score === null ? 'This area needs a recent practice signal.' : `Current readiness in this area · ${focus.score}%`) : 'Open your prep plan to choose your next session.'}</p>
            <div className="mt-5 max-w-xl">
              <div className="flex justify-between gap-2 text-[12px] text-fg-secondary mb-1.5">
                <span>Core readiness · {hero.tier.label}</span><span className="font-bold text-fg-primary tabular-nums">{hero.overall}%</span>
              </div>
              <div className="h-2 rounded-full bg-surface-3 overflow-hidden" role="progressbar" aria-label="Core readiness" aria-valuenow={hero.overall} aria-valuemin={0} aria-valuemax={100}>
                <div className="h-full rounded-full bg-accent" style={{ width: `${Math.min(100, Math.max(0, hero.overall))}%` }} />
              </div>
            </div>
          </div>
          <Link href={focus?.href ?? '/prep'} className="inline-flex self-start md:self-end items-center gap-2 rounded-lg bg-accent-soft px-4 py-2 text-[13px] font-bold text-accent hover:bg-surface-2 transition-colors">
            {focus ? 'Practice this area' : 'Open prep'} <ArrowRight size={15} />
          </Link>
        </div>
      </div>
    </section>
  )
}
