import { useCallback, useEffect, useState, type FormEvent } from 'react'
import { Link } from 'react-router-dom'
import {
  Search,
  Eye,
  Download,
  Printer,
  Info,
  RefreshCw,
  Ban,
  ChevronLeft,
  ChevronRight,
  ExternalLink,
  Award,
  X,
  FilePlus2,
  Filter,
} from 'lucide-react'
import { supabase } from '@/lib/supabase'
import { useAuth } from '@/contexts/AuthContext'
import { useToast } from '@/contexts/ToastContext'
import {
  formatDateTime,
  formatDisplayDate,
  logActivity,
  sanitizeFilename,
  todayIsoDate,
} from '@/lib/utils'
import { downloadCertificatePdfBytes } from '@/lib/storage'
import { generateCertificatePdfBytes, printPdfBytes, triggerBlobDownload } from '@/lib/pdfGenerator'
import { issueCertificate } from '@/lib/certificateService'
import { getCachedSignatories, getCachedTemplates, invalidateCache } from '@/lib/queryCache'
import { ConfirmDialog } from '@/components/ui/ConfirmDialog'
import { EmptyState, LoadingSpinner, PageHeader, StatusBadge } from '@/components/ui/SharedUI'
import type { CertificateRecord, CertificateStatus, CertificateTemplate, Signatory } from '@/types'

const PAGE_SIZE = 15

