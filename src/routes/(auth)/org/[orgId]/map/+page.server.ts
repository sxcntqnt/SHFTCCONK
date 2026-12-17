// src/routes/(auth)/org/[orgId]/map/+page.server.ts
//
// Map page data load — vehicle counts and non-compliant IDs only.
// Finance and reconciliation data is NOT loaded here — it belongs
// on /finance and /compliance pages respectively.
import type { PageServerLoad } from "./$types"
import { requireOrgMemberAccess } from "$lib/security/authGuard"
import { logger } from "$lib/utils/logger"

export const load: PageServerLoad = async (event) => {
  await requireOrgMemberAccess(event, event.params.orgId)

  const { params, locals } = event
  const { orgId } = params
  const { mapBootstrap } = await event.parent()
  const supabase = locals.supabase

  const [orgRes, vehicleRes, nonCompliantRes] = await Promise.allSettled([
    supabase
      .from("organizations")
      .select("name")
      .eq("id", orgId)
      .maybeSingle(),

    supabase
      .from("vehicles")
      .select("id", { count: "exact", head: true })
      .eq("organization_id", orgId),

    supabase
      .from("vehicles")
      .select("id")
      .eq("organization_id", orgId)
      .eq("status", "NON_COMPLIANT"),
  ])

  if (orgRes.status === "rejected" || orgRes.value.error) {
    logger.warn("[org:map:load] Failed to load organization details", {
      orgId,
      reason: orgRes.status === "rejected" ? orgRes.reason : orgRes.value.error,
    })
  }

  if (vehicleRes.status === "rejected" || vehicleRes.value.error) {
    logger.warn("[org:map:load] Failed to load vehicle count", {
      orgId,
      reason:
        vehicleRes.status === "rejected" ? vehicleRes.reason : vehicleRes.value.error,
    })
  }

  if (nonCompliantRes.status === "rejected" || nonCompliantRes.value.error) {
    logger.warn("[org:map:load] Failed to load non-compliant vehicles", {
      orgId,
      reason:
        nonCompliantRes.status === "rejected"
          ? nonCompliantRes.reason
          : nonCompliantRes.value.error,
    })
  }

  const org = orgRes.status === "fulfilled" ? orgRes.value.data : null

  const vehicleCount =
    vehicleRes.status === "fulfilled"
      ? (vehicleRes.value.count ?? 0)
      : 0

  const nonCompliantRows =
    nonCompliantRes.status === "fulfilled"
      ? (nonCompliantRes.value.data ?? [])
      : []

  logger.debug("[org:map:load] Loaded organization map data", {
    orgId,
    vehicleCount,
    nonCompliantCount: nonCompliantRows.length,
    hasBootstrap: Boolean(mapBootstrap),
  })

  return {
    orgId,
    orgName: org?.name ?? orgId,
    vehicleCount,
    nonCompliantIds: nonCompliantRows.map(
      (row: { id: string }) => row.id,
    ),
    mapBootstrap,
    protomapsKey: process.env.PROTOMAPS_API_KEY ?? "",
  }
}
