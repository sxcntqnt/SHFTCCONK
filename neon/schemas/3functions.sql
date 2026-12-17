-- =========================================================
-- 03_functions.sql
-- =========================================================
-- All functions in dependency order. Every SECURITY DEFINER
-- function has `set search_path = public`.
--
-- Dependency chain:
--   scope_covers_resource (leaf — no deps)
--   get_current_profile_id (leaf — resolves app.current_profile_id session GUC)
--   get_cached_actor_ids (reads actors via get_current_profile_id)
--   get_actor_ids_for_user (fallback — reads actors by profile_id directly)
--   log_access_denied (writes access_denied_log via get_current_profile_id)
--   can_actor_perform (uses my_permissions view + log_access_denied)
--   can_actor_perform_on_resource (wraps can_actor_perform)
--   current_user_can (wraps can_actor_perform_on_resource)
--   current_user_can_in_scope (wraps can_actor_perform)
--   bootstrap_session (reads many tables + my_permissions via get_current_profile_id)
--   get_my_effective_permissions (reads my_permissions)
--   create_profile (updates profiles, ownership check via get_current_profile_id)
--   redeem_invite (writes actors, org_members, jurisdictions, etc.)
--   set_updated_at (trigger helper)
--   log_permission_change (audit trigger)
--   bump_permissions_version (version trigger)
--   enforce_federal_only (validation trigger)
--   enforce_federal_only_in_group (validation trigger)
--   cascade_revoke_delegations (cascade trigger)
--
-- REMOVED (Neon/auth-service migration):
--   is_jwt_version_current, handle_new_user, custom_access_token_hook.
--   Profile creation and Supabase JWT claims are no longer part of this
--   schema; the auth-service (Dgraph-backed) owns signup and session
--   issuance, and sets app.current_profile_id per-transaction.
-- =========================================================


-- ─────────────────────────────────────────────────────────
-- SCOPE GEOMETRY
-- ─────────────────────────────────────────────────────────

create or replace function public.scope_covers_resource(
  check_level text,
  check_scope uuid,
  res_org uuid,
  res_branch uuid,
  res_dept uuid
) returns boolean
language sql
immutable
set search_path = public
as $$
  select case check_level
    when 'federal'    then true
    when 'org'        then check_scope = res_org
    when 'branch'     then check_scope = res_branch
    when 'department' then check_scope = res_dept
    else false
  end;
$$;


