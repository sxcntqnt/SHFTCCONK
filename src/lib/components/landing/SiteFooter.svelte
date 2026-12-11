<script lang="ts">
  const columns = [
    {
      title: 'Platform',
      links: [
        { label: 'Fleet health', href: '#platform' },
        { label: 'Route intelligence', href: '#platform' },
        { label: 'Revenue clarity', href: '#platform' }
      ]
    },
    {
      title: 'Pilot',
      links: [
        { label: 'How it runs', href: '#pilot' },
        { label: 'Cold start', href: '#cold-start' },
        { label: 'Request access', href: '#access' }
      ]
    },
    {
      title: 'Company',
      links: [
        { label: 'FAQ', href: '#faq' },
        { label: 'Contact the team', href: '#access' },
        { label: 'Back to top', href: '#top' }
      ]
    }
  ];
</script>

<footer class="bg-background">
  <div class="mx-auto max-w-7xl px-5 py-16 md:px-8">
    <div class="grid gap-10 md:grid-cols-[1.4fr_1fr_1fr_1fr]">
      <div>
        <div class="flex items-center gap-3">
          <span class="relative flex h-8 w-8 items-center justify-center rounded-sm border border-pulse/40 bg-pulse/10">
            <span class="h-1.5 w-1.5 rounded-full bg-pulse"></span>
          </span>
          <span class="font-display text-[13px] font-semibold uppercase tracking-[0.2em]">
            Matatu Pulse
          </span>
        </div>
        <p class="mt-5 max-w-xs text-sm leading-relaxed text-muted-foreground">
          Fleet and route intelligence for SACCOs. Built in Nairobi, for the corridors that move the
          city.
        </p>
        <p class="mt-5 font-mono text-[10px] uppercase tracking-[0.16em] text-muted-foreground/70">
          Nairobi, Kenya
        </p>
      </div>

      {#each columns as column (column.title)}
        <div>
          <p class="font-mono text-[10px] uppercase tracking-[0.2em] text-muted-foreground">
            {column.title}
          </p>
          <ul class="mt-4 space-y-2.5">
            {#each column.links as link (link.label)}
              <li>
                <a
                  href={link.href}
                  class="text-sm text-foreground/80 transition-colors hover:text-pulse"
                >
                  {link.label}
                </a>
              </li>
            {/each}
          </ul>
        </div>
      {/each}
    </div>

    <div
      class="mt-14 flex flex-col justify-between gap-3 border-t border-border pt-6 sm:flex-row sm:items-center"
    >
      <p class="font-mono text-[10px] uppercase tracking-[0.16em] text-muted-foreground/70">
        © 2026 Matatu Pulse. All rights reserved.
      </p>
      <p class="font-mono text-[10px] uppercase tracking-[0.16em] text-muted-foreground/70">
        Pilot 01 / Eastlands corridor
      </p>
    </div>
  </div>
</footer>
