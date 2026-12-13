<script lang="ts">
  import BlogArchive from "$lib/components/blog/BlogArchive.svelte"
  import { blogInfo, getArchive } from "$lib/blog/posts"
  import { audienceMarket, blogAudiences } from "$lib/blog/schema"

  const posts = getArchive()
  const audiences = blogAudiences.map((audience) => ({
    audience,
    href: `/blog/${audienceMarket[audience]}/${audience}`,
    count: posts.filter((p) => p.audience === audience).length,
  }))
</script>

<BlogArchive
  metaTitle={blogInfo.name}
  metaDescription="Insights, updates, and stories from the team building smarter matatu transit in Nairobi."
  heading={blogInfo.name}
  subtitle="Insights, product updates, and stories from the team building smarter matatu transit in Nairobi."
  {posts}
  rssHref="/blog/rss.xml"
  current="/blog"
  cycle
  {audiences}
/>
