import { useCallback, useEffect, useMemo, useRef, useState, type ChangeEvent } from 'react'
import * as XLSX from 'xlsx'
import JSZip from 'jszip'
import {
  Upload,
  FileSpreadsheet,
  Download,
  CheckCircle2,
  AlertTriangle,
  XCircle,
  Eye,
  Trash2,
  Play,
  Archive,
  FileText,
  RefreshCw,
  X,
} from 'lucide-react'
import { supabase, buildVerificationUrl } from '@/lib/supabase'
import { useAuth } from '@/contexts/AuthContext'
import { useToast } from '@/contexts/ToastContext'
import { formatDateTime, formatDisplayDate, logActivity, sanitizeFilename, todayIsoDate } from '@/lib/utils'
import { issueCertificate, reserveCertificateNumbers } from '@/lib/certificateService'
import { getCachedSignatories, getCachedSync, getCachedTemplates, invalidateCache } from '@/lib/queryCache'
import { mergePdfDocuments, triggerBlobDownload } from '@/lib/pdfGenerator'
import { uploadCertificatePdf } from '@/lib/storage'
import { sanitizeImportedText, sanitizeRowsForExcel } from '@/lib/security'
import { CertificateCanvas } from '@/components/certificates/CertificateCanvas'
import { LoadingSpinner, PageHeader, StatusBadge } from '@/components/ui/SharedUI'
import type { CertificateBatch, CertificateTemplate, Signatory } from '@/types'

type MappedField =
  | 'recipient_name'
  | 'course_name'
  | 'certificate_title'
  | 'training_start_date'
  | 'training_end_date'
  | 'issue_date'

interface BulkRow {
  rowNumber: number
  recipient_name: string
  course_name: string
  certificate_title: string
  training_start_date: string
  training_end_date: string
  issue_date: string
  raw: Record<string, unknown>
  errors: string[]
  duplicateReason: string | null
  runStatus: 'idle' | 'generating' | 'generated' | 'failed' | 'skipped_duplicate'
  certificateNumber?: string
  verificationUrl?: string
  errorMessage?: string
}

const FIELD_META: ReadonlyArray<{ key: MappedField; label: string; required: boolean; aliases: string[] }> = [
  {
    key: 'recipient_name',
    label: 'Full Name',
    required: true,
    aliases: ['full name', 'fullname', 'recipient name', 'recipient', 'participant name', 'participant', 'name'],
  },
  {
    key: 'course_name',
    label: 'Course Name',
    required: true,
    aliases: ['course name', 'course', 'programme', 'program', 'training programme', 'training program', 'training'],
  },
  {
    key: 'certificate_title',
    label: 'Certificate Title',
    required: true,
    aliases: ['certificate title', 'title', 'award title', 'certificate type'],
  },
  {
    key: 'training_start_date',
    label: 'Training Start Date',
    required: true,
    aliases: ['training start date', 'start date', 'date started', 'from date', 'from', 'start'],
  },
  {
    key: 'training_end_date',
    label: 'Training End Date',
    required: true,
    aliases: ['training end date', 'end date', 'completion date', 'to date', 'to', 'end'],
  },
  {
    key: 'issue_date',
    label: 'Issue Date',
    required: true,
    aliases: ['issue date', 'date issued', 'issued on', 'certificate date', 'issued'],
  },
]

function parseFlexibleDate(value: unknown): string {
  if (value === null || value === undefined || value === '') return ''

  // Excel serial date number
  if (typeof value === 'number' && value > 20000 && value < 80000) {
    const parsed = XLSX.SSF.parse_date_code(value)
    if (parsed && parsed.y && parsed.m && parsed.d) {
      return `${String(parsed.y).padStart(4, '0')}-${String(parsed.m).padStart(2, '0')}-${String(parsed.d).padStart(2, '0')}`
    }
  }

  if (value instanceof Date && !Number.isNaN(value.getTime())) {
    return `${value.getFullYear()}-${String(value.getMonth() + 1).padStart(2, '0')}-${String(value.getDate()).padStart(2, '0')}`
  }

  const str = String(value).trim()
  if (!str) return ''

  // YYYY-MM-DD
  if (/^\d{4}-\d{2}-\d{2}$/.test(str)) return str

  // DD/MM/YYYY or DD-MM-YYYY
  const dmy = /^(\d{1,2})[/-](\d{1,2})[/-](\d{4})$/.exec(str)
  if (dmy) {
    const d = Number(dmy[1])
    const m = Number(dmy[2])
    const y = Number(dmy[3])
    if (m >= 1 && m <= 12 && d >= 1 && d <= 31) {
      return `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`
    }
  }

  const fallback = new Date(str)
  if (!Number.isNaN(fallback.getTime())) {
    return `${fallback.getFullYear()}-${String(fallback.getMonth() + 1).padStart(2, '0')}-${String(fallback.getDate()).padStart(2, '0')}`
  }

  return ''
}

function autoDetectMapping(headers: string[]): Record<MappedField, string> {
  const mapping: Record<MappedField, string> = {
    recipient_name: '',
    course_name: '',
    certificate_title: '',
    training_start_date: '',
    training_end_date: '',
    issue_date: '',
  }

  const normalized = headers.map((h) => ({ raw: h, norm: h.trim().toLowerCase().replace(/[_\-]+/g, ' ') }))

  for (const field of FIELD_META) {
    const exact = normalized.find((h) => field.aliases.includes(h.norm))
    if (exact) {
      mapping[field.key] = exact.raw
      continue
    }
    const partial = normalized.find((h) => field.aliases.some((alias) => h.norm.includes(alias)))
    if (partial) {
      mapping[field.key] = partial.raw
    }
  }

  return mapping
}

