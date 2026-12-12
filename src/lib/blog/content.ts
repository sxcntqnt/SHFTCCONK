import {
  audienceMarket,
  frontmatterSchema,
  marketAudiences,
  type BlogAudience,
  type BlogFrontmatter,
  type BlogMarket,
} from "./schema"

export type RawArticle = {
  /** Path shown in error messages */
  file: string
  /** Parsed frontmatter object, or undefined if the file had none */
  data: unknown
  /** Article body after the frontmatter */
  body: string
}

export type Article = BlogFrontmatter & { file: string; body: string }

export type Issue = {
  file: string
  field?: string
  severity: "error" | "warning"
  message: string
}

export type ValidateOptions = {
  now: Date
  /** True when a site path such as /contact_us is served by a route. */
  routeExists: (path: string) => boolean
}

/* ───────── parsing ───────── */

export function parseArticle(raw: RawArticle): {
  article?: Article
  issues: Issue[]
} {
  if (
    raw.data === undefined ||
    raw.data === null ||
    typeof raw.data !== "object"
  ) {
    return {
      issues: [
        {
          file: raw.file,
          severity: "error",
          message: "has no frontmatter block (--- ... ---)",
        },
      ],
    }
  }
  const result = frontmatterSchema.safeParse(raw.data)
  if (!result.success) {
    return {
      issues: result.error.issues.map((i) => ({
        file: raw.file,
        field: i.path.length ? i.path.join(".") : undefined,
        severity: "error" as const,
        message:
          i.code === "unrecognized_keys"
            ? `unknown field(s): ${(i as { keys: string[] }).keys.join(", ")}`
            : i.message,
      })),
    }
  }
  return {
    article: { ...result.data, file: raw.file, body: raw.body },
    issues: [],
  }
}

/* ───────── visibility ───────── */

export function isPublic(a: BlogFrontmatter, now: Date): boolean {
  return (
    a.status === "published" &&
    a.publishedAt !== undefined &&
    Date.parse(a.publishedAt) <= now.getTime()
  )
}

/** Public articles, newest first. Ties break on slug so order is stable. */
export function selectPublic<T extends BlogFrontmatter>(
  articles: T[],
  now: Date,
): T[] {
  return articles
    .filter((a) => isPublic(a, now))
    .sort(
      (a, b) =>
        Date.parse(b.publishedAt!) - Date.parse(a.publishedAt!) ||
        a.slug.localeCompare(b.slug),
    )
}

/** Archives take already-public articles. */
export function filterArchive<T extends BlogFrontmatter>(
  publicArticles: T[],
  filter: { market?: BlogMarket; audience?: BlogAudience },
): T[] {
  return publicArticles.filter(
    (a) =>
      (!filter.market || audienceMarket[a.audience] === filter.market) &&
      (!filter.audience || a.audience === filter.audience),
  )
}

/** Same audience AND same topic. Never fills with unrelated articles. */
export function relatedFor<T extends BlogFrontmatter>(
  current: BlogFrontmatter,
  publicArticles: T[],
  limit = 4,
): T[] {
  return publicArticles
    .filter(
      (a) =>
        a.slug !== current.slug &&
        a.audience === current.audience &&
        a.topic === current.topic,
    )
    .slice(0, limit)
}

export { marketAudiences }

/* ───────── links ───────── */

export type ExtractedLink = { raw: string; path: string; anchor?: string }

const HTML_HREF = /href\s*=\s*["']([^"']+)["']/gi
const MD_LINK = /\]\(\s*(<?[^)\s>]+>?)(?:\s+"[^"]*")?\s*\)/g

export function extractInternalLinks(body: string): ExtractedLink[] {
  const found = new Set<string>()
  for (const re of [HTML_HREF, MD_LINK]) {
    re.lastIndex = 0
    let m: RegExpExecArray | null
    while ((m = re.exec(body))) {
      const target = m[1].replace(/^<|>$/g, "")
      if (target.startsWith("/") && !target.startsWith("//")) found.add(target)
      else if (target.startsWith("#") && target.length > 1) found.add(target)
    }
  }
  return [...found].map((raw) => {
    const hashAt = raw.indexOf("#")
    const beforeHash = hashAt === -1 ? raw : raw.slice(0, hashAt)
    const anchor = hashAt === -1 ? undefined : raw.slice(hashAt + 1)
    const path = beforeHash.split("?")[0].replace(/(.)\/+$/, "$1")
    return { raw, path, anchor: anchor || undefined }
  })
}

