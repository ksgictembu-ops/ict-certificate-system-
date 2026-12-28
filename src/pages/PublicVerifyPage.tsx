import { useEffect, useState, type FormEvent } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import {
  ShieldCheck,
  ShieldAlert,
  Search,
  CheckCircle2,
  XCircle,
  AlertTriangle,
  Building2,
  Calendar,
  Award,
  User,
  Lock,
} from 'lucide-react'
import { formatDateTime, formatDisplayDate } from '@/lib/dateFormat'
import { isValidCertificateLookup } from '@/lib/security'
import { KsgCrest } from '@/components/ui/SharedUI'
import type { PublicBranding, PublicVerificationResult } from '@/types'

async function fetchPublicBrandingEdgeFirst(): Promise<Partial<PublicBranding> | null> {
  // Primary path: Vercel Global CDN Edge-cached API (handles 1,000,000+ concurrent viewers with zero DB load)
  try {
    const res = await fetch('/api/branding', { headers: { Accept: 'application/json' } })
    const contentType = res.headers.get('content-type') || ''
    if (res.ok && contentType.includes('application/json')) {
      return (await res.json()) as Partial<PublicBranding>
    }
  } catch {
    // Fallback to direct Supabase RPC in local Vite dev
  }

  // Lazy-import Supabase ONLY in fallback mode so production /verify never downloads vendor-supabase
  const { supabase, isSupabaseConfigured } = await import('@/lib/supabase')
  if (!isSupabaseConfigured) return null
  const { data } = await supabase.rpc('get_public_branding')
  return data && typeof data === 'object' ? (data as Partial<PublicBranding>) : null
}

async function verifyCertificateEdgeFirst(code: string): Promise<PublicVerificationResult> {
  // Primary path: Vercel Global CDN Edge-cached endpoint (/api/verify) with request collapsing
  try {
    const res = await fetch(`/api/verify?code=${encodeURIComponent(code)}`, {
      headers: { Accept: 'application/json' },
    })
    const contentType = res.headers.get('content-type') || ''
    if (contentType.includes('application/json')) {
      const json = (await res.json()) as PublicVerificationResult & { error?: string }
      if (res.status === 429) {
        throw new Error('Too many verification requests from this network. Please wait a moment and try again.')
      }
      if (res.ok || res.status === 400) {
        return json
      }
    }
  } catch (err) {
    if (err instanceof Error && err.message.includes('Too many verification requests')) {
      throw err
    }
    // Fallback to direct Supabase RPC in local Vite dev
  }

  const { supabase, isSupabaseConfigured } = await import('@/lib/supabase')
  if (!isSupabaseConfigured) {
    throw new Error('Verification service is not configured yet.')
  }
  const { data, error } = await supabase.rpc('verify_certificate', { p_lookup: code })
  if (error) throw error
  return data as PublicVerificationResult
}

