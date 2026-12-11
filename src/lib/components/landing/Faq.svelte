<script lang="ts">
  const items = [
    {
      q: 'What data do you need from us?',
      a: 'The records you already keep: run sheets or dispatch records, M-Pesa settlement lines, your fare table and route list. If it lives in a notebook, a spreadsheet or a WhatsApp group, we will work with it.'
    },
    {
      q: 'Do we have to install trackers?',
      a: 'No. The pilot runs entirely on your operational records, so there is nothing to fit on a vehicle and nothing new for your crew to learn.'
    },
    {
      q: 'Is our data shared with other SACCOs?',
      a: 'No. Your records are used only to model your own corridor. Any cross-operator comparison we publish is aggregated and never attributable to a single SACCO.'
    },
    {
      q: 'Is this a ride-hailing app for passengers?',
      a: 'No. Matatu Pulse is a business intelligence tool for operators. There is no passenger app, no booking flow and no commission on your fares.'
    },
    {
      q: 'How long before we see something useful?',
      a: 'Six weeks from the first data handover to a corridor read, with a weekly pulse brief in between so you can see progress.'
    },
    {
      q: 'What happens after the pilot?',
      a: 'You keep the brief and the corridor baseline. If the read is useful, we agree terms for ongoing access. If it is not, you tell us why and that shapes what we build next.'
    }
  ];
</script>

<section id="faq" class="border-b border-border">
  <div class="mx-auto max-w-7xl px-5 py-20 md:px-8 md:py-28">
    <div class="grid gap-12 lg:grid-cols-[0.6fr_1.4fr] lg:gap-16">
      <div>
        <p class="font-mono text-[10px] uppercase tracking-[0.24em] text-cobalt">FAQ</p>
        <h2
          class="mt-5 font-display text-[clamp(1.9rem,3.4vw,2.6rem)] font-semibold leading-[1.05] tracking-[-0.03em]"
        >
          Questions operators ask us first.
        </h2>
      </div>
      <div class="divide-y divide-border border-t border-border">
        {#each items as item (item.q)}
          <details class="group py-5">
            <summary
              class="flex cursor-pointer list-none items-start justify-between gap-6 text-left [&::-webkit-details-marker]:hidden"
            >
              <span class="font-display text-base font-medium tracking-tight text-foreground">
                {item.q}
              </span>
              <span
                class="mt-1 font-mono text-lg leading-none text-muted-foreground transition group-open:rotate-45"
              >
                +
              </span>
            </summary>
            <p class="mt-3 max-w-2xl text-sm leading-relaxed text-muted-foreground">{item.a}</p>
          </details>
        {/each}
      </div>
    </div>
  </div>
</section>
