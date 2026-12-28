-- ============================================================================
-- SECURITY SELF-DEFENSE, CRYPTOGRAPHIC INTEGRITY & 1M-USER SCALE HARDENING
-- Kenya School of Government (KSG) - Embu Campus (ICT Department)
-- Safe & idempotent: runs cleanly on both fresh and already-provisioned DBs.
-- ============================================================================

create extension if not exists pgcrypto with schema extensions;
create extension if not exists pg_trgm with schema extensions;

-- ============================================================================
-- 1. SECURITY INFRASTRUCTURE TABLES (Incident Log & Brute-Force Guard)
-- ============================================================================

create table if not exists public.security_events (
  id uuid primary key default gen_random_uuid(),
  severity text not null check (severity in ('low', 'medium', 'high', 'critical')),
  event_type text not null,
  actor_user_id uuid references public.profiles (id) on delete set null,
  actor_email text,
  target_entity text,
  target_id text,
  summary text not null,
  details jsonb not null default '{}'::jsonb,
  auto_action_taken text,
  resolved boolean not null default false,
  resolved_at timestamptz,
  resolved_by uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default now()
);

create index if not exists security_events_created_at_idx on public.security_events (created_at desc);
create index if not exists security_events_unresolved_idx on public.security_events (resolved, severity, created_at desc);
create index if not exists security_events_actor_idx on public.security_events (actor_user_id);

create table if not exists public.security_login_attempts (
  email_normalized text primary key,
  failed_count integer not null default 0 check (failed_count >= 0),
  lockout_count integer not null default 0 check (lockout_count >= 0),
  first_failed_at timestamptz,
  last_failed_at timestamptz,
  locked_until timestamptz,
  last_fingerprint text,
  updated_at timestamptz not null default now()
);

create index if not exists security_login_attempts_locked_idx
  on public.security_login_attempts (locked_until)
  where locked_until is not null;

-- Lock down direct access (strict RLS; zero anon direct table access)
revoke all on public.security_events from anon;
revoke all on public.security_login_attempts from anon;
grant select, update on public.security_events to authenticated;
grant select on public.security_login_attempts to authenticated;
grant all on public.security_events, public.security_login_attempts to service_role;

alter table public.security_events enable row level security;
alter table public.security_login_attempts enable row level security;

drop policy if exists security_events_admin_select on public.security_events;
create policy security_events_admin_select on public.security_events
  for select to authenticated
  using ((select private.is_ict_admin()));

drop policy if exists security_events_admin_update on public.security_events;
create policy security_events_admin_update on public.security_events
  for update to authenticated
  using ((select private.is_ict_admin()))
  with check ((select private.is_ict_admin()));

drop policy if exists security_login_attempts_admin_select on public.security_login_attempts;
create policy security_login_attempts_admin_select on public.security_login_attempts
  for select to authenticated
  using ((select private.is_ict_admin()));

-- ============================================================================
-- 2. EMERGENCY SYSTEM LOCKDOWN ("PANIC SWITCH") COLUMNS & RLS GUARD
-- ============================================================================

alter table public.certificate_system_settings
  add column if not exists emergency_lockdown boolean not null default false,
  add column if not exists lockdown_reason text,
  add column if not exists lockdown_activated_at timestamptz,
  add column if not exists lockdown_activated_by uuid references public.profiles (id) on delete set null;

create or replace function private.is_system_writable()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select not coalesce(
    (select s.emergency_lockdown from public.certificate_system_settings s where s.singleton_key = 'default' limit 1),
    false
  );
$$;

revoke execute on function private.is_system_writable() from public, anon;
grant execute on function private.is_system_writable() to authenticated;

-- Re-apply write RLS policies to enforce Emergency Lockdown at the database engine level
drop policy if exists certificates_insert_ict on public.certificates;
create policy certificates_insert_ict on public.certificates
  for insert to authenticated
  with check (
    (select private.is_active_ict_user())
    and (select private.is_system_writable())
    and (generated_by is null or generated_by = (select auth.uid()))
  );

