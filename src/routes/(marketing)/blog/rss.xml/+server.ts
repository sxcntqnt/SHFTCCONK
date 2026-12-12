import { blogInfo, getArchive } from "$lib/blog/posts"
import { buildRss } from "$lib/blog/rss"
import type { RequestHandler } from "./$types"

export const GET: RequestHandler = ({ url }) => {
  const body = buildRss({
    origin: url.origin,
    title: blogInfo.name,
    description: blogInfo.description,
    linkPath: "/blog",
    selfPath: "/blog/rss.xml",
    posts: getArchive(),
  })
  return new Response(body, {
    headers: {
      "Cache-Control": "max-age=0, s-maxage=3600",
      "Content-Type": "application/xml",
    },
  })
}
