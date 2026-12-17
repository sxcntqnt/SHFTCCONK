import type { PageServerLoad } from "./$types"
import { error } from "@sveltejs/kit"
import { requireFeedAccess } from "$lib/features/auth/utils/feedGuard"

export const load: PageServerLoad = async ({ locals, params, fetch }) => {
  const access = await requireFeedAccess(locals, fetch, {
    allowBusiness: true,
    redirectTo: "/app/pass",
  })

  const corridor = await fetchCorridorTelemetry(fetch, params.hash, access.userId)

  if (!corridor) {
    throw error(404, "Corridor feed not found or expired.")
  }

  return {
    hasPass: access.hasPass,
    isBusiness: access.isBusiness,
    corridor,
  }
}

// ── Stubbed Service Call ────────────────────────────────────────────

async function fetchCorridorTelemetry(
  fetch: typeof globalThis.fetch,
  polylineHash: string,
  userId: string,
) {
  // Go API should return vehicles with opaque IDs (never raw license plates for passengers)
  return null
}
