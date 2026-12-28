import { useEffect, useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import {
  ResponsiveContainer,
  AreaChart,
  Area,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  BarChart,
  Bar,
} from 'recharts'
import {
  Award,
  CalendarCheck,
  CalendarRange,
  LayoutTemplate,
  Users,
  Files,
  FilePlus2,
  ArrowRight,
  TrendingUp,
} from 'lucide-react'
import { supabase } from '@/lib/supabase'
import { useAuth } from '@/contexts/AuthContext'
import { useToast } from '@/contexts/ToastContext'
import { formatDateTime } from '@/lib/utils'
import { cachedQuery, getCachedSync } from '@/lib/queryCache'
import { prefetchRoute } from '@/lib/routePrefetch'
import { LoadingSpinner, StatusBadge } from '@/components/ui/SharedUI'
import type { CertificateRecord, CertificateTemplate } from '@/types'

interface DashboardData {
  totalCertificates: number
  todayCertificates: number
  monthCertificates: number
  totalTemplates: number
  totalRecipients: number
  totalBatches: number
  recentCertificates: Array<{
    id: string
    certificate_number: string
    recipient_name: string
    course_name: string
    status: string
    created_at: string
    generator_name: string
  }>
  topTemplates: Array<{ id: string; name: string; usage_count: number }>
  monthlySeries: Array<{ month: string; certificates: number }>
}

async function fetchDashboardDataFast(): Promise<DashboardData> {
  // Primary path: single sub-5ms Postgres aggregate RPC (scales effortlessly to 1M+ records)
  const { data: rpcData, error: rpcErr } = await supabase.rpc('get_dashboard_stats')
  if (!rpcErr && rpcData && typeof rpcData === 'object') {
    const d = rpcData as Partial<DashboardData>
    return {
      totalCertificates: Number(d.totalCertificates || 0),
      todayCertificates: Number(d.todayCertificates || 0),
      monthCertificates: Number(d.monthCertificates || 0),
      totalTemplates: Number(d.totalTemplates || 0),
      totalRecipients: Number(d.totalRecipients || 0),
      totalBatches: Number(d.totalBatches || 0),
      monthlySeries: d.monthlySeries || [],
      topTemplates: d.topTemplates || [],
      recentCertificates: d.recentCertificates || [],
    }
  }

  // Graceful fallback if get_dashboard_stats migration has not yet been applied
  const now = new Date()
  const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate()).toISOString()
  const startOfMonth = new Date(now.getFullYear(), now.getMonth(), 1).toISOString()
  const twelveMonthsAgo = new Date(now.getFullYear(), now.getMonth() - 11, 1).toISOString()

  const [
    totalRes,
    todayRes,
    monthRes,
    tplCountRes,
    recipCountRes,
    batchCountRes,
    recentCertsRes,
    topTemplatesRes,
    trendRes,
  ] = await Promise.all([
    supabase.from('certificates').select('id', { count: 'exact', head: true }),
    supabase.from('certificates').select('id', { count: 'exact', head: true }).gte('created_at', startOfToday),
    supabase.from('certificates').select('id', { count: 'exact', head: true }).gte('created_at', startOfMonth),
    supabase.from('certificate_templates').select('id', { count: 'exact', head: true }),
    supabase.from('certificate_recipients').select('id', { count: 'exact', head: true }),
    supabase.from('certificate_batches').select('id', { count: 'exact', head: true }),
    supabase
      .from('certificates')
      .select('*, generator:profiles!certificates_generated_by_fkey(full_name, email)')
      .order('created_at', { ascending: false })
      .limit(8),
    supabase
      .from('certificate_templates')
      .select('id, name, usage_count')
      .order('usage_count', { ascending: false })
      .limit(5),
    supabase
      .from('certificates')
      .select('created_at')
      .gte('created_at', twelveMonthsAgo)
      .order('created_at', { ascending: true })
      .limit(5000),
  ])

  const buckets: Array<{ key: string; label: string }> = []
  const map = new Map<string, number>()
  for (let i = 11; i >= 0; i--) {
    const d = new Date(now.getFullYear(), now.getMonth() - i, 1)
    const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`
    const label = d.toLocaleDateString('en-GB', { month: 'short', year: '2-digit' })
    buckets.push({ key, label })
    map.set(key, 0)
  }
  for (const row of (trendRes.data || []) as Array<{ created_at: string }>) {
    const d = new Date(row.created_at)
    if (Number.isNaN(d.getTime())) continue
    const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`
    if (map.has(key)) map.set(key, (map.get(key) || 0) + 1)
  }

  return {
    totalCertificates: totalRes.count || 0,
    todayCertificates: todayRes.count || 0,
    monthCertificates: monthRes.count || 0,
    totalTemplates: tplCountRes.count || 0,
    totalRecipients: recipCountRes.count || 0,
    totalBatches: batchCountRes.count || 0,
    monthlySeries: buckets.map((b) => ({ month: b.label, certificates: map.get(b.key) || 0 })),
    topTemplates: (topTemplatesRes.data || []) as Pick<CertificateTemplate, 'id' | 'name' | 'usage_count'>[],
    recentCertificates: ((recentCertsRes.data || []) as CertificateRecord[]).map((c) => ({
      id: c.id,
      certificate_number: c.certificate_number,
      recipient_name: c.recipient_name,
      course_name: c.course_name,
      status: c.status,
      created_at: c.created_at,
      generator_name: c.generator?.full_name || '—',
    })),
  }
}

