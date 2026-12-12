import fs from "node:fs"
import path from "node:path"
import { execFileSync } from "node:child_process"
import { pathToFileURL } from "node:url"
import { compile as compileMdsvex } from "mdsvex"
import { compile as compileSvelte } from "svelte/compiler"
import { render } from "svelte/server"
import {
  formatIssues,
  isPublic,
  relatedFor,
  selectPublic,
  validateContentSet,
  type Article,
  type Issue,
} from "../../src/lib/blog/content"
import {
  audienceLabels,
  audienceMarket,
  topicLabels,
} from "../../src/lib/blog/schema"
import { checkContentOnly } from "./paths"
import {
  CONTENT_DIR,
  buildRouteMatcher,
  displayPath,
  loadRawArticles,
  readRawArticle,
} from "./fs"

type Flags = { positional: string[]; flags: Record<string, string | true> }

function parseArgs(args: string[]): Flags {
  const out: Flags = { positional: [], flags: {} }
  for (let i = 0; i < args.length; i++) {
    const a = args[i]
    if (a.startsWith("--")) {
      const next = args[i + 1]
      if (next !== undefined && !next.startsWith("--")) {
        out.flags[a.slice(2)] = next
        i++
      } else out.flags[a.slice(2)] = true
    } else out.positional.push(a)
  }
  return out
}

function parseNow(flags: Flags["flags"]): Date {
  if (typeof flags.now === "string") {
    const d = new Date(flags.now)
    if (Number.isNaN(d.getTime()))
      throw new Error(`--now is not a valid date: ${flags.now}`)
    return d
  }
  return new Date()
}

export async function run(
  command: string | undefined,
  args: string[],
  root: string,
): Promise<number> {
  const { positional, flags } = parseArgs(args)
  switch (command) {
    case "validate":
      return validate(root, flags)
    case "preview":
      return preview(root, positional[0], flags)
    case "check-paths":
      return checkPaths(root, flags)
    case "verify-baseline":
      return verifyBaseline(root, flags)
    default:
      console.error(
        "Usage: blog <validate|preview <file>|check-paths|verify-baseline> [--now ISO] [--dir path] [--strict]",
      )
      return 2
  }
}

/* ───────── validate ───────── */

function load(root: string, flags: Flags["flags"], extraFile?: string) {
  const dir = typeof flags.dir === "string" ? flags.dir : CONTENT_DIR
  const { raws, issues } = loadRawArticles(root, dir)
  if (extraFile) {
    const rel = displayPath(root, path.resolve(root, extraFile))
    if (!raws.some((r) => r.file === rel)) {
      const { raw, issue } = readRawArticle(root, extraFile)
      if (issue) issues.push(issue)
      if (raw) raws.push(raw)
    }
  }
  const now = parseNow(flags)
  const result = validateContentSet(raws, {
    now,
    routeExists: buildRouteMatcher(root),
  })
  return { ...result, issues: [...issues, ...result.issues], now, dir }
}

function validate(root: string, flags: Flags["flags"]): number {
  const { articles, issues, now, dir, fileCount } = load(root, flags)
  const errors = issues.filter((i) => i.severity === "error")
  const warnings = issues.filter((i) => i.severity === "warning")
  if (issues.length) console.log(formatIssues(issues) + "\n")

  const pub = selectPublic(articles, now)
  const drafts = articles.filter((a) => a.status === "draft")
  const scheduled = articles.filter(
    (a) => a.status === "published" && !isPublic(a, now),
  )
  console.log(
    `Checked ${fileCount} file(s) in ${dir}: ` +
      `${pub.length} public, ${drafts.length} draft, ${scheduled.length} scheduled.`,
  )
  const strict = flags.strict === true
  if (errors.length || (strict && warnings.length)) {
    console.log(
      `FAILED: ${errors.length} error(s), ${warnings.length} warning(s)${strict ? " (strict)" : ""}.`,
    )
    return 1
  }
  console.log(`OK: 0 errors, ${warnings.length} warning(s).`)
  return 0
}

/* ───────── preview ───────── */

const esc = (s: string) =>
  s
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")

