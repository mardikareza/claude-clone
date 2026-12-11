import { randomUUID } from 'node:crypto'
import type {
  PermissionResult,
  PermissionUpdate,
  Query,
  SDKRateLimitInfo,
  SDKUserMessage
} from '@anthropic-ai/claude-agent-sdk'
import type {
  ChatEvent,
  EffortLevel,
  ImageAttachment,
  ModelOption,
  PermissionMode,
  PermissionReply,
  StartChatArgs
} from '../shared/types'
import { getAccount } from './accounts'
import { envForAccount, findClaude } from './claudePath'
import { refreshStats } from './stats'

/** An async queue of user messages: the chat's open-ended input stream. */
class InputQueue implements AsyncIterable<SDKUserMessage> {
  private items: SDKUserMessage[] = []
  private waiters: ((r: IteratorResult<SDKUserMessage>) => void)[] = []
  private done = false

  push(m: SDKUserMessage): void {
    const w = this.waiters.shift()
    if (w) w({ value: m, done: false })
    else this.items.push(m)
  }

  end(): void {
    this.done = true
    for (const w of this.waiters) w({ value: undefined, done: true })
    this.waiters = []
  }

  [Symbol.asyncIterator](): AsyncIterator<SDKUserMessage> {
    return {
      next: () => {
        const item = this.items.shift()
        if (item) return Promise.resolve({ value: item, done: false })
        if (this.done) return Promise.resolve({ value: undefined, done: true })
        return new Promise((r) => this.waiters.push(r))
      }
    }
  }
}

type PendingPermission = {
  chatId: string
  suggestions?: PermissionUpdate[]
  resolve: (r: PermissionResult) => void
}

type Chat = { id: string; q: Query; input: InputQueue }

const chats = new Map<string, Chat>()
const pending = new Map<string, PendingPermission>()

type Emit = (e: ChatEvent) => void

export async function startChat(args: StartChatArgs, emit: Emit): Promise<string> {
  const account = getAccount(args.accountId)
  const chatId = randomUUID()
  const input = new InputQueue()

  // The SDK ships as ES modules; load it lazily from the CommonJS main bundle.
  const { query } = await import('@anthropic-ai/claude-agent-sdk')

  const q = query({
    prompt: input,
    options: {
      cwd: args.cwd,
      env: envForAccount(account.configDir),
      pathToClaudeCodeExecutable: findClaude() ?? undefined,
      systemPrompt: { type: 'preset', preset: 'claude_code' },
      settingSources: ['user', 'project', 'local'],
      permissionMode: args.permissionMode,
      includePartialMessages: true,
      resume: args.resume,
      model: args.model,
      effort: args.effort,
      stderr: (data) => console.error(`[claude ${chatId.slice(0, 8)}] ${data}`),
      canUseTool: (toolName, toolInput, opts) =>
        new Promise<PermissionResult>((resolve) => {
          const requestId = randomUUID()
          pending.set(requestId, { chatId, suggestions: opts.suggestions, resolve })
          opts.signal.addEventListener('abort', () => {
            if (pending.delete(requestId)) resolve({ behavior: 'deny', message: 'Cancelled' })
          })
          emit({
            kind: 'permission',
            chatId,
            request: {
              chatId,
              requestId,
              toolName,
              toolUseId: opts.toolUseID,
              input: toolInput,
              title: opts.title,
              description: opts.description,
              reason: opts.decisionReason,
              canAlwaysAllow: !opts.suppressAlwaysAllowRule && !!opts.suggestions?.length
            }
          })
        })
    }
  })

  chats.set(chatId, { id: chatId, q, input })

  const rateLimits = new Map<string, SDKRateLimitInfo>()
  const stats = (): Promise<void> => refreshStats(chatId, args.accountId, q, rateLimits, emit)
  // Context fill is known before the first message; show it right away.
  void stats()

  // Pump every SDK message to the UI until the session ends.
  void (async () => {
    try {
      for await (const message of q) {
        emit({ kind: 'sdk', chatId, message })
        if (message.type === 'rate_limit_event') {
          const info = message.rate_limit_info
          rateLimits.set(info.rateLimitType ?? 'five_hour', info)
        }
        if (message.type === 'result') void stats()
      }
    } catch (err) {
      emit({ kind: 'error', chatId, error: err instanceof Error ? err.message : String(err) })
    } finally {
      chats.delete(chatId)
      for (const [id, p] of pending) {
        if (p.chatId === chatId) {
          pending.delete(id)
          p.resolve({ behavior: 'deny', message: 'Session closed' })
        }
      }
      emit({ kind: 'closed', chatId })
    }
  })()

  return chatId
}

function chat(chatId: string): Chat {
  const c = chats.get(chatId)
  if (!c) throw new Error('This chat has ended')
  return c
}

export function send(chatId: string, text: string, images: ImageAttachment[] = []): void {
  const content = images.length
    ? [
        ...images.map((img) => ({
          type: 'image' as const,
          source: { type: 'base64' as const, media_type: img.mediaType, data: img.data }
        })),
        ...(text ? [{ type: 'text' as const, text }] : [])
      ]
    : text
  chat(chatId).input.push({
    type: 'user',
    message: { role: 'user', content },
    parent_tool_use_id: null
  })
}

export async function listModels(chatId: string): Promise<ModelOption[]> {
  const models = await chat(chatId).q.supportedModels()
  return models.map((m) => ({
    value: m.value,
    displayName: m.displayName,
    description: m.description,
    efforts: m.supportsEffort === false ? [] : (m.supportedEffortLevels ?? [])
  }))
}

export async function setModel(chatId: string, model: string): Promise<void> {
  await chat(chatId).q.setModel(model === 'default' ? undefined : model)
}

/** null goes back to the model's default effort. */
export async function setEffort(chatId: string, effort: EffortLevel | null): Promise<void> {
  await chat(chatId).q.applyFlagSettings({ effortLevel: effort })
}

export async function interrupt(chatId: string): Promise<void> {
  await chat(chatId).q.interrupt()
}

export async function setPermissionMode(chatId: string, mode: PermissionMode): Promise<void> {
  await chat(chatId).q.setPermissionMode(mode)
}

export function replyPermission(reply: PermissionReply): void {
  const p = pending.get(reply.requestId)
  if (!p) return
  pending.delete(reply.requestId)
  if (reply.decision === 'deny') {
    p.resolve({ behavior: 'deny', message: 'The user declined this action.' })
  } else if (reply.decision === 'allowAlways') {
    p.resolve({ behavior: 'allow', updatedPermissions: p.suggestions })
  } else {
    p.resolve({ behavior: 'allow' })
  }
}

export function closeChat(chatId: string): void {
  const c = chats.get(chatId)
  if (!c) return
  c.input.end()
  c.q.close()
}

export function closeAll(): void {
  for (const id of [...chats.keys()]) closeChat(id)
}
