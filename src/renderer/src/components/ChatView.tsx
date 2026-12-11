import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import type {
  AccountWithStatus,
  EffortLevel,
  ImageAttachment,
  ModelOption,
  PermissionMode,
  PermissionReply,
  PermissionRequest,
  UsageInfo
} from '../../../shared/types'
import { imageFiles, imageFromFile, type PendingImage } from '../images'
import { StatusBar } from './StatusBar'
import type { ChatState, Item } from '../chatState'
import { Markdown } from './Markdown'
import { ToolCard, toolSummary } from './ToolCard'

type Props = {
  chat: ChatState
  account?: AccountWithStatus
  usage?: UsageInfo
  models: ModelOption[]
  onSend: (text: string, images: ImageAttachment[], imageUrls: string[]) => void
  onStop: () => void
  onPermission: (reply: PermissionReply) => void
  onMode: (mode: PermissionMode) => void
  onModel: (model: string) => void
  onEffort: (effort: EffortLevel | null) => void
}

const ALL_EFFORTS: EffortLevel[] = ['low', 'medium', 'high', 'xhigh', 'max']

const FALLBACK_MODELS: ModelOption[] = [
  { value: 'default', displayName: 'Default (recommended)', description: '', efforts: ALL_EFFORTS },
  { value: 'opus', displayName: 'Opus', description: '', efforts: ALL_EFFORTS },
  { value: 'sonnet', displayName: 'Sonnet', description: '', efforts: ALL_EFFORTS },
  { value: 'haiku', displayName: 'Haiku', description: '', efforts: ALL_EFFORTS }
]

const EFFORT_LABELS: Record<EffortLevel, string> = {
  low: 'Low',
  medium: 'Medium',
  high: 'High',
  xhigh: 'Extra high',
  max: 'Max'
}

const MODES: { value: PermissionMode; label: string }[] = [
  { value: 'default', label: 'Ask before acting' },
  { value: 'acceptEdits', label: 'Auto-accept edits' },
  { value: 'plan', label: 'Plan only' },
  { value: 'auto', label: 'Auto' }
]

