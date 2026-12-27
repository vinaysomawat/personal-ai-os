'use client'

import { useEffect, useState, useTransition } from 'react'
import Link from 'next/link'
import Card from '@/components/Card'
import { guard } from '@/lib/guard'
import { growthSettings, saveGrowthSettings } from '../actions'
import { CAPABILITIES, DEFAULT_PREFS, type GrowthPreferences } from '../model'

export function GrowthSettings() {
  const [prefs, setPrefs] = useState<GrowthPreferences>(DEFAULT_PREFS)
  const [loaded, setLoaded] = useState(false)
  const [error, setError] = useState('')
  const [pending, start] = useTransition()
  useEffect(() => { growthSettings().then(p => { setPrefs(p); setLoaded(true) }).catch(() => setError('Growth settings unavailable.')) }, [])
  const toggle = (key: 'enabled' | 'weeklyDelivery' | 'dailyDelivery' | 'duringWar' | 'aiReview' | 'github' | 'feeds') =>
    setPrefs(p => ({ ...p, [key]: !p[key] }))
  return <Card title="Growth">
    <p className="text-sm text-fg-secondary mb-3">Optional private learning, planning and life records.</p>
    {error && <p role="alert" className="text-risk text-xs">{error}</p>}
    {loaded && <>
      <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={prefs.enabled} onChange={() => toggle('enabled')} /> Enable Growth</label>
      {prefs.enabled && <div className="space-y-3 mt-3">
        <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
          {CAPABILITIES.map(cap => <label key={cap} className="flex items-center gap-2 text-sm capitalize">
            <input type="checkbox" checked={prefs.capabilities.includes(cap)} onChange={() => setPrefs(p => ({ ...p, capabilities: p.capabilities.includes(cap) ? p.capabilities.filter(c => c !== cap) : [...p.capabilities, cap] }))} /> {cap}
          </label>)}
        </div>
        {([
          ['aiReview', 'Allow AI to summarize aggregate weekly reviews'],
          ['github', 'Allow public GitHub metadata sync'],
          ['feeds', 'Allow configured public feeds'],
          ['dailyDelivery', 'Send daily Growth brief to Daily bot'],
          ['weeklyDelivery', 'Send weekly Growth review to Daily bot'],
          ['duringWar', 'Allow Growth delivery during Interview War Mode'],
        ] as const).map(([key, label]) => <label key={key} className="flex items-center gap-2 text-xs text-fg-secondary">
          <input type="checkbox" checked={prefs[key]} onChange={() => toggle(key)} /> {label}
        </label>)}
        {(['targetRoles','targetSkills','location'] as const).map(key => <label key={key} className="block text-xs text-fg-secondary">
          {key === 'targetRoles' ? 'Target roles' : key === 'targetSkills' ? 'Target skills' : 'Location preference'}
          <input value={prefs[key]} maxLength={key === 'location' ? 200 : 500} onChange={e => setPrefs(p => ({ ...p, [key]: e.target.value }))} className="block w-full bg-surface-2 border rounded-lg px-2 py-1" />
        </label>)}
        <label className="block text-xs text-fg-secondary">Minimum listed annual salary in INR (0 ignores)
          <input type="number" min={0} value={prefs.minimumSalary} onChange={e => setPrefs(p => ({ ...p, minimumSalary: Math.max(0, Number(e.target.value) || 0) }))} className="block bg-surface-2 border rounded-lg px-2 py-1" />
        </label>
        <label className="flex items-center gap-2 text-xs text-fg-secondary">Permanently delete archived notes and time records after days (0 keeps them)
          <input type="number" min={0} max={3650} value={prefs.retentionDays} onChange={e => setPrefs(p => ({ ...p, retentionDays: Math.max(0, Math.min(3650, Math.floor(Number(e.target.value) || 0))) }))} className="w-20 bg-surface-2 border rounded-lg px-2 py-1" />
        </label>
      </div>}
      <div className="flex gap-3 items-center mt-3">
        <button disabled={pending} onClick={() => start(guard(async () => { await saveGrowthSettings(prefs); setError('') }))} className="bg-accent text-white rounded-lg px-4 py-2 text-sm font-semibold disabled:opacity-50">Save settings</button>
        {prefs.enabled && <Link href="/growth" className="text-accent text-sm">Open Growth</Link>}
      </div>
    </>}
  </Card>
}

export function GrowthMenuLink({ mobile = false, onClick }: { mobile?: boolean; onClick: () => void }) {
  const [visible, setVisible] = useState(false)
  useEffect(() => { growthSettings().then(p => setVisible(p.enabled)).catch(() => {}) }, [])
  if (!visible) return null
  return <Link href="/growth" onClick={onClick} className={mobile
    ? 'flex items-center gap-2 px-3 py-2 text-sm text-fg-secondary hover:bg-surface-2 rounded-lg'
    : 'flex items-center gap-2 px-2.5 py-[9px] rounded-[7px] text-[13px] text-fg-secondary hover:bg-surface-2 hover:text-fg-primary'}>
    Growth
  </Link>
}