export function PublicVerifyPage() {
  const { code } = useParams<{ code?: string }>()
  const navigate = useNavigate()

  const [lookupInput, setLookupInput] = useState(code ? decodeURIComponent(code) : '')
  const [searching, setSearching] = useState(false)
  const [result, setResult] = useState<PublicVerificationResult | null>(null)
  const [errorMsg, setErrorMsg] = useState<string | null>(null)
  const [branding, setBranding] = useState<PublicBranding>({
    institution_name: 'Kenya School of Government',
    campus_name: 'Embu Campus',
    department_name: 'ICT Department',
    institution_logo_url: null,
    qr_verification_enabled: true,
  })

  useEffect(() => {
    void fetchPublicBrandingEdgeFirst().then((data) => {
      if (data) setBranding((prev) => ({ ...prev, ...data }))
    })
  }, [])

  const runVerification = async (query: string) => {
    const clean = query.trim()
    if (!clean) return
    if (!isValidCertificateLookup(clean)) {
      setErrorMsg('Please enter a valid certificate number (letters, numbers, hyphens, or slashes).')
      setResult(null)
      return
    }
    setSearching(true)
    setErrorMsg(null)
    try {
      const verified = await verifyCertificateEdgeFirst(clean)
      setResult(verified)
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to verify certificate at this time.')
      setResult(null)
    } finally {
      setSearching(false)
    }
  }

  useEffect(() => {
    if (code) {
      const decoded = decodeURIComponent(code)
      setLookupInput(decoded)
      void runVerification(decoded)
    }
  }, [code])

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault()
    const clean = lookupInput.trim()
    if (!clean) return
    navigate(`/verify/${encodeURIComponent(clean)}`)
    void runVerification(clean)
  }

  return (
    <div className="min-h-screen bg-cream-50">
      <header className="border-b-4 border-ksg-gold-500 bg-ksg-green-900 text-white">
        <div className="mx-auto flex max-w-4xl items-center justify-between px-4 py-5 sm:px-6">
          <div className="flex items-center gap-3.5">
            {branding.institution_logo_url ? (
              <img
                src={branding.institution_logo_url}
                alt={branding.institution_name}
                className="h-12 w-12 rounded-full border-2 border-ksg-gold-400 bg-white object-contain p-0.5"
              />
            ) : (
              <KsgCrest className="h-12 w-12 shrink-0" />
            )}
            <div>
              <p className="text-[11px] font-semibold tracking-widest text-ksg-gold-300 uppercase">
                Official Public Certificate Verification
              </p>
              <h1 className="text-lg font-bold tracking-tight sm:text-xl">
                {branding.institution_name}
              </h1>
              <p className="text-xs text-ksg-green-200">
                {branding.campus_name} — {branding.department_name}
              </p>
            </div>
          </div>

          <Link
            to="/login"
            className="hidden rounded-xl border border-white/20 bg-white/10 px-3.5 py-2 text-xs font-semibold text-white hover:bg-white/20 sm:inline-flex"
          >
            ICT Staff Login
          </Link>
        </div>
      </header>

      <main className="mx-auto max-w-3xl px-4 py-10 sm:px-6">
        <div className="rounded-2xl border border-cream-200 bg-white p-6 shadow-md">
          <div className="flex items-center gap-2.5">
            <ShieldCheck className="h-5 w-5 text-ksg-green-800" />
            <h2 className="text-base font-bold text-slate-900">Verify Certificate Authenticity</h2>
          </div>
          <p className="mt-1 text-xs text-slate-600">
            Scan the QR code printed on a KSG Embu Campus ICT certificate or enter its unique
            certificate number below to verify cryptographic validity. No login is required.
          </p>

          <form onSubmit={handleSubmit} className="mt-4 flex flex-col gap-2.5 sm:flex-row">
            <div className="relative flex-1">
              <Search className="pointer-events-none absolute top-1/2 left-3.5 h-4 w-4 -translate-y-1/2 text-slate-400" />
              <input
                type="text"
                required
                maxLength={80}
                value={lookupInput}
                onChange={(e) => setLookupInput(e.target.value)}
                placeholder="Enter Certificate Number (e.g., KSG-EMB-ICT-2026-00001)"
                className="w-full rounded-xl border border-slate-200 bg-slate-50/50 py-2.5 pr-4 pl-10 font-mono text-sm outline-none focus:border-ksg-green-700 focus:bg-white focus:ring-3 focus:ring-ksg-green-100"
              />
            </div>
            <button
              type="submit"
              disabled={searching}
              className="rounded-xl bg-ksg-green-800 px-6 py-2.5 text-sm font-semibold text-white shadow-xs hover:bg-ksg-green-900 disabled:opacity-50"
            >
              {searching ? 'Verifying...' : 'Verify'}
            </button>
          </form>
        </div>

        {errorMsg ? (
          <div className="mt-6 rounded-2xl border border-red-200 bg-red-50 p-5 text-sm text-red-700">
            {errorMsg}
          </div>
        ) : null}

        {result ? (
          <div className="mt-6 overflow-hidden rounded-2xl border border-cream-200 bg-white shadow-lg">
            {!result.found ? (
              <div className="p-8 text-center">
                <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-full bg-red-50 text-red-600">
                  <XCircle className="h-8 w-8" />
                </div>
                <h3 className="mt-4 text-xl font-bold text-slate-900">Certificate Record Not Found</h3>
                <p className="mx-auto mt-2 max-w-md text-sm text-slate-600">
                  No certificate matching <strong className="font-mono">{lookupInput}</strong> exists
                  in the KSG Embu Campus ICT certificate register.
                </p>
              </div>
            ) : (
              <>
                {result.status === 'tampered' || result.integrity_verified === false ? (
                  <div className="flex items-center gap-4 border-b border-red-300 bg-red-100 px-6 py-5">
                    <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-full bg-red-700 text-white shadow-xs">
                      <ShieldAlert className="h-7 w-7" />
                    </div>
                    <div>
                      <span className="inline-block rounded-full bg-red-700 px-2.5 py-0.5 text-[10px] font-bold tracking-wider text-white uppercase">
                        Integrity Check Failed
                      </span>
                      <h3 className="mt-1 text-lg font-extrabold text-red-950">
                        Tampering Detected — Certificate Invalid
                      </h3>
                      <p className="text-xs text-red-900">
                        This record failed cryptographic SHA-256 verification and cannot be trusted.
                        Please contact KSG Embu Campus ICT Department immediately.
                      </p>
                    </div>
                  </div>
                ) : result.status === 'active' ? (
                  <div className="flex items-center justify-between gap-4 border-b border-ksg-green-200 bg-ksg-green-50 px-6 py-5">
                    <div className="flex items-center gap-4">
                      <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-full bg-ksg-green-800 text-ksg-gold-300 shadow-xs">
                        <CheckCircle2 className="h-7 w-7" />
                      </div>
                      <div>
                        <span className="inline-block rounded-full bg-ksg-green-800 px-2.5 py-0.5 text-[10px] font-bold tracking-wider text-white uppercase">
                          Verified Authentic
                        </span>
                        <h3 className="mt-1 text-lg font-extrabold text-ksg-green-950">
                          Valid Institutional Certificate
                        </h3>
                        <p className="text-xs text-ksg-green-800">
                          Genuine and active in the official KSG Embu Campus ICT register.
                        </p>
                      </div>
                    </div>
                    {result.integrity_fingerprint ? (
                      <div className="hidden items-center gap-1.5 rounded-xl border border-ksg-green-200 bg-white px-3 py-1.5 text-[10px] font-semibold text-ksg-green-900 sm:flex">
                        <Lock className="h-3.5 w-3.5 text-ksg-gold-600" />
                        <span>SHA-256: {result.integrity_fingerprint.toUpperCase()}</span>
                      </div>
                    ) : null}
                  </div>
                ) : result.status === 'revoked' ? (
                  <div className="flex items-center gap-4 border-b border-red-200 bg-red-50 px-6 py-5">
                    <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-full bg-red-600 text-white shadow-xs">
                      <ShieldAlert className="h-7 w-7" />
                    </div>
                    <div>
                      <span className="inline-block rounded-full bg-red-600 px-2.5 py-0.5 text-[10px] font-bold tracking-wider text-white uppercase">
                        Revoked Certificate
                      </span>
                      <h3 className="mt-1 text-lg font-extrabold text-red-950">
                        This Certificate Has Been Revoked
                      </h3>
                      <p className="text-xs text-red-800">
                        Revoked on {formatDateTime(result.revoked_at)}
                        {result.revocation_reason ? ` — ${result.revocation_reason}` : ''}. This
                        document is no longer valid.
                      </p>
                    </div>
                  </div>
                ) : (
                  <div className="flex items-center gap-4 border-b border-amber-200 bg-amber-50 px-6 py-5">
                    <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-full bg-amber-600 text-white shadow-xs">
                      <AlertTriangle className="h-7 w-7" />
                    </div>
                    <div>
                      <span className="inline-block rounded-full bg-amber-600 px-2.5 py-0.5 text-[10px] font-bold tracking-wider text-white uppercase">
                        Superseded / Reissued
                      </span>
                      <h3 className="mt-1 text-lg font-extrabold text-amber-950">
                        This Certificate Was Reissued
                      </h3>
                      <p className="text-xs text-amber-900">
                        A newer replacement certificate has been issued by KSG Embu Campus ICT Department.
                      </p>
                    </div>
                  </div>
                )}

                <div className="grid gap-4 p-6 sm:grid-cols-2">
                  <div className="rounded-xl border border-slate-100 bg-cream-50/70 p-4">
                    <div className="flex items-center gap-2 text-xs font-semibold text-slate-500">
                      <Award className="h-4 w-4 text-ksg-gold-600" />
                      Certificate Number
                    </div>
                    <p className="mt-1.5 font-mono text-base font-bold text-ksg-green-950">
                      {result.certificate_number}
                    </p>
                  </div>

                  <div className="rounded-xl border border-slate-100 bg-cream-50/70 p-4">
                    <div className="flex items-center gap-2 text-xs font-semibold text-slate-500">
                      <User className="h-4 w-4 text-ksg-green-700" />
                      Recipient Name
                    </div>
                    <p className="mt-1.5 text-base font-bold text-slate-900">{result.recipient_name}</p>
                  </div>

                  <div className="rounded-xl border border-slate-100 bg-cream-50/70 p-4 sm:col-span-2">
                    <div className="flex items-center gap-2 text-xs font-semibold text-slate-500">
                      <Award className="h-4 w-4 text-ksg-green-700" />
                      Course / Training Programme
                    </div>
                    <p className="mt-1.5 text-base font-bold text-slate-900">{result.course_name}</p>
                    {result.certificate_title ? (
                      <p className="mt-0.5 text-xs font-medium text-ksg-green-800">
                        {result.certificate_title}
                      </p>
                    ) : null}
                  </div>

                  <div className="rounded-xl border border-slate-100 bg-cream-50/70 p-4">
                    <div className="flex items-center gap-2 text-xs font-semibold text-slate-500">
                      <Building2 className="h-4 w-4 text-ksg-green-700" />
                      Issuing Institution
                    </div>
                    <p className="mt-1.5 text-sm font-bold text-slate-900">{result.institution_name}</p>
                    <p className="text-xs text-slate-600">
                      {result.campus_name} — {result.department_name}
                    </p>
                  </div>

                  <div className="rounded-xl border border-slate-100 bg-cream-50/70 p-4">
                    <div className="flex items-center gap-2 text-xs font-semibold text-slate-500">
                      <Calendar className="h-4 w-4 text-ksg-gold-600" />
                      Date Issued
                    </div>
                    <p className="mt-1.5 text-sm font-bold text-slate-900">
                      {formatDisplayDate(result.issue_date)}
                    </p>
                    {result.training_start_date && result.training_end_date ? (
                      <p className="text-xs text-slate-600">
                        Training: {formatDisplayDate(result.training_start_date)} –{' '}
                        {formatDisplayDate(result.training_end_date)}
                      </p>
                    ) : null}
                  </div>
                </div>
              </>
            )}
          </div>
        ) : null}

        <p className="mt-8 text-center text-xs text-slate-500">
          Verified via edge-cached cryptographic lookup against the official{' '}
          {branding.institution_name} ({branding.campus_name}) ICT Certificate Register.
        </p>
      </main>
    </div>
  )
}
