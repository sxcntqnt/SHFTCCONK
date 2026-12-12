<script lang="ts">
  import BlogArchive from "$lib/components/blog/BlogArchive.svelte"
  import { blogInfo, getArchive } from "$lib/blog/posts"

  const posts = getArchive()
</script>

<BlogArchive
  metaTitle={blogInfo.name}
  metaDescription="Insights, updates, and stories from the team building smarter matatu transit in Nairobi."
  heading={blogInfo.name}
  subtitle="Insights, product updates, and stories from the team building smarter matatu transit in Nairobi."
  {posts}
  rssHref="/blog/rss.xml"
  current="/blog"
/>
