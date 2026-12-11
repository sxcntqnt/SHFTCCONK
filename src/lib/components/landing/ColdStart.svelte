<script lang="ts">
  import { ArrowRight, X } from '@lucide/svelte';

  const deadEnds = [
    'Needs every operator to join before it works',
    'Needs city-wide coverage before it is useful',
    'Needs hardware on every vehicle before day one',
    'So no SACCO wants to be the first to pay for it'
  ];
</script>

<section id="cold-start" class="border-b border-border">
  <div class="mx-auto max-w-7xl px-5 py-20 md:px-8 md:py-28">
    <div class="max-w-3xl">
      <p class="font-mono text-[10px] uppercase tracking-[0.24em] text-cobalt">
        The cold start problem
      </p>
      <h2
        class="mt-5 font-display text-[clamp(1.9rem,3.6vw,3rem)] font-semibold leading-[1.05] tracking-[-0.03em]"
      >
        Every transport network dies the same way.
      </h2>
      <p class="mt-5 text-[17px] leading-relaxed text-muted-foreground">
        The data is only valuable once many operators are on it. Until then, the first operator
        carries all the cost and none of the insight. We built Matatu Pulse to break that loop.
      </p>
    </div>

    <div class="mt-12 grid gap-6 lg:grid-cols-2">
      <div class="rounded-md border border-border bg-card/40 p-7">
        <p class="font-mono text-[10px] uppercase tracking-[0.2em] text-muted-foreground">
          01 / before
        </p>
        <h3 class="mt-3 font-display text-xl font-semibold tracking-tight">
          The network you cannot start
        </h3>
        <ul class="mt-6 space-y-4">
          {#each deadEnds as item (item)}
            <li class="flex gap-3 text-sm leading-relaxed text-muted-foreground">
              <X class="mt-0.5 h-4 w-4 shrink-0 text-muted-foreground/60" />
              {item}
            </li>
          {/each}
        </ul>
      </div>

      <div class="relative overflow-hidden rounded-md border border-pulse/25 bg-card/70 p-7">
        <div
          class="absolute inset-x-0 top-0 h-px bg-gradient-to-r from-transparent via-pulse to-transparent"
        ></div>
        <p class="font-mono text-[10px] uppercase tracking-[0.2em] text-pulse">02 / after</p>
        <h3 class="mt-3 font-display text-xl font-semibold tracking-tight">
          One fleet, one corridor, useful on week one
        </h3>
        <p class="mt-6 text-sm leading-relaxed text-muted-foreground">
          Matatu Pulse starts with what a SACCO already owns: its vehicles, its runs and its
          settlement records. Model a single corridor properly and the insight is yours
          immediately. No network effect required, no waiting for the city to catch up.
        </p>
        <p class="mt-6 font-display text-lg font-medium leading-snug text-foreground">
          Stop guessing your routes. Start owning the network.
        </p>
        <a
          href="#access"
          class="mt-7 inline-flex items-center gap-2 font-mono text-[11px] uppercase tracking-[0.16em] text-pulse transition hover:gap-3"
        >
          Join the pilot
          <ArrowRight class="h-4 w-4" />
        </a>
      </div>
    </div>
  </div>
</section>
