import { useCallback, useEffect, useMemo, useRef, useState, type ChangeEvent } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import {
  ArrowLeft,
  Save,
  Undo2,
  Redo2,
  Eye,
  Code2,
  FileDown,
  Type,
  Image as ImageIcon,
  QrCode,
  PenTool,
  Award,
  Minus,
  Square,
  Shield,
  Copy,
  Trash2,
  Lock,
  Unlock,
  ArrowUp,
  ArrowDown,
  AlignLeft,
  AlignCenter,
  AlignRight,
  Bold,
  Italic,
  Grid3X3,
  Upload,
  Sparkles,
  MoveHorizontal,
  MoveVertical,
  ZoomIn,
  ZoomOut,
  Maximize2,
} from 'lucide-react'
import { supabase } from '@/lib/supabase'
import { useAuth } from '@/contexts/AuthContext'
import { useToast } from '@/contexts/ToastContext'
import { logActivity } from '@/lib/utils'
import { uploadTemplateAsset } from '@/lib/storage'
import { invalidateCache } from '@/lib/queryCache'
import { generateCertificatePdfBytes, triggerBlobDownload } from '@/lib/pdfGenerator'
import {
  buildEmptyTemplateDraft,
  cloneDesignConfig,
  createNewElement,
  SAMPLE_PLACEHOLDER_DATA,
  TEMPLATE_PRESETS,
} from '@/lib/templatePresets'
import { CertificateCanvas } from '@/components/certificates/CertificateCanvas'
import { LoadingSpinner } from '@/components/ui/SharedUI'
import {
  PAGE_DIMENSIONS_PT,
  SUPPORTED_PLACEHOLDERS,
  type BorderStyle,
  type CanvasElement,
  type CertificateTemplate,
  type FontFamily,
  type Orientation,
  type PageSize,
  type Signatory,
  type TemplateDesignConfig,
} from '@/types'

const KSG_COLOR_SWATCHES = [
  '#0F4C2E',
  '#0B3A22',
  '#2E8B5D',
  '#C59B27',
  '#835F16',
  '#0F172A',
  '#475569',
  '#FFFFFF',
  '#FDFBF5',
  '#F5F0E4',
]

const CATEGORIES = [
  'ICT Training',
  'Executive ICT',
  'Cybersecurity',
  'Data Analytics',
  'Networking & Systems',
  'Workshops & Seminars',
  'General ICT',
  'Custom',
]

type TemplateDraft = Omit<
  CertificateTemplate,
  'id' | 'usage_count' | 'created_by' | 'updated_by' | 'created_at' | 'updated_at'
>