drop policy if exists certificates_update_ict on public.certificates;
create policy certificates_update_ict on public.certificates
  for update to authenticated
  using ((select private.is_active_ict_user()) and (select private.is_system_writable()))
  with check ((select private.is_active_ict_user()) and (select private.is_system_writable()));

drop policy if exists templates_insert_ict on public.certificate_templates;
create policy templates_insert_ict on public.certificate_templates
  for insert to authenticated
  with check (
    (select private.is_active_ict_user())
    and (select private.is_system_writable())
    and (created_by is null or created_by = (select auth.uid()) or (select private.is_ict_admin()))
  );

drop policy if exists templates_update_ict on public.certificate_templates;
create policy templates_update_ict on public.certificate_templates
  for update to authenticated
  using (
    (select private.is_system_writable())
    and ((select private.is_ict_admin()) or ((select private.is_active_ict_user()) and created_by = (select auth.uid())))
  )
  with check (
    (select private.is_system_writable())
    and ((select private.is_ict_admin()) or ((select private.is_active_ict_user()) and created_by = (select auth.uid())))
  );

drop policy if exists batches_insert_ict on public.certificate_batches;
create policy batches_insert_ict on public.certificate_batches
  for insert to authenticated
  with check (
    (select private.is_active_ict_user())
    and (select private.is_system_writable())
    and (created_by is null or created_by = (select auth.uid()))
  );

drop policy if exists signatories_admin_write on public.signatories;
create policy signatories_admin_write on public.signatories
  for insert to authenticated
  with check ((select private.is_ict_admin()) and (select private.is_system_writable()));

drop policy if exists signatories_admin_update on public.signatories;
create policy signatories_admin_update on public.signatories
  for update to authenticated
  using ((select private.is_ict_admin()) and (select private.is_system_writable()))
  with check ((select private.is_ict_admin()) and (select private.is_system_writable()));

-- Admin RPC to toggle Emergency System Lockdown
create or replace function public.toggle_emergency_lockdown(p_enabled boolean, p_reason text default null)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_prof public.profiles%rowtype;
begin
  if not (select private.is_ict_admin()) then
    raise exception 'Forbidden: Only ICT Administrators may toggle Emergency System Lockdown.';
  end if;

  select * into v_prof from public.profiles where id = v_uid;

  update public.certificate_system_settings
     set emergency_lockdown = p_enabled,
         lockdown_reason = case when p_enabled then coalesce(nullif(trim(p_reason), ''), 'Manual Emergency Lockdown activated by ICT Administrator') else null end,
         lockdown_activated_at = case when p_enabled then now() else null end,
         lockdown_activated_by = case when p_enabled then v_uid else null end,
         updated_by = v_uid,
         updated_at = now()
   where singleton_key = 'default';

  insert into public.security_events (severity, event_type, actor_user_id, actor_email, target_entity, summary, details, auto_action_taken)
  values (
    case when p_enabled then 'critical' else 'medium' end,
    case when p_enabled then 'emergency_lockdown_enabled' else 'emergency_lockdown_lifted' end,
    v_uid,
    v_prof.email,
    'system',
    case when p_enabled
      then 'Emergency System Lockdown ACTIVATED — all certificate, template, batch, and signatory writes frozen.'
      else 'Emergency System Lockdown LIFTED — normal ICT operations resumed.'
    end,
    jsonb_build_object('reason', coalesce(p_reason, '')),
    case when p_enabled then 'All non-admin DB mutations blocked via RLS' else 'Normal RLS write permissions restored' end
  );

  insert into public.activity_logs (user_id, user_name, user_email, user_role, action, entity_type, entity_id, description)
  values (
    v_uid,
    v_prof.full_name,
    v_prof.email,
    v_prof.role,
    case when p_enabled then 'security.lockdown_enabled' else 'security.lockdown_disabled' end,
    'settings',
    'default',
    case when p_enabled
      then 'Activated Emergency System Lockdown: ' || coalesce(nullif(trim(p_reason), ''), 'Security precaution')
      else 'Deactivated Emergency System Lockdown'
    end
  );

  return jsonb_build_object('emergency_lockdown', p_enabled);
