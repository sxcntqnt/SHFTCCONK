<script lang="ts">
  const give = [
    'Run sheets or dispatch records for a single corridor',
    'M-Pesa settlement lines for the same period',
    'Your fare table and route list',
    'Thirty minutes a week with the team'
  ];

  const get = [
    'A demand curve for your corridor, by hour and by stop',
    'Load factor per route and per vehicle',
    'Revenue per seat and a dead-kilometre report',
    'A written brief you can hand to your board'
  ];
</script>

<section id="pilot" class="border-b border-border">
  <div class="mx-auto max-w-7xl px-5 py-20 md:px-8 md:py-28">
    <div class="grid gap-12 lg:grid-cols-[0.9fr_1.1fr] lg:gap-16">
      <div>
        <p class="font-mono text-[10px] uppercase tracking-[0.24em] text-cobalt">
          Pilot 01 / Eastlands corridor
        </p>
        <h2
          class="mt-5 font-display text-[clamp(1.9rem,3.6vw,3rem)] font-semibold leading-[1.05] tracking-[-0.03em]"
        >
          We are validating demand before we build the whole platform.
        </h2>
        <p class="mt-5 text-[17px] leading-relaxed text-muted-foreground">
          The pilot is a straight exchange. You bring six weeks of real operating data, we return a
          corridor intelligence brief your management can act on. We onboard a small first cohort
          so every operator works directly with the team building the product.
        </p>
        <div class="mt-8 flex flex-wrap items-center gap-3">
          <a
            href="#access"
            class="inline-flex h-11 items-center rounded-sm bg-pulse px-5 font-mono text-[11px] font-medium uppercase tracking-[0.16em] text-accent-foreground transition hover:bg-pulse/85"
          >
            Apply for the pilot
          </a>
          <span class="font-mono text-[10px] uppercase tracking-[0.16em] text-muted-foreground">
            Applications open
          </span>
        </div>
      </div>

      <div class="grid gap-6 sm:grid-cols-2">
        <div class="rounded-md border border-border bg-card/50 p-6">
          <p class="font-mono text-[10px] uppercase tracking-[0.2em] text-muted-foreground">
            You bring
          </p>
          <ul class="mt-5 space-y-3">
            {#each give as item (item)}
              <li class="flex gap-2.5 text-[13px] leading-relaxed text-foreground/85">
                <span class="mt-[7px] h-1 w-1 shrink-0 rounded-full bg-muted-foreground"></span>
                {item}
              </li>
            {/each}
          </ul>
        </div>
        <div class="rounded-md border border-pulse/25 bg-card/70 p-6">
          <p class="font-mono text-[10px] uppercase tracking-[0.2em] text-pulse">You get back</p>
          <ul class="mt-5 space-y-3">
            {#each get as item (item)}
              <li class="flex gap-2.5 text-[13px] leading-relaxed text-foreground/85">
                <span class="mt-[7px] h-1 w-1 shrink-0 rounded-full bg-pulse"></span>
                {item}
              </li>
            {/each}
          </ul>
        </div>
      </div>
    </div>
  </div>
</section>
