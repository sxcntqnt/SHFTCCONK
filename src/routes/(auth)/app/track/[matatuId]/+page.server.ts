
// src/routes/(auth)/app/track/[matatuId]/+page.server.ts
//
// Single-vehicle tracking page — guards access behind an active passenger actor
// and a confirmed booking with a completed M-Pesa payment.
//
// ACCESS GATE:
//   1. Require an authenticated `locals.profileId` (otherwise 303 -> /login).
//   2. Look up the vehicle by `reg_number` (`matatuId`); return 404 if missing
//      or if the lookup fails.
//   3. Inside `withProfileContext(profileId, ...)`, verify an active actor
//      (`type = 'PASSENGER'`, `status = 'active'`) for `profileId`.
//      - No active passenger actor -> 403 Forbidden.
//   4. Find the latest `bookings` row for `vehicle.id` and `passenger.id`
//      with `status = 'confirmed'` joined to `booking_payments` where
//      `status = 'completed'` and `mpesa_receipt` is non-empty.
//      - No matching paid booking -> 402 Payment Required.
//   5. Only then return tracking data, booking summary (`mpesaRef`,
//      `createdAt`, `seatsBooked`), and optional organization map context.
//
// PAYMENT SOURCE:
//   Payment state and receipt are read from `public.booking_payments`
//   (`bp.status = 'completed'`, `bp.mpesa_receipt`) joined to `public.bookings`,
//   ordered by `bp.completed_at desc nulls last, b.created_at desc`.
//
// GPS MISSING:
//   If a vehicle has a valid booking but no `gps_lat`/`gps_lng` yet, `lat`,
//   `lng`, and H3 resolution-9 `hex` stay `null` so the page still loads and
//   waits for client/realtime updates.
//
// MERGED DATA:
//   - Vehicle & GPS: `vehicles` lookup + H3 res-9 `hex`
//   - Optional organization context: `organizations` and active `vehicles` count
//   - Passenger tracking does not expose organization compliance alerts.
//   - `parquetUrl`: read from `organizations.metadata.parquet_url` when
//     `vehicleCount > 0`, otherwise `null`
//
// CURRENT CONVENTIONS:
//   - Uses `locals.profileId` and `withProfileContext` for RLS-scoped actor and
//     booking/payment queries
//   - Uses structured `logger` (`debug`, `info`, `warn`, `error`) instead of
//     `console.error`
//   - Validates `seatsBooked` as a positive integer (defaulting to `1`)

import type { PageServerLoad } from "./$types"
import { error, redirect } from "@sveltejs/kit"
import { latLngToCell } from "h3-js"
import { withProfileContext } from "$lib/server/pg"
import { logger } from "$lib/utils/logger"

