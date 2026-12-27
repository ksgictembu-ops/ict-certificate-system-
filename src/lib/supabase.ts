import { createClient, type SupabaseClient } from '@supabase/supabase-js'

const supabaseUrl = (import.meta.env.VITE_SUPABASE_URL || '').trim()
const supabaseKey = (
  import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY ||
  import.meta.env.VITE_SUPABASE_ANON_KEY ||
  ''
).trim()

export const isSupabaseConfigured = Boolean(
  supabaseUrl &&
    supabaseKey &&
    !supabaseUrl.includes('your-project-ref') &&
    !supabaseKey.includes('your_key_here')
)

// Create the Supabase client only with safe frontend publishable/anon credentials.
// Service-role keys are NEVER used or exposed in frontend code.
export const supabase: SupabaseClient = createClient(
  isSupabaseConfigured ? supabaseUrl : 'https://placeholder.supabase.co',
  isSupabaseConfigured ? supabaseKey : 'placeholder-public-key',
  {
    auth: {
      persistSession: true,
      autoRefreshToken: true,
      detectSessionInUrl: true,
      storageKey: 'ksg-embu-ict-cert-auth',
    },
  }
)

export function getPublicVerificationBaseUrl(settingsBaseUrl?: string | null): string {
  const configured = (
    settingsBaseUrl ||
    import.meta.env.VITE_PUBLIC_VERIFICATION_URL ||
    window.location.origin
  ).trim()
  return configured.replace(/\/+$/, '')
}

export function buildVerificationUrl(certificateNumber: string, settingsBaseUrl?: string | null): string {
  const base = getPublicVerificationBaseUrl(settingsBaseUrl)
  return `${base}/verify/${encodeURIComponent(certificateNumber)}`
}
