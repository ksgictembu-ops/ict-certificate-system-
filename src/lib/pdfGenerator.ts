import { PDFDocument, StandardFonts, rgb, type PDFFont, type PDFImage, type PDFPage } from 'pdf-lib'
import QRCode from 'qrcode'
import { applyTextTransform, resolvePlaceholders } from './templatePresets'
import type {
  BorderStyle,
  CanvasElement,
  CertificatePlaceholderData,
  CertificateTemplate,
  FontFamily,
} from '@/types'

export interface RenderCertificatePdfOptions {
  template: Pick<
    CertificateTemplate,
    | 'width_pt'
    | 'height_pt'
    | 'background_color'
    | 'background_image_url'
    | 'border_style'
    | 'primary_color'
    | 'secondary_color'
    | 'accent_color'
    | 'design_config'
  >
  data: CertificatePlaceholderData
  verificationUrl: string
  institutionLogoUrl?: string | null
  signatureUrl?: string | null
  qrEnabled?: boolean
  imageBytesCache?: Map<string, { bytes: Uint8Array; format: 'png' | 'jpg' } | null>
}

function hexToRgb(hex: string | undefined, fallback = '#0F4C2E') {
  const clean = (hex || fallback).replace('#', '').trim()
  const full =
    clean.length === 3
      ? clean
          .split('')
          .map((c) => c + c)
          .join('')
      : clean.padEnd(6, '0').slice(0, 6)
  const num = Number.parseInt(full, 16)
  if (Number.isNaN(num)) {
    return rgb(15 / 255, 76 / 255, 46 / 255)
  }
  const r = ((num >> 16) & 255) / 255
  const g = ((num >> 8) & 255) / 255
  const b = (num & 255) / 255
  return rgb(r, g, b)
}

function sanitizePdfText(input: string): string {
  // Standard PDF WinAnsi fonts cannot encode certain Unicode glyphs like bullet or curly quotes cleanly without normalization
  return input
    .replace(/\u2022/g, '-')
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/[\u201C\u201D]/g, '"')
    .replace(/[\u2013\u2014]/g, '-')
    .replace(/\u00A0/g, ' ')
    .replace(/[^\x20-\x7E\xA0-\xFF\n]/g, '')
}

async function rasterizeImageUrlToPng(url: string): Promise<Uint8Array | null> {
  return new Promise((resolve) => {
    const img = new Image()
    img.crossOrigin = 'anonymous'
    img.onload = () => {
      try {
        const canvas = document.createElement('canvas')
        canvas.width = img.naturalWidth || 512
        canvas.height = img.naturalHeight || 512
        const ctx = canvas.getContext('2d')
        if (!ctx) {
          resolve(null)
          return
        }
        ctx.drawImage(img, 0, 0, canvas.width, canvas.height)
        canvas.toBlob(async (blob) => {
          if (!blob) {
            resolve(null)
            return
          }
          const buf = await blob.arrayBuffer()
          resolve(new Uint8Array(buf))
        }, 'image/png')
      } catch {
        resolve(null)
      }
    }
    img.onerror = () => resolve(null)
    img.src = url
  })
}

async function fetchImageForPdf(
  url: string | null | undefined,
  cache?: Map<string, { bytes: Uint8Array; format: 'png' | 'jpg' } | null>
): Promise<{ bytes: Uint8Array; format: 'png' | 'jpg' } | null> {
  if (!url) return null
  if (cache && cache.has(url)) {
    return cache.get(url) ?? null
  }

  try {
    let result: { bytes: Uint8Array; format: 'png' | 'jpg' } | null = null

    if (url.startsWith('data:image/')) {
      const res = await fetch(url)
      const buf = new Uint8Array(await res.arrayBuffer())
      if (url.startsWith('data:image/jpeg') || url.startsWith('data:image/jpg')) {
        result = { bytes: buf, format: 'jpg' }
      } else if (url.startsWith('data:image/png')) {
        result = { bytes: buf, format: 'png' }
      } else {
        const png = await rasterizeImageUrlToPng(url)
        result = png ? { bytes: png, format: 'png' } : null
      }
    } else {
      const res = await fetch(url, { mode: 'cors' })
      if (res.ok) {
        const contentType = (res.headers.get('content-type') || '').toLowerCase()
        const buf = new Uint8Array(await res.arrayBuffer())
        // Detect magic bytes
        const isPng = buf.length > 4 && buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47
        const isJpg = buf.length > 3 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff
        if (isPng || contentType.includes('png')) {
          result = { bytes: buf, format: 'png' }
        } else if (isJpg || contentType.includes('jpeg') || contentType.includes('jpg')) {
          result = { bytes: buf, format: 'jpg' }
        } else {
          // Convert webp / svg / other formats via HTML canvas
          const png = await rasterizeImageUrlToPng(url)
          result = png ? { bytes: png, format: 'png' } : null
        }
      }
    }

    if (cache) cache.set(url, result)
    return result
  } catch (err) {
    console.warn('Could not fetch image for PDF embedding:', url, err)
    if (cache) cache.set(url, null)
    return null
  }
}

