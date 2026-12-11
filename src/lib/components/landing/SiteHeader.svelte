<script lang="ts">
  import { Menu, X } from '@lucide/svelte';

  const links = [
    { label: 'Platform', href: '#platform' },
    { label: 'Cold start', href: '#cold-start' },
    { label: 'Pilot', href: '#pilot' },
    { label: 'FAQ', href: '#faq' }
  ];

  let open = $state(false);
</script>

<header class="sticky top-0 z-50 border-b border-border/80 bg-background/85 backdrop-blur-xl">
  <div class="mx-auto flex h-16 max-w-7xl items-center justify-between px-5 md:px-8">
    <a href="#top" class="flex items-center gap-3">
      <span class="relative flex h-8 w-8 items-center justify-center rounded-sm border border-pulse/40 bg-pulse/10">
        <span class="pulse-glow h-1.5 w-1.5 rounded-full bg-pulse"></span>
      </span>
      <span class="font-display text-[13px] font-semibold uppercase tracking-[0.2em]">
        Matatu Pulse
      </span>
    </a>

    <nav class="hidden items-center gap-8 md:flex">
      {#each links as link (link.href)}
        <a
          href={link.href}
          class="font-mono text-[11px] uppercase tracking-[0.16em] text-muted-foreground transition-colors hover:text-foreground"
        >
          {link.label}
        </a>
      {/each}
    </nav>

    <div class="flex items-center gap-2">
      <a
        href="#access"
        class="hidden rounded-sm bg-pulse px-4 py-2.5 font-mono text-[11px] font-medium uppercase tracking-[0.14em] text-accent-foreground transition hover:bg-pulse/85 sm:block"
      >
        Request access
      </a>
      <button
        type="button"
        aria-label="Toggle navigation"
        aria-expanded={open}
        onclick={() => (open = !open)}
        class="flex h-9 w-9 items-center justify-center rounded-sm border border-border text-foreground md:hidden"
      >
        {#if open}
          <X class="h-4 w-4" />
        {:else}
          <Menu class="h-4 w-4" />
        {/if}
      </button>
    </div>
  </div>

  {#if open}
    <div class="border-t border-border bg-background px-5 py-4 md:hidden">
      <div class="flex flex-col gap-4">
        {#each links as link (link.href)}
          <a
            href={link.href}
            onclick={() => (open = false)}
            class="font-mono text-[11px] uppercase tracking-[0.16em] text-muted-foreground"
          >
            {link.label}
          </a>
        {/each}
        <a
          href="#access"
          onclick={() => (open = false)}
          class="rounded-sm bg-pulse px-4 py-3 text-center font-mono text-[11px] font-medium uppercase tracking-[0.14em] text-accent-foreground"
        >
          Request access
        </a>
      </div>
    </div>
  {/if}
</header>
