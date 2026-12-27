# ICT Certificate Generation & Management System
## Kenya School of Government (KSG) — Embu Campus (ICT Department)

A complete, institutional-grade web application built exclusively for the ICT Department of **Kenya School of Government (KSG), Embu Campus** to design certificate templates, generate individual and bulk PDF certificates with unique atomic serial numbers and scannable QR verification codes, store permanent digital records in Supabase, and provide public read-only certificate verification.

---

## Key Modules

1. **Exclusive ICT Authentication & Role-Based Access** (`ICT Administrator` & `ICT Staff`) — Supabase Auth email/password login, password recovery, profile management, and PostgreSQL RLS enforcement.
2. **ICT Administrative Dashboard** — Live Supabase KPIs (total, today, this month, templates, recipients, bulk batches), 12-month trend chart, most-used templates chart, recent certificates, and quick actions.
3. **Interactive Certificate Template Designer** — Drag-and-drop visual editor with 8-direction resizing, center snap guides, Undo/Redo, layer ordering, background/logo/signature uploads, 5 institutional border frames, portrait/landscape & custom dimensions, all 10 dynamic `{{placeholders}}`, and instant live PDF preview.
4. **Individual Certificate Generation** — Template & signatory selection, live side-by-side certificate preview, duplicate warning, atomic certificate numbering, automatic QR code generation, crisp vector PDF (`pdf-lib`), Supabase Storage archival, instant download, and printing.
5. **Bulk Certificate Generation** — Excel (`.xlsx`, `.xls`) & CSV upload, downloadable sample Excel template, auto & manual column mapping, inline cell editing & validation, in-file + database duplicate detection, row preview, live progress tracking, individual PDFs packaged into a downloadable **ZIP archive**, optional combined PDF, and downloadable **Excel results report**.
6. **Certificate Management** — Paginated, searchable & filterable register with PDF preview, download, print, detail inspection, reissue workflow, and revocation.
7. **Public Read-Only QR Verification** (`/verify` & `/verify/:code`) — No login required; reveals only essential validity details and clearly flags revoked certificates.
8. **Signatory Management** — Admin management of authorized signatories, uploaded signature images, active/default flags, and template assignments.
9. **Reports & Analytics** — Daily/weekly/monthly/annual trends, per-course, per-template, bulk batch, reissue, revocation, and per-ICT-staff reports with **Excel (.xlsx)** and **PDF** export.
10. **ICT User Management, Activity Logs & System Settings** — Server-side privileged account provisioning via Supabase Edge Function (`manage-ict-users`), immutable audit trail, and institutional configuration.

---

## Setup & Deployment Guide

### 1. Install Dependencies

```bash
npm install
```

### 2. Configure Supabase Database, Storage & RLS

1. Create a new Supabase project at [supabase.com](https://supabase.com).
2. Open the **SQL Editor** in your Supabase Dashboard (or use the Supabase CLI `supabase db push`).
3. Run all three migration files in order:
   - `supabase/migrations/20260101000000_initial_schema.sql`
   - `supabase/migrations/20260101000001_seed_defaults.sql`
   - `supabase/migrations/20260101000002_seed_admin_account.sql`

This provisions all 9 PostgreSQL tables, foreign key indexes, explicit Data API grants, RLS policies, atomic `reserve_certificate_numbers` RPC, public `verify_certificate` RPC, `certificates` & `template-assets` Storage buckets + policies, default KSG Embu Campus settings, 3 official starter templates, and the System Administrator account (`ksgictembu@gmail.com`).

### 3. System Administrator Account

Running `20260101000002_seed_admin_account.sql` automatically creates and confirms the System Administrator (`ict_admin`) account:

- **Email:** `ksgictembu@gmail.com`
- **Initial Password:** `123456` *(recommended: update this password under **My ICT Profile** after initial setup)*

Alternatively, if you create `ksgictembu@gmail.com` directly in **Supabase Dashboard → Authentication → Users → Add User**, the `on_auth_user_created` database trigger automatically assigns it the `ict_admin` role.

Under **Authentication → Providers → Email**, disable public self-signup (`Enable Sign Ups: OFF`) since this portal is exclusively for KSG Embu Campus ICT personnel.

### 4. Deploy the Privileged User Management Edge Function

To allow ICT Administrators to create/deactivate ICT Staff accounts securely from the **User Management** screen without exposing service-role keys in the browser:

```bash
supabase login
supabase link --project-ref <your-project-ref>
supabase functions deploy manage-ict-users
```

### 5. Configure Frontend Environment Variables

Copy `.env.example` to `.env` and fill in your project URL and publishable/anon key:

```env
VITE_SUPABASE_URL=https://your-project-ref.supabase.co
VITE_SUPABASE_PUBLISHABLE_KEY=sb_publishable_...
```

### 6. Run Locally or Build for Production

```bash
npm run dev
npm run build
```
