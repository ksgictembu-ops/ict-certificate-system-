import type { IncomingMessage, ServerResponse } from 'node:http'

interface Res extends ServerResponse {
  status: (code: number) => Res
  json: (body: unknown) => void
}

export default function handler(_req: IncomingMessage, res: Res) {
  res.setHeader('Cache-Control', 'public, max-age=300, s-maxage=3600')
  res.setHeader('X-Content-Type-Options', 'nosniff')
  return res.status(403).json({ error: 'Forbidden' })
}
