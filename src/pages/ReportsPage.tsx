import { useCallback, useEffect, useMemo, useState } from 'react'
import * as XLSX from 'xlsx'
import { PDFDocument, StandardFonts, rgb } from 'pdf-lib'
import {
  ResponsiveContainer,
  BarChart,
  Bar,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
} from 'recharts'
import { FileSpreadsheet, FileDown, Calendar, Award, RefreshCw, Ban, Files } from 'lucide-react'
import { supabase } from '@/lib/supabase'
import { useAuth } from '@/contexts/AuthContext'
import { useToast } from '@/contexts/ToastContext'
import { formatDateTime, formatDisplayDate, todayIsoDate } from '@/lib/utils'
import { triggerBlobDownload } from '@/lib/pdfGenerator'
import { sanitizeRowsForExcel } from '@/lib/security'
import { cachedQuery, getCachedSync } from '@/lib/queryCache'
import { LoadingSpinner, PageHeader, StatusBadge } from '@/components/ui/SharedUI'
import type { CertificateBatch, CertificateRecord } from '@/types'

type Granularity = 'daily' | 'weekly' | 'monthly' | 'annual'

export function ReportsPage() {
  const { settings } = useAuth()
  const toast = useToast()

  const [dateFrom, setDateFrom] = useState(() => {
    const d = new Date()
    d.setFullYear(d.getFullYear(), 0, 1)
    return `${d.getFullYear()}-01-01`
  })
  const [dateTo, setDateTo] = useState(todayIsoDate())
  const [granularity, setGranularity] = useState<Granularity>('monthly')
  const [activeTab, setActiveTab] = useState<'overview' | 'batches' | 'reissues' | 'revoked' | 'staff'>('overview')

  const [loading, setLoading] = useState(true)
  const [certificates, setCertificates] = useState<CertificateRecord[]>([])
  const [batches, setBatches] = useState<CertificateBatch[]>([])
  const [exportingPdf, setExportingPdf] = useState(false)

  const loadReports = useCallback(async () => {
    const cacheKey = `reports:${dateFrom || 'all'}:${dateTo || 'all'}`
    const cached = getCachedSync<{ certs: CertificateRecord[]; batches: CertificateBatch[] }>(cacheKey)
    if (cached) {
      setCertificates(cached.certs)
      setBatches(cached.batches)
      setLoading(false)
    } else {
      setLoading(true)
    }

    try {
      const result = await cachedQuery(
        cacheKey,
        async () => {
          // Lean column projections omit large template_snapshot & column_mapping JSONB (~95% payload reduction)
          let certQuery = supabase
            .from('certificates')
            .select(
              'id, certificate_number, recipient_name, course_name, certificate_title, training_start_date, training_end_date, issue_date, template_name, status, revoked_at, revocation_reason, reissued_from_id, generated_by, created_at, generator:profiles!certificates_generated_by_fkey(full_name, email)'
            )
            .order('created_at', { ascending: false })
            .limit(5000)

          let batchQuery = supabase
            .from('certificate_batches')
            .select(
              'id, batch_code, source_filename, total_records, valid_records, generated_count, failed_count, duplicate_count, status, created_at, creator:profiles!certificate_batches_created_by_fkey(full_name, email), template:certificate_templates(name)'
            )
            .order('created_at', { ascending: false })
            .limit(500)

          if (dateFrom) {
            certQuery = certQuery.gte('created_at', `${dateFrom}T00:00:00`)
            batchQuery = batchQuery.gte('created_at', `${dateFrom}T00:00:00`)
          }
          if (dateTo) {
            certQuery = certQuery.lte('created_at', `${dateTo}T23:59:59`)
            batchQuery = batchQuery.lte('created_at', `${dateTo}T23:59:59`)
          }

          const [cRes, bRes] = await Promise.all([certQuery, batchQuery])
          if (cRes.error) throw cRes.error
          if (bRes.error) throw bRes.error

          return {
            certs: (cRes.data || []) as unknown as CertificateRecord[],
            batches: (bRes.data || []) as unknown as CertificateBatch[],
          }
        },
        30_000
      )

      setCertificates(result.certs)
      setBatches(result.batches)
    } catch (err) {
      toast.error('Failed to load reports', err instanceof Error ? err.message : 'Database error')
    } finally {
      setLoading(false)
    }
  }, [dateFrom, dateTo, toast])

  useEffect(() => {
    void loadReports()
  }, [loadReports])

  const metrics = useMemo(() => {
    const now = new Date()
    const todayStr = todayIsoDate()
    const weekAgo = new Date(now.getTime() - 7 * 24 * 60 * 60 * 1000)
    const monthPrefix = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`
    const yearPrefix = String(now.getFullYear())

    let daily = 0
    let weekly = 0
    let monthly = 0
    let annual = 0
    let revokedCount = 0
    let reissuedCount = 0

    const byCourse = new Map<string, number>()
    const byTemplate = new Map<string, number>()
    const byStaff = new Map<string, { name: string; email: string; total: number; active: number; revoked: number; reissued: number }>()

    for (const c of certificates) {
      const isoDay = c.created_at.slice(0, 10)
      if (isoDay === todayStr) daily++
      if (new Date(c.created_at) >= weekAgo) weekly++
      if (c.created_at.startsWith(monthPrefix)) monthly++
      if (c.created_at.startsWith(yearPrefix)) annual++
      if (c.status === 'revoked') revokedCount++
      if (c.status === 'reissued' || c.reissued_from_id) reissuedCount++

      byCourse.set(c.course_name, (byCourse.get(c.course_name) || 0) + 1)
      const tplName = c.template_name || 'Unspecified Template'
      byTemplate.set(tplName, (byTemplate.get(tplName) || 0) + 1)

      const staffKey = c.generated_by || 'unknown'
      const existing = byStaff.get(staffKey) || {
        name: c.generator?.full_name || 'ICT Staff',
        email: c.generator?.email || '—',
        total: 0,
        active: 0,
        revoked: 0,
        reissued: 0,
      }
      existing.total++
      if (c.status === 'active') existing.active++
      if (c.status === 'revoked') existing.revoked++
      if (c.status === 'reissued') existing.reissued++
      byStaff.set(staffKey, existing)
    }

    const coursesArr = Array.from(byCourse.entries())
      .map(([course, count]) => ({ course, count }))
      .sort((a, b) => b.count - a.count)

    const templatesArr = Array.from(byTemplate.entries())
      .map(([template, count]) => ({ template, count }))
      .sort((a, b) => b.count - a.count)

    const staffArr = Array.from(byStaff.values()).sort((a, b) => b.total - a.total)

    return {
      total: certificates.length,
      daily,
      weekly,
      monthly,
      annual,
      revokedCount,
      reissuedCount,
      coursesArr,
      templatesArr,
      staffArr,
      revokedRows: certificates.filter((c) => c.status === 'revoked'),
      reissuedRows: certificates.filter((c) => c.status === 'reissued' || Boolean(c.reissued_from_id)),
    }
  }, [certificates])

  const timeSeries = useMemo(() => {
    const map = new Map<string, number>()
    for (const c of certificates) {
      const d = new Date(c.created_at)
      if (Number.isNaN(d.getTime())) continue
      let key = ''
      if (granularity === 'daily') {
        key = c.created_at.slice(0, 10)
      } else if (granularity === 'weekly') {
        const startOfYear = new Date(d.getFullYear(), 0, 1)
        const weekNum = Math.ceil(((d.getTime() - startOfYear.getTime()) / 86400000 + startOfYear.getDay() + 1) / 7)
        key = `${d.getFullYear()}-W${String(weekNum).padStart(2, '0')}`
      } else if (granularity === 'monthly') {
        key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`
      } else {
        key = String(d.getFullYear())
      }
      map.set(key, (map.get(key) || 0) + 1)
    }
    return Array.from(map.entries())
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([period, count]) => ({ period, count }))
  }, [certificates, granularity])

  const applyQuickRange = (preset: 'today' | 'week' | 'month' | 'year' | 'all') => {
    const now = new Date()
    const today = todayIsoDate()
    if (preset === 'today') {
      setDateFrom(today)
      setDateTo(today)
    } else if (preset === 'week') {
      const d = new Date(now.getTime() - 6 * 86400000)
      setDateFrom(`${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`)
      setDateTo(today)
    } else if (preset === 'month') {
      setDateFrom(`${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-01`)
      setDateTo(today)
    } else if (preset === 'year') {
      setDateFrom(`${now.getFullYear()}-01-01`)
      setDateTo(today)
    } else {
      setDateFrom('')
      setDateTo('')
    }
  }

  const handleExportExcel = () => {
    const wb = XLSX.utils.book_new()

    const summarySheet = XLSX.utils.json_to_sheet([
      { Metric: 'Institution', Value: `${settings?.institution_name || 'Kenya School of Government'} - ${settings?.campus_name || 'Embu Campus'}` },
      { Metric: 'Date Range', Value: `${dateFrom || 'All Time'} to ${dateTo || 'Present'}` },
      { Metric: 'Total Certificates (Filtered)', Value: metrics.total },
      { Metric: 'Generated Today', Value: metrics.daily },
      { Metric: 'Generated Last 7 Days', Value: metrics.weekly },
      { Metric: 'Generated This Month', Value: metrics.monthly },
      { Metric: 'Generated This Year', Value: metrics.annual },
      { Metric: 'Bulk Generation Sessions', Value: batches.length },
      { Metric: 'Reissued Certificates', Value: metrics.reissuedCount },
      { Metric: 'Revoked Certificates', Value: metrics.revokedCount },
    ])
    XLSX.utils.book_append_sheet(wb, summarySheet, 'Summary')

    XLSX.utils.book_append_sheet(
      wb,
      XLSX.utils.json_to_sheet(
        sanitizeRowsForExcel(
          metrics.coursesArr.map((r) => ({ 'Course / Programme': r.course, 'Certificates Issued': r.count }))
        )
      ),
      'By Course'
    )
    XLSX.utils.book_append_sheet(
      wb,
      XLSX.utils.json_to_sheet(
        sanitizeRowsForExcel(
          metrics.templatesArr.map((r) => ({ Template: r.template, 'Usage Count': r.count }))
        )
      ),
      'By Template'
    )
    XLSX.utils.book_append_sheet(
      wb,
      XLSX.utils.json_to_sheet(
        sanitizeRowsForExcel(
          metrics.staffArr.map((s) => ({
            'ICT Staff Name': s.name,
            Email: s.email,
            Total: s.total,
            Active: s.active,
            Reissued: s.reissued,
            Revoked: s.revoked,
          }))
        )
      ),
      'By ICT Staff'
    )
    XLSX.utils.book_append_sheet(
      wb,
      XLSX.utils.json_to_sheet(
        sanitizeRowsForExcel(
          batches.map((b) => ({
            'Batch Code': b.batch_code,
            'Source File': b.source_filename,
            Template: b.template?.name || '',
            Total: b.total_records,
            Generated: b.generated_count,
            Failed: b.failed_count,
            Duplicates: b.duplicate_count,
            Status: b.status,
            'Executed By': b.creator?.full_name || '',
            Date: formatDateTime(b.created_at),
          }))
        )
      ),
      'Bulk Batches'
    )
    XLSX.utils.book_append_sheet(
      wb,
      XLSX.utils.json_to_sheet(
        sanitizeRowsForExcel(
          certificates.map((c) => ({
            'Certificate Number': c.certificate_number,
            'Recipient Name': c.recipient_name,
            'Course Name': c.course_name,
            'Certificate Title': c.certificate_title,
            'Training Start': c.training_start_date,
            'Training End': c.training_end_date,
            'Issue Date': c.issue_date,
            Template: c.template_name || '',
            Status: c.status,
            'Generated By': c.generator?.full_name || '',
            'Generated At': formatDateTime(c.created_at),
          }))
        )
      ),
      'Certificates'
    )

    XLSX.writeFile(wb, `KSG_Embu_ICT_Certificate_Report_${todayIsoDate()}.xlsx`)
    toast.success('Excel report exported', 'Multi-sheet analytics workbook downloaded.')
  }

  const handleExportPdf = async () => {
    setExportingPdf(true)
    try {
      const pdfDoc = await PDFDocument.create()
      const page = pdfDoc.addPage([595.28, 841.89])
      const bold = await pdfDoc.embedFont(StandardFonts.HelveticaBold)
      const regular = await pdfDoc.embedFont(StandardFonts.Helvetica)

      const green = rgb(15 / 255, 76 / 255, 46 / 255)
      const gold = rgb(197 / 255, 155 / 255, 39 / 255)
      const dark = rgb(15 / 255, 23 / 255, 42 / 255)
      const muted = rgb(100 / 255, 116 / 255, 139 / 255)

      // Header Banner
      page.drawRectangle({ x: 0, y: 742, width: 595.28, height: 100, color: green })
      page.drawRectangle({ x: 0, y: 738, width: 595.28, height: 4, color: gold })
      page.drawText((settings?.institution_name || 'KENYA SCHOOL OF GOVERNMENT').toUpperCase(), {
        x: 42,
        y: 806,
        size: 14,
        font: bold,
        color: rgb(1, 1, 1),
      })
      page.drawText(`${settings?.campus_name || 'Embu Campus'} - ${settings?.department_name || 'ICT Department'}`, {
        x: 42,
        y: 786,
        size: 10,
        font: regular,
        color: rgb(238 / 255, 215 / 255, 142 / 255),
      })
      page.drawText('ICT CERTIFICATE GENERATION ANALYTICS REPORT', {
        x: 42,
        y: 760,
        size: 12,
        font: bold,
        color: rgb(1, 1, 1),
      })

      let y = 710
      page.drawText(`Reporting Period: ${dateFrom || 'All Time'} to ${dateTo || 'Present'}   |   Generated: ${formatDateTime(new Date().toISOString())}`, {
        x: 42,
        y,
        size: 9,
        font: regular,
        color: muted,
      })

      y -= 28
      page.drawText('EXECUTIVE SUMMARY', { x: 42, y, size: 11, font: bold, color: green })
      y -= 18

      const kpis = [
        ['Total Certificates (Period)', String(metrics.total)],
        ['Generated Today / 7 Days', `${metrics.daily} / ${metrics.weekly}`],
        ['Generated This Month / Year', `${metrics.monthly} / ${metrics.annual}`],
        ['Bulk Generation Sessions', String(batches.length)],
        ['Reissued / Revoked Certificates', `${metrics.reissuedCount} / ${metrics.revokedCount}`],
      ]

      for (const [k, v] of kpis) {
        page.drawText(k, { x: 48, y, size: 10, font: regular, color: dark })
        page.drawText(v, { x: 320, y, size: 10, font: bold, color: green })
        y -= 16
      }

      y -= 14
      page.drawText('TOP PROGRAMMES / COURSES', { x: 42, y, size: 11, font: bold, color: green })
      y -= 16
      for (const item of metrics.coursesArr.slice(0, 10)) {
        const cleanCourse = item.course.replace(/[^\x20-\x7E]/g, '').slice(0, 62)
        page.drawText(cleanCourse, { x: 48, y, size: 9.5, font: regular, color: dark })
        page.drawText(String(item.count), { x: 510, y, size: 9.5, font: bold, color: green })
        y -= 14
      }

      y -= 14
      page.drawText('CERTIFICATES BY TEMPLATE', { x: 42, y, size: 11, font: bold, color: green })
      y -= 16
      for (const item of metrics.templatesArr.slice(0, 6)) {
        const cleanTpl = item.template.replace(/[^\x20-\x7E]/g, '').slice(0, 62)
        page.drawText(cleanTpl, { x: 48, y, size: 9.5, font: regular, color: dark })
        page.drawText(String(item.count), { x: 510, y, size: 9.5, font: bold, color: green })
        y -= 14
      }

      if (y > 140) {
        y -= 14
        page.drawText('ACTIVITY PER ICT STAFF MEMBER', { x: 42, y, size: 11, font: bold, color: green })
        y -= 16
        for (const s of metrics.staffArr.slice(0, 8)) {
          if (y < 60) break
          const cleanName = `${s.name} (${s.email})`.replace(/[^\x20-\x7E]/g, '').slice(0, 58)
          page.drawText(cleanName, { x: 48, y, size: 9.5, font: regular, color: dark })
          page.drawText(`${s.total} issued`, { x: 475, y, size: 9.5, font: bold, color: green })
          y -= 14
        }
      }

      page.drawText('KSG Embu Campus - ICT Certificate Generation and Management System', {
        x: 42,
        y: 28,
        size: 8,
        font: regular,
        color: muted,
      })

      const bytes = await pdfDoc.save()
      const copy = new Uint8Array(bytes.byteLength)
      copy.set(bytes)
      triggerBlobDownload(
        new Blob([copy.buffer], { type: 'application/pdf' }),
        `KSG_Embu_ICT_Certificate_Report_${todayIsoDate()}.pdf`
      )
      toast.success('PDF report exported', 'Executive summary PDF downloaded.')
    } catch (err) {
      toast.error('PDF export failed', err instanceof Error ? err.message : 'Unable to generate PDF.')
    } finally {
      setExportingPdf(false)
    }
  }

  return (
    <div className="space-y-6">
      <PageHeader
        title="Reports & Analytics"
        subtitle="Comprehensive certificate issuance analytics across courses, templates, bulk batches, reissues, revocations, and ICT staff activity."
        actions={
          <>
            <button
              type="button"
              onClick={handleExportExcel}
              disabled={loading}
              className="inline-flex items-center gap-2 rounded-xl border border-ksg-green-300 bg-white px-4 py-2 text-xs font-semibold text-ksg-green-900 hover:bg-ksg-green-50 disabled:opacity-50"
            >
              <FileSpreadsheet className="h-4 w-4 text-ksg-green-700" />
              Export Excel (.xlsx)
            </button>
            <button
              type="button"
              onClick={handleExportPdf}
              disabled={loading || exportingPdf}
              className="inline-flex items-center gap-2 rounded-xl bg-ksg-green-800 px-4 py-2 text-xs font-semibold text-white hover:bg-ksg-green-900 disabled:opacity-50"
            >
              <FileDown className="h-4 w-4 text-ksg-gold-300" />
              {exportingPdf ? 'Exporting...' : 'Export PDF Report'}
            </button>
          </>
        }
      />

      {/* Date Filters */}
      <div className="flex flex-wrap items-center gap-3 rounded-2xl border border-cream-200 bg-white p-4 shadow-xs text-xs">
        <div className="flex items-center gap-2 font-semibold text-slate-700">
          <Calendar className="h-4 w-4 text-ksg-green-700" />
          Date Range:
        </div>
        <input
          type="date"
          value={dateFrom}
          onChange={(e) => setDateFrom(e.target.value)}
          className="rounded-lg border border-slate-200 px-2.5 py-1.5"
        />
        <span className="text-slate-500">to</span>
        <input
          type="date"
          value={dateTo}
          onChange={(e) => setDateTo(e.target.value)}
          className="rounded-lg border border-slate-200 px-2.5 py-1.5"
        />
        <div className="ml-auto flex flex-wrap gap-1.5">
          {(['today', 'week', 'month', 'year', 'all'] as const).map((p) => (
            <button
              key={p}
              type="button"
              onClick={() => applyQuickRange(p)}
              className="rounded-lg border border-slate-200 bg-cream-50 px-2.5 py-1.5 font-semibold text-slate-700 capitalize hover:border-ksg-green-300 hover:bg-ksg-green-50"
            >
              {p === 'week' ? '7 Days' : p === 'all' ? 'All Time' : p}
            </button>
          ))}
        </div>
      </div>

      {loading ? (
        <LoadingSpinner label="Calculating certificate analytics..." />
      ) : (
        <>
          {/* KPI Row */}
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <div className="rounded-2xl border border-cream-200 bg-white p-5 shadow-xs">
              <div className="flex items-center justify-between text-xs font-semibold text-slate-500">
                <span>Total (Selected Range)</span>
                <Award className="h-4 w-4 text-ksg-green-800" />
              </div>
              <p className="mt-2 text-2xl font-extrabold text-ksg-green-950">{metrics.total.toLocaleString()}</p>
              <p className="mt-1 text-[11px] text-slate-500">
                Today: {metrics.daily} • Week: {metrics.weekly} • Month: {metrics.monthly} • Year: {metrics.annual}
              </p>
            </div>
            <div className="rounded-2xl border border-cream-200 bg-white p-5 shadow-xs">
              <div className="flex items-center justify-between text-xs font-semibold text-slate-500">
                <span>Bulk Generation Runs</span>
                <Files className="h-4 w-4 text-ksg-gold-600" />
              </div>
              <p className="mt-2 text-2xl font-extrabold text-ksg-green-950">{batches.length.toLocaleString()}</p>
              <p className="mt-1 text-[11px] text-slate-500">
                {batches.reduce((sum, b) => sum + b.generated_count, 0).toLocaleString()} certificates issued in bulk
              </p>
            </div>
            <div className="rounded-2xl border border-cream-200 bg-white p-5 shadow-xs">
              <div className="flex items-center justify-between text-xs font-semibold text-slate-500">
                <span>Reissued Records</span>
                <RefreshCw className="h-4 w-4 text-ksg-gold-700" />
              </div>
              <p className="mt-2 text-2xl font-extrabold text-ksg-gold-700">{metrics.reissuedCount.toLocaleString()}</p>
              <p className="mt-1 text-[11px] text-slate-500">Corrections & replacement certificates</p>
            </div>
            <div className="rounded-2xl border border-cream-200 bg-white p-5 shadow-xs">
              <div className="flex items-center justify-between text-xs font-semibold text-slate-500">
                <span>Revoked Certificates</span>
                <Ban className="h-4 w-4 text-red-600" />
              </div>
              <p className="mt-2 text-2xl font-extrabold text-red-700">{metrics.revokedCount.toLocaleString()}</p>
              <p className="mt-1 text-[11px] text-slate-500">Invalidated on public QR verification</p>
            </div>
          </div>

          {/* Report Category Tabs */}
          <div className="flex flex-wrap gap-2 border-b border-cream-200 pb-2 text-xs font-semibold">
            {(
              [
                ['overview', 'Issuance & Course Breakdown'],
                ['batches', `Bulk Generation (${batches.length})`],
                ['reissues', `Reissues (${metrics.reissuedRows.length})`],
                ['revoked', `Revocations (${metrics.revokedRows.length})`],
                ['staff', `ICT Staff Activity (${metrics.staffArr.length})`],
              ] as const
            ).map(([key, label]) => (
              <button
                key={key}
                type="button"
                onClick={() => setActiveTab(key)}
                className={`rounded-xl px-4 py-2 transition ${
                  activeTab === key
                    ? 'bg-ksg-green-800 text-white shadow-xs'
                    : 'bg-white text-slate-700 border border-cream-200 hover:bg-ksg-green-50'
                }`}
              >
                {label}
              </button>
            ))}
          </div>

          {activeTab === 'overview' ? (
            <div className="space-y-6">
              {/* Time-Series Chart */}
              <div className="rounded-2xl border border-cream-200 bg-white p-5 shadow-xs">
                <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h2 className="text-sm font-bold text-slate-900">Certificate Generation Volume</h2>
                    <p className="text-xs text-slate-500">Switch between daily, weekly, monthly, and annual views</p>
                  </div>
                  <div className="flex rounded-xl border border-slate-200 bg-slate-50 p-0.5 text-xs font-semibold">
                    {(['daily', 'weekly', 'monthly', 'annual'] as const).map((g) => (
                      <button
                        key={g}
                        type="button"
                        onClick={() => setGranularity(g)}
                        className={`rounded-lg px-3 py-1 capitalize ${
                          granularity === g ? 'bg-ksg-green-800 text-white' : 'text-slate-600'
                        }`}
                      >
                        {g}
                      </button>
                    ))}
                  </div>
                </div>
                <div className="h-72 w-full">
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={timeSeries}>
                      <CartesianGrid strokeDasharray="3 3" stroke="#ebe2cd" />
                      <XAxis dataKey="period" tick={{ fontSize: 11, fill: '#64748b' }} />
                      <YAxis allowDecimals={false} tick={{ fontSize: 11, fill: '#64748b' }} />
                      <Tooltip />
                      <Bar dataKey="count" name="Certificates" fill="#0F4C2E" radius={[6, 6, 0, 0]} />
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              </div>

              {/* Per Course & Per Template Tables */}
              <div className="grid gap-6 lg:grid-cols-2">
                <div className="overflow-hidden rounded-2xl border border-cream-200 bg-white shadow-xs">
                  <div className="border-b border-cream-200 px-5 py-3.5">
                    <h3 className="text-sm font-bold text-slate-900">Certificates per Course / Programme</h3>
                  </div>
                  <table className="w-full text-left text-xs">
                    <thead className="bg-cream-50/70 text-[11px] font-bold text-slate-600 uppercase">
                      <tr>
                        <th className="px-4 py-2.5">Course / Programme</th>
                        <th className="px-4 py-2.5 text-right">Issued</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {metrics.coursesArr.length === 0 ? (
                        <tr>
                          <td colSpan={2} className="px-4 py-6 text-center text-slate-500">No data</td>
                        </tr>
                      ) : (
                        metrics.coursesArr.map((row) => (
                          <tr key={row.course}>
                            <td className="px-4 py-2.5 font-medium text-slate-800">{row.course}</td>
                            <td className="px-4 py-2.5 text-right font-bold text-ksg-green-800">{row.count}</td>
                          </tr>
                        ))
                      )}
                    </tbody>
                  </table>
                </div>

                <div className="overflow-hidden rounded-2xl border border-cream-200 bg-white shadow-xs">
                  <div className="border-b border-cream-200 px-5 py-3.5">
                    <h3 className="text-sm font-bold text-slate-900">Certificates per Template</h3>
                  </div>
                  <table className="w-full text-left text-xs">
                    <thead className="bg-cream-50/70 text-[11px] font-bold text-slate-600 uppercase">
                      <tr>
                        <th className="px-4 py-2.5">Template Name</th>
                        <th className="px-4 py-2.5 text-right">Issued</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {metrics.templatesArr.length === 0 ? (
                        <tr>
                          <td colSpan={2} className="px-4 py-6 text-center text-slate-500">No data</td>
                        </tr>
                      ) : (
                        metrics.templatesArr.map((row) => (
                          <tr key={row.template}>
                            <td className="px-4 py-2.5 font-medium text-slate-800">{row.template}</td>
                            <td className="px-4 py-2.5 text-right font-bold text-ksg-gold-700">{row.count}</td>
                          </tr>
                        ))
                      )}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>
          ) : null}

          {activeTab === 'batches' ? (
            <div className="overflow-hidden rounded-2xl border border-cream-200 bg-white shadow-xs">
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="border-b border-slate-100 bg-cream-50/70 text-[11px] font-bold text-slate-600 uppercase">
                    <tr>
                      <th className="px-4 py-3">Batch Code</th>
                      <th className="px-4 py-3">Source File</th>
                      <th className="px-4 py-3">Template</th>
                      <th className="px-4 py-3">Generated</th>
                      <th className="px-4 py-3">Failed / Dup</th>
                      <th className="px-4 py-3">Status</th>
                      <th className="px-4 py-3">Staff</th>
                      <th className="px-4 py-3">Date</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {batches.length === 0 ? (
                      <tr>
                        <td colSpan={8} className="p-8 text-center text-slate-500">No bulk batches in range.</td>
                      </tr>
                    ) : (
                      batches.map((b) => (
                        <tr key={b.id}>
                          <td className="px-4 py-3 font-mono font-bold text-ksg-green-900">{b.batch_code}</td>
                          <td className="px-4 py-3">{b.source_filename}</td>
                          <td className="px-4 py-3">{b.template?.name || '—'}</td>
                          <td className="px-4 py-3 font-bold text-ksg-green-800">{b.generated_count} / {b.total_records}</td>
                          <td className="px-4 py-3 text-slate-600">{b.failed_count} / {b.duplicate_count}</td>
                          <td className="px-4 py-3"><StatusBadge status={b.status} /></td>
                          <td className="px-4 py-3">{b.creator?.full_name || '—'}</td>
                          <td className="px-4 py-3 text-slate-500">{formatDateTime(b.created_at)}</td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          ) : null}

          {activeTab === 'reissues' ? (
            <div className="overflow-hidden rounded-2xl border border-cream-200 bg-white shadow-xs">
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="border-b border-slate-100 bg-cream-50/70 text-[11px] font-bold text-slate-600 uppercase">
                    <tr>
                      <th className="px-4 py-3">Certificate Number</th>
                      <th className="px-4 py-3">Recipient</th>
                      <th className="px-4 py-3">Course</th>
                      <th className="px-4 py-3">Status</th>
                      <th className="px-4 py-3">Handled By</th>
                      <th className="px-4 py-3">Issue Date</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {metrics.reissuedRows.length === 0 ? (
                      <tr>
                        <td colSpan={6} className="p-8 text-center text-slate-500">No reissued certificates in range.</td>
                      </tr>
                    ) : (
                      metrics.reissuedRows.map((c) => (
                        <tr key={c.id}>
                          <td className="px-4 py-3 font-mono font-bold text-ksg-green-900">{c.certificate_number}</td>
                          <td className="px-4 py-3 font-semibold">{c.recipient_name}</td>
                          <td className="px-4 py-3">{c.course_name}</td>
                          <td className="px-4 py-3"><StatusBadge status={c.status} /></td>
                          <td className="px-4 py-3">{c.generator?.full_name || '—'}</td>
                          <td className="px-4 py-3">{formatDisplayDate(c.issue_date)}</td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          ) : null}

          {activeTab === 'revoked' ? (
            <div className="overflow-hidden rounded-2xl border border-cream-200 bg-white shadow-xs">
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="border-b border-slate-100 bg-cream-50/70 text-[11px] font-bold text-slate-600 uppercase">
                    <tr>
                      <th className="px-4 py-3">Certificate Number</th>
                      <th className="px-4 py-3">Recipient</th>
                      <th className="px-4 py-3">Course</th>
                      <th className="px-4 py-3">Revoked At</th>
                      <th className="px-4 py-3">Reason</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {metrics.revokedRows.length === 0 ? (
                      <tr>
                        <td colSpan={5} className="p-8 text-center text-slate-500">No revoked certificates in range.</td>
                      </tr>
                    ) : (
                      metrics.revokedRows.map((c) => (
                        <tr key={c.id}>
                          <td className="px-4 py-3 font-mono font-bold text-red-700">{c.certificate_number}</td>
                          <td className="px-4 py-3 font-semibold">{c.recipient_name}</td>
                          <td className="px-4 py-3">{c.course_name}</td>
                          <td className="px-4 py-3 text-slate-600">{formatDateTime(c.revoked_at)}</td>
                          <td className="px-4 py-3 text-red-700">{c.revocation_reason || '—'}</td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          ) : null}

          {activeTab === 'staff' ? (
            <div className="overflow-hidden rounded-2xl border border-cream-200 bg-white shadow-xs">
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="border-b border-slate-100 bg-cream-50/70 text-[11px] font-bold text-slate-600 uppercase">
                    <tr>
                      <th className="px-4 py-3">ICT Staff Member</th>
                      <th className="px-4 py-3">Email</th>
                      <th className="px-4 py-3 text-right">Total Issued</th>
                      <th className="px-4 py-3 text-right">Active</th>
                      <th className="px-4 py-3 text-right">Reissued</th>
                      <th className="px-4 py-3 text-right">Revoked</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {metrics.staffArr.length === 0 ? (
                      <tr>
                        <td colSpan={6} className="p-8 text-center text-slate-500">No ICT staff activity in range.</td>
                      </tr>
                    ) : (
                      metrics.staffArr.map((s) => (
                        <tr key={s.email}>
                          <td className="px-4 py-3 font-semibold text-slate-900">{s.name}</td>
                          <td className="px-4 py-3 text-slate-600">{s.email}</td>
                          <td className="px-4 py-3 text-right font-bold text-ksg-green-900">{s.total}</td>
                          <td className="px-4 py-3 text-right text-ksg-green-700">{s.active}</td>
                          <td className="px-4 py-3 text-right text-ksg-gold-700">{s.reissued}</td>
                          <td className="px-4 py-3 text-right text-red-600">{s.revoked}</td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          ) : null}
        </>
      )}
    </div>
  )
}