export function BulkGeneratePage() {
  const { profile, settings } = useAuth()
  const toast = useToast()
  const fileInputRef = useRef<HTMLInputElement>(null)

  const cachedTpls = getCachedSync<CertificateTemplate[]>('templates:active')
  const cachedSigs = getCachedSync<Signatory[]>('signatories:active')
  const [templates, setTemplates] = useState<CertificateTemplate[]>(cachedTpls || [])
  const [signatories, setSignatories] = useState<Signatory[]>(cachedSigs || [])
  const [recentBatches, setRecentBatches] = useState<CertificateBatch[]>([])
  const [loadingInit, setLoadingInit] = useState(!(cachedTpls && cachedSigs))

  // File & Mapping state
  const [filename, setFilename] = useState('')
  const [rawHeaders, setRawHeaders] = useState<string[]>([])
  const [rawRecords, setRawRecords] = useState<Record<string, unknown>[]>([])
  const [mapping, setMapping] = useState<Record<MappedField, string>>({
    recipient_name: '',
    course_name: '',
    certificate_title: '',
    training_start_date: '',
    training_end_date: '',
    issue_date: '',
  })

  // Fallback defaults for missing optional/common columns
  const [defaultTitle, setDefaultTitle] = useState('Certificate of Completion')
  const [defaultStartDate, setDefaultStartDate] = useState(todayIsoDate())
  const [defaultEndDate, setDefaultEndDate] = useState(todayIsoDate())
  const [defaultIssueDate, setDefaultIssueDate] = useState(todayIsoDate())

  const [rows, setRows] = useState<BulkRow[]>([])
  const [rowFilter, setRowFilter] = useState<'all' | 'valid' | 'errors' | 'duplicates'>('all')
  const [checkingDbDuplicates, setCheckingDbDuplicates] = useState(false)

  // Generation options
  const [templateId, setTemplateId] = useState('')
  const [signatoryId, setSignatoryId] = useState('')
  const [mergeSinglePdf, setMergeSinglePdf] = useState(false)
  const [previewRow, setPreviewRow] = useState<BulkRow | null>(null)

  // Execution progress & outputs
  const [running, setRunning] = useState(false)
  const [progress, setProgress] = useState({ processed: 0, total: 0, generated: 0, failed: 0 })
  const [completedBatchCode, setCompletedBatchCode] = useState<string | null>(null)
  const [zipBlob, setZipBlob] = useState<Blob | null>(null)
  const [mergedPdfBytes, setMergedPdfBytes] = useState<Uint8Array | null>(null)

  const loadInit = useCallback(async () => {
    if (!(getCachedSync('templates:active') && getCachedSync('signatories:active'))) {
      setLoadingInit(true)
    }
    try {
      const [tplList, sigList, batchRes] = await Promise.all([
        getCachedTemplates(true),
        getCachedSignatories(true),
        supabase
          .from('certificate_batches')
          .select(
            'id, batch_code, source_filename, total_records, valid_records, generated_count, failed_count, duplicate_count, status, created_at, creator:profiles!certificate_batches_created_by_fkey(full_name, email), template:certificate_templates(name)'
          )
          .order('created_at', { ascending: false })
          .limit(8),
      ])

      setTemplates(tplList)
      setSignatories(sigList)
      setRecentBatches((batchRes.data || []) as unknown as CertificateBatch[])

      const defaultTpl =
        tplList.find((t) => t.id === settings?.default_template_id) || tplList[0]
      if (defaultTpl) {
        setTemplateId((curr) => curr || defaultTpl.id)
        const sig =
          sigList.find((s) => s.id === defaultTpl.default_signatory_id) ||
          sigList.find((s) => s.id === settings?.default_signatory_id) ||
          sigList[0]
        if (sig) setSignatoryId((curr) => curr || sig.id)
      } else if (sigList[0]) {
        setSignatoryId((curr) => curr || sigList[0].id)
      }
    } catch (err) {
      toast.error('Failed to load bulk module', err instanceof Error ? err.message : 'Database error')
    } finally {
      setLoadingInit(false)
    }
  }, [settings?.default_signatory_id, settings?.default_template_id, toast])

  useEffect(() => {
    void loadInit()
  }, [loadInit])

  const selectedTemplate = useMemo(
    () => templates.find((t) => t.id === templateId) || null,
    [templates, templateId]
  )
  const selectedSignatory = useMemo(
    () => signatories.find((s) => s.id === signatoryId) || null,
    [signatories, signatoryId]
  )

  const validateAndDedupeRows = useCallback(
    async (candidateRows: BulkRow[]) => {
      // 1. Field validation + in-file duplicate check
      const seenKeys = new Map<string, number>()
      const validated = candidateRows.map((row) => {
        const errors: string[] = []
        if (!row.recipient_name.trim()) errors.push('Missing Full Name')
        if (!row.course_name.trim()) errors.push('Missing Course Name')
        if (!row.certificate_title.trim()) errors.push('Missing Certificate Title')
        if (!row.training_start_date) errors.push('Invalid/missing Start Date')
        if (!row.training_end_date) errors.push('Invalid/missing End Date')
        if (row.training_start_date && row.training_end_date && row.training_end_date < row.training_start_date) {
          errors.push('End Date precedes Start Date')
        }
        if (!row.issue_date) errors.push('Invalid/missing Issue Date')

        let duplicateReason: string | null = null
        if (errors.length === 0) {
          const key = `${row.recipient_name.trim().toLowerCase()}|${row.course_name.trim().toLowerCase()}|${row.training_start_date}|${row.training_end_date}`
          const prevRowNum = seenKeys.get(key)
          if (prevRowNum !== undefined) {
            duplicateReason = `Duplicate of Row #${prevRowNum} in uploaded file`
          } else {
            seenKeys.set(key, row.rowNumber)
          }
        }

        return { ...row, errors, duplicateReason }
      })

      setRows(validated)

      // 2. Check existing active certificates in Supabase PostgreSQL in a single RPC call
      const toCheck = validated
        .map((r, idx) => ({ r, idx }))
        .filter(({ r }) => r.errors.length === 0 && !r.duplicateReason)
        .map(({ r, idx }) => ({
          row_index: idx,
          recipient_name: r.recipient_name.trim(),
          course_name: r.course_name.trim(),
          training_start_date: r.training_start_date,
          training_end_date: r.training_end_date,
        }))

      if (toCheck.length === 0) return

      setCheckingDbDuplicates(true)
      try {
        const { data, error } = await supabase.rpc('check_duplicate_certificates', {
          p_items: toCheck,
        })
        if (!error && Array.isArray(data) && data.length > 0) {
          const dbMatchMap = new Map<number, string>()
          for (const m of data as Array<{ row_index: number; existing_certificate_number: string }>) {
            dbMatchMap.set(m.row_index, m.existing_certificate_number)
          }
          setRows((prev) =>
            prev.map((row, idx) => {
              const existingCert = dbMatchMap.get(idx)
              return existingCert
                ? { ...row, duplicateReason: `Already issued in DB (${existingCert})` }
                : row
            })
          )
        }
      } finally {
        setCheckingDbDuplicates(false)
      }
    },
    []
  )

  const rebuildRowsFromMapping = useCallback(
    (
      records: Record<string, unknown>[],
      colMap: Record<MappedField, string>,
      fallbacks: { title: string; start: string; end: string; issue: string }
    ) => {
      const built: BulkRow[] = records.map((rec, idx) => {
        const readStr = (col: string) => (col ? sanitizeImportedText(rec[col], 200) : '')
        const parsedStart = colMap.training_start_date ? parseFlexibleDate(rec[colMap.training_start_date]) : ''
        const parsedEnd = colMap.training_end_date ? parseFlexibleDate(rec[colMap.training_end_date]) : ''
        const parsedIssue = colMap.issue_date ? parseFlexibleDate(rec[colMap.issue_date]) : ''

        return {
          rowNumber: idx + 1,
          recipient_name: readStr(colMap.recipient_name),
          course_name: readStr(colMap.course_name),
          certificate_title: readStr(colMap.certificate_title) || fallbacks.title,
          training_start_date: parsedStart || fallbacks.start,
          training_end_date: parsedEnd || fallbacks.end,
          issue_date: parsedIssue || fallbacks.issue,
          raw: rec,
          errors: [],
          duplicateReason: null,
          runStatus: 'idle',
        }
      })
      void validateAndDedupeRows(built)
    },
    [validateAndDedupeRows]
  )

  const handleFileUpload = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0]
    if (!file) return

    try {
      const buf = await file.arrayBuffer()
      const workbook = XLSX.read(buf, { type: 'array', cellDates: true })
      const firstSheet = workbook.SheetNames[0]
      if (!firstSheet) throw new Error('The uploaded file contains no readable sheets.')
      const sheet = workbook.Sheets[firstSheet]
      const json = XLSX.utils.sheet_to_json<Record<string, unknown>>(sheet, { defval: '' })

      if (json.length === 0) {
        toast.warning('Empty spreadsheet', 'No recipient rows were found in the uploaded file.')
        return
      }

      const headers = Object.keys(json[0])
      const detected = autoDetectMapping(headers)

      setFilename(file.name)
      setRawHeaders(headers)
      setRawRecords(json)
      setMapping(detected)
      setCompletedBatchCode(null)
      setZipBlob(null)
      setMergedPdfBytes(null)

      rebuildRowsFromMapping(json, detected, {
        title: defaultTitle,
        start: defaultStartDate,
        end: defaultEndDate,
        issue: defaultIssueDate,
      })

      toast.success('File imported', `Detected ${json.length} recipient rows and ${headers.length} columns.`)
    } catch (err) {
      toast.error('File parse failed', err instanceof Error ? err.message : 'Unable to parse Excel/CSV file.')
    } finally {
      e.target.value = ''
    }
  }

  const handleDownloadSampleExcel = () => {
    const sampleRows = [
      {
        'Full Name': 'Jane Wanjiku Mwangi',
        'Course Name': 'Cybersecurity & Enterprise Network Administration',
        'Certificate Title': 'Certificate of Completion',
        'Training Start Date': '2026-05-12',
        'Training End Date': '2026-05-23',
        'Issue Date': todayIsoDate(),
      },
      {
        'Full Name': 'David Kamau Njoroge',
        'Course Name': 'Cybersecurity & Enterprise Network Administration',
        'Certificate Title': 'Certificate of Completion',
        'Training Start Date': '2026-05-12',
        'Training End Date': '2026-05-23',
        'Issue Date': todayIsoDate(),
      },
      {
        'Full Name': 'Grace Akinyi Otieno',
        'Course Name': 'Public Sector Data Analytics & Visualization',
        'Certificate Title': 'Certificate of Excellence',
        'Training Start Date': '2026-05-18',
        'Training End Date': '2026-05-22',
        'Issue Date': todayIsoDate(),
      },
    ]

    const ws = XLSX.utils.json_to_sheet(sampleRows)
    ws['!cols'] = [{ wch: 26 }, { wch: 46 }, { wch: 26 }, { wch: 20 }, { wch: 20 }, { wch: 16 }]
    const wb = XLSX.utils.book_new()
    XLSX.utils.book_append_sheet(wb, ws, 'Recipients')
    XLSX.writeFile(wb, 'KSG_Embu_ICT_Bulk_Certificates_Sample.xlsx')
  }

  const handleMappingChange = (field: MappedField, column: string) => {
    const nextMap = { ...mapping, [field]: column }
    setMapping(nextMap)
    rebuildRowsFromMapping(rawRecords, nextMap, {
      title: defaultTitle,
      start: defaultStartDate,
      end: defaultEndDate,
      issue: defaultIssueDate,
    })
  }

  const handleEditCell = (rowNumber: number, field: MappedField, value: string) => {
    const updated = rows.map((r) => (r.rowNumber === rowNumber ? { ...r, [field]: value } : r))
    void validateAndDedupeRows(updated)
  }

  const handleRemoveRow = (rowNumber: number) => {
    const updated = rows.filter((r) => r.rowNumber !== rowNumber)
    void validateAndDedupeRows(updated)
  }

  const stats = useMemo(() => {
    const total = rows.length
    const errorCount = rows.filter((r) => r.errors.length > 0).length
    const duplicateCount = rows.filter((r) => r.errors.length === 0 && Boolean(r.duplicateReason)).length
    const validCount = total - errorCount - duplicateCount
    const generatedCount = rows.filter((r) => r.runStatus === 'generated').length
    const failedCount = rows.filter((r) => r.runStatus === 'failed').length
    return { total, validCount, errorCount, duplicateCount, generatedCount, failedCount }
  }, [rows])

  const filteredRows = useMemo(() => {
    if (rowFilter === 'valid') return rows.filter((r) => r.errors.length === 0 && !r.duplicateReason)
    if (rowFilter === 'errors') return rows.filter((r) => r.errors.length > 0 || r.runStatus === 'failed')
    if (rowFilter === 'duplicates') return rows.filter((r) => Boolean(r.duplicateReason))
    return rows
  }, [rows, rowFilter])

  const handleRunBulkGeneration = async () => {
    if (!profile || !selectedTemplate || !selectedSignatory) {
      toast.warning('Configuration incomplete', 'Select both a certificate template and authorized signatory.')
      return
    }
    const validRows = rows.filter((r) => r.errors.length === 0 && !r.duplicateReason)
    if (validRows.length === 0) {
      toast.warning('No valid rows', 'Fix validation errors or duplicate records before generating.')
      return
    }

    setRunning(true)
    setZipBlob(null)
    setMergedPdfBytes(null)
    setCompletedBatchCode(null)
    setProgress({ processed: 0, total: validRows.length, generated: 0, failed: 0 })

    const batchCode = `BATCH-${new Date().getFullYear()}-${String(Date.now()).slice(-6)}`

    try {
      // 1. Create batch record
      const { data: batchRow, error: batchErr } = await supabase
        .from('certificate_batches')
        .insert({
          batch_code: batchCode,
          source_filename: filename || 'manual_upload.xlsx',
          template_id: selectedTemplate.id,
          signatory_id: selectedSignatory.id,
          total_records: rows.length,
          valid_records: validRows.length,
          duplicate_count: stats.duplicateCount,
          status: 'processing',
          merge_single_pdf: mergeSinglePdf,
          column_mapping: mapping,
          created_by: profile.id,
        })
        .select('*')
        .single()

      if (batchErr || !batchRow) throw batchErr || new Error('Could not initialize bulk batch record.')

      // 2. Atomically reserve unique certificate numbers for all valid rows
      const reservedNumbers = await reserveCertificateNumbers(validRows.length)

      // Shared image cache so background/logo/signature are fetched only ONCE across the whole batch
      const imageBytesCache = new Map<string, { bytes: Uint8Array; format: 'png' | 'jpg' } | null>()
      const zip = new JSZip()
      const allPdfBytes: Uint8Array[] = []
      const batchItemsToInsert: Array<Record<string, unknown>> = []

      // Log skipped invalid/duplicate rows into batch items
      for (const r of rows) {
        if (r.errors.length > 0) {
          batchItemsToInsert.push({
            batch_id: batchRow.id,
            row_number: r.rowNumber,
            recipient_name: r.recipient_name || '(Empty)',
            course_name: r.course_name || null,
            certificate_title: r.certificate_title || null,
            training_start_date: r.training_start_date || null,
            training_end_date: r.training_end_date || null,
            issue_date: r.issue_date || null,
            raw_data: r.raw,
            status: 'failed',
            error_message: r.errors.join('; '),
          })
        } else if (r.duplicateReason) {
          batchItemsToInsert.push({
            batch_id: batchRow.id,
            row_number: r.rowNumber,
            recipient_name: r.recipient_name,
            course_name: r.course_name,
            certificate_title: r.certificate_title,
            training_start_date: r.training_start_date || null,
            training_end_date: r.training_end_date || null,
            issue_date: r.issue_date || null,
            raw_data: r.raw,
            status: 'skipped_duplicate',
            error_message: r.duplicateReason,
          })
        }
      }

      let generatedCount = 0
      let failedCount = 0
      let processedCount = 0
      const orderedPdfBytes: Array<Uint8Array | null> = new Array(validRows.length).fill(null)

      // 3. Process valid rows using a 4-worker parallel pool (~4x faster while preserving PDF order)
      const WORKER_CONCURRENCY = Math.min(4, validRows.length)
      let cursor = 0

      const runWorker = async () => {
        while (true) {
          const i = cursor++
          if (i >= validRows.length) break
          const row = validRows[i]
          const reservedNum = reservedNumbers[i]

          setRows((prev) =>
            prev.map((r) => (r.rowNumber === row.rowNumber ? { ...r, runStatus: 'generating' } : r))
          )

          try {
            const { certificate, pdfBytes } = await issueCertificate({
              recipientName: row.recipient_name,
              courseName: row.course_name,
              certificateTitle: row.certificate_title,
              trainingStartDate: row.training_start_date,
              trainingEndDate: row.training_end_date,
              issueDate: row.issue_date,
              template: selectedTemplate,
              signatory: selectedSignatory,
              settings,
              profile,
              batchId: batchRow.id,
              reservedCertificateNumber: reservedNum,
              imageBytesCache,
              skipUsageIncrement: true,
              skipActivityLog: true,
            })

            generatedCount++
            orderedPdfBytes[i] = pdfBytes
            zip.file(
              `${sanitizeFilename(certificate.certificate_number)}_${sanitizeFilename(certificate.recipient_name)}.pdf`,
              pdfBytes
            )

            batchItemsToInsert.push({
              batch_id: batchRow.id,
              row_number: row.rowNumber,
              recipient_name: row.recipient_name,
              course_name: row.course_name,
              certificate_title: row.certificate_title,
              training_start_date: row.training_start_date,
              training_end_date: row.training_end_date,
              issue_date: row.issue_date,
              raw_data: row.raw,
              status: 'generated',
              certificate_id: certificate.id,
            })

            setRows((prev) =>
              prev.map((r) =>
                r.rowNumber === row.rowNumber
                  ? {
                      ...r,
                      runStatus: 'generated',
                      certificateNumber: certificate.certificate_number,
                      verificationUrl: certificate.qr_code_url,
                      errorMessage: undefined,
                    }
                  : r
              )
            )
          } catch (err) {
            failedCount++
            const msg = err instanceof Error ? err.message : 'PDF generation or database error'
            batchItemsToInsert.push({
              batch_id: batchRow.id,
              row_number: row.rowNumber,
              recipient_name: row.recipient_name,
              course_name: row.course_name,
              certificate_title: row.certificate_title,
              training_start_date: row.training_start_date || null,
              training_end_date: row.training_end_date || null,
              issue_date: row.issue_date || null,
              raw_data: row.raw,
              status: 'failed',
              error_message: msg,
            })

            setRows((prev) =>
              prev.map((r) =>
                r.rowNumber === row.rowNumber ? { ...r, runStatus: 'failed', errorMessage: msg } : r
              )
            )
          }

          processedCount++
          setProgress({
            processed: processedCount,
            total: validRows.length,
            generated: generatedCount,
            failed: failedCount,
          })
        }
      }

      // Prime first row if multiple rows so shared imageBytesCache populates once before fanning out
      if (validRows.length > 1) {
        const firstIdx = cursor++
        const firstRow = validRows[firstIdx]
        const firstNum = reservedNumbers[firstIdx]
        setRows((prev) =>
          prev.map((r) => (r.rowNumber === firstRow.rowNumber ? { ...r, runStatus: 'generating' } : r))
        )
        try {
          const { certificate, pdfBytes } = await issueCertificate({
            recipientName: firstRow.recipient_name,
            courseName: firstRow.course_name,
            certificateTitle: firstRow.certificate_title,
            trainingStartDate: firstRow.training_start_date,
            trainingEndDate: firstRow.training_end_date,
            issueDate: firstRow.issue_date,
            template: selectedTemplate,
            signatory: selectedSignatory,
            settings,
            profile,
            batchId: batchRow.id,
            reservedCertificateNumber: firstNum,
            imageBytesCache,
            skipUsageIncrement: true,
            skipActivityLog: true,
          })
          generatedCount++
          orderedPdfBytes[firstIdx] = pdfBytes
          zip.file(
            `${sanitizeFilename(certificate.certificate_number)}_${sanitizeFilename(certificate.recipient_name)}.pdf`,
            pdfBytes
          )
          batchItemsToInsert.push({
            batch_id: batchRow.id,
            row_number: firstRow.rowNumber,
            recipient_name: firstRow.recipient_name,
            course_name: firstRow.course_name,
            certificate_title: firstRow.certificate_title,
            training_start_date: firstRow.training_start_date,
            training_end_date: firstRow.training_end_date,
            issue_date: firstRow.issue_date,
            raw_data: firstRow.raw,
            status: 'generated',
            certificate_id: certificate.id,
          })
          setRows((prev) =>
            prev.map((r) =>
              r.rowNumber === firstRow.rowNumber
                ? {
                    ...r,
                    runStatus: 'generated',
                    certificateNumber: certificate.certificate_number,
                    verificationUrl: certificate.qr_code_url,
                    errorMessage: undefined,
                  }
                : r
            )
          )
        } catch (err) {
          failedCount++
          const msg = err instanceof Error ? err.message : 'PDF generation or database error'
          batchItemsToInsert.push({
            batch_id: batchRow.id,
            row_number: firstRow.rowNumber,
            recipient_name: firstRow.recipient_name,
            course_name: firstRow.course_name,
            certificate_title: firstRow.certificate_title,
            training_start_date: firstRow.training_start_date || null,
            training_end_date: firstRow.training_end_date || null,
            issue_date: firstRow.issue_date || null,
            raw_data: firstRow.raw,
            status: 'failed',
            error_message: msg,
          })
          setRows((prev) =>
            prev.map((r) =>
              r.rowNumber === firstRow.rowNumber ? { ...r, runStatus: 'failed', errorMessage: msg } : r
            )
          )
        }
        processedCount++
        setProgress({ processed: processedCount, total: validRows.length, generated: generatedCount, failed: failedCount })
      }

      await Promise.all(Array.from({ length: WORKER_CONCURRENCY }, () => runWorker()))

      for (const b of orderedPdfBytes) {
        if (b) allPdfBytes.push(b)
      }
      invalidateCache('dashboard:')
      invalidateCache('reports:')

      // 4. Insert all batch items in chunks of 100
      for (let i = 0; i < batchItemsToInsert.length; i += 100) {
        await supabase.from('certificate_batch_items').insert(batchItemsToInsert.slice(i, i + 100))
      }

      // 5. Optional combined single PDF ONLY when user explicitly opted in
      let mergedPath: string | null = null
      if (mergeSinglePdf && allPdfBytes.length > 0) {
        const merged = await mergePdfDocuments(allPdfBytes)
        setMergedPdfBytes(merged)
        mergedPath = await uploadCertificatePdf(batchCode, merged, 'batches').catch(() => null)
      }

      // 6. Generate ZIP archive containing all individual PDFs
      if (generatedCount > 0) {
        const zipOut = await zip.generateAsync({ type: 'blob' })
        setZipBlob(zipOut)
        await supabase.rpc('increment_template_usage', {
          p_template_id: selectedTemplate.id,
          p_delta: generatedCount,
        })
      }

      // 7. Finalize batch status & activity log
      const finalStatus =
        generatedCount === 0
          ? 'failed'
          : failedCount > 0 || stats.errorCount > 0 || stats.duplicateCount > 0
            ? 'completed_with_errors'
            : 'completed'

      await supabase
        .from('certificate_batches')
        .update({
          generated_count: generatedCount,
          failed_count: failedCount + stats.errorCount,
          status: finalStatus,
          merged_pdf_path: mergedPath,
          completed_at: new Date().toISOString(),
        })
        .eq('id', batchRow.id)

      await logActivity({
        profile,
        action: 'batch.completed',
        entityType: 'batch',
        entityId: batchRow.id,
        description: `Completed bulk generation ${batchCode} (${generatedCount} generated, ${failedCount + stats.errorCount} failed, ${stats.duplicateCount} duplicates skipped)`,
        metadata: {
          batch_code: batchCode,
          source_filename: filename,
          generated_count: generatedCount,
          failed_count: failedCount + stats.errorCount,
          duplicate_count: stats.duplicateCount,
        },
      })

      setCompletedBatchCode(batchCode)
      toast.success(
        'Bulk generation finished',
        `${generatedCount} individual PDF certificates created and packaged into a ZIP archive.`
      )
      await loadInit()
    } catch (err) {
      toast.error('Bulk generation error', err instanceof Error ? err.message : 'Batch failed.')
    } finally {
      setRunning(false)
    }
  }

  const handleDownloadZip = () => {
    if (!zipBlob || !completedBatchCode) return
    triggerBlobDownload(zipBlob, `KSG-Embu-Certificates-${completedBatchCode}.zip`)
  }

  const handleDownloadMergedPdf = () => {
    if (!mergedPdfBytes || !completedBatchCode) return
    const copy = new Uint8Array(mergedPdfBytes.byteLength)
    copy.set(mergedPdfBytes)
    triggerBlobDownload(
      new Blob([copy.buffer], { type: 'application/pdf' }),
      `KSG-Embu-Combined-${completedBatchCode}.pdf`
    )
  }

  const handleDownloadExcelReport = () => {
    const reportRows = rows.map((r) => ({
      'Row #': r.rowNumber,
      'Recipient Name': r.recipient_name,
      'Course Name': r.course_name,
      'Certificate Title': r.certificate_title,
      'Training Start Date': r.training_start_date,
      'Training End Date': r.training_end_date,
      'Issue Date': r.issue_date,
      'Certificate Number': r.certificateNumber || '',
      Status:
        r.runStatus === 'generated'
          ? 'Generated'
          : r.duplicateReason
            ? 'Skipped (Duplicate)'
            : r.errors.length > 0 || r.runStatus === 'failed'
              ? 'Failed'
              : 'Pending',
      'Verification URL': r.verificationUrl || '',
      Remarks: r.errorMessage || r.duplicateReason || r.errors.join('; ') || 'OK',
    }))

    const ws = XLSX.utils.json_to_sheet(sanitizeRowsForExcel(reportRows))
    ws['!cols'] = [
      { wch: 8 },
      { wch: 28 },
      { wch: 36 },
      { wch: 24 },
      { wch: 16 },
      { wch: 16 },
      { wch: 14 },
      { wch: 26 },
      { wch: 18 },
      { wch: 44 },
      { wch: 36 },
    ]
    const wb = XLSX.utils.book_new()
    XLSX.utils.book_append_sheet(wb, ws, 'Generation Results')
    XLSX.writeFile(wb, `KSG_Bulk_Report_${completedBatchCode || todayIsoDate()}.xlsx`)
  }

  if (loadingInit) {
    return <LoadingSpinner label="Loading Bulk Certificate Generation module..." />
  }

  return (
    <div className="space-y-6">
      <PageHeader
        title="Bulk Certificate Generation"
        subtitle="Upload Excel (.xlsx, .xls) or CSV recipient lists, map columns, validate & fix records, and generate individual PDF certificates packaged as a ZIP archive."
        actions={
          <button
            type="button"
            onClick={handleDownloadSampleExcel}
            className="inline-flex items-center gap-2 rounded-xl border border-ksg-green-300 bg-white px-4 py-2 text-sm font-semibold text-ksg-green-900 hover:bg-ksg-green-50"
          >
            <Download className="h-4 w-4" />
            Download Sample Excel
          </button>
        }
      />

      {/* Step 1: Upload & Configuration */}
      <div className="grid gap-6 lg:grid-cols-12">
        {/* Dropzone */}
        <div className="rounded-2xl border border-cream-200 bg-white p-6 shadow-xs lg:col-span-5">
          <h2 className="text-sm font-bold text-slate-900">1. Upload Excel or CSV Recipient List</h2>
          <p className="mt-1 text-xs text-slate-500">
            Supports <code>.xlsx</code>, <code>.xls</code>, and <code>.csv</code> spreadsheets.
          </p>

          <input
            ref={fileInputRef}
            type="file"
            accept=".xlsx,.xls,.csv"
            onChange={handleFileUpload}
            className="hidden"
          />

          <div
            onClick={() => !running && fileInputRef.current?.click()}
            className="mt-4 flex cursor-pointer flex-col items-center justify-center rounded-2xl border-2 border-dashed border-ksg-green-300 bg-ksg-green-50/40 px-6 py-8 text-center transition hover:border-ksg-green-600 hover:bg-ksg-green-50"
          >
            <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-ksg-green-800 text-ksg-gold-200 shadow-xs">
              <Upload className="h-5 w-5" />
            </div>
            <p className="mt-3 text-sm font-bold text-ksg-green-950">
              {filename ? filename : 'Click to upload Excel or CSV file'}
            </p>
            <p className="mt-1 text-xs text-slate-600">
              {rows.length > 0
                ? `${rows.length} rows imported — click to replace file`
                : 'Columns: Full Name, Course Name, Certificate Title, Training Start Date, Training End Date, Issue Date'}
            </p>
          </div>

          {/* Template & Signatory Selector */}
          <div className="mt-5 space-y-3 border-t border-slate-100 pt-4">
            <h3 className="text-xs font-bold tracking-wider text-slate-500 uppercase">
              2. Certificate Template & Signatory
            </h3>
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">Template *</label>
              <select
                value={templateId}
                disabled={running}
                onChange={(e) => setTemplateId(e.target.value)}
                className="w-full rounded-xl border border-slate-200 px-3 py-2 text-xs outline-none focus:border-ksg-green-700"
              >
                {templates.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.name} ({t.page_size} {t.orientation})
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">Authorized Signatory *</label>
              <select
                value={signatoryId}
                disabled={running}
                onChange={(e) => setSignatoryId(e.target.value)}
                className="w-full rounded-xl border border-slate-200 px-3 py-2 text-xs outline-none focus:border-ksg-green-700"
              >
                {signatories.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.full_name} — {s.designation}
                  </option>
                ))}
              </select>
            </div>
            <label className="flex items-start gap-2.5 rounded-xl bg-cream-50 p-3 text-xs text-slate-700">
              <input
                type="checkbox"
                checked={mergeSinglePdf}
                disabled={running}
                onChange={(e) => setMergeSinglePdf(e.target.checked)}
                className="mt-0.5 h-4 w-4 accent-ksg-green-800"
              />
              <span>
                <strong className="text-slate-900">Also generate one combined multi-page PDF</strong>
                <span className="mt-0.5 block text-[11px] text-slate-500">
                  Off by default — every recipient always gets an individual PDF in the ZIP archive.
                </span>
              </span>
            </label>
          </div>
        </div>

        {/* Column Mapping & Fallbacks */}
        <div className="rounded-2xl border border-cream-200 bg-white p-6 shadow-xs lg:col-span-7">
          <div className="flex items-center justify-between gap-2">
            <div>
              <h2 className="text-sm font-bold text-slate-900">3. Column Mapping & Fallback Defaults</h2>
              <p className="mt-0.5 text-xs text-slate-500">
                Columns are auto-detected from your spreadsheet headers; adjust manually if needed.
              </p>
            </div>
            {rawHeaders.length > 0 ? (
              <span className="rounded-full bg-ksg-green-50 px-2.5 py-1 text-xs font-semibold text-ksg-green-800">
                {rawHeaders.length} columns detected
              </span>
            ) : null}
          </div>

          <div className="mt-4 grid gap-3 sm:grid-cols-2">
            {FIELD_META.map((field) => (
              <div key={field.key}>
                <label className="mb-1 block text-xs font-semibold text-slate-700">
                  {field.label} {field.required ? '*' : ''}
                </label>
                <select
                  value={mapping[field.key]}
                  disabled={rawHeaders.length === 0 || running}
                  onChange={(e) => handleMappingChange(field.key, e.target.value)}
                  className="w-full rounded-xl border border-slate-200 bg-slate-50/60 px-3 py-2 text-xs outline-none focus:border-ksg-green-700 focus:bg-white disabled:opacity-50"
                >
                  <option value="">— Use Default / Not Mapped —</option>
                  {rawHeaders.map((h) => (
                    <option key={h} value={h}>
                      {h}
                    </option>
                  ))}
                </select>
              </div>
            ))}
          </div>

          {/* Fallback values for unmapped / empty cells */}
          <div className="mt-5 border-t border-slate-100 pt-4">
            <p className="mb-2.5 text-[11px] font-bold tracking-wider text-slate-400 uppercase">
              Default Fallback Values (Used When Spreadsheet Cells Are Blank)
            </p>
            <div className="grid gap-3 sm:grid-cols-4">
              <div className="sm:col-span-2">
                <label className="mb-1 block text-[11px] text-slate-600">Default Title</label>
                <input
                  type="text"
                  value={defaultTitle}
                  disabled={running}
                  onChange={(e) => {
                    setDefaultTitle(e.target.value)
                    if (rawRecords.length > 0) {
                      rebuildRowsFromMapping(rawRecords, mapping, {
                        title: e.target.value,
                        start: defaultStartDate,
                        end: defaultEndDate,
                        issue: defaultIssueDate,
                      })
                    }
                  }}
                  className="w-full rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs"
                />
              </div>
              <div>
                <label className="mb-1 block text-[11px] text-slate-600">Default Start</label>
                <input
                  type="date"
                  value={defaultStartDate}
                  disabled={running}
                  onChange={(e) => {
                    setDefaultStartDate(e.target.value)
                    if (rawRecords.length > 0) {
                      rebuildRowsFromMapping(rawRecords, mapping, {
                        title: defaultTitle,
                        start: e.target.value,
                        end: defaultEndDate,
                        issue: defaultIssueDate,
                      })
                    }
                  }}
                  className="w-full rounded-lg border border-slate-200 px-2 py-1.5 text-xs"
                />
              </div>
              <div>
                <label className="mb-1 block text-[11px] text-slate-600">Default End</label>
                <input
                  type="date"
                  value={defaultEndDate}
                  disabled={running}
                  onChange={(e) => {
                    setDefaultEndDate(e.target.value)
                    if (rawRecords.length > 0) {
                      rebuildRowsFromMapping(rawRecords, mapping, {
                        title: defaultTitle,
                        start: defaultStartDate,
                        end: e.target.value,
                        issue: defaultIssueDate,
                      })
                    }
                  }}
                  className="w-full rounded-lg border border-slate-200 px-2 py-1.5 text-xs"
                />
              </div>
              <div className="sm:col-span-2">
                <label className="mb-1 block text-[11px] text-slate-600">Default Issue Date</label>
                <input
                  type="date"
                  value={defaultIssueDate}
                  disabled={running}
                  onChange={(e) => {
                    setDefaultIssueDate(e.target.value)
                    if (rawRecords.length > 0) {
                      rebuildRowsFromMapping(rawRecords, mapping, {
                        title: defaultTitle,
                        start: defaultStartDate,
                        end: defaultEndDate,
                        issue: e.target.value,
                      })
                    }
                  }}
                  className="w-full rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs"
                />
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* Progress & Download Outputs Banner */}
      {running || completedBatchCode ? (
        <div className="rounded-2xl border-2 border-ksg-green-400 bg-white p-6 shadow-md">
          <div className="flex flex-col gap-4 md:flex-row md:items-center md:justify-between">
            <div>
              <h3 className="text-base font-bold text-ksg-green-950">
                {running
                  ? `Generating Certificates (${progress.processed} / ${progress.total})...`
                  : `Batch ${completedBatchCode} Complete`}
              </h3>
              <p className="mt-1 text-xs text-slate-600">
                Generated: <strong className="text-ksg-green-800">{progress.generated}</strong> • Failed:{' '}
                <strong className="text-red-600">{progress.failed}</strong> • Duplicates Skipped:{' '}
                <strong className="text-amber-700">{stats.duplicateCount}</strong>
              </p>
            </div>

            {!running && completedBatchCode ? (
              <div className="flex flex-wrap gap-2.5">
                {zipBlob ? (
                  <button
                    type="button"
                    onClick={handleDownloadZip}
                    className="inline-flex items-center gap-2 rounded-xl bg-ksg-green-800 px-4 py-2.5 text-xs font-bold text-white shadow-xs hover:bg-ksg-green-900"
                  >
                    <Archive className="h-4 w-4 text-ksg-gold-300" />
                    Download All PDFs (ZIP)
                  </button>
                ) : null}
                {mergedPdfBytes ? (
                  <button
                    type="button"
                    onClick={handleDownloadMergedPdf}
                    className="inline-flex items-center gap-2 rounded-xl border border-ksg-green-700 bg-ksg-green-50 px-4 py-2.5 text-xs font-bold text-ksg-green-900 hover:bg-ksg-green-100"
                  >
                    <FileText className="h-4 w-4" />
                    Download Combined PDF
                  </button>
                ) : null}
                <button
                  type="button"
                  onClick={handleDownloadExcelReport}
                  className="inline-flex items-center gap-2 rounded-xl border border-slate-200 bg-white px-4 py-2.5 text-xs font-bold text-slate-700 hover:bg-slate-50"
                >
                  <FileSpreadsheet className="h-4 w-4 text-ksg-green-700" />
                  Download Excel Report
                </button>
              </div>
            ) : null}
          </div>

          <div className="mt-4 h-2.5 w-full overflow-hidden rounded-full bg-cream-200">
            <div
              style={{
                width: `${progress.total > 0 ? Math.round((progress.processed / progress.total) * 100) : 0}%`,
              }}
              className="h-full rounded-full bg-ksg-green-700 transition-all duration-300"
            />
          </div>
        </div>
      ) : null}

      {/* Step 4: Imported Recipient Preview & Inline Correction Table */}
      {rows.length > 0 ? (
        <div className="overflow-hidden rounded-2xl border border-cream-200 bg-white shadow-xs">
          <div className="flex flex-col gap-3 border-b border-cream-200 bg-cream-50/70 p-4 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => setRowFilter('all')}
                className={`rounded-lg px-3 py-1.5 text-xs font-semibold ${
                  rowFilter === 'all' ? 'bg-ksg-green-800 text-white' : 'bg-white text-slate-700 border border-slate-200'
                }`}
              >
                All ({stats.total})
              </button>
              <button
                type="button"
                onClick={() => setRowFilter('valid')}
                className={`rounded-lg px-3 py-1.5 text-xs font-semibold ${
                  rowFilter === 'valid' ? 'bg-ksg-green-700 text-white' : 'bg-white text-ksg-green-800 border border-ksg-green-200'
                }`}
              >
                Valid ({stats.validCount})
              </button>
              <button
                type="button"
                onClick={() => setRowFilter('errors')}
                className={`rounded-lg px-3 py-1.5 text-xs font-semibold ${
                  rowFilter === 'errors' ? 'bg-red-600 text-white' : 'bg-white text-red-700 border border-red-200'
                }`}
              >
                Errors ({stats.errorCount + stats.failedCount})
              </button>
              <button
                type="button"
                onClick={() => setRowFilter('duplicates')}
                className={`rounded-lg px-3 py-1.5 text-xs font-semibold ${
                  rowFilter === 'duplicates' ? 'bg-amber-600 text-white' : 'bg-white text-amber-800 border border-amber-200'
                }`}
              >
                Duplicates ({stats.duplicateCount})
              </button>
              {checkingDbDuplicates ? (
                <span className="inline-flex items-center gap-1.5 text-xs text-slate-500">
                  <RefreshCw className="h-3.5 w-3.5 animate-spin" />
                  Checking existing records...
                </span>
              ) : null}
            </div>

            <button
              type="button"
              onClick={handleRunBulkGeneration}
              disabled={running || stats.validCount === 0 || !selectedTemplate || !selectedSignatory}
              className="inline-flex items-center justify-center gap-2 rounded-xl bg-ksg-green-800 px-5 py-2.5 text-xs font-bold text-white shadow-xs transition hover:bg-ksg-green-900 disabled:cursor-not-allowed disabled:opacity-50"
            >
              <Play className="h-4 w-4 text-ksg-gold-300" />
              {running
                ? 'Generating Batch...'
                : `Generate ${stats.validCount} Valid Certificate${stats.validCount === 1 ? '' : 's'}`}
            </button>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-slate-200 bg-slate-50 text-[11px] font-bold text-slate-600 uppercase">
                <tr>
                  <th className="px-3 py-3">#</th>
                  <th className="px-3 py-3">Full Name</th>
                  <th className="px-3 py-3">Course / Programme</th>
                  <th className="px-3 py-3">Certificate Title</th>
                  <th className="px-3 py-3">Start Date</th>
                  <th className="px-3 py-3">End Date</th>
                  <th className="px-3 py-3">Issue Date</th>
                  <th className="px-3 py-3">Validation / Status</th>
                  <th className="px-3 py-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filteredRows.map((row) => (
                  <tr
                    key={row.rowNumber}
                    className={
                      row.runStatus === 'generated'
                        ? 'bg-ksg-green-50/40'
                        : row.errors.length > 0 || row.runStatus === 'failed'
                          ? 'bg-red-50/40'
                          : row.duplicateReason
                            ? 'bg-amber-50/40'
                            : 'hover:bg-slate-50/60'
                    }
                  >
                    <td className="px-3 py-2 font-mono text-slate-500">{row.rowNumber}</td>
                    <td className="px-3 py-2">
                      <input
                        type="text"
                        disabled={running || row.runStatus === 'generated'}
                        value={row.recipient_name}
                        onChange={(e) => handleEditCell(row.rowNumber, 'recipient_name', e.target.value)}
                        className="w-40 rounded-lg border border-transparent bg-transparent px-1.5 py-1 font-medium text-slate-900 hover:border-slate-200 focus:border-ksg-green-700 focus:bg-white focus:outline-none"
                      />
                    </td>
                    <td className="px-3 py-2">
                      <input
                        type="text"
                        disabled={running || row.runStatus === 'generated'}
                        value={row.course_name}
                        onChange={(e) => handleEditCell(row.rowNumber, 'course_name', e.target.value)}
                        className="w-48 rounded-lg border border-transparent bg-transparent px-1.5 py-1 text-slate-800 hover:border-slate-200 focus:border-ksg-green-700 focus:bg-white focus:outline-none"
                      />
                    </td>
                    <td className="px-3 py-2">
                      <input
                        type="text"
                        disabled={running || row.runStatus === 'generated'}
                        value={row.certificate_title}
                        onChange={(e) => handleEditCell(row.rowNumber, 'certificate_title', e.target.value)}
                        className="w-40 rounded-lg border border-transparent bg-transparent px-1.5 py-1 text-slate-700 hover:border-slate-200 focus:border-ksg-green-700 focus:bg-white focus:outline-none"
                      />
                    </td>
                    <td className="px-3 py-2">
                      <input
                        type="date"
                        disabled={running || row.runStatus === 'generated'}
                        value={row.training_start_date}
                        onChange={(e) => handleEditCell(row.rowNumber, 'training_start_date', e.target.value)}
                        className="rounded-lg border border-slate-200 bg-white px-2 py-1 text-[11px]"
                      />
                    </td>
                    <td className="px-3 py-2">
                      <input
                        type="date"
                        disabled={running || row.runStatus === 'generated'}
                        value={row.training_end_date}
                        onChange={(e) => handleEditCell(row.rowNumber, 'training_end_date', e.target.value)}
                        className="rounded-lg border border-slate-200 bg-white px-2 py-1 text-[11px]"
                      />
                    </td>
                    <td className="px-3 py-2">
                      <input
                        type="date"
                        disabled={running || row.runStatus === 'generated'}
                        value={row.issue_date}
                        onChange={(e) => handleEditCell(row.rowNumber, 'issue_date', e.target.value)}
                        className="rounded-lg border border-slate-200 bg-white px-2 py-1 text-[11px]"
                      />
                    </td>
                    <td className="px-3 py-2">
                      {row.runStatus === 'generated' ? (
                        <div className="space-y-0.5">
                          <span className="inline-flex items-center gap-1 font-semibold text-ksg-green-800">
                            <CheckCircle2 className="h-3.5 w-3.5" />
                            Generated
                          </span>
                          <p className="font-mono text-[10px] text-slate-600">{row.certificateNumber}</p>
                        </div>
                      ) : row.runStatus === 'generating' ? (
                        <span className="inline-flex items-center gap-1 font-semibold text-blue-700">
                          <RefreshCw className="h-3.5 w-3.5 animate-spin" />
                          Generating...
                        </span>
                      ) : row.runStatus === 'failed' ? (
                        <span className="inline-flex items-start gap-1 text-red-700">
                          <XCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                          <span>{row.errorMessage}</span>
                        </span>
                      ) : row.errors.length > 0 ? (
                        <span className="inline-flex items-start gap-1 text-red-700">
                          <XCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                          <span>{row.errors.join(', ')}</span>
                        </span>
                      ) : row.duplicateReason ? (
                        <span className="inline-flex items-start gap-1 text-amber-800">
                          <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                          <span>{row.duplicateReason}</span>
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1 font-semibold text-ksg-green-700">
                          <CheckCircle2 className="h-3.5 w-3.5" />
                          Ready
                        </span>
                      )}
                    </td>
                    <td className="px-3 py-2 text-right">
                      <div className="inline-flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() => setPreviewRow(row)}
                          className="rounded-lg border border-slate-200 bg-white p-1.5 text-slate-600 hover:bg-ksg-green-50 hover:text-ksg-green-800"
                          title="Preview Certificate"
                        >
                          <Eye className="h-3.5 w-3.5" />
                        </button>
                        {!running && row.runStatus !== 'generated' ? (
                          <button
                            type="button"
                            onClick={() => handleRemoveRow(row.rowNumber)}
                            className="rounded-lg border border-slate-200 bg-white p-1.5 text-slate-500 hover:bg-red-50 hover:text-red-600"
                            title="Remove Row"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        ) : null}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      ) : null}

      {/* Recent Bulk Generation History */}
      <div className="overflow-hidden rounded-2xl border border-cream-200 bg-white shadow-xs">
        <div className="border-b border-cream-200 px-5 py-4">
          <h2 className="text-sm font-bold text-slate-900">Recent Bulk Generation Activities</h2>
          <p className="text-xs text-slate-500">Recorded bulk issuance sessions stored in Supabase.</p>
        </div>
        {recentBatches.length === 0 ? (
          <div className="p-8 text-center text-xs text-slate-500">
            No bulk certificate batches have been executed yet.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-slate-100 bg-cream-50/70 text-[11px] font-bold text-slate-600 uppercase">
                <tr>
                  <th className="px-4 py-3">Batch Code</th>
                  <th className="px-4 py-3">Source File</th>
                  <th className="px-4 py-3">Template</th>
                  <th className="px-4 py-3">Generated / Total</th>
                  <th className="px-4 py-3">Status</th>
                  <th className="px-4 py-3">Executed By</th>
                  <th className="px-4 py-3">Date</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {recentBatches.map((b) => (
                  <tr key={b.id} className="hover:bg-slate-50/60">
                    <td className="px-4 py-3 font-mono font-bold text-ksg-green-900">{b.batch_code}</td>
                    <td className="px-4 py-3 font-medium text-slate-800">{b.source_filename}</td>
                    <td className="px-4 py-3 text-slate-600">{b.template?.name || '—'}</td>
                    <td className="px-4 py-3">
                      <span className="font-bold text-ksg-green-800">{b.generated_count}</span>
                      <span className="text-slate-400"> / {b.total_records}</span>
                      {b.failed_count > 0 ? (
                        <span className="ml-2 text-red-600">({b.failed_count} failed)</span>
                      ) : null}
                    </td>
                    <td className="px-4 py-3">
                      <StatusBadge status={b.status} />
                    </td>
                    <td className="px-4 py-3 text-slate-700">{b.creator?.full_name || '—'}</td>
                    <td className="px-4 py-3 text-slate-500">{formatDateTime(b.created_at)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Row Certificate Preview Modal */}
      {previewRow && selectedTemplate ? (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4 backdrop-blur-xs">
          <div className="max-h-[92vh] w-full max-w-4xl overflow-hidden rounded-2xl bg-white shadow-2xl">
            <div className="flex items-center justify-between border-b border-slate-100 px-5 py-3.5">
              <div>
                <h3 className="text-sm font-bold text-slate-900">
                  Row #{previewRow.rowNumber} Preview — {previewRow.recipient_name || 'Unnamed Recipient'}
                </h3>
                <p className="text-xs text-slate-500">{previewRow.course_name}</p>
              </div>
              <button
                type="button"
                onClick={() => setPreviewRow(null)}
                className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="designer-workspace-bg flex items-center justify-center overflow-auto p-6">
              <CertificateCanvas
                template={selectedTemplate}
                zoom={Math.min(760 / Number(selectedTemplate.width_pt || 842), 480 / Number(selectedTemplate.height_pt || 595))}
                institutionLogoUrl={settings?.institution_logo_url}
                signatureUrl={selectedSignatory?.signature_url}
                verificationUrl={buildVerificationUrl(
                  previewRow.certificateNumber || 'KSG-EMB-ICT-PREVIEW',
                  settings?.verification_base_url
                )}
                data={{
                  recipient_name: previewRow.recipient_name || 'Recipient Name',
                  course_name: previewRow.course_name || 'Course Name',
                  certificate_title: previewRow.certificate_title || defaultTitle,
                  training_start_date: formatDisplayDate(previewRow.training_start_date),
                  training_end_date: formatDisplayDate(previewRow.training_end_date),
                  issue_date: formatDisplayDate(previewRow.issue_date),
                  certificate_number: previewRow.certificateNumber || 'KSG-EMB-ICT-PREVIEW',
                  signatory_name: selectedSignatory?.full_name || 'Authorized Signatory',
                  signatory_designation: selectedSignatory?.designation || 'Designation',
                  institution_name: settings?.institution_name || 'Kenya School of Government',
                }}
              />
            </div>
          </div>
        </div>
      ) : null}
    </div>
  )
}
