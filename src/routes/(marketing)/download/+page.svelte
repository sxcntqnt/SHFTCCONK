<svelte:head>
	<title>Download Matatu Pulse | Real-Time Matatu Tracking</title>

	<meta
		name="description"
		content="Download Matatu Pulse and experience live matatu tracking, intelligent route planning, arrival predictions, and smarter commuting across Nairobi."
	/>

	<meta
		name="keywords"
		content="matatu,nairobi,transport,kenya,live tracking,transit,commute,ETA,routes"
	/>

	<meta property="og:title" content="Download Matatu Pulse" />

	<meta
		property="og:description"
		content="Real-time public transport intelligence for Nairobi."
	/>

	<meta property="og:type" content="website" />

	<meta
		property="og:image"
		content="https://sxcntcnqunts.org/og-download.jpg"
	/>

	<meta
		property="theme-color"
		content="#050505"
	/>

	<meta
		name="color-scheme"
		content="dark"
	/>

	<link
		rel="canonical"
		href="https://sxcntcnqunts.org/download"
	/>
</svelte:head>

<script lang="ts">
	import "$lib/styles/motion.css";
	import "$lib/styles/card.css";

	import BackgroundEffects from "./ui/BackgroundEffects.svelte";
	import ScrollProgress from "./ui/ScrollProgress.svelte";

	import Hero from "./ui/Hero.svelte";
	import TrustStats from "./ui/TrustStats.svelte";
	import FeatureGrid from "./ui/FeatureGrid.svelte";
	import ScreenshotCarousel from "./ui/ScreenshotCarousel.svelte";
	import PlatformGrid from "./ui/PlatformGrid.svelte";
	import FAQ from "./ui/FAQ.svelte";
	import CTA from "./ui/CTA.svelte";
</script>

<!-- Tokens and page colors live on this wrapper, never on html or body, so
     visiting this page cannot recolor any other page. -->
<div class="download-root">
	<ScrollProgress />

	<BackgroundEffects />

	<main class="download-page">
		<Hero />

		<TrustStats />

		<FeatureGrid />

		<ScreenshotCarousel />

		<PlatformGrid />

		<FAQ />

		<CTA />
	</main>
</div>

<style>
	/* Design tokens, Urban Precision */
	.download-root {
		--ink: #050505;
		--ink-2: #0a0a0a;

		--orange: #f26522;
		--orange-light: #ff8b42;
		--orange-dark: #c94d14;

		--text-1: #ffffff;
		--text-2: #a3a3ab;
		--text-3: #6b6b72;

		--surface: rgba(255, 255, 255, 0.045);
		--surface-2: rgba(255, 255, 255, 0.025);
		--border: rgba(255, 255, 255, 0.08);
		--border-hover: rgba(242, 101, 34, 0.4);

		background: var(--ink);
		color: var(--text-1);
		overflow-x: clip;
	}

	.download-root :global(::selection) {
		background: rgba(242, 101, 34, 0.35);
		color: white;
	}

	.download-page {
		position: relative;
		isolation: isolate;
		min-height: 100vh;
		color: var(--text-1);
		overflow: hidden;
		text-rendering: optimizeLegibility;
		-webkit-font-smoothing: antialiased;
		-moz-osx-font-smoothing: grayscale;
	}

	/* Every section sits above the background */
	.download-page :global(section) {
		position: relative;
		z-index: 2;
	}

	/* Vertical rhythm */
	.download-page :global(section + section) {
		margin-top: clamp(3rem, 5vw, 6rem);
	}

	/* Container utility */
	.download-page :global(.container) {
		width: min(1280px, calc(100% - 3rem));
		margin-inline: auto;
	}

	.download-page :global(img:not(.fill-image)) {
		display: block;
		max-width: 100%;
		height: auto;
	}

	.download-page :global(a) {
		-webkit-tap-highlight-color: transparent;
	}

	/* Focus. The ring follows each element's own corners. */
	.download-page :global(:focus-visible) {
		outline: 2px solid var(--orange);
		outline-offset: 4px;
	}
</style>
