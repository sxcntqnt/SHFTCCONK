<script lang="ts">
  import { onMount } from "svelte"
  import { formatPostDate, type BlogPost } from "$lib/blog/posts"
  import {
    audienceLabels,
    audienceTints,
    topicLabels,
    type BlogAudience,
  } from "$lib/blog/schema"
  import BlogAudienceCard from "./BlogAudienceCard.svelte"
  import BlogPostCard from "./BlogPostCard.svelte"

  interface Props {
    /** <title> text */
    metaTitle: string
    metaDescription: string
    /** Page heading. First word is plain, the rest is emphasised. */
    heading: string
    subtitle: string
    posts: BlogPost[]
    rssHref: string
    /** Path of the current archive, used to mark it in the navigation */
    current: string
    /** Hub only: cycle the headline through the four audiences */
    cycle?: boolean
    /** Hub only: show the four audience cards */
    audiences?: { audience: BlogAudience; href: string; count: number }[]
  }
  let {
    metaTitle,
    metaDescription,
    heading,
    subtitle,
    posts,
    rssHref,
    current,
    cycle = false,
    audiences,
  }: Props = $props()

  /* Plain names first. B2B and B2C stay in the URL, not the headline. */
  const navLinks = [
    { href: "/blog", label: "All articles" },
    { href: "/blog/b2c", label: "Riders (B2C)" },
    { href: "/blog/b2b", label: "Business (B2B)" },
    { href: "/blog/b2c/passengers", label: "Passengers" },
    { href: "/blog/b2b/crew", label: "Crew" },
    { href: "/blog/b2b/operators", label: "Operators" },
    { href: "/blog/b2b/organizations", label: "Organizations" },
  ]
  const cycleWords: { word: string; audience: BlogAudience }[] = [
    { word: "riders", audience: "passengers" },
    { word: "crews", audience: "crew" },
    { word: "operators", audience: "operators" },
    { word: "organizations", audience: "organizations" },
  ]

  /* Derive reading time estimate from description length as a proxy */
  function readingTime(desc: string = ""): string {
    const words = desc.split(" ").length
    const mins = Math.max(1, Math.round((words * 6) / 200))
    return `${mins} min read`
  }

  const imageStyle = (p: BlogPost) =>
    p.image ? `url("${p.image.replace(/"/g, "%22")}")` : "none"

  /* First post is the featured hero card */
  let featuredPost = $derived(posts[0])
  let restPosts = $derived(posts.slice(1))

  /* Row spans for the staggered grid: short, tall, tall, short. Both columns
     end level because every pair of cards adds up to the same height. */
  const spans = [28, 44, 44, 28]

  /* Drifting cards behind the hub headline */
  const spots = [
    { x: "2%", y: "2%", w: 13, r: -14, dx: 18, dy: 10, d: 19, o: 0.34, b: 0 },
    {
      x: "30%",
      y: "0%",
      w: 11,
      r: 11,
      dx: -14,
      dy: 14,
      d: 23,
      o: 0.26,
      b: 1.5,
    },
    {
      x: "-3%",
      y: "88%",
      w: 12.5,
      r: 18,
      dx: 22,
      dy: -10,
      d: 21,
      o: 0.3,
      b: 1,
    },
    {
      x: "30%",
      y: "90%",
      w: 13.5,
      r: -9,
      dx: -18,
      dy: -12,
      d: 25,
      o: 0.26,
      b: 0,
    },
    { x: "47%", y: "3%", w: 10.5, r: 24, dx: 12, dy: 12, d: 27, o: 0.2, b: 2 },
  ]
  let floaters = $derived(
    cycle
      ? spots.map((s, i) => ({ ...s, post: posts[(i * 3) % posts.length] }))
      : [],
  )

  let wordIndex = $state(0)
  let rootEl: HTMLDivElement
  onMount(() => {
    const reduced = matchMedia("(prefers-reduced-motion: reduce)").matches
    let timer: ReturnType<typeof setInterval> | undefined
    /* A headline that changes by itself stays still for visitors who ask for
       less motion. The first word is a complete sentence on its own. */
    if (cycle && !reduced) {
      timer = setInterval(
        () => (wordIndex = (wordIndex + 1) % cycleWords.length),
        2500,
      )
    }

    /* Cards below the fold enter as they scroll into view. Anything already
       visible is left alone so nothing flashes. */
    let io: IntersectionObserver | undefined
    if ("IntersectionObserver" in window) {
      io = new IntersectionObserver(
        (entries) => {
          let n = 0
          for (const e of entries) {
            if (!e.isIntersecting) continue
            ;(e.target as HTMLElement).style.setProperty(
              "--delay",
              `${n++ * 100}ms`,
            )
            e.target.classList.add("in")
            io?.unobserve(e.target)
          }
        },
        { rootMargin: "0px 0px -8% 0px" },
      )
      for (const el of rootEl.querySelectorAll("[data-reveal]")) {
        if (el.getBoundingClientRect().top > window.innerHeight * 0.95) {
          el.classList.add("pre")
          io.observe(el)
        }
      }
    }
    return () => {
      if (timer) clearInterval(timer)
      io?.disconnect()
    }
  })
