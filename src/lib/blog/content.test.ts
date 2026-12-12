import { describe, expect, it } from "vitest"
import { checkContentOnly } from "../../../scripts/blog/paths"
import {
  extractInternalLinks,
  filterArchive,
  relatedFor,
  selectPublic,
  validateContentSet,
  type RawArticle,
} from "./content"
import { isValidTimestamp } from "./schema"

const NOW = new Date("2026-06-01T00:00:00Z")
const routeExists = (p: string) => ["/", "/contact_us", "/blog"].includes(p)

function raw(
  file: string,
  data: Record<string, unknown>,
  body = "text",
): RawArticle {
  return {
    file,
    body,
    data: {
      title: "T",
      slug: file.replace(/\.md$/, ""),
      audience: "passengers",
      topic: "commuter-experience",
      status: "published",
      publishedAt: "2026-04-02T00:00:00Z",
      description: "d",
      ...data,
    },
  }
}
const validate = (raws: RawArticle[]) =>
  validateContentSet(raws, { now: NOW, routeExists })
const errors = (raws: RawArticle[]) =>
  validate(raws).issues.filter((i) => i.severity === "error")
const withField = (raws: RawArticle[], field: string) =>
  errors(raws).filter((i) => i.field === field)

describe("frontmatter schema", () => {
  it("accepts a valid published article", () => {
    expect(errors([raw("a.md", {})])).toEqual([])
  })
  for (const field of ["title", "slug", "audience", "topic", "status"]) {
    it(`rejects a missing ${field}`, () => {
      const r = raw("a.md", {})
      delete (r.data as Record<string, unknown>)[field]
      const found = withField([r], field)
      expect(found).toHaveLength(1)
      expect(found[0].message).toBe("is required")
      expect(found[0].file).toBe("a.md")
    })
  }
  it("rejects an unknown audience or topic", () => {
    expect(
      withField([raw("a.md", { audience: "everyone" })], "audience"),
    ).toHaveLength(1)
    expect(withField([raw("a.md", { topic: "misc" })], "topic")).toHaveLength(1)
  })
  it("rejects multiple audiences", () => {
    expect(
      withField(
        [raw("a.md", { audience: ["passengers", "crew"] })],
        "audience",
      ),
    ).toHaveLength(1)
  })
  it("rejects wrong field types and unknown fields", () => {
    expect(withField([raw("a.md", { title: 5 })], "title")).toHaveLength(1)
    const unknown = errors([raw("a.md", { audiance: "crew" })])
    expect(unknown[0].message).toContain("unknown field(s): audiance")
  })
  it("rejects bad slugs and reserved archive slugs", () => {
    expect(withField([raw("a.md", { slug: "Bad Slug" })], "slug")).toHaveLength(
      1,
    )
    expect(withField([raw("a.md", { slug: "b2b" })], "slug")).toHaveLength(1)
  })
  it("requires publishedAt and description when published, but not for a draft", () => {
    const pub = raw("a.md", {})
    delete (pub.data as Record<string, unknown>).publishedAt
    expect(withField([pub], "publishedAt")).toHaveLength(1)
    const draft = raw("d.md", { status: "draft" })
    delete (draft.data as Record<string, unknown>).publishedAt
    delete (draft.data as Record<string, unknown>).description
    expect(errors([draft])).toEqual([])
  })
  it("reports a file with no frontmatter", () => {
    const out = errors([{ file: "n.md", data: undefined, body: "x" }])
    expect(out[0].message).toContain("no frontmatter")
  })
})

describe("dates", () => {
  it.each([
    "2026-04-02T09:00:00Z",
    "2026-04-02T09:00:00+03:00",
    "2026-04-02T09:00Z",
    "2024-02-29T00:00:00Z",
  ])("accepts %s", (v) => expect(isValidTimestamp(v)).toBe(true))
  it.each([
    "2026-04-02",
    "2026-04-02T09:00:00",
    "2026-02-31T10:00:00Z",
    "2025-02-29T00:00:00Z",
    "2026-13-01T00:00:00Z",
    "2026-04-02T25:00:00Z",
    "yesterday",
    "",
  ])("rejects %j", (v) => expect(isValidTimestamp(v)).toBe(false))
  it("rejects an invalid publishedAt or updatedAt in a file", () => {
    expect(
      withField(
        [raw("a.md", { publishedAt: "2026-02-31T10:00:00Z" })],
        "publishedAt",
      ),
    ).toHaveLength(1)
    expect(
      withField([raw("a.md", { updatedAt: "soon" })], "updatedAt"),
    ).toHaveLength(1)
  })
  it("rejects updatedAt earlier than publishedAt", () => {
    const found = withField(
      [raw("a.md", { updatedAt: "2026-01-01T00:00:00Z" })],
      "updatedAt",
    )
    expect(found[0].message).toContain("earlier than publishedAt")
  })
})

describe("duplicate slugs", () => {
  it("rejects two published articles with one slug", () => {
    const found = withField(
      [raw("a.md", { slug: "same" }), raw("b.md", { slug: "same" })],
      "slug",
    )
    expect(found.map((f) => f.file).sort()).toEqual(["a.md", "b.md"])
  })
  it("rejects a draft that reuses a published slug", () => {
    const found = withField(
      [
        raw("a.md", { slug: "same" }),
        raw("b.md", { slug: "same", status: "draft" }),
      ],
      "slug",
    )
    expect(found).toHaveLength(2)
  })
  it("still reports the duplicate when a file has other errors", () => {
    const found = withField(
      [
        raw("a.md", { slug: "same", audience: "x" }),
        raw("b.md", { slug: "same" }),
      ],
      "slug",
    )
    expect(found).toHaveLength(2)
  })
})

