// src/lib/server/onboarding-analytics.ts
//
// One place for onboarding events. A failed capture is logged and swallowed,
// so analytics can never break a KYC redirect or a profile save.

import { getPostHogClient } from "$lib/server/posthog"
import { logger } from "$lib/utils/logger"

export type OnboardingEvent =
  | "kyc_approved"
  | "onboarding_step_completed"
  | "profile_created"

export function trackOnboarding(
  distinctId: string,
  event: OnboardingEvent,
  properties: Record<string, string | number | boolean | null>,
): void {
  try {
    getPostHogClient().capture({ distinctId, event, properties })
  } catch (err) {
    logger.warn("[analytics] PostHog capture failed", {
      event,
      error: err instanceof Error ? err.message : String(err),
    })
  }
}
