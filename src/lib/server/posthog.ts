// src/lib/server/posthog.ts
// Server-side PostHog singleton using posthog-node

import { PostHog } from "posthog-node"
import {
  PUBLIC_POSTHOG_KEY,
  PUBLIC_POSTHOG_HOST,
} from "$env/static/public"
import { logger } from "$lib/utils/logger"

let posthogClient: PostHog | null = null

export function getPostHogClient(): PostHog {
  if (!posthogClient) {
    posthogClient = new PostHog(PUBLIC_POSTHOG_KEY, {
      host: PUBLIC_POSTHOG_HOST,
      flushAt: 1,
      flushInterval: 0,
    })

    posthogClient.on("error", (err) => {
      logger.warn("[analytics] PostHog delivery error", {
        error: err instanceof Error ? err.message : String(err),
      })
    })
  }

  return posthogClient
}

export async function shutdownPostHog(): Promise<void> {
  if (posthogClient) {
    await posthogClient.shutdown()
    posthogClient = null
  }
}

