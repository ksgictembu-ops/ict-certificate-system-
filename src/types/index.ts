export type UserRole = 'ict_admin' | 'ict_staff'

export type Orientation = 'landscape' | 'portrait'
export type PageSize = 'A4' | 'Letter' | 'Custom'
export type BorderStyle = 'ornate-gold' | 'classic-double' | 'modern-accent' | 'minimal-frame' | 'none'
export type FontFamily = 'Times' | 'Helvetica' | 'Courier'
export type TextAlign = 'left' | 'center' | 'right'
export type TextTransform = 'none' | 'uppercase' | 'capitalize'
export type CertificateStatus = 'active' | 'revoked' | 'reissued'
export type BatchStatus = 'processing' | 'completed' | 'completed_with_errors' | 'failed'
export type BatchItemStatus = 'pending' | 'generated' | 'failed' | 'skipped_duplicate'

export interface Profile {
  id: string
  email: string
  full_name: string
  role: UserRole
  staff_number: string | null
  job_title: string | null
  phone: string | null
  avatar_url: string | null
  is_active: boolean
  last_login_at: string | null
  created_at: string
  updated_at: string
}

export interface Signatory {
  id: string
  full_name: string
  designation: string
  department: string | null
  signature_path: string | null
  signature_url: string | null
  is_active: boolean
  is_default: boolean
  created_by: string | null
  created_at: string
  updated_at: string
}

export type CanvasElementType =
  | 'text'
  | 'logo'
  | 'signature'
  | 'qr'
  | 'divider'
  | 'rect'
  | 'seal'
  | 'image'

export interface CanvasElement {
  id: string
  type: CanvasElementType
  label: string
  x: number
  y: number
  width: number
  height: number
  opacity?: number
  // Text properties
  text?: string
  fontFamily?: FontFamily
  fontSize?: number
  fontWeight?: 'normal' | 'bold'
  fontStyle?: 'normal' | 'italic'
  color?: string
  align?: TextAlign
  letterSpacing?: number
  textTransform?: TextTransform
  lineHeight?: number
  // Shape / Decorative / Seal properties
  fillColor?: string
  borderColor?: string
  borderWidth?: number
  secondaryColor?: string
  // Uploaded custom image URL
  imageUrl?: string
  imagePath?: string
  locked?: boolean
}

export interface TemplateDesignConfig {
  borderMargin: number
  backgroundOpacity?: number
  elements: CanvasElement[]
}

export interface CertificateTemplate {
  id: string
  name: string
  description: string | null
  category: string
  orientation: Orientation
  page_size: PageSize
  width_pt: number
  height_pt: number
  background_color: string
  background_image_path: string | null
  background_image_url: string | null
  border_style: BorderStyle
  primary_color: string
  secondary_color: string
  accent_color: string
  design_config: TemplateDesignConfig
  default_signatory_id: string | null
  is_default: boolean
  is_active: boolean
  is_staff_permitted: boolean
  usage_count: number
  created_by: string | null
  updated_by: string | null
  created_at: string
  updated_at: string
}

export interface CertificateRecipient {
  id: string
  full_name: string
  email: string | null
  phone: string | null
  id_number: string | null
  organization: string | null
  designation: string | null
  created_by: string | null
  created_at: string
  updated_at: string
}

export interface CertificateBatch {
  id: string
  batch_code: string
  source_filename: string
  template_id: string | null
  signatory_id: string | null
  total_records: number
  valid_records: number
  generated_count: number
  failed_count: number
  duplicate_count: number
  status: BatchStatus
  merge_single_pdf: boolean
  merged_pdf_path: string | null
  column_mapping: Record<string, string>
  created_by: string | null
  completed_at: string | null
  created_at: string
  updated_at: string
  creator?: Pick<Profile, 'full_name' | 'email'> | null
  template?: Pick<CertificateTemplate, 'name'> | null
}

export interface CertificateBatchItem {
  id: string
  batch_id: string
  row_number: number
  recipient_name: string
  course_name: string | null
  certificate_title: string | null
  training_start_date: string | null
  training_end_date: string | null
  issue_date: string | null
  raw_data: Record<string, unknown>
  status: BatchItemStatus
  error_message: string | null
  certificate_id: string | null
  created_at: string
}

export interface CertificateRecord {
  id: string
  certificate_number: string
  verification_token: string
  recipient_id: string | null
  recipient_name: string
  course_name: string
  certificate_title: string
  training_start_date: string
  training_end_date: string
  issue_date: string
  institution_name: string
  campus_name: string
  department_name: string
  template_id: string | null
  template_name: string | null
  template_snapshot: Partial<CertificateTemplate> | null
  signatory_id: string | null
  signatory_name: string
  signatory_designation: string
  batch_id: string | null
  pdf_storage_path: string | null
  qr_code_url: string
  status: CertificateStatus
  revoked_at: string | null
  revoked_by: string | null
  revocation_reason: string | null
  reissued_from_id: string | null
  reissue_count: number
  download_count: number
  generated_by: string | null
  created_at: string
  updated_at: string
  generator?: Pick<Profile, 'full_name' | 'email'> | null
}

