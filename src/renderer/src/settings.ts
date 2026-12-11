/** Appearance settings, kept in localStorage and applied to <html>. */

export type ThemeId = 'slate' | 'graphite'

export type Settings = {
  theme: ThemeId
  /** Base text size in px; every text size in styles.css scales from it. */
  textSize: number
}

/** Must match the [data-theme] blocks in styles.css. The swatch is bg, panel and accent. */
export const THEMES: { id: ThemeId; name: string; description: string; swatch: [string, string, string] }[] = [
  { id: 'graphite', name: 'Graphite', description: 'Mid grey, like the Unity editor', swatch: ['#383838', '#303030', '#4b87c8'] },
  { id: 'slate', name: 'Slate', description: 'Darker, slightly cool grey', swatch: ['#131417', '#1a1c20', '#9fb9d8'] }
]

export const TEXT_SIZES: { px: number; label: string }[] = [
  { px: 14, label: 'Small' },
  { px: 15, label: 'Default' },
  { px: 16, label: 'Large' },
  { px: 17, label: 'Larger' }
]

const DEFAULTS: Settings = { theme: 'graphite', textSize: 15 }
const KEY = 'appearance'

export function loadSettings(): Settings {
  try {
    const saved = JSON.parse(localStorage.getItem(KEY) ?? '{}') as Partial<Settings>
    return {
      theme: THEMES.some((t) => t.id === saved.theme) ? saved.theme! : DEFAULTS.theme,
      textSize: TEXT_SIZES.some((t) => t.px === saved.textSize) ? saved.textSize! : DEFAULTS.textSize
    }
  } catch {
    return DEFAULTS
  }
}

export function saveSettings(s: Settings): void {
  localStorage.setItem(KEY, JSON.stringify(s))
}

/** Applies the settings to the page, and recolors the window buttons to match the header. */
export function applySettings(s: Settings): void {
  const html = document.documentElement
  html.dataset.theme = s.theme
  html.style.fontSize = `${s.textSize}px`
  const css = getComputedStyle(html)
  // Optional call: a window started before this feature has no such method until restarted.
  window.desk.setTitleBarColors?.(css.getPropertyValue('--bg').trim(), css.getPropertyValue('--text-2').trim())
}
