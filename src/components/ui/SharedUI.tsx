import type { ReactNode } from 'react'

export function KsgCrest({ className = 'h-10 w-10' }: { className?: string }) {
  return (
    <svg viewBox="0 0 64 64" fill="none" xmlns="http://www.w3.org/2000/svg" className={className}>
      <circle cx="32" cy="32" r="30" fill="#0F4C2E" stroke="#C59B27" strokeWidth="2.5" />
      <circle cx="32" cy="32" r="24.5" stroke="#EED78E" strokeWidth="1" strokeDasharray="3 2" />
      <path
        d="M32 13L46 19.5V31.5C46 40.5 40.2 47.6 32 51C23.8 47.6 18 40.5 18 31.5V19.5L32 13Z"
        fill="#165939"
        stroke="#C59B27"
        strokeWidth="1.8"
      />
      <path d="M24 27H40M26 32H38M28 37H36" stroke="#F7ECC9" strokeWidth="1.8" strokeLinecap="round" />
      <circle cx="32" cy="21.5" r="2.8" fill="#D4A62F" />
    </svg>
  )
}

export function StatusBadge({
  status,
}: {
  status: 'active' | 'revoked' | 'reissued' | 'completed' | 'completed_with_errors' | 'processing' | 'failed' | 'generated' | 'skipped_duplicate' | 'pending' | string
}) {
  const map: Record<string, { label: string; classes: string }> = {
    active: { label: 'Active', classes: 'bg-ksg-green-50 text-ksg-green-800 border-ksg-green-200' },
    revoked: { label: 'Revoked', classes: 'bg-red-50 text-red-700 border-red-200' },
    reissued: { label: 'Reissued', classes: 'bg-ksg-gold-50 text-ksg-gold-800 border-ksg-gold-200' },
    completed: { label: 'Completed', classes: 'bg-ksg-green-50 text-ksg-green-800 border-ksg-green-200' },
    completed_with_errors: {
      label: 'Partial Success',
      classes: 'bg-ksg-gold-50 text-ksg-gold-800 border-ksg-gold-200',
    },
    processing: { label: 'Processing', classes: 'bg-blue-50 text-blue-700 border-blue-200' },
    failed: { label: 'Failed', classes: 'bg-red-50 text-red-700 border-red-200' },
    generated: { label: 'Generated', classes: 'bg-ksg-green-50 text-ksg-green-800 border-ksg-green-200' },
    skipped_duplicate: { label: 'Duplicate', classes: 'bg-amber-50 text-amber-800 border-amber-200' },
    pending: { label: 'Pending', classes: 'bg-slate-100 text-slate-700 border-slate-200' },
  }
  const item = map[status] || { label: status, classes: 'bg-slate-100 text-slate-700 border-slate-200' }

  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-xs font-semibold ${item.classes}`}
    >
      <span className="h-1.5 w-1.5 rounded-full bg-current" />
      {item.label}
    </span>
  )
}

export function PageHeader({
  title,
  subtitle,
  actions,
}: {
  title: string
  subtitle?: string
  actions?: ReactNode
}) {
  return (
    <div className="mb-6 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
      <div>
        <h1 className="text-2xl font-bold tracking-tight text-ksg-green-950">{title}</h1>
        {subtitle ? <p className="mt-1 text-sm text-slate-600">{subtitle}</p> : null}
      </div>
      {actions ? <div className="flex flex-wrap items-center gap-2.5">{actions}</div> : null}
    </div>
  )
}

export function LoadingSpinner({ label = 'Loading...' }: { label?: string }) {
  return (
    <div className="flex min-h-[240px] flex-col items-center justify-center gap-3 text-slate-500">
      <div className="h-8 w-8 animate-spin rounded-full border-3 border-ksg-green-200 border-t-ksg-green-800" />
      <p className="text-sm font-medium">{label}</p>
    </div>
  )
}

export function EmptyState({
  icon,
  title,
  description,
  action,
}: {
  icon: ReactNode
  title: string
  description: string
  action?: ReactNode
}) {
  return (
    <div className="flex flex-col items-center justify-center rounded-2xl border border-dashed border-cream-300 bg-cream-50/70 px-6 py-12 text-center">
      <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-ksg-green-50 text-ksg-green-800">
        {icon}
      </div>
      <h3 className="mt-4 text-base font-bold text-slate-900">{title}</h3>
      <p className="mt-1 max-w-md text-sm text-slate-600">{description}</p>
      {action ? <div className="mt-5">{action}</div> : null}
    </div>
  )
}
