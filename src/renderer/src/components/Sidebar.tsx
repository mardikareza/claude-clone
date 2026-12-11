import { useCallback, useEffect, useRef, useState } from 'react'
import type { AccountWithStatus, HistorySession, UsageInfo } from '../../../shared/types'
import { UsagePopover } from './UsagePopover'
import { SettingsPopover } from './SettingsPopover'
import type { Settings } from '../settings'
import type { ChatState } from '../chatState'

function ago(ms: number): string {
  const s = Math.max(0, (Date.now() - ms) / 1000)
  if (s < 60) return 'just now'
  if (s < 3600) return `${Math.floor(s / 60)}m ago`
  if (s < 86400) return `${Math.floor(s / 3600)}h ago`
  if (s < 86400 * 7) return `${Math.floor(s / 86400)}d ago`
  return new Date(ms).toLocaleDateString()
}

const pathParts = (p?: string): string[] => p?.split(/[\\/]/).filter(Boolean) ?? []
const folderKey = (p?: string): string => pathParts(p).join('/').toLowerCase()

type FolderGroup = { key: string; cwd?: string; label: string; sessions: HistorySession[] }

/** Groups sessions by project folder, most recently used folder first. */
function groupByFolder(sessions: HistorySession[]): FolderGroup[] {
  const groups = new Map<string, FolderGroup>()
  for (const s of sessions) {
    const key = folderKey(s.cwd)
    let g = groups.get(key)
    if (!g) groups.set(key, (g = { key, cwd: s.cwd, label: pathParts(s.cwd).pop() ?? 'No folder', sessions: [] }))
    g.sessions.push(s)
  }
  const list = [...groups.values()].sort(
    (a, b) => Math.max(...b.sessions.map((s) => s.lastModified)) - Math.max(...a.sessions.map((s) => s.lastModified))
  )
  // Two folders with the same name: add the parent folder to tell them apart.
  for (const g of list) {
    if (list.some((o) => o !== g && o.label === g.label)) {
      const parts = pathParts(g.cwd)
      if (parts.length > 1) g.label = `${parts[parts.length - 2]}/${parts[parts.length - 1]}`
    }
  }
  return list
}

function loadCollapsed(): Set<string> {
  try {
    const v = JSON.parse(localStorage.getItem('historyCollapsed') ?? '[]')
    return new Set(Array.isArray(v) ? v : [])
  } catch {
    return new Set()
  }
}

type Props = {
  accounts: AccountWithStatus[]
  accountId: string
  onSelectAccount: (id: string) => void
  onAddAccount: (name: string) => Promise<void>
  onRemoveAccount: (id: string) => Promise<void>
  onLogin: (id: string) => void
  onRefresh: () => void
  chats: ChatState[]
  activeId: string | null
  onSelectChat: (id: string) => void
  onNewChat: () => void
  onCloseChat: (id: string) => void
  history: HistorySession[] | null
  onOpenHistory: (s: HistorySession) => void
  onRefreshHistory: () => void
  onNewChatIn: (cwd: string) => void
  usage: Record<string, UsageInfo>
  usageLoading: Record<string, boolean>
  usageError: Record<string, string | undefined>
  onCheckUsage: (accountId: string) => void
  onRenameAccount: (id: string, name: string) => void
  settings: Settings
  onSettings: (change: Partial<Settings>) => void
}

function UsageIcon(): React.JSX.Element {
  return (
    <svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round">
      <path d="M2.5 11a5.5 5.5 0 1 1 11 0" />
      <path d="M8 11l2.6-3.4" />
      <circle cx="8" cy="11" r="0.9" fill="currentColor" stroke="none" />
    </svg>
  )
}

