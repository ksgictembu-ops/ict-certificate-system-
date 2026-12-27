import { useState, type FormEvent } from 'react'
import { Link } from 'react-router-dom'
import { ArrowLeft, Mail, CheckCircle2 } from 'lucide-react'
import { supabase, isSupabaseConfigured } from '@/lib/supabase'
import { KsgCrest } from '@/components/ui/SharedUI'

export function ForgotPasswordPage() {
  const [email, setEmail] = useState('')
  const [submitting, setSubmitting] = useState(false)
  const [sent, setSent] = useState(false)
  const [errorMsg, setErrorMsg] = useState<string | null>(null)

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault()
    if (!isSupabaseConfigured) {
      setErrorMsg('Supabase is not configured yet.')
      return
    }
    setSubmitting(true)
    setErrorMsg(null)
    try {
      const { error } = await supabase.auth.resetPasswordForEmail(email.trim().toLowerCase(), {
        redirectTo: `${window.location.origin}/reset-password`,
      })
      if (error) {
        setErrorMsg(error.message)
      } else {
        setSent(true)
      }
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <div className="flex min-h-screen items-center justify-center bg-cream-50 p-6">
      <div className="w-full max-w-md rounded-2xl border border-cream-200 bg-white p-8 shadow-xl shadow-ksg-green-950/5">
        <div className="mb-6 flex items-center gap-3">
          <KsgCrest className="h-11 w-11 shrink-0" />
          <div>
            <p className="text-xs font-semibold text-ksg-green-700 uppercase">KSG Embu Campus • ICT</p>
            <h1 className="text-lg font-bold text-slate-900">Password Recovery</h1>
          </div>
        </div>

        {sent ? (
          <div className="space-y-4 text-center">
            <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-ksg-green-50 text-ksg-green-700">
              <CheckCircle2 className="h-6 w-6" />
            </div>
            <h2 className="text-lg font-bold text-slate-900">Recovery link sent</h2>
            <p className="text-sm text-slate-600">
              If an authorized ICT staff account exists for <strong>{email}</strong>, a password reset
              email has been dispatched. Follow the link in your email to set a new password.
            </p>
            <Link
              to="/login"
              className="mt-4 inline-flex items-center gap-2 rounded-xl bg-ksg-green-800 px-5 py-2.5 text-sm font-semibold text-white hover:bg-ksg-green-900"
            >
              <ArrowLeft className="h-4 w-4" />
              Return to Sign In
            </Link>
          </div>
        ) : (
          <form onSubmit={handleSubmit} className="space-y-4">
            <p className="text-sm text-slate-600">
              Enter your ICT staff email address and we will send you a secure password reset link.
            </p>

            {errorMsg ? (
              <div className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
                {errorMsg}
              </div>
            ) : null}

            <div>
              <label htmlFor="reset-email" className="mb-1.5 block text-sm font-semibold text-slate-700">
                Email Address
              </label>
              <div className="relative">
                <Mail className="pointer-events-none absolute top-1/2 left-3.5 h-4 w-4 -translate-y-1/2 text-slate-400" />
                <input
                  id="reset-email"
                  type="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="ksgictembu@gmail.com"
                  className="w-full rounded-xl border border-slate-200 bg-slate-50/50 py-2.5 pr-4 pl-10 text-sm outline-none focus:border-ksg-green-700 focus:bg-white focus:ring-3 focus:ring-ksg-green-100"
                />
              </div>
            </div>

            <button
              type="submit"
              disabled={submitting}
              className="flex w-full items-center justify-center rounded-xl bg-ksg-green-800 px-4 py-2.5 text-sm font-semibold text-white hover:bg-ksg-green-900 disabled:opacity-50"
            >
              {submitting ? 'Sending Reset Link...' : 'Send Password Reset Link'}
            </button>

            <div className="pt-2 text-center">
              <Link
                to="/login"
                className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-600 hover:text-ksg-green-800"
              >
                <ArrowLeft className="h-3.5 w-3.5" />
                Back to Sign In
              </Link>
            </div>
          </form>
        )}
      </div>
    </div>
  )
}
