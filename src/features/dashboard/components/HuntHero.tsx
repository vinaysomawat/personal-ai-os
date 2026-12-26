import Link from 'next/link'
import { ArrowRight, ClipboardCheck, RotateCcw, Timer } from 'lucide-react'
import type { HuntHero as HuntHeroData } from '../hunt-hero'

export default function HuntHero({ hero }: { hero: HuntHeroData }) {
  const focus = hero.focusAreas[0]
  const tiles = [
    { label: 'Mock average', value: hero.mockAvg === null ? '—' : `${hero.mockAvg}/10`, detail: 'Last 5 AI reviews', href: '/prep?tab=mock', icon: ClipboardCheck },
    { label: 'Plan blocks', value: `${hero.blocks.done}/${hero.blocks.total}`, detail: 'Completed today', href: '/prep?tab=today', icon: Timer },
    { label: 'Retests due', value: String(hero.revisionDue), detail: hero.revisionDue ? 'Ready to review' : 'Nothing due today', href: '/prep?tab=questions', icon: RotateCcw },
  ]
  return (
    <section className="space-y-3" aria-label="Interview preparation overview">
      <div className="focus-hero p-5 sm:p-7">
        <div className="flex flex-col gap-5 md:flex-row md:items-end md:justify-between">
          <div className="min-w-0 flex-1">
            <p className="text-[11px] font-semibold uppercase tracking-[0.14em] text-[#a5e8c5]">Interview readiness</p>
            <h2 className="mt-2 text-2xl sm:text-3xl font-bold tracking-tight">{focus ? `Next focus · ${focus.label}` : 'Continue your preparation'}</h2>
            <p className="mt-1.5 text-[13px] text-white/75">{focus ? (focus.score === null ? 'This area needs a recent practice signal.' : `Current readiness in this area · ${focus.score}%`) : 'Open your prep plan to choose your next session.'}</p>
            <div className="mt-5 max-w-xl">
              <div className="flex justify-between gap-2 text-[12px] text-white/80 mb-1.5">
                <span>Core readiness · {hero.tier.label}</span><span className="font-bold text-white tabular-nums">{hero.overall}%</span>
              </div>
              <div className="h-2 rounded-full bg-white/20 overflow-hidden" role="progressbar" aria-label="Core readiness" aria-valuenow={hero.overall} aria-valuemin={0} aria-valuemax={100}>
                <div className="h-full rounded-full bg-[#a5e8c5]" style={{ width: `${Math.min(100, Math.max(0, hero.overall))}%` }} />
              </div>
            </div>
          </div>
          <Link href={focus?.href ?? '/prep'} className="inline-flex self-start md:self-end items-center gap-2 rounded-lg bg-[#c5f3d7] px-4 py-2 text-[13px] font-bold text-[#123b35] hover:bg-white transition-colors">
            {focus ? 'Practice this area' : 'Open prep'} <ArrowRight size={15} />
          </Link>
        </div>
      </div>
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-[var(--grid-gap-sm)]">
        {tiles.map(({ icon: Icon, ...tile }) => <Link key={tile.label} href={tile.href} className="bg-surface-1 border border-surface-3 rounded-[14px] shadow-card p-4 hover:border-accent transition-colors">
          <div className="flex items-center justify-between gap-2">
            <p className="text-[12px] font-semibold text-fg-secondary">{tile.label}</p>
            <span className="inline-flex items-center justify-center w-8 h-8 rounded-lg bg-accent-soft text-accent"><Icon size={16} /></span>
          </div>
          <p className="mt-1 text-[23px] font-bold tabular-nums text-fg-primary">{tile.value}</p>
          <p className="text-[11px] text-fg-tertiary">{tile.detail}</p>
        </Link>)}
      </div>
    </section>
  )
}
