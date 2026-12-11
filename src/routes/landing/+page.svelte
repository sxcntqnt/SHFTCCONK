<script lang="ts">
  import type { ActionData } from './$types';
  import SiteHeader from '$lib/components/landing/SiteHeader.svelte';
  import Hero from '$lib/components/landing/Hero.svelte';
  import MetricsStrip from '$lib/components/landing/MetricsStrip.svelte';
  import ColdStart from '$lib/components/landing/ColdStart.svelte';
  import PlatformGrid from '$lib/components/landing/PlatformGrid.svelte';
  import HowItWorks from '$lib/components/landing/HowItWorks.svelte';
  import Audience from '$lib/components/landing/Audience.svelte';
  import Pilot from '$lib/components/landing/Pilot.svelte';
  import SignupSection from '$lib/components/landing/SignupSection.svelte';
  import Faq from '$lib/components/landing/Faq.svelte';
  import SiteFooter from '$lib/components/landing/SiteFooter.svelte';

    let { form }: { form: ActionData } = $props();
    let email = $state('');
</script>

<svelte:head>
  <title>Matatu Pulse | Fleet and route intelligence for SACCOs</title>
  <meta
    name="description"
    content="Matatu Pulse gives SACCOs fleet and route analytics built from the vehicles they already run. One fleet, one corridor, a live demand curve in six weeks. Request early access to the pilot."
  />
  <meta property="og:title" content="Matatu Pulse | Fleet and route intelligence for SACCOs" />
  <meta
    property="og:description"
    content="Route demand, fleet utilisation and revenue intelligence for matatu SACCOs. Pilot onboarding is open."
  />
  <link rel="preconnect" href="https://fonts.googleapis.com" />
  <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin="anonymous" />
  <link
    rel="stylesheet"
    href="https://fonts.googleapis.com/css2?family=Inter+Tight:wght@500;600&family=Inter:wght@400;500&family=JetBrains+Mono:wght@400;500&display=swap"
  />
</svelte:head>

<div id="top" class="landing min-h-screen">
  <SiteHeader />
  <main>
    <Hero bind:email />
    <MetricsStrip />
    <ColdStart />
    <PlatformGrid />
    <HowItWorks />
    <Audience />
    <Pilot />
    <SignupSection bind:email {form} />
    <Faq />
  </main>
  <SiteFooter />
</div>
