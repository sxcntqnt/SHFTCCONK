// src/lib/map/services/Config.server.ts

import { env } from '$env/dynamic/private'
import type { MapServiceConfig } from '../types/MapTypes'

export function buildMapServiceConfig(): MapServiceConfig {
  return {
    hypnotiz: {
      url: env.HYPNOTIZ_URL,
      regionId: env.HYPNOTIZ_REGION,
    },
  }
}
