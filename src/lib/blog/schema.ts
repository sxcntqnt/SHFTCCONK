import { z } from "zod"

/**
 * Single source of truth for blog article frontmatter.
 * Used by the app loader, the validator, and the preview command.
 */

export const blogAudiences = [
  "passengers",
  "crew",
  "operators",
  "organizations",
] as const
export type BlogAudience = (typeof blogAudiences)[number]

export const blogTopics = [
  "fleet-intelligence",
  "transit-operations",
  "commuter-experience",
  "transit-technology",
  "industry-insights",
] as const
export type BlogTopic = (typeof blogTopics)[number]

export type BlogMarket = "b2b" | "b2c"

/** Market is derived from audience. It is never stored on an article. */
export const audienceMarket: Record<BlogAudience, BlogMarket> = {
  passengers: "b2c",
  crew: "b2b",
  operators: "b2b",
  organizations: "b2b",
}

export const marketAudiences: Record<BlogMarket, readonly BlogAudience[]> = {
  b2c: blogAudiences.filter((a) => audienceMarket[a] === "b2c"),
  b2b: blogAudiences.filter((a) => audienceMarket[a] === "b2b"),
}

export const audienceLabels: Record<BlogAudience, string> = {
  passengers: "Passengers",
  crew: "Crew",
  operators: "Operators",
  organizations: "Organizations",
}

/** One accent per audience. Tints cards and the cycling headline word. */
export const audienceTints: Record<BlogAudience, string> = {
  passengers: "#f26522",
  crew: "#f2b522",
  operators: "#22b8f2",
  organizations: "#9b6bff",
}

/** One line shown on the audience cards. */
export const audienceBlurbs: Record<BlogAudience, string> = {
  passengers:
    "Guides, live-data stories and city insights for people who ride.",
  crew: "For the drivers and conductors working the road.",
  operators: "Fleet, compliance and revenue for SACCOs and managers.",
  organizations:
    "Data, planning and APIs for cities, enterprises and developers.",
}

export const topicLabels: Record<BlogTopic, string> = {
  "fleet-intelligence": "Fleet intelligence",
  "transit-operations": "Transit operations",
  "commuter-experience": "Commuter experience",
  "transit-technology": "Transit technology",
  "industry-insights": "Industry insights",
}

/** Path segments under /blog that are real routes and so cannot be slugs. */
export const reservedBlogSegments = ["b2b", "b2c"] as const

export const slugPattern = /^[a-z0-9]+(?:-[a-z0-9]+)*$/

const timestampPattern =
  /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})(?::(\d{2})(?:\.\d+)?)?(Z|[+-]\d{2}:\d{2})$/

/** ISO 8601 date-time with an explicit timezone, and a real calendar date. */
export function isValidTimestamp(value: string): boolean {
  const m = timestampPattern.exec(value)
  if (!m) return false
  const [, y, mo, d, h, mi, s] = m
  const year = Number(y)
  const month = Number(mo)
  const day = Number(d)
  const probe = new Date(Date.UTC(year, month - 1, day))
  if (
    probe.getUTCFullYear() !== year ||
    probe.getUTCMonth() !== month - 1 ||
    probe.getUTCDate() !== day
  ) {
    return false
  }
  if (Number(h) > 23 || Number(mi) > 59 || Number(s ?? 0) > 59) return false
  const offset = /([+-])(\d{2}):(\d{2})$/.exec(value)
  if (offset && (Number(offset[2]) > 23 || Number(offset[3]) > 59)) return false
  return !Number.isNaN(Date.parse(value))
}

const required = (what: string) => ({
  error: (issue: { input?: unknown }) =>
    issue.input === undefined ? "is required" : `must be ${what}`,
})

const timestamp = z.string(required("a string")).refine(isValidTimestamp, {
  error:
    "must be an ISO 8601 timestamp with a timezone, for example 2026-04-02T09:00:00Z",
})

export const frontmatterSchema = z
  .object({
    title: z.string(required("a string")).trim().min(1, "must not be empty"),
    slug: z
      .string(required("a string"))
      .regex(slugPattern, {
        error:
          "must be lowercase letters, numbers and single hyphens, for example live-route-updates",
      })
      .refine((s) => !(reservedBlogSegments as readonly string[]).includes(s), {
        error: "is reserved for a blog archive route",
      }),
    audience: z.enum(blogAudiences, {
      error: (issue) =>
        issue.input === undefined
          ? "is required"
          : `must be exactly one of: ${blogAudiences.join(", ")}`,
    }),
    topic: z.enum(blogTopics, {
      error: (issue) =>
        issue.input === undefined
          ? "is required"
          : `must be exactly one of: ${blogTopics.join(", ")}`,
    }),
    status: z.enum(["draft", "published"], {
      error: (issue) =>
        issue.input === undefined
          ? "is required"
          : "must be either draft or published",
    }),
    publishedAt: timestamp.optional(),
    updatedAt: timestamp.optional(),
    // Existing fields the blog already uses
    description: z.string(required("a string")).trim().min(1).optional(),
    seoTitle: z.string(required("a string")).trim().min(1).optional(),
    category: z.string(required("a string")).trim().min(1).optional(),
    author: z.string(required("a string")).trim().min(1).optional(),
    image: z.string(required("a string")).trim().min(1).optional(),
  })
  .strict()
  .superRefine((fm, ctx) => {
    if (fm.status === "published") {
      if (!fm.publishedAt) {
        ctx.addIssue({
          code: "custom",
          path: ["publishedAt"],
          message: "is required when status is published",
        })
      }
      if (!fm.description) {
        ctx.addIssue({
          code: "custom",
          path: ["description"],
          message: "is required when status is published",
        })
      }
    }
    if (
      fm.publishedAt &&
      fm.updatedAt &&
      isValidTimestamp(fm.publishedAt) &&
      isValidTimestamp(fm.updatedAt) &&
      Date.parse(fm.updatedAt) < Date.parse(fm.publishedAt)
    ) {
      ctx.addIssue({
        code: "custom",
        path: ["updatedAt"],
        message: "must not be earlier than publishedAt",
      })
    }
  })

export type BlogFrontmatter = z.infer<typeof frontmatterSchema>
