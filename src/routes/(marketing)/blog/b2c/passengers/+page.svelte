<script lang="ts">
  import BlogArchive from "$lib/components/blog/BlogArchive.svelte"
  import { blogInfo, getArchive } from "$lib/blog/posts"

  const posts = getArchive({ audience: "passengers" })
</script>

<BlogArchive
  metaTitle={"Passenger Articles — " + blogInfo.name}
  metaDescription="Guides, product updates, and city data for people who ride matatus in Nairobi."
  heading={"Passenger Articles"}
  subtitle="Guides, product updates, and city data for people who ride matatus in Nairobi."
  {posts}
  rssHref="/blog/b2c/rss.xml"
  current="/blog/b2c/passengers"
/>
