```ts
// src/routes/(auth)/crew/dashboard/+layout.ts
//
// Crew dashboard access guard.
//
// AUTHORITY:
//   - Authentication: root layout's resolved user/session.
//   - Onboarding: hooks.server.ts → userStateHandle.
//   - Crew eligibility: activateCrewContext().
//
// Only users with an active DRIVER or CONDUCTOR actor can access
// the crew dashboard.

import { redirect } from "@sveltejs/kit"
import type { LayoutLoad } from "./$types"

import { activateCrewContext } from "$lib/features/auth/contexts/crew.context"

export const load: LayoutLoad = async ({ parent, url }) => {
  const {
    session,
    user,
    userState,
  } = await parent()

  // Authentication guard.
  if (!session || !user) {
    const returnTo = url.pathname + url.search

    redirect(
      303,
      `/login/sign_in?next=${encodeURIComponent(returnTo)}`,
    )
  }

  // UserStateHandle should already have resolved domain state.
  // Never fabricate a crew context when resolution is unavailable.
  if (!userState || !userState.isVerified) {
    redirect(303, "/onboarding")
  }

  // Only active DRIVER or CONDUCTOR actors may enter the crew dashboard.
  if (!activateCrewContext(userState)) {
    redirect(303, "/app/dashboard")
  }

  return {
    session,
    user,
    userState,
  }
}
```
