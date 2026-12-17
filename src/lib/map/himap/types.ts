export interface TownSummary {
  key: string
  name: string
  country_code: string | null
  dataset_key: string | null
  building_dataset_key: string | null
  center: {
    lat: number
    lng: number
  }
  extent: {
    lat_extent: number
    lng_extent: number
  }
  bbox: {
    sw_lng: number
    sw_lat: number
    ne_lng: number
    ne_lat: number
  }
  bbox_area_km2: number
  linked: boolean
  has_buildings: boolean
}

export interface DatasetInfo {
  key: string
  country: string
  base_path: string
  h3_resolutions: number[]
  has_buildings: boolean
  has_roads: boolean
  country_filter: string | null
  bbox: unknown
}

export interface PartitionTile {
  z: number
  x: number
  y: number
  featureCount: number
  entropyScore: number
  compressedSizeBytes: number
  partitionRunId: string
  fetchPriority: 'immediate' | 'background' | 'defer'
  parquetUrl: string
  partitionUrl: string
}

export interface PartitionManifest {
  countryCode: string
  tileZoom: number
  h3Resolutions: number[]
  generatedAt: string
  tile_count: number
  total_features: number
  tileKeys: PartitionTile[]
  budgetHint: {
    maxImmediateBytes: number
    maxBackgroundBytes: number
  }
}

export interface MapBootstrap {
  town: TownSummary
  dataset: DatasetInfo
  manifest: PartitionManifest
}
