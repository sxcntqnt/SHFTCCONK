
// src/routes/(auth)/onboarding/+page.server.ts
//
// Intent picker — shown ONLY to self-registering passengers.
//
// WHO LANDS HERE:
//   - New users who signed up directly (no invite)
//   - They see one selectable intent: passenger
//   - All other roles arrive through an organisation invitation.
//
// FLOW:
//   New signup → /onboarding
//             → setIntent
//             → profiles.kyc_intent = 'passenger'
//             → /onboarding/passenger
//
// SECURITY:
//   - Intent is restricted to SELF_SELECTABLE_INTENTS.
//   - Database remains the source of truth.
//   - Analytics uses the authenticated user UUID, never personal details.
//   - Analytics failures must never interrupt onboarding.

import type { Actions, PageServerLoad } from "./$types";
import { fail, redirect } from "@sveltejs/kit";

import {
  SELF_SELECTABLE_INTENTS,
  type SelfSelectIntent,
  intentToDashboard,
} from "$lib/features/onboarding/intents";

import { setIntentSchema } from "$lib/security/onboarding.schema";
import { withProfileContext } from "$lib/server/pg";
import { trackOnboarding } from "$lib/server/onboarding-analytics";
import { logger } from "$lib/utils/logger";

export const load: PageServerLoad = async ({ locals }) => {
  const { userState, auth } = locals;

  // AuthGuard + UserStateHandle should already have populated this.
  if (!userState) {
    throw redirect(303, "/login/sign_in");
  }

  // Already verified users should not re-enter onboarding.
  if (!userState.isGuest) {
    const intent = (userState.profile as any).kyc_intent as string | null;

    throw redirect(
      303,
      intentToDashboard((intent ?? "passenger") as any),
    );
  }

  // Users with an existing intent should resume that journey.
  const kycIntent =
    (userState.profile as any).kyc_intent as string | null;

  if (kycIntent) {
    throw redirect(303, `/onboarding/${kycIntent}`);
  }

  // Record entry into the self-registration intent picker.
  if (auth.user?.id) {
    trackOnboarding(auth.user.id, "onboarding_entered", {
      stage: "intent_selection",
      step: "intent_selection",
      source: "self_registration",
    });
  }

  return {};
};

export const actions: Actions = {
  setIntent: async ({ request, locals }) => {
    const { auth, profileId } = locals;

    if (!auth.user || !profileId) {
      throw redirect(303, "/login/sign_in");
    }

    const formData = await request.formData();

    const parsed = setIntentSchema.safeParse({
      intent: formData.get("intent"),
    });

    if (!parsed.success) {
      return fail(400, {
        error: parsed.error.flatten().fieldErrors,
      });
    }

    const intent = parsed.data.intent;

    // Only passengers can self-select.
    if (!SELF_SELECTABLE_INTENTS.includes(intent as SelfSelectIntent)) {
      return fail(400, {
        message:
          "Only passenger registration is available here. " +
          "Other roles require an invite from a registered organisation.",
      });
    }

    try {
      await withProfileContext(profileId, async (tx) => {
        const rows = await tx`
          UPDATE profiles
          SET
            kyc_intent = ${intent},
            onboarding_status = 'AWAITING_KYC'
          WHERE id = ${profileId}
          RETURNING id
        `;

        if (rows.length !== 1) {
          throw new Error("Profile not found during onboarding.");
        }
      });
    } catch (err) {
      logger.error("[onboarding] Failed to persist onboarding intent", {
        errorName: err instanceof Error ? err.name : "UnknownError",
      });

      return fail(500, {
        message: "Failed to save intent. Please try again.",
      });
    }

    // Only emit this after the database confirms the intent was saved.
    trackOnboarding(auth.user.id, "onboarding_intent_selected", {
      intent,
      stage: "intent_selection",
      step: "intent_selection",
      source: "self_registration",
    });

    throw redirect(303, `/onboarding/${intent}`);
  },
};

