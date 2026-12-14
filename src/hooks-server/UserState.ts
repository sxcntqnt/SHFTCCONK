/**
 * src/hooks-server/UserState.ts
 *
 * USER STATE RESOLUTION & ONBOARDING ROUTER
 *
 * The final domain-state layer in the server request pipeline.
 *
 * This hook resolves the authenticated user's application state, enforces
 * onboarding progression, and activates the user's operational context
 * before a protected request reaches its route handler.
 *
 * RESPONSIBILITIES
 *
 *   1. Resolve the authenticated user's domain state from PostgreSQL.
 *   2. Enforce onboarding access until the profile is fully activated.
 *   3. Route incomplete users to the correct onboarding stage.
 *   4. Prevent profile completion before the required actor exists.
 *   5. Activate the user's preferred operational context once verified.
 *
 * ROUTING CONTRACT
 *
 *   No authenticated user
 *       → Skip domain-state resolution.
 *         Authentication is handled by earlier hooks.
 *
 *   No profileId
 *       → Log a warning and allow the request to continue.
 *         Never fabricate a profile identity or domain state.
 *
 *   Guest (no active non-GUEST actor)
 *       → Restrict access to the application.
 *         Route to the appropriate onboarding entry point.
 *
 *   KYC pending
 *       → /onboarding/{intent}/pending
 *
 *   KYC approved + active passenger actor + incomplete profile
 *       → /onboarding/{intent}/create_profile
 *
 *   KYC approved without an active passenger actor
 *       → Remain on the pending route until actor provisioning is complete.
 *
 *   KYC rejected
 *       → /onboarding/{intent}?retry=true
 *
 *   Onboarding incomplete
 *       → Keep the user within the appropriate onboarding stage.
 *
 *   Onboarding ACTIVE (isVerified)
 *       → Resolve and activate the preferred operational context.
 *         Allow access to the application.
 *
 * STATE AUTHORITY
 *
 *   resolveUserState() is the authoritative source for guest and verified
 *   status. This hook consumes that resolved state rather than independently
 *   redefining authentication, actor eligibility, or onboarding completion.
 *
 * IDENTITY SOURCES
 *
 *   Authentication identity:
 *       event.locals.auth.user
 *
 *   Database profile identity:
 *       event.locals.profileId
 *
 *   Resolved domain state:
 *       event.locals.userState
 *
 *   Activated operational context:
 *       event.locals.activeContext
 *
 * PIPELINE PLACEMENT
 *
 *   Runs LAST in the server hook pipeline, after authentication and
 *   profile/session synchronization have populated event.locals.
 *
 * ERROR HANDLING
 *
 *   Redirects are intentional control flow and must be rethrown.
 *   Resolution failures are logged but do not crash the request pipeline.
 *   Analytics and logging must never become dependencies for onboarding
 *   state transitions.
 */
import {
  redirect,
  isRedirect,
  type Handle,
} from "@sveltejs/kit"

import type { App } from "../../app"

import { withProfileContext } from "$lib/server/pg"
import { resolveUserState } from "$lib/features/auth/services/userState.server"
import { activateXContext } from "$lib/features/auth/contexts/context.template"
import { logger } from "$lib/utils/logger"

// ─────────────────────────────────────────────────────────────────────────────
// Route helpers
// ─────────────────────────────────────────────────────────────────────────────

const PUBLIC_PATHS = [
  "/login",
  "/verify",
  "/auth/callback",
  "/auth/confirm",
] as const

const ONBOARDING_PREFIX = "/onboarding"

const isPublicPath = (pathname: string) =>
  PUBLIC_PATHS.some((p) => pathname.startsWith(p))

const isOnboardingPath = (pathname: string) =>
  pathname.startsWith(ONBOARDING_PREFIX)

/**
 * Determines the correct destination for an incomplete passenger.
 *
 * KYC approval alone does not mean profile onboarding is complete.
 * An active passenger actor must also exist before profile completion.
 */
function resolveOnboardingDestination(
  profile: {
    kyc_intent: string | null
    kyc_status: string | null
    onboarding_status: string | null
  },
  hasActivePassengerActor: boolean,
): string | null {
  const intent = profile.kyc_intent

  if (profile.onboarding_status === "ACTIVE") {
    return null
  }

  if (!intent) {
    return "/onboarding"
  }

  switch (profile.kyc_status) {
    case "pending":
      return `/onboarding/${intent}/pending`

    case "approved":
      if (intent === "passenger" && hasActivePassengerActor) {
        return `/onboarding/${intent}/create_profile`
      }

      return `/onboarding/${intent}/pending`

    case "rejected":
      return `/onboarding/${intent}?retry=true`

    default:
      return `/onboarding/${intent}`
  }
}

// ─────────────────────────────────────────────────────────────────────────────
// Handle
// ─────────────────────────────────────────────────────────────────────────────
export const userStateHandle: Handle = async ({ event, resolve }) => {
  const { pathname, search } = event.url
  const user = event.locals.auth.user

  // Public pages never require domain resolution.
  if (!user || isPublicPath(pathname)) {
    return resolve(event)
  }

  const { profileId } = event.locals

  if (!profileId) {
    logger.warn(
      "[hooks:userStateHandle] Skipping resolution: missing profileId",
      {
        userId: user.id,
        pathname,
      },
    )

    return resolve(event)
  }

  try {
    const state = await withProfileContext(profileId, (tx) =>
      resolveUserState(tx, profileId),
    )

    event.locals.userState = state

    const profile = state.profile as {
      kyc_intent: string | null
      kyc_status: string | null
      onboarding_status: string | null
    }

    const hasActivePassengerActor = state.actors.some(
      (actor) =>
        actor.type === "PASSENGER" &&
        actor.status === "active",
    )

    // ─────────────────────────────────────────────────────────────
    // Incomplete onboarding
    // ─────────────────────────────────────────────────────────────

    if (!state.isVerified) {
      const destination = resolveOnboardingDestination(
        profile,
        hasActivePassengerActor,
      )

      if (destination) {
        const destinationUrl = new URL(destination, event.url)

        const isAtDestination =
          pathname === destinationUrl.pathname &&
          (!destinationUrl.search ||
            search === destinationUrl.search)

        if (!isAtDestination) {
          throw redirect(303, destination)
        }
      }

      if (state.isGuest && !isOnboardingPath(pathname)) {
        throw redirect(303, destination ?? "/onboarding")
      }
    }

    // ─────────────────────────────────────────────────────────────
    // Verified users
    // ─────────────────────────────────────────────────────────────

    if (state.isVerified) {
      const preferredContext = (
        event.cookies.get("active_context") ?? "passenger"
      ) as App.ContextType

      const preferredOrgId =
        event.cookies.get("active_org_id") ?? undefined

      let activeContext = activateXContext(
        state,
        preferredContext,
        {
          orgId: preferredOrgId,
        },
      )

      if (!activeContext) {
        activeContext = activateXContext(
          state,
          "passenger",
        )
      }

      event.locals.activeContext = activeContext
    }
  } catch (err) {
    if (isRedirect(err)) {
      throw err
    }

    logger.error(
      "[hooks:userStateHandle] User state resolution failed",
      {
        userId: user.id,
        pathname,
        error: err instanceof Error ? err.message : String(err),
      },
    )
  }

  return resolve(event)
}

