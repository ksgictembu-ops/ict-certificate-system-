import { useState, type ReactNode } from 'react'
import { NavLink, Outlet, useNavigate, useLocation } from 'react-router-dom'
import {
  LayoutDashboard,
  FilePlus2,
  Files,
  LayoutTemplate,
  Award,
  ShieldCheck,
  PenTool,
  BarChart3,
  Users,
  History,
  Settings,
  LogOut,
  Menu,
  X,
  UserCircle2,
  ChevronRight,
  ShieldAlert,
} from 'lucide-react'
import { useAuth } from '@/contexts/AuthContext'
import { useToast } from '@/contexts/ToastContext'
import { prefetchRoute } from '@/lib/routePrefetch'
import { KsgCrest } from '@/components/ui/SharedUI'

interface NavItem {
  label: string
  to: string
  icon: ReactNode
  adminOnly?: boolean
}

export function AppLayout() {
  const { profile, settings, isAdmin, isLockdown, signOut } = useAuth()
  const toast = useToast()
  const navigate = useNavigate()
  const location = useLocation()
  const [sidebarOpen, setSidebarOpen] = useState(false)
  const [signingOut, setSigningOut] = useState(false)

  const navItems: NavItem[] = [
    { label: 'Dashboard', to: '/', icon: <LayoutDashboard className="h-4.5 w-4.5" /> },
    { label: 'Generate Certificate', to: '/generate', icon: <FilePlus2 className="h-4.5 w-4.5" /> },
    { label: 'Bulk Generation', to: '/bulk-generate', icon: <Files className="h-4.5 w-4.5" /> },
    { label: 'Certificate Templates', to: '/templates', icon: <LayoutTemplate className="h-4.5 w-4.5" /> },
    { label: 'All Certificates', to: '/certificates', icon: <Award className="h-4.5 w-4.5" /> },
    { label: 'Verification', to: '/verification', icon: <ShieldCheck className="h-4.5 w-4.5" /> },
    { label: 'Signatories', to: '/signatories', icon: <PenTool className="h-4.5 w-4.5" /> },
    { label: 'Reports', to: '/reports', icon: <BarChart3 className="h-4.5 w-4.5" /> },
    { label: 'User Management', to: '/users', icon: <Users className="h-4.5 w-4.5" />, adminOnly: true },
    { label: 'Security Center', to: '/security', icon: <ShieldAlert className="h-4.5 w-4.5" />, adminOnly: true },
    { label: 'Activity Logs', to: '/activity-logs', icon: <History className="h-4.5 w-4.5" /> },
    { label: 'Settings', to: '/settings', icon: <Settings className="h-4.5 w-4.5" /> },
  ]

  const visibleNavItems = navItems.filter((item) => !item.adminOnly || isAdmin)

  const handleSignOut = async () => {
    setSigningOut(true)
    try {
      await signOut()
      toast.info('Signed out', 'Your ICT session has ended securely.')
      navigate('/login', { replace: true })
    } finally {
      setSigningOut(false)
    }
  }

  const currentNav = visibleNavItems.find(
    (item) => item.to === '/' ? location.pathname === '/' : location.pathname.startsWith(item.to)
  )

  return (
    <div className="flex min-h-screen bg-cream-50">
      {/* Mobile overlay */}
      {sidebarOpen ? (
        <div
          className="fixed inset-0 z-40 bg-slate-950/50 backdrop-blur-xs lg:hidden"
          onClick={() => setSidebarOpen(false)}
        />
      ) : null}

      {/* Sidebar */}
      <aside
        className={`no-print fixed inset-y-0 left-0 z-50 flex w-72 flex-col bg-ksg-green-900 text-white shadow-xl transition-transform duration-200 lg:static lg:translate-x-0 ${
          sidebarOpen ? 'translate-x-0' : '-translate-x-full'
        }`}
      >
        {/* Institutional Brand Header */}
        <div className="flex items-center justify-between border-b border-white/10 px-5 py-4">
          <div className="flex items-center gap-3 min-w-0">
            {settings?.institution_logo_url ? (
              <img
                src={settings.institution_logo_url}
                alt="KSG Logo"
                className="h-10 w-10 shrink-0 rounded-full border border-ksg-gold-400/60 bg-white object-contain p-0.5"
              />
            ) : (
              <KsgCrest className="h-10 w-10 shrink-0" />
            )}
            <div className="min-w-0">
              <p className="truncate text-sm font-bold tracking-tight text-white">
                {settings?.institution_name || 'Kenya School of Government'}
              </p>
              <p className="truncate text-[11px] font-medium text-ksg-gold-200">
                {settings?.campus_name || 'Embu Campus'} • {settings?.department_name || 'ICT Dept'}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => setSidebarOpen(false)}
            className="rounded-lg p-1.5 text-white/70 hover:bg-white/10 hover:text-white lg:hidden"
            aria-label="Close navigation"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Navigation Links */}
        <nav className="flex-1 overflow-y-auto px-3 py-4">
          <p className="mb-2 px-3 text-[10px] font-semibold tracking-widest text-ksg-green-300/80 uppercase">
            Certificate Operations
          </p>
          <ul className="space-y-1">
            {visibleNavItems.map((item) => (
              <li key={item.to}>
                <NavLink
                  to={item.to}
                  end={item.to === '/'}
                  onMouseEnter={() => prefetchRoute(item.to)}
                  onFocus={() => prefetchRoute(item.to)}
                  onClick={() => setSidebarOpen(false)}
                  className={({ isActive }) =>
                    `group flex items-center gap-3 rounded-xl px-3.5 py-2.5 text-sm font-medium transition-all ${
                      isActive
                        ? 'bg-white text-ksg-green-900 shadow-sm font-semibold'
                        : 'text-ksg-green-100/90 hover:bg-white/10 hover:text-white'
                    }`
                  }
                >
                  {({ isActive }) => (
                    <>
                      <span
                        className={
                          isActive
                            ? 'text-ksg-green-800'
                            : 'text-ksg-gold-300/90 group-hover:text-ksg-gold-200'
                        }
                      >
                        {item.icon}
                      </span>
                      <span className="flex-1 truncate">{item.label}</span>
                      {isActive ? <ChevronRight className="h-4 w-4 text-ksg-gold-600" /> : null}
                    </>
                  )}
                </NavLink>
              </li>
            ))}
          </ul>
        </nav>

        {/* Signed-in ICT User Footer */}
        <div className="border-t border-white/10 bg-ksg-green-950/60 p-3.5">
          <NavLink
            to="/profile"
            onClick={() => setSidebarOpen(false)}
            className="flex items-center gap-3 rounded-xl p-2 transition hover:bg-white/10"
          >
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-ksg-gold-500/20 text-sm font-bold text-ksg-gold-200 ring-1 ring-ksg-gold-400/40">
              {profile?.full_name
                ?.split(' ')
                .slice(0, 2)
                .map((p) => p[0])
                .join('')
                .toUpperCase() || 'IC'}
            </div>
            <div className="min-w-0 flex-1">
              <p className="truncate text-sm font-semibold text-white">{profile?.full_name || 'ICT Officer'}</p>
              <p className="truncate text-[11px] text-ksg-green-200">
                {isAdmin ? 'ICT Administrator' : 'ICT Staff'}
              </p>
            </div>
            <UserCircle2 className="h-4 w-4 text-ksg-green-300" />
          </NavLink>

          <button
            type="button"
            onClick={handleSignOut}
            disabled={signingOut}
            className="mt-2 flex w-full items-center justify-center gap-2 rounded-xl border border-white/15 bg-white/5 px-3 py-2 text-xs font-semibold text-ksg-green-100 transition hover:bg-red-500/20 hover:text-white hover:border-red-400/40 disabled:opacity-50"
          >
            <LogOut className="h-3.5 w-3.5" />
            {signingOut ? 'Signing Out...' : 'Sign Out'}
          </button>
        </div>
      </aside>

      {/* Main Content Area */}
      <div className="flex min-w-0 flex-1 flex-col">
        {/* Top Bar */}
        <header className="no-print sticky top-0 z-30 flex h-16 items-center justify-between border-b border-cream-200 bg-white/95 px-4 backdrop-blur-sm sm:px-6 lg:px-8">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setSidebarOpen(true)}
              className="rounded-lg border border-slate-200 p-2 text-slate-600 hover:bg-slate-50 lg:hidden"
              aria-label="Open navigation"
            >
              <Menu className="h-5 w-5" />
            </button>
            <div className="min-w-0">
              <p className="text-xs font-semibold tracking-wider text-ksg-green-700 uppercase">
                ICT Certificate Management Portal
              </p>
              <p className="truncate text-sm font-bold text-slate-900">
                {currentNav?.label || (location.pathname === '/profile' ? 'My Profile' : 'Certificate Designer')}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-3">
            <span className="hidden items-center gap-1.5 rounded-full border border-ksg-green-200 bg-ksg-green-50 px-3 py-1 text-xs font-semibold text-ksg-green-800 sm:inline-flex">
              <span className="h-2 w-2 rounded-full bg-ksg-green-600" />
              {isAdmin ? 'ICT Administrator' : 'ICT Staff'}
            </span>
            <NavLink
              to="/generate"
              onMouseEnter={() => prefetchRoute('/generate')}
              className="inline-flex items-center gap-1.5 rounded-lg bg-ksg-green-800 px-3.5 py-2 text-xs font-semibold text-white shadow-xs transition hover:bg-ksg-green-900"
            >
              <FilePlus2 className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">Quick Generate</span>
            </NavLink>
          </div>
        </header>

        {/* Emergency Lockdown Banner */}
        {isLockdown ? (
          <div className="no-print flex items-center justify-between gap-3 border-b border-red-300 bg-red-600 px-4 py-2.5 text-xs font-semibold text-white sm:px-6 lg:px-8">
            <div className="flex items-center gap-2">
              <ShieldAlert className="h-4 w-4 shrink-0" />
              <span>
                EMERGENCY LOCKDOWN ACTIVE — All database writes are frozen.{' '}
                {settings?.lockdown_reason ? `(${settings.lockdown_reason})` : ''}
              </span>
            </div>
            {isAdmin ? (
              <NavLink
                to="/security"
                className="shrink-0 rounded-lg bg-white px-2.5 py-1 text-[11px] font-bold text-red-700 hover:bg-red-50"
              >
                Manage Lockdown
              </NavLink>
            ) : null}
          </div>
        ) : null}

        {/* Page Outlet */}
        <main className="flex-1 p-4 sm:p-6 lg:p-8">
          <Outlet />
        </main>
      </div>
    </div>
  )
}
