import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import {
  Award,
  CheckCircle2,
  Download,
  Printer,
  ExternalLink,
  RefreshCw,
  AlertTriangle,
  Sparkles,
  FilePlus2,
} from 'lucide-react'
import { supabase, buildVerificationUrl } from '@/lib/supabase'
import { useAuth } from '@/contexts/AuthContext'
import { useToast } from '@/contexts/ToastContext'
import { formatCertNumberPreview, formatDisplayDate, sanitizeFilename, todayIsoDate } from '@/lib/utils'
import { issueCertificate } from '@/lib/certificateService'
import { printPdfBytes, triggerBlobDownload } from '@/lib/pdfGenerator'
import { CertificateCanvas } from '@/components/certificates/CertificateCanvas'
import { LoadingSpinner, PageHeader } from '@/components/ui/SharedUI'
import type { CertificateRecord, CertificateTemplate, Signatory } from '@/types'

const COMMON_TITLES = [
  'Certificate of Completion',
  'Certificate of Participation',
  'Certificate of Achievement',
  'Certificate of Excellence',
  'Certificate of Attendance',
]

export function GenerateCertificatePage() {
  const [searchParams] = useSearchParams()
  const preselectedTemplateId = searchParams.get('templateId')
  const { profile, settings } = useAuth()
  const toast = useToast()

  const [templates, setTemplates] = useState<CertificateTemplate[]>([])
  const [signatories, setSignatories] = useState<Signatory[]>([])
  const [loading, setLoading] = useState(true)
  const [generating, setGenerating] = useState(false)

  // Form fields
  const [templateId, setTemplateId] = useState('')
  const [signatoryId, setSignatoryId] = useState('')
  const [recipientName, setRecipientName] = useState('')
  const [recipientEmail, setRecipientEmail] = useState('')
  const [recipientOrg, setRecipientOrg] = useState('')
  const [courseName, setCourseName] = useState('')
  const [certificateTitle, setCertificateTitle] = useState('Certificate of Completion')
  const [trainingStartDate, setTrainingStartDate] = useState(todayIsoDate())
  const [trainingEndDate, setTrainingEndDate] = useState(todayIsoDate())
  const [issueDate, setIssueDate] = useState(todayIsoDate())

  const [duplicateWarning, setDuplicateWarning] = useState<string | null>(null)
  const [generatedResult, setGeneratedResult] = useState<{
    record: CertificateRecord
    pdfBytes: Uint8Array
  } | null>(null)

  const previewWrapRef = useRef<HTMLDivElement>(null)
  const [previewWidth, setPreviewWidth] = useState(560)

  useEffect(() => {
    const updateWidth = () => {
      if (previewWrapRef.current) {
        setPreviewWidth(Math.max(280, previewWrapRef.current.clientWidth - 32))
      }
    }
    updateWidth()
    window.addEventListener('resize', updateWidth)
    return () => window.removeEventListener('resize', updateWidth)
  }, [])

  useEffect(() => {
    let cancelled = false
    const load = async () => {
      setLoading(true)
      try {
        const [tplRes, sigRes] = await Promise.all([
          supabase
            .from('certificate_templates')
            .select('*')
            .eq('is_active', true)
            .order('is_default', { ascending: false })
            .order('name'),
          supabase
            .from('signatories')
            .select('*')
            .eq('is_active', true)
            .order('is_default', { ascending: false })
            .order('full_name'),
        ])

        if (tplRes.error) throw tplRes.error
        if (sigRes.error) throw sigRes.error

        const tplList = (tplRes.data || []) as CertificateTemplate[]
        const sigList = (sigRes.data || []) as Signatory[]

        if (!cancelled) {
          setTemplates(tplList)
          setSignatories(sigList)

          const chosenTpl =
            tplList.find((t) => t.id === preselectedTemplateId) ||
            tplList.find((t) => t.id === settings?.default_template_id) ||
            tplList[0]

          if (chosenTpl) {
            setTemplateId(chosenTpl.id)
            const defaultSig =
              sigList.find((s) => s.id === chosenTpl.default_signatory_id) ||
              sigList.find((s) => s.id === settings?.default_signatory_id) ||
              sigList[0]
            if (defaultSig) setSignatoryId(defaultSig.id)
          } else if (sigList[0]) {
            setSignatoryId(sigList[0].id)
          }
        }
      } catch (err) {
        toast.error('Failed to load resources', err instanceof Error ? err.message : 'Database error')
      } finally {
        if (!cancelled) setLoading(false)
      }
    }
    void load()
    return () => {
      cancelled = true
    }
  }, [preselectedTemplateId, settings?.default_template_id, settings?.default_signatory_id, toast])

  const selectedTemplate = useMemo(
    () => templates.find((t) => t.id === templateId) || null,
    [templates, templateId]
  )

  const selectedSignatory = useMemo(
    () => signatories.find((s) => s.id === signatoryId) || null,
    [signatories, signatoryId]
  )

  // Live duplicate check whenever core recipient + course + dates change
  useEffect(() => {
    if (!recipientName.trim() || !courseName.trim() || !trainingStartDate || !trainingEndDate) {
      setDuplicateWarning(null)
      return
    }
    const timer = window.setTimeout(async () => {
      try {
        const { data } = await supabase.rpc('check_duplicate_certificates', {
          p_items: [
            {
              row_index: 0,
              recipient_name: recipientName.trim(),
              course_name: courseName.trim(),
              training_start_date: trainingStartDate,
              training_end_date: trainingEndDate,
            },
          ],
        })
        const matches = (data || []) as Array<{ row_index: number; existing_certificate_number: string }>
        if (matches.length > 0) {
          setDuplicateWarning(
            `An active certificate (${matches[0].existing_certificate_number}) already exists for this recipient, course, and training dates.`
          )
        } else {
          setDuplicateWarning(null)
        }
      } catch {
        setDuplicateWarning(null)
      }
    }, 450)
    return () => window.clearTimeout(timer)
  }, [recipientName, courseName, trainingStartDate, trainingEndDate])

  const previewCertNumber = useMemo(() => {
    if (generatedResult) return generatedResult.record.certificate_number
    return formatCertNumberPreview(
      settings?.cert_number_format || 'KSG-EMB-ICT-{YYYY}-{SEQ:5}',
      settings?.cert_number_prefix || 'KSG-EMB-ICT',
      (settings?.cert_sequence_current || 0) + 1,
      settings?.cert_sequence_padding || 5
    )
  }, [generatedResult, settings])

  const previewData = useMemo(
    () => ({
      recipient_name: recipientName.trim() || 'Recipient Full Name',
      course_name: courseName.trim() || 'ICT Training Programme Name',
      certificate_title: certificateTitle.trim() || 'Certificate of Completion',
      training_start_date: formatDisplayDate(trainingStartDate),
      training_end_date: formatDisplayDate(trainingEndDate),
      issue_date: formatDisplayDate(issueDate),
      certificate_number: previewCertNumber,
      signatory_name: selectedSignatory?.full_name || 'Authorized Signatory',
      signatory_designation: selectedSignatory?.designation || 'Designation',
      institution_name: settings?.institution_name || 'Kenya School of Government',
    }),
    [
      recipientName,
      courseName,
      certificateTitle,
      trainingStartDate,
      trainingEndDate,
      issueDate,
      previewCertNumber,
      selectedSignatory,
      settings?.institution_name,
    ]
  )

  const handleTemplateChange = (newId: string) => {
    setTemplateId(newId)
    const tpl = templates.find((t) => t.id === newId)
    if (tpl?.default_signatory_id && signatories.some((s) => s.id === tpl.default_signatory_id)) {
      setSignatoryId(tpl.default_signatory_id)
    }
  }

  const handleGenerate = async (e: FormEvent) => {
    e.preventDefault()
    if (!profile) return
    if (!selectedTemplate) {
      toast.warning('Select a template', 'Please choose a certificate template before generating.')
      return
    }
    if (!selectedSignatory) {
      toast.warning('Select a signatory', 'Please choose an authorized signatory.')
      return
    }
    if (trainingEndDate < trainingStartDate) {
      toast.warning('Invalid dates', 'Training completion date cannot be earlier than start date.')
      return
    }

    setGenerating(true)
    try {
      const result = await issueCertificate({
        recipientName,
        recipientEmail,
        recipientOrganization: recipientOrg,
        courseName,
        certificateTitle,
        trainingStartDate,
        trainingEndDate,
        issueDate,
        template: selectedTemplate,
        signatory: selectedSignatory,
        settings,
        profile,
      })

      setGeneratedResult({
        record: result.certificate,
        pdfBytes: result.pdfBytes,
      })
      toast.success(
        'Certificate generated!',
        `Issued ${result.certificate.certificate_number} for ${result.certificate.recipient_name}.`
      )
    } catch (err) {
      toast.error(
        'Certificate generation failed',
        err instanceof Error ? err.message : 'Unable to generate certificate.'
      )
    } finally {
      setGenerating(false)
    }
  }

  const handleDownloadGenerated = () => {
    if (!generatedResult) return
    const { record, pdfBytes } = generatedResult
    const copy = new Uint8Array(pdfBytes.byteLength)
    copy.set(pdfBytes)
    const blob = new Blob([copy.buffer], { type: 'application/pdf' })
    triggerBlobDownload(
      blob,
      `${sanitizeFilename(record.certificate_number)}_${sanitizeFilename(record.recipient_name)}.pdf`
    )
    void supabase.rpc('increment_certificate_download', { p_certificate_id: record.id })
  }

  const handlePrintGenerated = () => {
    if (!generatedResult) return
    printPdfBytes(generatedResult.pdfBytes)
  }

  const handleResetForNext = () => {
    setGeneratedResult(null)
    setRecipientName('')
    setRecipientEmail('')
    setRecipientOrg('')
    setDuplicateWarning(null)
  }

  if (loading) {
    return <LoadingSpinner label="Preparing certificate generator..." />
  }

  const previewZoom = selectedTemplate
    ? Math.min(previewWidth / Number(selectedTemplate.width_pt || 842), 500 / Number(selectedTemplate.height_pt || 595), 0.9)
    : 0.65

  return (
    <div>
      <PageHeader
        title="Generate Individual Certificate"
        subtitle="Enter recipient details, preview the live institutional certificate, and automatically generate a numbered PDF with QR verification."
        actions={
          <Link
            to="/bulk-generate"
            className="inline-flex items-center gap-2 rounded-xl border border-ksg-green-300 bg-white px-4 py-2 text-sm font-semibold text-ksg-green-900 hover:bg-ksg-green-50"
          >
            Switch to Bulk Generation
          </Link>
        }
      />

      {templates.length === 0 || signatories.length === 0 ? (
        <div className="rounded-2xl border border-ksg-gold-300 bg-ksg-gold-50 p-6 text-sm text-ksg-gold-900">
          <p className="font-bold">Setup required before generating certificates</p>
          <p className="mt-1">
            Ensure at least one active{' '}
            <Link to="/templates" className="font-semibold underline">
              certificate template
            </Link>{' '}
            and one active{' '}
            <Link to="/signatories" className="font-semibold underline">
              authorized signatory
            </Link>{' '}
            exist in the system.
          </p>
        </div>
      ) : (
        <div className="grid gap-6 xl:grid-cols-12">
          {/* LEFT: Form Panel */}
          <div className="xl:col-span-5">
            {generatedResult ? (
              <div className="rounded-2xl border-2 border-ksg-green-500 bg-white p-6 shadow-md">
                <div className="flex items-start gap-3">
                  <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-ksg-green-100 text-ksg-green-800">
                    <CheckCircle2 className="h-6 w-6" />
                  </div>
                  <div>
                    <h2 className="text-lg font-bold text-ksg-green-950">
                      Certificate Issued Successfully
                    </h2>
                    <p className="mt-0.5 text-sm text-slate-600">
                      Saved permanently in Supabase PostgreSQL and PDF stored in Supabase Storage.
                    </p>
                  </div>
                </div>

                <dl className="mt-5 space-y-2.5 rounded-xl bg-cream-50 p-4 text-xs">
                  <div className="flex justify-between gap-2">
                    <dt className="text-slate-500">Certificate Number</dt>
                    <dd className="font-mono font-bold text-ksg-green-900">
                      {generatedResult.record.certificate_number}
                    </dd>
                  </div>
                  <div className="flex justify-between gap-2">
                    <dt className="text-slate-500">Recipient</dt>
                    <dd className="font-semibold text-slate-900">{generatedResult.record.recipient_name}</dd>
                  </div>
                  <div className="flex justify-between gap-2">
                    <dt className="text-slate-500">Programme</dt>
                    <dd className="font-semibold text-slate-800 text-right">{generatedResult.record.course_name}</dd>
                  </div>
                  <div className="flex justify-between gap-2">
                    <dt className="text-slate-500">Issue Date</dt>
                    <dd className="font-medium text-slate-800">
                      {formatDisplayDate(generatedResult.record.issue_date)}
                    </dd>
                  </div>
                </dl>

                <div className="mt-5 grid grid-cols-2 gap-2.5">
                  <button
                    type="button"
                    onClick={handleDownloadGenerated}
                    className="inline-flex items-center justify-center gap-2 rounded-xl bg-ksg-green-800 px-4 py-2.5 text-sm font-semibold text-white shadow-xs hover:bg-ksg-green-900"
                  >
                    <Download className="h-4 w-4" />
                    Download PDF
                  </button>
                  <button
                    type="button"
                    onClick={handlePrintGenerated}
                    className="inline-flex items-center justify-center gap-2 rounded-xl border border-ksg-green-800 bg-white px-4 py-2.5 text-sm font-semibold text-ksg-green-900 hover:bg-ksg-green-50"
                  >
                    <Printer className="h-4 w-4" />
                    Print Certificate
                  </button>
                </div>

                <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-4">
                  <Link
                    to={`/verify/${encodeURIComponent(generatedResult.record.certificate_number)}`}
                    target="_blank"
                    className="inline-flex items-center gap-1.5 text-xs font-semibold text-ksg-green-800 hover:underline"
                  >
                    <ExternalLink className="h-3.5 w-3.5" />
                    Open Public QR Verification
                  </Link>
                  <button
                    type="button"
                    onClick={handleResetForNext}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-cream-100 px-3 py-1.5 text-xs font-semibold text-ksg-green-950 hover:bg-cream-200"
                  >
                    <RefreshCw className="h-3.5 w-3.5" />
                    Generate Another
                  </button>
                </div>
              </div>
            ) : (
              <form
                onSubmit={handleGenerate}
                className="space-y-4 rounded-2xl border border-cream-200 bg-white p-6 shadow-xs"
              >
                <div className="flex items-center gap-2 border-b border-slate-100 pb-3">
                  <FilePlus2 className="h-5 w-5 text-ksg-green-800" />
                  <h2 className="text-base font-bold text-slate-900">Certificate Details</h2>
                </div>

                {duplicateWarning ? (
                  <div className="flex items-start gap-2.5 rounded-xl border border-amber-300 bg-amber-50 p-3.5 text-xs text-amber-900">
                    <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-700" />
                    <div>
                      <p className="font-bold">Potential Duplicate Detected</p>
                      <p className="mt-0.5">{duplicateWarning}</p>
                    </div>
                  </div>
                ) : null}

                <div>
                  <label className="mb-1.5 block text-xs font-semibold text-slate-700">
                    1. Certificate Template *
                  </label>
                  <select
                    required
                    value={templateId}
                    onChange={(e) => handleTemplateChange(e.target.value)}
                    className="w-full rounded-xl border border-slate-200 bg-slate-50/50 px-3.5 py-2.5 text-sm outline-none focus:border-ksg-green-700 focus:bg-white focus:ring-3 focus:ring-ksg-green-100"
                  >
                    {templates.map((t) => (
                      <option key={t.id} value={t.id}>
                        {t.name} ({t.page_size} {t.orientation})
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="mb-1.5 block text-xs font-semibold text-slate-700">
                    2. Recipient Full Name *
                  </label>
                  <input
                    type="text"
                    required
                    value={recipientName}
                    onChange={(e) => setRecipientName(e.target.value)}
                    placeholder="e.g., Jane Wanjiku Mwangi"
                    className="w-full rounded-xl border border-slate-200 bg-slate-50/50 px-3.5 py-2.5 text-sm outline-none focus:border-ksg-green-700 focus:bg-white focus:ring-3 focus:ring-ksg-green-100"
                  />
                </div>

                <div>
                  <label className="mb-1.5 block text-xs font-semibold text-slate-700">
                    3. Course / Training Programme *
                  </label>
                  <input
                    type="text"
                    required
                    value={courseName}
                    onChange={(e) => setCourseName(e.target.value)}
                    placeholder="e.g., Cybersecurity & Enterprise Network Administration"
                    className="w-full rounded-xl border border-slate-200 bg-slate-50/50 px-3.5 py-2.5 text-sm outline-none focus:border-ksg-green-700 focus:bg-white focus:ring-3 focus:ring-ksg-green-100"
                  />
                </div>

                <div>
                  <label className="mb-1.5 block text-xs font-semibold text-slate-700">
                    4. Certificate Title *
                  </label>
                  <input
                    type="text"
                    required
                    value={certificateTitle}
                    onChange={(e) => setCertificateTitle(e.target.value)}
                    placeholder="Certificate of Completion"
                    className="w-full rounded-xl border border-slate-200 bg-slate-50/50 px-3.5 py-2.5 text-sm outline-none focus:border-ksg-green-700 focus:bg-white focus:ring-3 focus:ring-ksg-green-100"
                  />
                  <div className="mt-1.5 flex flex-wrap gap-1.5">
                    {COMMON_TITLES.map((t) => (
                      <button
                        key={t}
                        type="button"
                        onClick={() => setCertificateTitle(t)}
                        className={`rounded-full px-2.5 py-0.5 text-[11px] font-medium transition ${
                          certificateTitle === t
                            ? 'bg-ksg-green-800 text-white'
                            : 'bg-cream-100 text-slate-700 hover:bg-ksg-green-50'
                        }`}
                      >
                        {t.replace('Certificate of ', '')}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="grid gap-3 sm:grid-cols-3">
                  <div>
                    <label className="mb-1.5 block text-xs font-semibold text-slate-700">
                      5. Start Date *
                    </label>
                    <input
                      type="date"
                      required
                      value={trainingStartDate}
                      onChange={(e) => setTrainingStartDate(e.target.value)}
                      className="w-full rounded-xl border border-slate-200 bg-slate-50/50 px-3 py-2 text-xs outline-none focus:border-ksg-green-700 focus:bg-white"
                    />
                  </div>
                  <div>
                    <label className="mb-1.5 block text-xs font-semibold text-slate-700">
                      6. Completion Date *
                    </label>
                    <input
                      type="date"
                      required
                      min={trainingStartDate}
                      value={trainingEndDate}
                      onChange={(e) => setTrainingEndDate(e.target.value)}
                      className="w-full rounded-xl border border-slate-200 bg-slate-50/50 px-3 py-2 text-xs outline-none focus:border-ksg-green-700 focus:bg-white"
                    />
                  </div>
                  <div>
                    <label className="mb-1.5 block text-xs font-semibold text-slate-700">
                      7. Issue Date *
                    </label>
                    <input
                      type="date"
                      required
                      value={issueDate}
                      onChange={(e) => setIssueDate(e.target.value)}
                      className="w-full rounded-xl border border-slate-200 bg-slate-50/50 px-3 py-2 text-xs outline-none focus:border-ksg-green-700 focus:bg-white"
                    />
                  </div>
                </div>

                <div>
                  <label className="mb-1.5 block text-xs font-semibold text-slate-700">
                    8. Authorized Signatory *
                  </label>
                  <select
                    required
                    value={signatoryId}
                    onChange={(e) => setSignatoryId(e.target.value)}
                    className="w-full rounded-xl border border-slate-200 bg-slate-50/50 px-3.5 py-2.5 text-sm outline-none focus:border-ksg-green-700 focus:bg-white"
                  >
                    {signatories.map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.full_name} — {s.designation}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="grid gap-3 border-t border-slate-100 pt-3 sm:grid-cols-2">
                  <div>
                    <label className="mb-1 block text-[11px] font-medium text-slate-500">
                      Recipient Email (Optional)
                    </label>
                    <input
                      type="email"
                      value={recipientEmail}
                      onChange={(e) => setRecipientEmail(e.target.value)}
                      placeholder="Optional record info"
                      className="w-full rounded-lg border border-slate-200 px-3 py-1.5 text-xs outline-none focus:border-ksg-green-700"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-[11px] font-medium text-slate-500">
                      Ministry / Organization (Optional)
                    </label>
                    <input
                      type="text"
                      value={recipientOrg}
                      onChange={(e) => setRecipientOrg(e.target.value)}
                      placeholder="Optional record info"
                      className="w-full rounded-lg border border-slate-200 px-3 py-1.5 text-xs outline-none focus:border-ksg-green-700"
                    />
                  </div>
                </div>

                <button
                  type="submit"
                  disabled={generating || Boolean(duplicateWarning && settings?.prevent_duplicate_certificates)}
                  className="mt-2 flex w-full items-center justify-center gap-2 rounded-xl bg-ksg-green-800 px-5 py-3 text-sm font-bold text-white shadow-sm transition hover:bg-ksg-green-900 disabled:cursor-not-allowed disabled:opacity-55"
                >
                  {generating ? (
                    <>
                      <span className="h-4 w-4 animate-spin rounded-full border-2 border-white/30 border-t-white" />
                      Generating PDF & Saving Record...
                    </>
                  ) : (
                    <>
                      <Award className="h-4.5 w-4.5 text-ksg-gold-300" />
                      Generate Certificate
                    </>
                  )}
                </button>
              </form>
            )}
          </div>

          {/* RIGHT: Live Certificate Preview */}
          <div className="xl:col-span-7">
            <div className="sticky top-22 rounded-2xl border border-cream-200 bg-white shadow-xs overflow-hidden">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-cream-200 bg-cream-50/70 px-5 py-3.5">
                <div className="flex items-center gap-2">
                  <Sparkles className="h-4 w-4 text-ksg-gold-600" />
                  <h3 className="text-sm font-bold text-ksg-green-950">Real-Time Certificate Preview</h3>
                </div>
                <span className="rounded-full border border-ksg-green-200 bg-white px-3 py-0.5 font-mono text-[11px] font-semibold text-ksg-green-800">
                  {generatedResult ? 'Assigned: ' : 'Next Est.: '}
                  {previewCertNumber}
                </span>
              </div>

              <div
                ref={previewWrapRef}
                className="designer-workspace-bg flex min-h-[420px] items-center justify-center overflow-auto p-6"
              >
                {selectedTemplate ? (
                  <CertificateCanvas
                    template={selectedTemplate}
                    data={previewData}
                    institutionLogoUrl={settings?.institution_logo_url}
                    signatureUrl={selectedSignatory?.signature_url}
                    verificationUrl={buildVerificationUrl(previewCertNumber, settings?.verification_base_url)}
                    qrEnabled={settings?.qr_verification_enabled ?? true}
                    zoom={previewZoom}
                  />
                ) : null}
              </div>

              <div className="flex items-center justify-between border-t border-slate-100 bg-white px-5 py-3 text-xs text-slate-500">
                <span>
                  {selectedTemplate
                    ? `${selectedTemplate.name} • ${selectedTemplate.page_size} ${selectedTemplate.orientation}`
                    : 'No template selected'}
                </span>
                <span>Vector PDF + Scannable QR Verification</span>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
