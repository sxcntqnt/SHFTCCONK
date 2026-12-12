import type { Component } from "svelte"
import { filterArchive, relatedFor, selectPublic } from "./content"
import {
  frontmatterSchema,
  type BlogAudience,
  type BlogFrontmatter,
  type BlogMarket,
} from "./schema"

export const blogInfo = {
  name: "Matatu Pulse Blog",
  description:
    "Insights on urban mobility, matatu operations, transit technology, and smarter commuting in Nairobi.",
}

/** A published article as the site renders it. */
export type BlogPost = BlogFrontmatter & {
  publishedAt: string
  /** Canonical path: /blog/<slug> */
  link: string
  parsedDate: Date
}

/* Frontmatter is read eagerly (cheap). Article bodies load on demand. */
const metadata = import.meta.glob<unknown>("/src/lib/content/blog/*.md", {
  eager: true,
  import: "metadata",
})
const bodies = import.meta.glob<{ default: Component }>(
  "/src/lib/content/blog/*.md",
)

type Entry = { fm: BlogFrontmatter; path: string }

function loadEntries(): Entry[] {
  const parsed: Entry[] = []
  for (const [path, meta] of Object.entries(metadata).sort(([a], [b]) =>
    a.localeCompare(b),
  )) {
    const result = frontmatterSchema.safeParse(meta)
    if (!result.success) {
      // An invalid article is never published. `pnpm blog:validate` reports why.
      console.error(
        `[blog] skipped ${path}: ${result.error.issues
          .map((i) => `${i.path.join(".") || "frontmatter"} ${i.message}`)
          .join("; ")}`,
      )
      continue
    }
    parsed.push({ fm: result.data, path })
  }
  const counts = new Map<string, number>()
  for (const e of parsed)
    counts.set(e.fm.slug, (counts.get(e.fm.slug) ?? 0) + 1)
  return parsed.filter((e) => {
    if ((counts.get(e.fm.slug) ?? 0) > 1) {
      console.error(`[blog] skipped ${e.path}: duplicate slug "${e.fm.slug}"`)
      return false
    }
    return true
  })
}

const entries = loadEntries()

function toPost(fm: BlogFrontmatter): BlogPost {
  return {
    ...fm,
    publishedAt: fm.publishedAt!,
    link: `/blog/${fm.slug}`,
    parsedDate: new Date(fm.publishedAt!),
  }
}

/** Published articles whose publication time has passed, newest first. */
export function getPublicPosts(now: Date = new Date()): BlogPost[] {
  return selectPublic(
    entries.map((e) => e.fm),
    now,
  ).map(toPost)
}

export function getPublicPost(
  slug: string,
  now: Date = new Date(),
): BlogPost | undefined {
  return getPublicPosts(now).find((p) => p.slug === slug)
}

export function getArchive(
  filter: { market?: BlogMarket; audience?: BlogAudience } = {},
  now: Date = new Date(),
): BlogPost[] {
  return filterArchive(getPublicPosts(now), filter)
}

/** Same audience and same topic only. Empty when nothing matches. */
export function getRelatedPosts(
  post: BlogPost,
  now: Date = new Date(),
): BlogPost[] {
  return relatedFor(post, getPublicPosts(now))
}

export async function loadPostComponent(slug: string): Promise<Component> {
  const entry = entries.find((e) => e.fm.slug === slug)
  const loader = entry && bodies[entry.path]
  if (!loader) throw new Error(`No article body for slug "${slug}"`)
  return (await loader()).default
}

/** Text for the <title> tag. Falls back to the full title. */
export function getSeoTitle(post: BlogPost): string {
  return post.seoTitle ?? post.title
}

/** Dates render in Nairobi time so server and browser always agree. */
export function formatPostDate(
  post: BlogPost,
  month: "long" | "short" = "long",
): string {
  return post.parsedDate.toLocaleDateString("en-US", {
    month,
    day: "numeric",
    year: "numeric",
    timeZone: "Africa/Nairobi",
  })
}
