// Supabase Edge Function: manage-ict-users
// Privileged server-side ICT account management using SUPABASE_SERVICE_ROLE_KEY.
// Never expose service_role keys in frontend code.

import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.49.4'

const ALLOWED_ORIGINS = new Set([
  'https://ksgictembu-ops-ict-certificate-syst.vercel.app',
  'https://ksgictembu-ops-ict-certificate-system-ksgictembu-7033.vercel.app',
  'http://localhost:5173',
  'http://localhost:4173',
])

function buildCorsHeaders(req: Request) {
  const origin = req.headers.get('Origin') || ''
  const allowedOrigin = ALLOWED_ORIGINS.has(origin)
    ? origin
    : 'https://ksgictembu-ops-ict-certificate-syst.vercel.app'
  return {
    'Access-Control-Allow-Origin': allowedOrigin,
    Vary: 'Origin',
    'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
    'Access-Control-Allow-Methods': 'POST, OPTIONS',
    'X-Content-Type-Options': 'nosniff',
  }
}

interface ActionPayload {
  action: 'create' | 'update' | 'toggle_active' | 'reset_password'
  user_id?: string
  email?: string
  password?: string
  full_name?: string
  role?: 'ict_admin' | 'ict_staff'
  staff_number?: string
  job_title?: string
  phone?: string
  is_active?: boolean
  redirect_to?: string
}

