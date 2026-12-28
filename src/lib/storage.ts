import { supabase } from './supabase'
import { sanitizeFilename } from './utils'
import { validateImageUploadFile } from './security'

export async function uploadTemplateAsset(
  folder: 'backgrounds' | 'logos' | 'signatures' | 'elements',
  file: File
): Promise<{ path: string; publicUrl: string }> {
  // Enforce strict binary magic-byte inspection + 8MB size cap before touching Supabase Storage
  await validateImageUploadFile(file, 8 * 1024 * 1024)

  const extMap: Record<string, string> = {
    'image/png': 'png',
    'image/jpeg': 'jpg',
    'image/webp': 'webp',
  }
  const ext = extMap[file.type] || 'png'
  const baseName = sanitizeFilename(file.name.replace(/\.[^.]+$/, '')) || folder
  const path = `${folder}/${Date.now()}-${Math.random().toString(36).slice(2, 7)}-${baseName}.${ext}`

  const { error } = await supabase.storage.from('template-assets').upload(path, file, {
    cacheControl: '86400',
    upsert: true,
    contentType: file.type || 'image/png',
  })

  if (error) {
    throw new Error(`Asset upload failed: ${error.message}`)
  }

  const { data } = supabase.storage.from('template-assets').getPublicUrl(path)
  return { path, publicUrl: data.publicUrl }
}

export async function uploadCertificatePdf(
  certificateNumber: string,
  pdfBytes: Uint8Array,
  subFolder = 'generated'
): Promise<string> {
  if (pdfBytes.byteLength < 100 || pdfBytes[0] !== 0x25 || pdfBytes[1] !== 0x50) {
    throw new Error('Generated artifact failed PDF signature validation.')
  }

  const year = new Date().getFullYear()
  const safeName = sanitizeFilename(certificateNumber)
  const path = `${subFolder}/${year}/${safeName}.pdf`
  const copy = new Uint8Array(pdfBytes.byteLength)
  copy.set(pdfBytes)
  const blob = new Blob([copy.buffer], { type: 'application/pdf' })

  const { error } = await supabase.storage.from('certificates').upload(path, blob, {
    cacheControl: '3600',
    upsert: true,
    contentType: 'application/pdf',
  })

  if (error) {
    throw new Error(`Failed to store certificate PDF in Supabase Storage: ${error.message}`)
  }

  return path
}

export async function downloadCertificatePdfBytes(storagePath: string): Promise<Uint8Array> {
  const { data, error } = await supabase.storage.from('certificates').download(storagePath)
  if (error || !data) {
    throw new Error(error?.message || 'Certificate PDF could not be retrieved from storage.')
  }
  const buf = await data.arrayBuffer()
  return new Uint8Array(buf)
}
