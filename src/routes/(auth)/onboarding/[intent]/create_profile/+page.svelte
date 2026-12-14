<!-- src/routes/(auth)/onboarding/[intent]/create_profile/+page.svelte -->

<script lang="ts">
  import { applyAction, enhance } from "$app/forms"
  import type { SubmitFunction } from "@sveltejs/kit"
  import type { Organization } from "./+page.server"
  import { SaccoSearch } from "./saccoSearch"
  import VehicleProgress from "$lib/components/fleet/VehicleProgress.svelte"

  interface Profile {
    full_name?: string
    company_name?: string
    website?: string
    phone?: string
    starting_locations?: string
    destinations?: string
    highway_corridors?: string[]
    routes_to_track?: string[]
    preferred_vehicle_type?: string[]
    social_media_links?: string
    emergency_contacts?: string
    languages_spoken?: string[]
    time_zone?: string
    working_hours_start?: string
    working_hours_end?: string
  }

  interface FormResult {
    errorFields?: Record<string, string[]>
    errorMessage?: string
    fullName?: string
    companyName?: string
    website?: string
    phone?: string
    returnTo?: string
  }

  interface Props {
    data?: {
      user?: { email?: string }
      profile?: Profile | null
      organizations?: Organization[]
      linkedOrgIds?: string[]
      returnTo?: string | null
      csrfToken?: string
    }
    form?: FormResult
  }

  let { data, form }: Props = $props()
  let user = $derived(data?.user)
  let profile = $derived(data?.profile ?? null)
  let organizations = $derived(Array.isArray(data?.organizations) ? data.organizations : [])
  let linkedOrgIds = $derived(Array.isArray(data?.linkedOrgIds) ? data.linkedOrgIds : [])

  // ── Step state ──────────────────────────────────────────────────────
  let step = $state(1)
  const TOTAL_STEPS = 3

  // ── Form state ──────────────────────────────────────────────────────
  let loading = $state(false)

  let fullName = $state("")
  let phone = $state("")
  let companyName = $state("")
  let website = $state("")

  let startingLocations = $state("")
  let destinations = $state("")
  let highwayCorridors = $state<string[]>([])
  let routesToTrack = $state<string[]>([])
  let preferredVehicleType = $state<string[]>([])
  let socialMediaLinks = $state("")
  let emergencyContacts = $state("")
  let languagesSpoken = $state<string[]>([])
  let workingHoursStart = $state("")
  let workingHoursEnd = $state("")
  let timeZone = $state("Africa/Nairobi")

  $effect(() => {
    fullName = form?.fullName ?? profile?.full_name ?? ""
    phone = form?.phone ?? profile?.phone ?? ""
    companyName = form?.companyName ?? profile?.company_name ?? ""
    website = form?.website ?? profile?.website ?? ""

    startingLocations = profile?.starting_locations ?? ""
    destinations = profile?.destinations ?? ""
    highwayCorridors = profile?.highway_corridors ?? []
    routesToTrack = profile?.routes_to_track ?? []
    preferredVehicleType = profile?.preferred_vehicle_type ?? []
    socialMediaLinks = profile?.social_media_links ?? ""
    emergencyContacts = profile?.emergency_contacts ?? ""
    languagesSpoken = profile?.languages_spoken ?? []
    workingHoursStart = profile?.working_hours_start ?? ""
    workingHoursEnd = profile?.working_hours_end ?? ""
    timeZone = profile?.time_zone ?? "Africa/Nairobi"
  })

  // ── Organisation selector ───────────────────────────────────────────
  let selectedOrgs = $state<Set<string>>(new Set())
  let orgSearch = $state("")
  let orgSearchFocused = $state(false)

  $effect(() => {
    selectedOrgs = new Set(linkedOrgIds)
  })

  interface SearchableOrg {
    org: Organization
    sacco_company: string
  }

  let orgSearchEngine = $derived.by(() => {
    const items: SearchableOrg[] = organizations.map((org) => ({
      org,
      sacco_company: [org.name, org.county ?? "", org.type ?? ""]
        .filter(Boolean)
        .join(" "),
    }))

    return new SaccoSearch(items)
  })

  let filteredOrgs = $derived.by(() => {
    const q = orgSearch.trim()
    if (!q) return organizations

    const limit = Math.max(organizations.length, 50)
    return orgSearchEngine.search(q, 0.4, limit).map((hit) => hit.item.org)
  })

  let groupedOrgs = $derived.by<[string, Organization[]][]>(() => {
    const map = new Map<string, Organization[]>()
    const isSearching = Boolean(orgSearch.trim())

    for (const org of filteredOrgs) {
      const key = org.county ?? "Other"

      if (!map.has(key)) {
        map.set(key, [])
      }

      map.get(key)!.push(org)
    }

    const entries = [...map.entries()]
    // Keep SaccoSearch's relevance order during search; sort alphabetically by county when browsing
    return isSearching ? entries : entries.sort(([a], [b]) => a.localeCompare(b))
  })

  function toggleOrg(id: string) {
    const next = new Set(selectedOrgs)

    next.has(id) ? next.delete(id) : next.add(id)

    selectedOrgs = next
  }

  // ── Completion progress ─────────────────────────────────────────────
  let completion = $derived(
    [
      fullName.trim(),
      phone.trim(),
      companyName.trim(),
      startingLocations.trim() || destinations.trim(),
      preferredVehicleType.length,
      selectedOrgs.size,
    ].filter(Boolean).length / 6,
  )

  // ── Step validation ─────────────────────────────────────────────────
  let step1Errors = $state<string[]>([])

  function validateStep1(): boolean {
    const errors: string[] = []

    if (!fullName.trim()) errors.push("fullName")
    if (!phone.trim()) errors.push("phone")

    step1Errors = errors

    return errors.length === 0
  }

  // ── Step tracking ───────────────────────────────────────────────────
  const trackedSteps = new Set<number>()

  function trackStep(completed: number) {
    if (trackedSteps.has(completed)) return

    trackedSteps.add(completed)

    const body = new FormData()
    body.set("step", String(completed))
    body.set("completion", String(completion))

    fetch("?/trackStep", {
      method: "POST",
      body,
      headers: {
        "x-sveltekit-action": "true",
        "x-csrf-token": data?.csrfToken ?? "",
      },
      keepalive: true,
    }).catch(() => {})
  }

  // ── Step navigation ─────────────────────────────────────────────────
  function goNext() {
    if (step === 1 && !validateStep1()) return

    if (step < TOTAL_STEPS) {
      trackStep(step)
      step++
    }
  }

  function goBack() {
    if (step > 1) {
      step--
    }
  }

  // ── Field errors ────────────────────────────────────────────────────
  const fieldError = (name: string) =>
    step1Errors.includes(name) || Boolean(form?.errorFields?.[name]?.length)

  // ── Form submission ─────────────────────────────────────────────────
  const handleSubmit: SubmitFunction = () => {
    loading = true

    return async ({ update, result }) => {
      await update({ reset: false })
      await applyAction(result)
      loading = false
    }
  }

  // ── Step metadata ───────────────────────────────────────────────────
  const steps = [
    { label: "Basic Info" },
    { label: "Preferences" },
    { label: "Organisations" },
  ]
