import { JSDOM } from "jsdom"
import { describe, expect, it } from "vitest"
import { buildRss } from "./rss"

const posts = [
  {
    title: "A & B <c>",
    description: 'Say "hi" & it\'s fine',
    link: "/blog/a",
    publishedAt: "2026-04-02T00:00:00Z",
  },
  {
    title: "Second",
    description: "two",
    link: "/blog/b",
    publishedAt: "2025-01-30T00:00:00Z",
  },
]
const xml = buildRss({
  origin: "https://example.org",
  title: "Feed",
  description: "Desc",
  linkPath: "/blog",
  selfPath: "/blog/rss.xml",
  posts,
})
const doc = () => new JSDOM(xml, { contentType: "text/xml" }).window.document

describe("buildRss", () => {
  it("is well-formed XML with an XML declaration", () => {
    expect(xml.startsWith('<?xml version="1.0" encoding="UTF-8"?>')).toBe(true)
    expect(() => doc()).not.toThrow()
    expect(doc().documentElement.getAttribute("version")).toBe("2.0")
  })
  it("escapes special characters and round-trips them", () => {
    const first = doc().querySelector("item > title")!.textContent
    expect(first).toBe("A & B <c>")
    expect(doc().querySelector("item > description")!.textContent).toBe(
      'Say "hi" & it\'s fine',
    )
  })
  it("links each item to the canonical URL with no trailing slash", () => {
    const links = [...doc().querySelectorAll("item > link")].map(
      (l) => l.textContent,
    )
    expect(links).toEqual([
      "https://example.org/blog/a",
      "https://example.org/blog/b",
    ])
    expect(
      [...doc().querySelectorAll("item > guid")].map((g) => g.textContent),
    ).toEqual(links)
  })
  it("uses RFC 822 dates and declares the feed's own URL", () => {
    expect(doc().querySelector("item > pubDate")!.textContent).toBe(
      "Thu, 02 Apr 2026 00:00:00 GMT",
    )
    expect(xml).toContain('href="https://example.org/blog/rss.xml" rel="self"')
  })
  it("builds a valid empty feed", () => {
    const empty = buildRss({
      origin: "https://x.org",
      title: "t",
      description: "d",
      linkPath: "/blog",
      selfPath: "/blog/rss.xml",
      posts: [],
    })
    expect(() => new JSDOM(empty, { contentType: "text/xml" })).not.toThrow()
  })
})
