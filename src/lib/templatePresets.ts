import type {
  BorderStyle,
  CanvasElement,
  CertificatePlaceholderData,
  CertificateTemplate,
  Orientation,
  PageSize,
  TemplateDesignConfig,
} from '@/types'

export const SAMPLE_PLACEHOLDER_DATA: CertificatePlaceholderData = {
  recipient_name: 'Jane Wanjiku Mwangi',
  course_name: 'Cybersecurity & Enterprise Network Administration',
  certificate_title: 'Certificate of Completion',
  training_start_date: '12 May 2026',
  training_end_date: '23 May 2026',
  issue_date: '25 May 2026',
  certificate_number: 'KSG-EMB-ICT-2026-00001',
  signatory_name: 'Dr. Campus Director',
  signatory_designation: 'Director, Embu Campus',
  institution_name: 'Kenya School of Government',
}

export function resolvePlaceholders(
  rawText: string | undefined,
  data: Partial<CertificatePlaceholderData>
): string {
  if (!rawText) return ''
  return rawText.replace(/\{\{\s*([a-z_]+)\s*\}\}/gi, (match, key: string) => {
    const normalized = key.toLowerCase() as keyof CertificatePlaceholderData
    if (normalized in data && data[normalized] !== undefined && data[normalized] !== null) {
      return String(data[normalized])
    }
    return match
  })
}

export function applyTextTransform(
  text: string,
  transform?: 'none' | 'uppercase' | 'capitalize'
): string {
  if (!text) return ''
  if (transform === 'uppercase') return text.toUpperCase()
  if (transform === 'capitalize') {
    return text.replace(/\b\w/g, (ch) => ch.toUpperCase())
  }
  return text
}

export interface TemplatePreset {
  key: string
  label: string
  description: string
  category: string
  orientation: Orientation
  page_size: PageSize
  width_pt: number
  height_pt: number
  background_color: string
  border_style: BorderStyle
  primary_color: string
  secondary_color: string
  accent_color: string
  design_config: TemplateDesignConfig
}

