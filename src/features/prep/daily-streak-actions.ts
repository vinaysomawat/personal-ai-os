'use server'

import { createClient } from '@/lib/supabase/server'
import { prepToday } from '@/lib/date'
import { getDailyQuestionStreak, getDailyQuestionTarget } from './core'

export async function loadDailyStreak() {
  const db = await createClient()
  const { data: { user } } = await db.auth.getUser()
  if (!user) return null
  const today = prepToday()
  const [streak, question] = await Promise.all([
    getDailyQuestionStreak(db, user.id, today),
    getDailyQuestionTarget(db, user.id, today),
  ])
  return { streak, question }
}
