// src/routes/(auth)/onboarding/[intent]/pending/+page.server.ts
//
// gatebill is poll-only — there's no webhook pushing status changes into
// the DB anymore, so this load function is now the thing that does the
// polling: it asks gatebill for the job's current status, mirrors it onto
// profiles.kyc_status so the rest of the app still reads from one place,
// and redirects once the job is terminal.
//
// This still only runs once per request/navigation. Have +page.svelte
// re-invalidate this load on an interval (e.g. `setInterval(() =>
// invalidate('app:kyc-status'), 3000) paired with depends('app:kyc-status')`
// here) while status is pending/processing, so the page actually advances
// without the user manually refreshing.
//
// DB ACCESS: via pg.ts's withProfileContext (no Supabase client) — see
// +page.server.ts one level up for the full rationale.

// src/routes/(auth)/onboarding/[intent]/pending/+page.server.ts

import type { PageServerLoad } from "./$types"
import {
  redirect,
  error,
  isRedirect,
  isHttpError,
} from "@sveltejs/kit"

import { PRIVATE_GATEBILL_API_URL } from "$env/static/private"
import { withProfileContext } from "$lib/server/pg"
import { logger } from "$lib/utils/logger"
import { trackOnboarding } from "$lib/server/onboarding-analytics"

type GatebillStatus =
  | "pending"
  | "processing"
  | "approved"
  | "rejected"
  | "failed"

const VALID_STATUSES: GatebillStatus[] = [
  "pending",
  "processing",
  "approved",
  "rejected",
  "failed",
]