async function embedImageSafe(
  pdfDoc: PDFDocument,
  imgData: { bytes: Uint8Array; format: 'png' | 'jpg' } | null
): Promise<PDFImage | null> {
  if (!imgData) return null
  try {
    return imgData.format === 'jpg'
      ? await pdfDoc.embedJpg(imgData.bytes)
      : await pdfDoc.embedPng(imgData.bytes)
  } catch {
    try {
      return imgData.format === 'jpg'
        ? await pdfDoc.embedPng(imgData.bytes)
        : await pdfDoc.embedJpg(imgData.bytes)
    } catch {
      return null
    }
  }
}

function drawBorder(
  page: PDFPage,
  width: number,
  height: number,
  borderStyle: BorderStyle,
  margin: number,
  primaryHex: string,
  secondaryHex: string,
  accentHex: string
) {
  if (borderStyle === 'none') return
  const primary = hexToRgb(primaryHex, '#0F4C2E')
  const secondary = hexToRgb(secondaryHex, '#2E8B5D')
  const accent = hexToRgb(accentHex, '#C59B27')

  const m = Math.max(10, Math.min(60, margin || 24))

  if (borderStyle === 'minimal-frame') {
    page.drawRectangle({
      x: m,
      y: m,
      width: width - m * 2,
      height: height - m * 2,
      borderColor: primary,
      borderWidth: 1.5,
    })
    return
  }

  if (borderStyle === 'classic-double') {
    page.drawRectangle({
      x: m,
      y: m,
      width: width - m * 2,
      height: height - m * 2,
      borderColor: primary,
      borderWidth: 3.5,
    })
    page.drawRectangle({
      x: m + 7,
      y: m + 7,
      width: width - (m + 7) * 2,
      height: height - (m + 7) * 2,
      borderColor: accent,
      borderWidth: 1.25,
    })
    return
  }

  if (borderStyle === 'modern-accent') {
    page.drawRectangle({
      x: m,
      y: m,
      width: width - m * 2,
      height: height - m * 2,
      borderColor: primary,
      borderWidth: 1.5,
    })
    // Top & bottom subtle gold trim lines
    page.drawRectangle({
      x: m,
      y: height - m - 4,
      width: width - m * 2,
      height: 4,
      color: primary,
    })
    page.drawRectangle({
      x: m,
      y: m,
      width: width - m * 2,
      height: 4,
      color: accent,
    })
    return
  }

  // ornate-gold (KSG Prestige triple frame + gold corner ornaments)
  page.drawRectangle({
    x: m,
    y: m,
    width: width - m * 2,
    height: height - m * 2,
    borderColor: primary,
    borderWidth: 4,
  })
  page.drawRectangle({
    x: m + 7,
    y: m + 7,
    width: width - (m + 7) * 2,
    height: height - (m + 7) * 2,
    borderColor: accent,
    borderWidth: 1.6,
  })
  page.drawRectangle({
    x: m + 12,
    y: m + 12,
    width: width - (m + 12) * 2,
    height: height - (m + 12) * 2,
    borderColor: secondary,
    borderWidth: 0.6,
  })

  // Corner L-brackets & gold square medallions
  const cOff = m + 12
  const cSize = 18
  const corners = [
    { x: cOff, y: cOff, dx: 1, dy: 1 },
    { x: width - cOff, y: cOff, dx: -1, dy: 1 },
    { x: cOff, y: height - cOff, dx: 1, dy: -1 },
    { x: width - cOff, y: height - cOff, dx: -1, dy: -1 },
  ]
  for (const c of corners) {
    page.drawLine({
      start: { x: c.x, y: c.y + c.dy * cSize },
      end: { x: c.x + c.dx * cSize, y: c.y + c.dy * cSize },
      thickness: 1.5,
      color: accent,
    })
    page.drawLine({
      start: { x: c.x + c.dx * cSize, y: c.y },
      end: { x: c.x + c.dx * cSize, y: c.y + c.dy * cSize },
      thickness: 1.5,
      color: accent,
    })
    page.drawRectangle({
      x: c.dx > 0 ? c.x + 3 : c.x - 11,
      y: c.dy > 0 ? c.y + 3 : c.y - 11,
      width: 8,
      height: 8,
      color: accent,
    })
  }
}

