import type { PartitionTile } from './types'

const DATASET_KEY = /^[a-zA-Z0-9][a-zA-Z0-9_-]*$/

export function buildPartitionUrl(
  datasetKey: string,
  tile: Pick<PartitionTile, 'z' | 'x' | 'y'>,
): string {
  if (!DATASET_KEY.test(datasetKey)) {
    throw new Error('Invalid HiMap dataset key')
  }

  const { z, x, y } = tile

  if (
    !Number.isSafeInteger(z) ||
    !Number.isSafeInteger(x) ||
    !Number.isSafeInteger(y) ||
    z < 0 ||
    z > 30 ||
    x < 0 ||
    y < 0 ||
    x >= 2 ** z ||
    y >= 2 ** z
  ) {
    throw new Error('Invalid HiMap partition coordinates')
  }

  return `/map-data/partitions/${encodeURIComponent(datasetKey)}/${z}/${x}/${y}.parquet`
}
