import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './index.css'
import App from './App'

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>
)

// Load Google Fonts asynchronously after initial React mount (zero render-blocking, 100% CSP-compliant)
const loadFontsAsync = () => {
  if (document.getElementById('ksg-google-fonts')) return
  const link = document.createElement('link')
  link.id = 'ksg-google-fonts'
  link.rel = 'stylesheet'
  link.href =
    'https://fonts.googleapis.com/css2?family=EB+Garamond:ital,wght@0,400;0,700;1,400;1,700&family=Inter:wght@400;500;600;700&family=Plus+Jakarta+Sans:wght@600;700;800&display=swap'
  document.head.appendChild(link)
}

const win = globalThis as typeof globalThis & {
  requestIdleCallback?: (cb: () => void, opts?: { timeout?: number }) => number
}
if (typeof win.requestIdleCallback === 'function') {
  win.requestIdleCallback(loadFontsAsync, { timeout: 1500 })
} else {
  setTimeout(loadFontsAsync, 50)
}