function drawVectorCrest(page: PDFPage, x: number, yTop: number, w: number, h: number, pageH: number) {
  const size = Math.min(w, h)
  const cx = x + w / 2
  const cy = pageH - (yTop + h / 2)
  const r = size / 2

  page.drawCircle({ x: cx, y: cy, size: r, color: hexToRgb('#0F4C2E'), borderColor: hexToRgb('#C59B27'), borderWidth: 2 })
  page.drawCircle({ x: cx, y: cy, size: r * 0.8, borderColor: hexToRgb('#EED78E'), borderWidth: 0.9 })
  page.drawCircle({ x: cx, y: cy, size: r * 0.45, color: hexToRgb('#165939'), borderColor: hexToRgb('#C59B27'), borderWidth: 1.2 })
  page.drawCircle({ x: cx, y: cy + r * 0.14, size: r * 0.12, color: hexToRgb('#D4A62F') })
}

function drawVectorSeal(
  page: PDFPage,
  el: CanvasElement,
  pageH: number,
  boldFont: PDFFont
) {
  const size = Math.min(el.width, el.height)
  const cx = el.x + el.width / 2
  const cy = pageH - (el.y + el.height / 2)
  const r = size / 2
  const gold = hexToRgb(el.color || '#C59B27')
  const secondary = hexToRgb(el.secondaryColor || '#0F4C2E')
  const opacity = el.opacity ?? 1

  // Outer notched seal rings
  page.drawCircle({ x: cx, y: cy, size: r, borderColor: gold, borderWidth: 2.2, opacity })
  page.drawCircle({ x: cx, y: cy, size: r * 0.86, color: gold, opacity: opacity * 0.14 })
  page.drawCircle({ x: cx, y: cy, size: r * 0.84, borderColor: gold, borderWidth: 1, opacity })
  page.drawCircle({ x: cx, y: cy, size: r * 0.68, borderColor: secondary, borderWidth: 1.2, opacity })

  // Small decorative dots around the seal perimeter
  const dots = 16
  for (let i = 0; i < dots; i++) {
    const angle = (i / dots) * Math.PI * 2
    const dx = cx + Math.cos(angle) * (r * 0.92)
    const dy = cy + Math.sin(angle) * (r * 0.92)
    page.drawCircle({ x: dx, y: dy, size: 1.3, color: gold, opacity })
  }

  const label = sanitizePdfText((el.text || 'KSG EMBU').toUpperCase())
  const words = label.split(/\s+/).slice(0, 2)
  const fontSize = Math.max(6.5, Math.min(10, size * 0.115))

  if (words.length === 2) {
    const w1 = boldFont.widthOfTextAtSize(words[0], fontSize)
    const w2 = boldFont.widthOfTextAtSize(words[1], fontSize)
    page.drawText(words[0], {
      x: cx - w1 / 2,
      y: cy + 2,
      size: fontSize,
      font: boldFont,
      color: secondary,
      opacity,
    })
    page.drawText(words[1], {
      x: cx - w2 / 2,
      y: cy - fontSize - 1,
      size: fontSize,
      font: boldFont,
      color: secondary,
      opacity,
    })
  } else if (words.length === 1) {
    const w1 = boldFont.widthOfTextAtSize(words[0], fontSize)
    page.drawText(words[0], {
      x: cx - w1 / 2,
      y: cy - fontSize / 3,
      size: fontSize,
      font: boldFont,
      color: secondary,
      opacity,
    })
  }
}

