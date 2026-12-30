export type ScoreModule = 'health' | 'finance' | 'projects'

// Life Score v2 (2026-08-23) — each module's line shows both halves of the
// blend (today's fresh raw score and the trailing-7-day average), not just
// the final blended number, so "why did this move" stays legible.
export interface ScoreExplanation {
  module: ScoreModule
  label: string
  today: number
  weeklyAvg: number
  blended: number
  delta: number | null
  tip: string
}

export interface ScoreExplanationResult {
  life: { score: number; delta: number | null }
  modules: ScoreExplanation[]
}
