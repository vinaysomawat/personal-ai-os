import { redirect } from 'next/navigation'
import { createClient } from '@/lib/supabase/server'
import { growthPage } from '@/features/growth/actions'
import GrowthView from '@/features/growth/components/GrowthView'

export default async function GrowthPage({ searchParams }: { searchParams: Promise<{ tab?: string }> }) {
  const db = await createClient()
  const { data: { user } } = await db.auth.getUser()
  if (!user) redirect('/login')
  const [data, params] = await Promise.all([growthPage(), searchParams])
  if (!data.prefs.enabled) redirect('/settings')
  return <GrowthView {...data} initialTab={params.tab} />
}