function measureTrackedWidth(text: string, font: PDFFont, fontSize: number, letterSpacing: number): number {
  const base = font.widthOfTextAtSize(text, fontSize)
  if (!letterSpacing || text.length <= 1) return base
  return base + letterSpacing * (text.length - 1)
}

function drawTrackedLine(
  page: PDFPage,
  text: string,
  x: number,
  y: number,
  font: PDFFont,
  fontSize: number,
  color: ReturnType<typeof rgb>,
  letterSpacing: number,
  opacity: number
) {
  if (!letterSpacing || Math.abs(letterSpacing) < 0.05) {
    page.drawText(text, { x, y, size: fontSize, font, color, opacity })
    return
  }
  let cursorX = x
  for (const ch of text) {
    page.drawText(ch, { x: cursorX, y, size: fontSize, font, color, opacity })
    cursorX += font.widthOfTextAtSize(ch, fontSize) + letterSpacing
  }
}

function wrapTextToLines(
  text: string,
  maxWidth: number,
  font: PDFFont,
  fontSize: number,
  letterSpacing: number
): string[] {
  const paragraphs = text.split('\n')
  const lines: string[] = []

  for (const para of paragraphs) {
    const words = para.split(/\s+/).filter(Boolean)
    if (words.length === 0) {
      lines.push('')
      continue
    }
    let current = words[0]
    for (let i = 1; i < words.length; i++) {
      const candidate = `${current} ${words[i]}`
      if (measureTrackedWidth(candidate, font, fontSize, letterSpacing) <= maxWidth) {
        current = candidate
      } else {
        lines.push(current)
        current = words[i]
      }
    }
    lines.push(current)
  }

  return lines
}

async function resolveFontMap(pdfDoc: PDFDocument) {
  const [
    timesReg,
    timesBold,
    timesItalic,
    timesBoldItalic,
    helvReg,
    helvBold,
    helvItalic,
    helvBoldItalic,
    courReg,
    courBold,
    courItalic,
    courBoldItalic,
  ] = await Promise.all([
    pdfDoc.embedFont(StandardFonts.TimesRoman),
    pdfDoc.embedFont(StandardFonts.TimesRomanBold),
    pdfDoc.embedFont(StandardFonts.TimesRomanItalic),
    pdfDoc.embedFont(StandardFonts.TimesRomanBoldItalic),
    pdfDoc.embedFont(StandardFonts.Helvetica),
    pdfDoc.embedFont(StandardFonts.HelveticaBold),
    pdfDoc.embedFont(StandardFonts.HelveticaOblique),
    pdfDoc.embedFont(StandardFonts.HelveticaBoldOblique),
    pdfDoc.embedFont(StandardFonts.Courier),
    pdfDoc.embedFont(StandardFonts.CourierBold),
    pdfDoc.embedFont(StandardFonts.CourierOblique),
    pdfDoc.embedFont(StandardFonts.CourierBoldOblique),
  ])

  return (family: FontFamily = 'Times', weight: 'normal' | 'bold' = 'normal', style: 'normal' | 'italic' = 'normal') => {
    const isBold = weight === 'bold'
    const isItalic = style === 'italic'
    if (family === 'Helvetica') {
      if (isBold && isItalic) return helvBoldItalic
      if (isBold) return helvBold
      if (isItalic) return helvItalic
      return helvReg
    }
    if (family === 'Courier') {
      if (isBold && isItalic) return courBoldItalic
      if (isBold) return courBold
      if (isItalic) return courItalic
      return courReg
    }
    if (isBold && isItalic) return timesBoldItalic
    if (isBold) return timesBold
    if (isItalic) return timesItalic
    return timesReg
  }
}

