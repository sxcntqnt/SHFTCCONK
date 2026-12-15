
// src/lib/features/profile/profile.service.ts
//
// Shared business logic for profile creation / update.
// Used by:
//   /onboarding/[intent]/create_profile/+page.server.ts  (form action)
//   /app/settings/+page.server.ts                        (edit profile)
//
// MIGRATION (Supabase → pg.ts):
//   All functions now take `profileId: string` as their first argument.
//   Queries run inside withProfileContext(), which sets
//   app.current_profile_id via SET LOCAL for RLS.
//
//   Supabase's { data, error } return shape is gone.
//   postgres.js-style tagged-template queries throw on failure.
//
//
// TRANSACTIONAL SAVE:
//   saveProfile() performs profile persistence and optional onboarding
//   activation in one transaction.
//
//   SACCO membership requests are managed separately from profile creation.


//
// EXPORTS:
//   _hasFullProfile
//   loadProfileFormData
//   saveProfile
//   validateProfileInput
//   normalisePhone

import { withProfileContext } from "$lib/server/pg"
import { logger } from "$lib/utils/logger"

// ─────────────────────────────────────────────────────────────────────────────
// Types
// ─────────────────────────────────────────────────────────────────────────────

export interface ProfileInput {
  fullName: string
  phone: string
  companyName?: string
  website?: string
  startingLocations?: string
  destinations?: string
  highwayCorridors?: string[]
  routesToTrack?: string[]
  preferredVehicleType?: string[]
  socialMediaLinks?: string
  emergencyContacts?: string
  languagesSpoken?: string[]
  timeZone?: string
  workingHoursStart?: string
  workingHoursEnd?: string
}

export interface ProfileValidationError {
  fields: string[]
  message: string
}

export interface SaveProfileSuccess {
  onboardingCompleted: boolean
}

// ─────────────────────────────────────────────────────────────────────────────
// Profile completeness gate
// ─────────────────────────────────────────────────────────────────────────────

export function _hasFullProfile(
  profile:
    | { full_name?: string | null; phone?: string | null }
    | null
    | undefined,
): boolean {
  if (!profile) return false

  const name = profile.full_name?.trim() ?? ""

  if (!name || name.toLowerCase() === "user") return false
  if (!profile.phone?.trim()) return false

  return true
}

// ─────────────────────────────────────────────────────────────────────────────
// Validation
// ─────────────────────────────────────────────────────────────────────────────

export function validateProfileInput(
  input: ProfileInput,
): ProfileValidationError | null {
  const fields: string[] = []

  if (!input.fullName?.trim()) {
    fields.push("fullName")
  }

  const phoneDigits = input.phone?.replace(/\D/g, "") ?? ""

  if (!phoneDigits || phoneDigits.length < 9) {
    fields.push("phone")
  }

  if (fields.length > 0) {
    return {
      fields,
      message: "Please fix the highlighted fields.",
    }
  }

  return null
}

// ─────────────────────────────────────────────────────────────────────────────
// Phone normalisation
// ─────────────────────────────────────────────────────────────────────────────

export function normalisePhone(phone: string): string {
  let digits = phone.replace(/\D/g, "")

  if (digits.startsWith("0")) {
    digits = "254" + digits.slice(1)
  }

  if (!digits.startsWith("+")) {
    digits = "+" + digits
  }

  return digits
}

// ─────────────────────────────────────────────────────────────────────────────
// Core: saveProfile
//
// Full save flow:
//   1. Validate input.
//   2. Normalise phone.
//   3. Upsert profile.
//   4. Optionally complete onboarding.
//
// All database operations in this function share one transaction.
//
// Ordinary profile updates do not change onboarding_status.
// Only the onboarding completion flow may activate onboarding.
// ─────────────────────────────────────────────────────────────────────────────

export async function saveProfile(
  profileId: string,
  input: ProfileInput,
  options: { completeOnboarding?: boolean } = {},
): Promise<
  ProfileValidationError |
  { serverError: string } |
  SaveProfileSuccess
