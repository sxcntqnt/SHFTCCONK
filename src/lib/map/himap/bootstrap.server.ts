import { logger } from '$lib/utils/logger'
import { himapGet } from './client.server'
import { buildPartitionUrl } from './partition-url'
import type {
  DatasetInfo,
  MapBootstrap,
  PartitionManifest,
  PartitionTile,
  TownSummary,
} from './types'

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function requiredString(value: unknown, field: string): string {
  if (typeof value !== 'string' || !value.trim()) {
    throw new Error(`Invalid HiMap response: ${field} must be a non-empty string`)
  }

  return value
}

function nullableString(value: unknown, field: string): string | null {
  if (value === null) return null
  return requiredString(value, field)
}

function requiredNumber(value: unknown, field: string): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    throw new Error(`Invalid HiMap response: ${field} must be a finite number`)
  }

  return value
}

function requiredInteger(value: unknown, field: string): number {
  const result = requiredNumber(value, field)

  if (!Number.isSafeInteger(result) || result < 0) {
    throw new Error(`Invalid HiMap response: ${field} must be a non-negative integer`)
  }

  return result
}

function requiredBoolean(value: unknown, field: string): boolean {
  if (typeof value !== 'boolean') {
    throw new Error(`Invalid HiMap response: ${field} must be a boolean`)
  }

  return value
}

function numberArray(value: unknown, field: string): number[] {
  if (
    !Array.isArray(value) ||
    !value.every(
      (item) =>
        typeof item === 'number' &&
        Number.isSafeInteger(item) &&
        item >= 0,
    )
  ) {
    throw new Error(`Invalid HiMap response: ${field} must be an integer array`)
  }

  return value
}

function parseTown(value: unknown): TownSummary {
  if (!isRecord(value)) {
    throw new Error('Invalid HiMap response: town must be an object')
  }

  const center = value.center
  const extent = value.extent
  const bbox = value.bbox

  if (!isRecord(center) || !isRecord(extent) || !isRecord(bbox)) {
    throw new Error('Invalid HiMap response: town geometry is incomplete')
  }

  return {
    key: requiredString(value.key, 'town.key'),
    name: requiredString(value.name, 'town.name'),
    country_code: nullableString(value.country_code, 'town.country_code'),
    dataset_key: nullableString(value.dataset_key, 'town.dataset_key'),
    building_dataset_key: nullableString(
      value.building_dataset_key,
      'town.building_dataset_key',
    ),
    center: {
      lat: requiredNumber(center.lat, 'town.center.lat'),
      lng: requiredNumber(center.lng, 'town.center.lng'),
    },
    extent: {
      lat_extent: requiredNumber(extent.lat_extent, 'town.extent.lat_extent'),
      lng_extent: requiredNumber(extent.lng_extent, 'town.extent.lng_extent'),
    },
    bbox: {
      sw_lng: requiredNumber(bbox.sw_lng, 'town.bbox.sw_lng'),
      sw_lat: requiredNumber(bbox.sw_lat, 'town.bbox.sw_lat'),
      ne_lng: requiredNumber(bbox.ne_lng, 'town.bbox.ne_lng'),
      ne_lat: requiredNumber(bbox.ne_lat, 'town.bbox.ne_lat'),
    },
    bbox_area_km2: requiredNumber(
      value.bbox_area_km2,
      'town.bbox_area_km2',
    ),
    linked: requiredBoolean(value.linked, 'town.linked'),
    has_buildings: requiredBoolean(
      value.has_buildings,
      'town.has_buildings',
    ),
  }
}

function parseTownCatalogue(value: unknown): TownSummary[] {
  if (!isRecord(value) || !Array.isArray(value.towns)) {
    throw new Error('Invalid HiMap response: town catalogue is malformed')
  }

  return value.towns.map(parseTown)
}

function parseDataset(value: unknown): DatasetInfo {
  if (!isRecord(value)) {
    throw new Error('Invalid HiMap response: dataset must be an object')
  }

  return {
    key: requiredString(value.key, 'dataset.key'),
    country: requiredString(value.country, 'dataset.country'),
    base_path: requiredString(value.base_path, 'dataset.base_path'),
    h3_resolutions: numberArray(
      value.h3_resolutions,
      'dataset.h3_resolutions',
    ),
    has_buildings: requiredBoolean(
      value.has_buildings,
      'dataset.has_buildings',
    ),
    has_roads: requiredBoolean(value.has_roads, 'dataset.has_roads'),
    country_filter: nullableString(
      value.country_filter,
      'dataset.country_filter',
    ),
    bbox: value.bbox,
  }
}

