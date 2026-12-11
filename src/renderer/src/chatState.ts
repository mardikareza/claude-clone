import type { ContextInfo, EffortLevel, PermissionMode, PermissionReply, PermissionRequest } from '../../shared/types'

export type ToolResult = { text: string; isError: boolean }

export type Item =
  | { type: 'user'; id: string; text: string; images?: string[] }
  | { type: 'text'; id: string; text: string; streaming: boolean }
  | { type: 'tool'; id: string; name: string; input: Record<string, unknown>; result?: ToolResult }
  | { type: 'permission'; id: string; request: PermissionRequest; answer?: PermissionReply['decision'] }
  | { type: 'result'; id: string; durationMs: number; costUsd?: number; isError: boolean; detail?: string }
  | { type: 'error'; id: string; text: string }
  | { type: 'notice'; id: string; text: string }

export type ChatState = {
  id: string
  accountId: string
  cwd: string
  title: string
  items: Item[]
  busy: boolean
  closed: boolean
  mode: PermissionMode
  sessionId?: string
  model?: string
  /** True when the chat was opened from history and has no running session yet. */
  fromHistory?: boolean
  context?: ContextInfo
  /** The model picked in the composer ('default', 'opus', …); undefined means default. */
  modelChoice?: string
  /** The effort picked in the composer; undefined means the model's default. */
  effort?: EffortLevel
}

let counter = 0
const uid = (): string => `i${++counter}`

/* eslint-disable @typescript-eslint/no-explicit-any */

function toolResultText(content: any): string {
  if (typeof content === 'string') return content
  if (Array.isArray(content)) {
    return content
      .map((b) => (b?.type === 'text' ? b.text : b?.type === 'image' ? '[image]' : ''))
      .join('\n')
  }
  return ''
}

/** Folds one SDK message into the chat's items. Returns a new state. */
export function applySdkMessage(chat: ChatState, m: any): ChatState {
  // Subagent traffic is folded into its parent tool card for now.
  if (m?.parent_tool_use_id) return chat

  switch (m?.type) {
    case 'system':
      if (m.subtype === 'init') {
        return { ...chat, sessionId: m.session_id, model: m.model, mode: (m.permissionMode as PermissionMode) ?? chat.mode }
      }
      return chat

    case 'stream_event': {
      const ev = m.event
      if (ev?.type === 'content_block_delta' && ev.delta?.type === 'text_delta') {
        const items = [...chat.items]
        const last = items[items.length - 1]
        if (last?.type === 'text' && last.streaming) {
          items[items.length - 1] = { ...last, text: last.text + ev.delta.text }
        } else {
          items.push({ type: 'text', id: uid(), text: ev.delta.text, streaming: true })
        }
        return { ...chat, items }
      }
      return chat
    }

    case 'assistant': {
      const items = [...chat.items]
      for (const block of m.message?.content ?? []) {
        if (block.type === 'text') {
          const idx = items.findLastIndex((it) => it.type === 'text' && it.streaming)
          if (idx >= 0) items[idx] = { type: 'text', id: items[idx].id, text: block.text, streaming: false }
          else items.push({ type: 'text', id: uid(), text: block.text, streaming: false })
        } else if (block.type === 'tool_use') {
          if (!items.some((it) => it.type === 'tool' && it.id === block.id)) {
            items.push({ type: 'tool', id: block.id, name: block.name, input: block.input ?? {} })
          }
        }
      }
      if (m.error) items.push({ type: 'error', id: uid(), text: `API error: ${m.error}` })
      return { ...chat, items }
    }

    case 'user': {
      const content = m.message?.content
      if (!Array.isArray(content)) return chat
      let items = chat.items
      for (const block of content) {
        if (block?.type !== 'tool_result') continue
        const result: ToolResult = { text: toolResultText(block.content), isError: !!block.is_error }
        items = items.map((it) => (it.type === 'tool' && it.id === block.tool_use_id ? { ...it, result } : it))
      }
      return { ...chat, items }
    }

    case 'result': {
      // Any text still marked streaming is final now.
      const items: Item[] = chat.items.map((it) => (it.type === 'text' && it.streaming ? { ...it, streaming: false } : it))
      items.push({
        type: 'result',
        id: uid(),
        durationMs: m.duration_ms ?? 0,
        costUsd: m.total_cost_usd,
        isError: !!m.is_error || m.subtype !== 'success',
        detail: m.subtype !== 'success' ? (m.errors?.join('\n') || m.subtype) : undefined
      })
      return { ...chat, items, busy: false, sessionId: m.session_id ?? chat.sessionId }
    }

    default:
      return chat
  }
}

