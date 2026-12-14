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
        name: 'briefready-static-spa-routes',
        async writeBundle({ dir }) {
          if (!dir) return
          // Static routes must open directly on page refresh even on static hosts lacking an SPA rewrite rule.
          const staticRoutes = [
            'sign-in',
            'sign-up',
            'forgot-password',
            'reset-password',
            'help-center',
            'privacy-ai',
            'terms-of-use',
            'project-agreement',
            'dashboard',
            'dashboard/projects',
            'dashboard/find-freelancers',
            'dashboard/approved',
            'dashboard/briefs',
            'dashboard/clarifications',
            'dashboard/new',
            'dashboard/pending',
            'dashboard/profile',
            'dashboard/project-requests',
            'dashboard/assigned',
            'dashboard/availability',
            'dashboard/admin',
            'dashboard/settings',
            'dashboard/help',
          ]
          await Promise.all(staticRoutes.map(async (route) => {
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
