import { blogInfo, getArchive } from "$lib/blog/posts"
import { buildRss } from "$lib/blog/rss"
import type { RequestHandler } from "./$types"

export const GET: RequestHandler = ({ url }) => {
  const body = buildRss({
    origin: url.origin,
    title: `${blogInfo.name}: B2B`,
    description:
      "Articles for crew, operators, and organizations on Nairobi transit.",
    linkPath: "/blog/b2b",
    selfPath: "/blog/b2b/rss.xml",
    posts: getArchive({ market: "b2b" }),
  })
  return new Response(body, {
    headers: {
      "Cache-Control": "max-age=0, s-maxage=3600",
      "Content-Type": "application/xml",
    },
  })
}
