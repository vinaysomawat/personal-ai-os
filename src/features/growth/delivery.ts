import type { SupabaseClient } from '@supabase/supabase-js'
import { todayIST } from '@/lib/date'
import { isHuntMode } from '@/features/prep/hunt'
import { sendHtmlMessage } from '@/lib/telegram/send'
import { getGrowthPreferences, getGrowthRecords, loadGrowthSnapshot } from './core'
import { addDays, enabled } from './model'
import { recommendations, weeklySnapshot } from './insights'

export async function deliverGrowth(db: SupabaseClient, userId: string) {
  const p = await getGrowthPreferences(db, userId)
  if (p.enabled && p.retentionDays > 0) {
    const kinds = [...(enabled(p, 'memory') ? ['note'] : []), ...(enabled(p, 'time') ? ['time'] : [])]
    if (kinds.length) {
      const { error } = await db.from('growth_records').delete().eq('user_id', userId).eq('status', 'archived')
        .in('kind', kinds).lt('created_at', addDays(todayIST(), -p.retentionDays) + 'T00:00:00Z')
      if (error) throw new Error('Growth retention failed')
    }
  }
  if (!p.enabled || (!p.dailyDelivery && !p.weeklyDelivery)) return { sent: false, reason: 'Disabled' }
  if (await isHuntMode() && !p.duringWar) return { sent: false, reason: 'War Mode' }
  const date = todayIST()
  const sunday = new Date(date + 'T00:00:00Z').getUTCDay() === 0
  const weekly = sunday && p.weeklyDelivery && enabled(p, 'board')
  const daily = p.dailyDelivery && enabled(p, 'intelligence')
  if (!weekly && !daily) return { sent: false, reason: 'No delivery due' }
  const token = process.env.TELEGRAM_BOT_TOKEN_PLANNER
  const chat = Number(process.env.TELEGRAM_ALLOWED_CHAT_ID)
  if (!token || !Number.isSafeInteger(chat) || !chat) return { sent: false, reason: 'Daily bot not configured' }
  const [snapshot, records] = await Promise.all([loadGrowthSnapshot(db, userId, p), getGrowthRecords(db, userId)])
  const count = recommendations(snapshot, p, records).length
  const review = weekly ? weeklySnapshot(snapshot, p, records) : null
  // The message contains aggregate counts only. Private note and family text
  // never leaves the app through this delivery.
  const message = weekly
    ? `<b>Growth weekly review</b>\n${review!.period}\n${review!.sections.join('\n')}\nOpen Growth for your review.`
    : `<b>Growth brief</b>\n${count} suggested actions. Open Growth for details.`
  const key = 'daily-bot:' + date
  const { data: claim, error } = await db.from('growth_records').insert({
    user_id: userId, kind: 'delivery', title: weekly ? 'Weekly delivery' : 'Daily delivery', body: '',
    data: { channel: 'daily-bot', period: date }, status: 'pending', occurred_on: date, source_key: key,
  }).select('id').single()
  if (error?.code === '23505') return { sent: false, reason: 'Already claimed' }
  if (error || !claim) throw new Error('Could not claim delivery')
  if (review) {
    const { error: reviewError } = await db.from('growth_records').upsert({
      user_id: userId, kind: 'review', title: 'Weekly review', body: [...review.sections, ...review.priorities.map(x => 'Consider: ' + x), review.reflection].join('\n'),
      data: { period: review.period, snapshot: JSON.stringify(review), generated: false }, occurred_on: date, status: 'open', source_key: 'weekly:' + date,
    }, { onConflict: 'user_id,kind,source_key', ignoreDuplicates: true })
    if (reviewError) {
      await db.from('growth_records').update({ status: 'failed' }).eq('user_id', userId).eq('id', claim.id)
      throw new Error('Could not save weekly review')
    }
  }
  let sent = false
  try { sent = await sendHtmlMessage(token, chat, message) } catch { /* Delivery may have reached Telegram. Do not retry automatically. */ }
  const { error: updateError } = await db.from('growth_records').update({ status: sent ? 'done' : 'failed' }).eq('user_id', userId).eq('id', claim.id)
  if (updateError) throw new Error('Could not record delivery status')
  return { sent, reason: sent ? 'Delivered' : 'Delivery failed or acknowledgement unknown' }
}
