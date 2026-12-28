// Security utilities: input sanitization, CSV/Excel formula injection neutralization,
// and binary magic-byte upload validation.

const FORMULA_PREFIX_RE = /^[\s]*[=+\-@\t\r]/

/**
 * Neutralizes spreadsheet formula injection (CSV/Excel DDE / macro attacks)
 * so malicious strings like "=CMD|' /C calc'!A0" cannot execute when exported to Excel.
 */
export function sanitizeSpreadsheetCell(value: unknown): string {
  if (value === null || value === undefined) return ''
  const str = String(value).replace(/\0/g, '').trim()
  if (!str) return ''
  if (FORMULA_PREFIX_RE.test(str)) {
    return `'${str}`
  }
  return str
}

/**
 * Strips leading formula-triggering characters and control bytes from imported recipient text
 * so malicious uploaded spreadsheets cannot inject control characters or formulas.
 */
export function sanitizeImportedText(value: unknown, maxLen = 200): string {
  if (value === null || value === undefined) return ''
  let str = String(value)
    .replace(/[\x00-\x08\x0B\x0C\x0E-\x1F\x7F]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
  // Strip dangerous leading Excel formula prefix on imported names/titles
  while (/^[=+@]/.test(str)) {
    str = str.slice(1).trim()
  }
  return str.slice(0, maxLen)
}

export function sanitizeRowsForExcel<T extends Record<string, unknown>>(rows: T[]): Record<string, unknown>[] {
  return rows.map((row) => {
    const clean: Record<string, unknown> = {}
    for (const [k, v] of Object.entries(row)) {
      if (typeof v === 'number' || typeof v === 'boolean') {
        clean[k] = v
      } else {
        clean[k] = sanitizeSpreadsheetCell(v)
      }
    }
    return clean
  })
}

export function isValidCertificateLookup(input: string): boolean {
  return /^[A-Za-z0-9._:/-]{3,80}$/.test(input.trim())
}

/**
 * Verifies uploaded image files by inspecting actual binary magic bytes (not trusting MIME/extension).
 * Blocks disguised HTML, JS, executable, or XSS-bearing SVG scripts.
 */
export async function validateImageUploadFile(
  file: File,
  maxBytes = 8 * 1024 * 1024
): Promise<void> {
  if (!file || file.size === 0) {
    throw new Error('Selected file is empty.')
  }
  if (file.size > maxBytes) {
    throw new Error(`File exceeds maximum allowed size (${Math.round(maxBytes / (1024 * 1024))} MB).`)
  }

  const headerBuf = new Uint8Array(await file.slice(0, 512).arrayBuffer())

  const isPng =
    headerBuf.length >= 8 &&
    headerBuf[0] === 0x89 &&
    headerBuf[1] === 0x50 &&
    headerBuf[2] === 0x4e &&
    headerBuf[3] === 0x47 &&
    headerBuf[4] === 0x0d &&
    headerBuf[5] === 0x0a &&
    headerBuf[6] === 0x1a &&
    headerBuf[7] === 0x0a

  const isJpeg =
    headerBuf.length >= 3 &&
    headerBuf[0] === 0xff &&
    headerBuf[1] === 0xd8 &&
    headerBuf[2] === 0xff

  const isWebp =
    headerBuf.length >= 12 &&
    headerBuf[0] === 0x52 && // R
    headerBuf[1] === 0x49 && // I
    headerBuf[2] === 0x46 && // F
    headerBuf[3] === 0x46 && // F
    headerBuf[8] === 0x57 && // W
    headerBuf[9] === 0x45 && // E
    headerBuf[10] === 0x42 && // B
    headerBuf[11] === 0x50 // P

  if (isPng || isJpeg || isWebp) {
    return
  }

  // Strictly reject SVG with embedded scripts/event handlers (XSS vector) or arbitrary non-image payloads
  throw new Error(
    'Security check failed: only verified PNG, JPEG, or WebP raster images are permitted for upload.'
  )
}

export function getClientFingerprint(): string {
  try {
    const raw = [
      navigator.language || 'en',
      screen.width,
      screen.height,
      Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC',
    ].join('|')
    // Lightweight non-PII deterministic hash for rate-limit correlation
    let hash = 2166136261
    for (let i = 0; i < raw.length; i++) {
      hash ^= raw.charCodeAt(i)
      hash = Math.imul(hash, 16777619)
    }
    return `fp_${(hash >>> 0).toString(16)}`
  } catch {
    return 'fp_unknown'
  }
}
