<script lang="ts">
  import type { PageProps } from "./$types"

  let { data }: PageProps = $props()
  const Body = $derived(data.component)
</script>

<Body />
