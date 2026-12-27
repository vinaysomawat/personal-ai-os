import { createHash } from 'node:crypto'
import type { SupabaseClient } from '@supabase/supabase-js'
import { safeUrl } from './model'

export const PUBLIC_FEEDS = ['https://hnrss.org/frontpage'] as const
export function githubRepo(url: string): string | null {
  const m = /^https:\/\/github\.com\/([a-zA-Z0-9-]+)\/([a-zA-Z0-9_.-]+)\/?$/.exec(url)
  return m && !['.','..'].includes(m[2]) ? `${m[1]}/${m[2]}` : null
}
export function validSource(type: string, url: string) {
  return type === 'github' ? !!githubRepo(url) : type === 'rss' && (PUBLIC_FEEDS as readonly string[]).includes(url)
}
async function fetchBounded(url: string): Promise<string> {
  const res = await fetch(url, { redirect: 'error', signal: AbortSignal.timeout(10000), headers: { Accept: 'application/json, application/rss+xml, text/xml' }, cache: 'no-store' })
  if (!res.ok || !res.body) throw new Error(res.status === 403 || res.status === 429 ? 'Source rate limited' : 'Source unavailable')
  const reader = res.body.getReader()
  const chunks: Uint8Array[] = []; let bytes = 0
  for (;;) {
    const { done, value } = await reader.read()
    if (done) break
    bytes += value.length
    if (bytes > 512000) { await reader.cancel(); throw new Error('Source response too large') }
    chunks.push(value)
  }
  return Buffer.concat(chunks).toString('utf8')
}
const decode = (s: string) => s.replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/<[^>]*>/g, '').trim()
export function parseFeed(xml: string) {
  return [...xml.matchAll(/<item\b[^>]*>([\s\S]*?)<\/item>/gi)].slice(0, 30).flatMap(m => {
    const title = decode(/<title\b[^>]*>([\s\S]*?)<\/title>/i.exec(m[1])?.[1] ?? '').slice(0, 200)
    const link = decode(/<link\b[^>]*>([\s\S]*?)<\/link>/i.exec(m[1])?.[1] ?? '')
    const date = new Date(decode(/<pubDate\b[^>]*>([\s\S]*?)<\/pubDate>/i.exec(m[1])?.[1] ?? ''))
    return title && safeUrl.safeParse(link).success ? [{ title, link, date: Number.isNaN(date.getTime()) ? null : date.toISOString().slice(0, 10) }] : []
  })
}
type SourceItem = { title: string; link: string; date: string | null; type?: 'feature' | 'release' }
async function githubPages<T>(base: string, path: string): Promise<T[]> {
  const items: T[] = []
  for (let page = 1; page <= 2; page++) {
    const rows: unknown = JSON.parse(await fetchBounded(base + path + (path.includes('?') ? '&' : '?') + 'per_page=20&page=' + page))
    if (!Array.isArray(rows)) throw new Error('Invalid source response')
    items.push(...rows as T[])
    if (rows.length < 20) break
  }
  return items
}
export async function readSource(type: 'github' | 'rss', url: string): Promise<SourceItem[]> {
  if (!validSource(type, url)) throw new Error('Source is not allowed')
  if (type === 'rss') return parseFeed(await fetchBounded(url))
  const repo = githubRepo(url)!
  const base = 'https://api.github.com/repos/' + repo
  const meta = JSON.parse(await fetchBounded(base)) as { private?: boolean }
  if (meta.private !== false) throw new Error('Only public repositories are supported')
  const [pr, rel, changes] = await Promise.all([
    githubPages<{ title: string; html_url: string; merged_at: string | null }>(base, '/pulls?state=closed'),
    githubPages<{ name: string; html_url: string; published_at: string }>(base, '/releases'),
    githubPages<{ html_url: string; commit: { message: string; author: { date: string } | null } }>(base, '/commits'),
  ])
  return [
    ...pr.filter(p => p.merged_at).map(p => ({ title: p.title, link: p.html_url, date: p.merged_at!.slice(0, 10), type: 'feature' as const })),
    ...rel.map(r => ({ title: r.name || 'Release', link: r.html_url, date: r.published_at?.slice(0, 10) ?? null, type: 'release' as const })),
    ...changes.map(c => ({ title: c.commit.message.split('\n')[0], link: c.html_url, date: c.commit.author?.date.slice(0, 10) ?? null, type: 'feature' as const })),
  ].filter(r => safeUrl.safeParse(r.link).success).slice(0, 120)
}
export function sourceFingerprint(sourceId: string, link: string) {
  return 'source:' + sourceId + ':' + createHash('sha256').update(link).digest('hex')
}
export async function syncSource(db: SupabaseClient, userId: string, sourceId: string, type: 'github' | 'rss', url: string) {
  const items = await readSource(type, url)
  const today = new Date().toISOString().slice(0, 10)
  const rows = items.map(item => ({
    user_id: userId, kind: type === 'github' ? 'evidence' : 'opportunity',
    title: item.title.slice(0, 200), body: '', status: type === 'github' ? 'pending' : 'open',
    occurred_on: item.date ?? today, source_key: sourceFingerprint(sourceId, item.link),
    data: type === 'github' ? { link: item.link, type: item.type, tradeoff: '' } : { link: item.link, type: 'learning' },
  }))
  if (rows.length) {
    const { error } = await db.from('growth_records').upsert(rows, { onConflict: 'user_id,kind,source_key', ignoreDuplicates: true })
    if (error) throw new Error('Could not save source records')
  }
  return rows.length
}
