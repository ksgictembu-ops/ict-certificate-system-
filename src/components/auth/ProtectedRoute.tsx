import { Navigate, Outlet, useLocation } from 'react-router-dom'
import { useAuth } from '@/contexts/AuthContext'
import { ShieldAlert } from 'lucide-react'
import { KsgCrest } from '@/components/ui/SharedUI'

export function ProtectedRoute({ requireAdmin = false }: { requireAdmin?: boolean }) {
  const { user, profile, loading, isAdmin } = useAuth()
  const location = useLocation()

  if (loading) {
    return (
      <div className="flex min-h-screen flex-col items-center justify-center bg-cream-50 p-6">
        <KsgCrest className="h-14 w-14 animate-pulse" />
        <p className="mt-4 text-sm font-semibold text-ksg-green-900">
          Loading KSG ICT Certificate System...
        </p>
      </div>
    )
  }

  if (!user || !profile || !profile.is_active) {
    return <Navigate to="/login" state={{ from: location.pathname }} replace />
  }

  if (requireAdmin && !isAdmin) {
    return (
      <div className="mx-auto max-w-lg rounded-2xl border border-red-200 bg-white p-8 text-center shadow-sm">
        <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-xl bg-red-50 text-red-600">
          <ShieldAlert className="h-6 w-6" />
        </div>
        <h2 className="mt-4 text-lg font-bold text-slate-900">ICT Administrator Access Required</h2>
        <p className="mt-2 text-sm text-slate-600">
          This module is restricted to authorized ICT Administrators of KSG Embu Campus.
        </p>
      </div>
    )
  }

  return <Outlet />
}
