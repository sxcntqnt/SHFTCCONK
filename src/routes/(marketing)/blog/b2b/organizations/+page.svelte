<script lang="ts">
  import BlogArchive from "$lib/components/blog/BlogArchive.svelte"
  import { blogInfo, getArchive } from "$lib/blog/posts"

  const posts = getArchive({ audience: "organizations" })
</script>

<BlogArchive
  metaTitle={"Organization Articles — " + blogInfo.name}
  metaDescription="Articles for organizations, planners, and developers building on Nairobi transit data."
  heading={"Organization Articles"}
  subtitle="Articles for organizations, planners, and developers building on Nairobi transit data."
  {posts}
  rssHref="/blog/b2b/rss.xml"
  current="/blog/b2b/organizations"
/>
