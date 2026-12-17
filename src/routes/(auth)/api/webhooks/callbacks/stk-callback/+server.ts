
// src/routes/(auth)/api/webhooks/callbacks/stk-callback/+server.ts
//
// Safaricom server-to-server callback.
// Uses the application's PostgreSQL connection to invoke the
// SECURITY DEFINER settlement function. No passenger session is required.

import type { RequestHandler } from "./$types";
import { json } from "@sveltejs/kit";
import { sql } from "$lib/server/pg";
import { logger } from "$lib/utils/logger";

export const POST: RequestHandler = async ({ request }) => {
  let body: any;

  try {
    body = await request.json();
  } catch (error) {
    logger.warn("[stk-callback] Invalid JSON payload", { error });

    return json(
      { ResultCode: 1, ResultDesc: "Invalid JSON" },
      { status: 400 },
    );
  }

  const callback = body?.Body?.stkCallback;

  if (
    typeof callback?.CheckoutRequestID !== "string" ||
    !callback.CheckoutRequestID.trim() ||
    !Number.isInteger(callback.ResultCode)
  ) {
    logger.warn("[stk-callback] Malformed callback payload");

    return json(
      { ResultCode: 1, ResultDesc: "Malformed callback" },
      { status: 400 },
    );
  }

  const checkoutRequestId = callback.CheckoutRequestID;

  try {
    // Persist first. This closes the race where Safaricom calls back
    // before the STK initiation request has saved its CheckoutRequestID.
    const recordedRows = await sql`
      select public.record_mpesa_callback(
        ${checkoutRequestId},
        ${JSON.stringify(callback)}::jsonb
      ) as result
    `;

    const recorded = recordedRows[0]?.result;

    if (recorded === "invalid_callback") {
      logger.warn("[stk-callback] Callback rejected by inbox validation", {
        checkoutRequestId,
      });

      return json(
        { ResultCode: 1, ResultDesc: "Invalid callback" },
        { status: 400 },
      );
    }

    if (recorded !== "recorded" && recorded !== "duplicate") {
      logger.error("[stk-callback] Unexpected inbox result", {
        checkoutRequestId,
        recorded,
      });

      return json(
        { ResultCode: 1, ResultDesc: "Callback was not recorded" },
        { status: 500 },
      );
    }

    // Process immediately when possible. If payment registration has not
    // completed yet, the durable inbox row remains pending for later retry.
    const processedRows = await sql`
      select public.process_mpesa_callback(
        ${checkoutRequestId}
      ) as result
    `;

    const settlement = processedRows[0]?.result;

    switch (settlement) {
      case "completed":
        logger.info("[stk-callback] Booking payment completed", {
          checkoutRequestId,
        });
        break;

      case "failed":
      case "booking_inactive":
        logger.warn("[stk-callback] Booking payment not completed", {
          checkoutRequestId,
          settlement,
          resultCode: callback.ResultCode,
          resultDesc: callback.ResultDesc,
        });
        break;

      case "reconciliation_required":
      case "needs_review":
      case "invalid_callback":
        logger.error("[stk-callback] Callback requires review", {
          checkoutRequestId,
          settlement,
          resultCode: callback.ResultCode,
          resultDesc: callback.ResultDesc,
        });
        break;

      case "pending_payment_registration":
        logger.info("[stk-callback] Callback stored pending payment registration", {
          checkoutRequestId,
        });
        break;

      case "already_processed":
      case "already_completed":
      case "already_failed":
      case "duplicate":
        logger.info("[stk-callback] Duplicate callback acknowledged", {
          checkoutRequestId,
          settlement,
        });
        break;

      case "processing_error":
        logger.error("[stk-callback] Processing failed; callback remains durable", {
          checkoutRequestId,
        });
        break;

      default:
        logger.warn("[stk-callback] Unexpected processing result", {
          checkoutRequestId,
          settlement,
        });
    }

    // The callback is durably stored. Internal processing/retries own
    // settlement from this point, so do not ask Safaricom to redeliver it.
    return json({ ResultCode: 0, ResultDesc: "Received" });
  } catch (error) {
    logger.error("[stk-callback] Failed to record or process callback", {
      checkoutRequestId,
      error,
    });

    // If recording failed, Safaricom should retry. If processing failed
    // after recording, the duplicate delivery is safe and idempotent.
    return json(
      { ResultCode: 1, ResultDesc: "Callback processing unavailable" },
      { status: 500 },
    );
  }
};
