import { app } from 'electron'
import { execFile, spawn } from 'node:child_process'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'
import type { Account, AccountStatus, AccountWithStatus } from '../shared/types'
import { envForAccount, findClaude } from './claudePath'

const DEFAULT_ACCOUNT: Account = { id: 'default', name: 'Main' }

function storePath(): string {
  return join(app.getPath('userData'), 'accounts.json')
}

export function loadAccounts(): Account[] {
  try {
    const list = JSON.parse(readFileSync(storePath(), 'utf8')) as Account[]
    if (Array.isArray(list) && list.length) return list
  } catch {
    // first run or unreadable file
  }
  return [DEFAULT_ACCOUNT]
}

function saveAccounts(list: Account[]): void {
  mkdirSync(app.getPath('userData'), { recursive: true })
  writeFileSync(storePath(), JSON.stringify(list, null, 2))
}

export function getAccount(id: string): Account {
  const acc = loadAccounts().find((a) => a.id === id)
  if (!acc) throw new Error(`Unknown account: ${id}`)
  return acc
}

function slugify(name: string): string {
  return name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'account'
}

export function addAccount(name: string): Account[] {
  const list = loadAccounts()
  let slug = slugify(name)
  let n = 2
  while (list.some((a) => a.id === slug) || existsSync(join(homedir(), `.claude-${slug}`))) {
    slug = `${slugify(name)}-${n++}`
  }
  const configDir = join(homedir(), `.claude-${slug}`)
  mkdirSync(configDir, { recursive: true })
  list.push({ id: slug, name: name.trim() || slug, configDir })
  saveAccounts(list)
  return list
}

/** Changes the name shown in the app; the account's id and config folder stay the same. */
export function renameAccount(id: string, name: string): void {
  const trimmed = name.trim().slice(0, 60)
  if (!trimmed) throw new Error('The name cannot be empty')
  const list = loadAccounts()
  const acc = list.find((a) => a.id === id)
  if (!acc) throw new Error(`Unknown account: ${id}`)
  acc.name = trimmed
  saveAccounts(list)
}

/** Removes the account from the app only; its config folder is left on disk. */
export function removeAccount(id: string): Account[] {
  if (id === DEFAULT_ACCOUNT.id) throw new Error('The main account cannot be removed')
  const list = loadAccounts().filter((a) => a.id !== id)
  saveAccounts(list)
  return list
}

export function authStatus(acc: Account): Promise<AccountStatus> {
  const claude = findClaude()
  if (!claude) return Promise.resolve({ loggedIn: false, error: 'claude executable not found' })
  return new Promise((resolve) => {
    execFile(
      claude,
      ['auth', 'status', '--json'],
      { env: envForAccount(acc.configDir), timeout: 20_000, windowsHide: true },
      (err, stdout) => {
        try {
          const s = JSON.parse(stdout)
          resolve({ loggedIn: !!s.loggedIn, email: s.email, planTier: s.planTier })
        } catch {
          resolve({ loggedIn: false, error: err ? String(err.message) : 'Could not read auth status' })
        }
      }
    )
  })
}

export async function listWithStatus(): Promise<AccountWithStatus[]> {
  const list = loadAccounts()
  const statuses = await Promise.all(list.map(authStatus))
  return list.map((a, i) => ({ ...a, status: statuses[i] }))
}

/**
 * Opens a console window running `claude auth login` as this account.
 * The login flow opens the browser and may ask to paste a code, so it needs
 * a real terminal.
 */
export function login(acc: Account): void {
  const claude = findClaude()
  if (!claude) throw new Error('claude executable not found')
  const env = envForAccount(acc.configDir)
  if (process.platform === 'win32') {
    const ps = `& '${claude.replace(/'/g, "''")}' auth login`
    const cmdline = `"start "Claude login - ${acc.name.replace(/"/g, '')}" powershell.exe -NoExit -Command "${ps}""`
    spawn('cmd.exe', ['/d', '/s', '/c', cmdline], {
      env,
      detached: true,
      stdio: 'ignore',
      windowsVerbatimArguments: true
    }).unref()
  } else {
    // macOS / Linux: run in the background; the browser handles the login.
    spawn(claude, ['auth', 'login'], { env, detached: true, stdio: 'ignore' }).unref()
  }
}
