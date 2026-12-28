import { useCallback, useEffect, useState } from 'react'
import {
  ShieldAlert,
  ShieldCheck,
  Lock,
  Unlock,
  RefreshCw,
  CheckCircle2,
  AlertTriangle,
  KeyRound,
  Activity,
} from 'lucide-react'
import { supabase } from '@/lib/supabase'
import { useAuth } from '@/contexts/AuthContext'
import { useToast } from '@/contexts/ToastContext'
import { formatDateTime } from '@/lib/utils'
import { ConfirmDialog } from '@/components/ui/ConfirmDialog'
import { LoadingSpinner, PageHeader } from '@/components/ui/SharedUI'
import type { SecurityEvent, SecurityLoginAttempt } from '@/types'

interface IntegrityReport {
  checked_certificates: number
  tampered_count: number
  tampered_numbers: string[]
  open_incidents: number
  locked_accounts: number
  emergency_lockdown: boolean
  audited_at: string
}

export function SecurityCenterPage() {
  const { profile, isLockdown, settings, refreshSettings } = useAuth()
  const toast = useToast()

  const [loading, setLoading] = useState(true)
  const [schemaMissing, setSchemaMissing] = useState(false)
  const [events, setEvents] = useState<SecurityEvent[]>([])
  const [lockedLogins, setLockedLogins] = useState<SecurityLoginAttempt[]>([])
  const [integrity, setIntegrity] = useState<IntegrityReport | null>(null)
  const [auditing, setAuditing] = useState(false)

  // Emergency Lockdown dialog
  const [lockdownModalOpen, setLockdownModalOpen] = useState(false)
  const [lockdownReason, setLockdownReason] = useState('')
  const [togglingLockdown, setTogglingLockdown] = useState(false)

  const loadSecurityState = useCallback(async () => {
    setLoading(true)
    setSchemaMissing(false)
    try {
      const [evRes, lockRes, intRes] = await Promise.all([
        supabase
          .from('security_events')
          .select('*')
          .order('created_at', { ascending: false })
          .limit(50),
        supabase
          .from('security_login_attempts')
          .select('*')
          .order('updated_at', { ascending: false })
          .limit(30),
        supabase.rpc('verify_system_integrity'),
      ])

      if (evRes.error?.code === 'PGRST205' || evRes.error?.code === '42P01') {
        setSchemaMissing(true)
        return
      }

      if (!evRes.error) setEvents((evRes.data || []) as SecurityEvent[])
      if (!lockRes.error) setLockedLogins((lockRes.data || []) as SecurityLoginAttempt[])
      if (!intRes.error && intRes.data) setIntegrity(intRes.data as IntegrityReport)
    } catch (err) {
      toast.error('Security load failed', err instanceof Error ? err.message : 'Unable to load security data.')
    } finally {
      setLoading(false)
    }
  }, [toast])

  useEffect(() => {
    void loadSecurityState()
  }, [loadSecurityState])

  const handleRunIntegrityAudit = async () => {
    setAuditing(true)
    try {
      const { data, error } = await supabase.rpc('verify_system_integrity')
      if (error) throw error
      const rep = data as IntegrityReport
      setIntegrity(rep)
      if (rep.tampered_count > 0) {
        toast.error(
          'Integrity alert!',
          `${rep.tampered_count} certificate(s) failed SHA-256 verification!`
        )
      } else {
        toast.success(
          'Integrity audit passed',
          `All ${rep.checked_certificates} certificates passed SHA-256 cryptographic verification.`
        )
      }
    } catch (err) {
      toast.error('Audit failed', err instanceof Error ? err.message : 'Could not run integrity audit.')
    } finally {
      setAuditing(false)
    }
  }

  const handleToggleLockdown = async () => {
    setTogglingLockdown(true)
    try {
      const nextState = !isLockdown
      const { error } = await supabase.rpc('toggle_emergency_lockdown', {
        p_enabled: nextState,
        p_reason: nextState ? lockdownReason.trim() || 'Emergency security containment' : null,
      })
      if (error) throw error
      await refreshSettings()
      await loadSecurityState()
      setLockdownModalOpen(false)
      setLockdownReason('')
      toast.warning(
        nextState ? 'EMERGENCY LOCKDOWN ACTIVATED' : 'System Lockdown Lifted',
        nextState
          ? 'All certificate, template, batch, and signatory writes are frozen at the PostgreSQL RLS layer.'
          : 'Normal ICT operations have been restored.'
      )
    } catch (err) {
      toast.error('Lockdown action failed', err instanceof Error ? err.message : 'Database error')
    } finally {
      setTogglingLockdown(false)
    }
  }

  const handleResolveEvent = async (ev: SecurityEvent) => {
    try {
      const { error } = await supabase
        .from('security_events')
        .update({
          resolved: true,
          resolved_at: new Date().toISOString(),
          resolved_by: profile?.id || null,
        })
        .eq('id', ev.id)
      if (error) throw error
      setEvents((prev) => prev.map((e) => (e.id === ev.id ? { ...e, resolved: true } : e)))
      toast.success('Incident resolved', 'Security event marked as reviewed and resolved.')
    } catch (err) {
      toast.error('Update failed', err instanceof Error ? err.message : 'Unable to resolve incident.')
    }
  }

  const handleUnlockEmail = async (email: string) => {
    try {
      const { error } = await supabase.rpc('admin_unlock_login', { p_email: email })
      if (error) throw error
      setLockedLogins((prev) => prev.filter((l) => l.email_normalized !== email))
      toast.success('Account unlocked', `${email} can now attempt sign-in again.`)
    } catch (err) {
      toast.error('Unlock failed', err instanceof Error ? err.message : 'Unable to unlock email.')
    }
  }

  const severityBadge = (sev: SecurityEvent['severity']) => {
    const map = {
      critical: 'bg-red-600 text-white',
      high: 'bg-red-100 text-red-800',
      medium: 'bg-amber-100 text-amber-800',
      low: 'bg-slate-100 text-slate-700',
    }
    return (
      <span className={`rounded-full px-2.5 py-0.5 text-[10px] font-bold uppercase ${map[sev]}`}>
        {sev}
      </span>
    )
  }

  if (loading) {
    return <LoadingSpinner label="Loading Security & Self-Defense Center..." />
  }

  return (
    <div className="space-y-6">
      <PageHeader
        title="Security & Self-Defense Center"
        subtitle="Real-time intrusion detection, cryptographic certificate integrity auditing, brute-force lockouts, and Emergency System Lockdown."
        actions={
          <button
            type="button"
            disabled={auditing || schemaMissing}
            onClick={handleRunIntegrityAudit}
            className="inline-flex items-center gap-2 rounded-xl border border-ksg-green-300 bg-white px-4 py-2 text-xs font-semibold text-ksg-green-900 hover:bg-ksg-green-50 disabled:opacity-50"
          >
            <RefreshCw className={`h-4 w-4 ${auditing ? 'animate-spin' : ''}`} />
            {auditing ? 'Auditing SHA-256...' : 'Run Cryptographic Audit'}
          </button>
        }
      />

      {schemaMissing ? (
        <div className="rounded-2xl border border-ksg-gold-300 bg-ksg-gold-50 p-6 text-sm text-ksg-gold-950">
          <div className="flex items-start gap-3">
            <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-ksg-gold-700" />
            <div>
              <h2 className="font-bold">Run Security & Scale SQL Upgrade on Supabase</h2>
              <p className="mt-1 text-xs leading-relaxed">
                To activate PostgreSQL self-defense triggers, SHA-256 certificate integrity hashing,
                brute-force lockout tables, Emergency Lockdown RLS, and 1M-row trigram indexes, paste
                and run <code className="rounded bg-white px-1.5 py-0.5 font-mono">supabase/SECURITY_AND_SCALE_UPGRADE.sql</code>{' '}
                in your Supabase SQL Editor, then click Refresh.
              </p>
            </div>
          </div>
        </div>
      ) : (
        <>
          {/* Emergency Lockdown Control Panel */}
          <div
            className={`rounded-2xl border-2 p-6 shadow-xs ${
              isLockdown
                ? 'border-red-500 bg-red-50'
                : 'border-ksg-green-200 bg-white'
            }`}
          >
            <div className="flex flex-col gap-4 md:flex-row md:items-center md:justify-between">
              <div className="flex items-start gap-3.5">
                <div
                  className={`flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl ${
                    isLockdown ? 'bg-red-600 text-white' : 'bg-ksg-green-900 text-ksg-gold-300'
                  }`}
                >
                  {isLockdown ? <Lock className="h-6 w-6" /> : <ShieldCheck className="h-6 w-6" />}
                </div>
                <div>
                  <span
                    className={`inline-block rounded-full px-2.5 py-0.5 text-[10px] font-bold uppercase ${
                      isLockdown ? 'bg-red-600 text-white' : 'bg-ksg-green-100 text-ksg-green-900'
                    }`}
                  >
                    {isLockdown ? 'LOCKDOWN ACTIVE — WRITES FROZEN' : 'AUTONOMOUS SELF-DEFENSE ARMED'}
                  </span>
                  <h2 className="mt-1 text-lg font-bold text-slate-900">
                    Emergency System Lockdown (Breach Containment Switch)
                  </h2>
                  <p className="mt-1 max-w-2xl text-xs leading-relaxed text-slate-600">
                    {isLockdown
                      ? `Locked since ${formatDateTime(settings?.lockdown_activated_at)}: ${settings?.lockdown_reason || 'Active breach containment'}. All database writes are blocked by PostgreSQL RLS while public read-only QR verification remains online.`
                      : 'In the event of a suspected credential compromise or active intrusion, activating Emergency Lockdown immediately freezes ALL certificate, template, batch, and signatory mutations at the PostgreSQL RLS engine level.'}
                  </p>
                </div>
              </div>

              <button
                type="button"
                onClick={() => setLockdownModalOpen(true)}
                className={`inline-flex shrink-0 items-center gap-2 rounded-xl px-5 py-3 text-xs font-bold text-white shadow-sm transition ${
                  isLockdown
                    ? 'bg-ksg-green-800 hover:bg-ksg-green-900'
                    : 'bg-red-600 hover:bg-red-700'
                }`}
              >
                {isLockdown ? <Unlock className="h-4 w-4" /> : <ShieldAlert className="h-4 w-4" />}
                {isLockdown ? 'Lift Emergency Lockdown' : 'Activate Emergency Lockdown'}
              </button>
            </div>
          </div>

          {/* Security Telemetry KPIs */}
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <div className="rounded-2xl border border-cream-200 bg-white p-5 shadow-xs">
              <div className="flex items-center justify-between text-xs font-semibold text-slate-500">
                <span>SHA-256 Verified Certs</span>
                <CheckCircle2 className="h-4 w-4 text-ksg-green-700" />
              </div>
              <p className="mt-2 text-2xl font-extrabold text-ksg-green-950">
                {(integrity?.checked_certificates ?? 0).toLocaleString()}
              </p>
              <p className="mt-1 text-[11px] text-slate-500">Cryptographically sealed on insert</p>
            </div>

            <div className="rounded-2xl border border-cream-200 bg-white p-5 shadow-xs">
              <div className="flex items-center justify-between text-xs font-semibold text-slate-500">
                <span>Tampered Records</span>
                <ShieldAlert className={`h-4 w-4 ${(integrity?.tampered_count ?? 0) > 0 ? 'text-red-600' : 'text-ksg-green-700'}`} />
              </div>
              <p
                className={`mt-2 text-2xl font-extrabold ${
                  (integrity?.tampered_count ?? 0) > 0 ? 'text-red-700' : 'text-ksg-green-800'
                }`}
              >
                {integrity?.tampered_count ?? 0}
              </p>
              <p className="mt-1 text-[11px] text-slate-500">
                {(integrity?.tampered_count ?? 0) === 0 ? '100% database integrity intact' : 'Immediate review required'}
              </p>
            </div>

            <div className="rounded-2xl border border-cream-200 bg-white p-5 shadow-xs">
              <div className="flex items-center justify-between text-xs font-semibold text-slate-500">
                <span>Open Security Alerts</span>
                <Activity className="h-4 w-4 text-ksg-gold-600" />
              </div>
              <p className="mt-2 text-2xl font-extrabold text-slate-900">
                {integrity?.open_incidents ?? events.filter((e) => !e.resolved).length}
              </p>
              <p className="mt-1 text-[11px] text-slate-500">Auto-logged intrusion & defense triggers</p>
            </div>

            <div className="rounded-2xl border border-cream-200 bg-white p-5 shadow-xs">
              <div className="flex items-center justify-between text-xs font-semibold text-slate-500">
                <span>Brute-Force Lockouts</span>
                <KeyRound className="h-4 w-4 text-red-600" />
              </div>
              <p className="mt-2 text-2xl font-extrabold text-slate-900">
                {integrity?.locked_accounts ?? 0}
              </p>
              <p className="mt-1 text-[11px] text-slate-500">Active temporary login blocks</p>
            </div>
          </div>

          {/* Active Self-Protection Defenses Summary */}
          <div className="grid gap-6 lg:grid-cols-12">
            {/* Security Incident Feed */}
            <div className="overflow-hidden rounded-2xl border border-cream-200 bg-white shadow-xs lg:col-span-8">
              <div className="border-b border-cream-200 px-5 py-4">
                <h3 className="text-sm font-bold text-slate-900">Autonomous Intrusion & Security Events</h3>
                <p className="text-xs text-slate-500">
                  Captures brute-force lockouts, mass-revocation auto-freezes, tamper attempts, and privilege escalation blocks.
                </p>
              </div>
              {events.length === 0 ? (
                <div className="p-10 text-center text-xs text-slate-500">
                  No security incidents detected. All autonomous database defenses are armed and monitoring.
                </div>
              ) : (
                <div className="divide-y divide-slate-100">
                  {events.map((ev) => (
                    <div key={ev.id} className="flex flex-col gap-2 p-4 sm:flex-row sm:items-start sm:justify-between">
                      <div className="space-y-1">
                        <div className="flex flex-wrap items-center gap-2">
                          {severityBadge(ev.severity)}
                          <span className="font-mono text-[11px] font-bold text-slate-800">{ev.event_type}</span>
                          <span className="text-[11px] text-slate-400">{formatDateTime(ev.created_at)}</span>
                        </div>
                        <p className="text-xs font-semibold text-slate-900">{ev.summary}</p>
                        {ev.auto_action_taken ? (
                          <p className="text-[11px] font-medium text-ksg-green-800">
                            Self-Defense Action: {ev.auto_action_taken}
                          </p>
                        ) : null}
                        {ev.actor_email ? (
                          <p className="text-[11px] text-slate-500">Actor: {ev.actor_email}</p>
                        ) : null}
                      </div>
                      {ev.resolved ? (
                        <span className="shrink-0 rounded-full bg-ksg-green-50 px-2.5 py-1 text-[10px] font-semibold text-ksg-green-800">
                          Resolved
                        </span>
                      ) : (
                        <button
                          type="button"
                          onClick={() => handleResolveEvent(ev)}
                          className="shrink-0 rounded-lg border border-slate-200 px-3 py-1.5 text-[11px] font-semibold text-slate-700 hover:bg-ksg-green-50 hover:text-ksg-green-900"
                        >
                          Mark Resolved
                        </button>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </div>

            {/* Locked Login Accounts & Active Defense Policies */}
            <div className="space-y-6 lg:col-span-4">
              <div className="rounded-2xl border border-cream-200 bg-white p-5 shadow-xs">
                <h3 className="text-sm font-bold text-slate-900">Brute-Force Login Tracker</h3>
                <p className="mt-0.5 text-xs text-slate-500">
                  Emails automatically locked after 5 consecutive failed logins.
                </p>
                {lockedLogins.length === 0 ? (
                  <p className="mt-4 rounded-xl bg-cream-50 p-4 text-center text-xs text-slate-500">
                    No failed or locked login attempts recorded.
                  </p>
                ) : (
                  <div className="mt-3 space-y-2.5">
                    {lockedLogins.map((item) => {
                      const isLocked = Boolean(item.locked_until && new Date(item.locked_until) > new Date())
                      return (
                        <div
                          key={item.email_normalized}
                          className="flex items-center justify-between gap-2 rounded-xl border border-slate-100 bg-cream-50/60 p-3 text-xs"
                        >
                          <div className="min-w-0">
                            <p className="truncate font-semibold text-slate-900">{item.email_normalized}</p>
                            <p className="text-[11px] text-slate-500">
                              {item.failed_count} failed •{' '}
                              {isLocked ? `Locked until ${formatDateTime(item.locked_until)}` : 'Not locked'}
                            </p>
                          </div>
                          <button
                            type="button"
                            onClick={() => handleUnlockEmail(item.email_normalized)}
                            className="shrink-0 rounded-lg border border-ksg-green-300 bg-white px-2.5 py-1 text-[11px] font-semibold text-ksg-green-900 hover:bg-ksg-green-50"
                          >
                            Unlock
                          </button>
                        </div>
                      )
                    })}
                  </div>
                )}
              </div>

              <div className="rounded-2xl border border-cream-200 bg-white p-5 shadow-xs">
                <h3 className="text-sm font-bold text-slate-900">Active Self-Protection Rules</h3>
                <ul className="mt-3 space-y-2.5 text-xs text-slate-600">
                  <li className="flex items-start gap-2">
                    <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0 text-ksg-green-700" />
                    <span><strong>Mass-Revocation Auto-Freeze:</strong> &gt;10 revocations in 5m auto-suspends account.</span>
                  </li>
                  <li className="flex items-start gap-2">
                    <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0 text-ksg-green-700" />
                    <span><strong>Certificate Immutability:</strong> Issued facts & SHA-256 hashes cannot be altered.</span>
                  </li>
                  <li className="flex items-start gap-2">
                    <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0 text-ksg-green-700" />
                    <span><strong>Hash-Chained Audit Trail:</strong> Activity logs are append-only & tamper-evident.</span>
                  </li>
                  <li className="flex items-start gap-2">
                    <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0 text-ksg-green-700" />
                    <span><strong>Idle Session Lockout:</strong> Auto sign-out after 15m of staff inactivity.</span>
                  </li>
                  <li className="flex items-start gap-2">
                    <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0 text-ksg-green-700" />
                    <span><strong>Global Edge CDN & WAF:</strong> `/api/verify` edge-cached + DDoS & rate-limit shield.</span>
                  </li>
                </ul>
              </div>
            </div>
          </div>
        </>
      )}

      <ConfirmDialog
        open={lockdownModalOpen}
        title={isLockdown ? 'Lift Emergency System Lockdown' : 'Activate Emergency System Lockdown'}
        description={
          isLockdown
            ? 'Normal ICT certificate generation, template editing, and signatory updates will be re-enabled.'
            : 'This immediately freezes ALL certificate, template, batch, and signatory database writes across the entire system via PostgreSQL RLS.'
        }
        confirmLabel={isLockdown ? 'Lift Lockdown' : 'Activate Lockdown Now'}
        variant={isLockdown ? 'primary' : 'danger'}
        loading={togglingLockdown}
        onConfirm={handleToggleLockdown}
        onCancel={() => setLockdownModalOpen(false)}
      >
        {!isLockdown ? (
          <div>
            <label className="mb-1.5 block text-xs font-semibold text-slate-700">
              Lockdown Reason
            </label>
            <input
              type="text"
              value={lockdownReason}
              onChange={(e) => setLockdownReason(e.target.value)}
              placeholder="e.g., Suspected compromised staff credentials — investigating..."
              className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm outline-none focus:border-red-500"
            />
          </div>
        ) : null}
      </ConfirmDialog>
    </div>
  )
}
