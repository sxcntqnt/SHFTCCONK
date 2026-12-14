// Profile completion after successful KYC approval.
//
// FLOW:
//   KYC approved → webhook creates actor → pending page detects approval →
//   incomplete profile → /onboarding/[intent]/create_profile →
//   save profile → track completion → redirect to return destination
//   or role dashboard with rebootstrap=1.
//
// MIGRATION:
//   - Use locals.auth.user instead of locals.safeGetSession().
//     Authentication is already validated by hooks.
//   - Use _hasFullProfile from profile.service.
//   - Resolve dashboard destinations through intentToDashboard().
//   - Read the onboarding intent from the profile, with route intent
//     as a fallback.
//   - Use withProfileContext(profileId, ...) for database operations.
//   - Pass profileId directly to loadProfileFormData() and saveProfile().
//   - Remove direct Supabase client usage from this page.

import { fail, redirect } from "@sveltejs/kit"
import type { Actions, PageServerLoad } from "./$types"

import {
  loadProfileFormData,
  saveProfile,
  _hasFullProfile,
  type Organization,
} from "$lib/features/profile/profile.service"

import { profileCreateSchema } from "$lib/security/onboarding.schema"
import { intentToDashboard } from "$lib/features/onboarding/intents"
import { withProfileContext } from "$lib/server/pg"
import { trackOnboarding } from "$lib/server/onboarding-analytics"
import rawSaccos from "./sacco_data.json"
import { parseSaccoDataset } from "./saccoSearch"

export type { Organization }

const STEP_NAMES = ["basic_info", "preferences", "organisations"] as const

// Same-site path with rebootstrap=1 set, or null when the input is not a safe local path.
function withRebootstrap(raw: string, base: string): string | null {
  try {
    const baseUrl = new URL(base)
    const target = new URL(raw, baseUrl)

    // Reject external origins and non-HTTP(S) URLs.
    if (
      target.origin !== baseUrl.origin ||
      !["http:", "https:"].includes(target.protocol)
    ) {
      return null
    }

    // Reject paths that could become protocol-relative redirects.
    if (
      !target.pathname.startsWith("/") ||
      target.pathname.startsWith("//")
    ) {
      return null
    }

    target.searchParams.set("rebootstrap", "1")

    const path = target.pathname + target.search + target.hash

    return path.startsWith("/") && !path.startsWith("//")
      ? path
      : null
  } catch {
    // Malformed URLs safely fall through to the dashboard redirect.
    return null
  }
}
// ── Load ──────────────────────────────────────────────────────────────────────
export const load: PageServerLoad = async ({ locals, url, params }) => {
  const { auth, userState, profileId } = locals

  if (!auth.user) {
    throw redirect(303, "/login")
  }

  // Only redirect users whose onboarding is actually complete.
  // A populated name and phone number do not prove onboarding activation.
  if (userState?.isVerified && _hasFullProfile(userState.profile)) {
    const next = url.searchParams.get("next")

    const intent =
      ((userState.profile as any).kyc_intent as string | null) ?? params.intent

    let nextPath: string | null = null

    if (next) {
      try {
        const target = new URL(next, url)

        if (
          target.origin === url.origin &&
          target.pathname.startsWith("/") &&
          !target.pathname.startsWith("//")
        ) {
          nextPath = target.pathname + target.search + target.hash
        }
      } catch {
        // Ignore malformed return URLs and use the role dashboard.
      }
    }

    throw redirect(
      303,
      nextPath ?? intentToDashboard(intent ?? "passenger"),
    )
  }

  const { profile, organizations, linkedOrgIds } = await loadProfileFormData(
    profileId,
  )

  const resolvedOrganizations: Organization[] =
    organizations.length > 0
      ? organizations
      : parseSaccoDataset(rawSaccos).map((item, idx) => ({
          id: `seed-${idx}`,
          name: item.sacco_company,
          county: "Other",
          type: "SACCO / Company",
        }))

  return {
    profile,
    organizations: resolvedOrganizations,
    linkedOrgIds,
    returnTo: url.searchParams.get("next") ?? null,
    user: { email: auth.user.email ?? "" },
  }
}

// ── Actions ───────────────────────────────────────────────────────────────────