export function TemplateDesignerPage() {
  const { id } = useParams<{ id: string }>()
  const isEditing = Boolean(id)
  const navigate = useNavigate()
  const { profile, settings, isAdmin } = useAuth()
  const toast = useToast()

  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [testingPdf, setTestingPdf] = useState(false)
  const [uploadingAsset, setUploadingAsset] = useState(false)

  const [draft, setDraft] = useState<TemplateDraft>(() => buildEmptyTemplateDraft(TEMPLATE_PRESETS[0]))
  const [signatories, setSignatories] = useState<Signatory[]>([])
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const [rightTab, setRightTab] = useState<'element' | 'page'>('page')
  const [leftTab, setLeftTab] = useState<'add' | 'layers' | 'presets'>('add')
  const [showRawPlaceholders, setShowRawPlaceholders] = useState(false)
  const [snapToGrid, setSnapToGrid] = useState(true)
  const [zoom, setZoom] = useState(0.75)

  // Undo / Redo history for design_config
  const [history, setHistory] = useState<TemplateDesignConfig[]>([])
  const [historyIndex, setHistoryIndex] = useState(-1)

  const bgInputRef = useRef<HTMLInputElement>(null)
  const imgInputRef = useRef<HTMLInputElement>(null)
  const logoInputRef = useRef<HTMLInputElement>(null)
  const sigUploadInputRef = useRef<HTMLInputElement>(null)
  const viewportRef = useRef<HTMLDivElement>(null)

  const [customLogoPreview, setCustomLogoPreview] = useState<string | null>(null)
  const [customSigPreview, setCustomSigPreview] = useState<string | null>(null)

  const pushHistory = useCallback((config: TemplateDesignConfig) => {
    const snap = cloneDesignConfig(config)
    setHistory((prev) => {
      const sliced = prev.slice(0, historyIndex + 1)
      const next = [...sliced, snap].slice(-40)
      setHistoryIndex(next.length - 1)
      return next
    })
  }, [historyIndex])

  // Load existing template & signatories
  useEffect(() => {
    let cancelled = false
    const load = async () => {
      setLoading(true)
      try {
        const sigRes = await supabase
          .from('signatories')
          .select('*')
          .eq('is_active', true)
          .order('is_default', { ascending: false })
          .order('full_name')

        const sigList = (sigRes.data || []) as Signatory[]
        if (!cancelled) setSignatories(sigList)

        if (id) {
          const { data, error } = await supabase
            .from('certificate_templates')
            .select('*')
            .eq('id', id)
            .single()

          if (error || !data) throw error || new Error('Template not found')
          if (!cancelled) {
            const tpl = data as CertificateTemplate
            const loadedDraft: TemplateDraft = {
              name: tpl.name,
              description: tpl.description,
              category: tpl.category,
              orientation: tpl.orientation,
              page_size: tpl.page_size,
              width_pt: Number(tpl.width_pt),
              height_pt: Number(tpl.height_pt),
              background_color: tpl.background_color,
              background_image_path: tpl.background_image_path,
              background_image_url: tpl.background_image_url,
              border_style: tpl.border_style,
              primary_color: tpl.primary_color,
              secondary_color: tpl.secondary_color,
              accent_color: tpl.accent_color,
              design_config: cloneDesignConfig(tpl.design_config),
              default_signatory_id: tpl.default_signatory_id,
              is_default: tpl.is_default,
              is_active: tpl.is_active,
              is_staff_permitted: tpl.is_staff_permitted,
            }
            setDraft(loadedDraft)
            setHistory([cloneDesignConfig(loadedDraft.design_config)])
            setHistoryIndex(0)
          }
        } else {
          const defaultSigId = sigList[0]?.id || settings?.default_signatory_id || null
          const initial = buildEmptyTemplateDraft(TEMPLATE_PRESETS[0], defaultSigId)
          initial.name = 'New KSG ICT Certificate Template'
          if (!cancelled) {
            setDraft(initial)
            setHistory([cloneDesignConfig(initial.design_config)])
            setHistoryIndex(0)
          }
        }
      } catch (err) {
        toast.error('Unable to open designer', err instanceof Error ? err.message : 'Load error')
        navigate('/templates')
      } finally {
        if (!cancelled) setLoading(false)
      }
    }
    void load()
    return () => {
      cancelled = true
    }
  }, [id, navigate, settings?.default_signatory_id, toast])

  const fitCanvasToViewport = useCallback(() => {
    const vp = viewportRef.current
    if (!vp) return
    const availW = Math.max(320, vp.clientWidth - 64)
    const availH = Math.max(280, vp.clientHeight - 64)
    const fit = Math.min(availW / draft.width_pt, availH / draft.height_pt, 1.05)
    setZoom(Math.max(0.35, Math.round(fit * 100) / 100))
  }, [draft.width_pt, draft.height_pt])

  useEffect(() => {
    if (!loading) {
      const t = window.setTimeout(fitCanvasToViewport, 80)
      return () => window.clearTimeout(t)
    }
  }, [loading, fitCanvasToViewport])

  const selectedElement = useMemo(
    () => draft.design_config.elements.find((e) => e.id === selectedId) || null,
    [draft.design_config.elements, selectedId]
  )

  const activeSignatory = useMemo(
    () => signatories.find((s) => s.id === draft.default_signatory_id) || signatories[0] || null,
    [signatories, draft.default_signatory_id]
  )

  const handleSelectElement = useCallback((elId: string | null) => {
    setSelectedId(elId)
    if (elId) setRightTab('element')
  }, [])

  const updateElements = useCallback(
    (updater: (prev: CanvasElement[]) => CanvasElement[], commitHistory = true) => {
      setDraft((prev) => {
        const nextElements = updater(prev.design_config.elements)
        const nextConfig: TemplateDesignConfig = {
          ...prev.design_config,
          elements: nextElements,
        }
        if (commitHistory) {
          const snap = cloneDesignConfig(nextConfig)
          setHistory((hPrev) => {
            const next = [...hPrev.slice(0, historyIndex + 1), snap].slice(-40)
            setHistoryIndex(next.length - 1)
            return next
          })
        }
        return { ...prev, design_config: nextConfig }
      })
    },
    [historyIndex]
  )

  const handleUpdateElement = useCallback(
    (elId: string, patch: Partial<CanvasElement>, commitHistory = true) => {
      updateElements(
        (els) => els.map((e) => (e.id === elId ? { ...e, ...patch } : e)),
        commitHistory
      )
    },
    [updateElements]
  )

  const handleAddElement = (
    type: CanvasElement['type'],
    overrides?: Partial<CanvasElement>
  ) => {
    const el = createNewElement(type, draft.width_pt, draft.height_pt, overrides)
    updateElements((els) => [...els, el], true)
    setSelectedId(el.id)
    setRightTab('element')
  }

  const handleDuplicateSelected = useCallback(() => {
    if (!selectedElement) return
    const copy: CanvasElement = {
      ...selectedElement,
      id: `el-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      label: `${selectedElement.label} Copy`,
      x: Math.min(draft.width_pt - 40, selectedElement.x + 16),
      y: Math.min(draft.height_pt - 20, selectedElement.y + 16),
    }
    updateElements((els) => [...els, copy], true)
    setSelectedId(copy.id)
  }, [selectedElement, draft.width_pt, draft.height_pt, updateElements])

  const handleDeleteSelected = useCallback(() => {
    if (!selectedId) return
    updateElements((els) => els.filter((e) => e.id !== selectedId), true)
    setSelectedId(null)
    setRightTab('page')
  }, [selectedId, updateElements])

  const handleMoveLayer = (elId: string, direction: 'up' | 'down') => {
    updateElements((els) => {
      const idx = els.findIndex((e) => e.id === elId)
      if (idx === -1) return els
      const targetIdx = direction === 'up' ? idx + 1 : idx - 1
      if (targetIdx < 0 || targetIdx >= els.length) return els
      const next = [...els]
      const [moved] = next.splice(idx, 1)
      next.splice(targetIdx, 0, moved)
      return next
    }, true)
  }

  const handleUndo = useCallback(() => {
    if (historyIndex <= 0) return
    const nextIdx = historyIndex - 1
    setHistoryIndex(nextIdx)
    setDraft((prev) => ({
      ...prev,
      design_config: cloneDesignConfig(history[nextIdx]),
    }))
  }, [history, historyIndex])

  const handleRedo = useCallback(() => {
    if (historyIndex >= history.length - 1) return
    const nextIdx = historyIndex + 1
    setHistoryIndex(nextIdx)
    setDraft((prev) => ({
      ...prev,
      design_config: cloneDesignConfig(history[nextIdx]),
    }))
  }, [history, historyIndex])

  // Keyboard shortcuts (Arrows, Delete, Ctrl+Z, Ctrl+Y, Ctrl+D)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement)?.tagName
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return

      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') {
        e.preventDefault()
        if (e.shiftKey) handleRedo()
        else handleUndo()
        return
      }
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'y') {
        e.preventDefault()
        handleRedo()
        return
      }
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'd' && selectedElement) {
        e.preventDefault()
        handleDuplicateSelected()
        return
      }
      if ((e.key === 'Delete' || e.key === 'Backspace') && selectedElement && !selectedElement.locked) {
        e.preventDefault()
        handleDeleteSelected()
        return
      }
      if (selectedElement && !selectedElement.locked) {
        const step = e.shiftKey ? 10 : 1
        if (e.key === 'ArrowLeft') {
          e.preventDefault()
          handleUpdateElement(selectedElement.id, { x: Math.max(0, selectedElement.x - step) }, true)
        } else if (e.key === 'ArrowRight') {
          e.preventDefault()
          handleUpdateElement(selectedElement.id, { x: Math.min(draft.width_pt - 10, selectedElement.x + step) }, true)
        } else if (e.key === 'ArrowUp') {
          e.preventDefault()
          handleUpdateElement(selectedElement.id, { y: Math.max(0, selectedElement.y - step) }, true)
        } else if (e.key === 'ArrowDown') {
          e.preventDefault()
          handleUpdateElement(selectedElement.id, { y: Math.min(draft.height_pt - 10, selectedElement.y + step) }, true)
        }
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [
    selectedElement,
    draft.width_pt,
    draft.height_pt,
    handleUndo,
    handleRedo,
    handleDuplicateSelected,
    handleDeleteSelected,
    handleUpdateElement,
  ])

  const handlePageSizeOrOrientation = (nextPageSize: PageSize, nextOrientation: Orientation) => {
    if (nextPageSize !== 'Custom') {
      const [w, h] = PAGE_DIMENSIONS_PT[nextPageSize][nextOrientation]
      setDraft((prev) => ({
        ...prev,
        page_size: nextPageSize,
        orientation: nextOrientation,
        width_pt: w,
        height_pt: h,
      }))
    } else {
      setDraft((prev) => {
        const swap = prev.orientation !== nextOrientation
        return {
          ...prev,
          page_size: 'Custom',
          orientation: nextOrientation,
          width_pt: swap ? prev.height_pt : prev.width_pt,
          height_pt: swap ? prev.width_pt : prev.height_pt,
        }
      })
    }
  }

  const handleUploadBackground = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0]
    if (!file) return
    setUploadingAsset(true)
    try {
      const { path, publicUrl } = await uploadTemplateAsset('backgrounds', file)
      setDraft((prev) => ({
        ...prev,
        background_image_path: path,
        background_image_url: publicUrl,
      }))
      toast.success('Background uploaded', 'Your custom certificate design background is applied.')
    } catch (err) {
      toast.error('Upload failed', err instanceof Error ? err.message : 'Unable to upload background.')
    } finally {
      setUploadingAsset(false)
      e.target.value = ''
    }
  }

  const handleUploadCustomImage = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0]
    if (!file) return
    setUploadingAsset(true)
    try {
      const { path, publicUrl } = await uploadTemplateAsset('elements', file)
      if (selectedElement && selectedElement.type === 'image') {
        handleUpdateElement(selectedElement.id, { imageUrl: publicUrl, imagePath: path }, true)
      } else {
        handleAddElement('image', {
          label: file.name.replace(/\.[^.]+$/, ''),
          imageUrl: publicUrl,
          imagePath: path,
        })
      }
      toast.success('Image added', 'Uploaded image placed onto the certificate canvas.')
    } catch (err) {
      toast.error('Upload failed', err instanceof Error ? err.message : 'Unable to upload image.')
    } finally {
      setUploadingAsset(false)
      e.target.value = ''
    }
  }

  const handleUploadInstitutionalLogo = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0]
    if (!file) return
    setUploadingAsset(true)
    try {
      const { path, publicUrl } = await uploadTemplateAsset('logos', file)
      setCustomLogoPreview(publicUrl)
      if (isAdmin) {
        await supabase
          .from('certificate_system_settings')
          .update({
            institution_logo_path: path,
            institution_logo_url: publicUrl,
            updated_by: profile?.id || null,
          })
          .eq('singleton_key', 'default')
        toast.success('Institutional logo updated', 'Logo uploaded and saved to institutional settings.')
      } else {
        // Non-admins can place the uploaded logo as a custom image on this template
        handleAddElement('image', { label: 'Uploaded Logo', imageUrl: publicUrl, imagePath: path, width: 74, height: 74 })
        toast.success('Logo added to template', 'Logo placed onto this certificate template.')
      }
    } catch (err) {
      toast.error('Logo upload failed', err instanceof Error ? err.message : 'Upload error')
    } finally {
      setUploadingAsset(false)
      e.target.value = ''
    }
  }

  const handleUploadSignatureImage = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0]
    if (!file) return
    setUploadingAsset(true)
    try {
      const { path, publicUrl } = await uploadTemplateAsset('signatures', file)
      setCustomSigPreview(publicUrl)
      if (isAdmin && activeSignatory) {
        await supabase
          .from('signatories')
          .update({ signature_path: path, signature_url: publicUrl })
          .eq('id', activeSignatory.id)
        setSignatories((prev) =>
          prev.map((s) =>
            s.id === activeSignatory.id ? { ...s, signature_path: path, signature_url: publicUrl } : s
          )
        )
        toast.success('Signature updated', `Uploaded signature linked to ${activeSignatory.full_name}.`)
      } else {
        handleAddElement('image', { label: 'Uploaded Signature', imageUrl: publicUrl, imagePath: path, width: 170, height: 52 })
        toast.success('Signature placed', 'Uploaded signature image added onto the template.')
      }
    } catch (err) {
      toast.error('Signature upload failed', err instanceof Error ? err.message : 'Upload error')
    } finally {
      setUploadingAsset(false)
      e.target.value = ''
    }
  }

  const handleApplyPreset = (presetKey: string) => {
    const preset = TEMPLATE_PRESETS.find((p) => p.key === presetKey)
    if (!preset) return
    const nextConfig = cloneDesignConfig(preset.design_config)
    setDraft((prev) => ({
      ...prev,
      orientation: preset.orientation,
      page_size: preset.page_size,
      width_pt: preset.width_pt,
      height_pt: preset.height_pt,
      background_color: preset.background_color,
      border_style: preset.border_style,
      primary_color: preset.primary_color,
      secondary_color: preset.secondary_color,
      accent_color: preset.accent_color,
      design_config: nextConfig,
    }))
    pushHistory(nextConfig)
    setSelectedId(null)
    toast.info('Preset loaded', `Applied "${preset.label}" layout.`)
  }

  const handleTestPdf = async () => {
    setTestingPdf(true)
    try {
      const sampleData = {
        ...SAMPLE_PLACEHOLDER_DATA,
        institution_name: settings?.institution_name || 'Kenya School of Government',
        signatory_name: activeSignatory?.full_name || SAMPLE_PLACEHOLDER_DATA.signatory_name,
        signatory_designation: activeSignatory?.designation || SAMPLE_PLACEHOLDER_DATA.signatory_designation,
      }
      const bytes = await generateCertificatePdfBytes({
        template: draft,
        data: sampleData,
        verificationUrl: `${window.location.origin}/verify/${sampleData.certificate_number}`,
        institutionLogoUrl: customLogoPreview || settings?.institution_logo_url,
        signatureUrl: customSigPreview || activeSignatory?.signature_url,
        qrEnabled: settings?.qr_verification_enabled ?? true,
      })
      const copy = new Uint8Array(bytes.byteLength)
      copy.set(bytes)
      triggerBlobDownload(
        new Blob([copy.buffer], { type: 'application/pdf' }),
        `PREVIEW-${draft.name.replace(/[^a-zA-Z0-9]+/g, '_')}.pdf`
      )
      toast.success('Sample PDF generated', 'Inspect the downloaded PDF to verify exact print layout.')
    } catch (err) {
      toast.error('PDF preview failed', err instanceof Error ? err.message : 'Unable to generate PDF.')
    } finally {
      setTestingPdf(false)
    }
  }

  const handleSaveTemplate = async () => {
    if (!draft.name.trim()) {
      toast.warning('Template name required', 'Please enter a name for this certificate template.')
      return
    }
    setSaving(true)
    try {
      const payload = {
        name: draft.name.trim(),
        description: draft.description?.trim() || null,
        category: draft.category || 'General ICT',
        orientation: draft.orientation,
        page_size: draft.page_size,
        width_pt: Number(draft.width_pt),
        height_pt: Number(draft.height_pt),
        background_color: draft.background_color,
        background_image_path: draft.background_image_path,
        background_image_url: draft.background_image_url,
        border_style: draft.border_style,
        primary_color: draft.primary_color,
        secondary_color: draft.secondary_color,
        accent_color: draft.accent_color,
        design_config: draft.design_config,
        default_signatory_id: draft.default_signatory_id || null,
        is_default: isAdmin ? draft.is_default : false,
        is_active: draft.is_active,
        is_staff_permitted: isAdmin ? draft.is_staff_permitted : true,
        updated_by: profile?.id || null,
      }

      if (isEditing && id) {
        if (isAdmin && draft.is_default) {
          await supabase.from('certificate_templates').update({ is_default: false }).neq('id', id)
        }
        const { error } = await supabase.from('certificate_templates').update(payload).eq('id', id)
        if (error) throw error

        await logActivity({
          profile,
          action: 'template.updated',
          entityType: 'template',
          entityId: id,
          description: `Updated certificate template "${payload.name}"`,
        })
        toast.success('Template saved', `"${payload.name}" changes have been saved.`)
        invalidateCache('templates:')
      } else {
        if (isAdmin && draft.is_default) {
          await supabase.from('certificate_templates').update({ is_default: false }).neq('id', '00000000-0000-0000-0000-000000000000')
        }
        const { data, error } = await supabase
          .from('certificate_templates')
          .insert({ ...payload, created_by: profile?.id || null })
          .select()
          .single()
        if (error) throw error

        await logActivity({
          profile,
          action: 'template.created',
          entityType: 'template',
          entityId: data.id,
          description: `Created new certificate template "${payload.name}"`,
        })
        toast.success('Template created', `"${payload.name}" is now available for certificate generation.`)
        invalidateCache('templates:')
        navigate(`/templates/${data.id}/edit`, { replace: true })
      }
    } catch (err) {
      toast.error('Save failed', err instanceof Error ? err.message : 'Unable to save certificate template.')
    } finally {
      setSaving(false)
    }
  }

  if (loading) {
    return <LoadingSpinner label="Opening Certificate Template Designer..." />
  }

  const liveSampleData = {
    ...SAMPLE_PLACEHOLDER_DATA,
    institution_name: settings?.institution_name || 'Kenya School of Government',
    signatory_name: activeSignatory?.full_name || SAMPLE_PLACEHOLDER_DATA.signatory_name,
    signatory_designation: activeSignatory?.designation || SAMPLE_PLACEHOLDER_DATA.signatory_designation,
  }

  return (
    <div className="-m-4 flex h-[calc(100vh-4rem)] flex-col overflow-hidden bg-cream-50 sm:-m-6 lg:-m-8">
      {/* Hidden File Inputs */}
      <input ref={bgInputRef} type="file" accept="image/png,image/jpeg,image/webp" onChange={handleUploadBackground} className="hidden" />
      <input ref={imgInputRef} type="file" accept="image/png,image/jpeg,image/webp,image/svg+xml" onChange={handleUploadCustomImage} className="hidden" />
      <input ref={logoInputRef} type="file" accept="image/png,image/jpeg,image/webp,image/svg+xml" onChange={handleUploadInstitutionalLogo} className="hidden" />
      <input ref={sigUploadInputRef} type="file" accept="image/png,image/jpeg,image/webp" onChange={handleUploadSignatureImage} className="hidden" />

      {/* Top Designer Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-cream-200 bg-white px-4 py-2.5 shadow-2xs">
        <div className="flex items-center gap-3 min-w-0">
          <Link
            to="/templates"
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            Templates
          </Link>
          <input
            type="text"
            value={draft.name}
            onChange={(e) => setDraft((p) => ({ ...p, name: e.target.value }))}
            placeholder="Template name..."
            className="w-56 rounded-lg border border-transparent bg-cream-50 px-2.5 py-1 text-sm font-bold text-ksg-green-950 outline-none hover:border-slate-200 focus:border-ksg-green-700 focus:bg-white sm:w-72"
          />
        </div>

        {/* Center Controls */}
        <div className="flex flex-wrap items-center gap-1.5">
          <div className="flex items-center rounded-lg border border-slate-200 bg-slate-50 p-0.5">
            <button
              type="button"
              onClick={handleUndo}
              disabled={historyIndex <= 0}
              className="rounded-md p-1.5 text-slate-600 hover:bg-white disabled:opacity-35"
              title="Undo (Ctrl+Z)"
            >
              <Undo2 className="h-4 w-4" />
            </button>
            <button
              type="button"
              onClick={handleRedo}
              disabled={historyIndex >= history.length - 1}
              className="rounded-md p-1.5 text-slate-600 hover:bg-white disabled:opacity-35"
              title="Redo (Ctrl+Y)"
            >
              <Redo2 className="h-4 w-4" />
            </button>
          </div>

          <div className="flex items-center rounded-lg border border-slate-200 bg-slate-50 p-0.5">
            <button
              type="button"
              onClick={() => setZoom((z) => Math.max(0.3, Math.round((z - 0.1) * 100) / 100))}
              className="rounded-md p-1.5 text-slate-600 hover:bg-white"
              title="Zoom Out"
            >
              <ZoomOut className="h-3.5 w-3.5" />
            </button>
            <span className="px-2 text-xs font-semibold text-slate-700">{Math.round(zoom * 100)}%</span>
            <button
              type="button"
              onClick={() => setZoom((z) => Math.min(1.5, Math.round((z + 0.1) * 100) / 100))}
              className="rounded-md p-1.5 text-slate-600 hover:bg-white"
              title="Zoom In"
            >
              <ZoomIn className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              onClick={fitCanvasToViewport}
              className="rounded-md p-1.5 text-slate-600 hover:bg-white"
              title="Fit to Screen"
            >
              <Maximize2 className="h-3.5 w-3.5" />
            </button>
          </div>

          <button
            type="button"
            onClick={() => setSnapToGrid((v) => !v)}
            className={`inline-flex items-center gap-1 rounded-lg border px-2.5 py-1.5 text-xs font-semibold ${
              snapToGrid
                ? 'border-ksg-green-300 bg-ksg-green-50 text-ksg-green-800'
                : 'border-slate-200 bg-white text-slate-600'
            }`}
            title="Toggle 4pt snap grid & center guides"
          >
            <Grid3X3 className="h-3.5 w-3.5" />
            Snap
          </button>

          <button
            type="button"
            onClick={() => setShowRawPlaceholders((v) => !v)}
            className={`inline-flex items-center gap-1 rounded-lg border px-2.5 py-1.5 text-xs font-semibold ${
              showRawPlaceholders
                ? 'border-ksg-gold-400 bg-ksg-gold-50 text-ksg-gold-800'
                : 'border-slate-200 bg-white text-slate-700'
            }`}
          >
            {showRawPlaceholders ? <Code2 className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
            {showRawPlaceholders ? 'Placeholders' : 'Live Preview'}
          </button>
        </div>

        {/* Right Actions */}
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={handleTestPdf}
            disabled={testingPdf}
            className="inline-flex items-center gap-1.5 rounded-xl border border-ksg-green-300 bg-ksg-green-50 px-3 py-1.5 text-xs font-semibold text-ksg-green-900 hover:bg-ksg-green-100 disabled:opacity-50"
          >
            <FileDown className="h-3.5 w-3.5" />
            {testingPdf ? 'Rendering...' : 'Test PDF'}
          </button>
          <button
            type="button"
            onClick={handleSaveTemplate}
            disabled={saving}
            className="inline-flex items-center gap-1.5 rounded-xl bg-ksg-green-800 px-4 py-1.5 text-xs font-semibold text-white shadow-xs hover:bg-ksg-green-900 disabled:opacity-50"
          >
            <Save className="h-3.5 w-3.5" />
            {saving ? 'Saving...' : isEditing ? 'Save Changes' : 'Save Template'}
          </button>
        </div>
      </div>

      {/* Main 3-Pane Designer Body */}
      <div className="flex min-h-0 flex-1 overflow-hidden">
        {/* LEFT TOOLBOX SIDEBAR */}
        <aside className="flex w-64 shrink-0 flex-col border-r border-cream-200 bg-white">
          <div className="grid grid-cols-3 border-b border-slate-100 p-1.5 text-xs font-semibold">
            {(['add', 'layers', 'presets'] as const).map((tab) => (
              <button
                key={tab}
                type="button"
                onClick={() => setLeftTab(tab)}
                className={`rounded-lg py-1.5 capitalize transition ${
                  leftTab === tab
                    ? 'bg-ksg-green-800 text-white'
                    : 'text-slate-600 hover:bg-slate-100'
                }`}
              >
                {tab}
              </button>
            ))}
          </div>

          <div className="flex-1 overflow-y-auto p-3.5">
            {leftTab === 'add' ? (
              <div className="space-y-5">
                <div>
                  <p className="mb-2 text-[11px] font-bold tracking-wider text-slate-400 uppercase">
                    Canvas Elements
                  </p>
                  <div className="grid grid-cols-2 gap-2">
                    <button
                      type="button"
                      onClick={() => handleAddElement('text')}
                      className="flex flex-col items-center gap-1.5 rounded-xl border border-slate-200 bg-cream-50/60 p-2.5 text-xs font-semibold text-slate-700 hover:border-ksg-green-400 hover:bg-ksg-green-50"
                    >
                      <Type className="h-4 w-4 text-ksg-green-800" />
                      Text Box
                    </button>
                    <button
                      type="button"
                      onClick={() => handleAddElement('logo')}
                      className="flex flex-col items-center gap-1.5 rounded-xl border border-slate-200 bg-cream-50/60 p-2.5 text-xs font-semibold text-slate-700 hover:border-ksg-green-400 hover:bg-ksg-green-50"
                    >
                      <Shield className="h-4 w-4 text-ksg-green-800" />
                      KSG Logo
                    </button>
                    <button
                      type="button"
                      onClick={() => handleAddElement('signature')}
                      className="flex flex-col items-center gap-1.5 rounded-xl border border-slate-200 bg-cream-50/60 p-2.5 text-xs font-semibold text-slate-700 hover:border-ksg-green-400 hover:bg-ksg-green-50"
                    >
                      <PenTool className="h-4 w-4 text-ksg-green-800" />
                      Signature
                    </button>
                    <button
                      type="button"
                      onClick={() => handleAddElement('qr')}
                      className="flex flex-col items-center gap-1.5 rounded-xl border border-slate-200 bg-cream-50/60 p-2.5 text-xs font-semibold text-slate-700 hover:border-ksg-green-400 hover:bg-ksg-green-50"
                    >
                      <QrCode className="h-4 w-4 text-ksg-green-800" />
                      QR Code
                    </button>
                    <button
                      type="button"
                      onClick={() => handleAddElement('seal')}
                      className="flex flex-col items-center gap-1.5 rounded-xl border border-slate-200 bg-cream-50/60 p-2.5 text-xs font-semibold text-slate-700 hover:border-ksg-gold-400 hover:bg-ksg-gold-50"
                    >
                      <Award className="h-4 w-4 text-ksg-gold-600" />
                      Gold Seal
                    </button>
                    <button
                      type="button"
                      onClick={() => handleAddElement('divider')}
                      className="flex flex-col items-center gap-1.5 rounded-xl border border-slate-200 bg-cream-50/60 p-2.5 text-xs font-semibold text-slate-700 hover:border-ksg-gold-400 hover:bg-ksg-gold-50"
                    >
                      <Minus className="h-4 w-4 text-ksg-gold-600" />
                      Divider Line
                    </button>
                    <button
                      type="button"
                      onClick={() => handleAddElement('rect')}
                      className="flex flex-col items-center gap-1.5 rounded-xl border border-slate-200 bg-cream-50/60 p-2.5 text-xs font-semibold text-slate-700 hover:border-ksg-green-400 hover:bg-ksg-green-50"
                    >
                      <Square className="h-4 w-4 text-ksg-green-800" />
                      Banner / Box
                    </button>
                    <button
                      type="button"
                      onClick={() => imgInputRef.current?.click()}
                      disabled={uploadingAsset}
                      className="flex flex-col items-center gap-1.5 rounded-xl border border-slate-200 bg-cream-50/60 p-2.5 text-xs font-semibold text-slate-700 hover:border-ksg-green-400 hover:bg-ksg-green-50 disabled:opacity-50"
                    >
                      <ImageIcon className="h-4 w-4 text-ksg-green-800" />
                      Upload Image
                    </button>
                  </div>
                </div>

                {/* Quick Media Uploads */}
                <div>
                  <p className="mb-2 text-[11px] font-bold tracking-wider text-slate-400 uppercase">
                    Quick Uploads
                  </p>
                  <div className="space-y-1.5">
                    <button
                      type="button"
                      onClick={() => bgInputRef.current?.click()}
                      disabled={uploadingAsset}
                      className="flex w-full items-center gap-2 rounded-lg border border-dashed border-ksg-green-300 bg-ksg-green-50/60 px-3 py-2 text-xs font-semibold text-ksg-green-900 hover:bg-ksg-green-50"
                    >
                      <Upload className="h-3.5 w-3.5" />
                      Upload Certificate Background
                    </button>
                    <button
                      type="button"
                      onClick={() => logoInputRef.current?.click()}
                      disabled={uploadingAsset}
                      className="flex w-full items-center gap-2 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50"
                    >
                      <Upload className="h-3.5 w-3.5 text-ksg-green-700" />
                      Upload Institutional Logo
                    </button>
                    <button
                      type="button"
                      onClick={() => sigUploadInputRef.current?.click()}
                      disabled={uploadingAsset}
                      className="flex w-full items-center gap-2 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50"
                    >
                      <Upload className="h-3.5 w-3.5 text-ksg-gold-600" />
                      Upload Authorized Signature
                    </button>
                  </div>
                </div>

                {/* Dynamic Placeholders */}
                <div>
                  <p className="mb-1 text-[11px] font-bold tracking-wider text-slate-400 uppercase">
                    Dynamic Placeholders
                  </p>
                  <p className="mb-2 text-[11px] text-slate-500">
                    Click to add a new dynamic placeholder field onto the certificate:
                  </p>
                  <div className="space-y-1">
                    {SUPPORTED_PLACEHOLDERS.map((ph) => (
                      <button
                        key={ph.token}
                        type="button"
                        onClick={() =>
                          handleAddElement('text', {
                            label: ph.label,
                            text: ph.token,
                            fontSize: ph.key === 'recipient_name' || ph.key === 'certificate_title' ? 28 : 14,
                            fontFamily: ph.key === 'certificate_number' ? 'Courier' : 'Times',
                          })
                        }
                        className="flex w-full items-center justify-between rounded-lg border border-slate-100 bg-cream-50/70 px-2.5 py-1.5 text-left transition hover:border-ksg-green-300 hover:bg-ksg-green-50"
                      >
                        <span className="truncate text-xs font-medium text-slate-700">{ph.label}</span>
                        <code className="ml-1 shrink-0 rounded bg-white px-1.5 py-0.5 text-[9.5px] font-semibold text-ksg-green-800">
                          {`{{...}}`}
                        </code>
                      </button>
                    ))}
                  </div>
                </div>
              </div>
            ) : null}

            {leftTab === 'layers' ? (
              <div className="space-y-1.5">
                <p className="mb-2 text-[11px] font-bold tracking-wider text-slate-400 uppercase">
                  Canvas Layers ({draft.design_config.elements.length})
                </p>
                {[...draft.design_config.elements].reverse().map((el) => {
                  const isSel = el.id === selectedId
                  return (
                    <div
                      key={el.id}
                      onClick={() => handleSelectElement(el.id)}
                      className={`flex cursor-pointer items-center justify-between gap-1.5 rounded-xl border px-2.5 py-2 text-xs transition ${
                        isSel
                          ? 'border-ksg-green-700 bg-ksg-green-50 font-semibold text-ksg-green-950'
                          : 'border-slate-100 bg-white text-slate-700 hover:bg-slate-50'
                      }`}
                    >
                      <span className="truncate">{el.label || el.type}</span>
                      <div className="flex shrink-0 items-center gap-0.5">
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation()
                            handleMoveLayer(el.id, 'up')
                          }}
                          className="rounded p-1 hover:bg-white"
                          title="Bring Forward"
                        >
                          <ArrowUp className="h-3 w-3" />
                        </button>
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation()
                            handleMoveLayer(el.id, 'down')
                          }}
                          className="rounded p-1 hover:bg-white"
                          title="Send Backward"
                        >
                          <ArrowDown className="h-3 w-3" />
                        </button>
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation()
                            handleUpdateElement(el.id, { locked: !el.locked }, true)
                          }}
                          className="rounded p-1 hover:bg-white"
                          title={el.locked ? 'Unlock' : 'Lock'}
                        >
                          {el.locked ? <Lock className="h-3 w-3 text-ksg-gold-700" /> : <Unlock className="h-3 w-3 text-slate-400" />}
                        </button>
                      </div>
                    </div>
                  )
                })}
              </div>
            ) : null}

            {leftTab === 'presets' ? (
              <div className="space-y-3">
                <p className="text-[11px] font-bold tracking-wider text-slate-400 uppercase">
                  Starter Layouts
                </p>
                {TEMPLATE_PRESETS.map((preset) => (
                  <div
                    key={preset.key}
                    className="rounded-xl border border-slate-200 bg-cream-50/60 p-3 transition hover:border-ksg-green-400"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <p className="text-xs font-bold text-slate-900">{preset.label}</p>
                      <span className="rounded bg-white px-1.5 py-0.5 text-[10px] font-semibold text-ksg-green-800 capitalize">
                        {preset.orientation}
                      </span>
                    </div>
                    <p className="mt-1 text-[11px] leading-relaxed text-slate-600">{preset.description}</p>
                    <button
                      type="button"
                      onClick={() => handleApplyPreset(preset.key)}
                      className="mt-2.5 inline-flex w-full items-center justify-center gap-1.5 rounded-lg bg-white px-2.5 py-1.5 text-xs font-semibold text-ksg-green-800 ring-1 ring-ksg-green-200 hover:bg-ksg-green-50"
                    >
                      <Sparkles className="h-3.5 w-3.5 text-ksg-gold-600" />
                      Apply Preset
                    </button>
                  </div>
                ))}
              </div>
            ) : null}
          </div>
        </aside>

        {/* CENTER ARTBOARD WORKSPACE */}
        <div
          ref={viewportRef}
          className="designer-workspace-bg flex min-w-0 flex-1 items-center justify-center overflow-auto p-8"
        >
          <CertificateCanvas
            template={draft}
            data={liveSampleData}
            showRawPlaceholders={showRawPlaceholders}
            institutionLogoUrl={customLogoPreview || settings?.institution_logo_url}
            signatureUrl={customSigPreview || activeSignatory?.signature_url}
            qrEnabled={settings?.qr_verification_enabled ?? true}
            zoom={zoom}
            interactive
            snapToGrid={snapToGrid}
            selectedElementId={selectedId}
            onSelectElement={handleSelectElement}
            onUpdateElement={handleUpdateElement}
          />
        </div>

        {/* RIGHT INSPECTOR PANEL */}
        <aside className="flex w-80 shrink-0 flex-col border-l border-cream-200 bg-white">
          <div className="grid grid-cols-2 border-b border-slate-100 p-1.5 text-xs font-semibold">
            <button
              type="button"
              onClick={() => setRightTab('element')}
              className={`rounded-lg py-1.5 transition ${
                rightTab === 'element'
                  ? 'bg-ksg-green-800 text-white'
                  : 'text-slate-600 hover:bg-slate-100'
              }`}
            >
              Element Inspector
            </button>
            <button
              type="button"
              onClick={() => setRightTab('page')}
              className={`rounded-lg py-1.5 transition ${
                rightTab === 'page'
                  ? 'bg-ksg-green-800 text-white'
                  : 'text-slate-600 hover:bg-slate-100'
              }`}
            >
              Page & Style
            </button>
          </div>

          <div className="flex-1 overflow-y-auto p-4">
            {rightTab === 'element' ? (
              selectedElement ? (
                <div className="space-y-4">
                  <div className="flex items-center justify-between gap-2 border-b border-slate-100 pb-3">
                    <div>
                      <span className="text-[10px] font-bold tracking-wider text-ksg-green-700 uppercase">
                        {selectedElement.type} element
                      </span>
                      <input
                        type="text"
                        value={selectedElement.label}
                        onChange={(e) => handleUpdateElement(selectedElement.id, { label: e.target.value }, false)}
                        className="mt-0.5 block w-full rounded border border-transparent bg-transparent text-sm font-bold text-slate-900 outline-none focus:border-slate-200 focus:bg-slate-50"
                      />
                    </div>
                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        onClick={handleDuplicateSelected}
                        className="rounded-lg border border-slate-200 p-1.5 text-slate-600 hover:bg-slate-50"
                        title="Duplicate (Ctrl+D)"
                      >
                        <Copy className="h-3.5 w-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={handleDeleteSelected}
                        className="rounded-lg border border-red-200 p-1.5 text-red-600 hover:bg-red-50"
                        title="Delete Element"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>

                  {/* Text Controls */}
                  {selectedElement.type === 'text' ? (
                    <div className="space-y-3.5">
                      <div>
                        <label className="mb-1 block text-xs font-semibold text-slate-700">
                          Text Content
                        </label>
                        <textarea
                          rows={3}
                          value={selectedElement.text || ''}
                          onChange={(e) => handleUpdateElement(selectedElement.id, { text: e.target.value }, false)}
                          className="w-full rounded-xl border border-slate-200 p-2.5 text-xs outline-none focus:border-ksg-green-700 focus:ring-2 focus:ring-ksg-green-100"
                        />
                        <div className="mt-1.5 flex flex-wrap gap-1">
                          {SUPPORTED_PLACEHOLDERS.slice(0, 6).map((ph) => (
                            <button
                              key={ph.token}
                              type="button"
                              onClick={() =>
                                handleUpdateElement(
                                  selectedElement.id,
                                  { text: `${selectedElement.text || ''}${selectedElement.text ? ' ' : ''}${ph.token}` },
                                  true
                                )
                              }
                              className="rounded-md bg-ksg-green-50 px-1.5 py-0.5 text-[10px] font-semibold text-ksg-green-800 hover:bg-ksg-green-100"
                            >
                              +{ph.key}
                            </button>
                          ))}
                        </div>
                      </div>

                      <div className="grid grid-cols-2 gap-2.5">
                        <div>
                          <label className="mb-1 block text-xs font-semibold text-slate-700">Font</label>
                          <select
                            value={selectedElement.fontFamily || 'Times'}
                            onChange={(e) =>
                              handleUpdateElement(selectedElement.id, { fontFamily: e.target.value as FontFamily }, true)
                            }
                            className="w-full rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs outline-none focus:border-ksg-green-700"
                          >
                            <option value="Times">Times Serif (Formal)</option>
                            <option value="Helvetica">Helvetica Sans (Modern)</option>
                            <option value="Courier">Courier Mono (Codes)</option>
                          </select>
                        </div>
                        <div>
                          <label className="mb-1 block text-xs font-semibold text-slate-700">Size (pt)</label>
                          <input
                            type="number"
                            min={6}
                            max={96}
                            value={selectedElement.fontSize || 14}
                            onChange={(e) =>
                              handleUpdateElement(selectedElement.id, { fontSize: Number(e.target.value) || 14 }, true)
                            }
                            className="w-full rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs outline-none focus:border-ksg-green-700"
                          />
                        </div>
                      </div>

                      {/* Weight, Style, Alignment */}
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-1 rounded-lg border border-slate-200 p-0.5">
                          <button
                            type="button"
                            onClick={() =>
                              handleUpdateElement(
                                selectedElement.id,
                                { fontWeight: selectedElement.fontWeight === 'bold' ? 'normal' : 'bold' },
                                true
                              )
                            }
                            className={`rounded-md p-1.5 ${
                              selectedElement.fontWeight === 'bold'
                                ? 'bg-ksg-green-800 text-white'
                                : 'text-slate-600 hover:bg-slate-100'
                            }`}
                            title="Bold"
                          >
                            <Bold className="h-3.5 w-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              handleUpdateElement(
                                selectedElement.id,
                                { fontStyle: selectedElement.fontStyle === 'italic' ? 'normal' : 'italic' },
                                true
                              )
                            }
                            className={`rounded-md p-1.5 ${
                              selectedElement.fontStyle === 'italic'
                                ? 'bg-ksg-green-800 text-white'
                                : 'text-slate-600 hover:bg-slate-100'
                            }`}
                            title="Italic"
                          >
                            <Italic className="h-3.5 w-3.5" />
                          </button>
                        </div>

                        <div className="flex items-center gap-1 rounded-lg border border-slate-200 p-0.5">
                          {(['left', 'center', 'right'] as const).map((al) => {
                            const Icon = al === 'left' ? AlignLeft : al === 'center' ? AlignCenter : AlignRight
                            return (
                              <button
                                key={al}
                                type="button"
                                onClick={() => handleUpdateElement(selectedElement.id, { align: al }, true)}
                                className={`rounded-md p-1.5 ${
                                  (selectedElement.align || 'center') === al
                                    ? 'bg-ksg-green-800 text-white'
                                    : 'text-slate-600 hover:bg-slate-100'
                                }`}
                                title={`Align ${al}`}
                              >
                                <Icon className="h-3.5 w-3.5" />
                              </button>
                            )
                          })}
                        </div>
                      </div>

                      <div className="grid grid-cols-2 gap-2.5">
                        <div>
                          <label className="mb-1 block text-xs font-semibold text-slate-700">Case</label>
                          <select
                            value={selectedElement.textTransform || 'none'}
                            onChange={(e) =>
                              handleUpdateElement(
                                selectedElement.id,
                                { textTransform: e.target.value as 'none' | 'uppercase' | 'capitalize' },
                                true
                              )
                            }
                            className="w-full rounded-lg border border-slate-200 px-2 py-1.5 text-xs"
                          >
                            <option value="none">Normal</option>
                            <option value="uppercase">UPPERCASE</option>
                            <option value="capitalize">Title Case</option>
                          </select>
                        </div>
                        <div>
                          <label className="mb-1 block text-xs font-semibold text-slate-700">Tracking</label>
                          <input
                            type="number"
                            step={0.2}
                            min={0}
                            max={10}
                            value={selectedElement.letterSpacing ?? 0}
                            onChange={(e) =>
                              handleUpdateElement(selectedElement.id, { letterSpacing: Number(e.target.value) }, true)
                            }
                            className="w-full rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs"
                          />
                        </div>
                      </div>

                      <div>
                        <label className="mb-1.5 block text-xs font-semibold text-slate-700">Text Color</label>
                        <div className="flex items-center gap-2">
                          <input
                            type="color"
                            value={selectedElement.color || '#0F4C2E'}
                            onChange={(e) => handleUpdateElement(selectedElement.id, { color: e.target.value }, true)}
                            className="h-8 w-10 cursor-pointer rounded border border-slate-200"
                          />
                          <input
                            type="text"
                            value={selectedElement.color || '#0F4C2E'}
                            onChange={(e) => handleUpdateElement(selectedElement.id, { color: e.target.value }, true)}
                            className="flex-1 rounded-lg border border-slate-200 px-2.5 py-1.5 font-mono text-xs"
                          />
                        </div>
                        <div className="mt-2 flex flex-wrap gap-1.5">
                          {KSG_COLOR_SWATCHES.map((hex) => (
                            <button
                              key={hex}
                              type="button"
                              onClick={() => handleUpdateElement(selectedElement.id, { color: hex }, true)}
                              style={{ backgroundColor: hex }}
                              className="h-5 w-5 rounded-full border border-slate-300 shadow-2xs transition hover:scale-110"
                              title={hex}
                            />
                          ))}
                        </div>
                      </div>
                    </div>
                  ) : null}

                  {/* Divider / Seal / Rect Controls */}
                  {selectedElement.type === 'divider' ? (
                    <div>
                      <label className="mb-1.5 block text-xs font-semibold text-slate-700">Line Color</label>
                      <div className="flex items-center gap-2">
                        <input
                          type="color"
                          value={selectedElement.color || '#C59B27'}
                          onChange={(e) => handleUpdateElement(selectedElement.id, { color: e.target.value }, true)}
                          className="h-8 w-10 cursor-pointer rounded border border-slate-200"
                        />
                        <input
                          type="text"
                          value={selectedElement.color || '#C59B27'}
                          onChange={(e) => handleUpdateElement(selectedElement.id, { color: e.target.value }, true)}
                          className="flex-1 rounded-lg border border-slate-200 px-2.5 py-1.5 font-mono text-xs"
                        />
                      </div>
                    </div>
                  ) : null}

                  {selectedElement.type === 'seal' ? (
                    <div className="space-y-3">
                      <div>
                        <label className="mb-1 block text-xs font-semibold text-slate-700">Seal Text (max 2 words)</label>
                        <input
                          type="text"
                          value={selectedElement.text || 'KSG EMBU'}
                          onChange={(e) => handleUpdateElement(selectedElement.id, { text: e.target.value }, false)}
                          className="w-full rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs"
                        />
                      </div>
                      <div className="grid grid-cols-2 gap-2">
                        <div>
                          <label className="mb-1 block text-xs font-semibold text-slate-700">Ring Gold</label>
                          <input
                            type="color"
                            value={selectedElement.color || '#C59B27'}
                            onChange={(e) => handleUpdateElement(selectedElement.id, { color: e.target.value }, true)}
                            className="h-8 w-full cursor-pointer rounded border border-slate-200"
                          />
                        </div>
                        <div>
                          <label className="mb-1 block text-xs font-semibold text-slate-700">Inner Ink</label>
                          <input
                            type="color"
                            value={selectedElement.secondaryColor || '#0F4C2E'}
                            onChange={(e) =>
                              handleUpdateElement(selectedElement.id, { secondaryColor: e.target.value }, true)
                            }
                            className="h-8 w-full cursor-pointer rounded border border-slate-200"
                          />
                        </div>
                      </div>
                    </div>
                  ) : null}

                  {selectedElement.type === 'rect' ? (
                    <div className="space-y-3">
                      <div className="grid grid-cols-2 gap-2">
                        <div>
                          <label className="mb-1 block text-xs font-semibold text-slate-700">Fill Color</label>
                          <input
                            type="color"
                            value={selectedElement.fillColor || '#0F4C2E'}
                            onChange={(e) => handleUpdateElement(selectedElement.id, { fillColor: e.target.value }, true)}
                            className="h-8 w-full cursor-pointer rounded border border-slate-200"
                          />
                        </div>
                        <div>
                          <label className="mb-1 block text-xs font-semibold text-slate-700">Border Color</label>
                          <input
                            type="color"
                            value={selectedElement.borderColor || '#C59B27'}
                            onChange={(e) =>
                              handleUpdateElement(selectedElement.id, { borderColor: e.target.value }, true)
                            }
                            className="h-8 w-full cursor-pointer rounded border border-slate-200"
                          />
                        </div>
                      </div>
                      <div>
                        <label className="mb-1 block text-xs font-semibold text-slate-700">Border Width (pt)</label>
                        <input
                          type="number"
                          min={0}
                          max={12}
                          step={0.5}
                          value={selectedElement.borderWidth ?? 0}
                          onChange={(e) =>
                            handleUpdateElement(selectedElement.id, { borderWidth: Number(e.target.value) }, true)
                          }
                          className="w-full rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs"
                        />
                      </div>
                    </div>
                  ) : null}

                  {selectedElement.type === 'image' ? (
                    <button
                      type="button"
                      onClick={() => imgInputRef.current?.click()}
                      className="flex w-full items-center justify-center gap-2 rounded-xl border border-ksg-green-300 bg-ksg-green-50 px-3 py-2 text-xs font-semibold text-ksg-green-900 hover:bg-ksg-green-100"
                    >
                      <Upload className="h-3.5 w-3.5" />
                      Replace Image
                    </button>
                  ) : null}

                  {/* Position, Dimensions & Alignment Helpers */}
                  <div className="border-t border-slate-100 pt-3">
                    <p className="mb-2 text-[11px] font-bold tracking-wider text-slate-400 uppercase">
                      Position & Dimensions (pt)
                    </p>
                    <div className="grid grid-cols-2 gap-2">
                      <div>
                        <label className="text-[11px] text-slate-500">X</label>
                        <input
                          type="number"
                          value={Math.round(selectedElement.x)}
                          onChange={(e) => handleUpdateElement(selectedElement.id, { x: Number(e.target.value) }, true)}
                          className="w-full rounded-lg border border-slate-200 px-2.5 py-1 text-xs"
                        />
                      </div>
                      <div>
                        <label className="text-[11px] text-slate-500">Y</label>
                        <input
                          type="number"
                          value={Math.round(selectedElement.y)}
                          onChange={(e) => handleUpdateElement(selectedElement.id, { y: Number(e.target.value) }, true)}
                          className="w-full rounded-lg border border-slate-200 px-2.5 py-1 text-xs"
                        />
                      </div>
                      <div>
                        <label className="text-[11px] text-slate-500">Width</label>
                        <input
                          type="number"
                          min={10}
                          value={Math.round(selectedElement.width)}
                          onChange={(e) =>
                            handleUpdateElement(selectedElement.id, { width: Math.max(10, Number(e.target.value)) }, true)
                          }
                          className="w-full rounded-lg border border-slate-200 px-2.5 py-1 text-xs"
                        />
                      </div>
                      <div>
                        <label className="text-[11px] text-slate-500">Height</label>
                        <input
                          type="number"
                          min={1}
                          value={Math.round(selectedElement.height)}
                          onChange={(e) =>
                            handleUpdateElement(selectedElement.id, { height: Math.max(1, Number(e.target.value)) }, true)
                          }
                          className="w-full rounded-lg border border-slate-200 px-2.5 py-1 text-xs"
                        />
                      </div>
                    </div>

                    <div className="mt-2.5 grid grid-cols-2 gap-2">
                      <button
                        type="button"
                        onClick={() =>
                          handleUpdateElement(
                            selectedElement.id,
                            { x: Math.round((draft.width_pt - selectedElement.width) / 2) },
                            true
                          )
                        }
                        className="inline-flex items-center justify-center gap-1 rounded-lg border border-slate-200 py-1.5 text-[11px] font-semibold text-slate-700 hover:bg-slate-50"
                      >
                        <MoveHorizontal className="h-3.5 w-3.5" />
                        Center H
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          handleUpdateElement(
                            selectedElement.id,
                            { y: Math.round((draft.height_pt - selectedElement.height) / 2) },
                            true
                          )
                        }
                        className="inline-flex items-center justify-center gap-1 rounded-lg border border-slate-200 py-1.5 text-[11px] font-semibold text-slate-700 hover:bg-slate-50"
                      >
                        <MoveVertical className="h-3.5 w-3.5" />
                        Center V
                      </button>
                    </div>

                    <div className="mt-3">
                      <div className="flex items-center justify-between text-[11px] text-slate-500">
                        <span>Opacity</span>
                        <span>{Math.round((selectedElement.opacity ?? 1) * 100)}%</span>
                      </div>
                      <input
                        type="range"
                        min={0.1}
                        max={1}
                        step={0.05}
                        value={selectedElement.opacity ?? 1}
                        onChange={(e) =>
                          handleUpdateElement(selectedElement.id, { opacity: Number(e.target.value) }, true)
                        }
                        className="mt-1 w-full accent-ksg-green-800"
                      />
                    </div>
                  </div>
                </div>
              ) : (
                <div className="py-12 text-center text-xs text-slate-500">
                  Select any element on the certificate canvas to customize its text, font, color,
                  position, or size.
                </div>
              )
            ) : (
              /* PAGE & STYLE INSPECTOR */
              <div className="space-y-4">
                <div>
                  <label className="mb-1 block text-xs font-semibold text-slate-700">Template Category</label>
                  <select
                    value={draft.category}
                    onChange={(e) => setDraft((p) => ({ ...p, category: e.target.value }))}
                    className="w-full rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs"
                  >
                    {CATEGORIES.map((c) => (
                      <option key={c} value={c}>
                        {c}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="mb-1 block text-xs font-semibold text-slate-700">Description</label>
                  <textarea
                    rows={2}
                    value={draft.description || ''}
                    onChange={(e) => setDraft((p) => ({ ...p, description: e.target.value }))}
                    placeholder="Programme or certificate usage description..."
                    className="w-full rounded-lg border border-slate-200 p-2 text-xs outline-none focus:border-ksg-green-700"
                  />
                </div>

                {/* Orientation & Size */}
                <div className="border-t border-slate-100 pt-3">
                  <p className="mb-2 text-[11px] font-bold tracking-wider text-slate-400 uppercase">
                    Orientation & Dimensions
                  </p>
                  <div className="grid grid-cols-2 gap-2">
                    <select
                      value={draft.orientation}
                      onChange={(e) =>
                        handlePageSizeOrOrientation(draft.page_size, e.target.value as Orientation)
                      }
                      className="rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs"
                    >
                      <option value="landscape">Landscape</option>
                      <option value="portrait">Portrait</option>
                    </select>
                    <select
                      value={draft.page_size}
                      onChange={(e) =>
                        handlePageSizeOrOrientation(e.target.value as PageSize, draft.orientation)
                      }
                      className="rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs"
                    >
                      <option value="A4">A4 Standard</option>
                      <option value="Letter">US Letter</option>
                      <option value="Custom">Custom Size</option>
                    </select>
                  </div>
                  <div className="mt-2 grid grid-cols-2 gap-2">
                    <div>
                      <label className="text-[11px] text-slate-500">Width (pt)</label>
                      <input
                        type="number"
                        min={250}
                        max={2000}
                        value={Math.round(draft.width_pt)}
                        onChange={(e) =>
                          setDraft((p) => ({
                            ...p,
                            page_size: 'Custom',
                            width_pt: Math.max(250, Number(e.target.value) || 842),
                          }))
                        }
                        className="w-full rounded-lg border border-slate-200 px-2.5 py-1 text-xs"
                      />
                    </div>
                    <div>
                      <label className="text-[11px] text-slate-500">Height (pt)</label>
                      <input
                        type="number"
                        min={250}
                        max={2000}
                        value={Math.round(draft.height_pt)}
                        onChange={(e) =>
                          setDraft((p) => ({
                            ...p,
                            page_size: 'Custom',
                            height_pt: Math.max(250, Number(e.target.value) || 595),
                          }))
                        }
                        className="w-full rounded-lg border border-slate-200 px-2.5 py-1 text-xs"
                      />
                    </div>
                  </div>
                </div>

                {/* Background & Borders */}
                <div className="border-t border-slate-100 pt-3 space-y-3">
                  <p className="text-[11px] font-bold tracking-wider text-slate-400 uppercase">
                    Background & Borders
                  </p>
                  <div>
                    <label className="mb-1 block text-xs font-semibold text-slate-700">Background Color</label>
                    <div className="flex items-center gap-2">
                      <input
                        type="color"
                        value={draft.background_color}
                        onChange={(e) => setDraft((p) => ({ ...p, background_color: e.target.value }))}
                        className="h-8 w-10 cursor-pointer rounded border border-slate-200"
                      />
                      <div className="flex gap-1.5">
                        {['#FDFBF5', '#FFFFFF', '#F5F0E4', '#EFF8F3'].map((bg) => (
                          <button
                            key={bg}
                            type="button"
                            onClick={() => setDraft((p) => ({ ...p, background_color: bg }))}
                            style={{ backgroundColor: bg }}
                            className="h-6 w-6 rounded-md border border-slate-300"
                            title={bg}
                          />
                        ))}
                      </div>
                    </div>
                  </div>

                  <div>
                    <label className="mb-1 block text-xs font-semibold text-slate-700">Background Artwork</label>
                    <div className="flex gap-2">
                      <button
                        type="button"
                        onClick={() => bgInputRef.current?.click()}
                        disabled={uploadingAsset}
                        className="flex flex-1 items-center justify-center gap-1.5 rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-100"
                      >
                        <Upload className="h-3.5 w-3.5" />
                        {draft.background_image_url ? 'Replace Image' : 'Upload Background'}
                      </button>
                      {draft.background_image_url ? (
                        <button
                          type="button"
                          onClick={() =>
                            setDraft((p) => ({
                              ...p,
                              background_image_url: null,
                              background_image_path: null,
                            }))
                          }
                          className="rounded-lg border border-red-200 px-2.5 py-1.5 text-xs font-semibold text-red-600 hover:bg-red-50"
                        >
                          Remove
                        </button>
                      ) : null}
                    </div>
                    {draft.background_image_url ? (
                      <div className="mt-2">
                        <div className="flex justify-between text-[11px] text-slate-500">
                          <span>Background Opacity</span>
                          <span>{Math.round((draft.design_config.backgroundOpacity ?? 1) * 100)}%</span>
                        </div>
                        <input
                          type="range"
                          min={0.1}
                          max={1}
                          step={0.05}
                          value={draft.design_config.backgroundOpacity ?? 1}
                          onChange={(e) =>
                            setDraft((p) => ({
                              ...p,
                              design_config: { ...p.design_config, backgroundOpacity: Number(e.target.value) },
                            }))
                          }
                          className="w-full accent-ksg-green-800"
                        />
                      </div>
                    ) : null}
                  </div>

                  <div>
                    <label className="mb-1 block text-xs font-semibold text-slate-700">Border Frame Style</label>
                    <select
                      value={draft.border_style}
                      onChange={(e) => setDraft((p) => ({ ...p, border_style: e.target.value as BorderStyle }))}
                      className="w-full rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs"
                    >
                      <option value="ornate-gold">Ornate Gold & Emerald (Formal)</option>
                      <option value="classic-double">Classic Double Frame</option>
                      <option value="modern-accent">Modern Institutional Accent</option>
                      <option value="minimal-frame">Minimal Hairline Frame</option>
                      <option value="none">No Border (Use Custom Artwork)</option>
                    </select>
                  </div>

                  <div className="grid grid-cols-3 gap-2">
                    <div>
                      <label className="mb-1 block text-[11px] text-slate-600">Primary</label>
                      <input
                        type="color"
                        value={draft.primary_color}
                        onChange={(e) => setDraft((p) => ({ ...p, primary_color: e.target.value }))}
                        className="h-7 w-full cursor-pointer rounded border border-slate-200"
                      />
                    </div>
                    <div>
                      <label className="mb-1 block text-[11px] text-slate-600">Secondary</label>
                      <input
                        type="color"
                        value={draft.secondary_color}
                        onChange={(e) => setDraft((p) => ({ ...p, secondary_color: e.target.value }))}
                        className="h-7 w-full cursor-pointer rounded border border-slate-200"
                      />
                    </div>
                    <div>
                      <label className="mb-1 block text-[11px] text-slate-600">Gold Accent</label>
                      <input
                        type="color"
                        value={draft.accent_color}
                        onChange={(e) => setDraft((p) => ({ ...p, accent_color: e.target.value }))}
                        className="h-7 w-full cursor-pointer rounded border border-slate-200"
                      />
                    </div>
                  </div>
                </div>

                {/* Authorized Signatory & Permissions */}
                <div className="border-t border-slate-100 pt-3 space-y-3">
                  <div>
                    <label className="mb-1 block text-xs font-semibold text-slate-700">
                      Default Authorized Signatory
                    </label>
                    <select
                      value={draft.default_signatory_id || ''}
                      onChange={(e) =>
                        setDraft((p) => ({ ...p, default_signatory_id: e.target.value || null }))
                      }
                      className="w-full rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs"
                    >
                      <option value="">— Select Signatory —</option>
                      {signatories.map((s) => (
                        <option key={s.id} value={s.id}>
                          {s.full_name} ({s.designation})
                        </option>
                      ))}
                    </select>
                  </div>

                  {isAdmin ? (
                    <div className="space-y-2 rounded-xl bg-cream-50 p-3 text-xs">
                      <label className="flex items-center justify-between gap-2">
                        <span className="font-medium text-slate-700">Permit ICT Staff to Use</span>
                        <input
                          type="checkbox"
                          checked={draft.is_staff_permitted}
                          onChange={(e) => setDraft((p) => ({ ...p, is_staff_permitted: e.target.checked }))}
                          className="h-4 w-4 accent-ksg-green-800"
                        />
                      </label>
                      <label className="flex items-center justify-between gap-2">
                        <span className="font-medium text-slate-700">Set as Default Template</span>
                        <input
                          type="checkbox"
                          checked={draft.is_default}
                          onChange={(e) => setDraft((p) => ({ ...p, is_default: e.target.checked }))}
                          className="h-4 w-4 accent-ksg-green-800"
                        />
                      </label>
                    </div>
                  ) : null}
                </div>
              </div>
            )}
          </div>
        </aside>
      </div>
    </div>
  )
}
