<script lang="ts">
    /*
     * Shared card for the download page. Hover, press and the dimming of
     * sibling cards come from src/lib/styles/card.css, the same behavior the
     * blog cards use. Put class="mp-dim" on the grid to dim the other cards.
     */
    let {
        padding = "2rem",
        hoverLift = true,
        highlight = false,
        children
    }: {
        padding?: string;
        hoverLift?: boolean;
        highlight?: boolean;
        children?: import("svelte").Snippet;
    } = $props();
</script>

<!-- Named glow-card, not card: DaisyUI's .card would restyle it. -->
<div
    class="mp-card glow-card"
    class:mp-lift={hoverLift}
    class:highlight
    style="--padding:{padding}"
>
    <div class="ambient"></div>
    {@render children?.()}
</div>

<style>
.glow-card{
    padding:var(--padding);
    overflow:hidden;
    height:100%;
}

.glow-card.highlight{
    border-color:rgba(242,101,34,.3);
    background:
        linear-gradient(
            180deg,
            rgba(242,101,34,.1),
            rgba(255,255,255,.025)
        );
}

.glow-card.highlight:hover{
    border-color:rgba(242,101,34,.55);
}

/* A soft glow in the corner that fades in under the pointer */
.ambient{
    position:absolute;
    width:20rem;
    height:20rem;
    right:-7.5rem;
    top:-7.5rem;
    background:radial-gradient(circle, rgba(242,101,34,.18), transparent 70%);
    opacity:0;
    pointer-events:none;
    transition:opacity 200ms ease-out;
}

.glow-card:hover .ambient{
    opacity:1;
}

.glow-card > :global(*:not(.ambient)){
    position:relative;
    z-index:1;
}
</style>
