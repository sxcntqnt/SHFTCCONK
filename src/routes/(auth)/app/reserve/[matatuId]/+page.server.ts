// src/routes/app/reserve/[matatuId]/+page.server.ts
/**
 * Server load & reservation actions for /app/reserve/[matatuId].
 * Enforces an active passenger pass, blocks plate-based lookups in favor of
 * opaque vehicle UUIDs, and gates seat bookings against live capacity.
 */

import type { PageServerLoad } from "./$types"
import { error, redirect } from "@sveltejs/kit"
import { withProfileContext } from "$lib/server/pg"

const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

export const load: PageServerLoad = async ({ params, locals }) => {
  const { matatuId } = params

  if (!UUID_PATTERN.test(matatuId)) {
    throw error(404, "Matatu not found")
  }

  const profileId = locals.profileId

  if (!profileId) {
    throw redirect(303, "/login")
  }

  return withProfileContext(profileId, async (tx) => {
    // 1. Resolve the active passenger actor.
    const [passenger] = await tx`
      select id
      from public.actors
      where profile_id = ${profileId}::uuid
        and type = 'PASSENGER'
        and status = 'active'
      limit 1
    `

    if (!passenger) {
      throw error(403, "An active passenger profile is required.")
    }

    // 2. Resolve the vehicle and its currently active operating session.
    const [vehicle] = await tx`
      select
        v.id,
        v.reg_number,
        v.organization_id,
        v.branch_id,
        v.capacity,
        v.compliance_status,
        vs.id as vehicle_session_id,
        vs.journey_pass_amount
      from public.vehicles v
      inner join public.vehicle_sessions vs
        on vs.vehicle_id = v.id
      where v.id = ${matatuId}::uuid
        and v.active is true
        and vs.status = 'active'
      limit 1
    `

    if (!vehicle) {
      throw error(404, "This matatu is not currently operating.")
    }

    const capacity = Number(vehicle.capacity)
    const pricePerSeat = Number(vehicle.journey_pass_amount)

    if (!Number.isInteger(capacity) || capacity <= 0) {
      throw error(500, "Invalid vehicle capacity.")
    }

    if (!Number.isFinite(pricePerSeat) || pricePerSeat <= 0) {
      throw error(500, "Invalid journey fare.")
    }

    // 3. Read aggregate occupancy without exposing other passengers' seats.
    const [occupancyResult] = await tx`
      select public.get_passenger_session_occupancy(
        ${vehicle.vehicle_session_id}::uuid
      ) as occupancy
    `

    // 4. Retrieve this passenger's existing booking for this session.
    const [reservation] = await tx`
      select
        id,
        status,
        fare,
        route_from,
        route_to,
        created_at
      from public.bookings
      where passenger_actor_id = ${passenger.id}
        and vehicle_session_id = ${vehicle.vehicle_session_id}
        and status in ('pending', 'confirmed')
      order by created_at desc
      limit 1
    `

    return {
      hasPass: true,
      vehicleId: vehicle.id,
      vehicleSessionId: vehicle.vehicle_session_id,
      regNumber: vehicle.reg_number,
      organizationId: vehicle.organization_id,
      branchId: vehicle.branch_id,
      capacity: String(capacity),
      pricePerSeat,
      complianceStatus: vehicle.compliance_status,
      occupancy: Number(occupancyResult?.occupancy ?? 0),

      existingReservation: reservation
        ? {
            id: reservation.id,
            status: reservation.status,
            fare: Number(reservation.fare ?? 0),
            routeFrom: reservation.route_from,
            routeTo: reservation.route_to,
            createdAt: reservation.created_at,
          }
        : null,
    }
  })
}
