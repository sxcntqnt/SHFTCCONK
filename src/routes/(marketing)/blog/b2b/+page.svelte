<script lang="ts">
  import BlogArchive from "$lib/components/blog/BlogArchive.svelte"
  import { blogInfo, getArchive } from "$lib/blog/posts"

  const posts = getArchive({ market: "b2b" })
</script>

<BlogArchive
  metaTitle={"Business Articles — " + blogInfo.name}
  metaDescription="Articles for the crew, operators, and organizations who run and plan Nairobi transit."
  heading={"Business Articles"}
  subtitle="Articles for the crew, operators, and organizations who run and plan Nairobi transit."
  {posts}
  rssHref="/blog/b2b/rss.xml"
  current="/blog/b2b"
/>
