Cloudflare headers
      |
      v
RequestContext
      |
      v
Server-side HiMap manifest resolver
      |
      v
Manifest containing partition metadata + storage URLs
      |
      v
RequestContext / client map state
      |
      v
Service Worker
  - resolve partition URLs
  - retain cached partitions
  - fetch missing partitions
      |
      v
Browser DuckDB
  - load newly available partitions
  - query local spatial data
  - generate MVT
      |
      v
MapLibre