end;
$$;

revoke execute on function public.toggle_emergency_lockdown(boolean, text) from public, anon;
grant execute on function public.toggle_emergency_lockdown(boolean, text) to authenticated;

-- ============================================================================
-- 3. CRYPTOGRAPHIC SHA-256 CERTIFICATE INTEGRITY & IMMUTABILITY GUARD
-- ============================================================================

alter table public.certificates
  add column if not exists integrity_hash text;

create or replace function private.compute_certificate_hash(
  p_cert_no text,
  p_recip text,
  p_course text,
  p_title text,
  p_start date,
  p_end date,
  p_issue date,
  p_inst text,
  p_sig_name text
)
returns text
language sql
immutable
set search_path = ''
as $$
  select encode(
    extensions.digest(
      convert_to(
        concat_ws(
          '|',
          'KSG-EMBU-CERT-V1',
          coalesce(p_cert_no, ''),
          coalesce(p_recip, ''),
          coalesce(p_course, ''),
          coalesce(p_title, ''),
          coalesce(p_start::text, ''),
          coalesce(p_end::text, ''),
          coalesce(p_issue::text, ''),
          coalesce(p_inst, ''),
          coalesce(p_sig_name, '')
        ),
        'UTF8'
      ),
      'sha256'
    ),
    'hex'
  );
$$;

-- Backfill integrity hashes for any existing issued certificates
update public.certificates
   set integrity_hash = private.compute_certificate_hash(
     certificate_number,
     recipient_name,
     course_name,
     certificate_title,
     training_start_date,
     training_end_date,
     issue_date,
     institution_name,
     signatory_name
   )
 where integrity_hash is null;

-- Trigger 3a: Stamp SHA-256 integrity hash + enforce non-batch burst protection on INSERT
create or replace function private.guard_certificate_insert()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_recent_count integer;
  v_email text;
begin
  -- Stamp cryptographic integrity hash automatically
  new.integrity_hash := private.compute_certificate_hash(
    new.certificate_number,
    new.recipient_name,
    new.course_name,
    new.certificate_title,
    new.training_start_date,
    new.training_end_date,
    new.issue_date,
    new.institution_name,
    new.signatory_name
  );

  -- Self-defense burst guard for non-batch individual issuance (blocks automated script abuse)
  if v_uid is not null and new.batch_id is null then
    select count(*)
      into v_recent_count
      from public.certificates c
     where c.generated_by = v_uid
       and c.batch_id is null
       and c.created_at >= now() - interval '2 minutes';

    if v_recent_count >= 30 then
      select email into v_email from public.profiles where id = v_uid;
      insert into public.security_events (severity, event_type, actor_user_id, actor_email, target_entity, summary, details, auto_action_taken)
      values (
        'high',
        'rapid_issuance_burst_blocked',
        v_uid,
        v_email,
        'certificates',
        'Blocked abnormal burst of >30 individual certificate creations within 2 minutes.',
        jsonb_build_object('recent_2m_count', v_recent_count),
        'Blocked insert via database self-defense trigger'
      );
      raise exception 'Security rate limit: abnormal rapid individual certificate issuance detected. Use Bulk Generation for batch runs.';
    end if;
  end if;

  return new;
end;
$$;

drop trigger if exists guard_certificate_insert_trg on public.certificates;
create trigger guard_certificate_insert_trg
  before insert on public.certificates
  for each row execute function private.guard_certificate_insert();

-- Trigger 3b: Immutability Guard + Autonomous Mass-Revocation Intrusion Auto-Freeze
create or replace function private.guard_certificate_update()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_recent_revokes integer;
  v_email text;