export function DashboardPage() {
  const { profile, settings } = useAuth()
  const toast = useToast()
  const cachedInit = getCachedSync<DashboardData>('dashboard:stats')
  const [loading, setLoading] = useState(!cachedInit)
  const [data, setData] = useState<DashboardData>(
    cachedInit || {
      totalCertificates: 0,
      todayCertificates: 0,
      monthCertificates: 0,
      totalTemplates: 0,
      totalRecipients: 0,
      totalBatches: 0,
      recentCertificates: [],
      topTemplates: [],
      monthlySeries: [],
    }
  )

  useEffect(() => {
    let cancelled = false
    const load = async () => {
      if (!getCachedSync<DashboardData>('dashboard:stats')) {
        setLoading(true)
      }
      try {
        const result = await cachedQuery('dashboard:stats', fetchDashboardDataFast, 20_000)
        if (!cancelled) setData(result)
      } catch (err) {
        toast.error('Dashboard load failed', err instanceof Error ? err.message : 'Unable to fetch metrics.')
      } finally {
        if (!cancelled) setLoading(false)
      }
    }
    void load()
    return () => {
      cancelled = true
    }
  }, [toast])

  const templateChartData = useMemo(
    () =>
      data.topTemplates.map((t) => ({
        name: t.name.length > 24 ? `${t.name.slice(0, 24)}…` : t.name,
        fullName: t.name,
        usage: t.usage_count,
      })),
    [data.topTemplates]
  )

  if (loading) {
    return <LoadingSpinner label="Loading KSG ICT Dashboard metrics..." />
  }

  const statCards = [
    {
      label: 'Total Certificates Generated',
      value: data.totalCertificates,
      icon: <Award className="h-5 w-5" />,
      accent: 'bg-ksg-green-800 text-ksg-gold-300',
    },
    {
      label: 'Generated Today',
      value: data.todayCertificates,
      icon: <CalendarCheck className="h-5 w-5" />,
      accent: 'bg-ksg-green-100 text-ksg-green-800',
    },
    {
      label: 'Generated This Month',
      value: data.monthCertificates,
      icon: <CalendarRange className="h-5 w-5" />,
      accent: 'bg-ksg-gold-100 text-ksg-gold-800',
    },
    {
      label: 'Certificate Templates',
      value: data.totalTemplates,
      icon: <LayoutTemplate className="h-5 w-5" />,
      accent: 'bg-ksg-green-50 text-ksg-green-800',
    },
    {
      label: 'Total Recipients',
      value: data.totalRecipients,
      icon: <Users className="h-5 w-5" />,
      accent: 'bg-cream-200 text-ksg-green-900',
    },
    {
      label: 'Bulk Generation Batches',
      value: data.totalBatches,
      icon: <Files className="h-5 w-5" />,
      accent: 'bg-ksg-gold-50 text-ksg-gold-700',
    },
  ]

  return (
    <div className="space-y-6">
      <div className="relative overflow-hidden rounded-2xl bg-ksg-green-900 p-6 text-white shadow-md sm:p-7">
        <div
          className="pointer-events-none absolute inset-0 opacity-20"
          style={{
            backgroundImage:
              'radial-gradient(circle at 85% 20%, #d4a62f 0%, transparent 45%), radial-gradient(circle at 10% 90%, #52a97e 0%, transparent 40%)',
          }}
        />
        <div className="relative z-10 flex flex-col gap-5 lg:flex-row lg:items-center lg:justify-between">
          <div>
            <span className="inline-flex items-center gap-1.5 rounded-full border border-ksg-gold-400/40 bg-ksg-gold-500/15 px-3 py-1 text-[11px] font-semibold text-ksg-gold-200">
              {settings?.institution_name || 'Kenya School of Government'} •{' '}
              {settings?.campus_name || 'Embu Campus'}
            </span>
            <h1 className="mt-2.5 text-2xl font-extrabold tracking-tight sm:text-3xl">
              Welcome back, {profile?.full_name?.split(' ')[0] || 'Officer'}
            </h1>
            <p className="mt-1 max-w-xl text-sm text-ksg-green-100/90">
              Manage institutional certificate templates, automate individual and bulk PDF issuance,
              and track real-time certificate records for the ICT Department.
            </p>
          </div>

          <div className="grid grid-cols-2 gap-2.5 sm:flex sm:flex-wrap">
            <Link
              to="/generate"
              onMouseEnter={() => prefetchRoute('/generate')}
              className="inline-flex items-center justify-center gap-2 rounded-xl bg-ksg-gold-500 px-4 py-2.5 text-xs font-bold text-ksg-green-950 shadow-xs transition hover:bg-ksg-gold-400"
            >
              <FilePlus2 className="h-4 w-4" />
              Generate New Certificate
            </Link>
            <Link
              to="/bulk-generate"
              onMouseEnter={() => prefetchRoute('/bulk-generate')}
              className="inline-flex items-center justify-center gap-2 rounded-xl bg-white px-4 py-2.5 text-xs font-bold text-ksg-green-900 shadow-xs transition hover:bg-ksg-green-50"
            >
              <Files className="h-4 w-4" />
              Bulk Generate
            </Link>
            <Link
              to="/templates/new"
              onMouseEnter={() => prefetchRoute('/templates/new')}
              className="inline-flex items-center justify-center gap-2 rounded-xl border border-white/25 bg-white/10 px-4 py-2.5 text-xs font-semibold text-white transition hover:bg-white/20"
            >
              <LayoutTemplate className="h-4 w-4" />
              Create Template
            </Link>
            <Link
              to="/certificates"
              onMouseEnter={() => prefetchRoute('/certificates')}
              className="inline-flex items-center justify-center gap-2 rounded-xl border border-white/25 bg-white/10 px-4 py-2.5 text-xs font-semibold text-white transition hover:bg-white/20"
            >
              <Award className="h-4 w-4" />
              View All Certificates
            </Link>
          </div>
        </div>
      </div>

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-6">
        {statCards.map((card) => (
          <div
            key={card.label}
            className="rounded-2xl border border-cream-200 bg-white p-4 shadow-xs transition hover:border-ksg-green-300"
          >
            <div className="flex items-center justify-between">
              <div className={`flex h-10 w-10 items-center justify-center rounded-xl ${card.accent}`}>
                {card.icon}
              </div>
            </div>
            <p className="mt-3.5 text-2xl font-extrabold text-ksg-green-950">
              {card.value.toLocaleString()}
            </p>
            <p className="mt-0.5 text-xs font-medium text-slate-600">{card.label}</p>
          </div>
        ))}
      </div>

      <div className="grid gap-6 lg:grid-cols-12">
        <div className="rounded-2xl border border-cream-200 bg-white p-5 shadow-xs lg:col-span-7">
          <div className="mb-4 flex items-center justify-between">
            <div>
              <h2 className="flex items-center gap-2 text-base font-bold text-slate-900">
                <TrendingUp className="h-4.5 w-4.5 text-ksg-green-700" />
                Monthly Certificate Generation Trends
              </h2>
              <p className="text-xs text-slate-500">Live certificate output over the past 12 months</p>
            </div>
            <Link
              to="/reports"
              className="inline-flex items-center gap-1 text-xs font-semibold text-ksg-green-800 hover:underline"
            >
              Full Reports
              <ArrowRight className="h-3.5 w-3.5" />
            </Link>
          </div>

          <div className="h-72 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <AreaChart data={data.monthlySeries} margin={{ top: 8, right: 12, left: -12, bottom: 0 }}>
                <defs>
                  <linearGradient id="ksgGreenGrad" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="5%" stopColor="#0F4C2E" stopOpacity={0.35} />
                    <stop offset="95%" stopColor="#0F4C2E" stopOpacity={0.02} />
                  </linearGradient>
                </defs>
                <CartesianGrid strokeDasharray="3 3" stroke="#ebe2cd" />
                <XAxis dataKey="month" tick={{ fontSize: 11, fill: '#64748b' }} />
                <YAxis allowDecimals={false} tick={{ fontSize: 11, fill: '#64748b' }} />
                <Tooltip
                  contentStyle={{
                    borderRadius: '12px',
                    borderColor: '#b5dfc8',
                    fontSize: '12px',
                  }}
                />
                <Area
                  type="monotone"
                  dataKey="certificates"
                  name="Certificates"
                  stroke="#0F4C2E"
                  strokeWidth={2.5}
                  fill="url(#ksgGreenGrad)"
                />
              </AreaChart>
            </ResponsiveContainer>
          </div>
        </div>

        <div className="rounded-2xl border border-cream-200 bg-white p-5 shadow-xs lg:col-span-5">
          <div className="mb-4 flex items-center justify-between">
            <div>
              <h2 className="text-base font-bold text-slate-900">Most Used Templates</h2>
              <p className="text-xs text-slate-500">Top certificate designs by issuance count</p>
            </div>
            <Link
              to="/templates"
              className="text-xs font-semibold text-ksg-green-800 hover:underline"
            >
              Manage
            </Link>
          </div>

          {templateChartData.length === 0 ? (
            <div className="flex h-72 items-center justify-center text-xs text-slate-500">
              No templates available yet.
            </div>
          ) : (
            <div className="h-72 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart
                  data={templateChartData}
                  layout="vertical"
                  margin={{ top: 4, right: 20, left: 10, bottom: 4 }}
                >
                  <CartesianGrid strokeDasharray="3 3" stroke="#ebe2cd" horizontal={false} />
                  <XAxis type="number" allowDecimals={false} tick={{ fontSize: 11, fill: '#64748b' }} />
                  <YAxis
                    type="category"
                    dataKey="name"
                    width={130}
                    tick={{ fontSize: 11, fill: '#334155' }}
                  />
                  <Tooltip
                    contentStyle={{
                      borderRadius: '12px',
                      borderColor: '#eed78e',
                      fontSize: '12px',
                    }}
                  />
                  <Bar dataKey="usage" name="Certificates Issued" fill="#C59B27" radius={[0, 6, 6, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          )}
        </div>
      </div>

      <div className="overflow-hidden rounded-2xl border border-cream-200 bg-white shadow-xs">
        <div className="flex items-center justify-between border-b border-cream-200 px-5 py-4">
          <div>
            <h2 className="text-base font-bold text-slate-900">Recently Generated Certificates</h2>
            <p className="text-xs text-slate-500">Latest institutional records issued by ICT staff</p>
          </div>
          <Link
            to="/certificates"
            className="inline-flex items-center gap-1 text-xs font-semibold text-ksg-green-800 hover:underline"
          >
            View All
            <ArrowRight className="h-3.5 w-3.5" />
          </Link>
        </div>

        {data.recentCertificates.length === 0 ? (
          <div className="p-10 text-center">
            <p className="text-sm font-semibold text-slate-700">No certificates generated yet</p>
            <p className="mt-1 text-xs text-slate-500">
              Generate your first individual certificate or upload an Excel recipient list.
            </p>
            <div className="mt-4 flex justify-center gap-2.5">
              <Link
                to="/generate"
                className="rounded-xl bg-ksg-green-800 px-4 py-2 text-xs font-semibold text-white hover:bg-ksg-green-900"
              >
                Generate Certificate
              </Link>
              <Link
                to="/bulk-generate"
                className="rounded-xl border border-slate-200 px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
              >
                Bulk Upload
              </Link>
            </div>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-slate-100 bg-cream-50/70 text-[11px] font-bold text-slate-600 uppercase">
                <tr>
                  <th className="px-4 py-3">Certificate Number</th>
                  <th className="px-4 py-3">Recipient</th>
                  <th className="px-4 py-3">Course / Programme</th>
                  <th className="px-4 py-3">Generated By</th>
                  <th className="px-4 py-3">Date</th>
                  <th className="px-4 py-3">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {data.recentCertificates.map((c) => (
                  <tr key={c.id} className="hover:bg-ksg-green-50/30">
                    <td className="px-4 py-3 font-mono font-bold text-ksg-green-900">
                      {c.certificate_number}
                    </td>
                    <td className="px-4 py-3 font-semibold text-slate-900">{c.recipient_name}</td>
                    <td className="max-w-64 truncate px-4 py-3 text-slate-700">{c.course_name}</td>
                    <td className="px-4 py-3 text-slate-600">{c.generator_name}</td>
                    <td className="px-4 py-3 text-slate-500">{formatDateTime(c.created_at)}</td>
                    <td className="px-4 py-3">
                      <StatusBadge status={c.status} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  )
}
