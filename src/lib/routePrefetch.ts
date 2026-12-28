// Route chunk prefetcher triggered on sidebar hover/focus and browser idle time
// Eliminates route-switch loading pauses across the entire ICT portal.

const prefetched = new Set<string>()

const ROUTE_LOADERS: Record<string, () => Promise<unknown>> = {
  '/': () => import('@/pages/DashboardPage'),
  '/generate': () => import('@/pages/GenerateCertificatePage'),
  '/bulk-generate': () => import('@/pages/BulkGeneratePage'),
  '/templates': () => import('@/pages/TemplatesPage'),
  '/templates/new': () => import('@/pages/TemplateDesignerPage'),
  '/certificates': () => import('@/pages/CertificatesPage'),
  '/verification': () => import('@/pages/VerificationPortalPage'),
  '/signatories': () => import('@/pages/SignatoriesPage'),
  '/reports': () => import('@/pages/ReportsPage'),
  '/users': () => import('@/pages/UsersPage'),
  '/security': () => import('@/pages/SecurityCenterPage'),
  '/activity-logs': () => import('@/pages/ActivityLogsPage'),
  '/settings': () => import('@/pages/SettingsPage'),
  '/profile': () => import('@/pages/ProfilePage'),
}

export function prefetchRoute(path: string): void {
  const key = path.startsWith('/templates/') && path.endsWith('/edit') ? '/templates/new' : path
  if (prefetched.has(key)) return
  const loader = ROUTE_LOADERS[key]
  if (!loader) return
  prefetched.add(key)
  void loader().catch(() => {
    prefetched.delete(key)
  })
}

export function warmCoreRoutesOnIdle(): void {
  const warm = () => {
    prefetchRoute('/generate')
    prefetchRoute('/templates')
    prefetchRoute('/certificates')
  }
  const win = globalThis as typeof globalThis & {
    requestIdleCallback?: (cb: () => void, opts?: { timeout: number }) => number
  }
  if (typeof win.requestIdleCallback === 'function') {
    win.requestIdleCallback(warm, { timeout: 2500 })
  } else {
    globalThis.setTimeout(warm, 1500)
  }
}