-- ─────────────────────────────────────────────────────────
-- CANONICAL PROFILE RESOLUTION
-- ─────────────────────────────────────────────────────────
-- Resolves the caller's canonical domain profile_id from the
-- app.current_profile_id session GUC, set per-transaction by
-- the auth-service (pg.ts's withProfileContext) after it has
-- validated the caller's opaque session token. Returns NULL if
-- the GUC is unset — RLS then denies by default (no identity).
--
-- No auth.uid()/identity_accounts lookup here: the auth-service
-- has already done that resolution before opening the transaction.

create or replace function public.get_current_profile_id()
returns uuid
language sql
stable
set search_path = public
as $$
  select current_setting('app.current_profile_id', true)::uuid
$$;


-- ─────────────────────────────────────────────────────────
-- PROFILES-RLS-RECURSION-SAFE ADMIN/MANAGER CHECKS
-- ─────────────────────────────────────────────────────────
-- Used only by the profiles_select_admin / profiles_select_org_manager /
-- profiles_update_admin policies in 06_rls.sql. A policy on `profiles`
-- cannot call anything that itself reads `profiles` — my_permissions
-- does (via get_current_profile_id() -> profiles), so using it inside
-- a profiles policy is a guaranteed infinite loop (42P17). These two
-- functions are SECURITY DEFINER and read only actors /
-- organization_members — never profiles — so they're safe to call
-- from a profiles policy.
--
-- Depends on the actor-type roles seeded in 07_seed.sql
-- (SUPER_ADMIN, GENERAL_MANAGER, FLEET_MANAGER, OPERATIONS_MANAGER,
-- BRANCH_MANAGER, ORG_CHAIR — ADMIN already existed). Until an actor
-- is actually assigned one of these types, these functions match
-- nobody (fails closed, not open).

create or replace function public.current_user_is_platform_admin()
returns boolean
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select exists (
    select 1
    from actors a
    where a.profile_id = public.get_current_profile_id()
      and a.type in ('SUPER_ADMIN', 'ADMIN')
      and a.status = 'active'
  );
$$;

create or replace function public.current_user_manages_profile(target_profile_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select exists (
    select 1
    from actors caller_actor
    join organization_members caller_om
      on caller_om.actor_id = caller_actor.id
    join organization_members target_om
      on target_om.organization_id = caller_om.organization_id
    join actors target_actor
      on target_actor.id = target_om.actor_id
      and target_actor.profile_id = target_profile_id
    where caller_actor.profile_id = public.get_current_profile_id()
      and caller_actor.status = 'active'
      and caller_actor.type in (
        'GENERAL_MANAGER', 'FLEET_MANAGER', 'OPERATIONS_MANAGER',
        'BRANCH_MANAGER', 'ORG_CHAIR'
      )
  );
$$;


-- ─────────────────────────────────────────────────────────
-- ACTOR ID RESOLUTION
-- ─────────────────────────────────────────────────────────

-- Primary: resolves the caller's active actor IDs from the
-- session-scoped profile. Replaces the old JWT-claim lookup —
-- there is no client JWT under the auth-service token model.
create or replace function public.get_cached_actor_ids()
returns uuid[]
language sql
stable
security definer
set search_path = public
as $$
  select coalesce(array_agg(a.id), '{}'::uuid[])
  from actors a
  where a.profile_id = public.get_current_profile_id()
    and a.status = 'active';
$$;

-- Fallback: resolves an arbitrary canonical profile_id → actor IDs.
-- Used by call sites that already have a profile_id in hand (e.g.
-- admin tooling looking up another user) rather than the caller's
-- own session. Does not touch identity_accounts — providers are
-- irrelevant once you have the canonical profile_id.
create or replace function public.get_actor_ids_for_user(profile_uuid uuid)
returns uuid[]
language sql
security definer
set search_path = public
stable
as $$
  select coalesce(array_agg(a.id), '{}'::uuid[])
  from actors a
  where a.profile_id = profile_uuid
    and a.status = 'active';
$$;


-- ─────────────────────────────────────────────────────────
-- FAILED ACCESS LOGGER
-- ─────────────────────────────────────────────────────────

create or replace function public.log_access_denied(
  p_actor_id uuid,
  p_action text,
  p_res_org uuid,
  p_res_branch uuid,
  p_res_dept uuid,
  p_reason text
) returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  insert into access_denied_log (
    actor_id, profile_id, action_attempted,
    resource_org, resource_branch, resource_dept,
    denial_reason
  ) values (
    p_actor_id, public.get_current_profile_id(), p_action,
    p_res_org, p_res_branch, p_res_dept,
    p_reason
  );
exception when others then
  -- Never let logging failure block the permission check
  null;
end;
$$;


-- ─────────────────────────────────────────────────────────
-- CORE PERMISSION ENGINE
-- ─────────────────────────────────────────────────────────
-- Accepts raw scope UUIDs. Does NOT look up resources.
-- Used by INSERT policies (where the row doesn't exist yet)
-- and by the resource-lookup wrapper below.

create or replace function public.can_actor_perform(
  actor_uuid uuid,
  action_text text,
  res_org uuid,
  res_branch uuid default null,
  res_dept uuid default null
) returns boolean
language plpgsql
security definer
set search_path = public
stable
as $$
declare
  has_deny boolean;
  has_allow boolean;
begin
  -- 1. Deny takes absolute precedence
  select exists(
    select 1 from public.my_permissions mp
    where mp.actor_id = actor_uuid
      and mp.action = action_text
      and mp.effect = 'deny'
      and public.scope_covers_resource(mp.level, mp.scope_id, res_org, res_branch, res_dept)
  ) into has_deny;

  if has_deny then
    perform public.log_access_denied(
      actor_uuid, action_text, res_org, res_branch, res_dept, 'explicit_deny'
    );
    return false;
  end if;

  -- 2. Check for allow (my_permissions already enforces
  --    JWT version, jurisdiction intersection, and actor filter)
  select exists(
    select 1 from public.my_permissions mp
    where mp.actor_id = actor_uuid
      and mp.action = action_text
      and mp.effect = 'allow'
      and public.scope_covers_resource(mp.level, mp.scope_id, res_org, res_branch, res_dept)
  ) into has_allow;

  if not has_allow then
    perform public.log_access_denied(
      actor_uuid, action_text, res_org, res_branch, res_dept, 'no_allow'
    );
  end if;

  return has_allow;
end;
$$;


-- ─────────────────────────────────────────────────────────
-- RESOURCE LOOKUP WRAPPER (for SELECT/UPDATE/DELETE)
-- ─────────────────────────────────────────────────────────
-- Resolves resource scope from its ID, then delegates to
-- can_actor_perform. Uses FOUND correctly.

create or replace function public.can_actor_perform_on_resource(
  actor_uuid uuid,
  action_text text,
  resource_type text,
  resource_id uuid
) returns boolean
language plpgsql
security definer
set search_path = public
stable
as $$
declare
  res_org uuid;
  res_branch uuid;
  res_dept uuid;
  resource_found boolean;
begin
  if resource_type = 'vehicles' then
    select organization_id, branch_id, department_id
    into res_org, res_branch, res_dept
    from vehicles where id = resource_id;
    resource_found := found;

  elsif resource_type = 'bookings' then
    select organization_id, branch_id, department_id
    into res_org, res_branch, res_dept
    from bookings where id = resource_id;
    resource_found := found;

  elsif resource_type = 'compliance_events' then
    select v.organization_id, v.branch_id, v.department_id
    into res_org, res_branch, res_dept
    from compliance_events ce
    join vehicles v on v.id = ce.vehicle_id
    where ce.id = resource_id;
    resource_found := found;

  elsif resource_type = 'reconciliation_events' then
    select v.organization_id, v.branch_id, v.department_id
    into res_org, res_branch, res_dept
    from reconciliation_events re
    join vehicles v on v.id = re.vehicle_id
    where re.id = resource_id;
    resource_found := found;

  else
    -- Unknown type → silent deny (no schema leak)
    return false;
  end if;

  if not resource_found then
    return false;  -- same response whether ID exists or not
  end if;

  return public.can_actor_perform(actor_uuid, action_text, res_org, res_branch, res_dept);
end;
$$;


-- ─────────────────────────────────────────────────────────
-- CONVENIENCE: current_user_can (SELECT/UPDATE/DELETE RLS)
-- ─────────────────────────────────────────────────────────

create or replace function public.current_user_can(
  action_text text,
  resource_type text,
  resource_id uuid
) returns boolean
language plpgsql
security definer
set search_path = public
stable
as $$
declare
  actor_ids uuid[];
  aid uuid;
begin
  actor_ids := public.get_cached_actor_ids();
  foreach aid in array actor_ids loop
    if public.can_actor_perform_on_resource(aid, action_text, resource_type, resource_id) then
      return true;
    end if;
  end loop;
  return false;
end;
$$;


-- ─────────────────────────────────────────────────────────
-- CONVENIENCE: current_user_can_in_scope (INSERT RLS)
-- ─────────────────────────────────────────────────────────
-- Accepts raw scope from the NEW row — no resource lookup.

create or replace function public.current_user_can_in_scope(
  action_text text,
  scope_org uuid,
  scope_branch uuid default null,
  scope_dept uuid default null
) returns boolean
language plpgsql
security definer
set search_path = public
stable
as $$
declare
  actor_ids uuid[];
  aid uuid;
begin
  actor_ids := public.get_cached_actor_ids();
  foreach aid in array actor_ids loop
    if public.can_actor_perform(aid, action_text, scope_org, scope_branch, scope_dept) then
      return true;
    end if;
  end loop;
  return false;
end;
$$;


-- ─────────────────────────────────────────────────────────
-- BOOTSTRAP SESSION (single RPC for frontend hydration)
-- ─────────────────────────────────────────────────────────
-- Resolves canonical profile once at the top via
-- get_current_profile_id(), then uses it throughout.

create or replace function public.bootstrap_session()
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  result jsonb;
  current_profile_id uuid;
begin
  current_profile_id := public.get_current_profile_id();

  select jsonb_build_object(
    'profile', (
      select jsonb_build_object(
        'id', p.id,
        'full_name', p.full_name,
        'company_name', p.company_name,
        'avatar_url', p.avatar_url,
        'website', p.website,
        'unsubscribed', p.unsubscribed,
        'permissions_version', p.permissions_version,
        'kyc_intent', p.kyc_intent,
        'kyc_status', p.kyc_status,
        'onboarding_status', p.onboarding_status

      )
      from profiles p where p.id = current_profile_id
    ),
    'actors', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', a.id, 'profile_id', a.profile_id,
        'type', a.type, 'status', a.status,
        'metadata', a.metadata, 'created_at', a.created_at
      ))
      from actors a
      where a.profile_id = current_profile_id and a.status = 'active'
    ), '[]'::jsonb),
    'jurisdictions', coalesce((
      select jsonb_agg(jsonb_build_object(
        'actor_id', aj.actor_id,
        'level', aj.level,
        'scope_id', aj.scope_id
      ))
      from actor_jurisdictions aj
      join actors a on a.id = aj.actor_id
      where a.profile_id = current_profile_id and a.status = 'active'
    ), '[]'::jsonb),
    'organization_memberships', coalesce((
      select jsonb_agg(jsonb_build_object(
        'organization_id', om.organization_id,
        'role', om.role,
        'org_name', o.name
      ))
      from organization_members om
      join actors a on a.id = om.actor_id
      join organizations o on o.id = om.organization_id
      where a.profile_id = current_profile_id and a.status = 'active'
    ), '[]'::jsonb),
    'policy_groups', coalesce((
      select jsonb_agg(jsonb_build_object(
        'group_name', pg.name,
        'level', apg.level,
        'scope_id', apg.scope_id
      ))
      from actor_policy_groups apg
      join policy_groups pg on pg.id = apg.group_id
      join actors a on a.id = apg.actor_id
      where a.profile_id = current_profile_id and a.status = 'active'
    ), '[]'::jsonb),
    'permissions', coalesce((
      select jsonb_agg(jsonb_build_object(
        'actor_id', mp.actor_id, 'action', mp.action,
        'effect', mp.effect, 'level', mp.level,
        'scope_id', mp.scope_id, 'source', mp.source
      ))
      from my_permissions mp
    ), '[]'::jsonb)
  ) into result;

  return result;
