<script lang="ts">
  import {
    audienceBlurbs,
    audienceLabels,
    audienceTints,
    type BlogAudience,
  } from "$lib/blog/schema"

  interface Props {
    audience: BlogAudience
    href: string
    count: number
    /** Smaller card for the end of an article */
    compact?: boolean
  }
  let { audience, href, count, compact = false }: Props = $props()
</script>

<a
  {href}
  class="blog-card aud-card"
  class:compact
  style="--tint:{audienceTints[audience]}"
>
  <div class="count">
    <span class="num">{count}</span>
    <span class="unit">{count === 1 ? "article" : "articles"}</span>
  </div>
  <div class="foot">
    <div>
      <h3 class="name">
        {compact ? "More for " : ""}{audienceLabels[audience]}
      </h3>
      <p class="blurb">{audienceBlurbs[audience]}</p>
    </div>
    <span class="arrow" aria-hidden="true">→</span>
  </div>
</a>

<style>
  .blog-card {
    --ease: cubic-bezier(0.22, 1, 0.36, 1);
    display: flex;
    flex-direction: column;
    justify-content: space-between;
    height: 100%;
    aspect-ratio: 16 / 9;
    min-height: 16rem;
    padding: 1.9rem;
    border-radius: 1.25rem;
    border: 1px solid var(--rim-2);
    text-decoration: none;
    color: var(--text-1);
    overflow: hidden;
    background:
      radial-gradient(
        ellipse 70% 80% at 100% 0%,
        color-mix(in srgb, var(--tint) 38%, transparent),
        transparent 70%
      ),
      linear-gradient(0deg, rgba(10, 10, 12, 0.75), transparent 60%),
      color-mix(in srgb, var(--tint) 8%, #14141a);
    transition-property: opacity, border-color, scale;
    transition-duration: 150ms, 200ms, 120ms;
    transition-timing-function: ease-out, var(--ease), ease-out;
  }
  .blog-card.compact {
    aspect-ratio: auto;
    min-height: 13.5rem;
    padding: 1.75rem;
  }
  .blog-card:hover,
  .blog-card:focus-visible {
    border-color: color-mix(in srgb, var(--tint) 60%, transparent);
  }
  .blog-card:focus-visible {
    outline: 2px solid var(--tint);
    outline-offset: 3px;
  }
  .blog-card:active {
    scale: 0.98;
  }
  .count {
    display: flex;
    align-items: baseline;
    gap: 0.6rem;
  }
  .num {
    font-family: var(--font-display);
    font-size: clamp(3rem, 6vw, 5rem);
    font-weight: 800;
    letter-spacing: -0.05em;
    line-height: 1;
    font-optical-sizing: auto;
    color: var(--tint);
  }
  .compact .num {
    font-size: clamp(2.4rem, 4vw, 3.2rem);
  }
  .unit {
    font-size: 0.85rem;
    color: var(--text-2);
  }
  .foot {
    display: flex;
    justify-content: space-between;
    align-items: flex-end;
    gap: 1rem;
  }
  .name {
    font-family: var(--font-display);
    font-size: clamp(1.2rem, 2vw, 1.6rem);
    font-weight: 800;
    letter-spacing: 0.02em;
    text-transform: uppercase;
    margin: 0 0 0.4rem;
  }
  .compact .name {
    font-size: 1.1rem;
  }
  .blurb {
    margin: 0;
    font-size: 0.88rem;
    line-height: 1.45;
    color: var(--text-2);
    max-width: 26rem;
  }
  .arrow {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    width: 2.5rem;
    height: 2.5rem;
    border-radius: 100px;
    border: 1px solid rgba(255, 255, 255, 0.22);
    font-size: 1.1rem;
    color: #fff;
    flex-shrink: 0;
    transition-property: translate, background-color, color, border-color;
    transition-duration: 200ms, 150ms, 150ms, 150ms;
    transition-timing-function: var(--ease), ease-out, ease-out, ease-out;
  }
  .blog-card:hover .arrow,
  .blog-card:focus-visible .arrow {
    background-color: var(--tint);
    border-color: var(--tint);
    color: #0a0a0c;
  }

  @media (prefers-reduced-motion: no-preference) {
    .blog-card {
      transition-property: opacity, border-color, scale, translate;
      transition-duration: 150ms, 200ms, 120ms, 200ms;
      transition-timing-function: ease-out, var(--ease), ease-out, var(--ease);
    }
    .blog-card:hover,
    .blog-card:focus-visible {
      translate: 0 -3px;
    }
    .blog-card:hover .arrow,
    .blog-card:focus-visible .arrow {
      translate: 4px 0;
    }
  }
  @media (hover: hover) and (prefers-contrast: no-preference) {
    :global(.sibling-dim:has(.blog-card:hover)) .blog-card:not(:hover) {
      opacity: 0.55;
    }
  }
  @media (prefers-contrast: more) {
    .blog-card {
      border-color: rgba(255, 255, 255, 0.5);
    }
  }
  @media (max-width: 760px) {
    .blog-card {
      aspect-ratio: auto;
      min-height: 13.75rem;
    }
  }
</style>
