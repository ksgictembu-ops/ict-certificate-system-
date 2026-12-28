// Lightweight in-memory stale-while-revalidate cache with in-flight deduplication
// Enables instant (<50ms) page switches across the ICT portal with fresh background updates.

import { supabase } from './supabase'
import type { CertificateTemplate, Signatory } from '@/types'

interface CacheEntry<T> {
  value: T
  expiresAt: number
}

const store = new Map<string, CacheEntry<unknown>>()
const inflight = new Map<string, Promise<unknown>>()

export function getCachedSync<T>(key: string): T | null {
  const entry = store.get(key) as CacheEntry<T> | undefined
  return entry ? entry.value : null
}

export function setCached<T>(key: string, value: T, ttlMs = 60_000): void {
  store.set(key, { value, expiresAt: Date.now() + ttlMs })
}

export async function cachedQuery<T>(
  key: string,
  fetcher: () => Promise<T>,
  ttlMs = 45_000,
  forceRefresh = false
): Promise<T> {
  const now = Date.now()
  if (!forceRefresh) {
    const existing = store.get(key) as CacheEntry<T> | undefined
    if (existing && existing.expiresAt > now) {
      return existing.value
    }
  }

  const pending = inflight.get(key) as Promise<T> | undefined
  if (pending) {
    return pending
  }

  const promise = fetcher()
    .then((result) => {
      store.set(key, { value: result, expiresAt: Date.now() + ttlMs })
      inflight.delete(key)
      return result
    })
    .catch((err) => {
      inflight.delete(key)
      throw err
    })

  inflight.set(key, promise)
  return promise
}

export function invalidateCache(prefix?: string): void {
  if (!prefix) {
    store.clear()
    return
  }
  for (const key of store.keys()) {
    if (key.startsWith(prefix)) {
      store.delete(key)
    }
  }
}

// Shared reference caches used across Generate, Bulk, Templates, Certificates, Signatories, and Settings
export function getCachedTemplates(activeOnly = false, forceRefresh = false): Promise<CertificateTemplate[]> {
  const key = activeOnly ? 'templates:active' : 'templates:all'
  return cachedQuery(
    key,
    async () => {
      let q = supabase
        .from('certificate_templates')
        .select('*')
        .order('is_default', { ascending: false })
        .order('name', { ascending: true })
      if (activeOnly) q = q.eq('is_active', true)
      const { data, error } = await q
      if (error) throw error
      return (data || []) as CertificateTemplate[]
    },
    60_000,
    forceRefresh
  )
}

export function getCachedSignatories(activeOnly = false, forceRefresh = false): Promise<Signatory[]> {
  const key = activeOnly ? 'signatories:active' : 'signatories:all'
  return cachedQuery(
    key,
    async () => {
      let q = supabase
        .from('signatories')
        .select('*')
        .order('is_default', { ascending: false })
        .order('is_active', { ascending: false })
        .order('full_name', { ascending: true })
      if (activeOnly) q = q.eq('is_active', true)
      const { data, error } = await q
      if (error) throw error
      return (data || []) as Signatory[]
    },
    60_000,
    forceRefresh
  )
}
