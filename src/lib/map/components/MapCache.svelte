<script lang="ts">
  /**
   * MapCache.svelte
   *
   * Browser-side static spatial data provider:
   *   HiMap PartitionManifest
   *       -> same-origin partitionUrl
   *       -> DuckDB WASM
   *       -> H3 filtering
   *       -> MapLibre MVT protocol
   *
   * Live vehicle projections remain a separate Hypnotyz overlay.
   */

  import { onMount, onDestroy } from 'svelte'
  import type { PartitionManifest } from '$lib/map/himap/bootstrap.server'

  interface Props {
    manifest: PartitionManifest | null
    extensionBaseUrl?: string
    onReady?: (conn: any) => void
    onError?: (err: Error) => void
    onProgress?: (loaded: number, total: number) => void
  }

  let {
    manifest,
    extensionBaseUrl = 'https://extensions.duckdb.org/v1.1.1/wasm_eh',
    onReady,
    onError,
    onProgress,
  }: Props = $props()

  let db: any = $state(null)
  let conn: any = $state(null)

  let initialised = $state(false)
  let error = $state<string | null>(null)
  let shardsLoaded = $state(0)
  let shardsTotal = $state(0)

  const PROTOCOL_NAME = 'duckdb'

  let worker: Worker | null = null
  let workerUrl: string | null = null
  let maplibregl: any = null
  let protocolRegistered = false
  let destroyed = false

  // ── DuckDB initialisation ──────────────────────────────────────────────

  onMount(() => {
    void initialise()
  })

  async function initialise() {
    try {
      const [maplibreModule, duckdbModule] = await Promise.all([
        import('maplibre-gl'),
        import('@duckdb/duckdb-wasm'),
      ])

      if (destroyed) return

      maplibregl = maplibreModule.default
      const duckdb = duckdbModule

      const bundles = duckdb.getJsDelivrBundles()
      const bundle = await duckdb.selectBundle(bundles)

      if (!bundle.mainWorker || !bundle.mainModule) {
        throw new Error('DuckDB WASM bundle is incomplete')
      }

      workerUrl = URL.createObjectURL(
        new Blob([`importScripts("${bundle.mainWorker}");`], {
          type: 'text/javascript',
        }),
      )

      worker = new Worker(workerUrl)
      URL.revokeObjectURL(workerUrl)
      workerUrl = null

      const logger = new duckdb.ConsoleLogger()

      db = new duckdb.AsyncDuckDB(logger, worker)
      await db.instantiate(bundle.mainModule, bundle.pthreadWorker)

      if (destroyed) return

      conn = await db.connect()

      // Extensions must be installed and loaded sequentially.
      await conn.query(
        `INSTALL spatial FROM '${extensionBaseUrl}/spatial.duckdb_extension.gz'; LOAD spatial;`,
      )

      await conn.query(
        `INSTALL h3 FROM '${extensionBaseUrl}/h3.duckdb_extension.gz'; LOAD h3;`,
      )

      if (destroyed) return

      await conn.query(`
        CREATE TABLE IF NOT EXISTS tile_cache (
          h3_index     VARCHAR,
          h3_7         VARCHAR,
          h3_8         VARCHAR,
          h3_9         VARCHAR,
          h3_10        VARCHAR,
          wkb_geom     BLOB,
          name         VARCHAR,
          feature_type VARCHAR,
          country_code VARCHAR
        );
      `)

      // ── Load authoritative HiMap partitions ──────────────────────────

      const tiles = manifest?.tileKeys ?? []

      shardsTotal = tiles.length
      shardsLoaded = 0

      if (tiles.length > 0) {
        for (const tile of tiles) {
          if (destroyed) return

          try {
            // partitionUrl is same-origin. Never fetch the private HiMap
            // upstream URL from the browser.
            const partitionUrl = tile.partitionUrl

            if (
              typeof partitionUrl !== 'string' ||
              !partitionUrl.startsWith('/map-data/partitions/')
            ) {
              throw new Error('Invalid same-origin partition URL')
            }

            const escapedUrl = partitionUrl.replace(/'/g, "''")

            await conn.query(`
              INSERT INTO tile_cache
              SELECT *
              FROM read_parquet('${escapedUrl}')
              WHERE h3_7 IS NOT NULL;
            `)

            shardsLoaded++
            onProgress?.(shardsLoaded, shardsTotal)
          } catch (shardError) {
            console.warn(
              `[DuckDB] Partition load failed: ${tile.partitionUrl}`,
              shardError,
            )
          }
        }
      }

      if (destroyed) return

      // ── H3 indexes ──────────────────────────────────────────────────

      await conn.query(`
        CREATE INDEX IF NOT EXISTS idx_h3_8
          ON tile_cache (h3_8);

        CREATE INDEX IF NOT EXISTS idx_h3_7
          ON tile_cache (h3_7);

        CREATE INDEX IF NOT EXISTS idx_country
          ON tile_cache (country_code);
      `)

      if (destroyed) return

      // ── Register MapLibre custom protocol ───────────────────────────

      maplibregl.addProtocol(
        PROTOCOL_NAME,
        async (request: { url: string }) => {
          try {
            if (!conn) {
              return { data: new ArrayBuffer(0) }
            }

            const url = new URL(
              request.url.replace(/^duckdb:\/\//, 'https://'),
            )

            const z = Number(url.searchParams.get('z'))
            const x = Number(url.searchParams.get('x'))
            const y = Number(url.searchParams.get('y'))

            if (
              !Number.isInteger(z) ||
              !Number.isInteger(x) ||
              !Number.isInteger(y) ||
              z < 0 ||
              z > 30 ||
              x < 0 ||
              y < 0 ||
              x >= 2 ** z ||
              y >= 2 ** z
            ) {
              throw new Error('Invalid vector tile coordinates')
            }

            const resolution = zoomToH3Res(z)

            // Web Mercator tile bounds.
            const n = 2 ** z
            const lngW = (x / n) * 360 - 180
            const lngE = ((x + 1) / n) * 360 - 180

            const latN =
              (Math.atan(Math.sinh(Math.PI * (1 - (2 * y) / n))) *
                180) /
              Math.PI

            const latS =
              (Math.atan(
                Math.sinh(Math.PI * (1 - (2 * (y + 1)) / n)),
              ) *
                180) /
              Math.PI

            const h3Column =
              resolution <= 7
                ? 'h3_7'
                : resolution <= 8
                  ? 'h3_8'
                  : resolution <= 9
                    ? 'h3_9'
                    : 'h3_10'

            // The country code comes from HiMap's manifest, not a local
            // city registry. Only accept a valid ISO-style two-letter code.
            const countryCode = manifest?.countryCode
            const countryFilter =
              countryCode && /^[A-Z]{2}$/.test(countryCode)
                ? `AND tc.country_code = '${countryCode}'`
                : ''

            const result = await conn.query(`
              WITH tile_envelope AS (
                SELECT ST_MakeEnvelope(
                  ${lngW},
                  ${latS},
                  ${lngE},
                  ${latN},
                  4326
                ) AS env
              ),
              tile_h3 AS (
                SELECT unnest(
                  h3_polygon_to_cells(env, ${resolution})
                )::VARCHAR AS h3_cell
                FROM tile_envelope
              ),
              geoms AS (
                SELECT
                  ST_AsMVTGeom(
                    ST_GeomFromWKB(tc.wkb_geom),
                    (SELECT env FROM tile_envelope),
                    4096,
                    256,
                    false
                  ) AS mvt_geom,
                  tc.name,
                  tc.feature_type
                FROM tile_cache tc
                INNER JOIN tile_h3 th
                  ON tc.${h3Column} = th.h3_cell
                WHERE ST_Intersects(
                  ST_GeomFromWKB(tc.wkb_geom),
                  (SELECT env FROM tile_envelope)
                )
                ${countryFilter}
                LIMIT 5000
              )
              SELECT ST_AsMVT(geoms, 'default') AS mvt
              FROM geoms;
            `)

            const row = result.toArray()[0]
            const data = toArrayBuffer(row?.mvt)

            return {
              data,
              cacheControl: 'max-age=3600',
            }
          } catch (tileError) {
            console.error('[DuckDB] Vector tile query failed:', tileError)
            return { data: new ArrayBuffer(0) }
          }
        },
      )

      protocolRegistered = true
      initialised = true
      onReady?.(conn)
    } catch (cause) {
      if (destroyed) return

      const initError =
        cause instanceof Error ? cause : new Error(String(cause))

      console.error('[DuckDB] Initialisation failed:', initError)
      error = initError.message
      onError?.(initError)
    }
  }

  // ── Cleanup ────────────────────────────────────────────────────────────

  onDestroy(() => {
    destroyed = true

    if (protocolRegistered) {
      try {
        maplibregl?.removeProtocol?.(PROTOCOL_NAME)
      } catch (cause) {
        console.warn('[DuckDB] Protocol cleanup failed:', cause)
      }
    }

    try {
      conn?.close?.()
    } catch {}

    try {
      db?.terminate?.()
    } catch {}

    try {
      worker?.terminate()
    } catch {}

    if (workerUrl) {
      URL.revokeObjectURL(workerUrl)
    }

    conn = null
    db = null
    worker = null
  })

  // ── Helpers ────────────────────────────────────────────────────────────

  function zoomToH3Res(zoom: number): number {
    if (zoom <= 10) return 7
    if (zoom <= 13) return 8
    if (zoom <= 15) return 9
    return 10
  }

  function toArrayBuffer(value: unknown): ArrayBuffer {
    if (value instanceof ArrayBuffer) {
      return value
    }

    if (ArrayBuffer.isView(value)) {
      return value.buffer.slice(
        value.byteOffset,
        value.byteOffset + value.byteLength,
      ) as ArrayBuffer
    }

    return new ArrayBuffer(0)
  }
</script>

{#if error}
  <div style="display:none" data-duckdb-error={error}></div>
{/if}

{#if !initialised && shardsTotal > 0}
  <div
    style="display:none"
    data-duckdb-progress={`${shardsLoaded}/${shardsTotal}`}
  ></div>
{/if}

{#if initialised}
  <div
    style="display:none"
    data-duckdb-ready="true"
    data-duckdb-shards={`${shardsLoaded}/${shardsTotal}`}
  ></div>
{/if}
