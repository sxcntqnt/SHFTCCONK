
// src/lib/map/services/MapService.service.ts
//
// Map Service: server-side orchestrator.
//
// ARCHITECTURE BOUNDARY
//   Server owns:
//     VehicleTrafficController -> Hypnotiz telemetry and query API.
//
//   Browser owns:
//     DuckDB WASM -> static spatial data.
//     VehicleTrafficClient -> direct live vehicle stream from Hypnotiz.
//     MapLibre -> map rendering.
//
//   HiMap owns static map data. This service does not proxy map tiles
//   or manage browser DuckDB.
//
//   ClickHouse is not accessed directly from this service.
//
// LIFECYCLE
//   createMapService(config) -> service.start()
//   service.stop() -> controller shutdown

import type {
  BoundingBox as MapBoundingBox,
  TrafficNode,
  CorridorAnalytics,
  Vehicle,
  MapServiceConfig,
} from '../types/MapTypes'

import {
  VehicleTrafficController,
  type TrafficNode as ControllerTrafficNode,
  type TrafficEdge,
} from '$lib/realtime/vehicleTrafficController.server'

import type {
  AttentionItem,
  BoundingBox as ControllerBoundingBox,
  ClientContext,
} from '$lib/realtime/hypntyz'


// ============================================================================
// Type adapters
// ============================================================================

/** MapTypes uses { northEast, southWest }; controller uses flat bounds. */
function toControllerBounds(
  bounds: MapBoundingBox,
): ControllerBoundingBox {
  return {
    minLat: bounds.southWest.lat,
    maxLat: bounds.northEast.lat,
    minLng: bounds.southWest.lng,
    maxLng: bounds.northEast.lng,
  }
}

/** AttentionItem (vehicle kind) -> MapTypes Vehicle. */
function adaptToVehicle(item: AttentionItem): Vehicle {
  return {
    id: item.id,
    lat: item.lat,
    lng: item.lng,
    heading: item.heading ?? 0,
    speed: item.speed ?? 0,
    route_id: '',
    updated_at: new Date().toISOString(),
  }
}

/** ControllerTrafficNode -> MapTypes TrafficNode. */
function adaptTrafficNode(
  n: ControllerTrafficNode,
): TrafficNode {
  return {
    id: n.id,
    lat: n.lat,
    lng: n.lng,
    type: n.type,
    saturation: n.saturation,
    passenger_throughput: n.passengerThroughput,
    average_dwell_time: n.averageDwellTime,
    updated_at: n.updatedAt,
  }
}

/** TrafficEdge -> CorridorAnalytics. */
function adaptEdgeToCorridor(
  e: TrafficEdge,
): CorridorAnalytics {
  return {
    corridor_id: e.corridorId,
    lat: e.lat,
    lng: e.lng,
    speed: e.speed,
    congestion: e.congestion,
    updated_at: e.updatedAt,
  }
}


// ============================================================================
// Regional subscription context
// ============================================================================

const DEFAULT_REGION_BOUNDS: MapBoundingBox = {
  northEast: { lat: -1.15, lng: 36.95 },
  southWest: { lat: -1.45, lng: 36.65 },
}

function buildRegionalContext(
  bounds: MapBoundingBox,
): ClientContext {
  const viewport = toControllerBounds(bounds)

  return {
    viewport,
    center: {
      lat: (viewport.minLat + viewport.maxLat) / 2,
      lng: (viewport.minLng + viewport.maxLng) / 2,
    },
    zoom: 11,
    budget: {
      total: 5_000,
      reserved: {
        anomalies: 500,
        clusters: 200,
      },
    },
    policy: {
      includeAnomalies: true,
      includeHighSpeed: true,
    },
  }
}


// ============================================================================
// MapService
// ============================================================================

export class MapService {
  private controller: VehicleTrafficController

  private isRunning = false
  private startPromise: Promise<void> | null = null

  private regionalBounds: MapBoundingBox = DEFAULT_REGION_BOUNDS

  constructor(config: MapServiceConfig) {
    this.controller = new VehicleTrafficController({
      hypnotiz: {
        url:
          config.hypnotiz?.url ??
          process.env.HYPNOTIZ_URL ??
          'http://localhost:8901',

        regionId:
          config.hypnotiz?.regionId ??
          process.env.HYPNOTIZ_REGION ??
          'default',

        maxVehiclesPerClient: 5_000,
        enableBackpressure: true,
      },

      localScoreThreshold: 0.2,

      clientId: `map-service-${process.env.REGION_ID ?? 'default'}`,
    })
  }


  // ==========================================================================
  // Lifecycle
  // ==========================================================================

  async start(): Promise<void> {
    if (this.isRunning) return
    if (this.startPromise) return this.startPromise

    this.startPromise = this._doStart().catch((err) => {
      this.startPromise = null
      throw err
    })

    return this.startPromise
  }

