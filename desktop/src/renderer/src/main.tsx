import '@fontsource/playfair-display/500.css'
import '@fontsource/playfair-display/600.css'
import '@fontsource/playfair-display/700.css'
import '@fontsource/montserrat/400.css'
import '@fontsource/montserrat/500.css'
import '@fontsource/montserrat/600.css'
import '@fontsource/montserrat/700.css'
import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './styles.css'
import App from './App'
import { Companion } from './views/Companion'

const isCompanion = window.location.hash === '#companion'
if (isCompanion) document.documentElement.style.background = 'transparent'

createRoot(document.getElementById('root')!).render(
  <StrictMode>{isCompanion ? <Companion /> : <App />}</StrictMode>
)
