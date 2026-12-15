
<script lang="ts">
  import { onMount } from "svelte"
  import posthog from "posthog-js"

  let { data, form } = $props()

  let formElement: HTMLFormElement

  let message = $derived(
    form?.message ?? "Signing out..."
  )

  onMount(() => {
    if (form?.message) return

    posthog.capture("user_signed_out")
    posthog.reset()

    formElement?.requestSubmit()
  })
</script>

<div class="flex min-h-[50vh] items-center justify-center">
  <div class="text-center">
    <h1 class="text-2xl font-bold">
      {message}
    </h1>

    {#if form?.message}
      <button
        type="button"
        class="mt-4 rounded-lg px-4 py-2"
        onclick={() => formElement?.requestSubmit()}
      >
        Try again
      </button>
    {/if}
  </div>
</div>

<form
  bind:this={formElement}
  method="POST"
  action="?/default"
>
  <input
    type="hidden"
    name="csrf-token"
    value={data.csrfToken ?? ""}
  />
</form>

