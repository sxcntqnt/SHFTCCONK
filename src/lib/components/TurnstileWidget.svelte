<script lang="ts" module>
  interface TurnstileApi {
    render(container: HTMLElement, options: Record<string, unknown>): string;
    reset(widgetId: string): void;
    remove(widgetId: string): void;
  }

  const api = () => (window as unknown as { turnstile?: TurnstileApi }).turnstile;

  let scriptPromise: Promise<void> | undefined;

  // One script tag per page load, shared by every widget and every client-side navigation.
  function loadScript(): Promise<void> {
    scriptPromise ??= new Promise((resolve, reject) => {
      if (api()) return resolve();
      const script = document.createElement('script');
      script.src = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit';
      script.async = true;
      script.onload = () => resolve();
      script.onerror = () => {
        scriptPromise = undefined; // allow a retry on the next mount
        reject(new Error('Failed to load Turnstile script'));
      };
      document.head.append(script);
    });
    return scriptPromise;
  }

  const envSiteKey: string | undefined = import.meta.env.PUBLIC_TURNSTILE_SITE_KEY
    ? String(import.meta.env.PUBLIC_TURNSTILE_SITE_KEY)
    : undefined;
</script>

<script lang="ts">
  import { onMount } from 'svelte';

  // All optional, so `<TurnstileWidget />` keeps working exactly as before.
  let {
    siteKey = envSiteKey,
    token = $bindable(''),
    theme = 'auto',
    size = 'normal'
  }: {
    siteKey?: string;
    token?: string;
    theme?: 'light' | 'dark' | 'auto';
    size?: 'normal' | 'compact' | 'flexible';
  } = $props();

  let container: HTMLDivElement;
  let widgetId: string | undefined;
  let missingKey = $state(false); // set after mount so SSR output matches hydration

  /** Tokens are single use: call this after any submit that reached the server and didn't succeed. */
  export function reset() {
    token = '';
    if (widgetId) api()?.reset(widgetId);
  }

  onMount(() => {
    if (!siteKey) {
      console.error('Turnstile site key missing!');
      missingKey = true;
      return;
    }

    let cancelled = false;

    loadScript()
      .then(() => {
        const turnstile = api();
        if (cancelled || !turnstile) return;
        // Rendered inside a <form>, Turnstile adds its own hidden `cf-turnstile-response` input.
        widgetId = turnstile.render(container, {
          sitekey: siteKey,
          theme,
          size,
          callback: (t: string) => (token = t),
          'expired-callback': () => (token = ''),
          'error-callback': () => (token = '')
        });
      })
      .catch((err) => console.error(err));

    return () => {
      cancelled = true;
      if (widgetId) api()?.remove(widgetId);
    };
  });
</script>

<div bind:this={container}></div>
{#if missingKey}
  <p class="text-sm text-destructive">Turnstile not initialized: site key missing.</p>
{/if}
