import { useRef } from 'react'
import { TEXT_SIZES, THEMES, type Settings } from '../settings'
import { useDismiss } from './useDismiss'

type Props = {
  settings: Settings
  /** Called with only the setting that changed. */
  onChange: (change: Partial<Settings>) => void
  /** The button that opened it. */
  anchor: DOMRect
  onClose: () => void
}

/** Appearance menu: theme and text size. Changes apply at once. */
export function SettingsPopover({ settings, onChange, anchor, onClose }: Props): React.JSX.Element {
  const ref = useRef<HTMLDivElement>(null)
  useDismiss(ref, onClose)

  return (
    <div className="popover settings-popover" ref={ref} style={{ top: anchor.bottom + 6, left: Math.max(8, anchor.left - 8) }}>
      <div className="popover-title">Appearance</div>

      <div className="settings-group">
        <div className="settings-label">Theme</div>
        <div className="theme-options">
          {THEMES.map((t) => (
            <button
              key={t.id}
              className={`theme-option ${settings.theme === t.id ? 'active' : ''}`}
              onClick={() => onChange({ theme: t.id })}
              title={t.description}
            >
              <span className="theme-swatch" style={{ background: t.swatch[0] }}>
                <span style={{ background: t.swatch[1] }} />
                <span style={{ background: t.swatch[2] }} />
              </span>
              <span className="theme-name">{t.name}</span>
              <span className="theme-desc">{t.description}</span>
            </button>
          ))}
        </div>
      </div>

      <div className="settings-group">
        <div className="settings-label">Text size</div>
        <div className="segmented">
          {TEXT_SIZES.map((t) => (
            <button
              key={t.px}
              className={settings.textSize === t.px ? 'active' : ''}
              onClick={() => onChange({ textSize: t.px })}
              title={`${t.label} (${t.px}px)`}
            >
              <span style={{ fontSize: t.px }}>Aa</span>
              <span className="segmented-label">{t.label}</span>
            </button>
          ))}
        </div>
      </div>
    </div>
  )
}
