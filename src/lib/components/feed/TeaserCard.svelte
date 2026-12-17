<script lang="ts">
  import type { RouteTeaser } from "./teaser"

  let { teaser, onUnlock }: { teaser: RouteTeaser; onUnlock: () => void } = $props()
</script>

<article class="teaser-card">
  <span class="route">Route {teaser.route}</span>
  <h2 class="sacco">{teaser.sacco}</h2>

  <p class="wait">
    {teaser.dueSoon ? "Running on this route" : "No matatu due soon"}
  </p>

  <p class="fare"><strong>KES {teaser.pricePerSeat}</strong> per seat</p>

  <button type="button" onclick={onUnlock}>
    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor"
      stroke-width="2.5" aria-hidden="true">
      <rect x="4" y="11" width="16" height="10" rx="2" /><path d="M8 11V7a4 4 0 018 0v4" />
    </svg>
    See arrival time · KES 20
  </button>
</article>

<style>
  .teaser-card {
    display: flex;
    flex-direction: column;
    padding: 22px;
    background: var(--surface);
    border: 1px solid var(--rim);
    border-radius: 20px;
  }
  .route {
    align-self: flex-start;
    padding: 3px 9px;
    border-radius: 100px;
    border: 1px solid rgba(242, 101, 34, 0.2);
    background: rgba(242, 101, 34, 0.1);
    color: var(--orange);
    font-size: 0.62rem;
    font-weight: 800;
    letter-spacing: 0.12em;
    text-transform: uppercase;
  }
  .sacco {
    margin: 6px 0 16px;
    font-family: var(--font-display);
    font-size: 1.05rem;
    font-weight: 800;
    color: var(--text-1);
  }
  .wait {
    margin: 0 0 16px;
    padding: 16px;
    border-radius: 14px;
    background: rgba(255, 255, 255, 0.03);
    border: 1px solid rgba(255, 255, 255, 0.07);
    color: var(--text-2);
  }
  .fare {
    margin: 0 0 18px;
    font-size: 0.75rem;
    color: var(--text-3);
  }
  .fare strong {
    font-size: 0.9rem;
    color: var(--text-1);
  }
  button {
    display: flex;
    align-items: center;
    justify-content: center;
    gap: 8px;
    margin-top: auto;
    padding: 13px;
    border: 0;
    border-radius: 13px;
    background: var(--orange);
    color: #fff;
    font: 700 0.875rem var(--font-body);
    cursor: pointer;
    -webkit-tap-highlight-color: transparent;
  }
  button:active {
    background: #d95618;
  }
  @media (hover: hover) {
    button:hover {
      background: #d95618;
    }
  }
</style>
