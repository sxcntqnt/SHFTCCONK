
/**
 * src/routes/auth/callback/+server.ts
 *
 * AUTH CALLBACK
 *
 * Provider-aware authentication callback for Supabase and internal auth.
 *
 * RESPONSIBILITIES
 *   1. Validate the authenticated user.
 *   2. Redeem an invitation when present.
 *   3. Bootstrap the user's domain session.
 *   4. Track successful authentication and incomplete onboarding resumption.
 *   5. Resolve the correct application or onboarding destination.
 *
 * ANALYTICS
 *   - Uses the authenticated user's UUID as the PostHog distinct ID.
 *   - Never sends email, phone, profile IDs, or KYC identifiers.
 *   - Analytics failures must never interrupt authentication or routing.
 *
 * INTERNAL AUTH
 *   Authentication and profile synchronization are performed by earlier
 *   hooks. Database operations use withProfileContext(), not Supabase.
 */

import { redirect } from "@sveltejs/kit"
import { isAuthApiError } from "@supabase/supabase-js"
import type { RequestHandler } from "./$types"
import type { TransactionSql } from "postgres"
import { env } from "$env/dynamic/private"

import { withProfileContext } from "$lib/server/pg"
import { logger } from "$lib/utils/logger"
import { trackOnboarding } from "$lib/server/onboarding-analytics"


export const GET: RequestHandler = async ({ url, locals }) => {
  const isInternal = env.AUTH_PROVIDER === "internal"

  return isInternal
    ? handleInternalCallback(url, locals)
    : handleSupabaseCallback(url, locals)
}


/* ============================================================
   SUPABASE PROVIDER PATH
============================================================ */

async function handleSupabaseCallback(
  url: URL,
  locals: App.Locals,
): Promise<Response> {
  const { supabase } = locals

  const code = url.searchParams.get("code")
  const inviteToken = url.searchParams.get("invite")
  const next = url.searchParams.get("next")

  // 1. Exchange authorization code for a Supabase session.
  if (code) {
    try {
      const { error } = await supabase.auth.exchangeCodeForSession(code)

      if (error) throw error
    } catch (err) {
      if (isAuthApiError(err)) {
        const params = new URLSearchParams({ verified: "true" })

        if (inviteToken) params.set("invite", inviteToken)
        if (next) params.set("next", next)

        redirect(303, `/login/sign_in?${params.toString()}`)
      }

      logger.error("[auth/callback:supabase] Code exchange failed", {
        error: err instanceof Error ? err.message : String(err),
      })

      redirect(303, "/auth/auth-code-error")
    }
  }

  // 2. Validate the resulting session with Supabase.
  const {
    data: { user },
    error: userError,
  } = await supabase.auth.getUser()

  if (userError || !user) {
    logger.warn("[auth/callback:supabase] No valid authenticated user", {
      error: userError?.message,
    })

    redirect(303, "/login/sign_in?error=session_expired")
  }

  // 3. Redeem invitation and bootstrap the domain session.
  const { inviteRedeemed, inviteResult } =
    await redeemInviteSupabase(supabase, inviteToken)

  const bootstrapData = await bootstrapSessionSupabase(supabase)

  // 4. Track authentication after successful session bootstrap.
  trackCallbackAnalytics(user.id, bootstrapData, "supabase")

  // 5. Preserve explicitly requested safe local destinations.
  if (next && !inviteRedeemed) {
    redirect(303, sanitizeRedirect(next))
  }

  // 6. Resolve the destination using the shared routing contract.
  redirect(
    303,
    resolveDestination(bootstrapData, {
      inviteRedeemed,
      inviteResult,
      inviteToken,
      next,
    }),
  )
}


/* ============================================================
   INTERNAL PROVIDER PATH
============================================================ */

async function handleInternalCallback(
  url: URL,
  locals: App.Locals,
): Promise<Response> {
  const inviteToken = url.searchParams.get("invite")
  const next = url.searchParams.get("next")

  // 1. authHandle must have validated the internal user.
  const internalUser = locals.auth.user

  if (!internalUser?.id) {
    logger.error("[auth/callback:internal] Missing authenticated user", {
      reason: "auth_handle_not_resolved",
    })

    redirect(303, "/login/sign_in?error=session_missing")
  }

  // 2. sessionSyncHandle must have resolved the canonical profile.
  const { profileId } = locals

  if (!profileId) {
    logger.error("[auth/callback:internal] Missing profile identity", {
      userId: internalUser.id,
      reason: "session_sync_not_resolved",
    })

    redirect(303, "/auth/auth-code-error")
  }

  // 3. Redeem the invitation and bootstrap the domain session.
  //
  // Keep these as separate transactions. A bootstrap failure must not
  // roll back an invitation that was successfully redeemed.
  const { inviteRedeemed, inviteResult } = await withProfileContext(
    profileId,
    (tx) => redeemInviteInternal(tx, inviteToken),
  )

  const bootstrapData = await withProfileContext(
    profileId,
    (tx) => bootstrapSessionInternal(tx),
  )

  // 4. Track authentication using the internal authenticated UUID.
  trackCallbackAnalytics(
    internalUser.id,
    bootstrapData,
    "internal",
  )

  // 5. Preserve explicitly requested safe local destinations.
  if (next && !inviteRedeemed) {
    redirect(303, sanitizeRedirect(next))
  }

  // 6. Resolve the destination using the shared routing contract.
  redirect(
    303,
    resolveDestination(bootstrapData, {
      inviteRedeemed,
      inviteResult,
      inviteToken,
      next,
    }),
  )
}


