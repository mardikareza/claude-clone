import { existsSync } from 'node:fs'
import { execFileSync } from 'node:child_process'
import { homedir } from 'node:os'
import { join } from 'node:path'

let cached: string | null | undefined

/**
 * Finds the user's installed `claude` executable, so the app runs the same
 * Claude Code version as the terminal. Returns null if none is found, in which
 * case the Agent SDK falls back to its own bundled copy.
 */
export function findClaude(): string | null {
  if (cached !== undefined) return cached
  const candidates = [
    process.env.CLAUDE_DESK_CLAUDE_PATH,
    join(homedir(), '.local', 'bin', process.platform === 'win32' ? 'claude.exe' : 'claude')
  ]
  for (const c of candidates) {
    if (c && existsSync(c)) return (cached = c)
  }
  try {
    const cmd = process.platform === 'win32' ? 'where.exe' : 'which'
    const out = execFileSync(cmd, ['claude'], { encoding: 'utf8' })
    const first = out.split(/\r?\n/).find((l) => l.trim())
    if (first) return (cached = first.trim())
  } catch {
    // not on PATH
  }
  return (cached = null)
}

/** Environment for a Claude Code process running as the given account. */
export function envForAccount(configDir: string | undefined): NodeJS.ProcessEnv {
  const env: NodeJS.ProcessEnv = { ...process.env, CLAUDE_AGENT_SDK_CLIENT_APP: 'claude-desk/0.1.0' }
  if (configDir) env.CLAUDE_CONFIG_DIR = configDir
  else delete env.CLAUDE_CONFIG_DIR
  return env
}