export function ChatView(props: Props): React.JSX.Element {
  const { chat, account, usage, models, onSend, onStop, onPermission, onMode, onModel, onEffort } = props
  const [draft, setDraft] = useState('')
  const [images, setImages] = useState<PendingImage[]>([])
  const [dragging, setDragging] = useState(false)
  const [preview, setPreview] = useState<string | null>(null)
  const [attachError, setAttachError] = useState<string | null>(null)
  const filePicker = useRef<HTMLInputElement>(null)
  const scroller = useRef<HTMLDivElement>(null)
  const stick = useRef(true)
  const input = useRef<HTMLTextAreaElement>(null)

  useEffect(() => input.current?.focus(), [])

  // Follow new output, unless the user has scrolled up to read.
  useLayoutEffect(() => {
    const el = scroller.current
    if (el && stick.current) el.scrollTop = el.scrollHeight
  }, [chat.items])

  const addFiles = async (files: File[]): Promise<void> => {
    setAttachError(null)
    for (const f of files) {
      try {
        const img = await imageFromFile(f)
        setImages((list) => [...list, img])
      } catch (e) {
        setAttachError(e instanceof Error ? e.message : String(e))
      }
    }
    input.current?.focus()
  }

  const submit = (): void => {
    const text = draft.trim()
    if ((!text && images.length === 0) || chat.busy) return
    stick.current = true
    onSend(
      text,
      images.map((i) => i.attachment),
      images.map((i) => i.url)
    )
    setDraft('')
    setImages([])
  }

  const modelValue = chat.modelChoice ?? 'default'
  const modelInfo = models.find((m) => m.value === modelValue)
  const efforts = modelInfo?.efforts ?? ALL_EFFORTS
  // Until Claude Code sends its list, offer the standard aliases; keep the chosen one listed.
  const baseOptions = models.length ? models : FALLBACK_MODELS
  const modelOptions = baseOptions.some((m) => m.value === modelValue)
    ? baseOptions
    : [...baseOptions, { value: modelValue, displayName: modelValue, description: '', efforts: ALL_EFFORTS }]

  const waiting = chat.items.some((it) => it.type === 'permission' && !it.answer)
  const last = chat.items[chat.items.length - 1]
  const showThinking = chat.busy && !waiting && !(last?.type === 'text' && last.streaming)

  return (
    <div className="chat">
      <header className="chat-head">
        <div className="chat-head-main">
          <div className="chat-head-title">{chat.title}</div>
          <div className="chat-head-sub" title={chat.cwd}>
            {chat.cwd}
          </div>
        </div>
        <div className="chat-head-meta">
          <span className="pill">{account?.name ?? chat.accountId}</span>
        </div>
      </header>

      <div
        className="messages"
        ref={scroller}
        onScroll={(e) => {
          const el = e.currentTarget
          stick.current = el.scrollHeight - el.scrollTop - el.clientHeight < 80
        }}
      >
        <div className="messages-inner">
          {chat.items.length === 0 && (
            <div className="empty">
              <div className="welcome-mark">✻</div>
              <p>
                What should we work on in <b>{chat.title}</b>?
              </p>
              {account?.status.email && <p className="muted small">Using {account.status.email}</p>}
            </div>
          )}
          {chat.items.map((it) => (
            <ItemView key={it.id} item={it} cwd={chat.cwd} onPermission={onPermission} onPreview={setPreview} />
          ))}
          {showThinking && (
            <div className="thinking">
              <span className="spinner">✻</span> Working…
            </div>
          )}
        </div>
      </div>

      <div className="composer">
        <div
          className={`composer-box ${dragging ? 'dragging' : ''}`}
          onDragOver={(e) => {
            if ([...e.dataTransfer.items].some((i) => i.type.startsWith('image/'))) {
              e.preventDefault()
              setDragging(true)
            }
          }}
          onDragLeave={() => setDragging(false)}
          onDrop={(e) => {
            const files = imageFiles(e.dataTransfer)
            setDragging(false)
            if (files.length) {
              e.preventDefault()
              void addFiles(files)
            }
          }}
        >
          {images.length > 0 && (
            <div className="attachments">
              {images.map((img) => (
                <div key={img.id} className="thumb">
                  <img src={img.url} alt="Attached image" onClick={() => setPreview(img.url)} />
                  <button
                    className="thumb-remove"
                    title="Remove image"
                    onClick={() => setImages((list) => list.filter((i) => i.id !== img.id))}
                  >
                    ×
                  </button>
                </div>
              ))}
            </div>
          )}
          {attachError && <div className="banner error small">{attachError}</div>}
          <textarea
            ref={input}
            onPaste={(e) => {
              const files = imageFiles(e.clipboardData)
              if (files.length) {
                e.preventDefault()
                void addFiles(files)
              }
            }}
            rows={Math.min(10, Math.max(2, draft.split('\n').length))}
            placeholder={chat.closed ? 'Send a message to continue this conversation…' :'Message Claude…  (Enter to send, Shift+Enter for a new line)'}
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
                e.preventDefault()
                submit()
              }
              if (e.key === 'Escape' && chat.busy) onStop()
            }}
          />
          <div className="composer-toolbar">
            <button className="icon tool-btn" title="Attach images (or paste / drop them)" onClick={() => filePicker.current?.click()}>
              <svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
                <rect x="2" y="3" width="12" height="10" rx="2" />
                <circle cx="6" cy="6.5" r="1.1" />
                <path d="M14 11l-3.5-3.5L4 13" />
              </svg>
            </button>
            <input
              ref={filePicker}
              type="file"
              accept="image/png,image/jpeg,image/gif,image/webp"
              multiple
              hidden
              onChange={(e) => {
                void addFiles([...(e.target.files ?? [])])
                e.target.value = ''
              }}
            />
            <select
              className="picker"
              value={modelValue}
              title={modelInfo?.description || (chat.model ? `Running ${chat.model}` : 'Model')}
              onChange={(e) => onModel(e.target.value)}
            >
              {modelOptions.map((m) => (
                <option key={m.value} value={m.value}>
                  {m.displayName}
                </option>
              ))}
            </select>
            {efforts.length > 0 && (
              <select
                className="picker"
                value={chat.effort ?? ''}
                title="Effort: how much Claude thinks before answering"
                onChange={(e) => onEffort((e.target.value || null) as EffortLevel | null)}
              >
                <option value="">Effort: default</option>
                {efforts.map((lvl) => (
                  <option key={lvl} value={lvl}>
                    Effort: {EFFORT_LABELS[lvl]}
                  </option>
                ))}
              </select>
            )}
            <span className="toolbar-spacer" />
            <select
              className="picker"
              value={chat.mode}
              onChange={(e) => onMode(e.target.value as PermissionMode)}
              title="Permission mode: what Claude may do without asking"
            >
              {MODES.map((m) => (
                <option key={m.value} value={m.value}>
                  {m.label}
                </option>
              ))}
            </select>
            {chat.busy ? (
              <button className="stop" onClick={onStop} title="Stop (Esc)">
                ■ Stop
              </button>
            ) : (
              <button className="primary" onClick={submit} disabled={!draft.trim() && images.length === 0}>
                Send
              </button>
            )}
          </div>
        </div>
        <StatusBar context={chat.context} usage={usage} />
      </div>

      {preview && (
        <div className="lightbox" onClick={() => setPreview(null)}>
          <img src={preview} alt="Image preview" />
        </div>
      )}
    </div>
  )
}