export function Sidebar(p: Props): React.JSX.Element {
  const [adding, setAdding] = useState(false)
  const [name, setName] = useState('')
  const [filter, setFilter] = useState('')
  const [popover, setPopover] = useState<{ accountId: string; anchor: DOMRect } | null>(null)
  const closePopover = useCallback(() => setPopover(null), [])
  const [settingsAnchor, setSettingsAnchor] = useState<DOMRect | null>(null)

  // Renaming an account in place on its card.
  const [renaming, setRenaming] = useState<{ id: string; value: string } | null>(null)
  const renameCancelled = useRef(false)
  const startRename = (id: string, name: string): void => {
    renameCancelled.current = false
    setRenaming({ id, value: name })
  }
  const commitRename = (): void => {
    const r = renaming
    setRenaming(null)
    if (!r || renameCancelled.current) return
    renameCancelled.current = true // Enter, then the blur that follows, saves once
    const name = r.value.trim()
    const current = p.accounts.find((a) => a.id === r.id)?.name
    if (name && name !== current) p.onRenameAccount(r.id, name)
  }
  const closeSettings = useCallback(() => setSettingsAnchor(null), [])
  const popoverAccount = popover ? p.accounts.find((a) => a.id === popover.accountId) : undefined

  const openSessionIds = new Set(p.chats.map((c) => c.sessionId).filter(Boolean))
  const f = filter.trim().toLowerCase()
  const history = (p.history ?? []).filter(
    (s) => !f || s.title.toLowerCase().includes(f) || (s.cwd ?? '').toLowerCase().includes(f)
  )
  const groups = groupByFolder(history)

  // Collapsed folders are remembered between runs, keyed by folder path.
  const [collapsed, setCollapsed] = useState<Set<string>>(loadCollapsed)
  useEffect(() => localStorage.setItem('historyCollapsed', JSON.stringify([...collapsed])), [collapsed])
  const toggle = (key: string): void =>
    setCollapsed((prev) => {
      const next = new Set(prev)
      if (next.has(key)) next.delete(key)
      else next.add(key)
      return next
    })
  // While searching, every folder with a match is shown open.
  const isOpen = (key: string): boolean => !!f || !collapsed.has(key)
  const allCollapsed = groups.length > 0 && groups.every((g) => collapsed.has(g.key))

  const cancelAdd = (): void => {
    setName('')
    setAdding(false)
  }

  const submitAdd = async (): Promise<void> => {
    if (!name.trim()) return
    await p.onAddAccount(name.trim())
    setName('')
    setAdding(false)
  }

  return (
    <aside className="sidebar" onScroll={closePopover}>
      {popover && popoverAccount && (
        <UsagePopover
          account={popoverAccount}
          usage={p.usage[popoverAccount.id]}
          loading={!!p.usageLoading[popoverAccount.id]}
          error={p.usageError[popoverAccount.id]}
          anchor={popover.anchor}
          onRefresh={() => p.onCheckUsage(popoverAccount.id)}
          onClose={closePopover}
        />
      )}
      <div className="brand">
        <span className="brand-mark">✻</span> Claude Desk
        <button
          className={`icon settings-btn ${settingsAnchor ? 'active' : ''}`}
          title="Appearance"
          onClick={(e) => {
            const anchor = e.currentTarget.getBoundingClientRect()
            setSettingsAnchor(settingsAnchor ? null : anchor)
          }}
        >
          <svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round">
            <path d="M2.5 4.5h6M11.5 4.5h2M2.5 11.5h2M7.5 11.5h6" />
            <circle cx="10" cy="4.5" r="1.5" />
            <circle cx="6" cy="11.5" r="1.5" />
          </svg>
        </button>
      </div>
      {settingsAnchor && (
        <SettingsPopover settings={p.settings} onChange={p.onSettings} anchor={settingsAnchor} onClose={closeSettings} />
      )}

      <div className="section-label">
        Accounts
        <button className="icon" title="Refresh login status" onClick={p.onRefresh}>
          ↻
        </button>
      </div>
      <div className="accounts">
        {p.accounts.map((a) => (
          <div
            key={a.id}
            className={`account ${a.id === p.accountId ? 'selected' : ''}`}
            onClick={() => p.onSelectAccount(a.id)}
          >
            <span className={`dot ${a.status.loggedIn ? 'on' : 'off'}`} />
            <div className="account-text">
              {renaming?.id === a.id ? (
                <input
                  className="rename-input"
                  autoFocus
                  maxLength={60}
                  value={renaming.value}
                  aria-label="Account name"
                  onFocus={(e) => e.currentTarget.select()}
                  onClick={(e) => e.stopPropagation()}
                  onChange={(e) => setRenaming({ id: a.id, value: e.target.value })}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') commitRename()
                    if (e.key === 'Escape') {
                      renameCancelled.current = true
                      setRenaming(null)
                    }
                  }}
                  onBlur={commitRename}
                />
              ) : (
                <div
                  className="account-name"
                  title="Double-click to rename"
                  onDoubleClick={(e) => {
                    e.stopPropagation()
                    startRename(a.id, a.name)
                  }}
                >
                  {a.name}
                </div>
              )}
              <div className="account-sub">
                {a.status.loggedIn ? a.status.email : a.status.error ? 'Error' : 'Not signed in'}
              </div>
            </div>
            {renaming?.id !== a.id && (
              <button
                className="icon rename-btn"
                title="Rename"
                onClick={(e) => {
                  e.stopPropagation()
                  startRename(a.id, a.name)
                }}
              >
                <svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinejoin="round">
                  <path d="M10.5 2.5l3 3L6 13l-3.5.5L3 10z" />
                </svg>
              </button>
            )}
            {a.status.loggedIn && (
              <button
                className={`icon usage-btn ${popover?.accountId === a.id ? 'active' : ''}`}
                title="Plan usage"
                onClick={(e) => {
                  e.stopPropagation()
                  const anchor = e.currentTarget.getBoundingClientRect()
                  setPopover(popover?.accountId === a.id ? null : { accountId: a.id, anchor })
                }}
              >
                <UsageIcon />
              </button>
            )}
            {!a.status.loggedIn && (
              <button
                className="small"
                onClick={(e) => {
                  e.stopPropagation()
                  p.onLogin(a.id)
                }}
              >
                Log in
              </button>
            )}
            {a.id !== 'default' && (
              <button
                className="icon remove"
                title="Remove from app (keeps its config folder)"
                onClick={(e) => {
                  e.stopPropagation()
                  if (confirm(`Remove "${a.name}" from Claude Desk? Its config folder stays on disk.`))
                    void p.onRemoveAccount(a.id)
                }}
              >
                ×
              </button>
            )}
          </div>
        ))}
        {adding ? (
          <div
            className="add-account"
            onBlur={(e) => {
              // Clicking away from an empty form closes it.
              if (!name.trim() && !e.currentTarget.contains(e.relatedTarget as Node | null)) cancelAdd()
            }}
          >
            <input
              autoFocus
              placeholder="Account name, e.g. Work"
              value={name}
              onChange={(e) => setName(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') void submitAdd()
                if (e.key === 'Escape') cancelAdd()
              }}
            />
            <button className="small" disabled={!name.trim()} onClick={() => void submitAdd()}>
              Add
            </button>
            <button className="icon cancel" title="Cancel (Esc)" onClick={cancelAdd}>
              ×
            </button>
          </div>
        ) : (
          <button className="ghost" onClick={() => setAdding(true)}>
            + Add account
          </button>
        )}
      </div>

      <div className="section-label">Chats</div>
      <button className="primary wide" onClick={p.onNewChat}>
        + New chat
      </button>
      <div className="chat-list">
        {p.chats.length === 0 && <div className="muted small pad">No open chats</div>}
        {p.chats.map((c) => {
          const acc = p.accounts.find((a) => a.id === c.accountId)
          return (
            <div
              key={c.id}
              className={`chat-row ${c.id === p.activeId ? 'selected' : ''}`}
              onClick={() => p.onSelectChat(c.id)}
            >
              <span className={`dot ${c.busy ? 'busy' : c.closed ? 'off' : 'idle'}`} />
              <div className="chat-row-text">
                <div className="chat-title">{c.title}</div>
                <div className="account-sub">{acc?.name ?? c.accountId}</div>
              </div>
              <button
                className="icon remove"
                title="Close chat"
                onClick={(e) => {
                  e.stopPropagation()
                  p.onCloseChat(c.id)
                }}
              >
                ×
              </button>
            </div>
          )
        })}
      </div>

      <div className="section-label">
        History
        <span className="section-actions">
          <button
            className="icon"
            title={allCollapsed ? 'Expand all folders' : 'Collapse all folders'}
            onClick={() => setCollapsed(allCollapsed ? new Set() : new Set(groups.map((g) => g.key)))}
          >
            {allCollapsed ? '⊞' : '⊟'}
          </button>
          <button className="icon" title="Refresh history" onClick={p.onRefreshHistory}>
            ↻
          </button>
        </span>
      </div>
      <input
        className="history-search"
        placeholder="Search conversations"
        value={filter}
        onChange={(e) => setFilter(e.target.value)}
      />
      <div className="history-list">
        {p.history === null && <div className="muted small pad">Loading…</div>}
        {p.history !== null && history.length === 0 && (
          <div className="muted small pad">{f ? 'No matches' : 'No saved conversations'}</div>
        )}
        {groups.map((g) => {
          const open = isOpen(g.key)
          return (
            <div key={g.key} className="folder-group">
              <div className="folder-head" title={g.cwd} onClick={() => toggle(g.key)}>
                <span className="folder-chev">{open ? '▾' : '▸'}</span>
                <span className="folder-name">{g.label}</span>
                <span className="folder-count">{g.sessions.length}</span>
                {g.cwd && (
                  <button
                    className="icon folder-new"
                    title={`New chat in ${g.cwd}`}
                    onClick={(e) => {
                      e.stopPropagation()
                      p.onNewChatIn(g.cwd!)
                    }}
                  >
                    +
                  </button>
                )}
              </div>
              {open &&
                g.sessions.map((s) => (
                  <div
                    key={s.sessionId}
                    className={`history-row ${openSessionIds.has(s.sessionId) ? 'open' : ''}`}
                    title={s.title}
                    onClick={() => p.onOpenHistory(s)}
                  >
                    <div className="chat-title">{s.title}</div>
                    <div className="account-sub">
                      {s.gitBranch && s.gitBranch !== 'HEAD' ? `${s.gitBranch} · ` : ''}
                      {ago(s.lastModified)}
                    </div>
                  </div>
                ))}
            </div>
          )
        })}
      </div>
    </aside>
  )
}
