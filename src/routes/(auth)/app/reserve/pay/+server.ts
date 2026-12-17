import type { RequestHandler } from "./$types"
import { json } from "@sveltejs/kit"
import { withProfileContext } from "$lib/server/pg"
import { mpesa } from "$lib/server/mpesa-provider"
import { logger, logSecurityEvent } from "$lib/utils/logger"

const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

function normalizeKenyanPhone(value: string): string | null {
  const digits = value.replace(/\D/g, "")
  let normalized = digits

  if (digits.startsWith("0") && digits.length === 10) {
    normalized = `254${digits.slice(1)}`
  } else if (digits.startsWith("7") && digits.length === 9) {
    normalized = `254${digits}`
  } else if (digits.startsWith("254") && digits.length === 12) {
    normalized = digits
  }

  return /^254[17]\d{8}$/.test(normalized) ? normalized : null
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value)
}

export const POST: RequestHandler = async ({
  request,
  locals,
  getClientAddress,
}) => {
  const profileId = locals.profileId

  if (!profileId) {
    logger.warn("[reservation:post] Unauthenticated reservation attempt")
    return json({ error: "authentication_required" }, { status: 401 })
  }

  let body: unknown

  try {
    body = await request.json()
  } catch {
    logSecurityEvent("VALIDATION_FAILURE", {
      route: "POST /api/reservations",
      reason: "invalid_json",
      profileId,
      ip: getClientAddress(),
    })
    return json({ error: "invalid_json" }, { status: 400 })
  }

  if (!isRecord(body)) {
    logSecurityEvent("VALIDATION_FAILURE", {
      route: "POST /api/reservations",
      reason: "invalid_request_body",
      profileId,
      ip: getClientAddress(),
    })
    return json({ error: "invalid_request" }, { status: 400 })
  }

  const matatuId = body.matatuId
  const requestedSeats = body.seats
  const idempotencyKey = body.idempotencyKey

  if (
    typeof idempotencyKey !== "string" ||
    !UUID_PATTERN.test(idempotencyKey) ||
    typeof matatuId !== "string" ||
    !UUID_PATTERN.test(matatuId) ||
    !Array.isArray(requestedSeats) ||
    requestedSeats.length === 0 ||
    requestedSeats.length > 14 ||
    !requestedSeats.every((seat) => Number.isSafeInteger(seat) && seat > 0) ||
    new Set(requestedSeats).size !== requestedSeats.length
  ) {
    logSecurityEvent("VALIDATION_FAILURE", {
      route: "POST /api/reservations",
      reason: "invalid_vehicle_or_seats",
      profileId,
      matatuId: typeof matatuId === "string" ? matatuId : null,
      seatCount: Array.isArray(requestedSeats) ? requestedSeats.length : null,
      ip: getClientAddress(),
    })
    return json({ error: "invalid_vehicle_or_seats" }, { status: 400 })
  }

  let reservation: {
    bookingId: string
    paymentId: string
    amount: number
    phone: string
    shouldInitiate: boolean
    replayStatus?: string
    replayCheckoutId?: string | null
  }

  try {
    reservation = await withProfileContext(profileId, async (tx) => {
      const [passenger] = await tx`
        select id
        from public.actors
        where profile_id = ${profileId}::uuid
          and type = 'PASSENGER'
          and status = 'active'
        limit 1
      `

      if (!passenger) {
        throw new Error("PASSENGER_PROFILE_REQUIRED")
      }

      // Serialize submissions sharing the same idempotency key.
      await tx`
        select pg_advisory_xact_lock(
          hashtextextended(${idempotencyKey}::text, 0)
        )
      `

      // Check whether this payment attempt already exists.
      const [existing] = await tx`
        select
          bp.id as payment_id,
          bp.status as payment_status,
          bp.checkout_request_id,
          bp.amount,
          b.id as booking_id,
          b.vehicle_id,
          b.passenger_actor_id,
          coalesce(
            array_agg(bs.seat_number order by bs.seat_number)
              filter (where bs.id is not null),
            '{}'::integer[]
          ) as seats
        from public.booking_payments bp
        join public.bookings b
          on b.id = bp.booking_id
        left join public.booking_seats bs
          on bs.booking_id = b.id
        where bp.idempotency_key = ${idempotencyKey}::uuid
        group by
          bp.id,
          bp.status,
          bp.checkout_request_id,
          bp.amount,
          b.id,
          b.vehicle_id,
          b.passenger_actor_id
        limit 1
      `

      if (existing) {
        // Do not disclose or replay another passenger's payment.
        if (existing.passenger_actor_id !== passenger.id) {
          throw new Error("IDEMPOTENCY_KEY_CONFLICT")
        }

        const existingSeats = (existing.seats as number[])
          .map(Number)
          .sort((a, b) => a - b)

        const requestedSorted = [...(requestedSeats as number[])].sort(
          (a, b) => a - b,
        )

        if (
          existing.vehicle_id !== matatuId ||
          JSON.stringify(existingSeats) !== JSON.stringify(requestedSorted)
        ) {
          throw new Error("IDEMPOTENCY_KEY_CONFLICT")
        }

        return {
          bookingId: existing.booking_id,
          paymentId: existing.payment_id,
          amount: Number(existing.amount),
          phone: "",
          shouldInitiate: false,
          replayStatus: existing.payment_status,
          replayCheckoutId: existing.checkout_request_id,
        }
      }

      const [profile] = await tx`
        select phone
        from public.profiles
        where id = ${profileId}::uuid
        limit 1
      `

      const phone =
        typeof profile?.phone === "string"
          ? normalizeKenyanPhone(profile.phone)
          : null

      if (!phone) {
        throw new Error("VALID_KENYAN_PHONE_REQUIRED")
      }

      const [vehicle] = await tx`
        select
          v.id,
          v.reg_number,
          v.organization_id,
          v.branch_id,
          v.department_id,
          v.capacity,
          vs.id as vehicle_session_id,
          vs.journey_pass_amount
        from public.vehicles v
        join public.vehicle_sessions vs
          on vs.vehicle_id = v.id
        where v.id = ${matatuId}::uuid
          and v.active is true
          and vs.status = 'active'
        limit 1
      `

      if (!vehicle) {
        throw new Error("VEHICLE_NOT_OPERATING")
      }

      const capacity = Number(vehicle.capacity)
      const fare = Number(vehicle.journey_pass_amount)

      if (!Number.isInteger(capacity) || capacity <= 0) {
        throw new Error("INVALID_VEHICLE_CAPACITY")
      }

      if (
        !Number.isFinite(fare) ||
        fare <= 0 ||
        requestedSeats.some((seat) => seat > capacity)
      ) {
        throw new Error("INVALID_SEAT_OR_FARE")
      }

      // Expire bookings whose STK initiation never began.
      // Initiated payments are deliberately not expired here.
      await tx`
        select public.expire_uninitiated_booking_payments(100)
      `

      const amount = Math.round(fare * requestedSeats.length)

      if (!Number.isSafeInteger(amount) || amount <= 0) {
        throw new Error("INVALID_PAYMENT_AMOUNT")
      }

      const [booking] = await tx`
        insert into public.bookings (
          organization_id,
          branch_id,
          department_id,
          vehicle_id,
          vehicle_session_id,
          passenger_actor_id,
          fare,
          status,
          metadata
        )
        values (
          ${vehicle.organization_id},
          ${vehicle.branch_id},
          ${vehicle.department_id},
          ${vehicle.id},
          ${vehicle.vehicle_session_id},
          ${passenger.id},
          ${amount},
          'pending',
          ${JSON.stringify({
            source: "passenger_reservation",
            seat_count: requestedSeats.length,
          })}::jsonb
        )
        returning id
      `

      for (const seatNumber of requestedSeats as number[]) {
        await tx`
          insert into public.booking_seats (
            booking_id,
            vehicle_session_id,
            seat_number,
            status,
            hold_expires_at
          )
          values (
            ${booking.id},
            ${vehicle.vehicle_session_id},
            ${seatNumber},
            'held',
            now() + interval '60 seconds'
          )
        `
      }

      const [payment] = await tx`
        insert into public.booking_payments (
          booking_id,
          amount,
          phone,
          status,
          idempotency_key
        )
        values (
          ${booking.id},
          ${amount},
          ${phone},
          'pending',
          ${idempotencyKey}::uuid
        )
        returning id
      `

      const [initiation] = await tx`
        select public.mark_booking_payment_initiation_started(
          ${payment.id}::uuid
        ) as result
      `

      if (initiation?.result !== "started") {
        throw new Error(
          `PAYMENT_INITIATION_NOT_STARTED:${initiation?.result ?? "unknown"}`,
        )
      }

      return {
        bookingId: booking.id,
        paymentId: payment.id,
        amount,
        phone,
        shouldInitiate: true,
      }
    })
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err)
    const dbCode =
      typeof err === "object" && err !== null && "code" in err
        ? String(err.code)
        : ""

    if (message === "IDEMPOTENCY_KEY_CONFLICT") {
      return json(
        { error: "idempotency_key_conflict" },
        { status: 409 },
      )
    }

    if (dbCode === "23505") {
      return json({ error: "one_or_more_seats_unavailable" }, { status: 409 })
    }

    if (message.includes("23505") || message.includes("unique constraint")) {
      logger.debug("[reservation:post] Seat conflict during hold", {
        profileId,
        matatuId,
        seats: requestedSeats,
      })
      return json({ error: "one_or_more_seats_unavailable" }, { status: 409 })
    }

    if (message === "PASSENGER_PROFILE_REQUIRED") {
      logger.debug("[reservation:post] Missing active passenger profile", {
        profileId,
      })
      return json({ error: "active_passenger_required" }, { status: 403 })
    }

    if (message === "VALID_KENYAN_PHONE_REQUIRED") {
      logger.debug("[reservation:post] Invalid or missing Kenyan phone", {
        profileId,
      })
      return json({ error: "valid_kenyan_phone_required" }, { status: 422 })
    }

    if (message === "VEHICLE_NOT_OPERATING") {
      logger.debug("[reservation:post] Vehicle not operating or inactive", {
        profileId,
        matatuId,
      })
      return json({ error: "vehicle_not_operating" }, { status: 404 })
    }

    if (
      message === "INVALID_VEHICLE_CAPACITY" ||
      message === "INVALID_SEAT_OR_FARE" ||
      message === "INVALID_PAYMENT_AMOUNT"
    ) {
      logger.warn(
        "[reservation:post] Invalid vehicle capacity, fare, or amount",
        {
          profileId,
          matatuId,
          reason: message,
        },
      )
      return json({ error: "invalid_vehicle_or_fare" }, { status: 409 })
    }

    logger.error("[reservation:post] Reservation creation failed:", err)
    return json({ error: "reservation_creation_failed" }, { status: 500 })
  }

  if (!reservation.shouldInitiate) {
    logger.info("[reservation:post] Replayed payment submission", {
      bookingId: reservation.bookingId,
      paymentId: reservation.paymentId,
      replayStatus: reservation.replayStatus,
    })

    if (reservation.replayStatus === "completed") {
      return json({
        ok: true,
        status: "confirmed",
        bookingId: reservation.bookingId,
        paymentId: reservation.paymentId,
        message: "This payment has already been confirmed.",
      })
    }

    if (reservation.replayStatus === "failed") {
      return json(
        {
          ok: false,
          status: "failed",
          bookingId: reservation.bookingId,
          paymentId: reservation.paymentId,
          message: "This payment attempt failed. Start a new payment attempt.",
        },
        { status: 409 },
      )
    }

    if (reservation.replayCheckoutId) {
      return json(
        {
          ok: true,
          status: "accepted",
          bookingId: reservation.bookingId,
          paymentId: reservation.paymentId,
          checkoutId: reservation.replayCheckoutId,
          message: "This payment request was already sent. Check your phone.",
        },
        { status: 202 },
      )
    }

    return json(
      {
        ok: false,
        status: "unknown",
        bookingId: reservation.bookingId,
        paymentId: reservation.paymentId,
        message:
          "This payment attempt already exists, but its initiation outcome is not yet known. Do not submit another payment.",
      },
      { status: 202 },
    )
  }

  // The database transaction has committed. Safaricom is called outside it.
  let stkResult: Awaited<ReturnType<typeof mpesa.stkPush>>

  try {
    stkResult = await mpesa.stkPush({
      phone: reservation.phone,
      amount: reservation.amount,
      account_reference: reservation.bookingId.replace(/-/g, "").slice(0, 12),
      transaction_desc: "Matatu fare",
    })
  } catch (err) {
    // The request outcome is uncertain. Do not release seats.
    logger.error("[reservation:post] M-Pesa STK outcome is unknown:", {
      bookingId: reservation.bookingId,
      paymentId: reservation.paymentId,
      err,
    })

    return json(
      {
        ok: false,
        status: "unknown",
        bookingId: reservation.bookingId,
        paymentId: reservation.paymentId,
        message:
          "Payment initiation could not be confirmed. Do not submit another payment yet.",
      },
      { status: 202 },
    )
  }

  if (stkResult.outcome === "unknown") {
    logger.error("[reservation:post] M-Pesa STK outcome is unknown:", {
      bookingId: reservation.bookingId,
      paymentId: reservation.paymentId,
      reason: stkResult.reason,
    })

    return json(
      {
        ok: false,
        status: "unknown",
        bookingId: reservation.bookingId,
        paymentId: reservation.paymentId,
        message:
          "Payment initiation could not be confirmed. Do not submit another payment yet.",
      },
      { status: 202 },
    )
  }

  if (stkResult.outcome === "rejected") {
    logger.warn("[reservation:post] M-Pesa STK rejected by provider", {
      bookingId: reservation.bookingId,
      paymentId: reservation.paymentId,
      reason: stkResult.reason,
    })

    try {
      await withProfileContext(profileId, async (tx) => {
        await tx`
          select public.fail_booking_payment_initiation(
            ${reservation.paymentId}::uuid,
            ${stkResult.reason}
          )
        `
      })
    } catch (err) {
      logger.error(
        "[reservation:post] Failed to record rejected STK initiation:",
        {
          bookingId: reservation.bookingId,
          paymentId: reservation.paymentId,
          err,
        },
      )
    }

    return json(
      {
        error: "mpesa_initiation_rejected",
        message: "Safaricom rejected the payment request. Please try again.",
      },
      { status: 502 },
    )
  }

  const checkoutId = stkResult.checkout_request_id
  const merchantId = stkResult.merchant_request_id

  let acceptance: string

  try {
    acceptance = await withProfileContext(profileId, async (tx) => {
      const [result] = await tx`
        select public.mark_booking_payment_accepted(
          ${reservation.paymentId}::uuid,
          ${checkoutId},
          ${merchantId}
        ) as result
      `

      return String(result?.result ?? "unknown")
    })
  } catch (err) {
    // Safaricom accepted, so never mark this payment as failed here.
    logger.error("[reservation:post] Could not persist M-Pesa acceptance:", {
      bookingId: reservation.bookingId,
      paymentId: reservation.paymentId,
      checkoutId,
      err,
    })

    return json(
      {
        ok: true,
        status: "accepted_pending_reconciliation",
        bookingId: reservation.bookingId,
        paymentId: reservation.paymentId,
        message:
          "Safaricom accepted the request. Payment confirmation is being reconciled.",
      },
      { status: 202 },
    )
  }

  // A callback can arrive before the checkout ID is saved. Process any
  // callback already waiting in the durable inbox after saving acceptance.
  try {
    await withProfileContext(profileId, async (tx) => {
      await tx`
        select public.process_mpesa_callback(${checkoutId})
      `
    })
  } catch (err) {
    logger.warn(
      "[reservation:post] Early M-Pesa callback processing deferred:",
      {
        bookingId: reservation.bookingId,
        checkoutId,
        err,
      },
    )
  }

  logger.info("[reservation:post] M-Pesa STK prompt dispatched", {
    bookingId: reservation.bookingId,
    paymentId: reservation.paymentId,
    amount: reservation.amount,
    status: acceptance,
  })

  return json(
    {
      ok: true,
      status: acceptance,
      bookingId: reservation.bookingId,
      paymentId: reservation.paymentId,
      message:
        acceptance === "accepted"
          ? "M-Pesa prompt sent. Waiting for payment confirmation."
          : "Safaricom accepted the request, but the seat hold needs reconciliation.",
    },
    { status: 202 },
  )
}
