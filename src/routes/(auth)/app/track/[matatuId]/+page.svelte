
<script lang="ts">
  import type { PageData } from "./$types"
  import { onMount, onDestroy } from "svelte"
  import { writable, get } from "svelte/store"
  import { browser } from "$app/environment"
  import DuckDBTileProvider from "$lib/map/components/MapCache.svelte"
  import gsap from "gsap"

  type ReservedMatatu = {
    matatuId: string
    saccoName: string
    routeNumber: string
    routePolyline: { lat: number; lng: number }[]
  }

  type FleetMarker = {
    id: string
    label: string
    coords: { lat: number; lng: number }
    iconUrl: string
    currentIndex: number
  }

  let {
    data,
    reservedMatatus = [],
  }: {
    data: PageData
    reservedMatatus?: ReservedMatatu[]
  } = $props()

  // Live vehicle markers
  const markers = writable<FleetMarker[]>([])

  // Kalman filter
  const K = 0.5

  function kalmanUpdate(
    pos: { lat: number; lng: number },
    estimate: { lat: number; lng: number },
  ) {
    return {
      lat: estimate.lat + K * (pos.lat - estimate.lat),
      lng: estimate.lng + K * (pos.lng - estimate.lng),
    }
  }

  // Route animation
  function animateAlongRoute(
    marker: FleetMarker,
    route: { lat: number; lng: number }[],
  ) {
    if (route.length < 2) return

    const nextIndex = (marker.currentIndex + 1) % route.length
    const destination = route[nextIndex]

    gsap.to(marker.coords, {
      lat: destination.lat,
      lng: destination.lng,
      duration: 4.5,
      ease: "power1.inOut",
      onUpdate: () => {
        markers.update((list) =>
          list.map((item) => (item.id === marker.id ? { ...item } : item)),
        )
      },
      onComplete: () => {
        marker.currentIndex = nextIndex
        animateAlongRoute(marker, route)
      },
    })
  }

  // SSE live position streams
  let eventSources: EventSource[] = []

  function connectLiveStreams() {
    if (!browser || !reservedMatatus.length) return

    for (const matatu of reservedMatatus) {
      const source = new EventSource(
        `/api/matatu/live/stream/${matatu.matatuId}`,
      )

      source.onmessage = (event) => {
        try {
          const position: { lat: number; lng: number } = JSON.parse(event.data)

          markers.update((list) => {
            const existing = list.find(
              (marker) => marker.id === matatu.matatuId,
            )

            if (!existing) {
              const startPosition = matatu.routePolyline[0] ?? {
                lat: -1.2921,
                lng: 36.8219,
              }

              const newMarker: FleetMarker = {
                id: matatu.matatuId,
                label: `${matatu.saccoName} (${matatu.routeNumber})`,
                coords: { ...startPosition },
                iconUrl: "/icons/matatu.png",
                currentIndex: 0,
              }

              list.push(newMarker)
              animateAlongRoute(newMarker, matatu.routePolyline)
            } else {
              existing.coords = kalmanUpdate(position, existing.coords)
            }

            return [...list]
          })
        } catch (err) {
          console.error(
            `[tracking] Parse error for ${matatu.matatuId}:`,
            err,
          )
        }
      }

      source.onerror = () => {
        console.warn(
          `[tracking] SSE error for ${matatu.matatuId}; browser will reconnect`,
        )
      }

      eventSources.push(source)
    }
  }

  function disconnectLiveStreams() {
    for (const source of eventSources) {
      source.close()
    }

    eventSources = []
  }

  // Map centre and auto-zoom
  let mapCenter = $state(
    reservedMatatus[0]?.routePolyline[0] ?? {
      lat: -1.2921,
      lng: 36.8219,
    },
  )

  let mapZoom = $state(15)

  $effect(() => {
    const currentMarkers = get(markers)

    if (!currentMarkers.length) return

    const latitudes = currentMarkers.map((marker) => marker.coords.lat)
    const longitudes = currentMarkers.map((marker) => marker.coords.lng)

    const minLat = Math.min(...latitudes)
    const maxLat = Math.max(...latitudes)
    const minLng = Math.min(...longitudes)
    const maxLng = Math.max(...longitudes)

    mapCenter = {
      lat: (minLat + maxLat) / 2,
      lng: (minLng + maxLng) / 2,
    }

    const maxDifference = Math.max(maxLat - minLat, maxLng - minLng)

    mapZoom =
      maxDifference < 0.001
        ? 17
        : maxDifference < 0.005
          ? 16
          : maxDifference < 0.01
            ? 15
            : maxDifference < 0.03
              ? 14
              : 13
  })

  // MapLibre and DuckDB
  let mapContainer: HTMLDivElement
  let mapInstance: any = null
  let mlRef: any = null
  let duckDBReady = false

  function initMap() {
    if (!browser || !mapContainer || mapInstance) return

    import("maplibre-gl")
      .then((mod) => {
        if (!mapContainer || mapInstance) return

        mlRef = mod.default

        const sources: Record<string, any> = {
          protomaps: {
            type: "vector",
            tiles: [
              `https://api.protomaps.com/tiles/v4/{z}/{x}/{y}.mvt?key=${data.protomapsKey ?? ""}`,
            ],
            attribution: "© Protomaps © OpenStreetMap",
          },
        }

        const layers: any[] = [
          {
            id: "background",
            type: "background",
            paint: {
              "background-color": "#f8f8f8",
            },
          },
        ]

        // Register the DuckDB source only after its protocol is ready.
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
              "fill-extrusion-opacity": 0.7,
            },
          })
        }

        mapInstance = new mlRef.Map({
          container: mapContainer,
          style: {
            version: 8,
            glyphs:
              "https://demotiles.maplibre.org/font/{fontstack}/{range}.pbf",
            sources,
            layers,
          },
          center: [mapCenter.lng, mapCenter.lat],
          zoom: mapZoom,
          pitch: 45,
        })
      })
      .catch((err) => {
        console.error("[tracking] MapLibre initialization failed:", err)
      })
  }

  function handleDuckDBReady() {
    duckDBReady = true
    initMap()
  }

  function handleDuckDBError(err: Error) {
    console.error("[tracking] DuckDB initialization failed:", err)

    // Keep the basemap usable without the DuckDB vector source.
    duckDBReady = false
    initMap()
  }

  // Empty-state racing animation
  let raceContainer: HTMLElement
  let busTweens: gsap.core.Tween[] = []
  let ctaTween: gsap.core.Tween | null = null

  function startRacingAnimation() {
    stopRacingAnimation()

    if (!raceContainer || !browser) return

    gsap.fromTo(
      raceContainer,
      { opacity: 0, y: 40 },
      {
        opacity: 1,
        y: 0,
        duration: 1.2,
        ease: "power3.out",
      },
    )

    const buses = raceContainer.querySelectorAll<HTMLElement>(".bus-racer")
    const screenWidth = window.innerWidth

    buses.forEach((bus, index) => {
      gsap.set(bus, {
        x: -250,
        scale: 0.88,
      })

      const tween = gsap.to(bus, {
        x: screenWidth + 250,
        duration: 8 + index * 1.2,
        ease: "none",
        repeat: -1,
        delay: index * 0.5,
        rotation: index % 2 === 0 ? 4 : -4,
        onRepeat: () => {
          gsap.set(bus, { x: -250 })
        },
      })

      busTweens.push(tween)
    })

    ctaTween = gsap.to(".cta-button", {
      scale: 1.04,
      duration: 3,
      repeat: -1,
      yoyo: true,
      ease: "sine.inOut",
    })
  }

  function stopRacingAnimation() {
    busTweens.forEach((tween) => tween.kill())
    busTweens = []

    ctaTween?.kill()
    ctaTween = null

    if (raceContainer) {
      gsap.killTweensOf(raceContainer)
      gsap.killTweensOf(raceContainer.querySelectorAll(".bus-racer"))
    }

    gsap.killTweensOf(".cta-button")
  }

  // Lifecycle
  onMount(() => {
    connectLiveStreams()

    return () => {
      disconnectLiveStreams()
      stopRacingAnimation()
      mapInstance?.remove()
      mapInstance = null
    }
  })

  onDestroy(() => {
    disconnectLiveStreams()
    stopRacingAnimation()
    mapInstance?.remove()
    mapInstance = null
    gsap.killTweensOf("*")
  })
