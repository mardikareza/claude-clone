import { useRef } from 'react'
import type { AccountWithStatus, UsageInfo } from '../../../shared/types'
import { formatReset, Meter } from './StatusBar'
import { useDismiss } from './useDismiss'

function ago(ms: number): string {
  const s = Math.max(0, (Date.now() - ms) / 1000)
  if (s < 60) return 'just now'
  if (s < 3600) return `${Math.floor(s / 60)} min ago`
  if (s < 86400) return `${Math.floor(s / 3600)} h ago`
  return new Date(ms).toLocaleString()
}

type Props = {
  account: AccountWithStatus
  usage?: UsageInfo
  loading: boolean
  error?: string
  /** Where to show it: the button that opened it. */
  anchor: DOMRect
  onRefresh: () => void
  onClose: () => void
}

/** Plan usage for one account, shown next to its card in the sidebar. */
export function UsagePopover({ account, usage, loading, error, anchor, onRefresh, onClose }: Props): React.JSX.Element {
  const ref = useRef<HTMLDivElement>(null)

  useDismiss(ref, onClose)

  const top = Math.min(anchor.top - 8, window.innerHeight - 340)
  const plan = usage?.plan ?? account.status.planTier

  return (
    <div className="popover usage-popover" ref={ref} style={{ top: Math.max(8, top), left: anchor.right + 14 }}>
      <div className="popover-head">
        <div>
          <div className="popover-title">{account.name}</div>
          <div className="muted small">{account.status.email ?? 'Not signed in'}</div>
        </div>
        {plan && <span className="pill">{plan}</span>}
      </div>

      {usage && usage.windows.length > 0 ? (
        <div className="usage-windows">
          {usage.windows.map((w) => {
            const pct = w.utilization ?? 0
            const reset = formatReset(w.resetsAt)
            return (
              <div key={w.label} className="usage-window">
                <div className="usage-row">
                  <span className="usage-label">{w.label} limit</span>
                  <span className="usage-pct">{w.utilization == null ? '–' : `${Math.round(pct)}% used`}</span>
                </div>
                <Meter pct={pct} wide />
                {reset && <div className="muted small">{reset.replace(/^resets/, 'Resets')}</div>}
              </div>
            )
          })}
        </div>
      ) : (
        <p className="muted small usage-empty">
          {loading ? 'Checking…' : 'No usage numbers yet for this account. They come in with each reply, or click Refresh.'}
        </p>
      )}

      {error && <div className="banner error small">{error}</div>}

      <div className="popover-foot">
        <span className="muted small">{usage ? `Updated ${ago(usage.updatedAt)}` : ''}</span>
        <button
          className="small"
          disabled={loading || !account.status.loggedIn}
          onClick={onRefresh}
          title="Sends one tiny request to Haiku to read the current limits"
        >
          {loading ? 'Refreshing…' : 'Refresh'}
        </button>
      </div>
    </div>
  )
}
