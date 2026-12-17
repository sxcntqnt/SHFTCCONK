// What a rider without a pass may see. Run this on the server and send only its result.
export type TrackedMatatu = {
  route: string
  sacco: string
  etaMinutes: number
  pricePerSeat: number
}

export type RouteTeaser = {
  route: string
  sacco: string
  pricePerSeat: number
  dueSoon: boolean // any vehicle within the window; never how close or how many
}

const WINDOW_MINUTES = 30

export function toRouteTeasers(vehicles: TrackedMatatu[]): RouteTeaser[] {
  const routes = new Map<string, RouteTeaser>()
  for (const v of vehicles) {
    const key = `${v.route}|${v.sacco}`
    const seen = routes.get(key)
    // Fields are copied by name so a new vehicle field cannot leak by default.
    routes.set(key, {
      route: v.route,
      sacco: v.sacco,
      pricePerSeat: Math.min(v.pricePerSeat, seen?.pricePerSeat ?? Infinity),
      dueSoon: (seen?.dueSoon ?? false) || v.etaMinutes <= WINDOW_MINUTES,
    })
  }
  // Sorted by route number, because arrival order would reveal who is closest.
  return [...routes.values()].sort((a, b) =>
    a.route.localeCompare(b.route, undefined, { numeric: true }),
  )
}
