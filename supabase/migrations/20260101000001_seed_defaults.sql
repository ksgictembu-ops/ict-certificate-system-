-- ============================================================================
-- DEFAULT INSTITUTIONAL CONFIGURATION & OFFICIAL STARTER TEMPLATES
-- Kenya School of Government (KSG) - Embu Campus (ICT Department)
-- ============================================================================

-- 1. Seed singleton institutional settings
insert into public.certificate_system_settings (
  singleton_key,
  institution_name,
  campus_name,
  department_name,
  cert_number_format,
  cert_number_prefix,
  cert_sequence_current,
  cert_sequence_padding,
  cert_reset_yearly,
  default_orientation,
  default_page_size,
  default_width_pt,
  default_height_pt,
  qr_verification_enabled,
  qr_size_px,
  prevent_duplicate_certificates
)
values (
  'default',
  'Kenya School of Government',
  'Embu Campus',
  'ICT Department',
  'KSG-EMB-ICT-{YYYY}-{SEQ:5}',
  'KSG-EMB-ICT',
  0,
  5,
  true,
  'landscape',
  'A4',
  841.89,
  595.28,
  true,
  86,
  true
)
on conflict (singleton_key) do nothing;

-- 2. Seed a default authorized signatory placeholder (ICT Admin can edit & upload signature image)
do $$
declare
  v_sig_id uuid;
  v_tpl_classic_id uuid;
  v_tpl_exec_id uuid;
  v_tpl_portrait_id uuid;
