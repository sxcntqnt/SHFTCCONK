// Launcher for blog editorial tooling. Loads TypeScript through Vite so the
// tools share src/lib/blog with the app without a separate build step.
import path from "node:path"
import { createServer } from "vite"

const [command, ...args] = process.argv.slice(2)
const root = process.cwd()

const server = await createServer({
  configFile: false,
  root,
  logLevel: "error",
  appType: "custom",
  server: { middlewareMode: true, hmr: false, watch: null },
  optimizeDeps: { noDiscovery: true, include: [] },
  resolve: { alias: { $lib: path.resolve(root, "src/lib") } },
})

try {
  const cli = await server.ssrLoadModule("/scripts/blog/cli.ts")
  process.exitCode = await cli.run(command, args, root)
} catch (err) {
  console.error(err instanceof Error ? err.message : err)
  process.exitCode = 2
} finally {
  await server.close()
}