export function CertificatesPage() {
  const { profile, settings } = useAuth()
  const toast = useToast()

  const [records, setRecords] = useState<CertificateRecord[]>([])
  const [totalCount, setTotalCount] = useState(0)
  const [page, setPage] = useState(1)
  const [loading, setLoading] = useState(true)

  // Filter options
  const [templates, setTemplates] = useState<CertificateTemplate[]>([])
  const [signatories, setSignatories] = useState<Signatory[]>([])

  // Active filters
  const [searchQuery, setSearchQuery] = useState('')
  const [debouncedQuery, setDebouncedQuery] = useState('')
  const [templateFilter, setTemplateFilter] = useState('all')
  const [statusFilter, setStatusFilter] = useState<'all' | CertificateStatus>('all')
  const [dateFrom, setDateFrom] = useState('')
  const [dateTo, setDateTo] = useState('')

  // Modals & busy states
  const [busyId, setBusyId] = useState<string | null>(null)
  const [previewCert, setPreviewCert] = useState<CertificateRecord | null>(null)
  const [previewPdfUrl, setPreviewPdfUrl] = useState<string | null>(null)
  const [loadingPreview, setLoadingPreview] = useState(false)
  const [detailCert, setDetailCert] = useState<CertificateRecord | null>(null)

  // Revoke dialog
  const [revokeTarget, setRevokeTarget] = useState<CertificateRecord | null>(null)
  const [revokeReason, setRevokeReason] = useState('')
  const [revoking, setRevoking] = useState(false)

  // Reissue modal
  const [reissueTarget, setReissueTarget] = useState<CertificateRecord | null>(null)
  const [reissueForm, setReissueForm] = useState({
    recipient_name: '',
    course_name: '',
    certificate_title: '',
    training_start_date: '',
    training_end_date: '',
    issue_date: todayIsoDate(),
    template_id: '',
    signatory_id: '',
  })
  const [reissuing, setReissuing] = useState(false)

  useEffect(() => {
    const t = window.setTimeout(() => {
      setDebouncedQuery(searchQuery.trim())
      setPage(1)
    }, 300)
    return () => window.clearTimeout(t)
  }, [searchQuery])

  useEffect(() => {
    void Promise.all([getCachedTemplates(false), getCachedSignatories(false)]).then(
      ([tpls, sigs]) => {
        setTemplates(tpls)
        setSignatories(sigs)
      }
    )
  }, [])

  const loadCertificates = useCallback(async () => {
    setLoading(true)
    try {
      // Lean projection excludes heavy template_snapshot JSONB (~90% smaller & faster pagination)
      let query = supabase
        .from('certificates')
        .select(
          'id, certificate_number, verification_token, recipient_id, recipient_name, course_name, certificate_title, training_start_date, training_end_date, issue_date, institution_name, campus_name, department_name, template_id, template_name, signatory_id, signatory_name, signatory_designation, batch_id, pdf_storage_path, qr_code_url, status, revoked_at, revoked_by, revocation_reason, reissued_from_id, reissue_count, download_count, generated_by, created_at, updated_at, generator:profiles!certificates_generated_by_fkey(full_name, email)',
          { count: 'exact' }
        )
        .order('created_at', { ascending: false })

      if (debouncedQuery) {
        const safe = debouncedQuery.replace(/[,%()]/g, '')
        query = query.or(
          `certificate_number.ilike.%${safe}%,recipient_name.ilike.%${safe}%,course_name.ilike.%${safe}%,certificate_title.ilike.%${safe}%`
        )
      }
      if (templateFilter !== 'all') {
        query = query.eq('template_id', templateFilter)
      }
      if (statusFilter !== 'all') {
        query = query.eq('status', statusFilter)
      }
      if (dateFrom) {
        query = query.gte('created_at', `${dateFrom}T00:00:00`)
      }
      if (dateTo) {
        query = query.lte('created_at', `${dateTo}T23:59:59`)
      }

      const from = (page - 1) * PAGE_SIZE
      const to = from + PAGE_SIZE - 1
      const { data, count, error } = await query.range(from, to)
      if (error) throw error

      setRecords((data || []) as unknown as CertificateRecord[])
      setTotalCount(count || 0)
    } catch (err) {
      toast.error('Failed to load certificates', err instanceof Error ? err.message : 'Query error')
    } finally {
      setLoading(false)
    }
  }, [debouncedQuery, templateFilter, statusFilter, dateFrom, dateTo, page, toast])

  useEffect(() => {
    void loadCertificates()
  }, [loadCertificates])

  const getOrRenderPdfBytes = async (cert: CertificateRecord): Promise<Uint8Array> => {
    if (cert.pdf_storage_path) {
      try {
        return await downloadCertificatePdfBytes(cert.pdf_storage_path)
      } catch {
        // Fallback to rendering directly from saved template snapshot
      }
    }

    let tpl =
      (cert.template_snapshot as CertificateTemplate | null) ||
      templates.find((t) => t.id === cert.template_id) ||
      templates[0]

    if (!cert.template_snapshot) {
      const { data: snapRow } = await supabase
        .from('certificates')
        .select('template_snapshot')
        .eq('id', cert.id)
        .maybeSingle()
      if (snapRow?.template_snapshot) {
        tpl = snapRow.template_snapshot as CertificateTemplate
      }
    }

    if (!tpl) {
      throw new Error('Stored PDF was not found and no template snapshot is available.')
    }

    const sig = signatories.find((s) => s.id === cert.signatory_id)
    return generateCertificatePdfBytes({
      template: tpl,
      data: {
        recipient_name: cert.recipient_name,
        course_name: cert.course_name,
        certificate_title: cert.certificate_title,
        training_start_date: formatDisplayDate(cert.training_start_date),
        training_end_date: formatDisplayDate(cert.training_end_date),
        issue_date: formatDisplayDate(cert.issue_date),
        certificate_number: cert.certificate_number,
        signatory_name: cert.signatory_name,
        signatory_designation: cert.signatory_designation,
        institution_name: cert.institution_name,
      },
      verificationUrl: cert.qr_code_url,
      institutionLogoUrl: settings?.institution_logo_url,
      signatureUrl: sig?.signature_url,
      qrEnabled: settings?.qr_verification_enabled ?? true,
    })
  }

  const handleOpenPreview = async (cert: CertificateRecord) => {
    setPreviewCert(cert)
    setLoadingPreview(true)
    if (previewPdfUrl) {
      URL.revokeObjectURL(previewPdfUrl)
      setPreviewPdfUrl(null)
    }
    try {
      const bytes = await getOrRenderPdfBytes(cert)
      const copy = new Uint8Array(bytes.byteLength)
      copy.set(bytes)
      const url = URL.createObjectURL(new Blob([copy.buffer], { type: 'application/pdf' }))
      setPreviewPdfUrl(url)
    } catch (err) {
      toast.error('Preview failed', err instanceof Error ? err.message : 'Unable to preview PDF.')
    } finally {
      setLoadingPreview(false)
    }
  }

  const closePreview = () => {
    if (previewPdfUrl) URL.revokeObjectURL(previewPdfUrl)
    setPreviewPdfUrl(null)
    setPreviewCert(null)
  }

  const handleDownloadPdf = async (cert: CertificateRecord) => {
    setBusyId(cert.id)
    try {
      const bytes = await getOrRenderPdfBytes(cert)
      const copy = new Uint8Array(bytes.byteLength)
      copy.set(bytes)
      triggerBlobDownload(
        new Blob([copy.buffer], { type: 'application/pdf' }),
        `${sanitizeFilename(cert.certificate_number)}_${sanitizeFilename(cert.recipient_name)}.pdf`
      )
      await supabase.rpc('increment_certificate_download', { p_certificate_id: cert.id })
      await logActivity({
        profile,
        action: 'certificate.downloaded',
        entityType: 'certificate',
        entityId: cert.id,
        description: `Downloaded PDF for certificate ${cert.certificate_number} (${cert.recipient_name})`,
      })
      setRecords((prev) =>
        prev.map((r) => (r.id === cert.id ? { ...r, download_count: r.download_count + 1 } : r))
      )
    } catch (err) {
      toast.error('Download failed', err instanceof Error ? err.message : 'Could not download PDF.')
    } finally {
      setBusyId(null)
    }
  }

  const handlePrintPdf = async (cert: CertificateRecord) => {
    setBusyId(cert.id)
    try {
      const bytes = await getOrRenderPdfBytes(cert)
      printPdfBytes(bytes)
    } catch (err) {
      toast.error('Print failed', err instanceof Error ? err.message : 'Could not open PDF for printing.')
    } finally {
      setBusyId(null)
    }
  }

  const handleRevoke = async () => {
    if (!revokeTarget || !profile) return
    if (!revokeReason.trim()) {
      toast.warning('Reason required', 'Please enter a reason for revoking this certificate.')
      return
    }
    setRevoking(true)
    try {
      const { error } = await supabase
        .from('certificates')
        .update({
          status: 'revoked',
          revoked_at: new Date().toISOString(),
          revoked_by: profile.id,
          revocation_reason: revokeReason.trim(),
        })
        .eq('id', revokeTarget.id)

      if (error) throw error

      await logActivity({
        profile,
        action: 'certificate.revoked',
        entityType: 'certificate',
        entityId: revokeTarget.id,
        description: `Revoked certificate ${revokeTarget.certificate_number} (${revokeTarget.recipient_name}): ${revokeReason.trim()}`,
        metadata: { certificate_number: revokeTarget.certificate_number, reason: revokeReason.trim() },
      })

      toast.success('Certificate revoked', `${revokeTarget.certificate_number} is now marked as revoked.`)
      invalidateCache('dashboard:')
      invalidateCache('reports:')
      setRevokeTarget(null)
      setRevokeReason('')
      await loadCertificates()
    } catch (err) {
      toast.error('Revocation failed', err instanceof Error ? err.message : 'Could not revoke certificate.')
    } finally {
      setRevoking(false)
    }
  }

  const openReissueModal = (cert: CertificateRecord) => {
    setReissueTarget(cert)
    setReissueForm({
      recipient_name: cert.recipient_name,
      course_name: cert.course_name,
      certificate_title: cert.certificate_title,
      training_start_date: cert.training_start_date,
      training_end_date: cert.training_end_date,
      issue_date: todayIsoDate(),
      template_id: cert.template_id || templates[0]?.id || '',
      signatory_id: cert.signatory_id || signatories.find((s) => s.is_active)?.id || '',
    })
  }

  const handleReissueSubmit = async (e: FormEvent) => {
    e.preventDefault()
    if (!reissueTarget || !profile) return
    const tpl = templates.find((t) => t.id === reissueForm.template_id)
    const sig = signatories.find((s) => s.id === reissueForm.signatory_id)
    if (!tpl || !sig) {
      toast.warning('Missing selection', 'Select a valid template and signatory to reissue.')
      return
    }

    setReissuing(true)
    try {
      // 1. Mark previous certificate as 'reissued' so active deduplication constraint permits the replacement
      const { error: markErr } = await supabase
        .from('certificates')
        .update({
          status: 'reissued',
          reissue_count: (reissueTarget.reissue_count || 0) + 1,
        })
        .eq('id', reissueTarget.id)

      if (markErr) throw markErr

      // 2. Issue fresh numbered replacement certificate
      const result = await issueCertificate({
        recipientName: reissueForm.recipient_name,
        courseName: reissueForm.course_name,
        certificateTitle: reissueForm.certificate_title,
        trainingStartDate: reissueForm.training_start_date,
        trainingEndDate: reissueForm.training_end_date,
        issueDate: reissueForm.issue_date,
        template: tpl,
        signatory: sig,
        settings,
        profile,
        reissuedFromId: reissueTarget.id,
      })

      toast.success(
        'Certificate reissued',
        `Issued replacement ${result.certificate.certificate_number} (superseding ${reissueTarget.certificate_number}).`
      )
      invalidateCache('dashboard:')
      invalidateCache('reports:')
      setReissueTarget(null)
      await loadCertificates()
    } catch (err) {
      toast.error('Reissue failed', err instanceof Error ? err.message : 'Unable to reissue certificate.')
    } finally {
      setReissuing(false)
    }
  }

  const totalPages = Math.max(1, Math.ceil(totalCount / PAGE_SIZE))

  return (
    <div>
      <PageHeader
        title="All Certificates"
        subtitle="Central permanent register of all ICT certificates generated at KSG Embu Campus."
        actions={
          <Link
            to="/generate"
            className="inline-flex items-center gap-2 rounded-xl bg-ksg-green-800 px-4 py-2.5 text-sm font-semibold text-white shadow-xs hover:bg-ksg-green-900"
          >
            <FilePlus2 className="h-4 w-4" />
            Generate New Certificate
          </Link>
        }
      />

      {/* Search & Filters */}
      <div className="mb-6 space-y-3 rounded-2xl border border-cream-200 bg-white p-4 shadow-xs">
        <div className="grid gap-3 md:grid-cols-12">
          <div className="relative md:col-span-5">
            <Search className="pointer-events-none absolute top-1/2 left-3.5 h-4 w-4 -translate-y-1/2 text-slate-400" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search by certificate number, recipient name, or course..."
              className="w-full rounded-xl border border-slate-200 bg-slate-50/50 py-2 pr-4 pl-10 text-sm outline-none focus:border-ksg-green-700 focus:bg-white focus:ring-3 focus:ring-ksg-green-100"
            />
          </div>
          <div className="md:col-span-3">
            <select
              value={templateFilter}
              onChange={(e) => {
                setTemplateFilter(e.target.value)
                setPage(1)
              }}
              className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm text-slate-700 outline-none focus:border-ksg-green-700"
            >
              <option value="all">All Templates</option>
              {templates.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.name}
                </option>
              ))}
            </select>
          </div>
          <div className="md:col-span-2">
            <select
              value={statusFilter}
              onChange={(e) => {
                setStatusFilter(e.target.value as 'all' | CertificateStatus)
                setPage(1)
              }}
              className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm text-slate-700 outline-none focus:border-ksg-green-700"
            >
              <option value="all">All Statuses</option>
              <option value="active">Active</option>
              <option value="reissued">Reissued</option>
              <option value="revoked">Revoked</option>
            </select>
          </div>
          <div className="flex items-center justify-end gap-2 md:col-span-2">
            <button
              type="button"
              onClick={() => {
                setSearchQuery('')
                setTemplateFilter('all')
                setStatusFilter('all')
                setDateFrom('')
                setDateTo('')
                setPage(1)
              }}
              className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 px-3 py-2 text-xs font-semibold text-slate-600 hover:bg-slate-50"
            >
              <Filter className="h-3.5 w-3.5" />
              Reset
            </button>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-3 border-t border-slate-100 pt-3 text-xs text-slate-600">
          <span className="font-semibold">Date Generated:</span>
          <input
            type="date"
            value={dateFrom}
            onChange={(e) => {
              setDateFrom(e.target.value)
              setPage(1)
            }}
            className="rounded-lg border border-slate-200 px-2.5 py-1 text-xs"
          />
          <span>to</span>
          <input
            type="date"
            value={dateTo}
            onChange={(e) => {
              setDateTo(e.target.value)
              setPage(1)
            }}
            className="rounded-lg border border-slate-200 px-2.5 py-1 text-xs"
          />
          <span className="ml-auto font-semibold text-ksg-green-900">
            {totalCount.toLocaleString()} record{totalCount === 1 ? '' : 's'}
          </span>
        </div>
      </div>

      {/* Table */}
      {loading ? (
        <LoadingSpinner label="Retrieving certificate records..." />
      ) : records.length === 0 ? (
        <EmptyState
          icon={<Award className="h-6 w-6" />}
          title="No certificate records found"
          description="Try adjusting your search or filter criteria, or generate a new certificate."
          action={
            <Link
              to="/generate"
              className="inline-flex items-center gap-2 rounded-xl bg-ksg-green-800 px-4 py-2 text-sm font-semibold text-white hover:bg-ksg-green-900"
            >
              <FilePlus2 className="h-4 w-4" />
              Generate Certificate
            </Link>
          }
        />
      ) : (
        <div className="overflow-hidden rounded-2xl border border-cream-200 bg-white shadow-xs">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-cream-200 bg-cream-50/80 text-[11px] font-bold text-slate-600 uppercase">
                <tr>
                  <th className="px-4 py-3.5">Certificate Number</th>
                  <th className="px-4 py-3.5">Recipient Name</th>
                  <th className="px-4 py-3.5">Course / Programme</th>
                  <th className="px-4 py-3.5">Certificate Title</th>
                  <th className="px-4 py-3.5">Training Date</th>
                  <th className="px-4 py-3.5">Date Generated</th>
                  <th className="px-4 py-3.5">Generated By</th>
                  <th className="px-4 py-3.5">Status</th>
                  <th className="px-4 py-3.5 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {records.map((cert) => {
                  const isBusy = busyId === cert.id
                  return (
                    <tr key={cert.id} className="transition hover:bg-ksg-green-50/30">
                      <td className="px-4 py-3 font-mono font-bold text-ksg-green-900 whitespace-nowrap">
                        {cert.certificate_number}
                      </td>
                      <td className="px-4 py-3 font-semibold text-slate-900">{cert.recipient_name}</td>
                      <td className="max-w-52 truncate px-4 py-3 text-slate-700" title={cert.course_name}>
                        {cert.course_name}
                      </td>
                      <td className="px-4 py-3 text-slate-600">{cert.certificate_title}</td>
                      <td className="px-4 py-3 whitespace-nowrap text-slate-600">
                        {formatDisplayDate(cert.training_start_date)} – {formatDisplayDate(cert.training_end_date)}
                      </td>
                      <td className="px-4 py-3 whitespace-nowrap text-slate-500">
                        {formatDateTime(cert.created_at)}
                      </td>
                      <td className="px-4 py-3 text-slate-700">{cert.generator?.full_name || '—'}</td>
                      <td className="px-4 py-3">
                        <StatusBadge status={cert.status} />
                      </td>
                      <td className="px-4 py-3 text-right whitespace-nowrap">
                        <div className="inline-flex items-center gap-1">
                          <button
                            type="button"
                            onClick={() => handleOpenPreview(cert)}
                            className="rounded-lg border border-slate-200 bg-white p-1.5 text-slate-600 hover:bg-ksg-green-50 hover:text-ksg-green-800"
                            title="View / Preview PDF"
                          >
                            <Eye className="h-3.5 w-3.5" />
                          </button>
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => handleDownloadPdf(cert)}
                            className="rounded-lg border border-slate-200 bg-white p-1.5 text-slate-600 hover:bg-ksg-green-50 hover:text-ksg-green-800 disabled:opacity-40"
                            title="Download PDF"
                          >
                            <Download className="h-3.5 w-3.5" />
                          </button>
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => handlePrintPdf(cert)}
                            className="rounded-lg border border-slate-200 bg-white p-1.5 text-slate-600 hover:bg-ksg-green-50 hover:text-ksg-green-800 disabled:opacity-40"
                            title="Print Certificate"
                          >
                            <Printer className="h-3.5 w-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => setDetailCert(cert)}
                            className="rounded-lg border border-slate-200 bg-white p-1.5 text-slate-600 hover:bg-slate-100"
                            title="View Details"
                          >
                            <Info className="h-3.5 w-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => openReissueModal(cert)}
                            className="rounded-lg border border-slate-200 bg-white p-1.5 text-ksg-gold-700 hover:bg-ksg-gold-50"
                            title="Reissue Certificate"
                          >
                            <RefreshCw className="h-3.5 w-3.5" />
                          </button>
                          {cert.status === 'active' ? (
                            <button
                              type="button"
                              onClick={() => setRevokeTarget(cert)}
                              className="rounded-lg border border-slate-200 bg-white p-1.5 text-red-600 hover:bg-red-50"
                              title="Revoke Certificate"
                            >
                              <Ban className="h-3.5 w-3.5" />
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

          {/* Pagination */}
          <div className="flex items-center justify-between border-t border-slate-100 bg-cream-50/40 px-4 py-3 text-xs">
            <span className="text-slate-600">
              Page <strong>{page}</strong> of <strong>{totalPages}</strong> ({totalCount} total)
            </span>
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                disabled={page <= 1}
                onClick={() => setPage((p) => Math.max(1, p - 1))}
                className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-3 py-1.5 font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-40"
              >
                <ChevronLeft className="h-3.5 w-3.5" />
                Previous
              </button>
              <button
                type="button"
                disabled={page >= totalPages}
                onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-3 py-1.5 font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-40"
              >
                Next
                <ChevronRight className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>
        </div>
      )}

      {/* PDF Preview Modal */}
      {previewCert ? (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/65 p-4 backdrop-blur-xs">
          <div className="flex h-[90vh] w-full max-w-5xl flex-col overflow-hidden rounded-2xl bg-white shadow-2xl">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 px-5 py-3.5">
              <div>
                <h3 className="text-sm font-bold text-slate-900">
                  {previewCert.certificate_number} — {previewCert.recipient_name}
                </h3>
                <p className="text-xs text-slate-500">{previewCert.course_name}</p>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => handleDownloadPdf(previewCert)}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-ksg-green-800 px-3 py-1.5 text-xs font-semibold text-white hover:bg-ksg-green-900"
                >
                  <Download className="h-3.5 w-3.5" />
                  Download
                </button>
                <button
                  type="button"
                  onClick={() => handlePrintPdf(previewCert)}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                >
                  <Printer className="h-3.5 w-3.5" />
                  Print
                </button>
                <button
                  type="button"
                  onClick={closePreview}
                  className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
            </div>
            <div className="flex-1 bg-slate-100">
              {loadingPreview ? (
                <LoadingSpinner label="Loading PDF preview..." />
              ) : previewPdfUrl ? (
                <iframe src={previewPdfUrl} title="Certificate PDF Preview" className="h-full w-full border-0" />
              ) : (
                <div className="p-10 text-center text-sm text-slate-500">
                  Unable to load embedded PDF preview. Try downloading the PDF instead.
                </div>
              )}
            </div>
          </div>
        </div>
      ) : null}

      {/* Details Modal */}
      {detailCert ? (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/55 p-4 backdrop-blur-xs">
          <div className="w-full max-w-lg rounded-2xl bg-white p-6 shadow-2xl">
            <div className="flex items-start justify-between border-b border-slate-100 pb-4">
              <div>
                <p className="font-mono text-xs font-bold text-ksg-green-800">{detailCert.certificate_number}</p>
                <h3 className="mt-1 text-lg font-bold text-slate-900">{detailCert.recipient_name}</h3>
              </div>
              <button
                type="button"
                onClick={() => setDetailCert(null)}
                className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <dl className="mt-4 space-y-2.5 text-xs">
              <div className="flex justify-between gap-4">
                <dt className="text-slate-500">Status</dt>
                <dd><StatusBadge status={detailCert.status} /></dd>
              </div>
              <div className="flex justify-between gap-4">
                <dt className="text-slate-500">Certificate Title</dt>
                <dd className="font-semibold text-slate-900 text-right">{detailCert.certificate_title}</dd>
              </div>
              <div className="flex justify-between gap-4">
                <dt className="text-slate-500">Course / Programme</dt>
                <dd className="font-semibold text-slate-900 text-right">{detailCert.course_name}</dd>
              </div>
              <div className="flex justify-between gap-4">
                <dt className="text-slate-500">Training Dates</dt>
                <dd className="font-medium text-slate-800">
                  {formatDisplayDate(detailCert.training_start_date)} to {formatDisplayDate(detailCert.training_end_date)}
                </dd>
              </div>
              <div className="flex justify-between gap-4">
                <dt className="text-slate-500">Issue Date</dt>
                <dd className="font-medium text-slate-800">{formatDisplayDate(detailCert.issue_date)}</dd>
              </div>
              <div className="flex justify-between gap-4">
                <dt className="text-slate-500">Template Used</dt>
                <dd className="font-medium text-slate-800">{detailCert.template_name || '—'}</dd>
              </div>
              <div className="flex justify-between gap-4">
                <dt className="text-slate-500">Signatory</dt>
                <dd className="font-medium text-slate-800 text-right">
                  {detailCert.signatory_name} ({detailCert.signatory_designation})
                </dd>
              </div>
              <div className="flex justify-between gap-4">
                <dt className="text-slate-500">Generated By</dt>
                <dd className="font-medium text-slate-800">{detailCert.generator?.full_name || '—'}</dd>
              </div>
              <div className="flex justify-between gap-4">
                <dt className="text-slate-500">Generated At</dt>
                <dd className="font-medium text-slate-800">{formatDateTime(detailCert.created_at)}</dd>
              </div>
              <div className="flex justify-between gap-4">
                <dt className="text-slate-500">Downloads</dt>
                <dd className="font-semibold text-ksg-green-800">{detailCert.download_count}</dd>
              </div>
              {detailCert.status === 'revoked' ? (
                <div className="rounded-xl border border-red-200 bg-red-50 p-3 text-red-800">
                  <p className="font-bold">Revoked on {formatDateTime(detailCert.revoked_at)}</p>
                  <p className="mt-0.5">{detailCert.revocation_reason || 'No reason specified.'}</p>
                </div>
              ) : null}
            </dl>

            <div className="mt-5 flex items-center justify-between border-t border-slate-100 pt-4">
              <Link
                to={`/verify/${encodeURIComponent(detailCert.certificate_number)}`}
                target="_blank"
                className="inline-flex items-center gap-1.5 text-xs font-semibold text-ksg-green-800 hover:underline"
              >
                <ExternalLink className="h-3.5 w-3.5" />
                Open Public Verification Page
              </Link>
              <button
                type="button"
                onClick={() => setDetailCert(null)}
                className="rounded-xl bg-slate-100 px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-200"
              >
                Close
              </button>
            </div>
          </div>
        </div>
      ) : null}

      {/* Reissue Modal */}
      {reissueTarget ? (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/55 p-4 backdrop-blur-xs">
          <form onSubmit={handleReissueSubmit} className="w-full max-w-lg rounded-2xl bg-white p-6 shadow-2xl">
            <div className="flex items-start justify-between border-b border-slate-100 pb-4">
              <div>
                <h3 className="text-base font-bold text-slate-900">Reissue Certificate</h3>
                <p className="mt-0.5 text-xs text-slate-500">
                  Supersedes <strong className="font-mono">{reissueTarget.certificate_number}</strong> and issues a new numbered certificate PDF.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setReissueTarget(null)}
                className="rounded-lg p-1 text-slate-400 hover:bg-slate-100"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="mt-4 space-y-3 text-xs">
              <div>
                <label className="mb-1 block font-semibold text-slate-700">Recipient Full Name *</label>
                <input
                  type="text"
                  required
                  value={reissueForm.recipient_name}
                  onChange={(e) => setReissueForm((f) => ({ ...f, recipient_name: e.target.value }))}
                  className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm"
                />
              </div>
              <div>
                <label className="mb-1 block font-semibold text-slate-700">Course / Programme *</label>
                <input
                  type="text"
                  required
                  value={reissueForm.course_name}
                  onChange={(e) => setReissueForm((f) => ({ ...f, course_name: e.target.value }))}
                  className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm"
                />
              </div>
              <div>
                <label className="mb-1 block font-semibold text-slate-700">Certificate Title *</label>
                <input
                  type="text"
                  required
                  value={reissueForm.certificate_title}
                  onChange={(e) => setReissueForm((f) => ({ ...f, certificate_title: e.target.value }))}
                  className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm"
                />
              </div>
              <div className="grid grid-cols-3 gap-2.5">
                <div>
                  <label className="mb-1 block font-semibold text-slate-700">Start Date</label>
                  <input
                    type="date"
                    required
                    value={reissueForm.training_start_date}
                    onChange={(e) => setReissueForm((f) => ({ ...f, training_start_date: e.target.value }))}
                    className="w-full rounded-lg border border-slate-200 px-2 py-1.5"
                  />
                </div>
                <div>
                  <label className="mb-1 block font-semibold text-slate-700">End Date</label>
                  <input
                    type="date"
                    required
                    value={reissueForm.training_end_date}
                    onChange={(e) => setReissueForm((f) => ({ ...f, training_end_date: e.target.value }))}
                    className="w-full rounded-lg border border-slate-200 px-2 py-1.5"
                  />
                </div>
                <div>
                  <label className="mb-1 block font-semibold text-slate-700">New Issue Date</label>
                  <input
                    type="date"
                    required
                    value={reissueForm.issue_date}
                    onChange={(e) => setReissueForm((f) => ({ ...f, issue_date: e.target.value }))}
                    className="w-full rounded-lg border border-slate-200 px-2 py-1.5"
                  />
                </div>
              </div>
              <div className="grid grid-cols-2 gap-2.5">
                <div>
                  <label className="mb-1 block font-semibold text-slate-700">Template</label>
                  <select
                    required
                    value={reissueForm.template_id}
                    onChange={(e) => setReissueForm((f) => ({ ...f, template_id: e.target.value }))}
                    className="w-full rounded-lg border border-slate-200 px-2.5 py-2"
                  >
                    {templates.map((t) => (
                      <option key={t.id} value={t.id}>
                        {t.name}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="mb-1 block font-semibold text-slate-700">Signatory</label>
                  <select
                    required
                    value={reissueForm.signatory_id}
                    onChange={(e) => setReissueForm((f) => ({ ...f, signatory_id: e.target.value }))}
                    className="w-full rounded-lg border border-slate-200 px-2.5 py-2"
                  >
                    {signatories.map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.full_name}
                      </option>
                    ))}
                  </select>
                </div>
              </div>
            </div>

            <div className="mt-5 flex justify-end gap-2 border-t border-slate-100 pt-4">
              <button
                type="button"
                disabled={reissuing}
                onClick={() => setReissueTarget(null)}
                className="rounded-xl border border-slate-200 px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={reissuing}
                className="inline-flex items-center gap-2 rounded-xl bg-ksg-green-800 px-4 py-2 text-xs font-semibold text-white hover:bg-ksg-green-900 disabled:opacity-50"
              >
                <RefreshCw className={`h-3.5 w-3.5 ${reissuing ? 'animate-spin' : ''}`} />
                {reissuing ? 'Reissuing...' : 'Confirm & Reissue PDF'}
              </button>
            </div>
          </form>
        </div>
      ) : null}

      {/* Revoke Confirmation Dialog */}
      <ConfirmDialog
        open={Boolean(revokeTarget)}
        title="Revoke Certificate"
        description={`Revoking ${revokeTarget?.certificate_number} (${revokeTarget?.recipient_name}) will immediately mark it as REVOKED on the public QR verification page.`}
        confirmLabel="Revoke Certificate"
        variant="danger"
        loading={revoking}
        onConfirm={handleRevoke}
        onCancel={() => {
          setRevokeTarget(null)
          setRevokeReason('')
        }}
      >
        <div>
          <label className="mb-1.5 block text-xs font-semibold text-slate-700">
            Revocation Reason *
          </label>
          <textarea
            rows={3}
            required
            value={revokeReason}
            onChange={(e) => setRevokeReason(e.target.value)}
            placeholder="e.g., Incorrect recipient details — replaced by reissued certificate..."
            className="w-full rounded-xl border border-slate-200 p-3 text-sm outline-none focus:border-red-500 focus:ring-2 focus:ring-red-100"
          />
        </div>
      </ConfirmDialog>
    </div>
  )
}
