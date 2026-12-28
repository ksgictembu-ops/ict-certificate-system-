import { useCallback, useEffect, useState } from 'react'
import * as XLSX from 'xlsx'
import { Search, History, FileSpreadsheet, ChevronLeft, ChevronRight } from 'lucide-react'
import { supabase } from '@/lib/supabase'
import { useToast } from '@/contexts/ToastContext'
import { formatDateTime, todayIsoDate } from '@/lib/utils'
import { sanitizeRowsForExcel } from '@/lib/security'
import { EmptyState, LoadingSpinner, PageHeader } from '@/components/ui/SharedUI'
import type { ActivityLog } from '@/types'

const PAGE_SIZE = 20

export function ActivityLogsPage() {
  const toast = useToast()

  const [logs, setLogs] = useState<ActivityLog[]>([])
  const [totalCount, setTotalCount] = useState(0)
  const [page, setPage] = useState(1)
  const [loading, setLoading] = useState(true)

  const [search, setSearch] = useState('')
  const [entityFilter, setEntityFilter] = useState('all')
  const [dateFrom, setDateFrom] = useState('')
  const [dateTo, setDateTo] = useState('')

  const loadLogs = useCallback(async () => {
    setLoading(true)
    try {
      let q = supabase
        .from('activity_logs')
        .select('*', { count: 'exact' })
        .order('created_at', { ascending: false })

      if (search.trim()) {
        const safe = search.trim().replace(/[,%()]/g, '')
        q = q.or(
          `description.ilike.%${safe}%,action.ilike.%${safe}%,user_name.ilike.%${safe}%,user_email.ilike.%${safe}%`
        )
      }
      if (entityFilter !== 'all') {
        q = q.eq('entity_type', entityFilter)
      }
      if (dateFrom) {
        q = q.gte('created_at', `${dateFrom}T00:00:00`)
      }
      if (dateTo) {
        q = q.lte('created_at', `${dateTo}T23:59:59`)
      }

      const from = (page - 1) * PAGE_SIZE
      const to = from + PAGE_SIZE - 1
      const { data, count, error } = await q.range(from, to)
      if (error) throw error

      setLogs((data || []) as ActivityLog[])
      setTotalCount(count || 0)
    } catch (err) {
      toast.error('Load failed', err instanceof Error ? err.message : 'Unable to fetch activity logs.')
    } finally {
      setLoading(false)
    }
  }, [search, entityFilter, dateFrom, dateTo, page, toast])

  useEffect(() => {
    const t = window.setTimeout(() => void loadLogs(), 250)
    return () => window.clearTimeout(t)
  }, [loadLogs])

  const handleExportLogs = () => {
    const ws = XLSX.utils.json_to_sheet(
      sanitizeRowsForExcel(
        logs.map((l) => ({
          'Date & Time': formatDateTime(l.created_at),
          User: l.user_name || 'System',
          Email: l.user_email || '',
          Role: l.user_role || '',
          Category: l.entity_type,
          Action: l.action,
          Description: l.description,
        }))
      )
    )
    const wb = XLSX.utils.book_new()
    XLSX.utils.book_append_sheet(wb, ws, 'Activity Logs')
    XLSX.writeFile(wb, `KSG_ICT_Activity_Logs_${todayIsoDate()}.xlsx`)
  }

  const totalPages = Math.max(1, Math.ceil(totalCount / PAGE_SIZE))

  return (
    <div>
      <PageHeader
        title="Activity Logs & Audit Trail"
        subtitle="Immutable record of logins, certificate generation, downloads, reissues, revocations, template edits, and account changes."
        actions={
          <button
            type="button"
            onClick={handleExportLogs}
            disabled={logs.length === 0}
            className="inline-flex items-center gap-2 rounded-xl border border-ksg-green-300 bg-white px-4 py-2 text-xs font-semibold text-ksg-green-900 hover:bg-ksg-green-50 disabled:opacity-50"
          >
            <FileSpreadsheet className="h-4 w-4 text-ksg-green-700" />
            Export Current View
          </button>
        }
      />

      <div className="mb-5 grid gap-3 rounded-2xl border border-cream-200 bg-white p-4 shadow-xs md:grid-cols-12">
        <div className="relative md:col-span-5">
          <Search className="pointer-events-none absolute top-1/2 left-3.5 h-4 w-4 -translate-y-1/2 text-slate-400" />
          <input
            type="text"
            value={search}
            onChange={(e) => {
              setSearch(e.target.value)
              setPage(1)
            }}
            placeholder="Search by user, action, or description..."
            className="w-full rounded-xl border border-slate-200 bg-slate-50/50 py-2 pr-4 pl-10 text-sm outline-none focus:border-ksg-green-700 focus:bg-white"
          />
        </div>
        <div className="md:col-span-3">
          <select
            value={entityFilter}
            onChange={(e) => {
              setEntityFilter(e.target.value)
              setPage(1)
            }}
            className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm text-slate-700"
          >
            <option value="all">All Categories</option>
            <option value="auth">Authentication (Login/Logout)</option>
            <option value="certificate">Certificates</option>
            <option value="batch">Bulk Batches</option>
            <option value="template">Templates</option>
            <option value="signatory">Signatories</option>
            <option value="user">User Accounts</option>
            <option value="settings">System Settings</option>
          </select>
        </div>
        <div className="md:col-span-2">
          <input
            type="date"
            value={dateFrom}
            onChange={(e) => {
              setDateFrom(e.target.value)
              setPage(1)
            }}
            className="w-full rounded-xl border border-slate-200 px-3 py-2 text-xs"
          />
        </div>
        <div className="md:col-span-2">
          <input
            type="date"
            value={dateTo}
            onChange={(e) => {
              setDateTo(e.target.value)
              setPage(1)
            }}
            className="w-full rounded-xl border border-slate-200 px-3 py-2 text-xs"
          />
        </div>
      </div>

      {loading ? (
        <LoadingSpinner label="Loading audit trail..." />
      ) : logs.length === 0 ? (
        <EmptyState
          icon={<History className="h-6 w-6" />}
          title="No activity records found"
          description="System events will appear here automatically as ICT staff operate the portal."
        />
      ) : (
        <div className="overflow-hidden rounded-2xl border border-cream-200 bg-white shadow-xs">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-cream-200 bg-cream-50/80 text-[11px] font-bold text-slate-600 uppercase">
                <tr>
                  <th className="px-4 py-3.5">Date & Time</th>
                  <th className="px-4 py-3.5">ICT User</th>
                  <th className="px-4 py-3.5">Action</th>
                  <th className="px-4 py-3.5">Activity Description</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {logs.map((log) => (
                  <tr key={log.id} className="hover:bg-slate-50/60">
                    <td className="px-4 py-3 whitespace-nowrap text-slate-500">
                      {formatDateTime(log.created_at)}
                    </td>
                    <td className="px-4 py-3">
                      <p className="font-semibold text-slate-900">{log.user_name || 'System'}</p>
                      <p className="text-[11px] text-slate-500">{log.user_email || '—'}</p>
                    </td>
                    <td className="px-4 py-3 whitespace-nowrap">
                      <span className="rounded-lg bg-ksg-green-50 px-2.5 py-1 font-mono text-[11px] font-semibold text-ksg-green-900">
                        {log.action}
                      </span>
                    </td>
                    <td className="px-4 py-3 text-slate-700">{log.description}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <div className="flex items-center justify-between border-t border-slate-100 bg-cream-50/40 px-4 py-3 text-xs">
            <span className="text-slate-600">
              Page <strong>{page}</strong> of <strong>{totalPages}</strong> ({totalCount} logs)
            </span>
            <div className="flex gap-1.5">
              <button
                type="button"
                disabled={page <= 1}
                onClick={() => setPage((p) => Math.max(1, p - 1))}
                className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-3 py-1.5 font-semibold text-slate-700 disabled:opacity-40"
              >
                <ChevronLeft className="h-3.5 w-3.5" />
                Prev
              </button>
              <button
                type="button"
                disabled={page >= totalPages}
                onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-3 py-1.5 font-semibold text-slate-700 disabled:opacity-40"
              >
                Next
                <ChevronRight className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
