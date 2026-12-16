/**
 * Scroll enter for anything below the fold. Pair with src/lib/styles/motion.css.
 *
 * Elements already on screen are left alone, so nothing flashes. Elements that
 * scroll into view together enter 100ms apart. One shared observer serves every
 * element, so a row of cards staggers as a group.
 */
let io: IntersectionObserver | undefined

function observer(): IntersectionObserver {
  io ??= new IntersectionObserver(
    (entries) => {
      let n = 0
      for (const entry of entries) {
        if (!entry.isIntersecting) continue
        const el = entry.target as HTMLElement
        el.style.setProperty("--delay", `${n++ * 100}ms`)
        el.classList.add("mp-in")
        io?.unobserve(el)
      }
    },
    { rootMargin: "0px 0px -8% 0px" },
  )
  return io
}

export function reveal(node: HTMLElement) {
  if (typeof IntersectionObserver === "undefined") return {}
  if (node.getBoundingClientRect().top <= window.innerHeight * 0.95) return {}
  node.classList.add("mp-pre")
  observer().observe(node)
  return {
    destroy() {
      io?.unobserve(node)
    },
  }
}
