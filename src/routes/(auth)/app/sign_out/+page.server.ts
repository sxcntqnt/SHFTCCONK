
import { fail, redirect } from "@sveltejs/kit"
import type { Actions, PageServerLoad } from "./$types"

import {
  logout,
  forwardAuthServiceCookie,
  clearAccessTokenCookie,
} from "$lib/server/auth-client"

export const load: PageServerLoad = ({ locals }) => {
  return {
    csrfToken: locals.csrfToken,
  }
}

export const actions: Actions = {
  default: async ({ cookies }) => {
    const accessToken = cookies.get("access_token")

    if (!accessToken) {
      clearAccessTokenCookie(cookies)
      throw redirect(303, "/")
    }

    try {
      const result = await logout(accessToken)

      // Expire the Go auth service's refresh cookie.
      forwardAuthServiceCookie(cookies, result.setCookie)

      // Expire the application's access token.
      clearAccessTokenCookie(cookies)

      throw redirect(303, "/")
    } catch (error) {
      // SvelteKit redirects are thrown responses, not ordinary errors.
      if (
        error &&
        typeof error === "object" &&
        "status" in error &&
        error.status === 303
      ) {
        throw error
      }

      console.error("[sign_out] Logout failed:", error)

      return fail(502, {
        message: "We couldn't sign you out. Please try again.",
      })
    }
  },
}