end;
$$;


-- ─────────────────────────────────────────────────────────
-- EFFECTIVE PERMISSIONS RPC
-- ─────────────────────────────────────────────────────────

create or replace function public.get_my_effective_permissions()
returns jsonb
language plpgsql
security definer
set search_path = public
stable
as $$
begin
  return coalesce(
    (select jsonb_agg(jsonb_build_object(
      'actor_id', mp.actor_id, 'action', mp.action,
      'effect', mp.effect, 'level', mp.level,
      'scope_id', mp.scope_id, 'source', mp.source
    ))
    from my_permissions mp),
    '[]'::jsonb
  );
end;
$$;


-- ─────────────────────────────────────────────────────────
-- CLIENT-FACING PROFILE ENRICHMENT
-- ─────────────────────────────────────────────────────────
-- Authorization check: caller must own the profile being updated.
-- Ownership is confirmed via get_current_profile_id() (the
-- session-scoped identity the auth-service resolved and set for
-- this transaction) — not by comparing a raw execution UUID
-- directly to the profile ID.
--
-- NOTE: profile + PASSENGER-actor bootstrap on signup is now owned
-- by the auth-service (Dgraph-backed), not a Postgres trigger. See
-- 00_extensions_domains.sql & 08_privileges.sql for the identity model
-- function participates in.

create or replace function public.create_profile(
  p_profile_id uuid,
  p_payload jsonb
) returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  _row public.profiles%rowtype;
begin
  if public.get_current_profile_id() is distinct from p_profile_id then
    raise exception 'permission denied: caller must match profile id';
  end if;

  update public.profiles set
    full_name = coalesce(p_payload->>'full_name', full_name),
    company_name = coalesce(p_payload->>'company_name', company_name),
    avatar_url = coalesce(p_payload->>'avatar_url', avatar_url),
    website = coalesce(p_payload->>'website', website),
    onboarding_status = coalesce(p_payload->>'onboarding_status', onboarding_status),
    kyc_intent = coalesce(p_payload->>'kyc_intent', kyc_intent),
    date_of_birth = coalesce((p_payload->>'date_of_birth')::date, date_of_birth),
    guardian_profile_id = coalesce((p_payload->>'guardian_profile_id')::uuid, guardian_profile_id),
    kyc_status = coalesce(p_payload->>'kyc_status', kyc_status),
    ballerine_case_id = coalesce(p_payload->>'ballerine_case_id', ballerine_case_id),
    phone = coalesce(p_payload->>'phone', phone),
    unsubscribed = coalesce((p_payload->>'unsubscribed')::boolean, unsubscribed),
    starting_locations = coalesce(p_payload->>'starting_locations', starting_locations),
    destinations = coalesce(p_payload->>'destinations', destinations),
    social_media_links = coalesce(p_payload->>'social_media_links', social_media_links),
    emergency_contacts = coalesce(p_payload->>'emergency_contacts', emergency_contacts),
    time_zone = coalesce(p_payload->>'time_zone', time_zone),
    working_hours_start = coalesce((p_payload->>'working_hours_start')::time, working_hours_start),
    working_hours_end = coalesce((p_payload->>'working_hours_end')::time, working_hours_end),
    updated_at = now(),
    highway_corridors = coalesce(
      (select array_agg(x) from jsonb_array_elements_text(coalesce(p_payload->'highway_corridors','[]'::jsonb)) x),
      highway_corridors
    ),
    routes_to_track = coalesce(
      (select array_agg(x) from jsonb_array_elements_text(coalesce(p_payload->'routes_to_track','[]'::jsonb)) x),
      routes_to_track
    ),
    preferred_vehicle_type = coalesce(
      (select array_agg(x) from jsonb_array_elements_text(coalesce(p_payload->'preferred_vehicle_type','[]'::jsonb)) x),
      preferred_vehicle_type
    ),
    languages_spoken = coalesce(
      (select array_agg(x) from jsonb_array_elements_text(coalesce(p_payload->'languages_spoken','[]'::jsonb)) x),
      languages_spoken
    )
  where id = p_profile_id
  returning * into _row;

  return to_jsonb(_row);
exception when others then
  raise warning 'create_profile failed for %: %', p_profile_id, sqlerrm;
  return jsonb_build_object('error', sqlerrm);
end;
$$;

grant execute on function public.create_profile(uuid, jsonb) to app_backend;


-- ─────────────────────────────────────────────────────────
-- INVITE REDEMPTION
-- ─────────────────────────────────────────────────────────
-- All profile FK writes use get_current_profile_id() to get
-- the caller's canonical profile_id from the session GUC.

create or replace function public.redeem_invite(invite_token uuid)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  tok invite_tokens%rowtype;
  new_actor_id uuid;
  default_group_id uuid;
  current_profile_id uuid;