/* ============================================================
   CALLBACK ANALYTICS
============================================================ */

/**
 * Tracks successful authentication and onboarding resumption.
 *
 * A user is considered to have an existing onboarding journey when
 * an intent or KYC status has already been recorded.
 *
 * A completed profile must never emit onboarding_resumed.
 */
function trackCallbackAnalytics(
  userId: string,
  session: BootstrapPayload,
  provider: "supabase" | "internal",
): void {
  trackOnboarding(userId, "user_signed_in", {
    source: `auth_callback_${provider}`,
  })

  const profile = session.profile

  if (!profile) return

  const isOnboardingIncomplete =
    profile.onboarding_status !== "ACTIVE"

  const hasExistingJourney =
    Boolean(profile.kyc_intent) ||
    Boolean(profile.kyc_status)

  if (!isOnboardingIncomplete || !hasExistingJourney) {
    return
  }

  trackOnboarding(userId, "onboarding_resumed", {
    intent: profile.kyc_intent ?? "unknown",
    stage: resolveOnboardingStage(profile),
    source: `auth_callback_${provider}`,
  })
}

function resolveOnboardingStage(
  profile: NonNullable<BootstrapPayload["profile"]>,
): string {
  if (profile.kyc_status === "rejected") return "kyc_retry"
  if (profile.kyc_status === "pending") return "kyc_pending"

  if (profile.kyc_status === "approved") {
    return "profile_completion"
  }

  if (profile.kyc_intent) return "intent_selected"

  return "entry"
}


/* ============================================================
   HELPERS — SUPABASE PATH
============================================================ */

async function redeemInviteSupabase(
  client: App.Locals["supabase"],
  inviteToken: string | null,
): Promise<{
  inviteRedeemed: boolean
  inviteResult: InviteResult | null
}> {
  if (!inviteToken) {
    return {
      inviteRedeemed: false,
      inviteResult: null,
    }
  }

  const { data, error } = await client.rpc("redeem_invite", {
    invite_token: inviteToken,
  })

  if (error) {
    logger.warn("[auth/callback] Invite redemption failed", {
      error: error.message,
    })

    return {
      inviteRedeemed: false,
      inviteResult: null,
    }
  }

  const inviteResult = data as InviteResult | null

  return {
    inviteRedeemed: inviteResult?.status === "success",
    inviteResult,
  }
}


async function bootstrapSessionSupabase(
  client: App.Locals["supabase"],
): Promise<BootstrapPayload> {
  const { data, error } = await client.rpc("bootstrap_session")

  if (error || !data) {
    logger.error("[auth/callback:supabase] Session bootstrap failed", {
      error: error?.message ?? "No bootstrap data returned",
    })

    redirect(303, "/app/dashboard")
  }

  return data as BootstrapPayload
}


/* ============================================================
   HELPERS — INTERNAL PATH
============================================================ */

async function redeemInviteInternal(
  tx: TransactionSql,
  inviteToken: string | null,
): Promise<{
  inviteRedeemed: boolean
  inviteResult: InviteResult | null
}> {
  if (!inviteToken) {
    return {
      inviteRedeemed: false,
      inviteResult: null,
    }
  }

  try {
    const [row] = await tx<{ result: InviteResult | null }[]>`
      select public.redeem_invite(${inviteToken}::uuid) as result
    `

    const inviteResult = row?.result ?? null

    return {
      inviteRedeemed: inviteResult?.status === "success",
      inviteResult,
    }
  } catch (err) {
    logger.warn("[auth/callback] Invite redemption failed", {
      error: err instanceof Error ? err.message : String(err),
    })

    return {
      inviteRedeemed: false,
      inviteResult: null,
    }
  }
}


async function bootstrapSessionInternal(
  tx: TransactionSql,
): Promise<BootstrapPayload> {
  try {
    const [row] = await tx<{ result: BootstrapPayload }[]>`
      select public.bootstrap_session() as result
    `

    if (!row?.result) {
      throw new Error("bootstrap_session() returned no data")
    }

    return row.result
  } catch (err) {
    logger.error("[auth/callback:internal] Session bootstrap failed", {
      error: err instanceof Error ? err.message : String(err),
    })

    redirect(303, "/app/dashboard")
  }
}


/* ============================================================
   ROUTING
============================================================ */

/**
 * Resolves the onboarding destination for passenger self-registration.
 *
 * KYC approval is not sufficient for profile completion.
 * An active passenger actor must exist before create_profile is allowed.
 */
