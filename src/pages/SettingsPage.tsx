import { useEffect, useRef, useState, type ChangeEvent, type FormEvent } from 'react'
import { Link } from 'react-router-dom'
import {
  Save,
  Upload,
  Building2,
  Hash,
  Ruler,
  QrCode,
  Users,
  PenTool,
  Lock,
  ArrowRight,
} from 'lucide-react'
import { supabase } from '@/lib/supabase'
import { useAuth } from '@/contexts/AuthContext'
import { useToast } from '@/contexts/ToastContext'
import { formatCertNumberPreview, logActivity } from '@/lib/utils'
import { uploadTemplateAsset } from '@/lib/storage'
import { KsgCrest, LoadingSpinner, PageHeader } from '@/components/ui/SharedUI'
import {
  PAGE_DIMENSIONS_PT,
  type CertificateTemplate,
  type Orientation,
  type PageSize,
  type Signatory,
  type SystemSettings,
} from '@/types'

export function SettingsPage() {
  const { profile, settings, isAdmin, refreshSettings } = useAuth()
  const toast = useToast()
  const logoInputRef = useRef<HTMLInputElement>(null)

  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [uploadingLogo, setUploadingLogo] = useState(false)
  const [templates, setTemplates] = useState<CertificateTemplate[]>([])
  const [signatories, setSignatories] = useState<Signatory[]>([])

  const [form, setForm] = useState({
    institution_name: 'Kenya School of Government',
    campus_name: 'Embu Campus',
    department_name: 'ICT Department',
    institution_logo_path: null as string | null,
    institution_logo_url: null as string | null,
    cert_number_format: 'KSG-EMB-ICT-{YYYY}-{SEQ:5}',
    cert_number_prefix: 'KSG-EMB-ICT',
    cert_sequence_current: 0,
    cert_sequence_padding: 5,
    cert_reset_yearly: true,
    default_orientation: 'landscape' as Orientation,
    default_page_size: 'A4' as PageSize,
    default_width_pt: 841.89,
    default_height_pt: 595.28,
    default_template_id: '' as string,
    default_signatory_id: '' as string,
    qr_verification_enabled: true,
    verification_base_url: '',
    qr_size_px: 86,
    prevent_duplicate_certificates: true,
  })

  useEffect(() => {
    let cancelled = false
    const load = async () => {
      setLoading(true)
      try {
        const [setRes, tplRes, sigRes] = await Promise.all([
          supabase.from('certificate_system_settings').select('*').eq('singleton_key', 'default').maybeSingle(),
          supabase.from('certificate_templates').select('*').eq('is_active', true).order('name'),
          supabase.from('signatories').select('*').eq('is_active', true).order('full_name'),
        ])

        if (!cancelled) {
          setTemplates((tplRes.data || []) as CertificateTemplate[])
          setSignatories((sigRes.data || []) as Signatory[])
          const s = (setRes.data as SystemSettings | null) || settings
          if (s) {
            setForm({
              institution_name: s.institution_name,
              campus_name: s.campus_name,
              department_name: s.department_name,
              institution_logo_path: s.institution_logo_path,
              institution_logo_url: s.institution_logo_url,
              cert_number_format: s.cert_number_format,
              cert_number_prefix: s.cert_number_prefix,
              cert_sequence_current: Number(s.cert_sequence_current) || 0,
              cert_sequence_padding: Number(s.cert_sequence_padding) || 5,
              cert_reset_yearly: s.cert_reset_yearly,
              default_orientation: s.default_orientation,
              default_page_size: s.default_page_size,
              default_width_pt: Number(s.default_width_pt) || 841.89,
              default_height_pt: Number(s.default_height_pt) || 595.28,
              default_template_id: s.default_template_id || '',
              default_signatory_id: s.default_signatory_id || '',
              qr_verification_enabled: s.qr_verification_enabled,
              verification_base_url: s.verification_base_url || '',
              qr_size_px: Number(s.qr_size_px) || 86,
              prevent_duplicate_certificates: s.prevent_duplicate_certificates,
            })
          }
        }
      } finally {
        if (!cancelled) setLoading(false)
      }
    }
    void load()
    return () => {
      cancelled = true
    }
  }, [settings])

  const handleUploadLogo = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0]
    if (!file || !isAdmin) return
    setUploadingLogo(true)
    try {
      const { path, publicUrl } = await uploadTemplateAsset('logos', file)
      setForm((f) => ({
        ...f,
        institution_logo_path: path,
        institution_logo_url: publicUrl,
      }))
      toast.success('Logo uploaded', 'Click Save Settings to apply the new institutional logo.')
    } catch (err) {
      toast.error('Logo upload failed', err instanceof Error ? err.message : 'Upload error')
    } finally {
      setUploadingLogo(false)
      e.target.value = ''
    }
  }

  const handlePageSizeChange = (nextSize: PageSize, nextOrient: Orientation) => {
    if (nextSize !== 'Custom') {
      const [w, h] = PAGE_DIMENSIONS_PT[nextSize][nextOrient]
      setForm((f) => ({
        ...f,
        default_page_size: nextSize,
        default_orientation: nextOrient,
        default_width_pt: w,
        default_height_pt: h,
      }))
    } else {
      setForm((f) => ({
        ...f,
        default_page_size: 'Custom',
        default_orientation: nextOrient,
      }))
    }
  }

  const handleSave = async (e: FormEvent) => {
    e.preventDefault()
    if (!isAdmin) return
    setSaving(true)
    try {
      const payload = {
        institution_name: form.institution_name.trim(),
        campus_name: form.campus_name.trim(),
        department_name: form.department_name.trim(),
        institution_logo_path: form.institution_logo_path,
        institution_logo_url: form.institution_logo_url,
        cert_number_format: form.cert_number_format.trim(),
        cert_number_prefix: form.cert_number_prefix.trim(),
        cert_sequence_current: Math.max(0, Number(form.cert_sequence_current) || 0),
        cert_sequence_padding: Math.max(3, Math.min(10, Number(form.cert_sequence_padding) || 5)),
        cert_reset_yearly: form.cert_reset_yearly,
        default_orientation: form.default_orientation,
        default_page_size: form.default_page_size,
        default_width_pt: Number(form.default_width_pt) || 841.89,
        default_height_pt: Number(form.default_height_pt) || 595.28,
        default_template_id: form.default_template_id || null,
        default_signatory_id: form.default_signatory_id || null,
        qr_verification_enabled: form.qr_verification_enabled,
        verification_base_url: form.verification_base_url.trim() || null,
        qr_size_px: Math.max(48, Math.min(180, Number(form.qr_size_px) || 86)),
        prevent_duplicate_certificates: form.prevent_duplicate_certificates,
        updated_by: profile?.id || null,
      }

      const { error } = await supabase
        .from('certificate_system_settings')
        .update(payload)
        .eq('singleton_key', 'default')

      if (error) throw error

      await refreshSettings()
      await logActivity({
        profile,
        action: 'settings.updated',
        entityType: 'settings',
        entityId: 'default',
        description: `Updated institutional certificate settings (${payload.institution_name} - ${payload.campus_name})`,
      })
      toast.success('Settings saved', 'System configuration has been updated across the portal.')
    } catch (err) {
      toast.error('Save failed', err instanceof Error ? err.message : 'Unable to save settings.')
    } finally {
      setSaving(false)
    }
  }

  if (loading) {
    return <LoadingSpinner label="Loading system settings..." />
  }

  const nextNumberPreview = formatCertNumberPreview(
    form.cert_number_format,
    form.cert_number_prefix,
    form.cert_sequence_current + 1,
    form.cert_sequence_padding
  )

  return (
    <div className="mx-auto max-w-5xl space-y-6">
      <PageHeader
        title="System Settings"
        subtitle="Configure KSG Embu Campus institutional branding, certificate numbering format, defaults, and QR verification preferences."
        actions={
          !isAdmin ? (
            <span className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-xs font-semibold text-slate-600">
              <Lock className="h-3.5 w-3.5" />
              Read-Only (ICT Administrator Only)
            </span>
          ) : null
        }
      />

      <form onSubmit={handleSave} className="space-y-6">
        {/* 1. Institutional Identity & Logo */}
        <section className="rounded-2xl border border-cream-200 bg-white p-6 shadow-xs">
          <div className="mb-4 flex items-center gap-2 border-b border-slate-100 pb-3">
            <Building2 className="h-5 w-5 text-ksg-green-800" />
            <h2 className="text-base font-bold text-slate-900">Institutional Identity & Logo</h2>
          </div>

          <div className="grid gap-6 md:grid-cols-12">
            <div className="flex flex-col items-center justify-center rounded-2xl border border-dashed border-cream-300 bg-cream-50/70 p-5 md:col-span-4">
              {form.institution_logo_url ? (
                <img
                  src={form.institution_logo_url}
                  alt="Institution Logo"
                  className="h-24 w-24 rounded-full border-2 border-ksg-gold-400 bg-white object-contain p-1"
                />
              ) : (
                <KsgCrest className="h-24 w-24" />
              )}
              <input
                ref={logoInputRef}
                type="file"
                accept="image/png,image/jpeg,image/webp,image/svg+xml"
                onChange={handleUploadLogo}
                className="hidden"
              />
              {isAdmin ? (
                <div className="mt-4 flex gap-2">
                  <button
                    type="button"
                    disabled={uploadingLogo}
                    onClick={() => logoInputRef.current?.click()}
                    className="inline-flex items-center gap-1.5 rounded-xl border border-ksg-green-300 bg-white px-3 py-1.5 text-xs font-semibold text-ksg-green-900 hover:bg-ksg-green-50"
                  >
                    <Upload className="h-3.5 w-3.5" />
                    {uploadingLogo ? 'Uploading...' : 'Upload Logo'}
                  </button>
                  {form.institution_logo_url ? (
                    <button
                      type="button"
                      onClick={() =>
                        setForm((f) => ({ ...f, institution_logo_url: null, institution_logo_path: null }))
                      }
                      className="rounded-xl border border-red-200 px-2.5 py-1.5 text-xs font-semibold text-red-600 hover:bg-red-50"
                    >
                      Reset
                    </button>
                  ) : null}
                </div>
              ) : null}
            </div>

            <div className="space-y-3.5 md:col-span-8">
              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-700">Institution Name</label>
                <input
                  type="text"
                  required
                  disabled={!isAdmin}
                  value={form.institution_name}
                  onChange={(e) => setForm((f) => ({ ...f, institution_name: e.target.value }))}
                  className="w-full rounded-xl border border-slate-200 px-3.5 py-2 text-sm disabled:bg-slate-50"
                />
              </div>
              <div className="grid gap-3.5 sm:grid-cols-2">
                <div>
                  <label className="mb-1 block text-xs font-semibold text-slate-700">Campus Name</label>
                  <input
                    type="text"
                    required
                    disabled={!isAdmin}
                    value={form.campus_name}
                    onChange={(e) => setForm((f) => ({ ...f, campus_name: e.target.value }))}
                    className="w-full rounded-xl border border-slate-200 px-3.5 py-2 text-sm disabled:bg-slate-50"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-semibold text-slate-700">Department Name</label>
                  <input
                    type="text"
                    required
                    disabled={!isAdmin}
                    value={form.department_name}
                    onChange={(e) => setForm((f) => ({ ...f, department_name: e.target.value }))}
                    className="w-full rounded-xl border border-slate-200 px-3.5 py-2 text-sm disabled:bg-slate-50"
                  />
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* 2. Certificate Numbering Sequence */}
        <section className="rounded-2xl border border-cream-200 bg-white p-6 shadow-xs">
          <div className="mb-4 flex items-center justify-between gap-2 border-b border-slate-100 pb-3">
            <div className="flex items-center gap-2">
              <Hash className="h-5 w-5 text-ksg-gold-600" />
              <h2 className="text-base font-bold text-slate-900">Certificate Numbering & Sequence</h2>
            </div>
            <span className="rounded-full bg-ksg-green-50 px-3 py-1 font-mono text-xs font-bold text-ksg-green-900">
              Next: {nextNumberPreview}
            </span>
          </div>

          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <div className="sm:col-span-2">
              <label className="mb-1 block text-xs font-semibold text-slate-700">Number Format Pattern</label>
              <input
                type="text"
                required
                disabled={!isAdmin}
                value={form.cert_number_format}
                onChange={(e) => setForm((f) => ({ ...f, cert_number_format: e.target.value }))}
                className="w-full rounded-xl border border-slate-200 px-3.5 py-2 font-mono text-xs disabled:bg-slate-50"
              />
              <p className="mt-1 text-[11px] text-slate-500">
                Tokens: <code>{'{PREFIX}'}</code>, <code>{'{YYYY}'}</code>, <code>{'{YY}'}</code>, <code>{'{MM}'}</code>, <code>{'{SEQ:5}'}</code>
              </p>
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">Prefix Token</label>
              <input
                type="text"
                disabled={!isAdmin}
                value={form.cert_number_prefix}
                onChange={(e) => setForm((f) => ({ ...f, cert_number_prefix: e.target.value }))}
                className="w-full rounded-xl border border-slate-200 px-3 py-2 font-mono text-xs disabled:bg-slate-50"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">Current Sequence Counter</label>
              <input
                type="number"
                min={0}
                disabled={!isAdmin}
                value={form.cert_sequence_current}
                onChange={(e) => setForm((f) => ({ ...f, cert_sequence_current: Number(e.target.value) || 0 }))}
                className="w-full rounded-xl border border-slate-200 px-3 py-2 text-xs disabled:bg-slate-50"
              />
            </div>
          </div>

          <div className="mt-4 grid gap-4 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">Zero-Padding Length (digits)</label>
              <input
                type="number"
                min={3}
                max={10}
                disabled={!isAdmin}
                value={form.cert_sequence_padding}
                onChange={(e) => setForm((f) => ({ ...f, cert_sequence_padding: Number(e.target.value) || 5 }))}
                className="w-full rounded-xl border border-slate-200 px-3 py-2 text-xs disabled:bg-slate-50"
              />
            </div>
            <label className="flex items-center gap-2.5 self-end rounded-xl bg-cream-50 p-3 text-xs font-medium text-slate-700">
              <input
                type="checkbox"
                disabled={!isAdmin}
                checked={form.cert_reset_yearly}
                onChange={(e) => setForm((f) => ({ ...f, cert_reset_yearly: e.target.checked }))}
                className="h-4 w-4 accent-ksg-green-800"
              />
              Reset sequence automatically at the start of each calendar year
            </label>
          </div>
        </section>

        {/* 3. Default Certificate Dimensions, Template & Signatory */}
        <section className="rounded-2xl border border-cream-200 bg-white p-6 shadow-xs">
          <div className="mb-4 flex items-center gap-2 border-b border-slate-100 pb-3">
            <Ruler className="h-5 w-5 text-ksg-green-800" />
            <h2 className="text-base font-bold text-slate-900">Defaults & Dimensions</h2>
          </div>

          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">Default Orientation</label>
              <select
                disabled={!isAdmin}
                value={form.default_orientation}
                onChange={(e) =>
                  handlePageSizeChange(form.default_page_size, e.target.value as Orientation)
                }
                className="w-full rounded-xl border border-slate-200 px-3 py-2 text-xs disabled:bg-slate-50"
              >
                <option value="landscape">Landscape</option>
                <option value="portrait">Portrait</option>
              </select>
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">Default Page Size</label>
              <select
                disabled={!isAdmin}
                value={form.default_page_size}
                onChange={(e) =>
                  handlePageSizeChange(e.target.value as PageSize, form.default_orientation)
                }
                className="w-full rounded-xl border border-slate-200 px-3 py-2 text-xs disabled:bg-slate-50"
              >
                <option value="A4">A4 Standard</option>
                <option value="Letter">US Letter</option>
                <option value="Custom">Custom</option>
              </select>
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">Width (pt)</label>
              <input
                type="number"
                disabled={!isAdmin}
                value={Math.round(form.default_width_pt)}
                onChange={(e) =>
                  setForm((f) => ({ ...f, default_page_size: 'Custom', default_width_pt: Number(e.target.value) || 842 }))
                }
                className="w-full rounded-xl border border-slate-200 px-3 py-2 text-xs disabled:bg-slate-50"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">Height (pt)</label>
              <input
                type="number"
                disabled={!isAdmin}
                value={Math.round(form.default_height_pt)}
                onChange={(e) =>
                  setForm((f) => ({ ...f, default_page_size: 'Custom', default_height_pt: Number(e.target.value) || 595 }))
                }
                className="w-full rounded-xl border border-slate-200 px-3 py-2 text-xs disabled:bg-slate-50"
              />
            </div>
          </div>

          <div className="mt-4 grid gap-4 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">Default Certificate Template</label>
              <select
                disabled={!isAdmin}
                value={form.default_template_id}
                onChange={(e) => setForm((f) => ({ ...f, default_template_id: e.target.value }))}
                className="w-full rounded-xl border border-slate-200 px-3 py-2 text-xs disabled:bg-slate-50"
              >
                <option value="">— Select Default Template —</option>
                {templates.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.name}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">Default Authorized Signatory</label>
              <select
                disabled={!isAdmin}
                value={form.default_signatory_id}
                onChange={(e) => setForm((f) => ({ ...f, default_signatory_id: e.target.value }))}
                className="w-full rounded-xl border border-slate-200 px-3 py-2 text-xs disabled:bg-slate-50"
              >
                <option value="">— Select Default Signatory —</option>
                {signatories.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.full_name} — {s.designation}
                  </option>
                ))}
              </select>
            </div>
          </div>
        </section>

        {/* 4. QR Verification & System Preferences */}
        <section className="rounded-2xl border border-cream-200 bg-white p-6 shadow-xs">
          <div className="mb-4 flex items-center gap-2 border-b border-slate-100 pb-3">
            <QrCode className="h-5 w-5 text-ksg-gold-600" />
            <h2 className="text-base font-bold text-slate-900">QR Verification & System Preferences</h2>
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">
                Public Verification Base URL (Optional)
              </label>
              <input
                type="url"
                disabled={!isAdmin}
                value={form.verification_base_url}
                onChange={(e) => setForm((f) => ({ ...f, verification_base_url: e.target.value }))}
                placeholder={window.location.origin}
                className="w-full rounded-xl border border-slate-200 px-3.5 py-2 text-xs disabled:bg-slate-50"
              />
              <p className="mt-1 text-[11px] text-slate-500">
                Leave blank to automatically use the deployed portal domain.
              </p>
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">Default QR Code Size (px)</label>
              <input
                type="number"
                min={48}
                max={180}
                disabled={!isAdmin}
                value={form.qr_size_px}
                onChange={(e) => setForm((f) => ({ ...f, qr_size_px: Number(e.target.value) || 86 }))}
                className="w-full rounded-xl border border-slate-200 px-3.5 py-2 text-xs disabled:bg-slate-50"
              />
            </div>
          </div>

          <div className="mt-4 grid gap-3 sm:grid-cols-2">
            <label className="flex items-center gap-2.5 rounded-xl bg-cream-50 p-3.5 text-xs font-medium text-slate-700">
              <input
                type="checkbox"
                disabled={!isAdmin}
                checked={form.qr_verification_enabled}
                onChange={(e) => setForm((f) => ({ ...f, qr_verification_enabled: e.target.checked }))}
                className="h-4 w-4 accent-ksg-green-800"
              />
              Embed automatic QR verification code on generated PDFs
            </label>
            <label className="flex items-center gap-2.5 rounded-xl bg-cream-50 p-3.5 text-xs font-medium text-slate-700">
              <input
                type="checkbox"
                disabled={!isAdmin}
                checked={form.prevent_duplicate_certificates}
                onChange={(e) => setForm((f) => ({ ...f, prevent_duplicate_certificates: e.target.checked }))}
                className="h-4 w-4 accent-ksg-green-800"
              />
              Prevent accidental duplicate active certificates
            </label>
          </div>
        </section>

        {/* Quick Admin Links */}
        <div className="grid gap-4 sm:grid-cols-2">
          <Link
            to="/signatories"
            className="flex items-center justify-between rounded-2xl border border-cream-200 bg-white p-5 shadow-xs transition hover:border-ksg-green-300"
          >
            <div className="flex items-center gap-3">
              <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-ksg-green-50 text-ksg-green-800">
                <PenTool className="h-5 w-5" />
              </div>
              <div>
                <p className="text-sm font-bold text-slate-900">Authorized Signatories</p>
                <p className="text-xs text-slate-500">Manage names, designations & signature images</p>
              </div>
            </div>
            <ArrowRight className="h-4 w-4 text-ksg-green-800" />
          </Link>

          {isAdmin ? (
            <Link
              to="/users"
              className="flex items-center justify-between rounded-2xl border border-cream-200 bg-white p-5 shadow-xs transition hover:border-ksg-green-300"
            >
              <div className="flex items-center gap-3">
                <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-ksg-gold-50 text-ksg-gold-700">
                  <Users className="h-5 w-5" />
                </div>
                <div>
                  <p className="text-sm font-bold text-slate-900">ICT User Management</p>
                  <p className="text-xs text-slate-500">Provision ICT Administrators & ICT Staff accounts</p>
                </div>
              </div>
              <ArrowRight className="h-4 w-4 text-ksg-green-800" />
            </Link>
          ) : null}
        </div>

        {isAdmin ? (
          <div className="flex justify-end">
            <button
              type="submit"
              disabled={saving || uploadingLogo}
              className="inline-flex items-center gap-2 rounded-xl bg-ksg-green-800 px-6 py-3 text-sm font-bold text-white shadow-sm hover:bg-ksg-green-900 disabled:opacity-50"
            >
              <Save className="h-4 w-4" />
              {saving ? 'Saving Settings...' : 'Save System Settings'}
            </button>
          </div>
        ) : null}
      </form>
    </div>
  )
}
