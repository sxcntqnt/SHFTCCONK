<script lang="ts">
    import { reveal } from "$lib/actions/reveal";

    let { children }: { children?: import("svelte").Snippet } = $props();
</script>

<!-- Scroll enter: 12px of travel, 4px blur, 400ms ease-out, once, only when the
     section is below the fold. Reduced motion gets opacity only. Styles are in
     src/lib/styles/motion.css. -->
<section use:reveal>
    {@render children?.()}
</section>
