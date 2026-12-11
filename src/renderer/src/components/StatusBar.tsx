import type { ContextInfo, UsageInfo, UsageWindow } from '../../../shared/types'

export function formatTokens(n: number): string {
  if (n >= 1_000_000) return `${+(n / 1_000_000).toFixed(n % 1_000_000 ? 1 : 0)}M`
  if (n >= 1000) return `${+(n / 1000).toFixed(n >= 100_000 ? 0 : 1)}k`
  return String(n)
}

export function formatReset(at: string | number | null): string {
  if (at == null) return ''
  const d = new Date(at)
  if (Number.isNaN(d.getTime())) return ''
  const time = d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })
  const hours = (d.getTime() - Date.now()) / 3_600_000
  if (hours < 0) return ''
  if (hours < 24 && d.getDate() === new Date().getDate()) return `resets ${time}`
  if (hours < 24 * 6) return `resets ${d.toLocaleDateString([], { weekday: 'short' })} ${time}`
  return `resets ${d.toLocaleDateString([], { month: 'short', day: 'numeric' })}`
}

const level = (pct: number): string => (pct >= 90 ? 'high' : pct >= 75 ? 'mid' : 'low')

export function Meter({ pct, wide }: { pct: number; wide?: boolean }): React.JSX.Element {
  return (
    <span className={`meter ${level(pct)} ${wide ? 'wide' : ''}`}>
      <span className="meter-fill" style={{ width: `${Math.min(100, Math.max(2, pct))}%` }} />
    </span>
  )
}

function UsageItem({ w }: { w: UsageWindow }): React.JSX.Element {
  const pct = w.utilization ?? 0
  const reset = formatReset(w.resetsAt)
  return (
    <span className="stat" title={`${w.label} limit: ${w.utilization == null ? 'unknown' : `${pct.toFixed(1)}% used`}${reset ? `, ${reset}` : ''}`}>
      <span className="stat-label">{w.label}</span>
      <Meter pct={pct} />
      <span className="stat-value">{w.utilization == null ? '–' : `${Math.round(pct)}%`}</span>
      {reset && <span className="stat-sub">{reset}</span>}
    </span>
  )
}

export function StatusBar({ context, usage }: { context?: ContextInfo; usage?: UsageInfo }): React.JSX.Element | null {
  if (!context && !usage) return null
  const breakdown = context
    ? [
        `Context: ${formatTokens(context.usedTokens)} of ${formatTokens(context.maxTokens)} tokens (${context.percentage}%)`,
        ...context.categories.map((c) => `  ${c.name}: ${formatTokens(c.tokens)}`)
      ].join('\n')
    : ''
  return (
    <div className="status-bar">
      {context && (
        <span className="stat" title={breakdown}>
          <span className="stat-label">Context</span>
          <Meter pct={context.percentage} />
          <span className="stat-value">
            {formatTokens(context.usedTokens)} / {formatTokens(context.maxTokens)}
          </span>
        </span>
      )}
      {usage?.windows.map((w) => <UsageItem key={w.label} w={w} />)}
      {usage?.plan && <span className="stat plan">{usage.plan}</span>}
    </div>
  )
}
