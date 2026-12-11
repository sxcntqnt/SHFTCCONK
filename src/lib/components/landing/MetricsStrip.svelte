<script lang="ts">
  const metrics = [
    { value: '01', label: 'corridor', copy: 'Modelled deep, not a city that has not signed up.' },
    { value: '6 wks', label: 'to first read', copy: 'Run sheets in, demand curve out.' },
    { value: '0', label: 'hardware', copy: 'No trackers to fit. No app for your crew.' },
    { value: '1 SACCO', label: 'is enough', copy: 'Your own fleet creates the baseline on day one.' }
  ];
</script>

<section class="border-b border-border bg-card/40">
  <div class="mx-auto grid max-w-7xl gap-px px-5 py-10 sm:grid-cols-2 md:px-8 lg:grid-cols-4">
    {#each metrics as metric (metric.label)}
      <div class="border-l border-border pl-5">
        <p class="font-display text-2xl font-semibold tracking-tight text-foreground">
          {metric.value}
          <span class="ml-2 font-mono text-[10px] uppercase tracking-[0.16em] text-pulse">
            {metric.label}
          </span>
        </p>
        <p class="mt-2 max-w-[16rem] text-[13px] leading-relaxed text-muted-foreground">
          {metric.copy}
        </p>
      </div>
    {/each}
  </div>
</section>