begin
  current_profile_id := public.get_current_profile_id();

  select * into tok from invite_tokens where token = invite_token;

  if not found then
    raise exception 'Invalid or expired invite token';
  end if;
  if tok.used then
    raise exception 'Invalid or expired invite token';
  end if;
  if tok.expires_at < now() then
    raise exception 'Invalid or expired invite token';
  end if;

  -- Duplicate check
  if exists (
    select 1 from actors a
    join organization_members om on om.actor_id = a.id
    where a.profile_id = current_profile_id
      and a.type = tok.actor_type
      and om.organization_id = tok.organization_id
  ) then
    update invite_tokens
    set used = true, used_by = current_profile_id, used_at = now()
    where token = invite_token;
    return jsonb_build_object('status', 'already_exists', 'message', 'Role already assigned');
  end if;

  -- Create actor
  insert into actors (profile_id, type, status, metadata)
  values (current_profile_id, tok.actor_type, 'active',
    jsonb_build_object('invited_by_token', invite_token))
  returning id into new_actor_id;

  -- Org scope
  if tok.organization_id is not null then
    insert into organization_members (actor_id, organization_id, role)
    values (new_actor_id, tok.organization_id, 'member')
    on conflict do nothing;

    insert into actor_jurisdictions (actor_id, level, scope_id)
    values (new_actor_id, 'org', tok.organization_id)
    on conflict do nothing;

    select pg.id into default_group_id
    from policy_groups pg
    where pg.organization_id = tok.organization_id
      and pg.name = 'Default ' || tok.actor_type
    limit 1;

    if default_group_id is not null then
      insert into actor_policy_groups (actor_id, group_id, level, scope_id)
      values (new_actor_id, default_group_id, 'org', tok.organization_id)
      on conflict do nothing;
    end if;
  end if;

  update invite_tokens
  set used = true, used_by = current_profile_id, used_at = now()
  where token = invite_token;

  insert into audit_logs (event_type, actor_id, profile_id, performed_by, details)
  values ('INVITE_REDEEMED', new_actor_id, current_profile_id, current_profile_id,
    jsonb_build_object('invite_token', invite_token,
      'actor_type', tok.actor_type, 'organization_id', tok.organization_id));

  return jsonb_build_object('status', 'success', 'actor_id', new_actor_id,
    'actor_type', tok.actor_type, 'organization_id', tok.organization_id);
end;
$$;


-- ─────────────────────────────────────────────────────────
-- TRIGGER FUNCTIONS
-- ─────────────────────────────────────────────────────────

-- updated_at helper
create or replace function public.set_updated_at()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

-- org_news updated_at helper
create or replace function public.handle_org_news_updated_at()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

-- Audit logger
create or replace function public.log_permission_change()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  insert into audit_logs (event_type, actor_id, performed_by, target_table, target_id, details)
  values (
    tg_op,
    coalesce(new.actor_id, old.actor_id),
    public.get_current_profile_id(),
    tg_table_name,
    coalesce(new.id, old.id),
    jsonb_build_object(
      'old', case when tg_op != 'INSERT' then row_to_json(old) end,
      'new', case when tg_op != 'DELETE' then row_to_json(new) end
    )
  );
  return coalesce(new, old);
exception when others then
  raise warning 'Audit logging failed for % on %: %', tg_op, tg_table_name, sqlerrm;
  return coalesce(new, old);
end;
$$;

-- Version bump on permission changes
create or replace function public.bump_permissions_version()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  target_profile_id uuid;
begin
  select a.profile_id into target_profile_id
  from actors a
  where a.id = coalesce(
    case tg_table_name
      when 'actor_permissions'   then coalesce(new.actor_id, old.actor_id)
      when 'actor_policy_groups' then coalesce(new.actor_id, old.actor_id)
      when 'actor_jurisdictions' then coalesce(new.actor_id, old.actor_id)
      when 'delegated_authority' then coalesce(
        (row_to_json(new) ->> 'to_actor_id')::uuid,
        (row_to_json(old) ->> 'to_actor_id')::uuid
      )
      else null
    end
  );

  if target_profile_id is not null then
    update profiles
    set permissions_version = permissions_version + 1
    where id = target_profile_id;
  end if;

  return coalesce(new, old);
end;
$$;

-- federal_only enforcement on direct grants
create or replace function public.enforce_federal_only()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  is_federal_only boolean;
begin
  select p.federal_only into is_federal_only
  from permissions p where p.id = new.permission_id;

  if is_federal_only and new.level != 'federal' then
    raise exception 'Permission is federal-only and cannot be granted at % level', new.level;
  end if;
  return new;
end;
$$;

-- federal_only enforcement on policy groups
create or replace function public.enforce_federal_only_in_group()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  is_federal_only boolean;
  group_org uuid;
begin
  select p.federal_only into is_federal_only
  from permissions p where p.id = new.permission_id;

  if is_federal_only then
    select pg.organization_id into group_org
    from policy_groups pg where pg.id = new.group_id;

    if group_org is not null then
      raise exception 'Federal-only permission cannot be added to org-scoped policy group';
    end if;
  end if;
  return new;
end;
$$;

-- Cascading delegation revocation
create or replace function public.cascade_revoke_delegations()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if tg_op = 'DELETE' then
    update delegated_authority
    set revoked = true
    where from_actor_id = old.actor_id
      and permission_id = old.permission_id
      and revoked = false;
  end if;

  if tg_op = 'UPDATE' and new.effect = 'deny' and old.effect = 'allow' then
    update delegated_authority
    set revoked = true
    where from_actor_id = new.actor_id
      and permission_id = new.permission_id
      and revoked = false;
  end if;

  return coalesce(new, old);
end;
$$;


-- =========================================================
-- PASSENGER SEAT AVAILABILITY
-- =========================================================

create or replace function public.get_passenger_session_occupancy(
  p_vehicle_session_id uuid
)
returns integer
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_profile_id uuid;
  v_occupied integer;
begin
  v_profile_id := public.get_current_profile_id();

  if v_profile_id is null or not exists (
    select 1
    from public.actors a
    where a.profile_id = v_profile_id
      and a.type = 'PASSENGER'
      and a.status = 'active'
  ) then
    raise exception 'Active passenger access required'
      using errcode = '42501';
  end if;

  if not exists (
    select 1
    from public.vehicle_sessions vs
    join public.vehicles v on v.id = vs.vehicle_id
    where vs.id = p_vehicle_session_id
      and vs.status = 'active'
      and v.active is true
  ) then
    raise exception 'Active vehicle session not found'
      using errcode = '22023';
  end if;

  select count(*)::integer
  into v_occupied
  from public.booking_seats bs
  where bs.vehicle_session_id = p_vehicle_session_id
    and (
      bs.status = 'confirmed'
      or (
        bs.status = 'held'
        and bs.hold_expires_at > now()
      )
    );

  return v_occupied;
end;
$$;


-- =========================================================
-- SAFARICOM BOOKING PAYMENT SETTLEMENT
-- =========================================================

create or replace function public.settle_booking_payment(
  p_checkout_request_id text,
  p_result_code integer,
  p_result_desc text,
  p_amount numeric,
  p_mpesa_receipt text,
  p_callback_payload jsonb
)
returns text
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_payment public.booking_payments%rowtype;
  v_booking public.bookings%rowtype;
  v_seat_count integer;
  v_invalid_seat_count integer;