  private async _doStart(): Promise<void> {
    console.log('[MapService] Starting...')

    // Register observability listeners before connecting.
    this._wireControllerEvents()

    // Subscribe before connect so Hypnotiz has registered the client.
    console.log('[MapService] Subscribing controller...')

    this.regionalBounds = DEFAULT_REGION_BOUNDS

    await this.controller.subscribe(
      buildRegionalContext(this.regionalBounds),
    )

    console.log('[MapService] Connecting controller...')

    await this.controller.connect()

    console.log('[MapService] Stream established — listening to Hypnotiz')

    this.isRunning = true

    console.log('[MapService] Online')
  }

  async stop(): Promise<void> {
    if (!this.isRunning) return

    await this.controller.disconnect()

    this.isRunning = false
    this.startPromise = null

    console.log('[MapService] Stopped')
  }


  // ==========================================================================
  // Controller observability
  // ==========================================================================

  private _wireControllerEvents(): void {
    this.controller.on('state:change', (state) => {
      console.log(`[MapService] Controller state -> ${state}`)
    })

    this.controller.on('error', (err) => {
      console.error(
        '[MapService] Controller error:',
        err.message ?? err,
      )
    })
  }


  // ==========================================================================
  // Query API
  //
  // All queries delegate to the controller -> Hypnotiz.
  // No SQL or browser DuckDB access in this file.
  // ==========================================================================

  async getTrafficNodes(
    bounds: MapBoundingBox,
    options?: {
      nodeTypes?: string[]
      minSaturation?: number
    },
  ): Promise<TrafficNode[]> {
    this._ensureRunning()

    const raw = await this.controller.queryTrafficNodes(
      toControllerBounds(bounds),
    )

    const nodes = raw.map(adaptTrafficNode)

    return options?.minSaturation
      ? nodes.filter(
          (node) => node.saturation >= options.minSaturation!,
        )
      : nodes
  }

  async getNodeById(id: string): Promise<TrafficNode | null> {
    this._ensureRunning()

    const aggs = await this.controller.queryTrafficAggregations(
      id,
      5,
    )

    if (aggs.length === 0) return null

    const latest = aggs[aggs.length - 1]

    return {
      id,
      lat: 0,
      lng: 0,
      type: 'unknown',
      saturation: latest.avgSaturation,
      passenger_throughput: latest.totalThroughput,
      average_dwell_time: 0,
      updated_at: latest.lastUpdate,
    }
  }

  async getVehicles(
    bounds: MapBoundingBox,
  ): Promise<Vehicle[]> {
    this._ensureRunning()

    // Prefer the controller's local snapshot.
    // Fall back to its HTTP query when no local state exists.
    const localContext = this._buildQueryContext(bounds)

    const localResult = this.controller.selectLocal(localContext)

    if (localResult.items.length > 0) {
      return localResult.items
        .filter((item) => item.kind === 'vehicle')
        .map(adaptToVehicle)
    }

    const items = await this.controller.queryVehicles(
      toControllerBounds(bounds),
    )

    return items
      .filter((item) => item.kind === 'vehicle')
      .map(adaptToVehicle)
  }

  async getCorridorAnalytics(
    bounds: MapBoundingBox,
  ): Promise<CorridorAnalytics[]> {
    this._ensureRunning()

    const edges = await this.controller.queryTrafficEdges(
      toControllerBounds(bounds),
    )

    return edges.map(adaptEdgeToCorridor)
  }


  // ==========================================================================
  // Health
  // ==========================================================================

  async getHealth() {
    const controllerHealth = await this.controller.healthCheck()
    const controllerMetrics = this.controller.getMetrics()

    return {
      healthy: controllerHealth.healthy,

      hypnotiz: {
        reachable: controllerHealth.hypnotizReachable,
        state: controllerHealth.currentState,
        uptime: controllerMetrics.connectionUptime,
        reconnects: controllerMetrics.reconnectCount,
        backpressureEvents: controllerMetrics.backpressureEvents,
        avgBrainLatencyMs: controllerMetrics.averageBrainLatencyMs,
        itemsPerTick: controllerMetrics.averageItemsPerTick,
      },
    }
  }


  // ==========================================================================
  // Private helpers
  // ==========================================================================

  private _ensureRunning(): void {
    if (!this.isRunning) {
      throw new Error(
        '[MapService] Not started — call start() first',
      )
    }
  }

  private _buildQueryContext(
    bounds: MapBoundingBox,
  ): ClientContext {
    const controllerBounds = toControllerBounds(bounds)

    return {
      viewport: controllerBounds,

      center: {
        lat:
          (controllerBounds.minLat + controllerBounds.maxLat) / 2,
        lng:
          (controllerBounds.minLng + controllerBounds.maxLng) / 2,
      },

      zoom: 13,

      budget: {
        total: 1_000,
        reserved: {
          anomalies: 50,
          clusters: 50,
        },
      },

      policy: {
        includeAnomalies: true,
        includeHighSpeed: true,
      },
    }
  }
}


// ============================================================================
// Singleton — one instance per process lifetime
// ============================================================================

let instance: MapService | null = null

export async function createMapService(
  config: MapServiceConfig,
): Promise<MapService> {
  instance = new MapService(config)
  return instance
}

export function getMapService(): MapService | null {
  return instance
}

