// src/routes/(auth)/app/dashboard/+page.ts
//
// Dashboard router — internal auth / UserState edition.
//
// Source of truth:
//   - userState: resolved identity, actors, verification and assignments
//   - activeContext: resolved permissions and current operational context
//
// No legacy sessionStore, activeActor or jurisdiction helpers.

import { redirect } from "@sveltejs/kit"
import { ROLES } from "$lib/features/auth/stores/roles"
import type { PageLoad } from "./$types"

export const load: PageLoad = async ({ parent, url }) => {
  const { userState, activeContext } = await parent()

  if (!userState) {
    redirect(303, "/login/sign_in")
  }

  const activeActors = userState.actors.filter(
    (actor) => actor.status === "active",
  )

  const actorTypes = new Set(activeActors.map((actor) => actor.type))

  const orgMemberships = userState.assignments.orgMemberships
  const orgIds = [...new Set(
    orgMemberships.map((membership) => membership.organization_id),
  )]

  const reason = url.searchParams.get("reason")
  const onboardingComplete =
    url.searchParams.get("onboarding") === "complete"
  const requestedRole = url.searchParams.get("role")

  const hasPaidPlan = userState.hasPaidPlan

  // Guest and passenger accounts use the passenger-facing dashboard.
  if (userState.isGuest) {
    redirect(303, "/onboarding")
  }

  const isPassenger =
  actorTypes.has(ROLES.PASSENGER) &&
  [...actorTypes].every(
    (type) =>
      type === ROLES.PASSENGER || type === ROLES.GUEST,
  )

  if (isPassenger) {
    return {
      userState,
      activeContext,
      destinations: [],
      reason,
      isPassenger: true,
      hasPaidPlan,
      onboardingComplete,
      requestedRole,
    }
  }

  // Platform administrators.
  if (
    actorTypes.has(ROLES.ADMIN) ||
    actorTypes.has(ROLES.SUPER_ADMIN)
  ) {
    const nonAdminActors = [...actorTypes].filter(
      (type) =>
        type !== ROLES.ADMIN && type !== ROLES.SUPER_ADMIN,
    )

    if (nonAdminActors.length === 0) {
      redirect(303, "/admin/dashboard")
    }
  }

  // Vehicle crew-only accounts.
  const crewRoles = [ROLES.DRIVER, ROLES.CONDUCTOR]

  const hasCrewRole = crewRoles.some((role) => actorTypes.has(role))

  const hasOnlyCrew =
    hasCrewRole &&
    [...actorTypes].every(
      (type) =>
        crewRoles.includes(type as (typeof crewRoles)[number]) ||
        type === ROLES.PASSENGER,
    )

  if (hasOnlyCrew) {
    redirect(303, "/crew/dashboard")
  }

  // Organization-capable roles.
  const orgRoles = [
    ROLES.ORGANIZATION,
    ROLES.STAGE_OPERATOR,
    ROLES.OWNER,
    ROLES.COMPANY_OWNER,
    ROLES.ORG_CHAIR,
    ROLES.GENERAL_MANAGER,
    ROLES.FLEET_MANAGER,
    ROLES.OPERATIONS_MANAGER,
    ROLES.BRANCH_MANAGER,
    ROLES.SECRETARY,
    ROLES.ACCOUNTANT,
    ROLES.ACCOUNTS_CLERK,
    ROLES.AUDITOR,
    ROLES.COMPLIANCE_OFFICER,
    ROLES.ROUTE_SUPERVISOR,
    ROLES.DISPATCHER,
    ROLES.MECHANIC,
    ROLES.FIELD_ATTENDANT,
    ROLES.DATA_CLERK,
    ROLES.VEHICLE_OWNER,
  ]

  const hasOrgRole = orgRoles.some((role) => actorTypes.has(role))

  if (hasOrgRole && orgIds.length === 1) {
    redirect(303, `/org/${orgIds[0]}/dashboard`)
  }

  const destinations: Array<{
    label: string
    href: string
    icon: string
    description: string
  }> = []

  if (
    actorTypes.has(ROLES.ADMIN) ||
    actorTypes.has(ROLES.SUPER_ADMIN)
  ) {
    destinations.push({
      label: "Admin Panel",
      href: "/admin/dashboard",
      icon: "⚙️",
      description: "Platform administration, user requests, audit logs",
    })
  }

  if (
    actorTypes.has(ROLES.REGULATOR) ||
    actorTypes.has(ROLES.PLANNER)
  ) {
    destinations.push({
      label: "Analytics",
      href: "/analytics",
      icon: "📊",
      description: "Regulatory oversight and planning data",
    })
  }

  if (hasOrgRole) {
    for (const membership of orgMemberships) {
      destinations.push({
        label: membership.org_name,
        href: `/org/${membership.organization_id}/dashboard`,
        icon: "🏢",
        description: `${membership.role} — ${membership.org_name}`,
      })
    }
  }

  if (hasCrewRole) {
    destinations.push({
      label: "Crew Dashboard",
      href: "/crew/dashboard",
      icon: "🚐",
      description: "Vehicle operations, trips, and assignments",
    })
  }

  return {
    userState,
    activeContext,
    destinations,
    reason,
    isPassenger: false,
    hasPaidPlan,
    onboardingComplete,
    requestedRole,
  }
}
