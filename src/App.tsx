import { lazy, Suspense } from 'react'
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom'
import { ToastProvider } from '@/contexts/ToastContext'
import { LoadingSpinner } from '@/components/ui/SharedUI'

// Route-level code splitting: keeps initial public /verify and /login bundles minimal (~90% smaller)
// Public /verify does NOT even download @supabase/supabase-js, AuthContext, AppLayout, pdf-lib, xlsx, or recharts!
const AuthPortalShell = lazy(() =>
  import('@/components/auth/AuthPortalShell').then((m) => ({ default: m.AuthPortalShell }))
)
const ProtectedRoute = lazy(() =>
  import('@/components/auth/ProtectedRoute').then((m) => ({ default: m.ProtectedRoute }))
)
const AppLayout = lazy(() =>
  import('@/components/layout/AppLayout').then((m) => ({ default: m.AppLayout }))
)
const LoginPage = lazy(() => import('@/pages/LoginPage').then((m) => ({ default: m.LoginPage })))
const ForgotPasswordPage = lazy(() =>
  import('@/pages/ForgotPasswordPage').then((m) => ({ default: m.ForgotPasswordPage }))
)
const ResetPasswordPage = lazy(() =>
  import('@/pages/ResetPasswordPage').then((m) => ({ default: m.ResetPasswordPage }))
)
const PublicVerifyPage = lazy(() =>
  import('@/pages/PublicVerifyPage').then((m) => ({ default: m.PublicVerifyPage }))
)
const DashboardPage = lazy(() =>
  import('@/pages/DashboardPage').then((m) => ({ default: m.DashboardPage }))
)
const GenerateCertificatePage = lazy(() =>
  import('@/pages/GenerateCertificatePage').then((m) => ({ default: m.GenerateCertificatePage }))
)
const BulkGeneratePage = lazy(() =>
  import('@/pages/BulkGeneratePage').then((m) => ({ default: m.BulkGeneratePage }))
)
const TemplatesPage = lazy(() =>
  import('@/pages/TemplatesPage').then((m) => ({ default: m.TemplatesPage }))
)
const TemplateDesignerPage = lazy(() =>
  import('@/pages/TemplateDesignerPage').then((m) => ({ default: m.TemplateDesignerPage }))
)
const CertificatesPage = lazy(() =>
  import('@/pages/CertificatesPage').then((m) => ({ default: m.CertificatesPage }))
)
const VerificationPortalPage = lazy(() =>
  import('@/pages/VerificationPortalPage').then((m) => ({ default: m.VerificationPortalPage }))
)
const SignatoriesPage = lazy(() =>
  import('@/pages/SignatoriesPage').then((m) => ({ default: m.SignatoriesPage }))
)
const ReportsPage = lazy(() =>
  import('@/pages/ReportsPage').then((m) => ({ default: m.ReportsPage }))
)
const UsersPage = lazy(() => import('@/pages/UsersPage').then((m) => ({ default: m.UsersPage })))
const SecurityCenterPage = lazy(() =>
  import('@/pages/SecurityCenterPage').then((m) => ({ default: m.SecurityCenterPage }))
)
const ActivityLogsPage = lazy(() =>
  import('@/pages/ActivityLogsPage').then((m) => ({ default: m.ActivityLogsPage }))
)
const SettingsPage = lazy(() =>
  import('@/pages/SettingsPage').then((m) => ({ default: m.SettingsPage }))
)
const ProfilePage = lazy(() =>
  import('@/pages/ProfilePage').then((m) => ({ default: m.ProfilePage }))
)

function RouteFallback() {
  return (
    <div className="flex min-h-[60vh] items-center justify-center">
      <LoadingSpinner label="Loading module..." />
    </div>
  )
}

export function App() {
  return (
    <ToastProvider>
      <BrowserRouter>
        <Suspense fallback={<RouteFallback />}>
          <Routes>
            {/* Public Read-Only QR Certificate Verification (Edge-Cached, Zero Auth/Supabase Bundle Overhead) */}
            <Route path="/verify" element={<PublicVerifyPage />} />
            <Route path="/verify/:code" element={<PublicVerifyPage />} />

            {/* Exclusive ICT Staff Portal (AuthProvider + Supabase loaded only for portal routes) */}
            <Route element={<AuthPortalShell />}>
              <Route path="/login" element={<LoginPage />} />
              <Route path="/forgot-password" element={<ForgotPasswordPage />} />
              <Route path="/reset-password" element={<ResetPasswordPage />} />

              {/* Authenticated ICT Personnel Routes */}
              <Route element={<ProtectedRoute />}>
                <Route element={<AppLayout />}>
                  <Route path="/" element={<DashboardPage />} />
                  <Route path="/generate" element={<GenerateCertificatePage />} />
                  <Route path="/bulk-generate" element={<BulkGeneratePage />} />
                  <Route path="/templates" element={<TemplatesPage />} />
                  <Route path="/templates/new" element={<TemplateDesignerPage />} />
                  <Route path="/templates/:id/edit" element={<TemplateDesignerPage />} />
                  <Route path="/certificates" element={<CertificatesPage />} />
                  <Route path="/verification" element={<VerificationPortalPage />} />
                  <Route path="/signatories" element={<SignatoriesPage />} />
                  <Route path="/reports" element={<ReportsPage />} />
                  <Route path="/activity-logs" element={<ActivityLogsPage />} />
                  <Route path="/settings" element={<SettingsPage />} />
                  <Route path="/profile" element={<ProfilePage />} />

                  {/* ICT Administrator Only Routes */}
                  <Route element={<ProtectedRoute requireAdmin />}>
                    <Route path="/users" element={<UsersPage />} />
                    <Route path="/security" element={<SecurityCenterPage />} />
                  </Route>
                </Route>
              </Route>
            </Route>

            {/* Fallback */}
            <Route path="*" element={<Navigate to="/" replace />} />
          </Routes>
        </Suspense>
      </BrowserRouter>
    </ToastProvider>
  )
}

export default App
