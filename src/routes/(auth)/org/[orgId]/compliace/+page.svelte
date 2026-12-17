
<script lang="ts">
  import { onMount, onDestroy } from "svelte"
  import {
    complianceEventStore,
    complianceAlertStore,
    initCompliance,
    destroyCompliance,
    type ComplianceEvent,
    type ComplianceAlert,
  } from "$lib/features/compliance/stores/compliance"

  import GlassCard from "$lib/components/GlassCard.svelte"
  import DuckDBTileProvider from "$lib/map/components/MapCache.svelte"

  type Props = {
    data: {
      orgId: string
      mapBootstrap?: {
        manifest: import("$lib/map/himap/bootstrap.server").PartitionManifest | null
      } | null
      vehicleCount: number
      alertsCount: number
      error?: string
    }
  }

  let { data }: Props = $props()

  // Compliance store state
  let events = $state<ComplianceEvent[]>([])
  let alerts = $state<ComplianceAlert[]>([])

  const criticalEvents = $derived(
    events.filter(
      (event) =>
        event.severity === "HIGH" || event.severity === "MEDIUM",
    ),
  )

  const flaggedVehicles = $derived(
    alerts.filter(
      (alert) =>
        alert.status === "EXPIRED" || alert.status === "WARNING",
    ),
  )

  const uniqueVehicles = $derived(
    new Set(events.map((event) => event.vehicleId)).size,
  )

  // MapLibre state
  let mapContainer: HTMLDivElement | undefined = $state()
  let mapInstance: any = null
  let duckDBReady = false
  let mapInitialized = false

  // Convert compliance events into GeoJSON.
  function getComplianceFeatures() {
    const features = events.flatMap((event) => {
      const latitude = Number(event.metadata?.gpsLat)
      const longitude = Number(event.metadata?.gpsLng)

      if (
        !Number.isFinite(latitude) ||
        !Number.isFinite(longitude) ||
        latitude < -90 ||
        latitude > 90 ||
        longitude < -180 ||
        longitude > 180
      ) {
        return []
      }

      return [
        {
          type: "Feature",
          id: event.id,
          geometry: {
            type: "Point",
            coordinates: [longitude, latitude],
          },
          properties: {
            id: event.id,
            vehicleId: event.vehicleId,
            name: event.vehicleId,
            type: event.type,
            severity: event.severity,
            status: event.severity,
            message: event.message,
            timestamp: event.timestamp,
          },
        },
      ]
    })

    return {
      type: "FeatureCollection",
      features,
    }
  }

  // Update the GeoJSON source whenever the store changes.
  function updateComplianceLayer() {
    if (!mapInstance) return

    const source = mapInstance.getSource("complianceEvents")

    if (source) {
      source.setData(getComplianceFeatures())
    }
  }

  function createPopupContent(properties: Record<string, any>) {
    // Use textContent rather than interpolating event data into HTML.
    // This prevents stored event messages from becoming executable markup.
    const container = document.createElement("div")
    container.className = "compliance-popup"

    const title = document.createElement("strong")
    title.textContent = properties.name ?? properties.vehicleId ?? "Vehicle"

    const severity = document.createElement("p")
    severity.textContent = `Severity: ${properties.severity ?? "Unknown"}`

    const eventType = document.createElement("p")
    eventType.textContent = `Type: ${properties.type ?? "Unknown"}`

    const message = document.createElement("p")
    message.textContent = properties.message ?? ""

    const timestamp = document.createElement("small")
    timestamp.textContent = properties.timestamp
      ? new Date(properties.timestamp).toLocaleString()
      : ""

    container.append(title, severity, eventType, message, timestamp)

    return container
  }

  function initMap() {
    if (
      !mapContainer ||
      mapInstance ||
      mapInitialized ||
      typeof window === "undefined"
    ) {
      return
    }

    mapInitialized = true

    import("maplibre-gl")
      .then((mod) => {
        if (!mapContainer || mapInstance) {
          mapInitialized = false
          return
        }

        const maplibregl = mod.default

        const initialEvent = events.find((event) => {
          const lat = Number(event.metadata?.gpsLat)
          const lng = Number(event.metadata?.gpsLng)

          return (
            Number.isFinite(lat) &&
            Number.isFinite(lng) &&
            lat >= -90 &&
            lat <= 90 &&
            lng >= -180 &&
            lng <= 180
          )
        })

        const initialLat = initialEvent
          ? Number(initialEvent.metadata?.gpsLat)
          : -1.2921

        const initialLng = initialEvent
          ? Number(initialEvent.metadata?.gpsLng)
          : 36.8219

        const sources: Record<string, any> = {}

        const layers: any[] = [
          {
            id: "background",
            type: "background",
            paint: {
              "background-color": "#f8f8f8",
            },
          },
        ]

        // Only reference the custom protocol after DuckDB registers it.
        if (duckDBReady) {
          sources.buildingTiles = {
            type: "vector",
            tiles: ["duckdb://tiles?z={z}&x={x}&y={y}"],
            minzoom: 0,
            maxzoom: 14,
          }

          layers.push({
            id: "building-layer",
            type: "fill-extrusion",
            source: "buildingTiles",
            "source-layer": "default",
            paint: {
              "fill-extrusion-color": "#e0e0e8",
              "fill-extrusion-height": [
                "coalesce",
                ["get", "height"],
                10,
              ],
              "fill-extrusion-base": 0,
              "fill-extrusion-opacity": 0.65,
            },
          })
        }

        // Dynamic compliance events are independent of static HiMap tiles.
        sources.complianceEvents = {
          type: "geojson",
          data: getComplianceFeatures(),
        }

        layers.push({
          id: "vehicles-layer",
          type: "circle",
          source: "complianceEvents",
          paint: {
            "circle-radius": [
              "interpolate",
              ["linear"],
              ["zoom"],
              8,
              4,
              14,
              9,
            ],
            "circle-color": [
              "match",
              ["get", "severity"],
              "HIGH",
              "#ef4444",
              "MEDIUM",
              "#f59e0b",
              "LOW",
              "#10b981",
              "#64748b",
            ],
            "circle-opacity": 0.9,
            "circle-stroke-width": 1.5,
            "circle-stroke-color": "#ffffff",
          },
        })

        mapInstance = new maplibregl.Map({
          container: mapContainer,
          style: {
            version: 8,
            sources,
            layers,
          },
          center: [initialLng, initialLat],
          zoom: 12,
        })

        mapInstance.on("click", "vehicles-layer", (event: any) => {
          const feature = event.features?.[0]

          if (!feature) return

          new maplibregl.Popup()
            .setLngLat(event.lngLat)
            .setDOMContent(
              createPopupContent(feature.properties ?? {}),
            )
            .addTo(mapInstance)
        })

        mapInstance.on("mouseenter", "vehicles-layer", () => {
          mapInstance.getCanvas().style.cursor = "pointer"
        })

        mapInstance.on("mouseleave", "vehicles-layer", () => {
          mapInstance.getCanvas().style.cursor = ""
        })

        mapInstance.on("load", () => {
          updateComplianceLayer()
        })

        mapInstance.on("error", (event: any) => {
          console.error("[compliance map] MapLibre error:", event.error)
        })
      })
      .catch((error) => {
        mapInitialized = false
        console.error("[compliance map] MapLibre initialization failed:", error)
      })
  }

  function handleProviderReady() {
    duckDBReady = true
    initMap()
  }

  function handleProviderError(error: Error) {
    console.error("[compliance map] DuckDB initialization failed:", error)

    // The compliance GeoJSON map can still work without static DuckDB tiles.
    duckDBReady = false
    initMap()
  }

  // Store lifecycle
  onMount(() => {
    const unsubscribeEvents = complianceEventStore.subscribe((value) => {
      events = value
      updateComplianceLayer()
    })

    const unsubscribeAlerts = complianceAlertStore.subscribe((value) => {
      alerts = value
    })

    // This page is currently the only consumer responsible for initialization.
    void initCompliance().catch((error) => {
      console.error("[compliance] Initialization failed:", error)
    })

    return () => {
      unsubscribeEvents()
      unsubscribeAlerts()
      void destroyCompliance()
    }
  })

  onDestroy(() => {
    mapInstance?.remove()
    mapInstance = null
    mapInitialized = false
  })
