import { supabase, buildVerificationUrl } from './supabase'
import { formatDisplayDate, logActivity } from './utils'
import { generateCertificatePdfBytes } from './pdfGenerator'
import { uploadCertificatePdf } from './storage'
import type {
  CertificatePlaceholderData,
  CertificateRecord,
  CertificateTemplate,
  Profile,
  Signatory,
  SystemSettings,
} from '@/types'

export interface IssueCertificateInput {
  recipientName: string
  recipientEmail?: string | null
  recipientPhone?: string | null
  recipientIdNumber?: string | null
  recipientOrganization?: string | null
  courseName: string
  certificateTitle: string
  trainingStartDate: string
  trainingEndDate: string
  issueDate: string
  template: CertificateTemplate
  signatory: Signatory
  settings: SystemSettings | null
  profile: Profile
  batchId?: string | null
  reissuedFromId?: string | null
  reservedCertificateNumber?: string
  imageBytesCache?: Map<string, { bytes: Uint8Array; format: 'png' | 'jpg' } | null>
  skipUsageIncrement?: boolean
  skipActivityLog?: boolean
}

export interface IssueCertificateOutput {
  certificate: CertificateRecord
  pdfBytes: Uint8Array
}

export async function reserveCertificateNumbers(count: number): Promise<string[]> {
  const { data, error } = await supabase.rpc('reserve_certificate_numbers', { p_count: count })
  if (error) {
    throw new Error(`Certificate numbering error: ${error.message}`)
  }
  const numbers = (data || []) as string[]
  if (numbers.length < count) {
    throw new Error('Could not reserve enough unique certificate numbers.')
  }
  return numbers
}

export async function issueCertificate(
  input: IssueCertificateInput
): Promise<IssueCertificateOutput> {
  const {
    recipientName,
    recipientEmail,
    recipientPhone,
    recipientIdNumber,
    recipientOrganization,
    courseName,
    certificateTitle,
    trainingStartDate,
    trainingEndDate,
    issueDate,
    template,
    signatory,
    settings,
    profile,
    batchId = null,
    reissuedFromId = null,
    reservedCertificateNumber,
    imageBytesCache,
    skipUsageIncrement = false,
    skipActivityLog = false,
  } = input

  const institutionName = settings?.institution_name || 'Kenya School of Government'
  const campusName = settings?.campus_name || 'Embu Campus'
  const departmentName = settings?.department_name || 'ICT Department'

  // 1. Reserve unique atomic certificate number if not pre-reserved for a batch
  const certificateNumber =
    reservedCertificateNumber || (await reserveCertificateNumbers(1))[0]

  // 2. Build verification URL & placeholder payload
  const verificationUrl = buildVerificationUrl(certificateNumber, settings?.verification_base_url)

  const placeholderData: CertificatePlaceholderData = {
    recipient_name: recipientName.trim(),
    course_name: courseName.trim(),
    certificate_title: certificateTitle.trim(),
    training_start_date: formatDisplayDate(trainingStartDate),
    training_end_date: formatDisplayDate(trainingEndDate),
    issue_date: formatDisplayDate(issueDate),
    certificate_number: certificateNumber,
    signatory_name: signatory.full_name,
    signatory_designation: signatory.designation,
    institution_name: institutionName,
  }

  // 3. Render high-quality vector PDF bytes with QR code
  const pdfBytes = await generateCertificatePdfBytes({
    template,
    data: placeholderData,
    verificationUrl,
    institutionLogoUrl: settings?.institution_logo_url,
    signatureUrl: signatory.signature_url,
    qrEnabled: settings?.qr_verification_enabled ?? true,
    imageBytesCache,
  })

  // 4. Upload PDF to Supabase Storage private 'certificates' bucket
  const storagePath = await uploadCertificatePdf(certificateNumber, pdfBytes, 'generated')

  // 5. Upsert/create recipient record
  let recipientId: string | null = null
  const normalizedName = recipientName.trim().replace(/\s+/g, ' ').toLowerCase()
  const { data: existingRecipient } = await supabase
    .from('certificate_recipients')
    .select('id')
    .eq('normalized_name', normalizedName)
    .limit(1)
    .maybeSingle()

  if (existingRecipient?.id) {
    recipientId = existingRecipient.id
  } else {
    const { data: newRecipient, error: recErr } = await supabase
      .from('certificate_recipients')
      .insert({
        full_name: recipientName.trim(),
        email: recipientEmail?.trim() || null,
        phone: recipientPhone?.trim() || null,
        id_number: recipientIdNumber?.trim() || null,
        organization: recipientOrganization?.trim() || null,
        created_by: profile.id,
      })
      .select('id')
      .single()

    if (!recErr && newRecipient) {
      recipientId = newRecipient.id
    }
  }

  // 6. Save immutable certificate record in PostgreSQL
  const templateSnapshot: Partial<CertificateTemplate> = {
    id: template.id,
    name: template.name,
    orientation: template.orientation,
    page_size: template.page_size,
    width_pt: template.width_pt,
    height_pt: template.height_pt,
    background_color: template.background_color,
    background_image_url: template.background_image_url,
    border_style: template.border_style,
    primary_color: template.primary_color,
    secondary_color: template.secondary_color,
    accent_color: template.accent_color,
    design_config: template.design_config,
  }

  const { data: certRow, error: certErr } = await supabase
    .from('certificates')
    .insert({
      certificate_number: certificateNumber,
      recipient_id: recipientId,
      recipient_name: recipientName.trim(),
      course_name: courseName.trim(),
      certificate_title: certificateTitle.trim(),
      training_start_date: trainingStartDate,
      training_end_date: trainingEndDate,
      issue_date: issueDate,
      institution_name: institutionName,
      campus_name: campusName,
      department_name: departmentName,
      template_id: template.id,
      template_name: template.name,
      template_snapshot: templateSnapshot,
      signatory_id: signatory.id,
      signatory_name: signatory.full_name,
      signatory_designation: signatory.designation,
      batch_id: batchId,
      pdf_storage_path: storagePath,
      qr_code_url: verificationUrl,
      status: 'active',
      reissued_from_id: reissuedFromId,
      generated_by: profile.id,
    })
    .select('*')
    .single()

  if (certErr || !certRow) {
    // Clean up orphaned PDF from storage if DB insert failed (e.g. duplicate constraint)
    await supabase.storage.from('certificates').remove([storagePath]).catch(() => {})
    if (certErr?.code === '23505') {
      throw new Error(
        `An active certificate already exists for "${recipientName.trim()}" in "${courseName.trim()}" for these training dates.`
      )
    }
    throw new Error(certErr?.message || 'Failed to save certificate record.')
  }

  // 7. Increment template usage count & write activity log
  if (!skipUsageIncrement) {
    void supabase.rpc('increment_template_usage', {
      p_template_id: template.id,
      p_delta: 1,
    })
  }

  if (!skipActivityLog) {
    void logActivity({
      profile,
      action: reissuedFromId ? 'certificate.reissued' : 'certificate.created',
      entityType: 'certificate',
      entityId: certRow.id,
      description: reissuedFromId
        ? `Reissued certificate ${certificateNumber} for ${recipientName.trim()} (${courseName.trim()})`
        : `Generated certificate ${certificateNumber} for ${recipientName.trim()} (${courseName.trim()})`,
      metadata: {
        certificate_number: certificateNumber,
        recipient_name: recipientName.trim(),
        course_name: courseName.trim(),
        template_id: template.id,
      },
    })
  }

  return {
    certificate: certRow as CertificateRecord,
    pdfBytes,
  }
}
