import type { IncomingMessage, ServerResponse } from 'node:http'

interface Res extends ServerResponse {
  status: (code: number) => Res
  json: (body: unknown) => void
}

const FALLBACK_BRANDING = {
  institution_name: 'Kenya School of Government',
  campus_name: 'Embu Campus',
  department_name: 'ICT Department',
  institution_logo_url: null,
  qr_verification_enabled: true,
}

export default async function handler(req: IncomingMessage, res: Res) {
  if (req.method !== 'GET') {
    res.setHeader('Allow', 'GET')
    return res.status(405).json({ error: 'Method Not Allowed' })
  }

  res.setHeader('X-Content-Type-Options', 'nosniff')
  res.setHeader('X-Frame-Options', 'DENY')

  const supabaseUrl = (process.env.VITE_SUPABASE_URL || process.env.SUPABASE_URL || '').trim()
  const supabaseKey = (
    process.env.VITE_SUPABASE_PUBLISHABLE_KEY ||
    process.env.SUPABASE_PUBLISHABLE_KEY ||
    process.env.VITE_SUPABASE_ANON_KEY ||
    ''
  ).trim()

  if (!supabaseUrl || !supabaseKey) {
    res.setHeader('Cache-Control', 'public, max-age=60, s-maxage=300')
    return res.status(200).json(FALLBACK_BRANDING)
  }

  try {
    const controller = new AbortController()
    const timeout = setTimeout(() => controller.abort(), 5000)

    const upstream = await fetch(`${supabaseUrl}/rest/v1/rpc/get_public_branding`, {
      method: 'POST',
      headers: {
        apikey: supabaseKey,
        Authorization: `Bearer ${supabaseKey}`,
        'Content-Type': 'application/json',
      },
      body: '{}',
      signal: controller.signal,
    }).finally(() => clearTimeout(timeout))

    if (!upstream.ok) {
      res.setHeader('Cache-Control', 'public, max-age=30, s-maxage=60')
      return res.status(200).json(FALLBACK_BRANDING)
    }

    const payload = await upstream.json()
    // Cached globally at Vercel Edge CDN for 1 hour (with 24h stale-while-revalidate)
    res.setHeader('Cache-Control', 'public, max-age=300, s-maxage=3600, stale-while-revalidate=86400')
    res.setHeader('Vercel-CDN-Cache-Control', 'public, s-maxage=3600, stale-while-revalidate=86400')
    res.setHeader('Vercel-Cache-Tag', 'public-branding')
    return res.status(200).json(payload || FALLBACK_BRANDING)
  } catch {
    res.setHeader('Cache-Control', 'public, max-age=30, s-maxage=60')
    return res.status(200).json(FALLBACK_BRANDING)
  }
}
