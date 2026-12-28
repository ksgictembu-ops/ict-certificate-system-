import { Outlet } from 'react-router-dom'
import { AuthProvider } from '@/contexts/AuthContext'

export function AuthPortalShell() {
  return (
    <AuthProvider>
      <Outlet />
    </AuthProvider>
  )
}
