import { useEffect, useState, type FormEvent } from 'react'
import { Link } from 'react-router-dom'
import QRCode from 'qrcode'
import {
  ShieldCheck,
  Search,
  ExternalLink,
  Copy,
  CheckCircle2,
  XCircle,
  ShieldAlert,
  QrCode,
} from 'lucide-react'
import { supabase, buildVerificationUrl } from '@/lib/supabase'
import { useAuth } from '@/contexts/AuthContext'
import { useToast } from '@/contexts/ToastContext'
import { formatDisplayDate } from '@/lib/utils'
import { PageHeader, StatusBadge } from '@/components/ui/SharedUI'
import type { PublicVerificationResult } from '@/types'

export function VerificationPortalPage() {
  const { settings } = useAuth()
  const toast = useToast()

  const [lookup, setLookup] = useState('')
  const [searching, setSearching] = useState(false)
  const [result, setResult] = useState<PublicVerificationResult | null>(null)
  const [qrUrl, setQrUrl] = useState('')
  const [recentCerts, setRecentCerts] = useState<
    Array<{ id: string; certificate_number: string; recipient_name: string; course_name: string; status: string }>
  >([])

  useEffect(() => {
    void supabase
      .from('certificates')
      .select('id, certificate_number, recipient_name, course_name, status')
      .order('created_at', { ascending: false })
      .limit(6)
      .then(({ data }) => {
        setRecentCerts((data || []) as typeof recentCerts)
      })
  }, [])

  const verifyCode = async (code: string) => {
    const clean = code.trim()
    if (!clean) return
    setLookup(clean)
    setSearching(true)
    try {
      const { data, error } = await supabase.rpc('verify_certificate', { p_lookup: clean })
      if (error) throw error
      const res = data as PublicVerificationResult
      setResult(res)
      if (res.found && res.certificate_number) {
        const publicLink = buildVerificationUrl(res.certificate_number, settings?.verification_base_url)
        const qr = await QRCode.toDataURL(publicLink, { width: 220, margin: 1 })
        setQrUrl(qr)
      } else {
        setQrUrl('')
      }
    } catch (err) {
      toast.error('Lookup failed', err instanceof Error ? err.message : 'Unable to verify.')
    } finally {
      setSearching(false)
    }
  }

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault()
    void verifyCode(lookup)
  }

  const copyLink = async (certNumber: string) => {
    const url = buildVerificationUrl(certNumber, settings?.verification_base_url)
    await navigator.clipboard.writeText(url)
    toast.success('Verification URL copied', url)
  }

  return (
    <div className="space-y-6">
      <PageHeader
        title="Certificate Verification"
        subtitle="Test QR verification links, inspect public certificate validity, and share read-only verification URLs."
        actions={
          <Link
            to="/verify"
            target="_blank"
            className="inline-flex items-center gap-2 rounded-xl border border-ksg-green-300 bg-white px-4 py-2 text-sm font-semibold text-ksg-green-900 hover:bg-ksg-green-50"
          >
            <ExternalLink className="h-4 w-4" />
            Open Public Verification Page
          </Link>
        }
      />

      <div className="grid gap-6 lg:grid-cols-12">
        <div className="space-y-6 lg:col-span-7">
          <form
            onSubmit={handleSubmit}
            className="rounded-2xl border border-cream-200 bg-white p-6 shadow-xs"
          >
            <div className="flex items-center gap-2">
              <ShieldCheck className="h-5 w-5 text-ksg-green-800" />
              <h2 className="text-base font-bold text-slate-900">Instant Certificate Lookup</h2>
            </div>
            <p className="mt-1 text-xs text-slate-600">
              Enter any certificate number or verification token to preview the exact public verification response.
            </p>
            <div className="mt-4 flex gap-2.5">
              <div className="relative flex-1">
                <Search className="pointer-events-none absolute top-1/2 left-3.5 h-4 w-4 -translate-y-1/2 text-slate-400" />
                <input
                  type="text"
                  required
                  value={lookup}
                  onChange={(e) => setLookup(e.target.value)}
                  placeholder="KSG-EMB-ICT-2026-00001"
                  className="w-full rounded-xl border border-slate-200 bg-slate-50/50 py-2.5 pr-4 pl-10 font-mono text-sm outline-none focus:border-ksg-green-700 focus:bg-white"
                />
              </div>
              <button
                type="submit"
                disabled={searching}
                className="rounded-xl bg-ksg-green-800 px-5 py-2.5 text-sm font-semibold text-white hover:bg-ksg-green-900 disabled:opacity-50"
              >
                {searching ? 'Checking...' : 'Check'}
              </button>
            </div>
          </form>

          {result ? (
            <div className="rounded-2xl border border-cream-200 bg-white p-6 shadow-xs">
              {!result.found ? (
                <div className="flex items-center gap-3 text-red-700">
                  <XCircle className="h-6 w-6 shrink-0" />
                  <div>
                    <p className="font-bold">Certificate Not Found</p>
                    <p className="text-xs text-slate-600">No record matches "{lookup}".</p>
                  </div>
                </div>
              ) : (
                <div className="flex flex-col gap-5 sm:flex-row sm:items-start">
                  <div className="flex-1 space-y-3">
                    <div className="flex items-center gap-2.5">
                      {result.is_valid ? (
                        <CheckCircle2 className="h-6 w-6 text-ksg-green-700" />
                      ) : (
                        <ShieldAlert className="h-6 w-6 text-red-600" />
                      )}
                      <div>
                        <p className="text-base font-bold text-slate-900">
                          {result.is_valid ? 'Valid & Active Certificate' : `Certificate ${result.status?.toUpperCase()}`}
                        </p>
                        <p className="font-mono text-xs text-ksg-green-800">{result.certificate_number}</p>
                      </div>
                    </div>

                    <dl className="space-y-1.5 text-xs">
                      <div className="flex justify-between border-b border-slate-100 py-1.5">
                        <dt className="text-slate-500">Recipient</dt>
                        <dd className="font-semibold text-slate-900">{result.recipient_name}</dd>
                      </div>
                      <div className="flex justify-between border-b border-slate-100 py-1.5">
                        <dt className="text-slate-500">Programme</dt>
                        <dd className="font-semibold text-slate-900 text-right">{result.course_name}</dd>
                      </div>
                      <div className="flex justify-between border-b border-slate-100 py-1.5">
                        <dt className="text-slate-500">Institution</dt>
                        <dd className="font-medium text-slate-800">{result.institution_name}</dd>
                      </div>
                      <div className="flex justify-between py-1.5">
                        <dt className="text-slate-500">Date Issued</dt>
                        <dd className="font-medium text-slate-800">{formatDisplayDate(result.issue_date)}</dd>
                      </div>
                    </dl>

                    {result.certificate_number ? (
                      <div className="flex flex-wrap gap-2 pt-2">
                        <button
                          type="button"
                          onClick={() => copyLink(result.certificate_number!)}
                          className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                        >
                          <Copy className="h-3.5 w-3.5" />
                          Copy Verification Link
                        </button>
                        <Link
                          to={`/verify/${encodeURIComponent(result.certificate_number)}`}
                          target="_blank"
                          className="inline-flex items-center gap-1.5 rounded-xl bg-ksg-green-800 px-3 py-1.5 text-xs font-semibold text-white hover:bg-ksg-green-900"
                        >
                          <ExternalLink className="h-3.5 w-3.5" />
                          View Public Page
                        </Link>
                      </div>
                    ) : null}
                  </div>

                  {qrUrl ? (
                    <div className="flex flex-col items-center rounded-xl border border-ksg-gold-300 bg-cream-50 p-3">
                      <img src={qrUrl} alt="QR Code" className="h-36 w-36 rounded bg-white p-1" />
                      <span className="mt-2 inline-flex items-center gap-1 text-[10px] font-bold text-ksg-green-900 uppercase">
                        <QrCode className="h-3 w-3" />
                        Scannable QR
                      </span>
                    </div>
                  ) : null}
                </div>
              )}
            </div>
          ) : null}
        </div>

        {/* Quick Check Recent Certificates */}
        <div className="rounded-2xl border border-cream-200 bg-white p-6 shadow-xs lg:col-span-5">
          <h3 className="text-sm font-bold text-slate-900">Quick Verify Recent Certificates</h3>
          <p className="mt-0.5 text-xs text-slate-500">Click any recent record to test its QR verification response.</p>
          <div className="mt-4 space-y-2.5">
            {recentCerts.length === 0 ? (
              <p className="py-8 text-center text-xs text-slate-500">No certificates issued yet.</p>
            ) : (
              recentCerts.map((c) => (
                <button
                  key={c.id}
                  type="button"
                  onClick={() => verifyCode(c.certificate_number)}
                  className="flex w-full items-center justify-between gap-2 rounded-xl border border-slate-100 bg-cream-50/50 p-3 text-left transition hover:border-ksg-green-300 hover:bg-ksg-green-50/40"
                >
                  <div className="min-w-0">
                    <p className="font-mono text-xs font-bold text-ksg-green-900">{c.certificate_number}</p>
                    <p className="truncate text-xs font-semibold text-slate-800">{c.recipient_name}</p>
                    <p className="truncate text-[11px] text-slate-500">{c.course_name}</p>
                  </div>
                  <StatusBadge status={c.status} />
                </button>
              ))
            )}
          </div>
        </div>
      </div>
    </div>
  )
}
