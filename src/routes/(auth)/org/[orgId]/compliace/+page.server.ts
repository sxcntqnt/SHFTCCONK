import type { PageServerLoad } from "./$types"
import { logger } from "$lib/utils/logger"

export const load: PageServerLoad = async ({ params, locals, parent }) => {
  const orgId = params.orgId
  const { mapBootstrap } = await parent()
  const supabase = locals.supabase

  try {
    const { count: vehicleCount, error: vehicleError } = await supabase
      .from("compliance_events")
      .select("vehicleId", { count: "exact", head: true })
      .eq("organizationId", orgId)
      .eq("resolved", false)

    if (vehicleError) {
      logger.error("[compliance:load] Failed to fetch unresolved vehicle count", {
        orgId,
        vehicleError,
      })
    }

    const { count: alertsCount, error: alertError } = await supabase
      .from("compliance_alerts")
      .select("*", { count: "exact", head: true })
      .eq("organizationId", orgId)
      .in("status", ["EXPIRED", "WARNING"])

    if (alertError) {
      logger.error("[compliance:load] Failed to fetch compliance alerts count", {
        orgId,
        alertError,
      })
    }

    logger.debug("[compliance:load] Loaded compliance summary counts", {
      orgId,
      vehicleCount: vehicleCount ?? 0,
      alertsCount: alertsCount ?? 0,
    })

    return {
      orgId,
      mapBootstrap,
      vehicleCount: vehicleCount ?? 0,
      alertsCount: alertsCount ?? 0,
    }
  } catch (error) {
    logger.error("[compliance:load] Unexpected error loading compliance data", {
      orgId,
      error,
    })

    return {
      orgId,
      mapBootstrap,
      vehicleCount: 0,
      alertsCount: 0,
      error: "Failed to load compliance data",
    }
  }
}
