import { useState, type FormEvent } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { Lock, CheckCircle2 } from 'lucide-react'
import { supabase } from '@/lib/supabase'
import { KsgCrest } from '@/components/ui/SharedUI'

export function ResetPasswordPage() {
  const navigate = useNavigate()
  const [password, setPassword] = useState('')
  const [confirmPassword, setConfirmPassword] = useState('')
  const [submitting, setSubmitting] = useState(false)
  const [done, setDone] = useState(false)
  const [errorMsg, setErrorMsg] = useState<string | null>(null)

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault()
    setErrorMsg(null)
    if (password.length < 8) {
      setErrorMsg('Password must be at least 8 characters long.')
      return
    }
    if (password !== confirmPassword) {
      setErrorMsg('Passwords do not match.')
      return
    }
    setSubmitting(true)
    try {
      const { error } = await supabase.auth.updateUser({ password })
      if (error) {
        setErrorMsg(error.message)
      } else {
        setDone(true)
        window.setTimeout(() => navigate('/login', { replace: true }), 2500)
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
            <h1 className="text-lg font-bold text-slate-900">Set New Password</h1>
          </div>
        </div>

        {done ? (
          <div className="space-y-3 text-center">
            <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-ksg-green-50 text-ksg-green-700">
              <CheckCircle2 className="h-6 w-6" />
            </div>
            <h2 className="text-base font-bold text-slate-900">Password updated</h2>
            <p className="text-sm text-slate-600">Redirecting you to the ICT sign-in page...</p>
            <Link to="/login" className="text-sm font-semibold text-ksg-green-800 hover:underline">
              Continue to Sign In
            </Link>
          </div>
        ) : (
          <form onSubmit={handleSubmit} className="space-y-4">
            {errorMsg ? (
              <div className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
                {errorMsg}
              </div>
            ) : null}

            <div>
              <label className="mb-1.5 block text-sm font-semibold text-slate-700">New Password</label>
              <div className="relative">
                <Lock className="pointer-events-none absolute top-1/2 left-3.5 h-4 w-4 -translate-y-1/2 text-slate-400" />
                <input
                  type="password"
                  required
                  minLength={8}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="Minimum 8 characters"
                  className="w-full rounded-xl border border-slate-200 bg-slate-50/50 py-2.5 pr-4 pl-10 text-sm outline-none focus:border-ksg-green-700 focus:bg-white focus:ring-3 focus:ring-ksg-green-100"
                />
              </div>
            </div>

            <div>
              <label className="mb-1.5 block text-sm font-semibold text-slate-700">Confirm Password</label>
              <div className="relative">
                <Lock className="pointer-events-none absolute top-1/2 left-3.5 h-4 w-4 -translate-y-1/2 text-slate-400" />
                <input
                  type="password"
                  required
                  minLength={8}
                  value={confirmPassword}
                  onChange={(e) => setConfirmPassword(e.target.value)}
                  placeholder="Re-enter password"
                  className="w-full rounded-xl border border-slate-200 bg-slate-50/50 py-2.5 pr-4 pl-10 text-sm outline-none focus:border-ksg-green-700 focus:bg-white focus:ring-3 focus:ring-ksg-green-100"
                />
              </div>
            </div>

            <button
              type="submit"
              disabled={submitting}
              className="w-full rounded-xl bg-ksg-green-800 px-4 py-2.5 text-sm font-semibold text-white hover:bg-ksg-green-900 disabled:opacity-50"
            >
              {submitting ? 'Updating Password...' : 'Update Password'}
            </button>
          </form>
        )}
      </div>
    </div>
  )
}