</script>

<svelte:head>
  <title>{metaTitle}</title>
  <meta name="description" content={metaDescription} />
</svelte:head>

<div class="blog-root" bind:this={rootEl}>
  <!-- ═══ HERO: split layout, one large featured card ═══ -->
  <header class="blog-hero">
    {#if floaters.length}
      <div class="floaters" aria-hidden="true">
        {#each floaters as f, i (i)}
          <div
            class="floater"
            class:minor={i > 2}
            style="left:{f.x};top:{f.y};width:{f.w}rem;opacity:{f.o};filter:blur({f.b}px);--r:{f.r}deg;--dx:{f.dx}px;--dy:{f.dy}px;--d:{f.d}s;--tint:{audienceTints[
              f.post.audience
            ]}"
          >
            <span class="f-tag">{topicLabels[f.post.topic]}</span>
            <span class="f-title">{f.post.title}</span>
          </div>
        {/each}
      </div>
    {/if}

    <div class="wrap hero-grid">
      <div class="hero-copy">
        <p class="eyebrow rise" style="--i:0">/ journal</p>
        <h1 class="blog-title rise" style="--i:1">
          {heading.split(" ")[0]}
          <em>{heading.split(" ").slice(1).join(" ") || "Blog"}</em>
        </h1>
        {#if cycle}
          <p class="cycle rise" style="--i:2" aria-hidden="true">
            Insights for
            {#key wordIndex}<span
                class="word w{wordIndex}"
                style="--tint:{audienceTints[cycleWords[wordIndex].audience]}"
              >
                {cycleWords[wordIndex].word},
              </span>{/key}
          </p>
          <p class="sr-only">
            Insights for riders, crews, operators and organizations.
          </p>
        {/if}
        <p class="blog-subtitle rise" style="--i:3">{subtitle}</p>
        <div class="hero-actions rise" style="--i:4">
          {#if featuredPost}
            <a href={featuredPost.link} class="pill">Read the latest</a>
          {/if}
          <a href={rssHref} target="_blank" rel="noreferrer" class="rss-link">
            <svg
              width="14"
              height="14"
              viewBox="0 0 24 24"
              fill="none"
              aria-hidden="true"
            >
              <path
                d="M4 11a9 9 0 0 1 9 9M4 4a16 16 0 0 1 16 16"
                stroke="currentColor"
                stroke-width="2.2"
                stroke-linecap="round"
              />
              <circle cx="5" cy="19" r="1.6" fill="currentColor" />
            </svg>
            Subscribe via RSS
          </a>
        </div>
        {#if !audiences}
          <nav
            class="archive-nav rise"
            style="--i:5"
            aria-label="Blog audiences"
          >
            {#each navLinks as link (link.href)}
              <a
                href={link.href}
                class:current={link.href === current}
                aria-current={link.href === current ? "page" : undefined}
              >
                {link.label}
              </a>
            {/each}
          </nav>
        {/if}
      </div>

      {#if featuredPost}
        <div class="rise" style="--i:2">
          <a
            href={featuredPost.link}
            class="featured-post"
            style="--tint:{audienceTints[
              featuredPost.audience
            ]};--img:{imageStyle(featuredPost)}"
          >
            <div class="fp-top">
              <span class="tag">
                {audienceLabels[featuredPost.audience]} · {topicLabels[
                  featuredPost.topic
                ]}
              </span>
              <span class="fp-badge">Latest</span>
            </div>
            <div class="fp-bottom">
              <h2 class="fp-title">{featuredPost.title}</h2>
              <p class="fp-desc">{featuredPost.description}</p>
              <div class="fp-meta">
                <span>
                  {formatPostDate(featuredPost, "long")} · {readingTime(
                    featuredPost.description,
                  )}
                </span>
                <span class="arrow" aria-hidden="true">→</span>
              </div>
            </div>
          </a>
        </div>
      {/if}
    </div>
  </header>

  <!-- ═══ AUDIENCE CARDS: four plain choices ═══ -->
  {#if audiences}
    <section class="wrap block" aria-labelledby="aud-heading">
      <p class="eyebrow">/ choose your path</p>
      <h2 id="aud-heading" class="block-title">Who is it for?</h2>
      <div class="aud-grid sibling-dim">
        {#each audiences as a (a.audience)}
          <div data-reveal>
            <BlogAudienceCard {...a} />
          </div>
        {/each}
      </div>
      <p class="market-links">
        Prefer a bigger picture? <a href="/blog/b2c">Riders (B2C)</a> ·
        <a href="/blog/b2b">Business (B2B)</a>
      </p>
    </section>
  {/if}

  <!-- ═══ ARTICLES: staggered two-column arrangement ═══ -->
  <section class="wrap block" aria-label="Articles">
    {#if restPosts.length > 0}
      <p class="eyebrow">/ {audiences ? "latest articles" : "more articles"}</p>
      <div class="masonry sibling-dim">
        {#each restPosts as post, i (post.slug)}
          <div class="cell" data-reveal style="--span:{spans[i % 4]}">
            <BlogPostCard {post} tall={spans[i % 4] > 30} />
          </div>
        {/each}
      </div>
    {:else if !featuredPost}
      <div class="empty">
        <div class="empty-icon">✦</div>
        <h2 class="empty-title">No articles yet</h2>
        <p class="empty-text">Check back soon. We publish regularly.</p>
      </div>
    {/if}
  </section>
</div>

<style>
  .blog-root {
    --ease: cubic-bezier(0.22, 1, 0.36, 1);
    background: var(--ink);
    min-height: 100vh;
    padding-bottom: 6rem;
    color: var(--text-1);
  }
  .wrap {
    max-width: 82.5rem;
    margin: 0 auto;
    padding: 0 1.5rem;
  }
  .sr-only {
    position: absolute;
    width: 1px;
    height: 1px;
    overflow: hidden;
    clip: rect(0 0 0 0);
    white-space: nowrap;
  }
  .eyebrow {
    font-size: 0.78rem;
    letter-spacing: 0.08em;
    text-transform: lowercase;
    color: var(--text-3);
    margin: 0 0 1.1rem;
  }
  .tag {
    font-size: 0.7rem;
    font-weight: 700;
    letter-spacing: 0.08em;
    text-transform: uppercase;
    color: color-mix(in srgb, var(--tint) 80%, #fff);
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

  /* ── ENTER: hero stages in, 100ms apart. Hidden state lives in the keyframe. ── */
  .rise {
    animation: fade-in 300ms ease-out backwards;
    animation-delay: calc(var(--i, 0) * 100ms);
  }
  @keyframes fade-in {
    from {
      opacity: 0;
    }
  }
  @keyframes fade-in-up {
    from {
      opacity: 0;
      translate: 0 12px;
      filter: blur(4px);
    }
  }
  @keyframes swap {
    from {
      opacity: 0;
      translate: 0 4px;
      filter: blur(4px);
    }
  }
  @media (prefers-reduced-motion: no-preference) {
    .rise {
      animation-name: fade-in-up;
    }
  }

  /* ── HERO ── */
  .blog-hero {
    position: relative;
    overflow: hidden;
    padding: 7.5rem 0 4.5rem;
    border-bottom: 1px solid var(--rim);
    background:
      radial-gradient(
        ellipse 60% 70% at 15% 0%,
        rgba(242, 101, 34, 0.1),
        transparent 70%
      ),
      var(--ink);
  }
  .hero-grid {
    position: relative;
    z-index: 1;
    display: grid;
    grid-template-columns: minmax(0, 1fr) minmax(0, 1.05fr);
    gap: 3.5rem;
    align-items: center;
  }
  .blog-title {
    font-family: var(--font-display);
    font-size: clamp(1.6rem, 3vw, 2.4rem);
    font-weight: 800;
    letter-spacing: -0.03em;
    line-height: 1.05;
    font-optical-sizing: auto;
    margin: 0 0 0.75rem;
    color: var(--text-1);
  }
  .blog-title em {
    font-style: normal;
    color: var(--orange);
  }
  .cycle {
    font-family: var(--font-display);
    font-size: clamp(2.3rem, 5.4vw, 4.6rem);
    font-weight: 800;
    letter-spacing: -0.035em;
    line-height: 1.02;
    font-optical-sizing: auto;
    margin: 0 0 1.4rem;
    color: #fff;
    min-height: 2.1em;
  }
  .word {
    display: block;
    color: var(--tint);
    animation: swap 250ms ease-out backwards;
  }
  .w0 {
    font-family: Georgia, "Times New Roman", serif;
    font-style: italic;
    font-weight: 400;
  }
  .w1 {
    font-family: ui-monospace, "SF Mono", Menlo, Consolas, monospace;
    font-weight: 700;
    letter-spacing: -0.06em;
  }
  .w2 {
    font-weight: 300;
    letter-spacing: -0.04em;
  }
  .w3 {
    font-weight: 900;
    letter-spacing: -0.06em;
  }
  .blog-subtitle {
    font-size: 1.05rem;
    line-height: 1.6;
    color: var(--text-2);
    max-width: 32.5rem;
    margin: 0 0 1.75rem;
  }
  .hero-actions {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 1rem;
    margin-bottom: 1.5rem;
  }
  .pill {
    display: inline-block;
    padding: 0.875rem 1.75rem;
    border-radius: 100px;
    background: #fff;
    color: #0a0a0c;
    font-weight: 700;
    font-size: 0.95rem;
    text-decoration: none;
    transition-property: scale, background-color, color;
    transition-duration: 150ms;
    transition-timing-function: ease-out;
  }
  .pill:hover {
    background: var(--orange);
    color: #fff;
  }
  /* Pressed buttons scale to 0.96. It stays under reduced motion: it is feedback, not travel. */
  .pill:not(:disabled):active {
    scale: 0.96;
  }
  .rss-link {
    display: inline-flex;
    align-items: center;
    gap: 0.5rem;
    font-size: 0.82rem;
    font-weight: 600;
    color: var(--text-3);
    text-decoration: none;
    transition: color 150ms ease-out;
  }
  .rss-link:hover {
    color: var(--orange);
  }
  .archive-nav {
    display: flex;
    flex-wrap: wrap;
    gap: 0.5rem;
  }
  .archive-nav a {
    padding: 0.3rem 0.875rem;
    border: 1px solid var(--rim-2);
    border-radius: 100px;
    font-size: 0.78rem;
    font-weight: 600;
    color: var(--text-3);
    text-decoration: none;
    transition-property: color, border-color;
    transition-duration: 150ms;
    transition-timing-function: ease-out;
  }
  .archive-nav a:hover,
  .archive-nav a.current {
    color: var(--orange);
    border-color: rgba(242, 101, 34, 0.3);
  }

  /* ── FLOATING CARDS (hub only). A slow ambient loop, far under one cycle per 5s. ── */
  .floater {
    position: absolute;
    z-index: 0;
    display: flex;
    flex-direction: column;
    gap: 0.4rem;
    padding: 0.875rem 1rem;
    border-radius: 1rem;
    border: 1px solid var(--rim-2);
    background: color-mix(in srgb, var(--tint) 14%, #14141a);
    pointer-events: none;
    transform: rotate(var(--r));
    /* Eases at each end because the path reverses. A linear loop would turn abruptly. */
    animation:
      fade-in 600ms ease-out backwards,
      drift var(--d) ease-in-out infinite alternate;
  }
  .f-tag {
    font-size: 0.6rem;
    font-weight: 700;
    letter-spacing: 0.08em;
    text-transform: uppercase;
    color: var(--tint);
  }
  .f-title {
    font-size: 0.82rem;
    font-weight: 600;
    line-height: 1.3;
    color: var(--text-1);
    display: -webkit-box;
    -webkit-line-clamp: 2;
    line-clamp: 2;
    -webkit-box-orient: vertical;
    overflow: hidden;
  }
  @keyframes drift {
    from {
      transform: translate(0, 0) rotate(var(--r));
    }
    to {
      transform: translate(var(--dx), var(--dy)) rotate(calc(var(--r) + 7deg));
    }
  }

  /* ── FEATURED CARD (large, one per page) ── */
  .featured-post {
    position: relative;
    display: flex;
    flex-direction: column;
    justify-content: space-between;
    min-height: 33.75rem;
    padding: 2rem;
    border-radius: 1.25rem;
    border: 1px solid var(--rim-2);
    text-decoration: none;
    color: var(--text-1);
    overflow: hidden;
    background:
      linear-gradient(
        180deg,
        rgba(10, 10, 12, 0.1) 0%,
        rgba(10, 10, 12, 0.82) 100%
      ),
      var(--img),
      radial-gradient(
        ellipse 80% 60% at 80% 0%,
        color-mix(in srgb, var(--tint) 45%, transparent),
        transparent 70%
      ),
      color-mix(in srgb, var(--tint) 10%, #14141a);
    background-size: cover;
    background-position: center;
    transition-property: border-color, scale;
    transition-duration: 200ms, 120ms;
    transition-timing-function: var(--ease), ease-out;
  }
  .featured-post:hover,
  .featured-post:focus-visible {
    border-color: color-mix(in srgb, var(--tint) 55%, transparent);
  }
  .featured-post:focus-visible {
    outline: 2px solid var(--tint);
    outline-offset: 3px;
  }
  .featured-post:active {
    scale: 0.99;
  }
  .featured-post:hover .arrow,
  .featured-post:focus-visible .arrow {
    background-color: var(--tint);
    border-color: var(--tint);
    color: #0a0a0c;
  }
  .fp-top {
    display: flex;
    justify-content: space-between;
    align-items: center;
    gap: 0.75rem;
  }
  .fp-badge {
    padding: 0.3rem 0.75rem;
    border-radius: 100px;
    background: #fff;
    color: #0a0a0c;
    font-size: 0.68rem;
    font-weight: 800;
    letter-spacing: 0.06em;
    text-transform: uppercase;
  }
  .fp-title {
    font-family: var(--font-display);
    font-size: clamp(1.7rem, 2.8vw, 2.5rem);
    font-weight: 800;
    letter-spacing: -0.03em;
    line-height: 1.1;
    font-optical-sizing: auto;
    margin: 0 0 0.875rem;
  }
  .fp-desc {
    color: rgba(255, 255, 255, 0.72);
    line-height: 1.55;
    margin: 0 0 1.4rem;
    max-width: 35rem;
    display: -webkit-box;
    -webkit-line-clamp: 3;
    line-clamp: 3;
    -webkit-box-orient: vertical;
    overflow: hidden;
  }
  .fp-meta {
    display: flex;
    justify-content: space-between;
    align-items: center;
    font-size: 0.82rem;
    color: rgba(255, 255, 255, 0.6);
  }
  @media (prefers-reduced-motion: no-preference) {
    .featured-post {
      transition-property: border-color, scale, translate;
      transition-duration: 200ms, 120ms, 200ms;
      transition-timing-function: var(--ease), ease-out, var(--ease);
    }
    .featured-post:hover,
    .featured-post:focus-visible {
      translate: 0 -3px;
    }
    .featured-post:hover .arrow,
    .featured-post:focus-visible .arrow {
      translate: 4px 0;
    }
  }

  /* ── SECTIONS ── */
  .block {
    padding-top: 4.5rem;
  }
  .block-title {
    font-family: var(--font-display);
    font-size: clamp(1.8rem, 3.4vw, 2.8rem);
    font-weight: 800;
    letter-spacing: -0.03em;
    line-height: 1.05;
    font-optical-sizing: auto;
    margin: 0 0 2rem;
  }
  .aud-grid {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 1.25rem;
  }
  .market-links {
    margin: 1.4rem 0 0;
    font-size: 0.85rem;
    color: var(--text-3);
  }
  .market-links a {
    color: var(--text-2);
    text-decoration: none;
    border-bottom: 1px solid var(--rim-2);
  }
  .market-links a:hover {
    color: var(--orange);
  }

  /* ── ARTICLE GRID: staggered heights, columns end level ── */
  .masonry {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    /* rem, so the card heights grow with the reader's text size */
    grid-auto-rows: 0.625rem;
    grid-auto-flow: row dense;
    column-gap: 1.25rem;
  }
  .cell {
    grid-row: span var(--span);
    padding-bottom: 1.25rem;
    min-width: 0;
  }

  /* ── SCROLL ENTER: runs once. Paused at its first frame until the card is seen. ── */
  [data-reveal]:global(.pre) {
    animation: fade-in 400ms ease-out backwards paused;
  }
  [data-reveal]:global(.pre.in) {
    animation-play-state: running;
    animation-delay: var(--delay, 0ms);
  }
  @media (prefers-reduced-motion: no-preference) {
    [data-reveal]:global(.pre) {
      animation-name: fade-in-up;
    }
  }

  /* ── EMPTY ── */
  .empty {
    text-align: center;
    padding: 5rem 1.5rem;
  }
  .empty-icon {
    font-size: 2rem;
    color: var(--orange);
    margin-bottom: 1rem;
  }
  .empty-title {
    font-family: var(--font-display);
    font-size: 1.6rem;
    margin: 0 0 0.5rem;
  }
  .empty-text {
    color: var(--text-3);
    margin: 0;
  }

  /* ── RESPONSIVE ── */
  @media (max-width: 960px) {
    .blog-hero {
      padding: 6rem 0 3.5rem;
    }
    .hero-grid {
      grid-template-columns: 1fr;
      gap: 2.25rem;
    }
    .featured-post {
      min-height: 26rem;
    }
    .floater.minor {
      display: none;
    }
  }
  @media (max-width: 760px) {
    .aud-grid {
      grid-template-columns: 1fr;
    }
    .masonry {
      grid-template-columns: 1fr;
      grid-auto-rows: auto;
    }
    .cell {
      grid-row: auto;
    }
  }
  /* Decorative motion is dropped where it would cost a phone the most */
  @media (max-width: 700px) {
    .floaters {
      display: none;
    }
  }
  @media (prefers-reduced-motion: reduce) {
    .floater {
      animation: fade-in 600ms ease-out backwards;
    }
    .word {
      animation: none;
    }
  }
  @media (prefers-contrast: more) {
    .floaters {
      display: none;
    }
    .eyebrow,
    .rss-link,
    .market-links,
    .archive-nav a {
      color: var(--text-2);
    }
    .archive-nav a,
    .featured-post {
      border-color: rgba(255, 255, 255, 0.5);
    }
  }
</style>
