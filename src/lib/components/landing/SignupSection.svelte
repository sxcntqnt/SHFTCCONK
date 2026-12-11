<script lang="ts">
  import { enhance } from '$app/forms';
  import type { SubmitFunction } from '@sveltejs/kit';
  import { ArrowRight, Check } from '@lucide/svelte';
  import Field from './Field.svelte';
  import TurnstileWidget from '../TurnstileWidget.svelte';
  import { FLEET_SIZES, ROLES } from '../../security/interest.schema';
  import type { InterestFormState } from '../../security/interest.schema';

  let { email = $bindable(''), form = null }: { email?: string; form?: InterestFormState | null } = $props()

  const perks = ['No cost to apply', 'No hardware to install', 'Your data stays yours'];

  const inputClass =
    'h-11 w-full rounded-sm border border-border bg-card/60 px-3.5 text-sm text-foreground placeholder:text-muted-foreground/60 focus:border-cobalt focus:outline-none focus:ring-2 focus:ring-cobalt/25 aria-[invalid=true]:border-destructive';

  let saving = $state(false);
  let turnstileToken = $state('');
  let turnstile: ReturnType<typeof TurnstileWidget> | undefined = $state();

  // `form` is a union of the action's return shapes; narrow once here.
  const errors = $derived(form && 'errors' in form ? form.errors : undefined);
  const message = $derived(form && 'message' in form ? form.message : undefined);
  const done = $derived(form && 'success' in form ? form : undefined);

  // `email` is bound to the hero input, so keep what the user typed on failure.
  const onSubmit: SubmitFunction = () => {
    saving = true;
    return async ({ update }) => {
      await update({ reset: false });
      // The token is spent once the server has seen it, so a retry needs a fresh challenge.
      if (!done) turnstile?.reset();
      saving = false;
    };
  };
</script>

<section id="access" class="border-b border-border bg-card/30">
  <div class="mx-auto max-w-7xl px-5 py-20 md:px-8 md:py-28">
    <div class="grid gap-12 lg:grid-cols-[0.85fr_1.15fr] lg:gap-16">
      <div>
        <p class="font-mono text-[10px] uppercase tracking-[0.24em] text-pulse">Early access</p>
        <h2
          class="mt-5 font-display text-[clamp(2rem,3.8vw,3.2rem)] font-semibold leading-[1.03] tracking-[-0.03em]"
        >
          Get on the pilot list.
        </h2>
        <p class="mt-5 max-w-md text-[17px] leading-relaxed text-muted-foreground">
          Tell us the corridor you run and we will show you what your own fleet data looks like as a
          demand curve. Every application gets a reply from the team.
        </p>
        <ul class="mt-8 space-y-3">
          {#each perks as item (item)}
            <li class="flex items-center gap-2.5 text-sm text-foreground/85">
              <Check class="h-4 w-4 text-pulse" />
              {item}
            </li>
          {/each}
        </ul>
      </div>

      <div class="rounded-md border border-border bg-background/70 p-6 md:p-8">
        {#if done}
          <div class="flex min-h-[22rem] flex-col items-start justify-center" aria-live="polite">
            <span
              class="flex h-11 w-11 items-center justify-center rounded-full border border-pulse/40 bg-pulse/10"
            >
              <Check class="h-5 w-5 text-pulse" />
            </span>
            <h3 class="mt-6 font-display text-2xl font-semibold tracking-tight">
              You are on the list.
            </h3>
            <p class="mt-3 max-w-sm text-sm leading-relaxed text-muted-foreground">
              Thanks{done.name ? `, ${done.name}` : ''}. We will contact you at
              <span class="font-mono text-foreground">{email}</span> about the pilot cohort.
            </p>
          </div>
        {:else}
          <form method="POST" use:enhance={onSubmit} class="grid gap-5 sm:grid-cols-2">
            <!-- Honeypot: hidden from people and assistive tech, bots fill it in. -->
            <div class="absolute -left-[9999px]" aria-hidden="true">
              <label>Website <input name="website" tabindex="-1" autocomplete="off" /></label>
            </div>

            <Field label="Full name" required error={errors?.full_name?.[0]}>
              <input
                name="full_name"
                required
                maxlength={120}
                autocomplete="name"
                placeholder="Wanjiku Kamau"
                aria-invalid={!!errors?.full_name}
                class={inputClass}
              />
            </Field>
            <Field label="SACCO or organisation" required error={errors?.sacco_name?.[0]}>
              <input
                name="sacco_name"
                required
                maxlength={160}
                autocomplete="organization"
                placeholder="Embakasi Travellers"
                aria-invalid={!!errors?.sacco_name}
                class={inputClass}
              />
            </Field>
            <Field label="Work email" required class="sm:col-span-2" error={errors?.email?.[0]}>
              <input
                name="email"
                type="email"
                required
                maxlength={200}
                autocomplete="email"
                bind:value={email}
                placeholder="you@sacco.co.ke"
                aria-invalid={!!errors?.email}
                class={inputClass}
              />
            </Field>
            <Field label="Fleet size" error={errors?.fleet_size?.[0]}>
              <select name="fleet_size" class={inputClass}>
                <option value="">Select</option>
                {#each FLEET_SIZES as size (size)}
                  <option value={size}>{size}</option>
                {/each}
              </select>
            </Field>
            <Field label="Your role" error={errors?.role?.[0]}>
              <select name="role" class={inputClass}>
                <option value="">Select</option>
                {#each ROLES as role (role)}
                  <option value={role}>{role}</option>
                {/each}
              </select>
            </Field>
            <Field label="Corridor you run" class="sm:col-span-2" error={errors?.corridor?.[0]}>
              <input
                name="corridor"
                maxlength={160}
                placeholder="e.g. Buruburu to CBD, Route 58"
                aria-invalid={!!errors?.corridor}
                class={inputClass}
              />
            </Field>
            <div class="sm:col-span-2">
              <TurnstileWidget
                bind:this={turnstile}
                bind:token={turnstileToken}
                theme="dark"
                size="flexible"
              />
            </div>
            <div class="sm:col-span-2">
              <button
                type="submit"
                disabled={saving || !turnstileToken}
                class="group inline-flex h-12 w-full items-center justify-center gap-2 rounded-sm bg-pulse px-6 font-mono text-[11px] font-medium uppercase tracking-[0.16em] text-accent-foreground transition hover:bg-pulse/85 disabled:cursor-not-allowed disabled:opacity-60"
              >
                {saving ? 'Sending' : 'Request early access'}
                {#if !saving}
                  <ArrowRight class="h-4 w-4 transition-transform group-hover:translate-x-0.5" />
                {/if}
              </button>
              {#if message}
                <p
                  class="mt-3 text-center font-mono text-[10px] uppercase tracking-[0.12em] text-destructive"
                  role="alert"
                >
                  {message}
                </p>
              {/if}
              <p
                class="mt-3 text-center font-mono text-[9px] uppercase tracking-[0.14em] text-muted-foreground"
              >
                Used only to contact you about the pilot
              </p>
            </div>
          </form>
        {/if}
      </div>
    </div>
  </div>
</section>