export async function generateCertificatePdfBytes(
  options: RenderCertificatePdfOptions
): Promise<Uint8Array> {
  const {
    template,
    data,
    verificationUrl,
    institutionLogoUrl,
    signatureUrl,
    qrEnabled = true,
    imageBytesCache,
  } = options

  const pdfDoc = await PDFDocument.create()
  pdfDoc.setTitle(`${data.certificate_title} - ${data.recipient_name}`)
  pdfDoc.setAuthor(`${data.institution_name} - Embu Campus ICT Department`)
  pdfDoc.setSubject(`Certificate ${data.certificate_number} - ${data.course_name}`)
  pdfDoc.setCreator('KSG Embu Campus ICT Certificate Generation System')

  const width = Number(template.width_pt) || 841.89
  const height = Number(template.height_pt) || 595.28
  const page = pdfDoc.addPage([width, height])

  const getFont = await resolveFontMap(pdfDoc)

  // 1. Background Color
  page.drawRectangle({
    x: 0,
    y: 0,
    width,
    height,
    color: hexToRgb(template.background_color, '#FDFBF5'),
  })

  // 2. Uploaded Background Image
  if (template.background_image_url) {
    const bgData = await fetchImageForPdf(template.background_image_url, imageBytesCache)
    const bgImg = await embedImageSafe(pdfDoc, bgData)
    if (bgImg) {
      page.drawImage(bgImg, {
        x: 0,
        y: 0,
        width,
        height,
        opacity: template.design_config?.backgroundOpacity ?? 1,
      })
    }
  }

  // 3. Institutional Border
  drawBorder(
    page,
    width,
    height,
    template.border_style || 'ornate-gold',
    template.design_config?.borderMargin ?? 26,
    template.primary_color || '#0F4C2E',
    template.secondary_color || '#2E8B5D',
    template.accent_color || '#C59B27'
  )

  // Pre-fetch shared assets once per document
  const [logoData, sigData, qrDataUrl] = await Promise.all([
    fetchImageForPdf(institutionLogoUrl, imageBytesCache),
    fetchImageForPdf(signatureUrl, imageBytesCache),
    qrEnabled && verificationUrl
      ? QRCode.toDataURL(verificationUrl, {
          width: 320,
          margin: 1,
          errorCorrectionLevel: 'M',
          color: { dark: '#0B3A22', light: '#FFFFFF' },
        })
      : Promise.resolve(null),
  ])

  const [logoImg, sigImg, qrImg] = await Promise.all([
    embedImageSafe(pdfDoc, logoData),
    embedImageSafe(pdfDoc, sigData),
    qrDataUrl
      ? fetchImageForPdf(qrDataUrl).then((d) => embedImageSafe(pdfDoc, d))
      : Promise.resolve(null),
  ])

  // 4. Render Canvas Elements in exact layer order
  const elements = template.design_config?.elements || []

  for (const el of elements) {
    const opacity = el.opacity ?? 1

    if (el.type === 'rect') {
      const pdfY = height - el.y - el.height
      page.drawRectangle({
        x: el.x,
        y: pdfY,
        width: el.width,
        height: el.height,
        color: el.fillColor ? hexToRgb(el.fillColor) : undefined,
        borderColor: el.borderWidth && el.borderWidth > 0 ? hexToRgb(el.borderColor || '#C59B27') : undefined,
        borderWidth: el.borderWidth || 0,
        opacity,
      })
      continue
    }

    if (el.type === 'divider') {
      const pdfY = height - el.y - el.height
      page.drawRectangle({
        x: el.x,
        y: pdfY,
        width: el.width,
        height: Math.max(0.75, el.height),
        color: hexToRgb(el.color || '#C59B27'),
        opacity,
      })
      continue
    }

    if (el.type === 'seal') {
      drawVectorSeal(page, el, height, getFont('Helvetica', 'bold', 'normal'))
      continue
    }

    if (el.type === 'logo') {
      if (logoImg) {
        const scale = Math.min(el.width / logoImg.width, el.height / logoImg.height)
        const drawW = logoImg.width * scale
        const drawH = logoImg.height * scale
        const drawX = el.x + (el.width - drawW) / 2
        const drawY = height - (el.y + el.height) + (el.height - drawH) / 2
        page.drawImage(logoImg, { x: drawX, y: drawY, width: drawW, height: drawH, opacity })
      } else {
        drawVectorCrest(page, el.x, el.y, el.width, el.height, height)
      }
      continue
    }

    if (el.type === 'signature') {
      if (sigImg) {
        const scale = Math.min(el.width / sigImg.width, el.height / sigImg.height)
        const drawW = sigImg.width * scale
        const drawH = sigImg.height * scale
        const drawX = el.x + (el.width - drawW) / 2
        const drawY = height - (el.y + el.height) + (el.height - drawH) / 2
        page.drawImage(sigImg, { x: drawX, y: drawY, width: drawW, height: drawH, opacity })
      }
      continue
    }

    if (el.type === 'image' && el.imageUrl) {
      const customData = await fetchImageForPdf(el.imageUrl, imageBytesCache)
      const customImg = await embedImageSafe(pdfDoc, customData)
      if (customImg) {
        const scale = Math.min(el.width / customImg.width, el.height / customImg.height)
        const drawW = customImg.width * scale
        const drawH = customImg.height * scale
        const drawX = el.x + (el.width - drawW) / 2
        const drawY = height - (el.y + el.height) + (el.height - drawH) / 2
        page.drawImage(customImg, { x: drawX, y: drawY, width: drawW, height: drawH, opacity })
      }
      continue
    }

    if (el.type === 'qr') {
      if (qrEnabled && qrImg) {
        const size = Math.min(el.width, el.height)
        const drawX = el.x + (el.width - size) / 2
        const drawY = height - (el.y + el.height) + (el.height - size) / 2
        // Subtle white frame with gold border for crisp scannability over any background
        page.drawRectangle({
          x: drawX - 3,
          y: drawY - 3,
          width: size + 6,
          height: size + 6,
          color: rgb(1, 1, 1),
          borderColor: hexToRgb('#C59B27'),
          borderWidth: 0.75,
          opacity,
        })
        page.drawImage(qrImg, { x: drawX, y: drawY, width: size, height: size, opacity })
      }
      continue
    }

    if (el.type === 'text') {
      const rawResolved = resolvePlaceholders(el.text, data)
      const transformed = applyTextTransform(rawResolved, el.textTransform)
      const safeText = sanitizePdfText(transformed)
      if (!safeText.trim()) continue

      const font = getFont(el.fontFamily || 'Times', el.fontWeight || 'normal', el.fontStyle || 'normal')
      const fontSize = el.fontSize || 14
      const lineHeight = fontSize * (el.lineHeight || 1.25)
      const letterSpacing = el.letterSpacing || 0
      const color = hexToRgb(el.color || '#0F4C2E')

      const lines = wrapTextToLines(safeText, Math.max(20, el.width), font, fontSize, letterSpacing)

      lines.forEach((line, idx) => {
        if (!line) return
        const lineW = measureTrackedWidth(line, font, fontSize, letterSpacing)
        let drawX = el.x
        if (el.align === 'center') {
          drawX = el.x + (el.width - lineW) / 2
        } else if (el.align === 'right') {
          drawX = el.x + el.width - lineW
        }
        // Baseline positioned cleanly inside top-left box matching HTML line rendering
        const baselineTopOffset = fontSize * 0.85 + idx * lineHeight
        const drawY = height - (el.y + baselineTopOffset)

        drawTrackedLine(page, line, drawX, drawY, font, fontSize, color, letterSpacing, opacity)
      })
    }
  }

  return await pdfDoc.save()
}