describe("internal links", () => {
  const body = (html: string) => raw("a.md", {}, html)
  it("accepts links to real pages, articles and anchors", () => {
    const other = raw("other.md", {}, '<h2 id="part">x</h2>')
    const src = body(
      '<a href="/contact_us">c</a> <a href="/contact_us/">c</a> [o](/blog/other) [p](/blog/other#part) <a href="https://x.com">e</a> <a id="top"></a> <a href="#top">t</a>',
    )
    expect(errors([src, other])).toEqual([])
  })
  it("rejects a link to a missing page", () => {
    const e = errors([body('<a href="/nowhere">x</a>')])
    expect(e[0]).toMatchObject({ file: "a.md", field: "body" })
    expect(e[0].message).toContain("/nowhere")
  })
  it("rejects a link to a missing article slug", () => {
    expect(errors([body("[x](/blog/ghost)")])[0].message).toContain(
      'no article with slug "ghost"',
    )
  })
  it("rejects a missing anchor in the same article and in another", () => {
    expect(errors([body('<a href="#nope">x</a>')])[0].message).toContain(
      '"nope"',
    )
    const other = raw("other.md", {}, "no ids")
    expect(errors([body("[x](/blog/other#nope)"), other])[0].message).toContain(
      "other",
    )
  })
  it("rejects a public article linking to a draft", () => {
    const draft = raw("d.md", { status: "draft" })
    const e = errors([body("[x](/blog/d)"), draft])
    expect(e[0].message).toContain("not published yet")
  })
  it("extracts html and markdown links and ignores external ones", () => {
    const links = extractInternalLinks(
      '<a href="/a?x=1#h">a</a> [b](/b) [c](https://c.com) [d](//d.com)',
    )
    expect(links.map((l) => [l.path, l.anchor])).toEqual([
      ["/a", "h"],
      ["/b", undefined],
    ])
  })
})

describe("visibility, archives and related articles", () => {
  const mk = (slug: string, o: Record<string, unknown> = {}) =>
    raw(`${slug}.md`, { slug, ...o })
  const set = validate([
    mk("p1", {
      audience: "passengers",
      topic: "commuter-experience",
      publishedAt: "2026-04-03T00:00:00Z",
    }),
    mk("p2", {
      audience: "passengers",
      topic: "commuter-experience",
      publishedAt: "2026-04-02T12:00:00Z",
    }),
    mk("p3", { audience: "passengers", topic: "industry-insights" }),
    mk("o1", { audience: "operators", topic: "commuter-experience" }),
    mk("c1", { audience: "crew", topic: "transit-operations" }),
    mk("g1", { audience: "organizations", topic: "industry-insights" }),
    mk("draft", {
      status: "draft",
      audience: "passengers",
      topic: "commuter-experience",
      publishedAt: undefined,
    }),
    mk("future", {
      audience: "passengers",
      topic: "commuter-experience",
      publishedAt: "2099-01-01T00:00:00Z",
    }),
  ]).articles
  const pub = selectPublic(set, NOW)

  it("keeps drafts and future articles out, newest first", () => {
    expect(pub.map((a) => a.slug)).not.toContain("draft")
    expect(pub.map((a) => a.slug)).not.toContain("future")
    expect(pub.slice(0, 2).map((a) => a.slug)).toEqual(["p1", "p2"])
  })
  it("orders articles with the same timestamp by slug so output is stable", () => {
    const tied = validate([mk("zeta"), mk("alpha"), mk("mid")]).articles
    expect(selectPublic(tied, NOW).map((a) => a.slug)).toEqual([
      "alpha",
      "mid",
      "zeta",
    ])
  })
  it("publishes a scheduled article once its time passes", () => {
    const later = selectPublic(set, new Date("2100-01-01T00:00:00Z"))
    expect(later.map((a) => a.slug)).toContain("future")
    expect(later.map((a) => a.slug)).not.toContain("draft")
  })
  it("B2C and B2B archives never overlap and cover everything", () => {
    const b2c = filterArchive(pub, { market: "b2c" })
    const b2b = filterArchive(pub, { market: "b2b" })
    expect(b2c.every((a) => a.audience === "passengers")).toBe(true)
    expect(b2b.every((a) => a.audience !== "passengers")).toBe(true)
    expect(b2c.length + b2b.length).toBe(pub.length)
    expect(b2c.filter((a) => b2b.includes(a))).toEqual([])
  })
  it("related articles match audience and topic, not one of them", () => {
    const rel = relatedFor(
      pub.find((a) => a.slug === "p1")!,
      pub,
    )
    expect(rel.map((a) => a.slug)).toEqual(["p2"])
  })
  it("shows no related articles instead of filler", () => {
    expect(
      relatedFor(
        pub.find((a) => a.slug === "c1")!,
        pub,
      ),
    ).toEqual([])
  })
})

describe("content-only path rule", () => {
  it("accepts changes inside src/lib/content", () => {
    expect(
      checkContentOnly([
        "src/lib/content/blog/a.md",
        "src/lib/content/docs/x.md",
      ]).ok,
    ).toBe(true)
  })
  it("rejects every path outside it", () => {
    const r = checkContentOnly([
      "src/lib/content/blog/a.md",
      "src/routes/(marketing)/blog/+page.svelte",
      "package.json",
      "src/lib/content/../blog/schema.ts",
    ])
    expect(r.ok).toBe(false)
    expect(r.offenders).toHaveLength(3)
  })
})