export const load: PageServerLoad = async ({
  locals,
  params,
  depends,
}) => {
  depends("app:kyc-status")

  const { auth, profileId } = locals
  const intent = params.intent

  // 1. Authentication
  if (!auth.user) {
    logger.warn("[KYC pending] Unauthenticated access", { intent })
    throw redirect(303, "/login")
  }

  if (!profileId) {
    logger.error("[KYC pending] Missing profile ID", {
      userId: auth.user.id,
      intent,
    })

    throw error(
      503,
      "Could not load your profile. Please try again shortly.",
    )
  }

  try {
    // 2. Retrieve the stored KYC job
    logger.info("[KYC pending] Loading profile", {
      profileId,
      intent,
    })

    const [profile] = await withProfileContext(profileId, (tx) =>
      tx`
        SELECT
          kyc_status,
          kyc_intent,
          onboarding_status,
          gatebill_job_id
        FROM profiles
        WHERE id = ${profileId}
        LIMIT 1
      `,
    )

    if (!profile) {
      logger.error("[KYC pending] Profile not found", {
        profileId,
        intent,
      })

      throw error(404, "Profile not found.")
    }

    const jobId = profile.gatebill_job_id as string | null

    logger.info("[KYC pending] Profile loaded", {
      profileId,
      intent,
      kycStatus: profile.kyc_status,
      kycIntent: profile.kyc_intent,
      onboardingStatus: profile.onboarding_status,
      hasJobId: Boolean(jobId),
      jobId,
    })

    // 3. No Gatebil job recorded
    if (!jobId) {
      logger.warn("[KYC pending] Missing gatebill_job_id", {
        profileId,
        intent,
      })

      throw redirect(303, `/onboarding/${intent}`)
    }

    let kycStatus = profile.kyc_status as
      | GatebillStatus
      | null
      | undefined

    // True only when this request moved the stored status to "approved".
    // A later visit that reads "approved" from the DB leaves it false,
    // so kyc_approved is sent once per approval.
    let newlyApproved = false

    // 4. Poll Gatebil while status is unresolved
    if (
      kycStatus === "pending" ||
      kycStatus === "processing" ||
      !kycStatus
    ) {
      const baseUrl = PRIVATE_GATEBILL_API_URL.replace(/\/+$/, "")

      if (!baseUrl) {
        logger.error("[KYC pending] Gatebil API URL is empty", {
          profileId,
          jobId,
        })

        throw new Error("Gatebil API URL is not configured.")
      }

      // IMPORTANT: jobId is the raw UUID.
      // gatebill_job_id is the PostgreSQL column name,
      // not a prefix that should be added to the UUID.
      const statusUrl =
        `${baseUrl}/api/v1/kyc/status/${encodeURIComponent(jobId)}`

      logger.info("[KYC pending] Polling Gatebil", {
        profileId,
        jobId,
        endpoint: `${baseUrl}/api/v1/kyc/status/[JOB_ID]`,
      })

      const response = await fetch(statusUrl, {
        method: "GET",
        headers: {
          Accept: "application/json",
        },
        signal: AbortSignal.timeout(10000),
      })

      logger.info("[KYC pending] Gatebil response received", {
        profileId,
        jobId,
        httpStatus: response.status,
        ok: response.ok,
      })

      if (!response.ok) {
        const responseBody = await response.text()

        logger.error("[KYC pending] Gatebil status request failed", {
          profileId,
          jobId,
          httpStatus: response.status,
          responseBody: responseBody.slice(0, 500),
        })

        throw new Error(
          `Gatebil status endpoint returned HTTP ${response.status}`,
        )
      }

      const data: { status?: unknown } = await response.json()

      logger.debug("[KYC pending] Gatebil status payload", {
        profileId,
        jobId,
        response: data,
      })

      if (
        typeof data.status !== "string" ||
        !VALID_STATUSES.includes(data.status as GatebillStatus)
      ) {
        logger.error("[KYC pending] Invalid Gatebil status response", {
          profileId,
          jobId,
          response: data,
        })

        throw new Error("Gatebil returned an invalid job status.")
      }

      const gatebillStatus = data.status as GatebillStatus

      logger.info("[KYC pending] Verification status received", {
        profileId,
        jobId,
        previousStatus: kycStatus,
        gatebillStatus,
      })

      // 5. Synchronize PostgreSQL with Gatebil
      if (gatebillStatus !== kycStatus) {
        logger.info("[KYC pending] Synchronizing database status", {
          profileId,
          jobId,
          previousStatus: kycStatus,
          newStatus: gatebillStatus,
        })

        await withProfileContext(profileId, (tx) =>
          tx`
            UPDATE profiles
            SET kyc_status = ${gatebillStatus}
            WHERE id = ${profileId}
          `,
        )

        logger.info("[KYC pending] Database status synchronized", {
          profileId,
          jobId,
          kycStatus: gatebillStatus,
        })

        newlyApproved = gatebillStatus === "approved"
      }

      kycStatus = gatebillStatus
    } else {
      logger.info("[KYC pending] Using existing database status", {
        profileId,
        jobId,
        kycStatus,
      })
    }

    // 6. Approved: proceed to profile completion
    if (kycStatus === "approved") {
      logger.info("[KYC pending] KYC approved, redirecting", {
        profileId,
        jobId,
        intent,
      })

      if (newlyApproved) {
        trackOnboarding(auth.user.id, "kyc_approved", {
          intent,
          profile_id: profileId,
          job_id: jobId,
        })
      }

      throw redirect(
        303,
        `/onboarding/${intent}/create_profile?rebootstrap=1`,
      )
    }

    // 7. Rejected or failed: return to KYC submission
    if (kycStatus === "rejected" || kycStatus === "failed") {
      logger.warn("[KYC pending] KYC unsuccessful", {
        profileId,
        jobId,
        kycStatus,
      })

      throw redirect(303, `/onboarding/${intent}?retry=true`)
    }

    // 8. Still processing
    logger.debug("[KYC pending] Verification still processing", {
      profileId,
      jobId,
      kycStatus,
    })

    return {
      intent,
      kycStatus: kycStatus ?? "pending",
      isPassenger: intent === "passenger",
    }

  } catch (err) {
    // Preserve SvelteKit redirects and HTTP errors.
    if (isRedirect(err) || isHttpError(err)) {
      throw err
    }

    logger.error("[KYC pending] Unexpected load failure", {
      userId: auth.user.id,
      profileId,
      intent,
      error: err instanceof Error ? err.message : String(err),
      stack: err instanceof Error ? err.stack : undefined,
    })

    throw error(
      503,
      "Verification status could not be retrieved. Please try again shortly.",
    )
  }
}
