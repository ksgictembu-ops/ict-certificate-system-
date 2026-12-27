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
import { supabase, isSupabaseConfigured } from '@/lib/supabase'
import { logActivity } from '@/lib/utils'
import type { Profile, SystemSettings } from '@/types'

interface AuthContextValue {
  session: Session | null
  user: User | null
  profile: Profile | null
  settings: SystemSettings | null
  loading: boolean
  isAdmin: boolean
  isConfigured: boolean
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
  const mountedRef = useRef(true)

  const loadSettings = useCallback(async () => {
    if (!isSupabaseConfigured) return
    const { data, error } = await supabase
      .from('certificate_system_settings')
      .select('*')
      .eq('singleton_key', 'default')
      .maybeSingle()

    if (!error && data && mountedRef.current) {
      setSettings(data as SystemSettings)
    }
  }, [])

  const loadProfile = useCallback(
    async (userId: string): Promise<{ profile: Profile | null; errorCode?: string; errorMessage?: string }> => {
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
          const [profRes] = await Promise.all([
            loadProfile(initialSession.user.id),
            loadSettings(),
          ])
          if (profRes.profile && !profRes.profile.is_active) {
            await supabase.auth.signOut()
            if (!cancelled) {
              setSession(null)
              setUser(null)
              setProfile(null)
            }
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
        void Promise.all([loadProfile(nextSession.user.id), loadSettings()])
      } else {
        setProfile(null)
      }
    })

    return () => {
      cancelled = true
      mountedRef.current = false
      subscription.unsubscribe()
    }
  }, [loadProfile, loadSettings])

  const signIn = useCallback(
    async (email: string, password: string): Promise<{ error: string | null }> => {
      if (!isSupabaseConfigured) {
        return {
          error:
            'Supabase credentials are not configured. Set VITE_SUPABASE_URL and VITE_SUPABASE_PUBLISHABLE_KEY in your .env file.',
        }
      }

      const { data, error } = await supabase.auth.signInWithPassword({
        email: email.trim().toLowerCase(),
        password,
      })

      if (error) {
        return { error: error.message }
      }

      if (!data.user) {
        return { error: 'Authentication succeeded but no user session was returned.' }
      }

      const [profRes] = await Promise.all([loadProfile(data.user.id), loadSettings()])

      if (profRes.errorCode === 'PGRST205' || profRes.errorCode === '42P01') {
        await supabase.auth.signOut()
        return {
          error:
            'Supabase database tables are not created yet (missing public.profiles). Open your Supabase Dashboard SQL Editor, paste and run supabase/ALL_IN_ONE_SETUP.sql, then sign in again.',
        }
      }

      if (profRes.errorMessage) {
        await supabase.auth.signOut()
        return {
          error: `Database error while loading ICT profile: ${profRes.errorMessage}`,
        }
      }

      const prof = profRes.profile
      if (!prof) {
        await supabase.auth.signOut()
        return {
          error:
            'No authorized ICT staff profile found for this account. Contact the ICT Administrator.',
        }
      }

      if (!prof.is_active) {
        await supabase.auth.signOut()
        setProfile(null)
        return {
          error: 'This ICT staff account has been deactivated. Contact the ICT Administrator.',
        }
      }

      // Record last login timestamp and audit trail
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
    [loadProfile, loadSettings]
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
    await supabase.auth.signOut()
    setSession(null)
    setUser(null)
    setProfile(null)
  }, [profile])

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
        signIn,
        signOut,
        refreshProfile,
        refreshSettings,
      }}
    >
      {children}
    </AuthContext.Provider>
  )
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext)
  if (!ctx) throw new Error('useAuth must be used within AuthProvider')
  return ctx
}
