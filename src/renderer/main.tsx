import '@fontsource/inter/400.css'
import '@fontsource/inter/500.css'
import '@fontsource/inter/600.css'
import '@fontsource/inter/700.css'
import './app.css'
import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { App } from './App.tsx'
import { restoreWidths } from './ResizeHandle.tsx'
import { restorePalette } from './ThemePicker.tsx'
import { UsageWindow } from './UsageWindow.tsx'

/** Both windows load this page. */
const isUsage = location.search === '?usage'
if (isUsage) document.title = 'Usage'

restorePalette()
restoreWidths()
createRoot(document.getElementById('root')!).render(
  <StrictMode>
    {isUsage ? <UsageWindow /> : <App />}
  </StrictMode>,
)
