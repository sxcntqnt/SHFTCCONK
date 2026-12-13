// src/routes/(auth)/onboarding/[intent]/pending/+page.server.ts
//
// Gatebil is poll-only. This load function is responsible for polling
// verification status, synchronizing PostgreSQL, provisioning the
// passenger actor, and routing the user to the next onboarding stage.
//
// FLOW:
//
//   Gatebil pending/processing
//       → poll Gatebil
//       → synchronize profiles.kyc_status
//       → approved
//       → emit approval event on the actual DB transition
//       → create or reactivate PASSENGER actor
//       → redirect to create_profile
//
//   Gatebil rejected/failed
//       → synchronize profiles.kyc_status
//       → redirect to KYC retry
//
// DB ACCESS: via pg.ts withProfileContext (no Supabase client).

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
    // 2. Retrieve the stored KYC job and current profile state.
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

    if (profile.kyc_intent !== intent) {
      logger.warn("[KYC pending] Intent does not match profile", {
        profileId,
        requestedIntent: intent,
        profileIntent: profile.kyc_intent,
      })

      throw redirect(
        303,
        profile.kyc_intent
          ? `/onboarding/${profile.kyc_intent}`
          : "/onboarding",
      )
    }

    const jobId = profile.gatebill_job_id as string | null

    logger.info("[KYC pending] Profile loaded", {
      profileId,
      intent,
      kycStatus: profile.kyc_status,
      onboardingStatus: profile.onboarding_status,
      hasJobId: Boolean(jobId),
    })

    // 3. No Gatebil job recorded.
    if (!jobId) {
      logger.warn("[KYC pending] Missing Gatebil job ID", {
        profileId,
        intent,
      })

      throw redirect(303, `/onboarding/${intent}`)
    }

    let kycStatus = profile.kyc_status as
      | GatebillStatus
      | null
      | undefined

    // These flags are set only by the transaction that actually
    // changes the persisted database status.
    let newlyApproved = false

    // 4. Poll Gatebil while verification is unresolved.
    if (
      kycStatus === "pending" ||
      kycStatus === "processing" ||
      !kycStatus
    ) {
      if (!PRIVATE_GATEBILL_API_URL?.trim()) {
        logger.error("[KYC pending] Gatebil API URL is not configured", {
          profileId,
        })

        throw new Error("Gatebil API URL is not configured.")
      }

      const baseUrl = PRIVATE_GATEBILL_API_URL.replace(/\/+$/, "")

      const statusUrl =
        `${baseUrl}/api/v1/kyc/status/${encodeURIComponent(jobId)}`

      logger.info("[KYC pending] Polling Gatebil", {
        profileId,
        endpoint: `${baseUrl}/api/v1/kyc/status/[JOB_ID]`,
      })

      const response = await fetch(statusUrl, {
        method: "GET",
        headers: {
          Accept: "application/json",
        },
        signal: AbortSignal.timeout(10000),
      })

      if (!response.ok) {
        // Do not log the raw provider response body. It may contain
        // information that should not enter application logs.
        logger.error("[KYC pending] Gatebil status request failed", {
          profileId,
          httpStatus: response.status,
        })

        throw new Error(
          `Gatebil status endpoint returned HTTP ${response.status}`,
        )
      }

      const data: { status?: unknown } = await response.json()

      if (
        typeof data.status !== "string" ||
        !VALID_STATUSES.includes(data.status as GatebillStatus)
      ) {
        logger.error("[KYC pending] Invalid Gatebil status response", {
          profileId,
          receivedStatus:
            typeof data.status === "string" ? data.status : "invalid",
        })

        throw new Error("Gatebil returned an invalid job status.")
      }

      const gatebillStatus = data.status as GatebillStatus

      logger.info("[KYC pending] Verification status received", {
        profileId,
        previousStatus: kycStatus,
        gatebillStatus,
      })

      // 5. Synchronize status using a row lock.
      //
      // The lock ensures concurrent polling requests cannot both
      // claim to have performed the same status transition.
      if (gatebillStatus !== kycStatus) {
        const transition = await withProfileContext(
          profileId,
          async (tx) => {
            const [currentProfile] = await tx`
              SELECT kyc_status, kyc_intent
              FROM profiles
              WHERE id = ${profileId}
              FOR UPDATE
            `

            if (!currentProfile) {
              throw new Error("Profile not found during status synchronization.")
            }

            if (currentProfile.kyc_intent !== intent) {
              throw new Error("Profile intent changed during status synchronization.")
            }

            const previousStatus =
              currentProfile.kyc_status as GatebillStatus | null

            if (previousStatus === gatebillStatus) {
              return {
                changed: false,
                previousStatus,
                currentStatus: gatebillStatus,
              }
            }

            await tx`
              UPDATE profiles
              SET kyc_status = ${gatebillStatus},
                  updated_at = now()
              WHERE id = ${profileId}
            `

            return {
              changed: true,
              previousStatus,
              currentStatus: gatebillStatus,
            }
          },
        )

        kycStatus = transition.currentStatus
        newlyApproved =
          transition.changed && gatebillStatus === "approved"

        logger.info("[KYC pending] Database status synchronized", {
          profileId,
          previousStatus: transition.previousStatus,
          currentStatus: transition.currentStatus,
          changed: transition.changed,
        })
      } else {
        logger.debug("[KYC pending] Database status already current", {
          profileId,
          kycStatus,
        })
      }
    } else {
      logger.info("[KYC pending] Using existing database status", {
        profileId,
        kycStatus,
      })
    }

    // 6. Track the approval transition.
    //
    // Emit only when this request actually changed the database status
    // to approved. Do not send profile IDs, job IDs, or KYC information.
    if (newlyApproved) {
      trackOnboarding(auth.user.id, "kyc_approved", {
        intent,
        stage: "kyc",
        source: "gatebill_poll",
      })
    }

    // 7. Approved: create or reactivate the passenger actor.
    if (kycStatus === "approved") {
      if (intent !== "passenger") {
        logger.error("[KYC pending] Unsupported actor provisioning intent", {
          profileId,
          intent,
        })

        throw error(
          400,
          "This onboarding intent does not support passenger provisioning.",
        )
      }

      logger.info("[KYC pending] KYC approved, ensuring passenger actor", {
        profileId,
      })

      await withProfileContext(profileId, async (tx) => {
        // Serialize provisioning for this profile.
        const [approvedProfile] = await tx`
          SELECT id, kyc_intent, kyc_status
          FROM profiles
          WHERE id = ${profileId}
          FOR UPDATE
        `

        if (
          !approvedProfile ||
          approvedProfile.kyc_status !== "approved"
        ) {
          throw new Error("Profile is not KYC-approved.")
        }

        if (approvedProfile.kyc_intent !== "passenger") {
          throw new Error(
            `Unsupported actor provisioning intent: ${approvedProfile.kyc_intent}`,
          )
        }

        const [existingActor] = await tx`
          SELECT id, status
          FROM actors
          WHERE profile_id = ${profileId}
            AND type = 'PASSENGER'
          LIMIT 1
        `

        if (!existingActor) {
          await tx`
            INSERT INTO actors (profile_id, type, status)
            VALUES (${profileId}, 'PASSENGER', 'active')
          `

          logger.info("[KYC pending] Passenger actor created", {
            profileId,
          })
        } else if (existingActor.status !== "active") {
          await tx`
            UPDATE actors
            SET status = 'active'
            WHERE id = ${existingActor.id}
          `

          logger.info("[KYC pending] Passenger actor reactivated", {
            profileId,
            actorId: existingActor.id,
          })
        } else {
          logger.debug("[KYC pending] Passenger actor already active", {
            profileId,
            actorId: existingActor.id,
          })
        }
      })

      logger.info("[KYC pending] Redirecting to profile completion", {
        profileId,
        intent,
      })

      throw redirect(
        303,
        `/onboarding/${intent}/create_profile?rebootstrap=1`,
      )
    }

    // 8. Rejected or failed: return to KYC submission.
    if (kycStatus === "rejected" || kycStatus === "failed") {
      logger.warn("[KYC pending] KYC unsuccessful", {
        profileId,
        intent,
        kycStatus,
      })

      throw redirect(303, `/onboarding/${intent}?retry=true`)
    }

    // 9. Still processing.
    logger.debug("[KYC pending] Verification still processing", {
      profileId,
      kycStatus,
    })

    return {
      intent,
      kycStatus: kycStatus ?? "pending",
      isPassenger: intent === "passenger",
    }
  } catch (err) {
    // Preserve SvelteKit redirects and intentional HTTP errors.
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

