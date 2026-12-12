import type { BlogPost } from "./posts"

const encodeXML = (str: string) =>
  str
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;")

export type RssOptions = {
  origin: string
  title: string
  description: string
  /** Path of the page this feed describes, e.g. /blog/b2b */
  linkPath: string
  /** Path of the feed itself, e.g. /blog/b2b/rss.xml */
  selfPath: string
  posts: Pick<BlogPost, "title" | "description" | "link" | "publishedAt">[]
}

/** Builds an RSS 2.0 document. Items link to the canonical article URL. */
export function buildRss(o: RssOptions): string {
  const items = o.posts
    .map((p) => {
      const url = o.origin + p.link
      return `    <item>
      <title>${encodeXML(p.title)}</title>
      <description>${encodeXML(p.description ?? "")}</description>
      <link>${encodeXML(url)}</link>
      <guid isPermaLink="true">${encodeXML(url)}</guid>
      <pubDate>${new Date(p.publishedAt).toUTCString()}</pubDate>
    </item>`
    })
    .join("\n")

  return `<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0" xmlns:atom="http://www.w3.org/2005/Atom">
  <channel>
    <title>${encodeXML(o.title)}</title>
    <link>${encodeXML(o.origin + o.linkPath)}</link>
    <description>${encodeXML(o.description)}</description>
    <atom:link href="${encodeXML(o.origin + o.selfPath)}" rel="self" type="application/rss+xml" />
${items}
  </channel>
</rss>
`
}
