import { useCallback, useEffect, useState, type FormEvent } from 'react'
import {
  UserPlus,
  Edit3,
  Power,
  KeyRound,
  ShieldCheck,
  UserCheck,
  Search,
  X,
} from 'lucide-react'
import { supabase } from '@/lib/supabase'
import { useAuth } from '@/contexts/AuthContext'
import { useToast } from '@/contexts/ToastContext'
import { formatDateTime, logActivity } from '@/lib/utils'
import { ConfirmDialog } from '@/components/ui/ConfirmDialog'
import { LoadingSpinner, PageHeader } from '@/components/ui/SharedUI'
import type { Profile, UserRole } from '@/types'

export function UsersPage() {
  const { profile: currentProfile } = useAuth()
  const toast = useToast()

  const [users, setUsers] = useState<Profile[]>([])
  const [loading, setLoading] = useState(true)
  const [search, setSearch] = useState('')

  const [modalOpen, setModalOpen] = useState(false)
  const [editing, setEditing] = useState<Profile | null>(null)
  const [form, setForm] = useState({
    full_name: '',
    email: '',
    password: '',
    role: 'ict_staff' as UserRole,
    staff_number: '',
    job_title: 'ICT Officer',
    phone: '',
  })
  const [saving, setSaving] = useState(false)

  const [toggleTarget, setToggleTarget] = useState<Profile | null>(null)
  const [toggling, setToggling] = useState(false)

  const loadUsers = useCallback(async () => {
    setLoading(true)
    try {
      const { data, error } = await supabase
        .from('profiles')
        .select('*')
        .order('role', { ascending: true })
        .order('full_name', { ascending: true })
      if (error) throw error
      setUsers((data || []) as Profile[])
    } catch (err) {
      toast.error('Failed to load ICT accounts', err instanceof Error ? err.message : 'Database error')
    } finally {
      setLoading(false)
    }
  }, [toast])

  useEffect(() => {
    void loadUsers()
  }, [loadUsers])

  const openCreateModal = () => {
    setEditing(null)
    setForm({
      full_name: '',
      email: '',
      password: '',
      role: 'ict_staff',
      staff_number: '',
      job_title: 'ICT Officer',
      phone: '',
    })
    setModalOpen(true)
  }

  const openEditModal = (u: Profile) => {
    setEditing(u)
    setForm({
      full_name: u.full_name,
      email: u.email,
      password: '',
      role: u.role,
      staff_number: u.staff_number || '',
      job_title: u.job_title || '',
      phone: u.phone || '',
    })
    setModalOpen(true)
  }

  const invokeManageUsers = async (payload: Record<string, unknown>) => {
    const { data, error } = await supabase.functions.invoke('manage-ict-users', { body: payload })
    if (error) {
      throw new Error(error.message || 'Edge function call failed')
    }
    if (data && typeof data === 'object' && 'error' in data && data.error) {
      throw new Error(String(data.error))
    }
    return data
  }

  const handleSave = async (e: FormEvent) => {
    e.preventDefault()
    setSaving(true)
    try {
      if (editing) {
        try {
          await invokeManageUsers({
            action: 'update',
            user_id: editing.id,
            full_name: form.full_name,
            role: form.role,
            staff_number: form.staff_number,
            job_title: form.job_title,
            phone: form.phone,
            password: form.password || undefined,
          })
        } catch (fnErr) {
          // If Edge Function isn't deployed yet and password isn't being changed, update profile directly via admin RLS
          if (!form.password) {
            const { error: dbErr } = await supabase
              .from('profiles')
              .update({
                full_name: form.full_name.trim(),
                role: form.role,
                staff_number: form.staff_number.trim() || null,
                job_title: form.job_title.trim() || null,
                phone: form.phone.trim() || null,
              })
              .eq('id', editing.id)
            if (dbErr) throw dbErr
            await logActivity({
              profile: currentProfile,
              action: 'user.updated',
              entityType: 'user',
              entityId: editing.id,
              description: `Updated ICT account for ${form.full_name.trim()} (${form.role})`,
            })
          } else {
            throw fnErr
          }
        }
        toast.success('ICT account updated', `${form.full_name} saved.`)
      } else {
        if (form.password.length < 6) {
          toast.warning('Weak password', 'Temporary password must be at least 6 characters.')
          setSaving(false)
          return
        }
        await invokeManageUsers({
          action: 'create',
          email: form.email,
          password: form.password,
          full_name: form.full_name,
          role: form.role,
          staff_number: form.staff_number,
          job_title: form.job_title,
          phone: form.phone,
        })
        toast.success('ICT staff account created', `${form.full_name} (${form.email}) can now sign in.`)
      }

      setModalOpen(false)
      await loadUsers()
    } catch (err) {
      toast.error(
        'Account action failed',
        err instanceof Error
          ? `${err.message}. Ensure the Supabase Edge Function "manage-ict-users" is deployed.`
          : 'Unable to complete account operation.'
      )
    } finally {
      setSaving(false)
    }
  }

  const handleToggleActive = async () => {
    if (!toggleTarget) return
    setToggling(true)
    const nextState = !toggleTarget.is_active
    try {
      try {
        await invokeManageUsers({
          action: 'toggle_active',
          user_id: toggleTarget.id,
          is_active: nextState,
        })
      } catch {
        const { error } = await supabase
          .from('profiles')
          .update({ is_active: nextState })
          .eq('id', toggleTarget.id)
        if (error) throw error
        await logActivity({
          profile: currentProfile,
          action: nextState ? 'user.activated' : 'user.deactivated',
          entityType: 'user',
          entityId: toggleTarget.id,
          description: `${nextState ? 'Activated' : 'Deactivated'} ICT account for ${toggleTarget.full_name}`,
        })
      }
      toast.success(
        nextState ? 'Account activated' : 'Account deactivated',
        `${toggleTarget.full_name} is now ${nextState ? 'active' : 'inactive'}.`
      )
      setToggleTarget(null)
      await loadUsers()
    } catch (err) {
      toast.error('Status update failed', err instanceof Error ? err.message : 'Unable to update user.')
    } finally {
      setToggling(false)
    }
  }

  const handleResetPassword = async (u: Profile) => {
    try {
      const { error } = await supabase.auth.resetPasswordForEmail(u.email, {
        redirectTo: `${window.location.origin}/reset-password`,
      })
      if (error) throw error
      await logActivity({
        profile: currentProfile,
        action: 'user.password_reset_sent',
        entityType: 'user',
        entityId: u.id,
        description: `Sent password reset email to ${u.email}`,
      })
      toast.success('Password reset sent', `Reset link emailed to ${u.email}.`)
    } catch (err) {
      toast.error('Reset failed', err instanceof Error ? err.message : 'Unable to send reset email.')
    }
  }

  const filtered = users.filter((u) => {
    const q = search.trim().toLowerCase()
    return (
      !q ||
      u.full_name.toLowerCase().includes(q) ||
      u.email.toLowerCase().includes(q) ||
      (u.staff_number || '').toLowerCase().includes(q)
    )
  })

  return (
    <div>
      <PageHeader
        title="ICT Staff Account Management"
        subtitle="Create and manage authorized ICT Administrator and ICT Staff accounts for KSG Embu Campus."
        actions={
          <button
            type="button"
            onClick={openCreateModal}
            className="inline-flex items-center gap-2 rounded-xl bg-ksg-green-800 px-4 py-2.5 text-sm font-semibold text-white shadow-xs hover:bg-ksg-green-900"
          >
            <UserPlus className="h-4 w-4" />
            Add ICT Staff Account
          </button>
        }
      />

      <div className="mb-5 rounded-2xl border border-cream-200 bg-white p-4 shadow-xs">
        <div className="relative max-w-md">
          <Search className="pointer-events-none absolute top-1/2 left-3.5 h-4 w-4 -translate-y-1/2 text-slate-400" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search by staff name, email, or staff number..."
            className="w-full rounded-xl border border-slate-200 bg-slate-50/50 py-2 pr-4 pl-10 text-sm outline-none focus:border-ksg-green-700 focus:bg-white"
          />
        </div>
      </div>

      {loading ? (
        <LoadingSpinner label="Loading ICT staff accounts..." />
      ) : (
        <div className="overflow-hidden rounded-2xl border border-cream-200 bg-white shadow-xs">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-cream-200 bg-cream-50/80 text-[11px] font-bold text-slate-600 uppercase">
                <tr>
                  <th className="px-4 py-3.5">Staff Member</th>
                  <th className="px-4 py-3.5">Staff No. / Title</th>
                  <th className="px-4 py-3.5">Role</th>
                  <th className="px-4 py-3.5">Status</th>
                  <th className="px-4 py-3.5">Last Login</th>
                  <th className="px-4 py-3.5 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filtered.map((u) => {
                  const isSelf = u.id === currentProfile?.id
                  return (
                    <tr key={u.id} className="hover:bg-ksg-green-50/30">
                      <td className="px-4 py-3">
                        <p className="font-semibold text-slate-900">
                          {u.full_name} {isSelf ? <span className="text-[10px] text-ksg-green-700">(You)</span> : null}
                        </p>
                        <p className="text-[11px] text-slate-500">{u.email}</p>
                      </td>
                      <td className="px-4 py-3">
                        <p className="font-medium text-slate-800">{u.job_title || 'ICT Officer'}</p>
                        <p className="text-[11px] text-slate-500">{u.staff_number || '—'}</p>
                      </td>
                      <td className="px-4 py-3">
                        {u.role === 'ict_admin' ? (
                          <span className="inline-flex items-center gap-1 rounded-full bg-ksg-green-900 px-2.5 py-0.5 text-[11px] font-semibold text-ksg-gold-200">
                            <ShieldCheck className="h-3 w-3" />
                            ICT Administrator
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1 rounded-full bg-ksg-green-50 px-2.5 py-0.5 text-[11px] font-semibold text-ksg-green-800">
                            <UserCheck className="h-3 w-3" />
                            ICT Staff
                          </span>
                        )}
                      </td>
                      <td className="px-4 py-3">
                        <span
                          className={`inline-flex rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${
                            u.is_active ? 'bg-ksg-green-50 text-ksg-green-800' : 'bg-red-50 text-red-700'
                          }`}
                        >
                          {u.is_active ? 'Active' : 'Deactivated'}
                        </span>
                      </td>
                      <td className="px-4 py-3 text-slate-500">{formatDateTime(u.last_login_at)}</td>
                      <td className="px-4 py-3 text-right">
                        <div className="inline-flex items-center gap-1">
                          <button
                            type="button"
                            onClick={() => openEditModal(u)}
                            className="rounded-lg border border-slate-200 p-1.5 text-slate-600 hover:bg-slate-50"
                            title="Edit Account"
                          >
                            <Edit3 className="h-3.5 w-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => handleResetPassword(u)}
                            className="rounded-lg border border-slate-200 p-1.5 text-ksg-gold-700 hover:bg-ksg-gold-50"
                            title="Send Password Reset Email"
                          >
                            <KeyRound className="h-3.5 w-3.5" />
                          </button>
                          {!isSelf ? (
                            <button
                              type="button"
                              onClick={() => setToggleTarget(u)}
                              className={`rounded-lg border p-1.5 ${
                                u.is_active
                                  ? 'border-slate-200 text-red-600 hover:bg-red-50'
                                  : 'border-ksg-green-200 text-ksg-green-700 hover:bg-ksg-green-50'
                              }`}
                              title={u.is_active ? 'Deactivate Account' : 'Activate Account'}
                            >
                              <Power className="h-3.5 w-3.5" />
                            </button>
                          ) : null}
                        </div>
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Create / Edit Modal */}
      {modalOpen ? (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/55 p-4 backdrop-blur-xs">
          <form onSubmit={handleSave} className="w-full max-w-md rounded-2xl bg-white p-6 shadow-2xl">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3.5">
              <h3 className="text-base font-bold text-slate-900">
                {editing ? 'Edit ICT Account' : 'Create New ICT Staff Account'}
              </h3>
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                className="rounded-lg p-1 text-slate-400 hover:bg-slate-100"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="mt-4 space-y-3 text-xs">
              <div>
                <label className="mb-1 block font-semibold text-slate-700">Full Name *</label>
                <input
                  type="text"
                  required
                  value={form.full_name}
                  onChange={(e) => setForm((f) => ({ ...f, full_name: e.target.value }))}
                  className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm"
                />
              </div>

              <div>
                <label className="mb-1 block font-semibold text-slate-700">ICT Email Address *</label>
                <input
                  type="email"
                  required
                  disabled={Boolean(editing)}
                  value={form.email}
                  onChange={(e) => setForm((f) => ({ ...f, email: e.target.value }))}
                  className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm disabled:bg-slate-100"
                />
              </div>

              <div>
                <label className="mb-1 block font-semibold text-slate-700">
                  {editing ? 'New Password (Leave blank to keep current)' : 'Temporary Password *'}
                </label>
                <input
                  type="password"
                  required={!editing}
                  minLength={6}
                  value={form.password}
                  onChange={(e) => setForm((f) => ({ ...f, password: e.target.value }))}
                  placeholder="Minimum 6 characters"
                  className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm"
                />
              </div>

              <div>
                <label className="mb-1 block font-semibold text-slate-700">System Role *</label>
                <select
                  value={form.role}
                  disabled={editing?.id === currentProfile?.id}
                  onChange={(e) => setForm((f) => ({ ...f, role: e.target.value as UserRole }))}
                  className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm disabled:bg-slate-100"
                >
                  <option value="ict_staff">ICT Staff (Certificate Generation & Reports)</option>
                  <option value="ict_admin">ICT Administrator (Full Access)</option>
                </select>
              </div>

              <div className="grid grid-cols-2 gap-2.5">
                <div>
                  <label className="mb-1 block font-semibold text-slate-700">Staff Number</label>
                  <input
                    type="text"
                    value={form.staff_number}
                    onChange={(e) => setForm((f) => ({ ...f, staff_number: e.target.value }))}
                    placeholder="KSG/ICT/012"
                    className="w-full rounded-xl border border-slate-200 px-3 py-2 text-xs"
                  />
                </div>
                <div>
                  <label className="mb-1 block font-semibold text-slate-700">Job Title</label>
                  <input
                    type="text"
                    value={form.job_title}
                    onChange={(e) => setForm((f) => ({ ...f, job_title: e.target.value }))}
                    className="w-full rounded-xl border border-slate-200 px-3 py-2 text-xs"
                  />
                </div>
              </div>

              <div>
                <label className="mb-1 block font-semibold text-slate-700">Phone</label>
                <input
                  type="tel"
                  value={form.phone}
                  onChange={(e) => setForm((f) => ({ ...f, phone: e.target.value }))}
                  className="w-full rounded-xl border border-slate-200 px-3 py-2 text-xs"
                />
              </div>
            </div>

            <div className="mt-5 flex justify-end gap-2 border-t border-slate-100 pt-4">
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                className="rounded-xl border border-slate-200 px-4 py-2 text-xs font-semibold text-slate-700"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={saving}
                className="rounded-xl bg-ksg-green-800 px-4 py-2 text-xs font-semibold text-white hover:bg-ksg-green-900 disabled:opacity-50"
              >
                {saving ? 'Saving...' : editing ? 'Save Changes' : 'Create Account'}
              </button>
            </div>
          </form>
        </div>
      ) : null}

      <ConfirmDialog
        open={Boolean(toggleTarget)}
        title={toggleTarget?.is_active ? 'Deactivate ICT Account' : 'Activate ICT Account'}
        description={
          toggleTarget?.is_active
            ? `Deactivating ${toggleTarget.full_name} will immediately block them from signing into the ICT Certificate System.`
            : `Restore active access for ${toggleTarget?.full_name}?`
        }
        confirmLabel={toggleTarget?.is_active ? 'Deactivate' : 'Activate'}
        variant={toggleTarget?.is_active ? 'danger' : 'primary'}
        loading={toggling}
        onConfirm={handleToggleActive}
        onCancel={() => setToggleTarget(null)}
      />
    </div>
  )
}
