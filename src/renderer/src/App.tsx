import { useCallback, useEffect, useRef, useState } from 'react'
import { applySettings, loadComposerPrefs, loadSettings, saveComposerPrefs, saveSettings } from './settings'
import type {
  AccountWithStatus,
  ChatEvent,
  HistorySession,
  EffortLevel,
  ImageAttachment,
  ModelOption,
  PermissionMode,
  PermissionReply,
  UsageInfo
} from '../../shared/types'
import { addItem, addUserItem, applySdkMessage, chatFromHistory, newChat, type ChatState } from './chatState'
import { Sidebar } from './components/Sidebar'
import { ChatView } from './components/ChatView'

const desk = window.desk

function loadRecent(): string[] {
  try {
    const v = JSON.parse(localStorage.getItem('recentFolders') ?? '[]')
    return Array.isArray(v) ? v : []
  } catch {
    return []
  }
}

export default function App(): React.JSX.Element {
  const [accounts, setAccounts] = useState<AccountWithStatus[]>([])
  const [accountId, setAccountId] = useState<string>(() => localStorage.getItem('accountId') ?? 'default')
  const [chats, setChats] = useState<ChatState[]>([])
  const [activeId, setActiveId] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [recent, setRecent] = useState<string[]>(loadRecent)
  const [history, setHistory] = useState<HistorySession[] | null>(null)
  const [historyVersion, setHistoryVersion] = useState(0)
  const [settings, setSettings] = useState(loadSettings)
  useEffect(() => {
    applySettings(settings)
    saveSettings(settings)
  }, [settings])

  // Last known plan usage per account, kept between runs.
  const [usage, setUsage] = useState<Record<string, UsageInfo>>(() => {
    try {
      return JSON.parse(localStorage.getItem('usageCache') ?? '{}')
    } catch {
      return {}
    }
  })
  // Models offered by Claude Code; cached between runs, refreshed from the first chat.
  const [models, setModels] = useState<ModelOption[]>(() => {
    try {
      return JSON.parse(localStorage.getItem('modelList') ?? '[]')
    } catch {
      return []
    }
  })
  const modelsLoaded = useRef(false)
  const [usageLoading, setUsageLoading] = useState<Record<string, boolean>>({})
  const [usageError, setUsageError] = useState<Record<string, string | undefined>>({})
  useEffect(() => localStorage.setItem('usageCache', JSON.stringify(usage)), [usage])

  const checkUsage = async (id: string): Promise<void> => {
    setUsageLoading((m) => ({ ...m, [id]: true }))
    setUsageError((m) => ({ ...m, [id]: undefined }))
    try {
      const u = await desk.checkUsage(id)
      setUsage((m) => ({ ...m, [id]: u }))
    } catch (e) {
      const msg = e instanceof Error ? e.message.replace(/^Error invoking remote method '[^']+': (Error: )?/, '') : String(e)
      setUsageError((m) => ({ ...m, [id]: msg }))
    } finally {
      setUsageLoading((m) => ({ ...m, [id]: false }))
    }
  }
  // Events can arrive before startChat() resolves; hold them until the chat exists.
  const early = useRef(new Map<string, ChatEvent[]>())
  const known = useRef(new Set<string>())

  /** Marks a new chat id as known and returns any events that arrived before it. */
  const adopt = (id: string): ChatEvent[] => {
    known.current.add(id)
    const pre = early.current.get(id) ?? []
    early.current.delete(id)
    return pre
  }

  const refreshAccounts = useCallback(async () => {
    try {
      setAccounts(await desk.listAccounts())
    } catch (e) {
      setError(String(e))
    }
  }, [])

  useEffect(() => {
    void refreshAccounts()
    // After logging in from the console window, coming back refreshes the status.
    window.addEventListener('focus', refreshAccounts)
    return () => window.removeEventListener('focus', refreshAccounts)
  }, [refreshAccounts])

  useEffect(() => localStorage.setItem('accountId', accountId), [accountId])

  // Reload the selected account's history when it changes or a turn finishes.
  useEffect(() => {
    let cancelled = false
    desk
      .listHistory(accountId)
      .then((list) => !cancelled && setHistory(list))
      .catch((e) => !cancelled && (setHistory([]), setError(`Could not read history: ${String(e)}`)))
    return () => {
      cancelled = true
    }
  }, [accountId, historyVersion])

  useEffect(() => setHistory(null), [accountId])

  const applyEvent = useCallback((chat: ChatState, e: ChatEvent): ChatState => {
    switch (e.kind) {
      case 'sdk':
        return applySdkMessage(chat, e.message)
      case 'permission':
        return addItem(chat, { type: 'permission', id: e.request.requestId, request: e.request })
      case 'error':
        return { ...addItem(chat, { type: 'error', text: e.error }), busy: false }
      case 'closed':
        return { ...chat, closed: true, busy: false }
      case 'context':
        return { ...chat, context: e.context }
      case 'usage':
        return chat
    }
  }, [])

  useEffect(
    () =>
      desk.onChatEvent((e) => {
        // Plan usage belongs to the account, not to one chat.
        if (e.kind === 'usage') {
          setUsage((u) => ({ ...u, [e.accountId]: e.usage }))
          return
        }
        if (!known.current.has(e.chatId)) {
          const q = early.current.get(e.chatId) ?? []
          q.push(e)
          early.current.set(e.chatId, q)
          return
        }
        setChats((list) => list.map((c) => (c.id === e.chatId ? applyEvent(c, e) : c)))
        if (e.kind === 'sdk' && (e.message as { type?: string })?.type === 'result') setHistoryVersion((v) => v + 1)
      }),
    [applyEvent]
  )

  const updateChat = (id: string, fn: (c: ChatState) => ChatState): void =>
    setChats((list) => list.map((c) => (c.id === id ? fn(c) : c)))

  const startChat = async (opts: { cwd?: string; resume?: string; accountId?: string; mode?: PermissionMode }): Promise<void> => {
    setError(null)
    const cwd = opts.cwd ?? (await desk.pickFolder())
    if (!cwd) return
    const acc = opts.accountId ?? accountId
    // New chats start with the model, effort and permission mode picked last time.
    const { modelChoice, effort, mode: savedMode } = loadComposerPrefs()
    const mode = opts.mode ?? savedMode
    try {
      const id = await desk.startChat({
        accountId: acc,
        cwd,
        permissionMode: mode,
        resume: opts.resume,
        model: modelChoice && modelChoice !== 'default' ? modelChoice : undefined,
        effort
      })
      let chat: ChatState = { ...newChat(id, acc, cwd, mode), modelChoice, effort }
      for (const e of adopt(id)) chat = applyEvent(chat, e)
      setChats((list) => [...list, chat])
      setActiveId(id)
      loadModels(id)
      const nextRecent = [cwd, ...recent.filter((r) => r !== cwd)].slice(0, 8)
      setRecent(nextRecent)
      localStorage.setItem('recentFolders', JSON.stringify(nextRecent))
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
    }
  }

  const openHistory = async (s: HistorySession): Promise<void> => {
    setError(null)
    const open = chats.find((c) => c.sessionId === s.sessionId && c.accountId === accountId)
    if (open) {
      setActiveId(open.id)
      return
    }
    if (!s.cwd) {
      setError('This conversation has no project folder recorded, so it cannot be opened.')
      return
    }
    try {
      const messages = await desk.loadHistory(accountId, s.sessionId, s.cwd)
      const id = `history-${s.sessionId}`
      // A reopened conversation continues with the model, effort and mode picked last time.
      const chat = { ...chatFromHistory(id, accountId, s.cwd, s.title, s.sessionId, messages as never), ...loadComposerPrefs() }
      setChats((list) => [...list.filter((c) => c.id !== id), chat])
      setActiveId(id)
    } catch (e) {
      setError(`Could not open conversation: ${e instanceof Error ? e.message : String(e)}`)
    }
  }

  const send = async (chat: ChatState, text: string, images: ImageAttachment[] = [], urls: string[] = []): Promise<void> => {
    if (chat.closed) {
      // The session process ended: start a new one that resumes the same conversation.
      if (!chat.sessionId) return
      const id = await desk.startChat({
        accountId: chat.accountId,
        cwd: chat.cwd,
        permissionMode: chat.mode,
        resume: chat.sessionId,
        model: chat.modelChoice && chat.modelChoice !== 'default' ? chat.modelChoice : undefined,
        effort: chat.effort
      })
      const pre = adopt(id)
      setChats((list) =>
        list.map((c) => {
          if (c.id !== chat.id) return c
          let next: ChatState = { ...c, id, closed: false, fromHistory: false }
          for (const e of pre) next = applyEvent(next, e)
          return addUserItem(next, text, urls)
        })
      )
      setActiveId(id)
      loadModels(id)
      await desk.send(id, text, images)
      return
    }
    updateChat(chat.id, (c) => {
      const next = addUserItem(c, text, urls)
      return c.items.length === 0 ? { ...next, title: `${c.title} · ${(text || 'Image').slice(0, 40)}` } : next
    })
    try {
      await desk.send(chat.id, text, images)
    } catch (e) {
      updateChat(chat.id, (c) => ({ ...addItem(c, { type: 'error', text: String(e) }), busy: false }))
    }
  }

  const answerPermission = (chat: ChatState, reply: PermissionReply): void => {
    void desk.replyPermission(reply)
    updateChat(chat.id, (c) => ({
      ...c,
      items: c.items.map((it) => (it.type === 'permission' && it.id === reply.requestId ? { ...it, answer: reply.decision } : it))
    }))
  }

  const setMode = async (chat: ChatState, mode: PermissionMode): Promise<void> => {
    saveComposerPrefs({ mode })
    updateChat(chat.id, (c) => ({ ...c, mode }))
    if (!chat.closed) {
      try {
        await desk.setPermissionMode(chat.id, mode)
      } catch (e) {
        updateChat(chat.id, (c) => addItem(c, { type: 'error', text: `Could not change mode: ${String(e)}` }))
      }
    }
  }

  /** Loads the model list from a running chat, once per app run. */
  const loadModels = (chatId: string): void => {
    if (modelsLoaded.current) return
    modelsLoaded.current = true
    desk
      .listModels(chatId)
      .then((list) => {
        setModels(list)
        localStorage.setItem('modelList', JSON.stringify(list))
      })
      .catch(() => (modelsLoaded.current = false))
  }

  const changeModel = async (chat: ChatState, model: string): Promise<void> => {
    // An effort the new model does not offer goes back to its default.
    const efforts = models.find((m) => m.value === model)?.efforts
    const effort = chat.effort && efforts && !efforts.includes(chat.effort) ? undefined : chat.effort
    saveComposerPrefs({ modelChoice: model, effort })
    updateChat(chat.id, (c) => ({ ...c, modelChoice: model, effort }))
    if (chat.closed) return
    try {
      await desk.setModel(chat.id, model)
      if (effort !== chat.effort) await desk.setEffort(chat.id, null)
    } catch (e) {
      updateChat(chat.id, (c) => addItem(c, { type: 'error', text: `Could not change model: ${String(e)}` }))
    }
  }

  const changeEffort = async (chat: ChatState, effort: EffortLevel | null): Promise<void> => {
    saveComposerPrefs({ effort: effort ?? undefined })
    updateChat(chat.id, (c) => ({ ...c, effort: effort ?? undefined }))
    if (chat.closed) return
    try {
      await desk.setEffort(chat.id, effort)
    } catch (e) {
      updateChat(chat.id, (c) => addItem(c, { type: 'error', text: `Could not change effort: ${String(e)}` }))
    }
  }

  const closeChat = (id: string): void => {
    void desk.closeChat(id)
    setChats((list) => list.filter((c) => c.id !== id))
    if (activeId === id) setActiveId(null)
  }

  const active = chats.find((c) => c.id === activeId) ?? null

  return (
    <div className="app">
      <Sidebar
        accounts={accounts}
        accountId={accountId}
        onSelectAccount={setAccountId}
        onAddAccount={async (name) => setAccounts(await desk.addAccount(name))}
        onRemoveAccount={async (id) => {
          setAccounts(await desk.removeAccount(id))
          if (id === accountId) setAccountId('default')
        }}
        onLogin={(id) => desk.login(id)}
        onRefresh={refreshAccounts}
        chats={chats}
        activeId={activeId}
        onSelectChat={setActiveId}
        onNewChat={() => void startChat({})}
        onCloseChat={closeChat}
        history={history}
        onOpenHistory={(s) => void openHistory(s)}
        onRefreshHistory={() => setHistoryVersion((v) => v + 1)}
        onNewChatIn={(cwd) => void startChat({ cwd })}
        usage={usage}
        usageLoading={usageLoading}
        usageError={usageError}
        onCheckUsage={(id) => void checkUsage(id)}
        onRenameAccount={(id, name) => {
          setAccounts((list) => list.map((a) => (a.id === id ? { ...a, name } : a)))
          desk.renameAccount(id, name).catch((e) => {
            setError(`Could not rename the account: ${e instanceof Error ? e.message : String(e)}`)
            void refreshAccounts()
          })
        }}
        settings={settings}
        onSettings={(change) => setSettings((s) => ({ ...s, ...change }))}
      />
      <main className="main">
        {/* Without a chat header, this strip is where the window is dragged from. */}
        {!active && <div className="titlebar-drag" />}
        {error && (
          <div className="banner error" onClick={() => setError(null)}>
            {error}
          </div>
        )}
        {active ? (
          <ChatView
            key={active.id}
            chat={active}
            account={accounts.find((a) => a.id === active.accountId)}
            usage={usage[active.accountId]}
            models={models}
            onSend={(t, imgs, urls) => void send(active, t, imgs, urls)}
            onStop={() => void desk.interrupt(active.id)}
            onPermission={(r) => answerPermission(active, r)}
            onMode={(m) => void setMode(active, m)}
            onModel={(m) => void changeModel(active, m)}
            onEffort={(lvl) => void changeEffort(active, lvl)}
          />
        ) : (
          <Welcome
            account={accounts.find((a) => a.id === accountId)}
            recent={recent}
            onNewChat={(cwd) => void startChat({ cwd })}
            onLogin={() => void desk.login(accountId)}
          />
        )}
      </main>
    </div>
  )
}

