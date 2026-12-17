import type { RequestHandler } from "./$types"
import { json } from "@sveltejs/kit"
import { withProfileContext } from "$lib/server/pg"
import { logger } from "$lib/utils/logger"

const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

export const GET: RequestHandler = async ({ url, locals }) => {
  const profileId = locals.profileId

  if (!profileId) {
    return json({ error: "authentication_required" }, { status: 401 })
  }

  const paymentId = url.searchParams.get("paymentId")

  if (!paymentId || !UUID_PATTERN.test(paymentId)) {
    return json({ error: "invalid_payment_id" }, { status: 400 })
  }

  try {
    const payment = await withProfileContext(profileId, async (tx) => {
      const [row] = await tx`
        select
          bp.id as payment_id,
          bp.booking_id,
          bp.status as payment_status,
          bp.checkout_request_id,
          bp.mpesa_receipt,
          bp.result_code,
          bp.result_desc,
          bp.updated_at as payment_updated_at,

          b.status as booking_status,

          (
            select count(*)::integer
            from public.booking_seats bs
            where bs.booking_id = bp.booking_id
          ) as total_seats,

          coalesce(
            (
              select array_agg(bs.seat_number order by bs.seat_number)
              from public.booking_seats bs
              where bs.booking_id = bp.booking_id
                and bs.status = 'confirmed'
            ),
            array[]::integer[]
          ) as confirmed_seats,

          r.status as reconciliation_status,
          r.reason as reconciliation_reason,
          r.last_error as reconciliation_error,
          r.updated_at as reconciliation_updated_at

        from public.booking_payments bp
        join public.bookings b
          on b.id = bp.booking_id
        join public.actors a
          on a.id = b.passenger_actor_id
        left join public.booking_payment_reconciliation r
          on r.payment_id = bp.id

        where bp.id = ${paymentId}::uuid
          and a.profile_id = ${profileId}::uuid

        limit 1
      `

      return row ?? null
    })

    if (!payment) {
      return json({ error: "payment_not_found" }, { status: 404 })
    }

    const confirmedSeats = payment.confirmed_seats ?? []
    const allSeatsConfirmed =
      payment.total_seats > 0 &&
      confirmedSeats.length === payment.total_seats

    let status: string

    if (
      payment.payment_status === "completed" &&
      allSeatsConfirmed
    ) {
      status = "confirmed"
    } else if (
      payment.payment_status === "completed"
    ) {
      status = "reconciliation_required"
    } else if (payment.payment_status === "failed") {
      status = "failed"
    } else if (
      payment.reconciliation_status === "pending" ||
      payment.reconciliation_status === "investigating"
    ) {
      status = "reconciliation_required"
    } else if (payment.reconciliation_status === "unrecoverable") {
      status = "reconciliation_unrecoverable"
    } else if (payment.checkout_request_id) {
      status = "accepted"
    } else {
      status = "unknown"
    }

    return json({
      ok: true,
      status,
      paymentId: payment.payment_id,
      bookingId: payment.booking_id,
      paymentStatus: payment.payment_status,
      bookingStatus: payment.booking_status,
      checkoutId: payment.checkout_request_id,
      receipt: payment.mpesa_receipt,
      resultCode: payment.result_code,
      resultDescription: payment.result_desc,
      confirmedSeats,
      reconciliation: payment.reconciliation_status
        ? {
            status: payment.reconciliation_status,
            reason: payment.reconciliation_reason,
            lastError: payment.reconciliation_error,
            updatedAt: payment.reconciliation_updated_at,
          }
        : null,
      updatedAt: payment.payment_updated_at,
    })
  } catch (err) {
    logger.error("[payment:status] Failed to retrieve payment status:", err)

    return json(
      { error: "payment_status_unavailable" },
      { status: 500 },
    )
  }
}
