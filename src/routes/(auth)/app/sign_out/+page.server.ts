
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
  logout: async ({ cookies }) => {
    const accessToken = cookies.get("access_token")

    if (!accessToken) {
      clearAccessTokenCookie(cookies)
      throw redirect(303, "/")
    }

    try {
      const result = await logout(accessToken)

      forwardAuthServiceCookie(cookies, result.setCookie)
      clearAccessTokenCookie(cookies)
    } catch (error) {
      console.error("[sign_out] Logout failed:", error)

      return fail(502, {
        message: "We couldn't sign you out. Please try again.",
      })
    }

    throw redirect(303, "/")
  },
}