export const load: PageServerLoad = async ({ params, locals, parent }) => {
  const { profileId } = locals
  const { mapBootstrap } = await parent()


  if (!profileId) throw redirect(303, "/login")

  const { matatuId } = params

  if (!matatuId) {
    logger.debug("[track:load] Missing matatuId route parameter", {
      profileId,
    })
    throw error(400, "Missing matatuId")
  }

  let result:
    | { kind: "no_passenger" }
    | { kind: "no_vehicle" }
    | { kind: "no_booking"; vehicleId: string }
    | {
        kind: "authorized"
        vehicle: {
          id: string
          reg_number: string
          organization_id: string | null
          active: boolean | null
          capacity: number | null
          gps_lat: number | null
          gps_lng: number | null
        }
        booking: {
          id: string
          metadata: Record<string, unknown> | null
          mpesa_receipt: string
          created_at: string
        }
        org: {
          name: string
          metadata: Record<string, unknown> | null
        } | null
        vehicleCount: number
      }

  try {
    result = await withProfileContext(profileId, async (tx) => {
      // 1. Resolve the active passenger actor.
      const [passenger] = await tx`
        select id
        from public.actors
        where profile_id = ${profileId}::uuid
          and type = 'PASSENGER'
          and status = 'active'
        limit 1
      `

      if (!passenger) return { kind: "no_passenger" } as const

      // 2. Resolve the vehicle using columns present in Neon.
      const [vehicle] = await tx`
        select
          id,
          reg_number,
          organization_id,
          active,
          capacity,
          gps_lat,
          gps_lng
        from public.vehicles
        where reg_number = ${matatuId}
        limit 1
      `

      if (!vehicle) return { kind: "no_vehicle" } as const

      // 3. Require a confirmed booking with a completed M-Pesa payment.
      const [booking] = await tx`
        select
          b.id,
          b.metadata,
          b.created_at,
          bp.mpesa_receipt
        from public.bookings b
        inner join public.booking_payments bp
          on bp.booking_id = b.id
        where b.vehicle_id = ${vehicle.id}::uuid
          and b.passenger_actor_id = ${passenger.id}::uuid
          and b.status = 'confirmed'
          and bp.status = 'completed'
          and nullif(trim(bp.mpesa_receipt), '') is not null
        order by
          bp.completed_at desc nulls last,
          b.created_at desc
        limit 1
      `

      if (!booking) {
        return {
          kind: "no_booking",
          vehicleId: vehicle.id,
        } as const
      }

      // 4. Organization context is optional for passenger tracking.
      // RLS may return no organization row for a passenger.
      let org: {
        name: string
        metadata: Record<string, unknown> | null
      } | null = null

      let vehicleCount = 0

      if (vehicle.organization_id) {
        const [organization] = await tx`
          select name, metadata
          from public.organizations
          where id = ${vehicle.organization_id}::uuid
          limit 1
        `

        org = organization ?? null

        const [countRow] = await tx`
          select count(*)::int as count
          from public.vehicles
          where organization_id = ${vehicle.organization_id}::uuid
            and active is true
        `

        vehicleCount = Number(countRow?.count ?? 0)
      }

      return {
        kind: "authorized",
        vehicle,
        booking: {
          id: booking.id,
          metadata: booking.metadata,
          mpesa_receipt: booking.mpesa_receipt,
          created_at: booking.created_at,
        },
        org,
        vehicleCount,
      } as const
    })
  } catch (cause) {
    logger.error("[track:load] Tracking access query failed", {
      profileId,
      matatuId,
      cause,
    })

    throw error(500, "Could not verify tracking access")
  }

  if (result.kind === "no_passenger") {
    throw error(403, "An active passenger profile is required.")
  }

  if (result.kind === "no_vehicle") {
    throw error(404, "Matatu not found")
  }

  if (result.kind === "no_booking") {
    logger.debug("[track:load] No confirmed paid booking for tracking", {
      profileId,
      vehicleId: result.vehicleId,
      matatuId,
    })

    throw error(
      402,
      "A confirmed booking with completed M-Pesa payment is required to track this matatu",
    )
  }

  const { vehicle, booking, org, vehicleCount } = result

  const bookingMeta = booking.metadata ?? {}
  const rawSeats = bookingMeta.seats
  const parsedSeats = rawSeats == null ? 1 : Number(rawSeats)

  const seatsBooked =
    Number.isInteger(parsedSeats) && parsedSeats > 0 ? parsedSeats : 1

  const lat = vehicle.gps_lat != null ? Number(vehicle.gps_lat) : null
  const lng = vehicle.gps_lng != null ? Number(vehicle.gps_lng) : null

  const hasValidGps =
    lat !== null &&
    lng !== null &&
    Number.isFinite(lat) &&
    Number.isFinite(lng)

  const hex = hasValidGps ? latLngToCell(lat, lng, 9) : null

  // Passenger tracking does not expose organization compliance data.
  const nonCompliantIds: string[] = []

  const parquetUrl =
    vehicleCount > 0 && org?.metadata
      ? (org.metadata.parquet_url as string | null) ?? null
      : null

  logger.info("[track:load] Tracking session loaded", {
    profileId,
    bookingId: booking.id,
    vehicleId: vehicle.id,
    matatuId,
    hasGps: hex !== null,
  })
  return {
    matatuId,
    mapBootstrap,
    vehicle: {
      id: vehicle.id,
      regNumber: vehicle.reg_number,
      organizationId: vehicle.organization_id,
      active: vehicle.active,
      capacity: vehicle.capacity,
    },
    booking: {
      id: booking.id,
      mpesaRef: booking.mpesa_receipt,
      createdAt: booking.created_at,
      seatsBooked,
    },
    orgId: vehicle.organization_id,
    orgName: org?.name ?? vehicle.organization_id ?? "",
    lat,
    lng,
    hex,
    vehicleCount,
    nonCompliantIds,
    parquetUrl,
    protomapsKey: process.env.PROTOMAPS_API_KEY ?? "",
  }
}