export function newChat(id: string, accountId: string, cwd: string, mode: PermissionMode): ChatState {
  const parts = cwd.split(/[\\/]/).filter(Boolean)
  return { id, accountId, cwd, title: parts[parts.length - 1] ?? cwd, items: [], busy: false, closed: false, mode }
}

/**
 * The visible text of a stored user message, or null when it is only
 * machinery (tool results, reminders, command output).
 */
function userText(content: any): string | null {
  const texts: string[] =
    typeof content === 'string'
      ? [content]
      : Array.isArray(content)
        ? content.flatMap((b: any) => (b?.type === 'text' ? [b.text] : []))
        : []
  const kept = texts
    .map((t) => {
      const cmd = /<command-name>(.*?)<\/command-name>/s.exec(t)
      if (cmd) {
        const args = /<command-args>(.*?)<\/command-args>/s.exec(t)?.[1]?.trim()
        return `${cmd[1].trim()}${args ? ` ${args}` : ''}`
      }
      // Reminders, command output and other wrapped context are not what the user typed.
      if (/^\s*<[a-z-]+>/.test(t) || t.startsWith('Caveat:')) return ''
      return t
    })
    .filter((t) => t.trim())
  return kept.length ? kept.join('\n') : null
}

/** Builds a read-only chat from a saved transcript; sending a message resumes it. */
export function chatFromHistory(
  id: string,
  accountId: string,
  cwd: string,
  title: string,
  sessionId: string,
  messages: { type: 'user' | 'assistant'; message: any; parent_tool_use_id: string | null }[]
): ChatState {
  let chat: ChatState = { ...newChat(id, accountId, cwd, 'default'), title, sessionId, closed: true, fromHistory: true }
  for (const m of messages) {
    if (m.parent_tool_use_id) continue
    if (m.type === 'assistant') {
      chat = applySdkMessage(chat, { type: 'assistant', message: m.message, parent_tool_use_id: null })
      continue
    }
    const content = m.message?.content
    const text = userText(content)
    const images = imageUrls(content)
    if (text?.startsWith('[Request interrupted')) {
      chat = addItem(chat, { type: 'notice', text: 'Interrupted' })
    } else if (text || images.length) {
      chat = { ...chat, items: [...chat.items, { type: 'user', id: uid(), text: text ?? '', images }] }
    }
    if (Array.isArray(content)) chat = applySdkMessage(chat, { type: 'user', message: m.message, parent_tool_use_id: null })
  }
  if (chat.items.length) chat = addItem(chat, { type: 'notice', text: 'Earlier conversation · send a message to continue it' })
  return chat
}

/** Data URLs for the base64 images in a stored user message. */
function imageUrls(content: any): string[] {
  if (!Array.isArray(content)) return []
  return content
    .filter((b: any) => b?.type === 'image' && b.source?.type === 'base64')
    .map((b: any) => `data:${b.source.media_type};base64,${b.source.data}`)
}

export const addUserItem = (chat: ChatState, text: string, images?: string[]): ChatState => ({
  ...chat,
  busy: true,
  items: [...chat.items, { type: 'user', id: uid(), text, images }]
})

/** An item without its id (the id is filled in when missing). */
export type NewItem = Item extends infer T ? (T extends Item ? Omit<T, 'id'> & { id?: string } : never) : never

export const addItem = (chat: ChatState, item: NewItem): ChatState => ({
  ...chat,
  items: [...chat.items, { ...item, id: item.id ?? uid() } as Item]
})