function Welcome(props: {
  account?: AccountWithStatus
  recent: string[]
  onNewChat: (cwd?: string) => void
  onLogin: () => void
}): React.JSX.Element {
  const { account, recent } = props
  return (
    <div className="welcome">
      <div className="welcome-mark">✻</div>
      <h1>Claude Desk</h1>
      {account?.status.loggedIn ? (
        <>
          <p>
            Signed in as <b>{account.status.email}</b>
            {account.status.planTier && <span className="pill">{account.status.planTier}</span>}
          </p>
          <button className="primary" onClick={() => props.onNewChat()}>
            Open a project folder
          </button>
          {recent.length > 0 && (
            <div className="recent">
              <div className="section-label">Recent</div>
              {recent.map((r) => (
                <button key={r} className="recent-item" title={r} onClick={() => props.onNewChat(r)}>
                  <span className="recent-name">{r.split(/[\\/]/).filter(Boolean).pop()}</span>
                  <span className="recent-path">{r}</span>
                </button>
              ))}
            </div>
          )}
        </>
      ) : account ? (
        <>
          <p>
            <b>{account.name}</b> isn't signed in yet.
          </p>
          <button className="primary" onClick={props.onLogin}>
            Log in
          </button>
          <p className="muted small">A console window opens for the login. Come back here when it's done.</p>
        </>
      ) : (
        <p className="muted">Loading accounts…</p>
      )}
    </div>
  )
}