export function extractAnchorIds(body: string): Set<string> {
  const ids = new Set<string>()
  for (const m of body.matchAll(/\b(?:id|name)\s*=\s*["']([^"']+)["']/gi)) {
    ids.add(m[1])
  }
  return ids
}

/* ───────── content set validation ───────── */

export function validateContentSet(
  raws: RawArticle[],
  opts: ValidateOptions,
): { articles: Article[]; issues: Issue[]; fileCount: number } {
  const issues: Issue[] = []
  const articles: Article[] = []

  for (const raw of raws) {
    const parsed = parseArticle(raw)
    issues.push(...parsed.issues)
    if (parsed.article) articles.push(parsed.article)
  }

  // Duplicate slugs, including draft vs published. Uses the raw slug value so
  // a duplicate is still reported when the file also has other errors.
  const rawSlug = (r: RawArticle) =>
    r.data &&
    typeof r.data === "object" &&
    typeof (r.data as { slug?: unknown }).slug === "string"
      ? (r.data as { slug: string }).slug
      : undefined
  const filesBySlug = new Map<string, string[]>()
  for (const r of raws) {
    const slug = rawSlug(r)
    if (slug !== undefined) {
      filesBySlug.set(slug, [...(filesBySlug.get(slug) ?? []), r.file])
    }
  }
  for (const [slug, files] of filesBySlug) {
    if (files.length > 1) {
      for (const file of files) {
        issues.push({
          file,
          field: "slug",
          severity: "error",
          message: `duplicate slug "${slug}" also used by ${files
            .filter((f) => f !== file)
            .join(", ")}`,
        })
      }
    }
  }
  const bySlug = new Map<string, Article[]>()
  for (const a of articles) {
    bySlug.set(a.slug, [...(bySlug.get(a.slug) ?? []), a])
  }

  // Internal links and anchors
  for (const a of articles) {
    for (const link of extractInternalLinks(a.body)) {
      issues.push(...checkLink(a, link, bySlug, filesBySlug, opts))
    }
  }

  // Publication state
  for (const a of articles) {
    if (a.status === "published" && a.body.trim().length === 0) {
      issues.push({
        file: a.file,
        severity: "warning",
        message: "is published but its body is empty",
      })
    }
    if (
      a.status === "published" &&
      a.publishedAt &&
      Date.parse(a.publishedAt) > opts.now.getTime()
    ) {
      issues.push({
        file: a.file,
        field: "publishedAt",
        severity: "warning",
        message: `is scheduled for ${a.publishedAt} and stays out of public output until then`,
      })
    }
  }

  return { articles, issues, fileCount: raws.length }
}

function checkLink(
  from: Article,
  link: ExtractedLink,
  bySlug: Map<string, Article[]>,
  filesBySlug: Map<string, string[]>,
  opts: ValidateOptions,
): Issue[] {
  const where = (message: string): Issue => ({
    file: from.file,
    field: "body",
    severity: "error",
    message: `broken link ${link.raw}: ${message}`,
  })

  // Same-page anchor
  if (link.path === "") {
    return extractAnchorIds(from.body).has(link.anchor!)
      ? []
      : [where(`no element with id "${link.anchor}" in this article`)]
  }

  const slugMatch = /^\/blog\/([^/]+)$/.exec(link.path)
  const isArticlePath =
    slugMatch && !["b2b", "b2c", "rss.xml"].includes(slugMatch[1])

  if (isArticlePath) {
    const targets = bySlug.get(slugMatch![1])
    if (!targets || targets.length === 0) {
      // The slug exists but that file has its own errors, reported separately
      if (filesBySlug.has(slugMatch![1])) return []
      return [where(`no article with slug "${slugMatch![1]}"`)]
    }
    const target = targets[0]
    if (isPublic(from, opts.now) && !isPublic(target, opts.now)) {
      return [where(`"${target.slug}" is not published yet`)]
    }
    if (link.anchor && !extractAnchorIds(target.body).has(link.anchor)) {
      return [
        where(
          `no element with id "${link.anchor}" in article "${target.slug}"`,
        ),
      ]
    }
    return []
  }

  if (!opts.routeExists(link.path)) {
    return [where("no page exists at that path")]
  }
  return []
}

/* ───────── reporting ───────── */

export function formatIssues(issues: Issue[]): string {
  return issues
    .map(
      (i) =>
        `${i.severity === "error" ? "ERROR  " : "WARNING"} ${i.file}${
          i.field ? ` [${i.field}]` : ""
        }: ${i.message}`,
    )
    .join("\n")
}
