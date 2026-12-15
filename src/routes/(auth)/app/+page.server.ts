// src/routes/(auth)/app/+page.server.ts
//
// Authenticated application entry point.
//
// Delegate role and destination resolution to the existing
// /app/dashboard route. It already handles passengers, crew,
// administrators, and organization contexts.

import { redirect } from "@sveltejs/kit"
import type { PageServerLoad } from "./$types"

export const load: PageServerLoad = async () => {
  redirect(303, "/app/dashboard")
}
