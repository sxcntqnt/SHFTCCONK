<script lang="ts">
  type Visual = 'bars' | 'lines' | 'peaks';

  const cards: { tag: string; title: string; copy: string; visual: Visual }[] = [
    {
      tag: '01 / fleet',
      title: 'Fleet health',
      copy: 'Utilisation per vehicle, dead kilometres and downtime. See which matatus earn their keep and which quietly eat the margin.',
      visual: 'bars'
    },
    {
      tag: '02 / routes',
      title: 'Route intelligence',
      copy: 'Boardings by hour, load factor by stop, and the gap in your 6am schedule before a competitor finds it.',
      visual: 'lines'
    },
    {
      tag: '03 / revenue',
      title: 'Revenue clarity',
      copy: 'Fare yield, settlement reconciliation and peak demand forecasts, so dispatch stops being a hunch.',
      visual: 'peaks'
    }
  ];

  const heights = [38, 62, 48, 80, 56, 92, 70];
  const rows = [
    { label: '06:00', value: 92 },
    { label: '13:00', value: 44 },
    { label: '18:00', value: 78 }
  ];
</script>

{#snippet bars()}
  <div class="flex h-16 items-end gap-1.5">
    {#each heights as h, i (i)}
      <span
        class="w-full rounded-sm {i > 4 ? 'bg-pulse/80' : 'bg-cobalt/70'}"
        style="height: {h}%"
      ></span>
    {/each}
  </div>
{/snippet}

{#snippet lines()}
  <svg viewBox="0 0 240 64" class="h-16 w-full" fill="none" preserveAspectRatio="none">
    <path
      d="M0 50 L30 44 L60 47 L90 32 L120 38 L150 22 L180 28 L210 14 L240 18"
      class="stroke-pulse"
      stroke-width="1.5"
    />
    <path
      d="M0 58 L30 56 L60 57 L90 50 L120 52 L150 46 L180 48 L210 40 L240 43"
      class="stroke-cobalt"
      stroke-width="1.2"
      stroke-dasharray="3 4"
    />
  </svg>
{/snippet}

{#snippet peaks()}
  <div class="flex h-16 flex-col justify-between">
    {#each rows as row (row.label)}
      <div class="flex items-center gap-3">
        <span class="w-10 font-mono text-[9px] tracking-[0.1em] text-muted-foreground">
          {row.label}
        </span>
        <span class="h-1.5 flex-1 overflow-hidden rounded-full bg-border">
          <span class="block h-full bg-cobalt" style="width: {row.value}%"></span>
        </span>
      </div>
    {/each}
  </div>
{/snippet}

<section id="platform" class="border-b border-border bg-card/20">
  <div class="mx-auto max-w-7xl px-5 py-20 md:px-8 md:py-28">
    <div class="flex flex-col justify-between gap-6 md:flex-row md:items-end">
      <div class="max-w-2xl">
        <p class="font-mono text-[10px] uppercase tracking-[0.24em] text-cobalt">The platform</p>
        <h2
          class="mt-5 font-display text-[clamp(1.9rem,3.6vw,3rem)] font-semibold leading-[1.05] tracking-[-0.03em]"
        >
          Intelligence you can take to the board.
        </h2>
      </div>
      <p class="max-w-sm text-sm leading-relaxed text-muted-foreground">
        Three views, one dataset, built from the operations your SACCO already runs every day.
      </p>
    </div>

    <div class="mt-12 grid gap-6 md:grid-cols-3">
      {#each cards as card (card.tag)}
        <div
          class="group relative rounded-md border border-border bg-card/60 p-6 transition duration-300 hover:border-cobalt/50 hover:bg-card/80"
        >
          <p class="font-mono text-[10px] uppercase tracking-[0.2em] text-muted-foreground">
            {card.tag}
          </p>
          <div class="mt-6 opacity-90 transition group-hover:opacity-100">
            {#if card.visual === 'bars'}
              {@render bars()}
            {:else if card.visual === 'lines'}
              {@render lines()}
            {:else}
              {@render peaks()}
            {/if}
          </div>
          <h3 class="mt-6 font-display text-xl font-semibold tracking-tight">{card.title}</h3>
          <p class="mt-3 text-sm leading-relaxed text-muted-foreground">{card.copy}</p>
        </div>
      {/each}
    </div>
  </div>
</section>
