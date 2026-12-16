<script lang="ts">
    import { onMount } from "svelte";

    /* 0 to 1. Drives scaleX, which the compositor handles without layout. */
    let progress = $state(0);

    function update() {
        const max =
            document.documentElement.scrollHeight - window.innerHeight;
        progress = max > 0 ? Math.min(1, Math.max(0, window.scrollY / max)) : 0;
    }

    onMount(() => {
        update();
        window.addEventListener("scroll", update, { passive: true });
        window.addEventListener("resize", update);
        return () => {
            window.removeEventListener("scroll", update);
            window.removeEventListener("resize", update);
        };
    });
</script>

<div
    class="scroll-progress"
    style="transform:scaleX({progress})"
    aria-hidden="true"
></div>

<style>
.scroll-progress{
    position:fixed;
    left:0;
    top:0;
    width:100%;
    height:3px;
    z-index:9999;
    transform-origin:left;
    background:
        linear-gradient(
            90deg,
            #f26522,
            #ff914d
        );
    box-shadow:
        0 0 20px rgba(242,101,34,.7);
}
</style>
