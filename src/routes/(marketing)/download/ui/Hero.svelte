<script lang="ts">
    import HeroBackground from "./HeroBackground.svelte";
    import PhoneMockup from "./PhoneMockup.svelte";
    import DownloadButtons from "./DownloadButtons.svelte";
</script>

<!-- Class names are prefixed: DaisyUI ships .hero and .badge, which would
     otherwise restyle this section. -->
<section class="dl-hero">
    <HeroBackground />

    <div class="container">
        <div class="content">
            <div class="status-badge mp-rise" style="--i:0">
                <span class="dot"></span>
                Available Now
            </div>

            <h1 class="mp-rise" style="--i:1">
                Move Through Nairobi
                <span>Without Guesswork.</span>
            </h1>

            <p class="mp-rise" style="--i:2">
                Real-time matatu tracking,
                accurate arrival predictions,
                smarter routes,
                and fewer minutes waiting at the stage.
            </p>

            <div class="mp-rise" style="--i:3">
                <DownloadButtons align="start" />
            </div>

            <div class="desktop-links mp-rise" style="--i:4">
                <a href="https://app.sxcntcnqunts.org">
                    Web App
                </a>

                <a href="/downloads/windows.zip">
                    Windows
                </a>

                <a href="/downloads/macos.dmg">
                    macOS
                </a>

                <a href="/downloads/linux.tar.gz">
                    Linux
                </a>
            </div>
        </div>

        <div class="mp-rise" style="--i:2">
            <PhoneMockup />
        </div>
    </div>
</section>

<style>
.dl-hero{
    --ease:cubic-bezier(.22,1,.36,1);
    position:relative;
    overflow:hidden;
    min-height:100vh;
    display:flex;
    align-items:center;
    background:var(--ink);
    padding:9rem 2rem 6rem;
}

.container{
    width:min(1300px,100%);
    margin:auto;
    display:grid;
    grid-template-columns:1fr 32.5rem;
    gap:5rem;
    align-items:center;
    position:relative;
    z-index:5;
}

.content{
    max-width:40.6rem;
}

.status-badge{
    display:inline-flex;
    align-items:center;
    gap:.6rem;
    padding:.65rem 1rem;
    border-radius:999px;
    background:rgba(242,101,34,.12);
    border:1px solid rgba(242,101,34,.18);
    color:var(--orange);
    font-weight:600;
    margin-bottom:2rem;
}

.dot{
    width:.5rem;
    height:.5rem;
    border-radius:50%;
    background:var(--orange);
}

h1{
    font-size:clamp(3.6rem,7vw,6rem);
    line-height:.95;
    letter-spacing:-.05em;
    font-weight:800;
    font-optical-sizing:auto;
    color:white;
    margin-bottom:1.75rem;
}

h1 span{
    color:var(--orange);
}

p{
    font-size:1.2rem;
    line-height:1.8;
    color:var(--text-2);
    max-width:35rem;
    margin-bottom:3rem;
}

.desktop-links{
    display:flex;
    flex-wrap:wrap;
    gap:1rem;
    margin-top:2rem;
}

.desktop-links a{
    text-decoration:none;
    color:var(--text-2);
    padding:.65rem 1rem;
    border-radius:999px;
    background:rgba(255,255,255,.04);
    border:1px solid rgba(255,255,255,.08);
    transition-property:color,border-color,background-color,scale;
    transition-duration:150ms,150ms,150ms,120ms;
    transition-timing-function:ease-out;
}

.desktop-links a:hover{
    color:white;
    border-color:var(--orange);
    background:rgba(242,101,34,.10);
}

/* Pressed buttons scale to 0.96. It stays under reduced motion: it is feedback, not travel. */
.desktop-links a:active{
    scale:.96;
}

/* An ambient status pulse, only for visitors who have not asked for less motion */
@media (prefers-reduced-motion:no-preference){
    .dot{
        animation:pulse 2s ease-in-out infinite;
    }

    .desktop-links a{
        transition-property:color,border-color,background-color,scale,translate;
        transition-duration:150ms,150ms,150ms,120ms,200ms;
        transition-timing-function:ease-out,ease-out,ease-out,ease-out,var(--ease);
    }

    .desktop-links a:hover{
        translate:0 -2px;
    }
}

@keyframes pulse{
    0%,100%{
        transform:scale(1);
        opacity:1;
    }
    50%{
        transform:scale(1.5);
        opacity:.4;
    }
}

@media(max-width:1024px){
    .container{
        grid-template-columns:1fr;
        text-align:center;
    }

    .content{
        margin:auto;
    }

    .desktop-links{
        justify-content:center;
    }
}
</style>
