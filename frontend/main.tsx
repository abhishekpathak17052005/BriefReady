import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { BrowserRouter } from 'react-router-dom'
import { RootLayout } from './app/layout'
import AppRouter from './app/router'
import './app/globals.css'
import '@fontsource-variable/inter'
import '@fontsource/jetbrains-mono'

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <BrowserRouter>
      <RootLayout><AppRouter /></RootLayout>
    </BrowserRouter>
  </StrictMode>,
)
