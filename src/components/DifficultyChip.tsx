export default function DifficultyChip({ difficulty }: { difficulty: string }) {
  const level = difficulty.toLowerCase()
  const colors = level === 'easy' ? 'text-good bg-good-soft' : level === 'hard' ? 'text-risk bg-risk-soft' : 'text-warn bg-warn-soft'
  const label = level === 'easy' ? 'Easy' : level === 'medium' ? 'Medium' : level === 'hard' ? 'Hard' : difficulty
  return <span className={`ui-chip ${colors}`}>{label}</span>
}
