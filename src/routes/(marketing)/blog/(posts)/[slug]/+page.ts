import { error } from "@sveltejs/kit"
import { getPublicPost, loadPostComponent } from "$lib/blog/posts"
import type { PageLoad } from "./$types"

export const load: PageLoad = async ({ params }) => {
  const post = getPublicPost(params.slug)
  // Drafts, scheduled articles, and unknown slugs are all a plain 404
  if (!post) error(404, "Blog post not found")
  return { post, component: await loadPostComponent(post.slug) }
}
