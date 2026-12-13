
// src/routes/(auth)/onboarding/[intent]/+page.server.ts
//
// KYC submission flow.
//
// The browser submits the files to SvelteKit.
// SvelteKit uploads them to private R2, submits presigned GET URLs
// to Gatebil, then persists the asynchronous job ID.
//
// SECURITY:
//   - PostgreSQL remains the source of truth.
//   - KYC documents and personal identity details never enter PostHog.
//   - Analytics uses the authenticated user UUID.
//   - Provider errors are logged without exposing KYC data.
//   - Analytics must never interrupt onboarding.

import type { PageServerLoad, Actions } from "./$types";
import { redirect, error, isHttpError } from "@sveltejs/kit";
import { PRIVATE_GATEBILL_API_URL } from "$env/static/private";

import { withProfileContext } from "$lib/server/pg";
import { putKycObject, getKycObjectUrl } from "$lib/server/r2";
import { trackOnboarding } from "$lib/server/onboarding-analytics";
import { logger } from "$lib/utils/logger";

import {
  intentToDashboard,
  isValidIntent,
  type OnboardingIntent,
} from "$lib/features/onboarding/intents";

const TIER_MAP: Record<OnboardingIntent, "kyc_light" | "kyc_full"> = {
  passenger: "kyc_light",
  crew: "kyc_full",
  operator: "kyc_full",
  owner: "kyc_full",
  org: "kyc_full",
};

async function uploadKycDocument(
  file: File,
  key: string,
): Promise<string> {
  const ext = file.name.includes(".")
    ? file.name.split(".").pop()
    : "jpg";

  const objectKey = `${key}.${ext}`;

  await putKycObject(file, objectKey);
  return getKycObjectUrl(objectKey);
}

export const load: PageServerLoad = async ({ params, locals }) => {
  const { auth, userState, profileId } = locals;

  if (!auth.user) {
    throw redirect(303, "/login");
  }

  if (!profileId) {
    throw error(503, "Could not load your profile. Please try again shortly.");
  }

  const rawIntent = params.intent.toLowerCase();

  if (!isValidIntent(rawIntent)) {
    throw error(404, "Invalid onboarding path.");
  }

  const intent: OnboardingIntent = rawIntent;

  if (userState && !userState.isGuest) {
    const rawProfileIntent = (userState.profile as any).kyc_intent;

    const profileIntent = isValidIntent(rawProfileIntent)
      ? rawProfileIntent
      : intent;

    throw redirect(303, intentToDashboard(profileIntent));
  }

  const rawProfileKycIntent =
    (userState?.profile as any)?.kyc_intent;

  if (rawProfileKycIntent && rawProfileKycIntent !== intent) {
    throw redirect(303, `/onboarding/${rawProfileKycIntent}`);
  }

  // Invitation-based journeys may reach this route without an intent
  // already persisted on the profile.
  if (!rawProfileKycIntent) {
    try {
      await withProfileContext(profileId, (tx) =>
        tx`
          UPDATE profiles
          SET
            kyc_intent = ${intent},
            onboarding_status = 'AWAITING_KYC'
          WHERE id = ${profileId}
        `,
      );
    } catch (updateError) {
      logger.error("[onboarding/[intent]] Failed to initialise intent", {
        errorName:
          updateError instanceof Error
            ? updateError.name
            : "UnknownError",
      });

      throw error(500, "Failed to initialise onboarding. Please try again.");
    }
  }

  trackOnboarding(auth.user.id, "onboarding_step_viewed", {
    intent,
    stage: "kyc",
    step: "kyc_submission",
    source: rawProfileKycIntent ? "onboarding_resume" : "invite",
  });

  const tier = TIER_MAP[intent];

  return {
    intent,
    tier,
    isPassenger: intent === "passenger",
    isProWorkflow: tier === "kyc_full",
  };
};