</script>

<h2 class="text-3xl font-bold mb-6">Compliance Monitoring</h2>

{#if data.error}
  <GlassCard class="mb-6 bg-red-50 border-red-200">
    <div class="text-red-800 p-4">
      <h3 class="font-semibold mb-1">Data Error</h3>
      <p>{data.error}</p>
    </div>
  </GlassCard>
{/if}

<!-- Summary cards -->
<div class="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-6 mb-6">
  <GlassCard>
    <h4 class="font-semibold mb-1">Total Events</h4>
    <p class="text-2xl font-bold">{events.length}</p>
  </GlassCard>

  <GlassCard>
    <h4 class="font-semibold mb-1">Critical</h4>
    <p class="text-2xl font-bold text-red-600">{criticalEvents.length}</p>
  </GlassCard>

  <GlassCard>
    <h4 class="font-semibold mb-1">Vehicles Monitored</h4>
    <p class="text-2xl font-bold">
      {data.vehicleCount || uniqueVehicles}
    </p>
  </GlassCard>

  <GlassCard>
    <h4 class="font-semibold mb-1">Flagged Vehicles</h4>
    <p class="text-2xl font-bold text-amber-600">
      {flaggedVehicles.length}
    </p>
  </GlassCard>
</div>

<!-- Compliance map -->
<GlassCard class="mb-6">
  <h3 class="text-xl font-semibold mb-2">Flagged Vehicles Map</h3>

  <p class="text-gray-600 mb-4">
    Vehicle positions and compliance severity from live compliance events.
  </p>

  <div class="relative w-full h-96 rounded-2xl overflow-hidden shadow-md">
    <DuckDBTileProvider
      manifest={data.mapBootstrap?.manifest ?? null}
      onReady={handleProviderReady}
      onError={handleProviderError}
    />

    <div
      bind:this={mapContainer}
      class="absolute inset-0 w-full h-full"
    ></div>
  </div>

  <div class="flex flex-wrap gap-4 mt-4 text-sm">
    <span class="flex items-center gap-2">
      <span class="w-3 h-3 rounded-full bg-red-500"></span>
      High severity
    </span>

    <span class="flex items-center gap-2">
      <span class="w-3 h-3 rounded-full bg-amber-500"></span>
      Medium severity
    </span>

    <span class="flex items-center gap-2">
      <span class="w-3 h-3 rounded-full bg-emerald-500"></span>
      Low severity
    </span>
  </div>
</GlassCard>

<!-- Per-vehicle alert cards -->
{#if flaggedVehicles.length > 0}
  <div class="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
    {#each flaggedVehicles as alert}
      <GlassCard>
        <div class="flex justify-between items-center mb-2">
          <h4 class="font-semibold">{alert.vehicleId}</h4>

          <span
            class="text-xs px-2 py-1 rounded-full font-medium"
            class:bg-red-100={alert.status === "EXPIRED"}
            class:text-red-800={alert.status === "EXPIRED"}
            class:bg-amber-100={alert.status === "WARNING"}
            class:text-amber-800={alert.status === "WARNING"}
          >
            {alert.status}
          </span>
        </div>

        <p class="text-sm text-gray-500">
          {alert.type} · expires {alert.expiryDate}
        </p>
      </GlassCard>
    {/each}
  </div>
{:else}
  <GlassCard>
    <p class="text-gray-500 text-sm">
      No flagged vehicle expiry alerts.
    </p>
  </GlassCard>
{/if}

<style>
  :global(.maplibregl-map) {
    position: absolute;
    inset: 0;
    width: 100%;
    height: 100%;
  }

  :global(.maplibregl-popup-content) {
    border-radius: 8px;
    font-size: 13px;
  }

  :global(.compliance-popup) {
    display: flex;
    flex-direction: column;
    gap: 5px;
    max-width: 240px;
  }
</style>

