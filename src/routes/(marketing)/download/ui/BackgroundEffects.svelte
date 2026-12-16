<!--
  Page backdrop. Static on purpose: soft glows, a faint grid and a vignette.
  Nothing here animates, so it costs a phone one paint and no frames.
-->
<div class="background" aria-hidden="true">
    <div class="mesh mesh1"></div>
    <div class="mesh mesh2"></div>
    <div class="mesh mesh3"></div>

    <div class="road-grid"></div>

    <div class="vignette"></div>
</div>

<style>
.background{
    position:fixed;
    inset:0;
    overflow:hidden;
    pointer-events:none;
    z-index:-2;
    background:#050505;
}

/* Glows are radial gradients, so there is no blur filter to render */
.mesh{
    position:absolute;
    border-radius:50%;
}

.mesh1{
    width:1100px;
    height:1100px;
    left:-420px;
    top:-380px;
    background:radial-gradient(circle closest-side, rgba(242,101,34,.26), transparent);
}

.mesh2{
    width:900px;
    height:900px;
    right:-330px;
    top:calc(35% - 220px);
    background:radial-gradient(circle closest-side, rgba(255,139,66,.2), transparent);
}

.mesh3{
    width:1000px;
    height:1000px;
    bottom:-480px;
    left:calc(35% - 150px);
    background:radial-gradient(circle closest-side, rgba(201,77,20,.24), transparent);
}

.road-grid{
    position:absolute;
    inset:0;
    opacity:.04;
    background-image:
        linear-gradient(rgba(255,255,255,.1) 1px, transparent 1px),
        linear-gradient(90deg, rgba(255,255,255,.1) 1px, transparent 1px);
    background-size:72px 72px;
}

.vignette{
    position:absolute;
    inset:0;
    background:
        radial-gradient(circle,
        transparent 45%,
        rgba(0,0,0,.65));
}
</style>