export const actions: Actions = {
  submitKyc: async ({ request, locals, params }) => {
    const { auth, profileId } = locals;

    if (!auth.user) {
      throw redirect(303, "/login");
    }

    if (!profileId) {
      throw error(503, "Could not load your profile. Please try again shortly.");
    }

    const rawIntent = params.intent;

    if (!isValidIntent(rawIntent)) {
      throw error(400, "Invalid intent.");
    }

    const intent: OnboardingIntent = rawIntent;
    const tier = TIER_MAP[intent];

    const formData = await request.formData();

    const { submitKycSchema } = await import(
      "$lib/security/onboarding.schema"
    );

    const parsed = submitKycSchema.safeParse({
      idNumber: formData.get("idNumber"),
      firstName: formData.get("firstName"),
      lastName: formData.get("lastName"),
      idType: formData.get("idType"),
      countryCode: formData.get("countryCode"),
      selfie: formData.get("selfie"),
      idImage: formData.get("idImage"),
    });

    if (!parsed.success) {
      logger.warn("[onboarding/[intent]] Invalid KYC submission fields", {
        fields: [
          ...new Set(
            parsed.error.issues.map((issue) =>
              String(issue.path[0] ?? "form"),
            ),
          ),
        ],
      });

      trackOnboarding(auth.user.id, "onboarding_step_failed", {
        intent,
        stage: "kyc",
        step: "kyc_submission",
        failure_reason: "invalid_submission",
      });

      throw error(400, "Missing or invalid KYC submission fields.");
    }

    const {
      idNumber,
      firstName,
      lastName,
      idType,
      countryCode,
      selfie,
      idImage,
    } = parsed.data;

    // This represents a valid user-initiated KYC submission attempt.
    trackOnboarding(auth.user.id, "kyc_started", {
      intent,
      stage: "kyc",
      step: "kyc_submission",
      source: "web",
    });

    let selfieUrl: string;
    let idImageUrl: string;

    try {
      [selfieUrl, idImageUrl] = await Promise.all([
        uploadKycDocument(
          selfie,
          `${profileId}/${intent}/selfie`,
        ),
        uploadKycDocument(
          idImage,
          `${profileId}/${intent}/id-card`,
        ),
      ]);
    } catch (err) {
      logger.error("[onboarding/[intent]] KYC document upload failed", {
        errorName:
          err instanceof Error ? err.name : "UnknownError",
      });

      trackOnboarding(auth.user.id, "onboarding_step_failed", {
        intent,
        stage: "kyc",
        step: "document_upload",
        failure_reason: "document_upload_failed",
      });

      throw error(
        500,
        "Failed to upload verification photos. Please try again.",
      );
    }

    const idempotencyKey = crypto.randomUUID();

    let jobId: string;
    let upstreamStatus: number | undefined;
    let phase: "fetch" | "http_status" | "decode_response" = "fetch";

    try {
      const response = await fetch(
        `${PRIVATE_GATEBILL_API_URL}/api/v1/kyc/submit`,
        {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            "Idempotency-Key": idempotencyKey,
          },
          body: JSON.stringify({
            user_id: auth.user.id,
            country_code: countryCode,
            id_type: idType,
            id_number: idNumber,
            first_name: firstName,
            last_name: lastName,
            tier,
            selfie_url: selfieUrl,
            id_card_url: idImageUrl,
          }),
        },
      );

      upstreamStatus = response.status;
      phase = "http_status";

      if (!response.ok) {
        if (response.status === 409) {
          throw error(
            409,
            "A verification is already in progress for this account.",
          );
        }

        if (response.status === 422) {
          throw error(
            422,
            "Invalid ID details. Check your information and try again.",
          );
        }

        throw new Error("Unexpected Gatebil submit status");
      }

      phase = "decode_response";

      const data: { job_id?: unknown } | null = await response.json();

      if (
        typeof data?.job_id !== "string" ||
        !data.job_id.trim()
      ) {
        throw new Error("Gatebil returned no usable job_id");
      }

      jobId = data.job_id;

      logger.info("[onboarding/[intent]] Gatebil accepted KYC submission", {
        upstreamStatus,
        intent,
      });
    } catch (err) {
      if (isHttpError(err, 409) || isHttpError(err, 422)) {
        trackOnboarding(auth.user.id, "onboarding_step_failed", {
          intent,
          stage: "kyc",
          step: "kyc_submission",
          failure_reason:
            err.status === 409
              ? "verification_already_in_progress"
              : "invalid_identity_details",
        });

        throw err;
      }

      const cause = err instanceof Error ? err.cause : undefined;

      const causeCode =
        cause &&
        typeof cause === "object" &&
        "code" in cause &&
        typeof cause.code === "string"
          ? cause.code
          : undefined;

      logger.error("[onboarding/[intent]] Gatebil submission failed", {
        upstreamStatus,
        phase,
        errorName:
          err instanceof Error ? err.name : "UnknownError",
        causeCode,
      });

      trackOnboarding(auth.user.id, "onboarding_step_failed", {
        intent,
        stage: "kyc",
        step: "kyc_submission",
        failure_reason: "verification_service_unavailable",
      });

      throw error(
        503,
        "Verification service unavailable. Please try again shortly.",
      );
    }

    try {
      await withProfileContext(profileId, async (tx) => {
        const [updated] = await tx`
          UPDATE profiles
          SET
            kyc_status = 'pending',
            kyc_intent = ${intent},
            gatebill_job_id = ${jobId},
            onboarding_status = 'AWAITING_KYC'
          WHERE id = ${profileId}
          RETURNING id
        `;

        if (!updated) {
          throw new Error("No profile row updated");
        }
      });
    } catch (updateError) {
      logger.error("[onboarding/[intent]] Failed to persist KYC submission", {
        errorName:
          updateError instanceof Error
            ? updateError.name
            : "UnknownError",
      });

      trackOnboarding(auth.user.id, "onboarding_step_failed", {
        intent,
        stage: "kyc",
        step: "kyc_submission",
        failure_reason: "submission_persistence_failed",
      });

      throw error(500, "Failed to record verification. Please try again.");
    }

    // Record successful submission only after Gatebil accepted it
    // and the corresponding job ID was persisted on the profile.
    trackOnboarding(auth.user.id, "kyc_submitted", {
      intent,
      stage: "kyc",
      step: "kyc_submission",
      source: "gatebill",
    });

    throw redirect(303, `/onboarding/${intent}/pending`);
  },
};

