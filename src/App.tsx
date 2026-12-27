import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom'
import { AuthProvider } from '@/contexts/AuthContext'
import { ToastProvider } from '@/contexts/ToastContext'
import { ProtectedRoute } from '@/components/auth/ProtectedRoute'
import { AppLayout } from '@/components/layout/AppLayout'
import { LoginPage } from '@/pages/LoginPage'
import { ForgotPasswordPage } from '@/pages/ForgotPasswordPage'
import { ResetPasswordPage } from '@/pages/ResetPasswordPage'
import { PublicVerifyPage } from '@/pages/PublicVerifyPage'
import { DashboardPage } from '@/pages/DashboardPage'
import { GenerateCertificatePage } from '@/pages/GenerateCertificatePage'
import { BulkGeneratePage } from '@/pages/BulkGeneratePage'
import { TemplatesPage } from '@/pages/TemplatesPage'
import { TemplateDesignerPage } from '@/pages/TemplateDesignerPage'
import { CertificatesPage } from '@/pages/CertificatesPage'
import { VerificationPortalPage } from '@/pages/VerificationPortalPage'
import { SignatoriesPage } from '@/pages/SignatoriesPage'
import { ReportsPage } from '@/pages/ReportsPage'
import { UsersPage } from '@/pages/UsersPage'
import { ActivityLogsPage } from '@/pages/ActivityLogsPage'
import { SettingsPage } from '@/pages/SettingsPage'
import { ProfilePage } from '@/pages/ProfilePage'

export function App() {
  return (
    <ToastProvider>
      <AuthProvider>
        <BrowserRouter>
          <Routes>
            {/* Public Read-Only QR Certificate Verification (No Login Required) */}
            <Route path="/verify" element={<PublicVerifyPage />} />
            <Route path="/verify/:code" element={<PublicVerifyPage />} />

            {/* Exclusive ICT Staff Authentication */}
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
                </Route>
              </Route>
            </Route>

            {/* Fallback */}
            <Route path="*" element={<Navigate to="/" replace />} />
          </Routes>
        </BrowserRouter>
      </AuthProvider>
    </ToastProvider>
  )
}

export default App