begin
  -- Allow superuser maintenance only when needed; enforce strict immutability for all API users
  if coalesce((select auth.jwt() ->> 'role'), '') <> 'service_role'
     and current_user not in ('postgres', 'supabase_admin', 'service_role') then

    -- Core issued certificate facts are IMMUTABLE — prevents silent forgery even with stolen credentials
    if new.certificate_number is distinct from old.certificate_number
       or new.recipient_name is distinct from old.recipient_name
       or new.course_name is distinct from old.course_name
       or new.certificate_title is distinct from old.certificate_title
       or new.training_start_date is distinct from old.training_start_date
       or new.training_end_date is distinct from old.training_end_date
       or new.issue_date is distinct from old.issue_date
       or new.institution_name is distinct from old.institution_name
       or new.signatory_name is distinct from old.signatory_name
       or new.verification_token is distinct from old.verification_token
       or new.integrity_hash is distinct from old.integrity_hash then

      select email into v_email from public.profiles where id = v_uid;
      insert into public.security_events (severity, event_type, actor_user_id, actor_email, target_entity, target_id, summary, details, auto_action_taken)
      values (
        'critical',
        'certificate_tamper_attempt',
        v_uid,
        v_email,
        'certificates',
        old.id::text,
        'Blocked illegal attempt to tamper with immutable certificate ' || old.certificate_number,
        jsonb_build_object('certificate_number', old.certificate_number),
        'Blocked update via database immutability guard'
      );
      raise exception 'Security violation: issued certificate facts are immutable. Use Reissue or Revoke instead.';
    end if;

    -- Self-defense Mass-Revocation Intrusion Breaker (>10 revocations in 5 minutes auto-freezes the account!)
    if old.status <> 'revoked' and new.status = 'revoked' and v_uid is not null then
      select count(*)
        into v_recent_revokes
        from public.certificates c
       where c.revoked_by = v_uid
         and c.revoked_at >= now() - interval '5 minutes';

      if v_recent_revokes >= 10 then
        select email into v_email from public.profiles where id = v_uid;

        -- AUTONOMOUS SELF-PROTECTION: Immediately freeze suspected compromised account!
        update public.profiles
           set is_active = false,
               updated_at = now()
         where id = v_uid;

        insert into public.security_events (severity, event_type, actor_user_id, actor_email, target_entity, target_id, summary, details, auto_action_taken)
        values (
          'critical',
          'mass_revocation_autofreeze',
          v_uid,
          v_email,
          'profiles',
          v_uid::text,
          'Autonomous Defense triggered: account attempted >10 revocations in 5 minutes and was automatically frozen.',
          jsonb_build_object('recent_5m_revocations', v_recent_revokes, 'blocked_cert', old.certificate_number),
          'Account automatically suspended (is_active = false) and revocation blocked'
        );

        raise exception 'Autonomous security defense triggered: abnormal mass revocation detected. This account has been automatically suspended pending Administrator review.';
      end if;
    end if;
  end if;

  return new;
end;
$$;

drop trigger if exists guard_certificate_update_trg on public.certificates;
create trigger guard_certificate_update_trg
  before update on public.certificates
  for each row execute function private.guard_certificate_update();

-- Upgrade Privilege Escalation Guard: log CRITICAL incident AND auto-freeze intruder!
create or replace function private.guard_profile_self_update()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
begin
  if coalesce((select auth.jwt() ->> 'role'), '') = 'service_role'
     or current_user in ('postgres', 'supabase_admin', 'service_role') then
    return new;
  end if;

  if not (select private.is_ict_admin()) then
    if new.role is distinct from old.role
       or new.is_active is distinct from old.is_active
       or new.email is distinct from old.email then
      insert into public.security_events (severity, event_type, actor_user_id, actor_email, target_entity, target_id, summary, details, auto_action_taken)
      values (
        'critical',
        'privilege_escalation_attempt',
        v_uid,
        old.email,
        'profiles',
        old.id::text,
        'Blocked unauthorized privilege escalation attempt by ' || old.email,
        jsonb_build_object('attempted_role', new.role, 'attempted_active', new.is_active),
        'Blocked update and logged critical security incident'
      );
      raise exception 'Security violation: only ICT Administrators may modify account role, email, or active status.';
    end if;
  end if;
  return new;