function ItemView({
  item,
  cwd,
  onPermission,
  onPreview
}: {
  item: Item
  cwd: string
  onPermission: (r: PermissionReply) => void
  onPreview: (url: string) => void
}): React.JSX.Element | null {
  switch (item.type) {
    case 'user':
      return (
        <div className="msg user">
          {item.images && item.images.length > 0 && (
            <div className="msg-images">
              {item.images.map((url, i) => (
                <img key={i} src={url} alt="Attached image" onClick={() => onPreview(url)} />
              ))}
            </div>
          )}
          {item.text}
        </div>
      )
    case 'text':
      return (
        <div className={`msg assistant ${item.streaming ? 'streaming' : ''}`}>
          <Markdown text={item.text} />
        </div>
      )
    case 'tool':
      return <ToolCard name={item.name} input={item.input} result={item.result} cwd={cwd} />
    case 'permission':
      return <PermissionCard request={item.request} answer={item.answer} cwd={cwd} onReply={onPermission} />
    case 'result':
      return (
        <div className={`turn-end ${item.isError ? 'err' : ''}`}>
          {item.isError ? `Stopped: ${item.detail ?? 'error'}` : 'Done'} · {(item.durationMs / 1000).toFixed(1)}s
          {item.costUsd != null && item.costUsd > 0 && ` · $${item.costUsd.toFixed(4)}`}
        </div>
      )
    case 'error':
      return <div className="banner error">{item.text}</div>
    case 'notice':
      return <div className="turn-end">{item.text}</div>
  }
}

function PermissionCard(props: {
  request: PermissionRequest
  answer?: PermissionReply['decision']
  cwd: string
  onReply: (r: PermissionReply) => void
}): React.JSX.Element {
  const { request: r, answer, cwd } = props
  const reply = (decision: PermissionReply['decision']): void => props.onReply({ requestId: r.requestId, decision })
  return (
    <div className={`permission ${answer ? 'answered' : ''}`}>
      <div className="permission-title">{r.title ?? `Claude wants to use ${r.toolName}`}</div>
      {r.description && <div className="muted small">{r.description}</div>}
      <pre className="code">{toolSummary(r.toolName, r.input, cwd) ||JSON.stringify(r.input, null, 2)}</pre>
      {answer ? (
        <div className="muted small">
          {answer === 'deny' ? 'Denied' : answer === 'allowAlways' ? 'Always allowed' : 'Allowed'}
        </div>
      ) : (
        <div className="permission-actions">
          <button className="primary" onClick={() => reply('allow')}>
            Allow
          </button>
          {r.canAlwaysAllow && <button onClick={() => reply('allowAlways')}>Always allow</button>}
          <button className="danger" onClick={() => reply('deny')}>
            Deny
          </button>
        </div>
      )}
    </div>
  )
}