> {
  const validationError = validateProfileInput(input)

  if (validationError) return validationError

  const normalisedPhone = normalisePhone(input.phone)

  try {
    const saveResult = await withProfileContext(profileId, async (tx) => {
      let onboardingCompleted = false

      // 1. Upsert profile.
      await tx`
        INSERT INTO profiles (
          id,
          full_name,
          phone,
          company_name,
          website,
          starting_locations,
          destinations,
          highway_corridors,
          routes_to_track,
          preferred_vehicle_type,
          social_media_links,
          emergency_contacts,
          languages_spoken,
          time_zone,
          working_hours_start,
          working_hours_end,
          updated_at
        )
        VALUES (
          ${profileId},
          ${input.fullName.trim()},
          ${normalisedPhone},
          ${input.companyName?.trim() || null},
          ${input.website?.trim() || null},
          ${input.startingLocations?.trim() || null},
          ${input.destinations?.trim() || null},
          ${input.highwayCorridors?.length ? input.highwayCorridors : null},
          ${input.routesToTrack?.length ? input.routesToTrack : null},
          ${input.preferredVehicleType?.length ? input.preferredVehicleType : null},
          ${input.socialMediaLinks?.trim() || null},
          ${input.emergencyContacts?.trim() || null},
          ${input.languagesSpoken?.length ? input.languagesSpoken : null},
          ${input.timeZone?.trim() || "Africa/Nairobi"},
          ${input.workingHoursStart || null},
          ${input.workingHoursEnd || null},
          now()
        )
        ON CONFLICT (id) DO UPDATE SET
          full_name              = EXCLUDED.full_name,
          phone                  = EXCLUDED.phone,
          company_name           = EXCLUDED.company_name,
          website                = EXCLUDED.website,
          starting_locations     = EXCLUDED.starting_locations,
          destinations           = EXCLUDED.destinations,
          highway_corridors      = EXCLUDED.highway_corridors,
          routes_to_track        = EXCLUDED.routes_to_track,
          preferred_vehicle_type = EXCLUDED.preferred_vehicle_type,
          social_media_links     = EXCLUDED.social_media_links,
          emergency_contacts     = EXCLUDED.emergency_contacts,
          languages_spoken       = EXCLUDED.languages_spoken,
          time_zone              = EXCLUDED.time_zone,
          working_hours_start    = EXCLUDED.working_hours_start,
          working_hours_end      = EXCLUDED.working_hours_end,
          updated_at             = EXCLUDED.updated_at
      `

      // 2. Complete onboarding only when explicitly requested.
      if (options.completeOnboarding) {
        const [profile] = await tx`
          SELECT
            id,
            kyc_status,
            kyc_intent,
            onboarding_status
          FROM profiles
          WHERE id = ${profileId}
          FOR UPDATE
        `

        if (!profile) {
          throw new Error("Profile not found.")
        }

        if (profile.kyc_status !== "approved") {
          throw new Error(
            "KYC approval is required to complete onboarding.",
          )
        }

        if (profile.kyc_intent !== "passenger") {
          throw new Error(
            `Unsupported onboarding intent: ${profile.kyc_intent}`,
          )
        }

        const [actor] = await tx`
          SELECT id
          FROM actors
          WHERE profile_id = ${profileId}
            AND type = 'PASSENGER'
            AND status = 'active'
          LIMIT 1
        `

        if (!actor) {
          throw new Error(
            "Active passenger actor not found. Cannot complete onboarding.",
          )
        }

        // Only report a completion when the status actually transitions.
        onboardingCompleted = profile.onboarding_status !== "ACTIVE"

        if (onboardingCompleted) {
          await tx`
            UPDATE profiles
            SET
              onboarding_status = 'ACTIVE',
              updated_at = now()
            WHERE id = ${profileId}
              AND kyc_status = 'approved'
              AND onboarding_status IS DISTINCT FROM 'ACTIVE'
          `
        }
      }

      // Return metadata from the transaction.
      return { onboardingCompleted }
    })

    logger.info("[profile.service] Profile saved successfully", {
      profileId,
      completeOnboarding: options.completeOnboarding ?? false,
      onboardingCompleted: saveResult.onboardingCompleted,
    })

    if (saveResult.onboardingCompleted) {
      logger.info("[profile.service] Passenger onboarding completed", {
        profileId,
      })
    }

    return saveResult
  } catch (error) {
    logger.error("[profile.service] Profile save failed", {
      profileId,
      completeOnboarding: options.completeOnboarding ?? false,
      error,
    })

    const message =
      error instanceof Error ? error.message : "Unknown error"

    if (
      message === "Profile not found." ||
      message === "KYC approval is required to complete onboarding." ||
      message ===
        "Active passenger actor not found. Cannot complete onboarding."
    ) {
      return { serverError: message }
    }

    return {
     serverError: "Failed to save your profile. Please try again.",
    }
  }
}

// ─────────────────────────────────────────────────────────────────────────────
// Load: loadProfileFormData
// ─────────────────────────────────────────────────────────────────────────────

export async function loadProfileFormData(profileId: string) {
  return withProfileContext(profileId, async (tx) => {
    const [profileRows] = await Promise.all([
      tx`
        SELECT *
        FROM profiles
        WHERE id = ${profileId}
        LIMIT 1
      `,
    ])

    return {
      profile: profileRows?.[0] ?? null,
    }
  })
}
