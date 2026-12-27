-- ============================================================================
-- SEED SYSTEM ADMINISTRATOR ACCOUNT
-- Kenya School of Government (KSG) - Embu Campus (ICT Department)
-- Email: ksgictembu@gmail.com
-- Role: ict_admin (ICT Administrator)
-- Note: Change the default initial password from "My ICT Profile" once live.
-- ============================================================================

do $$
declare
  v_admin_email text := 'ksgictembu@gmail.com';
  v_admin_password text := '123456';
  v_user_id uuid;
begin
  select id into v_user_id
  from auth.users
  where lower(email) = lower(v_admin_email)
  limit 1;

  if v_user_id is null then
    v_user_id := gen_random_uuid();

    insert into auth.users (
      instance_id,
      id,
      aud,
      role,
      email,
      encrypted_password,
      email_confirmed_at,
      confirmation_token,
      recovery_token,
      email_change_token_new,
      email_change,
      raw_app_meta_data,
      raw_user_meta_data,
      created_at,
      updated_at
    )
    values (
      '00000000-0000-0000-0000-000000000000',
      v_user_id,
      'authenticated',
      'authenticated',
      v_admin_email,
      extensions.crypt(v_admin_password, extensions.gen_salt('bf')),
      now(),
      '',
      '',
      '',
      '',
      jsonb_build_object(
        'provider', 'email',
        'providers', jsonb_build_array('email'),
        'role', 'ict_admin'
      ),
      jsonb_build_object(
        'full_name', 'KSG Embu ICT Administrator',
        'email', v_admin_email,
        'email_verified', true
      ),
      now(),
      now()
    );
  end if;

  -- Ensure companion email identity record exists so Supabase GoTrue email login succeeds
  if not exists (
    select 1 from auth.identities
    where user_id = v_user_id and provider = 'email'
  ) then
    insert into auth.identities (
      id,
      user_id,
      identity_data,
      provider,
      provider_id,
      last_sign_in_at,
      created_at,
      updated_at
    )
    values (
      gen_random_uuid(),
      v_user_id,
      jsonb_build_object(
        'sub', v_user_id::text,
        'email', v_admin_email,
        'email_verified', true,
        'phone_verified', false
      ),
      'email',
      v_user_id::text,
      now(),
      now(),
      now()
    );
  end if;

  -- Ensure corresponding active ICT Administrator profile exists
  insert into public.profiles (
    id,
    email,
    full_name,
    role,
    job_title,
    is_active
  )
  values (
    v_user_id,
    v_admin_email,
    'KSG Embu ICT Administrator',
    'ict_admin',
    'System Administrator — ICT Department',
    true
  )
  on conflict (id) do update
    set email = excluded.email,
        full_name = excluded.full_name,
        role = 'ict_admin',
        job_title = excluded.job_title,
        is_active = true,
        updated_at = now();
end $$;
