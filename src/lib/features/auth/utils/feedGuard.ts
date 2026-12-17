import { error, redirect } from "@sveltejs/kit"
import { ROLES } from "$lib/features/auth/stores/roles"

const BUSINESS_ROLES = [
  ROLES.OWNER,
  ROLES.ORGANIZATION,
  ROLES.ADMIN,
  ROLES.DRIVER,
  ROLES.OPERATIONS_MANAGER,
  ROLES.ROUTE_SUPERVISOR,
]

export type FeedAccessContext = {
  userId: string
  role: string
  isBusiness: boolean
  isPassenger: boolean
  hasPass: boolean
}

/**
 * Verifies session + pass entitlement at the server boundary.
 * Throws 401/303 if unauthenticated, or redirects free passengers to the pass checkout.
 */
export async function requireFeedAccess(
  locals: App.Locals,
  fetch: typeof globalThis.fetch,
  options: { allowBusiness?: boolean; redirectTo?: string } = {},
): Promise<FeedAccessContext> {
  const user = await getSessionUser(locals)

  if (!user) {
    throw redirect(303, "/login")
  }

  const isPassenger = user.role === ROLES.PASSENGER
  const isBusiness = BUSINESS_ROLES.includes(user.role as any)

  if (isBusiness) {
    if (options.allowBusiness === false) {
      throw error(403, "Fleet accounts cannot access passenger seat reservations.")
    }
    return { userId: user.id, role: user.role, isBusiness: true, isPassenger: false, hasPass: false }
  }

  if (isPassenger) {
    const hasPass = await checkActivePass(fetch, user.id)
    if (!hasPass) {
      throw redirect(303, options.redirectTo ?? "/app/pass")
    }
    return { userId: user.id, role: user.role, isBusiness: false, isPassenger: true, hasPass: true }
  }

  throw error(403, "Unauthorized role.")
}

// ── Stubbed Service Calls (Wire to locals / Go API) ─────────────────

async function getSessionUser(locals: App.Locals) {
  return null as { id: string; role: string; orgId?: string } | null
}

async function checkActivePass(
  fetch: typeof globalThis.fetch,
  userId: string,
): Promise<boolean> {
  return false
}
