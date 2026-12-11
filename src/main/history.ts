import type { HistoryMessage, HistorySession } from '../shared/types'
import { getAccount } from './accounts'

/*
 * The SDK's session readers have no config-folder option: they read
 * CLAUDE_CONFIG_DIR from this process's environment when called. Calls are
 * queued one at a time, each with the variable set for its account and
 * restored afterwards. Child processes are unaffected: envForAccount always
 * sets or removes the variable explicitly.
 */
let queue: Promise<unknown> = Promise.resolve()

function withConfigDir<T>(configDir: string | undefined, fn: () => Promise<T>): Promise<T> {
  const run = queue.then(async () => {
    const prev = process.env.CLAUDE_CONFIG_DIR
    if (configDir) process.env.CLAUDE_CONFIG_DIR = configDir
    else delete process.env.CLAUDE_CONFIG_DIR
    try {
      return await fn()
    } finally {
      if (prev === undefined) delete process.env.CLAUDE_CONFIG_DIR
      else process.env.CLAUDE_CONFIG_DIR = prev
    }
  })
  queue = run.catch(() => undefined)
  return run
}

const sdk = () => import('@anthropic-ai/claude-agent-sdk')

export async function listHistory(accountId: string, limit = 100): Promise<HistorySession[]> {
  const account = getAccount(accountId)
  const { listSessions } = await sdk()
  const sessions = await withConfigDir(account.configDir, () =>
    listSessions({ limit, includeProgrammatic: false })
  )
  return sessions
    .filter((s) => !s.archived)
    .map((s) => ({
      sessionId: s.sessionId,
      title: s.customTitle || s.summary || s.firstPrompt || 'Untitled',
      lastModified: s.lastModified,
      cwd: s.cwd,
      gitBranch: s.gitBranch
    }))
}

export async function loadHistory(accountId: string, sessionId: string, cwd?: string): Promise<HistoryMessage[]> {
  const account = getAccount(accountId)
  const { getSessionMessages } = await sdk()
  const messages = await withConfigDir(account.configDir, () =>
    getSessionMessages(sessionId, { dir: cwd })
  )
  return messages
    .filter((m) => m.type !== 'system')
    .map((m) => ({
      type: m.type as 'user' | 'assistant',
      message: m.message,
      parent_tool_use_id: m.parent_tool_use_id
    }))
}