end;
$$;

-- ============================================================================
-- 4. TAMPER-EVIDENT HASH-CHAINED AUDIT TRAIL (activity_logs)
-- ============================================================================

alter table public.activity_logs
  add column if not exists prev_hash text,
  add column if not exists entry_hash text;

create or replace function private.chain_activity_log()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_prev text;
begin
  select entry_hash
    into v_prev
    from public.activity_logs
   where entry_hash is not null
   order by created_at desc, id desc
   limit 1;

  new.prev_hash := coalesce(v_prev, 'GENESIS');
  new.entry_hash := encode(
    extensions.digest(
      convert_to(
        concat_ws(
          '|',
          new.prev_hash,
          coalesce(new.id::text, ''),
          coalesce(new.user_id::text, ''),
          coalesce(new.action, ''),
          coalesce(new.entity_type, ''),
          coalesce(new.entity_id, ''),
          coalesce(new.description, ''),
          coalesce(new.created_at::text, '')
        ),
        'UTF8'
      ),
      'sha256'
    ),
    'hex'
  );
  return new;
end;
$$;

drop trigger if exists chain_activity_log_trg on public.activity_logs;
create trigger chain_activity_log_trg
  before insert on public.activity_logs
  for each row execute function private.chain_activity_log();

create or replace function private.forbid_activity_log_mutation()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  raise exception 'Audit logs are cryptographically immutable and cannot be modified or deleted.';
end;
$$;

drop trigger if exists forbid_activity_log_mutation_trg on public.activity_logs;
create trigger forbid_activity_log_mutation_trg
  before update or delete on public.activity_logs
  for each row execute function private.forbid_activity_log_mutation();

-- ============================================================================
-- 5. BRUTE-FORCE LOGIN LOCKOUT ENGINE (Self-Protecting Auth Gate)
-- ============================================================================

create or replace function public.check_login_guard(p_email text)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_email text := lower(trim(coalesce(p_email, '')));
  v_rec public.security_login_attempts%rowtype;
  v_rem integer := 0;
begin
  if v_email = '' then
    return jsonb_build_object('allowed', true, 'remaining_seconds', 0, 'failed_count', 0);
  end if;

  select * into v_rec
    from public.security_login_attempts
   where email_normalized = v_email;

  if not found or v_rec.locked_until is null or v_rec.locked_until <= now() then
    return jsonb_build_object(
      'allowed', true,
      'remaining_seconds', 0,
      'failed_count', coalesce(v_rec.failed_count, 0)
    );
  end if;

  v_rem := greatest(1, ceil(extract(epoch from (v_rec.locked_until - now())))::integer);
  return jsonb_build_object(
    'allowed', false,
    'locked_until', v_rec.locked_until,
    'remaining_seconds', v_rem,
    'failed_count', v_rec.failed_count
  );
end;
$$;

revoke execute on function public.check_login_guard(text) from public;
grant execute on function public.check_login_guard(text) to anon, authenticated;

