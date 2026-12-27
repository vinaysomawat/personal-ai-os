import { NextResponse } from 'next/server'
import { createServiceClient } from '@/lib/supabase/service'
import { logCronRun } from '@/lib/cron-log'
import { deliverGrowth } from '@/features/growth/delivery'

export async function GET(req: Request) {
  if (!process.env.CRON_SECRET || req.headers.get('authorization') !== `Bearer ${process.env.CRON_SECRET}`) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  const db = createServiceClient()
  await logCronRun(db, 'growth-brief')
  const userId = process.env.SUPABASE_USER_ID
  if (!userId) return NextResponse.json({ ok: true, sent: false, reason: 'Owner not configured' })
  try { return NextResponse.json({ ok: true, ...await deliverGrowth(db, userId) }) }
  catch { return NextResponse.json({ ok: false, error: 'Growth delivery failed' }, { status: 500 }) }
}
