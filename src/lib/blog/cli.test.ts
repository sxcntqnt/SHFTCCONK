import { spawnSync } from "node:child_process"
import crypto from "node:crypto"
import fs from "node:fs"
import os from "node:os"
import path from "node:path"
import { afterAll, beforeAll, describe, expect, it } from "vitest"

/* These tests run the real editorial commands, as an editor or CI would. */

const ROOT = process.cwd()
const SLOW = 90_000
let tmp: string

beforeAll(() => {
  tmp = fs.mkdtempSync(path.join(os.tmpdir(), "blog-cli-"))
})
afterAll(() => fs.rmSync(tmp, { recursive: true, force: true }))

function cli(...args: string[]) {
  const r = spawnSync("node", ["scripts/blog/run.mjs", ...args], {
    cwd: ROOT,
    encoding: "utf8",
  })
  return { code: r.status, out: (r.stdout ?? "") + (r.stderr ?? "") }
}

function article(
  over: Record<string, string | undefined> = {},
  body = "<p>Hello</p>",
) {
  const base: Record<string, string | undefined> = {
    title: '"Title"',
    slug: '"a-post"',
    audience: '"passengers"',
    topic: '"commuter-experience"',
    status: '"published"',
    publishedAt: '"2026-04-02T00:00:00Z"',
    description: '"A description"',
    ...over,
  }
  const lines = Object.entries(base)
    .filter(([, v]) => v !== undefined)
    .map(([k, v]) => `${k}: ${v}`)
  return `---\n${lines.join("\n")}\n---\n\n${body}\n`
}

function dir(name: string, files: Record<string, string>) {
  const d = path.join(tmp, name)
  fs.mkdirSync(d, { recursive: true })
  for (const [f, text] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(d, f)), { recursive: true })
    fs.writeFileSync(path.join(d, f), text)
  }
  return d
}

const hashDir = (d: string) =>
  crypto
    .createHash("sha256")
    .update(
      fs
        .readdirSync(d, { recursive: true })
        .map(String)
        .sort()
        .map((f) => {
          const p = path.join(d, f)
          return fs.statSync(p).isFile() ? f + fs.readFileSync(p, "utf8") : f
        })
        .join("\n"),
    )
    .digest("hex")

describe("blog:validate", () => {
  it(
    "passes on the real content with exit code 0",
    () => {
      const r = cli("validate")
      expect(r.out).toContain("21 public")
      expect(r.out).toContain("0 errors")
      expect(r.code).toBe(0)
    },
    SLOW,
  )

  it(
    "passes on clean content",
    () => {
      const d = dir("clean", { "a.md": article() })
      const r = cli("validate", "--dir", d)
      expect(r.code).toBe(0)
    },
    SLOW,
  )

  const failing: [string, Record<string, string>, string][] = [
    [
      "missing title",
      { "a.md": article({ title: undefined }) },
      "[title]: is required",
    ],
    [
      "missing slug",
      { "a.md": article({ slug: undefined }) },
      "[slug]: is required",
    ],
    [
      "missing audience",
      { "a.md": article({ audience: undefined }) },
      "[audience]: is required",
    ],
    [
      "missing topic",
      { "a.md": article({ topic: undefined }) },
      "[topic]: is required",
    ],
    [
      "unknown audience",
      { "a.md": article({ audience: '"everyone"' }) },
      "[audience]: must be exactly one of",
    ],
    [
      "multiple audiences",
      { "a.md": article({ audience: '["passengers", "crew"]' }) },
      "[audience]",
    ],
    [
      "invalid date",
      { "a.md": article({ publishedAt: '"2026-02-31T10:00:00Z"' }) },
      "[publishedAt]",
    ],
    [
      "date without timezone",
      { "a.md": article({ publishedAt: '"2026-04-02T10:00:00"' }) },
      "[publishedAt]",
    ],
    [
      "invalid updatedAt",
      { "a.md": article({ updatedAt: '"later"' }) },
      "[updatedAt]",
    ],
    [
      "duplicate slug (draft vs published)",
      {
        "a.md": article(),
        "b.md": article({ status: '"draft"', publishedAt: undefined }),
      },
      'duplicate slug "a-post"',
    ],
    [
      "broken page link",
      { "a.md": article({}, '<a href="/nowhere">x</a>') },
      "broken link /nowhere",
    ],
    [
      "broken article link",
      { "a.md": article({}, "[x](/blog/ghost)") },
      'no article with slug "ghost"',
    ],
    [
      "broken anchor",
      { "a.md": article({}, '<a href="#missing">x</a>') },
      'no element with id "missing"',
    ],
    [
      "article in a subfolder",
      { "sub/a.md": article() },
      "files in subfolders are never published",
    ],
    [
      "invalid YAML",
      { "a.md": "---\ntitle: [unclosed\n---\nbody\n" },
      "not valid YAML",
    ],
    ["no frontmatter", { "a.md": "just text\n" }, "no frontmatter"],
  ]
  it.each(failing)(
    "fails with a useful error: %s",
    (name, files, expected) => {
      const d = dir(`fail-${name.replace(/\W+/g, "-")}`, files)
      const r = cli("validate", "--dir", d)
      expect(r.code).toBe(1)
      expect(r.out).toContain("ERROR")
      expect(r.out).toContain(expected)
      expect(r.out).toMatch(/\w\.md/)
    },
    SLOW,
  )

  it(
    "warns about an empty published body and fails only with --strict",
    () => {
      const d = dir("empty", { "a.md": article({}, "") })
      const lax = cli("validate", "--dir", d)
      expect(lax.out).toContain("body is empty")
      expect(lax.code).toBe(0)
      expect(cli("validate", "--dir", d, "--strict").code).toBe(1)
    },
    SLOW,
  )

  it(
    "keeps a scheduled article out of the public count",
    () => {
      const d = dir("sched", {
        "a.md": article({ publishedAt: '"2099-01-01T00:00:00Z"' }),
        "b.md": article({
          slug: '"b-post"',
          status: '"draft"',
          publishedAt: undefined,
        }),
      })
      const r = cli("validate", "--dir", d)
      expect(r.out).toContain("0 public, 1 draft, 1 scheduled")
      expect(r.code).toBe(0)
    },
    SLOW,
  )
})

