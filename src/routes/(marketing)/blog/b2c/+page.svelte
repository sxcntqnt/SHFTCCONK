<script lang="ts">
  import BlogArchive from "$lib/components/blog/BlogArchive.svelte"
  import { blogInfo, getArchive } from "$lib/blog/posts"

  const posts = getArchive({ market: "b2c" })
</script>

<BlogArchive
  metaTitle={"Rider Articles — " + blogInfo.name}
  metaDescription="Everything published for passengers, the B2C side of the Matatu Pulse blog."
  heading={"Rider Articles"}
  subtitle="Everything published for passengers, the B2C side of the Matatu Pulse blog."
  {posts}
  rssHref="/blog/b2c/rss.xml"
  current="/blog/b2c"
/>
