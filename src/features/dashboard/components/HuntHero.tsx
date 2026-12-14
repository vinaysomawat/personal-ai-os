import Link from 'next/link'
import type { HuntHero as HuntHeroData } from '../hunt-hero'

const TONE = { good: 'text-good', warn: 'text-warn', risk: 'text-risk' } as const
const scoreColor = (score: number | null) => score === null ? 'text-fg-tertiary' : score >= 80 ? 'text-good' : score >= 60 ? 'text-warn' : 'text-risk'

// Prep progress centers demonstrated skill and the next practice gaps. Time
// and completed blocks stay available as timeline diagnostics in Prep.
export default function HuntHero({ hero }: { hero: HuntHeroData }) {
  const tiles = [
    { label: 'Core readiness', value: `${hero.overall}%`, color: TONE[hero.tier.tone], detail: hero.tier.label, href: '/prep' },
    { label: 'Mock average', value: hero.mockAvg === null ? '—' : `${hero.mockAvg}/10`, color: scoreColor(hero.mockAvg === null ? null : hero.mockAvg * 10), detail: 'last 5 AI reviewed', href: '/prep?tab=mock' },
    { label: 'Plan blocks', value: `${hero.blocks.done}/${hero.blocks.total}`, color: hero.blocks.total && hero.blocks.done === hero.blocks.total ? 'text-good' : 'text-fg-secondary', detail: 'completed today', href: '/prep?tab=today' },
    { label: 'Retests due', value: String(hero.revisionDue), color: hero.revisionDue ? 'text-warn' : 'text-good', detail: hero.revisionDue ? 'review these topics' : 'none due today', href: '/prep?tab=questions' },
  ]
  return (
    <div className="space-y-[var(--grid-gap-sm)]">
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 gap-[var(--grid-gap-sm)]">
        {tiles.map(t => <Link key={t.label} href={t.href} className="bg-surface-1 border border-surface-3 rounded-[10px] shadow-card p-[var(--card-pad-sm)] hover:-translate-y-0.5 transition-all">
          <p className="text-[10.5px] text-fg-tertiary uppercase tracking-[0.4px]">{t.label}</p>
          <p className={`text-[20px] font-bold mt-1 tabular-nums ${t.color}`}>{t.value}</p>
          <p className="text-[10.5px] text-fg-tertiary mt-0.5">{t.detail}</p>
        </Link>)}
      </div>
      <p className="text-[10.5px] text-fg-quaternary text-right">Today: {hero.blocks.done}/{hero.blocks.total} prep blocks · schedule diagnostic</p>
    </div>
  )
}