begin
  if not exists (select 1 from public.signatories) then
    insert into public.signatories (full_name, designation, department, is_active, is_default)
    values (
      'Dr. Campus Director',
      'Director, Embu Campus',
      'Kenya School of Government - Embu Campus',
      true,
      true
    )
    returning id into v_sig_id;
  else
    select id into v_sig_id from public.signatories order by is_default desc, created_at asc limit 1;
  end if;

  -- 3. Seed 3 institutional certificate templates if none exist yet
  if not exists (select 1 from public.certificate_templates) then
    -- Template 1: Official KSG Gold & Emerald Certificate of Completion (A4 Landscape)
    insert into public.certificate_templates (
      name,
      description,
      category,
      orientation,
      page_size,
      width_pt,
      height_pt,
      background_color,
      border_style,
      primary_color,
      secondary_color,
      accent_color,
      default_signatory_id,
      is_default,
      is_active,
      is_staff_permitted,
      design_config
    )
    values (
      'KSG Official Gold & Emerald Certificate',
      'Formal institutional A4 landscape certificate featuring KSG dark-green and gold ornate double borders, seal emblem, signatory block, and QR verification code.',
      'ICT Training',
      'landscape',
      'A4',
      841.89,
      595.28,
      '#FDFBF5',
      'ornate-gold',
      '#0F4C2E',
      '#2E8B5D',
      '#C59B27',
      v_sig_id,
      true,
      true,
      true,
      '{
        "borderMargin": 26,
        "backgroundOpacity": 1,
        "elements": [
          {"id": "el-logo", "type": "logo", "label": "Institutional Logo", "x": 386, "y": 44, "width": 70, "height": 70, "opacity": 1},
          {"id": "el-inst", "type": "text", "label": "Institution Name", "text": "{{institution_name}}", "x": 80, "y": 120, "width": 682, "height": 28, "fontFamily": "Times", "fontSize": 18, "fontWeight": "bold", "fontStyle": "normal", "color": "#0F4C2E", "align": "center", "letterSpacing": 2.2, "textTransform": "uppercase", "lineHeight": 1.2},
          {"id": "el-campus", "type": "text", "label": "Campus Subtitle", "text": "EMBU CAMPUS  •  ICT DEPARTMENT", "x": 80, "y": 146, "width": 682, "height": 18, "fontFamily": "Helvetica", "fontSize": 9.5, "fontWeight": "bold", "fontStyle": "normal", "color": "#835F16", "align": "center", "letterSpacing": 2.4, "textTransform": "uppercase", "lineHeight": 1.2},
          {"id": "el-div-top", "type": "divider", "label": "Gold Accent Rule", "x": 286, "y": 172, "width": 270, "height": 3, "color": "#C59B27", "opacity": 1},
          {"id": "el-title", "type": "text", "label": "Certificate Title", "text": "{{certificate_title}}", "x": 70, "y": 186, "width": 702, "height": 42, "fontFamily": "Times", "fontSize": 31, "fontWeight": "bold", "fontStyle": "normal", "color": "#0F4C2E", "align": "center", "letterSpacing": 1.4, "textTransform": "uppercase", "lineHeight": 1.15},
          {"id": "el-certify", "type": "text", "label": "Presentation Line", "text": "This is to certify that", "x": 120, "y": 236, "width": 602, "height": 22, "fontFamily": "Times", "fontSize": 14, "fontWeight": "normal", "fontStyle": "italic", "color": "#475569", "align": "center", "letterSpacing": 0.4, "textTransform": "none", "lineHeight": 1.2},
          {"id": "el-recipient", "type": "text", "label": "Recipient Name", "text": "{{recipient_name}}", "x": 70, "y": 264, "width": 702, "height": 44, "fontFamily": "Times", "fontSize": 32, "fontWeight": "bold", "fontStyle": "normal", "color": "#0B3A22", "align": "center", "letterSpacing": 0.6, "textTransform": "none", "lineHeight": 1.15},
          {"id": "el-div-name", "type": "divider", "label": "Recipient Underline", "x": 220, "y": 312, "width": 402, "height": 1.5, "color": "#C59B27", "opacity": 0.85},
          {"id": "el-body", "type": "text", "label": "Completion Statement", "text": "has successfully completed the ICT training programme in", "x": 110, "y": 324, "width": 622, "height": 22, "fontFamily": "Times", "fontSize": 13.5, "fontWeight": "normal", "fontStyle": "normal", "color": "#334155", "align": "center", "letterSpacing": 0.2, "textTransform": "none", "lineHeight": 1.3},
          {"id": "el-course", "type": "text", "label": "Course Name", "text": "{{course_name}}", "x": 85, "y": 350, "width": 672, "height": 34, "fontFamily": "Helvetica", "fontSize": 18, "fontWeight": "bold", "fontStyle": "normal", "color": "#0F4C2E", "align": "center", "letterSpacing": 0.4, "textTransform": "none", "lineHeight": 1.25},
          {"id": "el-dates", "type": "text", "label": "Training Dates", "text": "Held from {{training_start_date}} to {{training_end_date}}", "x": 110, "y": 388, "width": 622, "height": 20, "fontFamily": "Helvetica", "fontSize": 11, "fontWeight": "normal", "fontStyle": "normal", "color": "#475569", "align": "center", "letterSpacing": 0.2, "textTransform": "none", "lineHeight": 1.3},
          {"id": "el-seal", "type": "seal", "label": "Official Gold Seal", "x": 379, "y": 432, "width": 84, "height": 84, "color": "#C59B27", "secondaryColor": "#0F4C2E", "text": "KSG EMBU", "opacity": 1},
          {"id": "el-sig-img", "type": "signature", "label": "Authorized Signature", "x": 100, "y": 428, "width": 170, "height": 52, "opacity": 1},
          {"id": "el-sig-line", "type": "divider", "label": "Signature Rule", "x": 85, "y": 484, "width": 200, "height": 1.2, "color": "#0F4C2E", "opacity": 0.9},
          {"id": "el-sig-name", "type": "text", "label": "Signatory Name", "text": "{{signatory_name}}", "x": 75, "y": 490, "width": 220, "height": 18, "fontFamily": "Helvetica", "fontSize": 11, "fontWeight": "bold", "fontStyle": "normal", "color": "#0F172A", "align": "center", "letterSpacing": 0.2, "textTransform": "none", "lineHeight": 1.2},
          {"id": "el-sig-desig", "type": "text", "label": "Signatory Designation", "text": "{{signatory_designation}}", "x": 75, "y": 506, "width": 220, "height": 16, "fontFamily": "Helvetica", "fontSize": 9.5, "fontWeight": "normal", "fontStyle": "normal", "color": "#475569", "align": "center", "letterSpacing": 0.1, "textTransform": "none", "lineHeight": 1.2},
          {"id": "el-qr", "type": "qr", "label": "QR Verification Code", "x": 664, "y": 424, "width": 82, "height": 82, "opacity": 1},
          {"id": "el-cert-no", "type": "text", "label": "Certificate Number", "text": "Cert No: {{certificate_number}}", "x": 548, "y": 510, "width": 212, "height": 14, "fontFamily": "Courier", "fontSize": 8.5, "fontWeight": "bold", "fontStyle": "normal", "color": "#334155", "align": "right", "letterSpacing": 0.2, "textTransform": "none", "lineHeight": 1.2},
          {"id": "el-issue-date", "type": "text", "label": "Issue Date", "text": "Issued: {{issue_date}}", "x": 548, "y": 524, "width": 212, "height": 14, "fontFamily": "Helvetica", "fontSize": 8.5, "fontWeight": "normal", "fontStyle": "normal", "color": "#64748B", "align": "right", "letterSpacing": 0.1, "textTransform": "none", "lineHeight": 1.2}
        ]
      }'::jsonb
    )
    returning id into v_tpl_classic_id;

    -- Template 2: KSG Executive Modern ICT Ribbon (A4 Landscape)
    insert into public.certificate_templates (
      name,
      description,
      category,
      orientation,
      page_size,
      width_pt,
      height_pt,
      background_color,
      border_style,
      primary_color,
      secondary_color,
      accent_color,
      default_signatory_id,
      is_default,
      is_active,
      is_staff_permitted,
      design_config
    )
    values (
      'KSG ICT Executive Modern Ribbon',
      'Clean contemporary A4 landscape layout with a deep green left accent pillar, gold trims, crisp typography, and QR authentication block.',
      'Executive ICT',
      'landscape',
      'A4',
      841.89,
      595.28,
      '#FFFFFF',
      'modern-accent',
      '#0F4C2E',
      '#2E8B5D',
      '#C59B27',
      v_sig_id,
      false,
      true,
      true,
      '{
        "borderMargin": 20,
        "backgroundOpacity": 1,
        "elements": [
          {"id": "ex-sidebar", "type": "rect", "label": "Left Accent Pillar", "x": 20, "y": 20, "width": 148, "height": 555, "fillColor": "#0F4C2E", "borderColor": "#C59B27", "borderWidth": 0, "opacity": 1},
          {"id": "ex-stripe", "type": "rect", "label": "Gold Vertical Trim", "x": 168, "y": 20, "width": 6, "height": 555, "fillColor": "#C59B27", "borderColor": "#C59B27", "borderWidth": 0, "opacity": 1},
          {"id": "ex-logo", "type": "logo", "label": "Institutional Logo", "x": 54, "y": 54, "width": 80, "height": 80, "opacity": 1},
          {"id": "ex-seal", "type": "seal", "label": "Official Gold Seal", "x": 52, "y": 250, "width": 84, "height": 84, "color": "#D4A62F", "secondaryColor": "#FFFFFF", "text": "KSG ICT", "opacity": 1},
          {"id": "ex-qr", "type": "qr", "label": "QR Verification Code", "x": 52, "y": 438, "width": 84, "height": 84, "opacity": 1},
          {"id": "ex-scan-lbl", "type": "text", "label": "Scan Label", "text": "SCAN TO VERIFY", "x": 34, "y": 528, "width": 120, "height": 14, "fontFamily": "Helvetica", "fontSize": 7.5, "fontWeight": "bold", "fontStyle": "normal", "color": "#EED78E", "align": "center", "letterSpacing": 1.2, "textTransform": "uppercase", "lineHeight": 1.2},
          {"id": "ex-inst", "type": "text", "label": "Institution Name", "text": "{{institution_name}}", "x": 210, "y": 62, "width": 580, "height": 24, "fontFamily": "Helvetica", "fontSize": 13, "fontWeight": "bold", "fontStyle": "normal", "color": "#0F4C2E", "align": "left", "letterSpacing": 2, "textTransform": "uppercase", "lineHeight": 1.2},
          {"id": "ex-dept", "type": "text", "label": "Campus & Dept", "text": "EMBU CAMPUS — ICT DEPARTMENT", "x": 210, "y": 84, "width": 580, "height": 16, "fontFamily": "Helvetica", "fontSize": 9, "fontWeight": "bold", "fontStyle": "normal", "color": "#A47C1B", "align": "left", "letterSpacing": 1.8, "textTransform": "uppercase", "lineHeight": 1.2},
          {"id": "ex-title", "type": "text", "label": "Certificate Title", "text": "{{certificate_title}}", "x": 210, "y": 122, "width": 580, "height": 44, "fontFamily": "Times", "fontSize": 32, "fontWeight": "bold", "fontStyle": "normal", "color": "#0B3A22", "align": "left", "letterSpacing": 0.6, "textTransform": "uppercase", "lineHeight": 1.15},
          {"id": "ex-div1", "type": "divider", "label": "Gold Rule", "x": 210, "y": 172, "width": 120, "height": 3, "color": "#C59B27", "opacity": 1},
          {"id": "ex-intro", "type": "text", "label": "Presented To", "text": "PROUDLY PRESENTED TO", "x": 210, "y": 196, "width": 580, "height": 18, "fontFamily": "Helvetica", "fontSize": 10, "fontWeight": "bold", "fontStyle": "normal", "color": "#64748B", "align": "left", "letterSpacing": 2, "textTransform": "uppercase", "lineHeight": 1.2},
          {"id": "ex-recip", "type": "text", "label": "Recipient Name", "text": "{{recipient_name}}", "x": 210, "y": 220, "width": 580, "height": 46, "fontFamily": "Times", "fontSize": 34, "fontWeight": "bold", "fontStyle": "normal", "color": "#0F4C2E", "align": "left", "letterSpacing": 0.4, "textTransform": "none", "lineHeight": 1.15},
          {"id": "ex-stmt", "type": "text", "label": "Achievement Text", "text": "For successful completion of the professional ICT training programme:", "x": 210, "y": 278, "width": 580, "height": 22, "fontFamily": "Helvetica", "fontSize": 12, "fontWeight": "normal", "fontStyle": "normal", "color": "#475569", "align": "left", "letterSpacing": 0.1, "textTransform": "none", "lineHeight": 1.3},
          {"id": "ex-course", "type": "text", "label": "Course Name", "text": "{{course_name}}", "x": 210, "y": 304, "width": 580, "height": 34, "fontFamily": "Helvetica", "fontSize": 19, "fontWeight": "bold", "fontStyle": "normal", "color": "#0F172A", "align": "left", "letterSpacing": 0.2, "textTransform": "none", "lineHeight": 1.25},
          {"id": "ex-dates", "type": "text", "label": "Training Period", "text": "Training Period: {{training_start_date}} to {{training_end_date}}", "x": 210, "y": 344, "width": 580, "height": 20, "fontFamily": "Helvetica", "fontSize": 11, "fontWeight": "normal", "fontStyle": "normal", "color": "#475569", "align": "left", "letterSpacing": 0.1, "textTransform": "none", "lineHeight": 1.3},
          {"id": "ex-sig-img", "type": "signature", "label": "Authorized Signature", "x": 210, "y": 420, "width": 170, "height": 52, "opacity": 1},
          {"id": "ex-sig-line", "type": "divider", "label": "Signature Line", "x": 210, "y": 476, "width": 220, "height": 1.2, "color": "#0F4C2E", "opacity": 1},
          {"id": "ex-sig-name", "type": "text", "label": "Signatory Name", "text": "{{signatory_name}}", "x": 210, "y": 484, "width": 260, "height": 18, "fontFamily": "Helvetica", "fontSize": 11.5, "fontWeight": "bold", "fontStyle": "normal", "color": "#0F172A", "align": "left", "letterSpacing": 0.1, "textTransform": "none", "lineHeight": 1.2},
          {"id": "ex-sig-desig", "type": "text", "label": "Signatory Designation", "text": "{{signatory_designation}}", "x": 210, "y": 502, "width": 260, "height": 16, "fontFamily": "Helvetica", "fontSize": 9.5, "fontWeight": "normal", "fontStyle": "normal", "color": "#64748B", "align": "left", "letterSpacing": 0.1, "textTransform": "none", "lineHeight": 1.2},
          {"id": "ex-cert-no", "type": "text", "label": "Certificate Number", "text": "Certificate No: {{certificate_number}}", "x": 510, "y": 484, "width": 280, "height": 16, "fontFamily": "Courier", "fontSize": 9.5, "fontWeight": "bold", "fontStyle": "normal", "color": "#0F4C2E", "align": "right", "letterSpacing": 0.2, "textTransform": "none", "lineHeight": 1.2},
          {"id": "ex-issue", "type": "text", "label": "Issue Date", "text": "Date Issued: {{issue_date}}", "x": 510, "y": 502, "width": 280, "height": 16, "fontFamily": "Helvetica", "fontSize": 9.5, "fontWeight": "normal", "fontStyle": "normal", "color": "#64748B", "align": "right", "letterSpacing": 0.1, "textTransform": "none", "lineHeight": 1.2}
        ]
      }'::jsonb
    )
    returning id into v_tpl_exec_id;

    -- Template 3: Formal A4 Portrait Certificate of Participation
    insert into public.certificate_templates (
      name,
      description,
      category,
      orientation,
      page_size,
      width_pt,
      height_pt,
      background_color,
      border_style,
      primary_color,
      secondary_color,
      accent_color,
      default_signatory_id,
      is_default,
      is_active,
      is_staff_permitted,
      design_config
    )
    values (
      'KSG Formal Portrait Certificate',
      'Classic A4 portrait certificate with institutional header crest, classic double border, centered recipient showcase, seal, and QR footer.',
      'Workshops & Seminars',
      'portrait',
      'A4',
      595.28,
      841.89,
      '#FDFBF5',
      'classic-double',
      '#0F4C2E',
      '#2E8B5D',
      '#C59B27',
      v_sig_id,
      false,
      true,
      true,
      '{
        "borderMargin": 28,
        "backgroundOpacity": 1,
        "elements": [
          {"id": "pt-header", "type": "rect", "label": "Header Banner", "x": 36, "y": 36, "width": 523, "height": 122, "fillColor": "#0F4C2E", "borderColor": "#C59B27", "borderWidth": 1.5, "opacity": 1},
          {"id": "pt-logo", "type": "logo", "label": "Institutional Logo", "x": 265, "y": 48, "width": 64, "height": 64, "opacity": 1},
          {"id": "pt-inst", "type": "text", "label": "Institution Name", "text": "{{institution_name}}", "x": 54, "y": 116, "width": 487, "height": 22, "fontFamily": "Times", "fontSize": 15, "fontWeight": "bold", "fontStyle": "normal", "color": "#FFFFFF", "align": "center", "letterSpacing": 1.6, "textTransform": "uppercase", "lineHeight": 1.2},
          {"id": "pt-campus", "type": "text", "label": "Campus Line", "text": "EMBU CAMPUS  •  ICT DEPARTMENT", "x": 54, "y": 137, "width": 487, "height": 16, "fontFamily": "Helvetica", "fontSize": 8.5, "fontWeight": "bold", "fontStyle": "normal", "color": "#EED78E", "align": "center", "letterSpacing": 2, "textTransform": "uppercase", "lineHeight": 1.2},
          {"id": "pt-title", "type": "text", "label": "Certificate Title", "text": "{{certificate_title}}", "x": 54, "y": 204, "width": 487, "height": 44, "fontFamily": "Times", "fontSize": 28, "fontWeight": "bold", "fontStyle": "normal", "color": "#0F4C2E", "align": "center", "letterSpacing": 1.2, "textTransform": "uppercase", "lineHeight": 1.15},
          {"id": "pt-div1", "type": "divider", "label": "Gold Divider", "x": 197, "y": 254, "width": 200, "height": 2.5, "color": "#C59B27", "opacity": 1},
          {"id": "pt-certify", "type": "text", "label": "Certify Text", "text": "This certificate is proudly awarded to", "x": 64, "y": 292, "width": 467, "height": 24, "fontFamily": "Times", "fontSize": 15, "fontWeight": "normal", "fontStyle": "italic", "color": "#475569", "align": "center", "letterSpacing": 0.3, "textTransform": "none", "lineHeight": 1.2},
          {"id": "pt-recip", "type": "text", "label": "Recipient Name", "text": "{{recipient_name}}", "x": 54, "y": 332, "width": 487, "height": 46, "fontFamily": "Times", "fontSize": 31, "fontWeight": "bold", "fontStyle": "normal", "color": "#0B3A22", "align": "center", "letterSpacing": 0.5, "textTransform": "none", "lineHeight": 1.2},
          {"id": "pt-div2", "type": "divider", "label": "Name Rule", "x": 118, "y": 384, "width": 360, "height": 1.2, "color": "#C59B27", "opacity": 0.85},
          {"id": "pt-body", "type": "text", "label": "Completion Text", "text": "for having satisfactorily completed the ICT programme in", "x": 64, "y": 414, "width": 467, "height": 24, "fontFamily": "Times", "fontSize": 14, "fontWeight": "normal", "fontStyle": "normal", "color": "#334155", "align": "center", "letterSpacing": 0.2, "textTransform": "none", "lineHeight": 1.3},
          {"id": "pt-course", "type": "text", "label": "Course Name", "text": "{{course_name}}", "x": 54, "y": 450, "width": 487, "height": 46, "fontFamily": "Helvetica", "fontSize": 18, "fontWeight": "bold", "fontStyle": "normal", "color": "#0F4C2E", "align": "center", "letterSpacing": 0.3, "textTransform": "none", "lineHeight": 1.3},
          {"id": "pt-dates", "type": "text", "label": "Training Dates", "text": "Conducted from {{training_start_date}} to {{training_end_date}}", "x": 64, "y": 510, "width": 467, "height": 22, "fontFamily": "Helvetica", "fontSize": 11, "fontWeight": "normal", "fontStyle": "normal", "color": "#475569", "align": "center", "letterSpacing": 0.2, "textTransform": "none", "lineHeight": 1.3},
          {"id": "pt-seal", "type": "seal", "label": "Official Seal", "x": 253, "y": 564, "width": 88, "height": 88, "color": "#C59B27", "secondaryColor": "#0F4C2E", "text": "KSG EMBU", "opacity": 1},
          {"id": "pt-sig-img", "type": "signature", "label": "Authorized Signature", "x": 72, "y": 664, "width": 164, "height": 48, "opacity": 1},
          {"id": "pt-sig-line", "type": "divider", "label": "Signature Rule", "x": 62, "y": 716, "width": 188, "height": 1.2, "color": "#0F4C2E", "opacity": 1},
          {"id": "pt-sig-name", "type": "text", "label": "Signatory Name", "text": "{{signatory_name}}", "x": 58, "y": 724, "width": 196, "height": 18, "fontFamily": "Helvetica", "fontSize": 10.5, "fontWeight": "bold", "fontStyle": "normal", "color": "#0F172A", "align": "center", "letterSpacing": 0.1, "textTransform": "none", "lineHeight": 1.2},
          {"id": "pt-sig-desig", "type": "text", "label": "Signatory Designation", "text": "{{signatory_designation}}", "x": 58, "y": 740, "width": 196, "height": 16, "fontFamily": "Helvetica", "fontSize": 9, "fontWeight": "normal", "fontStyle": "normal", "color": "#64748B", "align": "center", "letterSpacing": 0.1, "textTransform": "none", "lineHeight": 1.2},
          {"id": "pt-qr", "type": "qr", "label": "QR Verification Code", "x": 442, "y": 662, "width": 84, "height": 84, "opacity": 1},
          {"id": "pt-cert-no", "type": "text", "label": "Certificate Number", "text": "Cert No: {{certificate_number}}", "x": 324, "y": 754, "width": 208, "height": 14, "fontFamily": "Courier", "fontSize": 8.5, "fontWeight": "bold", "fontStyle": "normal", "color": "#334155", "align": "right", "letterSpacing": 0.1, "textTransform": "none", "lineHeight": 1.2},
          {"id": "pt-issue", "type": "text", "label": "Issue Date", "text": "Issued: {{issue_date}}", "x": 324, "y": 768, "width": 208, "height": 14, "fontFamily": "Helvetica", "fontSize": 8.5, "fontWeight": "normal", "fontStyle": "normal", "color": "#64748B", "align": "right", "letterSpacing": 0.1, "textTransform": "none", "lineHeight": 1.2}
        ]
      }'::jsonb
    )
    returning id into v_tpl_portrait_id;

    update public.certificate_system_settings
       set default_template_id = v_tpl_classic_id,
           default_signatory_id = v_sig_id
     where singleton_key = 'default';
  end if;
end $$;
