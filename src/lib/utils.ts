import { supabase, isSupabaseConfigured } from './supabase'
import type { Profile } from '@/types'
export { formatDisplayDate, formatDateTime } from './dateFormat'

export interface LogActivityParams {
  profile: Profile | null
  action: string
  entityType: 'certificate' | 'template' | 'batch' | 'signatory' | 'user' | 'settings' | 'auth'
  entityId?: string | null
  description: string
  metadata?: Record<string, unknown>
}

export async function logActivity({
  profile,
  action,
  entityType,
  entityId = null,
  description,
  metadata = {},
}: LogActivityParams): Promise<void> {
  if (!isSupabaseConfigured || !profile) return

  try {
    await supabase.from('activity_logs').insert({
      user_id: profile.id,
      user_name: profile.full_name,
      user_email: profile.email,
      user_role: profile.role,
      action,
      entity_type: entityType,
      entity_id: entityId,
      description,
      metadata,
    })
  } catch (err) {
    // Audit logging should never crash the primary user workflow
    console.error('Activity log write failed:', err)
  }
}

export function todayIsoDate(): string {
  const now = new Date()
  const y = now.getFullYear()
  const m = String(now.getMonth() + 1).padStart(2, '0')
  const d = String(now.getDate()).padStart(2, '0')
  return `${y}-${m}-${d}`
}

export function sanitizeFilename(name: string): string {
  return name
    .replace(/[^a-zA-Z0-9._-]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 120)
}

export function formatCertNumberPreview(
  format: string,
  prefix: string,
  nextSequence: number,
  padding: number
): string {
  const now = new Date()
  const yyyy = String(now.getFullYear())
  const yy = yyyy.slice(-2)
  const mm = String(now.getMonth() + 1).padStart(2, '0')
  const pad = Math.max(3, Math.min(10, padding || 5))
  const seqStr = String(Math.max(1, nextSequence)).padStart(pad, '0')

  return (format || 'KSG-EMB-ICT-{YYYY}-{SEQ:5}')
    .replace(/\{PREFIX\}/g, prefix || 'KSG-EMB-ICT')
    .replace(/\{YYYY\}/g, yyyy)
    .replace(/\{YY\}/g, yy)
    .replace(/\{MM\}/g, mm)
    .replace(/\{SEQ(?::\d+)?\}/g, seqStr)
}
