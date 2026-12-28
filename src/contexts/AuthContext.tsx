import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from 'react'
import type { Session, User } from '@supabase/supabase-js'
import { ShieldAlert, Clock } from 'lucide-react'
import { supabase, isSupabaseConfigured } from '@/lib/supabase'
import { logActivity } from '@/lib/utils'
import { getClientFingerprint } from '@/lib/security'
import { invalidateCache } from '@/lib/queryCache'
import { warmCoreRoutesOnIdle } from '@/lib/routePrefetch'
import type { Profile, SystemSettings } from '@/types'

const IDLE_TIMEOUT_MS = 15 * 60 * 1000 // 15 minutes automatic idle logout
const IDLE_WARN_WINDOW_MS = 60 * 1000 // 60-second warning countdown before sign-out
const SESSION_WATCHDOG_MS = 60 * 1000 // Re-verify active status & lockdown every 60s
const SESSION_HYDRATION_KEY = 'ksg_ict_ui_hydration_v1'

interface HydrationSnapshot {
  userId: string
  profile: Profile
  settings: SystemSettings | null
  savedAt: number
}

function readHydrationSnapshot(): HydrationSnapshot | null {
  try {
    const raw = sessionStorage.getItem(SESSION_HYDRATION_KEY)
    if (!raw) return null
    const parsed = JSON.parse(raw) as HydrationSnapshot
    if (!parsed?.userId || !parsed?.profile) return null
    // Expire UI hydration snapshot after 30 minutes
    if (Date.now() - parsed.savedAt > 30 * 60 * 1000) return null
    return parsed
  } catch {
    return null
  }
}

function writeHydrationSnapshot(userId: string, profile: Profile | null, settings: SystemSettings | null): void {
  try {
    if (!profile) {
      sessionStorage.removeItem(SESSION_HYDRATION_KEY)
      return
    }
    sessionStorage.setItem(
      SESSION_HYDRATION_KEY,
      JSON.stringify({ userId, profile, settings, savedAt: Date.now() })
    )
  } catch {
    // Ignore storage quota errors
  }
}

interface AuthContextValue {
  session: Session | null
  user: User | null
  profile: Profile | null
  settings: SystemSettings | null
  loading: boolean
  isAdmin: boolean
  isConfigured: boolean
  isLockdown: boolean
  signIn: (email: string, password: string) => Promise<{ error: string | null }>
  signOut: () => Promise<void>
  refreshProfile: () => Promise<void>
  refreshSettings: () => Promise<void>
}

const AuthContext = createContext<AuthContextValue | null>(null)

