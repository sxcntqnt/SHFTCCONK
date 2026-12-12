import fs from "node:fs"
import path from "node:path"
import { describe, expect, it } from "vitest"
import {
  getArchive,
  getPublicPost,
  getPublicPosts,
  getRelatedPosts,
  loadPostComponent,
} from "./posts"
import { audienceMarket } from "./schema"

const manifest = JSON.parse(
  fs.readFileSync(path.resolve("tests/blog/baseline-manifest.json"), "utf8"),
) as { slug: string; audience: string; topic: string }[]

describe("real blog content", () => {
  const posts = getPublicPosts()

  it("publishes every one of the 21 original articles at /blog/<slug>", () => {
    expect(manifest).toHaveLength(21)
    for (const m of manifest) {
      const p = getPublicPost(m.slug)
      expect(p?.link).toBe(`/blog/${m.slug}`)
      expect(p?.audience).toBe(m.audience)
      expect(p?.topic).toBe(m.topic)
    }
  })
  it("has unique slugs and newest-first order", () => {
    expect(new Set(posts.map((p) => p.slug)).size).toBe(posts.length)
    const times = posts.map((p) => p.parsedDate.getTime())
    expect(times).toEqual([...times].sort((a, b) => b - a))
  })
  it("splits the originals exactly 10 B2C and 11 B2B", () => {
    const originals = new Set(manifest.map((m) => m.slug))
    const b2c = getArchive({ market: "b2c" }).filter((p) =>
      originals.has(p.slug),
    )
    const b2b = getArchive({ market: "b2b" }).filter((p) =>
      originals.has(p.slug),
    )
    expect(b2c).toHaveLength(10)
    expect(b2b).toHaveLength(11)
    expect(b2c.every((p) => audienceMarket[p.audience] === "b2c")).toBe(true)
    expect(b2b.every((p) => audienceMarket[p.audience] === "b2b")).toBe(true)
  })
  it("filters each audience archive to that audience", () => {
    for (const audience of [
      "passengers",
      "crew",
      "operators",
      "organizations",
    ] as const) {
      const list = getArchive({ audience })
      expect(list.length).toBeGreaterThan(0)
      expect(list.every((p) => p.audience === audience)).toBe(true)
    }
  })
  it("gives every article related items that match audience and topic only", () => {
    for (const p of posts) {
      for (const r of getRelatedPosts(p)) {
        expect(r.slug).not.toBe(p.slug)
        expect(r.audience).toBe(p.audience)
        expect(r.topic).toBe(p.topic)
      }
    }
    expect(
      getRelatedPosts(getPublicPost("driver-experience-operator-alerts")!),
    ).toEqual([])
  })
  it("hides articles that are not yet published at an earlier time", () => {
    expect(
      getPublicPosts(new Date("2025-01-01T00:00:00Z")).length,
    ).toBeLessThan(posts.length)
    expect(
      getPublicPost("live-tracking-map", new Date("2025-01-01T00:00:00Z")),
    ).toBeUndefined()
  })
  it("returns nothing for unknown slugs and archive route names", () => {
    expect(getPublicPost("does-not-exist")).toBeUndefined()
    expect(getPublicPost("b2b")).toBeUndefined()
  })
  it("loads an article body component", async () => {
    expect(typeof (await loadPostComponent("live-tracking-map"))).toBe(
      "function",
    )
  })
})