function parsePartitionTile(value: unknown): PartitionTile {
  if (!isRecord(value)) {
    throw new Error('Invalid HiMap response: partition tile must be an object')
  }

  const priority = value.fetchPriority

  if (
    priority !== 'immediate' &&
    priority !== 'background' &&
    priority !== 'defer'
  ) {
    throw new Error('Invalid HiMap response: invalid fetchPriority')
  }

  const z = requiredInteger(value.z, 'tile.z')
  const x = requiredInteger(value.x, 'tile.x')
  const y = requiredInteger(value.y, 'tile.y')

  if (z > 30 || x >= 2 ** z || y >= 2 ** z) {
    throw new Error('Invalid HiMap response: tile coordinates are out of range')
  }

  return {
    z,
    x,
    y,
    featureCount: requiredInteger(value.featureCount, 'tile.featureCount'),
    entropyScore: requiredNumber(value.entropyScore, 'tile.entropyScore'),
    compressedSizeBytes: requiredInteger(
      value.compressedSizeBytes,
      'tile.compressedSizeBytes',
    ),
    partitionRunId: requiredString(
      value.partitionRunId,
      'tile.partitionRunId',
    ),
    fetchPriority: priority,
    parquetUrl: requiredString(value.parquetUrl, 'tile.parquetUrl'),
    // Assigned by the resolver, never trusted from the upstream response.
    partitionUrl: '',
  }
}

function parseManifest(value: unknown): PartitionManifest {
  if (!isRecord(value) || !Array.isArray(value.tileKeys)) {
    throw new Error('Invalid HiMap response: partition manifest is malformed')
  }

  if (!isRecord(value.budgetHint)) {
    throw new Error('Invalid HiMap response: budgetHint is malformed')
  }

  return {
    countryCode: requiredString(value.countryCode, 'manifest.countryCode'),
    tileZoom: requiredInteger(value.tileZoom, 'manifest.tileZoom'),
    h3Resolutions: numberArray(
      value.h3Resolutions,
      'manifest.h3Resolutions',
    ),
    generatedAt: requiredString(value.generatedAt, 'manifest.generatedAt'),
    tile_count: requiredInteger(value.tile_count, 'manifest.tile_count'),
    total_features: requiredInteger(
      value.total_features,
      'manifest.total_features',
    ),
    tileKeys: value.tileKeys.map(parsePartitionTile),
    budgetHint: {
      maxImmediateBytes: requiredInteger(
        value.budgetHint.maxImmediateBytes,
        'manifest.budgetHint.maxImmediateBytes',
      ),
      maxBackgroundBytes: requiredInteger(
        value.budgetHint.maxBackgroundBytes,
        'manifest.budgetHint.maxBackgroundBytes',
      ),
    },
  }
}

function normalizeCity(value: string): string {
  return value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim()
}

function resolveTown(
  city: string,
  towns: TownSummary[],
): TownSummary | null {
  const normalizedCity = normalizeCity(city)

  return (
    towns.find(
      (town) =>
        normalizeCity(town.key) === normalizedCity ||
        normalizeCity(town.name) === normalizedCity,
    ) ?? null
  )
}

export async function resolveMapBootstrap(
  city: string | null | undefined,
): Promise<MapBootstrap | null> {
  if (!city?.trim()) return null

  const catalogueResponse = await himapGet('towns')
  const towns = parseTownCatalogue(catalogueResponse)
  const town = resolveTown(city, towns)

  if (!town?.dataset_key) {
    logger.debug('[himap:bootstrap] No linked dataset found for city', {
      city,
      matchedTown: town?.key ?? null,
    })
    return null
  }

  const datasetKey = town.dataset_key

  const [datasetResponse, manifestResponse] = await Promise.all([
    himapGet(`datasets/${encodeURIComponent(datasetKey)}`),
    himapGet(`partitions/${encodeURIComponent(datasetKey)}/manifest`),
  ])

  const dataset = parseDataset(datasetResponse)
  const manifest = parseManifest(manifestResponse)

  if (dataset.key !== datasetKey) {
    logger.error('[himap:bootstrap] Dataset key mismatch', {
      city,
      expectedDatasetKey: datasetKey,
      actualDatasetKey: dataset.key,
    })
    throw new Error('HiMap dataset key does not match the resolved town')
  }

  const tileKeys = manifest.tileKeys.map((tile) => ({
    ...tile,
    partitionUrl: buildPartitionUrl(datasetKey, tile),
  }))

  if (manifest.tile_count !== tileKeys.length) {
    logger.warn(
      '[himap:bootstrap] Manifest tile_count does not match tileKeys length',
      {
        tile_count: manifest.tile_count,
        actual: tileKeys.length,
        datasetKey,
      },
    )
  }

  logger.info('[himap:bootstrap] Resolved map bootstrap', {
    city,
    townKey: town.key,
    datasetKey,
    tileCount: tileKeys.length,
  })

  return {
    town,
    dataset,
    manifest: {
      ...manifest,
      tileKeys,
    },
  }
}
