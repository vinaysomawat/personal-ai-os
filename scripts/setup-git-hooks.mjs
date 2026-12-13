import { execFileSync } from 'node:child_process'
import { existsSync } from 'node:fs'

// npm runs prepare in local installs and CI. Configure hooks only in a git
// checkout; deployment archives without .git continue without side effects.
if (existsSync('.git')) {
  try {
    execFileSync('git', ['config', '--local', 'core.hooksPath', '.githooks'], { stdio: 'ignore' })
  } catch {
    // Read-only CI/deployment checkouts can still install and build normally.
  }
}