async function renderBody(root: string, a: Article): Promise<string> {
  const source = fs.readFileSync(path.resolve(root, a.file), "utf8")
  // Same extension setting as svelte.config.js, otherwise mdsvex skips the file
  const mdsvex = await compileMdsvex(source, {
    filename: path.resolve(root, a.file),
    extensions: [".md"],
  })
  if (!mdsvex) throw new Error("mdsvex produced no output")
  const svelte = compileSvelte(mdsvex.code, {
    generate: "server",
    filename: `${a.slug}.svelte`,
  })
  // Must live inside the repo so the compiled module can resolve `svelte`,
  // whatever --out is. node_modules/.cache is ignored by git.
  const tmpDir = path.join(root, "node_modules", ".cache", "blog-preview")
  fs.mkdirSync(tmpDir, { recursive: true })
  const tmp = path.join(tmpDir, `${a.slug}.mjs`)
  fs.writeFileSync(tmp, svelte.js.code)
  try {
    const mod = await import(
      /* @vite-ignore */ pathToFileURL(tmp).href + `?t=${Date.now()}`
    )
    return render(mod.default).body
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true })
  }
}

async function preview(
  root: string,
  file: string | undefined,
  flags: Flags["flags"],
): Promise<number> {
  if (!file) {
    console.error("Usage: pnpm blog:preview <path-to-article.md>")
    return 2
  }
  if (!fs.existsSync(path.resolve(root, file))) {
    console.error(`File not found: ${file}`)
    return 2
  }
  const target = displayPath(root, path.resolve(root, file))
  const { articles, issues, now } = load(root, flags, file)

  const mine = issues.filter(
    (i) =>
      i.severity === "error" &&
      (i.file === target ||
        // duplicate-slug errors are reported on both files
        i.message.includes(target)),
  )
  if (mine.length) {
    console.error(formatIssues(mine))
    console.error(
      `\nPreview blocked: fix ${mine.length} error(s) above first. No file was written.`,
    )
    return 1
  }
  const article = articles.find((a) => a.file === target)
  if (!article) {
    console.error(`${target} could not be parsed. No file was written.`)
    return 1
  }

  const { WebsiteName, WebsiteBaseUrl } = await import("../../src/config")
  const outDir = path.resolve(
    root,
    typeof flags.out === "string" ? flags.out : ".blog-preview",
  )
  fs.mkdirSync(outDir, { recursive: true })

  let body: string
  try {
    body = await renderBody(root, article)
  } catch (e) {
    console.error(
      `Body could not be rendered: ${(e as Error).message}\nNo file was written.`,
    )
    return 1
  }

  const publicPosts = selectPublic(articles, now)
  const related = relatedFor(article, publicPosts)
  const canonical = `${WebsiteBaseUrl}/blog/${article.slug}`
  const seoTitle = `${article.seoTitle ?? article.title} — ${WebsiteName}`
  const state = isPublic(article, now)
    ? "public"
    : article.status === "draft"
      ? "draft (not public)"
      : `scheduled for ${article.publishedAt} (not public yet)`
  const row = (k: string, v: string | undefined) =>
    v === undefined ? "" : `<tr><th>${esc(k)}</th><td>${esc(v)}</td></tr>`
  const warnings = issues.filter(
    (i) => i.severity === "warning" && i.file === target,
  )

  const html = `<!doctype html><html lang="en"><head><meta charset="utf-8">
<meta name="robots" content="noindex"><title>Preview: ${esc(article.title)}</title>
<style>body{font:16px/1.6 system-ui,sans-serif;max-width:860px;margin:2rem auto;padding:0 1rem;color:#1a1a1a}
.banner{background:#fff3cd;border:1px solid #e0c36a;padding:.6rem 1rem;border-radius:6px}
table{border-collapse:collapse;width:100%;font-size:.9rem}th{text-align:left;width:11rem;vertical-align:top;color:#555}
th,td{border-bottom:1px solid #eee;padding:.3rem .5rem}section{margin:1.5rem 0}h1{line-height:1.2}
article{border-top:2px solid #ddd;padding-top:1rem}code{background:#f3f3f3;padding:0 .25rem}</style></head><body>
<p class="banner"><strong>Preview only.</strong> Generated from <code>${esc(article.file)}</code>. Nothing in the site was changed. State: <strong>${esc(state)}</strong>.</p>
<h1>${esc(article.title)}</h1>
<section><h2>Metadata</h2><table>
${row("Audience", `${audienceLabels[article.audience]} (${article.audience})`)}
${row("Market (derived)", audienceMarket[article.audience].toUpperCase())}
${row("Topic", `${topicLabels[article.topic]} (${article.topic})`)}
${row("Status", article.status)}
${row("Published at", article.publishedAt ?? "not scheduled")}
${row("Updated at", article.updatedAt)}
${row("Author", article.author)}
${row("Category (display only)", article.category)}
</table></section>
<section><h2>SEO fields</h2><table>
${row("&lt;title&gt;", seoTitle)}
${row("meta description", article.description)}
${row("canonical", canonical)}
${row("og:title / twitter:title", article.title)}
${row("og:description / twitter:description", article.description)}
${row("og:type", "article")}
${row("JSON-LD datePublished", article.publishedAt ? new Date(article.publishedAt).toISOString() : undefined)}
</table></section>
${warnings.length ? `<section><h2>Warnings</h2><ul>${warnings.map((w) => `<li>${esc(w.message)}</li>`).join("")}</ul></section>` : ""}
<section><h2>Related articles (same audience and topic, public only)</h2>
${related.length ? `<ul>${related.map((r) => `<li><a href="/blog/${r.slug}">${esc(r.title)}</a></li>`).join("")}</ul>` : "<p>None. Related articles must match both audience and topic.</p>"}
</section>
<article><h2>Content</h2>${body.trim() ? body : "<p><em>(empty body)</em></p>"}</article>
</body></html>`

  const out = path.join(outDir, `${article.slug}.html`)
  fs.writeFileSync(out, html)
  console.log(`Preview written: ${path.relative(root, out)}`)
  console.log(`State: ${state}. No source or content files were modified.`)
  return 0
}

