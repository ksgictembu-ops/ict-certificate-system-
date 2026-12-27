import { createContext, useCallback, useContext, useState, type ReactNode } from 'react'
import { CheckCircle2, AlertTriangle, Info, XCircle, X } from 'lucide-react'

type ToastVariant = 'success' | 'error' | 'warning' | 'info'

interface ToastItem {
  id: string
  title: string
  description?: string
  variant: ToastVariant
}

interface ToastContextValue {
  notify: (params: { title: string; description?: string; variant?: ToastVariant; durationMs?: number }) => void
  success: (title: string, description?: string) => void
  error: (title: string, description?: string) => void
  warning: (title: string, description?: string) => void
  info: (title: string, description?: string) => void
}

const ToastContext = createContext<ToastContextValue | null>(null)

export function ToastProvider({ children }: { children: ReactNode }) {
  const [toasts, setToasts] = useState<ToastItem[]>([])

  const dismiss = useCallback((id: string) => {
    setToasts((prev) => prev.filter((t) => t.id !== id))
  }, [])

  const notify = useCallback(
    ({
      title,
      description,
      variant = 'info',
      durationMs = 4500,
    }: {
      title: string
      description?: string
      variant?: ToastVariant
      durationMs?: number
    }) => {
      const id = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`
      setToasts((prev) => [...prev.slice(-4), { id, title, description, variant }])
      window.setTimeout(() => {
        setToasts((prev) => prev.filter((t) => t.id !== id))
      }, durationMs)
    },
    []
  )

  const success = useCallback(
    (title: string, description?: string) => notify({ title, description, variant: 'success' }),
    [notify]
  )
  const error = useCallback(
    (title: string, description?: string) => notify({ title, description, variant: 'error', durationMs: 6500 }),
    [notify]
  )
  const warning = useCallback(
    (title: string, description?: string) => notify({ title, description, variant: 'warning', durationMs: 5500 }),
    [notify]
  )
  const info = useCallback(
    (title: string, description?: string) => notify({ title, description, variant: 'info' }),
    [notify]
  )

  return (
    <ToastContext.Provider value={{ notify, success, error, warning, info }}>
      {children}
      <div
        aria-live="polite"
        className="no-print pointer-events-none fixed right-4 bottom-4 z-50 flex w-full max-w-sm flex-col gap-2.5"
      >
        {toasts.map((t) => {
          const styles: Record<ToastVariant, string> = {
            success: 'border-ksg-green-300 bg-white text-slate-900 shadow-lg',
            error: 'border-red-300 bg-white text-slate-900 shadow-lg',
            warning: 'border-ksg-gold-300 bg-white text-slate-900 shadow-lg',
            info: 'border-slate-200 bg-white text-slate-900 shadow-lg',
          }
          const Icon =
            t.variant === 'success'
              ? CheckCircle2
              : t.variant === 'error'
                ? XCircle
                : t.variant === 'warning'
                  ? AlertTriangle
                  : Info
          const iconColor =
            t.variant === 'success'
              ? 'text-ksg-green-700'
              : t.variant === 'error'
                ? 'text-red-600'
                : t.variant === 'warning'
                  ? 'text-ksg-gold-600'
                  : 'text-slate-600'

          return (
            <div
              key={t.id}
              className={`pointer-events-auto flex items-start gap-3 rounded-xl border p-3.5 transition-all ${styles[t.variant]}`}
            >
              <Icon className={`mt-0.5 h-5 w-5 shrink-0 ${iconColor}`} />
              <div className="min-w-0 flex-1">
                <p className="text-sm font-semibold leading-snug">{t.title}</p>
                {t.description ? (
                  <p className="mt-0.5 text-xs leading-relaxed text-slate-600">{t.description}</p>
                ) : null}
              </div>
              <button
                type="button"
                onClick={() => dismiss(t.id)}
                className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-600"
                aria-label="Close notification"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
          )
        })}
      </div>
    </ToastContext.Provider>
  )
}

export function useToast(): ToastContextValue {
  const ctx = useContext(ToastContext)
  if (!ctx) throw new Error('useToast must be used within ToastProvider')
  return ctx
}
