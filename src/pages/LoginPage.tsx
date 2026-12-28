import { useEffect, useState, type FormEvent } from 'react'
import { Link, useLocation, useNavigate } from 'react-router-dom'
import { Lock, Mail, Eye, EyeOff, ShieldCheck, AlertTriangle, ArrowRight } from 'lucide-react'
import { useAuth } from '@/contexts/AuthContext'
import { supabase, isSupabaseConfigured } from '@/lib/supabase'
import { KsgCrest } from '@/components/ui/SharedUI'
import type { PublicBranding } from '@/types'

export function LoginPage() {
  const { signIn, user, profile, loading } = useAuth()
  const navigate = useNavigate()
  const location = useLocation()
  const from = (location.state as { from?: string } | null)?.from || '/'

  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [showPassword, setShowPassword] = useState(false)
  const [submitting, setSubmitting] = useState(false)
  const [errorMsg, setErrorMsg] = useState<string | null>(null)
  const [branding, setBranding] = useState<PublicBranding>({
    institution_name: 'Kenya School of Government',
    campus_name: 'Embu Campus',
    department_name: 'ICT Department',
    institution_logo_url: null,
    qr_verification_enabled: true,
  })

  useEffect(() => {
    if (!loading && user && profile?.is_active) {
      navigate(from, { replace: true })
    }
  }, [loading, user, profile, navigate, from])

  // Warm the authenticated shell & dashboard chunks while staff enter credentials so sign-in feels instant
  useEffect(() => {
    const timer = window.setTimeout(() => {
      void import('@/components/layout/AppLayout')
      void import('@/pages/DashboardPage')
    }, 350)
    return () => window.clearTimeout(timer)
  }, [])

  useEffect(() => {
    let cancelled = false
    const loadBranding = async () => {
      try {
        const res = await fetch('/api/branding', { headers: { Accept: 'application/json' } })
        if (res.ok && (res.headers.get('content-type') || '').includes('application/json')) {
          const data = (await res.json()) as Partial<PublicBranding>
          if (!cancelled && data) {
            setBranding((prev) => ({ ...prev, ...data }))
            return
          }
        }
      } catch {
        // Fallback to direct RPC in local Vite dev
      }
      if (!isSupabaseConfigured || cancelled) return
      void supabase.rpc('get_public_branding').then(
        ({ data }) => {
          if (!cancelled && data && typeof data === 'object') {
            setBranding((prev) => ({ ...prev, ...(data as Partial<PublicBranding>) }))
          }
        },
        () => {}
      )
    }
    void loadBranding()
    return () => {
      cancelled = true
    }
  }, [])

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault()
    setErrorMsg(null)
    setSubmitting(true)
    try {
      const { error } = await signIn(email, password)
      if (error) {
        setErrorMsg(error)
      } else {
        navigate(from, { replace: true })
      }
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <div className="flex min-h-screen bg-cream-50">
      {/* Left Institutional Panel */}
      <div className="relative hidden w-1/2 flex-col justify-between overflow-hidden bg-ksg-green-900 p-12 text-white lg:flex">
        <div
          className="pointer-events-none absolute inset-0 opacity-15"
          style={{
            backgroundImage:
              'radial-gradient(circle at 20% 20%, #d4a62f 0%, transparent 45%), radial-gradient(circle at 80% 80%, #52a97e 0%, transparent 45%)',
          }}
        />
        <div className="relative z-10 flex items-center gap-4">
          {branding.institution_logo_url ? (
            <img
              src={branding.institution_logo_url}
              alt={branding.institution_name}
              className="h-14 w-14 rounded-full border-2 border-ksg-gold-400 bg-white object-contain p-1"
            />
          ) : (
            <KsgCrest className="h-14 w-14" />
          )}
          <div>
            <p className="text-xs font-semibold tracking-widest text-ksg-gold-300 uppercase">
              Republic of Kenya
            </p>
            <h1 className="text-xl font-bold text-white">{branding.institution_name}</h1>
            <p className="text-sm text-ksg-green-200">
              {branding.campus_name} — {branding.department_name}
            </p>
          </div>
        </div>

        <div className="relative z-10 max-w-lg">
          <div className="inline-flex items-center gap-2 rounded-full border border-ksg-gold-400/40 bg-ksg-gold-500/15 px-3.5 py-1.5 text-xs font-semibold text-ksg-gold-200">
            <ShieldCheck className="h-4 w-4" />
            Authorized ICT Personnel Only
          </div>
          <h2 className="mt-5 text-4xl font-extrabold leading-tight tracking-tight text-white">
            ICT Certificate Generation & Management System
          </h2>
          <p className="mt-4 text-base leading-relaxed text-ksg-green-100/90">
            Design institutional certificate templates, automate individual and bulk PDF certificate
            issuance with unique serial numbers and QR verification codes, and maintain a secure
            permanent digital register for KSG Embu Campus.
          </p>

          <div className="mt-8 grid grid-cols-2 gap-4">
            <div className="rounded-2xl border border-white/10 bg-white/5 p-4 backdrop-blur-xs">
              <p className="text-xs font-semibold text-ksg-gold-300 uppercase">Visual Designer</p>
              <p className="mt-1 text-sm text-ksg-green-100">
                Drag-and-drop templates with live placeholders, logos, and authorized signatures.
              </p>
            </div>
            <div className="rounded-2xl border border-white/10 bg-white/5 p-4 backdrop-blur-xs">
              <p className="text-xs font-semibold text-ksg-gold-300 uppercase">Bulk Automation</p>
              <p className="mt-1 text-sm text-ksg-green-100">
                Excel/CSV upload, duplicate protection, individual PDFs, ZIP archive & QR codes.
              </p>
            </div>
          </div>
        </div>

        <div className="relative z-10 flex items-center justify-between border-t border-white/10 pt-6 text-xs text-ksg-green-200">
          <span>© {new Date().getFullYear()} {branding.institution_name} — {branding.campus_name}</span>
          <Link
            to="/verify"
            className="inline-flex items-center gap-1.5 font-semibold text-ksg-gold-200 hover:text-white"
          >
            Public Certificate Verification
            <ArrowRight className="h-3.5 w-3.5" />
          </Link>
        </div>
      </div>

      {/* Right Login Panel */}
      <div className="flex flex-1 flex-col items-center justify-center p-6 sm:p-10">
        <div className="w-full max-w-md">
          {/* Mobile Brand */}
          <div className="mb-8 flex flex-col items-center text-center lg:hidden">
            {branding.institution_logo_url ? (
              <img
                src={branding.institution_logo_url}
                alt={branding.institution_name}
                className="h-14 w-14 rounded-full border-2 border-ksg-gold-400 bg-white object-contain p-1"
              />
            ) : (
              <KsgCrest className="h-14 w-14" />
            )}
            <h1 className="mt-3 text-lg font-bold text-ksg-green-950">{branding.institution_name}</h1>
            <p className="text-xs font-medium text-ksg-green-700">
              {branding.campus_name} • {branding.department_name}
            </p>
          </div>

          <div className="rounded-2xl border border-cream-200 bg-white p-8 shadow-xl shadow-ksg-green-950/5">
            <div className="mb-6">
              <span className="inline-flex items-center gap-1.5 rounded-full bg-ksg-green-50 px-3 py-1 text-xs font-semibold text-ksg-green-800">
                <Lock className="h-3.5 w-3.5" />
                ICT Department Access
              </span>
              <h2 className="mt-3 text-2xl font-bold text-slate-900">Sign in to your account</h2>
              <p className="mt-1 text-sm text-slate-600">
                Enter your KSG Embu Campus ICT staff credentials to continue.
              </p>
            </div>

            {!isSupabaseConfigured ? (
              <div className="mb-6 rounded-xl border border-ksg-gold-300 bg-ksg-gold-50 p-4 text-xs text-ksg-gold-900">
                <div className="flex items-start gap-2.5">
                  <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-ksg-gold-700" />
                  <div>
                    <p className="font-bold">Supabase Project Not Connected</p>
                    <p className="mt-1 leading-relaxed">
                      Copy <code className="rounded bg-white px-1 py-0.5">.env.example</code> to{' '}
                      <code className="rounded bg-white px-1 py-0.5">.env</code>, configure{' '}
                      <code className="rounded bg-white px-1 py-0.5">VITE_SUPABASE_URL</code> and{' '}
                      <code className="rounded bg-white px-1 py-0.5">VITE_SUPABASE_PUBLISHABLE_KEY</code>,
                      and run the SQL migrations in <code className="rounded bg-white px-1 py-0.5">supabase/migrations/</code>.
                    </p>
                  </div>
                </div>
              </div>
            ) : null}

            {errorMsg ? (
              <div className="mb-5 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
                {errorMsg}
              </div>
            ) : null}

            <form onSubmit={handleSubmit} className="space-y-4">
              <div>
                <label htmlFor="email" className="mb-1.5 block text-sm font-semibold text-slate-700">
                  ICT Staff Email
                </label>
                <div className="relative">
                  <Mail className="pointer-events-none absolute top-1/2 left-3.5 h-4 w-4 -translate-y-1/2 text-slate-400" />
                  <input
                    id="email"
                    type="email"
                    required
                    autoComplete="email"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="ksgictembu@gmail.com"
                    className="w-full rounded-xl border border-slate-200 bg-slate-50/50 py-2.5 pr-4 pl-10 text-sm text-slate-900 outline-none transition focus:border-ksg-green-700 focus:bg-white focus:ring-3 focus:ring-ksg-green-100"
                  />
                </div>
              </div>

              <div>
                <div className="mb-1.5 flex items-center justify-between">
                  <label htmlFor="password" className="block text-sm font-semibold text-slate-700">
                    Password
                  </label>
                  <Link
                    to="/forgot-password"
                    className="text-xs font-semibold text-ksg-green-700 hover:text-ksg-green-900 hover:underline"
                  >
                    Forgot password?
                  </Link>
                </div>
                <div className="relative">
                  <Lock className="pointer-events-none absolute top-1/2 left-3.5 h-4 w-4 -translate-y-1/2 text-slate-400" />
                  <input
                    id="password"
                    type={showPassword ? 'text' : 'password'}
                    required
                    autoComplete="current-password"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="••••••••••••"
                    className="w-full rounded-xl border border-slate-200 bg-slate-50/50 py-2.5 pr-11 pl-10 text-sm text-slate-900 outline-none transition focus:border-ksg-green-700 focus:bg-white focus:ring-3 focus:ring-ksg-green-100"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword((v) => !v)}
                    className="absolute top-1/2 right-3 -translate-y-1/2 rounded-md p-1 text-slate-400 hover:text-slate-700"
                    aria-label={showPassword ? 'Hide password' : 'Show password'}
                  >
                    {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                  </button>
                </div>
              </div>

              <button
                type="submit"
                disabled={submitting || !isSupabaseConfigured}
                className="mt-2 flex w-full items-center justify-center gap-2 rounded-xl bg-ksg-green-800 px-4 py-3 text-sm font-semibold text-white shadow-sm transition hover:bg-ksg-green-900 disabled:cursor-not-allowed disabled:opacity-55"
              >
                {submitting ? (
                  <>
                    <span className="h-4 w-4 animate-spin rounded-full border-2 border-white/30 border-t-white" />
                    Verifying Credentials...
                  </>
                ) : (
                  'Sign In to ICT Portal'
                )}
              </button>
            </form>

            <div className="mt-6 border-t border-slate-100 pt-5 text-center">
              <Link
                to="/verify"
                className="inline-flex items-center gap-1.5 text-xs font-semibold text-ksg-green-800 hover:text-ksg-green-950 hover:underline"
              >
                <ShieldCheck className="h-4 w-4 text-ksg-gold-600" />
                Verify a KSG Certificate Authenticity (Public)
              </Link>
            </div>
          </div>

          <p className="mt-6 text-center text-xs text-slate-500">
            Internal institutional system for KSG Embu Campus ICT Staff only. Accounts are provisioned by the ICT Administrator.
          </p>
        </div>
      </div>
    </div>
  )
}