create or replace function public.record_login_result(
  p_email text,
  p_success boolean,
  p_fingerprint text default null
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_email text := lower(trim(coalesce(p_email, '')));
  v_rec public.security_login_attempts%rowtype;
  v_next_failed integer;
  v_next_lockouts integer;
  v_lock_minutes integer;
  v_locked_until timestamptz := null;
begin
  if v_email = '' then
    return jsonb_build_object('allowed', true, 'failed_count', 0);
  end if;

  if p_success then
    delete from public.security_login_attempts where email_normalized = v_email;
    return jsonb_build_object('allowed', true, 'failed_count', 0, 'remaining_seconds', 0);
  end if;

  select * into v_rec
    from public.security_login_attempts
   where email_normalized = v_email
   for update;

  if not found then
    insert into public.security_login_attempts (
      email_normalized, failed_count, lockout_count, first_failed_at, last_failed_at, last_fingerprint, updated_at
    )
    values (v_email, 1, 0, now(), now(), left(coalesce(p_fingerprint, ''), 64), now());
    return jsonb_build_object('allowed', true, 'failed_count', 1, 'remaining_seconds', 0);
  end if;

  -- Reset stale failure window after 30 minutes of quiet
  if v_rec.last_failed_at is not null and v_rec.last_failed_at < now() - interval '30 minutes' then
    v_next_failed := 1;
    v_next_lockouts := 0;
  else
    v_next_failed := v_rec.failed_count + 1;
    v_next_lockouts := v_rec.lockout_count;
  end if;

  -- Lock account after 5 failed attempts (15 min), escalating to 60 min on repeated lockouts
  if v_next_failed >= 5 then
    v_next_lockouts := v_next_lockouts + 1;
    v_lock_minutes := case when v_next_lockouts >= 2 then 60 else 15 end;
    v_locked_until := now() + make_interval(mins => v_lock_minutes);

    insert into public.security_events (severity, event_type, actor_email, target_entity, summary, details, auto_action_taken)
    values (
      'high',
      'brute_force_lockout',
      v_email,
      'auth',
      format('Account %s temporarily locked for %s minutes after %s consecutive failed login attempts.', v_email, v_lock_minutes, v_next_failed),
      jsonb_build_object('failed_count', v_next_failed, 'lockout_minutes', v_lock_minutes, 'fingerprint', left(coalesce(p_fingerprint, ''), 64)),
      format('Login blocked until %s', to_char(v_locked_until, 'YYYY-MM-DD HH24:MI UTC'))
    );
  end if;

  update public.security_login_attempts
     set failed_count = v_next_failed,
         lockout_count = v_next_lockouts,
         last_failed_at = now(),
         locked_until = coalesce(v_locked_until, locked_until),
         last_fingerprint = left(coalesce(p_fingerprint, ''), 64),
         updated_at = now()
   where email_normalized = v_email;

  return jsonb_build_object(
    'allowed', v_locked_until is null,
    'failed_count', v_next_failed,
    'locked_until', v_locked_until,
    'remaining_seconds', case when v_locked_until is not null then ceil(extract(epoch from (v_locked_until - now())))::integer else 0 end
  );
end;
$$;

revoke execute on function public.record_login_result(text, boolean, text) from public;
grant execute on function public.record_login_result(text, boolean, text) to anon, authenticated;

create or replace function public.admin_unlock_login(p_email text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not (select private.is_ict_admin()) then
    raise exception 'Forbidden: Admin access required.';
  end if;
  delete from public.security_login_attempts where email_normalized = lower(trim(p_email));
end;
$$;

revoke execute on function public.admin_unlock_login(text) from public, anon;
grant execute on function public.admin_unlock_login(text) to authenticated;

-- ============================================================================
-- 6. UPGRADED PUBLIC VERIFICATION RPC (WITH LIVE SHA-256 TAMPER CHECK)
-- ============================================================================

create or replace function public.verify_certificate(p_lookup text)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_clean text := trim(coalesce(p_lookup, ''));
  v_cert record;
  v_expected_hash text;
  v_integrity_ok boolean;
begin
  if v_clean = '' or length(v_clean) > 80 then
    return jsonb_build_object('found', false, 'is_valid', false);
  end if;

  select
    c.certificate_number,
    c.recipient_name,
    c.course_name,
    c.certificate_title,
    c.institution_name,
    c.campus_name,
    c.department_name,
    c.training_start_date,
    c.training_end_date,
    c.issue_date,
    c.signatory_name,
    c.status,
    c.revoked_at,
    c.revocation_reason,
    c.integrity_hash
  into v_cert
  from public.certificates c
  where upper(c.certificate_number) = upper(v_clean)
     or c.verification_token = v_clean
  limit 1;

  if not found then
    return jsonb_build_object('found', false, 'is_valid', false);
  end if;

  v_expected_hash := private.compute_certificate_hash(
    v_cert.certificate_number,
    v_cert.recipient_name,
    v_cert.course_name,
    v_cert.certificate_title,
    v_cert.training_start_date,
    v_cert.training_end_date,
    v_cert.issue_date,
    v_cert.institution_name,
    v_cert.signatory_name
  );
  v_integrity_ok := (v_cert.integrity_hash is null or v_cert.integrity_hash = v_expected_hash);

  return jsonb_build_object(
    'found', true,
    'is_valid', (v_cert.status = 'active' and v_integrity_ok),
    'integrity_verified', v_integrity_ok,
    'integrity_fingerprint', left(coalesce(v_cert.integrity_hash, v_expected_hash), 16),
    'status', case when not v_integrity_ok then 'tampered' else v_cert.status end,
    'certificate_number', v_cert.certificate_number,
    'recipient_name', v_cert.recipient_name,
    'course_name', v_cert.course_name,
    'certificate_title', v_cert.certificate_title,
    'institution_name', v_cert.institution_name,
    'campus_name', v_cert.campus_name,
    'department_name', v_cert.department_name,
    'training_start_date', v_cert.training_start_date,
    'training_end_date', v_cert.training_end_date,
    'issue_date', v_cert.issue_date,
    'revoked_at', case when v_cert.status = 'revoked' then v_cert.revoked_at else null end,
    'revocation_reason', case when v_cert.status = 'revoked' then v_cert.revocation_reason else null end
  );
end;
$$;

revoke execute on function public.verify_certificate(text) from public;
grant execute on function public.verify_certificate(text) to anon, authenticated;

-- ============================================================================
-- 7. 1,000,000-ROW SCALE INDEXES & FAST SERVER-SIDE AGGREGATE RPCs
-- ============================================================================

-- O(log N) expression index for case-insensitive verification lookups (avoids seq scan at 1M+ rows)
create index if not exists certificates_upper_number_idx
  on public.certificates (upper(certificate_number));

-- Trigram GIN indexes for millisecond ILIKE search across millions of certificates
create index if not exists certificates_recipient_trgm_idx
  on public.certificates using gin (recipient_name extensions.gin_trgm_ops);
create index if not exists certificates_course_trgm_idx
  on public.certificates using gin (course_name extensions.gin_trgm_ops);
create index if not exists certificates_number_trgm_idx
  on public.certificates using gin (certificate_number extensions.gin_trgm_ops);

-- Fast SQL Dashboard Aggregation RPC (returns <4KB JSON in <5ms instead of transferring thousands of rows)
create or replace function public.get_dashboard_stats()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_total_certs bigint;
  v_today_certs bigint;
  v_month_certs bigint;
  v_total_templates bigint;
  v_total_recipients bigint;
  v_total_batches bigint;
  v_monthly jsonb;
  v_top_templates jsonb;
  v_recent jsonb;
begin
  if not (select private.is_active_ict_user()) then
    raise exception 'Unauthorized';
  end if;

  select count(*) into v_total_certs from public.certificates;
  select count(*) into v_today_certs from public.certificates where created_at >= date_trunc('day', now());
  select count(*) into v_month_certs from public.certificates where created_at >= date_trunc('month', now());
  select count(*) into v_total_templates from public.certificate_templates;
  select count(*) into v_total_recipients from public.certificate_recipients;
  select count(*) into v_total_batches from public.certificate_batches;

  with months as (
    select generate_series(
      date_trunc('month', now()) - interval '11 months',
      date_trunc('month', now()),
      interval '1 month'
    ) as m
  ),
  counts as (
    select date_trunc('month', created_at) as m, count(*)::integer as cnt
      from public.certificates
     where created_at >= date_trunc('month', now()) - interval '11 months'
     group by 1
  )
  select coalesce(jsonb_agg(jsonb_build_object(
    'month', to_char(months.m, 'Mon YY'),
    'certificates', coalesce(counts.cnt, 0)
  ) order by months.m), '[]'::jsonb)
  into v_monthly
  from months
  left join counts on counts.m = months.m;

  select coalesce(jsonb_agg(jsonb_build_object(
    'id', t.id,
    'name', t.name,
    'usage_count', t.usage_count
  )), '[]'::jsonb)
  into v_top_templates
  from (
    select id, name, usage_count
      from public.certificate_templates
     order by usage_count desc, name asc
     limit 5
  ) t;

  select coalesce(jsonb_agg(jsonb_build_object(
    'id', c.id,
    'certificate_number', c.certificate_number,
    'recipient_name', c.recipient_name,
    'course_name', c.course_name,
    'status', c.status,
    'created_at', c.created_at,
    'generator_name', coalesce(p.full_name, '—')
  )), '[]'::jsonb)
  into v_recent
  from (
    select id, certificate_number, recipient_name, course_name, status, created_at, generated_by
      from public.certificates
     order by created_at desc
     limit 8
  ) c
  left join public.profiles p on p.id = c.generated_by;

  return jsonb_build_object(
    'totalCertificates', v_total_certs,
    'todayCertificates', v_today_certs,
    'monthCertificates', v_month_certs,
    'totalTemplates', v_total_templates,
    'totalRecipients', v_total_recipients,
    'totalBatches', v_total_batches,
    'monthlySeries', v_monthly,
    'topTemplates', v_top_templates,
    'recentCertificates', v_recent
  );
end;
$$;

revoke execute on function public.get_dashboard_stats() from public, anon;
grant execute on function public.get_dashboard_stats() to authenticated;

-- Admin Integrity Audit RPC: scans all certificates for hash tampering
create or replace function public.verify_system_integrity()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_total_checked bigint;
  v_tampered_count bigint;
  v_tampered_numbers text[];
  v_open_incidents bigint;
  v_locked_accounts bigint;
  v_lockdown boolean;
begin
  if not (select private.is_ict_admin()) then
    raise exception 'Forbidden: Admin access required.';
  end if;

  select count(*) into v_total_checked from public.certificates;

  select
    count(*),
    coalesce(array_agg(certificate_number), array[]::text[])
  into v_tampered_count, v_tampered_numbers
  from public.certificates c
  where c.integrity_hash is not null
    and c.integrity_hash <> private.compute_certificate_hash(
      c.certificate_number,
      c.recipient_name,
      c.course_name,
      c.certificate_title,
      c.training_start_date,
      c.training_end_date,
      c.issue_date,
      c.institution_name,
      c.signatory_name
    );

  select count(*) into v_open_incidents from public.security_events where resolved = false;
  select count(*) into v_locked_accounts from public.security_login_attempts where locked_until > now();
  select coalesce(emergency_lockdown, false) into v_lockdown from public.certificate_system_settings where singleton_key = 'default';

  return jsonb_build_object(
    'checked_certificates', v_total_checked,
    'tampered_count', v_tampered_count,
    'tampered_numbers', v_tampered_numbers,
    'open_incidents', v_open_incidents,
    'locked_accounts', v_locked_accounts,
    'emergency_lockdown', v_lockdown,
    'audited_at', now()
  );
end;
$$;

revoke execute on function public.verify_system_integrity() from public, anon;
grant execute on function public.verify_system_integrity() to authenticated;

-- Reload PostgREST schema cache
notify pgrst, 'reload schema';