export async function mergePdfDocuments(pdfByteArrays: Uint8Array[]): Promise<Uint8Array> {
  const merged = await PDFDocument.create()
  for (const bytes of pdfByteArrays) {
    const src = await PDFDocument.load(bytes)
    const copied = await merged.copyPages(src, src.getPageIndices())
    copied.forEach((p) => merged.addPage(p))
  }
  return await merged.save()
}

export function triggerBlobDownload(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = url
  link.download = filename
  document.body.appendChild(link)
  link.click()
  document.body.removeChild(link)
  window.setTimeout(() => URL.revokeObjectURL(url), 4000)
}

export function printPdfBytes(bytes: Uint8Array): void {
  const copy = new Uint8Array(bytes.byteLength)
  copy.set(bytes)
  const blob = new Blob([copy.buffer], { type: 'application/pdf' })
  const url = URL.createObjectURL(blob)
  const iframe = document.createElement('iframe')
  iframe.style.position = 'fixed'
  iframe.style.right = '0'
  iframe.style.bottom = '0'
  iframe.style.width = '0'
  iframe.style.height = '0'
  iframe.style.border = '0'
  iframe.src = url
  document.body.appendChild(iframe)
  iframe.onload = () => {
    try {
      iframe.contentWindow?.focus()
      iframe.contentWindow?.print()
    } catch {
      window.open(url, '_blank', 'noopener,noreferrer')
    }
    window.setTimeout(() => {
      document.body.removeChild(iframe)
      URL.revokeObjectURL(url)
    }, 60_000)
  }
}
