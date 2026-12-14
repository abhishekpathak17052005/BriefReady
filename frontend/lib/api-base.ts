const configuredBase = (import.meta.env.VITE_API_BASE_URL || '').trim().replace(/\/$/, '')
const loopbackHosts = new Set(['localhost', '127.0.0.1', '[::1]'])
const privateAddress = /^(?:10\.\d+|192\.168|172\.(?:1[6-9]|2[0-9]|3[01]))\.\d+\.\d+$/

export function isLoopbackHost(hostname: string): boolean {
  return loopbackHosts.has(hostname)
}

function apiBase(): string {
  if (import.meta.env.PROD) return configuredBase
  const browserHost = typeof window === 'undefined' ? 'localhost' : window.location.hostname
  const localBrowser = isLoopbackHost(browserHost)
  const privateBrowser = privateAddress.test(browserHost)

  if (!configuredBase) return `http://${localBrowser || privateBrowser ? browserHost : 'localhost'}:8000`
  if (!localBrowser && !privateBrowser) return configuredBase

  const url = URL.canParse(configuredBase) ? new URL(configuredBase) : null
  if (url?.protocol === 'http:' && url.port === '8000' && url.href === `${url.origin}/`) {
    // Use loopback on the PC and the Wi-Fi address on a phone for the same local API.
    if (isLoopbackHost(url.hostname) || (localBrowser && privateAddress.test(url.hostname))) {
      url.hostname = browserHost
      return url.origin
    }
  }
  return configuredBase
}

export const API_BASE_URL = apiBase()