</script>

<svelte:head>
  <title>Create Profile — Matatu Pulse</title>
</svelte:head>

<div class="page">
  <div class="card">
    <!-- Header -->
    <div class="card-header">
      <VehicleProgress progress={completion} />

      <h1 class="title">Create your profile</h1>

      <p class="subtitle">
        Just a few details to get you started on Matatu Pulse.
      </p>
    </div>

    <!-- Step indicator -->
    <div class="stepper">
      {#each steps as s, i}
        {@const idx = i + 1}
        {@const done = step > idx}
        {@const active = step === idx}

        <div class="step-item">
          <div class="step-circle {done ? 'done' : active ? 'active' : ''}">
            {#if done}
              <svg
                width="10"
                height="10"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                stroke-width="3.5"
              >
                <polyline points="20 6 9 17 4 12" />
              </svg>
            {:else}
              {idx}
            {/if}
          </div>

          <span class="step-label {active ? 'active' : done ? 'done' : ''}">
            {s.label}
          </span>
        </div>

        {#if i < steps.length - 1}
          <div class="step-connector {step > idx ? 'filled' : ''}"></div>
        {/if}
      {/each}
    </div>

    <!-- Profile form -->
    <form method="POST" action="?/updateProfile" use:enhance={handleSubmit}>
      <input type="hidden" name="csrf-token" value={data?.csrfToken ?? ""} />

      <input type="hidden" name="returnTo" value={data?.returnTo ?? ""} />

      {#each [...selectedOrgs] as orgId}
        <input type="hidden" name="org_ids" value={orgId} />
      {/each}

      <div class="form-body">
        <!-- ── Step 1: Basic Information ─────────────────────────────── -->
        <div hidden={step !== 1}>
          <div class="step-heading">
            <span class="step-badge">Step 1</span>
            <h2 class="step-title">Basic information</h2>
            <p class="step-desc">Your name and contact details.</p>
          </div>

          <div class="field">
            <label class="field-label" for="fullName"> Full Name </label>

            <input
              id="fullName"
              name="fullName"
              type="text"
              placeholder="e.g. Amina Odhiambo"
              class="field-input {fieldError('fullName') ? 'err' : ''}"
              bind:value={fullName}
              maxlength="50"
            />

            {#if fieldError("fullName")}
              <span class="field-err">Full name is required</span>
            {/if}
          </div>

          <div class="field">
            <label class="field-label" for="phone"> Phone Number </label>

            <div class="phone-wrap {fieldError('phone') ? 'err' : ''}">
              <span class="phone-prefix">+254</span>

              <input
                id="phone"
                name="phone"
                type="tel"
                placeholder="712 345 678"
                class="phone-input"
                bind:value={phone}
                maxlength="15"
              />
            </div>

            {#if fieldError("phone")}
              <span class="field-err"> A valid phone number is required </span>
            {/if}
          </div>

          <div class="field">
            <label class="field-label" for="companyName">
              Company Name
              <span class="optional">optional</span>
            </label>

            <input
              id="companyName"
              name="companyName"
              type="text"
              placeholder="e.g. Citi Hoppa SACCO"
              class="field-input"
              bind:value={companyName}
              maxlength="50"
            />
          </div>

          <div class="field">
            <label class="field-label" for="website">
              Website
              <span class="optional">optional</span>
            </label>

            <input
              id="website"
              name="website"
              type="url"
              placeholder="https://example.co.ke"
              class="field-input"
              bind:value={website}
              maxlength="100"
            />
          </div>
        </div>

        <!-- ── Step 2: Preferences ───────────────────────────────────── -->
        <div hidden={step !== 2}>
          <div class="step-heading">
            <span class="step-badge">Step 2</span>
            <h2 class="step-title">Routes &amp; preferences</h2>
            <p class="step-desc">
              Help us personalise your experience. All fields are optional.
            </p>
          </div>

          <div class="field">
            <label class="field-label" for="startingLocations">
              Starting Locations
              <span class="optional">optional</span>
            </label>

            <input
              id="startingLocations"
              name="startingLocations"
              type="text"
              placeholder="e.g. CBD, Westlands"
              class="field-input"
              bind:value={startingLocations}
              maxlength="200"
            />
          </div>

          <div class="field">
            <label class="field-label" for="destinations">
              Common Destinations
              <span class="optional">optional</span>
            </label>

            <input
              id="destinations"
              name="destinations"
              type="text"
              placeholder="e.g. Thika Road, Ngong Road"
              class="field-input"
              bind:value={destinations}
              maxlength="200"
            />
          </div>

          <div class="field">
            <label class="field-label" for="preferredVehicleType">
              Preferred Vehicle Type
              <span class="optional">optional</span>
            </label>

            <select
              id="preferredVehicleType"
              name="preferredVehicleType"
              class="field-input"
              multiple
              bind:value={preferredVehicleType}
            >
              <option value="Bus">Bus</option>
              <option value="Minibus">Minibus</option>
              <option value="Van">Van</option>
              <option value="Taxi">Taxi</option>
              <option value="Matatu">Matatu</option>
            </select>
          </div>

          <div class="field">
            <label class="field-label" for="languagesSpoken">
              Languages Spoken
              <span class="optional">optional</span>
            </label>

            <select
              id="languagesSpoken"
              name="languagesSpoken"
              class="field-input"
              multiple
              bind:value={languagesSpoken}
            >
              <option value="English">English</option>
              <option value="Swahili">Swahili</option>
              <option value="Luo">Luo</option>
              <option value="Kikuyu">Kikuyu</option>
              <option value="Kalenjin">Kalenjin</option>
              <option value="Somali">Somali</option>
            </select>
          </div>

          <div class="field">
            <label class="field-label" for="socialMediaLinks">
              Social Media
              <span class="optional">optional</span>
            </label>

            <input
              id="socialMediaLinks"
              name="socialMediaLinks"
              type="url"
              placeholder="https://linkedin.com/in/amina-odhiambo"
              class="field-input"
              bind:value={socialMediaLinks}
              maxlength="200"
            />
          </div>

          <div class="field">
            <label class="field-label" for="emergencyContacts">
              Emergency Contacts
              <span class="optional">optional</span>
            </label>

            <input
              id="emergencyContacts"
              name="emergencyContacts"
              type="text"
              placeholder="e.g. 0712 345 678, 0722 987 654"
              class="field-input"
              bind:value={emergencyContacts}
              maxlength="150"
            />
          </div>

          <div class="field">
            <label class="field-label" for="workingHoursStart">
              Preferred Working Hours
              <span class="optional">optional</span>
            </label>

            <div class="time-range">
              <input
                type="time"
                id="workingHoursStart"
                name="workingHoursStart"
                class="field-input time-input"
                bind:value={workingHoursStart}
              />

              <span class="time-separator">to</span>

              <input
                type="time"
                id="workingHoursEnd"
                name="workingHoursEnd"
                class="field-input time-input"
                bind:value={workingHoursEnd}
              />
            </div>
          </div>

          <div class="field">
            <label class="field-label" for="timeZone">
              Time Zone
              <span class="optional">optional</span>
            </label>

            <select
              id="timeZone"
              name="timeZone"
              class="field-input"
              bind:value={timeZone}
            >
              <option value="Africa/Nairobi">
                East Africa Time (EAT) — Nairobi
              </option>
              <option value="Africa/Mombasa">
                East Africa Time (EAT) — Mombasa
              </option>
            </select>
          </div>
        </div>

        <!-- ── Step 3: Organisations ──────────────────────────────────── -->
        <div hidden={step !== 3}>
          <div class="step-heading">
            <span class="step-badge">Step 3</span>
            <h2 class="step-title">Organisations</h2>
            <p class="step-desc">
              Link yourself to one or more transport organisations.
            </p>
          </div>

          {#if organizations.length === 0}
            <div class="org-empty">No organisations found.</div>
          {:else}
            <div
              class="org-search-wrap"
              class:focused={orgSearchFocused}
              class:has-value={Boolean(orgSearch)}
            >
              <span class="org-search-icon" aria-hidden="true">
                <svg
                  width="15"
                  height="15"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  stroke-width="2.2"
                  stroke-linecap="round"
                  stroke-linejoin="round"
                >
                  <circle cx="11" cy="11" r="8" />
                  <path d="m21 21-4.3-4.3" />
                </svg>
              </span>

              <input
                type="search"
                placeholder="Search by name, county, or type…"
                class="org-search"
                aria-label="Search organisations by name, county, or type"
                bind:value={orgSearch}
                onfocus={() => (orgSearchFocused = true)}
                onblur={() => (orgSearchFocused = false)}
              />

              {#if orgSearch}
                <button
                  type="button"
                  class="org-clear"
                  onclick={() => (orgSearch = "")}
                  aria-label="Clear organisation search"
                >
                  <svg
                    width="12"
                    height="12"
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    stroke-width="2.5"
                    stroke-linecap="round"
                    stroke-linejoin="round"
                  >
                    <path d="M18 6 6 18" />
                    <path d="m6 6 12 12" />
                  </svg>
                </button>
              {/if}
            </div>

            {#if orgSearch.trim()}
              <div class="org-match-count">
                {filteredOrgs.length}
                {filteredOrgs.length === 1 ? "match" : "matches"}
              </div>
            {/if}

            {#if selectedOrgs.size > 0}
              <div class="selected-pill">
                <span class="selected-dot"></span>

                {selectedOrgs.size}
                organisation{selectedOrgs.size !== 1 ? "s" : ""}
                selected

                <button
                  type="button"
                  class="clear-all"
                  onclick={() => (selectedOrgs = new Set())}
                >
                  Clear all
                </button>
              </div>
            {/if}

            <div class="org-list">
              {#each groupedOrgs as [county, orgs]}
                <div class="org-group">
                  <div class="org-group-label">{county}</div>

                  {#each orgs as org}
                    {@const checked = selectedOrgs.has(org.id)}

                    <button
                      type="button"
                      class="org-row {checked ? 'selected' : ''}"
                      onclick={() => toggleOrg(org.id)}
                    >
                      <div class="org-check {checked ? 'checked' : ''}">
                        {#if checked}
                          <svg
                            width="10"
                            height="10"
                            viewBox="0 0 24 24"
                            fill="none"
                            stroke="currentColor"
                            stroke-width="3"
                          >
                            <polyline points="20 6 9 17 4 12" />
                          </svg>
                        {/if}
                      </div>

                      <div class="org-info">
                        <div class="org-name">{org.name}</div>

                        {#if org.type}
                          <div class="org-type">{org.type}</div>
                        {/if}
                      </div>
                    </button>
                  {/each}
                </div>
              {/each}

              {#if filteredOrgs.length === 0}
                <div class="org-empty">
                  No results for "{orgSearch}"
                </div>
              {/if}
            </div>
          {/if}
        </div>

        <!-- ── Error banner ──────────────────────────────────────────── -->
        {#if form?.errorMessage}
          <div class="error-banner">
            <svg
              width="14"
              height="14"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              stroke-width="2"
            >
              <path
                d="M10.29 3.86L1.82 18a2 2 0 001.71 3h16.94a2 2 0 001.71-3L13.71 3.86a2 2 0 00-3.42 0z"
              />
              <line x1="12" y1="9" x2="12" y2="13" />
              <line x1="12" y1="17" x2="12.01" y2="17" />
            </svg>

            {form.errorMessage}
          </div>
        {/if}

        <!-- ── Navigation ────────────────────────────────────────────── -->
        <div class="nav-row">
          {#if step > 1}
            <button type="button" class="back-btn" onclick={goBack}>
              <svg
                width="14"
                height="14"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                stroke-width="2.5"
              >
                <polyline points="15 18 9 12 15 6" />
              </svg>

              Back
            </button>
          {:else}
            <div></div>
          {/if}

          {#if step < TOTAL_STEPS}
            <button type="button" class="next-btn" onclick={goNext}>
              Next

              <svg
                width="14"
                height="14"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                stroke-width="2.5"
              >
                <polyline points="9 18 15 12 9 6" />
              </svg>
            </button>
          {:else}
            <button type="submit" class="submit-btn" disabled={loading}>
              {#if loading}
                <span class="spinner" aria-hidden="true"></span>
                Saving…
              {:else}
                Finish

                <svg
                  width="14"
                  height="14"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  stroke-width="2.5"
                >
                  <polyline points="9 18 15 12 9 6" />
                </svg>
              {/if}
            </button>
          {/if}
        </div>
      </div>
    </form>

    <!-- Footer -->
    <div class="card-footer">
      Signed in as <strong>{user?.email}</strong> ·
      <a href="/app/sign_out">Sign out</a>
    </div>
  </div>
</div>
<style>
  .page {
    /* Matatu Pulse theme tokens */
    --ink: #09090f;
    --ink-2: #11121b;
    --rim: rgba(255, 255, 255, 0.09);

    --text-1: #f3f4f6;
    --text-2: #c5c8d0;
    --text-3: #8b909e;

    --teal: #00b09b;

    --font-body: "Inter", ui-sans-serif, system-ui, sans-serif;
    --font-display: "Syne", sans-serif;

    /* Layout */
    width: 100%;
    min-height: auto;
    box-sizing: border-box;

    display: flex;

    /* Parent onboarding layout owns the background */
    background: transparent;
    padding: 0;

    font-family: var(--font-body);
    flex-direction: column;
    align-items: center;
    gap: 20px;
  }
  .card {
    width: 100%;
    max-width: 480px;
    background: var(--ink-2);
    border: 1px solid var(--rim);
    border-radius: 20px;
    overflow: hidden;
    box-shadow: 0 24px 64px rgba(0, 0, 0, 0.4);
  }
  .card-header {
    padding: 32px 32px 24px;
    border-bottom: 1px solid var(--rim);
    text-align: center;
    background: linear-gradient(
      160deg,
      rgba(0, 176, 155, 0.07),
      transparent 60%
    );
    position: relative;
  }
  .card-header::before {
    content: "";
    position: absolute;
    top: 0;
    left: 24px;
    right: 24px;
    height: 1px;
    background: linear-gradient(
      90deg,
      transparent,
      rgba(0, 176, 155, 0.35),
      transparent
    );
  }
  .logo-mark {
    width: 42px;
    height: 42px;
    border-radius: 12px;
    background: linear-gradient(135deg, var(--teal), #005c52);
    display: flex;
    align-items: center;
    justify-content: center;
    margin: 0 auto 14px;
    box-shadow: 0 4px 14px rgba(0, 176, 155, 0.3);
  }
  .title {
    font-family: var(--font-display);
    font-size: 1.45rem;
    font-weight: 900;
    letter-spacing: -0.04em;
    color: var(--text-1);
    margin-bottom: 6px;
  }
  .subtitle {
    font-size: 0.82rem;
    color: var(--text-3);
    line-height: 1.5;
  }

  /* ── Stepper ── */
  .stepper {
    display: flex;
    align-items: center;
    padding: 20px 32px;
    border-bottom: 1px solid var(--rim);
    gap: 0;
  }
  .step-item {
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 5px;
    flex-shrink: 0;
  }
  .step-circle {
    width: 26px;
    height: 26px;
    border-radius: 50%;
    border: 1.5px solid rgba(255, 255, 255, 0.15);
    background: rgba(255, 255, 255, 0.04);
    display: flex;
    align-items: center;
    justify-content: center;
    font-size: 0.68rem;
    font-weight: 700;
    color: var(--text-3);
    transition: all 0.2s;
  }
  .step-circle.active {
    border-color: var(--teal);
    background: rgba(0, 176, 155, 0.12);
    color: var(--teal);
    box-shadow: 0 0 0 3px rgba(0, 176, 155, 0.12);
  }
  .step-circle.done {
    border-color: var(--teal);
    background: var(--teal);
    color: #fff;
  }
  .step-label {
    font-size: 0.58rem;
    font-weight: 600;
    letter-spacing: 0.06em;
    text-transform: uppercase;
    color: var(--text-3);
    opacity: 0.5;
    white-space: nowrap;
    transition: all 0.2s;
  }
  .step-label.active {
    color: var(--teal);
    opacity: 1;
  }
  .step-label.done {
    color: var(--text-2);
    opacity: 0.7;
  }
  .step-connector {
    flex: 1;
    height: 1px;
    background: rgba(255, 255, 255, 0.1);
    margin: 0 8px;
    margin-bottom: 16px; /* offset to align with circles, not labels */
    transition: background 0.3s;
  }
  .step-connector.filled {
    background: var(--teal);
    opacity: 0.4;
  }

  /* ── Step heading ── */
  .step-heading {
    margin-bottom: 4px;
  }
  .step-badge {
    display: inline-block;
    font-size: 0.58rem;
    font-weight: 700;
    letter-spacing: 0.1em;
    text-transform: uppercase;
    color: var(--teal);
    background: rgba(0, 176, 155, 0.1);
    border: 1px solid rgba(0, 176, 155, 0.2);
    border-radius: 100px;
    padding: 2px 8px;
    margin-bottom: 8px;
  }
  .step-title {
    font-family: var(--font-display);
    font-size: 1.05rem;
    font-weight: 800;
    letter-spacing: -0.03em;
    color: var(--text-1);
    margin-bottom: 4px;
  }
  .step-desc {
    font-size: 0.78rem;
    color: var(--text-3);
    line-height: 1.5;
    margin-bottom: 4px;
  }

  /* ── Form ── */
  .form-body {
    padding: 24px 32px;
    display: flex;
    flex-direction: column;
    gap: 18px;
  }
  .field {
    display: flex;
    flex-direction: column;
    gap: 7px;
  }
  .field-label {
    font-size: 0.66rem;
    font-weight: 700;
    letter-spacing: 0.09em;
    text-transform: uppercase;
    color: var(--text-3);
    display: flex;
    align-items: center;
    gap: 7px;
  }
  .optional {
    font-size: 0.58rem;
    font-weight: 600;
    text-transform: uppercase;
    letter-spacing: 0.06em;
    color: var(--text-3);
    opacity: 0.5;
    padding: 1px 5px;
    border: 1px solid rgba(255, 255, 255, 0.1);
    border-radius: 4px;
  }
  .field-input {
    width: 100%;
    padding: 10px 13px;
    background: rgba(255, 255, 255, 0.04);
    border: 1px solid rgba(255, 255, 255, 0.1);
    border-radius: 10px;
    font-family: var(--font-body);
    font-size: 0.88rem;
    color: var(--text-1);
    transition:
      border-color 0.15s,
      background 0.15s;
    box-sizing: border-box;
  }
  .field-input::placeholder {
    color: var(--text-3);
    opacity: 0.6;
  }
  .field-input:focus {
    outline: none;
    border-color: rgba(0, 176, 155, 0.45);
    background: rgba(255, 255, 255, 0.06);
    box-shadow: 0 0 0 3px rgba(0, 176, 155, 0.08);
  }
  .field-input.err {
    border-color: rgba(248, 113, 113, 0.5);
  }
  .field-err {
    font-size: 0.66rem;
    color: #f87171;
  }
  .phone-wrap {
    display: flex;
    align-items: stretch;
    border: 1px solid rgba(255, 255, 255, 0.1);
    border-radius: 10px;
    overflow: hidden;
    background: rgba(255, 255, 255, 0.04);
    transition:
      border-color 0.15s,
      box-shadow 0.15s;
  }
  .phone-wrap:focus-within {
    border-color: rgba(0, 176, 155, 0.45);
    box-shadow: 0 0 0 3px rgba(0, 176, 155, 0.08);
  }
  .phone-wrap.err {
    border-color: rgba(248, 113, 113, 0.5);
  }
  .phone-prefix {
    padding: 10px 12px;
    font-size: 0.85rem;
    font-weight: 700;
    color: var(--teal);
    background: rgba(0, 176, 155, 0.08);
    border-right: 1px solid rgba(255, 255, 255, 0.08);
    display: flex;
    align-items: center;
    flex-shrink: 0;
    user-select: none;
  }
  .phone-input {
    flex: 1;
    padding: 10px 13px;
    background: transparent;
    border: none;
    outline: none;
    font-family: var(--font-body);
    font-size: 0.88rem;
    color: var(--text-1);
    min-width: 0;
  }
  .phone-input::placeholder {
    color: var(--text-3);
    opacity: 0.6;
  }
  .time-range {
    display: flex;
    align-items: center;
    gap: 10px;
  }
  .time-input {
    flex: 1;
  }
  .time-separator {
    font-size: 0.78rem;
    color: var(--text-3);
    flex-shrink: 0;
  }

  /* ── Org selector & search ── */
  .org-search-wrap {
    display: flex;
    align-items: center;
    gap: 8px;
    padding: 9px 12px;
    background: rgba(255, 255, 255, 0.03);
    border: 1px solid rgba(255, 255, 255, 0.09);
    border-radius: 10px;
    margin-bottom: 8px;
    transition:
      border-color 0.15s,
      background 0.15s,
      box-shadow 0.15s;
  }
  .org-search-wrap.focused {
    border-color: rgba(0, 176, 155, 0.45);
    background: rgba(255, 255, 255, 0.05);
    box-shadow: 0 0 0 3px rgba(0, 176, 155, 0.08);
  }
  .org-search-wrap.has-value {
    background: rgba(255, 255, 255, 0.05);
  }
  .org-search-icon {
    display: flex;
    align-items: center;
    color: var(--text-3);
    opacity: 0.65;
    flex-shrink: 0;
    transition: color 0.15s, opacity 0.15s;
  }
  .org-search-wrap.focused .org-search-icon {
    color: var(--teal);
    opacity: 1;
  }
  .org-search {
    flex: 1;
    min-width: 0;
    background: none;
    border: none;
    outline: none;
    font-family: var(--font-body);
    font-size: 0.82rem;
    color: var(--text-1);
  }
  .org-search::placeholder {
    color: var(--text-3);
    opacity: 0.6;
  }
  .org-clear {
    display: flex;
    align-items: center;
    justify-content: center;
    width: 22px;
    height: 22px;
    border-radius: 6px;
    background: rgba(255, 255, 255, 0.07);
    border: none;
    color: var(--text-2);
    cursor: pointer;
    flex-shrink: 0;
    transition: background 0.15s, color 0.15s;
  }
  .org-clear:hover {
    background: rgba(255, 255, 255, 0.14);
    color: var(--text-1);
  }
  .org-match-count {
    font-size: 0.64rem;
    font-weight: 600;
    letter-spacing: 0.05em;
    text-transform: uppercase;
    color: var(--text-3);
    margin-bottom: 8px;
  }


  .selected-pill {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    padding: 4px 10px;
    background: rgba(0, 176, 155, 0.09);
    border: 1px solid rgba(0, 176, 155, 0.2);
    border-radius: 100px;
    font-size: 0.66rem;
    font-weight: 700;
    color: var(--teal);
    margin-bottom: 8px;
  }
  .selected-dot {
    width: 5px;
    height: 5px;
    border-radius: 50%;
    background: var(--teal);
  }
  .clear-all {
    background: none;
    border: none;
    font-family: var(--font-body);
    font-size: 0.62rem;
    font-weight: 700;
    color: var(--text-3);
    cursor: pointer;
    margin-left: 4px;
    padding: 0;
    text-decoration: underline;
    opacity: 0.7;
    transition: opacity 0.15s;
  }
  .clear-all:hover {
    opacity: 1;
  }
  .org-list {
    max-height: 260px;
    overflow-y: auto;
    border: 1px solid rgba(255, 255, 255, 0.08);
    border-radius: 12px;
    scrollbar-width: thin;
    scrollbar-color: rgba(255, 255, 255, 0.1) transparent;
  }
  .org-group-label {
    padding: 8px 13px 4px;
    font-size: 0.58rem;
    font-weight: 700;
    letter-spacing: 0.1em;
    text-transform: uppercase;
    color: var(--text-3);
    background: rgba(255, 255, 255, 0.02);
    border-bottom: 1px solid rgba(255, 255, 255, 0.05);
    position: sticky;
    top: 0;
    z-index: 1;
  }
  .org-row {
    display: flex;
    align-items: center;
    gap: 10px;
    width: 100%;
    padding: 10px 13px;
    background: none;
    border: none;
    border-bottom: 1px solid rgba(255, 255, 255, 0.04);
    cursor: pointer;
    text-align: left;
    font-family: var(--font-body);
    transition: background 0.12s;
  }
  .org-row:last-child {
    border-bottom: none;
  }
  .org-row:hover {
    background: rgba(255, 255, 255, 0.04);
  }
  .org-row.selected {
    background: rgba(0, 176, 155, 0.06);
  }
  .org-check {
    width: 16px;
    height: 16px;
    border-radius: 5px;
    border: 1.5px solid rgba(255, 255, 255, 0.2);
    display: flex;
    align-items: center;
    justify-content: center;
    flex-shrink: 0;
    transition: all 0.12s;
  }
  .org-check.checked {
    background: var(--teal);
    border-color: var(--teal);
    color: #fff;
  }
  .org-info {
    flex: 1;
    min-width: 0;
  }
  .org-name {
    font-size: 0.82rem;
    font-weight: 600;
    color: var(--text-1);
  }
  .org-type {
    font-size: 0.62rem;
    color: var(--text-3);
    margin-top: 1px;
    text-transform: capitalize;
  }
  .org-empty {
    padding: 20px;
    text-align: center;
    font-size: 0.78rem;
    color: var(--text-3);
  }

  /* ── Navigation row ── */
  .nav-row {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 12px;
    padding-top: 4px;
  }
  .back-btn {
    display: flex;
    align-items: center;
    gap: 6px;
    padding: 10px 16px;
    background: rgba(255, 255, 255, 0.05);
    border: 1px solid rgba(255, 255, 255, 0.1);
    border-radius: 12px;
    font-family: var(--font-body);
    font-size: 0.88rem;
    font-weight: 600;
    color: var(--text-2);
    cursor: pointer;
    transition:
      background 0.15s,
      border-color 0.15s;
  }
  .back-btn:hover {
    background: rgba(255, 255, 255, 0.08);
    border-color: rgba(255, 255, 255, 0.18);
  }
  .next-btn,
  .submit-btn {
    display: flex;
    align-items: center;
    justify-content: center;
    gap: 8px;
    padding: 11px 22px;
    background: var(--teal);
    border: none;
    border-radius: 12px;
    font-family: var(--font-body);
    font-size: 0.92rem;
    font-weight: 700;
    color: #fff;
    cursor: pointer;
    transition:
      background 0.15s,
      transform 0.15s,
      box-shadow 0.15s;
    box-shadow: 0 4px 18px rgba(0, 176, 155, 0.28);
  }
  .next-btn:hover,
  .submit-btn:hover:not(:disabled) {
    background: #009a88;
    transform: translateY(-1px);
    box-shadow: 0 8px 24px rgba(0, 176, 155, 0.36);
  }
  .submit-btn:disabled {
    opacity: 0.6;
    cursor: default;
  }

  /* ── Error banner ── */
  .error-banner {
    display: flex;
    align-items: center;
    gap: 8px;
    padding: 10px 13px;
    background: rgba(248, 113, 113, 0.08);
    border: 1px solid rgba(248, 113, 113, 0.22);
    border-radius: 10px;
    font-size: 0.78rem;
    color: #f87171;
  }

  /* ── Spinner ── */
  .spinner {
    width: 14px;
    height: 14px;
    border: 2px solid rgba(255, 255, 255, 0.25);
    border-top-color: #fff;
    border-radius: 50%;
    animation: spin 0.65s linear infinite;
  }
  @keyframes spin {
    to {
      transform: rotate(360deg);
    }
  }

  /* ── Footer ── */
  .card-footer {
    padding: 14px 32px 20px;
    text-align: center;
    font-size: 0.72rem;
    color: var(--text-3);
    border-top: 1px solid var(--rim);
  }
  .card-footer strong {
    color: var(--text-2);
    font-weight: 600;
  }
  .card-footer a {
    color: var(--teal);
    text-decoration: none;
    font-weight: 600;
  }
  .card-footer a:hover {
    text-decoration: underline;
  }
</style>
