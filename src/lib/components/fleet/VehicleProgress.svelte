<!-- src/lib/components/fleet/VehicleProgress.svelte -->
<!--
  Side-profile nganya matatu (truck-chassis bus, blunt upright nose, tall
  windows). The front faces left and the fill travels in from the rear. One spring drives everything: the soft edge of a sweep mask slides
  across a blurred gradient fill and a glowing copy of the outline.

  Reward: when progress climbs to 100% during the session, the bus does a
  U-turn (180° about its vertical axis) with a small hop and a haptic tap.
  Mounting already at 100% plays nothing.
-->
<script lang="ts">
  import { Spring, Tween } from "svelte/motion"
  import { MediaQuery } from "svelte/reactivity"
  import { fly } from "svelte/transition"
  import { cubicOut, backOut } from "svelte/easing"

  let { progress }: { progress: number } = $props()

  // Highest threshold first. `find` returns the first row the value reaches.
  const STAGES = [
    { min: 100, label: "Ready for dispatch" },
    { min: 70, label: "Meets at front" },
    { min: 40, label: "Body loaded" },
    { min: 1, label: "Rear loaded" },
    { min: 0, label: "Not started" },
  ]
  const stageFor = (pct: number) => STAGES.find((s) => pct >= s.min)!.label

  // Mask edge position (SVG units). The soft edge starts past the rear bumper
  // and ends one feather width past the front bumper.
  const EDGE_EMPTY = 366
  const EDGE_FULL = -24

  const reduced = new MediaQuery("prefers-reduced-motion: reduce")

  // Critically damped, so bounce is 0 and the fill never overshoots. Settles in about 0.6s.
  const fill = new Spring(0, { stiffness: 0.034, damping: 0.37, precision: 0.001 })

  const target = $derived(Math.min(1, Math.max(0, progress)))

  $effect(() => {
    fill.set(target, { instant: reduced.current })
  })

  const edge = $derived(EDGE_EMPTY + (EDGE_FULL - EDGE_EMPTY) * fill.current)
  const pct = $derived(Math.round(Math.min(1, Math.max(0, fill.current)) * 100))
  const label = $derived(stageFor(pct))

  // U-turn reward. 0 = facing front (left), 180 = turned around.
  const turn = new Tween(0, { duration: 900, easing: backOut })

  // `armed` flips once we've seen progress below 100, so mounting at 100 never
  // celebrates. `turned` stops the reward from re-firing while we stay at 100.
  let armed = false
  let turned = false

  $effect(() => {
    if (target < 1) armed = true

    // Wait for the fill sweep to finish before turning.
    const done = target >= 1 && pct === 100

    if (done && armed && !turned) {
      turned = true
      turn.set(180, { duration: reduced.current ? 0 : 900 })
      if (!reduced.current) navigator.vibrate?.(30)
    } else if (!done && turned) {
      // Dropped back below 100: swing home quickly.
      turned = false
      turn.set(0, { duration: reduced.current ? 0 : 350 })
    }
  })

  // Little hop that peaks mid-turn. Clamped so backOut's overshoot past 180°
  // doesn't push the bus below its baseline.
  const lift = $derived(-Math.max(0, Math.sin((turn.current * Math.PI) / 180)) * 6)

  // Side profile, front on the left. Wheel centres are (118, 118) and (268, 118).
  const BODY =
    "M40 118 L40 104 Q40 98 46 96 L46 66 L52 62 L62 22 Q62 18 67 18 L338 20 Q352 20 352 34 " +
    "L352 114 L299 114 A31 31 0 0 0 237 114 L149 114 A31 31 0 0 0 87 114 L52 114 L52 118 Z"
</script>

<div
  class="vp"
  role="progressbar"
  aria-label="Profile completion"
  aria-valuemin="0"
  aria-valuemax="100"
  aria-valuenow={Math.round(target * 100)}
  aria-valuetext={stageFor(Math.round(target * 100))}
