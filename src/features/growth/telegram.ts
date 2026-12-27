import type { SupabaseClient } from '@supabase/supabase-js'
import { todayIST } from '@/lib/date'
import { getGrowthPreferences } from './core'
import { enabled } from './model'

export async function captureTelegramNote(db: SupabaseClient, userId: string, text: string): Promise<string> {
  try {
    const prefs = await getGrowthPreferences(db, userId)
    if (!enabled(prefs, 'memory')) return 'Growth memory is disabled in Settings.'
    const body = text.trim()
    if (!body || body.length > 10000) return 'Use /grownote followed by a note of up to 10000 characters.'
    const { error } = await db.from('growth_records').insert({
      user_id: userId, kind: 'note', title: body.split('\n')[0].slice(0, 200), body,
      data: { type: 'observation' }, status: 'open', occurred_on: todayIST(),
    })
    return error ? 'Could not save the note.' : 'Private Growth note saved.'
  } catch { return 'Growth note capture is unavailable.' }
}
