/**
 * Import the curated, user-provided interview prompts into the global Prep
 * Question Bank. Safe to rerun: matches only interview-experience questions by title
 * and merges report provenance without resetting user progress.
 *
 * Run after applying the interview report migration:
 *   node --env-file=.env.local scripts/seed-interview-reports.mjs
 */
import { createClient } from '@supabase/supabase-js'
import { readFileSync } from 'node:fs'
const rows = JSON.parse(readFileSync(new URL('./prep-2026/interview-report-questions.json', import.meta.url), 'utf8'))

const db = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL, process.env.SUPABASE_SERVICE_ROLE_KEY, { auth: { persistSession: false } })
const PAGE = 1000
const existing = []
for (let from = 0; ; from += PAGE) {
  const { data, error } = await db.from('coding_questions').select('id, title, category, topics, answer_hints, interview_sources').order('id').range(from, from + PAGE - 1)
  if (error) throw new Error(error.message)
  existing.push(...(data ?? []))
  if ((data ?? []).length < PAGE) break
}

const keyOf = row => row.title.trim().toLocaleLowerCase()
const byKey = new Map(existing.filter(row => row.category === 'interview-experience' && row.interview_sources?.length).map(row => [keyOf(row), row]))
let inserted = 0, linked = 0
for (const question of rows) {
  const sources = question.interview_sources.map(source => ({
    report_id: source.source_report_id,
    company: source.source_company,
    question_type: question.category,
    report_date: source.source_report_date,
    interview_date: source.source_interview_date,
    round: source.source_round,
    order: source.source_order,
  }))
  const old = byKey.get(keyOf(question))
  if (old) {
    const merged = [...(old.interview_sources ?? [])]
    const byReport = new Map(merged.map(source => [source.report_id, source]))
    for (const source of sources) byReport.set(source.report_id, { ...byReport.get(source.report_id), ...source })
    const combined = [...byReport.values()]
    const update = { category: 'interview-experience', source: 'Interview experience', url: null }
    if (JSON.stringify(combined) !== JSON.stringify(old.interview_sources ?? [])) update.interview_sources = combined
    if (!old.answer_hints) update.answer_hints = question.answer_hints
    if (!old.topics?.length) update.topics = question.topics
    if (Object.keys(update).length) {
      const { error } = await db.from('coding_questions').update(update).eq('id', old.id)
      if (error) throw new Error(`${question.title}: ${error.message}`)
      linked++
    }
    continue
  }
  const { data, error } = await db.from('coding_questions').insert({
    title: question.title,
    difficulty: question.difficulty,
    topics: question.topics,
    answer_hints: question.answer_hints,
    category: 'interview-experience',
    source: 'Interview experience',
    url: null,
    interview_sources: sources,
  }).select('id, title, category, topics, answer_hints, interview_sources').single()
  if (error) throw new Error(`${question.title}: ${error.message}`)
  byKey.set(keyOf(question), data)
  inserted++
}
console.log(`Interview report questions: ${inserted} added, ${linked} existing questions linked to reports (${rows.length} curated prompts).`)
