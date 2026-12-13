// src/lib/server/onboarding-analytics.ts
//
// One place for onboarding events. A failed capture is logged and swallowed,
// so analytics can never break a KYC redirect or a profile save.


// src/lib/server/onboarding-analytics.ts

import { getPostHogClient } from "$lib/server/posthog"
import { logger } from "$lib/utils/logger"

export type OnboardingEvent =
  | "user_signed_in"
  | "onboarding_entered"
  | "onboarding_intent_selected"
  | "onboarding_step_viewed"
  | "onboarding_step_completed"
  | "onboarding_step_advanced"
  | "onboarding_step_failed"
  | "onboarding_step_revisited"
  | "onboarding_resumed"
  | "kyc_started"
  | "kyc_submitted"
  | "kyc_processing"
  | "kyc_approved"
  | "kyc_rejected"
  | "profile_created"
  | "onboarding_completed"


export interface OnboardingEventProperties {
  journey_id?: string
  intent?: string
  stage?: string
  step?: string
  step_number?: number
  previous_step?: string
  next_step?: string
  flow_version?: string
  source?: string
  session_id?: string
  failure_reason?: string
  [key: string]: string | number | boolean | null | undefined
}

export function trackOnboarding(
  distinctId: string,
  event: OnboardingEvent,
  properties: OnboardingEventProperties = {},
): void {
  if (!distinctId?.trim()) {
    logger.warn("[analytics] Missing distinct ID", { event })
    return
  }

  try {
    getPostHogClient().capture({
      distinctId,
      event,
      properties: {
        ...properties,
        flow_version: properties.flow_version ?? "v1",
        source: properties.source ?? "web",
      },
    })
  } catch (err) {
    logger.warn("[analytics] PostHog capture failed", {
      event,
      error: err instanceof Error ? err.message : String(err),
    })
  }
}