describe("blog:preview", () => {
  it(
    "previews a draft without changing any article file",
    () => {
      const d = dir("pv-ok", {
        "draft.md": article(
          { slug: '"my-draft"', status: '"draft"', publishedAt: undefined },
          "<p>Draft body text</p>",
        ),
      })
      const out = path.join(tmp, "pv-ok-out")
      const before = hashDir(d)
      const r = cli(
        "preview",
        path.join(d, "draft.md"),
        "--dir",
        d,
        "--out",
        out,
      )
      expect(r.out).toContain("Preview written")
      expect(r.code).toBe(0)
      const html = fs.readFileSync(path.join(out, "my-draft.html"), "utf8")
      for (const text of [
        "Title",
        "Passengers (passengers)",
        "Commuter experience",
        "draft (not public)",
        "A description",
        "Draft body text",
        "https://sxcntcnqunts.org/blog/my-draft",
      ]) {
        expect(html).toContain(text)
      }
      expect(hashDir(d)).toBe(before)
    },
    SLOW,
  )

  it(
    "reports metadata errors first and writes no preview",
    () => {
      const d = dir("pv-bad", { "x.md": article({ audience: '"nobody"' }) })
      const out = path.join(tmp, "pv-bad-out")
      const r = cli("preview", path.join(d, "x.md"), "--dir", d, "--out", out)
      expect(r.code).toBe(1)
      expect(r.out).toContain("[audience]")
      expect(r.out).toContain("Preview blocked")
      expect(fs.existsSync(out)).toBe(false)
    },
    SLOW,
  )

  it(
    "blocks a preview when the slug duplicates another article",
    () => {
      const d = dir("pv-dup", { "a.md": article(), "b.md": article() })
      const r = cli(
        "preview",
        path.join(d, "b.md"),
        "--dir",
        d,
        "--out",
        path.join(tmp, "pv-dup-out"),
      )
      expect(r.code).toBe(1)
      expect(r.out).toContain("duplicate slug")
    },
    SLOW,
  )
})

describe("other editorial commands", () => {
  it(
    "check-paths accepts content-only and rejects application changes",
    () => {
      expect(
        cli("check-paths", "--files", "src/lib/content/blog/a.md").code,
      ).toBe(0)
      const bad = cli(
        "check-paths",
        "--files",
        "src/lib/content/blog/a.md,src/lib/blog/schema.ts",
      )
      expect(bad.code).toBe(1)
      expect(bad.out).toContain("src/lib/blog/schema.ts")
    },
    SLOW,
  )

  it(
    "verify-baseline confirms the 21 originals are unchanged",
    () => {
      const r = cli("verify-baseline")
      expect(r.out).toContain("B2C 10 + B2B 11 = 21")
      expect(r.code).toBe(0)
    },
    SLOW,
  )
})
