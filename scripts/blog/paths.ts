/** A content-only change may touch files under src/lib/content/ and nothing else. */
export const CONTENT_ONLY_PREFIX = "src/lib/content/"

export function checkContentOnly(changed: string[]): {
  ok: boolean
  offenders: string[]
} {
  const offenders = changed
    .map((f) => f.replace(/\\/g, "/").replace(/^\.\//, ""))
    .filter((f) => !f.startsWith(CONTENT_ONLY_PREFIX) || f.includes("../"))
  return { ok: offenders.length === 0, offenders }
}
