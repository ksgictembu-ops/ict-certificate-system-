import { useState, type FormEvent } from 'react'
import { Save, KeyRound, ShieldCheck } from 'lucide-react'
import { useAuth } from '@/contexts/AuthContext'
import { useToast } from '@/contexts/ToastContext'
import { supabase } from '@/lib/supabase'
import { formatDateTime, logActivity } from '@/lib/utils'
import { PageHeader } from '@/components/ui/SharedUI'

export function ProfilePage() {
  const { profile, isAdmin, refreshProfile } = useAuth()
  const toast = useToast()

  const [fullName, setFullName] = useState(profile?.full_name || '')
  const [staffNumber, setStaffNumber] = useState(profile?.staff_number || '')
  const [jobTitle, setJobTitle] = useState(profile?.job_title || '')
  const [phone, setPhone] = useState(profile?.phone || '')
  const [savingProfile, setSavingProfile] = useState(false)

  const [newPassword, setNewPassword] = useState('')
  const [confirmPassword, setConfirmPassword] = useState('')
  const [savingPassword, setSavingPassword] = useState(false)

  const handleSaveProfile = async (e: FormEvent) => {
    e.preventDefault()
    if (!profile) return
    setSavingProfile(true)
    try {
      const { error } = await supabase
        .from('profiles')
        .update({
          full_name: fullName.trim(),
          staff_number: staffNumber.trim() || null,
          job_title: jobTitle.trim() || null,
          phone: phone.trim() || null,
        })
        .eq('id', profile.id)

      if (error) throw error

      await refreshProfile()
      await logActivity({
        profile,
        action: 'user.profile_updated',
        entityType: 'user',
        entityId: profile.id,
        description: `${fullName.trim()} updated their ICT staff profile`,
      })
      toast.success('Profile updated', 'Your staff profile details have been saved.')
    } catch (err) {
      toast.error('Update failed', err instanceof Error ? err.message : 'Unable to save profile.')
    } finally {
      setSavingProfile(false)
    }
  }

  const handleChangePassword = async (e: FormEvent) => {
    e.preventDefault()
    if (newPassword.length < 8) {
      toast.warning('Weak password', 'Password must be at least 8 characters long.')
      return
    }
    if (newPassword !== confirmPassword) {
      toast.warning('Mismatch', 'New password and confirmation do not match.')
      return
    }
    setSavingPassword(true)
    try {
      const { error } = await supabase.auth.updateUser({ password: newPassword })
      if (error) throw error
      setNewPassword('')
      setConfirmPassword('')
      await logActivity({
        profile,
        action: 'user.password_changed',
        entityType: 'auth',
        entityId: profile?.id,
        description: `${profile?.full_name} updated their account password`,
      })
      toast.success('Password changed', 'Your account password has been updated securely.')
    } catch (err) {
      toast.error('Password change failed', err instanceof Error ? err.message : 'Unable to update password.')
    } finally {
      setSavingPassword(false)
    }
  }

  return (
    <div className="mx-auto max-w-4xl">
      <PageHeader
        title="My ICT Profile"
        subtitle="Manage your personal ICT staff details and account password."
      />

      <div className="grid gap-6 lg:grid-cols-3">
        {/* Summary Card */}
        <div className="rounded-2xl border border-cream-200 bg-white p-6 shadow-xs">
          <div className="flex flex-col items-center text-center">
            <div className="flex h-20 w-20 items-center justify-center rounded-full bg-ksg-green-800 text-2xl font-bold text-ksg-gold-200 ring-4 ring-ksg-green-50">
              {profile?.full_name
                ?.split(' ')
                .slice(0, 2)
                .map((p) => p[0])
                .join('')
                .toUpperCase() || 'IC'}
            </div>
            <h2 className="mt-4 text-lg font-bold text-slate-900">{profile?.full_name}</h2>
            <p className="text-sm text-slate-500">{profile?.email}</p>
            <span className="mt-3 inline-flex items-center gap-1.5 rounded-full border border-ksg-green-200 bg-ksg-green-50 px-3 py-1 text-xs font-semibold text-ksg-green-800">
              <ShieldCheck className="h-3.5 w-3.5" />
              {isAdmin ? 'ICT Administrator' : 'ICT Staff'}
            </span>
          </div>

          <dl className="mt-6 space-y-3 border-t border-slate-100 pt-5 text-xs">
            <div className="flex justify-between">
              <dt className="text-slate-500">Staff Number</dt>
              <dd className="font-semibold text-slate-800">{profile?.staff_number || '—'}</dd>
            </div>
            <div className="flex justify-between">
              <dt className="text-slate-500">Account Status</dt>
              <dd className="font-semibold text-ksg-green-700">
                {profile?.is_active ? 'Active' : 'Inactive'}
              </dd>
            </div>
            <div className="flex justify-between">
              <dt className="text-slate-500">Last Login</dt>
              <dd className="font-medium text-slate-700">{formatDateTime(profile?.last_login_at)}</dd>
            </div>
          </dl>
        </div>

        {/* Forms */}
        <div className="space-y-6 lg:col-span-2">
          <form
            onSubmit={handleSaveProfile}
            className="rounded-2xl border border-cream-200 bg-white p-6 shadow-xs"
          >
            <h3 className="text-base font-bold text-slate-900">Staff Information</h3>
            <p className="mt-1 text-xs text-slate-500">
              Role and email changes can only be performed by an ICT Administrator.
            </p>

            <div className="mt-5 grid gap-4 sm:grid-cols-2">
              <div className="sm:col-span-2">
                <label className="mb-1.5 block text-xs font-semibold text-slate-700">Full Name</label>
                <input
                  type="text"
                  required
                  value={fullName}
                  onChange={(e) => setFullName(e.target.value)}
                  className="w-full rounded-xl border border-slate-200 px-3.5 py-2 text-sm outline-none focus:border-ksg-green-700 focus:ring-3 focus:ring-ksg-green-100"
                />
              </div>

              <div>
                <label className="mb-1.5 block text-xs font-semibold text-slate-700">Staff Number</label>
                <input
                  type="text"
                  value={staffNumber}
                  onChange={(e) => setStaffNumber(e.target.value)}
                  placeholder="KSG/ICT/001"
                  className="w-full rounded-xl border border-slate-200 px-3.5 py-2 text-sm outline-none focus:border-ksg-green-700 focus:ring-3 focus:ring-ksg-green-100"
                />
              </div>

              <div>
                <label className="mb-1.5 block text-xs font-semibold text-slate-700">Job Title</label>
                <input
                  type="text"
                  value={jobTitle}
                  onChange={(e) => setJobTitle(e.target.value)}
                  placeholder="Senior ICT Officer"
                  className="w-full rounded-xl border border-slate-200 px-3.5 py-2 text-sm outline-none focus:border-ksg-green-700 focus:ring-3 focus:ring-ksg-green-100"
                />
              </div>

              <div className="sm:col-span-2">
                <label className="mb-1.5 block text-xs font-semibold text-slate-700">Phone Number</label>
                <input
                  type="tel"
                  value={phone}
                  onChange={(e) => setPhone(e.target.value)}
                  placeholder="+254 700 000 000"
                  className="w-full rounded-xl border border-slate-200 px-3.5 py-2 text-sm outline-none focus:border-ksg-green-700 focus:ring-3 focus:ring-ksg-green-100"
                />
              </div>
            </div>

            <div className="mt-5 flex justify-end">
              <button
                type="submit"
                disabled={savingProfile}
                className="inline-flex items-center gap-2 rounded-xl bg-ksg-green-800 px-4 py-2 text-sm font-semibold text-white hover:bg-ksg-green-900 disabled:opacity-50"
              >
                <Save className="h-4 w-4" />
                {savingProfile ? 'Saving...' : 'Save Changes'}
              </button>
            </div>
          </form>

          <form
            onSubmit={handleChangePassword}
            className="rounded-2xl border border-cream-200 bg-white p-6 shadow-xs"
          >
            <h3 className="text-base font-bold text-slate-900">Change Password</h3>
            <p className="mt-1 text-xs text-slate-500">Use a strong password of at least 8 characters.</p>

            <div className="mt-5 grid gap-4 sm:grid-cols-2">
              <div>
                <label className="mb-1.5 block text-xs font-semibold text-slate-700">New Password</label>
                <input
                  type="password"
                  required
                  minLength={8}
                  value={newPassword}
                  onChange={(e) => setNewPassword(e.target.value)}
                  className="w-full rounded-xl border border-slate-200 px-3.5 py-2 text-sm outline-none focus:border-ksg-green-700 focus:ring-3 focus:ring-ksg-green-100"
                />
              </div>
              <div>
                <label className="mb-1.5 block text-xs font-semibold text-slate-700">Confirm Password</label>
                <input
                  type="password"
                  required
                  minLength={8}
                  value={confirmPassword}
                  onChange={(e) => setConfirmPassword(e.target.value)}
                  className="w-full rounded-xl border border-slate-200 px-3.5 py-2 text-sm outline-none focus:border-ksg-green-700 focus:ring-3 focus:ring-ksg-green-100"
                />
              </div>
            </div>

            <div className="mt-5 flex justify-end">
              <button
                type="submit"
                disabled={savingPassword}
                className="inline-flex items-center gap-2 rounded-xl border border-ksg-green-800 bg-white px-4 py-2 text-sm font-semibold text-ksg-green-800 hover:bg-ksg-green-50 disabled:opacity-50"
              >
                <KeyRound className="h-4 w-4" />
                {savingPassword ? 'Updating...' : 'Update Password'}
              </button>
            </div>
          </form>
        </div>
      </div>
    </div>
  )
}