>
  <svg
    viewBox="12 4 372 152"
    aria-hidden="true"
    style="transform: translateY({lift}px) perspective(700px) rotateY({turn.current}deg)"
  >
    <defs>
      <!-- Outline shared by the dim layer and the lit layer. -->
      <g id="vp-lines">
        <path d={BODY} />
        <g opacity="0.55">
          <path d="M60 28 L112 28 L112 62 L55 62 Z" />
          <rect x="122" y="24" width="36" height="88" rx="3" />
          <rect x="127" y="29" width="26" height="33" rx="2" />
          <rect x="168" y="28" width="36" height="38" rx="3" />
          <rect x="212" y="28" width="36" height="38" rx="3" />
          <rect x="256" y="28" width="36" height="38" rx="3" />
          <rect x="300" y="28" width="40" height="38" rx="3" />
        </g>
        <path d="M164 76 H352" stroke-dasharray="3 5" opacity="0.5" />
        <rect x="64" y="12" width="40" height="5" rx="2" />
        <rect x="35" y="34" width="8" height="24" rx="3" />
        <rect x="42" y="84" width="5" height="10" rx="2" />
        <rect x="346" y="86" width="6" height="16" rx="2" />
        <circle cx="118" cy="118" r="24" />
        <circle cx="118" cy="118" r="15" />
        <circle cx="118" cy="118" r="5" />
        <circle cx="268" cy="118" r="24" />
        <circle cx="268" cy="118" r="15" />
        <circle cx="268" cy="118" r="5" />
      </g>

      <!-- Rear is denser than the front. -->
      <linearGradient id="vp-fill" x1="1" y1="0" x2="0" y2="0">
        <stop offset="0" style="stop-color: var(--accent); stop-opacity: 0.6" />
        <stop offset="1" style="stop-color: var(--accent); stop-opacity: 0.22" />
      </linearGradient>

      <!-- The mask rect is 600 wide, so 0.1 is a 60 unit feather. -->
      <linearGradient id="vp-feather" x1="0" y1="0" x2="1" y2="0">
        <stop offset="0" stop-color="#fff" stop-opacity="0" />
        <stop offset="0.1" stop-color="#fff" stop-opacity="1" />
      </linearGradient>

      <linearGradient id="vp-beam" x1="1" y1="0" x2="0" y2="0">
        <stop offset="0" style="stop-color: var(--accent); stop-opacity: 0.5" />
        <stop offset="1" style="stop-color: var(--accent); stop-opacity: 0" />
      </linearGradient>

      <filter id="vp-soft" x="-10%" y="-40%" width="120%" height="180%">
        <feGaussianBlur stdDeviation="6" />
      </filter>

      <filter id="vp-glow" x="-5%" y="-20%" width="110%" height="140%">
        <feGaussianBlur stdDeviation="2.5" result="b" />
        <feMerge>
          <feMergeNode in="b" />
          <feMergeNode in="SourceGraphic" />
        </feMerge>
      </filter>

      <mask id="vp-sweep" maskUnits="userSpaceOnUse" x="0" y="0" width="400" height="160">
        <rect width="600" height="160" fill="url(#vp-feather)" style="transform: translateX({edge}px)" />
      </mask>
    </defs>

    <use href="#vp-lines" class="dim" />

    <g mask="url(#vp-sweep)">
      <path d={BODY} fill="url(#vp-fill)" filter="url(#vp-soft)" />
      <use href="#vp-lines" class="lit" filter="url(#vp-glow)" />
    </g>

    <!-- Headlight beam, only at 100%. -->
    <path d="M42 85 L14 74 L14 104 L42 94 Z" fill="url(#vp-beam)" class="beam" class:on={pct === 100} />
  </svg>

  <div class="readout">
    <span class="pct">{pct}<small>%</small></span>
    {#key label}
      <span class="stage" in:fly={{ y: reduced.current ? 0 : 4, duration: 300, easing: cubicOut }}>{label}</span>
    {/key}
  </div>
</div>

<style>
  .vp {
    --accent: var(--vehicle-accent, #ffa800);
    width: 100%;
    max-width: 340px;
    margin-inline: auto;
  }
  svg {
    display: block;
    width: 100%;
    height: auto;
    overflow: visible;
    transform-origin: 50% 60%;
    will-change: transform;
  }
  .dim,
  .lit {
    fill: none;
    stroke-width: 2;
    stroke-linejoin: round;
    stroke-linecap: round;
  }
  .dim {
    stroke: rgba(255, 255, 255, 0.2);
  }
  .lit {
    stroke: var(--accent);
  }
  .beam {
    opacity: 0;
    transition: opacity 300ms ease-out;
  }
  .beam.on {
    opacity: 1;
  }
  .readout {
    display: flex;
    align-items: baseline;
    justify-content: space-between;
    padding: 0 4px;
    margin-top: 4px;
  }
  .pct {
    font-family: var(--font-display, "Syne", sans-serif);
    font-size: 1.1rem;
    font-weight: 800;
    letter-spacing: -0.03em;
    color: var(--text-1, #f3f4f6);
    font-variant-numeric: tabular-nums;
  }
  .pct small {
    font-size: 0.65em;
    margin-left: 1px;
    color: var(--text-3, #8b909e);
  }
  .stage {
    font-size: 0.66rem;
    font-weight: 700;
    letter-spacing: 0.09em;
    text-transform: uppercase;
    color: var(--accent);
  }
</style>
