import fs from "node:fs"
import path from "node:path"
import YAML from "yaml"
import type { Issue, RawArticle } from "../../src/lib/blog/content"

export const CONTENT_DIR = "src/lib/content/blog"

export function splitFrontmatter(text: string): {
  data?: unknown
  body: string
  error?: string
} {
  const m = /^---\r?\n([\s\S]*?)\r?\n---\r?\n?/.exec(text)
  if (!m) return { body: text }
  try {
    return { data: YAML.parse(m[1]) ?? {}, body: text.slice(m[0].length) }
  } catch (e) {
    return {
      body: text.slice(m[0].length),
      error: `frontmatter is not valid YAML: ${(e as Error).message.split("\n")[0]}`,
    }
  }
}

/** Repo-relative path, or the absolute path for files outside the repo. */
export function displayPath(root: string, abs: string): string {
  const rel = path.relative(root, abs)
  return rel.startsWith("..") ? abs : rel
}

export function readRawArticle(
  root: string,
  file: string,
): { raw?: RawArticle; issue?: Issue } {
  const abs = path.resolve(root, file)
  const rel = displayPath(root, abs)
  const parsed = splitFrontmatter(fs.readFileSync(abs, "utf8"))
  if (parsed.error) {
    return { issue: { file: rel, severity: "error", message: parsed.error } }
  }
  return { raw: { file: rel, data: parsed.data, body: parsed.body } }
}

/** Every .md file under the content dir. Nested files are reported, because
 * the app only loads files directly inside the directory. */
export function loadRawArticles(
  root: string,
  dir = CONTENT_DIR,
): { raws: RawArticle[]; issues: Issue[] } {
  const raws: RawArticle[] = []
  const issues: Issue[] = []
  const base = path.resolve(root, dir)
  if (!fs.existsSync(base)) {
    return {
      raws,
      issues: [
        {
          file: dir,
          severity: "error",
          message: "content directory not found",
        },
      ],
    }
  }
  const walk = (d: string) => {
    for (const entry of fs.readdirSync(d, { withFileTypes: true })) {
      const full = path.join(d, entry.name)
      if (entry.isDirectory()) walk(full)
      else if (entry.name.endsWith(".md")) {
        const rel = path.relative(root, full)
        if (path.dirname(full) !== base) {
          issues.push({
            file: rel,
            severity: "error",
            message: `must be directly inside ${dir}; files in subfolders are never published`,
          })
          continue
        }
        const { raw, issue } = readRawArticle(root, rel)
        if (issue) issues.push(issue)
        if (raw) raws.push(raw)
      }
    }
  }
  walk(base)
  return { raws: raws.sort((a, b) => a.file.localeCompare(b.file)), issues }
}

/** Builds a matcher for site paths from the real route tree and static dir. */
export function buildRouteMatcher(root: string): (p: string) => boolean {
  const routesDir = path.join(root, "src/routes")
  const patterns: RegExp[] = []
  const walk = (dir: string, segs: string[]) => {
    const entries = fs.readdirSync(dir, { withFileTypes: true })
    const isRoute = entries.some(
      (e) =>
        e.isFile() &&
        /^\+(page\.(svelte|md|ts|js)|server\.(ts|js))$/.test(e.name),
    )
    // +page.ts or +layout.ts alone do not create a page: require a view or endpoint
    const hasView = entries.some(
      (e) =>
        e.isFile() && /^\+(page\.(svelte|md)|server\.(ts|js))$/.test(e.name),
    )
    if (isRoute && hasView) patterns.push(toRegExp(segs))
    for (const e of entries) {
      if (e.isDirectory()) walk(path.join(dir, e.name), [...segs, e.name])
    }
  }
  const toRegExp = (segs: string[]) => {
    const parts: string[] = []
    for (const s of segs) {
      if (/^\(.*\)$/.test(s)) continue
      if (/^\[\.\.\..+\]$/.test(s)) parts.push("(?:/.+)?")
      else if (/^\[\[.+\]\]$/.test(s)) parts.push("(?:/[^/]+)?")
      else if (/^\[.+\]$/.test(s)) parts.push("/[^/]+")
      else parts.push("/" + s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"))
    }
    return new RegExp("^" + (parts.join("") || "/") + "$")
  }
  walk(routesDir, [])
  const staticDir = path.join(root, "static")
  return (p: string) => {
    const clean = p === "" ? "/" : p
    if (patterns.some((re) => re.test(clean))) return true
    const asset = path.join(staticDir, clean)
    return (
      asset.startsWith(staticDir) &&
      fs.existsSync(asset) &&
      fs.statSync(asset).isFile()
    )
  }
}
