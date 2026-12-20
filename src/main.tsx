import '@fontsource/inter/400.css'
import '@fontsource/inter/600.css'
import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import type { Screen } from './store/useStore'

const root = createRoot(document.getElementById('root')!)

// a scanned passport loads only its own page, not the fleet
if (location.hash.startsWith('#passport=')) {
  const { PassportView } = await import('./ui/Passport')
  root.render(<PassportView encoded={location.hash.slice('#passport='.length)} />)
} else {
  const [{ useStore }, { App }] = await Promise.all([import('./store/useStore'), import('./ui/App')])
  // ?speed=600&screen=twin opens a demo at a given point
  const query = new URLSearchParams(location.search)
  const screen = query.get('screen')
  if (screen) useStore.getState().setScreen(screen as Screen)
  useStore.getState().startFleet(Number(query.get('speed')) || undefined)
  root.render(
    <StrictMode>
      <App />
    </StrictMode>,
  )
}