export const actions: Actions = {
  // ── Update profile ─────────────────────────────────────────────────────────

  updateProfile: async ({ request, locals, params }) => {
    const { auth, profileId } = locals

    if (!auth.user) {
      throw redirect(303, "/login")
    }

    const formData = await request.formData()
    const returnTo = (formData.get("returnTo") as string | null) ?? null

    const raw = {
      fullName: (formData.get("fullName") as string | null)?.trim() ?? "",
      phone: (formData.get("phone") as string | null)?.trim() ?? "",
      companyName: (formData.get("companyName") as string | null)?.trim() ?? "",
      website: (formData.get("website") as string | null)?.trim() ?? "",
      startingLocations:
        (formData.get("startingLocations") as string | null)?.trim() ?? "",
      destinations:
        (formData.get("destinations") as string | null)?.trim() ?? "",
      highwayCorridors: formData.getAll("highwayCorridors") as string[],
      routesToTrack: formData.getAll("routesToTrack") as string[],
      preferredVehicleType: formData.getAll("preferredVehicleType") as string[],
      socialMediaLinks:
        (formData.get("socialMediaLinks") as string | null)?.trim() ?? "",
      emergencyContacts:
        (formData.get("emergencyContacts") as string | null)?.trim() ?? "",
      languagesSpoken: formData.getAll("languagesSpoken") as string[],
      timeZone: (formData.get("timeZone") as string | null)?.trim() ?? "",
      workingHoursStart:
        (formData.get("workingHoursStart") as string | null)?.trim() ?? "",
      workingHoursEnd:
        (formData.get("workingHoursEnd") as string | null)?.trim() ?? "",
      orgIds: formData.getAll("org_ids") as string[],
    }

    // Validate submitted profile data before attempting persistence.
    const parsed = profileCreateSchema.safeParse(raw)

    if (!parsed.success) {
      return fail(400, {
        errorFields: parsed.error.flatten().fieldErrors,
        errorMessage: "Validation failed",
        returnTo,
        ...raw,
      })
    }

    const input = parsed.data

    // Persist profile and activate onboarding transactionally.
    const result = await saveProfile(profileId, input, {
      completeOnboarding: true,
    })

    if ("fields" in result) {
      return fail(400, {
        errorFields: result.fields,
        errorMessage: result.message,
        returnTo,
        ...input,
      })
    }

    if ("serverError" in result) {
      return fail(500, {
        errorFields: [],
        errorMessage: result.serverError,
        returnTo,
        ...input,
      })
    }

    // Track successful completion of step 3 after persistence.
    trackOnboarding(auth.user.id, "onboarding_step_completed", {
      intent: params.intent,
      step: 3,
      step_name: STEP_NAMES[2],
      total_steps: STEP_NAMES.length,
    })

    // Only track onboarding completion on the actual DB transition to ACTIVE.
    if (result.onboardingCompleted) {
      trackOnboarding(auth.user.id, "onboarding_completed", {
        intent: params.intent,
        source: "profile_completion",
      })
    }

    // ── Post-save redirect ───────────────────────────────────────────────────

    const returnPath = returnTo
      ? withRebootstrap(returnTo, request.url)
      : null

    if (returnPath) {
      throw redirect(303, returnPath)
    }

    // Re-read intent: userState was resolved before this save.
    const [fresh] = await withProfileContext(profileId, (tx) =>
      tx`
        SELECT kyc_intent
        FROM profiles
        WHERE id = ${profileId}
        LIMIT 1
      `,
    )

    const intent = (fresh?.kyc_intent as string | null) ?? params.intent

    throw redirect(
      303,
      `${intentToDashboard(intent ?? "passenger")}?rebootstrap=1`,
    )
  },

  // ── Track onboarding steps ─────────────────────────────────────────────────

  trackStep: async ({ request, locals, params }) => {
    const { auth } = locals

    if (!auth.user) {
      throw redirect(303, "/login")
    }

    const fd = await request.formData()
    const step = Number(fd.get("step"))

    const completion = Math.min(
      1,
      Math.max(0, Number(fd.get("completion")) || 0),
    )

    if (!Number.isInteger(step) || step < 1 || step >= STEP_NAMES.length) {
      return fail(400)
    }

    trackOnboarding(auth.user.id, "onboarding_step_advanced", {
      intent: params.intent,
      step,
      step_name: STEP_NAMES[step - 1],
      total_steps: STEP_NAMES.length,
      completion,
    })

    return { observed: true }
  },
}

