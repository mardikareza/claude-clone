/** Appearance settings, kept in localStorage and applied to <html>. */

import type { EffortLevel, PermissionMode } from '../../shared/types'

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

/** The model, effort and permission mode picked last in the composer; every chat opens with them. */
export type ComposerPrefs = {
  /** Model alias or id ('default', 'opus', …); undefined means Claude Code's default. */
  modelChoice?: string
  /** Undefined means the model's default effort. */
  effort?: EffortLevel
  mode: PermissionMode
}

const EFFORTS: EffortLevel[] = ['low', 'medium', 'high', 'xhigh', 'max']
const MODES: PermissionMode[] = ['default', 'acceptEdits', 'plan', 'auto']

export function loadComposerPrefs(): ComposerPrefs {
  const model = localStorage.getItem('lastModel')
  const effort = localStorage.getItem('lastEffort') as EffortLevel | null
  const mode = localStorage.getItem('lastMode') as PermissionMode | null
  return {
    modelChoice: model || undefined,
    effort: effort && EFFORTS.includes(effort) ? effort : undefined,
    mode: mode && MODES.includes(mode) ? mode : 'default'
  }
}

export function saveComposerPrefs(p: Partial<ComposerPrefs>): void {
  if ('modelChoice' in p) {
    if (p.modelChoice) localStorage.setItem('lastModel', p.modelChoice)
    else localStorage.removeItem('lastModel')
  }
  if ('effort' in p) {
    if (p.effort) localStorage.setItem('lastEffort', p.effort)
    else localStorage.removeItem('lastEffort')
  }
  if (p.mode) localStorage.setItem('lastMode', p.mode)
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
