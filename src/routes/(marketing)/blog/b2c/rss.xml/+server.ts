import { blogInfo, getArchive } from "$lib/blog/posts"
import { buildRss } from "$lib/blog/rss"
import type { RequestHandler } from "./$types"

export const GET: RequestHandler = ({ url }) => {
  const body = buildRss({
    origin: url.origin,
    title: `${blogInfo.name}: Passengers`,
    description: "Articles for passengers who ride matatus in Nairobi.",
    linkPath: "/blog/b2c",
    selfPath: "/blog/b2c/rss.xml",
    posts: getArchive({ market: "b2c" }),
  })
  return new Response(body, {
    headers: {
      "Cache-Control": "max-age=0, s-maxage=3600",
      "Content-Type": "application/xml",
    },
  })
}
