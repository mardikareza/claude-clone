import type { Query, SDKRateLimitInfo } from '@anthropic-ai/claude-agent-sdk'
import { homedir } from 'node:os'
import type { ChatEvent, UsageInfo, UsageWindow } from '../shared/types'
import { getAccount } from './accounts'
import { envForAccount, findClaude } from './claudePath'

const WINDOW_LABELS: Record<string, string> = {
  five_hour: '5-hour',
  seven_day: 'Weekly',
  seven_day_opus: 'Weekly · Opus',
  seven_day_sonnet: 'Weekly · Sonnet',
  seven_day_oauth_apps: 'Weekly · apps'
}

type Emit = (e: ChatEvent) => void

/** Sends the chat's context-window fill and the account's plan usage to the UI. */
export async function refreshStats(
  chatId: string,
  accountId: string,
  q: Query,
  rateLimits: Map<string, SDKRateLimitInfo>,
  emit: Emit
): Promise<void> {
  try {
    const ctx = await q.getContextUsage({ detail: 'summary' })
    emit({
      kind: 'context',
      chatId,
      context: {
        usedTokens: ctx.totalTokens,
        maxTokens: ctx.maxTokens,
        percentage: ctx.percentage,
        categories: ctx.categories
          .filter((c) => c.kind === 'used' || c.kind === 'buffer')
          .map((c) => ({ name: c.name, tokens: c.tokens }))
      }
    })
  } catch {
    // The session may be closing; the next turn tries again.
  }

  const usage = await readUsage(q, rateLimits)
  if (usage) emit({ kind: 'usage', chatId, accountId, usage })
}

/** Reads the account's plan limits from a running session. */
async function readUsage(q: Query, rateLimits: Map<string, SDKRateLimitInfo>): Promise<UsageInfo | null> {
  let plan: string | null = null
  let windows: UsageWindow[] = []
  try {
    // The data behind /usage. The SDK marks it experimental, so failures fall
    // back to the rate-limit events that arrive with each request.
    const u = await q.usage_EXPERIMENTAL_MAY_CHANGE_DO_NOT_RELY_ON_THIS_API_YET({ skipBehaviors: true })
    plan = u.subscription_type
    for (const [key, w] of Object.entries(u.rate_limits ?? {})) {
      if (!w || !(key in WINDOW_LABELS)) continue
      const win = w as { utilization: number | null; utilization_precise?: number | null; resets_at: string | null }
      windows.push({
        label: WINDOW_LABELS[key],
        utilization: win.utilization_precise ?? win.utilization,
        resetsAt: win.resets_at
      })
    }
  } catch {
    // fall through to the rate-limit events
  }
  if (windows.length === 0) {
    windows = [...rateLimits.entries()]
      .filter(([type]) => type in WINDOW_LABELS)
      .map(([type, info]) => ({
        label: WINDOW_LABELS[type],
        utilization:
          info.utilization == null ? null : info.utilization <= 1 ? info.utilization * 100 : info.utilization,
        resetsAt: info.resetsAt ? (info.resetsAt < 1e12 ? info.resetsAt * 1000 : info.resetsAt) : null
      }))
  }
  return plan || windows.length ? { plan, windows, updatedAt: Date.now() } : null
}

/**
 * Fetches an account's plan limits when no chat is open for it. Claude Code
 * only learns the limits from a model request, so this sends one tiny request
 * to Haiku: no tools, a one-line system prompt, no project settings, and
 * nothing saved to the account's history.
 */
export async function checkUsage(accountId: string): Promise<UsageInfo> {
  const account = getAccount(accountId)
  const { query } = await import('@anthropic-ai/claude-agent-sdk')
  let release: () => void = () => {}
  const input = (async function* () {
    yield { type: 'user' as const, message: { role: 'user' as const, content: 'ok' }, parent_tool_use_id: null }
    await new Promise<void>((r) => (release = r))
  })()
  const q = query({
    prompt: input,
    options: {
      cwd: homedir(),
      env: envForAccount(account.configDir),
      pathToClaudeCodeExecutable: findClaude() ?? undefined,
      model: 'haiku',
      tools: [],
      systemPrompt: 'Reply with the single word OK.',
      settingSources: [],
      persistSession: false,
      maxTurns: 1
    }
  })
  const rateLimits = new Map<string, SDKRateLimitInfo>()
  try {
    for (;;) {
      const { value: m, done } = await q.next()
      if (done) break
      if (m.type === 'rate_limit_event') rateLimits.set(m.rate_limit_info.rateLimitType ?? 'five_hour', m.rate_limit_info)
      if (m.type === 'result') break
    }
    const usage = await readUsage(q, rateLimits)
    if (!usage) throw new Error('No usage information is available for this account.')
    return usage
  } finally {
    release()
    q.close()
  }
}
