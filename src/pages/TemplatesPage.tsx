import { useCallback, useEffect, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import {
  Plus,
  Search,
  Edit3,
  Copy,
  Trash2,
  FilePlus2,
  LayoutTemplate,
  Star,
  CheckCircle2,
  Lock,
} from 'lucide-react'
import { supabase } from '@/lib/supabase'
import { useAuth } from '@/contexts/AuthContext'
import { useToast } from '@/contexts/ToastContext'
import { logActivity } from '@/lib/utils'
import { cloneDesignConfig } from '@/lib/templatePresets'
import { getCachedSignatories, getCachedSync, getCachedTemplates, invalidateCache } from '@/lib/queryCache'
import { CertificateCanvas } from '@/components/certificates/CertificateCanvas'
import { ConfirmDialog } from '@/components/ui/ConfirmDialog'
import { EmptyState, LoadingSpinner, PageHeader } from '@/components/ui/SharedUI'
import type { CertificateTemplate, Signatory } from '@/types'

export function TemplatesPage() {
  const { profile, settings, isAdmin } = useAuth()
  const toast = useToast()
  const navigate = useNavigate()

  const cachedTpls = getCachedSync<CertificateTemplate[]>('templates:all')
  const [templates, setTemplates] = useState<CertificateTemplate[]>(cachedTpls || [])
  const [signatoriesMap, setSignatoriesMap] = useState<Record<string, Signatory>>(() => {
    const cachedSigs = getCachedSync<Signatory[]>('signatories:all') || []
    const m: Record<string, Signatory> = {}
    for (const s of cachedSigs) m[s.id] = s
    return m
  })
  const [loading, setLoading] = useState(!cachedTpls)
  const [search, setSearch] = useState('')
  const [categoryFilter, setCategoryFilter] = useState('all')
  const [orientationFilter, setOrientationFilter] = useState<'all' | 'landscape' | 'portrait'>('all')
  const [deleteTarget, setDeleteTarget] = useState<CertificateTemplate | null>(null)
  const [deleting, setDeleting] = useState(false)
  const [duplicatingId, setDuplicatingId] = useState<string | null>(null)

  const loadData = useCallback(
    async (forceRefresh = false) => {
      if (!forceRefresh && !getCachedSync('templates:all')) {
        setLoading(true)
      }
      try {
        const [tpls, sigs] = await Promise.all([
          getCachedTemplates(false, forceRefresh),
          getCachedSignatories(false, forceRefresh),
        ])

        setTemplates(tpls)

        const sigMap: Record<string, Signatory> = {}
        for (const s of sigs) {
          sigMap[s.id] = s
        }
        setSignatoriesMap(sigMap)
      } catch (err) {
        toast.error('Failed to load templates', err instanceof Error ? err.message : 'Database error')
      } finally {
        setLoading(false)
      }
    },
    [toast]
  )

  useEffect(() => {
    void loadData()
  }, [loadData])

  const categories = Array.from(new Set(templates.map((t) => t.category).filter(Boolean))).sort()

  const filtered = templates.filter((t) => {
    const q = search.trim().toLowerCase()
    const matchesQ =
      !q ||
      t.name.toLowerCase().includes(q) ||
      (t.description || '').toLowerCase().includes(q) ||
      t.category.toLowerCase().includes(q)
    const matchesCat = categoryFilter === 'all' || t.category === categoryFilter
    const matchesOrient = orientationFilter === 'all' || t.orientation === orientationFilter
    return matchesQ && matchesCat && matchesOrient
  })

  const handleDuplicate = async (tpl: CertificateTemplate) => {
    setDuplicatingId(tpl.id)
    try {
      const { data, error } = await supabase
        .from('certificate_templates')
        .insert({
          name: `${tpl.name} (Copy)`,
          description: tpl.description,
          category: tpl.category,
          orientation: tpl.orientation,
          page_size: tpl.page_size,
          width_pt: tpl.width_pt,
          height_pt: tpl.height_pt,
          background_color: tpl.background_color,
          background_image_path: tpl.background_image_path,
          background_image_url: tpl.background_image_url,
          border_style: tpl.border_style,
          primary_color: tpl.primary_color,
          secondary_color: tpl.secondary_color,
          accent_color: tpl.accent_color,
          design_config: cloneDesignConfig(tpl.design_config),
          default_signatory_id: tpl.default_signatory_id,
          is_default: false,
          is_active: true,
          is_staff_permitted: true,
          created_by: profile?.id || null,
          updated_by: profile?.id || null,
        })
        .select()
        .single()

      if (error) throw error

      await logActivity({
        profile,
        action: 'template.duplicated',
        entityType: 'template',
        entityId: data.id,
        description: `Duplicated certificate template "${tpl.name}" as "${data.name}"`,
      })

      toast.success('Template duplicated', `"${data.name}" is ready for editing.`)
      invalidateCache('templates:')
      await loadData(true)
    } catch (err) {
      toast.error('Duplication failed', err instanceof Error ? err.message : 'Unable to duplicate template.')
    } finally {
      setDuplicatingId(null)
    }
  }

  const handleSetDefault = async (tpl: CertificateTemplate) => {
    if (!isAdmin) return
    try {
      await supabase.from('certificate_templates').update({ is_default: false }).neq('id', tpl.id)
      const { error } = await supabase
        .from('certificate_templates')
        .update({ is_default: true })
        .eq('id', tpl.id)
      if (error) throw error

      await supabase
        .from('certificate_system_settings')
        .update({ default_template_id: tpl.id, updated_by: profile?.id || null })
        .eq('singleton_key', 'default')

      await logActivity({
        profile,
        action: 'template.default_changed',
        entityType: 'template',
        entityId: tpl.id,
        description: `Set "${tpl.name}" as the institutional default certificate template`,
      })
      toast.success('Default template updated', `"${tpl.name}" is now the default template.`)
      invalidateCache('templates:')
      await loadData(true)
    } catch (err) {
      toast.error('Update failed', err instanceof Error ? err.message : 'Unable to update default template.')
    }
  }

  const handleDelete = async () => {
    if (!deleteTarget) return
    setDeleting(true)
    try {
      const { error } = await supabase
        .from('certificate_templates')
        .delete()
        .eq('id', deleteTarget.id)
      if (error) throw error

      await logActivity({
        profile,
        action: 'template.deleted',
        entityType: 'template',
        entityId: deleteTarget.id,
        description: `Deleted certificate template "${deleteTarget.name}"`,
      })

      toast.success('Template deleted', `"${deleteTarget.name}" was permanently removed.`)
      invalidateCache('templates:')
      setDeleteTarget(null)
      await loadData(true)
    } catch (err) {
      toast.error('Delete failed', err instanceof Error ? err.message : 'Unable to delete template.')
    } finally {
      setDeleting(false)
    }
  }

  return (
    <div>
      <PageHeader
        title="Certificate Templates"
        subtitle="Design, customize, duplicate, and manage institutional certificate layouts for KSG Embu Campus ICT programmes."
        actions={
          <Link
            to="/templates/new"
            className="inline-flex items-center gap-2 rounded-xl bg-ksg-green-800 px-4 py-2.5 text-sm font-semibold text-white shadow-xs transition hover:bg-ksg-green-900"
          >
            <Plus className="h-4 w-4" />
            Create Certificate Template
          </Link>
        }
      />

      {/* Filter Bar */}
      <div className="mb-6 flex flex-col gap-3 rounded-2xl border border-cream-200 bg-white p-4 shadow-xs md:flex-row md:items-center">
        <div className="relative flex-1">
          <Search className="pointer-events-none absolute top-1/2 left-3.5 h-4 w-4 -translate-y-1/2 text-slate-400" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search templates by name, programme category, or description..."
            className="w-full rounded-xl border border-slate-200 bg-slate-50/60 py-2 pr-4 pl-10 text-sm outline-none focus:border-ksg-green-700 focus:bg-white focus:ring-3 focus:ring-ksg-green-100"
          />
        </div>
        <div className="flex flex-wrap gap-2.5">
          <select
            value={categoryFilter}
            onChange={(e) => setCategoryFilter(e.target.value)}
            className="rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm text-slate-700 outline-none focus:border-ksg-green-700"
          >
            <option value="all">All Categories</option>
            {categories.map((cat) => (
              <option key={cat} value={cat}>
                {cat}
              </option>
            ))}
          </select>
          <select
            value={orientationFilter}
            onChange={(e) => setOrientationFilter(e.target.value as 'all' | 'landscape' | 'portrait')}
            className="rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm text-slate-700 outline-none focus:border-ksg-green-700"
          >
            <option value="all">All Orientations</option>
            <option value="landscape">Landscape</option>
            <option value="portrait">Portrait</option>
          </select>
        </div>
      </div>

      {loading ? (
        <LoadingSpinner label="Loading certificate templates..." />
      ) : filtered.length === 0 ? (
        <EmptyState
          icon={<LayoutTemplate className="h-6 w-6" />}
          title="No certificate templates found"
          description={
            search || categoryFilter !== 'all'
              ? 'No templates match your current filter criteria.'
              : 'Create your first institutional certificate template using the visual designer.'
          }
          action={
            <Link
              to="/templates/new"
              className="inline-flex items-center gap-2 rounded-xl bg-ksg-green-800 px-4 py-2.5 text-sm font-semibold text-white hover:bg-ksg-green-900"
            >
              <Plus className="h-4 w-4" />
              Create New Template
            </Link>
          }
        />
      ) : (
        <div className="grid gap-6 md:grid-cols-2 xl:grid-cols-3">
          {filtered.map((tpl) => {
            const sig = tpl.default_signatory_id ? signatoriesMap[tpl.default_signatory_id] : null
            const canEdit = isAdmin || tpl.created_by === profile?.id
            // Compute crisp preview scale fitting ~320x210 box
            const previewZoom = Math.min(320 / Number(tpl.width_pt || 842), 205 / Number(tpl.height_pt || 595))

            return (
              <div
                key={tpl.id}
                className="group flex flex-col overflow-hidden rounded-2xl border border-cream-200 bg-white shadow-xs transition hover:border-ksg-green-300 hover:shadow-md"
              >
                {/* Live Miniature Canvas Preview */}
                <div className="designer-workspace-bg relative flex h-56 items-center justify-center overflow-hidden border-b border-cream-200 p-4">
                  <CertificateCanvas
                    template={tpl}
                    zoom={previewZoom}
                    institutionLogoUrl={settings?.institution_logo_url}
                    signatureUrl={sig?.signature_url}
                    data={{
                      institution_name: settings?.institution_name || 'Kenya School of Government',
                      signatory_name: sig?.full_name || 'Dr. Campus Director',
                      signatory_designation: sig?.designation || 'Director, Embu Campus',
                    }}
                  />
                  <div className="absolute top-3 left-3 flex flex-wrap gap-1.5">
                    {tpl.is_default ? (
                      <span className="inline-flex items-center gap-1 rounded-full bg-ksg-gold-500 px-2.5 py-0.5 text-[11px] font-bold text-white shadow-xs">
                        <Star className="h-3 w-3 fill-white" />
                        Default
                      </span>
                    ) : null}
                    <span className="rounded-full bg-ksg-green-900/90 px-2.5 py-0.5 text-[11px] font-semibold text-white capitalize">
                      {tpl.page_size} {tpl.orientation}
                    </span>
                  </div>
                  {!tpl.is_staff_permitted ? (
                    <span className="absolute top-3 right-3 inline-flex items-center gap-1 rounded-full bg-slate-900/85 px-2 py-0.5 text-[10px] font-semibold text-ksg-gold-200">
                      <Lock className="h-3 w-3" />
                      Admin Only
                    </span>
                  ) : null}
                </div>

                {/* Details */}
                <div className="flex flex-1 flex-col p-5">
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <span className="text-[11px] font-semibold tracking-wider text-ksg-green-700 uppercase">
                        {tpl.category}
                      </span>
                      <h3 className="mt-0.5 text-base font-bold text-slate-900">{tpl.name}</h3>
                    </div>
                    <span className="shrink-0 rounded-lg bg-cream-100 px-2.5 py-1 text-xs font-semibold text-ksg-green-900">
                      {tpl.usage_count} used
                    </span>
                  </div>

                  <p className="mt-2 line-clamp-2 text-xs leading-relaxed text-slate-600">
                    {tpl.description || 'Institutional ICT certificate template.'}
                  </p>

                  <div className="mt-4 flex flex-wrap items-center gap-2 border-t border-slate-100 pt-4 text-xs">
                    <button
                      type="button"
                      onClick={() => navigate(`/generate?templateId=${tpl.id}`)}
                      className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-xl bg-ksg-green-800 px-3 py-2 font-semibold text-white transition hover:bg-ksg-green-900"
                    >
                      <FilePlus2 className="h-3.5 w-3.5" />
                      Use Template
                    </button>

                    {canEdit ? (
                      <Link
                        to={`/templates/${tpl.id}/edit`}
                        className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-2 font-semibold text-slate-700 hover:bg-slate-50"
                        title="Open in Visual Designer"
                      >
                        <Edit3 className="h-3.5 w-3.5" />
                        Design
                      </Link>
                    ) : null}

                    <button
                      type="button"
                      onClick={() => handleDuplicate(tpl)}
                      disabled={duplicatingId === tpl.id}
                      className="inline-flex items-center justify-center rounded-xl border border-slate-200 bg-white p-2 text-slate-600 hover:bg-slate-50 hover:text-ksg-green-800 disabled:opacity-50"
                      title="Duplicate Template"
                    >
                      <Copy className="h-3.5 w-3.5" />
                    </button>

                    {isAdmin && !tpl.is_default ? (
                      <button
                        type="button"
                        onClick={() => handleSetDefault(tpl)}
                        className="inline-flex items-center justify-center rounded-xl border border-slate-200 bg-white p-2 text-slate-600 hover:bg-ksg-gold-50 hover:text-ksg-gold-700"
                        title="Set as Default Template"
                      >
                        <CheckCircle2 className="h-3.5 w-3.5" />
                      </button>
                    ) : null}

                    {isAdmin ? (
                      <button
                        type="button"
                        onClick={() => setDeleteTarget(tpl)}
                        className="inline-flex items-center justify-center rounded-xl border border-slate-200 bg-white p-2 text-slate-500 hover:border-red-200 hover:bg-red-50 hover:text-red-600"
                        title="Delete Template"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    ) : null}
                  </div>
                </div>
              </div>
            )
          })}
        </div>
      )}

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        title="Delete Certificate Template"
        description={`Are you sure you want to permanently delete "${deleteTarget?.name}"? Existing certificates previously generated with this template will remain safely preserved in the database.`}
        confirmLabel="Delete Template"
        variant="danger"
        loading={deleting}
        onConfirm={handleDelete}
        onCancel={() => setDeleteTarget(null)}
      />
    </div>
  )
}