export interface SystemSettings {
  id: string
  singleton_key: 'default'
  institution_name: string
  campus_name: string
  department_name: string
  institution_logo_path: string | null
  institution_logo_url: string | null
  cert_number_format: string
  cert_number_prefix: string
  cert_sequence_current: number
  cert_sequence_padding: number
  cert_reset_yearly: boolean
  cert_last_reset_year: number
  default_orientation: Orientation
  default_page_size: PageSize
  default_width_pt: number
  default_height_pt: number
  default_template_id: string | null
  default_signatory_id: string | null
  qr_verification_enabled: boolean
  verification_base_url: string | null
  qr_size_px: number
  prevent_duplicate_certificates: boolean
  emergency_lockdown?: boolean
  lockdown_reason?: string | null
  lockdown_activated_at?: string | null
  updated_by: string | null
  created_at: string
  updated_at: string
}

export interface ActivityLog {
  id: string
  user_id: string | null
  user_name: string | null
  user_email: string | null
  user_role: string | null
  action: string
  entity_type: string
  entity_id: string | null
  description: string
  metadata: Record<string, unknown>
  created_at: string
}

export interface PublicVerificationResult {
  found: boolean
  is_valid: boolean
  integrity_verified?: boolean
  integrity_fingerprint?: string
  status?: CertificateStatus | 'tampered'
  certificate_number?: string
  recipient_name?: string
  course_name?: string
  certificate_title?: string
  institution_name?: string
  campus_name?: string
  department_name?: string
  training_start_date?: string
  training_end_date?: string
  issue_date?: string
  revoked_at?: string | null
  revocation_reason?: string | null
}

export interface SecurityEvent {
  id: string
  severity: 'low' | 'medium' | 'high' | 'critical'
  event_type: string
  actor_user_id: string | null
  actor_email: string | null
  target_entity: string | null
  target_id: string | null
  summary: string
  details: Record<string, unknown>
  auto_action_taken: string | null
  resolved: boolean
  resolved_at: string | null
  resolved_by: string | null
  created_at: string
}

export interface SecurityLoginAttempt {
  email_normalized: string
  failed_count: number
  lockout_count: number
  first_failed_at: string | null
  last_failed_at: string | null
  locked_until: string | null
  last_fingerprint: string | null
  updated_at: string
}

export interface PublicBranding {
  institution_name: string
  campus_name: string
  department_name: string
  institution_logo_url: string | null
  qr_verification_enabled: boolean
}

export interface CertificatePlaceholderData {
  recipient_name: string
  course_name: string
  certificate_title: string
  training_start_date: string
  training_end_date: string
  issue_date: string
  certificate_number: string
  signatory_name: string
  signatory_designation: string
  institution_name: string
}

export const SUPPORTED_PLACEHOLDERS: ReadonlyArray<{
  token: string
  key: keyof CertificatePlaceholderData
  label: string
  sample: string
}> = [
  { token: '{{recipient_name}}', key: 'recipient_name', label: 'Recipient Full Name', sample: 'Jane Wanjiku Mwangi' },
  { token: '{{course_name}}', key: 'course_name', label: 'Course / Programme Name', sample: 'Cybersecurity & Enterprise Network Administration' },
  { token: '{{certificate_title}}', key: 'certificate_title', label: 'Certificate Title', sample: 'Certificate of Completion' },
  { token: '{{training_start_date}}', key: 'training_start_date', label: 'Training Start Date', sample: '12 May 2026' },
  { token: '{{training_end_date}}', key: 'training_end_date', label: 'Training End Date', sample: '23 May 2026' },
  { token: '{{issue_date}}', key: 'issue_date', label: 'Certificate Issue Date', sample: '25 May 2026' },
  { token: '{{certificate_number}}', key: 'certificate_number', label: 'Certificate Number', sample: 'KSG-EMB-ICT-2026-00001' },
  { token: '{{signatory_name}}', key: 'signatory_name', label: 'Authorized Signatory Name', sample: 'Dr. Campus Director' },
  { token: '{{signatory_designation}}', key: 'signatory_designation', label: 'Signatory Designation', sample: 'Director, Embu Campus' },
  { token: '{{institution_name}}', key: 'institution_name', label: 'Institution Name', sample: 'Kenya School of Government' },
]

export const PAGE_DIMENSIONS_PT: Record<Exclude<PageSize, 'Custom'>, { portrait: [number, number]; landscape: [number, number] }> = {
  A4: {
    portrait: [595.28, 841.89],
    landscape: [841.89, 595.28],
  },
  Letter: {
    portrait: [612, 792],
    landscape: [792, 612],
  },
}