export const TEMPLATE_PRESETS: TemplatePreset[] = [
  {
    key: 'ksg-embu-official-main',
    label: 'KSG Embu Campus Official Main Certificate',
    description:
      'Exact KSG Embu Campus A4 landscape certificate with pure white background, Kenyan-flag Black/Red/Green triple border, Kenya Coat of Arms, KSG bronze logo, crimson italic title, and Director signature line.',
    category: 'ICT Training',
    orientation: 'landscape',
    page_size: 'A4',
    width_pt: 841.89,
    height_pt: 595.28,
    background_color: '#FFFFFF',
    border_style: 'none',
    primary_color: '#186A31',
    secondary_color: '#9E1B24',
    accent_color: '#141414',
    design_config: {
      borderMargin: 24,
      backgroundOpacity: 1,
      elements: [
        { id: 'ksg-frame-outer', type: 'rect', label: 'Outer Black Frame', x: 24, y: 24, width: 794, height: 547, fillColor: '', borderColor: '#141414', borderWidth: 3.2, opacity: 1, locked: true },
        { id: 'ksg-frame-mid', type: 'rect', label: 'Middle Red Frame', x: 31, y: 31, width: 780, height: 533, fillColor: '', borderColor: '#A31E26', borderWidth: 2.2, opacity: 1, locked: true },
        { id: 'ksg-frame-inner', type: 'rect', label: 'Inner Green Frame', x: 38, y: 38, width: 766, height: 519, fillColor: '', borderColor: '#186A31', borderWidth: 2.8, opacity: 1, locked: true },
        { id: 'ksg-coat-of-arms', type: 'image', label: 'Republic of Kenya Coat of Arms', imageUrl: '/assets/kenya-coat-of-arms.png', x: 58, y: 54, width: 118, height: 110, opacity: 1 },
        { id: 'ksg-cert-no', type: 'text', label: 'Certificate Number', text: 'Certificate No: {{certificate_number}}', x: 240, y: 112, width: 362, height: 20, fontFamily: 'Times', fontSize: 11.5, fontWeight: 'normal', fontStyle: 'normal', color: '#111111', align: 'center', letterSpacing: 0.3, textTransform: 'none', lineHeight: 1.2 },
        { id: 'ksg-official-logo', type: 'image', label: 'KSG Official Logo', imageUrl: '/assets/ksg-logo.png', x: 610, y: 62, width: 174, height: 98, opacity: 1 },
        { id: 'ksg-institution', type: 'text', label: 'Institution Name', text: '{{institution_name}}', x: 64, y: 184, width: 714, height: 32, fontFamily: 'Times', fontSize: 23, fontWeight: 'bold', fontStyle: 'normal', color: '#111111', align: 'center', letterSpacing: 1.2, textTransform: 'uppercase', lineHeight: 1.15 },
        { id: 'ksg-campus', type: 'text', label: 'Campus Name', text: 'EMBU CAMPUS', x: 64, y: 218, width: 714, height: 26, fontFamily: 'Times', fontSize: 19, fontWeight: 'bold', fontStyle: 'normal', color: '#111111', align: 'center', letterSpacing: 1.4, textTransform: 'uppercase', lineHeight: 1.15 },
        { id: 'ksg-cert-title', type: 'text', label: 'Certificate Title', text: '{{certificate_title}}', x: 64, y: 262, width: 714, height: 28, fontFamily: 'Times', fontSize: 16.5, fontWeight: 'normal', fontStyle: 'italic', color: '#9E1B24', align: 'center', letterSpacing: 1.9, textTransform: 'uppercase', lineHeight: 1.2 },
        { id: 'ksg-recipient', type: 'text', label: 'Recipient Full Name', text: '{{recipient_name}}', x: 110, y: 314, width: 622, height: 28, fontFamily: 'Times', fontSize: 20.5, fontWeight: 'bold', fontStyle: 'italic', color: '#111111', align: 'center', letterSpacing: 0.3, textTransform: 'none', lineHeight: 1.2 },
        { id: 'ksg-recipient-rule', type: 'divider', label: 'Recipient Underline', x: 206, y: 344, width: 430, height: 1.2, color: '#111111', opacity: 1 },
        { id: 'ksg-award-intro', type: 'text', label: 'Award Statement', text: 'awarded this certificate for', x: 90, y: 354, width: 662, height: 22, fontFamily: 'Times', fontSize: 14.5, fontWeight: 'bold', fontStyle: 'italic', color: '#111111', align: 'center', letterSpacing: 0.2, textTransform: 'none', lineHeight: 1.25 },
        { id: 'ksg-course', type: 'text', label: 'Course / Programme Name', text: '{{course_name}}', x: 76, y: 378, width: 690, height: 28, fontFamily: 'Times', fontSize: 15.5, fontWeight: 'bold', fontStyle: 'italic', color: '#111111', align: 'center', letterSpacing: 0.2, textTransform: 'none', lineHeight: 1.25 },
        { id: 'ksg-dates', type: 'text', label: 'Training Dates', text: 'held from {{training_start_date}} to {{training_end_date}}', x: 90, y: 406, width: 662, height: 22, fontFamily: 'Times', fontSize: 14, fontWeight: 'bold', fontStyle: 'normal', color: '#111111', align: 'center', letterSpacing: 0.2, textTransform: 'none', lineHeight: 1.25 },
        { id: 'ksg-sig-img', type: 'signature', label: 'Authorized Signature', x: 590, y: 454, width: 174, height: 46, opacity: 1 },
        { id: 'ksg-sig-line', type: 'divider', label: 'Director Signature Rule', x: 584, y: 504, width: 186, height: 1.2, color: '#111111', opacity: 1 },
        { id: 'ksg-sig-desig', type: 'text', label: 'Signatory Designation', text: '{{signatory_designation}}', x: 584, y: 512, width: 186, height: 18, fontFamily: 'Times', fontSize: 12.5, fontWeight: 'bold', fontStyle: 'normal', color: '#111111', align: 'center', letterSpacing: 1, textTransform: 'uppercase', lineHeight: 1.2 },
      ],
    },
  },
  {
    key: 'ksg-official-gold',
    label: 'KSG Official Gold & Emerald',
    description: 'Formal A4 landscape design with ornate gold corners, dark-green framing, seal, and QR code.',
    category: 'ICT Training',
    orientation: 'landscape',
    page_size: 'A4',
    width_pt: 841.89,
    height_pt: 595.28,
    background_color: '#FDFBF5',
    border_style: 'ornate-gold',
    primary_color: '#0F4C2E',
    secondary_color: '#2E8B5D',
    accent_color: '#C59B27',
    design_config: {
      borderMargin: 26,
      backgroundOpacity: 1,
      elements: [
        { id: 'el-logo', type: 'logo', label: 'Institutional Logo', x: 386, y: 44, width: 70, height: 70, opacity: 1 },
        { id: 'el-inst', type: 'text', label: 'Institution Name', text: '{{institution_name}}', x: 80, y: 120, width: 682, height: 28, fontFamily: 'Times', fontSize: 18, fontWeight: 'bold', fontStyle: 'normal', color: '#0F4C2E', align: 'center', letterSpacing: 2.2, textTransform: 'uppercase', lineHeight: 1.2 },
        { id: 'el-campus', type: 'text', label: 'Campus Subtitle', text: 'EMBU CAMPUS  •  ICT DEPARTMENT', x: 80, y: 146, width: 682, height: 18, fontFamily: 'Helvetica', fontSize: 9.5, fontWeight: 'bold', fontStyle: 'normal', color: '#835F16', align: 'center', letterSpacing: 2.4, textTransform: 'uppercase', lineHeight: 1.2 },
        { id: 'el-div-top', type: 'divider', label: 'Gold Accent Rule', x: 286, y: 172, width: 270, height: 3, color: '#C59B27', opacity: 1 },
        { id: 'el-title', type: 'text', label: 'Certificate Title', text: '{{certificate_title}}', x: 70, y: 186, width: 702, height: 42, fontFamily: 'Times', fontSize: 31, fontWeight: 'bold', fontStyle: 'normal', color: '#0F4C2E', align: 'center', letterSpacing: 1.4, textTransform: 'uppercase', lineHeight: 1.15 },
        { id: 'el-certify', type: 'text', label: 'Presentation Line', text: 'This is to certify that', x: 120, y: 236, width: 602, height: 22, fontFamily: 'Times', fontSize: 14, fontWeight: 'normal', fontStyle: 'italic', color: '#475569', align: 'center', letterSpacing: 0.4, textTransform: 'none', lineHeight: 1.2 },
        { id: 'el-recipient', type: 'text', label: 'Recipient Name', text: '{{recipient_name}}', x: 70, y: 264, width: 702, height: 44, fontFamily: 'Times', fontSize: 32, fontWeight: 'bold', fontStyle: 'normal', color: '#0B3A22', align: 'center', letterSpacing: 0.6, textTransform: 'none', lineHeight: 1.15 },
        { id: 'el-div-name', type: 'divider', label: 'Recipient Underline', x: 220, y: 312, width: 402, height: 1.5, color: '#C59B27', opacity: 0.85 },
        { id: 'el-body', type: 'text', label: 'Completion Statement', text: 'has successfully completed the ICT training programme in', x: 110, y: 324, width: 622, height: 22, fontFamily: 'Times', fontSize: 13.5, fontWeight: 'normal', fontStyle: 'normal', color: '#334155', align: 'center', letterSpacing: 0.2, textTransform: 'none', lineHeight: 1.3 },
        { id: 'el-course', type: 'text', label: 'Course Name', text: '{{course_name}}', x: 85, y: 350, width: 672, height: 34, fontFamily: 'Helvetica', fontSize: 18, fontWeight: 'bold', fontStyle: 'normal', color: '#0F4C2E', align: 'center', letterSpacing: 0.4, textTransform: 'none', lineHeight: 1.25 },
        { id: 'el-dates', type: 'text', label: 'Training Dates', text: 'Held from {{training_start_date}} to {{training_end_date}}', x: 110, y: 388, width: 622, height: 20, fontFamily: 'Helvetica', fontSize: 11, fontWeight: 'normal', fontStyle: 'normal', color: '#475569', align: 'center', letterSpacing: 0.2, textTransform: 'none', lineHeight: 1.3 },
        { id: 'el-seal', type: 'seal', label: 'Official Gold Seal', x: 379, y: 432, width: 84, height: 84, color: '#C59B27', secondaryColor: '#0F4C2E', text: 'KSG EMBU', opacity: 1 },
        { id: 'el-sig-img', type: 'signature', label: 'Authorized Signature', x: 100, y: 428, width: 170, height: 52, opacity: 1 },
        { id: 'el-sig-line', type: 'divider', label: 'Signature Rule', x: 85, y: 484, width: 200, height: 1.2, color: '#0F4C2E', opacity: 0.9 },
        { id: 'el-sig-name', type: 'text', label: 'Signatory Name', text: '{{signatory_name}}', x: 75, y: 490, width: 220, height: 18, fontFamily: 'Helvetica', fontSize: 11, fontWeight: 'bold', fontStyle: 'normal', color: '#0F172A', align: 'center', letterSpacing: 0.2, textTransform: 'none', lineHeight: 1.2 },
        { id: 'el-sig-desig', type: 'text', label: 'Signatory Designation', text: '{{signatory_designation}}', x: 75, y: 506, width: 220, height: 16, fontFamily: 'Helvetica', fontSize: 9.5, fontWeight: 'normal', fontStyle: 'normal', color: '#475569', align: 'center', letterSpacing: 0.1, textTransform: 'none', lineHeight: 1.2 },
        { id: 'el-qr', type: 'qr', label: 'QR Verification Code', x: 664, y: 424, width: 82, height: 82, opacity: 1 },
        { id: 'el-cert-no', type: 'text', label: 'Certificate Number', text: 'Cert No: {{certificate_number}}', x: 548, y: 510, width: 212, height: 14, fontFamily: 'Courier', fontSize: 8.5, fontWeight: 'bold', fontStyle: 'normal', color: '#334155', align: 'right', letterSpacing: 0.2, textTransform: 'none', lineHeight: 1.2 },
        { id: 'el-issue-date', type: 'text', label: 'Issue Date', text: 'Issued: {{issue_date}}', x: 548, y: 524, width: 212, height: 14, fontFamily: 'Helvetica', fontSize: 8.5, fontWeight: 'normal', fontStyle: 'normal', color: '#64748B', align: 'right', letterSpacing: 0.1, textTransform: 'none', lineHeight: 1.2 },
      ],
    },
  },
  {
    key: 'ksg-executive-ribbon',
    label: 'KSG ICT Executive Modern Ribbon',
    description: 'Contemporary A4 landscape certificate with deep green side pillar, gold stripe, and left-aligned typography.',
    category: 'Executive ICT',
    orientation: 'landscape',
    page_size: 'A4',
    width_pt: 841.89,
    height_pt: 595.28,
    background_color: '#FFFFFF',
    border_style: 'modern-accent',
    primary_color: '#0F4C2E',
    secondary_color: '#2E8B5D',
    accent_color: '#C59B27',
    design_config: {
      borderMargin: 20,
      backgroundOpacity: 1,
      elements: [
        { id: 'ex-sidebar', type: 'rect', label: 'Left Accent Pillar', x: 20, y: 20, width: 148, height: 555, fillColor: '#0F4C2E', borderColor: '#C59B27', borderWidth: 0, opacity: 1 },
        { id: 'ex-stripe', type: 'rect', label: 'Gold Vertical Trim', x: 168, y: 20, width: 6, height: 555, fillColor: '#C59B27', borderColor: '#C59B27', borderWidth: 0, opacity: 1 },
        { id: 'ex-logo', type: 'logo', label: 'Institutional Logo', x: 54, y: 54, width: 80, height: 80, opacity: 1 },
        { id: 'ex-seal', type: 'seal', label: 'Official Gold Seal', x: 52, y: 250, width: 84, height: 84, color: '#D4A62F', secondaryColor: '#FFFFFF', text: 'KSG ICT', opacity: 1 },
        { id: 'ex-qr', type: 'qr', label: 'QR Verification Code', x: 52, y: 438, width: 84, height: 84, opacity: 1 },
        { id: 'ex-scan-lbl', type: 'text', label: 'Scan Label', text: 'SCAN TO VERIFY', x: 34, y: 528, width: 120, height: 14, fontFamily: 'Helvetica', fontSize: 7.5, fontWeight: 'bold', fontStyle: 'normal', color: '#EED78E', align: 'center', letterSpacing: 1.2, textTransform: 'uppercase', lineHeight: 1.2 },
        { id: 'ex-inst', type: 'text', label: 'Institution Name', text: '{{institution_name}}', x: 210, y: 62, width: 580, height: 24, fontFamily: 'Helvetica', fontSize: 13, fontWeight: 'bold', fontStyle: 'normal', color: '#0F4C2E', align: 'left', letterSpacing: 2, textTransform: 'uppercase', lineHeight: 1.2 },
        { id: 'ex-dept', type: 'text', label: 'Campus & Dept', text: 'EMBU CAMPUS — ICT DEPARTMENT', x: 210, y: 84, width: 580, height: 16, fontFamily: 'Helvetica', fontSize: 9, fontWeight: 'bold', fontStyle: 'normal', color: '#A47C1B', align: 'left', letterSpacing: 1.8, textTransform: 'uppercase', lineHeight: 1.2 },
        { id: 'ex-title', type: 'text', label: 'Certificate Title', text: '{{certificate_title}}', x: 210, y: 122, width: 580, height: 44, fontFamily: 'Times', fontSize: 32, fontWeight: 'bold', fontStyle: 'normal', color: '#0B3A22', align: 'left', letterSpacing: 0.6, textTransform: 'uppercase', lineHeight: 1.15 },
        { id: 'ex-div1', type: 'divider', label: 'Gold Rule', x: 210, y: 172, width: 120, height: 3, color: '#C59B27', opacity: 1 },
        { id: 'ex-intro', type: 'text', label: 'Presented To', text: 'PROUDLY PRESENTED TO', x: 210, y: 196, width: 580, height: 18, fontFamily: 'Helvetica', fontSize: 10, fontWeight: 'bold', fontStyle: 'normal', color: '#64748B', align: 'left', letterSpacing: 2, textTransform: 'uppercase', lineHeight: 1.2 },
        { id: 'ex-recip', type: 'text', label: 'Recipient Name', text: '{{recipient_name}}', x: 210, y: 220, width: 580, height: 46, fontFamily: 'Times', fontSize: 34, fontWeight: 'bold', fontStyle: 'normal', color: '#0F4C2E', align: 'left', letterSpacing: 0.4, textTransform: 'none', lineHeight: 1.15 },
        { id: 'ex-stmt', type: 'text', label: 'Achievement Text', text: 'For successful completion of the professional ICT training programme:', x: 210, y: 278, width: 580, height: 22, fontFamily: 'Helvetica', fontSize: 12, fontWeight: 'normal', fontStyle: 'normal', color: '#475569', align: 'left', letterSpacing: 0.1, textTransform: 'none', lineHeight: 1.3 },
        { id: 'ex-course', type: 'text', label: 'Course Name', text: '{{course_name}}', x: 210, y: 304, width: 580, height: 34, fontFamily: 'Helvetica', fontSize: 19, fontWeight: 'bold', fontStyle: 'normal', color: '#0F172A', align: 'left', letterSpacing: 0.2, textTransform: 'none', lineHeight: 1.25 },
        { id: 'ex-dates', type: 'text', label: 'Training Period', text: 'Training Period: {{training_start_date}} to {{training_end_date}}', x: 210, y: 344, width: 580, height: 20, fontFamily: 'Helvetica', fontSize: 11, fontWeight: 'normal', fontStyle: 'normal', color: '#475569', align: 'left', letterSpacing: 0.1, textTransform: 'none', lineHeight: 1.3 },
        { id: 'ex-sig-img', type: 'signature', label: 'Authorized Signature', x: 210, y: 420, width: 170, height: 52, opacity: 1 },
        { id: 'ex-sig-line', type: 'divider', label: 'Signature Line', x: 210, y: 476, width: 220, height: 1.2, color: '#0F4C2E', opacity: 1 },
        { id: 'ex-sig-name', type: 'text', label: 'Signatory Name', text: '{{signatory_name}}', x: 210, y: 484, width: 260, height: 18, fontFamily: 'Helvetica', fontSize: 11.5, fontWeight: 'bold', fontStyle: 'normal', color: '#0F172A', align: 'left', letterSpacing: 0.1, textTransform: 'none', lineHeight: 1.2 },
        { id: 'ex-sig-desig', type: 'text', label: 'Signatory Designation', text: '{{signatory_designation}}', x: 210, y: 502, width: 260, height: 16, fontFamily: 'Helvetica', fontSize: 9.5, fontWeight: 'normal', fontStyle: 'normal', color: '#64748B', align: 'left', letterSpacing: 0.1, textTransform: 'none', lineHeight: 1.2 },
        { id: 'ex-cert-no', type: 'text', label: 'Certificate Number', text: 'Certificate No: {{certificate_number}}', x: 510, y: 484, width: 280, height: 16, fontFamily: 'Courier', fontSize: 9.5, fontWeight: 'bold', fontStyle: 'normal', color: '#0F4C2E', align: 'right', letterSpacing: 0.2, textTransform: 'none', lineHeight: 1.2 },
        { id: 'ex-issue', type: 'text', label: 'Issue Date', text: 'Date Issued: {{issue_date}}', x: 510, y: 502, width: 280, height: 16, fontFamily: 'Helvetica', fontSize: 9.5, fontWeight: 'normal', fontStyle: 'normal', color: '#64748B', align: 'right', letterSpacing: 0.1, textTransform: 'none', lineHeight: 1.2 },
      ],
    },
  },
  {
    key: 'ksg-formal-portrait',
    label: 'KSG Formal Portrait',
    description: 'Classic A4 portrait institutional design with dark-green header banner and centered formal hierarchy.',
    category: 'Workshops & Seminars',
    orientation: 'portrait',
    page_size: 'A4',
    width_pt: 595.28,
    height_pt: 841.89,
    background_color: '#FDFBF5',
    border_style: 'classic-double',
    primary_color: '#0F4C2E',
    secondary_color: '#2E8B5D',
    accent_color: '#C59B27',
    design_config: {
      borderMargin: 28,
      backgroundOpacity: 1,
      elements: [
        { id: 'pt-header', type: 'rect', label: 'Header Banner', x: 36, y: 36, width: 523, height: 122, fillColor: '#0F4C2E', borderColor: '#C59B27', borderWidth: 1.5, opacity: 1 },
        { id: 'pt-logo', type: 'logo', label: 'Institutional Logo', x: 265, y: 48, width: 64, height: 64, opacity: 1 },
        { id: 'pt-inst', type: 'text', label: 'Institution Name', text: '{{institution_name}}', x: 54, y: 116, width: 487, height: 22, fontFamily: 'Times', fontSize: 15, fontWeight: 'bold', fontStyle: 'normal', color: '#FFFFFF', align: 'center', letterSpacing: 1.6, textTransform: 'uppercase', lineHeight: 1.2 },
        { id: 'pt-campus', type: 'text', label: 'Campus Line', text: 'EMBU CAMPUS  •  ICT DEPARTMENT', x: 54, y: 137, width: 487, height: 16, fontFamily: 'Helvetica', fontSize: 8.5, fontWeight: 'bold', fontStyle: 'normal', color: '#EED78E', align: 'center', letterSpacing: 2, textTransform: 'uppercase', lineHeight: 1.2 },
        { id: 'pt-title', type: 'text', label: 'Certificate Title', text: '{{certificate_title}}', x: 54, y: 204, width: 487, height: 44, fontFamily: 'Times', fontSize: 28, fontWeight: 'bold', fontStyle: 'normal', color: '#0F4C2E', align: 'center', letterSpacing: 1.2, textTransform: 'uppercase', lineHeight: 1.15 },
        { id: 'pt-div1', type: 'divider', label: 'Gold Divider', x: 197, y: 254, width: 200, height: 2.5, color: '#C59B27', opacity: 1 },
        { id: 'pt-certify', type: 'text', label: 'Certify Text', text: 'This certificate is proudly awarded to', x: 64, y: 292, width: 467, height: 24, fontFamily: 'Times', fontSize: 15, fontWeight: 'normal', fontStyle: 'italic', color: '#475569', align: 'center', letterSpacing: 0.3, textTransform: 'none', lineHeight: 1.2 },
        { id: 'pt-recip', type: 'text', label: 'Recipient Name', text: '{{recipient_name}}', x: 54, y: 332, width: 487, height: 46, fontFamily: 'Times', fontSize: 31, fontWeight: 'bold', fontStyle: 'normal', color: '#0B3A22', align: 'center', letterSpacing: 0.5, textTransform: 'none', lineHeight: 1.2 },
        { id: 'pt-div2', type: 'divider', label: 'Name Rule', x: 118, y: 384, width: 360, height: 1.2, color: '#C59B27', opacity: 0.85 },
        { id: 'pt-body', type: 'text', label: 'Completion Text', text: 'for having satisfactorily completed the ICT programme in', x: 64, y: 414, width: 467, height: 24, fontFamily: 'Times', fontSize: 14, fontWeight: 'normal', fontStyle: 'normal', color: '#334155', align: 'center', letterSpacing: 0.2, textTransform: 'none', lineHeight: 1.3 },
        { id: 'pt-course', type: 'text', label: 'Course Name', text: '{{course_name}}', x: 54, y: 450, width: 487, height: 46, fontFamily: 'Helvetica', fontSize: 18, fontWeight: 'bold', fontStyle: 'normal', color: '#0F4C2E', align: 'center', letterSpacing: 0.3, textTransform: 'none', lineHeight: 1.3 },
        { id: 'pt-dates', type: 'text', label: 'Training Dates', text: 'Conducted from {{training_start_date}} to {{training_end_date}}', x: 64, y: 510, width: 467, height: 22, fontFamily: 'Helvetica', fontSize: 11, fontWeight: 'normal', fontStyle: 'normal', color: '#475569', align: 'center', letterSpacing: 0.2, textTransform: 'none', lineHeight: 1.3 },
        { id: 'pt-seal', type: 'seal', label: 'Official Seal', x: 253, y: 564, width: 88, height: 88, color: '#C59B27', secondaryColor: '#0F4C2E', text: 'KSG EMBU', opacity: 1 },
        { id: 'pt-sig-img', type: 'signature', label: 'Authorized Signature', x: 72, y: 664, width: 164, height: 48, opacity: 1 },
        { id: 'pt-sig-line', type: 'divider', label: 'Signature Rule', x: 62, y: 716, width: 188, height: 1.2, color: '#0F4C2E', opacity: 1 },
        { id: 'pt-sig-name', type: 'text', label: 'Signatory Name', text: '{{signatory_name}}', x: 58, y: 724, width: 196, height: 18, fontFamily: 'Helvetica', fontSize: 10.5, fontWeight: 'bold', fontStyle: 'normal', color: '#0F172A', align: 'center', letterSpacing: 0.1, textTransform: 'none', lineHeight: 1.2 },
        { id: 'pt-sig-desig', type: 'text', label: 'Signatory Designation', text: '{{signatory_designation}}', x: 58, y: 740, width: 196, height: 16, fontFamily: 'Helvetica', fontSize: 9, fontWeight: 'normal', fontStyle: 'normal', color: '#64748B', align: 'center', letterSpacing: 0.1, textTransform: 'none', lineHeight: 1.2 },
        { id: 'pt-qr', type: 'qr', label: 'QR Verification Code', x: 442, y: 662, width: 84, height: 84, opacity: 1 },
        { id: 'pt-cert-no', type: 'text', label: 'Certificate Number', text: 'Cert No: {{certificate_number}}', x: 324, y: 754, width: 208, height: 14, fontFamily: 'Courier', fontSize: 8.5, fontWeight: 'bold', fontStyle: 'normal', color: '#334155', align: 'right', letterSpacing: 0.1, textTransform: 'none', lineHeight: 1.2 },
        { id: 'pt-issue', type: 'text', label: 'Issue Date', text: 'Issued: {{issue_date}}', x: 324, y: 768, width: 208, height: 14, fontFamily: 'Helvetica', fontSize: 8.5, fontWeight: 'normal', fontStyle: 'normal', color: '#64748B', align: 'right', letterSpacing: 0.1, textTransform: 'none', lineHeight: 1.2 },
      ],
    },
  },
  {
    key: 'blank-landscape',
    label: 'Blank Custom Canvas',
    description: 'Clean A4 landscape canvas ready for uploading a custom pre-designed certificate background.',
    category: 'Custom',
    orientation: 'landscape',
    page_size: 'A4',
    width_pt: 841.89,
    height_pt: 595.28,
    background_color: '#FFFFFF',
    border_style: 'minimal-frame',
    primary_color: '#0F4C2E',
    secondary_color: '#2E8B5D',
    accent_color: '#C59B27',
    design_config: {
      borderMargin: 24,
      backgroundOpacity: 1,
      elements: [
        { id: 'bl-title', type: 'text', label: 'Certificate Title', text: '{{certificate_title}}', x: 100, y: 120, width: 640, height: 44, fontFamily: 'Times', fontSize: 30, fontWeight: 'bold', fontStyle: 'normal', color: '#0F4C2E', align: 'center', letterSpacing: 1, textTransform: 'uppercase', lineHeight: 1.2 },
        { id: 'bl-recipient', type: 'text', label: 'Recipient Name', text: '{{recipient_name}}', x: 100, y: 240, width: 640, height: 44, fontFamily: 'Times', fontSize: 32, fontWeight: 'bold', fontStyle: 'normal', color: '#0B3A22', align: 'center', letterSpacing: 0.5, textTransform: 'none', lineHeight: 1.2 },
        { id: 'bl-course', type: 'text', label: 'Course Name', text: '{{course_name}}', x: 100, y: 315, width: 640, height: 34, fontFamily: 'Helvetica', fontSize: 18, fontWeight: 'bold', fontStyle: 'normal', color: '#0F4C2E', align: 'center', letterSpacing: 0.3, textTransform: 'none', lineHeight: 1.25 },
        { id: 'bl-qr', type: 'qr', label: 'QR Verification Code', x: 690, y: 460, width: 82, height: 82, opacity: 1 },
      ],
    },
  },
]

