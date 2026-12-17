import "dotenv/config"
import postgres from "postgres"
import { logger } from "../../src/lib/utils/logger.ts"

const databaseUrl = process.env.DATABASE_URL

if (!databaseUrl) {
  logger.error("[payment-worker] DATABASE_URL is required")
  throw new Error("DATABASE_URL is required")
}

const db = postgres(databaseUrl, {
  max: 1,
  connect_timeout: 10,
  idle_timeout: 5,
  ssl: "require",
  prepare: false,
})

const LOCK_ID = 7312041701

try {
  const result = await db.begin(async (tx) => {
    const [lock] = await tx`
      select pg_try_advisory_xact_lock(${LOCK_ID}::bigint) as acquired
    `

    if (!lock?.acquired) {
      return {
        skipped: true,
        reason: "worker_already_running",
      }
    }

    const [callbacks] = await tx`
      select public.process_pending_mpesa_callbacks(100::integer) as processed
    `

    const [uninitiated] = await tx`
      select public.expire_uninitiated_booking_payments(100::integer) as expired
    `

    const [initiated] = await tx`
      select public.expire_initiated_booking_payment_holds(100::integer) as expired
    `

    return {
      skipped: false,
      callbacksProcessed: Number(callbacks?.processed ?? 0),
      uninitiatedPaymentsExpired: Number(uninitiated?.expired ?? 0),
      initiatedPaymentHoldsExpired: Number(initiated?.expired ?? 0),
    }
  })

  if (result.skipped) {
    logger.info("[payment-worker] Skipped run; another worker holds lock", {
      reason: result.reason,
    })
  } else {
    logger.info("[payment-worker] Run completed", {
      callbacksProcessed: result.callbacksProcessed,
      uninitiatedPaymentsExpired: result.uninitiatedPaymentsExpired,
      initiatedPaymentHoldsExpired: result.initiatedPaymentHoldsExpired,
    })
  }
} catch (error) {
  logger.error("[payment-worker] Run failed:", { error })
  process.exitCode = 1
} finally {
  await db.end({ timeout: 5 })
}
