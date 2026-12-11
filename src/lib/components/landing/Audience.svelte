<script lang="ts">
  const groups = [
    {
      title: 'SACCO leadership',
      copy: 'Chairmen, treasurers and operations managers who answer to a board and a lender.',
      points: [
        'Board-ready corridor performance reports',
        'Settlement and revenue reconciliation',
        'Evidence for route licence applications'
      ]
    },
    {
      title: 'Fleet owners and investors',
      copy: "Owners running vehicles on someone else's route, tracking yield per unit.",
      points: [
        'Yield per vehicle, per shift',
        'Utilisation and downtime tracking',
        'Expansion decisions backed by data'
      ]
    },
    {
      title: 'Counties and planners',
      copy: 'Transport and planning teams who need demand evidence before touching a corridor.',
      points: [
        'Corridor demand baselines',
        'Peak and off-peak profiles',
        'Aggregate, non-attributable reporting'
      ]
    }
  ];
</script>

<section class="border-b border-border bg-card/20">
  <div class="mx-auto max-w-7xl px-5 py-20 md:px-8 md:py-28">
    <div class="max-w-2xl">
      <p class="font-mono text-[10px] uppercase tracking-[0.24em] text-cobalt">Who it is for</p>
      <h2
        class="mt-5 font-display text-[clamp(1.9rem,3.6vw,3rem)] font-semibold leading-[1.05] tracking-[-0.03em]"
      >
        Built for the people who run the corridor.
      </h2>
    </div>

    <div
      class="mt-12 grid gap-px overflow-hidden rounded-md border border-border bg-border md:grid-cols-3"
    >
      {#each groups as group (group.title)}
        <div class="bg-background p-7">
          <h3 class="font-display text-lg font-semibold tracking-tight">{group.title}</h3>
          <p class="mt-3 text-sm leading-relaxed text-muted-foreground">{group.copy}</p>
          <ul class="mt-6 space-y-2.5">
            {#each group.points as point (point)}
              <li class="flex gap-2.5 text-[13px] text-foreground/85">
                <span class="mt-[7px] h-1 w-1 shrink-0 rounded-full bg-pulse"></span>
                {point}
              </li>
            {/each}
          </ul>
        </div>
      {/each}
    </div>
  </div>
</section>
