---
title: "From GPS Pings to Decisions: Inside the Matatu Pulse Analytics Dashboard"
slug: "analytics-dashboard"
audience: "operators"
topic: "fleet-intelligence"
status: "published"
publishedAt: "2026-03-29T00:00:00Z"
seoTitle: "Matatu Analytics Dashboard, Explained"
description: "The Matatu Pulse Analytics Dashboard turns GPS data from tracked vehicles into congestion trends, route scores and fleet performance figures for SACCO operators."
category: "Product"
author: "Matatu Pulse Team"
---

<p>
  Commuters use Matatu Pulse to see where a matatu is and when it will arrive.
  SACCO managers, fleet supervisors and route coordinators need to know how the
  whole network is doing. The Analytics Dashboard answers that question.
</p>

<h2>Why operators need it</h2>

<p>
  Operators know their vehicles, routes and drivers from years on the same
  corridors. That knowledge is hard to add up or compare across weeks. Our GPS
  data from partner SACCOs shows long idle time at terminuses, empty return legs
  where passengers are waiting, and on-time variance that follows the hour and
  day of the week.
</p>

<p>
  The dashboard collects the GPS stream from every tracked vehicle and turns it
  into metrics and trends.
</p>

<h2>What the dashboard shows</h2>

<p>Four headline figures give a fleet manager a status reading:</p>

<ul>
  <li>Active vehicle count is the number of tracked vehicles now in motion.</li>
  <li>On-time rate compares the network with its own history for this time of day.</li>
  <li>Congestion index is the weighted average of the Bayesian posterior congestion scores for the hex zones your routes cross.</li>
  <li>Route IQ is one score for how close your active routes are to their best operating conditions.</li>
</ul>

<p>
  Below these is a congestion trend line. It uses the same Beta-Binomial model as
  the public Heatmap, plotted over time instead of over a map. You can see
  whether congestion is building, peaking or clearing, and judge what the next
  hour may look like.
</p>

<h2>Route scores for SACCO managers</h2>

<p>
  Each tracked route has its own Route IQ score, updated every trip cycle. A
  score below 0.70 for three or more cycles in a row is a warning. The route may
  have too few vehicles for current demand, a bottleneck that slows journeys or
  repeated deviations at staging points.
</p>

<p>
  A SACCO running route 100 to Kiambu Road, route 106 to Banana and route 107 to
  Ruaka can see all three side by side, each against its own baseline. The
  manager can then decide where to add vehicles, what to investigate and when to
  dispatch.
</p>

<h2>Empty return legs and idle time</h2>

<p>
  Load pattern overlays map passenger demand against vehicle positions through
  the day. They can show a vehicle returning nearly empty while passengers
  gather at stages on that same corridor. The fix to try is a change in staging
  or dispatch timing.
</p>

<p>
  The dashboard also separates two kinds of stop. In one, a vehicle is boarding
  passengers. In the other, it is waiting to reach the number it needs before
  leaving. The dashboard flags this waiting time by stage and hour. Operators can
  lower the departure threshold, reassign the vehicle or agree with other
  operators on the corridor to stagger departures.
</p>

<h2>Built for the current operating day</h2>

<p>
  The dashboard reports by trip cycle rather than by day, and puts live status
  ahead of history. A SACCO manager who opens it at 6:30am on a Monday can see
  which routes are under pressure and where to look first.
</p>
