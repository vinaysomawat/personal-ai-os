import { execFileSync } from 'node:child_process'
import { readFileSync, writeFileSync } from 'node:fs'

const pkg = JSON.parse(readFileSync('package.json', 'utf8'))
const match = pkg.version.match(/^(\d+)\.(\d+)\.(\d+)$/)
if (!match) throw new Error(`Expected a stable semver version, got ${pkg.version}`)
const version = `${match[1]}.${match[2]}.${Number(match[3]) + 1}`
pkg.version = version
writeFileSync('package.json', `${JSON.stringify(pkg, null, 2)}\n`)

const lock = JSON.parse(readFileSync('package-lock.json', 'utf8'))
lock.version = version
if (lock.packages?.['']) lock.packages[''].version = version
writeFileSync('package-lock.json', `${JSON.stringify(lock, null, 2)}\n`)

const date = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'Asia/Kolkata', year: 'numeric', month: '2-digit', day: '2-digit',
}).format(new Date())
const files = execFileSync('git', ['diff', '--cached', '--name-only'], { encoding: 'utf8' }).trim().split(/\r?\n/).filter(Boolean)
const subject = files.length ? `Release changes: ${files.slice(0, 3).join(', ')}${files.length > 3 ? ` and ${files.length - 3} more files` : ''}` : 'Release changes'
const changelog = readFileSync('CHANGELOG.md', 'utf8')
const entry = `## ${date} · v${version}\n\n- ${subject.replace(/[\r\n]/g, ' ')}\n\n`
writeFileSync('CHANGELOG.md', changelog.replace(/^# Changelog\s*\n\s*/, heading => `${heading}${entry}`))
execFileSync('git', ['add', 'package.json', 'package-lock.json', 'CHANGELOG.md'])
