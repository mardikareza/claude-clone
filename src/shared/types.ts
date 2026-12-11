// Types shared by the main process, the preload bridge and the React UI.

export type Account = {
  id: string
  name: string
  /**
   * Claude Code config folder for this account (CLAUDE_CONFIG_DIR).
   * Undefined means the normal ~/.claude setup, with the variable left unset.
   */
  configDir?: string
}

export type AccountStatus = {
  loggedIn: boolean
  email?: string
  planTier?: string
  error?: string
}

export type AccountWithStatus = Account & { status: AccountStatus }

export type PermissionMode = 'default' | 'acceptEdits' | 'plan' | 'auto'

export type StartChatArgs = {
  accountId: string
  cwd: string
  permissionMode: PermissionMode
  /** Session id to resume, if continuing an earlier conversation. */
  resume?: string
  /** Model alias or id, such as 'opus'; omitted means Claude Code's default. */
  model?: string
  effort?: EffortLevel
}

export type EffortLevel = 'low' | 'medium' | 'high' | 'xhigh' | 'max'

export type ModelOption = {
  value: string
  displayName: string
  description: string
  efforts: EffortLevel[]
}

/** An image attached to a message, base64-encoded without the data: prefix. */
export type ImageAttachment = {
  mediaType: 'image/png' | 'image/jpeg' | 'image/gif' | 'image/webp'
  data: string
}

export type PermissionRequest = {
  chatId: string
  requestId: string
  toolName: string
  input: Record<string, unknown>
  toolUseId: string
  title?: string
  description?: string
  reason?: string
  canAlwaysAllow: boolean
}

export type PermissionReply = {
  requestId: string
  decision: 'allow' | 'allowAlways' | 'deny'
}

/** A past conversation saved by Claude Code in an account's config folder. */
export type HistorySession = {
  sessionId: string
  title: string
  lastModified: number
  cwd?: string
  gitBranch?: string
}

/** One message of a saved transcript, in Messages API shape. */
export type HistoryMessage = {
  type: 'user' | 'assistant'
  message: unknown
  parent_tool_use_id: string | null
}

/** How full the chat's context window is. */
export type ContextInfo = {
  usedTokens: number
  maxTokens: number
  percentage: number
  categories: { name: string; tokens: number }[]
}

/** One plan usage window, such as the 5-hour or weekly limit. */
export type UsageWindow = {
  label: string
  /** Percent used, 0-100, or null when unknown. */
  utilization: number | null
  /** ISO time or epoch milliseconds when the window resets. */
  resetsAt: string | number | null
}

export type UsageInfo = {
  plan: string | null
  windows: UsageWindow[]
  updatedAt: number
}

/** Events the main process sends to the UI for one chat. */
export type ChatEvent =
  | { kind: 'sdk'; chatId: string; message: unknown }
  | { kind: 'context'; chatId: string; context: ContextInfo }
  | { kind: 'usage'; chatId: string; accountId: string; usage: UsageInfo }
  | { kind: 'permission'; chatId: string; request: PermissionRequest }
  | { kind: 'error'; chatId: string; error: string }
  | { kind: 'closed'; chatId: string }

export type DeskApi = {
  listAccounts(): Promise<AccountWithStatus[]>
  addAccount(name: string): Promise<AccountWithStatus[]>
  removeAccount(id: string): Promise<AccountWithStatus[]>
  /** Changes only the display name; the account's config folder stays the same. */
  renameAccount(id: string, name: string): Promise<void>
  login(id: string): Promise<void>
  pickFolder(): Promise<string | null>
  startChat(args: StartChatArgs): Promise<string>
  send(chatId: string, text: string, images?: ImageAttachment[]): Promise<void>
  interrupt(chatId: string): Promise<void>
  setPermissionMode(chatId: string, mode: PermissionMode): Promise<void>
  listModels(chatId: string): Promise<ModelOption[]>
  setModel(chatId: string, model: string): Promise<void>
  setEffort(chatId: string, effort: EffortLevel | null): Promise<void>
  checkUsage(accountId: string): Promise<UsageInfo>
  /** Recolors the window's minimize / maximize / close buttons (colors as #rrggbb). */
  setTitleBarColors(color: string, symbolColor: string): void
  replyPermission(reply: PermissionReply): Promise<void>
  closeChat(chatId: string): Promise<void>
  listHistory(accountId: string): Promise<HistorySession[]>
  loadHistory(accountId: string, sessionId: string, cwd?: string): Promise<HistoryMessage[]>
  onChatEvent(cb: (e: ChatEvent) => void): () => void
}
