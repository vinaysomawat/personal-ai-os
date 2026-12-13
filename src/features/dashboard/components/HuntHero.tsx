import Link from 'next/link'
import Card from '@/components/Card'
import type { HuntHero as HuntHeroData } from '../hunt-hero'

const TONE = { good: 'text-good', warn: 'text-warn', risk: 'text-risk' } as const
const scoreColor = (score: number | null) => score === null ? 'text-fg-tertiary' : score >= 80 ? 'text-good' : score >= 60 ? 'text-warn' : 'text-risk'

// Prep progress centers demonstrated skill and the next practice gaps. Time
// and completed blocks stay available as timeline diagnostics in Prep.
export default function HuntHero({ hero }: { hero: HuntHeroData }) {
  const tiles = [
    { label: 'Core readiness', value: `${hero.overall}%`, color: TONE[hero.tier.tone], detail: hero.tier.label, href: '/prep' },
    { label: 'Mock average', value: hero.mockAvg === null ? '—' : `${hero.mockAvg}/10`, color: scoreColor(hero.mockAvg === null ? null : hero.mockAvg * 10), detail: 'last 5 AI reviewed', href: '/prep?tab=mock' },
    { label: 'Real interview trend', value: hero.interviewAvg === null ? '—' : `${hero.interviewAvg}/10`, color: scoreColor(hero.interviewAvg === null ? null : hero.interviewAvg * 10), detail: `${hero.interviewCount} debrief${hero.interviewCount === 1 ? '' : 's'} rated`, href: '/prep?tab=interview' },
    { label: 'Interview outcomes', value: `${hero.interviewOutcomes.passed} / ${hero.interviewOutcomes.recorded}`, color: hero.interviewOutcomes.passed ? 'text-good' : 'text-fg-secondary', detail: `${hero.interviewOutcomes.rejected} rejected · recorded loops`, href: '/prep?tab=interview' },
    { label: 'Retests due', value: String(hero.revisionDue), color: hero.revisionDue ? 'text-warn' : 'text-good', detail: hero.revisionDue ? 'review these topics' : 'none due today', href: '/prep?tab=questions' },
  ]
  return (
    <div className="space-y-[var(--grid-gap-sm)]">
      <Card title="Skill progress" action={<span className="text-[10.5px] text-fg-tertiary">AI ratings · mock results · core interview areas</span>}>
        <div className="grid grid-cols-1 sm:grid-cols-[190px_1fr] gap-4 items-center">
          <div className="rounded-[12px] bg-accent-soft border border-accent/20 p-3">
            <p className="text-[10px] uppercase tracking-[0.7px] font-bold text-fg-tertiary">Senior frontend track</p>
            <p className={`text-[36px] font-bold leading-tight tabular-nums ${TONE[hero.tier.tone]}`}>{hero.overall}<span className="text-[15px] text-fg-tertiary">/100</span></p>
            <p className="text-[11px] text-fg-secondary">{hero.tier.label}</p>
          </div>
          <div>
            <p className="text-[11px] font-semibold uppercase tracking-[0.5px] text-fg-tertiary mb-1.5">Practice next</p>
            {hero.focusAreas.length ? <ul className="space-y-1.5">
              {hero.focusAreas.map(area => <li key={area.key}>
                <Link href={area.href} className="flex items-center justify-between gap-2 rounded-[7px] px-2 py-1 hover:bg-surface-2">
                  <span className="text-[12.5px] text-fg-primary">{area.label}</span>
                  <span className={`text-[11.5px] font-semibold tabular-nums ${scoreColor(area.score)}`}>{area.score === null ? 'Not assessed' : `${area.score}/100`}</span>
                </Link>
              </li>)}
            </ul> : <p className="text-[12px] text-fg-tertiary">Submit a few answers for an evidence based skill signal.</p>}
          </div>
        </div>
        <details className="mt-3 border-t border-border pt-2">
          <summary className="text-[11px] text-fg-tertiary cursor-pointer">Later tracks · backend and AI topics</summary>
          <ul className="grid grid-cols-1 sm:grid-cols-2 gap-x-3 mt-1">
            {hero.laterAreas.map(area => <li key={area.key}><Link href={area.href} className="flex justify-between gap-2 py-1 text-[11.5px] hover:text-accent"><span>{area.label}</span><span className="text-fg-tertiary">{area.score === null ? 'Not assessed' : `${area.score}/100`}</span></Link></li>)}
          </ul>
        </details>
        <details className="mt-2">
          <summary className="text-[11px] text-fg-tertiary cursor-pointer">Mock scores by interview format</summary>
          {hero.mockByFormat.length ? <ul className="grid grid-cols-1 sm:grid-cols-2 gap-x-3 mt-1">
            {hero.mockByFormat.map(format => <li key={format.key}><Link href={`/prep?tab=mock&format=${format.key}`} className="flex justify-between gap-2 py-1 text-[11.5px] hover:text-accent"><span>{format.label} · {format.count} round{format.count === 1 ? '' : 's'}</span><span className={scoreColor(format.average * 10)}>{format.average}/10</span></Link></li>)}
          </ul> : <p className="text-[11px] text-fg-tertiary mt-1">No AI reviewed mock rounds yet.</p>}
        </details>
      </Card>
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-5 gap-[var(--grid-gap-sm)]">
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
