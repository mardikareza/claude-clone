import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
// Figtree: a free (SIL Open Font License), light, open sans-serif.
import '@fontsource-variable/figtree'
import App from './App'
import { applySettings, loadSettings } from './settings'
import './styles.css'

// Apply the theme before the first paint, so it does not flash.
applySettings(loadSettings())

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>
)