export function cloneDesignConfig(config: TemplateDesignConfig): TemplateDesignConfig {
  return {
    borderMargin: config.borderMargin ?? 26,
    backgroundOpacity: config.backgroundOpacity ?? 1,
    elements: (config.elements || []).map((el) => ({ ...el })),
  }
}

export function createNewElement(
  type: CanvasElement['type'],
  canvasW: number,
  canvasH: number,
  overrides?: Partial<CanvasElement>
): CanvasElement {
  const id = `el-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`
  const cx = Math.round(canvasW / 2)
  const cy = Math.round(canvasH / 2)

  switch (type) {
    case 'text':
      return {
        id,
        type: 'text',
        label: overrides?.label || 'Text Element',
        text: overrides?.text || 'Double-click to edit text',
        x: Math.max(40, cx - 180),
        y: Math.max(40, cy - 16),
        width: 360,
        height: 32,
        fontFamily: 'Times',
        fontSize: 18,
        fontWeight: 'bold',
        fontStyle: 'normal',
        color: '#0F4C2E',
        align: 'center',
        letterSpacing: 0.4,
        textTransform: 'none',
        lineHeight: 1.25,
        opacity: 1,
        ...overrides,
      }
    case 'logo':
      return {
        id,
        type: 'logo',
        label: 'Institutional Logo',
        x: Math.max(40, cx - 36),
        y: 50,
        width: 72,
        height: 72,
        opacity: 1,
        ...overrides,
      }
    case 'signature':
      return {
        id,
        type: 'signature',
        label: 'Authorized Signature',
        x: 90,
        y: Math.max(60, canvasH - 165),
        width: 170,
        height: 52,
        opacity: 1,
        ...overrides,
      }
    case 'qr':
      return {
        id,
        type: 'qr',
        label: 'QR Verification Code',
        x: Math.max(40, canvasW - 150),
        y: Math.max(60, canvasH - 165),
        width: 84,
        height: 84,
        opacity: 1,
        ...overrides,
      }
    case 'divider':
      return {
        id,
        type: 'divider',
        label: 'Gold Divider Rule',
        x: Math.max(40, cx - 130),
        y: cy,
        width: 260,
        height: 2,
        color: '#C59B27',
        opacity: 1,
        ...overrides,
      }
    case 'rect':
      return {
        id,
        type: 'rect',
        label: 'Accent Banner',
        x: Math.max(40, cx - 150),
        y: Math.max(40, cy - 30),
        width: 300,
        height: 60,
        fillColor: '#0F4C2E',
        borderColor: '#C59B27',
        borderWidth: 1.5,
        opacity: 0.95,
        ...overrides,
      }
    case 'seal':
      return {
        id,
        type: 'seal',
        label: 'Official Gold Seal',
        x: Math.max(40, cx - 42),
        y: Math.max(60, canvasH - 160),
        width: 84,
        height: 84,
        color: '#C59B27',
        secondaryColor: '#0F4C2E',
        text: 'KSG EMBU',
        opacity: 1,
        ...overrides,
      }
    case 'image':
      return {
        id,
        type: 'image',
        label: 'Custom Image',
        x: Math.max(40, cx - 60),
        y: Math.max(40, cy - 45),
        width: 120,
        height: 90,
        opacity: 1,
        ...overrides,
      }
  }
}

export function buildEmptyTemplateDraft(
  preset: TemplatePreset = TEMPLATE_PRESETS[0],
  defaultSignatoryId: string | null = null
): Omit<CertificateTemplate, 'id' | 'usage_count' | 'created_by' | 'updated_by' | 'created_at' | 'updated_at'> {
  return {
    name: `${preset.label} Copy`,
    description: preset.description,
    category: preset.category,
    orientation: preset.orientation,
    page_size: preset.page_size,
    width_pt: preset.width_pt,
    height_pt: preset.height_pt,
    background_color: preset.background_color,
    background_image_path: null,
    background_image_url: null,
    border_style: preset.border_style,
    primary_color: preset.primary_color,
    secondary_color: preset.secondary_color,
    accent_color: preset.accent_color,
    design_config: cloneDesignConfig(preset.design_config),
    default_signatory_id: defaultSignatoryId,
    is_default: false,
    is_active: true,
    is_staff_permitted: true,
  }
}
