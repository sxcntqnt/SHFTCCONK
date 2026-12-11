<script lang="ts">
  import type { Snippet } from 'svelte';

  let {
    label,
    required = false,
    error,
    class: className = '',
    children
  }: {
    label: string;
    required?: boolean;
    error?: string;
    class?: string;
    children: Snippet;
  } = $props();
</script>

<!-- svelte-ignore a11y_label_has_associated_control -->
<label class="block {className}">
  <span class="mb-2 block font-mono text-[10px] uppercase tracking-[0.16em] text-muted-foreground">
    {label}
    {#if required}<span class="ml-1 text-pulse">*</span>{/if}
  </span>
  {@render children()}
  {#if error}
    <span class="mt-1.5 block font-mono text-[10px] tracking-[0.08em] text-destructive" role="alert">
      {error}
    </span>
  {/if}
</label>