begin
  -- Lock the payment to prevent concurrent callback processing.
  select *
  into v_payment
  from public.booking_payments
  where checkout_request_id = p_checkout_request_id
  for update;

  if not found then
    return 'not_found';
  end if;

  if v_payment.status = 'completed' then
    return 'already_completed';
  end if;

  if v_payment.status = 'failed' then
    return 'already_failed';
  end if;

  -- Lock the associated booking.
  select *
  into v_booking
  from public.bookings
  where id = v_payment.booking_id
  for update;

  -- Handle a successful M-Pesa payment when the booking is inactive.
  if not found or v_booking.status <> 'pending' then
    if p_result_code = 0 then
      if p_amount is null
         or p_amount <> v_payment.amount
         or nullif(trim(p_mpesa_receipt), '') is null then
        return 'validation_failed';
      end if;

      update public.booking_payments
      set
        status = 'completed',
        mpesa_receipt = p_mpesa_receipt,
        result_code = p_result_code,
        result_desc = 'Payment received but booking is inactive; reconciliation required',
        callback_payload = coalesce(p_callback_payload, '{}'::jsonb),
        completed_at = now(),
        updated_at = now()
      where id = v_payment.id;
      insert into public.booking_payment_reconciliation (
        payment_id,
        reason,
        metadata
      ) values (
        v_payment.id,
        'payment_received_for_inactive_booking',
        jsonb_build_object(
          'amount', v_payment.amount,
          'checkout_request_id', v_payment.checkout_request_id,
          'merchant_request_id', v_payment.merchant_request_id,
          'mpesa_receipt', p_mpesa_receipt,
          'booking_status', coalesce(v_booking.status, 'missing'),
          'reconciled_at', now()
        )
      )
      on conflict (payment_id) do nothing;
      return 'reconciliation_required';
    end if;

    update public.booking_payments
    set
      status = 'failed',
      result_code = p_result_code,
      result_desc = 'Booking is no longer pending',
      callback_payload = coalesce(p_callback_payload, '{}'::jsonb),
      updated_at = now()
    where id = v_payment.id;

    return 'booking_inactive';
  end if;

  -- Lock all booking seats before inspecting their state.
  perform 1
  from public.booking_seats
  where booking_id = v_payment.booking_id
  for update;

  select
    count(*)::integer,
    count(*) filter (
      where status <> 'held'
         or hold_expires_at is null
         or hold_expires_at <= now()
    )::integer
  into v_seat_count, v_invalid_seat_count
  from public.booking_seats
  where booking_id = v_payment.booking_id;

  -- Successful M-Pesa callback.
  if p_result_code = 0 then
    if p_amount is null
       or p_amount <> v_payment.amount
       or nullif(trim(p_mpesa_receipt), '') is null then
      return 'validation_failed';
    end if;

    -- Payment succeeded, but the seats are no longer available.
    if v_seat_count = 0 or v_invalid_seat_count > 0 then
      update public.booking_payments
      set
        status = 'completed',
        mpesa_receipt = p_mpesa_receipt,
        result_code = p_result_code,
        result_desc = 'Payment received after seat hold expired; reconciliation required',
        callback_payload = coalesce(p_callback_payload, '{}'::jsonb),
        completed_at = now(),
        updated_at = now()
      where id = v_payment.id;

      update public.bookings
      set status = 'expired'
      where id = v_booking.id
        and status = 'pending';

      update public.booking_seats
      set
        status = 'released',
        released_at = coalesce(released_at, now()),
        hold_expires_at = now()
      where booking_id = v_booking.id
        and status = 'held';
      insert into public.booking_payment_reconciliation (
        payment_id,
        reason,
        metadata
      ) values (
        v_payment.id,
        'payment_received_for_inactive_booking',
        jsonb_build_object(
          'amount', v_payment.amount,
          'checkout_request_id', v_payment.checkout_request_id,
          'merchant_request_id', v_payment.merchant_request_id,
          'mpesa_receipt', p_mpesa_receipt,
          'booking_status', 'expired',
          'hold_expired_at', now(),
          'reconciled_at', now()
        )
      )
      on conflict (payment_id) do nothing;
      return 'reconciliation_required';
    end if;

    -- Payment and seat holds are valid. Confirm everything atomically.
    update public.booking_payments
    set
      status = 'completed',
      mpesa_receipt = p_mpesa_receipt,
      result_code = p_result_code,
      result_desc = p_result_desc,
      callback_payload = coalesce(p_callback_payload, '{}'::jsonb),
      completed_at = now(),
      updated_at = now()
    where id = v_payment.id;

    update public.bookings
    set status = 'confirmed'
    where id = v_booking.id
      and status = 'pending';

    update public.booking_seats
    set status = 'confirmed'
    where booking_id = v_booking.id
      and status = 'held';

    return 'completed';
  end if;

  -- Failed or cancelled M-Pesa payment.
  update public.booking_payments
  set
    status = 'failed',
    result_code = p_result_code,
    result_desc = p_result_desc,
    callback_payload = coalesce(p_callback_payload, '{}'::jsonb),
    updated_at = now()
  where id = v_payment.id;

  update public.bookings
  set status = 'cancelled'
  where id = v_booking.id
    and status = 'pending';

  update public.booking_seats
  set
    status = 'released',
    released_at = coalesce(released_at, now()),
    hold_expires_at = now()
  where booking_id = v_booking.id
    and status = 'held';

  return 'failed';
end;
$$;


create or replace function public.mark_booking_payment_accepted(
  p_payment_id uuid,
  p_checkout_request_id text,
  p_merchant_request_id text
)
returns text
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_payment public.booking_payments%rowtype;
  v_booking_status text;
  v_seat_count integer;
  v_non_held_count integer;
  v_expired_count integer;