function resolvePassengerOnboardingDestination(
  profile: NonNullable<BootstrapPayload["profile"]>,
  hasActivePassengerActor: boolean,
): string | null {
  const intent = profile.kyc_intent

  if (!intent) return "/onboarding"

  if (profile.onboarding_status === "ACTIVE") {
    return null
  }

  if (intent !== "passenger") {
    return `/onboarding/${intent}`
  }

  switch (profile.kyc_status) {
    case "pending":
      return `/onboarding/${intent}/pending`

    case "approved":
      return hasActivePassengerActor
        ? `/onboarding/${intent}/create_profile`
        : `/onboarding/${intent}/pending`

    case "rejected":
    case "failed":
      return `/onboarding/${intent}?retry=true`

    default:
      return `/onboarding/${intent}`
  }
}


function resolveDestination(
  session: BootstrapPayload,
  ctx: RoutingContext,
): string {
  if (!session.profile) return "/onboarding"

  const {
    profile,
    actors,
    organization_memberships: orgs,
    permissions,
  } = session

  const activeActors = actors.filter(
    (actor) => actor.status === "active",
  )

  const actorTypes = new Set(
    activeActors.map((actor) => actor.type),
  )

  const profileIncomplete =
    !profile.full_name ||
    profile.full_name.trim() === "User"

  // 1. Preserve invitation and organization onboarding.
  if (ctx.inviteRedeemed && ctx.inviteResult) {
    if (profileIncomplete) {
      return `/onboarding/${profile.kyc_intent ?? "passenger"}/create_profile`
    }

    const inviteOrgId = ctx.inviteResult.organization_id

    if (inviteOrgId) {
      return `/org/${inviteOrgId}/dashboard`
    }

    if (orgs.length === 1) {
      return `/org/${orgs[0].organization_id}/dashboard`
    }

    if (orgs.length > 1) return "/org/select"

    return "/org/dashboard"
  }

  // 2. Preserve role-based routing for established accounts.
  const hasAdminPermission = permissions.some(
    (permission) =>
      permission.effect === "allow" &&
      permission.level === "federal" &&
      (
        permission.action === "admin.full" ||
        permission.action === "admin.users"
      ),
  )

  if (hasAdminPermission) return "/admin/dashboard"
  if (actorTypes.has("ADMIN")) return "/admin/dashboard"

  if (
    actorTypes.has("REGULATOR") ||
    actorTypes.has("PLANNER")
  ) {
    return "/app/dashboard"
  }

  const orgActorTypes = [
    "ORGANIZATION",
    "STAGE_OPERATOR",
    "OWNER",
  ]

  if (orgActorTypes.some((type) => actorTypes.has(type))) {
    if (orgs.length === 1) {
      return `/org/${orgs[0].organization_id}/dashboard`
    }

    if (orgs.length > 1) return "/org/select"

    return "/org/dashboard"
  }

  if (
    actorTypes.has("DRIVER") ||
    actorTypes.has("CONDUCTOR")
  ) {
    return "/crew/dashboard"
  }

  // 3. Resolve passenger self-registration onboarding.
  // Invitation-based roles have already been handled above.
  if (
    profile.kyc_intent === "passenger" ||
    actorTypes.has("PASSENGER") ||
    actorTypes.size === 0
  ) {
    const hasActivePassengerActor = activeActors.some(
      (actor) => actor.type === "PASSENGER",
    )

    const onboardingDestination =
      resolvePassengerOnboardingDestination(
        profile,
        hasActivePassengerActor,
      )

    if (onboardingDestination) {
      return onboardingDestination
    }
  }

  // 4. Respect an explicitly requested safe local destination.
  if (ctx.next) {
    return sanitizeRedirect(ctx.next)
  }

  // 5. Existing application fallback.
  return "/app/dashboard"
}


/* ============================================================
   REDIRECT SANITIZATION
============================================================ */

function sanitizeRedirect(path: string): string {
  const FALLBACK = "/app/dashboard"

  if (
    !path ||
    !path.startsWith("/") ||
    path.startsWith("//")
  ) {
    return FALLBACK
  }

  try {
    const url = new URL(path, "http://localhost")

    if (url.hostname !== "localhost") {
      return FALLBACK
    }
  } catch {
    return FALLBACK
  }

  return path
}


/* ============================================================
   TYPES
============================================================ */

interface BootstrapPayload {
  profile: {
    id: string
    full_name: string | null
    permissions_version: number
    kyc_intent: string | null
    kyc_status: string | null
    onboarding_status: string | null
  } | null

  actors: Array<{
    id: string
    type: string
    status: string
  }>

  jurisdictions: Array<{
    actor_id: string
    level: string
    scope_id: string | null
  }>

  organization_memberships: Array<{
    organization_id: string
    role: string
    org_name: string
  }>

  policy_groups: Array<{
    group_name: string
    level: string
    scope_id: string | null
  }>

  permissions: Array<{
    actor_id: string
    action: string
    effect: string
    level: string
    scope_id: string | null
  }>
}

interface InviteResult {
  status: string
  actor_id?: string
  actor_type?: string
  organization_id?: string
}

interface RoutingContext {
  inviteRedeemed: boolean
  inviteResult: InviteResult | null
  inviteToken: string | null
  next: string | null
}

