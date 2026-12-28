import { useCallback, useEffect, useRef, useState, type ChangeEvent, type FormEvent } from 'react'
import {
  Plus,
  PenTool,
  Upload,
  Edit3,
  Power,
  Star,
  LayoutTemplate,
  X,
  Lock,
} from 'lucide-react'
import { supabase } from '@/lib/supabase'
import { useAuth } from '@/contexts/AuthContext'
import { useToast } from '@/contexts/ToastContext'
import { logActivity } from '@/lib/utils'
import { uploadTemplateAsset } from '@/lib/storage'
import { getCachedSignatories, getCachedSync, getCachedTemplates, invalidateCache } from '@/lib/queryCache'
import { EmptyState, LoadingSpinner, PageHeader } from '@/components/ui/SharedUI'
import type { CertificateTemplate, Signatory } from '@/types'

export function SignatoriesPage() {
  const { profile, isAdmin } = useAuth()
  const toast = useToast()
  const fileRef = useRef<HTMLInputElement>(null)

  const cachedSigs = getCachedSync<Signatory[]>('signatories:all')
  const cachedTpls = getCachedSync<CertificateTemplate[]>('templates:all')
  const [signatories, setSignatories] = useState<Signatory[]>(cachedSigs || [])
  const [templates, setTemplates] = useState<CertificateTemplate[]>(cachedTpls || [])
  const [loading, setLoading] = useState(!(cachedSigs && cachedTpls))

  // Add/Edit Modal
  const [modalOpen, setModalOpen] = useState(false)
  const [editing, setEditing] = useState<Signatory | null>(null)
  const [fullName, setFullName] = useState('')
  const [designation, setDesignation] = useState('')
  const [department, setDepartment] = useState('Kenya School of Government - Embu Campus')
  const [signatureUrl, setSignatureUrl] = useState<string | null>(null)
  const [signaturePath, setSignaturePath] = useState<string | null>(null)
  const [isDefault, setIsDefault] = useState(false)
  const [uploading, setUploading] = useState(false)
  const [saving, setSaving] = useState(false)

  // Assign to templates modal
  const [assignTarget, setAssignTarget] = useState<Signatory | null>(null)
  const [selectedTemplateIds, setSelectedTemplateIds] = useState<string[]>([])
  const [assigning, setAssigning] = useState(false)

  const loadData = useCallback(
    async (forceRefresh = false) => {
      if (!forceRefresh && !(getCachedSync('signatories:all') && getCachedSync('templates:all'))) {
        setLoading(true)
      }
      try {
        const [sigs, tpls] = await Promise.all([
          getCachedSignatories(false, forceRefresh),
          getCachedTemplates(false, forceRefresh),
        ])
        setSignatories(sigs)
        setTemplates(tpls)
      } catch (err) {
        toast.error('Load failed', err instanceof Error ? err.message : 'Unable to load signatories.')
      } finally {
        setLoading(false)
      }
    },
    [toast]
  )

  useEffect(() => {
    void loadData()
  }, [loadData])

  const openCreate = () => {
    setEditing(null)
    setFullName('')
    setDesignation('')
    setDepartment('Kenya School of Government - Embu Campus')
    setSignatureUrl(null)
    setSignaturePath(null)
    setIsDefault(false)
    setModalOpen(true)
  }

  const openEdit = (sig: Signatory) => {
    setEditing(sig)
    setFullName(sig.full_name)
    setDesignation(sig.designation)
    setDepartment(sig.department || '')
    setSignatureUrl(sig.signature_url)
    setSignaturePath(sig.signature_path)
    setIsDefault(sig.is_default)
    setModalOpen(true)
  }

  const handleUploadSig = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0]
    if (!file) return
    setUploading(true)
    try {
      const { path, publicUrl } = await uploadTemplateAsset('signatures', file)
      setSignaturePath(path)
      setSignatureUrl(publicUrl)
      toast.success('Signature uploaded', 'Signature image is ready to save.')
    } catch (err) {
      toast.error('Upload failed', err instanceof Error ? err.message : 'Unable to upload signature.')
    } finally {
      setUploading(false)
      e.target.value = ''
    }
  }

  const handleSave = async (e: FormEvent) => {
    e.preventDefault()
    if (!isAdmin) return
    setSaving(true)
    try {
      if (isDefault) {
        await supabase.from('signatories').update({ is_default: false }).neq('id', editing?.id || '00000000-0000-0000-0000-000000000000')
      }

      if (editing) {
        const { error } = await supabase
          .from('signatories')
          .update({
            full_name: fullName.trim(),
            designation: designation.trim(),
            department: department.trim() || null,
            signature_path: signaturePath,
            signature_url: signatureUrl,
            is_default: isDefault,
          })
          .eq('id', editing.id)

        if (error) throw error
        if (isDefault) {
          await supabase
            .from('certificate_system_settings')
            .update({ default_signatory_id: editing.id })
            .eq('singleton_key', 'default')
        }
        await logActivity({
          profile,
          action: 'signatory.updated',
          entityType: 'signatory',
          entityId: editing.id,
          description: `Updated signatory ${fullName.trim()} (${designation.trim()})`,
        })
        toast.success('Signatory updated', `${fullName.trim()} details saved.`)
      } else {
        const { data, error } = await supabase
          .from('signatories')
          .insert({
            full_name: fullName.trim(),
            designation: designation.trim(),
            department: department.trim() || null,
            signature_path: signaturePath,
            signature_url: signatureUrl,
            is_active: true,
            is_default: isDefault,
            created_by: profile?.id || null,
          })
          .select()
          .single()

        if (error) throw error
        if (isDefault && data) {
          await supabase
            .from('certificate_system_settings')
            .update({ default_signatory_id: data.id })
            .eq('singleton_key', 'default')
        }
        await logActivity({
          profile,
          action: 'signatory.created',
          entityType: 'signatory',
          entityId: data.id,
          description: `Added authorized signatory ${fullName.trim()} (${designation.trim()})`,
        })
        toast.success('Signatory added', `${fullName.trim()} is now available for certificate templates.`)
      }

      setModalOpen(false)
      invalidateCache('signatories:')
      await loadData(true)
    } catch (err) {
      toast.error('Save failed', err instanceof Error ? err.message : 'Unable to save signatory.')
    } finally {
      setSaving(false)
    }
  }

  const handleToggleActive = async (sig: Signatory) => {
    if (!isAdmin) return
    try {
      const next = !sig.is_active
      const { error } = await supabase.from('signatories').update({ is_active: next }).eq('id', sig.id)
      if (error) throw error
      await logActivity({
        profile,
        action: next ? 'signatory.activated' : 'signatory.deactivated',
        entityType: 'signatory',
        entityId: sig.id,
        description: `${next ? 'Activated' : 'Deactivated'} signatory ${sig.full_name}`,
      })
      toast.success(next ? 'Signatory activated' : 'Signatory deactivated', sig.full_name)
      invalidateCache('signatories:')
      await loadData(true)
    } catch (err) {
      toast.error('Update failed', err instanceof Error ? err.message : 'Unable to change status.')
    }
  }

  const openAssignModal = (sig: Signatory) => {
    setAssignTarget(sig)
    setSelectedTemplateIds(
      templates.filter((t) => t.default_signatory_id === sig.id).map((t) => t.id)
    )
  }

  const handleSaveAssignments = async () => {
    if (!assignTarget || !isAdmin) return
    setAssigning(true)
    try {
      // Assign selected templates to this signatory
      if (selectedTemplateIds.length > 0) {
        const { error } = await supabase
          .from('certificate_templates')
          .update({ default_signatory_id: assignTarget.id })
          .in('id', selectedTemplateIds)
        if (error) throw error
      }
      // Unassign any previously assigned templates that were unchecked
      const unchecked = templates
        .filter((t) => t.default_signatory_id === assignTarget.id && !selectedTemplateIds.includes(t.id))
        .map((t) => t.id)
      if (unchecked.length > 0) {
        await supabase
          .from('certificate_templates')
          .update({ default_signatory_id: null })
          .in('id', unchecked)
      }

      await logActivity({
        profile,
        action: 'signatory.assigned_templates',
        entityType: 'signatory',
        entityId: assignTarget.id,
        description: `Assigned ${assignTarget.full_name} to ${selectedTemplateIds.length} certificate template(s)`,
      })
      toast.success('Templates updated', `Updated default signatory assignments for ${assignTarget.full_name}.`)
      invalidateCache('templates:')
      setAssignTarget(null)
      await loadData(true)
    } catch (err) {
      toast.error('Assignment failed', err instanceof Error ? err.message : 'Unable to update templates.')
    } finally {
      setAssigning(false)
    }
  }

  return (
    <div>
      <PageHeader
        title="Authorized Signatories"
        subtitle="Manage official KSG Embu Campus signatories, upload transparent signature images, and link them to certificate templates."
        actions={
          isAdmin ? (
            <button
              type="button"
              onClick={openCreate}
              className="inline-flex items-center gap-2 rounded-xl bg-ksg-green-800 px-4 py-2.5 text-sm font-semibold text-white shadow-xs hover:bg-ksg-green-900"
            >
              <Plus className="h-4 w-4" />
              Add Signatory
            </button>
          ) : (
            <span className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-xs font-semibold text-slate-500">
              <Lock className="h-3.5 w-3.5" />
              Admin Managed
            </span>
          )
        }
      />

      {loading ? (
        <LoadingSpinner label="Loading authorized signatories..." />
      ) : signatories.length === 0 ? (
        <EmptyState
          icon={<PenTool className="h-6 w-6" />}
          title="No signatories configured"
          description="Add authorized institutional signatories with their designations and signature images."
          action={
            isAdmin ? (
              <button
                type="button"
                onClick={openCreate}
                className="inline-flex items-center gap-2 rounded-xl bg-ksg-green-800 px-4 py-2 text-sm font-semibold text-white hover:bg-ksg-green-900"
              >
                <Plus className="h-4 w-4" />
                Add First Signatory
              </button>
            ) : null
          }
        />
      ) : (
        <div className="grid gap-5 md:grid-cols-2 xl:grid-cols-3">
          {signatories.map((sig) => {
            const assignedCount = templates.filter((t) => t.default_signatory_id === sig.id).length
            return (
              <div
                key={sig.id}
                className={`flex flex-col rounded-2xl border bg-white p-5 shadow-xs transition ${
                  sig.is_active ? 'border-cream-200' : 'border-slate-200 opacity-70'
                }`}
              >
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <div className="flex flex-wrap items-center gap-1.5">
                      <h3 className="text-base font-bold text-slate-900">{sig.full_name}</h3>
                      {sig.is_default ? (
                        <span className="inline-flex items-center gap-1 rounded-full bg-ksg-gold-100 px-2 py-0.5 text-[10px] font-bold text-ksg-gold-800">
                          <Star className="h-2.5 w-2.5 fill-ksg-gold-600" />
                          Default
                        </span>
                      ) : null}
                    </div>
                    <p className="mt-0.5 text-xs font-semibold text-ksg-green-800">{sig.designation}</p>
                    {sig.department ? (
                      <p className="text-[11px] text-slate-500">{sig.department}</p>
                    ) : null}
                  </div>
                  <span
                    className={`rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${
                      sig.is_active
                        ? 'bg-ksg-green-50 text-ksg-green-800'
                        : 'bg-slate-100 text-slate-500'
                    }`}
                  >
                    {sig.is_active ? 'Active' : 'Inactive'}
                  </span>
                </div>

                {/* Signature Image Preview Box */}
                <div className="mt-4 flex h-24 items-center justify-center rounded-xl border border-dashed border-cream-300 bg-cream-50/70 p-3">
                  {sig.signature_url ? (
                    <img
                      src={sig.signature_url}
                      alt={`${sig.full_name} signature`}
                      className="max-h-full max-w-full object-contain"
                    />
                  ) : (
                    <span className="text-xs italic text-slate-400">No signature image uploaded</span>
                  )}
                </div>

                <div className="mt-4 flex items-center justify-between border-t border-slate-100 pt-3.5 text-xs">
                  <span className="text-slate-500">
                    Assigned to <strong className="text-slate-800">{assignedCount}</strong> template{assignedCount === 1 ? '' : 's'}
                  </span>
                  {isAdmin ? (
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => openAssignModal(sig)}
                        className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2.5 py-1.5 font-semibold text-slate-700 hover:bg-ksg-green-50 hover:text-ksg-green-800"
                        title="Assign to Templates"
                      >
                        <LayoutTemplate className="h-3.5 w-3.5" />
                        Assign
                      </button>
                      <button
                        type="button"
                        onClick={() => openEdit(sig)}
                        className="rounded-lg border border-slate-200 p-1.5 text-slate-600 hover:bg-slate-50"
                        title="Edit Signatory"
                      >
                        <Edit3 className="h-3.5 w-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => handleToggleActive(sig)}
                        className={`rounded-lg border p-1.5 ${
                          sig.is_active
                            ? 'border-slate-200 text-slate-600 hover:bg-red-50 hover:text-red-600'
                            : 'border-ksg-green-200 text-ksg-green-700 hover:bg-ksg-green-50'
                        }`}
                        title={sig.is_active ? 'Deactivate Signatory' : 'Activate Signatory'}
                      >
                        <Power className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  ) : null}
                </div>
              </div>
            )
          })}
        </div>
      )}

      {/* Add / Edit Signatory Modal */}
      {modalOpen ? (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/55 p-4 backdrop-blur-xs">
          <form onSubmit={handleSave} className="w-full max-w-md rounded-2xl bg-white p-6 shadow-2xl">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3.5">
              <h3 className="text-base font-bold text-slate-900">
                {editing ? 'Edit Authorized Signatory' : 'Add Authorized Signatory'}
              </h3>
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                className="rounded-lg p-1 text-slate-400 hover:bg-slate-100"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="mt-4 space-y-3.5 text-xs">
              <div>
                <label className="mb-1 block font-semibold text-slate-700">Full Name *</label>
                <input
                  type="text"
                  required
                  value={fullName}
                  onChange={(e) => setFullName(e.target.value)}
                  placeholder="e.g., Dr. Jane K. Njeru"
                  className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm outline-none focus:border-ksg-green-700"
                />
              </div>

              <div>
                <label className="mb-1 block font-semibold text-slate-700">Designation / Title *</label>
                <input
                  type="text"
                  required
                  value={designation}
                  onChange={(e) => setDesignation(e.target.value)}
                  placeholder="e.g., Director, Embu Campus"
                  className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm outline-none focus:border-ksg-green-700"
                />
              </div>

              <div>
                <label className="mb-1 block font-semibold text-slate-700">Department / Office</label>
                <input
                  type="text"
                  value={department}
                  onChange={(e) => setDepartment(e.target.value)}
                  className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm outline-none focus:border-ksg-green-700"
                />
              </div>

              <div>
                <label className="mb-1 block font-semibold text-slate-700">
                  Signature Image (Transparent PNG recommended)
                </label>
                <input
                  ref={fileRef}
                  type="file"
                  accept="image/png,image/jpeg,image/webp"
                  onChange={handleUploadSig}
                  className="hidden"
                />
                <div className="flex flex-col items-center gap-2 rounded-xl border border-dashed border-slate-300 bg-cream-50/70 p-4">
                  {signatureUrl ? (
                    <img src={signatureUrl} alt="Signature preview" className="max-h-20 object-contain" />
                  ) : null}
                  <div className="flex gap-2">
                    <button
                      type="button"
                      disabled={uploading}
                      onClick={() => fileRef.current?.click()}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-ksg-green-300 bg-white px-3 py-1.5 text-xs font-semibold text-ksg-green-900 hover:bg-ksg-green-50"
                    >
                      <Upload className="h-3.5 w-3.5" />
                      {uploading ? 'Uploading...' : signatureUrl ? 'Replace Signature' : 'Upload Signature'}
                    </button>
                    {signatureUrl ? (
                      <button
                        type="button"
                        onClick={() => {
                          setSignatureUrl(null)
                          setSignaturePath(null)
                        }}
                        className="rounded-lg border border-red-200 px-2.5 py-1.5 text-xs font-semibold text-red-600 hover:bg-red-50"
                      >
                        Remove
                      </button>
                    ) : null}
                  </div>
                </div>
              </div>

              <label className="flex items-center gap-2.5 rounded-xl bg-cream-50 p-3 font-medium text-slate-700">
                <input
                  type="checkbox"
                  checked={isDefault}
                  onChange={(e) => setIsDefault(e.target.checked)}
                  className="h-4 w-4 accent-ksg-green-800"
                />
                Set as institutional default signatory
              </label>
            </div>

            <div className="mt-5 flex justify-end gap-2 border-t border-slate-100 pt-4">
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                className="rounded-xl border border-slate-200 px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={saving || uploading}
                className="rounded-xl bg-ksg-green-800 px-4 py-2 text-xs font-semibold text-white hover:bg-ksg-green-900 disabled:opacity-50"
              >
                {saving ? 'Saving...' : editing ? 'Save Changes' : 'Add Signatory'}
              </button>
            </div>
          </form>
        </div>
      ) : null}

      {/* Assign Templates Modal */}
      {assignTarget ? (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/55 p-4 backdrop-blur-xs">
          <div className="w-full max-w-md rounded-2xl bg-white p-6 shadow-2xl">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3.5">
              <div>
                <h3 className="text-base font-bold text-slate-900">Assign to Certificate Templates</h3>
                <p className="text-xs text-slate-500">{assignTarget.full_name} — {assignTarget.designation}</p>
              </div>
              <button
                type="button"
                onClick={() => setAssignTarget(null)}
                className="rounded-lg p-1 text-slate-400 hover:bg-slate-100"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="mt-4 max-h-64 space-y-2 overflow-y-auto">
              {templates.map((tpl) => {
                const checked = selectedTemplateIds.includes(tpl.id)
                return (
                  <label
                    key={tpl.id}
                    className="flex cursor-pointer items-center gap-3 rounded-xl border border-slate-100 bg-cream-50/50 p-3 text-xs hover:bg-ksg-green-50/40"
                  >
                    <input
                      type="checkbox"
                      checked={checked}
                      onChange={(e) => {
                        setSelectedTemplateIds((prev) =>
                          e.target.checked ? [...prev, tpl.id] : prev.filter((id) => id !== tpl.id)
                        )
                      }}
                      className="h-4 w-4 accent-ksg-green-800"
                    />
                    <div>
                      <p className="font-semibold text-slate-900">{tpl.name}</p>
                      <p className="text-[11px] text-slate-500">
                        {tpl.category} • {tpl.page_size} {tpl.orientation}
                      </p>
                    </div>
                  </label>
                )
              })}
            </div>

            <div className="mt-5 flex justify-end gap-2 border-t border-slate-100 pt-4">
              <button
                type="button"
                onClick={() => setAssignTarget(null)}
                className="rounded-xl border border-slate-200 px-4 py-2 text-xs font-semibold text-slate-700"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={assigning}
                onClick={handleSaveAssignments}
                className="rounded-xl bg-ksg-green-800 px-4 py-2 text-xs font-semibold text-white hover:bg-ksg-green-900 disabled:opacity-50"
              >
                {assigning ? 'Saving...' : 'Save Assignments'}
              </button>
            </div>
          </div>
        </div>
      ) : null}
    </div>
  )
}