begin
  if nullif(trim(p_checkout_request_id), '') is null then
    return 'invalid_checkout_id';
  end if;

  -- Serialize acceptance against callback and initiation-failure processing.
  select *
  into v_payment
  from public.booking_payments
  where id = p_payment_id
  for update;

  if not found then
    return 'not_found';
  end if;

  if v_payment.status <> 'pending' then
    return 'payment_not_pending';
  end if;

  if v_payment.checkout_request_id is not null then
    if v_payment.checkout_request_id = p_checkout_request_id then
      return 'already_accepted';
    end if;

    return 'checkout_conflict';
  end if;

  -- Verify ownership and lock the booking.
  -- Do not require pending status yet. Safaricom may have accepted
  -- the request even if the booking has since become inactive.
  select b.status
  into v_booking_status
  from public.bookings b
  join public.actors a
    on a.id = b.passenger_actor_id
  where b.id = v_payment.booking_id
    and a.profile_id = public.get_current_profile_id()
    and a.type = 'PASSENGER'
    and a.status = 'active'
  for update of b;

  if not found then
    return 'not_authorized_or_booking_missing';
  end if;

  -- Lock seats before inspecting their state.
  perform 1
  from public.booking_seats
  where booking_id = v_payment.booking_id
  for update;

  select
    count(*)::integer,
    count(*) filter (
      where status <> 'held'
    )::integer,
    count(*) filter (
      where hold_expires_at is null
         or hold_expires_at <= now()
    )::integer
  into v_seat_count, v_non_held_count, v_expired_count
  from public.booking_seats
  where booking_id = v_payment.booking_id;

  -- Always persist the provider identifiers once Safaricom accepted.
  -- This lets the callback locate the payment even when seats expired.
  update public.booking_payments
  set
    checkout_request_id = p_checkout_request_id,
    merchant_request_id = p_merchant_request_id,
    updated_at = now()
  where id = v_payment.id;

  -- The payment is now traceable, but the seats cannot be extended.
  if v_booking_status <> 'pending'
     or v_seat_count = 0
     or v_non_held_count > 0
     or v_expired_count > 0 then
    return 'accepted_but_expired';
  end if;

  -- Five-minute payment window, measured from acceptance recording.
  update public.booking_seats
  set hold_expires_at = now() + interval '5 minutes'
  where booking_id = v_payment.booking_id
    and status = 'held';

  return 'accepted';
end;
$$;

create or replace function public.fail_booking_payment_initiation(
  p_payment_id uuid,
  p_reason text
)
returns text
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_payment public.booking_payments%rowtype;
begin
  select *
  into v_payment
  from public.booking_payments
  where id = p_payment_id
  for update;

  if not found then
    return 'not_found';
  end if;

  if v_payment.status <> 'pending' then
    return 'payment_not_pending';
  end if;

  if v_payment.checkout_request_id is not null then
    return 'already_accepted';
  end if;

  perform 1
  from public.bookings b
  join public.actors a
    on a.id = b.passenger_actor_id
  where b.id = v_payment.booking_id
    and b.status = 'pending'
    and a.profile_id = public.get_current_profile_id()
    and a.type = 'PASSENGER'
    and a.status = 'active';

  if not found then
    return 'not_authorized_or_booking_inactive';
  end if;

  update public.booking_payments
  set
    status = 'failed',
    result_desc = left(coalesce(nullif(trim(p_reason), ''), 'STK initiation failed'), 500),
    updated_at = now()
  where id = v_payment.id;

  update public.bookings
  set status = 'cancelled'
  where id = v_payment.booking_id
    and status = 'pending';

  update public.booking_seats
  set
    status = 'released',
    released_at = now(),
    hold_expires_at = now()
  where booking_id = v_payment.booking_id
    and status = 'held';

  return 'failed';
end;
$$;


-- Mark the point at which the application is about to contact Safaricom.
-- Must run before mpesa.stkPush().
create or replace function public.mark_booking_payment_initiation_started(
  p_payment_id uuid
)
returns text
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_payment public.booking_payments%rowtype;
  v_booking_status text;
  v_seat_count integer;
  v_invalid_seat_count integer;
begin
  select *
  into v_payment
  from public.booking_payments
  where id = p_payment_id
  for update;

  if not found then
    return 'not_found';
  end if;

  if v_payment.status <> 'pending' then
    return 'payment_not_pending';
  end if;

  if v_payment.checkout_request_id is not null then
    return 'already_accepted';
  end if;

  if v_payment.initiation_started_at is not null then
    return 'already_started';
  end if;

  select b.status
  into v_booking_status
  from public.bookings b
  join public.actors a
    on a.id = b.passenger_actor_id
  where b.id = v_payment.booking_id
    and a.profile_id = public.get_current_profile_id()
    and a.type = 'PASSENGER'
    and a.status = 'active'
  for update of b;

  if not found then
    return 'not_authorized_or_booking_missing';
  end if;

  if v_booking_status <> 'pending' then
    return 'booking_inactive';
  end if;

  perform 1
  from public.booking_seats
  where booking_id = v_payment.booking_id
  for update;

  select
    count(*)::integer,
    count(*) filter (
      where status <> 'held'
         or hold_expires_at is null
         or hold_expires_at <= now()
    )::integer
  into v_seat_count, v_invalid_seat_count
  from public.booking_seats
  where booking_id = v_payment.booking_id;

  if v_seat_count = 0 or v_invalid_seat_count > 0 then
    return 'hold_expired';
  end if;

  update public.booking_payments
  set
    initiation_started_at = now(),
    updated_at = now()
  where id = v_payment.id;

  return 'started';
end;
$$;


-- Expire only bookings whose payment initiation never started.
-- Initiated payments are deliberately excluded because Safaricom
-- may have accepted a request even if the application lost its response.
create or replace function public.expire_uninitiated_booking_payments(
  p_limit integer default 100
)
returns integer
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_payment public.booking_payments%rowtype;
  v_booking_status text;
  v_expired_count integer := 0;
begin
  if p_limit is null or p_limit < 1 or p_limit > 1000 then
    raise exception 'p_limit must be between 1 and 1000';
  end if;

  for v_payment in
    select *
    from public.booking_payments
    where status = 'pending'
      and initiation_started_at is null
      and created_at <= now() - interval '60 seconds'
    order by created_at
    for update skip locked
    limit p_limit
  loop
    -- Lock booking after payment, matching the payment lifecycle
    -- functions' lock order.
    select status
    into v_booking_status
    from public.bookings
    where id = v_payment.booking_id
    for update;

    -- Do not expire or release seats for a booking that has
    -- already transitioned out of pending.
    if not found or v_booking_status <> 'pending' then
      continue;
    end if;

    update public.booking_payments

    set
      status = 'failed',
      result_desc = 'Booking expired before payment initiation',
      updated_at = now()
    where id = v_payment.id
      and status = 'pending'
      and initiation_started_at is null;

    if not found then
      continue;
    end if;

    update public.bookings
    set status = 'expired'
    where id = v_payment.booking_id
      and status = 'pending';

    update public.booking_seats
    set
      status = 'released',
      released_at = coalesce(released_at, now()),
      hold_expires_at = now()
    where booking_id = v_payment.booking_id
      and status = 'held';

    v_expired_count := v_expired_count + 1;
  end loop;

  return v_expired_count;
end;
$$;


create or replace function public.expire_initiated_booking_payment_holds(
  p_limit integer default 100
)
returns integer
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_payment public.booking_payments%rowtype;
  v_booking_status text;
  v_expired_count integer := 0;