Deno.serve(async (req: Request) => {
  const corsHeaders = buildCorsHeaders(req)

  if (req.method === 'OPTIONS') {
    return new Response('ok', { headers: corsHeaders })
  }
  if (req.method !== 'POST') {
    return new Response(JSON.stringify({ error: 'Method not allowed.' }), {
      status: 405,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    })
  }

  try {
    const supabaseUrl = Deno.env.get('SUPABASE_URL')
    const supabasePublicKey =
      Deno.env.get('SUPABASE_PUBLISHABLE_KEY') || Deno.env.get('SUPABASE_ANON_KEY')
    const supabaseSecretKey =
      Deno.env.get('SUPABASE_SECRET_KEY') || Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')

    if (!supabaseUrl || !supabasePublicKey || !supabaseSecretKey) {
      return new Response(
        JSON.stringify({ error: 'Server environment is missing Supabase credentials.' }),
        { status: 500, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      )
    }

    const authHeader = req.headers.get('Authorization')
    if (!authHeader) {
      return new Response(JSON.stringify({ error: 'Missing Authorization header.' }), {
        status: 401,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      })
    }

    // 1. Verify caller identity using their JWT
    const callerClient = createClient(supabaseUrl, supabasePublicKey, {
      global: { headers: { Authorization: authHeader } },
    })

    const {
      data: { user: caller },
      error: callerError,
    } = await callerClient.auth.getUser()

    if (callerError || !caller) {
      return new Response(JSON.stringify({ error: 'Invalid or expired authentication session.' }), {
        status: 401,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      })
    }

    // 2. Verify caller is an active ICT Administrator using server-side secret key
    const adminClient = createClient(supabaseUrl, supabaseSecretKey, {
      auth: { autoRefreshToken: false, persistSession: false },
    })

    const { data: callerProfile, error: profileError } = await adminClient
      .from('profiles')
      .select('id, email, full_name, role, is_active')
      .eq('id', caller.id)
      .single()

    if (profileError || !callerProfile || !callerProfile.is_active || callerProfile.role !== 'ict_admin') {
      await adminClient.from('security_events').insert({
        severity: 'high',
        event_type: 'unauthorized_admin_function_call',
        actor_user_id: caller.id,
        actor_email: caller.email || null,
        target_entity: 'edge_function:manage-ict-users',
        summary: `Blocked unauthorized access attempt to manage-ict-users by ${caller.email || caller.id}`,
        auto_action_taken: 'Returned 403 Forbidden',
      })
      return new Response(
        JSON.stringify({ error: 'Forbidden: Only active ICT Administrators can manage staff accounts.' }),
        { status: 403, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      )
    }

    const body = (await req.json()) as ActionPayload

    if (body.action === 'create') {
      if (!body.email || !body.password || !body.full_name) {
        return new Response(
          JSON.stringify({ error: 'Email, full name, and temporary password are required.' }),
          { status: 400, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
        )
      }

      const role = body.role === 'ict_admin' ? 'ict_admin' : 'ict_staff'

      const { data: created, error: createError } = await adminClient.auth.admin.createUser({
        email: body.email.trim().toLowerCase(),
        password: body.password,
        email_confirm: true,
        user_metadata: { full_name: body.full_name.trim() },
        app_metadata: { role },
      })

      if (createError || !created.user) {
        return new Response(
          JSON.stringify({ error: createError?.message || 'Failed to create ICT staff account.' }),
          { status: 400, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
        )
      }

      const { data: profile, error: upsertError } = await adminClient
        .from('profiles')
        .upsert(
          {
            id: created.user.id,
            email: body.email.trim().toLowerCase(),
            full_name: body.full_name.trim(),
            role,
            staff_number: body.staff_number?.trim() || null,
            job_title: body.job_title?.trim() || (role === 'ict_admin' ? 'ICT Administrator' : 'ICT Officer'),
            phone: body.phone?.trim() || null,
            is_active: true,
          },
          { onConflict: 'id' }
        )
        .select()
        .single()

      if (upsertError) {
        return new Response(JSON.stringify({ error: upsertError.message }), {
          status: 400,
          headers: { ...corsHeaders, 'Content-Type': 'application/json' },
        })
      }

      await adminClient.from('activity_logs').insert({
        user_id: callerProfile.id,
        user_name: callerProfile.full_name,
        user_email: callerProfile.email,
        user_role: callerProfile.role,
        action: 'user.created',
        entity_type: 'user',
        entity_id: created.user.id,
        description: `Created ${role === 'ict_admin' ? 'ICT Administrator' : 'ICT Staff'} account for ${body.full_name.trim()} (${body.email.trim().toLowerCase()})`,
        metadata: { target_email: body.email.trim().toLowerCase(), role },
      })

      return new Response(JSON.stringify({ profile }), {
        status: 200,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      })
    }

    if (body.action === 'update') {
      if (!body.user_id) {
        return new Response(JSON.stringify({ error: 'user_id is required.' }), {
          status: 400,
          headers: { ...corsHeaders, 'Content-Type': 'application/json' },
        })
      }

      const role = body.role === 'ict_admin' ? 'ict_admin' : 'ict_staff'
      if (body.user_id === callerProfile.id && role !== 'ict_admin') {
        return new Response(
          JSON.stringify({ error: 'You cannot demote your own ICT Administrator account.' }),
          { status: 400, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
        )
      }

      const authUpdate: Record<string, unknown> = {
        app_metadata: { role },
        user_metadata: { full_name: body.full_name?.trim() },
      }
      if (body.password && body.password.length >= 6) {
        authUpdate.password = body.password
      }

      const { error: authErr } = await adminClient.auth.admin.updateUserById(body.user_id, authUpdate)
      if (authErr) {
        return new Response(JSON.stringify({ error: authErr.message }), {
          status: 400,
          headers: { ...corsHeaders, 'Content-Type': 'application/json' },
        })
      }

      const { data: profile, error: dbErr } = await adminClient
        .from('profiles')
        .update({
          full_name: body.full_name?.trim(),
          role,
          staff_number: body.staff_number?.trim() || null,
          job_title: body.job_title?.trim() || null,
          phone: body.phone?.trim() || null,
        })
        .eq('id', body.user_id)
        .select()
        .single()

      if (dbErr) {
        return new Response(JSON.stringify({ error: dbErr.message }), {
          status: 400,
          headers: { ...corsHeaders, 'Content-Type': 'application/json' },
        })
      }

      await adminClient.from('activity_logs').insert({
        user_id: callerProfile.id,
        user_name: callerProfile.full_name,
        user_email: callerProfile.email,
        user_role: callerProfile.role,
        action: 'user.updated',
        entity_type: 'user',
        entity_id: body.user_id,
        description: `Updated ICT account for ${profile.full_name} (role: ${role})`,
        metadata: { target_id: body.user_id, role, password_changed: Boolean(body.password) },
      })

      return new Response(JSON.stringify({ profile }), {
        status: 200,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      })
    }

    if (body.action === 'toggle_active') {
      if (!body.user_id || typeof body.is_active !== 'boolean') {
        return new Response(JSON.stringify({ error: 'user_id and is_active are required.' }), {
          status: 400,
          headers: { ...corsHeaders, 'Content-Type': 'application/json' },
        })
      }

      if (body.user_id === callerProfile.id && !body.is_active) {
        return new Response(JSON.stringify({ error: 'You cannot deactivate your own account.' }), {
          status: 400,
          headers: { ...corsHeaders, 'Content-Type': 'application/json' },
        })
      }

      // Ban/unban in Supabase Auth so revoked sessions cannot sign back in
      const { error: authErr } = await adminClient.auth.admin.updateUserById(body.user_id, {
        ban_duration: body.is_active ? 'none' : '876000h',
      })
      if (authErr) {
        return new Response(JSON.stringify({ error: authErr.message }), {
          status: 400,
          headers: { ...corsHeaders, 'Content-Type': 'application/json' },
        })
      }

      const { data: profile, error: dbErr } = await adminClient
        .from('profiles')
        .update({ is_active: body.is_active })
        .eq('id', body.user_id)
        .select()
        .single()

      if (dbErr) {
        return new Response(JSON.stringify({ error: dbErr.message }), {
          status: 400,
          headers: { ...corsHeaders, 'Content-Type': 'application/json' },
        })
      }

      await adminClient.from('activity_logs').insert({
        user_id: callerProfile.id,
        user_name: callerProfile.full_name,
        user_email: callerProfile.email,
        user_role: callerProfile.role,
        action: body.is_active ? 'user.activated' : 'user.deactivated',
        entity_type: 'user',
        entity_id: body.user_id,
        description: `${body.is_active ? 'Activated' : 'Deactivated'} ICT account for ${profile.full_name}`,
        metadata: { target_id: body.user_id, is_active: body.is_active },
      })

      return new Response(JSON.stringify({ profile }), {
        status: 200,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      })
    }

    if (body.action === 'reset_password') {
      if (!body.email) {
        return new Response(JSON.stringify({ error: 'email is required.' }), {
          status: 400,
          headers: { ...corsHeaders, 'Content-Type': 'application/json' },
        })
      }

      const { error: resetErr } = await adminClient.auth.resetPasswordForEmail(body.email, {
        redirectTo: body.redirect_to || undefined,
      })

      if (resetErr) {
        return new Response(JSON.stringify({ error: resetErr.message }), {
          status: 400,
          headers: { ...corsHeaders, 'Content-Type': 'application/json' },
        })
      }

      await adminClient.from('activity_logs').insert({
        user_id: callerProfile.id,
        user_name: callerProfile.full_name,
        user_email: callerProfile.email,
        user_role: callerProfile.role,
        action: 'user.password_reset_sent',
        entity_type: 'user',
        entity_id: body.user_id || null,
        description: `Triggered password reset email for ${body.email}`,
        metadata: { target_email: body.email },
      })

      return new Response(JSON.stringify({ success: true }), {
        status: 200,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      })
    }

    return new Response(JSON.stringify({ error: 'Unsupported action.' }), {
      status: 400,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    })
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Internal server error'
    return new Response(JSON.stringify({ error: message }), {
      status: 500,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    })
  }
})
