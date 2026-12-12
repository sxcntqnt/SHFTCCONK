# Blog authoring

Articles are Markdown files in `src/lib/content/blog/`, one per article.
HTML is allowed in the body. A file needs frontmatter:

```yaml
---
title: "How live route updates help passengers"
slug: "live-route-updates" # becomes /blog/live-route-updates
audience: "passengers" # passengers | crew | operators | organizations
topic: "commuter-experience" # fleet-intelligence | transit-operations | commuter-experience | transit-technology | industry-insights
status: "published" # or draft
publishedAt: "2026-12-11T09:00:00Z" # ISO 8601 with timezone. Future dates stay hidden until then.
description: "One or two sentences. Used for search and sharing."
# Optional: seoTitle, updatedAt, author, category, image
---
```

Market (B2B or B2C) comes from `audience`. Do not write it.
Quote values. Put files directly in `src/lib/content/blog/`, not in subfolders.

## Commands

| Command                           | What it does                                                                                |
| --------------------------------- | ------------------------------------------------------------------------------------------- |
| `pnpm blog:validate`              | Checks every article. Exit code 1 on any error. `--strict` also fails on warnings.          |
| `pnpm blog:preview <file.md>`     | Writes `.blog-preview/<slug>.html`. Works for drafts. Blocks on metadata or link errors.    |
| `pnpm blog:check-paths --base ..` | Fails if a change touches anything outside `src/lib/content/`. Used for `content-only` PRs. |
| `pnpm blog:verify-baseline`       | Migration check: the 21 original articles keep their slug, SEO fields, audience and topic.  |

Links to other pages and articles are checked, including `#anchors`. An anchor
must be an explicit `id="..."` in the target article.

The schema lives in `src/lib/blog/schema.ts`. Changing it is an application change.