begin
  if p_limit is null or p_limit < 1 or p_limit > 1000 then
    raise exception 'p_limit must be between 1 and 1000';
  end if;

  for v_payment in
    select bp.*
    from public.booking_payments bp
    where bp.status = 'pending'
      and bp.initiation_started_at is not null
      and exists (
        select 1
        from public.booking_seats bs
        where bs.booking_id = bp.booking_id
          and bs.status = 'held'
      )
      and not exists (
        select 1
        from public.booking_seats bs
        where bs.booking_id = bp.booking_id
          and bs.status = 'held'
          and bs.hold_expires_at > now()
      )
    order by bp.created_at
    limit p_limit
    for update of bp skip locked
  loop
    -- Lock booking after payment.
    select b.status
    into v_booking_status
    from public.bookings b
    where b.id = v_payment.booking_id
    for update;

    if not found or v_booking_status <> 'pending' then
      continue;
    end if;

    -- Lock seats and recheck their deadlines after acquiring locks.
    perform 1
    from public.booking_seats
    where booking_id = v_payment.booking_id
    for update;

    if not exists (
      select 1
      from public.booking_seats
      where booking_id = v_payment.booking_id
        and status = 'held'
    ) then
      continue;
    end if;

    if exists (
      select 1
      from public.booking_seats
      where booking_id = v_payment.booking_id
        and status = 'held'
        and hold_expires_at > now()
    ) then
      continue;
    end if;

    -- Expire the reservation, not the unresolved payment.
    update public.bookings
    set status = 'expired'
    where id = v_payment.booking_id
      and status = 'pending';

    if not found then
      continue;
    end if;

    update public.booking_seats
    set
      status = 'released',
      released_at = coalesce(released_at, now()),
      hold_expires_at = now()
    where booking_id = v_payment.booking_id
      and status = 'held';

    -- An initiated payment without a CheckoutRequestID cannot be
    -- correlated with the normal callback inbox. Preserve it for
    -- manual reconciliation without declaring the payment failed.
    if v_payment.checkout_request_id is null then
      insert into public.booking_payment_reconciliation (
        payment_id,
        reason,
        metadata
      )
      values (
        v_payment.id,
        'checkout_id_missing',
        jsonb_build_object(
          'amount', v_payment.amount,
          'merchant_request_id', v_payment.merchant_request_id,
          'initiation_started_at', v_payment.initiation_started_at,
          'hold_expired_at', now()
        )
      )
      on conflict (payment_id) do nothing;
    end if;

    v_expired_count := v_expired_count + 1;

  end loop;

  return v_expired_count;
end;
$$;


-- Record a Safaricom callback before attempting payment settlement.
-- Duplicate CheckoutRequestIDs never overwrite the original payload.
create or replace function public.record_mpesa_callback(
  p_checkout_request_id text,
  p_callback_payload jsonb
)
returns text
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if nullif(trim(p_checkout_request_id), '') is null
     or p_callback_payload is null
     or jsonb_typeof(p_callback_payload) <> 'object'
     or p_callback_payload->>'CheckoutRequestID' <> p_checkout_request_id
     or not (p_callback_payload ? 'ResultCode') then
    return 'invalid_callback';
  end if;

  insert into public.mpesa_callback_inbox (
    checkout_request_id,
    callback_payload
  )
  values (
    p_checkout_request_id,
    p_callback_payload
  )
  on conflict (checkout_request_id) do nothing;

  if not found then
    return 'duplicate';
  end if;

  return 'recorded';
end;
$$;


-- Process one durable callback.
-- A callback arriving before payment registration remains pending.
create or replace function public.process_mpesa_callback(
  p_checkout_request_id text
)
returns text
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_inbox public.mpesa_callback_inbox%rowtype;
  v_payload jsonb;
  v_result_code integer;
  v_result_desc text;
  v_amount numeric;
  v_receipt text;
  v_amount_text text;
  v_settlement text;
begin
  select *
  into v_inbox
  from public.mpesa_callback_inbox
  where checkout_request_id = p_checkout_request_id
  for update;

  if not found then
    return 'not_found';
  end if;

  if v_inbox.status = 'processed' then
    return 'already_processed';
  end if;

  if v_inbox.status = 'needs_review' then
    return 'needs_review';
  end if;

  update public.mpesa_callback_inbox
  set
    attempts = attempts + 1,
    last_attempt_at = now(),
    last_error = null
  where checkout_request_id = p_checkout_request_id;

  v_payload := v_inbox.callback_payload;

  if v_payload->>'CheckoutRequestID' <> p_checkout_request_id
     or coalesce(v_payload->>'ResultCode', '') !~ '^-?[0-9]+$' then
    update public.mpesa_callback_inbox
    set
      status = 'needs_review',
      last_error = 'Malformed callback fields'
    where checkout_request_id = p_checkout_request_id;

    return 'invalid_callback';
  end if;

  v_result_code := (v_payload->>'ResultCode')::integer;
  v_result_desc := coalesce(v_payload->>'ResultDesc', 'Unknown');

  -- Metadata must be an object containing an array of items.
  -- Failed STK callbacks may legitimately omit CallbackMetadata.
  if v_payload ? 'CallbackMetadata' then
    if jsonb_typeof(v_payload->'CallbackMetadata') <> 'object'
       or (
         v_payload->'CallbackMetadata' ? 'Item'
         and jsonb_typeof(
           v_payload->'CallbackMetadata'->'Item'
         ) <> 'array'
       ) then
      update public.mpesa_callback_inbox
      set
        status = 'needs_review',
        settlement_result = 'invalid_callback',
        last_error = 'Malformed callback metadata'
      where checkout_request_id = p_checkout_request_id;

      return 'invalid_callback';
    end if;
  end if;

  select item->>'Value'
  into v_amount_text
  from jsonb_array_elements(
    coalesce(v_payload->'CallbackMetadata'->'Item', '[]'::jsonb)
  ) as item
  where item->>'Name' = 'Amount'
  limit 1;

  if v_amount_text ~ '^[0-9]+(\.[0-9]+)?$' then
    v_amount := v_amount_text::numeric;
  else
    v_amount := null;
  end if;

  select item->>'Value'
  into v_receipt
  from jsonb_array_elements(
    coalesce(v_payload->'CallbackMetadata'->'Item', '[]'::jsonb)
  ) as item
  where item->>'Name' = 'MpesaReceiptNumber'
  limit 1;

  v_settlement := public.settle_booking_payment(
    p_checkout_request_id,
    v_result_code,
    v_result_desc,
    v_amount,
    v_receipt,
    v_payload
  );

  if v_settlement = 'not_found' then
    -- Acceptance may not have persisted the CheckoutRequestID yet.
    -- Keep the inbox row pending for another processing attempt.
    update public.mpesa_callback_inbox
    set last_error = 'Payment not registered yet'
    where checkout_request_id = p_checkout_request_id;

    return 'pending_payment_registration';
  end if;

  if v_settlement = 'validation_failed' then
    update public.mpesa_callback_inbox
    set
      status = 'needs_review',
      settlement_result = v_settlement,
      last_error = 'Payment amount or receipt validation failed'
    where checkout_request_id = p_checkout_request_id;

    return 'needs_review';
  end if;

  update public.mpesa_callback_inbox
  set
    status = 'processed',
    settlement_result = v_settlement,
    processed_at = now(),
    last_error = null
  where checkout_request_id = p_checkout_request_id;

  return v_settlement;

