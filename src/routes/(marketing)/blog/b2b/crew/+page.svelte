<script lang="ts">
  import BlogArchive from "$lib/components/blog/BlogArchive.svelte"
  import { blogInfo, getArchive } from "$lib/blog/posts"

  const posts = getArchive({ audience: "crew" })
</script>

<BlogArchive
  metaTitle={"Crew Articles — " + blogInfo.name}
  metaDescription="Articles for matatu drivers and conductors."
  heading={"Crew Articles"}
  subtitle="Articles for matatu drivers and conductors."
  {posts}
  rssHref="/blog/b2b/rss.xml"
  current="/blog/b2b/crew"
/>
