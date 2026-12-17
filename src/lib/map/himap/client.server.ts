import { env } from '$env/dynamic/private'
import { logger } from '$lib/utils/logger'

export class HiMapError extends Error {
  constructor(
    message: string,
    public readonly status: number,
    public readonly body: unknown = null,
    options?: ErrorOptions,
  ) {
    super(message, options)
    this.name = 'HiMapError'
  }
}

function getConfig() {
  const rawBaseUrl = env.MAP_UPSTREAM_BASE_URL?.trim()

  if (!rawBaseUrl) {
    logger.error('[himap:client] MAP_UPSTREAM_BASE_URL is not configured')
    throw new Error('MAP_UPSTREAM_BASE_URL is not configured')
  }

  let baseUrl: URL

  try {
    baseUrl = new URL(rawBaseUrl)
  } catch (cause) {
    logger.error('[himap:client] MAP_UPSTREAM_BASE_URL is not a valid URL', {
      cause,
    })
    throw new Error('MAP_UPSTREAM_BASE_URL must be a valid URL', { cause })
  }

  if (!['http:', 'https:'].includes(baseUrl.protocol)) {
    logger.error('[himap:client] MAP_UPSTREAM_BASE_URL must use HTTP or HTTPS', {
      protocol: baseUrl.protocol,
    })
    throw new Error('MAP_UPSTREAM_BASE_URL must use HTTP or HTTPS')
  }

  if (baseUrl.username || baseUrl.password) {
    logger.error(
      '[himap:client] MAP_UPSTREAM_BASE_URL must not contain credentials',
    )
    throw new Error('MAP_UPSTREAM_BASE_URL must not contain credentials')
  }

  baseUrl.pathname = `${baseUrl.pathname.replace(/\/+$/, '')}/`
  baseUrl.search = ''
  baseUrl.hash = ''

  const configuredTimeout = Number(env.MAP_UPSTREAM_TIMEOUT_MS)
  const timeoutMs =
    Number.isFinite(configuredTimeout) && configuredTimeout > 0
      ? configuredTimeout
      : 5000

  return { baseUrl, timeoutMs }
}

export async function himapGet<T = unknown>(
  path: string,
  fetchFn: typeof fetch = fetch,
): Promise<T> {
  const { baseUrl, timeoutMs } = getConfig()

  // Only relative endpoint paths are accepted.
  if (
    !path ||
    path.startsWith('/') ||
    path.includes('\\') ||
    path.split('/').some((part) => !part || part === '.' || part === '..') ||
    path.includes('?') ||
    path.includes('#')
  ) {
    logger.warn('[himap:client] Rejected invalid request path', { path })
    throw new Error('Invalid HiMap request path')
  }

  const target = new URL(path, baseUrl)

  if (target.origin !== baseUrl.origin) {
    logger.warn('[himap:client] Rejected mismatched request origin', {
      path,
      targetOrigin: target.origin,
      expectedOrigin: baseUrl.origin,
    })
    throw new Error('Invalid HiMap request origin')
  }

  logger.debug('[himap:client] Fetching upstream endpoint', {
    path,
    timeoutMs,
  })

  let response: Response

  try {
    response = await fetchFn(target, {
      method: 'GET',
      headers: { Accept: 'application/json' },
      redirect: 'error',
      signal: AbortSignal.timeout(timeoutMs),
    })
  } catch (cause) {
    logger.error('[himap:client] Upstream request failed', {
      path,
      cause,
    })
    throw new HiMapError('HiMap request failed', 0, null, { cause })
  }

  const bodyText = await response.text()
  let body: unknown = null

  if (bodyText) {
    try {
      body = JSON.parse(bodyText)
    } catch {
      body = bodyText.slice(0, 2000)
    }
  }

  if (!response.ok) {
    logger.warn('[himap:client] Upstream returned non-OK status', {
      path,
      status: response.status,
    })
    throw new HiMapError(
      `HiMap returned HTTP ${response.status}`,
      response.status,
      body,
    )
  }

  return body as T
}