exception
  when others then
    update public.mpesa_callback_inbox
    set
      attempts = attempts + 1,
      last_attempt_at = now(),
      last_error = left(sqlerrm, 1000)
    where checkout_request_id = p_checkout_request_id;

    return 'processing_error';
end;
$$;


-- Retry callbacks that arrived before payment registration or whose
-- previous processing attempt encountered a transient database error.
create or replace function public.process_pending_mpesa_callbacks(
  p_limit integer default 100
)
returns integer
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_checkout_request_id text;
  v_attempted integer := 0;
begin
  if p_limit is null or p_limit < 1 or p_limit > 1000 then
    raise exception 'p_limit must be between 1 and 1000';
  end if;

  for v_checkout_request_id in
    select checkout_request_id
    from public.mpesa_callback_inbox
    where status = 'pending'
      and (
        last_attempt_at is null
        or last_attempt_at <= now() - interval '30 seconds'
      )
    order by received_at
    for update skip locked
    limit p_limit
  loop
    perform public.process_mpesa_callback(v_checkout_request_id);
    v_attempted := v_attempted + 1;
  end loop;

  return v_attempted;
end;
$$;

create or replace function public.release_expired_session_seats(
  p_vehicle_session_id uuid
)
returns integer
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_profile_id uuid;
  v_released integer;
begin
  v_profile_id := public.get_current_profile_id();

  if v_profile_id is null or not exists (
    select 1
    from public.actors a
    where a.profile_id = v_profile_id
      and a.type = 'PASSENGER'
      and a.status = 'active'
  ) then
    raise exception 'Active passenger access required'
      using errcode = '42501';
  end if;

  if not exists (
    select 1
    from public.vehicle_sessions vs
    join public.vehicles v on v.id = vs.vehicle_id
    where vs.id = p_vehicle_session_id
      and vs.status = 'active'
      and v.active is true
  ) then
    raise exception 'Active vehicle session not found'
      using errcode = '22023';
  end if;

  update public.booking_seats
  set
    status = 'released',
    released_at = coalesce(released_at, now()),
    hold_expires_at = now()
  where vehicle_session_id = p_vehicle_session_id
    and status = 'held'
    and hold_expires_at <= now();

  get diagnostics v_released = row_count;
  return v_released;
end;
$$;

-- ============================================================
-- M-PESA RECONCILIATION DLQ: CONTROLLED ADMIN LIFECYCLE
-- ============================================================

create or replace function public.prevent_audit_log_mutation()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  raise exception 'Audit log records are immutable';
end;
$$;

create or replace function public.transition_booking_payment_reconciliation(
  p_reconciliation_id uuid,
  p_action text,
  p_note text,
  p_actor_id uuid,
  p_profile_id uuid
)
returns jsonb
language plpgsql
security definer
set search_path = public
set row_security = off
as $$
declare
  v_record public.booking_payment_reconciliation%rowtype;
  v_new_status text;
  v_event_type text;
begin
  -- Mandatory, bounded investigation note.
  if p_note is null or length(btrim(p_note)) = 0 then
    raise exception 'An investigation note is required'
      using errcode = '22023';
  end if;

  if length(p_note) > 4000 then
    raise exception 'Investigation note cannot exceed 4000 characters'
      using errcode = '22023';
  end if;

  -- Ensure the supplied profile matches the authenticated session profile.
  if p_profile_id is distinct from public.get_current_profile_id() then
    raise exception 'Authenticated profile mismatch'
      using errcode = '42501';
  end if;

  -- The actor must be an active SUPER_ADMIN belonging to
  -- the authenticated profile supplied by the trusted server.
  if not exists (
    select 1
    from public.actors a
    where a.id = p_actor_id
      and a.profile_id = p_profile_id
      and a.type = 'SUPER_ADMIN'
      and a.status = 'active'
  ) then
    raise exception 'Active SUPER_ADMIN context required'
      using errcode = '42501';
  end if;

  -- Serialize concurrent attempts against this exception.
  select *
  into v_record
  from public.booking_payment_reconciliation
  where id = p_reconciliation_id
  for update;

  if not found then
    raise exception 'Reconciliation record not found'
      using errcode = 'P0002';
  end if;

  case p_action
    when 'claim' then
      if v_record.status <> 'pending' then
        raise exception 'Only pending records can be claimed'
          using errcode = '55000';
      end if;

      v_new_status := 'investigating';
      v_event_type := 'MPESA_RECONCILIATION_CLAIMED';

    when 'resolve' then
      if v_record.status <> 'investigating' then
        raise exception 'Only investigating records can be resolved'
          using errcode = '55000';
      end if;

      v_new_status := 'resolved';
      v_event_type := 'MPESA_RECONCILIATION_RESOLVED';

    when 'unrecoverable' then
      if v_record.status <> 'investigating' then
        raise exception 'Only investigating records can be marked unrecoverable'
          using errcode = '55000';
      end if;

      v_new_status := 'unrecoverable';
      v_event_type := 'MPESA_RECONCILIATION_UNRECOVERABLE';

    else
      raise exception 'Unsupported reconciliation action'
        using errcode = '22023';
  end case;

  -- This update is intentionally restricted to the DLQ row.
  -- It does not settle payments, confirm bookings, or touch seats.
  update public.booking_payment_reconciliation
  set
    status = v_new_status,
    updated_at = now(),
    resolved_at = case
      when v_new_status in ('resolved', 'unrecoverable') then now()
      else null
    end
  where id = p_reconciliation_id;

  -- The audit insert and state transition share this transaction.
  insert into public.audit_logs (
    event_type,
    actor_id,
    profile_id,
    performed_by,
    target_table,
    target_id,
    details
  )
  values (
    v_event_type,
    p_actor_id,
    p_profile_id,
    p_profile_id,
    'booking_payment_reconciliation',
    p_reconciliation_id,
    jsonb_build_object(
      'payment_id', v_record.payment_id,
      'reason', v_record.reason,
      'previous_status', v_record.status,
      'new_status', v_new_status,
      'note', btrim(p_note),
      'recorded_at', now()
    )
  );

  return jsonb_build_object(
    'success', true,
    'reconciliation_id', p_reconciliation_id,
    'previous_status', v_record.status,
    'status', v_new_status
  );
end;
$$;

