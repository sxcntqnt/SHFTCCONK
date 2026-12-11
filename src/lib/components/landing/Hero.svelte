<script lang="ts">
  import { ArrowRight } from '@lucide/svelte';

  let { email = $bindable('') }: { email?: string } = $props();

  const heroImage =
    'https://media.base44.com/images/public/6b1b0092f3320215fd89228b/fc50b7115679ebbc6006d1197561839c_generated_00651539.jpg';

  const routes = [
    { id: '58', name: 'Buruburu', load: 86, trend: '+12%' },
    { id: '46', name: 'Kawangware', load: 72, trend: '+4%' },
    { id: '111', name: 'Ngong', load: 64, trend: '-3%' },
    { id: '23', name: 'Kibera', load: 51, trend: '+8%' }
  ];

  function handleSubmit(e: SubmitEvent) {
    e.preventDefault();
    document.getElementById('access')?.scrollIntoView({ behavior: 'smooth' });
  }
</script>

<section class="relative overflow-hidden border-b border-border">
  <div class="pointer-events-none absolute inset-0">
    <img
      src={heroImage}
      alt="Long exposure aerial view of traffic light trails flowing through a city interchange at dusk"
      class="h-full w-full object-cover opacity-45"
      fetchpriority="high"
    />
    <div class="absolute inset-0 bg-gradient-to-b from-background/70 via-background/85 to-background"></div>
    <div class="data-grid absolute inset-0 opacity-40"></div>
  </div>

  <div
    class="relative mx-auto grid max-w-7xl gap-14 px-5 pb-20 pt-16 md:px-8 md:pb-28 md:pt-24 lg:grid-cols-[1.05fr_0.95fr] lg:items-center"
  >
    <div>
      <div class="flex flex-wrap items-center gap-x-3 gap-y-2">
        <p class="font-mono text-[10px] uppercase tracking-[0.24em] text-pulse">
          Nairobi / route intelligence / pilot 01
        </p>
        <span class="font-mono text-[10px] tracking-[0.18em] text-muted-foreground/70">
          [LAT -1.2921, LON 36.8219]
        </span>
      </div>

      <h1
        class="mt-7 font-display text-[clamp(2.5rem,5.2vw,4.35rem)] font-semibold leading-[0.96] tracking-[-0.035em]"
      >
        Every matatu.
        <br />
        Every route.
        <br />
        <span class="text-muted-foreground">One pulse</span> you can read.
      </h1>

      <p class="mt-7 max-w-xl text-[17px] leading-relaxed text-muted-foreground md:text-lg">
        Matatu Pulse turns the runs your SACCO already makes into route demand, fleet utilisation
        and revenue intelligence. Know which corridors pay, where capacity leaks, and what to add
        next. One fleet. One corridor. A live read in six weeks.
      </p>

      <form onsubmit={handleSubmit} class="mt-9 flex flex-col gap-3 sm:flex-row">
        <input
          type="email"
          required
          bind:value={email}
          placeholder="you@sacco.co.ke"
          aria-label="Work email"
          class="h-12 w-full rounded-sm border border-border bg-card/80 px-4 font-mono text-sm text-foreground placeholder:text-muted-foreground/70 focus:border-cobalt focus:outline-none focus:ring-2 focus:ring-cobalt/30 sm:max-w-xs"
        />
        <button
          type="submit"
          class="group inline-flex h-12 items-center justify-center gap-2 rounded-sm bg-pulse px-6 font-mono text-[11px] font-medium uppercase tracking-[0.16em] text-accent-foreground transition hover:bg-pulse/85"
        >
          Request early access
          <ArrowRight class="h-4 w-4 transition-transform group-hover:translate-x-0.5" />
        </button>
      </form>

      <p class="mt-4 font-mono text-[10px] uppercase tracking-[0.16em] text-muted-foreground">
        Pilot onboarding open / no hardware / no app for your crew
      </p>
    </div>

    <div class="relative">
      <div class="absolute -inset-6 rounded-lg bg-cobalt/10 blur-3xl"></div>
      <div
        class="relative rounded-md border border-border bg-card/85 p-5 shadow-[0_40px_120px_-60px_rgba(0,0,0,1)] backdrop-blur-md"
      >
        <div class="flex items-start justify-between border-b border-border pb-4">
          <div>
            <p class="font-mono text-[10px] uppercase tracking-[0.2em] text-muted-foreground">
              Corridor load / today
            </p>
            <p class="mt-1.5 font-display text-lg font-semibold tracking-tight">Eastlands to CBD</p>
          </div>
          <span class="flex items-center gap-2 font-mono text-[10px] uppercase tracking-[0.16em] text-pulse">
            <span class="h-1.5 w-1.5 animate-pulse rounded-full bg-pulse"></span>
            live
          </span>
        </div>

        <svg viewBox="0 0 320 64" class="mt-5 h-16 w-full" fill="none" preserveAspectRatio="none">
          <path
            d="M0 52 L28 46 L56 49 L84 36 L112 40 L140 28 L168 32 L196 20 L224 24 L252 13 L280 17 L320 6"
            class="stroke-pulse"
            stroke-width="1.5"
            stroke-linecap="round"
          />
          <path
            d="M0 58 L28 55 L56 57 L84 50 L112 52 L140 45 L168 47 L196 40 L224 42 L252 36 L280 38 L320 31"
            class="stroke-cobalt"
            stroke-width="1.2"
            stroke-dasharray="3 4"
            opacity="0.85"
          />
        </svg>

        <div class="mt-2 space-y-1">
          {#each routes as route (route.id)}
            <div class="py-2">
              <div class="flex items-center justify-between gap-3">
                <span class="flex items-baseline gap-2">
                  <span class="font-mono text-[10px] uppercase tracking-[0.14em] text-muted-foreground">
                    R{route.id}
                  </span>
                  <span class="text-sm text-foreground">{route.name}</span>
                </span>
                <span
                  class="font-mono text-[11px] {route.trend.startsWith('+')
                    ? 'text-pulse'
                    : 'text-muted-foreground'}"
                >
                  {route.trend}
                </span>
              </div>
              <div class="mt-1.5 h-1 w-full overflow-hidden rounded-full bg-border">
                <div class="h-full bg-cobalt" style="width: {route.load}%"></div>
              </div>
            </div>
          {/each}
        </div>

        <p
          class="mt-4 border-t border-border pt-3 font-mono text-[9px] uppercase tracking-[0.16em] text-muted-foreground/70"
        >
          Sample corridor view / illustrative only
        </p>
      </div>
    </div>
  </div>
</section>
