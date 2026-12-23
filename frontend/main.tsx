import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { BrowserRouter } from 'react-router-dom'
import { RootLayout } from './app/layout'
import AppRouter from './app/router'
import { AuthProvider } from './components/auth/auth-provider'
import './app/globals.css'
import '@fontsource-variable/source-serif-4'
import '@fontsource-variable/source-serif-4/wght-italic.css'
import '@fontsource/jetbrains-mono'

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <BrowserRouter>
      <AuthProvider><RootLayout><AppRouter /></RootLayout></AuthProvider>
    </BrowserRouter>
  </StrictMode>,
)
