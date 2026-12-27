'use client'

import { useState, useTransition } from 'react'
import Card from '@/components/Card'
import { connectGrowthSource, disconnectGrowthSource, syncGrowthSource } from '../actions'
import type { GrowthPreferences, GrowthRecord } from '../model'

export default function SourceManager({ prefs, records, area }: { prefs: GrowthPreferences; records: GrowthRecord[]; area: 'work' | 'opportunities' }) {
  const type = area === 'work' ? 'github' : 'rss'
  const allowed = type === 'github' ? prefs.github : prefs.feeds
  const [url, setUrl] = useState('')
  const [message, setMessage] = useState('')
  const [pending, start] = useTransition()
  const run = (fn: () => Promise<unknown>) => start(async () => {
    try { await fn(); setMessage('Updated') } catch (e) { setMessage(e instanceof Error ? e.message : 'Source unavailable') }
  })
  return <Card title="Public sources">
    {!allowed ? <p className="text-xs text-fg-tertiary">Enable source permission in Settings to connect a source.</p> : <>
      <p className="text-xs text-fg-tertiary mb-2">{type === 'github' ? 'Enter a public GitHub repository URL. Sync reads recent commits, merged pull requests and releases.' : 'Allowed feed: https://hnrss.org/frontpage'}</p>
      <div className="flex gap-2">
        <input type="url" value={url} onChange={e => setUrl(e.target.value)} placeholder={type === 'github' ? 'https://github.com/owner/repo' : 'https://hnrss.org/frontpage'} className="flex-1 min-w-0 bg-surface-2 border rounded-lg px-2 py-1 text-sm" />
        <button disabled={pending || !url} className="text-accent text-sm" onClick={() => run(async () => { await connectGrowthSource(type, url); setUrl('') })}>Connect</button>
      </div>
      {records.filter(r => r.kind === 'source' && r.data.type === type).map(r => <div key={r.id} className="py-2 border-b text-xs">
        <p className="break-all">{r.title}</p>
        <p className="text-fg-tertiary">{String(r.data.error ?? r.data.lastSuccess ?? 'Not synced')}</p>
        <div className="flex gap-3 mt-1 text-accent">
          <button disabled={pending} onClick={() => run(() => syncGrowthSource(r.id))}>Sync</button>
          <button disabled={pending} onClick={() => run(() => disconnectGrowthSource(r.id, false))}>Disconnect</button>
          <button disabled={pending} className="text-risk" onClick={() => { if (window.confirm('Disconnect and delete records from this source?')) run(() => disconnectGrowthSource(r.id, true)) }}>Disconnect and purge</button>
        </div>
      </div>)}
    </>}
    {message && <p role="status" className="text-xs text-fg-secondary mt-2">{message}</p>}
  </Card>
}