export function AuthProvider({ children }: { children: ReactNode }) {
  const [session, setSession] = useState<Session | null>(null)
  const [user, setUser] = useState<User | null>(null)
  const [profile, setProfile] = useState<Profile | null>(null)
  const [settings, setSettings] = useState<SystemSettings | null>(null)
  const [loading, setLoading] = useState(true)
  const [idleWarnSeconds, setIdleWarnSeconds] = useState<number | null>(null)

  const mountedRef = useRef(true)
  const lastActivityRef = useRef<number>(Date.now())

  const loadSettings = useCallback(async (): Promise<SystemSettings | null> => {
    if (!isSupabaseConfigured) return null
    const { data, error } = await supabase
      .from('certificate_system_settings')
      .select('*')
      .eq('singleton_key', 'default')
      .maybeSingle()

    if (!error && data && mountedRef.current) {
      const next = data as SystemSettings
      setSettings(next)
      return next
    }
    return null
  }, [])

  const loadProfile = useCallback(
    async (
      userId: string
    ): Promise<{ profile: Profile | null; errorCode?: string; errorMessage?: string }> => {
      if (!isSupabaseConfigured) return { profile: null }
      const { data, error } = await supabase
        .from('profiles')
        .select('*')
        .eq('id', userId)
        .maybeSingle()

      if (error) {
        console.error('Failed to load ICT profile:', error)
        return { profile: null, errorCode: error.code, errorMessage: error.message }
      }
      const fetched = (data as Profile) || null
      if (mountedRef.current) {
        setProfile(fetched)
      }
      return { profile: fetched }
    },
    []
  )

  const forceLocalSignOut = useCallback(async (globalScope = false) => {
    invalidateCache()
    try {
      sessionStorage.removeItem(SESSION_HYDRATION_KEY)
    } catch {
      // ignore
    }
    setIdleWarnSeconds(null)
    try {
      await supabase.auth.signOut(globalScope ? { scope: 'global' } : undefined)
    } catch {
      // Ignore network sign-out failures while clearing local session state
    }
    if (mountedRef.current) {
      setSession(null)
      setUser(null)
      setProfile(null)
    }
  }, [])

  useEffect(() => {
    mountedRef.current = true

    if (!isSupabaseConfigured) {
      setLoading(false)
      return
    }

    let cancelled = false

    const init = async () => {
      try {
        const {
          data: { session: initialSession },
        } = await supabase.auth.getSession()

        if (cancelled) return
        setSession(initialSession)
        setUser(initialSession?.user ?? null)

        if (initialSession?.user) {
          // Instant UI hydration from sessionStorage avoids waiting for network RTT on reloads
          const cached = readHydrationSnapshot()
          if (cached && cached.userId === initialSession.user.id && cached.profile.is_active) {
            setProfile(cached.profile)
            if (cached.settings) setSettings(cached.settings)
            setLoading(false)
            warmCoreRoutesOnIdle()
            // Revalidate silently in background to enforce active status & fresh settings
            void Promise.all([loadProfile(initialSession.user.id), loadSettings()]).then(
              ([profRes, freshSettings]) => {
                if (cancelled) return
                if (profRes.profile && !profRes.profile.is_active) {
                  void forceLocalSignOut(true)
                } else if (profRes.profile) {
                  writeHydrationSnapshot(initialSession.user.id, profRes.profile, freshSettings)
                }
              }
            )
            return
          }

          const [profRes, freshSettings] = await Promise.all([
            loadProfile(initialSession.user.id),
            loadSettings(),
          ])
          if (profRes.profile && !profRes.profile.is_active) {
            await forceLocalSignOut(true)
          } else if (profRes.profile) {
            writeHydrationSnapshot(initialSession.user.id, profRes.profile, freshSettings)
            warmCoreRoutesOnIdle()
          }
        }
      } catch (err) {
        console.error('Auth initialization error:', err)
      } finally {
        if (!cancelled) setLoading(false)
      }
    }

    init()

    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((_event, nextSession) => {
      setSession(nextSession)
      setUser(nextSession?.user ?? null)
      if (nextSession?.user) {
        lastActivityRef.current = Date.now()
        void Promise.all([loadProfile(nextSession.user.id), loadSettings()])
      } else {
        setProfile(null)
        setIdleWarnSeconds(null)
      }
    })

    return () => {
      cancelled = true
      mountedRef.current = false
      subscription.unsubscribe()
    }
  }, [loadProfile, loadSettings, forceLocalSignOut])

  // Autonomous Session Watchdog: detects account auto-freeze / deactivation or Emergency Lockdown in real time
  useEffect(() => {
    if (!user?.id || !isSupabaseConfigured) return

    const verifyLiveStanding = async () => {
      const [profRes] = await Promise.all([loadProfile(user.id), loadSettings()])
      if (profRes.profile && !profRes.profile.is_active) {
        await forceLocalSignOut(true)
      }
    }

    const timer = window.setInterval(() => {
      if (document.visibilityState === 'visible') {
        void verifyLiveStanding()
      }
    }, SESSION_WATCHDOG_MS)

    const onVisibility = () => {
      if (document.visibilityState === 'visible') {
        void verifyLiveStanding()
      }
    }

    document.addEventListener('visibilitychange', onVisibility)
    return () => {
      window.clearInterval(timer)
      document.removeEventListener('visibilitychange', onVisibility)
    }
  }, [user?.id, loadProfile, loadSettings, forceLocalSignOut])

  // 15-Minute Automatic Inactivity Session Lockout (protects unattended ICT office terminals)
  useEffect(() => {
    if (!user?.id) {
      setIdleWarnSeconds(null)
      return
    }

    lastActivityRef.current = Date.now()
    let lastEventMark = 0

    const recordActivity = () => {
      const now = Date.now()
      if (now - lastEventMark < 2000) return
      lastEventMark = now
      lastActivityRef.current = now
      setIdleWarnSeconds((prev) => (prev !== null ? null : prev))
    }

    const events: Array<keyof WindowEventMap> = ['mousemove', 'keydown', 'click', 'scroll', 'touchstart']
    for (const ev of events) {
      window.addEventListener(ev, recordActivity, { passive: true })
    }

    const checker = window.setInterval(() => {
      const elapsed = Date.now() - lastActivityRef.current
      const remaining = IDLE_TIMEOUT_MS - elapsed
      if (remaining <= 0) {
        void forceLocalSignOut(false)
      } else if (remaining <= IDLE_WARN_WINDOW_MS) {
        setIdleWarnSeconds(Math.ceil(remaining / 1000))
      } else {
        setIdleWarnSeconds((prev) => (prev !== null ? null : prev))
      }
    }, 1000)

    return () => {
      window.clearInterval(checker)
      for (const ev of events) {
        window.removeEventListener(ev, recordActivity)
      }
    }
  }, [user?.id, forceLocalSignOut])

  const signIn = useCallback(
    async (email: string, password: string): Promise<{ error: string | null }> => {
      if (!isSupabaseConfigured) {
        return {
          error:
            'Supabase credentials are not configured. Set VITE_SUPABASE_URL and VITE_SUPABASE_PUBLISHABLE_KEY in your environment.',
        }
      }

      const normalizedEmail = email.trim().toLowerCase()
      const fingerprint = getClientFingerprint()

      // 1. Check server-side brute-force lockout guard (gracefully skipped if upgrade SQL not yet applied)
      try {
        const { data: guard } = await supabase.rpc('check_login_guard', {
          p_email: normalizedEmail,
        })
        if (guard && typeof guard === 'object' && (guard as { allowed?: boolean }).allowed === false) {
          const secs = Number((guard as { remaining_seconds?: number }).remaining_seconds || 900)
          const mins = Math.max(1, Math.ceil(secs / 60))
          return {
            error: `Account temporarily locked by brute-force defense. Try again in ${mins} minute${mins === 1 ? '' : 's'} or ask an ICT Administrator to unlock it.`,
          }
        }
      } catch {
        // Guard RPC optional until security migration is applied
      }

      const { data, error } = await supabase.auth.signInWithPassword({
        email: normalizedEmail,
        password,
      })

      if (error) {
        // Record failed login attempt in brute-force tracker
        try {
          const { data: rec } = await supabase.rpc('record_login_result', {
            p_email: normalizedEmail,
            p_success: false,
            p_fingerprint: fingerprint,
          })
          if (rec && typeof rec === 'object' && (rec as { allowed?: boolean }).allowed === false) {
            const secs = Number((rec as { remaining_seconds?: number }).remaining_seconds || 900)
            const mins = Math.max(1, Math.ceil(secs / 60))
            return {
              error: `Too many failed sign-in attempts. This account is now locked for ${mins} minutes for security.`,
            }
          }
        } catch {
          // Ignore if security RPC not yet installed
        }
        return { error: error.message }
      }

      if (!data.user) {
        return { error: 'Authentication succeeded but no user session was returned.' }
      }

      // Reset brute-force failure counter on successful password verification
      void supabase.rpc('record_login_result', {
        p_email: normalizedEmail,
        p_success: true,
        p_fingerprint: fingerprint,
      }).then(() => {}, () => {})

      const [profRes, freshSettings] = await Promise.all([loadProfile(data.user.id), loadSettings()])

      if (profRes.errorCode === 'PGRST205' || profRes.errorCode === '42P01') {
        await forceLocalSignOut(false)
        return {
          error:
            'Supabase database tables are not created yet (missing public.profiles). Open your Supabase Dashboard SQL Editor, paste and run supabase/ALL_IN_ONE_SETUP.sql, then sign in again.',
        }
      }

      if (profRes.errorMessage) {
        await forceLocalSignOut(false)
        return {
          error: `Database error while loading ICT profile: ${profRes.errorMessage}`,
        }
      }

      const prof = profRes.profile
      if (!prof) {
        await forceLocalSignOut(false)
        return {
          error:
            'No authorized ICT staff profile found for this account. Contact the ICT Administrator.',
        }
      }

      if (!prof.is_active) {
        await forceLocalSignOut(true)
        return {
          error:
            'This ICT staff account is suspended or deactivated. Contact the ICT Administrator.',
        }
      }

      lastActivityRef.current = Date.now()
      writeHydrationSnapshot(prof.id, prof, freshSettings)
      warmCoreRoutesOnIdle()
      const nowIso = new Date().toISOString()
      void supabase.from('profiles').update({ last_login_at: nowIso }).eq('id', prof.id)
      void logActivity({
        profile: prof,
        action: 'user.login',
        entityType: 'auth',
        entityId: prof.id,
        description: `${prof.full_name} signed into the ICT Certificate System`,
      })

      return { error: null }
    },
    [loadProfile, loadSettings, forceLocalSignOut]
  )

  const signOut = useCallback(async () => {
    const currentProfile = profile
    if (currentProfile) {
      await logActivity({
        profile: currentProfile,
        action: 'user.logout',
        entityType: 'auth',
        entityId: currentProfile.id,
        description: `${currentProfile.full_name} signed out of the ICT Certificate System`,
      })
    }
    await forceLocalSignOut(false)
  }, [profile, forceLocalSignOut])

  const refreshProfile = useCallback(async () => {
    if (user?.id) {
      await loadProfile(user.id)
    }
  }, [user?.id, loadProfile])

  const refreshSettings = useCallback(async () => {
    await loadSettings()
  }, [loadSettings])

  return (
    <AuthContext.Provider
      value={{
        session,
        user,
        profile,
        settings,
        loading,
        isAdmin: profile?.role === 'ict_admin',
        isConfigured: isSupabaseConfigured,
        isLockdown: Boolean(settings?.emergency_lockdown),
        signIn,
        signOut,
        refreshProfile,
        refreshSettings,
      }}
    >
      {children}

      {/* Idle Inactivity Auto-Lockout Warning Modal */}
      {idleWarnSeconds !== null && user ? (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/65 p-4 backdrop-blur-xs">
          <div className="w-full max-w-sm rounded-2xl border border-ksg-gold-300 bg-white p-6 shadow-2xl">
            <div className="flex items-start gap-3">
              <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-ksg-gold-50 text-ksg-gold-700">
                <Clock className="h-5 w-5" />
              </div>
              <div>
                <h3 className="text-base font-bold text-slate-900">Session Timeout Warning</h3>
                <p className="mt-1 text-xs leading-relaxed text-slate-600">
                  For institutional security, your ICT session will automatically sign out in{' '}
                  <strong className="text-red-600">{idleWarnSeconds}s</strong> due to inactivity.
                </p>
              </div>
            </div>
            <div className="mt-5 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => void signOut()}
                className="rounded-xl border border-slate-200 px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
              >
                Sign Out Now
              </button>
              <button
                type="button"
                onClick={() => {
                  lastActivityRef.current = Date.now()
                  setIdleWarnSeconds(null)
                }}
                className="inline-flex items-center gap-1.5 rounded-xl bg-ksg-green-800 px-4 py-2 text-xs font-semibold text-white hover:bg-ksg-green-900"
              >
                <ShieldAlert className="h-3.5 w-3.5" />
                Stay Signed In
              </button>
            </div>
          </div>
        </div>
      ) : null}
    </AuthContext.Provider>
  )
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext)
  if (!ctx) throw new Error('useAuth must be used within AuthProvider')
  return ctx
}
