import { error } from '@sveltejs/kit'
import { env } from '$env/dynamic/private'
import type { RequestHandler } from './$types'

const DATASET_KEY = /^[a-zA-Z0-9][a-zA-Z0-9_-]*$/

function parseTileCoordinate(value: string | undefined): number | null {
  if (!value || !/^\d+$/.test(value)) return null

  const parsed = Number(value)
  return Number.isSafeInteger(parsed) ? parsed : null
}

export const GET: RequestHandler = async ({ params, fetch }) => {
  const { dataset } = params
  const z = parseTileCoordinate(params.z)
  const x = parseTileCoordinate(params.x)
  const y = parseTileCoordinate(params.y)

  if (!dataset || !DATASET_KEY.test(dataset)) {
    error(400, 'Invalid dataset key')
  }

  if (
    z === null ||
    x === null ||
    y === null ||
    z > 30 ||
    x >= 2 ** z ||
    y >= 2 ** z
  ) {
    error(400, 'Invalid partition coordinates')
  }

  const rawBaseUrl = env.MAP_UPSTREAM_BASE_URL?.trim()

  if (!rawBaseUrl) {
    console.error('[map-data] MAP_UPSTREAM_BASE_URL is not configured')
    error(503, 'Map data service is unavailable')
  }

  let baseUrl: URL

  try {
    baseUrl = new URL(rawBaseUrl)
  } catch {
    console.error('[map-data] Invalid MAP_UPSTREAM_BASE_URL')
    error(503, 'Map data service is unavailable')
  }

  if (!['http:', 'https:'].includes(baseUrl.protocol)) {
    error(503, 'Map data service is unavailable')
  }

  baseUrl.pathname = `${baseUrl.pathname.replace(/\/+$/, '')}/`

  const configuredTimeout = Number(env.MAP_UPSTREAM_TIMEOUT_MS)
  const timeoutMs =
    Number.isFinite(configuredTimeout) && configuredTimeout > 0
      ? configuredTimeout
      : 5000

  const path =
    `partitions/${encodeURIComponent(dataset)}/${z}/${x}/${y}.parquet`

  const target = new URL(path, baseUrl)

  let upstream: Response

  try {
    upstream = await fetch(target, {
      method: 'GET',
      headers: { Accept: 'application/octet-stream' },
      redirect: 'error',
      signal: AbortSignal.timeout(timeoutMs),
    })
  } catch (cause) {
    console.error('[map-data] HiMap partition request failed:', cause)
    error(502, 'Map data service is unavailable')
  }

  if (!upstream.ok) {
    if (upstream.status === 404) {
      error(404, 'Partition not found')
    }

    console.error(
      `[map-data] HiMap returned HTTP ${upstream.status} for ${path}`,
    )
    error(502, 'Map data service returned an error')
  }

  const headers = new Headers({
    'Content-Type':
      upstream.headers.get('content-type') ?? 'application/vnd.apache.parquet',
    'X-Content-Type-Options': 'nosniff',
  })

  for (const name of [
    'content-length',
    'cache-control',
    'etag',
    'last-modified',
  ]) {
    const value = upstream.headers.get(name)
    if (value) headers.set(name, value)
  }

  return new Response(upstream.body, {
    status: 200,
    headers,
  })
}
