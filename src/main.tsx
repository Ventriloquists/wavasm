import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'

import App from './App.tsx'
import './styles.css'

history.scrollRestoration = 'manual'
window.scrollTo(0, 0)
createRoot(document.querySelector('#root')!).render(
    <StrictMode>
        <App />
    </StrictMode>
)