</script>

<div
  class="w-screen h-screen bg-gradient-to-b from-gray-50 via-white to-gray-100 flex items-center justify-center overflow-hidden"
>
  {#if reservedMatatus.length > 0}
    <div class="w-full h-full flex flex-col items-center justify-center">
      <h1
        class="text-4xl md:text-5xl font-semibold text-gray-900 tracking-tight mb-4"
      >
        Live Tracking
      </h1>

      <p class="text-xl text-gray-600 mb-8 max-w-3xl">
        Your reserved matatus, watch them move in real time.
      </p>

      <div
        class="rounded-3xl overflow-hidden shadow-2xl ring-1 ring-gray-200/60 w-full h-[80%] relative"
      >
        <DuckDBTileProvider
          manifest={data.mapBootstrap?.manifest ?? null}
          onReady={handleDuckDBReady}
          onError={handleDuckDBError}
        />

        <div
          bind:this={mapContainer}
          class="absolute inset-0 w-full h-full"
        ></div>
      </div>
    </div>
  {:else}
    <div
      bind:this={raceContainer}
      class="relative flex flex-col items-center justify-center w-full h-full text-center"
    >
      <div class="bus-racer absolute top-[15%]">🚌</div>
      <div class="bus-racer absolute top-[35%]">🚌</div>
      <div class="bus-racer absolute top-[55%]">🚌</div>
      <div class="bus-racer absolute top-[75%]">🚌</div>

      <div class="relative z-10 max-w-2xl text-center">
        <h1
          class="text-4xl md:text-5xl lg:text-6xl font-extrabold text-gray-900 tracking-wide mb-6 leading-tight bg-clip-text text-transparent bg-gradient-to-r from-blue-600 via-indigo-600 to-purple-600 drop-shadow-md"
        >
          They're Leaving Without You
        </h1>

        <p
          class="text-lg md:text-xl text-gray-700 font-medium italic mb-12 max-w-xl mx-auto leading-relaxed"
        >
          Reserve your seat now and join the ride.
          <span class="font-semibold text-indigo-600">
            Watch your matatu live
          </span>
          as it comes for you.
        </p>

        <a
          href={`/feed/h3/${data.hex}?k=${K}`}
          class="cta-button inline-flex items-center px-10 py-4 bg-gradient-to-r from-blue-600 via-indigo-600 to-purple-600 text-white text-xl md:text-2xl font-semibold rounded-full shadow-2xl hover:shadow-2xl transform transition-all duration-300 hover:scale-105 active:scale-95"
        >
          Reserve My Seat Now
          <span class="ml-2 text-2xl">→</span>
        </a>
      </div>
    </div>
  {/if}
</div>

<style>
  .bus-racer {
    will-change: transform;
    transform: translateZ(0);
    font-size: 2.5rem;
    filter: drop-shadow(0 4px 4px rgba(0, 0, 0, 0.15));
    position: absolute;
  }

  :global(*) {
    font-family:
      -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
  }
</style>

