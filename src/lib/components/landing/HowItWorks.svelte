<script lang="ts">
  const steps = [
    {
      number: '01',
      title: 'Connect',
      copy: 'Share the run sheets, dispatch records and M-Pesa settlement lines you already keep. No new hardware, no crew training.'
    },
    {
      number: '02',
      title: 'Model',
      copy: 'We map every run to a corridor and turn it into a demand curve: boardings by hour, load factor by stop, revenue per seat.'
    },
    {
      number: '03',
      title: 'Act',
      copy: 'A weekly pulse brief plus a live dashboard. Move vehicles, fix dispatch, price the peak, and defend the decision with numbers.'
    }
  ];
</script>

<section class="border-b border-border">
  <div class="mx-auto max-w-7xl px-5 py-20 md:px-8 md:py-28">
    <div class="max-w-2xl">
      <p class="font-mono text-[10px] uppercase tracking-[0.24em] text-cobalt">
        How the pilot runs
      </p>
      <h2
        class="mt-5 font-display text-[clamp(1.9rem,3.6vw,3rem)] font-semibold leading-[1.05] tracking-[-0.03em]"
      >
        Six weeks from run sheets to a corridor read.
      </h2>
    </div>

    <div class="mt-14 grid gap-10 md:grid-cols-3 md:gap-8">
      {#each steps as step (step.number)}
        <div class="relative border-t border-border pt-6">
          <span class="absolute -top-[5px] left-0 h-[9px] w-[9px] rounded-full bg-pulse"></span>
          <p class="font-mono text-[10px] uppercase tracking-[0.2em] text-muted-foreground">
            step {step.number}
          </p>
          <h3 class="mt-3 font-display text-xl font-semibold tracking-tight">{step.title}</h3>
          <p class="mt-3 text-sm leading-relaxed text-muted-foreground">{step.copy}</p>
        </div>
      {/each}
    </div>
  </div>
</section>
