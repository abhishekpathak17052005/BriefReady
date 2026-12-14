import { copyFile, mkdir } from 'node:fs/promises'
import { resolve } from 'node:path'
import react from '@vitejs/plugin-react'
import { fileURLToPath } from 'node:url'
import { defineConfig, loadEnv } from 'vite'

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), 'VITE_')
  const apiBaseUrl = (process.env.VITE_API_BASE_URL || env.VITE_API_BASE_URL || '').trim()

  // An empty value is valid for the combined Docker deployment, where the API
  // and SPA share an origin. Separate production frontends must use HTTPS.
  if (mode === 'production' && apiBaseUrl) {
    let parsedApiUrl: URL
    try {
      parsedApiUrl = new URL(apiBaseUrl)
    } catch {
      throw new Error('VITE_API_BASE_URL must be an absolute HTTPS API origin.')
    }
    if (
      parsedApiUrl.protocol !== 'https:' ||
      parsedApiUrl.pathname !== '/' ||
      parsedApiUrl.search ||
      parsedApiUrl.hash
    ) {
      throw new Error('VITE_API_BASE_URL must be an HTTPS origin without a path, query, or hash.')
    }
  }

  return {
    plugins: [
      react(),
      {
        name: 'briefready-password-reset-pages',
        async writeBundle({ dir }) {
          if (!dir) return
          // Password reset links must open directly on static hosts that lack an SPA rewrite.
          await Promise.all(['forgot-password', 'reset-password'].map(async (route) => {
            const routeDir = resolve(dir, route)
            await mkdir(routeDir, { recursive: true })
            await copyFile(resolve(dir, 'index.html'), resolve(routeDir, 'index.html'))
          }))
        },
      },
    ],
    resolve: {
      alias: { '@': fileURLToPath(new URL('.', import.meta.url)) },
    },
  }
})
