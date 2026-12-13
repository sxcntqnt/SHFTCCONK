// src/routes/(auth)/crew/dashboard/+layout.ts
//
// Crew dashboard access guard.
//
// AUTHORITY:
//   Authentication: root layout
//   Onboarding: userStateHandle
//   Crew eligibility: activateCrewContext()

import { redirect } from "@sveltejs/kit"
import type { LayoutLoad } from "./$types"

import { activateCrewContext } from "$lib/features/auth/contexts/crew.context"

export const load: LayoutLoad = async ({ parent, url }) => {
  const { session, user, userState } = await parent()

  if (!session || !user) {
    const returnTo = url.pathname + url.search

    redirect(
      303,
      `/login/sign_in?next=${encodeURIComponent(returnTo)}`,
    )
  }

  if (!userState || !userState.isVerified) {
    redirect(303, "/onboarding")
  }

  if (!activateCrewContext(userState)) {
    redirect(303, "/app/dashboard")
  }

  return {
    session,
    user,
    userState,
  }
}
