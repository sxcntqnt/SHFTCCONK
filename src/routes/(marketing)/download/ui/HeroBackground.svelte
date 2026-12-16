<div class="background">

    <div class="glow glow-left"></div>

    <div class="glow glow-right"></div>

    <div class="spotlight"></div>

    <div class="grid"></div>

    <div class="noise"></div>

    <div class="vignette"></div>

</div>

<style>

.background{

    position:absolute;

    inset:0;

    overflow:hidden;

    pointer-events:none;

    z-index:0;

}

/* ------------------------ */
/* Orange ambient lighting */
/* ------------------------ */

.glow{
    position:absolute;
    border-radius:50%;
}

.glow-left{
    width:1000px;
    height:1000px;
    background:radial-gradient(circle closest-side, rgba(242,101,34,.3), transparent);
    left:-350px;
    top:-300px;
}

.glow-right{
    width:800px;
    height:800px;
    background:radial-gradient(circle closest-side, rgba(242,101,34,.18), transparent);
    right:-300px;
    bottom:-300px;
}

/* ------------------------ */
/* Hero spotlight */
/* ------------------------ */

.spotlight{

    position:absolute;

    inset:0;

    background:

        radial-gradient(

            ellipse at center top,

            rgba(255,255,255,.045),

            transparent 60%

        );

}

/* ------------------------ */
/* Transit grid */
/* ------------------------ */

.grid{

    position:absolute;

    inset:0;

    opacity:.06;

    background-image:

        linear-gradient(

            rgba(255,255,255,.12) 1px,

            transparent 1px

        ),

        linear-gradient(

            90deg,

            rgba(255,255,255,.12) 1px,

            transparent 1px

        );

    background-size:

        60px 60px;

    mask-image:

        radial-gradient(circle at center,

        black,

        transparent 95%);

}

/* ------------------------ */
/* Premium texture */
/* ------------------------ */

.noise{

    position:absolute;

    inset:0;

    opacity:.025;

    background-image:

        radial-gradient(circle at 20% 30%, white 1px, transparent 1px),

        radial-gradient(circle at 70% 60%, white 1px, transparent 1px),

        radial-gradient(circle at 40% 80%, white 1px, transparent 1px),

        radial-gradient(circle at 85% 25%, white 1px, transparent 1px);

    background-size:

        180px 180px;

}

/* ------------------------ */
/* Edge fade */
/* ------------------------ */

.vignette{

    position:absolute;

    inset:0;

    background:

        radial-gradient(

            circle,

            transparent 45%,

            rgba(0,0,0,.55)

        );

}

/* ------------------------ */
/* Animations */
/* ------------------------ */

/* ------------------------ */
/* Responsive */
/* ------------------------ */

@media (max-width:900px){

.glow-left{

width:760px;
height:760px;

}

.glow-right{

width:600px;
height:600px;

}

.grid{

background-size:40px 40px;

}

}

</style>
