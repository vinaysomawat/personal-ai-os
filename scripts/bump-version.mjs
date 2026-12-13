import { execFileSync } from 'node:child_process'
import { readFileSync, writeFileSync } from 'node:fs'

const messageFile = process.argv[2]
if (!messageFile) process.exit(0)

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
const subject = readFileSync(messageFile, 'utf8').split(/\r?\n/).find(line => line.trim() && !line.startsWith('#'))?.trim() || 'Update app'
const changelog = readFileSync('CHANGELOG.md', 'utf8')
const entry = `## ${date} · v${version}\n\n- ${subject.replace(/[\r\n]/g, ' ')}\n\n`
writeFileSync('CHANGELOG.md', changelog.replace(/^# Changelog\s*\n\s*/, heading => `${heading}${entry}`))
execFileSync('git', ['add', 'package.json', 'package-lock.json', 'CHANGELOG.md'])
