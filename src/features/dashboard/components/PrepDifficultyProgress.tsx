import { Check } from 'lucide-react'
import Card from '@/components/Card'
import DifficultyChip from '@/components/DifficultyChip'
import type { PrepDifficultyProgress as Progress } from '../prep-activity'

const COLORS = ['#14b8a6', '#eab308', '#ef4444']

// SVG arcs run clockwise from the lower left, leaving room for the caption.
function point(angle: number, radius = 76) {
  const radians = angle * Math.PI / 180
  return [100 + radius * Math.cos(radians), 100 + radius * Math.sin(radians)]
}
function arc(start: number, end: number) {
  const [x1, y1] = point(start), [x2, y2] = point(end)
  return `M ${x1} ${y1} A 76 76 0 ${end - start > 180 ? 1 : 0} 1 ${x2} ${y2}`
}

export default function PrepDifficultyProgress({ progress }: { progress: Progress }) {
  const segments = progress.levels.map((level, i) => {
    const start = 135 + i * 90
    const end = start + 84
    const fraction = level.total ? level.solved / level.total : 0
    return { start, end, progressEnd: start + (end - start) * fraction, fraction, color: COLORS[i] }
  })
  return (
    <Card title="Question difficulty progress">
      <div className="flex flex-wrap items-center justify-center gap-4 sm:gap-8">
        <div className="relative w-[190px] sm:w-[220px] shrink-0" role="img"
          aria-label={`${progress.solved} of ${progress.total} solved, ${progress.attempting} attempting`}>
          <svg viewBox="0 0 200 200" className="w-full" aria-hidden="true">
            {segments.map(({ start, end, progressEnd, fraction, color }, i) => (
              <g key={i} fill="none" stroke={color} strokeWidth="7" strokeLinecap="round">
                <path d={arc(start, end)} opacity="0.19" />
                {fraction > 0 && <path d={arc(start, progressEnd)} />}
              </g>
            ))}
          </svg>
          <div className="absolute inset-0 flex flex-col items-center justify-center pointer-events-none pb-2">
            <p className="text-2xl sm:text-3xl font-bold text-fg-primary tabular-nums">{progress.solved}<span className="text-base text-fg-secondary">/{progress.total}</span></p>
            <span className="mt-1 inline-flex items-center gap-1 text-sm font-medium text-fg-secondary"><Check size={15} className="text-good" /> Solved</span>
          </div>
          <p className="absolute bottom-2 left-0 right-0 text-center text-xs font-medium text-fg-secondary">{progress.attempting} Attempting</p>
        </div>
        <div className="grid gap-2 min-w-[105px]">
          {progress.levels.map(level => (
            <div key={level.difficulty} className="rounded-lg bg-surface-2 px-4 py-2 text-center">
              <DifficultyChip difficulty={level.difficulty} />
              <p className="mt-0.5 text-sm font-bold text-fg-primary tabular-nums">{level.solved}/{level.total}</p>
            </div>
          ))}
        </div>
      </div>
      <p className="text-xs text-fg-tertiary text-center">Solved means rated 7/10 or higher before revealing the answer.</p>
    </Card>
  )
}