/* ───────── content-only path rule ───────── */

function checkPaths(root: string, flags: Flags["flags"]): number {
  let files: string[]
  if (typeof flags.files === "string") {
    files = flags.files
      .split(",")
      .map((f) => f.trim())
      .filter(Boolean)
  } else {
    const base = typeof flags.base === "string" ? flags.base : "origin/main"
    files = execFileSync("git", ["diff", "--name-only", `${base}...HEAD`], {
      cwd: root,
      encoding: "utf8",
    })
      .split("\n")
      .filter(Boolean)
  }
  const { ok, offenders } = checkContentOnly(files)
  if (ok) {
    console.log(
      `OK: ${files.length} changed path(s), all inside src/lib/content/.`,
    )
    return 0
  }
  console.error("Content-only change touches application or tooling paths:")
  for (const f of offenders) console.error(`  ${f}`)
  console.error(
    "A content-only change may only modify files under src/lib/content/. Move these changes to a separate pull request.",
  )
  return 1
}

/* ───────── migration baseline ───────── */

function verifyBaseline(root: string, flags: Flags["flags"]): number {
  const manifestPath = path.resolve(
    root,
    typeof flags.manifest === "string"
      ? flags.manifest
      : "tests/blog/baseline-manifest.json",
  )
  const manifest = JSON.parse(fs.readFileSync(manifestPath, "utf8")) as {
    slug: string
    audience: string
    topic: string
    date: string
    title: string
    seoTitle?: string
    description: string
    category?: string
    author?: string
  }[]
  const { articles } = load(root, flags)
  const problems: string[] = []
  const slugs = new Set(manifest.map((m) => m.slug))
  if (manifest.length !== 21 || slugs.size !== 21) {
    problems.push(
      `manifest must hold exactly 21 unique slugs, has ${manifest.length}/${slugs.size}`,
    )
  }
  for (const m of manifest) {
    const a = articles.find((x) => x.slug === m.slug)
    if (!a) {
      problems.push(`${m.slug}: missing from content`)
      continue
    }
    const checks: [string, unknown, unknown][] = [
      ["audience", a.audience, m.audience],
      ["topic", a.topic, m.topic],
      ["title", a.title, m.title],
      ["seoTitle", a.seoTitle, m.seoTitle],
      ["description", a.description, m.description],
      ["category", a.category, m.category],
      ["author", a.author, m.author],
      ["publishedAt date", a.publishedAt?.slice(0, 10), m.date],
    ]
    for (const [field, got, want] of checks) {
      if (got !== want)
        problems.push(
          `${m.slug}: ${field} is ${JSON.stringify(got)}, baseline has ${JSON.stringify(want)}`,
        )
    }
  }
  const b2c = articles.filter(
    (a) => slugs.has(a.slug) && audienceMarket[a.audience] === "b2c",
  ).length
  const b2b = articles.filter(
    (a) => slugs.has(a.slug) && audienceMarket[a.audience] === "b2b",
  ).length
  console.log(
    `Baseline articles: ${manifest.length}. B2C ${b2c} + B2B ${b2b} = ${b2c + b2b}.`,
  )
  if (problems.length) {
    console.error(problems.join("\n"))
    return 1
  }
  console.log(
    "OK: every baseline article is present with unchanged SEO fields, one audience and one topic.",
  )
  return 0
}

export type { Issue }
