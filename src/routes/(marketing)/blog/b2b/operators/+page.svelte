<script lang="ts">
  import BlogArchive from "$lib/components/blog/BlogArchive.svelte"
  import { blogInfo, getArchive } from "$lib/blog/posts"

  const posts = getArchive({ audience: "operators" })
</script>

<BlogArchive
  metaTitle={"Operator Articles — " + blogInfo.name}
  metaDescription="Articles for SACCO managers, fleet supervisors, and route coordinators."
  heading={"Operator Articles"}
  subtitle="Articles for SACCO managers, fleet supervisors, and route coordinators."
  {posts}
  rssHref="/blog/b2b/rss.xml"
  current="/blog/b2b/operators"
/>
