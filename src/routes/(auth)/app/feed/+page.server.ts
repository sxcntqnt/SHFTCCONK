import { redirect } from "@sveltejs/kit"

//export function load() {
//  throw redirect(307, '/app/dashboard')
//}

import type { PageServerLoad } from "./$types"
import { ROLES } from "$lib/features/auth/stores/roles"
import { toRouteTeasers, type RouteTeaser } from "$lib/components/feed/teaser"

// Placeholder types — import these from your shared types module once wired up
type PassengerItem = {
  id: string
  route: string
  sacco: string
  eta: string
  etaMinutes: number
  stage: string
  status: "Approaching" | "On Route" | "At Stage" | "Delayed"
  capacity: string
  occupancy: number
  pricePerSeat: number
}

type BusinessItem = {
  reg: string
  driver: string
  fuel: number
  status: "Active" | "Idle" | "Off Route" | "Maintenance"
  revenue: string
  trips: number
  route: string
}

const BUSINESS_ROLES = [
  ROLES.OWNER,
  ROLES.ORGANIZATION,
  ROLES.ADMIN,
  ROLES.DRIVER,
  ROLES.OPERATIONS_MANAGER,
  ROLES.ROUTE_SUPERVISOR,
]

export const load: PageServerLoad = async ({ locals, fetch }) => {
  const user = await getSessionUser(locals)
  const role = user?.role ?? null
  const isPassenger = role === ROLES.PASSENGER
  const isBusiness = role !== null && BUSINESS_ROLES.includes(role as any)

  // 1. Business / Fleet Operators
  if (isBusiness) {
    const businessItems = await fetchBusinessFleet(fetch, user.orgId)
    return {
      hasPass: false,
      items: businessItems,
      teasers: [] as RouteTeaser[],
      polylineHash: await fetchCorridorHash(fetch, user.orgId),
    }
  }

  // 2. Passengers (Gated by 20/= Pass)
  if (isPassenger) {
    const hasPass = await checkActivePass(fetch, user.id)
    const rawPassengerFeed = await fetchPassengerFeed(fetch, user.id)

    if (hasPass) {
      // Paid pass: ship live ETAs, stages, occupancy, and opaque reservation IDs
      return {
        hasPass: true,
        items: rawPassengerFeed,
        teasers: [] as RouteTeaser[],
        polylineHash: await fetchCorridorHash(fetch, user.id),
      }
    }

    // Free rider: strip all live telemetry at the server boundary
    return {
      hasPass: false,
      items: [] as PassengerItem[],
      teasers: toRouteTeasers(rawPassengerFeed),
      polylineHash: null, // Do not expose corridor feed route hash to free riders
    }
  }

  // 3. Logged-out visitors — zero telemetry shipped
  return {
    hasPass: false,
    items: [],
    teasers: [] as RouteTeaser[],
    polylineHash: null,
  }
}

// ── Stubbed Service Calls (Replace with Go API / DB calls) ──────────

async function getSessionUser(locals: App.Locals) {
  // e.g., return locals.user
  return null as { id: string; role: string; orgId?: string } | null
}

async function checkActivePass(
  fetch: typeof globalThis.fetch,
  userId: string,
): Promise<boolean> {
  // e.g., const res = await fetch(`/api/passes/status?userId=${userId}`)
  return false
}

async function fetchPassengerFeed(
  fetch: typeof globalThis.fetch,
  userId: string,
): Promise<PassengerItem[]> {
  // Ensure the API returns opaque vehicle IDs here, never license plates
  return []
}

async function fetchBusinessFleet(
  fetch: typeof globalThis.fetch,
  orgId?: string,
): Promise<BusinessItem[]> {
  return []
}

async function fetchCorridorHash(
  fetch: typeof globalThis.fetch,
  scopeId?: string,
): Promise<string | null> {
  return null
}
