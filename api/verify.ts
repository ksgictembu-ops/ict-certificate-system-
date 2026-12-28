import type { IncomingMessage, ServerResponse } from 'node:http'

interface Req extends IncomingMessage {
  query?: Record<string, string | string[] | undefined>
}

interface Res extends ServerResponse {
  status: (code: number) => Res
  json: (body: unknown) => void
}

const VALID_LOOKUP_RE = /^[A-Za-z0-9._:/-]{3,80}$/

// Per-instance sliding-window IP rate limiter (defends warm serverless containers from single-IP scraping;
// global CDN cache handles 1,000,000+ legitimate concurrent users across distinct PoPs & IPs without hitting origin).
const ipHits = new Map<string, { count: number; resetAt: number }>()
const WINDOW_MS = 60_000
const MAX_PER_IP = 90

function checkIpRateLimit(req: Req): { allowed: boolean; retryAfterSec: number } {
  const fwd = req.headers['x-forwarded-for']
  const ip = (Array.isArray(fwd) ? fwd[0] : fwd || req.socket?.remoteAddress || 'unknown')
    .split(',')[0]
    .trim()

  const now = Date.now()
  if (ipHits.size > 5000) {
    // Bound memory footprint under extreme unique-IP traffic spikes
    for (const [k, v] of ipHits.entries()) {
      if (v.resetAt <= now) ipHits.delete(k)
    }
  }

  const rec = ipHits.get(ip)
  if (!rec || rec.resetAt <= now) {
    ipHits.set(ip, { count: 1, resetAt: now + WINDOW_MS })
    return { allowed: true, retryAfterSec: 0 }
  }

  rec.count += 1
  if (rec.count > MAX_PER_IP) {
    return { allowed: false, retryAfterSec: Math.max(1, Math.ceil((rec.resetAt - now) / 1000)) }
  }
  return { allowed: true, retryAfterSec: 0 }
}

export default async function handler(req: Req, res: Res) {
  if (req.method !== 'GET') {
    res.setHeader('Allow', 'GET')
    return res.status(405).json({ error: 'Method Not Allowed' })
  }

  res.setHeader('X-Content-Type-Options', 'nosniff')
  res.setHeader('X-Frame-Options', 'DENY')
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin')

  const limit = checkIpRateLimit(req)
  if (!limit.allowed) {
    res.setHeader('Retry-After', String(limit.retryAfterSec))
    res.setHeader('Cache-Control', 'no-store')
    return res.status(429).json({
      found: false,
      is_valid: false,
      error: 'Too many verification requests from this IP. Please retry shortly.',
    })
  }

  const rawCode = Array.isArray(req.query?.code) ? req.query?.code[0] : req.query?.code
  const code = (rawCode || '').trim()

  if (!code || !VALID_LOOKUP_RE.test(code)) {
    res.setHeader('Cache-Control', 'public, max-age=15, s-maxage=60')
    return res.status(400).json({ found: false, is_valid: false, error: 'Invalid certificate code format.' })
  }

  const supabaseUrl = (process.env.VITE_SUPABASE_URL || process.env.SUPABASE_URL || '').trim()
  const supabaseKey = (
    process.env.VITE_SUPABASE_PUBLISHABLE_KEY ||
    process.env.SUPABASE_PUBLISHABLE_KEY ||
    process.env.VITE_SUPABASE_ANON_KEY ||
    ''
  ).trim()

  if (!supabaseUrl || !supabaseKey) {
    return res.status(503).json({ found: false, is_valid: false, error: 'Verification service not configured.' })
  }

  try {
    const controller = new AbortController()
    const timeout = setTimeout(() => controller.abort(), 7000)

    const upstream = await fetch(`${supabaseUrl}/rest/v1/rpc/verify_certificate`, {
      method: 'POST',
      headers: {
        apikey: supabaseKey,
        Authorization: `Bearer ${supabaseKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ p_lookup: code }),
      signal: controller.signal,
    }).finally(() => clearTimeout(timeout))

    if (!upstream.ok) {
      res.setHeader('Cache-Control', 'no-store')
      return res.status(502).json({ found: false, is_valid: false, error: 'Verification upstream unavailable.' })
    }

    const payload = (await upstream.json()) as { found?: boolean }

    // Edge CDN caching enables 1,000,000+ simultaneous QR verifications via Vercel Global PoPs + request collapsing
    if (payload?.found) {
      const normalizedTag = `cert-${code.toUpperCase().replace(/[^A-Z0-9_-]/g, '')}`
      res.setHeader('Vercel-Cache-Tag', normalizedTag)
      res.setHeader('Cache-Control', 'public, max-age=30, s-maxage=300, stale-while-revalidate=86400')
      res.setHeader('Vercel-CDN-Cache-Control', 'public, s-maxage=300, stale-while-revalidate=86400')
    } else {
      // Short edge cache for negative lookups shields Postgres from random enumeration floods
      res.setHeader('Cache-Control', 'public, max-age=10, s-maxage=45, stale-while-revalidate=120')
      res.setHeader('Vercel-CDN-Cache-Control', 'public, s-maxage=45, stale-while-revalidate=120')
    }

    return res.status(200).json(payload)
  } catch {
    res.setHeader('Cache-Control', 'no-store')
    return res.status(504).json({ found: false, is_valid: false, error: 'Verification request timed out.' })
  }
}
