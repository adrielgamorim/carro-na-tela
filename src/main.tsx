import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './index.css'
import App from './App.tsx'
import { startTvMode } from './services/tvMode.ts'
import { installPhotoFallback } from './services/photoFallback.ts'

// Smart TVs: remote navigation and larger focus (services/tvMode.ts).
void startTvMode()
// Commons photos through the site when the device cannot load them (services/photoFallback.ts).
installPhotoFallback()

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
)

// Offline cache of the page, assets and catalog (public/sw.js). Only in the
// production build: in dev it would serve stale modules.
if (import.meta.env.PROD && 'serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register(`${import.meta.env.BASE_URL}sw.js`).catch(() => {
      // Without it the site works as before, just not offline.
    })
  })
}
