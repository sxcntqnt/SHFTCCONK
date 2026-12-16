<script lang="ts">
    import { reveal } from "$lib/actions/reveal";
    import GlowCard from "./GlowCard.svelte";

    type Stat = {
        value: number;
        suffix: string;
        label: string;
        description: string;
    };

    /* Real values are rendered straight away. Counting up from zero meant the
       server HTML said "0/7" and "0%" until JavaScript ran. */
    const stats: Stat[] = [
        {
            value: 24,
            suffix: "/7",
            label: "Tracking",
            description: "Real-time monitoring"
        },
        {
            value: 100,
            suffix: "%",
            label: "Built for Nairobi",
            description: "Designed around matatus"
        },
        {
            value: 4,
            suffix: "",
            label: "Platforms",
            description: "Mobile • Web • Desktop"
        },
        {
            value: 1,
            suffix: "",
            label: "Mission",
            description: "Smarter commuting"
        }
    ];
</script>

<!-- Named trust-stats, not stats: DaisyUI's .stats is display:inline-grid and
     shrank this row to its content. -->
<section class="trust-stats">
    <div class="stats-grid mp-dim">
        {#each stats as stat}
            <div class="cell" use:reveal>
                <GlowCard padding="2.5rem">
                    <h3>
                        <span class="number">{stat.value}</span>
                        <span class="suffix">{stat.suffix}</span>
                    </h3>

                    <h4>
                        {stat.label}
                    </h4>

                    <p>
                        {stat.description}
                    </p>
                </GlowCard>
            </div>
        {/each}
    </div>
</section>

<style>
.trust-stats{
    position:relative;
    padding:6rem 2rem;
}

.stats-grid{
    width:min(1200px,100%);
    margin:auto;
    display:grid;
    grid-template-columns:repeat(4,1fr);
    gap:1.75rem;
}

.cell{
    min-width:0;
}

h3{
    margin:0;
    display:flex;
    align-items:flex-start;
    gap:.2rem;
}

.number{
    font-size:3rem;
    font-weight:800;
    color:white;
    line-height:1;
    letter-spacing:-.04em;
    font-optical-sizing:auto;
    font-variant-numeric:tabular-nums;
}

.suffix{
    color:var(--orange);
    font-size:1.25rem;
    font-weight:700;
    margin-top:.4rem;
}

h4{
    margin:1rem 0 .4rem;
    font-size:1.1rem;
    color:white;
}

p{
    margin:0;
    color:var(--text-2);
    line-height:1.6;
}

@media(max-width:1000px){
    .stats-grid{
        grid-template-columns:repeat(2,1fr);
    }
}

@media(max-width:640px){
    .stats-grid{
        grid-template-columns:1fr;
    }

    .number{
        font-size:2.5rem;
    }
}
</style>
