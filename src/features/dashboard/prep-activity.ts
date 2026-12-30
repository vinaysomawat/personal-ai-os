'use server'

import { createClient } from '@/lib/supabase/server'
import { prepToday } from '@/lib/date'

export interface PrepActivity {
  today: string
  days: { date: string; attempts: number }[]
}

export async function getPrepActivity(): Promise<PrepActivity> {
  const today = prepToday()
  const db = await createClient()
  const { data: { user } } = await db.auth.getUser()
  if (!user) return { today, days: [] }
  const days: PrepActivity['days'] = []
  for (let offset = 0; ; offset += 1000) {
    const { data, error } = await db.from('prep_question_activity').select('prep_date, attempts')
      .eq('user_id', user.id).lte('prep_date', today).order('prep_date').range(offset, offset + 999)
    if (error) break
    days.push(...(data ?? []).map(row => ({ date: row.prep_date as string, attempts: row.attempts as number })))
    if ((data?.length ?? 0) < 1000) return { today, days }
  }

  // Until the activity migration is applied, only the most recent attempt
  // per question is available in question_progress.
  const counts = new Map<string, number>()
  for (let offset = 0; ; offset += 1000) {
    const { data, error } = await db.from('question_progress').select('last_seen_at')
      .eq('user_id', user.id).order('id').range(offset, offset + 999)
    if (error) break
    for (const row of data ?? []) {
      if (!row.last_seen_at) continue
      const date = new Date(new Date(row.last_seen_at).getTime() + 1.5 * 3600_000).toISOString().slice(0, 10)
      if (date <= today) counts.set(date, (counts.get(date) ?? 0) + 1)
    }
    if ((data?.length ?? 0) < 1000) break
  }
  return { today, days: [...counts].map(([date, attempts]) => ({ date, attempts })) }
}
