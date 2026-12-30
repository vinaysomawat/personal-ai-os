import SettingsView from '@/features/settings/components/SettingsView'
import { getAiBudgetStatus, getSystemHealth } from '@/features/settings/actions'

export default async function SettingsPage() {
  const [aiBudget, systemHealth] = await Promise.all([
    getAiBudgetStatus(),
    getSystemHealth(),
  ])

  return <SettingsView aiBudget={aiBudget} systemHealth={systemHealth} />
}
