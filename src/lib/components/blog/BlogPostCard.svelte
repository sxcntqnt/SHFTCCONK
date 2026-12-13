<script lang="ts">
  import { formatPostDate, type BlogPost } from "$lib/blog/posts"
  import { audienceLabels, audienceTints, topicLabels } from "$lib/blog/schema"

  interface Props {
    post: BlogPost
    /** Tall cards also show the description */
    tall?: boolean
    /** Narrow slot, such as the end of an article: smaller title, never truncated */
    compact?: boolean
  }
  let { post, tall = false, compact = false }: Props = $props()

  const image = $derived(
    post.image ? `url("${post.image.replace(/"/g, "%22")}")` : "none",
  )
</script>

<a
  href={post.link}
  class="blog-card post-card"
  class:tall
  class:compact
  style="--tint:{audienceTints[post.audience]};--img:{image}"
>
  <span class="tag">
    {audienceLabels[post.audience]} · {topicLabels[post.topic]}
  </span>
  <div>
    <h3 class="title">{post.title}</h3>
    {#if tall}<p class="desc">{post.description}</p>{/if}
    <div class="meta">
      <span>{formatPostDate(post, "short")}</span>
      <span class="arrow" aria-hidden="true">→</span>
    </div>
  </div>
</a>

<style>
  .blog-card {
    --ease: cubic-bezier(0.22, 1, 0.36, 1);
    display: flex;
    flex-direction: column;
    justify-content: space-between;
    height: 100%;
    min-height: 13.5rem;
    padding: 1.75rem;
    border-radius: 1.25rem;
    border: 1px solid var(--rim-2);
    text-decoration: none;
    color: var(--text-1);
    overflow: hidden;
    background:
      linear-gradient(
        180deg,
        rgba(10, 10, 12, 0.05) 20%,
        rgba(10, 10, 12, 0.85)
      ),
      var(--img),
      radial-gradient(
        ellipse 90% 70% at 100% 0%,
        color-mix(in srgb, var(--tint) 30%, transparent),
        transparent 70%
      ),
      color-mix(in srgb, var(--tint) 7%, #14141a);
    background-size: cover;
    background-position: center;
    /* Names only what changes. Press is instant, hover eases out. */
    transition-property: opacity, border-color, scale;
    transition-duration: 150ms, 200ms, 120ms;
    transition-timing-function: ease-out, var(--ease), ease-out;
  }
  .blog-card:hover,
  .blog-card:focus-visible {
    border-color: color-mix(in srgb, var(--tint) 55%, transparent);
  }
  .blog-card:focus-visible {
    outline: 2px solid var(--tint);
    outline-offset: 3px;
  }
  /* Feedback starts on press, not on release */
  .blog-card:active {
    scale: 0.98;
  }
  .tag {
    font-size: 0.7rem;
    font-weight: 700;
    letter-spacing: 0.08em;
    text-transform: uppercase;
    color: color-mix(in srgb, var(--tint) 80%, #fff);
  }
  .title {
    font-family: var(--font-display);
    font-size: clamp(1.15rem, 1.9vw, 1.5rem);
    font-weight: 800;
    letter-spacing: -0.02em;
    line-height: 1.18;
    font-optical-sizing: auto;
    margin: 0 0 0.75rem;
    display: -webkit-box;
    -webkit-line-clamp: 3;
    line-clamp: 3;
    -webkit-box-orient: vertical;
    overflow: hidden;
  }
  .compact .title {
    font-size: 1.15rem;
    -webkit-line-clamp: 5;
    line-clamp: 5;
  }
  .desc {
    margin: 0 0 1.1rem;
    font-size: 0.92rem;
    line-height: 1.55;
    color: rgba(255, 255, 255, 0.68);
    display: -webkit-box;
    -webkit-line-clamp: 4;
    line-clamp: 4;
    -webkit-box-orient: vertical;
    overflow: hidden;
  }
  .meta {
    display: flex;
    justify-content: space-between;
    align-items: center;
    font-size: 0.8rem;
    color: rgba(255, 255, 255, 0.55);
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

  /* Movement only when the visitor has not asked for less of it */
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

  /* The card you point at stays bright. Skipped on touch and for high contrast. */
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
      gap: 1.5rem;
    }
    .blog-card:not(.tall) .desc {
      display: none;
    }
  }
</style>
